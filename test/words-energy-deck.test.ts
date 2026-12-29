import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[-] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Side: mon(), Foe: mon(), BenchOne: mon(), Marker: mon(),
  'Pool Water Energy': { Stage: 'Energy' }, 'Hearth Fire Energy': { Stage: 'Energy' },
  AnyWater: mon('[W][W] Wash: 60x damage. Shuffle any amount of [W] Energy from your Pokemon into your deck. This attack does 60 damage for each card you shuffled into your deck in this way.'),
  AllMine: mon('[C] Wipe: Shuffle all Energy from your Pokemon into your deck.'),
  AllTheirs: mon("[C] Wipe: Shuffle all Energy from all of your opponent's Pokemon into their deck."),
  TheirAct: mon('[C] Wipe: Your opponent shuffles all Energy from all of their Pokemon into their deck.'),
  TheirFrom: mon('[C] Wipe: Shuffle all Energy from their Pokemon into their deck.'),
  TheirIt: mon("[C] Wipe: If your opponent's Active Pokemon is Asleep, your opponent shuffles all Energy from it into their deck."),
  PerHeads: mon("[G] Toss: Flip a coin until you get tails. For each heads, shuffle an Energy attached to your opponent's Active Pokemon into their deck."),
  Wave: mon('[W][W][C] Wave: 50+ damage. You may show your hand to your opponent. If you do, this attack does 50 damage plus 10 more damage for each Energy card in your hand. After doing damage, shuffle the Energy cards back into your deck.'),
  WashItem: item('Choose an Energy card in your hand, show it to your opponent, and shuffle it into your deck. Then flip a coin. If heads, search your deck for up to 3 basic Energy cards. Show them to your opponent, and put them into your hand. Shuffle your deck afterward.'),
  ChargeItem: item('Flip a coin. If heads, shuffle 2 Energy cards from your discard pile into your deck (1 if you have only 1).'),
}
const SEATS = seats(10)
const match = (t: TestContext, anns: string[], bobs: string[], more: { on?: { a?: string[]; b?: string[] }; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, more.on, []), { game } = g.room, { rules } = game; let flips = 0; game.coin = () => more.coins?.[Math.min(flips++, Math.max(0, more.coins.length - 1))] ?? true
  const nameOf = (c: { print: number }) => g.data.prints[c.print].name
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(nameOf)
  const raw = (zone: string, seat: number, name: string) => g.data.seats[seat].piles[zone].find(c => nameOf(c) === name)
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const hand = (seat = 0) => pile(HAND, seat), deck = (seat = 0) => pile(rules.deck!, seat), discard = (seat = 0) => pile(rules.discard!, seat)
  const attach = (seat: number, name: string, to: string) => { const v = seat ? g.b : g.a; if (!raw(HAND, seat, name)) add([name], seat, HAND); const c = raw(HAND, seat, name)!; const was = game.data.turn.seat; if (seat) game.data.turn.seat = seat; v.do({ do: 'allow' }); v.do({ do: 'attach', ids: [c.id], to: g.card(to, seat).id }); delete game.data.allow; if (seat) game.data.turn.seat = was }
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const say = (label: string) => { const q = g.q(); assert.ok(q, `no question for ${label}`); const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} not in ${q.choices.map(o => o.label)}`); g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const pick = (...names: string[]) => { const q = g.q(); assert.ok(q?.cards, 'there are cards to choose'); const ids: string[] = []; for (const n of names) { const c: { id: string } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) } g.a.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  const play = (name: string) => { const c = raw(HAND, 0, name); assert.ok(c, name); g.a.do({ do: 'place', moves: [{ id: c.id, ...toTable(SEATS[0], 1.32, -0.72) }], up: true }) }
  const kept = (seat: number, name: string) => { const z = [HAND, rules.deck!].find(z => raw(z, seat, name)); return z ? raw(z, seat, name) : undefined }
  const log = (seat = 0) => (seat ? g.b : g.a).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n')
  return { ...g, game, rules, add, hand, deck, discard, attach, go, say, pick, play, kept, log, nameOf }
}

test('any amount of typed Energy from your Pokemon goes into your deck and counts for damage', t => {
  const g = match(t, ['AnyWater', 'Side'], ['Foe'], { on: { a: ['Pool Water Energy'] } }); g.add(['Pool Water Energy'], 0, HAND); g.attach(0, 'Pool Water Energy', 'Side'); g.attach(0, 'Hearth Fire Energy', 'AnyWater'); g.add(['Pool Water Energy', 'Marker'], 0, g.rules.deck!)
  g.go(); const q = g.q()!; assert.ok(!g.q(g.b)); assert.equal(q.least, 0); assert.equal(q.most, 2)
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name), ['Pool Water Energy', 'Pool Water Energy'])
  g.pick('Pool Water Energy', 'Pool Water Energy'); assert.ok(!g.q())
  assert.equal(g.harm('Foe'), 120); assert.equal(g.deck().filter(n => n === 'Pool Water Energy').length, 3); assert.ok(g.card('Hearth Fire Energy'), 'another type stays attached')
  assert.equal(g.data.table.filter(c => g.nameOf(c) === 'Pool Water Energy').length, 0)
  assert.match(g.log(), /shuffle/i)

  const none = match(t, ['AnyWater'], ['Foe'], { on: { a: ['Pool Water Energy'] } }); none.go(); assert.equal(none.q()!.least, 0); none.pick(); assert.ok(!none.q())
  assert.equal(none.harm('Foe'), 0); assert.ok(none.card('Pool Water Energy')); assert.deepEqual(none.discard(), [])

  const wrong = match(t, ['AnyWater'], ['Foe'], { on: { a: ['Hearth Fire Energy'] } }); wrong.go(); assert.ok(!wrong.q()); assert.equal(wrong.harm('Foe'), 0); assert.ok(wrong.card('Hearth Fire Energy'))
})

test('all Energy from all of your Pokemon is shuffled into your deck without a choice', t => {
  const g = match(t, ['AllMine', 'Side'], ['Foe'], { on: { a: ['Pool Water Energy'], b: ['Hearth Fire Energy'] } }); g.attach(0, 'Hearth Fire Energy', 'Side'); g.add(['Marker'], 0, g.rules.deck!)
  g.go(); assert.ok(!g.q()); assert.ok(!g.card('Pool Water Energy')); assert.ok(!g.card('Hearth Fire Energy')); assert.ok(g.card('Hearth Fire Energy', 1), 'the other side keeps its Energy')
  assert.equal(g.deck().filter(n => n === 'Pool Water Energy' || n === 'Hearth Fire Energy').length, 2); assert.deepEqual(g.discard(), []); assert.match(g.log(), /shuffle/i)
})

test("all Energy from all of the opponent's Pokemon goes into their deck, whoever acts", t => {
  for (const card of ['AllTheirs', 'TheirAct', 'TheirFrom']) {
    const g = match(t, [card], ['Foe', 'BenchOne'], { on: { b: ['Hearth Fire Energy'] } }); g.attach(1, 'Pool Water Energy', 'BenchOne'); g.attach(0, 'Pool Water Energy', card); g.add(['Marker'], 1, g.rules.deck!)
    g.go(); assert.ok(!g.q(), card); assert.ok(g.card('Pool Water Energy'), `${card} leaves your own Energy`)
    assert.ok(g.kept(1, 'Hearth Fire Energy') && g.kept(1, 'Pool Water Energy'), card); assert.ok(!g.deck(0).includes('Hearth Fire Energy'), card)
    assert.match(g.log(), /shuffle/i)
  }
})

test('an Energy attached to the opponent Active is chosen for each heads and shuffled away', t => {
  const g = match(t, ['PerHeads'], ['Foe', 'BenchOne'], { on: { b: ['Hearth Fire Energy', 'Pool Water Energy', 'Pool Water Energy'] }, coins: [true, true, false] }); g.attach(1, 'Hearth Fire Energy', 'BenchOne')
  g.go(); assert.ok(g.q()?.cards, 'the attacker chooses'); assert.ok(!g.q(g.b))
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Hearth Fire Energy', 'Pool Water Energy', 'Pool Water Energy'])
  g.pick('Pool Water Energy'); assert.ok(g.q()?.cards, 'another Energy is chosen for the second heads')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Hearth Fire Energy', 'Pool Water Energy'])
  g.pick('Hearth Fire Energy'); assert.ok(!g.q())
  assert.ok(g.card('Foe', 1), 'the third Energy stays'); assert.ok(g.card('BenchOne', 1), 'the Bench is not touched'); assert.ok(g.card('Hearth Fire Energy', 1), 'the Bench Energy stays')
  assert.ok(g.kept(1, 'Hearth Fire Energy') && g.kept(1, 'Pool Water Energy')); assert.deepEqual(g.discard(), [])
  const tails = match(t, ['PerHeads'], ['Foe'], { on: { b: ['Hearth Fire Energy'] }, coins: [false] }); tails.go(); assert.ok(!tails.q()); assert.ok(tails.card('Hearth Fire Energy', 1))
})

test("the opponent's Active Energy is shuffled away only while it is Asleep", t => {
  const g = match(t, ['TheirIt'], ['Foe', 'BenchOne'], { on: { b: ['Hearth Fire Energy'] } }); g.attach(1, 'Pool Water Energy', 'BenchOne'); g.card('Foe', 1).turn = 3; g.add(['Marker'], 1, g.rules.deck!)
  g.go(); assert.ok(!g.q()); assert.ok(g.kept(1, 'Hearth Fire Energy')); assert.ok(g.card('Pool Water Energy', 1)); assert.match(g.log(), /shuffle/i)
  const awake = match(t, ['TheirIt'], ['Foe'], { on: { b: ['Hearth Fire Energy'] } }); awake.go(); assert.ok(awake.card('Hearth Fire Energy', 1)); assert.ok(!awake.kept(1, 'Hearth Fire Energy'))
})

test('showing an Energy of the hand lets it be shuffled into the deck, and more can be searched after heads', t => {
  const g = match(t, ['Plain'], ['Foe'], { coins: [true] }); g.add(['WashItem', 'Pool Water Energy', 'Hearth Fire Energy', 'Marker'], 0, HAND); g.add(['Pool Water Energy', 'Pool Water Energy', 'Hearth Fire Energy'], 0, g.rules.deck!)
  g.play('WashItem'); assert.ok(!g.q(g.b)); g.pick('Pool Water Energy')
  assert.ok(g.hand().includes('Hearth Fire Energy') && g.hand().includes('Marker'), 'other cards of the hand stay')
  assert.match(g.log(1), /Pool Water Energy/, 'the chosen card is shown to the opponent'); assert.doesNotMatch(g.log(1), /Hearth Fire Energy|Marker/)
  assert.ok(g.kept(0, 'Pool Water Energy'), 'it went into the deck'); assert.ok(g.q()?.cards, 'heads searches the deck')
  g.pick('Pool Water Energy', 'Pool Water Energy', 'Hearth Fire Energy'); assert.ok(!g.q()); assert.ok(['Pool Water Energy', 'Pool Water Energy', 'Hearth Fire Energy'].every(n => g.hand().includes(n)))
  const tails = match(t, ['Plain'], ['Foe'], { coins: [false] }); tails.add(['WashItem', 'Pool Water Energy', 'Marker'], 0, HAND); tails.play('WashItem'); assert.ok(!tails.q()); assert.deepEqual(tails.hand(), ['Marker']); assert.ok(tails.kept(0, 'Pool Water Energy'))
})

test('flipping heads shuffles Energy cards from the discard pile into the deck, one if only one', t => {
  for (const [n, got] of [[2, ['Hearth Fire Energy', 'Pool Water Energy']], [1, ['Hearth Fire Energy']]] as const) {
    const g = match(t, ['Plain'], ['Foe'], { coins: [true] }); g.add(['ChargeItem'], 0, HAND); g.add([...got], 0, g.rules.discard!)
    g.add(['Marker'], 0, g.rules.deck!); g.play('ChargeItem'); assert.ok(!g.q()); assert.ok(got.every(n => g.deck().includes(n))); assert.ok(!got.some(n => g.discard().includes(n))); assert.match(g.log(), /shuffle/i)
  }
  const tails = match(t, ['Plain'], ['Foe'], { coins: [false] }); tails.add(['ChargeItem'], 0, HAND); tails.add(['Hearth Fire Energy'], 0, tails.rules.discard!); tails.play('ChargeItem'); assert.ok(tails.discard().includes('Hearth Fire Energy'))
})

test('Energy counted in the hand is shuffled back after the damage of the attack', t => {
  const g = match(t, ['Wave'], ['Foe']); g.add(['Hearth Fire Energy', 'Pool Water Energy', 'Marker'], 0, HAND)
  g.go(); g.say('Yes'); assert.ok(!g.q()); assert.equal(g.harm('Foe'), 70)
  assert.deepEqual(g.hand(), ['Marker']); assert.ok(['Hearth Fire Energy', 'Pool Water Energy'].every(n => g.kept(0, n))); assert.match(g.log(), /shuffle/i)
  const no = match(t, ['Wave'], ['Foe']); no.add(['Hearth Fire Energy', 'Marker'], 0, HAND)
  no.go(); no.say('No'); assert.equal(no.harm('Foe'), 50); assert.deepEqual(no.hand().toSorted(), ['Hearth Fire Energy', 'Marker'], 'a hand that was not shown stays as it is')
})

test('a search for a Basic Pokemon and basic Energy card finds one of each', () => {
  const [line] = readPokemon({ name: 'Kisser', text: '[C] Kiss: Search your deck for a Basic Pokemon and basic Energy card, show them to your opponent, and put them into your hand. Shuffle your deck afterward.', hp: '50' })
  assert.ok(line.kind === 'attack'); const [step] = line.steps; assert.ok(step.do === 'take'); assert.deepEqual(step.take, [{ n: 1, of: [{ is: 'pokemon', stage: 'basic' }] }, { n: 1, of: [{ is: 'energy', basic: true }] }])
})
