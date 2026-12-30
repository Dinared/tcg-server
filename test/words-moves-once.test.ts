import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const swap = { Stage: 'Trainer - Item', Text: 'Switch your Active Pokemon with 1 of your Benched Pokemon.' }
const CARDS = { Plain: mon(), Filler: mon(), Swap: swap, Riser: mon('Ability: Rise. Once during your turn, when this Pokemon moves from your Bench to the Active Spot, you may draw a card. | [C] Tap: 10 damage.') }

test('an ability for moving up works once in a turn, however often its Pokemon moves', t => {
  const g = match(t, CARDS, ['Plain', 'Riser'], ['Plain'], {}, ['Swap', 'Swap', 'Swap'])
  g.room.game.add(0, Array.from({ length: 6 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: CARDS.Filler })), 'Deck', 'x')
  const held = () => g.a.hand().filter(c => c.front.name === 'Filler').length
  for (const [at, cards] of [['Riser', 1], ['Plain', 1], ['Riser', 1]] as const) {
    g.put(g.a, 'Swap', 1.32, -0.72, true); while (g.q()) if (g.q()!.cards) g.pick(at); else g.answer(g.a)
    assert.equal(g.slot(at), 'active'); assert.equal(held(), cards)
  }
})

test('only what says so is limited', () => {
  const use = (text: string) => (readPokemon({ name: 'Riser', hp: '200', text: `Ability: Rise. ${text}` })[0] as { use?: string }).use
  assert.equal(use('Once during your turn, when this Pokemon moves from your Bench to the Active Spot, you may draw a card.'), 'once')
  assert.equal(use('When this Pokemon is switched or retreats to your Bench, draw a card.'), undefined)
})
