import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const SUPP = 'You can play only one Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Delta: mon('[C] Tap: 10 damage.', { Stage: 'Basic (Delta)', Type: 'Water' }), 'Fire Energy': { Stage: 'Energy' },
  // A Supporter whose price is a discard of its own, and that draws more for a Delta card.
  Tally: { Stage: 'Trainer - Supporter', Text: `${SUPP} | Discard a card from your hand. If you can't discard a card from your hand, you can't play this card. | Draw 1 card. If you discarded a Pokemon that has Delta on its card, draw 3 cards instead.` },
  // A Poke-Body that makes retreating free for those of your Pokemon that share a type with a basic Energy on it.
  Drift: mon('Poke-Body: Soft Step. If any basic Energy card attached to this Pokemon is the same type as any of your Pokemon, the Retreat Cost for those Pokemon is 0.', { Type: 'Colorless', 'Retreat Cost': '1' }),
  Wader: mon(undefined, { Type: 'Water', 'Retreat Cost': '2' }), Leaf: mon(undefined, { Type: 'Grass', 'Retreat Cost': '1' }), 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Odd: { Stage: 'Energy - Special', Text: 'Odd provides [R] Energy.' },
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

/** Ann's turn, with these Pokemon of hers in play, the first one Active; the rest of her hand is given. */
const board = (t: Parameters<typeof duel>[0], anns: string[], hand: string[]) => {
  const g = duel(t, CARDS, anns, ['Other'], {}, hand)
  const attach = (name: string, to: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === name)!.id], to: g.card(to)!.id })
  const cost = () => { g.away(); return g.q()?.hint ?? g.said()! }
  return { ...g, attach, cost }
}
test('a Pokemon that shares a type with the basic Energy on Drift retreats for nothing', t => {
  const g = board(t, ['Wader', 'Drift'], ['Water Energy', 'Grass Energy'])
  assert.match(g.cost(), /^It takes 2 Energy/, 'with nothing attached, the Retreat Cost is as printed')
  g.attach('Grass Energy', 'Drift')
  assert.match(g.cost(), /^It takes 2 Energy/, 'a Grass Energy does nothing for a Water Pokemon')
  g.a.do({ do: 'allow' }); g.attach('Water Energy', 'Drift')
  assert.match(g.cost(), /costs nothing/, 'now the Water Pokemon shares a type with the basic Energy on Drift')
})
test('only those of your Pokemon that share the type get the free retreat, and only a basic Energy counts', t => {
  const g = board(t, ['Wader', 'Drift', 'Leaf'], ['Grass Energy', 'Odd'])
  g.attach('Grass Energy', 'Drift')
  assert.match(g.cost(), /^It takes 2 Energy/, 'a Grass Pokemon in play does not make the Water one free')
  const h = board(t, ['Wader', 'Drift'], ['Odd'])
  h.attach('Odd', 'Drift')
  assert.match(h.cost(), /^It takes 2 Energy/, 'a Special Energy is not a basic one, even when it provides the same type')
})
test('a Grass Pokemon retreats for nothing when a Grass Energy is on Drift', t => {
  const g = board(t, ['Leaf', 'Drift'], ['Grass Energy'])
  g.attach('Grass Energy', 'Drift')
  assert.match(g.cost(), /costs nothing/)
})
test('without a basic Energy on Drift in the same type, nothing is free', t => {
  const g = board(t, ['Leaf', 'Drift'], ['Water Energy'])
  g.attach('Water Energy', 'Drift')
  assert.match(g.cost(), /^It takes 1 Energy/, 'the Grass Pokemon keeps its own Retreat Cost')
})
