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

test('the attack keeps its damage and the coin decides the added damage and the condition', t => {
  for (const [heads, damage, paralyzed] of [[true, 30, false], [false, 20, true]] as const) {
    const g = match(t, cards, ['Sting'], ['Plain'], { a: ['Fire Energy'] })
    g.room.game.coin = () => heads
    g.hit()
    assert.equal(g.harm('Plain'), damage)
    assert.equal(/is now Paralyzed/.test(g.lines(g.a).join(' ')), paralyzed)
  }
})

