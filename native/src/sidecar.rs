use std::collections::VecDeque;
use std::env;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail, ensure};
use ureq::Agent;
use url::Url;

const MAX_LOG_LINES: usize = 500;
const READY_PREFIX: &str = "Table ready: ";
const STOP_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Clone)]
pub struct SidecarConfig {
    pub binary: PathBuf,
    pub data_dir: PathBuf,
    pub host: String,
    pub port: u16,
    pub public_url: Option<String>,
    pub plugins: Option<String>,
    pub startup_timeout: Duration,
    pub extra_env: Vec<(String, String)>,
}

impl SidecarConfig {
    pub fn new(binary: impl Into<PathBuf>, data_dir: impl Into<PathBuf>) -> Self {
        Self {
            binary: binary.into(),
            data_dir: data_dir.into(),
            host: "127.0.0.1".into(),
            port: 0,
            public_url: None,
            plugins: None,
            startup_timeout: Duration::from_secs(15),
            extra_env: Vec::new(),
        }
    }
}

pub fn default_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = env::var_os("LOCALAPPDATA").or_else(|| env::var_os("APPDATA")) {
            return PathBuf::from(local).join("Tabletop");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("tabletop");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = env::var_os("XDG_DATA_HOME") {
            return PathBuf::from(xdg).join("tabletop");
        }
        if let Some(home) = env::var_os("HOME") {
            return PathBuf::from(home).join(".local").join("share").join("tabletop");
        }
    }
    PathBuf::from(".tabletop")
}

pub struct Sidecar {
    child: Child,
    stdin: Option<ChildStdin>,
    url: Url,
    logs: Arc<Mutex<VecDeque<String>>>,
    readers: Vec<JoinHandle<()>>,
    stopped: bool,
}

impl Sidecar {
    pub fn spawn(config: SidecarConfig) -> Result<Self> {
        fs::create_dir_all(&config.data_dir)
            .with_context(|| format!("Could not create data dir {}", config.data_dir.display()))?;

        let mut command = Command::new(&config.binary);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("EXIT_ON_STDIN_EOF", "1")
            .env("NODE_ENV", "production")
            .env("NO_VITE", "1")
            .env("DATA_DIR", &config.data_dir)
            .env("HOST", &config.host)
            .env("PORT", config.port.to_string());
        if let Some(public_url) = &config.public_url {
            command.env("PUBLIC_URL", public_url);
        }
        if let Some(plugins) = &config.plugins {
            command.env("PLUGINS", plugins);
        }
        for (key, value) in &config.extra_env {
            command.env(key, value);
        }

        let mut child = command
            .spawn()
            .with_context(|| format!("Could not start server sidecar {}", config.binary.display()))?;
        let stdin = child.stdin.take();
        let stdout = child.stdout.take().context("Sidecar stdout unavailable")?;
        let stderr = child.stderr.take().context("Sidecar stderr unavailable")?;
        let logs = Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOG_LINES)));
        let (ready_tx, ready_rx) = mpsc::channel::<String>();

        let out_logs = Arc::clone(&logs);
        let out_reader = thread::spawn(move || {
            let mut tx = Some(ready_tx);
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                push_log(&out_logs, &line);
                if let Some(url) = line.strip_prefix(READY_PREFIX)
                    && let Some(sender) = tx.take()
                {
                    let _ = sender.send(url.trim().to_owned());
                }
            }
        });
        let err_logs = Arc::clone(&logs);
        let err_reader = thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                push_log(&err_logs, &line);
            }
        });

        let mut sidecar = Self {
            child,
            stdin,
            url: Url::parse("http://127.0.0.1/").expect("valid placeholder url"),
            logs,
            readers: vec![out_reader, err_reader],
            stopped: false,
        };

        let deadline = Instant::now() + config.startup_timeout;
        let ready_url = loop {
            match ready_rx.recv_timeout(Duration::from_millis(100)) {
                Ok(raw) => break raw,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(status) = sidecar.child.try_wait()? {
                        let log_tail = sidecar.logs().join("\n");
                        let _ = sidecar.stop();
                        bail!("Server sidecar exited early ({status}):\n{log_tail}");
                    }
                    if Instant::now() >= deadline {
                        let log_tail = sidecar.logs().join("\n");
                        let _ = sidecar.stop();
                        bail!("Timed out waiting for server sidecar:\n{log_tail}");
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    let log_tail = sidecar.logs().join("\n");
                    let _ = sidecar.stop();
                    bail!("Server sidecar closed output before becoming ready:\n{log_tail}");
                }
            }
        };

        let mut url = Url::parse(&ready_url)
            .with_context(|| format!("Invalid server sidecar URL: {ready_url}"))?;
        if !matches!(url.scheme(), "http" | "https") {
            let _ = sidecar.stop();
            bail!("Unexpected server sidecar scheme: {}", url.scheme());
        }
        normalize_sidecar_url(&mut url);
        if let Err(error) = wait_healthy(&url, deadline) {
            let log_tail = sidecar.logs().join("\n");
            let _ = sidecar.stop();
            return Err(error).context(format!("Server sidecar failed health check:\n{log_tail}"));
        }
        sidecar.url = url;
        Ok(sidecar)
    }

    pub fn url(&self) -> &Url {
        &self.url
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    pub fn logs(&self) -> Vec<String> {
        self.logs
            .lock()
            .map(|buf| buf.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn is_running(&mut self) -> bool {
        !self.stopped && matches!(self.child.try_wait(), Ok(None))
    }

    pub fn stop(&mut self) -> Result<()> {
        if self.stopped {
            return Ok(());
        }
        self.stopped = true;
        drop(self.stdin.take());

        let deadline = Instant::now() + STOP_TIMEOUT;
        while Instant::now() < deadline {
            if self.child.try_wait()?.is_some() {
                self.join_readers();
                return Ok(());
            }
            thread::sleep(Duration::from_millis(25));
        }

        if self.child.try_wait()?.is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        self.join_readers();
        Ok(())
    }

    fn join_readers(&mut self) {
        for handle in self.readers.drain(..) {
            let _ = handle.join();
        }
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

fn normalize_sidecar_url(url: &mut Url) {
    if url.host_str() == Some("0.0.0.0") {
        let _ = url.set_host(Some("127.0.0.1"));
    }
}

fn push_log(logs: &Arc<Mutex<VecDeque<String>>>, line: &str) {
    if let Ok(mut buf) = logs.lock() {
        if buf.len() >= MAX_LOG_LINES {
            buf.pop_front();
        }
        buf.push_back(line.to_owned());
    }
}

fn wait_healthy(base: &Url, deadline: Instant) -> Result<()> {
    let agent: Agent = Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(2)))
        .build()
        .into();
    let health = base.join("/api/games")?;
    loop {
        if let Ok(response) = agent.get(health.as_str()).call() {
            ensure!(
                response.status() == 200,
                "Expected HTTP 200 from {health}, got {}",
                response.status().as_u16()
            );
            return Ok(());
        }
        if Instant::now() >= deadline {
            bail!("Timed out reaching {health}");
        }
        thread::sleep(Duration::from_millis(50));
    }
}

/// Updates the running local sidecar's public invite address via host-only `POST /api/admin`.
pub fn set_sidecar_public_url(base: &Url, public_url: Option<&str>) -> Result<()> {
    let endpoint = base.join("/api/admin")?;
    let origin = base.origin().ascii_serialization();
    let body = serde_json::json!({ "publicUrl": public_url }).to_string();
    let agent: Agent = Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(3)))
        .build()
        .into();
    let response = agent
        .post(endpoint.as_str())
        .header("Origin", &origin)
        .header("Content-Type", "application/json")
        .send(body.as_str())
        .with_context(|| format!("Could not update public URL at {endpoint}"))?;
    let status = response.status().as_u16();
    ensure!(
        status == 200,
        "Expected HTTP 200 updating public URL at {endpoint}, got {status}"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn default_data_dir_is_non_empty() {
        assert!(!default_data_dir().as_os_str().is_empty());
    }

    #[test]
    fn normalizes_wildcard_sidecar_host_to_loopback() {
        let mut u = Url::parse("http://0.0.0.0:37412/").unwrap();
        normalize_sidecar_url(&mut u);
        assert_eq!(u.as_str(), "http://127.0.0.1:37412/");

        let mut local = Url::parse("http://127.0.0.1:37412/").unwrap();
        normalize_sidecar_url(&mut local);
        assert_eq!(local.as_str(), "http://127.0.0.1:37412/");
    }

    #[test]
    fn spawns_and_stops_real_sea_when_configured() -> Result<()> {
        let Some(binary) = env::var_os("TABLETOP_SERVER_BIN") else {
            return Ok(());
        };
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)?
            .as_nanos();
        let data_dir = env::temp_dir().join(format!("tabletop-sidecar-test-{nanos}"));
        let mut config = SidecarConfig::new(binary, &data_dir);
        config.plugins = Some(String::new());
        config.extra_env.push(("LACKEY_DIR".into(), String::new()));

        let mut sidecar = Sidecar::spawn(config)?;
        assert!(sidecar.is_running());
        assert_eq!(sidecar.url().scheme(), "http");
        assert!(sidecar.logs().iter().any(|l| l.starts_with(READY_PREFIX)));

        let agent: Agent = Agent::config_builder()
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(2)))
            .build()
            .into();
        let response = agent.get(sidecar.url().join("/api/games")?.as_str()).call()?;
        assert_eq!(response.status(), 200);

        sidecar.stop()?;
        assert!(!sidecar.is_running());
        let _ = fs::remove_dir_all(&data_dir);
        Ok(())
    }
}
