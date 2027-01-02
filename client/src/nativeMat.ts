import { CARD_H, CARD_W, MAT_D, MAT_W } from '../../shared/layout.ts'
import { places, type Slot } from '../../shared/ours.ts'
import { cell, HAND, type Zone } from '../../shared/zones.ts'

export interface MatWords {
  text: string
  /** Height of the letters, and the room there is for them. */
  size: number
  room: [number, number]
  alpha: number
  thin?: true
  /** Further down than the middle. */
  down?: number
}

/** A rounded rectangle with a white line around it, darker inside. Places and sizes are those of the table, seen from the player, from the middle of what it is printed on. */
export interface MatMark {
  x: number
  z: number
  w: number
  h: number
  radius: number
  line: number
  dash?: boolean
  /** How strong the line and the dark inside are. */
  alpha: [line: number, fill: number]
  words: MatWords[]
}

export interface PrintMarkData {
  x: number
  z: number
  halfW: number
  halfH: number
  radius: number
  /** Negative when dashed. */
  line: number
  lineAlpha: number
  fillAlpha: number
}

export interface PrintWordData {
  x: number
  z: number
  halfW: number
  halfH: number
  cellX: number
  cellY: number
  alpha: number
}

export interface SharedZonePrintData {
  x: number
  z: number
  mark: PrintMarkData
  words: PrintWordData[]
}

export interface MatPrintPayload {
  marks: PrintMarkData[]
  words: PrintWordData[]
  shared: SharedZonePrintData[]
  sheetWidth: number
  sheetHeight: number
  sheetPngBase64: string
}

/** The size of a shared zone beside the mats. */
export const SHARED_SIZE: [number, number] = [CARD_W + 0.06, CARD_H + 0.06]

/** The places marked on a mat: the rows, then the zones and the single places. */
export function matMarks(zones: Zone[], slots: Slot[]): MatMark[] {
  const spot = (text: string, p: { x: number; z: number }, dash: boolean): MatMark => ({
    ...p,
    w: CARD_W,
    h: CARD_H,
    radius: 0.04,
    line: 0.01,
    dash,
    alpha: [0.5, 0.18],
    words: [{ text, size: 0.105, room: [CARD_W - 0.07, CARD_H * 0.8], alpha: 0.78 }],
  })
  return [
    ...slots.filter(s => s.row).map((s): MatMark => {
      const all = places(s)
      const from = all[0].x - CARD_W / 2 - 0.04
      const w = all.at(-1)!.x + CARD_W / 2 + 0.04 - from
      return {
        x: from + w / 2,
        z: s.at[1],
        w,
        h: CARD_H + 0.03,
        radius: 0.05,
        line: 0.01,
        alpha: [0.27, 0.12],
        words: [{ text: s.label, size: 0.13, room: [Math.min(w - 0.1, 2.2), CARD_H * 0.8], alpha: 0.55 }],
      }
    }),
    // Cards that lie on each other for the most part have one place together.
    ...zones.filter(z => z.key !== HAND).flatMap(z => {
      const g = z.grid
      const apart = g && (g.step[0] > CARD_W / 2 || g.step[1] > CARD_H / 2)
      return Array.from({ length: apart ? g.columns * g.rows : 1 }, (_, i) => {
        const c = cell(z, i)
        return spot(z.label, { x: z.x + c.x, z: z.z + c.z }, false)
      })
    }),
    ...slots.filter(s => !s.row).flatMap(s => places(s).map(p => spot(s.label, p, true))),
  ]
}

export function sharedMarks(sharedZones: Zone[]): { x: number; z: number; mark: MatMark }[] {
  const room = SHARED_SIZE[0] - 0.07
  return sharedZones.map(z => ({
    x: z.x,
    z: z.z,
    mark: {
      x: 0,
      z: 0,
      w: SHARED_SIZE[0] - 0.02,
      h: SHARED_SIZE[1] - 0.02,
      radius: 0.05,
      line: 0.015,
      dash: false,
      alpha: [0.56, 0.35],
      words: [
        { text: z.label, size: 0.105, room: [room, 0.14], alpha: 0.85, down: -0.05 },
        { text: 'for everybody', size: 0.07, room: [room, 0.1], alpha: 0.85, thin: true, down: 0.075 },
      ],
    },
  }))
}

/** Languages that write their words without a space between them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const LEADING = 1.2
/** Pixels for one unit of the table, how far from the edge of a letter distances are kept, and the empty space around a label. */
export const DENSITY = 900
export const REACH = 4
const PAD = 12
const SHEET = 2048

/** Breaks a label into the lines that let it be largest, and tells how much smaller it has to be to fit. */
export function fold(text: string, size: number, room: [number, number], width: (line: string) => number): { lines: string[]; scale: number } {
  const words = text.split(/\s+/).filter(Boolean).flatMap(w => (
    UNSPACED.test(w)
      ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(w)].map((q, i) => ({ text: q.segment, gap: i ? '' : ' ' }))
      : [{ text: w, gap: ' ' }]
  ))
  const n = words.length
  const cut = (...at: number[]) => at.map((to, i) => words.slice(at[i - 1] ?? 0, to).map(w => w.gap + w.text).join('').trim())
  const ways = [cut(n)]
  for (let i = 1; i < n; i++) {
    ways.push(cut(i, n))
    for (let j = i + 1; j < n; j++) ways.push(cut(i, j, n))
  }
  let best = { lines: ways[0], scale: 0 }
  for (const lines of ways) {
    const scale = Math.min(1, room[0] / Math.max(1e-6, ...lines.map(width)), room[1] / (lines.length * size * LEADING))
    if (scale > best.scale + 1e-6) best = { lines, scale }
  }
  return best
}

/** For each pixel of a drawn label how far it is from the edge of a letter, for close up, and how much of it is covered, for far away. */
export function field(alpha: ArrayLike<number>, w: number, h: number): Uint8Array {
  const near = (seed: (a: number) => number) => {
    let d = Float32Array.from(alpha, seed)
    for (const [step, n, at] of [[1, w, (i: number) => i % w], [w, h, (i: number) => Math.floor(i / w)]] as const) {
      d = d.map((least, i) => {
        const k = at(i)
        for (let q = -Math.min(REACH, k), to = Math.min(REACH, n - 1 - k); q <= to; q++) {
          least = Math.min(least, d[i + q * step] + q * q)
        }
        return least
      })
    }
    return d
  }
  const out = near(a => (a ? Math.max(0, 0.5 - a / 255) ** 2 : 1e6))
  const into = near(a => (a < 255 ? Math.max(0, a / 255 - 0.5) ** 2 : 1e6))
  const all = new Uint8Array(w * h * 2)
  for (let i = 0; i < w * h; i++) {
    all[i * 2] = Math.round(255 * Math.max(0, Math.min(1, 0.5 - (Math.sqrt(out[i]) - Math.sqrt(into[i])) / (2 * REACH))))
    all[i * 2 + 1] = alpha[i]
  }
  return all
}

function toMarkData(k: MatMark): PrintMarkData {
  return {
    x: k.x,
    z: k.z,
    halfW: k.w / 2,
    halfH: k.h / 2,
    radius: k.radius,
    line: k.dash ? -k.line : k.line,
    lineAlpha: k.alpha[0],
    fillAlpha: k.alpha[1],
  }
}

interface PlacedWord extends MatWords {
  x: number
  z: number
}

function wordsOf(marks: MatMark[]): PlacedWord[] {
  return marks.flatMap(k => k.words.filter(w => w.text.trim()).map(w => ({ ...w, x: k.x, z: k.z + (w.down ?? 0) })))
}

/** Ensures `BORDER` constant stays aligned with `client/src/mat.ts` (MAT_W/MAT_D used by shader). */
export const MAT_PRINT_SIZE: [number, number] = [MAT_W, MAT_D]

/** Builds geometric marks for mats and shared zones, plus a lossless RG-in-RGBA SDF+coverage PNG sheet when a 2D canvas is available. */
export function buildMatPrintPayload(zones: Zone[], slots: Slot[]): MatPrintPayload {
  const personalZones = zones.filter(z => !z.shared)
  const sharedZones = zones.filter(z => z.shared)
  const personalMarks = matMarks(personalZones, slots)
  const sharedEntries = sharedMarks(sharedZones)
  const personalWords = wordsOf(personalMarks)
  const sharedWordLists = sharedEntries.map(s => wordsOf([s.mark]))

  const allWords: PlacedWord[] = [...personalWords, ...sharedWordLists.flat()]
  let sheetWidth = 0
  let sheetHeight = 0
  let sheetPngBase64 = ''
  const cellById = new Map<string, { x: number; y: number; w: number; h: number }>()
  const wordId = (w: MatWords) => JSON.stringify([w.text, w.size, w.room, w.thin])

  if (allWords.length > 0 && typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas')
    const g = c.getContext?.('2d', { willReadFrequently: true }) ?? null
    if (g) {
      const drawn = new Map<string, { x: number; y: number; w: number; h: number; pixels: Uint8Array }>()
      let x = 0
      let y = 0
      let tall = 0
      for (const w of allWords) {
        const id = wordId(w)
        if (drawn.has(id)) continue
        const style = (scale: number) => {
          g.font = `${w.thin ? 400 : 600} ${w.size * DENSITY * scale}px system-ui`
          g.textAlign = 'center'
          g.textBaseline = 'middle'
          g.fillStyle = '#fff'
        }
        style(1)
        const { lines, scale } = fold(w.text, w.size, w.room, l => g.measureText(l).width / DENSITY)
        style(scale)
        const lead = w.size * DENSITY * scale * LEADING
        const sizes = lines.map(l => g.measureText(l))
        const half = Math.max(lead / 2, ...sizes.flatMap(m => [m.actualBoundingBoxAscent, m.actualBoundingBoxDescent]))
        const W = Math.min(SHEET, Math.ceil(Math.max(...sizes.map(m => m.width))) + 2 * PAD)
        const H = Math.ceil((lines.length - 1) * lead + 2 * half) + 2 * PAD
        c.width = W
        c.height = H
        g.clearRect(0, 0, W, H)
        style(scale)
        lines.forEach((l, k) => g.fillText(l, W / 2, H / 2 + (k - (lines.length - 1) / 2) * lead))
        const d = g.getImageData(0, 0, W, H).data
        const pixels = field(Uint8Array.from({ length: W * H }, (_, k) => d[k * 4 + 3]), W, H)
        if (x + W > SHEET) {
          x = 0
          y += tall
          tall = 0
        }
        drawn.set(id, { x, y, w: W, h: H, pixels })
        x += W
        tall = Math.max(tall, H)
      }
      sheetWidth = SHEET
      sheetHeight = Math.max(1, y + tall)
      const atlas = document.createElement('canvas')
      atlas.width = sheetWidth
      atlas.height = sheetHeight
      const ag = atlas.getContext?.('2d') ?? null
      if (ag) {
        const imgData = ag.createImageData(sheetWidth, sheetHeight)
        const rgba = imgData.data
        // Fill fully opaque black so PNG encoding never premultiplies RG channels.
        for (let i = 0; i < rgba.length; i += 4) {
          rgba[i + 3] = 255
        }
        for (const [id, p] of drawn) {
          cellById.set(id, { x: p.x, y: p.y, w: p.w, h: p.h })
          for (let row = 0; row < p.h; row++) {
            const dstBase = ((p.y + row) * sheetWidth + p.x) * 4
            const srcBase = row * p.w * 2
            for (let col = 0; col < p.w; col++) {
              rgba[dstBase + col * 4] = p.pixels[srcBase + col * 2]
              rgba[dstBase + col * 4 + 1] = p.pixels[srcBase + col * 2 + 1]
              rgba[dstBase + col * 4 + 2] = 0
              rgba[dstBase + col * 4 + 3] = 255
            }
          }
        }
        ag.putImageData(imgData, 0, 0)
        const dataUrl = atlas.toDataURL('image/png')
        const prefix = 'data:image/png;base64,'
        if (dataUrl.startsWith(prefix)) {
          sheetPngBase64 = dataUrl.slice(prefix.length)
        }
      }
    }
  }

  const packWords = (list: PlacedWord[]): PrintWordData[] => {
    if (!sheetPngBase64) return []
    const out: PrintWordData[] = []
    for (const w of list) {
      const placed = cellById.get(wordId(w))
      if (!placed) continue
      out.push({
        x: w.x,
        z: w.z,
        halfW: placed.w / DENSITY / 2,
        halfH: placed.h / DENSITY / 2,
        cellX: placed.x,
        cellY: placed.y,
        alpha: w.alpha,
      })
    }
    return out
  }

  return {
    marks: personalMarks.map(toMarkData),
    words: packWords(personalWords),
    shared: sharedEntries.map((s, i) => ({
      x: s.x,
      z: s.z,
      mark: toMarkData(s.mark),
      words: packWords(sharedWordLists[i]).slice(0, 4),
    })),
    sheetWidth,
    sheetHeight,
    sheetPngBase64,
  }
}
