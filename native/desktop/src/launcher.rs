use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, UdpSocket};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ureq::Agent;
use url::Url;

pub const ERR_ABORTED: i32 = -3;
const MAX_RECENT_SERVERS: usize = 6;
const MAX_PROFILE_VALUE_BYTES: usize = 2_500_000;
const ALLOWED_PROFILE_KEYS: [&str; 3] = ["profile", "portrait", "mat"];

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopState {
    #[serde(default)]
    pub last_remote_url: Option<String>,
    #[serde(default)]
    pub recent_servers: Vec<String>,
    #[serde(default)]
    pub lan: bool,
    #[serde(default)]
    pub public_url: Option<String>,
}

impl DesktopState {
    pub fn load(data_dir: &Path) -> Self {
        Self::load_path(&data_dir.join("desktop-state.json"))
    }

    pub fn load_path(path: &Path) -> Self {
        fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, data_dir: &Path) {
        self.save_path(&data_dir.join("desktop-state.json"));
    }

    pub fn save_path(&self, path: &Path) {
        let Ok(json) = serde_json::to_string_pretty(self) else {
            return;
        };
        write_atomic(path, json.as_bytes());
    }

    pub fn record_remote_server(&mut self, url: &str) {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            return;
        }
        self.last_remote_url = Some(trimmed.to_owned());
        self.recent_servers.retain(|u| u != trimmed);
        self.recent_servers.insert(0, trimmed.to_owned());
        self.recent_servers.truncate(MAX_RECENT_SERVERS);
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct PlayerProfileStore {
    #[serde(default)]
    pub entries: HashMap<String, Option<String>>,
}

impl PlayerProfileStore {
    pub fn load_path(path: &Path) -> Self {
        fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    pub fn save_path(&self, path: &Path) {
        let Ok(json) = serde_json::to_string(self) else {
            return;
        };
        write_atomic(path, json.as_bytes());
    }

    pub fn set_key(&mut self, key: &str, value: Option<String>) -> bool {
        if !ALLOWED_PROFILE_KEYS.contains(&key) {
            return false;
        }
        if value.as_ref().is_some_and(|v| v.len() > MAX_PROFILE_VALUE_BYTES) {
            return false;
        }
        if self.entries.get(key) == Some(&value) {
            return false;
        }
        self.entries.insert(key.to_owned(), value);
        true
    }

    pub fn seed_json(&self) -> String {
        let mut map = serde_json::Map::new();
        for key in ALLOWED_PROFILE_KEYS {
            if let Some(val) = self.entries.get(key) {
                match val {
                    Some(s) => {
                        map.insert(key.to_owned(), Value::String(s.clone()));
                    }
                    None => {
                        map.insert(key.to_owned(), Value::Null);
                    }
                }
            }
        }
        Value::Object(map).to_string()
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("json.tmp");
    if fs::write(&tmp, bytes).is_ok() {
        if fs::rename(&tmp, path).is_err() {
            let _ = fs::write(path, bytes);
            let _ = fs::remove_file(&tmp);
        }
    }
}

const LAUNCHER_HTML: &str = r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tabletop Desktop Launcher</title>
<style>
  :root { color-scheme: dark; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #141821; color: #f0f2f7; }
  main { width: min(680px, 92vw); padding: 28px; background: #1d2330; border: 1px solid #30394d; border-radius: 14px; box-shadow: 0 20px 60px rgba(0,0,0,.45); }
  h1 { margin: 0 0 8px; font-size: 24px; }
  h2 { margin: 20px 0 8px; font-size: 16px; color: #c7d0e2; }
  p.muted { margin: 0 0 14px; color: #9aa6be; font-size: 14px; }
  .error { margin: 0 0 16px; padding: 12px 14px; border-radius: 10px; border: 1px solid #a94442; background: #3b1e22; color: #ffd6d6; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 10px 0; }
  input[type=url], input[type=text] { flex: 1; min-width: 240px; padding: 9px 12px; border-radius: 8px; border: 1px solid #3c475f; background: #11151d; color: #f0f2f7; }
  button { padding: 9px 14px; border-radius: 8px; border: 1px solid #3c475f; background: #293246; color: #f0f2f7; cursor: pointer; font-weight: 500; }
  button.primary { background: #3b6fd8; border-color: #4f81ea; color: #fff; }
  button:hover { filter: brightness(1.08); }
  label { display: flex; gap: 8px; align-items: center; font-size: 14px; color: #d3dbeb; margin: 8px 0; }
  pre { max-height: 160px; overflow: auto; padding: 10px; border-radius: 8px; background: #0f131a; color: #b8c2d8; font-size: 12px; white-space: pre-wrap; }
  ul.recent { list-style: none; padding: 0; margin: 6px 0 0; }
  ul.recent li { margin: 4px 0; }
  ul.recent button { width: 100%; text-align: left; }
</style>
</head>
<body>
<main>
  <h1>Tabletop Desktop</h1>
  <p class="muted">Host a local or LAN card table without Node.js, or connect directly to a remote server or invite link.</p>
  <section id="errBox" class="error" hidden>
    <div id="errText"></div>
    <div class="row">
      <button id="retryBtn" class="primary">Retry</button>
      <button id="errStartBtn">Start local server</button>
      <button id="dismissErrBtn">Choose another server</button>
    </div>
  </section>
  <section id="quitBox" class="error" hidden>
    <div id="quitText"></div>
    <div class="row">
      <button id="quitStayBtn">Stay</button>
      <button id="quitConfirmBtn" class="primary">Quit anyway</button>
    </div>
  </section>

  <h2>Host locally</h2>
  <p class="muted" id="hostStatus">Local server stopped</p>
  <label><input id="lanCheck" type="checkbox"> Allow LAN / external connections (0.0.0.0)</label>
  <label><input id="tunnelCheck" type="checkbox"> <span id="tunnelCheckLabel">Share over internet (Cloudflare Quick Tunnel — one-time ~38 MB download)</span></label>
  <div class="row"><input id="publicUrl" type="url" placeholder="Optional PUBLIC_URL (e.g. https://table.example.com)"></div>
  <div class="row">
    <button id="startLocalBtn" class="primary">Start local server</button>
    <button id="openLocalBtn" hidden>Open local lobby</button>
    <button id="stopLocalBtn" hidden>Stop local</button>
    <button id="diagBtn">Copy redacted diagnostics</button>
  </div>
  <div class="row" id="tunnelRow" hidden>
    <span class="muted" id="tunnelStatus" style="margin:0;flex:1;">Tunnel stopped</span>
    <button id="startTunnelBtn">Share via Cloudflare</button>
    <button id="copyTunnelBtn" hidden>Copy public URL</button>
    <button id="stopTunnelBtn" hidden>Stop tunnel</button>
  </div>
  <pre id="logs" hidden></pre>

  <h2>Connect to a server</h2>
  <div class="row">
    <input id="remoteUrl" type="url" placeholder="https://table.example.com or http://192.168.1.5:3000/t/abc123">
    <button id="connectBtn" class="primary">Connect</button>
  </div>
  <ul id="recent" class="recent"></ul>
  <pre id="diagBox" hidden></pre>
</main>
<script>
(() => {
  const $ = id => document.getElementById(id);
  const send = payload => window.__nativeHost?.send(JSON.stringify(payload));
  let recentServers = [];
  const renderRecent = list => {
    recentServers = Array.isArray(list) ? list : [];
    const ul = $('recent');
    ul.innerHTML = '';
    for (const u of recentServers) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.textContent = u;
      b.onclick = () => { $('remoteUrl').value = u; send({ op: 'hostConnect', url: u }); };
      li.appendChild(b);
      ul.appendChild(li);
    }
  };
  window.__nativeHostDispatch = ev => {
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'hostState') {
      const parts = [ev.running ? `Running at ${ev.url}` : 'Local server stopped'];
      if (ev.dataDir) parts.push(`Data: ${ev.dataDir}`);
      if (ev.lan && ev.lanIps?.length) parts.push(`LAN: ${ev.lanIps.join(', ')}`);
      if (ev.running && ev.connectedPlayers > 0) parts.push(`${ev.connectedPlayers} player(s) connected`);
      $('hostStatus').textContent = parts.join(' · ');
      $('openLocalBtn').hidden = !ev.running;
      $('stopLocalBtn').hidden = !ev.running;
      $('lanCheck').checked = !!ev.lan;
      const t = ev.tunnel;
      const tState = t?.state || 'stopped';
      $('tunnelCheckLabel').textContent = t?.cached
        ? 'Share over internet (Cloudflare Quick Tunnel)'
        : 'Share over internet (Cloudflare Quick Tunnel — one-time ~38 MB download)';
      $('tunnelRow').hidden = !ev.running && tState === 'stopped';
      const fmtMb = b => `${(b / (1024 * 1024)).toFixed(1)} MB`;
      if (tState === 'downloading') {
        const prog = t.totalBytes ? `${fmtMb(t.downloadedBytes || 0)} / ${fmtMb(t.totalBytes)}` : fmtMb(t.downloadedBytes || 0);
        $('tunnelStatus').textContent = `Downloading cloudflared (${prog})…`;
      } else if (tState === 'starting') {
        $('tunnelStatus').textContent = 'Starting Cloudflare tunnel…';
      } else if (tState === 'running' && t.url) {
        $('tunnelStatus').textContent = `Public link: ${t.url}`;
      } else if (tState === 'error' && t.error) {
        $('tunnelStatus').textContent = `Tunnel error: ${t.error}`;
      } else {
        $('tunnelStatus').textContent = 'Public tunnel stopped';
      }
      $('startTunnelBtn').hidden = !ev.running || tState === 'downloading' || tState === 'starting' || tState === 'running';
      $('startTunnelBtn').textContent = t?.cached ? 'Share via Cloudflare' : 'Share via Cloudflare (~38 MB download)';
      $('copyTunnelBtn').hidden = tState !== 'running' || !t?.url;
      $('stopTunnelBtn').hidden = tState !== 'downloading' && tState !== 'starting' && tState !== 'running';
      $('copyTunnelBtn').onclick = () => { if (t?.url) navigator.clipboard?.writeText(t.url).catch(() => {}); };
      if (ev.publicUrl && document.activeElement !== $('publicUrl')) $('publicUrl').value = ev.publicUrl;
      if (ev.lastRemoteUrl && !$('remoteUrl').value && document.activeElement !== $('remoteUrl')) $('remoteUrl').value = ev.lastRemoteUrl;
      renderRecent(ev.recentServers);
      $('logs').hidden = !ev.logs?.length;
      if (ev.logs?.length) $('logs').textContent = ev.logs.slice(-40).join('\n');
      if (ev.error) {
        $('errBox').hidden = false;
        $('errText').textContent = ev.error;
        $('retryBtn').hidden = !ev.retryUrl;
      } else {
        $('errBox').hidden = true;
      }
      if (ev.running) {
        $('openLocalBtn').onclick = () => send({ op: 'hostConnect', url: ev.url });
      }
    } else if (ev.type === 'diagnostics') {
      const text = JSON.stringify(ev.report, null, 2);
      $('diagBox').hidden = false;
      $('diagBox').textContent = text;
      navigator.clipboard?.writeText(text).catch(() => {});
    } else if (ev.type === 'quitConfirm') {
      const p = ev.players ?? 0;
      const t = ev.tables ?? 0;
      $('quitText').textContent = `${p} player${p === 1 ? '' : 's'} ${p === 1 ? 'is' : 'are'} connected across ${t} hosted table${t === 1 ? '' : 's'}. Quit and disconnect them?`;
      $('quitBox').hidden = false;
    }
  };
  $('quitStayBtn').onclick = () => { $('quitBox').hidden = true; send({ op: 'cancelQuit' }); };
  $('quitConfirmBtn').onclick = () => { $('quitBox').hidden = true; send({ op: 'confirmQuit' }); };
  $('startLocalBtn').onclick = () => send({ op: 'hostStartLocal', lan: $('lanCheck').checked, publicUrl: $('publicUrl').value.trim() || null, tunnel: $('tunnelCheck').checked });
  $('errStartBtn').onclick = () => send({ op: 'hostStartLocal', lan: false, publicUrl: null, tunnel: false });
  $('stopLocalBtn').onclick = () => send({ op: 'hostStopLocal' });
  $('startTunnelBtn').onclick = () => send({ op: 'hostStartTunnel' });
  $('stopTunnelBtn').onclick = () => send({ op: 'hostStopTunnel' });
  $('retryBtn').onclick = () => send({ op: 'hostRetry' });
  $('dismissErrBtn').onclick = () => { $('errBox').hidden = true; $('remoteUrl').focus(); };
  $('diagBtn').onclick = () => send({ op: 'hostExportDiagnostics' });
  $('connectBtn').onclick = () => {
    const url = $('remoteUrl').value.trim();
    if (!url) return;
    renderRecent([url, ...recentServers.filter(u => u !== url)].slice(0, 6));
    send({ op: 'hostConnect', url });
  };
  $('remoteUrl').addEventListener('keydown', e => { if (e.key === 'Enter') $('connectBtn').click(); });
  send({ op: 'hostGetState' });
})();
</script>
</body>
</html>
"#;

pub struct LauncherServer {
    url: Url,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl LauncherServer {
    pub fn start() -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let addr = listener.local_addr()?;
        let url = Url::parse(&format!("http://127.0.0.1:{}/", addr.port())).expect("valid loopback url");
        let stop = Arc::new(AtomicBool::new(false));
        let stop_flag = Arc::clone(&stop);

        let handle = thread::Builder::new()
            .name("launcher-http".into())
            .spawn(move || {
                while !stop_flag.load(Ordering::Acquire) {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            let _ = stream.set_read_timeout(Some(Duration::from_millis(200)));
                            let mut buf = [0u8; 1024];
                            let _ = stream.read(&mut buf);
                            let body = LAUNCHER_HTML.as_bytes();
                            let header = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
                                body.len()
                            );
                            let _ = stream.write_all(header.as_bytes());
                            let _ = stream.write_all(body);
                            let _ = stream.flush();
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            thread::sleep(Duration::from_millis(25));
                        }
                        Err(_) => break,
                    }
                }
            })?;
        Ok(Self {
            url,
            stop,
            handle: Some(handle),
        })
    }

    pub fn url(&self) -> &Url {
        &self.url
    }
}

impl Drop for LauncherServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

/// Discovers local LAN IPv4 address without sending any network packets.
pub fn discover_lan_ips() -> Vec<String> {
    let mut ips = Vec::new();
    for target in ["8.8.8.8:80", "1.1.1.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0")
            && sock.connect(target).is_ok()
            && let Ok(addr) = sock.local_addr()
        {
            let ip = addr.ip();
            if ip.is_ipv4() && !ip.is_loopback() {
                let s = ip.to_string();
                if !ips.contains(&s) {
                    ips.push(s);
                }
            }
        }
    }
    ips
}

pub fn parse_admin_players(json: &Value) -> (usize, usize) {
    let Some(tables) = json.get("tables").and_then(Value::as_array) else {
        return (0, 0);
    };
    let mut players = 0usize;
    let mut active = 0usize;
    for t in tables {
        let here = t.get("here").and_then(Value::as_u64).unwrap_or(0) as usize;
        if here > 0 {
            players += here;
            active += 1;
        }
    }
    (players, active)
}

/// Queries the local sidecar's `/api/admin` to count connected players before closing.
pub fn query_connected_players(base_url: &Url) -> Option<(usize, usize)> {
    let endpoint = base_url.join("/api/admin").ok()?;
    let agent: Agent = Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_millis(800)))
        .build()
        .into();
    let resp = agent.get(endpoint.as_str()).call().ok()?;
    if resp.status() != 200 {
        return None;
    }
    let body = resp.into_body().read_to_string().ok()?;
    let parsed: Value = serde_json::from_str(&body).ok()?;
    Some(parse_admin_players(&parsed))
}

pub fn redact_text(input: &str) -> String {
    let mut out = input.to_owned();
    if let Ok(home) = std::env::var("HOME")
        && !home.is_empty()
    {
        out = out.replace(&home, "<home>");
    }
    if let Ok(user) = std::env::var("USERPROFILE")
        && !user.is_empty()
    {
        out = out.replace(&user, "<home>");
    }
    out = redact_trycloudflare_subdomains(&out);
    // Redact IPv4 literals.
    let tokens: Vec<String> = out
        .split_whitespace()
        .map(|tok| {
            let trimmed = tok.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != ':' && c != '=' && c != '/');
            if is_ipv4_like(trimmed) {
                tok.replace(trimmed, "<ip>")
            } else if let Some(idx) = tok.find("/t/") {
                let prefix = &tok[..idx + 3];
                let rest = &tok[idx + 3..];
                let end = rest.find(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-').unwrap_or(rest.len());
                if end >= 6 {
                    format!("{prefix}<room>{}", &rest[end..])
                } else {
                    tok.to_owned()
                }
            } else if tok.contains("key=") || tok.contains("token=") || tok.contains("secret=") {
                if let Some((k, _)) = tok.split_once('=') {
                    format!("{k}=<redacted>")
                } else {
                    tok.to_owned()
                }
            } else {
                tok.to_owned()
            }
        })
        .collect();
    tokens.join(" ")
}

fn redact_trycloudflare_subdomains(input: &str) -> String {
    const SUFFIX: &str = ".trycloudflare.com";
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(idx) = rest.find(SUFFIX) {
        let prefix = &rest[..idx];
        let sub_start = prefix
            .rfind(|c: char| !c.is_ascii_alphanumeric() && c != '-')
            .map(|p| p + 1)
            .unwrap_or(0);
        if sub_start < idx {
            out.push_str(&prefix[..sub_start]);
            out.push_str("<tunnel>");
            out.push_str(SUFFIX);
        } else {
            out.push_str(prefix);
            out.push_str(SUFFIX);
        }
        rest = &rest[idx + SUFFIX.len()..];
    }
    out.push_str(rest);
    out
}

fn is_ipv4_like(s: &str) -> bool {
    let host = s.split(':').next().unwrap_or(s);
    let mut parts = host.split('.');
    let mut count = 0usize;
    for p in &mut parts {
        if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) || !matches!(p.parse::<u16>(), Ok(0..=255)) {
            return false;
        }
        count += 1;
    }
    count == 4
}

pub fn build_redacted_diagnostics(
    adapter: &str,
    osr_mode: &str,
    summary: Value,
    logs: &[String],
) -> Value {
    let redacted_logs: Vec<String> = logs.iter().rev().take(40).rev().map(|l| redact_text(l)).collect();
    json!({
        "app": "tabletop-desktop",
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "gpu_adapter": adapter,
        "osr_mode": osr_mode,
        "metrics": summary,
        "logs_tail": redacted_logs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_admin_connected_players() {
        let v = json!({
            "tables": [
                { "id": "a", "here": 2 },
                { "id": "b", "here": 0 },
                { "id": "c", "here": 3 }
            ]
        });
        assert_eq!(parse_admin_players(&v), (5, 2));
    }

    #[test]
    fn redacts_ips_room_tokens_and_secrets() {
        let raw = "Connected 192.168.1.42:3000 room http://host/t/AbCdEf123456 key=supersecret";
        let red = redact_text(raw);
        assert!(!red.contains("192.168.1.42"));
        assert!(!red.contains("AbCdEf123456"));
        assert!(!red.contains("supersecret"));
        assert!(red.contains("<ip>"));
        assert!(red.contains("<room>"));
        assert!(red.contains("<redacted>"));
    }

    #[test]
    fn redacts_trycloudflare_subdomains_while_preserving_room_redaction() {
        let raw = "INF | https://secret-slug-123.trycloudflare.com/t/AbCdEf123456 |";
        let red = redact_text(raw);
        assert!(!red.contains("secret-slug-123"));
        assert!(!red.contains("AbCdEf123456"));
        assert!(red.contains("<tunnel>.trycloudflare.com/t/<room>"));
    }

    #[test]
    fn desktop_state_persists_dedupes_and_caps_recent_servers() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("tabletop-state-test-{nanos}.json"));
        let mut st = DesktopState::default();
        for i in 0..8 {
            st.record_remote_server(&format!("https://s{i}.example.com/"));
        }
        st.record_remote_server("https://s3.example.com/");
        st.lan = true;
        st.public_url = Some("https://pub.example.com".into());
        st.save_path(&path);

        let loaded = DesktopState::load_path(&path);
        assert_eq!(loaded.last_remote_url.as_deref(), Some("https://s3.example.com/"));
        assert_eq!(loaded.recent_servers.len(), 6);
        assert_eq!(loaded.recent_servers[0], "https://s3.example.com/");
        assert_eq!(loaded.recent_servers.iter().filter(|u| u.as_str() == "https://s3.example.com/").count(), 1);
        assert!(loaded.lan);
        assert_eq!(loaded.public_url.as_deref(), Some("https://pub.example.com"));
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn player_profile_store_filters_keys_caps_size_and_round_trips() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("tabletop-profile-test-{nanos}.json"));
        let mut store = PlayerProfileStore::default();
        assert!(store.set_key("profile", Some(r##"{"name":"Red","color":"#c04a44"}"##.into())));
        assert!(!store.set_key("profile", Some(r##"{"name":"Red","color":"#c04a44"}"##.into())));
        assert!(store.set_key("mat", Some("data:image/jpeg;base64,ABC".into())));
        assert!(store.set_key("portrait", Some("data:image/jpeg;base64,DEF".into())));
        assert!(!store.set_key("evil", Some("nope".into())));
        assert!(!store.set_key("mat", Some("x".repeat(MAX_PROFILE_VALUE_BYTES + 1))));
        store.save_path(&path);

        let mut loaded = PlayerProfileStore::load_path(&path);
        let seed: Value = serde_json::from_str(&loaded.seed_json()).unwrap();
        assert_eq!(seed["profile"], r##"{"name":"Red","color":"#c04a44"}"##);
        assert_eq!(seed["mat"], "data:image/jpeg;base64,ABC");
        assert_eq!(seed["portrait"], "data:image/jpeg;base64,DEF");

        assert!(loaded.set_key("mat", None));
        let seed2: Value = serde_json::from_str(&loaded.seed_json()).unwrap();
        assert!(seed2["mat"].is_null());
        let _ = fs::remove_file(&path);
    }
}
