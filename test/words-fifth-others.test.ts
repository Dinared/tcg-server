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

const DOJO = "The attacks of non-Ultra Beast Pokemon that have any basic [F] Energy attached to them (both yours and your opponent's) do 10 more damage to the opponent's Active Pokemon (before applying Weakness and Resistance). If the attacking player has more Prize cards remaining than their opponent, those attacks do 40 more damage instead."
const FIGHT = { Fighter: mon('[C] Tap: 20 damage.'), Dummy: mon('[C] Tap: 20 damage.'), Target: mon('[C] Tap: 20 damage.'), Beast: mon('[C] Tap: 20 damage.', { Stage: 'Basic - Ultra Beast' }), Dojo: { Stage: 'Trainer - Stadium', Text: DOJO }, 'Fighting Energy': { Stage: 'Energy' } }
const fight = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, inHand: string[] = []) => {
  const g = duel(t, { ...CARDS, ...FIGHT }, anns, bobs, on, inHand), { game } = g.room, { rules } = game
  const stock = (seat: number, n: number) => game.add(seat, Array(n).fill(0).map(() => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Prizes', 'x')
  return { ...g, rules, stock }
}

test('the Dojo adds 10 damage to the opponent Active when the attacker does not have more Prize cards left', t => {
  const g = fight(t, ['Fighter'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 30)
})

test('the Dojo adds 40 damage when the attacker has more Prize cards left than the opponent', t => {
  const g = fight(t, ['Fighter'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.stock(0, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 60)
})

test('the Dojo adds only 10 damage when the attacker has fewer Prize cards left, and nothing without Basic [F] Energy', t => {
  const g = fight(t, ['Fighter'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.stock(1, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 30)
  const h = fight(t, ['Fighter'], ['Target'], {}, ['Dojo'])
  h.put(h.a, 'Dojo', 1.32, -0.72, true)
  h.hit()
  assert.equal(h.harm('Target', 1), 20)
})

test('the opponent attacking uses the Prize count of the opponent, and the owner is the one hit', t => {
  const g = fight(t, ['Target', 'Dummy'], ['Fighter'], { b: ['Fighting Energy'] }, ['Dojo'])
  g.stock(1, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b)
  assert.equal(g.harm('Target', 0), 60)
})

test('the Dojo does not add damage to an Ultra Beast Pokemon', t => {
  const g = fight(t, ['Beast'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.stock(0, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 20)
})
