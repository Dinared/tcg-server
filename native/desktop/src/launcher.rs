use std::io::{Read, Write};
use std::net::{TcpListener, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde_json::{Value, json};
use ureq::Agent;
use url::Url;

pub const ERR_ABORTED: i32 = -3;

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
  <div class="row"><input id="publicUrl" type="url" placeholder="Optional PUBLIC_URL (e.g. https://table.example.com)"></div>
  <div class="row">
    <button id="startLocalBtn" class="primary">Start local server</button>
    <button id="openLocalBtn" hidden>Open local lobby</button>
    <button id="stopLocalBtn" hidden>Stop local</button>
    <button id="diagBtn">Copy redacted diagnostics</button>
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
  const recentKey = 'tabletop_recent_servers';
  const loadRecent = () => { try { return JSON.parse(localStorage.getItem(recentKey) || '[]'); } catch { return []; } };
  const saveRecent = url => {
    const next = [url, ...loadRecent().filter(u => u !== url)].slice(0, 6);
    try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch {}
    renderRecent();
  };
  const renderRecent = () => {
    const ul = $('recent');
    ul.innerHTML = '';
    for (const u of loadRecent()) {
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
      if (ev.publicUrl && document.activeElement !== $('publicUrl')) $('publicUrl').value = ev.publicUrl;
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
  $('startLocalBtn').onclick = () => send({ op: 'hostStartLocal', lan: $('lanCheck').checked, publicUrl: $('publicUrl').value.trim() || null });
  $('errStartBtn').onclick = () => send({ op: 'hostStartLocal', lan: false, publicUrl: null });
  $('stopLocalBtn').onclick = () => send({ op: 'hostStopLocal' });
  $('retryBtn').onclick = () => send({ op: 'hostRetry' });
  $('dismissErrBtn').onclick = () => { $('errBox').hidden = true; $('remoteUrl').focus(); };
  $('diagBtn').onclick = () => send({ op: 'hostExportDiagnostics' });
  $('connectBtn').onclick = () => {
    const url = $('remoteUrl').value.trim();
    if (!url) return;
    saveRecent(url);
    send({ op: 'hostConnect', url });
  };
  $('remoteUrl').addEventListener('keydown', e => { if (e.key === 'Enter') $('connectBtn').click(); });
  renderRecent();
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
}
