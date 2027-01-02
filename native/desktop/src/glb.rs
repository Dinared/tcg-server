use std::collections::HashMap;

use anyhow::{Context, Result, bail};
use serde::Deserialize;

const GLB_MAGIC: u32 = 0x4654_6C67; // "glTF"
const GLB_VERSION: u32 = 2;
const CHUNK_JSON: u32 = 0x4E4F_534A; // "JSON"
const CHUNK_BIN: u32 = 0x004E_4942; // "BIN\0"

#[derive(Debug, Deserialize)]
struct GltfRoot {
    #[serde(default)]
    nodes: Vec<GltfNode>,
    #[serde(default)]
    meshes: Vec<GltfMesh>,
    #[serde(default)]
    materials: Vec<GltfMaterial>,
    #[serde(default)]
    accessors: Vec<GltfAccessor>,
    #[serde(default, rename = "bufferViews")]
    buffer_views: Vec<GltfBufferView>,
}

#[derive(Debug, Deserialize)]
struct GltfNode {
    #[serde(default)]
    name: String,
    mesh: Option<usize>,
    translation: Option<[f32; 3]>,
    scale: Option<[f32; 3]>,
}

#[derive(Debug, Deserialize)]
struct GltfMesh {
    #[serde(default)]
    primitives: Vec<GltfPrimitive>,
}

#[derive(Debug, Deserialize)]
struct GltfPrimitive {
    attributes: HashMap<String, usize>,
    indices: Option<usize>,
    material: Option<usize>,
}

#[derive(Debug, Deserialize)]
struct GltfMaterial {
    #[serde(default)]
    name: String,
}

#[derive(Debug, Deserialize)]
struct GltfAccessor {
    #[serde(rename = "bufferView")]
    buffer_view: Option<usize>,
    #[serde(default, rename = "byteOffset")]
    byte_offset: usize,
    #[serde(rename = "componentType")]
    component_type: u32,
    count: usize,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    normalized: bool,
}

#[derive(Debug, Deserialize)]
struct GltfBufferView {
    #[serde(default, rename = "byteOffset")]
    byte_offset: usize,
    #[serde(rename = "byteLength")]
    byte_length: usize,
    #[serde(rename = "byteStride")]
    byte_stride: Option<usize>,
}

#[derive(Clone, Debug)]
pub struct GlbPrimitive {
    pub material: String,
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub colors: Vec<[f32; 4]>,
    pub indices: Vec<u32>,
}

#[derive(Clone, Debug)]
pub struct GlbNode {
    pub name: String,
    pub primitives: Vec<GlbPrimitive>,
}

pub fn parse_glb(bytes: &[u8]) -> Result<Vec<GlbNode>> {
    if bytes.len() < 12 {
        bail!("GLB too short ({} bytes)", bytes.len());
    }
    let magic = read_u32(bytes, 0)?;
    let version = read_u32(bytes, 4)?;
    let total_len = read_u32(bytes, 8)? as usize;
    if magic != GLB_MAGIC {
        bail!("Invalid GLB magic 0x{magic:08x}");
    }
    if version != GLB_VERSION {
        bail!("Unsupported GLB version {version}");
    }
    if total_len > bytes.len() {
        bail!("GLB length {total_len} exceeds slice length {}", bytes.len());
    }

    let mut offset = 12usize;
    let mut json_slice: Option<&[u8]> = None;
    let mut bin_slice: Option<&[u8]> = None;
    while offset + 8 <= total_len {
        let chunk_len = read_u32(bytes, offset)? as usize;
        let chunk_type = read_u32(bytes, offset + 4)?;
        let start = offset + 8;
        let end = start.checked_add(chunk_len).context("GLB chunk overflow")?;
        if end > total_len {
            bail!("GLB chunk extends past file end");
        }
        match chunk_type {
            CHUNK_JSON => json_slice = Some(&bytes[start..end]),
            CHUNK_BIN => bin_slice = Some(&bytes[start..end]),
            _ => {}
        }
        offset = end;
    }

    let json = json_slice.context("GLB missing JSON chunk")?;
    let bin = bin_slice.unwrap_or(&[]);
    let root: GltfRoot = serde_json::from_slice(json).context("Invalid GLB JSON")?;

    let mut out = Vec::with_capacity(root.nodes.len());
    for node in &root.nodes {
        let Some(mesh_idx) = node.mesh else {
            continue;
        };
        let mesh = root
            .meshes
            .get(mesh_idx)
            .with_context(|| format!("GLB node '{}' references missing mesh {mesh_idx}", node.name))?;
        let translation = node.translation.unwrap_or([0.0, 0.0, 0.0]);
        let scale = node.scale.unwrap_or([1.0, 1.0, 1.0]);
        let mut primitives = Vec::with_capacity(mesh.primitives.len());

        for prim in &mesh.primitives {
            let material = prim
                .material
                .and_then(|idx| root.materials.get(idx))
                .map(|m| m.name.clone())
                .unwrap_or_default();

            let pos_idx = *prim
                .attributes
                .get("POSITION")
                .context("GLB primitive missing POSITION")?;
            let mut positions = read_vec3(&root, bin, pos_idx)?;
            for p in &mut positions {
                p[0] = p[0] * scale[0] + translation[0];
                p[1] = p[1] * scale[1] + translation[1];
                p[2] = p[2] * scale[2] + translation[2];
            }

            let count = positions.len();
            let mut normals = if let Some(&norm_idx) = prim.attributes.get("NORMAL") {
                read_vec3(&root, bin, norm_idx)?
            } else {
                vec![[0.0, 1.0, 0.0]; count]
            };
            if scale != [1.0, 1.0, 1.0] {
                let ix = if scale[0].abs() > 1e-8 { 1.0 / scale[0] } else { 1.0 };
                let iy = if scale[1].abs() > 1e-8 { 1.0 / scale[1] } else { 1.0 };
                let iz = if scale[2].abs() > 1e-8 { 1.0 / scale[2] } else { 1.0 };
                for n in &mut normals {
                    let nx = n[0] * ix;
                    let ny = n[1] * iy;
                    let nz = n[2] * iz;
                    let len = (nx * nx + ny * ny + nz * nz).sqrt();
                    if len > 1e-6 {
                        *n = [nx / len, ny / len, nz / len];
                    }
                }
            }

            let uvs = if let Some(&uv_idx) = prim.attributes.get("TEXCOORD_0") {
                read_vec2(&root, bin, uv_idx)?
            } else {
                vec![[0.0, 0.0]; count]
            };

            let colors = if let Some(&col_idx) = prim.attributes.get("COLOR_0") {
                read_color(&root, bin, col_idx)?
            } else {
                vec![[1.0, 1.0, 1.0, 1.0]; count]
            };

            let indices = if let Some(idx_acc) = prim.indices {
                read_indices(&root, bin, idx_acc)?
            } else {
                (0..count as u32).collect()
            };

            primitives.push(GlbPrimitive {
                material,
                positions,
                normals,
                uvs,
                colors,
                indices,
            });
        }
        out.push(GlbNode {
            name: node.name.clone(),
            primitives,
        });
    }
    Ok(out)
}

fn accessor_slice<'a>(
    root: &'a GltfRoot,
    bin: &'a [u8],
    index: usize,
) -> Result<(&'a GltfAccessor, &'a [u8], usize)> {
    let acc = root
        .accessors
        .get(index)
        .with_context(|| format!("Missing GLB accessor {index}"))?;
    let view_idx = acc
        .buffer_view
        .with_context(|| format!("GLB accessor {index} missing bufferView"))?;
    let view = root
        .buffer_views
        .get(view_idx)
        .with_context(|| format!("Missing GLB bufferView {view_idx}"))?;
    let view_end = view
        .byte_offset
        .checked_add(view.byte_length)
        .context("bufferView overflow")?;
    if view_end > bin.len() {
        bail!("GLB bufferView {view_idx} extends past BIN chunk");
    }
    let slice = &bin[view.byte_offset..view_end];
    let elem_size = component_size(acc.component_type)? * type_components(&acc.kind)?;
    let stride = view.byte_stride.unwrap_or(elem_size);
    if stride < elem_size {
        bail!("GLB bufferView stride {stride} < element size {elem_size}");
    }
    let start = acc.byte_offset;
    if acc.count > 0 {
        let last = start
            .checked_add((acc.count - 1) * stride + elem_size)
            .context("GLB accessor overflow")?;
        if last > slice.len() {
            bail!("GLB accessor {index} extends past bufferView");
        }
    }
    Ok((acc, &slice[start..], stride))
}

fn component_size(comp: u32) -> Result<usize> {
    match comp {
        5120 | 5121 => Ok(1),
        5122 | 5123 => Ok(2),
        5125 | 5126 => Ok(4),
        _ => bail!("Unsupported GLB componentType {comp}"),
    }
}

fn type_components(kind: &str) -> Result<usize> {
    match kind {
        "SCALAR" => Ok(1),
        "VEC2" => Ok(2),
        "VEC3" => Ok(3),
        "VEC4" => Ok(4),
        _ => bail!("Unsupported GLB accessor type {kind}"),
    }
}

fn read_component_f32(data: &[u8], comp: u32, normalized: bool) -> Result<f32> {
    match comp {
        5126 => Ok(f32::from_le_bytes(data[0..4].try_into()?)),
        5123 => {
            let v = u16::from_le_bytes(data[0..2].try_into()?);
            Ok(if normalized { v as f32 / 65535.0 } else { v as f32 })
        }
        5122 => {
            let v = i16::from_le_bytes(data[0..2].try_into()?);
            Ok(if normalized {
                (v as f32 / 32767.0).max(-1.0)
            } else {
                v as f32
            })
        }
        5121 => {
            let v = data[0];
            Ok(if normalized { v as f32 / 255.0 } else { v as f32 })
        }
        5120 => {
            let v = data[0] as i8;
            Ok(if normalized {
                (v as f32 / 127.0).max(-1.0)
            } else {
                v as f32
            })
        }
        _ => bail!("Unsupported float/norm componentType {comp}"),
    }
}

fn read_vec2(root: &GltfRoot, bin: &[u8], index: usize) -> Result<Vec<[f32; 2]>> {
    let (acc, data, stride) = accessor_slice(root, bin, index)?;
    if acc.kind != "VEC2" {
        bail!("Expected VEC2 accessor, got {}", acc.kind);
    }
    let cs = component_size(acc.component_type)?;
    let mut out = Vec::with_capacity(acc.count);
    for i in 0..acc.count {
        let base = i * stride;
        out.push([
            read_component_f32(&data[base..], acc.component_type, acc.normalized)?,
            read_component_f32(&data[base + cs..], acc.component_type, acc.normalized)?,
        ]);
    }
    Ok(out)
}

fn read_vec3(root: &GltfRoot, bin: &[u8], index: usize) -> Result<Vec<[f32; 3]>> {
    let (acc, data, stride) = accessor_slice(root, bin, index)?;
    if acc.kind != "VEC3" {
        bail!("Expected VEC3 accessor, got {}", acc.kind);
    }
    let cs = component_size(acc.component_type)?;
    let mut out = Vec::with_capacity(acc.count);
    for i in 0..acc.count {
        let base = i * stride;
        out.push([
            read_component_f32(&data[base..], acc.component_type, acc.normalized)?,
            read_component_f32(&data[base + cs..], acc.component_type, acc.normalized)?,
            read_component_f32(&data[base + cs * 2..], acc.component_type, acc.normalized)?,
        ]);
    }
    Ok(out)
}

fn read_color(root: &GltfRoot, bin: &[u8], index: usize) -> Result<Vec<[f32; 4]>> {
    let (acc, data, stride) = accessor_slice(root, bin, index)?;
    let cs = component_size(acc.component_type)?;
    let mut out = Vec::with_capacity(acc.count);
    for i in 0..acc.count {
        let base = i * stride;
        let r = read_component_f32(&data[base..], acc.component_type, acc.normalized)?;
        let g = read_component_f32(&data[base + cs..], acc.component_type, acc.normalized)?;
        let b = read_component_f32(&data[base + cs * 2..], acc.component_type, acc.normalized)?;
        let a = if acc.kind == "VEC4" {
            read_component_f32(&data[base + cs * 3..], acc.component_type, acc.normalized)?
        } else {
            1.0
        };
        out.push([r, g, b, a]);
    }
    Ok(out)
}

fn read_indices(root: &GltfRoot, bin: &[u8], index: usize) -> Result<Vec<u32>> {
    let (acc, data, stride) = accessor_slice(root, bin, index)?;
    if acc.kind != "SCALAR" {
        bail!("Expected SCALAR index accessor, got {}", acc.kind);
    }
    let mut out = Vec::with_capacity(acc.count);
    for i in 0..acc.count {
        let base = i * stride;
        let v = match acc.component_type {
            5121 => data[base] as u32,
            5123 => u16::from_le_bytes(data[base..base + 2].try_into()?) as u32,
            5125 => u32::from_le_bytes(data[base..base + 4].try_into()?),
            _ => bail!("Unsupported index componentType {}", acc.component_type),
        };
        out.push(v);
    }
    Ok(out)
}

fn read_u32(bytes: &[u8], offset: usize) -> Result<u32> {
    Ok(u32::from_le_bytes(bytes[offset..offset + 4].try_into()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_bundled_glb_models() {
        let files: &[(&str, &[u8])] = &[
            ("arm.glb", include_bytes!("../../../client/src/models/arm.glb")),
            ("chair.glb", include_bytes!("../../../client/src/models/chair.glb")),
            ("crowd.glb", include_bytes!("../../../client/src/models/crowd.glb")),
            ("hand.glb", include_bytes!("../../../client/src/models/hand.glb")),
            ("head.glb", include_bytes!("../../../client/src/models/head.glb")),
            ("leg.glb", include_bytes!("../../../client/src/models/leg.glb")),
            ("room.glb", include_bytes!("../../../client/src/models/room.glb")),
            ("table_apron.glb", include_bytes!("../../../client/src/models/table_apron.glb")),
            ("table_edge.glb", include_bytes!("../../../client/src/models/table_edge.glb")),
            ("table_leg.glb", include_bytes!("../../../client/src/models/table_leg.glb")),
            ("torso.glb", include_bytes!("../../../client/src/models/torso.glb")),
        ];
        for &(name, bytes) in files {
            let nodes = parse_glb(bytes).unwrap_or_else(|e| panic!("failed {name}: {e}"));
            assert!(!nodes.is_empty(), "{name} has no mesh nodes");
            for node in &nodes {
                assert!(!node.primitives.is_empty(), "{name}/{} empty", node.name);
                for prim in &node.primitives {
                    let count = prim.positions.len();
                    assert!(count > 0, "{name}/{} zero vertices", node.name);
                    assert_eq!(prim.normals.len(), count);
                    assert_eq!(prim.uvs.len(), count);
                    assert_eq!(prim.colors.len(), count);
                    assert!(prim.positions.iter().flatten().all(|v| v.is_finite()));
                    assert!(prim.normals.iter().flatten().all(|v| v.is_finite()));
                    assert_eq!(prim.indices.len() % 3, 0);
                    assert!(prim.indices.iter().all(|&idx| (idx as usize) < count));
                }
            }
        }
    }
}
