import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), boss = (Text: string) => ({ Stage: 'Trainer - Supporter', Text }), place = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const SWAP = 'Switch your Active Pokemon with 1 of your Benched Pokemon.', ALL = 'Each player shuffles their hand into their deck. Then,', FOE = 'Your opponent reveals their hand, and you', ONLY = 'You can use this card only if'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Dark: mon(undefined, { Type: 'Darkness' }), Weak: mon(undefined, { HP: '40' }), Zed: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' },
  Coins: item('Flip 3 coins. For each heads, put a Pokemon from your discard pile into your hand.'), Toss: item('Flip 2 coins. For each heads, draw 2 cards.'),
  Hasty: boss(`${ONLY} you go second, and only during your first turn. Draw 3 cards.`), Lucky: item('Draw 2 cards. If you go second and it\'s your first turn, draw 3 more cards.'),
  Bury: boss('Put 2 cards from your hand on the bottom of your deck in any order. If you put 2 cards on the bottom of your deck in this way, draw 4 cards. (If you can\'t put 2 cards from your hand on the bottom of your deck, you can\'t use this card.)'),
  Medic: item(`${SWAP} If you do, heal 30 damage from the Pokemon you moved to your Bench.`), Courier: item(`${SWAP} If you do, move an Energy from the Pokemon you moved to your Bench to the new Active Pokemon.`),
  Daze: item('Both Active non-[D] Pokemon are now Confused.'), Club: boss('Search your deck for a Supporter card that has \'\'Red Hat\'\' in its name, reveal it, and put it into your hand. Then, shuffle your deck.'), 'A Red Hat': boss('Draw a card.'), Other: boss('Draw a card.'),
  Rust: place("Pokemon Tools attached to each Pokemon (both yours and your opponent's) have no effect."), Brace: { Stage: 'Trainer - Pokemon Tool', Text: "The attacks of the Pokemon this card is attached to do 20 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance)." },
  Rest: item("Search your deck for up to 2 Basic Energy cards and attach them to 1 of your Pokemon. Then, shuffle your deck. During this turn, your Pokemon can't attack. (This includes Pokemon that come into play this turn.)"),
  Pair: item('Search your deck for up to 2 Basic Pokemon or up to 2 basic Energy cards, reveal them, and put them into your hand. Then, shuffle your deck.'), Peek: boss(`${FOE} choose a card you find there and put it on the bottom of their deck. If you put a card on the bottom of your opponent's deck in this way, your opponent may draw a card.`), Count: boss(`${FOE} draw a card for each Pokemon you find there.`),
  Venom: boss('Choose up to 2 of your [D] Pokemon. For each of those Pokemon, search your deck for a Basic [D] Energy card and attach it to that Pokemon. Then, shuffle your deck. If you attached Energy to your Active Pokemon in this way, it is now Poisoned.'), Home: boss('Draw 2 cards. If you have a Stadium in play, draw 2 more cards.'),
  Mend: item('Heal all damage from 1 of your Pokemon. If you healed any damage in this way, discard all Energy from that Pokemon.'), Again: item("Discard 2 cards from your hand. (If you can't discard 2 cards, you can't play this card.) Put 4 basic Energy cards from your discard pile into your hand. (You can't choose a card you discarded with the effect of this card.)"),
  Split: boss(`${ALL} you draw 5 cards, and your opponent draws 3 cards.`), Wager: boss(`${ALL} flip a coin. If heads, you draw 5 cards, and your opponent draws 3 cards. If tails, you draw 3 cards, and your opponent draws 5 cards.`),
  Shift: item('Move up to 2 Energy from 1 of your Pokemon to another of your Pokemon.'), Smog: place("During Pokemon Checkup, put 2 more damage counters on each Poisoned non-[D] Pokemon (both yours and your opponent's)."), Odds: item('Draw 1 card. If your opponent has exactly 1, 3, or 5 Prize cards remaining, draw 2 more cards.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}, heads: boolean | boolean[] = true) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let i = 0; game.coin = () => (Array.isArray(heads) ? heads[i++] : heads)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  return { ...g, pile, flips: () => i, deck: (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), hand: (seat = 0) => pile(HAND, seat), gone: () => pile(rules.discard!), play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), take: (n: number) => { const q = g.q(); if (q) g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok).slice(0, n).map(c => c.id) }) }, title: () => g.q()?.hint }
}
const many = (name: string, n: number) => Array<string>(n).fill(name)

test('something is done once for each heads', t => {
  const g = match(t, ['Plain'], ['Next'], ['Toss'], {}, [true, true]); g.deck(many('Weak', 9)); g.play('Toss'); assert.equal(g.hand().length, 4); const h = match(t, ['Plain'], ['Next'], ['Toss'], {}, false); h.deck(many('Weak', 9)); h.play('Toss'); assert.equal(h.hand().length, 0)
  const i = match(t, ['Plain'], ['Next'], ['Coins'], {}, [true, false, true]); i.deck(['Weak', 'Wet', 'Fire Energy', 'Zed'], 0, 'Discard'); i.play('Coins'); i.pick('Wet'); i.pick('Zed'); assert.ok(!i.q()); assert.deepEqual(i.hand().toSorted(), ['Wet', 'Zed'])
})
test('some cards are for the first turn of whoever goes second', t => {
  for (const [n, drawn] of [[1, 0], [2, 3], [3, 0]]) { const g = match(t, ['Plain'], ['Next'], ['Hasty']); g.data.turn.n = n; g.deck(many('Weak', 9)); g.a.do({ do: 'allow' }); g.play('Hasty'); assert.equal(g.hand().filter(c => c === 'Weak').length, drawn, `turn ${n}`) }
  for (const [n, drawn] of [[2, 5], [3, 2]]) { const g = match(t, ['Plain'], ['Next'], ['Lucky']); g.data.turn.n = n; g.deck(many('Weak', 9)); g.play('Lucky'); assert.equal(g.hand().length, drawn, `turn ${n}`) }
})
test('cards that go under the deck are a price too', t => {
  const g = match(t, ['Plain'], ['Next'], ['Bury', 'Wet', 'Zed']); g.deck(many('Weak', 9)); g.play('Bury'); g.take(2); assert.deepEqual(g.hand(), many('Weak', 4)); assert.deepEqual(g.pile('Deck').slice(0, 2).toSorted(), ['Wet', 'Zed'])
  const h = match(t, ['Plain'], ['Next'], ['Bury', 'Wet']); h.deck(many('Weak', 9)); h.play('Bury'); assert.ok(!h.q()); assert.deepEqual(h.hand(), ['Wet']); assert.match(h.lines(h.a).join(), /by hand/)
})
test('the Pokémon that went to the Bench is meant', t => {
  const g = match(t, ['Plain', 'Next', 'Wet'], ['Zed'], ['Medic']); g.card('Plain').counters.white = 5; g.card('Next').counters.white = 5; g.play('Medic'); g.pick('Next'); assert.deepEqual([g.harm('Plain', 0), g.harm('Next', 0), g.slot('Next')], [20, 50, 'active'])
  const h = match(t, ['Plain', 'Next'], ['Zed'], ['Courier'], { a: ['Fire Energy'] }); h.play('Courier'); if (h.q()) h.answer(h.a); assert.equal(h.slot('Next'), 'active'); assert.equal(h.card('Fire Energy').on, h.card('Next').id)
})
test('a type can be left out, and names are looked at', t => {
  const g = match(t, ['Dark'], ['Next'], ['Daze', 'Club']); g.deck(['Other', 'A Red Hat', 'Weak']); g.play('Daze'); assert.equal(g.card('Dark').turn, 0); assert.notEqual(g.card('Next', 1).turn, 0); g.play('Club'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['A Red Hat'])
})
test('a Stadium can switch Tools off', t => {
  const g = match(t, ['Plain'], ['Next'], ['Rust'], { a: ['Brace'] }); g.lay('Rust'); g.hit(); assert.equal(g.harm('Next'), 50); const h = match(t, ['Plain'], ['Next'], [], { a: ['Brace'] }); h.hit(); assert.equal(h.harm('Next'), 70)
})
test('a card can cost the attack of this turn', t => {
  const g = match(t, ['Plain'], ['Next'], ['Rest']); g.deck(['Fire Energy', 'Water Energy', 'Weak']); g.play('Rest'); g.pick('Fire Energy', 'Water Energy'); assert.ok(!g.q()); assert.equal(g.card('Water Energy').on, g.card('Plain').id); g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Next'), 0)
})
test('one kind of card or another', t => {
  const g = match(t, ['Plain'], ['Next'], ['Pair']); g.deck(['Fire Energy', 'Water Energy', 'Weak']); g.play('Pair'); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Basic Pokémon', 'Energy']); g.a.do({ do: 'answer', step: g.q()!.step, port: 'choose', value: 2 }); g.pick('Water Energy', 'Fire Energy'); assert.deepEqual(g.hand().toSorted(), ['Fire Energy', 'Water Energy'])
})
test('a look at the hand of the opponent', t => {
  const g = match(t, ['Plain'], ['Next'], ['Peek']); g.deck(many('Weak', 3), 1); g.deck(['Zed', 'Fire Energy'], 1, HAND); g.play('Peek'); g.pick('Zed'); assert.equal(g.pile('Deck', 1)[0], 'Zed'); assert.ok(g.q(g.b)); g.b.do({ do: 'answer', step: g.q(g.b)!.step, port: g.q(g.b)!.choices[0].port }); assert.equal(g.hand(1).length, 2)
  const h = match(t, ['Plain'], ['Next'], ['Count']); h.deck(many('Weak', 5)); h.deck(['Zed', 'Wet', 'Fire Energy'], 1, HAND); h.play('Count'); assert.equal(h.hand().length, 2)
})
test('several Pokémon each get something, and the Active one pays for it', t => {
  const g = match(t, ['Dark', 'Plain', 'Dark'], ['Next'], ['Venom']); g.deck(many('Darkness Energy', 3)); g.play('Venom'); g.pick('Dark', 'Dark'); while (g.q()) g.take(1); const on = g.data.table.filter(c => c.on).map(c => c.on); assert.equal(new Set(on).size, 2); assert.ok(g.card('Dark').counters.blue || g.card('Dark').turn || Object.keys(g.card('Dark').counters).length)
})
test('your own Stadium, and the Prizes of the opponent', t => {
  for (const mine of [true, false]) { const g = match(t, ['Plain'], ['Next'], ['Rust', 'Home']); g.deck(many('Weak', 9)); g.lay('Rust'); if (!mine) Object.values(g.data.shared).flat()[0].owner = 1; g.play('Home'); assert.equal(g.hand().length, mine ? 4 : 2) }
  for (const [left, drawn] of [[3, 3], [2, 1]]) { const g = match(t, ['Plain'], ['Next'], ['Odds']); g.deck(many('Weak', 9)); g.deck(many('Weak', left), 1, 'Prizes'); g.play('Odds'); assert.equal(g.hand().length, drawn) }
})
test('what follows from healing needs some healing', t => {
  for (const harm of [3, 0]) { const g = match(t, ['Plain'], ['Next'], ['Mend'], { a: ['Fire Energy'] }); if (harm) g.card('Plain').counters.white = harm; g.play('Mend'); if (g.q()) g.answer(g.a); assert.equal(!!g.card('Fire Energy'), !harm); assert.equal(g.harm('Plain', 0), 0) }
})
test('what was discarded for a card does not come back with it', t => {
  const g = match(t, ['Plain'], ['Next'], ['Again', 'Fire Energy', 'Fire Energy']); g.deck(['Water Energy', 'Water Energy'], 0, 'Discard'); g.play('Again'); g.take(2); g.take(2); assert.deepEqual(g.hand(), ['Water Energy', 'Water Energy'])
})
test('both players draw, but not the same, and one coin is for both', t => {
  const g = match(t, ['Plain'], ['Next'], ['Split']); for (const s of [0, 1]) g.deck(many('Weak', 9), s); g.play('Split'); assert.deepEqual([g.hand().length, g.hand(1).length], [5, 3])
  const h = match(t, ['Plain'], ['Next'], ['Wager'], {}, [false, true]); for (const s of [0, 1]) h.deck(many('Weak', 9), s); h.play('Wager'); assert.equal(h.flips(), 1); assert.deepEqual([h.hand().length, h.hand(1).length], [3, 5])
})
test('Energy goes from one Pokémon to another', t => {
  const g = match(t, ['Plain', 'Next', 'Wet'], ['Zed'], ['Shift'], { a: ['Fire Energy', 'Water Energy'] }); g.play('Shift'); g.pick('Plain'); g.pick('Fire Energy', 'Water Energy'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Wet']); g.pick('Wet'); assert.equal(g.card('Fire Energy').on, g.card('Wet').id); assert.equal(g.card('Water Energy').on, g.card('Wet').id)
})
test('the name in quotes is not the card itself', async () => {
  const { readPokemon } = await import('../plugins/pokemon/text.ts'), [l] = readPokemon({ name: 'Zed', hp: '60', text: "[C] Call: Search your deck for a Pokemon that has ''Zed'' in its name, reveal it, and put it into your hand. Then, shuffle your deck." }); assert.match(JSON.stringify(l), /"titled":"Zed"/)
})
test('Poison can be made worse, but not for every type', t => {
  const g = match(t, ['Plain'], ['Next', 'Zed'], ['Smog']); g.lay('Smog'); g.card('Next', 1).counters.blue = 1; g.a.do({ do: 'turnto', by: 1 }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Next'), 30)
  const h = match(t, ['Plain'], ['Dark', 'Zed'], ['Smog']); h.lay('Smog'); h.card('Dark', 1).counters.blue = 1; h.a.do({ do: 'turnto', by: 1 }); if (h.q()) h.answer(h.a); assert.equal(h.harm('Dark'), 10)
})
