import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const power = (text: string, more: Record<string, string> = {}) => mon(`Poke-Power: Trick. ${text}`, more), USE = 'Once during your turn (before your attack), you may', PLAY = 'When you play this Pokemon from your hand onto your Bench,', ON = '(Any cards attached to this Pokemon, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon.)', SEEN = 'reveal the top card of your deck. If that card is a basic Energy card, attach it to 1 of your Pokemon.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Fourth: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, Other: { ...mon(), Stage: 'Stage 1 - Third' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Twin Energy': { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' },
  Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Odd: { Stage: 'Trainer - Supporter', Text: 'Hum a song.' },
  Guest: power(`${USE} have your opponent reveal their hand. Put a Basic Pokemon you find there onto your opponent's Bench, and put 3 damage counters on that Pokemon.`), Grave: power(`${USE} put a Basic Pokemon from your opponent's discard pile onto their Bench.`),
  Some: power(`${USE} discard 1 Energy card from your hand. Then draw up to 3 cards from your deck.`), Pick: power(`${USE} flip a coin. If heads, choose Burned, Confused, or Poisoned. Your opponent's Active Pokemon is now affected by that Special Condition.`), Few: power(`${USE} have your opponent discard cards from their hand until they have 2 cards in their hand.`),
  Peek: power(`${USE} ${SEEN} If not, put the card back on top of your deck.`), Under: power(`${USE} draw a card from the bottom of your deck.`), Shuffler: power(`${USE} switch 1 of your face-down Prize cards with the top card of your deck.`), Weed: power(`${USE} choose 1 of your Benched Pokemon. Then, discard your other Benched Pokemon.`),
  Borrow: power(`${USE} look at your opponent's hand. If you do, choose a Supporter card you find there and use the effect of that card as the effect of this power.`), Load: power(`${USE} discard a Supporter card from your hand and use the effect of that card as the effect of this power.`), Shape: power(`${USE} switch this Pokemon with a Plain in your hand. ${ON}`), Tint: power(`${USE} choose 1 of the Defending Pokemon. This Pokemon is the same type as that Pokemon (all if that Pokemon is more than 1 type) until the end of your turn.`),
  Sinker: power(`Once during your turn (before your attack), if this Pokemon is on your Bench, you may draw a card. Then, discard all cards attached to this Pokemon and put this Pokemon on the bottom of your deck.`), Pit: mon("Ability: Pit. Whenever your opponent's Active Pokemon moves to the Bench during their turn, place 2 damage counters on that Pokemon."), Haze: mon("Ability: Haze. As long as this Pokemon is in the Active Spot, whenever your opponent's Active Pokemon moves to the Bench during their turn, their new Active Pokemon is now Confused."),
  Reload: mon('Ability: Reload. Once during your turn, when this Pokemon moves from the Active Spot to your Bench, you may use this Ability. Attach up to 2 Basic [W] Energy cards from your hand to this Pokemon. | [C] Tap: 10 damage.', { 'Retreat Cost': '0' }), Runner: mon(undefined, { 'Retreat Cost': '0' }), Biter: mon("Pokemon Power: Bite. When you play Biter from your hand, you may choose 1 of your opponent's Pokemon. This power does 20 damage to that Pokemon. (Don't apply Weakness and Resistance.)"),
  Rock: mon("Poke-Body: Rock. When you attach a [F] Energy card from your hand to Rock (excluding effects of attacks or Poke-Powers), search your deck for a card that evolves from Rock and put it onto Rock (this counts as evolving Rock). Shuffle your deck afterward."), 'Fighting Energy': { Stage: 'Energy' }, Cliff: { ...mon(), Stage: 'Stage 1 - Rock' }, Rooted: { ...mon('[C] Whip: 10+ damage. If Seed is anywhere under Rooted, this attack does 40 more damage.'), Stage: 'Stage 1 - Seed' },
  Fuel: mon('Ability: Guard. If this Pokemon has any basic Energy attached to it, it takes 20 less damage from attacks (after applying Weakness and Resistance).'), Hitter: mon('[C] Hit: 50 damage.'), Killer: mon('[C] Hit: 100 damage.'), Swapper: mon("[C] Leave: 10 damage. Switch this Pokemon with 1 of your Benched Pokemon."), Loyal: { ...mon("Ability: Bark. When you play this Pokemon from your hand to evolve 1 of your Pokemon during your turn, you may discard a random card from your opponent's hand. If this Pokemon is your Active Pokemon and is Knocked Out by damage from an opponent's attack, you may discard a random card from your opponent's hand."), Stage: 'Stage 1 - Seed' },
  Dash: power('Once during your turn (before your attack), if this Pokemon is on your Bench, you may flip a coin. If heads, move all Energy cards attached to your Active Pokemon to this Pokemon. If you do, switch this Pokemon with that Active Pokemon.'), Shy: power("At any time during your turn (before your attack), you may return this Pokemon to your hand. (Discard all cards attached to this Pokemon.) This power can't be used the turn you put this Pokemon into play or if this Pokemon is affected by a Special Condition."), Letter: power(`Once during your turn (before your attack), if you have Letter, Wet, and Next on your Bench, you may draw a card.`),
  Behind: { Stage: 'Trainer - Supporter', Text: 'You can play this card only if you have more Prize cards left than your opponent. Each player shuffles their hand into their deck. Then, draw 6 cards. Your opponent draws 3 cards.' }, Burner: mon('Pokemon Power: Burn. As often as you like during your turn (before your attack), you may turn all Energy attached to Burner into [R] Energy for the rest of the turn. | [R][R] Blaze: 60 damage.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), give = (names: string[], seat = 0, zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const ans = (port: string, value?: number, v = g.a) => v.do({ do: 'answer', step: g.q(v)!.step, port, ...(value === undefined ? {} : { value }) })
  const use = (n: string) => { g.a.do({ do: 'ability', id: g.card(n).id }); if (g.q()?.choices[0]?.port === 'power') ans('power', g.q()!.choices[0].value) }
  const bench = (n: string, x = 3) => g.put(g.a, n, BENCH[0] + x * 0.66, BENCH[1], true), tie = (what: string, to: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(h => h.front.name === what)!.id], to: g.card(to).id })
  const attack = (v = g.a) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); if (g.q(v)?.choices[0]?.port === 'attack') ans('attack', g.q(v)!.choices[0].value, v) }
  return { ...g, pile, give, ans, use, bench, tie, attack, deck: rules.deck!, discard: rules.discard!, log: () => g.data.prints.length, hand: (seat = 0) => pile(HAND, seat) }
}

test("a Basic Pokémon from the opponent's hand comes to their Bench with damage counters on it", t => {
  const g = match(t, ['Guest'], ['Plain']); g.give(['Next', 'Cheer', 'Sprout'], 1); g.use('Guest'); assert.equal(g.slot('Next', 1), 'bench'); assert.equal(g.harm('Next'), 30); assert.deepEqual(g.hand(1).toSorted(), ['Cheer', 'Sprout'])
  const h = match(t, ['Guest'], ['Plain']); h.give(['Next', 'Third'], 1); h.use('Guest'); assert.deepEqual(h.q()!.cards!.map(c => c.front.name).toSorted(), ['Next', 'Third'], 'you choose'); h.pick('Third'); assert.equal(h.harm('Third'), 30); assert.ok(!h.card('Next', 1))
  const f = match(t, ['Guest'], ['Plain', 'Wet', 'Seed', 'Fourth', 'Third', 'Runner']); f.give(['Next'], 1); f.use('Guest'); assert.deepEqual(f.hand(1), ['Next'], 'their Bench is full')
  const d = match(t, ['Grave'], ['Plain']); d.give(['Next', 'Cheer'], 1, d.discard); d.use('Grave'); assert.equal(d.slot('Next', 1), 'bench'); const n = match(t, ['Grave'], ['Plain']); n.use('Grave'); assert.match(n.said() ?? '', /nothing/)
})
test('one draws as many cards as one likes, but only for what it costs', t => {
  const g = match(t, ['Some'], ['Plain'], {}, ['Fire Energy']); g.give(['Next', 'Next', 'Next', 'Next'], 0, g.deck); g.use('Some'); assert.deepEqual(g.q()!.choices.map(c => c.value), [3, 2, 1, 0]); g.ans('n', 2); assert.equal(g.hand().length, 2)
  const h = match(t, ['Some'], ['Plain'], {}, ['Cheer']); h.give(['Next'], 0, h.deck); h.use('Some'); assert.deepEqual(h.hand(), ['Cheer'], 'there is no Energy to discard'); assert.match(h.said() ?? '', /would do nothing/)
})
test('one of several Special Conditions is chosen', t => {
  const g = match(t, ['Pick'], ['Plain']); g.use('Pick'); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Burned', 'Confused', 'Poisoned']); const c = g.q()!.choices[1]; g.ans(c.port, c.value); assert.equal(g.card('Plain', 1).turn, 2)
  const h = match(t, ['Pick'], ['Plain'], {}, [], [false]); h.use('Pick'); assert.equal(h.q() ?? null, null)
})
test('the opponent chooses what to discard down to so many cards', t => {
  const g = match(t, ['Few'], ['Plain']); g.give(['Next', 'Cheer', 'Sprout', 'Third'], 1); g.use('Few'); assert.ok(!g.q()?.cards, 'their hand is not shown'); assert.equal(g.q(g.b)!.cards!.length, 4); const ids = g.q(g.b)!.cards!.slice(0, 2).map(c => c.id); g.b.do({ do: 'answer', step: g.q(g.b)!.step, port: 'pick', ids }); assert.equal(g.hand(1).length, 2); assert.equal(g.pile(g.discard, 1).length, 2)
  const h = match(t, ['Few'], ['Plain']); h.give(['Next'], 1); h.use('Few'); assert.deepEqual(h.hand(1), ['Next'])
})
test('the top card of the deck is shown, and stays there if it is no Energy', t => {
  const g = match(t, ['Peek'], ['Plain']); g.give(['Next', 'Fire Energy'], 0, g.deck); g.use('Peek'); assert.equal(g.card('Fire Energy').on, g.card('Peek').id); assert.deepEqual(g.pile(g.deck), ['Next'])
  const h = match(t, ['Peek'], ['Plain']); h.give(['Next', 'Twin Energy'], 0, h.deck); h.use('Peek'); assert.deepEqual(h.pile(h.deck), ['Next', 'Twin Energy'])
  const u = match(t, ['Under'], ['Plain']); u.give(['Next', 'Third'], 0, u.deck); u.use('Under'); assert.deepEqual(u.hand(), ['Next'])
})
test('a face-down Prize card and the top card of the deck change places, and nobody is told', t => {
  const g = match(t, ['Shuffler'], ['Plain']), zone = g.room.game.rules.zones.find(z => /Prize/i.test(z.label))!.key; g.give(['Next'], 0, g.deck); g.use('Shuffler'); assert.deepEqual(g.pile(g.deck), ['Next'], 'there is no Prize card')
  g.give(['Third'], 0, zone); g.use('Shuffler'); assert.deepEqual(g.pile(g.deck), ['Third']); assert.deepEqual(g.pile(zone), ['Next']); assert.ok(!g.data.seats[0].piles[zone][0].up)
})
test('all but the chosen ones on the Bench are discarded', t => {
  const g = match(t, ['Weed', 'Next', 'Third', 'Fourth'], ['Plain']); g.use('Weed'); g.pick('Third'); assert.deepEqual(['Next', 'Third', 'Fourth'].map(n => !!g.card(n)), [false, true, false]); assert.ok(g.card('Weed'))
})
test('an ability does what a Supporter card says', t => {
  const g = match(t, ['Borrow'], ['Plain']); g.give(['Next', 'Next'], 0, g.deck); g.give(['Cheer', 'Next'], 1); g.use('Borrow'); assert.equal(g.hand().length, 2); assert.ok(g.hand(1).includes('Cheer'), 'the card stays there')
  const h = match(t, ['Load'], ['Plain'], {}, ['Cheer']); h.give(['Next', 'Next'], 0, h.deck); h.use('Load'); assert.deepEqual(h.hand(), ['Next', 'Next']); assert.deepEqual(h.pile(h.discard), ['Cheer'])
  const o = match(t, ['Load'], ['Plain'], {}, ['Odd']); o.use('Load'); assert.deepEqual(o.pile(o.discard), ['Odd']); assert.equal(o.q() ?? null, null)
})
test('a card of the hand takes the place of one in play', t => {
  const g = match(t, ['Shape'], ['Plain'], { a: ['Fire Energy'] }, ['Plain']); g.card('Shape').counters.white = 3; g.use('Shape'); assert.equal(g.slot('Plain'), 'active'); assert.equal(g.harm('Plain', 0), 30); assert.equal(g.card('Fire Energy').on, g.card('Plain').id); assert.deepEqual(g.hand(), ['Shape'])
  const h = match(t, ['Shape'], ['Plain']); h.use('Shape'); assert.match(h.said() ?? '', /nothing/)
})
test('a card goes under the deck without what was attached to it', t => {
  const g = match(t, ['Plain', 'Sinker'], ['Plain'], {}, ['Fire Energy']); g.give(['Next', 'Third'], 0, g.deck); g.tie('Fire Energy', 'Sinker'); g.use('Sinker'); assert.deepEqual(g.pile(g.deck), ['Sinker', 'Next']); assert.deepEqual(g.pile(g.discard), ['Fire Energy'])
})
test('it takes the types of another Pokémon for the turn', t => {
  const g = match(t, ['Tint'], ['Wet']); g.use('Tint'); assert.match(JSON.stringify(g.data.marks), /"types":\["W"\]/)
})
test('something happens when a Pokémon leaves the Active Spot, also by an attack that ends the turn', t => {
  const g = match(t, ['Runner', 'Next'], ['Plain', 'Pit']); g.away(); g.ans('yes'); assert.equal(g.slot('Runner'), 'bench'); assert.equal(g.harm('Runner', 0), 20); assert.equal(g.harm('Next', 0), 0)
  const h = match(t, ['Runner', 'Next'], ['Haze']); h.away(); h.ans('yes'); assert.equal(h.card('Next').turn, 2); const b = match(t, ['Runner', 'Next'], ['Plain', 'Haze']); b.away(); b.ans('yes'); assert.equal(b.card('Next').turn, 0, 'only from the Active Spot')
  const s = match(t, ['Swapper', 'Next'], ['Plain', 'Pit'], { a: ['Fire Energy'] }), { turn } = s.data, n = turn.n; s.attack(); assert.equal(s.harm('Swapper', 0), 20); assert.equal(turn.n, n + 1, 'the turn goes on after that')
  const r = match(t, ['Reload', 'Next'], ['Plain'], {}, ['Water Energy']); r.away(); r.ans('yes'); r.ans('yes'); if (r.q()?.cards) r.pick('Water Energy'); assert.equal(r.card('Water Energy').on, r.card('Reload').id)
})
test('something happens when a card is played from the hand, to the Bench or to evolve', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Biter']); g.bench('Biter'); g.ans('yes'); assert.equal(g.harm('Plain'), 20)
})
test('Energy that a player attaches makes it evolve, but not twice', t => {
  const g = match(t, ['Rock'], ['Plain'], {}, ['Fighting Energy']); g.give(['Cliff', 'Next'], 0, g.deck); g.tie('Fighting Energy', 'Rock'); g.pick('Cliff'); assert.equal(g.slot('Cliff'), 'active')
  const h = match(t, ['Rock'], ['Plain'], {}, ['Fire Energy']); h.give(['Cliff'], 0, h.deck); h.tie('Fire Energy', 'Rock'); assert.equal(h.q() ?? null, null, 'the wrong type')
})
test('an ability also works when its Pokémon is Knocked Out in the Active Spot', t => {
  for (const [front, asked] of [[true, true], [false, false]] as const) {
    const g = match(t, ['Seed', 'Next'], ['Killer', 'Next'], { b: ['Fire Energy'] }, ['Loyal']); g.a.do({ do: 'evolve', id: g.a.hand()[0].id, on: g.card('Seed').id }); while (g.q()) g.ans('no'); if (!front) { g.away(); while (g.q()) g.ans(g.q()!.choices[0].port) }
    g.give(['Cheer'], 1); g.a.do({ do: 'turnto', by: 1 }); g.attack(g.b); if (asked) { assert.ok(g.q(), 'it is asked'); g.ans('yes'); assert.deepEqual(g.hand(1).filter(n => n === 'Cheer'), []) } else assert.ok(g.hand(1).includes('Cheer'))
  }
})
test('what lies under it, basic Energy on it, and who is on the Bench make a difference', t => {
  const g = match(t, ['Seed'], ['Plain'], { a: ['Fire Energy'] }, ['Rooted']); g.a.do({ do: 'evolve', id: g.a.hand()[0].id, on: g.card('Seed').id }); g.attack(); assert.equal(g.harm('Plain'), 50); const p = match(t, ['Rooted'], ['Plain'], { a: ['Fire Energy'] }); p.attack(); assert.equal(p.harm('Plain'), 10)
  for (const [fuel, left] of [['Fire Energy', 30], ['Twin Energy', 50]] as const) { const f = match(t, ['Hitter'], ['Fuel'], { a: ['Fire Energy'], b: [fuel] }); f.attack(); assert.equal(f.harm('Fuel'), left, fuel) }
  for (const [with_, n] of [[['Next', 'Wet'], 1], [['Next'], 0]] as const) { const l = match(t, ['Plain', 'Letter', ...with_], ['Plain']); l.give(['Third'], 0, l.deck); l.use('Letter'); assert.equal(l.hand().length, n) }
})
test('"if you do" after tails is about nothing', t => {
  for (const [coin, slot] of [[true, 'active'], [false, 'bench']] as const) { const g = match(t, ['Plain', 'Dash'], ['Plain'], { a: ['Fire Energy'] }, [], [coin]); g.use('Dash'); assert.equal(g.slot('Dash'), slot) }
})
test('it goes back to the hand, but not in the turn in which it came', t => {
  const g = match(t, ['Plain', 'Shy'], ['Plain']); g.use('Shy'); assert.deepEqual(g.hand(), ['Shy']); g.bench('Shy'); g.use('Shy'); assert.deepEqual(g.hand(), [], 'it just came')
})
test('its Energy is of another type for the turn', t => {
  const g = match(t, ['Burner'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); g.a.do({ do: 'attack' }); assert.equal(g.harm('Plain'), 0); g.use('Burner'); g.a.do({ do: 'attack' }); if (g.q()) g.ans('attack', 0); assert.equal(g.harm('Plain'), 60)
})
test('who draws how many cards is not mixed up', () => {
  const read = (text: string, hp = '') => readPokemon({ name: 'Zed', text, hp })
  assert.deepEqual((read(CARDS.Behind.Text)[0] as { steps: unknown }).steps, [{ do: 'by', who: 'each', steps: [{ do: 'shuffle in', from: { zone: 'hand', who: 'them' } }] }, { do: 'draw', n: 6 }, { do: 'by', who: 'opponent', steps: [{ do: 'draw', n: 3 }] }])
})
