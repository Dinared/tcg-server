import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Sprout: mon(), Stem: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Sprout' }), Bloom: mon('[C] Tap: 10 damage.', { Stage: 'Stage 2 - Stem' }), Bud: mon('[C] Tap: 10 damage.', { Stage: 'Baby - Sprout' }), Other: mon(), Twig: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Pond' }),
  Kit: { Stage: 'Trainer - Item', Text: 'Flip a coin for 1 or 2 of your non-Baby Pokemon that can evolve. For each heads, search your deck for a later-Stage card that matches that Pokemon. Then put that card into your hand. Shuffle your deck afterward.' },
}
/** What the card database says: the name a card evolves from, and whether some card evolves from a name. */
const fromOf = (name: string) => Object.keys(CARDS).find(k => k.toLowerCase() === name)
const evolvedFrom = (name: string) => (/^Stage \d - (.+)$/.exec(CARDS[fromOf(name) ?? '']?.Stage ?? '')?.[1] ?? '').toLowerCase()
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], lookup = true) => {
  const g = duel(t, CARDS, anns, bobs, {}, hand), { game } = g.room
  if (lookup) { game.before = n => (evolvedFrom(n) ? [evolvedFrom(n)] : []); game.evolves = n => Object.keys(CARDS).some(k => evolvedFrom(k.toLowerCase()) === n) }
  const deck = (names: string[], seat = 0) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  let flips = 0, coins: boolean[] = []
  game.coin = () => (flips++, coins.length ? coins.shift()! : false)
  return { ...g, deck, hand: (seat = 0) => pile(HAND, seat), inDeck: (seat = 0) => pile(game.rules.deck!, seat), gone: (seat = 0) => pile(game.rules.discard!, seat), play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), coin: (l: boolean[]) => { coins = [...l]; flips = 0 }, flips: () => flips }
}

test('a coin is flipped for each chosen Pokemon that can evolve, and a heads finds any later stage of its line', t => {
  const g = match(t, ['Sprout', 'Stem', 'Bloom', 'Bud'], ['Other'], ['Kit']); g.deck(['Stem', 'Bloom', 'Other', 'Twig']); g.play('Kit')
  const choose = g.q()!
  assert.deepEqual(choose.cards!.map(c => c.front.name).toSorted(), ['Sprout', 'Stem'], 'only non-Baby Pokemon that something evolves from are offered')
  assert.equal(choose.least, 1); assert.equal(choose.most, 2)
  g.coin([true, true]); g.pick('Sprout', 'Stem')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Bloom', 'Stem'], 'any later stage of Sprout, the Stage 2 too')
  g.pick('Stem')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Bloom'], 'the later stage of Stem, not Stem itself')
  g.pick('Bloom')
  assert.equal(g.flips(), 2, 'one coin for each of the two chosen Pokemon')
  assert.deepEqual(g.hand().toSorted(), ['Bloom', 'Stem'].toSorted(), 'the searched cards are in the hand')
  assert.deepEqual(g.lines(g.a).filter(l => /reveals and moves/.test(l)).length, 2, 'each card taken is shown to the opponent')
  assert.ok(g.gone().includes('Kit'), 'the Item goes to the discard pile')
  assert.deepEqual(g.inDeck().toSorted(), ['Other', 'Twig'], 'the deck keeps what was not taken, a card of another line too')
})

test('a tails finds nothing, and only the heads of a chosen Pokemon searches', t => {
  const g = match(t, ['Sprout', 'Stem'], ['Other'], ['Kit']); g.deck(['Stem', 'Bloom']); g.play('Kit'); g.coin([false, true]); g.pick('Sprout', 'Stem')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Bloom'], 'only the heads of the second coin searches')
  g.pick('Bloom'); assert.deepEqual(g.hand(), ['Bloom']); assert.equal(g.flips(), 2)
  const h = match(t, ['Sprout', 'Stem'], ['Other'], ['Kit']); h.deck(['Stem', 'Bloom']); h.play('Kit'); h.coin([true]); h.pick('Sprout')
  assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Bloom', 'Stem']); h.pick('Stem'); assert.deepEqual(h.hand(), ['Stem']); assert.equal(h.flips(), 1, 'choosing one Pokemon flips one coin')
})

test('after a heads and a tails, only the first Pokemon searches', t => {
  const g = match(t, ['Sprout', 'Stem'], ['Other'], ['Kit']); g.deck(['Stem', 'Bloom']); g.play('Kit'); g.coin([true, false]); g.pick('Sprout', 'Stem')
  g.pick('Stem')
  assert.ok(!g.q(), 'the tails of Stem leaves nothing to search for'); assert.deepEqual(g.hand(), ['Stem']); assert.equal(g.flips(), 2)
})

test('a Stage 2 is found from its Basic through the Stage 1 that is not in the deck', t => {
  const g = match(t, ['Sprout'], ['Other'], ['Kit']); g.deck(['Bloom']); g.play('Kit'); g.coin([true]); g.pick('Sprout')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Bloom'], 'Bloom evolves from Sprout by way of Stem')
  g.pick('Bloom'); assert.deepEqual(g.hand(), ['Bloom'])
})

test('a Basic that nothing evolves from cannot be chosen, and the Item is refused without another Pokemon', t => {
  const g = match(t, ['Sprout', 'Other'], ['Other'], ['Kit']); g.deck(['Stem']); g.play('Kit')
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name), ['Sprout'], 'Other is not offered')
  const h = match(t, ['Other'], ['Other'], ['Kit']); h.deck(['Stem']); h.play('Kit')
  assert.ok(!h.q(), 'no Pokemon can be chosen, so nothing is asked'); assert.equal(h.flips(), 0)
  assert.ok(h.lines(h.a).includes('Do what Kit says by hand: none of your Pokémon can be chosen for it'), h.lines(h.a).join(' | '))
})

test('without a card database every Pokemon but a Baby may be chosen', t => {
  const g = match(t, ['Sprout', 'Stem', 'Bud'], ['Other'], ['Kit'], false); g.deck(['Stem']); g.play('Kit')
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Sprout', 'Stem'], 'nothing is known, so nothing blocks play')
})
