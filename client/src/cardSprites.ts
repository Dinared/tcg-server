import { BufferGeometry, DataTexture, Float32BufferAttribute, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MathUtils, NearestFilter, Scene, SRGBColorSpace, type Texture, Vector3 } from 'three'
import { CARD_H, CARD_T, CARD_W } from '../../shared/layout.ts'
import type { CardFront, CardView, SpritePair, SpriteSide } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'
import type { CardPose } from './actionCam.ts'
import { decodeGif, type Gif, isGif } from './gif.ts'
import { covers } from './holograms.ts'
import { options } from './options.ts'
import { fetchPicture } from './textures.ts'

/** A card as it is drawn in this picture: also one that an animation moves, or a copy of one that has left the table. */
export interface DrawnCard { id: string; /** Null for a copy. */ view: CardView | null; front: CardFront | null; faceUp: boolean; pose: CardPose }
export interface SpriteFrame {
  /** Every card drawn on the table, from `CardTable.drawn()`. Not those in a hand. */
  cards: Iterable<DrawnCard>
  /** Where the camera that draws the table is. */
  eye: Vector3
  /** During a close look with an animation, the cards that take part: no others have a sprite. Null when there is none. */
  only: ReadonlySet<string> | null
  /** No sprites at all, such as in a close look at a card to read it. */
  hidden: boolean
  /** The card you point at or drag. A sprite in front of it becomes faint. */
  pointed: string | null
}

/** Which picture of a pair is shown: the front, or the back. */
export type Side = 'front' | 'back'
/** Where the opaque art of a picture is, in pixels from its top left corner. `right` and `bottom` are just past the last pixel. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** How far the feet are from the middle of the card towards its printed top, as part of its height. */
const REACH = 0.4
/** The opaque art of a sprite fits within this part of the card's width and height, at full height. */
const FIT = { w: 0.8, h: 0.55 }
/** How thick a figure is, as part of the height of a card. One that is drawn smaller is thinner too. */
const THICK = 0.07
/** How bright the parts of a figure are. It has its own light, so that it can be read at any hour, and only this shows its shape. */
const SHADE = { face: 1, top: 1.12, side: 0.74, under: 0.5 }
/** The eye must be this far on the other side of a figure before that side's picture is shown, so that it does not flicker when seen from the edge. */
const BAND = 0.03
/** Pixels whose opacity (0 to 255) is at least this are opaque art. */
const OPAQUE = 128
/** How much is left of a sprite in front of the card you point at. */
const FAINT = 0.22
/** How long a fade takes, in seconds. */
const FADE = 0.25
/** Figures only change at whole multiples of this, in milliseconds, so that all of them together never draw the table more often. The second is for low graphics. */
const BEAT = 50, SLOW = 100
/** Pictures and pairs that nothing uses any more and that are still kept, for cards that come back. */
const SPARE = 6

/** Whether `q` lies on `v`, by where they belong: a card that flies past in an animation, or is dragged, covers nothing. */
const over = (v: CardView, q: CardView) => q.id !== v.id && !q.on && q.zone === TABLE && q.index > v.index && Math.abs(q.x - v.x) < CARD_W / 3 && Math.abs(q.z - v.z) < CARD_H / 5
/** The cards that get a sprite: face up, with one on the front, on the table, not attached to another card and not under one. One for each id, and only those in `only` when it is given. */
export function eligible(cards: Iterable<DrawnCard>, only: ReadonlySet<string> | null = null): DrawnCard[] {
  const all = [...cards], out: DrawnCard[] = [], ids = new Set<string>()
  for (const d of all) {
    if (!d.faceUp || !d.front?.sprite || ids.has(d.id) || (only && !only.has(d.id))) continue
    if (d.view && (d.view.zone !== TABLE || d.view.on)) continue
    if (all.some(q => d.view && q.view && over(d.view, q.view))) continue
    ids.add(d.id); out.push(d)
  }
  return out
}

/** The foot of the figure: the middle of the card, 40% of its height towards the printed top, just above the card. Turns with the card. */
export function anchorOf(pose: CardPose): Vector3 {
  return new Vector3(0, CARD_T, -REACH * CARD_H).multiplyScalar(pose.s).applyQuaternion(pose.q).add(pose.p)
}

/** The side that `eye` sees of a figure that faces the printed top: its front from there, its back from behind. Seen right from its edge or from straight above, the side before stays. */
export function sideOf(pose: CardPose, eye: Vector3, before: Side | null): Side {
  const view = eye.clone().sub(anchorOf(pose)), top = new Vector3(0, 0, -1).applyQuaternion(pose.q); top.y = 0
  const dot = top.normalize().dot(view.normalize())
  return dot > BAND ? 'front' : dot < -BAND ? 'back' : before ?? (dot < 0 ? 'back' : 'front')
}

/** How far a card is turned around the up direction. Its side edge stays level when it tumbles, so that is always known. */
export function turnOf(pose: CardPose): number {
  const side = new Vector3(1, 0, 0).applyQuaternion(pose.q); return Math.atan2(-side.z, side.x)
}

/** Where the opaque part of a picture lies, from its RGBA pixels, or null when there is no such pixel. */
export function opaqueBox(rgba: ArrayLike<number>, width: number, height: number): Box | null {
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3] >= OPAQUE) { left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1) }
  return right < 0 ? null : { left, top, right, bottom }
}

/**
 * A solid figure from a picture: each opaque pixel is a block, with its own colour on all sides. The picture is 1 wide and 1 high with the middle of its bottom at the origin, and the
 * figure is 1 thick around it; it looks towards +z. Null when nothing is opaque. Faces between blocks are left out, and blocks in a row share theirs.
 */
export function solidOf(rgba: ArrayLike<number>, width: number, height: number): BufferGeometry | null {
  const at: number[] = [], uv: number[] = [], tint: number[] = [], index: number[] = [], on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && rgba[(y * width + x) * 4 + 3] >= OPAQUE
  // Corners go against the clock, seen from outside: x and y in pixels, z, and where the colour is.
  const face = (shade: number, ...corners: [x: number, y: number, z: number, u: number, v: number][]) => {
    const n = at.length / 3; index.push(n, n + 1, n + 2, n, n + 2, n + 3)
    for (const [x, y, z, u, v] of corners) { at.push(x / width - 0.5, 1 - y / height, z); uv.push(u / width, 1 - v / height); tint.push(shade, shade, shade) }
  }
  /** Calls `add` for each unbroken run along a line. */
  const runs = (length: number, is: (i: number) => boolean, add: (from: number, to: number) => void) => { for (let i = 0, from = -1; i <= length; i++) { const yes = i < length && is(i); if (yes && from < 0) from = i; if (!yes && from >= 0) { add(from, i); from = -1 } } }
  const f = 0.5, b = -0.5
  for (let y = 0; y < height; y++) {
    // Rows reach over each other a little, or the table would shine through between them.
    const t = y - 0.02, l = y + 1.02, m = y + 0.5
    runs(width, x => on(x, y), (p, q) => { face(SHADE.face, [p, l, f, p, l], [q, l, f, q, l], [q, t, f, q, t], [p, t, f, p, t]); face(SHADE.face, [q, l, b, q, l], [p, l, b, p, l], [p, t, b, p, t], [q, t, b, q, t]) })
    runs(width, x => on(x, y) && !on(x, y - 1), (p, q) => face(SHADE.top, [p, y, f, p, m], [q, y, f, q, m], [q, y, b, q, m], [p, y, b, p, m]))
    runs(width, x => on(x, y) && !on(x, y + 1), (p, q) => face(SHADE.under, [p, y + 1, b, p, m], [q, y + 1, b, q, m], [q, y + 1, f, q, m], [p, y + 1, f, p, m]))
  }
  for (let x = 0; x < width; x++) {
    const m = x + 0.5
    runs(height, y => on(x, y) && !on(x - 1, y), (p, q) => face(SHADE.side, [x, q, b, m, q], [x, q, f, m, q], [x, p, f, m, p], [x, p, b, m, p]))
    runs(height, y => on(x, y) && !on(x + 1, y), (p, q) => face(SHADE.side, [x + 1, q, f, m, q], [x + 1, q, b, m, q], [x + 1, p, b, m, p], [x + 1, p, f, m, p]))
  }
  if (!index.length) return null
  const g = new BufferGeometry(); g.setIndex(index)
  for (const [name, list, size] of [['position', at, 3], ['uv', uv, 2], ['color', tint, 3]] as const) g.setAttribute(name, new Float32BufferAttribute(list, size))
  return g
}

/** One look of a figure, with what the graphics card needs of it, made when it is first shown. Equal pictures of an animation share one. */
interface Frame { rgba: Uint8ClampedArray; texture: Texture | null; solid: BufferGeometry | null }
/** A picture that may move: its frames, when each of them ends in milliseconds, and the box around the opaque art of all of them, so that the feet do not wander. */
interface Film { width: number; height: number; box: Box; frames: Frame[]; ends: number[] }
function filmOf({ width, height, frames }: Gif): Film | null {
  const film: Film = { width, height, box: { left: width, top: height, right: 0, bottom: 0 }, frames: [], ends: [] }, { box } = film, known = new Map<Frame, Uint32Array>(); let end = 0
  for (const { rgba, ms } of frames) {
    const words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4); let same = [...known].find(([, w]) => w.every((v, i) => v === words[i]))?.[0]
    if (!same) {
      same = { rgba, texture: null, solid: null }; known.set(same, words); const b = opaqueBox(rgba, width, height)
      if (b) { box.left = Math.min(box.left, b.left); box.top = Math.min(box.top, b.top); box.right = Math.max(box.right, b.right); box.bottom = Math.max(box.bottom, b.bottom) }
    }
    film.frames.push(same); film.ends.push(end += ms)
  }
  return box.right > box.left ? film : null
}
/** The picture for a frame: sharp pixels when it is enlarged, mipmapped when it is small. */
function textureOf(rgba: Uint8ClampedArray, width: number, height: number): Texture {
  const t = new DataTexture(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length), width, height)
  t.flipY = true; t.colorSpace = SRGBColorSpace; t.magFilter = NearestFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}
/** Which frame is shown at `now`, and how long until the next one. A picture that does not move never has a next one. */
export function frameAt(ends: readonly number[], now: number): { index: number; left: number } {
  if (ends.length < 2) return { index: 0, left: Infinity }
  const t = now % ends.at(-1)!, index = ends.findIndex(e => e > t); return { index, left: ends[index] - t }
}

/** Loads the pictures for a side: all of an animated GIF, and one of anything else. */
async function fetchSprite(url: string): Promise<Gif> {
  const res = await fetchPicture(url); if (!res.ok) throw new Error(`${res.status} for a picture`)
  const blob = await res.blob(), bytes = new Uint8Array(await blob.arrayBuffer()); if (isGif(bytes)) return decodeGif(bytes)
  const pic = await createImageBitmap(blob), { width, height } = pic, c = document.createElement('canvas'); c.width = width; c.height = height
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(pic, 0, 0); pic.close()
  return { width, height, frames: [{ rgba: g.getImageData(0, 0, width, height).data as Uint8ClampedArray, ms: 0 }] }
}

/** One picture of a side. Shared by every sprite that uses its address. */
interface Pic { url: string; users: number; film: Film | null; state: 'loading' | 'ready' | 'failed'; gone: boolean }
/** Keeps each picture once, however many sprites use it. Pictures that nothing uses are kept a few, then disposed. */
class Pictures {
  private all = new Map<string, Pic>()
  private changed: () => void; private load: (url: string) => Promise<Gif>
  constructor(changed: () => void, load: (url: string) => Promise<Gif>) { this.changed = changed; this.load = load }
  take(url: string): Pic {
    let p = this.all.get(url)
    if (!p) {
      const made: Pic = p = { url, users: 0, film: null, state: 'loading', gone: false }
      this.load(url).then(t => {
        if (made.gone) return
        made.film = filmOf(t); made.state = made.film ? 'ready' : 'failed'
        this.changed()
      }, () => { if (!made.gone) { made.state = 'failed'; this.changed() } })
    }
    this.all.delete(url); this.all.set(url, p); p.users++; return p
  }
  drop(url: string) {
    this.all.get(url)!.users--; let spare = 0
    for (const [k, p] of [...this.all].reverse()) if (!p.users && (++spare > SPARE || p.state !== 'ready')) { this.free(p); this.all.delete(k) }
  }
  clear() { for (const p of this.all.values()) this.free(p); this.all.clear() }
  private free(p: Pic) { p.gone = true; for (const q of p.film?.frames ?? []) { q.texture?.dispose(); q.solid?.dispose() } p.film = null }
}

/** Where one side of a pair is drawn: its pictures, their size in pixels, the feet as parts of the picture, and the nudge from the sprite. */
interface Look { film: Film; w: number; h: number; foot: [number, number]; at: SpriteSide }
/** A species' two pictures, and how big they are drawn: one scale for both, so that a swap never moves the feet. */
interface Pair { key: string; sp: SpritePair; users: number; state: 'loading' | 'ready' | 'failed'; pics: [Pic, Pic]; scale: number; looks: Record<Side, Look> | null }
/** A card's figure: one body in the scene that is reused for any card, and the pair and side it shows. */
interface Body { id: string; group: Group; mesh: Mesh<BufferGeometry, MeshBasicMaterial>; pair: Pair | null; side: Side | null; fade: number }

/** Stands a solid figure on each card in play, cut out of its pictures. It faces the printed top and does not turn to you: from there you see the front, from behind the back. */
export class CardSprites {
  private scene: Scene; private redraw: () => void; private now: () => number
  private pictures: Pictures
  private pairs = new Map<string, Pair>()
  private keys = new WeakMap<SpritePair, string>()
  private live = new Map<string, Body>()
  private spare: Body[] = []
  /** For a body that shows nothing. */
  private none = new BufferGeometry()
  private timer: ReturnType<typeof setTimeout> | undefined
  private last: number; private gone = false
  constructor(scene: Scene, redraw: () => void, load: (url: string) => Promise<Gif> = fetchSprite, now: () => number = () => performance.now()) {
    this.scene = scene; this.redraw = redraw; this.now = now; this.last = now()
    this.pictures = new Pictures(() => { for (const p of this.pairs.values()) this.settle(p); if (!this.gone) this.redraw() }, load)
  }

  /** Call it right before each picture that is drawn, once the cards and the camera are in their places. */
  update(f: SpriteFrame): void {
    if (this.gone) return
    const now = this.now(), dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000)); this.last = now
    const drawn = [...f.cards], want = f.hidden ? [] : eligible(drawn, f.only), at = f.pointed ? drawn.find(d => d.id === f.pointed) : undefined
    const points = at ? [-0.4, 0, 0.4].map(z => new Vector3(0, 0, z * CARD_H).multiplyScalar(at.pose.s).applyQuaternion(at.pose.q).add(at.pose.p)) : []
    // Everybody keeps still when less should move. Otherwise the table is drawn again when the next figure in the picture changes.
    const beat = options.quality === 'low' ? SLOW : BEAT, time = options.calm ? 0 : Math.floor(now / beat) * beat; let next = Infinity
    const seen = new Set<string>()
    for (const d of want) {
      const pair = this.pairFor(d.front!.sprite!), pose = d.pose
      let b = this.live.get(d.id)
      if (!b) { b = this.body(d.id); this.live.set(d.id, b); this.scene.add(b.group) }
      if (b.pair !== pair) { if (b.pair) b.pair.users--; b.pair = pair; pair.users++ }
      seen.add(d.id); b.group.name = d.id
      b.side = sideOf(pose, f.eye, b.side)
      const look = pair.state === 'ready' && pair.looks ? pair.looks[b.side] : null, face = new Vector3(0, 1, 0).applyQuaternion(pose.q)
      if (!look || face.y <= 0) { b.group.visible = false; continue }
      // Its own picture looks along the card, and the front is that of the figure turned around.
      const anchor = anchorOf(pose), W = look.w * pair.scale * pose.s, H = look.h * pair.scale * pose.s
      b.group.visible = true; b.group.position.copy(anchor); b.group.rotation.set(0, turnOf(pose) + (b.side === 'front' ? Math.PI : 0), 0)
      b.mesh.scale.set(W, H, THICK * CARD_H * Math.min(1, pair.sp.height) * pose.s); b.mesh.position.set(W * (0.5 - look.foot[0] + (look.at.x ?? 0)), H * (look.foot[1] - 1 + (look.at.y ?? 0)), 0)
      const { film } = look, { index, left } = frameAt(film.ends, time), frame = film.frames[index]; next = Math.min(next, time + left)
      b.mesh.geometry = frame.solid ??= solidOf(frame.rgba, film.width, film.height) ?? new BufferGeometry()
      if (!b.mesh.material.map) b.mesh.material.needsUpdate = true
      b.mesh.material.map = frame.texture ??= textureOf(frame.rgba, film.width, film.height)
      const covered = !!at && d.id !== f.pointed && points.some(q => covers(anchor, W, H, f.eye, q)), goal = covered ? FAINT : 1
      b.fade = options.calm ? goal : b.fade + MathUtils.clamp(goal - b.fade, -dt / FADE, dt / FADE)
      const m = b.mesh.material, faint = b.fade < 1; m.opacity = b.fade
      if (m.transparent !== faint) { m.transparent = faint; m.needsUpdate = true }
    }
    for (const [id, b] of this.live) if (!seen.has(id)) this.retire(id, b)
    this.trim()
    clearTimeout(this.timer); if (next < Infinity && !options.calm) this.timer = setTimeout(this.redraw, Math.ceil(next / beat) * beat - now)
  }

  /** Whether both pictures of this card are here, so that it needs no hologram art. */
  ready(front: CardFront | null): boolean {
    const sp = front?.sprite
    return !this.gone && !!sp && this.pairFor(sp).state === 'ready'
  }

  /** The side each sprite on the table shows now, by card id. */
  sides(): Map<string, Side> {
    const out = new Map<string, Side>()
    for (const [id, b] of this.live) if (b.group.visible && b.side) out.set(id, b.side)
    return out
  }

  /** Takes everything away, and throws away pictures that are still coming. */
  dispose(): void {
    this.gone = true; clearTimeout(this.timer)
    for (const b of [...this.live.values(), ...this.spare]) { b.group.removeFromParent(); b.mesh.material.dispose() }
    this.live.clear(); this.spare = []; this.pairs.clear(); this.pictures.clear(); this.none.dispose()
  }

  private pairFor(sp: SpritePair): Pair {
    let key = this.keys.get(sp)
    if (key === undefined) this.keys.set(sp, key = JSON.stringify(sp))
    let p = this.pairs.get(key)
    if (p) { this.pairs.delete(key); this.pairs.set(key, p); return p }
    p = { key, sp, users: 0, state: 'loading', pics: [this.pictures.take(sp.front.url), this.pictures.take(sp.back.url)], scale: 0, looks: null }
    this.pairs.set(key, p); this.settle(p); return p
  }
  /** Once both pictures have come, sizes them: the largest that fits both, at the height asked for. */
  private settle(p: Pair) {
    if (p.state !== 'loading' || p.pics.some(q => q.state === 'loading')) return
    const [a, b] = p.pics, h = p.sp.height
    if (a.state === 'failed' || b.state === 'failed' || !(h > 0)) p.state = 'failed'
    else {
      const fit = (s: Film) => Math.min(FIT.w * CARD_W / (s.box.right - s.box.left), FIT.h * CARD_H / (s.box.bottom - s.box.top))
      p.scale = Math.min(fit(a.film!), fit(b.film!)) * Math.min(1, h)
      p.looks = { front: lookOf(a, p.sp.front), back: lookOf(b, p.sp.back) }; p.state = 'ready'
    }
    if (!this.gone) this.redraw()
  }
  private trim() {
    if (this.pairs.size <= SPARE) return
    let spare = 0
    for (const [k, p] of [...this.pairs].reverse()) if (!p.users && ++spare > SPARE) { this.pairs.delete(k); for (const pic of p.pics) this.pictures.drop(pic.url) }
  }
  private body(id: string): Body {
    const b = this.spare.pop() ?? (() => {
      const mesh = new Mesh(this.none, new MeshBasicMaterial({ vertexColors: true }))
      mesh.castShadow = true; mesh.raycast = () => {}
      const group = new Group(); group.add(mesh)
      return { id, group, mesh, pair: null, side: null, fade: 1 }
    })()
    b.id = id; b.fade = 1; b.side = null; b.group.visible = true
    return b
  }
  private retire(id: string, b: Body) {
    b.group.removeFromParent(); b.mesh.material.map = null; b.mesh.geometry = this.none
    if (b.pair) b.pair.users--
    b.pair = null; this.live.delete(id); this.spare.push(b)
  }
}

/** The side's look: its picture, its size and where its feet are, as parts of the picture. */
function lookOf(p: Pic, at: SpriteSide): Look {
  const film = p.film!, { box, width, height } = film
  return { film, w: width, h: height, foot: [(box.left + box.right) / 2 / width, box.bottom / height], at }
}
