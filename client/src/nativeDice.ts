import type { DieKind, RollResult } from '../../shared/types.ts'
import { quatMul, quatSlerp, type Quat } from './nativeMath.ts'
import { options } from './options.ts'

export interface NativeDiePose {
  kind: DieKind
  label: string
  p: [number, number, number]
  q: Quat
  s: number
}

interface ThrowState {
  r: RollResult
  t: number
  told: boolean
  seat: number
  text: string
  poses: NativeDiePose[]
}

const HOLD = 5
const FADE = 0.7

/** Pure-TS port of `client/src/dice.ts` driving Rust 3D dice via `frame` IPC. */
export class NativeDice {
  private active: ThrowState[] = []
  private onDone: (result: RollResult, seat: number, text: string) => void

  constructor(onDone: (result: RollResult, seat: number, text: string) => void) {
    this.onDone = onDone
  }

  get busy(): boolean {
    return this.active.length > 0
  }

  play(r: RollResult, seat: number, text: string) {
    const fps = Math.max(1, r.fps)
    const end = r.frames.length / fps
    const state: ThrowState = {
      r,
      t: options.calm ? end : 0,
      told: false,
      seat,
      text,
      poses: r.dice.map(d => ({
        kind: d.kind,
        label: d.label,
        p: [0, 0.008, 0],
        q: [d.turn[0], d.turn[1], d.turn[2], d.turn[3]],
        s: d.kind === 'coin' ? (r.coin ?? 1) : 1,
      })),
    }
    this.sample(state, 1)
    this.active.push(state)
    if (!r.frames.length) {
      state.told = true
      this.onDone(r, seat, text)
    }
  }

  update(dt: number): boolean {
    const keep: ThrowState[] = []
    for (const st of this.active) {
      st.t += dt
      const fps = Math.max(1, st.r.fps)
      const end = st.r.frames.length / fps
      if (!st.told && st.t >= end) {
        st.told = true
        this.onDone(st.r, st.seat, st.text)
      }
      const gone = (st.t - end - HOLD) / FADE
      if (gone >= 1) continue
      const fadeScale = gone > 0 ? Math.max(0.001, 1 - gone) : 1
      this.sample(st, fadeScale)
      keep.push(st)
    }
    this.active = keep
    return this.active.length > 0
  }

  poses(): NativeDiePose[] {
    const out: NativeDiePose[] = []
    for (const st of this.active) {
      for (const p of st.poses) out.push(p)
    }
    return out
  }

  clear() {
    this.active = []
  }

  private sample(st: ThrowState, fadeScale: number) {
    const frames = st.r.frames
    if (!frames.length) return
    const at = Math.min(Math.max(0, st.t * st.r.fps), frames.length - 1)
    const i = Math.floor(at)
    const k = at - i
    const a = frames[i]
    const b = frames[Math.min(i + 1, frames.length - 1)]
    st.r.dice.forEach((d, n) => {
      const o = n * 7
      if (o + 6 >= a.length || o + 6 >= b.length) return
      const qa: Quat = [a[o + 3], a[o + 4], a[o + 5], a[o + 6]]
      const qb: Quat = [b[o + 3], b[o + 4], b[o + 5], b[o + 6]]
      const frameQ = quatSlerp(qa, qb, k)
      const baseScale = d.kind === 'coin' ? (st.r.coin ?? 1) : 1
      const turnQ: Quat = [d.turn[0] ?? 0, d.turn[1] ?? 0, d.turn[2] ?? 0, d.turn[3] ?? 1]
      st.poses[n] = {
        kind: d.kind,
        label: d.label,
        p: [
          a[o] + (b[o] - a[o]) * k,
          a[o + 1] + (b[o + 1] - a[o + 1]) * k + 0.008,
          a[o + 2] + (b[o + 2] - a[o + 2]) * k,
        ],
        q: quatMul(frameQ, turnQ),
        s: baseScale * fadeScale,
      }
    })
  }
}
