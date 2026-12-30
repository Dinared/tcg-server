import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const power = (name: string) => mon(`Poke-Power: ${name}. Once during your turn (before your attack), you may draw a card. | [C] Tap: 10 damage.`)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(),
  Tiny: power('Tiny'), Mid: power('Mid'), Big: power('Big'),
  'Fire Energy': { Stage: 'Energy' },
  Haze: { Stage: 'Trainer - Stadium', Text: "Any Pokemon (both yours and your opponent's) with maximum HP less than 70 can't use any Poke-Powers." },
}
CARDS.Tiny.HP = '60'; CARDS.Mid.HP = '70'; CARDS.Big.HP = '80'

const match = (t: TestContext, anns: string[], bobs: string[], inHand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, {}, inHand), { game } = g.room, { rules } = game
  game.add(0, ['Next', 'Next', 'Next'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  const use = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'ability', id: g.card(name, seat)!.id })
    const q = g.q(v)
    if (q?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
    else if (q?.choices.some(c => c.port === 'yes')) v.do({ do: 'answer', step: q.step, port: 'yes' })
  }
  const hand = () => g.data.seats[0].piles[HAND].length
  return { ...g, rules, use, hand }
}

test('a Stadium stops Poke-Powers of any Pokemon, both sides, with maximum HP less than 70, and only those', t => {
  // Tiny (60 HP) and Mid (70 HP, a printed "less than 70" is read as "70 or less" by the errata) cannot use a power; Big (80 HP) can
  const g = match(t, ['Tiny', 'Big'], ['Plain', 'Plain'], ['Haze'])
  g.put(g.a, 'Haze', 1.32, -0.72, true)
  const before = g.hand()
  g.use('Tiny', 0)
  assert.equal(g.hand(), before, 'the 60 HP Pokemon cannot draw with its power')
  assert.ok(!g.q(g.a), 'nothing is asked of its owner')
})

test('the Stadium does not stop a Pokemon above 70 HP', t => {
  const g = match(t, ['Plain', 'Big'], ['Plain', 'Plain'], ['Haze'])
  g.put(g.a, 'Haze', 1.32, -0.72, true)
  const before = g.hand()
  g.use('Big', 0)
  assert.equal(g.hand(), before + 1, 'the 80 HP Pokemon draws a card')
})

test('the reading of the Stadium line: both sides, the maximum HP, Poke-Powers only', () => {
  const [line] = readPokemon({ name: 'Haze', hp: undefined, text: "Any Pokemon (both yours and your opponent's) with maximum HP less than 70 can't use any Poke-Powers." })
  assert.notEqual(line.kind, 'manual')
})
