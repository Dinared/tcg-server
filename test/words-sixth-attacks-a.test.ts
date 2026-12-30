import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Spare: mon(), Other: mon(),
  Hurler: mon("[F][F][F][C] Hurl Dust: 50 damage. If your opponent has any Benched Pokemon, this attack does 30 damage instead of 50 and choose 1 of those Benched Pokemon. This attack does 30 damage to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  'Fighting Energy': energy, 'Lightning Energy': energy, 'Fire Energy': energy,
  Crasher: mon('[C][C][C] Thunder Wave: 40 damage. You may discard all [L] Energy cards attached to this Pokemon. If you do, this attack does 80 damage.'),
  'Ember Titan': mon('[R][R][R][L][L] White-hot Flame: 100 damage. Discard 1 [R] Energy card and 1 [L] Energy card attached to this Pokemon or this attack does nothing. Flip a coin. If tails, this Pokemon does 30 damage to itself.', { HP: '200' }),
  Sparker: mon('[L][L][L] Bolt Crash: 40 damage. You may discard all [L] Energy cards attached to this Pokemon. If you do, this attack does 80 damage.'),
}
/** Ann attacks Bob. `coins` is how the next coins fall. */
type G = ReturnType<typeof duel>
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  return g
}
const energyOn = (g: G, n: string) => g.data.table.filter(c => c.on === g.card(n).id && !c.under).length
/** Uses the attack, and answers the may-question of Ann with `yes`. */
const use = (g: G, yes: boolean) => { g.hit(); const q = g.q(); if (q?.choices?.some(c => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' }) }
const FIGHT = { a: ['Fighting Energy', 'Fighting Energy', 'Fighting Energy', 'Fighting Energy'] }

test('Hurl Dust does 30 to the Defending Pokemon and 30 to a chosen Benched Pokemon, if the opponent has one', t => {
  const g = start(t, ['Hurler'], ['Plain', 'Spare', 'Other'], FIGHT)
  g.hit()
  assert.ok(g.q(), 'Ann is asked which Benched Pokemon to hit'); assert.ok(!g.q(g.b), 'Bob is not asked')
  g.pick('Other')
  assert.equal(g.harm('Plain'), 30, 'the Defending Pokemon takes 30, not 50')
  assert.equal(g.harm('Other'), 30, 'the chosen Benched Pokemon takes 30'); assert.equal(g.harm('Spare'), 0, 'the other one is not hit')
})

test('Hurl Dust does 50 to the Defending Pokemon and asks nothing, if the opponent has no Benched Pokemon', t => {
  const g = start(t, ['Hurler'], ['Plain'], FIGHT); g.hit()
  assert.ok(!g.q(), 'nothing to choose')
  assert.equal(g.harm('Plain'), 50, 'the full 50 damage')
})

const LIGHTNING = { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Lightning Energy'] }

test('Bolt Crash may discard all Lightning Energy for 80 damage, and the Energy goes away', t => {
  const yes = start(t, ['Sparker'], ['Plain'], LIGHTNING); use(yes, true)
  assert.equal(energyOn(yes, 'Sparker'), 0, 'all four Lightning Energy are discarded')
  assert.equal(yes.harm('Plain'), 80, 'and the attack does 80 damage')
  const no = start(t, ['Sparker'], ['Plain'], LIGHTNING); use(no, false)
  assert.equal(energyOn(no, 'Sparker'), 4, 'nothing is discarded when Ann says no')
  assert.equal(no.harm('Plain'), 40, 'so the damage is the printed 40')
})

test('Bolt Crash discards only the Lightning Energy, and keeps the other kinds', t => {
  const g = start(t, ['Sparker'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Fire Energy', 'Fire Energy'] }); use(g, true)
  assert.equal(energyOn(g, 'Sparker'), 2, 'the two Fire Energy stay attached'); assert.equal(g.harm('Plain'), 80)
})

test('the may of the discard-for-damage attack does nothing when there is no Lightning Energy, so the damage stays 40', t => {
  const g = start(t, ['Crasher'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }); use(g, true)
  assert.equal(energyOn(g, 'Crasher'), 3, 'the Fire Energy stay attached'); assert.equal(g.harm('Plain'), 40, 'and the damage is the printed 40')
})

const TITAN = { a: ['Fire Energy', 'Fire Energy', 'Fire Energy', 'Lightning Energy', 'Lightning Energy'] }
/** Ann picks the first card offered, each time she is asked which Energy to discard. */
const pickFirst = (g: G) => { for (let i = 0; i < 2 && g.q()?.cards; i++) { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(x => x.ok)!.id] }) } }

test('White-hot Flame discards one Fire and one Lightning Energy, and on tails the attacker takes 30 damage', t => {
  const tails = start(t, ['Ember Titan'], ['Plain'], TITAN, [false]); tails.hit(); pickFirst(tails)
  assert.equal(energyOn(tails, 'Ember Titan'), 3, 'one Fire and one Lightning discarded, three left'); assert.equal(tails.harm('Plain'), 100, 'the attack hits for 100')
  assert.equal(tails.harm('Ember Titan', 0), 30, 'tails: 30 damage to itself')
  const heads = start(t, ['Ember Titan'], ['Plain'], TITAN, [true]); heads.hit(); pickFirst(heads)
  assert.equal(heads.harm('Ember Titan', 0), 0, 'heads: no damage to itself')
})
