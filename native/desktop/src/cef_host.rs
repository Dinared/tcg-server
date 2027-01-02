use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cef::rc::Rc;
use cef::{
    AcceleratedPaintInfo, App, Browser, BrowserProcessHandler, CefString, Client, CommandLine,
    DisplayHandler, Frame, ImplApp, ImplBrowser, ImplBrowserProcessHandler, ImplClient, ImplCommandLine,
    ImplDisplayHandler, ImplFrame, ImplLifeSpanHandler, ImplListValue, ImplLoadHandler,
    ImplMediaAccessCallback, ImplPermissionHandler, ImplPermissionPromptCallback,
    ImplProcessMessage, ImplRenderHandler, ImplRenderProcessHandler, ImplV8Context,
    ImplV8Handler, ImplV8Value, LifeSpanHandler, LoadHandler, LogSeverity, MediaAccessCallback,
    PaintElementType, PermissionHandler, PermissionPromptCallback, PermissionRequestResult,
    ProcessId, ProcessMessage, Rect, RenderHandler, RenderProcessHandler, ScreenInfo,
    TransitionType, V8Context,
    V8Handler, V8Value, WrapApp, WrapBrowserProcessHandler, WrapClient, WrapDisplayHandler,
    WrapLifeSpanHandler, WrapLoadHandler, WrapPermissionHandler, WrapRenderHandler,
    WrapRenderProcessHandler, WrapV8Handler, wrap_app, wrap_browser_process_handler, wrap_client,
    wrap_display_handler, wrap_life_span_handler, wrap_load_handler, wrap_permission_handler,
    wrap_render_handler, wrap_render_process_handler, wrap_v8_handler,
};
use serde::Deserialize;
use winit::event_loop::EventLoopProxy;

use crate::launcher::PlayerProfileStore;
use crate::metrics::Metrics;
use crate::renderer::Renderer;

const PROFILE_FLAG_PREFIX: &str = "--tabletop-profile-file=";

#[derive(Debug, Clone)]
pub enum UserEvent {
    PumpCef,
    Redraw,
    Title(String),
}

#[derive(Debug, Deserialize)]
pub struct SeatSpec {
    pub index: usize,
    pub x: f32,
    pub z: f32,
    pub yaw: f32,
}

#[derive(Debug, Deserialize)]
pub struct MatSpec {
    pub color: String,
    #[serde(default, rename = "pictureUrl")]
    pub picture_url: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FigureSpec {
    pub seat: usize,
    #[serde(default)]
    pub label: String,
    pub color: String,
    #[allow(dead_code)]
    #[serde(default, rename = "portraitUrl")]
    pub portrait_url: String,
    #[serde(default)]
    pub online: bool,
}

#[derive(Debug, Deserialize)]
pub struct ArmSpec {
    pub shoulder: [f32; 3],
    pub elbow: [f32; 3],
    pub hand: [f32; 3],
    #[serde(rename = "handQuat")]
    pub hand_quat: [f32; 4],
    #[serde(default)]
    pub holding: bool,
    #[serde(default)]
    pub green: f32,
}

#[derive(Debug, Deserialize)]
pub struct FrameFigureSpec {
    pub seat: usize,
    pub kind: String,
    pub visible: bool,
    #[serde(default)]
    pub online: bool,
    #[serde(default)]
    pub label: String,
    pub color: String,
    #[allow(dead_code)]
    #[serde(default, rename = "portraitUrl")]
    pub portrait_url: String,
    #[serde(rename = "seatPos")]
    pub seat_pos: [f32; 3],
    #[serde(rename = "seatYaw")]
    pub seat_yaw: f32,
    #[serde(rename = "headPos")]
    pub head_pos: [f32; 3],
    #[serde(rename = "headQuat")]
    pub head_quat: [f32; 4],
    #[serde(default = "default_one", rename = "headScaleY")]
    pub head_scale_y: f32,
    #[serde(default, rename = "chestYaw")]
    pub chest_yaw: f32,
    pub neck: [[f32; 3]; 4],
    #[serde(default, rename = "neckSpots")]
    pub neck_spots: f32,
    pub arms: [ArmSpec; 2],
    #[serde(rename = "labelPos")]
    pub label_pos: [f32; 3],
}

#[derive(Debug, Deserialize)]
pub struct FrameHologramSpec {
    pub id: String,
    pub pos: [f32; 3],
    pub yaw: f32,
    pub w: f32,
    pub h: f32,
    pub foot: f32,
    #[serde(default, rename = "artUrl")]
    pub art_url: Option<String>,
    #[serde(default, rename = "cardFrontUrl")]
    pub card_front_url: Option<String>,
    #[serde(rename = "box")]
    pub box_uv: [f32; 4],
    pub power: f32,
    pub light: f32,
    pub time: f32,
    #[serde(default)]
    pub plain: bool,
    #[serde(default, rename = "vitalsText")]
    pub vitals_text: Option<String>,
    #[serde(default, rename = "vitalsHurt")]
    pub vitals_hurt: bool,
}

#[derive(Debug, Deserialize)]
pub struct FramePaperSpec {
    pub id: String,
    pub pos: [f32; 3],
    pub yaw: f32,
    pub scale: f32,
    pub text: String,
    #[serde(default)]
    pub hurt: bool,
}

#[derive(Debug, Deserialize)]
pub struct FrameScrapSpec {
    pub id: String,
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    pub scale: f32,
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub draw: String,
    #[serde(default)]
    pub tint: String,
    #[serde(default)]
    pub ink: String,
}

#[derive(Debug, Deserialize)]
pub struct FrameSpriteSpec {
    #[allow(dead_code)]
    pub id: String,
    #[serde(rename = "frontUrl")]
    pub front_url: String,
    #[serde(rename = "backUrl")]
    pub back_url: String,
    pub side: String,
    pub anchor: [f32; 3],
    pub yaw: f32,
    pub scale: f32,
    pub height: f32,
    #[serde(default, rename = "frontOffset")]
    pub front_offset: [f32; 2],
    #[serde(default, rename = "backOffset")]
    pub back_offset: [f32; 2],
    #[serde(default, rename = "timeMs")]
    pub time_ms: f32,
    #[serde(default = "default_one")]
    pub opacity: f32,
}

#[derive(Debug, Deserialize)]
pub struct BgCardSpec {
    pub p: [f32; 3],
    pub q: [f32; 4],
    pub color: String,
}

#[derive(Debug, Deserialize)]
pub struct BgStackSpec {
    pub p: [f32; 3],
    pub yaw: f32,
    pub height: f32,
}

#[derive(Debug, Deserialize)]
pub struct BgBodySpec {
    pub left: [f32; 3],
    pub right: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
}

#[derive(Debug, Deserialize)]
pub struct BgSiteUpdateSpec {
    pub site: usize,
    #[serde(default)]
    pub cards: Vec<BgCardSpec>,
    #[serde(default)]
    pub stacks: Vec<BgStackSpec>,
    #[serde(default)]
    pub bodies: Vec<BgBodySpec>,
}

#[derive(Debug, Deserialize)]
pub struct ZoneSpec {
    pub key: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub shared: bool,
    #[serde(default)]
    pub x: f32,
    #[serde(default)]
    pub z: f32,
}

#[derive(Debug, Deserialize)]
pub struct PrintMarkSpec {
    pub x: f32,
    pub z: f32,
    #[serde(rename = "halfW")]
    pub half_w: f32,
    #[serde(rename = "halfH")]
    pub half_h: f32,
    pub radius: f32,
    pub line: f32,
    #[serde(rename = "lineAlpha")]
    pub line_alpha: f32,
    #[serde(rename = "fillAlpha")]
    pub fill_alpha: f32,
}

#[derive(Debug, Deserialize)]
pub struct PrintWordSpec {
    pub x: f32,
    pub z: f32,
    #[serde(rename = "halfW")]
    pub half_w: f32,
    #[serde(rename = "halfH")]
    pub half_h: f32,
    #[serde(rename = "cellX")]
    pub cell_x: f32,
    #[serde(rename = "cellY")]
    pub cell_y: f32,
    pub alpha: f32,
}

#[derive(Debug, Deserialize)]
pub struct SharedZonePrintSpec {
    pub x: f32,
    pub z: f32,
    pub mark: PrintMarkSpec,
    #[serde(default)]
    pub words: Vec<PrintWordSpec>,
}

#[derive(Debug, Deserialize)]
pub struct MarkSpec {
    pub from: [f32; 2],
    pub to: [f32; 2],
    pub color: String,
}

#[derive(Debug, Deserialize)]
pub struct CameraSpec {
    pub eye: [f32; 3],
    pub quat: [f32; 4],
    pub fov: f32,
    pub near: f32,
    pub far: f32,
}

#[derive(Debug, Deserialize)]
pub struct FrameCardSpec {
    pub id: String,
    pub p: [f32; 3],
    pub q: [f32; 4],
    pub s: f32,
    #[serde(rename = "faceUp")]
    pub face_up: bool,
    #[serde(rename = "inHand")]
    pub in_hand: bool,
    #[serde(default)]
    pub selected: bool,
    #[serde(default)]
    pub focused: bool,
    #[serde(default)]
    pub hovered: bool,
    #[serde(default)]
    pub pointed: bool,
    #[serde(default, rename = "frontUrl")]
    pub front_url: Option<String>,
    #[serde(default, rename = "backUrl")]
    pub back_url: Option<String>,
    #[serde(default)]
    pub aura: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AuraSpec {
    pub p: [f32; 3],
    pub q: [f32; 4],
    pub s: f32,
    pub style: u32,
    pub color: String,
    pub bright: String,
    #[serde(default)]
    pub time: f32,
    #[serde(default)]
    pub stir: f32,
    #[serde(default)]
    pub power: f32,
    #[serde(default)]
    pub crowd: f32,
    #[serde(default, rename = "inHand")]
    pub in_hand: bool,
}

#[derive(Debug, Deserialize)]
pub struct PropSpec {
    pub look: String,
    pub p: [f32; 3],
    pub q: [f32; 4],
    pub s: f32,
    pub color: String,
    #[serde(default)]
    pub rim: Option<String>,
    #[serde(default = "default_one")]
    pub opacity: f32,
}

#[derive(Debug, Deserialize)]
pub struct DieSpec {
    pub kind: String,
    #[serde(default)]
    pub label: String,
    pub p: [f32; 3],
    pub q: [f32; 4],
    #[serde(default = "default_one")]
    pub s: f32,
}

#[derive(Debug, Deserialize)]
pub struct ParticleSpec {
    pub at: [f32; 3],
    #[serde(default)]
    pub wait: f32,
    pub speed: [f32; 3],
    pub life: f32,
    pub size: [f32; 2],
    #[serde(default)]
    pub shape: u32,
    #[serde(default)]
    pub seed: f32,
    #[serde(default = "default_one")]
    pub drag: f32,
    #[serde(default)]
    pub lift: f32,
    #[serde(default)]
    pub sway: f32,
    #[serde(default = "default_one")]
    pub solid: f32,
    pub young: String,
    pub old: String,
    #[serde(default = "default_one")]
    pub rate: f32,
}

fn default_one() -> f32 {
    1.0
}

#[derive(Debug, Deserialize)]
pub struct CardSpec {
    pub holder: i32,
    pub zone: String,
    pub index: i32,
    #[serde(rename = "faceUp")]
    pub face_up: bool,
    pub x: f32,
    pub z: f32,
    pub turn: f32,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op")]
pub enum HostCommand {
    #[serde(rename = "initRoom")]
    InitRoom {
        #[serde(default, rename = "roomId")]
        room_id: String,
        #[serde(default)]
        origin: String,
        #[serde(default)]
        me: i32,
        #[serde(default, rename = "backUrl")]
        back_url: String,
        #[serde(default)]
        zones: Vec<ZoneSpec>,
    },
    #[serde(rename = "setMatPrint")]
    SetMatPrint {
        #[serde(default)]
        marks: Vec<PrintMarkSpec>,
        #[serde(default)]
        words: Vec<PrintWordSpec>,
        #[serde(default)]
        shared: Vec<SharedZonePrintSpec>,
        #[serde(default, rename = "sheetWidth")]
        sheet_width: u32,
        #[serde(default, rename = "sheetHeight")]
        sheet_height: u32,
        #[serde(default, rename = "sheetPngBase64")]
        sheet_png_base64: String,
    },
    #[serde(rename = "sceneMode")]
    SceneMode { playing: bool },
    #[serde(rename = "setPlayers")]
    SetPlayers {
        seats: Vec<SeatSpec>,
        mats: Vec<Option<MatSpec>>,
        #[serde(default)]
        figures: Vec<FigureSpec>,
        #[serde(default)]
        edge: f32,
    },
    #[serde(rename = "setMarks")]
    SetMarks {
        #[serde(default)]
        marks: Vec<MarkSpec>,
        #[serde(default)]
        sketch: Option<MarkSpec>,
    },
    #[serde(rename = "frame")]
    Frame {
        camera: CameraSpec,
        cards: Vec<FrameCardSpec>,
        #[serde(default)]
        auras: Vec<AuraSpec>,
        #[serde(default)]
        props: Vec<PropSpec>,
        #[serde(default)]
        dice: Vec<DieSpec>,
        #[serde(default)]
        figures: Vec<FrameFigureSpec>,
        #[serde(default)]
        holograms: Vec<FrameHologramSpec>,
        #[serde(default)]
        papers: Vec<FramePaperSpec>,
        #[serde(default)]
        scraps: Vec<FrameScrapSpec>,
        #[serde(default)]
        sprites: Vec<FrameSpriteSpec>,
    },
    #[serde(rename = "setDaylight")]
    SetDaylight {
        to: [f32; 3],
        light: f32,
        sun: f32,
        lamps: f32,
        shine: [f32; 3],
        high: [f32; 3],
        low: [f32; 3],
        outside: [f32; 3],
    },
    #[serde(rename = "setBackground")]
    SetBackground {
        enabled: bool,
        #[serde(default, rename = "tableCount")]
        table_count: usize,
        #[serde(default)]
        updates: Vec<BgSiteUpdateSpec>,
    },
    #[serde(rename = "hostGetState")]
    HostGetState,
    #[serde(rename = "hostStartLocal")]
    HostStartLocal {
        #[serde(default)]
        lan: bool,
        #[serde(default, rename = "publicUrl")]
        public_url: Option<String>,
    },
    #[serde(rename = "hostStopLocal")]
    HostStopLocal,
    #[serde(rename = "hostConnect")]
    HostConnect { url: String },
    #[serde(rename = "hostRetry")]
    HostRetry,
    #[serde(rename = "hostOpenLauncher")]
    HostOpenLauncher,
    #[serde(rename = "hostExportDiagnostics")]
    HostExportDiagnostics,
    #[serde(rename = "saveProfile")]
    SaveProfile {
        key: String,
        #[serde(default)]
        value: Option<String>,
    },
    #[serde(rename = "confirmQuit")]
    ConfirmQuit,
    #[serde(rename = "cancelQuit")]
    CancelQuit,
    #[serde(rename = "setOptions")]
    SetOptions {
        #[serde(default)]
        quality: String,
        #[serde(default)]
        calm: bool,
        #[serde(default)]
        auras: bool,
        #[serde(default)]
        holograms: bool,
        #[serde(default)]
        sprites: bool,
        #[serde(default)]
        others: bool,
        #[serde(default, rename = "hideHeads")]
        hide_heads: bool,
    },
    #[serde(rename = "burst")]
    Burst {
        pos: [f32; 3],
        #[serde(default)]
        yaw: f32,
        particles: Vec<ParticleSpec>,
    },
    #[serde(rename = "clearEffects")]
    ClearEffects,
    #[serde(rename = "clearScope")]
    ClearScope,
    #[serde(rename = "syncCards")]
    SyncCards { cards: Vec<CardSpec> },
    #[serde(rename = "cameraLook")]
    CameraLook { dx: f32, dy: f32 },
    #[serde(rename = "cameraZoom")]
    CameraZoom { amount: f32 },
    #[serde(rename = "cameraReset")]
    CameraReset,
    #[serde(rename = "cameraVisit")]
    CameraVisit { x: f32, z: f32, yaw: f32 },
    #[serde(rename = "cameraFly")]
    CameraFly { code: String, down: bool },
    #[serde(rename = "cameraFlyFast")]
    CameraFlyFast { fast: bool },
    #[serde(rename = "cameraFlyStop")]
    CameraFlyStop,
    #[serde(rename = "telemetry")]
    Telemetry {
        kind: String,
        detail: serde_json::Value,
    },
}

pub struct AppShared {
    pub proxy: Mutex<Option<EventLoopProxy<UserEvent>>>,
    pub pump_wake_pending: AtomicBool,
    pub next_pump_at: Mutex<Option<Instant>>,
    pub fake_audio_device: bool,
    pub profile_file: Mutex<Option<PathBuf>>,
}

impl AppShared {
    pub fn new(fake_audio_device: bool) -> Arc<Self> {
        let profile_file = std::env::args().find_map(|arg| {
            arg.strip_prefix(PROFILE_FLAG_PREFIX)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
        });
        Arc::new(Self {
            proxy: Mutex::new(None),
            pump_wake_pending: AtomicBool::new(false),
            next_pump_at: Mutex::new(None),
            fake_audio_device,
            profile_file: Mutex::new(profile_file),
        })
    }

    pub fn set_proxy(&self, proxy: EventLoopProxy<UserEvent>) {
        if let Ok(mut slot) = self.proxy.lock() {
            *slot = Some(proxy);
        }
    }

    pub fn schedule_pump(&self, delay_ms: i64) {
        let clamped = delay_ms.clamp(0, 33) as u64;
        let when = Instant::now() + Duration::from_millis(clamped);
        if let Ok(mut slot) = self.next_pump_at.lock() {
            *slot = Some(match *slot {
                Some(prev) => prev.min(when),
                None => when,
            });
        }
        if !self.pump_wake_pending.swap(true, Ordering::AcqRel)
            && let Ok(slot) = self.proxy.lock()
            && let Some(proxy) = slot.as_ref()
        {
            let _ = proxy.send_event(UserEvent::PumpCef);
        }
    }

    pub fn clear_wake(&self) {
        self.pump_wake_pending.store(false, Ordering::Release);
    }

    pub fn should_pump(&self, last_pump: Option<Instant>) -> bool {
        const MIN_INTERVAL: Duration = Duration::from_millis(1);
        const MAX_DELAY: Duration = Duration::from_millis(33);
        let now = Instant::now();
        if let Some(last) = last_pump
            && now.duration_since(last) < MIN_INTERVAL
        {
            return false;
        }
        let scheduled_due = self
            .next_pump_at
            .lock()
            .ok()
            .and_then(|g| *g)
            .is_some_and(|when| now >= when);
        let max_due = last_pump.is_none_or(|last| now.duration_since(last) >= MAX_DELAY);
        if scheduled_due || max_due {
            if let Ok(mut slot) = self.next_pump_at.lock() {
                *slot = None;
            }
            return true;
        }
        false
    }
}

pub struct ClientShared {
    pub renderer: Arc<Mutex<Renderer>>,
    pub metrics: Arc<Mutex<Metrics>>,
    pub proxy: EventLoopProxy<UserEvent>,
    pub browser: Mutex<Option<Browser>>,
    pub closed: Mutex<bool>,
    pub logical_size: Mutex<[i32; 2]>,
    pub scale_factor: Mutex<f32>,
    pub commands: Mutex<VecDeque<HostCommand>>,
    pub fallback_to_cpu_requested: Mutex<bool>,
    pub main_frame_loaded: Mutex<bool>,
    pub load_error: Mutex<Option<(String, i32, String)>>,
}

impl ClientShared {
    /// Removes and returns the browser handle without holding the mutex across CEF calls.
    pub fn take_browser(&self) -> Option<Browser> {
        self.browser.lock().ok().and_then(|mut slot| slot.take())
    }

    /// Clones the current browser host without holding the mutex across CEF calls.
    pub fn browser_host(&self) -> Option<cef::BrowserHost> {
        let browser = self.browser.lock().ok().and_then(|slot| slot.clone())?;
        browser.host()
    }

    /// Clones the current main frame without holding the mutex across CEF calls.
    pub fn main_frame(&self) -> Option<Frame> {
        let browser = self.browser.lock().ok().and_then(|slot| slot.clone())?;
        browser.main_frame()
    }

    pub fn reset_closed(&self) {
        if let Ok(mut closed) = self.closed.lock() {
            *closed = false;
        }
    }
}

wrap_app! {
    struct DesktopApp {
        shared: Arc<AppShared>,
    }

    impl App {
        fn on_before_command_line_processing(
            &self,
            process_type: Option<&CefString>,
            command_line: Option<&mut CommandLine>,
        ) {
            let Some(cmd) = command_line else { return };
            let is_browser = process_type.is_none_or(|p| p.to_string().is_empty());
            if is_browser {
                let k_auto = CefString::from("autoplay-policy");
                let v_auto = CefString::from("no-user-gesture-required");
                cmd.append_switch_with_value(Some(&k_auto), Some(&v_auto));
                cmd.append_switch(Some(&CefString::from("enable-media-stream")));
                if self.shared.fake_audio_device {
                    cmd.append_switch(Some(&CefString::from("use-fake-device-for-media-stream")));
                }
            }
        }

        fn browser_process_handler(&self) -> Option<BrowserProcessHandler> {
            Some(DesktopBrowserProcessHandler::new(Arc::clone(&self.shared)))
        }

        fn render_process_handler(&self) -> Option<RenderProcessHandler> {
            Some(DesktopRenderProcessHandler::new(Arc::clone(&self.shared)))
        }
    }
}

wrap_browser_process_handler! {
    struct DesktopBrowserProcessHandler {
        shared: Arc<AppShared>,
    }

    impl BrowserProcessHandler {
        fn on_schedule_message_pump_work(&self, delay_ms: i64) {
            self.shared.schedule_pump(delay_ms);
        }

        fn on_before_child_process_launch(&self, command_line: Option<&mut CommandLine>) {
            if let Some(cmd) = command_line
                && let Ok(guard) = self.shared.profile_file.lock()
                && let Some(path) = guard.as_ref()
            {
                let key = CefString::from("tabletop-profile-file");
                let val = CefString::from(path.to_string_lossy().as_ref());
                cmd.append_switch_with_value(Some(&key), Some(&val));
            }
        }
    }
}

wrap_v8_handler! {
    struct NativeHostSendHandler;

    impl V8Handler {
        fn execute(
            &self,
            _name: Option<&CefString>,
            _object: Option<&mut V8Value>,
            arguments: Option<&[Option<V8Value>]>,
            _retval: Option<&mut Option<V8Value>>,
            _exception: Option<&mut CefString>,
        ) -> ::std::os::raw::c_int {
            let Some(args) = arguments else { return 1 };
            let Some(Some(first)) = args.first() else { return 1 };
            let json = CefString::from(&first.string_value()).to_string();
            if json.is_empty() {
                return 1;
            }
            if let Some(ctx) = cef::v8_context_get_current_context()
                && let Some(frame) = ctx.frame()
                && let Some(mut msg) = cef::process_message_create(Some(&CefString::from("native_host")))
                && let Some(list) = msg.argument_list()
            {
                let payload = CefString::from(json.as_str());
                list.set_string(0, Some(&payload));
                frame.send_process_message(ProcessId::BROWSER, Some(&mut msg));
            }
            1
        }
    }
}

wrap_render_process_handler! {
    struct DesktopRenderProcessHandler {
        shared: Arc<AppShared>,
    }

    impl RenderProcessHandler {
        fn on_context_created(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            context: Option<&mut V8Context>,
        ) {
            let (Some(frame), Some(ctx)) = (frame, context) else {
                return;
            };
            if frame.is_main() == 0 {
                return;
            }
            let Some(global) = ctx.global() else { return };
            let Some(bridge) = cef::v8_value_create_object(None, None) else {
                return;
            };
            let mut handler = NativeHostSendHandler::new();
            let send_name = CefString::from("send");
            if let Some(mut send_fn) = cef::v8_value_create_function(Some(&send_name), Some(&mut handler)) {
                bridge.set_value_bykey(
                    Some(&send_name),
                    Some(&mut send_fn),
                    cef::V8Propertyattribute::default(),
                );
            }
            if let Some(mut ver) = cef::v8_value_create_string(Some(&CefString::from("0.1.0"))) {
                bridge.set_value_bykey(
                    Some(&CefString::from("version")),
                    Some(&mut ver),
                    cef::V8Propertyattribute::default(),
                );
            }
            if let Some(mut plat) = cef::v8_value_create_string(Some(&CefString::from(std::env::consts::OS))) {
                bridge.set_value_bykey(
                    Some(&CefString::from("platform")),
                    Some(&mut plat),
                    cef::V8Propertyattribute::default(),
                );
            }
            let mut bridge_mut = bridge;
            global.set_value_bykey(
                Some(&CefString::from("__nativeHost")),
                Some(&mut bridge_mut),
                cef::V8Propertyattribute::default(),
            );

            // Sync cross-server player profile/portrait/mat before any page script executes.
            let url = CefString::from(&frame.url()).to_string();
            if (url.starts_with("http://") || url.starts_with("https://"))
                && let Ok(guard) = self.shared.profile_file.lock()
                && let Some(path) = guard.as_ref()
            {
                let seed_json = PlayerProfileStore::load_path(path).seed_json();
                let script = format!(
                    r#"(() => {{
  const keys = new Set(['profile', 'portrait', 'mat']);
  const seed = {seed_json};
  const origSet = Storage.prototype.setItem;
  const origRemove = Storage.prototype.removeItem;
  const ls = (() => {{ try {{ return window.localStorage; }} catch {{ return null; }} }})();
  if (!ls) return;
  for (const [k, v] of Object.entries(seed)) {{
    if (!keys.has(k)) continue;
    try {{
      if (typeof v === 'string') origSet.call(ls, k, v);
      else if (v === null) origRemove.call(ls, k);
    }} catch {{}}
  }}
  const emit = (key, value) => {{
    try {{ window.__nativeHost?.send(JSON.stringify({{ op: 'saveProfile', key, value }})); }} catch {{}}
  }};
  Storage.prototype.setItem = function(key, value) {{
    origSet.apply(this, arguments);
    if (this === ls && keys.has(String(key))) emit(String(key), String(value));
  }};
  Storage.prototype.removeItem = function(key) {{
    origRemove.apply(this, arguments);
    if (this === ls && keys.has(String(key))) emit(String(key), null);
  }};
}})();"#
                );
                let mut retval = None;
                let mut exc = None;
                let _ = ctx.eval(
                    Some(&CefString::from(script.as_str())),
                    Some(&CefString::from("desktop://profile-sync")),
                    1,
                    Some(&mut retval),
                    Some(&mut exc),
                );
            }
        }
    }
}

wrap_render_handler! {
    struct DesktopRenderHandler {
        shared: Arc<ClientShared>,
    }

    impl RenderHandler {
        fn view_rect(&self, _browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            let Some(rect) = rect else { return };
            let [w, h] = self.shared.logical_size.lock().map(|g| *g).unwrap_or([1280, 720]);
            rect.x = 0;
            rect.y = 0;
            rect.width = w.max(1);
            rect.height = h.max(1);
        }

        fn screen_info(
            &self,
            _browser: Option<&mut Browser>,
            screen_info: Option<&mut ScreenInfo>,
        ) -> ::std::os::raw::c_int {
            let Some(info) = screen_info else { return 0 };
            let [w, h] = self.shared.logical_size.lock().map(|g| *g).unwrap_or([1280, 720]);
            let dpr = self.shared.scale_factor.lock().map(|g| *g).unwrap_or(1.0);
            let rect = Rect {
                x: 0,
                y: 0,
                width: w.max(1),
                height: h.max(1),
            };
            info.size = size_of::<cef::sys::_cef_screen_info_t>();
            info.device_scale_factor = dpr;
            info.depth = 32;
            info.depth_per_component = 8;
            info.is_monochrome = 0;
            info.rect = rect.clone();
            info.available_rect = rect;
            1
        }

        fn on_popup_show(&self, _browser: Option<&mut Browser>, show: ::std::os::raw::c_int) {
            if let Ok(mut renderer) = self.shared.renderer.lock() {
                if show == 0 {
                    renderer.clear_popup();
                } else {
                    renderer.popup_visible = true;
                }
            }
            let _ = self.shared.proxy.send_event(UserEvent::Redraw);
        }

        fn on_popup_size(&self, _browser: Option<&mut Browser>, rect: Option<&Rect>) {
            let Some(r) = rect else { return };
            if let Ok(mut renderer) = self.shared.renderer.lock() {
                renderer.popup_rect_logical = [r.x, r.y, r.width, r.height];
            }
            let _ = self.shared.proxy.send_event(UserEvent::Redraw);
        }

        fn on_paint(
            &self,
            _browser: Option<&mut Browser>,
            type_: PaintElementType,
            dirty_rects: Option<&[Rect]>,
            buffer: *const u8,
            width: ::std::os::raw::c_int,
            height: ::std::os::raw::c_int,
        ) {
            if buffer.is_null() || width <= 0 || height <= 0 {
                return;
            }
            let t0 = Instant::now();
            let byte_len = width as usize * height as usize * 4;
            let pixels = unsafe { std::slice::from_raw_parts(buffer, byte_len) };
            let is_popup = type_ == PaintElementType::POPUP;
            if let Ok(mut renderer) = self.shared.renderer.lock() {
                renderer.upload_cpu_paint(
                    is_popup,
                    width as u32,
                    height as u32,
                    dirty_rects.unwrap_or(&[]),
                    pixels,
                );
            }
            let upload_ms = t0.elapsed().as_secs_f64() * 1000.0;
            if let Ok(mut metrics) = self.shared.metrics.lock() {
                metrics.record_first_paint();
                metrics.cef_paint_count += 1;
                metrics.push_osr_upload(upload_ms);
                if metrics.osr_mode != "fallback_cpu" {
                    metrics.osr_mode = "cpu_dirty_rect".to_owned();
                }
            }
            let _ = self.shared.proxy.send_event(UserEvent::Redraw);
        }

        fn on_accelerated_paint(
            &self,
            _browser: Option<&mut Browser>,
            type_: PaintElementType,
            _dirty_rects: Option<&[Rect]>,
            info: Option<&AcceleratedPaintInfo>,
        ) {
            let Some(info) = info else { return };
            let t0 = Instant::now();
            let is_popup = type_ == PaintElementType::POPUP;
            let result = match self.shared.renderer.lock() {
                Ok(mut renderer) => renderer.import_accelerated_paint(is_popup, info),
                Err(_) => return,
            };
            match result {
                Ok(()) => {
                    let upload_ms = t0.elapsed().as_secs_f64() * 1000.0;
                    if let Ok(mut metrics) = self.shared.metrics.lock() {
                        metrics.record_first_paint();
                        metrics.cef_paint_count += 1;
                        metrics.push_osr_upload(upload_ms);
                        #[cfg(target_os = "linux")]
                        {
                            metrics.osr_mode = "gpu_dmabuf".to_owned();
                        }
                        #[cfg(target_os = "windows")]
                        {
                            metrics.osr_mode = "gpu_d3d11".to_owned();
                        }
                        #[cfg(target_os = "macos")]
                        {
                            metrics.osr_mode = "gpu_iosurface".to_owned();
                        }
                    }
                    let _ = self.shared.proxy.send_event(UserEvent::Redraw);
                }
                Err(error) => {
                    eprintln!("[cef-osr] Accelerated paint import failed ({error}); requesting CPU fallback");
                    if let Ok(mut metrics) = self.shared.metrics.lock() {
                        metrics.gpu_import_error = Some(error.to_string());
                        metrics.osr_mode = "fallback_cpu".to_owned();
                    }
                    if let Ok(mut flag) = self.shared.fallback_to_cpu_requested.lock() {
                        *flag = true;
                    }
                }
            }
        }
    }
}

wrap_life_span_handler! {
    struct DesktopLifeSpanHandler {
        shared: Arc<ClientShared>,
    }

    impl LifeSpanHandler {
        fn on_after_created(&self, browser: Option<&mut Browser>) {
            if let Some(browser) = browser
                && let Ok(mut slot) = self.shared.browser.lock()
            {
                *slot = Some(browser.clone());
            }
        }

        fn on_before_close(&self, _browser: Option<&mut Browser>) {
            if let Ok(mut slot) = self.shared.browser.lock() {
                *slot = None;
            }
            if let Ok(mut closed) = self.shared.closed.lock() {
                *closed = true;
            }
        }
    }
}

wrap_permission_handler! {
    struct DesktopPermissionHandler;

    impl PermissionHandler {
        fn on_request_media_access_permission(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _requesting_origin: Option<&CefString>,
            requested_permissions: u32,
            callback: Option<&mut MediaAccessCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(cb) = callback {
                cb.cont(requested_permissions);
            }
            1
        }

        fn on_show_permission_prompt(
            &self,
            _browser: Option<&mut Browser>,
            _prompt_id: u64,
            _requesting_origin: Option<&CefString>,
            _requested_permissions: u32,
            callback: Option<&mut PermissionPromptCallback>,
        ) -> ::std::os::raw::c_int {
            if let Some(cb) = callback {
                cb.cont(PermissionRequestResult::ACCEPT);
            }
            1
        }
    }
}

wrap_display_handler! {
    struct DesktopDisplayHandler {
        shared: Arc<ClientShared>,
    }

    impl DisplayHandler {
        fn on_title_change(&self, _browser: Option<&mut Browser>, title: Option<&CefString>) {
            if let Some(title) = title {
                let text = title.to_string();
                if !text.is_empty() {
                    let _ = self.shared.proxy.send_event(UserEvent::Title(text));
                }
            }
        }

        fn on_console_message(
            &self,
            _browser: Option<&mut Browser>,
            level: LogSeverity,
            message: Option<&CefString>,
            source: Option<&CefString>,
            line: ::std::os::raw::c_int,
        ) -> ::std::os::raw::c_int {
            let msg = message.map(ToString::to_string).unwrap_or_default();
            let src = source.map(ToString::to_string).unwrap_or_default();
            eprintln!("[cef:{:?}] {msg} ({src}:{line})", level.as_ref());
            0
        }
    }
}

wrap_load_handler! {
    struct DesktopLoadHandler {
        shared: Arc<ClientShared>,
    }

    impl LoadHandler {
        fn on_load_start(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _transition_type: TransitionType,
        ) {
            if let Some(frame) = frame
                && frame.is_main() != 0
            {
                if let Ok(mut loaded) = self.shared.main_frame_loaded.lock() {
                    *loaded = false;
                }
                if let Ok(mut metrics) = self.shared.metrics.lock() {
                    metrics.eval_js_done = false;
                }
            }
        }

        fn on_load_end(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _http_status_code: ::std::os::raw::c_int,
        ) {
            if let Some(frame) = frame
                && frame.is_main() != 0
                && let Ok(mut loaded) = self.shared.main_frame_loaded.lock()
            {
                *loaded = true;
            }
        }

        fn on_load_error(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            error_code: cef::Errorcode,
            error_text: Option<&CefString>,
            failed_url: Option<&CefString>,
        ) {
            let code = error_code.as_ref().clone() as i32;
            if code == crate::launcher::ERR_ABORTED {
                return;
            }
            if let Some(frame) = frame
                && frame.is_main() != 0
            {
                let url = failed_url.map(ToString::to_string).unwrap_or_default();
                let text = error_text.map(ToString::to_string).unwrap_or_else(|| format!("Error {code}"));
                if let Ok(mut err) = self.shared.load_error.lock() {
                    *err = Some((url, code, text));
                }
            }
        }
    }
}

pub fn dispatch_host_event(frame: &Frame, event: &serde_json::Value) {
    if let Ok(payload) = serde_json::to_string(event) {
        let js = format!("window.__nativeHostDispatch && window.__nativeHostDispatch({payload});");
        frame.execute_java_script(
            Some(&CefString::from(js.as_str())),
            Some(&CefString::from("desktop://event")),
            1,
        );
    }
}

wrap_client! {
    struct DesktopClient {
        shared: Arc<ClientShared>,
    }

    impl Client {
        fn render_handler(&self) -> Option<RenderHandler> {
            Some(DesktopRenderHandler::new(Arc::clone(&self.shared)))
        }

        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(DesktopLifeSpanHandler::new(Arc::clone(&self.shared)))
        }

        fn permission_handler(&self) -> Option<PermissionHandler> {
            Some(DesktopPermissionHandler::new())
        }

        fn display_handler(&self) -> Option<DisplayHandler> {
            Some(DesktopDisplayHandler::new(Arc::clone(&self.shared)))
        }

        fn load_handler(&self) -> Option<LoadHandler> {
            Some(DesktopLoadHandler::new(Arc::clone(&self.shared)))
        }

        fn on_process_message_received(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _source_process: ProcessId,
            message: Option<&mut ProcessMessage>,
        ) -> ::std::os::raw::c_int {
            let Some(msg) = message else { return 0 };
            let name = CefString::from(&msg.name()).to_string();
            if name != "native_host" {
                return 0;
            }
            let Some(list) = msg.argument_list() else {
                return 1;
            };
            let json = CefString::from(&list.string(0)).to_string();
            if let Ok(mut metrics) = self.shared.metrics.lock() {
                metrics.ipc_messages_received += 1;
            }
            match serde_json::from_str::<HostCommand>(&json) {
                Ok(cmd) => {
                    if let Ok(mut q) = self.shared.commands.lock() {
                        q.push_back(cmd);
                    }
                    let _ = self.shared.proxy.send_event(UserEvent::Redraw);
                }
                Err(error) => {
                    eprintln!("[cef-ipc] Invalid nativeHost command: {error}: {json}");
                }
            }
            1
        }
    }
}

pub fn make_app(shared: Arc<AppShared>) -> cef::App {
    DesktopApp::new(shared)
}

pub fn make_client(shared: Arc<ClientShared>) -> Client {
    DesktopClient::new(shared)
}
