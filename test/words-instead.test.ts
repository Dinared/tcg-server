import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text }), tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const energy = (type: string) => ({ Stage: 'Energy - Special', Text: `This card provides [${type}] Energy.` })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Wet: mon(undefined, { Type: 'Water' }), Wisp: mon(), Ally: mon(),
  Mottle: mon('[C] Slip: Move 2 damage counter from Mottle to the Defending Pokemon. If Wisp is anywhere under Mottle, move 4 damage counters instead.', { Stage: 'Stage 1 - Wisp' }),
  Glim: mon('[C] Shove: 30 damage. Discard a random card from your opponent\'s hand. If this Pokemon evolved from Wisp during this turn, discard 2 cards instead of 1.', { Stage: 'Stage 1 - Wisp' }),
  Boon: supporter('Draw a card.'), Knuckle: tool('It holds.'), Tinder: energy('R'), Damp: energy('W'),
  Fizz: mon("[C] Whir: Put 4 damage counters on your opponent's Pokemon in any way you like. If you played Boon from your hand during this turn, put 9 damage counters on them instead."),
  Sprig: mon("[C] Whir: Put 2 damage counters on your opponent's Pokemon in any way you like. If this Pokemon has any [R] Energy cards attached to it, put 4 damage counters instead."),
  Tock: mon("[C] Whir: Put 4 damage counters on your opponent's Pokemon in any way you like. If your opponent has exactly 3 Prize cards remaining, put 12 damage counters on them instead."),
  Vex: mon("[R][+] Grand GX: Put 10 damage counters on your opponent's Pokemon in any way you like. If this Pokemon has at least 3 extra Energy attached to it (in addition to this attack's cost), put 20 damage counters on them instead. (You can't use more than 1 GX attack in a game.)"),
  Jolt: mon('[C] Surge: 30x damage. Flip 2 coins. This attack does 30 damage for each heads. If this Pokemon has a Pokemon Tool card attached to it, flip 6 coins instead.'),
  Drift: mon("[C] Dump: Discard the top card of your opponent's deck. If you played Boon from your hand during this turn, discard the top 5 cards instead."),
  Ward: mon("[C] Shard: Choose 1 of your Pokemon. This attack does 10 damage to that Pokemon. If you have Ally in play, this attack does 40 damage to that Pokemon instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Quill: mon('[C] Hum: Draw a card. If you have Quill in play, draw 2 cards instead.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const stock = (seat: number, n: number) => add(Array<string>(n).fill('Plain'), seat, 'Prizes')
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const pick = (name: string, seat = 0) => { const v = seat ? g.b : g.a, q = g.q(v)!; const c = q.cards!.find(c => c.ok && c.front.name === name)!; assert.ok(c, name); v.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] }) }
  const spread = (n: number, names: string[]) => { for (let i = 0; i < n; i++) pick(names[i % names.length]) }
  const grow = (from: string, to: string) => { add([to], 0, HAND); const hand = g.data.seats[0].piles[HAND].find(c => g.data.prints[c.print].name === to)!, on = g.card(from).id; g.a.do({ do: 'allow' }); g.a.do({ do: 'evolve', id: hand.id, on }); delete g.data.allow }
  const harm = (name: string, seat = 1) => (g.card(name, seat)?.counters.white ?? 0) * 10
  return { ...g, game, rules, pile, add, stock, play, go, pick, spread, grow, harm, flips: () => flips }
}

test('spread damage counters change only when the named card was played this turn', t => {
  for (const played of [false, true]) {
    const g = match(t, ['Fizz'], ['Plain', 'Next', 'Wet'], { a: ['Tinder'] }, ['Boon']); if (played) g.play('Boon'); g.go()
    const names = played ? ['Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Next', 'Next', 'Wet', 'Wet'] : ['Plain', 'Plain', 'Next', 'Wet']
    g.spread(names.length, names)
    const counts = ['Plain', 'Next', 'Wet'].map(n => g.harm(n)); assert.equal(counts.reduce((a, b) => a + b, 0), played ? 90 : 40); assert.deepEqual(counts, played ? [50, 20, 20] : [20, 10, 10]); assert.equal(g.harm('Fizz', 0), 0)
  }
})

test('attached Energy and Prize cards give the other number of counters', t => {
  for (const [energy, n] of [['Tinder', 4], ['Damp', 2]] as const) { const g = match(t, ['Sprig'], ['Plain', 'Next'], { a: [energy] }); g.go(); g.spread(n, ['Next', 'Plain']); assert.equal(g.harm('Plain') + g.harm('Next'), n * 10) }
  for (const [left, n] of [[3, 12], [4, 4]] as const) { const g = match(t, ['Tock'], ['Plain', 'Next'], { a: ['Tinder'] }); g.stock(1, left); g.stock(0, 3); g.go(); g.spread(n, ['Next', 'Plain']); assert.equal(g.harm('Plain') + g.harm('Next'), n * 10) }
})

test('extra Energy changes counters for a GX attack and still reads its rule', t => {
  for (const [on, n] of [[['Tinder'], 10], [['Tinder', 'Tinder', 'Tinder', 'Tinder'], 20]] as const) { const g = match(t, ['Vex'], ['Plain', 'Next'], { a: [...on] }); g.go(); g.spread(n, ['Plain', 'Next']); assert.equal(g.harm('Plain') + g.harm('Next'), n * 10); assert.equal(g.harm('Vex', 0), 0) }
})

test('moving damage counters uses the other number only with the named card under it', t => {
  for (const under of [false, true]) {
    const g = match(t, under ? ['Wisp'] : ['Mottle', 'Wisp'], ['Plain', 'Next'], { a: ['Tinder'] }); if (under) g.grow('Wisp', 'Mottle'); g.card('Mottle').counters.white = 5; g.go()
    assert.equal(g.harm('Mottle', 0), under ? 10 : 30); assert.equal(g.harm('Plain'), under ? 40 : 20); assert.equal(g.harm('Next'), 0)
  }
  const g = match(t, ['Wisp'], ['Plain'], { a: ['Tinder'] }); g.grow('Wisp', 'Mottle'); g.card('Mottle').counters.white = 2; g.go(); assert.equal(g.harm('Mottle', 0), 0); assert.equal(g.harm('Plain'), 20, 'only what is there moves')
})

test('a Tool makes the attack flip more coins, and only its own', t => {
  const cases: [{ a?: string[]; b?: string[] }, number, boolean[]][] = [[{ a: ['Tinder'] }, 2, [true, true]], [{ a: ['Tinder', 'Knuckle'] }, 6, [true, true, true, false, false, false]], [{ a: ['Tinder'], b: ['Knuckle'] }, 2, [true, false]]]
  for (const [on, n, coins] of cases) {
    const g = match(t, ['Jolt'], ['Plain'], on, [], coins); g.go(); assert.equal(g.flips(), n); assert.equal(g.harm('Plain'), coins.filter(Boolean).length * 30)
  }
})

test('a random discard takes the other number only when it evolved this turn', t => {
  for (const evolved of [false, true]) {
    const g = match(t, evolved ? ['Wisp'] : ['Glim'], ['Plain', 'Next'], { a: ['Tinder'] }); if (evolved) g.grow('Wisp', 'Glim'); g.add(['Third', 'Wet', 'Plain', 'Next'], 1, HAND); g.go()
    assert.equal(g.pile(HAND, 1).length, evolved ? 2 : 3); assert.equal(g.pile(g.rules.discard!, 1).length, evolved ? 2 : 1); assert.equal(g.pile(g.rules.discard!, 0).length, 0)
  }
  const g = match(t, ['Wisp'], ['Plain'], { a: ['Tinder'] }); g.grow('Wisp', 'Glim'); g.go(); assert.equal(g.pile(HAND, 1).length, 0, 'nothing to discard')
})

test('a mill takes the other number from the right deck', t => {
  for (const played of [false, true]) {
    const g = match(t, ['Drift'], ['Plain'], { a: ['Tinder'] }, ['Boon']); g.add(Array<string>(8).fill('Next'), 1); g.add(Array<string>(4).fill('Third'), 0)
    if (played) g.play('Boon'); const mine = g.pile(g.rules.deck!, 0).length; g.go()
    assert.equal(g.pile(g.rules.discard!, 1).length, played ? 5 : 1)
    assert.equal(g.pile(g.rules.deck!, 1).length, played ? 2 : 6, 'and then the next turn draws one')
    assert.equal(g.pile(g.rules.deck!, 0).length, mine)
  }
  const g = match(t, ['Drift'], ['Plain'], { a: ['Tinder'] }, ['Boon']); g.play('Boon'); g.add(['Next', 'Next'], 1); g.go(); assert.equal(g.pile(g.rules.deck!, 1).length, 0); assert.equal(g.pile(g.rules.discard!, 1).length, 2)
})

test('damage to one chosen Pokémon changes with a card in play', t => {
  for (const [place, n] of [['yours', 40], ['none', 10], ['theirs', 10], ['hand', 10]] as const) {
    const anns = ['Ward', 'Plain', 'Next'], bobs = place === 'theirs' ? ['Plain', 'Ally'] : ['Plain']; if (place === 'yours') anns.push('Ally')
    const g = match(t, anns, bobs, { a: ['Tinder'] }, place === 'hand' ? ['Ally'] : []); g.go(); g.pick('Next'); assert.equal(g.harm('Next', 0), n, place); assert.equal(g.harm('Plain', 0), 0); assert.equal(g.harm('Ward', 0), 0)
  }
})

test('drawing more when this Pokémon is in play', t => {
  const g = match(t, ['Quill'], ['Plain'], { a: ['Tinder'] }); g.add(Array<string>(4).fill('Next'), 0); const had = g.a.hand().length; g.go(); assert.equal(g.a.hand().length, had + 2)
})
