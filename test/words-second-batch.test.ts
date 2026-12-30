import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Filler: mon(), Small: mon('[C] Tap: 50 damage.', { HP: '40' }), Wet: mon(undefined, { Type: 'Water' }), Damp: mon(undefined, { Type: 'Water' }), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Binder: mon("[C] Bind: During your opponent's next turn, the Defending Pokemon can't retreat."), Shield: mon('[C] Ward: During your opponent\'s next turn, prevent all damage done to this Pokemon by attacks.'),
  Freshen: item('Remove all effects of attacks on you and each of your Pokemon.'), Settle: item('Remove all effects of attacks on each player and his or her Pokemon.'),
  Trade: item('Choose an Energy card attached to 1 of your Pokemon. Search your deck for a basic Energy card and switch it with that card. Shuffle the first Energy card into your deck.'),
  Painter: mon('Ability: Repaint. Once during your turn, you may switch a basic Energy card attached to your Active Pokemon with a different type of basic Energy card from your discard pile. | [C] Tap: 50 damage.'),
  Snare: mon("[C] Both Go: Shuffle each player's Active Pokemon and all attached cards into their deck. (You choose a new Active Pokemon first.)"),
  Plunge: mon("[C] Dive: Discard each player's Active Pokemon and all attached cards. (You choose a new Active Pokemon first.)"),
  Toppler: mon("[C] Topple: Discard the top card from your opponent's deck. If you discarded a Pokemon, this attack does damage equal to the HP of that Pokemon."),
  Giver: mon('[C] Gift: Each player may attach up to 3 Basic Energy cards from their hand to their Pokemon in any way they like. Your opponent does this first.'),
  Salve: item('Choose 1 of your Pokemon. Discard 1 or 2 basic Energy cards attached to that Pokemon. If you discarded 1 Energy card, remove up to 3 damage counters from that Pokemon. If you discarded 2 Energy cards, remove up to 5 damage counters from that Pokemon.'),
  Kin: item("Choose 1 of your opponent's Pokemon. Search your deck for a Baby Pokemon, Basic Pokemon, or Evolution card of the same type (color), show it to your opponent, and put it into your hand. Shuffle your deck afterward."),
  Code: mon("[C] C.O.D.E.: Guard: 40 damage. During your opponent's next turn, prevent all damage done to each of your Fire Pokemon by attacks from Pokemon ex. If this Pokemon is no longer your Active Pokemon, this effect ends."),
}
function match(t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat: number, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat: number) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const choose = (names: string[], v = g.a) => { const q = g.q(v); assert.ok(q?.cards, 'a question with cards'); v.do({ do: 'answer', step: q.step, port: 'pick', ids: names.map(n => q.cards!.find(c => c.ok && c.front.name === n)!.id) }) }
  const held = (n: string, seat = 0) => g.data.table.filter(c => c.on === g.card(n, seat).id).map(c => g.data.prints[c.print].name).sort()
  return { ...g, game, add, pile, choose, held, play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), deck: (seat: number) => pile(rules.deck!, seat), trash: (seat: number) => pile(rules.discard!, seat) }
}

test('what attacks did ends for one side or for both, and what cards say otherwise goes on', t => {
  for (const [name, mine, theirs] of [['Freshen', 0, 1], ['Settle', 0, 0]] as const) {
    const g = match(t, ['Plain'], ['Plain'], [name]), left = (seat: number) => (g.data.marks ?? []).filter(m => m.card === g.card('Plain', seat).id && (m.effect as { rule: string }).rule === 'no retreat').length
    for (const seat of [0, 1]) (g.data.marks ??= []).push({ card: g.card('Plain', seat).id, turn: null, effect: { rule: 'no retreat', on: { who: 'this' }, hit: true } }, { card: g.card('Plain', seat).id, turn: null, effect: { rule: 'no healing', on: { who: 'this' } } })
    g.play(name); assert.equal(left(0), mine); assert.equal(left(1), theirs)
    assert.equal(g.data.marks!.filter(m => (m.effect as { rule: string }).rule === 'no healing').length, 2)
  }
})

test('an effect on both players still counts for the other one', t => {
  const g = match(t, ['Plain'], ['Plain'], ['Freshen'])
  g.data.standing = [{ seat: 1, why: 'x', turn: null, effect: { rule: 'cannot evolve', who: 'both', hit: true } }, { seat: 1, why: 'x', turn: null, effect: { rule: 'cannot evolve', who: 'opponent', hit: true } }]
  g.play('Freshen'); assert.deepEqual(g.data.standing.map(s => s.effect), [{ rule: 'cannot evolve', who: 'you', hit: true }])
})

test('an attack leaves its sign on what lasts', t => {
  const g = match(t, ['Binder'], ['Plain'], [], { a: ['Fire Energy'] }); g.hit()
  assert.ok(g.data.marks!.some(m => m.card === g.card('Plain', 1).id && (m.effect as { hit?: true }).hit))
})

test('an attached Energy card changes places with one from the deck', t => {
  const g = match(t, ['Plain'], ['Plain'], ['Trade'], { a: ['Fire Energy'] }); g.add(['Filler', 'Water Energy'], 0)
  g.play('Trade'); g.choose(['Water Energy']); assert.deepEqual(g.held('Plain'), ['Water Energy']); assert.deepEqual(g.deck(0).sort(), ['Filler', 'Fire Energy'])
  const h = match(t, ['Plain'], ['Plain'], ['Trade'], { a: ['Fire Energy'] }); h.add(['Filler'], 0)
  h.play('Trade'); if (h.q()) h.choose([]); assert.deepEqual(h.held('Plain'), ['Fire Energy'], 'nothing came, so it stays')
})

test('one from the discard pile has to be of another type', t => {
  const g = match(t, ['Painter'], ['Plain'], [], { a: ['Fire Energy'] }); g.add(['Fire Energy', 'Water Energy'], 0, g.game.rules.discard!)
  g.a.do({ do: 'ability', id: g.card('Painter').id }); while (g.q() && !g.q()!.cards) g.answer(g.a); if (g.q()) g.choose(['Water Energy'])
  assert.deepEqual(g.held('Painter'), ['Water Energy']); assert.deepEqual(g.trash(0), ['Fire Energy', 'Fire Energy'])
})

test('both Active Pokemon leave, and whoever attacks chooses the next one first', t => {
  for (const [name, zone] of [['Snare', 'deck'], ['Plunge', 'trash']] as const) {
    const g = match(t, [name, 'Plain', 'Filler'], ['Wet', 'Plain', 'Filler'], [], { a: ['Fire Energy'], b: ['Water Energy'] })
    g.hit(); assert.ok(!g.q(g.b)?.cards, 'the other player waits'); g.choose(['Filler']); assert.equal(g.slot('Filler'), 'active'); assert.equal(g.slot('Wet', 1), 'active')
    g.choose(['Plain'], g.b); assert.equal(g.slot('Plain', 1), 'active'); assert.ok(g[zone](0).includes(name) && g[zone](0).includes('Fire Energy')); const all = [...g[zone](1), ...g.pile(HAND, 1)]; assert.ok(all.includes('Wet') && all.includes('Water Energy'))
  }
})

test('damage equal to the HP of a Pokemon that was discarded, and none for another card', t => {
  for (const [top, harm] of [['Small', 40], ['Fire Energy', 0]] as const) {
    const g = match(t, ['Toppler'], ['Plain'], [], { a: ['Fire Energy'] }); g.add(['Filler', 'Filler'], 0); g.add(['Filler', 'Filler', top], 1)
    g.hit(); assert.equal(g.harm('Plain'), harm)
  }
})

test('the other player shares out their Energy before the one who attacks', t => {
  const g = match(t, ['Giver', 'Filler'], ['Plain', 'Filler'], ['Fire Energy', 'Fire Energy'], { a: ['Fire Energy'] }); g.add(['Water Energy', 'Water Energy'], 1, HAND); const had = g.pile(HAND, 1).length
  g.hit(); assert.ok(!g.q(g.a)?.cards); let q = g.q(g.b)!; g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id) })
  g.choose(['Plain'], g.b); g.choose(['Filler'], g.b); assert.equal(g.pile(HAND, 1).length, had - 2); assert.deepEqual(g.held('Plain', 1), ['Water Energy']); assert.deepEqual(g.held('Filler', 1), ['Water Energy'])
  q = g.q(g.a)!; assert.equal(q.least, 0); g.choose([]); assert.deepEqual(g.held('Giver'), ['Fire Energy']); assert.ok(!g.q(g.a)?.cards)
})

test('one or two Energy cards heal three or five damage counters', t => {
  for (const [n, left] of [[1, 5], [2, 3]] as const) {
    const g = match(t, ['Plain'], ['Plain'], ['Salve'], { a: ['Fire Energy', 'Fire Energy'] }); g.card('Plain').counters.white = 8
    g.play('Salve'); const q = g.q()!; assert.equal(q.least, 1); assert.equal(q.most, 2); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.slice(0, n).map(c => c.id) })
    while (g.q()) { const p = g.q()!; g.a.do({ do: 'answer', step: p.step, port: p.choices[0].port, ...(p.choices.some(c => c.value !== undefined) ? { value: Math.max(...p.choices.map(c => c.value ?? 0)) } : {}) }) }
    assert.equal(g.card('Plain').counters.white, left); assert.equal(g.held('Plain').length, 2 - n)
  }
})

test('the search is for the type of the Pokemon that was chosen', t => {
  const g = match(t, ['Plain'], ['Wet', 'Plain'], ['Kin']); g.add(['Filler', 'Damp', 'Fire Energy'], 0); g.play('Kin'); g.choose(['Wet'])
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Damp']); g.choose(['Damp']); assert.ok(g.pile(HAND, 0).includes('Damp'))
})
