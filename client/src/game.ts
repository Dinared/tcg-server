import { MAT_D, MAT_W, type Seat, toTable } from '../../shared/layout.ts'
import type { CardFront, CardView, ZoneName } from '../../shared/types.ts'

interface Card { id: string; owner: number; front: CardFront; faceUp: boolean; x: number; z: number; turn: number; damage: number }
type Pile = Exclude<ZoneName, 'table'>
export interface Change { shuffled?: number }

/**
 * Phase 1 stand-in for the server. It knows every card, but the table only ever receives `views()`,
 * which leaves out what this player may not see. Phase 3 moves this to the server.
 */
export class LocalGame {
  readonly seats: Seat[]
  readonly me = 0
  private piles: Record<Pile, Card[]>[]
  private table: Card[] = []
  onChange: (c: Change) => void = () => {}
  onLog: (text: string) => void = () => {}

  constructor(seats: Seat[], decks: CardFront[][]) {
    this.seats = seats
    this.piles = decks.map((deck, owner) => ({
      hand: [], discard: [],
      deck: deck.map(front => ({ id: crypto.randomUUID(), owner, front, faceUp: false, x: 0, z: 0, turn: 0, damage: 0 })),
    }))
  }

  views(): CardView[] {
    const out: CardView[] = []
    const add = (c: Card, zone: ZoneName, index: number) => {
      const faceUp = zone === 'discard' || (zone === 'table' && c.faceUp) || (zone === 'hand' && c.owner === this.me)
      out.push({ id: c.id, owner: c.owner, zone, index, faceUp, x: c.x, z: c.z, turn: c.turn, damage: c.damage, front: faceUp ? c.front : null })
    }
    this.piles.forEach(p => { for (const z of ['deck', 'hand', 'discard'] as const) p[z].forEach((c, i) => add(c, z, i)) })
    this.table.forEach((c, i) => add(c, 'table', i))
    return out
  }

  private who = (seat: number) => (seat === this.me ? 'You' : `Player ${seat + 1}`)
  private say(seat: number, you: string, they: string) { this.onLog(`${this.who(seat)} ${seat === this.me ? you : they}`) }
  private lists() { return [this.table, ...this.piles.flatMap(p => [p.deck, p.hand, p.discard])] }
  private find(id: string) { for (const l of this.lists()) { const c = l.find(q => q.id === id); if (c) return c } }
  private take(ids: string[]): Card[] {
    const out: Card[] = []
    for (const id of ids) for (const l of this.lists()) { const i = l.findIndex(c => c.id === id); if (i >= 0) { out.push(...l.splice(i, 1)); break } }
    return out
  }
  private each(ids: string[], f: (c: Card) => void) { ids.map(i => this.find(i)).forEach(c => c && f(c)); this.onChange({}) }

  count(seat: number, zone: Pile) { return this.piles[seat][zone].length }
  top(seat: number, zone: Pile) { return this.piles[seat][zone].at(-1)?.id }

  draw(seat: number, n = 1) {
    const p = this.piles[seat], got = p.deck.splice(Math.max(0, p.deck.length - n)).reverse()
    if (!got.length) return this.onLog('That deck is empty')
    p.hand.push(...got)
    this.say(seat, `draw ${got.length === 1 ? 'a card' : `${got.length} cards`}`, `draws ${got.length === 1 ? 'a card' : `${got.length} cards`}`)
    this.onChange({})
  }
  shuffle(seat: number) {
    const d = this.piles[seat].deck
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]] }
    // New ids, so nobody can follow a card through the shuffle.
    for (const c of d) c.id = crypto.randomUUID()
    this.say(seat, 'shuffle your deck', 'shuffles their deck'); this.onChange({ shuffled: seat })
  }
  toPile(ids: string[], zone: Pile, at: 'top' | 'bottom' | number = 'top') {
    const cards = this.take(ids)
    for (const c of cards) { c.turn = 0; c.damage = 0; c.faceUp = zone === 'discard' }
    for (const owner of new Set(cards.map(c => c.owner))) {
      const list = this.piles[owner][zone], mine = cards.filter(c => c.owner === owner)
      list.splice(at === 'top' ? list.length : at === 'bottom' ? 0 : Math.min(at, list.length), 0, ...mine)
    }
    this.onChange({})
  }
  /** Puts cards on the table. `up` leaves the side as it is when omitted. */
  place(moves: { id: string; x: number; z: number }[], up?: boolean) {
    const known = new Map(moves.map(m => [m.id, m]))
    for (const c of this.take(moves.map(m => m.id))) {
      const m = known.get(c.id)!
      c.x = m.x; c.z = m.z; c.faceUp = up ?? c.faceUp
      this.table.push(c)
    }
    this.onChange({})
  }
  flip(ids: string[]) { this.each(ids, c => { c.faceUp = !c.faceUp }) }
  turn(ids: string[], turn: number | 'next') { this.each(ids, c => { c.turn = turn === 'next' ? (c.turn ? 0 : 1) : turn }) }
  damage(ids: string[], by: number) { this.each(ids, c => { c.damage = Math.max(0, c.damage + by) }) }
  untapAll(seat: number) { this.each(this.table.filter(c => c.owner === seat).map(c => c.id), c => { c.turn = 0 }); this.say(seat, 'untap everything', 'untaps everything') }
  /** Lets the owner look at a face-down card without turning it over for anyone. */
  peek(id: string): CardFront | null { const c = this.find(id); return c?.owner === this.me && this.table.includes(c) ? c.front : null }

  playFor(seat: number, up: boolean) {
    const c = this.piles[seat].hand.at(-1); if (!c) return this.onLog(`${this.who(seat)} has no cards in hand`)
    const n = this.table.filter(q => q.owner === seat).length
    this.place([{ id: c.id, ...toTable(this.seats[seat], -1 + (n % 4) * 0.8, n < 4 ? -0.8 : 0.5) }], up)
    this.say(seat, 'play a card', up ? 'plays a card' : 'plays a card face down')
  }
  flipFor(seat: number) { this.flip(this.table.filter(c => c.owner === seat && !c.faceUp).map(c => c.id)) }

  /** An opening position, so there is something to look at. */
  setup(kind: 'pokemon' | 'magic', each: number) {
    const all = this.onChange, log = this.onLog; this.onChange = this.onLog = () => {}
    for (const s of this.seats) {
      const p = this.piles[s.index]
      const put = (n: number, up: boolean, at: (i: number) => [number, number, number?]) => {
        const got = p.deck.splice(-n)
        got.forEach((c, i) => { const [x, z, turn] = at(i); Object.assign(c, toTable(s, x, z), { faceUp: up, turn: turn ?? 0 }); this.table.push(c) })
        return got
      }
      if (each > 20) {
        put(each, true, i => [-MAT_W / 2 + 0.45 + (i % 10) * 0.5, -MAT_D / 2 + 0.6 + Math.floor(i / 10) * 0.55, i % 7 ? 0 : 1])
      } else if (kind === 'pokemon') {
        put(6, false, i => [-2.6 + (i % 2) * 0.69, -0.95 + (i >> 1) * 0.93])
        const [active] = put(1, s.index !== 1, () => [0.2, -0.95]); if (s.index !== 1) active.damage = 2
        put(3, true, i => [-0.65 + i * 0.85, 0.6])
      } else {
        put(4, true, i => [-2.1 + i * 0.95, -0.95, i === 1 ? 1 : 0])
        put(5, true, i => [-2.3 + i * 0.75, 0.75, i < 2 ? 1 : 0])
      }
      p.discard.push(...p.deck.splice(-4)); p.hand.push(...p.deck.splice(-(each > 20 ? 7 : 5 + (s.index % 3))))
    }
    this.onChange = all; this.onLog = log; this.onChange({})
  }
}
