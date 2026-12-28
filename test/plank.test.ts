import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { plank } from '../client/src/room.ts'

test('the table keeps its size with round corners, and every side faces out', () => {
  const g = plank(7.2, 0.35, 8.22), p = g.attributes.position, n = g.attributes.normal, i = g.index!
  g.computeBoundingBox(); const size = g.boundingBox!.getSize(new Vector3())
  for (const [got, want] of [[size.x, 7.2], [size.y, 0.35], [size.z, 8.22]]) assert.ok(Math.abs(got - want) < 1e-5)
  const v = (k: number) => new Vector3().fromBufferAttribute(p, i.getX(k))
  let volume = 0
  for (let k = 0; k < i.count; k += 3) {
    const [a, b, c] = [v(k), v(k + 1), v(k + 2)], face = b.clone().sub(a).cross(c.clone().sub(a)); volume += a.dot(b.clone().cross(c)) / 6
    if (face.length() > 1e-9) assert.ok(face.dot(new Vector3().fromBufferAttribute(n, i.getX(k))) > 0)
  }
  assert.ok(volume > 0.98 * 7.2 * 0.35 * 8.22 && volume < 7.2 * 0.35 * 8.22)
})
