use std::f32::consts::{FRAC_PI_2, TAU};

use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::figures::GpuStaticMesh;
use crate::models::{FLOOR, ModelLibrary, TOP, WOOD_JPG_BYTES};
use crate::scene::{MAT_D, MAT_W};

pub const ROOM_UNIT: f32 = 3.75;
pub const SHADOW_MAP_SIZE: u32 = 2048;

const HEM_CORNER: f32 = 0.11;
const STITCH_LEN: f32 = 0.0105;
const BEND: f32 = 0.024;
const WAVER: f32 = 0.006;
const FOOT: f32 = TOP - 0.004;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct LightingUniform {
    pub sun_dir: [f32; 4],       // xyz, w = sun intensity
    pub sun_color: [f32; 4],     // rgb, w = daylight
    pub hemi_sky: [f32; 4],      // rgb, w = lamps
    pub hemi_ground: [f32; 4],   // rgb, w = cloth_fine (0/1)
    pub sky_high: [f32; 4],      // rgb, w = shadows_on (0/1)
    pub sky_low: [f32; 4],       // rgb, w = room_unit
    pub outside: [f32; 4],       // rgb, w = floor_y
    pub gleam_windows: [f32; 4], // rgb, w = lamps
    pub light_view_proj: [[f32; 4]; 4],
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
        let on = (lamps - 0.5).abs() * 2.0;
        let cool = light * (1.0 - lamps);
        let bounce_int = 1.4 + 0.85 * cool + (1.4 - 0.5 * cool) * (1.0 - on);
        let hemi_sky = [
            (1.0 * (1.0 - cool) + 1.0 * cool) * bounce_int * 0.45,
            (0.95 * (1.0 - cool) + 1.0 * cool) * bounce_int * 0.45,
            (0.89 * (1.0 - cool) + 1.0 * cool) * bounce_int * 0.45,
        ];
        let hemi_ground = [
            (0.77 * (1.0 - cool) + 0.81 * cool) * bounce_int * 0.35,
            (0.67 * (1.0 - cool) + 0.78 * cool) * bounce_int * 0.35,
            (0.55 * (1.0 - cool) + 0.73 * cool) * bounce_int * 0.35,
        ];
        let sun_int = if shadows_on { sun * (1.2 + 0.8 * (1.0 - lamps)) } else { 0.35 * light };
        let len = (to[0] * to[0] + to[1] * to[1] + to[2] * to[2]).sqrt().max(1e-5);
        let dir = [to[0] / len, to[1] / len, to[2] / len];
        let gleam_mul = 1.5 + 12.0 * light;
        let gleam = [
            (low[0] * 0.7 + high[0] * 0.3) * gleam_mul,
            (low[1] * 0.7 + high[1] * 0.3) * gleam_mul,
            (low[2] * 0.7 + high[2] * 0.3) * gleam_mul,
        ];
        Self {
            sun_dir: [dir[0], dir[1], dir[2], sun_int],
            sun_color: [shine[0], shine[1], shine[2], light],
            hemi_sky: [hemi_sky[0], hemi_sky[1], hemi_sky[2], lamps],
            hemi_ground: [hemi_ground[0], hemi_ground[1], hemi_ground[2], f32::from(cloth_fine)],
            sky_high: [high[0] * 1.5, high[1] * 1.5, high[2] * 1.5, f32::from(shadows_on)],
            sky_low: [low[0] * 1.5, low[1] * 1.5, low[2] * 1.5, ROOM_UNIT],
            outside: [outside[0], outside[1], outside[2], FLOOR],
            gleam_windows: [gleam[0], gleam[1], gleam[2], lamps],
            light_view_proj: ortho_light_view_proj(dir),
        }
    }
}

fn ortho_light_view_proj(sun_dir: [f32; 3]) -> [[f32; 4]; 4] {
    let eye = [sun_dir[0] * 26.0, sun_dir[1].max(0.2) * 26.0, sun_dir[2] * 26.0];
    let target = [0.0_f32, 0.0, 0.0];
    let up = [0.0_f32, 1.0, 0.0];
    let f = normalize([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
    let s = normalize(cross(f, up));
    let u = cross(s, f);
    let view = [
        [s[0], u[0], -f[0], 0.0],
        [s[1], u[1], -f[1], 0.0],
        [s[2], u[2], -f[2], 0.0],
        [-dot(s, eye), -dot(u, eye), dot(f, eye), 1.0],
    ];
    let (l, r, b, t, n, far) = (-16.0_f32, 16.0_f32, -16.0_f32, 16.0_f32, 1.0_f32, 60.0_f32);
    let proj = [
        [2.0 / (r - l), 0.0, 0.0, 0.0],
        [0.0, 2.0 / (t - b), 0.0, 0.0],
        [0.0, 0.0, 1.0 / (n - far), 0.0],
        [-(r + l) / (r - l), -(t + b) / (t - b), n / (n - far), 1.0],
    ];
    mat4_mul(proj, view)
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
    pub wood_bind_group: wgpu::BindGroup,
    pub cloth_mesh: ClothMeshGpu,
    #[allow(dead_code)]
    pub shadow_texture: wgpu::Texture,
    pub shadow_view: wgpu::TextureView,
    pub shadow_sampler: wgpu::Sampler,
    pub table_wood: Option<GpuStaticMesh>,
    pub table_inlay: Option<GpuStaticMesh>,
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
        let cloth_mesh = ClothMeshGpu {
            vertex_buffer: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("cloth playmat vertices"),
                contents: bytemuck::cast_slice(&cv),
                usage: wgpu::BufferUsages::VERTEX,
            }),
            index_buffer: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("cloth playmat indices"),
                contents: bytemuck::cast_slice(&ci),
                usage: wgpu::BufferUsages::INDEX,
            }),
            index_count: ci.len() as u32,
        };

        let shadow_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("directional shadow map"),
            size: wgpu::Extent3d {
                width: SHADOW_MAP_SIZE,
                height: SHADOW_MAP_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let shadow_view = shadow_texture.create_view(&wgpu::TextureViewDescriptor::default());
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
            wood_bind_group,
            cloth_mesh,
            shadow_texture,
            shadow_view,
            shadow_sampler,
            table_wood: None,
            table_inlay: None,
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
        self.table_key = Some(key);
        Ok(())
    }
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn normalize(v: [f32; 3]) -> [f32; 3] {
    let l = dot(v, v).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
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
    fn cloth_geometry_and_lighting_are_valid() {
        let (verts, indices) = build_cloth_geometry();
        assert!(!verts.is_empty());
        assert_eq!(indices.len() % 3, 0);
        assert!(indices.iter().all(|&i| (i as usize) < verts.len()));
        assert!(verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));

        let light = LightingUniform::default();
        assert!(light.light_view_proj.iter().flatten().all(|v| v.is_finite()));
    }
}
