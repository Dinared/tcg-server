struct CameraUniform {
    view_proj: mat4x4<f32>,
    eye: vec4<f32>,
    right: vec4<f32>,
    up: vec4<f32>,
}

struct LightingUniform {
    sun_dir: vec4<f32>,       // xyz, w = sun intensity
    sun_color: vec4<f32>,     // rgb, w = daylight
    hemi_sky: vec4<f32>,      // rgb, w = lamps
    hemi_ground: vec4<f32>,   // rgb, w = cloth_fine
    sky_high: vec4<f32>,      // rgb, w = shadows_on
    sky_low: vec4<f32>,       // rgb, w = room_unit
    outside: vec4<f32>,       // rgb, w = floor_y
    gleam_windows: vec4<f32>, // rgb, w = lamps
    light_view_proj: mat4x4<f32>,
}

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> lighting: LightingUniform;
@group(0) @binding(2) var shadow_map: texture_depth_2d;
@group(0) @binding(3) var shadow_sampler: sampler_comparison;

fn sample_shadow(world_pos: vec3<f32>) -> f32 {
    let clip = lighting.light_view_proj * vec4<f32>(world_pos, 1.0);
    let ndc = clip.xyz / max(clip.w, 1e-5);
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let in_bounds = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0 && ndc.z >= 0.0 && ndc.z <= 1.0;
    let clamped_uv = clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0));
    let bias = 0.0025;
    let texel = 1.0 / 2048.0;
    var sum = 0.0;
    sum += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(clamped_uv + vec2<f32>(-texel, -texel), vec2<f32>(0.0), vec2<f32>(1.0)), ndc.z - bias);
    sum += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(clamped_uv + vec2<f32>(texel, -texel), vec2<f32>(0.0), vec2<f32>(1.0)), ndc.z - bias);
    sum += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(clamped_uv + vec2<f32>(-texel, texel), vec2<f32>(0.0), vec2<f32>(1.0)), ndc.z - bias);
    sum += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(clamped_uv + vec2<f32>(texel, texel), vec2<f32>(0.0), vec2<f32>(1.0)), ndc.z - bias);
    return select(1.0, 0.45 + 0.55 * (sum * 0.25), in_bounds && lighting.sky_high.w >= 0.5);
}

fn gleam_box(p: vec2<f32>, size: vec2<f32>, soft: f32) -> f32 {
    let d = smoothstep(size + vec2<f32>(soft), size - vec2<f32>(soft), abs(p));
    return d.x * d.y;
}

fn gleam_room(origin: vec3<f32>, to: vec3<f32>, blur: f32) -> vec3<f32> {
    let room = vec3<f32>(9.0, 1.75, 9.0);
    let sgn = select(vec3<f32>(1.0), vec3<f32>(-1.0), to < vec3<f32>(0.0));
    let way = 1.0 / (sgn * max(abs(to), vec3<f32>(1e-4)));
    let far = (sign(way) * room - (origin - vec3<f32>(0.0, 1.75, 0.0))) * way;
    let t = min(far.x, min(far.y, far.z));
    let soft = 0.02 + blur * max(t, 0.0);
    let p = origin + to * t;
    let lamps = lighting.gleam_windows.w;
    let gw = lighting.gleam_windows.rgb;
    var c = mix(vec3<f32>(0.07, 0.06, 0.05), vec3<f32>(0.32, 0.31, 0.29), smoothstep(-0.5, 0.7, to.y))
        * (0.5 + 0.5 * lamps + dot(gw, vec3<f32>(0.05)));
    if to.x < 0.0 {
        let q = vec2<f32>(abs(abs(p.z) - 4.2) - 2.1, p.y - 1.925);
        let bars = max(smoothstep(0.035 + soft, 0.035, abs(q.x)), smoothstep(0.035 + soft, 0.035, abs(q.y))) / (1.0 + soft * 12.0);
        c += gw * gleam_box(q, vec2<f32>(0.85, 0.925), soft) * (1.0 - bars) * smoothstep(0.3, 0.0, p.x + 9.0);
    }
    if to.y > 0.0 {
        let q = vec2<f32>(abs(p.x), abs(p.z));
        let on = max(gleam_box(q - vec2<f32>(1.25, 0.0), vec2<f32>(0.42), soft), gleam_box(q - vec2<f32>(3.75, 4.6), vec2<f32>(0.42), soft));
        c += vec3<f32>(1.0, 0.88, 0.72) * 14.0 * lamps * on * smoothstep(3.2, 3.5, p.y);
    }
    return c;
}

fn agx_tonemap(color: vec3<f32>) -> vec3<f32> {
    let c = max(color, vec3<f32>(0.0));
    return c / (vec3<f32>(1.0) + c * 0.65);
}

fn quat_rotate(v: vec3<f32>, q: vec4<f32>) -> vec3<f32> {
    let t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}

fn glsl_mod(x: f32, y: f32) -> f32 {
    return x - y * floor(x / y);
}

fn hash2(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
}

fn noise2(p: vec2<f32>) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash2(i), hash2(i + vec2<f32>(1.0, 0.0)), f.x),
        mix(hash2(i + vec2<f32>(0.0, 1.0)), hash2(i + vec2<f32>(1.0, 1.0)), f.x),
        f.y,
    );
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

// ---- 3D Dice ----

@group(1) @binding(0) var die_atlas: texture_2d<f32>;
@group(1) @binding(1) var die_sampler: sampler;

struct DieVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec4<f32>,
}

struct DieInstanceIn {
    @location(4) pos_scale: vec4<f32>,
    @location(5) quat: vec4<f32>,
}

struct DieVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec4<f32>,
}

@vertex
fn vs_die(vert: DieVertexIn, inst: DieInstanceIn) -> DieVertexOut {
    let local = vert.pos * inst.pos_scale.w;
    let world_pos = inst.pos_scale.xyz + quat_rotate(local, inst.quat);
    let world_normal = normalize(quat_rotate(vert.normal, inst.quat));
    var out: DieVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.world_pos = world_pos;
    out.world_normal = world_normal;
    out.uv = vert.uv;
    out.color = vert.color;
    return out;
}

@fragment
fn fs_die(in: DieVertexOut) -> @location(0) vec4<f32> {
    let tex = textureSample(die_atlas, die_sampler, in.uv).rgb;
    let albedo = in.color.rgb * tex;
    let n = normalize(in.world_normal);
    let light_dir = normalize(vec3<f32>(0.32, 0.90, 0.30));
    let diffuse = max(dot(n, light_dir), 0.0);
    let hemi = 0.5 + 0.5 * n.y;
    let ambient = mix(vec3<f32>(0.24, 0.22, 0.20), vec3<f32>(0.45, 0.45, 0.48), hemi);
    let view_dir = normalize(camera.eye.xyz - in.world_pos);
    let half_vec = normalize(light_dir + view_dir);
    let spec = pow(max(dot(n, half_vec), 0.0), 32.0) * 0.25;
    let lit = albedo * (ambient + diffuse * vec3<f32>(0.85, 0.82, 0.76)) + vec3<f32>(spec);
    return vec4<f32>(lit, 1.0);
}

// ---- 12-style animated card auras (port of client/src/effects.ts) ----

struct AuraInstanceIn {
    @location(0) pos_scale: vec4<f32>,
    @location(1) quat: vec4<f32>,
    @location(2) color: vec4<f32>,
    @location(3) bright: vec4<f32>,
    @location(4) params: vec4<f32>, // time, stir, power, crowd
    @location(5) style: u32,
}

struct AuraVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) local_xz: vec2<f32>,
    @location(1) @interpolate(flat) color: vec3<f32>,
    @location(2) @interpolate(flat) bright: vec3<f32>,
    @location(3) @interpolate(flat) params: vec4<f32>,
    @location(4) @interpolate(flat) style: u32,
}

@vertex
fn vs_aura(@builtin(vertex_index) idx: u32, inst: AuraInstanceIn) -> AuraVertexOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(-1.0, 1.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(1.0, 1.0),
        vec2<f32>(1.0, -1.0),
    );
    let half_extent = vec2<f32>(0.315 + 0.30, 0.44 + 0.30);
    let xz = corners[idx] * half_extent;
    let world_pos = inst.pos_scale.xyz + quat_rotate(vec3<f32>(xz.x, 0.002, xz.y) * inst.pos_scale.w, inst.quat);
    var out: AuraVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.local_xz = xz;
    out.color = inst.color.rgb;
    out.bright = inst.bright.rgb;
    out.params = inst.params;
    out.style = inst.style;
    return out;
}

fn aura_noise_wrap(p: vec2<f32>, n: f32) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    let a = glsl_mod(i.x, n);
    let b = glsl_mod(i.x + 1.0, n);
    return mix(
        mix(hash2(vec2<f32>(a, i.y)), hash2(vec2<f32>(b, i.y)), f.x),
        mix(hash2(vec2<f32>(a, i.y + 1.0)), hash2(vec2<f32>(b, i.y + 1.0)), f.x),
        f.y,
    );
}

fn aura_along(p: vec2<f32>, card: vec2<f32>) -> f32 {
    let bend = 0.1414;
    let c = card - vec2<f32>(0.03);
    let o = p - clamp(p, -c, c);
    let ax = abs(p.x) > c.x;
    let ay = abs(p.y) > c.y;
    let w = 2.0 * c.x;
    let h = 2.0 * c.y;
    let k = bend / 1.5708;
    if ax && ay {
        if p.y < 0.0 {
            if p.x > 0.0 {
                return w + k * atan2(o.x, -o.y);
            }
            return 2.0 * w + 2.0 * h + 3.0 * bend + k * atan2(-o.y, -o.x);
        }
        if p.x > 0.0 {
            return w + bend + h + k * atan2(o.y, o.x);
        }
        return 2.0 * w + h + 2.0 * bend + k * atan2(-o.x, o.y);
    }
    if ax {
        if p.x > 0.0 {
            return w + bend + p.y + c.y;
        }
        return 2.0 * w + h + 3.0 * bend + c.y - p.y;
    }
    if p.y < 0.0 {
        return p.x + c.x;
    }
    return w + h + 2.0 * bend + c.x - p.x;
}

fn aura_cut(p: vec2<f32>, b: vec2<f32>, c: f32) -> f32 {
    let q = abs(p) - b;
    return max(max(q.x, q.y), (q.x + q.y + c) * 0.7071);
}

@fragment
fn fs_aura(in: AuraVertexOut) -> @location(0) vec4<f32> {
    let pi2 = 6.283185;
    let bend = 0.1414;
    let card = vec2<f32>(0.315, 0.44);
    let at = in.local_xz;
    let t = in.params.x;
    let stir = in.params.y;
    let power = in.params.z;
    let crowd = in.params.w;
    let style = in.style;

    let q = abs(at) - card + vec2<f32>(0.03);
    let far = length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - 0.03;
    let d = max(far, 0.0);
    let fw_d = fwidth(d);
    let s = aura_along(at, card);
    let round1 = 4.0 * (card.x + card.y - 0.06) + 4.0 * bend;
    let k = s / round1;
    let edge = smoothstep(0.30, 0.21, far);

    var a = 0.0;
    var hot = 0.45 * exp(-d / 0.01);
    var solid = 0.75;
    var dark = in.color;
    var glow = 0.6 * exp(-d / 0.045);

    if style == 0u {
        let breath = 0.78 + 0.22 * stir * sin(t * 2.6);
        a = 0.85 * exp(-d / (0.062 * breath)) * breath;
        hot = exp(-d / 0.014);
    } else if style == 1u {
        let soft = fw_d * 1.2 + 0.0008;
        a = smoothstep(0.0, soft, 0.008 - d);
        for (var i = 0; i < 2; i++) {
            let u = s / round1 * 17.0 + f32(i) * 0.5;
            let cx = (fract(u) - 0.5) * round1 / 17.0;
            let cy = glsl_mod(floor(u), 17.0);
            let r = hash2(vec2<f32>(cy, cy) + f32(i) * 5.0);
            let lean = (r - 0.5) * 1.3 + 0.25 * sin(t * 1.7 + r * 30.0);
            let size = 0.075 + 0.06 * hash2(vec2<f32>(cy, cy) + 3.0 + f32(i));
            let cl = cos(lean);
            let sl = sin(lean);
            let p = vec2<f32>(cl * cx + sl * d, -sl * cx + cl * d);
            let y = clamp(p.y / size, 0.0, 1.0);
            let m = smoothstep(0.0, soft, 0.27 * size * sin(3.1416 * pow(y, 0.75)) - abs(p.x));
            if m > 0.0 {
                a = max(a, m);
                hot = max(hot * (1.0 - m), m * (0.2 + 0.35 * r + 0.55 * smoothstep(0.004, 0.001, abs(p.x))));
            }
        }
    } else if style == 2u {
        let tall = 0.155 * (1.0 + 0.35 * smoothstep(0.2, -0.4, at.y)) * (0.75 + 0.25 * stir);
        let f = 0.6 * aura_noise_wrap(vec2<f32>(k * 38.0, d * 13.0 - t * 2.3), 38.0)
              + 0.4 * aura_noise_wrap(vec2<f32>(k * 80.0, d * 24.0 - t * 3.6), 80.0);
        let v = f * 1.3 - d / tall;
        a = smoothstep(0.1, 0.2, v);
        hot = 0.5 * smoothstep(0.3, 0.38, v) + 0.5 * smoothstep(0.55, 0.65, v);
    } else if style == 3u {
        let soft = fw_d * 1.2 + 0.0008;
        let one = 0.042 + 0.013 * sin(pi2 * k * 11.0 - t * 2.0) + 0.006 * sin(pi2 * k * 19.0 + t * 1.6);
        let two = 0.068 + 0.014 * sin(pi2 * k * 9.0 + t * 1.5);
        a = max(0.65 * smoothstep(0.0, soft, one - d), 0.3 * smoothstep(0.0, soft, two - d));
        let crest = smoothstep(0.007, 0.002, abs(d - one));
        a = max(a, crest);
        hot = max(crest, 0.35 * smoothstep(0.005, 0.001, abs(d - two)));
        let u = s / round1 * 19.0;
        let cx = (fract(u) - 0.5) * round1 / 19.0;
        let cy = glsl_mod(floor(u), 19.0);
        let r = hash2(vec2<f32>(cy, cy));
        let up = fract(t * (0.16 + 0.12 * r) + r * 7.0);
        let size = 0.008 + 0.011 * hash2(vec2<f32>(cy, cy) + 2.0);
        let b = length(vec2<f32>(cx + (r - 0.5) * 0.06 + 0.008 * sin(up * 12.0), d - 0.06 - up * 0.15));
        let ring = (smoothstep(0.0045, 0.001, abs(b - size)) + 0.25 * smoothstep(0.0, soft, size - b))
                 * smoothstep(1.0, 0.7, up) * smoothstep(0.0, 0.1, up);
        a = max(a, ring);
        hot = max(hot, ring);
    } else if style == 4u {
        for (var i = 0; i < 2; i++) {
            let n = select(30.0, 44.0, i == 0);
            let u = k * n;
            let j = floor(u);
            let beat = floor(t * select(5.0, 7.0, i == 0)) + f32(i) * 40.0;
            let y0 = hash2(vec2<f32>(j, beat));
            let y1 = hash2(vec2<f32>(glsl_mod(j + 1.0, n), beat));
            let rise = (y1 - y0) * 0.085;
            let y = 0.012 + y0 * 0.085 + rise * fract(u);
            let g = abs(d - y) / sqrt(1.0 + pow(rise * n / round1, 2.0));
            let on = select(step(0.45, hash2(vec2<f32>(floor(k * 6.0), beat))), 1.0, i == 0);
            let line = smoothstep(0.0055, 0.002, g) * on;
            a = max(a, max(line, 0.5 * exp(-g / 0.014) * on));
            hot = max(hot, line);
        }
    } else if style == 5u {
        let w = d / 0.052 - t * 0.55 + 0.3 * sin(pi2 * k * 6.0 + t * 0.9) * smoothstep(0.0, 0.1, d);
        let ring = abs(fract(w) - 0.5) * 2.0;
        let fade = smoothstep(0.2, 0.03, d);
        a = smoothstep(0.42, 0.12, ring) * fade;
        hot = max(hot, smoothstep(0.2, 0.0, ring) * fade * 0.8);
    } else if style == 6u {
        let soft = fw_d * 1.2 + 0.0008;
        let hit = 0.75 + 0.55 * stir * exp(-4.0 * fract(t * 0.75));
        let u = s / round1 * 38.0;
        let cx = (fract(u) - 0.5) * round1 / 38.0;
        let cy = glsl_mod(floor(u), 38.0);
        let tall = (0.05 + 0.1 * hash2(vec2<f32>(cy, cy)) * (0.6 + 0.4 * glsl_mod(cy, 2.0))) * hit;
        let half1 = 0.5 * round1 / 38.0;
        a = smoothstep(0.0, soft, (1.0 - d / tall) * half1 - abs(cx));
        hot = smoothstep(0.0, soft, (1.0 - d / (tall * 0.62)) * half1 * 0.8 - abs(cx));
    } else if style == 7u {
        let f = 0.65 * aura_noise_wrap(vec2<f32>(k * 24.0 + t * 0.25, d * 9.0 - t * 0.6), 24.0)
              + 0.35 * aura_noise_wrap(vec2<f32>(k * 52.0 - t * 0.3, d * 20.0 - t), 52.0);
        a = 0.92 * smoothstep(0.0, 0.32, f * 1.35 - d / 0.17);
        solid = 1.0;
        dark = mix(in.color, in.color * 0.25, smoothstep(0.0, 0.03, d));
        hot = smoothstep(0.008, 0.004, d) * 0.7;
        let u = s / round1 * 11.0;
        let cx = (fract(u) - 0.5) * round1 / 11.0;
        let cy = glsl_mod(floor(u), 11.0);
        let r = hash2(vec2<f32>(cy, cy) + 1.0);
        let blink = smoothstep(0.0, 0.06, abs(fract(t * 0.23 + r) - 0.5) - 0.02);
        let awake = step(0.35, r);
        var e = length(vec2<f32>(abs(cx + (r - 0.5) * 0.1) - 0.0165, (d - 0.05 - 0.02 * r) / max(blink, 0.05) * 0.8));
        e = smoothstep(0.0105, 0.0075, e) * awake;
        a = max(a, e);
        hot = max(hot, e);
    } else if style == 8u {
        let soft = fw_d * 1.2 + 0.0008;
        let b = card + vec2<f32>(0.05);
        let f = aura_cut(at, b, 0.05);
        let g = aura_cut(at, b + vec2<f32>(0.045), 0.07);
        let fw_f = fwidth(f);
        let fw_g = fwidth(g);
        let x = at.x;
        let y = at.y;
        let up = step(y, 0.0);
        let left = step(x, 0.0);
        var plate = min(smoothstep(0.0, soft, x - card.x + 0.2 - f), smoothstep(0.0, soft, -card.y + 0.24 - y - f)) * smoothstep(0.0, soft, 0.03 - f);
        plate = max(plate, smoothstep(0.0, soft, 0.15 - abs(y + 0.02) - f) * left * step(card.x, -x) * smoothstep(0.0, soft, 0.024 - f));
        plate = max(plate, smoothstep(0.0, soft, 0.13 - abs(x + 0.07) - f) * (1.0 - up) * step(card.y, y) * smoothstep(0.0, soft, 0.03 - f));
        plate = max(plate, smoothstep(0.0, soft, 0.08 - abs(y - 0.24) - f) * (1.0 - left) * step(card.x, x) * smoothstep(0.0, soft, 0.018 - f));
        plate = max(plate, smoothstep(0.0, soft, 0.07 - abs(x + 0.17) - f) * up * step(card.y, -y) * smoothstep(0.0, soft, 0.018 - f));
        plate = plate * smoothstep(0.0, soft, f + 0.004);
        let strip = smoothstep(0.0, soft, 0.075 - abs(x - 0.17)) * step(card.y, y)
                  * smoothstep(0.0, soft, 0.009 - abs(f - 0.019))
                  * smoothstep(0.42, 0.34, abs(fract((x + f) * 34.0 - t * 0.7) - 0.5) * 1.6);
        let o = b + vec2<f32>(0.045);
        let wire = smoothstep(0.0, soft, max(0.0026, fw_g * 0.6) - abs(g)) * max(step(x, 0.02) * step(y, -0.12), step(0.06, x) * step(0.02, y));
        let dots = min(
            min(length(at - vec2<f32>(0.02, -o.y)), length(at - vec2<f32>(-o.x, -0.12))),
            min(length(at - vec2<f32>(0.06, o.y)), length(at - vec2<f32>(o.x, 0.02))),
        );
        let wire_dots = max(wire, smoothstep(0.0, soft, max(0.0085, fw_d * 1.3) - dots));
        let glint = smoothstep(0.1, 0.0, abs(fract((x + y * 0.6) * 0.42 - t * 0.28) - 0.5));
        let line = smoothstep(0.0, soft, max(0.0048, fw_f * 0.9) - abs(f));
        a = max(max(plate, line), max(strip, wire_dots));
        hot = max(max(plate * 0.3, max(line, strip) * 0.45), wire_dots * 0.6) + a * glint;
        solid = 0.92;
        glow = glow * 0.7;
    } else if style == 9u {
        for (var i = 0; i < 3; i++) {
            let n = select(select(11.0, 17.0, i == 1), 13.0, i == 0);
            let u = s / round1 * n + f32(i) * 0.37;
            let cx = (fract(u) - 0.5) * round1 / n;
            let cy = glsl_mod(floor(u), n);
            let r = hash2(vec2<f32>(cy, cy) + f32(i) * 9.0);
            let up = fract(t * (0.13 + 0.1 * r) + r * 5.0);
            let size = (0.024 + 0.03 * hash2(vec2<f32>(cy, cy) + 4.0 + f32(i))) * sin(up * 3.1416) * (0.8 + 0.2 * sin(t * 6.0 + r * 40.0));
            let p = abs(vec2<f32>(cx + (r - 0.5) * 0.09, d - 0.015 - up * 0.17));
            let st = smoothstep(1.0, 0.75, sqrt(p.x / (size + 1e-4)) + sqrt(p.y / (size + 1e-4)));
            let shine = 0.4 * exp(-length(p) / (size * 0.35 + 1e-4));
            a = max(a, max(st, shine));
            hot = max(hot, max(st, shine));
        }
    } else if style == 10u {
        let soft = fw_d * 1.2 + 0.0008;
        let u = fract(k * 2.0 - t * 0.17);
        let x = (u - 0.93) * round1 / 2.0 / 1.45;
        let body = smoothstep(0.12, 0.75, u) * step(u, 0.93);
        let y = 0.068 + 0.022 * sin(pi2 * k * 12.0 - t * 2.4) * smoothstep(0.93, 0.8, u);
        let g = (d - y) / 1.45;
        let fin = 0.012 * abs(fract(k * 72.0) - 0.5) * 2.0;
        let skin = max(smoothstep(0.0, soft, 0.019 * body - abs(g)), smoothstep(0.0, soft, (0.017 + fin) * body - g) * step(0.0, g));
        let head = max(smoothstep(0.0, soft, 0.03 - length(vec2<f32>(x * 0.75, g))), smoothstep(0.0, soft, 0.018 - length(vec2<f32>(x - 0.028, g + 0.004))));
        let horn = smoothstep(0.0, soft, (1.0 - (g - 0.01) / 0.045) * 0.009 - abs(x + 0.012 + (g - 0.01) * 0.6)) * step(0.01, g);
        a = max(skin, max(head, horn));
        hot = max(hot * (1.0 - a), max(skin * (0.2 + 0.45 * smoothstep(-0.004, -0.012, g)), max(head * 0.45, horn)));
        let eye = smoothstep(0.0, soft, 0.0065 - length(vec2<f32>(x - 0.006, g - 0.009)));
        dark = mix(in.color, in.color * 0.08, eye);
        hot = hot * (1.0 - eye);
        solid = 0.95;
    } else {
        let soft = fw_d * 1.2 + 0.0008;
        let u = s / round1 * 34.0 - t * 0.35;
        let cx = (fract(u) - 0.5) * round1 / 34.0;
        let cy = glsl_mod(floor(u), 34.0);
        let big = glsl_mod(cy, 2.0);
        let r = length(vec2<f32>(cx, d - 0.036));
        let size = mix(0.009, 0.016, big);
        let pearl = smoothstep(0.0, soft, size - r);
        a = max(pearl * 0.9, 0.35 * exp(-r / 0.02));
        hot = max(hot, pearl * (0.45 + 0.55 * smoothstep(size, 0.0, length(vec2<f32>(cx + size * 0.3, d - 0.036 - size * 0.3)))));
    }

    let soft_line = fw_d * 1.2 + 0.0008;
    let clear = 1.0 - 0.7 * crowd * smoothstep(-card.x + 0.01, -card.x - 0.03, at.x) * smoothstep(-card.y - 0.04, -card.y + 0.02, at.y);
    let line_col = vec3<f32>(0.024, 1.0, 0.122);
    let w = 0.02;
    let on = smoothstep(0.0, soft_line, w - max(far, 0.0));
    let light = 0.65 * exp(-max(far - w, 0.0) / 0.022);
    let rim = smoothstep(-0.03, -0.005, far) * power;
    let aa = max(a, glow) * edge * clear;
    let col = mix(mix(dark, in.bright, clamp(hot, 0.0, 1.0)), line_col, max(on, light * (1.0 - 0.6 * hot)));
    let out_a = min(max(aa, max(on, light)) * rim, 1.0);
    if out_a < 0.003 {
        discard;
    }
    return vec4<f32>(col * out_a, out_a * mix(solid, 1.0, on));
}

// ---- Battle animation props ----

struct PropUniform {
    pos_scale: vec4<f32>,
    quat: vec4<f32>,
    color_alpha: vec4<f32>,
}

@group(1) @binding(0) var<uniform> prop_u: PropUniform;

struct PropVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) alpha: f32,
}

struct PropVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec4<f32>,
}

@vertex
fn vs_prop(v: PropVertexIn) -> PropVertexOut {
    let world_pos = prop_u.pos_scale.xyz + quat_rotate(v.pos * prop_u.pos_scale.w, prop_u.quat);
    var out: PropVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.color = vec4<f32>(prop_u.color_alpha.rgb, prop_u.color_alpha.a * v.alpha);
    return out;
}

@fragment
fn fs_prop(in: PropVertexOut) -> @location(0) vec4<f32> {
    if in.color.a < 0.003 {
        discard;
    }
    return in.color;
}

// ---- GPU Particle pool (port of client/src/effects.ts) ----

struct ParticleTimeUniform {
    time: vec4<f32>,
}

@group(1) @binding(0) var<uniform> particle_u: ParticleTimeUniform;

struct ParticleInstanceIn {
    @location(0) origin: vec4<f32>,
    @location(1) motion: vec4<f32>,
    @location(2) form: vec4<f32>,
    @location(3) drift: vec4<f32>,
    @location(4) young: vec4<f32>,
    @location(5) old: vec4<f32>,
}

struct ParticleVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) at: vec2<f32>,
    @location(1) @interpolate(flat) first: vec3<f32>,
    @location(2) @interpolate(flat) last: vec3<f32>,
    @location(3) @interpolate(flat) age: f32,
    @location(4) @interpolate(flat) seed: f32,
    @location(5) @interpolate(flat) solid: f32,
    @location(6) @interpolate(flat) shape: u32,
}

@vertex
fn vs_particle(@builtin(vertex_index) idx: u32, inst: ParticleInstanceIn) -> ParticleVertexOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-0.5, -0.5),
        vec2<f32>(0.5, -0.5),
        vec2<f32>(0.5, 0.5),
        vec2<f32>(-0.5, -0.5),
        vec2<f32>(0.5, 0.5),
        vec2<f32>(-0.5, 0.5),
    );
    let corner = corners[idx];
    let rate = max(0.01, inst.young.w);
    let t = (particle_u.time.x - inst.origin.w) * rate;
    let life = max(0.001, inst.motion.w);
    let k = t / life;
    let shape = u32(inst.form.z + 0.5);

    var out: ParticleVertexOut;
    out.at = corner * 2.0;
    out.first = inst.young.rgb;
    out.last = inst.old.rgb;
    out.age = k;
    out.seed = inst.form.w;
    out.solid = inst.drift.w;
    out.shape = shape;

    if k < 0.0 || k >= 1.0 || inst.motion.w <= 0.0 {
        out.clip_pos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
        return out;
    }

    let drag = max(0.01, inst.drift.x);
    var p = inst.origin.xyz + inst.motion.xyz * (1.0 - exp(-drag * t)) / drag;
    p.y = max(p.y + 0.5 * inst.drift.y * t * t, 0.012);
    let swing = inst.form.w * 6.2832;
    p.x += (sin(t * 5.0 + swing) - sin(swing)) * inst.drift.z;
    p.z += (cos(t * 4.0 + swing) - cos(swing)) * inst.drift.z;

    let size = mix(inst.form.x, inst.form.y, k);
    let foot = select(vec2<f32>(0.0, 0.0), vec2<f32>(0.0, 0.4), shape == 1u || shape == 2u);
    let offset = (corner + foot) * size;
    let world_pos = p + camera.right.xyz * offset.x + camera.up.xyz * offset.y;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    return out;
}

fn particle_drop(p: vec2<f32>, time: f32, seed: f32) -> f32 {
    let t = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
    return 1.55 * sqrt(t) * (1.0 - t) - abs(p.x + sin(time * 7.0 + seed * 40.0) * 0.16 * t * t);
}

@fragment
fn fs_particle(in: ParticleVertexOut) -> @location(0) vec4<f32> {
    let time = particle_u.time.x;
    var c = mix(in.first, in.last, in.age);
    var a = 0.0;
    let r = length(in.at);
    let leave = 1.0 - smoothstep(0.55, 1.0, in.age);
    let come = smoothstep(0.0, 0.12, in.age);

    if in.shape == 0u {
        let blink = 0.75 + 0.25 * sin(time * 22.0 + in.seed * 50.0);
        let core = smoothstep(0.34, 0.16, r);
        a = max(core, 0.45 * pow(max(0.0, 1.0 - r), 2.0)) * leave * blink;
        c = mix(c, vec3<f32>(1.0, 0.9, 0.65), core * (1.0 - in.age) * 0.7);
    } else if in.shape == 1u {
        let d = particle_drop(in.at, time, in.seed) - 0.55 * smoothstep(0.35, 1.0, in.age);
        let soft = fwidth(d) + 0.015;
        a = smoothstep(0.0, soft, d) * come;
        c = mix(in.last, in.first, smoothstep(0.14, 0.14 + soft, d));
        c = mix(c, vec3<f32>(1.0, 0.93, 0.62), smoothstep(0.32, 0.32 + soft, d + 0.18 * smoothstep(0.1, -0.7, in.at.y)));
    } else if in.shape == 2u {
        let n = noise2(in.at * vec2<f32>(2.4, 1.7) + vec2<f32>(in.seed * 30.0, -time * 3.2)) * 0.65
              + noise2(in.at * 5.0 + vec2<f32>(in.seed * 70.0, -time * 5.0)) * 0.35;
        let d = particle_drop(in.at, time, in.seed) + (n - 0.5) * 0.55 - 0.45 * in.age;
        a = smoothstep(0.0, 0.3, d) * smoothstep(1.0, 0.8, r) * come * leave * 0.85;
        c = mix(c, vec3<f32>(1.0, 0.85, 0.45), smoothstep(0.25, 0.6, d) * (1.0 - in.age));
    } else {
        let n = noise2(in.at * 1.8 + vec2<f32>(in.seed * 40.0 + in.age));
        a = smoothstep(1.0, 0.1, r + n * 0.4) * 0.28 * smoothstep(0.0, 0.3, in.age) * leave;
    }

    if a < 0.003 {
        discard;
    }
    return vec4<f32>(c * a, a * in.solid);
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

// ---- M4: Room surroundings, dynamic wood table, cloth playmats, figures, holograms, sprites, background ----

struct StaticVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec4<f32>,
}

struct RoomUniform {
    kind: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
}

@group(1) @binding(0) var<uniform> room_u: RoomUniform;

struct RoomVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) room_at: vec3<f32>,
    @location(3) color: vec4<f32>,
}

@vertex
fn vs_room(v: StaticVertexIn) -> RoomVertexOut {
    let unit = lighting.sky_low.w;
    let floor_y = lighting.outside.w;
    let world_pos = vec3<f32>(v.pos.x * unit, floor_y + v.pos.y * unit, v.pos.z * unit);
    var out: RoomVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.world_pos = world_pos;
    out.world_normal = normalize(v.normal);
    out.room_at = v.pos;
    out.color = v.color;
    return out;
}

@fragment
fn fs_room(in: RoomVertexOut) -> @location(0) vec4<f32> {
    let kind = room_u.kind;
    let at = in.room_at;
    var c = in.color.rgb;
    if kind == 1u {
        let p = at.xz / 0.6;
        let seam = abs(fract(p + 0.5) - 0.5);
        let tile = 0.98 + 0.07 * hash2(floor(p));
        let line = (1.0 - smoothstep(vec2<f32>(0.006), vec2<f32>(0.02), seam));
        c *= tile * (1.0 - 0.16 * max(line.x, line.y));
        c *= 1.0 + 0.12 * (noise2(at.xz * 45.0) - 0.5);
    } else if kind == 2u {
        let p = vec2<f32>((at.x + at.z) * 2.5, at.y * 45.0);
        c *= 1.0 + 0.35 * (noise2(p) * 0.65 + noise2(p * vec2<f32>(2.0, 2.7)) * 0.35 - 0.5);
    } else if kind == 4u {
        return vec4<f32>(agx_tonemap(mix(lighting.sky_low.rgb, lighting.sky_high.rgb, smoothstep(1.0, 2.85, at.y))), 1.0);
    } else if kind == 5u {
        return vec4<f32>(agx_tonemap(c * lighting.outside.rgb), 1.0);
    }

    let n = normalize(in.world_normal);
    let light_dir = normalize(lighting.sun_dir.xyz);
    let shadow = sample_shadow(in.world_pos);
    let diff = max(dot(n, light_dir), 0.0) * lighting.sun_dir.w * shadow;
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    let lamps = 0.12 * lighting.sun_color.w + lighting.hemi_sky.w;
    let emissive = select(c * in.color.a * 4.0, c * in.color.a * 4.0 * lamps, kind == 3u);
    let col = c * (hemi + diff * lighting.sun_color.rgb) + emissive;
    let dither = (hash2(in.clip_pos.xy) - 0.5) / 255.0;
    return vec4<f32>(agx_tonemap(col) + vec3<f32>(dither), 1.0);
}

// ---- Dynamic lacquered wood table & inlay ----

@group(1) @binding(0) var table_tex: texture_2d<f32>;
@group(1) @binding(1) var table_sampler: sampler;

struct TableVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec4<f32>,
}

@vertex
fn vs_table(v: StaticVertexIn) -> TableVertexOut {
    var out: TableVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(v.pos, 1.0);
    out.world_pos = v.pos;
    out.world_normal = normalize(v.normal);
    out.uv = v.uv;
    out.color = v.color;
    return out;
}

@vertex
fn vs_shadow_static(v: StaticVertexIn) -> @builtin(position) vec4<f32> {
    return lighting.light_view_proj * vec4<f32>(v.pos, 1.0);
}

@vertex
fn vs_shadow_card(vert: BoxVertexIn, inst: CardInstanceIn) -> @builtin(position) vec4<f32> {
    let half_card = vec3<f32>(0.315, 0.003, 0.44);
    let world_pos = inst.pos + quat_rotate(vert.pos * half_card * inst.scale, inst.quat);
    return lighting.light_view_proj * vec4<f32>(world_pos, 1.0);
}

@fragment
fn fs_table_wood(in: TableVertexOut) -> @location(0) vec4<f32> {
    let grain = textureSample(table_tex, table_sampler, in.uv).rgb;
    let albedo = grain * vec3<f32>(0.40, 0.40, 0.40) * in.color.rgb;
    let n = normalize(in.world_normal);
    let l = normalize(lighting.sun_dir.xyz);
    let sh = sample_shadow(in.world_pos);
    let diff = max(dot(n, l), 0.0) * lighting.sun_dir.w * sh;
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    var col = albedo * (hemi + diff * lighting.sun_color.rgb);
    let view_dir = normalize(camera.eye.xyz - in.world_pos);
    let facing = clamp(dot(view_dir, n), 0.0, 1.0);
    let mirror = 0.005 + 0.35 * pow(1.0 - facing, 5.0);
    let origin = (in.world_pos - vec3<f32>(0.0, lighting.outside.w, 0.0)) / lighting.sky_low.w;
    col = col * (1.0 - mirror) + gleam_room(origin, reflect(-view_dir, n), 0.05) * mirror;
    return vec4<f32>(col, 1.0);
}

@fragment
fn fs_table_inlay(in: TableVertexOut) -> @location(0) vec4<f32> {
    let n = normalize(in.world_normal);
    let l = normalize(lighting.sun_dir.xyz);
    let sh = sample_shadow(in.world_pos);
    let diff = max(dot(n, l), 0.0) * lighting.sun_dir.w * sh;
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    return vec4<f32>(in.color.rgb * (hemi + diff * lighting.sun_color.rgb), 1.0);
}

// ---- Cloth playmats (rounded stitched hem + woven threads) ----

struct ClothVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) stitch: f32,
}

struct ClothUniform {
    center_yaw: vec4<f32>,
    color_flags: vec4<f32>, // rgb, w = has_tex (0/1)
}

@group(1) @binding(0) var cloth_tex: texture_2d<f32>;
@group(1) @binding(1) var cloth_sampler: sampler;
@group(2) @binding(0) var<uniform> cloth_u: ClothUniform;

struct ClothVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) local_pos: vec3<f32>,
    @location(3) uv: vec2<f32>,
    @location(4) stitch: f32,
}

@vertex
fn vs_cloth(v: ClothVertexIn) -> ClothVertexOut {
    let c = cos(cloth_u.center_yaw.w);
    let s = sin(cloth_u.center_yaw.w);
    let wp = vec3<f32>(
        cloth_u.center_yaw.x + v.pos.x * c + v.pos.z * s,
        cloth_u.center_yaw.y + v.pos.y,
        cloth_u.center_yaw.z - v.pos.x * s + v.pos.z * c,
    );
    let wn = normalize(vec3<f32>(
        v.normal.x * c + v.normal.z * s,
        v.normal.y,
        -v.normal.x * s + v.normal.z * c,
    ));
    var out: ClothVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(wp, 1.0);
    out.world_pos = wp;
    out.world_normal = wn;
    out.local_pos = v.pos;
    out.uv = v.uv;
    out.stitch = v.stitch;
    return out;
}

@fragment
fn fs_cloth(in: ClothVertexOut) -> @location(0) vec4<f32> {
    var albedo = cloth_u.color_flags.rgb;
    if cloth_u.color_flags.w > 0.5 {
        albedo = textureSample(cloth_tex, cloth_sampler, vec2<f32>(in.uv.x, 1.0 - in.uv.y)).rgb;
    } else {
        let g = (in.uv.x + in.uv.y) * 0.5;
        albedo = mix(albedo * 0.80, albedo * 1.15, g);
    }

    let fine = lighting.hemi_ground.w;
    let q = abs(in.local_pos.xz) - vec2<f32>(3.05 - 0.11, 1.78 - 0.11);
    let inset = 0.11 - (select(max(q.x, q.y), length(q), q.x > 0.0 && q.y > 0.0));
    let hem = 1.0 - smoothstep(0.036, 0.046, inset);

    if fine > 0.5 && hem < 1.0 {
        let t = in.local_pos.xz / 0.0075;
        let cell = floor(t);
        let k = fract(t) * 2.0 - 1.0;
        let along = glsl_mod(cell.x + cell.y, 2.0) < 0.5;
        let weave = select(1.0 / 3.0 - dot(k * k, vec2<f32>(0.3, 0.7)), 1.0 / 3.0 - dot(k * k, vec2<f32>(0.7, 0.3)), along);
        albedo *= 1.0 + weave * 0.14 * (1.0 - hem);
    }
    let hem_col = cloth_u.color_flags.rgb * 0.32 * (1.0 + 0.25 * sin(in.stitch * 6.2832) * fine);
    albedo = mix(albedo, hem_col, hem);
    if cloth_u.color_flags.w < 0.5 && abs(inset - 0.062) < 0.008 && hem < 0.5 {
        albedo = mix(albedo, vec3<f32>(0.92, 0.90, 0.86), 0.55);
    }

    let n = normalize(in.world_normal);
    let l = normalize(lighting.sun_dir.xyz);
    let sh = sample_shadow(in.world_pos);
    let diff = max(dot(n, l), 0.0) * lighting.sun_dir.w * sh;
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    var col = albedo * (hemi + diff * lighting.sun_color.rgb);
    if fine > 0.5 {
        let view_dir = normalize(camera.eye.xyz - in.world_pos);
        col += vec3<f32>(0.03) * pow(1.0 - clamp(dot(view_dir, n), 0.0, 1.0), 3.0);
    }
    return vec4<f32>(col, 1.0);
}

// ---- Jointed Figures (porcelain, upholstery, green strain + muscles, portrait mask, nameplates) ----

struct FigureUniform {
    seat_pos_yaw: vec4<f32>,   // x, y, z, yaw
    part_pos_scale: vec4<f32>, // x, y, z, scale_y
    part_quat: vec4<f32>,
    color_tint: vec4<f32>,
    flags: vec4<u32>,          // x: kind, y: green bits, z: scale_x bits, w: online
}

@group(1) @binding(0) var fig_tex: texture_2d<f32>;
@group(1) @binding(1) var fig_sampler: sampler;
@group(2) @binding(0) var<uniform> fig_u: FigureUniform;

struct FigureVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec4<f32>,
    @location(4) local_pos: vec3<f32>,
}

fn figure_world(pos: vec3<f32>) -> vec3<f32> {
    let kind = fig_u.flags.x;
    if kind == 6u {
        // Billboarded nameplate facing camera.
        let sx = bitcast<f32>(fig_u.flags.z);
        let sy = fig_u.part_pos_scale.w;
        let seat_c = cos(fig_u.seat_pos_yaw.w);
        let seat_s = sin(fig_u.seat_pos_yaw.w);
        let base_local = fig_u.part_pos_scale.xyz;
        let anchor = vec3<f32>(
            fig_u.seat_pos_yaw.x + base_local.x * seat_c + base_local.z * seat_s,
            fig_u.seat_pos_yaw.y + base_local.y,
            fig_u.seat_pos_yaw.z - base_local.x * seat_s + base_local.z * seat_c,
        );
        return anchor + camera.right.xyz * (pos.x * sx) + camera.up.xyz * (pos.y * sy);
    }
    let sx = bitcast<f32>(fig_u.flags.z);
    let sy = fig_u.part_pos_scale.w;
    let scaled = vec3<f32>(pos.x * sx, pos.y * sy, pos.z);
    let local = fig_u.part_pos_scale.xyz + quat_rotate(scaled, fig_u.part_quat);
    let c = cos(fig_u.seat_pos_yaw.w);
    let s = sin(fig_u.seat_pos_yaw.w);
    return vec3<f32>(
        fig_u.seat_pos_yaw.x + local.x * c + local.z * s,
        fig_u.seat_pos_yaw.y + local.y,
        fig_u.seat_pos_yaw.z - local.x * s + local.z * c,
    );
}

@vertex
fn vs_figure(v: StaticVertexIn) -> FigureVertexOut {
    let wp = figure_world(v.pos);
    let c = cos(fig_u.seat_pos_yaw.w);
    let s = sin(fig_u.seat_pos_yaw.w);
    let rn = quat_rotate(v.normal, fig_u.part_quat);
    let wn = normalize(vec3<f32>(rn.x * c + rn.z * s, rn.y, -rn.x * s + rn.z * c));
    var out: FigureVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(wp, 1.0);
    out.world_pos = wp;
    out.world_normal = wn;
    out.uv = v.uv;
    out.color = v.color;
    out.local_pos = v.pos;
    return out;
}

@vertex
fn vs_shadow_figure(v: StaticVertexIn) -> @builtin(position) vec4<f32> {
    return lighting.light_view_proj * vec4<f32>(figure_world(v.pos), 1.0);
}

@fragment
fn fs_figure(in: FigureVertexOut) -> @location(0) vec4<f32> {
    let kind = fig_u.flags.x;
    if kind == 6u {
        let c = textureSample(fig_tex, fig_sampler, in.uv);
        if c.a < 0.02 {
            discard;
        }
        return c;
    }
    if kind == 5u {
        let pic = textureSample(fig_tex, fig_sampler, in.uv).rgb;
        let dim = select(0.55, 1.0, fig_u.flags.w != 0u);
        return vec4<f32>(pic * dim, 1.0);
    }

    var albedo = in.color.rgb * fig_u.color_tint.rgb;
    if kind == 1u {
        albedo = textureSample(fig_tex, fig_sampler, in.uv).rgb * vec3<f32>(0.42, 0.42, 0.42);
    } else if kind == 3u || kind == 4u {
        let green = bitcast<f32>(fig_u.flags.y);
        let lum = dot(albedo, vec3<f32>(0.333));
        var skin = vec3<f32>(0.09, 0.42, 0.07) * (0.35 + 0.75 * lum);
        if kind == 3u && green > 0.35 {
            let k = in.local_pos.y / 0.36 * fig_u.part_pos_scale.w;
            let y = (fract(k) - 0.5) * 2.0;
            let ang = atan2(in.local_pos.z, in.local_pos.x);
            let x = abs(glsl_mod(ang + glsl_mod(floor(k), 2.0) * 1.5708, 3.14159) - 1.5708) / 1.05;
            let r = length(vec2<f32>(x, y / 0.8));
            let muscle = 1.0 - smoothstep(0.80, 0.88, r);
            let edge = 1.0 - smoothstep(0.98, 1.06, r);
            let pink = vec3<f32>(0.86, 0.3, 0.33);
            skin = mix(skin, mix(vec3<f32>(0.02, 0.09, 0.02), pink, muscle), edge * smoothstep(0.35, 0.9, green));
        }
        albedo = mix(albedo, skin, green);
    } else if kind == 2u {
        let weave = 0.92 + 0.08 * sin(in.uv.x * 160.0 + in.uv.y * 160.0);
        albedo *= weave;
    }

    let n = normalize(in.world_normal);
    let l = normalize(lighting.sun_dir.xyz);
    let sh = sample_shadow(in.world_pos);
    let diff = max(dot(n, l), 0.0) * lighting.sun_dir.w * sh;
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    var out_col = albedo * (hemi + diff * lighting.sun_color.rgb) * select(0.55, 1.0, fig_u.flags.w != 0u);

    // Porcelain glaze on body/arms/head.
    if kind == 0u || kind == 3u || kind == 4u {
        out_col *= 1.25;
        let most = max(out_col.r, max(out_col.g, out_col.b));
        let kept = select(0.4 + 0.46 * (1.0 - exp(-(most - 0.4) / 0.9)), most, most < 0.4);
        out_col *= kept / max(most, 1e-4);
        let view_dir = normalize(camera.eye.xyz - in.world_pos);
        let facing = clamp(dot(view_dir, n), 0.0, 1.0);
        let mirror = 0.06 + 0.45 * pow(1.0 - facing, 5.0);
        let origin = (in.world_pos - vec3<f32>(0.0, lighting.outside.w, 0.0)) / lighting.sky_low.w;
        out_col = out_col * (1.0 - mirror) + gleam_room(origin, reflect(-view_dir, n), 0.04) * mirror;
    }
    return vec4<f32>(out_col, 1.0);
}

// ---- Holograms (cone of light + rising scanlines) ----

struct HoloUniform {
    pos_yaw: vec4<f32>,
    size_foot: vec4<f32>,   // w, h, foot, power
    uv_box: vec4<f32>,      // l, t, r, b
    params: vec4<f32>,      // light, time, plain (0/1), layer (-1 = standalone tex)
}

@group(1) @binding(0) var holo_tex: texture_2d<f32>;
@group(1) @binding(1) var holo_sampler: sampler;
@group(2) @binding(0) var<uniform> holo_u: HoloUniform;

struct HoloVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
}

@vertex
fn vs_hologram(@builtin(vertex_index) idx: u32) -> HoloVertexOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-0.5, 0.0), vec2<f32>(0.5, 0.0), vec2<f32>(0.5, 1.0),
        vec2<f32>(-0.5, 0.0), vec2<f32>(0.5, 1.0), vec2<f32>(-0.5, 1.0),
    );
    let c = corners[idx];
    let local = vec3<f32>(c.x * holo_u.size_foot.x, c.y * holo_u.size_foot.y, 0.0);
    let cy = cos(holo_u.pos_yaw.w);
    let sy = sin(holo_u.pos_yaw.w);
    let wp = vec3<f32>(
        holo_u.pos_yaw.x + local.x * cy + local.z * sy,
        holo_u.pos_yaw.y + local.y,
        holo_u.pos_yaw.z - local.x * sy + local.z * cy,
    );
    var out: HoloVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(wp, 1.0);
    out.uv = vec2<f32>(c.x + 0.5, c.y);
    return out;
}

@fragment
fn fs_hologram(in: HoloVertexOut) -> @location(0) vec4<f32> {
    let foot = holo_u.size_foot.z;
    let power = holo_u.size_foot.w;
    let light = holo_u.params.x;
    let time = holo_u.params.y;
    let plain = holo_u.params.z > 0.5;
    let y = (in.uv.y - foot) / max(0.01, 1.0 - foot);
    let tint = vec3<f32>(0.25, 0.75, 1.0);
    if plain {
        if y < 0.0 {
            discard;
        }
        let u = mix(holo_u.uv_box.xy, holo_u.uv_box.zw, vec2<f32>(in.uv.x, 1.0 - y));
        let col = textureSampleLevel(holo_tex, holo_sampler, u, 0.0).rgb;
        return vec4<f32>(col, power * light * 0.94);
    }
    if y < 0.0 {
        let up = in.uv.y / max(foot, 0.01);
        let side = abs(in.uv.x - 0.5) / mix(0.22, 0.48, up);
        let a = power * mix(0.5, 0.16, up) * smoothstep(1.0, 0.55, side) * light;
        return vec4<f32>(tint, a);
    }
    let edge = power * 1.12 - y;
    let slip = (1.0 - power) * 0.05 * sin(y * 40.0 + time * 9.0);
    let sample_uv = mix(holo_u.uv_box.xy, holo_u.uv_box.zw, vec2<f32>(clamp(in.uv.x + slip, 0.0, 1.0), 1.0 - y));
    var art = textureSampleLevel(holo_tex, holo_sampler, sample_uv, 0.0).rgb;
    let scan = 1.08 - 0.16 * (0.5 + 0.5 * sin(y * 46.0 * 6.2832 - time * 1.5));
    let rim = min(in.uv.x, 1.0 - in.uv.x) * 1.4;
    let ends = min(y, 1.0 - y);
    art = mix(art, tint * dot(art, vec3<f32>(0.3, 0.6, 0.1)) * 1.5, 0.16) * scan;
    art += tint * (0.25 * smoothstep(0.06, 0.0, min(rim, ends)) + 0.9 * (1.0 - power) * smoothstep(0.08, 0.0, edge));
    let a = 0.94 * light * smoothstep(0.0, 0.03, edge) * smoothstep(0.0, 0.07, rim) * smoothstep(0.0, 0.07, ends);
    return vec4<f32>(art, a);
}

// ---- Papers, Scraps, Notes ----

struct PaperUniform {
    pos_scale: vec4<f32>,
    quat: vec4<f32>,
    tint_alpha: vec4<f32>,
}

@group(1) @binding(0) var paper_tex: texture_2d<f32>;
@group(1) @binding(1) var paper_sampler: sampler;
@group(2) @binding(0) var<uniform> paper_u: PaperUniform;

struct PaperVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec4<f32>,
}

@vertex
fn vs_paper(v: StaticVertexIn) -> PaperVertexOut {
    let wp = paper_u.pos_scale.xyz + quat_rotate(v.pos * paper_u.pos_scale.w, paper_u.quat);
    var out: PaperVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(wp, 1.0);
    out.world_pos = wp;
    out.world_normal = normalize(quat_rotate(v.normal, paper_u.quat));
    out.uv = v.uv;
    out.color = v.color;
    return out;
}

@fragment
fn fs_paper(in: PaperVertexOut) -> @location(0) vec4<f32> {
    if paper_u.tint_alpha.a < 0.99 {
        return paper_u.tint_alpha;
    }
    let tex = textureSample(paper_tex, paper_sampler, in.uv);
    let n = normalize(in.world_normal);
    let l = normalize(lighting.sun_dir.xyz);
    let diff = max(dot(n, l), 0.0) * lighting.sun_dir.w * sample_shadow(in.world_pos);
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    return vec4<f32>(tex.rgb * in.color.rgb * (hemi + diff * lighting.sun_color.rgb), tex.a);
}

// ---- 3D Voxel Card Sprites ----

struct SpriteVertexIn {
    @location(0) pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) shade: f32,
}

struct SpriteUniform {
    anchor_yaw: vec4<f32>,
    scale_opacity: vec4<f32>, // scale_x, scale_y, scale_z, opacity
    offset: vec4<f32>,        // ox, oy, 0, 0
}

@group(1) @binding(0) var sprite_tex: texture_2d<f32>;
@group(1) @binding(1) var sprite_sampler: sampler;
@group(2) @binding(0) var<uniform> sprite_u: SpriteUniform;

struct SpriteVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) shade: f32,
}

fn sprite_world(pos: vec3<f32>) -> vec3<f32> {
    let lx = pos.x * sprite_u.scale_opacity.x + sprite_u.offset.x;
    let ly = pos.y * sprite_u.scale_opacity.y + sprite_u.offset.y;
    let lz = pos.z * sprite_u.scale_opacity.z;
    let c = cos(sprite_u.anchor_yaw.w);
    let s = sin(sprite_u.anchor_yaw.w);
    return vec3<f32>(
        sprite_u.anchor_yaw.x + lx * c + lz * s,
        sprite_u.anchor_yaw.y + ly,
        sprite_u.anchor_yaw.z - lx * s + lz * c,
    );
}

@vertex
fn vs_sprite(v: SpriteVertexIn) -> SpriteVertexOut {
    var out: SpriteVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(sprite_world(v.pos), 1.0);
    out.uv = v.uv;
    out.shade = v.shade;
    return out;
}

@vertex
fn vs_shadow_sprite(v: SpriteVertexIn) -> @builtin(position) vec4<f32> {
    return lighting.light_view_proj * vec4<f32>(sprite_world(v.pos), 1.0);
}

@fragment
fn fs_sprite(in: SpriteVertexOut) -> @location(0) vec4<f32> {
    let c = textureSample(sprite_tex, sprite_sampler, in.uv).rgb;
    return vec4<f32>(c * in.shade, sprite_u.scale_opacity.w);
}

// ---- Background Replay Tables ----

struct BgInstanceIn {
    @location(4) pos_scale: vec4<f32>,
    @location(5) quat: vec4<f32>,
    @location(6) color: vec4<f32>,
}

struct BgVertexOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_normal: vec3<f32>,
    @location(1) color: vec4<f32>,
}

@vertex
fn vs_bg_static(v: StaticVertexIn) -> BgVertexOut {
    var out: BgVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(v.pos, 1.0);
    out.world_normal = normalize(v.normal);
    out.color = v.color;
    return out;
}

@vertex
fn vs_bg_card(v: StaticVertexIn, inst: BgInstanceIn) -> BgVertexOut {
    let wp = inst.pos_scale.xyz + quat_rotate(v.pos * inst.pos_scale.w, inst.quat);
    var out: BgVertexOut;
    out.clip_pos = camera.view_proj * vec4<f32>(wp, 1.0);
    out.world_normal = normalize(quat_rotate(v.normal, inst.quat));
    out.color = inst.color;
    return out;
}

@fragment
fn fs_bg(in: BgVertexOut) -> @location(0) vec4<f32> {
    let n = normalize(in.world_normal);
    let l = normalize(lighting.sun_dir.xyz);
    let diff = max(dot(n, l), 0.0) * lighting.sun_dir.w * 0.65;
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    return vec4<f32>(in.color.rgb * (hemi + diff * lighting.sun_color.rgb), 1.0);
}
