import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import type { LogLine, Profile, ToServer } from '../shared/messages.ts'
import { HeadlessClient, HeadlessError, createRoom, serverDecks } from './headless.ts'
import { PokemonPlayer, type Board, type CardSummary } from './pokemon.ts'

interface Session { url: string; room: string; key: string | null; profile: Profile; password?: string }

interface Options {
  url: string
  room?: string
  create: boolean
  plugin: string
  name?: string
  color?: string
  password?: string
  session: string | null
  json: boolean
  noKey: boolean
  quiet?: number
  fallback?: number
  timeout?: number
  help: boolean
}

const USAGE = `Usage: node tools/play.ts [options] [command [args...]]

Joins a table as a headless player (or creates one) and runs one command.
With no command and a terminal it opens a small prompt; otherwise it shows state.

Options:
  --url <url>          Server address (default $TCG_URL or http://127.0.0.1:3000)
  --room <id>          Table id (remembered in the session file)
  --create             Create a new table, using --plugin and optional --password
  --plugin <id>        Plugin for --create (default pokemon)
  --name <name>        Player name (default from session, then Headless)
  --color <#rrggbb>    Player colour
  --password <pass>    Table password
  --session <file>     Where the seat key is kept (default .tcg-headless.json; "none" disables)
  --no-key             Ignore the saved seat and sit down as a new player
  --json               Print machine-readable JSON
  --quiet <ms>         Quiet time after an action (default 25)
  --fallback <ms>      Wait for a reply when none arrives (default 120)
  --timeout <ms>       Connection and wait timeout (default 15000)
  -h, --help           Show this help

Commands:
  state | board                 Show the whole table
  hand | table                  Show your hand or your Pokémon in play
  log [n]                       Show the last n log lines (default 20)
  whoami                        Show your seat and the table
  load <file|-> [name]          Load a deck list into your seat
  loadfile <server-deck>        Load a deck that is on the server for this table
  decks                         List the server's decks for this table
  do <json>                     Send a raw message to the server
  cmd <line>                    Run a slash command or chat line (/, /draw 7, ...)
  say <text>                    Chat
  press <card> <button> [target] Press a plugin button on a card
  bar <button>                  Press a button in the plugin's bar (nested labels work)
  script <card> [label]         Run a card's Lackey script
  setup                         Draw 7, mulligan, lay prizes, play Basics, turn face up
  play <card> [mode]            Smart play from hand (or active/bench/play/discard)
  active <card> [down]          Put a card from hand as Active
  bench <card> [down]           Put a card from hand on the Bench
  attach <card> [target]        Attach energy/tool from hand to a Pokémon
  evolve <card> [target]        Evolve a Pokémon with a card from hand
  devolve <card>                Take the top evolution off
  damage <card> <n>             Add n damage (multiple of 10) to your Pokémon
  heal <card> <n>               Remove n damage (multiple of 10)
  condition <card> <name> [off] poison, burn, sleep, confuse or paralyze
  ko <card>                     Knock out your Pokémon (it and attachments go to Discard)
  switch <card>                 Make one of your Benched Pokémon Active
  prize [card]                  Take a prize (top of Prizes, or a named/id prize)
  discard <card>                Discard one of your cards
  turnup                        Turn your face-down Active and Bench face up
  draw [n] | shuffle [zone] | flip
  nextturn | nextphase
  leave                         Permanently leave your seat

Cards can be given by id or by (part of) their name. Quote names and button labels
that contain spaces.`

function splitFlag(arg: string): [string, string | undefined] {
  const i = arg.indexOf('=')
  return i < 0 ? [arg, undefined] : [arg.slice(0, i), arg.slice(i + 1)]
}

function parseFlags(argv: string[]): { opts: Options; rest: string[] } {
  const opts: Options = { url: process.env.TCG_URL ?? 'http://127.0.0.1:3000', create: false, plugin: 'pokemon', session: '.tcg-headless.json', json: false, noKey: false, help: false }
  let i = 0
  const value = (name: string, inline: string | undefined): string => {
    if (inline !== undefined) return inline
    const v = argv[++i]
    if (v === undefined) throw new HeadlessError(`Missing value for ${name}`)
    return v
  }
  for (; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') { i++; break }
    if (!a.startsWith('-') || a === '-') break
    const [flag, inline] = splitFlag(a)
    switch (flag) {
      case '-h': case '--help': opts.help = true; break
      case '--url': opts.url = value(flag, inline); break
      case '--room': opts.room = value(flag, inline); break
      case '--create': opts.create = true; break
      case '--plugin': opts.plugin = value(flag, inline); break
      case '--name': opts.name = value(flag, inline); break
      case '--color': opts.color = value(flag, inline); break
      case '--password': opts.password = value(flag, inline); break
      case '--session': { const v = value(flag, inline); opts.session = v === 'none' ? null : v; break }
      case '--no-key': opts.noKey = true; break
      case '--json': opts.json = true; break
      case '--quiet': opts.quiet = Number(value(flag, inline)); break
      case '--fallback': opts.fallback = Number(value(flag, inline)); break
      case '--timeout': opts.timeout = Number(value(flag, inline)); break
      default: throw new HeadlessError(`Unknown option ${flag}`)
    }
  }
  return { opts, rest: argv.slice(i) }
}

function splitLine(line: string): string[] {
  const out: string[] = []
  let cur = '', quote: string | null = null, esc = false, had = false
  for (const ch of line) {
    if (esc) { cur += ch; esc = false; had = true; continue }
    if (ch === '\\' && quote !== "'") { esc = true; continue }
    if (quote) { if (ch === quote) quote = null; else cur += ch; had = true; continue }
    if (ch === '"' || ch === "'") { quote = ch; had = true; continue }
    if (/\s/.test(ch)) { if (had) { out.push(cur); cur = ''; had = false } continue }
    cur += ch; had = true
  }
  if (esc) cur += '\\'
  if (had) out.push(cur)
  return out
}

function readSession(path: string | null): Session | null {
  if (!path) return null
  try { return JSON.parse(readFileSync(path, 'utf8')) as Session } catch { return null }
}

function writeSession(path: string | null, s: Session) {
  if (!path) return
  const dir = dirname(resolve(path))
  mkdirSync(dir, { recursive: true })
  writeFileSync(path, `${JSON.stringify(s, null, 2)}\n`, { mode: 0o600 })
}

function cardLine(c: CardSummary): string {
  const bits = [c.name ?? '(face down)']
  if (c.kind) bits.push(`[${c.kind}]`)
  if (c.hp !== undefined) bits.push(`${c.damage ?? 0}/${c.hp} HP`)
  else if (c.damage) bits.push(`${c.damage} dmg`)
  if (c.conditions.length) bits.push(c.conditions.join(','))
  if (!c.faceUp) bits.push('face down')
  if (c.attached?.length) bits.push(`+ ${c.attached.map(a => `${a.name ?? '?'}${a.under ? ' (under)' : ''}`).join(', ')}`)
  bits.push(`[${c.id}]`)
  return bits.join(' ')
}

function cardBlock(c: CardSummary): string {
  const head = `  - ${cardLine(c)}`
  return c.text ? `${head}\n      ${c.text.replace(/\n/g, '\n      ')}` : head
}

function formatBoard(b: Board): string {
  const out: string[] = []
  out.push(`Room ${b.room} · seat ${b.me} ${b.name} · turn ${b.turn.n}${b.turn.seat !== null ? ` (seat ${b.turn.seat})` : ''}`)
  if (b.stadium.count) out.push(`Stadium: ${b.stadium.cards.map(cardLine).join('; ') || b.stadium.count}`)
  for (const p of b.players) {
    out.push(`Seat ${p.seat} ${p.name}${p.online ? '' : ' (away)'} · prizes ${p.prizes.count} · deck ${p.deck.count} · hand ${p.hand}`)
    if (p.prizes.cards.length) out.push(`  Prizes: ${p.prizes.cards.map(cardLine).join('; ')}`)
    for (const [label, list] of [['Active', p.active], ['Bench', p.bench], ['Trainer', p.play], ['Other', p.other]] as const) {
      if (list.length) out.push(`  ${label}: ${list.map(cardLine).join('; ')}`)
    }
    if (p.discard.cards.length) out.push(`  Discard: ${p.discard.cards.map(c => c.name ?? '?').join(', ')}`)
  }
  out.push(`Your hand (${b.hand.length}):`)
  out.push(...b.hand.map(cardBlock))
  return out.join('\n')
}

function formatHand(cards: CardSummary[]): string {
  return cards.length ? cards.map(cardBlock).join('\n') : '  (empty)'
}

function formatLog(lines: LogLine[]): string {
  return lines.map(l => `${l.name ? `${l.name} ` : ''}${l.text}`).join('\n') || '(no log lines)'
}

function help() { console.log(USAGE) }

interface CommandResult { value?: unknown; text?: string }
type Runner = (cmd: string, rest: string[], client: HeadlessClient, pokemon: PokemonPlayer, sp: string | null) => Promise<CommandResult>

const run: Runner = async (cmd, rest, client, pokemon, sp) => {
  switch (cmd) {
    case 'state': case 'board': {
      const board = pokemon.board()
      return { value: board, text: formatBoard(board) }
    }
    case 'hand': {
      const board = pokemon.board()
      return { value: board.hand, text: formatHand(board.hand) }
    }
    case 'table': {
      const board = pokemon.board(), me = board.players.find(p => p.seat === board.me)
      const value = me ? { active: me.active, bench: me.bench, play: me.play, other: me.other } : null
      const rows: [string, CardSummary[]][] = me ? [['Active', me.active], ['Bench', me.bench], ['Trainer', me.play], ['Other', me.other]] : []
      const text = me ? rows.filter(([, l]) => l.length).map(([label, l]) => `${label}: ${l.map(cardLine).join('; ')}`).join('\n') || 'Nothing of yours is on the table' : 'You are not seated'
      return { value, text }
    }
    case 'log': {
      const n = rest[0] ? Math.max(1, Number(rest[0])) : 20
      if (!Number.isFinite(n)) throw new HeadlessError('Give a number of log lines')
      const lines = client.log.slice(-n)
      return { value: lines, text: formatLog(lines) }
    }
    case 'whoami': {
      const me = client.players.find(p => p.seat === client.me)
      const value = { room: client.room.id, plugin: client.room.plugin, seat: client.me, name: me?.name ?? null, host: client.host, watching: client.watching, locked: client.locked, profile: client.profile }
      return { value, text: `${value.name ?? '(watching)'} · seat ${value.seat} · room ${value.room} (${value.plugin})${value.locked ? ' · locked' : ''}` }
    }
    case 'load': {
      if (!rest[0]) throw new HeadlessError('Give a deck file, or - for stdin')
      const text = rest[0] === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(rest[0]), 'utf8')
      const name = rest[1] ?? (rest[0] === '-' ? 'Deck' : basename(rest[0]))
      await client.send({ do: 'deck', name, text })
      return { value: { name }, text: `Loaded ${name}` }
    }
    case 'loadfile': {
      const name = rest.join(' ').trim()
      if (!name) throw new HeadlessError('Give the name of a deck on the server')
      await client.send({ do: 'deck', name, file: name })
      return { value: { name }, text: `Loaded ${name}` }
    }
    case 'decks': {
      const decks = await serverDecks(client.opts.url, client.room.id)
      return { value: decks, text: decks.join('\n') || '(no decks on the server)' }
    }
    case 'do': {
      const raw = rest.join(' ').trim()
      if (!raw) throw new HeadlessError('Give a JSON message')
      let m: unknown
      try { m = JSON.parse(raw) } catch { throw new HeadlessError('That is not valid JSON') }
      if (!m || typeof m !== 'object' || Array.isArray(m)) throw new HeadlessError('Give a JSON object')
      await client.send(m as ToServer)
      return { value: { sent: true }, text: 'Sent' }
    }
    case 'cmd': {
      const line = rest.join(' ')
      if (!line) throw new HeadlessError('Give a command line')
      const r = await client.run(line)
      if (r.errors.length) throw new HeadlessError(r.errors.join('; '))
      if (r.locals.length) throw new HeadlessError(`Only the screen can do this: ${r.locals.join(', ')}`)
      return { value: { steps: r.steps.length }, text: 'Done' }
    }
    case 'say': {
      await pokemon.say(rest.join(' '))
      return { text: 'Said' }
    }
    case 'press': {
      if (!rest[0] || !rest[1]) throw new HeadlessError('Usage: press <card> <button> [target]')
      const card = client.resolveCard(rest[0], 'any')
      const target = rest[2] ? client.resolveCard(rest[2], 'table').id : undefined
      const r = await client.press(card.id, rest[1], target)
      return { value: { notes: r.notes }, text: r.notes.join('\n') || 'Pressed' }
    }
    case 'bar': {
      const label = rest.join(' ').trim()
      if (!label) throw new HeadlessError('Give a button label')
      const r = await client.bar(label)
      return { value: { notes: r.notes }, text: r.notes.join('\n') || 'Pressed' }
    }
    case 'script': {
      if (!rest[0]) throw new HeadlessError('Usage: script <card> [label]')
      const card = client.resolveCard(rest[0], 'any'), label = rest.slice(1).join(' ') || undefined
      const r = await client.script(card.id, label)
      if (r.errors.length) throw new HeadlessError(r.errors.join('; '))
      return { value: { steps: r.steps.length }, text: 'Ran script' }
    }
    case 'setup': {
      const actions = await pokemon.setup()
      return { value: { actions }, text: actions.length ? actions.join('\n') : 'Nothing to set up' }
    }
    case 'play': {
      if (!rest[0]) throw new HeadlessError('Usage: play <card> [mode]')
      const notes = await pokemon.play(rest[0], rest[1])
      return { value: { notes }, text: notes.join('\n') || 'Played' }
    }
    case 'active': {
      if (!rest[0]) throw new HeadlessError('Usage: active <card> [down]')
      const notes = await pokemon.playActive(rest[0], rest[1] === 'down')
      return { value: { notes }, text: notes.join('\n') || 'Played as Active' }
    }
    case 'bench': {
      if (!rest[0]) throw new HeadlessError('Usage: bench <card> [down]')
      const notes = await pokemon.playBench(rest[0], rest[1] === 'down')
      return { value: { notes }, text: notes.join('\n') || 'Played to Bench' }
    }
    case 'attach': {
      if (!rest[0]) throw new HeadlessError('Usage: attach <card> [target]')
      const notes = await pokemon.attach(rest[0], rest[1])
      return { value: { notes }, text: notes.join('\n') || 'Attached' }
    }
    case 'evolve': {
      if (!rest[0]) throw new HeadlessError('Usage: evolve <card> [target]')
      const notes = await pokemon.evolve(rest[0], rest[1])
      return { value: { notes }, text: notes.join('\n') || 'Evolved' }
    }
    case 'devolve': {
      if (!rest[0]) throw new HeadlessError('Usage: devolve <card>')
      const notes = await pokemon.devolve(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Devolved' }
    }
    case 'damage': {
      if (!rest[0] || rest[1] === undefined) throw new HeadlessError('Usage: damage <card> <n>')
      await pokemon.damage(rest[0], Number(rest[1]))
      return { text: 'Damage added' }
    }
    case 'heal': {
      if (!rest[0] || rest[1] === undefined) throw new HeadlessError('Usage: heal <card> <n>')
      await pokemon.heal(rest[0], Number(rest[1]))
      return { text: 'Damage removed' }
    }
    case 'condition': {
      if (!rest[0] || !rest[1]) throw new HeadlessError('Usage: condition <card> <name> [off]')
      const notes = await pokemon.condition(rest[0], rest[1], rest[2] !== 'off')
      return { value: { notes }, text: notes.join('\n') || 'Condition updated' }
    }
    case 'ko': case 'knockout': {
      if (!rest[0]) throw new HeadlessError('Usage: ko <card>')
      const notes = await pokemon.knockout(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Knocked out' }
    }
    case 'switch': {
      if (!rest[0]) throw new HeadlessError('Usage: switch <card>')
      const notes = await pokemon.switchActive(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Switched' }
    }
    case 'prize': {
      const notes = await pokemon.takePrize(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Took prize' }
    }
    case 'discard': {
      if (!rest[0]) throw new HeadlessError('Usage: discard <card>')
      const notes = await pokemon.discard(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Discarded' }
    }
    case 'turnup': {
      const notes = await pokemon.turnUp()
      return { value: { notes }, text: notes.join('\n') || 'Turned face up' }
    }
    case 'draw': {
      await pokemon.draw(rest[0] ? Number(rest[0]) : 1)
      return { text: 'Drew' }
    }
    case 'shuffle': {
      await pokemon.shuffle(rest[0])
      return { text: 'Shuffled' }
    }
    case 'flip': {
      await pokemon.flipCoin()
      const roll = client.rolls.at(-1)
      return { value: { roll: roll?.text }, text: roll?.text ?? 'Flipped' }
    }
    case 'nextturn': {
      await pokemon.nextTurn()
      return { text: 'Next turn' }
    }
    case 'nextphase': {
      await pokemon.nextPhase()
      return { text: 'Next phase' }
    }
    case 'leave': {
      await client.leave()
      if (sp) rmSync(sp, { force: true })
      return { text: 'Left the table' }
    }
    case 'help': help(); return {}
    default: throw new HeadlessError(`Unknown command "${cmd}". Try help.`)
  }
}

async function execute(cmd: string, rest: string[], opts: Options, client: HeadlessClient, pokemon: PokemonPlayer, sp: string | null) {
  const before = client.notices.length
  const result = await run(cmd, rest, client, pokemon, sp)
  const notices = client.notices.slice(before)
  if (opts.json) {
    const payload: Record<string, unknown> = { ok: notices.length === 0 }
    if (notices.length) payload.notices = notices
    if (result.value !== undefined) payload.result = result.value
    console.log(JSON.stringify(payload))
  } else {
    if (result.text) console.log(result.text)
    for (const n of notices) console.error(`notice: ${n}`)
  }
  if (notices.length) process.exitCode = 1
}

async function repl(opts: Options, client: HeadlessClient, pokemon: PokemonPlayer, sp: string | null) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'tcg> ' })
  console.log(`Connected to ${client.room.id} as seat ${client.me}. Type help for commands.`)
  rl.prompt()
  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) { rl.prompt(); continue }
    if (trimmed === 'quit' || trimmed === 'exit') break
    const parts = splitLine(trimmed)
    if (parts.length) {
      try { await execute(parts[0], parts.slice(1), opts, client, pokemon, sp) }
      catch (e) { console.error(`error: ${(e as Error).message}`) }
    }
    rl.prompt()
  }
  rl.close()
}

async function main() {
  let parsed: { opts: Options; rest: string[] }
  try { parsed = parseFlags(process.argv.slice(2)) } catch (e) { console.error(`error: ${(e as Error).message}`); process.exitCode = 1; return }
  const { opts, rest } = parsed
  if (opts.help) { help(); return }
  if (opts.quiet !== undefined && !Number.isFinite(opts.quiet)) throw new HeadlessError('--quiet must be a number')
  if (opts.fallback !== undefined && !Number.isFinite(opts.fallback)) throw new HeadlessError('--fallback must be a number')
  if (opts.timeout !== undefined && !Number.isFinite(opts.timeout)) throw new HeadlessError('--timeout must be a number')
  const sp = opts.session
  const saved = readSession(sp)
  const savedHere = saved && saved.url === opts.url && (!opts.room || saved.room === opts.room) ? saved : null
  let room = opts.room ?? (saved && saved.url === opts.url ? saved.room : undefined)
  if (opts.create) {
    room = await createRoom(opts.url, opts.plugin, opts.password ?? '')
    console.error(`Created table ${room}`)
  }
  if (!room) throw new HeadlessError('No table: pass --room <id> or --create')
  const password = opts.password ?? savedHere?.password
  const key = opts.noKey ? null : savedHere?.key ?? null
  const name = opts.name ?? saved?.profile?.name ?? 'Headless'
  const color = opts.color ?? saved?.profile?.color ?? '#4f7cff'
  if (!name.trim()) throw new HeadlessError('Player name cannot be empty')
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new HeadlessError('Colour must look like #4f7cff')
  const profile: Profile = { name: name.trim(), color }
  const client = new HeadlessClient({
    url: opts.url, room, profile, key, password,
    ...(opts.timeout !== undefined ? { timeout: opts.timeout } : {}),
    ...(opts.quiet !== undefined ? { quietMs: opts.quiet } : {}),
    ...(opts.fallback !== undefined ? { fallbackMs: opts.fallback } : {}),
  })
  await client.connect()
  writeSession(sp, { url: opts.url, room, key: client.key, profile: key && saved ? saved.profile : profile, ...(password ? { password } : {}) })
  if (client.me < 0) console.error('Joined as a spectator: all seats are taken or the profile was refused')
  const pokemon = new PokemonPlayer(client)
  try {
    if (!rest.length && process.stdin.isTTY) await repl(opts, client, pokemon, sp)
    else {
      const cmd = rest[0] ?? 'state'
      await execute(cmd, rest.slice(1), opts, client, pokemon, sp)
    }
  } finally {
    client.close()
  }
}

main().catch(e => {
  console.error(`error: ${e instanceof HeadlessError ? e.message : (e as Error).stack ?? String(e)}`)
  process.exitCode = 1
})
