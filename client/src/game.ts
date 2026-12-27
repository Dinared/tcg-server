import type { Command, LogLine, PlayerInfo, RoomInfo, SeenCard, TableView, ToClient, ToServer } from '../../shared/messages.ts'
import { applyState } from '../../shared/messages.ts'
import type { CardFront, CardView, DieKind, Gaze, RollResult } from '../../shared/types.ts'
import { HAND, placeId, TABLE } from '../../shared/zones.ts'

export interface Change { shuffled?: string; moves?: [string, string][]; instant?: boolean }
export interface Events {
  welcome(room: RoomInfo, you: number | null): void
  change(c: Change): void
  players(): void
  log(lines: LogLine[], full: boolean): void
  gaze(seat: number, g: Gaze): void
  roll(seat: number, name: string, r: RollResult): void
  peek(f: CardFront): void
  browse(zone: string, cards: SeenCard[]): void
  left(n: number): void
  notice(text: string): void
  /** The connection was lost (`trying`) or ended for good. */
  offline(text: string, trying: boolean): void
  online(): void
}
const seatKey = (room: string) => `seat ${room}`
export const savedKey = (room: string) => localStorage.getItem(seatKey(room))
export const forget = (room: string) => localStorage.removeItem(seatKey(room))

/** This player's end of the game. It knows only what the server told it, and asks the server for everything. */
export class RemoteGame {
  readonly id: string
  me = -1; host: number | null = null; room!: RoomInfo; players: PlayerInfo[] = []; watching = 0
  private view: TableView = { zones: {}, table: [] }
  private ws: WebSocket | null = null; private ended = false; private tries = 0; private fresh = true
  private on: Events; private profile: { name: string; color: string } | null

  /** Without a profile and without an earlier seat you only watch. */
  constructor(id: string, profile: { name: string; color: string } | null, on: Events) { this.id = id; this.profile = profile; this.on = on; this.connect() }

  private connect() {
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${this.id}`)
    ws.onopen = () => ws.send(JSON.stringify({ do: 'hello', key: savedKey(this.id), profile: this.profile }))
    ws.onmessage = e => this.receive(JSON.parse(String(e.data)) as ToClient)
    ws.onclose = () => {
      if (this.ended) return
      this.on.offline('Connection lost. Trying again…', true)
      setTimeout(() => this.connect(), Math.min(8000, 400 * 2 ** this.tries++) * (0.8 + Math.random() * 0.4))
    }
  }
  private receive(m: ToClient) {
    switch (m.t) {
      case 'welcome':
        this.tries = 0; this.room = m.room; this.fresh = true
        if (m.key) localStorage.setItem(seatKey(this.id), m.key)
        // A seat we lost while away: start over instead of showing someone else's table.
        if (this.me >= 0 && m.you !== this.me) return location.reload()
        this.me = m.you ?? -1; this.on.online(); return this.on.welcome(m.room, m.you)
      case 'state': this.view = applyState(this.view, m); this.on.change({ shuffled: m.shuffled, moves: m.moves, instant: this.fresh }); this.fresh = false; return
      case 'players': this.players = m.players; this.host = m.host; this.watching = m.watching; return this.on.players()
      case 'log': return this.on.log(m.lines, !!m.full)
      case 'gaze': return this.on.gaze(m.seat, m.gaze)
      case 'roll': return this.on.roll(m.seat, m.name, m.result)
      case 'peek': return this.on.peek(m.front)
      case 'browse': return this.on.browse(m.zone, m.cards)
      case 'left': return this.on.left(m.n)
      case 'notice': return this.on.notice(m.text)
      case 'gone': this.ended = true; forget(this.id); return this.on.offline(m.text, false)
    }
  }
  send(m: ToServer) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); else this.on.notice('Not connected right now') }
  private do = (c: Command) => this.send(c)
  gaze(gaze: Gaze) { if (this.me >= 0 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ do: 'gaze', gaze })) }

  /** Every card as the table should show it. */
  views(): CardView[] {
    const out: CardView[] = [], still = { x: 0, z: 0, turn: 0, damage: 0 }
    for (const [key, cards] of Object.entries(this.view.zones)) {
      const cut = key.indexOf('/'), owner = Number(key.slice(0, cut)), zone = key.slice(cut + 1)
      if (typeof cards === 'number') { for (let i = 0; i < cards; i++) out.push({ id: placeId(owner, zone, i), owner, zone, index: i, faceUp: false, front: null, ...still }) } else {
        // Only the top of a pile can be seen, so only those need a picture.
        cards.forEach((c, i) => out.push({ id: c.id, owner, zone, index: i, faceUp: true, front: zone === HAND || i >= cards.length - 3 ? c.front : null, ...still }))
      }
    }
    this.view.table.forEach((c, index) => out.push({ id: c.id, owner: c.owner, zone: TABLE, index, faceUp: c.up, x: c.x, z: c.z, turn: c.turn, damage: c.damage, front: c.front }))
    return out
  }
  player(seat: number) { return this.players.find(p => p.seat === seat) }
  zone(key: string) { return this.room.zones.find(z => z.key === key) }
  /** The cards of a pile this player may see, or null. */
  open(seat: number, zone: string): SeenCard[] | null { const z = this.view.zones[`${seat}/${zone}`]; return Array.isArray(z) ? z : null }
  count(seat: number, zone: string): number { const z = this.view.zones[`${seat}/${zone}`]; return typeof z === 'number' ? z : z?.length ?? 0 }
  top(zone: string): string | undefined { const z = this.view.zones[`${this.me}/${zone}`]; return typeof z === 'number' ? (z ? placeId(this.me, zone, z - 1) : undefined) : z?.at(-1)?.id }

  draw(n = 1) { this.do({ do: 'draw', n }) }
  shuffle(zone = this.room.deck) { this.do({ do: 'shuffle', zone }) }
  toPile(ids: string[], zone: string, at: 'top' | 'bottom' | number = 'top') { this.do({ do: 'pile', ids, zone, at }) }
  /** Puts cards on the table. `up` leaves the side as it is when omitted. */
  place(moves: { id: string; x: number; z: number }[], up?: boolean) { this.do({ do: 'place', moves, ...(up === undefined ? {} : { up }) }) }
  flip(ids: string[]) { this.do({ do: 'flip', ids }) }
  turn(ids: string[], turn: number | 'next') { this.do({ do: 'turn', ids, turn }) }
  damage(ids: string[], by: number) { this.do({ do: 'damage', ids, by }) }
  untapAll() { this.do({ do: 'untap' }) }
  stat(index: number, by: number) { this.do({ do: 'stat', index, by }) }
  peek(id: string) { this.do({ do: 'peek', id }) }
  browse(zone: string) { this.do({ do: 'browse', zone }) }
  roll(dice: DieKind[]) { this.send({ do: 'roll', dice }) }
}
