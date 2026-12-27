import { randomInt } from 'node:crypto'
import { join } from 'node:path'
import { parseDeck, type Pack } from '../shared/lackey/files.ts'
import type { DeckAnswer, EditorInfo, EditorCard } from '../shared/types.ts'
import { type Card, type CardDb } from './cardDb.ts'
import { deckFiles, LARGEST_DECK, readDeckFile } from './decks.ts'
import type { Fronts } from './fronts.ts'
import { PRIORITY } from './downloads.ts'
import type { Plugin, Plugins } from './plugins.ts'

/** Packs that can be opened; the others are only headings of the list. */
export const openable = (p: Pack) => p.chances.some(c => c.parts.length)
/** Draws the cards of a booster pack. Without `doubles` no card comes twice. */
export function openPack(db: Pick<CardDb, 'matching' | 'get'>, plugin: string, pack: Pack, random: (n: number) => number = randomInt): { cards: Card[]; short: number } {
  // Weights may be fractions and need not add up to 100.
  const all = pack.chances.filter(c => c.parts.length), sum = all.reduce((n, c) => n + c.weight, 0); let at = random(1_000_000) / 1_000_000 * sum, short = 0
  const chosen = all.find(c => (at -= c.weight) < 0) ?? all.at(-1), used = new Set<number>(), cards: Card[] = []
  // The Magic plugin marks every card of its newest sets as not in packs. A mark that leaves nothing at all says nothing.
  const common = db.matching(plugin, pack.common).length ? pack.common : pack.common.filter(r => !/^not ?in ?packs$/i.test(r.data))
  for (const part of chosen?.parts ?? []) {
    const ids = db.matching(plugin, [...common, ...part.rules]).filter(id => pack.doubles || !used.has(id))
    for (let i = 0; i < Math.min(500, part.count); i++) {
      if (!ids.length) { short += Math.min(500, part.count) - i; break }
      const k = random(ids.length), id = ids[k], c = db.get(id); if (!pack.doubles) { ids[k] = ids.at(-1)!; ids.pop() }
      used.add(id); if (c) cards.push(c)
    }
  }
  return { cards, short }
}

export class Editor {
  private plugins: Plugins; private db: CardDb; private fronts: Fronts
  constructor(plugins: Plugins, db: CardDb, fronts: Fronts) { this.plugins = plugins; this.db = db; this.fronts = fronts }

  card = (c: Card): EditorCard => ({ id: c.id, set: c.set, image: c.faces.join(','), front: this.fronts.front(c, PRIORITY.browsing) })
  info(p: Plugin): EditorInfo {
    const { formats, packs, info } = p.data
    return { columns: this.db.columns(p.id), formats: formats.map(f => f.label), zones: info.deckZones.length ? info.deckZones.map(z => z.label) : ['Deck'], packs: packs.map(k => ({ title: k.title, kind: k.kind ?? '', open: openable(k) })) }
  }
  sets(p: Plugin, format: string): string[] | undefined { return p.data.formats.find(f => f.label === format)?.sets }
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

  // ---- Decks that come with the plugin.
  private decks(p: Plugin) { return join(this.plugins.folder(p.id, 'files'), 'decks') }
  list(p: Plugin): { plugin: string[] } { return { plugin: deckFiles(this.decks(p)) } }
  file(p: Plugin, name: string): string | null { return readDeckFile(this.decks(p), name) }
}
/** The deck's own zone for a heading in a list: "Commander" is Lackey's "Command", for example. */
export function deckZone(name: string, zones: string[]): string | undefined {
  const n = name.toLowerCase(); return zones.find(z => z.toLowerCase() === n) ?? zones.find(z => z.length > 3 && (n.startsWith(z.toLowerCase()) || (n.length > 3 && z.toLowerCase().startsWith(n))))
}
