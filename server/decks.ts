import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDeck } from '../shared/lackey/files.ts'
import { decode } from '../shared/lackey/text.ts'
import type { ZoneSet } from '../shared/zones.ts'
import { deckZone } from './editor.ts'
import type { CardDb } from './cardDb.ts'
import type { Print } from './game.ts'
import type { Plugins } from './plugins.ts'
import type { GameCode } from './rules/code.ts'

export const LARGEST_DECK = 1500
/** Where the decks for a plugin are: its own, and those the host keeps in `decks/<plugin>` of the data folder. */
export const deckFolders = (plugins: Pick<Plugins, 'folder'>, id: string): string[] => [join(plugins.folder(id, 'files'), 'decks'), plugins.folder(id, 'decks')]
const inside = (folder: string) => existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.dek')).map(f => f.replaceAll('\\', '/')) : []
/** Decks that come with a plugin, and those of the host for it. */
export const deckFiles = (folders: string[]): string[] => [...new Set(folders.flatMap(inside))].sort()
/** Only names from the list can be read, whatever a browser asks for. */
export function readDeckFile(folders: string[], name: string): string | null { const folder = folders.find(f => inside(f).includes(name)); return folder ? decode(readFileSync(join(folder, name))) : null }

export interface DeckHooks {
  /** Why a deck's cards do not follow the game's building rules; none when the game has none to check. */
  deckProblems?: GameCode['deckProblems']
}

/** Finds the cards of a deck list and the zones they start in. */
export function readDeck(text: string, plugin: string, db: Pick<CardDb, 'find'>, zones: ZoneSet, hooks: DeckHooks = {}): { cards: { print: Print; zone: string }[]; missing: string[]; game?: string; problems: string[] } {
  const deck = parseDeck(text), cards: { print: Print; zone: string }[] = [], missing: string[] = []
  for (const z of deck.zones) {
    const name = deckZone(z.name, Object.keys(zones.loads)) ?? z.name
    const to = zones.loads[name.toLowerCase()]?.to ?? zones.zones.find(q => q.label.toLowerCase() === z.name.toLowerCase())?.key ?? (deck.plain ? zones.deck : undefined)
    if (!to) { missing.push(`everything in "${z.name}"`); continue }
    for (const c of z.cards) {
      const got = db.find(plugin, c); if (!got) { missing.push(c.name); continue }
      if (cards.length + c.count > LARGEST_DECK) throw new Error(`a deck can have at most ${LARGEST_DECK} cards`)
      const print: Print = { plugin, name: got.name, set: got.set, faces: got.faces, fields: got.fields }
      for (let i = 0; i < c.count; i++) cards.push({ print, zone: to })
    }
  }
  const problems = hooks.deckProblems ? [...hooks.deckProblems(cards.filter(c => c.zone === zones.deck).map(c => c.print))] : []
  return { cards, missing, game: deck.game, problems }
}
