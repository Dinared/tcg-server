use std::collections::HashMap;
use std::io::Cursor;

use bytemuck::{Pod, Zeroable};
use image::codecs::gif::GifDecoder;
use image::{AnimationDecoder, RgbaImage};
use wgpu::util::DeviceExt;

pub const OPAQUE: u8 = 128;
const PLUMP: f32 = 0.75;
const ROUND: f32 = 0.62;
const SHADE_TOP: f32 = 1.0;
const SHADE_SIDE: f32 = 0.74;
const SHADE_UNDER: f32 = 0.5;
const DIM: f32 = 0.06;
const CELLS: usize = 256;
const PACE: u32 = 3;
const SPARE_SPRITES: usize = 64;
const MOST_GIF_PIXELS: usize = 8_000_000;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct SpriteVertex {
    pub pos: [f32; 3],
    pub uv: [f32; 2],
    pub shade: f32,
}

#[derive(Clone, Debug)]
pub struct SpriteFrameCpu {
    pub rgba: Vec<u8>,
    pub vertices: Vec<SpriteVertex>,
    pub indices: Vec<u32>,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Debug)]
pub struct DecodedSprite {
    pub width: u32,
    pub height: u32,
    pub box_bounds: [u32; 4], // left, top, right, bottom
    pub frames: Vec<SpriteFrameCpu>,
    pub timeline: Vec<(usize, u32)>, // (unique_frame_idx, end_ms)
    pub total_ms: u32,
}

pub fn opaque_box(rgba: &[u8], width: usize, height: usize) -> Option<[u32; 4]> {
    let mut left = width;
    let mut top = height;
    let mut right = 0usize;
    let mut bottom = 0usize;
    for y in 0..height {
        for x in 0..width {
            if rgba[(y * width + x) * 4 + 3] >= OPAQUE {
                left = left.min(x);
                right = right.max(x + 1);
                top = top.min(y);
                bottom = bottom.max(y + 1);
            }
        }
    }
    if right > left && bottom > top {
        Some([left as u32, top as u32, right as u32, bottom as u32])
    } else {
        None
    }
}

/// Pure-Rust port of `skinOf` from `client/src/solid.ts`.
pub fn skin_of(rgba: &[u8], width: usize, height: usize) -> Vec<u8> {
    let mut out = rgba.to_vec();
    let mut full = vec![0u8; width * height];
    for i in 0..(width * height) {
        if rgba[i * 4 + 3] >= OPAQUE {
            full[i] = 1;
        }
    }
    let step = width.max(height).div_ceil(CELLS).max(1);
    let iters = 2 * step + 1;
    for _ in 0..iters {
        let mut grown = Vec::new();
        for i in 0..full.len() {
            if full[i] != 0 {
                continue;
            }
            let x = i % width;
            let mut sum = [0u32; 3];
            let mut count = 0u32;
            let neighbors = [
                if x > 0 { Some(i - 1) } else { None },
                if x + 1 < width { Some(i + 1) } else { None },
                i.checked_sub(width),
                if i + width < full.len() { Some(i + width) } else { None },
            ];
            for n in neighbors.into_iter().flatten() {
                if full[n] != 0 {
                    sum[0] += out[n * 4] as u32;
                    sum[1] += out[n * 4 + 1] as u32;
                    sum[2] += out[n * 4 + 2] as u32;
                    count += 1;
                }
            }
            if count > 0 {
                out[i * 4] = (sum[0] / count) as u8;
                out[i * 4 + 1] = (sum[1] / count) as u8;
                out[i * 4 + 2] = (sum[2] / count) as u8;
                grown.push(i);
            }
        }
        if grown.is_empty() {
            break;
        }
        for i in grown {
            full[i] = 1;
        }
    }
    for i in (3..out.len()).step_by(4) {
        out[i] = 255;
    }
    out
}

/// Pure-Rust port of `solidOf` from `client/src/solid.ts`.
pub fn solid_of(rgba: &[u8], width: usize, height: usize, girth: f32) -> Option<(Vec<SpriteVertex>, Vec<u32>)> {
    let step = width.max(height).div_ceil(CELLS).max(1);
    let gw = width.div_ceil(step) + 2;
    let gh = height.div_ceil(step) + 2;
    let mut full = vec![0.0_f32; gw * gh];
    let inv_cell = 1.0 / (step * step) as f32;
    for y in 0..height {
        for x in 0..width {
            if rgba[(y * width + x) * 4 + 3] >= OPAQUE {
                full[(y / step + 1) * gw + (x / step + 1)] += inv_cell;
            }
        }
    }
    let mut inside = Vec::new();
    for (i, &v) in full.iter().enumerate() {
        if v >= 0.5 {
            inside.push(i);
        }
    }
    if inside.is_empty() {
        return None;
    }

    let mut skin = vec![0.0_f32; gw * gh];
    for _ in 0..70 {
        for &i in &inside {
            let avg = (skin[i - 1] + skin[i + 1] + skin[i - gw] + skin[i + gw] + 2.0) * 0.25;
            skin[i] += 1.8 * (avg - skin[i]);
        }
    }
    let wide = (girth / step as f32).max(1.0);
    let wide_sq = wide * wide;
    let mut layers = vec![-1i16; gw * gh];
    for &i in &inside {
        let deep = PLUMP * wide * (skin[i].max(0.0) / wide_sq).powf(ROUND);
        layers[i] = (deep - 0.5).round().max(0.0) as i16;
    }

    let mut vertices = Vec::with_capacity(inside.len() * 12);
    let mut indices = Vec::with_capacity(inside.len() * 18);
    let w_f = width as f32;
    let h_f = height as f32;
    let s_f = step as f32;

    let mut push_face = |i: usize, light: f32, corners: [[f32; 3]; 4]| {
        let n = vertices.len() as u32;
        let u = ((i % gw) as f32 - 0.5) * s_f / w_f;
        let v = ((i / gw) as f32 - 0.5) * s_f / h_f;
        let uc = u.clamp(0.0, 1.0);
        let vc = v.clamp(0.0, 1.0);
        for [cx, cy, cz] in corners {
            vertices.push(SpriteVertex {
                pos: [
                    (cx - 1.0) * s_f / w_f - 0.5,
                    1.0 - (cy - 1.0) * s_f / h_f,
                    cz * s_f / w_f,
                ],
                uv: [uc, vc],
                shade: light,
            });
        }
        indices.extend_from_slice(&[n, n + 1, n + 2, n, n + 2, n + 3]);
    };

    for &i in &inside {
        let l = (i % gw) as f32;
        let t = (i / gw) as f32;
        let r = l + 1.0;
        let b = t + 1.0;
        let n = layers[i];
        let f = n as f32 + 0.5;
        push_face(i, 1.0, [[l, b, f], [r, b, f], [r, t, f], [l, t, f]]);
        push_face(i, 1.0, [[r, b, -f], [l, b, -f], [l, t, -f], [r, t, -f]]);
        for k in -n..=n {
            let p = k as f32 - 0.5;
            let q = k as f32 + 0.5;
            let m = k.abs();
            let side_shade = |base_shade: f32| {
                if m == n {
                    1.0
                } else {
                    base_shade * (DIM + (1.0 - DIM) * (m as f32 / f))
                }
            };
            let pick_from = |by: isize| -> usize {
                let back_idx = (i as isize - by).clamp(0, (gw * gh - 1) as isize) as usize;
                let back2 = (i as isize - 2 * by).clamp(0, (gw * gh - 1) as isize) as usize;
                if m < n && layers[back_idx] > n {
                    if layers[back2] > n { back2 } else { back_idx }
                } else {
                    i
                }
            };
            let up_idx = i - gw;
            if layers[up_idx] < m {
                push_face(pick_from(-(gw as isize)), side_shade(SHADE_TOP), [[l, t, q], [r, t, q], [r, t, p], [l, t, p]]);
            }
            let dn_idx = i + gw;
            if layers[dn_idx] < m {
                push_face(pick_from(gw as isize), side_shade(SHADE_UNDER), [[l, b, p], [r, b, p], [r, b, q], [l, b, q]]);
            }
            let lf_idx = i - 1;
            if layers[lf_idx] < m {
                push_face(pick_from(-1), side_shade(SHADE_SIDE), [[l, b, p], [l, b, q], [l, t, q], [l, t, p]]);
            }
            let rt_idx = i + 1;
            if layers[rt_idx] < m {
                push_face(pick_from(1), side_shade(SHADE_SIDE), [[r, b, q], [r, b, p], [r, t, p], [r, t, q]]);
            }
        }
    }

    Some((vertices, indices))
}

pub fn decode_sprite_bytes(bytes: &[u8]) -> Option<DecodedSprite> {
    let is_gif = bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a");
    let raw_frames: Vec<(RgbaImage, u32)> = if is_gif {
        let decoder = GifDecoder::new(Cursor::new(bytes)).ok()?;
        let mut out = Vec::new();
        let mut px_total = 0usize;
        for res in decoder.into_frames() {
            let Ok(frame) = res else {
                break;
            };
            let (num, den) = frame.delay().numer_denom_ms();
            let raw_ms = if den > 0 { num / den } else { 100 };
            let ms = if raw_ms < 20 { 100 } else { raw_ms };
            let buf = frame.into_buffer();
            let frame_px = (buf.width() as usize).saturating_mul(buf.height() as usize);
            if !out.is_empty() && px_total.saturating_add(frame_px) > MOST_GIF_PIXELS {
                break;
            }
            px_total = px_total.saturating_add(frame_px);
            out.push((buf, ms * PACE));
        }
        if out.is_empty() {
            return None;
        }
        out
    } else {
        let img = image::load_from_memory(bytes).ok()?.to_rgba8();
        vec![(img, 0)]
    };

    let width = raw_frames[0].0.width();
    let height = raw_frames[0].0.height();
    if width == 0 || height == 0 {
        return None;
    }

    let mut box_bounds = [width, height, 0u32, 0u32];
    for (img, _) in &raw_frames {
        if let Some(b) = opaque_box(img.as_raw(), img.width() as usize, img.height() as usize) {
            box_bounds[0] = box_bounds[0].min(b[0]);
            box_bounds[1] = box_bounds[1].min(b[1]);
            box_bounds[2] = box_bounds[2].max(b[2]);
            box_bounds[3] = box_bounds[3].max(b[3]);
        }
    }
    if box_bounds[2] <= box_bounds[0] || box_bounds[3] <= box_bounds[1] {
        return None;
    }

    let girth = (box_bounds[2] - box_bounds[0]) as f32 * 0.5;
    let mut frames: Vec<SpriteFrameCpu> = Vec::new();
    let mut unique_raw: Vec<Vec<u8>> = Vec::new();
    let mut timeline: Vec<(usize, u32)> = Vec::with_capacity(raw_frames.len());
    let mut total_ms = 0u32;
    for (img, dur) in raw_frames {
        let raw = img.as_raw();
        let unique_idx = if let Some(existing) = unique_raw.iter().position(|prev| prev.as_slice() == raw) {
            existing
        } else {
            let w = img.width() as usize;
            let h = img.height() as usize;
            let Some((vertices, indices)) = solid_of(raw, w, h, girth) else {
                continue;
            };
            let rgba = skin_of(raw, w, h);
            let idx = frames.len();
            unique_raw.push(raw.to_vec());
            frames.push(SpriteFrameCpu {
                rgba,
                vertices,
                indices,
                width: img.width(),
                height: img.height(),
            });
            idx
        };
        total_ms = total_ms.saturating_add(dur);
        timeline.push((unique_idx, total_ms));
    }
    if frames.is_empty() || timeline.is_empty() {
        return None;
    }
    Some(DecodedSprite {
        width,
        height,
        box_bounds,
        frames,
        timeline,
        total_ms,
    })
}

pub struct GpuSpriteFrame {
    pub _texture: wgpu::Texture,
    pub bind_group: wgpu::BindGroup,
    pub vertex_buffer: wgpu::Buffer,
    pub index_buffer: wgpu::Buffer,
    pub index_count: u32,
}

pub struct GpuSprite {
    pub width: u32,
    pub height: u32,
    pub box_bounds: [u32; 4],
    pub total_ms: u32,
    pub frames: Vec<GpuSpriteFrame>,
    pub timeline: Vec<(usize, u32)>,
    pub last_used_frame: u64,
}

impl GpuSprite {
    pub fn frame_at(&self, time_ms: u32) -> &GpuSpriteFrame {
        if self.timeline.len() < 2 || self.total_ms == 0 {
            return &self.frames[self.timeline.first().map_or(0, |&(idx, _)| idx)];
        }
        let t = time_ms % self.total_ms;
        let idx = self
            .timeline
            .iter()
            .find(|&&(_, end_ms)| end_ms > t)
            .map_or(self.timeline[0].0, |&(u, _)| u);
        &self.frames[idx]
    }
}

pub struct SpriteCache {
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    entries: HashMap<String, GpuSprite>,
}

impl SpriteCache {
    pub fn new(device: &wgpu::Device, layout: wgpu::BindGroupLayout) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sprite voxel sampler"),
            mag_filter: wgpu::FilterMode::Nearest,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        Self {
            layout,
            sampler,
            entries: HashMap::new(),
        }
    }

    pub fn contains(&self, url: &str) -> bool {
        self.entries.contains_key(url)
    }

    pub fn get(&mut self, url: &str, frame_index: u64) -> Option<&GpuSprite> {
        let s = self.entries.get_mut(url)?;
        s.last_used_frame = frame_index;
        Some(s)
    }

    pub fn peek(&self, url: &str) -> Option<&GpuSprite> {
        self.entries.get(url)
    }

    pub fn insert(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, url: String, decoded: DecodedSprite, frame_index: u64) {
        if self.entries.len() >= SPARE_SPRITES
            && let Some(victim) = self
                .entries
                .iter()
                .min_by_key(|(_, s)| s.last_used_frame)
                .map(|(k, _)| k.clone())
        {
            self.entries.remove(&victim);
        }
        let mut gpu_frames = Vec::with_capacity(decoded.frames.len());
        for f in decoded.frames {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("sprite voxel texture"),
                size: wgpu::Extent3d {
                    width: f.width,
                    height: f.height,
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
                &f.rgba,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(f.width * 4),
                    rows_per_image: Some(f.height),
                },
                wgpu::Extent3d {
                    width: f.width,
                    height: f.height,
                    depth_or_array_layers: 1,
                },
            );
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sprite voxel bind group"),
                layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                ],
            });
            let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sprite voxel vertices"),
                contents: bytemuck::cast_slice(&f.vertices),
                usage: wgpu::BufferUsages::VERTEX,
            });
            let index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sprite voxel indices"),
                contents: bytemuck::cast_slice(&f.indices),
                usage: wgpu::BufferUsages::INDEX,
            });
            gpu_frames.push(GpuSpriteFrame {
                _texture: tex,
                bind_group,
                vertex_buffer,
                index_buffer,
                index_count: f.indices.len() as u32,
            });
        }
        self.entries.insert(
            url,
            GpuSprite {
                width: decoded.width,
                height: decoded.height,
                box_bounds: decoded.box_bounds,
                total_ms: decoded.total_ms,
                frames: gpu_frames,
                timeline: decoded.timeline,
                last_used_frame: frame_index,
            },
        );
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }

    pub fn retain_active(&mut self, active_urls: &std::collections::HashSet<String>) {
        self.entries.retain(|k, _| active_urls.contains(k));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_voxel_geometry_and_dilated_skin() {
        let (w, h) = (8usize, 8usize);
        let mut rgba = vec![0u8; w * h * 4];
        for y in 2..6 {
            for x in 2..6 {
                let idx = (y * w + x) * 4;
                rgba[idx] = 220;
                rgba[idx + 1] = 80;
                rgba[idx + 2] = 40;
                rgba[idx + 3] = 255;
            }
        }
        let b = opaque_box(&rgba, w, h).expect("opaque box");
        assert_eq!(b, [2, 2, 6, 6]);

        let skin = skin_of(&rgba, w, h);
        assert!(skin.chunks_exact(4).all(|p| p[3] == 255));
        assert_eq!(skin[(1 * w + 3) * 4], 220);

        let (verts, idx) = solid_of(&rgba, w, h, 2.0).expect("solid_of");
        assert!(!verts.is_empty());
        assert_eq!(idx.len() % 3, 0);
        assert!(idx.iter().all(|&i| (i as usize) < verts.len()));
    }

    #[test]
    fn pixel_exact_voxels_for_sprites_up_to_256px_and_downsamples_above() {
        let count_face_dirs = |verts: &[SpriteVertex], indices: &[u32]| -> (usize, usize, f32) {
            let mut front = 0usize;
            let mut back = 0usize;
            let mut max_z = 0.0_f32;
            for tri in indices.chunks_exact(6) {
                let p0 = verts[tri[0] as usize].pos;
                let p1 = verts[tri[1] as usize].pos;
                let p2 = verts[tri[2] as usize].pos;
                let e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
                let e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
                let nz = e1[0] * e2[1] - e1[1] * e2[0];
                if nz > 1e-9 {
                    front += 1;
                } else if nz < -1e-9 {
                    back += 1;
                }
                for &vi in tri {
                    max_z = max_z.max(verts[vi as usize].pos[2].abs());
                }
            }
            (front, back, max_z)
        };

        for &(size, cx, cy) in &[(8usize, 4usize, 4usize), (48, 24, 24), (200, 100, 100)] {
            let mut rgba = vec![0u8; size * size * 4];
            let r = (size / 4).max(2) as f32;
            let mut opaque = 0usize;
            for y in 0..size {
                for x in 0..size {
                    if ((x as f32 - cx as f32).hypot(y as f32 - cy as f32)) < r {
                        let idx = (y * size + x) * 4;
                        rgba[idx] = 200;
                        rgba[idx + 1] = 120;
                        rgba[idx + 2] = 60;
                        rgba[idx + 3] = 255;
                        opaque += 1;
                    }
                }
            }
            let (verts, indices) = solid_of(&rgba, size, size, r).expect("solid_of");
            let (front, back, _) = count_face_dirs(&verts, &indices);
            assert_eq!(front, opaque, "size={size}: expected 1 front face per opaque pixel");
            assert_eq!(back, opaque, "size={size}: expected 1 back face per opaque pixel");

            // Check that UVs sit on exact texel centers ((x + 0.5) / w, (y + 0.5) / h).
            for v in &verts {
                let tx = v.uv[0] * size as f32;
                let ty = v.uv[1] * size as f32;
                assert!((tx.fract() - 0.5).abs() < 1e-3, "size={size} uv.x={}", v.uv[0]);
                assert!((ty.fract() - 0.5).abs() < 1e-3, "size={size} uv.y={}", v.uv[1]);
            }
        }

        // Plump 64x64 disc (r=28) must exceed the old 10-layer cap.
        let mut big_disc = vec![0u8; 64 * 64 * 4];
        for y in 0..64usize {
            for x in 0..64usize {
                if ((x as f32 - 31.5).hypot(y as f32 - 31.5)) < 28.0 {
                    let i = (y * 64 + x) * 4;
                    big_disc[i..i + 4].copy_from_slice(&[200, 100, 50, 255]);
                }
            }
        }
        let (verts, indices) = solid_of(&big_disc, 64, 64, 28.0).expect("big disc");
        let (_, _, max_z) = count_face_dirs(&verts, &indices);
        assert!(max_z * 64.0 > 10.5, "expected >10 layers on r=28 disc, got max_z_cubes={}", max_z * 64.0);

        // 400x400 image must downsample with step = div_ceil(256) = 2.
        let mut large = vec![0u8; 400 * 400 * 4];
        let mut opaque_large = 0usize;
        for y in 100..300usize {
            for x in 100..300usize {
                let i = (y * 400 + x) * 4;
                large[i..i + 4].copy_from_slice(&[200, 100, 50, 255]);
                opaque_large += 1;
            }
        }
        let (l_verts, l_idx) = solid_of(&large, 400, 400, 100.0).expect("large");
        let (l_front, l_back, _) = count_face_dirs(&l_verts, &l_idx);
        assert_eq!(l_front, opaque_large / 4);
        assert_eq!(l_back, opaque_large / 4);
    }

    #[test]
    fn decode_sprite_bytes_deduplicates_identical_gif_frames() {
        use image::Frame;
        use image::codecs::gif::GifEncoder;

        let mut img_a = RgbaImage::new(8, 8);
        for y in 2..6 {
            for x in 2..6 {
                img_a.put_pixel(x, y, image::Rgba([200, 80, 40, 255]));
            }
        }
        let mut img_b = img_a.clone();
        img_b.put_pixel(3, 3, image::Rgba([40, 200, 80, 255]));

        let mut gif_bytes = Vec::new();
        {
            let mut enc = GifEncoder::new(&mut gif_bytes);
            enc.encode_frame(Frame::from_parts(img_a.clone(), 0, 0, image::Delay::from_numer_denom_ms(10, 1))).unwrap();
            enc.encode_frame(Frame::from_parts(img_a, 0, 0, image::Delay::from_numer_denom_ms(50, 1))).unwrap();
            enc.encode_frame(Frame::from_parts(img_b, 0, 0, image::Delay::from_numer_denom_ms(50, 1))).unwrap();
        }
        let decoded = decode_sprite_bytes(&gif_bytes).expect("decode gif");
        assert_eq!(decoded.frames.len(), 2, "identical frames must share one mesh/texture");
        assert_eq!(decoded.timeline.len(), 3);
        assert_eq!(decoded.timeline[0].0, 0);
        assert_eq!(decoded.timeline[1].0, 0);
        assert_eq!(decoded.timeline[2].0, 1);
        // First frame delay <20ms must default to 100ms * PACE (300ms).
        assert_eq!(decoded.timeline[0].1, 100 * PACE);
        assert_eq!(decoded.timeline[1].1, (100 + 50) * PACE);
        assert_eq!(decoded.timeline[2].1, (100 + 50 + 50) * PACE);
    }
}
