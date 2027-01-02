use std::collections::HashMap;
use std::f32::consts::FRAC_PI_2;

use anyhow::{Context, Result};
use bytemuck::{Pod, Zeroable};

use crate::glb::{GlbPrimitive, parse_glb};
use crate::scene::parse_hex_color;

pub const WOOD_JPG_BYTES: &[u8] = include_bytes!("../../../client/src/wood.jpg");

pub const FLOOR: f32 = -2.4;
pub const TOP: f32 = -0.03;
pub const UNDER: f32 = -0.38;
const FRAME: f32 = 0.3;
const BAR: f32 = 1.62;
const RIM: f32 = 0.3;
const INSET: f32 = 0.5;
const LEG: f32 = 0.4;
const WOOD_REPEAT: f32 = 4.0;
#[allow(dead_code)]
pub const CUSHION: [f32; 3] = [0.0, 1.31, -0.0575];

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct StaticVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub color: [f32; 4],
}

#[derive(Clone, Debug, Default)]
pub struct StaticMeshCpu {
    pub vertices: Vec<StaticVertex>,
    pub indices: Vec<u32>,
    pub min_y: f32,
    pub max_y: f32,
}

impl StaticMeshCpu {
    pub fn recompute_y_bounds(&mut self) {
        if self.vertices.is_empty() {
            self.min_y = 0.0;
            self.max_y = 0.0;
            return;
        }
        let mut lo = f32::INFINITY;
        let mut hi = f32::NEG_INFINITY;
        for v in &self.vertices {
            lo = lo.min(v.pos[1]);
            hi = hi.max(v.pos[1]);
        }
        self.min_y = lo;
        self.max_y = hi;
    }
}

#[derive(Clone, Debug)]
pub struct RoomSubmesh {
    pub name: String,
    pub kind: u32,
    pub mesh: StaticMeshCpu,
}

#[derive(Clone, Copy, Debug)]
pub enum RimKind {
    Edge,
    Corner,
}

#[derive(Clone, Debug)]
pub struct PlacedPart<'a> {
    pub part: &'a str,
    pub pos: [f32; 3],
    pub rot_y: f32,
    pub scale: [f32; 3],
    pub only: Option<&'a str>,
    pub color_override: Option<(&'a str, [f32; 4])>,
    pub grain: f32,
    pub rim: Option<RimKind>,
}

impl<'a> PlacedPart<'a> {
    pub fn simple(part: &'a str) -> Self {
        Self {
            part,
            pos: [0.0, 0.0, 0.0],
            rot_y: 0.0,
            scale: [1.0, 1.0, 1.0],
            only: None,
            color_override: None,
            grain: 1.0,
            rim: None,
        }
    }
}

pub struct ModelLibrary {
    parts: HashMap<String, Vec<GlbPrimitive>>,
    pub room_nodes: Vec<RoomSubmesh>,
}

pub fn part_color(paint: &str) -> [f32; 4] {
    let hex = match paint {
        "skin" => "#f3f1ec",
        "joint" => "#dccfb8",
        "wood" | "chair" => "#7d4e2e",
        "cushion" => "#8a4038",
        "cord" => "#b5463c",
        "paper" => "#d9d2c0",
        "metal" => "#b08d4f",
        "shoe" => "#4a3a30",
        "face" => "#fbf8f0",
        _ => "#ffffff",
    };
    let srgb = parse_hex_color(hex).unwrap_or([1.0, 1.0, 1.0, 1.0]);
    // Convert sRGB palette colors to linear to match Three.js `new Color(hex)`.
    [
        srgb_to_linear(srgb[0]),
        srgb_to_linear(srgb[1]),
        srgb_to_linear(srgb[2]),
        1.0,
    ]
}

fn srgb_to_linear(c: f32) -> f32 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

impl ModelLibrary {
    pub fn load_embedded() -> Result<Self> {
        let mut parts = HashMap::new();
        let files: &[(&str, &[u8])] = &[
            ("arm.glb", include_bytes!("../../../client/src/models/arm.glb")),
            ("chair.glb", include_bytes!("../../../client/src/models/chair.glb")),
            ("crowd.glb", include_bytes!("../../../client/src/models/crowd.glb")),
            ("hand.glb", include_bytes!("../../../client/src/models/hand.glb")),
            ("head.glb", include_bytes!("../../../client/src/models/head.glb")),
            ("leg.glb", include_bytes!("../../../client/src/models/leg.glb")),
            ("table_apron.glb", include_bytes!("../../../client/src/models/table_apron.glb")),
            ("table_edge.glb", include_bytes!("../../../client/src/models/table_edge.glb")),
            ("table_leg.glb", include_bytes!("../../../client/src/models/table_leg.glb")),
            ("torso.glb", include_bytes!("../../../client/src/models/torso.glb")),
        ];
        for &(name, bytes) in files {
            let nodes = parse_glb(bytes).with_context(|| format!("parse {name}"))?;
            for node in nodes {
                parts.insert(node.name, node.primitives);
            }
        }

        let room_raw =
            parse_glb(include_bytes!("../../../client/src/models/room.glb")).context("parse room.glb")?;
        let mut room_nodes = Vec::with_capacity(room_raw.len());
        for node in room_raw {
            let kind = match node.name.as_str() {
                "carpet" => 1,
                "wood" => 2,
                "lamp" => 3,
                "sky" => 4,
                "outside" => 5,
                "shell" => 6,
                _ => 0,
            };
            let mut mesh = StaticMeshCpu::default();
            for prim in node.primitives {
                let base = mesh.vertices.len() as u32;
                for i in 0..prim.positions.len() {
                    mesh.vertices.push(StaticVertex {
                        pos: prim.positions[i],
                        normal: prim.normals[i],
                        uv: prim.uvs[i],
                        color: prim.colors[i],
                    });
                }
                for idx in prim.indices {
                    mesh.indices.push(base + idx);
                }
            }
            mesh.recompute_y_bounds();
            room_nodes.push(RoomSubmesh {
                name: node.name,
                kind,
                mesh,
            });
        }

        Ok(Self { parts, room_nodes })
    }

    pub fn has_material(&self, part: &str, material: &str) -> bool {
        self.parts
            .get(part)
            .is_some_and(|prims| prims.iter().any(|p| p.material == material))
    }

    pub fn assemble(&self, list: &[PlacedPart<'_>], tinted: bool) -> Result<StaticMeshCpu> {
        let mut out = StaticMeshCpu::default();
        for item in list {
            let prims = self
                .parts
                .get(item.part)
                .with_context(|| format!("Missing model part '{}'", item.part))?;
            let (cy, sy) = (item.rot_y.cos(), item.rot_y.sin());
            let transform_pt = |p: [f32; 3]| -> [f32; 3] {
                let sx = p[0] * item.scale[0];
                let sy_p = p[1] * item.scale[1];
                let sz = p[2] * item.scale[2];
                [
                    sx * cy + sz * sy + item.pos[0],
                    sy_p + item.pos[1],
                    -sx * sy + sz * cy + item.pos[2],
                ]
            };
            let transform_norm = |n: [f32; 3]| -> [f32; 3] {
                let ix = if item.scale[0].abs() > 1e-6 { n[0] / item.scale[0] } else { n[0] };
                let iy = if item.scale[1].abs() > 1e-6 { n[1] / item.scale[1] } else { n[1] };
                let iz = if item.scale[2].abs() > 1e-6 { n[2] / item.scale[2] } else { n[2] };
                let rx = ix * cy + iz * sy;
                let ry = iy;
                let rz = -ix * sy + iz * cy;
                let len = (rx * rx + ry * ry + rz * rz).sqrt();
                if len > 1e-6 {
                    [rx / len, ry / len, rz / len]
                } else {
                    [0.0, 1.0, 0.0]
                }
            };

            for prim in prims {
                if let Some(only) = item.only
                    && prim.material != only
                {
                    continue;
                }
                let col = if !tinted {
                    [1.0, 1.0, 1.0, 1.0]
                } else if let Some((mat, override_col)) = item.color_override
                    && prim.material == mat
                {
                    override_col
                } else {
                    part_color(&prim.material)
                };
                let base = out.vertices.len() as u32;
                for i in 0..prim.positions.len() {
                    let s = prim.colors[i][0];
                    let uv = match item.rim {
                        Some(RimKind::Edge) => {
                            let out_d = prim.uvs[i][0] * WOOD_REPEAT;
                            let p = transform_pt([prim.positions[i][0], 0.0, out_d - RIM]);
                            [p[2] / WOOD_REPEAT, p[0] / WOOD_REPEAT]
                        }
                        Some(RimKind::Corner) => {
                            let out_d = prim.uvs[i][0] * WOOD_REPEAT;
                            let a = (1.0 - prim.uvs[i][1]) * WOOD_REPEAT / RIM;
                            let p = transform_pt([a.cos() * out_d, 0.0, a.sin() * out_d]);
                            [p[2] / WOOD_REPEAT, p[0] / WOOD_REPEAT]
                        }
                        None => [prim.uvs[i][0], prim.uvs[i][1] * item.grain],
                    };
                    out.vertices.push(StaticVertex {
                        pos: transform_pt(prim.positions[i]),
                        normal: transform_norm(prim.normals[i]),
                        uv,
                        color: [col[0] * s, col[1] * s, col[2] * s, 1.0],
                    });
                }
                for &idx in &prim.indices {
                    out.indices.push(base + idx);
                }
            }
        }
        out.recompute_y_bounds();
        Ok(out)
    }

    pub fn mask_sheet(&self) -> Result<StaticMeshCpu> {
        // glTF TEXCOORD_0 is already top-down (V=0 at +Y, V=1 at -Y), matching wgpu textures.
        // Unlike Three.js CanvasTexture (which flips Y), we must not invert V here.
        self.assemble(&[PlacedPart::simple("mask")], false)
    }

    /// Builds wood (textured with `wood.jpg`) and inlay meshes matching `client/src/models.ts::table`.
    pub fn build_table_meshes(&self, w: f32, d: f32, spans: usize) -> Result<(StaticMeshCpu, StaticMeshCpu)> {
        let spans = spans.max(1);
        let mut wood_list: Vec<PlacedPart<'_>> = Vec::new();
        let mut light_list: Vec<PlacedPart<'_>> = Vec::new();

        let mut push_part = |part: &'static str, x: f32, y: f32, z: f32, turn: f32, long: f32, rim: Option<RimKind>| {
            let entry = PlacedPart {
                part,
                pos: [x, y, z],
                rot_y: turn * FRAC_PI_2,
                scale: [long, 1.0, 1.0],
                only: None,
                color_override: None,
                grain: long,
                rim,
            };
            if self.has_material(part, "wood") {
                let mut w_entry = entry.clone();
                w_entry.only = Some("wood");
                wood_list.push(w_entry);
            }
            if self.has_material(part, "joint") {
                let mut l_entry = entry;
                l_entry.only = Some("joint");
                light_list.push(l_entry);
            }
        };

        for k in 0..4usize {
            let side = if k % 2 == 1 { w * 0.5 } else { d * 0.5 };
            let long = (if k % 2 == 1 { d } else { w }) - 2.0 * RIM;
            let out = if k < 2 { 1.0 } else { -1.0 };
            let cx = if k < 2 { 1.0 } else { -1.0 };
            let cz = if k == 0 || k == 3 { 1.0 } else { -1.0 };
            push_part(
                "edge",
                if k % 2 == 1 { out * side } else { 0.0 },
                0.0,
                if k % 2 == 1 { 0.0 } else { out * side },
                k as f32,
                long,
                Some(RimKind::Edge),
            );
            push_part(
                "corner",
                cx * (w * 0.5 - RIM),
                0.0,
                cz * (d * 0.5 - RIM),
                k as f32,
                1.0,
                Some(RimKind::Corner),
            );
        }

        let between = w - 2.0 * INSET;
        let across = d - 2.0 * INSET;
        let gap = between / spans as f32;
        let low = UNDER - BAR;
        for i in 0..=spans {
            let x = -between * 0.5 + gap * i as f32;
            let end = i == 0 || i == spans;
            for s in [-1.0_f32, 1.0_f32] {
                let z = s * across * 0.5;
                push_part("leg", x, UNDER, z, 0.0, 1.0, None);
                if i < spans {
                    push_part("apron", x + gap * 0.5, UNDER, z, 0.0, gap, None);
                    push_part("bracket", x + LEG * 0.5, UNDER - FRAME, z, 0.0, 1.0, None);
                }
                if i > 0 {
                    push_part("bracket", x - LEG * 0.5, UNDER - FRAME, z, 2.0, 1.0, None);
                }
                if end {
                    push_part("bracket", x, UNDER - FRAME, z - s * LEG * 0.5, s, 1.0, None);
                }
            }
            if end {
                push_part("apron", x, UNDER, 0.0, 1.0, across, None);
            }
            push_part("stretcher", x, low, 0.0, 1.0, across, None);
            push_part("stretcher_knob", x, low, 0.0, 1.0, 1.0, None);
            if i < spans {
                push_part("stretcher", x + gap * 0.5, low, 0.0, 0.0, gap, None);
                push_part("stretcher_knob", x + gap * 0.5, low, 0.0, 0.0, 1.0, None);
            }
        }

        let mut wood = self.assemble(&wood_list, false)?;
        // Add top and underside flat planks matching models.ts.
        append_table_sheet(&mut wood, w - 2.0 * RIM, d - 2.0 * RIM, TOP, false);
        append_table_sheet(&mut wood, w - 2.0 * RIM, d - 2.0 * RIM, UNDER, true);
        wood.recompute_y_bounds();

        let light = self.assemble(&light_list, true)?;
        Ok((wood, light))
    }
}

fn append_table_sheet(mesh: &mut StaticMeshCpu, w: f32, d: f32, y: f32, down: bool) {
    let hw = w * 0.5;
    let hd = d * 0.5;
    let shade = if down { 0.6 } else { 1.0 };
    let ny = if down { -1.0 } else { 1.0 };
    let corners: [[f32; 3]; 4] = if down {
        [
            [-hw, y, -hd],
            [hw, y, -hd],
            [hw, y, hd],
            [-hw, y, hd],
        ]
    } else {
        [
            [-hw, y, hd],
            [hw, y, hd],
            [hw, y, -hd],
            [-hw, y, -hd],
        ]
    };
    let base = mesh.vertices.len() as u32;
    for pos in corners {
        mesh.vertices.push(StaticVertex {
            pos,
            normal: [0.0, ny, 0.0],
            uv: [pos[2] / WOOD_REPEAT, pos[0] / WOOD_REPEAT],
            color: [shade, shade, shade, 1.0],
        });
    }
    mesh.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_all_named_parts_and_builds_table() {
        let lib = ModelLibrary::load_embedded().expect("load embedded models");
        for part in [
            "chair", "chest", "collar", "pelvis", "spine", "legs", "upper_arm", "elbow", "forearm",
            "hold", "rest", "head", "mask", "mask_back", "string", "edge", "corner", "leg",
            "apron", "bracket", "stretcher", "stretcher_knob", "crowd_body", "crowd_chair",
            "crowd_hand", "crowd_head", "crowd_limb", "crowd_table",
        ] {
            let m = lib.assemble(&[PlacedPart::simple(part)], true).unwrap();
            assert!(!m.vertices.is_empty(), "part {part} empty");
            assert!(!m.indices.is_empty(), "part {part} no indices");
        }
        assert_eq!(lib.room_nodes.len(), 7);
        let mask = lib.mask_sheet().unwrap();
        assert!(!mask.vertices.is_empty());

        let (wood, inlay) = lib.build_table_meshes(12.0, 7.6, 2).unwrap();
        assert!(!wood.vertices.is_empty() && !wood.indices.is_empty());
        assert!(!inlay.vertices.is_empty() && !inlay.indices.is_empty());
        assert!(!WOOD_JPG_BYTES.is_empty());
    }

    #[test]
    fn floor_aligns_figure_shoes_chair_cushion_and_table_legs() {
        assert_eq!(FLOOR, -2.4);
        let lib = ModelLibrary::load_embedded().expect("load embedded models");
        let hips = crate::figures::HIPS;
        let chair_at = [0.0, FLOOR, hips[2]];

        let body = lib
            .assemble(
                &[
                    PlacedPart { part: "chair", pos: chair_at, only: Some("metal"), ..PlacedPart::simple("chair") },
                    PlacedPart { part: "legs", pos: hips, ..PlacedPart::simple("legs") },
                    PlacedPart { part: "pelvis", pos: hips, ..PlacedPart::simple("pelvis") },
                    PlacedPart { part: "spine", pos: hips, ..PlacedPart::simple("spine") },
                ],
                true,
            )
            .unwrap();
        assert!((body.min_y - FLOOR).abs() < 0.01, "body.min_y={} != FLOOR={FLOOR}", body.min_y);

        let shoes = lib
            .assemble(&[PlacedPart { part: "legs", pos: hips, only: Some("shoe"), ..PlacedPart::simple("legs") }], true)
            .unwrap();
        assert!(!shoes.vertices.is_empty(), "shoe geometry must be present");
        assert!(shoes.min_y >= -2.405 && shoes.max_y <= -2.25, "shoes y={}..{}", shoes.min_y, shoes.max_y);

        let cushion = lib
            .assemble(&[PlacedPart { part: "chair", pos: chair_at, only: Some("cushion"), ..PlacedPart::simple("chair") }], true)
            .unwrap();
        let pelvis = lib
            .assemble(&[PlacedPart { part: "pelvis", pos: hips, ..PlacedPart::simple("pelvis") }], true)
            .unwrap();
        assert!(cushion.max_y < -1.03, "cushion.max_y={} should sit under the seated figure", cushion.max_y);
        assert!(pelvis.max_y > cushion.max_y, "pelvis.max_y={} must clear cushion.max_y={}", pelvis.max_y, cushion.max_y);

        let (wood, _) = lib.build_table_meshes(12.0, 7.6, 2).unwrap();
        assert!((wood.min_y - FLOOR).abs() < 0.01, "table wood.min_y={} != FLOOR={FLOOR}", wood.min_y);
    }

    #[test]
    fn mask_sheet_uvs_are_top_down_for_wgpu() {
        let lib = ModelLibrary::load_embedded().expect("load embedded models");
        let mask = lib.mask_sheet().expect("mask sheet");
        let top = mask
            .vertices
            .iter()
            .max_by(|a, b| a.pos[1].total_cmp(&b.pos[1]))
            .expect("top vertex");
        let bottom = mask
            .vertices
            .iter()
            .min_by(|a, b| a.pos[1].total_cmp(&b.pos[1]))
            .expect("bottom vertex");
        assert!(top.uv[1] < 0.1, "expected top vertex V near 0, got {}", top.uv[1]);
        assert!(bottom.uv[1] > 0.9, "expected bottom vertex V near 1, got {}", bottom.uv[1]);
    }
}
