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
  /** A target got `healed` HP back and/or recovered from `cured` conditions. A cure without healing has `healed: 0`. */
  | { what: 'recovery'; target: CardSnap; healed: number; cured: Condition[] }
  | { what: 'switch'; from: CardSnap; to: CardSnap }
  /** `prints` is there only when everybody may see them. `n` is how many moved. */
  | { what: 'cards'; from: PileSnap; to: PileSnap; n: number; prints?: number[] }
  /** Cards were attached to a host. `from` is the pile or card they came from, if one. Consecutive attachments to one host are grouped in `cards`, in order. */
  | { what: 'attach'; host: CardSnap; cards: CardSnap[]; n: number; from?: PileSnap | CardSnap }
  /** Cards were taken off a host. `to` is the pile they went to, if one. */
  | { what: 'detach'; host: CardSnap; cards: CardSnap[]; n: number; to?: PileSnap }
  /** A card was put onto the Bench. `from` is the pile or card it came from, if one. */
  | { what: 'bench'; card: CardSnap; from?: PileSnap | CardSnap }
  /** A card evolved the one beneath it. `from` is the earlier stage, `to` the card on top now, and `pile` where the new card came from, if one. */
  | { what: 'evolve'; from: CardSnap; to: CardSnap; pile?: PileSnap }
/** The cue of an action: what the Action Cam panel says. */
export interface DraftCue { id: string; kind: ActionKind; name: string; title?: string; text: string; cost?: string; damage?: string }
/** An attack, ability or card that is carried out, kept until it is over. Saved with the effect that carries it out. */
export interface ActionDraft { id: string; key: BattleKey; seat: number; cue: DraftCue; source: CardSnap; /** Nothing was reached. */ missed?: true; outcomes: DraftOutcome[] }
