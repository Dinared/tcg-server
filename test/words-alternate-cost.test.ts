import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { doubts, readPokemon } from '../plugins/pokemon/text.ts'
import { match } from './duel.ts'

const mon = (Text = '[-] Tap: 10 damage.', Stage = 'Basic') => ({ Stage, HP: '200', Type: 'Fire', Text })
const attacks = ' | [R][R] Hot-Step: 60 damage. | [R][R] Hop: 10 damage.'
const cards = {
  Spark: mon('Ability: Glow. If you have any Tera Pokemon in play, this Pokemon can use the Hot-Step attack for [P].' + attacks),
  Ash: mon("Ability: Smoke. If your opponent has any cards in their discard pile that have ''Fog'' in the name, this Pokemon can use the Hot-Step attack for [C]." + attacks),
  Gem: mon(undefined, 'Basic (Tera)'), Plain: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }
}

function attempt(t: TestContext, who: string, energy: string[], ally: string, foe: string, discard?: { seat: number; name: string }) {
  const g = match(t, cards, [who, ally], [foe], { a: energy })
  if (discard) {
    const game = g.room.game
    game.add(discard.seat, [{ plugin: 'pokemon', name: discard.name, set: '', faces: ['x'], fields: { Stage: 'Trainer - Item' } }], game.rules.discard!, 'x')
  }
  g.a.do({ do: 'attack' })
  const q = g.q()
  const attacks = q?.choices.filter(c => c.port === 'attack') ?? []
  if (attacks.length) {
    assert.equal(attacks.length, 1)
    assert.match(attacks[0].label, /^Hot-Step/)
    g.answer(g.a)
  }
  return g.harm(foe)
}

test('an alternate cost needs the right ally and the right Energy for that attack only', t => {
  assert.equal(attempt(t, 'Spark', ['Psychic Energy'], 'Gem', 'Plain'), 60)
  assert.equal(attempt(t, 'Spark', ['Psychic Energy'], 'Plain', 'Gem'), 0)
  assert.equal(attempt(t, 'Spark', ['Fire Energy'], 'Gem', 'Plain'), 0)
})

test('the printed cost remains available when the alternate cost cannot be paid', t => {
  const g = match(t, cards, ['Spark', 'Gem'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  g.a.do({ do: 'attack' })
  assert.equal(g.q()?.choices.filter(c => c.port === 'attack').length, 2)
})

test('only a matching name in the opposing discard qualifies for the colorless cost', t => {
  const hit = (seat: number, name: string) => attempt(t, 'Ash', ['Fire Energy'], 'Plain', 'Plain', { seat, name })
  assert.equal(hit(1, 'Thick Fog'), 60)
  assert.equal(hit(0, 'Thick Fog'), 0)
  assert.equal(hit(1, 'Bright Sun'), 0)
  assert.equal(attempt(t, 'Ash', [], 'Plain', 'Plain', { seat: 1, name: 'Thick Fog' }), 0)
})

test('the wording check looks for the actual Energy in the alternate cost', () => {
  const text = cards.Spark.Text.split(' | ')[0]
  const [line] = readPokemon({ name: 'Spark', text: cards.Spark.Text, hp: '200' })
  assert.deepEqual(doubts(text, line), [])
  assert.deepEqual(doubts(text.replace('[P]', '[W]'), line), ['W'])
})
