import type { Guidance } from '../shared/platformMessages.ts'
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, toTable } from '../shared/layout.ts'
import type { Now, TrackTiming } from '../shared/music.ts'
import type { MusicCue } from '../shared/musicMemory.ts'
import { type LogLine, type MentionFront, type Profile, unnamed, type VoiceServer, WATCHERS } from '../shared/platformMessages.ts'
import type { Gaze, SeatRole, TableInfoLine, Viewer } from '../shared/types.ts'
import { Limit } from './limits.ts'
import { type AsideSave, clean, type Link, type ModeClient, type ModeContext, type ModeFactory, Refused, type SavedLogLine, type SavedRoom, type TableMode, withNames } from './mode.ts'
import { MUSIC_INTERVAL, RoomMusic } from './music.ts'
import { Recorder } from './recorder.ts'
import { draw, type Drawn, MOST_DICE, roll } from './roll.ts'

export type { Link } from './mode.ts'
export const MOST_SEATS = 10
const LOG = 300, IDLE = 10 * 60_000, MOST_HERE = 40, MOST_SAVES = 20, LONGEST_SIGNAL = 20_000
/** Faces touch at less than 1. Heads move on while messages travel, so eyes may be this far apart when a touch is told. */
const BUMP_REACH = 3
/** Both sides may notice the same touch, one a little later. */
const BUMP_MS = 500

/** Nothing of those who only watch is kept once they are gone. */
interface Watcher extends Profile { n: number; key: string; portrait: string | null }
/** Somebody who watches without a profile. The key is the one they came with, which can be that of a seat they once had, so nothing made from it is told to anybody. */
interface Unnamed { n: number; id: string; key: string | null }
type Gone = { t: 'gone'; text: string; away?: true }
interface Client extends ModeClient { link: Link; seat: number | null; viewer: Viewer; watcher: Watcher | null; unnamed: Unnamed | null }

export interface PlatformServices {
  dir: string
  modes: ModeFactory[]
  /** Where friends reach this server, if that was set. */
  address?: string | null
  /** Help browsers connect their voices. */
  voice?: VoiceServer[]
  /** Folder for recordings of every table, if they are wanted. */
  records?: string | null
}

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

interface ActiveMusic {
  timeline: RoomMusic<TrackTiming>
  observer: { save(): unknown; sample(): { input: Now; cues: MusicCue[] } }
}

/** A genre-agnostic multiplayer tabletop session: seats, presence, voice, physics dice, synced music, chat, votes and saves. */
export class Room<M extends TableMode = TableMode, S extends SavedRoom = SavedRoom> {
  readonly saved: S
  readonly mode: M
  private s: PlatformServices
  private ctx: ModeContext
  private clients = new Set<Client>()
  private gazes = new Map<number, Gaze>()
  /** Hands that are away from their cards, and the window that said so. */
  private reaches = new Map<number, { c: Client; at: [number, number] }>()
  /** When two faces touched last, by their seats. */
  private bumps = new Map<string, { at: number; hard: boolean }>()
  private voices = new Map<Client, { id: string; muted: boolean; listens: boolean }>()
  private vote: { what: string; by: number; yes: Set<number>; name?: string; guided?: Guidance; valid?: () => boolean } | null = null
  private saving: NodeJS.Timeout | undefined
  /** Wrong passwords: a few in a row, then one every ten seconds, for all who try together. */
  private wrong = new Limit(8, 0.1)
  /** Those the host sent away, by `idOf`. They can neither watch nor sit down. Forgotten when the table is closed, like everything about those who watch. */
  private away = new Set<string>()
  private gone = false
  private record: Recorder | null = null
  private music?: ActiveMusic
  private failedMusic?: string
  private lastMusic = -Infinity
  idleSince = Date.now()

  constructor(saved: S, s: PlatformServices, createMode: (ctx: ModeContext) => M) {
    this.saved = saved
    this.s = s
    if (s.records) this.record = new Recorder(s.records, saved.id)
    this.ctx = {
      id: saved.id,
      saved,
      record: this.record,
      clients: () => this.clients,
      name: seat => this.name(seat),
      playerIds: () => Object.entries(this.saved.players).map(([seat, p]) => ({ seat: Number(seat), id: idOf(p.key) })),
      isHost: seat => seat === this.saved.host,
      send: (client, message) => client.link.send(message),
      broadcast: (message, except) => this.all(message, except as Client | undefined),
      log: (seat, text, more, links) => this.log(seat, text, more, links),
      throwDice: (seat, text, dice, sound) => this.throwDice(seat, text, dice, sound),
      clearVote: () => { this.vote = null; this.all({ t: 'vote', what: null, by: '', waiting: [], ask: false }) },
      tellPlayers: () => this.tellPlayers(),
      refreshMusic: joining => this.withMusic(() => this.tellMusic(joining as Client | undefined)),
      changed: () => this.changed(),
    }
    this.mode = createMode(this.ctx)
    if (this.record) {
      this.record.write('open', { ...(this.mode.recordOpen?.() ?? { mode: this.mode.kind, plugin: saved.plugin }), players: Object.entries(saved.players).map(([seat, p]) => ({ seat: Number(seat), name: p.name, deck: p.deck })) })
      const initial = this.mode.recordState?.(); if (initial) this.record.entries(initial)
    }
  }

  /** Convenience accessor for modes that expose a `game` instance (e.g. CardTableMode). */
  get game(): M extends { readonly game: infer G } ? G : undefined { return (this.mode as { game?: unknown }).game as M extends { readonly game: infer G } ? G : undefined }
  get id() { return this.saved.id }
  get here() { return this.clients.size }
  get empty() { return !this.clients.size }
  deckNames() { return this.mode.deckNames?.() ?? [] }
  private seats() { return this.mode.layout.seats(MOST_SEATS) }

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
  setRole(seat: number, role: SeatRole) {
    const p = this.saved.players[seat]; if (!p) throw new Refused('There is no such player')
    p.role = role
    for (const c of this.clients) if (c.seat === seat) c.viewer = { seat, role }
    this.tellPlayers(); this.changed()
  }
  /** Opens a connection. A right key gives the seat back; otherwise a profile takes a new seat, unless they only want to `watch`. Those who watch without a profile are only a number. Null when they may not be here. */
  join(link: Link, key: string | null, profile: Profile | null, watch = false, role?: SeatRole): Client | null {
    const known = key ? Object.entries(this.saved.players).find(([, p]) => sameKey(p.key, key)) : undefined
    let seat = known ? Number(known[0]) : null; const sits = !!profile && !watch
    if (seat === null && key && this.away.has(idOf(key))) { link.send({ t: 'gone', text: 'The host has sent you away from this table. You can neither watch nor sit down here', away: true }); link.close(); return null }
    if (seat === null && sits) {
      seat = [...Array(MOST_SEATS).keys()].find(i => !this.saved.players[i]) ?? null
      if (seat !== null) {
        this.saved.players[seat] = { ...profile, key: random(24), ...(role ? { role } : {}), portrait: null, mat: null, deck: null }
        this.mode.onSeatJoin(seat); this.saved.host ??= seat
      }
    }
    if (seat === null) {
      if (this.saved.playersOnly) { link.send({ t: 'gone', text: `${sits ? 'All seats are taken, and you' : 'You'} cannot watch: the host keeps this table to players only` }); link.close(); return null }
      if (sits) link.send({ t: 'notice', text: 'All seats are taken, so you are watching' })
    }
    const free = (from: number, taken: (c: Client) => number | undefined) => { let n = from; while ([...this.clients].some(q => taken(q) === n)) n++; return n }, old = key && /^[\w-]{32}$/.test(key) ? key : null
    const watcher = seat === null && profile ? { ...profile, n: free(WATCHERS, q => q.watcher?.n), key: old ?? random(24), portrait: null } : null
    const seatRole: SeatRole = seat !== null ? (this.saved.players[seat].role ?? 'player') : 'player'
    const c: Client = { link, seat, viewer: { seat, role: seatRole }, watcher, unnamed: seat === null && !profile ? { n: free(1, q => q.unnamed?.n), id: random(9), key: old } : null }
    this.clients.add(c); this.record?.write('comes', { seat, name: seat === null ? null : this.name(seat) })
    const room = this.mode.roomInfo(this.id, this.s.address ?? null)
    link.send({ t: 'welcome', room, you: seat, head: watcher?.n ?? null, key: seat === null ? watcher?.key ?? null : this.saved.players[seat].key, now: Date.now() })
    link.send({ t: 'log', full: true, lines: this.saved.log.slice(-60).map(this.linked) })
    if (this.record) link.send({ t: 'log', lines: [{ seat: null, name: '', text: 'This table is recorded: everything done or written here, whispers and secret messages too, but not your voices' }] })
    this.tellPlayers(); this.mode.onClientJoin(c, this.ctx); this.tellVote(c)
    for (const [s, gaze] of this.gazes) if (s !== seat) link.send({ t: 'gaze', seat: s, gaze })
    for (const [s, { at }] of this.reaches) if (s !== seat) link.send({ t: 'reach', seat: s, at })
    if (this.voices.size) this.tellVoices(c)
    if (seat !== null && !known) this.log(seat, 'sits down')
    this.changed(); return c
  }
  leave(c: Client) {
    if (!this.clients.delete(c)) return
    this.mode.onClientLeave(c)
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
  private all<M extends { t: string }>(m: M, but?: Client) { for (const c of this.clients) if (c !== but) c.link.send(m) }
  tellAddress(address: string | null) { this.all({ t: 'address', address }) }
  private tellVoices(only?: Client) {
    const voices = [...this.voices].map(([c, v]) => ({ id: v.id, seat: c.seat ?? c.watcher!.n, muted: v.muted, ...(v.listens ? { listens: true as const } : {}) }))
    for (const c of only ? [only] : this.clients) { const you = this.voices.get(c)?.id ?? null; c.link.send({ t: 'voice', voices, you, servers: you ? this.s.voice ?? [] : [] }) }
  }
  private tellPlayers() {
    const players = Object.entries(this.saved.players).map(([s, p]) => {
      const seat = Number(s)
      return {
        seat, id: idOf(p.key), name: p.name, color: p.color, ...(p.role ? { role: p.role } : {}),
        portrait: p.portrait && `/up/${p.portrait}`, online: this.online(seat),
        ...this.mode.playerExtras(seat),
      }
    })
    this.all({ t: 'players', players, watching: [...this.clients].filter(c => c.seat === null).length, watchers: [...this.clients].flatMap(({ watcher: w }) => (w ? [{ seat: w.n, id: idOf(w.key), name: w.name, color: w.color, portrait: w.portrait && `/up/${w.portrait}` }] : [])), unnamed: [...this.clients].flatMap(({ unnamed: u }) => (u ? [{ id: u.id, n: u.n }] : [])), host: this.saved.host, locked: !!this.saved.password, playersOnly: !!this.saved.playersOnly })
  }
  private name = (seat: number) => this.saved.players[seat]?.name ?? 'someone'
  private linked = ({ links, ...line }: SavedLogLine): LogLine<MentionFront> => {
    const l = this.mode.resolveMentions?.(links) ?? []
    return l.length ? { ...line, links: l } : line
  }
  /** Records a log line and returns its resolved client payload. */
  private keep(seat: number | null, text: string, more: Partial<LogLine<MentionFront>> = {}, prelinked?: unknown[]): LogLine<MentionFront> {
    const line: SavedLogLine = { seat, name: seat === null ? '' : this.name(seat), text: withNames(text, this.name), ...more, links: undefined }
    const links = more.chat ? (this.mode.findMentions?.(line.text) ?? []) : (prelinked ?? [])
    if (links.length) line.links = links; else delete line.links
    // Old sounds and spoken messages must not play again for somebody who joins later.
    this.saved.log.push({ ...line, sound: undefined, aloud: undefined, lang: undefined }); this.record?.write('log', { ...line, links: undefined }); if (this.saved.log.length > LOG) this.saved.log.splice(0, this.saved.log.length - LOG)
    return this.linked(line)
  }
  private log(seat: number | null, text: string, more: Partial<LogLine<MentionFront>> = {}, prelinked?: unknown[]) { this.all({ t: 'log', lines: [this.keep(seat, text, more, prelinked)] }) }
  /** Somebody without a seat says something, which everybody's browser reads out if it is `aloud`. Only the host can let them. */
  speak(name: string, text: string, lang?: string, aloud = true) {
    const who = clean(name, 24), what = said(text); if (!who || !what) throw new Refused('Give a name and a text')
    if (Object.values(this.saved.players).some(p => p.name.toLowerCase() === who.toLowerCase())) throw new Refused('A player has that name')
    this.log(null, what, { name: who, chat: true, ...(aloud ? { aloud } : {}), ...(aloud && lang && /^[a-z]{2,3}(-[a-z\d]{2,8})*$/i.test(lang) ? { lang } : {}) }); this.changed()
  }
  private stand(seat: number, text: string, bye: Gone = { t: 'gone', text: 'You left the table' }) {
    this.log(seat, text); this.vote = null; this.all({ t: 'vote', what: null, by: '', waiting: [], ask: false })
    delete this.saved.players[seat]; this.gazes.delete(seat)
    if (this.saved.host === seat) this.saved.host = Object.keys(this.saved.players).map(Number)[0] ?? null
    for (const c of [...this.clients]) if (c.seat === seat) { c.link.send(bye); c.link.close(); this.leave(c) }
    this.mode.onSeatLeave(seat, this.ctx)
    this.tellPlayers(); this.changed()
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
      if (!this.mode.reachAllowed(seat, at[0], at[1])) return
      this.reaches.set(seat, { c, at })
    // Another window of the same player may be the one that holds something.
    } else if (this.reaches.get(seat)?.c === c) this.reaches.delete(seat); else return
    this.all({ t: 'reach', seat, at }, c)
  }
  /** Where somebody's eyes are on the table, or null if they are not here or never said so. */
  private eyes(seat: number): [number, number, number] | null {
    const at = this.gazes.get(seat)?.eye; if (!Object.hasOwn(this.saved.players, seat)) return at ? [at[0], at[1], at[2]] : null
    const home = this.mode.layout.home ?? HOME
    const [x, y, z] = at ?? [0, home.y, home.back], p = toTable(this.seats()[seat], x, z); return [p.x, y, p.z]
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
  private withMusic(run: () => void) {
    try { run() } catch (e) {
      this.failedMusic = this.mode.musicSeed?.()
      this.music = undefined
      delete this.saved.music
      console.error(`Table ${this.id} music failed: ${(e as Error).message}`)
    }
  }
  /** All listeners receive the same inputs, independent of their own private view. */
  private tellMusic(joining?: Client) {
    const source = this.mode.musicSource?.(this.ctx)
    if (!source || source.game === this.failedMusic) {
      this.music = undefined
      return
    }
    if (this.music?.timeline.game !== source.game) {
      const saved = this.saved.music?.timeline?.game === source.game ? this.saved.music : undefined
      try {
        this.music = { timeline: new RoomMusic(source.style, source.game, saved?.timeline), observer: source.observe(saved?.input) }
      } catch {
        // Older music metadata may name a track the current score no longer has.
        this.music = { timeline: new RoomMusic(source.style, source.game), observer: source.observe() }
      }
    }
    const { timeline, observer } = this.music
    const music = observer.sample()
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
  tickMode() { this.mode.tick?.(this.ctx) }

  /** They fly around, talk and change how they look. The game itself is only for seated participants. */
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
          const links = this.mode.resolveMentions?.(this.mode.findMentions?.(text)) ?? []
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
        case 'pick': { const all = this.mode.activeSeats?.() ?? this.mode.seats(); if (all.length) { this.log(seat, `lets chance pick a player: ${this.name(all[randomInt(all.length)])}`, { sound: 'alert' }); this.changed() } return }
        case 'propose': {
          const what = m.what; if (typeof what !== 'string' || !Object.hasOwn(this.mode.proposals, what)) return
          if (this.vote) throw new Refused('Another question is still open')
          const name = what === 'load' ? this.asides().find(a => a.name === m.name)?.name : undefined; if (what === 'load' && !name) throw new Refused('There is no such saved game')
          const prepared = this.mode.prepareProposal?.(c, what, m)
          if (prepared === false) return
          this.vote = { what, by: seat, yes: new Set([seat]), name, ...prepared }
          this.count()
          if (this.vote) this.log(seat, `asks everybody to ${this.mode.proposals[what]}${this.vote.name ? ` "${this.vote.name}"` : ''}`, { sound: 'alert' })
          return
        }
        case 'agree': {
          if (!this.vote) return
          if (m.yes === true) this.vote.yes.add(seat); else { this.log(seat, seat === this.vote.by ? 'takes the question back' : `does not want to ${this.mode.proposals[this.vote.what]}`); this.vote = null }
          return this.count()
        }
        case 'profile': { const p = parseProfile(m.profile); if (p) { Object.assign(this.saved.players[seat], p); this.tellPlayers(); this.changed() } return }
        case 'saves': return this.tellSaves(c)
        case 'save': {
          const name = typeof m.name === 'string' ? clean(m.name, 60).trim() : ''; if (!name) throw new Refused('Give the saved game a name')
          const all = this.asides().filter(a => a.name !== name); if (all.length >= MOST_SAVES) throw new Refused(`A table can have ${MOST_SAVES} saved games. The host can delete one`)
          this.keepAsides([{ name, at: Date.now(), by: this.name(seat), players: Object.fromEntries(Object.entries(this.saved.players).map(([s, p]) => [s, { name: p.name, deck: p.deck }])), ...this.mode.snapshot() }, ...all])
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
          const found = [...this.clients].find(q => (q.watcher ? idOf(q.watcher.key) : q.unnamed?.id) === m.id), w = found?.watcher ?? found?.unnamed; if (!w) throw new Refused('They are not here any more')
          // All windows of that browser, with a name or without. Who came without a key cannot be told from somebody new later.
          if (w.key) this.away.add(idOf(w.key)); this.sendAway(bye, q => q === found || !!w.key && (q.watcher ?? q.unnamed)?.key === w.key); this.log(seat, `sends away ${'name' in w ? w.name : unnamed(w.n)}, who was watching`); this.changed(); return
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
      this.mode.receive(c, m, this.ctx)
    } catch (e) { if (!(e instanceof Refused)) throw e; this.record?.write('refused', { seat, text: e.message }); c.link.send({ t: 'notice', text: e.message }) }
  }

  private roll(seat: number, sides: unknown, n: unknown) {
    if (!Number.isInteger(sides) || (sides as number) < 2 || (sides as number) > 1e6 || !Number.isInteger(n) || (n as number) < 1 || (n as number) > 200) return
    const s = sides as number, k = n as number, { values, dice } = draw(s, k), heads = values.filter(Boolean).length
    const text = s === 2 ? `flips ${k > 1 ? `${k} coins` : 'a coin'}: ${k > 10 ? '' : values.map(v => (v ? 'heads' : 'tails')).join(', ')}${k > 1 ? `${k > 10 ? '' : ' – '}${heads} × heads` : ''}`
      : `rolls ${k > 1 ? `${k} D${s}` : `a D${s}`}: ${values.join(', ')}${k > 1 ? ` – ${values.reduce((a, b) => a + b, 0)} together` : ''}`
    this.throwDice(seat, text, dice, s === 2 ? 'flipcoin' : 'rolldie'); this.changed()
  }
  private throwDice(seat: number, text: string, dice: Drawn[], sound: string) {
    // More dice than fit on a surface are only counted.
    if (dice.length > MOST_DICE) return this.log(seat, text, { sound })
    const surface = this.mode.rollSurface(seat)
    this.all({ t: 'roll', seat, name: this.name(seat), text, result: roll({ dice, ...surface }) })
    this.keep(seat, text)
  }
  /** A vote is over once everybody who is here agrees. */
  private count() {
    const v = this.vote; if (v && this.mode.seats().every(s => v.yes.has(s) || !this.online(s))) {
      this.vote = null
      const aside = v.what === 'load' ? (this.asides().find(q => q.name === v.name) ?? null) : null
      if (v.valid && !v.valid()) this.log(null, 'Players or decks changed. Please propose a new game again.')
      else this.mode.onProposal(v.what, aside, this.ctx, v.name, v.guided)
    }
    for (const c of this.clients) this.tellVote(c)
  }
  private get aside() { return join(this.s.dir, `${this.id}.saves.json`) }
  private asides(): AsideSave[] { try { return existsSync(this.aside) ? JSON.parse(readFileSync(this.aside, 'utf8')) as AsideSave[] : [] } catch { throw new Refused('The saved games of this table cannot be read') } }
  private keepAsides(all: AsideSave[]) { try { writeFileSync(`${this.aside}.part`, JSON.stringify(all), { mode: 0o600 }); renameSync(`${this.aside}.part`, this.aside) } catch (e) { console.error(e); throw new Refused('The game could not be saved') } }
  private tellSaves(c: Client) { c.link.send({ t: 'saves', saves: this.asides().map(a => ({ name: a.name, at: a.at, by: a.by, players: Object.values(a.players).map(p => p.name) })) }) }
  private tellVote(c: Client) {
    const v = this.vote; if (!v) return c.link.send({ t: 'vote', what: null, by: '', waiting: [], ask: false })
    c.link.send({ t: 'vote', what: v.what, ...(v.guided && { guided: v.guided }), ...(v.name ? { name: v.name } : {}), by: this.name(v.by), waiting: this.mode.seats().filter(s => this.online(s) && !v.yes.has(s)).map(this.name), ask: c.seat !== null && !v.yes.has(c.seat) })
  }

  // ---- Saving.
  private changed() { this.saving ??= setTimeout(() => this.save(), 60) }
  save() {
    clearTimeout(this.saving); this.saving = undefined; if (this.gone) return
    this.mode.persist(this.saved)
    const music = this.music, seed = this.mode.musicSeed?.()
    if (music && music.timeline.game === seed) {
      this.withMusic(() => {
        this.saved.music = { timeline: music.timeline.save(performance.now() / 1000), input: music.observer.save() }
      })
    } else if (this.saved.music?.timeline?.game !== seed) delete this.saved.music
    const to = join(this.s.dir, `${this.id}.json`)
    // A full disk must not end the game; the next action tries again.
    try { writeFileSync(`${to}.part`, JSON.stringify(this.saved), { mode: 0o600 }); renameSync(`${to}.part`, to) } catch (e) { console.error(`Table ${this.id} could not be saved: ${(e as Error).message}`) }
  }
  /** The table is deleted: everybody is sent away and nothing is written any more. */
  end() { for (const c of [...this.clients]) { c.link.send({ t: 'gone', text: 'This table was deleted' }); c.link.close(); this.leave(c) } this.gone = true; this.close() }
  // A socket may finish closing after this room has already been reopened
  // from disk. Its final music pause must not overwrite the newer save.
  close() { this.save(); this.gone = true; this.mode.close() }
}

/** All tables. Those nobody sits at are kept on disk only. */
export class Rooms<M extends TableMode = TableMode, S extends SavedRoom = SavedRoom> {
  private open = new Map<string, Room<M, S>>()
  private s: PlatformServices
  private modes: Map<string, ModeFactory<M, S>>
  private made: number[] = []
  constructor(s: PlatformServices) {
    this.s = s
    this.modes = new Map(s.modes.map(f => [f.kind, f as ModeFactory<M, S>]))
    mkdirSync(s.dir, { recursive: true })
  }

  /** Lists all creatable games advertised by registered tabletop modes. */
  games() { return [...this.modes.values()].flatMap(f => f.games()) }

  get address(): string | null { return this.s.address ?? null }
  setAddress(address: string | null) {
    this.s.address = address
    for (const r of this.open.values()) r.tellAddress(address)
  }

  create(gameId: string, password = '', modeKind?: string): Room<M, S> {
    const factory = modeKind ? this.modes.get(modeKind) : [...this.modes.values()].find(f => f.handles(gameId))
    if (!factory) throw new Refused('That game is not installed')
    this.made = this.made.filter(t => t > Date.now() - 3_600_000)
    if (this.made.length >= 60) throw new Refused('Too many new tables. Try again later')
    this.made.push(Date.now())
    const { saved, createMode } = factory.create(random(9), gameId)
    const room = new Room<M, S>(saved, this.s, createMode)
    if (password) room.setPassword(password)
    this.open.set(room.id, room); room.save(); return room
  }
  get(id: string): Room<M, S> | null {
    if (!/^[\w-]{12}$/.test(id)) return null
    const known = this.open.get(id); if (known) return known
    const file = join(this.s.dir, `${id}.json`); if (!existsSync(file)) return null
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as SavedRoom
      const factory = this.modes.get(raw.mode ?? 'card')
      if (!factory) throw new Error(`unknown table mode "${raw.mode ?? 'card'}"`)
      const { saved, createMode } = factory.open(raw)
      const r = new Room<M, S>(saved, this.s, createMode); this.open.set(id, r); return r
    } catch (e) { console.error(`Table ${id} could not be opened: ${(e as Error).message}`); return null }
  }
  private seen = new Map<string, { at: number; line: Pick<TableInfoLine, 'plugin' | 'players' | 'locked'>; pictures: string[] }>()
  /** Every table there is, whoever is there. */
  list(): (TableInfoLine & { pictures: string[] })[] {
    return readdirSync(this.s.dir).flatMap(f => {
      const id = /^([\w-]{12})\.json$/.exec(f)?.[1]; if (!id) return []
      const s = statSync(join(this.s.dir, f)), room = this.open.get(id), saves = join(this.s.dir, `${id}.saves.json`); let k = this.seen.get(id)
      if (room || k?.at !== s.mtimeMs) try {
        const d = room?.saved ?? JSON.parse(readFileSync(join(this.s.dir, f), 'utf8')) as SavedRoom, all = Object.values(d.players)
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
      r.tickMode(); r.tickMusic()
      if (r.empty && Date.now() - r.idleSince > IDLE) { r.close(); this.open.delete(r.id) }
    }
  }
  close() { for (const r of this.open.values()) r.close(); this.open.clear() }
}
