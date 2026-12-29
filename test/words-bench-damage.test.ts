import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const CARDS: Record<string, Record<string, string>> = {
  Zib: mon(`[C] Skitter: 40 damage. Flip 2 coins. For each heads, do 10 damage to each of your opponent's Benched Pokemon. For each tails, do 10 damage to each of your own Benched Pokemon. ${PLAIN}`),
  Yorp: mon(`[C] Toss: 20+ damage. Flip a coin. If heads, this attack does 20 damage plus 10 more damage to the Defending Pokemon and 10 damage to each of your opponent's Benched Pokemon. ${PLAIN} If tails, this attack does 20 damage.`),
  Quill: mon(`[C] Drift: This attack does 10 damage to each of your opponent's Pokemon. Your opponent's Active Pokemon is now Confused. ${PLAIN}`),
  Mossbit: mon(`[C] Stomp: 30 damage. If a Stadium is in play, this attack also does 30 damage to each of your opponent's Benched Pokemon, and discard that Stadium. ${PLAIN}`),
  Tumble: mon(`[C] Wave: 130 damage. This attack also does 10 damage to each of your opponent's Benched Pokemon for each Prize card your opponent has taken. ${PLAIN}`),
  Wobble: mon("[C] Hum: This attack does 20 damage to each Pokemon with a Poke-Body or Poke-Power (yours and your opponent's). (Don't apply Weakness or Resistance.)"),
  Ally: mon(undefined, { Type: 'Water' }), Blip: mon(undefined, { Type: 'Water' }), Blop: mon(undefined, { Type: 'Water' }),
  Tender: mon(undefined, { Type: 'Water', Weakness: 'Fire x2' }), Squishy: mon(undefined, { Type: 'Water', Weakness: 'Fire x2' }),
  Rigid: mon(undefined, { Type: 'Water', Resistance: 'Fire -20' }), Bystander: mon(undefined, { Type: 'Water' }),
  Aura: mon('[C] Tap: 50 damage. | Poke-Body: Glow. It glows.', { Type: 'Water', Weakness: 'Fire x2' }),
  Watcher: mon('[C] Tap: 50 damage. | Poke-Power: Watch. It watches.', { Type: 'Water', Weakness: 'Fire x2' }),
  Field: { Stage: 'Trainer - Stadium', Text: 'Look around.' }, Hidden: mon(undefined, { Type: 'Water' }),
}
const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const { on = {}, hand = [], coins = [true] } = opts, g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const add = (names: string[], seat: number, zone: string) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  return { ...g, go, add }
}

test('for each heads and tails, each side of the Bench takes its share', t => {
  for (const [coins, foe, own] of [[[true, true], 20, 0], [[false, false], 0, 20], [[true, false], 10, 10]] as const) {
    const g = match(t, ['Zib', 'Ally'], ['Blip', 'Blop'], { coins: [...coins] }); g.go()
    assert.deepEqual([g.harm('Blip'), g.harm('Blop'), g.harm('Ally', 0)], [40, foe, own], coins.join())
    assert.ok(!g.q(), 'nobody is asked about Pokémon that are all hit')
  }
})

test('heads adds damage to the Active Pokémon and also hits the Bench without Weakness or Resistance', t => {
  const g = match(t, ['Yorp', 'Ally'], ['Tender', 'Squishy', 'Rigid'], { coins: [true] }); g.go()
  assert.deepEqual([g.harm('Tender'), g.harm('Squishy'), g.harm('Rigid'), g.harm('Ally', 0)], [60, 10, 10, 0])
  const h = match(t, ['Yorp'], ['Tender', 'Squishy', 'Rigid'], { coins: [false] }); h.go()
  assert.deepEqual([h.harm('Tender'), h.harm('Squishy'), h.harm('Rigid')], [40, 0, 0])
})

test('all opposing Pokémon take damage, then only the Active one is Confused', t => {
  const g = match(t, ['Quill', 'Ally'], ['Tender', 'Squishy', 'Rigid']); g.go()
  assert.deepEqual([g.harm('Tender'), g.harm('Squishy'), g.harm('Rigid'), g.harm('Ally', 0)], [20, 10, 10, 0])
  assert.equal(g.card('Tender', 1).turn, 2); assert.equal(g.card('Squishy', 1).turn ?? 0, 0)
})

test('a Stadium enables extra Bench damage, and is discarded only then', t => {
  const g = match(t, ['Mossbit', 'Ally'], ['Blip', 'Blop'], { hand: ['Field'] }); g.go()
  assert.deepEqual([g.harm('Blip'), g.harm('Blop'), g.harm('Ally', 0)], [30, 0, 0])
  const h = match(t, ['Mossbit', 'Ally'], ['Blip', 'Blop'], { hand: ['Field'] }); h.lay('Field')
  assert.equal(Object.values(h.data.shared).flat().length, 1); h.go()
  assert.deepEqual([h.harm('Blip'), h.harm('Blop'), h.harm('Ally', 0)], [30, 30, 0])
  assert.equal(Object.values(h.data.shared).flat().length, 0)
})

test('damage to each Bench Pokémon counts the Prize cards the opponent has taken, and keeps hidden cards hidden', t => {
  const g = match(t, ['Tumble', 'Ally'], ['Blip', 'Squishy', 'Rigid']); g.add(['Hidden', 'Hidden', 'Hidden', 'Hidden'], 1, 'Prizes'); g.add(['Hidden'], 1, HAND)
  g.go()
  assert.deepEqual([g.harm('Blip'), g.harm('Squishy'), g.harm('Rigid'), g.harm('Ally', 0)], [130, 20, 20, 0])
  assert.ok(!g.q(g.a) && !g.q(g.b), 'nobody has to choose')
  const said = [...g.lines(g.a), ...g.lines(g.b), ...g.notices(g.a), ...g.notices(g.b)].join('\n')
  assert.doesNotMatch(said, /Hidden/)
  const h = match(t, ['Tumble'], ['Blip', 'Squishy']); h.add(['Hidden', 'Hidden', 'Hidden', 'Hidden', 'Hidden', 'Hidden'], 1, 'Prizes'); h.go()
  assert.deepEqual([h.harm('Blip'), h.harm('Squishy')], [130, 0], 'none taken yet')
})

test('damage to every Pokémon with an ability ignores Weakness and Resistance for both sides', t => {
  const g = match(t, ['Wobble', 'Aura'], ['Watcher', 'Tender', 'Bystander']); g.go()
  assert.deepEqual([g.harm('Aura', 0), g.harm('Watcher', 1), g.harm('Tender', 1), g.harm('Bystander', 1), g.harm('Wobble', 0)], [20, 20, 0, 0, 0])
})
