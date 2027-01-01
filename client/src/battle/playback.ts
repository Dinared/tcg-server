import { MathUtils, Quaternion, Vector3 } from 'three'
import type { BattleAction, BattlePlace } from '../../../shared/battle.ts'
import type { ActionCue } from '../../../shared/messages.ts'
import type { CardFront } from '../../../shared/types.ts'
import { type CardPose, holdFor, type ShotPort, type Span } from '../actionCam.ts'
import type { BattleStage, Cast, Motion, Timeline } from './types.ts'

/** The last part of a motion, which blends from its sample into where the card really is. */
const BLEND_MS = 200
/** Forgotten after this many, so that a session stays small. */
const SEEN_MAX = 1000

export interface PlaybackParts {
  stage: BattleStage
  /** The Action Cam, or whatever shows its shots. */
  camera: ShotPort
  /** What an action looks like in the world, made when it is offered. Null drops only that action. */
  cast(action: BattleAction): Cast | null
  /** Draws a card at this pose for a moment. A null pose gives it back. `front` is for a copy of a card that is not on the table. */
  pretend(id: string, pose: CardPose | null, front?: CardFront): void
  /** Where a card of the table is now, or null. */
  live(id: string): CardPose | null
  /** Whether this card is not on the table any more. */
  gone(id: string): boolean
  /** The timeline of a cast. Built when the action starts. */
  animate(cast: Cast): Timeline
}
/** Something waiting: an action with its cast, or an ordinary close look. */
type Entry = { action: BattleAction; cast: Cast } | { cue: ActionCue }
/** What plays now. `ends` is when the next one may start. */
interface Current {
  tl: Timeline | null; cast: Cast | null
  /** When the timeline starts: the moment the entry of the shot is over. */ start: number
  /** Whether the camera shows it. A shot that is let go still plays here. */ shot: boolean
  ends: number
  /** The time shown last, or -1 before the first frame. */ before: number
  /** Ids drawn elsewhere right now. */ touched: Set<string>
  /** Motions that have ended. */ ended: Set<Motion>
  /** Copies drawn for the whole timeline, by card id. */ held: Map<string, { pose: CardPose; front?: CardFront }>
  /** The front of each card the action names, for a copy of it. */ fronts: Map<string, CardFront>
}

const smooth = (t: number) => MathUtils.smoothstep(t, 0, 1)
/** The places of an action, as the rules named them, in the order of the outcomes. */
function placesOf(a: BattleAction): BattlePlace[] {
  const out: BattlePlace[] = [a.source]
  for (const o of a.outcomes) switch (o.what) {
    case 'hit': case 'condition': case 'recovery': out.push(o.target); break
    case 'switch': case 'cards': case 'evolve': out.push(o.from, o.to); if (o.what === 'evolve' && o.pile) out.push(o.pile); break
    case 'attach': out.push(o.host, ...o.cards); if (o.from) out.push(o.from); break
    case 'detach': out.push(o.host, ...o.cards); if (o.to) out.push(o.to); break
    case 'bench': out.push(o.card); if (o.from) out.push(o.from); break
  }
  return out
}

/**
 * Plays animations one after another, and close looks between them. Nothing overtakes: an ordinary cue waits for the animations in front of it.
 * The timeline starts exactly when the camera's entry is over, whatever the frame rate, and every marker is passed once.
 */
export class Playback {
  private queue: Entry[] = []
  private cur: Current | null = null
  private seen = new Set<string>()
  private last = 0
  private scratch: CardPose = { p: new Vector3(), q: new Quaternion(), s: 1 }
  private parts: PlaybackParts
  constructor(parts: PlaybackParts) { this.parts = parts }

  /** Whether anything plays or waits. */
  get busy() { return this.cur !== null || this.queue.length > 0 }
  /** The cards that take part in the animation that plays now: its source, its targets and the cards that move. Null when none plays. */
  get participants(): ReadonlySet<string> | null {
    const c = this.cur
    if (!c?.cast) return null
    const ids = new Set<string>()
    for (const p of placesOf(c.cast.action)) if (p.at === 'card') ids.add(p.id)
    for (const m of c.tl?.motions ?? []) ids.add(m.id)
    return ids
  }

  /** Adds actions to the end of the queue. An action seen before is dropped, and one with no cast. */
  offer(actions: BattleAction[], now: number) {
    this.last = now
    for (const action of actions) {
      if (this.seen.has(action.id)) continue
      if (this.seen.size >= SEEN_MAX) this.seen.clear()
      this.seen.add(action.id)
      const cast = this.parts.cast(action)
      if (cast) this.queue.push({ action, cast })
    }
  }
  /** An ordinary close look. It waits behind the animations, and a newer one replaces one that still waits. */
  cue(cue: ActionCue, now: number) {
    this.last = now
    const tail = this.queue.at(-1)
    if (tail && 'cue' in tail) this.queue[this.queue.length - 1] = { cue }
    else this.queue.push({ cue })
  }
  /** Moves things on to the time `now`. Returns true while anything plays or waits. */
  update(now: number): boolean {
    this.last = now
    // A frame that comes late starts the next one at the moment the last one really ended.
    let when = now
    for (;;) {
      const c = this.cur
      if (c) {
        // The camera may have let go by itself, such as when a menu opened: then the rest plays in the table view.
        if (c.shot && now >= c.start && now < c.ends && !this.parts.camera.active) { c.shot = false; c.ends = c.start + (c.tl?.length ?? 0) }
        if (now < c.start) return true
        if (c.tl) this.frame(c, now)
        if (now < c.ends) return true
        this.finish(c)
        this.cur = null
        when = Math.min(now, c.ends)
      }
      const next = this.queue.shift()
      if (!next) return false
      this.cur = this.begin(next, when)
    }
  }
  /** The camera is let go at once: the current animation goes on in the table view, and its shot is not reopened. Queued ones still play in order. */
  release(now = this.last) {
    this.parts.camera.dismiss()
    const c = this.cur
    if (!c || !c.shot) return
    c.shot = false
    c.start = Math.min(c.start, now)
    c.ends = c.start + (c.tl?.length ?? 0)
  }
  /** Drops everything: the queue, the copies of cards and the sounds and pictures of the stage. */
  stop() {
    this.queue = []
    if (this.cur) for (const id of this.cur.touched) this.parts.pretend(id, null)
    this.cur = null
    this.seen.clear()
    this.parts.camera.dismiss()
    this.parts.stage.clear()
  }

  /** Starts what comes next. Returns what plays, or null when it shows nothing at all. */
  private begin(e: Entry, now: number): Current | null {
    const { camera } = this.parts
    if ('cue' in e) {
      const shot = camera.offer(e.cue, now)
      if (!shot) return null
      const start = camera.entersAt ?? now
      return this.current({ tl: null, cast: null, start, shot, ends: start + holdFor(0) })
    }
    const src = e.action.source, tl = this.parts.animate(e.cast), target = placesOf(e.action).find(p => p.at === 'card' && (src.at !== 'card' || p.id !== src.id))
    let shot = false
    if (tl.bounds.length) {
      // The shot is framed from the target towards the source, so that the source is at the bottom of the screen.
      const bottom = new Vector3()
      if (target) bottom.subVectors(e.cast.source.p, e.cast.at(target).p)
      bottom.y = 0
      shot = camera.show({ cue: e.action.cue, points: tl.bounds, bottom: bottom.lengthSq() > 1e-6 ? bottom : undefined, length: tl.length }, now)
    }
    const start = shot ? camera.entersAt ?? now : now
    return this.current({ tl, cast: e.cast, start, shot, ends: start + (shot ? holdFor(tl.length) : tl.length) })
  }
  private current(o: Pick<Current, 'tl' | 'cast' | 'start' | 'shot' | 'ends'>): Current {
    const fronts = new Map<string, CardFront>()
    for (const p of o.cast ? placesOf(o.cast.action) : []) if (p.at === 'card') fronts.set(p.id, p.front)
    const c: Current = { ...o, before: -1, touched: new Set(), ended: new Set(), held: new Map(), fronts }
    // A Trainer that was used and a Pokémon that was beaten may have left the table. They stay in the picture until all of it is over, also while the camera comes.
    for (const p of o.cast ? placesOf(o.cast.action) : []) if (p.at === 'card' && !c.held.has(p.id) && this.parts.gone(p.id)) {
      const pose = o.cast!.at(p); c.held.set(p.id, { pose, front: p.front }); c.touched.add(p.id); this.parts.pretend(p.id, pose, p.front)
    }
    return c
  }
  /** Shows the timeline at `now`. Each card it moves is drawn where the motion says, blending into the live card at the end. */
  private frame(c: Current, now: number) {
    const tl = c.tl!, ms = Math.min(now - c.start, tl.length)
    if (ms === c.before) return
    this.parts.stage.show(tl, c.before, ms)
    c.before = ms
    for (const m of tl.motions) {
      if (ms < m.from || c.ended.has(m)) continue
      if (ms >= m.to) { c.ended.add(m); this.letGo(c, m.id); continue }
      m.sample(ms, this.scratch)
      const k = ms > m.to - BLEND_MS ? smooth((ms - (m.to - BLEND_MS)) / BLEND_MS) : 0, live = k > 0 ? this.parts.live(m.id) : null
      if (live) { this.scratch.p.lerp(live.p, k); this.scratch.q.slerp(live.q, k); this.scratch.s += (live.s - this.scratch.s) * k }
      c.touched.add(m.id)
      this.parts.pretend(m.id, this.scratch, c.fronts.get(m.id))
    }
  }
  /** The copy of a card that is held for the whole timeline stays, the others go back to where they are. */
  private letGo(c: Current, id: string) {
    const h = c.held.get(id)
    if (h) { this.parts.pretend(id, h.pose, h.front); return }
    c.touched.delete(id)
    this.parts.pretend(id, null)
  }
  /** Gives back every card that was drawn. */
  private finish(c: Current) {
    for (const id of c.touched) this.parts.pretend(id, null)
    c.touched.clear()
  }
}
