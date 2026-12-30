import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial, Vector3, type Texture } from 'three'
import { CARD_H, CARD_W } from '../../shared/layout.ts'
import { paint } from './textures.ts'

/** How wide and high the sheet is, and how far it leans back, so that it can be read from above. */
const WIDE = CARD_W * 0.6, HIGH = CARD_H * 0.21, LEAN = 0.6
/** Where the paper with the numbers of a card with a figure stands, as part of the way from its middle to the edge at the reader: on the card, or in front of the figure when that is there too. */
export const NOTE = { own: 0.92, theirs: 1.35 }
const PIXELS = { w: 512, h: 256 }
/** A place on the sheet where nothing is written, for its back and its rim. */
const BLANK: [number, number] = [0.01, 0.98]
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
  '+': [0.5, [0.05, 0.55, 0.5, 0.52, 0.95, 0.56], [0.5, 0.28, 0.47, 0.55, 0.52, 0.82]],
  ' ': [0.32],
}
/** Drawings in the same way: a skull, a flame and a padlock. */
const DRAWINGS = {
  poison: [0.95, [0.32, 0.74, 0.06, 0.62, 0.02, 0.2, 0.5, -0.06, 0.98, 0.2, 0.96, 0.62, 0.68, 0.74, 0.7, 1, 0.5, 1.02, 0.3, 1, 0.32, 0.72], [0.26, 0.42, 0.34, 0.3, 0.42, 0.42, 0.33, 0.52, 0.27, 0.4], [0.6, 0.42, 0.68, 0.3, 0.76, 0.42, 0.67, 0.52, 0.61, 0.4], [0.5, 0.56, 0.45, 0.66, 0.54, 0.65], [0.44, 0.84, 0.43, 0.9, 0.44, 0.98], [0.57, 0.84, 0.56, 0.9, 0.57, 0.98]],
  burn: [0.8, [0.55, -0.02, 0.6, 0.3, 1.02, 0.5, 0.98, 0.98, 0.5, 1.04, 0, 0.98, 0, 0.5, 0.25, 0.42, 0.28, 0.2, 0.42, 0.34, 0.54, 0], [0.52, 0.5, 0.56, 0.66, 0.76, 0.72, 0.68, 0.96, 0.4, 0.94, 0.26, 0.76, 0.46, 0.68, 0.51, 0.52]],
  lock: [0.75, [0.08, 0.46, 0.5, 0.44, 0.94, 0.46, 0.94, 0.46, 0.93, 0.75, 0.95, 1, 0.95, 1, 0.5, 0.98, 0.07, 1, 0.07, 1, 0.06, 0.7, 0.08, 0.44], [0.24, 0.44, 0.2, 0, 0.52, -0.04, 0.82, 0, 0.77, 0.44], [0.5, 0.64, 0.53, 0.72, 0.5, 0.82]],
} satisfies Record<string, [wide: number, ...strokes: number[][]]>
export type Drawing = keyof typeof DRAWINGS
/** Draws the strokes of a letter or drawing into a box. The pen goes over each stroke twice. */
function pen(g: CanvasRenderingContext2D, strokes: number[][], x: number, y: number, wide: number, tall: number, thick = 0.13) {
  g.lineCap = g.lineJoin = 'round'
  for (const stroke of strokes) for (const [k, off] of [[1, 0], [0.55, 0.035]]) {
    const at = (i: number): [number, number] => [x + (stroke[i * 2] + off) * wide, y + (stroke[i * 2 + 1] + off * 0.6) * tall], n = stroke.length / 2
    g.lineWidth = tall * thick * k; g.beginPath(); g.moveTo(...at(0))
    for (let i = 1; i < n - 1; i++) { const [ax, ay] = at(i), [bx, by] = at(i + 1), last = i === n - 2; g.quadraticCurveTo(ax, ay, last ? bx : (ax + bx) / 2, last ? by : (ay + by) / 2) }
    g.stroke()
  }
}
/** Writes `text` with a marker, in the middle of the sheet and as large as fits. */
function scribble(g: CanvasRenderingContext2D, text: string, ink: string, size = PIXELS) {
  const letters = [...text].map(c => STROKES[c] ?? null), gap = 0.13, long = letters.reduce((n, l) => n + (l?.[0] ?? 0.6) + gap, -gap), tall = Math.min(size.h * 0.64, size.w * 0.86 / long), top = (size.h - tall) * 0.55
  g.strokeStyle = g.fillStyle = ink
  let x = (size.w - long * tall) / 2
  letters.forEach((l, i) => {
    // Each letter sits a little higher or lower than the one before, always the same for a text.
    const y = top + Math.sin(i * 2.4 + text.length) * tall * 0.04, wide = (l?.[0] ?? 0.6) * tall
    if (!l) { g.font = `italic ${tall}px cursive`; g.textBaseline = 'top'; g.fillText([...text][i], x, y, wide) }
    else pen(g, l.slice(1) as number[][], x, y, wide, tall)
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

/** How thick the sheet is. Real paper would be too thin to see. */
const THICK = 0.005
/** How many pieces the sheet is made of: across, and from its front foot over the fold to its back foot. */
const NX = 40, NY = 36
/** Numbers from 0 to 1 that look random, but are always the same for the same `id`. */
function dice(id: string): () => number {
  let n = 2166136261; for (const c of id) n = Math.imul(n ^ c.codePointAt(0)!, 16777619)
  return () => { n = n + 0x6d2b79f5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
/** One edge of a sheet: how much is missing at each of `n` + 1 places along it, from 0 to 1. It is cut straight but askew, cut with an unsteady hand, or torn. */
function edge(roll: () => number, n: number): number[] {
  const kind = roll(), from = roll(), to = roll(), bend = 2 + roll() * 3, at = roll() * 6, line = Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n)
  if (kind < 0.3) return line
  if (kind < 0.6) return line.map((x, i) => x * 0.5 + 0.25 + 0.25 * Math.sin(at + i / n * bend * Math.PI))
  let rough = 0; return line.map(x => { rough = rough * 0.55 + (roll() - 0.5) * 0.75; return Math.max(0, Math.min(1, x * 0.5 + 0.25 + rough)) })
}
/** A sheet folded over the top, like a name card on a table. Its foot is at the origin and it is read from +z. Its cuts, creases and curled corners follow from `id`. The writing stays clear of the cuts. */
function folded(id: string): BufferGeometry {
  const roll = dice(id), left = edge(roll, NY), right = edge(roll, NY), feet = [edge(roll, NX), edge(roll, NX)], snips = [0, 1, 2, 3].map(() => roll() < 0.4 ? 0.1 + roll() * 0.12 : 0), curls = [0, 1].map(() => 0.03 + roll() * 0.14)
  // A crease is a line over the sheet, along which it is bent to the front or to the back.
  const creases = Array.from({ length: 4 + Math.floor(roll() * 3) }, () => { const a = roll() * Math.PI; return { x: roll() * 1.6 - 0.8, y: roll() * 1.8 + 0.1, cos: Math.cos(a), sin: Math.sin(a), deep: (0.035 + roll() * 0.035) * (roll() < 0.5 ? -1 : 1), wide: 0.14 + roll() * 0.2 } })
  const ratio = WIDE / HIGH / 2, middle: Vector3[] = [], normal: Vector3[] = [], uvs: [number, number][] = [], shades: number[] = []
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const back = j > NY / 2, a = (i / NX * 2 - 1) * 1.02 + left[j] * 0.09 * (1 - i / NX) - right[j] * 0.09 * i / NX, side = a < 0 ? 0 : 1
    // From the foot of its own half up to the fold.
    const snip = snips[(back ? 2 : 0) + side], gone = feet[back ? 1 : 0][i] * 0.07 + Math.max(0, Math.abs(a) - 1 + snip) * 1.6, v = gone + (1 - gone) * (back ? 2 - j / NY * 2 : j / NY * 2), t = back ? 2 - v : v
    // Around the fold the sheet is round.
    const lean = LEAN + Math.max(0, 1 - (1 - v) / 0.1) * (Math.PI / 2 - LEAN), n = new Vector3(0, Math.sin(lean), back ? -Math.cos(lean) : Math.cos(lean))
    let out = back ? 0 : (1 - v) ** 2 * Math.abs(a) ** 3 * curls[side], shade = 1
    for (const c of creases) { const near = Math.max(0, 1 - Math.abs((a - c.x) * ratio * c.cos + (t - c.y) * c.sin) / c.wide); out += near * c.deep; shade -= near ** 5 * 0.13 }
    middle.push(new Vector3(a / 2 * WIDE, v * Math.cos(LEAN) * HIGH, -(back ? 2 - v : v) * Math.sin(LEAN) * HIGH).addScaledVector(n, out * HIGH)); normal.push(n); uvs.push(back ? BLANK : [(a + 1) / 2, v]); shades.push(shade)
  }
  return shell(NX, NY, middle, normal, uvs, shades)
}
/** Gives a sheet of `nx` by `ny` pieces its thickness: a front, a back and a rim. Its lowest point is at height 0. */
function shell(nx: number, ny: number, middle: Vector3[], normal: Vector3[], uvs: [number, number][], shades: number[]): BufferGeometry {
  const at: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [], spot = (i: number, j: number) => j * (nx + 1) + i
  const put = (p: number, face: 1 | -1, rim: boolean) => { at.push(...middle[p].clone().addScaledVector(normal[p], face * THICK / 2).toArray()); uv.push(...(rim || face < 0 ? BLANK : uvs[p])); const k = rim ? 0.7 : shades[p]; color.push(k, k, k); return at.length / 3 - 1 }
  for (const face of [1, -1] as const) {
    const from = at.length / 3; middle.forEach((_, p) => put(p, face, false))
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = from + spot(i, j), q = p + nx + 1; index.push(...(face > 0 ? [p, p + 1, q, p + 1, q + 1, q] : [p, q, p + 1, p + 1, q, q + 1])) }
  }
  // The rim between the two faces has corners of its own, so that it looks cut and not round.
  const rim: number[] = []
  for (let i = 0; i < nx; i++) rim.push(spot(i, 0)); for (let j = 0; j < ny; j++) rim.push(spot(nx, j)); for (let i = nx; i > 0; i--) rim.push(spot(i, ny)); for (let j = ny; j > 0; j--) rim.push(spot(0, j))
  const first = at.length / 3; for (const p of rim) { put(p, 1, true); put(p, -1, true) }
  rim.forEach((_, k) => { const p = first + k * 2, q = first + (k + 1) % rim.length * 2; index.push(p, p + 1, q, q, p + 1, q + 1) })
  const g = new BufferGeometry(); g.setIndex(index); g.setAttribute('position', new Float32BufferAttribute(at, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setAttribute('color', new Float32BufferAttribute(color, 3)); g.computeVertexNormals()
  g.computeBoundingBox(); return g.translate(0, -g.boundingBox!.min.y, 0)
}

export type Paper = Mesh<BufferGeometry, MeshLambertMaterial>
/** A piece of paper to stand on the card `id`, unlike that of any other card. It cannot be clicked. */
export function paper(id: string): Paper {
  const m = new Mesh(folded(id), new MeshLambertMaterial({ vertexColors: true })); m.castShadow = m.receiveShadow = true; m.raycast = () => {}; return m
}
export function discard(p: Paper) { p.removeFromParent(); p.geometry.dispose(); p.material.dispose() }
export function write(p: Paper, text: string, hurt: boolean) { const t = sheet(text, hurt); if (p.material.map !== t) { p.material.needsUpdate = !p.material.map; p.material.map = t } }

// ---- Scraps: small flat papers that lie on a card, for counters and states.
/**
 * Where scrap `n` of `all` goes on a card whose HP stands on a paper, so that neither that nor the figure hides it: how far aside and away from the reader it lies from the middle of the card, and how far its top is lifted.
 * `half` is how far the card reaches towards the reader. On your side the states lie behind the damage. Across the table they stand beside the paper with the HP, as they could not be read when lying.
 */
export function scrapAt(state: boolean, across: boolean, n: number, all: number, half: number): { aside: number; away: number; lift: number } {
  if (!state) return { aside: 0, away: across ? 0.14 : 0, lift: 0 }
  if (!across) return { aside: (n - (all - 1) / 2) * 0.22, away: 0.24, lift: 0 }
  return { aside: (n % 2 ? -1 : 1) * (0.34 + (n >> 1) * 0.21), away: -NOTE.theirs * half, lift: Math.PI / 2 - LEAN }
}
/** How long the sides of a scrap are, and how many different ones there are. */
export const SCRAP = 0.23
/** How much larger papers are that stand further away from the reader, so that they can still be read. */
export const AFAR = 1.25
/**
 * Where the papers of the reader's own Active card stand, beside it (see `asideOf`). `gap` is from the card to a paper, `away` is how far from the middle of the card, away from the reader, they stand, `pitch` is the step from one scrap to the next, and `room` is how far those may reach in all.
 * Far from the reader, a line from the eye to these papers passes over the figures of the Bench, which stand between the reader and the card, so at the usual size of a figure they do not hide them.
 */
export const ASIDE = { gap: 0.06, away: CARD_H / 2 + 0.2, pitch: 0.33, room: 1.5 }
/** How far a card reaches sideways from its middle, as it lies: after a quarter turn that is half its long side. */
export const sideOf = (turn: number) => (turn % 2 ? CARD_H : CARD_W) / 2
/** Where the sheet with the HP stands for such a card: on the left of the reader. Positive `aside` is to the reader's right, positive `away` is away from the reader. */
export const asideNote = (side: number): { aside: number; away: number } => ({ aside: -(side + ASIDE.gap + WIDE * AFAR / 2), away: ASIDE.away })
/** Where scrap `n` of `all` stands for such a card: in a row on the right of the reader. Only when there are more than six they cover a part of each other. */
export const asideScrap = (n: number, all: number, side: number): { aside: number; away: number; lift: number } => ({ aside: side + ASIDE.gap + SCRAP * AFAR / 2 + n * Math.min(ASIDE.pitch, ASIDE.room / Math.max(1, all - 1)), away: ASIDE.away, lift: Math.PI / 2 - LEAN })
const KINDS = 24, BITS = 18, INKS = { h: 192, w: 192 }
const scraps = new Map<number, BufferGeometry>(), drawn = new Map<string, MeshLambertMaterial>()
/** A scrap that lies flat, with its foot at the origin. To be read upright it needs a quarter turn, like the round top of a cylinder. */
function flat(kind: number): BufferGeometry {
  const roll = dice(`scrap ${kind}`), [left, right, top, foot] = [0, 1, 2, 3].map(() => edge(roll, BITS)), curls = [0, 1, 2, 3].map(() => roll() ** 2 * 0.12), askew = (roll() - 0.5) * 0.3
  const creases = Array.from({ length: 2 + Math.floor(roll() * 3) }, () => { const a = roll() * Math.PI; return { x: roll() * 1.4 - 0.7, y: roll() * 1.4 - 0.7, cos: Math.cos(a), sin: Math.sin(a), deep: 0.02 + roll() * 0.03, wide: 0.2 + roll() * 0.25 } })
  const middle: Vector3[] = [], normal: Vector3[] = [], uvs: [number, number][] = [], shades: number[] = []
  // From the foot upwards, as for the folded sheet.
  for (let j = 0; j <= BITS; j++) for (let i = 0; i <= BITS; i++) {
    const s = i / BITS, t = j / BITS, x = s * 2 - 1 + left[j] * 0.2 * (1 - s) - right[j] * 0.2 * s, y = t * 2 - 1 + foot[i] * 0.2 * (1 - t) - top[i] * 0.2 * t
    let up = curls[(x < 0 ? 0 : 1) + (y < 0 ? 0 : 2)] * Math.abs(x * y) ** 3, shade = 1
    for (const c of creases) { const near = Math.max(0, 1 - Math.abs((x - c.x) * c.cos + (y - c.y) * c.sin) / c.wide); up += near * c.deep; shade -= near ** 4 * 0.12 }
    middle.push(new Vector3(x / 2, up, -y / 2).multiplyScalar(SCRAP)); normal.push(new Vector3(0, 1, 0)); uvs.push([(x + 1) / 2, (y + 1) / 2]); shades.push(shade)
  }
  return shell(BITS, BITS, middle, normal, uvs, shades).rotateY(askew - Math.PI / 2)
}
/** A scrap of paper in a light shade of `tint`, with a number, a drawing or both on it. The same `id` always gives the same shape. */
export function scrap(id: string, what: { text?: string; draw?: Drawing }, tint: string, ink: string): Mesh {
  const kind = Math.floor(dice(id)() * KINDS), key = JSON.stringify([what, tint, ink]); let shape = scraps.get(kind), look = drawn.get(key)
  if (!shape) scraps.set(kind, shape = flat(kind))
  if (!look) drawn.set(key, look = new MeshLambertMaterial({ vertexColors: true, map: paint(INKS.w, INKS.h, g => {
    g.fillStyle = '#f7f2e4'; g.fillRect(0, 0, INKS.w, INKS.h); g.globalAlpha = 0.3; g.fillStyle = tint; g.fillRect(0, 0, INKS.w, INKS.h); g.globalAlpha = 1; g.strokeStyle = ink
    if (what.draw) { const [wide, ...strokes] = DRAWINGS[what.draw], tall = INKS.h * (what.text ? 0.52 : 0.66); pen(g, strokes as number[][], (INKS.w * (what.text ? 0.72 : 1) - (wide as number) * tall) / 2, (INKS.h - tall) / 2, (wide as number) * tall, tall, 0.09) }
    if (what.text) { if (what.draw) g.translate(INKS.w * 0.56, INKS.h * 0.44); scribble(g, what.text, ink, what.draw ? { w: INKS.w * 0.42, h: INKS.h * 0.5 } : INKS) }
  }) }))
  return new Mesh(shape, look)
}
