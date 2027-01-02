struct AaUniform {
    lens_ends: vec4<f32>,
    dof_range: vec4<f32>,
    full_size: vec4<f32>, // x = w, y = h, z = 1/w, w = 1/h
    half_size: vec4<f32>,
}

@group(0) @binding(0) var<uniform> aa_u: AaUniform;
@group(0) @binding(1) var msaa_depth: texture_depth_multisampled_2d;

@group(1) @binding(0) var aa_tex_a: texture_2d<f32>;
@group(1) @binding(1) var aa_sampler: sampler;

@group(2) @binding(0) var aa_tex_b: texture_2d<f32>;

struct AaFullscreenOut {
    @builtin(position) clip_pos: vec4<f32>,
}

@vertex
fn vs_aa_fullscreen(@builtin(vertex_index) idx: u32) -> AaFullscreenOut {
    var pos = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: AaFullscreenOut;
    out.clip_pos = vec4<f32>(pos[idx], 0.0, 1.0);
    return out;
}

fn linear_to_srgb_ch(c: f32) -> f32 {
    let x = clamp(c, 0.0, 1.0);
    return select(1.055 * pow(x, 1.0 / 2.4) - 0.055, x * 12.92, x <= 0.0031308);
}

fn linear_to_srgb(rgb: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(
        linear_to_srgb_ch(rgb.r),
        linear_to_srgb_ch(rgb.g),
        linear_to_srgb_ch(rgb.b),
    );
}

fn srgb_luma(linear_rgb: vec3<f32>) -> f32 {
    let s = linear_to_srgb(max(linear_rgb, vec3<f32>(0.0)));
    return dot(s, vec3<f32>(0.299, 0.587, 0.114));
}

fn clamp_coord(p: vec2<i32>) -> vec2<i32> {
    let max_c = vec2<i32>(i32(aa_u.full_size.x) - 1, i32(aa_u.full_size.y) - 1);
    return clamp(p, vec2<i32>(0), max_c);
}

// ---- Pass 1b: 4x MSAA Depth Resolve (min depth preserves foreground edges in GTAO & DoF) ----

@fragment
fn fs_resolve_depth(in: AaFullscreenOut) -> @builtin(frag_depth) f32 {
    let at = vec2<i32>(in.clip_pos.xy);
    let d0 = textureLoad(msaa_depth, at, 0);
    let d1 = textureLoad(msaa_depth, at, 1);
    let d2 = textureLoad(msaa_depth, at, 2);
    let d3 = textureLoad(msaa_depth, at, 3);
    return min(min(d0, d1), min(d2, d3));
}

// ---- Medium Quality: FXAA 3.11 (perceptual sRGB luma, linear color blend) ----

const FXAA_EDGE_THRESHOLD: f32 = 0.125;
const FXAA_EDGE_THRESHOLD_MIN: f32 = 0.0625;
const FXAA_SUBPIX_QUALITY: f32 = 0.65;

fn fxaa_step(i: i32) -> f32 {
    switch i {
        case 0, 1, 2, 3, 4: { return 1.0; }
        case 5: { return 1.5; }
        case 6, 7, 8, 9: { return 2.0; }
        case 10: { return 4.0; }
        default: { return 8.0; }
    }
}

fn fxaa_sample_luma(uv: vec2<f32>) -> f32 {
    return srgb_luma(textureSampleLevel(aa_tex_a, aa_sampler, clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb);
}

@fragment
fn fs_fxaa(in: AaFullscreenOut) -> @location(0) vec4<f32> {
    let inv = aa_u.full_size.zw;
    let uv = in.clip_pos.xy * inv;
    let at = clamp_coord(vec2<i32>(in.clip_pos.xy));

    let center_rgb = textureLoad(aa_tex_a, at, 0).rgb;
    let luma_c = srgb_luma(center_rgb);
    let luma_d = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(0, 1)), 0).rgb);
    let luma_u = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(0, -1)), 0).rgb);
    let luma_l = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(-1, 0)), 0).rgb);
    let luma_r = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(1, 0)), 0).rgb);

    let luma_min = min(luma_c, min(min(luma_d, luma_u), min(luma_l, luma_r)));
    let luma_max = max(luma_c, max(max(luma_d, luma_u), max(luma_l, luma_r)));
    let luma_range = luma_max - luma_min;
    if luma_range < max(FXAA_EDGE_THRESHOLD_MIN, luma_max * FXAA_EDGE_THRESHOLD) {
        return vec4<f32>(center_rgb, 1.0);
    }

    let luma_dl = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(-1, 1)), 0).rgb);
    let luma_ur = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(1, -1)), 0).rgb);
    let luma_ul = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(-1, -1)), 0).rgb);
    let luma_dr = srgb_luma(textureLoad(aa_tex_a, clamp_coord(at + vec2<i32>(1, 1)), 0).rgb);

    let luma_du = luma_d + luma_u;
    let luma_lr = luma_l + luma_r;
    let luma_lc = luma_dl + luma_ul;
    let luma_dc = luma_dl + luma_dr;
    let luma_rc = luma_dr + luma_ur;
    let luma_uc = luma_ur + luma_ul;

    let edge_h = abs(-2.0 * luma_l + luma_lc) + abs(-2.0 * luma_c + luma_du) * 2.0 + abs(-2.0 * luma_r + luma_rc);
    let edge_v = abs(-2.0 * luma_u + luma_uc) + abs(-2.0 * luma_c + luma_lr) * 2.0 + abs(-2.0 * luma_d + luma_dc);
    let is_horizontal = edge_h >= edge_v;

    let luma1 = select(luma_l, luma_u, is_horizontal);
    let luma2 = select(luma_r, luma_d, is_horizontal);
    let grad1 = luma1 - luma_c;
    let grad2 = luma2 - luma_c;
    let is_1_steepest = abs(grad1) >= abs(grad2);
    let grad_scaled = 0.25 * max(abs(grad1), abs(grad2));

    var step_len = select(inv.x, inv.y, is_horizontal);
    var luma_local_avg = 0.0;
    if is_1_steepest {
        step_len = -step_len;
        luma_local_avg = 0.5 * (luma1 + luma_c);
    } else {
        luma_local_avg = 0.5 * (luma2 + luma_c);
    }

    var current_uv = uv;
    if is_horizontal {
        current_uv.y += step_len * 0.5;
    } else {
        current_uv.x += step_len * 0.5;
    }
    let offset = select(vec2<f32>(0.0, inv.y), vec2<f32>(inv.x, 0.0), is_horizontal);

    var uv1 = current_uv - offset;
    var uv2 = current_uv + offset;
    var luma_end1 = fxaa_sample_luma(uv1) - luma_local_avg;
    var luma_end2 = fxaa_sample_luma(uv2) - luma_local_avg;
    var reached1 = abs(luma_end1) >= grad_scaled;
    var reached2 = abs(luma_end2) >= grad_scaled;

    if !reached1 || !reached2 {
        for (var i = 0; i < 12; i++) {
            let s = fxaa_step(i);
            if !reached1 {
                uv1 -= offset * s;
                luma_end1 = fxaa_sample_luma(uv1) - luma_local_avg;
                reached1 = abs(luma_end1) >= grad_scaled;
            }
            if !reached2 {
                uv2 += offset * s;
                luma_end2 = fxaa_sample_luma(uv2) - luma_local_avg;
                reached2 = abs(luma_end2) >= grad_scaled;
            }
            if reached1 && reached2 {
                break;
            }
        }
    }

    let dist1 = select(uv.y - uv1.y, uv.x - uv1.x, is_horizontal);
    let dist2 = select(uv2.y - uv.y, uv2.x - uv.x, is_horizontal);
    let is_dir1 = dist1 < dist2;
    let dist_final = min(dist1, dist2);
    let edge_thick = max(dist1 + dist2, 1e-5);
    let pixel_offset_raw = -dist_final / edge_thick + 0.5;

    let is_center_smaller = luma_c < luma_local_avg;
    let chosen_end = select(luma_end2, luma_end1, is_dir1);
    let correct_var = (chosen_end < 0.0) != is_center_smaller;
    let pixel_offset = select(0.0, pixel_offset_raw, correct_var);

    let luma_avg = (1.0 / 12.0) * (2.0 * (luma_du + luma_lr) + luma_lc + luma_rc);
    let subpix_1 = clamp(abs(luma_avg - luma_c) / max(luma_range, 1e-5), 0.0, 1.0);
    let subpix_2 = (-2.0 * subpix_1 + 3.0) * subpix_1 * subpix_1;
    let subpix_offset = subpix_2 * subpix_2 * FXAA_SUBPIX_QUALITY;

    let final_offset = max(pixel_offset, subpix_offset);
    var final_uv = uv;
    if is_horizontal {
        final_uv.y += final_offset * step_len;
    } else {
        final_uv.x += final_offset * step_len;
    }
    let out_rgb = textureSampleLevel(
        aa_tex_a,
        aa_sampler,
        clamp(final_uv, vec2<f32>(0.0), vec2<f32>(1.0)),
        0.0,
    ).rgb;
    return vec4<f32>(out_rgb, 1.0);
}

// ---- Very High / RTX Quality: Ultra SMAA (3 passes, analytical trapezoid coverage + corner rounding + H/V diagonal search) ----

const SMAA_THRESHOLD: f32 = 0.04;
const SMAA_LOCAL_CONTRAST: f32 = 2.0;
const SMAA_MAX_SEARCH_STEPS: i32 = 32;
const SMAA_MAX_DIAG_STEPS: i32 = 12;
const SMAA_CORNER_ROUNDING: f32 = 0.25;

fn max3(v: vec3<f32>) -> f32 {
    return max(v.x, max(v.y, v.z));
}

fn load_srgb(p: vec2<i32>) -> vec3<f32> {
    return linear_to_srgb(max(textureLoad(aa_tex_a, clamp_coord(p), 0).rgb, vec3<f32>(0.0)));
}

fn load_edge(p: vec2<i32>) -> vec2<f32> {
    let max_c = vec2<i32>(i32(aa_u.full_size.x) - 1, i32(aa_u.full_size.y) - 1);
    if p.x < 0 || p.y < 0 || p.x > max_c.x || p.y > max_c.y {
        return vec2<f32>(0.0);
    }
    return textureLoad(aa_tex_a, p, 0).rg;
}

@fragment
fn fs_smaa_edge(in: AaFullscreenOut) -> @location(0) vec4<f32> {
    let at = vec2<i32>(in.clip_pos.xy);
    let c = load_srgb(at);
    let l = load_srgb(at + vec2<i32>(-1, 0));
    let t = load_srgb(at + vec2<i32>(0, -1));

    var delta = vec4<f32>(
        max3(abs(c - l)),
        max3(abs(c - t)),
        0.0,
        0.0,
    );
    var edges = step(vec2<f32>(SMAA_THRESHOLD), delta.xy);
    if dot(edges, vec2<f32>(1.0)) == 0.0 {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }

    let r = load_srgb(at + vec2<i32>(1, 0));
    let b = load_srgb(at + vec2<i32>(0, 1));
    delta.z = max3(abs(c - r));
    delta.w = max3(abs(c - b));
    var max_delta = max(delta.xy, delta.zw);

    let l2 = load_srgb(at + vec2<i32>(-2, 0));
    let t2 = load_srgb(at + vec2<i32>(0, -2));
    let dl2 = max3(abs(l - l2));
    let dt2 = max3(abs(t - t2));
    max_delta = max(max_delta, vec2<f32>(dl2, dt2));
    let final_delta = max(max_delta.x, max_delta.y);

    edges *= step(vec2<f32>(final_delta), SMAA_LOCAL_CONTRAST * delta.xy);
    return vec4<f32>(edges.x, edges.y, 0.0, 1.0);
}

// Integrates line segment (0, y1) -> (span, y2) over [x, x + 1], returning (pos_area, neg_area).
fn smaa_trap_area(y1: f32, y2: f32, x: f32, span: f32) -> vec2<f32> {
    if span <= 1e-5 {
        return vec2<f32>(0.0);
    }
    let ya = mix(y1, y2, clamp(x / span, 0.0, 1.0));
    let yb = mix(y1, y2, clamp((x + 1.0) / span, 0.0, 1.0));
    if ya * yb >= 0.0 {
        let a = 0.5 * (ya + yb);
        return vec2<f32>(max(a, 0.0), max(-a, 0.0));
    }
    let tz = -ya / (yb - ya);
    let a1 = 0.5 * ya * tz;
    let a2 = 0.5 * yb * (1.0 - tz);
    return vec2<f32>(
        max(a1, 0.0) + max(a2, 0.0),
        max(-a1, 0.0) + max(-a2, 0.0),
    );
}

// Crossing bitmasks: 0 = none, 1 = negative side (down/left), 2 = positive side (up/right), 3 = T-junction.
fn smaa_ortho_area(d_neg: f32, d_pos: f32, e_neg_in: u32, e_pos_in: u32) -> vec2<f32> {
    let e_neg = select(e_neg_in, 0u, e_neg_in == 3u);
    let e_pos = select(e_pos_in, 0u, e_pos_in == 3u);
    let span = d_neg + d_pos + 1.0;
    let half = span * 0.5;
    if e_neg == 0u && e_pos == 0u {
        return vec2<f32>(0.0);
    }
    if e_neg == 1u && e_pos == 2u {
        return smaa_trap_area(-0.5, 0.5, d_neg, span);
    }
    if e_neg == 2u && e_pos == 1u {
        return smaa_trap_area(0.5, -0.5, d_neg, span);
    }
    if e_neg == 1u && e_pos == 1u {
        let a_l = smaa_trap_area(-0.5, 0.0, d_neg, half);
        let a_r = smaa_trap_area(0.0, -0.5, d_neg - half, half);
        return vec2<f32>(
            select(a_r.x, a_l.x, d_neg + 0.5 < half),
            select(a_r.y, a_l.y, d_neg + 0.5 < half),
        );
    }
    if e_neg == 2u && e_pos == 2u {
        let a_l = smaa_trap_area(0.5, 0.0, d_neg, half);
        let a_r = smaa_trap_area(0.0, 0.5, d_neg - half, half);
        return vec2<f32>(
            select(a_r.x, a_l.x, d_neg + 0.5 < half),
            select(a_r.y, a_l.y, d_neg + 0.5 < half),
        );
    }
    if e_neg == 1u && e_pos == 0u {
        return select(vec2<f32>(0.0), smaa_trap_area(-0.5, 0.0, d_neg, half), d_neg < half);
    }
    if e_neg == 2u && e_pos == 0u {
        return select(vec2<f32>(0.0), smaa_trap_area(0.5, 0.0, d_neg, half), d_neg < half);
    }
    if e_neg == 0u && e_pos == 1u {
        return select(vec2<f32>(0.0), smaa_trap_area(0.0, -0.5, d_neg - half, half), d_neg + 1.0 > half);
    }
    if e_neg == 0u && e_pos == 2u {
        return select(vec2<f32>(0.0), smaa_trap_area(0.0, 0.5, d_neg - half, half), d_neg + 1.0 > half);
    }
    return vec2<f32>(0.0);
}

fn smaa_diag_search(at: vec2<i32>, dir: vec2<i32>) -> i32 {
    var d = 0;
    var p = at;
    for (var i = 0; i < SMAA_MAX_DIAG_STEPS; i++) {
        p += dir;
        let e = load_edge(p);
        if e.x + e.y < 1.5 {
            break;
        }
        d += 1;
    }
    return d;
}

fn smaa_diag_horizontal(at: vec2<i32>) -> vec2<f32> {
    let e = load_edge(at);
    var w = vec2<f32>(0.0);
    if e.r > 0.5 || load_edge(at + vec2<i32>(1, 0)).r > 0.5 {
        // Ascending diagonal (up-right / down-left)
        let d_ur = smaa_diag_search(at, vec2<i32>(1, -1));
        let d_dl = smaa_diag_search(at, vec2<i32>(-1, 1));
        if d_ur + d_dl >= 2 {
            let span = f32(d_ur + d_dl + 1);
            let a = smaa_trap_area(-0.5, 0.5, f32(d_dl), span);
            w += a;
        }
        // Descending diagonal (up-left / down-right)
        let d_ul = smaa_diag_search(at, vec2<i32>(-1, -1));
        let d_dr = smaa_diag_search(at, vec2<i32>(1, 1));
        if d_ul + d_dr >= 2 {
            let span = f32(d_ul + d_dr + 1);
            let a = smaa_trap_area(0.5, -0.5, f32(d_ul), span);
            w += a;
        }
    }
    return clamp(w, vec2<f32>(0.0), vec2<f32>(0.5));
}

fn smaa_diag_vertical(at: vec2<i32>) -> vec2<f32> {
    let e = load_edge(at);
    var w = vec2<f32>(0.0);
    if e.g > 0.5 || load_edge(at + vec2<i32>(0, 1)).g > 0.5 {
        // Ascending diagonal (up-right / down-left)
        let d_ur = smaa_diag_search(at, vec2<i32>(1, -1));
        let d_dl = smaa_diag_search(at, vec2<i32>(-1, 1));
        if d_ur + d_dl >= 2 {
            let span = f32(d_ur + d_dl + 1);
            let a = smaa_trap_area(-0.5, 0.5, f32(d_ur), span);
            w += a;
        }
        // Descending diagonal (up-left / down-right)
        let d_ul = smaa_diag_search(at, vec2<i32>(-1, -1));
        let d_dr = smaa_diag_search(at, vec2<i32>(1, 1));
        if d_ul + d_dr >= 2 {
            let span = f32(d_ul + d_dr + 1);
            let a = smaa_trap_area(0.5, -0.5, f32(d_ul), span);
            w += a;
        }
    }
    return clamp(w, vec2<f32>(0.0), vec2<f32>(0.5));
}

@fragment
fn fs_smaa_weight(in: AaFullscreenOut) -> @location(0) vec4<f32> {
    let at = vec2<i32>(in.clip_pos.xy);
    let e = load_edge(at);
    var weights = vec4<f32>(0.0);

    // Horizontal top edge (weights.x = above blends down, weights.y = below blends up).
    if e.g > 0.5 {
        var left_x = at.x;
        for (var i = 0; i < SMAA_MAX_SEARCH_STEPS; i++) {
            let e_here_down = load_edge(vec2<i32>(left_x, at.y)).r > 0.5;
            let e_here_up = load_edge(vec2<i32>(left_x, at.y - 1)).r > 0.5;
            if e_here_down || e_here_up {
                break;
            }
            if load_edge(vec2<i32>(left_x - 1, at.y)).g < 0.5 {
                break;
            }
            left_x -= 1;
        }
        let d_left = f32(at.x - left_x);
        var e_left = 0u;
        if load_edge(vec2<i32>(left_x, at.y)).r > 0.5 { e_left |= 1u; }
        if load_edge(vec2<i32>(left_x, at.y - 1)).r > 0.5 { e_left |= 2u; }

        var right_x = at.x + 1;
        for (var i = 0; i < SMAA_MAX_SEARCH_STEPS; i++) {
            let e_here_down = load_edge(vec2<i32>(right_x, at.y)).r > 0.5;
            let e_here_up = load_edge(vec2<i32>(right_x, at.y - 1)).r > 0.5;
            if e_here_down || e_here_up {
                break;
            }
            if load_edge(vec2<i32>(right_x, at.y)).g < 0.5 {
                break;
            }
            right_x += 1;
        }
        let d_right = f32(right_x - at.x - 1);
        var e_right = 0u;
        if load_edge(vec2<i32>(right_x, at.y)).r > 0.5 { e_right |= 1u; }
        if load_edge(vec2<i32>(right_x, at.y - 1)).r > 0.5 { e_right |= 2u; }

        var area = smaa_ortho_area(d_left, d_right, e_left, e_right);
        let diag = smaa_diag_horizontal(at);
        if max(diag.x, diag.y) > max(area.x, area.y) {
            area = diag;
        }

        // Preserve sharp box/card corners.
        if d_left < 0.5 {
            if e_left == 2u && load_edge(vec2<i32>(left_x, at.y - 2)).r > 0.5 {
                area.x *= SMAA_CORNER_ROUNDING;
            }
            if e_left == 1u && load_edge(vec2<i32>(left_x, at.y + 1)).r > 0.5 {
                area.y *= SMAA_CORNER_ROUNDING;
            }
        }
        if d_right < 0.5 {
            if e_right == 2u && load_edge(vec2<i32>(right_x, at.y - 2)).r > 0.5 {
                area.x *= SMAA_CORNER_ROUNDING;
            }
            if e_right == 1u && load_edge(vec2<i32>(right_x, at.y + 1)).r > 0.5 {
                area.y *= SMAA_CORNER_ROUNDING;
            }
        }
        weights.x = area.x;
        weights.y = area.y;
    }

    // Vertical left edge (weights.z = left blends right, weights.w = right blends left).
    if e.r > 0.5 {
        var up_y = at.y;
        for (var i = 0; i < SMAA_MAX_SEARCH_STEPS; i++) {
            let e_here_left = load_edge(vec2<i32>(at.x - 1, up_y)).g > 0.5;
            let e_here_right = load_edge(vec2<i32>(at.x, up_y)).g > 0.5;
            if e_here_left || e_here_right {
                break;
            }
            if load_edge(vec2<i32>(at.x, up_y - 1)).r < 0.5 {
                break;
            }
            up_y -= 1;
        }
        let d_up = f32(at.y - up_y);
        var e_up = 0u;
        if load_edge(vec2<i32>(at.x - 1, up_y)).g > 0.5 { e_up |= 2u; }
        if load_edge(vec2<i32>(at.x, up_y)).g > 0.5 { e_up |= 1u; }

        var down_y = at.y + 1;
        for (var i = 0; i < SMAA_MAX_SEARCH_STEPS; i++) {
            let e_here_left = load_edge(vec2<i32>(at.x - 1, down_y)).g > 0.5;
            let e_here_right = load_edge(vec2<i32>(at.x, down_y)).g > 0.5;
            if e_here_left || e_here_right {
                break;
            }
            if load_edge(vec2<i32>(at.x, down_y)).r < 0.5 {
                break;
            }
            down_y += 1;
        }
        let d_down = f32(down_y - at.y - 1);
        var e_down = 0u;
        if load_edge(vec2<i32>(at.x - 1, down_y)).g > 0.5 { e_down |= 2u; }
        if load_edge(vec2<i32>(at.x, down_y)).g > 0.5 { e_down |= 1u; }

        var area = smaa_ortho_area(d_up, d_down, e_up, e_down);
        let diag = smaa_diag_vertical(at);
        if max(diag.x, diag.y) > max(area.x, area.y) {
            area = diag;
        }
        if d_up < 0.5 {
            if e_up == 2u && load_edge(vec2<i32>(at.x - 2, up_y)).g > 0.5 {
                area.x *= SMAA_CORNER_ROUNDING;
            }
            if e_up == 1u && load_edge(vec2<i32>(at.x + 1, up_y)).g > 0.5 {
                area.y *= SMAA_CORNER_ROUNDING;
            }
        }
        if d_down < 0.5 {
            if e_down == 2u && load_edge(vec2<i32>(at.x - 2, down_y)).g > 0.5 {
                area.x *= SMAA_CORNER_ROUNDING;
            }
            if e_down == 1u && load_edge(vec2<i32>(at.x + 1, down_y)).g > 0.5 {
                area.y *= SMAA_CORNER_ROUNDING;
            }
        }
        weights.z = area.x;
        weights.w = area.y;
    }

    return weights;
}

@fragment
fn fs_smaa_blend(in: AaFullscreenOut) -> @location(0) vec4<f32> {
    let at = clamp_coord(vec2<i32>(in.clip_pos.xy));
    let blend_right = textureLoad(aa_tex_b, clamp_coord(at + vec2<i32>(1, 0)), 0).z;
    let blend_down = textureLoad(aa_tex_b, clamp_coord(at + vec2<i32>(0, 1)), 0).x;
    let blend_up = textureLoad(aa_tex_b, at, 0).y;
    let blend_left = textureLoad(aa_tex_b, at, 0).w;

    let max_w = max(max(blend_left, blend_right), max(blend_up, blend_down));
    if max_w < 1e-5 {
        return vec4<f32>(textureLoad(aa_tex_a, at, 0).rgb, 1.0);
    }

    let inv = aa_u.full_size.zw;
    let uv = in.clip_pos.xy * inv;
    let h = max(blend_left, blend_right) > max(blend_up, blend_down);
    var offset_vec = vec4<f32>(0.0);
    var weight_pair = vec2<f32>(0.0);
    if h {
        offset_vec = vec4<f32>(blend_right * inv.x, 0.0, -blend_left * inv.x, 0.0);
        weight_pair = vec2<f32>(blend_right, blend_left);
    } else {
        offset_vec = vec4<f32>(0.0, blend_down * inv.y, 0.0, -blend_up * inv.y);
        weight_pair = vec2<f32>(blend_down, blend_up);
    }
    let w_sum = max(weight_pair.x + weight_pair.y, 1e-5);
    let c0 = textureSampleLevel(aa_tex_a, aa_sampler, clamp(uv + offset_vec.xy, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    let c1 = textureSampleLevel(aa_tex_a, aa_sampler, clamp(uv + offset_vec.zw, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    let blended = (c0 * weight_pair.x + c1 * weight_pair.y) / w_sum;
    return vec4<f32>(blended, 1.0);
}
