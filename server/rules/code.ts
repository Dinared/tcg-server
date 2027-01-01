import type { Command } from '../../shared/cardMessages.ts'
import type { ActionDraft } from '../battle.ts'
import type { GameCard, Print } from '../game.ts'
import { ownCode } from '../ownCode.ts'
import type { Choice, Gate, GateState } from './gate.ts'

/** One thing a card can do now by the rules of its plugin. `id` is the card, `key` tells the options of one card apart. */
export interface CardOption { id: string; key: string; label: string; cost?: string; damage?: string; text?: string; /** Used instead of an attack. */ instead?: true }

/** One printing of a card as a catalogue knows it. `order` or `releaseDate` says which printing is newer. */
export interface CardPrinting {
  name: string
  set: string
  order?: number
  releaseDate?: string
  fields: Record<string, string>
}
/** Every printing of a card name that a catalogue knows. */
export interface PrintingCatalog { printings(name: string): readonly CardPrinting[] }

/**
 * What the server asks the code of one game, which lies beside its plugin.json as rules.ts. The server itself knows no game: neither its words nor its cards.
 */
export interface GameCode {
  /** The Lackey plugin it is for. */
  plugin: string
  /** The questions that set up a game. */
  setup?: Gate<SetupSubject>
  /** What a card of the opening hand may do before the coin for who begins, and how many of it; null if its text does not say so. */
  beforeCoin?(card: { name: string; fields: Record<string, string> }): { only: number } | null
  /** Why a deck's cards do not follow this game's building rules, as messages for players; none when there are none. */
  deckProblems?(cards: readonly { name: string; fields: Record<string, string> }[]): readonly string[]
  /** The wording a printing is played with, when newer printings of the same card say something else. */
  canonicalText?(card: { name: string; set: string; fields: Record<string, string> }, catalog: PrintingCatalog): string
  /** Carries out what cards say. */
  cards?: {
    /** What a card does once it is played, or null if the players have to do it. */
    read(card: { name: string; fields: Record<string, string> }): unknown
    /** Begins with that, or says why it cannot. `count` is how many cards were played together as one. */
    begin(card: { seat: number; id: string; name: string; text: string; /** It came from the hand of its player, not from an effect. */ fromHand?: boolean; count?: number }, play: unknown, first: number, t: CardTable): Carried | string
    /** What a card from the hand does instead of what its text says, when that text cannot be read: null if nothing replaces it. */
    instead?(seat: number, id: string, t: CardTable): unknown
    /** Goes on until somebody has to be asked, and says whether it is over. */
    run(e: Carried, t: CardTable): boolean
    asks(e: Carried, t: CardTable): PlayQuestion | null
    /** Null if the answer does not fit the question. */
    answer(e: Carried, seat: number, a: { port: string; value?: number; ids?: string[] }, t: CardTable): true | /** Why it does not do. */ string | null
    /** Whose deck has to be shuffled when it is stopped half way. */
    shuffles(e: Carried): number[]
    /** Begins an attack with whatever card can do that, or says why there is none. `free` goes against the limits. With `id` only the attacks of that card count. */
    attack?(seat: number, first: number, free: boolean, t: CardTable, id?: string): Carried | string
    /** The cards in play that have an attack they can use now, or something that is used instead of one, by their ids. */
    attackers?(seat: number, t: CardTable): string[]
    /** What attacks the cards of a player can use now, in the order `attack` asks them. */
    attackOptions?(seat: number, t: CardTable): CardOption[]
    /** What abilities the cards of a player can use now, and which of them are used instead of an attack. */
    abilityOptions?(seat: number, t: CardTable): CardOption[]
    /** The place in the question of an attack begun by `attack` that has this key, or null if there is none. */
    attackAt?(e: Carried, key: string, t: CardTable): number | null
    /** The same for an ability begun by `ability`. */
    abilityAt?(e: Carried, key: string, t: CardTable): number | null
    /** Begins with what a card in play lets its player do, or with a question if there is more than one or no `id`. */
    ability?(seat: number, id: string | null, first: number, free: boolean, t: CardTable): Carried | string
    /** Takes the card in the place in front back, for what that costs, or says why it cannot. */
    retreat?(seat: number, first: number, free: boolean, t: CardTable): Carried | string
    /** How much a card in play can take, with all that changes it, or 0 if nothing is known about that. */
    limit?(c: GameCard, t: CardTable): number
    /** How many cards may be in the reserve slot of a player now, if it is not the number of places their plugin has. */
    bench?(seat: number, t: CardTable): number
    /** How many prizes are taken for a card, if `n` go by its own text. `by` is the one whose attack beat it, if one did. */
    spoils?(c: GameCard, by: GameCard | null, n: number, t: CardTable): number
    /** Where the reward cards for a card go, if not into the hand of the player who takes them. Unset means the hand. */
    prizeTo?(c: GameCard, by: GameCard | null, t: CardTable): 'discard' | 'lost' | null
    /** What becomes of a condition when a phase recovers from it. Unset does what the rules say by themselves. */
    recover?(c: GameCard, why: string, coin: boolean, counter: string | undefined, t: CardTable): Recovering | undefined
    /** Which of its conditions stay when it changes stage, by their names in `texts`. None stay when unset. */
    keeps?(c: GameCard, change: 'evolve' | 'devolve', t: CardTable): string[]
    /** Where a beaten card in play and what is attached to it go, if not to the discard pile. Unset means the discard pile. */
    departs?(c: GameCard, by: GameCard | null, t: CardTable): { card?: 'discard' | 'lost' | 'deck'; attached?: 'discard' | 'lost' | 'deck'; /** Nobody takes a reward for it. */ free?: true } | null
    /** Who chooses what comes to the front for a player whose card there was beaten, if not that player. Asked only while there is a choice. */
    heirsBy?(seat: number, t: CardTable): number | null
    /** What was said to happen at the end of a turn, before anything between turns. Returns what waits for the players, if anything. */
    ending?(t: CardTable): Carried | void
    /** What cards in play do between turns by themselves. */
    between?(t: CardTable): void
    /** The same, for what is only about those that did not recover: after the coins for that. */
    remained?(t: CardTable): void
    /** Somebody may be beaten, whatever did it: what a card still does then waits with `later`. */
    falls?(t: CardTable): void
    /** What a card does because it was just played or affected: begins with that, or says that the player has to do it. */
    arrives?(card: GameCard, how: 'bench' | 'landed' | 'evolve' | 'front' | 'back' | 'fed' | 'beaten' | 'heeded', first: number, t: CardTable, by?: GameCard, victim?: GameCard): Carried | { byHand: string } | null
    /** How many cards of a kind can be attached to a card, if a text says something else than the limits. */
    holds?(c: GameCard, kind: string, t: CardTable): number | null
    /** Whether a limit lets one more card be attached to a card that got one of that sort this turn. */
    twice?(c: GameCard, t: CardTable): boolean
    /** The limits that let cards of one command be attached together beyond the count, or null. */
    together?(cards: GameCard[], to: GameCard, t: CardTable): string[] | null
    /** How many cards of a limited kind a player may play in a turn, if cards say more than the usual rule does. */
    allowance?(seat: number, t: CardTable): Record<string, number> | undefined
    /** An additional match for a staged card played from hand. Timing limits still apply. */
    extraHost?(host: GameCard, next: GameCard, t: CardTable): boolean
    /** Whether a text lets this card advance stage now, in its first turn or in the turn it came into play, and if `next` is given, into that card. */
    evolves?(c: GameCard, t: CardTable, next?: GameCard): boolean
    /** Whether a card goes to the hand of its player when it is discarded from play. */
    returns?(p: Print): boolean
    /** Why somebody cannot play a card from the hand now because of what other cards say, or null. */
    bars?(seat: number, card: { name: string; fields: Record<string, string> }, t: CardTable, /** What it would be attached to, or placed onto. */ to?: GameCard): string | null
    /** What other cards do before a card from the hand is played. Begins with that; if the card is no longer in the hand when it ends, the play does not happen. */
    before?(seat: number, card: { id: string; name: string; fields: Record<string, string> }, t: CardTable): Carried | null
    /** The kind that an attached card counts as for the limits, if that is not the printed one. */
    countsAs?(card: GameCard, t: CardTable): string | null
    /** Whether a card lying face down in play still counts as one of the game's live cards, though its front stays hidden. */
    mon?(card: GameCard, t: CardTable): boolean
    /** Before a card in play changes: what its text says happens first. False if the change does not happen. */
    beforeChange?(card: GameCard, what: 'evolve', t: CardTable): boolean
    /** Whether cards of the other players may answer when this one was played from a hand. */
    heeds?(card: { fields: Record<string, string> }): boolean
    /** Whether a card that was just played from the hand comes to nothing and is discarded, by what other cards say. */
    foiled?(seat: number, card: { name: string; fields: Record<string, string> }, t: CardTable): 'counts' | 'free' | null
    /** How many cards of the hand are played as one with this card, if its text says so: how many in all, whether that is required, and where in `hand` the same ones are. */
    playGroup?(card: Print, hand: Print[]): { n: number; must?: true; same: number[] } | null
    /** Where a card of the hand may be put down while setting up, if not as a basic card by its fields: active, bench or both; null if not by a text. */
    starts?(card: Print, second: boolean): ('active' | 'bench')[] | null
    /** Which of these cards comes into play together with this one, as they are only one card there, or -1. */
    mate?(card: Print, among: Print[]): number
    /** Puts right what cannot stay as it is by what cards say. Asked after everything that is done, unless a card is still being carried out. */
    tidy?(t: CardTable): Carried | void
    /** The label of the zone for cards that do not come back into the game. */
    lost?: string
    /** An opaque token for a card's printed type accent, for the client's shared battle animations. */
    accent?(card: { name: string; fields: Record<string, string> }): string | undefined
    /** The label of the zone where a card goes afterwards, if that is not the discard pile. */
    away?(fields: Record<string, string>): string | null
  }
  /** How many rewards others take for a card that is beaten. */
  prizes?(text: string): number
  /** Extra win conditions this plugin considers met for a seat, such as a tournament penalty win. */
  winConditions?(seat: number, t: CardTable): number
  /** Remaining reward cards a seat still needs to take to win (for Tiebreaker Prize advantage), accounting for penalties. */
  prizesNeeded?(seat: number, t: CardTable): number
  words: Words
}

export interface Words {
  setup: { poor: string; noPrizes: string; notBasic: string; wrong: string; many: string; none: string }
  /** For a card that has taken all it can. */
  beaten: { text(damage: number): string; out: string; stays: string; gone(name: string): string; stayed(name: string, damage: number): string; pending(name: string): string; waits(what: string, names: string[]): string }
  /** For whoever has to choose the next one. */
  next: { title: string; text: string; hint: string; came(name: string): string; pending: string; because: string }
  /** What waits while a card that was beaten by an attack is asked about. */ turn: string
  prize: { some(n: number): string; last: string; noneLeft: string; which: string; pending: string; /** Said when a plugin's own win condition, such as a Prize Loss penalty, wins the game. */ penalty?: string }
}

// ---- Setting up.
export interface SeatSetup extends GateState { /** How often they showed a hand they could not begin with. */ redrawn: number }
/** Saved with the table. It is gone once the game has begun. */
export interface Setup { /** Who won the coin flip, and says who begins. */ winner: number; first: number | null; seats: Record<number, SeatSetup>; /** Somebody's opening hand may hold a card that is played before the coin for who begins. */ precoin?: true; /** What the plugin noted while its gate ran, as plain JSON. */ notes?: Record<string, unknown> }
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
  /** The card in the place in front of a player, if there is one. */
  front(seat: number): Print | null
  /** The cards of a player's hand that may be played before the coin for who begins, one for each name. */
  precoin(seat?: number): { id: string; name: string; only: number }[]
  /** Discards one of them from the hand of its player as played, and says which card it was. */
  playPrecoin(id: string): void
  /** Picks one of these players by a coin flip and says in the log that they won it. */
  flipCoin(among: number[]): number
  /** Says something in the log. */
  say(text: string): void
}

// ---- Carrying out cards.
/** Saved with the table while a card is being carried out, with whatever else the game keeps there. */
export interface Carried {
  /** Who played it. */ seat: number; card: string; name: string; text: string; /** Goes up with every answer. */ step: number
  /** So many cards were played together as one, and the others that came with it. */ count?: number; also?: string[]
  /** The card stays where it is afterwards. */ stays?: true; /** It did not count as played for the limits of the turn. */ spared?: true; /** It was an attack, so there is no other this turn. */ attacked?: true; /** The turn goes on once it is over. */ ends?: true; /** There may be a second attack, so it does not go on yet. */ again?: true; /** Its attack or ability was announced, so everybody was shown what it is. */ told?: true
  /** The action it is carried out as, once one is begun. Told to everybody when it is over. */ action?: ActionDraft
}
export interface PlayQuestion { seat: number; text: string; choices: Choice[]; /** What to choose from: only those that are `ok`, from `least` to `most`. */ cards?: { card: GameCard; ok: boolean; /** The name of the card it is on, where that makes a difference. */ on?: string }[]; least?: number; most?: number }
/** What happens to a condition when its phase recovers from it. */
export interface Recovering { /** Whether the condition goes away. */ recovers: boolean; /** Nothing more is said about the condition, as the card has left play. */ gone?: true }

/**
 * Narrow, game-agnostic card-table primitive adapter exposed to game plugins (`plugins/<game>/rules.ts`).
 * Game-specific convenience methods live inside each plugin's own adapter built on these primitives.
 */
export interface CardTable {
  // ---- Queries: seats, turns, zones, slots and cards.
  /** Everybody still in the game, clockwise. */
  seats(): number[]
  /** Whether a seat index is currently seated at the table. */
  hasSeat(seat: number): boolean
  /** First seated seat index (used as fallback actor for shared zones). */
  anySeat(): number
  /** Whose turn it is. */
  whose(): number | null
  /** Current turn number. */
  turn(): number
  /** Resolves a standard zone role (`deck`, `hand`, `discard`, `lost`) to its plugin zone key. */
  zoneKey(kind: 'deck' | 'hand' | 'discard' | 'lost'): string
  /** Finds a non-shared zone by its human label. */
  zoneOf(label: string): { key: string; label: string } | undefined
  /** Cards in a player's zone by its zone key. */
  zoneCards(seat: number, zoneKey: string): GameCard[]
  /** Cards in a standard zone (`deck`, `hand`, `discard`). */
  pile(seat: number, zone: 'deck' | 'hand' | 'discard'): GameCard[]
  /** Shared zones that represent cards in play (such as a shared field slot). */
  sharedInPlay(): { key: string; cards: GameCard[] }[]
  /** Cards currently on the table surface (optionally filtered by holder seat). */
  tableCards(seat?: number): GameCard[]
  /** Cards owned/held by `seat` matching `ids`. */
  owned(seat: number, ids: string[]): GameCard[]
  print(c: GameCard): Print
  /** What is printed on every card that belongs to this game, wherever it is. */
  prints(): readonly { name: string; fields: Record<string, string> }[]
  /** Every card in play that everybody can read, attached ones and shared in-play zones too. */
  all(): GameCard[]
  /** Cards on the table that lie face down, without what is attached to them. */
  faceDown(): GameCard[]
  /** What is attached to `c`; earlier stages lie under it. */
  attached(c: GameCard): GameCard[]
  host(c: GameCard): GameCard
  /** Slot key a table card currently occupies, or null. */
  slotOf(c: GameCard): string | null
  /** Printed capacity of a slot key from the plugin layout. */
  slotMax(slotKey: string): number
  /** Whether a card has printed vitals and is publicly readable in play. */
  hasVitals(c: GameCard): boolean
  isOpen(c: GameCard): boolean
  damageOn(c: GameCard): number

  // ---- Generic command & zone mutations.
  /** Runs any player command on behalf of `seat` during card execution. */
  run(seat: number, cmd: Command): void
  /** Places cards into a named plugin slot for `seat`. */
  placeInSlot(seat: number, slotKey: string, ids: string[], up?: boolean, home?: boolean): void
  /** Moves cards directly into a zone key (`top`, `bottom`, or numeric splice index). */
  moveToZone(cards: GameCard[], zoneKey: string, at: 'top' | 'bottom' | number): void
  /** Shuffles a zone in place, marks it shuffled for animation, and logs `text`. */
  shuffleZone(seat: number, zoneKey: string, text: string): void
  /** Logs a shuffle-sounded message without shuffling a zone. */
  logShuffle(seat: number, text: string): void
  /** Swaps two hidden cards' prints and rotates both IDs so neither can be tracked. */
  swapHiddenCards(a: GameCard, b: GameCard): void
  /** Clears recorded move animations (e.g. after shuffling a whole hand into a deck). */
  clearMoved(): void
  /** Transfers card marks when a card changes identity (e.g. stage change). */
  remark(fromId: string, toId: string): void
  /** Prompts for a replacement if a required front slot was emptied. */
  succeed(seat: number): void
  /** Count of reward cards discarded instead of taken for `seat`. */
  binned(seat: number): number

  // ---- Actions, damage, conditions, marks and turns.
  act(c: GameCard, what: { kind: 'attack' | 'ability'; name: string; text: string; cost?: string; damage?: string }, e?: Carried): void
  struck(e: Carried, c: GameCard, damage: number, prevented?: boolean): void
  missed(e: Carried): void
  anotherTurn(skipBetween?: boolean): void
  endAfterDraw(seat: number): void
  skipDraw(seat: number): void
  lastTurn(seat: number): unknown[]
  move(seat: number, ids: string[], to: 'deck' | 'bottom' | 'hand' | 'discard' | 'lost', reveal?: boolean): void
  cameFrom(c: GameCard): { zone: string; up: boolean; start?: true } | null
  sort(seat: number, ids: string[]): void
  stack(seat: number, ids: string[]): void
  aside(seat: number): GameCard[]
  stow(seat: number, ids: string[]): number
  unstow(seat: number, ids: string[]): number
  expose(seat: number, zone: 'deck' | 'hand', ids: string[]): void
  early(): boolean
  fresh(c: GameCard): boolean
  shrunk(c: GameCard): boolean
  from(c: GameCard): string[]
  before(name: string): string[]
  evolves(name: string): boolean
  swap(seat: number, a: GameCard, b: GameCard): void
  heal(c: GameCard, n: number | 'all'): void
  cure(c: GameCard, which?: string, by?: GameCard): void
  hurts(c: GameCard, which: string): number | undefined
  afflict(c: GameCard, which: string, n?: number, coins?: number, ko?: boolean): void
  has(c: GameCard, which: string): boolean
  hurt(c: GameCard, n: number, how?: string, by?: GameCard): void
  marks(c: GameCard): unknown[]
  unmark(c: GameCard, which: (effect: unknown) => boolean): void
  mark(c: GameCard, after: number | null, effect: unknown, follows?: boolean | 'evolves' | 'bench'): void
  standing(): { seat: number; by?: string; why: string; effect: unknown }[]
  stand(seat: number, after: number | null, effect: unknown, why: string, by?: string): void
  recast(change: (effect: unknown, at: { card?: string; seat?: number }) => unknown): void
  opening(): boolean
  done(seat: number, what: string): boolean
  mean(seat: number, what: string): void
  used(what: string): boolean
  use(what: string): void
  lost(seat: number, by?: number): { print: Print; attack: boolean }[]
  beat(c: GameCard, how?: { stays?: true; plain?: true }): void
  carry(from: GameCard, to: GameCard, n: number): void
  leave(c: GameCard, to: 'deck' | 'bottom' | 'hand' | 'discard' | 'lost', alone?: boolean, replacement?: string, hold?: boolean): void
  exchange(c: GameCard, id: string): void
  later(c: GameCard, how: 'beaten' | 'heeded', by: GameCard, victim?: GameCard): void
  rose(c: GameCard): boolean
  roseLast(c: GameCard): boolean
  healed(c: GameCard): boolean
  hitBefore(c: GameCard): number
  played(what: string): boolean
  sent(): Print[]
  grew(c: GameCard): boolean
  note(seat: number, what: unknown): void
  noted(seat: number, ago: number): unknown[]
  flip(seat: number, n: number | 'until tails' | 'until heads', why: string, as?: 'heads' | 'tails'): { coins: number; heads: number }
  secretCoin(): boolean
  lying(seat: number, label: string): GameCard[]
  turnUp(seat: number, label: string, ids?: string[]): GameCard[]
  laid(c: GameCard): boolean
  say(seat: number, text: string): void
  win(seat: number, text?: string, prize?: boolean): void
  kept(key: string): unknown
  keep(key: string, value: unknown): void
  /** The config of the game's plugin for this table, as plain data from its `ours` block. */
  config?(): Readonly<Record<string, unknown>> | undefined
}

/** Backward-compatible alias for `CardTable`. */
export type PlayTable = CardTable

const all = await ownCode<GameCode>('rules', 'code')
/** The code for a game, by the Lackey plugin that ours extends. */
export const codeOf = (extended: string | undefined): GameCode | undefined => (extended ? all.get(extended) : undefined)
