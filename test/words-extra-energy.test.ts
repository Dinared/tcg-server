import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const EXTRA = " (in addition to this attack's cost)"
const hit = (text: string) => `[C] Knock: 10+ damage. If this Pokemon has ${text}${EXTRA}, this attack does 20 more damage.`
const CARDS: Record<string, Record<string, string>> = {
  One: mon(hit('at least 1 extra [R] Energy attached to it')),
  Pair: mon(hit('at least 2 extra [R] Energy attached to it')),
  Two: mon(hit('at least 1 extra [P] Energy and 1 extra [D] Energy attached to it')),
  Shared: mon(hit('at least 2 extra [G] and [F] Energy attached to it')),
  Three: mon(hit('at least 1 extra [R], [W], and [L] Energy attached to it')),
  Mixed: mon(`[R][C] Knock: 10+ damage. If this Pokemon has at least 1 extra [R] Energy and 1 extra [W] Energy attached to it${EXTRA}, this attack does 20 more damage.`),
  Typed: mon(`[R][C] Knock: 10+ damage. If this Pokemon has at least 1 extra [R] Energy attached to it${EXTRA}, this attack does 20 more damage.`),
  Plain: mon(`[C] Knock: 10+ damage. If this Pokemon has at least 2 extra Energy attached${EXTRA}, this attack does 20 more damage.`),
  Note: mon(`[C][C][C][+] Last GX: This attack does 50 damage to each of your opponent's Pokemon. If this Pokemon has at least 2 extra Energy attached to it${EXTRA}, heal all damage from all of your Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) (You can't use more than 1 GX attack in a game.)`),
  'Shuffle-GX': mon(`[C][+] Shuffle Away GX: Shuffle this Pokemon and all cards attached to it into your deck. If this Pokemon has at least 1 extra [R], [W], and [L] Energy attached to it${EXTRA}, this attack does 110 damage to 3 of your opponent's Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) (You can't use more than 1 GX attack in a game.)`),
  Foe: mon(), Rival: mon(), Crag: mon(), Rest: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' },
  'Lightning Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' },
  'Any Energy': { Stage: 'Energy - Special', Text: 'While in play, Any Energy provides every type of Energy but provides only 1 Energy at a time.' },
}
const match = (t: TestContext, name: string, on: string[], bobs: string[] = ['Foe'], bench: string[] = []) => {
  const g = duel(t, CARDS, [name, ...bench], bobs, { a: on })
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  return { ...g, does: (foe = 'Foe') => { go(); assert.ok(!g.q(), g.q()?.text); return g.harm(foe) } }
}

test('one typed extra Energy, and mixed costs', t => {
  assert.equal(match(t, 'One', ['Water Energy', 'Fire Energy']).does(), 30)
  assert.equal(match(t, 'One', ['Fire Energy']).does(), 10, 'the cost uses the only Energy')
  assert.equal(match(t, 'One', ['Water Energy', 'Water Energy']).does(), 10, 'wrong type')
  assert.equal(match(t, 'Pair', ['Fire Energy', 'Fire Energy', 'Fire Energy']).does(), 30)
  assert.equal(match(t, 'Pair', ['Fire Energy', 'Fire Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Pair', ['Fire Energy', 'Fire Energy']).does(), 10, 'insufficient extra Energy')
  assert.equal(match(t, 'Typed', ['Fire Energy', 'Fire Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Typed', ['Fire Energy', 'Water Energy', 'Water Energy']).does(), 10, 'the cost needs the only [R]')
})

test('two typed extras need distinct Energy beyond the cost', t => {
  assert.equal(match(t, 'Two', ['Psychic Energy', 'Darkness Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Two', ['Psychic Energy', 'Darkness Energy']).does(), 10, 'the cost takes one of them')
  assert.equal(match(t, 'Two', ['Psychic Energy', 'Water Energy', 'Water Energy']).does(), 10, 'wrong type')
  assert.equal(match(t, 'Two', ['Any Energy', 'Psychic Energy']).does(), 10, 'one flexible Energy cannot be both extras')
  assert.equal(match(t, 'Two', ['Any Energy', 'Any Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Shared', ['Grass Energy', 'Grass Energy', 'Fighting Energy', 'Fighting Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Shared', ['Grass Energy', 'Grass Energy', 'Fighting Energy', 'Water Energy']).does(), 10, 'not enough extras of both types')
})

test('three typed extras share one count', t => {
  assert.equal(match(t, 'Three', ['Fire Energy', 'Water Energy', 'Lightning Energy', 'Grass Energy']).does(), 30)
  assert.equal(match(t, 'Three', ['Fire Energy', 'Water Energy', 'Lightning Energy']).does(), 10, 'insufficient extra Energy')
  assert.equal(match(t, 'Three', ['Fire Energy', 'Water Energy', 'Grass Energy', 'Grass Energy']).does(), 10, 'wrong type')
  assert.equal(match(t, 'Three', ['Fire Energy', 'Fire Energy', 'Water Energy', 'Lightning Energy']).does(), 30)
})

test('two typed extras with a mixed cost', t => {
  assert.equal(match(t, 'Mixed', ['Fire Energy', 'Fire Energy', 'Water Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Mixed', ['Fire Energy', 'Fire Energy', 'Water Energy']).does(), 10, 'insufficient extra Energy')
  assert.equal(match(t, 'Mixed', ['Fire Energy', 'Water Energy', 'Water Energy', 'Water Energy']).does(), 10, 'the cost takes the only [R]')
})

test('untyped extras, and a bench note before a GX suffix', t => {
  assert.equal(match(t, 'Plain', ['Water Energy', 'Water Energy', 'Water Energy']).does(), 30)
  assert.equal(match(t, 'Plain', ['Water Energy', 'Water Energy']).does(), 10, 'insufficient extra Energy')
  const parsed = readPokemon({ name: 'Note', text: CARDS.Note.Text, hp: '200' })[0]
  assert.equal(parsed.kind, 'attack')
  if (parsed.kind === 'attack') assert.ok(parsed.gx && parsed.steps.some(s => s.do === 'damage' && s.bench === 'plain'))
  for (const [n, left] of [[5, 0], [4, 20]] as const) {
    const g = match(t, 'Note', Array<string>(n).fill('Water Energy'))
    g.card('Note').counters.white = 2
    g.does()
    assert.equal(g.harm('Foe'), 50)
    assert.equal(g.harm('Note', 0), left, n === 5 ? 'with 2 extra Energy it heals' : 'without them it does not')
  }
})

test('extra Energy is counted before the attacker shuffles itself into the deck', t => {
  const g = match(t, 'Shuffle-GX', ['Fire Energy', 'Water Energy', 'Lightning Energy', 'Grass Energy'], ['Foe', 'Rival', 'Crag'], ['Rest'])
  g.does()
  assert.deepEqual(['Foe', 'Rival', 'Crag'].map(n => g.harm(n)), [110, 110, 110])
  assert.equal(g.card('Shuffle-GX'), undefined, 'it shuffled itself into the deck')
  const h = match(t, 'Shuffle-GX', ['Fire Energy', 'Water Energy', 'Lightning Energy'], ['Foe', 'Rival', 'Crag'], ['Rest'])
  h.does()
  assert.deepEqual(['Foe', 'Rival', 'Crag'].map(n => h.harm(n)), [0, 0, 0])
  assert.equal(h.card('Shuffle-GX'), undefined, 'it shuffled itself into the deck')
})
