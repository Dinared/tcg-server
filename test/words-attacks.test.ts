import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const SPARE = "(Don't apply Weakness and Resistance for Benched Pokemon.)", DRAG = "switch 1 of your opponent's Benched Pokemon with the Defending Pokemon"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Weak: mon(undefined, { Weakness: 'Fire x2' }), Firm: mon(undefined, { Resistance: 'Water -20', 'Retreat Cost': '3' }), Frail: mon(undefined, { HP: '60' }), Tooled: mon(), 'Fire Energy': { Stage: 'Energy' }, Seed: mon(),
  Sprout: mon('[C] Bloom: 10+ damage. If this Pokemon evolved from Seed during this turn, this attack does 40 more damage. If Sprout is on your Bench, this attack does 100 more damage.', { Stage: 'Stage 1 - Seed' }), Heir: mon("[C] Old Ways: Choose an attack from 1 of this Pokemon's previous Evolutions and use it as this attack.", { Stage: 'Stage 1 - Seed' }),
  Field: { Stage: 'Trainer - Stadium', Text: 'Look around.' }, Cape: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Look at this.' },
  Shake: mon('[C] Shake: 30 damage. If your opponent has 3 or more cards in their hand, your opponent discards a number of cards until your opponent has 2 cards left in their hand.'),
  Friend: mon('[C] Join: 20+ damage. If Next is on your Bench, this attack does 30 more damage.'), Pair: mon('[C] Join: 20+ damage. If Next and Wet are on your Bench, this attack does 30 more damage.'),
  Tough: mon("[C] Break: 60 damage. If the Defending Pokemon has any Resistance, this attack's base damage is 120 instead of 60."), Bully: mon('[C] Count: 50 damage. If the Defending Pokemon has fewer remaining HP than Bully, this attack does 120 damage instead.'), Swift: mon("[C] Run: 80+ damage. If your opponent's Active Pokemon has no Retreat Cost, this attack does 80 more damage."),
  Late: mon('[C] Late: 60+ damage. If your opponent has already used their GX attack, this attack does 60 more damage.'), Raze: mon('[C] Raze: 20 damage. If your opponent has a Stadium in play, discard it. If you do, your opponent\'s Active Pokemon is now Paralyzed.'), Last: mon('[C] Last: 30+ damage. If your opponent has only 1 Prize card left, this attack does 20 more damage.'),
  Roller: mon('[C] Roll: 80+ damage. If this Pokemon used Roll during your last turn, this attack does 80 more damage.'), Waiter: mon('[C] Wait: 100 damage. You can use this attack only if this Pokemon used Pause during your last turn.'),
  Mirror: mon("[C] Trade: Switch all damage counters on this Pokemon with those on your opponent's Active Pokemon."), Strewer: mon("[C] Strew: Move up to 4 damage counters from any of your Pokemon to any of your opponent's Pokemon in any way you like."), Asker: mon(`[C] Ask: Your opponent chooses 1 of their own Pokemon. This attack does 90 damage to that Pokemon. ${SPARE}`),
  Copy: mon("[C] Copy: Choose 1 of your opponent's Active Pokemon's non-GX attacks and use it as this attack."), Double: mon("[C] Double: Choose 1 of your opponent's Active Pokemon's non-GX attacks and use it as this attack."), Grand: mon("[C] Slap: 40 damage. | [C] Grand GX: 150 damage. (You can't use more than 1 GX attack in a game.)"),
  Early: mon("[C] Pull: 30 damage. Before doing damage, you may choose 1 of your opponent's Benched Pokemon and switch it with the Defending Pokemon."), Lull: mon(`[C] Lull: Flip a coin. If heads, ${DRAG}. The new Defending Pokemon is now Asleep.`), Aim: mon("[C] Aim: This attack does 40 damage to 1 of your opponent's Pokemon. Also apply Weakness and Resistance for Benched Pokemon."),
  Kin: mon(`[C] Kin: 30 damage. This attack does 10 damage to each of your opponent's Benched Pokemon that are the same type (color) as the Defending Pokemon. ${SPARE}`), Beside: mon(`[C] Spray: Choose 1 of your opponent's Pokemon. This attack does 30 damage to that Pokemon and 10 damage to each of your opponent's other Pokemon. ${SPARE}`), Trap: mon(`[C] Trap: This attack does 90 damage to each of your opponent's Pokemon that has a Pokemon Tool attached. ${SPARE}`),
  Reaper: mon('[C] Reap: The Pokemon that has the least HP remaining, except for this Pokemon, is Knocked Out. (If multiple Pokemon are tied, choose one.)'), Six: mon("[C] Six: Knock Out 1 of your opponent's Pokemon that has exactly 6 damage counters on it."), Crash: mon('[C] Crash: Both Active Pokemon are Knocked Out.'),
  Either: mon("[C] Either: Choose 1 of your opponent's Pokemon. This attack does 20 damage to that Pokemon. If that Pokemon already has any damage counters on it, this attack does 40 damage instead. " + SPARE), Brink: mon('[C] Brink: Put damage counters on the Defending Pokemon until it is 10 HP away from being Knocked Out.'),
  Snore: mon('[C] Snore: 60+ damage. This attack can be used even if this Pokemon is Asleep. If this Pokemon is Asleep, this attack does 30 more damage.'), Cheap: mon('[C][C][C] Cheap: 130 damage. If this Pokemon has any damage counters on it, this attack can be used for [R].'), Toxin: mon("[C] Toxin: Your opponent's Active Pokemon is now Confused and Poisoned. During Pokemon Checkup, put 8 damage counters on that Pokemon instead of 1."),
  Waker: mon('[C] Wake: 50+ damage. If the Defending Pokemon is Asleep, this attack does 50 damage plus 30 more damage. Remove the Special Condition Asleep from the Defending Pokemon.'), Careful: mon('[C] Careful: 30 damage. Flip a coin. If heads, the Defending Pokemon is now Paralyzed. If tails, this attack does nothing (not even damage).'), Loose: mon('[C] Loose: 20 damage. During your opponent\'s next turn, any damage done to Loose by attacks is increased by 30 (after applying Weakness and Resistance).'),
  Odd: mon("[C] Odd: Discard your opponent's Active Pokemon and all attached cards. If this Pokemon didn't evolve from Seed during this turn, this attack does nothing."), Torn: mon('[C] Torn: 30 damage. If your opponent has any Benched Po'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy', ...on.a ?? []], b: on.b }, hand), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  /** Begins an attack and leaves what it asks to the test. */
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  /** Says yes to what may be done, and takes the first cards that are offered. */
  const rest = () => { for (let i = 0; g.q(); i++) { assert.ok(i < 9, g.q()!.hint); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  /** Evolves the Seed of Ann in this turn. */
  const grow = (name: string) => { const c = g.card('Seed'); game.add(0, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }], HAND, 'x'); g.a.do({ do: 'allow' }); g.a.do({ do: 'evolve', id: g.data.seats[0].piles[HAND].at(-1)!.id, on: c.id }); delete g.data.allow }
  return { ...g, go, rest, grow, does: (foe = 'Plain') => { go(); rest(); return g.harm(foe) }, turn: (n: string, seat = 0) => g.card(n, seat).turn }
}
/** The damage of the first one of Ann to the first one of Bob. */
const does = (t: TestContext, ann: string[], bob: string[] = ['Plain'], ready: (g: ReturnType<typeof match>) => void = () => {}) => { const g = match(t, ann, bob); ready(g); return g.does(bob[0]) }

test('an attack asks whether it evolved in this turn, and a name on the Bench is that of another one', t => {
  const g = match(t, ['Seed'], ['Plain']); g.grow('Sprout'); assert.equal(g.does(), 50)
  assert.equal(does(t, ['Sprout']), 10, 'it evolved before'); assert.equal(does(t, ['Sprout', 'Sprout']), 110)
})
test('names on the Bench', t => {
  assert.equal(does(t, ['Friend']), 20); assert.equal(does(t, ['Friend', 'Next']), 50); assert.equal(does(t, ['Pair', 'Next']), 20); assert.equal(does(t, ['Pair', 'Next', 'Wet']), 50)
})
test('what the Defending Pokémon is like changes the damage', t => {
  assert.equal(does(t, ['Tough']), 60); assert.equal(does(t, ['Tough'], ['Firm']), 120)
  assert.equal(does(t, ['Bully']), 50, 'as many HP'); assert.equal(does(t, ['Bully'], ['Plain'], g => { g.card('Plain', 1).counters.white = 1 }), 130)
  assert.equal(does(t, ['Swift']), 160); assert.equal(does(t, ['Swift'], ['Firm']), 80)
  assert.equal(does(t, ['Late']), 60); assert.equal(does(t, ['Late'], ['Plain'], g => { g.data.done = ['1 gx'] }), 120)
})
test("only the opponent's Stadium is discarded", t => {
  const g = match(t, ['Raze'], ['Plain'], {}, ['Field']); g.lay('Field'); g.does(); assert.ok(!g.turn('Plain', 1), 'it is that of Ann')
  const h = match(t, ['Raze'], ['Plain'], {}, ['Field']); h.lay('Field'); Object.values(h.data.shared).flat()[0].owner = 1; h.does(); assert.equal(h.turn('Plain', 1), 1); assert.equal(Object.values(h.data.shared).flat().length, 0)
})
test('what was used in the last turn', t => {
  const g = match(t, ['Roller'], ['Plain']); assert.equal(g.does(), 80); assert.ok(g.data.noted?.length); g.data.turn.n = 5; g.data.turn.seat = 0; delete g.data.again; g.card('Plain', 1).counters.white = 0; assert.equal(g.does(), 160)
  const h = match(t, ['Roller', 'Roller'], ['Plain']); assert.equal(h.does(), 80); const w = match(t, ['Waiter'], ['Plain']); w.a.do({ do: 'attack' }); assert.equal(w.harm('Plain'), 0, 'it cannot be used')
})
test('damage counters change places', t => {
  const g = match(t, ['Mirror'], ['Plain']); g.card('Mirror').counters.white = 5; g.card('Plain', 1).counters.white = 2; g.does(); assert.equal(g.harm('Mirror', 0), 20); assert.equal(g.harm('Plain'), 50)
  const h = match(t, ['Strewer', 'Next'], ['Plain', 'Wet']); h.card('Next').counters.white = 2; h.card('Strewer').counters.white = 1; h.does(); assert.equal(h.harm('Next', 0) + h.harm('Strewer', 0) + h.harm('Plain') + h.harm('Wet'), 30); assert.ok(h.harm('Plain') + h.harm('Wet') > 0)
})
test('the opponent chooses, and only they are asked', t => {
  const g = match(t, ['Asker'], ['Plain', 'Next']); g.go(); assert.ok(!g.q()); const q = g.q(g.b)!; assert.ok(q); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [g.card('Next', 1).id] }); assert.equal(g.harm('Next'), 90); assert.equal(g.harm('Plain'), 0)
})
test('attacks of others are used as its own', t => {
  assert.equal(does(t, ['Copy']), 50); assert.equal(does(t, ['Copy'], ['Grand']), 40, 'and none that is a GX attack')
  const g = match(t, ['Seed'], ['Plain']); g.grow('Heir'); assert.equal(g.does(), 50)
  const h = match(t, ['Copy'], ['Double']); h.does('Double'); assert.equal(h.harm('Double'), 0, 'two that copy each other come to an end')
})
test('switching before the damage, and what is only for the new one', t => {
  const g = match(t, ['Early'], ['Plain', 'Next']); assert.equal(g.does('Next'), 30); assert.equal(g.harm('Plain'), 0); assert.equal(g.slot('Next', 1), 'active')
  const h = match(t, ['Lull'], ['Plain', 'Next'], {}, [], [true, false]); h.does(); assert.equal(h.turn('Next', 1), 3); assert.ok(!h.turn('Plain', 1))
  const f = match(t, ['Lull'], ['Plain', 'Next'], {}, [], [false]); f.does(); assert.ok(!f.turn('Plain', 1), 'nobody is new'); assert.ok(!f.turn('Next', 1))
})
test('damage to several of them', t => {
  const g = match(t, ['Aim'], ['Plain', 'Weak']); g.go(); g.pick('Weak'); assert.equal(g.harm('Weak'), 80, 'Weakness counts on the Bench too')
  const k = match(t, ['Kin'], ['Plain', 'Next', 'Wet']); k.does(); assert.deepEqual(['Plain', 'Next', 'Wet'].map(n => k.harm(n)), [30, 10, 0])
  const b = match(t, ['Beside'], ['Plain', 'Next', 'Wet']); b.go(); b.pick('Next'); assert.deepEqual(['Plain', 'Next', 'Wet'].map(n => b.harm(n)), [10, 30, 10])
  const r = match(t, ['Trap'], ['Tooled', 'Next'], { b: ['Cape'] }); r.does(); assert.deepEqual(['Tooled', 'Next'].map(n => r.harm(n)), [90, 0])
  for (const [had, now] of [[0, 20], [1, 50]]) { const e = match(t, ['Either'], ['Plain']); e.card('Plain', 1).counters.white = had; assert.equal(e.does(), now) }
  assert.equal(does(t, ['Brink']), 190)
})
test('Knocked Out at once', t => {
  const g = match(t, ['Reaper', 'Next'], ['Plain', 'Frail']); g.does(); assert.ok(!g.card('Frail', 1)); assert.ok(g.card('Plain', 1) && g.card('Next'))
  const h = match(t, ['Six'], ['Plain', 'Next']); h.card('Next', 1).counters.white = 6; h.card('Plain', 1).counters.white = 7; h.does(); assert.ok(!h.card('Next', 1)); assert.ok(h.card('Plain', 1))
  const b = match(t, ['Crash', 'Next'], ['Plain', 'Wet']); b.does(); assert.ok(!b.card('Crash')); assert.ok(!b.card('Plain', 1))
})
test('attacks while Asleep, and for less Energy', t => {
  const g = match(t, ['Snore'], ['Plain']); g.card('Snore').turn = 3; g.a.do({ do: 'attack' }); g.rest(); assert.equal(g.harm('Plain'), 90); assert.equal(does(t, ['Snore']), 60)
  for (const [had, now] of [[1, 130], [0, 0]]) { const c = match(t, ['Cheap'], ['Plain']); c.card('Cheap').counters.white = had; c.a.do({ do: 'attack' }); if (had) c.rest(); assert.equal(c.harm('Plain'), now) }
})
test('conditions', t => {
  const g = match(t, ['Toxin'], ['Plain']); g.does(); assert.equal(g.turn('Plain', 1), 2); assert.equal(g.harm('Plain'), 80, 'after the turn')
  const h = match(t, ['Waker'], ['Plain']); h.card('Plain', 1).turn = 3; h.card('Plain', 1).counters.red = 1; assert.equal(h.does(), 100, 'only this one is over, so that the burn hurts after the turn'); assert.ok(!h.turn('Plain', 1))
  for (const [coin, harm] of [[true, 30], [false, 0]] as const) { const c = match(t, ['Careful'], ['Plain'], {}, [], [coin]); assert.equal(c.does(), harm); assert.equal(!!c.turn('Plain', 1), coin) }
})
test('what is torn off or would come too late stays by hand', t => {
  for (const n of ['Odd', 'Torn']) { const g = match(t, [n], ['Plain', 'Next']); g.does(); assert.ok(g.card('Plain', 1), n); assert.ok(!g.turn('Plain', 1)) }
})
test('the opponent chooses what to discard from their own hand', t => {
  const g = match(t, ['Shake'], ['Plain'], {}, ['Wet', 'Wet', 'Wet']); g.room.game.add(1, ['Next', 'Seed', 'Next', 'Seed'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x'); g.go()
  assert.ok(!g.q(), 'the attacker is not asked'); const q = g.q(g.b)!; assert.equal(q.cards!.length, 4); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.front.name === 'Seed').map(c => c.id) })
  assert.deepEqual(g.data.seats[1].piles[HAND].map(c => g.data.prints[c.print].name), ['Next', 'Next']); assert.equal(g.data.seats[0].piles[HAND].length, 3)
})
