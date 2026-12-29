import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Zed: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  'Deck Eye': item("Look at the top 5 cards on either player's deck and put them back on top of that player's deck in any order you like."),
  'Deck Hand': item("Look at the top 5 cards in either player's deck and put them back on top of that player's deck in any order."),
  'Look Out': mon("[C] Scan: Look at up to 3 cards from the top of either player's deck and rearrange them as you like."),
  'Same Side': mon("[C] Watch: Look at the top 3 cards of your opponent's deck. Put them back in the same order."),
  'Mind Eye': mon("Poke-Power: Sight. Once during your turn (before your attack), you may look at the top 3 cards of that player's deck and put them back on top of that player's deck in any order. This power can't be used if Mind Eye is affected by a Special Condition. | [C] Tap: 10 damage."),
  'Watch Post': { Stage: 'Trainer - Stadium', Text: "Once during each player's turn (before attacking), that player may look at the top 2 cards of his or her deck and put them back in the same order." },
  'Bring Back': item('Flip a coin. If heads, put a card in your discard pile on top of your deck.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], start: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, {}, start), { game } = g.room, { rules } = game
  game.coin = () => true
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const top = (n: number, seat = 0) => pile(rules.deck!, seat).slice(-n).reverse()
  const say = (label: string, v = g.a) => {
    const q = g.q(v); assert.ok(q, `no question for ${label}`)
    const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const pick = (names: string[] = [], v = g.a) => {
    const q = g.q(v); assert.ok(q?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of names) { const card: { id: string; ok: boolean; front: { name: string } } | undefined = (q.cards as any[]).find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(card, `${n} cannot be picked`); ids.push(card.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const go = (attack: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const q = g.q(g.a); assert.ok(q, 'no attack question')
    const c = q.choices.find(o => o.label.includes(attack)); assert.ok(c, `${attack} is not offered`)
    g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const use = (id?: string, v = g.a) => {
    v.do(id ? { do: 'ability', id } : { do: 'ability' })
    const q = g.q(v); assert.ok(q, 'no power question')
    const c = q.choices.find(o => o.port === 'power'); assert.ok(c, 'there is no power to use')
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const log = (v = g.b) => v.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`.trim()).join('\n')
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true), hand = (seat = 0) => pile(HAND, seat)
  return { ...g, add, pile, top, say, pick, go, use, log, play, hand }
}

test('either deck is looked at up to three and ordered, and only the looker sees the cards', t => {
  const g = match(t, ['Look Out'], ['Next'])
  g.add(['Wet', 'Zed', 'Next', 'Seed'], 0); g.add(['Wet', 'Zed', 'Next', 'Seed'], 1)
  g.go('Scan'); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Your deck', "Your opponent's deck"]); assert.ok(!g.q(g.b)?.cards)
  g.say("Your opponent's deck"); assert.deepEqual(g.q()!.cards!.map(c => c.front.name), ['Seed', 'Next', 'Zed']); assert.ok(g.q()!.cards!.every(c => c.ok)); assert.ok(!g.q(g.b)?.cards)
  g.pick(['Zed']); g.pick(['Seed']); assert.ok(!g.q())
  assert.deepEqual(g.top(3, 1), ['Seed', 'Next', 'Wet']); assert.ok(g.hand(1).includes('Zed'), 'the opponent drew the new top card')
  assert.deepEqual(g.top(4, 0), ['Seed', 'Next', 'Zed', 'Wet'], 'the other deck stays as it was')
  assert.doesNotMatch(g.log(g.a), /Zed|Seed|Wet/); assert.doesNotMatch(g.log(g.b), /Zed|Seed|Wet/)

  const short = match(t, ['Look Out'], ['Next']); short.add(['Wet', 'Zed'], 0); short.go('Scan'); short.say('Your deck')
  assert.deepEqual(short.q()!.cards!.map(c => c.front.name), ['Zed', 'Wet']); short.pick(['Wet']); assert.ok(!short.q()); assert.deepEqual(short.top(2), ['Wet', 'Zed'])
  const one = match(t, ['Look Out'], ['Next']); one.add(['Wet'], 0); one.go('Scan'); one.say('Your deck'); assert.ok(!one.q()); assert.deepEqual(one.top(1), ['Wet'])
  const empty = match(t, ['Look Out'], ['Next']); empty.go('Scan'); empty.say('Your deck'); assert.ok(!empty.q()); assert.deepEqual(empty.top(1), [])
})

test('same order leaves the other deck alone and shows only the player who looks', t => {
  const g = match(t, ['Same Side'], ['Next']); g.add(['Wet', 'Zed', 'Next', 'Seed'], 1); g.go('Watch')
  const q = g.q()!; assert.deepEqual(q.cards!.map(c => c.front.name), ['Seed', 'Next', 'Zed']); assert.ok(q.cards!.every(c => !c.ok)); assert.ok(!g.q(g.b)?.cards)
  g.pick([]); assert.ok(!g.q()); assert.deepEqual(g.top(3, 1), ['Next', 'Zed', 'Wet']); assert.ok(g.hand(1).includes('Seed'), 'the opponent drew the card that was still on top'); assert.doesNotMatch(g.log(g.b), /Zed|Seed|Wet/)
  const h = match(t, ['Same Side'], ['Next']); h.add(['Zed'], 1); h.go('Watch'); assert.deepEqual(h.q()!.cards!.map(c => c.front.name), ['Zed']); h.pick([]); assert.ok(!h.q()); assert.deepEqual(h.top(1, 1), []); assert.ok(h.hand(1).includes('Zed'))
  const e = match(t, ['Same Side'], ['Next']); e.go('Watch'); assert.ok(!e.q()); assert.deepEqual(e.top(1, 1), [])
})

test('an ability chooses either deck and orders it unseen by the other player', t => {
  const g = match(t, ['Mind Eye'], ['Next']); g.add(['Wet', 'Zed', 'Next'], 0); g.add(['Wet', 'Zed', 'Seed'], 1)
  g.use(g.card('Mind Eye').id); assert.deepEqual(g.q()!.choices.map(c => c.label), ['Your deck', "Your opponent's deck"]); assert.ok(!g.q(g.b)?.cards)
  g.say("Your opponent's deck"); assert.deepEqual(g.q()!.cards!.map(c => c.front.name), ['Seed', 'Zed', 'Wet']); assert.ok(!g.q(g.b)?.cards)
  g.pick(['Wet']); g.pick(['Zed']); assert.ok(!g.q()); assert.deepEqual(g.top(3, 1), ['Wet', 'Zed', 'Seed']); assert.doesNotMatch(g.log(g.b), /Zed|Seed|Wet/)
})

test('a Stadium lets each player look at their own top cards in the same order', t => {
  const g = match(t, ['Plain'], ['Next'], ['Watch Post']); g.lay('Watch Post'); g.add(['Wet', 'Zed', 'Seed'], 0); g.add(['Wet', 'Zed', 'Seed'], 1)
  g.use(); const q = g.q()!; assert.deepEqual(q.cards!.map(c => c.front.name), ['Seed', 'Zed']); assert.ok(q.cards!.every(c => !c.ok)); assert.ok(!g.q(g.b)?.cards)
  g.pick([]); assert.ok(!g.q()); assert.deepEqual(g.top(3, 0), ['Seed', 'Zed', 'Wet']); assert.doesNotMatch(g.log(g.b), /Zed|Seed|Wet/)
  g.a.do({ do: 'turnto', by: 1 }); const before = g.top(2, 1); g.use(undefined, g.b)
  const bq = g.q(g.b)!; assert.deepEqual(bq.cards!.map(c => c.front.name), before); assert.ok(!g.q(g.a)?.cards)
  g.b.do({ do: 'answer', step: bq.step, port: 'pick', ids: [] }); assert.ok(!g.q(g.b)); assert.deepEqual(g.top(2, 1), before)
  const s = match(t, ['Plain'], ['Next'], ['Watch Post']); s.lay('Watch Post'); s.add(['Zed'], 0); s.use(); assert.deepEqual(s.q()!.cards!.map(c => c.front.name), ['Zed']); s.pick([]); assert.deepEqual(s.top(1), ['Zed'])
  const e = match(t, ['Plain'], ['Next'], ['Watch Post']); e.lay('Watch Post'); e.use(); assert.ok(!e.q())
})

test('either deck worded with on or in and any order you like', t => {
  const a = match(t, ['Plain'], ['Next'], ['Deck Eye']); a.add(['Wet', 'Zed'], 0); a.play('Deck Eye'); a.say('Your deck')
  assert.deepEqual(a.q()!.cards!.map(c => c.front.name), ['Zed', 'Wet']); a.pick(['Wet']); assert.ok(!a.q()); assert.deepEqual(a.top(2), ['Wet', 'Zed'])
  const b = match(t, ['Plain'], ['Next'], ['Deck Hand']); b.add(['Wet', 'Zed', 'Seed'], 1); b.play('Deck Hand'); b.say("Your opponent's deck")
  assert.deepEqual(b.q()!.cards!.map(c => c.front.name), ['Seed', 'Zed', 'Wet']); b.pick(['Seed']); b.pick(['Wet']); assert.ok(!b.q()); assert.deepEqual(b.top(3, 1), ['Seed', 'Wet', 'Zed'])
})

test('a card of the discard pile goes on top of the deck on heads', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Plain'], ['Next'], ['Bring Back']); g.room.game.coin = () => heads; g.add(['Zed', 'Wet'], 0, g.room.game.rules.discard!); g.play('Bring Back')
    if (heads) { assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Wet', 'Zed']); g.pick(['Wet']); assert.deepEqual(g.top(1), ['Wet']) } else { assert.ok(!g.q()); assert.deepEqual(g.top(1), []) }
    assert.ok(g.pile(g.room.game.rules.discard!, 0).includes('Bring Back'))
  }
})
