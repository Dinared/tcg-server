import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', Type = 'Grass', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type, Text, ...more })
const energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const COAT = 'Poke-Body: Verdant Coat. All Energy cards that provide only [C] Energy attached to your [G] Pokemon provide [G] Energy instead.'

const CARDS: Record<string, Record<string, string>> = {
  Sprout: mon(`[G][G] Vine Lash: 20 damage. | ${COAT}`), Plain: mon('[G][G] Vine Lash: 20 damage.'), Wet: mon(`[G][G] Vine Lash: 20 damage. | ${COAT}`, 'Water'),
  Ally: mon(undefined, 'Water'), Target: mon(undefined, 'Water'),
  'Twin Energy': energy('This card provides [C][C] Energy.'),
  'Fire Energy': { Stage: 'Energy' },
  Gloomer: mon("[W][W][W] Crush: 50 damage. | Pokemon Power: Frighten. As long as this Pokemon is your Active Pokemon, all of your opponent's Baby Pokemon Powers stop working and your opponent's Baby Pokemon can't attack. This power stops working while this Pokemon is Asleep, Confused, or Paralyzed.", 'Water'),
  Tadpup: mon('Pokemon Power: Nap Draw. Once during your turn (before your attack), you may draw a card. | [C] Hit: 10 damage.', 'Fire', { Stage: 'Baby', HP: '60' }),
  Scrapper: mon('[C] Hit: 10 damage.', 'Fire'),
  Wingy: mon('[C] Hit: 20 damage. | Pokemon Power: Ancient Gust. Once during your turn (before your attack), if this Pokemon is your Active Pokemon, you may ignore all Poke-Bodies until the end of your turn. This power can\'t be used if this Pokemon is affected by a Special Condition.', 'Fire'),
  Stopper: mon('[C] Tap: 10 damage. | Poke-Body: Iron Gate. Prevent all damage done to this Pokemon by attacks.', 'Water'),
}

/** Ann's Active uses the Vine Lash attack, which needs two [G] Energy. */
function lash(t: TestContext, who: string, energy: string[]) {
  const g = match(t, CARDS, [who, 'Ally'], ['Target'], { a: energy })
  g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
  return g
}

test('a [G] Pokémon with the coat: Twin Energy pays [G][G] and gives two [G]', t => {
  assert.equal(lash(t, 'Sprout', ['Twin Energy']).harm('Target', 1), 20, 'the two colorless become two Grass')
})

test('without the coat the same Twin Energy does not pay [G][G]', t => {
  assert.equal(lash(t, 'Plain', ['Twin Energy']).harm('Target', 1), 0)
})

test('the coat changes only Energy that gives nothing but [C]: a Fire Energy stays Fire', t => {
  assert.equal(lash(t, 'Sprout', ['Fire Energy']).harm('Target', 1), 0, 'one Fire Energy is one unit, not enough, and not Grass')
})

test('the coat works only on a [G] Pokémon', t => {
  assert.equal(lash(t, 'Wet', ['Twin Energy']).harm('Target', 1), 0, 'a Water Pokémon is not [G], so the Energy stays colorless')
})

/** Ann's Active is the Gloomer, or the card named first. Bob's Baby is his Active and attacks on his turn, with a Fire Energy. */
function babyTurn(t: TestContext, anns: string[], bob = 'Tadpup', paralyzed = false) {
  const g = match(t, CARDS, anns, [bob], { b: ['Fire Energy'] })
  g.a.do({ do: 'turnto', by: 1 })
  if (paralyzed) g.card('Gloomer')!.turn = 1
  g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b)
  return g
}

test('Frighten: the opponent\'s Baby cannot attack while the Gloomer is Active', t => {
  assert.equal(babyTurn(t, ['Gloomer', 'Ally']).harm('Gloomer', 0), 0, 'the Baby attack is stopped')
})

test('Frighten: without the Gloomer Active, the same Baby attack hits', t => {
  assert.equal(babyTurn(t, ['Scrapper', 'Ally', 'Gloomer']).harm('Scrapper', 0), 10, 'a Gloomer on the Bench does nothing')
})

test('Frighten: an opponent who is not a Baby is not stopped', t => {
  assert.equal(babyTurn(t, ['Gloomer', 'Ally'], 'Scrapper').harm('Gloomer', 0), 10, 'only Baby Pokémon are stopped')
})

test('Frighten is switched off while the Gloomer is Paralyzed, so the Baby attack hits again', t => {
  assert.equal(babyTurn(t, ['Gloomer', 'Ally'], 'Tadpup', true).harm('Gloomer', 0), 10, 'Paralyzed turns the power off')
})

test('Frighten: the Baby power of the opponent stops working, a Baby on the Bench is not Active', t => {
  const power = (anns: string[]) => {
    const g = match(t, CARDS, anns, ['Tadpup'], {})
    g.room.game.add(1, [{ plugin: 'pokemon', name: 'Target', set: '', faces: ['x'], fields: CARDS.Target }, { plugin: 'pokemon', name: 'Target', set: '', faces: ['x'], fields: CARDS.Target }], 'Deck', 'x')
    g.a.do({ do: 'turnto', by: 1 })
    const before = g.b.hand().length
    g.b.do({ do: 'ability', id: g.card('Tadpup', 1).id })
    for (let i = 0; i < 4 && g.q(g.b); i++) { const q = g.q(g.b)!; g.b.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value }) }
    return g.b.hand().length - before
  }
  assert.equal(power(['Gloomer', 'Ally']), 0, 'the Gloomer is Active, so the Baby power does nothing')
  assert.equal(power(['Scrapper', 'Gloomer']), 1, 'without an Active Gloomer the Baby draws a card')
})

/** Ann's Wingy uses its power (or not) and then attacks Bob's Stopper, whose Poke-Body prevents all damage from attacks. */
function gust(t: TestContext, use: boolean, turn = 0) {
  const g = match(t, CARDS, ['Wingy', 'Ally'], ['Stopper'], { a: ['Fire Energy'] })
  if (turn) g.card('Wingy')!.turn = turn
  if (use) { g.a.do({ do: 'ability', id: g.card('Wingy').id }); for (let i = 0; i < 4 && g.q(); i++) { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value }) } }
  g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
  return g
}

test('Ancient Gust: once used, the Poke-Body of the Defending Pokémon is ignored and the attack hits', t => {
  assert.equal(gust(t, true).harm('Stopper', 1), 20)
})

test('without the power the Poke-Body prevents the damage', t => {
  assert.equal(gust(t, false).harm('Stopper', 1), 0)
})

test('Ancient Gust cannot be used while its Pokémon is Asleep', t => {
  assert.equal(gust(t, true, 3).harm('Stopper', 1), 0, 'the power does nothing, so the Poke-Body still prevents the damage')
})
