use bytemuck::{Pod, Zeroable};

pub const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AaMode {
    None,
    Fxaa,
    Msaa4x,
    Smaa,
    Msaa4xSmaa,
}

impl AaMode {
    pub fn from_quality(quality: &str, msaa4_supported: bool) -> Self {
        match quality {
            "low" => Self::None,
            "medium" => Self::Fxaa,
            "veryhigh" | "rtx" => {
                if msaa4_supported {
                    Self::Msaa4xSmaa
                } else {
                    Self::Smaa
                }
            }
            _ => {
                if msaa4_supported {
                    Self::Msaa4x
                } else {
                    Self::None
                }
            }
        }
    }

    pub fn uses_msaa4(self) -> bool {
        matches!(self, Self::Msaa4x | Self::Msaa4xSmaa)
    }

    pub fn uses_smaa(self) -> bool {
        matches!(self, Self::Smaa | Self::Msaa4xSmaa)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Fxaa => "fxaa",
            Self::Msaa4x => "msaa4x",
            Self::Smaa => "smaa",
            Self::Msaa4xSmaa => "msaa4x+smaa",
        }
    }
}

pub struct MsaaTargets {
    pub _scene_color_msaa: wgpu::Texture,
    pub scene_color_msaa_view: wgpu::TextureView,
    pub _depth_msaa: wgpu::Texture,
    pub depth_msaa_view: wgpu::TextureView,
    pub _ldr_msaa: wgpu::Texture,
    pub ldr_msaa_view: wgpu::TextureView,
    pub depth_resolve_bg: wgpu::BindGroup,
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct PostUniform {
    pub lens_ends: [f32; 4], // x = proj[0][0], y = proj[1][1], z = near, w = far
    pub dof_range: [f32; 4], // x = near_focus, y = far_focus, z = spread_px_scale, w = dof_enabled
    pub full_size: [f32; 4], // x = w, y = h, z = 1/w, w = 1/h
    pub half_size: [f32; 4], // x = hw, y = hh, z = 1/hw, w = 1/hh
}

impl PostUniform {
    pub fn build(
        width: u32,
        height: u32,
        proj: [[f32; 4]; 4],
        near: f32,
        far: f32,
        table_bounds: (f32, f32, f32),
        eye: [f32; 3],
        dof_enabled: bool,
    ) -> Self {
        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        let hw = width.max(1).div_ceil(2).max(1) as f32;
        let hh = height.max(1).div_ceil(2).max(1) as f32;

        // Exact port of `Focus::keep(table, eye)` from `client/src/focus.ts`.
        let (cx, tw, td) = table_bounds;
        let (min_x, max_x) = (cx - tw * 0.5, cx + tw * 0.5);
        let (min_y, max_y) = (-0.38_f32, 0.5_f32);
        let (min_z, max_z) = (-td * 0.5, td * 0.5);
        let dx = (min_x - eye[0]).abs().max((max_x - eye[0]).abs());
        let dy = (min_y - eye[1]).abs().max((max_y - eye[1]).abs());
        let dz = (min_z - eye[2]).abs().max((max_z - eye[2]).abs());
        let table_far = (dx * dx + dy * dy + dz * dz).sqrt();
        let near_focus = 10.0_f32.max(table_far + 0.5);
        let far_focus = 42.0_f32.max(near_focus + 14.0);
        let spread_px = if dof_enabled { 0.008 * h } else { 0.0 };

        Self {
            lens_ends: [proj[0][0].max(1e-4), proj[1][1].max(1e-4), near, far],
            dof_range: [near_focus, far_focus, spread_px, f32::from(dof_enabled)],
            full_size: [w, h, 1.0 / w, 1.0 / h],
            half_size: [hw, hh, 1.0 / hw, 1.0 / hh],
        }
    }
}

pub struct PostTargets {
    pub _scene_color: wgpu::Texture,
    pub scene_color_view: wgpu::TextureView,
    pub _depth_tex: wgpu::Texture,
    pub depth_view: wgpu::TextureView,
    pub _ao_half: wgpu::Texture,
    pub ao_half_view: wgpu::TextureView,
    pub _dof_a: wgpu::Texture,
    pub dof_a_view: wgpu::TextureView,
    pub _dof_b: wgpu::Texture,
    pub dof_b_view: wgpu::TextureView,
    pub gtao_half_bg: wgpu::BindGroup,
    pub gtao_apply_bg: wgpu::BindGroup,
    pub dof_down_bg: wgpu::BindGroup,
    pub dof_wide_bg: wgpu::BindGroup,
    pub dof_fill_bg: wgpu::BindGroup,
    pub composite_bg: wgpu::BindGroup,
    pub msaa: Option<MsaaTargets>,
    pub _ldr_color: wgpu::Texture,
    pub ldr_color_view: wgpu::TextureView,
    pub _smaa_edges: wgpu::Texture,
    pub smaa_edges_view: wgpu::TextureView,
    pub _smaa_weights: wgpu::Texture,
    pub smaa_weights_view: wgpu::TextureView,
    pub aa_ldr_bg: wgpu::BindGroup,
    pub smaa_weight_bg: wgpu::BindGroup,
    pub smaa_blend_weights_bg: wgpu::BindGroup,
}

impl PostTargets {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        device: &wgpu::Device,
        width: u32,
        height: u32,
        surface_format: wgpu::TextureFormat,
        msaa4_supported: bool,
        post_buffer: &wgpu::Buffer,
        linear_sampler: &wgpu::Sampler,
        gtao_half_layout: &wgpu::BindGroupLayout,
        gtao_apply_layout: &wgpu::BindGroupLayout,
        dof_down_layout: &wgpu::BindGroupLayout,
        single_tex_layout: &wgpu::BindGroupLayout,
        composite_layout: &wgpu::BindGroupLayout,
        depth_resolve_layout: &wgpu::BindGroupLayout,
        smaa_weights_tex_layout: &wgpu::BindGroupLayout,
    ) -> Self {
        let w = width.max(1);
        let h = height.max(1);
        let hw = w.div_ceil(2).max(1);
        let hh = h.div_ceil(2).max(1);

        let mk_tex = |label: &str, tw: u32, th: u32, format: wgpu::TextureFormat| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: tw,
                    height: th,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            (tex, view)
        };
        let mk_msaa_tex = |label: &str, format: wgpu::TextureFormat, usage: wgpu::TextureUsages| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 4,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage,
                view_formats: &[],
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            (tex, view)
        };

        let (scene_color, scene_color_view) = mk_tex("hdr scene color", w, h, HDR_FORMAT);
        let (depth_tex, depth_view) = mk_tex("tabletop depth", w, h, wgpu::TextureFormat::Depth24Plus);
        let (ao_half, ao_half_view) = mk_tex("gtao half", hw, hh, wgpu::TextureFormat::R8Unorm);
        let (dof_a, dof_a_view) = mk_tex("dof half a", hw, hh, HDR_FORMAT);
        let (dof_b, dof_b_view) = mk_tex("dof half b", hw, hh, HDR_FORMAT);
        let (ldr_color, ldr_color_view) = mk_tex("aa ldr color", w, h, surface_format);
        let (smaa_edges, smaa_edges_view) = mk_tex("smaa edges", w, h, wgpu::TextureFormat::Rg8Unorm);
        let (smaa_weights, smaa_weights_view) = mk_tex("smaa weights", w, h, wgpu::TextureFormat::Rgba8Unorm);

        let msaa = msaa4_supported.then(|| {
            let (scene_color_msaa, scene_color_msaa_view) = mk_msaa_tex(
                "hdr scene color msaa4",
                HDR_FORMAT,
                wgpu::TextureUsages::RENDER_ATTACHMENT,
            );
            let (depth_msaa, depth_msaa_view) = mk_msaa_tex(
                "tabletop depth msaa4",
                wgpu::TextureFormat::Depth24Plus,
                wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            );
            let (ldr_msaa, ldr_msaa_view) = mk_msaa_tex(
                "ldr color msaa4",
                surface_format,
                wgpu::TextureUsages::RENDER_ATTACHMENT,
            );
            let depth_resolve_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("depth resolve bg"),
                layout: depth_resolve_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&depth_msaa_view),
                }],
            });
            MsaaTargets {
                _scene_color_msaa: scene_color_msaa,
                scene_color_msaa_view,
                _depth_msaa: depth_msaa,
                depth_msaa_view,
                _ldr_msaa: ldr_msaa,
                ldr_msaa_view,
                depth_resolve_bg,
            }
        });

        let gtao_half_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("gtao half bg"),
            layout: gtao_half_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: post_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&depth_view),
                },
            ],
        });
        let gtao_apply_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("gtao apply bg"),
            layout: gtao_apply_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: post_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&ao_half_view),
                },
            ],
        });
        let dof_down_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("dof down bg"),
            layout: dof_down_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: post_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&scene_color_view),
                },
            ],
        });
        let dof_wide_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("dof wide bg"),
            layout: single_tex_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&dof_a_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(linear_sampler),
                },
            ],
        });
        let dof_fill_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("dof fill bg"),
            layout: single_tex_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&dof_b_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(linear_sampler),
                },
            ],
        });
        let composite_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("composite tonemap bg"),
            layout: composite_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: post_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&scene_color_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&dof_a_view),
                },
            ],
        });
        let aa_ldr_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("aa ldr bg"),
            layout: single_tex_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&ldr_color_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(linear_sampler),
                },
            ],
        });
        let smaa_weight_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("smaa weight bg"),
            layout: single_tex_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&smaa_edges_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(linear_sampler),
                },
            ],
        });
        let smaa_blend_weights_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("smaa blend weights bg"),
            layout: smaa_weights_tex_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&smaa_weights_view),
            }],
        });

        Self {
            _scene_color: scene_color,
            scene_color_view,
            _depth_tex: depth_tex,
            depth_view,
            _ao_half: ao_half,
            ao_half_view,
            _dof_a: dof_a,
            dof_a_view,
            _dof_b: dof_b,
            dof_b_view,
            gtao_half_bg,
            gtao_apply_bg,
            dof_down_bg,
            dof_wide_bg,
            dof_fill_bg,
            composite_bg,
            msaa,
            _ldr_color: ldr_color,
            ldr_color_view,
            _smaa_edges: smaa_edges,
            smaa_edges_view,
            _smaa_weights: smaa_weights,
            smaa_weights_view,
            aa_ldr_bg,
            smaa_weight_bg,
            smaa_blend_weights_bg,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn smaa_trap_area(y1: f32, y2: f32, x: f32, span: f32) -> (f32, f32) {
        if span <= 1e-5 {
            return (0.0, 0.0);
        }
        let ya = y1 + (y2 - y1) * (x / span).clamp(0.0, 1.0);
        let yb = y1 + (y2 - y1) * ((x + 1.0) / span).clamp(0.0, 1.0);
        if ya * yb >= 0.0 {
            let a = 0.5 * (ya + yb);
            (a.max(0.0), (-a).max(0.0))
        } else {
            let tz = -ya / (yb - ya);
            let a1 = 0.5 * ya * tz;
            let a2 = 0.5 * yb * (1.0 - tz);
            (a1.max(0.0) + a2.max(0.0), (-a1).max(0.0) + (-a2).max(0.0))
        }
    }

    fn smaa_ortho_area(d_neg: f32, d_pos: f32, e_neg: u32, e_pos: u32) -> (f32, f32) {
        let e_neg = if e_neg == 3 { 0 } else { e_neg };
        let e_pos = if e_pos == 3 { 0 } else { e_pos };
        let span = d_neg + d_pos + 1.0;
        let half = span * 0.5;
        match (e_neg, e_pos) {
            (0, 0) => (0.0, 0.0),
            (1, 2) => smaa_trap_area(-0.5, 0.5, d_neg, span),
            (2, 1) => smaa_trap_area(0.5, -0.5, d_neg, span),
            (1, 1) => {
                if d_neg + 0.5 < half {
                    smaa_trap_area(-0.5, 0.0, d_neg, half)
                } else {
                    smaa_trap_area(0.0, -0.5, d_neg - half, half)
                }
            }
            (2, 2) => {
                if d_neg + 0.5 < half {
                    smaa_trap_area(0.5, 0.0, d_neg, half)
                } else {
                    smaa_trap_area(0.0, 0.5, d_neg - half, half)
                }
            }
            (1, 0) if d_neg < half => smaa_trap_area(-0.5, 0.0, d_neg, half),
            (2, 0) if d_neg < half => smaa_trap_area(0.5, 0.0, d_neg, half),
            (0, 1) if d_neg + 1.0 > half => smaa_trap_area(0.0, -0.5, d_neg - half, half),
            (0, 2) if d_neg + 1.0 > half => smaa_trap_area(0.0, 0.5, d_neg - half, half),
            _ => (0.0, 0.0),
        }
    }

    #[test]
    fn maps_quality_levels_to_aa_modes() {
        assert_eq!(AaMode::from_quality("low", true), AaMode::None);
        assert_eq!(AaMode::from_quality("medium", true), AaMode::Fxaa);
        assert_eq!(AaMode::from_quality("high", true), AaMode::Msaa4x);
        assert_eq!(AaMode::from_quality("high", false), AaMode::None);
        assert_eq!(AaMode::from_quality("veryhigh", true), AaMode::Msaa4xSmaa);
        assert_eq!(AaMode::from_quality("veryhigh", false), AaMode::Smaa);
        assert_eq!(AaMode::from_quality("rtx", true), AaMode::Msaa4xSmaa);
        assert_eq!(AaMode::from_quality("rtx", false), AaMode::Smaa);
        assert_eq!(AaMode::from_quality("unknown", true), AaMode::Msaa4x);
        assert_eq!(AaMode::from_quality("unknown", false), AaMode::None);
        assert_eq!(AaMode::Msaa4x.as_str(), "msaa4x");
        assert_eq!(AaMode::Msaa4xSmaa.as_str(), "msaa4x+smaa");
        assert!(AaMode::Msaa4xSmaa.uses_msaa4());
        assert!(AaMode::Msaa4xSmaa.uses_smaa());
        assert!(!AaMode::Msaa4x.uses_smaa());
        assert!(!AaMode::Smaa.uses_msaa4());
    }

    #[test]
    fn smaa_trapezoid_area_matches_expected_coverage() {
        assert_eq!(smaa_ortho_area(0.0, 3.0, 0, 0), (0.0, 0.0));
        assert_eq!(smaa_ortho_area(0.0, 3.0, 3, 0), (0.0, 0.0));

        // Z-shape (1, 2) over span=4
        let z0 = smaa_ortho_area(0.0, 3.0, 1, 2);
        let z1 = smaa_ortho_area(1.0, 2.0, 1, 2);
        let z2 = smaa_ortho_area(2.0, 1.0, 1, 2);
        let z3 = smaa_ortho_area(3.0, 0.0, 1, 2);
        assert!((z0.1 - 0.375).abs() < 1e-5 && z0.0.abs() < 1e-5);
        assert!((z1.1 - 0.125).abs() < 1e-5 && z1.0.abs() < 1e-5);
        assert!((z2.0 - 0.125).abs() < 1e-5 && z2.1.abs() < 1e-5);
        assert!((z3.0 - 0.375).abs() < 1e-5 && z3.1.abs() < 1e-5);

        // Reverse Z-shape symmetry
        let rz0 = smaa_ortho_area(0.0, 3.0, 2, 1);
        assert!((rz0.0 - z0.1).abs() < 1e-5 && (rz0.1 - z0.0).abs() < 1e-5);

        // U-shape symmetry
        let u0 = smaa_ortho_area(0.0, 3.0, 1, 1);
        let u3 = smaa_ortho_area(3.0, 0.0, 1, 1);
        assert!((u0.1 - u3.1).abs() < 1e-5 && u0.0.abs() < 1e-5 && u3.0.abs() < 1e-5);
    }
}
