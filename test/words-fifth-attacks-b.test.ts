import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Mate: mon(), Filler: mon(),
  Typhoon: mon("[C] Gust: 20x damage. Does 20 damage times the number of Energy cards in your opponent's discard pile. Then, put those Energy cards on top of your opponent's deck. Your opponent shuffles their deck afterward."),
  Mothy: mon('[G] Get Help: 30x damage. Does 30 damage times the number of different types of Gloam on your Bench.'),
  'Gloam (Grass)': mon(undefined, { Type: 'Grass' }), 'Gloam (Fire)': mon(undefined, { Type: 'Fire' }),
  'Fire Energy': energy, 'Water Energy': energy, 'Grass Energy': energy,
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
/** Ann attacks Bob; `coins` is how the next coins fall. */
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }, coins: boolean[] = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  return g
}
type G = ReturnType<typeof duel>
const pile = (g: G, seat: number, zone: string) => g.data.seats[seat].piles[zone] ?? []
const deck = (g: G, seat: number) => pile(g, seat, 'Deck').length
const named = (g: G, cards: { print: number }[]) => cards.map(c => g.data.prints[c.print].name)
const add = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
/** Energy cards that Bob has in his deck or hand, after his draw that follows Ann's attack. */
const bobsEnergy = (g: G) => [...named(g, pile(g, 1, 'Deck')), ...named(g, pile(g, 1, 'hand'))].filter(n => n === 'Fire Energy').length


test('Energy cards in the opponent discard pile count for damage, then go to their deck, which they shuffle', t => {
  const g = start(t, ['Typhoon'], ['Plain']); add(g, 1, 'Discard', ['Fire Energy', 'Fire Energy', 'Plain'])
  g.hit()
  assert.equal(g.harm('Plain'), 40, 'twenty for each of the two Energy cards')
  assert.equal(bobsEnergy(g), 2, 'the two Energy cards went back into their deck')
  assert.deepEqual(named(g, pile(g, 1, 'Discard')), ['Plain'], 'only the Pokemon card stays in the discard pile')
})

test('with no Energy card in the opponent discard pile the attack does nothing and moves nothing', t => {
  const g = start(t, ['Typhoon'], ['Plain']); add(g, 1, 'Discard', ['Plain']); g.hit()
  assert.equal(g.harm('Plain'), 0); assert.equal(bobsEnergy(g), 0); assert.deepEqual(named(g, pile(g, 1, 'Discard')), ['Plain'])
})

test('the types of the named Pokemon on your Bench, each kind counted once, multiply the damage', t => {
  const g = start(t, ['Mothy', 'Gloam (Grass)', 'Gloam (Fire)', 'Gloam (Grass)', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); g.hit()
  assert.equal(g.harm('Plain'), 60, 'two different types, thirty each')
  const h = start(t, ['Mothy', 'Gloam (Grass)', 'Gloam (Grass)', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); h.hit()
  assert.equal(h.harm('Plain'), 30, 'one type, thirty')
  const k = start(t, ['Mothy', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); k.hit()
  assert.equal(k.harm('Plain'), 0, 'nothing on the Bench, nothing to count')
})
