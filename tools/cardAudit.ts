/** Local snapshots for comparing whole batches, independent of cardrules.ts's last run. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CardDb, field } from '../server/cardDb.ts'
import { planned, playable, usable } from '../plugins/pokemon/play.ts'
import { readPokemon, type Line } from '../plugins/pokemon/text.ts'

export function audit(lines: Line[], pokemon: boolean) {
  const manual: { line: number; category: string; why: string; rest: string }[] = []
  const refused: number[] = [], review: { line: number; path: string }[] = []
  const complete = !lines.some(l => l.kind === 'manual')
  function visit(l: Line, line: number) {
    if (l.kind === 'manual') {
      const category = /^\[/.test(l.text) ? 'attack' : /^(Ability|Poke-|Pokemon Power|Ancient Trait)/.test(l.text) ? 'ability' : 'other'
      manual.push({ line, category, why: l.why, rest: l.rest })
    } else if (l.kind === 'several') {
      for (const part of l.parts) visit(part, line)
    } else if (l.kind === 'attack') {
      if (!pokemon) review.push({ line, path: 'borrowed attack' })
      else if (!planned({ ...l, line: l, text: '' }).whole) refused.push(line)
    } else if (l.kind === 'play') {
      if (pokemon) review.push({ line, path: 'play on Pokémon' })
      else if (complete && !playable(lines)) refused.push(line)
    } else if (l.kind === 'ability') {
      if (l.when || l.setup) review.push({ line, path: l.setup ? 'setup' : String(l.when) })
      if (l.always || l.also) review.push({ line, path: 'passive ability' })
      if (l.steps && !l.setup && l.when !== 'damaged' && l.when !== 'checkup' && !usable(l)) refused.push(line)
    } else if (l.kind === 'stadium') {
      if (!usable(l)) refused.push(line)
    } else review.push({ line, path: l.kind === 'rule' ? l.rule : l.kind })
  }
  lines.forEach((l, i) => visit(l, i + 1))
  return { manual, refused, review }
}

type Entry = ReturnType<typeof audit> & { code: string; mark: string; text: string; lines: Line[] }
type Snapshot = Record<string, Entry>

export function compare(before: Snapshot, after: Snapshot) {
  const added = [], removed = [], changed = []
  for (const id of Object.keys(before)) if (!Object.hasOwn(after, id)) removed.push(id)
  for (const [id, entry] of Object.entries(after)) {
    if (!Object.hasOwn(before, id)) added.push(id)
    else if (JSON.stringify(before[id]) !== JSON.stringify(entry)) changed.push(id)
  }
  return { added, removed, changed }
}

if (import.meta.main) {
  const data = process.env.DATA_DIR ?? join(import.meta.dirname, '../data'), dir = join(data, 'rules')
  const [name, base] = process.argv.slice(2)
  if (!name || ![name, base ?? 'base'].every(n => /^[\w-]+$/.test(n))) throw Error('Usage: node tools/cardAudit.ts <new-label> [baseline-label]')
  const file = (label: string) => join(dir, 'audit-' + label + '.json')
  const before: Snapshot | undefined = base ? JSON.parse(readFileSync(file(base), 'utf8')) : undefined
  const cards: Snapshot = Object.create(null)
  for (const c of new CardDb(join(data, 'cards.db')).all('pokemon')) {
    const text = field(c, 'text')
    if (!text) continue
    const lines = readPokemon({ name: c.name, hp: field(c, 'hp'), text })
    cards[c.name] = { code: c.faces[0], mark: field(c, 'regmark'), text, lines, ...audit(lines, !!field(c, 'hp')) }
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(file(name), JSON.stringify(cards), { flag: 'wx' })
  const all = Object.values(cards), missing = all.filter(c => c.manual.length)
  console.log({ cards: all.length, incomplete: missing.length, single: missing.filter(c => c.manual.length === 1).length,
    recentIncomplete: missing.filter(c => /^[G-Z]$/.test(c.mark)).length, manualLines: missing.flatMap(c => c.manual).length,
    refusedWhenFullyRead: all.filter(c => !c.manual.length && c.refused.length).map(c => c.code),
    cardsNeedingReview: all.filter(c => c.review.length).length })
  if (before) console.log(JSON.stringify(compare(before, cards)))
}
