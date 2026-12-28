import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { FlyCamera, SeatCamera } from '../client/src/camera.ts'
import { CARD_H, CARD_W, handOnScreen, seats } from '../shared/layout.ts'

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

test('who watches flies wherever they look, and stays around the table', () => {
  const fly = new FlyCamera(), start = fly.cam.position.clone(), run = (n: number) => { for (let i = 0; i < n; i++) fly.update(1 / 60) }
  assert.equal(fly.update(1 / 60), false, 'an idle table is not drawn')
  fly.look(400, -300); const ahead = fly.cam.getWorldDirection(new Vector3())
  fly.key('KeyW', true); run(20); fly.key('KeyW', false); run(300); const way = fly.cam.position.clone().sub(start); assert.ok(way.length() > 1.5); assert.ok(way.normalize().distanceTo(ahead) < 1e-6)
  const at = fly.cam.position.clone(); fly.key('KeyE', true); run(20); fly.stop(); run(300); assert.ok(fly.cam.position.y > at.y + 1); assert.ok(Math.abs(fly.cam.position.x - at.x) < 1e-9)
  fly.zoom(500); run(300); fly.fast = true; for (const k of ['KeyS', 'KeyA', 'KeyQ']) { fly.key(k, true); run(2000); fly.key(k, false); const p = fly.cam.position; assert.ok(Math.abs(p.x) <= 26 && Math.abs(p.z) <= 16 && p.y >= 0.5 && p.y <= 12) }
  for (let i = 0; i < 40; i++) fly.look(900, 0); assert.ok(Math.abs(fly.gaze().yaw) <= Math.PI + 1e-9)
  const far = seats(6)[3]; fly.visit(far); run(400); assert.ok(Math.abs(Math.cos(fly.yaw) + 1) < 1e-6); assert.ok(fly.cam.position.z < far.z)
  fly.reset(); run(400); assert.ok(fly.cam.position.distanceTo(start) < 1e-9); assert.ok(new FlyCamera(1).cam.position.distanceTo(new FlyCamera(2).cam.position) > 1)
})

test('the raised card of your hand is all in view, and rises where you point', () => {
  for (const aspect of [0.3, 0.5, 1, 1.6, 16 / 9, 3.5]) for (const n of [1, 2, 7, 20, 60]) {
    const hand = handOnScreen(n, aspect)
    for (let i = 0; i < n; i++) {
      const { x, y, size } = hand.raised(i), half = size * CARD_W / CARD_H / 2, note = `card ${i + 1} of ${n} at ${aspect}`
      assert.ok(y - size / 2 > -1 && y + size / 2 < 1, note); assert.ok(Math.abs(x) + half < aspect, note)
      const strip = (i - (n - 1) / 2) * hand.step - hand.width / 2 + hand.step / 2
      assert.equal(hand.at(strip), i, note)
      if (Math.abs(strip) < aspect - 0.02) assert.ok(Math.abs(strip - x) < half, `${note} is under the mouse`)
    }
  }
})

test('the place of your hand covers its cards, stays on the screen and is there without cards', () => {
  for (const aspect of [0.3, 0.5, 1, 16 / 9, 3.5]) for (const n of [1, 2, 7, 20, 60]) {
    const hand = handOnScreen(n, aspect), shut = hand.area(false), open = hand.area(true), note = `${n} cards at ${aspect}`
    assert.ok(shut.half >= 0.2 && shut.half <= 1, note); assert.ok(shut.half === 1 || shut.half * aspect > (hand.step * (n - 1) + hand.width) / 2, note)
    assert.equal(open.half, shut.half, note); assert.ok(open.top > shut.top && shut.top > -1, note)
  }
})
