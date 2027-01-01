use std::collections::HashSet;
use std::sync::Arc;
use std::time::Instant;

use anyhow::{Context, Result};
use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;
use winit::window::Window;

use crate::dice::{DieAssets, DieVertex};
use crate::effects::{
    AuraInstance, MAX_PARTICLES, ParticleInstance, PropLibrary, PropUniform, PropVertex,
};
use crate::metrics::Metrics;
use crate::scene::{
    BoxInstance, CardInstance, FrameDie, FrameProp, MAT_D, MAT_W, MarkVertex, TableScene,
    TexturedMatDraw,
};
use crate::textures::{TextureCache, TextureKind, TexturePriority};

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct DieInstance {
    pos_scale: [f32; 4],
    quat: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct ParticleTimeUniform {
    time: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct CubeVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct CameraUniform {
    view_proj: [[f32; 4]; 4],
    eye: [f32; 4],
    right: [f32; 4],
    up: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct MatUniform {
    center_yaw: [f32; 4],
    half_size: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct OverlayUniform {
    rect: [f32; 4],
    flags: [u32; 4],
}

struct OverlaySurface {
    texture: Option<wgpu::Texture>,
    bind_group: Option<wgpu::BindGroup>,
    uniform_buffer: wgpu::Buffer,
    width: u32,
    height: u32,
    convert_srgb: bool,
}

impl OverlaySurface {
    fn new(device: &wgpu::Device) -> Self {
        let uniform_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("CEF overlay uniform"),
            contents: bytemuck::bytes_of(&OverlayUniform {
                rect: [0.0, 0.0, 1.0, 1.0],
                flags: [0, 0, 0, 0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        Self {
            texture: None,
            bind_group: None,
            uniform_buffer,
            width: 0,
            height: 0,
            convert_srgb: false,
        }
    }

    fn clear(&mut self) {
        self.texture = None;
        self.bind_group = None;
        self.width = 0;
        self.height = 0;
    }

    fn set_texture(
        &mut self,
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        sampler: &wgpu::Sampler,
        texture: wgpu::Texture,
        surface_is_srgb: bool,
    ) {
        let size = texture.size();
        self.width = size.width;
        self.height = size.height;
        self.convert_srgb = surface_is_srgb && !texture.format().is_srgb();
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        self.bind_group = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("CEF overlay bind group"),
            layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.uniform_buffer.as_entire_binding(),
                },
            ],
        }));
        self.texture = Some(texture);
    }

    fn write_uniform(&self, queue: &wgpu::Queue, rect: [f32; 4]) {
        queue.write_buffer(
            &self.uniform_buffer,
            0,
            bytemuck::bytes_of(&OverlayUniform {
                rect,
                flags: [u32::from(self.convert_srgb), 0, 0, 0],
            }),
        );
    }
}

struct PropDrawSlot {
    buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
}

struct MatDrawSlot {
    buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
}

pub struct Renderer {
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter_info: String,
    pub supports_dmabuf: bool,
    pub present_mode_name: String,
    pub textures: TextureCache,
    frame_index: u64,
    last_loaded_seen: u64,

    camera_buffer: wgpu::Buffer,
    camera_bind_group: wgpu::BindGroup,
    cube_vertex_buffer: wgpu::Buffer,
    cube_index_buffer: wgpu::Buffer,
    cube_index_count: u32,
    depth_view: wgpu::TextureView,

    box_pipeline: wgpu::RenderPipeline,
    box_instance_buffer: wgpu::Buffer,
    box_instance_capacity: usize,
    box_instance_count: u32,

    mat_pipeline: wgpu::RenderPipeline,
    mat_uniform_layout: wgpu::BindGroupLayout,
    mat_draw_slots: Vec<MatDrawSlot>,
    textured_mats: Vec<TexturedMatDraw>,

    card_world_pipeline: wgpu::RenderPipeline,
    card_hand_pipeline: wgpu::RenderPipeline,
    card_world_buffer: wgpu::Buffer,
    card_world_capacity: usize,
    card_world_count: u32,
    card_hand_buffer: wgpu::Buffer,
    card_hand_capacity: usize,
    card_hand_count: u32,

    mark_pipeline: wgpu::RenderPipeline,
    mark_vertex_buffer: wgpu::Buffer,
    mark_vertex_capacity: usize,
    mark_index_buffer: wgpu::Buffer,
    mark_index_capacity: usize,
    mark_index_count: u32,

    die_assets: DieAssets,
    die_pipeline: wgpu::RenderPipeline,
    die_instance_buffer: wgpu::Buffer,
    die_instance_capacity: usize,
    die_draws: Vec<(String, u32, u32)>, // (kind, start_instance, count)

    aura_world_pipeline: wgpu::RenderPipeline,
    aura_hand_pipeline: wgpu::RenderPipeline,
    aura_world_buffer: wgpu::Buffer,
    aura_world_capacity: usize,
    aura_world_count: u32,
    aura_hand_buffer: wgpu::Buffer,
    aura_hand_capacity: usize,
    aura_hand_count: u32,

    prop_library: PropLibrary,
    prop_pipeline: wgpu::RenderPipeline,
    prop_uniform_layout: wgpu::BindGroupLayout,
    prop_draw_slots: Vec<PropDrawSlot>,
    prop_draws: Vec<(String, bool)>, // (look, has_rim)

    particle_pipeline: wgpu::RenderPipeline,
    particle_time_buffer: wgpu::Buffer,
    particle_bind_group: wgpu::BindGroup,
    particle_instance_buffer: wgpu::Buffer,
    last_render_at: Instant,

    overlay_pipeline: wgpu::RenderPipeline,
    overlay_layout: wgpu::BindGroupLayout,
    overlay_sampler: wgpu::Sampler,
    view_overlay: OverlaySurface,
    popup_overlay: OverlaySurface,
    pub popup_visible: bool,
    pub popup_rect_logical: [i32; 4],
    pub logical_size: [u32; 2],
}

impl Renderer {
    pub fn new(window: Arc<Window>, unthrottled: bool) -> Result<Self> {
        let size = window.inner_size();
        let width = size.width.max(1);
        let height = size.height.max(1);

        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_with_display_handle(
            Box::new(Arc::clone(&window)),
        ));
        let surface = instance
            .create_surface(window)
            .context("Could not create wgpu surface")?;

        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        }))
        .context("No suitable GPU adapter found")?;

        let info = adapter.get_info();
        let adapter_info = format!("{} ({:?}, {:?})", info.name, info.device_type, info.backend);

        #[cfg(target_os = "linux")]
        let supports_dmabuf = adapter
            .features()
            .contains(wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF);
        #[cfg(not(target_os = "linux"))]
        let supports_dmabuf = false;

        let mut required_features = wgpu::Features::empty();
        #[cfg(target_os = "linux")]
        if supports_dmabuf {
            required_features |= wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF;
        }

        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("tabletop-desktop device"),
            required_features,
            required_limits: wgpu::Limits::default(),
            experimental_features: wgpu::ExperimentalFeatures::default(),
            memory_hints: wgpu::MemoryHints::default(),
            trace: wgpu::Trace::Off,
        }))
        .context("Could not create wgpu device")?;

        let caps = surface.get_capabilities(&adapter);
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| f.is_srgb())
            .unwrap_or(caps.formats[0]);

        let present_mode = if unthrottled {
            if caps.present_modes.contains(&wgpu::PresentMode::Immediate) {
                wgpu::PresentMode::Immediate
            } else if caps.present_modes.contains(&wgpu::PresentMode::Mailbox) {
                wgpu::PresentMode::Mailbox
            } else {
                wgpu::PresentMode::Fifo
            }
        } else if caps.present_modes.contains(&wgpu::PresentMode::Fifo) {
            wgpu::PresentMode::Fifo
        } else {
            caps.present_modes[0]
        };
        let present_mode_name = format!("{present_mode:?}");

        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            color_space: wgpu::SurfaceColorSpace::Auto,
            width,
            height,
            present_mode,
            desired_maximum_frame_latency: 2,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
        };
        surface.configure(&device, &config);

        let textures = TextureCache::new(&device);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("tabletop shaders"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders.wgsl").into()),
        });

        let camera_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("camera uniform"),
            contents: bytemuck::bytes_of(&CameraUniform {
                view_proj: [[0.0; 4]; 4],
                eye: [0.0, 4.0, 6.0, 1.0],
                right: [1.0, 0.0, 0.0, 0.0],
                up: [0.0, 1.0, 0.0, 0.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let camera_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("camera bind group layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("camera bind group"),
            layout: &camera_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: camera_buffer.as_entire_binding(),
            }],
        });

        let cube_vertex_layout = wgpu::VertexBufferLayout {
            array_stride: size_of::<CubeVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &wgpu::vertex_attr_array![
                0 => Float32x3,
                1 => Float32x3,
                2 => Float32x2
            ],
        };

        let box_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("box pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout)],
            immediate_size: 0,
        });
        let box_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("box pipeline"),
            layout: Some(&box_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_box"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[
                    Some(cube_vertex_layout.clone()),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<BoxInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            3 => Float32x3,
                            4 => Float32,
                            5 => Float32x3,
                            6 => Uint32,
                            7 => Float32x4
                        ],
                    }),
                ],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: Some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_box"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let mat_uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("playmat uniform layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let mat_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("playmat pipeline layout"),
            bind_group_layouts: &[
                Some(&camera_layout),
                Some(&textures.mat_layout),
                Some(&mat_uniform_layout),
            ],
            immediate_size: 0,
        });
        let mat_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("playmat pipeline"),
            layout: Some(&mat_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_mat"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_mat"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let card_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("card pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&textures.card_layout)],
            immediate_size: 0,
        });
        let make_card_pipeline = |label: &str, depth_write: bool, depth_compare: wgpu::CompareFunction| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&card_pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_card"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[
                        Some(cube_vertex_layout.clone()),
                        Some(wgpu::VertexBufferLayout {
                            array_stride: size_of::<CardInstance>() as u64,
                            step_mode: wgpu::VertexStepMode::Instance,
                            attributes: &wgpu::vertex_attr_array![
                                3 => Float32x3,
                                4 => Float32,
                                5 => Float32x4,
                                6 => Sint32,
                                7 => Sint32,
                                8 => Uint32,
                                9 => Uint32,
                                10 => Float32x4
                            ],
                        }),
                    ],
                },
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    front_face: wgpu::FrontFace::Ccw,
                    cull_mode: Some(wgpu::Face::Back),
                    ..Default::default()
                },
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth24Plus,
                    depth_write_enabled: Some(depth_write),
                    depth_compare: Some(depth_compare),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some("fs_card"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: Some(wgpu::BlendState::REPLACE),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let card_world_pipeline =
            make_card_pipeline("card world pipeline", true, wgpu::CompareFunction::Less);
        let card_hand_pipeline =
            make_card_pipeline("card hand pipeline", false, wgpu::CompareFunction::Always);

        let mark_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mark pipeline"),
            layout: Some(&box_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_mark"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: size_of::<MarkVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x3,
                        1 => Float32x4
                    ],
                })],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_mark"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let (cube_verts, cube_indices) = unit_cube();
        let cube_vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cube vertices"),
            contents: bytemuck::cast_slice(&cube_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let cube_index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cube indices"),
            contents: bytemuck::cast_slice(&cube_indices),
            usage: wgpu::BufferUsages::INDEX,
        });

        let box_instance_capacity = 128usize;
        let box_instance_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("box instances"),
            size: (box_instance_capacity * size_of::<BoxInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let card_world_capacity = 512usize;
        let card_world_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("world card instances"),
            size: (card_world_capacity * size_of::<CardInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let card_hand_capacity = 64usize;
        let card_hand_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hand card instances"),
            size: (card_hand_capacity * size_of::<CardInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mark_vertex_capacity = 512usize;
        let mark_vertex_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("mark vertices"),
            size: (mark_vertex_capacity * size_of::<MarkVertex>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mark_index_capacity = 1024usize;
        let mark_index_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("mark indices"),
            size: (mark_index_capacity * size_of::<u16>()) as u64,
            usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let die_assets = DieAssets::new(&device, &queue);
        let die_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("die pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&die_assets.atlas_layout)],
            immediate_size: 0,
        });
        let die_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("die pipeline"),
            layout: Some(&die_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_die"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<DieVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![
                            0 => Float32x3,
                            1 => Float32x3,
                            2 => Float32x2,
                            3 => Float32x4
                        ],
                    }),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<DieInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            4 => Float32x4,
                            5 => Float32x4
                        ],
                    }),
                ],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: Some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_die"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let die_instance_capacity = 32usize;
        let die_instance_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("die instances"),
            size: (die_instance_capacity * size_of::<DieInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let premul_blend = wgpu::BlendState {
            color: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
                operation: wgpu::BlendOperation::Add,
            },
            alpha: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
                operation: wgpu::BlendOperation::Add,
            },
        };
        let make_aura_pipeline = |label: &str, depth_compare: wgpu::CompareFunction| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&box_pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_aura"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<AuraInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            0 => Float32x4,
                            1 => Float32x4,
                            2 => Float32x4,
                            3 => Float32x4,
                            4 => Float32x4,
                            5 => Uint32
                        ],
                    })],
                },
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    cull_mode: None,
                    ..Default::default()
                },
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth24Plus,
                    depth_write_enabled: Some(false),
                    depth_compare: Some(depth_compare),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some("fs_aura"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: Some(premul_blend),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let aura_world_pipeline =
            make_aura_pipeline("aura world pipeline", wgpu::CompareFunction::LessEqual);
        let aura_hand_pipeline =
            make_aura_pipeline("aura hand pipeline", wgpu::CompareFunction::Always);
        let aura_world_capacity = 64usize;
        let aura_world_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("aura world instances"),
            size: (aura_world_capacity * size_of::<AuraInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let aura_hand_capacity = 32usize;
        let aura_hand_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("aura hand instances"),
            size: (aura_hand_capacity * size_of::<AuraInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let prop_library = PropLibrary::new(&device);
        let prop_uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("prop uniform layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let prop_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("prop pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&prop_uniform_layout)],
            immediate_size: 0,
        });
        let prop_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("prop pipeline"),
            layout: Some(&prop_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_prop"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: size_of::<PropVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x3,
                        1 => Float32
                    ],
                })],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_prop"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let particle_time_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("particle time layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let particle_time_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("particle time uniform"),
            contents: bytemuck::bytes_of(&ParticleTimeUniform { time: [0.0; 4] }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let particle_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("particle time bind group"),
            layout: &particle_time_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: particle_time_buffer.as_entire_binding(),
            }],
        });
        let particle_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("particle pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&particle_time_layout)],
            immediate_size: 0,
        });
        let particle_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("particle pipeline"),
            layout: Some(&particle_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_particle"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: size_of::<ParticleInstance>() as u64,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x4,
                        1 => Float32x4,
                        2 => Float32x4,
                        3 => Float32x4,
                        4 => Float32x4,
                        5 => Float32x4
                    ],
                })],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_particle"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(premul_blend),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let particle_instance_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("particle instances"),
            size: (MAX_PARTICLES * size_of::<ParticleInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let depth_view = create_depth_view(&device, width, height);

        let overlay_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("CEF overlay bind group layout"),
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
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let overlay_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("CEF overlay sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let overlay_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("CEF overlay pipeline layout"),
                bind_group_layouts: &[Some(&overlay_layout)],
                immediate_size: 0,
            });
        let overlay_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("CEF overlay pipeline"),
            layout: Some(&overlay_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_overlay"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::Always),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_overlay"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState {
                        color: wgpu::BlendComponent {
                            src_factor: wgpu::BlendFactor::One,
                            dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
                            operation: wgpu::BlendOperation::Add,
                        },
                        alpha: wgpu::BlendComponent {
                            src_factor: wgpu::BlendFactor::One,
                            dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
                            operation: wgpu::BlendOperation::Add,
                        },
                    }),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let view_overlay = OverlaySurface::new(&device);
        let popup_overlay = OverlaySurface::new(&device);

        Ok(Self {
            surface,
            config,
            device,
            queue,
            adapter_info,
            supports_dmabuf,
            present_mode_name,
            textures,
            frame_index: 0,
            last_loaded_seen: 0,
            camera_buffer,
            camera_bind_group,
            cube_vertex_buffer,
            cube_index_buffer,
            cube_index_count: cube_indices.len() as u32,
            depth_view,
            box_pipeline,
            box_instance_buffer,
            box_instance_capacity,
            box_instance_count: 0,
            mat_pipeline,
            mat_uniform_layout,
            mat_draw_slots: Vec::new(),
            textured_mats: Vec::new(),
            card_world_pipeline,
            card_hand_pipeline,
            card_world_buffer,
            card_world_capacity,
            card_world_count: 0,
            card_hand_buffer,
            card_hand_capacity,
            card_hand_count: 0,
            mark_pipeline,
            mark_vertex_buffer,
            mark_vertex_capacity,
            mark_index_buffer,
            mark_index_capacity,
            mark_index_count: 0,
            die_assets,
            die_pipeline,
            die_instance_buffer,
            die_instance_capacity,
            die_draws: Vec::new(),
            aura_world_pipeline,
            aura_hand_pipeline,
            aura_world_buffer,
            aura_world_capacity,
            aura_world_count: 0,
            aura_hand_buffer,
            aura_hand_capacity,
            aura_hand_count: 0,
            prop_library,
            prop_pipeline,
            prop_uniform_layout,
            prop_draw_slots: Vec::new(),
            prop_draws: Vec::new(),
            particle_pipeline,
            particle_time_buffer,
            particle_bind_group,
            particle_instance_buffer,
            last_render_at: Instant::now(),
            overlay_pipeline,
            overlay_layout,
            overlay_sampler,
            view_overlay,
            popup_overlay,
            popup_visible: false,
            popup_rect_logical: [0, 0, 0, 0],
            logical_size: [width, height],
        })
    }

    pub fn resize(&mut self, width: u32, height: u32, logical_w: u32, logical_h: u32) {
        self.logical_size = [logical_w.max(1), logical_h.max(1)];
        let width = width.max(1);
        let height = height.max(1);
        if self.config.width == width && self.config.height == height {
            return;
        }
        self.config.width = width;
        self.config.height = height;
        self.surface.configure(&self.device, &self.config);
        self.depth_view = create_depth_view(&self.device, width, height);
    }

    pub fn clear_popup(&mut self) {
        self.popup_visible = false;
        self.popup_overlay.clear();
    }

    pub fn sync_textures_for_scene(&mut self, scene: &TableScene) {
        let mut active_card_urls = HashSet::new();
        let mut requests = Vec::new();
        if !scene.room_back_url.is_empty() {
            requests.push((
                scene.room_back_url.clone(),
                TexturePriority::PileOrBackOrMat,
                TextureKind::SharedBack,
            ));
        }
        for mat in scene.live_mats.iter().flatten() {
            if let Some(url) = &mat.picture_url {
                requests.push((
                    url.clone(),
                    TexturePriority::PileOrBackOrMat,
                    TextureKind::Playmat,
                ));
            }
        }
        for card in &scene.frame_cards {
            if let Some(url) = &card.front_url {
                active_card_urls.insert(url.clone());
                let prio = if card.in_hand || card.hovered || card.pointed {
                    TexturePriority::HandOrHover
                } else {
                    TexturePriority::TableFace
                };
                requests.push((url.clone(), prio, TextureKind::CardFace));
            }
            if let Some(url) = &card.back_url {
                requests.push((
                    url.clone(),
                    TexturePriority::PileOrBackOrMat,
                    TextureKind::SharedBack,
                ));
            }
        }
        self.textures
            .sync_active_urls(&self.queue, &active_card_urls, &requests, self.frame_index);
    }

    pub fn upload_cpu_paint(
        &mut self,
        is_popup: bool,
        width: u32,
        height: u32,
        dirty_rects: &[cef::Rect],
        pixels: &[u8],
    ) {
        if width == 0 || height == 0 {
            return;
        }
        let expected_len = width as usize * height as usize * 4;
        if pixels.len() < expected_len {
            return;
        }
        let surface_is_srgb = self.config.format.is_srgb();
        let format = if surface_is_srgb {
            wgpu::TextureFormat::Bgra8UnormSrgb
        } else {
            wgpu::TextureFormat::Bgra8Unorm
        };
        let target = if is_popup {
            &mut self.popup_overlay
        } else {
            &mut self.view_overlay
        };
        let recreated = target.texture.as_ref().is_none_or(|tex| {
            tex.width() != width || tex.height() != height || tex.format() != format
        });
        if recreated {
            let tex = self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some(if is_popup {
                    "CEF popup CPU texture"
                } else {
                    "CEF view CPU texture"
                }),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            target.set_texture(
                &self.device,
                &self.overlay_layout,
                &self.overlay_sampler,
                tex,
                surface_is_srgb,
            );
        }

        let Some(tex) = target.texture.as_ref() else {
            return;
        };
        let row_bytes = width * 4;
        if recreated || dirty_rects.is_empty() {
            self.queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &pixels[..expected_len],
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row_bytes),
                    rows_per_image: Some(height),
                },
                wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
            );
            return;
        }
        for r in dirty_rects {
            let x0 = r.x.max(0) as u32;
            let y0 = r.y.max(0) as u32;
            let x1 = (r.x.saturating_add(r.width)).max(0) as u32;
            let y1 = (r.y.saturating_add(r.height)).max(0) as u32;
            let x1 = x1.min(width);
            let y1 = y1.min(height);
            if x1 <= x0 || y1 <= y0 {
                continue;
            }
            let start = (y0 * row_bytes + x0 * 4) as usize;
            self.queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d { x: x0, y: y0, z: 0 },
                    aspect: wgpu::TextureAspect::All,
                },
                &pixels[start..expected_len],
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row_bytes),
                    rows_per_image: Some(height),
                },
                wgpu::Extent3d {
                    width: x1 - x0,
                    height: y1 - y0,
                    depth_or_array_layers: 1,
                },
            );
        }
    }

    pub fn import_accelerated_paint(
        &mut self,
        is_popup: bool,
        info: &cef::AcceleratedPaintInfo,
    ) -> std::result::Result<(), cef::osr_texture_import::TextureImportError> {
        let handle = cef::osr_texture_import::SharedTextureHandle::new(info);
        // SAFETY: Called synchronously inside CEF's `on_accelerated_paint` callback
        // with the matching device and queue.
        let texture = unsafe { handle.import_texture(&self.device, &self.queue) }?;
        let surface_is_srgb = self.config.format.is_srgb();
        let target = if is_popup {
            &mut self.popup_overlay
        } else {
            &mut self.view_overlay
        };
        target.set_texture(
            &self.device,
            &self.overlay_layout,
            &self.overlay_sampler,
            texture,
            surface_is_srgb,
        );
        Ok(())
    }

    fn ensure_prop_slots(&mut self, count: usize) {
        while self.prop_draw_slots.len() < count {
            let buffer = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("prop uniform"),
                contents: bytemuck::bytes_of(&PropUniform {
                    pos_scale: [0.0, 0.0, 0.0, 1.0],
                    quat: [0.0, 0.0, 0.0, 1.0],
                    color_alpha: [1.0, 1.0, 1.0, 1.0],
                }),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("prop uniform bind group"),
                layout: &self.prop_uniform_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            self.prop_draw_slots.push(PropDrawSlot { buffer, bind_group });
        }
    }

    fn upload_dice(&mut self, dice: &[FrameDie]) {
        if dice.is_empty() {
            self.die_draws.clear();
            return;
        }
        let mut sorted: Vec<&FrameDie> = dice.iter().collect();
        sorted.sort_by(|a, b| a.kind.cmp(&b.kind));
        let instances: Vec<DieInstance> = sorted
            .iter()
            .map(|d| DieInstance {
                pos_scale: [d.pos[0], d.pos[1], d.pos[2], d.scale],
                quat: d.quat,
            })
            .collect();
        if instances.len() > self.die_instance_capacity {
            self.die_instance_capacity = instances.len().next_power_of_two();
            self.die_instance_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("die instances"),
                size: (self.die_instance_capacity * size_of::<DieInstance>()) as u64,
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
        }
        self.queue
            .write_buffer(&self.die_instance_buffer, 0, bytemuck::cast_slice(&instances));
        self.die_draws.clear();
        let mut start = 0usize;
        while start < sorted.len() {
            let kind = &sorted[start].kind;
            let mut end = start + 1;
            while end < sorted.len() && &sorted[end].kind == kind {
                end += 1;
            }
            self.die_draws
                .push((kind.clone(), start as u32, (end - start) as u32));
            start = end;
        }
    }

    fn upload_props(&mut self, props: &[FrameProp]) {
        self.prop_draws.clear();
        if props.is_empty() {
            return;
        }
        let mut total_slots = 0usize;
        for p in props {
            total_slots += 1 + usize::from(p.rim.is_some());
        }
        self.ensure_prop_slots(total_slots);
        let mut slot = 0usize;
        for p in props {
            if let Some(rim_color) = p.rim {
                self.queue.write_buffer(
                    &self.prop_draw_slots[slot].buffer,
                    0,
                    bytemuck::bytes_of(&PropUniform {
                        pos_scale: [p.pos[0], p.pos[1], p.pos[2], p.scale],
                        quat: p.quat,
                        color_alpha: [rim_color[0], rim_color[1], rim_color[2], p.opacity],
                    }),
                );
                self.prop_draws.push((p.look.clone(), true));
                slot += 1;
            }
            self.queue.write_buffer(
                &self.prop_draw_slots[slot].buffer,
                0,
                bytemuck::bytes_of(&PropUniform {
                    pos_scale: [p.pos[0], p.pos[1] + 0.003, p.pos[2], p.scale],
                    quat: p.quat,
                    color_alpha: [p.color[0], p.color[1], p.color[2], p.opacity],
                }),
            );
            self.prop_draws.push((p.look.clone(), false));
            slot += 1;
        }
    }

    fn ensure_mat_slots(&mut self, count: usize) {
        while self.mat_draw_slots.len() < count {
            let buffer = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("playmat uniform"),
                contents: bytemuck::bytes_of(&MatUniform {
                    center_yaw: [0.0; 4],
                    half_size: [MAT_W * 0.5, MAT_D * 0.5, 0.0, 0.0],
                }),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("playmat uniform bind group"),
                layout: &self.mat_uniform_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            self.mat_draw_slots.push(MatDrawSlot { buffer, bind_group });
        }
    }

    pub fn update_scene(&mut self, scene: &mut TableScene) {
        self.frame_index += 1;
        self.textures
            .drain_uploads(&self.device, &self.queue, self.frame_index);
        if self.textures.loaded_count != self.last_loaded_seen {
            self.last_loaded_seen = self.textures.loaded_count;
            scene.mark_cards_dirty();
        }

        if scene.take_env_dirty() {
            let (boxes, mats) = scene.build_environment();
            if boxes.len() > self.box_instance_capacity {
                self.box_instance_capacity = boxes.len().next_power_of_two();
                self.box_instance_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("box instances"),
                    size: (self.box_instance_capacity * size_of::<BoxInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if !boxes.is_empty() {
                self.queue
                    .write_buffer(&self.box_instance_buffer, 0, bytemuck::cast_slice(&boxes));
            }
            self.box_instance_count = boxes.len() as u32;
            self.ensure_mat_slots(mats.len());
            for (i, mat) in mats.iter().enumerate() {
                self.queue.write_buffer(
                    &self.mat_draw_slots[i].buffer,
                    0,
                    bytemuck::bytes_of(&MatUniform {
                        center_yaw: [mat.center[0], mat.center[1], mat.center[2], mat.yaw],
                        half_size: [MAT_W * 0.5, MAT_D * 0.5, 0.0, 0.0],
                    }),
                );
            }
            self.textured_mats = mats;
        }

        if scene.take_cards_dirty() {
            let frame_idx = self.frame_index;
            let tex_cache = &mut self.textures;
            let (world, hand) = scene.build_cards(|url| tex_cache.card_layer(url, frame_idx));
            if world.len() > self.card_world_capacity {
                self.card_world_capacity = world.len().next_power_of_two();
                self.card_world_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("world card instances"),
                    size: (self.card_world_capacity * size_of::<CardInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if !world.is_empty() {
                self.queue
                    .write_buffer(&self.card_world_buffer, 0, bytemuck::cast_slice(&world));
            }
            self.card_world_count = world.len() as u32;

            if hand.len() > self.card_hand_capacity {
                self.card_hand_capacity = hand.len().next_power_of_two();
                self.card_hand_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("hand card instances"),
                    size: (self.card_hand_capacity * size_of::<CardInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if !hand.is_empty() {
                self.queue
                    .write_buffer(&self.card_hand_buffer, 0, bytemuck::cast_slice(&hand));
            }
            self.card_hand_count = hand.len() as u32;
        }

        if scene.take_marks_dirty() {
            let (verts, indices) = scene.build_marks();
            if verts.len() > self.mark_vertex_capacity {
                self.mark_vertex_capacity = verts.len().next_power_of_two();
                self.mark_vertex_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("mark vertices"),
                    size: (self.mark_vertex_capacity * size_of::<MarkVertex>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if indices.len() > self.mark_index_capacity {
                self.mark_index_capacity = indices.len().next_power_of_two();
                self.mark_index_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("mark indices"),
                    size: (self.mark_index_capacity * size_of::<u16>()) as u64,
                    usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if !verts.is_empty() && !indices.is_empty() {
                self.queue
                    .write_buffer(&self.mark_vertex_buffer, 0, bytemuck::cast_slice(&verts));
                self.queue
                    .write_buffer(&self.mark_index_buffer, 0, bytemuck::cast_slice(&indices));
                self.mark_index_count = indices.len() as u32;
            } else {
                self.mark_index_count = 0;
            }
        }

        if scene.take_auras_dirty() {
            let (world_auras, hand_auras) = scene.split_auras();
            if world_auras.len() > self.aura_world_capacity {
                self.aura_world_capacity = world_auras.len().next_power_of_two();
                self.aura_world_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("aura world instances"),
                    size: (self.aura_world_capacity * size_of::<AuraInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if !world_auras.is_empty() {
                self.queue.write_buffer(
                    &self.aura_world_buffer,
                    0,
                    bytemuck::cast_slice(&world_auras),
                );
            }
            self.aura_world_count = world_auras.len() as u32;

            if hand_auras.len() > self.aura_hand_capacity {
                self.aura_hand_capacity = hand_auras.len().next_power_of_two();
                self.aura_hand_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("aura hand instances"),
                    size: (self.aura_hand_capacity * size_of::<AuraInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
            }
            if !hand_auras.is_empty() {
                self.queue.write_buffer(
                    &self.aura_hand_buffer,
                    0,
                    bytemuck::cast_slice(&hand_auras),
                );
            }
            self.aura_hand_count = hand_auras.len() as u32;

            let dice_copy = scene.frame_dice.clone();
            let props_copy = scene.frame_props.clone();
            self.upload_dice(&dice_copy);
            self.upload_props(&props_copy);
        }

        let dt = self.last_render_at.elapsed().as_secs_f32().clamp(0.0, 0.05);
        self.last_render_at = Instant::now();
        scene.particles.step(dt);
        if scene.particles.dirty {
            scene.particles.dirty = false;
            self.queue.write_buffer(
                &self.particle_instance_buffer,
                0,
                bytemuck::cast_slice(&scene.particles.items),
            );
        }
        self.queue.write_buffer(
            &self.particle_time_buffer,
            0,
            bytemuck::bytes_of(&ParticleTimeUniform {
                time: [scene.particles.time, 0.0, 0.0, 0.0],
            }),
        );

        let aspect = self.config.width as f32 / self.config.height.max(1) as f32;
        let eye = scene.camera.eye_pos();
        let (right, up) = scene.camera.basis();
        let uniform = CameraUniform {
            view_proj: scene.camera.view_proj(aspect),
            eye: [eye[0], eye[1], eye[2], 1.0],
            right: [right[0], right[1], right[2], 0.0],
            up: [up[0], up[1], up[2], 0.0],
        };
        self.queue
            .write_buffer(&self.camera_buffer, 0, bytemuck::bytes_of(&uniform));
    }

    pub fn render(&mut self, scene: &mut TableScene, metrics: &mut Metrics) -> Result<()> {
        let start = Instant::now();
        self.update_scene(scene);

        metrics.textures_loaded = self.textures.loaded_count;
        metrics.textures_evicted = self.textures.evicted_count();
        metrics.active_card_textures = self.textures.active_card_textures();
        metrics.hand_cards_rendered = scene.last_hand_count;
        metrics.marks_rendered = scene.last_mark_count;
        metrics.dice_rendered = scene.frame_dice.len();
        metrics.auras_rendered = (self.aura_world_count + self.aura_hand_count) as usize;
        metrics.props_rendered = scene.frame_props.len();
        metrics.particles_active = scene.particles.active_count();
        metrics.quality = scene.options.quality.clone();

        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame)
            | wgpu::CurrentSurfaceTexture::Suboptimal(frame) => frame,
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                self.surface.configure(&self.device, &self.config);
                return Ok(());
            }
            wgpu::CurrentSurfaceTexture::Timeout
            | wgpu::CurrentSurfaceTexture::Occluded
            | wgpu::CurrentSurfaceTexture::Validation => return Ok(()),
        };

        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());

        self.view_overlay.write_uniform(&self.queue, [0.0, 0.0, 1.0, 1.0]);
        if self.popup_visible && self.popup_overlay.bind_group.is_some() {
            let lw = self.logical_size[0].max(1) as f32;
            let lh = self.logical_size[1].max(1) as f32;
            let [px, py, pw, ph] = self.popup_rect_logical;
            self.popup_overlay.write_uniform(
                &self.queue,
                [px as f32 / lw, py as f32 / lh, pw as f32 / lw, ph as f32 / lh],
            );
        }

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("tabletop frame encoder"),
            });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("tabletop single compositor pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.09,
                            g: 0.11,
                            b: 0.15,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            // 1. Environment (table, rim, mats, zone pads, opponent busts).
            if self.box_instance_count > 0 {
                pass.set_pipeline(&self.box_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.cube_vertex_buffer.slice(..));
                pass.set_vertex_buffer(1, self.box_instance_buffer.slice(..));
                pass.set_index_buffer(self.cube_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.cube_index_count, 0, 0..self.box_instance_count);
            }

            // 2. Custom textured playmats.
            if !self.textured_mats.is_empty() {
                pass.set_pipeline(&self.mat_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for (i, mat) in self.textured_mats.iter().enumerate() {
                    if let Some(bg) = self.textures.mat_bind_group(&mat.url) {
                        pass.set_bind_group(1, bg, &[]);
                        pass.set_bind_group(2, &self.mat_draw_slots[i].bind_group, &[]);
                        pass.draw(0..6, 0..1);
                    }
                }
            }

            // 3. 3D world cards (depth-tested).
            if self.card_world_count > 0 {
                pass.set_pipeline(&self.card_world_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.textures.card_bind_group, &[]);
                pass.set_vertex_buffer(0, self.cube_vertex_buffer.slice(..));
                pass.set_vertex_buffer(1, self.card_world_buffer.slice(..));
                pass.set_index_buffer(self.cube_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.cube_index_count, 0, 0..self.card_world_count);
            }

            // 4. World card auras (premultiplied blend, depth-tested).
            if self.aura_world_count > 0 {
                pass.set_pipeline(&self.aura_world_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.aura_world_buffer.slice(..));
                pass.draw(0..6, 0..self.aura_world_count);
            }

            // 5. 3D dice (depth-tested).
            if !self.die_draws.is_empty() {
                pass.set_pipeline(&self.die_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.die_assets.atlas_bind_group, &[]);
                pass.set_vertex_buffer(1, self.die_instance_buffer.slice(..));
                for (kind, start_inst, count) in &self.die_draws {
                    let mesh = self.die_assets.mesh(kind);
                    pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                    pass.draw_indexed(0..mesh.index_count, 0, *start_inst..(*start_inst + *count));
                }
            }

            // 6. Table marks (arrows and rings).
            if self.mark_index_count > 0 {
                pass.set_pipeline(&self.mark_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.mark_vertex_buffer.slice(..));
                pass.set_index_buffer(self.mark_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.mark_index_count, 0, 0..1);
            }

            // 7. Battle animation props (alpha-blended).
            if !self.prop_draws.is_empty() {
                pass.set_pipeline(&self.prop_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for (slot_idx, (look, is_rim)) in self.prop_draws.iter().enumerate() {
                    let entry = self.prop_library.get(look);
                    let mesh = if *is_rim {
                        entry.rim.as_ref().unwrap_or(&entry.main)
                    } else {
                        &entry.main
                    };
                    pass.set_bind_group(1, &self.prop_draw_slots[slot_idx].bind_group, &[]);
                    pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                    pass.draw_indexed(0..mesh.index_count, 0, 0..1);
                }
            }

            // 8. Battle particles (premultiplied blend, camera-facing billboards).
            if scene.particles.until > 0.0 {
                pass.set_pipeline(&self.particle_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.particle_bind_group, &[]);
                pass.set_vertex_buffer(0, self.particle_instance_buffer.slice(..));
                pass.draw(0..6, 0..MAX_PARTICLES as u32);
            }

            // 9. Hand card auras (always on top of the 3D table).
            if self.aura_hand_count > 0 {
                pass.set_pipeline(&self.aura_hand_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.aura_hand_buffer.slice(..));
                pass.draw(0..6, 0..self.aura_hand_count);
            }

            // 10. Screen-space hand cards (drawn back-to-front above the 3D table).
            if self.card_hand_count > 0 {
                pass.set_pipeline(&self.card_hand_pipeline);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.textures.card_bind_group, &[]);
                pass.set_vertex_buffer(0, self.cube_vertex_buffer.slice(..));
                pass.set_vertex_buffer(1, self.card_hand_buffer.slice(..));
                pass.set_index_buffer(self.cube_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.cube_index_count, 0, 0..self.card_hand_count);
            }

            // 11. Transparent CEF OSR UI overlay (+ optional popup).
            if let Some(bg) = &self.view_overlay.bind_group {
                pass.set_pipeline(&self.overlay_pipeline);
                pass.set_bind_group(0, bg, &[]);
                pass.draw(0..6, 0..1);
            }
            if self.popup_visible
                && let Some(bg) = &self.popup_overlay.bind_group
            {
                pass.set_pipeline(&self.overlay_pipeline);
                pass.set_bind_group(0, bg, &[]);
                pass.draw(0..6, 0..1);
            }
        }

        self.queue.submit(std::iter::once(encoder.finish()));
        self.queue.present(frame);
        let render_ms = start.elapsed().as_secs_f64() * 1000.0;
        metrics.render_pass_ms.push(render_ms);
        Ok(())
    }
}

fn create_depth_view(device: &wgpu::Device, width: u32, height: u32) -> wgpu::TextureView {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("tabletop depth"),
        size: wgpu::Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth24Plus,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    tex.create_view(&wgpu::TextureViewDescriptor::default())
}

fn unit_cube() -> (Vec<CubeVertex>, Vec<u16>) {
    let faces: &[([f32; 3], [[f32; 3]; 4])] = &[
        (
            [0.0, 1.0, 0.0],
            [
                [-1.0, 1.0, -1.0],
                [-1.0, 1.0, 1.0],
                [1.0, 1.0, 1.0],
                [1.0, 1.0, -1.0],
            ],
        ),
        (
            [0.0, -1.0, 0.0],
            [
                [-1.0, -1.0, 1.0],
                [-1.0, -1.0, -1.0],
                [1.0, -1.0, -1.0],
                [1.0, -1.0, 1.0],
            ],
        ),
        (
            [0.0, 0.0, 1.0],
            [
                [-1.0, -1.0, 1.0],
                [1.0, -1.0, 1.0],
                [1.0, 1.0, 1.0],
                [-1.0, 1.0, 1.0],
            ],
        ),
        (
            [0.0, 0.0, -1.0],
            [
                [1.0, -1.0, -1.0],
                [-1.0, -1.0, -1.0],
                [-1.0, 1.0, -1.0],
                [1.0, 1.0, -1.0],
            ],
        ),
        (
            [1.0, 0.0, 0.0],
            [
                [1.0, -1.0, 1.0],
                [1.0, -1.0, -1.0],
                [1.0, 1.0, -1.0],
                [1.0, 1.0, 1.0],
            ],
        ),
        (
            [-1.0, 0.0, 0.0],
            [
                [-1.0, -1.0, -1.0],
                [-1.0, -1.0, 1.0],
                [-1.0, 1.0, 1.0],
                [-1.0, 1.0, -1.0],
            ],
        ),
    ];
    let uvs = [[0.0, 0.0], [0.0, 1.0], [1.0, 1.0], [1.0, 0.0]];
    let mut verts = Vec::with_capacity(24);
    let mut indices = Vec::with_capacity(36);
    for (fi, (normal, corners)) in faces.iter().enumerate() {
        let base = (fi * 4) as u16;
        for (ci, pos) in corners.iter().enumerate() {
            verts.push(CubeVertex {
                pos: *pos,
                normal: *normal,
                uv: uvs[ci],
            });
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    (verts, indices)
}
