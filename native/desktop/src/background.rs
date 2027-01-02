use std::f32::consts::PI;

use anyhow::Result;
use bytemuck::{Pod, Zeroable};

use crate::figures::GpuStaticMesh;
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

const LONG: f32 = 2.75;
const WIDE: f32 = 2.6;
const BODY: f32 = 3.75;
const HIPS_Y: f32 = -0.95;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct BackgroundInstance {
    pub pos_scale: [f32; 4],
    pub quat: [f32; 4],
    pub color: [f32; 4],
}

pub struct BackgroundAssets {
    pub furniture: GpuStaticMesh,
    pub indices_per_table: u32,
    pub card_mesh: GpuStaticMesh,
    pub enabled: bool,
    pub table_count: usize,
    pub site_cards: Vec<Vec<BackgroundInstance>>,
}

impl BackgroundAssets {
    pub fn new(device: &wgpu::Device, models: &ModelLibrary) -> Result<Self> {
        let (mesh, idx_per) = build_furniture_mesh(models)?;
        let card_mesh = GpuStaticMesh::upload(device, "bg card quad", &bg_card_mesh());
        Ok(Self {
            furniture: GpuStaticMesh::upload(device, "bg furniture", &mesh),
            indices_per_table: idx_per,
            card_mesh,
            enabled: false,
            table_count: 0,
            site_cards: vec![Vec::new(); SITE_COUNT],
        })
    }

    pub fn active_furniture_indices(&self) -> u32 {
        if !self.enabled {
            0
        } else {
            self.table_count.min(SITE_COUNT) as u32 * self.indices_per_table
        }
    }

    pub fn collect_instances(&self) -> Vec<BackgroundInstance> {
        if !self.enabled {
            return Vec::new();
        }
        let mut out = Vec::new();
        for site_list in self.site_cards.iter().take(self.table_count.min(SITE_COUNT)) {
            out.extend_from_slice(site_list);
        }
        out
    }
}

fn build_furniture_mesh(models: &ModelLibrary) -> Result<(StaticMeshCpu, u32)> {
    let woods = ["#7d4e2e", "#6b4329", "#86582f"];
    let mats = ["#7d3b46", "#35577d", "#3d6b4f", "#6d4a80", "#8a6330", "#2f6d73"];
    let skins = ["#f3f1ec", "#ece2d6", "#e6e9ec", "#f1eadb"];

    let mut all = StaticMeshCpu::default();
    let mut per_table = 0u32;
    for (i, &(sx, sz, syaw)) in BG_SITES.iter().enumerate() {
        let mut table_mesh = StaticMeshCpu::default();
        let wood_col = parse_hex_color(woods[i % woods.len()]).unwrap_or([0.48, 0.30, 0.18, 1.0]);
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
            let mat_col = parse_hex_color(mats[(i * 2 + seat * 3 + (i >> 1)) % mats.len()])
                .unwrap_or([0.3, 0.35, 0.45, 1.0]);
            append_box(&mut table_mesh, [0.0, 0.005, mz], [WIDE - 0.15, 0.01, (LONG - 0.25) * 0.5], mat_col);

            let bz = if seat == 0 { BODY } else { -BODY };
            let skin_col = parse_hex_color(skins[(i * 3 + seat) % skins.len()]).unwrap_or([0.9, 0.85, 0.8, 1.0]);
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
                pos: [v.pos[0] * cy + v.pos[2] * sy + sx, v.pos[1], -v.pos[0] * sy + v.pos[2] * cy + sz],
                normal: [v.normal[0] * cy + v.normal[2] * sy, v.normal[1], -v.normal[0] * sy + v.normal[2] * cy],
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

fn bg_card_mesh() -> StaticMeshCpu {
    let (hw, hh) = (0.315, 0.44);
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
    [
        sy[3] * local_q[0] + sy[0] * local_q[3] + sy[1] * local_q[2] - sy[2] * local_q[1],
        sy[3] * local_q[1] - sy[0] * local_q[2] + sy[1] * local_q[3] + sy[2] * local_q[0],
        sy[3] * local_q[2] + sy[0] * local_q[1] - sy[1] * local_q[0] + sy[2] * local_q[3],
        sy[3] * local_q[3] - sy[0] * local_q[0] - sy[1] * local_q[1] - sy[2] * local_q[2],
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_ten_background_tables_with_uniform_index_count() {
        let lib = ModelLibrary::load_embedded().unwrap();
        let (mesh, per) = build_furniture_mesh(&lib).unwrap();
        assert!(per > 0);
        assert_eq!(mesh.indices.len() as u32, per * SITE_COUNT as u32);
    }
}
