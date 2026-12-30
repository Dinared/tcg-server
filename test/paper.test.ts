import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { CARD_H, CARD_W } from '../shared/layout.ts'
import { paper } from '../client/src/paper.ts'

const IDS = Array.from({ length: 40 }, (_, i) => `card-${i}`)
const points = (id: string) => { const a = paper(id).geometry.getAttribute('position'); return Array.from({ length: a.count }, (_, i) => new Vector3().fromBufferAttribute(a, i)) }

test('every card has its own piece of paper, and always the same one', () => {
  const shape = (id: string) => [...paper(id).geometry.getAttribute('position').array].join()
  assert.equal(new Set(IDS.map(shape)).size, IDS.length); assert.equal(shape('a'), shape('a'))
})
test('a paper is a closed solid that faces outwards, with a thickness you can see', () => {
  for (const id of IDS) {
    const g = paper(id).geometry, at = points(id), index = g.getIndex()!.array, name = (i: number) => at[i].toArray().map(n => n.toFixed(6)).join(), open = new Map<string, number>(); let volume = 0, area = 0
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]]; volume += at[a].dot(at[b].clone().cross(at[c])) / 6; area += at[b].clone().sub(at[a]).cross(at[c].clone().sub(at[a])).length() / 2
      for (const [p, q] of [[a, b], [b, c], [c, a]]) { const there = `${name(p)}|${name(q)}`, back = `${name(q)}|${name(p)}`; if (open.get(back)) open.set(back, open.get(back)! - 1); else open.set(there, (open.get(there) ?? 0) + 1) }
    }
    assert.ok([...open.values()].every(n => n === 0), `${id} has a hole`); const thick = volume / (area / 2); assert.ok(thick > 0.003 && thick < 0.007, `${id}: ${thick}`)
  }
})
test('whatever its cuts, a paper stands on the card and has room for the writing', () => {
  for (const id of IDS) {
    const at = points(id), xs = at.map(p => p.x), ys = at.map(p => p.y); assert.ok(at.every(p => p.toArray().every(Number.isFinite)))
    assert.ok(Math.abs(Math.min(...ys)) < 1e-6); assert.ok(Math.max(...ys) < CARD_H * 0.25)
    assert.ok(Math.min(...xs) < -CARD_W * 0.26 && Math.max(...xs) > CARD_W * 0.26 && Math.max(...xs.map(Math.abs)) < CARD_W * 0.33)
  }
})
