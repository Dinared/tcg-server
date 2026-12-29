import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND, TABLE } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '400', Type: 'Fire', Text, ...more })
const HALF = (name: string, does: string) => ({ Stage: 'Trainer - Stadium', Text: `You cannot play this card by itself. You must combine 2 different ${name} from your hand to play as 1 Stadium card. | ${does}` })
const CAPSULE = 'Future Booster Energy Capsule', DOUBLE = "Whenever a Pokemon (yours or your opponent's) is healed, double the amount of damage healed."
const [A, B, C] = ['Twin Core (ABC-1)', 'Twin Core (ABC-2)', 'Pair Hall (ABC-2)']
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Big: mon('[C] Smash: 200 damage.'), Mender: mon('[C] Mend: Heal 20 damage from this Pokemon.'), Returner: { Stage: 'Trainer - Item', Text: "Return any Stadium card in play to its player's hand!" }, Field: { Stage: 'Trainer - Stadium', Text: 'A field.' },
  [A]: HALF('Twin Core', DOUBLE), [B]: HALF('Twin Core', DOUBLE), [C]: HALF('Pair Hall', DOUBLE), 'Fire Energy': { Stage: 'Energy' },
  Roller: mon(`[C] Roll: 150 damage. After doing damage, you may discard all ${CAPSULE}s from this Pokemon. If you do, during your opponent's next turn, this Pokemon takes 150 less damage from attacks (after applying Weakness and Resistance).`, { Stage: 'Basic (Future)' }),
  [CAPSULE]: { Stage: 'Trainer - Pokemon Tool (Future)', Text: "The Future Pokemon this card is attached to has no Retreat Cost, and the attacks it uses do 20 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance)." },
  Seed: mon(), Scorch: mon('[C] Scorch: Your opponent discards a card from their hand. If this Pokemon evolved from Seed during this turn, your opponent discards 2 more cards.', { Stage: 'Stage 1 - Seed' }),
}
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy', ...on.a ?? []], b: ['Fire Energy', ...on.b ?? []] }, hand), { game } = g.room, zone = game.rules.zones.find(z => z.label === 'Stadium')!.key
  const names = (l: { print: number }[]) => l.map(c => g.data.prints[c.print].name).toSorted(), pile = (z: string, seat = 0) => names(g.data.seats[seat].piles[z])
  const id = (n: string) => g.a.hand().find(c => c.front.name === n)!.id
  const play = (...n: string[]) => g.a.do({ do: 'pile', ids: n.map(id), zone, at: 'top', old: 'Discard' })
  const choose = (v: typeof g.a, port: string, label?: string) => { const q = g.q(v); assert.ok(q, `nothing to answer with ${port}`); const c = q.choices.find(o => o.port === port && (!label || o.label.startsWith(label))); assert.ok(c); v.do({ do: 'answer', step: q.step, port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  const strike = (v: typeof g.a, name: string) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); choose(v, 'attack', name) }
  return { ...g, zone, id, play, choose, strike, ground: () => names(g.data.shared[zone]), hand: (seat = 0) => pile(HAND, seat), gone: (seat = 0) => pile('Discard', seat), names }
}

test('half a Stadium is not played alone, with its double, or with half of another one', t => {
  for (const hand of [[A], [A, A], [A, C]]) { const g = match(t, ['Plain'], ['Next'], hand); g.play(A); assert.deepEqual(g.ground(), []); assert.equal(g.hand().length, hand.length); assert.match(g.said() ?? '', /other half/) }
})
test('both halves of a Stadium are played as one card, whichever is played', t => {
  for (const played of [[A], [B], [A, B], [B, A]]) {
    const g = match(t, ['Plain'], ['Next'], [A, B, 'Field']); g.play(...played); assert.deepEqual(g.ground(), [A, B]); assert.deepEqual(g.hand(), ['Field'])
    g.a.do({ do: 'ability', id: g.data.shared[g.zone].at(-1)!.id }); assert.ok(!g.q(), 'there is nothing to use')
    g.data.played = {}; g.play('Field'); assert.deepEqual(g.ground(), ['Field']); assert.deepEqual(g.gone(), [A, B], 'they are discarded together')
  }
})
test('both halves of a Stadium leave play together, by whatever takes one of them', t => {
  const lay = () => { const g = match(t, ['Plain'], ['Next'], [A, B, 'Returner']); g.play(A); return g }
  const back = lay(); back.put(back.a, 'Returner', 1.32, -0.72, true); assert.deepEqual(back.ground(), []); assert.deepEqual(back.hand(), [A, B])
  const one = lay(); one.a.do({ do: 'transfer', from: one.zone, to: 'Discard', pick: 'top', at: 'top', up: true, n: 1 }); assert.deepEqual(one.ground(), []); assert.deepEqual(one.gone(), [A, B])
  for (const i of [0, 1]) { const g = lay(); g.a.do({ do: 'pile', ids: [g.data.shared[g.zone][i].id], zone: 'Discard', at: 'top' }); assert.deepEqual(g.ground(), []); assert.deepEqual(g.gone(), [A, B]) }
  for (const i of [0, 1]) {
    const g = lay(); g.a.do({ do: 'place', moves: [{ id: g.data.shared[g.zone][i].id, x: 1.32, z: 0.5 }], up: true }); assert.deepEqual(g.ground(), []); const l = g.data.table.filter(c => [A, B].includes(g.data.prints[c.print].name)); assert.equal(l.length, 2); assert.equal(l.filter(c => c.under && c.zone === TABLE).length, 1)
    g.a.do({ do: 'pile', ids: [l.find(c => !c.on)!.id], zone: g.zone, at: 'top' }); assert.deepEqual(g.ground(), [A, B], 'and they come back together'); assert.equal(g.data.shared[g.zone].filter(c => c.under).length, 1)
  }
})
test('what a Stadium of two halves does only counts once', t => {
  const g = match(t, ['Mender'], ['Next'], [A, B]); g.card('Mender').counters.white = 10; g.play(A); g.strike(g.a, 'Mend'); assert.equal(g.harm('Mender', 0), 60)
})
test('Tools with a name are discarded after the damage, for less damage in the next turn', t => {
  for (const [tools, port, dealt, taken] of [[1, 'yes', 170, 50], [1, 'no', 170, 200], [0, 'yes', 150, 200]] as const) {
    const g = match(t, ['Roller'], ['Big'], [], { a: Array<string>(tools).fill(CAPSULE) }); g.strike(g.a, 'Roll'); assert.equal(g.harm('Big'), dealt, 'the Tool still counts'); g.choose(g.a, port)
    assert.equal(g.gone().includes(CAPSULE), tools > 0 && port === 'yes'); g.strike(g.b, 'Smash'); assert.equal(g.harm('Roller', 0), taken)
  }
})
test('the opponent discards more cards if the attacker evolved this turn', t => {
  for (const [grew, had, left] of [[true, 5, 2], [false, 5, 4], [true, 2, 0], [true, 0, 0]] as const) {
    const g = match(t, [grew ? 'Seed' : 'Scorch'], ['Next'], grew ? ['Scorch'] : []); if (grew) { g.card('Seed').since = 1; g.a.do({ do: 'evolve', id: g.id('Scorch'), on: g.card('Seed').id }) }
    g.room.game.add(1, Array.from({ length: had }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), HAND, 'x'); g.strike(g.a, 'Scorch')
    for (let q = g.q(g.b); q?.cards; q = g.q(g.b)) g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok).slice(0, q.least).map(c => c.id) })
    assert.equal(g.hand(1).length, left); assert.ok(!g.q())
  }
})
