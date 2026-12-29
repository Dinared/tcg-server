import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Furnace: mon('[C] Blaze: 30 damage. Discard 2 [R] Energy attached to this Pokemon.'),
  Helper: mon("Poke-Power: Heat Wave. Once at the end of your turn, if this Pokemon is on your Bench, you may use this power. If you discarded basic Energy cards attached to your Fire or Metal Active Pokemon by using that Pokemon's attack this turn, attach up to 2 of those Energy cards to that Pokemon. | [C] Tap: 50 damage."),
  Plain: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, on: string[], hand: string[] = []) => duel(t, CARDS, ['Furnace', 'Helper'], ['Plain'], { a: on }, hand)
const attack = (g: ReturnType<typeof match>) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); assert.ok(q); const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith('Blaze')); assert.ok(c); g.a.do({ do: 'answer', step: q.step, port: 'attack', value: c.value }) }
const attached = (g: ReturnType<typeof match>, name = 'Furnace') => g.data.table.filter(c => c.on === g.card(name).id).length

test('cards discarded from a Pokemon by its attack are attached again at the end of the turn', t => {
  const g = match(t, ['Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy']); attack(g); g.pick('Fire Energy', 'Fire Energy'); assert.equal(g.harm('Plain'), 30); assert.equal(attached(g), 2)
  g.a.do({ do: 'turnto', by: 1 })
  const use = g.q(g.a); assert.ok(use); g.answer(g.a)
  const choose = g.q(g.a); assert.ok(choose?.cards); g.pick('Fire Energy', 'Fire Energy')
  assert.equal(attached(g), 4)
  assert.deepEqual(g.data.seats[0].piles[g.room.game.rules.discard!].map(c => g.data.prints[c.print].name), [])
})

test('no card is attached again when the attack did not discard a matching card', t => {
  const g = match(t, ['Water Energy', 'Water Energy', 'Water Energy']); attack(g)
  assert.equal(g.harm('Plain'), 30)
  g.a.do({ do: 'turnto', by: 1 }); for (let i = 0; g.q(g.a) && i < 3; i++) g.answer(g.a)
  assert.equal(attached(g), 3)
})
