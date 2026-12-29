import { WebSocket } from 'ws'
import { parseLine, parseScripts, type Local } from '../shared/commands.ts'
import { CARD_H, CARD_W, seats as makeSeats, toSeat, toTable, type Seat } from '../shared/layout.ts'
import { type Asked, applyState, type LogLine, type PlayerInfo, type Profile, type RoomInfo, type SavedGame, type SeenCard, type TableInfo, type TableView, type ToClient, type ToServer } from '../shared/messages.ts'
import { type Button, buttonsFor, plainName, press, type Done, type Field, tokenPlaces } from '../shared/ours.ts'
import type { CardFront, CardView } from '../shared/types.ts'
import { HAND, SHARED, TABLE, placeId } from '../shared/zones.ts'

export class HeadlessError extends Error {}
export class PickRequired extends HeadlessError {
  hint: string
  constructor(hint: string) { super(hint); this.hint = hint }
}

export interface HeadlessOptions {
  url: string
  room: string
  profile?: Profile | null
  key?: string | null
  password?: string
  timeout?: number
  quietMs?: number
  onMessage?: (m: ToClient) => void
}

export interface ActionOutcome {
  notes: string[]
  steps: ToServer[]
  locals: Local['local'][]
  notices: string[]
}

export interface RunOutcome extends ActionOutcome {
  errors: string[]
}

export interface BrowseReply { zone: string; cards: SeenCard[]; part: boolean }

const SEATS = makeSeats(10)

export function originOf(url: string): string {
  const u = new URL(url)
  if (u.protocol === 'ws:') u.protocol = 'http:'
  if (u.protocol === 'wss:') u.protocol = 'https:'
  return u.origin
}

export function websocketUrl(url: string, room: string): string {
  const u = new URL(url)
  u.protocol = u.protocol === 'https:' || u.protocol === 'wss:' ? 'wss:' : 'ws:'
  u.pathname = `/ws/${room}`
  u.search = ''
  u.hash = ''
  return u.toString()
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  try { return JSON.parse(text) } catch { return null }
}

export async function createRoom(url: string, plugin = 'pokemon', password = ''): Promise<string> {
  const origin = originOf(url)
  const res = await fetch(`${origin}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ plugin, password }),
  })
  const data = await readJson(res) as { id?: unknown; error?: unknown } | null
  if (!res.ok || typeof data?.id !== 'string') throw new HeadlessError(typeof data?.error === 'string' ? data.error : `Could not create a table (${res.status})`)
  return data.id
}

export async function serverDecks(url: string, room: string): Promise<string[]> {
  const res = await fetch(`${originOf(url)}/api/rooms/${encodeURIComponent(room)}/decks`)
  const data = await readJson(res) as unknown
  if (!res.ok || !Array.isArray(data)) throw new HeadlessError(res.status === 404 ? 'This table does not exist' : `Could not list decks (${res.status})`)
  return data as string[]
}

function buttonLeaves(list: Button[]): Button[] {
  return list.flatMap(b => b.menu?.length ? buttonLeaves(b.menu) : [b])
}

function pickButton(list: Button[], label: string, target?: string): Button {
  const want = label.trim().toLowerCase(), norm = (s: string) => s.trim().toLowerCase()
  const leaves = buttonLeaves(list)
  const like = (b: Button) => b.label === label || norm(b.label) === want || norm(b.label).startsWith(want)
  const found = (target ? leaves.find(b => (b as Button & { target?: string }).target === target && like(b)) : undefined)
    ?? leaves.find(b => b.label === label)
    ?? leaves.find(b => norm(b.label) === want)
    ?? leaves.find(b => norm(b.label).startsWith(want))
  if (!found) throw new HeadlessError(`No button "${label}". Available: ${leaves.map(b => b.label).join(', ') || '(none)'}`)
  return found
}

export class HeadlessClient {
  readonly opts: HeadlessOptions
  readonly base: string
  readonly wsUrl: string
  room!: RoomInfo
  me = -1
  key: string | null = null
  profile: Profile | null = null
  password: string | undefined
  players: PlayerInfo[] = []
  host: number | null = null
  watching = 0
  locked = false
  info: TableInfo = { turn: { n: 1, phase: 0, seat: null }, globals: [], arrows: [], hidden: [], out: [], attacks: 0 }
  view: TableView = { zones: {}, table: [] }
  log: LogLine[] = []
  notices: string[] = []
  peeks: CardFront[] = []
  browses: BrowseReply[] = []
  shownCards: Extract<ToClient, { t: 'shown' }>[] = []
  rolls: Extract<ToClient, { t: 'roll' }>[] = []
  whispers: Extract<ToClient, { t: 'whisper' }>[] = []
  saves: SavedGame[] = []
  vote: Extract<ToClient, { t: 'vote' }> | null = null
  /** What the server asks while a game is set up. */
  asked: Asked | null = null
  picturesLeft = 0
  gone: string | null = null
  closed = false

  private ws: WebSocket | null = null
  private msgCount = 0
  private lastMsgAt = 0
  private pings = 0
  private sleepers = new Set<() => void>()
  private given: { x: number; z: number; until: number }[] = []

  constructor(opts: HeadlessOptions) {
    this.opts = opts
    this.base = originOf(opts.url)
    this.wsUrl = websocketUrl(opts.url, opts.room)
    this.profile = opts.profile ?? null
    this.key = opts.key ?? null
    this.password = opts.password
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => {
      const wake = () => { clearTimeout(t); this.sleepers.delete(wake); resolve() }
      const t = setTimeout(wake, Math.max(1, ms))
      this.sleepers.add(wake)
    })
  }

  private activity() {
    this.msgCount++
    this.lastMsgAt = Date.now()
    for (const wake of [...this.sleepers]) wake()
  }

  connect(): Promise<this> {
    if (this.ws) return Promise.reject(new HeadlessError('Already connected'))
    return new Promise((resolve, reject) => {
      const timeout = this.opts.timeout ?? 15_000
      let settled = false, welcome = false, state = false, table = false
      const ws = this.ws = new WebSocket(this.wsUrl, { origin: this.base })
      const done = () => {
        if (settled || !welcome || !state || !table) return
        settled = true
        clearTimeout(timer)
        resolve(this)
      }
      const fail = (e: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try { ws.terminate() } catch {}
        this.closed = true
        reject(e)
      }
      const timer = setTimeout(() => fail(new HeadlessError('Timed out connecting to the table')), timeout)
      ws.on('open', () => {
        ws.send(JSON.stringify({ do: 'hello', key: this.key, profile: this.profile, password: this.password }))
      })
      ws.on('message', data => {
        let m: ToClient
        try { m = JSON.parse(String(data)) as ToClient } catch { return }
        this.receive(m)
        this.opts.onMessage?.(m)
        if (m.t === 'welcome') { welcome = true; done() }
        else if (m.t === 'state' && m.full) { state = true; done() }
        else if (m.t === 'table') { table = true; done() }
        else if (m.t === 'password') fail(new HeadlessError(m.text || 'This table has a password'))
        else if (m.t === 'gone') fail(new HeadlessError(m.text || 'This table does not exist'))
      })
      ws.on('error', e => fail(new HeadlessError(`Connection failed: ${(e as Error).message}`)))
      ws.on('close', () => {
        this.closed = true
        this.activity()
        if (!settled) fail(new HeadlessError('Connection closed'))
      })
    })
  }

  private receive(m: ToClient) {
    switch (m.t) {
      case 'welcome': this.room = m.room; this.me = m.you ?? -1; this.key = m.key; break
      case 'state': this.view = applyState(this.view, m); break
      case 'players': this.players = m.players; this.host = m.host; this.watching = m.watching; this.locked = m.locked; break
      case 'log': if (m.full) this.log = [...m.lines]; else this.log.push(...m.lines); if (this.log.length > 1000) this.log.splice(0, this.log.length - 1000); break
      case 'table': this.info = m.info; break
      case 'notice': this.notices.push(m.text); break
      case 'peek': this.peeks.push(m.front); break
      case 'browse': this.browses.push({ zone: m.zone, cards: m.cards, part: m.part }); break
      case 'shown': this.shownCards.push(m); break
      case 'roll': this.rolls.push(m); break
      case 'whisper': this.whispers.push(m); break
      case 'saves': this.saves = m.saves; break
      case 'vote': this.vote = m; break
      case 'asked': this.asked = m.asked; break
      case 'left': this.picturesLeft = m.n; break
      case 'gone': this.gone = m.text; this.closed = true; break
      case 'password': break
    }
    this.activity()
  }

  get isOpen() { return !!this.ws && this.ws.readyState === WebSocket.OPEN && !this.closed }

  async settle(): Promise<void> {
    const quiet = this.opts.quietMs ?? 25, timeout = this.opts.timeout ?? 15_000, started = Date.now(), from = this.msgCount
    // The server answers in order: once it returns the ping, its answers to all we sent are here. A message alone proves nothing, it may be a late greeting.
    if (this.isOpen) {
      let back = false; const ws = this.ws!, mark = String(++this.pings), pong = (d: Buffer) => { if (String(d) !== mark) return; back = true; for (const wake of [...this.sleepers]) wake() }
      ws.on('pong', pong); ws.ping(mark)
      while (!back && !this.closed && Date.now() - started < timeout) await this.sleep(timeout)
      ws.off('pong', pong)
    }
    while (!this.closed && this.msgCount > from && Date.now() - this.lastMsgAt < quiet && Date.now() - started < timeout) await this.sleep(2)
  }

  async waitFor(check: () => boolean, timeout = this.opts.timeout ?? 15_000): Promise<void> {
    const end = Date.now() + timeout
    while (!check()) {
      if (this.closed) throw new HeadlessError(this.gone ?? 'The connection is closed')
      if (Date.now() > end) throw new HeadlessError('Timed out waiting for the table')
      await this.sleep(10)
    }
  }

  private raw(m: ToServer) {
    if (!this.isOpen) throw new HeadlessError(this.gone ?? 'Not connected to the table')
    this.ws!.send(JSON.stringify(m))
  }

  async send(m: ToServer, wait = true): Promise<void> {
    if (!wait) { this.raw(m); return }
    await this.sendMany([m])
  }

  async sendMany(messages: ToServer[]): Promise<void> {
    if (!messages.length) return
    for (const m of messages) this.raw(m)
    await this.settle()
  }

  async run(line: string, ids: string[] = []): Promise<RunOutcome> {
    const r = parseLine(line, this.context(ids))
    const locals = r.steps.filter((s): s is Local => 'local' in s).map(s => s.local)
    const steps = r.steps.filter((s): s is ToServer => !('local' in s))
    const before = this.notices.length
    if (steps.length) await this.sendMany(steps)
    return { errors: r.errors, locals, steps, notes: [], notices: this.notices.slice(before) }
  }

  context(ids: string[]) {
    return { room: this.room, ids, me: this.me, spots: (n: number) => this.freeSpots(n) }
  }

  views(): CardView[] {
    const out: CardView[] = [], still = { x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null }
    for (const [key, cards] of Object.entries(this.view.zones)) {
      const cut = key.indexOf('/'), owner = Number(key.slice(0, cut)), zone = key.slice(cut + 1)
      if (typeof cards === 'number') {
        for (let i = 0; i < cards; i++) {
          out.push({ id: placeId(owner, zone, i), owner, holder: owner, zone, index: i, faceUp: false, front: null, ...still })
        }
      } else {
        cards.forEach((c, i) => {
          if (c) out.push({ id: c.id, owner, holder: owner, zone, index: i, faceUp: true, front: c.front, ...still, tax: c.tax })
          else out.push({ id: placeId(owner, zone, i), owner, holder: owner, zone, index: i, faceUp: false, front: null, ...still })
        })
      }
    }
    this.view.table.forEach((c, index) => out.push({
      id: c.id, owner: c.owner, holder: c.holder, zone: TABLE, index, faceUp: c.up, x: c.x, z: c.z, turn: c.turn,
      counters: c.counters ?? {}, note: c.note ?? '', hover: !!c.hover, still: !!c.still, on: c.on ?? null, under: !!c.under,
      front: c.front, back: c.back ?? null, tax: c.tax,
    }))
    return out
  }

  hand(): CardView[] { return this.views().filter(c => c.zone === HAND && c.holder === this.me) }
  table(): CardView[] { return this.views().filter(c => c.zone === TABLE) }

  private rank(v: CardView): number {
    if (v.holder === this.me && v.zone === HAND) return 0
    if (v.holder === this.me && v.zone === TABLE) return 1
    if (v.holder === this.me) return 2
    if (v.zone === TABLE) return 3
    if (v.holder === SHARED) return 4
    return 5
  }

  resolveCard(selector: string, prefer: 'any' | 'hand' | 'table' = 'any'): CardView {
    const s = selector.trim()
    if (!s) throw new HeadlessError('Give a card id or name')
    const all = this.views()
    const byId = all.find(v => v.id === s)
    if (byId) return byId
    const matches = (v: CardView, exact: boolean) => {
      const n = v.front?.name
      if (!n) return false
      const a = n.toLowerCase(), b = plainName(n), q = s.toLowerCase(), p = plainName(s)
      return exact ? a === q || b === p || a === p || b === q : a.includes(q) || b.includes(p)
    }
    const sort = (l: CardView[]) => l.sort((a, b) => {
      if (prefer === 'hand') { const d = (a.zone === HAND && a.holder === this.me ? 0 : 1) - (b.zone === HAND && b.holder === this.me ? 0 : 1); if (d) return d }
      if (prefer === 'table') { const d = (a.zone === TABLE ? 0 : 1) - (b.zone === TABLE ? 0 : 1); if (d) return d }
      return this.rank(a) - this.rank(b)
    })
    const exact = sort(all.filter(v => matches(v, true)))
    if (exact.length) return exact[0]
    const partial = sort(all.filter(v => matches(v, false)))
    if (!partial.length) throw new HeadlessError(`No card matches "${selector}"`)
    const names = [...new Set(partial.map(v => v.front!.name))]
    if (names.length > 1) throw new HeadlessError(`"${selector}" matches several cards: ${names.slice(0, 8).join(', ')}`)
    return partial[0]
  }

  field(): Field | null {
    if (!this.room || this.me < 0 || !this.room.ours) return null
    return { ours: this.room.ours, views: this.views(), me: this.me, seat: SEATS[this.me], hidden: this.info.hidden.includes(this.me), lines: this.context([]) }
  }

  freeSpots(n: number): { x: number; z: number }[] {
    if (this.me < 0) throw new HeadlessError('You are watching, not sitting at the table')
    const seat = SEATS[this.me], now = Date.now(), ttl = 1200
    this.given = this.given.filter(g => g.until > now)
    if (this.room.ours?.tokens) {
      const at = tokenPlaces(this.field()!, n, this.given)
      this.given.push(...at.map(p => ({ ...p, until: now + ttl })))
      return at
    }
    const taken = [...this.views().filter(c => c.zone === TABLE), ...this.given].map(c => toSeat(seat, c.x, c.z))
    const out: { x: number; z: number }[] = []
    const kept = (this.room.ours?.slots ?? []).flatMap(s => Array.from({ length: s.max }, (_, i) => ({ x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0) })))
    if (kept.length) {
      for (const x of [0.66, -0.66, -1.32]) {
        if (out.length < n && ![...taken, ...kept].some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z + 0.72) < CARD_H)) out.push({ x, z: -0.72 })
      }
    }
    if (!kept.length) {
      for (const z of [-0.95, 0.05, 1.05]) {
        for (let x = -1.35; x < 1.5; x += CARD_W + 0.07) {
          if (out.length < n && !taken.some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z - z) < CARD_H)) out.push({ x, z })
        }
      }
    }
    while (out.length < n) { const k = out.length; out.push({ x: -1.3 + (k % 12) * 0.12, z: -0.4 + (k % 12) * 0.05 }) }
    const all = out.map(p => toTable(seat, p.x, p.z))
    this.given.push(...all.map(p => ({ ...p, until: now + ttl })))
    return all
  }

  buttons(id: string): Button[] {
    const f = this.field()
    return f ? buttonsFor(f, id) : []
  }

  barButtons(): Button[] {
    return this.room?.ours ? buttonLeaves(this.room.ours.bar) : []
  }

  findBar(label: string): Button | undefined {
    try { return pickButton(this.barButtons(), label) } catch { return undefined }
  }

  private executeButton(button: Button, id: string | null, target: string | undefined, depth = 0): Promise<Done> {
    const f = this.field()
    if (!f) throw new HeadlessError(this.me < 0 ? 'You are watching, not sitting at the table' : 'This game has no game plugin')
    return this.finish(press(button, f, id), f, target, depth)
  }

  private async finish(done: Done, f: Field, target: string | undefined, depth: number): Promise<Done> {
    if (done.pick) {
      if (!target) throw new PickRequired(done.pick.hint)
      if (depth >= 5) throw new HeadlessError('Too many cards to pick in a row')
      const next = done.pick.then(target, f)
      return this.finish(next, f, undefined, depth + 1)
    }
    const locals = done.steps.filter((s): s is Local => 'local' in s).map(s => s.local)
    const steps = done.steps.filter((s): s is ToServer => !('local' in s))
    if (locals.length) throw new HeadlessError(`This button needs the screen: ${locals.join(', ')}`)
    await this.sendMany(steps)
    return done
  }

  async press(id: string | null, label: string, target?: string): Promise<ActionOutcome> {
    const list = id === null ? this.barButtons() : this.buttons(id)
    const button = pickButton(list, label, target)
    if (button.menu?.length && !button.do) throw new HeadlessError(`"${label}" opens a menu; choose one of: ${buttonLeaves(button.menu).map(b => b.label).join(', ')}`)
    const before = this.notices.length
    const done = await this.executeButton(button, id, target)
    return { notes: done.notes, steps: done.steps.filter((s): s is ToServer => !('local' in s)), locals: [], notices: this.notices.slice(before) }
  }

  async pressCard(selector: string, label: string, target?: string): Promise<ActionOutcome> {
    const v = this.resolveCard(selector, 'any')
    return this.press(v.id, label, target)
  }

  async bar(label: string): Promise<ActionOutcome> {
    return this.press(null, label)
  }

  scripts(id: string): { label: string; line: string; auto: boolean }[] {
    const v = this.views().find(c => c.id === id)
    const text = v?.front?.script
    return text?.trim() ? parseScripts(text) : []
  }

  async script(id: string, label?: string): Promise<RunOutcome> {
    const list = this.scripts(id)
    if (!list.length) throw new HeadlessError('That card has no script')
    const found = label ? list.find(s => s.label.toLowerCase().startsWith(label.toLowerCase())) : list[0]
    if (!found) throw new HeadlessError(`No script "${label}". Available: ${list.map(s => s.label).join(', ')}`)
    return this.run(found.line, [id])
  }

  async leave(): Promise<void> {
    if (!this.isOpen) { this.close(); return }
    try { this.raw({ do: 'leave' }) } catch {}
    await this.sleep(60)
    this.close()
  }

  close(): void {
    if (this.closed && !this.ws) return
    this.closed = true
    try { this.ws?.close() } catch {}
    for (const wake of [...this.sleepers]) wake()
  }
}
