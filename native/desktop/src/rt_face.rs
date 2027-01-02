//! Porcelain relief under the portrait. Dimensions here are thousandths of a
//! head asset unit, with +Z facing the paper and +Y towards the crown.
use crate::models::{StaticMeshCpu, StaticVertex, part_color};

// Horizontal sections (height, half-width, front, back). The ends disappear
// inside the original skull so the ears, cord and neck joint stay untouched.
const PROFILE: &[[f32; 4]] = &[
    [-285., 44., 42., 10.],
    [-310., 51., 68., 16.],
    [-340., 85., 142., 52.],
    [-351., 116., 221., 83.],
    [-344., 153., 272., 94.],
    [-325., 179., 291., 88.],
    [-294., 215., 300., 45.],
    [-255., 227., 292., 12.],
    [-205., 218., 286., 0.],
    [-131., 215., 296., 0.],
    [-87., 240., 303., 0.],
    [-50., 266., 306., 0.],
    [-18., 268., 307., -36.],
    [38., 261., 308., -78.],
    [86., 254., 301., -130.],
    [133., 237., 275., -180.],
    [200., 184., 208., -174.],
    [244., 145., 147., -120.],
];

// A mirrored sculpt and glaze, sampled together so the paint follows the relief.
fn features(x: f32, y: f32, mut color: [f32; 3]) -> (f32, [f32; 3]) {
    let bump =
        |cx: f32, cy: f32, w: f32, h: f32| (-((x - cx) / w).powi(2) - ((y - cy) / h).powi(2)).exp();

    let mut glaze = |tint: [f32; 3], amount: f32| {
        for (c, t) in color.iter_mut().zip(tint) {
            *c += (t - *c) * amount;
        }
    };
    let ink = [0.038, 0.021, 0.018];
    // Cut cheeks, a square chin and a central cleft.
    let mut z = 31. * bump(171., -51., 64., 39.) - 21. * bump(153., -124., 51., 52.)
        + 25. * bump(53., -286., 78., 41.)
        - 11. * bump(0., -288., 14., 27.);
    // Heavy arched brows, lowered upper lids and amber eyes.
    let u = (x - 107.) / 65.;
    let arch = 64. - 18. * u * u - 9. * u;
    let brow = bump(105., arch, 76., 10.);
    z += 22. * bump(106., arch, 76., 26.) - 22. * bump(104., 12., 76., 35.);
    glaze(ink, brow);
    let lid = 20. - 10. * u * u - 5. * u;
    let eye = (1. - u * u - ((y - lid) / 34.).powi(2)).clamp(0., 1.);
    z += 13. * eye + 10. * bump(104., lid + 8., 62., 12.);
    let open = (eye * 5.).min(1.) * ((lid - y + 3.) / 6.).clamp(0., 1.);
    glaze([1., 0.89, 0.63], open);
    glaze([0.29, 0.063, 0.022], open * bump(99., 15., 17., 19.).sqrt());
    glaze(ink, open * bump(99., 15., 10., 12.));
    glaze(ink, bump(107., lid, 66., 5.));
    // Long bridge, rounded tip and nostrils.
    let nostril = bump(36., -104., 10., 6.);
    z += 27. * bump(0., -29., 33., 83.)
        + 30. * bump(0., -91., 33., 31.)
        + 18. * bump(39., -91., 17., 18.)
        - 10. * nostril;
    glaze(ink, nostril);
    // Cupid's bow and a full lower lip with a recessed seam.
    let seam = -173. + 6. * (x / 83.).powi(2);
    let upper = bump(25., seam + 14., 39., 14.);
    let lower = bump(0., seam - 16., 60., 17.);
    let line = bump(0., seam, 80., 5.);
    z += 24. * upper + 32. * lower - 6. * line - 13. * bump(0., -213., 57., 12.);
    glaze([0.72, 0.28, 0.22], (upper + lower).min(1.));
    glaze(ink, line);
    (z, color)
}

pub fn sculpt(mesh: &mut StaticMeshCpu) {
    // Concentrate samples on the visible half of each ring.
    const FRONT: u32 = 112;
    const COLS: u32 = FRONT + 20;
    let base = mesh.vertices.len() as u32;
    let mut rows = 0;
    let [r, g, b, _] = part_color("skin");
    let skin = [r, g, b];
    // Uniform cubic B-spline through the jaw and temple sections.
    for section in PROFILE.windows(4) {
        let [p, a, b, q] = [section[0], section[1], section[2], section[3]];
        let steps = ((b[0] - a[0]).abs() / 5.).ceil().max(6.) as u32;
        for k in 0..steps {
            let t = k as f32 / steps as f32;
            let u = 1. - t;
            let [y, width, front, back] = std::array::from_fn(|i| {
                (u.powi(3) * p[i]
                    + (4. - 6. * t * t + 3. * t.powi(3)) * a[i]
                    + (4. - 6. * u * u + 3. * u.powi(3)) * b[i]
                    + t.powi(3) * q[i])
                    / 6.
            });
            for col in 0..COLS {
                let turn = if col < FRONT {
                    col as f32 / FRONT as f32
                } else {
                    1. + (col - FRONT) as f32 / (COLS - FRONT) as f32
                };
                let (s, c) = ((turn - 0.5) * std::f32::consts::PI).sin_cos();
                let x = width * s;
                let (dz, rgb) = if c > 0. {
                    features(x.abs(), y, skin)
                } else {
                    (0., skin)
                };
                let z = back + (front - back) * (1. + c) * 0.5 + dz * c.max(0.);
                mesh.vertices.push(StaticVertex {
                    pos: [x * 0.001, y * 0.001, z * 0.001],
                    normal: [0.; 3],
                    uv: [0.; 2],
                    color: [rgb[0], rgb[1], rgb[2], 1.],
                });
            }
            rows += 1;
        }
    }
    for row in 0..rows {
        for col in 0..COLS {
            let i = base + row * COLS + col;
            let next = base + row * COLS + (col + 1) % COLS;
            if row + 1 < rows {
                mesh.indices
                    .extend([i, next, i + COLS, next, next + COLS, i + COLS]);
            }
            let pos = |j: u32| mesh.vertices[j as usize].pos;
            let left = pos(base + row * COLS + (col + COLS - 1) % COLS);
            let below = pos(i - row.min(1) * COLS);
            let [x, y, z] = std::array::from_fn(|k| pos(next)[k] - left[k]);
            let [u, v, w] =
                std::array::from_fn(|k| pos(i + (rows - 1 - row).min(1) * COLS)[k] - below[k]);
            let n = [y * w - z * v, z * u - x * w, x * v - y * u];
            // Fade into the ellipsoid normals of tools/models/head.py above the brows.
            let [x, y, z] = pos(i);
            let fade = ((y - 0.080) / 0.042).clamp(0., 1.);
            let skull = unit([
                x / 0.283_f32.powi(2),
                y / 0.330_f32.powi(2),
                z / 0.300_f32.powi(2),
            ]);
            let face = unit(n);
            mesh.vertices[i as usize].normal = unit(std::array::from_fn(|k| {
                face[k] + fade * (skull[k] - face[k])
            }));
        }
    }
    mesh.recompute_y_bounds();
}

fn unit(n: [f32; 3]) -> [f32; 3] {
    let len = n.iter().map(|x| x * x).sum::<f32>().sqrt();
    n.map(|x| x / len)
}

#[test]
fn sculpt_fits_behind_portrait() {
    let models = crate::models::ModelLibrary::load_embedded().unwrap();
    let mut mesh = crate::figures::head_mesh(&models).unwrap();
    let start = mesh.vertices.len();
    sculpt(&mut mesh);
    assert!(mesh.vertices.len() > start);
    assert!(
        mesh.indices
            .iter()
            .all(|&i| (i as usize) < mesh.vertices.len())
    );
    // tools/models/head.py places the back of the paper at 0.358 - 0.42*x²
    // across the face. Leave clearance for the chord between sheet columns.
    for v in &mesh.vertices[start..] {
        let [x, _, z] = v.pos;
        assert!(z < 0.354 - 0.42 * x * x, "{:?}", v.pos);
        assert!((v.normal.iter().map(|x| x * x).sum::<f32>() - 1.).abs() < 0.001);
    }
}
