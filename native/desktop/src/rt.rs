use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};

use crate::background::{BackgroundAssets, BackgroundBatch, SITE_COUNT};
use crate::dice::{DieAssets, DieVertex};
use crate::figures::{FigureAssets, FigureUniform, GpuStaticMesh};
use crate::models::{FLOOR, StaticVertex};
use crate::post::HDR_FORMAT;
use crate::room::{ClothVertex, LightingUniform, ROOM_UNIT, RoomAssets};
use crate::scene::{BoxInstance, CardInstance, ClothMatDraw, MAT_D, MAT_W, srgb_to_linear_rgb};

pub const MAX_TLAS_INSTANCES: usize = 4096;
pub const MASK_CASTER: u8 = 0x01;
pub const MASK_WINDOW_WALL: u8 = 0x02;
pub const MASK_FLOOR_LAMP: u8 = 0x04;

pub fn blas_input_usage(device: &wgpu::Device) -> wgpu::BufferUsages {
    if device.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY) {
        wgpu::BufferUsages::BLAS_INPUT
    } else {
        wgpu::BufferUsages::empty()
    }
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct RtInstanceInfo {
    pub albedo_rough: [f32; 4],  // rgb = linear representative albedo, w = roughness
    pub emissive_hint: [f32; 4], // rgb = linear emissive, w = normal_hint (0 gen, 1 +Y, 2 wall, 3 -Y)
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct RtUniform {
    pub inv_view_proj: [[f32; 4]; 4],
    pub prev_view_proj: [[f32; 4]; 4],
    pub eye_frame: [f32; 4],
    pub dims: [f32; 4],
    pub half_dims: [f32; 4],
    pub flags: [u32; 4],
}

#[derive(Clone, Debug, PartialEq)]
pub struct CardStackBox {
    pub center: [f32; 3],
    pub yaw: f32,
    pub half_extents: [f32; 3],
    pub albedo: [f32; 3],
}

fn quat_rotate_vec(v: [f32; 3], q: [f32; 4]) -> [f32; 3] {
    let [qx, qy, qz, qw] = q;
    let tx = 2.0 * (qy * v[2] - qz * v[1]);
    let ty = 2.0 * (qz * v[0] - qx * v[2]);
    let tz = 2.0 * (qx * v[1] - qy * v[0]);
    [
        v[0] + qw * tx + (qy * tz - qz * ty),
        v[1] + qw * ty + (qz * tx - qx * tz),
        v[2] + qw * tz + (qx * ty - qy * tx),
    ]
}

/// Collapses flat stacked cards sharing a quantized (x, z) cell into single stack boxes
/// so decks and discard piles do not create 60-deep overlapping BLAS instances in the TLAS.
pub fn collapse_card_stacks(cards: &[CardInstance]) -> (Vec<&CardInstance>, Vec<CardStackBox>) {
    let mut singles: Vec<&CardInstance> = Vec::new();
    let mut buckets: HashMap<(i32, i32), Vec<&CardInstance>> = HashMap::new();
    for card in cards {
        let up = quat_rotate_vec([0.0, 1.0, 0.0], card.quat);
        if up[1].abs() > 0.96 {
            let key = ((card.pos[0] * 10.0).round() as i32, (card.pos[2] * 10.0).round() as i32);
            buckets.entry(key).or_default().push(card);
        } else {
            singles.push(card);
        }
    }
    let mut stacks: Vec<CardStackBox> = Vec::new();
    for group in buckets.into_values() {
        if group.len() < 2 {
            singles.extend(group);
            continue;
        }
        let mut sum_x = 0.0_f32;
        let mut sum_z = 0.0_f32;
        let mut min_y = f32::INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        let mut top = group[0];
        for c in &group {
            sum_x += c.pos[0];
            sum_z += c.pos[2];
            min_y = min_y.min(c.pos[1]);
            max_y = max_y.max(c.pos[1]);
            if c.pos[1] >= top.pos[1] {
                top = c;
            }
        }
        let inv_n = 1.0 / group.len() as f32;
        let fwd = quat_rotate_vec([0.0, 0.0, 1.0], top.quat);
        let yaw = fwd[0].atan2(fwd[2]);
        let face_up = (top.flags & 1) != 0;
        let albedo = if face_up { [0.58, 0.54, 0.48] } else { [0.18, 0.24, 0.44] };
        stacks.push(CardStackBox {
            center: [sum_x * inv_n, (min_y + max_y) * 0.5, sum_z * inv_n],
            yaw,
            half_extents: [0.315 * top.scale, ((max_y - min_y) + 0.006) * 0.5, 0.44 * top.scale],
            albedo,
        });
    }
    (singles, stacks)
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct AtrousUniform {
    pub step_width: [i32; 4],
}

pub fn identity_3x4() -> [f32; 12] {
    [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
    ]
}

pub fn room_3x4(unit: f32, floor_y: f32) -> [f32; 12] {
    [
        unit, 0.0, 0.0, 0.0,
        0.0, unit, 0.0, floor_y,
        0.0, 0.0, unit, 0.0,
    ]
}

/// Matches `vs_box` / `vs_cloth`:
/// x' = px + (x*sx)*c + (z*sz)*s, y' = py + y*sy, z' = pz - (x*sx)*s + (z*sz)*c.
pub fn yaw_pos_3x4(pos: [f32; 3], yaw: f32, scale: [f32; 3]) -> [f32; 12] {
    let c = yaw.cos();
    let s = yaw.sin();
    [
        scale[0] * c, 0.0, scale[2] * s, pos[0],
        0.0, scale[1], 0.0, pos[1],
        -scale[0] * s, 0.0, scale[2] * c, pos[2],
    ]
}

fn quat_to_cols(q: [f32; 4]) -> ([f32; 3], [f32; 3], [f32; 3]) {
    let [x, y, z, w] = q;
    let xx = x * x;
    let yy = y * y;
    let zz = z * z;
    let xy = x * y;
    let xz = x * z;
    let yz = y * z;
    let wx = w * x;
    let wy = w * y;
    let wz = w * z;
    (
        [1.0 - 2.0 * (yy + zz), 2.0 * (xy + wz), 2.0 * (xz - wy)],
        [2.0 * (xy - wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz + wx)],
        [2.0 * (xz + wy), 2.0 * (yz - wx), 1.0 - 2.0 * (xx + yy)],
    )
}

/// Matches `quat_rotate(p * scale, quat) + pos`.
pub fn pos_quat_scale_3x4(pos: [f32; 3], quat: [f32; 4], scale: [f32; 3]) -> [f32; 12] {
    let (cx, cy, cz) = quat_to_cols(quat);
    [
        cx[0] * scale[0], cy[0] * scale[1], cz[0] * scale[2], pos[0],
        cx[1] * scale[0], cy[1] * scale[1], cz[1] * scale[2], pos[1],
        cx[2] * scale[0], cy[2] * scale[1], cz[2] * scale[2], pos[2],
    ]
}

/// Exact composition of `shaders.wgsl::figure_world`.
pub fn figure_world_3x4(u: &FigureUniform) -> [f32; 12] {
    let sx = f32::from_bits(u.flags[2]);
    let sy = u.part_pos_scale[3];
    let p_tr = [u.part_pos_scale[0], u.part_pos_scale[1], u.part_pos_scale[2]];
    let part = pos_quat_scale_3x4(p_tr, u.part_quat, [sx, sy, 1.0]);
    let yaw = u.seat_pos_yaw[3];
    let c = yaw.cos();
    let s = yaw.sin();
    let spx = u.seat_pos_yaw[0];
    let spy = u.seat_pos_yaw[1];
    let spz = u.seat_pos_yaw[2];
    [
        c * part[0] + s * part[8],
        c * part[1] + s * part[9],
        c * part[2] + s * part[10],
        spx + c * part[3] + s * part[11],
        part[4],
        part[5],
        part[6],
        spy + part[7],
        -s * part[0] + c * part[8],
        -s * part[1] + c * part[9],
        -s * part[2] + c * part[10],
        spz - s * part[3] + c * part[11],
    ]
}

/// Full 4x4 column-major matrix inverse via Gauss-Jordan elimination with partial pivoting.
pub fn mat4_inverse(m: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut a = [[0.0_f64; 8]; 4];
    for row in 0..4 {
        for col in 0..4 {
            a[row][col] = m[col][row] as f64;
        }
        a[row][4 + row] = 1.0;
    }
    for i in 0..4 {
        let mut pivot = i;
        let mut best = a[i][i].abs();
        for r in (i + 1)..4 {
            let v = a[r][i].abs();
            if v > best {
                best = v;
                pivot = r;
            }
        }
        if best < 1e-12 {
            return [
                [1.0, 0.0, 0.0, 0.0],
                [0.0, 1.0, 0.0, 0.0],
                [0.0, 0.0, 1.0, 0.0],
                [0.0, 0.0, 0.0, 1.0],
            ];
        }
        if pivot != i {
            a.swap(i, pivot);
        }
        let inv_diag = 1.0 / a[i][i];
        for c in i..8 {
            a[i][c] *= inv_diag;
        }
        for r in 0..4 {
            if r == i {
                continue;
            }
            let factor = a[r][i];
            if factor != 0.0 {
                for c in i..8 {
                    a[r][c] -= factor * a[i][c];
                }
            }
        }
    }
    let mut out = [[0.0_f32; 4]; 4];
    for row in 0..4 {
        for col in 0..4 {
            out[col][row] = a[row][4 + col] as f32;
        }
    }
    out
}

fn create_mesh_blas(
    device: &wgpu::Device,
    label: &str,
    vertex_count: u32,
    index_count: u32,
    index_format: wgpu::IndexFormat,
    flags: wgpu::AccelerationStructureFlags,
) -> (wgpu::Blas, wgpu::BlasTriangleGeometrySizeDescriptor) {
    let size = wgpu::BlasTriangleGeometrySizeDescriptor {
        vertex_format: wgpu::VertexFormat::Float32x3,
        vertex_count,
        index_format: Some(index_format),
        index_count: Some(index_count),
        flags: wgpu::AccelerationStructureGeometryFlags::OPAQUE,
    };
    let blas = device.create_blas(
        &wgpu::CreateBlasDescriptor {
            label: Some(label),
            flags,
            update_mode: wgpu::AccelerationStructureUpdateMode::Build,
        },
        wgpu::BlasGeometrySizeDescriptors::Triangles {
            descriptors: vec![size.clone()],
        },
    );
    (blas, size)
}

struct StaticBlas {
    blas: wgpu::Blas,
    size: wgpu::BlasTriangleGeometrySizeDescriptor,
}

pub struct StaticBlasSet {
    room_submeshes: Vec<(usize, u32, StaticBlas, [f32; 3], f32)>, // (sub_idx, kind, blas, avg_color, avg_emissive)
    window_wall: StaticBlas,
    cloth: StaticBlas,
    cube: StaticBlas,
    card: StaticBlas,
    dice: HashMap<String, (StaticBlas, [f32; 3])>,
    fig_chair_frame: StaticBlas,
    fig_chair_cushion: StaticBlas,
    fig_body: StaticBlas,
    fig_chest: StaticBlas,
    fig_upper_arm: StaticBlas,
    fig_elbow: StaticBlas,
    fig_forearm: StaticBlas,
    fig_holding: StaticBlas,
    fig_resting: StaticBlas,
    fig_head: StaticBlas,
    bg_furniture: Vec<StaticBlas>,
    bg_card_front: StaticBlas,
    bg_stack: StaticBlas,
    bg_limb: StaticBlas,
    bg_hand: StaticBlas,
    bg_head: StaticBlas,
    bg_mask: StaticBlas,
    built: bool,
}

pub struct RtTargets {
    pub width: u32,
    pub height: u32,
    pub half_width: u32,
    pub half_height: u32,
    pub _g_albedo_msaa: wgpu::Texture,
    pub g_albedo_msaa_view: wgpu::TextureView,
    pub _g_normal_msaa: wgpu::Texture,
    pub g_normal_msaa_view: wgpu::TextureView,
    pub _g_emissive_msaa: wgpu::Texture,
    pub g_emissive_msaa_view: wgpu::TextureView,
    pub _textures: Vec<wgpu::Texture>,
    pub _views: Vec<wgpu::TextureView>,

    pub trace_g0_bg: wgpu::BindGroup,
    pub trace_g1_bg: wgpu::BindGroup,
    pub temporal_g0_bg: [wgpu::BindGroup; 2],
    pub temporal_g1_bg: [wgpu::BindGroup; 2],
    pub atrous_p1_g0_bg: [wgpu::BindGroup; 2], // hist_idx -> reads hist[hist_idx] (step=1)
    pub atrous_p2_g0_bg: [wgpu::BindGroup; 2], // hist_idx -> reads denoise_a (step=2)
    pub atrous_p3_g0_bg: [wgpu::BindGroup; 2], // hist_idx -> reads denoise_b (step=4)
    pub atrous_p4_g0_bg: [wgpu::BindGroup; 2], // hist_idx -> reads denoise_a (step=8)
    pub atrous_out_a_bg: wgpu::BindGroup,
    pub atrous_out_b_bg: wgpu::BindGroup,
    pub resolve_bg: [wgpu::BindGroup; 2], // hist_idx -> reads denoise_b + hist_dn[hist_idx]
}

pub struct RtxGBufferPipelines {
    pub box_pipe: wgpu::RenderPipeline,
    pub mat: wgpu::RenderPipeline,
    pub card_world: wgpu::RenderPipeline,
    pub die: wgpu::RenderPipeline,
    pub room: wgpu::RenderPipeline,
    pub table_wood: wgpu::RenderPipeline,
    pub table_inlay: wgpu::RenderPipeline,
    pub cloth: wgpu::RenderPipeline,
    pub shared_zone: wgpu::RenderPipeline,
    pub figure: wgpu::RenderPipeline,
    pub bg_static: wgpu::RenderPipeline,
    pub bg_card: wgpu::RenderPipeline,
    pub bg_instanced: wgpu::RenderPipeline,
}

#[derive(Clone, Copy)]
pub enum RtFigureMesh {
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
    Neck(usize),
}

pub struct RtFigureInstance<'a> {
    pub mesh: RtFigureMesh,
    pub uniform: &'a FigureUniform,
    pub cast_shadow: bool,
}

pub struct RtEngine {
    pub head: GpuStaticMesh,
    pub static_blas: StaticBlasSet,
    table_wood_blas: Option<StaticBlas>,
    table_inlay_blas: Option<StaticBlas>,
    table_version_built: u64,
    neck_blas: Vec<wgpu::Blas>,
    pub tlas: wgpu::Tlas,
    max_tlas_instances: usize,
    prev_tlas_count: usize,
    rt_instances_buffer: wgpu::Buffer,
    rt_instances_cpu: Vec<RtInstanceInfo>,
    pub rt_uniform_buffer: wgpu::Buffer,
    atrous_step_buffers: [wgpu::Buffer; 4],
    pub hist_idx: usize,
    pub history_reset: bool,

    trace_g0_layout: wgpu::BindGroupLayout,
    trace_g1_layout: wgpu::BindGroupLayout,
    temporal_g0_layout: wgpu::BindGroupLayout,
    temporal_g1_layout: wgpu::BindGroupLayout,
    atrous_g0_layout: wgpu::BindGroupLayout,
    atrous_g1_layout: wgpu::BindGroupLayout,
    resolve_layout: wgpu::BindGroupLayout,

    pub trace_pipeline: wgpu::ComputePipeline,
    pub temporal_pipeline: wgpu::ComputePipeline,
    pub atrous_pipeline: wgpu::ComputePipeline,
    pub resolve_pipeline: wgpu::RenderPipeline,
    pub targets: RtTargets,
}

impl RtEngine {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        device: &wgpu::Device,
        width: u32,
        height: u32,
        lighting_buffer: &wgpu::Buffer,
        depth_msaa_view: &wgpu::TextureView,
        room: &RoomAssets,
        cube_vertex_count: u32,
        cube_index_count: u32,
        card_vertex_count: u32,
        card_index_count: u32,
        dice: &DieAssets,
        figures: &FigureAssets,
        head: GpuStaticMesh,
        bg: &BackgroundAssets,
    ) -> Self {
        let fast_trace = wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE;
        let mk_static = |label: &str, m: &GpuStaticMesh| {
            let (blas, size) = create_mesh_blas(
                device,
                label,
                m.vertex_count,
                m.index_count,
                wgpu::IndexFormat::Uint32,
                fast_trace,
            );
            StaticBlas { blas, size }
        };

        let mut room_submeshes = Vec::new();
        for (i, sub) in room.submeshes.iter().enumerate() {
            if sub.kind <= 3 {
                room_submeshes.push((
                    i,
                    sub.kind,
                    mk_static(&format!("rt room {i}"), &sub.mesh),
                    sub.mesh.avg_color,
                    sub.mesh.avg_emissive,
                ));
            }
        }
        let window_wall = mk_static("rt window wall", &room.window_wall);
        let (cloth_blas, cloth_size) = create_mesh_blas(
            device,
            "rt cloth",
            room.cloth_mesh.vertex_count,
            room.cloth_mesh.index_count,
            wgpu::IndexFormat::Uint32,
            fast_trace,
        );
        let (cube_blas, cube_size) = create_mesh_blas(
            device,
            "rt cube",
            cube_vertex_count,
            cube_index_count,
            wgpu::IndexFormat::Uint16,
            fast_trace,
        );
        let (card_blas, card_size) = create_mesh_blas(
            device,
            "rt card",
            card_vertex_count,
            card_index_count,
            wgpu::IndexFormat::Uint16,
            fast_trace,
        );
        let mut dice_map = HashMap::new();
        for kind in ["d4", "d6", "d3", "d8", "d10", "tens", "d12", "d20", "coin", "any"] {
            let m = dice.mesh(kind);
            let (blas, size) = create_mesh_blas(
                device,
                &format!("rt die {kind}"),
                m.vertex_count,
                m.index_count,
                wgpu::IndexFormat::Uint16,
                fast_trace,
            );
            dice_map.insert(kind.to_owned(), (StaticBlas { blas, size }, m.avg_color));
        }

        let mut bg_furniture = Vec::with_capacity(SITE_COUNT);
        for site in 0..SITE_COUNT {
            let (blas, size) = create_mesh_blas(
                device,
                &format!("rt bg furniture {site}"),
                bg.furniture.vertex_count,
                bg.indices_per_table,
                wgpu::IndexFormat::Uint32,
                fast_trace,
            );
            bg_furniture.push(StaticBlas { blas, size });
        }

        let static_blas = StaticBlasSet {
            room_submeshes,
            window_wall,
            cloth: StaticBlas { blas: cloth_blas, size: cloth_size },
            cube: StaticBlas { blas: cube_blas, size: cube_size },
            card: StaticBlas { blas: card_blas, size: card_size },
            dice: dice_map,
            fig_chair_frame: mk_static("rt chair frame", &figures.chair_frame),
            fig_chair_cushion: mk_static("rt chair cushion", &figures.chair_cushion),
            fig_body: mk_static("rt fig body", &figures.body),
            fig_chest: mk_static("rt fig chest", &figures.chest),
            fig_upper_arm: mk_static("rt fig upper arm", &figures.upper_arm),
            fig_elbow: mk_static("rt fig elbow", &figures.elbow),
            fig_forearm: mk_static("rt fig forearm", &figures.forearm),
            fig_holding: mk_static("rt fig holding", &figures.holding),
            fig_resting: mk_static("rt fig resting", &figures.resting),
            fig_head: mk_static("rt fig head", &head),
            bg_furniture,
            bg_card_front: mk_static("rt bg card front", &bg.card_front_mesh),
            bg_stack: mk_static("rt bg stack", &bg.stack_mesh),
            bg_limb: mk_static("rt bg limb", &bg.limb_mesh),
            bg_hand: mk_static("rt bg hand", &bg.hand_mesh),
            bg_head: mk_static("rt bg head", &bg.head_mesh),
            bg_mask: mk_static("rt bg mask", &bg.mask_mesh),
            built: false,
        };

        let max_tlas_instances = (device.limits().max_tlas_instance_count as usize).min(MAX_TLAS_INSTANCES);
        let tlas = device.create_tlas(&wgpu::CreateTlasDescriptor {
            label: Some("rt scene tlas"),
            max_instances: max_tlas_instances as u32,
            flags: wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE,
            update_mode: wgpu::AccelerationStructureUpdateMode::Build,
        });

        let rt_instances_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("rt instance info buffer"),
            size: (max_tlas_instances.max(1) * size_of::<RtInstanceInfo>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let rt_uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("rt frame uniform"),
            size: size_of::<RtUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        use wgpu::util::DeviceExt;
        let atrous_step_buffers = [1i32, 2, 4, 8].map(|step| {
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("rt atrous step uniform"),
                contents: bytemuck::bytes_of(&AtrousUniform {
                    step_width: [step, 0, 0, 0],
                }),
                usage: wgpu::BufferUsages::UNIFORM,
            })
        });

        let trace_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("rtx trace shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("rtx_trace.wgsl").into()),
        });
        let temporal_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("rtx temporal shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("rtx_temporal.wgsl").into()),
        });
        let atrous_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("rtx atrous shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("rtx_atrous.wgsl").into()),
        });
        let resolve_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("rtx resolve shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("rtx_resolve.wgsl").into()),
        });

        let unfilter_tex = |binding: u32, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let msaa_tex = |binding: u32, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: true,
            },
            count: None,
        };
        let msaa_depth = |binding: u32, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Depth,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: true,
            },
            count: None,
        };
        let storage_rw = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: HDR_FORMAT,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let storage_rw_f32 = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: wgpu::TextureFormat::Rgba32Float,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let uniform_e = |binding: u32, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };

        let trace_g0_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt trace g0 layout"),
            entries: &[
                uniform_e(0, wgpu::ShaderStages::COMPUTE),
                uniform_e(1, wgpu::ShaderStages::COMPUTE),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::AccelerationStructure {
                        vertex_return: false,
                    },
                    count: None,
                },
                msaa_tex(4, wgpu::ShaderStages::COMPUTE),
                msaa_tex(5, wgpu::ShaderStages::COMPUTE),
                msaa_tex(6, wgpu::ShaderStages::COMPUTE),
                msaa_depth(7, wgpu::ShaderStages::COMPUTE),
            ],
        });
        let trace_g1_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt trace g1 layout"),
            entries: &[storage_rw(0), storage_rw(1), storage_rw(2)],
        });
        let temporal_g0_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt temporal g0 layout"),
            entries: &[
                uniform_e(0, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(1, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(2, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(3, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(4, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(5, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(6, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(7, wgpu::ShaderStages::COMPUTE),
                msaa_tex(8, wgpu::ShaderStages::COMPUTE),
                msaa_depth(9, wgpu::ShaderStages::COMPUTE),
            ],
        });
        let temporal_g1_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt temporal g1 layout"),
            entries: &[storage_rw(0), storage_rw(1), storage_rw(2), storage_rw_f32(3)],
        });
        let atrous_g0_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt atrous g0 layout"),
            entries: &[
                uniform_e(0, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(1, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(2, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(3, wgpu::ShaderStages::COMPUTE),
                unfilter_tex(4, wgpu::ShaderStages::COMPUTE),
                uniform_e(5, wgpu::ShaderStages::COMPUTE),
            ],
        });
        let atrous_g1_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt atrous g1 layout"),
            entries: &[storage_rw(0), storage_rw(1), storage_rw(2)],
        });
        let resolve_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rt resolve layout"),
            entries: &[
                uniform_e(0, wgpu::ShaderStages::FRAGMENT),
                uniform_e(1, wgpu::ShaderStages::FRAGMENT),
                unfilter_tex(2, wgpu::ShaderStages::FRAGMENT),
                unfilter_tex(3, wgpu::ShaderStages::FRAGMENT),
                unfilter_tex(4, wgpu::ShaderStages::FRAGMENT),
                unfilter_tex(5, wgpu::ShaderStages::FRAGMENT),
                msaa_tex(6, wgpu::ShaderStages::FRAGMENT),
                msaa_tex(7, wgpu::ShaderStages::FRAGMENT),
                msaa_tex(8, wgpu::ShaderStages::FRAGMENT),
                msaa_depth(9, wgpu::ShaderStages::FRAGMENT),
            ],
        });

        let trace_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("rt trace pl"),
            bind_group_layouts: &[Some(&trace_g0_layout), Some(&trace_g1_layout)],
            immediate_size: 0,
        });
        let temporal_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("rt temporal pl"),
            bind_group_layouts: &[Some(&temporal_g0_layout), Some(&temporal_g1_layout)],
            immediate_size: 0,
        });
        let atrous_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("rt atrous pl"),
            bind_group_layouts: &[Some(&atrous_g0_layout), Some(&atrous_g1_layout)],
            immediate_size: 0,
        });
        let resolve_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("rt resolve pl"),
            bind_group_layouts: &[Some(&resolve_layout)],
            immediate_size: 0,
        });

        let trace_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("rt trace compute"),
            layout: Some(&trace_pl),
            module: &trace_shader,
            entry_point: Some("cs_rt_trace"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let temporal_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("rt temporal compute"),
            layout: Some(&temporal_pl),
            module: &temporal_shader,
            entry_point: Some("cs_rt_temporal"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let atrous_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("rt atrous compute"),
            layout: Some(&atrous_pl),
            module: &atrous_shader,
            entry_point: Some("cs_rt_atrous"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let resolve_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("rt resolve pipeline"),
            layout: Some(&resolve_pl),
            vertex: wgpu::VertexState {
                module: &resolve_shader,
                entry_point: Some("vs_rt_fullscreen"),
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
                module: &resolve_shader,
                entry_point: Some("fs_rt_resolve"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: HDR_FORMAT,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let targets = Self::create_targets(
            device,
            width,
            height,
            &rt_uniform_buffer,
            lighting_buffer,
            &rt_instances_buffer,
            &tlas,
            &atrous_step_buffers,
            depth_msaa_view,
            &trace_g0_layout,
            &trace_g1_layout,
            &temporal_g0_layout,
            &temporal_g1_layout,
            &atrous_g0_layout,
            &atrous_g1_layout,
            &resolve_layout,
        );

        Self {
            static_blas,
            head,
            table_wood_blas: None,
            table_inlay_blas: None,
            table_version_built: 0,
            neck_blas: Vec::new(),
            tlas,
            max_tlas_instances,
            prev_tlas_count: 0,
            rt_instances_buffer,
            rt_instances_cpu: Vec::with_capacity(max_tlas_instances),
            rt_uniform_buffer,
            atrous_step_buffers,
            hist_idx: 0,
            history_reset: true,
            trace_g0_layout,
            trace_g1_layout,
            temporal_g0_layout,
            temporal_g1_layout,
            atrous_g0_layout,
            atrous_g1_layout,
            resolve_layout,
            trace_pipeline,
            temporal_pipeline,
            atrous_pipeline,
            resolve_pipeline,
            targets,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn create_targets(
        device: &wgpu::Device,
        width: u32,
        height: u32,
        rt_uniform_buffer: &wgpu::Buffer,
        lighting_buffer: &wgpu::Buffer,
        rt_instances_buffer: &wgpu::Buffer,
        tlas: &wgpu::Tlas,
        atrous_step_buffers: &[wgpu::Buffer; 4],
        depth_msaa_view: &wgpu::TextureView,
        trace_g0_layout: &wgpu::BindGroupLayout,
        trace_g1_layout: &wgpu::BindGroupLayout,
        temporal_g0_layout: &wgpu::BindGroupLayout,
        temporal_g1_layout: &wgpu::BindGroupLayout,
        atrous_g0_layout: &wgpu::BindGroupLayout,
        atrous_g1_layout: &wgpu::BindGroupLayout,
        resolve_layout: &wgpu::BindGroupLayout,
    ) -> RtTargets {
        let w = width.max(1);
        let h = height.max(1);
        let hw = w.div_ceil(2).max(1);
        let hh = h.div_ceil(2).max(1);
        let mk_msaa = |label: &str| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 4,
                dimension: wgpu::TextureDimension::D2,
                format: HDR_FORMAT,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            (tex, view)
        };
        let mk_stor = |label: &str| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width: hw, height: hh, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: HDR_FORMAT,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            (tex, view)
        };
        let mk_stor_f32 = |label: &str| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width: hw, height: hh, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba32Float,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            (tex, view)
        };

        let (g_albedo_msaa, g_albedo_msaa_view) = mk_msaa("rt g albedo msaa4");
        let (g_normal_msaa, g_normal_msaa_view) = mk_msaa("rt g normal msaa4");
        let (g_emissive_msaa, g_emissive_msaa_view) = mk_msaa("rt g emissive msaa4");
        let (raw_direct, raw_direct_view) = mk_stor("rt raw direct");
        let (raw_gi, raw_gi_view) = mk_stor("rt raw gi");
        let (raw_refl, raw_refl_view) = mk_stor("rt raw refl");
        let (hd0, hdv0) = mk_stor("rt hist direct 0");
        let (hd1, hdv1) = mk_stor("rt hist direct 1");
        let (hg0, hgv0) = mk_stor("rt hist gi 0");
        let (hg1, hgv1) = mk_stor("rt hist gi 1");
        let (hr0, hrv0) = mk_stor("rt hist refl 0");
        let (hr1, hrv1) = mk_stor("rt hist refl 1");
        let (hdn0, hdnv0) = mk_stor_f32("rt hist dn 0");
        let (hdn1, hdnv1) = mk_stor_f32("rt hist dn 1");
        let (denoise_direct_a, denoise_direct_a_view) = mk_stor("rt denoise direct a");
        let (denoise_gi_a, denoise_gi_a_view) = mk_stor("rt denoise gi a");
        let (denoise_refl_a, denoise_refl_a_view) = mk_stor("rt denoise refl a");
        let (denoise_direct_b, denoise_direct_b_view) = mk_stor("rt denoise direct b");
        let (denoise_gi_b, denoise_gi_b_view) = mk_stor("rt denoise gi b");
        let (denoise_refl_b, denoise_refl_b_view) = mk_stor("rt denoise refl b");

        let hist_direct_view = [hdv0, hdv1];
        let hist_gi_view = [hgv0, hgv1];
        let hist_refl_view = [hrv0, hrv1];
        let hist_dn_view = [hdnv0, hdnv1];

        let trace_g0_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("rt trace g0 bg"),
            layout: trace_g0_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: rt_uniform_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: lighting_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: rt_instances_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: tlas.as_binding() },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&g_albedo_msaa_view) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&g_normal_msaa_view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&g_emissive_msaa_view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(depth_msaa_view) },
            ],
        });
        let trace_g1_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("rt trace g1 bg"),
            layout: trace_g1_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&raw_direct_view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&raw_gi_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&raw_refl_view) },
            ],
        });

        let temporal_g0_bg = std::array::from_fn(|cur| {
            let prev = 1 - cur;
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("rt temporal g0 bg"),
                layout: temporal_g0_layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: rt_uniform_buffer.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&raw_direct_view) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&raw_gi_view) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&raw_refl_view) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&hist_direct_view[prev]) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&hist_gi_view[prev]) },
                    wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&hist_refl_view[prev]) },
                    wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&hist_dn_view[prev]) },
                    wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&g_normal_msaa_view) },
                    wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(depth_msaa_view) },
                ],
            })
        });
        let temporal_g1_bg = std::array::from_fn(|cur| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("rt temporal g1 bg"),
                layout: temporal_g1_layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&hist_direct_view[cur]) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&hist_gi_view[cur]) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&hist_refl_view[cur]) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&hist_dn_view[cur]) },
                ],
            })
        });

        let mk_atrous_g0 = |step_buf: &wgpu::Buffer, d: &wgpu::TextureView, g: &wgpu::TextureView, r: &wgpu::TextureView, dn: &wgpu::TextureView| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("rt atrous g0 bg"),
                layout: atrous_g0_layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: step_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(d) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(g) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(r) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(dn) },
                    wgpu::BindGroupEntry { binding: 5, resource: rt_uniform_buffer.as_entire_binding() },
                ],
            })
        };
        let atrous_p1_g0_bg = std::array::from_fn(|cur| {
            mk_atrous_g0(&atrous_step_buffers[0], &hist_direct_view[cur], &hist_gi_view[cur], &hist_refl_view[cur], &hist_dn_view[cur])
        });
        let atrous_p2_g0_bg = std::array::from_fn(|cur| {
            mk_atrous_g0(&atrous_step_buffers[1], &denoise_direct_a_view, &denoise_gi_a_view, &denoise_refl_a_view, &hist_dn_view[cur])
        });
        let atrous_p3_g0_bg = std::array::from_fn(|cur| {
            mk_atrous_g0(&atrous_step_buffers[2], &denoise_direct_b_view, &denoise_gi_b_view, &denoise_refl_b_view, &hist_dn_view[cur])
        });
        let atrous_p4_g0_bg = std::array::from_fn(|cur| {
            mk_atrous_g0(&atrous_step_buffers[3], &denoise_direct_a_view, &denoise_gi_a_view, &denoise_refl_a_view, &hist_dn_view[cur])
        });
        let atrous_out_a_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("rt atrous out a bg"),
            layout: atrous_g1_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&denoise_direct_a_view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&denoise_gi_a_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&denoise_refl_a_view) },
            ],
        });
        let atrous_out_b_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("rt atrous out b bg"),
            layout: atrous_g1_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&denoise_direct_b_view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&denoise_gi_b_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&denoise_refl_b_view) },
            ],
        });

        let resolve_bg = std::array::from_fn(|cur| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("rt resolve bg"),
                layout: resolve_layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: rt_uniform_buffer.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 1, resource: lighting_buffer.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&denoise_direct_b_view) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&denoise_gi_b_view) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&denoise_refl_b_view) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&hist_dn_view[cur]) },
                    wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&g_albedo_msaa_view) },
                    wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&g_normal_msaa_view) },
                    wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&g_emissive_msaa_view) },
                    wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(depth_msaa_view) },
                ],
            })
        });

        let [hdv0, hdv1] = hist_direct_view;
        let [hgv0, hgv1] = hist_gi_view;
        let [hrv0, hrv1] = hist_refl_view;
        let [hdnv0, hdnv1] = hist_dn_view;

        RtTargets {
            width: w,
            height: h,
            half_width: hw,
            half_height: hh,
            _g_albedo_msaa: g_albedo_msaa,
            g_albedo_msaa_view,
            _g_normal_msaa: g_normal_msaa,
            g_normal_msaa_view,
            _g_emissive_msaa: g_emissive_msaa,
            g_emissive_msaa_view,
            _textures: vec![
                raw_direct, raw_gi, raw_refl,
                hd0, hd1, hg0, hg1, hr0, hr1, hdn0, hdn1,
                denoise_direct_a, denoise_gi_a, denoise_refl_a,
                denoise_direct_b, denoise_gi_b, denoise_refl_b,
            ],
            _views: vec![
                raw_direct_view, raw_gi_view, raw_refl_view,
                hdv0, hdv1, hgv0, hgv1, hrv0, hrv1, hdnv0, hdnv1,
                denoise_direct_a_view, denoise_gi_a_view, denoise_refl_a_view,
                denoise_direct_b_view, denoise_gi_b_view, denoise_refl_b_view,
            ],
            trace_g0_bg,
            trace_g1_bg,
            temporal_g0_bg,
            temporal_g1_bg,
            atrous_p1_g0_bg,
            atrous_p2_g0_bg,
            atrous_p3_g0_bg,
            atrous_p4_g0_bg,
            atrous_out_a_bg,
            atrous_out_b_bg,
            resolve_bg,
        }
    }

    pub fn resize(
        &mut self,
        device: &wgpu::Device,
        width: u32,
        height: u32,
        lighting_buffer: &wgpu::Buffer,
        depth_msaa_view: &wgpu::TextureView,
    ) {
        self.targets = Self::create_targets(
            device,
            width,
            height,
            &self.rt_uniform_buffer,
            lighting_buffer,
            &self.rt_instances_buffer,
            &self.tlas,
            &self.atrous_step_buffers,
            depth_msaa_view,
            &self.trace_g0_layout,
            &self.trace_g1_layout,
            &self.temporal_g0_layout,
            &self.temporal_g1_layout,
            &self.atrous_g0_layout,
            &self.atrous_g1_layout,
            &self.resolve_layout,
        );
        self.history_reset = true;
    }

    #[allow(clippy::too_many_arguments)]
    pub fn prepare_and_build(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        view_proj: [[f32; 4]; 4],
        prev_view_proj: [[f32; 4]; 4],
        eye: [f32; 3],
        frame_index: u64,
        lighting: &LightingUniform,
        room: &RoomAssets,
        cube_vb: &wgpu::Buffer,
        cube_ib: &wgpu::Buffer,
        card_vb: &wgpu::Buffer,
        card_ib: &wgpu::Buffer,
        dice: &DieAssets,
        figures: &FigureAssets,
        neck_meshes: &[GpuStaticMesh],
        bg: &BackgroundAssets,
        bg_batch: &BackgroundBatch,
        cloth_mats: &[ClothMatDraw],
        boxes: &[BoxInstance],
        world_cards: &[CardInstance],
        die_instances: &[(String, [f32; 4], [f32; 4])],
        fig_instances: &[RtFigureInstance<'_>],
    ) {
        let rt_u = RtUniform {
            inv_view_proj: mat4_inverse(view_proj),
            prev_view_proj,
            eye_frame: [eye[0], eye[1], eye[2], frame_index as f32],
            dims: [
                self.targets.width as f32,
                self.targets.height as f32,
                1.0 / self.targets.width.max(1) as f32,
                1.0 / self.targets.height.max(1) as f32,
            ],
            half_dims: [
                self.targets.half_width as f32,
                self.targets.half_height as f32,
                1.0 / self.targets.half_width.max(1) as f32,
                1.0 / self.targets.half_height.max(1) as f32,
            ],
            flags: [u32::from(self.history_reset), frame_index as u32, 0, 0],
        };
        queue.write_buffer(&self.rt_uniform_buffer, 0, bytemuck::bytes_of(&rt_u));

        let mut blas_entries: Vec<wgpu::BlasBuildEntry<'_>> = Vec::new();
        let build_static = !self.static_blas.built;
        if build_static {
            let static_stride = size_of::<StaticVertex>() as u64;
            let cloth_stride = size_of::<ClothVertex>() as u64;
            let die_stride = size_of::<DieVertex>() as u64;
            let cube_stride = 32u64; // CubeVertex: pos(12) + normal(12) + uv(8)

            for &(sub_idx, _, ref sb, _, _) in &self.static_blas.room_submeshes {
                let m = &room.submeshes[sub_idx].mesh;
                blas_entries.push(wgpu::BlasBuildEntry {
                    blas: &sb.blas,
                    geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                        size: &sb.size,
                        vertex_buffer: &m.vertex_buffer,
                        first_vertex: 0,
                        vertex_stride: static_stride,
                        index_buffer: Some(&m.index_buffer),
                        first_index: Some(0),
                        transform_buffer: None,
                        transform_buffer_offset: None,
                    }]),
                });
            }
            for (sb, m) in [
                (&self.static_blas.window_wall, &room.window_wall),
                (&self.static_blas.fig_chair_frame, &figures.chair_frame),
                (&self.static_blas.fig_chair_cushion, &figures.chair_cushion),
                (&self.static_blas.fig_body, &figures.body),
                (&self.static_blas.fig_chest, &figures.chest),
                (&self.static_blas.fig_upper_arm, &figures.upper_arm),
                (&self.static_blas.fig_elbow, &figures.elbow),
                (&self.static_blas.fig_forearm, &figures.forearm),
                (&self.static_blas.fig_holding, &figures.holding),
                (&self.static_blas.fig_resting, &figures.resting),
                (&self.static_blas.fig_head, &self.head),
                (&self.static_blas.bg_card_front, &bg.card_front_mesh),
                (&self.static_blas.bg_stack, &bg.stack_mesh),
                (&self.static_blas.bg_limb, &bg.limb_mesh),
                (&self.static_blas.bg_hand, &bg.hand_mesh),
                (&self.static_blas.bg_head, &bg.head_mesh),
                (&self.static_blas.bg_mask, &bg.mask_mesh),
            ] {
                blas_entries.push(wgpu::BlasBuildEntry {
                    blas: &sb.blas,
                    geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                        size: &sb.size,
                        vertex_buffer: &m.vertex_buffer,
                        first_vertex: 0,
                        vertex_stride: static_stride,
                        index_buffer: Some(&m.index_buffer),
                        first_index: Some(0),
                        transform_buffer: None,
                        transform_buffer_offset: None,
                    }]),
                });
            }
            blas_entries.push(wgpu::BlasBuildEntry {
                blas: &self.static_blas.cloth.blas,
                geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                    size: &self.static_blas.cloth.size,
                    vertex_buffer: &room.cloth_mesh.vertex_buffer,
                    first_vertex: 0,
                    vertex_stride: cloth_stride,
                    index_buffer: Some(&room.cloth_mesh.index_buffer),
                    first_index: Some(0),
                    transform_buffer: None,
                    transform_buffer_offset: None,
                }]),
            });
            blas_entries.push(wgpu::BlasBuildEntry {
                blas: &self.static_blas.cube.blas,
                geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                    size: &self.static_blas.cube.size,
                    vertex_buffer: cube_vb,
                    first_vertex: 0,
                    vertex_stride: cube_stride,
                    index_buffer: Some(cube_ib),
                    first_index: Some(0),
                    transform_buffer: None,
                    transform_buffer_offset: None,
                }]),
            });
            blas_entries.push(wgpu::BlasBuildEntry {
                blas: &self.static_blas.card.blas,
                geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                    size: &self.static_blas.card.size,
                    vertex_buffer: card_vb,
                    first_vertex: 0,
                    vertex_stride: cube_stride,
                    index_buffer: Some(card_ib),
                    first_index: Some(0),
                    transform_buffer: None,
                    transform_buffer_offset: None,
                }]),
            });
            for (kind, (sb, _)) in &self.static_blas.dice {
                let m = dice.mesh(kind);
                blas_entries.push(wgpu::BlasBuildEntry {
                    blas: &sb.blas,
                    geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                        size: &sb.size,
                        vertex_buffer: &m.vertex_buffer,
                        first_vertex: 0,
                        vertex_stride: die_stride,
                        index_buffer: Some(&m.index_buffer),
                        first_index: Some(0),
                        transform_buffer: None,
                        transform_buffer_offset: None,
                    }]),
                });
            }
            for (site, sb) in self.static_blas.bg_furniture.iter().enumerate() {
                blas_entries.push(wgpu::BlasBuildEntry {
                    blas: &sb.blas,
                    geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                        size: &sb.size,
                        vertex_buffer: &bg.furniture.vertex_buffer,
                        first_vertex: 0,
                        vertex_stride: static_stride,
                        index_buffer: Some(&bg.furniture.index_buffer),
                        first_index: Some(site as u32 * bg.indices_per_table),
                        transform_buffer: None,
                        transform_buffer_offset: None,
                    }]),
                });
            }
            self.static_blas.built = true;
        }

        // Rebuild table BLASes when table dimensions change.
        if self.table_version_built != room.table_version {
            self.table_version_built = room.table_version;
            let fast_trace = wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE;
            self.table_wood_blas = room.table_wood.as_ref().map(|m| {
                let (blas, size) = create_mesh_blas(device, "rt table wood", m.vertex_count, m.index_count, wgpu::IndexFormat::Uint32, fast_trace);
                StaticBlas { blas, size }
            });
            self.table_inlay_blas = room.table_inlay.as_ref().map(|m| {
                let (blas, size) = create_mesh_blas(device, "rt table inlay", m.vertex_count, m.index_count, wgpu::IndexFormat::Uint32, fast_trace);
                StaticBlas { blas, size }
            });
            if let (Some(sb), Some(m)) = (&self.table_wood_blas, &room.table_wood) {
                blas_entries.push(wgpu::BlasBuildEntry {
                    blas: &sb.blas,
                    geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                        size: &sb.size,
                        vertex_buffer: &m.vertex_buffer,
                        first_vertex: 0,
                        vertex_stride: size_of::<StaticVertex>() as u64,
                        index_buffer: Some(&m.index_buffer),
                        first_index: Some(0),
                        transform_buffer: None,
                        transform_buffer_offset: None,
                    }]),
                });
            }
            if let (Some(sb), Some(m)) = (&self.table_inlay_blas, &room.table_inlay) {
                blas_entries.push(wgpu::BlasBuildEntry {
                    blas: &sb.blas,
                    geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                        size: &sb.size,
                        vertex_buffer: &m.vertex_buffer,
                        first_vertex: 0,
                        vertex_stride: size_of::<StaticVertex>() as u64,
                        index_buffer: Some(&m.index_buffer),
                        first_index: Some(0),
                        transform_buffer: None,
                        transform_buffer_offset: None,
                    }]),
                });
            }
        }

        // Dynamic neck BLASes for current frame (kept alive until next frame).
        let mut new_necks: Vec<(wgpu::Blas, wgpu::BlasTriangleGeometrySizeDescriptor)> = Vec::with_capacity(neck_meshes.len());
        for m in neck_meshes {
            new_necks.push(create_mesh_blas(
                device,
                "rt figure neck",
                m.vertex_count,
                m.index_count,
                wgpu::IndexFormat::Uint32,
                wgpu::AccelerationStructureFlags::PREFER_FAST_BUILD,
            ));
        }
        let neck_count = new_necks.len();
        for (i, (blas, size)) in new_necks.iter().enumerate() {
            let m = &neck_meshes[i];
            blas_entries.push(wgpu::BlasBuildEntry {
                blas,
                geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                    size,
                    vertex_buffer: &m.vertex_buffer,
                    first_vertex: 0,
                    vertex_stride: size_of::<StaticVertex>() as u64,
                    index_buffer: Some(&m.index_buffer),
                    first_index: Some(0),
                    transform_buffer: None,
                    transform_buffer_offset: None,
                }]),
            });
        }

        // Populate TLAS instances + matching per-instance material metadata.
        self.rt_instances_cpu.clear();
        let mut count = 0usize;
        let max_n = self.max_tlas_instances;
        let mut push_inst = |tlas: &mut wgpu::Tlas, blas: &wgpu::Blas, transform: [f32; 12], mask: u8, info: RtInstanceInfo| {
            if count >= max_n {
                return;
            }
            let idx = count as u32;
            tlas[count] = Some(wgpu::TlasInstance::new(blas, transform, idx, mask));
            self.rt_instances_cpu.push(info);
            count += 1;
        };

        let room_xform = room_3x4(ROOM_UNIT, FLOOR);
        let lamps = 0.12 * lighting.sun_color[3] + lighting.hemi_sky[3];
        for &(_, kind, ref sb, avg_c, avg_em) in &self.static_blas.room_submeshes {
            let (mask, emissive, hint) = match kind {
                1 => (MASK_FLOOR_LAMP, [0.0; 3], 1.0),
                3 => {
                    let e = avg_em * 4.0 * lamps;
                    (MASK_FLOOR_LAMP, [avg_c[0] * e, avg_c[1] * e, avg_c[2] * e], 3.0)
                }
                _ => (MASK_CASTER, [avg_c[0] * avg_em * 4.0, avg_c[1] * avg_em * 4.0, avg_c[2] * avg_em * 4.0], 2.0),
            };
            push_inst(
                &mut self.tlas,
                &sb.blas,
                room_xform,
                mask,
                RtInstanceInfo {
                    albedo_rough: [avg_c[0], avg_c[1], avg_c[2], 0.9],
                    emissive_hint: [emissive[0], emissive[1], emissive[2], hint],
                },
            );
        }
        push_inst(
            &mut self.tlas,
            &self.static_blas.window_wall.blas,
            identity_3x4(),
            MASK_WINDOW_WALL,
            RtInstanceInfo {
                albedo_rough: [0.5, 0.5, 0.5, 1.0],
                emissive_hint: [0.0, 0.0, 0.0, 2.0],
            },
        );
        if let Some(sb) = &self.table_wood_blas {
            push_inst(
                &mut self.tlas,
                &sb.blas,
                identity_3x4(),
                MASK_CASTER,
                RtInstanceInfo {
                    albedo_rough: [0.22, 0.13, 0.07, 0.05],
                    emissive_hint: [0.0, 0.0, 0.0, 1.0],
                },
            );
        }
        if let Some(sb) = &self.table_inlay_blas {
            push_inst(
                &mut self.tlas,
                &sb.blas,
                identity_3x4(),
                MASK_CASTER,
                RtInstanceInfo {
                    albedo_rough: [0.78, 0.72, 0.56, 0.65],
                    emissive_hint: [0.0, 0.0, 0.0, 1.0],
                },
            );
        }

        for mat in cloth_mats {
            let lin = srgb_to_linear_rgb([mat.color[0], mat.color[1], mat.color[2]]);
            push_inst(
                &mut self.tlas,
                &self.static_blas.cloth.blas,
                yaw_pos_3x4(mat.center, mat.yaw, [1.0, 1.0, 1.0]),
                MASK_CASTER,
                RtInstanceInfo {
                    albedo_rough: [lin[0], lin[1], lin[2], 0.92],
                    emissive_hint: [0.0, 0.0, 0.0, 1.0],
                },
            );
        }
        if cloth_mats.is_empty() {
            for b in boxes {
                push_inst(
                    &mut self.tlas,
                    &self.static_blas.cube.blas,
                    yaw_pos_3x4(b.center, b.yaw, b.half_extents),
                    MASK_CASTER,
                    RtInstanceInfo {
                        albedo_rough: [b.color[0], b.color[1], b.color[2], 0.85],
                        emissive_hint: [0.0, 0.0, 0.0, 1.0],
                    },
                );
            }
        }

        let (single_cards, card_stacks) = collapse_card_stacks(world_cards);
        for stack in card_stacks {
            push_inst(
                &mut self.tlas,
                &self.static_blas.cube.blas,
                yaw_pos_3x4(stack.center, stack.yaw, stack.half_extents),
                MASK_CASTER,
                RtInstanceInfo {
                    albedo_rough: [stack.albedo[0], stack.albedo[1], stack.albedo[2], 0.72],
                    emissive_hint: [0.0, 0.0, 0.0, 1.0],
                },
            );
        }
        for card in single_cards.into_iter().take(1500) {
            let face_up = (card.flags & 1) != 0;
            let albedo = if face_up { [0.58, 0.54, 0.48] } else { [0.18, 0.24, 0.44] };
            push_inst(
                &mut self.tlas,
                &self.static_blas.card.blas,
                pos_quat_scale_3x4(card.pos, card.quat, [card.scale; 3]),
                MASK_CASTER,
                RtInstanceInfo {
                    albedo_rough: [albedo[0], albedo[1], albedo[2], 0.72],
                    emissive_hint: [0.0, 0.0, 0.0, 1.0],
                },
            );
        }

        for (kind, pos_scale, quat) in die_instances {
            if let Some((sb, avg_c)) = self.static_blas.dice.get(kind.as_str()) {
                push_inst(
                    &mut self.tlas,
                    &sb.blas,
                    pos_quat_scale_3x4([pos_scale[0], pos_scale[1], pos_scale[2]], *quat, [pos_scale[3]; 3]),
                    MASK_CASTER,
                    RtInstanceInfo {
                        albedo_rough: [avg_c[0], avg_c[1], avg_c[2], 0.18],
                        emissive_hint: [0.0, 0.0, 0.0, 0.0],
                    },
                );
            }
        }

        for fi in fig_instances {
            if !fi.cast_shadow {
                continue;
            }
            let kind = fi.uniform.flags[0];
            let (blas, info) = match fi.mesh {
                RtFigureMesh::ChairFrame => (&self.static_blas.fig_chair_frame.blas, RtInstanceInfo { albedo_rough: [0.24, 0.14, 0.08, 0.72], emissive_hint: [0.0; 4] }),
                RtFigureMesh::ChairCushion => (&self.static_blas.fig_chair_cushion.blas, RtInstanceInfo { albedo_rough: [0.26, 0.06, 0.05, 0.90], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Body => (&self.static_blas.fig_body.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Chest => (&self.static_blas.fig_chest.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::UpperArm => (&self.static_blas.fig_upper_arm.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Elbow => (&self.static_blas.fig_elbow.blas, RtInstanceInfo { albedo_rough: [0.72, 0.63, 0.49, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Forearm => (&self.static_blas.fig_forearm.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Holding => (&self.static_blas.fig_holding.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Resting => (&self.static_blas.fig_resting.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Head => (&self.static_blas.fig_head.blas, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                RtFigureMesh::Neck(ni) if ni < neck_count => (&new_necks[ni].0, RtInstanceInfo { albedo_rough: [0.85, 0.83, 0.79, 0.04], emissive_hint: [0.0; 4] }),
                _ => continue,
            };
            let mut patched = info;
            if kind == 3 || kind == 4 {
                let g = f32::from_bits(fi.uniform.flags[1]).clamp(0.0, 1.0);
                if g > 0.01 {
                    patched.albedo_rough[0] = patched.albedo_rough[0] * (1.0 - g) + 0.12 * g;
                    patched.albedo_rough[1] = patched.albedo_rough[1] * (1.0 - g) + 0.44 * g;
                    patched.albedo_rough[2] = patched.albedo_rough[2] * (1.0 - g) + 0.10 * g;
                }
            }
            push_inst(&mut self.tlas, blas, figure_world_3x4(fi.uniform), MASK_CASTER, patched);
        }

        if bg.enabled && bg.table_count > 0 {
            let active_sites = bg.table_count.min(self.static_blas.bg_furniture.len());
            for site in 0..active_sites {
                push_inst(
                    &mut self.tlas,
                    &self.static_blas.bg_furniture[site].blas,
                    identity_3x4(),
                    MASK_CASTER,
                    RtInstanceInfo {
                        albedo_rough: [0.28, 0.19, 0.13, 0.7],
                        emissive_hint: [0.0, 0.0, 0.0, 1.0],
                    },
                );
            }
            for (sb, (start, cnt)) in [
                (&self.static_blas.bg_stack, bg_batch.stacks),
                (&self.static_blas.bg_limb, bg_batch.limbs),
                (&self.static_blas.bg_hand, bg_batch.hands),
                (&self.static_blas.bg_head, bg_batch.heads),
            ] {
                let end = (start + cnt) as usize;
                for inst in &bg_batch.instances[(start as usize).min(bg_batch.instances.len())..end.min(bg_batch.instances.len())] {
                    let scale = [inst.pos_sx[3], inst.scale_yz_kind[0], inst.scale_yz_kind[1]];
                    let rough = if inst.scale_yz_kind[2] > 0.5 && inst.scale_yz_kind[2] < 1.5 { 0.04 } else { 0.8 };
                    push_inst(
                        &mut self.tlas,
                        &sb.blas,
                        pos_quat_scale_3x4([inst.pos_sx[0], inst.pos_sx[1], inst.pos_sx[2]], inst.quat, scale),
                        MASK_CASTER,
                        RtInstanceInfo {
                            albedo_rough: [inst.color[0], inst.color[1], inst.color[2], rough],
                            emissive_hint: [0.0; 4],
                        },
                    );
                }
            }
        }

        // Clear any trailing slots left over from a larger previous frame.
        if self.prev_tlas_count > count {
            for slot in count..self.prev_tlas_count {
                self.tlas[slot] = None;
            }
        }
        self.prev_tlas_count = count;

        if self.rt_instances_cpu.is_empty() {
            self.rt_instances_cpu.push(RtInstanceInfo {
                albedo_rough: [0.5, 0.5, 0.5, 0.8],
                emissive_hint: [0.0; 4],
            });
        }
        queue.write_buffer(
            &self.rt_instances_buffer,
            0,
            bytemuck::cast_slice(&self.rt_instances_cpu),
        );

        encoder.build_acceleration_structures(&blas_entries, [&self.tlas]);
        // Keep newly built neck BLASes alive across queue submission.
        self.neck_blas = new_necks.into_iter().map(|(b, _)| b).collect();
        let _ = (MAT_W, MAT_D);
    }

    pub fn encode_passes(&mut self, encoder: &mut wgpu::CommandEncoder, scene_color_view: &wgpu::TextureView) {
        let gx = self.targets.half_width.div_ceil(8);
        let gy = self.targets.half_height.div_ceil(8);
        let cur = self.hist_idx;

        {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("rt trace pass"),
                timestamp_writes: None,
            });
            cpass.set_pipeline(&self.trace_pipeline);
            cpass.set_bind_group(0, &self.targets.trace_g0_bg, &[]);
            cpass.set_bind_group(1, &self.targets.trace_g1_bg, &[]);
            cpass.dispatch_workgroups(gx, gy, 1);
        }
        {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("rt temporal pass"),
                timestamp_writes: None,
            });
            cpass.set_pipeline(&self.temporal_pipeline);
            cpass.set_bind_group(0, &self.targets.temporal_g0_bg[cur], &[]);
            cpass.set_bind_group(1, &self.targets.temporal_g1_bg[cur], &[]);
            cpass.dispatch_workgroups(gx, gy, 1);
        }
        for (g0, g1) in [
            (&self.targets.atrous_p1_g0_bg[cur], &self.targets.atrous_out_a_bg),
            (&self.targets.atrous_p2_g0_bg[cur], &self.targets.atrous_out_b_bg),
            (&self.targets.atrous_p3_g0_bg[cur], &self.targets.atrous_out_a_bg),
            (&self.targets.atrous_p4_g0_bg[cur], &self.targets.atrous_out_b_bg),
        ] {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("rt atrous pass"),
                timestamp_writes: None,
            });
            cpass.set_pipeline(&self.atrous_pipeline);
            cpass.set_bind_group(0, g0, &[]);
            cpass.set_bind_group(1, g1, &[]);
            cpass.dispatch_workgroups(gx, gy, 1);
        }
        {
            let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("rt smart msaa resolve pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: scene_color_view,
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
            rpass.set_pipeline(&self.resolve_pipeline);
            rpass.set_bind_group(0, &self.targets.resolve_bg[cur], &[]);
            rpass.draw(0..3, 0..1);
        }

        self.hist_idx = 1 - cur;
        self.history_reset = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apply_3x4(t: [f32; 12], p: [f32; 3]) -> [f32; 3] {
        [
            t[0] * p[0] + t[1] * p[1] + t[2] * p[2] + t[3],
            t[4] * p[0] + t[5] * p[1] + t[6] * p[2] + t[7],
            t[8] * p[0] + t[9] * p[1] + t[10] * p[2] + t[11],
        ]
    }

    fn quat_rotate(v: [f32; 3], q: [f32; 4]) -> [f32; 3] {
        let [qx, qy, qz, qw] = q;
        let tx = 2.0 * (qy * v[2] - qz * v[1]);
        let ty = 2.0 * (qz * v[0] - qx * v[2]);
        let tz = 2.0 * (qx * v[1] - qy * v[0]);
        [
            v[0] + qw * tx + (qy * tz - qz * ty),
            v[1] + qw * ty + (qz * tx - qx * tz),
            v[2] + qw * tz + (qx * ty - qy * tx),
        ]
    }

    #[test]
    fn mat4_inverse_round_trips() {
        let m = [
            [1.8, 0.2, -0.1, 0.0],
            [0.0, 2.4, 0.3, 0.0],
            [0.15, -0.25, -1.01, -1.0],
            [0.4, -1.2, -0.2, 0.0],
        ];
        let inv = mat4_inverse(m);
        for c in 0..4 {
            for r in 0..4 {
                let mut sum = 0.0_f32;
                for k in 0..4 {
                    sum += m[k][r] * inv[c][k];
                }
                let expected = if r == c { 1.0 } else { 0.0 };
                assert!((sum - expected).abs() < 1e-4, "mismatch at ({r},{c}): {sum}");
            }
        }
    }

    #[test]
    fn transforms_match_shader_formulas() {
        let p = [0.35, -0.2, 0.75];
        let yaw = 0.83_f32;
        let pos = [1.2, -0.5, 2.4];
        let sc = [1.5, 0.8, 2.2];
        let got_yaw = apply_3x4(yaw_pos_3x4(pos, yaw, sc), p);
        let (c, s) = (yaw.cos(), yaw.sin());
        let exp_yaw = [
            pos[0] + (p[0] * sc[0]) * c + (p[2] * sc[2]) * s,
            pos[1] + p[1] * sc[1],
            pos[2] - (p[0] * sc[0]) * s + (p[2] * sc[2]) * c,
        ];
        for i in 0..3 {
            assert!((got_yaw[i] - exp_yaw[i]).abs() < 1e-5);
        }

        let a = 0.6_f32;
        let q = [0.3 * a.sin(), 0.7 * a.sin(), -0.648074 * a.sin(), a.cos()];
        let ql = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        let q = [q[0] / ql, q[1] / ql, q[2] / ql, q[3] / ql];
        let got_pqs = apply_3x4(pos_quat_scale_3x4(pos, q, sc), p);
        let rot = quat_rotate([p[0] * sc[0], p[1] * sc[1], p[2] * sc[2]], q);
        for i in 0..3 {
            assert!((got_pqs[i] - (pos[i] + rot[i])).abs() < 1e-5);
        }

        let fu = FigureUniform {
            seat_pos_yaw: [2.0, -0.1, -3.5, 1.1],
            part_pos_scale: [0.2, 0.9, 3.1, 1.35],
            part_quat: q,
            color_tint: [1.0; 4],
            flags: [3, 0.0_f32.to_bits(), (-1.0_f32).to_bits(), 1],
        };
        let got_fig = apply_3x4(figure_world_3x4(&fu), p);
        let scaled = [p[0] * -1.0, p[1] * 1.35, p[2]];
        let r_part = quat_rotate(scaled, q);
        let local = [0.2 + r_part[0], 0.9 + r_part[1], 3.1 + r_part[2]];
        let (fc, fs) = (1.1_f32.cos(), 1.1_f32.sin());
        let exp_fig = [
            2.0 + local[0] * fc + local[2] * fs,
            -0.1 + local[1],
            -3.5 - local[0] * fs + local[2] * fc,
        ];
        for i in 0..3 {
            assert!((got_fig[i] - exp_fig[i]).abs() < 1e-5);
        }
    }

    #[test]
    fn collapses_flat_stacked_cards_into_single_box() {
        let mk_card = |pos: [f32; 3], quat: [f32; 4], flags: u32| CardInstance {
            pos,
            scale: 1.0,
            quat,
            front_layer: -1,
            back_layer: -1,
            flags,
            _pad: 0,
            aura: [0.0; 4],
        };
        let mut cards = Vec::with_capacity(62);
        for i in 0..60 {
            cards.push(mk_card([2.0, 0.01 + i as f32 * 0.006, 1.5], [0.0, 0.0, 1.0, 0.0], 0));
        }
        // One separate flat card
        cards.push(mk_card([-1.0, 0.01, 0.5], [0.0, 0.0, 0.0, 1.0], 1));
        // One tilted card at the deck coordinates (must not merge)
        let s = (0.7_f32 * 0.5).sin();
        let c = (0.7_f32 * 0.5).cos();
        cards.push(mk_card([2.0, 0.5, 1.5], [s, 0.0, 0.0, c], 1));

        let (singles, stacks) = collapse_card_stacks(&cards);
        assert_eq!(stacks.len(), 1);
        assert_eq!(singles.len(), 2);
        let st = &stacks[0];
        assert!((st.center[0] - 2.0).abs() < 1e-4);
        assert!((st.center[2] - 1.5).abs() < 1e-4);
        assert!((st.half_extents[0] - 0.315).abs() < 1e-4);
        assert!((st.half_extents[2] - 0.44).abs() < 1e-4);
        assert!(st.half_extents[1] > 0.17);
        assert_eq!(st.albedo, [0.18, 0.24, 0.44]);
    }
}
