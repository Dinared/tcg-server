import assert from 'node:assert/strict'
import test from 'node:test'
import { table, TOP } from '../client/src/models.ts'
import { models } from './models.ts'

test('the grain of the wood goes on over all pieces of the table top', async () => {
  await models(); for (const [w, d] of [[8, 8.2], [33, 8.2]]) {
    const { position: p, normal: n, uv } = table(w, d, 1).wood.attributes; let seen = 0
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - TOP) < 1e-4 && n.getY(i) > 0.999) { seen++; assert.ok(Math.hypot(uv.getX(i) - p.getZ(i) / 4, uv.getY(i) - p.getX(i) / 4) < 1e-3, `at ${p.getX(i)} ${p.getZ(i)}`) }
    assert.ok(seen > 100)
  }
})
