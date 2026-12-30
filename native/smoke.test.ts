import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test, type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { connectSockets } from '../server/sockets.ts'
import { setup } from '../test/room.ts'

const executable = join(import.meta.dirname, 'target', 'debug', process.platform === 'win32' ? 'tabletop-client.exe' : 'tabletop-client')
const button = 'Advance Smoke Phase'

async function runClient(args: string[], ready: RegExp, commands: string[], onLine?: (line: string, reply: (text: string) => void) => void) {
  const child = spawn(executable, args, { timeout: 8_000, stdio: 'pipe' })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })
  let stdout = '', stderr = '', joined = false
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data })
  child.stdin.on('error', error => { stderr += String(error) })
  lines.on('line', line => {
    stdout += line + '\n'
    onLine?.(line, text => child.stdin.write(text + '\n'))
    if (ready.test(line) && !joined) {
      joined = true
      child.stdin.end(commands.join('\n') + '\n')
    }
  })
  const [code, signal] = await closed
  assert.equal(code, 0, [stdout, stderr, signal].join('\n'))
  assert.ok(joined, `Expected "${ready}" in:\n${stdout}\n${stderr}`)
  return stdout
}

async function serve(t: TestContext, rooms: ReturnType<typeof setup>['rooms']) {
  const creates: { origin?: string; plugin: string; password?: string }[] = []
  const upgrades: { path?: string; origin?: string }[] = []
  // Mirror the lobby endpoints around the same Rooms instance used by WebSocket.
  const server = createServer(async (req, res) => {
    const json = (status: number, data: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    if (req.method === 'GET' && req.url === '/api/games') return json(200, [{ id: 'test', cards: 1 }])
    if (req.method === 'POST' && req.url === '/api/rooms') {
      if (req.headers.origin !== `http://${req.headers.host}`) return json(403, { error: 'Not from another page' })
      try {
        const parts: Buffer[] = []
        for await (const part of req) parts.push(part)
        const { plugin, password } = JSON.parse(Buffer.concat(parts).toString())
        creates.push({ origin: req.headers.origin, plugin, password })
        return json(201, { id: rooms.create(plugin, password).id })
      } catch (error) { return json(400, { error: (error as Error).message }) }
    }
    return json(404, { error: 'This table does not exist' })
  })
  connectSockets(server, rooms, req => {
    upgrades.push({ path: req.url, origin: req.headers.origin })
    return req.headers.origin === `http://${req.headers.host}`
  })
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
  }))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return { origin: `http://127.0.0.1:${address.port}`, creates, upgrades }
}

test('the native client runs shared commands against a table and can watch its state', async t => {
  const { rooms, ours, dir } = setup(t)
  const deckPath = join(dir, 'Smoke deck.txt')
  writeFileSync(deckPath, '1 Smokecard1end\n')
  ours.set('test', {
    extends: 'test', peek: 0, zones: {}, shared: [], slots: [], counters: {},
    conditions: [], kinds: [], hand: {}, table: {}, attached: [], spread: {}, drop: {},
    bar: [{ label: button, do: { run: '/nextphase' } }],
  })
  const room = rooms.create('test')
  const { origin } = await serve(t, rooms)
  const url = `${origin}/t/${room.id}`

  const player = await runClient([url, '--name', 'Native Smoke'], new RegExp(`^Joined ${room.id} as seat 0$`), ['deck ' + deckPath, '/draw', 'actions', 'action plugin:0', '/ps1 +3', 'quit'])
  assert.ok(player.includes(button), player)
  assert.deepEqual(Object.values(room.saved.players).map(player => player.name), ['Native Smoke'])
  assert.equal(room.saved.players[0].deck, 'Smoke deck')
  assert.equal(room.game.data.turn.phase, 1, 'the plugin button advanced the server phase')
  assert.equal(room.game.data.seats[0].stats[0], 23, 'the slash command updated Life on the server')

  const watcher = await runClient([url], new RegExp(`^Watching ${room.id}$`), ['view', 'quit'])
  const view = watcher.split('\n').find(line => line.startsWith('{') && line.includes('"zones"'))
  assert.ok(view, watcher)
  const snapshot = JSON.parse(view)
  assert.equal(snapshot.info.turn.phase, 1)
  assert.equal(snapshot.zones['0/hand'], 1, 'the watcher sees only the count of cards in hand')
  assert.deepEqual(room.game.seats, [0])
})

test('the native client creates a locked table and reuses its invitation', async t => {
  const { rooms } = setup(t)
  const { origin, creates, upgrades } = await serve(t, rooms)
  const password = 'smoke fixture password'
  const host = await runClient([origin, '--name', 'Host', '--plugin', 'test', '--password', password], /^Joined [\w-]{12} as seat 0$/, ['quit'])
  const [table] = rooms.list()
  assert.ok(table)
  const { id } = table
  const invite = `${origin}/t/${id}`
  assert.ok(host.includes(`Created table: ${invite}`), host)
  assert.ok(host.includes(`Joined ${id} as seat 0`), host)
  assert.equal(table.plugin, 'test')
  assert.equal(table.locked, true)
  assert.deepEqual(creates, [{ origin, plugin: 'test', password }])

  const guest = await runClient([invite, '--name', 'Guest', '--plugin', 'test'], new RegExp(`^Joined ${id} as seat 1$`), ['quit'], (line, reply) => {
    if (line.includes('This table has a password')) reply(`password ${password}`)
  })
  assert.ok(guest.includes('This table has a password'), guest)
  assert.deepEqual(rooms.list().map(table => [table.id, table.players]), [[id, ['Host', 'Guest']]])
  assert.equal(creates.length, 1, 'an existing invite never creates another table')
  assert.deepEqual(upgrades, [{ path: `/ws/${id}`, origin }, { path: `/ws/${id}`, origin }])
})

test('the native client replaces a missing invitation when a plugin is supplied', async t => {
  const { rooms } = setup(t)
  const { origin, creates, upgrades } = await serve(t, rooms)
  const missing = 'missingtable'
  await assert.rejects(
    promisify(execFile)(executable, [`${origin}/t/${missing}`, '--name', 'Host'], { timeout: 8_000 }),
    /does not exist.*--plugin/,
  )
  assert.equal(creates.length, 0, 'a missing invite alone never creates a table')
  assert.deepEqual(upgrades.splice(0), [{ path: `/ws/${missing}`, origin }])

  const player = await runClient([`${origin}/t/${missing}`, '--name', 'Host', '--plugin', 'test'], /^Joined [\w-]{12} as seat 0$/, ['quit'])
  const [table] = rooms.list()
  assert.ok(table)
  const { id } = table
  assert.notEqual(id, missing)
  assert.ok(player.includes(`Created table: ${origin}/t/${id}`), player)
  assert.deepEqual(rooms.list().map(table => [table.id, table.plugin, table.players]), [[id, 'test', ['Host']]])
  assert.equal(creates.length, 1)
  assert.equal(creates[0].origin, origin)
  assert.equal(creates[0].plugin, 'test')
  assert.deepEqual(upgrades, [{ path: `/ws/${missing}`, origin }, { path: `/ws/${id}`, origin }])
})
