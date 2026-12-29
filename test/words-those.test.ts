import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '300', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Mind: mon(undefined, { Type: 'Psychic' }), 'Fire Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Riot: mon('[C] Riot: 60x damage. Reveal the top 4 cards of your deck. This attack does 60 damage for each [P] Pokemon you find there. Then, shuffle those Pokemon back into your deck and discard the other cards.'),
  Heat: mon('[C] Heat: 60x damage. Reveal the top 4 cards of your deck. This attack does 60 damage for each Energy card you find there. Then, discard those Energy cards and shuffle the other cards back into your deck.'),
  Toss: mon("[C] Toss: 70 damage. Discard 2 cards from your hand. If you can't discard 2 cards, this attack does nothing."), Trade: mon('[C] Trade: Discard 2 cards from your hand. If you do, draw 3 cards.'), Spill: mon('[C] Spill: 70 damage. Discard 2 cards from your hand.'),
  Breath: mon("[C] Breath: Discard 2 Basic [G] Energy cards from your hand, and Knock Out your opponent's Active Pokemon. If you can't discard 2 cards in this way, this attack does nothing."),
}
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], deck: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy'] }, hand), { game } = g.room; game.add(0, deck.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
  const names = (l: { print: number }[]) => l.map(c => g.data.prints[c.print].name).toSorted(), pile = (zone: string) => names(g.data.seats[0].piles[zone])
  const go = () => { g.hit(); for (let q = g.q(), i = 0; q && i < 9; q = g.q(), i++) { const ok = q.cards?.filter(c => c.ok) ?? []; g.a.do({ do: 'answer', step: q.step, port: q.cards ? 'pick' : q.choices[0].port, ids: ok.slice(0, q.most ?? 0).map(c => c.id) }) } }
  return { ...g, pile, go, deck: game.rules.deck!, thrown: () => pile(Object.keys(g.data.seats[0].piles).find(z => /discard/i.test(z))!), hand: () => g.a.hand().map(c => c.front.name).toSorted() }
}

test('"those Pokemon" are the ones that were counted, and all others are discarded', t => {
  const g = match(t, ['Riot'], ['Plain'], [], ['Mind', 'Zed', 'Fire Energy', 'Mind']); g.go()
  assert.equal(g.harm('Plain'), 120); assert.deepEqual(g.pile(g.deck), ['Mind', 'Mind']); assert.deepEqual(g.thrown(), ['Fire Energy', 'Zed'])
  const h = match(t, ['Heat'], ['Plain'], [], ['Mind', 'Zed', 'Fire Energy', 'Mind']); h.go(); assert.equal(h.harm('Plain'), 60); assert.deepEqual(h.thrown(), ['Fire Energy']); assert.deepEqual(h.pile(h.deck), ['Mind', 'Mind', 'Zed'])
})
test('nobody is Knocked Out if the cards for it cannot be discarded', t => {
  for (const hand of [[], ['Grass Energy'], ['Fire Energy', 'Fire Energy']]) { const g = match(t, ['Breath'], ['Plain', 'Zed'], hand); g.go(); assert.ok(g.card('Plain', 1), `with ${hand}`); assert.deepEqual(g.hand(), hand, 'and they are kept') }
})
test('it Knocks Out for exactly these cards', t => {
  const g = match(t, ['Breath'], ['Plain', 'Zed'], ['Grass Energy', 'Grass Energy', 'Fire Energy']); g.go(); assert.ok(!g.card('Plain', 1)); assert.deepEqual(g.hand(), ['Fire Energy']); assert.deepEqual(g.thrown(), ['Grass Energy', 'Grass Energy'])
})
test('a discard that something depends on takes all of the cards or none', t => {
  const g = match(t, ['Toss'], ['Plain'], ['Zed']); g.go(); assert.equal(g.harm('Plain'), 0); assert.deepEqual(g.hand(), ['Zed'])
  const h = match(t, ['Trade'], ['Plain'], ['Zed'], ['Mind', 'Mind', 'Mind']); h.go(); assert.deepEqual(h.hand(), ['Zed'])
  const k = match(t, ['Toss'], ['Plain'], ['Zed', 'Mind']); k.go(); assert.equal(k.harm('Plain'), 70); assert.deepEqual(k.hand(), [])
})
test('a discard that nothing depends on takes as many as there are', t => {
  const g = match(t, ['Spill'], ['Plain'], ['Zed']); g.go(); assert.equal(g.harm('Plain'), 70); assert.deepEqual(g.hand(), [])
})
