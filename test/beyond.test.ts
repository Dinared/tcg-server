import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const DOWN = 'by putting the highest Stage Evolution card on it into', BACK = 'if this Pokemon is in your discard pile, you may put it onto your Bench. If you do,', LIKE = 'to your other Pokemon in any way you like.', TOP = 'Search your deck for a card. Shuffle your deck, then put that card on top of it.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lively Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' }, Undo: { Stage: 'Trainer - Item', Text: `Devolve 1 of your evolved Pokemon and put the highest Stage Evolution card on it into your hand. (That Pokemon can't evolve this turn.)` }, Balm: { Stage: 'Trainer - Item', Text: 'Heal 30 damage from 1 of your Pokemon.' }, Fetch: { Stage: 'Trainer - Item', Text: 'Switch a card from your hand with the top card of your deck.' },
  Riser: mon(`Ability: Return. Once during your turn, ${BACK} put 3 damage counters on this Pokemon. | [C] Tap: 10 damage.`), Eager: mon('Ability: Leap. Once during your turn, if this Pokemon is in your hand and you have more Prize cards remaining than your opponent, you may put this Pokemon onto your Bench. | [C] Tap: 10 damage.'), Early: mon('Ability: Leap. Once during your turn, if this Pokemon is in your hand and your opponent has any [W] Pokemon in play, you may put this Pokemon onto your Bench. | [C] Tap: 10 damage.'),
  Undoer: mon(`[C] Undo: Devolve each of your opponent's evolved Pokemon ${DOWN} your opponent's hand.`), Mixer: mon("[C] Undo: Devolve each of your opponent's evolved Pokemon by shuffling the highest Stage Evolution card on it into your opponent's deck."),
  Gust: mon("[C] Gust: Put your opponent's Active Pokemon and all cards attached to it into your opponent's hand."), Whirl: mon("[C] Whirl: Your opponent shuffles their Active Pokemon and all attached cards into their deck."), Drop: mon("[C] Drop: Discard your opponent's Active Pokemon and all cards attached to it."), Lone: mon("[C] Whirl: Shuffle your opponent's Active Pokemon and all cards attached to it into their deck. If your opponent has no Benched Pokemon, this attack does nothing."),
  Leave: mon('[C] Leave: Shuffle this Pokemon and all cards attached to it into your deck.'), Share: mon(`[C] Share: 20 damage. Move any number of Energy from your Pokemon ${LIKE}`), Lock: mon("Ability: Lock. Your opponent's Pokemon can't be healed. | [C] Tap: 10 damage."), Nurse: mon("Ability: Mend. Once during your turn, you may heal 30 damage from 1 of your Pokemon. | [C] Tap: 10 damage."),
  Fan: mon('[C] Cheered: 10+ damage. If you played Cheer from your hand during this turn, this attack does 40 more damage.'), Picky: mon("[C] Splash: This attack does 20 damage to each of your opponent's Benched Pokemon, excluding [W] Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Rainbow: mon('[C] Rainbow: Search your deck for up to 3 Basic Energy cards of different types, reveal them, and put them into your hand. Then, shuffle your deck.'), Stacker: mon(`[C] Stack: ${TOP}`), Doctor: mon('Ability: Care. Once during your turn, you may heal 30 damage and remove a Special Condition from your Active Pokemon. | [C] Tap: 10 damage.'),
  Three: mon('[C] Cut: 10+ damage. Flip 3 coins. If 1 of them is heads, this attack does 20 more damage. If 2 of them are heads, this attack does 70 more damage. If all of them are heads, this attack does 140 more damage.'), Cannon: mon('[C] Cannon: 50x damage. Discard the top 4 cards of your deck. This attack does 50 damage for each [R] Energy card you discarded in this way.'),
  Extra: mon('[C][+] Big GX: 60 damage. (You can\'t use more than 1 GX attack in a game.)'), One: mon("Ability: Last Stand. Once during your turn, you may draw a card. You can't use more than 1 Ability that has ''Last'' in its name each turn. | [C] Tap: 10 damage."), Two: mon("Ability: Last Call. Once during your turn, you may draw a card. You can't use more than 1 Ability that has ''Last'' in its name each turn. | [C] Tap: 10 damage."),
  Low: mon('[C] Low: 30+ damage. If there are 3 or fewer cards in your deck, this attack does 150 more damage.'), Claw: mon("[C] Claw: 20 damage. Flip 3 coins. If any of them are heads, your opponent reveals their hand. Then, for each heads, discard a Trainer card from your opponent's hand."),
}
const many = (name: string, n: number) => Array<string>(n).fill(name)
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), find = (zone: string, name: string) => g.data.seats[0].piles[zone].find(c => g.data.prints[c.print].name === name)!
  // Begins an attack and leaves what it asks to the test.
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  /** Says yes to what may be done, and takes the first cards that are offered. */
  const rest = () => { for (let i = 0; g.q(); i++) { assert.ok(i < 9, g.q()!.hint); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  /** Evolves the first one of a seat below a card that is given to them. */
  const grow = (seat: number) => { const c = g.card('Seed', seat); game.add(seat, [{ plugin: 'pokemon', name: 'Sprout', set: '', faces: ['x'], fields: CARDS.Sprout }], HAND, 'x'); const v = seat ? g.b : g.a, id = g.data.seats[seat].piles[HAND].at(-1)!.id; v.do({ do: 'allow' }); if (seat) g.data.turn.seat = 1; v.do({ do: 'evolve', id, on: c.id }); delete g.data.allow; if (seat) g.data.turn.seat = 0 }
  return { ...g, rest, grow, pile, find, go, use: (id: string) => { g.a.do({ do: 'ability', id }); if (g.q()?.choices[0]?.port === 'ability') g.a.do({ do: 'answer', step: g.q()!.step, port: 'ability', value: g.q()!.choices[0].value }) }, top: (n: number, seat = 0) => pile(rules.deck!, seat).slice(-n).reverse(), deck: (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), hand: (seat = 0) => pile(HAND, seat), gone: (seat = 0) => pile(rules.discard!, seat) }
}
const does = (g: ReturnType<typeof match>, foe = 'Plain') => { g.go(); g.rest(); return g.harm(foe) }

test('an ability works from the discard pile, and what follows is about the card on the Bench', t => {
  const g = match(t, ['Plain'], ['Plain']); g.deck(['Riser'], 0, 'Discard'); g.use(g.find('Discard', 'Riser').id); g.rest(); assert.equal(g.slot('Riser'), 'bench'); assert.equal(g.harm('Riser', 0), 30); assert.deepEqual(g.gone(), [])
  const h = match(t, ['Plain', 'Riser'], ['Plain']); h.use(h.card('Riser').id); h.rest(); assert.equal(h.harm('Riser', 0), 0, 'in play it does nothing')
  const f = match(t, ['Plain', ...many('Next', 5)], ['Plain']); f.deck(['Riser'], 0, 'Discard'); f.use(f.find('Discard', 'Riser').id); f.rest(); assert.deepEqual(f.gone(), ['Riser'], 'the Bench is full')
})
test('an ability works from the hand, if what it asks for is so', t => {
  for (const [foe, there] of [['Wet', true], ['Plain', false]] as const) { const g = match(t, ['Plain'], [foe], {}, ['Early']); g.use(g.find(HAND, 'Early').id); g.rest(); assert.equal(!!g.card('Early'), there, foe); if (!there) assert.ok(g.hand().includes('Early')) }
})
test('devolving puts the top card away, and the damage stays', t => {
  for (const [who, where] of [['Undoer', HAND], ['Mixer', 'Deck']] as const) {
    const g = match(t, [who], ['Seed', 'Plain']); g.grow(1); const s = g.card('Sprout', 1); assert.ok(s); s.counters.white = 4; s.counters.blue = 1; g.go(); g.rest()
    assert.ok(!g.card('Sprout', 1)); const c = g.card('Seed', 1); assert.ok(!c.under); assert.equal(g.slot('Seed', 1), 'active'); assert.equal(c.counters.white, 4); assert.ok(!c.counters.blue, 'its conditions are over'); assert.ok([...g.pile(where, 1), ...g.hand(1)].includes('Sprout')); assert.ok(g.card('Plain', 1))
  }
  const g = match(t, ['Seed'], ['Plain'], {}, ['Undo']); g.grow(0); g.put(g.a, 'Undo', 1.32, -0.72, true); g.rest(); assert.ok(g.card('Seed')); assert.ok(g.hand().includes('Sprout')); const id = g.find(HAND, 'Sprout').id; g.a.do({ do: 'evolve', id, on: g.card('Seed').id }); assert.ok(!g.card('Sprout'), 'not again in this turn')
})
test("the opponent's Active Pokémon goes away with everything on it", t => {
  for (const [who, where] of [['Gust', HAND], ['Whirl', 'Deck'], ['Drop', 'Discard']] as const) { const g = match(t, [who], ['Plain', 'Next'], { b: ['Fire Energy'] }); g.go(); assert.ok(!g.card('Plain', 1)); const all = [...g.pile(where, 1), ...g.hand(1)]; assert.ok(all.includes('Plain') && all.includes('Fire Energy'), who) }
  const g = match(t, ['Lone'], ['Plain']); g.go(); assert.ok(g.card('Plain', 1), 'nobody is on the Bench'); const h = match(t, ['Lone'], ['Plain', 'Next']); h.go(); assert.ok(!h.card('Plain', 1))
  const l = match(t, ['Leave', 'Next'], ['Plain'], { a: ['Fire Energy'] }); l.go(); assert.deepEqual(l.pile('Deck').toSorted(), ['Fire Energy', 'Leave'])
})
test('Energy is shared out in any way, but not back to where it was', t => {
  const g = match(t, ['Share', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy', 'Water Energy', 'Grass Energy'] }); g.go(); g.pick('Fire Energy', 'Water Energy'); assert.match(g.q()!.hint!, /Fire Energy/); assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Next', 'Wet']); g.pick('Next'); assert.match(g.q()!.hint!, /Water Energy/); g.pick('Wet'); assert.ok(!g.q())
  assert.deepEqual(['Fire Energy', 'Water Energy', 'Grass Energy'].map(n => g.card(n).on), [g.card('Next').id, g.card('Wet').id, g.card('Share').id]); assert.equal(g.harm('Plain'), 20)
})
test('nobody is healed while a card forbids it', t => {
  for (const [foe, left] of [['Lock', 50], ['Plain', 20]] as const) { const g = match(t, ['Nurse'], [foe]); g.card('Nurse').counters.white = 5; g.use(g.card('Nurse').id); g.rest(); assert.equal(g.harm('Nurse', 0), left) }
})
test('an attack asks whether a card was played this turn', t => {
  for (const [play, n] of [[true, 50], [false, 10]] as const) { const g = match(t, ['Fan'], ['Plain'], {}, ['Cheer']); g.deck(['Next', 'Next']); if (play) g.put(g.a, 'Cheer', 1.32, -0.72, true); g.rest(); assert.equal(does(g), n) }
})
test('some Pokémon are left out', t => { const g = match(t, ['Picky'], ['Plain', 'Next', 'Wet']); g.go(); assert.deepEqual(['Plain', 'Next', 'Wet'].map(n => g.harm(n)), [0, 20, 0]) })
test('cards of different types: two of the same are refused', t => {
  const g = match(t, ['Rainbow'], ['Plain']); g.deck(['Fire Energy', 'Fire Energy', 'Water Energy', 'Lively Energy']); g.go(); assert.ok(g.q()!.cards!.filter(c => c.ok).every(c => c.front.name !== 'Lively Energy')); g.pick('Fire Energy', 'Fire Energy'); assert.ok(g.q()); assert.deepEqual(g.hand(), []); g.pick('Fire Energy', 'Water Energy'); assert.deepEqual(g.hand().toSorted(), ['Fire Energy', 'Water Energy'])
})
test('a chosen card lies on top of the shuffled deck, and nobody is told which', t => {
  const g = match(t, ['Stacker'], ['Plain']); g.deck(['Next', 'Wet', 'Seed', 'Balm']); g.go(); g.lines(g.b); g.pick('Wet'); assert.deepEqual(g.top(1), ['Wet']); assert.equal(g.pile('Deck').length, 4); assert.doesNotMatch(g.lines(g.b).join(), /Wet/)
  const h = match(t, ['Plain'], ['Plain'], {}, ['Fetch', 'Next', 'Balm']); h.deck(['Seed', 'Wet']); h.put(h.a, 'Fetch', 1.32, -0.72, true); h.lines(h.b); h.pick('Next'); assert.deepEqual([h.top(1), h.hand().toSorted()], [['Next'], ['Balm', 'Wet']]); assert.doesNotMatch(h.lines(h.b).join(), /Next|Wet/)
})
test('one Special Condition goes away, and the others stay', t => {
  const g = match(t, ['Doctor'], ['Plain']), c = g.card('Doctor'); c.counters.blue = 1; c.counters.red = 1; c.counters.white = 5; g.use(c.id); for (let i = 0; g.q() && g.q()!.choices[0].port !== 'special'; i++) { assert.ok(i < 5); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value }) }
  const q = g.q()!; assert.equal(q.choices.length, 2); g.a.do({ do: 'answer', step: q.step, port: 'special', value: q.choices[0].value }); assert.equal([c.counters.blue, c.counters.red].filter(Boolean).length, 1); assert.equal(g.harm('Doctor', 0), 20)
})
test('an exact number of heads, and Energy from the deck, are counted', t => {
  for (const [coins, n] of [[[true, false, false], 30], [[true, true, false], 80], [[true, true, true], 150], [[false, false, false], 10]] as const) assert.equal(does(match(t, ['Three'], ['Plain'], {}, [], [...coins])), n)
  const g = match(t, ['Cannon'], ['Plain']); g.deck(['Fire Energy', 'Next', 'Fire Energy', 'Water Energy', 'Fire Energy']); assert.equal(does(g), 100)
  for (const [n, damage] of [[3, 180], [4, 30]]) { const l = match(t, ['Low'], ['Plain']); l.deck(many('Next', n)); assert.equal(does(l), damage) }
})
test('for each heads, a card that is seen in the hand of the opponent is discarded', t => {
  const g = match(t, ['Claw'], ['Plain'], {}, [], [true, true, false]); g.deck(['Balm', 'Fetch', 'Undo', 'Next'], 1, HAND); g.go(); assert.ok(!g.q(g.b)); g.pick('Fetch'); g.pick('Undo'); assert.ok(!g.q()); assert.deepEqual(g.gone(1).toSorted(), ['Fetch', 'Undo'])
})
test('a plus in the cost of an attack asks for nothing by itself', t => assert.equal(does(match(t, ['Extra'], ['Plain'])), 60))
test('one limit can be for all abilities with a word in their name', t => {
  const g = match(t, ['One', 'Two'], ['Plain']); g.deck(many('Next', 5)); g.use(g.card('One').id); g.rest(); assert.equal(g.hand().length, 1); g.use(g.card('Two').id); g.rest(); assert.equal(g.hand().length, 1)
})
