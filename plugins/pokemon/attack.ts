import { field } from '../../server/cardDb.ts'
import type { Amount, Attack, Lasting } from './text.ts'

/** What an attack costs and how much damage it does. Only sums: whatever asks or changes something is in play.ts. */
type Card = { name: string; fields: Record<string, string> }
export const TYPES: Record<string, string> = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy', N: 'Dragon', C: 'Colorless' }
const ANY = '*'

/**
 * What an Energy card provides: for each unit the letters it can be, or `*` for every type. `sure` is false if that depends on something that is not looked at.
 * `most` is then as much as it ever could, because nobody should be kept from an attack that is allowed.
 */
export function provides(p: Card): { units: string[]; most: string[]; sure: boolean } {
  const { units, sure } = says(p); return { units: units.length ? units : [ANY], most: sure ? units : Array<string>(Math.max(3, units.length)).fill(ANY), sure }
}
function says(p: Card): { units: string[]; sure: boolean } {
  if (!/^Energy - Special/.test(field(p, 'stage'))) { const l = Object.entries(TYPES).find(([, t]) => new RegExp(`\\b${t}\\b.*\\bEnergy`).test(p.name))?.[0]; return l ? { units: [l], sure: true } : { units: [ANY], sure: false } }
  const text = field(p, 'text'), lines = text.match(/[^.|]*\bprovides?\b[^.|]*/gi) ?? [], [one = ''] = lines, letters = (s: string) => [...s.matchAll(/\[([A-Z])\]/g)].map(m => m[1])
  const only = Number(/provides? only (\d)|only provides (\d)|provides (\d) (?:Energy|in any)/.exec(one)?.slice(1).find(Boolean) ?? 0), all = letters(one)
  const units = /every type|all types/.test(one) ? Array<string>(only || 1).fill(ANY) : /in any combination|only \d Energy at a time/.test(one) && all.length ? Array<string>(only || 1).fill(all.join('')) : all
  return { units, sure: lines.length === 1 && units.length > 0 && !/\b(only (while|if|when)|that (is|isn't)|if|for each)\b/.test(one) }
}
export const fitsUnit = (unit: string, type: string) => type === 'C' || unit === ANY || unit.includes(type)
/** Whether these units pay for a cost. Each is used once, so those that fit least are tried by themselves. */
export function pays(units: string[], cost: string[]): boolean {
  if (units.length < cost.length) return false
  const typed = cost.filter(c => c !== 'C'), pay = (i: number, left: string[]): boolean => i === typed.length || left.some((u, k) => fitsUnit(u, typed[i]) && left.indexOf(u) === k && pay(i + 1, left.toSpliced(k, 1)))
  return pay(0, units)
}
/** How many units of a type there are, or of any. */
export const countUnits = (l: string[], type?: string) => l.filter(u => !type || type === 'C' || fitsUnit(u, type)).length
/** Whether the units pay for the attack cost and still leave every extra need, each unit used only once. */
export function extras(units: string[], cost: string[], need: { type?: string; n: number }[]): boolean {
  const typed = need.flatMap(q => (q.type ? Array<string>(q.n).fill(q.type) : [])), any = Math.max(0, ...need.filter(q => !q.type).map(q => q.n))
  if (units.length < cost.length + typed.length || units.length - cost.length < any) return false
  const slots = [...cost, ...typed], matched = Array<number>(units.length).fill(-1)
  const place = (slot: number, seen: boolean[]): boolean => units.some((u, i) => {
    if (seen[i] || !fitsUnit(u, slots[slot])) return false; seen[i] = true
    if (matched[i] === -1 || place(matched[i], seen)) { matched[i] = slot; return true }
    return false
  })
  return slots.every((_, slot) => place(slot, Array<boolean>(units.length).fill(false)))
}
/** Those that an attack does not need. */
export const spare = (l: string[], cost: string[], type?: string) => {
  if (!extras(l, cost, [])) return 0
  if (!type) return Math.max(0, l.length - cost.length)
  let n = 0
  while (extras(l, cost, [{ type, n: n + 1 }])) n++
  return n
}

const types = (p: Card) => field(p, 'type').split('/').filter(Boolean)
/** What texts say it is, or what is printed. */
export const weaknessText = (to: Card, effects: Lasting[]) => {
  const e = effects.findLast(q => q.rule === 'weakness is')
  if (e?.rule === 'weakness is' && e.kept) return field(to, 'weakness').replace(/^[A-Za-z/]+/, TYPES[e.types[0]])
  return e?.rule === 'weakness is' ? `${TYPES[e.types[0]]} x${e.x ?? 2}` : field(to, 'weakness')
}
export const resistanceText = (to: Card, effects: Lasting[]) => {
  const e = effects.findLast(q => q.rule === 'resistance is')
  if (e?.rule === 'resistance is' && e.kept) return field(to, 'resistance').replace(/^[A-Za-z/]+/, TYPES[e.types[0]])
  return e?.rule === 'resistance is' ? `${TYPES[e.types[0]]} -${e.x ?? 30}` : field(to, 'resistance')
}
/** Every Weakness or Resistance entry whose types include one of these: one for each matching type. */
const against = (says: string, of: string[]) => {
  const m = /^([A-Za-z/]+) ?([x×+-]) ?(\d+)/.exec(says.trim()); if (!m) return []
  const entry = { sign: m[2], n: Number(m[3]) }
  return [...new Set(m[1].split('/'))].filter(t => of.includes(t)).map(() => ({ ...entry }))
}
/** Effects on the defender that change Weakness or Resistance, which "any effects" do not include. */
const altersWeakness = (rule: Lasting['rule']) => rule === 'no weakness' || rule === 'weakness is' || rule === 'no resistance' || rule === 'resistance is' || rule === 'weak times' || rule === 'resistance counts'

export type Era = 'modern' | 'wotc'
export interface Hit { by: Card; to: Card; n: number; /** Weakness and Resistance only count there. */ active: boolean; ignore: readonly string[]; /** What else changes it: for the one who attacks, and for the one that is hit. */ mine: { effect: Lasting; why: string; /** It comes from a Pokemon Power. */ power?: boolean }[]; theirs: { effect: Lasting; why: string; /** It comes from a Pokemon Power. */ power?: boolean }[]; /** The rules era whose damage order applies. */ era?: Era }
/** How much it is was counted before. */
const sure = (n: Amount) => (typeof n === 'number' ? n : 0)
/** Half of the damage, rounded to the nearest 10. */
export const halve = (n: number, up?: boolean) => (up ? Math.ceil(n / 20) : Math.floor(n / 20)) * 10
/** Works out the damage in the order of the rules, and says how. */
export function damage(h: Hit): { n: number; how: string[] } {
  const how: string[] = []; let { n } = h; if (n <= 0) return { n: 0, how }
  if (h.mine.some(q => q.effect.rule === 'ignores resistance') || h.theirs.some(q => q.effect.rule === 'no resistance')) h = { ...h, ignore: [...h.ignore, 'resistance'] }
  const change = (by: number, why: string) => { n = Math.max(0, n + by); how.push(`${by < 0 ? '−' : '+'}${Math.abs(by)} ${why}`) }, theirs = h.ignore.includes('effects') ? h.theirs.filter(q => altersWeakness(q.effect.rule)) : h.theirs
  const inRange = (e: Extract<Lasting, { rule: 'takes less' | 'deals less' }>) => (!('least' in e) || e.least === undefined || n >= e.least) && (!('most' in e) || e.most === undefined || n <= e.most)
  const reduces = (e: Extract<Lasting, { rule: 'takes less' | 'deals less' }>, why: string) => { if ('becomes' in e && e.becomes !== undefined) { n = e.becomes; how.push(`${n} ${why}`) } else change(-sure(e.n), why) }
  const ignoresWeakness = (q: { effect: Lasting }) => q.effect.rule === 'no weakness' && (!q.effect.weak || types(h.by).includes(TYPES[q.effect.weak]))
  const ordered = <T extends { power?: boolean }>(l: T[]) => (h.era === 'wotc' ? [...l.filter(q => !q.power), ...l.filter(q => q.power)] : l), mine = ordered(h.mine), hit = ordered(theirs)
  const weakRes = () => {
    if (!h.active || !n) return
    const of = types(h.by), texts = (rule: Lasting['rule']) => hit.flatMap(q => (q.effect.rule === rule ? [q.effect] : []))
    let weak = h.ignore.includes('weakness') || hit.some(ignoresWeakness) ? [] : against(weaknessText(h.to, texts('weakness is')), of), strong = h.ignore.includes('resistance') || mine.some(q => q.effect.rule === 'ignores resistance') ? [] : against(resistanceText(h.to, texts('resistance is')), of)
    // How much Weakness and Resistance count can be said by others, and Resistance can be gone.
    const through = mine.flatMap(q => (q.effect.rule === 'hits through' ? q.effect.what : [])), often = hit.find(q => q.effect.rule === 'weak times')?.effect, away = hit.find(q => q.effect.rule === 'resistance counts')?.effect
    if (often?.rule === 'weak times') weak = weak.map(w => ({ ...w, sign: 'x', n: often.n })); if (away?.rule === 'resistance counts') strong = strong.map(s => ({ ...s, n: away.less ? Math.max(0, s.n - away.n) : away.n }))
    if (through.includes('weakness')) weak = []; if (through.includes('resistance')) strong = []
    for (const w of weak) if (w.sign === '+') change(w.n, 'Weakness'); else { const own = mine.find(q => q.effect.rule === 'weakness counts')?.effect, x = own?.rule === 'weakness counts' ? own.x : w.n; n *= x; how.push(`×${x} Weakness`) }
    for (const s of strong) change(-s.n, 'Resistance')
  }
  if (h.era === 'wotc') {
    // WotC order: Weakness & Resistance, then existing status/Trainer effects, then Pokemon Powers, then damage is assigned.
    weakRes()
    const apply = (from: typeof h.mine, to: typeof h.theirs) => {
      for (const { effect: e, why } of from) if (e.rule === 'deals more') change(sure(e.n), why); else if (e.rule === 'deals less') change(-sure(e.n), why)
      for (const { effect: e, why } of to) if (e.rule === 'takes less' && (n || sure(e.n) > 0) && inRange(e)) reduces(e, why)
      if (n) for (const { effect: e, why } of from) if (e.rule === 'adds damage') change(sure(e.n), why)
      for (const { effect: e } of to) if (n && e.rule === 'halved') { n = halve(n, e.up); how.push('half of it'); break }
      const stops = to.find(q => q.effect.rule === 'prevent' && q.effect.what !== 'effects' && n <= (q.effect.most ?? n) && n >= (q.effect.least ?? n) && (!q.effect.exact || q.effect.exact.includes(n))); if (stops && n) { n = 0; how.push(`prevented by ${stops.why}`) }
    }
    apply(h.mine.filter(q => !q.power), hit.filter(q => !q.power))
    apply(h.mine.filter(q => q.power), hit.filter(q => q.power))
    return { n, how }
  }
  // Some of what makes it less comes first, and is multiplied with the rest then.
  for (const { effect: e, why } of theirs) if (e.rule === 'takes less' && e.early && inRange(e)) reduces(e, why)
  for (const { effect: e, why } of h.mine) if ('late' in e && e.late) continue; else if (e.rule === 'deals more') change(sure(e.n), why); else if (e.rule === 'deals less') change(-sure(e.n), why)
  weakRes()
  if (n) for (const { effect: e, why } of h.mine) if (e.rule === 'deals more' && e.late) change(sure(e.n), why); else if (e.rule === 'deals less' && e.late) change(-sure(e.n), why)
  if (h.active && n) for (const { effect: e, why } of h.mine) if (e.rule === 'adds damage') change(sure(e.n), why)
  for (const { effect: e, why } of theirs) if (e.rule === 'takes less' && !e.early && (n || sure(e.n) > 0) && inRange(e)) reduces(e, why)
  for (const { effect: e } of theirs) if (n && e.rule === 'halved') { n = halve(n, e.up); how.push('half of it'); break }
  const stops = theirs.find(q => q.effect.rule === 'prevent' && q.effect.what !== 'effects' && n <= (q.effect.most ?? n) && n >= (q.effect.least ?? n) && (!q.effect.exact || q.effect.exact.includes(n))); if (stops && n) { n = 0; how.push(`prevented by ${stops.why}`) }
  return { n, how }
}

/** Whether a card is weak to one of these types. */
export const weakTo = (h: Pick<Hit, 'to' | 'theirs'>, by: Card) => !h.theirs.some(q => q.effect.rule === 'no weakness' && (!q.effect.weak || types(by).includes(TYPES[q.effect.weak]))) && against(weaknessText(h.to, h.theirs.map(q => q.effect)), types(by)).length > 0
/** Texts that seem to change what attacks do. What is not read there is for the players to look at. */
export const mayMatter = (line: string) => /\bdamage\b/i.test(line) && /\battacks?\b|Weakness|Resistance/i.test(line) && !/damage counters? (on|from)|is Knocked Out/i.test(line)
/** "[R][C] Name 30+", as it is shown to choose from. */
export function label(a: Pick<Attack, 'name' | 'cost' | 'costMarks' | 'damage'>) {
  const cost = a.cost.map(c => `[${c}]`).join('')
  const printed = cost ? cost + (a.costMarks ?? '').replace('[-]', '') : a.costMarks
  return `${a.name}${printed ? ` ${printed}` : ''}${a.damage ? ` ${a.damage.n}${a.damage.op === 'x' ? '×' : a.damage.op === '-' ? '−' : a.damage.op ?? ''}` : ''}`
}
