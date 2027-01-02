use std::f32::consts::TAU;

use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::models::{FLOOR, ModelLibrary, PlacedPart, StaticMeshCpu, StaticVertex};

pub const BONE: f32 = 0.72;
pub const HIPS: [f32; 3] = [0.0, -0.95, 3.3];
#[allow(dead_code)]
pub const CHEST: [f32; 3] = [0.0, 0.98, 3.25];

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct FigureUniform {
    pub seat_pos_yaw: [f32; 4], // x, y, z, yaw
    pub part_pos_scale: [f32; 4], // x, y, z, scale_y
    pub part_quat: [f32; 4],
    pub color_tint: [f32; 4],
    pub flags: [u32; 4], // x: kind (0 porcelain, 1 wood, 2 cushion, 3 bone, 4 joint, 5 mask, 6 billb), y: f32::to_bits(green), z: f32::to_bits(scale_x)
}

pub struct GpuStaticMesh {
    pub vertex_buffer: wgpu::Buffer,
    pub index_buffer: wgpu::Buffer,
    pub index_count: u32,
    pub min_y: f32,
    pub max_y: f32,
}

impl GpuStaticMesh {
    pub fn upload(device: &wgpu::Device, label: &str, cpu: &StaticMeshCpu) -> Self {
        let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(&format!("{label} vertices")),
            contents: bytemuck::cast_slice(&cpu.vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(&format!("{label} indices")),
            contents: bytemuck::cast_slice(&cpu.indices),
            usage: wgpu::BufferUsages::INDEX,
        });
        Self {
            vertex_buffer,
            index_buffer,
            index_count: cpu.indices.len() as u32,
            min_y: cpu.min_y,
            max_y: cpu.max_y,
        }
    }
}

pub struct FigureAssets {
    pub chair_frame: GpuStaticMesh,
    pub chair_cushion: GpuStaticMesh,
    pub body: GpuStaticMesh,
    pub chest: GpuStaticMesh,
    pub upper_arm: GpuStaticMesh,
    pub elbow: GpuStaticMesh,
    pub forearm: GpuStaticMesh,
    pub holding: GpuStaticMesh,
    pub resting: GpuStaticMesh,
    pub head: GpuStaticMesh,
    pub mask: GpuStaticMesh,
    pub billboard_quad: GpuStaticMesh,
}

impl FigureAssets {
    pub fn new(device: &wgpu::Device, models: &ModelLibrary) -> Result<Self> {
        let chair_at = [0.0, FLOOR, HIPS[2]];
        let chair_frame = GpuStaticMesh::upload(
            device,
            "chair frame",
            &models.assemble(
                &[PlacedPart {
                    part: "chair",
                    pos: chair_at,
                    only: Some("chair"),
                    ..PlacedPart::simple("chair")
                }],
                false,
            )?,
        );
        let chair_cushion = GpuStaticMesh::upload(
            device,
            "chair cushion",
            &models.assemble(
                &[PlacedPart {
                    part: "chair",
                    pos: chair_at,
                    only: Some("cushion"),
                    ..PlacedPart::simple("chair")
                }],
                true,
            )?,
        );
        let body = GpuStaticMesh::upload(
            device,
            "figure body",
            &models.assemble(
                &[
                    PlacedPart {
                        part: "chair",
                        pos: chair_at,
                        only: Some("metal"),
                        ..PlacedPart::simple("chair")
                    },
                    PlacedPart {
                        part: "legs",
                        pos: HIPS,
                        ..PlacedPart::simple("legs")
                    },
                    PlacedPart {
                        part: "pelvis",
                        pos: HIPS,
                        ..PlacedPart::simple("pelvis")
                    },
                    PlacedPart {
                        part: "spine",
                        pos: HIPS,
                        ..PlacedPart::simple("spine")
                    },
                ],
                true,
            )?,
        );
        let chest = GpuStaticMesh::upload(
            device,
            "figure chest",
            &models.assemble(&[PlacedPart::simple("chest"), PlacedPart::simple("collar")], true)?,
        );
        let upper_arm = GpuStaticMesh::upload(device, "upper arm", &models.assemble(&[PlacedPart::simple("upper_arm")], true)?);
        let elbow = GpuStaticMesh::upload(device, "elbow", &models.assemble(&[PlacedPart::simple("elbow")], true)?);
        let forearm = GpuStaticMesh::upload(device, "forearm", &models.assemble(&[PlacedPart::simple("forearm")], true)?);
        let holding = GpuStaticMesh::upload(device, "hand hold", &models.assemble(&[PlacedPart::simple("hold")], true)?);
        let resting = GpuStaticMesh::upload(device, "hand rest", &models.assemble(&[PlacedPart::simple("rest")], true)?);
        let head = GpuStaticMesh::upload(
            device,
            "figure head",
            &models.assemble(
                &[
                    PlacedPart::simple("head"),
                    PlacedPart::simple("mask_back"),
                    PlacedPart::simple("string"),
                ],
                true,
            )?,
        );
        let mask = GpuStaticMesh::upload(device, "figure mask", &models.mask_sheet()?);
        let billboard_quad = GpuStaticMesh::upload(device, "nameplate quad", &unit_billboard_quad());
        Ok(Self {
            chair_frame,
            chair_cushion,
            body,
            chest,
            upper_arm,
            elbow,
            forearm,
            holding,
            resting,
            head,
            mask,
            billboard_quad,
        })
    }
}

fn unit_billboard_quad() -> StaticMeshCpu {
    let vertices = vec![
        StaticVertex { pos: [-0.5, -0.5, 0.0], normal: [0.0, 0.0, 1.0], uv: [0.0, 1.0], color: [1.0; 4] },
        StaticVertex { pos: [0.5, -0.5, 0.0], normal: [0.0, 0.0, 1.0], uv: [1.0, 1.0], color: [1.0; 4] },
        StaticVertex { pos: [0.5, 0.5, 0.0], normal: [0.0, 0.0, 1.0], uv: [1.0, 0.0], color: [1.0; 4] },
        StaticVertex { pos: [-0.5, 0.5, 0.0], normal: [0.0, 0.0, 1.0], uv: [0.0, 0.0], color: [1.0; 4] },
    ];
    let indices = vec![0, 1, 2, 0, 2, 3];
    StaticMeshCpu { vertices, indices, min_y: -0.5, max_y: 0.5 }
}

/// Computes `(pos, quat, scale_y)` placing a `+Y` bone between joints `a` and `b`.
pub fn between_transform(a: [f32; 3], b: [f32; 3], min_y: f32, max_y: f32) -> ([f32; 3], [f32; 4], f32) {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let dz = b[2] - a[2];
    let len = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-4);
    let dir = [dx / len, dy / len, dz / len];
    let span = (max_y - min_y).max(1e-4);
    let k = ((len - min_y - BONE + max_y) / span).max(0.1);
    let q = quat_from_unit_vectors([0.0, 1.0, 0.0], dir);
    let shift = min_y * (1.0 - k);
    ([a[0] + dir[0] * shift, a[1] + dir[1] * shift, a[2] + dir[2] * shift], q, k)
}

pub fn quat_from_unit_vectors(from: [f32; 3], to: [f32; 3]) -> [f32; 4] {
    let r = from[0] * to[0] + from[1] * to[1] + from[2] * to[2] + 1.0;
    if r < 1e-6 {
        if from[0].abs() > from[2].abs() {
            let n = (-from[1]).hypot(from[0]).max(1e-6);
            return [-from[1] / n, from[0] / n, 0.0, 0.0];
        }
        let n = (-from[2]).hypot(from[1]).max(1e-6);
        return [0.0, -from[2] / n, from[1] / n, 0.0];
    }
    let cx = from[1] * to[2] - from[2] * to[1];
    let cy = from[2] * to[0] - from[0] * to[2];
    let cz = from[0] * to[1] - from[1] * to[0];
    let len = (cx * cx + cy * cy + cz * cz + r * r).sqrt().max(1e-6);
    [cx / len, cy / len, cz / len, r / len]
}

/// Generates a tubular mesh along a cubic Bezier curve for a player's flexible neck.
pub fn bezier_tube(pts: [[f32; 3]; 4], segs: usize, radial: usize, radius: f32) -> StaticMeshCpu {
    let segs = segs.max(2);
    let radial = radial.max(4);
    let eval = |t: f32| -> [f32; 3] {
        let u = 1.0 - t;
        let b0 = u * u * u;
        let b1 = 3.0 * u * u * t;
        let b2 = 3.0 * u * t * t;
        let b3 = t * t * t;
        [
            pts[0][0] * b0 + pts[1][0] * b1 + pts[2][0] * b2 + pts[3][0] * b3,
            pts[0][1] * b0 + pts[1][1] * b1 + pts[2][1] * b2 + pts[3][1] * b3,
            pts[0][2] * b0 + pts[1][2] * b1 + pts[2][2] * b2 + pts[3][2] * b3,
        ]
    };
    let mut vertices = Vec::with_capacity((segs + 1) * (radial + 1));
    let mut indices = Vec::with_capacity(segs * radial * 6);
    let skin_lin = [0.90, 0.88, 0.83, 1.0];
    for i in 0..=segs {
        let t = i as f32 / segs as f32;
        let p = eval(t);
        let p_prev = eval((t - 0.01).max(0.0));
        let p_next = eval((t + 0.01).min(1.0));
        let tx = p_next[0] - p_prev[0];
        let ty = p_next[1] - p_prev[1];
        let tz = p_next[2] - p_prev[2];
        let tl = (tx * tx + ty * ty + tz * tz).sqrt().max(1e-6);
        let tang = [tx / tl, ty / tl, tz / tl];
        let up = if tang[0].abs() < 0.9 { [1.0, 0.0, 0.0] } else { [0.0, 0.0, 1.0] };
        let nx = tang[1] * up[2] - tang[2] * up[1];
        let ny = tang[2] * up[0] - tang[0] * up[2];
        let nz = tang[0] * up[1] - tang[1] * up[0];
        let nl = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
        let n1 = [nx / nl, ny / nl, nz / nl];
        let n2 = [
            tang[1] * n1[2] - tang[2] * n1[1],
            tang[2] * n1[0] - tang[0] * n1[2],
            tang[0] * n1[1] - tang[1] * n1[0],
        ];
        for j in 0..=radial {
            let a = j as f32 / radial as f32 * TAU;
            let (ca, sa) = (a.cos(), a.sin());
            let norm = [
                n1[0] * ca + n2[0] * sa,
                n1[1] * ca + n2[1] * sa,
                n1[2] * ca + n2[2] * sa,
            ];
            vertices.push(StaticVertex {
                pos: [p[0] + norm[0] * radius, p[1] + norm[1] * radius, p[2] + norm[2] * radius],
                normal: norm,
                uv: [t, j as f32 / radial as f32],
                color: skin_lin,
            });
        }
    }
    for i in 0..segs {
        for j in 0..radial {
            let a = (i * (radial + 1) + j) as u32;
            let b = a + (radial + 1) as u32;
            indices.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
        }
    }
    StaticMeshCpu { vertices, indices, min_y: 0.0, max_y: 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bezier_tube_and_between_transform_are_valid() {
        let tube = bezier_tube(
            [[0.0, 0.9, 3.2], [0.0, 1.3, 3.2], [0.0, 1.5, 3.0], [0.0, 1.6, 3.0]],
            16,
            8,
            0.062,
        );
        assert!(!tube.vertices.is_empty());
        assert_eq!(tube.indices.len() % 3, 0);
        assert!(tube.vertices.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));

        let (p, q, sy) = between_transform([0.0, 0.0, 0.0], [0.0, 1.2, 0.0], 0.0, BONE);
        assert!(p.iter().all(|c| c.is_finite()));
        assert!(q.iter().all(|c| c.is_finite()));
        assert!(sy > 1.0);
    }
}
