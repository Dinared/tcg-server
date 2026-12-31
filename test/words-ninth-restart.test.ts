import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const ATTACK = 'Flip a coin until you get tails. This attack does 30 damage times the number of heads or you may start again. Each time you start again, put 2 damage counters on this Pokemon. (If this Pokemon would be Knocked Out, you can\'t start again.)'
const wo = (hp: string) => ({ Stage: 'Basic', HP: hp, Type: 'Fire', Text: `[C] Wobble: 30x damage. ${ATTACK}` })
const CARDS: Record<string, Record<string, string>> = {
  Wobbly: wo('100'), Thin: wo('30'), Tiny: wo('10'), Mid: wo('20'),
  Glint: { Stage: 'Basic', HP: '200', Type: 'Fire', Text: 'Ability: Star. Once during your turn, after you flip any coins for an attack, you may ignore all effects of those coin flips and begin flipping those coins again. You can\'t use more than 1 Star Ability each turn. | [C] Tap: 10 damage.' },
  Foe: { Stage: 'Basic', HP: '200', Type: 'Water', Text: '[C] Tap: 10 damage.' },
  'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, active: string, bench: string[] = []) => {
  const g = duel(t, CARDS, [active, ...bench], ['Foe'], { a: ['Fire Energy'] }), { game } = g.room
  let flips = 0, coins: boolean[] = []
  game.coin = () => (flips++, coins.length ? coins.shift()! : false)
  return { ...g, coin: (l: boolean[]) => { coins = [...l]; flips = 0 }, flips: () => flips }
}
const strike = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q()!, c = q.choices.find(c => c.port === 'attack')!
  g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
/** What the question on the table is for, as the effect has it. */
const pending = (g: ReturnType<typeof match>) => JSON.stringify((g.data as unknown as { effect: { todo: unknown[] } }).effect.todo[0])
const answer = (g: ReturnType<typeof match>, yes: boolean) => { const q = g.q()!; assert.match(q.text ?? '', /Start again/i); assert.doesNotMatch(pending(g), /reroll/); g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' }) }
/** Answers the reroll question, whose first choice is yes. */
const reroll = (g: ReturnType<typeof match>, yes: boolean) => { const q = g.q()!; assert.match(pending(g), /reroll/); const c = q.choices[yes ? 0 : 1]; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }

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

test('the reroll Ability is offered after the first run, and declining it still asks to start again', t => {
  const g = match(t, 'Wobbly', ['Glint']); g.coin([true, false]); strike(g)
  reroll(g, false); answer(g, false); assert.equal(g.harm('Foe'), 30); assert.equal(g.flips(), 2)
})

test('a reroll after one restart removes the counters that restart put on, and keeps the earlier damage', t => {
  const g = match(t, 'Wobbly', ['Glint']); g.card('Wobbly', 0).counters.white = 1; g.coin([true, false, false, true, true, false]); strike(g)
  reroll(g, false); answer(g, true); assert.equal(g.harm('Wobbly', 0), 30)
  reroll(g, true); assert.equal(g.harm('Wobbly', 0), 10, 'only the damage that was there before the attack is left')
  answer(g, false); assert.equal(g.harm('Foe'), 60); assert.equal(g.flips(), 6)
})

test('a reroll after two restarts removes the counters of both', t => {
  const g = match(t, 'Wobbly', ['Glint']); g.card('Wobbly', 0).counters.white = 1; g.coin([false, true, false, false, true, true, false]); strike(g)
  reroll(g, false); answer(g, true); reroll(g, false); answer(g, true); assert.equal(g.harm('Wobbly', 0), 50)
  reroll(g, true); assert.equal(g.harm('Wobbly', 0), 10); answer(g, false)
  assert.equal(g.harm('Foe'), 60); assert.equal(g.flips(), 7)
})

test('after a used reroll there is no second reroll, but starting again still works and replaces the damage', t => {
  const g = match(t, 'Wobbly', ['Glint']); g.coin([true, false, true, true, false, true, false]); strike(g)
  reroll(g, true); assert.equal(g.flips(), 5); answer(g, true); assert.equal(g.harm('Wobbly', 0), 20)
  assert.equal(g.flips(), 7, 'the flips start again without a reroll'); answer(g, false)
  assert.equal(g.harm('Foe'), 30, 'the last run has one head, so the damage is replaced'); assert.equal(g.flips(), 7)
})

test('a save in the middle of the restarts keeps the reroll and the counters to undo', t => {
  const g = match(t, 'Wobbly', ['Glint']); g.coin([false, true, false, true, true, false]); strike(g)
  reroll(g, false); answer(g, true); g.data.effect = JSON.parse(JSON.stringify(g.data.effect))
  reroll(g, true); assert.equal(g.harm('Wobbly', 0), 0); answer(g, false); assert.equal(g.harm('Foe'), 60)
})

test('no heads and no restart does no damage', t => {
  const g = match(t, 'Wobbly'); g.coin([false]); strike(g); answer(g, false)
  assert.equal(g.harm('Foe'), 0); assert.equal(g.harm('Wobbly', 0), 0); assert.equal(g.flips(), 1)
})

test('it cannot start again when the counters would Knock it Out, not even at exactly that limit', t => {
  const g = match(t, 'Mid'); g.coin([true, false]); strike(g); assert.ok(!g.q(), 'at 20 HP one start would Knock it Out')
  assert.equal(g.harm('Foe'), 30)
  const h = match(t, 'Thin'); h.card('Thin', 0).counters.white = 1; h.coin([true, false]); strike(h); assert.ok(!h.q(), 'at 10 damage and 30 HP one start would Knock it Out')
  assert.equal(h.harm('Foe'), 30)
})
