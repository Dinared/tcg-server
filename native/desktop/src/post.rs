use bytemuck::{Pod, Zeroable};

pub const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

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
}

impl PostTargets {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        device: &wgpu::Device,
        width: u32,
        height: u32,
        post_buffer: &wgpu::Buffer,
        linear_sampler: &wgpu::Sampler,
        gtao_half_layout: &wgpu::BindGroupLayout,
        gtao_apply_layout: &wgpu::BindGroupLayout,
        dof_down_layout: &wgpu::BindGroupLayout,
        single_tex_layout: &wgpu::BindGroupLayout,
        composite_layout: &wgpu::BindGroupLayout,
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

        let (scene_color, scene_color_view) = mk_tex("hdr scene color", w, h, HDR_FORMAT);
        let (depth_tex, depth_view) = mk_tex("tabletop depth", w, h, wgpu::TextureFormat::Depth24Plus);
        let (ao_half, ao_half_view) = mk_tex("gtao half", hw, hh, wgpu::TextureFormat::R8Unorm);
        let (dof_a, dof_a_view) = mk_tex("dof half a", hw, hh, HDR_FORMAT);
        let (dof_b, dof_b_view) = mk_tex("dof half b", hw, hh, HDR_FORMAT);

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
        }
    }
}
