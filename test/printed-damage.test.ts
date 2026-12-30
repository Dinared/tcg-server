import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driven, mon } from './driven.ts'

const match = driven({
  Plain: mon(), Other: mon(), 'Fire Energy': { Stage: 'Energy' }, Weak: mon(undefined, { Weakness: 'Fire x2' }), Smog: mon(undefined, { Weakness: 'Fire x2' }),
  Wave: mon("[C] Wave: 30+ damage. Flip a coin. If heads, this attack does 30 damage plus 10 more damage. If tails, this attack does 30 damage and, if your opponent has any Benched Pokemon, he or she chooses 1 of them and switches it with the Defending Pokemon. (Do the damage before switching the Pokemon.)"),
  Volt: mon('[C] Volt: 40+ damage. Flip a coin. If heads, this attack does 40 damage plus 20 more damage. If tails, this attack does 40 damage and the Defending Pokemon is now Paralyzed.'),
  Dasher: mon("[C] Dash: 10+ damage. Flip a coin. If heads, this attack does 10 damage plus 10 more damage. If tails, this attack does 10 damage. | [C] Focus: During your next turn, this Pokemon's Dash attack's base damage is doubled."),
  Blast: mon('[C] Blast: 20x damage. Does 20 damage times the total number of Smogs and Blasts in play (Apply Weakness and Resistance.). Then, this attack does 20 damage to each Smog and Blast (even your own). Don\'t apply Weakness and Resistance.'),
})

test('damage that is said once more on tails is done before the rest', t => {
  const g = match(t, ['Wave'], ['Plain', 'Other'], { a: ['Fire Energy'], coins: [false] }); g.attack('Wave'); g.settle()
  assert.equal(g.slot('Other', 1), 'active'); assert.equal(g.harm('Plain'), 30); assert.equal(g.harm('Other'), 0)
  const h = match(t, ['Wave'], ['Plain', 'Other'], { a: ['Fire Energy'], coins: [true] }); h.attack('Wave'); h.settle(); assert.equal(h.slot('Plain', 1), 'active'); assert.equal(h.harm('Plain'), 40)
  const i = match(t, ['Volt'], ['Plain'], { a: ['Fire Energy'], coins: [false] }); i.attack('Volt'); assert.equal(i.harm('Plain'), 40); assert.equal(i.card('Plain', 1).turn, 1)
})

test('it does not undo what an earlier attack made of the damage', t => {
  const g = match(t, ['Dasher'], ['Plain'], { a: ['Fire Energy'], coins: [false] }); g.attack('Focus'); g.settle(); if (g.data.turn.seat === 0) g.pass(); g.pass(1); g.attack('Dash'); assert.equal(g.harm('Plain'), 20)
})

test('Weakness counts for the first damage of an attack and not for the second, if it says so', t => {
  const g = match(t, ['Blast'], ['Smog', 'Plain'], { a: ['Fire Energy'] }); g.attack('Blast'); g.settle(); assert.equal(g.harm('Smog'), 100); assert.equal(g.harm('Blast', 0), 20); assert.equal(g.harm('Plain'), 0)
})
