import type { BattleKey, Condition } from '../shared/battle.ts'
import type { ActionKind } from '../shared/messages.ts'

/** A card as it was when an action did something to it. Plain data, so that it is saved with the table. */
export interface CardSnap { id: string; print: number; holder: number; zone: string; x: number; z: number; turn: number; up: boolean }
/** A pile of a player, or of everybody. It says nothing about what lies there. */
export interface PileSnap { seat: number; zone: string }
/** What an action did, as the rules committed it. Cards are seen only by whoever may see them, when they are told. */
export type DraftOutcome =
  | { what: 'hit'; target: CardSnap; damage: number; prevented?: true }
  | { what: 'condition'; target: CardSnap; which: Condition }
  | { what: 'switch'; from: CardSnap; to: CardSnap }
  /** `prints` is there only when everybody may see them. `n` is how many moved. */
  | { what: 'cards'; from: PileSnap; to: PileSnap; n: number; prints?: number[] }
/** The cue of an action: what the Action Cam panel says. */
export interface DraftCue { id: string; kind: ActionKind; name: string; title?: string; text: string; cost?: string; damage?: string }
/** An attack, ability or card that is carried out, kept until it is over. Saved with the effect that carries it out. */
export interface ActionDraft { id: string; key: BattleKey; seat: number; cue: DraftCue; source: CardSnap; /** Nothing was reached. */ missed?: true; outcomes: DraftOutcome[] }
