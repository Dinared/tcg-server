import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { planned } from '../plugins/pokemon/play.ts'
import { readAttacks, readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text: string) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon('[C] Boop: 10 damage.'), Normal: mon('[C] Boop: 30 damage.'), Bare: mon('[C] Boop: 40'),
  Cut: mon('[C] Boop: 20 damag'), Dam: mon('[C] Boop: 60 dam'), Colon: mon('[C]: Boop: 50 damage.'),
  Tail: mon('[C] Boop: 30 damage. This Pokemon also does 10 damage to itsel'), 'Fire Energy': { Stage: 'Energy' },
}
const read = (Text: string) => readPokemon({ name: 'Odd', text: Text, hp: '100' })
const attack = (Text: string) => {
  const [a] = readAttacks({ name: 'Odd', text: Text, hp: '100' }); assert.equal(a.line.kind, 'attack', Text)
  return a
}

const match = (t: TestContext, ann: string) => {
  const g = duel(t, CARDS, [ann], ['Plain'], { a: ['Fire Energy'] }), { game } = g.room; let flips = 0; game.coin = () => flips++ > 0
  const rest = () => { for (let i = 0; g.q(); i++) { assert.ok(i < 9, g.q()!.hint); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const does = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); rest(); return g }
  return { ...g, does }
}

test('a bare number after an attack name is its damage', () => {
  for (const [text, cost, n] of [
    ['[C] Boop: 30 damage.', ['C'], 30], ['[C] Boop: 40', ['C'], 40], ['[C] Boop: 45.', ['C'], 45],
    ['[C]: Boop: 50 damage.', ['C'], 50], ['[D][C][C]: Boop: 50 damage.', ['D', 'C', 'C'], 50],
  ] as const) {
    const a = attack(text)
    assert.deepEqual([a.name, a.cost, a.damage, a.line.kind === 'attack' ? a.line.steps : null], ['Boop', [...cost], { n }, []] , text)
    assert.deepEqual(planned(a), { steps: [{ do: 'hit' }], whole: true }, text)
  }
})

test('only cut-off last words with one possible meaning are read', () => {
  const cases: [string, unknown][] = [
    ['[C] Boop: 20 damag', { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 20 }, steps: [] }],
    ['[C] Boop: 60 dam', { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 60 }, steps: [] }],
    ['[C] Boop: 30 damage. This Pokemon also does 10 damage to itsel', { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 30 }, steps: [{ do: 'damage', n: 10, to: { who: 'this' } }] }],
    ['[C] Boop: 10 damage. Shuffle your dec', { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 10 }, steps: [{ do: 'shuffle', who: 'you' }] }],
    ["[C] Boop: 10 damage. Your opponent's Active Pokemon is now Aslee", { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 10 }, steps: [{ do: 'condition', which: ['asleep'], on: { side: 'opponent', at: 'active' } }] }],
    ["[C] Boop: 10 damage. Switch out your opponent's Active Pokemon to the Bench. (Your opponent chooses the new Active Pokemon", { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 10 }, steps: [{ do: 'switch', who: 'opponent', by: 'opponent' }] }],
    ["[C] Boop: 10 damage. During your opponent's next turn, this Pokemon takes 10 less damage from attacks (after applying Weakness and Resi", { kind: 'attack', name: 'Boop', cost: ['C'], damage: { n: 10 }, steps: [{ do: 'lasting', until: "opponent's next turn", effect: { rule: 'takes less', on: { who: 'this' }, n: 10 } }] }],
  ]
  for (const [text, want] of cases) assert.deepEqual(read(text), [want], text)
  const unsure = read("[C] Boop: 10 damage. Your opponent's Active Pokemon is now Burned, Confused, and P")[0]
  assert.equal(unsure.kind, 'manual', 'P could still be Paralyzed or Poisoned')
})

test('damage from bare, cut-off and colon attacks is applied', t => {
  for (const [card, harm, self] of [['Normal', 30, 0], ['Bare', 40, 0], ['Cut', 20, 0], ['Dam', 60, 0], ['Colon', 50, 0], ['Tail', 30, 10]] as const) {
    const g = match(t, card).does()
    assert.equal(g.harm('Plain'), harm, card); assert.equal(g.harm(card, 0), self, card)
  }
})
