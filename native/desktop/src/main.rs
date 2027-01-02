#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]

mod background;
mod cef_host;
mod clipboard;
mod dice;
mod effects;
mod figures;
mod glb;
mod holograms;
mod input;
mod launcher;
mod metrics;
mod models;
mod post;
mod renderer;
mod room;
mod rt;
mod rt_face;
mod scene;
mod sprites;
mod text;
mod textures;

use std::collections::VecDeque;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use cef::{
    BrowserSettings, CefString, ImplBrowser, ImplBrowserHost, ImplFrame, RuntimeStyle, Settings,
    WindowInfo,
};
use background::SITE_COUNT;
use cef_host::{
    AppShared, ClientShared, HostCommand, UserEvent, dispatch_clipboard_copy,
    dispatch_clipboard_paste, dispatch_clipboard_result, dispatch_host_event,
    dispatch_render_nameplate, dispatch_render_seat_portrait,
};
use effects::{AuraInstance, ParticleInput};
use input::{ClipboardShortcut, InputState, KeyIntercept};
use text::TextTextureRequest;
use launcher::{
    DesktopState, LauncherServer, PlayerProfileStore, build_redacted_diagnostics, discover_lan_ips,
    query_connected_players,
};
use metrics::Metrics;
use renderer::Renderer;
use scene::{
    DaylightState, FigureLayout, FrameArm, FrameAura, FrameCard, FrameDie, FrameFigure,
    FrameHologram, FramePaper, FrameProp, FrameScrap, FrameSprite, LiveCard, MatLayout,
    MatPrintState, PrintMarkLayout, PrintWordLayout, RenderOptions, ResolvedMark, SeatLayout,
    SharedZonePrintLayout, TableScene, ZoneLayout, parse_hex_color,
};
use serde_json::json;
use tabletop_client::connection::Destination;
use tabletop_client::server_config::discover_server_txt;
use tabletop_client::sidecar::{Sidecar, SidecarConfig, default_data_dir, set_sidecar_public_url};
use tabletop_client::tunnel::{
    CloudflareTunnel, CloudflareTunnelConfig, cloudflared_cache_root, ensure_cloudflared_binary,
    is_cloudflared_cached,
};
use url::Url;
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Fullscreen, Window, WindowId};

const USAGE: &str = "Usage: tabletop-desktop [URL] [OPTIONS]
  --server-bin PATH       Path to bundled tabletop-server sidecar binary
  --runtime-dir PATH      Directory containing bundled CEF runtime resources/locales
  --data-dir PATH         Data directory for local sidecar and CEF cache
  --auto-host             Start a local loopback sidecar immediately instead of the launcher
  --temp-profile          Use a temporary CEF profile removed on exit
  --osr-mode MODE         auto | gpu | cpu (default: auto)
  --stress                Start in 6-seat / 300-visible-card stress scene
  --benchmark-secs SECS   Run for SECS seconds, print JSON metrics, and exit
  --eval-js JS            Run JS in main frame after initial load
  --eval-delay-ms MS      Delay before running --eval-js (default: 500)
  --fake-audio-device     Enable Chromium fake audio capture for automated voice tests
  --width PX              Initial logical window width (default: 1280)
  --height PX             Initial logical window height (default: 720)
  --help, -h              Show this help";

#[derive(Clone, Copy, PartialEq, Eq)]
enum OsrModeArg {
    Auto,
    Gpu,
    Cpu,
}

impl OsrModeArg {
    fn as_str(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Gpu => "gpu",
            Self::Cpu => "cpu",
        }
    }
}

struct Options {
    url: Option<String>,
    server_bin: Option<PathBuf>,
    runtime_dir: Option<PathBuf>,
    data_dir: PathBuf,
    auto_host: bool,
    temp_profile: bool,
    osr_mode: OsrModeArg,
    stress: bool,
    benchmark_secs: Option<f64>,
    eval_js: Option<String>,
    eval_delay_ms: u64,
    width: u32,
    height: u32,
}

impl Options {
    fn parse() -> Result<Option<Self>> {
        let mut args = env::args().skip(1);
        let mut url = None;
        let mut server_bin = None;
        let mut runtime_dir = env::var_os("TABLETOP_RUNTIME_DIR").map(PathBuf::from);
        let mut data_dir = default_data_dir();
        let mut auto_host = false;
        let mut temp_profile = false;
        let mut osr_mode = OsrModeArg::Auto;
        let mut stress = false;
        let mut benchmark_secs = None;
        let mut eval_js = None;
        let mut eval_delay_ms = 500u64;
        let mut width = 1280u32;
        let mut height = 720u32;

        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--help" | "-h" => return Ok(None),
                "--server-bin" => {
                    server_bin = Some(PathBuf::from(
                        args.next().context("--server-bin requires a path")?,
                    ));
                }
                "--runtime-dir" => {
                    runtime_dir = Some(PathBuf::from(
                        args.next().context("--runtime-dir requires a path")?,
                    ));
                }
                "--data-dir" => {
                    data_dir = PathBuf::from(args.next().context("--data-dir requires a path")?);
                }
                "--auto-host" => auto_host = true,
                "--temp-profile" => temp_profile = true,
                "--osr-mode" => {
                    let val = args.next().context("--osr-mode requires auto|gpu|cpu")?;
                    osr_mode = match val.as_str() {
                        "auto" => OsrModeArg::Auto,
                        "gpu" => OsrModeArg::Gpu,
                        "cpu" => OsrModeArg::Cpu,
                        _ => bail!("Invalid --osr-mode '{val}', expected auto, gpu, or cpu"),
                    };
                }
                "--stress" => stress = true,
                "--benchmark-secs" => {
                    let val = args.next().context("--benchmark-secs requires a number")?;
                    benchmark_secs = Some(val.parse::<f64>().context("Invalid --benchmark-secs")?);
                }
                "--eval-js" => {
                    eval_js = Some(args.next().context("--eval-js requires JavaScript")?);
                }
                "--eval-delay-ms" => {
                    let val = args.next().context("--eval-delay-ms requires milliseconds")?;
                    eval_delay_ms = val.parse::<u64>().context("Invalid --eval-delay-ms")?;
                }
                "--fake-audio-device" => {
                    // Handled before cef::execute_process via early_fake_audio.
                }
                "--width" => {
                    let val = args.next().context("--width requires pixels")?;
                    width = val.parse::<u32>().context("Invalid --width")?;
                }
                "--height" => {
                    let val = args.next().context("--height requires pixels")?;
                    height = val.parse::<u32>().context("Invalid --height")?;
                }
                _ if arg.starts_with("--") => {
                    // Ignore Chromium/CEF flags passed through on restart.
                }
                _ if arg.starts_with('-') => bail!("Unknown option {arg}\n{USAGE}"),
                _ => {
                    if url.is_none() {
                        url = Some(arg);
                    }
                }
            }
        }

        Ok(Some(Self {
            url,
            server_bin,
            runtime_dir,
            data_dir,
            auto_host,
            temp_profile,
            osr_mode,
            stress,
            benchmark_secs,
            eval_js,
            eval_delay_ms,
            width: width.max(320),
            height: height.max(240),
        }))
    }
}

fn find_sidecar_binary(explicit: Option<PathBuf>) -> Result<PathBuf> {
    if let Some(path) = explicit {
        return Ok(path);
    }
    if let Some(env_bin) = env::var_os("TABLETOP_SERVER_BIN") {
        let path = PathBuf::from(env_bin);
        if path.is_file() {
            return Ok(path);
        }
    }
    let bin_name = if cfg!(windows) {
        "tabletop-server.exe"
    } else {
        "tabletop-server"
    };
    let mut candidates = Vec::new();
    if let Ok(exe) = env::current_exe()
        && let Some(dir) = exe.parent()
    {
        candidates.push(dir.join(bin_name));
        candidates.push(dir.join("../../..").join("target/sidecar").join(bin_name));
        candidates.push(dir.join("../..").join("target/sidecar").join(bin_name));
    }
    candidates.push(PathBuf::from("native/target/sidecar").join(bin_name));
    candidates.push(PathBuf::from("target/sidecar").join(bin_name));

    candidates
        .into_iter()
        .find(|p| p.is_file())
        .with_context(|| format!("Could not find bundled sidecar binary {bin_name}; pass --server-bin or build native/sidecar"))
}

struct InitialTarget {
    target_url: Url,
    sidecar: Option<Sidecar>,
    launcher: Option<LauncherServer>,
    last_retry_url: Option<Url>,
    launcher_error: Option<String>,
}

fn destination_url(dest: Destination) -> Result<Url> {
    match dest.room {
        Some(room) => dest
            .base
            .join(&format!("/t/{room}"))
            .context("Could not build room URL"),
        None => Ok(dest.base),
    }
}

const DEFAULT_LOCAL_SIDECAR_PORT: u16 = 37412;

fn spawn_local_sidecar(
    options: &Options,
    lan: bool,
    public_url: Option<String>,
) -> Result<Sidecar> {
    let sidecar_bin = find_sidecar_binary(options.server_bin.clone())?;
    let mut config = SidecarConfig::new(&sidecar_bin, &options.data_dir);
    config.host = if lan {
        "0.0.0.0".into()
    } else {
        "127.0.0.1".into()
    };
    // Prefer a stable port so localStorage origin stays constant across launches.
    config.port = if std::net::TcpListener::bind((config.host.as_str(), DEFAULT_LOCAL_SIDECAR_PORT)).is_ok() {
        DEFAULT_LOCAL_SIDECAR_PORT
    } else {
        0
    };
    config.public_url = public_url.filter(|s| !s.trim().is_empty());
    eprintln!(
        "[desktop] Spawning bundled sidecar {} (host={})",
        sidecar_bin.display(),
        config.host
    );
    let sidecar = Sidecar::spawn(config)?;
    eprintln!(
        "[desktop] Sidecar ready at {} (pid {})",
        sidecar.url(),
        sidecar.pid()
    );
    Ok(sidecar)
}

fn open_launcher_target(error: Option<String>, retry_url: Option<Url>) -> Result<InitialTarget> {
    let launcher = LauncherServer::start().context("Could not start local launcher HTTP server")?;
    let target_url = launcher.url().clone();
    if let Some(err) = &error {
        eprintln!("[desktop] Opening launcher recovery: {err}");
    }
    Ok(InitialTarget {
        target_url,
        sidecar: None,
        launcher: Some(launcher),
        last_retry_url: retry_url,
        launcher_error: error,
    })
}

fn resolve_initial_target(options: &Options) -> Result<InitialTarget> {
    if let Some(raw) = &options.url {
        return match Destination::parse(raw).and_then(destination_url) {
            Ok(url) => Ok(InitialTarget {
                target_url: url.clone(),
                sidecar: None,
                launcher: None,
                last_retry_url: Some(url),
                launcher_error: None,
            }),
            Err(err) => open_launcher_target(Some(format!("Invalid server URL '{raw}': {err}")), None),
        };
    }
    match discover_server_txt() {
        Ok(Some((path, dest))) => {
            eprintln!("[desktop] Using server.txt from {}", path.display());
            match destination_url(dest) {
                Ok(url) => {
                    return Ok(InitialTarget {
                        target_url: url.clone(),
                        sidecar: None,
                        launcher: None,
                        last_retry_url: Some(url),
                        launcher_error: None,
                    });
                }
                Err(err) => {
                    return open_launcher_target(
                        Some(format!("Invalid URL in {}: {err}", path.display())),
                        None,
                    );
                }
            }
        }
        Ok(None) => {}
        Err(err) => {
            return open_launcher_target(Some(format!("Invalid server.txt: {err}")), None);
        }
    }
    if options.auto_host {
        let sidecar = spawn_local_sidecar(options, false, None)?;
        let url = sidecar.url().clone();
        return Ok(InitialTarget {
            target_url: url.clone(),
            sidecar: Some(sidecar),
            launcher: None,
            last_retry_url: Some(url),
            launcher_error: None,
        });
    }
    open_launcher_target(None, None)
}

#[derive(Clone, Debug)]
enum TunnelPhase {
    Stopped,
    Downloading {
        downloaded: u64,
        total: Option<u64>,
    },
    Starting,
    Running {
        url: String,
    },
    Error(String),
}

struct TunnelController {
    generation: u64,
    cancel: Arc<AtomicBool>,
    phase: TunnelPhase,
    active: Option<CloudflareTunnel>,
    last_logs: Vec<String>,
}

impl Default for TunnelController {
    fn default() -> Self {
        Self {
            generation: 0,
            cancel: Arc::new(AtomicBool::new(false)),
            phase: TunnelPhase::Stopped,
            active: None,
            last_logs: Vec::new(),
        }
    }
}

impl TunnelController {
    fn snapshot_json(&self) -> serde_json::Value {
        let cached = is_cloudflared_cached(&cloudflared_cache_root());
        match &self.phase {
            TunnelPhase::Stopped => json!({
                "state": "stopped",
                "url": null,
                "error": null,
                "downloadedBytes": 0,
                "totalBytes": null,
                "cached": cached,
            }),
            TunnelPhase::Downloading { downloaded, total } => json!({
                "state": "downloading",
                "url": null,
                "error": null,
                "downloadedBytes": downloaded,
                "totalBytes": total,
                "cached": cached,
            }),
            TunnelPhase::Starting => json!({
                "state": "starting",
                "url": null,
                "error": null,
                "downloadedBytes": 0,
                "totalBytes": null,
                "cached": cached,
            }),
            TunnelPhase::Running { url } => json!({
                "state": "running",
                "url": url,
                "error": null,
                "downloadedBytes": 0,
                "totalBytes": null,
                "cached": cached,
            }),
            TunnelPhase::Error(err) => json!({
                "state": "error",
                "url": null,
                "error": err,
                "downloadedBytes": 0,
                "totalBytes": null,
                "cached": cached,
            }),
        }
    }

    fn logs(&self) -> Vec<String> {
        if let Some(active) = &self.active {
            active.logs()
        } else {
            self.last_logs.clone()
        }
    }
}

struct DesktopAppState {
    options: Options,
    target_url: Url,
    sidecar: Option<Sidecar>,
    tunnel: Arc<Mutex<TunnelController>>,
    launcher: Option<LauncherServer>,
    last_retry_url: Option<Url>,
    launcher_error: Option<String>,
    pending_host_state_push: bool,
    desktop_state: DesktopState,
    player_profile: PlayerProfileStore,
    profile_path: Option<PathBuf>,
    local_lan: bool,
    local_public_url: Option<String>,
    quit_confirmed: bool,
    quit_prompt_active: bool,
    force_close_pending: bool,
    app_shared: Arc<AppShared>,
    proxy: winit::event_loop::EventLoopProxy<UserEvent>,
    window: Option<Arc<Window>>,
    client_shared: Option<Arc<ClientShared>>,
    input: InputState,
    scene: TableScene,
    metrics: Arc<Mutex<Metrics>>,
    use_shared_texture: bool,
    target_fps: i32,
    last_frame_at: Option<Instant>,
    last_cef_pump: Option<Instant>,
    benchmark_start: Option<Instant>,
    load_detected_at: Option<Instant>,
    paste_in_flight: Arc<AtomicBool>,
    closing: bool,
}

impl DesktopAppState {
    fn spawn_clipboard_paste(&self) {
        if self.paste_in_flight.swap(true, Ordering::AcqRel) {
            return;
        }
        let in_flight = Arc::clone(&self.paste_in_flight);
        let proxy = self.proxy.clone();
        let spawned = thread::Builder::new()
            .name("clipboard-paste".into())
            .spawn(move || {
                let res = clipboard::read_text();
                in_flight.store(false, Ordering::Release);
                match res {
                    Ok(text) => {
                        let _ = proxy.send_event(UserEvent::ClipboardPaste(text));
                    }
                    Err(err) => {
                        eprintln!("[clipboard] read failed: {err}");
                    }
                }
            });
        if let Err(err) = spawned {
            self.paste_in_flight.store(false, Ordering::Release);
            eprintln!("[clipboard] could not spawn paste thread: {err}");
        }
    }

    fn spawn_clipboard_write(&self, id: u64, text: String) {
        let proxy = self.proxy.clone();
        let spawned = thread::Builder::new()
            .name("clipboard-write".into())
            .spawn(move || {
                let res = clipboard::write_text(&text);
                if id > 0 {
                    let (ok, error) = match res {
                        Ok(()) => (true, None),
                        Err(err) => {
                            eprintln!("[clipboard] write failed: {err}");
                            (false, Some(err))
                        }
                    };
                    let _ = proxy.send_event(UserEvent::ClipboardResult {
                        id,
                        ok,
                        text: None,
                        error,
                    });
                } else if let Err(err) = res {
                    eprintln!("[clipboard] write failed: {err}");
                }
            });
        if let Err(err) = spawned {
            eprintln!("[clipboard] could not spawn write thread: {err}");
            if id > 0 {
                let _ = self.proxy.send_event(UserEvent::ClipboardResult {
                    id,
                    ok: false,
                    text: None,
                    error: Some(err.to_string()),
                });
            }
        }
    }

    fn spawn_clipboard_read(&self, id: u64) {
        let proxy = self.proxy.clone();
        let spawned = thread::Builder::new()
            .name("clipboard-read".into())
            .spawn(move || {
                let (ok, text, error) = match clipboard::read_text() {
                    Ok(t) => (true, Some(t), None),
                    Err(err) => {
                        eprintln!("[clipboard] read failed: {err}");
                        (false, None, Some(err))
                    }
                };
                let _ = proxy.send_event(UserEvent::ClipboardResult {
                    id,
                    ok,
                    text,
                    error,
                });
            });
        if let Err(err) = spawned {
            eprintln!("[clipboard] could not spawn read thread: {err}");
            let _ = self.proxy.send_event(UserEvent::ClipboardResult {
                id,
                ok: false,
                text: None,
                error: Some(err.to_string()),
            });
        }
    }

    fn create_browser(&self, shared: Arc<ClientShared>, shared_texture: bool) {
        let [lw, lh] = shared.logical_size.lock().map(|g| *g).unwrap_or([1280, 720]);
        let window_info = WindowInfo {
            windowless_rendering_enabled: 1,
            shared_texture_enabled: i32::from(shared_texture),
            external_begin_frame_enabled: 0,
            runtime_style: RuntimeStyle::ALLOY,
            bounds: cef::Rect {
                x: 0,
                y: 0,
                width: lw.max(1),
                height: lh.max(1),
            },
            ..Default::default()
        };
        let browser_settings = BrowserSettings {
            windowless_frame_rate: self.target_fps.clamp(60, 240),
            background_color: 0x0000_0000,
            ..Default::default()
        };
        let mut client = cef_host::make_client(shared);
        let url = CefString::from(self.target_url.as_str());
        let ok = cef::browser_host_create_browser(
            Some(&window_info),
            Some(&mut client),
            Some(&url),
            Some(&browser_settings),
            None,
            None,
        );
        if ok == 0 {
            eprintln!("[desktop] browser_host_create_browser returned 0");
        }
    }

    fn ensure_launcher(&mut self) -> Option<Url> {
        if self.launcher.is_none() {
            match LauncherServer::start() {
                Ok(server) => self.launcher = Some(server),
                Err(err) => {
                    eprintln!("[desktop] Failed to start launcher server: {err}");
                    return None;
                }
            }
        }
        self.launcher.as_ref().map(|s| s.url().clone())
    }

    fn navigate_to(&mut self, url: &Url) {
        self.target_url = url.clone();
        if let Some(shared) = &self.client_shared {
            if let Ok(mut loaded) = shared.main_frame_loaded.lock() {
                *loaded = false;
            }
            if let Ok(mut err) = shared.load_error.lock() {
                *err = None;
            }
            if let Some(frame) = shared.main_frame() {
                frame.load_url(Some(&CefString::from(url.as_str())));
            }
        }
    }

    fn restore_sidecar_public_url(&mut self) {
        if let Some(sidecar_url) = self
            .sidecar
            .as_mut()
            .and_then(|s| s.is_running().then(|| s.url().clone()))
        {
            let manual = self.local_public_url.clone();
            let _ = thread::Builder::new()
                .name("sidecar-public-url".into())
                .spawn(move || {
                    if let Err(err) = set_sidecar_public_url(&sidecar_url, manual.as_deref()) {
                        eprintln!("[tunnel] Could not restore sidecar PUBLIC_URL: {err:#}");
                    }
                });
        }
    }

    fn stop_tunnel(&mut self, restore_sidecar_url: bool) {
        let old = {
            let mut ctrl = match self.tunnel.lock() {
                Ok(g) => g,
                Err(e) => e.into_inner(),
            };
            ctrl.cancel.store(true, Ordering::Release);
            ctrl.generation = ctrl.generation.wrapping_add(1);
            ctrl.phase = TunnelPhase::Stopped;
            let active = ctrl.active.take();
            if let Some(t) = &active {
                ctrl.last_logs = t.logs();
            }
            active
        };
        if let Some(mut tunnel) = old {
            let _ = tunnel.stop();
        }
        if restore_sidecar_url {
            self.restore_sidecar_public_url();
        }
        self.push_host_state();
    }

    fn start_tunnel(&mut self) {
        let Some(sidecar_url) = self
            .sidecar
            .as_mut()
            .and_then(|s| s.is_running().then(|| s.url().clone()))
        else {
            if let Ok(mut ctrl) = self.tunnel.lock() {
                ctrl.phase = TunnelPhase::Error("Start the local server first".into());
            }
            self.push_host_state();
            return;
        };

        let cache_root = cloudflared_cache_root();
        let cached = is_cloudflared_cached(&cache_root);
        let (generation, cancel, old) = {
            let mut ctrl = match self.tunnel.lock() {
                Ok(g) => g,
                Err(e) => e.into_inner(),
            };
            ctrl.cancel.store(true, Ordering::Release);
            ctrl.generation = ctrl.generation.wrapping_add(1);
            let generation = ctrl.generation;
            let cancel = Arc::new(AtomicBool::new(false));
            ctrl.cancel = Arc::clone(&cancel);
            ctrl.phase = if cached {
                TunnelPhase::Starting
            } else {
                TunnelPhase::Downloading {
                    downloaded: 0,
                    total: None,
                }
            };
            ctrl.last_logs.clear();
            let old = ctrl.active.take();
            (generation, cancel, old)
        };
        if let Some(mut prev) = old {
            let _ = prev.stop();
        }
        self.push_host_state();

        let tunnel_slot = Arc::clone(&self.tunnel);
        let proxy = self.proxy.clone();
        let spawned = thread::Builder::new()
            .name("tunnel-worker".into())
            .spawn(move || {
                let mut last_notify = Instant::now() - Duration::from_secs(1);
                let bin_res = ensure_cloudflared_binary(&cache_root, &cancel, |downloaded, total| {
                    let is_done = total.is_some_and(|t| downloaded >= t);
                    if !is_done && last_notify.elapsed() < Duration::from_millis(200) {
                        return;
                    }
                    last_notify = Instant::now();
                    let updated = if let Ok(mut ctrl) = tunnel_slot.lock() {
                        if ctrl.generation == generation && !cancel.load(Ordering::Acquire) {
                            ctrl.phase = TunnelPhase::Downloading { downloaded, total };
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };
                    if updated {
                        let _ = proxy.send_event(UserEvent::TunnelChanged);
                    }
                });

                let binary = match bin_res {
                    Ok(path) => path,
                    Err(err) => {
                        if !cancel.load(Ordering::Acquire)
                            && let Ok(mut ctrl) = tunnel_slot.lock()
                            && ctrl.generation == generation
                        {
                            ctrl.phase = TunnelPhase::Error(format!("{err:#}"));
                            drop(ctrl);
                            let _ = proxy.send_event(UserEvent::TunnelChanged);
                        }
                        return;
                    }
                };

                {
                    if let Ok(mut ctrl) = tunnel_slot.lock() {
                        if ctrl.generation != generation || cancel.load(Ordering::Acquire) {
                            return;
                        }
                        ctrl.phase = TunnelPhase::Starting;
                    }
                    let _ = proxy.send_event(UserEvent::TunnelChanged);
                }

                let exit_proxy = proxy.clone();
                let mut cfg = CloudflareTunnelConfig::new(binary, sidecar_url.clone());
                cfg.cancel = Arc::clone(&cancel);
                cfg.on_exit = Some(Arc::new(move || {
                    let _ = exit_proxy.send_event(UserEvent::TunnelChanged);
                }));

                let tunnel = match CloudflareTunnel::spawn(cfg) {
                    Ok(t) => t,
                    Err(err) => {
                        if !cancel.load(Ordering::Acquire)
                            && let Ok(mut ctrl) = tunnel_slot.lock()
                            && ctrl.generation == generation
                        {
                            ctrl.phase = TunnelPhase::Error(format!("{err:#}"));
                            drop(ctrl);
                            let _ = proxy.send_event(UserEvent::TunnelChanged);
                        }
                        return;
                    }
                };

                let public_url = tunnel.public_url().to_owned();
                let should_sync = {
                    let mut ctrl = match tunnel_slot.lock() {
                        Ok(g) => g,
                        Err(e) => e.into_inner(),
                    };
                    if ctrl.generation != generation || cancel.load(Ordering::Acquire) {
                        false
                    } else {
                        ctrl.active = Some(tunnel);
                        ctrl.phase = TunnelPhase::Running {
                            url: public_url.clone(),
                        };
                        true
                    }
                };
                if !should_sync {
                    return;
                }
                if let Err(err) = set_sidecar_public_url(&sidecar_url, Some(&public_url)) {
                    eprintln!("[tunnel] Could not update sidecar PUBLIC_URL: {err:#}");
                }
                let _ = proxy.send_event(UserEvent::TunnelChanged);
            });

        if let Err(err) = spawned {
            if let Ok(mut ctrl) = self.tunnel.lock()
                && ctrl.generation == generation
            {
                ctrl.phase = TunnelPhase::Error(format!("Could not start tunnel thread: {err}"));
            }
            self.push_host_state();
        }
    }

    fn push_host_state(&mut self) {
        let Some(frame) = self.client_shared.as_ref().and_then(|s| s.main_frame()) else {
            return;
        };
        let running = self.sidecar.as_mut().is_some_and(Sidecar::is_running);
        let url = self.sidecar.as_ref().map(|s| s.url().to_string());
        let (connected_players, active_tables) = if running {
            self.sidecar
                .as_ref()
                .and_then(|s| query_connected_players(s.url()))
                .unwrap_or((0, 0))
        } else {
            (0, 0)
        };
        let logs = self
            .sidecar
            .as_ref()
            .map(Sidecar::logs)
            .unwrap_or_default();
        let lan_ips = if self.local_lan {
            discover_lan_ips()
        } else {
            Vec::new()
        };
        let tunnel = self
            .tunnel
            .lock()
            .map(|c| c.snapshot_json())
            .unwrap_or_else(|e| e.into_inner().snapshot_json());
        let payload = json!({
            "type": "hostState",
            "running": running,
            "lan": self.local_lan,
            "url": url,
            "publicUrl": self.local_public_url,
            "tunnel": tunnel,
            "lastRemoteUrl": self.desktop_state.last_remote_url,
            "recentServers": self.desktop_state.recent_servers,
            "dataDir": self.options.data_dir.display().to_string(),
            "lanIps": lan_ips,
            "connectedPlayers": connected_players,
            "activeTables": active_tables,
            "logs": logs,
            "error": self.launcher_error,
            "retryUrl": self.last_retry_url.as_ref().map(Url::as_str),
        });
        dispatch_host_event(&frame, &payload);
    }

    fn metrics_summary_json(&self) -> serde_json::Value {
        let (width, height, adapter, supports_dmabuf, present_mode) = self
            .client_shared
            .as_ref()
            .and_then(|s| s.renderer.lock().ok())
            .map(|r| {
                (
                    r.logical_size[0],
                    r.logical_size[1],
                    r.adapter_info.clone(),
                    r.supports_dmabuf,
                    r.present_mode_name.clone(),
                )
            })
            .unwrap_or((
                self.options.width,
                self.options.height,
                "unknown".into(),
                false,
                "unknown".into(),
            ));
        self.metrics
            .lock()
            .ok()
            .map(|m| {
                m.summary_json(
                    width,
                    height,
                    self.scene.last_card_count,
                    self.scene.last_seat_count,
                    &adapter,
                    supports_dmabuf,
                    &present_mode,
                )
            })
            .unwrap_or_else(|| json!({}))
    }

    fn maybe_handle_load_error(&mut self) {
        let err = self
            .client_shared
            .as_ref()
            .and_then(|s| s.load_error.lock().ok().and_then(|mut g| g.take()));
        let Some((failed_url, code, text)) = err else {
            return;
        };
        if self
            .launcher
            .as_ref()
            .is_some_and(|l| failed_url.starts_with(l.url().as_str()))
        {
            eprintln!("[desktop] Launcher page load error ({code}): {text}");
            return;
        }
        eprintln!("[desktop] Failed to load {failed_url} ({code}): {text}");
        if let Ok(parsed) = Url::parse(&failed_url) {
            self.last_retry_url = Some(parsed);
        }
        self.launcher_error = Some(format!("Could not reach {failed_url}: {text} (code {code})"));
        self.pending_host_state_push = true;
        if let Some(launcher_url) = self.ensure_launcher() {
            self.navigate_to(&launcher_url);
        }
    }

    fn flush_ready_sprites(&self) {
        let Some(shared) = &self.client_shared else {
            return;
        };
        if !shared.main_frame_loaded.lock().is_ok_and(|g| *g) {
            return;
        }
        let Some(frame) = shared.main_frame() else {
            return;
        };
        let (ready_urls, failed_urls) = match shared.renderer.lock() {
            Ok(mut r) => (
                r.textures.take_ready_sprite_urls(),
                r.textures.take_failed_sprite_urls(),
            ),
            Err(_) => return,
        };
        if !ready_urls.is_empty() {
            dispatch_host_event(&frame, &json!({ "type": "spriteReady", "urls": ready_urls }));
        }
        if !failed_urls.is_empty() {
            dispatch_host_event(&frame, &json!({ "type": "spriteFailed", "urls": failed_urls }));
        }
    }

    fn flush_text_requests(&self) {
        let Some(shared) = &self.client_shared else {
            return;
        };
        if !shared.main_frame_loaded.lock().is_ok_and(|g| *g) {
            return;
        }
        let Some(frame) = shared.main_frame() else {
            return;
        };
        let requests = match shared.renderer.lock() {
            Ok(mut r) => r.take_pending_text_requests(),
            Err(_) => return,
        };
        for req in requests {
            match req {
                TextTextureRequest::Nameplate { key, label, color } => {
                    dispatch_render_nameplate(&frame, &key, &label, &color);
                }
                TextTextureRequest::SeatPortrait { key, seat } => {
                    dispatch_render_seat_portrait(&frame, &key, seat);
                }
            }
        }
    }

    fn drain_commands(&mut self) {
        let Some(shared) = self.client_shared.clone() else {
            return;
        };
        let pending: Vec<HostCommand> = match shared.commands.lock() {
            Ok(mut q) => q.drain(..).collect(),
            Err(_) => return,
        };
        for cmd in pending {
            match cmd {
                HostCommand::InitRoom {
                    room_id,
                    origin,
                    me,
                    back_url,
                    zones,
                } => {
                    let zone_layouts = zones
                        .into_iter()
                        .map(|z| {
                            let _ = &z.label;
                            let _ = &z.key;
                            ZoneLayout {
                                shared: z.shared,
                                x: z.x,
                                z: z.z,
                            }
                        })
                        .collect();
                    let resolved_origin = if origin.is_empty() {
                        self.target_url.origin().ascii_serialization()
                    } else {
                        origin
                    };
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        let r = &mut *renderer;
                        r.textures
                            .set_origin_and_reset_scope(&r.queue, resolved_origin.clone());
                        r.clear_mat_print_sheet();
                        r.requeue_unupgraded_text();
                    }
                    self.scene.init_room(me, back_url, zone_layouts);
                    eprintln!("[telemetry] initRoom id={room_id} me={me} origin={resolved_origin}");
                }
                HostCommand::SetMatPrint {
                    marks,
                    words,
                    shared: shared_zones,
                    sheet_width,
                    sheet_height,
                    sheet_png_base64,
                } => {
                    let mark_count = marks.len();
                    let word_count = words.len();
                    let shared_count = shared_zones.len();
                    let to_mark = |m: cef_host::PrintMarkSpec| PrintMarkLayout {
                        x: m.x,
                        z: m.z,
                        half_w: m.half_w,
                        half_h: m.half_h,
                        radius: m.radius,
                        line: m.line,
                        line_alpha: m.line_alpha,
                        fill_alpha: m.fill_alpha,
                    };
                    let to_word = |w: cef_host::PrintWordSpec| PrintWordLayout {
                        x: w.x,
                        z: w.z,
                        half_w: w.half_w,
                        half_h: w.half_h,
                        cell_x: w.cell_x,
                        cell_y: w.cell_y,
                        alpha: w.alpha,
                    };
                    self.scene.set_mat_print(MatPrintState {
                        marks: marks.into_iter().map(to_mark).collect(),
                        words: words.into_iter().map(to_word).collect(),
                        shared: shared_zones
                            .into_iter()
                            .map(|s| SharedZonePrintLayout {
                                x: s.x,
                                z: s.z,
                                mark: to_mark(s.mark),
                                words: s.words.into_iter().map(to_word).collect(),
                            })
                            .collect(),
                    });
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        if sheet_png_base64.is_empty() {
                            renderer.clear_mat_print_sheet();
                        } else {
                            renderer.set_mat_print_sheet(&sheet_png_base64);
                        }
                    }
                    eprintln!(
                        "[telemetry] setMatPrint marks={mark_count} words={word_count} shared={shared_count} sheet={}x{}",
                        sheet_width, sheet_height
                    );
                }
                HostCommand::SceneMode { playing } => {
                    eprintln!("[telemetry] sceneMode playing={playing}");
                    if !playing {
                        if let Ok(mut renderer) = shared.renderer.lock() {
                            let r = &mut *renderer;
                            r.textures.clear_scope(&r.queue);
                            r.clear_mat_print_sheet();
                        }
                        self.scene.clear_room();
                    }
                }
                HostCommand::SetPlayers {
                    seats,
                    mats,
                    figures,
                    edge,
                } => {
                    let indices: Vec<usize> = seats.iter().map(|s| s.index).collect();
                    let seat_layouts = seats
                        .into_iter()
                        .map(|s| SeatLayout {
                            index: s.index,
                            x: s.x,
                            z: s.z,
                            yaw: s.yaw,
                        })
                        .collect();
                    let mat_layouts = mats
                        .into_iter()
                        .map(|m| {
                            m.map(|spec| MatLayout {
                                color: parse_hex_color(&spec.color)
                                    .unwrap_or([0.20, 0.42, 0.78, 1.0]),
                                picture_url: spec.picture_url,
                            })
                        })
                        .collect();
                    let figure_layouts = figures
                        .into_iter()
                        .map(|f| {
                            let _ = &f.label;
                            FigureLayout {
                                seat: f.seat,
                                color: parse_hex_color(&f.color)
                                    .unwrap_or([0.4, 0.4, 0.5, 1.0]),
                                online: f.online,
                            }
                        })
                        .collect();
                    self.scene
                        .set_players(seat_layouts, mat_layouts, figure_layouts, edge);
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.sync_textures_for_scene(&self.scene);
                        renderer.mark_shadows_dirty();
                    }
                    eprintln!("[telemetry] setPlayers seats={indices:?}");
                }
                HostCommand::SetMarks { marks, sketch } => {
                    let resolved = marks
                        .into_iter()
                        .map(|m| ResolvedMark {
                            from: m.from,
                            to: m.to,
                            color: parse_hex_color(&m.color).unwrap_or([1.0, 0.83, 0.42, 1.0]),
                        })
                        .collect();
                    let resolved_sketch = sketch.map(|m| ResolvedMark {
                        from: m.from,
                        to: m.to,
                        color: parse_hex_color(&m.color).unwrap_or([1.0, 0.83, 0.42, 1.0]),
                    });
                    self.scene.set_marks(resolved, resolved_sketch);
                }
                HostCommand::Frame {
                    camera,
                    cards,
                    auras,
                    props,
                    dice,
                    figures,
                    holograms,
                    papers,
                    scraps,
                    sprites,
                } => {
                    self.scene.camera.sync_external(
                        camera.eye,
                        camera.quat,
                        camera.fov,
                        camera.near,
                        camera.far,
                    );
                    let frame_cards = cards
                        .into_iter()
                        .map(|c| {
                            let _ = &c.id;
                            FrameCard {
                                pos: c.p,
                                quat: c.q,
                                scale: c.s,
                                face_up: c.face_up,
                                in_hand: c.in_hand,
                                selected: c.selected,
                                focused: c.focused,
                                hovered: c.hovered,
                                pointed: c.pointed,
                                front_url: c.front_url,
                                back_url: c.back_url,
                                aura: c.aura.as_deref().and_then(parse_hex_color),
                            }
                        })
                        .collect();
                    let frame_auras = auras
                        .into_iter()
                        .map(|a| FrameAura {
                            instance: AuraInstance {
                                pos: a.p,
                                scale: a.s,
                                quat: a.q,
                                color: parse_hex_color(&a.color).unwrap_or([0.21, 0.78, 0.35, 1.0]),
                                bright: parse_hex_color(&a.bright).unwrap_or([0.78, 1.0, 0.62, 1.0]),
                                params: [a.time, a.stir, a.power, a.crowd],
                                style: a.style,
                                _pad: [0; 3],
                            },
                            in_hand: a.in_hand,
                        })
                        .collect();
                    let frame_props = props
                        .into_iter()
                        .map(|p| FrameProp {
                            look: p.look,
                            pos: p.p,
                            quat: p.q,
                            scale: p.s,
                            color: parse_hex_color(&p.color).unwrap_or([1.0, 0.9, 0.6, 1.0]),
                            rim: p.rim.as_deref().and_then(parse_hex_color),
                            opacity: p.opacity.clamp(0.0, 1.0),
                        })
                        .collect();
                    let frame_dice = dice
                        .into_iter()
                        .map(|d| {
                            let _ = &d.label;
                            FrameDie {
                                kind: d.kind,
                                pos: d.p,
                                quat: d.q,
                                scale: d.s,
                            }
                        })
                        .collect();
                    let frame_figures = figures
                        .into_iter()
                        .filter(|f| f.visible)
                        .map(|f| {
                            let _ = f.chest_yaw;
                            FrameFigure {
                                seat: f.seat,
                                kind: f.kind,
                                online: f.online,
                                label: f.label,
                                color: f.color,
                                portrait_url: f.portrait_url,
                                seat_pos: f.seat_pos,
                                seat_yaw: f.seat_yaw,
                                head_pos: f.head_pos,
                                head_quat: f.head_quat,
                                head_scale_y: f.head_scale_y,
                                chest_yaw: f.chest_yaw,
                                neck: f.neck,
                                neck_spots: f.neck_spots,
                                arms: [
                                    FrameArm {
                                        shoulder: f.arms[0].shoulder,
                                        elbow: f.arms[0].elbow,
                                        hand: f.arms[0].hand,
                                        hand_quat: f.arms[0].hand_quat,
                                        holding: f.arms[0].holding,
                                        green: f.arms[0].green,
                                    },
                                    FrameArm {
                                        shoulder: f.arms[1].shoulder,
                                        elbow: f.arms[1].elbow,
                                        hand: f.arms[1].hand,
                                        hand_quat: f.arms[1].hand_quat,
                                        holding: f.arms[1].holding,
                                        green: f.arms[1].green,
                                    },
                                ],
                                label_pos: f.label_pos,
                            }
                        })
                        .collect();
                    let frame_holograms = holograms
                        .into_iter()
                        .map(|h| {
                            let _ = &h.id;
                            FrameHologram {
                                pos: h.pos,
                                yaw: h.yaw,
                                w: h.w,
                                h: h.h,
                                foot: h.foot,
                                art_url: h.art_url,
                                card_front_url: h.card_front_url,
                                box_uv: h.box_uv,
                                power: h.power,
                                light: h.light,
                                time: h.time,
                                plain: h.plain,
                                vitals_text: h.vitals_text,
                                vitals_hurt: h.vitals_hurt,
                            }
                        })
                        .collect();
                    let frame_papers = papers
                        .into_iter()
                        .map(|p| FramePaper {
                            id: p.id,
                            pos: p.pos,
                            yaw: p.yaw,
                            scale: p.scale,
                            text: p.text,
                            hurt: p.hurt,
                        })
                        .collect();
                    let frame_scraps = scraps
                        .into_iter()
                        .map(|s| {
                            let _ = &s.id;
                            FrameScrap {
                                pos: s.pos,
                                quat: s.quat,
                                scale: s.scale,
                                kind: s.kind,
                                text: s.text,
                                draw: s.draw,
                                tint: s.tint,
                                ink: s.ink,
                            }
                        })
                        .collect();
                    let frame_sprites = sprites
                        .into_iter()
                        .map(|s| FrameSprite {
                            front_url: s.front_url,
                            back_url: s.back_url,
                            side: s.side,
                            anchor: s.anchor,
                            yaw: s.yaw,
                            scale: s.scale,
                            height: s.height,
                            front_offset: s.front_offset,
                            back_offset: s.back_offset,
                            time_ms: s.time_ms.max(0.0) as u32,
                            opacity: s.opacity.clamp(0.0, 1.0),
                        })
                        .collect();
                    self.scene.set_frame_cards(frame_cards);
                    self.scene.set_frame_extras(
                        frame_auras,
                        frame_props,
                        frame_dice,
                        frame_figures,
                        frame_holograms,
                        frame_papers,
                        frame_scraps,
                        frame_sprites,
                    );
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.sync_textures_for_scene(&self.scene);
                        renderer.mark_shadows_dirty();
                    }
                }
                HostCommand::SetDaylight {
                    to,
                    light,
                    sun,
                    lamps,
                    shine,
                    high,
                    low,
                    outside,
                } => {
                    self.scene.daylight = DaylightState {
                        to,
                        light,
                        sun,
                        lamps,
                        shine,
                        high,
                        low,
                        outside,
                    };
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.mark_shadows_dirty();
                    }
                }
                HostCommand::SetBackground {
                    enabled,
                    table_count,
                    updates,
                } => {
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.bg.enabled = enabled;
                        renderer.bg.table_count = table_count.min(SITE_COUNT);
                        for u in updates {
                            renderer.bg.update_site(u.site, &u.cards, &u.stacks, &u.bodies);
                        }
                        renderer.sync_background_instances();
                        renderer.mark_shadows_dirty();
                    }
                }
                HostCommand::HostGetState => {
                    self.push_host_state();
                }
                HostCommand::HostStartLocal {
                    lan,
                    public_url,
                    tunnel,
                } => {
                    self.stop_tunnel(false);
                    if let Some(mut old) = self.sidecar.take() {
                        let _ = old.stop();
                    }
                    self.local_lan = lan;
                    self.local_public_url = public_url.clone().filter(|s| !s.trim().is_empty());
                    if !self.options.temp_profile {
                        self.desktop_state.lan = self.local_lan;
                        self.desktop_state.public_url = self.local_public_url.clone();
                        self.desktop_state.save(&self.options.data_dir);
                    }
                    match spawn_local_sidecar(&self.options, lan, self.local_public_url.clone()) {
                        Ok(sidecar) => {
                            let url = sidecar.url().clone();
                            self.last_retry_url = Some(url.clone());
                            self.launcher_error = None;
                            self.sidecar = Some(sidecar);
                            self.quit_confirmed = false;
                            self.pending_host_state_push = true;
                            if tunnel {
                                self.start_tunnel();
                            }
                            self.navigate_to(&url);
                        }
                        Err(err) => {
                            self.launcher_error = Some(format!("Could not start local server: {err:#}"));
                            self.push_host_state();
                        }
                    }
                }
                HostCommand::HostStopLocal => {
                    self.stop_tunnel(false);
                    if let Some(mut old) = self.sidecar.take() {
                        let _ = old.stop();
                    }
                    self.local_lan = false;
                    self.quit_confirmed = false;
                    self.quit_prompt_active = false;
                    self.push_host_state();
                }
                HostCommand::HostStartTunnel => {
                    self.start_tunnel();
                }
                HostCommand::HostStopTunnel => {
                    self.stop_tunnel(true);
                }
                HostCommand::HostConnect { url } => {
                    match Destination::parse(&url).and_then(destination_url) {
                        Ok(resolved) => {
                            let is_local = self
                                .sidecar
                                .as_ref()
                                .is_some_and(|s| s.url().origin() == resolved.origin());
                            if !is_local && !self.options.temp_profile {
                                self.desktop_state.record_remote_server(resolved.as_str());
                                self.desktop_state.save(&self.options.data_dir);
                            }
                            self.launcher_error = None;
                            self.last_retry_url = Some(resolved.clone());
                            self.navigate_to(&resolved);
                        }
                        Err(err) => {
                            self.launcher_error = Some(format!("Invalid server URL '{url}': {err}"));
                            self.push_host_state();
                        }
                    }
                }
                HostCommand::HostRetry => {
                    if let Some(retry) = self.last_retry_url.clone() {
                        self.launcher_error = None;
                        self.navigate_to(&retry);
                    }
                }
                HostCommand::HostOpenLauncher => {
                    self.pending_host_state_push = true;
                    if let Some(launcher_url) = self.ensure_launcher() {
                        self.navigate_to(&launcher_url);
                    }
                }
                HostCommand::HostExportDiagnostics => {
                    let adapter = shared
                        .renderer
                        .lock()
                        .map(|r| r.adapter_info.clone())
                        .unwrap_or_else(|_| "unknown".into());
                    let summary = self.metrics_summary_json();
                    let mut logs = self.sidecar.as_ref().map(Sidecar::logs).unwrap_or_default();
                    let tunnel_logs = self
                        .tunnel
                        .lock()
                        .map(|c| c.logs())
                        .unwrap_or_else(|e| e.into_inner().logs());
                    for line in tunnel_logs {
                        logs.push(format!("[cloudflared] {line}"));
                    }
                    let report = build_redacted_diagnostics(
                        &adapter,
                        self.options.osr_mode.as_str(),
                        summary,
                        &logs,
                    );
                    if let Some(frame) = shared.main_frame() {
                        dispatch_host_event(
                            &frame,
                            &json!({ "type": "diagnostics", "report": report }),
                        );
                    }
                }
                HostCommand::SaveProfile { key, value } => {
                    if !self.options.temp_profile
                        && self.player_profile.set_key(&key, value)
                        && let Some(path) = &self.profile_path
                    {
                        self.player_profile.save_path(path);
                    }
                }
                HostCommand::ClipboardWrite { id, text } => {
                    self.spawn_clipboard_write(id, text);
                }
                HostCommand::ClipboardRead { id } => {
                    self.spawn_clipboard_read(id);
                }
                HostCommand::ClipboardPaste => {
                    self.spawn_clipboard_paste();
                }
                HostCommand::SetTextTexture {
                    key,
                    width: _,
                    height: _,
                    png_base64,
                } => {
                    if let Ok(mut renderer) = shared.renderer.lock()
                        && let Some((w, h)) = renderer.set_text_texture_png(&key, &png_base64)
                    {
                        eprintln!("[telemetry] setTextTexture key={key} size={w}x{h}");
                        if let Some(window) = &self.window {
                            window.request_redraw();
                        }
                    }
                }
                HostCommand::ConfirmQuit => {
                    self.quit_confirmed = true;
                    self.quit_prompt_active = false;
                    self.force_close_pending = true;
                }
                HostCommand::CancelQuit => {
                    self.quit_prompt_active = false;
                }
                HostCommand::SetOptions {
                    quality,
                    calm,
                    auras,
                    holograms,
                    sprites,
                    others,
                    hide_heads,
                } => {
                    let q = if quality.is_empty() {
                        "high".to_owned()
                    } else {
                        quality
                    };
                    eprintln!("[telemetry] setOptions quality={q} calm={calm} auras={auras}");
                    self.scene.set_options(RenderOptions {
                        quality: q,
                        calm,
                        auras,
                        holograms,
                        sprites,
                        others,
                        hide_heads,
                    });
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.mark_shadows_dirty();
                    }
                }
                HostCommand::Burst {
                    pos,
                    yaw,
                    particles,
                } => {
                    let mapped: Vec<ParticleInput> = particles
                        .into_iter()
                        .map(|p| ParticleInput {
                            at: p.at,
                            wait: p.wait,
                            speed: p.speed,
                            life: p.life,
                            size: p.size,
                            shape: p.shape,
                            seed: p.seed,
                            drag: p.drag,
                            lift: p.lift,
                            sway: p.sway,
                            solid: p.solid,
                            young: p.young,
                            old: p.old,
                            rate: p.rate,
                        })
                        .collect();
                    self.scene.add_burst(pos, yaw, &mapped);
                }
                HostCommand::ClearEffects => {
                    self.scene.clear_effects();
                }
                HostCommand::ClearScope => {
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        let r = &mut *renderer;
                        let before = r.textures.evicted_count();
                        r.textures.clear_scope(&r.queue);
                        let evicted = r.textures.evicted_count() - before;
                        eprintln!("[telemetry] clearScope evicted={evicted}");
                    }
                    self.scene.clear_room();
                }
                HostCommand::SyncCards { cards } => {
                    let live = cards
                        .into_iter()
                        .map(|c| {
                            let _ = c.holder;
                            LiveCard {
                                zone: c.zone,
                                index: c.index,
                                face_up: c.face_up,
                                x: c.x,
                                z: c.z,
                                turn: c.turn,
                            }
                        })
                        .collect();
                    self.scene.set_live_cards(live);
                    eprintln!("[telemetry] syncCards cards={}", self.scene.live_cards.len());
                }
                HostCommand::CameraLook { dx, dy } => self.scene.camera.look(dx, dy),
                HostCommand::CameraZoom { amount } => self.scene.camera.zoom(amount),
                HostCommand::CameraReset => self.scene.camera.reset(),
                HostCommand::CameraVisit { x, z, yaw } => self.scene.camera.visit(x, z, yaw),
                HostCommand::CameraFly { code, down } => self.scene.camera.set_fly_key(&code, down),
                HostCommand::CameraFlyFast { fast } => self.scene.camera.set_fly_fast(fast),
                HostCommand::CameraFlyStop => self.scene.camera.fly_stop(),
                HostCommand::Telemetry { kind, detail } => {
                    eprintln!("[telemetry] {kind}: {detail}");
                }
            }
        }
    }

    fn maybe_run_eval_js(&mut self) {
        let Some(js) = self.options.eval_js.clone() else {
            return;
        };
        let Some(shared) = &self.client_shared else {
            return;
        };
        let already_done = self.metrics.lock().is_ok_and(|m| m.eval_js_done);
        if already_done {
            return;
        }
        let loaded = shared.main_frame_loaded.lock().is_ok_and(|g| *g);
        if !loaded {
            self.load_detected_at = None;
            return;
        }
        let detected = *self.load_detected_at.get_or_insert_with(Instant::now);
        if detected.elapsed() < Duration::from_millis(self.options.eval_delay_ms) {
            return;
        }
        if let Some(frame) = shared.main_frame() {
            frame.execute_java_script(
                Some(&CefString::from(js.as_str())),
                Some(&CefString::from("desktop://eval")),
                1,
            );
            if let Ok(mut metrics) = self.metrics.lock() {
                metrics.eval_js_done = true;
            }
            self.load_detected_at = None;
            eprintln!("[desktop] Executed --eval-js in main frame");
        }
    }

    fn maybe_fallback_to_cpu(&mut self) {
        let Some(shared) = self.client_shared.clone() else {
            return;
        };
        let requested = shared
            .fallback_to_cpu_requested
            .lock()
            .map(|mut flag| std::mem::replace(&mut *flag, false))
            .unwrap_or(false);
        if !requested || !self.use_shared_texture {
            return;
        }
        self.use_shared_texture = false;
        eprintln!("[desktop] Recreating CEF browser in CPU on_paint fallback mode");
        if let Some(browser) = shared.take_browser()
            && let Some(host) = browser.host()
        {
            host.close_browser(1);
        }
        for _ in 0..30 {
            if shared.closed.lock().is_ok_and(|g| *g) {
                break;
            }
            cef::do_message_loop_work();
            std::thread::sleep(Duration::from_millis(10));
        }
        shared.reset_closed();
        self.create_browser(shared, false);
    }

    fn print_metrics(&mut self) {
        let (width, height, adapter, supports_dmabuf, present_mode) = self
            .client_shared
            .as_ref()
            .and_then(|s| s.renderer.lock().ok())
            .map(|r| {
                (
                    r.logical_size[0],
                    r.logical_size[1],
                    r.adapter_info.clone(),
                    r.supports_dmabuf,
                    r.present_mode_name.clone(),
                )
            })
            .unwrap_or((
                self.options.width,
                self.options.height,
                "unknown".into(),
                false,
                "unknown".into(),
            ));
        let summary = self.metrics.lock().ok().map(|m| {
            m.summary_json(
                width,
                height,
                self.scene.last_card_count,
                self.scene.last_seat_count,
                &adapter,
                supports_dmabuf,
                &present_mode,
            )
        });
        if let Some(summary) = summary {
            println!("{summary}");
        }
    }

    fn begin_close(&mut self, event_loop: &ActiveEventLoop) {
        if self.closing {
            return;
        }
        self.closing = true;
        if let Some(shared) = &self.client_shared {
            if let Some(browser) = shared.take_browser()
                && let Some(host) = browser.host()
            {
                host.close_browser(1);
            }
            let deadline = Instant::now() + Duration::from_secs(1);
            while Instant::now() < deadline {
                if shared.closed.lock().is_ok_and(|g| *g) {
                    break;
                }
                cef::do_message_loop_work();
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        event_loop.exit();
    }
}

impl ApplicationHandler<UserEvent> for DesktopAppState {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let attrs = Window::default_attributes()
            .with_title("Tabletop Desktop")
            .with_inner_size(LogicalSize::new(
                self.options.width as f64,
                self.options.height as f64,
            ));
        let window = match event_loop.create_window(attrs) {
            Ok(w) => Arc::new(w),
            Err(err) => {
                eprintln!("[desktop] Failed to create window: {err}");
                event_loop.exit();
                return;
            }
        };
        window.set_ime_allowed(true);
        let scale = window.scale_factor();
        self.input.scale_factor = scale;
        self.target_fps = window
            .current_monitor()
            .or_else(|| window.primary_monitor())
            .and_then(|m| m.refresh_rate_millihertz())
            .map(|mhz| ((mhz as f64 / 1000.0).round() as i32).clamp(60, 240))
            .unwrap_or(240);

        let unthrottled = self.options.benchmark_secs.is_some();
        let renderer = match Renderer::new(Arc::clone(&window), unthrottled) {
            Ok(r) => r,
            Err(err) => {
                eprintln!("[desktop] Failed to initialize wgpu renderer: {err:#}");
                event_loop.exit();
                return;
            }
        };

        let physical = window.inner_size();
        let logical_w = (physical.width as f64 / scale).round().max(1.0) as i32;
        let logical_h = (physical.height as f64 / scale).round().max(1.0) as i32;

        self.use_shared_texture = match self.options.osr_mode {
            OsrModeArg::Cpu => false,
            OsrModeArg::Gpu => true,
            OsrModeArg::Auto => renderer.supports_dmabuf || !cfg!(target_os = "linux"),
        };
        eprintln!(
            "[desktop] GPU: {} | dmabuf={} | shared_texture={} | msaa4={} | rt={} | present={}",
            renderer.adapter_info,
            renderer.supports_dmabuf,
            self.use_shared_texture,
            renderer.msaa4_supported,
            renderer.rt_supported,
            renderer.present_mode_name,
        );

        let shared = Arc::new(ClientShared {
            renderer: Arc::new(Mutex::new(renderer)),
            metrics: Arc::clone(&self.metrics),
            proxy: self.proxy.clone(),
            browser: Mutex::new(None),
            closed: Mutex::new(false),
            logical_size: Mutex::new([logical_w, logical_h]),
            scale_factor: Mutex::new(scale as f32),
            commands: Mutex::new(VecDeque::new()),
            fallback_to_cpu_requested: Mutex::new(false),
            main_frame_loaded: Mutex::new(false),
            load_error: Mutex::new(None),
        });

        self.create_browser(Arc::clone(&shared), self.use_shared_texture);
        self.client_shared = Some(shared);
        self.window = Some(window);
        self.benchmark_start = Some(Instant::now());
    }

    fn user_event(&mut self, _event_loop: &ActiveEventLoop, event: UserEvent) {
        match event {
            UserEvent::PumpCef => {
                self.app_shared.clear_wake();
            }
            UserEvent::Redraw => {
                if let Some(window) = &self.window {
                    window.request_redraw();
                }
            }
            UserEvent::Title(title) => {
                if let Some(window) = &self.window {
                    window.set_title(&title);
                }
            }
            UserEvent::ClipboardPaste(text) => {
                if let Some(frame) = self.client_shared.as_ref().and_then(|s| s.main_frame()) {
                    dispatch_clipboard_paste(&frame, &text);
                }
            }
            UserEvent::ClipboardResult {
                id,
                ok,
                text,
                error,
            } => {
                if let Some(frame) = self.client_shared.as_ref().and_then(|s| s.main_frame()) {
                    dispatch_clipboard_result(&frame, id, ok, text.as_deref(), error.as_deref());
                }
            }
            UserEvent::TunnelChanged => {
                let crashed = {
                    let mut ctrl = match self.tunnel.lock() {
                        Ok(g) => g,
                        Err(e) => e.into_inner(),
                    };
                    let dead = matches!(ctrl.phase, TunnelPhase::Running { .. })
                        && ctrl.active.as_mut().is_some_and(|t| !t.is_running());
                    if dead {
                        if let Some(old) = ctrl.active.take() {
                            ctrl.last_logs = old.logs();
                        }
                        ctrl.phase = TunnelPhase::Error("Cloudflare tunnel exited unexpectedly".into());
                    }
                    dead
                };
                if crashed {
                    self.restore_sidecar_public_url();
                }
                self.push_host_state();
            }
        }
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        _window_id: WindowId,
        event: WindowEvent,
    ) {
        let host = self.client_shared.as_ref().and_then(|s| s.browser_host());

        match event {
            WindowEvent::CloseRequested => {
                if self.sidecar.as_mut().is_some_and(Sidecar::is_running)
                    && !self.quit_confirmed
                    && self.options.benchmark_secs.is_none()
                    && let Some(sidecar) = &self.sidecar
                    && let Some((players, tables)) = query_connected_players(sidecar.url())
                    && players > 0
                    && let Some(frame) = self.client_shared.as_ref().and_then(|s| s.main_frame())
                {
                    if !self.quit_prompt_active {
                        self.quit_prompt_active = true;
                        dispatch_host_event(
                            &frame,
                            &json!({
                                "type": "quitConfirm",
                                "players": players,
                                "tables": tables,
                            }),
                        );
                    }
                    return;
                }
                self.begin_close(event_loop);
            }
            WindowEvent::Resized(physical) => {
                if let Some(shared) = &self.client_shared {
                    let scale = self
                        .window
                        .as_ref()
                        .map_or(self.input.scale_factor, |w| w.scale_factor());
                    let lw = (physical.width as f64 / scale).round().max(1.0) as u32;
                    let lh = (physical.height as f64 / scale).round().max(1.0) as u32;
                    if let Ok(mut ls) = shared.logical_size.lock() {
                        *ls = [lw as i32, lh as i32];
                    }
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.resize(physical.width, physical.height, lw, lh);
                    }
                }
                if let Some(host) = &host {
                    host.was_resized();
                }
            }
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                self.input.scale_factor = scale_factor;
                if let Some(shared) = &self.client_shared
                    && let Ok(mut s) = shared.scale_factor.lock()
                {
                    *s = scale_factor as f32;
                }
                if let Some(host) = &host {
                    host.notify_screen_info_changed();
                    host.was_resized();
                }
            }
            WindowEvent::ModifiersChanged(mods) => {
                self.input.set_modifiers(mods.state());
            }
            WindowEvent::CursorMoved { position, .. } => {
                if let Some(host) = &host {
                    self.input.forward_cursor_moved(host, position);
                }
            }
            WindowEvent::CursorLeft { .. } => {
                if let Some(host) = &host {
                    self.input.forward_cursor_left(host);
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                if let Some(host) = &host {
                    self.input.forward_mouse_input(host, state, button);
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                if let Some(host) = &host {
                    self.input.forward_mouse_wheel(host, delta);
                }
            }
            WindowEvent::KeyboardInput { event, .. } => {
                if event.state == ElementState::Pressed && !event.repeat {
                    match event.physical_key {
                        PhysicalKey::Code(KeyCode::F9) => {
                            self.scene.toggle_stress();
                            eprintln!(
                                "[desktop] Stress scene: {}",
                                if self.scene.stress_mode { "ON (6 seats, 300 cards)" } else { "OFF" }
                            );
                            if let Some(w) = &self.window {
                                w.request_redraw();
                            }
                            return;
                        }
                        PhysicalKey::Code(KeyCode::F10) => {
                            self.print_metrics();
                            return;
                        }
                        PhysicalKey::Code(KeyCode::F11) => {
                            if let Some(w) = &self.window {
                                let next = if w.fullscreen().is_some() {
                                    None
                                } else {
                                    Some(Fullscreen::Borderless(None))
                                };
                                w.set_fullscreen(next);
                            }
                            return;
                        }
                        _ => {}
                    }
                }
                match self.input.intercept_key_event(&event) {
                    KeyIntercept::Forward => {
                        if let Some(host) = &host {
                            self.input.forward_key_event(host, &event);
                        }
                    }
                    KeyIntercept::Swallow => {}
                    KeyIntercept::Clipboard(ClipboardShortcut::Paste) => {
                        self.spawn_clipboard_paste();
                    }
                    KeyIntercept::Clipboard(ClipboardShortcut::Copy) => {
                        if let Some(frame) = self.client_shared.as_ref().and_then(|s| s.main_frame())
                        {
                            dispatch_clipboard_copy(&frame, false);
                        }
                    }
                    KeyIntercept::Clipboard(ClipboardShortcut::Cut) => {
                        if let Some(frame) = self.client_shared.as_ref().and_then(|s| s.main_frame())
                        {
                            dispatch_clipboard_copy(&frame, true);
                        }
                    }
                }
            }
            WindowEvent::Ime(ime) => {
                if let Some(host) = &host {
                    self.input.forward_ime(host, ime);
                }
            }
            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let frame_ms = self
                    .last_frame_at
                    .map_or(0.0, |prev| now.duration_since(prev).as_secs_f64() * 1000.0);
                self.last_frame_at = Some(now);
                self.scene.camera.step((frame_ms / 1000.0) as f32);

                if let Some(shared) = &self.client_shared
                    && let Ok(mut renderer) = shared.renderer.lock()
                    && let Ok(mut metrics) = self.metrics.lock()
                {
                    if frame_ms > 0.0 && frame_ms < 5000.0 {
                        metrics.frame_times_ms.push(frame_ms);
                    }
                    if let Err(err) = renderer.render(&mut self.scene, &mut metrics) {
                        eprintln!("[desktop] Render error: {err:#}");
                    }
                }
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if self.closing {
            return;
        }
        if self.app_shared.should_pump(self.last_cef_pump) {
            self.last_cef_pump = Some(Instant::now());
            cef::do_message_loop_work();
        }
        self.drain_commands();
        if self.force_close_pending {
            self.force_close_pending = false;
            self.begin_close(event_loop);
            return;
        }
        self.maybe_handle_load_error();
        if self.pending_host_state_push
            && self
                .client_shared
                .as_ref()
                .is_some_and(|s| s.main_frame_loaded.lock().is_ok_and(|g| *g))
        {
            self.pending_host_state_push = false;
            self.push_host_state();
        }
        self.flush_ready_sprites();
        self.flush_text_requests();
        self.maybe_fallback_to_cpu();
        self.maybe_run_eval_js();

        if let Some(secs) = self.options.benchmark_secs
            && let Some(start) = self.benchmark_start
            && start.elapsed().as_secs_f64() >= secs
        {
            self.begin_close(event_loop);
            return;
        }

        if let Some(window) = &self.window {
            window.request_redraw();
        }
        event_loop.set_control_flow(ControlFlow::WaitUntil(
            Instant::now() + Duration::from_millis(1),
        ));
    }
}

#[cfg(target_os = "macos")]
fn load_macos_cef_framework(is_helper: bool) -> Result<cef::library_loader::LibraryLoader> {
    let exe = env::current_exe().context("Could not determine current executable path")?;
    let exe_dir = exe
        .parent()
        .context("Current executable has no parent directory")?;
    let resolver = if is_helper { "../../.." } else { "../Frameworks" };
    let framework_bin = exe_dir
        .join(resolver)
        .join("Chromium Embedded Framework.framework/Chromium Embedded Framework");
    if !framework_bin.is_file() {
        bail!(
            "Could not find CEF framework binary at {}",
            framework_bin.display()
        );
    }
    let loader = cef::library_loader::LibraryLoader::new(&exe, is_helper);
    if !loader.load() {
        bail!(
            "Failed to load CEF framework from {}",
            framework_bin.display()
        );
    }
    Ok(loader)
}

fn main() -> Result<()> {
    let start_instant = Instant::now();
    #[cfg(target_os = "macos")]
    let _cef_loader = {
        let is_helper = env::args().any(|a| a.starts_with("--type="));
        if !is_helper && env::args().skip(1).any(|a| a == "--help" || a == "-h") {
            println!("{USAGE}");
            return Ok(());
        }
        load_macos_cef_framework(is_helper)?
    };
    let _ = cef::api_hash(cef::sys::CEF_API_VERSION_LAST, 0);
    let cef_args = cef::args::Args::new();
    let early_fake_audio = env::args().any(|a| a == "--fake-audio-device");
    let app_shared = AppShared::new(early_fake_audio);
    let mut cef_app = cef_host::make_app(Arc::clone(&app_shared));

    let sub_exit = cef::execute_process(
        Some(cef_args.as_main_args()),
        Some(&mut cef_app),
        std::ptr::null_mut(),
    );
    if sub_exit >= 0 {
        std::process::exit(sub_exit);
    }

    let Some(options) = Options::parse()? else {
        println!("{USAGE}");
        return Ok(());
    };

    let (desktop_state, profile_path, player_profile) = if options.temp_profile {
        (DesktopState::default(), None, PlayerProfileStore::default())
    } else {
        let ppath = options.data_dir.join("player-profile.json");
        let pstore = PlayerProfileStore::load_path(&ppath);
        if let Ok(mut slot) = app_shared.profile_file.lock() {
            *slot = Some(ppath.clone());
        }
        (DesktopState::load(&options.data_dir), Some(ppath), pstore)
    };

    let mut metrics = Metrics::new(start_instant, "pending");
    let mut initial = resolve_initial_target(&options)?;
    if initial.sidecar.is_some() {
        metrics.sidecar_ready_ms = Some(start_instant.elapsed().as_secs_f64() * 1000.0);
    }

    let nanos = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    let temp_profile_dir = if options.temp_profile {
        Some(env::temp_dir().join(format!("tabletop-cef-profile-{nanos}")))
    } else {
        None
    };
    let cache_dir = temp_profile_dir
        .clone()
        .unwrap_or_else(|| options.data_dir.join("cef-cache"));
    let profile_cache_dir = cache_dir.join("profile");
    fs::create_dir_all(&profile_cache_dir)
        .with_context(|| format!("Could not create CEF cache dir {}", profile_cache_dir.display()))?;

    let exe_dir = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let runtime_dir = options.runtime_dir.clone().unwrap_or_else(|| exe_dir.clone());
    let locales_dir = runtime_dir.join("locales");
    let subprocess_name = if cfg!(windows) {
        "tabletop-desktop.exe"
    } else {
        "tabletop-desktop"
    };
    let subprocess_candidate = runtime_dir.join(subprocess_name);
    let browser_subprocess_path = if options.runtime_dir.is_some() && subprocess_candidate.is_file() {
        CefString::from(subprocess_candidate.to_string_lossy().as_ref())
    } else {
        CefString::default()
    };

    let (resources_dir_path, locales_dir_path) = if cfg!(target_os = "macos")
        && options.runtime_dir.is_none()
    {
        (CefString::default(), CefString::default())
    } else {
        (
            CefString::from(runtime_dir.to_string_lossy().as_ref()),
            CefString::from(locales_dir.to_string_lossy().as_ref()),
        )
    };

    let settings = Settings {
        no_sandbox: 1,
        windowless_rendering_enabled: 1,
        external_message_pump: 1,
        multi_threaded_message_loop: 0,
        disable_signal_handlers: 1,
        background_color: 0x0000_0000,
        root_cache_path: CefString::from(cache_dir.to_string_lossy().as_ref()),
        cache_path: CefString::from(profile_cache_dir.to_string_lossy().as_ref()),
        persist_session_cookies: 1,
        resources_dir_path,
        locales_dir_path,
        browser_subprocess_path,
        ..Default::default()
    };

    let initialized = cef::initialize(
        Some(cef_args.as_main_args()),
        Some(&settings),
        Some(&mut cef_app),
        std::ptr::null_mut(),
    );
    if initialized == 0 {
        if let Some(sidecar) = initial.sidecar.as_mut() {
            let _ = sidecar.stop();
        }
        bail!("cef_initialize failed (exit code {})", cef::get_exit_code());
    }
    metrics.cef_init_ms = Some(start_instant.elapsed().as_secs_f64() * 1000.0);

    let event_loop = EventLoop::<UserEvent>::with_user_event()
        .build()
        .context("Could not create event loop")?;
    let proxy = event_loop.create_proxy();
    app_shared.set_proxy(proxy.clone());

    let metrics = Arc::new(Mutex::new(metrics));
    let pending_host_state_push = initial.launcher.is_some() && initial.launcher_error.is_some();
    let local_lan = desktop_state.lan;
    let local_public_url = desktop_state.public_url.clone();
    let mut state = DesktopAppState {
        scene: TableScene::new(options.stress),
        input: InputState::new(1.0),
        options,
        target_url: initial.target_url,
        sidecar: initial.sidecar,
        tunnel: Arc::new(Mutex::new(TunnelController::default())),
        launcher: initial.launcher,
        last_retry_url: initial.last_retry_url,
        launcher_error: initial.launcher_error,
        pending_host_state_push,
        desktop_state,
        player_profile,
        profile_path,
        local_lan,
        local_public_url,
        quit_confirmed: false,
        quit_prompt_active: false,
        force_close_pending: false,
        app_shared,
        proxy,
        window: None,
        client_shared: None,
        metrics: Arc::clone(&metrics),
        use_shared_texture: false,
        target_fps: 240,
        last_frame_at: None,
        last_cef_pump: None,
        benchmark_start: None,
        load_detected_at: None,
        paste_in_flight: Arc::new(AtomicBool::new(false)),
        closing: false,
    };

    event_loop.run_app(&mut state)?;

    let print_summary = state.options.benchmark_secs.is_some();
    if print_summary {
        state.print_metrics();
    }

    drop(state.client_shared.take());
    drop(state.window.take());
    drop(state.launcher.take());
    cef::shutdown();

    state.stop_tunnel(false);
    if let Some(mut sidecar) = state.sidecar.take() {
        sidecar.stop()?;
    }
    if let Some(dir) = temp_profile_dir {
        let _ = fs::remove_dir_all(dir);
    }
    Ok(())
}
