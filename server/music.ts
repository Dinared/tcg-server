import type { MusicChange, MusicSnapshot, PlayerInfo, TableCard, TableInfo } from '../shared/messages.ts'
import { MusicTiming, STEP, type MusicPosition, type Now, type TimingStyle, type TrackTiming } from '../shared/music.ts'
import type { MusicCue } from '../shared/musicMemory.ts'
import type { Field, Ours } from '../shared/ours.ts'
import { ownCode } from './ownCode.ts'

/** The plugin recognizes cues and owns its saved observation history.
 * Only public inputs and the score cross the room connection. */
export interface MusicInput {
  save(): unknown
  update(info: TableInfo, players: readonly Pick<PlayerInfo, 'id' | 'seat'>[], ours: Ours,
    phases: readonly string[], cards: readonly TableCard[], seats: readonly Field['seat'][]):
    { input: Now; cues: MusicCue[] }
}

export interface GameMusic {
  plugin: string
  style: TimingStyle<TrackTiming>
  observe(saved?: unknown): MusicInput
}

export const scores = await ownCode<GameMusic>('music', 'music')

/** Seconds between a public board change and its first eligible musical step. */
export const MUSIC_AHEAD = 1.25
export const MUSIC_INTERVAL = 5

export interface SavedMusicTimeline {
  version: 1
  game: string
  seq: number
  position: MusicPosition
  events: MusicChange[]
  /** Time remaining before the next step, independent of the process clock. */
  remaining: number
}

function sameInput(a: Now | null, b: Now) {
  return a && a.seat === b.seat && a.theme === b.theme && a.fighting === b.fighting &&
    a.attacks === b.attacks && a.heat === b.heat && a.low === b.low
}

/** The room's unsounded position and the already-announced changes that follow it. */
export class RoomMusic<T extends TrackTiming> {
  readonly game: string
  // Restoring a saved score gives it a new clock. Never persist the trace ID.
  private readonly traceId = crypto.randomUUID()
  private style: TimingStyle<T>
  private timing: MusicTiming<T>
  private seq = 0
  private events: MusicChange[] = []
  private input: Now | null = null
  private next: number | null = null
  private remaining = 0

  constructor(style: TimingStyle<T>, game: string, saved?: SavedMusicTimeline) {
    this.style = style
    this.game = game
    this.timing = new MusicTiming(style, game)
    if (saved?.version === 1 && saved.game === game) {
      this.timing.restore(saved.position)
      this.seq = saved.seq
      this.events = [...saved.events]
      this.input = this.events.at(-1)?.input ?? saved.position.input
      this.remaining = saved.remaining
    }
  }

  start(now: number) { this.next ??= now + this.remaining }

  pause(now: number) {
    this.advance(now)
    if (this.next !== null) this.remaining = this.next - now
    this.next = null
  }

  private advance(now: number) {
    while (this.next !== null && this.next < now) {
      this.next += this.timing.step(this.events).second * STEP
      while (this.events[0]?.at < this.timing.nextStep) this.events.shift()
    }
  }

  update(now: number, input: Now, cues: MusicCue[]): boolean {
    if (!cues.length && sameInput(this.input, input)) return false
    this.advance(now)
    let at = this.timing.nextStep
    if (this.seq > 0) {
      // Project the steps, including already-announced changes to tempo and handoffs.
      const timing = new MusicTiming(this.style, this.game)
      timing.restore(this.timing.save())
      let time = this.next ?? now + this.remaining
      while (time < now + MUSIC_AHEAD) time += timing.step(this.events).second * STEP
      at = timing.nextStep
    }
    this.events.push({ at: Math.max(at, this.events.at(-1)?.at ?? 0), input, cues })
    this.input = input
    this.seq++
    return true
  }

  snapshot(now: number): MusicSnapshot {
    this.advance(now)
    return {
      t: 'music', version: 1, game: this.game, traceId: this.traceId, seq: this.seq, position: this.timing.save(),
      serverTime: this.next ?? now + this.remaining, events: [...this.events],
    }
  }

  save(now: number): SavedMusicTimeline {
    const { version, game, seq, position, events, serverTime } = this.snapshot(now)
    return { version, game, seq, position, events, remaining: this.next === null ? this.remaining : serverTime - now }
  }
}
