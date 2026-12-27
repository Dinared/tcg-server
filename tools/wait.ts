import { randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Profile, TableInfo } from '../shared/messages.ts'
import type { CardView } from '../shared/types.ts'
import { TABLE } from '../shared/zones.ts'
import { HeadlessClient, HeadlessError } from './headless.ts'

interface Session { url: string; room: string; key: string | null; profile: Profile; password?: string; interrupt?: boolean }

interface Options {
  url?: string
  room?: string
  key?: string
  password?: string
  session: string | null
  timeout: number
  turn: boolean
  chat: boolean
  anyChat: boolean
  okMin: number
  okMax: number
  help: boolean
}

const USAGE = `Usage: node tools/wait.ts [options]

Blocks until it becomes your turn, another player sends a chat question, or (at a
Magic table) an interruptible opponent action happens. Prints one JSON event line.

At a Magic table:
  - Interrupt flag on  -> wakes you with event "interrupt".
  - Interrupt flag off -> waits a random few seconds, says "ok" in chat, and
                          keeps watching without waking you.
Set the flag with: node tools/play.ts interrupt on|off

Options:
  --url <url>        Server address (default from session, then $TCG_URL, then http://127.0.0.1:3000)
  --room <id>        Table id (default from session)
  --key <seat-key>   Seat key (default from session)
  --session <file>   Session file (default .tcg-headless.json; "none" disables)
  --timeout <ms>     Give up after this long; 0 waits forever (default 840000)
  --any-chat         Wake on any chat from another player, not only questions
  --no-turn          Do not wake when the turn becomes yours
  --no-chat          Do not wake on chat at all
  --ok-min <ms>      Minimum auto-"ok" delay for Magic (default 2000)
  --ok-max <ms>      Maximum auto-"ok" delay for Magic (default 6000)
  -h, --help         Show this help`

function splitFlag(arg: string): [string, string | undefined] {
  const i = arg.indexOf('=')
  return i < 0 ? [arg, undefined] : [arg.slice(0, i), arg.slice(i + 1)]
}

function parse(argv: string[]): Options {
  const o: Options = { session: '.tcg-headless.json', timeout: 840_000, turn: true, chat: true, anyChat: false, okMin: 2000, okMax: 6000, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('-')) throw new HeadlessError(`Unexpected argument ${a}`)
    const [flag, inline] = splitFlag(a)
    const value = (): string => {
      if (inline !== undefined) return inline
      const v = argv[++i]
      if (v === undefined) throw new HeadlessError(`Missing value for ${flag}`)
      return v
    }
    switch (flag) {
      case '-h': case '--help': o.help = true; break
      case '--url': o.url = value(); break
      case '--room': o.room = value(); break
      case '--key': o.key = value(); break
      case '--password': o.password = value(); break
      case '--session': { const v = value(); o.session = v === 'none' ? null : v; break }
      case '--timeout': {
        const n = Number(value())
        if (!Number.isFinite(n) || n < 0) throw new HeadlessError('--timeout must be a non-negative number')
        o.timeout = n; break
      }
      case '--ok-min': {
        const n = Number(value())
        if (!Number.isFinite(n) || n < 0) throw new HeadlessError('--ok-min must be a non-negative number')
        o.okMin = n; break
      }
      case '--ok-max': {
        const n = Number(value())
        if (!Number.isFinite(n) || n < 0) throw new HeadlessError('--ok-max must be a non-negative number')
        o.okMax = n; break
      }
      case '--any-chat': o.anyChat = true; break
      case '--no-turn': o.turn = false; break
      case '--no-chat': o.chat = false; break
      default: throw new HeadlessError(`Unknown option ${flag}`)
    }
  }
  if (o.okMin > o.okMax) throw new HeadlessError('--ok-min cannot be greater than --ok-max')
  return o
}

function readSession(path: string | null): Session | null {
  if (!path) return null
  try { return JSON.parse(readFileSync(path, 'utf8')) as Session } catch { return null }
}

function logLine(l: { seat: number | null; name: string; text: string; chat?: boolean }) {
  return { seat: l.seat, name: l.name, text: l.text, ...(l.chat ? { chat: true } : {}) }
}

async function main() {
  const opts = parse(process.argv.slice(2))
  if (opts.help) { console.log(USAGE); return }
  if (!opts.turn && !opts.chat) throw new HeadlessError('Nothing to wait for: remove --no-turn or --no-chat')
  const saved = readSession(opts.session)
  const url = opts.url ?? saved?.url ?? process.env.TCG_URL ?? 'http://127.0.0.1:3000'
  const room = opts.room ?? saved?.room
  const key = opts.key ?? saved?.key
  if (!room) throw new HeadlessError('No table: pass --room <id> or use a session file')
  if (!key) throw new HeadlessError('No seat key: pass --key <key> or use a session file')
  const password = opts.password ?? saved?.password

  let baseline = 0, seenLog = 0, ready = false, resolved = false, resolveWait!: () => void
  let timer: NodeJS.Timeout | undefined, closedPoll: NodeJS.Timeout | undefined, okTimer: NodeJS.Timeout | undefined
  let prevTable: Map<string, CardView> | null = null
  let prevTurn: TableInfo['turn'] | null = null
  let pendingEvents: string[] = []
  const done = new Promise<void>(resolve => { resolveWait = resolve })

  const interruptAvailable = (): boolean => readSession(opts.session)?.interrupt === true
  const magic = () => client.room?.plugin === 'magic'
  const makeEvent = (event: string, extra: Record<string, unknown> = {}) => ({
    ok: true, event, room: client.room.id, seat: client.me, turn: client.info.turn, ...extra,
    log: client.log.slice(baseline).slice(-40).map(logLine),
  })
  const cancelOk = () => { if (okTimer) { clearTimeout(okTimer); okTimer = undefined } }
  const finish = (event: unknown, code = 0) => {
    if (resolved) return
    resolved = true
    cancelOk()
    if (timer) clearTimeout(timer)
    if (closedPoll) clearInterval(closedPoll)
    try { client.close() } catch {}
    console.log(JSON.stringify(event))
    process.exitCode = code
    resolveWait()
  }

  const detectMagicEvents = (): string[] => {
    if (!magic() || !client.room) return []
    const events: string[] = [], oppSeat = client.players.find(p => p.seat !== client.me)?.seat
    const lines = client.log.slice(seenLog)
    seenLog = client.log.length
    if (oppSeat !== undefined) {
      for (const l of lines) {
        if (l.seat !== oppSeat) continue
        if (l.chat) {
          if (/\b(attack(?:s|ing)?|swing(?:s|ing)?|combat|declare attackers|block(?:s|ing)?|blockers?)\b/i.test(l.text)) events.push(`attack: ${l.name}: ${l.text}`)
          else if (/\b(cast(?:s|ing)?|play(?:s|ing)?|activate(?:s|d)?|ability|abilities|trigger(?:s|ed)?)\b/i.test(l.text)) events.push(`cast: ${l.name}: ${l.text}`)
          continue
        }
        if (/puts .+ on the table/i.test(l.text)) events.push(`cast: ${l.name} ${l.text}`)
        else if (/attaches? .+ to /i.test(l.text)) events.push(`cast: ${l.name} ${l.text}`)
        else if (/turns .+ face up/i.test(l.text)) events.push(`cast: ${l.name} ${l.text}`)
      }
    }
    const curTable = new Map(client.views().filter(v => v.zone === TABLE && !v.on).map(v => [v.id, v]))
    if (prevTable) {
      for (const [id, v] of curTable) {
        if (v.holder !== oppSeat || !v.front) continue
        const old = prevTable.get(id)
        if (!old) events.push(`cast: ${v.front.name} entered the battlefield`)
        else if (old.turn === 0 && v.turn === 1 && v.front.kind !== 'land') {
          events.push(`${v.front.kind === 'creature' ? 'attack' : 'action'}: ${v.front.name} became tapped`)
        }
      }
      if (oppSeat !== undefined && prevTurn && prevTurn.seat === oppSeat && client.info.turn.seat === oppSeat && prevTurn.phase !== client.info.turn.phase) {
        const ph = client.room.phases[client.info.turn.phase] ?? ''
        if (/combat|attack/i.test(ph)) events.push(`attack: ${client.players.find(p => p.seat === oppSeat)?.name ?? 'opponent'} entered ${ph}`)
      }
    }
    prevTable = curTable
    prevTurn = client.info.turn
    return events
  }

  const fireOk = () => {
    okTimer = undefined
    if (resolved) return
    if (interruptAvailable()) {
      const events = pendingEvents
      pendingEvents = []
      finish(makeEvent('interrupt', { events }))
      return
    }
    pendingEvents = []
    try { void client.send({ do: 'say', text: 'ok' }, false) } catch {}
  }

  const check = () => {
    if (!ready || resolved || !client.room) return
    const lines = client.log.slice(baseline)
    const chats = opts.chat
      ? lines.filter(l => l.chat && l.seat !== client.me && (opts.anyChat || /\?/.test(l.text))).map(l => ({ seat: l.seat, name: l.name, text: l.text }))
      : []
    if (chats.length) {
      pendingEvents = []
      finish(makeEvent('chat', { chat: chats }))
      return
    }
    if (opts.turn && client.info.turn.seat === client.me) {
      pendingEvents = []
      finish(makeEvent('turn'))
      return
    }
    if (!magic()) return
    const events = detectMagicEvents()
    if (!events.length) return
    if (interruptAvailable()) {
      pendingEvents.push(...events)
      const all = pendingEvents
      pendingEvents = []
      finish(makeEvent('interrupt', { events: all }))
      return
    }
    pendingEvents.push(...events)
    if (!okTimer) okTimer = setTimeout(fireOk, randomInt(opts.okMin, opts.okMax + 1))
  }

  const client = new HeadlessClient({
    url, room, key, password,
    profile: saved?.profile ?? null,
    timeout: 15_000,
    quietMs: 10,
    fallbackMs: 40,
    onMessage: m => { if (ready && (m.t === 'log' || m.t === 'table' || m.t === 'state' || m.t === 'gone')) check() },
  })
  await client.connect()
  baseline = seenLog = client.log.length
  prevTable = new Map(client.views().filter(v => v.zone === TABLE && !v.on).map(v => [v.id, v]))
  prevTurn = client.info.turn
  ready = true
  check()
  if (!resolved) {
    if (opts.timeout > 0) timer = setTimeout(() => finish({ ok: false, event: 'timeout', room, seat: client.me, turn: client.info.turn }, 2), opts.timeout)
    closedPoll = setInterval(() => {
      if (client.closed) finish({ ok: false, event: 'closed', room, error: client.gone ?? 'The connection closed' }, 1)
    }, 500)
    await done
  }
}

main().catch(e => {
  console.error(`error: ${e instanceof HeadlessError ? e.message : (e as Error).stack ?? String(e)}`)
  process.exitCode = 1
})
