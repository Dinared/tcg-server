import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Seed: mon(), Weak: mon(), Mint: mon(), Fern: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Hut: { Stage: 'Trainer - Stadium', Text: 'Nothing.' }, 'A Red Ball': item('Draw a card.'), 'A Blue Ball': item('Draw a card.'),
  TopA: item("Look at the top 2 cards of your opponent's deck and put 1 of them back. Put the other card on the bottom of their deck."),
  TopB: item("Look at the top 2 cards of your opponent's deck, discard 1 of them, and put the other card back."),
  Weigh: item('Look at the top 4 cards of your deck and put as many of them as you like back on top of your deck in any order. Then, put the remaining cards on the bottom of your deck in any order.'),
  Gather: item('Look at the top 6 cards of your deck, and you may reveal any number of Pokemon you find there and put them into your hand. Shuffle the other cards back into your deck.'),
  Deploy: item('Look at the top 9 cards of your deck, and you may put any number of Pokemon you find there onto your Bench. Shuffle the other cards back into your deck.'),
  Gift: item('Reveal the top 2 cards of your deck and your opponent chooses 1 of them. Put that card into your hand and the other card on the bottom of your deck.'),
  Share: mon('[C] Share: Each player reveals the top 2 cards of their deck, then draws those cards.'),
  Dilemma: mon("[C] Pick: Look at the top 3 cards of your deck. You may put those cards into your hand. If you don't, discard those cards and draw 3 cards."),
  Deluge: mon('[W] Deluge: 30+ damage. Reveal the top 7 cards of your deck. This attack does 30 more damage times the amount of [W] Energy you find there. Then, shuffle those Energy cards back into your deck and discard the other cards.'),
}

const match = (t: TestContext, hand: string[], decks: [string[], string[]] = [[], []], more: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] } } = {}) => {
  const g = duel(t, CARDS, more.anns ?? ['Plain'], more.bobs ?? ['Next'], more.on ?? {}, hand), { game } = g.room
  const add = (names: string[], seat = 0) => {
    if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
  }
  add(decks[0], 0); add(decks[1], 1)
  const who = (seat: number) => (seat ? g.b : g.a), pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const q = (seat = 0) => g.q(who(seat))
  const pick = (names: string[], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, `nothing to pick ${names} from`)
    const ids: string[] = []; for (const n of names) { const c: { id: string } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const say = (label: string, seat = 0) => {
    const qq = q(seat); assert.ok(qq, `there is no question for ${label}`); const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`)
    who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  return {
    ...g, game, add, q, pick, say, pile, log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n'),
    hand: (seat = 0) => pile(HAND, seat).toSorted(), gone: (seat = 0) => pile(game.rules.discard!, seat).toSorted(),
    play: (n: string) => g.put(g.a, n, 1.32, -0.72, true),
  }
}

test('the full ability wordings for top choices are read', () => {
  const ability = readPokemon({ name: 'Ink', hp: '100', text: "Ability: Scan. Once during your turn, you may look at the top 2 cards of your opponent's deck and put 1 of them back. Put the other card on the bottom of their deck." })[0]
  const power = readPokemon({ name: 'Moss', hp: '100', text: "Poke-Power: Pick. Once during your turn (before your attack), you may reveal the top 2 cards of your deck and your opponent chooses 1 of them. Put that card into your hand and the other card on the bottom of your deck. This power can't be used if this Pokemon is affected by a Special Condition." })[0]
  assert.equal(ability.kind, 'ability'); assert.equal(power.kind, 'ability'); assert.deepEqual((power as { notSpecial?: unknown }).notSpecial, true)
})

test("one of the top cards of the opponent's deck goes back and the other to the bottom", t => {
  const g = match(t, ['TopA'], [[], ['Zed', 'Seed', 'Weak']]); g.play('TopA')
  const q = g.q(); assert.ok(q?.cards); assert.deepEqual(q.cards.map(c => [c.front.name, c.ok]), [['Weak', true], ['Seed', true]])
  assert.ok(!g.q(1)); assert.doesNotMatch(g.log(), /Seed|Weak/)
  g.pick(['Seed']); assert.ok(!g.q())
  assert.deepEqual(g.pile('Deck', 1), ['Weak', 'Zed', 'Seed'], 'the chosen card stays on top and the other goes under')
  assert.doesNotMatch(g.log(), /Seed|Weak/, 'neither card is named')

  const h = match(t, ['TopA'], [[], ['Zed']]); h.play('TopA'); assert.deepEqual(h.q()!.cards!.map(c => c.front.name), ['Zed']); h.pick(['Zed']); assert.ok(!h.q()); assert.deepEqual(h.pile('Deck', 1), ['Zed'])
  const e = match(t, ['TopA'], [[], []]); e.play('TopA'); assert.ok(!e.q() && !e.q(1)); assert.deepEqual(e.pile('Deck', 1), [])
})

test("one of the top cards of the opponent's deck is discarded and the other put back", t => {
  const g = match(t, ['TopB'], [[], ['Zed', 'Seed', 'Weak']]); g.play('TopB')
  const q = g.q(); assert.ok(q?.cards); assert.deepEqual(q.cards.map(c => [c.front.name, c.ok]), [['Weak', true], ['Seed', true]])
  assert.ok(!g.q(1)); assert.doesNotMatch(g.log(), /Seed|Weak/)
  g.pick(['Seed']); assert.ok(!g.q())
  assert.deepEqual(g.gone(1), ['Seed']); assert.deepEqual(g.pile('Deck', 1), ['Zed', 'Weak'], 'the other card goes back on top')
  assert.doesNotMatch(g.log(), /Weak/)

  const h = match(t, ['TopB'], [[], ['Zed']]); h.play('TopB'); h.pick(['Zed']); assert.ok(!h.q()); assert.deepEqual(h.gone(1), ['Zed']); assert.deepEqual(h.pile('Deck', 1), [])
  const e = match(t, ['TopB'], [[], []]); e.play('TopB'); assert.ok(!e.q() && !e.q(1)); assert.deepEqual(e.pile('Deck', 1), []); assert.deepEqual(e.gone(1), [])
})

test('any number of the top cards go back on top in any order and the rest go under', t => {
  const g = match(t, ['Weigh'], [['Zed', 'Seed', 'Weak', 'Mint', 'Fern'], []]); g.play('Weigh')
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name), ['Fern', 'Mint', 'Weak', 'Seed'])
  g.pick([])
  const pick = g.q()!; assert.deepEqual(pick.cards!.map(c => c.front.name), ['Fern', 'Mint', 'Weak', 'Seed']); assert.equal(pick.least, 0); assert.equal(pick.most, 4)
  assert.ok(!g.q(1)); assert.doesNotMatch(g.log(), /Zed|Seed|Weak|Mint|Fern/)
  g.pick(['Mint', 'Seed'])
  assert.match(g.q()!.hint!, /comes on top/); g.pick(['Seed'])
  assert.match(g.q()!.hint!, /on the bottom/); g.pick(['Weak'])
  assert.ok(!g.q())
  assert.deepEqual(g.pile('Deck'), ['Weak', 'Fern', 'Zed', 'Mint', 'Seed'])
  assert.deepEqual(g.hand(), [])
  assert.doesNotMatch(g.log(), /Zed|Seed|Weak|Mint|Fern/)

  const h = match(t, ['Weigh'], [['Zed'], []]); h.play('Weigh'); h.pick([]); h.pick([]); assert.ok(!h.q()); assert.deepEqual(h.pile('Deck'), ['Zed'])
  const e = match(t, ['Weigh'], [[], []]); e.play('Weigh'); assert.ok(!e.q() && !e.q(1)); assert.deepEqual(e.pile('Deck'), [])
})

test('some Pokemon found on top are revealed into the hand and the rest are shuffled back', t => {
  const g = match(t, ['Gather'], [['Seed', 'Fire Energy', 'Hut', 'Weak', 'Mint', 'Zed'], []]); g.play('Gather')
  const q = g.q()!; assert.deepEqual(q.cards!.map(c => c.front.name), ['Zed', 'Mint', 'Weak', 'Seed', 'Hut', 'Fire Energy'])
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name), ['Zed', 'Mint', 'Weak', 'Seed'])
  assert.ok(!g.q(1)); assert.doesNotMatch(g.log(), /Zed|Mint|Weak|Seed/)
  g.pick(['Zed', 'Seed']); assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Seed', 'Zed']); assert.deepEqual(g.pile('Deck').toSorted(), ['Fire Energy', 'Hut', 'Mint', 'Weak'])
  assert.match(g.log(), /Zed/); assert.match(g.log(), /Seed/); assert.doesNotMatch(g.log(), /Mint|Weak|Fire Energy|Hut/)

  const h = match(t, ['Gather'], [['Fire Energy', 'Zed'], []]); h.play('Gather'); assert.deepEqual(h.q()!.cards!.map(c => c.front.name), ['Zed', 'Fire Energy']); h.pick([]); assert.ok(!h.q()); assert.deepEqual(h.hand(), []); assert.deepEqual(h.pile('Deck').toSorted(), ['Fire Energy', 'Zed']); assert.doesNotMatch(h.log(), /Zed/)
  const e = match(t, ['Gather'], [[], []]); e.play('Gather'); assert.ok(!e.q() && !e.q(1)); assert.deepEqual(e.hand(), [])
})

test('some Pokemon found on top go onto the Bench and the rest are shuffled back', t => {
  const deck = ['Fire Energy', 'Water Energy', 'A Red Ball', 'A Blue Ball', 'Hut', 'Seed', 'Fire Energy', 'Mint', 'Zed']
  const g = match(t, ['Deploy'], [deck, []]); g.play('Deploy')
  const q = g.q()!; assert.equal(q.cards!.length, 9); assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name), ['Zed', 'Mint', 'Seed'])
  assert.ok(!g.q(1)); assert.doesNotMatch(g.log(), /Zed|Mint|Seed|Fire Energy|Water Energy|Hut/)
  g.pick(['Zed', 'Seed']); assert.ok(!g.q())
  assert.equal(g.slot('Zed', 0), 'bench'); assert.equal(g.slot('Seed', 0), 'bench'); assert.deepEqual(g.hand(), [])
  assert.deepEqual(g.pile('Deck').toSorted(), ['A Blue Ball', 'A Red Ball', 'Fire Energy', 'Fire Energy', 'Hut', 'Mint', 'Water Energy'])
  assert.doesNotMatch(g.log(), /Zed|Seed|Mint|Water Energy|Hut/)

  const h = match(t, ['Deploy'], [[], ['Zed']]); h.play('Deploy'); assert.ok(!h.q() && !h.q(1)); assert.deepEqual(h.pile('Deck'), [])
  const i = match(t, ['Deploy'], [['Zed'], []]); i.play('Deploy'); i.pick(['Zed']); assert.ok(!i.q()); assert.equal(i.slot('Zed', 0), 'bench'); assert.deepEqual(i.pile('Deck'), [])
})

test('each player reveals and draws the top cards of their deck', t => {
  const g = match(t, [], [['Zed', 'Seed', 'Weak'], ['Hut', 'Fern']], { anns: ['Share'], bobs: ['Next'], on: { a: ['Fire Energy'] } })
  g.hit(); assert.ok(!g.q() && !g.q(1))
  assert.deepEqual(g.hand(0), ['Seed', 'Weak']); assert.deepEqual(g.hand(1), ['Fern', 'Hut'])
  assert.deepEqual(g.pile('Deck', 0), ['Zed']); assert.deepEqual(g.pile('Deck', 1), [])
  assert.match(g.log(), /Seed/); assert.match(g.log(), /Weak/); assert.match(g.log(), /Hut/); assert.match(g.log(), /Fern/)

  const h = match(t, [], [['Zed'], []], { anns: ['Share'], bobs: ['Next'], on: { a: ['Fire Energy'] } }); h.hit(); assert.ok(!h.q() && !h.q(1)); assert.deepEqual(h.hand(0), ['Zed']); assert.deepEqual(h.hand(1), []); assert.deepEqual(h.pile('Deck', 0), []); assert.match(h.log(), /Zed/)
  const e = match(t, [], [[], []], { anns: ['Share'], bobs: ['Next'], on: { a: ['Fire Energy'] } }); e.hit(); assert.ok(!e.q() && !e.q(1)); assert.deepEqual(e.hand(0), []); assert.deepEqual(e.hand(1), [])
})

test('the top cards may be taken or else discarded for new cards', t => {
  const g = match(t, [], [['Zed', 'Seed', 'Weak', 'Mint', 'Fern', 'Hut'], []], { anns: ['Dilemma'], bobs: ['Next'], on: { a: ['Fire Energy'] } })
  g.hit()
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name), ['Hut', 'Fern', 'Mint']); assert.ok(!g.q(1)); assert.doesNotMatch(g.log(), /Hut|Fern|Mint/)
  g.pick([]); g.say('Yes'); assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Fern', 'Hut', 'Mint']); assert.deepEqual(g.pile('Deck'), ['Zed', 'Seed', 'Weak']); assert.deepEqual(g.gone(), [])
  assert.doesNotMatch(g.log(), /Hut|Fern|Mint/)

  const h = match(t, [], [['Zed', 'Seed', 'Weak', 'Mint', 'Fern', 'Hut'], []], { anns: ['Dilemma'], bobs: ['Next'], on: { a: ['Fire Energy'] } })
  h.hit(); h.pick([]); assert.doesNotMatch(h.log(), /Hut|Fern|Mint/); h.say('No'); assert.ok(!h.q())
  assert.deepEqual(h.hand(), ['Seed', 'Weak', 'Zed']); assert.deepEqual(h.gone().toSorted(), ['Fern', 'Hut', 'Mint']); assert.deepEqual(h.pile('Deck'), [])

  for (const take of [true, false]) {
    const f = match(t, [], [['Zed', 'Seed'], []], { anns: ['Dilemma'], bobs: ['Next'], on: { a: ['Fire Energy'] } }); f.hit(); assert.equal(f.q()!.cards!.length, 2); f.pick([]); f.say(take ? 'Yes' : 'No')
    assert.ok(!f.q()); assert.deepEqual(f.hand(), take ? ['Seed', 'Zed'] : []); assert.deepEqual(f.gone().toSorted(), take ? [] : ['Seed', 'Zed']); assert.deepEqual(f.pile('Deck'), [])
  }
  const e = match(t, [], [[], []], { anns: ['Dilemma'], bobs: ['Next'], on: { a: ['Fire Energy'] } }); e.hit(); assert.ok(!e.q() && !e.q(1)); assert.deepEqual(e.hand(), []); assert.deepEqual(e.pile('Deck'), [])
})

test('the opponent chooses one of the revealed top cards', t => {
  const g = match(t, ['Gift'], [['Zed', 'Seed', 'Weak'], []]); g.play('Gift')
  assert.ok(!g.q(0)); const q = g.q(1); assert.ok(q?.cards); assert.deepEqual(q.cards.map(c => [c.front.name, c.ok]), [['Weak', true], ['Seed', true]])
  assert.match(g.log(), /Seed/); assert.match(g.log(), /Weak/, 'the cards were revealed')
  g.pick(['Seed'], 1); assert.ok(!g.q(0) && !g.q(1))
  assert.deepEqual(g.hand(), ['Seed']); assert.deepEqual(g.pile('Deck'), ['Weak', 'Zed'])

  const h = match(t, ['Gift'], [['Zed'], []]); h.play('Gift'); assert.ok(!h.q(0) && !h.q(1)); assert.deepEqual(h.hand(), ['Zed']); assert.deepEqual(h.pile('Deck'), [])
  const e = match(t, ['Gift'], [[], []]); e.play('Gift'); assert.ok(!e.q(0) && !e.q(1)); assert.deepEqual(e.hand(), []); assert.deepEqual(e.pile('Deck'), [])
})

test('revealed Energy on top counts for damage, is shuffled back, and the rest are discarded', t => {
  const deck = ['Zed', 'Water Energy', 'Fire Energy', 'Water Energy', 'Seed', 'Hut', 'Water Energy', 'Fern']
  const g = match(t, [], [deck, []], { anns: ['Deluge'], bobs: ['Next'], on: { a: ['Water Energy'] } }); g.hit(); assert.ok(!g.q() && !g.q(1))
  assert.equal(g.harm('Next'), 120)
  assert.deepEqual(g.pile('Deck', 0).toSorted(), ['Water Energy', 'Water Energy', 'Water Energy', 'Zed'])
  assert.deepEqual(g.gone(0), ['Fern', 'Fire Energy', 'Hut', 'Seed'])
  assert.match(g.log(), /Fern/); assert.match(g.log(), /Seed/, 'the top cards were revealed')

  const h = match(t, [], [['Water Energy', 'Zed'], []], { anns: ['Deluge'], bobs: ['Next'], on: { a: ['Water Energy'] } }); h.hit(); assert.ok(!h.q()); assert.equal(h.harm('Next'), 60); assert.deepEqual(h.pile('Deck', 0), ['Water Energy']); assert.deepEqual(h.gone(0), ['Zed'])
  const e = match(t, [], [[], []], { anns: ['Deluge'], bobs: ['Next'], on: { a: ['Water Energy'] } }); e.hit(); assert.ok(!e.q()); assert.equal(e.harm('Next'), 30); assert.deepEqual(e.pile('Deck', 0), []); assert.deepEqual(e.gone(0), [])
})
