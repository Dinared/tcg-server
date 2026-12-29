import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Zed: mon(undefined, { Type: 'Psychic' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, Band: { Stage: 'Trainer - Pokemon Tool', Text: 'It holds.' }, Machine: { Stage: 'Trainer - Technical Machine', Text: 'It works.' },
  Handful: mon("[C] Hand: For each card in your opponent's hand, put 1 damage counter on their Active Pokemon."),
  Cap7: mon('[C] Cap: Count the number of cards in your hand. Put that many damage counters on the Defending Pokemon. You can\'t put more than 7 damage counters in this way.'),
  Cap8: mon('[C] Cap: Count the number of cards in your hand. Put that many damage counters on the Defending Pokemon. You can\'t put more than 8 damage counters in this way.'),
  Balance: mon('[C] Even: If you have less cards in your hand than your opponent, draw cards until you have the same number of cards as your opponent. (If you have more or the same number of cards in your hand as your opponent, this attack does nothing.)'),
  Greedy: mon('[C] Greed: If you have the same number of cards or less in your hand as your opponent, draw cards until you have 1 more card than your opponent. (If you have more cards in your hand than your opponent, this attack does nothing.)'),
  Blind: mon('[C] Blind: If the number of cards in your opponent\'s hand is at least 6, choose a number of cards there, without looking, until your opponent has 5 cards left. Have your opponent discard the cards you chose.'),
  Peek: mon('[C] Peek: If the number of cards in your opponent\'s hand is at least 6, look at their hand. Choose a number of cards there until your opponent has 5 cards left in their hand and have your opponent shuffle the cards you chose into their deck.'),
  Refresh: mon('[C] Refresh: You may discard any number of cards from your hand until you have 9 or fewer. Draw cards until you have 10 cards in your hand.'),
  Refill: mon('[C] Refill: You may discard any number of cards from your hand until you have 4 or fewer. Draw cards until you have 5 cards in your hand.'),
  Match: mon('[C] Match: 30+ damage. Each player reveals their hand. If a card in your opponent\'s hand has the same name as a card in your hand, this attack does 90 more damage.'),
  Tally: mon('[C] Tally: 20+ damage. Count the amount of Energy attached to all of your Pokemon and all of your opponent\'s Pokemon. If your Pokemon have less Energy than your opponent\'s, this attack does 20 damage plus 30 more damage.'),
  Echo: mon('[C] Replay: Choose an attack on 1 of your opponent\'s Pokemon in their discard pile. Replay copies that attack except for its Energy cost. (You must still do anything else required for that attack.) This Pokemon performs that attack.'),
  Big: mon('[R][R][R] Smash: 100 damage.'),
  Keeper: mon("Poke-Power: Recall. As often as you like during your turn (before your attack), you may return a Pokemon Tool or Technical Machine card attached to your Pokemon to your hand. This power can't be used if Keeper is affected by a Special Condition. | [C] Tap: 10 damage."),
  Sift: { Stage: 'Trainer - Supporter', Text: "You can play only one Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card. | Discard a card from your hand. If you can't discard a card from your hand, you can't play this card. | If you have less cards in your hand than your opponent, draw cards until you have the same number of cards as your opponent." },
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const held = (seat = 0) => pile(HAND, seat), gone = (seat = 0) => pile(rules.discard!, seat)
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const rest = () => { for (let i = 0; g.q(); i++) { assert.ok(i < 20, g.q()!.hint); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const use = (n: string) => { g.a.do({ do: 'ability', id: g.card(n).id }); if (g.q()?.choices[0]?.port === 'power') g.a.do({ do: 'answer', step: g.q()!.step, port: 'power', value: g.q()!.choices[0].value }) }
  const pickIds = (...names: string[]) => { const q = g.q()!, ids: string[] = []; for (const n of names) ids.push(q.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  return { ...g, add, pile, hand: held, gone, go, rest, play, use, pickIds }
}

test('cards in the hand of the opponent become damage counters on their Active Pokemon', t => {
  const g = match(t, ['Handful'], ['Plain']); g.add(['Next', 'Wet', 'Seed'], 1, HAND); g.go(); assert.ok(!g.q()); assert.equal(g.harm('Plain'), 30)
  const h = match(t, ['Handful'], ['Plain']); h.go(); assert.equal(h.harm('Plain'), 0)
})

test('damage counters counted from the hand are capped', t => {
  for (const [card, n, cap] of [['Cap7', 3, 3], ['Cap7', 10, 7], ['Cap8', 9, 8]] as const) {
    const g = match(t, [card], ['Plain']); g.add(Array<string>(n).fill('Next'), 0, HAND); g.go(); assert.equal(g.harm('Plain'), cap * 10, `${card} with ${n}`)
  }
})

test('fewer cards than the opponent draws until both have as many', t => {
  const g = match(t, ['Balance'], ['Plain']); g.add(['Next'], 0, HAND); g.add(['Next', 'Wet', 'Seed', 'Zed'], 1, HAND); g.add(Array<string>(5).fill('Next')); g.go(); assert.ok(!g.q()); assert.deepEqual([g.hand().length, g.hand(1).length], [4, 4])
  for (const [mine, theirs] of [[4, 2], [3, 3]] as const) {
    const h = match(t, ['Balance'], ['Plain']); h.add(Array<string>(mine).fill('Next'), 0, HAND); h.add(Array<string>(theirs).fill('Wet'), 1, HAND); h.add(Array<string>(5).fill('Next')); h.go(); assert.deepEqual([h.hand().length, h.hand(1).length], [mine, theirs])
  }
})

test('the same number of cards or fewer draws until one more', t => {
  for (const [mine, theirs, now] of [[2, 2, 3], [1, 3, 4], [4, 2, 4], [3, 2, 3]] as const) {
    const g = match(t, ['Greedy'], ['Plain']); g.add(Array<string>(mine).fill('Next'), 0, HAND); g.add(Array<string>(theirs).fill('Wet'), 1, HAND); g.add(Array<string>(6).fill('Seed')); g.go(); assert.ok(!g.q()); assert.equal(g.hand().length, now, `${mine} to ${theirs}`)
  }
})

test('an opponent with at least six cards discards blind down to five', t => {
  for (const [n, left] of [[5, 5], [6, 5], [8, 5]] as const) {
    const g = match(t, ['Blind'], ['Plain']); g.add(Array<string>(n).fill('Next'), 1, HAND); g.go(); assert.ok(!g.q()); assert.equal(g.hand(1).length, left); assert.equal(g.gone(1).length, n - left); assert.doesNotMatch(g.lines(g.b).join('\n'), /Next|Wet|Seed|Zed/)
  }
})

test('looking at a large hand moves chosen cards to the deck', t => {
  const g = match(t, ['Peek'], ['Plain']); const names = ['Next', 'Wet', 'Seed', 'Zed', 'Next', 'Wet', 'Seed', 'Zed']; g.add(names, 1, HAND); g.add(Array<string>(4).fill('Next'), 1); g.go(); assert.ok(!g.q(g.b), 'only the attacker is asked'); const q = g.q()!; assert.equal(q.least, 3); assert.equal(q.most, 3); assert.equal(q.cards!.length, 8); g.pickIds('Next', 'Wet', 'Seed'); assert.equal(g.gone(1).length, 0); assert.equal(g.hand(1).length + g.pile(g.room.game.rules.deck!, 1).length, 12); assert.equal(g.hand(1).length, 6); assert.equal(g.pile(g.room.game.rules.deck!, 1).length, 6)
  const h = match(t, ['Peek'], ['Plain']); h.add(Array<string>(5).fill('Next'), 1, HAND); h.go(); assert.ok(!h.q()); assert.equal(h.hand(1).length, 5)
})

test('any number of cards may be discarded down to so many before drawing up to the limit', t => {
  const g = match(t, ['Refresh'], ['Plain']); g.add(Array<string>(12).fill('Next'), 0, HAND); g.add(Array<string>(15).fill('Seed')); g.go(); let q = g.q()!; assert.equal(q.least, 3); assert.equal(q.most, 12); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok).slice(0, 3).map(c => c.id) }); assert.ok(!g.q()); assert.deepEqual([g.hand().length, g.gone().length, g.pile(g.room.game.rules.deck!).length], [10, 3, 14])
  const fewer = match(t, ['Refresh'], ['Plain']); fewer.add(Array<string>(8).fill('Next'), 0, HAND); fewer.add(Array<string>(4).fill('Seed')); fewer.go(); q = fewer.q()!; assert.equal(q.least, 0); assert.equal(q.most, 8); fewer.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [] }); assert.deepEqual([fewer.hand().length, fewer.gone().length], [10, 0])
  const more = match(t, ['Refresh'], ['Plain']); more.add(Array<string>(10).fill('Next'), 0, HAND); more.add(Array<string>(2).fill('Seed')); more.go(); q = more.q()!; assert.equal(q.least, 1); assert.equal(q.most, 10)
  const empty = match(t, ['Refresh'], ['Plain']); empty.add(Array<string>(10).fill('Seed')); empty.go(); assert.ok(!empty.q()); assert.equal(empty.hand().length, 10)
  const four = match(t, ['Refill'], ['Plain']); four.add(Array<string>(6).fill('Next'), 0, HAND); four.add(Array<string>(4).fill('Seed')); four.go(); q = four.q()!; assert.equal(q.least, 2); assert.equal(q.most, 6)
  const low = match(t, ['Refill'], ['Plain']); low.add(Array<string>(4).fill('Next'), 0, HAND); low.add(Array<string>(2).fill('Seed')); low.go(); q = low.q()!; assert.equal(q.least, 0); low.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [] }); assert.equal(low.hand().length, 5)
})

test('a Supporter that asks for a discard before drawing', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Sift', 'Next']); g.add(['Wet', 'Seed', 'Zed'], 1, HAND); g.add(Array<string>(5).fill('Next')); g.play('Sift'); assert.ok(!g.q()); assert.equal(g.hand().length, 3); assert.deepEqual(g.gone().toSorted(), ['Next', 'Sift'])
  const h = match(t, ['Plain'], ['Plain'], {}, ['Sift', 'Next']); h.play('Sift'); assert.ok(!h.q()); assert.equal(h.hand().length, 0); assert.deepEqual(h.gone().toSorted(), ['Next', 'Sift'])
  const c = match(t, ['Plain'], ['Plain'], {}, ['Sift', 'Next', 'Wet']); c.add(Array<string>(4).fill('Seed'), 1, HAND); c.add(Array<string>(5).fill('Next')); c.play('Sift'); assert.ok(c.q()); assert.ok(!c.q(c.b)); assert.equal(c.q()!.cards!.length, 2); c.pickIds('Next'); assert.ok(!c.q()); assert.equal(c.hand().length, 4); assert.deepEqual(c.gone().toSorted(), ['Next', 'Sift'])
})

test('a card name shared by both hands adds damage', t => {
  for (const [mine, theirs, n] of [[['Next', 'Wet'], ['Next', 'Seed'], 120], [['Next', 'Wet'], ['Seed', 'Zed'], 30], [['Fire Energy'], ['Fire Energy'], 120]] as const) {
    const g = match(t, ['Match'], ['Plain'], { a: ['Fire Energy'] }); g.add([...mine], 0, HAND); g.add([...theirs], 1, HAND); g.go(); assert.equal(g.harm('Plain'), n, `${mine} / ${theirs}`)
  }
})

test('energy on both sides is counted for extra damage', t => {
  for (const [b, n] of [[['Water Energy', 'Water Energy'], 50], [['Water Energy'], 20], [[], 20]] as const) {
    const g = match(t, ['Tally'], ['Plain'], { a: ['Fire Energy'], b: [...b] }); g.go(); assert.equal(g.harm('Plain'), n)
  }
})

test('an attack of a Pokemon in the discard pile is used as this one', t => {
  const g = match(t, ['Echo'], ['Plain'], { a: ['Fire Energy'] }); g.add(['Big'], 1, g.room.game.rules.discard!); g.go(); assert.equal(g.harm('Plain'), 100)
  const h = match(t, ['Echo'], ['Plain'], { a: ['Fire Energy'] }); h.go(); assert.equal(h.harm('Plain'), 0)
})

test('a Tool or Technical Machine attached to a Pokemon comes back to the hand', t => {
  const g = match(t, ['Keeper'], ['Plain'], { a: ['Band', 'Machine'] }); g.use('Keeper'); assert.equal(g.q()!.cards!.filter(c => c.ok).length, 2); g.pickIds('Band'); assert.ok(g.hand().includes('Band')); assert.ok(g.card('Machine').on); g.use('Keeper'); assert.ok(!g.q()); assert.ok(g.hand().includes('Machine')); assert.equal(g.card('Machine'), undefined)
})
