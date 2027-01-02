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
}

export interface OpeningTable {
  trace: Trace
  name(seat: number): string
  say(seat: number, text: string): void
  hand(seat: number): readonly GameCard[]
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

export interface FormatLegality {
  db: Pick<CardDb, 'illegal' | 'marked'>
  plugin: string
  sets?: string[]
}

export interface FormatRules {
  plugin: string
  formats: readonly string[]
  hints: Record<string, string>
  opening?: OpeningRules
  configuration(format: string, seats: number[], edition?: string): FormatConfiguration
  deckWarnings(format: string, cards: { zone: string; print: Print }[], library: string,
    legality?: FormatLegality): string[]
}

const all = await ownCode<FormatRules>('formats', 'formatRules')
export const formatsOf = (extended?: string) => extended ? all.get(extended) : undefined
