import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const POWER = 'Pokemon Power: Quicken. Once during your turn (before your attack), you may flip a coin. If heads, prevent all effects of attacks, including damage, done to any of your Pokemon with Unown in its name during your opponent\'s next turn. If you have more than 1 Unown Dee in play, use only 1 [Quicken] each turn. This power can be used even if Unown Dee is Asleep, Confused, or Paralyzed.'
const CARDS: Record<string, Record<string, string>> = {
  'Unown Dee': mon(POWER + ' | [C] Tap: 10 damage.'),
  'Unown Two': mon('[C] Tap: 10 damage.'),
  Plain: mon('[C] Tap: 10 damage.'),
  Sweeper: mon("[C] Sweep: This attack does 10 damage to each of your opponent's Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  'Fire Energy': energy,
}
const on = { a: ['Fire Energy'], b: ['Fire Energy'] }
const use = (g: ReturnType<typeof match>, id: string) => {
  g.a.do({ do: 'ability', id }); const q = g.q(), c = q?.choices.find(c => c.port === 'power')
  if (c) g.a.do({ do: 'answer', step: q!.step, port: 'power', value: c.value })
  return !!c
}
const match = (t: TestContext, anns: string[], bobs: string[]) => duel(t, CARDS, anns, bobs, on)
const bobHits = (g: ReturnType<typeof match>) => { g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); for (let i = 0; i < 9 && (g.q() || g.q(g.b)); i++) g.answer(g.q() ? g.a : g.b) }

test('the power protects every Unown-named Pokemon of its player, and no others', t => {
  const g = match(t, ['Unown Dee', 'Unown Two', 'Plain'], ['Sweeper']); g.room.game.coin = () => true
  assert.ok(use(g, g.card('Unown Dee')!.id), 'the power is offered')
  bobHits(g)
  assert.equal(g.harm('Unown Dee', 0), 0, 'the Active Unown takes no damage')
  assert.equal(g.harm('Unown Two', 0), 0, 'a Benched Unown is protected too')
  assert.equal(g.harm('Plain', 0), 10, 'a Pokemon without Unown in its name is not protected')
})

test('only one copy can use the power in a turn, and it can be used again the next turn', t => {
  const g = match(t, ['Unown Dee', 'Unown Dee'], ['Plain']); g.room.game.coin = () => true
  const [first, second] = g.data.table.filter(c => c.holder === 0 && g.data.prints[c.print].name === 'Unown Dee')
  assert.ok(use(g, first.id), 'the first copy is offered the power')
  assert.equal(use(g, second.id), false, 'the second copy is not offered it in the same turn')
  assert.match(g.notices(g.a).at(-1)!, /has been used this turn/)
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 })
  assert.ok(use(g, second.id), 'the next turn it is offered again')
})
