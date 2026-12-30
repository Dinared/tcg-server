import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { FlyCamera, SeatCamera } from '../client/src/camera.ts'
import { CARD_H, CARD_W, handLimit, handOnScreen, previewPlace, seats } from '../shared/layout.ts'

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

test('you can look straight back at yourself with a stretched neck, but not from your seat', () => {
  for (const mine of seats(4)) {
    const c = new SeatCamera(mine), home = c.cam.position.clone(), turn = () => Math.abs(c.gaze().yaw)
    for (let i = 0; i < 9; i++) c.look(-900, 0)
    assert.ok(Math.abs(turn() - 2.1) < 1e-9)
    c.reset(); settle(c); for (let i = 0; i < 10; i++) c.zoom(-100)
    settle(c); for (let i = 0; i < 9; i++) c.look(-900, 0)
    assert.ok(Math.abs(turn() - Math.PI) < 1e-9)
    const back = home.clone().sub(c.cam.position).setY(0).normalize(); assert.ok(c.cam.getWorldDirection(new Vector3()).setY(0).normalize().dot(back) > 0.999)
    for (let i = 0; i < 40; i++) c.zoom(100)
    settle(c); assert.ok(c.cam.position.distanceTo(home) < 1e-9); assert.ok(turn() <= 2.1 + 1e-9)
  }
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
    for (const rest of [0, 0.2, 0.5, 1]) { const over = hand.area(false, rest).top - (hand.height(rest) + hand.size / 2); assert.ok(over > 0 && over < 0.01, `${note}, ${rest} up: it ends just above the cards`); assert.ok(hand.area(false, rest).top < open.top, note) }
  }
})

test('the preview keeps clear of the raised card, and moves only once along the hand', () => {
  for (const [w, h] of [[1920, 1080], [1280, 800], [1024, 768], [800, 600]]) for (const n of [7, 20, 60]) for (const back of [false, true]) {
    const hand = handOnScreen(n, w / h), width = Math.min(330, w * 0.26), homeW = Math.min(w * 0.4, w - 302 - 24), chat = { left: w - 302, top: 12, right: w - 12, bottom: 50 + h * 0.34 }, places: string[] = []
    let aside = false, at = { x: 0, y: 0 }
    for (let k = 0; k < n; k++) {
      const i = back ? n - 1 - k : k, r = hand.raised(i), px = (x: number) => (x + w / h) * h / 2, half = r.size * CARD_W / CARD_H / 2
      const card = { left: px(r.x - half), right: px(r.x + half), top: (1 - r.y - r.size / 2) * h / 2, bottom: (1 - r.y + r.size / 2) * h / 2 }, height = width * 1.4 + (i % 2 ? 60 : 250)
      const p = previewPlace({ window: { width: w, height: h }, width, height, home: { width: homeW, height }, hand: handLimit(w / h, h), card, chat, aside, at }), bottom = p.aside ? h : p.y + height, note = `card ${i + 1} of ${n} at ${w}x${h}`
      assert.ok(card.right <= p.x || card.left >= p.x + p.width || card.top >= bottom, note)
      assert.ok(!p.aside || p.x + p.width <= chat.left || p.y >= chat.bottom, `${note} is off the chat`)
      if (places.at(-1) !== `${p.x} ${p.y}`) places.push(`${p.x} ${p.y}`)
      aside = p.aside; at = { x: p.x, y: p.y }
    }
    // Forwards a first card with a short text may still leave it on the left.
    assert.ok(places.length <= (back ? 2 : 3), `${n} cards at ${w}x${h}: ${places.join(', ')}`)
  }
})

test('the left preview starts at the top, takes its automatic width, and stops above the resting hand', () => {
  for (const [w, h] of [[1920, 1080], [1280, 800], [1024, 768]]) {
    const hand = handLimit(w / h, h), chat = { left: w - 302, top: 12, right: w - 12, bottom: 400 }, o = { window: { width: w, height: h }, width: 330, height: 500, home: { width: 573, height: 880 }, hand, card: null, chat, aside: false }
    assert.ok(Math.abs(hand - (0.83 * h - 8)) < 0.01, `${w}x${h}: the hand's top is at 83% of the height, with a gap of 8`)
    assert.deepEqual(previewPlace(o), { x: 12, y: 12, aside: false, width: 573, bottom: hand }, `${w}x${h}`)
  }
  // Over the card with no place aside free: the left at the old width, which covers the least.
  const o = { window: { width: 1280, height: 800 }, width: 330, height: 500, home: { width: 500, height: 600 }, hand: handLimit(1.6, 800), card: { left: 0, top: 0, right: 600, bottom: 800 }, chat: { left: 100, top: 12, right: 1268, bottom: 1000 }, aside: false }
  assert.equal(previewPlace(o).width, 330, 'the old width')
  assert.equal(previewPlace({ ...o, card: null }).width, 500, 'the automatic width where nothing is covered')
})

test('the preview stays on the left when it covers nothing, or when there is no better place', () => {
  const o = { window: { width: 1280, height: 800 }, width: 330, height: 600, home: { width: 330, height: 600 }, hand: handLimit(1.6, 800), chat: { left: 978, top: 12, right: 1268, bottom: 300 }, aside: false }, card = { left: 0, top: 440, right: 250, bottom: 790 }
  assert.equal(previewPlace({ ...o, card: null }).aside, false)
  assert.equal(previewPlace({ ...o, card: { ...card, left: 400, right: 650 } }).aside, false)
  assert.equal(previewPlace({ ...o, card, home: { width: 330, height: 300 } }).aside, false, 'it ends above the card'); assert.equal(previewPlace({ ...o, card, home: { width: 330, height: 300 }, aside: true }).aside, true, 'it does not jump back for that')
  assert.equal(previewPlace({ ...o, card }).aside, true)
  assert.equal(previewPlace({ ...o, card, chat: { left: 100, top: 12, right: 1268, bottom: 700 } }).aside, false, 'the chat is all over the window')
})

test('a seat is ready only when it is at rest in the seat, wherever it looks', () => {
  for (const mine of seats(6)) {
    const c = new SeatCamera(mine)
    assert.equal(c.ready, true)
    for (const [dx, dy] of [[900, 600], [-900, -600], [900, -600], [-900, 600]]) { c.look(dx, dy); assert.equal(c.ready, true, 'looking is at rest') }
    c.zoom(-100); assert.equal(c.ready, false, 'zooming in is not at rest')
    settle(c); assert.equal(c.ready, false, 'zoomed in is not at rest')
    c.zoom(100); assert.equal(c.ready, false, 'zooming back out is not at rest')
    settle(c); assert.equal(c.ready, true, 'back in the seat')
    c.visit(seats(6)[(mine.index + 1) % 6]); c.update(1 / 60); assert.equal(c.ready, false, 'visiting is not at rest')
    settle(c); assert.equal(c.ready, false, 'still visiting is not at rest')
    c.reset(); c.update(1 / 60); assert.equal(c.ready, false, 'gliding home is not at rest')
    settle(c); assert.equal(c.ready, true, 'home again')
    c.bounce(); assert.equal(c.ready, false, 'dazed by a bump')
    for (let i = 0; i < 30; i++) c.update(1 / 60)
    assert.equal(c.ready, false, 'still dazed')
    settle(c); assert.equal(c.ready, true, 'settled after the bump')
  }
  assert.equal(new FlyCamera().ready, false)
})
