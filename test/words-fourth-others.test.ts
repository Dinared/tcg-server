import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'
import { seats as seatPlaces } from '../shared/layout.ts'
import { slotOf } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(),
  'Delta Pal': mon('[C] Tap: 10 damage.', { Stage: 'Basic - Delta', Type: 'Water' }),
  'Metal Energy': energy, 'Fire Energy': energy,
  Scout: item('Search your deck for a [M] Energy card or a Basic Pokemon (or Evolution card) that has Delta on its card, show it to your opponent, and put it into your hand. Shuffle your deck afterward.'),
  Swap: item("Discard 2 cards from your hand. Search your discard pile for a Trainer card, show it to your opponent, and put it into your hand. You can't choose Swap with the effect of this card."),
  Quip: item('Draw a card.'), Filler: item(''),
  Gather: item('Search your discard pile for 2 basic Energy cards and any combination of 2 Basic Pokemon or Evolution cards, show them to your opponent, and put them on top of your deck. Shuffle your deck afterward.'),
}

/** Ann plays the Trainer card in `hand`; `deck` and `discard` are what is put in those places beside the start. */
const match = (t: TestContext, hand: string[], deck: string[] = [], discard: string[] = []) => {
  const g = duel(t, CARDS, ['Plain'], ['Next'], {}, hand), { game } = g.room
  const add = (names: string[], zone: string) => game.add(0, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  add(deck, game.rules.deck!); add(discard, game.rules.discard!)
  const pile = (zone: string) => g.data.seats[0].piles[zone].map(c => g.data.prints[c.print].name)
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const pick = (names: string[]) => {
    const q = g.q(); assert.ok(q?.cards, 'Ann chooses cards')
    const ids: string[] = []
    for (const n of names) ids.push(q.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id)
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  return { ...g, pile, play, pick, hand: () => pile(HAND).toSorted(), discard: () => pile(game.rules.discard!).toSorted(), deck: () => pile(game.rules.deck!).toSorted(), log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}

test('a search for an [M] Energy or a Delta Basic Pokemon offers only those, and the chosen card alone is shown', t => {
  const g = match(t, ['Scout'], ['Metal Energy', 'Delta Pal', 'Plain', 'Fire Energy'])
  g.play('Scout')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Delta Pal', 'Metal Energy'])
  g.pick(['Metal Energy'])
  assert.deepEqual(g.hand(), ['Metal Energy'])
  assert.deepEqual(g.deck(), ['Delta Pal', 'Fire Energy', 'Plain'])
  assert.match(g.log(), /Metal Energy/)
  assert.doesNotMatch(g.log(), /Plain|Fire Energy|Delta Pal/)
})

test('a search with nothing to find leaves the hand as it was and the deck shuffled', t => {
  const g = match(t, ['Scout'], ['Plain', 'Fire Energy'])
  g.play('Scout')
  assert.equal(g.q()?.cards?.some(c => c.ok) ?? false, false)
  assert.deepEqual(g.hand(), [])
  assert.deepEqual(g.deck(), ['Fire Energy', 'Plain'])
})

test('a discard search takes 2 basic Energy and 2 Basic or Evolution Pokemon to the top of the deck, and the deck is shuffled', t => {
  const g = match(t, ['Gather'], [], ['Metal Energy', 'Fire Energy', 'Plain', 'Delta Pal', 'Next'])
  g.play('Gather')
  // Only two basic Energy are there, so both go without a choice; the Pokemon are chosen from the three that are there.
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Delta Pal', 'Next', 'Plain'])
  g.pick(['Next', 'Plain'])
  assert.deepEqual(g.discard(), ['Delta Pal', 'Gather'])
  assert.deepEqual(g.deck(), ['Fire Energy', 'Metal Energy', 'Next', 'Plain'])
  assert.match(g.log(), /Metal Energy/)
  assert.doesNotMatch(g.log(), /Delta Pal/)
})

test('the discard search and the Delta search read as the wordings they are', () => {
  const [scout] = readPokemon({ name: 'Scout', hp: '', text: CARDS.Scout.Text }) as { kind: string; steps: Record<string, any>[] }[]
  assert.equal(scout.kind, 'play')
  assert.deepEqual(scout.steps[0].take, [{ n: 1, of: [{ is: 'energy', type: 'M' }, { is: 'pokemon', trait: 'Delta' }] }])
  const [gather] = readPokemon({ name: 'Gather', hp: '', text: CARDS.Gather.Text }) as { kind: string; steps: Record<string, any>[] }[]
  assert.equal(gather.kind, 'play')
  assert.deepEqual(gather.steps[0].take, [
    { n: 2, of: [{ is: 'energy', basic: true }] },
    { n: 2, of: [{ is: 'pokemon', stage: 'basic' }, { is: 'pokemon', stage: 'evolution' }] },
  ])
  assert.equal(gather.steps[0].to.zone, 'top')
})

const SEATS = seatPlaces(10), POKE = plugins.get('pokemon')!
const STADIUM = "This card stays in play when you play it. Discard this card if another Stadium card comes into play. If another card with the same name is in play, you can't play this card. | Each player can't have more than 3 Benched Pokemon. | When this card comes into play, each player discards Benched Pokemon and any cards attached to them until they have 3 Benched Pokemon. (You discard your Pokemon first.)"

test('a Stadium that cuts both Benches to three when it comes into play has each player discard, the player who played it first', t => {
  const cards: Record<string, Record<string, string>> = { ...CARDS, Mate: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: '[C] Tap: 10 damage.' }, Rest: { Stage: 'Trainer - Stadium', Text: STADIUM } }
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO, cards), { room, all: [a, b], load, put } = g, { data } = room.game
  const name = (c: { print: number }) => data.prints[c.print].name
  const lay = (v: Viewer, names: string[], extra: string[]) => {
    const all = [...names, ...extra], n: Record<string, number> = {}; for (const c of all) n[c] = (n[c] ?? 0) + 1
    load(v, n); v.do({ do: 'draw', n: all.length })
    names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.35 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
  }
  lay(a, ['Plain', 'Mate', 'Mate', 'Mate', 'Mate'], ['Rest']); lay(b, ['Next', 'Mate', 'Mate', 'Mate', 'Mate'], [])
  data.turn.n = 3; data.turn.seat = 0; g.lines(a); g.lines(b)
  const q = (v: Viewer) => g.last(v)?.question ?? null
  const bench = (seat: number) => data.table.filter(c => c.holder === seat && slotOf({ ours: POKE, me: seat, seat: SEATS[seat] }, c) === POKE.texts!.bench)
  const pickOne = (v: Viewer) => { const quest = q(v)!; assert.equal(quest.least, 1); const c = quest.cards!.find(k => k.ok)!; v.do({ do: 'answer', step: quest.step, port: 'pick', ids: [c.id] }) }
  const hand = a.hand().find(c => c.front.name === 'Rest')!
  a.do({ do: 'pile', ids: [hand.id], zone: '*Stadium', at: 'top' })
  assert.ok(q(a), 'Ann, who played the Stadium, goes first')
  assert.equal(q(b), null, 'Bob waits')
  pickOne(a)
  assert.ok(q(b), 'then Bob')
  pickOne(b)
  assert.deepEqual([bench(0).length, bench(1).length], [3, 3])
  assert.equal(name(data.table.find(c => c.holder === 0 && slotOf({ ours: POKE, me: 0, seat: SEATS[0] }, c) === POKE.texts!.active)!), 'Plain')
})

test('a discard search for a Trainer card that leaves out the card itself, after discarding 2 cards', t => {
  const g = match(t, ['Swap', 'Filler', 'Filler'], [], ['Quip', 'Quip'])
  g.play('Swap')
  assert.ok(g.q()!.cards, 'Ann chooses 2 cards to discard from hand')
  g.pick(['Filler', 'Filler'])
  // This card is in the discard pile by now too, but it is not offered.
  const offered = g.q()!.cards!.filter(c => c.ok).map(c => c.front.name)
  assert.ok(offered.includes('Quip'))
  assert.ok(!offered.includes('Swap'), 'the card itself is not offered')
  g.pick(['Quip'])
  assert.deepEqual(g.hand(), ['Quip'])
  assert.match(g.log(), /Quip/)
})

test('when Bob plays the Stadium, Bob is asked first, and both Benches are cut to three at once, not at the end of the turn', t => {
  const cards: Record<string, Record<string, string>> = { ...CARDS, Mate: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: '[C] Tap: 10 damage.' }, Rest: { Stage: 'Trainer - Stadium', Text: STADIUM } }
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO, cards), { all: [a, b], load, put } = g, { data } = g.room.game
  const lay = (v: Viewer, names: string[], extra: string[]) => {
    const all = [...names, ...extra], n: Record<string, number> = {}; for (const c of all) n[c] = (n[c] ?? 0) + 1
    load(v, n); v.do({ do: 'draw', n: all.length })
    names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.35 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
  }
  lay(a, ['Plain', 'Mate', 'Mate', 'Mate', 'Mate'], []); lay(b, ['Next', 'Mate', 'Mate', 'Mate', 'Mate'], ['Rest'])
  data.turn.n = 3; data.turn.seat = 1; g.lines(a); g.lines(b)
  const q = (v: Viewer) => g.last(v)?.question ?? null
  const bench = (seat: number) => data.table.filter(c => c.holder === seat && slotOf({ ours: POKE, me: seat, seat: SEATS[seat] }, c) === POKE.texts!.bench)
  const pickOne = (v: Viewer) => { const quest = q(v)!; assert.equal(quest.least, 1); const c = quest.cards!.find(k => k.ok)!; v.do({ do: 'answer', step: quest.step, port: 'pick', ids: [c.id] }) }
  const card = b.hand().find(c => c.front.name === 'Rest')!
  b.do({ do: 'pile', ids: [card.id], zone: '*Stadium', at: 'top' })
  assert.ok(q(b), 'Bob, who played the Stadium, is asked first')
  assert.equal(q(a), null, 'Ann waits')
  pickOne(b)
  assert.ok(q(a), 'then Ann')
  assert.equal(bench(0).length, 4, 'Ann still has 4 Benched while she is asked')
  pickOne(a)
  assert.deepEqual([bench(0).length, bench(1).length], [3, 3], 'cut at once, in the same turn')
  assert.equal(data.turn.seat, 1)
})

/** What a player was told in the log. */
const logOf = (v: { got: { t: string; lines?: { text: string }[] }[] }) => v.got.flatMap(m => (m.t === 'log' ? m.lines ?? [] : [])).map(l => l.text).join('\n')

/** Ann plays a Trainer from her hand; the decks of both are filled in `decks` (the last card is the top). */
const play = (t: TestContext, name: string, hand: string[], decks: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, { ...CARDS, Trick: item("Look at the top card of either player's deck. You may discard that card or return it to the top of the deck.") }, ['Plain'], ['Next'], {}, hand)
  const { game } = g.room
  const stock = (seat: number, names: string[]) => game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] ?? CARDS.Filler })), game.rules.deck!, 'x')
  stock(0, decks.a ?? ['Fire Energy']); stock(1, decks.b ?? ['Fire Energy'])
  const pile = (seat: number) => g.data.seats[seat].piles[game.rules.deck!].map(c => g.data.prints[c.print].name)
  const discard = (seat: number) => g.data.seats[seat].piles[game.rules.discard!].map(c => g.data.prints[c.print].name)
  g.put(g.a, name, 1.32, -0.72, true)
  const answer = (label: string) => { const q = g.q(); assert.ok(q, `a question for ${label}`); const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is offered`); g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  return { g, pile, discard, answer, hasQ: () => !!g.q() }
}

test('a look at either deck: the top card is seen by the player only, and goes to the discard pile of its own deck or stays on top', t => {
  const cases = [
    { deck: "Your opponent's deck", seat: 1, discard: true },
    { deck: "Your opponent's deck", seat: 1, discard: false },
    { deck: 'Your deck', seat: 0, discard: true },
    { deck: 'Your deck', seat: 0, discard: false },
  ]
  for (const c of cases) {
    const x = play(t, 'Trick', ['Trick'], { a: ['Fire Energy', 'Metal Energy'], b: ['Fire Energy', 'Metal Energy'] })
    const before = x.pile(c.seat)
    x.answer(c.deck)
    const shown = x.g.q()!
    assert.ok(shown.cards?.some(k => k.front.name === 'Metal Energy'), 'the top card of that deck is shown to Ann')
    assert.doesNotMatch(logOf(x.g.b), /Metal Energy/, 'the opponent does not see the looked-at card')
    x.answer('Done')
    x.answer(c.discard ? 'Discard it' : 'Put it back')
    assert.deepEqual(x.pile(c.seat), c.discard ? before.filter(n => n !== 'Metal Energy') : before, `${c.deck}, ${c.discard ? 'discard' : 'keep'}`)
    assert.equal(x.discard(c.seat).includes('Metal Energy'), c.discard)
    assert.equal(x.discard(1 - c.seat).includes('Metal Energy'), false, 'the other deck is untouched')
  }
})

/** Both players' Benches are counted by what is in play. Each deck is stocked with the names given. */
const twoSides = (t: TestContext, hand: string[], decks: { a: string[]; b: string[] }, benches: { a?: string[]; b?: string[] } = {}) => {
  const cards = { ...CARDS, Search: item("Your opponent may search their deck for 1 Basic Pokemon card and put it onto their Bench. Then, you may search your deck for 1 Basic Pokemon card and put it onto your Bench. Then, each player shuffles their deck. (A player can't do any of this if their Bench is full.)") }
  const g = duel(t, cards, ['Plain'], benches.b ?? ['Next'], {}, hand)
  const { game } = g.room
  const stock = (seat: number, names: string[]) => game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: cards[n as keyof typeof cards] })), game.rules.deck!, 'x')
  stock(0, decks.a); stock(1, decks.b)
  const bench = (seat: number) => g.data.table.filter(c => c.holder === seat && slotOf({ ours: POKE, me: seat, seat: SEATS[seat] }, c) === POKE.texts!.bench)
  return { g, bench, deck: (seat: number) => g.data.seats[seat].piles[game.rules.deck!].length }
}

/** The answer of a player to the question put to them: the cards `names` picked, or nothing for Done. */
const choose = (g: ReturnType<typeof duel>, v: typeof g.a, names: string[]) => {
  const q = g.q(v)!
  const ids = names.map(n => q.cards!.find(c => c.ok && c.front.name === n)!.id)
  v.do({ do: 'answer', step: q.step, port: 'pick', ids })
}

test('a search for a Basic Pokemon: the opponent is asked first, may take one, then the player who played it, and nothing is put on a full Bench', t => {
  const x = twoSides(t, ['Search'], { a: ['Plain', 'Fire Energy'], b: ['Plain', 'Fire Energy'] })
  x.g.put(x.g.a, 'Search', 1.32, -0.72, true)
  assert.ok(x.g.q(x.g.b)?.cards, 'Bob is asked first')
  assert.equal(x.g.q(x.g.a), null, 'Ann waits')
  choose(x.g, x.g.b, ['Plain'])
  assert.equal(x.bench(1).length, 1, "Bob's Basic Pokemon is on his Bench")
  assert.equal(x.bench(0).length, 0)
  assert.ok(x.g.q(x.g.a)?.cards, 'then Ann')
  choose(x.g, x.g.a, [])
  assert.equal(x.bench(0).length, 0, 'Ann declined')
  assert.equal(x.bench(1).length, 1)
  assert.equal(x.deck(1), 1, "only Bob's Basic Pokemon left his deck")
})

test('a search for a Basic Pokemon: when the opponent declines and the player who played it accepts, only that side gets a Pokemon', t => {
  const x = twoSides(t, ['Search'], { a: ['Plain', 'Fire Energy'], b: ['Plain', 'Fire Energy'] })
  x.g.put(x.g.a, 'Search', 1.32, -0.72, true)
  choose(x.g, x.g.b, [])
  assert.equal(x.bench(1).length, 0, 'Bob declined')
  choose(x.g, x.g.a, ['Plain'])
  assert.equal(x.bench(0).length, 1, 'Ann took one')
  assert.equal(x.bench(1).length, 0)
})

test('a search for a Basic Pokemon: with a full Bench the opponent is not asked, and the player who played it still is', t => {
  const x = twoSides(t, ['Search'], { a: ['Plain', 'Fire Energy'], b: ['Plain', 'Fire Energy'] }, { b: ['Next', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  assert.equal(x.bench(1).length, 5)
  x.g.put(x.g.a, 'Search', 1.32, -0.72, true)
  assert.equal(x.g.q(x.g.b), null, 'Bob has no free place and is not asked')
  assert.ok(x.g.q(x.g.a)?.cards, 'Ann is asked')
  choose(x.g, x.g.a, ['Plain'])
  assert.equal(x.bench(0).length, 1)
  assert.equal(x.bench(1).length, 5)
})
