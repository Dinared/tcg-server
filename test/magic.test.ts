import assert from 'node:assert/strict'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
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
import { kindOf, type Ours } from '../shared/ours.ts'
import { HeadlessClient, createRoom } from '../tools/headless.ts'
import { MagicPlayer } from '../tools/magic.ts'

const zone = (label: string, owner: string, others: string, shared = 'no') =>
  `<gamezone><label>${label}</label><isshared>${shared}</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`

const INFO = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Library', 'no', 'no')}${zone('Graveyard', 'yes', 'yes')}${zone('Exiled', 'yes', 'yes')}${zone('Command', 'yes', 'yes')}${zone('Sideboard', 'yes', 'no')}
  <deckzone><label>Main</label><shuffle>yes</shuffle><gamezonetoloadto>Library</gamezonetoloadto></deckzone>
  <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat>
  <definition><kind>ISYOURFACEDOWNVISIBLE</kind></definition></plugin>`)

const FIELDS: Record<string, Record<string, string>> = {
  Mountain: { Type: 'Basic Land - Mountain', Text: '({T}: Add {R}.)' },
  'Lightning Bolt': { Type: 'Instant', Text: 'Lightning Bolt deals 3 damage to any target.' },
  'Grizzly Bears': { Type: 'Creature - Bear', Text: '2/2' },
  'Sol Ring': { Type: 'Artifact', Text: '({T}: Add {C}{C}.)' },
  Rancor: { Type: 'Enchantment - Aura', Text: 'Enchanted creature gets +2/+0 and has trample.' },
  'Sword of Fire and Ice': { Type: 'Artifact - Equipment', Text: 'Equipped creature gets +2/+2.' },
  'Jace, the Mind Sculptor': { Type: 'Legendary Planeswalker - Jace', Text: 'Loyalty 3' },
  Divination: { Type: 'Sorcery', Text: 'Draw two cards.' },
  Counterspell: { Type: 'Instant', Text: 'Counter target spell.' },
}

const DECK = ['4 Mountain', '1 Lightning Bolt', '1 Grizzly Bears', '1 Sol Ring', '1 Rancor', '1 Sword of Fire and Ice', '1 Jace, the Mind Sculptor', '1 Divination', '1 Counterspell'].join('\n')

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
  const dir = mkdtempSync(join(tmpdir(), 'magic-'))
  const magic = readOurs('plugins').get('magic') as Ours
  const ours = new Map<string, Ours>([['magic', magic]])
  const pictures = { state: () => 'here', wantOnly: () => {} }
  const find = (plugin: string, want: { name: string }): Print | undefined => {
    const fields = FIELDS[want.name]
    return fields ? { plugin, name: want.name, set: 'S', faces: [want.name], fields } : undefined
  }
  const front = (p: Print) => ({ url: `/img/${p.name}`, name: p.name, text: p.fields.Text ?? '', ...kindOf(magic, p.fields) })
  const services = {
    dir, ours,
    plugins: { installed: new Map([['magic', { data: { info: INFO }, pictures, folder: () => dir }]]), folder: () => dir },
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
        const room = rooms.create(typeof b?.plugin === 'string' ? b.plugin : 'magic', typeof b?.password === 'string' ? b.password : '')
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

function waitFor(check: () => boolean, timeout = 4000) {
  return new Promise<void>((resolve, reject) => {
    const end = Date.now() + timeout
    const tick = () => {
      if (check()) return resolve()
      if (Date.now() > end) return reject(new Error('timed out waiting'))
      setTimeout(tick, 10)
    }
    tick()
  })
}

function startWatcher(url: string, session: string) {
  const child = spawn(process.execPath, [join(import.meta.dirname, '..', 'tools', 'wait.ts'), '--url', url, '--session', session, '--ok-min', '20', '--ok-max', '30', '--timeout', '5000'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, NODE_NO_WARNINGS: '1' } })
  let stdout = '', stderr = '', exited = false, code: number | null = null
  child.stdout.on('data', d => { stdout += String(d) })
  child.stderr.on('data', d => { stderr += String(d) })
  child.on('close', c => { exited = true; code = c })
  return { child: child as ChildProcessWithoutNullStreams, get stdout() { return stdout }, get stderr() { return stderr }, get exited() { return exited }, get code() { return code } }
}

test('Magic controls: lands, casting, stack, auras, equipment, counters, tapping, life and commander damage', async t => {
  const s = await table(t)
  const id = await createRoom(s.url, 'magic')
  const c = await s.connect(id, 'Planeswalker'), p = new MagicPlayer(c)
  const opp = await s.connect(id, 'Opponent')
  await c.send({ do: 'deck', name: 'deck.dek', text: DECK })
  await p.draw(12)
  assert.equal(p.board().hand.length, 12)

  await p.playLand('Mountain')
  await p.playLand('Mountain', true)
  let me = p.board().players[0]
  assert.equal(me.lands.length, 2)
  assert.ok(me.lands.some(l => !l.tapped) && me.lands.some(l => l.tapped))

  await p.cast('Grizzly Bears')
  await p.cast('Lightning Bolt')
  assert.equal(p.board().players[0].creatures[0].name, 'Grizzly Bears')
  assert.equal(p.board().stack[0].name, 'Lightning Bolt')
  await p.toGraveyard('Lightning Bolt')
  assert.equal(p.board().stack.length, 0)
  assert.ok(p.board().players[0].graveyard.cards.some(x => x.name === 'Lightning Bolt'))

  await p.cast('Rancor', 'Grizzly Bears')
  await p.cast('Sol Ring')
  await p.cast('Sword of Fire and Ice')
  await p.attach('Sword of Fire and Ice', 'Grizzly Bears')
  me = p.board().players[0]
  assert.deepEqual(me.creatures[0].attached?.map(a => a.name).sort(), ['Rancor', 'Sword of Fire and Ice'])
  assert.ok(me.others.some(x => x.name === 'Sol Ring'))

  await p.cast('Jace, the Mind Sculptor')
  await p.plusOneCounter('Grizzly Bears')
  await p.loyalty('Jace, the Mind Sculptor', 2)
  me = p.board().players[0]
  assert.equal(me.creatures[0].counters.green, 1)
  assert.equal(me.others.find(x => x.name === 'Jace, the Mind Sculptor')?.counters.blue, 2)

  await p.tap('Grizzly Bears')
  assert.equal(p.board().players[0].creatures[0].tapped, true)
  await p.untapAll()
  assert.ok(p.board().players[0].creatures.every(x => !x.tapped))
  assert.ok(p.board().players[0].lands.every(x => !x.tapped))

  await p.setLife(40)
  await p.addLife(-3)
  assert.equal(p.board().players[0].life, 37)
  await p.setStat('Poison', '+', 2)
  assert.equal(p.board().players[0].stats.find(x => x.label === 'Poison')?.value, 2)
  await p.addCommanderDamage(opp.me, 5)
  assert.equal(p.board().players[0].life, 32)
  assert.equal(p.board().players[0].damage[opp.me], 5)

  // Casting the commander raises its tax, coming back does not, and `free` leaves it alone.
  await p.commandZone('Jace, the Mind Sculptor')
  const command = () => p.board().players[0].command.cards.map(x => x.tax)
  assert.deepEqual(command(), [undefined])
  await p.cast('Jace, the Mind Sculptor')
  await p.commandZone('Jace, the Mind Sculptor')
  assert.deepEqual(command(), [2])
  await p.castCommander('Jace, the Mind Sculptor', true)
  assert.equal(p.board().players[0].others.find(x => x.name === 'Jace, the Mind Sculptor')?.tax, 2)

  await p.discard('Mountain')
  assert.ok(p.board().players[0].graveyard.cards.some(x => x.name === 'Mountain'))
})

test('Magic watcher auto-oks when no interrupt is available and wakes on an interrupt when it is', async t => {
  const s = await table(t)
  const id = await createRoom(s.url, 'magic')
  const a = await s.connect(id, 'Watcher')
  const key = a.key!
  a.close()
  const work = mkdtempSync(join(tmpdir(), 'magic-watch-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const session = join(work, 'session.json')
  const sessionData = { url: s.url, room: id, key, profile: { name: 'Watcher', color: '#336699' }, interrupt: false }
  writeFileSync(session, JSON.stringify(sessionData), { mode: 0o600 })

  const opp = await s.connect(id, 'Red')
  const p = new MagicPlayer(opp)
  await opp.send({ do: 'deck', name: 'deck.dek', text: DECK })
  await p.draw(12)

  const watcher = startWatcher(s.url, session)
  await waitFor(() => (s.rooms.get(id)?.here ?? 0) >= 2)

  await p.playLand('Mountain')
  await waitFor(() => opp.log.some(l => l.chat && l.seat === 0 && l.text === 'ok'))
  assert.equal(watcher.exited, false, 'watcher keeps watching after auto-ok')

  writeFileSync(session, JSON.stringify({ ...sessionData, interrupt: true }), { mode: 0o600 })
  await p.cast('Grizzly Bears')
  await waitFor(() => watcher.exited)
  assert.equal(watcher.code, 0, watcher.stderr)
  const event = JSON.parse(watcher.stdout.trim().split('\n').at(-1)!) as { ok: boolean; event: string; events: string[] }
  assert.equal(event.ok, true)
  assert.equal(event.event, 'interrupt')
  assert.ok(event.events.length >= 1)
  assert.equal(opp.log.filter(l => l.chat && l.seat === 0 && l.text === 'ok').length, 1, 'no second auto-ok when waking')

  const watcher2 = startWatcher(s.url, session)
  await waitFor(() => (s.rooms.get(id)?.here ?? 0) >= 2)
  await opp.send({ do: 'say', text: 'any responses?' })
  await waitFor(() => watcher2.exited)
  assert.equal(watcher2.code, 0, watcher2.stderr)
  const chatEvent = JSON.parse(watcher2.stdout.trim().split('\n').at(-1)!) as { event: string; chat: { text: string }[] }
  assert.equal(chatEvent.event, 'chat')
  assert.equal(chatEvent.chat[0].text, 'any responses?')
})
