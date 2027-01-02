import { clockwise } from '../../shared/layout.ts'
import type { FormatLegality, FormatRules } from '../../server/rules/formats.ts'
import { field } from '../../server/cardDb.ts'
import { turns } from './turns.ts'
import { opening } from './opening.ts'
import type { Print } from '../../server/game.ts'

export const formats = ['Standard', 'Pioneer', 'Modern', 'Legacy', 'Vintage', 'Pauper', 'Commander', 'Brawl', 'Draft', 'Sealed', 'Casual / Freeform'] as const
export type MagicFormat = typeof formats[number]

export function configuration(format: MagicFormat, seats: number[], edition?: string) {
  const ordered = clockwise(seats)
  const multiplayer = ordered.length > 2, commander = format === 'Commander', brawl = format === 'Brawl'
  const life = commander ? 40 : brawl ? (multiplayer ? 30 : 25) : 20
  return {
    version: 1, format, seats: ordered, edition, startingHand: 7, initialStats: { Life: life },
    freeMulligans: multiplayer || brawl ? 1 : 0, skipFirstDraw: ordered.length === 2,
    commanderTax: commander || brawl ? 2 : 0, commanderDamage: commander ? 21 : null,
  }
}

type Entry = { zone: string; print: Print }
const baseName = (name: string) => name.replace(/ \([^()]*\)$/, '')

const key = (name: string) => baseName(name).toLowerCase()
const freeLand = /^(?:plains|island|swamp|mountain|forest)$/

// Subtract by English name, once per physical copy. The order of the remaining list is preserved.
function subtract<T>(items: T[], name: (item: T) => string, used: string[]) {
  const counts = new Map<string, number>()
  for (const n of used) counts.set(key(n), (counts.get(key(n)) ?? 0) + 1)
  return items.filter(item => {
    const k = key(name(item)), n = counts.get(k) ?? 0
    if (!n) return true
    counts.set(k, n - 1)
    return false
  })
}
export function poolRemainder(cards: Print[], pool: Print[]) {
  return subtract(pool, p => p.name, cards.map(p => p.name))
}

function checkLegality(format: MagicFormat, names: string[], copies: Map<string, number>, source?: FormatLegality) {
  if (!source) return ['Card legality could not be verified']
  const { db, plugin, sets } = source
  const issues: string[] = []
  const banned = new Set(db.marked(plugin, names, 'Banned', format))
  const restricted = db.marked(plugin, names, 'Restricted', format)
  const unknown = new Set(sets ? [] : db.unrated(plugin, names))
  const outside = db.illegal(plugin, names, sets ? { sets } : { legal: format })
  if (banned.size) issues.push('Includes banned cards')
  if (restricted.some(n => (copies.get(key(n)) ?? 0) > 1)) issues.push('Multiple copies of a restricted card')
  if (outside.some(n => !banned.has(n) && !unknown.has(n))) issues.push('Cards outside the format')
  if (unknown.size) issues.push('Some cards have no legality data')
  if (sets) issues.push('Only set eligibility is available. Bans and restrictions could not be fully verified')
  return issues
}

/** Only aggregate reasons leave the server. Inspect the loaded list, never the current piles. */
export function deckWarnings(format: MagicFormat, cards: Entry[], library: string, legality?: FormatLegality, pool?: string[]): string[] {
  if (!cards.length) return ['No deck loaded']
  if (format === 'Casual / Freeform') return []
  const main = cards.filter(c => c.zone === library).length
  if (format === 'Draft' || format === 'Sealed') {
    const issues = []
    if (main < 40) issues.push('Fewer than 40 cards in the main deck')
    if (cards.some(c => c.zone !== library && !/^side(board)?$/i.test(c.zone))) issues.push('Cards outside the main deck and sideboard')
    if (!pool) issues.push('No pool submitted. Card availability could not be verified')
    else if (subtract(cards, c => c.print.name, pool).some(c => !freeLand.test(key(c.print.name)))) {
      issues.push('Deck and sideboard exceed the submitted pool')
    }
    return issues
  }
  const command = cards.filter(c => c.zone === 'Command').length
  const side = cards.length - main - command, singleton = format === 'Commander' || format === 'Brawl'
  const issues: string[] = []
  if (singleton) {
    const size = format === 'Commander' ? 100 : 60
    if (main + command !== size) issues.push(`Expected ${size} cards including the commander`)
    if (!command || command > 2) issues.push('Check the number of cards in the command zone')
    if (side) issues.push('Sideboards are not allowed')
  } else {
    if (main < 60) issues.push('Fewer than 60 cards in the main deck')
    if (side > 15) issues.push('More than 15 sideboard cards')
    if (command) issues.push('Cards in the command zone')
  }
  const copies = new Map<string, number>(), names = new Set<string>()
  for (const { print } of cards) {
    names.add(print.name)
    const name = key(print.name)
    if (/\bbasic\b.*\bland\b/i.test(field(print, 'type')) || /^(?:Snow-Covered )?(?:Plains|Island|Swamp|Mountain|Forest)$|^Wastes$/i.test(name)) continue
    copies.set(name, (copies.get(name) ?? 0) + 1)
  }
  const limit = singleton ? 1 : 4
  if ([...copies.values()].some(n => n > limit)) issues.push(singleton ? 'Duplicate nonbasic cards' : 'More than four copies of a nonbasic card')
  return [...issues, ...checkLegality(format, [...names], copies, legality)]
}

const limited = 'At least 40 main cards. Players can attach their full pool in Load a deck.'
const commanders = 'Check commander eligibility and color identity manually.'
export const formatRules: FormatRules = {
  plugin: 'magic', formats, configuration, deckWarnings, poolRemainder, opening, turns,
  hints: { Draft: limited, Sealed: limited, Commander: commanders, Brawl: commanders, 'Casual / Freeform': 'No format restrictions.' },
}
