import type { ActionCue, CardActionAvailability, Command, Cry, LogLine, PlayerInfo, UnnamedInfo, WatcherInfo, RoomInfo, SavedGame, SeenCard, TableInfo, TableView, ToClient, ToServer } from '../../shared/messages.ts'
import { applyState } from '../../shared/messages.ts'
import type { CardFront, FoundCard, CardView, Gaze, RollResult } from '../../shared/types.ts'
import type { BattleAction } from '../../shared/battle.ts'
import { ServerClock } from '../../shared/replay.ts'
import { HAND, placeId, SHARED, seatOf, TABLE } from '../../shared/zones.ts'

export interface Change { shuffled?: string; moves?: [string, string][]; instant?: boolean; played?: string[]; cries?: Cry[]; /** A close look at what just happened, when there is one to show. */ cue?: ActionCue; /** Animated actions that were carried out, in order, and not seen before in this session. */ actions?: BattleAction[] }
export interface Events {
  welcome(room: RoomInfo, you: number | null): void
  change(c: Change): void
  players(): void
  log(lines: LogLine[], full: boolean): void
  gaze(seat: number, g: Gaze): void
  reach(seat: number, at: [x: number, z: number] | null): void
  bump(seats: [number, number], hard: boolean): void
  music?(m: Extract<ToClient, { t: 'music' | 'musicPong' }>, received: number): void
  voice(m: Extract<ToClient, { t: 'voice' }>): void
  signal(from: string, data: string): void
  roll(seat: number, text: string, r: RollResult): void
  /** Turn, phase, shared counters or arrows changed. */
  table(): void
  shown(m: Extract<ToClient, { t: 'shown' }>): void
  whisper(m: Extract<ToClient, { t: 'whisper' }>): void
  saves(l: SavedGame[]): void
  /** The table has a password. */
  password(text: string): void
  vote(m: Extract<ToClient, { t: 'vote' }>): void
  asked(m: Extract<ToClient, { t: 'asked' }>): void
  /** Other cards of yours can be played now. */
  playable(): void
  peek(f: CardFront): void
  browse(zone: string, cards: SeenCard[], part: boolean): void
  left(n: number): void
  notice(text: string): void
  /** The connection was lost (`trying`) or ended for good. */
  offline(text: string, trying: boolean): void
  online(): void
}
const seatKey = (room: string) => `seat ${room}`
export const savedKey = (room: string) => localStorage.getItem(seatKey(room))
/** What the server knows you by while you watch, or after the host sent you away. */
const watchKey = (room: string) => `watch ${room}`
const passKey = (room: string) => `password ${room}`
export const setPassword = (room: string, password: string) => { if (password) sessionStorage.setItem(passKey(room), password) }
export const forget = (room: string) => localStorage.removeItem(seatKey(room))

/** This player's end of the game. It knows only what the server told it, and asks the server for everything. */
export class RemoteGame {
  readonly id: string
  me = -1; /** Your number while you watch. */ head: number | null = null; /** Lets you share your portrait. */ key: string | null = null; watchers: WatcherInfo[] = []; unnamed: UnnamedInfo[] = []; host: number | null = null; room!: RoomInfo; players: PlayerInfo[] = []; watching = 0; locked = false; playersOnly = false
  info: TableInfo = { turn: { n: 1, phase: 0, seat: null }, globals: [], arrows: [], hidden: [], out: [], attacks: 0 }
  /** Waits for the list of tokens asked for. */
  private tokensFor: ((l: FoundCard[]) => void)[] = []
  /** The cards that you can do something with now, and the type of each. */
  playable: Record<string, string> = {}
  /** What you can do with each of those cards. */
  options: Record<string, CardActionAvailability> = {}
  readonly clock = new ServerClock()
  private view: TableView = { zones: {}, table: [] }
  /** The animated actions this session has been told of. */
  private seen = new Set<string>()
  private ws: WebSocket | null = null; private ended = false; private tries = 0; private fresh = true; /** The key said hello with. */ private tried: string | null = null
  private on: Events; private profile: { name: string; color: string } | null; private watch: boolean; private pass: string | undefined

  /** With `watch`, or without a profile and without an earlier seat, you only watch. */
  constructor(id: string, profile: { name: string; color: string } | null, watch: boolean, on: Events) { this.watch = watch; this.pass = sessionStorage.getItem(passKey(id)) ?? undefined; this.id = id; this.profile = profile; this.on = on; this.connect() }

  private connect() {
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${this.id}`)
    ws.onopen = () => this.hello()
    ws.onmessage = e => this.receive(JSON.parse(String(e.data)) as ToClient)
    ws.onclose = () => {
      if (this.ended) return
      this.on.offline('Connection lost. Trying again…', true)
      setTimeout(() => this.connect(), Math.min(8000, 400 * 2 ** this.tries++) * (0.8 + Math.random() * 0.4))
    }
  }
  private hello() { this.key = null; this.ws!.send(JSON.stringify({ do: 'hello', music: this.on.music ? 1 : undefined, key: this.tried = savedKey(this.id) ?? localStorage.getItem(watchKey(this.id)), profile: this.profile, watch: this.watch, password: this.pass })) }
  /** Tries a password. It is kept until this tab is closed, for when the connection breaks. */
  enter(password: string) { this.pass = password; setPassword(this.id, password); if (this.ws?.readyState === WebSocket.OPEN) this.hello() }
  private receive(m: ToClient) {
    switch (m.t) {
      case 'welcome':
        this.seen.clear(); this.tries = 0; this.clock.hear(m.now); this.room = m.room; this.fresh = true; this.playable = {}; this.options = {}
        this.head = m.head; this.key = m.key
        if (m.key) localStorage.setItem((m.you === null ? watchKey : seatKey)(this.id), m.key)
        // A seat we lost while away: start over instead of showing someone else's table.
        if (this.me >= 0 && m.you !== this.me) return location.reload()
        this.me = m.you ?? -1; this.on.online(); return this.on.welcome(m.room, m.you)
      case 'state': this.view = applyState(this.view, m); this.on.change({ shuffled: m.shuffled, moves: m.moves, instant: this.fresh, played: m.played, cries: m.cries, cue: this.fresh || m.full ? undefined : m.cue, actions: this.fresh || m.full ? undefined : this.unseen(m.actions) }); this.fresh = false; return
      case 'players': this.players = m.players; this.watchers = m.watchers; this.unnamed = m.unnamed; this.host = m.host; this.watching = m.watching; this.locked = m.locked; this.playersOnly = m.playersOnly; return this.on.players()
      case 'log': return this.on.log(m.lines, !!m.full)
      case 'gaze': return this.on.gaze(m.seat, m.gaze)
      case 'reach': return this.on.reach(m.seat, m.at)
      case 'bump': return this.on.bump(m.seats, m.hard)
      case 'music': case 'musicPong': return this.on.music?.(m, performance.now() / 1000)
      case 'voice': return this.on.voice(m)
      case 'signal': return this.on.signal(m.from, m.data)
      case 'roll': return this.on.roll(m.seat, m.text, m.result)
      case 'peek': return this.on.peek(m.front)
      case 'browse': return this.on.browse(m.zone, m.cards, m.part)
      case 'table': this.info = m.info; return this.on.table()
      case 'shown': return this.on.shown(m)
      case 'whisper': return this.on.whisper(m)
      case 'vote': return this.on.vote(m)
      case 'asked': return this.on.asked(m)
      case 'playable': this.playable = m.cards; this.options = m.options; return this.on.playable()
      case 'tokens': return void this.tokensFor.splice(0).forEach(f => f(m.cards))
      case 'saves': return this.on.saves(m.saves)
      case 'password': return this.on.password(m.text)
      case 'left': return this.on.left(m.n)
      case 'notice': return this.on.notice(m.text)
      case 'gone': this.ended = true
        // Another window of this browser may have sat down since.
        if ([this.tried, this.key].includes(savedKey(this.id))) forget(this.id)
        // The server still has to know you by it, or you would be somebody new.
        if (m.away) { const known = this.key ?? this.tried; if (known) localStorage.setItem(watchKey(this.id), known) }
        return this.on.offline(m.text, false)
    }
  }
  /** The actions that were not told before. A list that is cut short by a reconnect starts again from nothing. */
  private unseen(list: BattleAction[] | undefined): BattleAction[] {
    if (this.seen.size > 1000) this.seen.clear()
    const out: BattleAction[] = []
    for (const a of list ?? []) if (!this.seen.has(a.id)) { this.seen.add(a.id); out.push(a) }
    return out
  }
  send(m: ToServer) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); else this.on.notice('Not connected right now') }
  private do = (c: Command) => this.send(c)
  /** For what nobody has to be told about when it does not get through. */
  quietly(m: ToServer) { if ((this.me >= 0 || this.head !== null) && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)) }
  gaze(gaze: Gaze) { this.quietly({ do: 'gaze', gaze }) }
  reach(at: [x: number, z: number] | null) { this.quietly({ do: 'reach', at }) }
  bump(seat: number, hard: boolean) { this.quietly({ do: 'bump', seat, hard }) }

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
  /** A player, or somebody who watches. */
  person(seat: number) { return this.player(seat) ?? this.watchers.find(w => w.seat === seat) }
  player(seat: number) { return this.players.find(p => p.seat === seat) }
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
  roll(sides: number, n = 1) { this.send({ do: 'roll', sides, n }) }
}
