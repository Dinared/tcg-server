import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const SKITTER = `[C] Skitter: 40 damage. Flip 2 coins. For each tails, do 10 damage to each of your own Benched Pokemon. ${PLAIN}`
const LIQUID = "Poke-Body: Extra Liquid. Each player's Pokemon-ex can't use any Poke-Powers and pays [C] more Energy to use its attacks. Each Pokemon can't be affected by more than 1 Extra Liquid Poke-Body."

const CARDS: Record<string, Record<string, string>> = {
  Veil: mon(`Poke-Power: Aurora Veil. As long as Veil is your Active Pokemon, your Benched Pokemon do not take damage from and are not affected by attacks. This power cannot be used if Veil is affected by a Special Condition. | ${SKITTER}`),
  Plain: mon(SKITTER),
  Shocker: mon(`[C] Shock: 40 damage. This Pokemon is now Paralyzed. Flip 2 coins. For each tails, do 10 damage to each of your own Benched Pokemon. ${PLAIN} | Poke-Power: Aurora Veil. As long as Shocker is your Active Pokemon, your Benched Pokemon do not take damage from and are not affected by attacks. This power cannot be used if Shocker is affected by a Special Condition.`),
  Ally: mon(undefined, { Type: 'Water' }), Target: mon(undefined, { Type: 'Water' }),
  Chroma: mon('[C] Scratch: 20 damage. | Ability: Chromashift. This Pokemon is the same type as any basic Energy attached to it. (If it has 2 or more different types of basic Energy attached, this Pokemon is each of those types.)', { Type: 'Fire' }),
  Weak: mon('[C] Plain: 20 damage.', { Type: 'Fire', Weakness: 'Water x2' }),
  'Ex One ex': mon(`[C] Hit: 10 damage. | ${LIQUID}`, { Stage: 'Basic (ex)' }),
  'Ex Two ex': mon(`[C] Hit: 10 damage. | ${LIQUID}`, { Stage: 'Basic (ex)' }),
  Wisher: mon('Poke-Power: Wish. Once during your turn (before your attack), you may draw a card. | [C] Hit: 10 damage.'),
  'Wisher ex': mon('Poke-Power: Wish. Once during your turn (before your attack), you may draw a card. | [C] Hit: 10 damage.', { Stage: 'Basic (ex)' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}

/** Ann attacks with her Active Pokémon, answering the attack question as the player would. */
function attack(t: TestContext, names: string[], bobs: string[], energy: string[], coins: boolean[]) {
  const g = match(t, CARDS, names, bobs, { a: energy })
  g.room.game.coin = (() => { let i = 0; return () => coins[Math.min(i++, coins.length - 1)] })() as typeof g.room.game.coin
  g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
  return g
}

test('an Active Aurora Veil keeps the Benched Pokémon out of attacks, including its own', t => {
  const g = attack(t, ['Veil', 'Ally'], ['Target'], ['Fire Energy'], [false, false])
  assert.equal(g.harm('Ally', 0), 0, 'two tails would do 20 to the Bench, but the power stops it')
  assert.equal(g.harm('Target', 1), 40, 'the attack itself still does its damage')
})

test('without the power the same attack hits the Bench', t => {
  const g = attack(t, ['Plain', 'Ally'], ['Target'], ['Fire Energy'], [false, false])
  assert.equal(g.harm('Ally', 0), 20)
})

test('a Veil that is Paralyzed by its own attack stops protecting the Bench', t => {
  const g = attack(t, ['Shocker', 'Ally'], ['Target'], ['Fire Energy'], [false, false])
  assert.equal(g.harm('Ally', 0), 20, 'the Special Condition comes before the Bench is hit, so the power no longer works')
})

test('a Veil on the Bench protects nothing', t => {
  const g = attack(t, ['Plain', 'Ally', 'Veil'], ['Target'], ['Fire Energy'], [false, false])
  assert.equal(g.harm('Ally', 0), 20)
  assert.equal(g.harm('Veil', 0), 20, 'the Veil is not Active, so it is hurt too')
})

/** Ann's Active attacks Bob's Active, which is weak to Water. Its damage shows what type the attacker has now. */
function strike(t: TestContext, energy: string[]) {
  const g = match(t, CARDS, ['Chroma'], ['Weak'], { a: energy })
  g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
  return g.harm('Weak', 1)
}

test('a Pokémon with basic Energy takes the type of that Energy, and does not keep its printed type', t => {
  assert.equal(strike(t, ['Water Energy']), 40, 'Water Energy makes it Water, so the Water weakness doubles the damage')
  assert.equal(strike(t, ['Fire Energy']), 20, 'Fire Energy makes it Fire only: no weakness')
  assert.equal(strike(t, ['Fire Energy', 'Water Energy']), 40, 'with two types it is each of them, so the Water weakness applies')
})

test('Extra Liquid: a Pokémon-ex pays one more Energy, and two copies count once', t => {
  const short = attack(t, ['Ex One ex'], ['Target'], ['Fire Energy'], [true])
  assert.equal(short.harm('Target', 1), 0, 'one Energy is not enough for an attack that costs one more')
  const enough = attack(t, ['Ex One ex'], ['Target'], ['Fire Energy', 'Fire Energy'], [true])
  assert.equal(enough.harm('Target', 1), 10)
  const both = attack(t, ['Ex One ex'], ['Ex Two ex'], ['Fire Energy', 'Fire Energy'], [true])
  assert.equal(both.harm('Ex Two ex', 1), 10, 'with a copy on each side the cost still rises by one, not two')
})

test('Extra Liquid: a Pokémon-ex cannot use its Poke-Power, while the same Pokémon without the ex can', t => {
  for (const [name, draws] of [['Wisher ex', 0], ['Wisher', 1]] as const) {
    const g = match(t, CARDS, [name, 'Ex One ex'], ['Target'], {})
    g.room.game.add(0, [{ plugin: 'pokemon', name: 'Target', set: '', faces: ['x'], fields: CARDS.Target }], 'Deck', 'x')
    const before = g.a.hand().length
    g.a.do({ do: 'ability', id: g.card(name).id })
    for (let i = 0; i < 4 && g.q(); i++) { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value }) }
    assert.equal(g.a.hand().length - before, draws, `${name}: the power draws ${draws} card(s)`)
  }
})

const STADIUM = (Text = 'Nothing happens.') => ({ Stage: 'Trainer - Stadium', Text })
Object.assign(CARDS, {
  Teleporter: mon('Ability: Teleport Room. Once during your turn (before your attack), you may discard any Stadium card in play. If you do, put a Stadium card with a different name from your discard pile into play. | [C] Hit: 10 damage.'),
  'Field A': STADIUM(), 'Field B': STADIUM(), 'Field A copy': STADIUM(),
})

/** Puts a Stadium card into play from Ann's hand, and the given cards into the discard pile. */
function stadiums(t: TestContext, inPlay: string | undefined, discarded: string[]) {
  const g = match(t, CARDS, ['Teleporter'], ['Target'], {}, inPlay ? [inPlay] : [])
  if (inPlay) g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === inPlay)!.id], zone: '*Stadium', at: 'top' })
  g.room.game.add(0, discarded.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.discard!, 'x')
  return g
}
const shared = (g: ReturnType<typeof stadiums>, zone: string) => (g.data.shared[zone] ?? []).map(c => g.data.prints[c.print].name)
const discardNames = (g: ReturnType<typeof stadiums>) => (g.data.seats[0].piles[g.room.game.rules.discard!] ?? []).map(c => g.data.prints[c.print].name)

test('Teleport Room swaps the Stadium in play for one with a different name from the discard pile', t => {
  const g = stadiums(t, 'Field A', ['Field B'])
  g.a.do({ do: 'ability', id: g.card('Teleporter').id })
  for (let i = 0; i < 4 && g.q(); i++) {
    const q = g.q()!
    const card = q.cards?.find(c => c.ok && c.front.name === 'Field B')
    g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value, ...(q.cards ? { ids: [card!.id] } : {}) })
  }
  assert.deepEqual(shared(g, '*Stadium'), ['Field B'], 'the different-name card comes into play')
  assert.deepEqual(discardNames(g), ['Field A'], 'the card that was in play goes to the discard pile')
})

test('neither the Stadium just discarded nor a copy of it can come back', t => {
  const g = stadiums(t, 'Field A', ['Field A', 'Field B']), offered: string[][] = []
  g.a.do({ do: 'ability', id: g.card('Teleporter').id })
  for (let i = 0; i < 4 && g.q(); i++) {
    const q = g.q()!; if (q.cards) offered.push(q.cards.filter(c => c.ok).map(c => c.front.name))
    g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value, ...(q.cards ? { ids: [q.cards.find(c => c.ok)!.id] } : {}) })
  }
  assert.deepEqual(offered, [], 'only one card is left to take, so nobody is asked'); assert.deepEqual(shared(g, '*Stadium'), ['Field B']); assert.deepEqual(discardNames(g), ['Field A', 'Field A'])
})

test('Teleport Room with no Stadium in play has nothing to discard, so the discard pile stays as it was', t => {
  const g = stadiums(t, undefined, ['Field B'])
  g.a.do({ do: 'ability', id: g.card('Teleporter').id })
  for (let i = 0; i < 4 && g.q(); i++) { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value }) }
  assert.deepEqual(shared(g, '*Stadium'), [], 'no Stadium comes into play')
  assert.deepEqual(discardNames(g), ['Field B'])
})
