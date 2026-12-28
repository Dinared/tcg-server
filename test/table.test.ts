import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type BufferGeometry, Vector3 } from 'three'
import { table } from '../client/src/models.ts'
import { FLOOR, seats, tableTop } from '../shared/layout.ts'
import { models } from './models.ts'

await models()
const corners = (g: BufferGeometry) => Array.from({ length: g.attributes.position.count }, (_, i) => new Vector3().fromBufferAttribute(g.attributes.position, i))

test('the table has its size, stands on the floor and is flat on top, however many play', () => {
  for (let n = 2; n <= 10; n++) {
    const { left, right, depth } = tableTop(seats(n).map(s => s.index), []), w = right - left, { wood, light } = table(w, depth, Math.max(1, Math.round((w - 1) / 6.3)))
    wood.computeBoundingBox(); const { min, max } = wood.boundingBox!
    for (const [got, want] of [[min.x, -w / 2], [max.x, w / 2], [min.y, FLOOR], [max.y, -0.03], [min.z, -depth / 2], [max.z, depth / 2]]) assert.ok(Math.abs(got - want) < 1e-4, `${n} players: ${got} instead of ${want}`)
    light.computeBoundingBox(); assert.ok(light.boundingBox!.max.y <= -0.03 + 1e-6, 'nothing sticks out of the top')
    for (const g of [wood, light]) for (const c of g.attributes.color.array) assert.ok(c >= 0 && c <= 1)
  }
})
test('the pieces of the edge meet without a gap: the top is whole', () => {
  const w = 7.2, d = 8.22, { wood, light } = table(w, d, 1); let area = 0
  for (const g of [wood, light]) {
    const at = corners(g), i = g.index!
    for (let k = 0; k < i.count; k += 3) { const t = [0, 1, 2].map(j => at[i.getX(k + j)]); if (t.every(p => Math.abs(p.y + 0.03) < 1e-5)) area += t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).y / 2 }
  }
  // The flat part ends 0.065 before the edge, and its corners are round. With 16 steps to a corner they are a little smaller than a circle.
  const flat = (w - 0.13) * (d - 0.13) - (4 - Math.PI) * 0.235 ** 2; assert.ok(Math.abs(area - flat) < 0.005, `${area} instead of ${flat}`)
})
