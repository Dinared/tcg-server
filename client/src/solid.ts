import { BufferAttribute, BufferGeometry } from 'three'

/** Pixels whose opacity (0 to 255) is at least this are opaque art. */
export const OPAQUE = 128
/** How far a figure bulges to each side, as part of half its width, where it is as wide as it gets. */
const PLUMP = 0.75
/** How it gets there: at 0.5 it is round like a ball, at 1 it is a lens with a sharp rim. */
const ROUND = 0.62
/** How bright the faces of a cube are that look to the front or back, up, to the side and down. Figures have their own light, so that they can be read at any hour, and only this shows their shape. */
const SHADE = { face: 1, top: 1.12, side: 0.74, under: 0.5 }
/** The brightest that `solidOf` can say. Its colours are parts of this, so the material has to multiply with it. */
export const GLARE = SHADE.top
/** How much light is left at the rim. It fades on the way there, the steeper the more, as the sides only repeat the colours at the edge of the picture and should not be noticed. */
const DIM = 0.06
/** Large pictures are cut into about this many cubes along their longer side; small ones have one for each pixel. */
const CELLS = 96

/**
 * A plump figure of equal cubes from the opaque part of a picture: one for each pixel, and more of them in front and behind the thicker it is there, so that each limb is round. The
 * picture is 1 wide and 1 high with the middle of its bottom at the origin; it looks towards +z, where 1 is the width of the picture. `girth` is half the width of the whole figure in
 * pixels, the same for all pictures of an animation. Null when nothing is opaque.
 */
export function solidOf(rgba: ArrayLike<number>, width: number, height: number, girth: number): BufferGeometry | null {
  // With an empty border around them.
  const step = Math.max(1, Math.ceil(Math.max(width, height) / CELLS)), W = Math.ceil(width / step) + 2, H = Math.ceil(height / step) + 2, full = new Float32Array(W * H)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3] >= OPAQUE) full[(Math.floor(y / step) + 1) * W + Math.floor(x / step) + 1] += 1 / (step * step)
  const inside: number[] = []; for (let i = 0; i < full.length; i++) if (full[i] >= 0.5) inside.push(i)
  if (!inside.length) return null
  // Like a skin that is held at the rim and blown up: that makes limbs round, wide or narrow, with no ridges.
  const skin = new Float32Array(W * H); for (let n = 0; n < 70; n++) for (const i of inside) skin[i] += 1.8 * ((skin[i - 1] + skin[i + 1] + skin[i - W] + skin[i + W] + 2) / 4 - skin[i])
  const wide = girth / step, deep = skin.map(u => PLUMP * wide * (Math.max(0, u) / (wide * wide)) ** ROUND)
  // How many cubes stand in front of the middle one, and as many behind it. There is none at all outside.
  const layers = new Int16Array(W * H).fill(-1); for (const i of inside) layers[i] = Math.max(0, Math.round(deep[i] - 0.5))

  const at: number[] = [], uv: number[] = [], tint: number[] = [], index: number[] = []
  /** One face of a cube, from its corners against the clock as seen from outside: in cubes, and z from the middle. The whole cube has the colour of its pixel. */
  const face = (i: number, light: number, ...corners: [x: number, y: number, z: number][]) => {
    const n = at.length / 3, u = (i % W - 0.5) * step / width, v = 1 - (Math.floor(i / W) - 0.5) * step / height; index.push(n, n + 1, n + 2, n, n + 2, n + 3)
    for (const [x, y, z] of corners) { at.push((x - 1) * step / width - 0.5, 1 - (y - 1) * step / height, z * step / width); uv.push(Math.min(1, u), Math.max(0, v)); tint.push(light, light, light, 1) }
  }
  for (const i of inside) {
    const l = i % W, t = Math.floor(i / W), r = l + 1, b = t + 1, n = layers[i], nx = (deep[i - 1] - deep[i + 1]) / 2, ny = (deep[i - W] - deep[i + W]) / 2, flat = DIM + (1 - DIM) * (1 / (nx * nx + ny * ny + 1)) ** 1.25
    const f = n + 0.5; face(i, flat * SHADE.face, [l, b, f], [r, b, f], [r, t, f], [l, t, f]); face(i, flat * SHADE.face, [r, b, -f], [l, b, -f], [l, t, -f], [r, t, -f])
    for (let k = -n; k <= n; k++) {
      // Where many cubes lie behind each other the side is steep, and darkest in the middle.
      const p = k - 0.5, q = k + 0.5, m = Math.abs(k), light = flat * (DIM + (1 - DIM) * (m + 0.5) / f)
      if (layers[i - W] < m) face(i, light * SHADE.top, [l, t, q], [r, t, q], [r, t, p], [l, t, p])
      if (layers[i + W] < m) face(i, light * SHADE.under, [l, b, p], [r, b, p], [r, b, q], [l, b, q])
      if (layers[i - 1] < m) face(i, light * SHADE.side, [l, b, p], [l, b, q], [l, t, q], [l, t, p])
      if (layers[i + 1] < m) face(i, light * SHADE.side, [r, b, q], [r, b, p], [r, t, p], [r, t, q])
    }
  }
  // Small numbers, as there are many corners, and a figure for each picture of an animation.
  const g = new BufferGeometry(); g.setIndex(index)
  g.setAttribute('position', new BufferAttribute(Int16Array.from(at, v => Math.round(v * 32767)), 3, true)); g.setAttribute('uv', new BufferAttribute(Uint16Array.from(uv, v => Math.round(v * 65535)), 2, true))
  g.setAttribute('color', new BufferAttribute(Uint8Array.from(tint, (v, i) => Math.round((i % 4 === 3 ? v : v / GLARE) * 255)), 4, true))
  return g
}

/** The pixels to put on a figure. The pixels at the edge also cover its sides, where dark lines would become stripes, so along wide parts they take the mean colour around them. And the colours of the art reach a little over its outline, for cubes that are larger than a pixel, and nothing is see-through. */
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
