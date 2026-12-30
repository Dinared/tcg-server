import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)", AGAIN = '(You can choose the same Pokemon more than once.)', FOE = 'the Defending Pokemon'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Heavy: mon(undefined, { 'Retreat Cost': '3' }), Weak: mon(undefined, { Weakness: 'Fire x2' }), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Pair Energy': { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' }, Strap: { Stage: 'Trainer - Pokemon Tool', Text: 'It holds.' }, Balloon: { Stage: 'Trainer - Pokemon Tool', Text: "The Retreat Cost of the Pokemon this card is attached to is [C][C] less." },
  Colors: mon('[C] Colors: 30x damage. This attack does 30 damage for each type of basic Energy attached to this Pokemon.'), Basics: mon('[C] Basics: 10+ damage. This attack does 20 more damage for each basic Energy attached to this Pokemon.'), Spare: mon("[C] Spare: 10+ damage. Does 10 damage plus 20 more damage for each basic Energy attached to Spare but not used to pay for this attack's Energy cost. You can't add more than 40 damage in this way."), Both: mon(`[C] Both: 10x damage. Does 10 damage times the amount of Energy attached to Both and ${FOE}.`),
  Unprinted: mon('[C] Count: Does 20 damage plus 10 more damage for each Energy attached to Unprinted.'), Friends: mon('[C] Friends: 10x damage. This attack does 10 damage for each of your Friends and Next in play.'), Knot: mon(`[C] Knot: 10+ damage. Does 10 damage plus 20 more damage for each [C] Energy in ${FOE}'s Retreat Cost (after applying effects to the Retreat Cost).`), Half: mon(`[C] Half: ? damage. Does damage to ${FOE} equal to half ${FOE}'s remaining HP (rounded up to the nearest 10).`),
  Lash: mon(`[C] Lash: This attack does 20 damage to 1 of your opponent's Benched Pokemon for each damage counter on that Pokemon. ${PLAIN}`), Aim: mon("[C] Aim: Choose 1 of your opponent's Pokemon and flip 3 coins. This attack does 10 damage times the number of heads to that Pokemon. Don't apply Weakness and Resistance for this attack."), Salvo: mon(`[C] Salvo: Choose 1 of your opponent's Pokemon 3 times. ${AGAIN} For each time you chose a Pokemon, do 20 damage to it. This damage isn't affected by Weakness or Resistance.`), Rain: mon(`[C] Rain: Discard any amount of [W] Energy from this Pokemon. Then, for each Energy card you discarded in this way, choose 1 of your opponent's Pokemon and do 30 damage to it. ${AGAIN} This damage isn't affected by Weakness or Resistance.`),
  Spite: mon('[C] Spite: 20x damage. Put up to 3 damage counters on this Pokemon. This attack does 20 damage for each damage counter you placed in this way.'), Queen: mon('[C] Orders: 20+ damage. You may discard any number of your Benched Pokemon. This attack does 40 more damage for each Benched Pokemon you discarded in this way.'), Burst: mon('[C] Burst: 20+ damage. You may discard up to 2 basic [R] Energy or up to 2 basic [W] Energy from this Pokemon. This attack does 80 more damage for each card you discarded in this way.'),
  Drain: mon(`[C] Drain: 50 damage. Remove a number of damage counters from Drain equal to half the damage done to ${FOE} (after applying Weakness and Resistance) (rounded up to the nearest 10). If Drain has fewer damage counters than that, remove all of them.`), Trade: mon(`[C] Trade: Switch the number of damage counters on Trade with the number of damage counters on ${FOE} (even if it would Knock Out either Pokemon). (It's okay if 1 of the Pokemon has no damage counters on it.)`), Shift: mon("[C] Shift: Move any number of damage counters on your opponent's Pokemon to their other Pokemon in any way you like."), Twofold: mon("[C] Twofold: Double the number of damage counters on each of your opponent's Pokemon."),
  Bench: mon("[C] Bench: 20x damage. Your opponent flips a coin for each of their Benched Pokemon. This attack does 20 damage times the number of tails."), Cap: mon('[C] Cap: 40x damage. Flip a number of coins equal to the number of Energy attached to Cap. This attack does 40 damage times the number of heads. You can\'t flip more than 2 coins in this way.'), Tails: mon('[C] Tails: 50 damage. Flip 3 coins. For each tails, discard an Energy from this Pokemon.'), Alone: mon('[C] Alone: 30+ damage. If you have fewer Pokemon in play than your opponent, this attack does 60 more damage for each Pokemon fewer you have in play.'), Even: mon(`[C] Even: 40 damage. This attack can't be used unless Even and ${FOE} have the same number of Energy cards attached to them.`), Sting: mon("[C] Sting: Put damage counters on 1 of your opponent's Pokemon until its remaining HP is 100."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const say = (port: string, value?: number) => { const q = g.q()!; assert.ok(q, 'nothing is asked'); g.a.do({ do: 'answer', step: q.step, port, value: value ?? q.choices.find(c => c.port === port)?.value }) }
  return { ...g, go, say, flips: () => flips, hurt: (name: string, n: number, seat = 1) => { g.card(name, seat).counters.white = n } }
}
const does = (g: ReturnType<typeof match>, foe = 'Plain') => { g.go(); assert.ok(!g.q(), g.q()?.text); return g.harm(foe) }

test('Energy is counted by its types, by its cards or by what it provides', t => {
  const a = ['Fire Energy', 'Fire Energy', 'Water Energy', 'Pair Energy']
  for (const [who, n] of [['Colors', 60], ['Basics', 70], ['Unprinted', 70]] as const) assert.equal(does(match(t, [who], ['Plain'], { a })), n, who)
  assert.equal(does(match(t, ['Both'], ['Plain'], { a, b: ['Pair Energy'] })), 70)
})
test('what pays for an attack is not counted, and there is a limit', t => {
  for (const [a, n] of [[['Fire Energy'], 10], [['Fire Energy', 'Fire Energy'], 30], [['Fire Energy', 'Pair Energy'], 30], [Array<string>(5).fill('Fire Energy'), 50]] as const) assert.equal(does(match(t, ['Spare'], ['Plain'], { a: [...a] })), n)
})
test('Pokémon with several names are counted, the card itself too', t => assert.equal(does(match(t, ['Friends', 'Next', 'Next', 'Wet'], ['Plain', 'Next'], { a: ['Fire Energy'] })), 30))
test('a Retreat Cost is counted as it is now', t => {
  assert.equal(does(match(t, ['Knot'], ['Heavy'], { a: ['Fire Energy'] }), 'Heavy'), 70); assert.equal(does(match(t, ['Knot'], ['Heavy'], { a: ['Fire Energy'], b: ['Balloon'] }), 'Heavy'), 30)
})
test('half of the HP that are left', t => { const g = match(t, ['Half'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Plain', 5); assert.equal(does(g), 130) })
test('damage for what is on the one that is chosen', t => {
  const g = match(t, ['Lash'], ['Plain', 'Next', 'Wet'], { a: ['Fire Energy'] }); g.hurt('Next', 3); g.hurt('Wet', 1); g.go(); g.pick('Next'); assert.deepEqual([g.harm('Plain'), g.harm('Next'), g.harm('Wet')], [0, 90, 10])
  const h = match(t, ['Sting'], ['Plain', 'Next'], { a: ['Fire Energy'] }); h.hurt('Plain', 3); h.go(); h.pick('Next'); assert.deepEqual([h.harm('Plain'), h.harm('Next')], [30, 100])
})
test('one is chosen before the coins are flipped, and Weakness is left out', t => {
  const g = match(t, ['Aim'], ['Weak', 'Next'], { a: ['Fire Energy'] }, [true, true, false]); g.go(); assert.equal(g.flips(), 0); g.pick('Weak'); assert.equal(g.flips(), 3); assert.equal(g.harm('Weak'), 20)
})
test('damage is shared out one after the other, and adds up', t => {
  const g = match(t, ['Salvo'], ['Weak', 'Next'], { a: ['Fire Energy'] }); g.go(); g.pick('Weak'); g.pick('Next'); assert.equal(g.harm('Weak'), 0, 'not before all are chosen'); g.pick('Weak'); assert.ok(!g.q()); assert.deepEqual([g.harm('Weak'), g.harm('Next')], [40, 20])
  assert.equal(does(match(t, ['Salvo'], ['Plain'], { a: ['Fire Energy'] })), 60, 'there is only one')
  const r = match(t, ['Rain'], ['Plain', 'Next'], { a: ['Fire Energy', 'Water Energy', 'Water Energy'] }); r.go(); r.pick('Water Energy', 'Water Energy'); r.pick('Next'); r.pick('Next'); assert.ok(!r.q()); assert.equal(r.harm('Next'), 60)
  const n = match(t, ['Rain'], ['Plain', 'Next'], { a: ['Water Energy'] }); n.go(); n.pick(); assert.ok(!n.q()); assert.equal(n.harm('Next'), 0)
})
test('damage counters, Pokémon or Energy are given up for more damage', t => {
  for (const n of [0, 2]) { const g = match(t, ['Spite'], ['Plain'], { a: ['Fire Energy'] }); g.go(); assert.equal(g.q()!.choices.length, 4); g.say('n', n); assert.deepEqual([g.harm('Spite', 0), g.harm('Plain')], [n * 10, n * 20]) }
  const q = match(t, ['Queen', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy'] }); q.go(); q.say('yes'); q.pick('Next', 'Wet'); assert.equal(q.harm('Plain'), 100); assert.ok(!q.card('Next') && !q.card('Wet')); const no = match(t, ['Queen', 'Next'], ['Plain'], { a: ['Fire Energy'] }); no.go(); no.say('no'); assert.equal(no.harm('Plain'), 20); assert.ok(no.card('Next'))
  const b = match(t, ['Burst'], ['Plain'], { a: ['Fire Energy', 'Water Energy', 'Water Energy'] }); b.go(); b.say('yes'); assert.deepEqual(b.q()!.choices.map(c => c.label), ['Fire Energy', 'Water Energy']); b.say('choose', 2); assert.ok(b.q()!.cards!.every(c => c.front.name === 'Water Energy')); b.pick('Water Energy', 'Water Energy'); assert.equal(b.harm('Plain'), 180); assert.ok(b.card('Fire Energy'))
})
test('half of the damage that was done is healed', t => { const g = match(t, ['Drain'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Drain', 6, 0); assert.equal(does(g), 50); assert.equal(g.harm('Drain', 0), 30) })
test('damage counters change places, double, or go on as long as one likes', t => {
  const g = match(t, ['Trade'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Trade', 7, 0); g.hurt('Plain', 2); g.go(); assert.deepEqual([g.harm('Trade', 0), g.harm('Plain')], [20, 70])
  const d = match(t, ['Twofold'], ['Plain', 'Next', 'Wet'], { a: ['Fire Energy'] }); d.hurt('Plain', 2); d.hurt('Next', 3); d.go(); assert.deepEqual(['Plain', 'Next', 'Wet'].map(n => d.harm(n)), [40, 60, 0])
  const s = match(t, ['Shift'], ['Plain', 'Next'], { a: ['Fire Energy'] }); s.hurt('Plain', 3); s.hurt('Next', 1); s.go(); s.pick('Plain'); s.say('n', 2); assert.deepEqual([s.harm('Plain'), s.harm('Next')], [10, 30]); s.pick('Next'); s.say('n', 3); s.pick(); assert.ok(!s.q()); assert.deepEqual([s.harm('Plain'), s.harm('Next')], [40, 0])
})
test('coins: tails count, somebody else flips, and there is a limit', t => {
  assert.equal(does(match(t, ['Bench'], ['Plain', 'Next', 'Wet', 'Heavy'], { a: ['Fire Energy'] }, [false, true, false])), 40)
  const c = match(t, ['Cap'], ['Plain'], { a: Array<string>(4).fill('Fire Energy') }); assert.equal(does(c), 80); assert.equal(c.flips(), 2)
  const l = match(t, ['Tails'], ['Plain'], { a: Array<string>(3).fill('Fire Energy') }, [false, true, false]); l.go(); l.pick('Fire Energy'); l.pick('Fire Energy'); assert.ok(!l.q()); assert.equal(l.harm('Plain'), 50); assert.equal(l.data.table.filter(q => q.on).length, 1)
})
test('both sides are compared', t => {
  assert.equal(does(match(t, ['Alone'], ['Plain', 'Next', 'Wet'], { a: ['Fire Energy'] })), 150); assert.equal(does(match(t, ['Alone', 'Next'], ['Plain'], { a: ['Fire Energy'] })), 30)
  assert.equal(does(match(t, ['Even'], ['Plain'], { a: ['Fire Energy'], b: ['Pair Energy'] })), 40, 'cards, and not what they provide'); const g = match(t, ['Even'], ['Plain'], { a: ['Fire Energy'] }); g.a.do({ do: 'attack' }); assert.ok(!g.q()); assert.equal(g.harm('Plain'), 0)
})
test('what cannot be counted exactly stays unread', () => {
  for (const text of [
    `[C] Odd: 20 damage. Put damage counters on ${FOE} equal to the number of damage counters on 1 of your Benched Pokemon.`, '[C] Odd: 10x damage. Does 10 damage times the number of Nexts you have in play.',
    '[C] Odd: 30x damage. Discard all Energy attached to this Pokemon. This attack does 30 damage times the number of [R] Energy cards you discarded.',
  ]) assert.equal(readPokemon({ name: 'Odd', text, hp: '100' })[0].kind, 'manual', text)
})
test('all coins of an attack are counted together, and a cost for each heads needs that many cards', () => {
  const steps = (text: string) => { const [l] = readPokemon({ name: 'Odd', text, hp: '100' }); assert.equal(l.kind, 'attack', text); return l.kind === 'attack' ? l.steps : [] }
  assert.deepEqual(steps(`[C] Odd: For each of your opponent's Benched Pokemon, flip a coin. If heads, this attack does 20 damage to that Pokemon. ${PLAIN} Then, Odd does 10 damage times the number of tails to itself.`).at(-1), { do: 'damage', n: { each: 10, per: { count: 'tails', all: true } }, to: { who: 'this' } })
  assert.deepEqual(steps('[C] Odd: 30+ damage. Flip 2 coins. For each heads, discard a [R] Energy card attached to Odd or this attack does nothing. This attack does 30 damage plus 20 more damage for each heads.')[1], { do: 'if', test: { compare: [{ count: 'heads' }, { count: 'attached', on: { who: 'this' }, of: [{ is: 'energy', type: 'R' }] }], is: 'more' }, steps: [{ do: 'nothing' }] })
})
