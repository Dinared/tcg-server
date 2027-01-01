import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { aroundBoardLayout, toTable } from '../shared/layout.ts'
import type { RoomBaseInfo } from '../shared/platformMessages.ts'
import { type AsideSave, type ModeClient, type ModeContext, type ModeFactory, Refused, type SavedRoom, type TableMode } from '../server/mode.ts'
import { draw, roll } from '../server/roll.ts'
import { MOST_SEATS, Rooms } from '../server/rooms.ts'
import { deck, setup, Viewer } from './room.ts'

// ---- Phase 6 smoke mode: minimal non-card tabletop (TTRPG readiness gate) ----

interface SandboxToken { id: string; name: string; x: number; z: number; hidden: boolean }
interface SandboxState { scene: string; tokens: SandboxToken[] }
interface SandboxSaved extends SavedRoom { state: SandboxState }

const SANDBOX_LAYOUT = aroundBoardLayout(10, 6)
const SANDBOX_PROPOSALS = { load: 'go back to a saved scene', reset: 'clear all tokens' } as const

class SandboxMode implements TableMode {
  readonly kind = 'sandbox'
  readonly layout = SANDBOX_LAYOUT
  readonly proposals = SANDBOX_PROPOSALS
  private state: SandboxState
  private seated = new Set<number>()

  constructor(saved: SandboxSaved) {
    this.state = saved.state
    for (const s of Object.keys(saved.players)) this.seated.add(Number(s))
  }

  roomInfo(id: string, address: string | null): RoomBaseInfo & { scene: string } {
    return { id, mode: 'sandbox', scene: this.state.scene, address }
  }
  playerExtras() { return {} }
  seats() { return [...this.seated].sort((a, b) => a - b) }
  reachAllowed(seat: number, x: number, z: number) {
    const p = toTable(this.layout.seats(MOST_SEATS)[seat], x, z), b = this.layout.bounds(this.seats())
    return p.x >= b.left && p.x <= b.right && Math.abs(p.z) <= b.depth / 2
  }
  rollSurface() {
    // Throw dice onto the shared central board, bouncing off a central prop obstacle.
    return { area: { x: 0, z: 0, width: 6, depth: 4, yaw: 0 }, obstacles: [{ x: 0, z: 0, width: 0.6, depth: 0.6, height: 0.4 }] }
  }
  onSeatJoin(seat: number) { this.seated.add(seat) }
  onSeatLeave(seat: number) { this.seated.delete(seat) }
  onClientJoin(client: ModeClient, ctx: ModeContext) { this.sendState(client, ctx) }
  onClientLeave() {}

  private viewFor(client: ModeClient) {
    const isGm = client.viewer.role === 'gm'
    return { scene: this.state.scene, tokens: this.state.tokens.filter(t => isGm || !t.hidden) }
  }
  private sendState(client: ModeClient, ctx: ModeContext) { ctx.send(client, { t: 'sandbox-state', ...this.viewFor(client) }) }
  private broadcastState(ctx: ModeContext) { for (const c of ctx.clients()) this.sendState(c, ctx) }

  receive(client: ModeClient, m: Record<string, unknown>, ctx: ModeContext): boolean {
    if (m.do === 'token') {
      const hidden = m.hidden === true
      if (hidden && client.viewer.role !== 'gm') throw new Refused('Only the GM can place hidden tokens')
      const token: SandboxToken = { id: String(m.id), name: String(m.name), x: Number(m.x), z: Number(m.z), hidden }
      this.state.tokens = [...this.state.tokens.filter(t => t.id !== token.id), token]
      this.broadcastState(ctx); ctx.changed()
      return true
    }
    if (m.do === 'secretRoll') {
      if (client.viewer.role !== 'gm') throw new Refused('Only the GM can roll behind the screen')
      const { values, dice } = draw(20, 1)
      const result = roll({ dice, ...this.rollSurface() })
      ctx.send(client, { t: 'secret-roll', values, result })
      return true
    }
    return false
  }
  onProposal(what: string, aside: AsideSave | null, ctx: ModeContext) {
    if (what === 'load' && aside?.state) this.state = JSON.parse(JSON.stringify(aside.state)) as SandboxState
    if (what === 'reset') this.state.tokens = []
    this.broadcastState(ctx); ctx.changed()
  }
  snapshot(): Pick<AsideSave, 'state'> { return { state: JSON.parse(JSON.stringify(this.state)) } }
  persist(saved: SavedRoom) { saved.state = this.state }
  close() {}
}

function sandboxFactory(): ModeFactory<SandboxMode, SandboxSaved> {
  return {
    kind: 'sandbox',
    games: () => [{ id: 'ttrpg-sandbox', mode: 'sandbox', title: 'TTRPG Sandbox' }],
    handles: id => id === 'ttrpg-sandbox',
    create(id, plugin) {
      const saved: SandboxSaved = { id, mode: 'sandbox', plugin, players: {}, host: null, log: [], state: { scene: 'tavern', tokens: [] } }
      return { saved, createMode: () => new SandboxMode(saved) }
    },
    open(raw) {
      const saved = raw as SandboxSaved
      return { saved, createMode: () => new SandboxMode(saved) }
    },
  }
}

test('non-card SandboxMode runs end-to-end on Room with GM visibility, physics dice, saves and reload', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sandbox-mode-'))
  const opened: Rooms<SandboxMode, SandboxSaved>[] = []
  const openRooms = () => { const r = new Rooms<SandboxMode, SandboxSaved>({ dir, modes: [sandboxFactory()] }); opened.push(r); return r }
  t.after(() => { for (const r of opened) r.close(); rmSync(dir, { recursive: true, force: true }) })
  const rooms = openRooms()

  assert.deepEqual(rooms.games(), [{ id: 'ttrpg-sandbox', mode: 'sandbox', title: 'TTRPG Sandbox' }])
  const room = rooms.create('ttrpg-sandbox')
  const inbox = () => {
    const got: Record<string, unknown>[] = []
    return { got, link: { send: <M extends { t: string }>(m: M) => { got.push(JSON.parse(JSON.stringify(m))) }, close: () => {} } }
  }

  const gmBox = inbox(), p1Box = inbox(), p2Box = inbox()
  const gm = room.join(gmBox.link, null, { name: 'GM', color: '#aa2222' }, false, 'gm')!
  const p1 = room.join(p1Box.link, null, { name: 'Aria', color: '#2266aa' })!
  const p2 = room.join(p2Box.link, null, { name: 'Bram', color: '#22aa44' })!
  const gmKey = (gmBox.got.find(m => m.t === 'welcome') as { key: string }).key
  const p1Key = (p1Box.got.find(m => m.t === 'welcome') as { key: string }).key
  assert.equal((gmBox.got.find(m => m.t === 'welcome') as { room: RoomBaseInfo }).room.mode, 'sandbox')

  // Public token is visible to all; hidden token is visible only to the GM.
  room.receive(gm, { do: 'token', id: 'hero', name: 'Aria', x: 1, z: 0.5, hidden: false })
  room.receive(gm, { do: 'token', id: 'trap', name: 'Mimic', x: -1, z: -0.5, hidden: true })
  const lastTokens = (got: Record<string, unknown>[]) => (got.findLast(m => m.t === 'sandbox-state') as { tokens: SandboxToken[] }).tokens
  assert.deepEqual(lastTokens(gmBox.got).map(tok => tok.id).sort(), ['hero', 'trap'])
  assert.deepEqual(lastTokens(p1Box.got).map(tok => tok.id), ['hero'])
  assert.deepEqual(lastTokens(p2Box.got).map(tok => tok.id), ['hero'])

  // Players cannot place hidden tokens or roll behind the GM screen.
  room.receive(p1, { do: 'token', id: 'cheat', name: 'Cheat', x: 0, z: 0, hidden: true })
  assert.match(String((p1Box.got.at(-1) as { text?: string }).text), /Only the GM/)
  room.receive(p1, { do: 'secretRoll' })
  assert.match(String((p1Box.got.at(-1) as { text?: string }).text), /Only the GM/)

  // Secret GM roll reaches only the GM; standard platform /roll reaches everyone with Rapier physics.
  room.receive(gm, { do: 'secretRoll' })
  assert.equal(gmBox.got.some(m => m.t === 'secret-roll'), true)
  assert.equal(p1Box.got.some(m => m.t === 'secret-roll'), false)
  room.receive(p1, { do: 'roll', sides: 20, n: 1 })
  assert.equal(gmBox.got.some(m => m.t === 'roll'), true)
  assert.equal(p2Box.got.some(m => m.t === 'roll'), true)

  // Platform save, proposal load, close and reopen from disk preserve hidden GM state and seat roles.
  room.receive(gm, { do: 'save', name: 'ambush' })
  room.receive(gm, { do: 'propose', what: 'reset' })
  room.receive(p1, { do: 'agree', yes: true })
  room.receive(p2, { do: 'agree', yes: true })
  assert.equal(lastTokens(gmBox.got).length, 0)
  room.receive(gm, { do: 'propose', what: 'load', name: 'ambush' })
  room.receive(p1, { do: 'agree', yes: true })
  room.receive(p2, { do: 'agree', yes: true })
  assert.deepEqual(lastTokens(gmBox.got).map(tok => tok.id).sort(), ['hero', 'trap'])

  rooms.close()
  const reopenedRooms = openRooms()
  const reopened = reopenedRooms.get(room.id)!
  assert.ok(reopened)
  const gmBack = inbox(), p1Back = inbox()
  reopened.join(gmBack.link, gmKey, null)
  reopened.join(p1Back.link, p1Key, null)
  assert.deepEqual(lastTokens(gmBack.got).map(tok => tok.id).sort(), ['hero', 'trap'])
  assert.deepEqual(lastTokens(p1Back.got).map(tok => tok.id), ['hero'])
})

test('legacy saved card room without a mode field reloads cleanly and remains playable', t => {
  const { rooms, again, dir } = setup(t)
  const room = rooms.create('test')
  const a = new Viewer(room, 'Ann')
  a.do({ do: 'deck', name: 'Starter', text: deck('A') })
  a.do({ do: 'draw', n: 3 })
  const handBefore = a.hand().map(c => c.front.name)
  rooms.close()

  // Simulate a pre-decoupling saved table JSON file (no `mode` field).
  const file = join(dir, `${room.id}.json`)
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  delete raw.mode
  writeFileSync(file, JSON.stringify(raw))

  const reopened = again().get(room.id)!
  assert.ok(reopened)
  const back = new Viewer(reopened, null, a.key)
  assert.deepEqual(back.hand().map(c => c.front.name), handBefore)
  back.do({ do: 'draw', n: 1 })
  assert.equal(back.hand().length, 4)
  reopened.save()
  const resaved = JSON.parse(readFileSync(file, 'utf8')) as { mode?: string; game?: unknown; rules?: unknown }
  assert.equal(resaved.mode, 'card')
  assert.ok(resaved.game && resaved.rules)
})

const importsOf = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(m => m[1])

test('platform modules stay decoupled from card-game and plugin internals', () => {
  const serverPlatform = ['server/rooms.ts', 'server/mode.ts', 'server/music.ts', 'server/recorder.ts', 'server/sockets.ts']
  const forbiddenServer = /(?:^|\/)(?:game|cardDb|fronts|mentions|plugins|downloads|ours|decks|editor|cardMessages|cardMusic|battle|zones)\.ts$|lackey\/|plugins\//
  for (const f of serverPlatform) {
    const bad = importsOf(f).filter(spec => forbiddenServer.test(spec))
    assert.deepEqual(bad, [], `${f} must not import card-mode modules`)
  }

  const forbiddenShared = /(?:^|\/)(?:cardMessages|ours|zones|battle)\.ts$|lackey\//
  assert.deepEqual(importsOf('shared/platformMessages.ts').filter(spec => forbiddenShared.test(spec)), [], 'shared/platformMessages.ts must stay genre-agnostic')

  const clientShell = ['client/src/surface.ts', 'client/src/modes/sandbox/surface.ts', ...readdirSync('client/src/shell').filter(f => f.endsWith('.ts')).map(f => `client/src/shell/${f}`)]
  const forbiddenClient = /(?:^|\/)(?:cards|holograms|cardSprites|effects|actionCam|actionPanel|radialMenu|background|mat|cardMessages|ours|zones|battle)\.ts$|battle\/|plugins\//
  for (const f of clientShell) {
    const bad = importsOf(f).filter(spec => forbiddenClient.test(spec))
    assert.deepEqual(bad, [], `${f} must not import card-surface modules`)
  }
})
