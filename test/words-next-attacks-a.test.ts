import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Other: mon(undefined, { Weakness: 'Fire x2' }),
  'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  Lodestar: mon('[C] Lodestar: 40+ damage. You may do 40 damage plus 10 more damage for each [L] Energy attached to this Pokemon. If you do, this Pokemon does 10 damage to itself.'),
  'Charm Tool': { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to has more HP.' },
  Minus: mon('[C] Minus: 10 damage. Flip a coin. If heads, choose 1 Energy attached to the Defending Pokemon. Your opponent returns that card to his or her hand.'),
  Grab: mon("[C] Grab: Choose a Trainer card attached to 1 of your opponent's Pokemon. Your opponent shuffles that card into his or her deck."),
  Sting: mon('[C] Sting: 20+ damage. Flip a coin. If heads, this attack does 20 damage plus 10 more damage. If tails, this attack does damage and the Defending Pokemon is now Paralyzed.'),
  Dart: mon("[C] Dart: 10 damage. Choose an Energy card attached to the Defending Pokemon. Your opponent returns that card to their hand."),
}

test('a coin that shows heads returns the chosen Energy of the Defending Pokemon to its player hand', t => {
  for (const [heads, returned] of [[true, 1], [false, 0]] as const) {
    const g = match(t, cards, ['Minus'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] })
    g.room.game.coin = () => heads
    g.hit(); if (g.q()) g.answer(g.a)
    assert.equal(g.b.hand().filter(c => c.front.name === 'Water Energy').length, returned)
    assert.equal(g.harm('Plain'), 10)
  }
})

test('an attack can choose an energy of the Defending Pokemon and return it to its player hand', t => {
  const g = match(t, cards, ['Dart'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] })
  g.hit(); if (g.q()) g.answer(g.a)
  assert.equal(g.b.hand().filter(c => c.front.name === 'Water Energy').length, 1)
  assert.equal(g.harm('Plain'), 10)
})

test('an attack can shuffle a chosen Trainer card of the opponent into its deck', t => {
  const g = match(t, cards, ['Grab'], ['Plain'], { a: ['Fire Energy'], b: ['Charm Tool'] })
  g.hit(); if (g.q()) g.pick('Plain')
  assert.match(g.lines(g.b).join(' '), /moves Charm Tool to the top of their Deck/)
})

