import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), energy = { Stage: 'Energy' }
const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Soft: mon(undefined, { Weakness: 'Fire x2' }), Small: mon(undefined, { HP: '60' }), 'Fire Energy': energy, 'Water Energy': energy, 'Grass Energy': energy,
  Order: mon('[C] Order: 10 damage. Flip a coin. If heads, the Defending Pokemon is now Asleep. If tails, the Defending Pokemon is now Confused.'),
  Reach: mon(`[C] Reach: 20 damage. If your opponent has any Benched Pokemon, flip a coin. If heads, choose 1 of them and this attack does 10 damage to it. ${PLAIN}`),
  Weigh: mon("[C] Weigh: 100 damage. Flip 2 coins. If either of them is tails, this attack's base damage is 50 instead of 100."),
  Crush: mon('[C] Crush: 50+ damage. Flip 2 coins. If both are heads, this attack does 50 damage plus 20 more damage. If both are tails, this attack does nothing. If 1 is heads and 1 is tails, this attack just does 50 damage.'),
  Toxin: mon("[C] Toxin: 20 damage. The Defending Pokemon is now Poisoned. It now takes 20 Poison damage instead of 10 after each player's turn (even if it was already Poisoned)."),
  Pick: mon('[C] Pick: 10 damage. Flip a coin. If heads, choose a Special Condition (Asleep, Burned, Confused, Paralyzed, or Poisoned). The Defending Pokemon is now affected by that Special Condition.'),
  Lull: mon("[C] Lull: Choose 1 of your opponent's Benched Pokemon and switch the Defending Pokemon with it. The new Defending Pokemon is now Asleep."),
  Drain: mon('[C] Drain: Put damage counters on the Defending Pokemon until it is 10 HP away from being Knocked Out. Drain does 70 damage to itself.'),
  Pair: mon("[C] Pair: 60 damage. You may discard a [R] Energy and a [W] Energy attached to Pair. If you do, this attack's base damage is 120 instead of 60."),
  Kinds: mon('[C] Kinds: 70+ damage. If this Pokemon has 2 or more different types of basic Energy attached to it, this attack does 70 more damage.'),
  Ape: mon("[C] Same: Choose 1 of the Defending Pokemon's attacks. Same copies that attack. This attack does nothing if Ape doesn't have the Energy necessary to use that attack. (You must still do anything else required in order to use that attack.)"),
  Dear: mon('[C][C] Dear: 40 damage.'), Venom: mon("[C] Venom: 30 damage. If your opponent's Active Pokemon is affected by a Special Condition, discard an Energy attached to that Pokemon."),
  Dive: mon(`[C] Dive: Choose 1 of your opponent's Pokemon. This attack does 20 damage to that Pokemon. ${PLAIN} Flip a coin. If heads, your opponent discards 1 Energy card, if any, attached to that Pokemon.`),
  Noise: mon(`[C] Noise: Flip 3 coins. This attack does 10 damage times the number of heads to each of your opponent's Pokemon. ${PLAIN}`), Sniff: mon('[C] Sniff: Flip 3 coins. Put a number of cards up to the number of heads from your discard pile into your hand.'),
  Snap: mon(`[C] Snap: 40 damage. Flip a coin. If heads, Snap does 40 damage to itself and 10 damage to each Pokemon on each player's Bench. ${PLAIN} Flip a coin. If tails, this attack does nothing (not even damage).`),
}
/** A match whose coins show what is given, the last one again and again. `asked` keeps whom was asked what. */
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  /** Attacks and answers what is asked: the choice of that name if it is there, else the first, and the first cards that are offered. */
  const go = (want = '') => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const asked: number[] = []
    for (let i = 0; g.q(g.a) || g.q(g.b); i++) {
      const v = g.q(g.a) ? g.a : g.b, q = g.q(v)!; assert.ok(i < 9, q.hint); asked.push(v === g.a ? 0 : 1); const c = q.choices.find(c => want && JSON.stringify(c).toLowerCase().includes(want)) ?? q.choices[0]
      v.do({ do: 'answer', step: q.step, port: c.port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: c.value }) })
    }
    return asked
  }
  const energies = (n: string, seat = 0) => g.data.table.filter(c => c.on === g.card(n, seat).id).length
  return { ...g, go, flips: () => flips, energies }
}

test('each side of a coin has its own condition', t => {
  const turns = [true, false].map(coin => { const g = match(t, ['Order'], ['Plain'], {}, [coin, false]); g.go(); assert.equal(g.harm('Plain'), 10); return g.card('Plain', 1).turn })
  assert.ok(turns[0] && turns[1] && turns[0] !== turns[1])
})
test('a coin is flipped only if there is a Bench to hit', t => {
  const g = match(t, ['Reach'], ['Plain']); g.go(); assert.equal(g.flips(), 0); assert.equal(g.harm('Plain'), 20)
  const h = match(t, ['Reach'], ['Plain', 'Soft']); h.go(); assert.equal(h.harm('Soft'), 10); const i = match(t, ['Reach'], ['Plain', 'Soft'], {}, [false]); i.go(); assert.equal(i.harm('Soft'), 0)
})
test('two coins decide about the base damage', t => {
  for (const [coins, weigh, crush] of [[[true, true], 100, 70], [[true, false], 50, 50], [[false, false], 50, 0]] as const) {
    const g = match(t, ['Weigh'], ['Plain'], {}, [...coins]); g.go(); assert.equal(g.harm('Plain'), weigh); const h = match(t, ['Crush'], ['Plain'], {}, [...coins]); h.go(); assert.equal(h.harm('Plain'), crush)
  }
  const g = match(t, ['Weigh'], ['Soft'], {}, [true, false]); g.go(); assert.equal(g.harm('Soft'), 100, 'Weakness comes after the base damage')
})
test('a stronger poison takes more between turns', t => {
  const g = match(t, ['Toxin'], ['Plain']); g.go(); assert.equal(g.harm('Plain'), 40)
})
test('the attacker chooses the condition, and only after heads', t => {
  const g = match(t, ['Pick'], ['Plain']); assert.ok(g.go('poisoned').every(s => s === 0)); assert.equal(g.card('Plain', 1).counters.blue, 1)
  const h = match(t, ['Pick'], ['Plain'], {}, [false]); h.go(); assert.equal(h.card('Plain', 1).counters.blue, undefined); assert.equal(h.card('Plain', 1).turn, 0)
})
test('the new Defending Pokemon falls asleep, not the old one', t => {
  const g = match(t, ['Lull'], ['Plain', 'Next'], {}, [false]); g.go(); assert.equal(g.slot('Next', 1), 'active'); assert.notEqual(g.card('Next', 1).turn, 0); assert.equal(g.card('Plain', 1).turn, 0)
})
test('counters are put on until 10 HP are left', t => {
  const g = match(t, ['Drain'], ['Small']); g.go(); assert.equal(g.harm('Small'), 50); assert.equal(g.harm('Drain', 0), 70)
})
test('two kinds of Energy are both needed for what follows', t => {
  const g = match(t, ['Pair'], ['Plain'], { a: ['Fire Energy', 'Water Energy'] }); g.go(); assert.equal(g.harm('Plain'), 120); assert.equal(g.energies('Pair'), 0)
  const h = match(t, ['Pair'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }); h.go(); assert.equal(h.harm('Plain'), 60); assert.equal(h.energies('Pair'), 2)
})
test('different types of basic Energy are counted, not cards', t => {
  for (const [on, n] of [[['Fire Energy', 'Fire Energy'], 70], [['Fire Energy', 'Water Energy'], 140]] as const) { const g = match(t, ['Kinds'], ['Plain'], { a: [...on] }); g.go(); assert.equal(g.harm('Plain'), n) }
})
test('a copy that has to be paid for does nothing without the Energy', t => {
  for (const [on, n] of [[['Fire Energy'], 0], [['Fire Energy', 'Fire Energy'], 40]] as const) { const g = match(t, ['Ape'], ['Dear'], { a: [...on] }); g.go(); assert.equal(g.harm('Dear'), n) }
})
test('two attacks that copy each other come to an end', t => {
  const g = match(t, ['Ape'], ['Ape'], { a: ['Fire Energy'] }); g.go(); assert.equal(g.harm('Ape'), 0); assert.ok(g.lines(g.b).some(l => /only leads to itself/.test(l)))
})
test('Energy goes only from a Pokemon with a condition', t => {
  for (const [blue, left] of [[0, 1], [1, 0]]) { const g = match(t, ['Venom'], ['Plain'], { b: ['Fire Energy'] }); if (blue) g.card('Plain', 1).counters.blue = 1; g.go(); assert.equal(g.energies('Plain', 1), left) }
})
test('the opponent chooses which of their Energy cards goes', t => {
  const g = match(t, ['Dive'], ['Plain'], { b: ['Fire Energy', 'Water Energy'] }); assert.ok(g.go().includes(1)); assert.equal(g.harm('Plain'), 20); assert.equal(g.energies('Plain', 1), 1)
  const h = match(t, ['Dive'], ['Plain'], { b: ['Fire Energy', 'Water Energy'] }, [false]); assert.ok(!h.go().includes(1)); assert.equal(h.energies('Plain', 1), 2)
})
test('heads say how much damage each of them takes', t => {
  const g = match(t, ['Noise'], ['Plain', 'Next'], {}, [true, false, true]); g.go(); assert.deepEqual([g.harm('Plain'), g.harm('Next')], [20, 20])
})
test('heads say how many cards may be taken', t => {
  for (const [coins, most] of [[[false], undefined], [[true, false, true], 2], [[true], 3]] as const) {
    const g = match(t, ['Sniff'], ['Plain'], {}, [...coins]); g.room.game.add(0, Array.from({ length: 5 }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Discard', 'x')
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a); assert.equal(g.q()?.most, most)
  }
})
test('the second coin tail cancels the whole attack', t => {
  const cases = [
    [[true, true], [40, 40, 10, 10]],
    [[true, false], [0, 0, 0, 0]],
    [[false, true], [40, 0, 0, 0]],
    [[false, false], [0, 0, 0, 0]],
  ] as const
  for (const [coins, out] of cases) {
    const g = match(t, ['Snap', 'Next'], ['Plain', 'Soft'], {}, [...coins]); g.go()
    assert.deepEqual([g.harm('Plain'), g.harm('Snap', 0), g.harm('Next', 0), g.harm('Soft')], [...out], coins.join(','))
  }
})
