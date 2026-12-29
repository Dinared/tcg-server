import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' },
  Reveal: item('Turn all of your Prize cards face up. (Those Prize cards remain face up for the rest of the game.)'),
  BothTurn: item('Each player turns all of his or her Prize cards face up. (Those Prize cards remain face up for the rest of the game.)'),
  BothPlay: item('Each player plays with his or her Prize cards face up for the rest of the game.'),
  PickTwo: item('Choose up to 2 of your Prize cards and put them face up. (These cards remain face up for the rest of the game.) Draw 2 cards.'),
  'Prize Bolt': mon("[-] Prize Bolt: 10+ damage. Turn 1 of your face-down Prize cards face up. If it's a [R] Energy card, this attack does 50 more damage. (That Prize card remains face up for the rest of the game.)"),
  'Prize Kind': mon('[-] Prize Kind: 60+ damage. Turn 1 of your face-down Prize cards face up. If that Prize card is a Pokemon, this attack does 60 more damage. (That Prize card remains face up for the rest of the game.)'),
  'Prize Other': mon("[-] Prize Other: 50+ damage. Turn 1 of your face-down Prize cards face up. If that Prize card isn't a Pokemon, this attack does 50 more damage. (That Prize card remains face up for the rest of the game.)"),
  'Prize Choice': mon('[-] Prize Choice: 80+ damage. You may turn 1 of your face-down Prize cards face up. If you do, this attack does 80 more damage. (That Prize card remains face up for the rest of the game.)'),
  'Prize Count': mon('[-] Prize Count: 50+ damage. If all of your Prize cards are face up, this attack does 50 more damage.'),
  'Prize Many': mon('[-] Prize Many: 60+ damage. You may choose as many of your face-down Prize cards as you like and put them face up. If you do, this attack does 60 damage plus 20 more damage for each Prize card you chose. (These cards remain face up for the rest of the game.)'),
  'Prize Extra': mon('[P][D] Prize Extra: Turn all of your Prize cards face up. (Those Prize cards remain face up for the rest of the game.) If this Pokemon has at least 1 extra [P] Energy and 1 extra [D] Energy attached to it (in addition to this attack\'s cost), take 2 Prize cards.'),
}

function match(t: TestContext, hand: string[] = [], more: { a?: string; b?: string; on?: { a?: string[]; b?: string[] } } = {}) {
  const g = duel(t, CARDS, [more.a ?? 'Plain'], [more.b ?? 'Plain'], more.on, hand)
  const add = (names: string[], seat = 0, zone = 'Prizes') => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const prize = (seat = 0) => g.data.seats[seat].piles.Prizes
  const answer = (port: string, value?: number, v = g.a) => {
    const q = g.q(v); assert.ok(q, 'expected a question')
    const c = q.choices.find(c => c.port === port && c.value === value); assert.ok(c, `no ${port} ${value} among ${q.choices.map(c => `${c.port}:${c.value}:${c.label}`).join(', ')}`)
    v.do({ do: 'answer', step: q.step, port, ...(value === undefined ? {} : { value }) })
  }
  const begin = (name: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const q = g.q(g.a); assert.ok(q, 'expected an attack question')
    const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `no attack ${name} in ${q.choices.map(c => c.label).join(', ')}`)
    g.a.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const shown = (seat = 0) => (g.b.pile('Prizes', seat) ?? null) as ({ front: { name: string } } | null)[] | number | null
  return { ...g, add, prize, answer, begin, play, shown }
}

test('turning all Prize cards face up keeps them so and shows them to both players', t => {
  const g = match(t, ['Reveal']); g.add(['Fire Energy', 'Water Energy'], 0); g.add(['Zed', 'Next'], 1)
  g.lines(g.b); g.play('Reveal')
  assert.ok(g.prize(0).every(c => c.up))
  const own = g.a.pile('Prizes', 0) as { front: { name: string } }[], foe = g.b.pile('Prizes', 0) as { front: { name: string } }[]
  assert.deepEqual(own.map(c => c.front.name).sort(), ['Fire Energy', 'Water Energy'])
  assert.deepEqual(foe.map(c => c.front.name).sort(), ['Fire Energy', 'Water Energy'])
  assert.equal(g.a.pile('Prizes', 1), 2); assert.equal(g.b.pile('Prizes', 1), 2)
  assert.ok(g.room.game.sees(1, g.prize(0)[0])); assert.ok(!g.room.game.sees(0, g.prize(1)[0]))
  assert.doesNotMatch(g.lines(g.b).join('\n'), /Zed|Next/)
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 1)
  assert.ok(g.prize(0).every(c => c.up))
  assert.deepEqual((g.b.pile('Prizes', 0) as { front: { name: string } }[]).map(c => c.front.name).sort(), ['Fire Energy', 'Water Energy'])
  assert.ok(JSON.parse(JSON.stringify(g.prize(0))).every((c: { up: boolean }) => c.up))
})

test('each player can turn all of their Prize cards face up, or play with them face up', t => {
  for (const name of ['BothTurn', 'BothPlay']) {
    const g = match(t, [name]); g.add(['Fire Energy'], 0); g.add(['Water Energy'], 1); g.play(name)
    assert.ok(g.prize(0).every(c => c.up) && g.prize(1).every(c => c.up), name)
    assert.deepEqual((g.b.pile('Prizes', 1) as { front: { name: string } }[]).map(c => c.front.name), ['Water Energy'])
    assert.deepEqual((g.a.pile('Prizes', 0) as { front: { name: string } }[]).map(c => c.front.name), ['Fire Energy'])
    if (name === 'BothPlay') assert.ok(g.data.standing?.some(s => (s.effect as { rule?: string }).rule === 'prizes face up'))
  }
})

test('choosing up to two Prize cards asks for places only and does not leak the others', t => {
  const g = match(t, ['PickTwo']); g.add(['Fire Energy', 'Water Energy', 'Zed'], 0); g.add(['Next', 'Next'], 0, 'Deck')
  const hand = g.a.hand().length; g.lines(g.b); g.play('PickTwo')
  let q = g.q(g.a); assert.ok(q); assert.equal(q.cards, undefined)
  assert.deepEqual(q.choices.map(c => c.label), ['1', '2', '3', 'Done'])
  assert.ok(!g.q(g.b))
  assert.doesNotMatch(JSON.stringify(q), /Fire Energy|Water Energy|Zed/)
  g.answer('n', 0); q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['2', '3', 'Done'])
  g.answer('n', 2); assert.ok(!g.q(g.a))
  assert.deepEqual(g.prize(0).map(c => c.up), [true, false, true])
  assert.equal(g.a.hand().length, hand + 1)
  const view = g.shown(0) as ({ front: { name: string } } | null)[]
  assert.equal(view[0]?.front.name, 'Fire Energy'); assert.equal(view[1], null); assert.equal(view[2]?.front.name, 'Zed')
  assert.doesNotMatch(JSON.stringify(view), /Water Energy/)
  const log = g.lines(g.b).join('\n'); assert.match(log, /Fire Energy/); assert.doesNotMatch(log, /Water Energy/)
  const other = match(t, ['PickTwo']); other.add(['Fire Energy', 'Water Energy', 'Zed'], 0); other.add(['Next', 'Next'], 0, 'Deck')
  const before = other.a.hand().length; other.play('PickTwo'); other.answer('done')
  assert.deepEqual(other.prize(0).map(c => c.up), [false, false, false])
  assert.equal(other.a.hand().length, before + 1)
})

test('when every Prize card already lies face up, turning them does nothing and asks nothing', t => {
  const g = match(t, ['Reveal', 'PickTwo']); g.add(['Fire Energy', 'Water Energy'], 0); g.add(['Next', 'Next'], 0, 'Deck')
  g.play('Reveal'); assert.ok(g.prize(0).every(c => c.up))
  const hand = g.a.hand().length; g.play('PickTwo')
  assert.ok(!g.q(g.a)); assert.ok(g.prize(0).every(c => c.up)); assert.equal(g.a.hand().length, hand + 1)
})

test('a turned Prize card is checked for its kind, and only one is turned', t => {
  const g = match(t, [], { a: 'Prize Bolt' }); g.add(['Water Energy', 'Fire Energy'], 0)
  g.lines(g.b); g.begin('Prize Bolt')
  const q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['1', '2']); assert.equal(q.cards, undefined)
  assert.ok(!g.q(g.b)); assert.doesNotMatch(JSON.stringify(q), /Water Energy|Fire Energy/)
  g.answer('n', 1)
  assert.ok(!g.q(g.a)); assert.equal(g.harm('Plain'), 60)
  assert.deepEqual(g.prize(0).map(c => c.up), [false, true])
  const view = g.shown(0) as ({ front: { name: string } } | null)[]
  assert.equal(view[0], null); assert.equal(view[1]?.front.name, 'Fire Energy')
  const log = g.lines(g.b).join('\n'); assert.match(log, /Fire Energy/); assert.doesNotMatch(log, /Water Energy/)
  const h = match(t, [], { a: 'Prize Bolt' }); h.add(['Water Energy', 'Fire Energy'], 0); h.begin('Prize Bolt'); h.answer('n', 0)
  assert.equal(h.harm('Plain'), 10); assert.deepEqual(h.prize(0).map(c => c.up), [true, false])
  const view2 = h.shown(0) as ({ front: { name: string } } | null)[]
  assert.equal(view2[0]?.front.name, 'Water Energy'); assert.equal(view2[1], null)
})

test('a Prize card can be a Pokemon, or not, for the damage of the attack', t => {
  const g = match(t, [], { a: 'Prize Kind' }); g.add(['Zed', 'Fire Energy'], 0); g.begin('Prize Kind'); g.answer('n', 0)
  assert.equal(g.harm('Plain'), 120); assert.deepEqual(g.prize(0).map(c => c.up), [true, false])
  const h = match(t, [], { a: 'Prize Kind' }); h.add(['Zed', 'Fire Energy'], 0); h.begin('Prize Kind'); h.answer('n', 1)
  assert.equal(h.harm('Plain'), 60)
  const n = match(t, [], { a: 'Prize Other' }); n.add(['Zed', 'Fire Energy'], 0); n.begin('Prize Other'); n.answer('n', 1)
  assert.equal(n.harm('Plain'), 100)
  const m = match(t, [], { a: 'Prize Other' }); m.add(['Zed', 'Fire Energy'], 0); m.begin('Prize Other'); m.answer('n', 0)
  assert.equal(m.harm('Plain'), 50)
})

test('a choice to turn a Prize card up decides whether the damage follows', t => {
  const g = match(t, [], { a: 'Prize Choice' }); g.add(['Fire Energy', 'Water Energy'], 0)
  g.begin('Prize Choice'); g.answer('yes'); g.answer('n', 0)
  assert.equal(g.harm('Plain'), 160); assert.deepEqual(g.prize(0).map(c => c.up), [true, false])
  const h = match(t, [], { a: 'Prize Choice' }); h.add(['Fire Energy', 'Water Energy'], 0)
  h.begin('Prize Choice'); h.answer('no')
  assert.equal(h.harm('Plain'), 80); assert.deepEqual(h.prize(0).map(c => c.up), [false, false])
  const all = match(t, [], { a: 'Prize Choice' }); all.add(['Fire Energy'], 0); all.prize(0)[0].up = true
  all.begin('Prize Choice'); all.answer('yes'); assert.ok(!all.q(all.a)); assert.equal(all.harm('Plain'), 80)
  const bolt = match(t, [], { a: 'Prize Bolt' }); bolt.add(['Fire Energy'], 0); bolt.prize(0)[0].up = true
  bolt.begin('Prize Bolt'); assert.ok(!bolt.q(bolt.a)); assert.equal(bolt.harm('Plain'), 10)
})

test('as many Prize cards as one likes may be turned up, and each adds damage', t => {
  const g = match(t, [], { a: 'Prize Many' }); g.add(['Fire Energy', 'Water Energy', 'Zed'], 0)
  g.lines(g.b); g.begin('Prize Many'); g.answer('yes')
  let q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['1', '2', '3', 'Done'])
  g.answer('n', 0); q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['2', '3', 'Done'])
  g.answer('n', 2); q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['2', 'Done'])
  g.answer('done'); assert.ok(!g.q(g.a)); assert.equal(g.harm('Plain'), 100)
  assert.deepEqual(g.prize(0).map(c => c.up), [true, false, true])
  const view = g.shown(0) as ({ front: { name: string } } | null)[]
  assert.equal(view[1], null); assert.doesNotMatch(JSON.stringify(view), /Water Energy/)
  assert.doesNotMatch(g.lines(g.b).join('\n'), /Water Energy/)
  const none = match(t, [], { a: 'Prize Many' }); none.add(['Fire Energy', 'Water Energy'], 0)
  none.begin('Prize Many'); none.answer('yes'); none.answer('done')
  assert.equal(none.harm('Plain'), 60); assert.deepEqual(none.prize(0).map(c => c.up), [false, false])
  const all = match(t, [], { a: 'Prize Many' }); all.add(['Fire Energy'], 0); all.prize(0)[0].up = true
  all.begin('Prize Many'); all.answer('yes'); assert.ok(!all.q(all.a)); assert.equal(all.harm('Plain'), 60)
})

test('all of them lying face up is a condition, and extra Energy of two types takes more Prizes', t => {
  const down = match(t, [], { a: 'Prize Count' }); down.add(['Fire Energy'], 0); down.begin('Prize Count')
  assert.equal(down.harm('Plain'), 50)
  const up = match(t, [], { a: 'Prize Count' }); up.add(['Fire Energy'], 0); up.prize(0)[0].up = true; up.begin('Prize Count')
  assert.equal(up.harm('Plain'), 100)
  const full = match(t, [], { a: 'Prize Extra', on: { a: ['Psychic Energy', 'Psychic Energy', 'Darkness Energy', 'Darkness Energy'] } })
  full.add(['Fire Energy', 'Water Energy', 'Zed'], 0); const hand = full.a.hand().length; full.begin('Prize Extra')
  assert.ok(full.prize(0).every(c => c.up)); assert.equal(full.a.hand().length, hand + 2); assert.equal(full.prize(0).length, 1)
  const short = match(t, [], { a: 'Prize Extra', on: { a: ['Psychic Energy', 'Darkness Energy'] } })
  short.add(['Fire Energy', 'Water Energy', 'Zed'], 0); const before = short.a.hand().length; short.begin('Prize Extra')
  assert.ok(short.prize(0).every(c => c.up)); assert.equal(short.a.hand().length, before); assert.equal(short.prize(0).length, 3)
})
