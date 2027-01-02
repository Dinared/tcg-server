use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;

use anyhow::{Context, Result};
use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;
use winit::window::Window;

use crate::background::{BackgroundAssets, BackgroundBatch, BackgroundInstance};
use crate::dice::{DieAssets, DieVertex};
use crate::effects::{
    AuraInstance, MAX_PARTICLES, ParticleInstance, PropLibrary, PropUniform, PropVertex,
};
use crate::figures::{
    FigureAssets, FigureUniform, GpuStaticMesh, between_transform, bezier_arc_length, bezier_tube,
};
use crate::holograms::{beaten_quad_mesh, card_note_mesh, flat_scrap_mesh, folded_paper_mesh};
use crate::metrics::Metrics;
use crate::models::{ModelLibrary, StaticVertex};
use crate::post::{AaMode, HDR_FORMAT, PostTargets, PostUniform};
use crate::room::{ClothVertex, LightingUniform, RoomAssets, SHADOW_LAYERS, ShadowPassUniform};
use crate::rt::{RtEngine, RtFigureInstance, RtFigureMesh, RtxGBufferPipelines, blas_input_usage};
use crate::scene::{
    BoxInstance, CARD_H, CARD_W, CardInstance, FrameDie, FrameProp, MAT_D, MAT_W, MarkVertex,
    TableScene, TexturedMatDraw, offset_hsl_srgb, parse_hex_color, srgb_to_linear_rgb,
};
use crate::sprites::SpriteVertex;
use crate::text::{
    DynamicTextureCache, TextTextureRequest, render_card_note_rgba, render_nameplate_rgba,
    render_paper_note_rgba, render_scrap_rgba, render_seat_portrait_rgba,
    render_vitals_badge_rgba,
};
use crate::textures::{
    TextureCache, TextureKind, TexturePriority, decode_base64, decode_png_linear_sheet,
};

const MAX_MAT_MARKS: usize = 64;
const MAX_MAT_WORDS: usize = 64;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct RoomUniform {
    kind: u32,
    _pad: [u32; 3],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct ClothUniform {
    center_yaw: [f32; 4],
    shade0_has_tex: [f32; 4],
    shade1_seat: [f32; 4],
    hem_rgb: [f32; 4],
    crop: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct MatPrintUniform {
    marks: [[f32; 4]; MAX_MAT_MARKS],
    looks: [[f32; 4]; MAX_MAT_MARKS],
    words: [[f32; 4]; MAX_MAT_WORDS],
    cells: [[f32; 4]; MAX_MAT_WORDS],
    counts: [u32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct SharedZoneUniform {
    pos_y: [f32; 4],
    print_size: [f32; 4],
    mark: [f32; 4],
    look: [f32; 4],
    words: [[f32; 4]; 4],
    cells: [[f32; 4]; 4],
    counts: [u32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct HoloUniform {
    pos_yaw: [f32; 4],
    size_foot: [f32; 4],
    uv_box: [f32; 4],
    params: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct PaperUniform {
    pos_scale: [f32; 4],
    quat: [f32; 4],
    tint_alpha: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct SpriteUniform {
    anchor_yaw: [f32; 4],
    scale_opacity: [f32; 4],
    offset: [f32; 4],
}

struct UniformSlot {
    buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
}

struct FigureDrawCmd {
    slot: usize,
    mesh: FigureMeshRef,
    tex_kind: FigureTexRef,
    cast_shadow: bool,
}

#[derive(Clone)]
enum FigureMeshRef {
    ChairFrame,
    ChairCushion,
    Body,
    Chest,
    UpperArm,
    Elbow,
    Forearm,
    Holding,
    Resting,
    Head,
    Mask,
    Billboard,
    Neck(usize),
}

#[derive(Clone)]
enum FigureTexRef {
    White,
    Wood,
    Giraffe,
    Portrait(String, usize),
    Nameplate(String, String),
    Vitals(String, bool),
}

struct PaperDrawCmd {
    slot: usize,
    mesh_kind: PaperMeshKind,
    tex_key: Option<(String, u8)>, // (cache_key, 0=paper, 1=scrap, 2=note)
    text: String,
    draw: String,
    tint: String,
    ink: String,
    hurt: bool,
}

#[derive(Clone)]
enum PaperMeshKind {
    Folded(String),
    Scrap(u32),
    Note,
    Beaten,
}

struct HoloDrawCmd {
    slot: usize,
    tex_url: Option<String>,
    vitals: Option<(usize, String, bool)>,
}

struct SpriteDrawCmd {
    slot: usize,
    url: String,
    time_ms: u32,
}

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

struct ScenePipelines {
    composite: wgpu::RenderPipeline,
    box_pipe: wgpu::RenderPipeline,
    mat: wgpu::RenderPipeline,
    card_world: wgpu::RenderPipeline,
    card_hand: wgpu::RenderPipeline,
    mark: wgpu::RenderPipeline,
    die: wgpu::RenderPipeline,
    aura_world: wgpu::RenderPipeline,
    aura_hand: wgpu::RenderPipeline,
    prop: wgpu::RenderPipeline,
    particle: wgpu::RenderPipeline,
    room: wgpu::RenderPipeline,
    table_wood: wgpu::RenderPipeline,
    table_inlay: wgpu::RenderPipeline,
    cloth: wgpu::RenderPipeline,
    shared_zone: wgpu::RenderPipeline,
    figure: wgpu::RenderPipeline,
    figure_billboard: wgpu::RenderPipeline,
    hologram: wgpu::RenderPipeline,
    paper: wgpu::RenderPipeline,
    sprite: wgpu::RenderPipeline,
    bg_static: wgpu::RenderPipeline,
    bg_card: wgpu::RenderPipeline,
    bg_instanced: wgpu::RenderPipeline,
}

pub struct Renderer {
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter_info: String,
    pub supports_dmabuf: bool,
    pub msaa4_supported: bool,
    pub rt_supported: bool,
    pub present_mode_name: String,
    pub textures: TextureCache,
    frame_index: u64,
    last_loaded_seen: u64,

    camera_buffer: wgpu::Buffer,
    camera_bind_group: wgpu::BindGroup,
    cube_vertex_buffer: wgpu::Buffer,
    cube_index_buffer: wgpu::Buffer,
    cube_index_count: u32,
    card_vertex_buffer: wgpu::Buffer,
    card_index_buffer: wgpu::Buffer,
    card_index_count: u32,
    post: PostTargets,
    post_buffer: wgpu::Buffer,
    post_uniform_bg: wgpu::BindGroup,
    post_linear_sampler: wgpu::Sampler,
    gtao_half_layout: wgpu::BindGroupLayout,
    gtao_apply_layout: wgpu::BindGroupLayout,
    dof_down_layout: wgpu::BindGroupLayout,
    single_tex_layout: wgpu::BindGroupLayout,
    composite_layout: wgpu::BindGroupLayout,
    depth_resolve_layout: wgpu::BindGroupLayout,
    smaa_weights_tex_layout: wgpu::BindGroupLayout,
    gtao_half_pipeline: wgpu::RenderPipeline,
    gtao_apply_pipeline: wgpu::RenderPipeline,
    dof_down_pipeline: wgpu::RenderPipeline,
    dof_wide_pipeline: wgpu::RenderPipeline,
    dof_fill_pipeline: wgpu::RenderPipeline,
    depth_resolve_pipeline: Option<wgpu::RenderPipeline>,
    fxaa_pipeline: wgpu::RenderPipeline,
    smaa_edge_pipeline: wgpu::RenderPipeline,
    smaa_weight_pipeline: wgpu::RenderPipeline,
    smaa_blend_pipeline: wgpu::RenderPipeline,
    pipelines_1x: ScenePipelines,
    pipelines_4x: Option<ScenePipelines>,

    box_instance_buffer: wgpu::Buffer,
    box_instance_capacity: usize,
    box_instance_count: u32,

    mat_uniform_layout: wgpu::BindGroupLayout,
    mat_draw_slots: Vec<MatDrawSlot>,
    textured_mats: Vec<TexturedMatDraw>,

    card_world_buffer: wgpu::Buffer,
    card_world_capacity: usize,
    card_world_count: u32,
    card_hand_buffer: wgpu::Buffer,
    card_hand_capacity: usize,
    card_hand_count: u32,

    mark_vertex_buffer: wgpu::Buffer,
    mark_vertex_capacity: usize,
    mark_index_buffer: wgpu::Buffer,
    mark_index_capacity: usize,
    mark_index_count: u32,

    die_assets: DieAssets,
    die_instance_buffer: wgpu::Buffer,
    die_instance_capacity: usize,
    die_draws: Vec<(String, u32, u32)>, // (kind, start_instance, count)

    aura_world_buffer: wgpu::Buffer,
    aura_world_capacity: usize,
    aura_world_count: u32,
    aura_hand_buffer: wgpu::Buffer,
    aura_hand_capacity: usize,
    aura_hand_count: u32,

    prop_library: PropLibrary,
    prop_uniform_layout: wgpu::BindGroupLayout,
    prop_draw_slots: Vec<PropDrawSlot>,
    prop_draws: Vec<(String, bool)>, // (look, has_rim)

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

    // M4 rendering assets & pipelines
    models: ModelLibrary,
    room: RoomAssets,
    lighting_buffer: wgpu::Buffer,
    #[allow(dead_code)]
    room_uniform_layout: wgpu::BindGroupLayout,
    room_slots: Vec<UniformSlot>,
    white_bind_group: wgpu::BindGroup,
    text_cache: DynamicTextureCache,

    shadow_pass_slots: Vec<UniformSlot>,
    shadow_static_pipeline: wgpu::RenderPipeline,
    shadow_room_pipeline: wgpu::RenderPipeline,
    shadow_card_pipeline: wgpu::RenderPipeline,
    shadow_figure_pipeline: wgpu::RenderPipeline,
    shadow_bg_instanced_pipeline: wgpu::RenderPipeline,
    shadows_dirty: bool,
    last_lighting: LightingUniform,
    cloth_uniform_layout: wgpu::BindGroupLayout,
    cloth_slots: Vec<UniformSlot>,
    mat_print_buffer: wgpu::Buffer,
    mat_print_layout: wgpu::BindGroupLayout,
    mat_print_bind_group: wgpu::BindGroup,
    mat_sheet_bind_group: wgpu::BindGroup,
    #[allow(dead_code)]
    mat_sheet_texture: wgpu::Texture,
    shared_zone_uniform_layout: wgpu::BindGroupLayout,
    shared_zone_slots: Vec<UniformSlot>,
    shared_zone_count: usize,

    figure_assets: FigureAssets,
    figure_uniform_layout: wgpu::BindGroupLayout,
    figure_slots: Vec<UniformSlot>,
    figure_uniforms: Vec<FigureUniform>,
    figure_draws: Vec<FigureDrawCmd>,
    neck_meshes: Vec<GpuStaticMesh>,

    last_box_instances: Vec<BoxInstance>,
    last_world_cards: Vec<CardInstance>,
    last_die_instances: Vec<(String, [f32; 4], [f32; 4])>,
    last_view_proj: [[f32; 4]; 4],
    prev_view_proj: [[f32; 4]; 4],
    prev_rtx_active: bool,
    rtx_gb_pipelines: Option<RtxGBufferPipelines>,
    rt: Option<RtEngine>,

    hologram_uniform_layout: wgpu::BindGroupLayout,
    hologram_slots: Vec<UniformSlot>,
    hologram_draws: Vec<HoloDrawCmd>,

    paper_uniform_layout: wgpu::BindGroupLayout,
    paper_slots: Vec<UniformSlot>,
    paper_draws: Vec<PaperDrawCmd>,
    paper_folded_cache: HashMap<String, GpuStaticMesh>,
    scrap_meshes: Vec<GpuStaticMesh>,
    note_mesh: GpuStaticMesh,
    beaten_mesh: GpuStaticMesh,

    sprite_uniform_layout: wgpu::BindGroupLayout,
    sprite_slots: Vec<UniformSlot>,
    sprite_draws: Vec<SpriteDrawCmd>,

    pub bg: BackgroundAssets,
    bg_instance_buffer: wgpu::Buffer,
    bg_instance_capacity: usize,
    bg_batch: BackgroundBatch,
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

        let adapter_limits = adapter.limits();
        let rt_supported = adapter
            .features()
            .contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)
            && adapter_limits.max_acceleration_structures_per_shader_stage >= 1
            && adapter_limits.max_tlas_instance_count >= 1024;

        #[allow(unused_mut)]
        let mut required_features = wgpu::Features::empty();
        #[cfg(target_os = "linux")]
        if supports_dmabuf {
            required_features |= wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF;
        }
        let (required_limits, experimental_features) = if rt_supported {
            required_features |= wgpu::Features::EXPERIMENTAL_RAY_QUERY;
            (
                wgpu::Limits::default().using_acceleration_structure_values(adapter_limits),
                // Safety: adapter advertised `EXPERIMENTAL_RAY_QUERY` and we restrict ray queries
                // strictly to opaque triangle BLASes in `rtx.wgsl`.
                unsafe { wgpu::ExperimentalFeatures::enabled() },
            )
        } else {
            (wgpu::Limits::default(), wgpu::ExperimentalFeatures::disabled())
        };

        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("tabletop-desktop device"),
            required_features,
            required_limits,
            experimental_features,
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
        let supports_msaa4 = |fmt: wgpu::TextureFormat, need_resolve: bool| {
            let flags = adapter.get_texture_format_features(fmt).flags;
            flags.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_X4)
                && (!need_resolve
                    || flags.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE))
        };
        let msaa4_supported = supports_msaa4(HDR_FORMAT, true)
            && supports_msaa4(wgpu::TextureFormat::Depth24Plus, false)
            && supports_msaa4(format, true);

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
        } else if caps.present_modes.contains(&wgpu::PresentMode::FifoRelaxed) {
            wgpu::PresentMode::FifoRelaxed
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

        let models = ModelLibrary::load_embedded().context("load embedded GLB models")?;
        let room = RoomAssets::new(&device, &queue, &models, &textures.mat_layout)
            .context("create room assets")?;
        let lighting_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("lighting uniform"),
            contents: bytemuck::bytes_of(&LightingUniform::default()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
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
            label: Some("camera+lighting bind group layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                    count: None,
                },
            ],
        });
        let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("camera+lighting bind group"),
            layout: &camera_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: camera_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: lighting_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&room.shadow_array_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&room.shadow_sampler),
                },
            ],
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

        let card_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("card pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&textures.card_layout)],
            immediate_size: 0,
        });

        let (cube_verts, cube_indices) = unit_cube();
        let blas_usage = blas_input_usage(&device);
        let cube_vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cube vertices"),
            contents: bytemuck::cast_slice(&cube_verts),
            usage: wgpu::BufferUsages::VERTEX | blas_usage,
        });
        let cube_index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cube indices"),
            contents: bytemuck::cast_slice(&cube_indices),
            usage: wgpu::BufferUsages::INDEX | blas_usage,
        });
        let (card_verts, card_indices) = build_rounded_card_mesh();
        let card_vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("rounded card vertices"),
            contents: bytemuck::cast_slice(&card_verts),
            usage: wgpu::BufferUsages::VERTEX | blas_usage,
        });
        let card_index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("rounded card indices"),
            contents: bytemuck::cast_slice(&card_indices),
            usage: wgpu::BufferUsages::INDEX | blas_usage,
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
        let particle_instance_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("particle instances"),
            size: (MAX_PARTICLES * size_of::<ParticleInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let post_linear_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("post linear sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let post_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("post uniform"),
            contents: bytemuck::bytes_of(&PostUniform {
                lens_ends: [1.0, 1.0, 0.3, 130.0],
                dof_range: [10.0, 42.0, 0.0, 0.0],
                full_size: [width as f32, height as f32, 1.0 / width as f32, 1.0 / height as f32],
                half_size: [
                    width.div_ceil(2) as f32,
                    height.div_ceil(2) as f32,
                    1.0 / width.div_ceil(2) as f32,
                    1.0 / height.div_ceil(2) as f32,
                ],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let post_uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post uniform only layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let post_uniform_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("post uniform only bg"),
            layout: &post_uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: post_buffer.as_entire_binding(),
            }],
        });
        let post_bgl_depth = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Depth,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let post_bgl_unfilter = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let post_bgl_uni = wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        let gtao_half_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gtao half layout"),
            entries: &[post_bgl_uni, post_bgl_depth(1)],
        });
        let gtao_apply_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("gtao apply layout"),
            entries: &[post_bgl_uni, post_bgl_depth(1), post_bgl_unfilter(2)],
        });
        let dof_down_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("dof down layout"),
            entries: &[post_bgl_uni, post_bgl_depth(1), post_bgl_unfilter(2)],
        });
        let single_tex_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post single linear tex layout"),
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
        let composite_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("composite tonemap layout"),
            entries: &[post_bgl_uni, post_bgl_depth(1), post_bgl_unfilter(2), post_bgl_unfilter(3)],
        });
        let depth_resolve_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("depth resolve layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Depth,
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: true,
                },
                count: None,
            }],
        });
        let smaa_weights_tex_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("smaa weights texture layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: false },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
        });
        let post = PostTargets::new(
            &device,
            width,
            height,
            format,
            msaa4_supported,
            &post_buffer,
            &post_linear_sampler,
            &gtao_half_layout,
            &gtao_apply_layout,
            &dof_down_layout,
            &single_tex_layout,
            &composite_layout,
            &depth_resolve_layout,
            &smaa_weights_tex_layout,
        );
        let aa_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("anti-aliasing shaders"),
            source: wgpu::ShaderSource::Wgsl(include_str!("aa.wgsl").into()),
        });
        let mk_aa_pipe = |label: &str,
                          bgls: &[Option<&wgpu::BindGroupLayout>],
                          fs: &str,
                          target_fmt: wgpu::TextureFormat| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: bgls,
                immediate_size: 0,
            });
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &aa_shader,
                    entry_point: Some("vs_aa_fullscreen"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    ..Default::default()
                },
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &aa_shader,
                    entry_point: Some(fs),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: target_fmt,
                        blend: Some(wgpu::BlendState::REPLACE),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let depth_resolve_pipeline = msaa4_supported.then(|| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("depth resolve pipeline layout"),
                bind_group_layouts: &[Some(&depth_resolve_layout)],
                immediate_size: 0,
            });
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("depth resolve pipeline"),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &aa_shader,
                    entry_point: Some("vs_aa_fullscreen"),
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
                    depth_compare: Some(wgpu::CompareFunction::Always),
                    stencil: wgpu::StencilState::default(),
                    bias: wgpu::DepthBiasState::default(),
                }),
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &aa_shader,
                    entry_point: Some("fs_resolve_depth"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[],
                }),
                multiview_mask: None,
                cache: None,
            })
        });
        let fxaa_pipeline = mk_aa_pipe(
            "fxaa pipeline",
            &[Some(&post_uniform_layout), Some(&single_tex_layout)],
            "fs_fxaa",
            format,
        );
        let smaa_edge_pipeline = mk_aa_pipe(
            "smaa edge pipeline",
            &[Some(&post_uniform_layout), Some(&single_tex_layout)],
            "fs_smaa_edge",
            wgpu::TextureFormat::Rg8Unorm,
        );
        let smaa_weight_pipeline = mk_aa_pipe(
            "smaa weight pipeline",
            &[Some(&post_uniform_layout), Some(&single_tex_layout)],
            "fs_smaa_weight",
            wgpu::TextureFormat::Rgba8Unorm,
        );
        let smaa_blend_pipeline = mk_aa_pipe(
            "smaa blend pipeline",
            &[
                Some(&post_uniform_layout),
                Some(&single_tex_layout),
                Some(&smaa_weights_tex_layout),
            ],
            "fs_smaa_blend",
            format,
        );
        let mk_post_pipe = |label: &str,
                            bgls: &[Option<&wgpu::BindGroupLayout>],
                            fs: &str,
                            target_fmt: wgpu::TextureFormat,
                            blend: wgpu::BlendState| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: bgls,
                immediate_size: 0,
            });
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_fullscreen"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    ..Default::default()
                },
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some(fs),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: target_fmt,
                        blend: Some(blend),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        let ao_mul_blend = wgpu::BlendState {
            color: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::Dst,
                dst_factor: wgpu::BlendFactor::Zero,
                operation: wgpu::BlendOperation::Add,
            },
            alpha: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::Zero,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
        };
        let gtao_half_pipeline = mk_post_pipe(
            "gtao half pipeline",
            &[Some(&gtao_half_layout)],
            "fs_gtao_half",
            wgpu::TextureFormat::R8Unorm,
            wgpu::BlendState::REPLACE,
        );
        let gtao_apply_pipeline = mk_post_pipe(
            "gtao apply pipeline",
            &[Some(&gtao_apply_layout)],
            "fs_gtao_apply",
            HDR_FORMAT,
            ao_mul_blend,
        );
        let dof_down_pipeline = mk_post_pipe(
            "dof down pipeline",
            &[Some(&dof_down_layout)],
            "fs_dof_down",
            HDR_FORMAT,
            wgpu::BlendState::REPLACE,
        );
        let dof_wide_pipeline = mk_post_pipe(
            "dof wide pipeline",
            &[Some(&post_uniform_layout), Some(&single_tex_layout)],
            "fs_dof_wide",
            HDR_FORMAT,
            wgpu::BlendState::REPLACE,
        );
        let dof_fill_pipeline = mk_post_pipe(
            "dof fill pipeline",
            &[Some(&post_uniform_layout), Some(&single_tex_layout)],
            "fs_dof_fill",
            HDR_FORMAT,
            wgpu::BlendState::REPLACE,
        );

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
            depth_stencil: None,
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

        // ---- M4 pipelines & shared assets ----
        let white_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("1x1 white fallback"),
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &white_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            &[255, 255, 255, 255],
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
        );
        let white_view = white_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let white_sampler = device.create_sampler(&wgpu::SamplerDescriptor::default());
        let white_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("1x1 white bind group"),
            layout: &textures.mat_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&white_view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&white_sampler) },
            ],
        });

        let text_cache = DynamicTextureCache::new(&device, textures.mat_layout.clone());
        let static_vlayout = wgpu::VertexBufferLayout {
            array_stride: size_of::<StaticVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2, 3 => Float32x4],
        };
        let uniform_only_layout = |label: &str| {
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some(label),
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
            })
        };
        let room_uniform_layout = uniform_only_layout("room uniform layout");
        let cloth_uniform_layout = uniform_only_layout("cloth uniform layout");
        let figure_uniform_layout = uniform_only_layout("figure uniform layout");
        let hologram_uniform_layout = uniform_only_layout("hologram uniform layout");
        let paper_uniform_layout = uniform_only_layout("paper uniform layout");
        let sprite_uniform_layout = uniform_only_layout("sprite uniform layout");

        let mut room_slots = Vec::with_capacity(room.submeshes.len());
        for sub in &room.submeshes {
            let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("room kind uniform"),
                contents: bytemuck::bytes_of(&RoomUniform { kind: sub.kind, _pad: [0; 3] }),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("room kind bind group"),
                layout: &room_uniform_layout,
                entries: &[wgpu::BindGroupEntry { binding: 0, resource: buffer.as_entire_binding() }],
            });
            room_slots.push(UniformSlot { buffer, bind_group });
        }

        let shadow_depth_state = wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: Some(true),
            depth_compare: Some(wgpu::CompareFunction::Less),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState { constant: 2, slope_scale: 2.0, clamp: 0.0 },
        };
        let shadow_pass_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("shadow pass uniform layout"),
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
        let mut shadow_pass_slots = Vec::with_capacity(SHADOW_LAYERS as usize);
        for _ in 0..SHADOW_LAYERS {
            let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("shadow pass uniform"),
                contents: bytemuck::bytes_of(&ShadowPassUniform {
                    light_view_proj: [[0.0; 4]; 4],
                }),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("shadow pass bind group"),
                layout: &shadow_pass_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            shadow_pass_slots.push(UniformSlot { buffer, bind_group });
        }
        let shadow_static_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shadow static layout"),
            bind_group_layouts: &[Some(&shadow_pass_layout)],
            immediate_size: 0,
        });
        let shadow_static_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow static pipeline"),
            layout: Some(&shadow_static_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_shadow_static"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(static_vlayout.clone())],
            },
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
            depth_stencil: Some(shadow_depth_state.clone()),
            multisample: wgpu::MultisampleState::default(),
            fragment: None,
            multiview_mask: None,
            cache: None,
        });
        let shadow_room_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow room pipeline"),
            layout: Some(&shadow_static_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_shadow_room"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(static_vlayout.clone())],
            },
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
            depth_stencil: Some(shadow_depth_state.clone()),
            multisample: wgpu::MultisampleState::default(),
            fragment: None,
            multiview_mask: None,
            cache: None,
        });
        let shadow_card_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow card pipeline"),
            layout: Some(&shadow_static_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_shadow_card"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[
                    Some(cube_vertex_layout.clone()),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<CardInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![3 => Float32x3, 4 => Float32, 5 => Float32x4, 6 => Sint32, 7 => Sint32, 8 => Uint32, 9 => Uint32, 10 => Float32x4],
                    }),
                ],
            },
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
            depth_stencil: Some(shadow_depth_state.clone()),
            multisample: wgpu::MultisampleState::default(),
            fragment: None,
            multiview_mask: None,
            cache: None,
        });
        let shadow_figure_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shadow figure layout"),
            bind_group_layouts: &[
                Some(&shadow_pass_layout),
                Some(&textures.mat_layout),
                Some(&figure_uniform_layout),
            ],
            immediate_size: 0,
        });
        let shadow_figure_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow figure pipeline"),
            layout: Some(&shadow_figure_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_shadow_figure"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(static_vlayout.clone())],
            },
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
            depth_stencil: Some(shadow_depth_state.clone()),
            multisample: wgpu::MultisampleState::default(),
            fragment: None,
            multiview_mask: None,
            cache: None,
        });
        let bg_inst_vlayout = wgpu::VertexBufferLayout {
            array_stride: size_of::<BackgroundInstance>() as u64,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &wgpu::vertex_attr_array![4 => Float32x4, 5 => Float32x4, 6 => Float32x4, 7 => Float32x4],
        };
        let shadow_bg_instanced_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow bg instanced pipeline"),
            layout: Some(&shadow_static_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_shadow_bg_instanced"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[Some(static_vlayout.clone()), Some(bg_inst_vlayout.clone())],
            },
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
            depth_stencil: Some(shadow_depth_state),
            multisample: wgpu::MultisampleState::default(),
            fragment: None,
            multiview_mask: None,
            cache: None,
        });

        let main_depth = |write: bool| Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24Plus,
            depth_write_enabled: Some(write),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        });

        let table_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("table pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&textures.mat_layout)],
            immediate_size: 0,
        });

        let mat_print_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("mat print uniform"),
            contents: bytemuck::bytes_of(&MatPrintUniform::zeroed()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let mat_sheet_texture = create_mat_sheet_texture(
            &device,
            &queue,
            &[(1, 1, vec![0, 0, 0, 255])],
        );
        let mat_sheet_view = mat_sheet_texture.create_view(&wgpu::TextureViewDescriptor::default());
        let mat_sheet_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mat sheet shared bind group"),
            layout: &textures.mat_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&mat_sheet_view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(textures.linear_aniso_sampler()) },
            ],
        });
        let mat_print_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("mat print layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let mat_print_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mat print bind group"),
            layout: &mat_print_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: mat_print_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&mat_sheet_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(textures.linear_aniso_sampler()) },
            ],
        });
        let shared_zone_uniform_layout = uniform_only_layout("shared zone uniform layout");

        let figure_assets = FigureAssets::new(&device, &queue, &models, &textures.mat_layout)
            .context("upload figure assets")?;
        let figure_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("figure pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&textures.mat_layout), Some(&figure_uniform_layout)],
            immediate_size: 0,
        });

        let scrap_meshes: Vec<GpuStaticMesh> = (0..8u32)
            .map(|k| GpuStaticMesh::upload(&device, &format!("scrap {k}"), &flat_scrap_mesh(k)))
            .collect();
        let note_mesh = GpuStaticMesh::upload(&device, "card note", &card_note_mesh());
        let beaten_mesh = GpuStaticMesh::upload(&device, "beaten quad", &beaten_quad_mesh());

        let bg = BackgroundAssets::new(&device, &queue, &models, &textures.mat_layout)
            .context("upload background assets")?;
        let bg_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("bg pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&textures.mat_layout)],
            immediate_size: 0,
        });
        let bg_instance_capacity = 2048usize;
        let bg_instance_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("bg instances"),
            size: (bg_instance_capacity * size_of::<BackgroundInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let composite_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("composite tonemap pipeline layout"),
            bind_group_layouts: &[Some(&composite_layout)],
            immediate_size: 0,
        });
        let room_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("room pipeline layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&room_uniform_layout)],
            immediate_size: 0,
        });
        let cloth_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("cloth pipeline layout"),
            bind_group_layouts: &[
                Some(&camera_layout),
                Some(&textures.mat_layout),
                Some(&cloth_uniform_layout),
                Some(&mat_print_layout),
            ],
            immediate_size: 0,
        });
        let shared_zone_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shared zone pipeline layout"),
            bind_group_layouts: &[
                Some(&camera_layout),
                Some(&textures.mat_layout),
                Some(&shared_zone_uniform_layout),
            ],
            immediate_size: 0,
        });
        let hologram_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hologram pipeline layout"),
            bind_group_layouts: &[
                Some(&camera_layout),
                Some(&textures.mat_layout),
                Some(&hologram_uniform_layout),
            ],
            immediate_size: 0,
        });
        let paper_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("paper pipeline layout"),
            bind_group_layouts: &[
                Some(&camera_layout),
                Some(&textures.mat_layout),
                Some(&paper_uniform_layout),
            ],
            immediate_size: 0,
        });
        let sprite_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sprite pipeline layout"),
            bind_group_layouts: &[
                Some(&camera_layout),
                Some(&textures.mat_layout),
                Some(&sprite_uniform_layout),
            ],
            immediate_size: 0,
        });

        let build_scene_pipelines = |sample_count: u32| -> ScenePipelines {
            let ms = wgpu::MultisampleState {
                count: sample_count,
                mask: !0,
                alpha_to_coverage_enabled: false,
            };
            let composite = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("composite tonemap pipeline"),
                layout: Some(&composite_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_fullscreen"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, ..Default::default() },
                depth_stencil: None,
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_composite_tonemap"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let box_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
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
                            attributes: &wgpu::vertex_attr_array![3 => Float32x3, 4 => Float32, 5 => Float32x3, 6 => Uint32, 7 => Float32x4],
                        }),
                    ],
                },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode: Some(wgpu::Face::Back), ..Default::default() },
                depth_stencil: Some(wgpu::DepthStencilState { format: wgpu::TextureFormat::Depth24Plus, depth_write_enabled: Some(true), depth_compare: Some(wgpu::CompareFunction::Less), stencil: wgpu::StencilState::default(), bias: wgpu::DepthBiasState::default() }),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_box"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let mat = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("playmat pipeline"),
                layout: Some(&mat_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_mat"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_mat"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let mk_card = |label: &str, target_fmt: wgpu::TextureFormat, depth_write: bool, depth_compare: wgpu::CompareFunction| {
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
                                attributes: &wgpu::vertex_attr_array![3 => Float32x3, 4 => Float32, 5 => Float32x4, 6 => Sint32, 7 => Sint32, 8 => Uint32, 9 => Uint32, 10 => Float32x4],
                            }),
                        ],
                    },
                    primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode: Some(wgpu::Face::Back), ..Default::default() },
                    depth_stencil: Some(wgpu::DepthStencilState { format: wgpu::TextureFormat::Depth24Plus, depth_write_enabled: Some(depth_write), depth_compare: Some(depth_compare), stencil: wgpu::StencilState::default(), bias: wgpu::DepthBiasState::default() }),
                    multisample: ms,
                    fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_card"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: target_fmt, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            let card_world = mk_card("card world pipeline", HDR_FORMAT, true, wgpu::CompareFunction::Less);
            let card_hand = mk_card("card hand pipeline", format, false, wgpu::CompareFunction::Always);
            let mark = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("mark pipeline"),
                layout: Some(&box_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_mark"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<MarkVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x4] })] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_mark"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let die = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("die pipeline"),
                layout: Some(&die_pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_die"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[
                        Some(wgpu::VertexBufferLayout { array_stride: size_of::<DieVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2, 3 => Float32x4] }),
                        Some(wgpu::VertexBufferLayout { array_stride: size_of::<DieInstance>() as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &wgpu::vertex_attr_array![4 => Float32x4, 5 => Float32x4] }),
                    ],
                },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode: Some(wgpu::Face::Back), ..Default::default() },
                depth_stencil: Some(wgpu::DepthStencilState { format: wgpu::TextureFormat::Depth24Plus, depth_write_enabled: Some(true), depth_compare: Some(wgpu::CompareFunction::Less), stencil: wgpu::StencilState::default(), bias: wgpu::DepthBiasState::default() }),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_die"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let mk_aura = |label: &str, depth_compare: wgpu::CompareFunction| {
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(label),
                    layout: Some(&box_pipeline_layout),
                    vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_aura"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<AuraInstance>() as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &wgpu::vertex_attr_array![0 => Float32x4, 1 => Float32x4, 2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Uint32] })] },
                    primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                    depth_stencil: Some(wgpu::DepthStencilState { format: wgpu::TextureFormat::Depth24Plus, depth_write_enabled: Some(false), depth_compare: Some(depth_compare), stencil: wgpu::StencilState::default(), bias: wgpu::DepthBiasState::default() }),
                    multisample: ms,
                    fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_aura"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(premul_blend), write_mask: wgpu::ColorWrites::ALL })] }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            let aura_world = mk_aura("aura world pipeline", wgpu::CompareFunction::LessEqual);
            let aura_hand = mk_aura("aura hand pipeline", wgpu::CompareFunction::Always);
            let prop = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("prop pipeline"),
                layout: Some(&prop_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_prop"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<PropVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32] })] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_prop"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let particle = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("particle pipeline"),
                layout: Some(&particle_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_particle"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<ParticleInstance>() as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &wgpu::vertex_attr_array![0 => Float32x4, 1 => Float32x4, 2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Float32x4] })] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_particle"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(premul_blend), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let room = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("room pipeline"),
                layout: Some(&room_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_room"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_room"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let mk_table = |label: &str, fs: &str| {
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(label),
                    layout: Some(&table_layout),
                    vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_table"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                    primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                    depth_stencil: main_depth(true),
                    multisample: ms,
                    fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some(fs), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            let table_wood = mk_table("table wood pipeline", "fs_table_wood");
            let table_inlay = mk_table("table inlay pipeline", "fs_table_inlay");
            let cloth = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("cloth pipeline"),
                layout: Some(&cloth_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_cloth"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<ClothVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2, 3 => Float32] })] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_cloth"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let shared_zone = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("shared zone pipeline"),
                layout: Some(&shared_zone_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_shared_zone"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_shared_zone"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let figure = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("figure opaque pipeline"),
                layout: Some(&figure_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_figure"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_figure"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let figure_billboard = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("figure billboard pipeline"),
                layout: Some(&figure_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_figure"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_figure"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let hologram = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("hologram pipeline"),
                layout: Some(&hologram_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_hologram"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_hologram"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let paper = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("paper pipeline"),
                layout: Some(&paper_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_paper"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_paper"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let sprite = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("sprite pipeline"),
                layout: Some(&sprite_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_sprite"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<SpriteVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2, 2 => Float32] })] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_sprite"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let bg_static = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("bg static pipeline"),
                layout: Some(&bg_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_bg_static"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_bg"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            });
            let mk_bg = |label: &str, cull_mode: Option<wgpu::Face>| {
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(label),
                    layout: Some(&bg_layout),
                    vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_bg_instanced"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone()), Some(bg_inst_vlayout.clone())] },
                    primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode, ..Default::default() },
                    depth_stencil: main_depth(true),
                    multisample: ms,
                    fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_bg"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &[Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL })] }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            let bg_card = mk_bg("bg card culled pipeline", Some(wgpu::Face::Back));
            let bg_instanced = mk_bg("bg instanced pipeline", None);
            ScenePipelines {
                composite,
                box_pipe,
                mat,
                card_world,
                card_hand,
                mark,
                die,
                aura_world,
                aura_hand,
                prop,
                particle,
                room,
                table_wood,
                table_inlay,
                cloth,
                shared_zone,
                figure,
                figure_billboard,
                hologram,
                paper,
                sprite,
                bg_static,
                bg_card,
                bg_instanced,
            }
        };
        let pipelines_1x = build_scene_pipelines(1);
        let pipelines_4x = msaa4_supported.then(|| build_scene_pipelines(4));

        let can_init_rtx = rt_supported && msaa4_supported && post.msaa.is_some();
        let rtx_gb_pipelines = can_init_rtx.then(|| {
            let ms4 = wgpu::MultisampleState {
                count: 4,
                mask: !0,
                alpha_to_coverage_enabled: false,
            };
            let gb_targets: [Option<wgpu::ColorTargetState>; 3] = [
                Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL }),
                Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL }),
                Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::REPLACE), write_mask: wgpu::ColorWrites::ALL }),
            ];
            let gb_shared_targets: [Option<wgpu::ColorTargetState>; 3] = [
                Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: Some(wgpu::BlendState::ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL }),
                Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: None, write_mask: wgpu::ColorWrites::empty() }),
                Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: None, write_mask: wgpu::ColorWrites::empty() }),
            ];
            let card_inst_vlayout = wgpu::VertexBufferLayout {
                array_stride: size_of::<CardInstance>() as u64,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &wgpu::vertex_attr_array![3 => Float32x3, 4 => Float32, 5 => Float32x4, 6 => Sint32, 7 => Sint32, 8 => Uint32, 9 => Uint32, 10 => Float32x4],
            };
            let box_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb box"),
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
                            attributes: &wgpu::vertex_attr_array![3 => Float32x3, 4 => Float32, 5 => Float32x3, 6 => Uint32, 7 => Float32x4],
                        }),
                    ],
                },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode: Some(wgpu::Face::Back), ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_box_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let mat = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb mat"),
                layout: Some(&mat_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_mat"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_mat_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let card_world = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb card"),
                layout: Some(&card_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_card"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(cube_vertex_layout.clone()), Some(card_inst_vlayout)] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode: Some(wgpu::Face::Back), ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_card_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let die = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb die"),
                layout: Some(&die_pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_die"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[
                        Some(wgpu::VertexBufferLayout { array_stride: size_of::<DieVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2, 3 => Float32x4] }),
                        Some(wgpu::VertexBufferLayout { array_stride: size_of::<DieInstance>() as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &wgpu::vertex_attr_array![4 => Float32x4, 5 => Float32x4] }),
                    ],
                },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode: Some(wgpu::Face::Back), ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_die_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let room_p = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb room"),
                layout: Some(&room_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_room"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_room_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let mk_table_gb = |label: &str, fs: &str| {
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(label),
                    layout: Some(&table_layout),
                    vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_table"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                    primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                    depth_stencil: main_depth(true),
                    multisample: ms4,
                    fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some(fs), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            let table_wood = mk_table_gb("rt gb table wood", "fs_table_wood_gb");
            let table_inlay = mk_table_gb("rt gb table inlay", "fs_table_inlay_gb");
            let cloth = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb cloth"),
                layout: Some(&cloth_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_cloth"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<ClothVertex>() as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2, 3 => Float32] })] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_cloth_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let shared_zone = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb shared zone"),
                layout: Some(&shared_zone_pipeline_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_shared_zone"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(false),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_shared_zone_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_shared_targets }),
                multiview_mask: None,
                cache: None,
            });
            let figure = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb figure"),
                layout: Some(&figure_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_figure"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_figure_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let bg_static = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("rt gb bg static"),
                layout: Some(&bg_layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_bg_static"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone())] },
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, cull_mode: None, ..Default::default() },
                depth_stencil: main_depth(true),
                multisample: ms4,
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_bg_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                multiview_mask: None,
                cache: None,
            });
            let mk_bg_gb = |label: &str, cull_mode: Option<wgpu::Face>| {
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(label),
                    layout: Some(&bg_layout),
                    vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_bg_instanced"), compilation_options: wgpu::PipelineCompilationOptions::default(), buffers: &[Some(static_vlayout.clone()), Some(bg_inst_vlayout.clone())] },
                    primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleList, front_face: wgpu::FrontFace::Ccw, cull_mode, ..Default::default() },
                    depth_stencil: main_depth(true),
                    multisample: ms4,
                    fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_bg_gb"), compilation_options: wgpu::PipelineCompilationOptions::default(), targets: &gb_targets }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            RtxGBufferPipelines {
                box_pipe,
                mat,
                card_world,
                die,
                room: room_p,
                table_wood,
                table_inlay,
                cloth,
                shared_zone,
                figure,
                bg_static,
                bg_card: mk_bg_gb("rt gb bg card", Some(wgpu::Face::Back)),
                bg_instanced: mk_bg_gb("rt gb bg inst", None),
            }
        });
        let rt = if can_init_rtx {
            let mut head = crate::figures::head_mesh(&models)?;
            crate::rt_face::sculpt(&mut head);
            Some(RtEngine::new(
                &device,
                width,
                height,
                &lighting_buffer,
                &post.msaa.as_ref().unwrap().depth_msaa_view,
                &room,
                cube_verts.len() as u32,
                cube_indices.len() as u32,
                card_verts.len() as u32,
                card_indices.len() as u32,
                &die_assets,
                &figure_assets,
                GpuStaticMesh::upload(&device, "RTX figure head", &head),
                &bg,
            ))
        } else {
            None
        };

        Ok(Self {
            surface,
            config,
            device,
            queue,
            adapter_info,
            supports_dmabuf,
            msaa4_supported,
            rt_supported: can_init_rtx,
            present_mode_name,
            textures,
            frame_index: 0,
            last_loaded_seen: 0,
            camera_buffer,
            camera_bind_group,
            cube_vertex_buffer,
            cube_index_buffer,
            cube_index_count: cube_indices.len() as u32,
            card_vertex_buffer,
            card_index_buffer,
            card_index_count: card_indices.len() as u32,
            post,
            post_buffer,
            post_uniform_bg,
            post_linear_sampler,
            gtao_half_layout,
            gtao_apply_layout,
            dof_down_layout,
            single_tex_layout,
            composite_layout,
            depth_resolve_layout,
            smaa_weights_tex_layout,
            gtao_half_pipeline,
            gtao_apply_pipeline,
            dof_down_pipeline,
            dof_wide_pipeline,
            dof_fill_pipeline,
            depth_resolve_pipeline,
            fxaa_pipeline,
            smaa_edge_pipeline,
            smaa_weight_pipeline,
            smaa_blend_pipeline,
            pipelines_1x,
            pipelines_4x,
            box_instance_buffer,
            box_instance_capacity,
            box_instance_count: 0,
            mat_uniform_layout,
            mat_draw_slots: Vec::new(),
            textured_mats: Vec::new(),
            card_world_buffer,
            card_world_capacity,
            card_world_count: 0,
            card_hand_buffer,
            card_hand_capacity,
            card_hand_count: 0,
            mark_vertex_buffer,
            mark_vertex_capacity,
            mark_index_buffer,
            mark_index_capacity,
            mark_index_count: 0,
            die_assets,
            die_instance_buffer,
            die_instance_capacity,
            die_draws: Vec::new(),
            aura_world_buffer,
            aura_world_capacity,
            aura_world_count: 0,
            aura_hand_buffer,
            aura_hand_capacity,
            aura_hand_count: 0,
            prop_library,
            prop_uniform_layout,
            prop_draw_slots: Vec::new(),
            prop_draws: Vec::new(),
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
            models,
            room,
            lighting_buffer,
            room_uniform_layout,
            room_slots,
            white_bind_group,
            text_cache,
            shadow_pass_slots,
            shadow_static_pipeline,
            shadow_room_pipeline,
            shadow_card_pipeline,
            shadow_figure_pipeline,
            shadow_bg_instanced_pipeline,
            shadows_dirty: true,
            last_lighting: LightingUniform::default(),
            cloth_uniform_layout,
            cloth_slots: Vec::new(),
            mat_print_buffer,
            mat_print_layout,
            mat_print_bind_group,
            mat_sheet_bind_group,
            mat_sheet_texture,
            shared_zone_uniform_layout,
            shared_zone_slots: Vec::new(),
            shared_zone_count: 0,
            figure_assets,
            figure_uniform_layout,
            figure_slots: Vec::new(),
            figure_uniforms: Vec::new(),
            figure_draws: Vec::new(),
            neck_meshes: Vec::new(),
            last_box_instances: Vec::new(),
            last_world_cards: Vec::new(),
            last_die_instances: Vec::new(),
            last_view_proj: [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]],
            prev_view_proj: [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]],
            prev_rtx_active: false,
            rtx_gb_pipelines,
            rt,
            hologram_uniform_layout,
            hologram_slots: Vec::new(),
            hologram_draws: Vec::new(),
            paper_uniform_layout,
            paper_slots: Vec::new(),
            paper_draws: Vec::new(),
            paper_folded_cache: HashMap::new(),
            scrap_meshes,
            note_mesh,
            beaten_mesh,
            sprite_uniform_layout,
            sprite_slots: Vec::new(),
            sprite_draws: Vec::new(),
            bg,
            bg_instance_buffer,
            bg_instance_capacity,
            bg_batch: BackgroundBatch::default(),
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
        self.post = PostTargets::new(
            &self.device,
            width,
            height,
            self.config.format,
            self.msaa4_supported,
            &self.post_buffer,
            &self.post_linear_sampler,
            &self.gtao_half_layout,
            &self.gtao_apply_layout,
            &self.dof_down_layout,
            &self.single_tex_layout,
            &self.composite_layout,
            &self.depth_resolve_layout,
            &self.smaa_weights_tex_layout,
        );
        if let (Some(rt), Some(msaa)) = (&mut self.rt, &self.post.msaa) {
            rt.resize(
                &self.device,
                width,
                height,
                &self.lighting_buffer,
                &msaa.depth_msaa_view,
            );
        }
    }

    pub fn mark_shadows_dirty(&mut self) {
        self.shadows_dirty = true;
    }

    pub fn clear_popup(&mut self) {
        self.popup_visible = false;
        self.popup_overlay.clear();
    }

    pub fn sync_textures_for_scene(&mut self, scene: &TableScene) {
        let mut active_card_urls = HashSet::new();
        let mut active_art_urls = HashSet::new();
        let mut active_sprite_urls = HashSet::new();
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
        for fig in &scene.frame_figures {
            if !fig.portrait_url.is_empty() {
                requests.push((
                    fig.portrait_url.clone(),
                    TexturePriority::PileOrBackOrMat,
                    TextureKind::Portrait,
                ));
            }
        }
        for holo in &scene.frame_holograms {
            if let Some(url) = holo.art_url.as_ref().or(holo.card_front_url.as_ref()) {
                active_art_urls.insert(url.clone());
                requests.push((url.clone(), TexturePriority::TableFace, TextureKind::Art));
            }
        }
        for sp in &scene.frame_sprites {
            if !sp.front_url.is_empty() {
                active_sprite_urls.insert(sp.front_url.clone());
                requests.push((sp.front_url.clone(), TexturePriority::TableFace, TextureKind::Sprite));
            }
            if !sp.back_url.is_empty() {
                active_sprite_urls.insert(sp.back_url.clone());
                requests.push((sp.back_url.clone(), TexturePriority::TableFace, TextureKind::Sprite));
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
        self.textures.sync_active_urls_with_extras(
            &self.queue,
            &active_card_urls,
            &active_art_urls,
            &active_sprite_urls,
            &requests,
            self.frame_index,
        );
    }

    pub fn sync_background_instances(&mut self) {
        let batch = self.bg.collect_batch();
        if batch.instances.len() > self.bg_instance_capacity {
            self.bg_instance_capacity = batch.instances.len().next_power_of_two();
            self.bg_instance_buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("bg instances"),
                size: (self.bg_instance_capacity * size_of::<BackgroundInstance>()) as u64,
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
        }
        if !batch.instances.is_empty() {
            self.queue.write_buffer(
                &self.bg_instance_buffer,
                0,
                bytemuck::cast_slice(&batch.instances),
            );
        }
        self.bg_batch = batch;
    }

    fn ensure_uniform_slots(
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        slots: &mut Vec<UniformSlot>,
        count: usize,
        size: usize,
        label: &str,
    ) {
        while slots.len() < count {
            let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: size as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            slots.push(UniformSlot { buffer, bind_group });
        }
    }

    pub fn clear_mat_print_sheet(&mut self) {
        self.apply_mat_print_mips(&[(1, 1, vec![0, 0, 0, 255])]);
    }

    pub fn set_mat_print_sheet(&mut self, png_base64: &str) {
        if let Some(mips) = decode_png_linear_sheet(png_base64) {
            self.apply_mat_print_mips(&mips);
        } else {
            self.clear_mat_print_sheet();
        }
    }

    pub fn take_pending_text_requests(&mut self) -> Vec<TextTextureRequest> {
        self.text_cache.take_pending_requests()
    }

    pub fn requeue_unupgraded_text(&mut self) {
        self.text_cache.requeue_unupgraded();
    }

    pub fn set_text_texture_png(&mut self, key: &str, png_base64: &str) -> Option<(u32, u32)> {
        let bytes = decode_base64(png_base64)?;
        let rgba = image::load_from_memory(&bytes).ok()?.to_rgba8();
        let (w, h) = (rgba.width(), rgba.height());
        if w == 0 || h == 0 || w > 1024 || h > 1024 {
            return None;
        }
        self.text_cache.upsert_upgraded_rgba(
            &self.device,
            &self.queue,
            key,
            self.frame_index,
            w,
            h,
            rgba.into_raw(),
        );
        Some((w, h))
    }

    fn apply_mat_print_mips(&mut self, mips: &[(u32, u32, Vec<u8>)]) {
        let tex = create_mat_sheet_texture(&self.device, &self.queue, mips);
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        self.mat_sheet_bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mat sheet shared bind group"),
            layout: &self.textures.mat_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(self.textures.linear_aniso_sampler()) },
            ],
        });
        self.mat_print_bind_group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mat print bind group"),
            layout: &self.mat_print_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.mat_print_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(self.textures.linear_aniso_sampler()) },
            ],
        });
        self.mat_sheet_texture = tex;
    }

    fn upload_m4_frame(&mut self, scene: &TableScene) {
        // 0. Shared playmat print marks & SDF word descriptors
        let mut mp = MatPrintUniform::zeroed();
        let mark_count = scene.mat_print.marks.len().min(MAX_MAT_MARKS);
        for (i, m) in scene.mat_print.marks.iter().take(mark_count).enumerate() {
            mp.marks[i] = [m.x, m.z, m.half_w, m.half_h];
            mp.looks[i] = [m.radius, m.line, m.line_alpha, m.fill_alpha];
        }
        let word_count = scene.mat_print.words.len().min(MAX_MAT_WORDS);
        for (i, w) in scene.mat_print.words.iter().take(word_count).enumerate() {
            mp.words[i] = [w.x, w.z, w.half_w, w.half_h];
            mp.cells[i] = [w.cell_x, w.cell_y, w.alpha, 0.0];
        }
        mp.counts = [mark_count as u32, word_count as u32, 0, 0];
        self.queue
            .write_buffer(&self.mat_print_buffer, 0, bytemuck::bytes_of(&mp));

        // 1. Cloth mats
        Self::ensure_uniform_slots(&self.device, &self.cloth_uniform_layout, &mut self.cloth_slots, scene.cloth_mats.len(), size_of::<ClothUniform>(), "cloth uniform");
        for (i, mat) in scene.cloth_mats.iter().enumerate() {
            let pic_size = mat
                .url
                .as_deref()
                .and_then(|u| self.textures.mat_bind_group_and_size(u))
                .map(|(_, w, h)| (w, h));
            let has_tex = pic_size.is_some();
            let crop = if let Some((pw, ph)) = pic_size {
                let wide = (pw.max(1) as f32 / ph.max(1) as f32) / (MAT_W / MAT_D);
                [(1.0 / wide).min(1.0), wide.min(1.0)]
            } else {
                [1.0, 1.0]
            };
            let srgb = [mat.color[0], mat.color[1], mat.color[2]];
            let shade0 = offset_hsl_srgb(srgb, -0.1);
            let shade1 = offset_hsl_srgb(srgb, 0.12);
            let lin = srgb_to_linear_rgb(srgb);
            self.queue.write_buffer(
                &self.cloth_slots[i].buffer,
                0,
                bytemuck::bytes_of(&ClothUniform {
                    center_yaw: [mat.center[0], mat.center[1], mat.center[2], mat.yaw],
                    shade0_has_tex: [shade0[0], shade0[1], shade0[2], f32::from(has_tex)],
                    shade1_seat: [shade1[0], shade1[1], shade1[2], mat.seat_index as f32],
                    hem_rgb: [lin[0] * 0.3, lin[1] * 0.3, lin[2] * 0.3, 0.0],
                    crop: [crop[0], crop[1], 0.0, 0.0],
                }),
            );
        }

        // 1b. Shared zone printed quads beside the mats on the wood tabletop
        let shared_len = scene.mat_print.shared.len();
        Self::ensure_uniform_slots(
            &self.device,
            &self.shared_zone_uniform_layout,
            &mut self.shared_zone_slots,
            shared_len,
            size_of::<SharedZoneUniform>(),
            "shared zone uniform",
        );
        self.shared_zone_count = shared_len;
        let shared_w = CARD_W + 0.06;
        let shared_h = CARD_H + 0.06;
        for (i, sz) in scene.mat_print.shared.iter().enumerate() {
            let mut su = SharedZoneUniform::zeroed();
            su.pos_y = [scene.room_edge + sz.x, -0.028, sz.z, 0.0];
            su.print_size = [shared_w, shared_h, 0.0, 0.0];
            su.mark = [sz.mark.x, sz.mark.z, sz.mark.half_w, sz.mark.half_h];
            su.look = [sz.mark.radius, sz.mark.line, sz.mark.line_alpha, sz.mark.fill_alpha];
            let wc = sz.words.len().min(4);
            for (wi, w) in sz.words.iter().take(wc).enumerate() {
                su.words[wi] = [w.x, w.z, w.half_w, w.half_h];
                su.cells[wi] = [w.cell_x, w.cell_y, w.alpha, 0.0];
            }
            su.counts = [wc as u32, 0, 0, 0];
            self.queue.write_buffer(
                &self.shared_zone_slots[i].buffer,
                0,
                bytemuck::bytes_of(&su),
            );
        }

        // 2. Figures
        self.figure_draws.clear();
        self.neck_meshes.clear();
        let mut fig_uniforms: Vec<FigureUniform> = Vec::new();
        for fig in &scene.frame_figures {
            let online = u32::from(fig.online);
            let mut push = |mesh: FigureMeshRef, tex_kind: FigureTexRef, part_pos: [f32; 3], scale_x: f32, scale_y: f32, quat: [f32; 4], kind: u32, green: f32| {
                let slot = fig_uniforms.len();
                fig_uniforms.push(FigureUniform {
                    seat_pos_yaw: [fig.seat_pos[0], fig.seat_pos[1], fig.seat_pos[2], fig.seat_yaw],
                    part_pos_scale: [part_pos[0], part_pos[1], part_pos[2], scale_y],
                    part_quat: quat,
                    color_tint: [1.0, 1.0, 1.0, 1.0],
                    flags: [kind, green.to_bits(), scale_x.to_bits(), online],
                });
                self.figure_draws.push(FigureDrawCmd { slot, mesh, tex_kind, cast_shadow: true });
            };
            let id_q = [0.0, 0.0, 0.0, 1.0];
            let chest_q = [0.0, (fig.chest_yaw * 0.5).sin(), 0.0, (fig.chest_yaw * 0.5).cos()];
            let mut neck_draw: Option<(usize, f32, bool)> = None;
            if fig.kind != "watcher" {
                push(FigureMeshRef::ChairFrame, FigureTexRef::Wood, [0.0; 3], 1.0, 1.0, id_q, 1, 0.0);
                push(FigureMeshRef::ChairCushion, FigureTexRef::White, [0.0; 3], 1.0, 1.0, id_q, 2, 0.0);
                push(FigureMeshRef::Body, FigureTexRef::White, [0.0; 3], 1.0, 1.0, id_q, 0, 0.0);
                push(FigureMeshRef::Chest, FigureTexRef::White, [0.0, 0.98, 3.25], 1.0, 1.0, chest_q, 0, 0.0);
                let neck_idx = self.neck_meshes.len();
                self.neck_meshes.push(GpuStaticMesh::upload(&self.device, "figure neck", &bezier_tube(fig.neck, 48, 10, 0.062)));
                let repeat_u = (bezier_arc_length(fig.neck, 48) / 0.8).round().max(1.0);
                neck_draw = Some((neck_idx, repeat_u, fig.kind != "own"));
                for (ai, arm) in fig.arms.iter().enumerate() {
                    let (up_p, up_q, up_sy) = between_transform(arm.shoulder, arm.elbow, self.figure_assets.upper_arm.min_y, self.figure_assets.upper_arm.max_y);
                    push(FigureMeshRef::UpperArm, FigureTexRef::White, up_p, 1.0, up_sy, up_q, 3, arm.green);
                    push(FigureMeshRef::Elbow, FigureTexRef::White, arm.elbow, 1.0, 1.0, up_q, 4, arm.green);
                    let (fo_p, fo_q, fo_sy) = between_transform(arm.elbow, arm.hand, self.figure_assets.forearm.min_y, self.figure_assets.forearm.max_y);
                    push(FigureMeshRef::Forearm, FigureTexRef::White, fo_p, 1.0, fo_sy, fo_q, 3, arm.green);
                    let sx = if ai == 0 { -1.0 } else { 1.0 };
                    push(if arm.holding { FigureMeshRef::Holding } else { FigureMeshRef::Resting }, FigureTexRef::White, arm.hand, sx, 1.0, arm.hand_quat, 4, arm.green);
                }
            }
            if fig.kind != "own" {
                push(FigureMeshRef::Head, FigureTexRef::White, fig.head_pos, 1.0, fig.head_scale_y, fig.head_quat, 0, 0.0);
                push(FigureMeshRef::Mask, FigureTexRef::Portrait(fig.portrait_url.clone(), fig.seat), fig.head_pos, 1.0, fig.head_scale_y, fig.head_quat, 5, 0.0);
                push(FigureMeshRef::Billboard, FigureTexRef::Nameplate(fig.label.clone(), fig.color.clone()), fig.label_pos, 1.575, 0.20, id_q, 6, 0.0);
            }
            if let Some((neck_idx, repeat_u, cast_shadow)) = neck_draw {
                let neck_slot = fig_uniforms.len();
                fig_uniforms.push(FigureUniform {
                    seat_pos_yaw: [fig.seat_pos[0], fig.seat_pos[1], fig.seat_pos[2], fig.seat_yaw],
                    part_pos_scale: [0.0, 0.0, 0.0, 1.0],
                    part_quat: id_q,
                    color_tint: [1.0, 1.0, 1.0, repeat_u],
                    flags: [7, fig.neck_spots.clamp(0.0, 1.0).to_bits(), 1.0_f32.to_bits(), online],
                });
                self.figure_draws.push(FigureDrawCmd {
                    slot: neck_slot,
                    mesh: FigureMeshRef::Neck(neck_idx),
                    tex_kind: FigureTexRef::Giraffe,
                    cast_shadow,
                });
            }
        }
        // 3. Holograms (and push glass vitals badge billboards into figure_draws before uploading figure_slots)
        self.hologram_draws.clear();
        Self::ensure_uniform_slots(&self.device, &self.hologram_uniform_layout, &mut self.hologram_slots, scene.frame_holograms.len(), size_of::<HoloUniform>(), "hologram uniform");
        for (i, h) in scene.frame_holograms.iter().enumerate() {
            let tex_url = h.art_url.clone().or_else(|| h.card_front_url.clone());
            self.queue.write_buffer(
                &self.hologram_slots[i].buffer,
                0,
                bytemuck::bytes_of(&HoloUniform {
                    pos_yaw: [h.pos[0], h.pos[1], h.pos[2], h.yaw],
                    size_foot: [h.w, h.h, h.foot, h.power],
                    uv_box: h.box_uv,
                    params: [h.light, h.time, f32::from(h.plain), -1.0],
                }),
            );
            if let Some(ref txt) = h.vitals_text {
                let slot = fig_uniforms.len();
                fig_uniforms.push(FigureUniform {
                    seat_pos_yaw: [0.0, 0.0, 0.0, 0.0],
                    part_pos_scale: [h.pos[0], h.pos[1] + h.h * 0.14, h.pos[2], 0.24],
                    part_quat: [0.0, 0.0, 0.0, 1.0],
                    color_tint: [1.0, 1.0, 1.0, 1.0],
                    flags: [6, 0.0_f32.to_bits(), 0.58_f32.to_bits(), 1],
                });
                self.figure_draws.push(FigureDrawCmd {
                    slot,
                    mesh: FigureMeshRef::Billboard,
                    tex_kind: FigureTexRef::Vitals(txt.clone(), h.vitals_hurt),
                    cast_shadow: false,
                });
            }
            let vitals_slot = h.vitals_text.as_ref().map(|txt| (i, txt.clone(), h.vitals_hurt));
            self.hologram_draws.push(HoloDrawCmd { slot: i, tex_url, vitals: vitals_slot });
        }
        Self::ensure_uniform_slots(&self.device, &self.figure_uniform_layout, &mut self.figure_slots, fig_uniforms.len(), size_of::<FigureUniform>(), "figure uniform");
        for (i, u) in fig_uniforms.iter().enumerate() {
            self.queue.write_buffer(&self.figure_slots[i].buffer, 0, bytemuck::bytes_of(u));
        }
        self.figure_uniforms = fig_uniforms;

        // 4. Papers, scraps, card notes, beaten quads
        self.paper_draws.clear();
        let total_papers = scene.frame_papers.len() + scene.frame_scraps.len();
        Self::ensure_uniform_slots(&self.device, &self.paper_uniform_layout, &mut self.paper_slots, total_papers, size_of::<PaperUniform>(), "paper uniform");
        let mut p_slot = 0usize;
        for p in &scene.frame_papers {
            if !self.paper_folded_cache.contains_key(&p.id) {
                self.paper_folded_cache.insert(p.id.clone(), GpuStaticMesh::upload(&self.device, "folded paper", &folded_paper_mesh(&p.id)));
            }
            let half = p.yaw * 0.5;
            self.queue.write_buffer(
                &self.paper_slots[p_slot].buffer,
                0,
                bytemuck::bytes_of(&PaperUniform {
                    pos_scale: [p.pos[0], p.pos[1], p.pos[2], p.scale],
                    quat: [0.0, half.sin(), 0.0, half.cos()],
                    tint_alpha: [1.0, 1.0, 1.0, 1.0],
                }),
            );
            self.paper_draws.push(PaperDrawCmd {
                slot: p_slot,
                mesh_kind: PaperMeshKind::Folded(p.id.clone()),
                tex_key: Some((format!("paper:{}:{}", p.hurt, p.text), 0)),
                text: p.text.clone(),
                draw: String::new(),
                tint: String::new(),
                ink: String::new(),
                hurt: p.hurt,
            });
            p_slot += 1;
        }
        for s in &scene.frame_scraps {
            let (mesh_kind, tex_key, tint_alpha) = match s.kind.as_str() {
                "note" => (PaperMeshKind::Note, Some((format!("note:{}", s.text), 2)), [1.0, 1.0, 1.0, 1.0]),
                "beaten" => (PaperMeshKind::Beaten, None, [0.08, 0.08, 0.10, 0.62]),
                _ => {
                    let h = s.text.bytes().fold(0u32, |a, b| a.wrapping_mul(31).wrapping_add(b as u32));
                    (PaperMeshKind::Scrap(h % self.scrap_meshes.len() as u32), Some((format!("scrap:{}:{}:{}:{}", s.draw, s.tint, s.ink, s.text), 1)), [1.0, 1.0, 1.0, 1.0])
                }
            };
            self.queue.write_buffer(
                &self.paper_slots[p_slot].buffer,
                0,
                bytemuck::bytes_of(&PaperUniform {
                    pos_scale: [s.pos[0], s.pos[1], s.pos[2], s.scale],
                    quat: s.quat,
                    tint_alpha,
                }),
            );
            self.paper_draws.push(PaperDrawCmd {
                slot: p_slot,
                mesh_kind,
                tex_key,
                text: s.text.clone(),
                draw: s.draw.clone(),
                tint: s.tint.clone(),
                ink: s.ink.clone(),
                hurt: false,
            });
            p_slot += 1;
        }

        // 5. 3D Voxel card sprites
        self.sprite_draws.clear();
        Self::ensure_uniform_slots(&self.device, &self.sprite_uniform_layout, &mut self.sprite_slots, scene.frame_sprites.len(), size_of::<SpriteUniform>(), "sprite uniform");
        for (i, sp) in scene.frame_sprites.iter().enumerate() {
            // Keep both front and back entries warm so swapping sides never evicts or rescales.
            let _ = self.textures.sprites.get(&sp.front_url, self.frame_index);
            let _ = self.textures.sprites.get(&sp.back_url, self.frame_index);
            let (url, other_url) = if sp.side == "front" {
                (&sp.front_url, &sp.back_url)
            } else {
                (&sp.back_url, &sp.front_url)
            };
            let Some(gpu_sp) = self.textures.sprites.peek(url) else {
                continue;
            };
            let fit_of = |s: &crate::sprites::GpuSprite| {
                let bw = (s.box_bounds[2].saturating_sub(s.box_bounds[0])).max(1) as f32;
                let bh = (s.box_bounds[3].saturating_sub(s.box_bounds[1])).max(1) as f32;
                (1.6 * 0.63 / bw).min(1.1 * 0.88 / bh)
            };
            let other_fit = self.textures.sprites.peek(other_url).map_or(f32::INFINITY, fit_of);
            let fit = fit_of(gpu_sp).min(other_fit) * sp.height.min(1.0);
            let w_scale = gpu_sp.width as f32 * fit * sp.scale;
            let h_scale = gpu_sp.height as f32 * fit * sp.scale;
            let foot_x = (gpu_sp.box_bounds[0] + gpu_sp.box_bounds[2]) as f32 * 0.5 / gpu_sp.width.max(1) as f32;
            let foot_y = gpu_sp.box_bounds[3] as f32 / gpu_sp.height.max(1) as f32;
            let off = if sp.side == "front" { sp.front_offset } else { sp.back_offset };
            self.queue.write_buffer(
                &self.sprite_slots[i].buffer,
                0,
                bytemuck::bytes_of(&SpriteUniform {
                    anchor_yaw: [sp.anchor[0], sp.anchor[1], sp.anchor[2], sp.yaw],
                    scale_opacity: [w_scale, h_scale, w_scale, sp.opacity],
                    offset: [w_scale * (0.5 - foot_x + off[0]), h_scale * (foot_y - 1.0 + off[1]), 0.0, 0.0],
                }),
            );
            self.sprite_draws.push(SpriteDrawCmd { slot: i, url: url.clone(), time_ms: sp.time_ms });
        }
        let _ = parse_hex_color;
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
            self.last_die_instances.clear();
            return;
        }
        let mut sorted: Vec<&FrameDie> = dice.iter().collect();
        sorted.sort_by(|a, b| a.kind.cmp(&b.kind));
        self.last_die_instances = sorted
            .iter()
            .map(|d| (d.kind.clone(), [d.pos[0], d.pos[1], d.pos[2], d.scale], d.quat))
            .collect();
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
            self.shadows_dirty = true;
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
            self.last_box_instances = boxes;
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
            self.shadows_dirty = true;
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
            self.last_world_cards = world;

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

        let (cx, tw, td) = scene.table_bounds;
        if !scene.stress_mode && !scene.live_seats.is_empty() {
            let _ = self.room.ensure_table(&self.device, &self.models, cx, tw, td);
        }
        let cloth_fine = scene.options.quality != "low";
        let shadows_on = scene.options.quality != "low" && !scene.stress_mode;
        let lighting_u = LightingUniform::from_day(
            scene.daylight.to,
            scene.daylight.light,
            scene.daylight.sun,
            scene.daylight.lamps,
            scene.daylight.shine,
            scene.daylight.high,
            scene.daylight.low,
            scene.daylight.outside,
            cloth_fine,
            shadows_on,
        );
        self.queue
            .write_buffer(&self.lighting_buffer, 0, bytemuck::bytes_of(&lighting_u));
        self.last_lighting = lighting_u;

        let aspect = self.config.width as f32 / self.config.height.max(1) as f32;
        let eye = scene.camera.eye_pos();
        let (right, up) = scene.camera.basis();
        let view_proj = scene.camera.view_proj(aspect);
        self.last_view_proj = view_proj;
        let uniform = CameraUniform {
            view_proj,
            eye: [eye[0], eye[1], eye[2], 1.0],
            right: [right[0], right[1], right[2], 0.0],
            up: [up[0], up[1], up[2], 0.0],
        };
        self.queue
            .write_buffer(&self.camera_buffer, 0, bytemuck::bytes_of(&uniform));

        let (proj, near, far) = scene.camera.projection(aspect);
        let dof_enabled =
            matches!(scene.options.quality.as_str(), "high" | "veryhigh" | "rtx") && !scene.stress_mode;
        let post_u = PostUniform::build(
            self.config.width,
            self.config.height,
            proj,
            near,
            far,
            scene.table_bounds,
            eye,
            dof_enabled,
        );
        self.queue
            .write_buffer(&self.post_buffer, 0, bytemuck::bytes_of(&post_u));
        self.upload_m4_frame(scene);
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
        metrics.figures_rendered = scene.frame_figures.len();
        metrics.holograms_rendered = scene.frame_holograms.len();
        metrics.sprites_rendered = self.sprite_draws.len();
        metrics.background_tables_rendered = if self.bg.enabled { self.bg.table_count } else { 0 };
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

        // Pre-populate dynamic text textures before beginning render passes.
        for cmd in &self.figure_draws {
            if let FigureTexRef::Nameplate(ref label, ref color) = cmd.tex_kind {
                let key = format!("plate:{color}:{label}");
                self.text_cache.ensure_nameplate(
                    &self.device,
                    &self.queue,
                    &key,
                    label,
                    color,
                    self.frame_index,
                );
            } else if let FigureTexRef::Portrait(ref url, seat) = cmd.tex_kind {
                let key = format!("seat_portrait:{seat}");
                let need_cef = url.is_empty();
                self.text_cache.ensure_seat_portrait(
                    &self.device,
                    &self.queue,
                    &key,
                    seat,
                    need_cef,
                    self.frame_index,
                );
            }
        }
        for cmd in &self.paper_draws {
            if let Some((ref key, kind)) = cmd.tex_key {
                self.text_cache.get_or_insert(&self.device, &self.queue, key, self.frame_index, || match kind {
                    0 => render_paper_note_rgba(&cmd.text, cmd.hurt),
                    1 => render_scrap_rgba(&cmd.text, &cmd.draw, &cmd.tint, &cmd.ink),
                    _ => render_card_note_rgba(&cmd.text),
                });
            }
        }
        for cmd in &self.hologram_draws {
            if let Some((_, ref txt, hurt)) = cmd.vitals {
                let key = format!("vitals:{hurt}:{txt}");
                self.text_cache.get_or_insert(&self.device, &self.queue, &key, self.frame_index, || render_vitals_badge_rgba(txt, hurt));
            }
        }

        let rtx_active = scene.options.quality == "rtx"
            && self.rt.is_some()
            && self.rtx_gb_pipelines.is_some()
            && !scene.stress_mode;
        metrics.rt_supported = self.rt_supported;
        metrics.rt_active = rtx_active;
        if rtx_active && !self.prev_rtx_active {
            if let Some(rt) = &mut self.rt {
                rt.history_reset = true;
            }
        } else if !rtx_active && self.prev_rtx_active {
            self.shadows_dirty = true;
        }
        self.prev_rtx_active = rtx_active;

        let gtao_enabled = scene.options.quality != "low" && !scene.stress_mode;
        let dof_enabled =
            matches!(scene.options.quality.as_str(), "high" | "veryhigh" | "rtx") && !scene.stress_mode;
        let aa_mode = AaMode::from_quality(&scene.options.quality, self.msaa4_supported);
        metrics.aa_mode = aa_mode.as_str().to_owned();
        let use_msaa4 = aa_mode.uses_msaa4()
            && self.pipelines_4x.is_some()
            && self.post.msaa.is_some()
            && self.depth_resolve_pipeline.is_some();
        let sp = if use_msaa4 {
            self.pipelines_4x.as_ref().unwrap()
        } else {
            &self.pipelines_1x
        };
        let bg_indices = self.bg.active_furniture_indices();

        if rtx_active {
            // Pass 0-RT: Build static/table/neck BLASes + per-frame TLAS.
            let eye = scene.camera.eye_pos();
            let rt_figs: Vec<RtFigureInstance<'_>> = self
                .figure_draws
                .iter()
                .filter_map(|cmd| {
                    let mesh = match cmd.mesh {
                        FigureMeshRef::ChairFrame => RtFigureMesh::ChairFrame,
                        FigureMeshRef::ChairCushion => RtFigureMesh::ChairCushion,
                        FigureMeshRef::Body => RtFigureMesh::Body,
                        FigureMeshRef::Chest => RtFigureMesh::Chest,
                        FigureMeshRef::UpperArm => RtFigureMesh::UpperArm,
                        FigureMeshRef::Elbow => RtFigureMesh::Elbow,
                        FigureMeshRef::Forearm => RtFigureMesh::Forearm,
                        FigureMeshRef::Holding => RtFigureMesh::Holding,
                        FigureMeshRef::Resting => RtFigureMesh::Resting,
                        FigureMeshRef::Head => RtFigureMesh::Head,
                        FigureMeshRef::Neck(ni) => RtFigureMesh::Neck(ni),
                        FigureMeshRef::Mask | FigureMeshRef::Billboard => return None,
                    };
                    self.figure_uniforms.get(cmd.slot).map(|uniform| RtFigureInstance {
                        mesh,
                        uniform,
                        cast_shadow: cmd.cast_shadow,
                    })
                })
                .collect();
            let rt = self.rt.as_mut().unwrap();
            rt.prepare_and_build(
                &self.device,
                &self.queue,
                &mut encoder,
                self.last_view_proj,
                self.prev_view_proj,
                eye,
                self.frame_index,
                &self.last_lighting,
                &self.room,
                &self.cube_vertex_buffer,
                &self.cube_index_buffer,
                &self.card_vertex_buffer,
                &self.card_index_buffer,
                &self.die_assets,
                &self.figure_assets,
                &self.neck_meshes,
                &self.bg,
                &self.bg_batch,
                &scene.cloth_mats,
                &self.last_box_instances,
                &self.last_world_cards,
                &self.last_die_instances,
                &rt_figs,
            );

            // Pass 1-RT: 4x MSAA G-buffer pass (albedo, normal+roughness, emissive+mat_kind).
            {
                let gb = self.rtx_gb_pipelines.as_ref().unwrap();
                let msaa = self.post.msaa.as_ref().unwrap();
                let clear_zero = wgpu::Color::TRANSPARENT;
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("rt gbuffer pass"),
                    color_attachments: &[
                        Some(wgpu::RenderPassColorAttachment {
                            view: &rt.targets.g_albedo_msaa_view,
                            depth_slice: None,
                            resolve_target: None,
                            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(clear_zero), store: wgpu::StoreOp::Store },
                        }),
                        Some(wgpu::RenderPassColorAttachment {
                            view: &rt.targets.g_normal_msaa_view,
                            depth_slice: None,
                            resolve_target: None,
                            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.0, g: 1.0, b: 0.0, a: 1.0 }), store: wgpu::StoreOp::Store },
                        }),
                        Some(wgpu::RenderPassColorAttachment {
                            view: &rt.targets.g_emissive_msaa_view,
                            depth_slice: None,
                            resolve_target: None,
                            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.0, g: 0.0, b: 0.0, a: 5.0 }), store: wgpu::StoreOp::Store },
                        }),
                    ],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: &msaa.depth_msaa_view,
                        depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                        stencil_ops: None,
                    }),
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });

                pass.set_pipeline(&gb.room);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for (i, sub) in self.room.submeshes.iter().enumerate() {
                    pass.set_bind_group(1, &self.room_slots[i].bind_group, &[]);
                    pass.set_vertex_buffer(0, sub.mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(sub.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..sub.mesh.index_count, 0, 0..1);
                }

                if bg_indices > 0 {
                    pass.set_pipeline(&gb.bg_static);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_bind_group(1, &self.white_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.bg.furniture.vertex_buffer.slice(..));
                    pass.set_index_buffer(self.bg.furniture.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..bg_indices, 0, 0..1);

                    if !self.bg_batch.instances.is_empty() {
                        pass.set_bind_group(0, &self.camera_bind_group, &[]);
                        pass.set_vertex_buffer(1, self.bg_instance_buffer.slice(..));

                        pass.set_pipeline(&gb.bg_card);
                        for (mesh, tex_bg, (start, count)) in [
                            (&self.bg.card_front_mesh, &self.bg.card_front_bind_group, self.bg_batch.card_fronts),
                            (&self.bg.card_back_mesh, &self.bg.card_back_bind_group, self.bg_batch.card_backs),
                        ] {
                            if count == 0 { continue; }
                            pass.set_bind_group(1, tex_bg, &[]);
                            pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                            pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                            pass.draw_indexed(0..mesh.index_count, 0, start..(start + count));
                        }

                        pass.set_pipeline(&gb.bg_instanced);
                        for (mesh, tex_bg, (start, count)) in [
                            (&self.bg.stack_mesh, &self.white_bind_group, self.bg_batch.stacks),
                            (&self.bg.limb_mesh, &self.white_bind_group, self.bg_batch.limbs),
                            (&self.bg.hand_mesh, &self.white_bind_group, self.bg_batch.hands),
                            (&self.bg.head_mesh, &self.white_bind_group, self.bg_batch.heads),
                            (&self.bg.mask_mesh, &self.bg.mask_bind_group, self.bg_batch.masks),
                        ] {
                            if count == 0 { continue; }
                            pass.set_bind_group(1, tex_bg, &[]);
                            pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                            pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                            pass.draw_indexed(0..mesh.index_count, 0, start..(start + count));
                        }
                    }
                }

                if !scene.live_seats.is_empty() {
                    if let Some(wood) = &self.room.table_wood {
                        pass.set_pipeline(&gb.table_wood);
                        pass.set_bind_group(0, &self.camera_bind_group, &[]);
                        pass.set_bind_group(1, &self.room.wood_bind_group, &[]);
                        pass.set_vertex_buffer(0, wood.vertex_buffer.slice(..));
                        pass.set_index_buffer(wood.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..wood.index_count, 0, 0..1);
                    }
                    if let Some(inlay) = &self.room.table_inlay {
                        pass.set_pipeline(&gb.table_inlay);
                        pass.set_bind_group(0, &self.camera_bind_group, &[]);
                        pass.set_bind_group(1, &self.white_bind_group, &[]);
                        pass.set_vertex_buffer(0, inlay.vertex_buffer.slice(..));
                        pass.set_index_buffer(inlay.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..inlay.index_count, 0, 0..1);
                    }
                    if self.shared_zone_count > 0 {
                        pass.set_pipeline(&gb.shared_zone);
                        pass.set_bind_group(0, &self.camera_bind_group, &[]);
                        pass.set_bind_group(1, &self.mat_sheet_bind_group, &[]);
                        for i in 0..self.shared_zone_count {
                            pass.set_bind_group(2, &self.shared_zone_slots[i].bind_group, &[]);
                            pass.draw(0..6, 0..1);
                        }
                    }
                }

                if self.box_instance_count > 0 {
                    pass.set_pipeline(&gb.box_pipe);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.cube_vertex_buffer.slice(..));
                    pass.set_vertex_buffer(1, self.box_instance_buffer.slice(..));
                    pass.set_index_buffer(self.cube_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                    pass.draw_indexed(0..self.cube_index_count, 0, 0..self.box_instance_count);
                }

                if !scene.cloth_mats.is_empty() {
                    pass.set_pipeline(&gb.cloth);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_bind_group(3, &self.mat_print_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.room.cloth_mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(self.room.cloth_mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    for (i, mat) in scene.cloth_mats.iter().enumerate() {
                        let tex_bg = mat.url.as_deref().and_then(|u| self.textures.mat_bind_group(u)).unwrap_or(&self.white_bind_group);
                        pass.set_bind_group(1, tex_bg, &[]);
                        pass.set_bind_group(2, &self.cloth_slots[i].bind_group, &[]);
                        pass.draw_indexed(0..self.room.cloth_mesh.index_count, 0, 0..1);
                    }
                } else if !self.textured_mats.is_empty() {
                    pass.set_pipeline(&gb.mat);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    for (i, mat) in self.textured_mats.iter().enumerate() {
                        if let Some(bg) = self.textures.mat_bind_group(&mat.url) {
                            pass.set_bind_group(1, bg, &[]);
                            pass.set_bind_group(2, &self.mat_draw_slots[i].bind_group, &[]);
                            pass.draw(0..6, 0..1);
                        }
                    }
                }

                if !self.figure_draws.is_empty() {
                    pass.set_pipeline(&gb.figure);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    for cmd in &self.figure_draws {
                        let mesh = match cmd.mesh {
                            FigureMeshRef::ChairFrame => &self.figure_assets.chair_frame,
                            FigureMeshRef::ChairCushion => &self.figure_assets.chair_cushion,
                            FigureMeshRef::Body => &self.figure_assets.body,
                            FigureMeshRef::Chest => &self.figure_assets.chest,
                            FigureMeshRef::UpperArm => &self.figure_assets.upper_arm,
                            FigureMeshRef::Elbow => &self.figure_assets.elbow,
                            FigureMeshRef::Forearm => &self.figure_assets.forearm,
                            FigureMeshRef::Holding => &self.figure_assets.holding,
                            FigureMeshRef::Resting => &self.figure_assets.resting,
                            FigureMeshRef::Head => &rt.head,
                            FigureMeshRef::Mask => &self.figure_assets.mask,
                            FigureMeshRef::Billboard => continue,
                            FigureMeshRef::Neck(ni) => &self.neck_meshes[ni],
                        };
                        let tex_bg = match cmd.tex_kind {
                            FigureTexRef::White => &self.white_bind_group,
                            FigureTexRef::Wood => &self.room.wood_bind_group,
                            FigureTexRef::Giraffe => &self.figure_assets.giraffe_bind_group,
                            FigureTexRef::Portrait(ref url, seat) => {
                                if !url.is_empty()
                                    && let Some(bg) = self.textures.portrait_bind_group(url)
                                {
                                    bg
                                } else {
                                    self.text_cache.get_or_insert(&self.device, &self.queue, &format!("seat_portrait:{seat}"), self.frame_index, || render_seat_portrait_rgba(seat))
                                }
                            }
                            FigureTexRef::Nameplate(..) | FigureTexRef::Vitals(..) => continue,
                        };
                        pass.set_bind_group(1, tex_bg, &[]);
                        pass.set_bind_group(2, &self.figure_slots[cmd.slot].bind_group, &[]);
                        pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                        pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..mesh.index_count, 0, 0..1);
                    }
                }

                if self.card_world_count > 0 {
                    pass.set_pipeline(&gb.card_world);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_bind_group(1, &self.textures.card_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.card_vertex_buffer.slice(..));
                    pass.set_vertex_buffer(1, self.card_world_buffer.slice(..));
                    pass.set_index_buffer(self.card_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                    pass.draw_indexed(0..self.card_index_count, 0, 0..self.card_world_count);
                }

                if !self.die_draws.is_empty() {
                    pass.set_pipeline(&gb.die);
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
            }

            // Pass 1b: Resolve 4x MSAA depth (min sample) into readable 1x depth for DoF.
            {
                let msaa = self.post.msaa.as_ref().unwrap();
                let resolve_pipe = self.depth_resolve_pipeline.as_ref().unwrap();
                let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("msaa depth resolve pass"),
                    color_attachments: &[],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: &self.post.depth_view,
                        depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                        stencil_ops: None,
                    }),
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                rpass.set_pipeline(resolve_pipe);
                rpass.set_bind_group(0, &msaa.depth_resolve_bg, &[]);
                rpass.draw(0..3, 0..1);
            }

            // Passes 2-RT .. 5-RT: Vulkan ray query trace, temporal accumulation, 3x A-Trous denoise, 4x MSAA smart resolve.
            rt.encode_passes(&mut encoder, &self.post.scene_color_view);
        } else {

        // Pass 0: 7-layer shadow map array (sun + 6 window/lamp spotlights).
        if self.shadows_dirty && gtao_enabled {
            let mask = self.last_lighting.active_shadow_mask();
            self.queue.write_buffer(
                &self.shadow_pass_slots[0].buffer,
                0,
                bytemuck::bytes_of(&ShadowPassUniform {
                    light_view_proj: self.last_lighting.sun_view_proj,
                }),
            );
            for i in 0..6usize {
                self.queue.write_buffer(
                    &self.shadow_pass_slots[i + 1].buffer,
                    0,
                    bytemuck::bytes_of(&ShadowPassUniform {
                        light_view_proj: self.last_lighting.spot_view_proj[i],
                    }),
                );
            }
            for layer in 0..SHADOW_LAYERS as usize {
                if !mask[layer] {
                    continue;
                }
                let mut sp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("shadow layer depth pass"),
                    color_attachments: &[],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: &self.room.shadow_layer_views[layer],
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
                let shadow_bg = &self.shadow_pass_slots[layer].bind_group;
                // Room architectural casters (plain walls/shelves/pillars & wood trim, matching surroundings.ts).
                sp.set_pipeline(&self.shadow_room_pipeline);
                sp.set_bind_group(0, shadow_bg, &[]);
                for sub in &self.room.submeshes {
                    if sub.kind == 0 || sub.kind == 2 {
                        sp.set_vertex_buffer(0, sub.mesh.vertex_buffer.slice(..));
                        sp.set_index_buffer(sub.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        sp.draw_indexed(0..sub.mesh.index_count, 0, 0..1);
                    }
                }
                sp.set_pipeline(&self.shadow_static_pipeline);
                sp.set_bind_group(0, shadow_bg, &[]);
                // Window-cutout blocker wall (blocks sun & outside spots outside the 4 windows).
                sp.set_vertex_buffer(0, self.room.window_wall.vertex_buffer.slice(..));
                sp.set_index_buffer(
                    self.room.window_wall.index_buffer.slice(..),
                    wgpu::IndexFormat::Uint32,
                );
                sp.draw_indexed(0..self.room.window_wall.index_count, 0, 0..1);

                if let Some(wood) = &self.room.table_wood {
                    sp.set_vertex_buffer(0, wood.vertex_buffer.slice(..));
                    sp.set_index_buffer(wood.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    sp.draw_indexed(0..wood.index_count, 0, 0..1);
                }
                if bg_indices > 0 {
                    sp.set_vertex_buffer(0, self.bg.furniture.vertex_buffer.slice(..));
                    sp.set_index_buffer(
                        self.bg.furniture.index_buffer.slice(..),
                        wgpu::IndexFormat::Uint32,
                    );
                    sp.draw_indexed(0..bg_indices, 0, 0..1);
                }
                if self.card_world_count > 0 {
                    sp.set_pipeline(&self.shadow_card_pipeline);
                    sp.set_bind_group(0, shadow_bg, &[]);
                    sp.set_vertex_buffer(0, self.card_vertex_buffer.slice(..));
                    sp.set_vertex_buffer(1, self.card_world_buffer.slice(..));
                    sp.set_index_buffer(
                        self.card_index_buffer.slice(..),
                        wgpu::IndexFormat::Uint16,
                    );
                    sp.draw_indexed(0..self.card_index_count, 0, 0..self.card_world_count);
                }
                if !self.figure_draws.is_empty() {
                    sp.set_pipeline(&self.shadow_figure_pipeline);
                    sp.set_bind_group(0, shadow_bg, &[]);
                    sp.set_bind_group(1, &self.white_bind_group, &[]);
                    for cmd in &self.figure_draws {
                        if !cmd.cast_shadow {
                            continue;
                        }
                        let mesh = match cmd.mesh {
                            FigureMeshRef::ChairFrame => &self.figure_assets.chair_frame,
                            FigureMeshRef::ChairCushion => &self.figure_assets.chair_cushion,
                            FigureMeshRef::Body => &self.figure_assets.body,
                            FigureMeshRef::Chest => &self.figure_assets.chest,
                            FigureMeshRef::UpperArm => &self.figure_assets.upper_arm,
                            FigureMeshRef::Elbow => &self.figure_assets.elbow,
                            FigureMeshRef::Forearm => &self.figure_assets.forearm,
                            FigureMeshRef::Holding => &self.figure_assets.holding,
                            FigureMeshRef::Resting => &self.figure_assets.resting,
                            FigureMeshRef::Head => &self.figure_assets.head,
                            FigureMeshRef::Mask => &self.figure_assets.mask,
                            FigureMeshRef::Billboard => continue,
                            FigureMeshRef::Neck(ni) => &self.neck_meshes[ni],
                        };
                        sp.set_bind_group(2, &self.figure_slots[cmd.slot].bind_group, &[]);
                        sp.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                        sp.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        sp.draw_indexed(0..mesh.index_count, 0, 0..1);
                    }
                }
                if bg_indices > 0 && !self.bg_batch.instances.is_empty() {
                    sp.set_pipeline(&self.shadow_bg_instanced_pipeline);
                    sp.set_bind_group(0, shadow_bg, &[]);
                    sp.set_vertex_buffer(1, self.bg_instance_buffer.slice(..));
                    for (mesh, (start, count)) in [
                        (&self.bg.card_front_mesh, self.bg_batch.card_fronts),
                        (&self.bg.stack_mesh, self.bg_batch.stacks),
                        (&self.bg.limb_mesh, self.bg_batch.limbs),
                        (&self.bg.hand_mesh, self.bg_batch.hands),
                        (&self.bg.head_mesh, self.bg_batch.heads),
                        (&self.bg.mask_mesh, self.bg_batch.masks),
                    ] {
                        if count == 0 {
                            continue;
                        }
                        sp.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                        sp.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        sp.draw_indexed(0..mesh.index_count, 0, start..(start + count));
                    }
                }
            }
            self.shadows_dirty = false;
        }

        // Pass 1: Opaque 3D scene -> HDR linear color buffer + Depth24Plus (4x MSAA on High).
        {
            let (p1_color, p1_resolve, p1_depth) = if use_msaa4 {
                let msaa = self.post.msaa.as_ref().unwrap();
                (
                    &msaa.scene_color_msaa_view,
                    Some(&self.post.scene_color_view),
                    &msaa.depth_msaa_view,
                )
            } else {
                (&self.post.scene_color_view, None, &self.post.depth_view)
            };
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("hdr opaque 3d pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: p1_color,
                    depth_slice: None,
                    resolve_target: p1_resolve,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.04,
                            g: 0.05,
                            b: 0.07,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: p1_depth,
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

            if !scene.stress_mode {
                pass.set_pipeline(&sp.room);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for (i, sub) in self.room.submeshes.iter().enumerate() {
                    pass.set_bind_group(1, &self.room_slots[i].bind_group, &[]);
                    pass.set_vertex_buffer(0, sub.mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(sub.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..sub.mesh.index_count, 0, 0..1);
                }
            }

            if bg_indices > 0 && !scene.stress_mode {
                pass.set_pipeline(&sp.bg_static);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.white_bind_group, &[]);
                pass.set_vertex_buffer(0, self.bg.furniture.vertex_buffer.slice(..));
                pass.set_index_buffer(self.bg.furniture.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                pass.draw_indexed(0..bg_indices, 0, 0..1);

                if !self.bg_batch.instances.is_empty() {
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_vertex_buffer(1, self.bg_instance_buffer.slice(..));

                    pass.set_pipeline(&sp.bg_card);
                    for (mesh, tex_bg, (start, count)) in [
                        (&self.bg.card_front_mesh, &self.bg.card_front_bind_group, self.bg_batch.card_fronts),
                        (&self.bg.card_back_mesh, &self.bg.card_back_bind_group, self.bg_batch.card_backs),
                    ] {
                        if count == 0 {
                            continue;
                        }
                        pass.set_bind_group(1, tex_bg, &[]);
                        pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                        pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..mesh.index_count, 0, start..(start + count));
                    }

                    pass.set_pipeline(&sp.bg_instanced);
                    for (mesh, tex_bg, (start, count)) in [
                        (&self.bg.stack_mesh, &self.white_bind_group, self.bg_batch.stacks),
                        (&self.bg.limb_mesh, &self.white_bind_group, self.bg_batch.limbs),
                        (&self.bg.hand_mesh, &self.white_bind_group, self.bg_batch.hands),
                        (&self.bg.head_mesh, &self.white_bind_group, self.bg_batch.heads),
                        (&self.bg.mask_mesh, &self.bg.mask_bind_group, self.bg_batch.masks),
                    ] {
                        if count == 0 {
                            continue;
                        }
                        pass.set_bind_group(1, tex_bg, &[]);
                        pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                        pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..mesh.index_count, 0, start..(start + count));
                    }
                }
            }

            if !scene.stress_mode && !scene.live_seats.is_empty() {
                if let Some(wood) = &self.room.table_wood {
                    pass.set_pipeline(&sp.table_wood);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_bind_group(1, &self.room.wood_bind_group, &[]);
                    pass.set_vertex_buffer(0, wood.vertex_buffer.slice(..));
                    pass.set_index_buffer(wood.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..wood.index_count, 0, 0..1);
                }
                if let Some(inlay) = &self.room.table_inlay {
                    pass.set_pipeline(&sp.table_inlay);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_bind_group(1, &self.white_bind_group, &[]);
                    pass.set_vertex_buffer(0, inlay.vertex_buffer.slice(..));
                    pass.set_index_buffer(inlay.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..inlay.index_count, 0, 0..1);
                }
                if self.shared_zone_count > 0 {
                    pass.set_pipeline(&sp.shared_zone);
                    pass.set_bind_group(0, &self.camera_bind_group, &[]);
                    pass.set_bind_group(1, &self.mat_sheet_bind_group, &[]);
                    for i in 0..self.shared_zone_count {
                        pass.set_bind_group(2, &self.shared_zone_slots[i].bind_group, &[]);
                        pass.draw(0..6, 0..1);
                    }
                }
            }

            if self.box_instance_count > 0 {
                pass.set_pipeline(&sp.box_pipe);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.cube_vertex_buffer.slice(..));
                pass.set_vertex_buffer(1, self.box_instance_buffer.slice(..));
                pass.set_index_buffer(self.cube_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.cube_index_count, 0, 0..self.box_instance_count);
            }

            if !scene.cloth_mats.is_empty() {
                pass.set_pipeline(&sp.cloth);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(3, &self.mat_print_bind_group, &[]);
                pass.set_vertex_buffer(0, self.room.cloth_mesh.vertex_buffer.slice(..));
                pass.set_index_buffer(self.room.cloth_mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                for (i, mat) in scene.cloth_mats.iter().enumerate() {
                    let tex_bg = mat.url.as_deref().and_then(|u| self.textures.mat_bind_group(u)).unwrap_or(&self.white_bind_group);
                    pass.set_bind_group(1, tex_bg, &[]);
                    pass.set_bind_group(2, &self.cloth_slots[i].bind_group, &[]);
                    pass.draw_indexed(0..self.room.cloth_mesh.index_count, 0, 0..1);
                }
            } else if !self.textured_mats.is_empty() {
                pass.set_pipeline(&sp.mat);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for (i, mat) in self.textured_mats.iter().enumerate() {
                    if let Some(bg) = self.textures.mat_bind_group(&mat.url) {
                        pass.set_bind_group(1, bg, &[]);
                        pass.set_bind_group(2, &self.mat_draw_slots[i].bind_group, &[]);
                        pass.draw(0..6, 0..1);
                    }
                }
            }

            if !self.figure_draws.is_empty() {
                pass.set_pipeline(&sp.figure);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for cmd in &self.figure_draws {
                    let mesh = match cmd.mesh {
                        FigureMeshRef::ChairFrame => &self.figure_assets.chair_frame,
                        FigureMeshRef::ChairCushion => &self.figure_assets.chair_cushion,
                        FigureMeshRef::Body => &self.figure_assets.body,
                        FigureMeshRef::Chest => &self.figure_assets.chest,
                        FigureMeshRef::UpperArm => &self.figure_assets.upper_arm,
                        FigureMeshRef::Elbow => &self.figure_assets.elbow,
                        FigureMeshRef::Forearm => &self.figure_assets.forearm,
                        FigureMeshRef::Holding => &self.figure_assets.holding,
                        FigureMeshRef::Resting => &self.figure_assets.resting,
                        FigureMeshRef::Head => &self.figure_assets.head,
                        FigureMeshRef::Mask => &self.figure_assets.mask,
                        FigureMeshRef::Billboard => continue,
                        FigureMeshRef::Neck(ni) => &self.neck_meshes[ni],
                    };
                    let tex_bg = match cmd.tex_kind {
                        FigureTexRef::White => &self.white_bind_group,
                        FigureTexRef::Wood => &self.room.wood_bind_group,
                        FigureTexRef::Giraffe => &self.figure_assets.giraffe_bind_group,
                        FigureTexRef::Portrait(ref url, seat) => {
                            if !url.is_empty()
                                && let Some(bg) = self.textures.portrait_bind_group(url)
                            {
                                bg
                            } else {
                                self.text_cache.get_or_insert(&self.device, &self.queue, &format!("seat_portrait:{seat}"), self.frame_index, || render_seat_portrait_rgba(seat))
                            }
                        }
                        FigureTexRef::Nameplate(..) | FigureTexRef::Vitals(..) => continue,
                    };
                    pass.set_bind_group(1, tex_bg, &[]);
                    pass.set_bind_group(2, &self.figure_slots[cmd.slot].bind_group, &[]);
                    pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..mesh.index_count, 0, 0..1);
                }
            }

            if self.card_world_count > 0 {
                pass.set_pipeline(&sp.card_world);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.textures.card_bind_group, &[]);
                pass.set_vertex_buffer(0, self.card_vertex_buffer.slice(..));
                pass.set_vertex_buffer(1, self.card_world_buffer.slice(..));
                pass.set_index_buffer(self.card_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.card_index_count, 0, 0..self.card_world_count);
            }

            if !self.die_draws.is_empty() {
                pass.set_pipeline(&sp.die);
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
        }

        // Pass 1b: Resolve 4x MSAA depth (min sample) into readable 1x depth for GTAO & DoF.
        if use_msaa4 {
            let msaa = self.post.msaa.as_ref().unwrap();
            let resolve_pipe = self.depth_resolve_pipeline.as_ref().unwrap();
            let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("msaa depth resolve pass"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.post.depth_view,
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
            rpass.set_pipeline(resolve_pipe);
            rpass.set_bind_group(0, &msaa.depth_resolve_bg, &[]);
            rpass.draw(0..3, 0..1);
        }

        // Passes 2 & 3: Half-res GTAO + full-res bilateral multiplicative apply.
        if gtao_enabled {
            {
                let mut ao_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("gtao half pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.post.ao_half_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::WHITE),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                ao_pass.set_pipeline(&self.gtao_half_pipeline);
                ao_pass.set_bind_group(0, &self.post.gtao_half_bg, &[]);
                ao_pass.draw(0..3, 0..1);
            }
            {
                let mut apply_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("gtao apply pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.post.scene_color_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Load,
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                apply_pass.set_pipeline(&self.gtao_apply_pipeline);
                apply_pass.set_bind_group(0, &self.post.gtao_apply_bg, &[]);
                apply_pass.draw(0..3, 0..1);
            }
        }
        } // end raster vs rtx branch

        // Pass 4a-c: Jimenez 2014 half-res Bokeh DoF (down -> 56-tap wide -> 9-tap fill).
        if dof_enabled {
            {
                let mut p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("dof down pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.post.dof_a_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                p.set_pipeline(&self.dof_down_pipeline);
                p.set_bind_group(0, &self.post.dof_down_bg, &[]);
                p.draw(0..3, 0..1);
            }
            {
                let mut p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("dof wide pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.post.dof_b_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                p.set_pipeline(&self.dof_wide_pipeline);
                p.set_bind_group(0, &self.post_uniform_bg, &[]);
                p.set_bind_group(1, &self.post.dof_wide_bg, &[]);
                p.draw(0..3, 0..1);
            }
            {
                let mut p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("dof fill pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &self.post.dof_a_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                p.set_pipeline(&self.dof_fill_pipeline);
                p.set_bind_group(0, &self.post_uniform_bg, &[]);
                p.set_bind_group(1, &self.post.dof_fill_bg, &[]);
                p.draw(0..3, 0..1);
            }
        }

        // Pass 5: Bilateral DoF blend + Three.js AgX tone mapping.
        let (comp_color, pass6_resolve, pass6_depth) = if use_msaa4 && aa_mode.uses_smaa() {
            let msaa = self.post.msaa.as_ref().unwrap();
            (&msaa.ldr_msaa_view, Some(&self.post.ldr_color_view), &msaa.depth_msaa_view)
        } else if use_msaa4 {
            let msaa = self.post.msaa.as_ref().unwrap();
            (&msaa.ldr_msaa_view, Some(&view), &msaa.depth_msaa_view)
        } else if matches!(aa_mode, AaMode::Fxaa | AaMode::Smaa) {
            (&self.post.ldr_color_view, None, &self.post.depth_view)
        } else {
            (&view, None, &self.post.depth_view)
        };
        {
            let mut comp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("composite tonemap pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: comp_color,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            comp.set_pipeline(&sp.composite);
            comp.set_bind_group(0, &self.post.composite_bg, &[]);
            comp.draw(0..3, 0..1);
        }

        // Pass 6a: Sharp transparent 3D, nameplates/vitals, and unlit hand cards (resolves 4x MSAA to swapchain on High).
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("transparent and hand pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: comp_color,
                    depth_slice: None,
                    resolve_target: pass6_resolve,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: pass6_depth,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            if self.aura_world_count > 0 {
                pass.set_pipeline(&sp.aura_world);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.aura_world_buffer.slice(..));
                pass.draw(0..6, 0..self.aura_world_count);
            }

            if self.mark_index_count > 0 {
                pass.set_pipeline(&sp.mark);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.mark_vertex_buffer.slice(..));
                pass.set_index_buffer(self.mark_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.mark_index_count, 0, 0..1);
            }

            if !self.paper_draws.is_empty() {
                pass.set_pipeline(&sp.paper);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for cmd in &self.paper_draws {
                    let mesh = match cmd.mesh_kind {
                        PaperMeshKind::Folded(ref id) => &self.paper_folded_cache[id],
                        PaperMeshKind::Scrap(k) => &self.scrap_meshes[k as usize],
                        PaperMeshKind::Note => &self.note_mesh,
                        PaperMeshKind::Beaten => &self.beaten_mesh,
                    };
                    let tex_bg = if let Some((ref key, _)) = cmd.tex_key {
                        self.text_cache.get_or_insert(&self.device, &self.queue, key, self.frame_index, || (1, 1, vec![255; 4]))
                    } else {
                        &self.white_bind_group
                    };
                    pass.set_bind_group(1, tex_bg, &[]);
                    pass.set_bind_group(2, &self.paper_slots[cmd.slot].bind_group, &[]);
                    pass.set_vertex_buffer(0, mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..mesh.index_count, 0, 0..1);
                }
            }

            if !self.sprite_draws.is_empty() {
                pass.set_pipeline(&sp.sprite);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for cmd in &self.sprite_draws {
                    if let Some(gpu_sp) = self.textures.sprites.get(&cmd.url, self.frame_index) {
                        let fr = gpu_sp.frame_at(cmd.time_ms);
                        pass.set_bind_group(1, &fr.bind_group, &[]);
                        pass.set_bind_group(2, &self.sprite_slots[cmd.slot].bind_group, &[]);
                        pass.set_vertex_buffer(0, fr.vertex_buffer.slice(..));
                        pass.set_index_buffer(fr.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..fr.index_count, 0, 0..1);
                    }
                }
            }

            if !self.hologram_draws.is_empty() {
                pass.set_pipeline(&sp.hologram);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for cmd in &self.hologram_draws {
                    if let Some(ref url) = cmd.tex_url
                        && let Some(bg) = self.textures.art_bind_group(url)
                    {
                        pass.set_bind_group(1, bg, &[]);
                        pass.set_bind_group(2, &self.hologram_slots[cmd.slot].bind_group, &[]);
                        pass.draw(0..6, 0..1);
                    }
                }
            }

            if !self.prop_draws.is_empty() {
                pass.set_pipeline(&sp.prop);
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

            if scene.particles.until > 0.0 {
                pass.set_pipeline(&sp.particle);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.particle_bind_group, &[]);
                pass.set_vertex_buffer(0, self.particle_instance_buffer.slice(..));
                pass.draw(0..6, 0..MAX_PARTICLES as u32);
            }

            // Sharp nameplates & vitals billboards (kind == 6).
            if !self.figure_draws.is_empty() {
                pass.set_pipeline(&sp.figure_billboard);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                for cmd in &self.figure_draws {
                    if !matches!(cmd.mesh, FigureMeshRef::Billboard) {
                        continue;
                    }
                    let tex_bg = match cmd.tex_kind {
                        FigureTexRef::Nameplate(ref label, ref color) => {
                            let key = format!("plate:{color}:{label}");
                            self.text_cache.get_or_insert(&self.device, &self.queue, &key, self.frame_index, || render_nameplate_rgba(label, color))
                        }
                        FigureTexRef::Vitals(ref txt, hurt) => {
                            let key = format!("vitals:{hurt}:{txt}");
                            self.text_cache.get_or_insert(&self.device, &self.queue, &key, self.frame_index, || render_vitals_badge_rgba(txt, hurt))
                        }
                        _ => continue,
                    };
                    pass.set_bind_group(1, tex_bg, &[]);
                    pass.set_bind_group(2, &self.figure_slots[cmd.slot].bind_group, &[]);
                    pass.set_vertex_buffer(0, self.figure_assets.billboard_quad.vertex_buffer.slice(..));
                    pass.set_index_buffer(self.figure_assets.billboard_quad.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..self.figure_assets.billboard_quad.index_count, 0, 0..1);
                }
            }

            if self.aura_hand_count > 0 {
                pass.set_pipeline(&sp.aura_hand);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_vertex_buffer(0, self.aura_hand_buffer.slice(..));
                pass.draw(0..6, 0..self.aura_hand_count);
            }

            if self.card_hand_count > 0 {
                pass.set_pipeline(&sp.card_hand);
                pass.set_bind_group(0, &self.camera_bind_group, &[]);
                pass.set_bind_group(1, &self.textures.card_bind_group, &[]);
                pass.set_vertex_buffer(0, self.card_vertex_buffer.slice(..));
                pass.set_vertex_buffer(1, self.card_hand_buffer.slice(..));
                pass.set_index_buffer(self.card_index_buffer.slice(..), wgpu::IndexFormat::Uint16);
                pass.draw_indexed(0..self.card_index_count, 0, 0..self.card_hand_count);
            }
        }

        // Pass 6b: Post-process AA (FXAA on Medium, 3-pass SMAA 1x on Very High) -> swapchain.
        match aa_mode {
            AaMode::Fxaa => {
                let mut aa = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("fxaa pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                aa.set_pipeline(&self.fxaa_pipeline);
                aa.set_bind_group(0, &self.post_uniform_bg, &[]);
                aa.set_bind_group(1, &self.post.aa_ldr_bg, &[]);
                aa.draw(0..3, 0..1);
            }
            AaMode::Smaa | AaMode::Msaa4xSmaa => {
                {
                    let mut p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("smaa edge pass"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                            view: &self.post.smaa_edges_view,
                            depth_slice: None,
                            resolve_target: None,
                            ops: wgpu::Operations {
                                load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                                store: wgpu::StoreOp::Store,
                            },
                        })],
                        depth_stencil_attachment: None,
                        timestamp_writes: None,
                        occlusion_query_set: None,
                        multiview_mask: None,
                    });
                    p.set_pipeline(&self.smaa_edge_pipeline);
                    p.set_bind_group(0, &self.post_uniform_bg, &[]);
                    p.set_bind_group(1, &self.post.aa_ldr_bg, &[]);
                    p.draw(0..3, 0..1);
                }
                {
                    let mut p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("smaa weight pass"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                            view: &self.post.smaa_weights_view,
                            depth_slice: None,
                            resolve_target: None,
                            ops: wgpu::Operations {
                                load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                                store: wgpu::StoreOp::Store,
                            },
                        })],
                        depth_stencil_attachment: None,
                        timestamp_writes: None,
                        occlusion_query_set: None,
                        multiview_mask: None,
                    });
                    p.set_pipeline(&self.smaa_weight_pipeline);
                    p.set_bind_group(0, &self.post_uniform_bg, &[]);
                    p.set_bind_group(1, &self.post.smaa_weight_bg, &[]);
                    p.draw(0..3, 0..1);
                }
                {
                    let mut p = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("smaa blend pass"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                            view: &view,
                            depth_slice: None,
                            resolve_target: None,
                            ops: wgpu::Operations {
                                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                                store: wgpu::StoreOp::Store,
                            },
                        })],
                        depth_stencil_attachment: None,
                        timestamp_writes: None,
                        occlusion_query_set: None,
                        multiview_mask: None,
                    });
                    p.set_pipeline(&self.smaa_blend_pipeline);
                    p.set_bind_group(0, &self.post_uniform_bg, &[]);
                    p.set_bind_group(1, &self.post.aa_ldr_bg, &[]);
                    p.set_bind_group(2, &self.post.smaa_blend_weights_bg, &[]);
                    p.draw(0..3, 0..1);
                }
            }
            AaMode::None | AaMode::Msaa4x => {}
        }

        // Pass 7: Pixel-sharp CEF UI overlay (no depth, never affected by AA).
        let draw_popup = self.popup_visible && self.popup_overlay.bind_group.is_some();
        if self.view_overlay.bind_group.is_some() || draw_popup {
            let mut ui = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("cef ui overlay pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            ui.set_pipeline(&self.overlay_pipeline);
            if let Some(bg) = &self.view_overlay.bind_group {
                ui.set_bind_group(0, bg, &[]);
                ui.draw(0..6, 0..1);
            }
            if draw_popup
                && let Some(bg) = &self.popup_overlay.bind_group
            {
                ui.set_bind_group(0, bg, &[]);
                ui.draw(0..6, 0..1);
            }
        }

        self.prev_view_proj = self.last_view_proj;
        self.queue.submit(std::iter::once(encoder.finish()));
        self.queue.present(frame);
        let render_ms = start.elapsed().as_secs_f64() * 1000.0;
        metrics.render_pass_ms.push(render_ms);
        Ok(())
    }
}

/// Exact port of `cardGeometry('body')` from `client/src/cards.ts`, in physical units.
fn build_rounded_card_mesh() -> (Vec<CubeVertex>, Vec<u16>) {
    const CARD_W: f32 = 0.63;
    const CARD_H: f32 = 0.88;
    const CARD_T: f32 = 0.006;
    const R: f32 = 0.03;
    const HW: f32 = CARD_W * 0.5;
    const HH: f32 = CARD_H * 0.5;
    const HT: f32 = CARD_T * 0.5;
    const ARC_SEGS: usize = 5;

    let corners = [
        (HW - R, HH - R, 0.0_f32),
        (-HW + R, HH - R, 1.0_f32),
        (-HW + R, -HH + R, 2.0_f32),
        (HW - R, -HH + R, 3.0_f32),
    ];
    let mut ring: Vec<[f32; 2]> = Vec::with_capacity(4 * (ARC_SEGS + 1));
    for (cx, cz, a0) in corners {
        for i in 0..=ARC_SEGS {
            let a = (a0 + i as f32 / ARC_SEGS as f32) * std::f32::consts::FRAC_PI_2;
            ring.push([cx + a.cos() * R, cz + a.sin() * R]);
        }
    }
    let n = ring.len();
    let mut verts = Vec::with_capacity(n * 2 + n * 4);
    let mut indices = Vec::with_capacity((n - 2) * 6 + n * 6);

    // Top face (+Y normal, front).
    let top_base = verts.len() as u16;
    for &[x, z] in &ring {
        verts.push(CubeVertex {
            pos: [x, HT, z],
            normal: [0.0, 1.0, 0.0],
            uv: [0.5 + x / CARD_W, 0.5 + z / CARD_H],
        });
    }
    for i in 1..(n - 1) {
        indices.extend_from_slice(&[top_base, top_base + i as u16 + 1, top_base + i as u16]);
    }

    // Bottom face (-Y normal, back).
    let bot_base = verts.len() as u16;
    for &[x, z] in &ring {
        verts.push(CubeVertex {
            pos: [x, -HT, z],
            normal: [0.0, -1.0, 0.0],
            uv: [0.5 - x / CARD_W, 0.5 + z / CARD_H],
        });
    }
    for i in 1..(n - 1) {
        indices.extend_from_slice(&[bot_base, bot_base + i as u16, bot_base + i as u16 + 1]);
    }

    // Side paper edge strip (normal.y == 0).
    for i in 0..n {
        let a = ring[i];
        let b = ring[(i + 1) % n];
        let nx = b[1] - a[1];
        let nz = a[0] - b[0];
        let len = (nx * nx + nz * nz).sqrt().max(1e-6);
        let normal = [nx / len, 0.0, nz / len];
        let base = verts.len() as u16;
        verts.extend_from_slice(&[
            CubeVertex { pos: [a[0], -HT, a[1]], normal, uv: [0.0, 0.0] },
            CubeVertex { pos: [a[0], HT, a[1]], normal, uv: [0.0, 1.0] },
            CubeVertex { pos: [b[0], HT, b[1]], normal, uv: [1.0, 1.0] },
            CubeVertex { pos: [b[0], -HT, b[1]], normal, uv: [1.0, 0.0] },
        ]);
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    (verts, indices)
}

fn create_mat_sheet_texture(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    mips: &[(u32, u32, Vec<u8>)],
) -> wgpu::Texture {
    let (width, height) = (mips[0].0.max(1), mips[0].1.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("mat lettering SDF sheet"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: mips.len() as u32,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    for (mip_idx, (mw, mh, data)) in mips.iter().enumerate() {
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: mip_idx as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            data,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(mw * 4),
                rows_per_image: Some(*mh),
            },
            wgpu::Extent3d {
                width: *mw,
                height: *mh,
                depth_or_array_layers: 1,
            },
        );
    }
    tex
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
