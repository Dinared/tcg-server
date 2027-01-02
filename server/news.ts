import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { CardRow, Format, Pack } from '../shared/lackey/files.ts'
import type { PluginData } from './plugins.ts'

/** A card that the plugin does not have (yet). */
export interface NewCard {
  /** Its picture in lower case, without the letter for the side: once the plugin has it, the plugin's card is used. */
  key: string
  /** First day it can be bought, such as 2027-02-05. */
  out: string
  /** Only another picture of a card that is around already. A deck that names just the card gets a normal one. */
  other?: true; row: CardRow
}
/** What was found on top of a plugin: cards, what is allowed where, and packs. Kept beside the plugin, never in its files. */
export interface News {
  stamp: string; checked: number; from: string; cards: NewCard[]; packs: Pack[]
  /** What is wrong in the plugin's own cards: by the picture's name in lower case, the fields that are different. An empty one goes away. */
  fixes?: Record<string, Record<string, string>>
  /** For each format the letter at the same place: L legal, R only one, B banned, - not. Names as the plugin writes them, in lower case. */
  legal?: { formats: string[]; names: Record<string, string> }
  /** Where large pictures are: `base` + path + `ending`, by the picture's name in lower case. */
  pictures?: { base: string; ending: string; paths: Record<string, string> }
  /** New sets that belong to every format that already has the plugin's newest set. */
  sets?: string[]
  /** What did not work this time, although the rest did. */
  trouble?: string
  /** Whatever the source needs to know next time. */
  memory?: Record<string, unknown>
}
/** Looks for news. Returns null when there are none. `say` tells people what is going on. */
export type NewsSource = (own: PluginData, before: News | null, say: (text: string) => void) => Promise<News | null>

/** Names without accents, as Lackey needs them. */
export const plain = (s: string) => s.replaceAll('Æ', 'Ae').replaceAll('æ', 'ae').normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
export const pictureKey = (face: string) => face.toLowerCase().replace(/temp_(?=[^/]*$)/, '').replace(/\.(jpe?g|png)$/, '')
/** The pictures a plugin has, also without the letter for the side. */
export function pictureKeys(cards: CardRow[]): Set<string> {
  const out = new Set<string>()
  for (const c of cards) for (const f of c.faces) { const k = pictureKey(f), side = /^(.*\/\d+)[ab]$/.exec(k); out.add(k); if (side) out.add(side[1]) }
  return out
}
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10)
export const stampOf = (n: Pick<News, 'cards' | 'packs' | 'legal' | 'fixes'>) => createHash('sha1').update(JSON.stringify([n.cards, n.packs, n.legal, n.fixes])).digest('hex').slice(0, 16)
/** "Name (2467)" is a card called Name, and "[set] Name (R 2/2)" is a token. */
const bare = (name: string) => name.toLowerCase().replace(/ \(\d+\)$/, '')

/** Changes on the day a set comes out, even when nothing else does. */
export const phase = (news: News | null, day = today()) => (news ? `${news.stamp}/${news.cards.filter(c => c.out > day).length}` : '')

/**
 * Lays the news over a plugin. A card that the plugin has is not added again, so nothing appears twice once its author adds a set,
 * but mistakes in it are mended. Its name, set and pictures always stay, because decks go by them.
 * Cards that are not out yet get a `Preview` column with the date and are in no format.
 */
export function withNews(own: PluginData, news: News | null, day = today()): PluginData {
  if (!news) return own
  const had = pictureKeys(own.cards), names = new Set(own.cards.map(c => c.name.toLowerCase())), fresh = news.cards.filter(c => !had.has(c.key)), legal = news.legal
  const mark = (row: CardRow, out = ''): CardRow => {
    const fields = { ...row.fields }, marks = legal?.names[bare(row.name)], list = (letters: string) => legal!.formats.filter((_, i) => letters.includes(marks![i])).join(', ')
    if (out > day) fields.Preview = out; else if (marks) { const ok = list('LR'), no = list('B'), one = list('R'); if (ok || !no) fields.Legal = ok; if (no) fields.Banned = no; if (one) fields.Restricted = one }
    return { ...row, fields }
  }
  // The last printing is the one a plain list gets, so odd pictures and previews of known cards go before the plugin's cards.
  const early = (c: NewCard) => !!c.other || (c.out > day && names.has(c.row.name.toLowerCase()))
  const cards = [...fresh.filter(early).map(c => mark(c.row, c.out)), ...own.cards.map(c => mark(mended(c, news.fixes?.[pictureKey(c.faces[0] ?? '')]))), ...fresh.filter(c => !early(c)).map(c => mark(c.row, c.out))]
  const formats: Format[] = legal ? [...legal.formats.map(label => ({ label, sets: [], legal: true as const })), ...own.formats.filter(f => !legal.formats.some(l => l.toLowerCase() === f.label.toLowerCase()))] : extended(own, news.sets?.filter(s => !own.cards.some(c => c.set === s)) ?? [])
  return { ...own, cards, formats, packs: news.packs.length ? [...news.packs, ...own.packs] : own.packs }
}

function mended(c: CardRow, fix?: Record<string, string>): CardRow {
  if (!fix) return c
  const fields = { ...c.fields, ...fix }; for (const k in fix) if (!fix[k]) delete fields[k]
  return { ...c, fields }
}
/** Formats of the past stay as they are; those that go up to the plugin's newest set go on. */
function extended(own: PluginData, sets: string[]): Format[] {
  // The plugin lists its boosters from old to new.
  const last = own.packs.findLast(p => p.common.some(r => /^set$/i.test(r.field)))?.common.find(r => /^set$/i.test(r.field))?.data
  return sets.length && last ? own.formats.map(f => (f.sets.includes(last) ? { ...f, sets: [...f.sets, ...sets] } : f)) : own.formats
}

export function readNews(path: string): News | null { try { return JSON.parse(readFileSync(path, 'utf8')) as News } catch { return null } }
export function writeNews(path: string, news: News) { writeFileSync(`${path}.part`, JSON.stringify(news)); renameSync(`${path}.part`, path) }
