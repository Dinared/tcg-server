import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { CARD_H, CARD_W } from '../shared/layout.ts'
import { AFAR, asideNote, asideScrap, paper, SCRAP, scrap, sideOf } from '../client/src/paper.ts'

// Nothing is drawn here: canvases are stubs.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })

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
test('scraps are thin, lie flat and come in many shapes, but a counter keeps its own', () => {
  const all = IDS.map(id => scrap(id, { draw: 'poison' }, '#7a2f92', '#000')); assert.ok(new Set(all.map(m => m.geometry)).size > 12); assert.equal(new Set(all.map(m => m.material)).size, 1, 'they share what is drawn')
  assert.equal(scrap('a', { text: '10' }, '#fff', '#000').geometry, scrap('a', { text: '20' }, '#fff', '#000').geometry); assert.notEqual(scrap('a', { text: '10' }, '#fff', '#000').material, scrap('a', { text: '20' }, '#fff', '#000').material)
  for (const { geometry: g } of all) {
    g.computeBoundingBox(); const { min, max } = g.boundingBox!; assert.ok(Math.abs(min.y) < 1e-6 && max.y < SCRAP * 0.25, `${max.y}`)
    for (const side of [max.x - min.x, max.z - min.z]) assert.ok(side > SCRAP * 0.75 && side < SCRAP * 1.25, `${side}`)
    const at = g.getAttribute('position'), index = g.getIndex()!.array, v = (i: number) => new Vector3().fromBufferAttribute(at, index[i]); let volume = 0
    for (let i = 0; i < index.length; i += 3) volume += v(i).dot(v(i + 1).cross(v(i + 2))) / 6
    assert.ok(volume > 0, 'it faces outwards')
  }
})
test('beside your own Active the sheet and the scraps lie apart, outside the card, whichever way it lies', () => {
  // From above: how far each reaches across the reader's line. All of them stand equally far away.
  const span = (at: { aside: number }, half: number) => [at.aside - half, at.aside + half]
  for (const turn of [0, 1, 2, 3]) for (const all of [1, 3, 6]) {
    const side = sideOf(turn), sheet = span(asideNote(side), CARD_W * 0.3 * AFAR), scraps = Array.from({ length: all }, (_, n) => span(asideScrap(n, all, side), SCRAP * AFAR / 2)), why = `${all}, turned ${turn}`
    assert.ok(sheet[1] < -side, `the sheet is outside the card on the left, ${why}`); assert.ok(scraps[0][0] > side, `the scraps are outside the card on the right, ${why}`)
    for (let n = 1; n < all; n++) assert.ok(scraps[n][0] > scraps[n - 1][1], `scraps ${n - 1} and ${n} do not touch, ${why}`)
  }
  for (const all of [7, 12]) assert.ok(asideScrap(all - 1, all, sideOf(1)).aside + SCRAP * AFAR / 2 < 2.65 - CARD_W / 2, `${all} scraps end before the deck`)
})
