import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { CARD_H, CARD_W, type Box } from '../../shared/layout.ts'
import type { ActionCue } from '../../shared/messages.ts'

export const TRAVEL_MS = 350, HOLD_MS = 4000
/** How long the picture holds once the entry is over: the reading hold, or the animation when that is longer. */
export const holdFor = (length: number) => Math.max(HOLD_MS, length)
/** Where a card is right now: its middle, its turn and its size. */
export interface CardPose { p: Vector3; q: Quaternion; s: number }
/** A shot of an animation. Its points stay in the picture, and it lasts `length` ms from the entry, so its hold is never shorter. */
export interface Span {
  cue: ActionCue
  /** World points that must lie in the picture: where the animation goes. */ points: Vector3[]
  /** Flat direction from the target to the source, which is the bottom of the screen. The printed bottom of the card when left out. */ bottom?: Vector3
  /** How long the animation runs, from the moment the entry is over. */ length: number
}
/** What the camera needs from the playback: it asks, and reads when the entry is over. */
export interface ShotPort {
  /** A close look at a card of the table. True when it is shown now. */
  offer(cue: ActionCue, now: number): boolean
  /** A close look at an animation. True when it is shown now. */
  show(span: Span, now: number): boolean
  /** Ends the shot at once. Whether there was one. */
  dismiss(): boolean
  /** When the entry of the shot shown ends, or null without one. */
  readonly entersAt: number | null
  /** Whether a shot is on, in any phase. */
  readonly active: boolean
}
export interface ActionCamParts {
  /** The camera of the seat. It is only read, never moved. */
  base: PerspectiveCamera
  /** Whether a shot may begin or go on: in the seat, and nothing else needs the screen. */
  eligible(): boolean
  /** The live pose of a card that this viewer sees face up, or null. */
  pose(id: string): CardPose | null
}

/** The shot camera stands this far above the mat, on the side of the printed bottom, and swings this far to one side for the angle. */
const RISE = MathUtils.degToRad(55), SWING = MathUtils.degToRad(10)
const COS_RISE = Math.cos(RISE), SIN_RISE = Math.sin(RISE)
/** The middle of the card sits at 70% of the width and the middle of the height, in units from -1 to 1 of the window. */
const MIDDLE = 0.4
/** The card must lie inside these edges of the window: 50% to 95% across and 8% to 92% up, in units from -1 to 1. */
const EDGE = { left: 0, right: 0.9, bottom: -0.84, top: 0.84 }
/** On a narrow window the points may use the full width, above a compact panel at the bottom. */
const NARROW = { left: -0.9, right: 0.9, bottom: -0.45, top: 0.84 }
/** Halvings of the search for the distance: enough that the card fits to the pixel. */
const STEPS = 40
const UP = new Vector3(0, 1, 0), ORIGIN = new Vector3()
/** What a shot is framed on: its middle, the points that must fit, and a size for the search. */
interface Subject { centre: Vector3; pts: readonly Vector3[]; scale: number }
interface Shot { cue: ActionCue; span: Span | null }

/** Shows a card close up for a moment, with a camera of its own, and goes back to exactly where you were. All times are in milliseconds. */
export class ActionCam implements ShotPort {
  readonly cam = new PerspectiveCamera()
  phase: 'idle' | 'entering' | 'holding' | 'returning' = 'idle'
  private parts: ActionCamParts
  /** The card or animation of the shot, and the next one, which waits for the hold to end. */
  private cue: ActionCue | null = null
  private span: Span | null = null
  private pending: Shot | null = null
  /** When the current phase began. */
  private since = 0
  /** Where the camera was when the travel began. */
  private start = { p: new Vector3(), q: new Quaternion() }
  /** Where the shot camera should be for the card right now. */
  private goal = { p: new Vector3(), q: new Quaternion() }
  /** The flat direction from the card towards its printed bottom. It is kept when the card stands on its edge and has none. */
  private bottom = new Vector3(0, 0, 1)
  /** The middle and size of an animation, which are fixed while it lasts. */
  private frame = { centre: new Vector3(), scale: 1 }
  private eye = new Vector3()
  private right = new Vector3()
  private rise = new Vector3()
  private look = new Matrix4()
  /** Scratch space, so that framing a card every frame makes no new objects. */
  private work = new Vector3()
  private seen = new Vector3()
  private corners = [0, 1, 2, 3].map(() => new Vector3())
  private edges = { left: 0, right: 0, bottom: 0, top: 0 }
  constructor(parts: ActionCamParts) { this.parts = parts }
  get active() { return this.phase !== 'idle' }
  /** The camera to draw with. */
  get view(): PerspectiveCamera { return this.active ? this.cam : this.parts.base }
  /** What the panel says. Only while the picture holds still. */
  get shown(): ActionCue | null { return this.phase === 'holding' ? this.cue : null }
  /** Whether the shot shown is of an animation, which lays out the panel differently on narrow screens. */
  get animated(): boolean { return this.span !== null }
  /** When the entry of the shot ends: the moment its animation starts. */
  get entersAt(): number | null { return this.phase === 'entering' || this.phase === 'holding' ? this.since + (this.phase === 'entering' ? TRAVEL_MS : 0) : null }

  /** A shot for this card, now or after the one that runs. Missed ones are forgotten. */
  offer(cue: ActionCue, now: number): boolean { return this.queue({ cue, span: null }, now) }
  /** A shot for an animation: its points are framed, and it runs as long as `length`. */
  show(span: Span, now: number): boolean { return this.queue({ cue: span.cue, span }, now) }
  /** Ends it at once, with whatever waits. Whether there was one. */
  dismiss(): boolean {
    const was = this.active
    this.phase = 'idle'; this.cue = null; this.span = null; this.pending = null
    return was
  }
  /** Call it once for each picture, after the cards have moved. Returns whether it goes on. */
  update(now: number): boolean {
    if (!this.cue) return false
    if (!this.parts.eligible()) { this.dismiss(); return false }
    // A card that has left the table ends the shot from where the camera is now.
    if (this.phase !== 'returning' && !this.span && !this.parts.pose(this.cue.id)) this.leave(now)
    // A late call moves on through every phase that has run out, so a long pause does not stretch the hold.
    while (this.phase !== 'idle' && now - this.since >= this.dur()) this.advance()
    if (!this.cue) return false
    this.place(now)
    return true
  }
  /** Where the shot is in the window, in pixels, or null without a shot. */
  box(width: number, height: number): Box | null {
    const subject = this.subject()
    if (!subject || !this.reach(subject.pts, this.cam)) return null
    const e = this.edges
    return { left: (e.left + 1) / 2 * width, right: (e.right + 1) / 2 * width, top: (1 - e.top) / 2 * height, bottom: (1 - e.bottom) / 2 * height }
  }

  private queue(shot: Shot, now: number): boolean {
    if (this.active && shot.cue === this.cue) return false
    if (this.phase === 'idle') { if (this.ready(shot)) { this.begin(shot, now, 'entering', this.parts.base); return true } return false }
    // The hold is over to the millisecond, but this frame has not moved on yet.
    if (this.phase === 'holding' && now >= this.since + this.dur() - 1 && this.ready(shot)) { this.begin(shot, now, 'entering', this.cam); return true }
    // Only one shot waits, so a newer one replaces an older one that has not been shown yet.
    if (this.phase !== 'returning') { this.pending = shot; return false }
    if (this.ready(shot)) { this.begin(shot, now, 'entering', this.cam); return true }
    return false
  }
  private ready(shot: Shot): boolean {
    if (!this.parts.eligible()) return false
    return shot.span ? shot.span.points.length > 0 : !!this.parts.pose(shot.cue.id)
  }
  private begin(shot: Shot, now: number, phase: 'entering', from: PerspectiveCamera) {
    this.cue = shot.cue; this.span = shot.span
    if (shot.span) this.frameOf(shot.span)
    this.move(phase, from, now)
  }
  /** The middle and size of an animation: the middle of its box, and the distance to its farthest point. */
  private frameOf(span: Span) {
    const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity)
    for (const p of span.points) { lo.min(p); hi.max(p) }
    this.frame.centre.addVectors(lo, hi).multiplyScalar(0.5)
    let far = 0; for (const p of span.points) far = Math.max(far, p.distanceTo(this.frame.centre))
    this.frame.scale = Math.max(0.05, far)
    if (span.bottom) { this.bottom.copy(span.bottom); this.bottom.y = 0; if (this.bottom.lengthSq() > 1e-6) this.bottom.normalize(); else this.bottom.set(0, 0, 1) }
  }
  /** The length of the phase that runs now. */
  private dur() { return this.phase === 'holding' ? holdFor(this.span?.length ?? 0) : TRAVEL_MS }
  /** Starts a travel from where `at` is now. */
  private move(phase: 'entering' | 'returning', at: PerspectiveCamera, now: number) {
    this.phase = phase; this.since = now
    this.start.p.copy(at.position); this.start.q.copy(at.quaternion)
  }
  /** The card has gone: moves on to the card that waits, if its card is still there, or else returns. */
  private leave(now: number) {
    const next = this.pending; this.pending = null
    if (next && this.ready(next)) this.begin(next, now, 'entering', this.cam)
    else this.move('returning', this.cam, now)
  }
  /** The time of this phase has run out. The next one counts from when this one should have ended. */
  private advance() {
    if (this.phase === 'entering') { this.phase = 'holding'; this.since += TRAVEL_MS; return }
    if (this.phase === 'returning') { this.phase = 'idle'; this.cue = null; this.span = null; return }
    this.since += this.dur()
    const next = this.pending; this.pending = null
    if (next && this.ready(next)) this.begin(next, this.since, 'entering', this.cam)
    else this.move('returning', this.cam, this.since)
  }
  /** Copies the lens of the seat, so that resizing the window refits the shot. */
  private sync() {
    const { base } = this.parts, { cam } = this
    if (cam.fov === base.fov && cam.aspect === base.aspect && cam.near === base.near && cam.far === base.far) return
    cam.fov = base.fov; cam.aspect = base.aspect; cam.near = base.near; cam.far = base.far; cam.updateProjectionMatrix()
  }
  /** Sets the shot camera for this moment. */
  private place(now: number) {
    this.sync()
    const { cam, start } = this, eased = MathUtils.smoothstep((now - this.since) / TRAVEL_MS, 0, 1)
    if (this.phase === 'returning') {
      const base = this.parts.base
      cam.position.lerpVectors(start.p, base.position, eased); cam.quaternion.slerpQuaternions(start.q, base.quaternion, eased)
    } else {
      // The goal follows the live card, so a card that is still settling is followed.
      const subject = this.subject()
      if (!subject) return
      this.aim(subject, this.span !== null && cam.aspect < 1)
      if (this.phase === 'holding') { cam.position.copy(this.goal.p); cam.quaternion.copy(this.goal.q) }
      else { cam.position.lerpVectors(start.p, this.goal.p, eased); cam.quaternion.slerpQuaternions(start.q, this.goal.q, eased) }
    }
    cam.updateMatrixWorld()
  }
  /** What the shot frames now: an animation, or the live card of the shot. Null when that card is gone. */
  private subject(): Subject | null {
    if (!this.cue) return null
    if (this.span) return { centre: this.frame.centre, pts: this.span.points, scale: this.frame.scale }
    const card = this.parts.pose(this.cue.id)
    if (!card) return null
    // The printed top lies flat and points along -z. A card on its edge has no such direction, so the last one stays.
    const top = this.work.set(0, 0, -1).applyQuaternion(card.q); top.y = 0
    if (top.lengthSq() > 1e-6) this.bottom.copy(top).negate().normalize()
    for (let i = 0; i < 4; i++) { const [x, z] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i]; this.corners[i].set(x * CARD_W * card.s / 2, 0, z * CARD_H * card.s / 2).applyQuaternion(card.q).add(card.p) }
    return { centre: card.p, pts: this.corners, scale: card.s }
  }
  /**
   * Puts the goal for a subject in `goal`: above its bottom and swung a little, then pulled back as far as it takes for all of it to fit, and slid sideways so that its middle is right of centre. Sliding keeps the gaze, where turning would tilt the card.
   */
  private aim(s: Subject, narrow: boolean) {
    const { cam, goal } = this, edge = narrow ? NARROW : EDGE
    this.eye.copy(this.bottom).applyAxisAngle(UP, SWING).multiplyScalar(COS_RISE).addScaledVector(UP, SIN_RISE)
    goal.q.setFromRotationMatrix(this.look.lookAt(this.eye, ORIGIN, UP))
    this.right.set(1, 0, 0).applyQuaternion(goal.q)
    // Half the width of the window per unit of depth, which is what the slide has to match.
    const across = Math.tan(MathUtils.degToRad(cam.fov) / 2) * cam.aspect
    // A narrow window has the panel below instead of beside it, so the middle goes up and not to the right.
    const rise = this.rise.set(0, 1, 0).applyQuaternion(goal.q), aside = narrow ? 0 : MIDDLE, above = narrow ? (NARROW.top + NARROW.bottom) / 2 : 0
    const put = (d: number) => goal.p.copy(s.centre).addScaledVector(this.eye, d).addScaledVector(this.right, -aside * d * across).addScaledVector(rise, -above * d * across / cam.aspect)
    const fits = (d: number) => {
      put(d); cam.position.copy(goal.p); cam.quaternion.copy(goal.q); cam.updateMatrixWorld()
      const e = this.edges
      return this.reach(s.pts, cam) && e.left >= edge.left && e.right <= edge.right && e.bottom >= edge.bottom && e.top <= edge.top
    }
    // Closer fits less, and farther fits more, so the nearest distance that fits is found by halving.
    let near = s.scale * 1e-2, far = s.scale * 1e3
    for (let i = 0; i < STEPS; i++) { const mid = Math.sqrt(near * far); if (fits(mid)) far = mid; else near = mid }
    put(far)
  }
  /** The edges of the points on the window, from -1 to 1 on both axes, in `edges`. False when one is behind the camera. */
  private reach(pts: readonly Vector3[], cam: PerspectiveCamera): boolean {
    const e = this.edges
    e.left = e.bottom = Infinity; e.right = e.top = -Infinity
    for (const at of pts) {
      if (this.seen.copy(at).applyMatrix4(cam.matrixWorldInverse).z >= 0) return false
      this.seen.copy(at).project(cam)
      e.left = Math.min(e.left, this.seen.x); e.right = Math.max(e.right, this.seen.x)
      e.bottom = Math.min(e.bottom, this.seen.y); e.top = Math.max(e.top, this.seen.y)
    }
    return true
  }
}
