import { CARD_H, CARD_W } from '../../shared/layout.ts'
import type { CardFront, CardView } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'
import { covers, type NativePoseRef, towards } from './nativeHolograms.ts'
import { applyQuat, clamp, vec3Add, vec3Norm, vec3Sub } from './nativeMath.ts'
import { options } from './options.ts'
import type { Vec3 } from './tableRenderer.ts'

export type SpriteSide = 'front' | 'back'

export interface DrawnNativeCard {
  id: string
  view: CardView | null
  front: CardFront | null
  faceUp: boolean
  pose: NativePoseRef
  facing?: number
}

export interface FrameSprite {
  id: string
  frontUrl: string
  backUrl: string
  side: SpriteSide
  anchor: Vec3
  yaw: number
  scale: number
  height: number
  frontOffset: [number, number]
  backOffset: [number, number]
  timeMs: number
  opacity: number
}

const REACH = 0.8
const BEHIND = -0.75
const BAND = 0.03
const FAINT = 0.22
const FADE = 0.25
const BEAT = 50
const SLOW = 100

const over = (v: CardView, q: CardView) =>
  q.id !== v.id && !q.on && q.zone === TABLE && q.index > v.index &&
  Math.abs(q.x - v.x) < CARD_W / 3 && Math.abs(q.z - v.z) < CARD_H / 5

export function turnOf(pose: NativePoseRef): number {
  const side = applyQuat([1, 0, 0], pose.q)
  return Math.atan2(-side[2], side[0])
}

export function anchorOf(pose: NativePoseRef, facing = turnOf(pose), reach = REACH): Vec3 {
  return towards(pose, facing, reach)
}

export function sideOf(
  pose: NativePoseRef,
  eye: Vec3,
  before: SpriteSide | null,
  facing = turnOf(pose),
  reach = REACH,
): SpriteSide {
  const dir = vec3Norm(vec3Sub(eye, anchorOf(pose, facing, reach)))
  const dot = -Math.sin(facing) * dir[0] - Math.cos(facing) * dir[2]
  return dot > BAND ? 'front' : dot < -BAND ? 'back' : (before ?? (dot < 0 ? 'back' : 'front'))
}

export function eligible(cards: Iterable<DrawnNativeCard>, only: ReadonlySet<string> | null = null): DrawnNativeCard[] {
  const all = [...cards]
  const out: DrawnNativeCard[] = []
  const ids = new Set<string>()
  for (const d of all) {
    if (!d.faceUp || !d.front?.sprite || ids.has(d.id) || (only && !only.has(d.id))) continue
    if (d.view && (d.view.zone !== TABLE || d.view.on)) continue
    if (all.some(q => d.view && q.view && over(d.view, q.view))) continue
    ids.add(d.id)
    out.push(d)
  }
  return out
}

interface LiveSprite {
  side: SpriteSide | null
  fade: number
}

/** Pure-TS port of `CardSprites` from `client/src/cardSprites.ts` for the Rust renderer. */
export class NativeSprites {
  private readyUrls = new Set<string>()
  private failedUrls = new Set<string>()
  private live = new Map<string, LiveSprite>()
  private output: FrameSprite[] = []
  private lastTime = 0

  markReady(urls: string[]) {
    for (const u of urls) this.readyUrls.add(u)
  }

  markFailed(urls: string[]) {
    for (const u of urls) this.failedUrls.add(u)
  }

  /** Whether this card expects a 3D sprite (loaded or still loading, and not failed). */
  has(front: CardFront | null): boolean {
    const sp = front?.sprite
    if (!sp) return false
    return !this.failedUrls.has(sp.front.url) && !this.failedUrls.has(sp.back.url)
  }

  ready(front: CardFront | null): boolean {
    const sp = front?.sprite
    if (!sp) return false
    return this.readyUrls.has(sp.front.url) && this.readyUrls.has(sp.back.url)
  }

  get active(): readonly FrameSprite[] {
    return this.output
  }

  update(f: {
    cards: Iterable<DrawnNativeCard>
    eye: Vec3
    nowMs: number
    reader?: number
    only: ReadonlySet<string> | null
    hidden: boolean
    pointed: string | null
  }): boolean {
    const dt = Math.min(0.1, Math.max(0, (f.nowMs - this.lastTime) / 1000))
    this.lastTime = f.nowMs
    const drawn = [...f.cards]
    const want = f.hidden ? [] : eligible(drawn, f.only)
    const at = f.pointed ? drawn.find(d => d.id === f.pointed) : undefined
    const points = at
      ? [-0.4, 0, 0.4].map(z => vec3Add(applyQuat([0, 0, z * CARD_H * at.pose.s], at.pose.q), at.pose.p))
      : []
    const beat = options.quality === 'low' ? SLOW : BEAT
    const timeMs = options.calm ? 0 : Math.floor(f.nowMs / beat) * beat

    const seen = new Set<string>()
    const nextOut: FrameSprite[] = []
    let moving = false

    for (const d of want) {
      const sp = d.front!.sprite!
      const facing = d.facing ?? turnOf(d.pose)
      const reach = f.reader !== undefined && Math.cos(facing - f.reader) < 0 ? BEHIND : REACH
      let st = this.live.get(d.id)
      if (!st) {
        st = { side: null, fade: 1 }
        this.live.set(d.id, st)
      }
      seen.add(d.id)
      st.side = sideOf(d.pose, f.eye, st.side, facing, reach)
      const faceUpNormal = applyQuat([0, 1, 0], d.pose.q)
      if (faceUpNormal[1] <= 0) continue

      const anchor = anchorOf(d.pose, facing, reach)
      const yaw = facing + (st.side === 'front' ? Math.PI : 0)
      const h = Math.min(1, Math.max(0.05, sp.height))
      const covered = Boolean(at && d.id !== f.pointed && points.some(q => covers(anchor, CARD_W * h, CARD_H * h, f.eye, q)))
      const goal = covered ? FAINT : 1
      const prevFade = st.fade
      st.fade = options.calm ? goal : st.fade + clamp(goal - st.fade, -dt / FADE, dt / FADE)
      if (st.fade !== prevFade) moving = true

      nextOut.push({
        id: d.id,
        frontUrl: sp.front.url,
        backUrl: sp.back.url,
        side: st.side,
        anchor,
        yaw,
        scale: d.pose.s,
        height: h,
        frontOffset: [sp.front.x ?? 0, sp.front.y ?? 0],
        backOffset: [sp.back.x ?? 0, sp.back.y ?? 0],
        timeMs,
        opacity: st.fade,
      })
    }

    for (const id of [...this.live.keys()]) {
      if (!seen.has(id)) {
        this.live.delete(id)
        moving = true
      }
    }
    this.output = nextOut
    return moving || (nextOut.length > 0 && !options.calm)
  }

  clear() {
    this.live.clear()
    this.readyUrls.clear()
    this.failedUrls.clear()
    this.output = []
  }
}
