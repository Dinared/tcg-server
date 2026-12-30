import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[-] Tap: 10 damage.', Stage = 'Basic') => ({ Stage, HP: '120', Type: 'Fire', Text })
const cards = {
  Mist: mon('Ability: Fresh Start. Once during your first turn, if this Pokemon is in the Active Spot, you may search your deck and choose a Basic Pokemon you find there, except any Mist. If you do, discard this Pokemon and all attached cards, and put the chosen Pokemon in its place. Then, shuffle your deck.'),
  Seed: mon(), Leaf: mon(undefined, 'Stage 1 - Seed'), Plain: mon(), Bud: mon(), 'Fire Energy': { Stage: 'Energy' }
}

function setup(t: TestContext, team = ['Mist', 'Bud'], turn = 1) {
  const g = match(t, cards, team, ['Plain'], { a: ['Fire Energy'] })
  const game = g.room.game
  g.data.turn.n = turn
  const old = g.card('Mist')
  old.counters.white = 3
  game.add(0, (['Mist', 'Leaf', 'Seed'] as const).map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), game.rules.deck, 'x')
  const use = () => g.a.do({ do: 'ability', id: old.id })
  const answer = (port: 'power' | 'no') => {
    const q = g.q()!, choice = q.choices.find(c => c.port === port)!
    g.a.do({ do: 'answer', step: q.step, port, value: choice.value })
  }
  const discarded = () => g.data.seats[0].piles[game.rules.discard!].map(c => g.data.prints[c.print].name).sort()
  use()
  const shuffled = () => g.a.states().some(s => s.shuffled === '0/' + game.rules.deck)
  return { ...g, old, answer, discarded, use, shuffled }
}

test('only the player searching sees the deck and the replacement starts fresh', t => {
  const g = setup(t)
  g.answer('power')
  assert.ok(!g.q(g.b))
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Seed'])
  g.data.effect = JSON.parse(JSON.stringify(g.data.effect))
  g.pick('Seed')
  assert.ok(g.shuffled())
  assert.equal(g.slot('Seed'), 'active')
  assert.equal(g.slot('Bud'), 'bench')
  assert.equal(g.harm('Seed', 0), 0)
  assert.deepEqual(g.discarded(), ['Fire Energy', 'Mist'])
  assert.ok(!g.q())
})

test('a failed search leaves the original card and its attachments in play', t => {
  const g = setup(t, ['Mist'])
  g.answer('power')
  g.pick()
  assert.ok(g.shuffled())
  assert.equal(g.slot('Mist'), 'active')
  assert.equal(g.harm('Mist', 0), 30)
  assert.equal(g.card('Fire Energy').on, g.old.id)
  assert.deepEqual(g.discarded(), [])
  assert.ok(!g.q())
})

test('the ability is unavailable on the Bench or after the first turn', t => {
  assert.ok(!setup(t, ['Bud', 'Mist']).q())
  assert.ok(!setup(t, ['Mist'], 3).q())
})

test('declining leaves the deck alone and only an accepted search spends the use', t => {
  const g = setup(t)
  g.answer('no')
  assert.ok(!g.shuffled())
  assert.equal(g.slot('Mist'), 'active')
  g.use()
  g.answer('power')
  g.pick()
  g.use()
  assert.ok(!g.q())
})

test('the only Pokémon in play can be replaced without a loss or promotion', t => {
  const g = setup(t, ['Mist'])
  g.answer('power')
  g.pick('Seed')
  assert.equal(g.slot('Seed'), 'active')
  assert.ok(!g.q())
  assert.ok(!g.lines(g.a).some(l => /wins/.test(String(l))))
})
