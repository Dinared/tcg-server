import type { ActionCue, CardActionAvailability, Command, Cry, PlayerInfo, Proposal, RoomInfo, SeenCard, TableInfo, TableView, ToClient, ToServer } from '../../shared/messages.ts'
import { applyState } from '../../shared/messages.ts'
import type { CardFront, CardView, FoundCard } from '../../shared/types.ts'
import type { BattleAction } from '../../shared/battle.ts'
import { HAND, placeId, seatOf, SHARED, TABLE } from '../../shared/zones.ts'
import { forget, type PlatformEvents, RoomConnection, savedKey, setPassword } from './shell/connection.ts'

export { forget, savedKey, setPassword }

export interface Change { shuffled?: string; moves?: [string, string][]; instant?: boolean; played?: string[]; cries?: Cry[]; /** A close look at what just happened, when there is one to show. */ cue?: ActionCue; /** Animated actions that were carried out, in order, and not seen before in this session. */ actions?: BattleAction[] }
export interface Events extends PlatformEvents<RoomInfo, Proposal, CardFront> {
  change(c: Change): void
  /** Turn, phase, shared counters or arrows changed. */
  table(): void
  shown(m: Extract<ToClient, { t: 'shown' }>): void
  asked(m: Extract<ToClient, { t: 'asked' }>): void
  /** Other cards of yours can be played now. */
  playable(): void
  peek(f: CardFront): void
  browse(zone: string, cards: SeenCard[], part: boolean): void
  left(n: number): void
}

/** Card-table client connection built on `RoomConnection`: owns card view state, battle-action dedup and card commands. */
export class RemoteGame extends RoomConnection<RoomInfo, PlayerInfo, Proposal, CardFront, ToServer> {
  info: TableInfo = { turn: { n: 1, phase: 0, seat: null }, globals: [], arrows: [], hidden: [], out: [], attacks: 0 }
  /** Waits for the list of tokens asked for. */
  private tokensFor: ((l: FoundCard[]) => void)[] = []
  /** The cards that you can do something with now, and the type of each. */
  playable: Record<string, string> = {}
  /** What you can do with each of those cards. */
  options: Record<string, CardActionAvailability> = {}
  private view: TableView = { zones: {}, table: [] }
  /** The animated actions this session has been told of. */
  private seen = new Set<string>()
  private fresh = true
  private readonly on: Events

  constructor(id: string, profile: { name: string; color: string } | null, watch: boolean, on: Events) {
    super(id, profile, watch, on)
    this.on = on
  }

  protected override onWelcome() {
    this.seen.clear(); this.fresh = true; this.playable = {}; this.options = {}
  }

  protected override onModeMessage(raw: { t: string; [key: string]: unknown }) {
    const m = raw as unknown as ToClient
    switch (m.t) {
      case 'state':
        this.view = applyState(this.view, m)
        this.on.change({ shuffled: m.shuffled, moves: m.moves, instant: this.fresh, played: m.played, cries: m.cries, cue: this.fresh || m.full ? undefined : m.cue, actions: this.fresh || m.full ? undefined : this.unseen(m.actions) })
        this.fresh = false
        return
      case 'peek': return this.on.peek(m.front)
      case 'browse': return this.on.browse(m.zone, m.cards, m.part)
      case 'table': this.info = m.info; return this.on.table()
      case 'shown': return this.on.shown(m)
      case 'asked': return this.on.asked(m)
      case 'playable': this.playable = m.cards; this.options = m.options; return this.on.playable()
      case 'tokens': return void this.tokensFor.splice(0).forEach(f => f(m.cards))
      case 'left': return this.on.left(m.n)
      default: return super.onModeMessage(raw)
    }
  }

  /** The actions that were not told before. A list that is cut short by a reconnect starts again from nothing. */
  private unseen(list: BattleAction[] | undefined): BattleAction[] {
    if (this.seen.size > 1000) this.seen.clear()
    const out: BattleAction[] = []
    for (const a of list ?? []) if (!this.seen.has(a.id)) { this.seen.add(a.id); out.push(a) }
    return out
  }

  private do = (c: Command) => this.send(c)

  /** Every card as the table should show it. */
  views(): CardView[] {
    const out: CardView[] = [], still = { x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null }
    for (const [key, cards] of Object.entries(this.view.zones)) {
      const cut = key.indexOf('/'), owner = Number(key.slice(0, cut)), zone = key.slice(cut + 1)
      if (typeof cards === 'number') { for (let i = 0; i < cards; i++) out.push({ id: placeId(owner, zone, i), owner, holder: owner, zone, index: i, faceUp: false, front: null, ...still }) } else {
        // Only the top of a pile (or all that face up in a grid) can be seen, so only those need a picture.
        const grid = this.room?.zones.find(z => z.key === zone)?.grid
        cards.forEach((c, i) => c ? out.push({ id: c.id, owner: c.owner ?? owner, holder: owner, zone, index: i, faceUp: true, front: zone === HAND || grid || i >= cards.length - 3 ? c.front : null, ...still, tax: c.tax }) : out.push({ id: placeId(owner, zone, i), owner, holder: owner, zone, index: i, faceUp: false, front: null, ...still }))
      }
    }
    this.view.table.forEach((c, index) => out.push({ id: c.id, owner: c.owner, holder: c.holder, zone: TABLE, index, faceUp: c.up, x: c.x, z: c.z, turn: c.turn, counters: c.counters ?? {}, note: c.note ?? '', hover: !!c.hover, still: !!c.still, on: c.on ?? null, under: !!c.under, front: c.front, back: c.back ?? null, tax: c.tax, token: c.token }))
    return out
  }
  zone(key: string) { return this.room.zones.find(z => z.key === key) }
  /** The cards of a pile this player may see, or null if some of them lie face down. */
  open(seat: number, zone: string): SeenCard[] | null { const z = this.view.zones[`${seat}/${zone}`]; return Array.isArray(z) && z.every(c => c) ? z as SeenCard[] : null }
  count(seat: number, zone: string): number { const z = this.view.zones[`${seat}/${zone}`]; return typeof z === 'number' ? z : z?.length ?? 0 }
  top(zone: string): string | undefined { const seat = seatOf(zone, this.me), z = this.view.zones[`${seat}/${zone}`]; if (typeof z === 'number') return z ? placeId(seat, zone, z - 1) : undefined; const top = z?.at(-1); return top ? top.id : z?.length ? placeId(seat, zone, z.length - 1) : undefined }

  draw(n = 1) { this.do({ do: 'draw', n }) }
  /** May this player move the card? */
  mine(c: Pick<CardView, 'holder'>) { return this.me >= 0 && (c.holder === this.me || c.holder === SHARED) }
  tokens() { return new Promise<FoundCard[]>(ok => { this.tokensFor.push(ok); this.send({ do: 'tokens' }) }) }
  shuffle(zone = this.room.deck) { this.do({ do: 'shuffle', zone }) }
  toPile(ids: string[], zone: string, at: 'top' | 'bottom' | number = 'top', reveal = false) { this.do({ do: 'pile', ids, zone, at, all: true, reveal }) }
  /** What was dropped on your hand. Tokens and cards of others stay where they are. */
  toHand(ids: string[], at: 'top' | number) { this.do({ do: 'pile', ids, zone: HAND, at, all: true, mine: true }) }
  /** Puts cards on the table. `up` leaves the side as it is when omitted. With `home` the server may choose better places. */
  place(moves: { id: string; x: number; z: number }[], up?: boolean, reveal = false, free = false, home = false) { this.do({ do: 'place', moves, reveal, free, home, ...(up === undefined ? {} : { up }) }) }
  flip(ids: string[]) { this.do({ do: 'flip', ids }) }
  turn(ids: string[], turn: number | 'next') { this.do({ do: 'turn', ids, turn }) }
  counter(ids: string[], color: string, by: number) { this.do({ do: 'counter', ids, color, by }) }
  untapAll() { this.do({ do: 'all', turn: 0 }) }
  stat(index: number, by: number, seat = this.me) { this.do({ do: 'stat', index, op: '+', n: by, seat }) }
  damage(from: number, by: number) { this.do({ do: 'damage', from, by }) }
  peek(id: string) { this.do({ do: 'peek', id }) }
  browse(zone: string, n?: number) { this.do({ do: 'browse', zone, ...(n ? { n } : {}) }) }
}
