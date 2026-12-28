import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Raycaster, Scene, Vector2, Vector3 } from 'three'
import { HOME, seats, toTable } from '../shared/layout.ts'
import { models } from './models.ts'

// The client paints a few pictures as it loads; here nobody looks at them.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { Room } = await import('../client/src/room.ts'), { Figures } = await import('../client/src/figures.ts')
await models()

test('of a player only what the table does not hide can be clicked', () => {
  const [mine, other] = seats(2), room = new Room([]), figures = new Figures(new Scene(), seats(2)), ray = new Raycaster()
  figures.seat([{ seat: 1, label: 'Bob', color: '#112233', look: '', pic: null }]); figures.update(1, () => 0, new Vector3())
  for (const r of figures.roots) r.updateMatrixWorld(true)
  const cam = new PerspectiveCamera(56, 1, 0.3, 90), home = toTable(mine, 0, HOME.back), seat = new Vector3(home.x, HOME.y, home.z)
  /** Whether a click on this place of the other player finds them, seen from here. */
  const seen = ([x, y, z]: readonly [number, number, number], eye = seat) => {
    const p = toTable(other, x, z); cam.position.copy(eye); cam.lookAt(p.x, y, p.z); cam.updateMatrixWorld()
    ray.setFromCamera(new Vector2(), cam); ray.far = room.reach(ray.ray); return ray.intersectObjects(figures.roots, true).length > 0
  }
  const foot = [0.3, -2.3, 2.6] as const, stool = [0, -1.04, 3.3] as const
  assert.ok(seen(foot), 'there is a foot, as long as there is no table'); assert.ok(seen(stool))
  room.lay(seats(2), [null, null])
  assert.ok(!seen(foot)); assert.ok(!seen(stool))
  assert.ok(seen([0, 1.62, 3]), 'the head'); assert.ok(seen([0.42, 0.115, 2.25]), 'a hand on the table')
  const back = toTable(other, 0, 8); assert.ok(seen(foot, new Vector3(back.x, 3, back.z)), 'the foot from behind them, past the edge of the table')
})

test('you see your own body, but not from inside it, and it is never in the way of a click', () => {
  const scene = new Scene(), figures = new Figures(scene, seats(2), 0), body = scene.children[0], look = (eye: number[], yaw = 0) => figures.update(1, () => 0, new Vector3(), { eye, yaw, pitch: -0.4 })
  look([0, HOME.y, HOME.back]); assert.equal(body.visible, true)
  look([0, 1.5, -1], Math.PI); assert.equal(body.visible, true); assert.equal(figures.roots.length, 0); assert.equal(figures.heads.length, 0)
  look([0, 0.9, HOME.back]); assert.equal(body.visible, false)
  const watching = new Scene(); new Figures(watching, seats(2), -1); assert.equal(watching.children.length, 0)
})
