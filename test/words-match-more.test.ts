import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '400', Type: 'Fire', Text, ...more })
const CAPSULE = 'Future Booster Energy Capsule'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Big: mon('[C] Smash: 200 damage.'),
  'Fire Energy': { Stage: 'Energy' },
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
