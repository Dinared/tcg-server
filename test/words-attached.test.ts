import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text }), energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const HERE = 'the Pokemon this card is attached to', The = 'The Pokemon this card is attached to', AS = 'As long as this card is attached to a Pokemon, it provides', LOST = 'If this card is discarded by an effect of an attack used by', AFTER = '(after applying Weakness and Resistance)'
const FOUR = 'Once per game during your turn, combine 4 different Whole V-UNION from your discard pile and put them onto your Bench.', TWO = 'Put this card from your hand onto your Bench only with the other half of Pair LEGEND.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '40' }), Hard: mon(undefined, { Resistance: 'Fire -30' }), Soft: mon(undefined, { Weakness: 'Fire x2' }), Heavy: mon(undefined, { 'Retreat Cost': '1' }), Costly: mon('[C][C] Tap: 50 damage.'),
  Seed: mon(), Sprout: mon(undefined, { Stage: 'Stage 1 - Seed' }), 'Mega Seed-EX': mon('When 1 of your Pokemon becomes a Mega Evolution Pokemon, your turn ends. | [C] Tap: 50 damage.', { Stage: 'Mega - Seed' }),
  Burner: mon('[C] Burn: 20 damage. Discard an Energy attached to this Pokemon.'), Rash: mon('[C] Rash: 20 damage. This Pokemon does 30 damage to itself.'), Pest: mon("[C] Pest: Put 2 damage counters on your opponent's Active Pokemon."),
  Grower: mon('Ancient Trait: Twofold. When you attach an Energy card from your hand to this Pokemon (except with an attack, Ability, or Trainer card), you may attach 2 Energy cards. | [C] Tap: 10 damage.'), Mender: mon('Ancient Trait: Deep Sleep. When this Pokemon is healed, double the amount healed. | [C] Rest: Heal 30 damage from this Pokemon.'),
  'Fire Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' },
  Awake: tool(`${The} can attack even if it's Asleep or Paralyzed.`), Shoes: tool(`${The} can retreat even if it's Asleep or Paralyzed.`), Purse: tool(`If ${HERE} discards Energy for its Retreat Cost, put that Energy into your hand instead of the discard pile.`), Calm: tool(`Prevent all damage done to ${HERE} by attacks it uses.`),
  Triple: tool(`When applying Weakness to damage from the attacks of ${HERE} done to your opponent's Active Pokemon, apply it as x3.`), Cheap: tool(`When ${HERE} uses an attack, that attack costs 1 Energy less. (The Energy can be of any type.)`),
  Charm: tool(`Whenever an attack from the Pokemon that Charm is attached to does damage ${AFTER}, the attack does 10 more damage. At the end of your turn in which this happens, discard Charm.`), Dread: tool(`If ${HERE} has Weakness to your opponent's Active Pokemon's type, its attacks do 30 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance).`),
  Net: tool(`If ${HERE} is Knocked Out by damage from an attack, put that Pokemon into your hand. (Discard all cards attached to that Pokemon.)`), Heir: tool("When your Active Pokemon is Knocked Out by damage from an opponent's attack, you may move 1 basic Energy card from that Pokemon to the Pokemon this card is attached to."),
  Grudge: tool(`If ${HERE} is your Active Pokemon and takes 50 or more damage from an opponent's attack (even if this Pokemon is Knocked Out), put 10 damage counters on the Attacking Pokemon.`), Whole: tool(`If ${HERE} has full HP and is Knocked Out by damage from an attack from your opponent's Pokemon, put 8 damage counters on the Attacking Pokemon.`),
  Snack: tool(`At the end of your opponent's turn, heal 20 damage from the Basic Pokemon this card is attached to.`), Bitter: tool(`At any time between turns, if ${HERE} has at least 2 damage counters on it, remove 2 damage counters from it. Then, discard Bitter.`), Link: tool(`Your turn does not end if ${HERE} becomes Mega Seed-EX.`), Lost: tool('As long as Lost is attached to a Pokemon, that Pokemon\'s Retreat Cost is 0. When this Pokemon retreats, discard Lost.'),
  Large: mon(undefined, { Stage: 'VMAX - Seed', HP: '300' }), Shrink: tool(`The Pokemon VMAX this card is attached to gets -100 HP, and if it is Knocked Out by damage from an attack from your opponent's Pokemon, that player takes 1 fewer Prize card. You can't attach this card to a Pokemon VMAX that has 100 HP or less remaining.`),
  Shield: tool(`The [M] Pokemon this card is attached to takes 30 less damage from your opponent's attacks ${AFTER}, and your opponent's attacks and Abilities can't put damage counters on it.`), Iron: mon(undefined, { Type: 'Metal' }),
  Back: energy('This card provides [C] Energy. If this card is discarded from play, put it into your hand instead of the discard pile.'), Saved: energy(`${AS} [R] Energy. ${LOST} the [R] Pokemon this card is attached to, put this card into your hand after attack damage and effects.`), Again: energy(`${AS} [C] Energy. ${LOST} ${HERE}, attach this card from your discard pile to that Pokemon after attacking.`),
  Mixed: energy(`Mixed provides [C] Energy. If the Pokemon that Mixed is attached to also has a basic [F] Energy card attached to it, damage done by that Pokemon's attack isn't affected by Resistance.`),
  ...Object.fromEntries([1, 2, 3, 4, 5].map(n => [`Whole V-UNION (ABC-${n})`, mon(`${FOUR} | [C] Tap: 50 damage.`, { Stage: 'V-UNION' })])), ...Object.fromEntries([1, 2, 3].map(n => [`Pair LEGEND (ABC-${n})`, mon(`${TWO} | [C] Tap: 50 damage.`, { Stage: 'Legend' })])),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; game.coin = () => true
  const stock = (seat: number, names: string[], zone = rules.discard!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), find = (zone: string, n: string) => g.data.seats[0].piles[zone].find(c => g.data.prints[c.print].name === n)!
  const tie = (n: string, to: string) => g.a.do({ do: 'attach', ids: [find(HAND, n).id], to: g.card(to).id }), grow = (n: string) => g.a.do({ do: 'evolve', id: find(HAND, n).id, on: g.card('Seed').id })
  return { ...g, stock, pile, find, tie, grow, gone: (n: string, seat = 0) => pile(rules.discard!, seat).includes(n), end: () => g.a.do({ do: 'turnto', by: 1 }), rest: () => { for (let i = 0; i < 9 && (g.q() || g.q(g.b)); i++) g.answer(g.q() ? g.a : g.b) } }
}
/** The damage of an attack. */
const hit = (t: TestContext, by: string, a: string[], foe = 'Next') => { const g = match(t, [by, 'Plain'], [foe, 'Plain'], { a }); g.hit(); g.rest(); return g.harm(foe) }

test('a Tool lets it attack or retreat although it is Asleep', t => {
  for (const [on, n] of [[['Awake'], 50], [['Shoes'], 0], [[], 0]] as const) { const g = match(t, ['Plain'], ['Next'], { a: ['Fire Energy', ...on] }); g.card('Plain').turn = 3; g.room.game.coin = () => false; g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Next'), n, on.join()) }
  for (const [on, to] of [[['Shoes'], 'bench'], [['Awake'], 'active']] as const) { const g = match(t, ['Plain', 'Next'], ['Next'], { a: [...on] }); g.card('Plain').turn = 3; g.away(); g.rest(); assert.equal(g.slot('Plain'), to, on.join()) }
})
test('Energy that pays for a retreat can go to the hand, and a card can go because of it', t => {
  for (const [on, there] of [['Purse', true], ['Calm', false]] as const) { const g = match(t, ['Heavy', 'Next'], ['Next'], { a: ['Fire Energy', on] }); g.away(); g.rest(); assert.equal(g.slot('Heavy'), 'bench'); assert.equal(g.pile(HAND).includes('Fire Energy'), there); assert.equal(g.gone('Fire Energy'), !there) }
  const g = match(t, ['Heavy', 'Next'], ['Next'], { a: ['Lost'] }); g.away(); g.rest(); assert.equal(g.slot('Heavy'), 'bench'); assert.ok(g.gone('Lost'))
})
test('damage is changed after Weakness, by the type of the other, and by what is attached', t => {
  assert.equal(hit(t, 'Plain', ['Fire Energy', 'Charm'], 'Soft'), 110); assert.equal(hit(t, 'Plain', ['Fire Energy', 'Triple'], 'Soft'), 150); assert.equal(hit(t, 'Plain', ['Fire Energy', 'Triple']), 50)
  assert.equal(hit(t, 'Soft', ['Fire Energy', 'Dread']), 80); assert.equal(hit(t, 'Plain', ['Fire Energy', 'Dread']), 50, 'it has no Weakness')
  assert.equal(hit(t, 'Plain', ['Mixed'], 'Hard'), 20); assert.equal(hit(t, 'Plain', ['Mixed', 'Fighting Energy'], 'Hard'), 50)
})
test('a card can go at the end of the turn in which it helped', t => {
  const g = match(t, ['Plain'], ['Next'], { a: ['Fire Energy', 'Charm'] }); g.hit(); g.rest(); assert.equal(g.harm('Next'), 60); assert.ok(g.gone('Charm')); const h = match(t, ['Plain'], ['Next'], { a: ['Charm'] }); h.end(); assert.ok(h.card('Charm'), 'it did not attack')
})
test('an attack can cost one less of any type, and spare its own Pokémon', t => {
  for (const [on, n] of [['Cheap', 50], ['Calm', 0]] as const) { const g = match(t, ['Costly'], ['Next'], { a: ['Fire Energy', on] }); g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Next'), n, on) }
  for (const [on, n] of [['Calm', 0], ['Cheap', 30]] as const) { const g = match(t, ['Rash'], ['Next'], { a: ['Fire Energy', on] }); g.hit(); assert.equal(g.harm('Next'), 20); assert.equal(g.harm('Rash', 0), n, on) }
})
test('healing can count double', t => {
  const g = match(t, ['Mender'], ['Next'], { a: ['Fire Energy'] }); g.card('Mender').counters.white = 9; g.hit(); g.rest(); assert.equal(g.harm('Mender', 0), 30)
})
test('a trait lets one Pokémon get a second Energy, and no other', t => {
  const g = match(t, ['Grower', 'Plain'], ['Next'], {}, ['Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy']), on = (n: string) => g.data.table.filter(c => c.on === g.card(n).id).length
  g.tie('Fire Energy', 'Grower'); g.tie('Fire Energy', 'Plain'); assert.equal(on('Plain'), 0); g.tie('Fire Energy', 'Grower'); assert.equal(on('Grower'), 2); g.tie('Fire Energy', 'Grower'); assert.equal(on('Grower'), 2, 'not a third one')
  const h = match(t, ['Plain', 'Grower'], ['Next'], {}, ['Fire Energy', 'Fire Energy']); h.tie('Fire Energy', 'Plain'); h.tie('Fire Energy', 'Grower'); assert.equal(h.pile(HAND).length, 1, 'the first went to another one')
})
test('Energy comes back from the discard pile if it says so', t => {
  for (const [on, where] of [['Back', 'hand'], ['Saved', 'hand'], ['Again', 'play'], ['Fire Energy', 'discard']] as const) { const g = match(t, ['Burner'], ['Next'], { a: [on] }); g.hit(); g.rest(); assert.equal(g.harm('Next'), 20, on); assert.equal(g.pile(HAND).includes(on) ? 'hand' : g.card(on)?.on === g.card('Burner').id ? 'play' : g.gone(on) ? 'discard' : '', where, on) }
})
test('a Pokémon that is beaten can go to the hand, and the Prize is still taken', t => {
  const g = match(t, ['Plain'], ['Weak', 'Next'], { a: ['Fire Energy'], b: ['Net', 'Fire Energy'] }); g.stock(0, Array(3).fill('Plain'), 'Prizes'); g.hit(); g.rest(); assert.ok(g.pile(HAND, 1).includes('Weak')); assert.ok(!g.card('Weak', 1)); assert.ok(g.gone('Net', 1)); assert.ok(g.gone('Fire Energy', 1)); assert.equal(g.pile('Prizes').length + g.pile(HAND).length, 3); assert.equal(g.pile('Prizes').length, 2)
})
test('a Tool on the Bench takes Energy over from the one that is beaten', t => {
  const g = match(t, ['Plain'], ['Weak', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy', 'Heir'] }); g.card('Heir', 1).on = g.card('Next', 1).id; g.hit(); assert.ok(g.q(g.b), 'Bob may'); g.rest(); assert.equal(g.card('Fire Energy', 1)?.on, g.card('Next', 1).id)
})
test('what hits back can ask for much damage, or for full HP', t => {
  for (const [by, foe, had, on, n] of [['Plain', 'Next', 0, 'Grudge', 100], ['Burner', 'Next', 0, 'Grudge', 0], ['Plain', 'Weak', 0, 'Grudge', 100], ['Plain', 'Weak', 0, 'Whole', 80], ['Plain', 'Weak', 1, 'Whole', 0], ['Plain', 'Next', 0, 'Whole', 0]] as const) {
    const g = match(t, [by], [foe, 'Plain'], { a: ['Fire Energy'], b: [on] }); g.card(foe, 1).counters.white = had; g.hit(); g.rest(); assert.equal(g.harm(by, 0), n, `${on} on ${foe}, ${by}`)
  }
})
test('between turns a Tool heals, only after the turn it names, and only who it names', t => {
  const g = match(t, ['Seed'], ['Next'], { a: ['Snack'], b: ['Snack'] }); g.card('Seed').counters.white = 5; g.card('Next', 1).counters.white = 5; g.end(); assert.equal(g.harm('Seed', 0), 50, 'this was the turn of its player'); assert.equal(g.harm('Next'), 30)
  const h = match(t, ['Seed'], ['Next'], { a: ['Bitter'], b: ['Bitter'] }); h.card('Seed').counters.white = 1; h.card('Next', 1).counters.white = 3; h.end(); assert.equal(h.harm('Seed', 0), 10); assert.ok(h.card('Bitter')); assert.equal(h.harm('Next'), 10); assert.ok(h.gone('Bitter', 1))
})
test('a turn ends with a Mega Evolution, unless a Tool says otherwise', t => {
  for (const [on, seat] of [[[], 1], [['Link'], 0]] as const) { const g = match(t, ['Seed'], ['Next'], { a: [...on] }, ['Mega Seed-EX']); g.grow('Mega Seed-EX'); g.rest(); assert.ok(g.card('Mega Seed-EX')); assert.equal(g.data.turn.seat, seat, on.join()) }
})
test('four different parts from the discard pile are one Pokémon, once per game', t => {
  const V = (n: number) => `Whole V-UNION (ABC-${n})`, use = (g: ReturnType<typeof match>, n: string) => { g.a.do({ do: 'ability', id: g.find('Discard', n).id }); g.rest() }
  const g = match(t, ['Plain'], ['Next']); g.stock(0, [1, 2, 3].map(V)); g.stock(0, [V(5)]); use(g, V(1)); assert.equal(g.pile('Discard').length, 4, 'the fifth is the first one again')
  g.stock(0, [V(4)]); use(g, V(1)); assert.deepEqual(g.pile('Discard'), [V(5)]); const top = g.data.table.find(c => c.holder === 0 && !c.on && g.data.prints[c.print].name.startsWith('Whole V-UNION'))!; assert.equal(g.data.table.filter(c => c.on === top.id && c.under).length, 3)
  g.stock(0, [2, 3, 4].map(V)); use(g, V(5)); assert.equal(g.pile('Discard').length, 4, 'once per game')
})
test('two halves only come together', t => {
  const L = (n: number) => `Pair LEGEND (ABC-${n})`, g = match(t, ['Plain'], ['Next'], {}, [L(1), L(3)]); g.put(g.a, L(1), BENCH[0], BENCH[1], true); assert.equal(g.pile(HAND).length, 2, 'the same half twice')
  const h = match(t, ['Plain'], ['Next'], {}, [L(1), L(2)]); h.put(h.a, L(1), BENCH[0], BENCH[1], true); h.rest(); assert.equal(h.pile(HAND).length, 0); assert.equal(h.data.table.filter(c => c.holder === 0 && !c.on).length, 2); assert.equal(h.data.table.filter(c => c.under).length, 1)
})
test('a Tool can refuse a Pokémon that has little HP left', t => {
  for (const [had, on] of [[19, true], [20, false]] as const) { const g = match(t, ['Large'], ['Next'], {}, ['Shrink']); g.card('Large').counters.white = had; g.tie('Shrink', 'Large'); assert.equal(!!g.card('Shrink'), on, `${had} counters`) }
})
test('a Tool keeps damage counters of the other player away, from the type it names', t => {
  for (const [foe, n, hurt] of [['Iron', 0, 20], ['Next', 20, 50]] as const) { const g = match(t, ['Pest'], [foe], { a: ['Fire Energy'], b: ['Shield'] }); g.hit(); assert.equal(g.harm(foe), n); const h = match(t, ['Plain'], [foe], { a: ['Fire Energy'], b: ['Shield'] }); h.hit(); assert.equal(h.harm(foe), hurt) }
})
