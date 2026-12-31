import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const ATTACK = 'Flip a coin until you get tails. This attack does 30 damage times the number of heads or you may start again. Each time you start again, put 2 damage counters on this Pokemon. (If this Pokemon would be Knocked Out, you can\'t start again.)'
const wo = (hp: string) => ({ Stage: 'Basic', HP: hp, Type: 'Fire', Text: `[C] Wobble: 30x damage. ${ATTACK}` })
const CARDS: Record<string, Record<string, string>> = {
  Wobbly: wo('100'), Thin: wo('30'), Tiny: wo('10'),
  Foe: { Stage: 'Basic', HP: '200', Type: 'Water', Text: '[C] Tap: 10 damage.' },
  'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, active: string) => {
  const g = duel(t, CARDS, [active], ['Foe'], { a: ['Fire Energy'] }), { game } = g.room
  let flips = 0, coins: boolean[] = []
  game.coin = () => (flips++, coins.length ? coins.shift()! : false)
  return { ...g, coin: (l: boolean[]) => { coins = [...l]; flips = 0 }, flips: () => flips }
}
const strike = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q()!, c = q.choices.find(c => c.port === 'attack')!
  g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
const answer = (g: ReturnType<typeof match>, yes: boolean) => { const q = g.q()!; assert.match(q.text ?? '', /Start again/i); g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' }) }

test('a tails ends the flips, and the heads count gives the damage', t => {
  const g = match(t, 'Wobbly'); g.coin([true, true, false]); strike(g); answer(g, false)
  assert.equal(g.harm('Foe'), 60); assert.equal(g.harm('Wobbly', 0), 0); assert.equal(g.flips(), 3)
})

test('starting again puts damage counters on this Pokemon and flips anew', t => {
  const g = match(t, 'Wobbly'); g.coin([true, false, true, true, false]); strike(g)
  answer(g, true); assert.equal(g.harm('Wobbly', 0), 20, 'two damage counters for starting again')
  answer(g, false); assert.equal(g.harm('Foe'), 60, 'the last run has two heads'); assert.equal(g.flips(), 5)
})

test('it cannot start again when the counters would Knock it Out', t => {
  const g = match(t, 'Thin'); g.coin([true, false, true, true, false]); strike(g)
  answer(g, true); assert.equal(g.harm('Thin', 0), 20); assert.ok(!g.q(), 'a second start would Knock it Out, so it is not offered')
  assert.equal(g.harm('Foe'), 60); assert.equal(g.flips(), 5)
  const h = match(t, 'Tiny'); h.coin([true, false]); strike(h); assert.ok(!h.q(), 'at 10 HP one start would Knock it Out at once')
  assert.equal(h.harm('Foe'), 30); assert.equal(h.flips(), 2)
})
