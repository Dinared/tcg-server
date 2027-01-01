import { Vector3 } from 'three'
import type { View } from './camera.ts'

/** Two faces are never closer than this, from the middle of one head to the middle of the other. */
export const TOUCH = 0.85
/** Closing in faster than this, in units per second, is a bang and no kiss. Flying is slower, flying with Shift faster. */
export const HARD = 7
/** Heads have to part this much before they can touch again. */
const APART = 0.2
/** Speed is taken over about this many seconds: a single notch of the wheel must not count as a jump. */
const MEASURE = 0.1

/** Moves one head past another, both seen from the other one. Where they meet it slides along; `n` points from the other head to this one. Null when they do not meet. */
export function slide(from: Vector3, to: Vector3): { at: Vector3; n: Vector3; /** How far it would have gone into the other. */ lost: number } | null {
  // Heads that already overlap, such as after a bad connection, may part but not get closer.
  const r = Math.min(TOUCH, from.length()), d = to.clone().sub(from), a = d.lengthSq(), b = from.dot(d); if (b >= 0) return null
  const root = b * b - a * (from.lengthSq() - r * r); if (root < 0) return null
  const t = Math.max(0, (-b - Math.sqrt(root)) / a); if (t > 1) return null
  const at = from.clone().addScaledVector(d, t), n = at.lengthSq() > 1e-9 ? at.clone().normalize() : new Vector3(0, 1, 0), rest = d.multiplyScalar(1 - t), lost = Math.max(0, -rest.dot(n))
  return { at: at.add(rest).addScaledVector(n, lost), n, lost }
}

/** Keeps your face out of those of the others, and notices when they touch. */
export class Bumps {
  private last: Vector3 | null = null; private time = 0
  private known = new Map<number, { at: Vector3; /** Of your head, seen from theirs. */ speed: Vector3; touching: boolean }>()
  private touched: (seat: number, hard: boolean) => void
  constructor(touched: (seat: number, hard: boolean) => void) { this.touched = touched }

  /** `mine` is where your camera has just taken your head; it is moved to where it can be. `now` is in milliseconds. */
  update(now: number, mine: Vector3, others: Map<number, Vector3>, camera: Pick<View, 'shove' | 'gliding'>) {
    const before = this.last ?? mine.clone(), dt = Math.max(0.001, (now - this.time) / 1000), moved = before.distanceToSquared(mine) > 1e-10, gliding = camera.gliding; this.time = now
    for (const seat of this.known.keys()) if (!others.has(seat)) this.known.delete(seat)
    for (const [seat, at] of others) {
      let k = this.known.get(seat); if (!k) this.known.set(seat, k = { at: at.clone(), speed: new Vector3(), touching: false })
      const from = before.clone().sub(k.at), to = mine.clone().sub(at)
      k.speed.lerp(to.clone().sub(from).divideScalar(dt), 1 - Math.exp(-dt / MEASURE)); k.at.copy(at)
      // Who sits still is not pushed around: whoever comes closer is stopped by their own browser.
      const hit = moved ? slide(from, to) : null
      if (hit) {
        // On the way to a mat or back to the seat a head in the way is passed, over the top if need be.
        if (gliding) { hit.at.y += hit.lost * 0.5; const r = Math.min(TOUCH, from.length()); if (hit.at.length() < r) hit.at.setLength(r) }
        const stop = hit.at.add(at); camera.shove(stop.clone().sub(mine), hit.n); mine.copy(stop)
      }
      // The last bit of the way may take very long, so nearly there counts. Only who moved closer tells it.
      const far = mine.distanceTo(at), closer = moved && to.lengthSq() < from.lengthSq()
      if (hit || far < TOUCH + 0.03) {
        if (!k.touching && !gliding && (hit || closer)) this.touched(seat, -k.speed.dot(hit?.n ?? to.normalize()) > HARD)
        k.touching = true
      } else if (far > TOUCH + APART) k.touching = false
    }
    this.last = mine.clone()
  }
}

export { bang, bumpSound, readyKiss } from './bumpSound.ts'
