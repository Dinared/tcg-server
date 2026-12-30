import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type BufferGeometry, Vector3 } from 'three'
import { skinOf, solidOf } from '../client/src/solid.ts'

/** A picture whose opaque pixels are those that `is` says, in one colour. */
const art = (w: number, h: number, is: (x: number, y: number) => boolean) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (is(x, y)) rgba.set([200, 100, 50, 255], (y * w + x) * 4); return rgba }
const disc = art(40, 40, (x, y) => Math.hypot(x - 19.5, y - 19.5) < 15), points = (g: BufferGeometry) => { const p = g.getAttribute('position'); return Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i)) }

/** Its corners in cubes of a picture that is `w` pixels wide: x from the middle, y from the bottom. */
const cubes = (g: BufferGeometry, w: number) => points(g).map(v => v.multiplyScalar(w))
/** The faces: their middle, the way they look, and how bright they are. */
const faces = (g: BufferGeometry, w: number) => { const p = cubes(g, w), light = g.getAttribute('color'); return Array.from({ length: p.length / 4 }, (_, i) => { const [a, b, c, d] = p.slice(i * 4, i * 4 + 4); return { sizes: [a.distanceTo(b), b.distanceTo(c)], mid: a.clone().add(b).add(c).add(d).divideScalar(4), out: b.clone().sub(a).cross(c.clone().sub(b)).round(), light: light.getX(i * 4) } }) }

test('a figure is closed all around, and all its faces look outwards', () => {
  // A ring, a line of one pixel and two pixels that only touch at a corner.
  for (const [name, rgba] of [['disc', disc], ['odd', art(40, 40, (x, y) => (Math.hypot(x - 19.5, y - 15) < 12 && Math.hypot(x - 19.5, y - 15) > 5) || (y === 32 && x > 4 && x < 30) || (x === 34 && y === 34) || (x === 35 && y === 35))]] as const) {
    const g = solidOf(rgba, 40, 40, 15)!, index = [...g.getIndex()!.array], p = cubes(g, 40), key = (i: number) => p[i].clone().multiplyScalar(2).round().toArray().join(), edges = new Map<string, number>(); let volume = 0
    for (let i = 0; i < index.length; i += 3) {
      const t = index.slice(i, i + 3); volume += p[t[0]].dot(p[t[1]].clone().cross(p[t[2]])) / 6
      t.forEach((a, k) => { const e = `${key(a)} ${key(t[(k + 1) % 3])}`; edges.set(e, (edges.get(e) ?? 0) + 1) })
    }
    assert.ok([...edges].every(([e, n]) => edges.get(e.split(' ').reverse().join(' ')) === n), `${name}: every edge has a face on both sides`); assert.ok(volume > 0, name)
  }
})
test('it is made of equal cubes, that follow the pixels', () => {
  const all = faces(solidOf(disc, 40, 40, 15)!, 40)
  for (const f of all) assert.ok(f.sizes.every(n => Math.abs(n - 1) < 0.01), 'each face is one square')
  let opaque = 0; for (let i = 3; i < disc.length; i += 4) if (disc[i]) opaque++
  for (const z of [1, -1]) assert.equal(all.filter(f => f.out.z === z).length, opaque, 'one for each pixel')
})
test('it is thickest in the middle, round, and the same on both sides', () => {
  const all = faces(solidOf(disc, 40, 40, 15)!, 40), out = (v: Vector3) => Math.hypot(v.x, v.y - 20), front = all.filter(f => f.out.z === 1), back = all.filter(f => f.out.z === -1)
  const deep = (a: number, b: number) => { const l = front.filter(f => out(f.mid) >= a && out(f.mid) < b).map(f => f.mid.z); return l.reduce((x, y) => x + y) / l.length }, steps = [deep(0, 3), deep(6, 8), deep(11, 13), deep(14, 15.5)]
  assert.ok(steps.every((v, i) => !i || v < steps[i - 1]), steps.join()); assert.ok(steps[0] > 5 && steps[0] < 15)
  const sum = (l: typeof all) => l.reduce((n, f) => n + f.mid.z, 0); assert.ok(Math.abs(sum(front) + sum(back)) < 0.1)
})
test('a line of one pixel is one cube thick, and large pictures do not need more cubes', () => {
  const both = art(60, 40, (x, y) => (x < 24 && y > 4 && y < 35 && x > 3) || (x === 42 && y > 4 && y < 35)), p = cubes(solidOf(both, 60, 40, 20)!, 60), most = (f: (v: Vector3) => boolean) => Math.max(...p.filter(f).map(v => v.z))
  assert.ok(most(v => v.x < 0) > 4); assert.ok(Math.abs(most(v => v.x > 6) - 0.5) < 0.01)
  const big = points(solidOf(art(800, 800, (x, y) => Math.hypot(x - 400, y - 400) < 300), 800, 800, 300)!); assert.ok(Math.abs(big.reduce((n, v) => Math.max(n, v.x), 0) - 0.375) < 0.01, 'and keep their size'); assert.ok(big.length < 700000, `${big.length}`)
})
test('a wide sprite keeps every pixel, also lines of one', () => {
  const rgba = art(200, 200, (x, y) => x % 2 === 0 || y === 60); let opaque = 0; for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) opaque++
  assert.equal(faces(solidOf(rgba, 200, 200, 100)!, 200).filter(f => f.out.z === 1).length, opaque)
})
test('the front and back show the plain picture, with no rings, and only the sides get darker, most in their middle', () => {
  const all = faces(solidOf(disc, 40, 40, 15)!, 40), rim = all.filter(f => f.out.x === 1 && f.mid.x > 13.9 && Math.abs(f.mid.y - 20) < 3), at = (z: number) => rim.filter(f => Math.abs(Math.abs(f.mid.z) - z) < 0.1).map(f => f.light), top = Math.max(...rim.map(f => f.mid.z))
  assert.ok(all.filter(f => f.out.z).every(f => f.light === 1)); assert.ok(all.filter(f => !f.out.z && Math.hypot(f.mid.x, f.mid.y - 20) < 10).every(f => f.light === 1), 'nor on the steps')
  assert.ok(top >= 2); assert.ok(Math.max(...at(0)) < 0.1); assert.ok(Math.max(...at(0)) < Math.min(...at(1)))
})
test('each face in front has the colour of its own pixel', () => {
  const g = solidOf(disc, 40, 40, 15)!, uv = g.getAttribute('uv')
  faces(g, 40).forEach((f, i) => { if (f.out.z) assert.ok(Math.abs(uv.getX(i * 4) * 40 - 20 - f.mid.x) < 0.01 && Math.abs(uv.getY(i * 4) * 40 - f.mid.y) < 0.01) })
})
test('a picture with nothing opaque has no figure', () => assert.equal(solidOf(new Uint8ClampedArray(400), 10, 10, 5), null))
test('the colours reach a little over the outline, and nothing is see-through', () => {
  const skin = skinOf(disc, 40, 40), at = (x: number, y: number) => [...skin.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)]
  assert.deepEqual(at(20, 20), [200, 100, 50, 255]); assert.deepEqual(at(3, 20), [200, 100, 50, 255], 'just outside'); assert.deepEqual(at(0, 0), [0, 0, 0, 255])
})
