import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Print } from '../server/game.ts'
import { readOurs } from '../server/ours.ts'
import { Rooms, type Services } from '../server/rooms.ts'
import { connectSockets } from '../server/sockets.ts'
import { parsePluginInfo } from '../shared/lackey/plugininfo.ts'
import { kindOf, type Ours, slotOf } from '../shared/ours.ts'
import { createRoom, HeadlessClient, serverDecks } from '../tools/headless.ts'
import { PokemonPlayer } from '../tools/pokemon.ts'

const zone = (label: string, owner: string, others: string, shared = 'no') =>
  `<gamezone><label>${label}</label><isshared>${shared}</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`

const INFO = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Deck', 'no', 'no')}${zone('Discard', 'yes', 'yes')}${zone('Prizes', 'yes', 'no')}${zone('Lost Zone', 'yes', 'yes')}${zone('Stadium', 'yes', 'yes', 'yes')}
  <deckzone><label>Main</label><shuffle>yes</shuffle><gamezonetoloadto>Deck</gamezonetoloadto></deckzone>
  <definition><kind>ISYOURFACEDOWNVISIBLE</kind></definition></plugin>`)

const FIELDS: Record<string, Record<string, string>> = {
  'Charmander (BS)': { Stage: 'Basic', HP: '50', Type: 'Pokemon', Text: 'Scratch 10' },
  'Charmeleon (BS)': { Stage: 'Stage 1 - Charmander', HP: '80', Type: 'Pokemon', Text: 'Flamethrower 30' },
  'Charizard (BS)': { Stage: 'Stage 2 - Charmeleon', HP: '120', Type: 'Pokemon', Text: 'Fire Spin 100' },
  'Squirtle (BS)': { Stage: 'Basic', HP: '40', Type: 'Pokemon', Text: 'Bubble 10' },
  Fire: { Stage: 'Energy - Basic', Type: 'Energy', Text: 'Provides Fire energy' },
  Belt: { Stage: 'Trainer - Pokemon Tool', Type: 'Trainer', Text: 'Tool text' },
  Potion: { Stage: 'Trainer - Item', Type: 'Trainer', Text: 'Heal 30 damage' },
  Pool: { Stage: 'Trainer - Stadium', Type: 'Trainer', Text: 'Stadium one' },
  Lake: { Stage: 'Trainer - Stadium', Type: 'Trainer', Text: 'Stadium two' },
  Fossil: { Stage: 'Trainer - Item', HP: '60', Type: 'Trainer', Text: 'Fossil text' },
}

const DECK = ['4 Charmander (BS)', '4 Squirtle (BS)', '2 Charmeleon (BS)', '8 Fire', '4 Potion', '2 Belt', '2 Pool', '2 Lake', '6 Fossil'].join('\n')
const DECK_COUNT = 34

const SMALL = ['1 Charmander (BS)', '1 Charmeleon (BS)', '1 Fire', '1 Belt', '1 Potion', '1 Squirtle (BS)', '1 Pool', '1 Lake'].join('\n')

function sameSite(req: IncomingMessage) {
  const o = req.headers.origin
  return !!o && URL.canParse(o) && new URL(o).host === req.headers.host
}

async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []
  for await (const c of req) parts.push(c as Buffer)
  try { return JSON.parse(Buffer.concat(parts).toString()) } catch { return null }
}

async function table(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'headless-'))
  const pokemon = readOurs('plugins').get('pokemon') as Ours
  const ours = new Map<string, Ours>([['test', pokemon]])
  const pictures = { state: () => 'here', wantOnly: () => {} }
  const find = (plugin: string, want: { name: string }): Print | undefined => {
    const fields = FIELDS[want.name]
    return fields ? { plugin, name: want.name, set: 'S', faces: [want.name], fields } : undefined
  }
  const front = (p: Print) => ({ url: `/img/${p.name}`, name: p.name, text: p.fields.Text ?? '', ...kindOf(pokemon, p.fields) })
  const services = {
    dir, ours,
    plugins: { installed: new Map([['test', { data: { info: INFO }, pictures, folder: () => dir }]]), folder: () => dir },
    downloads: { keepOnly: () => {}, waiting: 0, running: 0 },
    db: { find, get: () => undefined },
    sounds: { said: () => 'gamechat' },
    mentions: { find: () => [], links: () => [] },
    fronts: { front, back: () => '/img/back', other: () => null, face: () => null, artFile: () => null },
  } as unknown as Services
  const rooms = new Rooms(services)
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const json = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v)) }
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!sameSite(req)) return json({ error: 'Not from another page' }, 403)
      const b = await body(req) as { plugin?: unknown; password?: unknown } | null
      try {
        const room = rooms.create(typeof b?.plugin === 'string' ? b.plugin : 'test', typeof b?.password === 'string' ? b.password : '')
        return json({ id: room.id }, 201)
      } catch (e) { return json({ error: (e as Error).message }, 400) }
    }
    const decks = /^\/api\/rooms\/([\w-]+)\/decks$/.exec(url.pathname)
    if (decks) {
      const room = rooms.get(decks[1])
      return room ? json(room.deckNames()) : json({ error: 'no such table' }, 404)
    }
    return json({ error: 'not found' }, 404)
  })
  connectSockets(server, rooms, sameSite)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const clients: HeadlessClient[] = []
  t.after(async () => {
    for (const c of clients) c.close()
    rooms.close()
    server.closeAllConnections?.()
    await new Promise<void>(resolve => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    url, rooms,
    async connect(room: string, name: string, key?: string | null) {
      const c = new HeadlessClient({ url, room, profile: { name, color: '#336699' }, ...(key ? { key } : {}), quietMs: 5, timeout: 3000 })
      clients.push(c)
      await c.connect()
      return c
    },
    track(c: HeadlessClient) { clients.push(c); return c },
  }
}

test('headless client creates a room, joins, loads a deck and reconnects with its key', async t => {
  const s = await table(t)
  const id = await createRoom(s.url, 'test')
  const a = await s.connect(id, 'Ann')
  assert.equal(a.me, 0)
  assert.equal(a.room.plugin, 'test')
  assert.ok(a.room.ours, 'our Pokémon plugin is loaded')
  assert.ok(a.key)
  assert.deepEqual(await serverDecks(s.url, id), [])
  assert.equal(a.hand().length, 0)

  await a.send({ do: 'deck', name: 'test.dek', text: SMALL })
  assert.equal(a.view.zones['0/Deck'], 8)
  const drawn = await a.run('/draw 2')
  assert.deepEqual(drawn.errors, [])
  assert.equal(a.hand().length, 2)
  assert.equal(a.view.zones['0/Deck'], 6)
  const bad = await a.run('/not-a-real-command')
  assert.equal(bad.errors.length, 1)

  const key = a.key
  a.close()
  await new Promise(r => setTimeout(r, 20))
  const b = await s.connect(id, 'Ann', key)
  assert.equal(b.me, 0)
  assert.equal(b.hand().length, 2)
  assert.equal(b.log.length > 0, true)
})

test('Pokémon controls: play, attach, evolve, damage, conditions, switch, stadium, knockout', async t => {
  const s = await table(t)
  const id = await createRoom(s.url, 'test')
  const c = await s.connect(id, 'Ann')
  const p = new PokemonPlayer(c)
  await c.send({ do: 'deck', name: 'small.dek', text: SMALL })
  await p.draw(8)
  assert.equal(p.board().hand.length, 8)

  await p.playActive('Charmander (BS)')
  await p.playBench('Squirtle (BS)')
  let me = p.board().players[0]
  assert.equal(me.active[0].name, 'Charmander (BS)')
  assert.equal(me.active[0].faceUp, true)
  assert.equal(me.bench[0].name, 'Squirtle (BS)')

  await p.attach('Fire')
  me = p.board().players[0]
  assert.deepEqual(me.active[0].attached?.map(q => q.name), ['Fire'])

  await p.evolve('Charmeleon (BS)')
  me = p.board().players[0]
  assert.equal(me.active[0].name, 'Charmeleon (BS)')
  assert.equal(me.active[0].damage, 0)
  assert.deepEqual(me.active[0].attached?.map(q => q.name).sort(), ['Charmander (BS)', 'Fire'])
  assert.equal(me.active[0].attached?.find(q => q.name === 'Charmander (BS)')?.under, true)

  await p.damage('Charmeleon (BS)', 50)
  await p.condition('Charmeleon (BS)', 'poison')
  await p.condition('Charmeleon (BS)', 'sleep')
  me = p.board().players[0]
  assert.equal(me.active[0].damage, 50)
  assert.equal(me.active[0].hp, 80)
  assert.deepEqual(me.active[0].conditions.sort(), ['asleep', 'poisoned'])
  await p.condition('Charmeleon (BS)', 'poison', false)
  assert.deepEqual(p.board().players[0].active[0].conditions, ['asleep'])

  await p.attach('Belt')
  assert.ok(p.board().players[0].active[0].attached?.some(q => q.name === 'Belt'))

  await p.switchActive('Squirtle (BS)')
  me = p.board().players[0]
  assert.equal(me.active[0].name, 'Squirtle (BS)')
  assert.equal(me.bench[0].name, 'Charmeleon (BS)')
  assert.equal(me.bench[0].damage, 50)
  assert.deepEqual(me.bench[0].conditions, [])
  assert.ok(me.bench[0].attached?.some(q => q.name === 'Belt'))

  await p.play('Pool')
  assert.equal(p.board().stadium.cards[0].name, 'Pool')
  await p.play('Lake')
  assert.equal(p.board().stadium.cards[0].name, 'Lake')
  assert.ok(p.board().players[0].discard.cards.some(q => q.name === 'Pool'))

  await p.play('Potion')
  assert.equal(p.board().players[0].play[0].name, 'Potion')
  await p.discard('Potion')
  assert.ok(p.board().players[0].discard.cards.some(q => q.name === 'Potion'))

  await p.switchActive('Charmeleon (BS)')
  await p.knockout('Charmeleon (BS)')
  me = p.board().players[0]
  assert.equal(me.active.length, 0)
  assert.deepEqual(me.bench.map(q => q.name), ['Squirtle (BS)'])
  for (const name of ['Charmeleon (BS)', 'Charmander (BS)', 'Fire', 'Belt']) {
    assert.ok(me.discard.cards.some(q => q.name === name), `${name} went to the discard pile`)
  }
})

test('buttons of the headless client also keep the kind of hidden cards to themselves', async t => {
  const s = await table(t), c = await s.connect(await createRoom(s.url, 'test'), 'Ann')
  await c.send({ do: 'deck', name: 'small.dek', text: SMALL }); await c.send({ do: 'draw', n: 8 }); await c.send({ do: 'hide' })
  const f = c.field()!; assert.equal(f.hidden, true); await c.pressCard('Potion', 'Play')
  const [v] = c.table(); assert.equal(v.front?.name, 'Potion'); assert.equal(slotOf(f, v), null)
})

test('Pokémon setup lays prizes and plays Basics, and prizes can be taken', async t => {
  const s = await table(t)
  const id = await createRoom(s.url, 'test')
  const c = await s.connect(id, 'Setup')
  const p = new PokemonPlayer(c)
  await c.send({ do: 'deck', name: 'deck.dek', text: DECK })

  const actions = await p.setup()
  assert.ok(actions.length >= 3)
  let me = p.board().players[0]
  assert.equal(me.prizes.count, 6)
  assert.equal(me.active.length, 1)
  assert.equal(me.active[0].faceUp, true)
  assert.equal(me.active[0].kind, 'pokemon')
  assert.ok(me.bench.length >= 0 && me.bench.length <= 5)
  for (const card of [...me.active, ...me.bench]) assert.equal(card.faceUp, true)
  const total = me.hand + me.deck.count + me.prizes.count + me.discard.count + me.lost.count + me.active.length + me.bench.length + me.play.length + me.other.length
  assert.equal(total, DECK_COUNT)

  const before = { hand: me.hand, prizes: me.prizes.count }
  await p.takePrize()
  me = p.board().players[0]
  assert.equal(me.prizes.count, before.prizes - 1)
  assert.equal(me.hand, before.hand + 1)

  const first = me.prizes.cards[0]
  assert.ok(first?.id)
  await p.takePrize(first.id)
  assert.equal(p.board().players[0].prizes.count, before.prizes - 2)

  await p.turnUp()
  assert.ok(p.board().players[0].active[0].faceUp)
})

function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, { cwd: join(import.meta.dirname, '..'), env: { ...process.env, NODE_NO_WARNINGS: '1' } })
    let stdout = '', stderr = ''
    child.stdout.on('data', d => { stdout += String(d) })
    child.stderr.on('data', d => { stderr += String(d) })
    child.on('close', code => resolve({ code, stdout, stderr }))
  })
}

test('command-line tool creates a table, remembers the seat, loads a deck and sets up', async t => {
  const s = await table(t)
  const work = mkdtempSync(join(tmpdir(), 'headless-cli-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const session = join(work, 'session.json'), deckFile = join(work, 'deck.txt')
  writeFileSync(deckFile, DECK)
  const play = join(import.meta.dirname, '..', 'tools', 'play.ts')
  const base = [play, '--url', s.url, '--session', session, '--json']

  const one = await runCli([...base, '--create', '--plugin', 'test', '--name', 'Cli', 'state'])
  assert.equal(one.code, 0, one.stderr)
  const created = JSON.parse(one.stdout.trim()) as { ok: boolean; result: { room: string; me: number; name: string } }
  assert.equal(created.ok, true)
  assert.equal(created.result.me, 0)
  assert.equal(created.result.name, 'Cli')

  const two = await runCli([...base, 'load', deckFile])
  assert.equal(two.code, 0, two.stderr)
  assert.equal((JSON.parse(two.stdout.trim()) as { ok: boolean }).ok, true)

  const three = await runCli([...base, 'setup'])
  assert.equal(three.code, 0, three.stderr)
  assert.equal((JSON.parse(three.stdout.trim()) as { ok: boolean }).ok, true)

  const four = await runCli([...base, 'state'])
  assert.equal(four.code, 0, four.stderr)
  const state = JSON.parse(four.stdout.trim()) as { ok: boolean; result: { players: { seat: number; prizes: { count: number }; active: unknown[] }[] } }
  assert.equal(state.ok, true)
  assert.equal(state.result.players[0].prizes.count, 6)
  assert.equal(state.result.players[0].active.length, 1)
})
