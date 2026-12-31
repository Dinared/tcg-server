import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { usable } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { seats, toTable } from '../shared/layout.ts'
import { kindOf, slotOf } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import type { Viewer } from './room.ts'

const mon = (Text: string, more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more }), able = (text: string, more = {}) => mon(`Ability: Gift. ${text} | [C] Tap: 10 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Scribe: able('Once during your turn, you may draw 2 cards.'), Pair: able("Once during your turn, you may draw a card. You can't use more than 1 Gift Ability each turn."), Lamp: able('Once during your turn, if this Pokemon is in the Active Spot, you may use this Ability. Draw a card.'),
  Stove: able('As often as you like during your turn, you may attach a Basic [R] Energy card from your hand to 1 of your Pokemon.'), Nurse: able('Once during your turn, you may attach a Basic [R] Energy card from your hand to 1 of your Pokemon. If you attached Energy to a Pokemon in this way, heal 20 damage from that Pokemon.'),
  Trader: able('Once during your turn, you must discard a card from your hand in order to use this Ability. Draw 3 cards.'.replace('Once during your turn, you must', 'You must').replace('Ability. Draw', 'Ability. Once during your turn, you may draw')), Star: able("During your turn, you may draw 3 cards. (You can't use more than 1 VSTAR Power in a game.)"),
  Mover: able("Once during your turn, you may move up to 3 damage counters from 1 of your Pokemon to 1 of your opponent's Pokemon."), Wind: able('Once during your turn, if this Pokemon is on your Bench, you may switch it with your Active Pokemon.'),
  Fuse: able("Once during your turn, you may put 5 damage counters on 1 of your opponent's Pokemon. If you use this Ability, this Pokemon is Knocked Out."), Late: able("Once during your turn, if any of your Pokemon were Knocked Out during your opponent's last turn, you may draw 3 cards."),
  Grid: able('As often as you like during your turn, you may use this Ability. Move a Basic [R] Energy from 1 of your Pokemon to another of your Pokemon.'), Rest: able('Once during your turn, you may draw 2 cards. If you use this Ability, your turn ends.'), Sick: mon("Poke-Power: Cure. Once during your turn (before your attack), you may draw a card. This power can't be used if Sick is affected by a Special Condition."),
  Guest: able('When you play this Pokemon from your hand onto your Bench during your turn, you may draw 2 cards.'), Grown: able('When you play this Pokemon from your hand to evolve 1 of your Pokemon during your turn, you may draw 3 cards.', { Stage: 'Stage 1 - Plain' }), Bard: able('When you play this Pokemon from your hand onto your Bench during your turn, you may sing.'),
  Baby: mon('Poke-Power: Grow. Once during your turn (before your attack), you may put Plain from your hand onto Baby (this counts as evolving Baby) and remove all damage counters from Baby.'), Friend: able('Once during your turn, if you have Scribe in play, you may make the Defending Pokemon Asleep.'), Well: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, that player may put a Basic Energy card from their discard pile into their hand." }, Den: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, that player may shuffle their hand into their deck and draw 5 cards. If they do, their turn ends." }, Fair: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, that player may sing." }, Bank: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, that player may discard a card from his or her hand. If they do, that player draws 2 cards." }, Riddle: able('Once during your turn, you may sing a song.'), Plain: mon(''), Foe: mon('', { HP: '50' }), Null: mon('Ability: Still. Pokemon in play have no Abilities.'),
  Null2: mon(''), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}
/** Ann's third turn. The first Pokémon of each is Active, and Ann holds the rest. */
function match(t: TestContext, anns: string[], hand: string[] = [], bobs = ['Foe', 'Null2'], phases = ['Draw', 'Play', 'Attack', 'Checkup']) {
  const g = table(t, 'pokemon', phases, undefined, NO_AUTO, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game, name = (c: { print: number }) => data.prints[c.print].name
  const lay = (v: Viewer, names: string[], more: string[]) => { const n: Record<string, number> = {}; for (const c of [...names, ...more]) n[c] = (n[c] ?? 0) + 1; load(v, n); v.do({ do: 'draw', n: 60 }); names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.66 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true)) }
  const WATER = Array<string>(12).fill('Water Energy'); lay(a, anns, [...hand, ...WATER]); lay(b, bobs, WATER); for (const v of [a, b]) for (const c of v.hand().filter(c => c.front.name === 'Water Energy')) v.do({ do: 'pile', ids: [c.id], zone: 'Deck', at: 'top' })
  a.do({ do: 'turnto', by: 1 }); const [drawn] = a.hand().filter(c => c.front.name === 'Water Energy'); if (drawn) a.do({ do: 'pile', ids: [drawn.id], zone: 'Deck', at: 'top' }); data.turn.n = 3; g.lines(a); g.lines(b)
  const card = (n: string, i = 0) => data.table.filter(c => name(c) === n)[i], q = (v = a) => g.last(v)?.question
  const pick = (...want: string[]) => { const ids: string[] = []; for (const n of want) ids.push(q()!.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); a.do({ do: 'answer', step: q()!.step, port: 'pick', ids }) }
  return { ...g, a, b, data, card, q, pick, use: (n?: string, i = 0) => a.do(n ? { do: 'ability', id: card(n, i).id } : { do: 'ability' }), said: () => g.notices(a).at(-1), held: () => data.seats[0].piles.Hand?.length ?? a.hand().length, harm: (n: string) => (card(n).counters.white ?? 0) * 10, labels: () => q()?.choices.map(c => c.label) ?? [], slot: (n: string) => slotOf({ ours: plugins.get('pokemon')!, me: card(n).holder, seat: seats(2)[card(n).holder] }, card(n)), play: (n: string) => put(a, n, BENCH[0] + 4 * 0.66, BENCH[1], true) }
}

test('an ability is used once in a turn by each Pokémon that has it', t => {
  const g = match(t, ['Plain', 'Scribe', 'Scribe']); g.use('Scribe'); assert.deepEqual(g.labels(), ['Use it', 'No']); assert.match(g.q()!.text, /draw 2 cards/); assert.equal(g.last(g.b)!.question, null); g.answer(g.a, 1); assert.equal(g.held(), 0); g.use('Scribe'); g.answer(g.a); assert.equal(g.held(), 2, 'saying no costs nothing')
  assert.ok(g.lines(g.b).some(l => /Scribe uses Gift/.test(l))); g.use('Scribe'); assert.match(g.said()!, /^Gift of Scribe has been used this turn/); g.use('Scribe', 1); g.answer(g.a); assert.equal(g.held(), 4); g.use(); assert.match(g.said()!, /^None of your abilities/)
  g.a.do({ do: 'turnto', by: 1 }); g.a.do({ do: 'ability' }); assert.equal(g.said(), 'It is not your turn'); g.b.do({ do: 'ability' }); assert.match(g.notices(g.b).at(-1)!, /no ability that you use/); g.b.do({ do: 'turnto', by: 1 }); g.use('Scribe'); assert.equal(g.labels().length, 2)
})
test('without a card it asks which one, and only once for those that share a limit', t => {
  const g = match(t, ['Pair', 'Pair', 'Scribe']); g.use(); assert.deepEqual(g.labels(), ['Gift – Pair (Active)', 'Gift – Pair (Bench)', 'Gift – Scribe (Bench)', 'None']); g.answer(g.a, 1); assert.equal(g.held(), 1); g.use(); assert.deepEqual(g.labels(), ['Use it', 'No'], 'only the one of Scribe is left'); g.answer(g.a, 1); g.use('Pair'); assert.match(g.said()!, /^Another Gift has been used this turn/)
  g.a.do({ do: 'allow' }); g.use('Pair'); g.answer(g.a); assert.equal(g.held(), 2, '/allow goes against the limits')
})
test('what has to be true for an ability is looked at', t => {
  const g = match(t, ['Plain', 'Lamp', 'Late', 'Sick']); g.use('Lamp'); assert.match(g.said()!, /^Gift of Lamp can't be used now/); g.use('Late'); assert.match(g.said()!, /can't be used now/); g.data.lost = { 0: { turn: 2, cards: [{ print: 0 }] } }; g.use('Late'); g.answer(g.a); assert.equal(g.held(), 3)
  g.card('Sick').counters.blue = 1; g.use('Sick'); assert.match(g.said()!, /^Sick has a Special Condition/); const h = match(t, ['Lamp']); h.use('Lamp'); h.answer(h.a); assert.equal(h.held(), 1)
})
test('it can need another Pokémon, and be about the one of the opponent', t => {
  const g = match(t, ['Friend']); g.use('Friend'); assert.match(g.said()!, /can't be used now/); const h = match(t, ['Friend', 'Scribe']); h.use('Friend'); h.answer(h.a); assert.equal(h.card('Foe').turn, 3)
})
test('a Stadium is used once by each player in their own turn', t => {
  const g = match(t, ['Scribe'], ['Bank', 'Plain', 'Well', 'Fire Energy']), lay = (n: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === n)!.id], zone: g.room.game.rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  lay('Bank'); const id = Object.values(g.data.shared).flat()[0].id; g.use(); assert.deepEqual(g.labels(), ['Gift – Scribe (Active)', 'Bank', 'None']); g.answer(g.a, 1); g.pick('Fire Energy'); assert.equal(g.held(), 4); assert.ok(g.lines(g.b).some(l => l === 'Ann uses Bank')); g.a.do({ do: 'ability', id }); assert.match(g.said()!, /^Bank has been used this turn/)
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'ability', id }); assert.ok(g.last(g.b)!.question, 'the opponent uses the same one'); assert.equal(g.last(g.a)!.question, null)
})
test('a Stadium can end the turn, or stay with the players', t => {
  const at = (n: string) => { const g = match(t, ['Plain'], [n, 'Lamp']); g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === n)!.id], zone: g.room.game.rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' }); g.use(); return g }
  const g = at('Den'); g.answer(g.a); assert.equal(g.held(), 5); assert.deepEqual([g.data.turn.n, g.data.turn.seat], [4, 1]); assert.equal(at('Fair').said(), 'Do what Fair says by hand'); assert.match(at('Well').said()!, /^Well would do nothing now/)
})
test('Energy is attached as often as one likes, and what follows is about the same Pokémon', t => {
  const g = match(t, ['Plain', 'Stove', 'Nurse'], ['Fire Energy', 'Fire Energy']); g.card('Plain').counters.white = 5; for (const _ of [1]) { g.use('Stove'); g.answer(g.a); g.pick('Fire Energy'); g.pick('Stove') } assert.equal(g.data.table.filter(c => c.on === g.card('Stove').id).length, 1)
  assert.equal(g.data.played, undefined, 'the one Energy of the turn is still to come'); g.use('Nurse'); g.answer(g.a); g.pick('Plain'); assert.equal(g.harm('Plain'), 30); g.use('Stove'); assert.match(g.said()!, /would do nothing now/)
})
test('what an ability costs is paid first', t => {
  const g = match(t, ['Trader'], ['Fire Energy', 'Plain']); g.use('Trader'); g.answer(g.a); assert.deepEqual([g.q()!.least, g.q()!.most], [1, 1]); g.pick('Plain'); assert.equal(g.held(), 4); assert.equal(g.data.seats[0].piles.Discard.length, 1); const h = match(t, ['Trader']); h.use('Trader'); assert.match(h.said()!, /would do nothing now/)
})
test('one that can be used once in a game', t => {
  const g = match(t, ['Star', 'Star']); g.use('Star'); g.answer(g.a); assert.equal(g.held(), 3); g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 }); g.use('Star', 1); assert.match(g.said()!, /^You have used a VSTAR Power in this game already/)
})
test('damage counters are moved', t => {
  const g = match(t, ['Plain', 'Mover', 'Scribe']); g.use('Mover'); assert.match(g.said()!, /would do nothing now/); g.card('Plain').counters.white = 2; g.card('Scribe').counters.white = 4; g.use('Mover'); g.answer(g.a); g.pick('Scribe'); assert.deepEqual(g.labels(), ['1', '2', '3']); g.answer(g.a, 2); g.pick('Foe'); assert.deepEqual([g.harm('Scribe'), g.harm('Foe'), g.harm('Plain')], [10, 30, 20])
})
test('a Pokémon goes to the Active Spot by itself, and Energy to another one', t => {
  const g = match(t, ['Plain', 'Wind']); g.use('Wind'); g.answer(g.a); assert.deepEqual([g.slot('Wind'), g.slot('Plain')], ['active', 'bench']); g.a.do({ do: 'allow' }); g.use('Wind'); assert.match(g.said()!, /would do nothing now/)
  const h = match(t, ['Plain', 'Grid'], ['Fire Energy']); h.a.do({ do: 'attach', ids: [h.a.hand()[0].id], to: h.card('Plain').id }); h.use('Grid'); h.answer(h.a); assert.equal(h.data.table.find(c => c.id !== h.card('Grid').id && c.on)?.on, h.card('Grid').id, 'there is only one other'); h.use('Grid'); h.answer(h.a); assert.equal(h.data.table.find(c => c.on)!.on, h.card('Plain').id)
})
test('one that beats its own Pokémon, and the damage before that', t => {
  const g = match(t, ['Plain', 'Fuse']); g.use('Fuse'); g.answer(g.a); g.pick('Foe'); assert.equal(g.card('Fuse'), undefined); assert.equal(g.harm('Foe'), 50); assert.ok(g.last(g.b)!.question, 'the other one is asked about its own'); g.answer(g.b); assert.equal(g.data.turn.n, 3, 'the turn goes on'); assert.equal(g.data.effect, undefined); assert.equal(g.data.lost![0].turn, 3)
})
test('an ability can end the turn', t => { const g = match(t, ['Rest']); g.use('Rest'); g.answer(g.a); assert.equal(g.held(), 2); assert.deepEqual([g.data.turn.n, g.data.turn.seat], [4, 1]) })
test('what a Pokémon does when it comes from the hand is offered at once', t => {
  const g = match(t, ['Plain', 'Scribe'], ['Guest', 'Grown', 'Bard']); g.play('Guest'); assert.deepEqual(g.labels(), ['Use it', 'No']); g.answer(g.a); assert.equal(g.held(), 4); g.card('Plain').since = 1; g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Grown')!.id, on: g.card('Plain').id }); g.answer(g.a); assert.equal(g.held(), 6)
  g.play('Bard'); assert.equal(g.q(), undefined); assert.ok(g.lines(g.a).includes('Do what Bard says by hand')); assert.ok(!g.lines(g.b).some(l => /Bard says/.test(l)))
  const { x, z } = toTable(seats(2)[0], 0, 0); g.a.do({ do: 'place', moves: [{ id: g.card('Guest').id, x, z }] }); g.a.do({ do: 'place', moves: [{ id: g.card('Guest').id, ...toTable(seats(2)[0], ...BENCH) }] }); assert.equal(g.q(), undefined, 'moving it on the table is not playing it')
})
test('a Pokémon that evolves by its own text keeps what is on it but the damage', t => {
  const g = match(t, ['Scribe', 'Baby'], ['Plain']); g.card('Baby').counters.white = 3; g.use('Baby'); g.answer(g.a); assert.equal(g.card('Baby').on, g.card('Plain').id); assert.equal(g.harm('Plain'), 0); assert.equal(g.held(), 0)
})
test('abilities that are not understood stay with the player, and those that may be stopped are pointed out', t => {
  const g = match(t, ['Riddle', 'Scribe'], [], ['Null']); g.use('Riddle'); assert.equal(g.said(), 'Do what Riddle says by hand'); g.use('Scribe'); g.answer(g.a); assert.ok(g.lines(g.a).some(l => /look at Null, whose text may not allow that/.test(l))); g.b.do({ do: 'allow' }); g.a.do({ do: 'ability', id: g.card('Null').id }); assert.match(g.said()!, /not yours$/)
})
test('an ability is saved while it waits, and can be ended', t => {
  const g = match(t, ['Plain', 'Mover']); g.card('Plain').counters.white = 2; g.use('Mover'); g.answer(g.a); const { data } = g.again().game; assert.equal(data.effect?.name, 'Gift'); assert.deepEqual(data.used?.length, 1)
  const h = match(t, ['Plain', 'Mover']); h.card('Plain').counters.white = 2; h.use('Mover'); h.answer(h.a); h.a.do({ do: 'byhand' }); assert.equal(h.data.effect, undefined); assert.equal(h.harm('Plain'), 20)
})
test('the button is on cards with an ability that one uses', () => {
  const tag = (Text: string) => kindOf(plugins.get('pokemon')!, mon(Text)).tags?.includes('ability') ?? false; assert.ok(tag(CARDS.Scribe.Text)); assert.ok(tag(CARDS.Star.Text)); assert.ok(tag(CARDS.Sick.Text)); assert.ok(!tag(CARDS.Guest.Text)); assert.ok(!tag(CARDS.Null.Text)); assert.ok(!tag('[C] Tap: Once during your turn, dance.'))
})
test('an ability is only carried out if each of its steps is known', () => {
  const ok = (text: string) => usable(readPokemon({ name: 'X', text: `Ability: Gift. ${text}`, hp: '60' })[0]); assert.ok(ok('Once during your turn, you may draw a card.'))
  for (const text of ['Once during your turn, you may draw a card. Then sing.', 'During your turn, you may draw a card.', "Once during your turn, you may draw a card. You can't use more than 1 Other Ability each turn.", 'Once during your turn, you may draw a card. If you do, heal 20 damage from that Pokemon.', 'This Pokemon has no Weakness.']) assert.ok(!ok(text), text)
})
