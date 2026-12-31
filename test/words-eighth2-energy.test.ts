import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '150', Type: 'Fire', Text, ...more })
const special = (Text: string) => ({ Stage: 'Energy - Special', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Blaze: mon('[R][W] Mix: 20 damage. | [R][R] Pair: 20 damage. | [W][W] Wash: 20 damage. | [G] Leaf: 20 damage. | [C] Tap: 10 damage.', { Type: 'Water' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' },
  'Mosaic Shard': special('Mosaic Shard provides 1 Energy of all types (colors) of Basic Energy cards attached to the Pokemon Mosaic Shard is attached to. If there are no basic Energy cards attached to the Pokemon Mosaic Shard is attached to, Mosaic Shard provides [C] Energy.'),
  'Delta Pal': mon('[M] Metal Tap: 20 damage. | [R] Fire Tap: 20 damage. | [R][M] Both: 20 damage. | [M][M] Twin Metal: 20 damage.', { Stage: 'Basic (Delta)', Type: 'Water' }),
  'Delta Spire': stadium("Each player's basic Energy cards attached to Pokemon that has Delta on its card are both their usual Energy type and [M] type but provide only 1 Energy at a time. (Has no effect other than providing Energy.)"),
  'Glow Energy': special('Glow Energy provides [R] Energy.'),
  'Metal Tag': mon('[M] Metal Tap: 20 damage. | [R] Fire Tap: 20 damage.'),
}

type Game = ReturnType<typeof duel>
const attackLabels = (g: Game) => {
  g.a.do({ do: 'attack' }); const q = g.q(g.a)
  return q?.choices?.filter(c => c.port === 'attack').map(c => c.label) ?? []
}

test('Energy that copies the types of basic Energy on its Pokemon gives one Energy of those types, and Colorless when there are none', t => {
  const none = attackLabels(duel(t, CARDS, ['Blaze'], ['Plain'], { a: ['Mosaic Shard'] }))
  assert.ok(none.some(l => /Tap/.test(l)), 'one Colorless Energy is enough for Tap')
  assert.ok(!none.some(l => /Leaf/.test(l)), 'it is not Grass')

  const fire = duel(t, CARDS, ['Blaze'], ['Plain'], { a: ['Fire Energy', 'Mosaic Shard'] })
  const fireLabels = attackLabels(fire)
  assert.ok(fireLabels.some(l => /Pair/.test(l)), 'Fire and its copy pay two Fire')
  assert.ok(!fireLabels.some(l => /Wash/.test(l)), 'Fire and its copy do not pay two Water')

  const both = attackLabels(duel(t, CARDS, ['Blaze'], ['Plain'], { a: ['Fire Energy', 'Water Energy', 'Mosaic Shard'] }))
  assert.ok(both.some(l => /Mix/.test(l)), 'Fire, Water and their copy can pay Fire and Water')
  assert.ok(both.some(l => /Pair/.test(l)), 'the copy counts as Fire when needed')
  assert.ok(both.some(l => /Wash/.test(l)), 'the copy counts as Water when needed')
  assert.ok(!both.some(l => /Leaf/.test(l)), 'no basic Energy has Grass')
})


test('a Stadium lets basic Energy on a Delta Pokemon count as its own type and Metal, one Energy at a time', t => {
  const metal = attackLabels(duel(t, CARDS, ['Delta Pal'], ['Plain'], { a: ['Fire Energy'] }))
  assert.ok(metal.some(l => /Fire Tap/.test(l)), 'Fire Energy is Fire')
  assert.ok(!metal.some(l => /Metal Tap/.test(l)), 'but not Metal without the Stadium')

  const withSpire = duel(t, CARDS, ['Delta Pal'], ['Plain'], { a: ['Fire Energy'], }, ['Delta Spire'])
  withSpire.lay('Delta Spire')
  const labels = attackLabels(withSpire)
  assert.ok(labels.some(l => /Metal Tap/.test(l)), 'it is Metal as well with the Stadium')
  assert.ok(labels.some(l => /Fire Tap/.test(l)), 'and still Fire')
  assert.ok(!labels.some(l => /Both/.test(l)), 'one Energy card still provides only one at a time')
  assert.ok(!labels.some(l => /Twin Metal/.test(l)), 'it is not two Metal')

  const plain = duel(t, CARDS, ['Metal Tag'], ['Plain'], { a: ['Fire Energy'] }, ['Delta Spire'])
  plain.lay('Delta Spire')
  const plainLabels = attackLabels(plain)
  assert.ok(!plainLabels.some(l => /Metal Tap/.test(l)), 'a Pokemon without Delta gets nothing')
  assert.ok(plainLabels.some(l => /Fire Tap/.test(l)))

  const glow = duel(t, CARDS, ['Delta Pal'], ['Plain'], { a: ['Glow Energy'] }, ['Delta Spire'])
  glow.lay('Delta Spire')
  assert.ok(!attackLabels(glow).some(l => /Metal Tap/.test(l)), 'only basic Energy is changed')
})
