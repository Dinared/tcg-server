/**
 * Claudio's seat beside the table. He watches like any other viewer, so he sees no hidden cards, and speaks through the server on this computer.
 *   node tools/claudio.ts watch [table]    follows that table, or whichever one has players
 *   node tools/claudio.ts next             waits for the end of a turn, or for his name in the chat
 *   node tools/claudio.ts say [--quiet] [--lang=pt-BR] text    --quiet only writes it, without reading it aloud
 * SERVER is the address if it is not http://localhost:3000, PASSWORD that of the table.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { seats, toTable } from '../shared/layout.ts'
import { applyState, type PlayerInfo, type RoomInfo, type SeenCard, type TableCard, type TableInfo, type TableView, type ToClient } from '../shared/messages.ts'
import type { CardFront, TableInfoLine } from '../shared/types.ts'
import { arrowText, drawn } from './arrows.ts'

const NAME = 'Claudio', SERVER = new URL(process.env.SERVER ?? 'http://localhost:3000').origin, DIR = join(process.env.DATA_DIR ?? join(import.meta.dirname, '../data'), 'claudio')
const EVENTS = join(DIR, 'events.log'), CURSOR = join(DIR, 'cursor'), TABLE = join(DIR, 'table'), NOW = join(DIR, 'now.md'), LOG = join(DIR, 'log.txt')
const sleep = (ms: number) => new Promise(ok => setTimeout(ok, ms)), read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '')
const SEATS = seats(10); mkdirSync(DIR, { recursive: true, mode: 0o700 })

/** One table, as a viewer sees it. */
class Watch {
  readonly id: string; ended = false; players: PlayerInfo[] = []
  private ws: WebSocket; private room: RoomInfo | null = null; private view: TableView = { zones: {}, table: [] }; private info: TableInfo | null = null
  private recorded = false; private lines: string[] = []; private before: string[] = []; private o: { event: (t: string) => void }
  constructor(id: string, o: Watch['o']) {
    this.id = id; this.o = o; this.ws = new WebSocket(`${SERVER.replace(/^http/, 'ws')}/ws/${id}`, { origin: SERVER })
    this.ws.on('open', () => this.ws.send(JSON.stringify({ do: 'hello', password: process.env.PASSWORD })))
    this.ws.on('message', d => this.take(JSON.parse(String(d)) as ToClient)); this.ws.on('error', () => {}); this.ws.on('close', () => { this.ended = true })
  }
  close() { this.ws.close() }
  get online() { return this.players.some(p => p.online) }
  private name(seat: number | null) { return this.players.find(p => p.seat === seat)?.name ?? 'nobody' }
  private line(text: string) { this.lines.push(text); appendFileSync(LOG, `${new Date().toISOString().slice(11, 19)} ${text}\n`) }
  private wake(text: string) { this.write(); this.o.event(text) }
  private take(m: ToClient) {
    if (m.t === 'welcome') { this.room = m.room; writeFileSync(TABLE, this.id) }
    else if (m.t === 'state') this.view = applyState(this.view, m)
    else if (m.t === 'players') {
      const old = this.players, was = this.online; this.players = m.players
      for (const p of m.players) if (!old.some(q => q.seat === p.seat)) this.wake(`PLAYER: ${p.name} is at the table`)
      if (was && !this.online) this.wake('EMPTY: all players are gone or disconnected')
    } else if (m.t === 'log') {
      for (const l of m.lines) {
        if (l.seat === null && l.text.startsWith('This table is recorded')) this.recorded = true
        this.line(`${l.name}${l.chat ? ' says: ' : ' '}${l.text}`)
        if (!m.full && l.chat && !(l.seat === null && l.name === NAME) && /cl[aá]udio/i.test(l.text)) this.wake(`CALLED by ${l.name}: ${l.text}`)
      }
    } else if (m.t === 'roll') this.line(`${m.name} ${m.text}`)
    else if (m.t === 'shown') this.line(`${m.by} shows from ${m.from}: ${m.cards.map(c => c.name).join(', ')}`)
    else if (m.t === 'table') {
      const was = this.info, old = was?.turn, now = m.info.turn; this.info = m.info
      if (was && this.room && JSON.stringify(was.arrows) !== JSON.stringify(m.info.arrows)) {
        // An arrow may be wiped before the turn ends, so it is also written down like everything else that happens.
        const a = drawn(was, m.info); if (a) this.line(arrowText(a, { players: this.players, room: this.room, table: this.view.table }))
        this.write()
      }
      // The server says so to everybody who comes, before this message.
      if (!old && !this.recorded) this.o.event('NOT RECORDED: the server runs without RECORD=1')
      if (old && (old.n !== now.n || old.seat !== now.seat)) {
        this.before = this.lines; this.lines = []
        this.wake(old.seat === null ? `BEGIN: ${this.name(now.seat)} begins` : `TURN ${old.n} of ${this.name(old.seat)} ended; now turn ${now.n} of ${this.name(now.seat)}`)
      }
    } else if (m.t === 'password') { this.o.event(`PASSWORD: ${m.text}`); this.close() } else if (m.t === 'gone') { this.o.event(`GONE: ${m.text}`); this.close() }
  }
  /** Where a card lies on a mat, in games that have places for that. */
  private spot(c: TableCard) {
    for (const s of this.room?.ours?.slots ?? []) for (let i = 0; i < (s.max ?? 1); i++) { const p = toTable(SEATS[c.holder] ?? SEATS[0], s.at[0] + (s.step?.[0] ?? 0) * i, s.at[1] + (s.step?.[1] ?? 0) * i); if (Math.hypot(p.x - c.x, p.z - c.z) < 0.3) return s.label }
    return ''
  }
  /** The table in words, for reading at the end of a turn. */
  write() {
    const { room, view, info } = this; if (!room || !info) return
    const texts = new Map<string, string>(), named = (f: CardFront | null) => { if (f) texts.set(f.name, `${f.limit ? `(limit ${f.limit}) ` : ''}${f.text}`); return f?.name ?? '(face down)' }
    const card = (c: TableCard): string => { const on = view.table.filter(q => q.on === c.id), counters = Object.entries(c.counters ?? {}).map(([k, n]) => `${room.ours?.counters[k]?.name ?? k} ${n * (room.worth[k] ?? 1)}`); return `${named(c.front)}${[this.spot(c), c.turn ? `turned ${c.turn}` : '', ...counters, c.note ? `note "${c.note}"` : '', c.tax ? `tax ${c.tax}` : '', c.under ? 'earlier stage' : ''].filter(Boolean).map(t => ` [${t}]`).join('')}${on.length ? ` + ${on.map(card).join(' + ')}` : ''}` }
    const out = [`# Table ${this.id}, ${room.plugin}`, `Turn ${info.turn.n} of ${this.name(info.turn.seat)}${room.phases.length ? `, ${room.phases[info.turn.phase]}` : ''}${room.globals.map((g, i) => ` · ${g} ${info.globals[i]}`).join('')}`]
    const zone = (key: string, z: number | (SeenCard | null)[]) => `- ${key}: ${typeof z === 'number' ? z : `${z.length}${z.length ? ` (${z.map(c => (c ? `${named(c.front)}${c.tax ? ` [tax ${c.tax}]` : ''}` : '(face down)')).join(', ')})` : ''}`}`
    for (const p of this.players) out.push('', `## ${p.name}${p.online ? '' : ' (disconnected)'}${info.out.includes(p.seat) ? ' (out of the game)' : ''}, deck ${p.deck ?? 'none'}`, `${room.stats.map((s, i) => `${s} ${p.stats[i]}`).join(' · ')}`, ...Object.entries(view.zones).filter(([k]) => k.startsWith(`${p.seat}/`)).map(([k, z]) => zone(k.slice(k.indexOf('/') + 1), z)), ...view.table.filter(c => c.holder === p.seat && !c.on).map(c => `- in play: ${card(c)}`))
    const mine = new Set(this.players.map(p => p.seat)), rest = view.table.filter(c => !mine.has(c.holder) && !c.on), shared = Object.entries(view.zones).filter(([k]) => !mine.has(Number(k.split('/')[0])))
    if (rest.length || shared.length) out.push('', '## Shared', ...shared.map(([k, z]) => zone(k, z)), ...rest.map(c => `- in play: ${card(c)}`))
    if (info.arrows.length) out.push('', '## Arrows on the table now', ...info.arrows.map(a => `- ${arrowText(a, { players: this.players, room, table: view.table })}`))
    out.push('', '## The turn before', ...this.before, '', '## This turn', ...this.lines, '', '## Card texts', ...[...texts].map(([n, t]) => `- ${n}: ${t.replace(/\s*\n\s*/g, ' / ')}`))
    writeFileSync(NOW, `${out.join('\n')}\n`)
  }
}

const tables = async () => { const r = await fetch(`${SERVER}/api/admin`); if (!r.ok) throw new Error(`The server answers ${r.status}`); return ((await r.json()) as { tables: TableInfoLine[] }).tables }
async function watch(only?: string) {
  const event = (t: string) => { appendFileSync(EVENTS, `${new Date().toISOString().slice(11, 19)} ${t}\n`); console.log(t) }
  let now: Watch | null = null, lost = false; appendFileSync(EVENTS, '')
  for (;;) {
    // Shows `next` that somebody is still watching.
    writeFileSync(join(DIR, 'alive'), String(process.pid))
    if (now?.ended) { event('LOST: no longer connected to the table; looking again'); now = null }
    if (!now?.online) try {
      const all = await tables(), other = only ? all.find(t => t.id === only) : all.find(t => t.id !== now?.id && t.here > 0 && t.players.length > 0); if (lost) event('SERVER: it answers again'); lost = false
      if (other && other.id !== now?.id) { now?.close(); now = new Watch(other.id, { event }); event(`WATCHING table ${other.id}, ${other.plugin}`) }
    } catch (e) { if (!lost) event(`SERVER: not reachable (${(e as Error).message})`); lost = true }
    await sleep(3000)
  }
}
async function next() {
  const alive = () => (statSync(join(DIR, 'alive'), { throwIfNoEntry: false })?.mtimeMs ?? 0) > Date.now() - 30_000
  for (;;) {
    const all = read(EVENTS).split('\n').slice(0, -1), from = Number(read(CURSOR)) || 0
    if (all.length > from) { writeFileSync(CURSOR, String(all.length)); return console.log(all.slice(from).join('\n')) }
    if (!alive()) return console.log('NOT WATCHING: start "watch" again')
    await sleep(300)
  }
}
async function say(words: string[]) {
  const quiet = words[0] === '--quiet' && !!words.shift(), lang = words[0]?.startsWith('--lang=') ? words.shift()!.slice(7) : 'en-US', text = words.join(' ').trim(); if (!text || text.length > 500) throw new Error('Give a text of at most 500 letters')
  const r = await fetch(`${SERVER}/api/say`, { method: 'POST', headers: { 'content-type': 'application/json', origin: SERVER }, body: JSON.stringify({ table: read(TABLE), name: NAME, text, lang, aloud: !quiet }) }); if (!r.ok) throw new Error(await r.text())
}
const [what, ...rest] = process.argv.slice(2)
if (what === 'watch') await watch(rest[0]); else if (what === 'next') await next(); else if (what === 'say') await say(rest); else { console.log('watch [table] | next | say [--quiet] [--lang=pt-BR] text'); process.exitCode = 1 }
