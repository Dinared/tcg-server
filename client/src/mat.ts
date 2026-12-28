import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial, RGFormat, SRGBColorSpace, Texture, Vector2, Vector3, Vector4 } from 'three'
import { CARD_H, CARD_W, MAT_D, MAT_W } from '../../shared/layout.ts'
import { places, type Slot } from '../../shared/ours.ts'
import { cell, HAND, type Zone } from '../../shared/zones.ts'
import { setup } from './textures.ts'

export interface MatInfo { color: string; picture: ImageBitmap | null }
interface Words { text: string; /** Height of the letters, and the room there is for them. */ size: number; room: [number, number]; alpha: number; thin?: true; /** Further down than the middle. */ down?: number }
/** A rounded rectangle with a white line around it, darker inside. Places and sizes are those of the table, seen from the player, from the middle of what it is printed on. */
export interface Mark { x: number; z: number; w: number; h: number; radius: number; line: number; dash?: boolean; /** How strong the line and the dark inside are. */ alpha: [line: number, fill: number]; words: Words[] }

/** The line around a mat without a picture, between the hem and the places. */
const BORDER: Mark = { x: 0, z: 0, w: MAT_W - 0.116, h: MAT_D - 0.116, radius: 0.05, line: 0.014, alpha: [0.6, 0], words: [] }
/** The places marked on a mat: the rows, then the zones and the single places. */
export function matMarks(zones: Zone[], slots: Slot[]): Mark[] {
  const spot = (text: string, p: { x: number; z: number }, dash: boolean): Mark => ({ ...p, w: CARD_W, h: CARD_H, radius: 0.04, line: 0.01, dash, alpha: [0.5, 0.18], words: [{ text, size: 0.105, room: [CARD_W - 0.07, CARD_H * 0.8], alpha: 0.78 }] })
  return [
    ...slots.filter(s => s.row).map((s): Mark => {
      const all = places(s), from = all[0].x - CARD_W / 2 - 0.04, w = all.at(-1)!.x + CARD_W / 2 + 0.04 - from
      return { x: from + w / 2, z: s.at[1], w, h: CARD_H + 0.03, radius: 0.05, line: 0.01, alpha: [0.27, 0.12], words: [{ text: s.label, size: 0.13, room: [Math.min(w - 0.1, 2.2), CARD_H * 0.8], alpha: 0.55 }] }
    }),
    // Cards that lie on each other for the most part have one place together.
    ...zones.filter(z => z.key !== HAND).flatMap(z => { const g = z.grid, apart = g && (g.step[0] > CARD_W / 2 || g.step[1] > CARD_H / 2); return Array.from({ length: apart ? g.columns * g.rows : 1 }, (_, i) => { const c = cell(z, i); return spot(z.label, { x: z.x + c.x, z: z.z + c.z }, false) }) }),
    ...slots.filter(s => !s.row).flatMap(s => places(s).map(p => spot(s.label, p, true))),
  ]
}

/** Languages that write their words without a space between them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
/** Breaks a label into the lines that let it be largest, and tells how much smaller it has to be to fit. */
export function fold(text: string, size: number, room: [number, number], width: (line: string) => number): { lines: string[]; scale: number } {
  const words = text.split(/\s+/).filter(Boolean).flatMap(w => (UNSPACED.test(w) ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(w)].map((q, i) => ({ text: q.segment, gap: i ? '' : ' ' })) : [{ text: w, gap: ' ' }]))
  const n = words.length, cut = (...at: number[]) => at.map((to, i) => words.slice(at[i - 1] ?? 0, to).map(w => w.gap + w.text).join('').trim())
  const ways = [cut(n)]; for (let i = 1; i < n; i++) { ways.push(cut(i, n)); for (let j = i + 1; j < n; j++) ways.push(cut(i, j, n)) }
  let best = { lines: ways[0], scale: 0 }
  for (const lines of ways) { const scale = Math.min(1, room[0] / Math.max(1e-6, ...lines.map(width)), room[1] / (lines.length * size * LEADING)); if (scale > best.scale + 1e-6) best = { lines, scale } }
  return best
}
const LEADING = 1.2
/** Pixels for one unit of the table, how far from the edge of a letter distances are kept, and the empty space around a label. */
const DENSITY = 900, REACH = 4, PAD = 12, SHEET = 2048
/** For each pixel of a drawn label how far it is from the edge of a letter, for close up, and how much of it is covered, for far away. */
export function field(alpha: ArrayLike<number>, w: number, h: number): Uint8Array {
  const near = (seed: (a: number) => number) => {
    let d = Float32Array.from(alpha, seed)
    for (const [step, n, at] of [[1, w, (i: number) => i % w], [w, h, (i: number) => Math.floor(i / w)]] as const) d = d.map((least, i) => {
      const k = at(i); for (let q = -Math.min(REACH, k), to = Math.min(REACH, n - 1 - k); q <= to; q++) least = Math.min(least, d[i + q * step] + q * q)
      return least
    })
    return d
  }
  const out = near(a => (a ? Math.max(0, 0.5 - a / 255) ** 2 : 1e6)), into = near(a => (a < 255 ? Math.max(0, a / 255 - 0.5) ** 2 : 1e6)), all = new Uint8Array(w * h * 2)
  for (let i = 0; i < w * h; i++) { all[i * 2] = Math.round(255 * Math.max(0, Math.min(1, 0.5 - (Math.sqrt(out[i]) - Math.sqrt(into[i])) / (2 * REACH)))); all[i * 2 + 1] = alpha[i] }
  return all
}
interface Lettering { sheet: DataTexture; /** Where each label is on the sheet, and its size, in pixels. */ cells: { x: number; y: number; w: number; h: number }[] }
const sheets = new Map<string, Lettering>()
/** All these labels on one sheet. Equal ones share a place, and equal mats a sheet. */
function lettering(all: Words[]): Lettering {
  const id = (w: Words) => JSON.stringify([w.text, w.size, w.room, w.thin]), ids = all.map(id), key = ids.join(), old = sheets.get(key); if (old) return old
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, drawn = new Map<string, { x: number; y: number; w: number; h: number; pixels: Uint8Array }>()
  let x = 0, y = 0, tall = 0
  for (const [i, w] of all.entries()) {
    if (drawn.has(ids[i])) continue
    const style = (scale: number) => { g.font = `${w.thin ? 400 : 600} ${w.size * DENSITY * scale}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff' }
    style(1); const { lines, scale } = fold(w.text, w.size, w.room, l => g.measureText(l).width / DENSITY)
    style(scale); const lead = w.size * DENSITY * scale * LEADING, sizes = lines.map(l => g.measureText(l)), half = Math.max(lead / 2, ...sizes.flatMap(m => [m.actualBoundingBoxAscent, m.actualBoundingBoxDescent]))
    const W = Math.min(SHEET, Math.ceil(Math.max(...sizes.map(m => m.width))) + 2 * PAD), H = Math.ceil((lines.length - 1) * lead + 2 * half) + 2 * PAD
    c.width = W; c.height = H; style(scale); lines.forEach((l, k) => g.fillText(l, W / 2, H / 2 + (k - (lines.length - 1) / 2) * lead))
    const d = g.getImageData(0, 0, W, H).data, pixels = field(Uint8Array.from({ length: W * H }, (_, k) => d[k * 4 + 3]), W, H)
    if (x + W > SHEET) { x = 0; y += tall; tall = 0 }
    drawn.set(ids[i], { x, y, w: W, h: H, pixels }); x += W; tall = Math.max(tall, H)
  }
  const h = y + tall, data = new Uint8Array(SHEET * h * 2)
  for (const p of drawn.values()) for (let k = 0; k < p.h; k++) data.set(p.pixels.subarray(k * p.w * 2, (k + 1) * p.w * 2), ((p.y + k) * SHEET + p.x) * 2)
  const sheet = new DataTexture(data, SHEET, h, RGFormat); sheet.magFilter = LinearFilter; sheet.minFilter = LinearMipmapLinearFilter; sheet.generateMipmaps = true; sheet.anisotropy = 16; sheet.needsUpdate = true
  const made = { sheet, cells: ids.map(q => drawn.get(q)!) }; sheets.set(key, made); return made
}

/** The colours of a canvas are mixed as they are written, not as light, so that is what happens here too: `ink` holds them like that, multiplied by its alpha. */
const PARS = /* glsl */`
  varying vec2 vPrint;
  uniform vec2 printSize; uniform vec4 marks[MARKS]; uniform vec4 looks[MARKS]; uniform vec4 words[WORDS]; uniform vec3 cells[WORDS]; uniform sampler2D sheet;
  #if BASE == 1
    uniform vec3 shades[2]; uniform vec3 bubbles[BUBBLES];
  #endif
  #if BASE == 2
    uniform vec3 shades[2]; uniform sampler2D picture; uniform vec2 crop;
  #endif
  vec4 ink = vec4(0.0);
  void lay(vec3 color, float a) { ink = ink * (1.0 - a) + vec4(color, 1.0) * a; }
  /** How much of a pixel lies below an edge, when the pixel is this wide across it. */
  float below(float d, float wide) { return clamp(0.5 - d / wide, 0.0, 1.0); }
  float wideAcross(vec2 n, vec2 dx, vec2 dy) { return max(length(vec2(dot(n, dx), dot(n, dy))), 1e-6); }
  float dashSum(float x) { return floor(x) * 0.6 + min(fract(x), 0.6); }
  void printMark(vec2 p, vec2 dx, vec2 dy, vec2 size, vec4 look) {
    float r = look.x, line = abs(look.y);
    vec2 a = abs(p), q = a - size + r;
    if (max(q.x, q.y) - r > line + max(length(dx), length(dy))) return;
    bool corner = min(q.x, q.y) > 0.0;
    vec2 n = (corner ? normalize(q) : q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) * vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
    float d = (corner ? length(q) : max(q.x, q.y)) - r, wide = wideAcross(n, dx, dy);
    lay(vec3(0.0), look.w * below(d, wide));
    float on = below(d - line * 0.5, wide) - below(d + line * 0.5, wide);
    if (look.y < 0.0 && on > 0.0) {
      // Along the line, from the middle of the upper or lower side to that of the left or right one: a whole number of dashes, so all corners look alike.
      vec2 flat_ = size - r; float bend = r * 1.5707963, all = flat_.x + bend + flat_.y;
      float s = corner ? flat_.x + r * atan(q.x, q.y) : q.y > q.x ? a.x : all - a.y, period = all / floor(all / 0.075 + 0.5);
      float span = max(wideAcross(vec2(-n.y, n.x), dx, dy) / period, 0.02), x = s / period + 0.3;
      on *= (dashSum(x + span * 0.5) - dashSum(x - span * 0.5)) / span;
    }
    lay(vec3(1.0), look.z * on);
  }`
const PRINT = /* glsl */`
  {
    // To the right and towards the player, as on the table.
    vec2 at = (vPrint - 0.5) * vec2(1.0, -1.0) * printSize, dx = dFdx(at), dy = dFdy(at);
    #if BASE > 0
      lay(mix(shades[0], shades[1], dot(at + printSize * 0.5, printSize) / dot(printSize, printSize)), 1.0);
    #endif
    #if BASE == 1
      for (int i = 0; i < BUBBLES; i++) { vec2 p = at - bubbles[i].xy; float l = length(p); lay(vec3(1.0), 0.13 * below(l - bubbles[i].z, wideAcross(p / max(l, 1e-6), dx, dy))); }
    #endif
    #if BASE == 2
      vec4 shown = sRGBTransferOETF(texture2D(picture, at / printSize * crop + 0.5)); lay(shown.rgb, shown.a);
    #endif
    for (int i = 0; i < MARKS; i++) printMark(at - marks[i].xy, dx, dy, marks[i].zw, looks[i]);
    vec2 whole = vec2(textureSize(sheet, 0)), tx = dx * DENSITY, ty = dy * DENSITY; float wide = max(max(length(tx), length(ty)), 1e-6);
    for (int i = 0; i < WORDS; i++) {
      vec2 p = at - words[i].xy; if (any(greaterThan(abs(p), words[i].zw))) continue;
      vec2 got = textureGrad(sheet, ((p + words[i].zw) * DENSITY + cells[i].xy) / whole, tx / whole, ty / whole).rg;
      lay(vec3(1.0), cells[i].z * mix(below((0.5 - got.r) * REACH * 2.0, wide), got.g, smoothstep(0.5, 1.0, wide)));
    }
    ink.rgb /= max(ink.a, 1e-4); diffuseColor *= sRGBTransferEOTF(ink);
  }`

interface Base { shades: [string, string]; bubbles: Vector3[]; picture: ImageBitmap | null }
/**
 * A lit material with these marks, drawn for every pixel of the screen, so they are sharp from anywhere. It goes by the `uv` of the mesh, from 0 to 1
 * over all of `size`, and only takes the place of the colour map: light, shadows and fog are those of three.js. To add to it, call this
 * `onBeforeCompile` in your own and make a new `customProgramCacheKey` from this one.
 */
export function printed(size: [number, number], marks: Mark[], base: Base | null = null): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ transparent: !base }), words = marks.flatMap(k => k.words.filter(w => w.text.trim()).map(w => ({ ...w, x: k.x, z: k.z + (w.down ?? 0) }))), kind = !base ? 0 : base.picture ? 2 : 1
  const pic = base?.picture, picture = pic ? setup(new Texture(pic)) : null; if (picture) { picture.flipY = false; m.addEventListener('dispose', () => picture.dispose()) }
  const make = (): Record<string, { value: unknown }> => {
    const { sheet, cells } = lettering(words), wide = pic ? pic.width / pic.height / (size[0] / size[1]) : 1, some = <T>(l: T[], none: T) => (l.length ? l : [none])
    return {
      printSize: { value: new Vector2(...size) }, sheet: { value: sheet }, picture: { value: picture }, crop: { value: new Vector2(Math.min(1, 1 / wide), Math.min(1, wide)) }, bubbles: { value: base?.bubbles ?? [] },
      shades: { value: base?.shades.map(s => { const { r, g, b } = new Color(s).getRGB({ r: 0, g: 0, b: 0 } as Color, SRGBColorSpace); return new Vector3(r, g, b) }) ?? [] },
      marks: { value: some(marks.map(k => new Vector4(k.x, k.z, k.w / 2, k.h / 2)), new Vector4()) }, looks: { value: some(marks.map(k => new Vector4(k.radius, k.dash ? -k.line : k.line, ...k.alpha)), new Vector4()) },
      words: { value: some(words.map((w, i) => new Vector4(w.x, w.z, cells[i].w / DENSITY / 2, cells[i].h / DENSITY / 2)), new Vector4()) }, cells: { value: some(words.map((w, i) => new Vector3(cells[i].x, cells[i].y, w.alpha)), new Vector3()) },
    }
  }
  const defines = `#define BASE ${kind}\n#define MARKS ${marks.length || 1}\n#define WORDS ${words.length || 1}\n#define BUBBLES ${base?.bubbles.length ?? 0}\n#define DENSITY ${DENSITY}.0\n#define REACH ${REACH}.0`
  let uniforms: ReturnType<typeof make> | undefined
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms ??= make())
    s.vertexShader = s.vertexShader.replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nvarying vec2 vPrint;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPrint = uv;')
    s.fragmentShader = s.fragmentShader.replace('#include <map_pars_fragment>', `${defines}\n${PARS}`).replace('#include <map_fragment>', PRINT)
  }
  m.customProgramCacheKey = () => `printed ${defines}`
  return m
}

const shade = (hex: string, by: number) => `#${new Color(hex).offsetHSL(0, 0, by).getHexString()}`
/** The top of a mat, in the player's colour or with their own picture, with the plugin's zones marked on it. */
export function matTop(seat: number, info: MatInfo | null, zones: Zone[], slots: Slot[]): MeshLambertMaterial {
  const color = info?.color ?? '#4a5063', picture = info?.picture ?? null, marks = matMarks(zones, slots)
  const bubbles = Array.from({ length: 16 }, (_, k) => new Vector3(((k * 263 + seat * 90) % 1220) / 200 - MAT_W / 2, ((k * 181 + seat * 50) % 712) / 200 - MAT_D / 2, (30 + (k * 37) % 110) / 200))
  return printed([MAT_W, MAT_D], picture ? marks : [BORDER, ...marks], { shades: [shade(color, -0.1), shade(color, 0.12)], bubbles: picture ? [] : bubbles, picture })
}
/** The size of a shared zone beside the mats, and what is printed there. The table shows through. */
export const SHARED_SIZE: [number, number] = [CARD_W + 0.06, CARD_H + 0.06]
export function sharedTop(z: Zone): MeshLambertMaterial {
  const room = SHARED_SIZE[0] - 0.07, words: Words[] = [{ text: z.label, size: 0.105, room: [room, 0.14], alpha: 0.85, down: -0.05 }, { text: 'for everybody', size: 0.07, room: [room, 0.1], alpha: 0.85, thin: true, down: 0.075 }]
  return printed(SHARED_SIZE, [{ x: 0, z: 0, w: SHARED_SIZE[0] - 0.02, h: SHARED_SIZE[1] - 0.02, radius: 0.05, line: 0.015, alpha: [0.56, 0.35], words }])
}
