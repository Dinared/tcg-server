import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const ATTACK = 'Discard all [R] Energy cards attached to this Pokemon. If all Energy cards attached to this Pokemon provide 2 [R] Energy, discard all of them. This attack does 20 damage plus 20 more damage for each [R] Energy discarded in this way.'
const CARDS: Record<string, Record<string, string>> = {
  Blaze: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: `[R] Roaring: 20+ damage. ${ATTACK}` },
  Foe: { Stage: 'Basic', HP: '200', Type: 'Water', Text: '[C] Tap: 10 damage.' },
  'Fire Energy': { Stage: 'Energy' },
  'Double Fire Energy': { Stage: 'Energy - Special', Text: 'This card provides 2 [R] Energy.' },
  'Water Energy': { Stage: 'Energy' },
  'Rainbow Energy': { Stage: 'Energy - Special', Text: 'This card provides every type of Energy but provides only 1 Energy at a time.' },
  Keep: { Stage: 'Trainer - Stadium', Text: "Whenever an attack, Pokemon Power, or Trainer card discards another player's non-[C] Energy card from a Pokemon, return that Energy card to its owner's hand. (Energy cards that are discarded when that Pokemon is Knocked Out don't count.)" },
  Mirror: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: "[C] Copy: Discard 1 Energy card attached to this Pokemon. Then choose 1 of your Benched Pokemon's attacks and use it as this attack." },
}
const match = (t: TestContext, energy: string[], anns = ['Blaze'], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, ['Foe'], { a: energy }, hand), { game } = g.room
  const gone = () => game.data.seats[0].piles[game.rules.discard!].map(c => g.data.prints[c.print].name)
  const onBlaze = () => g.data.table.filter(c => c.on === g.card('Blaze', 0)?.id).map(c => g.data.prints[c.print].name)
  const stadium = (name: string) => { const c = g.a.hand().find(c => c.front.name === name); assert.ok(c, `${name} in hand`); g.a.do({ do: 'pile', ids: [c.id], zone: '*Stadium', at: 'top' }) }
  return { ...g, gone, onBlaze, stadium }
}
const strike = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q()!, c = q.choices.find(c => c.port === 'attack')!
  g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}

test('each discarded Energy counts by the units it provides', t => {
  const g = match(t, ['Fire Energy']); strike(g)
  assert.equal(g.harm('Foe'), 40, '20 plus 20 for one Fire unit'); assert.deepEqual(g.gone(), ['Fire Energy'])
  const h = match(t, ['Double Fire Energy']); strike(h)
  assert.equal(h.harm('Foe'), 60, 'the Special Energy is two Fire units'); assert.deepEqual(h.gone(), ['Double Fire Energy'])
  const i = match(t, ['Fire Energy', 'Double Fire Energy']); strike(i)
  assert.equal(i.harm('Foe'), 80, 'three Fire units in all'); assert.deepEqual(i.gone().toSorted(), ['Double Fire Energy', 'Fire Energy'])
})

test('the Energy of one type goes, and the other stays, 40 in total', t => {
  const g = match(t, ['Fire Energy', 'Water Energy']); strike(g)
  assert.equal(g.harm('Foe'), 40, 'the one Fire unit counts, the Water is not discarded')
  assert.deepEqual(g.gone(), ['Fire Energy'])
  assert.deepEqual(g.onBlaze(), ['Water Energy'], 'the Water stays on the Pokemon')
})

test('a Special Energy of every type and a Fire Energy, both discarded, 60 in total', t => {
  const g = match(t, ['Rainbow Energy', 'Fire Energy']); strike(g)
  assert.equal(g.harm('Foe'), 60, 'one unit from the Special Energy and one from the Fire Energy')
  assert.deepEqual(g.gone().toSorted(), ['Fire Energy', 'Rainbow Energy'])
})

test('two Energy cards that each provide 2 [R] are all discarded, 100 in total', t => {
  const g = match(t, ['Double Fire Energy', 'Double Fire Energy']); strike(g)
  assert.equal(g.harm('Foe'), 100, 'four units in all')
  assert.deepEqual(g.gone(), ['Double Fire Energy', 'Double Fire Energy'])
})

test('one card that provides 2 [R] and a Water Energy: only the [R] card goes, 60 in total', t => {
  const g = match(t, ['Double Fire Energy', 'Water Energy']); strike(g)
  assert.equal(g.harm('Foe'), 60, 'two units from the Double Fire Energy')
  assert.deepEqual(g.gone(), ['Double Fire Energy'])
  assert.deepEqual(g.onBlaze(), ['Water Energy'])
})

test('with no Energy, the attack does 20 damage', t => {
  const g = match(t, []); strike(g)
  assert.equal(g.harm('Foe'), 20)
  assert.deepEqual(g.gone(), [])
})

test('Energy that goes back to the hand instead of the discard pile is not counted', t => {
  const g = match(t, ['Fire Energy'], ['Blaze'], ['Keep'])
  const { data } = g.room.game, blaze = g.card('Blaze', 0)!, fire = data.table.find(c => c.on === blaze.id)!
  fire.owner = 1; fire.holder = 1
  g.stadium('Keep'); strike(g)
  assert.equal(g.harm('Foe'), 20, 'the Energy went back, so no unit was discarded')
  assert.ok(data.seats[1].piles[HAND].some(c => c.id === fire.id), 'and it is in the hand of its owner')
})

test('an attack that copies another one does not count the Energy discarded before it', t => {
  const g = match(t, ['Fire Energy', 'Fire Energy', 'Fire Energy'], ['Mirror', 'Blaze'])
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const first = g.q()!, mine = first.choices.find(c => c.port === 'attack')!
  g.a.do({ do: 'answer', step: first.step, port: mine.port, value: mine.value })
  const discard = g.q()!, [energy] = discard.cards!.filter(c => c.ok)
  g.a.do({ do: 'answer', step: discard.step, port: 'pick', ids: [energy.id] })
  assert.equal(g.harm('Foe'), 60, 'the copying attack discards the two Fire left: 20 plus 40, not counting the Fire discarded before')
})
