/**
 * Reads the text of all Pokémon cards and reports how much of it is understood.
 *   node tools/cardrules.ts [deck.dek …]      also says for these decks which cards are not
 *   node tools/cardrules.ts --card <name or picture code>      shows what one card is read as
 * What changed since the last run is listed, as a new wording can change many cards at once. That run is kept in data/rules.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CardDb, type Card, field } from '../server/cardDb.ts'
import { readDeckFile } from '../server/decks.ts'
import { parseDeck } from '../shared/lackey/files.ts'
import { doubts, type Line, readPokemon } from '../plugins/pokemon/text.ts'

const args = process.argv.slice(2), ROOT = join(import.meta.dirname, '..'), DATA = process.env.DATA_DIR ?? join(ROOT, 'data'), LAST = join(DATA, 'rules/pokemon.json')
if (!existsSync(join(DATA, 'cards.db'))) { console.error('There is no card database yet. Start the server once first'); process.exit(1) }
const db = new CardDb(join(DATA, 'cards.db')), read = (c: Card) => readPokemon({ name: c.name, text: field(c, 'text'), hp: field(c, 'hp') })
if (args[0] === '--card') {
  const c = db.coded('pokemon', args[1] ?? '') ?? db.find('pokemon', { name: args[1] ?? '' }); if (!c) { console.error('There is no such card'); process.exit(1) }
  console.log(`${c.name}\n${field(c, 'text').replaceAll(' | ', '\n')}\n`); for (const l of read(c)) console.log(JSON.stringify(l, null, 1).replace(/\n\s*/g, ' '))
  process.exit(0)
}

const LABELS = { attack: 'Attacks', ability: 'Abilities, Poké-Powers and Poké-Bodies', play: 'Everything else, such as Trainers', rule: 'Small print' } as const
type Label = keyof typeof LABELS
/** What kind of line it is, also when it is not understood. */
const label = (l: Line): Label => (l.kind === 'attack' || l.kind === 'ability' || l.kind === 'rule' ? l.kind : l.kind !== 'manual' ? 'play' : /^\[/.test(l.text) ? 'attack' : /^(Ability|Poke-|Pokemon Power|Ancient Trait)/.test(l.text) ? 'ability' : 'play')
interface Sum { all: number; read: number }
const sums = new Map<string, Sum>(), missing = new Map<string, { n: number; example: string }>(), doubtful: string[] = [], now: Record<string, string> = {}
const count = (key: string, read: boolean) => { const s = sums.get(key) ?? { all: 0, read: 0 }; s.all++; if (read) s.read++; sums.set(key, s) }
const blur = (t: string) => t.replace(/\d+/g, 'N').replace(/\[[A-Z]\]/g, '[T]').trim().split(' ').slice(0, 8).join(' ')
let odd = 0, ambiguous = 0
for (const c of db.all('pokemon')) {
  const text = field(c, 'text'); if (!text) continue
  const lines = read(c), done = lines.every(l => l.kind !== 'manual'), texts = text.split(' | ').map(l => l.trim()).filter(Boolean), own = c.name.replace(/ \([^()]*\)$/, '')
  count('cards', done); if (/^[G-Z]$/.test(field(c, 'regmark'))) count('recent', done); now[c.name] = JSON.stringify(lines)
  lines.forEach((l, i) => {
    count(label(l), l.kind !== 'manual')
    if (l.kind !== 'manual') { const d = doubts(texts[i].replaceAll(own, '~'), l); if (d.length) doubtful.push(`${c.name}: "${d.join('", "')}" in ${texts[i]}`); return }
    if (l.why === 'odd') odd++; else if (l.why === 'ambiguous') ambiguous++
    else { const k = blur(l.rest), m = missing.get(k); if (m) m.n++; else missing.set(k, { n: 1, example: c.faces[0] ?? '?' }) }
  })
}
const share = (s: Sum = { all: 0, read: 0 }) => `${s.read.toLocaleString('en')} of ${s.all.toLocaleString('en')} | ${s.all ? Math.floor(s.read / s.all * 100) : 0}%`, cell = (t: string) => t.replaceAll('|', '/')
const top = [...missing].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, 40)
writeFileSync(join(ROOT, 'docs/card-rules.md'), `# Pokémon card texts that are understood

Made by \`node tools/cardrules.ts\` on ${new Date().toISOString().slice(0, 10)}. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: \`node tools/cardrules.ts --card <code>\` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | ${share(sums.get('cards'))} |
| Whole cards with regulation mark G or later | ${share(sums.get('recent'))} |
${Object.entries(LABELS).filter(([k]) => k !== 'rule').map(([k, t]) => `| ${t} | ${share(sums.get(k))} |`).join('\n')}

"${LABELS.rule}" that is not read counts as "${LABELS.play}".

${odd} more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". ${ambiguous} can be read in more than one way. Both stay with the players.
${doubtful.length} lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
${top.map(([k, m]) => `| ${m.n} | ${cell(k) || '(the end)'} | ${cell(m.example)} |`).join('\n')}
`)
console.log(`Whole cards: ${share(sums.get('cards')).replace(' |', ',')}. See docs/card-rules.md`)
if (doubtful.length) { console.log(`\nMay have lost something (${doubtful.length}):`); for (const d of doubtful.slice(0, 15)) console.log(`  ${d}`) }

if (existsSync(LAST)) {
  const old = JSON.parse(readFileSync(LAST, 'utf8')) as Record<string, string>, by = { 'can now be read': [], 'can no longer be read': [], 'read differently': [] } as Record<string, string[]>, manual = (t: string) => t.includes('"kind":"manual"')
  for (const [name, t] of Object.entries(now)) if (old[name] !== undefined && old[name] !== t) by[manual(old[name]) && !manual(t) ? 'can now be read' : !manual(old[name]) && manual(t) ? 'can no longer be read' : 'read differently'].push(name)
  for (const [what, names] of Object.entries(by)) if (names.length) console.log(`\nSince the last run, ${what} (${names.length}): ${names.slice(0, 12).join(', ')}${names.length > 12 ? ' …' : ''}`)
}
mkdirSync(join(DATA, 'rules'), { recursive: true }); writeFileSync(LAST, JSON.stringify(now))

for (const file of args) {
  const text = readDeckFile([file.replace(/[^/]*$/, '') || '.'], file.replace(/^.*\//, '')); if (text === null) { console.error(`\n${file} is not a deck file`); process.exitCode = 1; continue }
  const wanted = parseDeck(text).zones.flatMap(z => z.cards), cards = new Map(wanted.flatMap(w => { const c = db.find('pokemon', w); return c ? [[c.name, c] as const] : [] })), lost = wanted.filter(w => !db.find('pokemon', w))
  const not = [...cards.values()].flatMap(c => read(c).flatMap(l => (l.kind === 'manual' ? [`  ${c.name}: ${l.text}`] : [])))
  console.log(`\n${file}: ${cards.size} different cards, ${not.length ? 'by hand:' : 'all of them read'}${not.map(l => `\n${l}`).join('')}${lost.length ? `\n  Not found: ${lost.map(w => w.name).join(', ')}` : ''}`)
}
