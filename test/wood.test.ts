import assert from 'node:assert/strict'
import test from 'node:test'
import { type Mesh, Scene, Texture } from 'three'
import { table, TOP } from '../client/src/models.ts'
import { seats } from '../shared/layout.ts'
import { models } from './models.ts'

// The client paints a few pictures as it loads; here nobody looks at them.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { Figures } = await import('../client/src/figures.ts'), { setGrain, wood } = await import('../client/src/wood.ts')
await models()

test('the grain of the wood goes on over all pieces of the table top', () => {
  for (const [w, d] of [[8, 8.2], [33, 8.2]]) {
    const { position: p, normal: n, uv } = table(w, d, 1).wood.attributes; let seen = 0
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - TOP) < 1e-4 && n.getY(i) > 0.999) { seen++; assert.ok(Math.hypot(uv.getX(i) - p.getZ(i) / 4, uv.getY(i) - p.getX(i) / 4) < 1e-3, `at ${p.getX(i)} ${p.getZ(i)}`) }
    assert.ok(seen > 100)
  }
})

test('chairs share the wood of the table, and keep it when a player leaves', () => {
  const picture = new Texture(); setGrain(picture); let gone = 0; for (const o of [picture, wood]) o.addEventListener('dispose', () => gone++)
  const f = new Figures(new Scene(), seats(2)), bob = [{ seat: 1, label: 'Bob', color: '#112233', look: '', pic: null }]
  f.seat(bob); const frames: Mesh[] = []; for (const r of f.roots) r.traverse(o => { if ((o as Mesh).material === wood) frames.push(o as Mesh) })
  assert.equal(frames.length, 1); assert.equal(wood.map, picture); assert.ok(frames[0].geometry.attributes.uv, 'it knows where the picture goes')
  f.seat([]); assert.equal(f.roots.length, 0); assert.equal(gone, 0)
})
