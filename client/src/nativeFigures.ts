import { CARD_H, CARD_W, FLOOR, HOME, type Seat, toSeat } from '../../shared/layout.ts'
import { WATCHERS } from '../../shared/messages.ts'
import type { Gaze } from '../../shared/types.ts'
import {
  applyQuat, clamp, quatFromAxisAngle, quatInvert, quatMul, quatSlerp, smoothstep,
  vec3Add, vec3Cross, vec3Dist, vec3Dot, vec3Len, vec3Lerp, vec3Norm, vec3Scale, vec3Sub,
  type Quat, type Ray,
} from './nativeMath.ts'
import { options } from './options.ts'
import type { Vec3 } from './tableRenderer.ts'

export const TOUCH = 0.85
export const HARD = 7
const APART = 0.2
const MEASURE = 0.1

const UP: Vec3 = [0, 1, 0]
const X_AXIS: Vec3 = [1, 0, 0]
const Z_AXIS: Vec3 = [0, 0, 1]

const HOME_EYE: Vec3 = [0, HOME.y, HOME.back]
const HEAD: Vec3 = [0, 1.62, 3]
const CHEST: Vec3 = [0, 0.98, 3.25]
const HIPS: Vec3 = [0, -0.95, 3.3]
const REACH = 0.8
const SPRING = 75
const DAMPING = 8
const BONE = 0.72
const CLOSE = 1.6
const INSIDE = 0.6
const NAPE: Vec3 = [0, -0.7, 0.2]
const CROWN: Vec3 = [0, 0.15, 0.35]
const ABOVE = 0.34
const BEHIND = { others: 0.25, own: 0.72 }
const STEEP = 0.5
const BESIDE = 0.18
const OVER: Vec3 = [0.66, 0.28, -1]
const SET_OUT = 9
const FOLLOW = 14
const TOUCHING = 0.5
// The holding mesh wraps around a card edge at x = 0.02 above y = 0.10.
const GRIP: Vec3 = [CARD_W / 2 - 0.02, -CARD_H / 2 - 0.10, 0]
const REST: Vec3 = [0.42, 0.117, 2.42]

const FIGURE_HEAD_RADIUS = 0.48
const FIGURE_CHEST_RADIUS = 0.62
const WATCHER_HEAD_RADIUS = 0.46

export interface NativeArmPose {
  shoulder: Vec3
  elbow: Vec3
  hand: Vec3
  handQuat: Quat
  holding: boolean
  green: number
}

export interface FrameFigure {
  seat: number
  kind: 'seated' | 'watcher' | 'own'
  visible: boolean
  online: boolean
  label: string
  color: string
  portraitUrl: string
  seatPos: Vec3
  seatYaw: number
  headPos: Vec3
  headQuat: Quat
  headScaleY: number
  chestYaw: number
  neck: [Vec3, Vec3, Vec3, Vec3]
  neckSpots: number
  arms: [NativeArmPose, NativeArmPose]
  labelPos: Vec3
}

export interface NativeFigureInput {
  seat: number
  label: string
  color: string
  portraitUrl: string
  online: boolean
}

const about = (axis: Vec3, angle: number): Quat => quatFromAxisAngle(axis, angle)
const facing = (yaw: number, pitch: number): Quat => quatMul(about(UP, yaw + Math.PI), about(X_AXIS, -pitch))
const strain = (long: number) => smoothstep(long, 1.1, 3.2)
const isHome = (g: Gaze) => vec3Dist(HOME_EYE, [g.eye[0], g.eye[1], g.eye[2]]) < 0.5
const cloneVec = (v: Vec3): [number, number, number] => [v[0], v[1], v[2]]

/** Pose of an upright card in the fan, shared by the card and its gripping hand. */
export function heldCardPose(hold: { p: Vec3; q: Quat }, index: number, count: number): { p: Vec3; q: Quat } {
  const a = index - (count - 1) / 2
  const step = Math.min(0.24, 2.2 / count)
  const bend = Math.min(0.05, 0.35 / count)
  const offset = applyQuat([a * step, -a * a * step * bend * 0.5, a * 0.01], hold.q)
  return { p: vec3Add(hold.p, offset), q: quatMul(hold.q, about(Z_AXIS, -a * bend)) }
}

function localToWorld(p: Vec3, seat: Seat): Vec3 {
  const rotated = applyQuat(p, about(UP, seat.yaw))
  return [rotated[0] + seat.x, rotated[1], rotated[2] + seat.z]
}

function worldToLocalDelta(delta: Vec3, yaw: number): Vec3 {
  return applyQuat(delta, quatInvert(about(UP, yaw)))
}

function headAt(eye: Vec3, resting: boolean): Vec3 {
  const lean = vec3Sub(eye, HOME_EYE)
  const near = smoothstep(vec3Len(lean), 0, 4)
  const offset = vec3Scale(vec3Sub(HOME_EYE, HEAD), near)
  const head: [number, number, number] = [
    HEAD[0] + lean[0] + offset[0],
    Math.max(0.55, HEAD[1] + lean[1] + offset[1]),
    HEAD[2] + lean[2] + offset[2],
  ]
  if (resting) {
    const back = head[2] - HEAD[2]
    if (back > 0) head[2] = HEAD[2] + 0.32 * Math.tanh(back / 0.6)
    if (back > -0.8) head[1] = clamp(head[1], HEAD[1] - 0.08, HEAD[1] + 0.25)
  }
  return head
}

function glide(p: Vec3, speed: Vec3, goal: Vec3, w: number, dt: number): { p: Vec3; speed: Vec3 } {
  const off = vec3Sub(p, goal)
  const t = vec3Scale(vec3Add(vec3Scale(off, w), speed), dt)
  const k = Math.exp(-w * dt)
  return {
    p: vec3Add(goal, vec3Scale(vec3Add(off, t), k)),
    speed: vec3Scale(vec3Add(speed, vec3Scale(t, -w)), k),
  }
}

function raySphereHit(ray: Ray, center: Vec3, radius: number): number | null {
  const oc = vec3Sub(center, ray.origin)
  const proj = vec3Dot(oc, ray.dir)
  if (proj <= 0) return null
  const perpSq = vec3Dot(oc, oc) - proj * proj
  const rSq = radius * radius
  if (perpSq > rSq) return null
  const thc = Math.sqrt(Math.max(0, rSq - perpSq))
  return Math.max(0, proj - thc)
}

/** Pure-TS port of `slide` from `client/src/bumps.ts`. */
export function slide(from: Vec3, to: Vec3): { at: Vec3; n: Vec3; lost: number } | null {
  const fromLenSq = vec3Dot(from, from)
  const r = Math.min(TOUCH, Math.sqrt(fromLenSq))
  const d = vec3Sub(to, from)
  const a = vec3Dot(d, d)
  const b = vec3Dot(from, d)
  if (b >= 0) return null
  const root = b * b - a * (fromLenSq - r * r)
  if (root < 0 || a < 1e-12) return null
  const t = Math.max(0, (-b - Math.sqrt(root)) / a)
  if (t > 1) return null
  const hitAt = vec3Add(from, vec3Scale(d, t))
  const n = vec3Dot(hitAt, hitAt) > 1e-9 ? vec3Norm(hitAt) : [0, 1, 0] as Vec3
  const rest = vec3Scale(d, 1 - t)
  const lost = Math.max(0, -vec3Dot(rest, n))
  return { at: vec3Add(vec3Add(hitAt, rest), vec3Scale(n, lost)), n, lost }
}

/** Pure-TS port of `Bumps` from `client/src/bumps.ts`. */
export class NativeBumps {
  private last: Vec3 | null = null
  private time = 0
  private known = new Map<number, { at: Vec3; speed: Vec3; touching: boolean }>()
  private touched: (seat: number, hard: boolean) => void

  constructor(touched: (seat: number, hard: boolean) => void) {
    this.touched = touched
  }

  update(
    now: number,
    mine: Vec3,
    others: Map<number, Vec3>,
    camera: { gliding: boolean; shove(delta: Vec3, normal: Vec3): void },
  ) {
    const before = this.last ? cloneVec(this.last) : cloneVec(mine)
    const dt = Math.max(0.001, (now - this.time) / 1000)
    const diff = vec3Sub(mine, before)
    const moved = vec3Dot(diff, diff) > 1e-10
    const gliding = camera.gliding
    this.time = now

    for (const seat of this.known.keys()) {
      if (!others.has(seat)) this.known.delete(seat)
    }
    for (const [seat, at] of others) {
      let k = this.known.get(seat)
      if (!k) {
        k = { at: cloneVec(at), speed: [0, 0, 0], touching: false }
        this.known.set(seat, k)
      }
      const from = vec3Sub(before, k.at)
      const to = vec3Sub(mine, at)
      const vel = vec3Scale(vec3Sub(to, from), 1 / dt)
      k.speed = vec3Lerp(k.speed, vel, 1 - Math.exp(-dt / MEASURE))
      k.at = cloneVec(at)

      const hit = moved ? slide(from, to) : null
      let nextMine: [number, number, number] = [mine[0], mine[1], mine[2]]
      if (hit) {
        const hitAt: [number, number, number] = [hit.at[0], hit.at[1], hit.at[2]]
        if (gliding) {
          hitAt[1] += hit.lost * 0.5
          const r = Math.min(TOUCH, vec3Len(from))
          const len = vec3Len(hitAt)
          if (len > 1e-6 && len < r) {
            const s = r / len
            hitAt[0] *= s; hitAt[1] *= s; hitAt[2] *= s
          }
        }
        const stop = vec3Add(hitAt, at)
        camera.shove(vec3Sub(stop, nextMine), hit.n)
        nextMine = [stop[0], stop[1], stop[2]]
      }

      const far = vec3Dist(nextMine, at)
      const closer = moved && vec3Dot(to, to) < vec3Dot(from, from)
      if (hit || far < TOUCH + 0.03) {
        if (!k.touching && !gliding && (hit || closer)) {
          const n = hit?.n ?? vec3Norm(to)
          this.touched(seat, -vec3Dot(k.speed, n) > HARD)
        }
        k.touching = true
      } else if (far > TOUCH + APART) {
        k.touching = false
      }
      mine = nextMine
    }
    this.last = cloneVec(mine)
  }
}

class NativeWatcherHead {
  readonly seat: number
  label: string
  color: string
  portraitUrl: string
  goal: Gaze | null = null
  pos: Vec3 = [0, HOME.y + 2.4, 5.8]
  yaw = 0
  pitch = 0
  headScaleY = 1
  visible = false
  private settled = false
  readonly fixed = false

  constructor(input: NativeFigureInput) {
    this.seat = input.seat
    this.label = input.label
    this.color = input.color
    this.portraitUrl = input.portraitUrl
  }

  mouth(): Vec3 {
    return cloneVec(this.pos)
  }

  talk(loud: number): boolean {
    const s = 1 + (options.calm ? 0 : 0.25 * loud)
    if (s === this.headScaleY) return false
    this.headScaleY = s
    return true
  }

  face(): Vec3 | null {
    return this.goal && this.settled && !options.hideHeads ? cloneVec(this.pos) : null
  }

  nudge(by: Vec3) {
    this.pos = vec3Add(this.pos, by)
  }

  pose(eye: Vec3) {
    this.visible = Boolean(this.goal && !options.hideHeads && vec3Dist(this.pos, eye) > CLOSE)
  }

  step(dt: number, _cards: number): boolean {
    const g = this.goal
    if (!g) return false
    const goalPos: Vec3 = [g.eye[0], g.eye[1], g.eye[2]]
    const k = this.settled && !options.calm ? 1 - Math.exp(-dt * 9) : 1
    const turn = Math.atan2(Math.sin(g.yaw - this.yaw), Math.cos(g.yaw - this.yaw))
    const off = vec3Dist(this.pos, goalPos) + Math.abs(turn) + Math.abs(g.pitch - this.pitch)
    const last = off < 0.003 ? 1 : k
    this.pos = vec3Lerp(this.pos, goalPos, last)
    this.yaw += turn * last
    this.pitch += (g.pitch - this.pitch) * last
    this.settled = true
    return off > 0.003
  }

  serialize(): FrameFigure {
    const q = facing(this.yaw, this.pitch)
    const zeroArm: NativeArmPose = {
      shoulder: [0, 0, 0],
      elbow: [0, 0, 0],
      hand: [0, 0, 0],
      handQuat: [0, 0, 0, 1],
      holding: false,
      green: 0,
    }
    return {
      seat: this.seat,
      kind: 'watcher',
      visible: this.visible,
      online: true,
      label: this.label,
      color: this.color,
      portraitUrl: this.portraitUrl,
      seatPos: [0, 0, 0],
      seatYaw: 0,
      headPos: cloneVec(this.pos),
      headQuat: q,
      headScaleY: this.headScaleY,
      chestYaw: 0,
      neck: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
      neckSpots: 0,
      arms: [zeroArm, zeroArm],
      labelPos: [this.pos[0], this.pos[1] + 0.66, this.pos[2]],
    }
  }
}

class NativeFigure {
  readonly seat: Seat
  label: string
  color: string
  portraitUrl: string
  online: boolean
  readonly own: boolean
  readonly hold: { p: Vec3; q: Quat } = { p: [0, 0.66, 2.45], q: [0, 0, 0, 1] }
  goal: Gaze = { eye: cloneVec(HOME_EYE), yaw: 0, pitch: HOME.pitch }
  cards = -1
  reach: Vec3 | null = null
  headScaleY = 1
  visible = true

  private touching: { p: Vec3; left: number } | null = null
  private out: Vec3 = [0, 0, 0]
  private outSpeed: Vec3 = [0, 0, 0]
  private tip: Vec3 = [0, 0, 0]
  private tipSpeed: Vec3 = [0, 0, 0]
  private eye: Vec3 = cloneVec(HOME_EYE)
  private speed: Vec3 = [0, 0, 0]
  private yaw = 0
  private pitch = HOME.pitch
  private settled = false
  private still = false

  private headPosLocal: Vec3 = cloneVec(HEAD)
  private headQuatLocal: Quat = facing(0, HOME.pitch)
  private labelPosLocal: Vec3 = [HEAD[0], HEAD[1] + 0.66, HEAD[2]]
  private chestYawLocal = 0
  private neckLocal: [Vec3, Vec3, Vec3, Vec3] = [CHEST, CHEST, HEAD, HEAD]
  private neckSpots = 0
  private armsLocal: [NativeArmPose, NativeArmPose] = [
    { shoulder: CHEST, elbow: CHEST, hand: REST, handQuat: [0, 0, 0, 1], holding: false, green: 0 },
    { shoulder: CHEST, elbow: CHEST, hand: REST, handQuat: [0, 0, 0, 1], holding: false, green: 0 },
  ]

  constructor(seat: Seat, input: NativeFigureInput, own = false) {
    this.seat = seat
    this.label = input.label
    this.color = input.color
    this.portraitUrl = input.portraitUrl
    this.online = input.online
    this.own = own
    this.pose()
  }

  get fixed() {
    return isHome(this.goal)
  }

  mouth(): Vec3 {
    return localToWorld(this.headPosLocal, this.seat)
  }

  talk(loud: number): boolean {
    const s = 1 + (options.calm ? 0 : 0.25 * loud)
    if (s === this.headScaleY) return false
    this.headScaleY = s
    return true
  }

  face(): Vec3 {
    return localToWorld(headAt(this.eye, isHome(this.goal)), this.seat)
  }

  nudge(by: Vec3) {
    const d = worldToLocalDelta(by, this.seat.yaw)
    const len = vec3Len(d)
    const n = len > 1e-6 ? vec3Scale(d, 1 / len) : [0, 1, 0] as Vec3
    this.eye = vec3Add(this.eye, d)
    this.still = false
    const into = Math.max(0, -vec3Dot(this.speed, n))
    this.speed = vec3Add(this.speed, vec3Scale(n, into))
  }

  touch(worldPos: Vec3) {
    if (options.calm) return
    const q = toSeat(this.seat, worldPos[0], worldPos[2])
    this.touching = { p: [q.x, worldPos[1], q.z], left: TOUCHING }
  }

  private grasp(dt: number): boolean {
    const goal = this.reach ?? this.touching?.p ?? null
    const to: Vec3 = [goal ? 1 : 0, 0, 0]
    if (this.touching) {
      this.touching.left -= dt
      if (this.touching.left <= 0) this.touching = null
    }
    if (goal && !this.out[0]) {
      this.tip = cloneVec(goal)
      this.tipSpeed = [0, 0, 0]
    }
    const off = vec3Dist(this.out, to) + vec3Len(this.outSpeed) * 0.1 + (goal ? vec3Dist(this.tip, goal) + vec3Len(this.tipSpeed) * 0.1 : 0)
    if (!off) return Boolean(this.touching)
    if (off < 0.003 || options.calm) {
      this.out = cloneVec(to)
      this.outSpeed = [0, 0, 0]
      this.tipSpeed = [0, 0, 0]
      if (goal) this.tip = cloneVec(goal)
    } else {
      const nextOut = glide(this.out, this.outSpeed, to, SET_OUT, dt)
      this.out = [clamp(nextOut.p[0], 1e-6, 1), nextOut.p[1], nextOut.p[2]]
      this.outSpeed = nextOut.speed
      if (goal) {
        const nextTip = glide(this.tip, this.tipSpeed, goal, FOLLOW, dt)
        this.tip = nextTip.p
        this.tipSpeed = nextTip.speed
      }
    }
    this.still = false
    return true
  }

  private turn(dt: number, cards: number): boolean {
    const g = this.goal
    const goalPos: Vec3 = [g.eye[0], g.eye[1], g.eye[2]]
    const k = 1 - Math.exp(-dt * 7)
    const off = vec3Dist(this.eye, goalPos) + vec3Len(this.speed) * 0.1 + Math.abs(g.yaw - this.yaw) + Math.abs(g.pitch - this.pitch)
    if (this.settled && off < 1e-6 && cards === this.cards) {
      this.still = true
      return false
    }
    if (this.own) this.visible = vec3Dist(goalPos, CHEST) > INSIDE
    if (off < 0.003 || options.calm || this.own) {
      this.eye = cloneVec(goalPos)
      this.speed = [0, 0, 0]
      this.yaw = g.yaw
      this.pitch = g.pitch
    } else {
      for (let left = dt; left > 0; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240)
        const acc = vec3Scale(vec3Sub(goalPos, this.eye), SPRING * h)
        const damp = Math.exp(-DAMPING * h)
        this.speed = vec3Scale(vec3Add(this.speed, acc), damp)
        this.eye = vec3Add(this.eye, vec3Scale(this.speed, h))
      }
      this.yaw += (g.yaw - this.yaw) * k
      this.pitch += (g.pitch - this.pitch) * k
    }
    this.settled = true
    this.cards = cards
    this.still = false
    return off > 0.003
  }

  step(dt: number, cards: number): boolean {
    const looking = this.turn(dt, cards)
    return this.grasp(dt) || looking
  }

  private ownNeck(reach: number, lift: number): [Vec3, Vec3, Vec3, Vec3] {
    const turnQ = about(UP, this.yaw)
    const tipQ = quatMul(turnQ, about(X_AXIS, this.pitch))
    const long = Math.min(reach, 5)
    const toFlat: Vec3 = [CHEST[0] - this.eye[0], 0, CHEST[2] - this.eye[2]]
    const away = vec3Len(toFlat)
    const backDot = vec3Dot(applyQuat([0, 0, -1], turnQ), away > 1e-6 ? vec3Scale(toFlat, 1 / away) : [0, 0, -1])
    const f = smoothstep(backDot, -0.4, 0.4) * smoothstep(away, 0.5, 2)
    const below = applyQuat(NAPE, tipQ)
    const over = applyQuat(CROWN, turnQ)
    const end = cloneVec(vec3Add(this.eye, vec3Lerp(below, over, f)))
    const nape = cloneVec(vec3Add(end, vec3Lerp(vec3Scale(below, 0.35 * long), [0, 0.5 + lift * 0.6, 0], f)))
    end[1] = Math.max(end[1], 0.15)
    nape[1] = Math.max(nape[1], 0.15)
    return [cloneVec(CHEST), [CHEST[0], CHEST[1] + lift, CHEST[2]], nape, end]
  }

  pose() {
    if (this.still) return
    const cards = Math.max(0, this.cards)
    const head = headAt(this.eye, isHome(this.goal))
    const dir = applyQuat([0, 0, -1], quatMul(about(UP, this.yaw), about(X_AXIS, this.pitch)))
    const far = dir[1] < -0.05 ? Math.min(9, this.eye[1] / -dir[1]) : 9
    const look = vec3Norm(vec3Sub(vec3Add(this.eye, vec3Scale(dir, far)), head))
    const yaw = Math.atan2(-look[0], -look[2])
    const pitch = Math.asin(clamp(look[1], -1, 1))
    this.headPosLocal = head
    this.headQuatLocal = facing(yaw, pitch)
    this.labelPosLocal = [head[0], head[1] + 0.66, head[2]]

    const reachLen = this.own ? vec3Dist(this.eye, CHEST) : vec3Dist(head, CHEST)
    const lift = Math.min(1.5, reachLen * 0.36)
    this.neckLocal = this.own
      ? this.ownNeck(reachLen, lift)
      : [
          cloneVec(CHEST),
          [CHEST[0], CHEST[1] + lift, CHEST[2]],
          vec3Add(vec3Add(head, vec3Scale(look, -0.35 * Math.min(reachLen, 4))), [0, lift * 0.35, 0]),
          cloneVec(head),
        ]
    this.neckSpots = smoothstep(reachLen, 1.1, 2.2)

    const chestYaw = clamp(this.yaw, -1.4, 1.4)
    this.chestYawLocal = chestYaw
    const turnQ = about(UP, chestYaw)
    const holdLocalP = vec3Add([0, 0.66, CHEST[2]], applyQuat([0, 0, -REACH], turnQ))
    const holdLocalQ = quatMul(turnQ, about(X_AXIS, -0.22))
    const holdLocal = { p: holdLocalP, q: holdLocalQ }

    const arms: NativeArmPose[] = []
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1
      const from = vec3Add(applyQuat([s * 0.27, 0, 0], turnQ), CHEST)
      let handPos: Vec3
      let handQ: Quat
      if (cards > 0) {
        const card = heldCardPose(holdLocal, i ? cards - 1 : 0, cards)
        handQ = card.q
        const gripOff = applyQuat([s * GRIP[0], GRIP[1], GRIP[2]], handQ)
        handPos = vec3Add(card.p, gripOff)
      } else {
        handQ = [0, 0, 0, 1]
        handPos = [s * REST[0], REST[1], REST[2]]
      }

      let bow = 0
      const outAmt = i ? this.out[0] : 0
      let crook = vec3Norm(applyQuat([s * 0.75, -0.65, 0.2], turnQ))
      if (outAmt > 0) {
        const flatDiff: Vec3 = [this.tip[0] - from[0], 0, this.tip[2] - from[2]]
        const way = vec3Len(flatDiff) > 1e-6 ? vec3Norm(flatDiff) : [0, 0, -1] as Vec3
        const k = this.own ? BEHIND.own : BEHIND.others
        const targetHand = vec3Add(vec3Add(this.tip, vec3Scale(way, -k)), [this.own ? BESIDE : 0, ABOVE, 0])
        const lerped = vec3Lerp(handPos, targetHand, outAmt)
        handPos = [lerped[0], lerped[1] + Math.sin(outAmt * Math.PI) * 0.15, lerped[2]]
        const targetQ = quatMul(about(UP, Math.atan2(-way[0], -way[2])), about(X_AXIS, -STEEP))
        handQ = quatSlerp(handQ, targetQ, outAmt)
        crook = vec3Norm(vec3Lerp(crook, applyQuat([0.8, this.own ? 0.1 : 0.45, 0.25], turnQ), outAmt))
        if (this.own) bow = 0.16 * outAmt
      }

      const d = vec3Sub(handPos, from)
      const dLen = vec3Len(d)
      const slack = Math.max(bow * dLen, Math.sqrt(Math.max(0.01, BONE * BONE - (dLen / 2) ** 2)))
      let elbow = vec3Add(vec3Add(from, vec3Scale(d, 0.5)), vec3Scale(crook, slack))
      if (outAmt > 0 && cards > 0) {
        elbow = vec3Lerp(elbow, vec3Add(applyQuat(OVER, turnQ), CHEST), outAmt)
      }
      const green = strain((vec3Dist(from, elbow) + vec3Dist(elbow, handPos)) / (2 * BONE))
      arms.push({
        shoulder: from,
        elbow,
        hand: handPos,
        handQuat: handQ,
        holding: cards > 0 && outAmt < 0.3,
        green,
      })
    }
    this.armsLocal = [arms[0], arms[1]]
    this.hold.p = localToWorld(holdLocalP, this.seat)
    this.hold.q = quatMul(about(UP, this.seat.yaw), holdLocalQ)
  }

  serialize(): FrameFigure {
    return {
      seat: this.seat.index,
      kind: this.own ? 'own' : 'seated',
      visible: this.visible,
      online: this.online,
      label: this.label,
      color: this.color,
      portraitUrl: this.portraitUrl,
      seatPos: [this.seat.x, 0, this.seat.z],
      seatYaw: this.seat.yaw,
      headPos: cloneVec(this.headPosLocal),
      headQuat: [this.headQuatLocal[0], this.headQuatLocal[1], this.headQuatLocal[2], this.headQuatLocal[3]],
      headScaleY: this.headScaleY,
      chestYaw: this.chestYawLocal,
      neck: [
        cloneVec(this.neckLocal[0]),
        cloneVec(this.neckLocal[1]),
        cloneVec(this.neckLocal[2]),
        cloneVec(this.neckLocal[3]),
      ],
      neckSpots: this.neckSpots,
      arms: [this.armsLocal[0], this.armsLocal[1]],
      labelPos: cloneVec(this.labelPosLocal),
    }
  }
}

/** Pure-TS port of `Figures` from `client/src/figures.ts`. */
export class NativeFigures {
  private all = new Map<number, NativeFigure | NativeWatcherHead>()
  private made = new Map<number, string>()
  private gazes = new Map<number, Gaze>()
  private reaches = new Map<number, Vec3>()
  private seats: Seat[]
  private home: Seat | null
  private rest: { p: Vec3; q: Quat }[]
  private mine: NativeFigure | null = null
  mineAt: Vec3 | null = null

  constructor(seats: Seat[], me = -1) {
    this.seats = seats.slice()
    this.home = seats[me] ?? null
    if (this.home) {
      this.mine = new NativeFigure(this.home, { seat: me, label: '', color: '#ffffff', portraitUrl: '', online: true }, true)
      this.mine.visible = false
    }
    this.rest = seats.map(s => ({ p: localToWorld([0, 0.66, 2.45], s), q: about(UP, s.yaw) }))
  }

  setSeats(seats: Seat[]) {
    this.seats = seats.slice()
    this.rest = seats.map(s => ({ p: localToWorld([0, 0.66, 2.45], s), q: about(UP, s.yaw) }))
  }

  seat(players: NativeFigureInput[]) {
    for (const [n, f] of [...this.all.entries()]) {
      if (!players.some(p => p.seat === n && this.made.get(n) === p.portraitUrl)) {
        this.all.delete(n)
      }
    }
    for (const p of players) {
      let f = this.all.get(p.seat)
      if (!f) {
        const s = this.seats[p.seat]
        f = s ? new NativeFigure(s, p, false) : new NativeWatcherHead(p)
        this.all.set(p.seat, f)
      } else {
        f.label = p.label
        f.color = p.color
        if (f instanceof NativeFigure) f.online = p.online
      }
      this.made.set(p.seat, p.portraitUrl)
      if (p.seat >= WATCHERS) {
        const g = this.gazes.get(p.seat)
        if (g) f.goal = g
      } else if (!p.online) {
        f.goal = { eye: cloneVec(HOME_EYE), yaw: 0, pitch: HOME.pitch }
      }
    }
  }

  look(seat: number, g: Gaze | null) {
    if (seat >= WATCHERS && g) this.gazes.set(seat, g)
    const f = this.all.get(seat)
    if (f) f.goal = g ?? { eye: cloneVec(HOME_EYE), yaw: 0, pitch: HOME.pitch }
  }

  reach(seat: number, at: [x: number, z: number] | null) {
    if (at) this.reaches.set(seat, [at[0], 0, at[1]])
    else this.reaches.delete(seat)
  }

  letGo() {
    this.reaches.clear()
  }

  reachFor(p: Vec3 | null) {
    if (!this.mine || !this.home) return
    if (!p) {
      this.mine.reach = null
      return
    }
    const q = toSeat(this.home, p[0], p[2])
    this.mine.reach = [q.x, 0, q.z]
  }

  touch(seat: number, worldPos: Vec3) {
    const f = this.all.get(seat)
    if (f instanceof NativeFigure) f.touch(worldPos)
  }

  hold(seat: number): { p: Vec3; q: Quat } {
    const f = this.all.get(seat)
    return f instanceof NativeFigure ? f.hold : (this.rest[seat] ?? { p: [0, 0.66, 2.45], q: [0, 0, 0, 1] })
  }

  mouth(seat: number): Vec3 {
    const f = this.all.get(seat)
    if (f) return f.mouth()
    const s = this.seats[seat]
    return s ? localToWorld(HEAD, s) : [0, 3, 0]
  }

  talk(level: (seat: number) => number): boolean {
    let changed = false
    for (const [seat, f] of this.all) {
      if (f.talk(level(seat))) changed = true
    }
    return changed
  }

  myFace(gaze: Gaze): Vec3 {
    const eye: Vec3 = [gaze.eye[0], gaze.eye[1], gaze.eye[2]]
    return this.home ? localToWorld(headAt(eye, isHome(gaze)), this.home) : eye
  }

  faces(): Map<number, Vec3> {
    const out = new Map<number, Vec3>()
    for (const [seat, f] of this.all) {
      const p = f.face()
      if (p) out.set(seat, p)
    }
    return out
  }

  private part(mine: Vec3 | null): boolean {
    const list: { f: NativeFigure | NativeWatcherHead; at: Vec3 }[] = []
    for (const f of this.all.values()) {
      const at = f.face()
      if (at) list.push({ f, at })
    }
    let parted = false
    const apart = (a: Vec3, b: Vec3): Vec3 | null => {
      const d = vec3Sub(a, b)
      const l = vec3Len(d)
      if (l > TOUCH - 0.01) return null
      const dir = l > 1e-4 ? vec3Scale(d, 1 / l) : [0, 1, 0] as Vec3
      return vec3Scale(dir, TOUCH - l)
    }
    const push = (one: (typeof list)[number], by: Vec3) => {
      one.f.nudge(by)
      one.at = vec3Add(one.at, by)
      parted = true
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j]
        if (a.f.fixed && b.f.fixed) continue
        const by = apart(a.at, b.at)
        if (!by) continue
        const share = a.f.fixed ? 0 : b.f.fixed ? 1 : 0.5
        if (share > 0) push(a, vec3Scale(by, share))
        if (share < 1) push(b, vec3Scale(by, share - 1))
      }
    }
    if (mine) {
      for (const a of list) {
        if (a.f.fixed) continue
        const by = apart(a.at, mine)
        if (by) push(a, by)
      }
    }
    return parted
  }

  update(dt: number, handCount: (seat: number) => number, eye: Vec3, gaze?: Gaze): boolean {
    let moving = false
    if (this.mine && gaze) {
      this.mine.goal = gaze
      if (this.mine.step(dt, 0)) moving = true
      this.mine.pose()
    }
    for (const [seat, f] of this.all) {
      if (f instanceof NativeFigure) f.reach = this.reaches.get(seat) ?? null
    }
    for (const [seat, f] of this.all) {
      if (f.step(dt, handCount(seat))) moving = true
    }
    if (this.part(this.mineAt)) moving = true
    for (const f of this.all.values()) f.pose(eye)
    return moving
  }

  pickFigure(ray: Ray, cardDistance: number): number | null {
    let bestSeat: number | null = null
    let bestDist = cardDistance
    for (const [seat, f] of this.all) {
      if (!(f instanceof NativeFigure) || !f.visible) continue
      const headWorld = f.mouth()
      const chestWorld = localToWorld(CHEST, f.seat)
      const hHit = raySphereHit(ray, headWorld, FIGURE_HEAD_RADIUS)
      if (hHit !== null && hHit < bestDist) {
        bestDist = hHit
        bestSeat = seat
      }
      const cHit = raySphereHit(ray, chestWorld, FIGURE_CHEST_RADIUS)
      if (cHit !== null && cHit < bestDist) {
        bestDist = cHit
        bestSeat = seat
      }
    }
    return bestSeat
  }

  pickWatcherHead(ray: Ray, hasCard: boolean): number | null {
    if (hasCard || options.hideHeads) return null
    let bestSeat: number | null = null
    let bestDist = Infinity
    for (const [seat, f] of this.all) {
      if (!(f instanceof NativeWatcherHead) || !f.visible) continue
      const hit = raySphereHit(ray, f.pos, WATCHER_HEAD_RADIUS)
      if (hit !== null && hit < bestDist) {
        bestDist = hit
        bestSeat = seat
      }
    }
    if (bestSeat === null) return null
    // Match ThreeTableRenderer: seated figure bodies occlude watcher heads behind them.
    const bodySeat = this.pickFigure(ray, bestDist)
    return bodySeat === null ? bestSeat : null
  }

  serialize(): FrameFigure[] {
    const out: FrameFigure[] = []
    if (this.mine && this.mine.visible) out.push(this.mine.serialize())
    for (const f of this.all.values()) {
      if (f.visible) out.push(f.serialize())
    }
    return out
  }

  clear() {
    this.all.clear()
    this.reaches.clear()
    this.gazes.clear()
    this.made.clear()
    this.mineAt = null
  }
}

export { FLOOR, HIPS, vec3Cross }
