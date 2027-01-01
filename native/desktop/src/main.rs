mod cef_host;
mod dice;
mod effects;
mod input;
mod metrics;
mod renderer;
mod scene;
mod textures;

use std::collections::VecDeque;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use cef::{
    BrowserSettings, CefString, ImplBrowser, ImplBrowserHost, ImplFrame, RuntimeStyle, Settings,
    WindowInfo,
};
use cef_host::{AppShared, ClientShared, HostCommand, UserEvent};
use effects::{AuraInstance, ParticleInput};
use input::InputState;
use metrics::Metrics;
use renderer::Renderer;
use scene::{
    FigureLayout, FrameAura, FrameCard, FrameDie, FrameProp, LiveCard, MatLayout, RenderOptions,
    ResolvedMark, SeatLayout, TableScene, ZoneLayout, parse_hex_color,
};
use tabletop_client::connection::Destination;
use tabletop_client::server_config::discover_server_txt;
use tabletop_client::sidecar::{Sidecar, SidecarConfig, default_data_dir};
use url::Url;
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Fullscreen, Window, WindowId};

const USAGE: &str = "Usage: tabletop-desktop [URL] [OPTIONS]
  --server-bin PATH       Path to bundled tabletop-server sidecar binary
  --data-dir PATH         Data directory for local sidecar and CEF cache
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

struct Options {
    url: Option<String>,
    server_bin: Option<PathBuf>,
    data_dir: PathBuf,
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
        let mut data_dir = default_data_dir();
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
                "--data-dir" => {
                    data_dir = PathBuf::from(args.next().context("--data-dir requires a path")?);
                }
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
            data_dir,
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

fn resolve_target_url(options: &Options) -> Result<(Url, Option<Sidecar>)> {
    if let Some(raw) = &options.url {
        let dest = Destination::parse(raw)?;
        let url = match dest.room {
            Some(room) => dest.base.join(&format!("/t/{room}"))?,
            None => dest.base,
        };
        return Ok((url, None));
    }
    if let Some((path, dest)) = discover_server_txt()? {
        eprintln!("[desktop] Using server.txt from {}", path.display());
        let url = match dest.room {
            Some(room) => dest.base.join(&format!("/t/{room}"))?,
            None => dest.base,
        };
        return Ok((url, None));
    }
    let sidecar_bin = find_sidecar_binary(options.server_bin.clone())?;
    let mut config = SidecarConfig::new(&sidecar_bin, &options.data_dir);
    config.host = "127.0.0.1".into();
    config.port = 0;
    eprintln!("[desktop] Spawning bundled sidecar {}", sidecar_bin.display());
    let sidecar = Sidecar::spawn(config)?;
    let url = sidecar.url().clone();
    eprintln!("[desktop] Sidecar ready at {url} (pid {})", sidecar.pid());
    Ok((url, Some(sidecar)))
}

struct DesktopAppState {
    options: Options,
    target_url: Url,
    app_shared: Arc<AppShared>,
    proxy: winit::event_loop::EventLoopProxy<UserEvent>,
    window: Option<Arc<Window>>,
    client_shared: Option<Arc<ClientShared>>,
    input: InputState,
    scene: TableScene,
    metrics: Arc<Mutex<Metrics>>,
    use_shared_texture: bool,
    last_frame_at: Option<Instant>,
    last_cef_pump: Option<Instant>,
    benchmark_start: Option<Instant>,
    load_detected_at: Option<Instant>,
    closing: bool,
}

impl DesktopAppState {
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
            windowless_frame_rate: 60,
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

    fn drain_commands(&mut self) {
        let Some(shared) = &self.client_shared else {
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
                    }
                    self.scene.init_room(me, back_url, zone_layouts);
                    eprintln!("[telemetry] initRoom id={room_id} me={me} origin={resolved_origin}");
                }
                HostCommand::SceneMode { playing } => {
                    eprintln!("[telemetry] sceneMode playing={playing}");
                    if !playing {
                        if let Ok(mut renderer) = shared.renderer.lock() {
                            let r = &mut *renderer;
                            r.textures.clear_scope(&r.queue);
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
                    self.scene.set_frame_cards(frame_cards);
                    self.scene.set_frame_extras(frame_auras, frame_props, frame_dice);
                    if let Ok(mut renderer) = shared.renderer.lock() {
                        renderer.sync_textures_for_scene(&self.scene);
                    }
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
            "[desktop] GPU: {} | dmabuf={} | shared_texture={} | present={}",
            renderer.adapter_info,
            renderer.supports_dmabuf,
            self.use_shared_texture,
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
            WindowEvent::CloseRequested => self.begin_close(event_loop),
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
                if let Some(host) = &host {
                    self.input.forward_key_event(host, &event);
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
        let poll_ms = if self.options.benchmark_secs.is_some() {
            2
        } else {
            4
        };
        event_loop.set_control_flow(ControlFlow::WaitUntil(
            Instant::now() + Duration::from_millis(poll_ms),
        ));
    }
}

fn main() -> Result<()> {
    let start_instant = Instant::now();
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

    let mut metrics = Metrics::new(start_instant, "pending");
    let (target_url, mut sidecar) = resolve_target_url(&options)?;
    if sidecar.is_some() {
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
    fs::create_dir_all(&cache_dir)
        .with_context(|| format!("Could not create CEF cache dir {}", cache_dir.display()))?;

    let exe_dir = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let locales_dir = exe_dir.join("locales");

    let settings = Settings {
        no_sandbox: 1,
        windowless_rendering_enabled: 1,
        external_message_pump: 1,
        multi_threaded_message_loop: 0,
        disable_signal_handlers: 1,
        background_color: 0x0000_0000,
        root_cache_path: CefString::from(cache_dir.to_string_lossy().as_ref()),
        resources_dir_path: CefString::from(exe_dir.to_string_lossy().as_ref()),
        locales_dir_path: CefString::from(locales_dir.to_string_lossy().as_ref()),
        ..Default::default()
    };

    let initialized = cef::initialize(
        Some(cef_args.as_main_args()),
        Some(&settings),
        Some(&mut cef_app),
        std::ptr::null_mut(),
    );
    if initialized == 0 {
        if let Some(sidecar) = sidecar.as_mut() {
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
    let mut state = DesktopAppState {
        scene: TableScene::new(options.stress),
        input: InputState::new(1.0),
        options,
        target_url,
        app_shared,
        proxy,
        window: None,
        client_shared: None,
        metrics: Arc::clone(&metrics),
        use_shared_texture: false,
        last_frame_at: None,
        last_cef_pump: None,
        benchmark_start: None,
        load_detected_at: None,
        closing: false,
    };

    event_loop.run_app(&mut state)?;

    let print_summary = state.options.benchmark_secs.is_some();
    if print_summary {
        state.print_metrics();
    }

    drop(state.client_shared.take());
    drop(state.window.take());
    cef::shutdown();

    if let Some(mut sidecar) = sidecar.take() {
        sidecar.stop()?;
    }
    if let Some(dir) = temp_profile_dir {
        let _ = fs::remove_dir_all(dir);
    }
    Ok(())
}
