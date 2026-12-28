import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { Bumps, slide, TOUCH } from '../client/src/bumps.ts'
import { FlyCamera, SeatCamera, type View } from '../client/src/camera.ts'
import { type ToClient, WATCHERS } from '../shared/messages.ts'
import { HOME, seats } from '../shared/layout.ts'
import { setup, Viewer } from './room.ts'
import { models } from './models.ts'

const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { Figures } = await import('../client/src/figures.ts')
await models()
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** Your camera and somebody else's head, frame by frame. */
function meet(camera: View, other: Vector3) {
  const told: boolean[] = [], bumps = new Bumps((_, hard) => told.push(hard)), place = () => camera.cam.position.clone(); let now = 0, nearest = Infinity
  const run = (frames: number, each?: (i: number) => void) => { for (let i = 0; i < frames; i++) { each?.(i); camera.update(1 / 60); bumps.update(now += 1000 / 60, place(), new Map([[1, other]]), camera); nearest = Math.min(nearest, place().distanceTo(other)) } }
  run(2); return { told, run, place, nearest: () => nearest }
}
const ahead = (c: View, far: number) => c.cam.position.clone().addScaledVector(c.cam.getWorldDirection(new Vector3()), far)

test('a head slides along another, however fast it comes', () => {
  assert.equal(slide(v(0, 0, 3), v(0, 0, 1)), null); assert.equal(slide(v(2, 0, 3), v(2, 0, -3)), null)
  const through = slide(v(0, 0, 3), v(0, 0, -3))!; assert.ok(through.at.distanceTo(v(0, 0, TOUCH)) < 1e-9)
  const past = slide(v(0.3, 0, 3), v(0.3, 0, -3))!; assert.ok(past.at.length() >= TOUCH && past.at.x > 0.3)
  assert.equal(slide(v(0, 0, 0.3), v(0, 0, 0.6)), null, 'heads that overlap can part'); assert.ok(slide(v(0, 0, 0.3), v(0, 0, 0.1))!.at.length() >= 0.3 - 1e-9)
})

test('leaning in slowly is a kiss, rolling the wheel fast is a bang', () => {
  for (const seat of seats(4)) {
    const slow = new SeatCamera(seat), a = meet(slow, ahead(slow, 2.5)); a.run(300, i => { if (i % 15 === 0) slow.zoom(-100) })
    assert.deepEqual(a.told, [false]); assert.ok(a.nearest() > TOUCH - 1e-6)
    a.run(60); assert.equal(slow.update(1 / 60), false, 'it rests there')
    a.run(120, i => { if (i % 15 === 0) slow.zoom(100) }); a.run(120, i => { if (i % 15 === 0) slow.zoom(-100) }); assert.deepEqual(a.told, [false, false], 'another kiss after parting')
    const quick = new SeatCamera(seat), b = meet(quick, ahead(quick, 2.5)); b.run(60, i => { if (i < 12) quick.zoom(-100) }); assert.deepEqual(b.told, [true]); assert.ok(b.nearest() > TOUCH - 1e-6)
  }
})

test('flying into somebody is a kiss, and with Shift a bang', () => {
  for (const fast of [false, true]) { const fly = new FlyCamera(), m = meet(fly, ahead(fly, 4)); fly.fast = fast; fly.key('KeyW', true); m.run(120); assert.deepEqual(m.told, [fast]); assert.ok(m.nearest() > TOUCH - 1e-6) }
})

test('after a bang you are back in your seat, whatever the wheel still does', () => {
  const c = new SeatCamera(seats(2)[0]), home = c.cam.position.clone(), run = (n: number, each?: () => void) => { for (let i = 0; i < n; i++) { each?.(); c.update(1 / 60) } }
  for (let i = 0; i < 9; i++) c.zoom(-100)
  run(100); c.bounce(); run(30, () => c.zoom(-100)); run(100); assert.ok(c.cam.position.distanceTo(home) < 1e-9); c.zoom(-100); run(100); assert.ok(c.cam.position.distanceTo(home) > 0.3)
  c.zoom(500); run(200); c.look(300, 40); const { yaw } = c; c.bounce(); run(200); assert.equal(c.yaw, yaw, 'hit in your seat you go on looking where you looked'); assert.equal(c.update(1 / 60), false)
  const fly = new FlyCamera(), start = fly.cam.position.clone(); fly.key('KeyW', true); for (let i = 0; i < 60; i++) fly.update(1 / 60); fly.bounce(); for (let i = 0; i < 30; i++) fly.update(1 / 60); assert.ok(fly.cam.position.distanceTo(start) < 0.1)
})

test('looking at the mat of a neighbour goes neither into nor through a head, and makes no sound', () => {
  const all = seats(10), me = all[0], figures = new Figures(new Scene(), all, 0), others = all.slice(1)
  figures.seat(others.map(s => ({ seat: s.index, label: '', color: '#112233', look: '', pic: null }))); figures.update(1, () => 0, v(0, 0, 0))
  for (const s of others) {
    const c = new SeatCamera(me), told: boolean[] = [], bumps = new Bumps((_, hard) => told.push(hard)); let now = 0
    const run = () => { for (let i = 0; i < 240; i++) { c.update(1 / 60); const face = figures.myFace(c.gaze()); bumps.update(now += 17, face, figures.faces(), c); for (const p of figures.faces().values()) assert.ok(face.distanceTo(p) > TOUCH - 1e-6) } }
    run(); c.visit(s); run(); assert.equal(c.update(1 / 60), false, `arrives at ${s.index}`); c.reset(); run(); assert.equal(c.update(1 / 60), false); assert.deepEqual(told, [])
  }
})

test('faces of others are drawn apart, also from yours, and who sits still stays there', () => {
  const all = seats(4), figures = new Figures(new Scene(), all, 0), see = (n: number, mine: Vector3) => { let moving = false; figures.mineAt = mine; for (let i = 0; i < n; i++) moving = figures.update(1 / 60, () => 0, v(0, 9, 0)); return moving }
  figures.seat([1, 2, WATCHERS].map(seat => ({ seat, label: '', color: '#112233', look: '', pic: null }))); see(60, v(0, 9, 0)); const sits = figures.faces().get(1)!
  figures.look(WATCHERS, { eye: sits.toArray(), yaw: 0, pitch: 0 }); figures.look(2, { eye: [-6, 2, -2], yaw: 0, pitch: 0 }); see(200, v(0, 9, 0))
  assert.ok(figures.faces().get(1)!.distanceTo(sits) < 1e-6); assert.ok(figures.faces().get(WATCHERS)!.distanceTo(sits) > TOUCH - 0.02)
  const mine = figures.faces().get(2)!.add(v(0.2, 0, 0)); see(200, mine); assert.ok(figures.faces().get(2)!.distanceTo(mine) > TOUCH - 0.02)
  figures.look(WATCHERS, { eye: [9, 5, 0], yaw: 0, pitch: 0 }); assert.equal(see(400, v(0, 9, 0)), false, 'it comes to rest')
})

test('a touch is told once to everybody, and only by those who are near', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), w = new Viewer(room, 'Wim', null, true), unseen = new Viewer(room, null)
  const heard = (q: Viewer) => q.take().filter((m): m is Extract<ToClient, { t: 'bump' }> => m.t === 'bump').map(m => [...m.seats, m.hard])
  a.do({ do: 'bump', seat: 1, hard: true }); a.do({ do: 'bump', seat: 0, hard: true }); a.do({ do: 'bump', seat: 7, hard: true }); a.do({ do: 'bump', seat: WATCHERS, hard: true }); unseen.do({ do: 'bump', seat: 0, hard: true }); room.receive(a.c!, { do: 'bump', seat: '1', hard: true }); assert.deepEqual(heard(b), [])
  // Their seats face each other, so across the table is the same place for Ann as Bob's own seat.
  a.do({ do: 'gaze', gaze: { eye: [0, HOME.y, -6.2], yaw: 0, pitch: 0 } }); for (const q of [a, b, w, unseen]) q.take()
  a.do({ do: 'bump', seat: 1, hard: false }); b.do({ do: 'bump', seat: 0, hard: false }); b.do({ do: 'bump', seat: 0, hard: true }); a.do({ do: 'bump', seat: 1, hard: true }); a.do({ do: 'bump', seat: 1, hard: false })
  for (const q of [a, b, w, unseen]) assert.deepEqual(heard(q), [[0, 1, false], [0, 1, true]])
  w.do({ do: 'gaze', gaze: { eye: [0, 2, 5], yaw: 0, pitch: 0 } }); w.do({ do: 'bump', seat: 0, hard: false }); assert.deepEqual(heard(a), []); a.do({ do: 'gaze', gaze: { eye: [0, HOME.y, HOME.back], yaw: 0, pitch: 0 } }); w.do({ do: 'bump', seat: 0, hard: false }); assert.deepEqual(heard(a), [[0, WATCHERS, false]])
})
