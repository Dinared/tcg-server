struct CameraUniform {
    view_proj: mat4x4<f32>,
    eye: vec4<f32>,
}

@group(0) @binding(0) var<uniform> camera: CameraUniform;

fn quat_rotate(v: vec3<f32>, q: vec4<f32>) -> vec3<f32> {
    let t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}

// ---- Environment boxes (wood table, felt playmats, zone pads, figure busts) ----

struct BoxVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
}

struct BoxInstanceIn {
    @location(3) center: vec3<f32>,
    @location(4) yaw: f32,
    @location(5) half_extents: vec3<f32>,
    @location(6) kind: u32,
    @location(7) color: vec4<f32>,
}

struct BoxVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) @interpolate(flat) kind: u32,
    @location(4) @interpolate(flat) color: vec4<f32>,
}

@vertex
fn vs_box(vert: BoxVertexIn, inst: BoxInstanceIn) -> BoxVertexOut {
    let local = vert.pos * inst.half_extents;
    let c = cos(inst.yaw);
    let s = sin(inst.yaw);
    let rotated_pos = vec3<f32>(
        local.x * c + local.z * s,
        local.y,
        -local.x * s + local.z * c,
    );
    let world_pos = inst.center + rotated_pos;
    let world_normal = normalize(vec3<f32>(
        vert.normal.x * c + vert.normal.z * s,
        vert.normal.y,
        -vert.normal.x * s + vert.normal.z * c,
    ));

    var out: BoxVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.world_pos = world_pos;
    out.world_normal = world_normal;
    out.uv = vert.uv;
    out.kind = inst.kind;
    out.color = inst.color;
    return out;
}

@fragment
fn fs_box(in: BoxVertexOut) -> @location(0) vec4<f32> {
    var albedo = in.color.rgb;
    let n = normalize(in.world_normal);

    if in.kind == 0u {
        let grain = 0.5 + 0.5 * sin(in.world_pos.z * 11.0 + sin(in.world_pos.x * 1.6) * 2.2);
        let fine = 0.5 + 0.5 * sin(in.world_pos.z * 58.0 + in.world_pos.x * 2.8);
        albedo = albedo * (0.78 + 0.24 * grain + 0.08 * fine);
    } else if in.kind == 1u {
        let edge = min(min(in.uv.x, 1.0 - in.uv.x), min(in.uv.y, 1.0 - in.uv.y));
        let weave = 0.94 + 0.06 * sin(in.world_pos.x * 42.0) * sin(in.world_pos.z * 42.0);
        albedo = albedo * weave;
        if n.y > 0.5 && edge < 0.02 {
            albedo = mix(albedo, vec3<f32>(0.92, 0.85, 0.68), 0.35);
        }
    } else if in.kind == 4u {
        // Subtle zone outline pad.
        let edge = min(min(in.uv.x, 1.0 - in.uv.x), min(in.uv.y, 1.0 - in.uv.y));
        if n.y > 0.5 && edge < 0.06 {
            albedo = vec3<f32>(0.85, 0.83, 0.76);
        } else {
            albedo = albedo * 0.75;
        }
    }

    let light_dir = normalize(vec3<f32>(0.32, 0.90, 0.30));
    let diffuse = max(dot(n, light_dir), 0.0);
    let hemi = 0.5 + 0.5 * n.y;
    let ambient = mix(vec3<f32>(0.18, 0.16, 0.14), vec3<f32>(0.38, 0.39, 0.44), hemi);
    let view_dir = normalize(camera.eye.xyz - in.world_pos);
    let half_vec = normalize(light_dir + view_dir);
    let spec = pow(max(dot(n, half_vec), 0.0), 18.0) * 0.05;
    let lit = albedo * (ambient + diffuse * vec3<f32>(0.86, 0.82, 0.74)) + vec3<f32>(spec);
    return vec4<f32>(lit, 1.0);
}

// ---- Textured custom playmat quads ----

struct MatUniform {
    center_yaw: vec4<f32>,
    half_size: vec4<f32>,
}

@group(1) @binding(0) var mat_tex: texture_2d<f32>;
@group(1) @binding(1) var mat_sampler: sampler;
@group(2) @binding(0) var<uniform> mat_uniform: MatUniform;

struct MatVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
}

@vertex
fn vs_mat(@builtin(vertex_index) idx: u32) -> MatVertexOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(0.0, 0.0),
        vec2<f32>(0.0, 1.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(0.0, 0.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(1.0, 0.0),
    );
    let uv = corners[idx];
    let lx = (uv.x * 2.0 - 1.0) * mat_uniform.half_size.x;
    let lz = (uv.y * 2.0 - 1.0) * mat_uniform.half_size.y;
    let c = cos(mat_uniform.center_yaw.w);
    let s = sin(mat_uniform.center_yaw.w);
    let world_pos = vec3<f32>(
        mat_uniform.center_yaw.x + lx * c + lz * s,
        mat_uniform.center_yaw.y,
        mat_uniform.center_yaw.z - lx * s + lz * c,
    );
    var out: MatVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.world_pos = world_pos;
    out.uv = uv;
    return out;
}

@fragment
fn fs_mat(in: MatVertexOut) -> @location(0) vec4<f32> {
    let tex = textureSample(mat_tex, mat_sampler, in.uv).rgb;
    let lit = tex * 0.96;
    return vec4<f32>(lit, 1.0);
}

// ---- Full 3D cards with texture_2d_array front/back & aura/selection borders ----

@group(1) @binding(0) var card_array: texture_2d_array<f32>;
@group(1) @binding(1) var card_sampler: sampler;

struct CardInstanceIn {
    @location(3) pos: vec3<f32>,
    @location(4) scale: f32,
    @location(5) quat: vec4<f32>,
    @location(6) front_layer: i32,
    @location(7) back_layer: i32,
    @location(8) flags: u32,
    @location(9) pad: u32,
    @location(10) aura: vec4<f32>,
}

struct CardVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) local_pos: vec3<f32>,
    @location(3) local_normal: vec3<f32>,
    @location(4) @interpolate(flat) front_layer: i32,
    @location(5) @interpolate(flat) back_layer: i32,
    @location(6) @interpolate(flat) flags: u32,
    @location(7) @interpolate(flat) aura: vec4<f32>,
}

@vertex
fn vs_card(vert: BoxVertexIn, inst: CardInstanceIn) -> CardVertexOut {
    let half_card = vec3<f32>(0.315, 0.003, 0.44);
    let local = vert.pos * half_card * inst.scale;
    let world_pos = inst.pos + quat_rotate(local, inst.quat);
    let world_normal = normalize(quat_rotate(vert.normal, inst.quat));

    var out: CardVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.world_pos = world_pos;
    out.world_normal = world_normal;
    out.local_pos = vert.pos;
    out.local_normal = vert.normal;
    out.front_layer = inst.front_layer;
    out.back_layer = inst.back_layer;
    out.flags = inst.flags;
    out.aura = inst.aura;
    return out;
}

fn fallback_face(uv: vec2<f32>, tint: vec3<f32>) -> vec3<f32> {
    let edge_x = min(uv.x, 1.0 - uv.x);
    let edge_y = min(uv.y, 1.0 - uv.y);
    if edge_x < 0.055 || edge_y < 0.045 {
        return vec3<f32>(0.16, 0.17, 0.21);
    }
    if uv.y > 0.10 && uv.y < 0.50 && edge_x > 0.10 {
        let grad = 0.72 + 0.35 * (1.0 - (uv.y - 0.10) / 0.40);
        return tint * grad;
    }
    if uv.y > 0.58 && uv.y < 0.88 && edge_x > 0.11 {
        let lines = step(0.62, fract(uv.y * 16.0));
        return mix(vec3<f32>(0.94, 0.91, 0.83), vec3<f32>(0.42, 0.40, 0.36), lines * 0.45);
    }
    return vec3<f32>(0.95, 0.92, 0.84);
}

fn fallback_back(uv: vec2<f32>) -> vec3<f32> {
    let edge_x = min(uv.x, 1.0 - uv.x);
    let edge_y = min(uv.y, 1.0 - uv.y);
    let d = abs(uv.x - 0.5) * 1.45 + abs(uv.y - 0.5);
    if edge_x < 0.055 || edge_y < 0.045 {
        return vec3<f32>(0.10, 0.13, 0.26);
    }
    if abs(edge_x - 0.10) < 0.02 || abs(edge_y - 0.085) < 0.02 {
        return vec3<f32>(0.88, 0.72, 0.34);
    }
    if d < 0.24 && d > 0.19 {
        return vec3<f32>(0.90, 0.74, 0.36);
    }
    return vec3<f32>(0.15, 0.22, 0.46);
}

@fragment
fn fs_card(in: CardVertexOut) -> @location(0) vec4<f32> {
    let top_uv = vec2<f32>(0.5 + in.local_pos.x * 0.5, 0.5 + in.local_pos.z * 0.5);
    let bot_uv = vec2<f32>(0.5 - in.local_pos.x * 0.5, 0.5 + in.local_pos.z * 0.5);
    let in_hand = (in.flags & 2u) != 0u;
    let selected = (in.flags & 4u) != 0u;
    let hovered = (in.flags & 8u) != 0u;

    var albedo = vec3<f32>(0.85, 0.83, 0.77);
    var edge_dist = 1.0;

    if in.local_normal.y > 0.5 {
        edge_dist = min(min(top_uv.x, 1.0 - top_uv.x), min(top_uv.y, 1.0 - top_uv.y));
        if in.front_layer >= 0 {
            albedo = textureSample(card_array, card_sampler, top_uv, in.front_layer).rgb;
        } else {
            let tint = select(vec3<f32>(0.42, 0.54, 0.72), in.aura.rgb, in.aura.a > 0.01);
            albedo = fallback_face(top_uv, tint);
        }
    } else if in.local_normal.y < -0.5 {
        edge_dist = min(min(bot_uv.x, 1.0 - bot_uv.x), min(bot_uv.y, 1.0 - bot_uv.y));
        if in.back_layer >= 0 {
            albedo = textureSample(card_array, card_sampler, bot_uv, in.back_layer).rgb;
        } else {
            albedo = fallback_back(bot_uv);
        }
    }

    // Crisp rim highlight for selected/focused cards, hovered cards, and playable auras.
    if edge_dist < 0.036 {
        if selected {
            albedo = vec3<f32>(1.0, 0.82, 0.34);
        } else if in.aura.a > 0.5 && (in.flags & 1u) != 0u && in.front_layer >= 0 {
            albedo = mix(albedo, in.aura.rgb, 0.75);
        } else if hovered && edge_dist < 0.025 {
            albedo = mix(albedo, vec3<f32>(1.0, 0.90, 0.55), 0.55);
        }
    }

    if in_hand {
        return vec4<f32>(albedo, 1.0);
    }

    let n = normalize(in.world_normal);
    let light_dir = normalize(vec3<f32>(0.32, 0.90, 0.30));
    let diffuse = max(dot(n, light_dir), 0.0);
    let hemi = 0.5 + 0.5 * n.y;
    let ambient = mix(vec3<f32>(0.22, 0.21, 0.19), vec3<f32>(0.42, 0.43, 0.46), hemi);
    let view_dir = normalize(camera.eye.xyz - in.world_pos);
    let half_vec = normalize(light_dir + view_dir);
    let spec = pow(max(dot(n, half_vec), 0.0), 48.0) * 0.12;
    let lit = albedo * (ambient + diffuse * vec3<f32>(0.84, 0.80, 0.72)) + vec3<f32>(spec);
    return vec4<f32>(lit, 1.0);
}

// ---- Table marks (arrows and rings) ----

struct MarkVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) color: vec4<f32>,
}

struct MarkVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec4<f32>,
}

@vertex
fn vs_mark(v: MarkVertexIn) -> MarkVertexOut {
    var out: MarkVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(v.pos, 1.0);
    out.color = v.color;
    return out;
}

@fragment
fn fs_mark(in: MarkVertexOut) -> @location(0) vec4<f32> {
    return in.color;
}

// ---- Transparent CEF overlay composite ----

struct OverlayUniform {
    rect: vec4<f32>,
    flags: vec4<u32>,
}

@group(0) @binding(0) var cef_tex: texture_2d<f32>;
@group(0) @binding(1) var cef_sampler: sampler;
@group(0) @binding(2) var<uniform> overlay: OverlayUniform;

struct OverlayVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
}

@vertex
fn vs_overlay(@builtin(vertex_index) idx: u32) -> OverlayVertexOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(0.0, 0.0),
        vec2<f32>(1.0, 0.0),
        vec2<f32>(0.0, 1.0),
        vec2<f32>(0.0, 1.0),
        vec2<f32>(1.0, 0.0),
        vec2<f32>(1.0, 1.0),
    );
    let local = corners[idx];
    let screen = overlay.rect.xy + local * overlay.rect.zw;
    let ndc = vec2<f32>(screen.x * 2.0 - 1.0, 1.0 - screen.y * 2.0);
    var out: OverlayVertexOut;
    out.clip_pos = vec4<f32>(ndc, 0.0, 1.0);
    out.uv = local;
    return out;
}

fn srgb_channel_to_linear(c: f32) -> f32 {
    return select(pow((c + 0.055) / 1.055, 2.4), c / 12.92, c <= 0.04045);
}

@fragment
fn fs_overlay(in: OverlayVertexOut) -> @location(0) vec4<f32> {
    var c = textureSample(cef_tex, cef_sampler, in.uv);
    if overlay.flags.x == 1u && c.a > 0.0001 {
        let straight = clamp(c.rgb / c.a, vec3<f32>(0.0), vec3<f32>(1.0));
        let linear = vec3<f32>(
            srgb_channel_to_linear(straight.r),
            srgb_channel_to_linear(straight.g),
            srgb_channel_to_linear(straight.b),
        );
        c = vec4<f32>(linear * c.a, c.a);
    }
    return c;
}
