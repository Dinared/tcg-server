import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Sprout: mon(), Stem: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Sprout' }), Bloom: mon('[C] Tap: 10 damage.', { Stage: 'Stage 2 - Stem' }), Bud: mon('[C] Tap: 10 damage.', { Stage: 'Baby - Sprout' }), Other: mon(),
  Kit: { Stage: 'Trainer - Item', Text: 'Flip a coin for 1 or 2 of your non-Baby Pokemon that can evolve. For each heads, search your deck for a later-Stage card that matches that Pokemon. Then put that card into your hand. Shuffle your deck afterward.' },
}
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, {}, hand), { game } = g.room
  const deck = (names: string[], seat = 0) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  let flips = 0, coins: boolean[] = []
  game.coin = () => (flips++, coins.length ? coins.shift()! : false)
  return { ...g, deck, hand: (seat = 0) => pile(HAND, seat), inDeck: (seat = 0) => pile(game.rules.deck!, seat), gone: (seat = 0) => pile(game.rules.discard!, seat), play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), coin: (l: boolean[]) => { coins = [...l]; flips = 0 }, flips: () => flips }
}

test('a coin is flipped for each chosen Pokemon that can evolve, and a heads finds its later stage', t => {
  const g = match(t, ['Sprout', 'Stem', 'Bloom', 'Bud'], ['Other'], ['Kit']); g.deck(['Stem', 'Bloom', 'Other']); g.play('Kit')
  const choose = g.q()!
  assert.deepEqual(choose.cards!.map(c => c.front.name).toSorted(), ['Sprout', 'Stem'], 'only non-Baby Pokemon that can evolve are offered')
  assert.equal(choose.least, 1); assert.equal(choose.most, 2)
  g.coin([true, true]); g.pick('Sprout', 'Stem')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Stem'], 'the later stage of Sprout')
  g.pick('Stem')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Bloom'], 'the later stage of Stem')
  g.pick('Bloom')
  assert.equal(g.flips(), 2, 'one coin for each of the two chosen Pokemon')
  assert.deepEqual(g.hand().toSorted(), ['Bloom', 'Stem'].toSorted(), 'the searched cards are in the hand')
  assert.ok(g.gone().includes('Kit'), 'the Item goes to the discard pile')
  assert.deepEqual(g.inDeck().toSorted(), ['Other'], 'the deck keeps what was not taken')
})

test('a tails finds nothing, and only one Pokemon may be chosen', t => {
  const g = match(t, ['Sprout', 'Stem'], ['Other'], ['Kit']); g.deck(['Stem', 'Bloom']); g.play('Kit'); g.coin([false, true]); g.pick('Sprout', 'Stem')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Bloom'], 'only the heads of the second coin searches')
  g.pick('Bloom'); assert.deepEqual(g.hand(), ['Bloom']); assert.equal(g.flips(), 2)
  const h = match(t, ['Sprout', 'Stem'], ['Other'], ['Kit']); h.deck(['Stem', 'Bloom']); h.play('Kit'); h.coin([true]); h.pick('Sprout')
  assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Stem']); h.pick('Stem'); assert.deepEqual(h.hand(), ['Stem']); assert.equal(h.flips(), 1, 'choosing one Pokemon flips one coin')
})

test('the last card may be chosen as neither Pokemon', t => {
  const g = match(t, ['Sprout', 'Stem'], ['Other'], ['Kit']); g.deck(['Bloom']); g.play('Kit'); g.coin([true]); g.pick('Sprout')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok), [], 'Stage 2 does not evolve from Sprout')
  g.pick()
  assert.ok(!g.hand().includes('Bloom'), 'nothing goes to the hand'); assert.equal(g.flips(), 1)
})
