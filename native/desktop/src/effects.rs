use std::collections::HashMap;
use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};

use crate::scene::{CARD_H, CARD_W, parse_hex_color};

pub const MAX_PARTICLES: usize = 2048;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct AuraInstance {
    pub pos: [f32; 3],
    pub scale: f32,
    pub quat: [f32; 4],
    pub color: [f32; 4],
    pub bright: [f32; 4],
    pub params: [f32; 4], // [time, stir, power, crowd]
    pub style: u32,
    pub _pad: [u32; 3],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct PropVertex {
    pub pos: [f32; 3],
    pub alpha: f32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct PropUniform {
    pub pos_scale: [f32; 4],
    pub quat: [f32; 4],
    pub color_alpha: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct ParticleInstance {
    pub origin: [f32; 4], // xyz, wait
    pub motion: [f32; 4], // vx, vy, vz, life
    pub form: [f32; 4],   // size0, size1, shape, seed
    pub drift: [f32; 4],  // drag, lift, sway, solid
    pub young: [f32; 4],  // rgb, rate
    pub old: [f32; 4],    // rgb, pad
}

#[derive(Clone, Debug)]
pub struct ParticleInput {
    pub at: [f32; 3],
    pub wait: f32,
    pub speed: [f32; 3],
    pub life: f32,
    pub size: [f32; 2],
    pub shape: u32,
    pub seed: f32,
    pub drag: f32,
    pub lift: f32,
    pub sway: f32,
    pub solid: f32,
    pub young: String,
    pub old: String,
    pub rate: f32,
}

pub struct ParticlePool {
    pub items: Vec<ParticleInstance>,
    pub time: f32,
    pub until: f32,
    next: usize,
    pub dirty: bool,
}

impl ParticlePool {
    pub fn new() -> Self {
        Self {
            items: vec![
                ParticleInstance {
                    origin: [0.0, 0.0, 0.0, 1e9],
                    motion: [0.0, 0.0, 0.0, 0.0],
                    form: [0.0, 0.0, 0.0, 0.0],
                    drift: [1.0, 0.0, 0.0, 0.0],
                    young: [1.0, 1.0, 1.0, 1.0],
                    old: [1.0, 1.0, 1.0, 0.0],
                };
                MAX_PARTICLES
            ],
            time: 0.0,
            until: 0.0,
            next: 0,
            dirty: false,
        }
    }

    pub fn add_burst(&mut self, pos: [f32; 3], yaw: f32, particles: &[ParticleInput]) {
        if particles.is_empty() {
            return;
        }
        let (cy, sy) = (yaw.cos(), yaw.sin());
        let start = particles.len().saturating_sub(MAX_PARTICLES);
        for q in &particles[start..] {
            let i = self.next;
            self.next = (i + 1) % MAX_PARTICLES;
            let [x, y, z] = q.at;
            let [u, v, w] = q.speed;
            let rate = if q.rate.is_finite() && q.rate > 0.0 {
                q.rate
            } else {
                1.0
            };
            let young = parse_hex_color(&q.young).unwrap_or([1.0, 0.9, 0.6, 1.0]);
            let old = parse_hex_color(&q.old).unwrap_or([0.9, 0.3, 0.1, 1.0]);
            let spawn = self.time + q.wait / rate;
            let life = q.life.max(0.01);
            self.items[i] = ParticleInstance {
                origin: [pos[0] + x * cy + z * sy, pos[1] + y, pos[2] - x * sy + z * cy, spawn],
                motion: [u * cy + w * sy, v, w * cy - u * sy, life],
                form: [q.size[0], q.size[1], q.shape as f32, q.seed],
                drift: [q.drag.max(0.01), q.lift, q.sway, q.solid],
                young: [young[0], young[1], young[2], rate],
                old: [old[0], old[1], old[2], 0.0],
            };
            self.until = self.until.max(spawn + life / rate);
        }
        self.dirty = true;
    }

    pub fn step(&mut self, dt: f32) -> bool {
        if self.until <= 0.0 {
            return false;
        }
        if self.time + dt < self.until {
            self.time += dt;
            return true;
        }
        self.clear();
        false
    }

    pub fn clear(&mut self) {
        if self.until == 0.0 && self.time == 0.0 {
            return;
        }
        for p in &mut self.items {
            p.origin[3] = 1e9;
            p.motion[3] = 0.0;
        }
        self.time = 0.0;
        self.until = 0.0;
        self.next = 0;
        self.dirty = true;
    }

    pub fn active_count(&self) -> usize {
        if self.until <= 0.0 {
            return 0;
        }
        self.items
            .iter()
            .filter(|p| {
                let rate = p.young[3].max(0.01);
                let life = p.motion[3];
                if life <= 0.0 {
                    return false;
                }
                let t = (self.time - p.origin[3]) * rate;
                t >= 0.0 && t < life
            })
            .count()
    }
}

pub struct PropMeshCpu {
    pub vertices: Vec<PropVertex>,
    pub indices: Vec<u16>,
}

pub struct PropGpuMesh {
    pub vertex_buffer: wgpu::Buffer,
    pub index_buffer: wgpu::Buffer,
    pub index_count: u32,
}

pub struct PropEntry {
    pub main: PropGpuMesh,
    pub rim: Option<PropGpuMesh>,
}

pub const PROP_LOOKS: &[&str] = &[
    "dart", "trail", "ring", "starburst", "arc", "blade", "spiral", "cloud", "bubble", "leaf",
    "net", "shield", "glow", "cardback", "sweep", "hammer", "star", "wave", "crescent", "prism",
];

pub struct PropLibrary {
    entries: HashMap<String, PropEntry>,
}

impl PropLibrary {
    pub fn new(device: &wgpu::Device) -> Self {
        let mut entries = HashMap::new();
        for &look in PROP_LOOKS {
            let (main_cpu, rim_cpu) = build_prop_shape(look);
            entries.insert(
                look.to_owned(),
                PropEntry {
                    main: upload_prop_mesh(device, look, &main_cpu),
                    rim: rim_cpu.as_ref().map(|r| upload_prop_mesh(device, &format!("{look}-rim"), r)),
                },
            );
        }
        Self { entries }
    }

    pub fn get(&self, look: &str) -> &PropEntry {
        self.entries.get(look).unwrap_or_else(|| &self.entries["ring"])
    }
}

fn upload_prop_mesh(device: &wgpu::Device, label: &str, cpu: &PropMeshCpu) -> PropGpuMesh {
    use wgpu::util::DeviceExt;
    let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(&format!("prop {label} vertices")),
        contents: bytemuck::cast_slice(&cpu.vertices),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(&format!("prop {label} indices")),
        contents: bytemuck::cast_slice(&cpu.indices),
        usage: wgpu::BufferUsages::INDEX,
    });
    PropGpuMesh {
        vertex_buffer,
        index_buffer,
        index_count: cpu.indices.len() as u32,
    }
}

fn sheet(
    rows: usize,
    across: usize,
    at: impl Fn(usize, usize) -> (f32, f32, f32),
) -> PropMeshCpu {
    let mut vertices = Vec::with_capacity(rows * across);
    let mut indices = Vec::with_capacity((rows - 1) * (across - 1) * 6);
    for i in 0..rows {
        for j in 0..across {
            let (x, z, a) = at(i, j);
            vertices.push(PropVertex {
                pos: [x, 0.0, z],
                alpha: a.clamp(0.0, 1.0),
            });
            if i > 0 && j > 0 {
                let n = (i * across + j) as u16;
                let up = n - across as u16;
                indices.extend_from_slice(&[up - 1, n - 1, n, up - 1, n, up]);
            }
        }
    }
    PropMeshCpu { vertices, indices }
}

fn round_sheet(alpha: impl Fn(f32) -> f32, radius: impl Fn(f32) -> f32) -> PropMeshCpu {
    sheet(10, 37, |i, j| {
        let r = i as f32 / 9.0;
        let a = j as f32 / 36.0 * 2.0 * PI;
        let k = r * radius(a);
        (a.cos() * k, a.sin() * k, alpha(r))
    })
}

fn ribbon_sheet(wide: impl Fn(f32) -> f32, alpha: impl Fn(f32) -> f32) -> PropMeshCpu {
    sheet(21, 5, |i, j| {
        let k = i as f32 / 20.0;
        let v = j as f32 / 2.0 - 1.0;
        (k - 0.5, v * wide(k), alpha(k) * (1.0 - v * v * 0.85))
    })
}

fn flat_polys(polys: &[Vec<(f32, f32)>]) -> PropMeshCpu {
    let mut vertices = Vec::new();
    let mut indices = Vec::new();
    for pts in polys {
        let cx = pts.iter().map(|p| p.0).sum::<f32>() / pts.len() as f32;
        let cz = pts.iter().map(|p| p.1).sum::<f32>() / pts.len() as f32;
        for i in 0..pts.len() {
            let (x0, z0) = pts[i];
            let (x1, z1) = pts[(i + 1) % pts.len()];
            let base = vertices.len() as u16;
            vertices.push(PropVertex { pos: [cx, 0.0, cz], alpha: 1.0 });
            vertices.push(PropVertex { pos: [x0, 0.0, z0], alpha: 1.0 });
            vertices.push(PropVertex { pos: [x1, 0.0, z1], alpha: 1.0 });
            indices.extend_from_slice(&[base, base + 1, base + 2]);
        }
    }
    PropMeshCpu { vertices, indices }
}

fn flat_rect(w: f32, d: f32) -> PropMeshCpu {
    let (hw, hd) = (w * 0.5, d * 0.5);
    PropMeshCpu {
        vertices: vec![
            PropVertex { pos: [-hw, 0.0, -hd], alpha: 1.0 },
            PropVertex { pos: [-hw, 0.0, hd], alpha: 1.0 },
            PropVertex { pos: [hw, 0.0, hd], alpha: 1.0 },
            PropVertex { pos: [hw, 0.0, -hd], alpha: 1.0 },
        ],
        indices: vec![0, 1, 2, 0, 2, 3],
    }
}

fn wave_shape(s: f32) -> PropMeshCpu {
    let body = vec![
        (-0.18 * s, -0.5 * s), (-0.24 * s, -0.25 * s), (-0.22 * s, 0.0),
        (-0.24 * s, 0.25 * s), (-0.18 * s, 0.5 * s), (0.05 * s, 0.45 * s),
        (0.18 * s, 0.28 * s), (0.22 * s, 0.0), (0.18 * s, -0.28 * s), (0.05 * s, -0.45 * s),
    ];
    let lip = vec![
        (0.12 * s, -0.22 * s), (0.36 * s, -0.12 * s), (0.42 * s, 0.0),
        (0.3 * s, 0.14 * s), (0.14 * s, 0.22 * s),
    ];
    flat_polys(&[body, lip])
}

fn hammer_shape(s: f32) -> PropMeshCpu {
    let head = vec![
        (-0.42 * s, -0.22 * s), (0.42 * s, -0.22 * s), (0.5 * s, -0.12 * s),
        (0.5 * s, 0.12 * s), (0.42 * s, 0.22 * s), (-0.42 * s, 0.22 * s),
        (-0.5 * s, 0.12 * s), (-0.5 * s, -0.12 * s),
    ];
    let handle = vec![
        (-0.1 * s, 0.22 * s), (0.1 * s, 0.22 * s), (0.09 * s, 0.55 * s), (-0.09 * s, 0.55 * s),
    ];
    flat_polys(&[head, handle])
}

fn crescent_shape(s: f32) -> PropMeshCpu {
    let mut pts = Vec::new();
    for i in 0..=16 {
        let a = (57.9 + (302.1 - 57.9) * i as f32 / 16.0).to_radians();
        pts.push((a.cos() * s, a.sin() * s));
    }
    for i in 0..=12 {
        let a = (280.2 - (280.2 - 79.8) * i as f32 / 12.0).to_radians();
        pts.push(((0.38 + a.cos() * 0.86) * s, a.sin() * 0.86 * s));
    }
    flat_polys(&[pts])
}

fn prism_shape(s: f32) -> PropMeshCpu {
    let pts = vec![
        (0.0, -0.55 * s), (0.28 * s, -0.3 * s), (0.36 * s, 0.0), (0.28 * s, 0.3 * s),
        (0.0, 0.55 * s), (-0.28 * s, 0.3 * s), (-0.36 * s, 0.0), (-0.28 * s, -0.3 * s),
    ];
    flat_polys(&[pts])
}

fn dart_cone() -> PropMeshCpu {
    let segs = 8usize;
    let r = 0.09_f32;
    let mut vertices = Vec::with_capacity(segs + 2);
    let mut indices = Vec::with_capacity(segs * 6);
    vertices.push(PropVertex { pos: [0.5, 0.0, 0.0], alpha: 1.0 }); // tip
    vertices.push(PropVertex { pos: [-0.5, 0.0, 0.0], alpha: 1.0 }); // base center
    for i in 0..segs {
        let a = i as f32 / segs as f32 * 2.0 * PI;
        vertices.push(PropVertex {
            pos: [-0.5, a.sin() * r, a.cos() * r],
            alpha: 1.0,
        });
    }
    for i in 0..segs {
        let a = 2 + i as u16;
        let b = 2 + ((i + 1) % segs) as u16;
        indices.extend_from_slice(&[0, a, b, 1, b, a]);
    }
    PropMeshCpu { vertices, indices }
}

pub fn build_prop_shape(look: &str) -> (PropMeshCpu, Option<PropMeshCpu>) {
    match look {
        "dart" => (dart_cone(), None),
        "trail" => (ribbon_sheet(|k| 0.015 + 0.055 * k, |k| k), None),
        "ring" => (round_sheet(|r| (1.0 - (r - 0.88).abs() / 0.12).max(0.0), |_| 1.0), None),
        "starburst" => (
            round_sheet(
                |r| 1.0 - r * 0.75,
                |a| 0.4 + 0.6 * (a * 4.0).cos().abs().powi(3),
            ),
            None,
        ),
        "arc" => (
            sheet(25, 3, |i, j| {
                let a = (i as f32 / 24.0 - 0.5) * PI * 0.95;
                let r = if j == 0 {
                    1.12
                } else if j == 1 {
                    1.0
                } else if i % 4 == 2 {
                    0.5
                } else {
                    0.92
                };
                (a.cos() * r, a.sin() * r, 1.0)
            }),
            None,
        ),
        "blade" => (
            ribbon_sheet(|k| 0.075 * (PI * k).sin(), |k| (PI * k).sin()),
            None,
        ),
        "spiral" => (
            sheet(65, 3, |i, j| {
                let k = i as f32 / 64.0;
                let a = k * 4.0 * PI;
                let r = 1.0 - 0.85 * k + (j as f32 - 1.0) * 0.06 * (1.0 - k * 0.6);
                (a.cos() * r, a.sin() * r, (k * 6.0).min(1.0))
            }),
            None,
        ),
        "cloud" => (
            round_sheet(
                |r| 0.75 * (1.0 - r).max(0.0).powf(1.3),
                |a| 0.85 + 0.15 * (a * 5.0).sin(),
            ),
            None,
        ),
        "bubble" => (
            round_sheet(|r| if r < 0.7 { 0.35 } else if r < 0.99 { 1.0 } else { 0.0 }, |_| 1.0),
            None,
        ),
        "leaf" => {
            let mut m = ribbon_sheet(|k| 0.32 * (PI * k).sin().max(0.0).powf(0.8), |_| 1.0);
            for v in &mut m.vertices {
                v.pos[0] *= 1.6;
            }
            (m, None)
        }
        "net" => (
            sheet(5, 5, |i, j| {
                let x = i as f32 / 4.0 - 0.5;
                let z = j as f32 / 4.0 - 0.5;
                (x, z, if i == 0 || i == 4 || j == 0 || j == 4 { 0.9 } else { 0.4 })
            }),
            None,
        ),
        "shield" => (
            round_sheet(|r| if r > 0.99 { 0.0 } else { 0.15 + 0.85 * r.powi(5) }, |_| 1.0),
            None,
        ),
        "glow" => (round_sheet(|r| (1.0 - r).max(0.0).powf(1.2), |_| 1.0), None),
        "sweep" => (
            sheet(25, 5, |i, j| {
                let k = i as f32 / 24.0;
                let a = k * PI;
                let r = 0.6 + 0.1 * j as f32;
                (a.cos() * r, a.sin() * r, (PI * k).sin() * (0.4 + 0.15 * j as f32))
            }),
            None,
        ),
        "cardback" => (flat_rect(CARD_W, CARD_H), Some(flat_rect(CARD_W + 0.04, CARD_H + 0.04))),
        "hammer" => (hammer_shape(1.0), Some(hammer_shape(1.13))),
        "wave" => (wave_shape(1.0), Some(wave_shape(1.16))),
        "crescent" => (crescent_shape(1.0), Some(crescent_shape(1.18))),
        "prism" => (prism_shape(1.0), Some(prism_shape(1.14))),
        "star" => (
            round_sheet(
                |r| if r > 0.99 { 0.0 } else { 1.0 },
                |a| 0.45 + 0.55 * (a * 2.5).cos().abs(),
            ),
            None,
        ),
        _ => (round_sheet(|r| (1.0 - (r - 0.88).abs() / 0.12).max(0.0), |_| 1.0), None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_prop_looks_produce_valid_geometry() {
        for &look in PROP_LOOKS {
            let (main, rim) = build_prop_shape(look);
            assert!(!main.vertices.is_empty(), "{look} main empty");
            assert!(!main.indices.is_empty(), "{look} indices empty");
            assert_eq!(main.indices.len() % 3, 0, "{look} non-triangle");
            for &idx in &main.indices {
                assert!((idx as usize) < main.vertices.len(), "{look} oob index");
            }
            if let Some(r) = rim {
                assert!(!r.vertices.is_empty() && !r.indices.is_empty());
            }
        }
    }

    #[test]
    fn particle_pool_adds_steps_and_clears() {
        let mut pool = ParticlePool::new();
        let spec = ParticleInput {
            at: [0.0, 0.01, 0.0],
            wait: 0.0,
            speed: [0.1, 0.5, 0.0],
            life: 0.5,
            size: [0.05, 0.02],
            shape: 0,
            seed: 0.25,
            drag: 1.0,
            lift: -1.0,
            sway: 0.0,
            solid: 0.4,
            young: "#ffffff".into(),
            old: "#ff0000".into(),
            rate: 1.0,
        };
        pool.add_burst([1.0, 0.0, 2.0], 0.0, &[spec.clone(), spec]);
        assert_eq!(pool.active_count(), 2);
        assert!(pool.step(0.2));
        assert_eq!(pool.active_count(), 2);
        assert!(!pool.step(0.5));
        assert_eq!(pool.active_count(), 0);
        pool.add_burst([0.0, 0.0, 0.0], 0.0, &[ParticleInput { life: 2.0, ..ParticleInput {
            at: [0.0, 0.0, 0.0], wait: 0.0, speed: [0.0, 0.1, 0.0], life: 2.0,
            size: [0.1, 0.1], shape: 1, seed: 0.5, drag: 1.0, lift: 0.0, sway: 0.0,
            solid: 1.0, young: "#fff".into(), old: "#000".into(), rate: 1.0,
        }}]);
        assert_eq!(pool.active_count(), 1);
        pool.clear();
        assert_eq!(pool.active_count(), 0);
    }
}
