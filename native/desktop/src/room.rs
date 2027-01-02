use std::f32::consts::{FRAC_PI_2, TAU};

use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::figures::GpuStaticMesh;
use crate::models::{FLOOR, ModelLibrary, StaticMeshCpu, StaticVertex, TOP, WOOD_JPG_BYTES};
use crate::scene::{MAT_D, MAT_W, parse_hex_color};

pub const ROOM_UNIT: f32 = 3.75;
pub const SHADOW_MAP_SIZE: u32 = 2048;
pub const SHADOW_LAYERS: u32 = 7; // 0 = sun ortho, 1..=6 = 6 window/lamp spotlights

// Room dimensions in room units (mirrors `client/src/lights.ts` & `tools/room.py`).
const SIDE: f32 = 9.0;
const TALL: f32 = 3.5;
const WINDOWS_AT: [f32; 4] = [-6.3, -2.1, 2.1, 6.3];
const WIN_HALF: f32 = 0.85;
const WIN_LOW: f32 = 1.0;
const WIN_HIGH: f32 = 2.85;
const LAMPS: [(f32, f32); 6] = [
    (-1.25, 0.0),
    (1.25, 0.0),
    (-3.75, -4.6),
    (3.75, -4.6),
    (-3.75, 4.6),
    (3.75, 4.6),
];

const HEM_CORNER: f32 = 0.11;
const STITCH_LEN: f32 = 0.0105;
const BEND: f32 = 0.024;
const WAVER: f32 = 0.006;
const FOOT: f32 = TOP - 0.004;

fn room_at(x: f32, y: f32, z: f32) -> [f32; 3] {
    [x * ROOM_UNIT, FLOOR + y * ROOM_UNIT, z * ROOM_UNIT]
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct ShadowPassUniform {
    pub light_view_proj: [[f32; 4]; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct SpotLightUniform {
    pub pos_intensity: [f32; 4], // xyz = world pos, w = intensity (0 = disabled)
    pub dir_decay: [f32; 4],     // xyz = unit dir from light to target, w = decay (1 or 2)
    pub color_cos_out: [f32; 4], // rgb = linear color, w = cos(1.15 rad)
    pub params: [f32; 4],        // x = cos(inner), y = shadow_layer (1..=6), z = bias, w = 0
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct LightingUniform {
    pub sun_dir: [f32; 4],       // xyz = unit dir toward sun, w = sun intensity
    pub sun_color: [f32; 4],     // rgb = linear shine, w = daylight
    pub hemi_sky: [f32; 4],      // rgb = linear hemi sky * bounce_int, w = lamps
    pub hemi_ground: [f32; 4],   // rgb = linear hemi ground * bounce_int, w = cloth_fine (0/1)
    pub sky_high: [f32; 4],      // rgb = linear high * 1.5, w = shadows_on (0/1)
    pub sky_low: [f32; 4],       // rgb = linear low * 1.5, w = room_unit
    pub outside: [f32; 4],       // rgb = linear outside, w = floor_y
    pub gleam_windows: [f32; 4], // rgb = window gleam, w = lamps
    pub sun_view_proj: [[f32; 4]; 4],
    pub spot_view_proj: [[[f32; 4]; 4]; 6],
    pub spots: [SpotLightUniform; 6],
}

impl Default for LightingUniform {
    fn default() -> Self {
        Self::from_day(
            [-0.7, 0.55, 0.45],
            0.85,
            0.8,
            0.15,
            [1.0, 0.94, 0.84],
            [0.33, 0.55, 0.80],
            [0.78, 0.86, 0.88],
            [0.85, 0.88, 0.90],
            true,
            true,
        )
    }
}

impl LightingUniform {
    #[allow(clippy::too_many_arguments)]
    pub fn from_day(
        to: [f32; 3],
        light: f32,
        sun: f32,
        lamps: f32,
        shine: [f32; 3],
        high: [f32; 3],
        low: [f32; 3],
        outside: [f32; 3],
        cloth_fine: bool,
        shadows_on: bool,
    ) -> Self {
        let lamps_on = lamps > 0.5;
        let on = (lamps - 0.5).abs() * 2.0;
        let cool = light * (1.0 - lamps);
        let bounce_int = 1.4 + 0.85 * cool + (1.4 - 0.5 * cool) * (1.0 - on);
        // Match Three.js `lights.ts` colors: #fff2e2 -> #ffffff and #c4ab8c -> #cfc6ba.
        let sky_base = lerp3(hex_lin("#fff2e2"), [1.0, 1.0, 1.0], cool);
        let gnd_base = lerp3(hex_lin("#c4ab8c"), hex_lin("#cfc6ba"), cool);
        let hemi_sky = [
            sky_base[0] * bounce_int,
            sky_base[1] * bounce_int,
            sky_base[2] * bounce_int,
        ];
        let hemi_ground = [
            gnd_base[0] * bounce_int,
            gnd_base[1] * bounce_int,
            gnd_base[2] * bounce_int,
        ];
        let sun_int = if shadows_on {
            sun * (4.0 + 7.0 * (1.0 - lamps))
        } else {
            0.0
        };
        let dir = normalize(to);
        let gleam_mul = 1.5 + 12.0 * light;
        let gleam = [
            (low[0] * 0.7 + high[0] * 0.3) * gleam_mul,
            (low[1] * 0.7 + high[1] * 0.3) * gleam_mul,
            (low[2] * 0.7 + high[2] * 0.3) * gleam_mul,
        ];

        let angle = 1.15_f32;
        let penumbra = 0.6_f32;
        let cos_out = angle.cos();
        let cos_in = (angle * (1.0 - penumbra)).cos();
        let spot_proj = perspective_rh_zo(132.0_f32.to_radians(), 1.0, 1.0, 90.0);
        let lamp_col = hex_lin("#ffe6c8");
        let win_tint = hex_lin("#fffaf0");
        let win_col = lerp3(low, win_tint, 0.75);

        let mut spot_view_proj = [[[0.0_f32; 4]; 4]; 6];
        let mut spots = [SpotLightUniform::zeroed(); 6];
        for i in 0..6usize {
            let (pos, target, col, decay, intensity) = if lamps_on {
                let (lx, lz) = LAMPS[i];
                let int = (if i < 2 { 190.0 } else { 400.0 }) * on;
                (
                    room_at(lx, TALL - 0.13, lz),
                    room_at(lx, 0.0, lz),
                    lamp_col,
                    2.0_f32,
                    int,
                )
            } else {
                let wz = WINDOWS_AT.get(i).copied();
                let z = wz.unwrap_or(0.0);
                let int = if wz.is_some() { 27.0 * on * light } else { 0.0 };
                (
                    room_at(-SIDE + 0.15, 2.7, z),
                    room_at(0.0, 0.9, z * 0.6),
                    win_col,
                    1.0_f32,
                    int,
                )
            };
            let forward = normalize([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
            let up = if forward[1].abs() > 0.98 {
                [0.0, 0.0, 1.0]
            } else {
                [0.0, 1.0, 0.0]
            };
            let view = look_at_rh(pos, target, up);
            spot_view_proj[i] = mat4_mul(spot_proj, view);
            spots[i] = SpotLightUniform {
                pos_intensity: [pos[0], pos[1], pos[2], intensity],
                dir_decay: [forward[0], forward[1], forward[2], decay],
                color_cos_out: [col[0], col[1], col[2], cos_out],
                params: [cos_in, (i + 1) as f32, 0.0008, 0.0],
            };
        }

        Self {
            sun_dir: [dir[0], dir[1], dir[2], sun_int],
            sun_color: [shine[0], shine[1], shine[2], light],
            hemi_sky: [hemi_sky[0], hemi_sky[1], hemi_sky[2], lamps],
            hemi_ground: [hemi_ground[0], hemi_ground[1], hemi_ground[2], f32::from(cloth_fine)],
            sky_high: [high[0] * 1.5, high[1] * 1.5, high[2] * 1.5, f32::from(shadows_on)],
            sky_low: [low[0] * 1.5, low[1] * 1.5, low[2] * 1.5, ROOM_UNIT],
            outside: [outside[0], outside[1], outside[2], FLOOR],
            gleam_windows: [gleam[0], gleam[1], gleam[2], lamps],
            sun_view_proj: fit_sun_view_proj(dir),
            spot_view_proj,
            spots,
        }
    }

    pub fn active_shadow_mask(&self) -> [bool; 7] {
        [
            self.sun_dir[3] > 0.001,
            self.spots[0].pos_intensity[3] > 0.001,
            self.spots[1].pos_intensity[3] > 0.001,
            self.spots[2].pos_intensity[3] > 0.001,
            self.spots[3].pos_intensity[3] > 0.001,
            self.spots[4].pos_intensity[3] > 0.001,
            self.spots[5].pos_intensity[3] > 0.001,
        ]
    }
}

/// Exact port of `Lights::fit()` from `client/src/lights.ts`.
fn fit_sun_view_proj(sun_dir: [f32; 3]) -> [[f32; 4]; 4] {
    let target = room_at(0.0, 1.0, 0.0);
    let eye = [
        target[0] + sun_dir[0] * 150.0,
        target[1] + sun_dir[1] * 150.0,
        target[2] + sun_dir[2] * 150.0,
    ];
    let up = if sun_dir[1].abs() > 0.98 {
        [0.0, 0.0, 1.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    let view = look_at_rh(eye, target, up);
    let (mut min_x, mut max_x) = (f32::INFINITY, f32::NEG_INFINITY);
    let (mut min_y, mut max_y) = (f32::INFINITY, f32::NEG_INFINITY);
    let mut max_z = f32::NEG_INFINITY;
    for x in [-SIDE, SIDE] {
        for y in [0.0_f32, TALL] {
            for z in [-SIDE, SIDE] {
                let p = room_at(x, y, z);
                let vx = view[0][0] * p[0] + view[1][0] * p[1] + view[2][0] * p[2] + view[3][0];
                let vy = view[0][1] * p[0] + view[1][1] * p[1] + view[2][1] * p[2] + view[3][1];
                let vz = view[0][2] * p[0] + view[1][2] * p[1] + view[2][2] * p[2] + view[3][2];
                min_x = min_x.min(vx);
                max_x = max_x.max(vx);
                min_y = min_y.min(vy);
                max_y = max_y.max(vy);
                max_z = max_z.max(-vz);
            }
        }
    }
    let (n, far) = (1.0_f32, (max_z + 5.0).max(2.0));
    let proj = [
        [2.0 / (max_x - min_x).max(1e-3), 0.0, 0.0, 0.0],
        [0.0, 2.0 / (max_y - min_y).max(1e-3), 0.0, 0.0],
        [0.0, 0.0, 1.0 / (n - far), 0.0],
        [
            -(max_x + min_x) / (max_x - min_x).max(1e-3),
            -(max_y + min_y) / (max_y - min_y).max(1e-3),
            n / (n - far),
            1.0,
        ],
    ];
    mat4_mul(proj, view)
}

/// Shadow-only left wall with 4 rectangular window cutouts (`client/src/lights.ts::wall()`).
pub fn build_window_wall_mesh() -> StaticMeshCpu {
    let x = (-SIDE - 0.02) * ROOM_UNIT;
    let z_left = WINDOWS_AT[0] - WIN_HALF;
    let z_right = WINDOWS_AT[3] + WIN_HALF;
    let mut vertices = Vec::with_capacity(28);
    let mut indices = Vec::with_capacity(42);
    let mut push_quad = |z0: f32, z1: f32, y0: f32, y1: f32| {
        let base = vertices.len() as u32;
        let wy0 = FLOOR + y0 * ROOM_UNIT;
        let wy1 = FLOOR + y1 * ROOM_UNIT;
        let wz0 = z0 * ROOM_UNIT;
        let wz1 = z1 * ROOM_UNIT;
        vertices.extend_from_slice(&[
            StaticVertex { pos: [x, wy0, wz0], normal: [1.0, 0.0, 0.0], uv: [0.0, 0.0], color: [1.0; 4] },
            StaticVertex { pos: [x, wy1, wz0], normal: [1.0, 0.0, 0.0], uv: [0.0, 1.0], color: [1.0; 4] },
            StaticVertex { pos: [x, wy1, wz1], normal: [1.0, 0.0, 0.0], uv: [1.0, 1.0], color: [1.0; 4] },
            StaticVertex { pos: [x, wy0, wz1], normal: [1.0, 0.0, 0.0], uv: [1.0, 0.0], color: [1.0; 4] },
        ]);
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    };
    push_quad(-40.0, z_left, -5.0, 40.0);
    push_quad(z_right, 40.0, -5.0, 40.0);
    push_quad(z_left, z_right, WIN_HIGH, 40.0);
    push_quad(z_left, z_right, -5.0, WIN_LOW);
    for k in 0..3usize {
        push_quad(
            WINDOWS_AT[k] + WIN_HALF,
            WINDOWS_AT[k + 1] - WIN_HALF,
            WIN_LOW,
            WIN_HIGH,
        );
    }
    let mut mesh = StaticMeshCpu { vertices, indices, min_y: 0.0, max_y: 0.0 };
    mesh.recompute_y_bounds();
    mesh
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct ClothVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub stitch: f32,
}

pub struct ClothMeshGpu {
    pub vertex_buffer: wgpu::Buffer,
    pub index_buffer: wgpu::Buffer,
    pub vertex_count: u32,
    pub index_count: u32,
}

/// Exact port of `clothGeometry()` from `client/src/cloth.ts`.
pub fn build_cloth_geometry() -> (Vec<ClothVertex>, Vec<u32>) {
    let w = MAT_W * 0.5 - HEM_CORNER;
    let d = MAT_D * 0.5 - HEM_CORNER;
    let turn = HEM_CORNER * FRAC_PI_2;
    let round = 4.0 * (w + d + turn);
    let stitches = (round / STITCH_LEN).round();

    let mut outline: Vec<(f32, f32, f32, f32)> = Vec::new();
    let mut gone = 0.0_f32;
    let corner_centers = [(w, d), (-w, d), (-w, -d), (w, -d)];
    let side_dirs = [(-1.0_f32, 0.0_f32), (0.0, -1.0), (1.0, 0.0), (0.0, 1.0)];
    for k in 0..4usize {
        let (x, z) = corner_centers[k];
        let long = 2.0 * if k % 2 == 1 { d } else { w };
        let out_base = k as f32 * FRAC_PI_2;
        for i in 0..12 {
            outline.push((x, z, out_base + i as f32 / 12.0 * FRAC_PI_2, gone + i as f32 / 12.0 * turn));
        }
        gone += turn;
        let n = (long / 0.05).ceil() as usize;
        let (ux, uz) = side_dirs[k];
        for i in 0..n {
            let f = i as f32 / n as f32;
            outline.push((x + ux * long * f, z + uz * long * f, out_base + FRAC_PI_2, gone + long * f));
        }
        gone += long;
    }
    let first = outline[0];
    outline.push((first.0, first.1, first.2, round));

    let mut rings: Vec<(f32, f32, f32)> = vec![(0.07, 0.0, 0.0)];
    for i in 0..5 {
        let a = i as f32 / 4.0 * FRAC_PI_2;
        rings.push((BEND * (1.0 - a.sin()), -0.018 * (1.0 - a.cos()), a.sin()));
    }
    rings.push((0.002, FOOT, 1.0));

    let n = outline.len();
    let mut vertices = Vec::with_capacity(1 + rings.len() * n);
    let mut indices = Vec::with_capacity(rings.len() * n * 6);
    vertices.push(ClothVertex {
        pos: [0.0, 0.0, 0.0],
        normal: [0.0, 1.0, 0.0],
        uv: [0.5, 0.5],
        stitch: 0.0,
    });
    for (r, &(inset, y, lean)) in rings.iter().enumerate() {
        for &(x, z, out_a, at) in &outline {
            let w1 = (at / round * TAU * 23.0).sin();
            let w2 = (at / round * TAU * 61.0).sin();
            let loose = WAVER * (0.5 + 0.25 * w1 + 0.25 * w2) * lean;
            let far = HEM_CORNER - inset - loose;
            let px = x + out_a.cos() * far;
            let pz = z + out_a.sin() * far;
            vertices.push(ClothVertex {
                pos: [px, y, pz],
                normal: [out_a.cos() * lean, (1.0 - lean * lean).max(0.0).sqrt(), out_a.sin() * lean],
                uv: [px / MAT_W + 0.5, 0.5 - pz / MAT_D],
                stitch: at / round * stitches,
            });
        }
        for i in 0..(n - 1) {
            let a = (1 + r * n + i) as u32;
            let b = a.wrapping_sub(n as u32);
            if r > 0 {
                indices.extend_from_slice(&[a, b, b + 1, a, b + 1, a + 1]);
            } else {
                indices.extend_from_slice(&[0, a + 1, a]);
            }
        }
    }
    (vertices, indices)
}

pub struct RoomSubmeshGpu {
    pub kind: u32,
    pub mesh: GpuStaticMesh,
}

pub struct RoomAssets {
    pub submeshes: Vec<RoomSubmeshGpu>,
    pub window_wall: GpuStaticMesh,
    pub wood_bind_group: wgpu::BindGroup,
    pub cloth_mesh: ClothMeshGpu,
    #[allow(dead_code)]
    pub shadow_texture: wgpu::Texture,
    pub shadow_array_view: wgpu::TextureView,
    pub shadow_layer_views: [wgpu::TextureView; 7],
    pub shadow_sampler: wgpu::Sampler,
    pub table_wood: Option<GpuStaticMesh>,
    pub table_inlay: Option<GpuStaticMesh>,
    pub table_version: u64,
    table_key: Option<(i32, i32, i32, usize)>,
}

impl RoomAssets {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        models: &ModelLibrary,
        tex_layout: &wgpu::BindGroupLayout,
    ) -> Result<Self> {
        let mut submeshes = Vec::with_capacity(models.room_nodes.len());
        for node in &models.room_nodes {
            submeshes.push(RoomSubmeshGpu {
                kind: node.kind,
                mesh: GpuStaticMesh::upload(device, &format!("room {}", node.name), &node.mesh),
            });
        }
        let window_wall =
            GpuStaticMesh::upload(device, "window shadow wall", &build_window_wall_mesh());

        let wood_img = image::load_from_memory(WOOD_JPG_BYTES)?.to_rgba8();
        let (ww, wh) = (wood_img.width(), wood_img.height());
        let wood_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("table wood grain"),
            size: wgpu::Extent3d {
                width: ww,
                height: wh,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &wood_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wood_img.as_raw(),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(ww * 4),
                rows_per_image: Some(wh),
            },
            wgpu::Extent3d {
                width: ww,
                height: wh,
                depth_or_array_layers: 1,
            },
        );
        let wood_view = wood_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let wood_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("wood repeat sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            ..Default::default()
        });
        let wood_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("wood grain bind group"),
            layout: tex_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&wood_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&wood_sampler),
                },
            ],
        });

        let (cv, ci) = build_cloth_geometry();
        let blas = crate::rt::blas_input_usage(device);
        let cloth_mesh = ClothMeshGpu {
            vertex_buffer: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("cloth playmat vertices"),
                contents: bytemuck::cast_slice(&cv),
                usage: wgpu::BufferUsages::VERTEX | blas,
            }),
            index_buffer: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("cloth playmat indices"),
                contents: bytemuck::cast_slice(&ci),
                usage: wgpu::BufferUsages::INDEX | blas,
            }),
            vertex_count: cv.len() as u32,
            index_count: ci.len() as u32,
        };

        let shadow_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("7-layer shadow map array"),
            size: wgpu::Extent3d {
                width: SHADOW_MAP_SIZE,
                height: SHADOW_MAP_SIZE,
                depth_or_array_layers: SHADOW_LAYERS,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let shadow_array_view = shadow_texture.create_view(&wgpu::TextureViewDescriptor {
            label: Some("shadow map array view"),
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            base_array_layer: 0,
            array_layer_count: Some(SHADOW_LAYERS),
            ..Default::default()
        });
        let shadow_layer_views = std::array::from_fn(|layer| {
            shadow_texture.create_view(&wgpu::TextureViewDescriptor {
                label: Some("shadow map layer view"),
                dimension: Some(wgpu::TextureViewDimension::D2),
                base_array_layer: layer as u32,
                array_layer_count: Some(1),
                ..Default::default()
            })
        });
        let shadow_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("shadow comparison sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            compare: Some(wgpu::CompareFunction::LessEqual),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });

        Ok(Self {
            submeshes,
            window_wall,
            wood_bind_group,
            cloth_mesh,
            shadow_texture,
            shadow_array_view,
            shadow_layer_views,
            shadow_sampler,
            table_wood: None,
            table_inlay: None,
            table_version: 0,
            table_key: None,
        })
    }

    pub fn ensure_table(
        &mut self,
        device: &wgpu::Device,
        models: &ModelLibrary,
        center_x: f32,
        width: f32,
        depth: f32,
    ) -> Result<()> {
        let spans = ((width - 1.0) / 6.3).round().max(1.0) as usize;
        let key = (
            (center_x * 100.0).round() as i32,
            (width * 100.0).round() as i32,
            (depth * 100.0).round() as i32,
            spans,
        );
        if self.table_key == Some(key) {
            return Ok(());
        }
        let (mut wood, mut inlay) = models.build_table_meshes(width, depth, spans)?;
        for v in &mut wood.vertices {
            v.pos[0] += center_x;
        }
        for v in &mut inlay.vertices {
            v.pos[0] += center_x;
        }
        self.table_wood = Some(GpuStaticMesh::upload(device, "table wood", &wood));
        self.table_inlay = Some(GpuStaticMesh::upload(device, "table inlay", &inlay));
        self.table_version = self.table_version.wrapping_add(1);
        self.table_key = Some(key);
        Ok(())
    }
}

fn srgb_to_linear(c: f32) -> f32 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

fn hex_lin(hex: &str) -> [f32; 3] {
    let c = parse_hex_color(hex).unwrap_or([1.0, 1.0, 1.0, 1.0]);
    [srgb_to_linear(c[0]), srgb_to_linear(c[1]), srgb_to_linear(c[2])]
}

fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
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
    let l = dot(v, v).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}

fn look_at_rh(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> [[f32; 4]; 4] {
    let f = normalize([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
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
    fn cloth_geometry_window_wall_and_lights_are_valid() {
        let (verts, indices) = build_cloth_geometry();
        assert!(!verts.is_empty());
        assert_eq!(indices.len() % 3, 0);
        assert!(indices.iter().all(|&i| (i as usize) < verts.len()));
        assert!(verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));

        let wall = build_window_wall_mesh();
        assert_eq!(wall.vertices.len(), 28);
        assert_eq!(wall.indices.len(), 42);

        let light = LightingUniform::default();
        assert!(light.sun_view_proj.iter().flatten().all(|v| v.is_finite()));
        for mat in &light.spot_view_proj {
            assert!(mat.iter().flatten().all(|v| v.is_finite()));
        }
        let mask = light.active_shadow_mask();
        assert!(mask[0]);
        assert!(mask[1] && mask[2] && mask[3] && mask[4]);
        assert!(!mask[5] && !mask[6]);
    }
}
