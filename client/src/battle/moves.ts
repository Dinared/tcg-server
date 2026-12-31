import { Quaternion, Vector3 } from 'three'
import { CARD_H, CARD_W } from '../../../shared/layout.ts'
import type { BattlePlace } from '../../../shared/battle.ts'
import type { CardPose } from '../actionCam.ts'
import type { Cast, Motion } from './types.ts'

/** Eases from 0 to 1, slowly at both ends. */
export const smooth = (k: number) => k * k * (3 - 2 * k)
/** Starts slowly and gets quicker. */
export const speedUp = (k: number) => k * k
/** Starts quickly and slows down. */
export const slowDown = (k: number) => 1 - (1 - k) * (1 - k)
/** A time, a value, and the easing of the piece that ends here. */
export type Point = [at: number, value: number, ease?: (k: number) => number]
/** The value at `ms` on the way through `pts`, in time order. Each piece lands exactly on the value of its end. */
export function track(pts: Point[], ms: number): number {
  if (ms <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) {
    const [t1, v1, ease = smooth] = pts[i]
    if (ms <= t1) { const [t0, v0] = pts[i - 1], k = ease((ms - t0) / (t1 - t0)); return v0 * (1 - k) + v1 * k }
  }
  return pts[pts.length - 1][1]
}

/** When the attacker touches, and when the charge is over. */
export const CONTACT = 650, END = 1200
/** How long a recoil lasts, and the small gap left between two cards at contact. */
export const RECOIL = 350, GAP = 0.03
/** How high a charging card lifts off the mat. */
export const LIFT = 0.3
const UP = new Vector3(0, 1, 0)

/** The separate stages of a charge: approach, wind-up, strike, bounce and return, with the miss path's times. */
export interface LungeTiming {
  readonly approach: { readonly settleMs: number; readonly holdMs: number }
  readonly windUp: { readonly durationMs: number; readonly pull: number }
  readonly strike: { readonly durationMs: number }
  readonly bounce: { readonly durationMs: number; readonly amount: number }
  readonly ret: { readonly durationMs: number }
  readonly miss: { readonly farMs: number; readonly liftEndMs: number; readonly returnStartMs: number; readonly endMs: number }
}
/** The default charge timings: contact at 650 ms, bounce at 800 ms, back at 1200 ms. */
export const LUNGE: LungeTiming = {
  approach: { settleMs: 250, holdMs: 150 },
  windUp: { durationMs: 100, pull: 0.12 },
  strike: { durationMs: 150 },
  bounce: { durationMs: 150, amount: 0.12 },
  ret: { durationMs: 400 },
  miss: { farMs: 900, liftEndMs: 1000, returnStartMs: 1100, endMs: 1200 },
}
/** The named times of a charge, from the launch of the approach through to the end of the return. */
export function lungeTimes(t: LungeTiming = LUNGE) {
  const approachEnd = t.approach.settleMs + t.approach.holdMs
  const windUpEnd = approachEnd + t.windUp.durationMs
  const contact = windUpEnd + t.strike.durationMs
  const bounceEnd = contact + t.bounce.durationMs
  const end = bounceEnd + t.ret.durationMs
  return { launch: 0, settle: t.approach.settleMs, approachEnd, windUpEnd, contact, bounceEnd, end }
}
/** The along-charge path of a hit: approach, wind-up, strike, bounce and return. */
export function hitPath(t: LungeTiming, settle: number, pull: number, reachTo: number): { along: Point[]; end: number } {
  const times = lungeTimes(t), bounce = t.bounce.amount
  return {
    end: times.end,
    along: [[0, 0], [times.settle, settle], [times.approachEnd, settle], [times.windUpEnd, pull], [times.contact, reachTo, speedUp], [times.bounceEnd, reachTo - bounce, slowDown], [times.end, 0]],
  }
}
/** The along, across and rise paths of a miss: it veers past the target without touching it. */
export function missPath(t: LungeTiming, settle: number, pull: number, lift: number, far: number, side: number): { along: Point[]; across: Point[]; rise: Point[]; end: number } {
  const times = lungeTimes(t), m = t.miss
  return {
    end: m.endMs,
    along: [[0, 0], [times.settle, settle], [times.approachEnd, settle], [times.windUpEnd, pull], [times.contact, pull], [m.farMs, far], [m.returnStartMs, 0], [m.endMs, 0]],
    across: [[0, 0], [times.windUpEnd, 0], [times.contact, side], [m.returnStartMs, side], [m.endMs, 0]],
    rise: [[0, 0], [times.settle, lift], [m.liftEndMs, lift], [m.endMs, 0]],
  }
}

/** How far the card reaches from its middle along a flat direction (x, z), in world units. Uses the real corners, so a turned card reaches further on some sides. */
export function reach(pose: CardPose, x: number, z: number): number {
  const ex = new Vector3(1, 0, 0).applyQuaternion(pose.q), ez = new Vector3(0, 0, 1).applyQuaternion(pose.q)
  return pose.s * (CARD_W / 2 * Math.abs(ex.x * x + ex.z * z) + CARD_H / 2 * Math.abs(ez.x * x + ez.z * z))
}
/** The flat direction from one card's middle to another's, and how far apart they are. Straight towards the printed bottom of the attacker when they share a middle. */
export function flat(from: CardPose, to: CardPose): { x: number; z: number; len: number } {
  const dx = to.p.x - from.p.x, dz = to.p.z - from.p.z, len = Math.hypot(dx, dz)
  return len > 1e-6 ? { x: dx / len, z: dz / len, len } : { x: 0, z: 1, len }
}

/** The card that a motion moves, by its id in the game. */
export const cardOf = (place: BattlePlace) => (place.at === 'card' ? place.id : '')
export interface LungeOptions {
  /** It veers past the defender and comes back, touching nothing. */
  missed?: boolean
  /** How high the card lifts on its way, in world units. */
  lift?: number
  /** The separate stages of the charge. Left out, the default timings. */
  timing?: LungeTiming
}
/** The charge of an attacking card at `target`. It starts and ends at exactly the pose of the source. On a miss it veers to the side of the defender, without ever overlapping its corners. */
export function lunge(cast: Cast, target: CardPose, o: LungeOptions = {}): Motion {
  const src = cast.source, { x, z, len } = flat(src, target), n = { x: -z, z: x }, lift = o.lift ?? LIFT, t = o.timing ?? LUNGE
  // The travel: until the two cards are a gap apart, along the axis.
  const C = Math.max(0, len - (reach(src, x, z) + reach(target, x, z) + GAP)), settle = Math.max(0, C - 0.3), pull = Math.max(0, settle - t.windUp.pull)
  const bounce = o.missed ? 0 : t.bounce.amount, far = C + reach(src, x, z) + reach(target, x, z) + 0.3, side = reach(src, n.x, n.z) + reach(target, n.x, n.z) + 0.1
  const hit = hitPath(t, settle, pull, C), miss = missPath(t, settle, pull, lift, far, side)
  const along: Point[] = o.missed ? miss.along : hit.along
  const across: Point[] = o.missed ? miss.across : [[0, 0], [hit.end, 0]]
  const rise: Point[] = o.missed ? miss.rise : [[0, 0], [t.approach.settleMs, lift], [lungeTimes(t).contact, 0, speedUp], [hit.end, 0]]
  const axis = new Vector3(n.x, 0, n.z), turn = new Quaternion(), end = o.missed ? miss.end : hit.end
  return {
    id: cardOf(cast.action.source), from: 0, to: end,
    sample(ms, out) {
      const s = track(along, ms), lat = track(across, ms), h = track(rise, ms)
      out.p.set(src.p.x + x * s + n.x * lat, src.p.y + h, src.p.z + z * s + n.z * lat)
      out.q.copy(src.q)
      // It tips a little while it is in the air, like a runner; never at the start, the contact or the end.
      if (lift && h) out.q.premultiply(turn.setFromAxisAngle(axis, -0.12 * (h / lift)))
      out.s = src.s
    },
  }
}

/** A small push of a defender along `push` after contact, back to exactly where it was. */
export function recoil(id: string, target: CardPose, push: { x: number; z: number }, at: number, amount = 0.12, span = RECOIL): Motion {
  return {
    id, from: at, to: at + span,
    sample(ms, out) {
      const k = (ms - at) / span, d = ms <= at || ms >= at + span ? 0 : amount * Math.sin(Math.PI * k)
      out.p.set(target.p.x + push.x * d, target.p.y, target.p.z + push.z * d); out.q.copy(target.q); out.s = target.s
    },
  }
}

/** A card that tumbles once in the air, on an arc from `from` to `to`, and rests at the end. */
export function hop(id: string, from: CardPose, to: CardPose, at: number, span: number, height: number, turns = 1): Motion {
  return {
    id, from: at, to: at + span,
    sample(ms, out) {
      const k = Math.min(1, Math.max(0, (ms - at) / span))
      if (k <= 0) { out.p.copy(from.p); out.q.copy(from.q); out.s = from.s; return }
      out.p.lerpVectors(from.p, to.p, k); out.p.y += height * Math.sin(Math.PI * k); out.q.copy(from.q).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), k < 1 ? k * turns * 2 * Math.PI : 0)); out.s = from.s
      if (k >= 1) out.p.copy(to.p)
    },
  }
}

/** The corners of a card lying flat, from its middle. */
export function corners(pose: CardPose): Vector3[] {
  const ex = new Vector3(1, 0, 0).applyQuaternion(pose.q), ez = new Vector3(0, 0, 1).applyQuaternion(pose.q), hw = CARD_W / 2 * pose.s, hh = CARD_H / 2 * pose.s
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new Vector3(pose.p.x + ex.x * hw * a + ez.x * hh * b, pose.p.y, pose.p.z + ex.z * hw * a + ez.z * hh * b))
}
/** The picture of a creature that stands on a card, in card sizes: its foot this far towards the printed top, up to `high` tall, and `half` wide to each side. Downloaded ones fit; one that the owner made taller may leave the picture for a moment. */
export const FIGURE = { foot: 0.4, high: 0.7, half: 0.5 }
/** The corners of the figure that stands on a card at `pose`, upright in the world. Square around the foot, so that it is whole from any side. */
export function figure(pose: CardPose): Vector3[] {
  const top = new Vector3(0, 0, -1).applyQuaternion(pose.q); top.y = 0
  const foot = pose.p.clone().addScaledVector(top, FIGURE.foot * CARD_H * pose.s), hw = FIGURE.half * CARD_W * pose.s, high = FIGURE.high * CARD_H * pose.s
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, z]) => [new Vector3(foot.x + x * hw, foot.y, foot.z + z * hw), new Vector3(foot.x + x * hw, foot.y + high, foot.z + z * hw)])
}
/** Points that must stay in the picture: the corners of the cards, the way between them, and room for effects around each of those, `margin` wide. The figures of the cards, and of the `walk` poses, are kept whole as well. */
export function bounds(cards: CardPose[], path: Vector3[] = [], margin = 0.3, walk: CardPose[] = []): Vector3[] {
  const pts = [...cards.flatMap(corners), ...path]
  return [...pts.flatMap(p => [p, new Vector3(p.x - margin, p.y, p.z - margin), new Vector3(p.x + margin, p.y, p.z + margin), new Vector3(p.x + margin, p.y, p.z - margin), new Vector3(p.x - margin, p.y, p.z + margin)]), ...[...cards, ...walk].flatMap(figure)]
}
/** Where a motion goes, sampled as whole poses: the turn and the size too. */
export function poses(m: Motion, step = 50): CardPose[] {
  const out = { p: new Vector3(), q: new Quaternion(), s: 1 }, list: CardPose[] = [], at = (t: number) => { m.sample(t, out); list.push({ p: out.p.clone(), q: out.q.clone(), s: out.s }) }
  for (let t = m.from; t < m.to; t += step) at(t)
  at(m.to); return list
}
/** Where a motion goes, sampled. */
export function trace(m: Motion, step = 50): Vector3[] {
  return poses(m, step).map(p => p.p)
}
