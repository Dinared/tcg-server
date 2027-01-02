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

export interface OpeningTable extends DecisionTable {
  size(seat: number): number
  deal(seat: number, count: number): void
  bottom(seat: number, ids: string[]): void
  start(seat: number): void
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
}

export interface TurnState extends GateState {
  label: string
  priority?: number
  passes: number
  winner?: number | null
  details?: string[]
  mana?: Record<number, string[]>
  stack?: StackItem[]
}

export interface TurnTable extends DecisionTable {
  field(seat: number): readonly GameCard[]
  tableCards(): readonly GameCard[]
  print(card: GameCard): Print
  playPermanent(card: GameCard): void
  stat(seat: number, label: string): number
  adjustStat(seat: number, label: string, delta: number): number
  bury(cards: GameCard[]): void
  exile(cards: GameCard[]): void
  removeOwned(seat: number): void
  setController(card: GameCard, seat: number): void
  out(seat: number): void
  tap(card: GameCard): void
  cast(card: GameCard): void
  resolve(permanent: boolean): void
  phase(seat: number | null, turn: number, phase: number, label: string): void
  untap(seat: number): void
  draw(seat: number): boolean
  discard(seat: number, ids: string[]): void
  finish(losers: number[], winner: number | null): void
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
  opening?: OpeningRules
  turns?: TurnRules
  configuration(format: string, seats: number[], edition?: string): FormatConfiguration
  poolRemainder?(cards: Print[], pool: Print[]): Print[]
  deckWarnings(format: string, cards: { zone: string; print: Print }[], library: string,
    legality?: FormatLegality, pool?: string[]): string[]
}

const all = await ownCode<FormatRules>('formats', 'formatRules')
export const formatsOf = (extended?: string) => extended ? all.get(extended) : undefined
