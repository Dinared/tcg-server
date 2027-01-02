use std::collections::VecDeque;
use std::env;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail, ensure};
use flate2::read::GzDecoder;
use sha2::{Digest, Sha256};
use ureq::Agent;
use url::Url;

use crate::runtime_cache::{READY_MARKER, extract_ustar_tar, runtime_cache_root};

pub const CLOUDFLARED_VERSION: &str = "2026.12.2";
const MAX_LOG_LINES: usize = 200;
const MAX_ARTIFACT_BYTES: u64 = 200 * 1024 * 1024;
const PROGRESS_STEP_BYTES: u64 = 128 * 1024;
const STOP_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub enum ArchiveFormat {
    RawBinary,
    Tgz,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub struct CloudflaredAsset {
    pub version: &'static str,
    pub asset: &'static str,
    pub sha256: &'static str,
    pub format: ArchiveFormat,
}

impl CloudflaredAsset {
    pub fn download_url(&self) -> String {
        format!(
            "https://github.com/cloudflare/cloudflared/releases/download/{}/{}",
            self.version, self.asset
        )
    }
}

pub fn asset_for_platform(os: &str, arch: &str) -> Result<CloudflaredAsset> {
    let (asset, sha256, format) = match (os, arch) {
        (
            "linux",
            "x86_64",
        ) => (
            "cloudflared-linux-amd64",
            "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2",
            ArchiveFormat::RawBinary,
        ),
        (
            "linux",
            "aarch64",
        ) => (
            "cloudflared-linux-arm64",
            "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947",
            ArchiveFormat::RawBinary,
        ),
        (
            "windows",
            "x86_64",
        ) => (
            "cloudflared-windows-amd64.exe",
            "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
            ArchiveFormat::RawBinary,
        ),
        (
            "macos",
            "aarch64",
        ) => (
            "cloudflared-darwin-arm64.tgz",
            "fc141a98e7ea45a691b9c5b72fde614b1e5f17bf4ae3e499084a8da6d6595082",
            ArchiveFormat::Tgz,
        ),
        (
            "macos",
            "x86_64",
        ) => (
            "cloudflared-darwin-amd64.tgz",
            "9baf2bba0c2d8e7cf4e78e7a452cd69a045d4c02d4b46e2267d2bb8e5230bbe7",
            ArchiveFormat::Tgz,
        ),
        _ => bail!("No pinned cloudflared binary for {os}/{arch}"),
    };
    Ok(CloudflaredAsset {
        version: CLOUDFLARED_VERSION,
        asset,
        sha256,
        format,
    })
}

pub fn current_platform_asset() -> Result<CloudflaredAsset> {
    asset_for_platform(env::consts::OS, env::consts::ARCH)
}

pub fn cloudflared_cache_root() -> PathBuf {
    runtime_cache_root().join("cloudflared")
}

pub fn cloudflared_binary_name() -> &'static str {
    if cfg!(windows) {
        "cloudflared.exe"
    } else {
        "cloudflared"
    }
}

pub fn override_binary() -> Option<PathBuf> {
    env::var_os("TABLETOP_CLOUDFLARED_BIN")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

pub fn is_cloudflared_cached(cache_root: &Path) -> bool {
    if let Some(path) = override_binary() {
        return path.is_file();
    }
    let dir = cache_root.join(CLOUDFLARED_VERSION);
    dir.join(READY_MARKER).is_file() && dir.join(cloudflared_binary_name()).is_file()
}

fn validate_version_dir(version: &str) -> Result<()> {
    ensure!(
        !version.is_empty()
            && version != "."
            && version != ".."
            && !version.contains("..")
            && !version.starts_with('.')
            && !version.ends_with('.')
            && version
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_')),
        "Invalid cloudflared version directory name '{version}'"
    );
    Ok(())
}

fn prune_old_versions(cache_root: &Path, keep_version: &str) {
    let Ok(entries) = fs::read_dir(cache_root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == keep_version || name_str.contains(".tmp-") {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            let _ = fs::remove_dir_all(path);
        }
    }
}

fn hex_lower(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn set_executable(path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o755);
        fs::set_permissions(path, perms)
            .with_context(|| format!("Could not mark {} executable", path.display()))?;
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
    Ok(())
}

/// Streams `reader` into `dest_dir`, verifies its SHA-256 checksum, and installs the binary.
pub fn install_verified_artifact<R: Read, F>(
    mut reader: R,
    expected_sha256: &str,
    format: ArchiveFormat,
    dest_dir: &Path,
    total_hint: Option<u64>,
    cancel: &AtomicBool,
    mut progress: F,
) -> Result<PathBuf>
where
    F: FnMut(u64, Option<u64>),
{
    fs::create_dir_all(dest_dir)?;
    let part_path = dest_dir.join(".artifact.part");
    let mut part_file = File::create(&part_path)
        .with_context(|| format!("Could not create temp file {}", part_path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded = 0u64;
    let mut last_reported = 0u64;

    loop {
        if cancel.load(Ordering::Acquire) {
            drop(part_file);
            let _ = fs::remove_file(&part_path);
            bail!("cloudflared download cancelled");
        }
        let read = reader.read(&mut buf).context("Failed reading cloudflared download")?;
        if read == 0 {
            break;
        }
        downloaded = downloaded.saturating_add(read as u64);
        ensure!(
            downloaded <= MAX_ARTIFACT_BYTES,
            "cloudflared download exceeded maximum size ({MAX_ARTIFACT_BYTES} bytes)"
        );
        hasher.update(&buf[..read]);
        part_file.write_all(&buf[..read])?;
        if downloaded.saturating_sub(last_reported) >= PROGRESS_STEP_BYTES {
            last_reported = downloaded;
            progress(downloaded, total_hint);
        }
    }
    part_file.flush()?;
    drop(part_file);
    progress(downloaded, total_hint);

    let actual_sha256 = hex_lower(&hasher.finalize());
    if actual_sha256 != expected_sha256.to_ascii_lowercase() {
        let _ = fs::remove_file(&part_path);
        bail!(
            "cloudflared SHA-256 mismatch: expected {expected_sha256}, got {actual_sha256}"
        );
    }

    let bin_path = dest_dir.join(cloudflared_binary_name());
    match format {
        ArchiveFormat::RawBinary => {
            fs::rename(&part_path, &bin_path).with_context(|| {
                format!(
                    "Could not move {} to {}",
                    part_path.display(),
                    bin_path.display()
                )
            })?;
        }
        ArchiveFormat::Tgz => {
            let archive_file = File::open(&part_path)
                .with_context(|| format!("Could not open {}", part_path.display()))?;
            let gz = GzDecoder::new(archive_file);
            extract_ustar_tar(gz, dest_dir)
                .context("Failed extracting cloudflared tarball")?;
            let _ = fs::remove_file(&part_path);
            ensure!(
                bin_path.is_file(),
                "cloudflared tarball did not contain {}",
                cloudflared_binary_name()
            );
        }
    }
    set_executable(&bin_path)?;
    Ok(bin_path)
}

/// Ensures the pinned `cloudflared` binary is present and SHA-256 verified in `cache_root`.
pub fn ensure_cloudflared_binary<F>(
    cache_root: &Path,
    cancel: &AtomicBool,
    progress: F,
) -> Result<PathBuf>
where
    F: FnMut(u64, Option<u64>),
{
    if let Some(override_path) = override_binary() {
        ensure!(
            override_path.is_file(),
            "TABLETOP_CLOUDFLARED_BIN does not exist: {}",
            override_path.display()
        );
        return Ok(override_path);
    }

    let asset = current_platform_asset()?;
    validate_version_dir(asset.version)?;
    fs::create_dir_all(cache_root)?;

    let final_dir = cache_root.join(asset.version);
    let final_bin = final_dir.join(cloudflared_binary_name());
    if final_dir.join(READY_MARKER).is_file() && final_bin.is_file() {
        prune_old_versions(cache_root, asset.version);
        return Ok(final_bin);
    }

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let tmp_dir = cache_root.join(format!("{}.tmp-{}-{nanos}", asset.version, std::process::id()));
    if tmp_dir.exists() {
        let _ = fs::remove_dir_all(&tmp_dir);
    }
    fs::create_dir_all(&tmp_dir)?;

    let url = asset.download_url();
    let agent: Agent = Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(30)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .timeout_recv_body(Some(Duration::from_secs(30)))
        .build()
        .into();

    let result = (|| -> Result<()> {
        let response = agent
            .get(&url)
            .call()
            .with_context(|| format!("Could not download cloudflared from {url}"))?;
        let total = response
            .headers()
            .get("content-length")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .filter(|&n| n > 0);
        let reader = response.into_body().into_reader();
        install_verified_artifact(
            reader,
            asset.sha256,
            asset.format,
            &tmp_dir,
            total,
            cancel,
            progress,
        )?;
        fs::write(tmp_dir.join(READY_MARKER), asset.sha256.as_bytes())?;
        Ok(())
    })();

    if let Err(err) = result {
        let _ = fs::remove_dir_all(&tmp_dir);
        return Err(err);
    }

    if let Err(rename_err) = fs::rename(&tmp_dir, &final_dir) {
        let _ = fs::remove_dir_all(&tmp_dir);
        if final_dir.join(READY_MARKER).is_file() && final_bin.is_file() {
            prune_old_versions(cache_root, asset.version);
            return Ok(final_bin);
        }
        return Err(rename_err).context("Could not finalize cloudflared cache directory");
    }

    prune_old_versions(cache_root, asset.version);
    Ok(final_bin)
}

/// Extracts a valid `https://<slug>.trycloudflare.com` origin from a `cloudflared` log line.
pub fn parse_trycloudflare_url(line: &str) -> Option<String> {
    let mut rest = line;
    while let Some(idx) = rest.find("https://") {
        let slice = &rest[idx..];
        let end = slice
            .find(|c: char| {
                c.is_whitespace() || matches!(c, '|' | '"' | '\'' | '<' | '>' | '(' | ')' | ',' | ';')
            })
            .unwrap_or(slice.len());
        let candidate = &slice[..end];
        if let Ok(url) = Url::parse(candidate)
            && url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && let Some(host) = url.host_str()
            && let Some(sub) = host.strip_suffix(".trycloudflare.com")
            && !sub.is_empty()
            && !sub.contains('.')
            && !sub.starts_with('-')
            && !sub.ends_with('-')
            && sub
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        {
            return Some(url.origin().ascii_serialization());
        }
        rest = &slice["https://".len()..];
    }
    None
}

#[derive(Clone)]
pub struct CloudflareTunnelConfig {
    pub binary: PathBuf,
    pub target_url: Url,
    pub startup_timeout: Duration,
    pub ready_timeout: Duration,
    pub verify_public_reachability: bool,
    pub cancel: Arc<AtomicBool>,
    pub on_exit: Option<Arc<dyn Fn() + Send + Sync>>,
}

impl CloudflareTunnelConfig {
    pub fn new(binary: impl Into<PathBuf>, target_url: Url) -> Self {
        Self {
            binary: binary.into(),
            target_url,
            startup_timeout: Duration::from_secs(30),
            ready_timeout: Duration::from_secs(12),
            verify_public_reachability: true,
            cancel: Arc::new(AtomicBool::new(false)),
            on_exit: None,
        }
    }
}

pub struct CloudflareTunnel {
    child: Child,
    public_url: String,
    logs: Arc<Mutex<VecDeque<String>>>,
    readers: Vec<JoinHandle<()>>,
    armed_exit: Arc<AtomicBool>,
    stopped: bool,
}

impl CloudflareTunnel {
    pub fn spawn(config: CloudflareTunnelConfig) -> Result<Self> {
        let target_origin = config.target_url.origin().ascii_serialization();
        let mut command = Command::new(&config.binary);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        command
            .args(["tunnel", "--no-autoupdate", "--url", &target_origin])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = command.spawn().with_context(|| {
            format!("Could not start cloudflared at {}", config.binary.display())
        })?;
        let stdout = child.stdout.take().context("cloudflared stdout unavailable")?;
        let stderr = child.stderr.take().context("cloudflared stderr unavailable")?;
        let logs = Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOG_LINES)));
        let (ready_tx, ready_rx) = mpsc::channel::<String>();
        let armed_exit = Arc::new(AtomicBool::new(false));
        let notified_exit = Arc::new(AtomicBool::new(false));

        let out_logs = Arc::clone(&logs);
        let out_tx = ready_tx.clone();
        let out_reader = thread::spawn(move || {
            let mut tx = Some(out_tx);
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                push_log(&out_logs, &line);
                if let Some(url) = parse_trycloudflare_url(&line)
                    && let Some(sender) = tx.take()
                {
                    let _ = sender.send(url);
                }
            }
        });

        let err_logs = Arc::clone(&logs);
        let err_armed = Arc::clone(&armed_exit);
        let err_notified = Arc::clone(&notified_exit);
        let err_on_exit = config.on_exit.clone();
        let err_reader = thread::spawn(move || {
            let mut tx = Some(ready_tx);
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                push_log(&err_logs, &line);
                if let Some(url) = parse_trycloudflare_url(&line)
                    && let Some(sender) = tx.take()
                {
                    let _ = sender.send(url);
                }
            }
            if err_armed.load(Ordering::Acquire)
                && !err_notified.swap(true, Ordering::AcqRel)
                && let Some(cb) = err_on_exit
            {
                cb();
            }
        });

        let mut tunnel = Self {
            child,
            public_url: String::new(),
            logs,
            readers: vec![out_reader, err_reader],
            armed_exit,
            stopped: false,
        };

        let deadline = Instant::now() + config.startup_timeout;
        let public_url = loop {
            if config.cancel.load(Ordering::Acquire) {
                let _ = tunnel.stop();
                bail!("Cloudflare tunnel start cancelled");
            }
            match ready_rx.recv_timeout(Duration::from_millis(100)) {
                Ok(url) => break url,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(status) = tunnel.child.try_wait()? {
                        let tail = tunnel.logs().join("\n");
                        let _ = tunnel.stop();
                        bail!("cloudflared exited early ({status}):\n{tail}");
                    }
                    if Instant::now() >= deadline {
                        let tail = tunnel.logs().join("\n");
                        let _ = tunnel.stop();
                        bail!("Timed out waiting for trycloudflare.com URL:\n{tail}");
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    let tail = tunnel.logs().join("\n");
                    let _ = tunnel.stop();
                    bail!("cloudflared closed output before printing a tunnel URL:\n{tail}");
                }
            }
        };
        tunnel.public_url = public_url;

        if config.verify_public_reachability {
            let ready_deadline = Instant::now() + config.ready_timeout;
            let health = format!("{}/api/games", tunnel.public_url);
            let agent: Agent = Agent::config_builder()
                .http_status_as_error(false)
                .timeout_global(Some(Duration::from_secs(2)))
                .build()
                .into();
            loop {
                if config.cancel.load(Ordering::Acquire) {
                    let _ = tunnel.stop();
                    bail!("Cloudflare tunnel start cancelled");
                }
                if let Some(status) = tunnel.child.try_wait()? {
                    let tail = tunnel.logs().join("\n");
                    let _ = tunnel.stop();
                    bail!("cloudflared exited during readiness check ({status}):\n{tail}");
                }
                if let Ok(resp) = agent.get(&health).call()
                    && resp.status() == 200
                {
                    break;
                }
                if Instant::now() >= ready_deadline {
                    push_log(
                        &tunnel.logs,
                        "Tunnel assigned URL but public DNS/edge check timed out; continuing anyway",
                    );
                    break;
                }
                thread::sleep(Duration::from_millis(500));
            }
        }

        tunnel.armed_exit.store(true, Ordering::Release);
        if let Some(status) = tunnel.child.try_wait()? {
            tunnel.armed_exit.store(false, Ordering::Release);
            let tail = tunnel.logs().join("\n");
            let _ = tunnel.stop();
            bail!("cloudflared exited right after startup ({status}):\n{tail}");
        }
        Ok(tunnel)
    }

    pub fn public_url(&self) -> &str {
        &self.public_url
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
        self.armed_exit.store(false, Ordering::Release);

        let _ = self.child.kill();
        let deadline = Instant::now() + STOP_TIMEOUT;
        while Instant::now() < deadline {
            if self.child.try_wait()?.is_some() {
                break;
            }
            thread::sleep(Duration::from_millis(25));
        }
        let _ = self.child.wait();
        for handle in self.readers.drain(..) {
            let _ = handle.join();
        }
        Ok(())
    }
}

impl Drop for CloudflareTunnel {
    fn drop(&mut self) {
        let _ = self.stop();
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

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::Compression;
    use flate2::write::GzEncoder;
    use std::io::Cursor;

    fn temp_root(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = env::temp_dir().join(format!("tabletop-tunnel-test-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        let mut h = Sha256::new();
        h.update(bytes);
        hex_lower(&h.finalize())
    }

    fn make_tgz(entry_name: &str, body: &[u8]) -> Vec<u8> {
        let mut tar_buf = Vec::new();
        let mut h = [0u8; 512];
        let nb = entry_name.as_bytes();
        h[..nb.len()].copy_from_slice(nb);
        h[100..108].copy_from_slice(b"0000755\0");
        h[108..116].copy_from_slice(b"0000000\0");
        h[116..124].copy_from_slice(b"0000000\0");
        let size_s = format!("{:011o}\0", body.len());
        h[124..136].copy_from_slice(size_s.as_bytes());
        h[136..148].copy_from_slice(b"00000000000\0");
        h[148..156].copy_from_slice(b"        ");
        h[156] = b'0';
        h[257..263].copy_from_slice(b"ustar\0");
        h[263..265].copy_from_slice(b"00");
        let sum: u32 = h.iter().map(|&b| u32::from(b)).sum();
        let sum_s = format!("{sum:06o}\0 ");
        h[148..156].copy_from_slice(sum_s.as_bytes());
        tar_buf.extend_from_slice(&h);
        tar_buf.extend_from_slice(body);
        let pad = (512 - (body.len() % 512)) % 512;
        tar_buf.extend(std::iter::repeat_n(0u8, pad));
        tar_buf.extend(std::iter::repeat_n(0u8, 1024));

        let mut gz = GzEncoder::new(Vec::new(), Compression::default());
        gz.write_all(&tar_buf).unwrap();
        gz.finish().unwrap()
    }

    #[test]
    fn parses_boxed_trycloudflare_urls_and_rejects_invalid_hosts() {
        let line = "2027-01-02T12:00:00Z INF |  https://foo-bar-123.trycloudflare.com  |";
        assert_eq!(
            parse_trycloudflare_url(line).as_deref(),
            Some("https://foo-bar-123.trycloudflare.com")
        );
        assert_eq!(
            parse_trycloudflare_url("Visit https://abc.trycloudflare.com/t/room123, please").as_deref(),
            Some("https://abc.trycloudflare.com")
        );
        assert_eq!(
            parse_trycloudflare_url("https://UPPER.trycloudflare.com").as_deref(),
            Some("https://upper.trycloudflare.com")
        );
        for bad in [
            "http://foo-bar.trycloudflare.com",
            "https://eviltrycloudflare.com",
            "https://a.b.trycloudflare.com",
            "https://-bad.trycloudflare.com",
            "https://bad-.trycloudflare.com",
            "https://foo_bar.trycloudflare.com",
            "https://user:pass@foo.trycloudflare.com",
            "https://trycloudflare.com",
        ] {
            assert_eq!(parse_trycloudflare_url(bad), None, "expected None for {bad}");
        }
    }

    #[test]
    fn installs_verified_raw_and_tgz_and_rejects_mismatch_or_cancel() {
        let root = temp_root("install");
        let cancel = AtomicBool::new(false);

        // Raw binary happy path.
        let raw_bytes = b"#!/bin/sh\necho ok\n";
        let raw_sha = sha256_hex(raw_bytes);
        let raw_dir = root.join("raw");
        let mut seen_progress = false;
        let bin = install_verified_artifact(
            Cursor::new(raw_bytes),
            &raw_sha,
            ArchiveFormat::RawBinary,
            &raw_dir,
            Some(raw_bytes.len() as u64),
            &cancel,
            |got, total| {
                if got == raw_bytes.len() as u64 && total == Some(raw_bytes.len() as u64) {
                    seen_progress = true;
                }
            },
        )
        .unwrap();
        assert!(seen_progress);
        assert_eq!(fs::read(&bin).unwrap(), raw_bytes);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&bin).unwrap().permissions().mode();
            assert_ne!(mode & 0o111, 0, "binary should be executable");
        }

        // Tgz happy path.
        let tgz_bytes = make_tgz(cloudflared_binary_name(), raw_bytes);
        let tgz_sha = sha256_hex(&tgz_bytes);
        let tgz_dir = root.join("tgz");
        let tgz_bin = install_verified_artifact(
            Cursor::new(&tgz_bytes),
            &tgz_sha,
            ArchiveFormat::Tgz,
            &tgz_dir,
            Some(tgz_bytes.len() as u64),
            &cancel,
            |_, _| {},
        )
        .unwrap();
        assert_eq!(fs::read(&tgz_bin).unwrap(), raw_bytes);

        // Mismatched SHA-256 must fail and clean up.
        let bad_dir = root.join("bad");
        assert!(
            install_verified_artifact(
                Cursor::new(raw_bytes),
                "0000000000000000000000000000000000000000000000000000000000000000",
                ArchiveFormat::RawBinary,
                &bad_dir,
                None,
                &cancel,
                |_, _| {},
            )
            .is_err()
        );
        assert!(!bad_dir.join(cloudflared_binary_name()).exists());
        assert!(!bad_dir.join(READY_MARKER).exists());

        // Pre-cancelled download must fail cleanly.
        let cancelled = AtomicBool::new(true);
        let cancel_dir = root.join("cancel");
        assert!(
            install_verified_artifact(
                Cursor::new(raw_bytes),
                &raw_sha,
                ArchiveFormat::RawBinary,
                &cancel_dir,
                None,
                &cancelled,
                |_, _| {},
            )
            .is_err()
        );
        assert!(!cancel_dir.join(".artifact.part").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn validates_version_directory_names_and_pins_all_desktop_platforms() {
        assert!(validate_version_dir(CLOUDFLARED_VERSION).is_ok());
        for bad in ["", ".", "..", "2026..12", ".hidden", "v1.", "a/b"] {
            assert!(validate_version_dir(bad).is_err(), "expected error for {bad}");
        }
        for (os, arch) in [
            ("linux", "x86_64"),
            ("linux", "aarch64"),
            ("windows", "x86_64"),
            ("macos", "aarch64"),
            ("macos", "x86_64"),
        ] {
            let asset = asset_for_platform(os, arch).unwrap();
            assert_eq!(asset.sha256.len(), 64);
            assert!(asset.download_url().contains(CLOUDFLARED_VERSION));
        }
    }

    #[cfg(unix)]
    #[test]
    fn spawns_parses_and_stops_fake_cloudflared_tunnel() {
        use std::os::unix::fs::PermissionsExt;

        let root = temp_root("spawn");
        let script = root.join("fake-cloudflared");
        fs::write(
            &script,
            "#!/bin/sh\necho '2027-01-02 INF +---------------------------------------------------+' >&2\necho '2027-01-02 INF |  https://smoke-test.trycloudflare.com            |' >&2\nsleep 30\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();

        let exited = Arc::new(AtomicBool::new(false));
        let exited_cb = Arc::clone(&exited);
        let mut config =
            CloudflareTunnelConfig::new(&script, Url::parse("http://127.0.0.1:37412/").unwrap());
        config.verify_public_reachability = false;
        config.startup_timeout = Duration::from_secs(5);
        config.on_exit = Some(Arc::new(move || {
            exited_cb.store(true, Ordering::Release);
        }));

        let mut tunnel = CloudflareTunnel::spawn(config).unwrap();
        assert!(tunnel.is_running());
        assert_eq!(tunnel.public_url(), "https://smoke-test.trycloudflare.com");
        assert!(tunnel.logs().iter().any(|l| l.contains("smoke-test.trycloudflare.com")));

        tunnel.stop().unwrap();
        assert!(!tunnel.is_running());
        assert!(!exited.load(Ordering::Acquire), "intentional stop must not fire on_exit");

        let _ = fs::remove_dir_all(&root);
    }
}
