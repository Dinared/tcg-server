import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), tool = (Text = 'Look at this.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const LOST = 'Lost Zone'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' },
  Cape: tool(), Rope: tool(), Mug: item('Draw a card.'), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Picker: mon('[C] Pick: Put any number of Pokemon Tool cards from your discard pile in the Lost Zone.'),
  Tally: mon('[C] Tally: 70+ damage. Put any number of Pokemon Tool cards from your discard pile in the Lost Zone. This attack does 30 more damage for each card you put in the Lost Zone in this way.'),
  Drain: mon('[R] Drain: 30x damage. Put any amount of [R] Energy attached to your Pokemon in the Lost Zone. This attack does 30 damage for each card put in the Lost Zone in this way.'),
  Siphon: mon('[C] Siphon: 30x damage. Put as many Energy cards attached to your Pokemon as you like in the Lost Zone. This attack does 30 damage times the number of Energy cards put in the Lost Zone in this way.'),
  Seek: mon('[C] Seek: Search your deck for 1 Pokemon and put it in the Lost Zone. Shuffle your deck afterward.'),
  Toss: mon("[C] Toss: Flip 2 coins. For each heads, put the top card from your opponent's deck in the Lost Zone."),
  Purge: mon("[C] Purge: Put your opponent's Active Pokemon and all cards attached to it in the Lost Zone."),
  Clear: mon("[C] Clear: Put 1 of your opponent's Benched Pokemon and all cards attached to it in the Lost Zone."),
  Solo: mon('[C] Solo: Put this Pokemon in the Lost Zone. (Discard all attached cards.)'),
  Tug: mon("[C] Tug: Choose 1 Energy card attached to 1 of your opponent's Pokemon and put it in the Lost Zone."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], heads: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let i = 0; game.coin = () => heads[Math.min(i++, heads.length - 1)]
  if (!rules.zones.some(z => z.label === LOST)) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST })
  for (const seat of [0, 1]) g.data.seats[seat].piles[LOST] = []
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const add = (names: string[], seat = 0, zone = rules.deck!) => { game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  const who = (seat: number) => (seat ? g.b : g.a)
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const pick = (seat: number, ...names: string[]) => {
    const q = g.q(who(seat)); assert.ok(q?.cards, `there is a choice for seat ${seat}`); const ids: string[] = []
    for (const n of names) { const c: { id: string } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} can be chosen`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const log = (seat = 0) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n')
  return { ...g, rules, add, pile, lost: (seat = 0) => pile(LOST, seat), discard: (seat = 0) => pile(rules.discard!, seat), hand: (seat = 0) => pile(HAND, seat).toSorted(), go, pick, log }
}

test('any number of named cards are chosen from the discard pile, or none', t => {
  const g = match(t, ['Picker'], ['Plain']); g.add(['Cape', 'Rope', 'Mug'], 0, g.rules.discard!); g.go()
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Cape', 'Rope']); g.pick(0, 'Cape')
  assert.deepEqual(g.lost(), ['Cape']); assert.deepEqual(g.discard().toSorted(), ['Mug', 'Rope'])
  const h = match(t, ['Picker'], ['Plain']); h.add(['Cape', 'Rope'], 0, h.rules.discard!); h.go(); h.pick(0)
  assert.deepEqual([h.lost(), h.discard().toSorted()], [[], ['Cape', 'Rope']])
  const i = match(t, ['Picker'], ['Plain']); i.add(['Mug'], 0, i.rules.discard!); i.go(); assert.ok(!i.q()); assert.deepEqual(i.lost(), [])
})

test('cards moved from a deck to the Lost Zone are not named in the log', t => {
  const g = match(t, ['Toss'], ['Plain']); g.add(['Next', 'Seed'], 1, g.rules.deck!); g.go()
  assert.deepEqual(g.lost(1).toSorted(), ['Next', 'Seed']); assert.doesNotMatch(g.log(0), /Next|Seed/); assert.doesNotMatch(g.log(1), /Next|Seed/)
  const h = match(t, ['Seek'], ['Plain']); h.add(['Next', 'Cape', 'Wet'], 0, h.rules.deck!); h.go()
  assert.ok(h.q() && !h.q(h.b)); assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Wet'])
  h.pick(0, 'Next'); assert.deepEqual(h.lost(), ['Next']); assert.doesNotMatch(h.log(1), /Next/); assert.deepEqual(h.discard(), [])
})

test('damage counts the cards put in the Lost Zone in this way', t => {
  const g = match(t, ['Tally'], ['Plain']); g.add(['Cape', 'Rope', 'Mug'], 0, g.rules.discard!); g.go(); g.pick(0, 'Cape', 'Rope')
  assert.equal(g.harm('Plain'), 130); assert.deepEqual(g.lost().toSorted(), ['Cape', 'Rope'])
  const h = match(t, ['Tally'], ['Plain']); h.add(['Cape'], 0, h.rules.discard!); h.go(); h.pick(0); assert.equal(h.harm('Plain'), 70); assert.deepEqual(h.lost(), [])
  const d = match(t, ['Drain'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] }); d.go()
  assert.deepEqual(d.q()!.cards!.map(c => c.front.name).toSorted(), ['Fire Energy', 'Fire Energy']); d.pick(0, 'Fire Energy', 'Fire Energy')
  assert.equal(d.harm('Plain'), 60); assert.deepEqual(d.lost().toSorted(), ['Fire Energy', 'Fire Energy']); assert.equal(d.card('Water Energy')!.on, d.card('Drain')!.id)
  const s = match(t, ['Siphon'], ['Plain'], { a: ['Fire Energy', 'Water Energy'] }); s.go(); assert.deepEqual(s.q()!.cards!.map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  s.pick(0, 'Water Energy'); assert.equal(s.harm('Plain'), 30); assert.deepEqual(s.lost(), ['Water Energy']); assert.ok(s.card('Fire Energy'))
})

test('a search puts a card in the Lost Zone and shuffles the deck', t => {
  const g = match(t, ['Seek'], ['Plain']); g.add(['Next', 'Seed', 'Cape'], 0, g.rules.deck!); g.go(); g.pick(0, 'Seed')
  assert.deepEqual(g.lost(), ['Seed']); assert.deepEqual(g.pile(g.rules.deck!).toSorted(), ['Cape', 'Next']); assert.match(g.log(0) + g.log(1), /shuffle/i); assert.doesNotMatch(g.log(1), /Seed/)
})

test('Pokemon and attached cards go to the Lost Zone, and a new Active is chosen', t => {
  const g = match(t, ['Purge'], ['Plain', 'Next', 'Wet'], { b: ['Fire Energy'] }); g.go()
  assert.ok(!g.q()); assert.ok(g.q(g.b)?.cards); g.pick(1, 'Next')
  assert.deepEqual(g.lost(1).toSorted(), ['Fire Energy', 'Plain']); assert.equal(g.slot('Next', 1), 'active'); assert.equal(g.slot('Wet', 1), 'bench')
  const h = match(t, ['Clear'], ['Plain', 'Next', 'Wet'], { b: ['Fire Energy'] }); const tied = h.data.table.find(c => c.on === h.card('Plain', 1)!.id)!; tied.on = h.card('Next', 1)!.id; h.go()
  assert.deepEqual(h.q()!.cards!.map(c => c.front.name).toSorted(), ['Next', 'Wet']); h.pick(0, 'Next')
  assert.deepEqual(h.lost(1).toSorted(), ['Fire Energy', 'Next']); assert.ok(h.card('Plain', 1)); assert.deepEqual(h.data.table.filter(c => c.on === h.card('Plain', 1)!.id), [])
  const s = match(t, ['Solo', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy'] }); s.go(); assert.ok(s.q()?.cards); s.pick(0, 'Next')
  assert.deepEqual(s.lost().toSorted(), ['Solo']); assert.deepEqual(s.discard().toSorted(), ['Fire Energy']); assert.equal(s.slot('Next'), 'active'); assert.equal(s.slot('Wet'), 'bench')
})

test('an Energy attached to an opposing Pokemon is chosen and put in the Lost Zone', t => {
  const g = match(t, ['Tug'], ['Plain'], { b: ['Fire Energy', 'Water Energy'] }); g.go()
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy']); g.pick(0, 'Water Energy')
  assert.deepEqual(g.lost(1), ['Water Energy']); assert.ok(g.card('Fire Energy', 1))
})
