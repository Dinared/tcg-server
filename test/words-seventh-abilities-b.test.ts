import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), FoeCard: mon(), FoeCard2: mon(), Helper: mon(),
  Flarefox: mon(undefined, { Type: 'Fire' }),
  Emberfox: mon("Poke-Power: Kindling. Once during your turn (before your attack), you may remove 4 damage counters from Emberfox and discard Emberfox from Flarefox. If you do, search your deck for Emberfox or Emberfox ex and put it onto Flarefox (this counts as evolving Flarefox). Shuffle your deck afterward. | [C] Tap: 10 damage.", { Stage: 'Stage 1 - Flarefox', Type: 'Fire' }),
  'Emberfox ex': mon(undefined, { Stage: 'Stage 1 - Flarefox', Type: 'Fire', HP: '100' }),
  'Umbral Star': mon("Poke-Power: Dark Wave. Once during your turn, when you put Umbral {star} from your hand onto your Bench, you may choose 1 card from your opponent's hand without looking and discard it. | [D] Nudge: 10 damage.", { Type: 'Darkness' }),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const view = (seat: number): Viewer => (seat === 0 ? g.a : g.b)
  const piles = (seat: number) => g.data.seats[seat].piles
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const held = (n: string, seat = 0) => piles(seat)[HAND].find(c => game.data.prints[c.print].name === n)!.id
  const evolve = (from: string, to: string, seat = 0) => { const c = g.card(from, seat)!; delete (c as unknown as { since?: number }).since; view(seat).do({ do: 'evolve', id: held(to, seat), on: c.id }) }
  const names = (seat: number, zone: string) => piles(seat)[zone].map(c => game.data.prints[c.print].name)
  const place = (name: string, x: number = BENCH[0], z: number = BENCH[1]) => view(0).do({ do: 'place', moves: [{ id: held(name), ...toTable(seats(2)[0], x, z) }], up: true })
  const use = (name: string) => view(0).do({ do: 'ability', id: g.card(name)!.id })
  return { ...g, game, rules, view, piles, give, held, evolve, names, place, use }
}
type G = ReturnType<typeof match>
/** Answers the power question with one of these ports. */
const answerPort = (g: G, seat: number, port: string) => {
  const v = g.view(seat), q = g.q(v)!
  const c = q.choices!.find(c => c.port === port)!
  v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  return q
}
/** Picks the offered card with this name. */
const answerPick = (g: G, seat: number, name: string) => {
  const v = g.view(seat), q = g.q(v)!
  const c = q.cards!.find(c => c.front.name === name && c.ok)!
  v.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] })
  return q
}

test('the power removes damage counters, discards this Pokemon from the one beneath it, and evolves the base again from the deck', t => {
  const g = match(t, ['Flarefox', 'Helper'], ['Plain'], {}, ['Emberfox'])
  g.give(['Emberfox ex'])
  g.evolve('Flarefox', 'Emberfox')
  g.card('Emberfox')!.counters.white = 4
  assert.equal(g.card('Emberfox')!.counters.white, 4)
  g.use('Emberfox')
  answerPort(g, 0, 'power')
  answerPick(g, 0, 'Emberfox ex')
  assert.ok(g.card('Emberfox ex'), 'the base evolved into the ex from the deck')
  assert.ok(g.names(0, g.rules.discard!).includes('Emberfox'), 'the card above the base was discarded')
  assert.equal(g.card('Emberfox ex')!.counters.white ?? 0, 0, 'the damage counters were removed first')
  assert.ok(g.card('Flarefox'), 'the base is still under the new Pokemon')
})

test('the power may find this Pokemon again from the deck instead of its ex', t => {
  const g = match(t, ['Flarefox', 'Helper'], ['Plain'], {}, ['Emberfox'])
  g.give(['Emberfox'])
  g.evolve('Flarefox', 'Emberfox')
  g.card('Emberfox')!.counters.white = 4
  g.use('Emberfox')
  answerPort(g, 0, 'power')
  answerPick(g, 0, 'Emberfox')
  assert.ok(g.card('Emberfox'), 'the base is this Pokemon again')
  assert.ok(!g.names(0, g.rules.deck!).includes('Emberfox'), 'the searched card left the deck')
})

test('declining the power leaves the Pokemon and its damage counters as they are', t => {
  const g = match(t, ['Flarefox', 'Helper'], ['Plain'], {}, ['Emberfox'])
  g.give(['Emberfox ex'])
  g.evolve('Flarefox', 'Emberfox')
  g.card('Emberfox')!.counters.white = 4
  g.use('Emberfox')
  answerPort(g, 0, 'no')
  assert.ok(g.card('Emberfox'), 'still in play')
  assert.equal(g.card('Emberfox')!.counters.white, 4, 'the damage counters stay')
  assert.equal(g.card('Emberfox ex'), undefined, 'nothing was evolved')
  assert.ok(g.names(0, g.rules.deck!).includes('Emberfox ex'))
})

test('the power is not offered without a card beneath it, and the damage counters stay', t => {
  const g = match(t, ['Emberfox', 'Helper'], ['Plain'])
  g.card('Emberfox')!.counters.white = 4
  g.use('Emberfox')
  assert.ok(!g.q(g.a)?.choices?.some(c => c.port === 'power'), 'nothing is asked')
  assert.match(g.notices(g.a).at(-1)!, /can't be used now/)
  assert.ok(g.card('Emberfox'), 'it stays in play')
  assert.equal(g.card('Emberfox')!.counters.white, 4, 'the damage counters stay')
})

test('the power is not offered with 0 or 3 damage counters, even with a card beneath it', t => {
  for (const n of [0, 3]) {
    const g = match(t, ['Flarefox', 'Helper'], ['Plain'], {}, ['Emberfox'])
    g.give(['Emberfox ex'])
    g.evolve('Flarefox', 'Emberfox')
    if (n) g.card('Emberfox')!.counters.white = n
    g.use('Emberfox')
    assert.ok(!g.q(g.a)?.choices?.some(c => c.port === 'power'), `${n} counters: nothing is asked`)
    assert.match(g.notices(g.a).at(-1)!, /can't be used now/)
    assert.equal(g.card('Emberfox')!.counters.white ?? 0, n, `${n} counters: the damage counters stay`)
    assert.ok(g.card('Flarefox'), `${n} counters: the base stays`)
  }
})

test('the power is usable with 5 damage counters and leaves 1 of them', t => {
  const g = match(t, ['Flarefox', 'Helper'], ['Plain'], {}, ['Emberfox'])
  g.give(['Emberfox ex'])
  g.evolve('Flarefox', 'Emberfox')
  g.card('Emberfox')!.counters.white = 5
  g.use('Emberfox')
  answerPort(g, 0, 'power')
  answerPick(g, 0, 'Emberfox ex')
  assert.ok(g.card('Emberfox ex'), 'the base evolved into the ex from the deck')
  assert.equal(g.card('Emberfox ex')!.counters.white, 1, 'only 4 of the 5 damage counters were removed')
})

test('a Pokemon found by the power is a new card and may use its own power in the same turn', t => {
  const g = match(t, ['Flarefox', 'Helper'], ['Plain'], {}, ['Emberfox'])
  g.give(['Emberfox', 'Emberfox'])
  g.evolve('Flarefox', 'Emberfox')
  g.card('Emberfox')!.counters.white = 4
  const first = g.card('Emberfox')!.id
  g.use('Emberfox')
  answerPort(g, 0, 'power')
  answerPick(g, 0, 'Emberfox')
  assert.ok(g.card('Emberfox'), 'the base is an Emberfox again')
  assert.notEqual(g.card('Emberfox')!.id, first, 'the Emberfox that was found is another card, so it can use the power again')
  g.card('Emberfox')!.counters.white = 4
  g.use('Emberfox')
  answerPort(g, 0, 'power')
  answerPick(g, 0, 'Emberfox')
  assert.equal(g.names(0, g.rules.discard!).filter(n => n === 'Emberfox').length, 2, 'both Emberfox were discarded from Flarefox in turn')
  assert.ok(g.card('Emberfox'), 'the base is an Emberfox again')
})

test('putting the Prism Star Pokemon from the hand onto the Bench asks its owner to discard a card of the opponent without looking', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Umbral Star'])
  g.give(['FoeCard', 'FoeCard2'], 1, HAND)
  const before = g.piles(1)[HAND].length
  g.place('Umbral Star')
  const q = g.q(g.a); assert.ok(q?.choices?.some(c => c.port === 'yes'), 'its owner is asked')
  answerPort(g, 0, 'yes')
  assert.equal(g.piles(1)[HAND].length, before - 1, 'one card of the opponent was discarded')
  assert.equal(g.names(1, g.rules.discard!).length, 1)
  assert.ok(!g.q(g.b), 'the opponent is not asked')
})

test('declining leaves the hand of the opponent alone', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Umbral Star'])
  g.give(['FoeCard'], 1, HAND)
  const before = g.piles(1)[HAND].length
  g.place('Umbral Star')
  answerPort(g, 0, 'no')
  assert.equal(g.piles(1)[HAND].length, before)
  assert.equal(g.names(1, g.rules.discard!).length, 0)
})

test('the power is not offered when the Prism Star Pokemon does not come from the hand onto the Bench', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Umbral Star'])
  g.place('Umbral Star', 0, -0.72)
  assert.ok(!g.q(g.a), 'put onto the Active Spot, the power is not used')
})
