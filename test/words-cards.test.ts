import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '300', Type: 'Fire', Text, ...more }), item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const MIX = 'Then, shuffle your deck.', SPREAD = 'to your Benched Pokemon in any way you like.', LOST = 'Lost Zone', PRIZES = 'Prizes'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lively Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Trinket: item('Draw a card.'),
  Lucky: mon(`[C] Luck: Flip 3 coins. Attach a number of Basic Energy cards up to the number of heads from your discard pile ${SPREAD}`), Finder: mon(`[C] Seek: Search your deck for a number of cards up to the number of your Benched Pokemon and put them into your hand. ${MIX}`),
  Miller: mon('[C] Mill: 90+ damage. Discard the top card of your deck. If that card is a [R] Energy card, this attack does 90 more damage.'), Both: mon("[C] Both: 20x damage. Discard the top card of each player's deck. This attack does 20 damage times the number of Energy cards discarded in this way."),
  Shower: mon('[C] Show: 40+ damage. Reveal the top 4 cards of your deck. This attack does 40 more damage for each [W] Energy you find there. Shuffle the revealed cards back into your deck.'), Payer: mon("[C] Pay: 140 damage. Discard a card from your hand. If you can't, this attack does nothing."),
  Trimmer: mon("[C] Trim: 60 damage. Discard random cards from your opponent's hand until they have 3 cards in their hand."), Sender: mon("[C] Send: Your opponent reveals their hand. Choose a card you find there and put it on the bottom of their deck."), Mixer: mon("[C] Mix: Look at your opponent's hand and choose 1 card, then have your opponent shuffle that card into their deck."),
  Sink: mon("[C] Sink: Put a Special Energy attached to 1 of your opponent's Pokemon in the Lost Zone."), Count: item(`You can use this card only if you have 7 or more cards in the Lost Zone. Search your deck for a card and put it into your hand. ${MIX}`), Give: item('Put 2 cards from your hand in the Lost Zone. If you do, draw a card.'), Five: item('Look at the top 5 cards of your deck and put 3 of them into your hand. Put the other cards in the Lost Zone.'),
  Peek: item('Draw 2 cards. Look at your face-down Prize cards.'), Taker: mon('[C] Take: Discard all Energy from this Pokemon, and take a Prize card.'), Ahead: mon('[C] Ahead: 70 damage. If you have less Prize cards left than your opponent, this attack does 40 damage to each of your Pokemon.'), Level: mon('[C] Level: 20+ damage. If you and your opponent have a different number of Prize cards left, this attack does 20 more damage.'),
  User: mon("[C] Use: Search your opponent's discard pile for a Supporter card and use the effects of that card as the effect of this attack. (The Supporter card remains in your opponent's discard pile.)"), Heir: mon('[C] Heir: Choose an attack from a [W] Pokemon in your discard pile and use it as this attack.'),
  Grower: mon(`[C] Grow: Search your deck for a card that evolves from 1 of your Benched Pokemon and put that card on that Pokemon. (This counts as evolving that Pokemon.) ${MIX}`),
  Filler: mon("[C] Fill: Your opponent reveals their hand. Put up to 2 Basic Pokemon you find there onto your opponent's Bench."), Cheap: mon('[C][C][C] Cheap: 120 damage. If you have no cards in your hand, this attack can be used for [R].'), Below: mon('[C] Below: Draw a card from the bottom of your deck.'), Back: mon('[C] Back: 140 damage. Return 2 [R] Energy attached to this Pokemon to your hand.'),
  Cap: mon('[C] Cap: 10+ damage. This attack does 20 more damage for each Pokemon in your discard pile. You can\'t add more than 50 damage in this way.'), Empty: mon("[C] Empty: This attack does 30 damage to each of your opponent's Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) If you have any cards in your hand, this attack does nothing."),
  Refill: item('Each player shuffles their hand into their deck. Then, draw 3 cards. Your opponent draws 1 cards.'),
}
const many = (name: string, n: number) => Array<string>(n).fill(name)
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  // The table of the tests has no Lost Zone of its own.
  rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST }); for (const s of Object.values(g.data.seats)) s.piles[LOST] = []
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  /** Says yes to what may be done, and takes the first cards that are offered. */
  const rest = () => { for (let i = 0; g.q(); i++) { assert.ok(i < 9, g.q()!.hint); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  return { ...g, go, rest, pile, add, play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), hand: (seat = 0) => pile(HAND, seat).toSorted(), gone: (seat = 0) => pile(rules.discard!, seat).toSorted(), cards: () => g.q()?.cards?.map(c => c.front.name).toSorted() }
}

test('as many cards as there were heads, and not one more', t => {
  const g = match(t, ['Lucky', 'Next'], ['Plain'], {}, [], [true, false, true]); g.add(many('Fire Energy', 3), 0, 'Discard'); g.go(); assert.equal(g.q()!.most, 2); g.pick('Fire Energy', 'Fire Energy'); g.rest(); assert.equal(g.gone().length, 1); assert.equal(g.card('Fire Energy').on, g.card('Next').id)
  const h = match(t, ['Lucky', 'Next'], ['Plain'], {}, [], [false]); h.add(['Fire Energy'], 0, 'Discard'); h.go(); assert.ok(!h.q()); assert.equal(h.gone().length, 1)
  const s = match(t, ['Finder', 'Next', 'Wet'], ['Plain']); s.add(['Cheer', 'Trinket', 'Seed']); s.go(); assert.equal(s.q()!.most, 2); s.pick('Cheer', 'Seed'); assert.deepEqual(s.hand(), ['Cheer', 'Seed'])
})
test('the damage depends on what was discarded from the top of a deck', t => {
  for (const [top, n] of [['Fire Energy', 180], ['Water Energy', 90]] as const) { const g = match(t, ['Miller'], ['Plain']); g.add([top]); g.go(); assert.equal(g.harm('Plain'), n); assert.deepEqual(g.gone(), [top]) }
  const g = match(t, ['Both'], ['Plain']); g.add(['Fire Energy']); g.add(['Water Energy'], 1); g.go(); assert.equal(g.harm('Plain'), 40); assert.deepEqual([g.gone(), g.gone(1)], [['Fire Energy'], ['Water Energy']])
})
test('cards are revealed from the top, counted and shuffled back', t => {
  const g = match(t, ['Shower'], ['Plain']); g.add(['Water Energy', 'Next', 'Water Energy', 'Fire Energy', 'Water Energy']); g.go(); g.rest(); assert.equal(g.harm('Plain'), 120); assert.equal(g.pile('Deck').length, 5); assert.match(g.lines(g.b).join(), /Water Energy/)
})
test('without the card to discard, an attack does nothing', t => {
  const g = match(t, ['Payer'], ['Plain'], {}, ['Next']); g.go(); g.rest(); assert.equal(g.harm('Plain'), 140); assert.deepEqual(g.gone(), ['Next']); const h = match(t, ['Payer'], ['Plain']); h.go(); assert.equal(h.harm('Plain'), 0)
  for (const [hand, n] of [[['Next'], 0], [[], 30]] as const) { const e = match(t, ['Empty'], ['Plain', 'Wet'], {}, [...hand]); e.go(); assert.deepEqual([e.harm('Plain'), e.harm('Wet')], [n, n], 'said last, but it counts for the damage before') }
})
test("cards leave the opponent's hand, for their own piles", t => {
  const g = match(t, ['Trimmer'], ['Plain']); g.add(many('Next', 5), 1, HAND); g.go(); assert.ok(!g.q()); assert.equal(g.hand(1).length, 3); assert.equal(g.gone(1).length, 2); assert.equal(g.harm('Plain'), 60)
  for (const who of ['Sender', 'Mixer']) { const h = match(t, [who], ['Plain']); h.add(['Next', 'Cheer'], 1, HAND); h.add(many('Seed', 3), 1); h.go(); if (h.cards()) h.pick('Cheer'); assert.equal(h.hand(1).length, 2, 'one card less, and one drawn for their turn'); assert.equal([...h.pile('Deck', 1), ...h.hand(1)].filter(c => c === 'Cheer').length, 1); assert.equal(h.pile('Deck', 1).length, 3); assert.deepEqual([h.pile('Deck'), h.gone(1)], [[], []]); if (who === 'Sender') assert.equal(h.pile('Deck', 1)[0], 'Cheer') }
})
test('the Lost Zone takes cards, and is counted', t => {
  const g = match(t, ['Sink'], ['Plain'], { b: ['Fire Energy', 'Lively Energy'] }); g.go(); g.rest(); assert.deepEqual(g.pile(LOST, 1), ['Lively Energy']); assert.ok(g.card('Fire Energy', 1)); assert.ok(!g.card('Lively Energy', 1))
  const h = match(t, ['Plain'], ['Plain'], {}, ['Give', 'Next', 'Wet', 'Seed']); h.add(['Trinket']); h.play('Give'); h.lines(h.b); h.pick('Next', 'Wet'); assert.deepEqual(h.pile(LOST).toSorted(), ['Next', 'Wet']); assert.deepEqual(h.hand(), ['Seed', 'Trinket'])
  const f = match(t, ['Plain'], ['Plain'], {}, ['Five']); f.add(['Seed', 'Next', 'Wet', 'Cheer', 'Trinket']); f.play('Five'); f.pick('Next', 'Wet', 'Cheer'); assert.deepEqual([f.hand(), f.pile(LOST).toSorted()], [['Cheer', 'Next', 'Wet'], ['Seed', 'Trinket']])
  for (const [n, may] of [[7, true], [6, false]] as const) { const c = match(t, ['Plain'], ['Plain'], {}, ['Count']); c.add(many('Next', n), 0, LOST); c.add(['Cheer']); c.play('Count'); c.rest(); assert.equal(c.hand().includes('Cheer'), may, String(n)) }
})
test('only who looks at the Prize cards sees them', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Peek']); g.add(['Wet', 'Seed'], 0, PRIZES); g.add(['Next', 'Next']); g.lines(g.b); g.play('Peek'); assert.deepEqual(g.cards(), ['Seed', 'Wet']); assert.ok(!g.q(g.b)?.cards?.length); assert.doesNotMatch(g.lines(g.b).join(), /Wet|Seed/); assert.deepEqual(g.pile(PRIZES), ['Wet', 'Seed'])
})
test('a Prize card is taken without a knock-out, and the number of them is compared', t => {
  const g = match(t, ['Taker'], ['Plain'], { a: ['Fire Energy'] }); g.add(['Wet', 'Wet'], 0, PRIZES); g.add(['Next'], 1, PRIZES); g.go(); g.rest(); assert.deepEqual([g.hand(), g.pile(PRIZES)], [['Wet'], ['Wet']]); assert.deepEqual(g.gone(), ['Fire Energy'])
  for (const [mine, theirs, n, back] of [[1, 2, 40, 40], [2, 1, 40, 0], [2, 2, 20, 0]]) {
    const prizes = (who: string) => { const h = match(t, [who], ['Plain']); h.add(many('Next', mine), 0, PRIZES); h.add(many('Next', theirs), 1, PRIZES); h.go(); h.rest(); return h }
    assert.equal(prizes('Level').harm('Plain'), n); assert.equal(prizes('Ahead').harm('Ahead', 0), back)
  }
})
test('an attack uses the effect of a card that stays where it is', t => {
  const g = match(t, ['User'], ['Plain']); g.add(['Cheer', 'Trinket'], 1, 'Discard'); g.add(['Next', 'Wet', 'Seed']); g.go(); g.rest(); assert.equal(g.hand().length, 2); assert.deepEqual(g.gone(1), ['Cheer', 'Trinket'])
  const h = match(t, ['Heir'], ['Plain']); h.add(['Wet', 'Next'], 0, 'Discard'); h.go(); h.rest(); assert.equal(h.harm('Plain'), 50); assert.equal(h.gone().length, 2); const e = match(t, ['Heir'], ['Plain']); e.add(['Next'], 0, 'Discard'); e.go(); e.rest(); assert.equal(e.harm('Plain'), 0)
})
test('a Pokémon on the Bench evolves from the deck', t => {
  const g = match(t, ['Grower', 'Seed', 'Next'], ['Plain']); g.add(['Wet', 'Sprout']); g.go(); g.rest(); assert.ok(g.card('Sprout')); assert.equal(g.slot('Sprout'), 'bench'); assert.deepEqual(g.pile('Deck'), ['Wet'])
})
test("Basic Pokémon from the opponent's hand come to their own Bench", t => {
  const g = match(t, ['Filler'], ['Plain']); g.add(['Next', 'Wet', 'Sprout', 'Cheer'], 1, HAND); g.go(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Wet']); g.pick('Next', 'Wet'); assert.equal(g.slot('Next', 1), 'bench'); assert.equal(g.slot('Wet', 1), 'bench'); assert.ok(!g.card('Next')); assert.deepEqual(g.hand(1), ['Cheer', 'Sprout'])
  const h = match(t, ['Filler'], ['Plain', ...many('Seed', 5)]); h.add(['Next'], 1, HAND); h.go(); h.rest(); assert.deepEqual(h.hand(1), ['Next'], 'no room')
})
test('an attack is cheaper while something is so', t => {
  for (const [hand, n] of [[[], 120], [['Next'], 0]] as const) { const g = match(t, ['Cheap'], ['Plain'], { a: ['Fire Energy'] }, [...hand]); g.a.do({ do: 'attack' }); g.rest(); assert.equal(g.harm('Plain'), n) }
})
test('from below the deck, and back to the hand', t => {
  const g = match(t, ['Below'], ['Plain']); g.add(['Wet', 'Next', 'Seed']); g.go(); assert.deepEqual([g.hand(), g.pile('Deck')], [['Wet'], ['Next', 'Seed']])
  const h = match(t, ['Back'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] }); h.go(); h.rest(); assert.deepEqual(h.hand(), ['Fire Energy', 'Fire Energy']); assert.ok(h.card('Water Energy')); assert.equal(h.harm('Plain'), 140)
})
test('there is a limit to what is added', t => { for (const [n, all] of [[2, 50], [5, 60]]) { const g = match(t, ['Cap'], ['Plain']); g.add(many('Next', n), 0, 'Discard'); g.go(); assert.equal(g.harm('Plain'), all) } })
test('both shuffle their hands away, and each draws their own number', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Refill', 'Next']); g.add(many('Wet', 6)); g.add(many('Seed', 6), 1); g.add(['Next', 'Next'], 1, HAND); g.play('Refill'); g.rest(); assert.deepEqual([g.hand().length, g.hand(1).length], [3, 1])
})
