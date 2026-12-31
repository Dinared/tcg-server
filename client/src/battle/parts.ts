import { Quaternion, Vector3 } from 'three'
import type { BattlePlace, Condition } from '../../../shared/battle.ts'
import { BURNS, type Emitter } from '../effects.ts'
import type { CardPose } from '../actionCam.ts'
import { SHARED } from './authoring.ts'
import { bounds, cardOf, poses, recoil, trace } from './moves.ts'
import type { Cast, Marker, Motion, Prop, SharedDefaults, SoundName, Timeline } from './types.ts'

const UP = new Vector3(0, 1, 0)
/** Colours of the conditions, the same wherever they are shown. */
export const CONDITION_COLOR: Record<Condition, string> = SHARED.conditions
const PUFF: Emitter[] = [{ shape: 'smoke', n: 6, from: 'marker', over: 0.3, life: [0.5, 0.9], size: [0.2, 0.35], up: [0.1, 0.3], out: 0.25, drag: 2, lift: 0.02, sway: 0.02, young: '#8d5cd6', old: '#4b2f7a', solid: 1 }]
const SPARK: Emitter[] = [{ shape: 'ember', n: 10, from: 'marker', over: 0.2, life: [0.3, 0.6], size: [0.05, 0.02], up: [0.4, 0.9], out: 0.5, drag: 1.5, lift: -1.5, sway: 0, young: '#fff4c8', old: '#c9a2ff', solid: 0.3 }]
const DUST: Emitter[] = [{ shape: 'smoke', n: 7, from: 'marker', over: 0.25, life: [0.6, 1.0], size: [0.18, 0.3], up: [0.05, 0.2], out: 0.4, drag: 2.2, lift: 0.01, sway: 0.03, young: '#d8c39a', old: '#8a7756', solid: 1 }]
/** What a hit shows, and what the others use. Each is a list of emitters. */
export const LOOKS = { puff: PUFF, spark: SPARK, dust: DUST, burn: BURNS.C.look, impact: SPARK }

/** A card or a place that a move reaches, with what was done there. */
export interface Target { pose: CardPose; place: BattlePlace; hit: boolean; damage: number; prevented: boolean; conditions: Condition[] }
const same = (a: BattlePlace, b: BattlePlace) => a.at === 'card' && b.at === 'card' ? a.id === b.id : a.at === 'zone' && b.at === 'zone' && a.seat === b.seat && a.zone === b.zone
/** The places that an action reached, in the order of the outcomes. Empty when nothing was. */
export function targets(cast: Cast): Target[] {
  const list: Target[] = []
  const of = (place: BattlePlace) => {
    let t = list.find(x => same(x.place, place))
    if (!t) { t = { pose: cast.at(place), place, hit: false, damage: 0, prevented: false, conditions: [] }; list.push(t) }
    return t
  }
  for (const o of cast.action.outcomes) {
    if (o.what === 'hit') { const t = of(o.target); t.hit = true; t.damage += o.damage; t.prevented ||= !!o.prevented }
    else if (o.what === 'condition') of(o.target).conditions.push(o.which)
  }
  return list
}
/** A place for an action with no target: a point in front of the player of the source, so that it still has something to show. However the card is turned, as a Confused one lies upside down. */
export function ahead(cast: Cast, dist = 1.1): CardPose {
  const { p, s } = cast.source, from = cast.action.source, q = cast.source.q.clone(); if (from.at === 'card') q.premultiply(new Quaternion().setFromAxisAngle(UP, from.turn * Math.PI / 2))
  return { p: p.clone().addScaledVector(new Vector3(0, 0, -1).applyQuaternion(q), dist * s), q, s }
}
/** The pose of an object with its middle at (x, y, z), size `s` and turned `yaw` around the up direction. */
export function put(out: CardPose, x: number, y: number, z: number, s = 1, yaw = 0): void {
  out.p.set(x, y, z); out.q.setFromAxisAngle(UP, yaw); out.s = s
}
/** Turns a flat object so that it points along (x, z). */
export const heading = (x: number, z: number) => Math.atan2(-z, x)
/** A prop drawn from `from` to `to`. `fn` sets its pose at `k` (0 to 1) and gives its opacity; 1 when it gives none. `rim` is its secondary colour. */
export function prop(look: Prop['look'], color: string, from: number, to: number, fn: (k: number, out: CardPose) => number | void, rim?: string): Prop {
  const p: Prop = { look, color, from, to, sample: (k, out) => ({ opacity: fn(k, out) ?? 1 }) }
  if (rim !== undefined) p.rim = rim
  return p
}
/** A still ring on a spot, from `r0` to `r1` in world units, fading as it grows. */
export function ring(color: string, at: { x: number; y: number; z: number }, from: number, to: number, r0: number, r1: number): Prop {
  return prop('ring', color, from, to, (k, out) => { put(out, at.x, at.y, at.z, r0 + (r1 - r0) * k); return 1 - k })
}
/** A point just above a pose, to start a burst or a prop from. */
export const lifted = (pose: CardPose, dy = 0.03): CardPose => ({ p: pose.p.clone().add(new Vector3(0, dy, 0)), q: pose.q.clone(), s: pose.s })
/** Where a Bezier curve of two ends and a bend is at `k`. */
export function curve(a: Vector3, b: Vector3, bend: Vector3, k: number, out: Vector3): Vector3 {
  const u = 1 - k
  return out.set(u * u * a.x + 2 * u * k * bend.x + k * k * b.x, u * u * a.y + 2 * u * k * bend.y + k * k * b.y, u * u * a.z + 2 * u * k * bend.z + k * k * b.z)
}
/** Deterministic numbers from 0 to 1, for scatter that looks the same every time. */
export const wobble = (i: number) => (i * 0.618034 + 0.31) % 1

export interface ContactOptions {
  /** The sound at the moment of contact. Left out, the contact is silent. */
  sound?: SoundName
  /** The burst look. */
  look?: Emitter[]
  /** A push of the defender along this flat direction. Left out, it does not move. */
  push?: { x: number; z: number }
  /** The recoil of the defender, over the shared defaults. */
  recoil?: { amount?: number; durationMs?: number }
  /** When the condition visuals begin, and how long they last. */
  conditionsAt?: number; span?: number
}

/** Collects what one action draws, and seals it into a timeline. */
export class Scene {
  motions: Motion[] = []; props: Prop[] = []; markers: Marker[] = []; poses: CardPose[] = []
  readonly cast: Cast
  readonly shared: SharedDefaults
  constructor(cast: Cast, shared: SharedDefaults = SHARED) { this.cast = cast; this.shared = shared; this.poses.push(cast.source) }
  /** Adds a card or place that the picture must keep in view. */
  see(pose: CardPose): CardPose { this.poses.push(pose); return pose }
  move(m: Motion) { this.motions.push(m) }
  add(p: Prop) { this.props.push(p) }
  /** Something that begins at `at`: a sound, a burst, or both. */
  mark(at: number, sound?: SoundName, burst?: Marker['burst']) { this.markers.push({ at, sound, burst }) }
  /** A sound, and a burst where something is struck. On a miss it is a swish with no burst. */
  impact(at: number, sound: SoundName, look?: Emitter[], pose?: CardPose) { const miss = this.cast.action.missed; this.mark(at, miss ? this.shared.miss.sound : sound, !miss && look && pose ? { look, pose } : undefined) }
  /** The damage of a hit. A shield instead when it was prevented; nothing at all on a miss. Conditions follow a hit. */
  contact(t: Target, at: number, o: ContactOptions = {}) {
    const shared = this.shared.contact
    if (this.cast.action.missed || !t.hit) return
    this.see(t.pose)
    if (t.prevented) {
      this.mark(at, shared.shield.sound)
      this.add(prop('shield', shared.shield.color, at, at + shared.shield.durationMs, (k, out) => { put(out, t.pose.p.x, t.pose.p.y + 0.04, t.pose.p.z, shared.shield.r0 + (shared.shield.r1 - shared.shield.r0) * k); return 1 - k }))
    } else {
      this.mark(at, o.sound, { look: o.look ?? LOOKS.impact, pose: lifted(t.pose) })
      this.add(prop('starburst', shared.starburst.color, at, at + shared.starburst.durationMs, (k, out) => { put(out, t.pose.p.x, t.pose.p.y + 0.04, t.pose.p.z, shared.starburst.size0 + (shared.starburst.size1 - shared.starburst.size0) * k, k); return 1 - k }))
      this.add(prop('ring', shared.ring.color, at, at + shared.ring.durationMs, (k, out) => { put(out, t.pose.p.x, t.pose.p.y + 0.03, t.pose.p.z, shared.ring.r0 + (shared.ring.r1 - shared.ring.r0) * k); return 1 - k }))
      if (o.push) this.move(recoil(cardOf(t.place), t.pose, o.push, at, o.recoil?.amount ?? shared.recoil.amount, o.recoil?.durationMs ?? shared.recoil.durationMs))
    }
    this.conditions(t, o.conditionsAt ?? at + shared.conditionsDelayMs, o.span ?? shared.conditionsSpanMs)
  }
  /** What the conditions of a target look like, from `at` for `span` ms. Only those that the outcomes give. */
  conditions(t: Target, at: number, span = this.shared.contact.conditionsSpanMs) {
    if (this.cast.action.missed) return
    this.see(t.pose)
    const c = t.pose.p, end = at + span, colors = this.shared.conditions
    for (const k of new Set(t.conditions)) {
      if (k === 'poisoned') for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + 0.4, r = 0.12 + 0.12 * wobble(i)
        this.add(prop('bubble', colors.poisoned, at + i * 90, end, (f, out) => { put(out, c.x + Math.cos(a) * r, c.y + 0.05 + f * 0.8, c.z + Math.sin(a) * r, (0.03 + 0.02 * wobble(i + 2)) * (1 + 0.3 * f)); return 1 - f * f }))
      }
      if (k === 'confused') for (let i = 0; i < 2; i++) this.add(prop('spiral', colors.confused, at + i * 120, end, (f, out) => { put(out, c.x, c.y + 0.08 + 0.25 * f, c.z, 0.18 + 0.2 * f, f * 4 + i * 3); return 1 - f }))
      if (k === 'burned') this.mark(at, undefined, { look: LOOKS.burn, pose: lifted(t.pose, 0.04) })
      if (k === 'asleep') this.add(prop('cloud', colors.asleep, at, end, (f, out) => { put(out, c.x, c.y + 0.12 + 0.3 * f, c.z, 0.25 + 0.2 * f); return 0.7 * (1 - f) * (0.8 + 0.2 * Math.sin(f * 9)) }))
      if (k === 'paralyzed') for (let i = 0; i < 3; i++) this.add(prop('starburst', colors.paralyzed, at + i * 60, at + 420, (f, out) => { const a = i * 2.1; put(out, c.x + Math.cos(a) * 0.18, c.y + 0.1, c.z + Math.sin(a) * 0.18, 0.12, f * 3); return (1 - f) * (0.5 + 0.5 * Math.sin(f * 30 + i)) }))
    }
  }
  /** Seals what was collected. The length covers every motion, prop and burst, and is at least a second. */
  seal(length?: number): Timeline {
    let end = 0
    for (const m of this.motions) end = Math.max(end, m.to)
    for (const p of this.props) end = Math.max(end, p.to)
    for (const k of this.markers) end = Math.max(end, k.at + burstEnd(k.burst))
    const motions = this.motions, path = motions.flatMap(m => trace(m)), walk = motions.flatMap(m => poses(m))
    return { length: length ?? Math.max(1000, Math.ceil(end) + 50), bounds: bounds(this.poses, path, undefined, walk), motions, props: this.props, markers: [...this.markers].sort((a, b) => a.at - b.at) }
  }
}
/** When the last particle of a burst is gone, in milliseconds from its marker. Emitters count in seconds. The burst rate shortens them. */
export function burstEnd(b?: Marker['burst']): number {
  if (!b) return 0
  const rate = b.rate ?? b.tune?.rate ?? 1
  return 1000 * Math.max(0, ...b.look.map(e => ((e.wait ?? 0) + e.over + e.life[1]) / rate))
}
