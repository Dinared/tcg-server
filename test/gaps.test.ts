import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), able = (text: string) => mon(`Ability: Gift. ${text} | [C] Tap: 50 damage.`)
const card = (Stage: string) => (Text: string) => ({ Stage: `Trainer - ${Stage}`, Text }), supporter = card('Supporter'), item = card('Item'), FOE = "your opponent's Active Pokemon", NEXT = "during your opponent's next turn", GROW = 'search your deck for a card that evolves from'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '40' }), Seed: mon(), Sprout: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Seed' }), Bud: mon(), Bloom: mon(undefined, { Stage: 'Stage 1 - Bud' }), 'Fire Energy': { Stage: 'Energy' }, Field: { Stage: 'Trainer - Stadium', Text: 'Nothing here.' },
  Stone: { Stage: 'Trainer - Item', HP: '60', Text: "Play this card as if it were a 60-HP Basic [C] Pokemon. This card can't be affected by any Special Conditions and can't retreat. At any time during your turn, you may discard this card from play." }, Snare: mon(`[C] Snare: Your opponent's Active Pokemon is now Asleep.`), Bare: supporter("Switch in 1 of your opponent's Benched [C] Pokemon to the Active Spot."),
  Far: mon('[C] Shot: 30 damage. This attack can be used even if this Pokemon is on the Bench.'), Dance: able(`If Field is in play, this Pokemon may use an attack it has twice. If the first attack Knocks Out ${FOE}, you may attack again after your opponent chooses a new Active Pokemon.`),
  Raise: mon(`[C] Raise: For each of your Benched Pokemon, ${GROW} that Pokemon and put it onto that Pokemon to evolve it. Then, shuffle your deck.`), Grow: supporter(`Search your deck for a card that evolves from 1 of your Pokemon and put it onto that Pokemon to evolve it. Then, shuffle your deck. You can't use this card during your first turn or on a Pokemon that was put into play this turn.`),
  Torch: mon("[C] Blaze: 90 damage. This Pokemon can't use Blaze again until it leaves the Active Spot. | [C] Poke: 10 damage."), Proud: mon(`[C] Proud: 40 damage. If your opponent's Pokemon is Knocked Out by damage from this attack, ${NEXT}, prevent all damage from and effects of attacks done to this Pokemon.`), Curse: mon(`[C] Curse: 10 damage. At the end of your opponent's next turn, put 5 damage counters on the Defending Pokemon.`),
  Reset: supporter('Each player shuffles their hand and puts it on the bottom of their deck. Each player draws a card for each of their remaining Prize cards.'), Sift: supporter('Look at the top 4 cards of your deck and put 2 of them into your hand. Shuffle the other cards and put them on the bottom of your deck.'), Final: supporter('You can use this card only when it is the last card in your hand. Draw 3 cards.'),
  Drain: mon(`[C] Drain: Put damage counters on ${FOE} until its remaining HP is 10.`), Exact: mon(`[C] Exact: If ${FOE} has exactly 3 damage counters on it, that Pokemon is Knocked Out.`), Swarm: mon(`[C] Swarm: Place 2 damage counters on ${FOE} for each card in your hand.`), Step: mon('[C] Step: 20 damage. Discard an Energy from this Pokemon. If you do, switch it with 1 of your Benched Pokemon.'), Mill: mon("[C] Grind: Flip 3 coins. For each heads, discard the top 2 cards of your opponent's deck."), 
  Rage: mon("[C] Rage: 10+ damage. If any of your [G] Pokemon were Knocked Out by damage from an attack during your opponent's last turn, this attack does 60 more damage."), Leaf: mon(undefined, { HP: '40', Type: 'Grass' }), Lift: supporter("Put an Energy attached to your opponent's Active Pokemon on top of their deck."), Save: supporter('Heal all damage from 1 of your Pokemon that has 30 HP or less remaining.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), deck = g.room.game.rules.deck, stock = (seat: number, names: string[], zone = deck) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), pile = (seat: number, zone: string) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name); g.room.game.coin = () => true
  return { ...g, deck, stock, pile, play: (n: string, v = g.a) => g.put(v, n, 1.32, -0.72, true), end: (v = g.a) => v.do({ do: 'turnto', by: 1 }), bobHits: () => { g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b) } }
}

test('a card can stand in for a Pokémon', t => {
  const g = match(t, ['Snare'], ['Stone', 'Next']); g.hit(); assert.equal(g.card('Stone', 1).turn, 0); g.b.do({ do: 'retreat' }); assert.match(g.notices(g.b).at(-1)!, /Stone can't retreat, because of Stone/)
  const h = match(t, ['Plain'], ['Next', 'Stone', 'Plain'], {}, ['Bare']); h.play('Bare'); assert.equal(h.slot('Stone', 1), 'active', 'it is Colorless'); h.hit(); assert.equal(h.harm('Stone'), 50)
})
test('some attacks can be used from the Bench', t => {
  const g = match(t, ['Plain', 'Far'], ['Next'], { a: ['Fire Energy'] }); g.a.do({ do: 'attach', ids: [g.data.table.find(c => c.on)!.id], to: g.card('Far').id }); g.card('Plain').turn = 3; g.a.do({ do: 'attack' }); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Shot [C] 30 – Far (Bench)', 'No attack'], 'also when the Active one is Asleep'); g.answer(g.a); assert.equal(g.harm('Next'), 30); assert.equal(g.data.turn.n, 4)
})
test('an attack can be used twice, also on the next one', t => {
  const g = match(t, ['Dance', 'Next'], ['Weak', 'Plain', 'Next'], {}, ['Field']); g.lay('Field'); g.hit(); assert.ok(g.q(g.b), 'Bob is asked first'); assert.equal(g.data.turn.n, 3); while (g.q(g.b)) { const q = g.q(g.b)!; if (q.cards) g.b.do({ do: 'answer', step: q.step, port: q.choices[0].port, ids: [q.cards.find(c => c.front.name === 'Plain')!.id] }); else g.answer(g.b) }
  assert.equal(g.data.turn.n, 3); g.a.do({ do: 'attack' }); assert.match(g.said()!, /no attack it can use/, 'it still needs Energy'); g.hit(); assert.equal(g.harm('Plain'), 50); assert.equal(g.data.turn.n, 4); const h = match(t, ['Dance'], ['Plain']); h.hit(); assert.equal(h.data.turn.n, 4, 'not without the Stadium')
})
test('Pokémon evolve straight from the deck', t => {
  const g = match(t, ['Raise', 'Seed', 'Next', 'Bud'], ['Plain']); g.stock(0, ['Bloom', 'Next', 'Sprout']); g.hit(); const asked: string[][] = []; while (g.q()) { const ok = g.q()!.cards!.filter(c => c.ok).map(c => c.front.name); asked.push(ok); if (ok.length) g.pick(ok[0]); else g.pick() }
  assert.deepEqual(asked, [['Sprout'], [], ['Bloom']]); assert.ok(g.card('Sprout') && g.card('Bloom')); assert.equal(g.card('Seed').under, true); const h = match(t, ['Plain', 'Seed', 'Bud'], ['Plain'], {}, ['Grow']); for (const c of h.data.table) delete c.since; h.card('Bud').since = 3; h.stock(0, ['Bloom', 'Sprout']); h.play('Grow')
  assert.deepEqual(h.q()!.cards!.map(c => c.front.name).sort(), ['Plain', 'Seed'], 'not the one that came this turn'); h.pick('Seed'); h.pick('Sprout'); assert.equal(h.slot('Sprout'), 'bench'); assert.ok(!h.q())
})
test('one attack is gone for as long as its Pokémon stays', t => {
  const g = match(t, ['Torch', 'Next'], ['Plain'], {}, ['Fire Energy']); g.hit(); for (let i = 0; i < 2; i++) { g.end(g.b); g.end() } assert.equal(g.data.marks!.length, 1); g.end(g.b); g.a.do({ do: 'attach', ids: [g.a.hand()[0].id], to: g.card('Torch').id }); g.a.do({ do: 'attack' })
  assert.deepEqual(g.q()!.choices.map(c => c.label), ['Poke [C] 10', 'No attack']); g.answer(g.a, 1); g.a.do({ do: 'retreat' }); while (g.q()) g.q()!.cards ? g.pick(g.q()!.cards![0].front.name) : g.answer(g.a); assert.equal(g.data.marks, undefined)
})
test('what comes of an attack can depend on whether it beat somebody, or come later', t => {
  for (const [bob, n] of [['Weak', 0], ['Plain', 50]] as const) { const g = match(t, ['Proud'], [bob, 'Next']); g.hit(); while (g.q(g.b)) g.answer(g.b); g.bobHits(); assert.equal(g.harm('Proud', 0), n) }
  const g = match(t, ['Curse'], ['Plain']); g.hit(); assert.equal(g.harm('Plain'), 10); g.end(g.b); assert.equal(g.harm('Plain'), 60); g.end(); assert.equal(g.harm('Plain'), 60)
  for (const [ann, n] of [['Leaf', 70], ['Weak', 10]] as const) { const h = match(t, [ann, 'Rage'], ['Plain']); h.end(); h.bobHits(); while (h.q()) h.answer(h.a); assert.equal(h.slot('Rage'), 'active'); h.hit(); assert.equal(h.harm('Plain'), n) }
})
test('hands and decks are shuffled apart, and drawn by the Prize cards', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Reset', 'Next', 'Next']); g.stock(0, ['Bud', 'Bud', 'Bud', 'Bud']); g.stock(1, ['Seed', 'Seed', 'Seed']); g.stock(1, ['Weak'], HAND); g.stock(0, ['Weak', 'Weak', 'Weak'], 'Prizes'); g.stock(1, ['Weak', 'Weak'], 'Prizes'); g.play('Reset'); assert.deepEqual([g.pile(0, HAND), g.pile(1, HAND)], [['Bud', 'Bud', 'Bud'], ['Seed', 'Seed']]); assert.equal(g.pile(1, g.deck)[0], 'Weak')
  const h = match(t, ['Plain'], ['Plain'], {}, ['Sift']); h.stock(0, ['Next', 'Next', 'Seed', 'Bud', 'Weak', 'Leaf']); h.play('Sift'); h.pick('Seed', 'Leaf'); assert.deepEqual(h.pile(0, HAND).sort(), ['Leaf', 'Seed']); assert.deepEqual(h.pile(0, h.deck).slice(-2), ['Next', 'Next']); assert.equal(h.pile(0, h.deck).length, 4)
  for (const [more, n] of [[[], 3], [['Next'], 1]] as const) { const i = match(t, ['Plain'], ['Plain'], {}, ['Final', ...more]); i.stock(0, ['Next', 'Next', 'Next', 'Next']); i.play('Final'); assert.equal(i.a.hand().length, n) }
})
test('counters up to a point, by the hand, or by how many there are', t => {
  const g = match(t, ['Drain'], ['Plain']); g.card('Plain', 1).counters.white = 3; g.hit(); assert.equal(g.harm('Plain'), 190); for (const [n, gone] of [[3, true], [2, false]] as const) { const h = match(t, ['Exact'], ['Plain', 'Next']); h.card('Plain', 1).counters.white = n; h.hit(); assert.equal(!h.card('Plain', 1), gone) }
  const i = match(t, ['Swarm'], ['Plain'], {}, ['Next', 'Next']); i.hit(); assert.equal(i.harm('Plain'), 40); const j = match(t, ['Mill'], ['Plain']); j.stock(1, Array<string>(8).fill('Next')); j.hit(); assert.equal(j.pile(1, 'Discard').length, 6)
  const k = match(t, ['Plain', 'Next'], ['Plain'], {}, ['Save']); k.card('Next').counters.white = 17; k.card('Plain').counters.white = 5; k.play('Save'); assert.deepEqual([k.harm('Next', 0), k.harm('Plain', 0)], [0, 50])
})
test('it goes to the Bench if it paid, and Energy can go back on the deck', t => {
  const g = match(t, ['Step', 'Next'], ['Plain'], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.slot('Step'), 'bench'); const h = match(t, ['Step', 'Next'], ['Plain']); h.hit(); assert.equal(h.slot('Step'), 'active')
  const i = match(t, ['Plain'], ['Plain'], { b: ['Fire Energy'] }, ['Lift']); i.stock(1, ['Next']); i.play('Lift'); assert.deepEqual(i.pile(1, i.deck), ['Next', 'Fire Energy'])
})
