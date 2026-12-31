import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const ATTACK = 'Discard all [R] Energy cards attached to this Pokemon. If all Energy cards attached to this Pokemon provide 2 [R] Energy, discard all of them. This attack does 20 damage plus 20 more damage for each [R] Energy discarded in this way.'
const CARDS: Record<string, Record<string, string>> = {
  Blaze: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: `[R] Roaring: 20+ damage. ${ATTACK}` },
  Foe: { Stage: 'Basic', HP: '200', Type: 'Water', Text: '[C] Tap: 10 damage.' },
  'Fire Energy': { Stage: 'Energy' },
  'Double Fire Energy': { Stage: 'Energy - Special', Text: 'This card provides 2 [R] Energy.' },
}
const match = (t: TestContext, energy: string[]) => {
  const g = duel(t, CARDS, ['Blaze'], ['Foe'], { a: energy }), { game } = g.room
  const gone = () => game.data.seats[0].piles[game.rules.discard!].map(c => g.data.prints[c.print].name)
  return { ...g, gone }
}
const strike = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q()!, c = q.choices.find(c => c.port === 'attack')!
  g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}

test('each discarded Energy counts by the units it provides', t => {
  const g = match(t, ['Fire Energy']); strike(g)
  assert.equal(g.harm('Foe'), 40, '20 plus 20 for one Fire unit'); assert.deepEqual(g.gone(), ['Fire Energy'])
  const h = match(t, ['Double Fire Energy']); strike(h)
  assert.equal(h.harm('Foe'), 60, 'the Special Energy is two Fire units'); assert.deepEqual(h.gone(), ['Double Fire Energy'])
  const i = match(t, ['Fire Energy', 'Double Fire Energy']); strike(i)
  assert.equal(i.harm('Foe'), 80, 'three Fire units in all'); assert.deepEqual(i.gone().toSorted(), ['Double Fire Energy', 'Fire Energy'])
})
