import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Foe: mon(), BenchOne: mon(), BenchTwo: mon(), BenchThree: mon(), BenchFour: mon(), HomeOne: mon(), HomeTwo: mon(), Marker: mon(),
  AmberEnergy: { Stage: 'Energy' }, BlueEnergy: { Stage: 'Energy' }, Gadget: { Stage: 'Trainer - Pokemon Tool', Text: 'A test tool.' },
  TopFoe: mon("[C] Top: Put the Defending Pokemon and all cards attached to it on top of your opponent's deck. Your opponent shuffles their deck afterward."),
  TopFoeNote: mon("[C] TopNote: Put the Defending Pokemon and all cards attached to it on top of your opponent's deck. Your opponent shuffles their deck afterward. (If your opponent doesn't have any Benched Pokemon, this attack does nothing.)"),
  TopFoeBench: mon("[C] TopBench: Flip a coin. If heads, put 1 of your opponent's Benched Pokemon and all cards attached to it on top of your opponent's deck. Your opponent shuffles their deck afterward."),
  TopHomeBench: mon('[C] TopHome: Flip a coin. If heads, put 1 of your Benched Pokemon and all cards attached to it on top of your deck. Shuffle your deck afterward.'),
  BottomSelf: mon('[C] Bottom: 20 damage. You may put this Pokemon and all cards attached to it on the bottom of your deck in any order.'),
  PickFoeBench: mon("[C] PickHand: Choose 1 of your opponent's Benched Pokemon. Put that Pokemon and all cards attached to it back to your opponent's hand."),
  FourBench: mon("[C] FourHand: If your opponent has 4 or more Benched Pokemon, choose 1 of them and return that Pokemon and all cards attached to it to your opponent's hand."),
  HurtActive: mon("[C] HurtHand: If your opponent's Active Pokemon has any damage counters on it, put it and all attached cards into your opponent's hand."),
  BottomShuffle: mon('[C] BottomShuffle: Flip a coin. If heads, your opponent shuffles their Active Pokemon and all attached cards and puts them on the bottom of their deck.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], more: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, more.on, more.hand ?? []), { game } = g.room, { rules } = game; let flips = 0; game.coin = () => more.coins?.[Math.min(flips++, more.coins.length - 1)] ?? true
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const raw = (zone: string, seat: number, name: string) => g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const a = g.q(); if (a?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: a.step, port: 'attack', value: a.choices[0].value }) }
  const say = (label: string, seat = 0) => { const v = seat ? g.b : g.a, a = g.q(v); assert.ok(a, `no question for ${label}`); const c = a.choices.find(o => o.label === label); assert.ok(c, `${label} not in ${a.choices.map(o => o.label)}`); v.do({ do: 'answer', step: a.step, port: c.port, value: c.value }) }
  const attach = (seat: number, name: string, to: string) => { const v = seat ? g.b : g.a, find = () => g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === name); if (!find()) add([name], seat, HAND); const c = find(); assert.ok(c, name); const was = game.data.turn.seat; if (seat) game.data.turn.seat = seat; v.do({ do: 'attach', ids: [c.id], to: g.card(to, seat).id }); if (seat) game.data.turn.seat = was }
  const kept = (seat: number, name: string) => { const zone = [HAND, rules.deck!].find(z => raw(z, seat, name)); return zone ? raw(zone, seat, name) : undefined }
  return { ...g, game, rules, pile, raw, add, go, say, attach, kept, hand: (seat = 0) => pile(HAND, seat), deck: (seat = 0) => pile(rules.deck!, seat), log: (seat = 0) => g.lines(seat ? g.b : g.a).join('\n') }
}

test("the Defending Pokemon and all cards on it go on top of the owner's deck, which is shuffled", t => {
  const g = match(t, ['TopFoe'], ['Foe'], { on: { b: ['AmberEnergy'] } }); g.add(['Marker'], 1)
  g.card('Foe', 1).counters.white = 3; g.card('Foe', 1).counters.blue = 1; g.card('Foe', 1).turn = 1
  g.go(); assert.ok(!g.q()); assert.ok(!g.card('Foe', 1)); assert.ok(!g.card('AmberEnergy', 1))
  const moved = g.kept(1, 'Foe'), tied = g.kept(1, 'AmberEnergy')
  assert.ok(moved && tied, 'the cards went to the deck of their owner')
  assert.deepEqual(moved.counters, {}); assert.equal(moved.turn, 0); assert.equal(moved.worse, undefined)
  assert.ok(!g.hand().includes('Foe') && !g.hand().includes('AmberEnergy')); assert.ok(!g.hand().includes('Marker'))
  assert.match(g.log(), /shuffle/i)
  const none = match(t, ['TopFoeNote'], ['Foe']); none.go(); assert.ok(!none.q()); assert.ok(none.card('Foe', 1), 'without a Bench the attack does nothing')
  const some = match(t, ['TopFoeNote'], ['Foe', 'BenchOne']); some.add(['Marker'], 1); some.go(); assert.ok(!some.card('Foe', 1)); assert.ok(some.kept(1, 'Foe'))
})

test("one chosen Benched Pokemon of the opponent goes on top with all of its cards", t => {
  const g = match(t, ['TopFoeBench'], ['Foe', 'BenchOne', 'BenchTwo'], { on: { b: ['AmberEnergy'] }, coins: [true] }); g.attach(1, 'BlueEnergy', 'BenchTwo')
  assert.equal(g.data.table.filter(c => c.on === g.card('BenchTwo', 1).id).length, 1)
  g.go(); assert.ok(g.q(), 'it asks which one'); assert.ok(!g.q(g.b)); g.pick('BenchTwo'); assert.ok(!g.q())
  assert.ok(!g.card('BenchTwo', 1)); assert.ok(!g.data.table.some(c => g.data.prints[c.print].name === 'BlueEnergy'))
  assert.ok(g.kept(1, 'BenchTwo') && g.kept(1, 'BlueEnergy'))
  assert.ok(g.card('BenchOne', 1), 'the other one stays'); assert.ok(g.card('Foe', 1)); assert.ok(g.card('AmberEnergy', 1))
})

test("no choice is asked when there is only one, and tails or an empty Bench does nothing", t => {
  const one = match(t, ['TopFoeBench'], ['Foe', 'BenchOne'], { coins: [true] }); one.go(); assert.ok(!one.q()); assert.ok(one.kept(1, 'BenchOne')); assert.ok(!one.card('BenchOne', 1))
  const tails = match(t, ['TopFoeBench'], ['Foe', 'BenchOne'], { coins: [false] }); tails.go(); assert.ok(!tails.q()); assert.ok(tails.card('BenchOne', 1)); assert.ok(!tails.kept(1, 'BenchOne'))
  const none = match(t, ['TopFoeBench'], ['Foe'], { coins: [true] }); none.go(); assert.ok(!none.q()); assert.ok(none.card('Foe', 1))
})

test("a chosen Benched Pokemon of your own goes on top of your deck, and then the deck is shuffled", t => {
  const g = match(t, ['TopHomeBench', 'HomeOne', 'HomeTwo'], ['Foe'], { on: { a: ['AmberEnergy'] }, coins: [true] }); g.attach(0, 'BlueEnergy', 'HomeTwo')
  g.go(); assert.ok(g.q(), 'you choose your own'); assert.ok(!g.q(g.b)); g.pick('HomeTwo'); assert.ok(!g.q())
  assert.ok(!g.card('HomeTwo')); assert.ok(g.deck().includes('HomeTwo') && g.deck().includes('BlueEnergy'))
  assert.ok(g.card('HomeOne')); assert.ok(!g.deck(1).includes('HomeTwo')); assert.match(g.log(), /shuffle/i)
  const tails = match(t, ['TopHomeBench', 'HomeOne'], ['Foe'], { coins: [false] }); tails.go(); assert.ok(!tails.q()); assert.ok(tails.card('HomeOne'))
  const none = match(t, ['TopHomeBench'], ['Foe'], { coins: [true] }); none.go(); assert.ok(!none.q()); assert.ok(none.card('TopHomeBench'))
})

test('putting this Pokemon with all attached cards on the bottom of its deck can be refused, and keeps the order', t => {
  const no = match(t, ['BottomSelf'], ['Foe'], { on: { a: ['AmberEnergy'] } }); no.attach(0, 'BlueEnergy', 'BottomSelf'); no.add(['Marker'], 0)
  const before = no.deck(); no.go(); no.say('No'); assert.ok(!no.q()); assert.ok(no.card('BottomSelf')); assert.deepEqual(no.deck(), before); assert.equal(no.harm('Foe'), 20)

  const g = match(t, ['BottomSelf'], ['Foe'], { on: { a: ['AmberEnergy'] } }); g.attach(0, 'BlueEnergy', 'BottomSelf'); g.add(['Marker'], 0)
  g.card('BottomSelf').counters.white = 2; g.card('BottomSelf').counters.red = 1; g.card('BottomSelf').turn = 2
  const was = g.deck(); g.go(); g.say('Yes'); assert.ok(!g.q()); assert.ok(!g.card('BottomSelf'))
  const deck = g.deck(); assert.deepEqual(deck.slice(0, 3), ['BottomSelf', 'BlueEnergy', 'AmberEnergy']); assert.deepEqual(deck.slice(-was.length), was)
  const moved = g.raw(g.rules.deck!, 0, 'BottomSelf')!; assert.deepEqual(moved.counters, {}); assert.equal(moved.turn, 0); assert.equal(g.harm('Foe'), 20)
})

test("choosing one of the opponent's Benched Pokemon returns it and its cards to their hand, but not yours", t => {
  const g = match(t, ['PickFoeBench'], ['Foe', 'BenchOne', 'BenchTwo']); g.attach(1, 'AmberEnergy', 'BenchOne')
  g.card('BenchOne', 1).counters.white = 4; g.card('BenchOne', 1).counters.blue = 1
  g.go(); assert.ok(g.q(), 'it asks which one'); assert.ok(!g.q(g.b)); g.pick('BenchOne'); assert.ok(!g.q())
  assert.ok(!g.card('BenchOne', 1)); assert.deepEqual(g.hand(1).filter(n => n === 'BenchOne' || n === 'AmberEnergy').toSorted(), ['AmberEnergy', 'BenchOne'])
  assert.ok(!g.hand().some(n => n === 'BenchOne' || n === 'AmberEnergy'))
  assert.ok(g.card('BenchTwo', 1)); assert.ok(g.card('Foe', 1)); assert.deepEqual(g.raw(HAND, 1, 'BenchOne')!.counters, {})
  const one = match(t, ['PickFoeBench'], ['Foe', 'BenchOne']); one.go(); assert.ok(!one.q()); assert.ok(one.hand(1).includes('BenchOne'))
  const none = match(t, ['PickFoeBench'], ['Foe']); none.go(); assert.ok(!none.q()); assert.ok(none.card('Foe', 1))
})

test('four or more Benched Pokemon are needed, and then one is chosen and returned with its cards', t => {
  const few = match(t, ['FourBench'], ['Foe', 'BenchOne', 'BenchTwo', 'BenchThree']); few.go(); assert.ok(!few.q()); assert.ok(few.card('BenchOne', 1)); assert.ok(few.card('BenchTwo', 1)); assert.ok(few.card('BenchThree', 1))
  const g = match(t, ['FourBench'], ['Foe', 'BenchOne', 'BenchTwo', 'BenchThree', 'BenchFour']); g.attach(1, 'BlueEnergy', 'BenchThree')
  g.go(); assert.ok(g.q(), 'four is enough'); assert.ok(!g.q(g.b)); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['BenchFour', 'BenchOne', 'BenchThree', 'BenchTwo'])
  g.pick('BenchThree'); assert.ok(!g.q()); assert.ok(!g.card('BenchThree', 1)); assert.ok(g.hand(1).includes('BenchThree') && g.hand(1).includes('BlueEnergy')); assert.ok(g.card('BenchOne', 1) && g.card('BenchFour', 1))
})

test("only a damaged Active Pokemon of the opponent goes to their hand with all attached cards", t => {
  const sound = match(t, ['HurtActive'], ['Foe'], { on: { b: ['AmberEnergy'] } }); sound.go(); assert.ok(!sound.q()); assert.ok(sound.card('Foe', 1)); assert.ok(sound.card('AmberEnergy', 1))
  const hurtOne = match(t, ['HurtActive'], ['Foe', 'BenchOne'], { on: { b: ['AmberEnergy'] } }); hurtOne.card('Foe', 1).counters.white = 1; hurtOne.card('Foe', 1).counters.red = 1
  hurtOne.go(); assert.ok(!hurtOne.q()); assert.ok(!hurtOne.card('Foe', 1)); assert.ok(!hurtOne.card('AmberEnergy', 1))
  assert.ok(hurtOne.hand(1).includes('Foe') && hurtOne.hand(1).includes('AmberEnergy')); assert.ok(!hurtOne.hand().includes('Foe'))
  assert.ok(hurtOne.card('BenchOne', 1)); assert.deepEqual(hurtOne.raw(HAND, 1, 'Foe')!.counters, {}); assert.equal(hurtOne.raw(HAND, 1, 'Foe')!.turn, 0)
})

test("the opponent's Active Pokemon and its cards go under their deck, after a heads", t => {
  const tails = match(t, ['BottomShuffle'], ['Foe'], { on: { b: ['AmberEnergy'] }, coins: [false] }); tails.go(); assert.ok(!tails.q()); assert.ok(tails.card('Foe', 1)); assert.ok(tails.card('AmberEnergy', 1))
  const g = match(t, ['BottomShuffle'], ['Foe', 'BenchOne'], { on: { b: ['AmberEnergy'] }, coins: [true] }); g.attach(1, 'BlueEnergy', 'Foe'); g.add(['Marker'], 1)
  assert.equal(g.data.table.filter(c => c.on === g.card('Foe', 1).id).length, 2)
  g.card('Foe', 1).counters.white = 5; g.card('Foe', 1).counters.red = 1; g.go(); assert.ok(!g.q()); assert.ok(!g.card('Foe', 1))
  const deck = g.deck(1); assert.deepEqual(deck.slice(0, 3).toSorted(), ['AmberEnergy', 'BlueEnergy', 'Foe']); assert.ok(!g.deck().includes('Foe'))
  const moved = g.raw(g.rules.deck!, 1, 'Foe')!; assert.deepEqual(moved.counters, {}); assert.equal(moved.turn, 0); assert.ok(g.card('BenchOne', 1))
})
