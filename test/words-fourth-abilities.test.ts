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
  Porter: mon("Poke-Power: Teleportation. Once during your turn (before your attack), choose 1 of your Active Pokemon or 1 of your Benched Pokemon and switch this Pokemon with that Pokemon. This power can't be used if this Pokemon is affected by a Special Condition."),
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

test('Teleportation switches the Pokémon with the one chosen from the Bench', t => {
  const g = match(t, CARDS, ['Porter', 'Plain', 'Ally'], ['Target'], {})
  g.a.do({ do: 'ability', id: g.card('Porter').id })
  const use = g.q()!
  g.a.do({ do: 'answer', step: use.step, port: 'power', value: 0 })
  const pick = g.q()!
  g.a.do({ do: 'answer', step: pick.step, port: 'pick', ids: [pick.cards!.find(c => c.ok && c.front.name === 'Ally')!.id] })
  assert.equal(g.slot('Ally'), 'active', 'the chosen Benched Pokémon is now Active')
  assert.equal(g.slot('Porter'), 'bench', 'the Pokémon with the power goes to the Bench')
})

const once = 'Once during your turn (before your attack),'
Object.assign(CARDS, {
  Seer: mon(`Poke-Power: Read. ${once} you may search your deck for up to any 2 cards and shuffle your deck afterward. Then, put those cards on top of your deck in any order. This power can't be used if Seer is affected by a Special Condition.`),
  Mover: mon(`Poke-Power: Move. ${once} you may use this power. Discard 2 cards from your hand and choose 1 of your opponent's Active Pokemon that isn't an Evolved Pokemon. Then, your opponent switches that Pokemon with 1 of his or her Benched Pokemon. This power can't be used if Mover is affected by a Special Condition.`),
  Nurse: mon("Poke-Power: Care. Once during your turn, when you play Nurse from your hand to evolve 1 of your Pokemon, you may discard all Energy cards attached to any number of your Pokemon and remove all damage counters from those Pokemon.", { Stage: 'Stage 1 - Plain' }),
  Grown: mon(undefined, { Stage: 'Stage 1 - Plain' }),
})
type Game = ReturnType<typeof match>
const use = (g: Game, name: string) => { g.a.do({ do: 'ability', id: g.card(name).id }); if (g.q()?.choices[0]?.port === 'power') g.answer(g.a) }
const agree = (g: Game) => { const q = g.q(), c = q?.choices.find(c => c.port === 'yes'); if (c) g.a.do({ do: 'answer', step: q!.step, port: 'yes', value: c.value }) }

test('a power that switches with the Active Pokémon also works from the Bench', t => {
  const g = match(t, CARDS, ['Ally', 'Porter', 'Plain'], ['Target'], {}); use(g, 'Porter')
  assert.equal(g.slot('Porter'), 'active'); assert.equal(g.slot('Ally'), 'bench'); assert.equal(g.slot('Plain'), 'bench')
})

test('only the cards that were searched for are put in order on top of the deck', t => {
  for (const wanted of [['Ally'], ['Ally', 'Target']]) {
    const g = match(t, CARDS, ['Seer'], ['Target'], {}); g.room.game.add(0, ['Plain', 'Ally', 'Target', 'Weak'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), 'Deck', 'x')
    use(g, 'Seer'); g.pick(...wanted)
    const names = () => g.data.seats[0].piles.Deck.slice(-wanted.length).map(c => g.data.prints[c.print].name).reverse()
    if (wanted.length === 1) assert.equal(g.q(), undefined, 'one card has no order, and no other card may be seen')
    else { assert.deepEqual(g.q()!.cards!.map(c => c.front.name).sort(), ['Ally', 'Target']); g.pick('Target') }
    assert.deepEqual(names(), wanted.length === 1 ? ['Ally'] : ['Target', 'Ally'])
  }
})

test('two cards from the hand make the opponent switch, but not an Evolved Pokémon', t => {
  const g = match(t, CARDS, ['Mover'], ['Target', 'Plain'], {}, ['Ally', 'Weak']); use(g, 'Mover'); agree(g); if (g.q()) g.pick('Ally', 'Weak')
  if (g.q(g.b)) g.b.do({ do: 'answer', step: g.q(g.b)!.step, port: 'pick', ids: [g.q(g.b)!.cards!.find(c => c.ok)!.id] })
  assert.equal(g.a.hand().length, 0); assert.equal(g.slot('Plain', 1), 'active')
  for (const [bobs, hand] of [[['Grown', 'Plain'], ['Ally', 'Weak']], [['Target', 'Plain'], ['Ally']], [['Target'], ['Ally', 'Weak']]]) {
    const no = match(t, CARDS, ['Mover'], bobs, {}, hand); use(no, 'Mover'); assert.equal(no.q(), undefined); assert.equal(no.a.hand().length, hand.length)
  }
})

test('chosen Pokémon lose their Energy and all of their damage', t => {
  const g = match(t, CARDS, ['Plain', 'Ally', 'Weak'], ['Target'], { a: ['Fire Energy'] }, ['Nurse'])
  g.card('Plain').counters.white = 5; g.card('Ally').counters.white = 5; g.card('Weak').counters.white = 5; g.card('Plain').turn = 0
  g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Nurse')!.id, on: g.card('Plain').id }); agree(g)
  g.pick('Nurse', 'Weak'); assert.deepEqual([g.harm('Nurse', 0), g.harm('Weak', 0), g.harm('Ally', 0)], [0, 0, 50])
  assert.equal(g.card('Fire Energy'), undefined, 'its Energy was discarded'); assert.ok(discardNames(g).includes('Fire Energy'))
  const none = match(t, CARDS, ['Plain', 'Ally'], ['Target'], { a: ['Fire Energy'] }, ['Nurse']); none.card('Plain').counters.white = 5
  none.a.do({ do: 'evolve', id: none.a.hand().find(c => c.front.name === 'Nurse')!.id, on: none.card('Plain').id }); none.a.do({ do: 'answer', step: none.q()!.step, port: 'pick', ids: [] })
  assert.equal(none.harm('Nurse', 0), 50); assert.ok(none.card('Fire Energy'), 'nobody has to choose any')
})
