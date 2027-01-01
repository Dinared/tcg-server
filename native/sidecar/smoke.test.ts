import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

const ROOT = join(import.meta.dirname, '..', '..')
const SIDECAR = join(ROOT, 'native', 'target', 'sidecar', process.platform === 'win32' ? 'tabletop-server.exe' : 'tabletop-server')
const CLIENT = join(ROOT, 'native', 'target', 'debug', process.platform === 'win32' ? 'tabletop-client.exe' : 'tabletop-client')

function seedPlugin(dataDir: string) {
  const filesDir = join(dataDir, 'plugins', 'smokegame', 'files')
  mkdirSync(join(filesDir, 'sets'), { recursive: true })
  writeFileSync(
    join(filesDir, 'plugininfo.txt'),
    `<plugin>
      <gamezone><label>Hand</label><visibletoowner>yes</visibletoowner><visibletoothers>no</visibletoothers></gamezone>
      <gamezone><label>Deck</label><visibletoowner>no</visibletoowner><visibletoothers>no</visibletoothers></gamezone>
      <gamezone><label>Discard</label><visibletoowner>yes</visibletoowner><visibletoothers>yes</visibletoothers></gamezone>
      <deckzone><label>Main</label><shuffle>yes</shuffle><gamezonetoloadto>Deck</gamezonetoloadto></deckzone>
      <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat>
      <phase><label>Main</label></phase>
    </plugin>`,
  )
  writeFileSync(
    join(filesDir, 'sets', 'Smoke.txt'),
    `Name\tSet\tImageFile\tType\tText\nSpark Bolt\tSMK\tspark\tInstant\tSpark deals 3 damage\n`,
  )
  writeFileSync(
    join(dataDir, 'plugins', 'smokegame', 'plugin.json'),
    JSON.stringify({
      id: 'smokegame',
      url: 'https://example.invalid/updatelist.txt',
      date: '261201',
      checked: Date.now(),
      stamp: 'smoke-v1',
      want: {},
      sources: { general: [], single: [] },
      warnings: [],
    }),
  )
}

async function runClient(args: string[], ready: RegExp, commands: string[], finishOn: RegExp) {
  const child = spawn(CLIENT, args, { timeout: 10_000, stdio: 'pipe' })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })
  let stdout = '', stderr = '', joined = false, done = false
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data })
  child.stdin.on('error', error => { stderr += String(error) })
  lines.on('line', line => {
    stdout += line + '\n'
    if (ready.test(line) && !joined) {
      joined = true
      child.stdin.write(commands.join('\n') + '\n')
    }
    if (finishOn.test(line) && !done) {
      done = true
      child.stdin.end('quit\n')
    }
  })
  const [code, signal] = await closed
  assert.equal(code, 0, [stdout, stderr, signal].join('\n'))
  assert.ok(joined, `Expected "${ready}" in:\n${stdout}\n${stderr}`)
  assert.ok(done, `Expected "${finishOn}" in:\n${stdout}\n${stderr}`)
  return stdout
}

test('Node SEA sidecar runs without system Node, serves UI/SQLite FTS5/WS/Rapier, and exits on stdin EOF', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'tabletop-sea-smoke-'))
  seedPlugin(dataDir)
  const deckPath = join(dataDir, 'Smoke deck.txt')
  writeFileSync(deckPath, '4 Spark Bolt\n')

  // PATH="" guarantees the SEA binary never shells out to a system Node.js binary.
  const child = spawn(SIDECAR, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      PATH: '',
      DATA_DIR: dataDir,
      HOST: '127.0.0.1',
      PORT: '0',
      PLUGINS: '',
      LACKEY_DIR: '',
      EXIT_ON_STDIN_EOF: '1',
    },
  })
  const closed = once(child, 'close')
  let stdout = '', stderr = ''
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data })
  t.after(async () => {
    if (child.exitCode === null) {
      child.stdin.end()
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
      await closed.catch(() => {})
      clearTimeout(timer)
    }
    rmSync(dataDir, { recursive: true, force: true })
  })

  const origin = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for sidecar:\n${stdout}\n${stderr}`)), 15_000)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      stdout += line + '\n'
      if (line.startsWith('Table ready: ')) {
        clearTimeout(timer)
        resolve(line.slice('Table ready: '.length).trim())
      }
    })
    child.once('exit', code => {
      clearTimeout(timer)
      reject(new Error(`Sidecar exited early (${code}):\n${stdout}\n${stderr}`))
    })
  })

  const htmlRes = await fetch(origin)
  assert.equal(htmlRes.status, 200)
  const html = await htmlRes.text()
  assert.ok(html.includes('<canvas id="table">'), 'expected bundled dist/index.html')

  const gamesRes = await fetch(`${origin}/api/games`)
  assert.equal(gamesRes.status, 200)
  const games = await gamesRes.json() as { id: string; mode: string; cards: number }[]
  assert.deepEqual(games, [{ id: 'smokegame', mode: 'card', cards: 1 }])

  const searchRes = await fetch(`${origin}/api/cards?plugin=smokegame&q=Spark`)
  assert.equal(searchRes.status, 200)
  const search = await searchRes.json() as { total: number; cards: { front: { name: string } }[] }
  assert.equal(search.total, 1)
  assert.equal(search.cards[0].front.name, 'Spark Bolt')

  // Full WebSocket play + deck load + draw + Rapier WASM dice roll via Rust client.
  const output = await runClient(
    [origin, '--name', 'Alice', '--plugin', 'smokegame'],
    /^Joined [\w-]{12} as seat 0$/,
    [`deck ${deckPath}`, '/draw', '/roll d6 2'],
    /"t":"roll"/,
  )
  const rollLine = output.split('\n').find(line => line.includes('"t":"roll"'))
  assert.ok(rollLine, `Expected a roll event from Rapier WASM in:\n${output}`)
  const roll = JSON.parse(rollLine) as { t: string; result: { dice: unknown[]; frames: unknown[] } }
  assert.equal(roll.result.dice.length, 2)
  assert.ok(roll.result.frames.length > 0)

  // Closing stdin must trigger graceful teardown with exit code 0.
  const exitStart = Date.now()
  child.stdin.end()
  const [code, signal] = await Promise.race([
    closed,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Sidecar did not exit on stdin EOF')), 3000)),
  ])
  assert.equal(signal, null)
  assert.equal(code, 0, stderr)
  assert.ok(Date.now() - exitStart < 3000)
})
