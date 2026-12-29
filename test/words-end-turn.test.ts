import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '300', Type: 'Fire', Text, ...more })
const ability = (text: string) => mon(`Ability: Gift. ${text} | [C] Tap: 50 damage.`)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Filler: mon(), Other: mon(), 'Fire Energy': { Stage: 'Energy' },
  Drawer: ability('Once at the end of your turn (after your attack), you may use this Ability. Draw cards until you have 5 cards in your hand.'),
  Sweeper: ability('Once at the end of your turn (after your attack), if this Pokemon is in the Active Spot, you must discard the top 3 cards of your deck.'),
  BenchGift: mon('Ability: Rest. Once at the end of your turn, if this Pokemon is on your Bench, you may use this power. Draw a card. | [C] Tap: 50 damage.'),
  StarGift: ability("Once at the end of your turn (after your attack), you may use this Ability. Draw a card. (You can't use more than 1 VSTAR Power in a game.)"),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  return { ...g, game, rules, give, pile, pass, hand: (seat = 0) => pile(HAND, seat) }
}

test('an optional end-of-turn ability asks its player, and may draw up to a number', t => {
  const g = match(t, ['Drawer'], ['Plain']); g.give(Array<string>(8).fill('Filler')); g.a.do({ do: 'ability', id: g.card('Drawer').id }); assert.match(g.notices(g.a).at(-1)!, /no ability that you use/)
  g.pass(); const q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.port), ['yes', 'no']); assert.equal(g.q(g.b) ?? null, null)
  g.answer(g.a); assert.deepEqual(g.hand(), ['Filler', 'Filler', 'Filler', 'Filler', 'Filler']); assert.equal(g.pile(g.rules.deck).length, 3); assert.equal(g.data.turn.seat, 1)
  const h = match(t, ['Drawer'], ['Plain']); h.give(Array<string>(8).fill('Filler')); h.pass(); h.answer(h.a, 1); assert.deepEqual(h.hand(), []); assert.equal(h.pile(h.rules.deck).length, 8); assert.equal(h.data.turn.seat, 1)
})

test('a required end-of-turn ability works by itself, only while its condition holds', t => {
  const g = match(t, ['Sweeper'], ['Plain']); g.give(Array<string>(8).fill('Filler')); g.lines(g.b); g.pass(); assert.equal(g.q(g.a) ?? null, null); assert.equal(g.pile(g.rules.deck).length, 5); assert.deepEqual(g.pile(g.rules.discard!), ['Filler', 'Filler', 'Filler']); assert.ok(!g.lines(g.b).some(l => /Filler/.test(l)), 'the cards of a deck are not named')
  const h = match(t, ['Plain', 'Sweeper'], ['Plain']); h.give(Array<string>(8).fill('Filler')); h.pass(); assert.equal(h.pile(h.rules.deck).length, 8); assert.deepEqual(h.pile(h.rules.discard!), [])
})

test('a condition can also belong to an optional ability, and is checked for its player', t => {
  const g = match(t, ['Plain', 'BenchGift'], ['Plain']); g.give(['Filler']); g.pass(); assert.ok(g.q(g.a)); g.answer(g.a); assert.deepEqual(g.hand(), ['Filler']); assert.equal(g.pile(g.rules.deck).length, 0)
  const h = match(t, ['BenchGift'], ['Plain']); h.give(['Filler']); h.pass(); assert.equal(h.q(h.a) ?? null, null); assert.deepEqual(h.hand(), [])
})

test('only a card of the player whose turn ends does something then', t => {
  const g = match(t, ['Plain'], ['Drawer']); g.give(Array<string>(8).fill('Filler'), 0); g.give(Array<string>(8).fill('Filler'), 1); g.pass()
  assert.equal(g.q(g.a) ?? null, null); assert.equal(g.q(g.b) ?? null, null); assert.equal(g.data.turn.seat, 1); g.pass(g.b); assert.ok(g.q(g.b)); assert.equal(g.q(g.a) ?? null, null)
  g.answer(g.b); assert.equal(g.hand(1).length, 5, 'one was drawn at the start of the turn')
})

test('an end-of-turn ability happens before the things between turns, and not again after the turn has passed', t => {
  const g = match(t, ['Drawer'], ['Plain']); g.give(Array<string>(8).fill('Filler')); g.card('Drawer').counters.blue = 1; g.pass()
  assert.ok(g.q(g.a)); assert.equal(g.harm('Drawer', 0), 0, 'between turns has not happened yet'); g.answer(g.a); assert.equal(g.hand().length, 5); assert.equal(g.harm('Drawer', 0), 10)
  const h = match(t, ['Sweeper'], ['Plain']); h.give(Array<string>(8).fill('Filler')); h.pass(); assert.equal(h.pile(h.rules.deck).length, 5); h.pass(h.b); assert.equal(h.pile(h.rules.deck).length, 4, 'one card was drawn at the start of the next turn, and no more were discarded'); h.pass(); assert.equal(h.pile(h.rules.deck).length, 1, 'three were discarded again')
})

test('an ability at the end of the turn can be used again in the next turn of its player', t => {
  const g = match(t, ['Drawer'], ['Plain']); g.give(Array<string>(8).fill('Filler')); g.pass(); g.answer(g.a, 1); assert.deepEqual(g.hand(), [])
  g.pass(g.b); assert.equal(g.q(g.a) ?? null, null); assert.equal(g.q(g.b) ?? null, null); assert.deepEqual(g.hand(), ['Filler'], 'drawn at the start of the turn')
  g.pass(); assert.ok(g.q(g.a)); g.answer(g.a); assert.equal(g.hand().length, 5)
})

test('the ability also happens after an attack, before the next turn starts', t => {
  const g = match(t, ['Drawer'], ['Plain'], { a: ['Fire Energy'] }); g.give(['Filler', 'Filler', 'Filler', 'Filler', 'Filler', 'Filler']); g.hit(); assert.ok(g.q(g.a)); assert.equal(g.data.turn.seat, 0)
  g.answer(g.a); assert.deepEqual(g.hand(), ['Filler', 'Filler', 'Filler', 'Filler', 'Filler']); assert.equal(g.data.turn.seat, 1)
})

test('an end-of-turn question stays with a saved table', t => {
  const g = match(t, ['Drawer'], ['Plain']); g.give(Array<string>(8).fill('Filler')); g.pass(); const room = g.again(), a = new Viewer(room, null, g.a.key), q = g.last(a)!.question!
  assert.ok(q); a.do({ do: 'answer', step: q.step, port: 'yes' }); assert.equal(room.game.data.seats[0].piles[room.game.rules.deck!].length, 3)
  assert.equal(room.game.data.seats[0].piles[HAND].length, 5)
})

test('an end-of-turn VSTAR Power counts for the whole game', t => {
  const g = match(t, ['StarGift'], ['Plain']); g.give(['Filler', 'Filler']); g.pass(); assert.ok(g.q(g.a)); g.answer(g.a); assert.deepEqual(g.hand(), ['Filler'])
  g.pass(g.b); assert.deepEqual(g.hand(), ['Filler', 'Filler'], 'drawn at the start of the turn'); g.pass(); assert.equal(g.q(g.a) ?? null, null)
})
