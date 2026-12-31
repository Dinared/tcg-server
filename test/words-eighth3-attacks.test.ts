import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const wake = (n: string, from: string) => `[C] Nudge: 10 damage. If ${n} evolved from ${from} during this turn and ${from} was Asleep, this attack's base damage is 60 instead of 10.`
const CARDS: Record<string, Record<string, string>> = {
  Wall: mon('[C] Poke: 10 damage.'), Drowsy: mon(),
  Slothful: mon(wake('Slothful', 'Drowsy'), { Stage: 'Stage 1 - Drowsy', HP: '120' }),
  Lazy: mon(wake('Lazy', 'Drowsy'), { Stage: 'Stage 1 - Drowsy', HP: '120' }),
  Waker: mon(wake('Waker', 'Sleeper'), { Stage: 'Stage 1 - Sleeper', HP: '120' }),
  'Fire Energy': energy,
}
/** Ann has a Basic Active with a Fire Energy and the card named in her hand; Bob has Wall Active. */
const start = (t: TestContext, name = 'Slothful') => duel(t, CARDS, ['Drowsy'], ['Wall'], { a: ['Fire Energy'] }, [name])
type G = ReturnType<typeof duel>
const inHand = (g: G, n: string) => g.a.hand().find(c => c.front.name === n)!.id
/** Ann puts the card from her hand onto Drowsy, then uses its attack. */
const grow = (g: G, name = 'Slothful') => { g.a.do({ do: 'evolve', id: inHand(g, name), on: g.card('Drowsy')!.id }); g.hit() }

test('an attack is stronger when it evolved this turn from an Asleep Pokemon', t => {
  const g = start(t); g.card('Drowsy')!.turn = 3; grow(g); assert.equal(g.harm('Wall'), 60)
  assert.equal(g.card('Slothful')!.turn, 0, 'evolving still ends the condition itself')
})

test('not when it did not evolve this turn, or the earlier stage was not Asleep', t => {
  const woke = start(t); grow(woke); assert.equal(woke.harm('Wall'), 10, 'not Asleep')
  const poisoned = start(t); poisoned.card('Drowsy')!.counters.blue = 1; grow(poisoned); assert.equal(poisoned.harm('Wall'), 10, 'another condition')
  const earlier = start(t); earlier.card('Drowsy')!.turn = 3
  earlier.a.do({ do: 'evolve', id: inHand(earlier, 'Slothful'), on: earlier.card('Drowsy')!.id }); earlier.card('Slothful')!.grown = 0; earlier.hit()
  assert.equal(earlier.harm('Wall'), 10, 'another turn')
})

test('the earlier stage must have the name the text says', t => {
  const other = start(t, 'Waker'); other.card('Drowsy')!.turn = 3; other.a.do({ do: 'allow' }); grow(other, 'Waker'); assert.equal(other.harm('Wall'), 10, 'Drowsy is not the name it says')
  const fine = start(t, 'Lazy'); fine.card('Drowsy')!.turn = 3; grow(fine, 'Lazy'); assert.equal(fine.harm('Wall'), 60, 'another card of the same shape is helped too')
})

test('the condition of the stage below is kept for the turn, and a stage that came on top of it is not helped', t => {
  Object.assign(CARDS, { Mid: { Stage: 'Stage 2 - Drowsy', HP: '110', Text: '' }, Top: mon(wake('Top', 'Drowsy'), { Stage: 'Stage 2 - Slothful', HP: '130' }) })
  const g = duel(t, CARDS, ['Drowsy'], ['Wall'], { a: ['Fire Energy'] }, ['Mid', 'Top']); g.card('Drowsy')!.turn = 3
  g.a.do({ do: 'allow' }); g.a.do({ do: 'evolve', id: inHand(g, 'Mid'), on: g.card('Drowsy')!.id })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'evolve', id: inHand(g, 'Top'), on: g.card('Mid')!.id }); g.hit()
  assert.equal(g.harm('Wall'), 10, 'the stage under it is not Drowsy')
})
