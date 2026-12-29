import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match } from './duel.ts'

const rainbow = (when: string) => ({ Stage: 'Energy - Special', Text: `Double Rainbow Energy can be attached only to an Evolved Pokemon (excluding Pokemon-ex). While in play, Double Rainbow Energy provides every type of Energy but provides 2 Energy at a time. (Doesn't count as a basic Energy when not in play and has no effect other than providing Energy.) Damage done to your opponent's Pokemon by the Pokemon Double Rainbow Energy is attached to is reduced by 10 (${when} applying Weakness and Resistance). When the Pokemon Double Rainbow Energy is attached to is no longer an Evolved Pokemon, discard Double Rainbow Energy.` })
const cards = (when: string): Record<string, Record<string, string>> => ({ Grown: { Stage: 'Stage 1 - Small', HP: '100', Type: 'Fire', Text: '[C][C] Tap: 50 damage.' }, Foe: { Stage: 'Basic', HP: '200', Type: 'Grass', Weakness: 'Fire x2', Text: '[C] Tap: 50 damage.' }, 'Double Rainbow Energy': rainbow(when) })

test('Double Rainbow Energy takes its 10 off after Weakness, as printed', t => {
  const does = (when: string) => { const g = match(t, cards(when), ['Grown'], ['Foe'], { a: ['Double Rainbow Energy'] }); g.hit(); return g.harm('Foe') }
  assert.equal(does('after'), 90); assert.equal(does('before'), 80)
})
test('"1 of the Defending Pokemon" is discarded like "the Defending Pokemon"', () => {
  const read = (whom: string) => readPokemon({ name: 'Walrein (AAA)', hp: '130', text: `Poke-Power: Freeze-up. Once during your turn, when you play Walrein from your hand to evolve 1 of your Pokemon, you may flip 2 coins. If both are heads, discard ${whom} and all cards attached to it. (This doesn't count as a Knocked Out Pokemon.)` })
  assert.equal(read('1 of the Defending Pokemon')[0].kind, 'ability'); assert.deepEqual(read('1 of the Defending Pokemon'), read('the Defending Pokemon'))
})
