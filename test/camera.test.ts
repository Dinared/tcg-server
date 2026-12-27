import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { SeatCamera } from '../client/src/camera.ts'
import { seats } from '../shared/layout.ts'

const settle = (c: SeatCamera) => { for (let i = 0; i < 400; i++) c.update(1 / 60) }
for (const mine of seats(6)) test(`seat ${mine.index}: rolling back always returns to the seat`, () => {
  const c = new SeatCamera(mine), start = c.cam.position.clone()
  c.zoom(500); settle(c)
  assert.deepEqual(c.cam.position, start, 'zooming out at the start does nothing')
  for (let i = 0; i < 60; i++) {
    c.zoom(-100)
    if (i % 4 === 0) { const at = c.cam.position.clone(); c.look(90 - i * 5, 20 - i); assert.deepEqual(c.cam.position, at, 'turning does not move you') }
    if (i % 5 === 0) c.zoom(100)
    settle(c); assert.ok(c.cam.position.y > 0.69)
  }
  c.visit(seats(6)[(mine.index + 1) % 6]); settle(c); assert.ok(c.cam.position.distanceTo(start) > 1)
  for (let i = 0; i < 40; i++) c.zoom(100)
  settle(c); assert.ok(c.cam.position.distanceTo(start) < 1e-9)
})

test('zooming in goes straight ahead at every angle, without sliding sideways', () => {
  for (const mine of seats(6)) for (let turn = -700; turn <= 700; turn += 70) for (const tip of [-150, 0, 200]) {
    const c = new SeatCamera(mine); c.look(turn, tip)
    let at = c.cam.position.clone()
    const ahead = c.cam.getWorldDirection(new Vector3()), right = new Vector3(1, 0, 0).applyQuaternion(c.cam.quaternion)
    for (let i = 0; i < 40; i++) {
      c.zoom(-100)
      for (let f = 0; f < 6; f++) c.update(1 / 60)
      const moved = c.cam.position.clone().sub(at); at = c.cam.position.clone()
      assert.ok(Math.abs(moved.dot(right)) < 1e-9, 'slid sideways'); assert.ok(moved.dot(ahead) > -1e-9, 'went backwards')
    }
    assert.ok(at.distanceTo(new SeatCamera(mine).cam.position) > 2)
  }
})
