import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ActionCue } from '../shared/messages.ts'
import { ACTIVE, table } from './course.ts'
import { type Cards, driven, mon } from './driven.ts'
import type { Viewer } from './room.ts'

/** The cues in the messages a viewer has taken so far. */
const cuesOf = (v: Viewer): ActionCue[] => v.take().flatMap(m => (m.t === 'state' && m.cue ? [m.cue] : []))
/** The same, but the messages stay where they are, for a question that is still to be answered. */
const cuesIn = (v: Viewer): ActionCue[] => v.got.flatMap(m => (m.t === 'state' && m.cue ? [m.cue] : []))

// ---- Attacks and abilities, with the Pokémon plugin.
const POKE: Cards = {
  Burner: mon('[R] Ember: 30 damage. | [R][R][C] Blaze: 120 damage. Discard 2 Energy attached to this Pokemon. | [C] Gaze: Look away.'),
  Wall: mon('[C] Lean: 10 damage.', { Type: 'Water' }), Slab: mon('', { Type: 'Metal' }), Frail: mon('', { Type: 'Grass', HP: '30' }),
  Snare: mon('[C] Snipe: This attack does 20 damage to 1 of your opponent\'s Benched Pokemon.', { Type: 'Colorless' }),
  Peek: mon('Ability: Peek. Once during your turn, you may look at the top card of your deck.', { Type: 'Psychic' }),
}
test('an attack with several printed attacks is told with the one that is used, its cost and damage', t => {
  const g = driven(POKE)(t, ['Burner'], ['Wall'], { a: ['Fire Energy', 'Fire Energy', 'Double Energy'] }), { a, b } = g
  cuesOf(a); cuesOf(b); g.attack('Blaze'); const cues = cuesOf(a)
  assert.deepEqual(cues, [{ id: g.card('Burner').id, kind: 'attack', name: 'Burner', title: 'Blaze', text: 'Discard 2 Energy attached to this Pokemon.', cost: '[R][R][C]', damage: '120' }])
  assert.deepEqual(cuesOf(b), cues, 'Bob sees it too')
  g.settle()
})
test('an attack without prose is told by its name, cost and damage alone', t => {
  const g = driven(POKE)(t, ['Burner'], ['Wall'], { a: ['Fire Energy'] }), { a } = g; cuesOf(a); g.attack('Ember')
  assert.deepEqual(cuesOf(a), [{ id: g.card('Burner').id, kind: 'attack', name: 'Burner', title: 'Ember', text: '', cost: '[R]', damage: '30' }])
})
test('an attack that misses because of Confusion is told too', t => {
  const g = driven(POKE)(t, ['Burner'], ['Wall'], { a: ['Fire Energy'], coins: [false] }), { a } = g; g.card('Burner').turn = 2; cuesOf(a)
  g.attack('Ember'); assert.deepEqual(cuesOf(a).map(c => [c.kind, c.title]), [['attack', 'Ember']])
})
test('an attack that asks a question gives exactly one cue over all messages', t => {
  const g = driven(POKE)(t, ['Snare'], ['Wall', 'Slab', 'Frail'], { a: ['Fire Energy'] }), { a } = g; cuesOf(a)
  g.attack('Snipe'); const q = g.q(a); assert.ok(q, 'a question about the target')
  g.settle(); assert.deepEqual(cuesOf(a).map(c => [c.kind, c.title]), [['attack', 'Snipe']])
})
test('an ability that changes nothing on the table is still told', t => {
  const g = driven(POKE)(t, ['Peek'], ['Wall'], {}), { a } = g; cuesOf(a); g.use('Peek'); g.settle()
  assert.deepEqual(cuesOf(a).map(c => [c.kind, c.title]), [['ability', 'Peek']])
})
test('a refused attack gives no cue', t => {
  const g = driven(POKE)(t, ['Burner'], ['Wall'], {}), { a } = g; cuesOf(a); g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  assert.deepEqual(cuesOf(a), [])
})
test('a trainer that asks a question: the card it puts into play is told with the trainer as its cause', t => {
  const g = driven({ ...POKE, Seek: { Stage: 'Trainer', Text: 'Search your deck for a Basic Pokemon and put it onto your Bench.' } })(t, ['Burner'], ['Wall'], { deck: ['Frail', 'Slab'], hand: ['Seek'] }), { a } = g
  const seek = a.hand().find(c => c.front.name === 'Seek')!.id; cuesOf(a)
  g.play('Seek'); assert.deepEqual(cuesIn(a).map(c => [c.kind, c.name, c.title]), [['play', 'Seek', undefined]])
  g.settle(() => ['Frail']); assert.deepEqual(cuesOf(a).filter(c => c.name === 'Frail'), [{ id: g.card('Frail').id, kind: 'play', name: 'Frail', title: 'Seek', text: 'Search your deck for a Basic Pokemon and put it onto your Bench.', source: { id: seek, name: 'Seek' } }])
})
test('an evolution from hand is told as the play of the new card', t => {
  const g = driven({ ...POKE, Grown: mon('[C] Gaze: Look away.', { Stage: 'Stage 1 - Burner' }) })(t, ['Burner'], ['Wall'], { hand: ['Grown'] }), { a } = g
  g.card('Burner').since = 1; cuesOf(a)
  a.do({ do: 'evolve', id: a.hand().find(c => c.front.name === 'Grown')!.id, on: g.card('Burner').id }); assert.deepEqual(cuesOf(a).map(c => [c.kind, c.name]), [['play', 'Grown']])
})
test('a copied attack is told with the attack that is used, by the card that uses it', t => {
  const g = driven({ ...POKE, Mimic: mon("[C] Mimic: Choose 1 of your opponent's Active Pokemon's attacks and use it as this attack.") })(t, ['Mimic'], ['Burner'], { a: ['Fire Energy'] }), { a } = g
  cuesOf(a); g.attack('Mimic'); const q = g.q(a)!, c = q.choices.find(c => c.label.startsWith('Ember'))!
  a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  // The attack is told when it is announced, and the copy is another action of its own.
  assert.deepEqual(cuesOf(a), [{ id: g.card('Mimic').id, kind: 'attack', name: 'Mimic', title: 'Mimic', text: "Choose 1 of your opponent's Active Pokemon's attacks and use it as this attack.", cost: '[C]' }, { id: g.card('Mimic').id, kind: 'attack', name: 'Mimic', title: 'Ember', text: '', cost: '[R]', damage: '30' }])
  g.settle()
})
test('an attack that switches Pokemon stays on the one that attacks', t => {
  const g = driven({ ...POKE, Dash: mon('[C] Dash: 10 damage. Switch this Pokemon with 1 of your Benched Pokemon.') })(t, ['Dash', 'Slab'], ['Wall'], { a: ['Fire Energy'] }), { a } = g, { id } = g.card('Dash'); cuesOf(a)
  g.attack('Dash'); g.settle(); assert.equal(g.slot('Slab'), 'active'); assert.deepEqual(cuesOf(a).map(c => [c.id, c.kind, c.title]), [[id, 'attack', 'Dash']])
})
test('what a player moves by hand while a card waits for an answer is not blamed on that card', t => {
  const g = driven({ ...POKE, Seek: { Stage: 'Trainer', Text: 'Search your deck for a Basic Pokemon and put it onto your Bench.' } })(t, ['Burner', 'Slab'], ['Wall'], { deck: ['Frail'], hand: ['Seek'] }), { a } = g
  g.play('Seek'); assert.ok(g.q(a)); cuesIn(a); const { id, x, z } = g.card('Slab'), had = cuesIn(a).length
  a.do({ do: 'place', moves: [{ id, x: x + 0.3, z }] }); const [cue] = cuesIn(a).slice(had)
  assert.deepEqual([cue.id, cue.kind, cue.title, cue.source], [id, 'move', undefined, undefined])
})
test('setting up a game gives no cue', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup']), { room, all, last, answer, load } = g, { data } = room.game
  for (const v of all) load(v, { Basic: 30, Card: 10 })
  all[0].do({ do: 'propose', what: 'new-game' }); for (const v of all.slice(1)) v.do({ do: 'agree', yes: true }); assert.ok(data.setup)
  for (let n = 0; data.setup; n++) { assert.ok(n < 300, 'comes to an end'); for (const v of all) { const q = last(v)?.question; if (!q) continue; if (q.title === 'Put down your Pokémon') g.put(v, 'Basic', ...ACTIVE); answer(v, q.choices[0].port === 'n' ? 1 : undefined) } }
  assert.deepEqual(all.flatMap(cuesIn), [])
})
