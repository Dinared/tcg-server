import assert from 'node:assert/strict'
import test from 'node:test'
import { Quaternion } from 'three'
import { FACES, topFace } from '../shared/dice.ts'
import { MAT_D, MAT_W, seats, toTable } from '../shared/layout.ts'
import type { DieKind } from '../shared/types.ts'
import { parseDice, roll } from '../server/roll.ts'

test('d20 has 20 numbers and opposite faces add up to 21', () => {
  assert.deepEqual(FACES.d20.map(f => f.value).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1))
  for (const f of FACES.d20) assert.equal(FACES.d20.find(o => o.normal.dot(f.normal) < -0.999)!.value, 21 - f.value)
})

for (const kind of ['d6', 'd20', 'coin'] as DieKind[]) test(`${kind}: the drawn die shows the chosen result, on the right mat`, () => {
  let longest = 0; const seen = new Set<number>()
  for (let i = 0; i < 120; i++) {
    const seat = i % 6, s = seats(6)[seat]
    const r = roll({ dice: [kind, kind], seat, seats: 6, piles: [{ ...toTable(s, 2.5, -0.35), h: 0.36 }] })
    const last = r.frames.at(-1)!
    longest = Math.max(longest, r.frames.length / r.fps)
    r.dice.forEach((d, j) => {
      const [x, , z, ...q] = last.slice(j * 7, j * 7 + 7)
      const shown = topFace(kind, new Quaternion(...(q as [number, number, number, number])).multiply(new Quaternion(...(d.turn as [number, number, number, number]))))
      assert.equal(shown?.value, d.value); seen.add(d.value)
      assert.ok(Math.abs(x - s.x) < MAT_W / 2 && Math.abs(z - s.z) < MAT_D / 2, 'left the mat')
    })
  }
  assert.equal(seen.size, FACES[kind].length)
  assert.ok(longest < 4); console.log(`${kind}: longest roll ${longest.toFixed(2)} s`)
})

test('bad roll requests are refused', () => {
  for (const b of [null, {}, [], ['d7'], ['toString'], 'd6', Array(99).fill('d6')]) assert.equal(parseDice(b), null)
  assert.deepEqual(parseDice(['d6', 'coin']), ['d6', 'coin'])
})
