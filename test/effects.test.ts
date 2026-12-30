import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Scene, Vector3 } from 'three'
import { AURA, AURAS, border, BURNS, BURST, Effects, scatter } from '../client/src/effects.ts'
import type { Card } from '../client/src/cards.ts'
import { options } from '../client/src/options.ts'
import { CARD_H, CARD_W } from '../shared/layout.ts'
import type { CardView } from '../shared/types.ts'

test('the border of a card is walked once around, without leaving it', () => {
  for (let i = 0; i < 40; i++) { const [x, z] = border(i / 40); assert.ok(Math.abs(Math.abs(x) - CARD_W / 2) < 1e-9 || Math.abs(Math.abs(z) - CARD_H / 2) < 1e-9); assert.ok(Math.abs(x) <= CARD_W / 2 + 1e-9 && Math.abs(z) <= CARD_H / 2 + 1e-9) }
  assert.deepEqual(border(0), border(1))
})
test('every burst has particles that end soon, and tuning changes them', () => {
  for (const { look } of Object.values(BURNS)) {
    const all = scatter(look, BURST, [0, 0]); assert.ok(all.length > 5 && all.length < 200)
    for (const p of all) { assert.ok(p.shape >= 0 && p.drag > 0 && p.life > 0 && p.wait + p.life < 3); for (const n of [...p.at, ...p.speed, ...p.size]) assert.ok(Number.isFinite(n)) }
    assert.ok(scatter(look, { ...BURST, amount: 2 }, [0, 0]).length > all.length * 1.8)
  }
})
test('effects come to rest, so that an idle table is not drawn', () => {
  const calm = options.calm; options.calm = false
  const card = { view: { id: 'a', zone: 'table' } as CardView, now: { p: new Vector3(1, 0, 2), q: new Quaternion(), s: 1 }, held: false } as Card, cards = new Map([['a', card]]), e = new Effects(new Scene(), cards), run = (s: number) => { let moving = false; for (let t = 0; t < s; t += 0.05) moving = e.update(0.05); return moving }
  assert.equal(e.update(0.05), false)
  e.burst('a', BURNS.B.look); assert.equal(run(0.5), true); assert.equal(run(4), false)
  e.aura('a', AURAS.fire.look); assert.equal(run(1), true); assert.equal(run(AURA.settle), false)
  e.aura('a', null); assert.equal(e.update(0.05), true); assert.equal(run(1), false)
  options.calm = true; e.burst('a', BURNS.A.look); assert.equal(e.update(0.05), false); options.calm = calm
  e.aura('a', AURAS.plain.look); cards.clear(); e.update(0.05); assert.equal(e.update(0.05), false)
})
