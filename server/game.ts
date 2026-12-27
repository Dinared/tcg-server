import { randomInt, randomUUID } from 'node:crypto'
import type { Command, SeenCard, StateMessage, TableCard, TableView } from '../shared/messages.ts'
import type { CardFront } from '../shared/types.ts'
import { HAND, parsePlace, placeId, TABLE, type Zone, type ZoneSet } from '../shared/zones.ts'

/** A card as printed. Copied into the game, so an update of the plugin does not change a game that is going on. */
export interface Print { plugin: string; name: string; set: string; faces: string[]; fields: Record<string, string> }
export interface GameCard { id: string; print: number; owner: number; zone: string; up: boolean; x: number; z: number; turn: number; damage: number }
export interface SeatState { piles: Record<string, GameCard[]>; stats: number[]; list: { print: number; zone: string }[] }
export interface GameData { prints: Print[]; seats: Record<number, SeatState>; table: GameCard[] }
export interface Rules extends ZoneSet { stats: { label: string; initial: number }[]; step: number; peek: boolean }

/** What an action did, before it is told to anyone. */
export interface Outcome {
  log: string[]
  moved: { card: GameCard; from: Origin; order: number }[]
  shuffled?: string
  /** Only for the player who asked. */
  reply?: { peek: GameCard } | { browse: string; cards: GameCard[] } | { notice: string }
}
interface Origin { id: string; seat: number; zone: string; index: number; size: number }

const EDGE_X = 20, EDGE_Z = 4.4
const many = (n: number) => (n === 1 ? 'a card' : `${n} cards`)
export class Refused extends Error {}

/** The whole game. Nothing in here knows about connections; everything that leaves goes through `view` and `moves`. */
export class Game {
  readonly rules: Rules
  data: GameData
  constructor(rules: Rules, data: GameData = { prints: [], seats: {}, table: [] }) { this.rules = rules; this.data = data }

  private zone(key: string): Zone { const z = this.rules.zones.find(q => q.key === key); if (!z) throw new Refused('There is no such zone'); return z }
  private seat(n: number): SeatState { const s = this.data.seats[n]; if (!s) throw new Refused('You are not at the table'); return s }
  get seats() { return Object.keys(this.data.seats).map(Number) }
  sit(seat: number) { this.data.seats[seat] = { piles: Object.fromEntries(this.rules.zones.map(z => [z.key, []])), stats: this.rules.stats.map(s => s.initial), list: [] } }
  leave(seat: number) { delete this.data.seats[seat]; this.data.table = this.data.table.filter(c => c.owner !== seat); this.tidy() }

  // ---- What each player may see. `viewer` is null for spectators.
  private seesZone = (viewer: number | null, seat: number, zone: Zone) => (viewer === seat ? zone.owner : zone.others)
  /** Everyone sees this card right now. */
  private open(c: GameCard) { if (c.zone === TABLE) return c.up; const z = this.zone(c.zone); return z.owner && z.others }

  view(viewer: number | null, front: (p: Print) => CardFront): TableView {
    const zones: TableView['zones'] = {}
    for (const seat of this.seats) for (const z of this.rules.zones) {
      const pile = this.data.seats[seat].piles[z.key]
      zones[`${seat}/${z.key}`] = this.seesZone(viewer, seat, z) ? pile.map((c): SeenCard => ({ id: c.id, front: front(this.data.prints[c.print]) })) : pile.length
    }
    const table = this.data.table.map((c): TableCard => ({ id: c.id, owner: c.owner, up: c.up, x: c.x, z: c.z, turn: c.turn, damage: c.damage, front: c.up ? front(this.data.prints[c.print]) : null }))
    return { zones, table }
  }
  /** Tells a viewer which card went where, in the names that viewer knows the cards by. */
  moves(viewer: number | null, o: Outcome): StateMessage['moves'] {
    return o.moved.map(({ card, from, order }) => {
      const name = (id: string, seat: number, zone: string, index: number, size: number) => {
        if (zone === TABLE || this.seesZone(viewer, seat, this.zone(zone))) return id
        // Which card of a hand was played, or where a new one was put, is nobody's business.
        return placeId(seat, zone, zone === HAND ? Math.max(0, size - 1 - order) : index)
      }
      const pile = card.zone === TABLE ? [] : this.data.seats[card.owner].piles[card.zone]
      return [name(from.id, from.seat, from.zone, from.index, from.size), name(card.id, card.owner, card.zone, pile.indexOf(card), pile.length)]
    })
  }

  // ---- Finding and moving cards.
  private find(seat: number, id: string): GameCard | undefined {
    const at = parsePlace(id), own = this.seat(seat)
    if (at) return at.seat === seat ? own.piles[at.zone]?.[at.index] : undefined
    return this.data.table.find(c => c.id === id && c.owner === seat) ?? Object.values(own.piles).flat().find(c => c.id === id)
  }
  private mine(seat: number, ids: string[], where?: string): GameCard[] {
    const got = [...new Set(ids.flatMap(id => this.find(seat, id) ?? []))]
    return where ? got.filter(c => c.zone === where) : got
  }
  private list(c: GameCard) { return c.zone === TABLE ? this.data.table : this.data.seats[c.owner].piles[c.zone] }
  private move(cards: GameCard[], to: string, into: (list: GameCard[], cards: GameCard[]) => void, o: Outcome) {
    const from = cards.map((c): Origin => { const l = this.list(c); return { id: c.id, seat: c.owner, zone: c.zone, index: l.indexOf(c), size: l.length } })
    for (const c of cards) { const l = this.list(c); l.splice(l.indexOf(c), 1) }
    const target = to === TABLE ? null : this.zone(to)
    cards.forEach((c, i) => {
      const inside = c.zone === to
      c.zone = to
      if (target) {
        c.turn = c.damage = 0; c.up = false
        // A new name in every zone that somebody cannot see into: whoever saw this card before cannot recognise it later.
        if (!inside && !(target.owner && target.others)) c.id = randomUUID()
      }
      o.moved.push({ card: c, from: from[i], order: cards.slice(0, i).filter(q => q.owner === c.owner).length })
    })
    into(target ? this.data.seats[cards[0].owner].piles[to] : this.data.table, cards)
  }
  private mix(seat: number, zone: string) {
    const l = this.seat(seat).piles[zone]
    for (let i = l.length - 1; i > 0; i--) { const j = randomInt(i + 1); [l[i], l[j]] = [l[j], l[i]] }
    for (const c of l) c.id = randomUUID()
  }
  private names(cards: GameCard[], seen: boolean[]) { return cards.length === 1 && (seen[0] || this.open(cards[0])) ? this.data.prints[cards[0].print].name : many(cards.length) }

  /** Forgets printings no card uses any more. */
  private tidy() {
    const used = new Map<number, number>(), prints: Print[] = [], keep = (n: number) => { let k = used.get(n); if (k === undefined) { used.set(n, k = prints.length); prints.push(this.data.prints[n]) } return k }
    for (const c of this.data.table) c.print = keep(c.print)
    for (const s of Object.values(this.data.seats)) { for (const p of Object.values(s.piles)) for (const c of p) c.print = keep(c.print); for (const l of s.list) l.print = keep(l.print) }
    this.data.prints = prints
  }
  /** Replaces all cards of a player by a new deck. */
  load(seat: number, cards: { print: Print; zone: string }[]): Outcome {
    const s = this.seat(seat), index = new Map<string, number>()
    s.list = cards.map(c => { const k = `${c.print.plugin}\t${c.print.name}\t${c.print.set}\t${c.print.faces}`; let n = index.get(k); if (n === undefined) { index.set(k, n = this.data.prints.length); this.data.prints.push(c.print) } return { print: n, zone: c.zone } })
    const o = this.restart(seat); this.tidy(); return o
  }
  private restart(seat: number): Outcome {
    const s = this.seat(seat); if (!s.list.length) throw new Refused('Load a deck first')
    this.data.table = this.data.table.filter(c => c.owner !== seat)
    for (const z of this.rules.zones) s.piles[z.key] = []
    // The first card of a list lies on top, which is the end of a pile.
    for (const l of [...s.list].reverse()) s.piles[l.zone].push({ id: randomUUID(), print: l.print, owner: seat, zone: l.zone, up: false, x: 0, z: 0, turn: 0, damage: 0 })
    for (const l of Object.values(this.rules.loads)) if (l.shuffle) this.mix(seat, l.to)
    s.stats = this.rules.stats.map(q => q.initial)
    return { log: [], moved: [], shuffled: `${seat}/${this.rules.deck}` }
  }

  /** Carries out what a player asked for, or throws `Refused` without changing anything. */
  act(seat: number, c: Command): Outcome {
    const o: Outcome = { log: [], moved: [] }, s = this.seat(seat), say = (t: string) => { o.log.push(t) }, label = (key: string) => (key === HAND ? 'their hand' : `their ${this.zone(key).label}`)
    switch (c.do) {
      case 'draw': {
        const deck = s.piles[this.rules.deck], got = deck.slice(Math.max(0, deck.length - c.n)).reverse()
        if (!got.length) throw new Refused('There are no cards left to draw')
        this.move(got, HAND, (l, cards) => l.push(...cards), o); say(`draws ${many(got.length)}`)
        break
      }
      case 'shuffle': {
        const z = this.zone(c.zone); if (z.key !== HAND && s.piles[z.key].length < 2) break
        this.mix(seat, z.key); o.shuffled = `${seat}/${z.key}`; say(`shuffles ${label(z.key)}`)
        break
      }
      case 'pile': {
        this.zone(c.zone); const cards = this.mine(seat, c.ids); if (!cards.length) break
        const seen = cards.map(q => this.open(q)), from = new Set(cards.map(q => q.zone))
        this.move(cards, c.zone, (l, m) => l.splice(c.at === 'top' ? l.length : c.at === 'bottom' ? 0 : Math.min(c.at, l.length), 0, ...m), o)
        if (from.size > 1 || !from.has(c.zone)) {
          const where = from.size === 1 && !from.has(TABLE) ? ` from ${label([...from][0])}` : ''
          say(`moves ${this.names(cards, seen)}${where} to ${c.zone === this.rules.deck && typeof c.at === 'string' ? `the ${c.at} of ` : ''}${label(c.zone)}`)
        }
        break
      }
      case 'place': {
        const at = new Map(c.moves.map(m => [this.find(seat, m.id), m])); at.delete(undefined)
        const cards = [...at.keys()] as GameCard[]; if (!cards.length) break
        const fresh = cards.filter(q => q.zone !== TABLE), origin = fresh[0]?.zone ?? TABLE, seen = fresh.map(q => this.open(q)), turned = cards.filter(q => q.zone === TABLE && c.up !== undefined && q.up !== c.up)
        this.move(cards, TABLE, (l, m) => l.push(...m), o)
        for (const q of cards) { const m = at.get(q)!; q.x = Math.max(-EDGE_X, Math.min(EDGE_X, m.x)); q.z = Math.max(-EDGE_Z, Math.min(EDGE_Z, m.z)); q.up = c.up ?? q.up }
        if (fresh.length) say(`puts ${this.names(fresh, seen)} from ${label(origin)} on the table${fresh[0].up ? '' : ' face down'}`)
        else if (turned.length) say(`turns over ${this.names(turned, [])}`)
        break
      }
      case 'flip': {
        const cards = this.mine(seat, c.ids, TABLE); if (!cards.length) break
        const seen = cards.map(q => q.up)
        for (const q of cards) q.up = !q.up
        say(`turns ${this.names(cards, seen)} face ${cards[0].up ? 'up' : 'down'}`)
        break
      }
      case 'turn': for (const q of this.mine(seat, c.ids, TABLE)) q.turn = c.turn === 'next' ? (q.turn ? 0 : 1) : c.turn; break
      case 'damage': {
        const cards = this.mine(seat, c.ids, TABLE); if (!cards.length) break
        for (const q of cards) q.damage = Math.max(0, Math.min(999, q.damage + c.by))
        if (cards.length === 1) say(`: ${this.names(cards, [])} now has ${cards[0].damage * this.rules.step} ${this.rules.step > 1 ? 'damage' : 'on its counter'}`)
        break
      }
      case 'untap': { const t = this.data.table.filter(q => q.owner === seat && q.turn); for (const q of t) q.turn = 0; if (t.length) say('untaps everything'); break }
      case 'stat': {
        const r = this.rules.stats[c.index]; if (!r) throw new Refused('There is no such counter')
        s.stats[c.index] = Math.max(-9999, Math.min(9999, s.stats[c.index] + c.by)); say(`: ${r.label} is now ${s.stats[c.index]}`)
        break
      }
      case 'peek': {
        const q = this.mine(seat, [c.id], TABLE)[0]; if (!q || q.up) break
        if (!this.rules.peek) throw new Refused('This game does not allow looking at face-down cards')
        o.reply = { peek: q }; say('looks at one of their face-down cards')
        break
      }
      case 'browse': { const z = this.zone(c.zone); o.reply = { browse: z.key, cards: [...s.piles[z.key]] }; if (!z.owner) say(`looks through ${label(z.key)}`); break }
      case 'restart': { const r = this.restart(seat); r.log.push('starts again with the same deck'); return r }
    }
    return o
  }
}

/** The difference between two views, so an action does not send the whole table again. */
export function diff(old: TableView | null, now: TableView): Omit<StateMessage, 't' | 'moves' | 'shuffled'> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (!old) return { full: true, zones: now.zones, table: { set: now.table, order: now.table.map(c => c.id) } }
  const zones: StateMessage['zones'] = {}
  for (const k in now.zones) if (!same(old.zones[k], now.zones[k])) zones[k] = now.zones[k]
  for (const k in old.zones) if (!(k in now.zones)) zones[k] = null
  const before = new Map(old.table.map(c => [c.id, c])), order = now.table.map(c => c.id)
  return { full: false, zones, table: { set: now.table.filter(c => !same(before.get(c.id), c)), ...(same(old.table.map(c => c.id), order) ? {} : { order }) } }
}

/** Checks everything that arrives from a browser. Returns null for anything unexpected. */
export function parseCommand(m: Record<string, unknown>): Command | null {
  const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200
  const num = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most
  const whole = (v: unknown, most: number): v is number => num(v, most) && Number.isInteger(v)
  const ids = Array.isArray(m.ids) && m.ids.length <= 1000 && m.ids.every(str) ? m.ids as string[] : null
  switch (m.do) {
    case 'draw': return whole(m.n, 1000) && m.n > 0 ? { do: 'draw', n: m.n } : null
    case 'shuffle': case 'browse': return str(m.zone) ? { do: m.do, zone: m.zone } : null
    case 'pile': return ids && str(m.zone) && (m.at === 'top' || m.at === 'bottom' || (whole(m.at, 1000) && m.at >= 0)) ? { do: 'pile', ids, zone: m.zone, at: m.at } : null
    case 'place': {
      const ok = Array.isArray(m.moves) && m.moves.length <= 1000 && m.moves.every(q => q && str(q.id) && num(q.x, 100) && num(q.z, 100)) && (m.up === undefined || typeof m.up === 'boolean')
      return ok ? { do: 'place', moves: (m.moves as { id: string; x: number; z: number }[]).map(q => ({ id: q.id, x: q.x, z: q.z })), ...(m.up === undefined ? {} : { up: m.up as boolean }) } : null
    }
    case 'flip': return ids && { do: 'flip', ids }
    case 'turn': return ids && (m.turn === 'next' || (whole(m.turn, 3) && m.turn >= 0)) ? { do: 'turn', ids, turn: m.turn } : null
    case 'damage': return ids && whole(m.by, 999) ? { do: 'damage', ids, by: m.by } : null
    case 'stat': return whole(m.index, 100) && m.index >= 0 && whole(m.by, 9999) ? { do: 'stat', index: m.index, by: m.by } : null
    case 'peek': return str(m.id) ? { do: 'peek', id: m.id } : null
    case 'untap': case 'restart': return { do: m.do }
    default: return null
  }
}
