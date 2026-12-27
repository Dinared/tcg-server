import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type LogLine, type PlayerInfo, type Profile, type RoomInfo, type TableView, type ToClient } from '../shared/messages.ts'
import { CARD_T, seats, toTable } from '../shared/layout.ts'
import type { Gaze } from '../shared/types.ts'
import { HAND, zonesOf } from '../shared/zones.ts'
import type { CardDb } from './cardDb.ts'
import { deckFiles, readDeck, readDeckFile } from './decks.ts'
import { type Downloads, PRIORITY } from './downloads.ts'
import type { Fronts } from './fronts.ts'
import { diff, Game, type GameData, type Outcome, parseCommand, type Print, Refused, type Rules } from './game.ts'
import type { Plugins } from './plugins.ts'
import { parseDice, roll } from './roll.ts'

export const MOST_SEATS = 10
const SEATS = seats(MOST_SEATS), LOG = 300, IDLE = 10 * 60_000
interface Player extends Profile { key: string; portrait: string | null; mat: string | null; deck: string | null }
interface Saved { id: string; plugin: string; rules: Rules; players: Record<number, Player>; host: number | null; game: GameData; log: LogLine[] }
/** One open browser window. The room does not care how messages travel. */
export interface Link { send(m: ToClient): void; close(): void }
interface Client { link: Link; seat: number | null; seen: TableView | null }
export interface Services { dir: string; plugins: Plugins; db: CardDb; fronts: Fronts; downloads: Downloads }

const secret = (bytes: number) => randomBytes(bytes).toString('base64url')
const sameKey = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
export function parseProfile(v: unknown): Profile | null {
  const p = v as Profile | null
  if (!p || typeof p.name !== 'string' || typeof p.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.color)) return null
  const name = p.name.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 24)
  return name ? { name, color: p.color } : null
}
export function parseGaze(v: unknown): Gaze | null {
  const g = v as Gaze | null, num = (n: unknown, most: number) => typeof n === 'number' && Math.abs(n) <= most
  return g && Array.isArray(g.eye) && g.eye.length === 3 && g.eye.every(n => num(n, 60)) && num(g.yaw, 10) && num(g.pitch, 2) ? { eye: g.eye, yaw: g.yaw, pitch: g.pitch } : null
}

export class Room {
  readonly saved: Saved
  readonly game: Game
  private s: Services
  private clients = new Set<Client>()
  private gazes = new Map<number, Gaze>()
  private left = new Map<number, number>()
  private saving: NodeJS.Timeout | undefined; private sorting: NodeJS.Timeout | undefined
  idleSince = Date.now()

  constructor(saved: Saved, s: Services) { this.saved = saved; this.s = s; this.game = new Game(saved.rules, saved.game) }
  get id() { return this.saved.id }
  get empty() { return !this.clients.size }
  private decks() { return join(this.s.plugins.folder(this.saved.plugin, 'files'), 'decks') }
  deckNames() { return deckFiles(this.decks()) }

  // ---- Who is here.
  /** Opens a connection. A right key gives the seat back; otherwise a profile takes a new seat, and nothing at all means watching. */
  join(link: Link, key: string | null, profile: Profile | null): Client | null {
    const known = key ? Object.entries(this.saved.players).find(([, p]) => sameKey(p.key, key)) : undefined
    let seat = known ? Number(known[0]) : null
    if (seat === null && profile) {
      seat = [...Array(MOST_SEATS).keys()].find(i => !this.saved.players[i]) ?? null
      if (seat === null) { link.send({ t: 'notice', text: 'All seats are taken, so you are watching' }) } else {
        this.saved.players[seat] = { ...profile, key: secret(24), portrait: null, mat: null, deck: null }; this.game.sit(seat); this.saved.host ??= seat
      }
    }
    const c: Client = { link, seat, seen: null }; this.clients.add(c)
    const { zones, deck, discard, loads, stats, step, peek } = this.saved.rules, p = this.s.plugins.installed.get(this.saved.plugin)
    const room: RoomInfo = { id: this.id, plugin: this.saved.plugin, zones, deck, discard, loads, stats: stats.map(q => q.label), step, peek, back: p ? this.s.fronts.back(p) : '/img/none' }
    link.send({ t: 'welcome', room, you: seat, key: seat === null ? null : this.saved.players[seat].key })
    link.send({ t: 'log', full: true, lines: this.saved.log.slice(-60) })
    this.tellPlayers(); this.tellState(null)
    for (const [s, gaze] of this.gazes) if (s !== seat) link.send({ t: 'gaze', seat: s, gaze })
    if (seat !== null && !known) this.log(seat, 'sits down')
    this.changed(); return c
  }
  leave(c: Client) {
    if (!this.clients.delete(c)) return
    this.idleSince = Date.now()
    if (c.seat !== null && !this.online(c.seat)) this.gazes.delete(c.seat)
    this.tellPlayers()
  }
  private online(seat: number) { return [...this.clients].some(c => c.seat === seat) }
  private all(m: ToClient, but?: Client) { for (const c of this.clients) if (c !== but) c.link.send(m) }
  private tellPlayers() {
    const players = Object.entries(this.saved.players).map(([s, p]): PlayerInfo => ({
      seat: Number(s), name: p.name, color: p.color, portrait: p.portrait && `/up/${p.portrait}`, mat: p.mat && `/up/${p.mat}`, online: this.online(Number(s)), stats: this.game.data.seats[Number(s)].stats, deck: p.deck,
    }))
    this.all({ t: 'players', players, watching: [...this.clients].filter(c => c.seat === null).length, host: this.saved.host })
  }
  private log(seat: number | null, text: string, chat = false) {
    const line: LogLine = { seat, name: seat === null ? '' : this.saved.players[seat].name, text, ...(chat ? { chat } : {}) }
    this.saved.log.push(line); if (this.saved.log.length > LOG) this.saved.log.splice(0, this.saved.log.length - LOG)
    this.all({ t: 'log', lines: [line] })
  }
  /** The only place where the state of the game leaves the server. Each viewer gets their own version. */
  private tellState(o: Outcome | null) {
    const front = (p: Print) => this.s.fronts.front(p, PRIORITY.table), views = new Map<number | null, TableView>()
    for (const c of this.clients) {
      let now = views.get(c.seat); if (!now) views.set(c.seat, now = this.game.view(c.seat, front))
      const d = diff(c.seen, now)
      if (!d.full && !Object.keys(d.zones).length && !d.table.set.length && !d.table.order && !o?.shuffled) continue
      c.link.send({ t: 'state', ...d, moves: o && !d.full ? this.game.moves(c.seat, o) : [], ...(o?.shuffled ? { shuffled: o.shuffled } : {}) })
      c.seen = now
    }
  }
  private stand(seat: number, text: string) {
    this.log(seat, text); this.game.leave(seat); delete this.saved.players[seat]; this.gazes.delete(seat); this.left.delete(seat)
    this.s.downloads.keepOnly(this.wanter(seat), new Set())
    if (this.saved.host === seat) this.saved.host = Object.keys(this.saved.players).map(Number)[0] ?? null
    for (const c of [...this.clients]) if (c.seat === seat) { c.link.send({ t: 'gone', text: 'You left the table' }); c.link.close(); this.leave(c) }
    this.tellPlayers(); this.tellState(null); this.changed()
  }
  has(key: string) { return Object.values(this.saved.players).some(p => sameKey(p.key, key)) }
  setPicture(key: string, kind: 'portrait' | 'mat', file: string | null): boolean {
    const p = Object.values(this.saved.players).find(q => sameKey(q.key, key)); if (!p) return false
    p[kind] = file; this.tellPlayers(); this.changed(); return true
  }

  // ---- What players do.
  receive(c: Client, m: Record<string, unknown>) {
    const { seat } = c; if (seat === null || !this.saved.players[seat]) return
    try {
      switch (m.do) {
        case 'gaze': { const gaze = parseGaze(m.gaze); if (gaze) { this.gazes.set(seat, gaze); this.all({ t: 'gaze', seat, gaze }, c) } return }
        case 'say': { const text = typeof m.text === 'string' ? m.text.replace(/\p{C}/gu, ' ').trim().slice(0, 500) : ''; if (text) { this.log(seat, text, true); this.changed() } return }
        case 'roll': return this.roll(seat, m.dice)
        case 'profile': { const p = parseProfile(m.profile); if (p) { Object.assign(this.saved.players[seat], p); this.tellPlayers(); this.changed() } return }
        case 'deck': return this.loadDeck(c, seat, m)
        case 'leave': return this.stand(seat, 'leaves the table')
        case 'remove': {
          const who = m.seat as number
          if (seat !== this.saved.host || !this.saved.players[who]) return
          if (this.online(who)) throw new Refused('You can only remove a player who is not connected')
          return this.stand(who, 'was removed from the table')
        }
      }
      const command = parseCommand(m); if (!command) return
      const o = this.game.act(seat, command)
      if (o.reply && 'peek' in o.reply) c.link.send({ t: 'peek', front: this.front(o.reply.peek.print) })
      if (o.reply && 'browse' in o.reply) c.link.send({ t: 'browse', zone: o.reply.browse, cards: o.reply.cards.map(q => ({ id: q.id, front: this.front(q.print) })) })
      this.after(seat, o)
      if (command.do === 'stat' || command.do === 'restart') this.tellPlayers()
    } catch (e) { if (!(e instanceof Refused)) throw e; c.link.send({ t: 'notice', text: e.message }) }
  }
  private front(print: number) { return this.s.fronts.front(this.game.data.prints[print], PRIORITY.table) }
  private after(seat: number, o: Outcome) { this.tellState(o); for (const t of o.log) this.log(seat, t); this.changed() }
  private roll(seat: number, asked: unknown) {
    const dice = parseDice(asked); if (!dice) return
    const piles = this.game.seats.flatMap(s => this.saved.rules.zones.filter(z => z.key !== HAND).map(z => ({ ...toTable(SEATS[s], z.x, z.z), h: this.game.data.seats[s].piles[z.key].length * (CARD_T + 0.0004) })))
    this.all({ t: 'roll', seat, name: this.saved.players[seat].name, result: roll({ dice, seat, seats: MOST_SEATS, piles }) })
  }
  private loadDeck(c: Client, seat: number, m: Record<string, unknown>) {
    const text = typeof m.text === 'string' ? m.text : typeof m.file === 'string' ? readDeckFile(this.decks(), m.file) : null
    const name = typeof m.name === 'string' ? m.name.replace(/\p{C}/gu, '').slice(0, 80) : ''
    if (!text) throw new Refused('That deck could not be read')
    let d: ReturnType<typeof readDeck>
    try { d = readDeck(text, this.saved.plugin, this.s.db, this.saved.rules) } catch (e) { throw new Refused(`That deck could not be read: ${(e as Error).message}`) }
    if (!d.cards.length) throw new Refused(d.game && d.game !== this.saved.plugin ? `That is a deck for ${d.game}, and this table plays ${this.saved.plugin}` : 'None of the cards in that deck were found')
    const o = this.game.load(seat, d.cards); o.log.push(`loads a deck of ${d.cards.length} cards`)
    this.saved.players[seat].deck = name || 'Deck'
    this.after(seat, o); this.tellPlayers()
    if (d.missing.length) c.link.send({ t: 'notice', text: `Not found: ${d.missing.slice(0, 8).join(', ')}${d.missing.length > 8 ? ` and ${d.missing.length - 8} more` : ''}` })
  }

  // ---- Pictures.
  private wanter = (seat: number) => `game ${this.id} ${seat}`
  /** Queues every missing picture of a player's cards: what is on the table first, then hands, then the tops of piles. */
  private sortPictures() {
    const p = this.s.plugins.installed.get(this.saved.plugin); if (!p) return
    for (const seat of this.game.seats) {
      const want: { path: string; priority: number }[] = [], add = (print: number, priority: number) => { const path = this.s.fronts.face(this.game.data.prints[print]); if (path && p.pictures.state(path) === 'waiting') want.push({ path, priority }) }
      for (const c of this.game.data.table) if (c.owner === seat) add(c.print, PRIORITY.table)
      for (const [zone, pile] of Object.entries(this.game.data.seats[seat].piles)) [...pile].reverse().forEach((c, i) => add(c.print, zone === HAND ? PRIORITY.hand : i < 10 ? PRIORITY.top : PRIORITY.deck))
      p.pictures.wantOnly(this.wanter(seat), want)
    }
    this.countPictures()
  }
  /** Tells players how many pictures of their own cards are still missing. Never which: that would give away the deck. */
  countPictures() {
    const p = this.s.plugins.installed.get(this.saved.plugin); if (!p) return
    for (const c of this.clients) if (c.seat !== null && this.game.data.seats[c.seat]) {
      const s = this.game.data.seats[c.seat], prints = new Set(s.list.map(l => l.print)); let n = 0
      for (const q of prints) { const path = this.s.fronts.face(this.game.data.prints[q]); if (path && p.pictures.state(path) === 'waiting') n++ }
      if (n !== (this.left.get(c.seat) ?? 0)) { this.left.set(c.seat, n); for (const d of this.clients) if (d.seat === c.seat) d.link.send({ t: 'left', n }) }
    }
  }

  // ---- Saving.
  private changed() {
    this.saving ??= setTimeout(() => this.save(), 60)
    this.sorting ??= setTimeout(() => { this.sorting = undefined; this.sortPictures() }, 120)
  }
  save() {
    clearTimeout(this.saving); this.saving = undefined
    this.saved.game = this.game.data
    const to = join(this.s.dir, `${this.id}.json`)
    // A full disk must not end the game; the next action tries again.
    try { writeFileSync(`${to}.part`, JSON.stringify(this.saved), { mode: 0o600 }); renameSync(`${to}.part`, to) } catch (e) { console.error(`Table ${this.id} could not be saved: ${(e as Error).message}`) }
  }
  close() { this.save(); clearTimeout(this.sorting); this.sorting = undefined; for (const s of this.game.seats) this.s.downloads.keepOnly(this.wanter(s), new Set()) }
}

/** All tables. Those nobody sits at are kept on disk only. */
export class Rooms {
  private open = new Map<string, Room>()
  private s: Services
  private made: number[] = []
  constructor(s: Services) { this.s = s; mkdirSync(s.dir, { recursive: true }) }

  create(plugin: string): Room {
    const p = this.s.plugins.installed.get(plugin); if (!p) throw new Refused('That game is not installed')
    this.made = this.made.filter(t => t > Date.now() - 3_600_000)
    if (this.made.length >= 60) throw new Refused('Too many new tables. Try again later')
    this.made.push(Date.now())
    const info = p.data.info
    const rules: Rules = { ...zonesOf(info), stats: info.playerStats, step: plugin === 'pokemon' ? 10 : 1, peek: /^(yes|true|1)$/i.test(info.definitions.ISYOURFACEDOWNVISIBLE ?? '') }
    const room = new Room({ id: secret(9), plugin, rules, players: {}, host: null, game: { prints: [], seats: {}, table: [] }, log: [] }, this.s)
    this.open.set(room.id, room); room.save(); return room
  }
  get(id: string): Room | null {
    if (!/^[\w-]{12}$/.test(id)) return null
    const known = this.open.get(id); if (known) return known
    const file = join(this.s.dir, `${id}.json`); if (!existsSync(file)) return null
    try { const r = new Room(JSON.parse(readFileSync(file, 'utf8')) as Saved, this.s); this.open.set(id, r); return r } catch { return null }
  }
  tick() {
    for (const r of this.open.values()) {
      r.countPictures()
      if (r.empty && Date.now() - r.idleSince > IDLE) { r.close(); this.open.delete(r.id) }
    }
  }
  close() { for (const r of this.open.values()) r.close(); this.open.clear() }
}
