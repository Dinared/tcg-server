import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match } from './duel.ts'

const mon = (Text = '[-] Tap: 10 damage.') => ({ Stage: 'Basic', HP: '120', Type: 'Fire', Text })
const cards = {
  Gust: mon("[-] Breeze: Choose 2 of your opponent's Benched Pokemon. If you do, shuffle all of your opponent's Benched Pokemon that you didn't choose, and all cards attached to those Pokemon, into their deck."),
  Shield: mon("Ability: Shelter. As long as this Pokemon is your Active Pokemon, prevent all effects of your opponent's attacks, except damage, done to each of your Pokemon. (Existing effects are not removed.)"),
  Front: mon(), Mine: mon(), Aspen: mon(), Birch: mon(), Cedar: mon(), Elm: mon(), 'Fire Energy': { Stage: 'Energy' }
}

function setup(t: TestContext, bench: string[], active = 'Front') {
  const g = match(t, cards, ['Gust', 'Mine'], [active, ...bench])
  const { game } = g.room
  const deck = () => g.data.seats[1].piles[game.rules.deck!].map(c => g.data.prints[c.print].name).sort()
  return { ...g, deck }
}

test('the attacker chooses who stays and the rest go into the opposing deck with attachments', t => {
  const g = setup(t, ['Aspen', 'Birch', 'Cedar', 'Elm'])
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: cards['Fire Energy'] }], HAND, 'x')
  g.data.turn.seat = 1
  g.b.do({ do: 'attach', ids: [g.data.seats[1].piles[HAND][0].id], to: g.card('Birch', 1).id })
  assert.equal(g.card('Fire Energy', 1).on, g.card('Birch', 1).id)
  g.data.turn.seat = 0
  g.hit()
  assert.ok(!g.q(g.b))
  const q = g.q()!
  assert.match(q.hint!, /stay on your opponent's Bench/)
  assert.deepEqual(q.cards!.map(c => c.front.name).sort(), ['Aspen', 'Birch', 'Cedar', 'Elm'])
  g.data.effect = JSON.parse(JSON.stringify(g.data.effect))
  g.pick('Cedar')
  assert.ok(g.q())
  g.pick('Cedar', 'Aspen')
  // The next turn starts with a draw from the shuffled deck.
  assert.equal(g.b.hand().length, 1)
  assert.deepEqual([...g.deck(), g.b.hand()[0].front.name].sort(), ['Birch', 'Elm', 'Fire Energy'])
  assert.ok(g.card('Front', 1) && g.card('Aspen', 1) && g.card('Cedar', 1) && g.card('Mine'))
})

test('a short or exactly full selection leaves the Bench untouched without a question', t => {
  for (const bench of [[], ['Aspen'], ['Aspen', 'Birch']]) {
    const g = setup(t, bench)
    g.hit()
    assert.ok(!g.q())
    assert.deepEqual(g.deck(), [])
    for (const name of bench) assert.ok(g.card(name, 1))
  }
})

test('unselected Pokémon protected from attack effects stay in play', t => {
  const g = setup(t, ['Aspen', 'Birch', 'Cedar'], 'Shield')
  g.hit()
  g.pick('Aspen', 'Birch')
  assert.ok(g.card('Cedar', 1))
  assert.deepEqual(g.deck(), [])
})
