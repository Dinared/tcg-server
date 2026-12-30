import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Frost: mon('[W][W][C] Ice Bind: 70 damage. If your opponent doesn\'t discard a card from his or her hand, the Defending Pokemon is now Paralyzed.'),
  Repel: mon("[C][C] Repulsion: Flip a coin. If heads, your opponent returns the Defending Pokemon and all cards attached to it to his or her hand. (If your opponent doesn't have any Benched Pokemon or other Active Pokemon, this attack does nothing.)"),
  Blaze: mon("[R][R][R][C] Burn: 120 damage. Flip a coin. If heads, discard 2 Energy cards attached to Blaze. If tails, discard 4 Energy cards attached to Blaze. (If you can't, this attack does nothing.)", { HP: '200' }),
  'Fire Energy': energy, 'Water Energy': energy, Spare: mon(),
}
/** Ann attacks Bob. `coins` is how the next coins fall. */
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  return g
}
type G = ReturnType<typeof duel>
const add = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
const FIRE = { a: ['Fire Energy', 'Fire Energy'] }
const ICE = { a: ['Water Energy', 'Water Energy', 'Fire Energy'] }
const energyOn = (g: G, n: string) => g.data.table.filter(c => c.on === g.card(n).id && !c.under).length
const harm = (g: G) => (g.card('Plain', 1).counters.white ?? 0) * 10
const paralyzed = (g: G) => /Plain is now Paralyzed/.test(g.lines(g.a).join('\n'))

test('Ice Bind paralyzes only when the opponent does not discard from the hand', t => {
  const none = start(t, ['Frost'], ['Plain'], ICE); none.hit(); assert.equal(none.q(none.b)?.choices.length, 2, 'Bob is asked')
  none.answer(none.b, 1); assert.ok(paralyzed(none), 'declined, so paralyzed')
  const declines = start(t, ['Frost'], ['Plain'], ICE); add(declines, 1, HAND, ['Spare']); declines.hit()
  declines.answer(declines.b, 1); assert.equal(declines.b.hand().length, 1, 'nothing discarded'); assert.ok(paralyzed(declines))
  const pays = start(t, ['Frost'], ['Plain'], ICE); add(pays, 1, HAND, ['Spare']); pays.hit(); pays.answer(pays.b, 0)
  assert.equal(pays.b.hand().length, 0, 'Bob discarded the card')
  assert.ok(!paralyzed(pays), 'discarded, so not paralyzed')
})

test('a coin that comes up heads returns the Defending Pokemon to the hand, if there is a Benched one', t => {
  const heads = start(t, ['Repel'], ['Plain', 'Spare'], FIRE, [true]); heads.hit(); assert.equal(heads.b.hand().length, 1, 'Plain went back to Bob\'s hand')
  const tails = start(t, ['Repel'], ['Plain', 'Spare'], FIRE, [false]); tails.hit(); assert.equal(tails.b.hand().length, 0, 'tails: Plain stays in play')
  const alone = start(t, ['Repel'], ['Plain'], FIRE, [true]); alone.hit(); assert.equal(alone.b.hand().length, 0, 'no Benched Pokemon: nothing happens')
})

