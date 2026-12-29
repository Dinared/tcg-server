/**
 * Compares what plugins/pokemon/text.ts reads with cards that somebody else wrote by hand, to find lines that are read wrongly.
 *   git clone --depth 1 https://github.com/axpendix/tcgone-engine-contrib <folder>
 *   node tools/crosscheck.ts <folder> [set code]
 * Only simple facts are compared: coins, Special Conditions, damage, cards drawn and so on. A difference is a reason to look, not a mistake:
 * either side can be wrong, and their code can say the same in a way that is not known here. Nothing of theirs is kept in this repository.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CardDb, field } from '../server/cardDb.ts'
import { type Line, readPokemon } from '../plugins/pokemon/text.ts'

/** Their name of a set, and the code of ours. */
const SETS: Record<string, string> = {
  RUBY_SAPPHIRE_NG: 'RS', SANDSTORM: 'SS', DRAGON: 'DR', TEAM_MAGMA_VS_TEAM_AQUA: 'MA', HIDDEN_LEGENDS: 'HL', FIRERED_LEAFGREEN: 'RG', TEAM_ROCKET_RETURNS: 'TR', DEOXYS: 'DX', EMERALD: 'EM', UNSEEN_FORCES: 'UF', DELTA_SPECIES: 'DS', LEGEND_MAKER: 'LM',
  HOLON_PHANTOMS: 'HP', CRYSTAL_GUARDIANS: 'CG', DRAGON_FRONTIERS: 'DF', POWER_KEEPERS: 'PK', DIAMOND_PEARL: 'DP', MYSTERIOUS_TREASURES: 'MT', SECRET_WONDERS: 'SW', GREAT_ENCOUNTERS: 'GE', MAJESTIC_DAWN: 'MD', LEGENDS_AWAKENED: 'LA', STORMFRONT: 'SF',
  PLATINUM: 'PL', RISING_RIVALS: 'RR', SUPREME_VICTORS: 'SV', ARCEUS: 'AR', HEARTGOLD_SOULSILVER: 'HS', UNLEASHED: 'UL', UNDAUNTED: 'UD', TRIUMPHANT: 'TM', CALL_OF_LEGENDS: 'CL',
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`POP_SERIES_${i + 1}`, `P${i + 1}`])),
}

// ---- Their side.
/** Where the block ends that opens at `from`. Brackets in texts and comments do not count. */
export function closing(code: string, from: number): number {
  let depth = 0
  for (const m of code.slice(from).matchAll(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}]/g)) {
    if (m[0] === '{') depth++; else if (m[0] === '}' && --depth === 0) return from + m.index
  }
  return code.length
}
/** Without comments and without what is only shown to players. */
const bare = (code: string) => code.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => (/^["']/.test(m) ? '""' : ''))
export interface Theirs { name: string; text: string; code: string }
export interface Printed { title: string; number: string; /** Attacks and powers. */ parts: Theirs[]; /** It is the same as this one, "Set.CARD". */ copy?: string }
export function readGroovy(source: string): { set: string; cards: Map<string, Printed> } {
  const cards = new Map<string, Printed>(), set = /Collection\.([A-Z_0-9]+)/.exec(source)?.[1] ?? ''
  for (const m of source.matchAll(/^\s*([A-Z][A-Z_0-9]*) ?\("((?:\\.|[^"\\])*)", *"?([^",]+)"?,/gm)) cards.set(m[1], { title: m[2], number: m[3], parts: [] })
  const cases = [...source.matchAll(/^\s*case ([A-Z][A-Z_0-9]*):/gm)]
  cases.forEach((m, i) => {
    const c = cards.get(m[1]), body = source.slice(m.index + m[0].length, cases[i + 1]?.index); if (!c) return
    const copy = /^\s*return copy ?\(([\w.]+), ?this\)/.exec(body)?.[1]; if (copy) { c.copy = copy; return }
    for (const p of body.matchAll(/^\s*(?:move|pokePower|pokeBody) ?\(?(["'])(.*?)\1,? ?\{/gm)) {
      const start = p.index + p[0].length - 1, block = body.slice(start, closing(body, start) + 1), text = /\btext "((?:\\.|[^"\\\n])*)"/.exec(block)?.[1] ?? ''
      c.parts.push({ name: p[2], text, code: bare(block) })
    }
  })
  return { set, cards }
}

// ---- Facts.
const CONDITIONS = ['asleep', 'burned', 'confused', 'paralyzed', 'poisoned']
const same = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase()
/** What they do on heads, only on tails, and all but the latter: `flip {heads}, {tails}` or `flipTails {tails}`. */
function sides(code: string): { heads: string; tails: string; rest: string } {
  let heads = '', tails = '', rest = code.replace(/\bflipTails ?\{/g, 'flip {}, {')
  for (let at = 0; ;) {
    const m = /\bflip ?\(?[^\n{]*\{/.exec(rest.slice(at)); if (!m) return { heads, tails, rest }
    const open = at + m.index + m[0].length - 1, end = closing(rest, open), next = /^\}\s*, ?\{/.exec(rest.slice(end)); heads += rest.slice(open, end + 1); at = open + 1; if (!next) continue
    const from = end + next[0].length - 1, to = closing(rest, from); tails += rest.slice(from, to + 1); rest = rest.slice(0, from) + rest.slice(to + 1)
  }
}
export function theirFacts(code: string): Set<string> {
  const out = new Set<string>(), has = (r: RegExp, fact: string) => { if (r.test(code)) out.add(fact) }, { heads, tails, rest } = sides(code)
  has(/\bflip|\bsandAttack|\bsmokescreen/i, 'a coin'); for (const m of code.matchAll(/\bflip ?\(? ?(\d+)/g)) if (m[1] !== '1') out.add(`${m[1]} coins`)
  for (const [part, when] of [[rest, ''], [tails, ' on tails']]) for (const m of part.matchAll(/\b(?:apply\w*|flipThenApplySC)\b([^\n]*)/g)) for (const w of CONDITIONS) if (new RegExp(`\\b${w.toUpperCase()}\\b`).test(m[1])) out.add(`${w}${/\bself\b/.test(m[1]) ? ' itself' : ''}${when}`)
  for (const [part, when] of [[rest, ''], [tails, ' on tails']]) if (/\b(damage|noWrDamage) ?\(? ?\d+, ?self\b/.test(part)) out.add(`damage to itself${when}`)
  if (CONDITIONS.every(w => code.includes(w.toUpperCase()))) for (const w of CONDITIONS) out.add(w)
  const plus = /\bdamage ?\(? ?\d+\)?(?! ?[*,\d])/; if (plus.test(heads)) out.add('more damage on heads'); if (plus.test(tails)) out.add('more damage on tails')
  has(/\bdraw(UpTo)?\b/, 'draws'); has(/\bheal(All)?\b|removeDamageCounterEqual|\bbabyEvolution\b/, 'heals'); has(/\bcantRetreat\b/, 'no retreat')
  has(/\bdiscard\w*SelfEnergy\w*/, 'discards its own Energy'); has(/\bdiscardDefending\w*Energy\w*/, 'discards Energy of the other'); has(/\bwhirlwind\b|\bswitchYour\w+/, 'switches'); has(/\bcantUseAttack\b/, 'not twice in a row')
  return out
}
/** Those that their code can say in ways that are not known here, so it means nothing if only we have them. */
const LOOSE = ['discards its own Energy', 'discards Energy of the other', 'switches', 'not twice in a row', 'more damage on heads', 'more damage on tails']
/** Goes through all of it, and says for which side of a coin it is. */
const walk = (v: unknown, see: (o: Record<string, any>, side: string) => void, side = '') => { if (Array.isArray(v)) for (const q of v) walk(q, see, side); else if (v && typeof v === 'object') { const o = v as Record<string, any>; see(o, side); for (const q of Object.values(o)) walk(q, see, o.do === 'if' && o.test?.coins ? o.test.coins : side) } }
export function ourFacts(line: Line): Set<string> {
  const out = new Set<string>()
  walk(line, (o, side) => {
    const when = side === 'tails' ? ' on tails' : ''
    const other = side === 'tails' ? 'heads' : 'tails', hits = ['more', 'base'].includes(o.do) || o.do === 'damage' && o.to.who !== 'this'
    if (side && hits) out.add(`more damage on ${side === 'tails' ? 'tails' : 'heads'}`); if (side && o.do === 'nothing') out.add(`more damage on ${other}`); if (o.count === 'heads') out.add('more damage on heads')
    if (o.do === 'flip' || o.coin === true || o.rule === 'attacks need heads' || o.rule === 'prevent on heads') out.add('a coin'); if (o.do === 'flip' && typeof o.coins === 'number' && o.coins > 1) out.add(`${o.coins} coins`)
    if (o.do === 'condition') for (const w of o.which === 'chosen' ? CONDITIONS : o.which) out.add(`${w}${o.on.who === 'this' ? ' itself' : ''}${when}`)
    if (o.do === 'damage' && o.to.who === 'this' && typeof o.n === 'number') out.add(`damage to itself${when}`)
    if (o.do === 'draw' || o.do === 'draw up to') out.add('draws'); if (o.do === 'heal') out.add('heals'); if (o.rule === 'no retreat') out.add('no retreat'); if (o.do === 'switch') out.add('switches'); if (o.rule === 'no attack' && o.on.who === 'this') out.add('not twice in a row')
    if (o.do === 'strip' && JSON.stringify(o.take).includes('"energy"')) out.add(o.from.who === 'this' ? 'discards its own Energy' : 'discards Energy of the other')
  })
  return out
}
/** Damage that they write as a plain number, and all that ours can come to: their "damage 50" can be our 30 and 20 more. */
const theirDamage = (code: string) => [...code.matchAll(/\b(?:damage|noWrDamage|swiftDamage|directDamage) ?\(? ?(\d+)\b/g)].map(m => Number(m[1]))
const sums = (n: number[]) => new Set([...n, ...n.flatMap(a => n.flatMap(b => [a + b, Math.abs(a - b)]))])
function ourDamage(line: Line): { said: number[]; sums: Set<number> } {
  const n = new Set<number>(line.kind === 'attack' && line.damage ? [line.damage.n] : [])
  walk(line, o => {
    const amount = typeof o.n === 'number' ? o.n : o.n && typeof o.n === 'object' ? (o.n as { each: number }).each : undefined
    if (amount !== undefined && ['base', 'more', 'less', 'damage'].includes(o.do as string)) n.add(amount); if (amount !== undefined && o.do === 'counters') n.add(amount * 10)
  })
  return { said: [...n], sums: sums([...n]) }
}
/** Whether their code does no more than the printed damage although their own text says more: many of their older cards are not finished. */
export const unfinished = (p: Theirs) => { const m = /\bonAttack ?\{\s*(?:damage \d+\s*)?\}/.exec(p.code); return !!m && !/\bdelayed|getter/.test(p.code) && !!p.text.replace(/^\d+[+×x-]? damage\.?/, '').replace(/\([^()]*\)/g, '').trim() }
/** The numbers and conditions of a text, to see whether both sides have the same one. Reminders do not count, nor does 1, which is often just "a". */
const gist = (t: string) => { const s = same(t.replace(/\([^()]*\)/g, '')); return [...CONDITIONS, 'heads', 'tails'].filter(w => s.includes(w)).join(' ') + '|' + [...new Set(t.replace(/\([^()]*\)/g, '').match(/\d+/g) ?? [])].filter(n => n !== '1').sort().join(' ') }
export const otherText = (theirs: string, ours: string) => gist(theirs) !== gist(ours)
export function differences(code: string, line: Line): string[] {
  const a = theirFacts(code), b = ourFacts(line), ours = ourDamage(line), numbers = sums([...code.matchAll(/\b\d+\b/g)].map(m => Number(m[0])))
  return [...[...a].filter(f => !b.has(f)).map(f => `only they have: ${f}`), ...[...b].filter(f => !a.has(f) && !LOOSE.includes(f)).map(f => `only we have: ${f}`), ...[...new Set(theirDamage(code))].filter(n => n && !ours.sums.has(n)).map(n => `only they have: ${n} damage`), ...ours.said.filter(n => n && !numbers.has(n) && !numbers.has(n / 10)).map(n => `only we have: ${n} damage`)]
}

if (import.meta.main) {
  const [folder, only] = process.argv.slice(2), impl = join(folder ?? '', 'src/tcgwars/logic/impl'), DATA = process.env.DATA_DIR ?? join(import.meta.dirname, '../data')
  if (!folder || !existsSync(impl)) { console.error('Say where the clone is: node tools/crosscheck.ts <folder> [set code]'); process.exit(1) }
  if (!existsSync(join(DATA, 'cards.db'))) { console.error('There is no card database yet. Start the server once first'); process.exit(1) }
  const files = new Map<string, ReturnType<typeof readGroovy>>()
  for (const d of readdirSync(impl)) for (const f of readdirSync(join(impl, d))) if (f.endsWith('.groovy')) files.set(f.slice(0, -7), readGroovy(readFileSync(join(impl, d, f), 'utf8')))
  const follow = (c: Printed, left = 5): Printed | null => { if (!c.copy) return c; const [file, id] = c.copy.split('.'), next = files.get(file)?.cards.get(id); return next && left ? follow(next, left - 1) : null }
  const db = new CardDb(join(DATA, 'cards.db')), n = { cards: 0, missing: 0, other: 0, elsewhere: 0, lines: 0, unmatched: 0, manual: 0, unfinished: 0, compared: 0 }, found = new Map<string, string[]>(), reworded: string[] = []
  for (const { set, cards } of files.values()) {
    const code = SETS[set]; if (!code || only && only !== code) continue
    for (const c of cards.values()) {
      n.cards++; const at = `${code}_${/^\d+$/.test(c.number) ? c.number.padStart(3, '0') : c.number}`, mine = db.coded('pokemon', at); if (!mine) { n.missing++; continue }
      const from = follow(c); if (!from) { n.elsewhere++; continue }
      const own = same(mine.name.replace(/ \([^()]*\)$/, '')), title = same(c.title); if (!own.startsWith(title) && !title.startsWith(own)) { n.other++; continue }
      const lines = readPokemon({ name: mine.name, text: field(mine, 'text'), hp: field(mine, 'hp') }), texts = field(mine, 'text').split(' | ').map(t => t.trim()).filter(Boolean)
      for (const p of from.parts) {
        n.lines++; const i = texts.findIndex(t => same(/^(?:\[[^\]]*\])+ ([^:]+):/.exec(t)?.[1] ?? /^Poke-\w+: ([^.]+)\./.exec(t)?.[1] ?? '') === same(p.name)); if (i < 0) { n.unmatched++; continue }
        if (p.text && otherText(p.text, texts[i].replace(/^(?:\[[^\]]*\])+ [^:]+: |^Poke-\w+: [^.]+\. /, ''))) { reworded.push(`${at} (${lines[i].kind === 'manual' ? 'by hand' : 'read'})  ${texts[i]}\n      theirs: ${p.text}`); continue }
        if (lines[i].kind === 'manual') { n.manual++; continue }
        if (unfinished(p)) { n.unfinished++; continue }
        n.compared++; for (const d of differences(p.code, lines[i])) { const l = found.get(d) ?? []; found.set(d, l); l.push(`${at}  ${texts[i]}`) }
      }
    }
  }
  if (reworded.length) console.log(`The texts differ (${reworded.length})\n${reworded.map(t => `  ${t}`).join('\n')}`)
  const odd = new Set([...found.values()].flat())
  for (const [what, l] of [...found].sort((a, b) => b[1].length - a[1].length)) console.log(`\n${what} (${l.length})\n${l.map(t => `  ${t}`).join('\n')}`)
  console.log(`\n${n.compared} lines compared, ${odd.size} with a difference. Not compared: ${reworded.length} with another text, ${n.manual} that we do not read, ${n.unfinished} that they have not finished, ${n.unmatched} without a line of the same name.\nOf ${n.cards} cards, ${n.missing} are not in the database, ${n.other} have another name there, and ${n.elsewhere} are copies of cards that are not in the clone.`)
}
