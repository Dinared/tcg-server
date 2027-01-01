import assert from 'node:assert/strict'
import test from 'node:test'
import { Quaternion } from 'three'
import { FACES, topFace } from '../shared/dice.ts'
import { aroundBoardLayout, MAT_D, MAT_W, opposingMatsLayout, seats, toSeat, toTable } from '../shared/layout.ts'
import type { DieKind } from '../shared/types.ts'
import { draw, MOST_DICE, roll, type Drawn } from '../server/roll.ts'

test('d20 has 20 numbers and opposite faces add up to 21', () => {
  assert.deepEqual(FACES.d20.map(f => f.value).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1))
  for (const f of FACES.d20) assert.equal(FACES.d20.find(o => o.normal.dot(f.normal) < -0.999)!.value, 21 - f.value)
})

test('every die has fair, opposite-free places for all its numbers', () => {
  const want: Record<string, number> = { d3: 6, d4: 4, d6: 6, d8: 8, d10: 10, tens: 10, d12: 12, d20: 20, coin: 2 }
  for (const [kind, n] of Object.entries(want)) {
    const f = FACES[kind as DieKind]; assert.equal(f.length, n, kind)
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) assert.ok(f[i].normal.dot(f[j].normal) < 0.999, kind)
    const times = new Map<number, number>(); for (const q of f) times.set(q.value, (times.get(q.value) ?? 0) + 1); assert.equal(new Set(times.values()).size, 1, kind)
  }
})

for (const kind of ['d3', 'd4', 'd6', 'd8', 'd10', 'tens', 'd12', 'd20', 'coin'] as DieKind[]) test(`${kind}: the drawn die shows the chosen result, on the right mat`, () => {
  let longest = 0; const seen = new Set<number>(), values = [...new Set(FACES[kind].map(f => f.value))], runs = Math.max(30, values.length)
  for (let i = 0; i < runs; i++) {
    const seat = i % 6, s = seats(6)[seat], die = (n: number): Drawn => ({ kind, value: values[n % values.length], label: '' })
    const r = roll({ dice: [die(i), die(i + 5)], seat, seats: 6, piles: [{ ...toTable(s, 2.5, -0.35), h: 0.36 }] })
    const last = r.frames.at(-1)!
    longest = Math.max(longest, r.frames.length / r.fps)
    r.dice.forEach((d, j) => {
      const [x, , z, ...q] = last.slice(j * 7, j * 7 + 7)
      const shown = topFace(kind, new Quaternion(...(q as [number, number, number, number])).multiply(new Quaternion(...(d.turn as [number, number, number, number]))))
      assert.equal(shown?.value, d.value); seen.add(d.value)
      assert.ok(Math.abs(x - s.x) < MAT_W / 2 && Math.abs(z - s.z) < MAT_D / 2, 'left the mat')
    })
  }
  assert.equal(seen.size, values.length); assert.ok(longest < 4.1, `${longest} s`)
})
test('ten dice of any kind fit on a mat', () => { for (const k of ['d4', 'd10', 'any', 'coin'] as DieKind[]) assert.equal(roll({ dice: Array.from({ length: MOST_DICE }, () => ({ kind: k, value: 1, label: '1' })), seat: 1, seats: 10, piles: [] }).dice.length, 10) })
test('ten large coins fit on a mat', () => { const dice = Array.from({ length: MOST_DICE }, () => ({ kind: 'coin' as const, value: 1, label: '1' })); assert.equal(roll({ dice, seat: 0, seats: 10, piles: [], coin: 2 }).dice.length, 10) })
test('drawn numbers are fair and shown by the right dice', () => {
  for (const sides of [2, 3, 6, 7, 10, 100]) {
    const { values } = draw(sides, 20000), n = new Map<number, number>(); for (const v of values) n.set(v, (n.get(v) ?? 0) + 1)
    assert.equal(n.size, sides); assert.equal(Math.min(...n.keys()), sides === 2 ? 0 : 1)
    const e = 20000 / sides, chi = [...n.values()].reduce((a, b) => a + (b - e) ** 2 / e, 0); assert.ok(chi < sides + 6 * Math.sqrt(2 * sides) + 6, `D${sides}: ${chi}`)
  }
  for (let i = 0; i < 300; i++) { const { values: [v], dice: [t, d] } = draw(100, 1); assert.equal((t.value + d.value) || 100, v) }
  for (let i = 0; i < 50; i++) { const { values: [v], dice: [d] } = draw(10, 1); assert.equal(d.value || 10, v); assert.equal(draw(7, 1).dice[0].kind, 'any') }
})
test('dice roll inside an arbitrary rotated area with generic box obstacles', () => {
  const area = { x: 1.5, z: -0.5, width: 6, depth: 4, yaw: Math.PI / 2 }
  const obstacles = [{ x: 1.5, z: -0.5, width: 1.2, depth: 0.8, height: 0.5 }]
  const r = roll({ dice: [{ kind: 'd20', value: 17, label: '17' }, { kind: 'd6', value: 4, label: '4' }], area, obstacles })
  const last = r.frames.at(-1)!
  r.dice.forEach((d, j) => {
    const [x, , z, ...q] = last.slice(j * 7, j * 7 + 7)
    const shown = topFace(d.kind, new Quaternion(...(q as [number, number, number, number])).multiply(new Quaternion(...(d.turn as [number, number, number, number]))))
    assert.equal(shown?.value, d.value)
    // Rotated by 90 deg: local width runs along world z, local depth along world x.
    assert.ok(Math.abs(x - area.x) < area.depth / 2 && Math.abs(z - area.z) < area.width / 2, 'stayed inside rotated drop area')
  })
})
test('TableLayout supports both opposing card mats and perimeter shared-board seating', () => {
  assert.equal(opposingMatsLayout.id, 'opposing-mats')
  assert.deepEqual(opposingMatsLayout.seats(4), seats(4))
  const board = aroundBoardLayout(10, 6)
  assert.equal(board.id, 'around-board')
  const ring = board.seats(4)
  assert.equal(ring.length, 4)
  for (const s of ring) {
    const world = toTable(s, 0.5, -1.2), back = toSeat(s, world.x, world.z)
    assert.ok(Math.abs(back.x - 0.5) < 1e-9 && Math.abs(back.z - -1.2) < 1e-9, 'toTable/toSeat round-trip for rotated seats')
  }
  const b = board.bounds([0, 1, 2, 3])
  assert.ok(b.right - b.left > 10 && b.depth > 6)
})
