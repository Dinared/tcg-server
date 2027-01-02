use std::f32::consts::{FRAC_PI_2, PI};

use bytemuck::{Pod, Zeroable};

use crate::effects::{AuraInstance, ParticleInput, ParticlePool};

pub const CARD_W: f32 = 0.63;
pub const CARD_H: f32 = 0.88;
pub const MAT_W: f32 = 6.1;
pub const MAT_D: f32 = 3.56;
pub const MAT_GAP: f32 = 0.2;

pub const CARD_FLAG_FACE_UP: u32 = 1 << 0;
pub const CARD_FLAG_IN_HAND: u32 = 1 << 1;
pub const CARD_FLAG_SELECTED: u32 = 1 << 2;
pub const CARD_FLAG_HOVERED: u32 = 1 << 3;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct BoxInstance {
    pub center: [f32; 3],
    pub yaw: f32,
    pub half_extents: [f32; 3],
    pub kind: u32,
    pub color: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct CardInstance {
    pub pos: [f32; 3],
    pub scale: f32,
    pub quat: [f32; 4],
    pub front_layer: i32,
    pub back_layer: i32,
    pub flags: u32,
    pub _pad: u32,
    pub aura: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct MarkVertex {
    pub pos: [f32; 3],
    pub color: [f32; 4],
}

#[derive(Clone, Debug)]
pub struct SeatLayout {
    pub index: usize,
    pub x: f32,
    pub z: f32,
    pub yaw: f32,
}

#[derive(Clone, Debug)]
pub struct MatLayout {
    pub color: [f32; 4],
    pub picture_url: Option<String>,
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
pub struct FigureLayout {
    pub seat: usize,
    pub color: [f32; 4],
    pub online: bool,
}

#[derive(Clone, Debug)]
pub struct ZoneLayout {
    pub shared: bool,
    pub x: f32,
    #[allow(dead_code)]
    pub z: f32,
}

#[derive(Clone, Debug)]
pub struct ResolvedMark {
    pub from: [f32; 2],
    pub to: [f32; 2],
    pub color: [f32; 4],
}

#[derive(Clone, Debug)]
pub struct FrameCard {
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    pub scale: f32,
    pub face_up: bool,
    pub in_hand: bool,
    pub selected: bool,
    pub focused: bool,
    pub hovered: bool,
    pub pointed: bool,
    pub front_url: Option<String>,
    pub back_url: Option<String>,
    pub aura: Option<[f32; 4]>,
}

#[derive(Clone, Debug)]
pub struct RenderOptions {
    pub quality: String,
    pub calm: bool,
    pub auras: bool,
    #[allow(dead_code)]
    pub holograms: bool,
    #[allow(dead_code)]
    pub sprites: bool,
    #[allow(dead_code)]
    pub others: bool,
    #[allow(dead_code)]
    pub hide_heads: bool,
}

impl Default for RenderOptions {
    fn default() -> Self {
        Self {
            quality: "high".to_owned(),
            calm: false,
            auras: true,
            holograms: true,
            sprites: true,
            others: true,
            hide_heads: false,
        }
    }
}

#[derive(Clone, Debug)]
pub struct FrameProp {
    pub look: String,
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    pub scale: f32,
    pub color: [f32; 4],
    pub rim: Option<[f32; 4]>,
    pub opacity: f32,
}

#[derive(Clone, Debug)]
pub struct FrameDie {
    pub kind: String,
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    pub scale: f32,
}

#[derive(Clone, Debug)]
pub struct FrameArm {
    pub shoulder: [f32; 3],
    pub elbow: [f32; 3],
    pub hand: [f32; 3],
    pub hand_quat: [f32; 4],
    pub holding: bool,
    pub green: f32,
}

#[derive(Clone, Debug)]
pub struct FrameFigure {
    pub seat: usize,
    pub kind: String,
    pub online: bool,
    pub label: String,
    pub color: String,
    pub portrait_url: String,
    pub seat_pos: [f32; 3],
    pub seat_yaw: f32,
    pub head_pos: [f32; 3],
    pub head_quat: [f32; 4],
    pub head_scale_y: f32,
    pub chest_yaw: f32,
    pub neck: [[f32; 3]; 4],
    pub neck_spots: f32,
    pub arms: [FrameArm; 2],
    pub label_pos: [f32; 3],
}

#[derive(Clone, Debug)]
pub struct FrameHologram {
    pub pos: [f32; 3],
    pub yaw: f32,
    pub w: f32,
    pub h: f32,
    pub foot: f32,
    pub art_url: Option<String>,
    pub card_front_url: Option<String>,
    pub box_uv: [f32; 4],
    pub power: f32,
    pub light: f32,
    pub time: f32,
    pub plain: bool,
    pub vitals_text: Option<String>,
    pub vitals_hurt: bool,
}

#[derive(Clone, Debug)]
pub struct FramePaper {
    pub id: String,
    pub pos: [f32; 3],
    pub yaw: f32,
    pub scale: f32,
    pub text: String,
    pub hurt: bool,
}

#[derive(Clone, Debug)]
pub struct FrameScrap {
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    pub scale: f32,
    pub kind: String,
    pub text: String,
    pub draw: String,
    pub tint: String,
    pub ink: String,
}

#[derive(Clone, Debug)]
pub struct FrameSprite {
    pub front_url: String,
    pub back_url: String,
    pub side: String,
    pub anchor: [f32; 3],
    pub yaw: f32,
    pub scale: f32,
    pub height: f32,
    pub front_offset: [f32; 2],
    pub back_offset: [f32; 2],
    pub time_ms: u32,
    pub opacity: f32,
}

#[derive(Clone, Debug)]
pub struct DaylightState {
    pub to: [f32; 3],
    pub light: f32,
    pub sun: f32,
    pub lamps: f32,
    pub shine: [f32; 3],
    pub high: [f32; 3],
    pub low: [f32; 3],
    pub outside: [f32; 3],
}

impl Default for DaylightState {
    fn default() -> Self {
        Self {
            to: [-0.7, 0.55, 0.45],
            light: 0.85,
            sun: 0.8,
            lamps: 0.15,
            shine: [1.0, 0.94, 0.84],
            high: [0.33, 0.55, 0.80],
            low: [0.78, 0.86, 0.88],
            outside: [0.85, 0.88, 0.90],
        }
    }
}

#[derive(Clone, Debug)]
pub struct ClothMatDraw {
    pub seat_index: usize,
    pub center: [f32; 3],
    pub yaw: f32,
    pub color: [f32; 4],
    pub url: Option<String>,
}

#[derive(Clone, Debug, Default)]
pub struct PrintMarkLayout {
    pub x: f32,
    pub z: f32,
    pub half_w: f32,
    pub half_h: f32,
    pub radius: f32,
    pub line: f32,
    pub line_alpha: f32,
    pub fill_alpha: f32,
}

#[derive(Clone, Debug, Default)]
pub struct PrintWordLayout {
    pub x: f32,
    pub z: f32,
    pub half_w: f32,
    pub half_h: f32,
    pub cell_x: f32,
    pub cell_y: f32,
    pub alpha: f32,
}

#[derive(Clone, Debug, Default)]
pub struct SharedZonePrintLayout {
    pub x: f32,
    pub z: f32,
    pub mark: PrintMarkLayout,
    pub words: Vec<PrintWordLayout>,
}

#[derive(Clone, Debug, Default)]
pub struct MatPrintState {
    pub marks: Vec<PrintMarkLayout>,
    pub words: Vec<PrintWordLayout>,
    pub shared: Vec<SharedZonePrintLayout>,
}

#[derive(Clone, Debug)]
pub struct FrameAura {
    pub instance: AuraInstance,
    pub in_hand: bool,
}

#[derive(Clone, Debug)]
pub struct TexturedMatDraw {
    pub center: [f32; 3],
    pub yaw: f32,
    pub url: String,
}

#[derive(Clone, Debug)]
pub struct LiveCard {
    pub zone: String,
    pub index: i32,
    pub face_up: bool,
    pub x: f32,
    pub z: f32,
    pub turn: f32,
}

#[derive(Clone, Debug)]
pub struct Camera {
    pub yaw: f32,
    pub pitch: f32,
    pub zoom: f32,
    pub target: [f32; 3],
    pub fly_offset: [f32; 3],
    fly_keys: u32,
    fly_fast: bool,
    // When synced from NativeTableRenderer over IPC:
    external_eye: Option<[f32; 3]>,
    external_quat: Option<[f32; 4]>,
    external_fov_deg: f32,
    external_near: f32,
    external_far: f32,
}

const FLY_W: u32 = 1 << 0;
const FLY_S: u32 = 1 << 1;
const FLY_A: u32 = 1 << 2;
const FLY_D: u32 = 1 << 3;
const FLY_Q: u32 = 1 << 4;
const FLY_E: u32 = 1 << 5;

impl Default for Camera {
    fn default() -> Self {
        Self {
            yaw: 0.0,
            pitch: -0.68,
            zoom: 0.0,
            target: [0.0, 0.0, 0.2],
            fly_offset: [0.0, 0.0, 0.0],
            fly_keys: 0,
            fly_fast: false,
            external_eye: None,
            external_quat: None,
            external_fov_deg: 56.0,
            external_near: 0.3,
            external_far: 130.0,
        }
    }
}

impl Camera {
    pub fn sync_external(&mut self, eye: [f32; 3], quat: [f32; 4], fov_deg: f32, near: f32, far: f32) {
        self.external_eye = Some(eye);
        self.external_quat = Some(quat);
        self.external_fov_deg = fov_deg.clamp(15.0, 120.0);
        self.external_near = near.max(0.05);
        self.external_far = far.max(self.external_near + 1.0);
    }

    pub fn clear_external(&mut self) {
        self.external_eye = None;
        self.external_quat = None;
    }

    pub fn look(&mut self, dx: f32, dy: f32) {
        self.clear_external();
        self.yaw -= dx * 0.005;
        self.pitch = (self.pitch - dy * 0.004).clamp(-1.45, 0.25);
    }

    pub fn zoom(&mut self, amount: f32) {
        self.clear_external();
        self.zoom = (self.zoom - amount * 0.004).clamp(-4.0, 6.0);
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn visit(&mut self, x: f32, z: f32, yaw: f32) {
        self.clear_external();
        self.target = [x, 0.0, z];
        self.yaw = yaw;
        self.pitch = -0.68;
        self.zoom = 0.0;
        self.fly_offset = [0.0, 0.0, 0.0];
    }

    pub fn set_fly_key(&mut self, code: &str, down: bool) {
        let bit = match code {
            "KeyW" | "ArrowUp" => FLY_W,
            "KeyS" | "ArrowDown" => FLY_S,
            "KeyA" | "ArrowLeft" => FLY_A,
            "KeyD" | "ArrowRight" => FLY_D,
            "KeyQ" => FLY_Q,
            "KeyE" => FLY_E,
            _ => return,
        };
        if down {
            self.fly_keys |= bit;
        } else {
            self.fly_keys &= !bit;
        }
    }

    pub fn set_fly_fast(&mut self, fast: bool) {
        self.fly_fast = fast;
    }

    pub fn fly_stop(&mut self) {
        self.fly_keys = 0;
        self.fly_fast = false;
    }

    pub fn step(&mut self, dt_secs: f32) {
        if self.external_eye.is_some() || self.fly_keys == 0 {
            return;
        }
        let speed = if self.fly_fast { 10.0 } else { 4.5 } * dt_secs.clamp(0.0, 0.1);
        let forward = [-self.yaw.sin(), -self.yaw.cos()];
        let right = [self.yaw.cos(), -self.yaw.sin()];
        if self.fly_keys & FLY_W != 0 {
            self.fly_offset[0] += forward[0] * speed;
            self.fly_offset[2] += forward[1] * speed;
        }
        if self.fly_keys & FLY_S != 0 {
            self.fly_offset[0] -= forward[0] * speed;
            self.fly_offset[2] -= forward[1] * speed;
        }
        if self.fly_keys & FLY_D != 0 {
            self.fly_offset[0] += right[0] * speed;
            self.fly_offset[2] += right[1] * speed;
        }
        if self.fly_keys & FLY_A != 0 {
            self.fly_offset[0] -= right[0] * speed;
            self.fly_offset[2] -= right[1] * speed;
        }
        if self.fly_keys & FLY_E != 0 {
            self.fly_offset[1] += speed;
        }
        if self.fly_keys & FLY_Q != 0 {
            self.fly_offset[1] = (self.fly_offset[1] - speed).max(-2.5);
        }
    }

    pub fn basis(&self) -> ([f32; 3], [f32; 3]) {
        if let Some(quat) = self.external_quat {
            return (
                normalize(apply_quat([1.0, 0.0, 0.0], quat)),
                normalize(apply_quat([0.0, 1.0, 0.0], quat)),
            );
        }
        let eye = self.eye_pos();
        let center = [
            self.target[0] + self.fly_offset[0],
            self.target[1] + self.fly_offset[1],
            self.target[2] + self.fly_offset[2],
        ];
        let f = normalize(sub(center, eye));
        let r = normalize(cross(f, [0.0, 1.0, 0.0]));
        let u = normalize(cross(r, f));
        (r, u)
    }

    pub fn eye_pos(&self) -> [f32; 3] {
        if let Some(eye) = self.external_eye {
            return eye;
        }
        let dist = (7.2 - self.zoom * 0.65).clamp(1.8, 16.0);
        let pitch_cos = (-self.pitch).cos().max(0.15);
        let pitch_sin = (-self.pitch).sin().max(0.15);
        [
            self.target[0] + self.fly_offset[0] + self.yaw.sin() * dist * pitch_cos,
            self.target[1] + self.fly_offset[1] + dist * pitch_sin,
            self.target[2] + self.fly_offset[2] + self.yaw.cos() * dist * pitch_cos,
        ]
    }

    pub fn projection(&self, aspect: f32) -> ([[f32; 4]; 4], f32, f32) {
        if self.external_eye.is_some() && self.external_quat.is_some() {
            let proj = perspective_rh_zo(
                self.external_fov_deg.to_radians(),
                aspect.max(0.1),
                self.external_near,
                self.external_far,
            );
            (proj, self.external_near, self.external_far)
        } else {
            let proj = perspective_rh_zo(45.0_f32.to_radians(), aspect.max(0.1), 0.1, 80.0);
            (proj, 0.1, 80.0)
        }
    }

    pub fn view_proj(&self, aspect: f32) -> [[f32; 4]; 4] {
        let (proj, _, _) = self.projection(aspect);
        if let (Some(eye), Some(quat)) = (self.external_eye, self.external_quat) {
            let right = apply_quat([1.0, 0.0, 0.0], quat);
            let up = apply_quat([0.0, 1.0, 0.0], quat);
            let back = apply_quat([0.0, 0.0, 1.0], quat);
            let view = [
                [right[0], up[0], back[0], 0.0],
                [right[1], up[1], back[1], 0.0],
                [right[2], up[2], back[2], 0.0],
                [-dot(right, eye), -dot(up, eye), -dot(back, eye), 1.0],
            ];
            return mat4_mul(proj, view);
        }

        let eye = self.eye_pos();
        let center = [
            self.target[0] + self.fly_offset[0],
            self.target[1] + self.fly_offset[1],
            self.target[2] + self.fly_offset[2],
        ];
        let view = look_at_rh(eye, center, [0.0, 1.0, 0.0]);
        mat4_mul(proj, view)
    }
}

pub struct TableScene {
    pub camera: Camera,
    pub stress_mode: bool,
    pub room_me: i32,
    pub room_back_url: String,
    pub room_zones: Vec<ZoneLayout>,
    pub room_edge: f32,
    pub live_seats: Vec<SeatLayout>,
    pub live_mats: Vec<Option<MatLayout>>,
    pub live_figures: Vec<FigureLayout>,
    pub live_cards: Vec<LiveCard>,
    pub frame_cards: Vec<FrameCard>,
    pub frame_auras: Vec<FrameAura>,
    pub frame_props: Vec<FrameProp>,
    pub frame_dice: Vec<FrameDie>,
    pub frame_figures: Vec<FrameFigure>,
    pub frame_holograms: Vec<FrameHologram>,
    pub frame_papers: Vec<FramePaper>,
    pub frame_scraps: Vec<FrameScrap>,
    pub frame_sprites: Vec<FrameSprite>,
    pub daylight: DaylightState,
    pub table_bounds: (f32, f32, f32), // center_x, width, depth
    pub cloth_mats: Vec<ClothMatDraw>,
    pub mat_print: MatPrintState,
    pub particles: ParticlePool,
    pub options: RenderOptions,
    pub marks: Vec<ResolvedMark>,
    pub sketch: Option<ResolvedMark>,
    pub last_card_count: usize,
    pub last_hand_count: usize,
    pub last_seat_count: usize,
    pub last_mark_count: usize,
    pub has_live_frame: bool,
    env_dirty: bool,
    cards_dirty: bool,
    marks_dirty: bool,
    auras_dirty: bool,
}

impl TableScene {
    pub fn new(stress_mode: bool) -> Self {
        let mut scene = Self {
            camera: Camera::default(),
            stress_mode,
            room_me: 0,
            room_back_url: String::new(),
            room_zones: Vec::new(),
            room_edge: MAT_W * 0.5,
            live_seats: Vec::new(),
            live_mats: Vec::new(),
            live_figures: Vec::new(),
            live_cards: Vec::new(),
            frame_cards: Vec::new(),
            frame_auras: Vec::new(),
            frame_props: Vec::new(),
            frame_dice: Vec::new(),
            frame_figures: Vec::new(),
            frame_holograms: Vec::new(),
            frame_papers: Vec::new(),
            frame_scraps: Vec::new(),
            frame_sprites: Vec::new(),
            daylight: DaylightState::default(),
            table_bounds: (0.0, 10.5, 7.6),
            cloth_mats: Vec::new(),
            mat_print: MatPrintState::default(),
            particles: ParticlePool::new(),
            options: RenderOptions::default(),
            marks: Vec::new(),
            sketch: None,
            last_card_count: 0,
            last_hand_count: 0,
            last_seat_count: 0,
            last_mark_count: 0,
            has_live_frame: false,
            env_dirty: true,
            cards_dirty: true,
            marks_dirty: true,
            auras_dirty: true,
        };
        if stress_mode {
            scene.camera.zoom = -2.2;
            scene.camera.pitch = -0.82;
        }
        scene
    }

    pub fn init_room(&mut self, me: i32, back_url: String, zones: Vec<ZoneLayout>) {
        self.room_me = me;
        self.room_back_url = back_url;
        self.room_zones = zones;
        self.mat_print = MatPrintState::default();
        self.frame_cards.clear();
        self.frame_auras.clear();
        self.frame_props.clear();
        self.frame_dice.clear();
        self.frame_figures.clear();
        self.frame_holograms.clear();
        self.frame_papers.clear();
        self.frame_scraps.clear();
        self.frame_sprites.clear();
        self.particles.clear();
        self.marks.clear();
        self.sketch = None;
        self.has_live_frame = false;
        self.env_dirty = true;
        self.cards_dirty = true;
        self.marks_dirty = true;
        self.auras_dirty = true;
    }

    pub fn clear_room(&mut self) {
        self.room_back_url.clear();
        self.room_zones.clear();
        self.mat_print = MatPrintState::default();
        self.live_seats.clear();
        self.live_mats.clear();
        self.live_figures.clear();
        self.live_cards.clear();
        self.frame_cards.clear();
        self.frame_auras.clear();
        self.frame_props.clear();
        self.frame_dice.clear();
        self.frame_figures.clear();
        self.frame_holograms.clear();
        self.frame_papers.clear();
        self.frame_scraps.clear();
        self.frame_sprites.clear();
        self.particles.clear();
        self.marks.clear();
        self.sketch = None;
        self.has_live_frame = false;
        self.camera.clear_external();
        self.env_dirty = true;
        self.cards_dirty = true;
        self.marks_dirty = true;
        self.auras_dirty = true;
    }

    pub fn clear_effects(&mut self) {
        self.frame_props.clear();
        self.particles.clear();
    }

    pub fn add_burst(&mut self, pos: [f32; 3], yaw: f32, particles: &[ParticleInput]) {
        if !self.options.calm {
            self.particles.add_burst(pos, yaw, particles);
        }
    }

    pub fn set_options(&mut self, opts: RenderOptions) {
        self.options = opts;
        self.auras_dirty = true;
    }

    pub fn set_frame_extras(
        &mut self,
        auras: Vec<FrameAura>,
        props: Vec<FrameProp>,
        dice: Vec<FrameDie>,
        figures: Vec<FrameFigure>,
        holograms: Vec<FrameHologram>,
        papers: Vec<FramePaper>,
        scraps: Vec<FrameScrap>,
        sprites: Vec<FrameSprite>,
    ) {
        self.frame_auras = auras;
        self.frame_props = props;
        self.frame_dice = dice;
        self.frame_figures = figures;
        self.frame_holograms = holograms;
        self.frame_papers = papers;
        self.frame_scraps = scraps;
        self.frame_sprites = sprites;
        self.auras_dirty = true;
    }

    pub fn take_auras_dirty(&mut self) -> bool {
        std::mem::replace(&mut self.auras_dirty, false)
    }

    pub fn split_auras(&self) -> (Vec<AuraInstance>, Vec<AuraInstance>) {
        if !self.options.auras {
            return (Vec::new(), Vec::new());
        }
        let mut world = Vec::new();
        let mut hand = Vec::new();
        for a in &self.frame_auras {
            if a.in_hand {
                hand.push(a.instance);
            } else {
                world.push(a.instance);
            }
        }
        (world, hand)
    }

    pub fn toggle_stress(&mut self) {
        self.stress_mode = !self.stress_mode;
        if self.stress_mode {
            self.camera.clear_external();
            self.camera.zoom = -2.2;
            self.camera.pitch = -0.82;
        } else if !self.has_live_frame {
            self.camera.reset();
        }
        self.env_dirty = true;
        self.cards_dirty = true;
    }

    pub fn set_mat_print(&mut self, state: MatPrintState) {
        self.mat_print = state;
        self.env_dirty = true;
    }

    pub fn set_players(
        &mut self,
        seats: Vec<SeatLayout>,
        mats: Vec<Option<MatLayout>>,
        figures: Vec<FigureLayout>,
        edge: f32,
    ) {
        self.live_seats = seats;
        self.live_mats = mats;
        self.live_figures = figures;
        if edge.is_finite() && edge > 0.0 {
            self.room_edge = edge;
        }
        self.env_dirty = true;
    }

    pub fn set_marks(&mut self, marks: Vec<ResolvedMark>, sketch: Option<ResolvedMark>) {
        self.marks = marks;
        self.sketch = sketch;
        self.last_mark_count = self.marks.len() + usize::from(self.sketch.is_some());
        self.marks_dirty = true;
    }

    pub fn set_live_cards(&mut self, cards: Vec<LiveCard>) {
        self.live_cards = cards;
        self.cards_dirty = true;
    }

    pub fn set_frame_cards(&mut self, cards: Vec<FrameCard>) {
        self.frame_cards = cards;
        self.has_live_frame = true;
        self.cards_dirty = true;
    }

    pub fn mark_cards_dirty(&mut self) {
        self.cards_dirty = true;
    }

    pub fn take_env_dirty(&mut self) -> bool {
        std::mem::replace(&mut self.env_dirty, false)
    }

    pub fn take_cards_dirty(&mut self) -> bool {
        std::mem::replace(&mut self.cards_dirty, false)
    }

    pub fn take_marks_dirty(&mut self) -> bool {
        std::mem::replace(&mut self.marks_dirty, false)
    }

    pub fn build_environment(&mut self) -> (Vec<BoxInstance>, Vec<TexturedMatDraw>) {
        let mut out = Vec::with_capacity(64);
        let mut textured_mats = Vec::new();
        let palette = [
            [0.20, 0.42, 0.78, 1.0],
            [0.74, 0.23, 0.20, 1.0],
            [0.18, 0.56, 0.34, 1.0],
            [0.76, 0.56, 0.16, 1.0],
            [0.48, 0.28, 0.68, 1.0],
            [0.16, 0.56, 0.64, 1.0],
        ];

        if self.stress_mode {
            self.last_seat_count = 6;
            self.table_bounds = (0.0, 19.0, 9.6);
            self.cloth_mats.clear();
            let (table_w, table_d) = (19.0_f32, 9.6_f32);
            push_table_slab(&mut out, 0.0, table_w, table_d);
            let xs = [-5.8, 0.0, 5.8];
            for row in 0..2 {
                let (sz, yaw) = if row == 0 { (2.35, 0.0) } else { (-2.35, PI) };
                for (col, &sx) in xs.iter().enumerate() {
                    let s = row * 3 + col;
                    out.push(BoxInstance {
                        center: [sx, 0.004, sz],
                        yaw,
                        half_extents: [2.55, 0.004, 1.45],
                        kind: 1,
                        color: palette[s],
                    });
                }
            }
            return (out, textured_mats);
        }

        if !self.live_seats.is_empty() {
            self.last_seat_count = self.live_seats.len().max(2);
            let min_x = self.live_seats.iter().map(|s| s.x).fold(f32::INFINITY, f32::min);
            let max_x = self.live_seats.iter().map(|s| s.x).fold(f32::NEG_INFINITY, f32::max);
            let mats_right = max_x + MAT_W * 0.5;
            let shared_extra = self
                .room_zones
                .iter()
                .filter(|z| z.shared)
                .map(|z| z.x + 0.7)
                .fold(0.55_f32, f32::max);
            let left = min_x - MAT_W * 0.5 - 0.55;
            let right = mats_right + shared_extra;
            let depth = 2.0 * MAT_D + MAT_GAP + 0.9;
            self.table_bounds = ((left + right) * 0.5, right - left, depth);
            self.cloth_mats.clear();

            // Default empty-seat mat color matches `client/src/mat.ts` (#4a5063).
            let default_mat_color = [
                0x4a as f32 / 255.0,
                0x50 as f32 / 255.0,
                0x63 as f32 / 255.0,
                1.0,
            ];
            for (i, seat) in self.live_seats.iter().enumerate() {
                let mat = self.live_mats.get(i).and_then(Option::as_ref);
                let mat_color = mat.map_or(default_mat_color, |m| m.color);
                self.cloth_mats.push(ClothMatDraw {
                    seat_index: seat.index,
                    center: [seat.x, 0.0, seat.z],
                    yaw: seat.yaw,
                    color: mat_color,
                    url: mat.and_then(|m| m.picture_url.clone()),
                });
                if let Some(url) = mat.and_then(|m| m.picture_url.clone()) {
                    textured_mats.push(TexturedMatDraw {
                        center: [seat.x, 0.010, seat.z],
                        yaw: seat.yaw,
                        url,
                    });
                }
            }

            return (out, textured_mats);
        }

        // Default 2-player placeholder table.
        self.last_seat_count = 2;
        self.table_bounds = (0.0, 10.5, 7.6);
        self.cloth_mats.clear();
        push_table_slab(&mut out, 0.0, 10.5, 7.6);
        for (s, (sz, yaw)) in [(1.95_f32, 0.0_f32), (-1.95_f32, PI)].into_iter().enumerate() {
            out.push(BoxInstance {
                center: [0.0, 0.004, sz],
                yaw,
                half_extents: [3.15, 0.004, 1.60],
                kind: 1,
                color: palette[s],
            });
        }
        (out, textured_mats)
    }

    /// Builds world and screen-space hand card instance buffers, resolving texture layers via `layer_of`.
    pub fn build_cards(
        &mut self,
        mut layer_of: impl FnMut(&str) -> i32,
    ) -> (Vec<CardInstance>, Vec<CardInstance>) {
        let mut world = Vec::new();
        let mut hand = Vec::new();
        let shared_back_layer = if self.room_back_url.is_empty() {
            -1
        } else {
            layer_of(&self.room_back_url)
        };

        if self.stress_mode {
            let xs = [-5.8, 0.0, 5.8];
            let art_tints = [
                [0.86, 0.34, 0.22, 1.0],
                [0.24, 0.52, 0.88, 1.0],
                [0.24, 0.70, 0.40, 1.0],
                [0.92, 0.72, 0.22, 1.0],
                [0.64, 0.36, 0.84, 1.0],
                [0.78, 0.74, 0.66, 1.0],
            ];
            for row in 0..2 {
                let (sz, yaw) = if row == 0 { (2.35, 0.0) } else { (-2.35, PI) };
                let (cos_y, sin_y) = (yaw.cos(), yaw.sin());
                for (col, &sx) in xs.iter().enumerate() {
                    let s = row * 3 + col;
                    for i in 0..50usize {
                        let (lx, lz, ly, face_up, turn) = if i < 16 {
                            let c = (i % 8) as f32;
                            let r = (i / 8) as f32;
                            let tapped = i % 5 == 0;
                            (
                                -2.1 + c * 0.60,
                                -0.75 + r * 0.92,
                                0.016,
                                true,
                                if tapped { FRAC_PI_2 } else { 0.0 },
                            )
                        } else if i < 36 {
                            let stack_idx = (i - 16) as f32;
                            (2.15, -0.30, 0.016 + stack_idx * 0.008, false, 0.0)
                        } else {
                            let discard_idx = (i - 36) as f32;
                            (
                                2.15,
                                0.72,
                                0.016 + discard_idx * 0.008,
                                true,
                                (i % 3) as f32 * 0.06 - 0.06,
                            )
                        };
                        let mut q = quat_from_axis_angle([0.0, 1.0, 0.0], yaw + turn);
                        if !face_up {
                            q = quat_mul(q, [0.0, 0.0, 1.0, 0.0]);
                        }
                        world.push(CardInstance {
                            pos: [sx + lx * cos_y + lz * sin_y, ly, sz - lx * sin_y + lz * cos_y],
                            scale: 1.0,
                            quat: q,
                            front_layer: -1,
                            back_layer: -1,
                            flags: if face_up { CARD_FLAG_FACE_UP } else { 0 },
                            _pad: 0,
                            aura: art_tints[(s + i) % art_tints.len()],
                        });
                    }
                }
            }
            self.last_card_count = world.len();
            self.last_hand_count = 0;
            return (world, hand);
        }

        if self.has_live_frame {
            for c in &self.frame_cards {
                let front_layer = c
                    .front_url
                    .as_deref()
                    .map_or(-1, |url| layer_of(url));
                let back_layer = c
                    .back_url
                    .as_deref()
                    .map(&mut layer_of)
                    .filter(|&l| l >= 0)
                    .unwrap_or(shared_back_layer);
                let mut flags = 0u32;
                if c.face_up {
                    flags |= CARD_FLAG_FACE_UP;
                }
                if c.in_hand {
                    flags |= CARD_FLAG_IN_HAND;
                }
                if c.selected || c.focused {
                    flags |= CARD_FLAG_SELECTED;
                }
                if c.hovered || c.pointed {
                    flags |= CARD_FLAG_HOVERED;
                }
                let inst = CardInstance {
                    pos: c.pos,
                    scale: c.scale,
                    quat: c.quat,
                    front_layer,
                    back_layer,
                    flags,
                    _pad: 0,
                    aura: c.aura.unwrap_or([0.0, 0.0, 0.0, 0.0]),
                };
                if c.in_hand {
                    hand.push(inst);
                } else {
                    world.push(inst);
                }
            }
            self.last_card_count = world.len() + hand.len();
            self.last_hand_count = hand.len();
            return (world, hand);
        }

        if !self.live_cards.is_empty() {
            for c in &self.live_cards {
                if c.zone == "Hand" {
                    continue;
                }
                let mut q = quat_from_axis_angle([0.0, 1.0, 0.0], c.turn.to_radians());
                if !c.face_up {
                    q = quat_mul(q, [0.0, 0.0, 1.0, 0.0]);
                }
                let y = 0.016 + (c.index.max(0) as f32) * 0.008;
                world.push(CardInstance {
                    pos: [c.x, y, c.z],
                    scale: 1.0,
                    quat: q,
                    front_layer: -1,
                    back_layer: shared_back_layer,
                    flags: if c.face_up { CARD_FLAG_FACE_UP } else { 0 },
                    _pad: 0,
                    aura: [0.0, 0.0, 0.0, 0.0],
                });
            }
            self.last_card_count = world.len();
            self.last_hand_count = 0;
            return (world, hand);
        }

        // Default 2-player placeholder cards.
        let art_tints = [
            [0.86, 0.34, 0.22, 1.0],
            [0.24, 0.52, 0.88, 1.0],
            [0.24, 0.70, 0.40, 1.0],
            [0.92, 0.72, 0.22, 1.0],
            [0.64, 0.36, 0.84, 1.0],
            [0.78, 0.74, 0.66, 1.0],
        ];
        for (s, (sz, yaw)) in [(1.95_f32, 0.0_f32), (-1.95_f32, PI)].into_iter().enumerate() {
            let (cos_y, sin_y) = (yaw.cos(), yaw.sin());
            let place = |lx: f32, lz: f32, ly: f32| {
                [lx * cos_y + lz * sin_y, ly, sz - lx * sin_y + lz * cos_y]
            };
            for c in 0..5usize {
                let lx = -1.6 + c as f32 * 0.78;
                world.push(CardInstance {
                    pos: place(lx, -0.35, 0.016),
                    scale: 1.0,
                    quat: quat_from_axis_angle([0.0, 1.0, 0.0], yaw + if c == 1 { 1.57 } else { 0.0 }),
                    front_layer: -1,
                    back_layer: -1,
                    flags: CARD_FLAG_FACE_UP,
                    _pad: 0,
                    aura: art_tints[(s * 3 + c) % art_tints.len()],
                });
            }
            for d in 0..5usize {
                world.push(CardInstance {
                    pos: place(2.45, -0.35, 0.016 + d as f32 * 0.008),
                    scale: 1.0,
                    quat: quat_mul(
                        quat_from_axis_angle([0.0, 1.0, 0.0], yaw),
                        [0.0, 0.0, 1.0, 0.0],
                    ),
                    front_layer: -1,
                    back_layer: -1,
                    flags: 0,
                    _pad: 0,
                    aura: art_tints[d % art_tints.len()],
                });
            }
            for d in 0..2usize {
                world.push(CardInstance {
                    pos: place(2.45, 0.65, 0.016 + d as f32 * 0.008),
                    scale: 1.0,
                    quat: quat_from_axis_angle([0.0, 1.0, 0.0], yaw + d as f32 * 0.08),
                    front_layer: -1,
                    back_layer: -1,
                    flags: CARD_FLAG_FACE_UP,
                    _pad: 0,
                    aura: art_tints[(s + d + 2) % art_tints.len()],
                });
            }
        }
        self.last_card_count = world.len();
        self.last_hand_count = 0;
        (world, hand)
    }

    pub fn build_marks(&self) -> (Vec<MarkVertex>, Vec<u16>) {
        build_mark_mesh(&self.marks, self.sketch.as_ref())
    }
}

fn push_table_slab(out: &mut Vec<BoxInstance>, cx: f32, table_w: f32, table_d: f32) {
    out.push(BoxInstance {
        center: [cx, -0.18, 0.0],
        yaw: 0.0,
        half_extents: [table_w * 0.5, 0.18, table_d * 0.5],
        kind: 0,
        color: [0.30, 0.19, 0.11, 1.0],
    });
    out.push(BoxInstance {
        center: [cx, -0.22, 0.0],
        yaw: 0.0,
        half_extents: [table_w * 0.5 + 0.35, 0.22, table_d * 0.5 + 0.35],
        kind: 0,
        color: [0.16, 0.10, 0.06, 1.0],
    });
}

/// Builds white-bordered arrows and rings matching `client/src/marks.ts`.
pub fn build_mark_mesh(
    marks: &[ResolvedMark],
    sketch: Option<&ResolvedMark>,
) -> (Vec<MarkVertex>, Vec<u16>) {
    let mut verts = Vec::new();
    let mut indices = Vec::new();
    let iter = marks.iter().chain(sketch);
    for (order, mark) in iter.enumerate() {
        let dx = mark.to[0] - mark.from[0];
        let dz = mark.to[1] - mark.from[1];
        let len = dx.hypot(dz);
        let y_base = 0.13 + order as f32 * 0.001;
        let is_ring = len < 0.3;
        for (color, extra, dy) in [
            ([1.0, 1.0, 1.0, 0.94], 0.022_f32, 0.0_f32),
            ([mark.color[0], mark.color[1], mark.color[2], 0.94], 0.0_f32, 0.002_f32),
        ] {
            let y = y_base + dy;
            if is_ring {
                const SEGS: usize = 32;
                let r_in = 0.40 - extra;
                let r_out = 0.47 + extra;
                let base = verts.len() as u16;
                for i in 0..=SEGS {
                    let a = (i as f32 / SEGS as f32) * std::f32::consts::TAU;
                    let (ca, sa) = (a.cos(), a.sin());
                    verts.push(MarkVertex {
                        pos: [mark.to[0] + ca * r_in, y, mark.to[1] + sa * r_in],
                        color,
                    });
                    verts.push(MarkVertex {
                        pos: [mark.to[0] + ca * r_out, y, mark.to[1] + sa * r_out],
                        color,
                    });
                }
                for i in 0..SEGS as u16 {
                    let i0 = base + i * 2;
                    indices.extend_from_slice(&[i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2]);
                }
            } else {
                let ux = dx / len;
                let uz = dz / len;
                let px = -uz;
                let pz = ux;
                let w = 0.045 + extra;
                let h = 0.17 + extra * 1.8;
                let neck = (len - 0.28 - extra).max(0.05);
                let pt = |fwd: f32, side: f32| MarkVertex {
                    pos: [mark.from[0] + ux * fwd + px * side, y, mark.from[1] + uz * fwd + pz * side],
                    color,
                };
                let base = verts.len() as u16;
                verts.extend_from_slice(&[
                    pt(-extra, -w * 0.6),
                    pt(-extra, w * 0.6),
                    pt(neck, -w),
                    pt(neck, w),
                    pt(neck, -h),
                    pt(neck, h),
                    pt(len + extra * 2.0, 0.0),
                ]);
                indices.extend_from_slice(&[
                    base, base + 1, base + 2,
                    base + 1, base + 3, base + 2,
                    base + 4, base + 5, base + 6,
                ]);
            }
        }
    }
    (verts, indices)
}

pub fn parse_hex_color(hex: &str) -> Option<[f32; 4]> {
    let raw = hex.strip_prefix('#')?;
    if raw.len() != 6 || !raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let r = u8::from_str_radix(&raw[0..2], 16).ok()? as f32 / 255.0;
    let g = u8::from_str_radix(&raw[2..4], 16).ok()? as f32 / 255.0;
    let b = u8::from_str_radix(&raw[4..6], 16).ok()? as f32 / 255.0;
    Some([r, g, b, 1.0])
}

fn apply_quat(v: [f32; 3], q: [f32; 4]) -> [f32; 3] {
    let (vx, vy, vz) = (v[0], v[1], v[2]);
    let (qx, qy, qz, qw) = (q[0], q[1], q[2], q[3]);
    let ix = qw * vx + qy * vz - qz * vy;
    let iy = qw * vy + qz * vx - qx * vz;
    let iz = qw * vz + qx * vy - qy * vx;
    let iw = -qx * vx - qy * vy - qz * vz;
    [
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
    ]
}

fn quat_from_axis_angle(axis: [f32; 3], angle: f32) -> [f32; 4] {
    let n = normalize(axis);
    let half = angle * 0.5;
    let s = half.sin();
    [n[0] * s, n[1] * s, n[2] * s, half.cos()]
}

fn quat_mul(a: [f32; 4], b: [f32; 4]) -> [f32; 4] {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let len = dot(v, v).sqrt();
    if len > 1e-6 {
        [v[0] / len, v[1] / len, v[2] / len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

fn look_at_rh(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> [[f32; 4]; 4] {
    let f = normalize(sub(target, eye));
    let s = normalize(cross(f, up));
    let u = cross(s, f);
    [
        [s[0], u[0], -f[0], 0.0],
        [s[1], u[1], -f[1], 0.0],
        [s[2], u[2], -f[2], 0.0],
        [-dot(s, eye), -dot(u, eye), dot(f, eye), 1.0],
    ]
}

fn perspective_rh_zo(fov_y: f32, aspect: f32, near: f32, far: f32) -> [[f32; 4]; 4] {
    let f = 1.0 / (fov_y * 0.5).tan();
    let nf = 1.0 / (near - far);
    [
        [f / aspect, 0.0, 0.0, 0.0],
        [0.0, f, 0.0, 0.0],
        [0.0, 0.0, far * nf, -1.0],
        [0.0, 0.0, far * near * nf, 0.0],
    ]
}

pub fn srgb_to_linear_channel(c: f32) -> f32 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

pub fn linear_to_srgb_channel(c: f32) -> f32 {
    let v = c.clamp(0.0, 1.0);
    if v <= 0.0031308 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

pub fn srgb_to_linear_rgb(srgb: [f32; 3]) -> [f32; 3] {
    [
        srgb_to_linear_channel(srgb[0]),
        srgb_to_linear_channel(srgb[1]),
        srgb_to_linear_channel(srgb[2]),
    ]
}

fn hue_to_rgb(p: f32, q: f32, mut t: f32) -> f32 {
    if t < 0.0 {
        t += 1.0;
    }
    if t > 1.0 {
        t -= 1.0;
    }
    if t < 1.0 / 6.0 {
        p + (q - p) * 6.0 * t
    } else if t < 0.5 {
        q
    } else if t < 2.0 / 3.0 {
        p + (q - p) * (2.0 / 3.0 - t) * 6.0
    } else {
        p
    }
}

/// Exact match to Three.js `new Color(hex).offsetHSL(0, 0, dl).getRGB(..., SRGBColorSpace)`.
pub fn offset_hsl_srgb(srgb: [f32; 3], dl: f32) -> [f32; 3] {
    let [r, g, b] = srgb_to_linear_rgb(srgb);
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let mut h = 0.0_f32;
    let mut s = 0.0_f32;
    let l = (min + max) * 0.5;
    if min != max {
        let d = max - min;
        s = if l <= 0.5 {
            d / (max + min)
        } else {
            d / (2.0 - max - min)
        };
        if max == r {
            h = (g - b) / d + if g < b { 6.0 } else { 0.0 };
        } else if max == g {
            h = (b - r) / d + 2.0;
        } else {
            h = (r - g) / d + 4.0;
        }
        h /= 6.0;
    }
    let l_out = (l + dl).clamp(0.0, 1.0);
    let lin_out = if s == 0.0 {
        [l_out, l_out, l_out]
    } else {
        let q = if l_out <= 0.5 {
            l_out * (1.0 + s)
        } else {
            l_out + s - l_out * s
        };
        let p = 2.0 * l_out - q;
        [
            hue_to_rgb(p, q, h + 1.0 / 3.0),
            hue_to_rgb(p, q, h),
            hue_to_rgb(p, q, h - 1.0 / 3.0),
        ]
    };
    [
        linear_to_srgb_channel(lin_out[0]),
        linear_to_srgb_channel(lin_out[1]),
        linear_to_srgb_channel(lin_out[2]),
    ]
}

fn mat4_mul(a: [[f32; 4]; 4], b: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut out = [[0.0; 4]; 4];
    for col in 0..4 {
        for row in 0..4 {
            out[col][row] = (0..4).map(|k| a[k][row] * b[col][k]).sum();
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placeholder_and_stress_scene_counts() {
        let mut two_player = TableScene::new(false);
        let (env, mats) = two_player.build_environment();
        let (world, hand) = two_player.build_cards(|_| -1);
        assert_eq!(two_player.last_seat_count, 2);
        assert_eq!(env.len(), 2 + 2);
        assert!(mats.is_empty());
        assert_eq!(world.len(), 24);
        assert_eq!(hand.len(), 0);

        let mut stress = TableScene::new(true);
        let (s_env, _) = stress.build_environment();
        let (s_world, s_hand) = stress.build_cards(|_| -1);
        assert_eq!(stress.last_seat_count, 6);
        assert_eq!(s_env.len(), 2 + 6);
        assert_eq!(s_world.len(), 300);
        assert_eq!(s_hand.len(), 0);
    }

    #[test]
    fn camera_operations_and_external_sync_produce_finite_matrices() {
        let mut cam = Camera::default();
        cam.look(40.0, -20.0);
        cam.zoom(120.0);
        cam.visit(1.5, -2.0, 1.0);
        cam.set_fly_key("KeyW", true);
        cam.step(0.016);
        assert!(cam.view_proj(16.0 / 9.0).iter().flatten().all(|v| v.is_finite()));

        cam.sync_external([0.0, 2.0, 5.2], [-0.22, 0.0, 0.0, 0.975], 56.0, 0.3, 130.0);
        assert_eq!(cam.eye_pos(), [0.0, 2.0, 5.2]);
        assert!(cam.view_proj(16.0 / 9.0).iter().flatten().all(|v| v.is_finite()));
        cam.reset();
        assert_eq!(cam.target, [0.0, 0.0, 0.2]);
    }

    #[test]
    fn builds_mark_arrows_and_rings() {
        let arrow = ResolvedMark {
            from: [0.0, 0.0],
            to: [1.5, 0.5],
            color: [0.2, 0.5, 1.0, 1.0],
        };
        let ring = ResolvedMark {
            from: [0.0, 0.0],
            to: [0.1, 0.1],
            color: [1.0, 0.8, 0.2, 1.0],
        };
        let (verts, indices) = build_mark_mesh(&[arrow], Some(&ring));
        assert!(!verts.is_empty());
        assert!(!indices.is_empty());
        assert_eq!(indices.len() % 3, 0);
    }

    #[test]
    fn parses_hex_colors() {
        assert!(parse_hex_color("#ff0080").is_some());
        assert!(parse_hex_color("ff0080").is_none());
        assert!(parse_hex_color("#12345z").is_none());
    }

    #[test]
    fn offset_hsl_srgb_matches_threejs() {
        let cases: &[(&str, f32, [f32; 3])] = &[
            ("#4a5063", -0.1, [0.0, 0.0, 0.0]),
            ("#4a5063", 0.12, [0.4282, 0.4612, 0.5655]),
            ("#e88ba8", -0.1, [0.8470, 0.4597, 0.5857]),
            ("#e88ba8", 0.12, [0.9341, 0.7004, 0.7660]),
            ("#c85046", -0.1, [0.6627, 0.2603, 0.2268]),
            ("#c85046", 0.12, [0.9036, 0.3661, 0.3214]),
            ("#4d82d9", -0.1, [0.2598, 0.4431, 0.7440]),
            ("#4d82d9", 0.12, [0.3557, 0.5806, 0.9566]),
        ];
        for &(hex, dl, want) in cases {
            let c = parse_hex_color(hex).unwrap();
            let got = offset_hsl_srgb([c[0], c[1], c[2]], dl);
            for i in 0..3 {
                assert!(
                    (got[i] - want[i]).abs() < 0.002,
                    "{hex} dl={dl} ch={i}: got={} want={}",
                    got[i],
                    want[i]
                );
            }
        }
    }

    #[test]
    fn live_environment_omits_grey_zone_boxes() {
        let mut scene = TableScene::new(false);
        scene.init_room(
            0,
            String::new(),
            vec![
                ZoneLayout { shared: false, x: 2.65, z: -0.24 },
                ZoneLayout { shared: true, x: 0.4, z: 0.0 },
            ],
        );
        scene.set_players(
            vec![
                SeatLayout { index: 0, x: 0.0, z: 1.88, yaw: 0.0 },
                SeatLayout { index: 1, x: 0.0, z: -1.88, yaw: PI },
            ],
            vec![None, None],
            vec![],
            3.05,
        );
        let (boxes, _) = scene.build_environment();
        assert!(boxes.is_empty(), "live seats must not emit BoxInstance zone slabs");
        assert_eq!(scene.cloth_mats.len(), 2);
        assert_eq!(scene.cloth_mats[0].seat_index, 0);
        assert_eq!(scene.cloth_mats[1].seat_index, 1);
    }
}
