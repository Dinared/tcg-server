use bytemuck::{Pod, Zeroable};

pub const CARD_W: f32 = 0.63;
pub const CARD_H: f32 = 0.88;
pub const CARD_THICKNESS: f32 = 0.012;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct BoxInstance {
    pub center: [f32; 3],
    pub yaw: f32,
    pub half_extents: [f32; 3],
    pub kind: u32,
    pub color: [f32; 4],
}

#[derive(Clone, Debug)]
pub struct SeatLayout {
    pub x: f32,
    pub z: f32,
    pub yaw: f32,
}

#[derive(Clone, Debug)]
pub struct LiveCard {
    pub holder: i32,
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
        }
    }
}

impl Camera {
    pub fn look(&mut self, dx: f32, dy: f32) {
        self.yaw -= dx * 0.005;
        self.pitch = (self.pitch - dy * 0.004).clamp(-1.45, 0.25);
    }

    pub fn zoom(&mut self, amount: f32) {
        self.zoom = (self.zoom - amount * 0.004).clamp(-4.0, 6.0);
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn visit(&mut self, x: f32, z: f32, yaw: f32) {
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
        if self.fly_keys == 0 {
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

    pub fn eye_pos(&self) -> [f32; 3] {
        let dist = (7.2 - self.zoom * 0.65).clamp(1.8, 16.0);
        let pitch_cos = (-self.pitch).cos().max(0.15);
        let pitch_sin = (-self.pitch).sin().max(0.15);
        [
            self.target[0] + self.fly_offset[0] + self.yaw.sin() * dist * pitch_cos,
            self.target[1] + self.fly_offset[1] + dist * pitch_sin,
            self.target[2] + self.fly_offset[2] + self.yaw.cos() * dist * pitch_cos,
        ]
    }

    pub fn view_proj(&self, aspect: f32) -> [[f32; 4]; 4] {
        let eye = self.eye_pos();
        let center = [
            self.target[0] + self.fly_offset[0],
            self.target[1] + self.fly_offset[1],
            self.target[2] + self.fly_offset[2],
        ];
        let view = look_at_rh(eye, center, [0.0, 1.0, 0.0]);
        let proj = perspective_rh_zo(45.0_f32.to_radians(), aspect.max(0.1), 0.1, 80.0);
        mat4_mul(proj, view)
    }
}

pub struct TableScene {
    pub camera: Camera,
    pub stress_mode: bool,
    pub live_seats: Vec<SeatLayout>,
    pub live_mats: Vec<Option<[f32; 4]>>,
    pub live_cards: Vec<LiveCard>,
    pub last_card_count: usize,
    pub last_seat_count: usize,
    dirty: bool,
}

impl TableScene {
    pub fn new(stress_mode: bool) -> Self {
        let mut scene = Self {
            camera: Camera::default(),
            stress_mode,
            live_seats: Vec::new(),
            live_mats: Vec::new(),
            live_cards: Vec::new(),
            last_card_count: 0,
            last_seat_count: 0,
            dirty: true,
        };
        if stress_mode {
            scene.camera.zoom = -2.2;
            scene.camera.pitch = -0.82;
        }
        scene
    }

    pub fn toggle_stress(&mut self) {
        self.stress_mode = !self.stress_mode;
        if self.stress_mode {
            self.camera.zoom = -2.2;
            self.camera.pitch = -0.82;
        } else {
            self.camera.reset();
        }
        self.dirty = true;
    }

    pub fn set_players(&mut self, seats: Vec<SeatLayout>, mats: Vec<Option<[f32; 4]>>) {
        self.live_seats = seats;
        self.live_mats = mats;
        self.dirty = true;
    }

    pub fn set_cards(&mut self, cards: Vec<LiveCard>) {
        self.live_cards = cards;
        self.dirty = true;
    }

    pub fn take_dirty(&mut self) -> bool {
        std::mem::replace(&mut self.dirty, false)
    }

    pub fn build_instances(&mut self) -> Vec<BoxInstance> {
        let mut out = Vec::with_capacity(if self.stress_mode { 320 } else { 64 });
        let (table_w, table_d) = if self.stress_mode {
            (19.0, 9.6)
        } else if self.live_seats.len() > 2 {
            (19.0, 9.6)
        } else {
            (10.5, 7.6)
        };

        // Tabletop slab and darker wood rim.
        out.push(BoxInstance {
            center: [0.0, -0.18, 0.0],
            yaw: 0.0,
            half_extents: [table_w * 0.5, 0.18, table_d * 0.5],
            kind: 0,
            color: [0.30, 0.19, 0.11, 1.0],
        });
        out.push(BoxInstance {
            center: [0.0, -0.22, 0.0],
            yaw: 0.0,
            half_extents: [table_w * 0.5 + 0.35, 0.22, table_d * 0.5 + 0.35],
            kind: 0,
            color: [0.16, 0.10, 0.06, 1.0],
        });

        let palette = [
            [0.20, 0.42, 0.78, 1.0],
            [0.74, 0.23, 0.20, 1.0],
            [0.18, 0.56, 0.34, 1.0],
            [0.76, 0.56, 0.16, 1.0],
            [0.48, 0.28, 0.68, 1.0],
            [0.16, 0.56, 0.64, 1.0],
        ];
        let art_tints = [
            [0.86, 0.34, 0.22, 1.0],
            [0.24, 0.52, 0.88, 1.0],
            [0.24, 0.70, 0.40, 1.0],
            [0.92, 0.72, 0.22, 1.0],
            [0.64, 0.36, 0.84, 1.0],
            [0.78, 0.74, 0.66, 1.0],
        ];

        let mut card_count = 0usize;
        let seat_count;

        if self.stress_mode {
            seat_count = 6;
            let xs = [-5.8, 0.0, 5.8];
            for row in 0..2 {
                let (sz, yaw) = if row == 0 {
                    (2.35, 0.0_f32)
                } else {
                    (-2.35, std::f32::consts::PI)
                };
                for (col, &sx) in xs.iter().enumerate() {
                    let s = row * 3 + col;
                    out.push(BoxInstance {
                        center: [sx, 0.008, sz],
                        yaw,
                        half_extents: [2.55, 0.008, 1.45],
                        kind: 1,
                        color: palette[s],
                    });
                    // 50 cards per seat => 300 visible cards total.
                    let (cos_y, sin_y) = (yaw.cos(), yaw.sin());
                    let place = |lx: f32, lz: f32, ly: f32| {
                        [sx + lx * cos_y + lz * sin_y, ly, sz - lx * sin_y + lz * cos_y]
                    };
                    for i in 0..50usize {
                        let (lx, lz, ly, face_up, turn) = if i < 16 {
                            let c = (i % 8) as f32;
                            let r = (i / 8) as f32;
                            let tapped = i % 5 == 0;
                            (
                                -2.1 + c * 0.60,
                                -0.75 + r * 0.92,
                                0.022,
                                true,
                                if tapped { std::f32::consts::FRAC_PI_2 } else { 0.0 },
                            )
                        } else if i < 36 {
                            let stack_idx = (i - 16) as f32;
                            (2.15, -0.30, 0.022 + stack_idx * 0.013, false, 0.0)
                        } else {
                            let discard_idx = (i - 36) as f32;
                            (2.15, 0.72, 0.022 + discard_idx * 0.013, true, (i % 3) as f32 * 0.06 - 0.06)
                        };
                        out.push(BoxInstance {
                            center: place(lx, lz, ly),
                            yaw: yaw + turn,
                            half_extents: [CARD_W * 0.5, CARD_THICKNESS * 0.5, CARD_H * 0.5],
                            kind: if face_up { 2 } else { 3 },
                            color: art_tints[(s + i) % art_tints.len()],
                        });
                        card_count += 1;
                    }
                }
            }
        } else if !self.live_cards.is_empty() || !self.live_seats.is_empty() {
            seat_count = self.live_seats.len().max(2);
            for (i, seat) in self.live_seats.iter().enumerate() {
                let mat_color = self
                    .live_mats
                    .get(i)
                    .and_then(|c| *c)
                    .unwrap_or(palette[i % palette.len()]);
                out.push(BoxInstance {
                    center: [seat.x, 0.008, seat.z],
                    yaw: seat.yaw,
                    half_extents: [2.95, 0.008, 1.75],
                    kind: 1,
                    color: mat_color,
                });
            }
            for (i, card) in self.live_cards.iter().enumerate() {
                if card.zone == "Hand" {
                    continue;
                }
                let y = if card.zone == "Table" {
                    0.024 + (card.index.max(0) as f32) * 0.003
                } else {
                    0.024 + (card.index.max(0) as f32) * 0.012
                };
                out.push(BoxInstance {
                    center: [card.x, y, card.z],
                    yaw: card.turn.to_radians(),
                    half_extents: [CARD_W * 0.5, CARD_THICKNESS * 0.5, CARD_H * 0.5],
                    kind: if card.face_up { 2 } else { 3 },
                    color: art_tints[(card.holder.unsigned_abs() as usize + i) % art_tints.len()],
                });
                card_count += 1;
            }
        } else {
            seat_count = 2;
            for (s, (sz, yaw)) in [(1.95_f32, 0.0_f32), (-1.95_f32, std::f32::consts::PI)]
                .into_iter()
                .enumerate()
            {
                out.push(BoxInstance {
                    center: [0.0, 0.008, sz],
                    yaw,
                    half_extents: [3.15, 0.008, 1.60],
                    kind: 1,
                    color: palette[s],
                });
                let (cos_y, sin_y) = (yaw.cos(), yaw.sin());
                let place = |lx: f32, lz: f32, ly: f32| {
                    [lx * cos_y + lz * sin_y, ly, sz - lx * sin_y + lz * cos_y]
                };
                for c in 0..5usize {
                    let lx = -1.6 + c as f32 * 0.78;
                    out.push(BoxInstance {
                        center: place(lx, -0.35, 0.022),
                        yaw: yaw + if c == 1 { 1.57 } else { 0.0 },
                        half_extents: [CARD_W * 0.5, CARD_THICKNESS * 0.5, CARD_H * 0.5],
                        kind: 2,
                        color: art_tints[(s * 3 + c) % art_tints.len()],
                    });
                    card_count += 1;
                }
                for d in 0..5usize {
                    out.push(BoxInstance {
                        center: place(2.45, -0.35, 0.022 + d as f32 * 0.014),
                        yaw,
                        half_extents: [CARD_W * 0.5, CARD_THICKNESS * 0.5, CARD_H * 0.5],
                        kind: 3,
                        color: art_tints[d % art_tints.len()],
                    });
                    card_count += 1;
                }
                for d in 0..2usize {
                    out.push(BoxInstance {
                        center: place(2.45, 0.65, 0.022 + d as f32 * 0.014),
                        yaw: yaw + d as f32 * 0.08,
                        half_extents: [CARD_W * 0.5, CARD_THICKNESS * 0.5, CARD_H * 0.5],
                        kind: 2,
                        color: art_tints[(s + d + 2) % art_tints.len()],
                    });
                    card_count += 1;
                }
            }
        }

        self.last_card_count = card_count;
        self.last_seat_count = seat_count;
        out
    }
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
        let instances = two_player.build_instances();
        assert_eq!(two_player.last_seat_count, 2);
        assert_eq!(two_player.last_card_count, 24);
        assert_eq!(instances.len(), 2 + 2 + 24);

        let mut stress = TableScene::new(true);
        let stress_instances = stress.build_instances();
        assert_eq!(stress.last_seat_count, 6);
        assert_eq!(stress.last_card_count, 300);
        assert_eq!(stress_instances.len(), 2 + 6 + 300);
    }

    #[test]
    fn camera_operations_produce_finite_matrix() {
        let mut cam = Camera::default();
        cam.look(40.0, -20.0);
        cam.zoom(120.0);
        cam.visit(1.5, -2.0, 1.0);
        cam.set_fly_key("KeyW", true);
        cam.step(0.016);
        let vp = cam.view_proj(16.0 / 9.0);
        assert!(vp.iter().flatten().all(|v| v.is_finite()));
        cam.reset();
        assert_eq!(cam.target, [0.0, 0.0, 0.2]);
    }

    #[test]
    fn parses_hex_colors() {
        assert!(parse_hex_color("#ff0080").is_some());
        assert!(parse_hex_color("ff0080").is_none());
        assert!(parse_hex_color("#12345z").is_none());
    }
}
