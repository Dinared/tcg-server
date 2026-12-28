import { randomInt } from 'node:crypto'
import { join } from 'node:path'
import { parseDeck, type Pack, type Sheet } from '../shared/lackey/files.ts'
import type { DeckAnswer, EditorInfo, EditorCard } from '../shared/types.ts'
import { type Allowed, type Card, type CardDb, field } from './cardDb.ts'
import { deckFiles, deckFolders, LARGEST_DECK, readDeckFile } from './decks.ts'
import type { Fronts } from './fronts.ts'
import { PRIORITY } from './downloads.ts'
import type { Plugin, Plugins } from './plugins.ts'

/** Packs that can be opened; the others are only headings of the list. */
export const openable = (p: Pack) => p.chances.some(c => c.parts.length)
/** Draws the cards of a booster pack. Without `doubles` no card comes twice. */
export function openPack(db: Pick<CardDb, 'matching' | 'get' | 'pictured'>, plugin: string, pack: Pack, random: (n: number) => number = randomInt): { cards: Card[]; short: number } {
  // Weights may be fractions and need not add up to 100.
  const all = pack.chances.filter(c => c.parts.length), sum = all.reduce((n, c) => n + c.weight, 0); let at = random(1_000_000) / 1_000_000 * sum, short = 0
  const chosen = all.find(c => (at -= c.weight) < 0) ?? all.at(-1), used = new Set<number>(), cards: Card[] = []
  // Some plugins mark every card of their newest sets as not in packs. A mark that leaves nothing at all says nothing.
  const common = db.matching(plugin, pack.common).length ? pack.common : pack.common.filter(r => !/^not ?in ?packs$/i.test(r.data))
  for (const part of chosen?.parts ?? []) {
    if (part.sheet !== undefined) { const got = fromSheet(db, plugin, pack.sheets?.[part.sheet], part.count, random); cards.push(...got); short += Math.max(0, part.count - got.length); continue }
    const ids = db.matching(plugin, [...common, ...part.rules]).filter(id => pack.doubles || !used.has(id))
    for (let i = 0; i < Math.min(500, part.count); i++) {
      if (!ids.length) { short += Math.min(500, part.count) - i; break }
      const k = random(ids.length), id = ids[k], c = db.get(id); if (!pack.doubles) { ids[k] = ids.at(-1)!; ids.pop() }
      used.add(id); if (c) cards.push(c)
    }
  }
  return { cards, short }
}

/** Draws from a sheet of a real booster, where every card has its own chance. */
function fromSheet(db: Pick<CardDb, 'pictured'>, plugin: string, sheet: Sheet | undefined, count: number, random: (n: number) => number): Card[] {
  if (!sheet) return []
  const find = (picture: string) => db.pictured(plugin, picture)
  if (sheet.fixed) return sheet.cards.flatMap(([p, n]) => Array.from({ length: Math.min(n, 20) }, () => find(p))).filter(c => c !== undefined)
  const draw = () => {
    const left = sheet.cards.map(c => [...c] as [string, number]), out: Card[] = []; let sum = left.reduce((n, c) => n + c[1], 0)
    while (out.length < Math.min(500, count) && sum > 0) {
      let at = random(2 ** 40) / 2 ** 40 * sum; const i = Math.max(0, left.findIndex(c => (at -= c[1]) < 0)), c = find(left[i][0])
      // A card that is unknown here is taken off the sheet, and another one is drawn.
      if (c) out.push(c); if (!c || !sheet.doubles) { sum -= left[i][1]; left[i][1] = 0; if (!left.some(q => q[1])) break }
    }
    return out
  }
  let got = draw()
  if (sheet.balance && count >= 5) for (let i = 0; i < 30 && !['W', 'U', 'B', 'R', 'G'].every(k => got.some(c => field(c, 'color') === k)); i++) got = draw()
  return got
}

export class Editor {
  private plugins: Plugins; private db: CardDb; private fronts: Fronts
  constructor(plugins: Plugins, db: CardDb, fronts: Fronts) { this.plugins = plugins; this.db = db; this.fronts = fronts }

  card = (c: Card): EditorCard => ({ id: c.id, set: c.set, ...(c.fields.Preview ? { preview: c.fields.Preview } : {}), image: c.faces.join(','), front: this.fronts.front(c, PRIORITY.browsing) })
  info(p: Plugin): EditorInfo {
    const { formats, packs, info } = p.data
    return { columns: this.db.columns(p.id), formats: formats.map(f => f.label), zones: info.deckZones.length ? info.deckZones.map(z => z.label) : ['Deck'], packs: packs.map(k => ({ title: k.title, kind: k.kind ?? '', open: openable(k) })) }
  }
  /** What a format allows; nothing in particular when there is no such format. */
  allowed(p: Plugin, format: string): Allowed | null { const f = p.data.formats.find(q => q.label === format); return f ? f.legal ? { legal: f.label } : { sets: f.sets } : null }
  /** What is wrong with the cards of a deck, by name. */
  legal(p: Plugin, format: string, names: string[]): { illegal: string[]; banned: string[]; single: string[] } {
    const f = this.allowed(p, format); if (!f) return { illegal: [], banned: [], single: [] }
    const illegal = this.db.illegal(p.id, names, f); return { illegal, banned: f.legal ? this.db.marked(p.id, illegal, 'Banned', f.legal) : [], single: f.legal ? this.db.marked(p.id, names, 'Restricted', f.legal) : [] }
  }
  /** Finds every card of a deck, exactly as the table would. */
  read(p: Plugin, text: string): DeckAnswer {
    const deck = parseDeck(text), main = p.data.info.deckZones[0]?.label ?? 'Deck', zones: DeckAnswer['zones'] = [], missing: string[] = []; let sum = 0
    for (const z of deck.zones) {
      const name = deckZone(z.name, p.data.info.deckZones.map(q => q.label)) ?? (deck.plain ? main : z.name)
      let to = zones.find(q => q.name === name); if (!to) zones.push(to = { name, cards: [] })
      for (const c of z.cards) {
        const got = this.db.find(p.id, c); if (!got) { missing.push(c.name); continue }
        if ((sum += c.count) > LARGEST_DECK) throw new TypeError(`A deck can have at most ${LARGEST_DECK} cards`)
        const same = to.cards.find(q => q.card.id === got.id); if (same) same.n += c.count; else to.cards.push({ n: c.count, card: this.card(got) })
      }
    }
    return { title: deck.title, game: deck.game, zones, missing }
  }
  pack(p: Plugin, title: string) {
    const pack = p.data.packs.find(k => k.title === title && openable(k)); if (!pack) throw new TypeError('There is no such pack')
    return openPack(this.db, p.id, pack)
  }

  // ---- Decks that come with the plugin, and ours.
  private decks(p: Plugin) { return deckFolders(this.plugins, p.id) }
  list(p: Plugin): { plugin: string[] } { return { plugin: deckFiles(this.decks(p)) } }
  file(p: Plugin, name: string): string | null { return readDeckFile(this.decks(p), name) }
}
/** The deck's own zone for a heading in a list, which may be longer than Lackey's name for the zone or the other way round. */
export function deckZone(name: string, zones: string[]): string | undefined {
  const n = name.toLowerCase(); return zones.find(z => z.toLowerCase() === n) ?? zones.find(z => z.length > 3 && (n.startsWith(z.toLowerCase()) || (n.length > 3 && z.toLowerCase().startsWith(n))))
}
