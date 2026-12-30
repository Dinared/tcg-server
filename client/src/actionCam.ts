import { PerspectiveCamera, type Quaternion, type Vector3 } from 'three'
import type { Box } from '../../shared/layout.ts'
import type { ActionCue } from '../../shared/messages.ts'

export const TRAVEL_MS = 350, HOLD_MS = 4000
/** Where a card is right now: its middle, its turn and its size. */
export interface CardPose { p: Vector3; q: Quaternion; s: number }
export interface ActionCamParts {
  /** The camera of the seat. It is only read, never moved. */
  base: PerspectiveCamera
  /** Whether a shot may begin or go on: in the seat, and nothing else needs the screen. */
  eligible(): boolean
  /** The live pose of a card that this viewer sees face up, or null. */
  pose(id: string): CardPose | null
}

/** Shows a card close up for a moment, with a camera of its own, and goes back to exactly where you were. All times are in milliseconds. */
export class ActionCam {
  readonly cam = new PerspectiveCamera()
  phase: 'idle' | 'entering' | 'holding' | 'returning' = 'idle'
  private parts: ActionCamParts
  constructor(parts: ActionCamParts) { this.parts = parts }
  get active() { return this.phase !== 'idle' }
  /** The camera to draw with. */
  get view(): PerspectiveCamera { return this.active ? this.cam : this.parts.base }
  /** What the panel says. Only while the picture holds still. */
  get shown(): ActionCue | null { return null }
  /** A shot for this, now or after the one that runs. Missed ones are forgotten. */
  offer(_cue: ActionCue, _now: number): void {}
  /** Ends it at once, with whatever waits. Whether there was one. */
  dismiss(): boolean { return false }
  /** Call it once for each picture, after the cards have moved. Returns whether it goes on. */
  update(_now: number): boolean { return false }
  /** Where the card is in the window, in pixels, or null without a shot. */
  box(_width: number, _height: number): Box | null { return null }
}
