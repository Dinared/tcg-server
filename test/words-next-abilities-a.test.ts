import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'

const one = (text: string) => {
  const read = readPokemon({ name: 'Testmon', hp: '60', text })
  assert.equal(read.length, 2)
  return read[0]
}

test('a Poke-Body can be used even when it is Asleep or Paralyzed, in the same words as the other forms', () => {
  const read = one('Poke-Body: Fast Feet. This Pokemon can retreat even when it is Asleep or Paralyzed. | [C] Tap: 50 damage.')
  assert.deepEqual(read, { kind: 'ability', label: 'Poke-Body', name: 'Fast Feet', always: { rule: 'moves anyway', on: { who: 'this' }, what: 'retreat' } })
  assert.deepEqual(one('Poke-Body: Fast Feet. This Pokemon can retreat even if it\'s Asleep or Paralyzed. | [C] Tap: 50 damage.'), read)
})

test('an Active Pokemon condition is read for a Poke-Power that is used from the Bench', () => {
  const read = one('Poke-Power: Head Trip. Once during your turn (before your attack), if this Pokemon is on your Bench, you may use this power. One of your Active Pokemon is now Confused. | [C] Tap: 50 damage.')
  assert.equal(read.kind, 'ability')
  if (read.kind === 'ability') {
    assert.deepEqual(read.needs, { on: { who: 'this' }, at: 'bench' })
    assert.deepEqual(read.steps, [{ do: 'may', steps: [{ do: 'condition', which: ['confused'], on: { side: 'you', at: 'active' } }] }])
  }
})
