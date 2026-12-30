import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const FOE = "by an effect of an attack or Ability from your opponent's Pokemon, or by an effect of your opponent's Item or Supporter cards"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Filler: mon(), 'Fire Energy': { Stage: 'Energy' },
  Faller: mon(`Ability: Drop. During your opponent's turn, if this Pokemon is discarded from your deck ${FOE}, discard the top 2 cards of your opponent's deck. | [C] Tap: 50 damage.`),
  Snare: mon(`Ability: Spores. During your opponent's turn, if this Pokemon is discarded from your hand ${FOE}, discard your opponent's hand. | [C] Tap: 50 damage.`),
  Fuse: mon("Ability: Pop. Once during your turn, when you discard this Pokemon with the effect of Rowdy, you may put 1 damage counter on each of your opponent's Pokemon. (Place damage counters after the effect of Rowdy.) | [C] Tap: 50 damage."),
  Digger: mon("Ability: Dig. If you discard this Pokemon with the effect of Rowdy, discard the top card of your opponent's deck. | [C] Tap: 50 damage."),
  Grinder: item("Discard the top card of your opponent's deck."), OwnGrinder: item('Discard the top card of your deck.'), Robber: item("Discard a random card from your opponent's hand."),
  Miller: mon("[C] Mill: Discard the top card of your opponent's deck."),
  Rowdy: item('Discard a card from your hand. If you do, draw a card.'), Calm: item('Discard a card from your hand. If you do, draw a card.'),
}
function match(t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat: number, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat: number) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const out = (names: string[]) => { const q = g.q(); assert.ok(q?.cards); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: names.map(n => q.cards!.find(c => c.ok && c.front.name === n)!.id) }) }
  return { ...g, game, add, pile, out, play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), deck: (seat: number) => pile(rules.deck!, seat), trash: (seat: number) => pile(rules.discard!, seat) }
}

test('a card discarded from the deck by the opponent answers, for an Item and for an attack', t => {
  const g = match(t, ['Plain'], ['Plain'], ['Grinder']); g.add(['Filler', 'Filler', 'Filler'], 0); g.add(['Filler', 'Faller'], 1)
  g.play('Grinder'); assert.deepEqual(g.trash(1), ['Faller']); assert.equal(g.deck(0).length, 1)
  const h = match(t, ['Miller'], ['Plain'], [], { a: ['Fire Energy'] }); h.add(['Filler', 'Filler', 'Filler'], 0); h.add(['Filler', 'Filler', 'Faller'], 1)
  h.hit(); assert.ok(h.trash(1).includes('Faller')); assert.equal(h.trash(0).filter(n => n === 'Filler').length, 2)
})

test('it does not answer to an effect of its own player, or when another card is discarded', t => {
  const g = match(t, ['Plain'], ['Plain'], ['OwnGrinder']); g.add(['Filler', 'Faller'], 0); g.add(['Filler', 'Filler'], 1)
  g.play('OwnGrinder'); assert.ok(g.trash(0).includes('Faller')); assert.equal(g.deck(1).length, 2)
  const h = match(t, ['Plain'], ['Plain'], ['Grinder']); h.add(['Filler', 'Filler'], 0); h.add(['Faller', 'Filler'], 1)
  h.play('Grinder'); assert.deepEqual(h.trash(1), ['Filler']); assert.equal(h.deck(0).length, 2)
})

test('a card discarded from the hand by the opponent takes their hand along', t => {
  const g = match(t, ['Plain'], ['Plain'], ['Robber', 'Filler', 'Filler']); g.add(['Snare'], 1, HAND)
  g.play('Robber'); assert.deepEqual(g.trash(1), ['Snare']); assert.deepEqual(g.pile(HAND, 0), [])
})

test('only the named card sets it off, after its effect, and its player may say no', t => {
  for (const [name, port, harm] of [['Rowdy', 'yes', 10], ['Rowdy', 'no', 0], ['Calm', null, 0]] as const) {
    const g = match(t, ['Plain'], ['Plain', 'Filler'], [name, 'Fuse']); g.add(['Filler'], 0); g.play(name); if (g.q()?.cards) g.out(['Fuse'])
    assert.deepEqual(g.pile(HAND, 0), ['Filler'], 'the card was drawn first')
    const q = g.q(); assert.equal(!!q, port !== null); if (q && port) g.a.do({ do: 'answer', step: q.step, port })
    assert.equal(g.harm('Plain'), harm); assert.equal(g.harm('Filler'), harm); assert.ok(!g.q())
  }
  const h = match(t, ['Plain'], ['Plain'], ['Rowdy', 'Digger']); h.add(['Filler'], 0); h.add(['Filler', 'Filler'], 1); h.play('Rowdy'); if (h.q()?.cards) h.out(['Digger'])
  assert.equal(h.deck(1).length, 1)
})
