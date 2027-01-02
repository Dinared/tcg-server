import type { CardDb } from '../cardDb.ts'
import type { Command } from '../../shared/cardMessages.ts'
import type { Gate, GateState } from './gate.ts'
import type { Trace } from './rulebook.ts'
import type { AskedCards, GameCard, Print } from '../game.ts'
import { ownCode } from '../ownCode.ts'

/** Public defaults and the original participants. Plugins may store additional rules here. */
export interface FormatConfiguration {
  format: string
  seats: number[]
  initialStats: Record<string, number>
  seatStats?: Record<number, Record<string, number>>
  opening?: GateState
  guideTurns?: boolean
  turns?: TurnState
}

interface DecisionTable {
  trace: Trace
  name(seat: number): string
  say(seat: number, text: string): void
  hand(seat: number): readonly GameCard[]
}

/** A card designated in the command zone when a guided game begins. */
export interface DesignatedCard { id: string; owner: number; name: string }

export interface OpeningTable extends DecisionTable {
  size(seat: number): number
  deal(seat: number, count: number): void
  bottom(seat: number, ids: string[]): void
  start(seat: number): void
  /** Turns the cards of the seat's command zone face up and stamps stable designation IDs. */
  designate(seat: number): DesignatedCard[]
  /** Marks all cards in the seat's command zone face down and hidden from views. */
  hideCommand(seat: number): void
}

export interface OpeningRules {
  readonly gate: Gate<never>
  begin(c: FormatConfiguration, table: OpeningTable, chooser: number, step: number): boolean
  ask(c: FormatConfiguration, table: OpeningTable, viewer: number | null): AskedCards
  answer(c: FormatConfiguration, table: OpeningTable, seat: number, answer: Extract<Command, { do: 'answer' }>): boolean
}

export interface StackItem {
  id: string
  controller: number
  owner: number
  /** Physical spell card; absent for abilities/copies not represented by a card (CR 800.4a). */
  card?: GameCard
  /** Display name for noncard stack objects. */
  name?: string
  /** Source card ID for abilities. */
  source?: string
  /** Plugin-owned metadata for targets, instructions, or resolution state. */
  meta?: Record<string, unknown>
}

export interface TurnState extends GateState {
  label: string
  priority?: number
  passes: number
  winner?: number | null
  winners?: number[]
  details?: string[]
  mana?: Record<number, string[]>
  stack?: StackItem[]
  /** Public lines that stay on show, such as format-specific tax and damage. */
  board?: string[]
}

/** Where a card is, in rules terms. Exile includes cards set aside when the plugin has no exile zone. */
export type Whereabouts = 'battlefield' | 'stack' | 'hand' | 'library' | 'graveyard' | 'exile' | 'command' | 'other'

export interface TurnTable extends DecisionTable {
  field(seat: number): readonly GameCard[]
  tableCards(): readonly GameCard[]
  print(card: GameCard): Print
  playPermanent(card: GameCard): void
  hasStat(label: string): boolean
  stat(seat: number, label: string): number
  adjustStat(seat: number, label: string, delta: number): number
  bury(cards: GameCard[]): void
  exile(cards: GameCard[]): void
  removeOwned(seat: number): void
  setController(card: GameCard, seat: number): void
  out(seat: number): void
  tap(card: GameCard): void
  /** Puts a card from its owner's hand or command zone onto the stack. */
  cast(card: GameCard): void
  /** The card with this designated ID, wherever it is. */
  locate(designatedId: string): { card: GameCard; where: Whereabouts } | undefined
  /** Moves a card face up to its owner's command zone (CR 903.9). */
  toCommand(card: GameCard): void
  /** Moves a card to its owner's hand (CR 903.9b). */
  toHand(card: GameCard): void
  /** Moves a card to its owner's library (CR 903.9b). */
  toLibrary(card: GameCard, at: 'top' | 'bottom' | 'shuffle'): void
  /** Moves a card face up onto the table under the given controller (defaulting to its owner). */
  toBattlefield(card: GameCard, controller?: number): void
  /** Cards in the seat's command zone (index 0 = bottom, last = top). */
  commandCards(seat: number): readonly GameCard[]
  /** Flips a card within its owner's command zone without leaving the zone; turning face down hides it as a new object. */
  setCommandFaceUp(card: GameCard, up: boolean, position?: 'top' | 'bottom'): void
  /** Rolls a die with the given number of sides, returning 1..sides. */
  rollDie(sides: number): number
  resolve(permanent: boolean): void
  phase(seat: number | null, turn: number, phase: number, label: string): void
  untap(seat: number): void
  draw(seat: number): boolean
  discard(seat: number, ids: string[]): void
  finish(losers: number[], winner: number | null, winners?: number[]): void
}

export interface TurnRules {
  readonly manualStackSlot?: string
  readonly exileZone?: string
  readonly gate: Gate<never>
  begin(c: FormatConfiguration, table: TurnTable, starter: number, step: number): void
  ask(c: FormatConfiguration, table: TurnTable, viewer: number | null): AskedCards | null
  answer(c: FormatConfiguration, table: TurnTable, seat: number, answer: Extract<Command, { do: 'answer' }>): boolean
  concede(c: FormatConfiguration, table: TurnTable, seat: number): void
}

export interface FormatLegality {
  db: Pick<CardDb, 'illegal' | 'marked' | 'unrated'>
  plugin: string
  sets?: string[]
}

export interface FormatRules {
  plugin: string
  formats: readonly string[]
  hints: Record<string, string>
  zoneAliases?: Record<string, string>
  opening?: OpeningRules
  turns?: TurnRules
  configuration(format: string, seats: number[], edition?: string): FormatConfiguration
  tableWarnings?(format: string, seats: number[]): string[]
  poolRemainder?(cards: Print[], pool: Print[]): Print[]
  deckWarnings(format: string, cards: { zone: string; print: Print }[], library: string,
    legality?: FormatLegality, pool?: string[], seatContext?: { seat: number; seats: number[] }): string[]
}

const all = await ownCode<FormatRules>('formats', 'formatRules')
export const formatsOf = (extended?: string) => extended ? all.get(extended) : undefined
