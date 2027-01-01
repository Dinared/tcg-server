struct CameraUniform {
    view_proj: mat4x4<f32>,
    eye: vec4<f32>,
    right: vec4<f32>,
    up: vec4<f32>,
}

@group(0) @binding(0) var<uniform> camera: CameraUniform;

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
