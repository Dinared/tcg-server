import type { Link } from '../shared/messages.ts'
import type { CardFront } from '../shared/types.ts'
import type { Card, CardDb } from './cardDb.ts'
import { PRIORITY } from './downloads.ts'
import type { Fronts } from './fronts.ts'
import type { Print } from './game.ts'

/** A card or a mechanic somewhere in a line of the log. Kept without its picture, whose address changes when the server starts again. */
export type Mention = { at: number; n: number } & ({ card: { name: string; set?: string; image?: string } } | { word: string })
/** What the chat field offers: `text` is what it writes behind the @ or #. */
export interface Suggestion { text: string; front: CardFront }

/** More in one message are left as plain text, and so is all that lies further than this behind an @: no card has a longer name. */
const MOST = 20, LONGEST = 150
/** Only at the beginning of a word, so that an e-mail address is not one. */
const SIGN = /(?<![\p{L}\p{N}_@#&/])([@#])(?=\S)/gu

/** Where a line names these cards. Longer names go first: "Elf Warrior" is not an "Elf". */
export function locate(text: string, prints: Print[]): Mention[] {
  const found: Mention[] = []
  for (const p of [...prints].sort((a, b) => b.name.length - a.name.length)) {
    if (!p.name) continue
    let at = text.indexOf(p.name); while (at >= 0 && found.some(f => at < f.at + f.n && f.at < at + p.name.length)) at = text.indexOf(p.name, at + 1)
    if (at >= 0) found.push({ at, n: p.name.length, card: { name: p.name, set: p.set, image: p.faces[0] } })
  }
  return found.sort((a, b) => a.at - b.at)
}

/** Finds the cards and mechanics people write about, as `@Lightning Bolt` and `#FirstStrike`. */
export class Mentions {
  private db: Pick<CardDb, 'find' | 'named' | 'titled'>; private fronts: Pick<Fronts, 'front' | 'keywords'>
  constructor(db: Mentions['db'], fronts: Mentions['fronts']) { this.db = db; this.fronts = fronts }

  /** The longest name that stands behind each @, and the word behind each #. What is neither stays as it is. */
  find(plugin: string, text: string): Mention[] {
    const signs = [...text.matchAll(SIGN)].slice(0, MOST), words = signs.some(s => s[1] === '#') ? this.fronts.keywords(plugin) : null
    // Names have spaces and commas in them, so each place where a word ends could be the end.
    const tries = new Map(signs.filter(s => s[1] === '@').map(({ index }) => {
      const rest = text.slice(index + 1, index + 1 + LONGEST)
      return [index, [...rest.matchAll(/(?<=[^\s])(?=[^\p{L}\p{N}]|$)/gu)].map(m => rest.slice(0, m.index)).reverse()]
    }))
    const known = tries.size ? this.db.named(plugin, [...new Set([...tries.values()].flat())]) : new Map<string, string>(), found: Mention[] = []
    for (const { index: at, 1: sign } of signs) {
      if (found.some(f => at < f.at + f.n)) continue
      if (sign === '@') { const t = tries.get(at)!.find(q => known.has(q.toLowerCase())); if (t) found.push({ at, n: t.length + 1, card: { name: known.get(t.toLowerCase())! } }) } else {
        const t = /^[\p{L}\p{N}]+/u.exec(text.slice(at + 1))?.[0]; if (t && words!.has(t.toLowerCase())) found.push({ at, n: t.length + 1, word: t.toLowerCase() })
      }
    }
    return found
  }
  /** What browsers show for them. A card or word that is gone by now is no link any more. */
  links(plugin: string, all: Mention[] = []): Link[] {
    return all.flatMap(m => {
      const card = 'card' in m ? this.db.find(plugin, m.card) : undefined, front = 'word' in m ? this.fronts.keywords(plugin).get(m.word)?.front : card && this.fronts.front(card, PRIORITY.browsing)
      return front ? [{ at: m.at, n: m.n, front }] : []
    })
  }
  /** What somebody may mean who has written this much behind an @ or #. */
  suggest(plugin: string, sign: string, text: string, most = 10): Suggestion[] {
    if (sign === '@') return this.db.titled(plugin, text, most).map((c: Card) => ({ text: c.name, front: this.fronts.front(c, PRIORITY.browsing) }))
    const t = text.toLowerCase(), all = [...this.fronts.keywords(plugin)].map(([key, w]) => ({ ...w, first: key.startsWith(t) }))
    // Inside too, but only where a word begins: "strike" finds #FirstStrike.
    return all.filter(w => w.first || w.front.name.toLowerCase().split(/[\s-]+/).some(p => p.startsWith(t))).sort((a, b) => Number(b.first) - Number(a.first) || a.text.localeCompare(b.text)).slice(0, most).map(({ text, front }) => ({ text, front }))
  }
}
