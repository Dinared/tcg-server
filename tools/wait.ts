import { readFileSync } from 'node:fs'
import { HeadlessClient, HeadlessError } from './headless.ts'
import type { Profile } from '../shared/messages.ts'

interface Session { url: string; room: string; key: string | null; profile: Profile; password?: string }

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
  help: boolean
}

const USAGE = `Usage: node tools/wait.ts [options]

Blocks until it becomes your turn in the table, or another player sends a chat
question, then prints one JSON event line and exits (waking whoever ran it).

Options:
  --url <url>        Server address (default from session, then $TCG_URL, then http://127.0.0.1:3000)
  --room <id>        Table id (default from session)
  --key <seat-key>   Seat key (default from session)
  --session <file>   Session file (default .tcg-headless.json; "none" disables)
  --timeout <ms>     Give up after this long; 0 waits forever (default 840000)
  --any-chat         Wake on any chat from another player, not only questions
  --no-turn          Do not wake when the turn becomes yours
  --no-chat          Do not wake on chat at all
  -h, --help         Show this help`

function splitFlag(arg: string): [string, string | undefined] {
  const i = arg.indexOf('=')
  return i < 0 ? [arg, undefined] : [arg.slice(0, i), arg.slice(i + 1)]
}

function parse(argv: string[]): Options {
  const o: Options = { session: '.tcg-headless.json', timeout: 840_000, turn: true, chat: true, anyChat: false, help: false }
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
      case '--any-chat': o.anyChat = true; break
      case '--no-turn': o.turn = false; break
      case '--no-chat': o.chat = false; break
      default: throw new HeadlessError(`Unknown option ${flag}`)
    }
  }
  return o
}

function readSession(path: string | null): Session | null {
  if (!path) return null
  try { return JSON.parse(readFileSync(path, 'utf8')) as Session } catch { return null }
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

  let baseline = 0, ready = false, resolved = false, resolveWait!: () => void
  let timer: NodeJS.Timeout | undefined, closedPoll: NodeJS.Timeout | undefined
  const done = new Promise<void>(resolve => { resolveWait = resolve })

  const newLines = () => client.log.slice(baseline)
  const check = () => {
    if (!ready || resolved || !client.room) return
    const lines = newLines()
    const chats = opts.chat
      ? lines.filter(l => l.chat && l.seat !== client.me && (opts.anyChat || /\?/.test(l.text))).map(l => ({ seat: l.seat, name: l.name, text: l.text }))
      : []
    const myTurn = opts.turn && client.info.turn.seat === client.me
    if (!myTurn && !chats.length) return
    finish({
      ok: true,
      event: myTurn ? 'turn' : 'chat',
      room: client.room.id,
      seat: client.me,
      turn: client.info.turn,
      ...(chats.length ? { chat: chats } : {}),
      log: lines.slice(-40).map(l => ({ seat: l.seat, name: l.name, text: l.text, ...(l.chat ? { chat: true } : {}) })),
    }, 0)
  }
  const finish = (event: unknown, code = 0) => {
    if (resolved) return
    resolved = true
    if (timer) clearTimeout(timer)
    if (closedPoll) clearInterval(closedPoll)
    try { client.close() } catch {}
    console.log(JSON.stringify(event))
    process.exitCode = code
    resolveWait()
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
  baseline = client.log.length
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
