import type { Vector3 } from 'three'
import type { BattleAction, BattlePlace, Condition, MoveName } from '../../../shared/battle.ts'
import type { CardPose } from '../actionCam.ts'
import type { Emitter } from '../effects.ts'

/** All times are in milliseconds from when the animation begins. */

/** The sound of a shared attack, one for each move name. */
export type MoveSound = `move:${MoveName}`
/** All the sounds of `sounds.ts`. Each is made there, not loaded. */
export type SoundName =
  | 'dart' | 'tick' | 'whoosh' | 'thump' | 'swish' | 'shield' | 'bubble' | 'crunch' | 'knock' | 'flutter' | 'pop' | 'whistle' | 'coil' | 'gale' | 'ping' | 'slap' | 'zip'
  | 'hiss' | 'chime' | 'airbeat' | 'shimmer' | 'rattle' | 'paper' | 'tap' | 'whisper' | 'click' | 'plume' | 'rustle' | 'slide' | 'ratchet' | 'breeze'
  | 'trill' | 'rubber' | 'flick' | 'snap' | 'clink' | 'clang' | 'bump' | 'smack' | 'bell' | 'clank' | 'anvil' | 'slam' | 'crash' | 'twinkle' | 'plink' | 'pulse' | 'chirp' | 'grind' | 'patter' | 'whirl'
  | 'squeeze' | 'splash' | 'spurt' | 'rush' | 'wetthud' | 'roar' | 'bloop' | 'buzz' | 'swash' | 'crack' | 'breaker'
  | 'sweep' | 'glassy' | 'squall' | 'spring' | 'rise' | 'cleanse' | 'riffle' | 'sizzle' | 'plop' | 'glass' | 'brush' | 'release' | 'tinkle' | 'recede' | 'latch' | 'slosh' | 'trickle'
  | MoveSound

/** An action with every place in the world, ready to be animated. */
export interface Cast {
  action: BattleAction
  /** The card that did it, face up, or the pile of a Stadium. */
  source: CardPose
  /** Where a place of the action is. A pile or a hand gives a flat card on it. Always the same for the same place: how it was when the rules decided. */
  at(place: BattlePlace): CardPose
  /** Without motion: only still highlights that fade. */
  calm: boolean
}
/** Something drawn for a while that is not a card of the game. */
export interface Prop {
  look: 'dart' | 'trail' | 'ring' | 'starburst' | 'arc' | 'blade' | 'spiral' | 'cloud' | 'bubble' | 'leaf' | 'net' | 'shield' | 'glow' | 'cardback' | 'sweep' | 'hammer' | 'star' | 'wave' | 'crescent' | 'prism'
  color: string
  /** A secondary colour, such as the lighter edge of a card back. */
  rim?: string
  from: number; to: number
  /** Where it is at `k`, from 0 at `from` to 1 at `to`. `opacity` is 1 when left out. */
  sample(k: number, out: CardPose): { opacity?: number } | void
}
/** Moves a card of the game. */
export interface Motion {
  id: string
  /** Where the card is at this time, in the world. Before the end it must be back at the place it began: the player blends into where the card really is by then. */
  sample(ms: number, out: CardPose): void
  from: number; to: number
}
/** Something that begins once, when its time is passed. */
export interface Marker { at: number; sound?: SoundName; burst?: { look: Emitter[]; pose: CardPose; tune?: { amount?: number; size?: number; spread?: number; rate?: number }; rate?: number } }
export interface Timeline {
  /** When all of it is over: motion, props, and particles that fade. Never waits for sound. */
  length: number
  /** Points that must stay in the picture: corners of cards, the way between them, and room for effects. */
  bounds: Vector3[]
  motions: Motion[]; props: Prop[]; markers: Marker[]
}
/** Makes the animation of one action. It must not keep or change what is in `cast`. */
export type Definition = (cast: Cast) => Timeline

/** Visuals that are shared by every action, and can be overridden as a group. */
export interface SharedDefaults {
  /** Colours of the conditions, the same wherever they are shown. */
  conditions: Record<Condition, string>
  /** What a hit shows around contact. */
  contact: {
    starburst: { color: string; durationMs: number; size0: number; size1: number }
    ring: { color: string; durationMs: number; r0: number; r1: number }
    shield: { color: string; sound: SoundName; durationMs: number; r0: number; r1: number }
    conditionsDelayMs: number
    conditionsSpanMs: number
    recoil: { amount: number; durationMs: number }
  }
  /** A prevented hit that the action itself did not draw. */
  fallbackShield: { at: number; durationMs: number; color: string; sound: SoundName; r0: number; r1: number }
  /** The sound and time of a miss when the action did not draw one. */
  miss: { sound: SoundName; fallbackAt: number }
  /** Reduced motion: still glows on the source and targets, and the main sound. */
  calm: { ms: number; color: string; size: number; opacity: number }
  /** The lighter edge of a card back. */
  cardbackRim: string
}

/** A definition made by a builder: it may carry the shared visual defaults its preset resolved, and the sound that stands for it. */
export type BuiltDefinition = Definition & { readonly shared?: SharedDefaults; readonly main?: SoundName }

/** Draws timelines. It knows nothing of cameras or of queues. */
export interface BattleStage {
  /** Shows `line` at `ms`, and begins every marker in (`before`, `ms`]. Use -1 for `before` in the first call. `mute` is for scrubbing. */
  show(line: Timeline, before: number, ms: number, mute?: boolean): void
  /** Takes all props of all timelines away and ends their sounds. */
  clear(): void
}
