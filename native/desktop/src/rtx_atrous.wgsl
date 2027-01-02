struct AtrousUniform {
    step_width: vec4<i32>,
}

struct RtUniform {
    inv_view_proj: mat4x4<f32>,
    prev_view_proj: mat4x4<f32>,
    eye_frame: vec4<f32>,
    dims: vec4<f32>,
    half_dims: vec4<f32>,
    flags: vec4<u32>,
}

@group(0) @binding(0) var<uniform> a_u: AtrousUniform;
@group(0) @binding(1) var a_in_direct: texture_2d<f32>;
@group(0) @binding(2) var a_in_gi: texture_2d<f32>;
@group(0) @binding(3) var a_in_refl: texture_2d<f32>;
@group(0) @binding(4) var a_cur_dn: texture_2d<f32>;
@group(0) @binding(5) var<uniform> a_rt_u: RtUniform;

@group(1) @binding(0) var a_out_direct: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var a_out_gi: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var a_out_refl: texture_storage_2d<rgba16float, write>;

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

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

@compute @workgroup_size(8, 8, 1)
fn cs_rt_atrous(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(a_cur_dn);
    let w = i32(dims.x);
    let h = i32(dims.y);
    if i32(gid.x) >= w || i32(gid.y) >= h {
        return;
    }
    let at = vec2<i32>(gid.xy);
    let step_w = a_u.step_width.x;
    let c_dn = textureLoad(a_cur_dn, at, 0);
    let c_d = textureLoad(a_in_direct, at, 0);
    let c_g = textureLoad(a_in_gi, at, 0);
    let c_r = textureLoad(a_in_refl, at, 0);
    if c_dn.w >= 0.99999 {
        textureStore(a_out_direct, at, c_d);
        textureStore(a_out_gi, at, c_g);
        textureStore(a_out_refl, at, c_r);
        return;
    }

    let full_max = vec2<i32>(i32(a_rt_u.dims.x) - 1, i32(a_rt_u.dims.y) - 1);
    let c_full = min(at * 2, full_max);
    let c_lin_z = linear_depth_from_ndc(c_dn.w);
    let c_wp = reconstruct_world_pos(c_full, c_dn.w, a_rt_u.dims, a_rt_u.inv_view_proj);
    let plane_sigma = max(0.025 * c_lin_z, 0.015);
    let c_luma = luma(c_d.rgb);

    var sum_d = vec3<f32>(0.0);
    var sum_g = vec4<f32>(0.0);
    var sum_r = vec3<f32>(0.0);
    var w_d_sum = 0.0;
    var w_sum = 0.0;
    var w_r_sum = 0.0;

    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let p = clamp(at + vec2<i32>(dx * step_w, dy * step_w), vec2<i32>(0), vec2<i32>(w - 1, h - 1));
            let q_dn = textureLoad(a_cur_dn, p, 0);
            if q_dn.w >= 0.99999 {
                continue;
            }
            let q_full = min(p * 2, full_max);
            let q_wp = reconstruct_world_pos(q_full, q_dn.w, a_rt_u.dims, a_rt_u.inv_view_proj);
            let plane_dist = abs(dot(q_wp - c_wp, c_dn.xyz));
            let w_plane = exp(-plane_dist / plane_sigma);
            let w_n = pow(max(dot(c_dn.xyz, q_dn.xyz), 0.0), 32.0);
            let k_w = select(select(0.0625, 0.125, dx == 0 || dy == 0), 0.25, dx == 0 && dy == 0);
            let weight = k_w * w_plane * w_n;

            let q_d = textureLoad(a_in_direct, p, 0).rgb;
            let w_luma = exp(-abs(luma(q_d) - c_luma) / 1.5);
            let w_d = weight * w_luma;
            sum_d += q_d * w_d;
            w_d_sum += w_d;

            sum_g += textureLoad(a_in_gi, p, 0) * weight;
            w_sum += weight;

            let q_r = textureLoad(a_in_refl, p, 0);
            let wr = select(0.0, weight, q_r.a > 0.5 && c_r.a > 0.5);
            sum_r += q_r.rgb * wr;
            w_r_sum += wr;
        }
    }
    let out_d = sum_d / max(w_d_sum, 1e-5);
    let out_g = sum_g / max(w_sum, 1e-5);
    let out_r = select(c_r.rgb, sum_r / max(w_r_sum, 1e-5), w_r_sum > 1e-5);
    textureStore(a_out_direct, at, vec4<f32>(out_d, c_d.a));
    textureStore(a_out_gi, at, out_g);
    textureStore(a_out_refl, at, vec4<f32>(out_r, c_r.a));
}
