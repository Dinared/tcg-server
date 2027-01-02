use std::collections::HashMap;
use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};

pub const D6_HALF: f32 = 0.115;
pub const COIN_R: f32 = 0.17;
pub const COIN_HALF: f32 = 0.014;
pub const DIE_ATLAS_SIZE: u32 = 512;
const TILE_SIZE: u32 = 64;
const ATLAS_COLS: u32 = 8;

const TILE_BLANK: u32 = 29;
const TILE_COIN_HEADS: u32 = 27;
const TILE_COIN_TAILS: u32 = 28;
const TILE_PIP_BASE: u32 = 21; // tiles 21..=26 for d6 faces 1..=6

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct DieVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub color: [f32; 4],
}

pub struct DieMesh {
    pub vertices: Vec<DieVertex>,
    pub indices: Vec<u16>,
}

pub struct DieGpuMesh {
    pub vertex_buffer: wgpu::Buffer,
    pub index_buffer: wgpu::Buffer,
    pub vertex_count: u32,
    pub index_count: u32,
    pub avg_color: [f32; 3],
}

pub struct DieAssets {
    pub atlas_bind_group: wgpu::BindGroup,
    pub atlas_layout: wgpu::BindGroupLayout,
    meshes: HashMap<String, DieGpuMesh>,
}

impl DieAssets {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let rgba = build_die_atlas_rgba();
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("die atlas texture"),
            size: wgpu::Extent3d {
                width: DIE_ATLAS_SIZE,
                height: DIE_ATLAS_SIZE,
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
                texture: &tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &rgba,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(DIE_ATLAS_SIZE * 4),
                rows_per_image: Some(DIE_ATLAS_SIZE),
            },
            wgpu::Extent3d {
                width: DIE_ATLAS_SIZE,
                height: DIE_ATLAS_SIZE,
                depth_or_array_layers: 1,
            },
        );
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("die atlas sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let atlas_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("die atlas bind group layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let atlas_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("die atlas bind group"),
            layout: &atlas_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });

        let mut meshes = HashMap::new();
        for kind in ["d4", "d6", "d3", "d8", "d10", "tens", "d12", "d20", "coin", "any"] {
            let cpu = build_die_mesh(kind);
            meshes.insert(kind.to_owned(), upload_mesh(device, kind, &cpu));
        }
        Self {
            atlas_bind_group,
            atlas_layout,
            meshes,
        }
    }

    pub fn mesh(&self, kind: &str) -> &DieGpuMesh {
        self.meshes.get(kind).unwrap_or_else(|| &self.meshes["d6"])
    }
}

fn upload_mesh(device: &wgpu::Device, label: &str, mesh: &DieMesh) -> DieGpuMesh {
    use wgpu::util::DeviceExt;
    let blas = crate::rt::blas_input_usage(device);
    let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(&format!("die {label} vertices")),
        contents: bytemuck::cast_slice(&mesh.vertices),
        usage: wgpu::BufferUsages::VERTEX | blas,
    });
    let index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(&format!("die {label} indices")),
        contents: bytemuck::cast_slice(&mesh.indices),
        usage: wgpu::BufferUsages::INDEX | blas,
    });
    let avg_color = if mesh.vertices.is_empty() {
        [0.8, 0.8, 0.8]
    } else {
        let mut sum = [0.0_f32; 3];
        for v in &mesh.vertices {
            sum[0] += v.color[0];
            sum[1] += v.color[1];
            sum[2] += v.color[2];
        }
        let inv = 1.0 / mesh.vertices.len() as f32;
        [sum[0] * inv, sum[1] * inv, sum[2] * inv]
    };
    DieGpuMesh {
        vertex_buffer,
        index_buffer,
        vertex_count: mesh.vertices.len() as u32,
        index_count: mesh.indices.len() as u32,
        avg_color,
    }
}

fn tile_uv(tile: u32, u: f32, v: f32) -> [f32; 2] {
    let col = (tile % ATLAS_COLS) as f32;
    let row = (tile / ATLAS_COLS) as f32;
    let pad = 0.04;
    let uu = pad + u.clamp(0.0, 1.0) * (1.0 - 2.0 * pad);
    let vv = pad + v.clamp(0.0, 1.0) * (1.0 - 2.0 * pad);
    [(col + uu) / ATLAS_COLS as f32, (row + vv) / ATLAS_COLS as f32]
}

pub fn build_die_mesh(kind: &str) -> DieMesh {
    match kind {
        "d6" => build_box_die(
            [3, 4, 5, 2, 1, 6],
            [0.98, 0.97, 0.95, 1.0],
            true,
        ),
        "d3" => build_box_die(
            [1, 1, 2, 2, 3, 3],
            [0.69, 0.27, 0.55, 1.0],
            false,
        ),
        "any" => build_box_die(
            [TILE_BLANK; 6],
            [0.29, 0.35, 0.44, 1.0],
            false,
        ),
        "coin" => build_coin_mesh(),
        "d4" => build_poly_die(&d4_points(), [0.12, 0.48, 0.36, 1.0], 1, false),
        "d8" => build_poly_die(&d8_points(), [0.14, 0.33, 0.62, 1.0], 1, false),
        "d10" => build_poly_die(&d10_points(), [0.61, 0.18, 0.25, 1.0], 0, false),
        "tens" => build_poly_die(&d10_points(), [0.24, 0.25, 0.29, 1.0], 0, true),
        "d12" => build_poly_die(&d12_points(), [0.66, 0.39, 0.11, 1.0], 1, false),
        "d20" => build_poly_die(&d20_points(), [0.35, 0.18, 0.69, 1.0], 1, false),
        _ => build_box_die([3, 4, 5, 2, 1, 6], [0.98, 0.97, 0.95, 1.0], true),
    }
}

fn build_box_die(values: [u32; 6], color: [f32; 4], pips: bool) -> DieMesh {
    let h = D6_HALF;
    // Matches `shared/dice.ts` order: +x, -x, +y, -y, +z, -z.
    let faces: &[([f32; 3], [[f32; 3]; 4])] = &[
        ([1.0, 0.0, 0.0], [[h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h]]),
        ([-1.0, 0.0, 0.0], [[-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h]]),
        ([0.0, 1.0, 0.0], [[-h, h, -h], [-h, h, h], [h, h, h], [h, h, -h]]),
        ([0.0, -1.0, 0.0], [[-h, -h, h], [-h, -h, -h], [h, -h, -h], [h, -h, h]]),
        ([0.0, 0.0, 1.0], [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]]),
        ([0.0, 0.0, -1.0], [[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]]),
    ];
    let local_uv = [[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]];
    let mut vertices = Vec::with_capacity(24);
    let mut indices = Vec::with_capacity(36);
    for (fi, (normal, corners)) in faces.iter().enumerate() {
        let tile = if pips {
            TILE_PIP_BASE + values[fi].saturating_sub(1).min(5)
        } else {
            values[fi]
        };
        let base = vertices.len() as u16;
        for (ci, pos) in corners.iter().enumerate() {
            vertices.push(DieVertex {
                pos: *pos,
                normal: *normal,
                uv: tile_uv(tile, local_uv[ci][0], local_uv[ci][1]),
                color,
            });
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    DieMesh { vertices, indices }
}

fn build_coin_mesh() -> DieMesh {
    let segs = 32usize;
    let r = COIN_R;
    let h = COIN_HALF;
    let gold = [0.94, 0.75, 0.25, 1.0];
    let silver = [0.85, 0.86, 0.89, 1.0];
    let rim = [0.81, 0.64, 0.27, 1.0];
    let mut vertices = Vec::new();
    let mut indices = Vec::new();

    // Top face (heads, +Y).
    let top_center = vertices.len() as u16;
    vertices.push(DieVertex {
        pos: [0.0, h, 0.0],
        normal: [0.0, 1.0, 0.0],
        uv: tile_uv(TILE_COIN_HEADS, 0.5, 0.5),
        color: gold,
    });
    for i in 0..=segs {
        let a = (i as f32 / segs as f32) * 2.0 * PI;
        let (ca, sa) = (a.cos(), a.sin());
        vertices.push(DieVertex {
            pos: [ca * r, h, sa * r],
            normal: [0.0, 1.0, 0.0],
            uv: tile_uv(TILE_COIN_HEADS, 0.5 + ca * 0.48, 0.5 + sa * 0.48),
            color: gold,
        });
    }
    for i in 0..segs as u16 {
        indices.extend_from_slice(&[top_center, top_center + 2 + i, top_center + 1 + i]);
    }

    // Bottom face (tails, -Y).
    let bot_center = vertices.len() as u16;
    vertices.push(DieVertex {
        pos: [0.0, -h, 0.0],
        normal: [0.0, -1.0, 0.0],
        uv: tile_uv(TILE_COIN_TAILS, 0.5, 0.5),
        color: silver,
    });
    for i in 0..=segs {
        let a = (i as f32 / segs as f32) * 2.0 * PI;
        let (ca, sa) = (a.cos(), a.sin());
        vertices.push(DieVertex {
            pos: [ca * r, -h, sa * r],
            normal: [0.0, -1.0, 0.0],
            uv: tile_uv(TILE_COIN_TAILS, 0.5 + ca * 0.48, 0.5 - sa * 0.48),
            color: silver,
        });
    }
    for i in 0..segs as u16 {
        indices.extend_from_slice(&[bot_center, bot_center + 1 + i, bot_center + 2 + i]);
    }

    // Side rim.
    let rim_base = vertices.len() as u16;
    for i in 0..=segs {
        let a = (i as f32 / segs as f32) * 2.0 * PI;
        let (ca, sa) = (a.cos(), a.sin());
        let uv = tile_uv(TILE_BLANK, 0.5, 0.5);
        vertices.push(DieVertex {
            pos: [ca * r, h, sa * r],
            normal: [ca, 0.0, sa],
            uv,
            color: rim,
        });
        vertices.push(DieVertex {
            pos: [ca * r, -h, sa * r],
            normal: [ca, 0.0, sa],
            uv,
            color: rim,
        });
    }
    for i in 0..segs as u16 {
        let k = rim_base + i * 2;
        indices.extend_from_slice(&[k, k + 2, k + 1, k + 1, k + 2, k + 3]);
    }

    DieMesh { vertices, indices }
}

struct PolyFace {
    normal: [f32; 3],
    up: [f32; 3],
    corners: Vec<[f32; 3]>,
    value: u32,
}

fn convex_faces(points: &[[f32; 3]]) -> Vec<PolyFace> {
    let mut out: Vec<PolyFace> = Vec::new();
    for i in 0..points.len() {
        for j in (i + 1)..points.len() {
            for k in (j + 1)..points.len() {
                let mut n = cross(sub(points[j], points[i]), sub(points[k], points[i]));
                let len = vlen(n);
                if len < 1e-6 {
                    continue;
                }
                n = [n[0] / len, n[1] / len, n[2] / len];
                if dot(n, points[i]) < 0.0 {
                    n = [-n[0], -n[1], -n[2]];
                }
                let d = dot(n, points[i]);
                if points.iter().any(|&p| dot(p, n) > d + 1e-5) {
                    continue;
                }
                if out.iter().any(|f| dot(f.normal, n) > 0.9999) {
                    continue;
                }
                let mut on: Vec<[f32; 3]> = points
                    .iter()
                    .copied()
                    .filter(|&p| (dot(p, n) - d).abs() < 1e-4)
                    .collect();
                if on.len() < 3 {
                    continue;
                }
                let mid = [n[0] * d, n[1] * d, n[2] * d];
                let raw_up = sub(on[0], mid);
                let proj = dot(raw_up, n);
                let up = normalize([
                    raw_up[0] - n[0] * proj,
                    raw_up[1] - n[1] * proj,
                    raw_up[2] - n[2] * proj,
                ]);
                let right = cross(up, n);
                on.sort_by(|&a, &b| {
                    let qa = sub(a, mid);
                    let qb = sub(b, mid);
                    let aa = dot(qa, up).atan2(dot(qa, right));
                    let ab = dot(qb, up).atan2(dot(qb, right));
                    aa.total_cmp(&ab)
                });
                out.push(PolyFace {
                    normal: n,
                    up,
                    corners: on,
                    value: 0,
                });
            }
        }
    }
    out
}

fn build_poly_die(points: &[[f32; 3]], color: [f32; 4], low: u32, tens: bool) -> DieMesh {
    let mut faces = convex_faces(points);
    let n = faces.len() as u32;
    let sum = 2 * low + n - 1;
    let mut i = 0u32;
    for idx in 0..faces.len() {
        if faces[idx].value != 0 {
            continue;
        }
        let val = if i % 2 == 1 { low + n - 1 - i } else { low + i };
        i += 1;
        faces[idx].value = val;
        let normal = faces[idx].normal;
        if let Some(opp) = faces
            .iter_mut()
            .find(|o| o.value == 0 && dot(o.normal, normal) < -0.999)
        {
            opp.value = sum.saturating_sub(val);
        }
    }

    let mut vertices = Vec::new();
    let mut indices = Vec::new();
    for f in &faces {
        let count = f.corners.len();
        let mut mid = [0.0f32; 3];
        for c in &f.corners {
            mid[0] += c[0] / count as f32;
            mid[1] += c[1] / count as f32;
            mid[2] += c[2] / count as f32;
        }
        let right = cross(f.up, f.normal);
        let max_r = f
            .corners
            .iter()
            .map(|&c| vlen(sub(c, mid)))
            .fold(1e-4_f32, f32::max);
        let tile = if tens {
            f.value.min(9)
        } else {
            f.value.min(20)
        };
        let base = vertices.len() as u16;
        for &c in &f.corners {
            let d = sub(c, mid);
            let u = 0.5 + (dot(d, right) / max_r) * 0.42;
            let v = 0.5 - (dot(d, f.up) / max_r) * 0.42;
            vertices.push(DieVertex {
                pos: c,
                normal: f.normal,
                uv: tile_uv(tile, u, v),
                color,
            });
        }
        for k in 1..(count as u16 - 1) {
            indices.extend_from_slice(&[base, base + k, base + k + 1]);
        }
    }
    DieMesh { vertices, indices }
}

fn sized(mut pts: Vec<[f32; 3]>, r: f32) -> Vec<[f32; 3]> {
    let max_l = pts.iter().map(|&p| vlen(p)).fold(1e-5_f32, f32::max);
    let k = r / max_l;
    for p in &mut pts {
        p[0] *= k;
        p[1] *= k;
        p[2] *= k;
    }
    pts
}

fn d4_points() -> Vec<[f32; 3]> {
    sized(
        vec![
            [1.0, 1.0, 1.0],
            [1.0, -1.0, -1.0],
            [-1.0, 1.0, -1.0],
            [-1.0, -1.0, 1.0],
        ],
        0.2,
    )
}

fn d8_points() -> Vec<[f32; 3]> {
    sized(
        vec![
            [1.0, 0.0, 0.0],
            [-1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.0, -1.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.0, 0.0, -1.0],
        ],
        0.18,
    )
}

fn d10_points() -> Vec<[f32; 3]> {
    let tip = (1.0 - (PI / 5.0).cos()) / (1.0 + (PI / 5.0).cos());
    let mut pts = vec![[0.0, 1.0, 0.0], [0.0, -1.0, 0.0]];
    for i in 0..10 {
        let a = i as f32 * PI / 5.0;
        pts.push([a.cos(), if i % 2 == 1 { tip } else { -tip }, a.sin()]);
    }
    sized(pts, 0.19)
}

fn d12_points() -> Vec<[f32; 3]> {
    let g = (1.0 + 5.0_f32.sqrt()) * 0.5;
    let mut pts = Vec::with_capacity(20);
    for a in [-1.0_f32, 1.0] {
        for b in [-1.0_f32, 1.0] {
            pts.push([a, b, 1.0]);
            pts.push([a, b, -1.0]);
            pts.push([0.0, a / g, b * g]);
            pts.push([a / g, b * g, 0.0]);
            pts.push([a * g, 0.0, b / g]);
        }
    }
    sized(pts, 0.185)
}

fn d20_points() -> Vec<[f32; 3]> {
    let g = (1.0 + 5.0_f32.sqrt()) * 0.5;
    let mut pts = Vec::with_capacity(12);
    for a in [-1.0_f32, 1.0] {
        for b in [-g, g] {
            pts.push([0.0, a, b]);
            pts.push([a, b, 0.0]);
            pts.push([b, 0.0, a]);
        }
    }
    sized(pts, 0.19)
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

fn vlen(a: [f32; 3]) -> f32 {
    dot(a, a).sqrt()
}

fn normalize(a: [f32; 3]) -> [f32; 3] {
    let l = vlen(a);
    if l > 1e-6 {
        [a[0] / l, a[1] / l, a[2] / l]
    } else {
        [0.0, 1.0, 0.0]
    }
}

// ---- CPU-rendered 512x512 RGBA atlas for crisp pips, numerals, and coin faces ----

fn build_die_atlas_rgba() -> Vec<u8> {
    let size = DIE_ATLAS_SIZE as usize;
    let mut buf = vec![255u8; size * size * 4];
    // Start transparent/white background so vertex colors tint numerals & faces cleanly.
    for px in buf.chunks_exact_mut(4) {
        px[0] = 255;
        px[1] = 255;
        px[2] = 255;
        px[3] = 255;
    }

    // Tiles 0..=20: crisp numerals (underline on 6 and 9).
    for n in 0..=20u32 {
        let s = n.to_string();
        draw_tile_text(&mut buf, n, &s, [18, 20, 26, 255], [255, 255, 255, 255], n == 6 || n == 9);
    }

    // Tiles 21..=26: D6 pip faces 1..=6.
    for face in 1..=6u32 {
        draw_pip_tile(&mut buf, TILE_PIP_BASE + face - 1, face);
    }

    // Coin faces: H (heads) and T (tails) with circular border.
    draw_coin_tile(&mut buf, TILE_COIN_HEADS, 'H', [138, 93, 12, 255]);
    draw_coin_tile(&mut buf, TILE_COIN_TAILS, 'T', [92, 98, 112, 255]);

    buf
}

fn put_px(buf: &mut [u8], x: i32, y: i32, rgba: [u8; 4]) {
    if x < 0 || y < 0 || x >= DIE_ATLAS_SIZE as i32 || y >= DIE_ATLAS_SIZE as i32 {
        return;
    }
    let idx = ((y as usize * DIE_ATLAS_SIZE as usize) + x as usize) * 4;
    buf[idx..idx + 4].copy_from_slice(&rgba);
}

fn tile_origin(tile: u32) -> (i32, i32) {
    (
        ((tile % ATLAS_COLS) * TILE_SIZE) as i32,
        ((tile / ATLAS_COLS) * TILE_SIZE) as i32,
    )
}

fn fill_tile(buf: &mut [u8], tile: u32, bg: [u8; 4]) {
    let (ox, oy) = tile_origin(tile);
    for y in 0..TILE_SIZE as i32 {
        for x in 0..TILE_SIZE as i32 {
            put_px(buf, ox + x, oy + y, bg);
        }
    }
}

fn draw_circle(buf: &mut [u8], cx: i32, cy: i32, r: i32, color: [u8; 4]) {
    let r2 = r * r;
    for dy in -r..=r {
        for dx in -r..=r {
            if dx * dx + dy * dy <= r2 {
                put_px(buf, cx + dx, cy + dy, color);
            }
        }
    }
}

fn draw_pip_tile(buf: &mut [u8], tile: u32, face: u32) {
    let (ox, oy) = tile_origin(tile);
    fill_tile(buf, tile, [252, 251, 248, 255]);
    let pip_color = if face == 1 { [200, 38, 28, 255] } else { [34, 36, 44, 255] };
    let r = if face == 1 { 9 } else { 6 };
    let pts: &[(i32, i32)] = match face {
        1 => &[(32, 32)],
        2 => &[(18, 18), (46, 46)],
        3 => &[(18, 18), (32, 32), (46, 46)],
        4 => &[(18, 18), (46, 18), (18, 46), (46, 46)],
        5 => &[(18, 18), (46, 18), (32, 32), (18, 46), (46, 46)],
        6 => &[(18, 16), (46, 16), (18, 32), (46, 32), (18, 48), (46, 48)],
        _ => &[(32, 32)],
    };
    for &(px, py) in pts {
        draw_circle(buf, ox + px, oy + py, r, pip_color);
    }
}

fn draw_coin_tile(buf: &mut [u8], tile: u32, ch: char, ink: [u8; 4]) {
    let (ox, oy) = tile_origin(tile);
    fill_tile(buf, tile, [255, 255, 255, 255]);
    for y in 0..TILE_SIZE as i32 {
        for x in 0..TILE_SIZE as i32 {
            let d = (((x - 32).pow(2) + (y - 32).pow(2)) as f32).sqrt();
            if d > 23.0 && d < 27.5 {
                put_px(buf, ox + x, oy + y, ink);
            }
        }
    }
    let glyph = glyph_5x7(ch);
    let scale = 4;
    let sx = ox + (64 - 5 * scale) / 2;
    let sy = oy + (64 - 7 * scale) / 2;
    blit_glyph(buf, sx, sy, &glyph, scale, ink);
}

fn draw_tile_text(
    buf: &mut [u8],
    tile: u32,
    text: &str,
    bg: [u8; 4],
    fg: [u8; 4],
    underline: bool,
) {
    let (ox, oy) = tile_origin(tile);
    // Keep white background multiplied by die vertex color; invert ink into dark band if needed.
    fill_tile(buf, tile, [255, 255, 255, 255]);
    let _ = bg;
    let chars: Vec<char> = text.chars().collect();
    let scale = if chars.len() >= 2 { 3 } else { 4 };
    let glyph_w = 5 * scale;
    let spacing = scale;
    let total_w = chars.len() as i32 * glyph_w + (chars.len().saturating_sub(1) as i32) * spacing;
    let start_x = ox + (TILE_SIZE as i32 - total_w) / 2;
    let start_y = oy + (TILE_SIZE as i32 - 7 * scale) / 2 - if underline { 2 } else { 0 };
    for (i, ch) in chars.iter().enumerate() {
        let g = glyph_5x7(*ch);
        // Dark ink renders crisp against lightened die color; keep high contrast.
        blit_glyph(buf, start_x + i as i32 * (glyph_w + spacing), start_y, &g, scale, [26, 26, 30, 255]);
    }
    let _ = fg;
    if underline {
        for y in (start_y + 7 * scale + 3)..(start_y + 7 * scale + 6) {
            for x in start_x..(start_x + total_w) {
                put_px(buf, x, y, [26, 26, 30, 255]);
            }
        }
    }
}

fn blit_glyph(buf: &mut [u8], sx: i32, sy: i32, glyph: &[u8; 7], scale: i32, color: [u8; 4]) {
    for (row, &bits) in glyph.iter().enumerate() {
        for col in 0..5 {
            if (bits >> (4 - col)) & 1 == 1 {
                for dy in 0..scale {
                    for dx in 0..scale {
                        put_px(buf, sx + col * scale + dx, sy + row as i32 * scale + dy, color);
                    }
                }
            }
        }
    }
}

fn glyph_5x7(ch: char) -> [u8; 7] {
    match ch {
        '0' => [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
        '1' => [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        '2' => [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
        '3' => [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
        '4' => [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
        '5' => [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
        '6' => [0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110],
        '7' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
        '8' => [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
        '9' => [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
        'H' => [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        'T' => [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
        _ => [0; 7],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_die_kinds_produce_valid_geometry() {
        for kind in ["d4", "d6", "d3", "d8", "d10", "tens", "d12", "d20", "coin", "any"] {
            let mesh = build_die_mesh(kind);
            assert!(!mesh.vertices.is_empty(), "{kind} vertices empty");
            assert!(!mesh.indices.is_empty(), "{kind} indices empty");
            assert_eq!(mesh.indices.len() % 3, 0, "{kind} non-triangle index count");
            for v in &mesh.vertices {
                assert!(v.pos.iter().all(|x| x.is_finite()), "{kind} non-finite pos");
                let nl = vlen(v.normal);
                assert!((nl - 1.0).abs() < 1e-2, "{kind} non-unit normal len={nl}");
                assert!(v.uv[0] >= 0.0 && v.uv[0] <= 1.0);
                assert!(v.uv[1] >= 0.0 && v.uv[1] <= 1.0);
            }
            for &idx in &mesh.indices {
                assert!((idx as usize) < mesh.vertices.len(), "{kind} index out of bounds");
            }
        }
    }

    #[test]
    fn atlas_has_expected_rgba_size() {
        let rgba = build_die_atlas_rgba();
        assert_eq!(rgba.len(), (DIE_ATLAS_SIZE * DIE_ATLAS_SIZE * 4) as usize);
    }
}
