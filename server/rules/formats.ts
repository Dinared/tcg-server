import type { CardDb } from '../cardDb.ts'
import type { Print } from '../game.ts'
import { ownCode } from '../ownCode.ts'

/** Public defaults and the original participants. Plugins may store additional rules here. */
export interface FormatConfiguration {
  format: string
  seats: number[]
  initialStats: Record<string, number>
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
  configuration(format: string, seats: number[], edition?: string): FormatConfiguration
  deckWarnings(format: string, cards: { zone: string; print: Print }[], library: string,
    legality?: FormatLegality): string[]
}

const all = await ownCode<FormatRules>('formats', 'formatRules')
export const formatsOf = (extended?: string) => extended ? all.get(extended) : undefined
