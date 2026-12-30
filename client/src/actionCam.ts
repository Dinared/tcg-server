import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { CARD_H, CARD_W, type Box } from '../../shared/layout.ts'
import type { ActionCue } from '../../shared/messages.ts'

export const TRAVEL_MS = 350, HOLD_MS = 4000
/** Where a card is right now: its middle, its turn and its size. */
export interface CardPose { p: Vector3; q: Quaternion; s: number }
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
/** Halvings of the search for the distance: enough that the card fits to the pixel. */
const STEPS = 40
const UP = new Vector3(0, 1, 0), ORIGIN = new Vector3()
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const

/** Shows a card close up for a moment, with a camera of its own, and goes back to exactly where you were. All times are in milliseconds. */
export class ActionCam {
  readonly cam = new PerspectiveCamera()
  phase: 'idle' | 'entering' | 'holding' | 'returning' = 'idle'
  private parts: ActionCamParts
  /** The card of the shot, and the next card, which waits for the hold to end. */
  private cue: ActionCue | null = null
  private pending: ActionCue | null = null
  /** When the current phase began. */
  private since = 0
  /** Where the camera was when the travel began. */
  private start = { p: new Vector3(), q: new Quaternion() }
  /** Where the shot camera should be for the card right now. */
  private goal = { p: new Vector3(), q: new Quaternion() }
  /** The flat direction from the card towards its printed bottom. It is kept when the card stands on its edge and has none. */
  private bottom = new Vector3(0, 0, 1)
  private eye = new Vector3()
  private right = new Vector3()
  private look = new Matrix4()
  /** Scratch space, so that framing a card every frame makes no new objects. */
  private work = new Vector3()
  private corner = new Vector3()
  private seen = new Vector3()
  private edges = { left: 0, right: 0, bottom: 0, top: 0 }
  constructor(parts: ActionCamParts) { this.parts = parts }
  get active() { return this.phase !== 'idle' }
  /** The camera to draw with. */
  get view(): PerspectiveCamera { return this.active ? this.cam : this.parts.base }
  /** What the panel says. Only while the picture holds still. */
  get shown(): ActionCue | null { return this.phase === 'holding' ? this.cue : null }

  /** A shot for this, now or after the one that runs. Missed ones are forgotten. */
  offer(cue: ActionCue, now: number): void {
    if (this.active && cue === this.cue) return
    if (this.phase === 'idle') { if (this.parts.eligible() && this.parts.pose(cue.id)) { this.cue = cue; this.move('entering', this.parts.base, now) } return }
    // Only one card waits, so a newer one replaces an older one that has not been shown yet.
    if (this.phase !== 'returning') { this.pending = cue; return }
    if (this.parts.eligible() && this.parts.pose(cue.id)) { this.cue = cue; this.move('entering', this.cam, now) }
  }
  /** Ends it at once, with whatever waits. Whether there was one. */
  dismiss(): boolean {
    const was = this.active
    this.phase = 'idle'; this.cue = null; this.pending = null
    return was
  }
  /** Call it once for each picture, after the cards have moved. Returns whether it goes on. */
  update(now: number): boolean {
    if (!this.cue) return false
    if (!this.parts.eligible()) { this.dismiss(); return false }
    // A card that has left the table ends the shot from where the camera is now.
    if (this.phase !== 'returning' && !this.parts.pose(this.cue.id)) this.leave(now)
    // A late call moves on through every phase that has run out, so a long pause does not stretch the hold.
    while (this.phase !== 'idle' && now - this.since >= this.length()) this.advance()
    if (!this.cue) return false
    this.place(now, this.cue)
    return true
  }
  /** Where the card is in the window, in pixels, or null without a shot. */
  box(width: number, height: number): Box | null {
    const cue = this.cue
    if (!cue) return null
    const card = this.parts.pose(cue.id)
    if (!card || !this.reach(card, this.cam)) return null
    const e = this.edges
    return { left: (e.left + 1) / 2 * width, right: (e.right + 1) / 2 * width, top: (1 - e.top) / 2 * height, bottom: (1 - e.bottom) / 2 * height }
  }

  private length() { return this.phase === 'holding' ? HOLD_MS : TRAVEL_MS }
  /** Starts a travel from where `at` is now. */
  private move(phase: 'entering' | 'returning', at: PerspectiveCamera, now: number) {
    this.phase = phase; this.since = now
    this.start.p.copy(at.position); this.start.q.copy(at.quaternion)
  }
  /** The card has gone: moves on to the card that waits, if its card is still there, or else returns. */
  private leave(now: number) {
    const next = this.pending; this.pending = null
    if (next && this.parts.pose(next.id)) { this.cue = next; this.move('entering', this.cam, now) }
    else this.move('returning', this.cam, now)
  }
  /** The time of this phase has run out. The next one counts from when this one should have ended. */
  private advance() {
    if (this.phase === 'entering') { this.phase = 'holding'; this.since += TRAVEL_MS; return }
    if (this.phase === 'returning') { this.phase = 'idle'; this.cue = null; return }
    this.since += HOLD_MS
    const next = this.pending; this.pending = null
    if (next && this.parts.eligible() && this.parts.pose(next.id)) { this.cue = next; this.move('entering', this.cam, this.since) }
    else this.move('returning', this.cam, this.since)
  }
  /** Copies the lens of the seat, so that resizing the window refits the shot. */
  private sync() {
    const { base } = this.parts, { cam } = this
    if (cam.fov === base.fov && cam.aspect === base.aspect && cam.near === base.near && cam.far === base.far) return
    cam.fov = base.fov; cam.aspect = base.aspect; cam.near = base.near; cam.far = base.far; cam.updateProjectionMatrix()
  }
  /** Sets the shot camera for this moment. */
  private place(now: number, cue: ActionCue) {
    this.sync()
    const { cam, start } = this, eased = MathUtils.smoothstep((now - this.since) / TRAVEL_MS, 0, 1)
    if (this.phase === 'returning') {
      const base = this.parts.base
      cam.position.lerpVectors(start.p, base.position, eased); cam.quaternion.slerpQuaternions(start.q, base.quaternion, eased)
    } else {
      // The goal follows the live card, so a card that is still settling is followed.
      const card = this.parts.pose(cue.id)
      if (!card) return
      this.aim(card)
      if (this.phase === 'holding') { cam.position.copy(this.goal.p); cam.quaternion.copy(this.goal.q) }
      else { cam.position.lerpVectors(start.p, this.goal.p, eased); cam.quaternion.slerpQuaternions(start.q, this.goal.q, eased) }
    }
    cam.updateMatrixWorld()
  }
  /**
   * Puts the goal for a card in `goal`: above its printed bottom and swung a little, then pulled back as far as it takes for the whole
   * card to fit, and slid sideways so that its middle is right of centre. Sliding keeps the gaze, where turning would tilt the card.
   */
  private aim(card: CardPose) {
    const { cam, goal } = this
    // The printed top lies flat and points along -z. A card on its edge has no such direction, so the last one stays.
    const top = this.work.set(0, 0, -1).applyQuaternion(card.q); top.y = 0
    if (top.lengthSq() > 1e-6) this.bottom.copy(top).negate().normalize()
    this.eye.copy(this.bottom).applyAxisAngle(UP, SWING).multiplyScalar(COS_RISE).addScaledVector(UP, SIN_RISE)
    goal.q.setFromRotationMatrix(this.look.lookAt(this.eye, ORIGIN, UP))
    this.right.set(1, 0, 0).applyQuaternion(goal.q)
    // Half the width of the window per unit of depth, which is what the slide has to match.
    const across = Math.tan(MathUtils.degToRad(cam.fov) / 2) * cam.aspect
    const put = (d: number) => goal.p.copy(card.p).addScaledVector(this.eye, d).addScaledVector(this.right, -MIDDLE * d * across)
    const fits = (d: number) => {
      put(d); cam.position.copy(goal.p); cam.quaternion.copy(goal.q); cam.updateMatrixWorld()
      const e = this.edges
      return this.reach(card, cam) && e.left >= EDGE.left && e.right <= EDGE.right && e.bottom >= EDGE.bottom && e.top <= EDGE.top
    }
    // Closer fits less, and farther fits more, so the nearest distance that fits is found by halving.
    let near = card.s * 1e-2, far = card.s * 1e3
    for (let i = 0; i < STEPS; i++) { const mid = Math.sqrt(near * far); if (fits(mid)) far = mid; else near = mid }
    put(far)
  }
  /** The edges of a card on the window, from -1 to 1 on both axes, in `edges`. False when a corner is behind the camera. */
  private reach(card: CardPose, cam: PerspectiveCamera): boolean {
    const e = this.edges
    e.left = e.bottom = Infinity; e.right = e.top = -Infinity
    for (const [x, z] of CORNERS) {
      const world = this.corner.set(x * CARD_W * card.s / 2, 0, z * CARD_H * card.s / 2).applyQuaternion(card.q).add(card.p)
      if (this.seen.copy(world).applyMatrix4(cam.matrixWorldInverse).z >= 0) return false
      world.project(cam)
      e.left = Math.min(e.left, world.x); e.right = Math.max(e.right, world.x)
      e.bottom = Math.min(e.bottom, world.y); e.top = Math.max(e.top, world.y)
    }
    return true
  }
}
