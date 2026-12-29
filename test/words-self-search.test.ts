import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Blorb: mon('[C] Gather: Search your deck for a Blorb and put it onto your Bench. Then, shuffle your deck.'),
  Snorp: mon("[C] Pack: Search your deck for a Basic Pokemon card named Snorp and put it onto your Bench. Shuffle your deck afterward. (You can't use this attack if your Bench is full.)"),
  Quux: mon("[C] Call: Search your deck for a Basic Pokemon named Quux or Zorb and put it onto your Bench. Shuffle your deck afterward. (You can't use this attack if your Bench is full.)"),
  Zorb: mon('[C] Pair: Search your deck for Mib or Zorb and put it onto your Bench. Shuffle your deck afterward.'),
  Mib: mon('[C] Herd: Search your deck for up to 3 in any combination of Mib and Nek and put them onto your Bench. Then, shuffle your deck.'),
  Nek: mon('[C] Herd: Search your deck for up to 2 in any combination of Lup and Nek and put them on your Bench. Shuffle your deck afterward.'),
  Lup: mon('[C] Line: Search your deck for Tiv, Vex, Yig, Wub, or Lup and put up to 2 of them onto your Bench. Shuffle your deck afterward. Treat the new Benched Pokemon as Basic Pokemon.'),
  Tiv: mon(undefined, { Stage: 'Stage 1 - Gam' }), Vex: mon(), Yig: mon(), Wub: mon(), Gam: mon(),
  Olm: mon('[C] Mega: Search your deck for Mega Olm, reveal it, and put it into your hand. Shuffle your deck afterward.'),
  'Mega Olm': mon(undefined, { Stage: 'Mega - Olm' }), 'Mega Mib': mon(undefined, { Stage: 'Mega - Mib' }), Zib: mon(undefined, { Stage: 'Stage 1 - Olm' }),
  Nib: mon('[C] Grow: Search your deck for Pim and put it on Nib (this counts as evolving Nib). Shuffle your deck afterward.'),
  Pim: mon(undefined, { Stage: 'Stage 1 - Nib' }),
  Dot: mon('[C] Hand: Put a Dap from your hand onto Dot. This counts as evolving Dot.'),
  Dap: mon(undefined, { Stage: 'Stage 1 - Dot' }),
  'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, more: { hand?: string[]; deck?: string[]; anns?: string[]; bobs?: string[]; energy?: boolean } = {}) => {
  const g = duel(t, CARDS, more.anns ?? ['Blorb'], more.bobs ?? ['Snorp'], { a: more.energy === false ? [] : ['Fire Energy'] }, more.hand ?? []), { game } = g.room
  const add = (names: string[], seat = 0, zone = game.rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'); add(more.deck ?? [])
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const tableCount = (name: string, seat = 0) => g.data.table.filter(c => g.data.prints[c.print].name === name && c.holder === seat).length
  const q = () => g.q()
  const pick = (...names: string[]) => { const a = q(); assert.ok(a?.cards, 'nothing to pick from'); const ids: string[] = []; for (const n of names) { const c: { id: string } | undefined = a.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) } g.a.do({ do: 'answer', step: a.step, port: 'pick', ids }) }
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const a = q(); if (a?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: a.step, port: 'attack', value: a.choices[0].value }) }
  return { ...g, go, q, pick, pile, tableCount, hand: (seat = 0) => pile(HAND, seat), log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}
const okNames = (g: ReturnType<typeof match>) => g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted()

test('searching for the name of the card itself finds only copies of that card', t => {
  const g = match(t, { deck: ['Blorb', 'Blorb', 'Snorp'] }); g.go(); assert.deepEqual(okNames(g), ['Blorb', 'Blorb']); g.pick('Blorb'); assert.ok(!g.q()); assert.equal(g.tableCount('Blorb'), 2); assert.deepEqual(g.pile('Deck').toSorted(), ['Blorb', 'Snorp']); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Snorp'], deck: ['Snorp', 'Blorb'] }); h.go(); assert.deepEqual(okNames(h), ['Snorp']); h.pick('Snorp'); assert.ok(!h.q()); assert.equal(h.tableCount('Snorp'), 2); assert.deepEqual(h.pile('Deck'), ['Blorb'])
  const text = readPokemon({ name: 'Blorb', text: '[C] Go: Search your deck for a Blorb and put it onto your Bench. Then, shuffle your deck.', hp: '100' })[0]
  assert.equal(text.kind, 'attack')
})

test('named options find copies of either name, and not other cards', t => {
  const g = match(t, { anns: ['Quux'], deck: ['Quux', 'Zorb', 'Zorb', 'Mib'] }); g.go(); assert.deepEqual(okNames(g), ['Quux', 'Zorb', 'Zorb']); g.pick('Zorb'); assert.ok(!g.q()); assert.equal(g.tableCount('Zorb'), 1); assert.deepEqual(g.pile('Deck').filter(n => n !== 'Zorb').toSorted(), ['Mib', 'Quux']); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Zorb'], deck: ['Mib', 'Zorb', 'Quux'] }); h.go(); assert.deepEqual(okNames(h), ['Mib', 'Zorb']); h.pick('Zorb'); assert.ok(!h.q()); assert.equal(h.tableCount('Zorb'), 2)
  const full = readPokemon({ name: 'Quux', text: "[C] Go: Search your deck for a Basic Pokemon named Quux or Zorb and put it onto your Bench. Shuffle your deck afterward. (You can't use this attack if your Bench is full.)", hp: '100' })[0]
  assert.equal(full.kind, 'attack'); assert.deepEqual(full.kind === 'attack' ? full.needs : null, { freePlaces: 'you' })
})

test('an attack that cannot be used with a full Bench is not offered', t => {
  const g = match(t, { anns: ['Quux', 'Mib', 'Nek', 'Lup', 'Tiv', 'Vex'], deck: ['Zorb'] }); g.a.do({ do: 'attack' }); assert.equal(g.q() ?? null, null); assert.match(g.notices(g.a).at(-1) ?? '', /no attack it can use now/); assert.ok(!g.card('Quux', 1))
})

test('up to so many named cards can be chosen together', t => {
  const g = match(t, { anns: ['Mib'], deck: ['Mib', 'Nek', 'Nek', 'Zorb'] }); g.go(); assert.equal(g.q()!.most, 3); assert.equal(g.q()!.least, 0); assert.deepEqual(okNames(g), ['Mib', 'Nek', 'Nek']); g.pick('Mib', 'Nek'); assert.ok(!g.q()); assert.equal(g.tableCount('Mib'), 2); assert.equal(g.tableCount('Nek'), 1); assert.deepEqual(g.pile('Deck').toSorted(), ['Nek', 'Zorb']); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Nek'], deck: ['Lup', 'Nek', 'Mib', 'Lup'] }); h.go(); assert.equal(h.q()!.most, 2); h.pick('Lup'); assert.ok(!h.q()); assert.equal(h.tableCount('Lup'), 1); assert.equal(h.tableCount('Nek'), 1); assert.deepEqual(h.pile('Deck').toSorted(), ['Lup', 'Mib', 'Nek'])
})

test('several names with a number of them can come to the Bench and count as Basic', t => {
  const g = match(t, { anns: ['Lup'], deck: ['Tiv', 'Vex', 'Yig', 'Wub', 'Lup', 'Mib'] }); g.go(); assert.equal(g.q()!.most, 2); assert.deepEqual(okNames(g), ['Lup', 'Tiv', 'Vex', 'Wub', 'Yig']); g.pick('Tiv', 'Lup'); assert.ok(!g.q()); assert.equal(g.tableCount('Tiv'), 1); assert.equal(g.tableCount('Lup'), 2); assert.deepEqual(g.pile('Deck').toSorted(), ['Mib', 'Vex', 'Wub', 'Yig']); assert.match(JSON.stringify(g.data.marks), /"counts as basic"/); assert.match(g.log(), /shuffles their/)
})

test('the Mega form with the name of the card itself is revealed and taken', t => {
  const g = match(t, { anns: ['Olm'], deck: ['Mega Olm', 'Mega Mib', 'Zib', 'Olm'] }); g.go(); assert.deepEqual(okNames(g), ['Mega Olm']); g.pick('Mega Olm'); assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Mega Olm']); assert.deepEqual(g.pile('Deck').toSorted(), ['Mega Mib', 'Olm', 'Zib']); assert.match(g.log(), /shuffles their/)
})

test('a search can evolve the Pokémon, and a card from the hand does as well', t => {
  const g = match(t, { anns: ['Nib'], deck: ['Pim', 'Mib', 'Nek'] }); g.go(); assert.deepEqual(okNames(g), ['Pim']); g.pick('Pim'); assert.ok(!g.q()); assert.equal(g.slot('Pim'), 'active'); assert.ok(g.card('Nib')); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Dot'], hand: ['Dap'] }); h.go(); assert.ok(!h.q()); assert.equal(h.slot('Dap'), 'active'); assert.ok(h.card('Dot'))
})
