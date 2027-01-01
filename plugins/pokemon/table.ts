import { randomInt } from 'node:crypto'
import type { GameCard, Print } from '../../server/game.ts'
import type { CardTable, Carried } from '../../server/rules/code.ts'
import { HAND, TABLE } from '../../shared/zones.ts'

const PRIZE_ZONE = 'Prizes'
const PRIZE_COUNT = 6
const PRIZE_LAST = 'has taken the last Prize card and wins'
const many = (n: number) => (n === 1 ? 'a card' : `${n} cards`)

/** Pokémon-specific convenience table built on top of the generic `CardTable` primitives from `server/rules/code.ts`. */
export interface PokemonTable extends CardTable {
  mons(seat: number): { card: GameCard; slot: string | null; damage: number }[]
  benchMax(seat: number): number
  room(seat: number): number
  stadium(): boolean
  discardStadium(): void
  ground(seat: number, id: string): void
  bench(seat: number, ids: string[], up?: boolean): void
  active(seat: number, ids: string[], up?: boolean): void
  faceUp(seat: number): number
  turnCard(c: GameCard, up: boolean): void
  attach(seat: number, ids: string[], to: string): void
  evolve(seat: number, id: string, on: string): void
  cover?(seat: number, id: string, on: string): void
  devolve(c: GameCard, to: 'hand' | 'deck' | 'discard' | 'bottom'): string | null
  hand(seat: number, to: 'deck' | 'discard'): void
  draw(seat: number, n: number): void
  shuffle(seat: number): void
  mill(seat: number, n: number): void
  show(seat: number): void
  banish(c: GameCard, label: string): void
  prizes(seat: number): { left: number; taken: number }
  prize(seat: number, n: number): void
  addPrizes(seat: number, ids: string[], up?: boolean): number
  topToPrizes(seat: number, n: number): number
  prizesToHand(seat: number, n: number | 'all', at?: number): number
  prizesToDeck(seat: number, to: 'deck' | 'bottom'): number
  tradePrize(seat: number, at?: number): boolean
  swapPrize(seat: number, at: number, id: string, up?: boolean): boolean
  shufflePrizes(seat: number): void
}

export interface PokemonTableHooks {
  benchLimit(seat: number, t: PokemonTable): number
  faceDownMon(c: GameCard, t: PokemonTable): boolean
}

/** Adapts the server's generic `CardTable` into the Pokémon-specific `PokemonTable` used by `play.ts`. */
export function adaptPokemonTable(t: CardTable, hooks: PokemonTableHooks): PokemonTable {
  const prizeZone = () => t.zoneOf(PRIZE_ZONE)
  const deckKey = () => t.zoneKey('deck')
  const discardKey = () => t.zoneKey('discard')
  const p: PokemonTable = {
    ...t,
    mons: seat => t.tableCards(seat)
      .filter(c => !c.on && ((t.isOpen(c) && t.hasVitals(c)) || (!c.up && !c.on && !c.under && c.zone === TABLE && hooks.faceDownMon(c, p))))
      .map(card => ({ card, slot: t.slotOf(card) === 'active' ? 'active' : 'bench', damage: t.damageOn(card) })),
    benchMax: () => t.slotMax('bench'),
    room: seat => Math.max(0, hooks.benchLimit(seat, p) - t.tableCards(seat).filter(c => !c.on && t.slotOf(c) === 'bench').length),
    stadium: () => t.sharedInPlay().some(z => z.cards.length > 0),
    discardStadium: () => {
      for (const { cards } of t.sharedInPlay()) if (cards.length) {
        const [c] = cards
        t.run(t.hasSeat(c.owner) ? c.owner : t.anySeat(), { do: 'pile', ids: cards.map(q => q.id), zone: discardKey(), at: 'top' })
      }
    },
    ground: (seat, id) => {
      const z = t.sharedInPlay()[0]
      if (z) { p.discardStadium(); t.run(seat, { do: 'pile', ids: [id], zone: z.key, at: 'top' }) }
    },
    bench: (seat, ids, up = true) => t.placeInSlot(seat, 'bench', ids, up, true),
    active: (seat, ids, up = true) => t.placeInSlot(seat, 'active', ids, up, false),
    faceUp: seat => {
      const cards = t.tableCards(seat).filter(c => c.zone === TABLE && !c.up && !c.on && !c.under && t.slotOf(c) === 'bench')
      if (cards.length) t.run(seat, { do: 'flip', ids: cards.map(c => c.id) })
      return cards.length
    },
    turnCard: (c, up) => { if (c.up !== up) t.run(c.holder, { do: 'flip', ids: [c.id] }) },
    attach: (seat, ids, to) => t.run(seat, { do: 'attach', ids, to }),
    evolve: (seat, id, on) => t.run(seat, { do: 'evolve', id, on }),
    cover: (seat, id, on) => t.run(seat, { do: 'cover', id, on }),
    devolve: (c, to) => {
      const seat = c.holder, below = t.tableCards().filter(q => q.on === c.id && q.under && !q.cover).at(-1)
      if (!below) return null
      t.run(seat, { do: 'devolve', id: c.id })
      below.since = below.shrunk = t.turn()
      if (to === 'deck') { t.run(seat, { do: 'pile', ids: [c.id], zone: deckKey(), at: 'top' }); t.run(seat, { do: 'shuffle', zone: deckKey() }) }
      else if (to === 'discard') t.run(seat, { do: 'pile', ids: [c.id], zone: discardKey(), at: 'top' })
      else if (to === 'bottom') t.run(seat, { do: 'pile', ids: [c.id], zone: deckKey(), at: 'bottom' })
      t.remark(c.id, below.id)
      return below.id
    },
    hand: (seat, to) => {
      if (!t.pile(seat, 'hand').length) return
      t.run(seat, { do: 'hand', to: t.zoneKey(to), at: to === 'deck' ? 'shuffle' : 'top' })
      if (to === 'deck') t.clearMoved()
    },
    draw: (seat, n) => { if (t.pile(seat, 'deck').length) t.run(seat, { do: 'draw', n }); else t.say(seat, 'has no cards left to draw') },
    shuffle: seat => { t.run(seat, { do: 'shuffle', zone: deckKey() }) },
    mill: (seat, n) => { if (t.pile(seat, 'deck').length) t.run(seat, { do: 'transfer', from: deckKey(), pick: 'top', to: discardKey(), at: 'top', up: true, n }) },
    show: seat => { if (t.pile(seat, 'hand').length) t.run(seat, { do: 'show', zone: HAND, to: null }) },
    banish: (c, label) => {
      const z = t.zoneOf(label); if (!z) return
      t.run(c.holder, { do: 'pile', ids: [c.id], zone: z.key, at: 'top', all: true })
      t.succeed(c.holder)
    },
    prizes: seat => {
      const z = prizeZone(), left = z ? t.zoneCards(seat, z.key).length : 0
      return { left, taken: left ? Math.max(0, PRIZE_COUNT - left - t.binned(seat)) : 0 }
    },
    prize: (seat, n) => {
      const z = prizeZone(), l = z ? t.zoneCards(seat, z.key) : []
      if (!l.length) return
      t.run(seat, { do: 'transfer', from: z!.key, pick: 'top', to: HAND, at: 'top', up: true, n: Math.min(n, l.length) })
      if (!t.zoneCards(seat, z!.key).length) t.win(seat, PRIZE_LAST, true)
    },
    addPrizes: (seat, ids, up = false) => {
      const z = prizeZone(); if (!z) return 0
      const cards = t.owned(seat, ids).filter(c => c.zone !== TABLE || !c.on); if (!cards.length) return 0
      const from = cards[0].zone, where = from === HAND ? 'hand' : from === TABLE ? 'play' : 'discard pile', n = cards.length
      t.moveToZone(cards, z.key, 'top')
      for (const c of cards) c.up = up
      t.say(seat, `adds ${many(n)} from their ${where} ${up ? 'face up' : 'face down'} to their ${z.label}`)
      return n
    },
    topToPrizes: (seat, n) => {
      const z = prizeZone(); if (!z || n <= 0) return 0
      const cards = t.pile(seat, 'deck').slice(-n); if (!cards.length) return 0
      t.moveToZone(cards, z.key, 'top')
      t.say(seat, `puts the top ${cards.length === 1 ? 'card' : `${cards.length} cards`} of their deck face down in their ${z.label}`)
      return cards.length
    },
    prizesToHand: (seat, n, at) => {
      const z = prizeZone(); if (!z) return 0
      const l = t.zoneCards(seat, z.key)
      if (at !== undefined) {
        const card = l[at]; if (!card) return 0
        t.moveToZone([card], HAND, 'top')
        t.say(seat, `puts a card from their ${z.label} into their hand`)
        return 1
      }
      const count = n === 'all' ? l.length : Math.min(n, l.length); if (count <= 0) return 0
      t.moveToZone(l.slice(-count), HAND, 'top')
      t.say(seat, `puts ${count === 1 ? 'a card' : `${count} cards`} from their ${z.label} into their hand`)
      return count
    },
    prizesToDeck: (seat, to) => {
      const z = prizeZone(); if (!z) return 0
      const cards = [...t.zoneCards(seat, z.key)], count = cards.length; if (!count) return 0
      if (to === 'bottom') for (let i = count - 1; i > 0; i--) { const j = randomInt(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]] }
      t.moveToZone(cards, deckKey(), to === 'bottom' ? 'bottom' : 'top')
      if (to === 'bottom') t.logShuffle(seat, `shuffles their ${z.label} and puts them on the bottom of their deck`)
      else t.shuffleZone(seat, deckKey(), `shuffles their ${z.label} into their deck`)
      return count
    },
    tradePrize: (seat, at) => {
      const z = prizeZone(), all = z ? t.zoneCards(seat, z.key) : [], lie = all.filter(c => !c.up), top = t.pile(seat, 'deck').at(-1)
      const c = at !== undefined ? all[at] : lie.length ? lie[randomInt(lie.length)] : undefined
      if (!c || c.up || !top) return false
      t.swapHiddenCards(c, top)
      t.say(seat, 'has a face-down card and the top card of the deck change places')
      return true
    },
    swapPrize: (seat, at, id, up = false) => {
      const z = prizeZone(); if (!z) return false
      const l = t.zoneCards(seat, z.key), old = l[at], card = t.owned(seat, [id]).find(c => c.zone !== TABLE || !c.on)
      if (!old || !card) return false
      t.moveToZone([card], z.key, at)
      t.moveToZone([old], HAND, 'top')
      card.up = up
      t.say(seat, 'switches a card with one of their Prize cards')
      return true
    },
    shufflePrizes: seat => {
      const z = prizeZone(), l = z ? t.zoneCards(seat, z.key) : []
      if (!z || l.length < 2) return
      t.shuffleZone(seat, z.key, 'shuffles their Prize cards')
    },
  }
  return p
}

export type { Carried, Print }
