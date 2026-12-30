import type { Scene } from 'three'
import type { Effects } from '../effects.ts'
import type { BattleStage, Timeline } from './types.ts'

/** A stand-in until the stage is in: nothing is drawn. */
export class Stage implements BattleStage {
  constructor(_scene: Scene, _effects: Effects) {}
  show(_line: Timeline, _before: number, _ms: number) {}
  clear() {}
}
