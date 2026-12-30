import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { options } from './options.ts'
import { HOME, toSeat, type Seat } from '../../shared/layout.ts'
import type { Gaze } from '../../shared/types.ts'

const LOWEST = 0.7, HIGHEST = 7, FARTHEST = 14, STEP = 0.004
/** Closer than this counts as arrived, so that tiny drifts do not keep the view moving. */
const SETTLED = 0.002

/** What the table needs from a camera. */
export interface View {
  readonly cam: PerspectiveCamera; pitch: number
  visit(s: Seat): void; reset(): void; look(dx: number, dy: number): void; zoom(amount: number): void; gaze(): Gaze; update(dt: number): boolean
  /** On the way to a mat or back to the start by itself, not by wheel or keys. */
  readonly gliding: boolean
  /** All the way back in their own seat and at rest, wherever they look: only then the Action Cam may take over. */
  readonly ready: boolean
  /** Moves the eyes out of somebody's face at once. Unless they glide, they also stop heading there; `n` points away from that face. */
  shove(by: Vector3, n: Vector3): void
  /** Thrown back to the start by a bang. For a moment nothing else moves you, as wheels and keys are often still going. */
  bounce(): void
}
const DAZED = 0.6
/** What is left of the way from `at` to `to` when it may not go against `n`. */
const turnAway = (at: Vector3, to: Vector3, n: Vector3) => { const into = to.clone().sub(at).dot(n); if (into < 0) to.addScaledVector(n, -into) }
/** How far you can turn your head: at the seat, and with your neck stretched, when you can look back at yourself. */
const TURN = 2.1, stretched = (lean: number) => MathUtils.lerp(TURN, Math.PI, MathUtils.smoothstep(lean, 0.5, 2))
/** Where you look at the mat of a neighbour from: over their head and past it, as your eyes would otherwise be inside. */
const OVER = { up: 1.2, ahead: 0.9, pitch: -0.85 }
const LENS = [56, 1, 0.3, 130] as const
const turned = (yaw: number, pitch: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch))
/** The same angle between -180 and 180 degrees. */
const around = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI

/**
 * A seated player. The seat never moves: you can turn your head, and lean in from the seat with the wheel.
 * Rolling back always ends at the seat, whatever you looked at in between.
 */
export class SeatCamera implements View {
  readonly cam = new PerspectiveCamera(...LENS)
  yaw: number; pitch: number
  private readonly home: Seat
  private readonly rest = HOME.pitch
  private readonly seat: Vector3
  /** How far the eyes are from the seat, and where they are going. */
  private lean = new Vector3(); private leanTo = new Vector3()
  private turnTo: { yaw: number; pitch: number } | null = null
  gliding = false; private dazed = 0
  get ready() { return !this.gliding && !this.turnTo && !this.dazed && this.lean.length() < SETTLED && this.leanTo.length() < SETTLED }

  constructor(home: Seat) {
    this.home = home; this.pitch = this.rest; this.yaw = home.yaw
    this.seat = this.spot(home); this.apply()
  }
  /** The same view of a mat as you have of your own, always from your side of the table so left stays left. */
  private spot(s: Seat) { return new Vector3(s.x, HOME.y, s.z + (this.home.yaw === 0 ? 1 : -1) * HOME.back) }

  /** Leans over to someone's mat; `reset` or rolling back returns to your seat. */
  visit(s: Seat) {
    const beside = s.yaw === this.home.yaw && s.index !== this.home.index
    this.leanTo.copy(this.spot(s)).sub(this.seat); if (beside) this.leanTo.add(new Vector3(0, OVER.up, (this.home.yaw ? 1 : -1) * OVER.ahead))
    this.turnTo = { yaw: this.home.yaw, pitch: beside ? OVER.pitch : this.rest }; this.gliding = true
  }
  reset() { this.visit(this.home) }
  /** Who is hit in their seat goes on looking where they looked. */
  bounce() { if (this.lean.length() > 0.5) this.reset(); else { this.leanTo.set(0, 0, 0); this.gliding = true } this.dazed = DAZED }
  shove(by: Vector3, n: Vector3) {
    this.lean.add(by); this.lean.y = Math.max(this.lean.y, LOWEST - this.seat.y); if (!this.gliding) turnAway(this.lean, this.leanTo, n)
    this.apply()
  }

  look(dx: number, dy: number) {
    this.turnTo = null
    this.yaw -= dx * 0.0028; this.hold()
    this.pitch = MathUtils.clamp(this.pitch - dy * 0.0028, -1.5, 0.45)
    this.apply()
  }
  /**
   * Wheel: a negative amount leans straight ahead, a positive one goes back to the seat.
   * Just above the table you stop sinking and glide on in the same heading.
   */
  zoom(amount: number) {
    if (this.dazed) return
    this.gliding = false
    const to = this.leanTo, step = Math.abs(amount) * STEP
    if (amount > 0) { to.setLength(Math.max(0, to.length() - step)); return }
    const next = to.clone().addScaledVector(this.cam.getWorldDirection(new Vector3()), step)
    next.y = MathUtils.clamp(next.y, LOWEST - this.seat.y, HIGHEST - this.seat.y)
    if (next.length() <= FARTHEST) to.copy(next)
  }
  /** Keeps the head from turning further than the neck lets it. */
  private hold() { const most = stretched(this.lean.length()); this.yaw = MathUtils.clamp(this.yaw, this.home.yaw - most, this.home.yaw + most) }
  private apply() {
    this.cam.quaternion.copy(turned(this.yaw, this.pitch))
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
    this.dazed = Math.max(0, this.dazed - dt)
    const t = this.turnTo, off = this.lean.distanceTo(this.leanTo), turn = t ? Math.abs(t.yaw - this.yaw) + Math.abs(t.pitch - this.pitch) : 0
    if (!off && !t) { this.gliding = false; return this.dazed > 0 }
    const k = options.calm ? 1 : 1 - Math.exp(-dt * 10)
    if (off < SETTLED) this.lean.copy(this.leanTo); else this.lean.lerp(this.leanTo, k)
    if (!t) this.hold()
    if (t) {
      if (turn < 0.001) { this.yaw = t.yaw; this.pitch = t.pitch; this.turnTo = null } else { this.yaw += (t.yaw - this.yaw) * k; this.pitch += (t.pitch - this.pitch) * k }
    }
    this.apply()
    return true
  }
}

/** How far those who watch can fly: all around the table, but not through the floor or out of sight. */
const SKY = { min: new Vector3(-26, 0.5, -16), max: new Vector3(26, 12, 16) }
/** Units per second, and with Shift. */
const FLY = 6, FAST = 16
/** Which way each key flies: right, up, ahead. By their place on the keyboard, whatever is printed on them. */
const WAYS: Record<string, [number, number, number]> = {
  KeyW: [0, 0, 1], ArrowUp: [0, 0, 1], KeyS: [0, 0, -1], ArrowDown: [0, 0, -1], KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0],
}

/** Somebody who watches: a head without a body that flies wherever it likes. */
export class FlyCamera implements View {
  readonly cam = new PerspectiveCamera(...LENS)
  yaw = 0; pitch = 0; fast = false; gliding = false; readonly ready = false; private dazed = 0
  private at = new Vector3(); private to = new Vector3(); private turnTo: { yaw: number; pitch: number } | null = null
  private keys = new Set<string>(); private readonly start: number

  /** The first one starts behind the middle of the near side, the others next to them. */
  constructor(n = 0) {
    this.start = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.9; this.reset(); this.at.copy(this.to); Object.assign(this, this.turnTo); this.turnTo = null; this.apply()
  }
  private go(x: number, y: number, z: number, yaw: number) { this.to.set(x, y, z).clamp(SKY.min, SKY.max); this.turnTo = { yaw: this.yaw + around(yaw - this.yaw), pitch: HOME.pitch - 0.22 }; this.gliding = true }
  /** Looks at a mat over the head of its player. */
  visit(s: Seat) { this.go(s.x, HOME.y + 2.4, s.z + (s.yaw ? -1 : 1) * HOME.back, s.yaw) }
  reset() { this.go(this.start, HOME.y + 2.4, 5.8, 0) }
  bounce() { this.reset(); this.dazed = DAZED }
  shove(by: Vector3, n: Vector3) { this.at.add(by).clamp(SKY.min, SKY.max); if (!this.gliding) { turnAway(this.at, this.to, n); this.to.clamp(SKY.min, SKY.max) } this.apply() }
  look(dx: number, dy: number) { this.turnTo = null; this.yaw = around(this.yaw - dx * 0.0028); this.pitch = MathUtils.clamp(this.pitch - dy * 0.0028, -1.5, 1.5); this.apply() }
  /** Wheel: straight ahead or back. */
  zoom(amount: number) { if (this.dazed) return; this.gliding = false; this.to.addScaledVector(this.cam.getWorldDirection(new Vector3()), -amount * STEP).clamp(SKY.min, SKY.max) }
  /** A key went down or up. Returns whether it is one for flying. */
  key(code: string, down: boolean): boolean { if (!Object.hasOwn(WAYS, code)) return false; if (down) this.keys.add(code); else this.keys.delete(code); return true }
  /** Lets go of all keys, for when their release would go unnoticed. */
  stop() { this.keys.clear(); this.fast = false }
  private apply() { this.cam.quaternion.copy(turned(this.yaw, this.pitch)); this.cam.position.copy(this.at); this.cam.updateMatrixWorld() }
  /** In the coordinates of the table, as they have no seat. */
  gaze(): Gaze { return { eye: this.at.toArray(), yaw: around(this.yaw), pitch: this.pitch } }
  update(dt: number): boolean {
    this.dazed = Math.max(0, this.dazed - dt)
    if (this.keys.size && !this.dazed) {
      const way = new Vector3(); for (const k of this.keys) { const [x, y, z] = WAYS[k]; way.x += x; way.y += y; way.z -= z }
      // Up and down stay that, wherever you look.
      const up = way.y; way.setY(0).applyQuaternion(this.cam.quaternion); way.y += up
      if (way.lengthSq() > 1e-6) { this.turnTo = null; this.gliding = false; this.to.addScaledVector(way.normalize(), (this.fast ? FAST : FLY) * dt).clamp(SKY.min, SKY.max) }
    }
    const t = this.turnTo, off = this.at.distanceTo(this.to); if (!off && !t) { this.gliding = false; return this.keys.size > 0 || this.dazed > 0 }
    const k = options.calm ? 1 : 1 - Math.exp(-dt * 10)
    if (off < 0.002) this.at.copy(this.to); else this.at.lerp(this.to, k)
    if (t) { if (Math.abs(t.yaw - this.yaw) + Math.abs(t.pitch - this.pitch) < 0.001) { this.yaw = t.yaw; this.pitch = t.pitch; this.turnTo = null } else { this.yaw += (t.yaw - this.yaw) * k; this.pitch += (t.pitch - this.pitch) * k } }
    this.apply(); return true
  }
}
