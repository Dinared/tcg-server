import type { PlayerInfo, TableCard, TableInfo } from '../../shared/cardMessages.ts'
import type { Now, TimingStyle, TrackTiming } from '../../shared/music.ts'
import type { MusicCue } from '../../shared/musicMemory.ts'
import type { Field, Ours } from '../../shared/ours.ts'
import { ownCode } from '../ownCode.ts'

/** Card-game music plugin: recognizes cues from public card state and owns its saved observation history.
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
