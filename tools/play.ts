import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import type { LogLine, Profile, ToServer } from '../shared/messages.ts'
import { HeadlessClient, HeadlessError, createRoom, serverDecks } from './headless.ts'
import { MagicPlayer, type MagicBoard, type MagicCardSummary } from './magic.ts'
import { PokemonPlayer, type Board, type CardSummary } from './pokemon.ts'

interface Session { url: string; room: string; key: string | null; profile: Profile; password?: string; interrupt?: boolean }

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
  --timeout <ms>       Connection and wait timeout (default 15000)
  -h, --help           Show this help

Commands:
  state | board                 Show the whole table
  hand | table                  Show your hand or your cards in play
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
  play <card> [mode]            Smart play from hand (or active/bench/play/discard/cast)
  attach <card> [target]        Attach energy/tool (Pokémon) or aura/equipment (Magic)
  discard <card>                Discard one of your cards
  draw [n] | shuffle [zone] | flip
  nextturn | nextphase          What a phase does by itself, such as drawing, is done by the server
  answer [n | n,n,... | none]    Show the question of a card or the setup, or answer it: the n-th answer, or the cards with these numbers
  leave                         Permanently leave your seat
  interrupt [on|off]            Show or set the Magic watcher's Interrupt Available flag

Pokémon:
  setup                         Draw 7, mulligan, lay prizes, play Basics, turn face up
  active <card> [down]          Put a card from hand as Active
  bench <card> [down]           Put a card from hand on the Bench
  evolve <card> [target]        Evolve a Pokémon with a card from hand
  devolve <card>                Take the top evolution off
  damage <card> <n>             Add n damage (multiple of 10) to your Pokémon
  heal <card> <n>               Remove n damage (multiple of 10)
  condition <card> <name> [off] poison, burn, sleep, confuse or paralyze
  ko <card>                     Knock out your Pokémon (it and attachments go to Discard)
  switch <card>                 Make one of your Benched Pokémon Active
  prize [card]                  Take a prize (top of Prizes, or a named/id prize)
  turnup                        Turn your face-down Active and Bench face up

Magic:
  land <card> [tapped]          Play a land from hand
  cast <card> [target] [down]   Cast a spell (or play a card) from hand / command zone
  commander <card> [free]       Cast your commander from the command zone; free leaves the tax as it is
  tap <card> | untap <card> | untapall
  counter <card> [color] [n]    Add counters (default green +1/+1, 1)
  life <n> | life +<n> | life -<n>
  stat <label|index> <op> <n>   Change a player counter (Life, Poison, Energy, ...)
  cmddamage <from-seat> <n>     Add commander damage from a seat
  mulligan | tidy | look [n]    Mulligan, tidy rows, look at top n library cards
  graveyard <card> | exile <card> | tohand <card> | commandzone <card>
  resolve <card>                Resolve a spell on the table
  setphase <n> | setturn <n>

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
    out.push(`Seat ${p.seat} ${p.name}${p.online ? '' : ' (away)'}${p.out ? ' (out of the game)' : ''} · prizes ${p.prizes.count} · deck ${p.deck.count} · hand ${p.hand}`)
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

function magicCardLine(c: MagicCardSummary): string {
  const bits = [c.name ?? '(face down)']
  if (c.kind) bits.push(`[${c.kind}]`)
  if (c.tapped) bits.push('tapped')
  const cs = Object.entries(c.counters)
  if (cs.length) bits.push(cs.map(([k, v]) => `${k}:${v}`).join(','))
  if (c.tax) bits.push(`tax ${c.tax}`)
  if (!c.faceUp) bits.push('face down')
  if (c.attached?.length) bits.push(`+ ${c.attached.map(a => `${a.name ?? '?'}${a.tapped ? ' (tapped)' : ''}`).join(', ')}`)
  bits.push(`[${c.id}]`)
  return bits.join(' ')
}

function magicCardBlock(c: MagicCardSummary): string {
  const head = `  - ${magicCardLine(c)}`
  return c.text ? `${head}\n      ${c.text.replace(/\n/g, '\n      ')}` : head
}

function formatMagicBoard(b: MagicBoard): string {
  const out: string[] = []
  out.push(`Room ${b.room} · seat ${b.me} ${b.name} · turn ${b.turn.n}${b.turn.seat !== null ? ` (seat ${b.turn.seat})` : ''}${b.phaseName ? ` · ${b.phaseName}` : ''}`)
  if (b.stack.length) out.push(`Stack: ${b.stack.map(c => `${c.name ?? '?'} (seat ${c.holder})${c.tapped ? ' tapped' : ''}`).join('; ')}`)
  for (const p of b.players) {
    const stats = p.stats.map(s => `${s.label} ${s.value}`).join(' · ')
    out.push(`Seat ${p.seat} ${p.name}${p.online ? '' : ' (away)'}${p.out ? ' (out of the game)' : ''} · ${stats} · hand ${p.handCount} · library ${p.library.count}`)
    for (const [label, list] of [['Creatures', p.creatures], ['Other permanents', p.others], ['Lands', p.lands], ['Spell', p.spell], ['Other', p.other]] as const) {
      if (list.length) out.push(`  ${label}: ${list.map(magicCardLine).join('; ')}`)
    }
    if (p.command.cards.length) out.push(`  Command: ${p.command.cards.map(magicCardLine).join('; ')}`)
    if (p.graveyard.cards.length) out.push(`  Graveyard: ${p.graveyard.cards.map(c => c.name ?? '?').join(', ')}`)
    if (p.exile.cards.length) out.push(`  Exile: ${p.exile.cards.map(c => c.name ?? '?').join(', ')}`)
    const damage = Object.entries(p.damage).map(([s, n]) => `${n} from seat ${s}`)
    if (damage.length) out.push(`  Damage: ${damage.join(', ')}`)
  }
  out.push(`Your hand (${b.hand.length}):`)
  out.push(...(b.hand.length ? b.hand.map(magicCardBlock) : ['  (empty)']))
  return out.join('\n')
}

function formatLog(lines: LogLine[]): string {
  return lines.map(l => `${l.name ? `${l.name} ` : ''}${l.text}`).join('\n') || '(no log lines)'
}

function help() { console.log(USAGE) }

function changeInterrupt(sp: string | null, value?: string): boolean {
  if (!sp) throw new HeadlessError('Need a session file (not --session none) to store the interrupt flag')
  const s = readSession(sp)
  if (!s) throw new HeadlessError('No session file yet; join a table first')
  if (value === 'on' || value === 'off') {
    const on = value === 'on'
    writeSession(sp, { ...s, interrupt: on })
    return on
  }
  if (value === undefined || value === 'status') return s.interrupt === true
  throw new HeadlessError('Usage: interrupt [on|off]')
}

interface CommandResult { value?: unknown; text?: string }
type Game = PokemonPlayer | MagicPlayer
type Runner = (cmd: string, rest: string[], client: HeadlessClient, game: Game, sp: string | null) => Promise<CommandResult>

const run: Runner = async (cmd, rest, client, game, sp) => {
  const pokemon = game instanceof PokemonPlayer ? game : null
  const magic = game instanceof MagicPlayer ? game : null
  const poke = (): PokemonPlayer => {
    if (!pokemon) throw new HeadlessError('That command is for Pokémon tables')
    return pokemon
  }
  const mag = (): MagicPlayer => {
    if (!magic) throw new HeadlessError('That command is for Magic tables')
    return magic
  }
  switch (cmd) {
    case 'state': case 'board': {
      if (game instanceof MagicPlayer) {
        const board = game.board()
        return { value: board, text: formatMagicBoard(board) }
      }
      const board = game.board()
      return { value: board, text: formatBoard(board) }
    }
    case 'hand': {
      if (game instanceof MagicPlayer) {
        const hand = game.board().hand
        return { value: hand, text: hand.length ? hand.map(magicCardBlock).join('\n') : '  (empty)' }
      }
      const board = game.board()
      return { value: board.hand, text: formatHand(board.hand) }
    }
    case 'table': {
      if (game instanceof MagicPlayer) {
        const board = game.board(), me = board.players.find(p => p.seat === board.me)
        const value = me ? { creatures: me.creatures, others: me.others, lands: me.lands, spell: me.spell, other: me.other } : null
        const rows: [string, MagicCardSummary[]][] = me ? [['Creatures', me.creatures], ['Other permanents', me.others], ['Lands', me.lands], ['Spell', me.spell], ['Other', me.other]] : []
        const text = me ? rows.filter(([, l]) => l.length).map(([label, l]) => `${label}: ${l.map(magicCardLine).join('; ')}`).join('\n') || 'Nothing of yours is on the table' : 'You are not seated'
        return { value, text }
      }
      const board = poke().board(), me = board.players.find(p => p.seat === board.me)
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
      await game.say(rest.join(' '))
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
      const actions = await poke().setup()
      return { value: { actions }, text: actions.length ? actions.join('\n') : 'Nothing to set up' }
    }
    case 'play': {
      if (!rest[0]) throw new HeadlessError('Usage: play <card> [mode]')
      const notes = await game.play(rest[0], rest[1])
      return { value: { notes }, text: notes.join('\n') || 'Played' }
    }
    case 'active': {
      if (!rest[0]) throw new HeadlessError('Usage: active <card> [down]')
      const notes = await poke().playActive(rest[0], rest[1] === 'down')
      return { value: { notes }, text: notes.join('\n') || 'Played as Active' }
    }
    case 'bench': {
      if (!rest[0]) throw new HeadlessError('Usage: bench <card> [down]')
      const notes = await poke().playBench(rest[0], rest[1] === 'down')
      return { value: { notes }, text: notes.join('\n') || 'Played to Bench' }
    }
    case 'attach': {
      if (!rest[0]) throw new HeadlessError('Usage: attach <card> [target]')
      if (game instanceof MagicPlayer) {
        if (!rest[1]) throw new HeadlessError('Usage: attach <card> <target>')
        const notes = await game.attach(rest[0], rest[1])
        return { value: { notes }, text: notes.join('\n') || 'Attached' }
      }
      if (!rest[1]) throw new HeadlessError('Usage: attach <card> [target]')
      const notes = await poke().attach(rest[0], rest[1])
      return { value: { notes }, text: notes.join('\n') || 'Attached' }
    }
    case 'evolve': {
      if (!rest[0]) throw new HeadlessError('Usage: evolve <card> [target]')
      const notes = await poke().evolve(rest[0], rest[1])
      return { value: { notes }, text: notes.join('\n') || 'Evolved' }
    }
    case 'devolve': {
      if (!rest[0]) throw new HeadlessError('Usage: devolve <card>')
      const notes = await poke().devolve(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Devolved' }
    }
    case 'damage': {
      if (!rest[0] || rest[1] === undefined) throw new HeadlessError('Usage: damage <card> <n>')
      await poke().damage(rest[0], Number(rest[1]))
      return { text: 'Damage added' }
    }
    case 'heal': {
      if (!rest[0] || rest[1] === undefined) throw new HeadlessError('Usage: heal <card> <n>')
      await poke().heal(rest[0], Number(rest[1]))
      return { text: 'Damage removed' }
    }
    case 'condition': {
      if (!rest[0] || !rest[1]) throw new HeadlessError('Usage: condition <card> <name> [off]')
      const notes = await poke().condition(rest[0], rest[1], rest[2] !== 'off')
      return { value: { notes }, text: notes.join('\n') || 'Condition updated' }
    }
    case 'ko': case 'knockout': {
      if (!rest[0]) throw new HeadlessError('Usage: ko <card>')
      const notes = await poke().knockout(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Knocked out' }
    }
    case 'switch': {
      if (!rest[0]) throw new HeadlessError('Usage: switch <card>')
      const notes = await poke().switchActive(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Switched' }
    }
    case 'prize': {
      const notes = await poke().takePrize(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Took prize' }
    }
    case 'discard': {
      if (!rest[0]) throw new HeadlessError('Usage: discard <card>')
      const notes = await game.discard(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Discarded' }
    }
    case 'turnup': {
      const notes = await poke().turnUp()
      return { value: { notes }, text: notes.join('\n') || 'Turned face up' }
    }
    case 'land': {
      if (!rest[0]) throw new HeadlessError('Usage: land <card> [tapped]')
      const notes = await mag().playLand(rest[0], rest.slice(1).some(x => x.toLowerCase() === 'tapped'))
      return { value: { notes }, text: notes.join('\n') || 'Played land' }
    }
    case 'cast': {
      if (!rest[0]) throw new HeadlessError('Usage: cast <card> [target] [down]')
      const isDown = (s: string | undefined) => !!s && ['down', 'face-down', 'facedown', 'face_down'].includes(s.toLowerCase())
      const faceDown = rest.slice(1).some(isDown)
      const target = rest[1] && !isDown(rest[1]) ? rest[1] : undefined
      const notes = await mag().cast(rest[0], target, faceDown)
      return { value: { notes }, text: notes.join('\n') || 'Cast' }
    }
    case 'commander': {
      if (!rest[0]) throw new HeadlessError('Usage: commander <card> [free]')
      const notes = await mag().castCommander(rest[0], rest.slice(1).some(x => x.toLowerCase() === 'free'))
      return { value: { notes }, text: notes.join('\n') || 'Cast commander' }
    }
    case 'tap': {
      if (!rest[0]) throw new HeadlessError('Usage: tap <card>')
      await mag().tap(rest[0], true)
      return { text: 'Tapped' }
    }
    case 'untap': {
      if (!rest[0]) throw new HeadlessError('Usage: untap <card>')
      await mag().tap(rest[0], false)
      return { text: 'Untapped' }
    }
    case 'untapall': {
      const notes = await mag().untapAll()
      return { value: { notes }, text: notes.join('\n') || 'Untapped all' }
    }
    case 'counter': {
      if (!rest[0]) throw new HeadlessError('Usage: counter <card> [color] [n]')
      const second = rest[1]
      let color = 'green', by = 1
      if (second !== undefined && Number.isFinite(Number(second))) by = Number(second)
      else { if (second) color = second; if (rest[2] !== undefined) by = Number(rest[2]) }
      if (!Number.isFinite(by)) throw new HeadlessError('Counter amount must be a number')
      await mag().addCounter(rest[0], color, by)
      return { text: 'Counter added' }
    }
    case 'life': {
      if (!rest[0]) throw new HeadlessError('Usage: life <n> | life +<n> | life -<n>')
      const raw = rest[0], n = Number(raw)
      if (!Number.isFinite(n)) throw new HeadlessError('Life must be a number')
      if (raw.startsWith('+') || raw.startsWith('-')) await mag().addLife(n)
      else await mag().setLife(n)
      return { text: 'Life updated' }
    }
    case 'stat': {
      if (!rest[0] || !rest[1] || rest[2] === undefined) throw new HeadlessError('Usage: stat <label|index> <op> <n>')
      const op = rest[1]
      if (!['=', '+', '-', '*'].includes(op)) throw new HeadlessError('Operator must be one of = + - *')
      const n = Number(rest[2])
      if (!Number.isFinite(n)) throw new HeadlessError('Value must be a number')
      const index = /^\d+$/.test(rest[0]) ? Number(rest[0]) : rest[0]
      await mag().setStat(index, op as '=' | '+' | '-' | '*', n)
      return { text: 'Stat updated' }
    }
    case 'cmddamage': {
      if (!rest[0] || rest[1] === undefined) throw new HeadlessError('Usage: cmddamage <from-seat> <n>')
      await mag().addCommanderDamage(Number(rest[0]), Number(rest[1]))
      return { text: 'Commander damage updated' }
    }
    case 'mulligan': {
      const notes = await mag().mulligan()
      return { value: { notes }, text: notes.join('\n') || 'Mulliganed' }
    }
    case 'tidy': {
      const notes = await mag().tidy()
      return { value: { notes }, text: notes.join('\n') || 'Tidied' }
    }
    case 'look': {
      const n = rest[0] ? Number(rest[0]) : 1
      const got = await mag().lookTop(n)
      return { value: got, text: got?.cards.map((c: { name: string }) => c.name).join('\n') || 'Looked' }
    }
    case 'graveyard': {
      if (!rest[0]) throw new HeadlessError('Usage: graveyard <card>')
      const notes = await mag().toGraveyard(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Moved to graveyard' }
    }
    case 'exile': {
      if (!rest[0]) throw new HeadlessError('Usage: exile <card>')
      const notes = await mag().exile(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Exiled' }
    }
    case 'tohand': {
      if (!rest[0]) throw new HeadlessError('Usage: tohand <card>')
      const notes = await mag().toHand(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Moved to hand' }
    }
    case 'commandzone': {
      if (!rest[0]) throw new HeadlessError('Usage: commandzone <card>')
      const notes = await mag().commandZone(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Moved to command zone' }
    }
    case 'resolve': {
      if (!rest[0]) throw new HeadlessError('Usage: resolve <card>')
      const notes = await mag().resolveSpell(rest[0])
      return { value: { notes }, text: notes.join('\n') || 'Resolved' }
    }
    case 'setphase': {
      if (rest[0] === undefined) throw new HeadlessError('Usage: setphase <n>')
      await mag().setPhase(Number(rest[0]))
      return { text: 'Phase set' }
    }
    case 'setturn': {
      if (rest[0] === undefined) throw new HeadlessError('Usage: setturn <n>')
      await mag().setTurn(Number(rest[0]))
      return { text: 'Turn set' }
    }
    case 'interrupt': {
      const on = changeInterrupt(sp, rest[0])
      return { value: { interrupt: on }, text: `Interrupt available: ${on ? 'on' : 'off'}` }
    }
    case 'draw': {
      await game.draw(rest[0] ? Number(rest[0]) : 1)
      return { text: 'Drew' }
    }
    case 'shuffle': {
      await game.shuffle(rest[0])
      return { text: 'Shuffled' }
    }
    case 'flip': {
      await game.flipCoin()
      const roll = client.rolls.at(-1)
      return { value: { roll: roll?.text }, text: roll?.text ?? 'Flipped' }
    }
    case 'answer': {
      const q = client.asked?.question, cards = q?.cards; if (q && cards && rest[0] !== undefined) {
        const ids = rest[0] === 'none' ? [] : rest[0].split(',').map(n => cards[Number(n) - 1]?.id ?? ''); if (ids.includes('')) throw new HeadlessError(`Give numbers from 1 to ${cards.length}`)
        await client.send({ do: 'answer', step: q.step, port: q.choices[0].port, ids }); return { text: 'Chosen' }
      }
      const pick = rest[0] === undefined ? undefined : q?.choices[Number(rest[0]) - 1]
      if (!q) return { value: { asked: client.asked }, text: client.asked ? `Waiting for ${client.asked.waiting.join(', ')}` : 'There is no question' }
      if (rest[0] === undefined) return { value: { asked: client.asked }, text: `${q.title}: ${q.text}${q.hint ? `\n${q.hint}` : ''}\n${(cards ? cards.map(c => ({ label: `${c.front.name}${c.ok ? '' : ' (cannot be chosen)'}` })) : q.choices).map((c, i) => `  ${i + 1}. ${c.label}`).join('\n')}` }
      if (!pick) throw new HeadlessError(`Give a number from 1 to ${q.choices.length}`)
      await client.send({ do: 'answer', step: q.step, port: pick.port, value: pick.value })
      return { text: pick.label }
    }
    case 'nextturn': {
      await game.nextTurn()
      return { text: 'Next turn' }
    }
    case 'nextphase': {
      await game.nextPhase()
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

async function execute(cmd: string, rest: string[], opts: Options, client: HeadlessClient, game: Game, sp: string | null) {
  const before = client.notices.length
  const result = await run(cmd, rest, client, game, sp)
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

async function repl(opts: Options, client: HeadlessClient, game: Game, sp: string | null) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'tcg> ' })
  console.log(`Connected to ${client.room.id} as seat ${client.me}. Type help for commands.`)
  rl.prompt()
  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) { rl.prompt(); continue }
    if (trimmed === 'quit' || trimmed === 'exit') break
    const parts = splitLine(trimmed)
    if (parts.length) {
      try { await execute(parts[0], parts.slice(1), opts, client, game, sp) }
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
  if (opts.timeout !== undefined && !Number.isFinite(opts.timeout)) throw new HeadlessError('--timeout must be a number')
  const sp = opts.session
  const saved = readSession(sp)
  const savedHere = saved && saved.url === opts.url && (!opts.room || saved.room === opts.room) ? saved : null
  if (rest[0] === 'interrupt' && !opts.create) {
    const on = changeInterrupt(sp, rest[1])
    if (opts.json) console.log(JSON.stringify({ ok: true, result: { interrupt: on } }))
    else console.log(`Interrupt available: ${on ? 'on' : 'off'}`)
    return
  }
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
  })
  await client.connect()
  const keepInterrupt = !opts.create && !opts.noKey && savedHere?.interrupt === true
  writeSession(sp, { url: opts.url, room, key: client.key, profile: key && saved ? saved.profile : profile, ...(password ? { password } : {}), ...(keepInterrupt ? { interrupt: true } : {}) })
  if (client.me < 0) console.error('Joined as a spectator: all seats are taken or the profile was refused')
  const game: Game = client.room.plugin === 'magic' ? new MagicPlayer(client) : new PokemonPlayer(client)
  try {
    if (!rest.length && process.stdin.isTTY) await repl(opts, client, game, sp)
    else {
      const cmd = rest[0] ?? 'state'
      await execute(cmd, rest.slice(1), opts, client, game, sp)
    }
  } finally {
    client.close()
  }
}

main().catch(e => {
  console.error(`error: ${e instanceof HeadlessError ? e.message : (e as Error).stack ?? String(e)}`)
  process.exitCode = 1
})
