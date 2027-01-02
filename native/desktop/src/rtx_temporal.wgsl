struct RtUniform {
    inv_view_proj: mat4x4<f32>,
    prev_view_proj: mat4x4<f32>,
    eye_frame: vec4<f32>,
    dims: vec4<f32>,
    half_dims: vec4<f32>,
    flags: vec4<u32>,
}

@group(0) @binding(0) var<uniform> t_rt_u: RtUniform;
@group(0) @binding(1) var t_raw_direct: texture_2d<f32>;
@group(0) @binding(2) var t_raw_gi: texture_2d<f32>;
@group(0) @binding(3) var t_raw_refl: texture_2d<f32>;
@group(0) @binding(4) var t_prev_direct: texture_2d<f32>;
@group(0) @binding(5) var t_prev_gi: texture_2d<f32>;
@group(0) @binding(6) var t_prev_refl: texture_2d<f32>;
@group(0) @binding(7) var t_prev_dn: texture_2d<f32>;
@group(0) @binding(8) var t_g_normal_msaa: texture_multisampled_2d<f32>;
@group(0) @binding(9) var t_g_depth_msaa: texture_depth_multisampled_2d;

@group(1) @binding(0) var t_out_direct: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var t_out_gi: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var t_out_refl: texture_storage_2d<rgba16float, write>;
@group(1) @binding(3) var t_out_dn: texture_storage_2d<rgba32float, write>;

fn reconstruct_world_pos(at: vec2<i32>, depth: f32, dims: vec4<f32>, inv_vp: mat4x4<f32>) -> vec3<f32> {
    let uv = (vec2<f32>(at) + 0.5) * dims.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let h = inv_vp * vec4<f32>(ndc, depth, 1.0);
    return h.xyz / max(abs(h.w), 1e-5) * sign(select(1.0, h.w, h.w != 0.0));
}

fn front_sample_temporal(at: vec2<i32>) -> vec2<f32> {
    var best_s = 0.0;
    var best_d = textureLoad(t_g_depth_msaa, at, 0);
    for (var s = 1; s < 4; s++) {
        let ds = textureLoad(t_g_depth_msaa, at, s);
        if ds < best_d {
            best_d = ds;
            best_s = f32(s);
        }
    }
    return vec2<f32>(best_s, best_d);
}

fn linear_depth_from_ndc(d: f32) -> f32 {
    let near = 0.1;
    let far = 80.0;
    return (near * far) / max(far - d * (far - near), 1e-4);
}

@compute @workgroup_size(8, 8, 1)
fn cs_rt_temporal(@builtin(global_invocation_id) gid: vec3<u32>) {
    let hw = i32(t_rt_u.half_dims.x);
    let hh = i32(t_rt_u.half_dims.y);
    if i32(gid.x) >= hw || i32(gid.y) >= hh {
        return;
    }
    let at = vec2<i32>(gid.xy);
    let full_max = vec2<i32>(i32(t_rt_u.dims.x) - 1, i32(t_rt_u.dims.y) - 1);
    let full_at = min(at * 2, full_max);
    let sd = front_sample_temporal(full_at);
    let s_idx = i32(sd.x);
    let depth = sd.y;
    let cur_d = textureLoad(t_raw_direct, at, 0);
    let cur_g = textureLoad(t_raw_gi, at, 0);
    let cur_r = textureLoad(t_raw_refl, at, 0);
    if depth >= 0.99999 {
        textureStore(t_out_direct, at, vec4<f32>(cur_d.rgb, 1.0));
        textureStore(t_out_gi, at, cur_g);
        textureStore(t_out_refl, at, cur_r);
        textureStore(t_out_dn, at, vec4<f32>(0.0, 1.0, 0.0, 1.0));
        return;
    }

    let n = normalize(textureLoad(t_g_normal_msaa, full_at, s_idx).xyz);
    let lin_z = linear_depth_from_ndc(depth);
    textureStore(t_out_dn, at, vec4<f32>(n, depth));

    if t_rt_u.flags.x != 0u {
        textureStore(t_out_direct, at, vec4<f32>(cur_d.rgb, 1.0));
        textureStore(t_out_gi, at, cur_g);
        textureStore(t_out_refl, at, cur_r);
        return;
    }

    let world_pos = reconstruct_world_pos(full_at, depth, t_rt_u.dims, t_rt_u.inv_view_proj);
    let prev_clip = t_rt_u.prev_view_proj * vec4<f32>(world_pos, 1.0);
    if prev_clip.w <= 1e-4 {
        textureStore(t_out_direct, at, vec4<f32>(cur_d.rgb, 1.0));
        textureStore(t_out_gi, at, cur_g);
        textureStore(t_out_refl, at, cur_r);
        return;
    }
    let prev_ndc = prev_clip.xy / prev_clip.w;
    let prev_uv = vec2<f32>(prev_ndc.x * 0.5 + 0.5, 0.5 - prev_ndc.y * 0.5);
    if prev_uv.x < 0.0 || prev_uv.y < 0.0 || prev_uv.x > 1.0 || prev_uv.y > 1.0 {
        textureStore(t_out_direct, at, vec4<f32>(cur_d.rgb, 1.0));
        textureStore(t_out_gi, at, cur_g);
        textureStore(t_out_refl, at, cur_r);
        return;
    }

    let prev_f = prev_uv * t_rt_u.half_dims.xy - 0.5;
    let p0 = vec2<i32>(floor(prev_f));
    let frac = prev_f - vec2<f32>(p0);

    var prev_d_acc = vec3<f32>(0.0);
    var prev_len_acc = 0.0;
    var prev_g_acc = vec4<f32>(0.0);
    var prev_r_acc = vec3<f32>(0.0);
    var valid_w = 0.0;
    var valid_r_w = 0.0;

    for (var dy = 0; dy <= 1; dy++) {
        for (var dx = 0; dx <= 1; dx++) {
            let p = p0 + vec2<i32>(dx, dy);
            if p.x < 0 || p.y < 0 || p.x >= hw || p.y >= hh {
                continue;
            }
            let prev_dn = textureLoad(t_prev_dn, p, 0);
            if prev_dn.w >= 0.99999 {
                continue;
            }
            let prev_z = linear_depth_from_ndc(prev_dn.w);
            let z_err = abs(prev_z - lin_z) / max(lin_z, 0.1);
            let n_dot = dot(prev_dn.xyz, n);
            if z_err < 0.08 && n_dot > 0.88 {
                let bw = select(1.0 - frac.x, frac.x, dx == 1) * select(1.0 - frac.y, frac.y, dy == 1);
                if bw > 0.0 {
                    let pd = textureLoad(t_prev_direct, p, 0);
                    prev_d_acc += pd.rgb * bw;
                    prev_len_acc += pd.a * bw;
                    prev_g_acc += textureLoad(t_prev_gi, p, 0) * bw;
                    valid_w += bw;

                    let pr = textureLoad(t_prev_refl, p, 0);
                    if cur_r.a > 0.5 && pr.a > 0.5 {
                        prev_r_acc += pr.rgb * bw;
                        valid_r_w += bw;
                    }
                }
            }
        }
    }

    if valid_w <= 1e-4 {
        textureStore(t_out_direct, at, vec4<f32>(cur_d.rgb, 1.0));
        textureStore(t_out_gi, at, cur_g);
        textureStore(t_out_refl, at, cur_r);
        return;
    }

    let inv_w = 1.0 / valid_w;
    let prev_d = prev_d_acc * inv_w;
    let prev_len = clamp(prev_len_acc * inv_w, 1.0, 24.0);
    let prev_g = prev_g_acc * inv_w;
    let prev_r = select(cur_r.rgb, prev_r_acc / max(valid_r_w, 1e-4), valid_r_w > 1e-4);

    let new_len = min(prev_len + 1.0, 24.0);
    let alpha_d = max(1.0 / min(new_len, 16.0), 0.0625);
    let alpha_g = max(1.0 / new_len, 0.04);
    let alpha_r = max(1.0 / min(new_len, 12.0), 0.08);

    let out_d = mix(prev_d, cur_d.rgb, alpha_d);
    let out_g = mix(prev_g.rgb, cur_g.rgb, alpha_g);
    let out_ao = mix(prev_g.a, cur_g.a, alpha_g);
    let out_r = mix(prev_r, cur_r.rgb, alpha_r);
    textureStore(t_out_direct, at, vec4<f32>(out_d, new_len));
    textureStore(t_out_gi, at, vec4<f32>(out_g, out_ao));
    textureStore(t_out_refl, at, vec4<f32>(out_r, cur_r.a));
}
