import { Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MathUtils, NearestFilter, PlaneGeometry, type Quaternion, Scene, SRGBColorSpace, Texture, Vector3 } from 'three'
import { CARD_H, CARD_T, CARD_W } from '../../shared/layout.ts'
import type { CardFront, CardView, SpritePair, SpriteSide } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'
import type { CardPose } from './actionCam.ts'
import { covers } from './holograms.ts'
import { options } from './options.ts'
import { loadPicture } from './textures.ts'

/** A card as it is drawn in this picture: also one that an animation moves, or a copy of one that has left the table. */
export interface DrawnCard { id: string; /** Null for a copy. */ view: CardView | null; front: CardFront | null; faceUp: boolean; pose: CardPose }
export interface SpriteFrame {
  /** Every card drawn on the table, from `CardTable.drawn()`. Not those in a hand. */
  cards: Iterable<DrawnCard>
  /** Where the camera that draws the table is. */
  eye: Vector3
  /** Which way that camera looks over the table: `awayOf`. Without it, from the eye to each card. */
  away?: Vector3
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
/** A view this far along the printed top, or against it, picks that side. Between the two, the side is kept. */
const BAND = 0.15
/** A view that is less than this part of its whole length away from straight above keeps the side too. */
const OVERHEAD = 0.26
/** A view up to this angle from the length of the card leaves the picture in line with it. */
const ALONG = 35 * Math.PI / 180
/** Pixels whose opacity (0 to 255) is at least this are opaque art. */
const OPAQUE = 128
/** How much is left of a sprite in front of the card you point at. */
const FAINT = 0.22
/** How long a fade takes, in seconds. */
const FADE = 0.25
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

/** The side to show from `eye`: the front when the eye is on the printed top's side of the card, the back on the other. In between, or near overhead, the side before stays. */
export function sideOf(pose: CardPose, eye: Vector3, before: Side | null): Side {
  const at = anchorOf(pose), top = new Vector3(0, 0, -1).applyQuaternion(pose.q), view = eye.clone().sub(at), whole = view.length()
  top.y = 0; view.y = 0
  const flat = view.length(), turned = top.length()
  if (!flat || !turned || flat < OVERHEAD * whole) return before ?? 'front'
  const dot = top.dot(view) / (flat * turned)
  if (dot > BAND) return 'front'
  if (dot < -BAND) return 'back'
  return before ?? (dot < 0 ? 'back' : 'front')
}

/** The flat direction that is up on the screen of a camera. It does not jump when the camera looks straight down, as the way it looks would. */
export function awayOf(camera: Quaternion): Vector3 {
  const a = new Vector3(0, 0, -1).applyQuaternion(camera).add(new Vector3(0, 1, 0).applyQuaternion(camera)); a.y = 0; return a.normalize()
}
/** How the picture is turned around the up direction. Seen along the card, its feet stay in line with the printed top edge; from further to the side it turns to the viewer, so it is never seen from its edge. */
export function turnOf(pose: CardPose, away: Vector3): number {
  // The side edge of a card stays level when it tumbles, so its own turn is always known.
  const side = new Vector3(1, 0, 0).applyQuaternion(pose.q), own = Math.atan2(-side.z, side.x), facing = Math.atan2(-away.x, -away.z)
  const off = facing - own, rel = off - Math.round(off / Math.PI) * Math.PI
  return facing - rel + Math.sign(rel) * MathUtils.smoothstep(Math.abs(rel), ALONG, Math.PI / 2) * Math.PI / 2
}

/** Where the opaque part of a picture lies, from its RGBA pixels, or null when there is no such pixel. */
export function opaqueBox(rgba: ArrayLike<number>, width: number, height: number): Box | null {
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3] >= OPAQUE) { left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1) }
  return right < 0 ? null : { left, top, right, bottom }
}

interface Shape { box: Box; width: number; height: number }
/** Reads a loaded picture's pixels. A picture may carry its own `rgba` instead, as in tests. */
function shapeOf(t: Texture): Shape | null {
  try {
    const image = t.image as CanvasImageSource & { width: number; height: number; rgba?: Uint8ClampedArray }, { width, height } = image
    let rgba = image.rgba
    if (!rgba) { const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(image, 0, 0); rgba = g.getImageData(0, 0, width, height).data }
    const box = opaqueBox(rgba, width, height)
    return box && { box, width, height }
  } catch { return null }
}

/** Loads a picture for a sprite: sharp pixels when it is enlarged, mipmapped when it is small. */
async function fetchSprite(url: string): Promise<Texture> {
  // On a canvas, as pictures that come straight from a file are not turned the right way up for the graphics card.
  const pic = await loadPicture(url), c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height; c.getContext('2d', { willReadFrequently: true })!.drawImage(pic, 0, 0); pic.close()
  const t = new Texture(c)
  t.colorSpace = SRGBColorSpace; t.magFilter = NearestFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}

/** One picture of a side. Shared by every sprite that uses its address. */
interface Pic { url: string; users: number; texture: Texture | null; shape: Shape | null; state: 'loading' | 'ready' | 'failed'; gone: boolean }
/** Keeps each picture once, however many sprites use it. Pictures that nothing uses are kept a few, then disposed. */
class Pictures {
  private all = new Map<string, Pic>()
  private changed: () => void; private load: (url: string) => Promise<Texture>
  constructor(changed: () => void, load: (url: string) => Promise<Texture>) { this.changed = changed; this.load = load }
  take(url: string): Pic {
    let p = this.all.get(url)
    if (!p) {
      const made: Pic = p = { url, users: 0, texture: null, shape: null, state: 'loading', gone: false }
      this.load(url).then(t => {
        if (made.gone) { t.dispose(); return }
        const shape = shapeOf(t); made.state = shape ? 'ready' : 'failed'
        if (shape) { made.texture = t; made.shape = shape } else t.dispose()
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
  private free(p: Pic) { p.gone = true; p.texture?.dispose(); p.texture = null }
}

/** Where one side of a pair is drawn: its picture, its size in pixels, the feet as parts of the picture, and the nudge from the sprite. */
interface Look { texture: Texture; w: number; h: number; foot: [number, number]; at: SpriteSide }
/** A species' two pictures, and how big they are drawn: one scale for both, so that a swap never moves the feet. */
interface Pair { key: string; sp: SpritePair; users: number; state: 'loading' | 'ready' | 'failed'; pics: [Pic, Pic]; scale: number; looks: Record<Side, Look> | null }
/** A card's picture: one body in the scene that is reused for any card, and the pair and side it shows. */
interface Body { id: string; group: Group; mesh: Mesh<PlaneGeometry, MeshBasicMaterial>; pair: Pair | null; side: Side | null; fade: number }

/** Stands a picture of the figure on each card in play: its front or its back, by where you look from. */
export class CardSprites {
  private scene: Scene; private redraw: () => void; private now: () => number
  private pictures: Pictures
  private pairs = new Map<string, Pair>()
  private keys = new WeakMap<SpritePair, string>()
  private live = new Map<string, Body>()
  private spare: Body[] = []
  private plane = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
  private last: number; private gone = false
  constructor(scene: Scene, redraw: () => void, load: (url: string) => Promise<Texture> = fetchSprite, now: () => number = () => performance.now()) {
    this.scene = scene; this.redraw = redraw; this.now = now; this.last = now()
    this.pictures = new Pictures(() => { for (const p of this.pairs.values()) this.settle(p); if (!this.gone) this.redraw() }, load)
  }

  /** Call it right before each picture that is drawn, once the cards and the camera are in their places. */
  update(f: SpriteFrame): void {
    if (this.gone) return
    const now = this.now(), dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000)); this.last = now
    const drawn = [...f.cards], want = f.hidden ? [] : eligible(drawn, f.only), at = f.pointed ? drawn.find(d => d.id === f.pointed) : undefined
    const points = at ? [-0.4, 0, 0.4].map(z => new Vector3(0, 0, z * CARD_H).multiplyScalar(at.pose.s).applyQuaternion(at.pose.q).add(at.pose.p)) : []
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
      // The picture stands on the anchor, in line with the card or turned to the eye, and tilted up when the eye is high, so it can be read from above.
      const anchor = anchorOf(pose), W = look.w * pair.scale * pose.s, H = look.h * pair.scale * pose.s, dx = f.eye.x - anchor.x, dz = f.eye.z - anchor.z, yaw = turnOf(pose, f.away ?? new Vector3(-dx, 0, -dz))
      // How high the eye is, as seen along the way the picture faces: only so does tilting keep its feet in line with the card.
      const high = Math.min(Math.PI / 2, Math.atan2(f.eye.y - anchor.y, dx * Math.sin(yaw) + dz * Math.cos(yaw)))
      b.group.visible = true; b.group.position.copy(anchor); b.group.rotation.set(-MathUtils.clamp((high - 0.4) / 0.6, 0, 1) * high, yaw, 0, 'YXZ')
      b.mesh.scale.set(W, H, 1); b.mesh.position.set(W * (0.5 - look.foot[0] + (look.at.x ?? 0)), H * (look.foot[1] - 1 + (look.at.y ?? 0)), 0)
      if (b.mesh.material.map !== look.texture) { b.mesh.material.map = look.texture; b.mesh.material.needsUpdate = true }
      const covered = !!at && d.id !== f.pointed && points.some(q => covers(anchor, W, H, f.eye, q)), goal = covered ? FAINT : 1
      b.fade = options.calm ? goal : b.fade + MathUtils.clamp(goal - b.fade, -dt / FADE, dt / FADE)
      b.mesh.material.opacity = b.fade
    }
    for (const [id, b] of this.live) if (!seen.has(id)) this.retire(id, b)
    this.trim()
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
    this.gone = true
    for (const b of [...this.live.values(), ...this.spare]) { b.group.removeFromParent(); b.mesh.material.dispose() }
    this.live.clear(); this.spare = []; this.pairs.clear(); this.pictures.clear(); this.plane.dispose()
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
      const fit = (s: Shape) => Math.min(FIT.w * CARD_W / (s.box.right - s.box.left), FIT.h * CARD_H / (s.box.bottom - s.box.top))
      p.scale = Math.min(fit(a.shape!), fit(b.shape!)) * Math.min(1, h)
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
      const mesh = new Mesh(this.plane, new MeshBasicMaterial({ transparent: true, depthWrite: false }))
      mesh.raycast = () => {}
      const group = new Group(); group.add(mesh)
      return { id, group, mesh, pair: null, side: null, fade: 1 }
    })()
    b.id = id; b.fade = 1; b.side = null; b.group.visible = true
    return b
  }
  private retire(id: string, b: Body) {
    b.group.removeFromParent(); b.mesh.material.map = null
    if (b.pair) b.pair.users--
    b.pair = null; this.live.delete(id); this.spare.push(b)
  }
}

/** The side's look: its picture, its size and where its feet are, as parts of the picture. */
function lookOf(p: Pic, at: SpriteSide): Look {
  const { box, width, height } = p.shape!
  return { texture: p.texture!, w: width, h: height, foot: [(box.left + box.right) / 2 / width, box.bottom / height], at }
}
