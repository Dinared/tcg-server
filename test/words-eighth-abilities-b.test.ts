import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const SUPP = 'You can play only one Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Delta: mon('[C] Tap: 10 damage.', { Stage: 'Basic (Delta)', Type: 'Water' }), 'Fire Energy': { Stage: 'Energy' },
  // A Supporter whose price is a discard of its own, and that draws more for a Delta card.
  Tally: { Stage: 'Trainer - Supporter', Text: `${SUPP} | Discard a card from your hand. If you can't discard a card from your hand, you can't play this card. | Draw 1 card. If you discarded a Pokemon that has Delta on its card, draw 3 cards instead.` },
}
type G = ReturnType<typeof match>
const match = (t: Parameters<typeof duel>[0], hand: string[]) => {
  const g = duel(t, CARDS, ['Plain'], ['Other'], {}, hand), { game } = g.room
  const id = (n: string) => g.a.hand().find(c => c.front.name === n)!.id
  const play = (n: string) => g.a.do({ do: 'place', moves: [{ id: id(n), x: 1.32, z: 1.16 }], up: true })
  const give = (names: string[], seat = 0, zone = 'Deck') => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => (game.data.seats[seat].piles as unknown as Record<string, { print: number }[]>)[zone].map(c => game.data.prints[c.print].name)
  return { ...g, game, id, play, give, pile }
}
/** Picks the cards with these names among the ones offered. */
const answerPick = (g: G, wanted: string[]) => {
  const q = g.q(g.a)!, picked = wanted.map(n => q.cards!.find(c => c.front.name === n && c.ok)!.id)
  g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: picked }); return q
}

test('a Supporter that costs a discarded card draws more when what was thrown away has Delta on its card', t => {
  const g = match(t, ['Tally', 'Delta', 'Plain']); g.give(Array<string>(10).fill('Plain'))
  g.play('Tally')
  const q = g.q(g.a); assert.ok(q?.cards?.some(c => c.front.name === 'Delta'), 'the player is asked which card of the hand to discard')
  assert.ok(!q!.cards!.some(c => c.front.name === 'Tally'), 'the Supporter itself is not a card that can be thrown away')
  answerPick(g, ['Delta'])
  assert.equal(g.a.hand().length, 4, 'the hand keeps its one card and gains three, less the card it threw away')
  assert.equal(g.pile('Deck').length, 7, 'three cards came from the deck, not one')
  assert.ok(!g.a.hand().some(c => c.front.name === 'Delta'), 'the Delta card was discarded')
  assert.ok(g.pile('Discard').includes('Tally'), 'the Supporter goes to the discard pile after doing its work')
})
test('the Supporter draws only one card when the card it discards is not a Delta Pokemon', t => {
  const g = match(t, ['Tally', 'Delta', 'Plain']); g.give(Array<string>(10).fill('Plain'))
  g.play('Tally')
  answerPick(g, ['Plain'])
  assert.equal(g.pile('Deck').length, 9, 'only one card came from the deck')
  assert.ok(g.pile('Discard').includes('Plain'), 'the card that was thrown away is in the discard pile')
})
test('the Supporter cannot be played when there is no other card to discard', t => {
  const g = match(t, ['Tally']); g.give(Array<string>(10).fill('Plain'))
  g.play('Tally')
  assert.ok(g.lines(g.a).some(w => /by hand/.test(w)), 'the players are told that the card is theirs to do')
  assert.equal(g.pile('Deck').length, 10, 'nothing was drawn')
  assert.ok(g.card('Tally'), 'the card lies on the table')
  assert.ok(!g.pile('Discard').includes('Tally'), 'it does not go to the discard pile')
  assert.ok(!g.q(g.a), 'nobody is asked anything')
})
