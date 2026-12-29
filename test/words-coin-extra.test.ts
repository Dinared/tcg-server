import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Other: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  Licky: mon('[C] Lick: 50+ damage. Flip a coin until you get tails. This attack does 50 more damage for each heads. If the first flip is tails, the Defending Pokemon is now Paralyzed.'),
  LickyCoin: mon('[C] Lick: 50+ damage. Flip a coin until you get tails. This attack does 50 more damage for each heads. If the first coin is tails, this Pokemon is now Confused.'),
  Surger: mon(`[W] Surge: 10+ damage. Flip a coin. If heads, this attack does 100 more damage. If this Pokemon has at least 2 extra [W] Energy attached to it (in addition to this attack's cost), flip 3 coins instead, and this attack does 100 more damage for each heads.`),
  Latch: mon("[C] Aim: During your next turn, treat any tails flipped when using Latch's Zing attack as if they were heads. (Benching or evolving either Pokemon ends this effect.) | [L][C] Zing: 50 damage. Flip 2 coins. If both of them are heads, the Defending Pokemon is now Paralyzed. If either of them is tails, this attack does nothing (not even damage)."),
  Cactus: mon("[C] Shake: During your next turn, flip 4 coins instead of 2 for Cactus's Prick attack. | [C][C] Prick: 20x damage. Flip 2 coins. This attack does 20 damage times the number of heads."),
  Twice: mon("Ability: One. Whenever this Pokemon would be damaged by your opponent's attack (after applying Weakness and Resistance), flip a coin. If heads, reduce that damage by 20. | Ability: Two. If any damage is done to this Pokemon by attacks, flip a coin. If heads, reduce that damage by 30 (after applying Weakness and Resistance). | [C] Tap: 50 damage."),
  Sheller: mon("Ability: Shell. Whenever Sheller would be damaged by your opponent's attack, flip a coin until you get tails. For each heads, reduce that damage by 10. | [C] Tap: 10 damage."),
  Veiler: mon("Ability: Veil. Whenever an attack does anything to Veiler, flip a coin. If heads, prevent all effects of that attack, including damage, done to Veiler. This power stops working while Veiler is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  Puffer: mon("Ability: Puff. During your opponent's turn, if Puffer would be damaged or affected by an opponent's attack and it already has at least 1 damage counter on it, flip a coin. If heads, prevent all effects of that attack (including damage). | [C] Tap: 10 damage."),
  Fister: mon('[C] Fist: 50+ damage. Count the number of Pokemon you have in play with damage counters on them. Flip a coin. If heads, this attack does 50 damage plus 10 more damage for each of those Pokemon.'),
  Aimer: mon("[R][R] Flame: 20 damage. If your opponent has any Benched Pokemon, choose 1 of them. Flip 2 coins. For each heads, this attack does 10 damage to that Pokemon. (Don't apply Weakness and Resistance.)"),
  Coiner: mon('[C] Mix: 30 damage. Flip 2 coins. If both of them are heads, the Defending Pokemon is now Paralyzed. If only 1 is heads, the Defending Pokemon is now Asleep.'),
  Hexer: mon("[C] Hex: 20 damage. Your opponent's Active Pokemon is now Paralyzed."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on), { game } = g.room
  let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  const use = (name: string, v = g.a) => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); assert.ok(q, 'there is a question'); const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, name); v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  }
  const choose = (name: string, v = g.a) => {
    const q = g.q(v); assert.ok(q?.cards, 'there are cards to pick'); const c = q.cards.find(c => c.ok && c.front.name === name); assert.ok(c, name); v.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] })
  }
  return { ...g, pass, use, choose, flips: () => flips }
}

test('the first flip can decide what follows a run of heads', t => {
  for (const [coins, dmg, turn] of [[[false], 50, 1], [[true, false], 100, 0], [[true, true, false], 150, 0]] as const) {
    const g = match(t, ['Licky'], ['Plain'], { a: ['Fire Energy'] }, [...coins]); g.use('Lick')
    assert.equal(g.harm('Plain'), dmg); assert.equal(g.card('Plain', 1).turn, turn, coins.join()); assert.equal(g.flips(), coins.length)
  }
  for (const [coin, turn, dmg] of [[false, 2, 50], [true, 0, 100]] as const) {
    const g = match(t, ['LickyCoin'], ['Plain'], { a: ['Fire Energy'] }, [coin, false]); g.use('Lick')
    assert.equal(g.card('LickyCoin').turn, turn); assert.equal(g.harm('Plain'), dmg)
  }
})

test('a conditioned instead flip replaces the first flip and its heads bonus', t => {
  const plain = match(t, ['Surger'], ['Plain'], { a: ['Water Energy'] }, [true]); plain.use('Surge')
  assert.equal(plain.harm('Plain'), 110); assert.equal(plain.flips(), 1)
  const tails = match(t, ['Surger'], ['Plain'], { a: ['Water Energy'] }, [false]); tails.use('Surge')
  assert.equal(tails.harm('Plain'), 10)
  for (const [coins, dmg] of [[[true, false, false], 110], [[true, true, false], 210], [[false, false, false], 10]] as const) {
    const g = match(t, ['Surger'], ['Plain'], { a: ['Water Energy', 'Water Energy', 'Water Energy'] }, [...coins]); g.use('Surge')
    assert.equal(g.harm('Plain'), dmg, coins.join()); assert.equal(g.flips(), 3, 'three coins are flipped instead of one')
  }
})

test('tails count as heads only for the named attack and only next turn', t => {
  const g = match(t, ['Latch'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy'] }, [false])
  g.use('Aim'); assert.equal(g.data.turn.seat, 1)
  g.pass(g.b); assert.equal(g.data.turn.seat, 0)
  g.use('Zing'); assert.equal(g.harm('Plain'), 50); assert.equal(g.card('Plain', 1).turn, 1, 'both tails count as heads')
  assert.equal(g.flips(), 2)
  g.pass(g.b); assert.equal(g.data.turn.seat, 0)
  g.use('Zing'); assert.equal(g.harm('Plain'), 50, 'the effect has ended');
  const gone = match(t, ['Latch'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy'] }, [false])
  gone.use('Zing'); assert.equal(gone.harm('Plain'), 0, 'without Aim the tails do nothing')
  const dizzy = match(t, ['Latch'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy'] }, [false])
  dizzy.use('Aim'); dizzy.pass(dizzy.b); dizzy.card('Latch').turn = 2; dizzy.use('Zing')
  assert.equal(dizzy.harm('Latch', 0), 30, 'the confusion flip is not turned to heads'); assert.equal(dizzy.harm('Plain'), 0); assert.equal(dizzy.flips(), 1)
})

test('a lasting effect flips more coins for one named attack next turn', t => {
  const g = match(t, ['Cactus'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }, [true, true, false, false, true, false])
  g.use('Shake'); g.pass(g.b)
  const before = g.flips(); g.use('Prick'); assert.equal(g.harm('Plain'), 40); assert.equal(g.flips() - before, 4)
  g.pass(g.b); const then = g.flips(); g.use('Prick'); assert.equal(g.harm('Plain'), 60); assert.equal(g.flips() - then, 2, 'it is over after the next turn')
})

test('flipping until tails reduces damage by ten for each heads', t => {
  for (const [coins, dmg, n] of [[[true, true, false], 30, 3], [[true, false], 40, 2], [[false], 50, 1]] as const) {
    const g = match(t, ['Plain', 'Next'], ['Sheller'], { a: ['Fire Energy'] }, [...coins]); g.use('Tap', g.a)
    assert.equal(g.harm('Sheller'), dmg); assert.equal(g.flips(), n)
  }
})

test('a heads can prevent every effect of an attack, and one coin is flipped for all of it', t => {
  for (const [head, dmg, turn, n] of [[true, 0, 0, 1], [false, 20, 1, 1]] as const) {
    const g = match(t, ['Hexer'], ['Veiler'], { a: ['Fire Energy'] }, [head]); g.use('Hex')
    assert.equal(g.harm('Veiler'), dmg); assert.equal(g.card('Veiler', 1).turn, turn); assert.equal(g.flips(), n)
  }
  const asleep = match(t, ['Hexer'], ['Veiler'], { a: ['Fire Energy'] }, [true]); asleep.card('Veiler', 1).turn = 3; asleep.use('Hex')
  assert.equal(asleep.harm('Veiler'), 20, 'the power stops while Asleep'); assert.equal(asleep.flips(), 0)
})

test('a body that needs a damage counter checks the card before the attack', t => {
  const g = match(t, ['Hexer'], ['Puffer'], { a: ['Fire Energy'] }, [true, false])
  g.card('Puffer', 1).counters.white = 1; g.use('Hex')
  assert.equal(g.harm('Puffer'), 10); assert.equal(g.card('Puffer', 1).turn, 0, 'the condition is prevented too'); assert.equal(g.flips(), 1)
  const tails = match(t, ['Hexer'], ['Puffer'], { a: ['Fire Energy'] }, [false]); tails.card('Puffer', 1).counters.white = 1; tails.use('Hex')
  assert.equal(tails.harm('Puffer'), 30); assert.equal(tails.card('Puffer', 1).turn, 1)
  const fresh = match(t, ['Hexer'], ['Puffer'], { a: ['Fire Energy'] }, [true, false]); fresh.use('Hex')
  assert.equal(fresh.harm('Puffer'), 20, 'without a counter first it does not trigger, even after it takes damage'); assert.equal(fresh.card('Puffer', 1).turn, 1); assert.equal(fresh.flips(), 0)
})

test('the number of damaged Pokemon adds to damage on heads', t => {
  for (const [counters, head, dmg] of [[0, true, 50], [1, true, 60], [2, true, 70], [2, false, 50]] as const) {
    const g = match(t, ['Fister', 'Next', 'Other'], ['Plain'], { a: ['Fire Energy'] }, [head])
    if (counters >= 1) g.card('Fister').counters.white = 1
    if (counters >= 2) g.card('Next').counters.white = 1
    g.use('Fist'); assert.equal(g.harm('Plain'), dmg, `${counters} damaged, head ${head}`)
  }
})

test('two coins may give a chosen Benched Pokemon damage for each heads', t => {
  const g = match(t, ['Aimer'], ['Plain', 'Next', 'Other'], { a: ['Fire Energy', 'Fire Energy'] }, [true, true])
  g.use('Flame'); g.choose('Next'); assert.equal(g.harm('Plain'), 20); assert.equal(g.harm('Next'), 20); assert.equal(g.harm('Other'), 0)
  const none = match(t, ['Aimer'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }, [false]); none.use('Flame'); assert.equal(none.harm('Plain'), 20); assert.equal(none.flips(), 0)
})

test('one of two coins is heads means only one', t => {
  for (const [coins, turn] of [[[true, true], 1], [[true, false], 3]] as const) {
    const g = match(t, ['Coiner'], ['Plain'], { a: ['Fire Energy'] }, [...coins]); g.use('Mix'); assert.equal(g.card('Plain', 1).turn, turn); assert.equal(g.harm('Plain'), 30)
  }
})

test('unambiguous slips of old card data are still read', () => {
  for (const text of [
    '[C] Zap: 10 damage. Flip a coin. If tails. This Pokemon does 10 damage to itself.',
    '[C] Zap: 10 damage. Flip a coin. If tail, discard all [R] Energy attached to this Pokemon.',
    '[C] Zap: 10x damage. Flip 2 coins. This attack does 10 damage times the number of heads. If both of them are ails, the Defending Pokemon is now Confused and Poisoned.',
    "[C] Zap: 10x damage. Your opponent flips a coin for each of their Benched Pokemon. This attack does 10 damage times the number of tails. This attacks damage isn't affected by Weakness or Resistance.",
  ]) assert.equal(readPokemon({ name: 'Zed', text, hp: '100' })[0].kind, 'attack', text)
})

test('of two coins that make damage less, only the one with heads counts', t => {
  for (const [one, two, dmg] of [[true, false, 30], [false, true, 20], [true, true, 0], [false, false, 50]] as const) {
    const g = match(t, ['Plain', 'Next'], ['Twice'], { a: ['Fire Energy'] }, [one, two]); g.use('Tap', g.a); assert.equal(g.harm('Twice'), dmg)
  }
})
