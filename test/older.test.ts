import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const MIX = 'Look at the top 3 cards of', BACK = 'and put them back on top of', ONCE = "(You can't use more than 1 VSTAR Power in a game.)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Weak: mon(undefined, { HP: '40' }), Grown: { ...mon(), Stage: 'Stage 1 - Sprout' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Potion: { Stage: 'Trainer - Item', Text: 'Heal 30 damage from 1 of your Pokemon.' }, Charm: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +10 HP.' },
  Seer: mon(`[C] See: ${MIX} your deck ${BACK} your deck in any order.`), Spy: mon(`[C] Spy: ${MIX} your opponent's deck ${BACK} their deck in any order.`), Either: mon("[C] Look: Look at the top 2 cards of either player's deck and put them back on top of that player's deck in any order."),
  Digger: mon('[C] Dig: Discard the top 4 cards of your deck. If any of those cards are [R] Energy cards, attach them to this Pokemon.'), Thief: mon("[C] Grab: Choose 1 card from your opponent's hand without looking and discard it."),
  Slim: mon('[C] Slim: 10+ damage. If this Pokemon has less Energy attached to it than the Defending Pokemon, this attack does 40 more damage.'), Even: mon('[C] Even: 10+ damage. If this Pokemon and the Defending Pokemon have the same amount of Energy attached, this attack does 40 more damage.'),
  Hurt: mon('[C] Rage: 10+ damage. If this Pokemon has at least 3 damage counters on it, this attack does 40 more damage.'), Mean: mon('[C] Hex: 10+ damage. This attack does 20 more damage for each Special Condition affecting the Defending Pokemon.'),
  Mixed: mon('[C] Mix: 10+ damage. This attack does 20 more damage for each different type of Pokemon on your Bench.'), Gear: mon('[C] Gear: 10+ damage. This attack does 20 more damage for each Pokemon Tool attached to this Pokemon.'),
  Star: mon(`[C] Star Fall: 100 damage. ${ONCE} | [C] Nudge: 10 damage.`), Glow: mon(`Ability: Star Glow. During your turn, you may draw 2 cards. ${ONCE} | [C] Star Fall: 100 damage. ${ONCE}`),
  Jam: mon("[C] Jam: 10 damage. Your opponent can't play any Item cards from their hand during their next turn."), Bare: mon('[C] Slam: 30 damage. Flip a coin. If heads, this attack does 10 more damage.'),
  Shove: mon("[C] Shove: Switch the Defending Pokemon with 1 of your opponent's Benched Pokemon. The Defending Pokemon is now Confused."), Friend: mon('[C] Team: 10+ damage. If Wet is in play, this attack does 40 more damage.'),
  Lull: mon('[C] Lull: Both this Pokemon and the Defending Pokemon are now Asleep.'), Wild: mon('[C] Wild: 30+ damage. You may do 30 damage plus 20 more damage. If you do, this Pokemon does 20 damage to itself.'),
  Pump: mon("[C] Pump: 10+ damage. This attack does 10 more damage for each [R] Energy attached to this Pokemon but not used to pay for this attack's Energy cost. Extra [R] Energy after the 2nd doesn't count."), Sprout: mon('[C] Grow: Search your deck for a card that evolves from this Pokemon and put it onto this Pokemon. (This counts as evolving this Pokemon.) Shuffle your deck afterward.'),
  Twin: mon("[C] Twin: Choose 2 of your opponent's Benched Pokemon. This attack does 20 damage to each of them. (Don't apply Weakness and Resistance for Benched Pokemon.)"), Smith: mon('[C] Mend: Search your discard pile for a [R] Energy card and attach it to 1 of your Pokemon.'), Tidy: mon("[C] Tidy: Discard all Pokemon Tools and Special Energy from all of your opponent's Pokemon."),
}
const many = (name: string, n: number) => Array<string>(n).fill(name)
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], heads = true) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; game.coin = () => heads
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const choose = (value?: number) => { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(value === undefined ? {} : { value }) }) }
  // Begins an attack and leaves what it asks to the test.
  const go = (n = '') => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const { port, value } = g.q()!.choices.find(c => c.label.includes(n))!; g.a.do({ do: 'answer', step: g.q()!.step, port, value }) }
  /** Answers what is still asked with the first that is offered. */
  const rest = () => { for (let i = 0; g.q(); i++) { assert.ok(i < 9, g.q()!.hint); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  return { ...g, rest, pile, choose, go, top: (n: number, seat = 0) => pile(rules.deck!, seat).slice(-n).reverse(), deck: (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), hand: (seat = 0) => pile(HAND, seat), gone: (seat = 0) => pile(rules.discard!, seat) }
}
/** The damage of the attack, which has to be the only thing that hurts. */
const does = (g: ReturnType<typeof match>, foe = 'Plain') => { g.go(); g.rest(); return g.harm(foe) }

test('the top cards of a deck are put back in the order that was chosen, and only the one who looks sees them', t => {
  for (const [who, seat] of [['Seer', 0], ['Spy', 1]] as const) {
    const g = match(t, [who], ['Plain']); g.deck(['Weak', 'Next', 'Wet', 'Fire Energy'], seat); const [x, y, z] = g.top(3, seat); g.go(); assert.deepEqual(g.q()!.cards!.map(c => c.front.name), [x, y, z]); assert.ok(!g.q(g.b))
    g.pick(z); g.pick(x); assert.deepEqual([...(seat ? g.hand(1) : []), ...g.top(4, seat)], [z, x, y, 'Weak'], 'the opponent has drawn the first of them by now'); for (const v of [g.a, g.b]) assert.doesNotMatch(g.lines(v).join(), new RegExp([x, y, z].join('|')))
  }
  const g = match(t, ['Either'], ['Plain']); g.deck(['Weak', 'Next', 'Wet'], 0); g.deck(['Weak', 'Next', 'Wet'], 1); g.go(); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Your deck', "Your opponent's deck"]); g.choose(2); g.pick('Next'); assert.deepEqual([[...g.hand(1), ...g.top(1, 1)], g.top(2)], [['Next', 'Wet'], ['Wet', 'Next']])
  const h = match(t, ['Seer'], ['Plain']); h.deck(['Weak']); h.go(); assert.ok(!h.q()); assert.deepEqual(h.top(1), ['Weak'])
})
test('Energy among the top cards is attached, the rest is discarded', t => {
  const g = match(t, ['Digger'], ['Plain']); g.deck(['Next', 'Fire Energy', 'Wet', 'Fire Energy', 'Water Energy']); g.go(); assert.ok(!g.q()); assert.equal(g.data.table.filter(c => c.on === g.card('Digger').id).length, 2); assert.deepEqual(g.gone().toSorted(), ['Water Energy', 'Wet']); assert.deepEqual(g.pile('Deck'), ['Next'])
  const h = match(t, ['Smith', 'Next'], ['Plain']); h.deck(['Fire Energy', 'Water Energy', 'Fire Energy'], 0, 'Discard'); h.go(); h.rest(); assert.equal(h.data.table.filter(c => c.on).length, 1); assert.equal(h.gone().length, 2)
})
test('a card from the hand of the opponent, without looking', t => {
  const g = match(t, ['Thief'], ['Plain']); g.deck(['Next', 'Wet'], 1, HAND); g.go(); assert.ok(!g.q()); assert.deepEqual([g.hand(1).length, g.gone(1).length], [1, 1])
})
test('Energy, damage, conditions, types and Tools are counted', t => {
  for (const [who, a, b, n] of [['Slim', [], ['Fire Energy'], 50], ['Slim', ['Fire Energy'], ['Fire Energy'], 10], ['Even', ['Fire Energy'], ['Water Energy'], 50], ['Even', ['Fire Energy'], [], 10], ['Gear', ['Charm'], [], 30], ['Gear', [], ['Charm'], 10]] as const) assert.equal(does(match(t, [who], ['Plain'], { a: [...a], b: [...b] })), n, `${who} ${a} ${b}`)
  for (const [harm, n] of [[2, 10], [3, 50], [4, 50]]) { const g = match(t, ['Hurt'], ['Plain']); g.card('Hurt').counters.white = harm; assert.equal(does(g), n) }
  const m = match(t, ['Mean'], ['Plain']); m.card('Plain', 1).counters.blue = 1; assert.equal(does(m), 40, 'with the poison'); assert.equal(does(match(t, ['Mixed', 'Next', 'Wet', 'Weak'], ['Plain'])), 50)
  for (const [n, damage] of [[1, 10], [2, 20], [5, 30]]) assert.equal(does(match(t, ['Pump'], ['Plain'], { a: many('Fire Energy', n) })), damage, `${n} Energy`)
  for (const [mine, theirs, n] of [['Wet', 'Next', 50], ['Next', 'Wet', 50], ['Next', 'Weak', 10]] as const) assert.equal(does(match(t, ['Friend', mine], ['Plain', theirs])), n)
})
test('a sign that is missing behind the printed damage is no trouble', t => { for (const heads of [true, false]) assert.equal(does(match(t, ['Bare'], ['Plain'], {}, [], heads)), heads ? 40 : 30) })
test('something that can be done once in a game counts for attacks and abilities together', t => {
  const g = match(t, ['Star'], ['Plain', 'Next']); g.go('Star Fall'); assert.equal(g.harm('Plain'), 100); g.data.turn.n = 5; g.data.turn.seat = 0; g.a.do({ do: 'attack' }); assert.ok(!g.q()?.choices.some(c => c.label.includes('Star Fall')))
  const h = match(t, ['Glow'], ['Plain']); h.deck(many('Weak', 5)); h.a.do({ do: 'ability', id: h.card('Glow').id }); if (h.q()) h.answer(h.a); assert.equal(h.hand().length, 2); h.a.do({ do: 'attack' }); if (h.q()) h.answer(h.a); assert.equal(h.harm('Plain'), 0)
})
test('an attack can stop the Items of the next turn', t => {
  const g = match(t, ['Jam'], ['Plain']); g.deck(['Potion', 'Potion'], 1, HAND); g.go(); g.card('Plain', 1).counters.white = 5; if (g.data.turn.seat !== 1) g.a.do({ do: 'turnto', by: 1 }); g.put(g.b, 'Potion', 1.32, -0.72, true); assert.ok(g.hand(1).includes('Potion')); assert.match(String(g.notices(g.b).at(-1)), /Jam keeps you from playing Potion/)
})
test('after a switch, the Defending Pokémon is the new one', t => {
  const g = match(t, ['Shove'], ['Plain', 'Next', 'Wet']); g.go(); g.pick('Next'); assert.equal(g.slot('Next', 1), 'active'); assert.notEqual(g.card('Next', 1).turn, 0); assert.equal(g.card('Plain', 1).turn, 0)
})
test('both fall asleep', t => { const g = match(t, ['Lull'], ['Plain'], {}, [], false); g.go(); for (const c of [g.card('Lull'), g.card('Plain', 1)]) assert.notEqual(c.turn, 0) })
test('more damage for some of your own', t => {
  for (const yes of [true, false]) { const g = match(t, ['Wild'], ['Plain']); g.go(); const q = g.q()!, c = yes ? q.choices[0] : q.choices.at(-1)!; g.a.do({ do: 'answer', step: q.step, port: c.port }); assert.deepEqual([g.harm('Plain'), g.harm('Wild', 0)], yes ? [50, 20] : [30, 0]) }
})
test('an attack that evolves, and one that hits two on the Bench', t => {
  const g = match(t, ['Sprout'], ['Plain']); g.deck(['Next', 'Grown', 'Wet']); g.go(); g.rest(); assert.equal(g.slot('Grown'), 'active'); assert.equal(g.pile('Deck').length, 2)
  const h = match(t, ['Twin'], ['Plain', 'Next', 'Wet', 'Weak']); h.go(); h.pick('Next', 'Weak'); assert.deepEqual(['Plain', 'Next', 'Wet', 'Weak'].map(n => h.harm(n)), [0, 20, 0, 20])
})
test('all Tools of the opponent are discarded, and no basic Energy', t => {
  const g = match(t, ['Tidy'], ['Plain'], { a: ['Charm'], b: ['Charm', 'Fire Energy'] }); g.go(); g.rest(); assert.ok(!g.card('Charm', 1)); assert.ok(g.card('Charm')); assert.ok(g.card('Fire Energy', 1))
})
