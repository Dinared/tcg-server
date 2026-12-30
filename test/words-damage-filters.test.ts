import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[-] Tap: 50 damage.', Weakness = '') => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, Weakness })
const before = '(before applying Weakness and Resistance).'
const cards = {
  Scout: mon(`Ability: Focus. Attacks used by this Pokemon do 10 more damage to your opponent's Active Pokemon that has an Ability ${before} | [-] Tap: 50 damage.`),
  Shade: mon(`Ability: Dull. Attacks used by your opponent's Active Pokemon that has a Pokemon Tool attached do 10 less damage ${before}`),
  Bright: mon('Ability: Beam. Once during your turn, you may draw a card.', 'Fire x2'),
  Plain: mon(undefined, 'Fire x2'), Other: mon(), Pin: { Stage: 'Trainer - Pokemon Tool', Text: 'It sits here.' },
  'Fire Energy': { Stage: 'Energy' },
  Caller: mon("[-] Rally: 30x damage. This attack does 30 damage for each of your Pokemon that has ''Wisp'' in its name that has any damage counters on it."),
  'Red Wisp': mon(), 'Blue Wisp': mon(), 'Green Wisp': mon()
}

test('the damage bonus checks the Active defender for an Ability before Weakness', t => {
  for (const defender of ['Bright', 'Plain']) {
    const g = match(t, cards, ['Scout'], [defender, defender === 'Bright' ? 'Plain' : 'Bright'])
    g.hit()
    assert.equal(g.harm(defender), defender === 'Bright' ? 120 : 100)
  }
})

test('a Benched ability reduces damage before Weakness only for an attacker with a Tool', t => {
  for (const attachment of ['Pin', 'Fire Energy']) {
    const g = match(t, cards, ['Other'], ['Plain', 'Shade'], { a: [attachment] })
    g.hit()
    assert.equal(g.harm('Plain'), attachment === 'Pin' ? 80 : 100)
  }
})

test('count damaged allies matching the name once each, regardless of counter count', t => {
  const g = match(t, cards, ['Caller', 'Red Wisp', 'Blue Wisp', 'Other'], ['Green Wisp'])
  g.card('Red Wisp').counters.white = 2
  g.card('Other').counters.white = 1
  g.card('Green Wisp', 1).counters.white = 1
  g.hit()
  assert.equal(g.harm('Green Wisp'), 40)
})
