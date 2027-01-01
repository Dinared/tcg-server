import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseScripts } from '../shared/commands.ts'
import { decode, yes } from '../shared/lackey/text.ts'
import { CARD_T, HOME, seats, tableTop, toTable } from '../shared/layout.ts'
import { type Cry, type LogLine, type PlayerInfo, type Profile, type Proposal, type RoomInfo, type TableInfo, type TableView, type ToClient, unnamed, type VoiceServer, WATCHERS } from '../shared/messages.ts'
import type { TrackTiming } from '../shared/music.ts'
import { kindOf, layOut, type Ours } from '../shared/ours.ts'
import type { FoundCard, Gaze, TableInfoLine } from '../shared/types.ts'
import { HAND, zonesOf } from '../shared/zones.ts'
import { type Card, type CardDb, field } from './cardDb.ts'
import { openable, openPack } from './editor.ts'
import { deckFiles, deckFolders, readDeck, readDeckFile } from './decks.ts'
import { type Downloads, PRIORITY } from './downloads.ts'
import type { Fronts } from './fronts.ts'
import { locate, type Mention, type Mentions } from './mentions.ts'
import { clean, diff, emptyGame, Game, type GameCard, type GameData, type Outcome, parseCommand, parseSpots, type Print, Refused, type Rules, upgrade, withNames } from './game.ts'
import { Limit } from './limits.ts'
import { MUSIC_INTERVAL, RoomMusic, type SavedMusicTimeline } from './music.ts'
import { scores, type MusicInput } from './modes/cardMusic.ts'
import type { Plugins } from './plugins.ts'
import { Recorder } from './recorder.ts'
import { diceFor, draw, type Drawn, MOST_DICE, roll } from './roll.ts'
import type { Voices } from './sources.ts'

export const MOST_SEATS = 10
const SEATS = seats(MOST_SEATS), LOG = 300, IDLE = 10 * 60_000, MOST_HERE = 40, MOST_SAVES = 20, LONGEST_SIGNAL = 20_000
/** Faces touch at less than 1. Heads move on while messages travel, so eyes may be this far apart when a touch is told. */
const BUMP_REACH = 3
/** Both sides may notice the same touch, one a little later. */
const BUMP_MS = 500
interface Player extends Profile { key: string; portrait: string | null; mat: string | null; deck: string | null; /** Written down, not shown to anyone yet. */ secret?: string }
/** A line of the log as it is kept: what it names is looked up again for whoever reads it. */
type Line = Omit<LogLine, 'links'> & { links?: Mention[] }
interface Saved { id: string; plugin: string; rules: Rules; players: Record<number, Player>; host: number | null; game: GameData; log: Line[]; music?: { timeline: SavedMusicTimeline; input: unknown }; /** Never the password itself. */ password?: { salt: string; hash: string } | null; /** Nobody may watch. */ playersOnly?: boolean }
/** A game put aside under a name. Kept in a file of its own, as it can be large and rarely changes. */
interface Aside { name: string; at: number; by: string; players: Record<number, { name: string; deck: string | null }>; game: GameData }
/** One open browser window. The room does not care how messages travel. */
export interface Link { send(m: ToClient): void; close(): void }
/** Nothing of those who only watch is kept once they are gone. */
interface Watcher extends Profile { n: number; key: string; portrait: string | null }
/** Somebody who watches without a profile. The key is the one they came with, which can be that of a seat they once had, so nothing made from it is told to anybody. */
interface Unnamed { n: number; id: string; key: string | null }
type Gone = Extract<ToClient, { t: 'gone' }>
interface Client { link: Link; seat: number | null; watcher: Watcher | null; unnamed: Unnamed | null; seen: TableView | null; /** What they were last told about the setup. */ asked: string; /** And about the cards they can play. Null until they were told anything. */ playable: string | null }
export interface Services { dir: string; plugins: Plugins; db: CardDb; fronts: Fronts; mentions: Mentions; downloads: Downloads; /** By plugin. */ voices?: Map<string, Pick<Voices, 'open' | 'of'>>; /** Our plugins, by the plugin they add to. */ ours: Map<string, Ours>; /** Where friends reach this server, if that was set. */ address?: string | null; /** Help browsers connect their voices. */ voice?: VoiceServer[]; /** Folder for recordings of every table, if they are wanted. */ records?: string | null }

const PROPOSALS: Record<Proposal, string> = { 'swap-clockwise': 'pass all hands clockwise', 'swap-counterclockwise': 'pass all hands counterclockwise', 'clear-table': 'clear the whole table', 'shuffle-all': 'shuffle all decks', 'new-game': 'start a new game', load: 'go back to a saved game' }
const random = (bytes: number) => randomBytes(bytes).toString('base64url')
const sameKey = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
/** Tells people apart for everybody, without giving their key away. */
const idOf = (key: string) => createHash('sha256').update(key).digest('base64url').slice(0, 12)
const hashed = (password: string, salt: string) => scryptSync(password.normalize(), salt, 32).toString('base64url')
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
/** A place on the table, or null for none. Undefined when it is neither. */
export function parseReach(v: unknown): [number, number] | null | undefined {
  if (v === null) return null
  return Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && Math.abs(n) <= 60) ? [Math.round(v[0] * 100) / 100, Math.round(v[1] * 100) / 100] : undefined
}

export class Room {
  readonly saved: Saved
  readonly game: Game
  private s: Services
  private clients = new Set<Client>()
  private gazes = new Map<number, Gaze>()
  /** Hands that are away from their cards, and the window that said so. */
  private reaches = new Map<number, { c: Client; at: [number, number] }>()
  /** When two faces touched last, by their seats. */
  private bumps = new Map<string, { at: number; hard: boolean }>()
  private voices = new Map<Client, { id: string; muted: boolean; listens: boolean }>()
  private left = new Map<number, number>()
  private vote: { what: Proposal; by: number; yes: Set<number>; name?: string } | null = null
  private told = ''
  private saving: NodeJS.Timeout | undefined; private sorting: NodeJS.Timeout | undefined
  /** Wrong passwords: a few in a row, then one every ten seconds, for all who try together. */
  private wrong = new Limit(8, 0.1)
  /** Those the host sent away, by `idOf`. They can neither watch nor sit down. Forgotten when the table is closed, like everything about those who watch. */
  private away = new Set<string>()
  private gone = false
  /** What lay face up when the players were last told. */
  private lying: Map<string, boolean>
  private record: Recorder | null = null
  private music?: { timeline: RoomMusic<TrackTiming>; input: MusicInput }
  private failedMusic?: string
  private lastMusic = -Infinity
  idleSince = Date.now()

  constructor(saved: Saved, s: Services) { this.saved = saved; this.s = s; this.game = new Game(saved.rules, saved.game)
    if (this.score) this.game.data.music ??= { seed: randomUUID() }
    this.game.before = name => { const o = saved.rules.ours; return o ? [...new Set(this.s.db.printings(saved.plugin, name).flatMap(fields => kindOf(o, fields).from ?? []))] : [] }
    // Read once for each edition of the cards; with no cards known, nothing is blocked.
    this.game.evolves = name => { const o = saved.rules.ours, from = o && this.s.db.evolvedFrom(saved.plugin, fields => (kindOf(o, fields).from ?? '').toLowerCase().split(' or ').map(n => n.trim())); return !from || !from.size || from.has(name) }
    this.lying = this.hosts()
    if (saved.rules.ours?.cries) void s.voices?.get(saved.plugin)?.open()
    if (s.records) {
      this.record = new Recorder(s.records, saved.id); const { zones, stats, globals, phases } = saved.rules
      this.record.write('open', { plugin: saved.plugin, zones: zones.map(z => z.key), stats: stats.map(q => q.label), globals: globals.map(q => q.label), phases, players: Object.entries(saved.players).map(([seat, p]) => ({ seat: Number(seat), name: p.name, deck: p.deck })) }); this.record.state(this.game.data)
    }
  }
  get id() { return this.saved.id }
  get here() { return this.clients.size }
  get empty() { return !this.clients.size }
  private decks() { return deckFolders(this.s.plugins, this.saved.plugin) }
  deckNames() { return deckFiles(this.decks()) }

  // ---- Who is here.
  /** Whether someone may come in. Those who sit here already need no password. */
  admits(key: string | null, password: unknown): 'yes' | 'full' | string {
    const p = this.saved.password
    // `join` tells those who were sent away, who need not try a password first.
    if (key && (this.has(key) || this.away.has(idOf(key)))) return 'yes'
    if (this.clients.size >= MOST_HERE) return 'full'
    if (!p) return 'yes'
    if (typeof password !== 'string' || !password) return 'This table has a password'
    if (!this.wrong.ok('')) return 'Too many tries. Wait a moment'
    if (password.length > 200 || !sameKey(hashed(password, p.salt), p.hash)) return 'That is not the password'
    this.wrong = new Limit(8, 0.1); return 'yes'
  }
  setPassword(password: string) { const salt = random(12); this.saved.password = password ? { salt, hash: hashed(password.slice(0, 200), salt) } : null }
  /** Opens a connection. A right key gives the seat back; otherwise a profile takes a new seat, unless they only want to `watch`. Those who watch without a profile are only a number. Null when they may not be here. */
  join(link: Link, key: string | null, profile: Profile | null, watch = false): Client | null {
    const known = key ? Object.entries(this.saved.players).find(([, p]) => sameKey(p.key, key)) : undefined
    let seat = known ? Number(known[0]) : null; const sits = !!profile && !watch
    if (seat === null && key && this.away.has(idOf(key))) { link.send({ t: 'gone', text: 'The host has sent you away from this table. You can neither watch nor sit down here', away: true }); link.close(); return null }
    if (seat === null && sits) {
      seat = [...Array(MOST_SEATS).keys()].find(i => !this.saved.players[i]) ?? null
      if (seat !== null) {
        this.saved.players[seat] = { ...profile, key: random(24), portrait: null, mat: null, deck: null }; this.game.sit(seat); this.saved.host ??= seat
      }
    }
    if (seat === null) {
      if (this.saved.playersOnly) { link.send({ t: 'gone', text: `${sits ? 'All seats are taken, and you' : 'You'} cannot watch: the host keeps this table to players only` }); link.close(); return null }
      if (sits) link.send({ t: 'notice', text: 'All seats are taken, so you are watching' })
    }
    const free = (from: number, taken: (c: Client) => number | undefined) => { let n = from; while ([...this.clients].some(q => taken(q) === n)) n++; return n }, old = key && /^[\w-]{32}$/.test(key) ? key : null
    const watcher = seat === null && profile ? { ...profile, n: free(WATCHERS, q => q.watcher?.n), key: old ?? random(24), portrait: null } : null
    const c: Client = { link, seat, watcher, unnamed: seat === null && !profile ? { n: free(1, q => q.unnamed?.n), id: random(9), key: old } : null, seen: null, asked: 'null', playable: null }; this.clients.add(c); this.record?.write('comes', { seat, name: seat === null ? null : this.name(seat) })
    const { zones, deck, discard, loads, stats, globals, phases, actions, cardActions, chat, worth, peek, ours } = this.saved.rules, p = this.s.plugins.installed.get(this.saved.plugin)
    const room: RoomInfo = { id: this.id, mode: 'card', plugin: this.saved.plugin, zones, deck, discard, loads, stats: stats.map(q => q.label), globals: globals.map(q => q.label), phases, actions, cardActions, chat, worth, peek, ours, back: p ? this.s.fronts.back(p) : '/img/none', address: this.s.address ?? null }
    link.send({ t: 'welcome', room, you: seat, head: watcher?.n ?? null, key: seat === null ? watcher?.key ?? null : this.saved.players[seat].key, now: Date.now() })
    link.send({ t: 'log', full: true, lines: this.saved.log.slice(-60).map(this.linked) })
    if (this.record) link.send({ t: 'log', lines: [{ seat: null, name: '', text: 'This table is recorded: everything done or written here, whispers and secret messages too, but not your voices' }] })
    this.tellPlayers(); this.tellState(null, false, c); link.send({ t: 'table', info: this.game.info() }); this.tellVote(c)
    for (const [s, gaze] of this.gazes) if (s !== seat) link.send({ t: 'gaze', seat: s, gaze })
    for (const [s, { at }] of this.reaches) if (s !== seat) link.send({ t: 'reach', seat: s, at })
    if (this.voices.size) this.tellVoices(c)
    if (seat !== null && !known) this.log(seat, 'sits down')
    this.changed(); return c
  }
  leave(c: Client) {
    if (!this.clients.delete(c)) return
    this.idleSince = Date.now(); this.record?.write('goes', { seat: c.seat })
    if (c.seat !== null && !this.online(c.seat)) this.gazes.delete(c.seat)
    if (c.watcher) this.gazes.delete(c.watcher.n)
    if (c.seat !== null && this.reaches.get(c.seat)?.c === c) this.reach(c, c.seat, null)
    if (this.voices.delete(c)) this.tellVoices()
    this.tellPlayers(); this.count()
    const music = this.music
    if (this.empty && music) {
      this.withMusic(() => music.timeline.pause(performance.now() / 1000))
      this.save()
    }
  }
  private online(seat: number) { return [...this.clients].some(c => c.seat === seat) }
  private all(m: ToClient, but?: Client) { for (const c of this.clients) if (c !== but) c.link.send(m) }
  private tellVoices(only?: Client) {
    const voices = [...this.voices].map(([c, v]) => ({ id: v.id, seat: c.seat ?? c.watcher!.n, muted: v.muted, ...(v.listens ? { listens: true as const } : {}) }))
    for (const c of only ? [only] : this.clients) { const you = this.voices.get(c)?.id ?? null; c.link.send({ t: 'voice', voices, you, servers: you ? this.s.voice ?? [] : [] }) }
  }
  private tellPlayers() {
    const players = Object.entries(this.saved.players).map(([s, p]): PlayerInfo => ({
      seat: Number(s), id: idOf(p.key), name: p.name, color: p.color, portrait: p.portrait && `/up/${p.portrait}`, mat: p.mat && `/up/${p.mat}`, online: this.online(Number(s)), stats: this.game.data.seats[Number(s)].stats, damage: this.game.data.seats[Number(s)].damage ?? {}, deck: p.deck,
    }))
    this.all({ t: 'players', players, watching: [...this.clients].filter(c => c.seat === null).length, watchers: [...this.clients].flatMap(({ watcher: w }) => (w ? [{ seat: w.n, id: idOf(w.key), name: w.name, color: w.color, portrait: w.portrait && `/up/${w.portrait}` }] : [])), unnamed: [...this.clients].flatMap(({ unnamed: u }) => (u ? [{ id: u.id, n: u.n }] : [])), host: this.saved.host, locked: !!this.saved.password, playersOnly: !!this.saved.playersOnly })
  }
  private name = (seat: number) => this.saved.players[seat]?.name ?? 'someone'
  private linked = ({ links, ...line }: Line): LogLine => { const l = this.s.mentions.links(this.saved.plugin, links); return l.length ? { ...line, links: l } : line }
  /** `cards` are those the text names. In what people say they are looked for. */
  private keep(seat: number | null, text: string, more: Partial<LogLine> = {}, cards: Print[] = []): LogLine {
    const line: Line = { seat, name: seat === null ? '' : this.name(seat), text: withNames(text, this.name), ...more, links: undefined }, links = more.chat ? this.s.mentions.find(this.saved.plugin, line.text) : locate(line.text, cards); if (links.length) line.links = links; else delete line.links
    // Old sounds and spoken messages must not play again for somebody who joins later.
    this.saved.log.push({ ...line, sound: undefined, aloud: undefined, lang: undefined }); this.record?.write('log', { ...line, links: undefined }); if (this.saved.log.length > LOG) this.saved.log.splice(0, this.saved.log.length - LOG)
    return this.linked(line)
  }
  private log(seat: number | null, text: string, more: Partial<LogLine> = {}, cards: Print[] = []) { this.all({ t: 'log', lines: [this.keep(seat, text, more, cards)] }) }
  /** Somebody without a seat says something, which everybody's browser reads out if it is `aloud`. Only the host can let them. */
  speak(name: string, text: string, lang?: string, aloud = true) {
    const who = clean(name, 24), what = said(text); if (!who || !what) throw new Refused('Give a name and a text')
    if (Object.values(this.saved.players).some(p => p.name.toLowerCase() === who.toLowerCase())) throw new Refused('A player has that name')
    this.log(null, what, { name: who, chat: true, ...(aloud ? { aloud } : {}), ...(aloud && lang && /^[a-z]{2,3}(-[a-z\d]{2,8})*$/i.test(lang) ? { lang } : {}) }); this.changed()
  }
  /** Writes down which rules did what. Only for the recording, as it can name hidden cards. */
  private why() { const runs = this.game.trace.take(); if (runs.length) this.record?.write('rules', { runs }) }
  /** The only place where the state of the game leaves the server. Each viewer gets their own version. */
  /** What lies face up, and whether it lies there by itself instead of being attached. */
  private hosts() { return new Map([...this.game.faceUp()].map(([id, c]) => [id, !c.on])) }
  /** Which cards a viewer hears: those that fall, which everybody sees in the discard pile, and then those of `played` that they see. */
  private cries(played: GameCard[]): (viewer: number | null) => Cry[] {
    const voices = this.s.voices?.get(this.saved.plugin), { rules, data } = this.game, { ours } = rules; if (!ours?.cries || !voices) return () => []
    const of = (c: GameCard) => { const p = data.prints[c.print]; return ours.vitals?.kinds.includes(kindOf(ours, p.fields).kind ?? '') ? voices.of(p.name) : [] }
    const fallen = Object.values(data.seats).flatMap(s => s.piles[rules.discard ?? ''] ?? []).filter(c => this.lying.get(c.id)).flatMap(of).map((n): Cry => ({ n, low: true }))
    return viewer => [...fallen, ...played.filter(c => this.game.sees(viewer, c)).flatMap(of).map((n): Cry => ({ n }))]
  }
  private tellState(o: Outcome | null, playing = false, joining?: Client) {
    this.record?.state(this.game.data); this.why()
    // Cards that came with a saved game or were hidden for a while are not played now.
    const lying = this.game.faceUp(), played = playing ? [...lying.values()].filter(q => !this.lying.has(q.id) && !q.on) : []; 
    const cries = playing ? this.cries(played) : () => []; this.lying = this.hosts()
    const front = (p: Print, inPlay: boolean) => this.s.fronts.front(p, PRIORITY.table, inPlay), back = (p: Print) => this.s.fronts.other(p, PRIORITY.table), views = new Map<number | null, TableView>()
    for (const c of this.clients) {
      let now = views.get(c.seat); if (!now) views.set(c.seat, now = this.game.view(c.seat, front, back))
      const d = diff(c.seen, now), seen = played.filter(q => this.game.sees(c.seat, q)).map(q => q.id), heard = cries(c.seat), cue = playing && o && !d.full ? this.game.cueFor(c.seat, o, p => this.s.fronts.front(p, PRIORITY.table).text) : undefined, actions = playing && o && !d.full ? this.game.actionsFor(c.seat, o, (p, inPlay) => this.s.fronts.front(p, PRIORITY.table, inPlay)) : []
      if (!d.full && !Object.keys(d.zones).length && !d.table.set.length && !d.table.order && !o?.shuffled && !cue && !actions.length) continue
      c.link.send({ t: 'state', ...d, moves: o && !d.full ? this.game.moves(c.seat, o) : [], ...(o?.shuffled ? { shuffled: o.shuffled } : {}), ...(seen.length ? { played: seen } : {}), ...(heard.length ? { cries: heard } : {}), ...(cue ? { cue } : {}), ...(actions.length ? { actions } : {}) })
      c.seen = now
    }
    const info = this.game.info(), text = JSON.stringify(info); if (text !== this.told) { this.told = text; this.all({ t: 'table', info }) }
    this.withMusic(() => this.tellMusic(info, joining))
    for (const c of this.clients) {
      const now = this.game.asked(c.seat), words = (s: string) => withNames(s, this.name)
      const asked = now && { question: now.question && { ...now.question, choices: now.question.choices.map(q => ({ ...q, label: words(q.label) })), cards: now.question.cards?.map(({ card, ok, on }) => ({ id: card.id, ok, front: card.zone === 'table' && !card.up ? { url: '', name: '', text: '' } : this.front(card.print), ...(on ? { on } : {}) })) }, card: now.card, waiting: now.waiting.map(words) }, text = JSON.stringify(asked); if (text !== c.asked) { c.asked = text; c.link.send({ t: 'asked', asked }) }
      // Only a player at the table is told, and again whenever what they can do changes, even if the same cards glow.
      if (c.seat !== null) { const { cards, options } = this.game.availability(c.seat), glow = JSON.stringify({ cards, options }); if (glow !== c.playable) { c.playable = glow; c.link.send({ t: 'playable', cards, options }) } }
    }
  }
  private stand(seat: number, text: string, bye: Gone = { t: 'gone', text: 'You left the table' }) {
    this.log(seat, text); this.vote = null; this.all({ t: 'vote', what: null, by: '', waiting: [], ask: false }); this.game.leave(seat); delete this.saved.players[seat]; this.gazes.delete(seat); this.left.delete(seat)
    this.s.downloads.keepOnly(this.wanter(seat), new Set())
    if (this.saved.host === seat) this.saved.host = Object.keys(this.saved.players).map(Number)[0] ?? null
    for (const c of [...this.clients]) if (c.seat === seat) { c.link.send(bye); c.link.close(); this.leave(c) }
    this.tellPlayers(); this.tellState(null); this.changed()
  }
  /** Sends away those who watch, all of them or only some. */
  private sendAway(bye: Gone, which: (c: Client) => boolean = () => true) { for (const c of [...this.clients]) if (c.seat === null && which(c)) { c.link.send(bye); c.link.close(); this.leave(c) } }
  has(key: string) { return Object.values(this.saved.players).some(p => sameKey(p.key, key)) }
  /** Those who watch, by the key they got; several when one browser has several windows. It only tells who they are and opens nothing. */
  private watchers(key: string) { return [...this.clients].flatMap(({ watcher: w }) => (w && sameKey(w.key, key) ? [w] : [])) }
  /** Whether somebody with this key may share pictures here. */
  knows(key: string) { return this.has(key) || !!this.watchers(key).length }
  /** Pictures that are not in the saved table. */
  get passing() { return [...this.clients].flatMap(c => c.watcher?.portrait ?? []) }
  setPicture(key: string, kind: 'portrait' | 'mat', file: string | null): boolean {
    const p = Object.values(this.saved.players).find(q => sameKey(q.key, key))
    if (!p) { const all = kind === 'portrait' ? this.watchers(key) : []; if (!all.length) return false; for (const w of all) w.portrait = file; this.tellPlayers(); return true }
    p[kind] = file; this.tellPlayers(); this.changed(); return true
  }

  // ---- What players and those who watch do.
  private gaze(c: Client, seat: number, m: Record<string, unknown>) { const gaze = parseGaze(m.gaze); if (gaze) { this.gazes.set(seat, gaze); this.all({ t: 'gaze', seat, gaze }, c) } }
  /** Only passed on to those who are here: it is neither saved nor recorded. */
  private reach(c: Client, seat: number, v: unknown) {
    const at = parseReach(v); if (at === undefined) return
    if (at) {
      const p = toTable(SEATS[seat], ...at), t = tableTop(this.game.seats, this.saved.rules.zones); if (p.x < t.left || p.x > t.right || Math.abs(p.z) > t.depth / 2) return
      this.reaches.set(seat, { c, at })
    // Another window of the same player may be the one that holds something.
    } else if (this.reaches.get(seat)?.c === c) this.reaches.delete(seat); else return
    this.all({ t: 'reach', seat, at }, c)
  }
  /** Where somebody's eyes are on the table, or null if they are not here or never said so. */
  private eyes(seat: number): [number, number, number] | null {
    const at = this.gazes.get(seat)?.eye; if (!Object.hasOwn(this.saved.players, seat)) return at ? [at[0], at[1], at[2]] : null
    const [x, y, z] = at ?? [0, HOME.y, HOME.back], p = toTable(SEATS[seat], x, z); return [p.x, y, p.z]
  }
  private bump(seat: number, m: Record<string, unknown>) {
    const other = m.seat, hard = m.hard === true; if (typeof other !== 'number' || other === seat) return
    const a = this.eyes(seat), b = this.eyes(other); if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > BUMP_REACH) return
    const pair: [number, number] = seat < other ? [seat, other] : [other, seat], key = pair.join(), last = this.bumps.get(key), now = Date.now()
    // A bang still counts when the other side took it for a kiss.
    if (last && now - last.at < BUMP_MS && (last.hard || !hard)) return
    this.bumps.set(key, { at: now, hard }); this.all({ t: 'bump', seats: pair, hard })
  }
  private voice(c: Client, m: Record<string, unknown>) {
    if (m.on === true) {
      // One voice for each player, from the window where they began last.
      for (const q of this.voices.keys()) if (q !== c && c.seat !== null && q.seat === c.seat) this.voices.delete(q)
      this.voices.set(c, { id: this.voices.get(c)?.id ?? random(9), muted: m.muted === true, listens: m.listens === true })
    } else if (!this.voices.delete(c)) return
    this.tellVoices()
  }
  private signal(c: Client, m: Record<string, unknown>) {
    const from = this.voices.get(c)?.id; if (!from || typeof m.data !== 'string' || m.data.length > LONGEST_SIGNAL) return
    for (const [q, v] of this.voices) if (v.id === m.to && q !== c) q.link.send({ t: 'signal', from, data: m.data })
  }
  private get score() {
    const ours = this.saved.rules.ours
    return ours?.themes ? scores.get(ours.extends) : undefined
  }
  private withMusic(run: () => void) {
    try { run() } catch (e) {
      this.failedMusic = this.game.data.music?.seed
      this.music = undefined
      delete this.saved.music
      console.error(`Table ${this.id} music failed: ${(e as Error).message}`)
    }
  }
  /** All listeners receive the same inputs, independent of their own view of the cards. */
  private tellMusic(info: TableInfo, joining?: Client) {
    const game = info.music?.seed, { ours, phases } = this.saved.rules
    const score = this.score
    if (!game || !ours || !score || game === this.failedMusic) {
      this.music = undefined
      return
    }
    if (this.music?.timeline.game !== game) {
      const saved = this.saved.music?.timeline?.game === game ? this.saved.music : undefined
      try {
        this.music = { timeline: new RoomMusic(score.style, game, saved?.timeline), input: score.observe(saved?.input) }
      } catch {
        // Older music metadata may name a track the current score no longer has.
        this.music = { timeline: new RoomMusic(score.style, game), input: score.observe() }
      }
    }
    const { timeline, input } = this.music
    const players = Object.entries(this.saved.players).map(([seat, p]) => ({ seat: Number(seat), id: idOf(p.key) }))
    const cards = this.game.publicMusicCards(p => ({ url: '', name: p.name, text: '', ...kindOf(ours, p.fields) }))
    const music = input.update(info, players, ours, phases, cards, SEATS)
    const now = performance.now() / 1000
    if (!this.empty) timeline.start(now)
    if (timeline.update(now, music.input, music.cues) && !this.empty) {
      this.lastMusic = now
      this.all(timeline.snapshot(now))
    } else if (joining) joining.link.send(timeline.snapshot(now))
  }
  tickMusic() {
    const music = this.music
    if (!music || this.empty) return
    const now = performance.now() / 1000
    if (now - this.lastMusic < MUSIC_INTERVAL) return
    this.lastMusic = now
    this.withMusic(() => this.all(music.timeline.snapshot(now)))
    this.saving ??= setTimeout(() => this.save(), 60)
  }

  /** They fly around, talk and change how they look. The game itself is only for players. */
  private fromWatcher(c: Client, m: Record<string, unknown>) {
    const w = c.watcher; if (!w) return
    if (m.do === 'gaze') this.gaze(c, w.n, m); else if (m.do === 'bump') this.bump(w.n, m); else if (m.do === 'voice') this.voice(c, m); else if (m.do === 'signal') this.signal(c, m)
    else if (m.do === 'profile') { const p = parseProfile(m.profile); if (p) { Object.assign(w, p); this.tellPlayers() } }
  }
  receive(c: Client, m: Record<string, unknown>) {
    if (m.do === 'musicSnapshot' || m.do === 'musicPing') {
      const music = this.music
      if (!this.clients.has(c) || !music) return
      const now = performance.now() / 1000
      if (m.do === 'musicSnapshot') this.withMusic(() => c.link.send(music.timeline.snapshot(now)))
      else if (typeof m.localSent === 'number' && Number.isFinite(m.localSent)) {
        c.link.send({ t: 'musicPong', localSent: m.localSent, serverReceived: now, serverSent: performance.now() / 1000 })
      }
      return
    }
    const { seat } = c; if (seat === null) return this.fromWatcher(c, m); if (!this.saved.players[seat]) return
    if (m.do === 'reach') return this.reach(c, seat, m.at)
    this.record?.sent(seat, m)
    try {
      switch (m.do) {
        case 'gaze': return this.gaze(c, seat, m)
        case 'bump': return this.bump(seat, m)
        case 'voice': return this.voice(c, m)
        case 'signal': return this.signal(c, m)
        case 'say': { const text = said(m.text); if (text) { this.log(seat, text, m.aloud === true ? { chat: true, aloud: true } : { chat: true, sound: 'gamechat' }); this.changed() } return }
        case 'whisper': {
          const text = said(m.text), to = m.to as number; if (!text) return
          if (!Object.hasOwn(this.saved.players, to)) throw new Refused('There is no such player')
          // Only for the two of them; it is not written down anywhere.
          const links = this.s.mentions.links(this.saved.plugin, this.s.mentions.find(this.saved.plugin, text))
          for (const q of this.clients) if (q.seat === seat || q.seat === to) q.link.send({ t: 'whisper', from: this.name(seat), to: this.name(to), text, links })
          return
        }
        case 'secret': { const text = said(m.text); if (text) { this.saved.players[seat].secret = text; this.log(seat, 'writes down a secret message. It can be shown later with /reveal, but not changed unseen'); this.changed() } return }
        case 'reveal': { const p = this.saved.players[seat]; if (!p.secret) throw new Refused('Write one first with /secret'); this.log(seat, `shows the secret message: "${p.secret}"`, { sound: 'revealingzone' }); delete p.secret; this.changed(); return }
        case 'roll': return this.roll(seat, m.sides, m.n)
        case 'random': {
          const { low, high, n } = m as Record<string, number>; if (![low, high].every(q => Number.isInteger(q) && Math.abs(q) <= 1e9) || low > high || !Number.isInteger(n) || n < 1 || n > 100) throw new Refused('Give a smaller and a larger number, like /random 1,100')
          this.log(seat, `: random ${n > 1 ? 'numbers' : 'number'} from ${low} to ${high}: ${Array.from({ length: n }, () => randomInt(low, high + 1)).join(', ')}`, { sound: 'rolldie' }); this.changed(); return
        }
        case 'pick': { const still = this.game.seats.filter(q => !this.game.data.seats[q].out), all = still.length ? still : this.game.seats; this.log(seat, `lets chance pick a player: ${this.name(all[randomInt(all.length)])}`, { sound: 'alert' }); this.changed(); return }
        case 'spawn': return this.spawn(seat, m)
        case 'tokens': return c.link.send({ t: 'tokens', cards: this.tokens(seat) })
        case 'propose': {
          const what = m.what as Proposal; if (typeof what !== 'string' || !Object.hasOwn(PROPOSALS, what)) return
          if (this.vote) throw new Refused('Another question is still open')
          const name = what === 'load' ? this.asides().find(a => a.name === m.name)?.name : undefined; if (what === 'load' && !name) throw new Refused('There is no such saved game')
          this.vote = { what, by: seat, yes: new Set([seat]), name }; this.count(); if (this.vote) this.log(seat, `asks everybody to ${PROPOSALS[what]}${name ? ` "${name}"` : ''}`, { sound: 'alert' })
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
        case 'saves': return this.tellSaves(c)
        case 'save': {
          const name = typeof m.name === 'string' ? clean(m.name, 60).trim() : ''; if (!name) throw new Refused('Give the saved game a name')
          const all = this.asides().filter(a => a.name !== name); if (all.length >= MOST_SAVES) throw new Refused(`A table can have ${MOST_SAVES} saved games. The host can delete one`)
          this.keepAsides([{ name, at: Date.now(), by: this.name(seat), players: Object.fromEntries(Object.entries(this.saved.players).map(([s, p]) => [s, { name: p.name, deck: p.deck }])), game: this.game.data }, ...all])
          this.log(seat, `saves the game as "${name}"`); this.changed(); return this.tellSaves(c)
        }
        case 'unsave': {
          if (seat !== this.saved.host) throw new Refused('Only the host of the table can delete saved games')
          this.keepAsides(this.asides().filter(a => a.name !== m.name)); return this.tellSaves(c)
        }
        case 'password': {
          if (seat !== this.saved.host) throw new Refused('Only the host of the table can change the password')
          this.setPassword(typeof m.password === 'string' ? m.password : ''); this.log(seat, this.saved.password ? 'sets a password for new people' : 'takes the password away'); this.tellPlayers(); this.changed(); return
        }
        case 'playersonly': {
          if (seat !== this.saved.host) throw new Refused('Only the host of the table can decide who may watch')
          const on = m.on === true; if (on === !!this.saved.playersOnly) return
          this.saved.playersOnly = on; if (on) this.sendAway({ t: 'gone', text: 'The host now keeps this table to players only' })
          this.log(seat, on ? 'keeps the table to players only' : 'lets people watch again'); this.tellPlayers(); this.changed(); return
        }
        case 'sendaway': {
          if (seat !== this.saved.host) throw new Refused('Only the host of the table can send people away')
          const bye: Gone = { t: 'gone', text: 'The host has sent you away from this table. You can neither watch nor sit down here any more', away: true }
          // Also a player whose connection broke while the host was asked: this is meant to keep them out.
          const player = Object.entries(this.saved.players).find(([, p]) => idOf(p.key) === m.id)
          if (player) {
            const who = Number(player[0]); if (who === seat) throw new Refused('You cannot send yourself away')
            this.away.add(idOf(player[1].key)); return this.stand(who, 'was sent away by the host', bye)
          }
          const c = [...this.clients].find(q => (q.watcher ? idOf(q.watcher.key) : q.unnamed?.id) === m.id), w = c?.watcher ?? c?.unnamed; if (!w) throw new Refused('They are not here any more')
          // All windows of that browser, with a name or without. Who came without a key cannot be told from somebody new later.
          if (w.key) this.away.add(idOf(w.key)); this.sendAway(bye, q => q === c || !!w.key && (q.watcher ?? q.unnamed)?.key === w.key); this.log(seat, `sends away ${'name' in w ? w.name : unnamed(w.n)}, who was watching`); this.changed(); return
        }
        case 'leave': return this.stand(seat, 'leaves the table')
        // Only frees the seat. They may just have lost their connection, so they can come back.
        case 'remove': {
          const who = m.seat as number
          if (seat !== this.saved.host || !this.saved.players[who]) return
          if (this.online(who)) throw new Refused('They are connected again. You can send them away instead')
          return this.stand(who, 'was removed from the table')
        }
      }
      const command = parseCommand(m); if (!command) return
      if (command.do === 'out' && (command.seat ?? seat) !== seat && seat !== this.saved.host) throw new Refused('Only the host of the table can do that for another player')
      const o = this.game.act(seat, command)
      if (o.reply && 'peek' in o.reply) c.link.send({ t: 'peek', front: this.front(o.reply.peek.print) })
      if (o.reply && 'browse' in o.reply) c.link.send({ t: 'browse', zone: o.reply.browse, cards: o.reply.cards.map(q => ({ id: q.id, front: this.front(q.print) })), part: o.reply.part })
      if (o.shown) { const { to, from, brief } = o.shown, cards = o.shown.cards.map(q => this.front(q.print)); for (const q of this.clients) if ((brief || q.seat !== seat) && (to === null || q.seat === to)) q.link.send({ t: 'shown', by: this.name(seat), from, cards, ...(brief ? { brief } : {}) }) }
      if (o.notes?.length) c.link.send({ t: 'log', lines: o.notes.map(text => ({ seat: null, name: '', text })) })
      this.after(seat, o)
      if (command.do === 'stat' || command.do === 'damage' || command.do === 'restart') this.tellPlayers()
    } catch (e) { if (!(e instanceof Refused)) { this.why(); throw e } this.record?.write('refused', { seat, text: e.message }); c.link.send({ t: 'notice', text: e.message }) }
  }
  private front(print: number) { return this.s.fronts.front(this.game.data.prints[print], PRIORITY.table) }
  private after(seat: number, o: Outcome) {
    // Whoever shows a card knows it already.
    for (const { by, from, cards } of o.passing ?? []) for (const c of this.clients) if (c.seat !== by) c.link.send({ t: 'shown', by: this.name(by), from, cards: cards.map(q => this.front(q.print)), brief: true })
    for (const { seat: s, text, values } of o.coins ?? []) this.throwDice(s, withNames(text, this.name), diceFor(2, values), 'flipcoin')
    this.tellState(o, true); for (const l of o.log) this.log(l.seat ?? seat, l.text, l.sound ? { sound: l.sound } : {}, l.cards); this.changed()
  }
  private roll(seat: number, sides: unknown, n: unknown) {
    if (!Number.isInteger(sides) || (sides as number) < 2 || (sides as number) > 1e6 || !Number.isInteger(n) || (n as number) < 1 || (n as number) > 200) return
    const s = sides as number, k = n as number, { values, dice } = draw(s, k), heads = values.filter(Boolean).length
    const text = s === 2 ? `flips ${k > 1 ? `${k} coins` : 'a coin'}: ${k > 10 ? '' : values.map(v => (v ? 'heads' : 'tails')).join(', ')}${k > 1 ? `${k > 10 ? '' : ' – '}${heads} × heads` : ''}`
      : `rolls ${k > 1 ? `${k} D${s}` : `a D${s}`}: ${values.join(', ')}${k > 1 ? ` – ${values.reduce((a, b) => a + b, 0)} together` : ''}`
    this.throwDice(seat, text, dice, s === 2 ? 'flipcoin' : 'rolldie'); this.changed()
  }
  private throwDice(seat: number, text: string, dice: Drawn[], sound: string) {
    // More dice than fit on a mat are only counted.
    if (dice.length > MOST_DICE) return this.log(seat, text, { sound })
    const piles = this.game.seats.flatMap(s => this.saved.rules.zones.filter(z => z.key !== HAND && !z.shared).map(z => ({ ...toTable(SEATS[s], z.x, z.z), h: z.grid ? 0 : this.game.data.seats[s].piles[z.key].length * (CARD_T + 0.0004) })))
    this.all({ t: 'roll', seat, name: this.name(seat), text, result: roll({ dice, seat, seats: MOST_SEATS, piles, coin: this.saved.rules.ours?.coin }) })
    this.keep(seat, text)
  }
  /** A vote is over once everybody who is here agrees. */
  private count() {
    const v = this.vote; if (v && this.game.seats.every(s => v.yes.has(s) || !this.online(s))) {
      this.vote = null; const o = v.what === 'load' ? this.load(v.name!) : this.game.carryOut(v.what); this.tellState(o); for (const l of o.log) this.log(l.seat ?? null, l.text, l.sound ? { sound: l.sound } : {}, l.cards); this.tellPlayers(); this.changed()
    }
    for (const c of this.clients) this.tellVote(c)
  }
  private load(name: string): Outcome {
    const a = this.asides().find(q => q.name === name); if (!a) return { log: [{ text: 'The saved game is gone' }], moved: [] }
    this.game.replace(a.game, Object.keys(this.saved.players).map(Number))
    // A loaded board starts a new music event stream. Keep its public winner if it had one.
    if (this.score) {
      this.game.data.music = { ...this.game.data.music, seed: randomUUID() }
    }
    for (const [s, p] of Object.entries(this.saved.players)) p.deck = a.players[Number(s)]?.deck ?? null
    return { log: [{ text: `The game goes on from "${name}"`, sound: 'shuffle' }], moved: [] }
  }
  private get aside() { return join(this.s.dir, `${this.id}.saves.json`) }
  private asides(): Aside[] { try { return existsSync(this.aside) ? JSON.parse(readFileSync(this.aside, 'utf8')) as Aside[] : [] } catch { throw new Refused('The saved games of this table cannot be read') } }
  private keepAsides(all: Aside[]) { try { writeFileSync(`${this.aside}.part`, JSON.stringify(all), { mode: 0o600 }); renameSync(`${this.aside}.part`, this.aside) } catch (e) { console.error(e); throw new Refused('The game could not be saved') } }
  private tellSaves(c: Client) { c.link.send({ t: 'saves', saves: this.asides().map(a => ({ name: a.name, at: a.at, by: a.by, players: Object.values(a.players).map(p => p.name) })) }) }
  private tellVote(c: Client) {
    const v = this.vote; if (!v) return c.link.send({ t: 'vote', what: null, by: '', waiting: [], ask: false })
    c.link.send({ t: 'vote', what: v.what, ...(v.name ? { name: v.name } : {}), by: this.name(v.by), waiting: this.game.seats.filter(s => this.online(s) && !v.yes.has(s)).map(this.name), ask: c.seat !== null && !v.yes.has(c.seat) })
  }
  /** The card a script means: "[set] Name" is the whole name in some plugins, a set and a name in others. Ours write `#` and the code of its picture. */
  private named(name: string): Card | undefined {
    const { db } = this.s, { plugin } = this.saved, code = /^#(\S+)$/.exec(name)?.[1], m = /^\[([^\]]+)\]\s*(.+)$/.exec(name)
    if (code) return db.coded(plugin, code)
    return db.find(plugin, { name }) ?? (m ? db.find(plugin, { name: m[2], set: m[1] }) : undefined)
  }
  private spawn(seat: number, m: Record<string, unknown>) {
    const at = parseSpots(m.at, 50), name = typeof m.name === 'string' ? clean(m.name, 200) : ''; if (!at) return
    const got = Number.isInteger(m.card) ? this.s.db.get(m.card as number) : name ? this.named(name) : undefined
    if (!got && !name || got && got.plugin !== this.saved.plugin) return
    if (!got && name.startsWith('#')) throw new Refused('There is no such card')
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
    const o = this.game.load(seat, d.cards); o.log.unshift({ text: `loads a deck of ${d.cards.length} cards`, sound: 'shuffle' })
    if (this.game.autoNewGame) { this.vote = null; this.all({ t: 'vote', what: null, by: '', waiting: [], ask: false }) }
    this.saved.players[seat].deck = name || 'Deck'
    this.after(seat, o); this.tellPlayers()
    if (d.missing.length) c.link.send({ t: 'notice', text: `Not found: ${d.missing.slice(0, 8).join(', ')}${d.missing.length > 8 ? ` and ${d.missing.length - 8} more` : ''}` })
  }

  // ---- Pictures.
  private wanter = (seat: number) => `game ${this.id} ${seat}`
  private renewed = 0
  /** Shows better pictures that have arrived, a second's worth at a time. */
  renewPictures() { const n = this.s.plugins.installed.get(this.saved.plugin)?.pictures.renewed ?? 0; if (n !== this.renewed) { this.renewed = n; this.tellState(null) } }
  /** Queues every missing picture of a player's cards, and better versions of small ones: what is on the table first, then hands, then the tops of piles. */
  private sortPictures() {
    const p = this.s.plugins.installed.get(this.saved.plugin); if (!p) return
    for (const seat of this.game.seats) {
      const want: { path: string; priority: number }[] = [], add = (print: number, priority: number) => { const path = this.s.fronts.face(this.game.data.prints[print]); if (path) want.push({ path, priority }) }
      // After the cards themselves: the art of those that keep their hologram, and of those that may be played next.
      const stay = this.saved.rules.ours?.holograms?.stay ?? [], art = (print: number, after: number, all = false) => { const p = this.game.data.prints[print], path = this.s.fronts.artFile(p); if (path && (all || stay.includes(kindOf(this.saved.rules.ours!, p.fields).kind ?? ''))) want.push({ path, priority: after + 0.5 }) }
      for (const c of this.game.data.table) if (c.owner === seat) { add(c.print, PRIORITY.table); if (!c.on) art(c.print, PRIORITY.table) }
      for (const c of this.game.data.seats[seat].piles[HAND]) art(c.print, PRIORITY.hand, true)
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
    clearTimeout(this.saving); this.saving = undefined; if (this.gone) return
    this.saved.game = this.game.data
    const music = this.music
    if (music && music.timeline.game === this.saved.game.music?.seed) {
      this.withMusic(() => {
        this.saved.music = { timeline: music.timeline.save(performance.now() / 1000), input: music.input.save() }
      })
    } else if (this.saved.music?.timeline?.game !== this.saved.game.music?.seed) delete this.saved.music
    const to = join(this.s.dir, `${this.id}.json`)
    // A full disk must not end the game; the next action tries again.
    try { writeFileSync(`${to}.part`, JSON.stringify(this.saved), { mode: 0o600 }); renameSync(`${to}.part`, to) } catch (e) { console.error(`Table ${this.id} could not be saved: ${(e as Error).message}`) }
  }
  /** The table is deleted: everybody is sent away and nothing is written any more. */
  end() { for (const c of [...this.clients]) { c.link.send({ t: 'gone', text: 'This table was deleted' }); c.link.close(); this.leave(c) } this.gone = true; this.close() }
  // A socket may finish closing after this room has already been reopened
  // from disk. Its final music pause must not overwrite the newer save.
  close() { this.save(); this.gone = true; clearTimeout(this.sorting); this.sorting = undefined; for (const s of this.game.seats) this.s.downloads.keepOnly(this.wanter(s), new Set()) }
}

/** All tables. Those nobody sits at are kept on disk only. */
export class Rooms {
  private open = new Map<string, Room>()
  private s: Services
  private made: number[] = []
  constructor(s: Services) { this.s = s; mkdirSync(s.dir, { recursive: true }) }

  create(plugin: string, password = ''): Room {
    const p = this.s.plugins.installed.get(plugin); if (!p) throw new Refused('That game is not installed')
    this.made = this.made.filter(t => t > Date.now() - 3_600_000)
    if (this.made.length >= 60) throw new Refused('Too many new tables. Try again later')
    this.made.push(Date.now())
    const room = new Room({ id: random(9), plugin, rules: this.rules(plugin), players: {}, host: null, game: emptyGame(), log: [] }, this.s)
    if (password) room.setPassword(password)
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
    const lost = Object.keys(ours.phases ?? {}).filter(p => !rules.phases.includes(p)); if (lost.length) console.error(`Our ${plugin} plugin names phases that Lackey's does not have: ${lost.join(', ')}`)
    const more = (ours.stats ?? []).filter(q => !rules.stats.some(r => r.label === q.label))
    const cardActions = rules.cardActions.map(a => { const name = a.kind === 'ADDCOUNTER' && ours.counters[a.color ?? 'white']?.name; return name ? { ...a, label: name } : a })
    // Counters that only our plugin names can be used from the menu like the others.
    for (const [color, { name }] of Object.entries(ours.counters)) if (name && !cardActions.some(a => a.kind === 'ADDCOUNTER' && (a.color ?? 'white') === color)) cardActions.push({ kind: 'ADDCOUNTER', label: name, color, button: false })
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
  private seen = new Map<string, { at: number; line: Pick<TableInfoLine, 'plugin' | 'players' | 'locked'>; pictures: string[] }>()
  /** Every table there is, whoever is there. */
  list(): (TableInfoLine & { pictures: string[] })[] {
    return readdirSync(this.s.dir).flatMap(f => {
      const id = /^([\w-]{12})\.json$/.exec(f)?.[1]; if (!id) return []
      const s = statSync(join(this.s.dir, f)), room = this.open.get(id), saves = join(this.s.dir, `${id}.saves.json`); let k = this.seen.get(id)
      if (room || k?.at !== s.mtimeMs) try {
        const d = room?.saved ?? JSON.parse(readFileSync(join(this.s.dir, f), 'utf8')) as Saved, all = Object.values(d.players)
        this.seen.set(id, k = { at: s.mtimeMs, line: { plugin: d.plugin, players: all.map(p => p.name), locked: !!d.password }, pictures: all.flatMap(p => [p.portrait, p.mat].filter(q => q !== null)) })
      } catch { k = { at: 0, line: { plugin: '?', players: ['(cannot be read)'], locked: false }, pictures: [] } }
      const extra = statSync(saves, { throwIfNoEntry: false })?.size ?? 0
      return [{ id, ...k!.line, pictures: k!.pictures, used: room && !room.empty ? Date.now() : Math.max(s.mtimeMs, room?.idleSince ?? 0), open: !!room && !room.empty, here: room?.here ?? 0, size: s.size + extra }]
    }).sort((a, b) => b.used - a.used)
  }
  /** Shared pictures that some table uses. */
  pictures() { return new Set([...this.list().flatMap(t => t.pictures), ...[...this.open.values()].flatMap(r => r.passing)]) }
  remove(id: string) { if (!/^[\w-]{12}$/.test(id)) return; this.open.get(id)?.end(); this.open.delete(id); this.seen.delete(id); for (const f of [`${id}.json`, `${id}.saves.json`]) rmSync(join(this.s.dir, f), { force: true }) }
  touch(id: string) { const now = new Date(); utimesSync(join(this.s.dir, `${id}.json`), now, now) }
  saveAll() { for (const r of this.open.values()) r.save() }
  tick() {
    for (const r of this.open.values()) {
      r.countPictures(); r.renewPictures(); r.tickMusic()
      if (r.empty && Date.now() - r.idleSince > IDLE) { r.close(); this.open.delete(r.id) }
    }
  }
  close() { for (const r of this.open.values()) r.close(); this.open.clear() }
}
