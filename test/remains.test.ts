import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driven, mon } from './driven.ts'

const ASLEEP = 3
const match = driven({
  Plain: mon(), 'Fire Energy': { Stage: 'Energy' },
  Dozer: mon('Ability: Deep Rest. If this Pokemon remains Asleep between turns, remove 2 damage counters from this Pokemon.'),
  Drowser: mon("Ability: Drowse. If this Pokemon remains Asleep between turns, put 6 damage counters on your opponent's Active Pokemon."),
  Sludge: mon('Poke-Body: Cell. If this Pokemon remains affected by any Special Conditions between turns, remove 2 damage counters from this Pokemon.'),
  Dreamer: mon('Poke-Body: Aura. As long as this Pokemon is your Active Pokemon, put 2 damage counters on each Pokemon that remains Asleep between turns.'),
  Gasser: mon('Poke-Body: Leak. As long as this Pokemon is your Active Pokemon, put 1 damage counter on each Pokemon that remains Poisoned between turns.'),
})

test('what remains Asleep between turns is known only after the coin for it', t => {
  for (const wakes of [true, false]) {
    const g = match(t, ['Dozer'], ['Plain'], { coins: [wakes] }), c = g.card('Dozer'); c.turn = ASLEEP; c.counters.white = 5
    g.pass(); assert.equal(c.turn, wakes ? 0 : ASLEEP); assert.equal(g.harm('Dozer', 0), wakes ? 50 : 30)
    const h = match(t, ['Drowser'], ['Plain'], { coins: [wakes] }); h.card('Drowser').turn = ASLEEP; h.pass(); assert.equal(h.harm('Plain'), wakes ? 0 : 60)
    const i = match(t, ['Dreamer'], ['Plain'], { coins: [wakes] }); i.card('Plain', 1).turn = ASLEEP; i.pass(); assert.equal(i.harm('Plain'), wakes ? 0 : 20)
  }
})

test('any Special Condition that is left counts, and one that is over does not', t => {
  const g = match(t, ['Sludge'], ['Plain'], { coins: [true] }), c = g.card('Sludge'); c.turn = ASLEEP; c.counters.white = 5; g.pass(); assert.equal(g.harm('Sludge', 0), 50)
  const h = match(t, ['Sludge'], ['Plain'], { coins: [true] }), d = h.card('Sludge'); d.turn = ASLEEP; d.counters.blue = 1; d.counters.white = 5; h.pass(); assert.equal(h.harm('Sludge', 0), 40, 'awake, but still Poisoned')
  const i = match(t, ['Gasser'], ['Plain']); i.card('Plain', 1).counters.blue = 1; i.pass(); assert.equal(i.harm('Plain'), 20)
})

test('who is Knocked Out by what remains is asked for before the next turn', t => {
  const g = match(t, ['Drowser'], ['Plain', 'Dozer'], { coins: [false] }); g.card('Drowser').turn = ASLEEP; g.card('Plain', 1).counters.white = 15
  const { n } = g.data.turn; g.pass(); assert.equal(g.data.turn.n, n); assert.ok(g.q(g.b)); g.settle(); assert.equal(g.card('Plain', 1), undefined); assert.equal(g.data.turn.n, n + 1)
})
