/**
 * Finds words that a reading of a Pokémon card does not hold on to.
 *   node tools/lost.ts            lists them for all cards, and what is new since the last run
 *   node tools/lost.ts --all      also words such as "the", which are in `IDLE`
 * One word is changed or left out and the text is read again. If that gives the same data, the data cannot say which of the two texts it
 * came from, so nobody could print the card back from it. That is a reason to look, not a mistake: some words only repeat what was said.
 * It says nothing about a word if the changed text cannot be read, and it does not find data that holds everything but means something else.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { CardDb, field } from '../server/cardDb.ts'
import { type Line, readPokemon } from '../plugins/pokemon/text.ts'

/** What takes the place of a word. All others are left out. */
const SWAPS: [RegExp, string[]][] = [
  [/\byour opponent's\b/gi, ['your']], [/\byour\b(?! opponent)/gi, ["your opponent's"]], [/\bheads\b/g, ['tails']], [/\btails\b/g, ['heads']],
  [/\bless\b/g, ['more']], [/\bmore\b/g, ['less']], [/\bfewer\b/g, ['more']], [/\btop\b/g, ['bottom']], [/\bbottom\b/g, ['top']],
  [/\bany\b/g, ['all', '']], [/\ball\b/g, ['any', '']], [/\bor\b/g, ['and']], [/\band\b/g, ['or']], [/\bup to /g, ['']], [/\bany number of /g, ['all ']],
]
/** Words that can be left out without a loss. Only that: another word in their place is still reported. */
const IDLE = new Set(('a an the this that these those there you your her or and of to from in on for if then also any each all both either more damage card cards energy pokemon attack ' +
  "attack's card's player's opponent's afterward afterwards back already done during have hand pile instead only other own now total different so just must they left among exactly revealed coin coins").split(' '))
const idle = (l: Lost, own: string) => !l.to && (IDLE.has(l.word.toLowerCase()) || own.includes(l.word.replace(/'s$/, '')))
export interface Lost { word: string; to: string; /** The words around it. */ near: string }
export interface Printed { name: string; text: string; hp?: string }
type Read = (card: Printed) => Line[]

/** All texts that differ from this one in one place. What stands in brackets only explains. */
function* changed(text: string): Generator<Lost & { text: string }> {
  const notes = [...text.matchAll(/\([^()]*\)/g)].map(m => [m.index, m.index + m[0].length])
  const make = (at: number, word: string, to: string) => {
    if (notes.some(([a, b]) => at >= a && at < b)) return []
    const before = text.slice(0, at), after = text.slice(at + word.length)
    return [{ word: word.trim(), to, near: `${before.split(' ').slice(-4).join(' ')}[${word.trim()}]${after.split(' ').slice(0, 4).join(' ')}`, text: (before + to + after).replace(/ {2,}/g, ' ').replace(/ (?=[.,])/g, '').trim() }]
  }
  for (const m of text.matchAll(/(?<![\w-])\d+(?![\w-])/g)) yield* make(m.index, m[0], String(Number(m[0]) + (Number(m[0]) >= 10 ? 10 : 1)))
  for (const m of text.matchAll(/\[[A-Z]\]/g)) yield* make(m.index, m[0], m[0] === '[W]' ? '[R]' : '[W]')
  for (const [from, to] of SWAPS) for (const m of text.matchAll(from)) for (const t of to) yield* make(m.index, m[0], t)
  for (const m of text.matchAll(/(?<![\w[])[A-Za-z][\w'-]*(?![\w\]])/g)) yield* make(m.index, m[0], '')
}

/** What is lost from one line of a card, and how many of the changed texts could be read at all. `read` is for the tests. */
export function lost(card: Printed, at = 0, read: Read = readPokemon): { lost: Lost[]; tried: number; readable: number } {
  const lines = card.text.split(' | ').map(l => l.trim()).filter(Boolean), was = read(card)[at], out = { lost: [] as Lost[], tried: 0, readable: 0 }
  if (was.kind === 'manual' || was.kind === 'rule') return out
  // Most lines are read the same without the rest of the card, which is much faster.
  const data = JSON.stringify(was), alone = JSON.stringify(read({ ...card, text: lines[at] })[0]) === data
  for (const { text, ...l } of changed(lines[at])) {
    if (text === lines[at] || !text || text.includes(' | ')) continue
    const now = alone ? read({ ...card, text })[0] : read({ ...card, text: lines.with(at, text).join(' | ') })[at]
    out.tried++; if (now.kind === 'manual') continue
    out.readable++; if (JSON.stringify(now) === data) out.lost.push(l)
  }
  return out
}

type Row = Lost & { code: string; line: string; idle: boolean }
interface Part { rows: Row[]; tried: number; readable: number; lines: number }
const DATA = process.env.DATA_DIR ?? join(import.meta.dirname, '../data'), LAST = join(DATA, 'rules/lost.json')
/** One of several equal parts of all lines that are different. */
function part(k: number, of: number): Part {
  const seen = new Set<string>(), out: Part = { rows: [], tried: 0, readable: 0, lines: 0 }
  for (const c of new CardDb(join(DATA, 'cards.db')).all('pokemon')) {
    const own = c.name.replace(/ \([^()]*\)$/, ''), card = { name: c.name, text: field(c, 'text'), hp: field(c, 'hp') }
    card.text.split(' | ').map(l => l.trim()).filter(Boolean).forEach((text, i) => {
      const line = text.replaceAll(own, '~'), key = `${card.hp ? 1 : 0} ${line}`; if (seen.has(key)) return
      seen.add(key); if (seen.size % of !== k) return
      const l = lost(card, i); if (l.tried) out.lines++
      out.tried += l.tried; out.readable += l.readable
      for (const q of l.lost) out.rows.push({ ...q, code: c.faces[0] ?? '?', line, idle: idle(q, own) })
    })
  }
  return out
}

if (!isMainThread && workerData?.lost) parentPort!.postMessage(part(workerData.k, workerData.of))
else if (import.meta.main) {
  if (!existsSync(join(DATA, 'cards.db'))) { console.error('There is no card database yet. Start the server once first'); process.exit(1) }
  const of = Math.max(1, Math.min(8, availableParallelism() >> 1))
  const parts = await Promise.all(Array.from({ length: of }, (_, k) => new Promise<Part>((done, fail) => new Worker(new URL(import.meta.url), { workerData: { lost: true, k, of } }).once('message', done).once('error', fail))))
  const sum = (key: 'tried' | 'readable' | 'lines') => parts.reduce((n, p) => n + p[key], 0).toLocaleString('en')
  const rows = parts.flatMap(p => p.rows).filter(r => !r.idle || process.argv.includes('--all')), groups = Map.groupBy(rows, r => `${r.word} > ${r.to || '(left out)'}`)
  console.log(`${sum('lines')} different lines, ${sum('tried')} changes, of which ${sum('readable')} could be read. The data stayed the same for:`)
  for (const [k, l] of [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) console.log(`${String(l.length).padStart(5)}  ${k}   e.g. ${l[0].code}: ${l[0].near}`)
  const real = parts.flatMap(p => p.rows).filter(r => !r.idle), id = (r: Row) => `${r.word} > ${r.to} | ${r.near} | ${r.line}`
  if (existsSync(LAST)) {
    const old = new Set(JSON.parse(readFileSync(LAST, 'utf8')) as string[]), fresh = real.filter(r => !old.has(id(r)))
    console.log(`\nNew since the last run: ${fresh.length}`); for (const r of fresh) console.log(`  ${r.code}: ${r.near}${r.to ? ` > ${r.to}` : ''}`)
  }
  mkdirSync(join(DATA, 'rules'), { recursive: true }); writeFileSync(LAST, JSON.stringify(real.map(id)))
}
