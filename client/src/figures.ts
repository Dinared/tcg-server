import {
  CubicBezierCurve3, Group, MathUtils, Matrix4, Mesh, MeshLambertMaterial, Quaternion, RepeatWrapping, Sprite, SpriteMaterial, TubeGeometry, Vector3, type BufferGeometry, type Object3D, type Scene, type Texture,
} from 'three'
import { FLOOR, HOME, type Seat } from '../../shared/layout.ts'
import type { Gaze } from '../../shared/types.ts'
import { TOUCH } from './bumps.ts'
import { options } from './options.ts'
import { assemble, COLORS, maskSheet } from './models.ts'
import { paint } from './textures.ts'

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = v(0, 1, 0), X = v(1, 0, 0), Z = v(0, 0, 1), about = (axis: Vector3, a: number) => new Quaternion().setFromAxisAngle(axis, a)
// All in seat coordinates: the player sits at +z and looks towards -z.
const HOME_EYE = v(0, HOME.y, HOME.back), HEAD = v(0, 1.62, 3), CHEST = v(0, 0.98, 3.25), HIPS = v(0, -0.95, 3.3), REACH = 0.8
const SPRING = 75, DAMPING = 8
/** How long an upper arm and a forearm are. When they have to reach further they stretch. */
const BONE = 0.72

/** For the neck, and for all models, which bring their own colours. */
const skin = new MeshLambertMaterial({ color: COLORS.skin }), painted = new MeshLambertMaterial({ vertexColors: true })
const move = (p: Vector3) => new Matrix4().setPosition(p)
/** What all figures are made of. Whatever moves together is one piece. */
let made: Record<'body' | 'chest' | 'upper' | 'elbow' | 'fore' | 'holding' | 'resting' | 'head' | 'mask', BufferGeometry> | null = null
const shapes = () => made ??= {
  body: assemble([{ part: 'chair', at: move(v(0, FLOOR, HIPS.z)) }, ...['legs', 'pelvis', 'spine'].map(part => ({ part, at: move(HIPS) }))]), chest: assemble([{ part: 'chest' }, { part: 'collar' }]),
  upper: assemble([{ part: 'upper_arm' }]), elbow: assemble([{ part: 'elbow' }]), fore: assemble([{ part: 'forearm' }]), holding: assemble([{ part: 'hold' }]), resting: assemble([{ part: 'rest' }]),
  head: assemble([{ part: 'head' }, { part: 'mask_back' }, { part: 'string' }]), mask: maskSheet(),
}
const patches = paint(256, 128, g => {
  g.clearRect(0, 0, 256, 128); g.fillStyle = '#9a5a23'
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) for (const wrap of [-128, 0, 128]) {
    const x = 32 + i * 64 + (j % 2 ? 26 : 0), y = 22 + j * 43 + (i % 2) * 10 + wrap
    for (const off of [-256, 0]) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283 + i + j, r = 20 + 6 * Math.sin(k * 2.3 + i * 3 + j); g.lineTo(x + off + Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 0.78) } g.fill() }
  }
})

function maskPicture(pic: ImageBitmap | null, seat: number): Texture {
  return paint(512, 512, g => {
    g.fillStyle = '#fbf8f0'; g.fillRect(0, 0, 512, 512)
    if (!pic) { g.fillStyle = '#46506b'; g.font = 'bold 260px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(seat + 1), 256, 270); return }
    g.save(); g.beginPath(); g.roundRect(26, 26, 460, 460, 50); g.clip()
    const k = Math.max(460 / pic.width, 460 / pic.height), w = pic.width * k, h = pic.height * k
    g.drawImage(pic, 256 - w / 2, 256 - h / 2, w, h); g.restore()
  })
}

const piece = (g: BufferGeometry, parent: Object3D) => { const m = new Mesh(g, painted); m.castShadow = true; parent.add(m); return m }
/** Puts a bone, which points up in its model, between two joints. */
function between(m: Mesh, a: Vector3, b: Vector3) { const d = b.clone().sub(a), l = d.length() || 1e-4; m.position.copy(a); m.quaternion.setFromUnitVectors(UP, d.divideScalar(l)); m.scale.y = l / BONE }

/** Puts a face with a portrait on a head. */
function wear(head: Group, pic: ImageBitmap | null, seat: number) {
  const map = maskPicture(pic, seat); piece(shapes().head, head)
  // Partly glowing, so the portrait keeps its colours when it faces away from the light.
  const front = new Mesh(shapes().mask, new MeshLambertMaterial({ map, color: '#777', emissive: '#fff', emissiveMap: map, emissiveIntensity: 0.7 })); front.castShadow = true; head.add(front)
}
const facing = (yaw: number, pitch: number) => about(UP, yaw + Math.PI).multiply(about(X, -pitch))
function write(name: Sprite, text: string, color: string) {
  const m = name.material; m.map?.dispose()
  let wide = 0
  m.map = paint(768, 98, g => {
    g.font = 'bold 44px system-ui'; wide = Math.min(740, g.measureText(text).width + 70)
    g.fillStyle = '#12151edd'; g.strokeStyle = color; g.lineWidth = 6; g.beginPath(); g.roundRect(384 - wide / 2, 6, wide, 86, 34); g.fill(); g.stroke()
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 384, 51, 700)
  })
  m.needsUpdate = true; name.scale.set(1.575, 0.2, 1)
}
function discard(root: Group) {
  root.removeFromParent()
  root.traverse(o => { if ((o instanceof Mesh || o instanceof Sprite) && o.material !== skin && o.material !== painted) for (const m of [o.material].flat()) { m.map?.dispose(); m.dispose() } })
}
/** The mask stretches while they speak. Returns whether that changed. */
function stretch(head: Group, loud: number): boolean {
  const s = 1 + (options.calm ? 0 : 0.25 * loud); if (head.scale.y === s) return false
  head.scale.y = s; return true
}

/** Where the head of a seated player is, from where their eyes are, in seat coordinates. `resting` is when they are in their seat or on the way back to it. */
function headAt(eye: Vector3, resting: boolean): Vector3 {
  // Sitting still, the head is on the shoulders. The further they lean in, the closer it gets to exactly where their camera is.
  const lean = eye.clone().sub(HOME_EYE), near = MathUtils.smoothstep(lean.length(), 0, 4)
  const head = HEAD.clone().add(lean).addScaledVector(HOME_EYE.clone().sub(HEAD), near); head.y = Math.max(head.y, 0.55)
  // Snapping back to their seat: the head may rock behind the shoulders a little, but always stays on top of the neck.
  if (resting) {
    const back = head.z - HEAD.z
    if (back > 0) head.z = HEAD.z + 0.32 * Math.tanh(back / 0.6)
    if (back > -0.8) head.y = MathUtils.clamp(head.y, HEAD.y - 0.08, HEAD.y + 0.25)
  }
  return head
}
const isHome = (g: Gaze) => HOME_EYE.distanceTo(new Vector3().fromArray(g.eye)) < 0.5

/** Closer than this to your eyes, somebody who watches is not drawn: they must not block the view of a player. */
const CLOSE = 1.6
/** Somebody who watches: only a head, which is wherever they fly. It throws no shadow on the cards. */
class Head {
  readonly root = new Group()
  /** Null until they told where they are. */
  goal: Gaze | null = null
  private head = new Group(); private name = new Sprite(new SpriteMaterial()); private yaw = 0; private pitch = 0; private settled = false
  constructor(seat: number, label: string, color: string, pic: ImageBitmap | null) {
    wear(this.head, pic, seat); this.head.traverse(o => { o.castShadow = false }); this.name.position.y = 0.66; this.root.add(this.head, this.name); this.root.visible = false; this.label(label, color); this.root.traverse(o => { o.userData.seat = seat })
  }
  label(text: string, color: string) { write(this.name, text, color) }
  dispose() { discard(this.root) }
  mouth(to: Vector3) { return this.head.getWorldPosition(to) }
  talk(loud: number) { return stretch(this.head, loud) }
  /** Where the face is that nobody goes through, if there is one. */
  face(): Vector3 | null { return this.goal && this.settled && !options.hideHeads ? this.root.position.clone() : null }
  readonly fixed = false
  nudge(by: Vector3) { this.root.position.add(by) }
  pose(eye: Vector3) { this.root.visible = !!this.goal && !options.hideHeads && this.root.position.distanceTo(eye) > CLOSE }
  step(dt: number, _cards: number): boolean {
    const g = this.goal; if (!g) return false
    const p = this.root.position, goal = new Vector3().fromArray(g.eye), k = this.settled && !options.calm ? 1 - Math.exp(-dt * 9) : 1, turn = Math.atan2(Math.sin(g.yaw - this.yaw), Math.cos(g.yaw - this.yaw))
    const off = p.distanceTo(goal) + Math.abs(turn) + Math.abs(g.pitch - this.pitch), last = off < 0.003 ? 1 : k
    p.lerp(goal, last); this.yaw += turn * last; this.pitch += (g.pitch - this.pitch) * last; this.settled = true
    this.head.quaternion.copy(facing(this.yaw, this.pitch))
    return off > 0.003
  }
}

/** With your eyes closer than this to your own chest you would look into your body, so it is not drawn. */
const INSIDE = 0.6
/** Where your own neck ends, seen from your eyes: below and a little behind, so it is never in front of what you look at. */
const NAPE = v(0, -0.7, 0.2)
/** Where it ends while you face your body: at the back of your head. */
const CROWN = v(0, 0.15, 0.35)
/** Where the right wrist is, from the middle of the last card it holds, and when it lies on the table. */
const GRIP = v(0.295, -0.54, 0), REST = v(0.42, 0.117, 2.42)
/** A stick figure that wears its player's portrait, holds their cards and looks where they look. */
class Figure {
  readonly root = new Group()
  /** Where the cards are held, in table coordinates. */
  readonly hold = { p: new Vector3(), q: new Quaternion() }
  goal: Gaze = { eye: HOME_EYE.toArray(), yaw: 0, pitch: HOME.pitch }
  cards = -1
  private eye = HOME_EYE.clone(); private speed = new Vector3(); private yaw = 0; private pitch = HOME.pitch
  private head = new Group()
  private name: Sprite
  private neck: Mesh; private spots: Mesh<BufferGeometry, MeshLambertMaterial>
  private hands: Mesh[]; private elbows: Mesh[]; private arms: Mesh[]; private chest: Mesh
  private settled = false; /** Nothing changed since it was last posed. */ private still = false
  /** Your own: you look out of its head, so that is not drawn. */
  private own: boolean

  constructor(seat: Seat, label: string, color: string, pic: ImageBitmap | null, own = false) {
    this.own = own
    const r = this.root
    r.position.set(seat.x, 0, seat.z); r.rotation.y = seat.yaw; r.updateMatrixWorld()
    if (!own) wear(this.head, pic, seat.index)
    r.add(this.head)
    // The shadow of your own neck would fall on the cards you lean over to read.
    this.neck = new Mesh(undefined, skin); this.neck.castShadow = !own
    const tex = patches.clone(); tex.wrapS = tex.wrapT = RepeatWrapping
    this.spots = new Mesh(undefined, new MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false }))
    this.neck.frustumCulled = this.spots.frustumCulled = false; r.add(this.neck, this.spots)
    const all = shapes(); piece(all.body, r); this.chest = piece(all.chest, r); this.chest.position.copy(CHEST)
    this.arms = [all.upper, all.fore, all.upper, all.fore].map(g => piece(g, r)); this.elbows = [0, 1].map(() => piece(all.elbow, r)); this.hands = [0, 1].map(() => piece(all.resting, r))
    // The model is a right hand.
    this.hands[0].scale.x = -1
    this.name = new Sprite(new SpriteMaterial()); r.add(this.name); if (own) this.name.visible = false; else this.label(label, color)
    r.traverse(o => { o.userData.seat = seat.index })
  }

  label(text: string, color: string) { write(this.name, text, color) }
  dispose() { discard(this.root); this.neck.geometry.dispose() }

  mouth(to: Vector3) { return this.head.getWorldPosition(to) }
  talk(loud: number) { return stretch(this.head, loud) }

  /**
   * Your own neck, always straight between your body and your eyes. When you face your body it arches up and over you to the back of your head;
   * otherwise it ends out of sight below your eyes.
   */
  private ownNeck(reach: number, lift: number): CubicBezierCurve3 {
    const turn = about(UP, this.yaw), tip = turn.clone().multiply(about(X, this.pitch)), long = Math.min(reach, 5)
    const to = CHEST.clone().sub(this.eye).setY(0), away = to.length(), back = v(0, 0, -1).applyQuaternion(turn).dot(to.normalize()), facing = MathUtils.smoothstep(back, -0.4, 0.4) * MathUtils.smoothstep(away, 0.5, 2)
    const below = NAPE.clone().applyQuaternion(tip), over = CROWN.clone().applyQuaternion(turn)
    const end = this.eye.clone().add(below.clone().lerp(over, facing)), nape = end.clone().add(below.multiplyScalar(0.35 * long).lerp(v(0, 0.5 + lift * 0.6, 0), facing))
    // Not through the table.
    end.y = Math.max(end.y, 0.15); nape.y = Math.max(nape.y, 0.15)
    return new CubicBezierCurve3(CHEST, CHEST.clone().add(v(0, lift, 0)), nape, end)
  }

  face(): Vector3 { return headAt(this.eye, isHome(this.goal)).applyMatrix4(this.root.matrixWorld) }
  /** In their seat: others make way for them. */
  get fixed() { return isHome(this.goal) }
  nudge(by: Vector3) {
    const d = by.clone().applyQuaternion(this.root.quaternion.clone().invert()), n = d.clone().normalize(); this.eye.add(d); this.still = false
    // The spring does not go on pushing into the other face.
    this.speed.addScaledVector(n, Math.max(0, -this.speed.dot(n)))
  }
  /** Moves the eyes towards where they should be. Returns true while moving. */
  step(dt: number, cards: number): boolean {
    const g = this.goal, goal = new Vector3().fromArray(g.eye), k = 1 - Math.exp(-dt * 7)
    const off = this.eye.distanceTo(goal) + this.speed.length() * 0.1 + Math.abs(g.yaw - this.yaw) + Math.abs(g.pitch - this.pitch)
    if (this.settled && off < 1e-6 && cards === this.cards) { this.still = true; return false }
    if (this.own) this.root.visible = goal.distanceTo(CHEST) > INSIDE
    if (off < 0.003 || options.calm || this.own) { this.eye.copy(goal); this.speed.set(0, 0, 0); this.yaw = g.yaw; this.pitch = g.pitch } else {
      // The neck is a loose spring: it overshoots a little and wobbles to a stop.
      for (let left = dt; left > 0; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240)
        this.speed.addScaledVector(goal.clone().sub(this.eye), SPRING * h).multiplyScalar(Math.exp(-DAMPING * h)); this.eye.addScaledVector(this.speed, h)
      }
      this.yaw += (g.yaw - this.yaw) * k; this.pitch += (g.pitch - this.pitch) * k
    }
    this.settled = true; this.cards = cards; this.still = false
    return off > 0.003
  }
  /** Puts the whole body where the eyes are now. */
  pose(_eye?: Vector3) {
    if (this.still) return
    const cards = this.cards, head = headAt(this.eye, isHome(this.goal))
    const dir = v(0, 0, -1).applyQuaternion(about(UP, this.yaw).multiply(about(X, this.pitch)))
    // Look at the same spot on the table as the player does.
    const far = dir.y < -0.05 ? Math.min(9, this.eye.y / -dir.y) : 9
    const look = this.eye.clone().addScaledVector(dir, far).sub(head).normalize()
    const yaw = Math.atan2(-look.x, -look.z), pitch = Math.asin(look.y)
    this.head.position.copy(head); this.head.quaternion.copy(facing(yaw, pitch))
    this.name.position.copy(head).add(v(0, 0.66, 0))

    const reach = this.own ? this.eye.distanceTo(CHEST) : head.distanceTo(CHEST), lift = Math.min(1.5, reach * 0.36)
    const curve = this.own ? this.ownNeck(reach, lift) : new CubicBezierCurve3(CHEST, CHEST.clone().add(v(0, lift, 0)), head.clone().addScaledVector(look, -0.35 * Math.min(reach, 4)).add(v(0, lift * 0.35, 0)), head)
    this.neck.geometry.dispose()
    this.neck.geometry = this.spots.geometry = new TubeGeometry(curve, 48, 0.062, 10)
    const m = this.spots.material; m.opacity = MathUtils.smoothstep(reach, 1.1, 2.2); this.spots.visible = m.opacity > 0; m.map!.repeat.set(Math.max(1, Math.round(reach / 0.8)), 1)

    // Cards are held out in the direction they look; the body turns along.
    const turn = about(UP, MathUtils.clamp(this.yaw, -1.4, 1.4))
    const p = v(0, 0.66, CHEST.z).add(v(0, 0, -REACH).applyQuaternion(turn)), q = turn.clone().multiply(about(X, -0.22))
    const side = [-1, 1].map(s => v(s * 0.27, 0, 0).applyQuaternion(turn).add(CHEST)), { step, bend } = fan(Math.max(1, cards)), last = (cards - 1) / 2
    this.chest.quaternion.copy(turn)
    side.forEach((from, i) => {
      const s = i ? 1 : -1, hand = this.hands[i]
      if (cards) {
        // By the outer edge of the last card on this side, turned like it, near its lower corner.
        hand.quaternion.copy(q).multiply(tilt(-s * last * bend)); hand.position.copy(GRIP).setX(s * GRIP.x).applyQuaternion(hand.quaternion).add(v(s * last * step, -last * last * step * bend * 0.5, s * last * 0.01).applyQuaternion(q)).add(p)
      } else { hand.quaternion.identity(); hand.position.copy(REST).setX(s * REST.x) }
      hand.geometry = cards ? shapes().holding : shapes().resting
      const d = hand.position.clone().sub(from), slack = Math.sqrt(Math.max(0.01, BONE ** 2 - (d.length() / 2) ** 2))
      const elbow = from.clone().addScaledVector(d, 0.5).add(v(s * 0.75, -0.65, 0.2).applyQuaternion(turn).normalize().multiplyScalar(slack))
      between(this.arms[i * 2], from, elbow); between(this.arms[i * 2 + 1], elbow, hand.position); this.elbows[i].position.copy(elbow); this.elbows[i].quaternion.copy(this.arms[i * 2].quaternion)
    })
    this.hold.p.copy(p).applyMatrix4(this.root.matrixWorld); this.hold.q.copy(this.root.quaternion).multiply(q)
  }
}

interface Pose { p: Vector3; q: Quaternion }
/** How a figure spreads its cards. */
export function fan(n: number) { return { step: Math.min(0.46, 2.4 / n), bend: Math.min(0.075, 0.55 / n) } }
export const tilt = (a: number) => about(Z, a)

export class Figures {
  readonly all = new Map<number, Figure | Head>()
  private made = new Map<number, string>(); private labels = new Map<number, string>()
  private scene: Scene; private seats: Seat[]; private rest: Pick<Pose, 'p' | 'q'>[]
  /** Your own seat, if you have one. */
  private home: Seat | null
  /** Where the others see your face, if they do. */
  mineAt: Vector3 | null = null
  /** Your own body, which only you see this way. It is not among the others: it can not be clicked, and your voice and cards are not its. */
  private mine: Figure | null = null
  constructor(scene: Scene, seats: Seat[], me = -1) {
    this.scene = scene; this.seats = seats; this.home = seats[me] ?? null
    if (seats[me]) { this.mine = new Figure(seats[me], '', '', null, true); this.mine.root.visible = false; scene.add(this.mine.root) }
    this.rest = seats.map(s => ({ p: v(0, 0.66, 2.45).applyAxisAngle(UP, s.yaw).add(v(s.x, 0, s.z)), q: about(UP, s.yaw) }))
  }
  /** Seats exactly these players, and shows these heads of others, who have no seat. `look` changes when the portrait does; a new label alone keeps the figure. */
  seat(players: { seat: number; label: string; color: string; look: string; pic: ImageBitmap | null }[]) {
    for (const [n, f] of this.all) if (!players.some(p => p.seat === n && this.made.get(n) === p.look)) { f.dispose(); this.all.delete(n) }
    for (const p of players) {
      const f = this.all.get(p.seat), label = `${p.label}\n${p.color}`
      if (!f) { const s = this.seats[p.seat], g = s ? new Figure(s, p.label, p.color, p.pic) : new Head(p.seat, p.label, p.color, p.pic); this.all.set(p.seat, g); this.scene.add(g.root) } else if (this.labels.get(p.seat) !== label) f.label(p.label, p.color)
      this.made.set(p.seat, p.look); this.labels.set(p.seat, label)
    }
  }
  look(seat: number, g: Gaze | null) { const f = this.all.get(seat); if (f) f.goal = g ?? { eye: HOME_EYE.toArray(), yaw: 0, pitch: HOME.pitch } }
  hold(seat: number): Pick<Pose, 'p' | 'q'> { const f = this.all.get(seat); return f instanceof Figure ? f.hold : this.rest[seat] }
  mouth(seat: number, to: Vector3): Vector3 { const f = this.all.get(seat), s = this.seats[seat]; return f ? f.mouth(to) : !s ? to.set(0, 3, 0) : to.copy(HEAD).applyAxisAngle(UP, s.yaw).add(v(s.x, 0, s.z)) }
  /** Shows who speaks, and how loud. */
  talk(level: (seat: number) => number): boolean { let changed = false; for (const [seat, f] of this.all) changed = f.talk(level(seat)) || changed; return changed }
  /** What can be clicked. Heads of those who watch can not, so they are never in the way of a card. */
  get roots(): Object3D[] { return [...this.all.values()].flatMap(f => (f instanceof Figure ? [f.root] : [])) }
  /** The heads that can be seen, for their menu. */
  get heads(): Object3D[] { return [...this.all.values()].flatMap(f => (f instanceof Head && f.root.visible ? [f.root] : [])) }
  /** Where the others see your face. */
  myFace(gaze: Gaze): Vector3 { const eye = new Vector3().fromArray(gaze.eye), s = this.home; return s ? headAt(eye, isHome(gaze)).applyAxisAngle(UP, s.yaw).add(v(s.x, 0, s.z)) : eye }
  /** Where the faces of all others are. */
  faces(): Map<number, Vector3> { return new Map([...this.all].flatMap(([seat, f]) => { const p = f.face(); return p ? [[seat, p] as const] : [] })) }
  /** Everybody's own browser stops them at the others, but messages come late and necks wobble. So here faces are kept apart once more. */
  private part(mine: Vector3 | null): boolean {
    const all = [...this.all.values()].flatMap(f => { const at = f.face(); return at ? [{ f, at }] : [] }); let parted = false
    const apart = (a: Vector3, b: Vector3) => { const d = a.clone().sub(b), l = d.length(); return l > TOUCH - 0.01 ? null : (l > 1e-4 ? d.divideScalar(l) : d.set(0, 1, 0)).multiplyScalar(TOUCH - l) }
    const push = (one: (typeof all)[number], by: Vector3) => { one.f.nudge(by); one.at.add(by); parted = true }
    all.forEach((a, i) => { for (const b of all.slice(i + 1)) {
      const by = a.f.fixed && b.f.fixed ? null : apart(a.at, b.at); if (!by) continue
      const share = a.f.fixed ? 0 : b.f.fixed ? 1 : 0.5; if (share) push(a, by.clone().multiplyScalar(share)); if (share < 1) push(b, by.clone().multiplyScalar(share - 1))
    } })
    if (mine) for (const a of all) { const by = a.f.fixed ? null : apart(a.at, mine); if (by) push(a, by) }
    return parted
  }
  /** `eye` is where you look from, `gaze` the same from your seat, if you have one. */
  update(dt: number, cards: (seat: number) => number, eye: Vector3, gaze?: Gaze): boolean {
    let moving = false
    if (this.mine && gaze) { this.mine.goal = gaze; this.mine.step(dt, 0); this.mine.pose() }
    for (const [seat, f] of this.all) moving = f.step(dt, cards(seat)) || moving
    moving = this.part(this.mineAt) || moving
    for (const f of this.all.values()) f.pose(eye)
    return moving
  }
}
