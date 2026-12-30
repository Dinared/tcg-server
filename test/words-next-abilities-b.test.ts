import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (text: string, more = {}) => mon(`Ability: Gift. ${text} | [C] Tap: 10 damage.`, more)
const SUN = "Poke-Body: Sun. Each of your [G] Pokemon's and [R] Pokemon's attacks does 10 more damage to the Defending Pokemon (before applying Weakness and Resistance). | [C] Tap: 10 damage."
const cards = {
  Plain: mon(), Burn: mon('[C] Burn: 20 damage.'), Splash: mon('[C] Splash: 20 damage.', { Type: 'Water' }), Leaf: mon('[C] Leaf: 20 damage.', { Type: 'Grass' }),
  Sun: mon(SUN), Draw: able('Once during your turn, when this Pokemon moves from your Bench to the Active Spot, you may draw a card.'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}

test('two types of Pokémon get the bonus, and no other type does', t => {
  const [line] = readPokemon({ name: 'Sun', hp: '200', text: SUN })
  assert.equal(line.kind, 'ability')
  for (const [attack, energy, damage] of [['Burn', 'Fire Energy', 30], ['Leaf', 'Fire Energy', 30], ['Splash', 'Water Energy', 20]] as const) {
    const g = match(t, cards, [attack, 'Sun'], ['Plain'], { a: [energy] })
    g.hit()
    assert.equal(g.harm('Plain'), damage, `${attack} with ${energy}`)
  }
})

test('the attack bonus of a Fire Pokémon needs its Pokémon in play', t => {
  const g = match(t, cards, ['Burn'], ['Plain'], { a: ['Fire Energy'] })
  g.hit()
  assert.equal(g.harm('Plain'), 20)
})

test('a Pokémon that moves from the Bench to the Active Spot may use its once-per-turn ability', t => {
  const [line] = readPokemon({ name: 'Draw', hp: '200', text: 'Ability: Gift. Once during your turn, when this Pokemon moves from your Bench to the Active Spot, you may draw a card. | [C] Tap: 10 damage.' })
  assert.equal(line.kind, 'ability')
  assert.equal((line as { use?: string }).use, 'once')
})

test('the once-per-turn ability is offered when it moves up, and the draw is done', t => {
  const g = match(t, cards, ['Plain', 'Draw'], ['Plain'])
  g.room.game.add(0, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Plain })), 'Deck', 'x')
  const before = g.a.hand().length
  g.a.do({ do: 'retreat' })
  for (let i = 0; i < 4 && g.q(); i++) g.answer(g.a)
  assert.equal(g.a.hand().length, before + 1)
})

const GLARE = "Ability: Glare. As long as this Pokemon is in the Active Spot, your opponent can't play any Pokemon that has an Ability from their hand, except for Rocket Crew's Pokemon. | [C] Tap: 10 damage."
const more = { ...cards, Glare: mon(GLARE), Abler: mon('Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.'), "Rocket Crew's Zap": mon('Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.') }

test('a Pokémon with an Ability cannot be played from the hand, except for the excepted group', t => {
  const g = match(t, more, ['Plain'], ['Glare'], {}, ['Abler'])
  g.put(g.a, 'Abler', 1.32, -0.72, true)
  assert.match(g.said()!, /Glare keeps you from playing Abler/)
  assert.ok(g.a.hand().some(c => c.front.name === 'Abler'))
  const h = match(t, more, ['Plain'], ['Glare'], {}, ["Rocket Crew's Zap"])
  h.put(h.a, "Rocket Crew's Zap", 1.32, -0.72, true)
  assert.ok(!h.a.hand().some(c => c.front.name === "Rocket Crew's Zap"))
})
