import { CARD_H } from '../../shared/layout.ts'

type Spot = { x: number; z: number }
/** What is over the table: where, and whether all may know where it was picked up. */
export interface Held { p: Spot; open: boolean }
/** Where the hand waits, in front of the cards it holds, while the others may not see more. */
export const AHEAD: readonly [number, number] = [0.35, 1.25]
/** The mouse has stopped when it moves no farther than this in so many milliseconds. */
const STILL = 0.1, STOP_MS = 150

/**
 * What the others are told about the hand that drags. Which card of your hand you play is nobody's business, and a line from where it left the hand would
 * show that. So for such cards they only learn that you reach, until the mouse has stopped somewhere away from your hand; from there on they see it move.
 */
export class Shy {
  private open = false; private left: Spot | null = null; private rest: Spot & { since: number } | null = null
  /** The place to tell, from your own seat; null while your hand is where it always is. */
  at(now: number, held: Held | null): [number, number] | null {
    if (!held) { this.open = false; this.left = this.rest = null; return null }
    const { p } = held, far = (q: Spot) => Math.hypot(p.x - q.x, p.z - q.z); this.left ??= { ...p }; if (held.open) this.open = true
    if (!this.open) {
      if (!this.rest || far(this.rest) > STILL) this.rest = { ...p, since: now }
      if (now - this.rest.since < STOP_MS || far(this.left) < CARD_H) return [...AHEAD]
      this.open = true
    }
    const round = (n: number) => Math.round(n * 100) / 100; return [round(p.x), round(p.z)]
  }
}
