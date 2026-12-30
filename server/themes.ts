import type { ThemeRules } from '../shared/ours.ts'
import type { Print } from './game.ts'

/** So many types of the bench are heard. */
const MOST = 3

/** The first type of a card, for how it looks, or '' if it has none. */
export function typeOf(rules: ThemeRules | undefined, p: Print, kind: string): string {
  if (!rules) return ''
  const own = (Object.entries(p.fields).find(([k]) => k.toLowerCase() === rules.field.toLowerCase())?.[1] ?? '').toLowerCase().split('/').find(t => rules.types.includes(t)); if (own || !rules.named?.includes(kind)) return own ?? ''
  const all = rules.types.filter(t => new RegExp(`\\b${t}\\b`, 'i').test(p.name)); return all.length === 1 ? all[0] : ''
}
/** The type of the card in the place in front, or its name if that has a theme of its own, and after it those on the bench, the most common first. Empty while there is none in front. */
export function typesOf(rules: ThemeRules, active: Print | undefined, bench: Print[]): string[] {
  const read = (p: Print) => { const own = rules.names?.find(n => new RegExp(`\\b${n}\\b`, 'i').test(p.name)); if (own) return [own]; const f = Object.entries(p.fields).find(([k]) => k.toLowerCase() === rules.field.toLowerCase())?.[1] ?? ''; return f.toLowerCase().split('/').filter(t => rules.types.includes(t)) }
  const all = [...rules.types, ...rules.names ?? []], place = (t: string) => all.indexOf(t)
  // A card with two types counts half for each.
  const n = new Map<string, number>(); for (const p of bench) { const types = read(p); for (const t of types) n.set(t, (n.get(t) ?? 0) + 1 / types.length) }
  const rest = [...n].sort((a, b) => b[1] - a[1] || place(a[0]) - place(b[0])).slice(0, MOST).map(([t]) => t), first = active && (read(active)[0] ?? rest[0])
  return first ? [first, ...rest] : []
}
