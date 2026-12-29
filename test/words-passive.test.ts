import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '1', Text, ...more })
/** A Pokémon with a text that works by itself. */
const body = (text: string, more: Record<string, string> = {}, kind = 'Ability') => mon(`${kind}: Trait. ${text} | [C] Tap: 50 damage.`, more)
const BEFORE = '(before applying Weakness and Resistance)', AFTER = '(after applying Weakness and Resistance)', BOTH = "(both yours and your opponent's)", FOES = "attacks from your opponent's Pokemon", EVEN = '(even if this Pokemon is Knocked Out)', FRONT = 'As long as this Pokemon is your Active Pokemon,'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Weak: mon(undefined, { Weakness: 'Fire x2' }), Tough: mon(undefined, { Resistance: 'Fire -30' }), Small: mon('[C] Tap: 30 damage.'), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Odd Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  Early: body(`${FRONT} any damage done to your Pokemon by an opponent's attack is reduced by 10 ${BEFORE}.`, { Weakness: 'Fire x2' }), Late: body(`${FRONT} any damage done to your Pokemon by an opponent's attack is reduced by 10 ${AFTER}.`, { Weakness: 'Fire x2' }),
  Lucky: body(`If any damage is done to this Pokemon by attacks, flip a coin. If heads, reduce that damage by 30 ${AFTER}.`), Capped: body("Any damage done to this Pokemon by attacks is reduced by 10 for each Energy attached to this Pokemon. You can't reduce more than 30 damage in this way."),
  Odd: body("Prevent all damage done to this Pokemon by your opponent's attacks if that damage is exactly 10, 30, 50, or 70."), Lean: body(`Prevent all damage done to this Pokemon by ${FOES} that have 2 or fewer Energy attached to them.`), Wary: body("Prevent all effects of attacks, including damage, done to this Pokemon by your opponent's Pokemon with Abilities."),
  Piercer: body("The damage of each of your [R] Pokemon's attacks isn't affected by Resistance."), Fourfold: body("Apply Weakness for your opponent's Active Pokemon as x4 instead."), Mute: body(`${FRONT} do not apply Resistance for all Active Pokemon.`),
  Grove: body("Each basic [R] Energy attached to your Pokemon provides [R][R] Energy. You can't apply more than 1 Trait Ability at a time."), Costly: mon('[R][R] Blaze: 60 damage.'),
  Shut: body("Each player can't play any Supporter cards from their hand."), Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' }, NoOdd: body(`${FRONT} your opponent can't attach any Special Energy cards from their hand to their Pokemon.`),
  NoFire: body("You can't attach [R] Energy cards from your hand to this Pokemon."), Still: body(`${FRONT} your opponent can't play any Pokemon from their hand to evolve their Active Pokemon.`), Halt: mon("[C] Halt: 30 damage. During your opponent's next turn, they can't play any Pokemon from their hand to evolve their Pokemon."),
  Mirror: body(`If this Pokemon is your Active Pokemon and is damaged by an attack from your opponent's Pokemon ${EVEN}, put damage counters on the Attacking Pokemon equal to the damage done to this Pokemon.`), Spiky: body(`If this Pokemon is damaged by an attack from your opponent's Pokemon ${EVEN}, put 2 damage counters on the Attacking Pokemon for each [R] Energy attached to this Pokemon.`),
  Frigid: body("Your opponent's Pokemon that have 40 HP or less remaining can't attack."), Lonely: body("As long as you have fewer Pokemon in play than your opponent, they can't play any Item cards from their hand."), Trinket: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, Holder: body(`${FRONT} your opponent's Pokemon can't retreat.`),
  Hush: body(`Each Pokemon that has any damage counters on it ${BOTH} can't use any Poke-Powers.`), Power: mon('Poke-Power: Gift. Once during your turn (before your attack), you may draw a card. | [C] Tap: 50 damage.'), Healthy: body('Your Pokemon recover from all Special Conditions and can\'t be affected by any Special Conditions.'),
  Hero: body('Put this Pokemon into play only with the effect of Shell\'s Change Ability.'), Crowd: body(`${FRONT} each of this Pokemon's attacks does 30 more damage to the Defending Pokemon ${BEFORE}.`), Embers: body("During Pokemon Checkup, put 4 damage counters on your opponent's Burned Pokemon instead of 2."), Tangle: body('If this Pokemon is Confused and is damaged by an attack, flip a coin. If heads, prevent that damage.'),
  Bloom: mon(undefined, { Type: 'Grass', HP: '80' }), 'Bloom LV.X': body('Each of your [G] Pokemon (excluding any Bloom) gets +40 HP.', { Type: 'Grass', HP: '100' }), Bud: mon(undefined, { Type: 'Grass', HP: '80' }), Blow: mon('[C] Blow: 100 damage.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coin = true) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room; game.coin = () => coin
  const held = (n: string) => g.a.hand().find(c => c.front.name === n)!.id
  /** Attaches a card from the hand, by the rules. */
  const tie = (n: string, to: string) => { g.a.do({ do: 'attach', ids: [held(n)], to: g.card(to).id }); return g.card(n)?.on === g.card(to).id }
  /** Evolves with a card from the hand, by the rules. */
  const grow = () => { const c = g.card('Seed'); c.since = 1; g.a.do({ do: 'evolve', id: held('Sprout'), on: c.id }); return !!g.card('Sprout') }
  const play = (n: string) => { g.put(g.a, n, 1.32, -0.72, true); return !g.a.hand().some(c => c.front.name === n) }
  return { ...g, tie, grow, play }
}
/** What an attack does to the Active Pokémon of the other side. */
const hits = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coin = true) => { const g = match(t, anns, bobs, on, [], coin); g.hit(); return g.harm(bobs[0]) }

test('less damage, before or after Weakness', t => {
  assert.equal(hits(t, ['Plain'], ['Early']), 80); assert.equal(hits(t, ['Plain'], ['Late']), 90)
  assert.equal(hits(t, ['Plain'], ['Next', 'Early']), 50, 'only while it is Active')
})
test('a coin decides whether the damage gets less', t => { assert.equal(hits(t, ['Plain'], ['Lucky']), 20); assert.equal(hits(t, ['Plain'], ['Lucky'], {}, false), 50) })
test('less damage for each Energy, but only so much', t => {
  for (const [n, left] of [[0, 50], [2, 30], [4, 20]]) assert.equal(hits(t, ['Plain'], ['Capped'], { b: Array<string>(n).fill('Fire Energy') }), left, `${n} Energy`)
})
test('only certain damage is prevented', t => { assert.equal(hits(t, ['Plain'], ['Odd']), 0); assert.equal(hits(t, ['Crowd'], ['Odd']), 80) })
test('damage is prevented by what the attacking Pokémon has', t => {
  for (const [n, left] of [[2, 0], [3, 50]]) assert.equal(hits(t, ['Plain'], ['Lean'], { a: Array<string>(n).fill('Fire Energy') }), left, `${n} Energy`)
  assert.equal(hits(t, ['Plain'], ['Wary']), 50); assert.equal(hits(t, ['Healthy'], ['Wary']), 0)
})
test('Weakness and Resistance count differently, or not at all', t => {
  assert.equal(hits(t, ['Plain'], ['Tough']), 20); assert.equal(hits(t, ['Plain', 'Piercer'], ['Tough']), 50); assert.equal(hits(t, ['Mute'], ['Tough']), 50); assert.equal(hits(t, ['Plain', 'Mute'], ['Tough']), 20)
  assert.equal(hits(t, ['Plain'], ['Weak']), 100); assert.equal(hits(t, ['Plain', 'Fourfold'], ['Weak']), 200); assert.equal(hits(t, ['Plain', 'Fourfold'], ['Next']), 50)
})
test('Energy provides more than is printed on it', t => {
  for (const [bench, energy, left] of [['Grove', 'Fire Energy', 60], ['Next', 'Fire Energy', 0], ['Grove', 'Water Energy', 0]] as const) {
    const g = match(t, ['Costly', bench], ['Plain'], { a: [energy] }); g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Plain'), left, `${bench} and ${energy}`)
  }
})
test('cards that cannot be played', t => {
  for (const [foe, there] of [['Shut', false], ['Plain', true]] as const) assert.equal(match(t, ['Plain'], [foe], {}, ['Cheer']).play('Cheer'), there, foe)
  assert.equal(match(t, ['Shut'], ['Plain'], {}, ['Cheer']).play('Cheer'), false, 'it holds for both')
  assert.equal(match(t, ['Plain', 'Next'], ['Lonely'], {}, ['Trinket']).play('Trinket'), false); assert.equal(match(t, ['Plain'], ['Lonely'], {}, ['Trinket']).play('Trinket'), true, 'as many on both sides')
})
test('Energy that cannot be attached', t => {
  const g = match(t, ['Plain'], ['NoOdd'], {}, ['Odd Energy', 'Fire Energy']); assert.equal(g.tie('Odd Energy', 'Plain'), false); assert.equal(g.tie('Fire Energy', 'Plain'), true)
  assert.equal(match(t, ['Plain'], ['Next', 'NoOdd'], {}, ['Odd Energy']).tie('Odd Energy', 'Plain'), true, 'it is on the Bench')
  const h = match(t, ['Plain', 'NoFire'], ['Next'], {}, ['Fire Energy', 'Water Energy']); assert.equal(h.tie('Fire Energy', 'NoFire'), false); assert.equal(h.tie('Fire Energy', 'Plain'), true)
  assert.equal(match(t, ['NoFire'], ['Next'], {}, ['Water Energy']).tie('Water Energy', 'NoFire'), true)
})
test('nobody evolves the Active Pokémon while a card forbids it', t => {
  for (const [anns, bobs, there] of [[['Seed'], ['Still'], false], [['Plain', 'Seed'], ['Still'], true], [['Seed'], ['Plain', 'Still'], true]] as const) assert.equal(match(t, [...anns], [...bobs], {}, ['Sprout']).grow(), there, `${anns} against ${bobs}`)
})
test('an attack keeps the other side from evolving in its next turn', t => {
  const g = match(t, ['Halt'], ['Seed']), { game } = g.room; g.hit(); assert.equal(g.data.turn.seat, 1)
  game.add(1, [{ plugin: 'pokemon', name: 'Sprout', set: '', faces: ['x'], fields: CARDS.Sprout }], HAND, 'x'); const id = g.data.seats[1].piles[HAND].at(-1)!.id; g.card('Seed', 1).since = 1
  g.b.do({ do: 'evolve', id, on: g.card('Seed', 1).id }); assert.ok(!g.card('Sprout', 1)); g.data.turn.n += 2; g.b.do({ do: 'evolve', id, on: g.card('Seed', 1).id }); assert.ok(g.card('Sprout', 1), 'later it may')
})
test('a card that only comes into play by another one', t => { const g = match(t, ['Plain'], ['Next'], {}, ['Hero', 'Third']); g.put(g.a, 'Hero', -1.32, 0.58, true); assert.ok(!g.card('Hero')); g.put(g.a, 'Third', -1.32, 0.58, true); assert.ok(g.card('Third')) })
test('damage comes back, as much as was done or for each Energy', t => {
  const g = match(t, ['Plain'], ['Mirror']); g.hit(); assert.equal(g.harm('Mirror'), 50); assert.equal(g.harm('Plain', 0), 50)
  const h = match(t, ['Plain'], ['Spiky'], { b: ['Fire Energy', 'Fire Energy', 'Water Energy'] }); h.hit(); assert.equal(h.harm('Plain', 0), 40)
})
test('a Pokémon with little HP left cannot attack', t => {
  for (const [white, left] of [[16, 0], [15, 50]]) { const g = match(t, ['Plain'], ['Frigid'], { a: ['Fire Energy'] }); g.card('Plain').counters.white = white; g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Frigid'), left) }
})
test('nobody retreats while a card forbids it', t => {
  for (const [bobs, slot] of [[['Holder'], 'active'], [['Next', 'Holder'], 'bench']] as const) { const g = match(t, ['Plain', 'Third'], [...bobs], { a: ['Fire Energy'] }); g.away(); if (g.q()) g.answer(g.a); assert.equal(g.slot('Plain'), slot, bobs.join()) }
})
test('one kind of ability is gone, but only for those with damage', t => {
  for (const [white, more] of [[1, 0], [0, 1]]) { const g = match(t, ['Power', 'Next'], ['Hush']); g.room.game.add(0, [{ plugin: 'pokemon', name: 'Third', set: '', faces: ['x'], fields: CARDS.Third }], 'Deck', 'x'); g.card('Power').counters.white = white; const n = g.a.hand().length; g.a.do({ do: 'ability', id: g.card('Power').id }); while (g.q()) g.answer(g.a); assert.equal(g.a.hand().length - n, more) }
})
test('conditions go away by themselves', t => { const g = match(t, ['Healthy', 'Next'], ['Plain'], {}, ['Fire Energy']); g.card('Healthy').counters.blue = 1; g.tie('Fire Energy', 'Next'); assert.ok(!g.card('Healthy').counters.blue) })
test('an attack may miss a confused Pokémon', t => {
  for (const [coin, ill, left] of [[true, true, 0], [false, true, 50], [true, false, 50]] as const) { const g = match(t, ['Plain'], ['Tangle'], {}, [], coin); if (ill) g.card('Tangle', 1).turn = 2; g.hit(); assert.equal(g.harm('Tangle'), left) }
})
test('more damage counters between turns for a condition', t => {
  for (const [who, left] of [['Embers', 90], ['Next', 70]] as const) { const g = match(t, [who], ['Plain']); g.card('Plain', 1).counters.red = 1; g.hit(); assert.equal(g.harm('Plain'), left, who) }
})
test('a Level-Up card has the short name of its Pokemon', t => {
  const g = match(t, ['Blow'], ['Bloom', 'Bloom LV.X']); g.hit(); assert.ok(g.q(g.b), 'a plain Bloom is excluded, so it is Knocked Out')
  const h = match(t, ['Blow'], ['Bloom LV.X', 'Bloom']); h.hit(); assert.ok(h.q(h.b), 'Bloom LV.X is excluded as well')
  const i = match(t, ['Blow'], ['Bud', 'Bloom LV.X']); i.hit(); assert.equal(i.harm('Bud'), 100); assert.ok(!i.q(i.b), 'another Grass Pokemon gets the HP bonus and survives')
})
