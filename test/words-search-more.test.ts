import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Nek: mon(), Zorb: mon(), Seed: mon(),
  Mib: mon('[C] Signs: Search your deck for a Mib, a Nek, and a Zorb, reveal them, and put them into your hand. Then, shuffle your deck.'),
  Blorb: mon("[C] Gather: Search your deck for a number of [L] Energy cards up to the number of Blorb in play (both yours and your opponent's) and attach them to Blorb. Shuffle your deck afterward."),
  Dresk: mon('[C] Herd: Search your deck for as many Dresk as you like and put them onto your Bench. Shuffle your deck afterward. | [C] Group: Search your deck for any number of Dresk, reveal them, and put them into your hand. Then, shuffle your deck.'),
  Glim: mon('[C] Signs: Search your deck for 2 Pokemon of different types that evolve from Glim. Reveal them and put them into your hand. Shuffle your deck afterward.'),
  Spore: mon('[C] Cell: Search your deck for Spore and put it into your Bench. Shuffle your deck afterward.'),
  Quip: item('Draw a card.'),
  Vex: mon(undefined, { Stage: 'Stage 1 - Glim', Type: 'Water' }),
  Yig: mon(undefined, { Stage: 'Stage 1 - Glim', Type: 'Fire' }),
  Wub: mon(undefined, { Stage: 'Stage 1 - Glim', Type: 'Fire' }),
  Tiv: mon(undefined, { Stage: 'Stage 1 - Mib', Type: 'Water' }),
  'Foss One': mon(undefined, { Stage: 'Stage 1 - Odd Fossil', Type: 'Fighting' }),
  'Foss Two': mon(undefined, { Stage: 'Stage 1 - Odd Fossil', Type: 'Fighting' }),
  'Prism One': mon('[C] Tap: 10 damage.', { Stage: 'Basic (Prism Star)', HP: '100' }),
  'Prism Two': { Stage: 'Trainer - Item (Prism Star)', Text: 'Draw a card.' },
  'Gex One': mon(undefined, { Stage: 'Basic (GX)', Type: 'Darkness' }),
  'Gex Two': mon(undefined, { Stage: 'Basic (GX)', Type: 'Darkness' }),
  Eex: mon(undefined, { Stage: 'Basic (EX)', Type: 'Darkness' }),
  'Other GX': mon(undefined, { Stage: 'Basic (GX)', Type: 'Water' }),
  'Fire Energy': energy, 'Water Energy': energy, 'Grass Energy': energy, 'Lightning Energy': energy,
  'Odd Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  'Prism Fetch': item('Search your deck for up to 2 {*} (Prism Star) cards, reveal them, and put them into your hand. Then, shuffle your deck.'),
  Listed: item('Search your deck for a card named Zorb, Nek, or Mib. Show it to your opponent and put it into your hand. Shuffle your deck afterward.'),
  Triple: item('Search your deck for a Zorb, a Nek, and a Mib, reveal them, and put them into your hand. Then, shuffle your deck.'),
  'Any Type': item('Search your deck for any number of Basic Energy cards of different types, reveal them, and put them into your hand. Then, shuffle your deck.'),
  'Named GX': item('Search your deck for up to 3 Pokemon-GX with different names, reveal them, and put them into your hand. Then, shuffle your deck.'),
  'Fossil Guide': item("Search your deck for up to 2 Pokemon that evolve from an Item card that has ''Fossil'' in its name and put them onto your Bench. Then, shuffle your deck."),
  'Find Quip': item('Search your deck for the Trainer card named Quip, show it to your opponent, and put it into your hand. Shuffle your deck afterward.'),
  'Star Call': item('Search your deck for any number of Pokemon named Zorb, Zorb ex, and/or Nek. Show those cards to your opponent, then put them into your hand. Shuffle your deck afterward.'),
  'Zorb ex': mon(),
  Breeze: item('Put any number of your Pokemon in play and all cards attached to them into your hand.'),
  Watch: item("Look at 5 cards from the top of your opponent's deck and put them back in the same order."),
  'Sort Six': item('Shuffle your deck. Look at 6 cards from the top of your deck, then put them back on top of your deck in any order.'),
  'Peer Four': item("Look at the top 4 cards of your opponent's deck, and put them back on top of your opponent's deck in any order."),
  'Look Bottom': item('Look at the top card of your deck. You may put that card on the bottom of your deck.'),
  'Choose Player': item('Choose a player. That player shuffles their hand into their deck and draws 4 cards.'),
  'Reveal Item': item("Your opponent reveals their hand, and you put an Item card you find there on the bottom of your opponent's deck."),
  'Stack One': item('Search your deck for any 1 card. Shuffle your deck, then put that card on top of your deck.'),
  'Data Sort': mon('[C] Data Sort: Flip a coin. If heads, choose a Trainer card from your discard pile, show it to your opponent, and then shuffle it into your deck.'),
  'Stadium Find': mon('[W] Spacial: 10 damage. Search your deck for a Stadium card, show it to your opponent, and put it into your hand. Shuffle your deck afterward. If there is any Stadium card in play, discard it.'),
  Hut: { Stage: 'Trainer - Stadium', Text: 'Nothing.' },
  'Draw Both': mon('[C] Scale: Your opponent may draw 2 cards. Either way, you may draw 2 cards.'),
  'Bench Switch': mon('[C] Strike: Search your deck for up to 3 Basic Pokemon and put them onto your Bench. Then, shuffle your deck. If you put any Pokemon onto your Bench in this way, you may switch this Pokemon with 1 of your Benched Pokemon.'),
  'Bench Move': mon('[C] Kiss: Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck. If you put any Pokemon onto your Bench in this way, move an Energy from this Pokemon to the new Benched Pokemon.'),
  Union: mon("[C][+] Dark Union GX: Put 2 in any combination of [D] Pokemon-GX and [D] Pokemon-EX from your discard pile onto your Bench. If this Pokemon has at least 1 extra Energy attached to it (in addition to this attack's cost), attach 2 Energy cards from your discard pile to each Pokemon that you put onto your Bench in this way. (You can't use more than 1 GX attack in a game.)"),
  Ashlet: mon("Ability: Zephyr. Once during your turn (before your attack), if this Pokemon is in your discard pile, you may flip a coin. If heads, put this Pokemon onto your Bench and attach 2 different types of basic Energy cards from the discard pile to this Pokemon. | [C] Tap: 10 damage."),
  Olm: mon('[C] Mega: Search your deck for M Olm, reveal it, and put it into your hand. Shuffle your deck afterward.'),
  'M Olm': mon(undefined, { Stage: 'Mega - Olm' }),
  'Return Any': mon('[C] Fairy: Flip a coin. If heads, you may return any number of your Pokemon in play and all cards attached to them to your hand.'),
}
const many = (name: string, n: number) => Array<string>(n).fill(name)
const match = (t: TestContext, hand: string[] = [], more: { anns?: string[]; bobs?: string[]; on?: { a?: string[] }; heads?: boolean[] } = {}) => {
  const g = duel(t, CARDS, more.anns ?? ['Plain'], more.bobs ?? ['Next'], more.on, hand), { game } = g.room
  let i = 0
  game.coin = () => more.heads?.[i++] ?? true
  const add = (names: string[], seat = 0, zone = game.rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const who = (seat = 0) => (seat ? g.b : g.a)
  const top = (n: number, seat = 0) => pile(game.rules.deck!, seat).slice(-n).reverse()
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const go = (named?: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); assert.ok(q, 'no attack question')
    const c = named ? q.choices.find(o => o.port === 'attack' && o.label.includes(named)) : q.choices.find(o => o.port === 'attack')
    assert.ok(c, `${named ?? 'an attack'} is not offered`); g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const pick = (names: string[] = [], seat = 0) => {
    const v = who(seat), q = g.q(v); assert.ok(q?.cards, `nothing to pick from${names.length ? ` for ${names.join(', ')}` : ''}`)
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const say = (label: string, seat = 0) => { const v = who(seat), q = g.q(v); assert.ok(q, `no question for ${label}`); const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map(o => o.label)}`); v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const use = (id: string) => { g.a.do({ do: 'ability', id }); const q = g.q(); const c = q?.choices.find(o => o.port === 'power' || o.port === 'ability' || o.label === 'Use it'); if (q && c) g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const all = (seat = 0) => { const v = who(seat); while (g.q(v)) { const q = g.q(v)!; if (q.cards) pick(q.cards.filter(c => c.ok).slice(0, q.most ?? q.cards.length).map(c => c.front.name), seat); else { const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } } }
  return { ...g, add, pile, top, play, go, pick, say, use, all, hand: (seat = 0) => pile(HAND, seat).toSorted(), gone: (seat = 0) => pile(game.rules.discard!, seat).toSorted(), log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}

test('Prism Star cards are a kind of their own, and only they are found', t => {
  const g = match(t, ['Prism Fetch']); g.add(['Prism One', 'Prism Two', 'Plain', 'Fire Energy']); g.play('Prism Fetch')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Prism One', 'Prism Two'])
  g.pick(['Prism One', 'Prism Two']); assert.deepEqual(g.hand(), ['Prism One', 'Prism Two']); assert.match(g.log(), /Prism One/); assert.doesNotMatch(g.log(), /Plain/)
})

test('a named list with a full stop and a reveal reads and is shown', t => {
  const g = match(t, ['Listed']); g.add(['Zorb', 'Nek', 'Plain', 'Fire Energy']); g.play('Listed')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Nek', 'Zorb'])
  g.pick(['Nek']); assert.deepEqual(g.hand(), ['Nek']); assert.match(g.log(), /Nek/); assert.doesNotMatch(g.log(), /Zorb|Plain/)
})

test('a list with the card itself, an and/or list, and a three-card list are read', t => {
  const g = match(t, ['Star Call']); g.add(['Zorb', 'Zorb ex', 'Nek', 'Plain']); g.play('Star Call')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Nek', 'Zorb', 'Zorb ex'])
  g.pick(['Zorb', 'Nek']); assert.deepEqual(g.hand(), ['Nek', 'Zorb'])

  const i = match(t, [], { anns: ['Mib'] }); i.add(['Mib', 'Nek', 'Zorb', 'Plain']); i.go()
  i.pick(['Mib']); i.pick(['Nek']); i.pick(['Zorb']); assert.deepEqual(i.hand(), ['Mib', 'Nek', 'Zorb'])

  const j = match(t, ['Triple']); j.add(['Zorb', 'Nek', 'Mib', 'Plain']); j.play('Triple')
  j.pick(['Zorb']); j.pick(['Nek']); j.pick(['Mib']); assert.deepEqual(j.hand(), ['Mib', 'Nek', 'Zorb'])
})

test('any number of Basic Energy cards of different types, with no two alike', t => {
  const g = match(t, ['Any Type']); g.add(['Fire Energy', 'Fire Energy', 'Water Energy', 'Grass Energy', 'Odd Energy']); g.play('Any Type')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Fire Energy', 'Grass Energy', 'Water Energy'])
  g.pick(['Fire Energy', 'Fire Energy']); assert.ok(g.q(), 'two of the same type are refused')
  g.pick(['Fire Energy', 'Water Energy', 'Grass Energy']); assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Fire Energy', 'Grass Energy', 'Water Energy'])
})

test('up to three Pokémon-GX with different names are found', t => {
  const g = match(t, ['Named GX']); g.add(['Gex One', 'Gex One', 'Gex Two', 'Other GX', 'Eex', 'Plain']); g.play('Named GX')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Gex One', 'Gex One', 'Gex Two', 'Other GX'])
  g.pick(['Gex One', 'Gex One']); assert.ok(g.q(), 'two with the same name are refused')
  g.pick(['Gex One', 'Gex Two']); assert.deepEqual(g.hand(), ['Gex One', 'Gex Two'])
})

test('own-name searches for any number go to the hand or the Bench, and reveal only what the text says', t => {
  const g = match(t, [], { anns: ['Dresk'] }); g.add(['Dresk', 'Dresk', 'Plain']); g.go('Group')
  g.pick(['Dresk', 'Dresk']); assert.deepEqual(g.hand(), ['Dresk', 'Dresk']); assert.match(g.log(), /Dresk/); assert.doesNotMatch(g.log(), /Plain/)

  const h = match(t, [], { anns: ['Dresk'] }); h.add(['Dresk', 'Dresk', 'Plain']); h.go('Herd')
  assert.equal(h.q()!.most, 2); h.pick(['Dresk', 'Dresk']); assert.deepEqual(h.pile('Deck'), ['Plain']); assert.equal(h.data.table.filter(c => h.data.prints[c.print].name === 'Dresk' && c.holder === 0).length, 3)

  const i = match(t, [], { anns: ['Spore'] }); i.add(['Spore', 'Plain']); i.go(); i.pick(['Spore']); assert.equal(i.data.table.filter(c => i.data.prints[c.print].name === 'Spore' && c.holder === 0).length, 2)
})

test('a search evolves into different types from the card itself, and from a Fossil item', t => {
  const g = match(t, [], { anns: ['Glim'] }); g.add(['Vex', 'Yig', 'Wub', 'Tiv', 'Plain']); g.go()
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Vex', 'Wub', 'Yig'])
  g.pick(['Wub', 'Yig']); assert.ok(g.q(), 'two of the same type are refused')
  g.pick(['Vex', 'Yig']); assert.deepEqual(g.hand(), ['Vex', 'Yig'])

  const h = match(t, ['Fossil Guide']); h.add(['Foss One', 'Foss Two', 'Plain']); h.play('Fossil Guide')
  assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Foss One', 'Foss Two'])
  h.pick(['Foss One', 'Foss Two']); assert.equal(h.data.table.filter(c => h.data.prints[c.print].name === 'Foss One' && c.holder === 0).length, 1); assert.equal(h.data.table.filter(c => h.data.prints[c.print].name === 'Foss Two' && c.holder === 0).length, 1)
})

test('a named Trainer, a Mega form and a Stadium are found with their own wordings', t => {
  const g = match(t, ['Find Quip']); g.add(['Quip', 'Plain']); g.play('Find Quip'); g.pick(['Quip']); assert.deepEqual(g.hand(), ['Quip'])

  const h = match(t, [], { anns: ['Olm'] }); h.add(['M Olm', 'Other GX']); h.go(); assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['M Olm']); h.pick(['M Olm']); assert.deepEqual(h.hand(), ['M Olm'])

})

test('putting cards onto the Bench in this way allows what follows it', t => {
  const g = match(t, [], { anns: ['Bench Switch'] }); g.add(['Next', 'Nek', 'Plain']); g.go()
  g.pick(['Next']); g.say('Yes'); assert.equal(g.slot('Next'), 'active'); assert.equal(g.slot('Bench Switch'), 'bench')

  const h = match(t, [], { anns: ['Bench Switch'] }); h.add(['Next', 'Nek', 'Plain']); h.go(); h.pick([]); assert.ok(!h.q()); assert.equal(h.slot('Bench Switch'), 'active')

  const i = match(t, [], { anns: ['Bench Move'], on: { a: ['Fire Energy'] } }); i.add(['Next', 'Plain']); i.go(); i.pick(['Next']); const en = i.data.table.find(c => i.data.prints[c.print].name === 'Fire Energy')!; assert.equal(en.on, i.data.table.find(c => c.holder === 0 && i.data.prints[c.print].name === 'Next')!.id)
})

test('when cards come from the discard pile onto the Bench, Energy may be attached to each of them', t => {
  const g = match(t, [], { anns: ['Union'], on: { a: ['Fire Energy', 'Water Energy'] } }); g.add(['Gex One', 'Gex Two', 'Eex', 'Other GX', 'Fire Energy', 'Fire Energy', 'Water Energy', 'Water Energy'], 0, 'Discard')
  g.go(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Eex', 'Gex One', 'Gex Two'])
  g.pick(['Gex One', 'Eex']); g.pick(['Fire Energy', 'Water Energy'])
  const put = (name: string) => g.data.table.find(c => c.holder === 0 && g.data.prints[c.print].name === name)!
  assert.equal(g.data.table.filter(c => c.on === put('Gex One').id).length, 2); assert.equal(g.data.table.filter(c => c.on === put('Eex').id).length, 2)
  assert.ok(!g.data.table.some(c => g.data.prints[c.print].name === 'Gex Two'))

  const h = match(t, [], { anns: ['Union'], on: { a: ['Fire Energy'] } }); h.add(['Gex One', 'Gex Two', 'Fire Energy', 'Fire Energy'], 0, 'Discard')
  h.go(); assert.ok(!h.q()); const bench = (name: string) => h.data.table.find(c => c.holder === 0 && h.data.prints[c.print].name === name)!; assert.ok(bench('Gex One') && bench('Gex Two')); assert.equal(h.data.table.filter(c => c.on === bench('Gex One').id || c.on === bench('Gex Two').id).length, 0)
})

test('counting a named Pokémon on both sides limits how much Energy is attached', t => {
  const g = match(t, [], { anns: ['Blorb'], bobs: ['Blorb'] }); g.add(['Lightning Energy', 'Lightning Energy', 'Water Energy']); g.go()
  assert.equal(g.q()!.most, 2); g.pick(['Lightning Energy', 'Lightning Energy']); assert.equal(g.data.table.filter(c => c.on && c.holder === 0).length, 2)

  const h = match(t, [], { anns: ['Blorb'], bobs: ['Plain'] }); h.add(['Lightning Energy', 'Lightning Energy']); h.go(); assert.equal(h.q()!.most, 1); h.pick(['Lightning Energy']); assert.equal(h.data.table.filter(c => c.on && c.holder === 0).length, 1)
})

test('an ability from the discard pile returns its card to the Bench and attaches different types', t => {
  const g = match(t); g.add(['Ashlet', 'Fire Energy', 'Water Energy', 'Water Energy'], 0, 'Discard')
  const id = g.data.seats[0].piles.Discard.find(c => g.data.prints[c.print].name === 'Ashlet')!.id
  g.use(id); g.pick(['Fire Energy', 'Water Energy'])
  assert.equal(g.slot('Ashlet'), 'bench'); assert.equal(g.data.table.filter(c => c.on && c.holder === 0).length, 2); assert.equal(g.pile('Discard', 0).length, 1)
})

test('any number of your Pokémon in play go back to your hand with what is attached', t => {
  const g = match(t, ['Breeze'], { anns: ['Plain', 'Nek'], on: { a: ['Fire Energy'] }, bobs: ['Next'] }); g.play('Breeze')
  assert.equal(g.q()!.most, 2); g.pick(['Plain']); assert.deepEqual(g.hand(), ['Fire Energy', 'Plain']); assert.equal(g.slot('Nek'), 'active')

  const h = match(t, [], { anns: ['Return Any', 'Next'], on: { a: ['Fire Energy'] }, heads: [true] }); h.go(); h.say('Yes'); h.pick(['Return Any']); assert.match(h.hand().join(), /Return Any/); assert.equal(h.slot('Next'), 'active'); assert.ok(h.hand().includes('Fire Energy'))
})

test('looking at cards from the top of a deck keeps them there, and only the looker sees them', t => {
  const g = match(t, ['Watch']); g.add(['Zorb', 'Nek', 'Mib', 'Plain', 'Next', 'Seed', 'Tiv'], 1, 'Deck')
  g.play('Watch'); assert.ok(g.q()!.cards); assert.doesNotMatch(g.log(), /Zorb|Nek|Mib/); g.pick([]); assert.ok(!g.q()); assert.deepEqual(g.pile('Deck', 1), ['Zorb', 'Nek', 'Mib', 'Plain', 'Next', 'Seed', 'Tiv']); assert.match(g.log(), /looks at the top 5 cards/)

  const h = match(t, ['Sort Six']); h.add(['Zorb', 'Nek', 'Mib', 'Plain', 'Next', 'Seed', 'Tiv']); h.play('Sort Six')
  assert.ok(h.q()); assert.deepEqual(h.pile('Deck').toSorted(), ['Mib', 'Nek', 'Next', 'Plain', 'Seed', 'Tiv', 'Zorb'])

  const i = match(t, ['Peer Four']); i.add(['Zorb', 'Nek', 'Mib', 'Plain', 'Next'], 1, 'Deck'); i.play('Peer Four'); assert.match(i.log(), /looks at the top 4 cards/); assert.doesNotMatch(i.log(), /Zorb|Nek/)
})

test('the top card may be moved to the bottom, or put back after a look', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Look Bottom']); g.add(['Plain', 'Zorb']); g.play('Look Bottom'); assert.ok(!g.q()!.cards); assert.doesNotMatch(g.log(), /Zorb/)
    g.say(yes ? 'Yes' : 'No'); assert.equal(g.top(1)[0], yes ? 'Plain' : 'Zorb'); assert.ok(g.pile('Deck').includes('Zorb'))
  }
})

test('the player chosen shuffles their hand and draws; a chosen card goes on top after a shuffle', t => {
  for (const who of ['You', 'Your opponent'] as const) {
    const g = match(t, ['Choose Player', 'Zorb', 'Nek'], { anns: ['Plain'], bobs: ['Next'] }); g.add(['Plain', 'Next'], 1, HAND); g.add(many('Mib', 4), 0); g.add(many('Zorb', 4), 1); g.play('Choose Player'); g.say(who)
    assert.equal(who === 'You' ? g.hand().length : g.hand(1).length, 4); assert.equal(who === 'You' ? g.hand(1).length : g.hand().length, 2)
  }
  const g = match(t, ['Stack One', 'Fire Energy']); g.add(['Zorb', 'Nek', 'Plain']); g.play('Stack One'); g.pick(['Nek']); assert.equal(g.top(1)[0], 'Nek'); assert.ok(!g.hand().includes('Nek'))
})

test('a revealed hand may send an Item to the bottom, and a discard Trainer may be shuffled back', t => {
  const g = match(t, ['Reveal Item']); g.add(['Quip', 'Find Quip', 'Next'], 1, HAND); g.play('Reveal Item')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Find Quip', 'Quip']); g.pick(['Quip']); assert.equal(g.pile('Deck', 1)[0], 'Quip'); assert.deepEqual(g.hand(1), ['Find Quip', 'Next'])

  const h = match(t, [], { anns: ['Data Sort'], heads: [true] }); h.add(['Quip', 'Find Quip'], 0, 'Discard'); h.go(); h.pick(['Quip']); assert.ok(!h.gone().includes('Quip')); assert.ok(h.pile('Deck').includes('Quip'))
})

test('a Stadium found is put into the hand, and one in play is discarded', t => {
  const g = match(t, [], { anns: ['Stadium Find'] }); g.add(['Hut', 'Plain']); g.go(); g.pick(['Hut']); assert.deepEqual(g.hand(), ['Hut']); assert.ok(!g.gone().includes('Hut'))
  const h = match(t, ['Hut'], { anns: ['Stadium Find'] }); h.add(['Plain']); h.lay('Hut'); h.go(); if (h.q()) h.pick([])
  assert.equal(h.data.table.filter(c => h.data.prints[c.print].name === 'Hut').length, 0)
})

test('the opponent may draw, and either way the attacker may draw', t => {
  for (const yes of [true, false]) {
    const g = match(t, [], { anns: ['Draw Both'] }); g.add(many('Plain', 4), 0); g.add(many('Next', 4), 1); g.go()
    g.say(yes ? 'Yes' : 'No', 1); assert.equal(g.hand(1).length, yes ? 2 : 0); g.say('Yes', 0); assert.equal(g.hand(0).length, 2)
  }
})

test('a card that looks at the deck and puts the cards back can be read in all its ways', t => {
  for (const text of [
    'Look at the top 4 cards of your opponent\'s deck, and put them back on top of your opponent\'s deck in any order.',
    'Look at the top 4 cards of your opponent\'s deck. Put them back on top of your opponent\'s deck in any order.',
    'Look at the top 4 cards of your deck, and put them back on top of your deck in any order.',
    'Look at 6 cards from the top of your deck, then put them back on top of your deck in any order.',
  ]) assert.notEqual(readPokemon({ name: 'Watcher', text, hp: '100' })[0].kind, 'manual', text)
})
