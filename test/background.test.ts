import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { InstancedMesh, Mesh, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three'
import { HOME, seats } from '../shared/layout.ts'
import { GATHER, LOOK, lengthOf, type Match, type Showing } from '../shared/replay.ts'
import { models } from './models.ts'

// The client paints a few pictures as it loads; here nobody looks at them.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { Background, Player, REACH, SITES } = await import('../client/src/background.ts'), { options } = await import('../client/src/options.ts')
await models()
const DIR = new URL('../shared/matches/', import.meta.url), list = readdirSync(DIR).sort().slice(0, 3).map(f => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as Match), m = list[0], play = (t: number): Showing => ({ match: 0, phase: 'play', t })

test('those who join late see the same as those who watched all the time', () => {
  const early = new Player(m); for (let t = 0; t < 400; t += 0.4) early.at(play(t))
  for (const t of [400, 400.3, 100, 731.7]) assert.deepEqual(early.at(play(t)), new Player(m).at(play(t)), `at ${t}`)
})
test('a card moves from where it was to where it goes, and only then the table counts as busy', () => {
  const draw = m.moves.find(v => v.action === 'draw')!, p = new Player(m), at = (t: number) => p.at(play(t)).cards.get(draw.card!)!.p.clone(), from = at(draw.at - 0.01), to = at(draw.at + 0.5)
  assert.ok(from.distanceTo(to) > 1); const half = at(draw.at + 0.25); assert.ok(half.distanceTo(from) > 0.3 && half.distanceTo(to) > 0.3)
  assert.ok(p.at(play(draw.at + 0.01), true).cards.get(draw.card!)!.p.equals(to), 'with less movement it is there at once')
  assert.ok(Player.busy(m, play(draw.at + 0.2))); const i = m.moves.findIndex((v, i) => i > 0 && v.at - m.moves[i - 1].at > 6); assert.ok(!Player.busy(m, play(m.moves[i].at - 1)), 'not while somebody thinks')
})
test('after a match all cards end up on the two decks', () => {
  const p = new Player(m), end = p.at({ match: 0, phase: 'gather', t: GATHER }).cards; assert.equal(end.size, 120)
  for (const [c, { p: at }] of end) assert.ok(Math.abs(Math.abs(at.x) - 2) < 1e-6 && Math.sign(at.z) === (c < 60 ? 1 : -1))
  assert.ok(lengthOf(m) >= m.moves.at(-1)!.at + LOOK)
})

test('the tables are far from everybody at ours, from each other, and inside the walls', () => {
  for (const [i, s] of SITES.entries()) {
    for (const q of seats(10)) assert.ok(Math.hypot(s.x - q.x, s.z - q.z - Math.sign(q.z) * HOME.back) - REACH > 10, `table ${i} and seat ${q.index}`)
    assert.ok(Math.abs(s.x) + REACH < 27 && Math.abs(s.z) + REACH < 33, `table ${i} is inside`)
    for (const o of SITES.slice(i + 1)) assert.ok(Math.hypot(s.x - o.x, s.z - o.z) > 2 * REACH, `table ${i} has room`)
  }
})

const NOW = 1_800_000_000_000
async function hall() {
  let asked = 0; const scene = new Scene(), b = new Background(scene, async () => { asked++; return list }), cam = new PerspectiveCamera(56, 1.8, 0.3, 90); cam.position.set(0, 2, 5.2); cam.updateMatrixWorld()
  b.update(NOW, cam); await new Promise(r => setImmediate(r))
  return { b, cam, scene, asked: () => asked }
}
test('nothing there can be hit by the mouse, it stands in the same light as our table, and it takes few draw calls', async () => {
  const { b, cam, scene } = await hall(); assert.ok(b.update(NOW, cam)); scene.updateMatrixWorld(true)
  assert.ok(b.root.children.length <= 9); for (const o of b.root.children) assert.ok(o instanceof Mesh && o.receiveShadow); assert.ok(b.root.children.some(o => o.castShadow))
  for (const s of SITES) { const from = new Vector3(0, 2, 5.2); assert.equal(new Raycaster(from, new Vector3(s.x, 0, s.z).sub(from).normalize()).intersectObjects(scene.children, true).length, 0) }
})
test('it asks for a new picture only a few times a second, and only for tables in view', async t => {
  const { b, cam } = await hall(), frames = (from: number) => { let n = 0; for (let i = 0; i < 600; i++) if (b.update(from + i * 1000 / 60, cam)) n++; return n }
  t.after(() => Object.assign(options, { quality: 'high', calm: false, others: true }))
  const high = frames(NOW); assert.ok(high > 5 && high <= 102, `${high} in ten seconds`)
  options.quality = 'veryhigh'; const all = frames(NOW); assert.ok(all > high * 3, `${all} in ten seconds with very high quality, ${high} with high`)
  options.quality = 'medium'; const medium = frames(NOW + 10_000); assert.ok(medium <= 82, `${medium} in ten seconds`)
  const cards = b.root.children.find(o => o instanceof InstancedMesh)!; assert.equal(cards.count / (cards.instanceMatrix.count / SITES.length), 6, 'fewer tables')
  options.quality = 'high'; options.calm = true; const calm = frames(NOW + 20_000); assert.ok(calm < high / 2, `${calm} with less movement`)
  options.calm = false; cam.lookAt(0, -50, 5.2); cam.updateMatrixWorld(); b.update(NOW + 30_000, cam); assert.equal(frames(NOW + 30_100), 0, 'nobody looks there')
})
test('it can be switched off, and is not even loaded then', async t => {
  t.after(() => { options.others = true }); options.others = false
  const { b, cam, asked } = await hall(); assert.equal(asked(), 0); assert.ok(!b.update(NOW, cam)); assert.ok(!b.root.visible)
  options.others = true; b.update(NOW, cam); await new Promise(r => setImmediate(r)); assert.equal(asked(), 1); assert.ok(!b.update(null, cam), 'nor before the server told the time'); assert.ok(b.update(NOW, cam)); assert.ok(b.root.visible)
  options.others = false; assert.ok(b.update(NOW + 1, cam), 'one more picture, without them'); assert.ok(!b.root.visible); assert.ok(!b.update(NOW + 2, cam))
})
test('in low quality there are no other tables, and they are not loaded', async t => {
  t.after(() => { options.quality = 'high' }); options.quality = 'low'
  const { b, cam, asked } = await hall(); assert.equal(asked(), 0); assert.ok(!b.update(NOW, cam)); assert.ok(!b.root.visible)
  options.quality = 'high'; b.update(NOW, cam); await new Promise(r => setImmediate(r)); assert.ok(b.update(NOW, cam)); assert.ok(b.root.visible)
  options.quality = 'low'; assert.ok(b.update(NOW + 1, cam), 'one more picture, without them'); assert.ok(!b.root.visible); assert.ok(!b.update(NOW + 2, cam))
})
