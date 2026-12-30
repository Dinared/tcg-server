import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', Type = 'Grass', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type, Text, ...more })
const energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const COAT = 'Poke-Body: Verdant Coat. All Energy cards that provide only [C] Energy attached to your [G] Pokemon provide [G] Energy instead.'

const CARDS: Record<string, Record<string, string>> = {
  Sprout: mon(`[G][G] Vine Lash: 20 damage. | ${COAT}`), Plain: mon('[G][G] Vine Lash: 20 damage.'), Wet: mon(`[G][G] Vine Lash: 20 damage. | ${COAT}`, 'Water'),
  Ally: mon(undefined, 'Water'), Target: mon(undefined, 'Water'),
  'Twin Energy': energy('This card provides [C][C] Energy.'),
  'Fire Energy': { Stage: 'Energy' },
}

/** Ann's Active uses the Vine Lash attack, which needs two [G] Energy. */
function lash(t: TestContext, who: string, energy: string[]) {
  const g = match(t, CARDS, [who, 'Ally'], ['Target'], { a: energy })
  g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
  return g
}

test('a [G] Pokémon with the coat: Twin Energy pays [G][G] and gives two [G]', t => {
  assert.equal(lash(t, 'Sprout', ['Twin Energy']).harm('Target', 1), 20, 'the two colorless become two Grass')
})

test('without the coat the same Twin Energy does not pay [G][G]', t => {
  assert.equal(lash(t, 'Plain', ['Twin Energy']).harm('Target', 1), 0)
})

test('the coat changes only Energy that gives nothing but [C]: a Fire Energy stays Fire', t => {
  assert.equal(lash(t, 'Sprout', ['Fire Energy']).harm('Target', 1), 0, 'one Fire Energy is one unit, not enough, and not Grass')
})

test('the coat works only on a [G] Pokémon', t => {
  assert.equal(lash(t, 'Wet', ['Twin Energy']).harm('Target', 1), 0, 'a Water Pokémon is not [G], so the Energy stays colorless')
})
