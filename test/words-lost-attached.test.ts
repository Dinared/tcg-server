import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[-] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Side: mon(), Dud: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Drift: mon('[-] Drift: Put 2 Energy attached to your Pokemon in the Lost Zone.'),
  Any: mon('[-] Any: Put any amount of [R] Energy attached to your Pokemon in the Lost Zone.'),
  Many: mon('[-] Many: Put as many Energy cards attached to your Pokemon as you like in the Lost Zone.'),
  Pick: mon('[-] Pick: Choose 2 Energy attached to this Pokemon and put them in the Lost Zone.'),
  Foe: mon("[-] Foe: Flip a coin. If heads, choose 1 Energy card attached to 1 of your opponent's Pokemon and put it in the Lost Zone."),
  Sweep: mon('[-] Sweep: Remove all Energy cards attached to this Pokemon and put them in the Lost Zone.'),
  Drain: mon('[-] Drain: Flip a coin until you get tails. For each heads, remove an Energy card attached to the Defending Pokemon and put it in the Lost Zone.'),
  Vanish: mon('[-] Vanish: Discard all cards from this Pokemon and put it in the Lost Zone.'),
  Blaze: mon('[-] Blaze: 20x damage. Put any amount of [R] Energy attached to your Pokemon in the Lost Zone. This attack does 20 damage for each card put in the Lost Zone in this way.'),
  Dust: mon("[-] Dust: Put 2 Energy attached to your Pokemon in the Lost Zone. Put 1 damage counter on your opponent's Active Pokemon for each card put in the Lost Zone in this way."),
}
const LOST = 'Lost Zone'
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST })
  for (const seat of Object.values(g.data.seats)) seat.piles[LOST] = []
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const find = (zone: string, n: string) => g.data.seats[0].piles[zone].find(c => g.data.prints[c.print].name === n)!
  const tie = (n: string, to: string) => g.a.do({ do: 'attach', ids: [find(HAND, n).id], to: g.card(to).id })
  const add = (names: string[], seat = 0, zone = LOST) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const lost = (seat = 0) => pile(LOST, seat).toSorted(), discard = (seat = 0) => pile(rules.discard!, seat).toSorted()
  const go = () => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value })
  }
  const pick = (ids: string[]) => { const q = g.q()!; assert.ok(q.cards, 'there are cards to choose'); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  return { ...g, add, lost, discard, tie, go, pick }
}

test('the attacker chooses attached Energy from the other side, and it goes to the Lost Zone of its owner', t => {
  const h = match(t, ['Foe'], ['Next'], { b: ['Fire Energy', 'Water Energy'] })
  h.go()
  const q = h.q()!
  assert.ok(!h.q(h.b), 'the defender is not asked')
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  const water = q.cards!.find(c => c.ok && c.front.name === 'Water Energy')!
  h.pick([water.id])
  assert.deepEqual(h.lost(1), ['Water Energy'])
  assert.deepEqual(h.lost(0), [])
  assert.deepEqual(h.discard(), [])
  assert.ok(h.card('Fire Energy', 1), 'the other Energy stays attached')
})

test('multiple attached Energy are chosen across your Pokemon', t => {
  const g = match(t, ['Drift', 'Side'], ['Next'], { a: ['Fire Energy', 'Water Energy'] }, ['Fire Energy'])
  g.tie('Fire Energy', 'Side')
  g.go()
  const q = g.q()!
  assert.equal(q.least, 2); assert.equal(q.most, 2)
  assert.equal(q.cards!.filter(c => c.ok).length, 3, 'any of the three attached Energy')
  assert.ok(!g.q(g.b))
  const active = g.data.table.find(c => c.on === g.card('Drift').id)!, bench = g.data.table.find(c => c.on === g.card('Side').id)!
  g.pick([active.id, bench.id])
  assert.ok(!g.q())
  assert.deepEqual(g.lost(0), [g.data.prints[active.print].name, g.data.prints[bench.print].name].toSorted())
  assert.deepEqual(g.lost(1), [])
  assert.equal(g.data.table.filter(c => c.on).length, 1, 'one attached Energy is left')
  assert.deepEqual(g.discard(), [])
})

test('any amount or as many as you like takes the right Energy, including less', t => {
  for (const card of ['Any', 'Many']) {
    const g = match(t, [card, 'Side'], ['Next'], { a: ['Fire Energy', 'Water Energy'] }, ['Fire Energy'])
    g.tie('Fire Energy', 'Side')
    g.go()
    const q = g.q()!
    assert.equal(q.least, 0, card)
    assert.equal(q.most, card === 'Any' ? 2 : 3, card)
    const expected = card === 'Any' ? ['Fire Energy', 'Fire Energy'] : ['Fire Energy', 'Fire Energy', 'Water Energy']
    assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), expected.toSorted(), card)
    const red = q.cards!.filter(c => c.ok && c.front.name === 'Fire Energy')
    g.pick([red[0].id])
    assert.ok(!g.q())
    assert.deepEqual(g.lost(0), ['Fire Energy'], card)
    assert.equal(g.data.table.filter(c => c.on).length, 2, card)
  }
  const none = match(t, ['Any'], ['Next'], { a: ['Fire Energy', 'Water Energy'] })
  none.go(); assert.ok(none.q()); none.pick([])
  assert.deepEqual(none.lost(0), []); assert.equal(none.data.table.filter(c => c.on).length, 2)
})

test('without a valid attached Energy nothing is chosen or lost', t => {
  for (const card of ['Drift', 'Pick', 'Any', 'Sweep']) {
    const g = match(t, [card], ['Next'])
    g.go()
    assert.ok(!g.q(), card); assert.deepEqual(g.lost(), [], card); assert.deepEqual(g.discard(), [], card)
  }
  const g = match(t, ['Any'], ['Next'], { a: ['Water Energy'] })
  g.go(); assert.ok(!g.q(), 'no [R] Energy'); assert.deepEqual(g.lost(), []); assert.ok(g.card('Water Energy'))
  const h = match(t, ['Foe'], ['Next'])
  h.go(); assert.ok(!h.q(), 'nothing on the opponent'); assert.deepEqual(h.lost(1), [])
})

test('damage and counters count the cards put in the Lost Zone in this way, not older ones', t => {
  const g = match(t, ['Blaze'], ['Next'], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] })
  g.add(['Dud', 'Dud', 'Dud'], 0, LOST)
  g.go()
  const q = g.q()!
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name), ['Fire Energy', 'Fire Energy'])
  assert.deepEqual([q.least, q.most], [0, 2])
  g.pick(q.cards!.filter(c => c.ok).map(c => c.id))
  assert.ok(!g.q())
  assert.equal(g.harm('Next'), 40)
  assert.deepEqual(g.lost(0), ['Dud', 'Dud', 'Dud', 'Fire Energy', 'Fire Energy'])
  assert.ok(g.card('Water Energy'), 'other Energy stays')

  const h = match(t, ['Dust'], ['Next'], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] })
  h.add(['Dud', 'Dud'], 0, LOST)
  h.go()
  const q2 = h.q()!
  assert.deepEqual([q2.least, q2.most], [2, 2])
  h.pick(q2.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id))
  assert.ok(!h.q())
  assert.equal(h.harm('Next'), 20)
  assert.equal(h.lost(0).length, 4)
})

test('removing all Energy and choosing a number from this Pokemon', t => {
  const g = match(t, ['Sweep'], ['Next'], { a: ['Fire Energy', 'Water Energy'] })
  g.go()
  assert.ok(!g.q())
  assert.deepEqual(g.lost(0), ['Fire Energy', 'Water Energy'])

  const h = match(t, ['Pick'], ['Next'], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] })
  h.go()
  const q = h.q()!
  assert.deepEqual([q.least, q.most], [2, 2])
  const fire = q.cards!.find(c => c.ok && c.front.name === 'Fire Energy')!
  const water = q.cards!.find(c => c.ok && c.front.name === 'Water Energy')!
  h.pick([fire.id, water.id])
  assert.ok(!h.q())
  assert.deepEqual(h.lost(0), ['Fire Energy', 'Water Energy'])
  assert.equal(h.data.table.filter(c => c.on).length, 1)
})

test('each heads removes an Energy from the Defending Pokemon', t => {
  const g = match(t, ['Drain'], ['Next'], { b: ['Fire Energy', 'Water Energy'] }, [], [true, false])
  g.go()
  const q = g.q()!
  assert.ok(!g.q(g.b), 'the attacker chooses')
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  const fire = q.cards!.find(c => c.ok && c.front.name === 'Fire Energy')!
  g.pick([fire.id])
  assert.ok(!g.q())
  assert.deepEqual(g.lost(1), ['Fire Energy'])
  assert.ok(g.card('Water Energy', 1))
})

test('discarding all cards from this Pokemon sends only it to the Lost Zone', t => {
  const g = match(t, ['Vanish'], ['Next'], { a: ['Fire Energy', 'Water Energy'] })
  g.go()
  assert.ok(!g.q())
  assert.ok(!g.card('Vanish'))
  assert.deepEqual(g.lost(0), ['Vanish'])
  assert.deepEqual(g.discard().toSorted(), ['Fire Energy', 'Water Energy'])
})
