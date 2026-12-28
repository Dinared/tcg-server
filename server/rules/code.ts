import type { GameCard, Print } from '../game.ts'
import { ownCode } from '../ownCode.ts'
import type { Choice, Gate, GateState } from './gate.ts'

/**
 * What the server asks the code of one game, which lies beside its plugin.json as rules.ts. The server itself knows no game: neither its words nor its cards.
 */
export interface GameCode {
  /** The Lackey plugin it is for. */
  plugin: string
  /** The questions that set up a game. */
  setup?: Gate<SetupSubject>
  /** Carries out what cards say. */
  cards?: {
    /** What a card does once it is played, or null if the players have to do it. */
    read(card: { name: string; fields: Record<string, string> }): unknown
    /** Begins with that, or says why it cannot. */
    begin(card: { seat: number; id: string; name: string; text: string }, play: unknown, first: number, t: PlayTable): Carried | string
    /** Goes on until somebody has to be asked, and says whether it is over. */
    run(e: Carried, t: PlayTable): boolean
    asks(e: Carried, t: PlayTable): PlayQuestion | null
    /** Null if the answer does not fit the question. */
    answer(e: Carried, seat: number, a: { port: string; value?: number; ids?: string[] }, t: PlayTable): true | null
    /** Whose deck has to be shuffled when it is stopped half way. */
    shuffles(e: Carried): number[]
    /** The label of the zone where a card goes afterwards, if that is not the discard pile. */
    away?(fields: Record<string, string>): string | null
  }
  /** How many prizes others take for a card that is beaten. */
  prizes?(text: string): number
  words: Words
}
export interface Words {
  setup: { poor: string; noPrizes: string; notBasic: string; many: string; none: string }
  /** For a card that has taken all it can. */
  beaten: { text(damage: number): string; out: string; stays: string; gone(name: string): string; stayed(name: string, damage: number): string; pending(name: string): string; waits(what: string, names: string[]): string }
  /** For whoever has to choose the next one. */
  next: { title: string; text: string; hint: string; came(name: string): string; pending: string; because: string }
  prize: { some(n: number): string; last: string; noneLeft: string }
}

// ---- Setting up.
export interface SeatSetup extends GateState { /** How often they showed a hand they could not begin with. */ redrawn: number }
/** Saved with the table. It is gone once the game has begun. */
export interface Setup { /** Who won the coin flip, and says who begins. */ winner: number; first: number | null; seats: Record<number, SeatSetup> }
/** What the gate asks and does at the table, for one player. */
export interface SetupSubject {
  seat: number; setup: Setup; /** The number that was chosen last. */ value: number
  /** The hand holds a card one can begin with. */
  basic(): boolean
  /** What is wrong with the cards they put down, or null. */
  fault(): string | null
  /** For the text of questions. */
  name(seat: number): string
  deal(): void; redraw(): void; prizes(): void; draw(n: number): void
}

// ---- Carrying out cards.
/** Saved with the table while a card is being carried out, with whatever else the game keeps there. */
export interface Carried { /** Who played it. */ seat: number; card: string; name: string; text: string; /** Goes up with every answer. */ step: number }
export interface PlayQuestion { seat: number; text: string; choices: Choice[]; /** What to choose from: only those that are `ok`, from `least` to `most`. */ cards?: { card: GameCard; ok: boolean }[]; least?: number; most?: number }
/** What the table does for a card. All of it goes through what players could do as well. */
export interface PlayTable {
  /** Everybody still in the game, clockwise. */
  seats(): number[]
  pile(seat: number, zone: 'deck' | 'hand' | 'discard'): GameCard[]; print(c: GameCard): Print
  /** Cards with `vitals` in play that everybody sees, and where they are. */
  mons(seat: number): { card: GameCard; slot: string | null; damage: number }[]; /** Free places on the bench. */ room(seat: number): number; stadium(): boolean
  /** It is somebody's first turn. */ early(): boolean; /** It came into play or evolved this turn. */ fresh(c: GameCard): boolean; /** The names it evolves from, in small letters. */ from(c: GameCard): string[]; /** The same for any card with this name. */ before(name: string): string[]
  move(seat: number, ids: string[], to: 'deck' | 'bottom' | 'hand' | 'discard', reveal?: boolean): void
  hand(seat: number, to: 'deck' | 'discard'): void; draw(seat: number, n: number): void; shuffle(seat: number): void; mill(seat: number, n: number): void; show(seat: number): void
  bench(seat: number, ids: string[]): void; attach(seat: number, ids: string[], to: string): void; evolve(seat: number, id: string, on: string): void; swap(seat: number, a: GameCard, b: GameCard): void; discardStadium(): void
  heal(c: GameCard, n: number | 'all'): void; cure(c: GameCard): void; /** One of the conditions named in `texts`. */ afflict(c: GameCard, which: string): void
  /** Flips coins that everybody sees: so many, or until tails. How many were heads. */
  flip(seat: number, n: number | 'until tails', why: string): { coins: number; heads: number }
  say(seat: number, text: string): void
}

const all = await ownCode<GameCode>('rules', 'code')
/** The code for a game, by the Lackey plugin that ours extends. */
export const codeOf = (extended: string | undefined): GameCode | undefined => (extended ? all.get(extended) : undefined)
