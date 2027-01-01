struct CameraUniform {
    view_proj: mat4x4<f32>,
    eye: vec4<f32>,
}

@group(0) @binding(0) var<uniform> camera: CameraUniform;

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
        // Warm procedural wood grain.
        let grain = 0.5 + 0.5 * sin(in.world_pos.z * 11.0 + sin(in.world_pos.x * 1.6) * 2.2);
        let fine = 0.5 + 0.5 * sin(in.world_pos.z * 58.0 + in.world_pos.x * 2.8);
        albedo = albedo * (0.78 + 0.24 * grain + 0.08 * fine);
    } else if in.kind == 1u {
        // Felt playmat weave and trim line.
        let edge = min(min(in.uv.x, 1.0 - in.uv.x), min(in.uv.y, 1.0 - in.uv.y));
        let weave = 0.94 + 0.06 * sin(in.world_pos.x * 42.0) * sin(in.world_pos.z * 42.0);
        albedo = albedo * weave;
        if n.y > 0.5 && edge < 0.025 {
            albedo = mix(albedo, vec3<f32>(0.92, 0.85, 0.68), 0.35);
        }
    } else if in.kind == 2u {
        // Face-up card: border, art frame, and text lines on the top face.
        if n.y > 0.5 {
            let edge_x = min(in.uv.x, 1.0 - in.uv.x);
            let edge_y = min(in.uv.y, 1.0 - in.uv.y);
            if edge_x < 0.055 || edge_y < 0.045 {
                albedo = vec3<f32>(0.16, 0.17, 0.21);
            } else if in.uv.y > 0.10 && in.uv.y < 0.50 && edge_x > 0.10 {
                let grad = 0.72 + 0.35 * (1.0 - (in.uv.y - 0.10) / 0.40);
                albedo = in.color.rgb * grad;
            } else if in.uv.y > 0.58 && in.uv.y < 0.88 && edge_x > 0.11 {
                let lines = step(0.62, fract(in.uv.y * 16.0));
                albedo = mix(vec3<f32>(0.94, 0.91, 0.83), vec3<f32>(0.42, 0.40, 0.36), lines * 0.45);
            } else {
                albedo = vec3<f32>(0.95, 0.92, 0.84);
            }
        } else {
            albedo = vec3<f32>(0.88, 0.85, 0.77);
        }
    } else {
        // Face-down card back: deep indigo with gold inner frame and central diamond.
        if n.y > 0.5 {
            let edge_x = min(in.uv.x, 1.0 - in.uv.x);
            let edge_y = min(in.uv.y, 1.0 - in.uv.y);
            let d = abs(in.uv.x - 0.5) * 1.45 + abs(in.uv.y - 0.5);
            if edge_x < 0.055 || edge_y < 0.045 {
                albedo = vec3<f32>(0.10, 0.13, 0.26);
            } else if abs(edge_x - 0.10) < 0.02 || abs(edge_y - 0.085) < 0.02 {
                albedo = vec3<f32>(0.88, 0.72, 0.34);
            } else if d < 0.24 && d > 0.19 {
                albedo = vec3<f32>(0.90, 0.74, 0.36);
            } else {
                albedo = vec3<f32>(0.15, 0.22, 0.46);
            }
        } else {
            albedo = vec3<f32>(0.22, 0.26, 0.40);
        }
    }

    let light_dir = normalize(vec3<f32>(0.32, 0.90, 0.30));
    let diffuse = max(dot(n, light_dir), 0.0);
    let hemi = 0.5 + 0.5 * n.y;
    let ambient = mix(vec3<f32>(0.16, 0.14, 0.12), vec3<f32>(0.36, 0.37, 0.42), hemi);
    let view_dir = normalize(camera.eye.xyz - in.world_pos);
    let half_vec = normalize(light_dir + view_dir);
    let spec_pow = select(18.0, 48.0, in.kind >= 2u);
    let spec_amt = select(0.06, 0.18, in.kind >= 2u);
    let spec = pow(max(dot(n, half_vec), 0.0), spec_pow) * spec_amt;
    let lit = albedo * (ambient + diffuse * vec3<f32>(0.88, 0.84, 0.76)) + vec3<f32>(spec);
    return vec4<f32>(lit, 1.0);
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
