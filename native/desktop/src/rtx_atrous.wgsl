struct AtrousUniform {
    step_width: vec4<i32>,
}

@group(0) @binding(0) var<uniform> a_u: AtrousUniform;
@group(0) @binding(1) var a_in_direct: texture_2d<f32>;
@group(0) @binding(2) var a_in_gi: texture_2d<f32>;
@group(0) @binding(3) var a_in_refl: texture_2d<f32>;
@group(0) @binding(4) var a_cur_dn: texture_2d<f32>;
@group(0) @binding(5) var a_g_emissive_msaa: texture_multisampled_2d<f32>;

@group(1) @binding(0) var a_out_direct: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var a_out_gi: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var a_out_refl: texture_storage_2d<rgba16float, write>;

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
    if c_dn.w >= 900.0 {
        textureStore(a_out_direct, at, c_d);
        textureStore(a_out_gi, at, c_g);
        textureStore(a_out_refl, at, c_r);
        return;
    }

    let c_kind = i32(round(textureLoad(a_g_emissive_msaa, at, 0).a));
    let c_refl_mat = c_kind == 1 || c_kind == 2 || c_kind == 3;
    let z_sigma = max(0.015 * c_dn.w, 0.002);

    var sum_d = vec3<f32>(0.0);
    var sum_g = vec4<f32>(0.0);
    var sum_r = vec3<f32>(0.0);
    var w_sum = 0.0;
    var w_r_sum = 0.0;

    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let p = clamp(at + vec2<i32>(dx * step_w, dy * step_w), vec2<i32>(0), vec2<i32>(w - 1, h - 1));
            let k_w = select(select(0.0625, 0.125, dx == 0 || dy == 0), 0.25, dx == 0 && dy == 0);
            let q_dn = textureLoad(a_cur_dn, p, 0);
            let w_z = exp(-abs(q_dn.w - c_dn.w) / z_sigma);
            let w_n = pow(max(dot(c_dn.xyz, q_dn.xyz), 0.0), 32.0);
            let weight = k_w * w_z * w_n;
            sum_d += textureLoad(a_in_direct, p, 0).rgb * weight;
            sum_g += textureLoad(a_in_gi, p, 0) * weight;
            w_sum += weight;

            let q_kind = i32(round(textureLoad(a_g_emissive_msaa, p, 0).a));
            let q_refl_mat = q_kind == 1 || q_kind == 2 || q_kind == 3;
            let wr = select(0.0, weight, q_refl_mat == c_refl_mat);
            sum_r += textureLoad(a_in_refl, p, 0).rgb * wr;
            w_r_sum += wr;
        }
    }
    let inv_w = 1.0 / max(w_sum, 1e-5);
    let out_r = select(c_r.rgb, sum_r / max(w_r_sum, 1e-5), w_r_sum > 1e-5);
    textureStore(a_out_direct, at, vec4<f32>(sum_d * inv_w, 1.0));
    textureStore(a_out_gi, at, sum_g * inv_w);
    textureStore(a_out_refl, at, vec4<f32>(out_r, 1.0));
}
