import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[-] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Stand: mon(undefined, { Type: 'Water' }), Weak: mon(undefined, { Type: 'Water', Weakness: 'Fire x2' }),
  Gx: mon(undefined, { Stage: 'Basic (GX)', Type: 'Water', Weakness: 'Fire x2' }), Ex: mon(undefined, { Stage: 'Basic (EX)', Type: 'Water', Weakness: 'Fire x2' }),
  Vexil: mon("[-] Fan: Choose 1 of your opponent's Pokemon-GX or Pokemon-EX 6 times. (You can choose the same Pokemon more than once.) For each time you chose a Pokemon, do 30 damage to it. This damage isn't affected by Weakness or Resistance."),
  Quop: mon('[-] Flitter: 40x damage. You may discard any number of [R] Energy cards attached to your Pokemon. Flip a coin for each [R] Energy card discarded in this way. This attack does 40 damage times the number of heads.'),
  Sorn: mon('[-] Spend: 30+ damage. You may discard as many Energy cards as you like attached to your Pokemon in play. If you do, this attack does 30 damage plus 20 more damage for each Energy card you discarded.'),
  Pilt: mon('[-] Flare: 90x damage. Discard up to 3 in any combination of basic [R] and basic [L] Energy cards from your Benched Pokemon. This attack does 90 damage for each card you discarded in this way.'),
  Tarn: mon('[-] Fever: 40+ damage. You may discard up to 5 cards from the top of your deck. This attack does 40 more damage for each card you discarded in this way.'),
  Mib: mon('[-] Geyser: 120+ damage. You may do 20 more damage for each [W] Energy attached to this Pokemon. If you do, discard the top 2 cards of your deck.'),
  Quag: mon("[-] Launch: Discard a number of your Benched Dex up to the number of your opponent's Pokemon in play. Then, for each Dex you discarded in this way, choose 1 of your opponent's Pokemon and do 100 damage to it. You can't choose the same Pokemon more than once. This damage isn't affected by Weakness or Resistance."),
  Dex: mon(), Bim: mon(undefined, { Type: 'Water' }), Fenn: mon(undefined, { Type: 'Water' }),
  Pelt: mon('[-] Burn: 20x damage. Discard the top 5 cards of your deck. (If there are fewer than 5 cards in your deck, discard all of them.) This attack does 20 damage for each [R] Energy card you discarded in this way.'),
  Zorp: mon('[-] Chain: 10+ damage. This attack does 60 more damage for each Zorp in your discard pile.'),
  Lum: mon('[-] Cyclone: 20x damage. Choose as many Energy cards from your hand as you like and show them to your opponent. This attack does 20 damage times the number of Energy cards you chose. Put those Energy cards on top of your deck. Shuffle your deck afterward.'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Pair Energy': { Stage: 'Energy - Special', Text: 'This card provides [R][R] Energy.' },
}
const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const { on = {}, hand = [], coins = [true] } = opts, g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const find = (zone: string, name: string, seat = 0) => g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)!
  const tie = (name: string, to: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attach', ids: [find(HAND, name).id], to: g.card(to, 0).id }) }
  const add = (names: string[], seat = 0, zone = 'Deck') => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const pick = (ids: string[]) => { const q = g.q()!; assert.ok(q.cards, 'there are cards to choose'); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  const answer = (port: string, value?: number) => { const q = g.q()!; assert.ok(q, 'there is a question'); g.a.do({ do: 'answer', step: q.step, port, value: value ?? q.choices.find(c => c.port === port)?.value }) }
  return { ...g, go, tie, add, pick, answer, pile, find, flips: () => flips }
}

test('choosing the same target again adds to it once, among the right kinds only', t => {
  const g = match(t, ['Vexil'], ['Gx', 'Ex', 'Stand'])
  g.go()
  for (let i = 0; i < 6; i++) {
    const q = g.q()!
    assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Ex', 'Gx'])
    const name = i < 3 ? 'Gx' : 'Ex'
    g.pick([q.cards!.find(c => c.front.name === name)!.id])
  }
  assert.ok(!g.q())
  assert.deepEqual([g.harm('Gx'), g.harm('Ex'), g.harm('Stand')], [90, 90, 0])
})

test('optional discarding attached Energy asks for cards and flips once for each card', t => {
  const g = match(t, ['Quop', 'Bim'], ['Stand'], { hand: ['Fire Energy', 'Fire Energy', 'Water Energy'], coins: [true, false] })
  g.tie('Fire Energy', 'Quop'); g.tie('Fire Energy', 'Bim'); g.tie('Water Energy', 'Bim')
  g.go(); g.answer('yes')
  const q = g.q()!
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Fire Energy'])
  g.pick(q.cards!.filter(c => c.ok).map(c => c.id))
  assert.ok(!g.q())
  assert.equal(g.harm('Stand'), 40)
  assert.equal(g.flips(), 2)
  assert.equal(g.data.table.filter(c => c.on).length, 1)
  const h = match(t, ['Quop'], ['Stand'], { hand: ['Fire Energy'] }); h.tie('Fire Energy', 'Quop'); h.go(); h.answer('no')
  assert.ok(!h.q()); assert.equal(h.harm('Stand'), 0); assert.equal(h.flips(), 0)
})

test('discarded Energy counts cards, not the Energy they provide, and old cards do not count', t => {
  const g = match(t, ['Sorn'], ['Stand'], { on: { a: ['Pair Energy'] } })
  g.go(); g.answer('yes')
  g.pick(g.q()!.cards!.filter(c => c.ok).map(c => c.id))
  assert.ok(!g.q())
  assert.equal(g.harm('Stand'), 50)
  const h = match(t, ['Sorn'], ['Stand'], { on: { a: ['Fire Energy'] } }); h.add(['Fire Energy'], 0, 'Discard'); h.go(); h.answer('no')
  assert.equal(h.harm('Stand'), 30)
  const j = match(t, ['Sorn'], ['Stand'], { on: { a: ['Fire Energy', 'Water Energy'] } }); j.go(); j.answer('yes'); j.pick([])
  assert.equal(j.harm('Stand'), 30)
})

test('up to so many mixed basic Energy from the Bench can be fewer or none', t => {
  const g = match(t, ['Pilt', 'Bim'], ['Stand'], { hand: ['Fire Energy', 'Fire Energy', 'Lightning Energy', 'Pair Energy'] })
  g.tie('Fire Energy', 'Bim'); g.tie('Fire Energy', 'Bim'); g.tie('Lightning Energy', 'Bim'); g.tie('Pair Energy', 'Bim')
  g.go()
  const q = g.q()!
  assert.deepEqual([q.least, q.most], [0, 3])
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Fire Energy', 'Lightning Energy'])
  g.pick(q.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id))
  assert.ok(!g.q())
  assert.equal(g.harm('Stand'), 180)
  const h = match(t, ['Pilt', 'Bim'], ['Stand'], { hand: ['Fire Energy'] }); h.tie('Fire Energy', 'Bim'); h.go(); h.pick([])
  assert.equal(h.harm('Stand'), 0); assert.ok(h.card('Fire Energy'))
})

test('up to five top cards can be discarded, and only the new ones add damage', t => {
  const g = match(t, ['Tarn'], ['Stand']); g.add(Array.from({ length: 8 }, (_, i) => i < 2 ? 'Water Energy' : 'Stand')); g.add(['Stand', 'Stand'], 0, 'Discard')
  g.go()
  const q = g.q()!
  assert.deepEqual([q.choices[0].value, q.choices.at(-1)!.value], [0, 5])
  g.answer('n', 3)
  assert.ok(!g.q())
  assert.equal(g.harm('Stand'), 160)
  assert.equal(g.pile('Deck').length, 5); assert.equal(g.pile('Discard').length, 5)
  const h = match(t, ['Tarn'], ['Stand']); h.add(Array(5).fill('Stand')); h.go(); h.answer('n', 0)
  assert.equal(h.harm('Stand'), 40); assert.equal(h.pile('Discard').length, 0)
})

test('more damage for each attached Energy and a discard happen only when chosen', t => {
  const g = match(t, ['Mib'], ['Stand'], { hand: ['Water Energy', 'Water Energy'] }); g.tie('Water Energy', 'Mib'); g.tie('Water Energy', 'Mib'); g.add(['Stand', 'Stand', 'Stand'])
  g.go(); g.answer('yes')
  assert.ok(!g.q()); assert.equal(g.harm('Stand'), 160); assert.equal(g.pile('Deck').length, 1)
  const h = match(t, ['Mib'], ['Stand'], { hand: ['Water Energy', 'Water Energy'] }); h.tie('Water Energy', 'Mib'); h.tie('Water Energy', 'Mib'); h.add(['Stand', 'Stand', 'Stand'])
  h.go(); h.answer('no')
  assert.equal(h.harm('Stand'), 120); assert.equal(h.pile('Deck').length, 3)
})

test('discarding Benched Pokemon up to the opposing count pays for that many distinct choices', t => {
  const g = match(t, ['Quag', 'Dex', 'Dex', 'Dex', 'Dex'], ['Weak', 'Bim', 'Fenn'])
  g.go()
  const dq = g.q()!
  assert.deepEqual([dq.least, dq.most], [0, 3], 'only as many as the opponent has in play')
  g.pick(g.q()!.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id))
  const first = g.q()!
  assert.deepEqual(first.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Bim', 'Fenn', 'Weak'])
  const weak = first.cards!.find(c => c.front.name === 'Weak')!
  g.pick([weak.id])
  const second = g.q()!
  assert.deepEqual(second.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Bim', 'Fenn'], 'the same one is not offered again')
  g.pick([second.cards!.find(c => c.front.name === 'Bim')!.id])
  assert.ok(!g.q())
  assert.deepEqual([g.harm('Weak'), g.harm('Bim'), g.harm('Fenn')], [100, 100, 0], 'Weakness is left out')
})

test('a fixed top discard with a fewer-cards note counts just the right cards', t => {
  const g = match(t, ['Pelt'], ['Stand']); g.add(['Fire Energy', 'Water Energy', 'Fire Energy', 'Stand', 'Stand']); g.add(['Fire Energy'], 0, 'Discard')
  g.go(); assert.ok(!g.q())
  assert.equal(g.pile('Discard').length, 6); assert.equal(g.harm('Stand'), 40)
  const h = match(t, ['Pelt'], ['Stand']); h.add(['Fire Energy', 'Water Energy', 'Fire Energy'])
  h.go(); assert.equal(h.harm('Stand'), 40); assert.equal(h.pile('Discard').length, 3)
})

test('a name in the discard pile counts copies of that card only', t => {
  const g = match(t, ['Zorp'], ['Stand']); g.add(['Zorp', 'Zorp', 'Stand'], 0, 'Discard')
  g.go(); assert.ok(!g.q())
  assert.equal(g.harm('Stand'), 130)
})

test('choosing Energy from the hand to show counts only those chosen, then shuffles them back', t => {
  const g = match(t, ['Lum'], ['Stand'], { hand: ['Fire Energy', 'Water Energy', 'Stand'] }); g.add(['Fire Energy', 'Fire Energy'], 0, 'Discard')
  g.go()
  const q = g.q()!
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  g.pick([q.cards!.find(c => c.ok && c.front.name === 'Fire Energy')!.id])
  assert.ok(!g.q())
  assert.equal(g.harm('Stand'), 20)
  assert.deepEqual(g.pile(HAND).toSorted(), ['Stand', 'Water Energy'])
  assert.equal(g.pile('Deck').length, 1)
})
