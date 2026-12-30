import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Weakling: mon('[C] Poke: 10 damage.'),
  Ironvine: mon("[C][C][C] Spike Hurl: 80 damage. This attack does 20 damage times the amount of [M] Energy attached to this Pokemon to 1 of your opponent's Benched Pokemon. You can't do more than 100 damage to a Benched Pokemon in this way. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Sludgy: mon('[W][W] Blight Wave: 50x damage. If your opponent\'s Active Pokemon is Poisoned, this attack does 50 damage for each damage counter on that Pokemon.'),
  'Metal Energy': energy, 'Fire Energy': energy, 'Water Energy': energy,
}
/** Ann attacks Bob's Active Pokemon. */
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => duel(t, CARDS, anns, bobs, on, hand)

test('damage to a Benched Pokemon counts the Metal Energy on the attacker and is never more than 100', t => {
  const bench = (on: string[]) => { const g = start(t, ['Ironvine'], ['Plain', 'Weakling'], { a: on }); g.hit(); return g }
  const two = bench(['Metal Energy', 'Metal Energy', 'Fire Energy']); assert.equal(two.harm('Weakling'), 40, 'two Metal Energy make 40'); assert.equal(two.harm('Plain'), 80, 'the Active one gets the printed 80')
  assert.equal(bench(['Metal Energy', 'Metal Energy', 'Metal Energy']).harm('Weakling'), 60, 'three make 60')
  assert.equal(bench(Array(6).fill('Metal Energy')).harm('Weakling'), 100, 'six would be 120, but it stops at 100')
})

test('a Poisoned Active Pokemon takes 50 for each damage counter on it, and nothing changes when it is not Poisoned', t => {
  const g = start(t, ['Sludgy'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); const d = g.card('Plain', 1)!; d.counters.white = 1; d.counters.blue = 1; g.hit()
  assert.equal(g.harm('Plain'), 70, 'the counter already there, 50 for it, and 10 more from the Poison between turns')
  const two = start(t, ['Sludgy'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); two.card('Plain', 1)!.counters.white = 2; two.card('Plain', 1)!.counters.blue = 1; two.hit()
  assert.equal(two.harm('Plain'), 120, 'two counters give 100, and the Poison adds 10')
  const h = start(t, ['Sludgy'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); h.card('Plain', 1)!.counters.white = 2; h.hit()
  assert.equal(h.harm('Plain'), 20, 'not Poisoned: this attack does nothing')
})
