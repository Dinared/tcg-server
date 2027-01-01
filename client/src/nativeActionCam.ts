import { CARD_H, CARD_W, type Box } from '../../shared/layout.ts'
import type { ActionCue } from '../../shared/messages.ts'
import {
  applyQuat, cameraMatrices, projectPoint, quatLookAt, quatSlerp, smoothstep,
  vec3Add, vec3Dist, vec3Lerp, vec3Norm, vec3Scale, vec3Sub,
  type Quat,
} from './nativeMath.ts'
import type { Vec3 } from './tableRenderer.ts'

export const TRAVEL_MS = 350
export const HOLD_MS = 4000
export const holdFor = (length: number) => Math.max(HOLD_MS, length)

export interface NativeCardPose { p: [number, number, number]; q: Quat; s: number }
export interface NativeSpan {
  cue: ActionCue
  points: Vec3[]
  bottom?: Vec3
  length: number
}
export interface NativeShotPort {
  offer(cue: ActionCue, now: number): boolean
  show(span: NativeSpan, now: number): boolean
  dismiss(): boolean
  readonly entersAt: number | null
  readonly active: boolean
}
export interface NativeActionCamParts {
  baseEye(): Vec3
  baseQuat(): Quat
  fov: number
  near: number
  far: number
  eligible(): boolean
  pose(id: string): NativeCardPose | null
}

const RISE = (55 * Math.PI) / 180
const SWING = (10 * Math.PI) / 180
const COS_RISE = Math.cos(RISE)
const SIN_RISE = Math.sin(RISE)
const MIDDLE = 0.4
const EDGE = { left: 0, right: 0.9, bottom: -0.84, top: 0.84 }
const NARROW = { left: -0.9, right: 0.9, bottom: -0.45, top: 0.84 }
const STEPS = 40
const UP: Vec3 = [0, 1, 0]

interface Subject { centre: Vec3; pts: readonly Vec3[]; scale: number }
interface Shot { cue: ActionCue; span: NativeSpan | null }

/** Pure-TS port of `client/src/actionCam.ts` with zero `three` imports. */
export class NativeActionCam implements NativeShotPort {
  phase: 'idle' | 'entering' | 'holding' | 'returning' = 'idle'
  private parts: NativeActionCamParts
  private cue: ActionCue | null = null
  private span: NativeSpan | null = null
  private pending: Shot | null = null
  private since = 0
  private startEye: Vec3 = [0, 0, 0]
  private startQuat: Quat = [0, 0, 0, 1]
  private goalEye: Vec3 = [0, 0, 0]
  private goalQuat: Quat = [0, 0, 0, 1]
  private camEye: Vec3 = [0, 0, 0]
  private camQuat: Quat = [0, 0, 0, 1]
  private bottom: Vec3 = [0, 0, 1]
  private frameCentre: Vec3 = [0, 0, 0]
  private frameScale = 1
  private lastAspect = 16 / 9
  private edges = { left: 0, right: 0, bottom: 0, top: 0 }

  constructor(parts: NativeActionCamParts) {
    this.parts = parts
  }

  get active(): boolean {
    return this.phase !== 'idle'
  }
  get shown(): ActionCue | null {
    return this.phase === 'holding' ? this.cue : null
  }
  get animated(): boolean {
    return this.span !== null
  }
  get entersAt(): number | null {
    return this.phase === 'entering' || this.phase === 'holding'
      ? this.since + (this.phase === 'entering' ? TRAVEL_MS : 0)
      : null
  }
  get viewEye(): Vec3 {
    return this.active ? this.camEye : this.parts.baseEye()
  }
  get viewQuat(): Quat {
    return this.active ? this.camQuat : this.parts.baseQuat()
  }

  offer(cue: ActionCue, now: number): boolean {
    return this.queue({ cue, span: null }, now)
  }

  show(span: NativeSpan, now: number): boolean {
    return this.queue({ cue: span.cue, span }, now)
  }

  dismiss(): boolean {
    const was = this.active
    this.phase = 'idle'
    this.cue = null
    this.span = null
    this.pending = null
    return was
  }

  update(now: number, aspect = this.lastAspect): boolean {
    this.lastAspect = Math.max(0.05, aspect)
    if (!this.cue) return false
    if (!this.parts.eligible()) {
      this.dismiss()
      return false
    }
    if (this.phase !== 'returning' && !this.span && !this.parts.pose(this.cue.id)) {
      this.leave(now)
    }
    while (this.phase !== 'idle' && now - this.since >= this.dur()) {
      this.advance()
    }
    if (!this.cue) return false
    this.place(now, this.lastAspect)
    return true
  }

  box(width: number, height: number): Box | null {
    if (!this.active) return null
    const subject = this.subject()
    if (!subject) return null
    const aspect = Math.max(0.05, width / Math.max(1, height))
    if (!this.reach(subject.pts, this.camEye, this.camQuat, aspect)) return null
    const e = this.edges
    return {
      left: ((e.left + 1) * 0.5) * width,
      right: ((e.right + 1) * 0.5) * width,
      top: ((1 - e.top) * 0.5) * height,
      bottom: ((1 - e.bottom) * 0.5) * height,
    }
  }

  private queue(shot: Shot, now: number): boolean {
    if (this.active && shot.cue === this.cue) return false
    if (this.phase === 'idle') {
      if (this.ready(shot)) {
        this.begin(shot, now, this.parts.baseEye(), this.parts.baseQuat())
        return true
      }
      return false
    }
    if (this.phase === 'holding' && now >= this.since + this.dur() - 1 && this.ready(shot)) {
      this.begin(shot, now, this.camEye, this.camQuat)
      return true
    }
    if (this.phase !== 'returning') {
      this.pending = shot
      return false
    }
    if (this.ready(shot)) {
      this.begin(shot, now, this.camEye, this.camQuat)
      return true
    }
    return false
  }

  private ready(shot: Shot): boolean {
    if (!this.parts.eligible()) return false
    return shot.span ? shot.span.points.length > 0 : !!this.parts.pose(shot.cue.id)
  }

  private begin(shot: Shot, now: number, fromEye: Vec3, fromQuat: Quat) {
    this.cue = shot.cue
    this.span = shot.span
    if (shot.span) this.frameOf(shot.span)
    this.move('entering', fromEye, fromQuat, now)
  }

  private frameOf(span: NativeSpan) {
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    for (const p of span.points) {
      if (p[0] < minX) minX = p[0]
      if (p[1] < minY) minY = p[1]
      if (p[2] < minZ) minZ = p[2]
      if (p[0] > maxX) maxX = p[0]
      if (p[1] > maxY) maxY = p[1]
      if (p[2] > maxZ) maxZ = p[2]
    }
    this.frameCentre = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5]
    let far = 0
    for (const p of span.points) far = Math.max(far, vec3Dist(p, this.frameCentre))
    this.frameScale = Math.max(0.05, far)
    if (span.bottom) {
      const flat: Vec3 = [span.bottom[0], 0, span.bottom[2]]
      const lenSq = flat[0] * flat[0] + flat[2] * flat[2]
      this.bottom = lenSq > 1e-6 ? vec3Norm(flat) : [0, 0, 1]
    }
  }

  private dur(): number {
    return this.phase === 'holding' ? holdFor(this.span?.length ?? 0) : TRAVEL_MS
  }

  private move(phase: 'entering' | 'returning', eye: Vec3, quat: Quat, now: number) {
    this.phase = phase
    this.since = now
    this.startEye = [eye[0], eye[1], eye[2]]
    this.startQuat = [quat[0], quat[1], quat[2], quat[3]]
  }

  private leave(now: number) {
    const next = this.pending
    this.pending = null
    if (next && this.ready(next)) this.begin(next, now, this.camEye, this.camQuat)
    else this.move('returning', this.camEye, this.camQuat, now)
  }

  private advance() {
    if (this.phase === 'entering') {
      this.phase = 'holding'
      this.since += TRAVEL_MS
      return
    }
    if (this.phase === 'returning') {
      this.phase = 'idle'
      this.cue = null
      this.span = null
      return
    }
    this.since += this.dur()
    const next = this.pending
    this.pending = null
    if (next && this.ready(next)) this.begin(next, this.since, this.camEye, this.camQuat)
    else this.move('returning', this.camEye, this.camQuat, this.since)
  }

  private place(now: number, aspect: number) {
    const eased = smoothstep((now - this.since) / TRAVEL_MS, 0, 1)
    if (this.phase === 'returning') {
      this.camEye = vec3Lerp(this.startEye, this.parts.baseEye(), eased)
      this.camQuat = quatSlerp(this.startQuat, this.parts.baseQuat(), eased)
      return
    }
    const subject = this.subject()
    if (!subject) return
    this.aim(subject, this.span !== null && aspect < 1, aspect)
    if (this.phase === 'holding') {
      this.camEye = [this.goalEye[0], this.goalEye[1], this.goalEye[2]]
      this.camQuat = [this.goalQuat[0], this.goalQuat[1], this.goalQuat[2], this.goalQuat[3]]
    } else {
      this.camEye = vec3Lerp(this.startEye, this.goalEye, eased)
      this.camQuat = quatSlerp(this.startQuat, this.goalQuat, eased)
    }
  }

  private subject(): Subject | null {
    if (!this.cue) return null
    if (this.span) return { centre: this.frameCentre, pts: this.span.points, scale: this.frameScale }
    const card = this.parts.pose(this.cue.id)
    if (!card) return null
    const topRaw = applyQuat([0, 0, -1], card.q)
    const topLenSq = topRaw[0] * topRaw[0] + topRaw[2] * topRaw[2]
    if (topLenSq > 1e-6) {
      const inv = -1 / Math.sqrt(topLenSq)
      this.bottom = [topRaw[0] * inv, 0, topRaw[2] * inv]
    }
    const hw = (CARD_W * card.s) * 0.5
    const hh = (CARD_H * card.s) * 0.5
    const pts: Vec3[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([cx, cz]) =>
      vec3Add(applyQuat([cx * hw, 0, cz * hh], card.q), card.p),
    )
    return { centre: card.p, pts, scale: card.s }
  }

  private aim(s: Subject, narrow: boolean, aspect: number) {
    const edge = narrow ? NARROW : EDGE
    const cs = Math.cos(SWING), sn = Math.sin(SWING)
    const swungX = this.bottom[0] * cs + this.bottom[2] * sn
    const swungZ = -this.bottom[0] * sn + this.bottom[2] * cs
    const eyeDir: Vec3 = [swungX * COS_RISE, SIN_RISE, swungZ * COS_RISE]
    const goalQ = quatLookAt(eyeDir, UP)
    const right = applyQuat([1, 0, 0], goalQ)
    const rise = applyQuat([0, 1, 0], goalQ)
    const across = Math.tan(((this.parts.fov * Math.PI) / 180) * 0.5) * aspect
    const aside = narrow ? 0 : MIDDLE
    const above = narrow ? (NARROW.top + NARROW.bottom) * 0.5 : 0

    const put = (d: number): Vec3 => {
      const p1 = vec3Add(s.centre, vec3Scale(eyeDir, d))
      const p2 = vec3Add(p1, vec3Scale(right, -aside * d * across))
      return vec3Add(p2, vec3Scale(rise, (-above * d * across) / aspect))
    }
    const fits = (d: number): boolean => {
      const p = put(d)
      const e = this.edges
      return this.reach(s.pts, p, goalQ, aspect) &&
        e.left >= edge.left && e.right <= edge.right &&
        e.bottom >= edge.bottom && e.top <= edge.top
    }
    let near = s.scale * 1e-2
    let far = s.scale * 1e3
    for (let i = 0; i < STEPS; i++) {
      const mid = Math.sqrt(near * far)
      if (fits(mid)) far = mid
      else near = mid
    }
    this.goalEye = put(far)
    this.goalQuat = goalQ
  }

  private reach(pts: readonly Vec3[], eye: Vec3, quat: Quat, aspect: number): boolean {
    const { view, viewProj } = cameraMatrices(eye, quat, this.parts.fov, aspect, this.parts.near, this.parts.far)
    const e = this.edges
    e.left = e.bottom = Infinity
    e.right = e.top = -Infinity
    for (const at of pts) {
      const vz = view[2] * at[0] + view[6] * at[1] + view[10] * at[2] + view[14]
      if (vz >= 0) return false
      const ndc = projectPoint(at, viewProj)
      if (ndc.x < e.left) e.left = ndc.x
      if (ndc.x > e.right) e.right = ndc.x
      if (ndc.y < e.bottom) e.bottom = ndc.y
      if (ndc.y > e.top) e.top = ndc.y
    }
    return true
  }
}
