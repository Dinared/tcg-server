use std::f32::consts::PI;

use anyhow::Result;
use bytemuck::{Pod, Zeroable};

use crate::cef_host::{BgBodySpec, BgCardSpec, BgStackSpec};
use crate::figures::{GpuStaticMesh, quat_from_unit_vectors};
use crate::models::{FLOOR, ModelLibrary, PlacedPart, StaticMeshCpu, StaticVertex};
use crate::scene::parse_hex_color;

pub const SITE_COUNT: usize = 10;
pub const BG_SITES: [(f32, f32, f32); SITE_COUNT] = [
    (-10.0, -22.0, 0.35), (10.0, 22.0, 0.25),
    (11.0, -22.0, -0.5), (-11.0, 22.0, -0.45),
    (0.5, -27.5, 1.45), (-0.5, 27.5, 1.7),
    (-21.0, -27.0, 1.2), (21.0, 27.0, 1.25),
    (21.5, -27.0, -1.3), (-21.5, 27.0, -1.2),
];

const CARD_W: f32 = 0.63;
const CARD_H: f32 = 0.88;
const LONG: f32 = 2.75;
const WIDE: f32 = 2.6;
const BODY: f32 = 3.75;
const HIPS_Y: f32 = -0.95;
const HEAD_LOCAL: [f32; 3] = [0.0, 1.62, BODY - 0.3];
const CHEST_LOCAL: [f32; 3] = [0.0, 0.98, BODY - 0.05];
const LIMB_R: f32 = 0.06;

const SKINS: [&str; 4] = ["#f3f1ec", "#ece2d6", "#e6e9ec", "#f1eadb"];
const PASTELS: [&str; 7] = [
    "#f6d7a8", "#cfe6b8", "#bcdcf2", "#e6c6ea", "#f4bfb2", "#f3eab0", "#d3cdf0",
];

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct BackgroundInstance {
    pub pos_sx: [f32; 4],        // xyz = world position, w = scale_x
    pub scale_yz_kind: [f32; 4], // x = scale_y, y = scale_z, z = kind (0=matte, 1=porcelain, 2=textured), w = 0
    pub quat: [f32; 4],
    pub color: [f32; 4],
}

#[derive(Clone, Default)]
pub struct SiteDynamic {
    pub card_fronts: Vec<BackgroundInstance>,
    pub card_backs: Vec<BackgroundInstance>,
    pub stacks: Vec<BackgroundInstance>,
    pub limbs: Vec<BackgroundInstance>,
    pub hands: Vec<BackgroundInstance>,
    pub heads: Vec<BackgroundInstance>,
    pub masks: Vec<BackgroundInstance>,
}

/// Contiguous packed instance ranges inside `bg_instance_buffer`.
#[derive(Clone, Debug, Default)]
pub struct BackgroundBatch {
    pub instances: Vec<BackgroundInstance>,
    pub card_fronts: (u32, u32),
    pub card_backs: (u32, u32),
    pub stacks: (u32, u32),
    pub limbs: (u32, u32),
    pub hands: (u32, u32),
    pub heads: (u32, u32),
    pub masks: (u32, u32),
}

pub struct BackgroundAssets {
    pub furniture: GpuStaticMesh,
    pub indices_per_table: u32,
    pub card_front_mesh: GpuStaticMesh,
    pub card_back_mesh: GpuStaticMesh,
    pub stack_mesh: GpuStaticMesh,
    pub limb_mesh: GpuStaticMesh,
    pub hand_mesh: GpuStaticMesh,
    pub head_mesh: GpuStaticMesh,
    pub mask_mesh: GpuStaticMesh,
    pub mask_bind_group: wgpu::BindGroup,
    pub card_front_bind_group: wgpu::BindGroup,
    pub card_back_bind_group: wgpu::BindGroup,
    _textures: Vec<wgpu::Texture>,
    pub enabled: bool,
    pub table_count: usize,
    pub sites: Vec<SiteDynamic>,
}

impl BackgroundAssets {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        models: &ModelLibrary,
        tex_layout: &wgpu::BindGroupLayout,
    ) -> Result<Self> {
        let (mesh, idx_per) = build_furniture_mesh(models)?;
        let card_front_mesh =
            GpuStaticMesh::upload(device, "bg card front", &bg_card_quad(true));
        let card_back_mesh =
            GpuStaticMesh::upload(device, "bg card back", &bg_card_quad(false));
        let stack_mesh =
            GpuStaticMesh::upload(device, "bg stack box", &bg_stack_box());
        let limb_mesh = GpuStaticMesh::upload(
            device,
            "bg crowd limb",
            &models.assemble(
                &[PlacedPart {
                    part: "crowd_limb",
                    color_override: Some(("skin", [1.0; 4])),
                    ..PlacedPart::simple("crowd_limb")
                }],
                true,
            )?,
        );
        let hand_mesh = GpuStaticMesh::upload(
            device,
            "bg crowd hand",
            &models.assemble(
                &[PlacedPart {
                    part: "crowd_hand",
                    color_override: Some(("skin", [1.0; 4])),
                    ..PlacedPart::simple("crowd_hand")
                }],
                true,
            )?,
        );
        let head_mesh = GpuStaticMesh::upload(
            device,
            "bg crowd head",
            &models.assemble(
                &[PlacedPart {
                    part: "crowd_head",
                    color_override: Some(("skin", [1.0; 4])),
                    ..PlacedPart::simple("crowd_head")
                }],
                true,
            )?,
        );
        let mask_mesh = GpuStaticMesh::upload(device, "bg smiley mask", &mask_shape_mesh());

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("bg texture sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let (mask_tex, mask_bind_group) = upload_rgba_tex(
            device,
            queue,
            tex_layout,
            &sampler,
            "bg face mask",
            128,
            128,
            &paint_face_rgba(),
        );
        let (front_tex, card_front_bind_group) = upload_rgba_tex(
            device,
            queue,
            tex_layout,
            &sampler,
            "bg card front",
            63,
            88,
            &paint_card_front_rgba(),
        );
        let (back_tex, card_back_bind_group) = upload_rgba_tex(
            device,
            queue,
            tex_layout,
            &sampler,
            "bg card back",
            63,
            88,
            &paint_card_back_rgba(),
        );

        let mut sites = vec![SiteDynamic::default(); SITE_COUNT];
        for (site, dyn_site) in sites.iter_mut().enumerate() {
            populate_bodies(site, &resting_bodies(), dyn_site);
        }

        Ok(Self {
            furniture: GpuStaticMesh::upload(device, "bg furniture", &mesh),
            indices_per_table: idx_per,
            card_front_mesh,
            card_back_mesh,
            stack_mesh,
            limb_mesh,
            hand_mesh,
            head_mesh,
            mask_mesh,
            mask_bind_group,
            card_front_bind_group,
            card_back_bind_group,
            _textures: vec![mask_tex, front_tex, back_tex],
            enabled: false,
            table_count: 0,
            sites,
        })
    }

    pub fn active_furniture_indices(&self) -> u32 {
        if !self.enabled {
            0
        } else {
            self.table_count.min(SITE_COUNT) as u32 * self.indices_per_table
        }
    }

    pub fn update_site(
        &mut self,
        site: usize,
        cards: &[BgCardSpec],
        stacks: &[BgStackSpec],
        bodies: &[BgBodySpec],
    ) {
        if site >= SITE_COUNT {
            return;
        }
        let target = &mut self.sites[site];
        target.card_fronts.clear();
        target.card_backs.clear();
        target.stacks.clear();
        for c in cards {
            let wp = site_world_pos(site, c.p);
            let wq = site_world_quat(site, c.q);
            let col = hex_linear(&c.color, [0.24, 0.28, 0.36, 1.0]);
            target.card_fronts.push(BackgroundInstance {
                pos_sx: [wp[0], wp[1], wp[2], 1.0],
                scale_yz_kind: [1.0, 1.0, 2.0, 0.0],
                quat: wq,
                color: col,
            });
            target.card_backs.push(BackgroundInstance {
                pos_sx: [wp[0], wp[1], wp[2], 1.0],
                scale_yz_kind: [1.0, 1.0, 2.0, 0.0],
                quat: wq,
                color: [1.0; 4],
            });
        }
        let stack_col = hex_linear("#e8e4da", [0.8, 0.78, 0.72, 1.0]);
        for st in stacks {
            let h = st.height.max(0.002);
            let wp = site_world_pos(site, st.p);
            let half = st.yaw * 0.5;
            let wq = site_world_quat(site, [0.0, half.sin(), 0.0, half.cos()]);
            target.stacks.push(BackgroundInstance {
                pos_sx: [wp[0], wp[1], wp[2], 1.0],
                scale_yz_kind: [h, 1.0, 0.0, 0.0],
                quat: wq,
                color: stack_col,
            });
        }
        if bodies.len() == 2 {
            populate_bodies(site, bodies, target);
        } else if target.heads.is_empty() {
            populate_bodies(site, &resting_bodies(), target);
        }
    }

    pub fn collect_batch(&self) -> BackgroundBatch {
        let mut batch = BackgroundBatch::default();
        if !self.enabled {
            return batch;
        }
        let n = self.table_count.min(SITE_COUNT);
        let push = |out: &mut Vec<BackgroundInstance>, pick: fn(&SiteDynamic) -> &[BackgroundInstance]| -> (u32, u32) {
            let start = out.len() as u32;
            for site in self.sites.iter().take(n) {
                out.extend_from_slice(pick(site));
            }
            (start, out.len() as u32 - start)
        };
        batch.card_fronts = push(&mut batch.instances, |s| &s.card_fronts);
        batch.card_backs = push(&mut batch.instances, |s| &s.card_backs);
        batch.stacks = push(&mut batch.instances, |s| &s.stacks);
        batch.limbs = push(&mut batch.instances, |s| &s.limbs);
        batch.hands = push(&mut batch.instances, |s| &s.hands);
        batch.heads = push(&mut batch.instances, |s| &s.heads);
        batch.masks = push(&mut batch.instances, |s| &s.masks);
        batch
    }
}

fn resting_bodies() -> [BgBodySpec; 2] {
    let make = |seat: usize| {
        let turn = seat_turn_quat(seat);
        BgBodySpec {
            left: apply_quat([-0.55, 0.12, 2.35], turn),
            right: apply_quat([0.55, 0.12, 2.35], turn),
            yaw: 0.0,
            pitch: -0.5,
        }
    };
    [make(0), make(1)]
}

fn populate_bodies(site: usize, bodies: &[BgBodySpec], out: &mut SiteDynamic) {
    out.limbs.clear();
    out.hands.clear();
    out.heads.clear();
    out.masks.clear();
    for (seat, b) in bodies.iter().take(2).enumerate() {
        let turn = seat_turn_quat(seat);
        let skin = hex_linear(SKINS[(site * 3 + seat) % SKINS.len()], [0.85, 0.83, 0.78, 1.0]);
        let pastel = hex_linear(PASTELS[(site * 5 + seat * 2) % PASTELS.len()], [0.85, 0.82, 0.78, 1.0]);
        let mask_tint = [
            pastel[0] * 0.55 + 0.45,
            pastel[1] * 0.55 + 0.45,
            pastel[2] * 0.55 + 0.45,
            1.0,
        ];

        let head_local = apply_quat(HEAD_LOCAL, turn);
        let head_q_local = quat_mul(
            quat_mul(turn, quat_from_axis_angle([0.0, 1.0, 0.0], b.yaw + PI)),
            quat_from_axis_angle([1.0, 0.0, 0.0], -b.pitch),
        );
        let head_wp = site_world_pos(site, head_local);
        let head_wq = site_world_quat(site, head_q_local);
        out.heads.push(BackgroundInstance {
            pos_sx: [head_wp[0], head_wp[1], head_wp[2], 1.0],
            scale_yz_kind: [1.0, 1.0, 1.0, 0.0],
            quat: head_wq,
            color: skin,
        });
        out.masks.push(BackgroundInstance {
            pos_sx: [head_wp[0], head_wp[1], head_wp[2], 1.0],
            scale_yz_kind: [1.0, 1.0, 2.0, 0.0],
            quat: head_wq,
            color: mask_tint,
        });

        for side in [-1.0_f32, 1.0_f32] {
            let shoulder = apply_quat([side * 0.27, CHEST_LOCAL[1], CHEST_LOCAL[2]], turn);
            let hand = if side < 0.0 { b.left } else { b.right };
            let d = [hand[0] - shoulder[0], hand[1] - shoulder[1], hand[2] - shoulder[2]];
            let len_sq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
            let slack = (0.75 * 0.75 - len_sq * 0.25).max(0.01).sqrt();
            let dir_raw = normalize([side * 0.75, -0.5, 0.2]);
            let bend_dir = apply_quat(dir_raw, turn);
            let elbow = [
                shoulder[0] + d[0] * 0.5 + bend_dir[0] * slack,
                shoulder[1] + d[1] * 0.5 + bend_dir[1] * slack,
                shoulder[2] + d[2] * 0.5 + bend_dir[2] * slack,
            ];
            for (a, c) in [(shoulder, elbow), (elbow, hand)] {
                let seg = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
                let seg_len = (seg[0] * seg[0] + seg[1] * seg[1] + seg[2] * seg[2])
                    .sqrt()
                    .max(1e-4);
                let seg_dir = [seg[0] / seg_len, seg[1] / seg_len, seg[2] / seg_len];
                let q_local = quat_from_unit_vectors([0.0, 1.0, 0.0], seg_dir);
                let wp = site_world_pos(site, a);
                let wq = site_world_quat(site, q_local);
                out.limbs.push(BackgroundInstance {
                    pos_sx: [wp[0], wp[1], wp[2], LIMB_R],
                    scale_yz_kind: [seg_len, LIMB_R, 1.0, 0.0],
                    quat: wq,
                    color: skin,
                });
            }
            for (pos, r) in [(elbow, 0.065_f32), (hand, 0.115_f32)] {
                let wp = site_world_pos(site, pos);
                out.hands.push(BackgroundInstance {
                    pos_sx: [wp[0], wp[1], wp[2], r],
                    scale_yz_kind: [r, r, 1.0, 0.0],
                    quat: [0.0, 0.0, 0.0, 1.0],
                    color: skin,
                });
            }
        }
    }
}

fn build_furniture_mesh(models: &ModelLibrary) -> Result<(StaticMeshCpu, u32)> {
    let woods = ["#7d4e2e", "#6b4329", "#86582f"];
    let mats = ["#7d3b46", "#35577d", "#3d6b4f", "#6d4a80", "#8a6330", "#2f6d73"];

    let mut all = StaticMeshCpu::default();
    let mut per_table = 0u32;
    for (i, &(sx, sz, syaw)) in BG_SITES.iter().enumerate() {
        let mut table_mesh = StaticMeshCpu::default();
        let wood_col = hex_linear(woods[i % woods.len()], [0.22, 0.08, 0.03, 1.0]);
        append_mesh(
            &mut table_mesh,
            &models.assemble(
                &[PlacedPart {
                    part: "crowd_table",
                    color_override: Some(("wood", wood_col)),
                    ..PlacedPart::simple("crowd_table")
                }],
                true,
            )?,
        );
        for seat in 0..2usize {
            let yaw = if seat == 0 { 0.0 } else { PI };
            let mz = if seat == 0 { LONG * 0.5 } else { -LONG * 0.5 };
            let mat_col = hex_linear(
                mats[(i * 2 + seat * 3 + (i >> 1)) % mats.len()],
                [0.12, 0.14, 0.22, 1.0],
            );
            append_box(
                &mut table_mesh,
                [0.0, 0.005, mz],
                [WIDE - 0.15, 0.01, (LONG - 0.25) * 0.5],
                mat_col,
            );

            let bz = if seat == 0 { BODY } else { -BODY };
            let skin_col = hex_linear(SKINS[(i * 3 + seat) % SKINS.len()], [0.85, 0.80, 0.72, 1.0]);
            append_mesh(
                &mut table_mesh,
                &models.assemble(
                    &[
                        PlacedPart {
                            part: "crowd_chair",
                            pos: [0.0, FLOOR, bz],
                            rot_y: yaw,
                            ..PlacedPart::simple("crowd_chair")
                        },
                        PlacedPart {
                            part: "crowd_body",
                            pos: [0.0, HIPS_Y, bz],
                            rot_y: yaw,
                            color_override: Some(("skin", skin_col)),
                            ..PlacedPart::simple("crowd_body")
                        },
                    ],
                    true,
                )?,
            );
        }
        if i == 0 {
            per_table = table_mesh.indices.len() as u32;
        }
        let (cy, sy) = (syaw.cos(), syaw.sin());
        let base = all.vertices.len() as u32;
        for v in table_mesh.vertices {
            all.vertices.push(StaticVertex {
                pos: [
                    v.pos[0] * cy + v.pos[2] * sy + sx,
                    v.pos[1],
                    -v.pos[0] * sy + v.pos[2] * cy + sz,
                ],
                normal: [
                    v.normal[0] * cy + v.normal[2] * sy,
                    v.normal[1],
                    -v.normal[0] * sy + v.normal[2] * cy,
                ],
                uv: v.uv,
                color: v.color,
            });
        }
        for idx in table_mesh.indices {
            all.indices.push(base + idx);
        }
    }
    all.recompute_y_bounds();
    Ok((all, per_table))
}

fn append_mesh(dst: &mut StaticMeshCpu, src: &StaticMeshCpu) {
    let base = dst.vertices.len() as u32;
    dst.vertices.extend_from_slice(&src.vertices);
    for &idx in &src.indices {
        dst.indices.push(base + idx);
    }
}

fn append_box(dst: &mut StaticMeshCpu, center: [f32; 3], half: [f32; 3], color: [f32; 4]) {
    let base = dst.vertices.len() as u32;
    let [hx, hy, hz] = half;
    let [cx, cy, cz] = center;
    dst.vertices.extend_from_slice(&[
        StaticVertex { pos: [cx - hx, cy + hy, cz - hz], normal: [0.0, 1.0, 0.0], uv: [0.0, 0.0], color },
        StaticVertex { pos: [cx - hx, cy + hy, cz + hz], normal: [0.0, 1.0, 0.0], uv: [0.0, 1.0], color },
        StaticVertex { pos: [cx + hx, cy + hy, cz + hz], normal: [0.0, 1.0, 0.0], uv: [1.0, 1.0], color },
        StaticVertex { pos: [cx + hx, cy + hy, cz - hz], normal: [0.0, 1.0, 0.0], uv: [1.0, 0.0], color },
    ]);
    dst.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
}

fn bg_card_quad(front: bool) -> StaticMeshCpu {
    let (hw, hh) = (CARD_W * 0.5, CARD_H * 0.5);
    if front {
        StaticMeshCpu {
            vertices: vec![
                StaticVertex { pos: [-hw, 0.0, -hh], normal: [0.0, 1.0, 0.0], uv: [0.0, 0.0], color: [1.0; 4] },
                StaticVertex { pos: [-hw, 0.0, hh], normal: [0.0, 1.0, 0.0], uv: [0.0, 1.0], color: [1.0; 4] },
                StaticVertex { pos: [hw, 0.0, hh], normal: [0.0, 1.0, 0.0], uv: [1.0, 1.0], color: [1.0; 4] },
                StaticVertex { pos: [hw, 0.0, -hh], normal: [0.0, 1.0, 0.0], uv: [1.0, 0.0], color: [1.0; 4] },
            ],
            indices: vec![0, 1, 2, 0, 2, 3],
            min_y: 0.0,
            max_y: 0.0,
        }
    } else {
        // Rotated 180 deg around Z (back faces -Y).
        StaticMeshCpu {
            vertices: vec![
                StaticVertex { pos: [hw, 0.0, -hh], normal: [0.0, -1.0, 0.0], uv: [0.0, 0.0], color: [1.0; 4] },
                StaticVertex { pos: [hw, 0.0, hh], normal: [0.0, -1.0, 0.0], uv: [0.0, 1.0], color: [1.0; 4] },
                StaticVertex { pos: [-hw, 0.0, hh], normal: [0.0, -1.0, 0.0], uv: [1.0, 1.0], color: [1.0; 4] },
                StaticVertex { pos: [-hw, 0.0, -hh], normal: [0.0, -1.0, 0.0], uv: [1.0, 0.0], color: [1.0; 4] },
            ],
            indices: vec![0, 1, 2, 0, 2, 3],
            min_y: 0.0,
            max_y: 0.0,
        }
    }
}

fn bg_stack_box() -> StaticMeshCpu {
    let (hx, hy, hz) = (CARD_W * 0.5, 0.5, CARD_H * 0.5);
    let faces: &[([f32; 3], [[f32; 3]; 4])] = &[
        ([0.0, 1.0, 0.0], [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]]),
        ([0.0, -1.0, 0.0], [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]]),
        ([0.0, 0.0, 1.0], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]),
        ([0.0, 0.0, -1.0], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]),
        ([1.0, 0.0, 0.0], [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]),
        ([-1.0, 0.0, 0.0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]),
    ];
    let uvs = [[0.0, 0.0], [0.0, 1.0], [1.0, 1.0], [1.0, 0.0]];
    let mut vertices = Vec::with_capacity(24);
    let mut indices = Vec::with_capacity(36);
    for (fi, &(normal, corners)) in faces.iter().enumerate() {
        let base = (fi * 4) as u32;
        for (ci, &pos) in corners.iter().enumerate() {
            vertices.push(StaticVertex { pos, normal, uv: uvs[ci], color: [1.0; 4] });
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    StaticMeshCpu { vertices, indices, min_y: -hy, max_y: hy }
}

/// Exact port of `maskShape()` from `client/src/background.ts`.
fn mask_shape_mesh() -> StaticMeshCpu {
    let mut vertices = Vec::with_capacity(28);
    let mut indices = Vec::with_capacity(72);
    let segs_x = 6usize;
    let size = 0.92_f32;
    let half = size * 0.5;
    for back in [false, true] {
        let base = vertices.len() as u32;
        for iy in 0..=1usize {
            // y = +half (top) at iy=0 -> v=0; y = -half (bottom) at iy=1 -> v=1.
            let y = half - iy as f32 * size;
            for ix in 0..=segs_x {
                let fx = ix as f32 / segs_x as f32;
                let x = -half + fx * size;
                let z = -0.42 * x * x + 0.37 - if back { 0.004 } else { 0.0 };
                let n = normalize([0.84 * x, 0.0, 1.0]);
                let normal = if back { [-n[0], -n[1], -n[2]] } else { n };
                let uv = if back { [0.5, 0.93] } else { [fx, iy as f32] };
                vertices.push(StaticVertex { pos: [x, y, z], normal, uv, color: [1.0; 4] });
            }
        }
        let stride = (segs_x + 1) as u32;
        for ix in 0..segs_x as u32 {
            let tl = base + ix;
            let tr = tl + 1;
            let bl = tl + stride;
            let br = bl + 1;
            if back {
                indices.extend_from_slice(&[tl, tr, bl, tr, br, bl]);
            } else {
                indices.extend_from_slice(&[tl, bl, tr, tr, bl, br]);
            }
        }
    }
    let mut mesh = StaticMeshCpu { vertices, indices, min_y: 0.0, max_y: 0.0 };
    mesh.recompute_y_bounds();
    mesh
}

fn fill_rect(buf: &mut [u8], w: u32, h: u32, x0: u32, y0: u32, rw: u32, rh: u32, col: [u8; 4]) {
    for y in y0..(y0 + rh).min(h) {
        for x in x0..(x0 + rw).min(w) {
            let i = ((y * w + x) * 4) as usize;
            buf[i..i + 4].copy_from_slice(&col);
        }
    }
}

fn paint_face_rgba() -> Vec<u8> {
    let (w, h) = (128u32, 128u32);
    let mut buf = vec![0u8; (w * h * 4) as usize];
    let bg = [0xfb, 0xf8, 0xf0, 0xff];
    let ink = [0x3b, 0x43, 0x58, 0xff];
    for px in buf.chunks_exact_mut(4) {
        px.copy_from_slice(&bg);
    }
    // Two oval eyes at (42, 52) and (86, 52), radii (7, 11).
    for y in 0..h {
        for x in 0..w {
            let fx = x as f32 + 0.5;
            let fy = y as f32 + 0.5;
            let mut hit = false;
            for ex in [42.0_f32, 86.0_f32] {
                let dx = (fx - ex) / 7.0;
                let dy = (fy - 52.0) / 11.0;
                if dx * dx + dy * dy <= 1.0 {
                    hit = true;
                }
            }
            // Smile arc centered at (64, 70), radius 24, angle [0.5, PI - 0.5], lineWidth 7.
            let sx = fx - 64.0;
            let sy = fy - 70.0;
            let r = (sx * sx + sy * sy).sqrt();
            let ang = sy.atan2(sx);
            if ang >= 0.5 && ang <= PI - 0.5 && (r - 24.0).abs() <= 3.5 {
                hit = true;
            }
            // Round caps at endpoints of the arc.
            for cap_a in [0.5_f32, PI - 0.5] {
                let cx = 64.0 + cap_a.cos() * 24.0;
                let cy = 70.0 + cap_a.sin() * 24.0;
                if (fx - cx).hypot(fy - cy) <= 3.5 {
                    hit = true;
                }
            }
            if hit {
                let i = ((y * w + x) * 4) as usize;
                buf[i..i + 4].copy_from_slice(&ink);
            }
        }
    }
    buf
}

fn paint_card_front_rgba() -> Vec<u8> {
    let (w, h) = (63u32, 88u32);
    let mut buf = vec![0xffu8; (w * h * 4) as usize];
    fill_rect(&mut buf, w, h, 3, 3, 57, 82, [0xc9, 0xc9, 0xc9, 0xff]);
    fill_rect(&mut buf, w, h, 7, 13, 49, 32, [0xff, 0xff, 0xff, 0xff]);
    fill_rect(&mut buf, w, h, 7, 6, 32, 4, [0x66, 0x66, 0x66, 0xff]);
    fill_rect(&mut buf, w, h, 8, 52, 46, 3, [0x66, 0x66, 0x66, 0xff]);
    fill_rect(&mut buf, w, h, 8, 60, 46, 3, [0x66, 0x66, 0x66, 0xff]);
    fill_rect(&mut buf, w, h, 8, 68, 30, 3, [0x66, 0x66, 0x66, 0xff]);
    buf
}

fn paint_card_back_rgba() -> Vec<u8> {
    let (w, h) = (63u32, 88u32);
    let mut buf = vec![0u8; (w * h * 4) as usize];
    let border = [0xe8, 0xe4, 0xda, 0xff];
    for px in buf.chunks_exact_mut(4) {
        px.copy_from_slice(&border);
    }
    fill_rect(&mut buf, w, h, 4, 4, 55, 80, [0x34, 0x50, 0x8c, 0xff]);
    let oval = [0x5d, 0x7c, 0xc0, 0xff];
    for y in 0..h {
        for x in 0..w {
            let dx = (x as f32 + 0.5 - 31.5) / 17.0;
            let dy = (y as f32 + 0.5 - 44.0) / 24.0;
            if dx * dx + dy * dy <= 1.0 {
                let i = ((y * w + x) * 4) as usize;
                buf[i..i + 4].copy_from_slice(&oval);
            }
        }
    }
    buf
}

fn upload_rgba_tex(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
    sampler: &wgpu::Sampler,
    label: &str,
    width: u32,
    height: u32,
    rgba: &[u8],
) -> (wgpu::Texture, wgpu::BindGroup) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(
        wgpu::TexelCopyTextureInfo { texture: &tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
        rgba,
        wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height) },
        wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
    );
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(sampler) },
        ],
    });
    (tex, bg)
}

fn srgb_to_linear(c: f32) -> f32 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

fn hex_linear(hex: &str, fallback: [f32; 4]) -> [f32; 4] {
    let c = parse_hex_color(hex).unwrap_or(fallback);
    [srgb_to_linear(c[0]), srgb_to_linear(c[1]), srgb_to_linear(c[2]), 1.0]
}

fn seat_turn_quat(seat: usize) -> [f32; 4] {
    if seat == 0 { [0.0, 0.0, 0.0, 1.0] } else { [0.0, 1.0, 0.0, 0.0] }
}

fn apply_quat(v: [f32; 3], q: [f32; 4]) -> [f32; 3] {
    let (vx, vy, vz) = (v[0], v[1], v[2]);
    let (qx, qy, qz, qw) = (q[0], q[1], q[2], q[3]);
    let ix = qw * vx + qy * vz - qz * vy;
    let iy = qw * vy + qz * vx - qx * vz;
    let iz = qw * vz + qx * vy - qy * vx;
    let iw = -qx * vx - qy * vy - qz * vz;
    [
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
    ]
}

fn quat_from_axis_angle(axis: [f32; 3], angle: f32) -> [f32; 4] {
    let n = normalize(axis);
    let half = angle * 0.5;
    let s = half.sin();
    [n[0] * s, n[1] * s, n[2] * s, half.cos()]
}

fn quat_mul(a: [f32; 4], b: [f32; 4]) -> [f32; 4] {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if len > 1e-6 { [v[0] / len, v[1] / len, v[2] / len] } else { [0.0, 1.0, 0.0] }
}

pub fn site_world_pos(site: usize, local: [f32; 3]) -> [f32; 3] {
    let (sx, sz, syaw) = BG_SITES[site.min(SITE_COUNT - 1)];
    let (cy, sy) = (syaw.cos(), syaw.sin());
    [local[0] * cy + local[2] * sy + sx, local[1], -local[0] * sy + local[2] * cy + sz]
}

pub fn site_world_quat(site: usize, local_q: [f32; 4]) -> [f32; 4] {
    let (_, _, syaw) = BG_SITES[site.min(SITE_COUNT - 1)];
    let half = syaw * 0.5;
    let sy = [0.0, half.sin(), 0.0, half.cos()];
    quat_mul(sy, local_q)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_ten_background_tables_and_body_instances() {
        let lib = ModelLibrary::load_embedded().unwrap();
        let (mesh, per) = build_furniture_mesh(&lib).unwrap();
        assert!(per > 0);
        assert_eq!(mesh.indices.len() as u32, per * SITE_COUNT as u32);

        let mut dyn_site = SiteDynamic::default();
        populate_bodies(0, &resting_bodies(), &mut dyn_site);
        assert_eq!(dyn_site.heads.len(), 2);
        assert_eq!(dyn_site.masks.len(), 2);
        assert_eq!(dyn_site.limbs.len(), 8);
        assert_eq!(dyn_site.hands.len(), 8);
        assert!(dyn_site.limbs.iter().all(|l| l.pos_sx.iter().all(|v| v.is_finite())));
        assert!(dyn_site.limbs.iter().all(|l| l.quat.iter().all(|v| v.is_finite())));
        assert!(dyn_site.heads.iter().all(|h| h.scale_yz_kind[2] == 1.0));
        assert!(dyn_site.masks.iter().all(|m| m.scale_yz_kind[2] == 2.0));

        let mask = mask_shape_mesh();
        assert_eq!(mask.vertices.len(), 28);
        assert_eq!(mask.indices.len(), 72);
    }
}
