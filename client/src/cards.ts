import {
  BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, Quaternion, Vector3, type Material, type PerspectiveCamera, type Ray, type Scene, type Texture,
} from 'three'
import { CARD_H, CARD_T, CARD_W, type Seat, toTable } from '../../shared/layout.ts'
import { HAND, TABLE, type Zone } from '../../shared/zones.ts'
import type { CardView } from '../../shared/types.ts'
import { fan, tilt } from './figures.ts'
import { FrontCache, paint, sharp, type Front } from './textures.ts'

const Y = new Vector3(0, 1, 0)
const FACE_DOWN = new Quaternion(0, 0, 1, 0), STAND = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const yawQ = (a: number) => new Quaternion().setFromAxisAngle(Y, a)
/** A steady pseudo-random number in -1..1, for the slight untidiness of piles. */
const wobble = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1 }
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Rounded card lying flat, front up, top towards -z. Material groups: 0 front, 1 back, 2 edge.
 * An `open` body has no front of its own: the card's picture is drawn there instead.
 */
function cardGeometry(part: 'body' | 'open' | 'front'): BufferGeometry {
  const r = 0.03, hw = CARD_W / 2, hh = CARD_H / 2, ring: [number, number][] = []
  for (const [cx, cz, a0] of [[hw - r, hh - r, 0], [-hw + r, hh - r, 1], [-hw + r, -hh + r, 2], [hw - r, -hh + r, 3]])
    for (let i = 0; i <= 5; i++) { const a = (a0 + i / 5) * Math.PI / 2; ring.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]) }
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], g = new BufferGeometry(), n = ring.length
  const disc = (y: number, up: 1 | -1) => {
    for (let i = 1; i < n - 1; i++) for (const k of up > 0 ? [0, i + 1, i] : [0, i, i + 1]) {
      const [x, z] = ring[k]; pos.push(x, y, z); nor.push(0, up, 0); uv.push(0.5 + up * x / CARD_W, 0.5 - z / CARD_H)
    }
  }
  disc(CARD_T / 2, 1)
  const face = (n - 2) * 3
  if (part !== 'front') {
    disc(-CARD_T / 2, -1)
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n], nx = (a[1] - b[1]) * -1, nz = (b[0] - a[0]) * -1, l = Math.hypot(nx, nz) || 1
      for (const [q, y] of [[a, -1], [a, 1], [b, 1], [a, -1], [b, 1], [b, -1]] as const) { pos.push(q[0], y * CARD_T / 2, q[1]); nor.push(nx / l, 0, nz / l); uv.push(0, 0) }
    }
    if (part === 'body') g.addGroup(0, face, 0)
    g.addGroup(face, face, 1); g.addGroup(face * 2, n * 6, 2)
  }
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  return g
}

interface Pose { p: Vector3; q: Quaternion; s: number }
/** `view` poses are relative to the camera: your own hand. */
type Space = 'world' | 'view'
const pose = (): Pose => ({ p: new Vector3(), q: new Quaternion(), s: 1 })

export class Card {
  view: CardView
  now = pose(); from = pose(); space: Space = 'world'
  t = 1; dur = 0.4; delay = 0; lift = 0; side = 0
  front: Front | null = null
  mesh: Mesh | null = null
  damage: Group | null = null; shownDamage = 0; drop = 1
  y = 0
  waiting = false
  constructor(v: CardView) { this.view = v }
  get moving() { return this.t < 1 || this.drop < 1 }
}

const discGeometry = new CylinderGeometry(0.105, 0.105, 0.035, 36)
const discSide = new MeshLambertMaterial({ color: '#c9291d' })
const discs = new Map<number, Material[]>()
function disc(n: number, step: number): Material[] {
  let m = discs.get(n)
  if (!m) discs.set(n, m = [discSide, new MeshLambertMaterial({ map: paint(128, 128, g => {
    g.fillStyle = '#e4402f'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke()
    g.fillStyle = '#fff'; g.font = `bold ${String(n * step).length > 2 ? 44 : 56}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n * step), 64, 68)
  }) }), discSide])
  return m
}

/** Draws every card and moves it to where the game says it is. */
export class CardTable {
  readonly cards = new Map<string, Card>()
  readonly selected = new Set<string>()
  hovered: string | null = null
  /** Cards under the mouse while dragging: where each one should float. */
  dragged = new Map<string, Vector3>()
  /** True while the mouse holds the dragged cards. */
  holding = false
  dirty = true
  /** 1 when your hand is fully raised, 0 when it is tucked away. */
  raise = 0.5
  private scene: Scene
  private seats: Seat[]
  private me: number
  private zones: Map<string, Zone>; private step: number
  private cam: PerspectiveCamera
  private hold: (seat: number) => Pick<Pose, 'p' | 'q'>
  private cache = new FrontCache(() => { this.dirty = true })
  private frontGeometry = cardGeometry('front')
  /** Bodies with a black front, and bodies that carry a picture; on the table and in your hand. */
  private table: InstancedMesh[]; private held: InstancedMesh[]; private glow: InstancedMesh
  private counts = new Map<string, number>()

  constructor(scene: Scene, seats: Seat[], me: number, cam: PerspectiveCamera, back: Texture, capacity: number, zones: Zone[], step: number, hold: (seat: number) => Pick<Pose, 'p' | 'q'>) {
    this.hold = hold; this.zones = new Map(zones.map(z => [z.key, z])); this.step = step
    this.scene = scene; this.seats = seats; this.me = me; this.cam = cam
    const bodies = [cardGeometry('body'), cardGeometry('open')], edge = new Color('#d9d5cb')
    const make = (lit: boolean, n: number) => bodies.map(body => {
      const mats = lit
        ? [new MeshBasicMaterial({ color: '#000' }), sharp(new MeshLambertMaterial({ map: back })), new MeshLambertMaterial({ color: edge })]
        : [new MeshBasicMaterial({ color: '#000' }), sharp(new MeshBasicMaterial({ map: back })), new MeshBasicMaterial({ color: edge })]
      const m = new InstancedMesh(body, mats, n)
      m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.count = 0; scene.add(m)
      m.castShadow = m.receiveShadow = lit
      return m
    })
    this.table = make(true, capacity)
    this.held = make(false, capacity)
    this.glow = new InstancedMesh(this.frontGeometry, new MeshBasicMaterial({ color: '#ffd36b' }), capacity)
    this.glow.frustumCulled = false; this.glow.count = 0; scene.add(this.glow)
  }

  /** Takes a new set of views and starts the animations that lead to it. */
  sync(views: CardView[], opt: { shuffled?: string; instant?: boolean; moves?: [string, string][] } = {}) {
    const lost = new Map<string, Card[]>(), key = (v: CardView) => `${v.owner}/${v.zone}`, ids = new Set(views.map(v => v.id)), next = new Map<string, Card>(), used = new Set<Card>()
    const keep = (id: string, c: Card | undefined) => { if (c && ids.has(id) && !used.has(c) && !next.has(id)) { next.set(id, c); used.add(c) } }
    // Cards the server says have moved keep their body, even where their name changed. The rest is found by name.
    for (const [from, to] of opt.moves ?? []) keep(to, this.cards.get(from))
    for (const v of views) keep(v.id, this.cards.get(v.id))
    for (const [id, c] of this.cards) if (!used.has(c)) { const k = key(c.view); lost.set(k, [...lost.get(k) ?? [], c]); void id }
    this.cards.clear(); for (const id of [...this.selected]) if (!ids.has(id)) this.selected.delete(id)
    this.counts.clear()
    for (const v of views) this.counts.set(key(v), (this.counts.get(key(v)) ?? 0) + 1)
    this.stackTable(views)
    let order = 0
    for (const v of views) {
      let c = next.get(v.id)
      const fresh = !c
      // A card with a new id takes over any card that vanished from the same zone: after a shuffle nobody knows which was which.
      c ??= lost.get(key(v))?.shift() ?? new Card(v)
      this.cards.set(v.id, c)
      const old = c.view, y = this.heights.get(v.id) ?? 0
      const changed = old.zone !== v.zone || old.faceUp !== v.faceUp || old.x !== v.x || old.z !== v.z || old.turn !== v.turn || Math.abs(c.y - y) > 1e-4
        || (v.zone !== TABLE && (old.index !== v.index)) || (!this.holding && this.dragged.has(v.id))
      c.view = v; c.y = y
      this.setFront(c)
      if (v.damage !== c.shownDamage) this.setDamage(c)
      if (opt.instant || (fresh && old === v)) { c.t = 1; continue }
      const mixing = opt.shuffled === key(v) && v.zone !== HAND
      if (!changed && !mixing) continue
      const moved = old.zone !== v.zone
      this.start(c, {
        dur: mixing ? 0.75 : moved ? 0.55 : old.faceUp !== v.faceUp ? 0.5 : 0.28,
        delay: mixing ? (v.index % 26) * 0.012 : moved ? order++ * 0.08 : 0,
        lift: mixing ? 0 : moved ? 0.55 : old.faceUp !== v.faceUp ? 0.5 : old.turn !== v.turn ? 0.06 : 0,
        side: mixing ? (v.index % 2 ? 0.52 : -0.52) * (0.9 + 0.1 * wobble(v.index)) : 0,
      })
    }
    for (const list of lost.values()) for (const c of list) this.drop(c)
    if (!this.holding) this.dragged.clear(); else for (const id of [...this.dragged.keys()]) if (!ids.has(id)) this.dragged.delete(id)
    this.dirty = true
  }

  private start(c: Card, o: { dur: number; delay: number; lift: number; side: number }) {
    this.dirty = true
    const space: Space = c.view.zone === HAND && c.view.owner === this.me ? 'view' : 'world'
    c.from.p.copy(c.now.p); c.from.q.copy(c.now.q); c.from.s = c.now.s
    if (space === 'view') this.toView(c.from)
    Object.assign(c, o, { space, t: 0 })
  }
  private toView(p: Pose) { p.p.applyMatrix4(this.cam.matrixWorldInverse); p.q.premultiply(this.cam.quaternion.clone().invert()) }
  private toWorld(p: Pose) { p.p.applyQuaternion(this.cam.quaternion).add(this.cam.position); p.q.premultiply(this.cam.quaternion) }

  private setFront(c: Card) {
    const f = c.view.front
    if (!f) return // Keeps showing its old front until it has turned over; `update` then removes it.
    const next = this.cache.take(f)
    if (next === c.front) { next.users--; return }
    this.dropFront(c); c.front = next
    c.mesh = new Mesh(this.frontGeometry, next.lit)
    c.mesh.matrixAutoUpdate = false; c.mesh.receiveShadow = true; this.scene.add(c.mesh)
    // Give the picture a moment to arrive before the card turns over.
    c.waiting = true; const go = () => { c.waiting = false; this.dirty = true }
    next.ready.then(go); setTimeout(go, 350)
  }
  private dropFront(c: Card) { if (c.front) c.front.users--; c.front = null; c.mesh?.removeFromParent(); c.mesh = null }
  private drop(c: Card) { this.dropFront(c); c.damage?.removeFromParent() }

  private setDamage(c: Card) {
    const n = c.view.damage
    if (!n) { c.damage?.removeFromParent(); c.damage = null } else {
      if (!c.damage) { c.damage = new Group(); const m = new Mesh(discGeometry, disc(n, this.step)); m.castShadow = m.receiveShadow = true; c.damage.add(m); this.scene.add(c.damage) }
      (c.damage.children[0] as Mesh).material = disc(n, this.step)
      if (n > c.shownDamage) c.drop = 0
    }
    c.shownDamage = n
  }

  private heights = new Map<string, number>()
  /** Cards that overlap lie on top of each other, in the order they were put down. */
  private stackTable(views: CardView[]) {
    this.heights.clear()
    const below: { x: number; z: number; w: number; h: number; y: number }[] = []
    for (const v of views) if (v.zone === TABLE) {
      const w = v.turn % 2 ? CARD_H : CARD_W, h = v.turn % 2 ? CARD_W : CARD_H
      let y = 0.004 + CARD_T / 2
      for (const b of below) if (Math.abs(b.x - v.x) < (b.w + w) / 2 && Math.abs(b.z - v.z) < (b.h + h) / 2) y = Math.max(y, b.y + CARD_T + 0.0006)
      below.push({ x: v.x, z: v.z, w, h, y }); this.heights.set(v.id, y)
    }
  }

  /** Half height of the view at the distance where your hand is held. */
  private viewSize() { const d = 1.5, h = d * Math.tan(this.cam.fov * Math.PI / 360); return { d, h, w: h * this.cam.aspect } }
  private target(c: Card, out: Pose): Space {
    const v = c.view, seat = this.seats[v.owner], float = this.dragged.get(v.id)
    out.s = 1
    if (float) {
      out.p.copy(float); out.q.copy(yawQ(seat.yaw - v.turn * Math.PI / 2)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
      return 'world'
    }
    if (v.zone === TABLE) {
      out.p.set(v.x, c.y, v.z); out.q.copy(yawQ(seat.yaw - v.turn * Math.PI / 2)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
      return 'world'
    }
    if (v.zone !== HAND) {
      const z = this.zones.get(v.zone)!, at = toTable(seat, z.x, z.z), k = v.index + z.x * 700 + z.z * 100
      out.p.set(at.x + wobble(k) * 0.008, 0.004 + (v.index + 0.5) * (CARD_T + 0.0004), at.z + wobble(k + 0.5) * 0.008)
      out.q.copy(yawQ(seat.yaw + wobble(k + 0.25) * 0.02)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
      return 'world'
    }
    const n = this.counts.get(`${v.owner}/hand`) ?? 1, a = v.index - (n - 1) / 2
    if (v.owner === this.me) {
      const { d, h, w } = this.viewSize(), up = this.hovered === v.id
      const s = 0.6 * h / CARD_H, step = Math.min(CARD_W * s * 0.94, (1.3 * w) / n), bend = Math.min(0.04, 0.32 / n)
      out.s = up ? s * 1.35 : s
      const y = -h + s * CARD_H * (0.42 * this.raise - 0.3 * (1 - this.raise)) - a * a * step * bend * 0.45
      out.p.set(a * step, up ? -h + out.s * CARD_H / 2 + 0.012 : y, -d + v.index * 0.0022 + (up ? 0.1 : 0))
      if (up) out.p.x *= (d - 0.1) / d
      out.q.setFromAxisAngle(new Vector3(0, 0, 1), up ? 0 : -a * bend).multiply(STAND)
      return 'view'
    }
    // The others hold their cards towards themselves. Their fronts are black here, so walking around them reveals nothing.
    const { step, bend } = fan(n), hold = this.hold(v.owner)
    out.p.set(a * step, -a * a * step * bend * 0.5, a * 0.01).applyQuaternion(hold.q).add(hold.p)
    out.q.copy(hold.q).multiply(tilt(-a * bend)).multiply(STAND)
    return 'world'
  }

  /** Is this point of the screen (-1..1) on your hand? An open hand reaches higher, so it does not flicker. */
  overHand(x: number, y: number, open: boolean): boolean {
    const { h, w } = this.viewSize(), n = Math.max(1, this.counts.get(`${this.me}/hand`) ?? 0), s = 0.6 * h / CARD_H
    const half = Math.max(0.2, (Math.min(CARD_W * s * 0.94, (1.3 * w) / n) * (n - 1) + CARD_W * s) / 2 / w + 0.05)
    return Math.abs(x) < half && y < (open ? -0.42 : -0.66)
  }
  handSize(seat: number) { return this.counts.get(`${seat}/hand`) ?? 0 }

  /** Smoothly moves a card whose target changed without a game event (hover, drag). */
  nudge(id: string | null, dur = 0.14) { const c = id && this.cards.get(id); if (c) this.start(c, { dur, delay: 0, lift: 0, side: 0 }) }

  /** Advances the animations and writes all positions. Returns true while anything still moves. */
  update(dt: number): boolean {
    const nt = [0, 0], nh = [0, 0]
    let moving = false, ng = 0
    const goal = pose(), m = new Matrix4(), scale = new Vector3()
    for (const c of this.cards.values()) {
      const space = this.target(c, goal), float = this.dragged.has(c.view.id)
      if (c.t < 1 && !c.waiting) { if (c.delay > 0) c.delay -= dt; else c.t = Math.min(1, c.t + dt / c.dur) }
      if (float) {
        const k = 1 - Math.exp(-dt * 26)
        c.now.p.lerp(goal.p, k); c.now.q.slerp(goal.q, k); c.now.s += (goal.s - c.now.s) * k; c.t = 1; moving = true
      } else if (c.t < 1) {
        const e = ease(c.t), arc = Math.sin(Math.PI * c.t)
        c.now.p.lerpVectors(c.from.p, goal.p, e); c.now.q.slerpQuaternions(c.from.q, goal.q, e); c.now.s = c.from.s + (goal.s - c.from.s) * e
        if (space === 'view') this.toWorld(c.now); else c.now.p.y += arc * c.lift
        if (c.side) c.now.p.x += c.side * arc
        moving = true
      } else {
        c.now.p.copy(goal.p); c.now.q.copy(goal.q); c.now.s = goal.s
        if (space === 'view') this.toWorld(c.now)
        if (c.front && !c.view.front) this.dropFront(c)
      }
      m.compose(c.now.p, c.now.q, scale.setScalar(c.now.s))
      const inHand = c.view.owner === this.me && c.view.zone === HAND && !float
      const k = c.mesh ? 1 : 0
      if (inHand) this.held[k].setMatrixAt(nh[k]++, m); else this.table[k].setMatrixAt(nt[k]++, m)
      if (c.mesh) { c.mesh.matrix.copy(m); c.mesh.material = inHand ? c.front!.unlit : c.front!.lit }
      if (this.selected.has(c.view.id)) this.glow.setMatrixAt(ng++, m.compose(c.now.p, c.now.q, scale.set(1.07, 0.6, 1.05)))
      if (c.damage) {
        if (c.drop < 1) { c.drop = Math.min(1, c.drop + dt / 0.55); moving = true }
        const t = c.drop, bounce = t < 0.5 ? 1 - (t / 0.5) ** 2 : 0.18 * Math.sin((t - 0.5) / 0.5 * Math.PI)
        c.damage.position.copy(c.now.p).add(new Vector3(0, CARD_T / 2 + 0.0175 + bounce * 0.9, 0.2).applyQuaternion(yawQ(this.seats[c.view.owner].yaw)))
        c.damage.quaternion.copy(yawQ((this.seats[this.me]?.yaw ?? 0) + Math.PI / 2))
      }
    }
    for (const [mesh, n] of [[this.table[0], nt[0]], [this.table[1], nt[1]], [this.held[0], nh[0]], [this.held[1], nh[1]], [this.glow, ng]] as const) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true }
    this.dirty = false
    return moving
  }

  /** The nearest card under the mouse. */
  pick(ray: Ray, skip?: (c: Card) => boolean): Card | null {
    let best: Card | null = null, near = Infinity
    const o = new Vector3(), d = new Vector3(), inv = new Quaternion()
    for (const c of this.cards.values()) {
      if (skip?.(c)) continue
      inv.copy(c.now.q).invert()
      o.copy(ray.origin).sub(c.now.p).applyQuaternion(inv).divideScalar(c.now.s); d.copy(ray.direction).applyQuaternion(inv).divideScalar(c.now.s)
      if (Math.abs(d.y) < 1e-6) continue
      const t = -o.y / d.y
      if (t > 0 && t < near && Math.abs(o.x + d.x * t) < CARD_W / 2 && Math.abs(o.z + d.z * t) < CARD_H / 2) { near = t; best = c }
    }
    return best
  }
  get pictures() { return this.cache.size }
}
