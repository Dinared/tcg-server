import { randomInt, randomUUID } from 'node:crypto'
import { COLORS, counterName } from '../shared/commands.ts'
import { field } from './cardDb.ts'
import type { Action } from '../shared/lackey/plugininfo.ts'
import { allOnTable, clockwise, seats as allSeats, tableTop } from '../shared/layout.ts'
import type { Arrow, Command, Point, Proposal, SeenCard, StateMessage, TableCard, TableInfo, TableView } from '../shared/messages.ts'
import { homeOf, homePlaces, kindOf, type Ours, slotOf } from '../shared/ours.ts'
import type { CardFront, CardView } from '../shared/types.ts'
import { HAND, parsePlace, placeId, SHARED, seatOf, sharedName, TABLE, type Zone, type ZoneSet } from '../shared/zones.ts'

/** A card as printed. Copied into the game, so an update of the plugin does not change a game that is going on. */
export interface Print { plugin: string; name: string; set: string; faces: string[]; fields: Record<string, string> }
export interface GameCard {
  id: string; print: number
  /** Whose card it is. It always goes back to the piles of this player. */
  owner: number
  /** Whose pile it is in, or who controls it on the table. */
  holder: number
  zone: string; up: boolean; x: number; z: number; turn: number
  counters: Record<string, number>; note: string; hover: boolean; still: boolean
  /** The card it is attached to. */
  on: string | null
  /** An earlier stage: it lies exactly under the card it is attached to. */
  under?: boolean
  /** Made during the game. Tokens are gone once they leave the table. */
  made: boolean
  /** What `tax` of our plugin counts. It stays with the card wherever that goes. */
  tax?: number
}
export interface SeatState { piles: Record<string, GameCard[]>; stats: number[]; list: { print: number; zone: string }[]; hidden: boolean; /** Gets no more turns, but stays at the table. */ out?: boolean; /** What `versus` of our plugin counts, by the seat it came from. */ damage?: Record<number, number> }
export interface GameData { prints: Print[]; seats: Record<number, SeatState>; shared: Record<string, GameCard[]>; table: GameCard[]; globals: number[]; turn: TableInfo['turn']; arrows: Arrow[] }
export interface Rules extends ZoneSet {
  version: 2
  stats: { label: string; initial: number }[]; globals: { label: string; initial: number }[]; phases: string[]; actions: Action[]; cardActions: Action[]; chat: string[]
  worth: Record<string, number>; peek: boolean; /** Cards may have their own backs. */ backs: boolean; ours: Ours | null
}
export const emptyGame = (): GameData => ({ prints: [], seats: {}, shared: {}, table: [], globals: [], turn: { n: 1, phase: 0, seat: null }, arrows: [] })

/** What an action did, before it is told to anyone. */
export interface Outcome {
  /** `{0}` stands for the name of the player in seat 0. */
  log: { text: string; sound?: string; /** The cards it names, which everybody may know. */ cards?: Print[] }[]
  moved: { card: GameCard; from: Origin; order: number }[]
  shuffled?: string
  /** Only for the player who asked. */
  reply?: { peek: GameCard } | { browse: string; cards: GameCard[]; part: boolean }
  /** Also only for them: which rows were full. */
  notes?: string[]
  /** For one player, or for everybody. */
  shown?: { to: number | null; from: string; cards: GameCard[]; brief?: true }
}
interface Origin { id: string; seat: number; zone: string; index: number; size: number }

const MOST_CARDS = 5000, SEATS = allSeats(10), PEEKS = 0.21
const many = (n: number) => (n === 1 ? 'a card' : `${n} cards`)
const clamp = (n: number, most: number) => Math.max(-most, Math.min(most, n))
const sum = (old: number, op: string, n: number) => clamp(Math.trunc(op === '=' ? n : op === '+' ? old + n : op === '-' ? old - n : old * n), 999_999)
const seatName = (n: number) => `\u0001${n}\u0001`
/** Puts names in the place of seat numbers. The marks around them cannot occur in card names or chat. */
export const withNames = (text: string, name: (seat: number) => string) => text.replace(/\u0001(\d+)\u0001/g, (_, n: string) => name(Number(n)))
export class Refused extends Error {}

/** The whole game. Nothing in here knows about connections; everything that leaves goes through `view` and `moves`. */
export class Game {
  readonly rules: Rules
  data: GameData
  constructor(rules: Rules, data: GameData = emptyGame()) {
    this.rules = rules; this.data = data
    for (const z of rules.zones) if (z.shared) data.shared[z.key] ??= []
    for (const s of Object.values(data.seats)) { s.damage ??= {}; for (const r of rules.stats.slice(s.stats.length)) s.stats.push(r.initial) }
    if (data.globals.length !== rules.globals.length) data.globals = rules.globals.map(g => g.initial)
    this.keepOn()
  }

  private zone(key: string): Zone { const z = this.rules.zones.find(q => q.key === key); if (!z) throw new Refused('There is no such zone'); return z }
  private seat(n: number): SeatState { const s = this.data.seats[n]; if (!s) throw new Refused('You are not at the table'); return s }
  get seats() { return Object.keys(this.data.seats).map(Number) }
  /** Goes back to a saved game. Players who have come since start empty, and the cards of those who left are taken away. */
  replace(data: GameData, seats: number[]) {
    this.data = new Game(this.rules, data).data
    for (const s of this.seats) if (!seats.includes(s)) this.leave(s)
    for (const s of seats) if (!this.data.seats[s]) this.sit(s)
  }
  sit(seat: number) {
    this.data.seats[seat] = { piles: Object.fromEntries(this.rules.zones.filter(z => !z.shared).map(z => [z.key, []])), stats: this.rules.stats.map(s => s.initial), list: [], hidden: false, damage: {} }
  }
  leave(seat: number) {
    this.remove(seat); delete this.data.seats[seat]; for (const s of Object.values(this.data.seats)) delete s.damage?.[seat]
    // Cards of others that this player held go back to their owners.
    const back = this.data.table.filter(c => c.holder === seat); for (const c of back) c.holder = c.owner; for (const c of back) this.arrange(c)
    if (this.data.turn.seat === seat) this.data.turn.seat = null
    this.data.arrows = this.data.arrows.filter(a => a.seat !== seat); this.tidy(); this.keepOn()
  }
  /** Takes every card of a player out of the game, wherever it is. */
  private remove(owner: number) {
    const rest = (l: GameCard[]) => l.filter(c => c.owner !== owner)
    this.data.table = rest(this.data.table); this.data.shared = Object.fromEntries(Object.entries(this.data.shared).map(([k, l]) => [k, rest(l)]))
    for (const s of Object.values(this.data.seats)) for (const k in s.piles) s.piles[k] = rest(s.piles[k])
    this.loose()
  }
  private pile(seat: number, zone: string): GameCard[] { return seat === SHARED ? this.data.shared[zone] : this.seat(seat).piles[zone] }
  /** Every pile there is: whose, which zone, and the cards. */
  private piles(): [number, Zone, GameCard[]][] {
    return this.rules.zones.flatMap((z): [number, Zone, GameCard[]][] => (z.shared ? [[SHARED, z, this.data.shared[z.key]]] : this.seats.map(s => [s, z, this.data.seats[s].piles[z.key]])))
  }
  cards(): GameCard[] { return [...this.data.table, ...this.piles().flatMap(p => p[2])] }

  // ---- What each player may see. `viewer` is null for spectators.
  private seesZone = (viewer: number | null, seat: number, zone: Zone) => (zone.others || (zone.owner && viewer !== null && (seat === SHARED || viewer === seat)))
    && !(viewer === seat && !zone.owner)
  private isPublic = (z: Zone) => z.owner && z.others
  sees(viewer: number | null, c: GameCard): boolean {
    if (c.zone !== TABLE) return this.seesZone(viewer, c.holder, this.zone(c.zone))
    return c.up && (!this.data.seats[c.holder]?.hidden || viewer === c.holder)
  }
  /** Everyone sees this card right now. */
  private open(c: GameCard) { return c.zone === TABLE ? this.sees(null, c) : this.isPublic(this.zone(c.zone)) }

  /** Piles that our plugin adds for cards in play, such as a stadium. */
  private inPlay = (z: Zone) => z.shared && this.isPublic(z) && !!this.rules.ours?.shared.some(s => z.key === `*${s.label}`)
  /** Every card that lies face up in play, by its name. */
  faceUp(): Map<string, GameCard> { return new Map([...this.data.table.filter(c => c.up), ...this.piles().flatMap(([, z, l]) => (this.inPlay(z) ? l : []))].map(c => [c.id, c])) }

  /** `front` is told which cards lie face up in play. */
  view(viewer: number | null, front: (p: Print, inPlay: boolean) => CardFront, back: (p: Print) => string | null = () => null): TableView {
    const zones: TableView['zones'] = {}
    for (const [seat, z, pile] of this.piles()) zones[`${seat}/${z.key}`] = this.seesZone(viewer, seat, z) ? pile.map((c): SeenCard => ({ id: c.id, front: front(this.data.prints[c.print], this.inPlay(z)), ...(z.shared ? { owner: c.owner } : {}), ...(c.tax === undefined ? {} : { tax: c.tax }) })) : pile.length
    const table = this.data.table.map((c): TableCard => {
      const up = this.sees(viewer, c), print = this.data.prints[c.print], own = !up && this.rules.backs && print.faces.length > 1 ? back(print) : null
      return {
        id: c.id, owner: c.owner, holder: c.holder, up, x: c.x, z: c.z, turn: c.turn, front: up ? front(print, true) : null,
        ...(Object.keys(c.counters).length ? { counters: { ...c.counters } } : {}), ...(c.note ? { note: c.note } : {}), ...(c.hover ? { hover: true } : {}), ...(c.still ? { still: true } : {}), ...(c.on ? { on: c.on } : {}), ...(c.under ? { under: true } : {}), ...(up && this.isToken(c) ? { token: true } : {}), ...(own ? { back: own } : {}), ...(up && c.tax !== undefined ? { tax: c.tax } : {}),
      }
    })
    return { zones, table }
  }
  info(): TableInfo { return { turn: this.data.turn, globals: this.data.globals, arrows: this.data.arrows, hidden: this.seats.filter(s => this.data.seats[s].hidden), out: this.seats.filter(s => this.data.seats[s].out) } }
  /** Tells a viewer which card went where, in the names that viewer knows the cards by. */
  moves(viewer: number | null, o: Outcome): StateMessage['moves'] {
    return o.moved.map(({ card, from, order }) => {
      const name = (id: string, seat: number, zone: string, index: number, size: number) => {
        if (zone === TABLE || this.seesZone(viewer, seat, this.zone(zone))) return id
        // Which card of a hand was played, or where a new one was put, is nobody's business.
        return placeId(seat, zone, zone === HAND ? Math.max(0, size - 1 - order) : index)
      }
      const pile = card.zone === TABLE ? [] : this.pile(card.holder, card.zone)
      return [name(from.id, from.seat, from.zone, from.index, from.size), name(card.id, card.holder, card.zone, pile.indexOf(card), pile.length)]
    })
  }

  // ---- Finding and moving cards.
  /** A card this player holds, or one in a shared zone. */
  private find(seat: number, id: string): GameCard | undefined {
    const at = parsePlace(id), own = this.seat(seat)
    if (at) return at.seat === seat ? own.piles[at.zone]?.[at.index] : at.seat === SHARED && Object.hasOwn(this.data.shared, at.zone) ? this.data.shared[at.zone][at.index] : undefined
    return this.data.table.find(c => c.id === id && c.holder === seat) ?? [...Object.values(own.piles), ...Object.values(this.data.shared)].flat().find(c => c.id === id)
  }
  private mine(seat: number, ids: string[], where?: string): GameCard[] {
    const got = [...new Set(ids.flatMap(id => this.find(seat, id) ?? []))]
    return where ? got.filter(c => c.zone === where) : got
  }
  private lying(ids: string[]) { return this.data.table.filter(c => ids.includes(c.id)) }
  private list(c: GameCard) { return c.zone === TABLE ? this.data.table : this.pile(c.holder, c.zone) }
  private isToken(c: GameCard) { const p = this.data.prints[c.print]; return c.made && (/token|emblem|marker|counter/i.test(field(p, 'type')) || /^tokens$/i.test(p.set) || !p.faces.length) }
  /** Cards that nothing holds on to any more: attachments of cards that left, and arrows to them. */
  private loose() {
    const here = new Set(this.data.table.map(c => c.id)), lost = (p: Point) => 'id' in p && !here.has(p.id)
    for (const c of this.data.table) if (c.on && !here.has(c.on)) { c.on = null; c.under = false }
    this.data.arrows = this.data.arrows.filter(a => !lost(a.from) && !lost(a.to))
  }
  private move(cards: GameCard[], to: string, into: (list: GameCard[], cards: GameCard[]) => void, o: Outcome, holder: (c: GameCard) => number) {
    const from = cards.map((c): Origin => { const l = this.list(c); return { id: c.id, seat: c.holder, zone: c.zone, index: l.indexOf(c), size: l.length } })
    for (const c of cards) { const l = this.list(c); l.splice(l.indexOf(c), 1) }
    const target = to === TABLE ? null : this.zone(to), groups = new Map<number, GameCard[]>()
    cards.forEach((c, i) => {
      const seat = holder(c), inside = c.zone === to && c.holder === seat
      if (target && c.zone === TABLE && this.isToken(c)) return
      c.zone = to; c.holder = seat
      if (target) {
        Object.assign(c, { turn: 0, counters: {}, note: '', hover: false, still: false, on: null, under: false, up: false })
        // A new name in every zone that somebody cannot see into: whoever saw this card before cannot recognise it later.
        if (!inside && !this.isPublic(target)) c.id = randomUUID()
      }
      const g = groups.get(seat) ?? []; groups.set(seat, [...g, c]); o.moved.push({ card: c, from: from[i], order: g.length })
    })
    if (target) for (const [seat, g] of groups) into(this.pile(seat, to), g); else into(this.data.table, cards)
    if (target) this.loose()
  }
  /** Where a card goes when it leaves the table or changes zones: home, unless it only moves inside a pile. */
  private home = (to: string) => (c: GameCard) => (seatOf(to, 0) === SHARED ? SHARED : c.zone === to ? c.holder : c.owner)
  private mix(seat: number, zone: string) {
    const l = this.pile(seat, zone)
    for (let i = l.length - 1; i > 0; i--) { const j = randomInt(i + 1); [l[i], l[j]] = [l[j], l[i]] }
    // Everybody sees where cards of an open pile end up, so those may keep their names.
    if (!this.isPublic(this.zone(zone))) for (const c of l) c.id = randomUUID()
  }
  private top() { return tableTop(this.seats, this.rules.zones) }
  /** Brings in cards that lie past the edge, themselves or with what is attached to them: from games saved when that was possible, or because the table got smaller. */
  private keepOn() {
    const top = this.top()
    for (const c of this.data.table.filter(q => !q.on)) { const [p] = allOnTable(top, [c, ...this.below(c, c)]); if (p.x !== c.x || p.z !== c.z) { Object.assign(c, p); this.arrange(c) } }
  }
  /** The cards attached to a host, from the one right under it to the lowest. */
  private attached(host: GameCard) { const all = this.data.table.filter(c => c.on === host.id).reverse(); return [...all.filter(c => c.under), ...all.filter(c => !c.under)] }
  /** Where they lie when the host lies at `p`: the top of each one shows. */
  private below(host: GameCard, p: { x: number; z: number }) {
    const on = this.attached(host), k = SEATS[host.holder]?.yaw ? -1 : 1
    // Many attached cards move closer together, so they do not reach the other side of the table.
    const peek = this.rules.ours?.peek ?? PEEKS, stages = on.filter(c => c.under).length, step = Math.min(peek, peek * 4 / Math.max(1, on.length - stages))
    return on.map((_, i) => ({ x: p.x, z: p.z - k * step * Math.max(0, i + 1 - stages) }))
  }
  /** Lays attached cards under their host. At the edge the host makes room for them. */
  private arrange(host: GameCard) {
    const t = this.data.table, on = this.attached(host)
    if (!on.length) return
    const at = allOnTable(this.top(), [host, ...this.below(host, host)]); [host, ...on].forEach((c, i) => Object.assign(c, at[i]))
    // The first one under the host is the last one before it in the list.
    const rest = t.filter(c => c.on !== host.id); rest.splice(rest.indexOf(host), 0, ...[...on].reverse())
    this.data.table = rest
  }
  /** Hands place, counters, note and everything attached on to another card. */
  private pass(from: GameCard, to: GameCard) {
    for (const a of this.data.table) if (a.on === from.id && a !== to) a.on = to.id
    Object.assign(to, { x: from.x, z: from.z, turn: 0, on: null, under: false, counters: { ...from.counters }, note: from.note, hover: from.hover, still: from.still }); Object.assign(from, { counters: {}, note: '', turn: 0, hover: false, still: false })
  }
  private root(c: GameCard): GameCard { const h = c.on && this.data.table.find(q => q.id === c.on); return h ? h : c }
  private names(cards: GameCard[], seen: boolean[] = []) { return cards.length === 1 && (seen[0] || this.open(cards[0])) ? this.tell(cards[0]) : many(cards.length) }
  /** The name of a card, for the log. The next line that is written knows which cards it names. */
  private tell(c: GameCard) { const p = this.data.prints[c.print]; this.told.push(p); return p.name }
  private told: Print[] = []
  private line(text: string, sound?: string): Outcome['log'][number] { const cards = this.told.splice(0); return { text, ...(sound ? { sound } : {}), ...(cards.length ? { cards } : {}) } }
  private sound(cards: GameCard[], otherwise: string) { const p = cards.length === 1 && this.open(cards[0]) ? field(this.data.prints[cards[0].print], 'sound') : ''; return p || otherwise }
  /** Lays cards down, all of them on the table and with room for what is attached to them. */
  private put(cards: GameCard[], at: ({ x: number; z: number } | undefined)[]) {
    const spots = cards.map((c, i) => at[i] ?? at[0] ?? { x: SEATS[c.holder]?.x ?? 0, z: SEATS[c.holder]?.z ?? 0 }), to = allOnTable(this.top(), [...spots, ...cards.flatMap((c, i) => this.below(c, spots[i]))])
    cards.forEach((c, i) => Object.assign(c, to[i]))
  }

  /** Where cards go that were put on the table without choosing a place: to the one for their kind, if they have one, or else to `spots`.
   *  Whoever moves a hidden card does not know its kind. Where others see only the back, the place would tell them. */
  private homes(seat: number, cards: GameCard[], up: boolean | undefined, spots: ({ x: number; z: number } | undefined)[], o: Outcome) {
    const { ours } = this.rules, rest = cards.map((_, i) => spots[i] ?? spots[0]); if (!ours || !up || this.seat(seat).hidden) return rest
    const front = (c: GameCard): CardFront => { const p = this.data.prints[c.print]; return { url: '', name: p.name, text: '', ...kindOf(ours, p.fields) } }
    const views = this.data.table.filter(c => !cards.includes(c)).map((c, index): CardView => ({ ...c, index, faceUp: c.up, front: c.up ? front(c) : null, back: null }))
    const known = cards.map(c => ({ id: c.id, front: front(c) })), avoid = rest.filter((p, i) => p && !homeOf(ours, known[i])) as { x: number; z: number }[]
    const homes = homePlaces({ ours, views, me: seat, seat: SEATS[seat] }, known, avoid); o.notes = [...new Set(homes.flatMap(h => h?.full ?? []))]
    return homes.map((h, i) => h?.card ?? rest[i])
  }

  /** Forgets printings no card uses any more. */
  private tidy() {
    const used = new Map<number, number>(), prints: Print[] = [], keep = (n: number) => { let k = used.get(n); if (k === undefined) { used.set(n, k = prints.length); prints.push(this.data.prints[n]) } return k }
    for (const c of this.cards()) c.print = keep(c.print)
    for (const s of Object.values(this.data.seats)) for (const l of s.list) l.print = keep(l.print)
    this.data.prints = prints
  }
  private create(seat: number, print: number, zone: string, made: boolean): GameCard {
    return { id: randomUUID(), print, owner: seat, holder: seatOf(zone, seat), zone, up: false, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, made }
  }
  /** Replaces all cards of a player by a new deck. */
  load(seat: number, cards: { print: Print; zone: string }[]): Outcome {
    const s = this.seat(seat), index = new Map<string, number>()
    s.list = cards.map(c => { const k = `${c.print.plugin}\t${c.print.name}\t${c.print.set}\t${c.print.faces}`; let n = index.get(k); if (n === undefined) { index.set(k, n = this.data.prints.length); this.data.prints.push(c.print) } return { print: n, zone: c.zone } })
    const o = this.restart(seat); this.tidy(); return o
  }
  private restart(seat: number): Outcome {
    const s = this.seat(seat); if (!s.list.length) throw new Refused('Load a deck first')
    this.remove(seat); s.hidden = false
    // The first card of a list lies on top, which is the end of a pile.
    for (const l of [...s.list].reverse()) this.pile(seatOf(l.zone, seat), l.zone).push(this.create(seat, l.print, l.zone, false))
    for (const l of Object.values(this.rules.loads)) if (l.shuffle) this.mix(seatOf(l.to, seat), l.to)
    s.stats = this.rules.stats.map(q => q.initial); s.damage = {}
    return { log: [], moved: [], shuffled: `${seat}/${this.rules.deck}` }
  }
  /** Cards from outside the deck, such as a booster pack. They are gone when the player starts again. */
  add(seat: number, prints: Print[], zone: string, text: string): Outcome {
    this.seat(seat); const z = this.zone(zone), to = seatOf(zone, seat), pile = this.pile(to, zone); if (this.cards().filter(c => c.owner === seat).length + prints.length > 3000) throw new Refused('You have too many cards')
    for (const p of prints) pile.push(this.create(seat, this.data.prints.push(p) - 1, zone, false))
    return { log: [{ text: `${text}: ${prints.length} cards to ${z.shared ? sharedName(z) : zone === HAND ? 'their hand' : `their ${z.label}`}`, sound: 'shuffle' }], moved: [] }
  }
  /** Puts new cards on the table, such as tokens. */
  spawn(seat: number, print: Print, at: { x: number; z: number }[]): Outcome {
    this.seat(seat); if (this.data.table.length + at.length > 1000) throw new Refused('The table is full')
    let n = this.data.prints.findIndex(p => p.name === print.name && p.set === print.set && p.faces.join() === print.faces.join()); if (n < 0) n = this.data.prints.push(print) - 1
    const cards = at.map(() => { const c = this.create(seat, n, TABLE, true); c.up = true; return c })
    this.put(cards, at); this.data.table.push(...cards); this.told = []
    // They are all the same card, so several have a name too, but not while the others see only backs.
    const what = this.open(cards[0]) ? `${cards.length > 1 ? `${cards.length} × ` : ''}${this.tell(cards[0])}` : many(cards.length)
    return { log: [this.line(`makes ${what}`, 'spawncard')], moved: [] }
  }
  /** Something for everybody, once all have agreed. */
  carryOut(what: Exclude<Proposal, 'load'>): Outcome {
    const o: Outcome = { log: [], moved: [] }, say = (text: string, sound?: string) => { o.log.push({ text, sound }) }
    if (what === 'swap-clockwise' || what === 'swap-counterclockwise') {
      const ring = clockwise(this.seats); if (what === 'swap-counterclockwise') ring.reverse()
      const hands = ring.map(s => [...this.data.seats[s].piles[HAND]]), next = new Map(ring.map((s, i) => [s, ring[(i + 1) % ring.length]]))
      this.move(hands.flat(), HAND, (l, c) => l.push(...c), o, c => next.get(c.holder)!)
      say('All hands go one player further'); return o
    }
    if (what === 'shuffle-all') { for (const s of this.seats) this.mix(s, this.rules.deck); o.shuffled = `*/${this.rules.deck}`; say('All decks are shuffled', 'shuffle'); return o }
    if (what === 'clear-table') { this.data.table = []; this.data.arrows = []; say('The table is cleared', 'cardclear'); return o }
    for (const s of this.seats) { delete this.data.seats[s].out; if (this.data.seats[s].list.length) this.restart(s) }
    Object.assign(this.data, { turn: { n: 1, phase: 0, seat: null }, globals: this.rules.globals.map(g => g.initial), arrows: [] })
    o.shuffled = `*/${this.rules.deck}`; say('A new game begins', 'shuffle'); return o
  }

  /** What counters such as Poison add to the cards in their slot before the next turn. Whatever follows from it is up to the players. */
  private between(o: Outcome) {
    const { ours, worth, cardActions } = this.rules, all = Object.entries(ours?.counters ?? {}).flatMap(([color, { between }]) => (between ? [{ color, ...between }] : [])); if (!ours || !all.length) return
    for (const q of this.data.table) {
      if (!q.up || q.on || this.data.seats[q.holder]?.out) continue
      const slot = slotOf({ ours, me: q.holder, seat: SEATS[q.holder] }, q), due = all.filter(b => b.in === slot && q.counters[b.color]); if (!due.length) continue
      for (const b of due) q.counters[b.counter] = Math.min(9999, (q.counters[b.counter] ?? 0) + b.amount / (worth[b.counter] ?? 1))
      const now = [...new Set(due.map(b => b.counter))].map(k => `${counterName(cardActions, k)} ${q.counters[k] * (worth[k] ?? 1)}`).join(' and ')
      o.log.push(this.line(`: between turns, ${this.names([q])} of ${seatName(q.holder)} takes ${due.map(b => `${b.amount} from ${counterName(cardActions, b.color)}`).join(' and ')} and now has ${now}`, 'pop'))
    }
  }

  /** Whose turn comes after (1) or before (-1) that of a seat, among the players still in. Null when everybody is out. */
  private nextSeat(from: number, step: number): number | null {
    const ring = clockwise(this.seats), at = ring.indexOf(from), n = ring.length
    return ring.map((_, i) => ring[(at + step * (i + 1) + n * 2) % n]).find(s => !this.data.seats[s].out) ?? null
  }

  /** Carries out what a player asked for, or throws `Refused` without changing anything. */
  act(seat: number, c: Command): Outcome {
    const o: Outcome = { log: [], moved: [] }, s = this.seat(seat), d = this.data, say = (text: string, sound?: string) => { o.log.push(this.line(text, sound)) }; this.told = []
    const label = (key: string) => (key === HAND ? 'their hand' : this.zone(key).shared ? `the ${sharedName(this.zone(key))}` : `their ${this.zone(key).label}`), pileOf = (key: string) => { this.zone(key); return this.pile(seatOf(key, seat), key) }
    /** Every place these cards are in now. Where a card comes from is no secret: `moves` tells it to everybody. */
    const places = (cards: GameCard[]) => [...new Set(cards.map(q => (q.zone === TABLE ? 'the table' : label(q.zone))))].join(' and ')
    /** While a player hides their cards the others see only backs, so nothing said to everybody may tell which side is up. */
    const side = (up: boolean, down: string) => (up || s.hidden ? '' : down)
    const need = (cards: GameCard[]) => { if (!cards.length) throw new Refused('Those are not your cards'); return cards }
    const laid = (ids: string[]) => { const cards = need(this.mine(seat, ids)).filter(q => q.zone === TABLE); if (!cards.length) throw new Refused('The cards have to be on the table for that'); return cards }
    const draw = (n: number) => {
      const deck = s.piles[this.rules.deck], got = deck.slice(Math.max(0, deck.length - n)).reverse()
      if (!got.length) throw new Refused('There are no cards left to draw')
      this.move(got, HAND, (l, cards) => l.push(...cards), o, () => seat); say(`draws ${many(got.length)}`, 'draw')
    }
    /** Tells everybody which cards are moving. Reordering inside a pile stays private. */
    const reveal = (cards: GameCard[], from: string) => { o.shown = { to: null, from, cards: [...cards], brief: true }; return `${cards.slice(0, 12).map(q => this.tell(q)).join(', ')}${cards.length > 12 ? ` and ${cards.length - 12} more` : ''}` }
    switch (c.do) {
      case 'draw': draw(c.n); break
      case 'fill': { const n = c.n - s.piles[HAND].length; if (n > 0) draw(n); break }
      case 'shuffle': {
        const l = pileOf(c.zone); if (c.zone !== HAND && l.length < 2) break
        this.mix(seatOf(c.zone, seat), c.zone); o.shuffled = `${seatOf(c.zone, seat)}/${c.zone}`; say(`shuffles ${label(c.zone)}`, 'shuffle')
        break
      }
      case 'pile': {
        this.zone(c.zone); let cards = this.mine(seat, c.ids); if (!cards.length) break
        if (c.all) cards = [...new Set(cards.flatMap(q => [q, ...(q.zone === TABLE ? d.table.filter(a => a.on === q.id) : [])]))]
        if (c.mine) {
          const stay = cards.filter(q => (q.zone === TABLE && this.isToken(q)) || ![seat, SHARED].includes(this.home(c.zone)(q)))
          // Said to everybody: whoever tries this with a hidden card learns something about it.
          if (stay.length) say(`leaves ${this.names(stay)} in place, because tokens and cards of others do not go to ${label(c.zone)}`)
          cards = cards.filter(q => !stay.includes(q)); if (!cards.length) break
        }
        const seen = cards.map(q => this.open(q)), from = new Set(cards.map(q => q.zone)), names = c.reveal && !from.has(c.zone) ? reveal(cards, places(cards)) : ''
        this.move(cards, c.zone, (l, m) => l.splice(c.at === 'top' ? l.length : c.at === 'bottom' ? 0 : Math.min(c.at, l.length), 0, ...m), o, this.home(c.zone))
        if (from.size > 1 || !from.has(c.zone)) {
          const where = from.size === 1 && !from.has(TABLE) ? ` from ${label([...from][0])}` : ''
          say(`${names ? `reveals and moves ${names}` : `moves ${this.names(cards, seen)}`}${where} to ${c.zone === this.rules.deck && typeof c.at === 'string' ? `the ${c.at} of ` : ''}${label(c.zone)}`, 'pop')
        }
        break
      }
      case 'transfer': {
        const l = pileOf(c.from); if (c.to !== TABLE) this.zone(c.to)
        if (!l.length) throw new Refused(`There are no cards in ${label(c.from).replace('their', 'your')}`)
        // One after the other, as by hand: of three cards moved to the discard pile, the first one ends lowest.
        const n = Math.min(c.n ?? 1, l.length), rest = [...l], cards = Array.from({ length: n }, () => rest.splice(c.pick === 'top' ? rest.length - 1 : c.pick === 'bottom' ? 0 : randomInt(rest.length), 1)[0])
        const seen = cards.map(q => this.open(q)), which = c.pick === 'top' ? (n > 1 ? 'the top of ' : '') : c.pick === 'bottom' ? 'the bottom of ' : n > 1 ? 'random places in ' : 'a random place in ', names = c.reveal && c.to !== c.from ? reveal(cards, label(c.from)) : ''
        if (c.to === TABLE) { this.move(cards, TABLE, (t, m) => t.push(...m), o, () => seat); this.put(cards, this.homes(seat, cards, c.up, c.spots ?? [], o)); for (const q of cards) q.up = c.up } else this.move(cards, c.to, (t, m) => (c.at === 'top' ? t.push(...m) : t.unshift(...[...m].reverse())), o, this.home(c.to))
        say(`${names ? `reveals and moves ${names}` : `moves ${this.names(cards, seen)}`} from ${which}${label(c.from)} to ${c.to === TABLE ? `the table${side(c.up, ', face down')}` : `${c.to === this.rules.deck || c.to === c.from ? `the ${c.at} of ` : ''}${label(c.to)}`}`, this.sound(cards, 'pop'))
        break
      }
      case 'hand': {
        const z = this.zone(c.to), cards = [...s.piles[HAND]], n = cards.length === 1 ? '1 card' : `${cards.length} cards`; if (!cards.length) throw new Refused('There are no cards in your hand')
        // Where others see the cards, their order would tell which ones were drawn last.
        if (z.others) for (let i = cards.length - 1; i > 0; i--) { const j = randomInt(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]] }
        this.move(cards, z.key, (l, m) => l.splice(c.at === 'bottom' ? 0 : l.length, 0, ...m), o, this.home(z.key))
        if (c.at !== 'shuffle') { say(`moves their whole hand (${n}) to ${z.key === this.rules.deck ? `the ${c.at} of ` : ''}${label(z.key)}`, 'pop'); break }
        for (const to of new Set([seatOf(z.key, seat), ...o.moved.map(m => m.card.holder)])) {
          this.mix(to, z.key); if (this.isPublic(z)) continue
          // Nobody may learn where the cards ended up, so they are said to be the ones now on top.
          const l = this.pile(to, z.key); o.moved.filter(m => m.card.holder === to).forEach((m, i) => { m.card = l[l.length - 1 - i] })
        }
        o.shuffled = `${seatOf(z.key, seat)}/${z.key}`; say(`shuffles their whole hand (${n}) into ${label(z.key)}`, 'shuffle')
        break
      }
      case 'place': {
        const at = new Map(c.moves.map(m => [this.find(seat, m.id), m])); at.delete(undefined)
        let cards = [...at.keys()] as GameCard[]; if (!cards.length) break
        const fresh = cards.filter(q => q.zone !== TABLE), origin = places(fresh), seen = fresh.map(q => this.open(q)), turned = cards.filter(q => q.zone === TABLE && c.up !== undefined && q.up !== c.up), names = c.reveal && fresh.length ? reveal(fresh, origin) : ''
        // Dragged away from its host, a card comes off; moved together with it, it stays.
        for (const q of cards) if (q.on && !cards.some(h => h.id === q.on)) { q.on = null; q.under = false }
        cards = cards.filter(q => !q.on)
        this.move(cards, TABLE, (l, m) => l.push(...m), o, () => seat)
        const to = cards.map(q => at.get(q)); this.put(cards, c.home ? this.homes(seat, cards, c.up, to, o) : to); for (const q of cards) q.up = c.up ?? q.up
        for (const q of cards) if (!q.on) this.arrange(q)
        if (fresh.length) say(`${names ? `reveals and puts ${names}` : `puts ${this.names(fresh, seen)}`} from ${origin} on the table${side(fresh[0].up, ' face down')}`, this.sound(fresh, 'pop'))
        else if (turned.length) say(`turns over ${this.names(turned)}`, 'cardflip')
        break
      }
      case 'flip': {
        const cards = this.mine(seat, c.ids, TABLE); if (!cards.length) break
        const seen = cards.map(q => this.open(q))
        for (const q of cards) q.up = !q.up
        say(`turns ${this.names(cards, seen)} ${s.hidden ? 'over' : cards.some(q => q.up !== cards[0].up) ? 'over, some of them face up' : cards[0].up ? 'face up' : 'face down'}`, 'cardflip')
        break
      }
      case 'turn': { const cards = this.mine(seat, c.ids, TABLE); for (const q of cards) q.turn = c.turn === 'next' ? (q.turn ? 0 : 1) : c.turn; break }
      case 'all': { const t = d.table.filter(q => q.holder === seat && !q.still && !q.on && q.turn !== c.turn); for (const q of t) q.turn = c.turn; if (t.length) say(c.turn ? 'turns all their cards' : 'untaps everything', 'cardrotate'); break }
      case 'counter': {
        const cards = laid(c.ids), worth = this.rules.worth[c.color] ?? 1
        for (const q of cards) { const n = Math.max(0, Math.min(9999, c.set ?? (q.counters[c.color] ?? 0) + (c.by ?? 0))); if (n) q.counters[c.color] = n; else delete q.counters[c.color] }
        if (cards.length === 1) say(`: ${this.names(cards)} now has ${counterName(this.rules.cardActions, c.color)} ${(cards[0].counters[c.color] ?? 0) * worth}`, 'pop')
        break
      }
      case 'tax': {
        const t = this.rules.ours?.tax; if (!t) throw new Refused('There is no such counter')
        // Elsewhere the log would tell which card it is.
        const cards = need(this.mine(seat, c.ids)).filter(q => this.open(q)); if (!cards.length) throw new Refused('Everybody has to see the card for that')
        for (const q of cards) { const old = q.tax ?? 0; q.tax = Math.max(0, Math.min(9999, old + c.by)); if (q.tax !== old) say(`: ${t.label} of ${this.names([q])} is now ${q.tax}`, 'pop') }
        break
      }
      case 'note': { const cards = laid(c.ids); for (const q of cards) q.note = c.text; say(c.text ? `writes "${c.text}" on ${this.names(cards)}` : `removes the note from ${this.names(cards)}`, 'cardedit'); break }
      case 'mark': { const cards = laid(c.ids), on = c.on ?? !cards[0][c.what]; for (const q of cards) q[c.what] = on; if (c.what === 'still') say(on ? `keeps ${this.names(cards)} as it is when all cards turn` : `lets ${this.names(cards)} turn with the others`); break }
      case 'clear': { const cards = laid(c.ids); for (const q of cards) Object.assign(q, { counters: {}, note: '', turn: 0, hover: false, still: false }); say(`clears ${this.names(cards)}`, 'cardclear'); break }
      case 'clone': {
        const cards = laid(c.ids).filter(q => q.up); if (!cards.length) throw new Refused('Only cards lying face up can be copied')
        if (d.table.length + cards.length > 1000) throw new Refused('The table is full')
        const made = cards.map(q => Object.assign(this.create(seat, q.print, TABLE, true), { up: q.up, counters: { ...q.counters }, note: q.note }))
        this.put(made, c.at); d.table.push(...made); say(`makes a copy of ${this.names(cards)}`, 'spawncard')
        break
      }
      case 'control': {
        const cards = this.lying(c.ids).filter(q => q.holder !== seat); if (!cards.length) break
        const from = [...new Set(cards.map(q => q.holder))].map(seatName).join(' and '), name = this.names(cards)
        for (const q of cards) q.holder = seat
        // What is attached to them now lies towards the new side of the table.
        for (const q of cards) this.arrange(q)
        say(`takes control of ${name} from ${from}`)
        break
      }
      case 'attach': {
        const cards = c.to === null ? laid(c.ids) : need(this.mine(seat, c.ids))
        if (c.to === null) { const hosts = cards.map(q => this.root(q)); for (const q of cards) { q.on = null; q.under = false; this.put([q], [{ x: q.x + 0.35, z: q.z }]) } for (const h of hosts) this.arrange(h); break }
        const to = d.table.find(q => q.id === c.to); if (!to) break
        const host = this.root(to), own = cards.filter(q => q !== host); if (!own.length) break
        const fresh = own.filter(q => q.zone !== TABLE); if (fresh.length) { this.move(fresh, TABLE, (l, m) => l.push(...m), o, () => seat); for (const q of fresh) q.up = true }
        // Whatever hangs on a card that gets attached moves along to the new host.
        for (const q of own) { for (const a of d.table) if (a.on === q.id) { a.on = host.id; a.under = false } q.on = host.id; q.under = false; q.turn = 0 }
        d.table = [...own, ...d.table.filter(q => !own.includes(q))]
        this.arrange(host); say(`attaches ${this.names(own)} to ${this.names([host])}`, 'pop')
        break
      }
      case 'evolve': {
        const card = need(this.mine(seat, [c.id]))[0], to = d.table.find(q => q.id === c.on); if (!to) break
        const host = this.root(to); if (host.holder !== seat) throw new Refused('That is not your card'); if (host === card) break
        const before = this.names([host]); if (card.zone !== TABLE) this.move([card], TABLE, (l, m) => l.push(...m), o, () => seat)
        this.pass(host, card); card.up = true; for (const k of this.rules.ours?.conditions ?? []) delete card.counters[k]
        Object.assign(host, { on: card.id, under: true })
        // The stage just covered comes first below the new one.
        d.table = [...d.table.filter(q => q !== host && q !== card), host, card]; this.arrange(card); say(`puts ${this.names([card])} on ${before}`, this.sound([card], 'pop'))
        break
      }
      case 'devolve': {
        const card = this.root(laid([c.id])[0]), below = d.table.filter(q => q.on === card.id && q.under).at(-1); if (!below) throw new Refused('There is no earlier stage under it')
        const name = this.names([card]), up = this.open(card); Object.assign(below, { on: null, under: false }); this.pass(card, below)
        this.move([card], HAND, (l, m) => l.push(...m), o, this.home(HAND)); this.arrange(below); say(`takes ${up ? name : 'a card'} off ${this.names([below])}`, 'pop')
        break
      }
      case 'stat': {
        const who = c.seat ?? seat, r = this.rules.stats[c.index], t = d.seats[who]; if (!r || !t) throw new Refused('There is no such counter')
        const old = t.stats[c.index]; t.stats[c.index] = sum(old, c.op, c.n)
        say(who === seat ? `: ${r.label} is now ${t.stats[c.index]}` : `sets ${r.label} of ${seatName(who)} to ${t.stats[c.index]}`, t.stats[c.index] < old ? 'playerstatminus' : 'playerstatplus')
        break
      }
      case 'damage': {
        const v = this.rules.ours?.versus, who = c.seat ?? seat, t = d.seats[who]; if (!v || !t || !d.seats[c.from]) throw new Refused('There is no such counter')
        const list = t.damage ??= {}, old = list[c.from] ?? 0, now = Math.max(0, Math.min(9999, old + c.by)), i = this.rules.stats.findIndex(q => q.label === v.stat); if (now === old) break
        if (now) list[c.from] = now; else delete list[c.from]
        if (i >= 0) t.stats[i] -= now - old
        say(`${who === seat ? '' : `sets for ${seatName(who)}`}: ${v.label.toLowerCase()} from ${seatName(c.from)} is now ${now} of ${v.limit}${i >= 0 ? `, ${v.stat} ${t.stats[i]}` : ''}`, now > old ? 'playerstatminus' : 'playerstatplus')
        break
      }
      case 'global': {
        const r = this.rules.globals[c.index]; if (!r) throw new Refused('There is no such counter')
        const old = d.globals[c.index]; d.globals[c.index] = sum(old, c.op, c.n); say(`: ${r.label} is now ${d.globals[c.index]}`, d.globals[c.index] < old ? 'globalstatminus' : 'globalstatplus')
        break
      }
      case 'turnto': {
        const t = d.turn, n = Math.max(0, Math.min(9999, c.n ?? t.n + (c.by ?? 0)))
        // The first press names who begins: whoever presses it, if they are in the game.
        const next = !c.by ? t.seat : t.seat === null && !s.out ? seat : this.nextSeat(t.seat ?? seat, Math.sign(c.by)); if (c.by && next === null) throw new Refused('Everybody is out of the game')
        if (c.by && c.by > 0 && t.seat !== null) this.between(o)
        if (!c.by || t.seat !== null) t.n = n
        t.seat = next
        t.phase = 0; say(`: turn ${t.n}${t.seat === null ? '' : ` for ${seatName(t.seat)}`}`, 'turn')
        break
      }
      case 'out': {
        const who = c.seat ?? seat, t = d.seats[who]; if (!t) throw new Refused('That player is not here'); if (!!t.out === c.on) break
        if (c.on) t.out = true; else delete t.out
        say(who === seat ? (c.on ? 'is out of the game' : 'is back in the game') : c.on ? `takes ${seatName(who)} out of the game` : `brings ${seatName(who)} back into the game`)
        if (!c.on || d.turn.seat !== who) break
        if (this.nextSeat(who, 1) === null) Object.assign(d.turn, { phase: 0, seat: null }); else o.log.push(...this.act(seat, { do: 'turnto', by: 1 }).log)
        break
      }
      case 'phase': {
        const n = this.rules.phases.length; if (!n) throw new Refused('This game has no phases')
        const to = c.n ?? d.turn.phase + (c.by ?? 0); if (to >= n && c.by) return this.act(seat, { do: 'turnto', by: 1 })
        d.turn.phase = Math.max(0, Math.min(n - 1, to)); say(`: ${this.rules.phases[d.turn.phase]}`, `phase${d.turn.phase + 1}`)
        break
      }
      case 'peek': {
        const q = this.mine(seat, [c.id], TABLE)[0]; if (!q || q.up) break
        if (!this.rules.peek) throw new Refused('This game does not allow looking at face-down cards')
        o.reply = { peek: q }; say(`looks at one of their ${s.hidden ? 'cards on the table' : 'face-down cards'}`, 'cardpeek')
        break
      }
      case 'browse': {
        const z = this.zone(c.zone), l = pileOf(c.zone), part = c.n !== undefined && c.n < l.length
        o.reply = { browse: z.key, cards: part ? l.slice(-c.n!) : [...l], part }
        if (!z.owner || z.shared) say(part ? `looks at the top ${c.n === 1 ? 'card' : `${c.n} cards`} of ${label(z.key)}` : `looks through ${label(z.key)}`, 'cardpeek')
        break
      }
      case 'show': {
        const cards = c.ids ? this.mine(seat, c.ids) : c.zone ? pileOf(c.zone).slice(c.n === undefined ? 0 : -c.n) : []; if (!cards.length) throw new Refused('There is nothing to show')
        if (c.to !== null && !d.seats[c.to]) throw new Refused('That player is not here')
        const from = c.ids ? '' : c.n === undefined ? label(c.zone!) : `the top of ${label(c.zone!)}`, names = cards.slice(-12).reverse().map(q => (c.to === null ? this.tell(q) : '')).join(', ')
        o.shown = { to: c.to, from, cards }
        say(c.to === null ? `shows ${from ? `${from}: ` : ''}${names}${cards.length > 12 ? ` and ${cards.length - 12} more` : ''}` : `shows ${many(cards.length)}${from ? ` from ${from}` : ''} to ${seatName(c.to)}`, 'revealingzone')
        break
      }
      case 'arrow': {
        const ok = (p: Point) => !('id' in p) || d.table.some(q => q.id === p.id); if (!ok(c.from) || !ok(c.to)) break
        d.arrows.push({ seat, from: c.from, to: c.to }); const own = d.arrows.filter(a => a.seat === seat); if (own.length > 12) d.arrows = d.arrows.filter(a => a !== own[0])
        break
      }
      case 'erase': d.arrows = []; break
      case 'hide': s.hidden = !s.hidden; say(s.hidden ? 'hides their cards on the table' : 'shows their cards on the table again', s.hidden ? 'concealingzone' : 'revealingzone'); break
      case 'restart': { const r = this.restart(seat); r.log.push({ text: 'starts again with the same deck', sound: 'shuffle' }); return r }
    }
    // Whichever way it went: a button, by hand or from the pile.
    const t = this.rules.ours?.tax, taxed = t && this.rules.zones.find(z => !z.shared && z.label === t.zone)
    if (t && taxed && !(c.do === 'place' && c.free)) for (const { card, from } of o.moved) if (from.zone === taxed.key && card.zone === TABLE) { card.tax = Math.min(9999, (card.tax ?? 0) + t.by); say(`: ${t.label} of ${this.names([card], [this.isPublic(taxed)])} is now ${card.tax}`) }
    return o
  }
  get full() { return this.cards().length > MOST_CARDS }
}

/** Brings a table that was saved by an earlier version up to date. */
export function upgrade(data: GameData): GameData {
  const old = data as unknown as { table: (GameCard & { damage?: number })[]; seats: Record<number, SeatState> }, fresh = emptyGame()
  const card = (c: GameCard & { damage?: number }) => { const { damage, ...rest } = c; return { ...rest, holder: c.holder ?? c.owner, counters: c.counters ?? (damage ? { white: damage } : {}), note: c.note ?? '', hover: !!c.hover, still: !!c.still, on: c.on ?? null, made: !!c.made } }
  for (const s of Object.values(old.seats)) { s.hidden ??= false; for (const k in s.piles) s.piles[k] = s.piles[k].map(card) }
  return { ...fresh, ...data, table: old.table.map(card) }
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

const text = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most
const num = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most
const whole = (v: unknown, most: number, least = -most): v is number => num(v, most) && Number.isInteger(v) && v >= least
export const parseSpots = (v: unknown, most: number): { x: number; z: number }[] | null =>
  (Array.isArray(v) && v.length > 0 && v.length <= most && v.every(q => q && num(q.x, 100) && num(q.z, 100)) ? v.map(q => ({ x: q.x, z: q.z })) : null)
export const clean = (s: string, most: number) => s.replace(/\p{C}/gu, ' ').trim().slice(0, most)

/** Checks everything that arrives from a browser. Returns null for anything unexpected. */
export function parseCommand(m: Record<string, unknown>): Command | null {
  const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200, flag = (v: unknown) => v === undefined || typeof v === 'boolean'
  const ids = Array.isArray(m.ids) && m.ids.length <= 1000 && m.ids.every(str) ? m.ids as string[] : null
  const sumOf = () => (whole(m.index, 100, 0) && ['=', '+', '-', '*'].includes(m.op as string) && whole(m.n, 999_999) ? { index: m.index, op: m.op as '=', n: m.n } : null)
  const point = (v: unknown): Point | null => { const p = v as { id?: unknown; x?: unknown; z?: unknown } | null; return !p || typeof p !== 'object' ? null : str(p.id) ? { id: p.id } : num(p.x, 100) && num(p.z, 100) ? { x: p.x, z: p.z } : null }
  const shows = m.reveal === true ? { reveal: true } : {}
  switch (m.do) {
    case 'draw': case 'fill': return whole(m.n, 1000, 1) ? { do: m.do, n: m.n } : null
    case 'shuffle': return str(m.zone) ? { do: 'shuffle', zone: m.zone } : null
    case 'browse': return str(m.zone) && (m.n === undefined || whole(m.n, 1000, 1)) ? { do: 'browse', zone: m.zone, ...(m.n === undefined ? {} : { n: m.n }) } : null
    case 'pile': return ids && str(m.zone) && (m.at === 'top' || m.at === 'bottom' || whole(m.at, 1000, 0)) ? { do: 'pile', ids, zone: m.zone, at: m.at, ...(m.all === true ? { all: true } : {}), ...(m.mine === true ? { mine: true } : {}), ...shows } : null
    case 'transfer': {
      const spots = m.spots === undefined ? undefined : parseSpots(m.spots, 1000)
      return str(m.from) && str(m.to) && ['top', 'bottom', 'random'].includes(m.pick as string) && (m.at === 'top' || m.at === 'bottom') && spots !== null && (m.n === undefined || whole(m.n, 1000, 1)) ? { do: 'transfer', from: m.from, to: m.to, pick: m.pick as 'top', at: m.at, up: m.up !== false, ...(m.n === undefined ? {} : { n: m.n }), ...(spots ? { spots } : {}), ...shows } : null
    }
    case 'hand': return str(m.to) && m.to !== HAND && (m.at === 'top' || m.at === 'bottom' || m.at === 'shuffle') ? { do: 'hand', to: m.to, at: m.at } : null
    case 'place': {
      const at = parseSpots(m.moves, 1000), list = m.moves as { id: unknown }[]
      return at && list.every(q => str(q.id)) && flag(m.up) ? { do: 'place', moves: at.map((p, i) => ({ id: list[i].id as string, ...p })), ...(m.up === undefined ? {} : { up: m.up as boolean }), ...shows, ...(m.free === true ? { free: true } : {}), ...(m.home === true ? { home: true } : {}) } : null
    }
    case 'flip': case 'clear': case 'control': return ids && { do: m.do, ids }
    case 'turn': return ids && (m.turn === 'next' || whole(m.turn, 3, 0)) ? { do: 'turn', ids, turn: m.turn } : null
    case 'all': return whole(m.turn, 3, 0) ? { do: 'all', turn: m.turn } : null
    case 'counter': return ids && COLORS.includes(m.color as string) && (whole(m.set, 9999, 0) || whole(m.by, 9999)) ? { do: 'counter', ids, color: m.color as string, ...(m.set === undefined ? { by: m.by as number } : { set: m.set as number }) } : null
    case 'tax': return ids && whole(m.by, 9999) && m.by ? { do: 'tax', ids, by: m.by } : null
    case 'note': return ids && text(m.text, 500) ? { do: 'note', ids, text: clean(m.text, 120) } : null
    case 'mark': return ids && (m.what === 'hover' || m.what === 'still') && flag(m.on) ? { do: 'mark', ids, what: m.what, ...(m.on === undefined ? {} : { on: m.on as boolean }) } : null
    case 'clone': { const at = parseSpots(m.at, 200); return ids && at && ids.length <= 200 ? { do: 'clone', ids, at } : null }
    case 'evolve': return str(m.id) && str(m.on) ? { do: 'evolve', id: m.id, on: m.on } : null
    case 'devolve': return str(m.id) ? { do: 'devolve', id: m.id } : null
    case 'attach': return ids && (m.to === null || str(m.to)) ? { do: 'attach', ids, to: m.to } : null
    case 'stat': { const q = sumOf(); return q && (m.seat === undefined || whole(m.seat, 9, 0)) ? { do: 'stat', ...q, ...(m.seat === undefined ? {} : { seat: m.seat }) } : null }
    case 'damage': return whole(m.from, 9, 0) && whole(m.by, 9999) && (m.seat === undefined || whole(m.seat, 9, 0)) ? { do: 'damage', from: m.from, by: m.by, ...(m.seat === undefined ? {} : { seat: m.seat }) } : null
    case 'global': { const q = sumOf(); return q && { do: 'global', ...q } }
    case 'turnto': case 'phase': return whole(m.n, 9999, 0) ? { do: m.do, n: m.n } : m.by === 1 || m.by === -1 ? { do: m.do, by: m.by } : null
    case 'out': return typeof m.on === 'boolean' && (m.seat === undefined || whole(m.seat, 9, 0)) ? { do: 'out', on: m.on, ...(m.seat === undefined ? {} : { seat: m.seat }) } : null
    case 'peek': return str(m.id) ? { do: 'peek', id: m.id } : null
    case 'show': {
      if (m.to !== null && !whole(m.to, 9, 0)) return null
      return ids ? { do: 'show', ids, to: m.to } : str(m.zone) && (m.n === undefined || whole(m.n, 1000, 1)) ? { do: 'show', zone: m.zone, ...(m.n === undefined ? {} : { n: m.n }), to: m.to } : null
    }
    case 'arrow': { const from = point(m.from), to = point(m.to); return from && to ? { do: 'arrow', from, to } : null }
    case 'erase': case 'hide': case 'restart': return { do: m.do }
    default: return null
  }
}
