import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Filler: { Stage: 'Trainer - Item', Text: '' },
  'Dealer Roe': { Stage: 'Trainer - Supporter', Text: 'Each player either draws or discard cards until they have 5 cards in their hand. (Your opponent does this first.)' },
}

test('a Pokemon Tool in the form of an attached card that keeps Energy on a Pokemon with a name reads as cards that stay', () => {
  const [line] = readPokemon({ name: 'Protector', hp: '', text: "Attach Protector to 1 of your Pokemon with Ruby in its name. Energy cards attached to that Pokemon can't be removed by your opponent's attacks or Trainer cards. (This doesn't stop the rest of the attack or Trainer card from working normally.)" })
  assert.equal(line.kind, 'several')
  assert.deepEqual(line.parts[0], { kind: 'only', of: [{ is: 'pokemon', titled: 'Ruby' }] })
  assert.deepEqual(line.parts[1], { kind: 'always', effect: { rule: 'cards stay', on: { who: 'attached' }, of: [{ is: 'energy' }], leave: true, attack: true, from: [{ is: 'trainer' }], foe: true } })
})

test('a stadium that makes Weakness ignored reads as hits through, for one kind on another with a name', () => {
  const [line] = readPokemon({ name: 'Gate', hp: '', text: 'Ignore Weakness when a [W] Pokemon does damage to a Pokemon with Quill in its name.' })
  assert.deepEqual(line, { kind: 'always', effect: { rule: 'hits through', on: { side: 'both', type: 'W' }, what: ['weakness'], to: { side: 'both', titled: 'Quill' } } })
})
