import { BufferGeometry, Float32BufferAttribute } from 'three'

/** Pixels whose opacity (0 to 255) is at least this are opaque art. */
export const OPAQUE = 128
/** How far a figure bulges to each side, as part of half its width, where it is as wide as it gets. */
const PLUMP = 0.75
/** How it gets there: at 0.5 it is round like a ball, at 1 it is a lens with a sharp rim. Rounder shapes smear the pixels at the rim over the sides. */
const ROUND = 0.62
/** How bright the parts of a figure are that look to the viewer, up, to the side and down. It has its own light, so that it can be read at any hour, and only this shows its shape. */
const SHADE = { face: 1, top: 1.12, side: 0.74, under: 0.5 }
/** How much light is left at the rim. It fades on the way there, the steeper the more, as the pixels are stretched over the sides and should not be noticed. */
const DIM = 0.06
/** Where the outline runs between a pixel of the art and an empty one, once both are softened. Low enough that lines of one pixel stay. */
const RIM = 0.3
/** Large pictures are cut into about this many cells along their longer side; small ones have one for each pixel. */
const CELLS = 96

/**
 * A plump figure from the opaque part of a picture: thick in the middle of each limb, and running out into one smooth rim all around. The picture is 1 wide and 1 high with the middle of
 * its bottom at the origin; it looks towards +z, where 1 is the width of the picture. `girth` is half the width of the whole figure in pixels, the same for all pictures of an
 * animation. Null when nothing is opaque.
 */
export function solidOf(rgba: ArrayLike<number>, width: number, height: number, girth: number): BufferGeometry | null {
  // Samples lie in the middle of the cells, with an empty border around them.
  const step = Math.max(1, Math.ceil(Math.max(width, height) / CELLS)), W = Math.ceil(width / step) + 4, H = Math.ceil(height / step) + 4, hard = new Float32Array(W * H), soft = new Float32Array(W * H)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3] >= OPAQUE) hard[(Math.floor(y / step) + 2) * W + Math.floor(x / step) + 2] += 1 / (step * step)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; soft[i] = (4 * hard[i] + 2 * (hard[i - 1] + hard[i + 1] + hard[i - W] + hard[i + W]) + hard[i - W - 1] + hard[i - W + 1] + hard[i + W - 1] + hard[i + W + 1]) / 16 }
  // Like a skin that is held at the rim and blown up: that makes limbs round, wide or narrow, with no ridges.
  const skin = new Float32Array(W * H), inside: number[] = []; for (let i = 0; i < soft.length; i++) if (soft[i] >= RIM) inside.push(i)
  if (!inside.length) return null
  for (let n = 0; n < 70; n++) for (const i of inside) skin[i] += 1.8 * ((skin[i - 1] + skin[i + 1] + skin[i - W] + skin[i + W] + 2) / 4 - skin[i])
  const wide = girth / step, deep = skin.map(u => PLUMP * wide * (Math.max(0, u) / (wide * wide)) ** ROUND)

  const at: number[] = [], uv: number[] = [], tint: number[] = [], index: number[] = [], made = new Map<string, number>()
  /** The number of a corner, which all faces around it share: in cells, how far it stands out, and which way it looks. */
  const corner = (key: string, x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    let n = made.get(key); if (n !== undefined) return n
    made.set(key, n = at.length / 3); const u = (x - 1.5) * step / width, v = 1 - (y - 1.5) * step / height, size = nx * nx + ny * ny + nz * nz || 1
    at.push(u - 0.5, v, z * step / width); uv.push(u, v)
    const shade = (nz * nz * SHADE.face + ny * ny * (ny < 0 ? SHADE.top : SHADE.under) + nx * nx * SHADE.side) / size * (DIM + (1 - DIM) * (nz * nz / size) ** 1.25); tint.push(shade, shade, shade); return n
  }
  const spot = (i: number, side: number) => corner(`${i} ${side}`, i % W, Math.floor(i / W), side * deep[i], (deep[i - 1] - deep[i + 1]) / 2, (deep[i - W] - deep[i + W]) / 2, 1)
  /** Where the outline crosses from `i` to `j`. Both sides meet there. */
  const rim = (i: number, j: number) => {
    const [a, b] = i < j ? [i, j] : [j, i], t = (RIM - soft[a]) / (soft[b] - soft[a]), slope = (by: number) => (soft[a - by] - soft[a + by]) * (1 - t) + (soft[b - by] - soft[b + by]) * t
    return corner(`${a}-${b}`, a % W + (b - a === 1 ? t : 0), Math.floor(a / W) + (b - a === 1 ? 0 : t), 0, slope(1), slope(W), 0)
  }
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const i = y * W + x, square = [i, i + 1, i + W + 1, i + W], is = square.map(j => soft[j] >= RIM); if (!is.includes(true)) continue
    // The part of this square within the outline, on both sides. Seen from the front it goes with the clock.
    for (const side of [1, -1]) {
      const part = square.flatMap((j, k) => { const next = (k + 1) % 4; return [...(is[k] ? [spot(j, side)] : []), ...(is[k] !== is[next] ? [rim(j, square[next])] : [])] })
      for (let k = 2; k < part.length; k++) index.push(part[0], ...(side > 0 ? [part[k], part[k - 1]] : [part[k - 1], part[k]]))
    }
  }
  const g = new BufferGeometry(); g.setIndex(index)
  for (const [name, list, size] of [['position', at, 3], ['uv', uv, 2], ['color', tint, 3]] as const) g.setAttribute(name, new Float32BufferAttribute(list, size))
  return g
}

/** The pixels to put on a figure. The rim covers its sides, where jagged dark lines would become stripes, so along wide parts it takes the mean colour around it. And the colours of the art reach a little over its outline, as the smooth rim does not follow each pixel, and nothing is see-through. */
export function skinOf(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const out = new Uint8Array(rgba), full = new Uint8Array(width * height); for (let i = 0; i < full.length; i++) if (rgba[i * 4 + 3] >= OPAQUE) full[i] = 1
  const around = (i: number, far: number) => { const x = i % width, y = Math.floor(i / width), all: number[] = []; for (let q = Math.max(0, y - far); q <= Math.min(height - 1, y + far); q++) for (let p = Math.max(0, x - far); p <= Math.min(width - 1, x + far); p++) if (full[q * width + p]) all.push(q * width + p); return all }
  const edge = (i: number) => { const x = i % width; return !x || x === width - 1 || !full[i - 1] || !full[i + 1] || !full[i - width] || !full[i + width] }
  // About half of what is around the edge of a wide part is opaque, and less around a leg or a feeler, which keeps its lines.
  for (let i = 0; i < full.length; i++) if (full[i] && edge(i) && around(i, 3).length >= 25) { const near = around(i, 2); for (let c = 0; c < 3; c++) out[i * 4 + c] = near.reduce((sum, j) => sum + rgba[j * 4 + c], 0) / near.length }
  for (let n = 2 * Math.max(1, Math.ceil(Math.max(width, height) / CELLS)) + 1; n > 0; n--) {
    const grown: number[] = []
    for (let i = 0; i < full.length; i++) {
      if (full[i]) continue
      const x = i % width, near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width].filter(j => j >= 0 && j < full.length && full[j]); if (!near.length) continue
      for (let c = 0; c < 3; c++) out[i * 4 + c] = near.reduce((sum, j) => sum + out[j * 4 + c], 0) / near.length
      grown.push(i)
    }
    for (const i of grown) full[i] = 1
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255
  return out
}
