import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (name: string, text: string, label = 'Ability', more: Record<string, string> = {}) => mon(`${label}: ${name}. ${text} | [C] Tap: 50 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Next: mon(),
  Fasty: able('Fast Feet', 'This Pokemon can retreat even when it is Asleep or Paralyzed.', 'Poke-Body'),
  Gloomer: able('Head Trip', 'Once during your turn (before your attack), if this Pokemon is on your Bench, you may use this power. One of your Active Pokemon is now Confused.', 'Poke-Power'),
  'Fire Energy': { Stage: 'Energy' },
}
// `turn` holds the Special Condition: 3 is Asleep, 2 is Confused.
const ASLEEP = 3, CONFUSED = 2

const match = (t: TestContext, anns: string[], bobs: string[]) => {
  const g = duel(t, CARDS, anns, bobs, {}, [])
  const use = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a
    v.do({ do: 'ability', id: g.card(name, seat)!.id })
    const q = g.q(v)
    if (q?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: q.step, port: 'power', value: 0 })
  }
  return { ...g, use }
}

test('reading: Fast Feet and Head Trip', () => {
  const fast = readPokemon({ name: 'Fasty', hp: '60', text: CARDS.Fasty.Text })
  assert.deepEqual(fast.filter(r => r.kind !== 'attack'), [{ kind: 'ability', label: 'Poke-Body', name: 'Fast Feet', always: { rule: 'moves anyway', on: { who: 'this' }, what: 'retreat' } }])
})

test('a Pokemon that is Asleep can retreat when Fast Feet is in play, and a plain one cannot', t => {
  const fast = match(t, ['Fasty', 'Other'], ['Other'])
  fast.card('Fasty').turn = ASLEEP
  fast.away(); fast.answer(fast.a)
  assert.equal(fast.slot('Fasty'), 'bench', 'the Asleep Pokemon with Fast Feet retreated')

  const plain = match(t, ['Plain', 'Other'], ['Other'])
  plain.card('Plain').turn = ASLEEP
  plain.away()
  assert.equal(plain.q(plain.a), undefined, 'no retreat is offered')
  assert.equal(plain.slot('Plain'), 'active', 'a plain Asleep Pokemon cannot retreat')
})

test('Head Trip from the Bench confuses your own Active Pokemon, not the opponent, and is not usable when Active', t => {
  const g = match(t, ['Plain', 'Gloomer'], ['Other'])
  g.use('Gloomer')
  assert.equal(g.card('Plain').turn, CONFUSED, 'your Active Pokemon is Confused')
  assert.equal(g.card('Other', 1).turn, 0, 'the opponent Active Pokemon is not affected')
  assert.equal(g.card('Gloomer').turn, 0, 'the Pokemon with the power is not affected')

  const active = match(t, ['Gloomer', 'Plain'], ['Other'])
  active.use('Gloomer')
  assert.equal(active.card('Gloomer').turn, 0, 'the power is not usable while the Pokemon is Active')
  assert.equal(active.q(active.a), undefined, 'no question is asked')
})

test('Head Trip is used once a turn', t => {
  const g = match(t, ['Plain', 'Gloomer'], ['Other'])
  g.use('Gloomer')
  g.card('Plain').turn = 0
  g.use('Gloomer')
  assert.equal(g.card('Plain').turn, 0, 'a second use in the same turn does nothing')
})
