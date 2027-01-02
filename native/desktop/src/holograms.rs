use std::f32::consts::PI;

use crate::models::{StaticMeshCpu, StaticVertex};
use crate::scene::{CARD_H, CARD_W};

const PAPER_WIDE: f32 = CARD_W * 0.6;
const PAPER_HIGH: f32 = CARD_H * 0.21;
const PAPER_LEAN: f32 = 0.6;
const THICK: f32 = 0.005;
const SCRAP: f32 = 0.23;
/// Solid cream top-left margin in wgpu top-down texture coordinates (`v = 0` at top).
const BLANK_UV: [f32; 2] = [0.01, 0.02];

struct Rng(u32);
impl Rng {
    fn from_seed(seed: &str) -> Self {
        let mut n = 2166136261u32;
        for b in seed.bytes() {
            n = (n ^ b as u32).wrapping_mul(16777619);
        }
        Self(n)
    }
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(1 | t);
        t = (t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t))) ^ t;
        ((t ^ (t >> 14)) as f32) / 4_294_967_296.0
    }
}

fn edge_profile(rng: &mut Rng, n: usize) -> Vec<f32> {
    let kind = rng.next();
    let from = rng.next();
    let to = rng.next();
    let bend = 2.0 + rng.next() * 3.0;
    let at = rng.next() * 6.0;
    if kind < 0.3 {
        (0..=n).map(|i| from + (to - from) * i as f32 / n as f32).collect()
    } else if kind < 0.6 {
        (0..=n)
            .map(|i| {
                let x = from + (to - from) * i as f32 / n as f32;
                x * 0.5 + 0.25 + 0.25 * (at + i as f32 / n as f32 * bend * PI).sin()
            })
            .collect()
    } else {
        let mut rough = 0.0_f32;
        (0..=n)
            .map(|i| {
                let x = from + (to - from) * i as f32 / n as f32;
                rough = rough * 0.55 + (rng.next() - 0.5) * 0.75;
                (x * 0.5 + 0.25 + rough).clamp(0.0, 1.0)
            })
            .collect()
    }
}

/// Port of `paper.ts::folded`: unique crumpled tent card per `id` seed.
pub fn folded_paper_mesh(id: &str) -> StaticMeshCpu {
    let (nx, ny) = (18usize, 16usize);
    let mut rng = Rng::from_seed(id);
    let left = edge_profile(&mut rng, ny);
    let right = edge_profile(&mut rng, ny);
    let feet = [edge_profile(&mut rng, nx), edge_profile(&mut rng, nx)];
    let snips = [
        if rng.next() < 0.4 { 0.1 + rng.next() * 0.12 } else { 0.0 },
        if rng.next() < 0.4 { 0.1 + rng.next() * 0.12 } else { 0.0 },
        if rng.next() < 0.4 { 0.1 + rng.next() * 0.12 } else { 0.0 },
        if rng.next() < 0.4 { 0.1 + rng.next() * 0.12 } else { 0.0 },
    ];
    let curls = [0.03 + rng.next() * 0.14, 0.03 + rng.next() * 0.14];
    let half = ny / 2;
    let mut front_mid = Vec::with_capacity((nx + 1) * (half + 1));
    let mut front_norm = Vec::with_capacity((nx + 1) * (half + 1));
    let mut front_uv = Vec::with_capacity((nx + 1) * (half + 1));
    let mut front_shade = Vec::with_capacity((nx + 1) * (half + 1));

    let mut back_mid = Vec::with_capacity((nx + 1) * (ny - half + 1));
    let mut back_norm = Vec::with_capacity((nx + 1) * (ny - half + 1));
    let mut back_uv = Vec::with_capacity((nx + 1) * (ny - half + 1));
    let mut back_shade = Vec::with_capacity((nx + 1) * (ny - half + 1));

    let eval_row = |j: usize, i: usize, back: bool| {
        let fi = i as f32 / nx as f32;
        let a = (fi * 2.0 - 1.0) * 1.02 + left[j] * 0.09 * (1.0 - fi) - right[j] * 0.09 * fi;
        let side = usize::from(a >= 0.0);
        let snip = snips[(if back { 2 } else { 0 }) + side];
        let gone = feet[usize::from(back)][i] * 0.07 + (a.abs() - 1.0 + snip).max(0.0) * 1.6;
        let v = gone
            + (1.0 - gone)
                * if back {
                    2.0 - j as f32 / ny as f32 * 2.0
                } else {
                    j as f32 / ny as f32 * 2.0
                };
        let lean = PAPER_LEAN + (1.0 - (1.0 - v) / 0.1).max(0.0) * (PI * 0.5 - PAPER_LEAN);
        let n = [0.0, lean.sin(), if back { -lean.cos() } else { lean.cos() }];
        let out = if back {
            0.0
        } else {
            (1.0 - v).powi(2) * a.abs().powi(3) * curls[side]
        };
        let px = a * 0.5 * PAPER_WIDE + n[0] * out * PAPER_HIGH;
        let py = v * PAPER_LEAN.cos() * PAPER_HIGH + n[1] * out * PAPER_HIGH;
        let pz =
            -(if back { 2.0 - v } else { v }) * PAPER_LEAN.sin() * PAPER_HIGH + n[2] * out * PAPER_HIGH;
        let uv = if back {
            BLANK_UV
        } else {
            [(a + 1.0) * 0.5, 1.0 - v]
        };
        ([px, py, pz], n, uv)
    };

    // Duplicate the fold crest row (`j == half`) so front UVs never interpolate onto the back slope.
    for j in 0..=half {
        for i in 0..=nx {
            let (p, n, uv) = eval_row(j, i, false);
            front_mid.push(p);
            front_norm.push(n);
            front_uv.push(uv);
            front_shade.push(1.0);
        }
    }
    for j in half..=ny {
        for i in 0..=nx {
            let (p, n, uv) = eval_row(j, i, true);
            back_mid.push(p);
            back_norm.push(n);
            back_uv.push(uv);
            back_shade.push(1.0);
        }
    }

    let front = build_shell_raw(nx, half, &front_mid, &front_norm, &front_uv, &front_shade);
    let back = build_shell_raw(nx, ny - half, &back_mid, &back_norm, &back_uv, &back_shade);
    merge_and_lift(vec![front, back])
}

/// Port of `paper.ts::flat`: slightly curled flat scrap mesh.
pub fn flat_scrap_mesh(kind: u32) -> StaticMeshCpu {
    let n = 8usize;
    let mut rng = Rng::from_seed(&format!("scrap {kind}"));
    let left = edge_profile(&mut rng, n);
    let right = edge_profile(&mut rng, n);
    let top = edge_profile(&mut rng, n);
    let foot = edge_profile(&mut rng, n);
    let curls = [
        rng.next().powi(2) * 0.12,
        rng.next().powi(2) * 0.12,
        rng.next().powi(2) * 0.12,
        rng.next().powi(2) * 0.12,
    ];
    let mut middle = Vec::with_capacity((n + 1) * (n + 1));
    let mut normals = Vec::with_capacity((n + 1) * (n + 1));
    let mut uvs = Vec::with_capacity((n + 1) * (n + 1));
    let mut shades = Vec::with_capacity((n + 1) * (n + 1));
    for j in 0..=n {
        for i in 0..=n {
            let s = i as f32 / n as f32;
            let t = j as f32 / n as f32;
            let x = s * 2.0 - 1.0 + left[j] * 0.2 * (1.0 - s) - right[j] * 0.2 * s;
            let y = t * 2.0 - 1.0 + foot[i] * 0.2 * (1.0 - t) - top[i] * 0.2 * t;
            let c_idx = usize::from(x >= 0.0) + usize::from(y >= 0.0) * 2;
            let up = curls[c_idx] * (x * y).abs().powi(3);
            middle.push([x * 0.5 * SCRAP, up * SCRAP, -y * 0.5 * SCRAP]);
            normals.push([0.0, 1.0, 0.0]);
            uvs.push([(x + 1.0) * 0.5, 1.0 - (y + 1.0) * 0.5]);
            shades.push(1.0);
        }
    }
    build_shell(n, n, &middle, &normals, &uvs, &shades)
}

/// Port of `cards.ts::noteGeometry`: protruding sticky note bent upward at the card edge.
pub fn card_note_mesh() -> StaticMeshCpu {
    let hw = CARD_W * 0.44;
    let vertices = vec![
        StaticVertex { pos: [-hw, 0.002, -0.04], normal: [0.0, 1.0, 0.0], uv: [0.0, 1.0], color: [1.0; 4] },
        StaticVertex { pos: [hw, 0.002, -0.04], normal: [0.0, 1.0, 0.0], uv: [1.0, 1.0], color: [1.0; 4] },
        StaticVertex { pos: [hw, 0.032, 0.14], normal: [0.0, 0.98, 0.18], uv: [1.0, 0.0], color: [1.0; 4] },
        StaticVertex { pos: [-hw, 0.032, 0.14], normal: [0.0, 0.98, 0.18], uv: [0.0, 0.0], color: [1.0; 4] },
    ];
    StaticMeshCpu {
        vertices,
        indices: vec![0, 1, 2, 0, 2, 3],
        min_y: 0.002,
        max_y: 0.032,
    }
}

pub fn beaten_quad_mesh() -> StaticMeshCpu {
    let hw = CARD_W * 0.5;
    let hh = CARD_H * 0.5;
    StaticMeshCpu {
        vertices: vec![
            StaticVertex { pos: [-hw, 0.0, -hh], normal: [0.0, 1.0, 0.0], uv: [0.0, 0.0], color: [0.1, 0.1, 0.12, 0.62] },
            StaticVertex { pos: [hw, 0.0, -hh], normal: [0.0, 1.0, 0.0], uv: [1.0, 0.0], color: [0.1, 0.1, 0.12, 0.62] },
            StaticVertex { pos: [hw, 0.0, hh], normal: [0.0, 1.0, 0.0], uv: [1.0, 1.0], color: [0.1, 0.1, 0.12, 0.62] },
            StaticVertex { pos: [-hw, 0.0, hh], normal: [0.0, 1.0, 0.0], uv: [0.0, 1.0], color: [0.1, 0.1, 0.12, 0.62] },
        ],
        indices: vec![0, 2, 1, 0, 3, 2],
        min_y: 0.0,
        max_y: 0.0,
    }
}

fn build_shell(
    nx: usize,
    ny: usize,
    middle: &[[f32; 3]],
    normals: &[[f32; 3]],
    uvs: &[[f32; 2]],
    shades: &[f32],
) -> StaticMeshCpu {
    merge_and_lift(vec![build_shell_raw(nx, ny, middle, normals, uvs, shades)])
}

fn build_shell_raw(
    nx: usize,
    ny: usize,
    middle: &[[f32; 3]],
    normals: &[[f32; 3]],
    uvs: &[[f32; 2]],
    shades: &[f32],
) -> StaticMeshCpu {
    let mut vertices = Vec::with_capacity((nx + 1) * (ny + 1) * 2);
    let mut indices = Vec::with_capacity(nx * ny * 12);
    let spot = |i: usize, j: usize| j * (nx + 1) + i;

    for face in [1.0_f32, -1.0_f32] {
        let base = vertices.len() as u32;
        for p in 0..middle.len() {
            let py = middle[p][1] + normals[p][1] * face * THICK * 0.5;
            vertices.push(StaticVertex {
                pos: [
                    middle[p][0] + normals[p][0] * face * THICK * 0.5,
                    py,
                    middle[p][2] + normals[p][2] * face * THICK * 0.5,
                ],
                normal: [normals[p][0] * face, normals[p][1] * face, normals[p][2] * face],
                uv: if face < 0.0 { BLANK_UV } else { uvs[p] },
                color: [shades[p], shades[p], shades[p], 1.0],
            });
        }
        for j in 0..ny {
            for i in 0..nx {
                let p = base + spot(i, j) as u32;
                let q = p + (nx + 1) as u32;
                if face > 0.0 {
                    indices.extend_from_slice(&[p, p + 1, q, p + 1, q + 1, q]);
                } else {
                    indices.extend_from_slice(&[p, q, p + 1, p + 1, q, q + 1]);
                }
            }
        }
    }
    StaticMeshCpu { vertices, indices, min_y: 0.0, max_y: 0.0 }
}

fn merge_and_lift(parts: Vec<StaticMeshCpu>) -> StaticMeshCpu {
    let mut vertices = Vec::new();
    let mut indices = Vec::new();
    let mut min_y = f32::INFINITY;
    for part in parts {
        let base = vertices.len() as u32;
        for v in part.vertices {
            min_y = min_y.min(v.pos[1]);
            vertices.push(v);
        }
        for idx in part.indices {
            indices.push(base + idx);
        }
    }
    let lift = if min_y.is_finite() { -min_y } else { 0.0 };
    for v in &mut vertices {
        v.pos[1] += lift;
    }
    let mut out = StaticMeshCpu { vertices, indices, min_y: 0.0, max_y: 0.0 };
    out.recompute_y_bounds();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paper_scrap_and_note_meshes_are_valid() {
        let p = folded_paper_mesh("card-123");
        assert!(!p.vertices.is_empty() && p.indices.len() % 3 == 0);
        assert!(p.min_y >= -1e-4);

        let fold_z = -PAPER_LEAN.sin() * PAPER_HIGH;
        for tri in p.indices.chunks_exact(3) {
            let verts = [
                &p.vertices[tri[0] as usize],
                &p.vertices[tri[1] as usize],
                &p.vertices[tri[2] as usize],
            ];
            let has_back = verts.iter().any(|v| v.pos[2] < fold_z - 1e-4);
            let has_printed_uv = verts.iter().any(|v| v.uv[1] > 0.05);
            assert!(
                !(has_back && has_printed_uv),
                "back-slope triangle must never mix printed front UVs: {:?}",
                verts.map(|v| (v.pos[2], v.uv))
            );
        }
        // Every vertex strictly behind the fold crease and every inner face vertex uses BLANK_UV.
        for v in &p.vertices {
            if v.pos[2] < fold_z - 1e-4 {
                assert_eq!(v.uv, BLANK_UV);
            }
        }

        let s = flat_scrap_mesh(3);
        assert!(!s.vertices.is_empty() && s.indices.len() % 3 == 0);

        let n = card_note_mesh();
        assert_eq!(n.indices.len(), 6);
        let b = beaten_quad_mesh();
        assert_eq!(b.indices.len(), 6);
    }
}
