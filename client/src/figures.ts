import {
  CubicBezierCurve3, Group, MathUtils, Matrix4, Mesh, MeshLambertMaterial, Quaternion, RepeatWrapping, Sprite, SpriteMaterial, TubeGeometry, Vector3, type BufferGeometry, type Object3D, type Scene, type Texture,
} from 'three'
import { FLOOR, HOME, type Seat, toSeat } from '../../shared/layout.ts'
import type { Gaze } from '../../shared/types.ts'
import { TOUCH } from './bumps.ts'
import { options } from './options.ts'
import { upholstery } from './cloth.ts'
import { assemble, COLORS, CUSHION, maskSheet } from './models.ts'
import { porcelain } from './porcelain.ts'
import { paint } from './textures.ts'
import { wood } from './wood.ts'

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = v(0, 1, 0), X = v(1, 0, 0), Z = v(0, 0, 1), about = (axis: Vector3, a: number) => new Quaternion().setFromAxisAngle(axis, a)
// All in seat coordinates: the player sits at +z and looks towards -z.
const HOME_EYE = v(0, HOME.y, HOME.back), HEAD = v(0, 1.62, 3), CHEST = v(0, 0.98, 3.25), HIPS = v(0, -0.95, 3.3), REACH = 0.8
const SPRING = 75, DAMPING = 8
/** How long an upper arm and a forearm are. When they have to reach further they stretch. */
const BONE = 0.72

/** For the neck, and for all models, which bring their own colours. */
const skin = porcelain(new MeshLambertMaterial({ color: COLORS.skin })), painted = porcelain(new MeshLambertMaterial({ vertexColors: true }))
const move = (p: Vector3) => new Matrix4().setPosition(p), CHAIR = move(v(0, FLOOR, HIPS.z))
/** What the cushions of all chairs are covered with. */
const fabric = upholstery(new MeshLambertMaterial({ vertexColors: true }), CUSHION.clone().applyMatrix4(CHAIR))
/** These belong to everybody, and stay when a player leaves. */
const shared = new Set<unknown>([skin, painted, wood, fabric])
/** What all figures are made of. Whatever moves together is one piece. */
let made: Record<'frame' | 'cushion' | 'body' | 'chest' | 'upper' | 'elbow' | 'fore' | 'holding' | 'resting' | 'head' | 'mask', BufferGeometry> | null = null
const shapes = () => made ??= {
  frame: assemble([{ part: 'chair', at: CHAIR, only: 'chair' }], true), cushion: assemble([{ part: 'chair', at: CHAIR, only: 'cushion' }], true, true),
  body: assemble([{ part: 'chair', at: CHAIR, only: 'metal' }, ...['legs', 'pelvis', 'spine'].map(part => ({ part, at: move(HIPS) }))]), chest: assemble([{ part: 'chest' }, { part: 'collar' }]),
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

/** How far an arm is stretched, 0 to 1: it is as long as it can be without that at `long` 1. */
const strain = (long: number) => MathUtils.smoothstep(long, 1.1, 3.2)
/** What an arm is made of. The farther it stretches the greener it gets; its `bones` also get pink muscles with dark edges, as long as the bone allows. */
function limb(green: { value: number }, bones: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = o => {
    o.uniforms.green = green
    o.vertexShader = o.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying float vLong;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vLong = length(modelMatrix[1].xyz);')
    o.fragmentShader = o.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying float vLong; uniform float green;').replace('#include <color_fragment>', /* glsl */`
      #include <color_fragment>
      {
        vec3 skin = vec3(0.09, 0.42, 0.07) * (0.35 + 0.75 * dot(diffuseColor.rgb, vec3(0.333)));
        ${bones ? /* glsl */`
        // Two muscles across from each other on every piece of ${BONE / 2} that the bone is long.
        float k = vAt.y / ${BONE / 2} * vLong, y = (fract(k) - 0.5) * 2.0;
        float x = abs(mod(atan(vAt.z, vAt.x) + mod(floor(k), 2.0) * 1.5708, 3.14159) - 1.5708) / 1.05, r = length(vec2(x, y / 0.8));
        float soft = fwidth(k) * 2.0 + 0.03, muscle = 1.0 - smoothstep(0.86 - soft, 0.86, r), edge = 1.0 - smoothstep(1.0, 1.0 + soft, r);
        float crease = 1.0 - smoothstep(0.05, 0.05 + soft, abs(abs(y) - 0.27 - 0.1 * x * x));
        vec3 pink = mix(vec3(0.86, 0.3, 0.33), vec3(0.45, 0.1, 0.13), crease * 0.8);
        skin = mix(skin, mix(vec3(0.02, 0.09, 0.02), pink, muscle), edge * smoothstep(0.35, 0.9, green));` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, skin, green);
      }`)
  }
  return porcelain(m, bones ? 'bones' : 'joint')
}

const piece = (g: BufferGeometry, parent: Object3D, of = painted) => { const m = new Mesh(g, of); m.castShadow = true; parent.add(m); return m }
/** Puts a bone, which points up in its model, between two joints. Its ends stay as near to them as in the model, however long it gets. */
function between(m: Mesh, a: Vector3, b: Vector3) {
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
  const d = b.clone().sub(a), l = d.length() || 1e-4, { min, max } = m.geometry.boundingBox!, k = Math.max(0.1, (l - min.y - BONE + max.y) / (max.y - min.y))
  m.quaternion.setFromUnitVectors(UP, d.divideScalar(l)); m.position.copy(a).addScaledVector(d, min.y * (1 - k)); m.scale.y = k
}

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
  root.traverse(o => { if ((o instanceof Mesh || o instanceof Sprite) && !shared.has(o.material)) for (const m of [o.material].flat()) { m.map?.dispose(); m.dispose() } })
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
/** Where the right wrist is above a card it reaches for, how far back, and how steeply the fingers point down at it. Your own stays behind the card and a little `BESIDE` it, so you see what you drag. */
const ABOVE = 0.34, BEHIND = { others: 0.25, own: 0.72 }, STEEP = 0.5, BESIDE = 0.18
/** Where the elbow is while the hand reaches past the cards it held, from the chest. */
const OVER = v(0.66, 0.28, -1)
/** How fast the hand sets out and comes back, how fast it follows, and how many seconds it stays at a card it only touches. */
const SET_OUT = 9, FOLLOW = 14, TOUCHING = 0.5
/** Moves on towards a goal, and comes to rest there without going past it. */
function glide(p: Vector3, speed: Vector3, goal: Vector3, w: number, dt: number) {
  const off = p.clone().sub(goal), t = off.clone().multiplyScalar(w).add(speed).multiplyScalar(dt), k = Math.exp(-w * dt)
  p.copy(goal).addScaledVector(off.add(t), k); speed.addScaledVector(t, -w).multiplyScalar(k)
}
/** Where the right wrist is, from the middle of the last card it holds, and when it lies on the table. */
const GRIP = v(0.295, -0.54, 0), REST = v(0.42, 0.117, 2.42)
/** A stick figure that wears its player's portrait, holds their cards and looks where they look. */
class Figure {
  readonly root = new Group()
  /** Where the cards are held, in table coordinates. */
  readonly hold = { p: new Vector3(), q: new Quaternion() }
  goal: Gaze = { eye: HOME_EYE.toArray(), yaw: 0, pitch: HOME.pitch }
  cards = -1
  /** What the right hand reaches for, if anything: a place on the table. */
  reach: Vector3 | null = null
  private touching: { p: Vector3; left: number } | null = null
  /** Where the hand is on its way: `out` goes from 0 at the cards to 1 at `tip`. So it can turn back at any point. */
  private out = new Vector3(); private outSpeed = new Vector3(); private tip = new Vector3(); private tipSpeed = new Vector3()
  /** How green each arm is. */
  private green = [0, 1].map(() => ({ value: 0 }))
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
    this.spots = new Mesh(undefined, porcelain(new MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false })))
    this.neck.frustumCulled = this.spots.frustumCulled = false; r.add(this.neck, this.spots)
    const all = shapes(); piece(all.body, r); for (const m of [piece(all.frame, r, wood), piece(all.cushion, r, fabric)]) m.receiveShadow = true
    this.chest = piece(all.chest, r); this.chest.position.copy(CHEST)
    const bones = this.green.map(g => limb(g, true)), joints = this.green.map(g => limb(g, false))
    this.arms = [all.upper, all.fore, all.upper, all.fore].map((g, i) => piece(g, r, bones[i >> 1])); this.elbows = joints.map(m => piece(all.elbow, r, m)); this.hands = joints.map(m => piece(all.resting, r, m))
    // A hand over the table is not in the way of a click on what lies there.
    for (const m of [this.arms[2], this.arms[3], this.elbows[1], this.hands[1]]) m.raycast = (ray, hits) => { if (!this.out.x) Mesh.prototype.raycast.call(m, ray, hits) }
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
  /** Reaches for a card for a moment. */
  touch(p: Vector3) { if (!options.calm) this.touching = { p, left: TOUCHING } }
  /** Moves the right hand. Returns true while it is on its way. */
  private grasp(dt: number): boolean {
    const goal = this.reach ?? this.touching?.p, to = v(goal ? 1 : 0, 0, 0); if (this.touching && (this.touching.left -= dt) <= 0) this.touching = null
    if (goal && !this.out.x) { this.tip.copy(goal); this.tipSpeed.set(0, 0, 0) }
    const off = this.out.distanceTo(to) + this.outSpeed.length() * 0.1 + (goal ? this.tip.distanceTo(goal) + this.tipSpeed.length() * 0.1 : 0); if (!off) return !!this.touching
    if (off < 0.003 || options.calm) { this.out.copy(to); this.outSpeed.set(0, 0, 0); this.tipSpeed.set(0, 0, 0); if (goal) this.tip.copy(goal) } else {
      glide(this.out, this.outSpeed, to, SET_OUT, dt); this.out.x = MathUtils.clamp(this.out.x, 1e-6, 1); if (goal) glide(this.tip, this.tipSpeed, goal, FOLLOW, dt)
    }
    this.still = false; return true
  }
  /** Moves the eyes towards where they should be, and the hand. Returns true while moving. */
  step(dt: number, cards: number): boolean { const looking = this.turn(dt, cards); return this.grasp(dt) || looking }
  /** Moves the eyes towards where they should be. Returns true while moving. */
  private turn(dt: number, cards: number): boolean {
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
      let bow = 0; const out = i ? this.out.x : 0, crook = v(s * 0.75, -0.65, 0.2).applyQuaternion(turn).normalize()
      if (out) {
        const { tip } = this, way = tip.clone().sub(from).setY(0).normalize(), k = this.own ? BEHIND.own : BEHIND.others
        hand.position.lerp(tip.clone().addScaledVector(way, -k).add(v(this.own ? BESIDE : 0, ABOVE, 0)), out).y += Math.sin(out * Math.PI) * 0.15
        hand.quaternion.slerp(about(UP, Math.atan2(-way.x, -way.z)).multiply(about(X, -STEEP)), out)
        // The elbow comes up beside them, clear of the table. Your own arm goes round in a bow, not across what you look at.
        crook.lerp(v(0.8, this.own ? 0.1 : 0.45, 0.25).applyQuaternion(turn), out).normalize(); if (this.own) bow = 0.16 * out
      }
      hand.geometry = cards && out < 0.3 ? shapes().holding : shapes().resting
      const d = hand.position.clone().sub(from), slack = Math.max(bow * d.length(), Math.sqrt(Math.max(0.01, BONE ** 2 - (d.length() / 2) ** 2)))
      const elbow = from.clone().addScaledVector(d, 0.5).addScaledVector(crook, slack)
      // Over the top of the cards, not through them.
      if (out && cards) elbow.lerp(OVER.clone().applyQuaternion(turn).add(CHEST), out)
      this.green[i].value = strain((from.distanceTo(elbow) + elbow.distanceTo(hand.position)) / (2 * BONE))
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
  private reaches = new Map<number, Vector3>()
  /** Where a player's right hand is, seen from their seat. Kept for those whose figure is not here yet. */
  reach(seat: number, at: [x: number, z: number] | null) { if (at) this.reaches.set(seat, v(at[0], 0, at[1])); else this.reaches.delete(seat) }
  /** Nobody reaches for anything any more. */
  letGo() { this.reaches.clear() }
  /** What your own hand reaches for, on the table. */
  reachFor(p: { x: number; z: number } | null) { if (this.mine) { const q = p && toSeat(this.home!, p.x, p.z); this.mine.reach = q && v(q.x, 0, q.z) } }
  /** A player's hand goes to a card at this place of the table and back. */
  touch(seat: number, p: Vector3) { const f = this.all.get(seat); if (f instanceof Figure) { const q = toSeat(this.seats[seat], p.x, p.z); f.touch(v(q.x, p.y, q.z)) } }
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
    if (this.mine && gaze) { this.mine.goal = gaze; moving = this.mine.step(dt, 0); this.mine.pose() }
    for (const [seat, f] of this.all) if (f instanceof Figure) f.reach = this.reaches.get(seat) ?? null
    for (const [seat, f] of this.all) moving = f.step(dt, cards(seat)) || moving
    moving = this.part(this.mineAt) || moving
    for (const f of this.all.values()) f.pose(eye)
    return moving
  }
}
