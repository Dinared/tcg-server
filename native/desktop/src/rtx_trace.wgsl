enable wgpu_ray_query;

const PI: f32 = 3.14159265;
const INV_PI: f32 = 0.31830989;

const MASK_CASTER: u32 = 0x01u;
const MASK_WINDOW_WALL: u32 = 0x02u;
const MASK_FLOOR_LAMP: u32 = 0x04u;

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

struct RtInstanceInfo {
    albedo_rough: vec4<f32>,
    emissive_hint: vec4<f32>,
}

@group(0) @binding(0) var<uniform> rt_u: RtUniform;
@group(0) @binding(1) var<uniform> lighting: LightingUniform;
@group(0) @binding(2) var<storage, read> rt_instances: array<RtInstanceInfo>;
@group(0) @binding(3) var tlas: acceleration_structure;
@group(0) @binding(4) var g_albedo_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(5) var g_normal_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(6) var g_emissive_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(7) var g_depth_msaa: texture_depth_multisampled_2d;

@group(1) @binding(0) var out_direct: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var out_gi: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var out_refl: texture_storage_2d<rgba16float, write>;

fn hash_u32(x_in: u32) -> u32 {
    var x = x_in;
    x = ((x >> 16u) ^ x) * 0x45d9f3bu;
    x = ((x >> 16u) ^ x) * 0x45d9f3bu;
    x = (x >> 16u) ^ x;
    return x;
}

fn rand01(seed: u32) -> f32 {
    return f32(hash_u32(seed) & 0x00ffffffu) / 16777216.0;
}

fn build_basis(n: vec3<f32>) -> mat3x3<f32> {
    let up = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(n.y) < 0.9);
    let t = normalize(cross(up, n));
    let b = cross(n, t);
    return mat3x3<f32>(t, b, n);
}

fn sample_disk(u1: f32, u2: f32) -> vec2<f32> {
    let r = sqrt(clamp(u1, 0.0, 1.0));
    let phi = 6.2831853 * u2;
    return vec2<f32>(r * cos(phi), r * sin(phi));
}

fn sample_cosine_hemisphere(n: vec3<f32>, u1: f32, u2: f32) -> vec3<f32> {
    let d = sample_disk(u1, u2);
    let z = sqrt(max(1.0 - u1, 0.0));
    let basis = build_basis(n);
    return normalize(basis * vec3<f32>(d.x, d.y, z));
}

fn sample_cone(dir: vec3<f32>, radius: f32, u1: f32, u2: f32) -> vec3<f32> {
    let d = sample_disk(u1, u2) * radius;
    let basis = build_basis(dir);
    return normalize(basis * vec3<f32>(d.x, d.y, 1.0));
}

fn reconstruct_world_pos(at: vec2<i32>, depth: f32, dims: vec4<f32>, inv_vp: mat4x4<f32>) -> vec3<f32> {
    let uv = (vec2<f32>(at) + 0.5) * dims.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let h = inv_vp * vec4<f32>(ndc, depth, 1.0);
    return h.xyz / max(abs(h.w), 1e-5) * sign(select(1.0, h.w, h.w != 0.0));
}

fn eval_rt_sky(dir: vec3<f32>) -> vec3<f32> {
    let t = smoothstep(-0.15, 0.65, dir.y);
    var sky = mix(lighting.sky_low.rgb, lighting.sky_high.rgb, t);
    if lighting.sun_dir.w > 0.001 {
        let sun_dot = max(dot(dir, normalize(lighting.sun_dir.xyz)), 0.0);
        sky += lighting.sun_color.rgb * (pow(sun_dot, 256.0) * 8.0 * lighting.sun_color.w);
    }
    return sky;
}

fn trace_occluded(origin: vec3<f32>, dir: vec3<f32>, tmin: f32, tmax: f32, mask: u32) -> bool {
    var rq: ray_query;
    var desc: RayDesc;
    desc.flags = RAY_FLAG_TERMINATE_ON_FIRST_HIT | RAY_FLAG_FORCE_OPAQUE;
    desc.cull_mask = mask;
    desc.tmin = tmin;
    desc.tmax = tmax;
    desc.origin = origin;
    desc.dir = dir;
    rayQueryInitialize(&rq, tlas, desc);
    while (rayQueryProceed(&rq)) {}
    let hit = rayQueryGetCommittedIntersection(&rq);
    return hit.kind == RAY_QUERY_INTERSECTION_TRIANGLE;
}

fn trace_closest(origin: vec3<f32>, dir: vec3<f32>, tmin: f32, tmax: f32, mask: u32) -> RayIntersection {
    var rq: ray_query;
    var desc: RayDesc;
    desc.flags = RAY_FLAG_FORCE_OPAQUE;
    desc.cull_mask = mask;
    desc.tmin = tmin;
    desc.tmax = tmax;
    desc.origin = origin;
    desc.dir = dir;
    rayQueryInitialize(&rq, tlas, desc);
    while (rayQueryProceed(&rq)) {}
    return rayQueryGetCommittedIntersection(&rq);
}

fn estimate_hit_normal(hit_pos: vec3<f32>, ray_dir: vec3<f32>, hint: f32) -> vec3<f32> {
    if hint > 2.5 {
        return vec3<f32>(0.0, -1.0, 0.0);
    }
    if hint > 1.5 {
        let ax = abs(hit_pos.x);
        let az = abs(hit_pos.z);
        if ax > az {
            return vec3<f32>(-sign(hit_pos.x), 0.0, 0.0);
        }
        return vec3<f32>(0.0, 0.0, -sign(hit_pos.z));
    }
    if hint > 0.5 {
        return vec3<f32>(0.0, 1.0, 0.0);
    }
    return -ray_dir;
}

fn shade_secondary_hit(hit_pos: vec3<f32>, ray_dir: vec3<f32>, inst_idx: u32) -> vec3<f32> {
    let info = rt_instances[inst_idx];
    let albedo = info.albedo_rough.rgb;
    let emissive = info.emissive_hint.rgb;
    let hn = estimate_hit_normal(hit_pos, ray_dir, info.emissive_hint.w);
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * hn.y);
    var irrad = hemi * 0.65;

    if lighting.sun_dir.w > 0.001 {
        let l = normalize(lighting.sun_dir.xyz);
        let ndl = max(dot(hn, l), 0.0);
        if ndl > 0.0 {
            let blocked = trace_occluded(hit_pos + hn * 0.04, l, 0.02, 180.0, MASK_CASTER | MASK_WINDOW_WALL);
            if !blocked {
                irrad += lighting.sun_color.rgb * (lighting.sun_dir.w * ndl);
            }
        }
    }

    for (var i = 0; i < 6; i++) {
        let sp = lighting.spots[i];
        if sp.pos_intensity.w <= 0.001 {
            continue;
        }
        let to_l = sp.pos_intensity.xyz - hit_pos;
        let dist = max(length(to_l), 0.1);
        let l = to_l / dist;
        let ndl = max(dot(hn, l), 0.0);
        let angle_cos = dot(-l, sp.dir_decay.xyz);
        let spot_att = smoothstep(sp.color_cos_out.w, sp.params.x, angle_cos);
        if ndl > 0.0 && spot_att > 0.0 {
            let dist_att = 1.0 / max(pow(dist, sp.dir_decay.w), 0.05);
            irrad += sp.color_cos_out.rgb * (sp.pos_intensity.w * spot_att * dist_att * ndl);
        }
    }

    return albedo * (irrad * INV_PI) + emissive;
}

fn front_sample(at: vec2<i32>) -> vec2<f32> {
    var best_s = 0.0;
    var best_d = textureLoad(g_depth_msaa, at, 0);
    for (var s = 1; s < 4; s++) {
        let ds = textureLoad(g_depth_msaa, at, s);
        if ds < best_d {
            best_d = ds;
            best_s = f32(s);
        }
    }
    return vec2<f32>(best_s, best_d);
}

@compute @workgroup_size(8, 8, 1)
fn cs_rt_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w = u32(rt_u.dims.x);
    let h = u32(rt_u.dims.y);
    if gid.x >= w || gid.y >= h {
        return;
    }
    let at = vec2<i32>(gid.xy);
    let sd = front_sample(at);
    let s_idx = i32(sd.x);
    let depth = sd.y;
    if depth >= 0.99999 {
        textureStore(out_direct, at, vec4<f32>(0.0));
        textureStore(out_gi, at, vec4<f32>(0.0, 0.0, 0.0, 1.0));
        textureStore(out_refl, at, vec4<f32>(0.0));
        return;
    }

    let n_rough = textureLoad(g_normal_msaa, at, s_idx);
    let em_kind = textureLoad(g_emissive_msaa, at, s_idx);
    let mat_kind = i32(round(em_kind.a));
    if mat_kind == 5 {
        textureStore(out_direct, at, vec4<f32>(0.0));
        textureStore(out_gi, at, vec4<f32>(0.0, 0.0, 0.0, 1.0));
        textureStore(out_refl, at, vec4<f32>(0.0));
        return;
    }

    let n = normalize(n_rough.xyz);
    let roughness = clamp(n_rough.w, 0.02, 1.0);
    let world_pos = reconstruct_world_pos(at, depth, rt_u.dims, rt_u.inv_view_proj);
    let view_dir = normalize(rt_u.eye_frame.xyz - world_pos);
    let origin = world_pos + n * 0.025;

    let base_seed = hash_u32(gid.x * 1973u + gid.y * 9277u + rt_u.flags.y * 26699u + 1u);

    // 1. Direct sun lighting with 2-sample soft cone area shadows.
    var direct = vec3<f32>(0.0);
    if lighting.sun_dir.w > 0.001 {
        let sun_l = normalize(lighting.sun_dir.xyz);
        let ndl = max(dot(n, sun_l), 0.0);
        if ndl > 0.0 {
            var sun_vis = 0.0;
            for (var si = 0u; si < 2u; si++) {
                let u1 = rand01(base_seed + si * 31u + 3u);
                let u2 = rand01(base_seed + si * 31u + 7u);
                let ray_l = sample_cone(sun_l, 0.038, u1, u2);
                if dot(n, ray_l) > 0.0 {
                    let blocked = trace_occluded(origin, ray_l, 0.015, 180.0, MASK_CASTER | MASK_WINDOW_WALL);
                    sun_vis += select(1.0, 0.0, blocked);
                }
            }
            direct += lighting.sun_color.rgb * (lighting.sun_dir.w * ndl * sun_vis * 0.5);
        }
    }

    // 2. 6 Window (day) / Ceiling-lamp (night) area spotlights with ray-traced soft shadows.
    for (var i = 0; i < 6; i++) {
        let sp = lighting.spots[i];
        if sp.pos_intensity.w <= 0.001 {
            continue;
        }
        let to_center = sp.pos_intensity.xyz - world_pos;
        let dist_c = max(length(to_center), 0.05);
        let l_c = to_center / dist_c;
        let ndl = max(dot(n, l_c), 0.0);
        let angle_cos = dot(-l_c, sp.dir_decay.xyz);
        let spot_att = smoothstep(sp.color_cos_out.w, sp.params.x, angle_cos);
        if ndl > 0.0 && spot_att > 0.0 {
            let u1 = rand01(base_seed + u32(i) * 47u + 19u);
            let u2 = rand01(base_seed + u32(i) * 47u + 23u);
            let d2 = sample_disk(u1, u2);
            var target_pos = sp.pos_intensity.xyz;
            if sp.dir_decay.w > 1.5 {
                target_pos += vec3<f32>(d2.x * 0.85, 0.0, d2.y * 0.85);
            } else {
                target_pos += vec3<f32>(0.0, d2.x * 1.1, d2.y * 1.4);
            }
            let to_l = target_pos - origin;
            let dist = max(length(to_l), 0.05);
            let ray_l = to_l / dist;
            let blocked = trace_occluded(origin, ray_l, 0.015, max(dist - 0.15, 0.05), MASK_CASTER);
            if !blocked {
                let dist_att = 1.0 / max(pow(dist_c, sp.dir_decay.w), 0.01);
                direct += sp.color_cos_out.rgb * (sp.pos_intensity.w * spot_att * dist_att * ndl);
            }
        }
    }
    direct *= INV_PI;

    // 3. 1-Bounce Indirect Diffuse GI + 3D RTAO (2 stratified cosine-weighted hemisphere rays).
    var bounce_sum = vec3<f32>(0.0);
    var ao_sum = 0.0;
    let phi_off = rand01(base_seed + 101u);
    for (var bi = 0u; bi < 2u; bi++) {
        let u1 = fract(rand01(base_seed + bi * 59u + 107u) + f32(bi) * 0.5);
        let u2 = fract(phi_off + f32(bi) * 0.5 + rand01(base_seed + bi * 59u + 113u) * 0.25);
        let dir = sample_cosine_hemisphere(n, u1, u2);
        let hit = trace_closest(origin, dir, 0.02, 45.0, MASK_CASTER | MASK_FLOOR_LAMP);
        if hit.kind == RAY_QUERY_INTERSECTION_TRIANGLE {
            let hit_pos = origin + dir * hit.t;
            bounce_sum += shade_secondary_hit(hit_pos, dir, hit.instance_custom_data);
            ao_sum += smoothstep(0.05, 1.8, hit.t);
        } else {
            bounce_sum += eval_rt_sky(dir);
            ao_sum += 1.0;
        }
    }
    let ao = clamp(ao_sum * 0.5, 0.0, 1.0);
    let hemi = mix(lighting.hemi_ground.rgb, lighting.hemi_sky.rgb, 0.5 + 0.5 * n.y);
    let gi = min(bounce_sum * 0.5, vec3<f32>(12.0)) * 0.85 + hemi * (0.28 * ao * INV_PI);

    // 4. Ray-traced glossy reflections for table wood (1), porcelain (2), and dice (3).
    var refl = vec3<f32>(0.0);
    if mat_kind == 1 || mat_kind == 2 || mat_kind == 3 {
        let base_r = reflect(-view_dir, n);
        let u1 = rand01(base_seed + 211u);
        let u2 = rand01(base_seed + 223u);
        let r_dir = sample_cone(base_r, roughness * 0.25, u1, u2);
        let safe_r = select(base_r, r_dir, dot(n, r_dir) > 0.0);
        let hit = trace_closest(origin, safe_r, 0.02, 60.0, MASK_CASTER | MASK_FLOOR_LAMP);
        if hit.kind == RAY_QUERY_INTERSECTION_TRIANGLE {
            let hit_pos = origin + safe_r * hit.t;
            refl = min(shade_secondary_hit(hit_pos, safe_r, hit.instance_custom_data), vec3<f32>(18.0));
        } else {
            refl = min(eval_rt_sky(safe_r), vec3<f32>(18.0));
        }
    }

    textureStore(out_direct, at, vec4<f32>(direct, 1.0));
    textureStore(out_gi, at, vec4<f32>(gi, ao));
    textureStore(out_refl, at, vec4<f32>(refl, 1.0));
}
