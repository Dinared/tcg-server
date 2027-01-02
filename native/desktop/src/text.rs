use std::collections::HashMap;

use crate::scene::parse_hex_color;

const MAX_DYNAMIC_TEXTURES: usize = 128;

#[allow(dead_code)]
pub struct DynamicTexEntry {
    pub _texture: wgpu::Texture,
    pub bind_group: wgpu::BindGroup,
    pub width: u32,
    pub height: u32,
    last_used_frame: u64,
}

/// Bounded LRU cache for procedurally rasterized UI/label RGBA textures.
pub struct DynamicTextureCache {
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    entries: HashMap<String, DynamicTexEntry>,
}

impl DynamicTextureCache {
    pub fn new(device: &wgpu::Device, layout: wgpu::BindGroupLayout) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("dynamic text sampler"),
            mag_filter: wgpu::FilterMode::Linear,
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

    pub fn get_or_insert(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        key: &str,
        frame_index: u64,
        build: impl FnOnce() -> (u32, u32, Vec<u8>),
    ) -> &wgpu::BindGroup {
        if !self.entries.contains_key(key) {
            if self.entries.len() >= MAX_DYNAMIC_TEXTURES
                && let Some(victim) = self
                    .entries
                    .iter()
                    .min_by_key(|(_, e)| e.last_used_frame)
                    .map(|(k, _)| k.clone())
            {
                self.entries.remove(&victim);
            }
            let (width, height, rgba) = build();
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("dynamic text texture"),
                size: wgpu::Extent3d {
                    width: width.max(1),
                    height: height.max(1),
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
                    texture: &texture,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &rgba,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(width.max(1) * 4),
                    rows_per_image: Some(height.max(1)),
                },
                wgpu::Extent3d {
                    width: width.max(1),
                    height: height.max(1),
                    depth_or_array_layers: 1,
                },
            );
            let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("dynamic text bind group"),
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
            self.entries.insert(
                key.to_owned(),
                DynamicTexEntry {
                    _texture: texture,
                    bind_group,
                    width,
                    height,
                    last_used_frame: frame_index,
                },
            );
        }
        let entry = self.entries.get_mut(key).expect("just inserted");
        entry.last_used_frame = frame_index;
        &entry.bind_group
    }

    #[allow(dead_code)]
    pub fn clear(&mut self) {
        self.entries.clear();
    }
}

struct Canvas {
    w: usize,
    h: usize,
    px: Vec<u8>,
}

impl Canvas {
    fn new(w: usize, h: usize, fill: [u8; 4]) -> Self {
        let mut px = Vec::with_capacity(w * h * 4);
        for _ in 0..(w * h) {
            px.extend_from_slice(&fill);
        }
        Self { w, h, px }
    }

    fn blend_px(&mut self, x: i32, y: i32, col: [u8; 4]) {
        if x < 0 || y < 0 || x >= self.w as i32 || y >= self.h as i32 {
            return;
        }
        let idx = (y as usize * self.w + x as usize) * 4;
        let sa = col[3] as f32 / 255.0;
        let da = self.px[idx + 3] as f32 / 255.0;
        let oa = sa + da * (1.0 - sa);
        if oa <= 1e-4 {
            return;
        }
        for c in 0..3 {
            let s = col[c] as f32;
            let d = self.px[idx + c] as f32;
            self.px[idx + c] = ((s * sa + d * da * (1.0 - sa)) / oa).clamp(0.0, 255.0) as u8;
        }
        self.px[idx + 3] = (oa * 255.0).clamp(0.0, 255.0) as u8;
    }

    fn fill_rounded_rect(&mut self, x: f32, y: f32, w: f32, h: f32, r: f32, col: [u8; 4]) {
        let r = r.min(w * 0.5).min(h * 0.5).max(0.0);
        let x0 = x.floor().max(0.0) as i32;
        let y0 = y.floor().max(0.0) as i32;
        let x1 = (x + w).ceil().min(self.w as f32) as i32;
        let y1 = (y + h).ceil().min(self.h as f32) as i32;
        let cx = x + w * 0.5;
        let cy = y + h * 0.5;
        let hx = w * 0.5 - r;
        let hy = h * 0.5 - r;
        for py in y0..y1 {
            for px in x0..x1 {
                let dx = (px as f32 + 0.5 - cx).abs() - hx;
                let dy = (py as f32 + 0.5 - cy).abs() - hy;
                let d = dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - r;
                if d < 0.75 {
                    let cov = (0.5 - d).clamp(0.0, 1.0);
                    let mut c = col;
                    c[3] = (c[3] as f32 * cov) as u8;
                    self.blend_px(px, py, c);
                }
            }
        }
    }

    fn stroke_rounded_rect(&mut self, x: f32, y: f32, w: f32, h: f32, r: f32, width: f32, col: [u8; 4]) {
        let r = r.min(w * 0.5).min(h * 0.5).max(0.0);
        let x0 = (x - width).floor().max(0.0) as i32;
        let y0 = (y - width).floor().max(0.0) as i32;
        let x1 = (x + w + width).ceil().min(self.w as f32) as i32;
        let y1 = (y + h + width).ceil().min(self.h as f32) as i32;
        let cx = x + w * 0.5;
        let cy = y + h * 0.5;
        let hx = w * 0.5 - r;
        let hy = h * 0.5 - r;
        let half_w = width * 0.5;
        for py in y0..y1 {
            for px in x0..x1 {
                let dx = (px as f32 + 0.5 - cx).abs() - hx;
                let dy = (py as f32 + 0.5 - cy).abs() - hy;
                let d = (dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - r).abs() - half_w;
                if d < 0.75 {
                    let cov = (0.5 - d).clamp(0.0, 1.0);
                    let mut c = col;
                    c[3] = (c[3] as f32 * cov) as u8;
                    self.blend_px(px, py, c);
                }
            }
        }
    }

    fn stroke_segment(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, radius: f32, col: [u8; 4]) {
        let min_x = (x0.min(x1) - radius - 1.0).floor().max(0.0) as i32;
        let max_x = (x0.max(x1) + radius + 1.0).ceil().min(self.w as f32) as i32;
        let min_y = (y0.min(y1) - radius - 1.0).floor().max(0.0) as i32;
        let max_y = (y0.max(y1) + radius + 1.0).ceil().min(self.h as f32) as i32;
        let dx = x1 - x0;
        let dy = y1 - y0;
        let len_sq = dx * dx + dy * dy;
        for py in min_y..max_y {
            for px in min_x..max_x {
                let fx = px as f32 + 0.5;
                let fy = py as f32 + 0.5;
                let t = if len_sq > 1e-6 {
                    (((fx - x0) * dx + (fy - y0) * dy) / len_sq).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                let dist = (fx - (x0 + dx * t)).hypot(fy - (y0 + dy * t));
                if dist < radius + 0.75 {
                    let cov = (radius + 0.5 - dist).clamp(0.0, 1.0);
                    let mut c = col;
                    c[3] = (c[3] as f32 * cov) as u8;
                    self.blend_px(px, py, c);
                }
            }
        }
    }

    fn draw_polyline(&mut self, pts: &[(f32, f32)], radius: f32, col: [u8; 4]) {
        for pair in pts.windows(2) {
            self.stroke_segment(pair[0].0, pair[0].1, pair[1].0, pair[1].1, radius, col);
        }
    }
}

fn rgba_from_hex(hex: &str, alpha: u8) -> [u8; 4] {
    if let Some([r, g, b, _]) = parse_hex_color(hex) {
        [(r * 255.0) as u8, (g * 255.0) as u8, (b * 255.0) as u8, alpha]
    } else {
        [70, 80, 107, alpha]
    }
}

/// Vector stroke glyphs matching `paper.ts` plus clean ASCII coverage for names/notes.
fn char_strokes(ch: char) -> (f32, &'static [&'static [(f32, f32)]]) {
    match ch.to_ascii_uppercase() {
        '0' => (0.60, &[&[(0.55, 0.03), (0.15, 0.2), (0.05, 0.6), (0.35, 0.97), (0.8, 0.8), (0.95, 0.35), (0.6, 0.02), (0.38, 0.08)]]),
        '1' => (0.38, &[&[(0.12, 0.28), (0.6, 0.02), (0.55, 0.5), (0.6, 0.98)], &[(0.2, 0.98), (0.88, 0.98)]]),
        '2' => (0.60, &[&[(0.08, 0.25), (0.4, 0.0), (0.85, 0.2), (0.6, 0.6), (0.05, 0.96), (0.5, 0.94), (0.96, 0.96)]]),
        '3' => (0.56, &[&[(0.1, 0.12), (0.55, 0.0), (0.85, 0.22), (0.4, 0.46), (0.92, 0.66), (0.6, 1.0), (0.05, 0.88)]]),
        '4' => (0.60, &[&[(0.55, 0.0), (0.3, 0.35), (0.05, 0.64), (0.5, 0.62), (0.98, 0.6)], &[(0.72, 0.35), (0.68, 0.7), (0.72, 1.0)]]),
        '5' => (0.56, &[&[(0.92, 0.03), (0.5, 0.04), (0.2, 0.06), (0.12, 0.44), (0.6, 0.38), (0.95, 0.68), (0.55, 1.0), (0.05, 0.9)]]),
        '6' => (0.56, &[&[(0.8, 0.0), (0.3, 0.3), (0.06, 0.72), (0.45, 1.0), (0.92, 0.75), (0.55, 0.5), (0.12, 0.7)]]),
        '7' => (0.56, &[&[(0.05, 0.08), (0.5, 0.05), (0.95, 0.03), (0.6, 0.5), (0.42, 1.0)], &[(0.3, 0.52), (0.55, 0.5), (0.82, 0.48)]]),
        '8' => (0.58, &[&[(0.85, 0.16), (0.5, 0.0), (0.14, 0.2), (0.5, 0.46), (0.9, 0.76), (0.5, 1.0), (0.1, 0.78), (0.45, 0.48), (0.85, 0.2), (0.7, 0.04)]]),
        '9' => (0.56, &[&[(0.88, 0.22), (0.45, 0.0), (0.1, 0.3), (0.5, 0.52), (0.88, 0.24), (0.85, 0.6), (0.6, 1.0)]]),
        'A' => (0.62, &[&[(0.06, 0.98), (0.5, 0.04), (0.94, 0.98)], &[(0.22, 0.62), (0.78, 0.62)]]),
        'B' => (0.60, &[&[(0.12, 0.98), (0.12, 0.04), (0.68, 0.04), (0.88, 0.24), (0.68, 0.48), (0.12, 0.48)], &[(0.68, 0.48), (0.92, 0.72), (0.68, 0.98), (0.12, 0.98)]]),
        'C' => (0.58, &[&[(0.9, 0.22), (0.62, 0.04), (0.28, 0.08), (0.08, 0.5), (0.28, 0.92), (0.62, 0.96), (0.9, 0.78)]]),
        'D' => (0.60, &[&[(0.12, 0.98), (0.12, 0.04), (0.58, 0.04), (0.9, 0.32), (0.9, 0.7), (0.58, 0.98), (0.12, 0.98)]]),
        'E' => (0.54, &[&[(0.88, 0.04), (0.14, 0.04), (0.14, 0.98), (0.88, 0.98)], &[(0.14, 0.5), (0.74, 0.5)]]),
        'F' => (0.52, &[&[(0.88, 0.04), (0.14, 0.04), (0.14, 0.98)], &[(0.14, 0.5), (0.72, 0.5)]]),
        'G' => (0.62, &[&[(0.88, 0.22), (0.6, 0.04), (0.24, 0.1), (0.08, 0.5), (0.24, 0.92), (0.64, 0.96), (0.9, 0.72), (0.9, 0.52), (0.52, 0.52)]]),
        'H' => (0.62, &[&[(0.12, 0.04), (0.12, 0.98)], &[(0.86, 0.04), (0.86, 0.98)], &[(0.12, 0.5), (0.86, 0.5)]]),
        'I' => (0.34, &[&[(0.5, 0.04), (0.5, 0.98)], &[(0.2, 0.04), (0.8, 0.04)], &[(0.2, 0.98), (0.8, 0.98)]]),
        'J' => (0.52, &[&[(0.78, 0.04), (0.78, 0.74), (0.54, 0.98), (0.24, 0.94), (0.12, 0.76)]]),
        'K' => (0.58, &[&[(0.14, 0.04), (0.14, 0.98)], &[(0.88, 0.06), (0.16, 0.54), (0.9, 0.98)]]),
        'L' => (0.52, &[&[(0.16, 0.04), (0.16, 0.98), (0.9, 0.98)]]),
        'M' => (0.70, &[&[(0.08, 0.98), (0.08, 0.04), (0.5, 0.62), (0.92, 0.04), (0.92, 0.98)]]),
        'N' => (0.62, &[&[(0.12, 0.98), (0.12, 0.04), (0.88, 0.98), (0.88, 0.04)]]),
        'O' => (0.64, &[&[(0.5, 0.04), (0.16, 0.18), (0.08, 0.5), (0.16, 0.84), (0.5, 0.98), (0.84, 0.84), (0.92, 0.5), (0.84, 0.18), (0.5, 0.04)]]),
        'P' => (0.54, &[&[(0.16, 0.98), (0.16, 0.04), (0.68, 0.04), (0.92, 0.24), (0.68, 0.5), (0.16, 0.5)]]),
        'Q' => (0.64, &[&[(0.5, 0.04), (0.16, 0.18), (0.08, 0.5), (0.16, 0.84), (0.5, 0.98), (0.84, 0.84), (0.92, 0.5), (0.84, 0.18), (0.5, 0.04)], &[(0.6, 0.72), (0.96, 1.02)]]),
        'R' => (0.58, &[&[(0.14, 0.98), (0.14, 0.04), (0.66, 0.04), (0.9, 0.24), (0.66, 0.5), (0.14, 0.5)], &[(0.52, 0.5), (0.9, 0.98)]]),
        'S' => (0.56, &[&[(0.86, 0.18), (0.58, 0.04), (0.22, 0.1), (0.14, 0.34), (0.5, 0.48), (0.88, 0.66), (0.8, 0.9), (0.44, 0.98), (0.12, 0.82)]]),
        'T' => (0.56, &[&[(0.06, 0.04), (0.94, 0.04)], &[(0.5, 0.04), (0.5, 0.98)]]),
        'U' => (0.60, &[&[(0.12, 0.04), (0.12, 0.7), (0.3, 0.96), (0.7, 0.96), (0.88, 0.7), (0.88, 0.04)]]),
        'V' => (0.60, &[&[(0.08, 0.04), (0.5, 0.98), (0.92, 0.04)]]),
        'W' => (0.74, &[&[(0.04, 0.04), (0.26, 0.98), (0.5, 0.4), (0.74, 0.98), (0.96, 0.04)]]),
        'X' => (0.58, &[&[(0.1, 0.04), (0.9, 0.98)], &[(0.9, 0.04), (0.1, 0.98)]]),
        'Y' => (0.58, &[&[(0.08, 0.04), (0.5, 0.52), (0.92, 0.04)], &[(0.5, 0.52), (0.5, 0.98)]]),
        'Z' => (0.56, &[&[(0.1, 0.04), (0.9, 0.04), (0.1, 0.98), (0.9, 0.98)]]),
        '/' => (0.44, &[&[(0.84, 0.04), (0.16, 0.98)]]),
        '-' | '−' => (0.42, &[&[(0.1, 0.52), (0.9, 0.52)]]),
        '+' => (0.50, &[&[(0.08, 0.52), (0.92, 0.52)], &[(0.5, 0.22), (0.5, 0.82)]]),
        ':' => (0.28, &[&[(0.5, 0.28), (0.5, 0.34)], &[(0.5, 0.72), (0.5, 0.78)]]),
        '.' | '·' | '•' => (0.26, &[&[(0.5, 0.52), (0.5, 0.54)]]),
        ',' => (0.28, &[&[(0.55, 0.78), (0.35, 1.02)]]),
        '!' => (0.28, &[&[(0.5, 0.06), (0.5, 0.68)], &[(0.5, 0.9), (0.5, 0.96)]]),
        '?' => (0.52, &[&[(0.14, 0.22), (0.48, 0.04), (0.86, 0.22), (0.54, 0.5), (0.5, 0.68)], &[(0.5, 0.9), (0.5, 0.96)]]),
        '(' => (0.34, &[&[(0.72, 0.02), (0.36, 0.32), (0.36, 0.7), (0.72, 0.98)]]),
        ')' => (0.34, &[&[(0.28, 0.02), (0.64, 0.32), (0.64, 0.7), (0.28, 0.98)]]),
        ' ' | '\t' | '\n' => (0.32, &[]),
        _ => (0.44, &[&[(0.2, 0.25), (0.8, 0.25), (0.8, 0.78), (0.2, 0.78), (0.2, 0.25)]]),
    }
}

fn measure_text(text: &str, tall: f32, gap: f32) -> f32 {
    let mut chars = text.chars();
    let Some(first) = chars.next() else {
        return 0.0;
    };
    let mut w = char_strokes(first).0 * tall;
    for ch in chars {
        w += (gap + char_strokes(ch).0) * tall;
    }
    w
}

fn draw_text(
    canvas: &mut Canvas,
    text: &str,
    x: f32,
    y: f32,
    tall: f32,
    gap: f32,
    radius: f32,
    col: [u8; 4],
    handwritten: bool,
) {
    let mut cursor = x;
    let len = text.chars().count() as f32;
    for (i, ch) in text.chars().enumerate() {
        let (wf, strokes) = char_strokes(ch);
        let cw = wf * tall;
        let jitter_y = if handwritten {
            ((i as f32 * 2.4 + len).sin()) * tall * 0.04
        } else {
            0.0
        };
        for stroke in strokes {
            let pts: Vec<(f32, f32)> = stroke
                .iter()
                .map(|&(sx, sy)| (cursor + sx * cw, y + jitter_y + sy * tall))
                .collect();
            canvas.draw_polyline(&pts, radius, col);
            if handwritten {
                let pts2: Vec<(f32, f32)> = stroke
                    .iter()
                    .map(|&(sx, sy)| (cursor + (sx + 0.035) * cw, y + jitter_y + (sy + 0.021) * tall))
                    .collect();
                canvas.draw_polyline(&pts2, radius * 0.6, col);
            }
        }
        cursor += cw + gap * tall;
    }
}

fn draw_icon(canvas: &mut Canvas, kind: &str, x: f32, y: f32, tall: f32, radius: f32, col: [u8; 4]) {
    let (wide, strokes): (f32, &[&[(f32, f32)]]) = match kind {
        "poison" => (
            0.95,
            &[
                &[(0.32, 0.74), (0.06, 0.62), (0.02, 0.2), (0.5, 0.0), (0.98, 0.2), (0.96, 0.62), (0.68, 0.74), (0.7, 1.0), (0.3, 1.0), (0.32, 0.74)],
                &[(0.26, 0.42), (0.34, 0.3), (0.42, 0.42), (0.33, 0.52), (0.26, 0.42)],
                &[(0.6, 0.42), (0.68, 0.3), (0.76, 0.42), (0.67, 0.52), (0.6, 0.42)],
                &[(0.44, 0.84), (0.44, 0.98)],
                &[(0.57, 0.84), (0.57, 0.98)],
            ],
        ),
        "burn" => (
            0.80,
            &[
                &[(0.55, 0.0), (0.6, 0.3), (1.0, 0.5), (0.98, 0.96), (0.5, 1.0), (0.02, 0.96), (0.02, 0.5), (0.26, 0.4), (0.28, 0.2), (0.42, 0.34), (0.55, 0.0)],
                &[(0.52, 0.5), (0.74, 0.72), (0.5, 0.94), (0.28, 0.76), (0.52, 0.5)],
            ],
        ),
        "lock" => (
            0.75,
            &[
                &[(0.08, 0.46), (0.92, 0.46), (0.92, 0.98), (0.08, 0.98), (0.08, 0.46)],
                &[(0.24, 0.44), (0.22, 0.06), (0.5, 0.0), (0.78, 0.06), (0.76, 0.44)],
                &[(0.5, 0.64), (0.5, 0.82)],
            ],
        ),
        _ => return,
    };
    let w = wide * tall;
    for stroke in strokes {
        let pts: Vec<(f32, f32)> = stroke.iter().map(|&(sx, sy)| (x + sx * w, y + sy * tall)).collect();
        canvas.draw_polyline(&pts, radius, col);
    }
}

/// Dark rounded nameplate matching `client/src/figures.ts::write`.
pub fn render_nameplate_rgba(text: &str, border_hex: &str) -> (u32, u32, Vec<u8>) {
    let (w, h) = (512usize, 68usize);
    let mut c = Canvas::new(w, h, [0, 0, 0, 0]);
    let clean = text.trim();
    let tall = 26.0_f32;
    let gap = 0.14_f32;
    let raw_w = measure_text(clean, tall, gap);
    let scale = if raw_w > 430.0 { 430.0 / raw_w } else { 1.0 };
    let draw_tall = tall * scale;
    let drawn_w = raw_w * scale;
    let pill_w = (drawn_w + 54.0).clamp(110.0, 496.0);
    let left = (w as f32 - pill_w) * 0.5;
    c.fill_rounded_rect(left, 6.0, pill_w, 56.0, 22.0, [18, 21, 30, 225]);
    c.stroke_rounded_rect(left, 6.0, pill_w, 56.0, 22.0, 4.0, rgba_from_hex(border_hex, 255));
    draw_text(
        &mut c,
        clean,
        (w as f32 - drawn_w) * 0.5,
        (h as f32 - draw_tall) * 0.5,
        draw_tall,
        gap,
        (2.1 * scale).max(1.2),
        [255, 255, 255, 255],
        false,
    );
    (w as u32, h as u32, c.px)
}

/// Fallback portrait showing the player's seat number on cream paper (`figures.ts::maskPicture`).
pub fn render_seat_portrait_rgba(seat_num: usize) -> (u32, u32, Vec<u8>) {
    let (w, h) = (256usize, 256usize);
    let mut c = Canvas::new(w, h, [251, 248, 240, 255]);
    let label = (seat_num + 1).to_string();
    let tall = 128.0_f32;
    let text_w = measure_text(&label, tall, 0.14);
    draw_text(
        &mut c,
        &label,
        (w as f32 - text_w) * 0.5,
        (h as f32 - tall) * 0.5,
        tall,
        0.14,
        10.0,
        [70, 80, 107, 255],
        false,
    );
    (w as u32, h as u32, c.px)
}

/// Glass vitals badge under hologram art (`client/src/holograms.ts::label`).
pub fn render_vitals_badge_rgba(text: &str, hurt: bool) -> (u32, u32, Vec<u8>) {
    let (w, h) = (256usize, 72usize);
    let mut c = Canvas::new(w, h, [0, 0, 0, 0]);
    let tall = 40.0_f32;
    let gap = 0.13_f32;
    let raw_w = measure_text(text, tall, gap);
    let scale = if raw_w > 210.0 { 210.0 / raw_w } else { 1.0 };
    let draw_tall = tall * scale;
    let drawn_w = raw_w * scale;
    let pill_w = (drawn_w + 28.0).clamp(64.0, 248.0);
    let left = w as f32 - pill_w - 4.0;
    c.fill_rounded_rect(left, 4.0, pill_w, 64.0, 14.0, [4, 30, 48, 212]);
    c.stroke_rounded_rect(left, 4.0, pill_w, 64.0, 14.0, 3.5, [76, 196, 255, 255]);
    let ink = if hurt { [255, 154, 122, 255] } else { [255, 255, 255, 255] };
    draw_text(
        &mut c,
        text,
        left + (pill_w - drawn_w) * 0.5,
        (h as f32 - draw_tall) * 0.5,
        draw_tall,
        gap,
        (2.8 * scale).max(1.5),
        ink,
        false,
    );
    (w as u32, h as u32, c.px)
}

/// Lined cream paper note for hologram HP/PT tent (`paper.ts::sheet`).
pub fn render_paper_note_rgba(text: &str, hurt: bool) -> (u32, u32, Vec<u8>) {
    let (w, h) = (256usize, 128usize);
    let mut c = Canvas::new(w, h, [247, 242, 228, 255]);
    for y in (26..h).step_by(26) {
        c.stroke_segment(0.0, y as f32, w as f32, (y + 1) as f32, 1.0, [90, 130, 190, 72]);
    }
    let gap = 0.13_f32;
    let unit_w = measure_text(text, 1.0, gap).max(0.4);
    let tall = (h as f32 * 0.62).min(w as f32 * 0.84 / unit_w);
    let drawn_w = unit_w * tall;
    let ink = if hurt { [179, 38, 30, 255] } else { [29, 28, 34, 255] };
    draw_text(
        &mut c,
        text,
        (w as f32 - drawn_w) * 0.5,
        (h as f32 - tall) * 0.52,
        tall,
        gap,
        (tall * 0.068).max(1.5),
        ink,
        true,
    );
    (w as u32, h as u32, c.px)
}

/// Flat counter/condition scrap texture (`paper.ts::scrap`).
pub fn render_scrap_rgba(text: &str, draw: &str, tint_hex: &str, ink_hex: &str) -> (u32, u32, Vec<u8>) {
    let (w, h) = (128usize, 128usize);
    let mut c = Canvas::new(w, h, [247, 242, 228, 255]);
    let tint = rgba_from_hex(tint_hex, 78);
    c.fill_rounded_rect(0.0, 0.0, w as f32, h as f32, 0.0, tint);
    let ink = rgba_from_hex(ink_hex, 255);
    let has_draw = !draw.is_empty();
    let has_text = !text.is_empty();
    if has_draw {
        let tall = if has_text { h as f32 * 0.50 } else { h as f32 * 0.64 };
        let x = if has_text { 10.0 } else { (w as f32 - tall * 0.82) * 0.5 };
        draw_icon(&mut c, draw, x, (h as f32 - tall) * 0.5, tall, (tall * 0.045).max(1.4), ink);
    }
    if has_text {
        let gap = 0.13_f32;
        let box_w: f32 = if has_draw { 48.0 } else { 108.0 };
        let box_h: f32 = if has_draw { 56.0 } else { 82.0 };
        let unit_w = measure_text(text, 1.0, gap).max(0.35);
        let tall = box_h.min(box_w / unit_w);
        let drawn_w = unit_w * tall;
        let x0 = if has_draw { 68.0 + (box_w - drawn_w) * 0.5 } else { (w as f32 - drawn_w) * 0.5 };
        let y0 = if has_draw { 56.0 + (box_h - tall) * 0.5 } else { (h as f32 - tall) * 0.5 };
        draw_text(&mut c, text, x0, y0, tall, gap, (tall * 0.072).max(1.4), ink, true);
    }
    (w as u32, h as u32, c.px)
}

/// Sticky card note texture protruding from bottom edge (`cards.ts::notePaper`).
pub fn render_card_note_rgba(text: &str) -> (u32, u32, Vec<u8>) {
    let (w, h) = (256usize, 64usize);
    let mut c = Canvas::new(w, h, [247, 242, 228, 255]);
    c.stroke_rounded_rect(2.0, 2.0, (w - 4) as f32, (h - 4) as f32, 4.0, 3.0, [205, 194, 166, 255]);
    let gap = 0.12_f32;
    let unit_w = measure_text(text, 1.0, gap).max(0.5);
    let tall = 30.0_f32.min(232.0 / unit_w);
    let drawn_w = unit_w * tall;
    draw_text(
        &mut c,
        text,
        (w as f32 - drawn_w) * 0.5,
        (h as f32 - tall) * 0.5,
        tall,
        gap,
        (tall * 0.065).max(1.2),
        [32, 30, 36, 255],
        false,
    );
    (w as u32, h as u32, c.px)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_non_empty_text_and_icon_textures() {
        let (nw, nh, np) = render_nameplate_rgba("Alice · Life 20", "#4875de");
        assert_eq!(np.len(), (nw * nh * 4) as usize);
        assert!(np.chunks_exact(4).any(|p| p[3] > 200));

        let (vw, vh, vp) = render_vitals_badge_rgba("120 HP", true);
        assert_eq!(vp.len(), (vw * vh * 4) as usize);
        assert!(vp.chunks_exact(4).any(|p| p[3] > 200));

        let (pw, ph, pp) = render_paper_note_rgba("80/120", false);
        assert_eq!(pp.len(), (pw * ph * 4) as usize);

        let (sw, sh, sp) = render_scrap_rgba("2", "poison", "#9a59d6", "#2b1742");
        assert_eq!(sp.len(), (sw * sh * 4) as usize);

        let (cw, ch, cp) = render_card_note_rgba("Shielded");
        assert_eq!(cp.len(), (cw * ch * 4) as usize);

        let (fw, fh, fp) = render_seat_portrait_rgba(1);
        assert_eq!(fp.len(), (fw * fh * 4) as usize);
    }
}
