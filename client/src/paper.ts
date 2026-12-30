import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial, type Texture } from 'three'
import { CARD_H, CARD_W } from '../../shared/layout.ts'
import { paint } from './textures.ts'

/** How wide and high the sheet is, and how far it leans back, so that it can be read from above. */
const WIDE = CARD_W * 0.6, HIGH = CARD_H * 0.21, LEAN = 0.6
const PIXELS = { w: 512, h: 256 }
/**
 * Letters as a hand writes them: each is a few strokes through these points, from 0 to 1 to the right and down. The first number is how wide the letter is.
 */
const STROKES: Record<string, [wide: number, ...strokes: number[][]]> = {
  0: [0.6, [0.55, 0.03, 0.15, 0.2, 0.05, 0.6, 0.35, 0.97, 0.8, 0.8, 0.95, 0.35, 0.6, 0.02, 0.38, 0.08]],
  1: [0.32, [0.1, 0.28, 0.6, 0.02, 0.55, 0.5, 0.62, 1]],
  2: [0.6, [0.08, 0.25, 0.4, 0.0, 0.85, 0.2, 0.6, 0.6, 0.05, 0.96, 0.5, 0.92, 1, 0.97]],
  3: [0.56, [0.1, 0.12, 0.55, 0.0, 0.85, 0.22, 0.4, 0.46, 0.92, 0.66, 0.6, 1, 0.05, 0.88]],
  4: [0.6, [0.55, 0.0, 0.3, 0.35, 0.05, 0.64, 0.5, 0.62, 1, 0.6], [0.72, 0.35, 0.68, 0.7, 0.72, 1.02]],
  5: [0.56, [0.92, 0.03, 0.5, 0.04, 0.2, 0.06, 0.12, 0.44, 0.6, 0.38, 0.95, 0.68, 0.55, 1, 0.05, 0.9]],
  6: [0.56, [0.8, 0.0, 0.3, 0.3, 0.06, 0.72, 0.45, 1, 0.92, 0.75, 0.55, 0.5, 0.12, 0.7]],
  7: [0.56, [0.05, 0.08, 0.5, 0.05, 0.95, 0.03, 0.6, 0.5, 0.42, 1], [0.3, 0.52, 0.55, 0.5, 0.82, 0.48]],
  8: [0.58, [0.85, 0.16, 0.5, 0.0, 0.14, 0.2, 0.5, 0.46, 0.9, 0.76, 0.5, 1, 0.1, 0.78, 0.45, 0.48, 0.85, 0.2, 0.7, 0.04]],
  9: [0.56, [0.88, 0.22, 0.45, 0.0, 0.1, 0.3, 0.5, 0.52, 0.88, 0.24, 0.85, 0.6, 0.6, 1.02]],
  H: [0.62, [0.12, 0.04, 0.16, 0.5, 0.1, 1], [0.86, 0.0, 0.82, 0.5, 0.88, 0.97], [0.1, 0.54, 0.5, 0.48, 0.88, 0.5]],
  P: [0.54, [0.16, 0.04, 0.2, 0.5, 0.14, 1.02], [0.1, 0.08, 0.6, 0.0, 0.98, 0.24, 0.7, 0.5, 0.2, 0.55]],
  '−': [0.4, [0.1, 0.55, 0.5, 0.5, 0.9, 0.53]],
  ' ': [0.32],
}
/** Writes `text` with a marker, in the middle of the sheet and as large as fits. */
function scribble(g: CanvasRenderingContext2D, text: string, ink: string) {
  const letters = [...text].map(c => STROKES[c] ?? null), gap = 0.13, long = letters.reduce((n, l) => n + (l?.[0] ?? 0.6) + gap, -gap), tall = Math.min(PIXELS.h * 0.64, PIXELS.w * 0.86 / long), top = (PIXELS.h - tall) * 0.55
  g.strokeStyle = g.fillStyle = ink; g.lineCap = g.lineJoin = 'round'
  let x = (PIXELS.w - long * tall) / 2
  letters.forEach((l, i) => {
    // Each letter sits a little higher or lower than the one before, always the same for a text.
    const y = top + Math.sin(i * 2.4 + text.length) * tall * 0.04, wide = (l?.[0] ?? 0.6) * tall
    if (!l) { g.font = `italic ${tall}px cursive`; g.textBaseline = 'top'; g.fillText([...text][i], x, y, wide) }
    else for (const stroke of l.slice(1) as number[][]) for (const [thick, off] of [[0.13, 0], [0.07, 0.035]]) {
      // The pen goes over each stroke twice.
      const at = (k: number): [number, number] => [x + (stroke[k * 2] + off) * wide, y + (stroke[k * 2 + 1] + off * 0.6) * tall], n = stroke.length / 2
      g.lineWidth = tall * thick; g.beginPath(); g.moveTo(...at(0))
      for (let k = 1; k < n - 1; k++) { const [ax, ay] = at(k), [bx, by] = at(k + 1), last = k === n - 2; g.quadraticCurveTo(ax, ay, last ? bx : (ax + bx) / 2, last ? by : (ay + by) / 2) }
      g.stroke()
    }
    x += wide + gap * tall
  })
}
const sheets = new Map<string, Texture>()
/** The sheet with `text` on it, in red when `hurt`. */
function sheet(text: string, hurt: boolean): Texture {
  const key = `${hurt} ${text}`; let t = sheets.get(key)
  if (!t) sheets.set(key, t = paint(PIXELS.w, PIXELS.h, g => {
    g.fillStyle = '#f7f2e4'; g.fillRect(0, 0, PIXELS.w, PIXELS.h)
    g.strokeStyle = 'rgba(90, 130, 190, 0.28)'; g.lineWidth = 3; for (let y = 52; y < PIXELS.h; y += 52) { g.beginPath(); g.moveTo(0, y); g.lineTo(PIXELS.w, y + 2); g.stroke() }
    scribble(g, text, hurt ? '#b3261e' : '#1d1c22')
  }))
  return t
}

/** A sheet folded over the top, like a name card on a table. Its foot is at the origin and it is read from +z. The edges are not quite straight, and the corners curl. */
const folded = (() => {
  const at: number[] = [], uv: number[] = [], index: number[] = [], NX = 8, NY = 4, sin = Math.sin(LEAN), cos = Math.cos(LEAN)
  for (const back of [false, true]) {
    const from = at.length / 3
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      const u = i / NX, v = j / NY, a = 2 * u - 1, low = (1 - v) ** 2, wave = Math.sin(j * 2.1 + (a < 0 ? 0 : 2)) * 0.012, curl = low * Math.abs(a) ** 3 * 0.1, up = v * cos + low * Math.abs(a) ** 3 * 0.05
      at.push((a / 2 * (1 + wave) + (back ? 0.01 : 0)) * WIDE, up * HIGH, (back ? -sin * HIGH - (1 - v) * sin * HIGH : -v * sin * HIGH + curl * HIGH))
      // The back is blank: it takes the colour of the margin.
      uv.push(back ? 0.01 : u, back ? 0.98 : v)
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const p = from + j * (NX + 1) + i, q = p + NX + 1; index.push(...(back ? [p, q, p + 1, p + 1, q, q + 1] : [p, p + 1, q, p + 1, q + 1, q])) }
  }
  const g = new BufferGeometry(); g.setIndex(index); g.setAttribute('position', new Float32BufferAttribute(at, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g
})()

export type Paper = Mesh<BufferGeometry, MeshLambertMaterial>
/** A piece of paper to stand on a card. It cannot be clicked. */
export function paper(): Paper {
  const m = new Mesh(folded, new MeshLambertMaterial({ side: DoubleSide })); m.castShadow = m.receiveShadow = true; m.raycast = () => {}; return m
}
export function write(p: Paper, text: string, hurt: boolean) { const t = sheet(text, hurt); if (p.material.map !== t) { p.material.needsUpdate = !p.material.map; p.material.map = t } }
