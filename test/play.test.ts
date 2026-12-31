import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { can, fits, playable } from '../plugins/pokemon/play.ts'
import { type Kind, readPokemon } from '../plugins/pokemon/text.ts'
import type { Asked } from '../shared/messages.ts'
import { ACTIVE, BENCH, NO_AUTO, table } from './course.ts'
import { Viewer } from './room.ts'

const SMALL = ' | You may play any number of Item cards during your turn.', item = (Text: string) => ({ Stage: 'Trainer - Item', Text: Text + SMALL }), mon = (Type: string, HP = '60', Stage = 'Basic') => ({ Stage, HP, Type, Text: '' })
const CARDS: Record<string, Record<string, string>> = {
  Bug: mon('Grass'), Wasp: mon('Grass'), Fish: mon('Water'), Moth: mon('Grass', '110', 'Stage 1 - Bug'), Queen: mon('Grass', '150', 'Stage 2 - Moth'), Shark: mon('Water', '150', 'Stage 2 - Minnow'), 'Grass Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Odd Energy': { Stage: 'Energy - Special' },
  Tim: { Stage: 'Trainer - Supporter', Text: 'Draw 3 cards. | You may play only 1 Supporter card during your turn.' }, Research: { Stage: 'Trainer - Supporter', Text: 'Discard your hand and draw 7 cards.' },
  Net: item('Search your deck for a Basic [G] Pokemon or a [G] Energy card, reveal it, and put it into your hand. Then, shuffle your deck.'), Aila: item('Search your deck for a [W] Pokemon and an Item card, reveal them, and put them into your hand. Then, shuffle your deck.'),
  Nadia: item('Look at the top 4 cards of your deck and put 2 of them into your hand. Shuffle the other cards back into your deck.'), Set: item('Look at the top 7 cards of your deck. You may reveal up to 2 in any combination of [G] Pokemon and Basic [G] Energy cards you find there and put them into your hand. Shuffle the other cards back into your deck.'),
  Maris: item('Put up to 4 in any combination of [W] Pokemon and [W] Energy cards from your discard pile into your hand.'), Rod: item('Choose 1 or both: - Shuffle up to 2 Pokemon from your discard pile into your deck. - Shuffle up to 2 basic Energy cards from your discard pile into your deck.'),
  Heal: item('Your Active Pokemon recovers from all Special Conditions.'), Switch: item('Switch your Active Pokemon with 1 of your Benched Pokemon.'), Candy: item("Choose 1 of your Basic Pokemon in play. If you have a Stage 2 card in your hand that evolves from that Pokemon, put that card onto the Basic Pokemon to evolve it, skipping the Stage 1. You can't use this card during your first turn or on a Basic Pokemon that was put into play this turn."),
  Referee: item('Each player shuffles their hand into their deck and draws 4 cards.'), Nonsense: item('Dance around the table.'),
}
const TRAINER = [1.32, -0.72] as const
/** Ann's turn, with these cards in her hand and the rest in her deck. */
function turn(t: TestContext, hand: string[], deck: Record<string, number>) {
  const g = table(t, 'pokemon', ['Draw', 'Play'], undefined, NO_AUTO, CARDS), { room, all: [a, b], load } = g, count: Record<string, number> = {}; for (const n of hand) count[n] = (count[n] ?? 0) + 1
  load(a, count); a.do({ do: 'draw', n: 60 }); load(b, { Bug: 20 }); const { data } = room.game, pile = data.seats[0].piles
  // The rest goes under the cards that are already drawn.
  const c = new Viewer(room, 'Cat'); load(c, deck); const more = data.seats[2].piles.Deck; for (const q of more) Object.assign(q, { owner: 0, holder: 0 }); pile.Deck.push(...more.splice(0)); c.do({ do: 'leave' })
  a.do({ do: 'turnto', by: 1 }); data.turn.n = 5; const names = (v: Viewer) => v.hand().map(q => q.front.name).sort(), play = (n: string) => g.put(a, n, ...TRAINER, true), last = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked as Asked | null | undefined
  const pick = (...want: string[]) => { const q = last(a)!.question!, left = [...q.cards!]; const ids = want.map(n => { const i = left.findIndex(k => k.ok && k.front.name === n); assert.ok(i >= 0, n); return left.splice(i, 1)[0].id }); a.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  const zone = (n: string) => pile[n].map(q => data.prints[q.print].name)
  return { ...g, a, b, data, names, play, last, pick, zone }
}

test('kinds of cards are told from what is printed on them', () => {
  const k = (kind: Partial<Kind>, name: string) => fits(kind as Kind, { name, fields: CARDS[name] ?? {} })
  assert.deepEqual(['Grass Energy', 'Odd Energy', 'Bug', 'Net'].map(n => k({ is: 'energy' }, n)), [true, true, false, false]); assert.deepEqual(['Grass Energy', 'Water Energy', 'Odd Energy'].map(n => k({ is: 'energy', type: 'G' }, n)), [true, false, false])
  assert.deepEqual(['Bug', 'Moth', 'Fish'].map(n => k({ is: 'pokemon', stage: 'basic', type: 'G' }, n)), [true, false, false]); assert.deepEqual(['Bug', 'Moth'].map(n => k({ is: 'pokemon', maxHp: 90 }, n)), [true, false]); assert.deepEqual(['Bug', 'Moth'].map(n => k({ is: 'pokemon', stage: 'evolution' }, n)), [false, true])
  assert.deepEqual(['Net', 'Tim', 'Bug'].map(n => k({ is: 'item' }, n)), [true, false, false]); assert.deepEqual(['Net', 'Tim'].map(n => k({ is: 'supporter' }, n)), [false, true])
  const s = (stage: string, tag: string) => fits({ is: 'pokemon', tag }, { name: 'X', fields: { Stage: stage, HP: '200' } }); assert.deepEqual([s('Basic (V)', 'V'), s('VMAX (Dynamax) - X V', 'V'), s('Basic (EX)', 'V'), s('Basic (EX)', 'ex'), s('Basic (ex)', 'ex')], [true, true, false, false, true])
})
test('a card is only carried out when all of it can be', () => {
  const read = (n: string) => playable(readPokemon({ name: n, text: CARDS[n].Text })); for (const n of ['Tim', 'Research', 'Net', 'Aila', 'Nadia', 'Set', 'Maris', 'Rod', 'Heal', 'Switch', 'Referee']) assert.ok(read(n), n)
  assert.ok(read('Candy')); assert.equal(read('Nonsense'), null); assert.equal(can([{ do: 'may', steps: [{ do: 'draw', n: 1 }, { do: 'sing' } as never] }]), false)
})
test('Tim draws three cards and goes to the discard pile, wherever it was put down from', t => {
  const { a, b, data, names, play, zone, lines, last } = turn(t, ['Tim'], { Bug: 10 }); lines(b); b.got = []; play('Tim'); assert.equal(names(a).length, 4); assert.deepEqual(zone('Discard'), ['Tim']); assert.equal(data.table.length, 0); assert.ok(!last(a))
  const seen = b.got.find(m => m.t === 'shown'); assert.ok(seen?.t === 'shown' && seen.cards[0].name === 'Tim', 'the others see it all the same'); assert.ok(lines(b).includes('Ann draws 3 cards'))
})
test('cards are looked for in the deck, and only the right ones can be taken', t => {
  const { a, b, room, play, last, pick, names, zone, lines, notices } = turn(t, ['Net'], { Bug: 1, Moth: 1, Fish: 6, 'Grass Energy': 1, 'Water Energy': 1 }), { data } = room.game
  data.seats[0].piles.Deck.sort((x, y) => Number(data.prints[x.print].name === 'Fish') - Number(data.prints[y.print].name === 'Fish')); play('Net'); const q = last(a)!.question!
  assert.deepEqual([q.title, q.least, q.most, q.hint], ['Net', 0, 1, 'Choose up to 1 from your deck.']); assert.ok(q.cards!.filter(c => c.ok).every(c => ['Bug', 'Grass Energy'].includes(c.front.name))); assert.equal(q.cards!.length, zone('Deck').length, 'one may see the whole deck')
  assert.deepEqual(last(b), { question: null, card: 'Net', waiting: ['Ann'] }); assert.ok(!JSON.stringify(b.got.filter(m => m.t === 'asked')).includes('Moth'), 'nobody else sees the deck')
  const wrong = q.cards!.find(c => !c.ok)!, before = zone('Deck').length; a.do({ do: 'answer', step: q.step, port: 'pick', ids: [wrong.id] }); b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards![0].id] }); assert.equal(zone('Deck').length, before)
  a.do({ do: 'turnto', by: 1 }); assert.equal(notices(a).at(-1), 'Net is not done yet'); lines(b); const n = names(a).length; pick(q.cards![0].front.name); assert.equal(names(a).length, n + 1); assert.ok(lines(b).some(l => /reveals and moves (Bug|Grass Energy)/.test(l))); assert.equal(last(a), null); assert.deepEqual(zone('Discard'), ['Net'])
  assert.ok(!data.seats[0].piles.Deck.some(c => q.cards!.some(k => k.id === c.id)), 'after shuffling nobody knows a card again')
})
test('every kind of card is asked for by itself', t => {
  const { a, play, last, pick, names } = turn(t, ['Aila', 'Net'], { Fish: 5, Tim: 5 }); play('Aila'); assert.ok(last(a)!.question!.cards!.some(c => c.ok)); pick('Fish'); assert.equal(last(a)!.question!.cards!.filter(c => c.ok).length, 0, 'there is no Item, but one may look')
  a.do({ do: 'answer', step: last(a)!.question!.step, port: 'pick', ids: [] }); assert.equal(last(a), null); assert.ok(names(a).includes('Fish'))
})
test('looking at the top cards of the deck', t => {
  const { a, data, play, last, pick, names, zone } = turn(t, ['Nadia', 'Set'], { Bug: 12 }); play('Nadia'); let q = last(a)!.question!; assert.deepEqual([q.cards!.length, q.least, q.most], [4, 2, 2]); assert.deepEqual(q.cards!.map(c => c.id), data.seats[0].piles.Deck.slice(-4).map(c => c.id).reverse())
  const n = names(a).length; a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards![0].id] }); assert.equal(names(a).length, n, 'two and no less'); pick('Bug', 'Bug'); assert.equal(names(a).length, n + 2)
  play('Set'); q = last(a)!.question!; assert.deepEqual([q.cards!.length, q.least, q.most], [7, 0, 2]); a.do({ do: 'answer', step: q.step, port: 'pick' }); assert.equal(last(a), null); assert.equal(zone('Deck').length, 9)
})
test('cards come back from the discard pile, and one or both parts of a card can be chosen', t => {
  const { a, data, play, last, pick, zone, names } = turn(t, ['Maris', 'Rod', 'Fish', 'Fish', 'Bug', 'Water Energy', 'Odd Energy'], { Bug: 5 }), away = (n: string) => a.do({ do: 'pile', ids: [a.hand().find(c => c.front.name === n)!.id], zone: 'Discard', at: 'top' }); for (const n of ['Fish', 'Fish', 'Bug', 'Water Energy', 'Odd Energy']) away(n)
  play('Maris'); assert.deepEqual(last(a)!.question!.cards!.map(c => c.front.name).sort(), ['Fish', 'Fish', 'Water Energy']); pick('Fish'); assert.ok(names(a).includes('Fish'))
  play('Rod'); assert.deepEqual(last(a)!.question!.choices.map(c => c.label), ['Shuffle up to 2 Pokemon from your discard pile into your deck', 'Shuffle up to 2 basic Energy cards from your discard pile into your deck', 'Both']); const q = last(a)!.question!, deck = data.seats[0].piles.Deck.length; a.do({ do: 'answer', step: q.step, port: 'choose', value: 3 })
  pick('Fish', 'Bug'); pick('Water Energy'); assert.equal(data.seats[0].piles.Deck.length, deck + 3); assert.deepEqual(zone('Discard').toSorted(), ['Maris', 'Odd Energy', 'Rod'])
})
test('switching and healing Pokémon in play', t => {
  const { a, data, play, last, put, zone } = turn(t, ['Switch', 'Heal', 'Bug', 'Fish', 'Wasp'], { Tim: 5 }); put(a, 'Bug', ...ACTIVE, true); const bug = data.table[0]; Object.assign(bug, { turn: 2, counters: { blue: 1, white: 3 } }); const at = { x: bug.x, z: bug.z }
  play('Heal'); assert.deepEqual([bug.turn, bug.counters], [0, { white: 3 }]); put(a, 'Fish', ...BENCH, true); put(a, 'Wasp', BENCH[0] + 0.66, BENCH[1], true); play('Switch'); const q = last(a)!.question!; assert.deepEqual(q.cards!.map(c => c.front.name).sort(), ['Fish', 'Wasp'])
  a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.front.name === 'Wasp')!.id] }); const wasp = data.table.find(c => data.prints[c.print].name === 'Wasp')!; assert.deepEqual({ x: wasp.x, z: wasp.z }, at); assert.notEqual(bug.z, at.z); assert.deepEqual(zone('Discard'), ['Heal', 'Switch'])
})
test('a card can be about both players', t => { const { a, b, play } = turn(t, ['Referee', 'Bug'], { Bug: 10 }); b.do({ do: 'draw', n: 9 }); play('Referee'); assert.deepEqual([a.hand().length, b.hand().length], [4, 4]) })
test('coins decide, and everybody sees them', t => {
  const cards = { ...CARDS, Skates: item('Flip a coin. If heads, draw 3 cards.') }; for (const heads of [true, false]) {
    const g = table(t, 'pokemon', ['Draw', 'Play'], ['Ann'], undefined, cards), [a] = g.all; g.load(a, { Skates: 20 }); a.do({ do: 'turnto', by: 1 }); g.room.game.coin = () => heads; a.got = []; g.put(a, 'Skates', ...TRAINER, true)
    assert.equal(a.hand().length, heads ? 3 : 0); const roll = a.got.find(m => m.t === 'roll'); assert.ok(roll?.t === 'roll' && roll.text === `flips a coin for Skates: ${heads ? 'heads' : 'tails'}`)
  }
})
test('what has to be discarded first is a price: without it nothing happens', t => {
  const cards = { ...CARDS, Ultra: item('Discard 2 cards from your hand. If you do, search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.') }
  const g = table(t, 'pokemon', ['Draw', 'Play'], ['Ann'], undefined, cards), [a] = g.all, { data } = g.room.game, own = data.seats[0].piles; g.load(a, { Ultra: 20 }); a.do({ do: 'draw', n: 2 }); g.lines(a); g.put(a, 'Ultra', ...TRAINER, true)
  assert.equal(own.Discard.length, 0); assert.equal(data.table.length, 1); assert.ok(g.lines(a).includes('Do what Ultra says by hand: you do not have the cards to discard for it')); a.do({ do: 'pile', ids: [data.table[0].id], zone: 'Discard', at: 'top' })
  a.do({ do: 'draw', n: 3 }); g.put(a, 'Ultra', ...TRAINER, true); const q = g.last(a)!.question!; assert.deepEqual([q.least, q.most, q.cards!.length], [2, 2, 3]); a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.slice(0, 2).map(c => c.id) }); assert.equal(own.Discard.length, 3); assert.equal(g.last(a)!.question!.hint, 'There is no card that fits.')
})
test('a card that is not understood is left to its player, who alone is told', t => {
  const { a, b, data, play, lines } = turn(t, ['Nonsense'], { Bug: 3 }); lines(a); lines(b); play('Nonsense'); assert.ok(lines(a).includes('Do what Nonsense says by hand')); assert.ok(!lines(b).some(l => /by hand/.test(l))); assert.equal(data.table.length, 1); assert.equal(data.effect, undefined)
})
test('nothing happens in the turn of somebody else, or for a card that is put elsewhere', t => {
  const { a, data, play, names, put } = turn(t, ['Tim', 'Tim'], { Bug: 9 }); const n = names(a).length; put(a, 'Tim', ...BENCH, true); assert.equal(names(a).length, n - 1); a.do({ do: 'turnto', by: 1 }); play('Tim'); assert.equal(names(a).length, n - 1); assert.equal(data.table.length, 1)
})
test('a card waits through a new start of the server, and can be stopped', t => {
  const g = turn(t, ['Net'], { Bug: 9 }); g.play('Net'); const room = g.again(), c = new Viewer(room, null, g.a.key), q = g.last(c)!.question!, own = room.game.data.seats[0].piles; assert.equal(q.title, 'Net'); const ids = own.Deck.map(k => k.id)
  c.do({ do: 'byhand' }); assert.equal(room.game.data.effect, undefined); assert.equal(g.last(c), null); assert.ok(own.Deck.every(k => !ids.includes(k.id)), 'whoever looked through the deck has to shuffle it'); assert.equal(room.game.data.table.length, 1, 'the card stays where it is')
})
test('Odd Sweet puts a Stage 2 card on a Basic Pokémon of the same line', t => {
  const cards = ['Candy', 'Candy', 'Candy', 'Bug', 'Bug', 'Fish', 'Queen', 'Shark'], g = turn(t, cards, { Tim: 9 }), { a, data, play, last, names, lines } = g, line: Record<string, string[]> = { moth: ['Bug'], minnow: ['Fish'] }; g.room.game.before = n => line[n] ?? []
  g.put(a, 'Bug', ...ACTIVE, true); const [bug] = data.table; Object.assign(bug, { counters: { white: 3, blue: 1 } }); lines(a); play('Candy'); assert.ok(lines(a).some(l => /by hand: no Stage 2 card/.test(l)), 'it came into play this turn'); a.do({ do: 'pile', ids: [data.table.at(-1)!.id], zone: 'Discard', at: 'top' })
  a.do({ do: 'turnto', by: 1 }); a.do({ do: 'turnto', by: 1 }); play('Candy'); assert.equal(last(a) ?? null, null, 'there is only one way'); const queen = data.table.find(c => data.prints[c.print].name === 'Queen')!; assert.equal(bug.on, queen.id); assert.deepEqual(queen.counters, { white: 5 }, 'with two rounds of Poison, which it is now rid of'); assert.equal(g.zone('Discard').length, 2); assert.ok(names(a).includes('Shark'))
  const h = turn(t, cards, { Tim: 9 }); h.room.game.before = n => line[n] ?? []; h.put(h.a, 'Bug', ...ACTIVE, true); h.put(h.a, 'Bug', ...BENCH, true); h.put(h.a, 'Fish', BENCH[0] + 0.66, BENCH[1], true); for (const c of h.data.table) c.since = 1
  h.play('Candy'); assert.deepEqual(h.last(h.a)!.question!.cards!.map(c => c.front.name).sort(), ['Queen', 'Shark']); h.pick('Queen'); assert.equal(h.last(h.a)!.question!.hint, 'Choose the Pokémon that evolves.'); assert.equal(h.last(h.a)!.question!.cards!.length, 2); h.pick('Bug'); assert.equal(h.last(h.a), null); assert.equal(h.data.table.filter(c => c.under).length, 1)
})
