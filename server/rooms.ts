import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseScripts } from '../shared/commands.ts'
import { decode, yes } from '../shared/lackey/text.ts'
import type { LogLine, PlayerInfo, Profile, Proposal, RoomInfo, TableView, ToClient } from '../shared/messages.ts'
import { CARD_T, seats, toTable } from '../shared/layout.ts'
import { layOut, type Ours } from '../shared/ours.ts'
import type { FoundCard, Gaze } from '../shared/types.ts'
import { HAND, zonesOf } from '../shared/zones.ts'
import { type Card, type CardDb, field } from './cardDb.ts'
import { openable, openPack } from './editor.ts'
import { deckFiles, readDeck, readDeckFile } from './decks.ts'
import { type Downloads, PRIORITY } from './downloads.ts'
import type { Fronts } from './fronts.ts'
import { clean, diff, emptyGame, Game, type GameData, type Outcome, parseCommand, parseSpots, type Print, Refused, type Rules, upgrade, withNames } from './game.ts'
import type { Plugins } from './plugins.ts'
import { draw, MOST_DICE, roll } from './roll.ts'
import type { Sounds } from './sounds.ts'

export const MOST_SEATS = 10
const SEATS = seats(MOST_SEATS), LOG = 300, IDLE = 10 * 60_000
interface Player extends Profile { key: string; portrait: string | null; mat: string | null; deck: string | null; /** Written down, not shown to anyone yet. */ secret?: string }
interface Saved { id: string; plugin: string; rules: Rules; players: Record<number, Player>; host: number | null; game: GameData; log: LogLine[] }
/** One open browser window. The room does not care how messages travel. */
export interface Link { send(m: ToClient): void; close(): void }
interface Client { link: Link; seat: number | null; seen: TableView | null }
export interface Services { dir: string; plugins: Plugins; db: CardDb; fronts: Fronts; downloads: Downloads; sounds: Pick<Sounds, 'said'>; /** Our plugins, by the plugin they add to. */ ours: Map<string, Ours> }

const PROPOSALS: Record<Proposal, string> = { 'swap-clockwise': 'pass all hands clockwise', 'swap-counterclockwise': 'pass all hands counterclockwise', 'clear-table': 'clear the whole table', 'shuffle-all': 'shuffle all decks', 'new-game': 'start a new game' }
const random = (bytes: number) => randomBytes(bytes).toString('base64url')
const sameKey = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
export function parseProfile(v: unknown): Profile | null {
  const p = v as Profile | null
  if (!p || typeof p.name !== 'string' || typeof p.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.color)) return null
  const name = p.name.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 24)
  return name ? { name, color: p.color } : null
}
const said = (v: unknown) => (typeof v === 'string' ? clean(v, 500) : '')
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
  private vote: { what: Proposal; by: number; yes: Set<number> } | null = null
  private told = ''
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
        this.saved.players[seat] = { ...profile, key: random(24), portrait: null, mat: null, deck: null }; this.game.sit(seat); this.saved.host ??= seat
      }
    }
    const c: Client = { link, seat, seen: null }; this.clients.add(c)
    const { zones, deck, discard, loads, stats, globals, phases, actions, cardActions, chat, worth, peek, ours } = this.saved.rules, p = this.s.plugins.installed.get(this.saved.plugin)
    const room: RoomInfo = { id: this.id, plugin: this.saved.plugin, zones, deck, discard, loads, stats: stats.map(q => q.label), globals: globals.map(q => q.label), phases, actions, cardActions, chat, worth, peek, ours, back: p ? this.s.fronts.back(p) : '/img/none' }
    link.send({ t: 'welcome', room, you: seat, key: seat === null ? null : this.saved.players[seat].key })
    link.send({ t: 'log', full: true, lines: this.saved.log.slice(-60) })
    this.tellPlayers(); this.tellState(null); link.send({ t: 'table', info: this.game.info() }); this.tellVote(c)
    for (const [s, gaze] of this.gazes) if (s !== seat) link.send({ t: 'gaze', seat: s, gaze })
    if (seat !== null && !known) this.log(seat, 'sits down')
    this.changed(); return c
  }
  leave(c: Client) {
    if (!this.clients.delete(c)) return
    this.idleSince = Date.now()
    if (c.seat !== null && !this.online(c.seat)) this.gazes.delete(c.seat)
    this.tellPlayers(); this.count()
  }
  private online(seat: number) { return [...this.clients].some(c => c.seat === seat) }
  private all(m: ToClient, but?: Client) { for (const c of this.clients) if (c !== but) c.link.send(m) }
  private tellPlayers() {
    const players = Object.entries(this.saved.players).map(([s, p]): PlayerInfo => ({
      seat: Number(s), name: p.name, color: p.color, portrait: p.portrait && `/up/${p.portrait}`, mat: p.mat && `/up/${p.mat}`, online: this.online(Number(s)), stats: this.game.data.seats[Number(s)].stats, damage: this.game.data.seats[Number(s)].damage ?? {}, deck: p.deck,
    }))
    this.all({ t: 'players', players, watching: [...this.clients].filter(c => c.seat === null).length, host: this.saved.host })
  }
  private name = (seat: number) => this.saved.players[seat]?.name ?? 'someone'
  private keep(seat: number | null, text: string, more: { chat?: boolean; sound?: string } = {}): LogLine {
    const line: LogLine = { seat, name: seat === null ? '' : this.name(seat), text: withNames(text, this.name), ...more }
    // Old sounds must not play again for somebody who joins later.
    this.saved.log.push({ ...line, sound: undefined }); if (this.saved.log.length > LOG) this.saved.log.splice(0, this.saved.log.length - LOG)
    return line
  }
  private log(seat: number | null, text: string, more: { chat?: boolean; sound?: string } = {}) { this.all({ t: 'log', lines: [this.keep(seat, text, more)] }) }
  /** The only place where the state of the game leaves the server. Each viewer gets their own version. */
  private tellState(o: Outcome | null) {
    const front = (p: Print) => this.s.fronts.front(p, PRIORITY.table), back = (p: Print) => this.s.fronts.other(p, PRIORITY.table), views = new Map<number | null, TableView>()
    for (const c of this.clients) {
      let now = views.get(c.seat); if (!now) views.set(c.seat, now = this.game.view(c.seat, front, back))
      const d = diff(c.seen, now)
      if (!d.full && !Object.keys(d.zones).length && !d.table.set.length && !d.table.order && !o?.shuffled) continue
      c.link.send({ t: 'state', ...d, moves: o && !d.full ? this.game.moves(c.seat, o) : [], ...(o?.shuffled ? { shuffled: o.shuffled } : {}) })
      c.seen = now
    }
    const info = this.game.info(), text = JSON.stringify(info); if (text !== this.told) { this.told = text; this.all({ t: 'table', info }) }
  }
  private stand(seat: number, text: string) {
    this.log(seat, text); this.vote = null; this.all({ t: 'vote', what: null, by: '', waiting: [], ask: false }); this.game.leave(seat); delete this.saved.players[seat]; this.gazes.delete(seat); this.left.delete(seat)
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
        case 'say': { const text = said(m.text); if (text) { this.log(seat, text, { chat: true, sound: this.s.sounds.said(text) }); this.changed() } return }
        case 'whisper': {
          const text = said(m.text), to = m.to as number; if (!text) return
          if (!Object.hasOwn(this.saved.players, to)) throw new Refused('There is no such player')
          // Only for the two of them; it is not written down anywhere.
          for (const q of this.clients) if (q.seat === seat || q.seat === to) q.link.send({ t: 'whisper', from: this.name(seat), to: this.name(to), text })
          return
        }
        case 'secret': { const text = said(m.text); if (text) { this.saved.players[seat].secret = text; this.log(seat, 'writes down a secret message. It can be shown later with /reveal, but not changed unseen'); this.changed() } return }
        case 'reveal': { const p = this.saved.players[seat]; if (!p.secret) throw new Refused('Write one first with /secret'); this.log(seat, `shows the secret message: "${p.secret}"`, { sound: 'revealingzone' }); delete p.secret; this.changed(); return }
        case 'roll': return this.roll(seat, m.sides, m.n)
        case 'random': {
          const { low, high, n } = m as Record<string, number>; if (![low, high].every(q => Number.isInteger(q) && Math.abs(q) <= 1e9) || low > high || !Number.isInteger(n) || n < 1 || n > 100) throw new Refused('Give a smaller and a larger number, like /random 1,100')
          this.log(seat, `: random ${n > 1 ? 'numbers' : 'number'} from ${low} to ${high}: ${Array.from({ length: n }, () => randomInt(low, high + 1)).join(', ')}`, { sound: 'rolldie' }); this.changed(); return
        }
        case 'pick': { const all = this.game.seats; this.log(seat, `lets chance pick a player: ${this.name(all[randomInt(all.length)])}`, { sound: 'alert' }); this.changed(); return }
        case 'spawn': return this.spawn(seat, m)
        case 'tokens': return c.link.send({ t: 'tokens', cards: this.tokens(seat) })
        case 'propose': {
          const what = m.what as Proposal; if (typeof what !== 'string' || !Object.hasOwn(PROPOSALS, what)) return
          if (this.vote) throw new Refused('Another question is still open')
          this.vote = { what, by: seat, yes: new Set([seat]) }; this.count(); if (this.vote) this.log(seat, `asks everybody to ${PROPOSALS[what]}`, { sound: 'alert' })
          return
        }
        case 'agree': {
          if (!this.vote) return
          if (m.yes === true) this.vote.yes.add(seat); else { this.log(seat, seat === this.vote.by ? 'takes the question back' : `does not want to ${PROPOSALS[this.vote.what]}`); this.vote = null }
          return this.count()
        }
        case 'profile': { const p = parseProfile(m.profile); if (p) { Object.assign(this.saved.players[seat], p); this.tellPlayers(); this.changed() } return }
        case 'deck': return this.loadDeck(c, seat, m)
        case 'pack': {
          const zone = this.saved.rules.zones.find(z => z.key === m.to), pack = this.s.plugins.installed.get(this.saved.plugin)?.data.packs.find(k => k.title === m.title && openable(k)); if (!zone || !pack) return
          const { cards } = openPack(this.s.db, this.saved.plugin, pack); if (!cards.length) throw new Refused('No cards were found for this pack')
          return this.after(seat, this.game.add(seat, cards.map(q => ({ plugin: q.plugin, name: q.name, set: q.set, faces: q.faces, fields: q.fields })), zone.key, `opens a pack of ${pack.title}`))
        }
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
      if (o.reply && 'browse' in o.reply) c.link.send({ t: 'browse', zone: o.reply.browse, cards: o.reply.cards.map(q => ({ id: q.id, front: this.front(q.print) })), part: o.reply.part })
      if (o.shown) { const { to, from, brief } = o.shown, cards = o.shown.cards.map(q => this.front(q.print)); for (const q of this.clients) if ((brief || q.seat !== seat) && (to === null || q.seat === to)) q.link.send({ t: 'shown', by: this.name(seat), from, cards, ...(brief ? { brief } : {}) }) }
      this.after(seat, o)
      if (command.do === 'stat' || command.do === 'damage' || command.do === 'restart') this.tellPlayers()
    } catch (e) { if (!(e instanceof Refused)) throw e; c.link.send({ t: 'notice', text: e.message }) }
  }
  private front(print: number) { return this.s.fronts.front(this.game.data.prints[print], PRIORITY.table) }
  private after(seat: number, o: Outcome) { this.tellState(o); for (const l of o.log) this.log(seat, l.text, l.sound ? { sound: l.sound } : {}); this.changed() }
  private roll(seat: number, sides: unknown, n: unknown) {
    if (!Number.isInteger(sides) || (sides as number) < 2 || (sides as number) > 1e6 || !Number.isInteger(n) || (n as number) < 1 || (n as number) > 200) return
    const s = sides as number, k = n as number, { values, dice } = draw(s, k), heads = values.filter(Boolean).length
    const text = s === 2 ? `flips ${k > 1 ? `${k} coins` : 'a coin'}: ${k > 10 ? '' : values.map(v => (v ? 'heads' : 'tails')).join(', ')}${k > 1 ? `${k > 10 ? '' : ' – '}${heads} × heads` : ''}`
      : `rolls ${k > 1 ? `${k} D${s}` : `a D${s}`}: ${values.join(', ')}${k > 1 ? ` – ${values.reduce((a, b) => a + b, 0)} together` : ''}`
    // More dice than fit on a mat are only counted.
    if (dice.length > MOST_DICE) { this.log(seat, text, { sound: s === 2 ? 'flipcoin' : 'rolldie' }); this.changed(); return }
    const piles = this.game.seats.flatMap(s => this.saved.rules.zones.filter(z => z.key !== HAND && !z.shared).map(z => ({ ...toTable(SEATS[s], z.x, z.z), h: z.grid ? 0 : this.game.data.seats[s].piles[z.key].length * (CARD_T + 0.0004) })))
    this.all({ t: 'roll', seat, name: this.name(seat), text, result: roll({ dice, seat, seats: MOST_SEATS, piles, coin: this.saved.rules.ours?.coin }) })
    this.keep(seat, text); this.changed()
  }
  /** A vote is over once everybody who is here agrees. */
  private count() {
    const v = this.vote; if (v && this.game.seats.every(s => v.yes.has(s) || !this.online(s))) {
      this.vote = null; const o = this.game.carryOut(v.what); this.tellState(o); for (const l of o.log) this.log(null, l.text, l.sound ? { sound: l.sound } : {}); this.tellPlayers(); this.changed()
    }
    for (const c of this.clients) this.tellVote(c)
  }
  private tellVote(c: Client) {
    const v = this.vote; if (!v) return c.link.send({ t: 'vote', what: null, by: '', waiting: [], ask: false })
    c.link.send({ t: 'vote', what: v.what, by: this.name(v.by), waiting: this.game.seats.filter(s => this.online(s) && !v.yes.has(s)).map(this.name), ask: c.seat !== null && !v.yes.has(c.seat) })
  }
  /** The card a script means: "[set] Name" is the whole name in some plugins, a set and a name in others. */
  private named(name: string): Card | undefined {
    const { db } = this.s, { plugin } = this.saved, m = /^\[([^\]]+)\]\s*(.+)$/.exec(name)
    return db.find(plugin, { name }) ?? (m ? db.find(plugin, { name: m[2], set: m[1] }) : undefined)
  }
  private spawn(seat: number, m: Record<string, unknown>) {
    const at = parseSpots(m.at, 50), name = typeof m.name === 'string' ? clean(m.name, 200) : ''; if (!at) return
    const got = Number.isInteger(m.card) ? this.s.db.get(m.card as number) : name ? this.named(name) : undefined
    if (!got && !name || got && got.plugin !== this.saved.plugin) return
    const print: Print = got ? { plugin: got.plugin, name: got.name, set: got.set, faces: got.faces, fields: got.fields } : { plugin: this.saved.plugin, name, set: '', faces: [], fields: {} }
    this.after(seat, this.game.spawn(seat, print, at))
  }
  /** Everything the cards of a player's own deck can make. */
  private tokens(seat: number): FoundCard[] {
    const { prints, seats } = this.game.data, names = new Set([...new Set(seats[seat].list.map(l => l.print))].flatMap(p => parseScripts(field(prints[p], 'script')).flatMap(s => [...s.line.matchAll(/\/spawn(?:x\w+)? +([^;]+)/gi)].map(q => q[1].trim()))))
    return [...names].flatMap(n => { const c = this.named(n); return c ? [{ id: c.id, set: c.set, front: this.s.fronts.front(c, PRIORITY.browsing) }] : [] }).sort((a, b) => a.front.name.localeCompare(b.front.name))
  }
  private loadDeck(c: Client, seat: number, m: Record<string, unknown>) {
    const text = typeof m.text === 'string' ? m.text : typeof m.file === 'string' ? readDeckFile(this.decks(), m.file) : null
    const name = typeof m.name === 'string' ? m.name.replace(/\p{C}/gu, '').slice(0, 80) : ''
    if (!text) throw new Refused('That deck could not be read')
    let d: ReturnType<typeof readDeck>
    try { d = readDeck(text, this.saved.plugin, this.s.db, this.saved.rules) } catch (e) { throw new Refused(`That deck could not be read: ${(e as Error).message}`) }
    if (!d.cards.length) throw new Refused(d.game && d.game !== this.saved.plugin ? `That is a deck for ${d.game}, and this table plays ${this.saved.plugin}` : 'None of the cards in that deck were found')
    const o = this.game.load(seat, d.cards); o.log.push({ text: `loads a deck of ${d.cards.length} cards`, sound: 'shuffle' })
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
      for (const pile of Object.values(this.game.data.shared)) for (const c of pile) if (c.owner === seat) add(c.print, PRIORITY.top)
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
    const room = new Room({ id: random(9), plugin, rules: this.rules(plugin), players: {}, host: null, game: emptyGame(), log: [] }, this.s)
    this.open.set(room.id, room); room.save(); return room
  }
  private rules(plugin: string): Rules {
    const { info } = this.s.plugins.installed.get(plugin)!.data, d = info.definitions, chat = join(this.s.plugins.folder(plugin, 'files'), 'defaultchat.txt')
    return this.withOurs(plugin, {
      ...zonesOf(info), version: 2, stats: info.playerStats, globals: info.globalStats, phases: info.phases, actions: info.actions, cardActions: info.cardActions,
      chat: existsSync(chat) ? decode(readFileSync(chat)).split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 40) : [],
      worth: {}, ours: null, peek: yes(d.ISYOURFACEDOWNVISIBLE), backs: yes(d.ISALLOWINGMULTIPLECARDBACKS),
    })
  }
  /** Adds our plugin to the rules of a table. An older table gets it too: no card has to move for that. */
  private withOurs(plugin: string, rules: Rules): Rules {
    const ours = this.s.ours.get(plugin); if (!ours) return { ...rules, ours: rules.ours ?? null }
    const { set, missing } = layOut(rules, ours); if (missing.length) console.error(`Our ${plugin} plugin names zones that Lackey's no longer has: ${missing.join(', ')}`)
    const more = (ours.stats ?? []).filter(q => !rules.stats.some(r => r.label === q.label))
    const cardActions = rules.cardActions.map(a => { const name = a.kind === 'ADDCOUNTER' && ours.counters[a.color ?? 'white']?.name; return name ? { ...a, label: name } : a })
    return { ...set, cardActions, stats: [...rules.stats, ...more], ours, worth: Object.fromEntries(Object.entries(ours.counters).flatMap(([c, v]) => (v.worth ? [[c, v.worth]] : []))) }
  }
  /** Reads a saved table, also one from an earlier version. */
  private read(file: string): Saved {
    const s = JSON.parse(readFileSync(file, 'utf8')) as Saved; if (s.rules.version === 2) return { ...s, rules: this.withOurs(s.plugin, s.rules) }
    const { zones, deck, discard, loads } = s.rules
    // The zones stay as they were, because the cards lie in them.
    const now = this.rules(s.plugin); s.game = upgrade(s.game)
    return { ...s, rules: this.withOurs(s.plugin, { ...now, zones: zones.map(z => ({ ...z, shared: z.shared ?? false })), deck, discard, loads }) }
  }
  get(id: string): Room | null {
    if (!/^[\w-]{12}$/.test(id)) return null
    const known = this.open.get(id); if (known) return known
    const file = join(this.s.dir, `${id}.json`); if (!existsSync(file)) return null
    try { const r = new Room(this.read(file), this.s); this.open.set(id, r); return r } catch (e) { console.error(`Table ${id} could not be opened: ${(e as Error).message}`); return null }
  }
  tick() {
    for (const r of this.open.values()) {
      r.countPictures()
      if (r.empty && Date.now() - r.idleSince > IDLE) { r.close(); this.open.delete(r.id) }
    }
  }
  close() { for (const r of this.open.values()) r.close(); this.open.clear() }
}
