import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Twin: mon('[C] Twin: 20x damage. Flip 2 coins. This attack does 20 damage for each heads.'), Spree: mon('[C] Spree: 10x damage. Flip a coin until you get tails. This attack does 10 damage for each heads.'),
  Two: mon('[C] Two: 10+ damage. Flip a coin. If heads, this attack does 10 more damage. Flip a coin. If heads, this attack does 20 more damage.'),
  Late: mon('[C] Late: 10+ damage. Flip a coin. If heads, this attack does 10 more damage. Discard an Energy from this Pokemon. Flip a coin. If heads, your opponent\'s Active Pokemon is now Paralyzed.'),
  Victory: mon("Ability: Star. Once during your turn, after you flip any coins for an attack, you may ignore all effects of those coin flips and begin flipping those coins again. You can't use more than 1 Star Ability each turn. | [C] Tap: 10 damage."),
  Tool: { Stage: 'Trainer - Tool', Text: "Once during your turn, after you flip any coins for an attack of the Pokemon this card is attached to, you may ignore all effects of those coin flips and begin flipping those coins again. (You may only use effects that let you flip coins again, including effects from other cards, once during your turn.) | Attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached to it." },
  Field: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, after that player flips any coins for an attack, they may ignore all results of those coin flips and begin flipping those coins again. | This Stadium stays in play when you play it. Discard it if another Stadium comes into play." },
  'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, anns: string[], bobs: string[], coins: boolean[], more: { on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, more.on ?? { a: ['Fire Energy'] }, more.hand ?? []), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const attack = (name: string, v = g.a) => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); assert.ok(q, 'expected an attack question'); const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, name); v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  }
  return { ...g, attack, flips: () => flips }
}

test('reroll wordings are read for abilities, Tools and Stadiums', () => {
  for (const name of ['Victory', 'Tool', 'Field']) {
    const lines = readPokemon({ name, text: CARDS[name].Text, hp: name === 'Victory' ? '200' : undefined }), reroll = lines.find(l => l.kind === 'reroll')
    assert.ok(reroll, name)
  }
})

test('an attack coin flip can be flipped again before its result is applied', t => {
  const g = match(t, ['Twin', 'Victory'], ['Plain'], [false, false, true, true]); g.attack('Twin')
  assert.ok(g.q(g.a)); assert.equal(g.q(g.b) ?? null, null); g.answer(g.a)
  assert.equal(g.harm('Plain'), 40); assert.equal(g.flips(), 4)
  const h = match(t, ['Twin', 'Victory'], ['Plain'], [false, false, true, true]); h.attack('Twin'); h.answer(h.a, 1)
  assert.equal(h.harm('Plain'), 0); assert.equal(h.flips(), 2)
})

test('rerolling until tails flips the same kind of coins again', t => {
  const g = match(t, ['Spree', 'Victory'], ['Plain'], [true, true, false, true, false]); g.attack('Spree'); g.answer(g.a)
  assert.equal(g.harm('Plain'), 10); assert.equal(g.flips(), 5)
})

test('only one reroll effect can be used in a turn, across abilities and Stadiums', t => {
  const g = match(t, ['Two', 'Victory'], ['Plain'], [false, true, true], { hand: ['Field'] }); g.lay('Field'); g.attack('Two')
  assert.ok(g.q(g.a)); g.answer(g.a); assert.equal(g.q(g.a) ?? null, null)
  assert.equal(g.harm('Plain'), 40); assert.equal(g.flips(), 3)
  const h = match(t, ['Two', 'Victory'], ['Plain'], [false, true, true], { hand: ['Field'] }); h.lay('Field'); h.attack('Two'); h.answer(h.a, 1)
  assert.ok(h.q(h.a), 'the second flip can still be rerolled'); h.answer(h.a); assert.equal(h.q(h.a) ?? null, null); assert.equal(h.flips(), 4, 'both coins are flipped again'); assert.equal(h.harm('Plain'), 40)
})

test('a Tool only rerolls the attack of the Pokemon it is attached to', t => {
  const g = match(t, ['Twin', 'Victory'], ['Plain'], [false, false, true, true], { on: { a: ['Fire Energy', 'Tool'] } }); g.attack('Twin')
  assert.ok(g.q(g.a)); g.answer(g.a); assert.equal(g.harm('Plain'), 40)
  const h = match(t, ['Twin', 'Next'], ['Plain'], [false, false, true, true], { on: { a: ['Fire Energy'] }, hand: ['Tool'] }); const tool = h.a.hand().find(c => c.front.name === 'Tool')!.id; h.a.do({ do: 'attach', ids: [tool], to: h.card('Next').id }); h.attack('Twin'); assert.equal(h.q(h.a) ?? null, null)
})

test('a Stadium lets each player reroll once in their own turn', t => {
  const g = match(t, ['Plain'], ['Twin'], [false, false, true, true], { hand: ['Field'], on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); g.lay('Field'); g.a.do({ do: 'turnto', by: 1 }); g.attack('Twin', g.b)
  assert.ok(g.q(g.b)); assert.equal(g.q(g.a) ?? null, null); g.answer(g.b); assert.equal(g.harm('Plain', 0), 40)
})

test('coins from before something was done on the table stay as they are', t => {
  const g = match(t, ['Late', 'Victory'], ['Plain'], [true, false, true]); g.attack('Late'); g.answer(g.a, 1)
  assert.equal(g.harm('Plain'), 20); assert.ok(g.q(g.a), 'the second coin can be flipped again'); g.answer(g.a)
  assert.equal(g.flips(), 3); assert.equal(g.harm('Plain'), 20, 'the damage is not done twice'); assert.equal(g.card('Plain', 1).turn, 1, 'Paralyzed')
})
