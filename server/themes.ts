import type { ThemeRules } from '../shared/ours.ts'
import type { Print } from './game.ts'

/** From this share of the cards on, a deck counts as having one type only. */
const MOSTLY = 0.8
/** Types with less than this share are not heard. */
const LEAST = 0.1
/** A theme is mixed from at most so many. */
const MOST = 4

/** The types of a deck, the one with the most cards first. Nobody is told how many cards there are of each. */
export function typesOf(rules: ThemeRules, prints: Print[]): string[] {
  const name = new RegExp(rules.name, 'i'), n = new Map<string, number>(), known = new Set(rules.types)
  for (const p of prints) {
    const printed = Object.entries(p.fields).find(([k]) => k.toLowerCase() === rules.field.toLowerCase())?.[1] || name.exec(p.name)?.[1] || ''
    // A card with two types counts half for each.
    const types = printed.toLowerCase().split('/').filter(t => known.has(t)); for (const t of types) n.set(t, (n.get(t) ?? 0) + 1 / types.length)
  }
  const all = [...n.values()].reduce((a, b) => a + b, 0), order = [...n].sort((a, b) => b[1] - a[1] || rules.types.indexOf(a[0]) - rules.types.indexOf(b[0]))
  if (!all) return []
  return order[0][1] / all >= MOSTLY ? [order[0][0]] : order.filter(([, k]) => k / all >= LEAST).slice(0, MOST).map(([t]) => t)
}
