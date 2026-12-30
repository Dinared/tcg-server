import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { kindOf } from '../shared/ours.ts'
import { HAND } from '../shared/zones.ts'
import { match } from './duel.ts'

const mon = (Stage: string, Text = '[-] Tap: 10 damage.') => ({ Stage, Text, Type: 'Fire', HP: '100' })
const cards = {
  Hush: { Stage: 'Trainer - Supporter', Text: "Until the end of your opponent's next turn, each Pokemon in play, in each player's hand, and in each player's discard pile has no Abilities. (This includes cards that come into play on that turn.)" },
  'Fluff ex': mon('Basic (ex)', "Ability: Branch. This Pokemon can evolve into any Pokemon ex that evolves from Fluff if you play it from your hand onto this Pokemon. (This Pokemon can't evolve during your first turn or the turn you play it.)"),
  Plain: mon('Basic'), 'Tuft ex': mon('Stage 1 (ex) - Fluff'), Tuft: mon('Stage 1 - Fluff'), 'Bud ex': mon('Stage 1 (ex) - Seed')
}
function setup(t: TestContext, next = 'Tuft ex') {
  const g = match(t, cards, ['Plain', 'Fluff ex'], ['Plain'], {}, [next])
  const host = g.card('Fluff ex'), held = g.a.hand()[0]
  const game = g.room.game
  const view = (seat: number) => game.view(seat, p => ({ url: '', name: p.name, text: '', ...kindOf(game.rules.ours!, p.fields) })).zones['0/' + HAND]
  const hand = view(0)
  assert.ok(Array.isArray(hand))
  return { ...g, host, held, view, front: hand[0]!.front, grow: () => g.a.do({ do: 'evolve', id: held.id, on: host.id }) }
}

test('a matching evolution in hand offers the extra host and evolves on it', t => {
  const g = setup(t)
  assert.equal(g.view(1), 1)
  assert.deepEqual(g.front.extraHosts, [g.host.id])
  assert.ok(g.room.game.playable(0)[g.held.id])
  g.grow()
  assert.equal(g.host.on, g.card('Tuft ex').id)
})

test('both the printed predecessor and the evolution kind must match', t => {
  for (const next of ['Tuft', 'Bud ex']) {
    const g = setup(t, next)
    assert.equal(g.front.extraHosts, undefined)
    g.grow()
    assert.ok(!g.card(next))
  }
})

test('an extra host does not grant early evolution', t => {
  for (const first of [true, false]) {
    const g = setup(t)
    if (first) g.data.turn.n = 1
    else g.host.since = g.data.turn.n
    g.grow()
    assert.ok(!g.card('Tuft ex'))
  }
})

test('suppressing the ability removes the extra match', t => {
  const g = match(t, cards, ['Fluff ex'], ['Plain'], {}, ['Tuft ex', 'Hush'])
  g.put(g.a, 'Hush', 1.32, -0.72, true)
  const id = g.a.hand().find(c => c.front.name === 'Tuft ex')!.id
  g.a.do({ do: 'evolve', id, on: g.card('Fluff ex').id })
  assert.ok(!g.card('Tuft ex'))
})
