struct SpotLight {
    pos_intensity: vec4<f32>,
    dir_decay: vec4<f32>,
    color_cos_out: vec4<f32>,
    params: vec4<f32>,
}

struct LightingUniform {
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    hemi_sky: vec4<f32>,
    hemi_ground: vec4<f32>,
    sky_high: vec4<f32>,
    sky_low: vec4<f32>,
    outside: vec4<f32>,
    gleam_windows: vec4<f32>,
    sun_view_proj: mat4x4<f32>,
    spot_view_proj: array<mat4x4<f32>, 6>,
    spots: array<SpotLight, 6>,
}

struct RtUniform {
    inv_view_proj: mat4x4<f32>,
    prev_view_proj: mat4x4<f32>,
    eye_frame: vec4<f32>,
    dims: vec4<f32>,
    flags: vec4<u32>,
}

@group(0) @binding(0) var<uniform> r_rt_u: RtUniform;
@group(0) @binding(1) var<uniform> r_lighting: LightingUniform;
@group(0) @binding(2) var r_direct: texture_2d<f32>;
@group(0) @binding(3) var r_gi: texture_2d<f32>;
@group(0) @binding(4) var r_refl: texture_2d<f32>;
@group(0) @binding(5) var r_dn: texture_2d<f32>;
@group(0) @binding(6) var r_g_albedo_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(7) var r_g_normal_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(8) var r_g_emissive_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(9) var r_g_depth_msaa: texture_depth_multisampled_2d;

struct RtFullscreenOut {
    @builtin(position) clip_pos: vec4<f32>,
}

@vertex
fn vs_rt_fullscreen(@builtin(vertex_index) idx: u32) -> RtFullscreenOut {
    var pos = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: RtFullscreenOut;
    out.clip_pos = vec4<f32>(pos[idx], 0.0, 1.0);
    return out;
}

fn hash2(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
}

fn linear_depth_from_ndc(d: f32) -> f32 {
    let near = 0.1;
    let far = 80.0;
    return (near * far) / max(far - d * (far - near), 1e-4);
}

fn reconstruct_world_pos(at: vec2<i32>, depth: f32, dims: vec4<f32>, inv_vp: mat4x4<f32>) -> vec3<f32> {
    let uv = (vec2<f32>(at) + 0.5) * dims.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let h = inv_vp * vec4<f32>(ndc, depth, 1.0);
    return h.xyz / max(abs(h.w), 1e-5) * sign(select(1.0, h.w, h.w != 0.0));
}

fn agx_default_contrast(x: vec3<f32>) -> vec3<f32> {
    let x2 = x * x;
    let x4 = x2 * x2;
    return 15.5 * x4 * x2
        - 40.14 * x4 * x
        + 31.96 * x4
        - 6.868 * x2 * x
        + 0.4298 * x2
        + 0.1191 * x
        - 0.00232;
}

fn agx_tonemap(color_in: vec3<f32>) -> vec3<f32> {
    let srgb_to_rec2020 = mat3x3<f32>(
        vec3<f32>(0.6274, 0.0691, 0.0164),
        vec3<f32>(0.3293, 0.9195, 0.0880),
        vec3<f32>(0.0433, 0.0113, 0.8956),
    );
    let rec2020_to_srgb = mat3x3<f32>(
        vec3<f32>(1.6605, -0.1246, -0.0182),
        vec3<f32>(-0.5876, 1.1329, -0.1006),
        vec3<f32>(-0.0728, -0.0083, 1.1187),
    );
    let agx_inset = mat3x3<f32>(
        vec3<f32>(0.856627153315983, 0.137318972929847, 0.11189821299995),
        vec3<f32>(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
        vec3<f32>(0.0482516061458583, 0.101439036467562, 0.811302368396859),
    );
    let agx_outset = mat3x3<f32>(
        vec3<f32>(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
        vec3<f32>(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
        vec3<f32>(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405),
    );
    var c = max(color_in, vec3<f32>(0.0));
    c = agx_inset * (srgb_to_rec2020 * c);
    c = max(c, vec3<f32>(1e-10));
    c = (log2(c) - (-12.47393)) / (4.026069 - (-12.47393));
    c = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
    c = agx_default_contrast(c);
    c = agx_outset * c;
    c = pow(max(c, vec3<f32>(0.0)), vec3<f32>(2.2));
    c = rec2020_to_srgb * c;
    return clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn find_best_irrad_px(at: vec2<i32>, sample_n: vec3<f32>, sample_z: f32, max_c: vec2<i32>) -> vec2<i32> {
    var best_px = at;
    var best_score = -1.0;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let p = clamp(at + vec2<i32>(dx, dy), vec2<i32>(0), max_c);
            let dn = textureLoad(r_dn, p, 0);
            let z_w = exp(-abs(dn.w - sample_z) / max(0.02 * sample_z, 0.002));
            let n_w = max(dot(dn.xyz, sample_n), 0.0);
            let score = z_w * n_w * n_w;
            if score > best_score {
                best_score = score;
                best_px = p;
            }
        }
    }
    return best_px;
}

@fragment
fn fs_rt_resolve(in: RtFullscreenOut) -> @location(0) vec4<f32> {
    let at = vec2<i32>(in.clip_pos.xy);
    let max_c = vec2<i32>(i32(r_rt_u.dims.x) - 1, i32(r_rt_u.dims.y) - 1);
    let c_dn = textureLoad(r_dn, at, 0);
    let dither = (hash2(in.clip_pos.xy) - 0.5) / 255.0;
    let _keep_lighting = r_lighting.sun_dir.w;

    var accum = vec3<f32>(0.0);
    for (var s = 0; s < 4; s++) {
        let depth = textureLoad(r_g_depth_msaa, at, s);
        if depth >= 0.99999 {
            accum += vec3<f32>(0.04, 0.05, 0.07);
            continue;
        }
        let alb = textureLoad(r_g_albedo_msaa, at, s).rgb;
        let n_rough = textureLoad(r_g_normal_msaa, at, s);
        let em_kind = textureLoad(r_g_emissive_msaa, at, s);
        let mat_kind = i32(round(em_kind.a));
        if mat_kind == 5 {
            accum += em_kind.rgb;
            continue;
        }

        let n = normalize(n_rough.xyz);
        let sample_z = linear_depth_from_ndc(depth);
        let z_rel = abs(sample_z - c_dn.w) / max(sample_z, 0.1);
        let n_sim = dot(n, c_dn.xyz);
        var src_px = at;
        if z_rel > 0.03 || n_sim < 0.85 {
            src_px = find_best_irrad_px(at, n, sample_z, max_c);
        }

        let lit = textureLoad(r_direct, src_px, 0).rgb + textureLoad(r_gi, src_px, 0).rgb;
        let refl = textureLoad(r_refl, src_px, 0).rgb;

        if mat_kind == 4 {
            accum += alb * (vec3<f32>(0.7) + vec3<f32>(0.1845) * lit);
            continue;
        }
        if mat_kind == 6 {
            accum += agx_tonemap(alb * lit + em_kind.rgb) + vec3<f32>(dither);
            continue;
        }

        var out_col = alb * lit + em_kind.rgb;
        if mat_kind == 1 {
            let wp = reconstruct_world_pos(at, depth, r_rt_u.dims, r_rt_u.inv_view_proj);
            let view_dir = normalize(r_rt_u.eye_frame.xyz - wp);
            let facing = clamp(dot(view_dir, n), 0.0, 1.0);
            let mirror = 0.005 + 0.35 * pow(1.0 - facing, 5.0);
            out_col = out_col * (1.0 - mirror) + refl * mirror;
        } else if mat_kind == 2 {
            out_col *= 1.25;
            let most = max(out_col.r, max(out_col.g, out_col.b));
            let kept = select(0.4 + 0.46 * (1.0 - exp(-(most - 0.4) / 0.9)), most, most < 0.4);
            out_col *= kept / max(most, 1e-4);
            let wp = reconstruct_world_pos(at, depth, r_rt_u.dims, r_rt_u.inv_view_proj);
            let view_dir = normalize(r_rt_u.eye_frame.xyz - wp);
            let facing = clamp(dot(view_dir, n), 0.0, 1.0);
            let mirror = 0.06 + 0.45 * pow(1.0 - facing, 5.0);
            out_col = out_col * (1.0 - mirror) + refl * mirror;
        } else if mat_kind == 3 {
            let wp = reconstruct_world_pos(at, depth, r_rt_u.dims, r_rt_u.inv_view_proj);
            let view_dir = normalize(r_rt_u.eye_frame.xyz - wp);
            let facing = clamp(dot(view_dir, n), 0.0, 1.0);
            let mirror = 0.04 + 0.18 * pow(1.0 - facing, 5.0);
            out_col = out_col * (1.0 - mirror) + refl * mirror;
        }
        accum += out_col;
    }

    return vec4<f32>(accum * 0.25, 1.0);
}
