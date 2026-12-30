import {
  BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, Plane, PlaneGeometry, Quaternion, Vector3, type Material, type Object3D, type PerspectiveCamera, type Ray, type Scene, type Texture,
} from 'three'
import { type Box, CARD_H, CARD_T, CARD_W, handOnScreen, pileAt, type Seat, toTable } from '../../shared/layout.ts'
import type { RoomInfo } from '../../shared/messages.ts'
import { asideOf, change, type Ours, places, vitalsOf } from '../../shared/ours.ts'
import { cell, HAND, SHARED, TABLE, type Zone } from '../../shared/zones.ts'
import type { CardFront, CardView } from '../../shared/types.ts'
import type { DrawnCard } from './cardSprites.ts'
import { counterDie } from './dice.ts'
import { AFAR, asideScrap, type Drawing, SCRAP, scrap, scrapAt, sideOf } from './paper.ts'
import { fan, tilt } from './figures.ts'
import { onTop } from './onTop.ts'
import { options } from './options.ts'
import type { CardPose } from './actionCam.ts'
import { FrontCache, paint, sharp, type Front } from './textures.ts'

const Y = new Vector3(0, 1, 0), TUMBLE = new Vector3(1, 0.3, 0.6).normalize()
/** A tapped card swings a little too far and settles. */
const heavy = (t: number) => { const k = t - 1; return 1 + 2.1 * k ** 3 + 1.1 * k ** 2 }
const FACE_DOWN = new Quaternion(0, 0, 1, 0), STAND = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const UNDER = new Matrix4().makeRotationFromQuaternion(new Quaternion(0, 0, 1, 0))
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
/** A card drawn at another pose, with a copy of its front when no live card of it is left. */
interface Over { p: Vector3; q: Quaternion; s: number; front: Front | null; mesh: Mesh | null; /** What the card was when playback took it. */ info: CardFront | null; /** Which way its player looks. */ facing: number }
/** `view` poses are relative to the camera: your own hand. */
type Space = 'world' | 'view'
const pose = (): Pose => ({ p: new Vector3(), q: new Quaternion(), s: 1 })
/** Scratch space for where a card is drawn, so that reading the poses makes no new objects. */
const OFFSET = new Vector3()

export class Card {
  view: CardView
  now = pose(); from = pose(); space: Space = 'world'
  /** Only turns, in its own place. */
  tap = false
  t = 1; dur = 0.4; delay = 0; lift = 0; side = 0
  front: Front | null = null
  /** Name of the card on the front. */
  name = ''
  mesh: Mesh | null = null
  /** Counters, note and marks lying on the card. */
  extras: Group | null = null; shown = ''; drop = 1
  back: { front: Front; mesh: Mesh } | null = null
  y = 0
  waiting = false
  /** Was drawn in your hand. */
  held = false
  constructor(v: CardView) { this.view = v }
  get moving() { return this.t < 1 || this.drop < 1 }
}

/** How much of a note sticks out from under its card, and how far it goes in under it. */
const NOTE = { wide: 0.58, out: 0.145, tuck: 0.03 }
/** A note with the edge of the card at the origin, sticking out towards +z. It comes out from between the faces of the card and then bends up, so that it lies over a card in the next row. All that is written is on the part that shows. */
const noteGeometry = (() => {
  const rows = [[-NOTE.tuck, 0], [0, 0], [0.05, CARD_T / 2 + 0.003], [NOTE.out, CARD_T / 2 + 0.003]], g = new PlaneGeometry(NOTE.wide, 1, 1, rows.length - 1).rotateX(-Math.PI / 2), { position, uv } = g.attributes
  rows.forEach(([z, y], j) => { for (const i of [j * 2, j * 2 + 1]) { position.setY(i, y); position.setZ(i, z); uv.setY(i, Math.min(1, 1 - z / NOTE.out)) } })
  g.computeVertexNormals(); return g
})()
/** How high papers lie on a card. */
const FLAT = CARD_T / 2 + 0.001
const PAINT: Record<string, string> = { white: '#f3f1ea', red: '#dc3b2b', orange: '#ee8522', yellow: '#f2cf3a', green: '#37a04a', blue: '#2f74d0', indigo: '#4a45b8', violet: '#a35bd6', purple: '#7a2f92', black: '#26272d' }
/** A piece of paper with what a counter says on it, in its colour. White counters are written in black. */
const slip = (id: string, color: string, what: { text?: string; draw?: Drawing }) => scrap(id, what, PAINT[color], color === 'white' ? '#1d1c22' : `#${new Color(PAINT[color]).multiplyScalar(['yellow', 'orange'].includes(color) ? 0.35 : 0.6).getHexString()}`)
/** Damage counters, by what they are worth. Each paper in a pile lies this much higher and further aside than the one below it, so that they can be counted. */
const CHIPS: [color: string, size: number][] = [['yellow', 0.85], ['orange', 0.95], ['red', 1.1]], PILE = { up: 0.013, aside: 0.034 }
/** Lies over a card that is beaten: it darkens, with a red X from corner to corner. */
const beatenGeometry = new PlaneGeometry(CARD_W, CARD_H).rotateX(-Math.PI / 2)
let beaten: Material | null = null
const beatenCover = () => beaten ??= new MeshBasicMaterial({ transparent: true, depthWrite: false, map: paint(315, 440, g => {
  g.fillStyle = 'rgba(0, 0, 0, 0.62)'; g.beginPath(); g.roundRect(0, 0, 315, 440, 15); g.fill()
  g.lineCap = 'round'; for (const [ink, wide] of [['#3a0705', 46], ['#e3281c', 34]] as const) { g.strokeStyle = ink; g.lineWidth = wide; g.beginPath(); g.moveTo(45, 65); g.lineTo(270, 375); g.moveTo(270, 65); g.lineTo(45, 375); g.stroke() }
}) })
function notePaper(text: string): Mesh {
  return new Mesh(noteGeometry, new MeshLambertMaterial({ map: paint(464, 116, g => {
    g.fillStyle = '#fff3b0'; g.fillRect(0, 0, 464, 116); g.fillStyle = '#2b2820'; g.textBaseline = 'middle'; g.textAlign = 'center'
    for (const size of [52, 40, 32, 25]) {
      g.font = `600 ${size}px system-ui`; const lines = ['']
      for (const w of text.split(' ')) { const now = `${lines.at(-1)} ${w}`.trim(); if (g.measureText(now).width > 444 && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = now }
      if (lines.length * size * 1.12 > 112 && size > 25) continue
      lines.forEach((l, i) => g.fillText(l, 232, 60 + (i - (lines.length - 1) / 2) * size * 1.12, 448)); break
    }
  }) }))
}

/** Draws every card and moves it to where the game says it is. */
export class CardTable {
  readonly cards = new Map<string, Card>()
  readonly selected = new Set<string>()
  hovered: string | null = null
  /** The card on the table that you point at. */
  pointed: string | null = null
  /** A card in your hand, a prize or the top of a pile that you clicked, to choose what to do with it. */
  focus: string | null = null
  /** Cards under the mouse while dragging: where each one should float. */
  dragged = new Map<string, Vector3>()
  /** True while the mouse holds the dragged cards. */
  holding = false
  dirty = true
  /** While true, your own hand is not drawn: a close look at the table needs the room. */
  private shut = false
  get closeUp() { return this.shut }
  set closeUp(on: boolean) { if (on !== this.shut) { this.shut = on; this.dirty = true } }
  /** Where other players just moved a card of theirs. Empty when they moved many at once. */
  touched: { seat: number; p: Vector3 }[] = []
  /** 1 when your hand is fully raised, 0 when it is tucked away. */
  raise = 0.5
  /** The yaw of whoever reads the paper with the HP of a card, or null when it has none. */
  paperOf: (id: string) => number | null = () => null
  private scene: Scene
  private seats: Seat[]
  private me: number
  private zones: Map<string, Zone>; private worth: Record<string, number>; private spots: Record<string, [number, number]> = {}; private ours: Ours | null
  /** The edge of the table, where shared zones begin. */
  edge = 0
  private cam: PerspectiveCamera
  private hold: (seat: number) => Pick<Pose, 'p' | 'q'>
  private cache = new FrontCache(() => { this.dirty = true })
  private frontGeometry = cardGeometry('front')
  /** Bodies with a black front, and bodies that carry a picture; on the table and in your hand. */
  private table: InstancedMesh[]; private held: InstancedMesh[]; private glow: InstancedMesh[]
  private counts = new Map<string, number>()
  /** Cards drawn elsewhere for a moment, by id. */
  private over = new Map<string, Over>()
  private drawnList: DrawnCard[] = []; private drawnScratch = pose()

  constructor(scene: Scene, seats: Seat[], me: number, cam: PerspectiveCamera, back: Texture, capacity: number, info: Pick<RoomInfo, 'zones' | 'worth' | 'cardActions' | 'ours'>, hold: (seat: number) => Pick<Pose, 'p' | 'q'>) {
    this.hold = hold; this.zones = new Map(info.zones.map(z => [z.key, z])); this.worth = info.worth; this.ours = info.ours
    for (const a of info.cardActions) if (a.kind === 'ADDCOUNTER' && a.x !== undefined && a.y !== undefined) this.spots[a.color ?? 'white'] = [a.x, a.y]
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
    this.held = make(false, capacity); for (const m of this.held) onTop(m, true)
    this.glow = [false, true].map(hand => { const m = new InstancedMesh(this.frontGeometry, new MeshBasicMaterial({ color: '#ffd36b' }), capacity); m.frustumCulled = false; m.count = 0; scene.add(m); onTop(m, hand); return m })
  }

  /** Takes a new set of views and starts the animations that lead to it. */
  sync(views: CardView[], opt: { shuffled?: string; instant?: boolean; moves?: [string, string][] } = {}) {
    if (options.calm) opt = { ...opt, instant: true }
    const lost = new Map<string, Card[]>(), key = (v: CardView) => `${v.holder}/${v.zone}`, ids = new Set(views.map(v => v.id)), next = new Map<string, Card>(), used = new Set<Card>()
    const keep = (id: string, c: Card | undefined) => { if (c && ids.has(id) && !used.has(c) && !next.has(id)) { next.set(id, c); used.add(c) } }
    // Cards the server says have moved keep their body, even where their name changed. The rest is found by name.
    for (const [from, to] of opt.moves ?? []) keep(to, this.cards.get(from))
    for (const v of views) keep(v.id, this.cards.get(v.id))
    for (const [id, c] of this.cards) if (!used.has(c)) { const k = key(c.view); lost.set(k, [...lost.get(k) ?? [], c]); void id }
    this.cards.clear(); for (const id of [...this.selected]) if (!ids.has(id)) this.selected.delete(id)
    this.counts.clear()
    for (const v of views) this.counts.set(key(v), (this.counts.get(key(v)) ?? 0) + 1)
    this.stackTable(views)
    let order = 0; this.touched = []
    for (const v of views) {
      let c = next.get(v.id)
      const fresh = !c
      // A card with a new id takes over any card that vanished from the same zone: after a shuffle nobody knows which was which.
      c ??= lost.get(key(v))?.shift() ?? new Card(v)
      this.cards.set(v.id, c)
      const old = c.view, y = this.heights.get(v.id) ?? 0
      const changed = old.zone !== v.zone || old.faceUp !== v.faceUp || old.x !== v.x || old.z !== v.z || old.turn !== v.turn || old.hover !== v.hover || old.holder !== v.holder || Math.abs(c.y - y) > 1e-4
        || (v.zone !== TABLE && (old.index !== v.index)) || (!this.holding && this.dragged.has(v.id))
      // A selection never mixes places, so a card that goes elsewhere leaves it.
      if (old.zone !== v.zone) this.selected.delete(v.id)
      c.view = v; c.y = y
      this.setFront(c)
      this.setExtras(c)
      if (opt.instant || (fresh && old === v)) {
        // New cards, such as tokens, grow out of the table.
        if (!opt.instant && v.zone === TABLE) { this.target(c, c.now); c.now.s = 0.02; c.now.p.y += 0.25; this.start(c, { dur: 0.45, delay: 0, lift: 0, side: 0, tap: false }) } else c.t = 1
        continue
      }
      const mixing = (opt.shuffled === key(v) || opt.shuffled === `*/${v.zone}`) && v.zone !== HAND
      if (!changed && !mixing) continue
      if (v.holder !== this.me && v.holder !== SHARED && old.holder === v.holder && (old.zone !== v.zone || (v.zone === TABLE && (old.x !== v.x || old.z !== v.z || old.turn !== v.turn || old.faceUp !== v.faceUp)))) {
        const at = pose(); if (v.zone === HAND) at.p.copy(c.now.p); else this.target(c, at)
        this.touched.push({ seat: v.holder, p: at.p })
      }
      const moved = old.zone !== v.zone, tap = !moved && old.turn !== v.turn && old.x === v.x && old.z === v.z && old.faceUp === v.faceUp
      this.start(c, {
        tap, dur: mixing ? 0.75 : tap ? 0.38 : moved ? 0.55 : old.faceUp !== v.faceUp ? 0.5 : 0.28,
        delay: mixing ? (v.index % 26) * 0.012 : moved ? order++ * 0.08 : 0,
        lift: mixing ? 0 : moved ? 0.55 : old.faceUp !== v.faceUp ? 0.5 : old.turn !== v.turn ? 0.06 : 0,
        side: mixing ? (v.index % 2 ? 0.52 : -0.52) * (0.9 + 0.1 * wobble(v.index)) : 0,
      })
    }
    if (this.touched.length > 3) this.touched = []
    for (const list of lost.values()) for (const c of list) this.drop(c)
    if (!this.holding) this.dragged.clear(); else for (const id of [...this.dragged.keys()]) if (!ids.has(id)) this.dragged.delete(id)
    this.dirty = true
  }

  private start(c: Card, o: { dur: number; delay: number; lift: number; side: number; tap: boolean }) {
    this.dirty = true
    const space: Space = c.view.zone === HAND && c.view.holder === this.me ? 'view' : 'world'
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
    // A better picture of the same card: the old one stays until it is here.
    if (c.front && c.name === f.name && !next.loaded) { void next.ready.then(() => { next.users--; if (c.front && c.view.front === f) this.setFront(c) }); return }
    c.name = f.name
    this.dropFront(c); c.front = next
    c.mesh = new Mesh(this.frontGeometry, next.lit)
    c.mesh.matrixAutoUpdate = false; c.mesh.receiveShadow = true; this.scene.add(c.mesh)
    // Give the picture a moment to arrive before the card turns over.
    c.waiting = true; const go = () => { c.waiting = false; this.dirty = true }
    next.ready.then(go); setTimeout(go, 350)
  }
  private dropFront(c: Card) { if (c.front) c.front.users--; c.front = null; c.mesh?.removeFromParent(); c.mesh = null }
  private drop(c: Card) { this.dropFront(c); c.extras?.removeFromParent(); this.dropBack(c) }
  private dropBack(c: Card) { if (c.back) { c.back.front.users--; c.back.mesh.removeFromParent(); c.back = null } }

  /** Puts counters where the plugin wants them, the note under the bottom edge, sticking out, and shows the card's own back. */
  private setExtras(c: Card) {
    const v = c.view, dead = !!vitalsOf(this.ours, v)?.beaten, t = this.ours?.tax, tax = t && v.tax && this.zones.get(v.zone)?.label === t.zone ? v.tax : 0, now = v.zone === TABLE || tax ? JSON.stringify([v.counters, v.note, v.still, v.back, tax, tax && v.index, dead]) : ''; if (now === c.shown || !now && !c.shown) return
    const before = c.shown ? JSON.parse(c.shown) as [Record<string, number>] : [{} as Record<string, number>]
    if (c.extras) { c.extras.removeFromParent(); for (const m of c.extras.children as Mesh[]) if (m.geometry === noteGeometry) { (m.material as MeshLambertMaterial).map?.dispose(); (m.material as MeshLambertMaterial).dispose() } c.extras = null }
    c.shown = now; this.dropBack(c); if (!now) return
    const g = new Group(), add = (m: Mesh | Group, x: number, y: number, h: number, upright: boolean) => { m.position.set((x - 0.5) * CARD_W, h, (y - 0.5) * CARD_H); m.userData.upright = upright; m.userData.h = h; m.castShadow = m.receiveShadow = true; g.add(m) }
    let row = 0, states = 0
    for (const [color, n] of Object.entries(v.counters)) {
      const own = this.ours?.counters[color], was = before[0][color] ?? 0
      if (own?.chips) {
        // One stack for each worth. Chips that were not there before drop onto their stack.
        const all = change(n, own.chips).reverse(), old = new Map(change(was, own.chips).map(q => [q.chip, q.n])), at = own.at ?? this.spots[color] ?? [0.5, 0.5]
        all.forEach(({ chip, n: k }, i) => {
          const pile = (i - (all.length - 1) / 2) * 0.36
          const [paint, size] = CHIPS[Math.min(CHIPS.length - 1, own.chips!.length - 1 - own.chips!.indexOf(chip))]
          for (let j = 0; j < k; j++) {
            const m = slip(`${v.id} ${chip} ${j}`, paint, { text: String(chip * (own.worth ?? 1)) }); m.scale.setScalar(size)
            const off = (j - (k - 1) / 2) * PILE.aside; add(m, at[0] + pile + off / CARD_W, at[1] + off / CARD_H, FLAT + PILE.up * j, true); m.userData.scrap = { aside: pile * CARD_W + off, away: -off }
            if (n > was && j >= (old.get(chip) ?? 0)) { m.userData.fresh = true; c.drop = 0 }
          }
        })
        continue
      }
      if (own?.die) {
        const { mesh, h } = counterDie(n, own.die), at = own.at ?? this.spots[color] ?? [0.8, 0.7], die = new Group()
        die.add(mesh); add(die, at[0], at[1], CARD_T / 2 + h, true); mesh.castShadow = mesh.receiveShadow = true
        if (n !== was) { die.userData.fresh = true; die.userData.rest = mesh.quaternion.clone(); c.drop = 0 }
        continue
      }
      const at = own?.at ?? this.spots[color] ?? [0.18 + (row % 4) * 0.21, 0.36 + Math.floor(row++ / 4) * 0.22], m = own?.marker ? slip(`${v.id} ${color}`, own.marker === 'poison' ? 'purple' : 'red', { draw: own.marker, ...(n > 1 ? { text: String(n) } : {}) }) : slip(`${v.id} ${color}`, color, { text: String(n * (this.worth[color] ?? 1)) })
      add(m, at[0], at[1], FLAT, true); m.userData.scrap = { state: states++ }; m.userData.fresh = n > was; if (m.userData.fresh) c.drop = 0
    }
    if (dead) { const m = new Mesh(beatenGeometry, beatenCover()); add(m, 0.5, 0.5, CARD_T / 2 + 0.002, false); m.castShadow = m.receiveShadow = false }
    // Cards beside each other there show little more than their left edge, so each has it a bit lower than the one before.
    if (tax) add(slip(`${v.id} tax`, 'orange', { text: `+${tax}` }), 0.16, 0.13 + (v.index % 3) * 0.25, FLAT, true)
    if (v.note) add(notePaper(v.note), 0.5, 1, 0, false)
    if (v.still) { const m = slip(`${v.id} lock`, 'white', { draw: 'lock' }); m.scale.setScalar(0.7); add(m, 0.88, 0.09, FLAT, true) }
    for (const m of g.children) { m.userData.home = m.position.clone(); m.userData.states = states }
    if (g.children.length) { c.extras = g; this.scene.add(g) }
    if (v.back) { const front = this.cache.take({ url: v.back, name: '', text: '' }), mesh = new Mesh(this.frontGeometry, front.lit); mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; this.scene.add(mesh); c.back = { front, mesh } }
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

  private hand() { return handOnScreen(Math.max(1, this.counts.get(`${this.me}/hand`) ?? 0), this.cam.aspect) }
  private target(c: Card, out: Pose): Space {
    const v = c.view, seat = this.seats[v.holder], float = this.dragged.get(v.id)
    out.s = 1; if (v.holder === SHARED) return this.shared(v, float, out)
    if (float) {
      out.p.copy(float); out.q.copy(yawQ(seat.yaw - v.turn * Math.PI / 2)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
      return 'world'
    }
    if (v.zone === TABLE) {
      out.p.set(v.x, c.y + (v.hover ? 0.28 : 0), v.z); out.q.copy(yawQ(seat.yaw - v.turn * Math.PI / 2)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
      return 'world'
    }
    if (v.zone !== HAND) {
      const z = this.zones.get(v.zone)!, q = cell(z, v.index), at = toTable(seat, z.x + q.x, z.z + q.z), k = v.index + z.x * 700 + z.z * 100
      out.p.set(at.x + wobble(k) * 0.008, 0.004 + (v.index + 0.5) * (CARD_T + 0.0004), at.z + wobble(k + 0.5) * 0.008)
      out.q.copy(yawQ(seat.yaw + wobble(k + 0.25) * 0.02)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
      return 'world'
    }
    const n = this.counts.get(`${v.holder}/hand`) ?? 1, a = v.index - (n - 1) / 2
    if (v.holder === this.me) {
      const up = (this.hovered ?? this.focus) === v.id, { size, step, height, raised } = this.hand(), bend = Math.min(0.04, 0.32 / n)
      const at = up ? raised(v.index) : { x: a * step, y: height(this.raise) - a * a * step * bend * 0.45 + (this.selected.has(v.id) ? size * 0.12 : 0), size }
      // Each card is a little nearer than the one before, the raised one nearest. All shrink to match, so on the screen they stay where they are.
      const gap = Math.min(0.0022, 0.5 / n), d = 1.5 - (up ? n * gap + 0.1 : v.index * gap), h = d * Math.tan(this.cam.fov * Math.PI / 360)
      out.s = at.size * h / CARD_H; out.p.set(at.x * h, at.y * h, -d)
      out.q.setFromAxisAngle(new Vector3(0, 0, 1), up ? 0 : -a * bend).multiply(STAND)
      return 'view'
    }
    // The others hold their cards towards themselves. Their fronts are black here, so walking around them reveals nothing.
    const { step, bend } = fan(n), hold = this.hold(v.holder)
    out.p.set(a * step, -a * a * step * bend * 0.5, a * 0.01).applyQuaternion(hold.q).add(hold.p)
    out.q.copy(hold.q).multiply(tilt(-a * bend)).multiply(STAND)
    return 'world'
  }

  /** Puts what lies on a card at its own place there, or, when a paper and a figure stand on the card, where the reader sees it. `beside` is for your own Active, whose scraps stand in a row next to it: how far that card reaches sideways, which scrap this is, and of how many. */
  private layScrap(e: Object3D, reader: number | null, across: boolean, half: number, yaw: number, beside: { side: number; n: number; all: number } | null) {
    e.position.copy(e.userData.home as Vector3); e.rotation.z = 0; const s = e.userData.scrap as { state?: number; aside?: number; away?: number } | undefined; if (!s) return
    const size = (e.userData.size ??= e.scale.x) as number; e.scale.setScalar(beside ? size * AFAR : size); if (reader === null) return
    const at = beside ? asideScrap(beside.n, beside.all, beside.side) : scrapAt(s.state !== undefined, across, s.state ?? 0, e.userData.states as number, half), aside = at.aside + (beside ? 0 : s.aside ?? 0), away = at.away + (beside ? 0 : s.away ?? 0), turn = reader - yaw, cos = Math.cos(turn), sin = Math.sin(turn)
    e.position.set(aside * cos - away * sin, (beside ? FLAT : e.position.y) + Math.sin(at.lift) * SCRAP * e.scale.x / 2, -aside * sin - away * cos); e.rotation.order = 'YXZ'; e.rotation.z = at.lift
  }
  private get myYaw() { return this.seats[this.me]?.yaw ?? 0 }
  /** Where a pile lies. Shared ones lie beside the mats. */
  spot(holder: number, zone: string): { x: number; z: number } { const z = this.zones.get(zone)!; return holder === SHARED ? { x: this.edge + z.x, z: z.z } : toTable(this.seats[holder], z.x, z.z) }
  /** The pile of yours, or shared one, that a card put down at this point of the table goes to. */
  pileAt(p: { x: number; z: number }): string | null {
    const seat = this.seats[this.me]; if (!seat) return null
    const piles = [...this.zones.values()].filter(z => z.key !== HAND).map(z => {
      const o = this.spot(z.shared ? SHARED : this.me, z.key), k = seat.yaw && !z.shared ? -1 : 1
      return { key: z.key, at: Array.from({ length: z.grid ? z.grid.columns * z.grid.rows : 1 }, (_, i) => cell(z, i)).map(c => ({ x: o.x + k * c.x, z: o.z + k * c.z })) }
    })
    return pileAt(p, piles, (this.ours?.slots ?? []).flatMap(s => places(s).map(q => toTable(seat, q.x, q.z))))
  }
  /** What a card held on this line comes down on: a card in play, one of your piles, or the table. A pile is as high as it looks, so the place behind it does not count. */
  under(ray: Ray): { p: Vector3; pile: string | null } | null {
    const c = this.pick(ray, q => this.dragged.has(q.view.id) || (q.view.zone !== TABLE && (q.view.zone === HAND || (q.view.holder !== this.me && q.view.holder !== SHARED))))
    const p = ray.intersectPlane(new Plane(Y, -(c?.now.p.y ?? 0)), new Vector3()); return p && { p, pile: c && c.view.zone !== TABLE ? c.view.zone : null }
  }
  private shared(v: CardView, float: Vector3 | undefined, out: Pose): Space {
    const at = this.spot(SHARED, v.zone), k = v.index + at.x * 70
    if (float) out.p.copy(float); else out.p.set(at.x + wobble(k) * 0.008, 0.004 + (v.index + 0.5) * (CARD_T + 0.0004), at.z + wobble(k + 0.5) * 0.008)
    out.q.copy(yawQ(this.myYaw)); if (!v.faceUp) out.q.multiply(FACE_DOWN)
    return 'world'
  }

  /** How far up your hand is while you do not point at it: all the way with a card chosen in it, and tucked away when you look up at the others. */
  get rest(): number {
    if (this.focus && this.cards.get(this.focus)?.view.zone === HAND) return 1
    return 0.5 * Math.max(0, Math.min(1, (-0.12 - Math.asin(this.cam.getWorldDirection(new Vector3()).y)) / 0.2))
  }
  /** It goes by where the hand comes to rest, not by where it is on its way there: else a card held just above it would keep it up. */
  handArea(open: boolean) { return this.hand().area(open, this.rest) }
  /** Is this point of the screen (-1..1) on your hand? */
  overHand(x: number, y: number, open: boolean): boolean { const { half, top } = this.handArea(open); return Math.abs(x) < half && y < top }
  /** Nothing in your hand can be seen, because it has no cards or you are dragging all of them. */
  get handBare() { for (const c of this.cards.values()) if (c.view.holder === this.me && c.view.zone === HAND && !this.dragged.has(c.view.id)) return false; return true }
  /** Would a card at this place of the table lie behind the cards of your hand, with at most its upper half in view? */
  behindHand(at: { x: number; z: number }): boolean {
    const p = new Vector3(at.x, 0, at.z).project(this.cam); return p.z < 1 && !this.handBare && this.overHand(p.x, p.y, false)
  }
  /** The card of your hand at this place of the screen. It goes by the strip each card shows, so the raised card does not get in the way of its neighbours. */
  handAt(x: number): Card | null {
    if (!this.handSize(this.me)) return null
    const i = this.hand().at(x * this.cam.aspect)
    for (const c of this.cards.values()) if (c.view.holder === this.me && c.view.zone === HAND && c.view.index === i) return c
    return null
  }
  handSize(seat: number) { return this.counts.get(`${seat}/hand`) ?? 0 }

  /** Smoothly moves a card whose target changed without a game event (hover, drag). */
  nudge(id: string | null, dur = 0.14) { const c = id && this.cards.get(id); if (c) this.start(c, { dur, delay: 0, lift: 0, side: 0, tap: false }) }

  /** Close to the table your hand reaches below it. A card that leaves it starts nearer to you, above the table, where it looks just the same. */
  private surface(c: Card) {
    const eye = this.cam.position, k = Math.min(1, (eye.y - 0.1) / (eye.y - c.now.p.y + c.now.s * CARD_H * 0.62)); if (k <= 0) return
    c.now.p.sub(eye).multiplyScalar(k).add(eye); c.now.s *= k; c.lift *= k; c.from.p.copy(c.now.p); c.from.s = c.now.s
  }

  /** Advances the animations and writes all positions. Returns true while anything still moves. */
  update(dt: number): boolean {
    const moving = this.step(dt)
    this.write()
    return moving
  }
  /** Advances the animations of the cards. Their positions are written by `write`. */
  private step(dt: number): boolean {
    let moving = false
    const goal = pose()
    for (const c of this.cards.values()) {
      const space = this.target(c, goal), float = this.dragged.has(c.view.id), inHand = space === 'view'
      if (c.held && !inHand) this.surface(c); c.held = inHand
      if (c.t < 1 && !c.waiting) { if (c.delay > 0) c.delay -= dt; else c.t = Math.min(1, c.t + dt / c.dur) }
      if (float) {
        const k = 1 - Math.exp(-dt * 26)
        c.now.p.lerp(goal.p, k); c.now.q.slerp(goal.q, k); c.now.s += (goal.s - c.now.s) * k; c.t = 1; moving = true
      } else if (c.t < 1) {
        const e = ease(c.t), arc = Math.sin(Math.PI * c.t)
        c.now.p.lerpVectors(c.from.p, goal.p, e); c.now.q.slerpQuaternions(c.from.q, goal.q, c.tap ? heavy(c.t) : e); c.now.s = c.from.s + (goal.s - c.from.s) * e
        if (space === 'view') this.toWorld(c.now); else c.now.p.y += arc * c.lift
        if (c.side) c.now.p.x += c.side * arc
        moving = true
      } else {
        c.now.p.copy(goal.p); c.now.q.copy(goal.q); c.now.s = goal.s
        if (space === 'view') this.toWorld(c.now)
        if (c.front && !c.view.front) this.dropFront(c)
      }
      if (c.extras && c.drop < 1) { c.drop = Math.min(1, c.drop + dt / 0.55); moving = true }
    }
    return moving
  }
  /** Where a card is really drawn: its own copy when it has one, else `now`, moved along with a host that is drawn elsewhere. Only reads; the pose goes into `out`. */
  drawnAt(c: Card, out: Pose): Pose {
    const own = this.over.get(c.view.id)
    if (own) { out.p.copy(own.p); out.q.copy(own.q); out.s = own.s; return out }
    const host = c.view.on ? this.over.get(c.view.on) : undefined, hostNow = c.view.on ? this.cards.get(c.view.on) : undefined
    out.p.copy(c.now.p); out.q.copy(c.now.q); out.s = c.now.s
    if (host && hostNow) out.p.add(OFFSET.subVectors(host.p, hostNow.now.p))
    return out
  }
  /** Which way the player of a card looks. Of cards that belong to nobody any more, the row of seats they lie at tells it. */
  private facing(holder: number | undefined, z: number) { return (holder === undefined ? undefined : this.seats[holder]?.yaw) ?? (z < 0 ? Math.PI : 0) }
  /** Every card drawn on the table, once each, with the pose it is drawn at: not those in your hand, and a copy for each card that is gone. The entries are reused, so read them before the next call. */
  drawn(): Iterable<DrawnCard> {
    const out = this.drawnList; let n = 0
    const put = (id: string, view: CardView | null, front: CardFront | null, at: Pose, facing: number) => {
      let d = out[n]; if (!d) out[n] = d = { id, view, front, faceUp: true, pose: pose(), facing }
      d.id = id; d.view = view; d.front = front; d.faceUp = view ? view.faceUp : true; d.pose.p.copy(at.p); d.pose.q.copy(at.q); d.pose.s = at.s; d.facing = facing; n++
    }
    // A card that has just left for a pile is still drawn as the one it was on the table.
    const left = (c: Card, o = this.over.get(c.view.id)) => !!o?.info && c.view.zone !== TABLE
    for (const c of this.cards.values()) if (!c.held && !left(c)) put(c.view.id, c.view, c.view.front, this.drawnAt(c, this.drawnScratch), this.facing(c.view.holder, c.now.p.z))
    for (const [id, o] of this.over) { const c = this.cards.get(id); if (o.info && (c ? left(c) : o.front)) put(id, null, o.info, o, o.facing) }
    out.length = n; return out
  }
  /** Writes every position: where a card is, or where playback shows it. What playback shows is only drawn, never stored. */
  write() {
    const nt = [0, 0], nh = [0, 0], ng = [0, 0]
    const m = new Matrix4(), scale = new Vector3(), at = pose()
    for (const c of this.cards.values()) {
      const id = c.view.id, inHand = c.held
      const { p: pos, q, s } = this.drawnAt(c, at)
      m.compose(pos, q, scale.setScalar(s))
      const k = c.mesh ? 1 : 0
      // A token with a shape of its own has no card around it.
      const cut = !!c.front?.cut && c.view.faceUp && c.t >= 1; if (c.mesh) c.mesh.castShadow = cut
      if (cut) { /* only its picture */ } else if (inHand) { if (!this.shut) this.held[k].setMatrixAt(nh[k]++, m) } else this.table[k].setMatrixAt(nt[k]++, m)
      if (c.mesh) { c.mesh.matrix.copy(m); c.mesh.material = inHand ? c.front!.unlit : c.front!.lit; onTop(c.mesh, inHand); c.mesh.visible = !(inHand && this.shut) }
      if ((this.selected.has(id) || (this.focus === id && c.view.zone !== HAND)) && !(inHand && this.shut)) this.glow[+inHand].setMatrixAt(ng[+inHand]++, m.compose(pos, q, scale.set(1.07, 0.6, 1.05).multiplyScalar(s)))
      if (c.back) { c.back.mesh.matrix.compose(pos, q, scale.set(1, 1.15, 1)).multiply(UNDER); c.back.mesh.visible = !(inHand && this.shut) }
      if (c.extras) {
        const t = c.drop, bounce = t < 0.5 ? 1 - (t / 0.5) ** 2 : 0.18 * Math.sin((t - 0.5) / 0.5 * Math.PI), yaw = this.seats[c.view.holder].yaw - c.view.turn * Math.PI / 2
        c.extras.position.copy(pos); c.extras.rotation.y = yaw
        const reader = c.view.zone === TABLE ? this.paperOf(id) : null, across = reader !== null && Math.cos(this.seats[c.view.holder].yaw - reader) < 0, half = (c.view.turn % 2 ? CARD_W : CARD_H) / 2
        // The same answer as for the paper with the HP.
        const beside = reader !== null && asideOf(this.ours, this.seats[c.view.holder], c.view, !across) ? sideOf(c.view.turn) : null, scraps = c.extras.children.filter(e => e.userData.scrap)
        for (const e of c.extras.children) this.layScrap(e, reader, across, half, yaw, beside === null ? null : { side: beside, n: scraps.indexOf(e), all: scraps.length })
        for (const e of c.extras.children) { if (e.userData.upright) e.rotation.y = (reader ?? this.myYaw) + Math.PI / 2 - yaw; if (e.userData.fresh) e.position.y += bounce * (e.userData.rest ? 0.35 : 0.9); if (e.userData.rest) e.children[0].quaternion.setFromAxisAngle(TUMBLE, (1 - t) ** 2 * 11).multiply(e.userData.rest as Quaternion) }
      }
    }
    // Copies of cards that are not on the table: drawn with their front, unless a live card of that id is back.
    for (const [id, o] of this.over) {
      const ghost = !!o.front && !this.cards.has(id)
      if (o.mesh) o.mesh.visible = ghost
      if (!ghost) continue
      m.compose(o.p, o.q, scale.setScalar(o.s)); this.table[1].setMatrixAt(nt[1]++, m)
      o.mesh!.matrix.copy(m)
    }
    for (const [mesh, n] of [[this.table[0], nt[0]], [this.table[1], nt[1]], [this.held[0], nh[0]], [this.held[1], nh[1]], [this.glow[0], ng[0]], [this.glow[1], ng[1]]] as const) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true }
    this.dirty = false
  }

  /**
   * Draws a card at this pose instead of where it is, for a moment. Only drawing changes: `now`, picking, stacking and attachments stay as they are, and `pretend(id, null)` gives back exactly what was there.
   * Without a live card of this id, a copy with `front` is drawn in its place.
   */
  pretend(id: string, pose: CardPose | null, front?: CardFront) {
    const o = this.over.get(id)
    if (!pose) { if (o) this.unpretend(id, o); return }
    const entry = o ?? { p: new Vector3(), q: new Quaternion(), s: 1, front: null, mesh: null, info: null, facing: this.facing(this.cards.get(id)?.view.holder, pose.p.z) }
    if (!o) this.over.set(id, entry)
    entry.p.copy(pose.p); entry.q.copy(pose.q); entry.s = pose.s; if (front) entry.info = front
    if (!entry.front && front && !this.cards.has(id)) {
      entry.front = this.cache.take(front); entry.mesh = new Mesh(this.frontGeometry, entry.front.lit)
      entry.mesh.matrixAutoUpdate = false; entry.mesh.receiveShadow = true; this.scene.add(entry.mesh)
    }
    this.dirty = true
  }
  private unpretend(id: string, o: Over) {
    if (o.front) o.front.users--
    o.mesh?.removeFromParent(); this.over.delete(id); this.dirty = true
  }
  /** Gives back every card that was drawn elsewhere. */
  clearPretend() { for (const [id, o] of [...this.over]) this.unpretend(id, o) }
  /** Whether some card is drawn somewhere else for the moment. */
  get pretending() { return this.over.size > 0 }
  /** Whether a zone of this table exists. */
  hasZone(zone: string) { return this.zones.has(zone) }

  /** The nearest card under the mouse. Your hand is in front of all others. */
  pick(ray: Ray, skip?: (c: Card) => boolean): Card | null {
    let best: Card | null = null, near = Infinity, hand = false
    const o = new Vector3(), d = new Vector3(), inv = new Quaternion()
    for (const c of this.cards.values()) {
      if (skip?.(c)) continue
      inv.copy(c.now.q).invert()
      o.copy(ray.origin).sub(c.now.p).applyQuaternion(inv).divideScalar(c.now.s); d.copy(ray.direction).applyQuaternion(inv).divideScalar(c.now.s)
      if (Math.abs(d.y) < 1e-6) continue
      const t = -o.y / d.y
      if (t > 0 && (c.held === hand ? t < near : c.held) && Math.abs(o.x + d.x * t) < CARD_W / 2 && Math.abs(o.z + d.z * t) < CARD_H / 2) { near = t; best = c; hand = c.held }
    }
    return best
  }
  /** Where a card is on the screen, in pixels, or will be once it lies still. Null when part of it is behind you. */
  onScreen(c: Card): Box | null {
    const to = pose(); if (this.target(c, to) === 'view') this.toWorld(to)
    const at = [-1, 1].flatMap(x => [-1, 1].map(z => new Vector3(x * CARD_W / 2, 0, z * CARD_H / 2).multiplyScalar(to.s).applyQuaternion(to.q).add(to.p).project(this.cam)))
    if (at.some(p => p.z > 1)) return null
    const x = at.map(p => (p.x + 1) / 2 * innerWidth), y = at.map(p => (1 - p.y) / 2 * innerHeight)
    return { left: Math.min(...x), top: Math.min(...y), right: Math.max(...x), bottom: Math.max(...y) }
  }
  get pictures() { return this.cache.size }
}
