import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { options } from './options.ts'
import { HOME, toSeat, type Seat } from '../../shared/layout.ts'
import type { Gaze } from '../../shared/types.ts'

const LOWEST = 0.7, HIGHEST = 7, FARTHEST = 14, STEP = 0.004

/**
 * A seated player. The seat never moves: you can turn your head, and lean in from the seat with the wheel.
 * Rolling back always ends at the seat, whatever you looked at in between.
 */
export class SeatCamera {
  readonly cam = new PerspectiveCamera(56, 1, 0.3, 90)
  yaw: number; pitch: number
  private readonly home: Seat
  /** Spectators stand behind the players and look over their heads. */
  private readonly above: number; private readonly rest: number
  private readonly seat: Vector3
  /** How far the eyes are from the seat, and where they are going. */
  private lean = new Vector3(); private leanTo = new Vector3()
  private turnTo: { yaw: number; pitch: number } | null = null

  constructor(home: Seat, above = 0) {
    this.home = home; this.above = above; this.rest = this.pitch = HOME.pitch - above * 0.09; this.yaw = home.yaw
    this.seat = this.spot(home); this.apply()
  }
  /** The same view of a mat as you have of your own, always from your side of the table so left stays left. */
  private spot(s: Seat) { return new Vector3(s.x, HOME.y + this.above, s.z + (this.home.yaw === 0 ? 1 : -1) * HOME.back) }

  /** Leans over to someone's mat; `reset` or rolling back returns to your seat. */
  visit(s: Seat) { this.leanTo.copy(this.spot(s)).sub(this.seat); this.turnTo = { yaw: this.home.yaw, pitch: this.rest } }
  reset() { this.visit(this.home) }

  look(dx: number, dy: number) {
    this.turnTo = null
    this.yaw = MathUtils.clamp(this.yaw - dx * 0.0028, this.home.yaw - 2.1, this.home.yaw + 2.1)
    this.pitch = MathUtils.clamp(this.pitch - dy * 0.0028, -1.5, 0.45)
    this.apply()
  }
  /**
   * Wheel: a negative amount leans straight ahead, a positive one goes back to the seat.
   * Just above the table you stop sinking and glide on in the same heading.
   */
  zoom(amount: number) {
    const to = this.leanTo, step = Math.abs(amount) * STEP
    if (amount > 0) { to.setLength(Math.max(0, to.length() - step)); return }
    const next = to.clone().addScaledVector(this.cam.getWorldDirection(new Vector3()), step)
    next.y = MathUtils.clamp(next.y, LOWEST - this.seat.y, HIGHEST - this.seat.y)
    if (next.length() <= FARTHEST) to.copy(next)
  }
  private apply() {
    this.cam.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), this.yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.pitch))
    this.cam.position.copy(this.seat).add(this.lean)
    this.cam.updateMatrixWorld()
  }
  /** What the other players see of you. */
  gaze(): Gaze {
    const p = this.cam.position, q = toSeat(this.home, p.x, p.z)
    return { eye: [q.x, p.y, q.z], yaw: this.yaw - this.home.yaw, pitch: this.pitch }
  }
  /** Returns true while still gliding. */
  update(dt: number): boolean {
    const t = this.turnTo, off = this.lean.distanceTo(this.leanTo), turn = t ? Math.abs(t.yaw - this.yaw) + Math.abs(t.pitch - this.pitch) : 0
    if (!off && !t) return false
    const k = options.calm ? 1 : 1 - Math.exp(-dt * 10)
    if (off < 0.002) this.lean.copy(this.leanTo); else this.lean.lerp(this.leanTo, k)
    if (t) {
      if (turn < 0.001) { this.yaw = t.yaw; this.pitch = t.pitch; this.turnTo = null } else { this.yaw += (t.yaw - this.yaw) * k; this.pitch += (t.pitch - this.pitch) * k }
    }
    this.apply()
    return true
  }
}
