import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Water', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Spare: mon(), Other: mon(), Small: mon('[C] Tap: 20 damage.', { HP: '30' }), Weak: mon('[C] Tap: 20 damage.', { Weakness: 'Water x2' }), Foe: mon('[C] Sting: 40 damage. The Defending Pokemon is now Poisoned.', { HP: '200' }),
  'Shell Guard Forme': mon("[C] Curl: 40 damage. During your opponent's next turn, prevent all effects of an attack, and any damage done to Shell by attacks is reduced by 20 (after applying Weakness and Resistance)."),
  'Shell Rush Forme': mon("[C] Dash: 80 damage. During your next turn, Shell's Dash attack's base damage is 20."),
  Yard: mon('[C] Romp: Each player may search his or her deck for as many Basic Pokemon as he or she likes, put them onto his or her Bench, and shuffle his or her deck afterward. (You put your Pokemon on the Bench first.) Yard is now Asleep.'),
  Wick: mon('[C] Blaze: 10+ damage. Discard the top 5 cards of your deck. This attack does 60 more damage for each Pokemon you discarded in this way. Then, put any number of [R] Pokemon you discarded in this way onto your Bench.', { HP: '300' }),
  Spark: mon('[C] Tap: 20 damage.', { Type: 'Fire' }), Grown: mon('[C] Tap: 20 damage.', { Type: 'Fire', Stage: 'Stage 1 - Spark' }),
  Flood: mon(`[C] Gush: Discard the top 5 cards of your deck, and then choose 2 of your opponent's Benched Pokemon. This attack does 50 damage for each Energy card you discarded in this way to each of those Pokemon. ${PLAIN}`),
  Watcher: mon('[C] Count: 20x damage. Each player reveals his or her hand. This attack does 20 damage times the number of Item cards revealed.'),
  Picker: mon('[C] Fetch: Put a Team Plasma Pokemon, a Team Plasma Trainer card, and a Team Plasma Energy card from your discard pile into your hand.'),
  Reader: mon('[C] Browse: Look through your deck. Shuffle your deck afterward.'),
  Leveler: mon('[C] Even: Put damage counters on the Defending Pokemon until the Defending Pokemon has the same remaining HP as Leveler. (If the Defending Pokemon has the same or less remaining HP as Leveler, this attack does nothing.)', { HP: '60' }),
  Dancer: mon("[C] Dance: As long as this Dancer is your Active Pokemon, each of its attacks does 60 more damage (before applying Weakness and Resistance). You can't add more than 60 damage in this way. | [C] Kick: 20 damage."),
  Tagger: mon('[C] Tag: Switch this Pokemon with 1 of your Benched Pokemon. During your next turn, the attacks of that Pokemon do 40 more damage to the Active Pokemon (before applying Weakness and Resistance).'),
  Archer: mon("[C] Aim: 20x damage. This attack does 20 damage times the amount of Energy attached to 1 of your opponent's Pokemon to that Pokemon. This damage isn't affected by Weakness or Resistance."),
  Echo: mon("[C] Reflect: Put damage counters on your opponent's Active Pokemon equal to the number of damage counters on 1 of your Benched Pokemon."),
  Shouter: mon("[C] Yell: Discard your opponent's Active Pokemon and all attached cards. If this Pokemon didn't evolve from Spare during this turn, this attack does nothing.", { Stage: 'Stage 1 - Spare' }),
  Stream: mon(`[C] Jet: Choose 1 of your opponent's Pokemon that has any damage counters on it. This attack does 40 damage to that Pokemon. ${PLAIN} If Stream evolved from Spare during this turn, this attack does 60 damage instead.`, { Stage: 'Stage 1 - Spare' }),
  Mourner: mon("[C] Wail: For each Pokemon in your opponent's discard pile, put 1 damage counter on your opponent's Pokemon in any way you like. If you placed any damage counters in this way, your opponent shuffles all Pokemon from their discard pile into their deck."),
  Singer: mon("[C] Lull: 10 damage. The Defending Pokemon is now Asleep. | [C] Dirge: If the Defending Pokemon is Asleep and was damaged or affected by Lull during your last turn, the Defending Pokemon is Knocked Out."),
  Dune: mon("[C] Dread: 60x damage. Look at the top 13 cards of your opponent's deck and discard any number of Pokemon you find there. This attack does 60 damage for each card you discarded in this way. Your opponent shuffles the other cards back into their deck.", { HP: '300' }),
  Noise: mon(`[C] Hum: Flip 2 coins. If the first coin is heads, this attack does 50 damage to the Defending Pokemon. If the first coin is tails, this attack does 20 damage to each of your opponent's Benched Pokemon. ${PLAIN} If the second coin is heads, the Defending Pokemon is now Confused. If the second coin is tails, your opponent can't play any Trainer, Supporter, or Stadium cards from his or her hand during your opponent's next turn.`),
  Scent: mon("[C] Waft: Each player flips a coin. Each player who gets heads chooses a total of 3 damage counters from among his or her Pokemon and removes them. (If the player's Pokemon have fewer total damage counters than that, he or she removes all of them.)"),
  Gadget: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}
/** Ann attacks Bob. `coins` is how the coins fall, and the last one goes on. */
const start = (t: TestContext, anns: string[], bobs: string[], coins: boolean[] = [true], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = match(t, CARDS, anns, bobs, { a: ['Fire Energy'], b: ['Water Energy'], ...on }, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  const { deck, discard } = g.room.game.rules, pile = (seat: number, zone: 'hand' | 'deck' | 'discard') => g.data.seats[seat]!.piles[zone === 'hand' ? 'hand' : zone === 'deck' ? deck : discard!]
  const put = (seat: number, zone: 'hand' | 'deck' | 'discard', names: string[]) => { for (const n of names) { let print = g.data.prints.findIndex(p => p.name === n); if (print < 0) print = g.data.prints.push({ ...structuredClone(g.data.prints[0]), name: n, fields: CARDS[n] }) - 1; pile(seat, zone).push({ ...structuredClone(g.card(anns[0], 0)), id: `${zone} ${seat} ${pile(seat, zone).length}`, print, zone: zone === 'hand' ? 'hand' : zone === 'deck' ? deck : discard!, up: zone === 'discard', owner: seat, holder: seat, counters: {} } as never) } }
  const names = (seat: number, zone: 'hand' | 'deck' | 'discard') => pile(seat, zone).map(c => g.data.prints[c.print].name).sort()
  const hits = (v: typeof g.a, which = 0) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); if (g.last(v)?.question) g.answer(v, which) }
  const port = (p: string, v = g.a) => { const q = g.q(v)!; v.do({ do: 'answer', step: q.step, port: p }) }
  /** Chooses these cards by name, or all that can be chosen. */
  const take = (v = g.a, only?: string[]) => { const q = g.q(v)!; v.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok && (!only || only.includes(c.front?.name ?? ''))).map(c => c.id) }) }
  const hurt = (name: string, seat: number, n: number) => { g.card(name, seat).counters.white = n / 10 }
  const slots = (seat: number) => g.data.table.filter(c => c.holder === seat && !c.on).map(c => g.data.prints[c.print].name).sort()
  const evolve = (from: string, to: string) => { const c = g.card(from, 0); delete (c as unknown as { since?: number }).since; g.a.do({ do: 'evolve', id: g.a.hand().find(h => h.front.name === to)!.id, on: c.id }) }
  return { ...g, evolve, put, names, hits, port, take, hurt, slots, active: (seat: number) => slots(seat).filter(n => g.slot(n, seat) === 'active') }
}

test('effects of attacks do nothing and damage is reduced for one turn, by the short name of a card', t => {
  const g = start(t, ['Shell Guard Forme'], ['Foe']); g.hits(g.a); assert.equal(g.harm('Foe'), 40); g.hits(g.b)
  assert.equal(g.harm('Shell Guard Forme', 0), 20); assert.ok(!g.card('Shell Guard Forme', 0).turn && !JSON.stringify(g.card('Shell Guard Forme', 0)).includes('oison'))
})
test('an attack is weaker in the next turn, by the short name of a card', t => {
  const g = start(t, ['Shell Rush Forme'], ['Foe'], [false]); g.hits(g.a); assert.equal(g.harm('Foe'), 80); g.hits(g.b); g.hits(g.a); assert.equal(g.harm('Foe'), 100)
})
test('both players may fill the Bench from the deck, and the attacker sleeps', t => {
  const g = start(t, ['Yard'], ['Plain'], [false]); g.put(0, 'deck', ['Spare', 'Other', 'Fire Energy']); g.put(1, 'deck', ['Spare', 'Gadget']); g.hits(g.a)
  assert.ok(!g.q(g.b)); g.port('yes'); g.take(g.a, ['Spare', 'Other']); assert.deepEqual(g.slots(0), ['Other', 'Spare', 'Yard']); g.port('yes', g.b); g.take(g.b); assert.deepEqual(g.slots(1), ['Plain', 'Spare']); assert.ok(JSON.stringify(g.card('Yard', 0)).includes('sleep') || g.card('Yard', 0).turn)
})
test('damage for the discarded Pokemon, and those of one type may go to the Bench at any stage', t => {
  const g = start(t, ['Wick'], ['Foe']); g.put(0, 'deck', ['Spare', 'Spark', 'Grown', 'Plain', 'Fire Energy', 'Gadget']); g.data.seats[0]!.piles[g.room.game.rules.deck].reverse(); g.hits(g.a)
  const q = g.q()!; assert.deepEqual(q.cards!.map(c => c.front?.name).sort(), ['Grown', 'Spark']); g.take(g.a, ['Grown']); assert.deepEqual(g.slots(0), ['Grown', 'Wick']); assert.ok(g.names(0, 'discard').includes('Spark'))
})
test('damage to two Benched Pokemon for each discarded Energy card', t => {
  const g = start(t, ['Flood'], ['Plain', 'Spare', 'Other', 'Weak']); g.put(0, 'deck', ['Gadget', 'Gadget', 'Gadget', 'Fire Energy', 'Spare']); g.hits(g.a); g.take(g.a, ['Spare', 'Weak']); assert.deepEqual(['Plain', 'Spare', 'Other', 'Weak'].map(n => g.harm(n)), [0, 50, 0, 50])
})
test('damage for the Item cards in both hands', t => {
  const g = start(t, ['Watcher'], ['Foe']); g.put(0, 'hand', ['Gadget', 'Spare']); g.put(1, 'hand', ['Gadget', 'Gadget', 'Plain']); g.hits(g.a); assert.equal(g.harm('Foe'), 60)
  const none = start(t, ['Watcher'], ['Foe']); none.hits(none.a); assert.equal(none.harm('Foe'), 0)
})
test('the player looks through the deck, which is shuffled then', t => {
  const g = start(t, ['Reader'], ['Plain']); g.put(0, 'deck', ['Spare', 'Other', 'Gadget']); g.hits(g.a); assert.deepEqual(g.names(0, 'deck'), ['Gadget', 'Other', 'Spare']); assert.equal(g.harm('Plain'), 0)
})
test('counters until both have the same HP left', t => {
  const g = start(t, ['Leveler'], ['Plain']); g.hurt('Leveler', 0, 20); g.hits(g.a); assert.equal(g.harm('Plain'), 60)
  const less = start(t, ['Leveler'], ['Small']); less.hits(less.a); assert.equal(less.harm('Small'), 0)
})
test('more damage as long as it stays Active, and only once', t => {
  const g = start(t, ['Dancer'], ['Foe'], [false]); g.data.table.find(c => c.holder === 1 && !c.on)!.counters = {}; g.hits(g.a); g.data.turn.n += 1; g.data.turn.seat = 0; g.hits(g.a); g.data.turn.n += 1; g.data.turn.seat = 0; g.hits(g.a, 1); assert.equal(g.harm('Foe'), 80)
})
test('the one that is switched in does more damage in the next turn', t => {
  const g = start(t, ['Tagger', 'Spare'], ['Foe'], [false]); g.hits(g.a); if (g.q()?.cards) g.pick('Spare'); assert.deepEqual(g.active(0), ['Spare'])
  assert.ok(g.data.marks?.some(m => m.card === g.card('Spare', 0).id)); assert.ok(!g.data.marks?.some(m => m.card === g.card('Tagger', 0).id))
})
test('damage for the Energy on the chosen Pokemon, without Weakness', t => {
  const g = start(t, ['Archer'], ['Weak', 'Spare'], [true], { b: ['Water Energy', 'Water Energy', 'Water Energy'] }); g.hits(g.a); g.pick('Weak'); assert.equal(g.harm('Weak'), 60)
  const bench = start(t, ['Archer'], ['Weak', 'Spare']); bench.hits(bench.a); bench.pick('Spare'); assert.equal(bench.harm('Spare'), 0); assert.equal(bench.harm('Weak'), 0)
})
test('as many counters as one Benched Pokemon has', t => {
  const g = start(t, ['Echo', 'Spare', 'Other'], ['Plain']); g.hurt('Spare', 0, 50); g.hurt('Other', 0, 20); g.hits(g.a); g.pick('Spare'); assert.equal(g.harm('Plain'), 50)
})
test('the Active Pokemon is discarded without being Knocked Out, only right after evolving', t => {
  const not = start(t, ['Spare'], ['Plain', 'Other'], [true], {}, ['Shouter']); not.evolve('Spare', 'Shouter'); delete not.card('Shouter', 0).grown; not.hits(not.a); assert.deepEqual(not.active(1), ['Plain'])
  const g = start(t, ['Spare'], ['Plain', 'Other'], [true], {}, ['Shouter']); g.evolve('Spare', 'Shouter'); g.hits(g.a); g.hits(g.a); assert.deepEqual(g.names(1, 'discard'), ['Plain', 'Water Energy']); assert.ok(g.q(g.b) || g.active(1)[0] === 'Other'); assert.ok(!g.q(g.a)); if (g.q(g.b)) g.take(g.b); assert.deepEqual(g.active(1), ['Other'])
})
test('damage to one with counters, whose number depends on evolving this turn', t => {
  const g = start(t, ['Spare'], ['Plain', 'Weak', 'Other'], [true], {}, ['Stream']); g.evolve('Spare', 'Stream'); delete g.card('Stream', 0).grown; g.hurt('Weak', 1, 10); g.hurt('Other', 1, 10); g.hits(g.a); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).length, 2); g.pick('Weak'); assert.equal(g.harm('Weak'), 50)
  const grew = start(t, ['Spare'], ['Plain', 'Weak'], [true], {}, ['Stream']); grew.evolve('Spare', 'Stream'); grew.hurt('Weak', 1, 10); grew.hits(grew.a); if (grew.q()) grew.pick('Weak'); assert.equal(grew.harm('Weak'), 70)
})
test('counters for the Pokemon in the other discard pile, which goes into the deck before anybody is Knocked Out', t => {
  const g = start(t, ['Mourner'], ['Small', 'Spare']); g.put(1, 'discard', ['Plain', 'Other', 'Plain', 'Gadget']); g.hits(g.a); for (let i = 0; i < 3; i++) g.pick('Small'); assert.ok(!g.names(1, 'deck').includes('Small')); assert.ok(g.names(1, 'deck').includes('Other')); assert.ok(g.names(1, 'discard').includes('Gadget')); assert.ok(!g.names(1, 'discard').includes('Other'))
  const none = start(t, ['Mourner'], ['Small', 'Spare']); none.hits(none.a); assert.ok(!none.q()); assert.equal(none.harm('Small'), 0)
})
test('one that sleeps since the attack of the last turn is Knocked Out', t => {
  const g = start(t, ['Singer'], ['Foe', 'Spare'], [false]); g.hits(g.a, 0); g.b.do({ do: 'allow' }); assert.equal(g.harm('Foe'), 10); g.b.do({ do: 'turnto', by: 1 }); g.hits(g.a, 1); assert.ok(g.names(1, 'discard').includes('Foe') || g.last(g.b)?.question || g.data.halted)
  const awake = start(t, ['Singer'], ['Foe', 'Spare'], [false]); awake.hits(awake.a, 1); assert.equal(awake.harm('Foe'), 0); assert.deepEqual(awake.active(1), ['Foe'])
})
test('damage for the Pokemon discarded from the top of the other deck', t => {
  const g = start(t, ['Dune'], ['Foe']); g.put(1, 'deck', ['Gadget', 'Spare', 'Other', 'Plain']); g.hits(g.a); g.take(g.a, ['Spare', 'Plain']); assert.equal(g.harm('Foe'), 120); assert.deepEqual(g.names(1, 'discard'), ['Plain', 'Spare']); assert.ok(g.names(1, 'deck').includes('Other') || g.names(1, 'hand').includes('Other'))
})
test('each of two coins decides something else', t => {
  const heads = start(t, ['Noise'], ['Foe', 'Spare'], [true, true]); heads.hits(heads.a); assert.deepEqual([heads.harm('Foe'), heads.harm('Spare')], [50, 0])
  const tails = start(t, ['Noise'], ['Foe', 'Spare'], [false, false]); tails.hits(tails.a); assert.deepEqual([tails.harm('Foe'), tails.harm('Spare')], [0, 20]); assert.ok(tails.data.standing?.some(m => JSON.stringify(m).includes('cannot play')))
})
test('each player with heads takes three counters off', t => {
  const g = start(t, ['Scent', 'Spare'], ['Plain', 'Other'], [true]); g.hurt('Scent', 0, 20); g.hurt('Spare', 0, 20); g.hurt('Plain', 1, 10); g.hits(g.a); g.pick('Scent'); g.pick('Spare'); g.pick('Spare')
  assert.equal(g.harm('Scent', 0) + g.harm('Spare', 0), 10); assert.equal(g.harm('Plain'), 0)
  const tails = start(t, ['Scent'], ['Plain'], [false, true]); tails.hurt('Scent', 0, 20); tails.hurt('Plain', 1, 20); tails.hits(tails.a); assert.equal(tails.harm('Scent', 0), 20); assert.equal(tails.harm('Plain'), 0)
})
