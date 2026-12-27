import { randomInt } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDeck } from '../shared/lackey/files.ts'
import { decode } from '../shared/lackey/text.ts'
import type { DemoData } from '../shared/types.ts'
import type { Card, CardDb } from './cardDb.ts'
import { PRIORITY } from './downloads.ts'
import type { Fronts } from './fronts.ts'
import type { Plugin } from './plugins.ts'

/** Until phase 3 brings real rooms: every player gets one of the decks that come with the plugin. */
export function demo(p: Plugin, db: CardDb, fronts: Fronts, folder: string, lackey: string | null, players: number, size: number): DemoData {
  const all = existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.dek')) : []
  const load = (): Card[] => {
    for (let tries = 0; tries < 30 && all.length; tries++) {
      try {
        const main = parseDeck(decode(readFileSync(join(folder, all[randomInt(all.length)])))).zones[0]
        const cards = main.cards.flatMap(c => { const got = db.find(p.id, c); return got ? Array<Card>(Math.min(c.count, 60)).fill(got) : [] })
        if (cards.length >= size * 0.9 && cards.length <= size * 1.5) return cards.slice(0, size)
      } catch { /* The next one may be better. */ }
    }
    return db.random(p.id, size * 2).filter(c => !/token|emblem/i.test(c.fields.Type ?? '')).slice(0, size)
  }
  const avatars = lackey ? ['wolf', 'penguin', 'tiger', 'bear', 'bird', 'jaguar'].map(n => join(lackey, 'images/avatars', `${n}.png`)).filter(existsSync) : []
  const decks = Array.from({ length: players }, (_, i) => {
    const cards = load()
    for (let k = cards.length - 1; k > 0; k--) { const j = randomInt(k + 1); [cards[k], cards[j]] = [cards[j], cards[k]] }
    // The top of a deck is at the end. All of it is queued now; what gets revealed moves ahead when the table asks for it.
    p.pictures.wantOnly(`demo ${i}`, cards.flatMap((c, k) => { const path = fronts.face(c); return path ? [{ path, priority: k >= cards.length - 35 ? PRIORITY.top : PRIORITY.deck }] : [] }).reverse())
    return cards.map(c => fronts.front(c, PRIORITY.table))
  })
  return { back: fronts.back(p), portraits: ['/demo/portrait.png', ...avatars.map(a => fronts.file(a))], decks }
}
