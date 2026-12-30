import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type BufferGeometry, Vector3 } from 'three'
import { skinOf, solidOf } from '../client/src/solid.ts'

/** A picture whose opaque pixels are those that `is` says, in one colour. */
const art = (w: number, h: number, is: (x: number, y: number) => boolean) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (is(x, y)) rgba.set([200, 100, 50, 255], (y * w + x) * 4); return rgba }
const disc = art(40, 40, (x, y) => Math.hypot(x - 19.5, y - 19.5) < 15), points = (g: BufferGeometry) => { const p = g.getAttribute('position'); return Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i)) }

test('a figure is closed all around, and all its faces look outwards', () => {
  // A ring, a line of one pixel and two pixels that only touch at a corner.
  for (const [name, rgba] of [['disc', disc], ['odd', art(40, 40, (x, y) => (Math.hypot(x - 19.5, y - 15) < 12 && Math.hypot(x - 19.5, y - 15) > 5) || (y === 32 && x > 4 && x < 30) || (x === 34 && y === 34) || (x === 35 && y === 35))]] as const) {
    const g = solidOf(rgba, 40, 40, 15)!, index = [...g.getIndex()!.array], p = points(g), edges = new Map<string, number>(); let volume = 0
    for (let i = 0; i < index.length; i += 3) {
      const t = index.slice(i, i + 3); volume += p[t[0]].dot(p[t[1]].clone().cross(p[t[2]])) / 6
      t.forEach((a, k) => { const b = t[(k + 1) % 3]; edges.set(`${a} ${b}`, (edges.get(`${a} ${b}`) ?? 0) + 1) })
    }
    assert.ok([...edges].every(([e, n]) => n === 1 && edges.get(e.split(' ').reverse().join(' ')) === 1), `${name}: each edge has one face on both sides`); assert.ok(volume > 0, name)
  }
})
test('it is thickest in the middle, runs out into a thin rim, and is the same on both sides', () => {
  const p = points(solidOf(disc, 40, 40, 15)!), out = (v: Vector3) => Math.hypot(v.x, v.y - 0.5), rim = p.filter(v => v.z === 0)
  assert.ok(rim.length > 40); for (const v of rim) assert.ok(Math.abs(out(v) * 40 - 15) < 0.8, 'the rim is round and not stepped')
  const front = p.filter(v => v.z > 0), back = p.filter(v => v.z < 0), deep = (a: number, b: number) => { const l = front.filter(v => out(v) * 40 >= a && out(v) * 40 < b).map(v => v.z); return l.reduce((x, y) => x + y) / l.length }
  assert.equal(front.length, back.length); assert.ok(deep(0, 3) > deep(6, 8) && deep(6, 8) > deep(11, 13) && deep(11, 13) > deep(14, 15.5)); assert.ok(deep(0, 3) * 40 > 5 && deep(0, 3) * 40 < 15)
})
test('the sides get darker all the way to the rim', () => {
  const g = solidOf(disc, 40, 40, 15)!, light = g.getAttribute('color'), all = points(g).map((v, i) => ({ out: Math.hypot(v.x, v.y - 0.5) * 40, light: light.getX(i) }))
  const mean = (a: number, b: number) => { const l = all.filter(v => v.out >= a && v.out < b); return l.reduce((n, v) => n + v.light, 0) / l.length }, steps = [mean(0, 3), mean(6, 8), mean(10, 12), mean(13, 14), mean(14.4, 16)]
  assert.ok(steps[0] > 0.9 && steps.every((v, i) => !i || v < steps[i - 1]) && steps[4] < steps[0] / 3, steps.join())
})
test('a thin limb is thin all around, and large pictures do not need more corners', () => {
  const both = art(60, 40, (x, y) => (x < 24 && y > 4 && y < 35 && x > 3) || (x > 40 && x < 44 && y > 4 && y < 35)), p = points(solidOf(both, 60, 40, 20)!), most = (f: (v: Vector3) => boolean) => Math.max(...p.filter(f).map(v => v.z))
  assert.ok(most(v => v.x > 0.1) < most(v => v.x < 0) / 2)
  const big = points(solidOf(art(800, 800, (x, y) => Math.hypot(x - 400, y - 400) < 300), 800, 800, 300)!); assert.ok(big.length < 12000); assert.ok(Math.abs(Math.max(...big.map(v => v.x)) - 0.375) < 0.01, 'and keep their size')
})
test('a picture with nothing opaque has no figure', () => assert.equal(solidOf(new Uint8ClampedArray(400), 10, 10, 5), null))
test('the colours reach a little over the outline, and nothing is see-through', () => {
  const skin = skinOf(disc, 40, 40), at = (x: number, y: number) => [...skin.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)]
  assert.deepEqual(at(20, 20), [200, 100, 50, 255]); assert.deepEqual(at(3, 20), [200, 100, 50, 255], 'just outside'); assert.deepEqual(at(0, 0), [0, 0, 0, 255])
})
