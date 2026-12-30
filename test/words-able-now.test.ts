import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[-] Tap: 50 damage.', Stage = 'Basic') => ({ Stage, HP: '300', Type: 'Fire', Text })
const cards = {
  Scout: mon("Ability: Focus. Attacks used by this Pokemon do 10 more damage to your opponent's Active Pokemon that has an Ability (before applying Weakness and Resistance). | [-] Tap: 50 damage."),
  Counter: mon("[-] Tally: 50x damage. This attack does 50 damage for each of your opponent's Pokemon in play that has an Ability."),
  Wall: mon("Ability: Stance. Prevent all damage done to this Pokemon by attacks from your opponent's Pokemon that have an Ability."),
  'Glow V': mon('Ability: Beam. Once during your turn, you may draw a card. | [-] Tap: 50 damage.', 'Basic (V)'),
  Glow: mon('Ability: Beam. Once during your turn, you may draw a card. | [-] Tap: 50 damage.'),
  Hush: mon("Ability: Fetters. Basic Pokemon V in play (both yours and your opponent's) have no Abilities."),
  Plain: mon(),
  Mask: { Stage: 'Trainer - Pokemon Tool', Text: "If the Pokemon this card is attached to has no Abilities, it takes 20 less damage from attacks from your opponent's Pokemon (after applying Weakness and Resistance)." }
}

test('a damage bonus against an Ability ends while that Ability is taken away', t => {
  for (const [ally, defender, damage] of [['Plain', 'Glow V', 60], ['Hush', 'Glow V', 50], ['Hush', 'Glow', 60]] as const) {
    const g = match(t, cards, ['Scout', ally], [defender])
    g.hit()
    assert.equal(g.harm(defender), damage)
  }
})

test('only Pokémon that still have an Ability are counted', t => {
  for (const [ally, damage] of [['Plain', 100], ['Hush', 50]] as const) {
    const g = match(t, cards, ['Counter', ally], ['Plain', 'Glow V', 'Glow'])
    g.hit()
    assert.equal(g.harm('Plain'), damage)
  }
})

test('protection from Pokémon with an Ability lets through one that lost it', t => {
  for (const [ally, damage] of [['Plain', 0], ['Hush', 50]] as const) {
    const g = match(t, cards, ['Glow V', ally], ['Wall'])
    g.hit()
    assert.equal(g.harm('Wall'), damage)
  }
})

test('a Tool for Pokémon without Abilities also helps one that lost its own', t => {
  for (const [ally, damage] of [['Plain', 50], ['Hush', 30]] as const) {
    const g = match(t, cards, ['Plain', ally], ['Glow V'], { b: ['Mask'] })
    g.hit()
    assert.equal(g.harm('Glow V'), damage)
  }
})
