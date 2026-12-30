import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CAPACITY, COMPACT_DIAMETER, COMPACT_INNER, DIAMETER, INNER, clampCenter, compact, rows, titleBox, type Box, type Side } from '../client/src/radialLayout.ts'

const SIDES = Object.keys(CAPACITY) as Side[]
const OUTER = DIAMETER / 2
const SQRT3 = Math.sqrt(3)

/** Whether a point lies in the wedge of its side: 120 degrees for left and right, 60 for top and bottom. */
function inWedge(side: Side, x: number, y: number) {
  if (side === 'left') return x < 0 && Math.abs(y) <= SQRT3 * -x + 1e-9
  if (side === 'right') return x > 0 && Math.abs(y) <= SQRT3 * x + 1e-9
  if (side === 'top') return y < 0 && Math.abs(x) <= -y / SQRT3 + 1e-9
  return y > 0 && Math.abs(x) <= y / SQRT3 + 1e-9
}
/** Every point of the box, sampled on a grid including the corners. */
function samples(b: Box) {
  const out: [number, number][] = []
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) out.push([b.x + b.w * i / 12, b.y + b.h * j / 12])
  return out
}
function overlap(a: Box, b: Box) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}
function inside(b: Box, outer: number, inner: number) {
  for (const [x, y] of samples(b)) {
    const d = Math.hypot(x, y)
    if (d > outer + 1e-6 || d < inner - 1e-6) return false
  }
  return true
}

test('capacities are as the design says', () => {
  assert.deepEqual(CAPACITY, { left: 8, right: 8, top: 3, bottom: 3 })
})

test('every number of rows, on every side, sits in its wedge between the circles and in its own place', () => {
  for (const side of SIDES) {
    for (let n = 1; n <= CAPACITY[side]; n++) {
      const boxes = rows(side, n)
      assert.equal(boxes.length, n, `${side} ${n}`)
      for (const b of boxes) {
        assert.ok(inside(b, OUTER - 6 + 1e-6, INNER + 6 - 1e-6), `${side} ${n} ${JSON.stringify(b)} not between the circles`)
        for (const [x, y] of samples(b)) assert.ok(inWedge(side, x, y), `${side} ${n} ${JSON.stringify(b)} leaves its wedge`)
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `${side} ${n} rows ${i} and ${j} overlap`)
    }
  }
})

test('the rows are 26 px high on the wide sides and stack without gaps', () => {
  for (const n of [1, 4, 8]) for (const side of ['left', 'right'] as Side[]) {
    const boxes = rows(side, n)
    assert.ok(boxes.every(b => Math.abs(b.h - 26) < 1e-9))
    assert.ok(boxes.every((b, i) => i === 0 || Math.abs(b.y - (boxes[i - 1].y + 26)) < 1e-9))
  }
  assert.ok(rows('top', 3).every(b => Math.abs(b.h - 26) < 1e-9))
})

test('all sections at full capacity, with the title, never overlap and stay in the disc', () => {
  const all: { side: string; b: Box }[] = []
  for (const side of SIDES) for (const b of rows(side, CAPACITY[side])) all.push({ side, b })
  const title = titleBox()
  all.push({ side: 'title', b: title })
  for (let i = 0; i < all.length; i++) {
    assert.ok(inside(all[i].b, OUTER - 6 + 1e-6, INNER + 6 - 1e-6) || all[i].side === 'title', `${all[i].side} leaves the ring`)
    for (let j = i + 1; j < all.length; j++) assert.ok(!overlap(all[i].b, all[j].b), `${all[i].side} and ${all[j].side} overlap`)
  }
  assert.ok(inside(title, OUTER - 6 + 1e-6, 0), 'the title leaves the disc')
  assert.equal(title.w, 150)
  assert.equal(title.h, 18)
})

test('compact sections are one button each, inside the compact ring', () => {
  for (const side of SIDES) {
    const boxes = rows(side, 5, true)
    assert.equal(boxes.length, 1, side)
    const outer = COMPACT_DIAMETER / 2 - 4 + 1e-6
    assert.ok(inside(boxes[0], outer, COMPACT_INNER + 4 - 1e-6), `compact ${side} is not in its ring`)
    for (const [x, y] of samples(boxes[0])) assert.ok(inWedge(side, x, y), `compact ${side} leaves its wedge`)
  }
})

test('rows above the capacity are cut down', () => {
  assert.equal(rows('top', 9).length, 3)
  assert.equal(rows('left', 0).length, 0)
})

test('the disc is kept whole in the window at every edge and corner', () => {
  const W = 1000, H = 800, D = 480, half = D / 2, m = 8
  assert.deepEqual(clampCenter(0, 0, D, W, H), { x: half + m, y: half + m })
  assert.deepEqual(clampCenter(5000, 5000, D, W, H), { x: W - half - m, y: H - half - m })
  assert.deepEqual(clampCenter(-5000, 400, D, W, H), { x: half + m, y: 400 })
  assert.deepEqual(clampCenter(500, 5000, D, W, H), { x: 500, y: H - half - m })
  assert.deepEqual(clampCenter(500, 400, D, W, H), { x: 500, y: 400 })
})

test('a window too small for the disc centres it on that axis', () => {
  assert.deepEqual(clampCenter(50, 50, 480, 300, 200), { x: 150, y: 100 })
  // Wide enough on the y axis, so only x is centred: y is pushed down to keep the disc's top inside.
  assert.deepEqual(clampCenter(900, 10, 480, 300, 900), { x: 150, y: 248 })
})

test('compact when the full disc with an 8 px margin does not fit', () => {
  assert.equal(compact(496, 496), false)
  assert.equal(compact(495, 900), true)
  assert.equal(compact(900, 495), true)
  assert.equal(compact(1280, 720), false)
  assert.equal(compact(300, 300), true)
})
