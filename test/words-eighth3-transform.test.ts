import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const UnownPower = (name: string, attack: string, power: string) => mon(`Pokemon Power: ${name}. Whenever 1 of your Pokemon with Unown in its name uses its ${attack} attack, flip a coin until you get tails. That attack does 10 more damage for each heads. If you have more than 1 ${'this Pokemon'} in play, use only 1 [${name}] each turn. | [P] ${attack}: 10 damage.`, { Type: 'Psychic' })
const CARDS: Record<string, Record<string, string>> = {
  'Unown Zed': UnownPower('XXXXX', 'Hidden Power', 'XXXXX'),
  'Unown Kay': mon('Ability: Double. This Pokemon may attack twice a turn. (If the first attack Knocks Out your opponent\'s Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.) | [P] Hidden Power: 10 damage.', { Type: 'Psychic' }),
  'Unown Nope': mon('[P] Hidden Power: 10 damage. | [P] Other: 10 damage.', { Type: 'Psychic' }),
  Plain: mon('[P] Hidden Power: 10 damage.', { Type: 'Psychic' }),
  Other: mon('[P] Tap: 10 damage.'),
  'Psychic Energy': energy,
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room
  for (const seat of [0, 1]) game.add(seat, Array.from({ length: 10 }, () => ({ plugin: 'pokemon', name: 'Other', set: '', faces: ['x'], fields: CARDS.Other })), game.rules.deck, 'x')
  let flips = 0, coin: boolean[] = []
  game.coin = () => (flips++, coin.length ? coin.shift()! : false)
  const q = () => g.q()
  const strike = (name?: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    for (let i = 0; i < 8 && q(); i++) {
      const question = q()!, c = question.choices.find(c => c.port === 'attack' && (!name || c.label.startsWith(name))) ?? question.choices.find(c => c.port === 'attack') ?? question.choices[0]
      assert.ok(c, 'a choice is offered'); g.a.do({ do: 'answer', step: question.step, port: c.port, value: c.value })
    }
  }
  return { ...g, game, coin: (l: boolean[]) => { coin = [...l]; flips = 0 }, flips: () => flips, strike }
}

test('an Unown power flips until tails and adds 10 for each heads to Hidden Power, only for Unown', t => {
  const g = match(t, ['Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); g.coin([true, true, false]); g.strike(); assert.equal(g.harm('Plain'), 30, '10 plus 20 for two heads'); assert.equal(g.flips(), 3)
  const h = match(t, ['Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); h.coin([false]); h.strike(); assert.equal(h.harm('Plain'), 10, 'tails at once adds nothing')
  const i = match(t, ['Unown Nope', 'Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); i.coin([true, false]); i.strike('Other'); assert.equal(i.harm('Plain'), 10, 'another attack gets nothing'); assert.equal(i.flips(), 0, 'and no coins are flipped')
  const j = match(t, ['Plain', 'Unown Zed'], ['Other'], { a: ['Psychic Energy'] }); j.coin([true, false]); j.strike('Hidden Power'); assert.equal(j.harm('Other'), 10, 'a Pokemon without Unown in its name gets nothing'); assert.equal(j.flips(), 0)
})

test('two copies flip once and the power is used only once in a turn', t => {
  const g = match(t, ['Unown Kay', 'Unown Zed', 'Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); g.coin([true, true, false])
  g.strike(); assert.equal(g.harm('Plain'), 30, 'one copy adds, not one for each'); assert.equal(g.flips(), 3, 'only one copy flips its coins')
  g.coin([true, true, true, false]); g.strike(); assert.equal(g.harm('Plain'), 40, 'the second Hidden Power in the same turn gets no more damage'); assert.equal(g.flips(), 0, 'and flips no coins')
  const h = match(t, ['Unown Zed'], ['Plain'], { a: ['Psychic Energy'] }); h.coin([true, false]); h.strike(); assert.equal(h.harm('Plain'), 20)
  h.b.do({ do: 'turnto', by: 1 }); assert.equal(h.data.turn.seat, 0); h.coin([true, true, false]); h.strike(); assert.equal(h.harm('Plain'), 50, 'in the next turn it works again')
})
