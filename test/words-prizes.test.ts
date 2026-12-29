import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Mossbit: mon(), Tidedrop: mon(), Pebblet: mon(), Runelet: mon(), Glimlet: mon(), Sunmote: mon(), Spriglet: mon(), Wisplet: mon(),
  Siphonix: item("Add the top 2 cards of your opponent's deck to their Prize cards."),
  Revealix: item("Your opponent reveals their hand. Add a card you find there to their Prize cards face down."),
  Pileaddix: item("Add a card from your opponent's discard pile to their Prize cards face down."),
  Swapallix: item("Both players shuffle their Prize cards into their decks. Then, each player puts the top 3 cards of their deck face down as their Prize cards."),
  Recycleix: item("After counting your Prize cards, shuffle them into your deck. Then, take that many cards from the top of your deck and put them face down as your Prize cards."),
  Bottomix: item("Count your Prize cards, shuffle them, and put them on the bottom of your deck. Then, take that many cards from the top of your deck and put them face down as your Prize cards."),
  Treasuryix: item("Put up to 3 Prize cards into your hand. Then, for each Prize card you put into your hand in this way, put a card from your hand face down as a Prize card."),
  Vaultix: mon("[C] Vaultix: Count your Prize cards and put them into your hand. Then, take that many cards from the top of your deck and put them face down as your Prize cards. If you don't have that many cards in your deck, this attack does nothing."),
}

const match = (t: TestContext, opts: { hand?: string[]; on?: { a?: string[]; b?: string[] }; anns?: string[]; bobs?: string[] } = {}) => {
  const g = duel(t, CARDS, opts.anns ?? ['Plain'], opts.bobs ?? ['Zed'], opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const pick = (names: string[], seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, `nothing to pick ${names.join(', ')} from`)
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const chooseN = (n: number, seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q, 'nothing to choose a number for')
    assert.ok(q.choices.some(c => c.port === 'n' && c.value === n), `${n} is not a choice`)
    v.do({ do: 'answer', step: q.step, port: 'n', value: n })
  }
  const logs = (seat = 0) => (seat ? g.b : g.a).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  return { ...g, add, pile, play, pick, chooseN, logs, go, hand: (seat = 0) => pile(HAND, seat).toSorted() }
}

test('the top of a deck goes face down to its Prize cards', t => {
  const g = match(t, { hand: ['Siphonix'] })
  g.add(['Mossbit', 'Tidedrop', 'Pebblet'], 1)
  g.play('Siphonix')
  assert.ok(!g.q())
  assert.deepEqual(g.pile('Prizes', 1).toSorted(), ['Pebblet', 'Tidedrop'])
  assert.deepEqual(g.pile('Deck', 1), ['Mossbit'])
  assert.ok(g.data.seats[1].piles.Prizes.every(c => !c.up))
  assert.doesNotMatch(g.logs(), /Mossbit|Tidedrop|Pebblet/)
})

test('a card of a revealed hand goes face down to its Prize cards', t => {
  const g = match(t, { hand: ['Revealix'] })
  g.add(['Mossbit', 'Tidedrop'], 1, HAND)
  g.play('Revealix')
  const q = g.q()
  assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Mossbit', 'Tidedrop'])
  assert.ok(!g.q(g.b), 'only the acting player chooses')
  g.pick(['Tidedrop'])
  assert.deepEqual(g.pile('Prizes', 1), ['Tidedrop'])
  assert.deepEqual(g.hand(1), ['Mossbit'])
  assert.ok(g.data.seats[1].piles.Prizes.every(c => !c.up))
})

test('a card of the discard pile of the opponent goes face down to their Prize cards', t => {
  const g = match(t, { hand: ['Pileaddix'] })
  g.add(['Sunmote', 'Glimlet'], 1, 'Discard')
  g.play('Pileaddix')
  const q = g.q()
  assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Glimlet', 'Sunmote'])
  assert.ok(!g.q(g.b), 'only the acting player chooses')
  g.pick(['Sunmote'])
  assert.deepEqual(g.pile('Prizes', 1), ['Sunmote'])
  assert.deepEqual(g.pile('Discard', 1), ['Glimlet'])
  assert.ok(g.data.seats[1].piles.Prizes.every(c => !c.up))
  assert.doesNotMatch(g.logs(), /Sunmote/)
})

test('Prize cards are shuffled away and replaced', t => {
  const g = match(t, { hand: ['Swapallix'] })
  const ann = ['Mossbit', 'Tidedrop', 'Pebblet', 'Runelet', 'Glimlet', 'Sunmote'], bob = ['Spriglet', 'Wisplet']
  g.add(ann.slice(0, 2), 0, 'Prizes'); g.add(ann.slice(2), 0)
  g.add(bob, 1, 'Prizes'); g.add(['Mossbit', 'Sunmote'], 1)
  g.play('Swapallix')
  assert.ok(!g.q())
  assert.equal(g.data.seats[0].piles.Prizes.length, 3)
  assert.equal(g.data.seats[1].piles.Prizes.length, 3)
  assert.deepEqual([g.pile('Deck', 0).length, g.pile('Deck', 1).length], [3, 1])
  assert.deepEqual([...g.pile('Deck', 0), ...g.pile('Prizes', 0)].toSorted(), ann.toSorted())
  assert.deepEqual([...g.pile('Deck', 1), ...g.pile('Prizes', 1)].toSorted(), [...bob, 'Mossbit', 'Sunmote'].toSorted())
  assert.ok([0, 1].every(s => g.data.seats[s].piles.Prizes.every(c => !c.up)))

  const h = match(t, { hand: ['Recycleix'] })
  const cards = ['Mossbit', 'Tidedrop', 'Pebblet', 'Runelet', 'Glimlet', 'Sunmote', 'Spriglet']
  h.add(cards.slice(0, 4), 0, 'Prizes'); h.add(cards.slice(4), 0)
  h.play('Recycleix')
  assert.ok(!h.q())
  assert.equal(h.data.seats[0].piles.Prizes.length, 4)
  assert.deepEqual([...h.pile('Deck'), ...h.pile('Prizes')].toSorted(), cards.toSorted())
  assert.doesNotMatch(h.logs(), /Mossbit|Tidedrop|Pebblet|Runelet|Glimlet|Sunmote|Spriglet/)

  const j = match(t, { hand: ['Bottomix'] })
  j.add(['Mossbit', 'Tidedrop'], 0, 'Prizes'); j.add(['Pebblet', 'Runelet', 'Sunmote'], 0)
  j.play('Bottomix')
  assert.ok(!j.q())
  assert.deepEqual(j.pile('Prizes').toSorted(), ['Runelet', 'Sunmote'])
  assert.deepEqual(j.pile('Deck').toSorted(), ['Mossbit', 'Pebblet', 'Tidedrop'])
  assert.doesNotMatch(j.logs(), /Mossbit|Tidedrop|Pebblet|Runelet|Sunmote/)
})

test('up to so many Prize cards go to the hand, and the same number come from the hand', t => {
  const g = match(t, { hand: ['Treasuryix', 'Spriglet', 'Wisplet'] })
  g.add(['Mossbit', 'Tidedrop', 'Pebblet', 'Runelet'], 0, 'Prizes')
  g.play('Treasuryix')
  const q = g.q(); assert.ok(q); assert.equal(q.cards, undefined); assert.ok(!g.q(g.b))
  assert.deepEqual(q.choices.map(c => c.value), [0, 1, 2, 3])
  g.chooseN(2)
  assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Pebblet', 'Runelet', 'Spriglet', 'Wisplet'])
  assert.ok(!g.q(g.b))
  g.pick(['Spriglet'])
  g.pick(['Wisplet'])
  assert.ok(!g.q())
  assert.deepEqual(g.pile('Prizes').toSorted(), ['Mossbit', 'Spriglet', 'Tidedrop', 'Wisplet'])
  assert.deepEqual(g.hand(), ['Pebblet', 'Runelet'])
  assert.ok(g.data.seats[0].piles.Prizes.every(c => !c.up))
  assert.doesNotMatch(g.logs(), /Mossbit|Tidedrop|Pebblet|Runelet|Spriglet|Wisplet/)
})

test('Prizes are counted into the hand and refilled, or nothing happens when the deck is too small', t => {
  const g = match(t, { anns: ['Vaultix'], on: { a: ['Fire Energy'] } })
  g.add(['Mossbit', 'Tidedrop'], 0, 'Prizes'); g.add(['Glimlet', 'Sunmote'], 0)
  g.go()
  assert.ok(!g.q())
  assert.deepEqual(g.pile('Prizes').toSorted(), ['Glimlet', 'Sunmote'])
  assert.deepEqual(g.hand(), ['Mossbit', 'Tidedrop'])
  assert.doesNotMatch(g.logs(), /Mossbit|Tidedrop|Glimlet|Sunmote/)

  const h = match(t, { anns: ['Vaultix'], on: { a: ['Fire Energy'] } })
  h.add(['Mossbit', 'Tidedrop'], 0, 'Prizes'); h.add(['Sunmote'], 0)
  const before = { prizes: h.pile('Prizes').toSorted(), deck: h.pile('Deck').toSorted(), hand: h.hand() }
  h.go()
  assert.ok(!h.q())
  assert.deepEqual({ prizes: h.pile('Prizes').toSorted(), deck: h.pile('Deck').toSorted(), hand: h.hand() }, before)
  assert.match(h.logs(), /does nothing/)
  assert.doesNotMatch(h.logs(), /Mossbit|Tidedrop|Sunmote/)
})

test('nothing hidden is shown or named while Prize cards move', t => {
  const g = match(t, { hand: ['Treasuryix', 'Spriglet'] })
  g.add(['Mossbit', 'Tidedrop'], 0, 'Prizes')
  g.play('Treasuryix')
  const q = g.q(); assert.ok(q)
  assert.equal(q.cards, undefined, 'the number is chosen without showing the Prize cards')
  assert.ok(q.choices.every(c => /^\d+$/.test(c.label)))
  assert.ok(!g.q(g.b))
  g.chooseN(1)
  assert.ok(!g.q(g.b))
  const next = g.q(); assert.ok(next?.cards, 'the acting player sees their own hand')
  assert.deepEqual(next.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Spriglet', 'Tidedrop'])
  g.pick(['Tidedrop'])
  assert.ok(!g.q())
  assert.equal(typeof g.a.pile('Prizes'), 'number')
  assert.equal(typeof g.b.pile('Prizes'), 'number')
  assert.doesNotMatch(g.logs(0) + '\n' + g.logs(1), /Mossbit|Tidedrop|Spriglet/)
})
