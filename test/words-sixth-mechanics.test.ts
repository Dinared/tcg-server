import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const PLAIN = " (Don't apply Weakness and Resistance for Benched Pokemon.)"
const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Water', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Spare: mon(), Other: mon(), Small: mon('[C] Tap: 20 damage.', { HP: '30' }), Weak: mon('[C] Tap: 20 damage.', { Weakness: 'Fire x2' }),
  Storm: mon(`[C] Rumble: 40 damage. For each of your opponent's Benched Pokemon, flip a coin. If heads, this attack does 20 damage to that Pokemon.${PLAIN} Then, Storm does 10 damage times the number of tails to itself.`),
  Wave: mon("[C] Ripple: Flip a coin. If heads, this attack does 10 damage to each of your opponent's Pokemon. Don't apply Weakness and Resistance. Then, if your opponent has any Benched Pokemon, he or she chooses 1 of them and switches it with the Defending Pokemon."),
  Drummer: mon("[C] Beat: Put 3 damage counters on Drummer. If this doesn't knock out Drummer, search your deck for up to 2 Basic Energy cards and attach them to Drummer. Shuffle your deck afterward."), 'Frail Drummer': mon("[C] Beat: Put 3 damage counters on Frail Drummer. If this doesn't knock out Frail Drummer, search your deck for up to 2 Basic Energy cards and attach them to Frail Drummer. Shuffle your deck afterward.", { HP: '30' }),
  Tongue: mon("[C] Drag: Choose 1 of your opponent's Pokemon. If you choose a Benched Pokemon, switch the Defending Pokemon with that Pokemon. This attack does 20 damage to the Pokemon you chose. Flip a coin. If heads, the Defending Pokemon is now Paralyzed."),
  Magnet: mon("[C] Repel: 20 damage. If Magnet and the Defending Pokemon don't have the same number of Energy cards attached to them, the player controlling the Active Pokemon with the fewest number of Energy cards attached to it switches 1 of his or her Benched Pokemon with his or her Active Pokemon."),
  Tail: mon("[C] Sweep: 30 damage. Your opponent flips a coin until he or she gets heads. For each tails, remove an Energy card attached to the Defending Pokemon and put it on the bottom of your opponent's deck."),
  Bargain: mon("[C] Offer: 80 damage. Before Bargain does damage, your opponent may discard 2 cards from his or her hand. If he or she does, this attack's base damage is 10 instead of 80."),
  Spite: mon('[C] Regret: 40+ damage. If Spite is in your discard pile, this attack does 40 damage plus 40 more damage, then search your discard pile for Spite, show it to your opponent, and shuffle it into your deck.'),
  Ruin: mon('[C] Scorch: 50 damage. Flip a coin for each [R] Energy card attached to Ruin. For each heads, discard a [R] Energy card attached to Ruin or this attack does nothing. Then, for each heads, choose an Energy card attached to the Defending Pokemon and discard it. If it has fewer Energy cards than that, remove all of them.'),
  Ember: mon('[C] Kindle: 30+ damage. Flip 2 coins. For each heads, discard a [R] Energy card attached to Ember or this attack does nothing. This attack does 30 damage plus 20 damage for each heads.'),
  Shade: mon("[C] Gloom: 30+ damage. If there are any [D] Energy cards attached to Shade, discard 1 of them and this attack does 30 damage plus 20 more damage (plus 10 more damage for the [D] Energy you discarded). If there aren't any, this attack does 30 damage.", { Type: 'Fire' }),
  Mirror: mon("[C] Glare: If an attack does damage to Mirror during your opponent's next turn (even if Mirror is Knocked Out), flip a coin. If heads, prevent all damage done to Mirror from that attack (any other effects of attacks still happen) and do 20 damage to the attacking Pokemon.", { Type: 'Fire' }),
  Blur: mon('[C] Flicker: Whenever Blur is attacked, your opponent flips a coin. If tails, that attack does no damage to Blur. (Any other effects of the attack still happen.) This effect lasts until Blur takes damage (or is Benched or is evolved).'),
  Grower: mon("[C] Swell: Flip a coin. If heads, Grower's maximum HP is now 80 and Grower's Slam attack's base damage is 30 instead of 10. (Benching Grower ends this effect.) | [C] Slam: 10 damage.", { HP: '50' }),
  Burner: mon("[C] Overheat: 100 damage. Before doing damage, count the remaining HP of the Defending Pokemon. If that Pokemon is Knocked Out by this attack, Burner does damage to itself equal to this attack's damage minus the remaining HP of the Defending Pokemon. This attack's damage isn't affected by Weakness, Resistance, Poke-Powers, Poke-Bodies, or any other effects on that Pokemon.", { Type: 'Fire' }),
  Roarer: mon("[C] Bellow: Put 8 damage counters on the Defending Pokemon. If that Pokemon would be Knocked Out by this attack, put any damage counters not necessary to Knock Out the Defending Pokemon on your opponent's Benched Pokemon in any way you like."),
  Swarmling: mon("[C] Swarm: 10x damage. Does 10 damage times the number of Swarmlings you have in play. Before doing damage, you may search your deck for any number of Basic Pokemon named Swarmling and put them onto your Bench. (You can't get more cards with this attack than you have room on your Bench.) If you do, shuffle your deck afterward."),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy - Special', Text: 'Provides [D] Energy. If the Pokemon this card is attached to attacks, the attack does 10 more damage to the Active Pokemon (after applying Weakness and Resistance).' }, 'Night Energy': { Stage: 'Energy - Special', Text: 'Provides [D] Energy.' },
}
/** Ann attacks Bob. `coins` is how the coins fall, and the last one goes on. */
const start = (t: TestContext, anns: string[], bobs: string[], coins: boolean[] = [true], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = match(t, CARDS, anns, bobs, { a: ['Fire Energy'], b: ['Water Energy'], ...on }, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  const tied = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat)?.id && !c.under).length
  const hits = (v: typeof g.a, which = 0) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); if (g.last(v)?.question) g.answer(v, which) }
  const port = (p: string, v = g.a) => { const q = g.q(v)!; v.do({ do: 'answer', step: q.step, port: p }) }
  /** Chooses the first card that can be chosen, as long as somebody is asked for one. */
  const first = (v = g.a) => { for (let i = 0; i < 9 && g.q(v)?.cards; i++) { const q = g.q(v)!; v.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok)!.id] }) } }
  const { deck, discard } = g.room.game.rules, stow = (zone: string) => g.a.do({ do: 'pile', ids: g.a.hand().map(c => c.id), zone, at: 'top' })
  return { ...g, deck, discard: discard!, stow, tied, hits, port, first, active: (seat: number) => g.data.table.filter(c => c.holder === seat && !c.on).map(c => g.data.prints[c.print].name).filter(n => g.slot(n, seat) === 'active') }
}

test('one coin for each Benched Pokemon: heads hurt it, and all tails together hurt the attacker', t => {
  const g = start(t, ['Storm'], ['Plain', 'Spare', 'Other', 'Small'], [true, false, false]); g.hits(g.a)
  assert.equal(g.harm('Plain'), 40); assert.deepEqual(['Spare', 'Other', 'Small'].map(n => g.harm(n)).sort(), [0, 0, 20]); assert.equal(g.harm('Storm', 0), 20)
  const all = start(t, ['Storm'], ['Plain', 'Spare'], [true]); all.hits(all.a); assert.equal(all.harm('Storm', 0), 0)
})
test('the switch after "If heads" belongs to heads, and the opponent chooses', t => {
  const g = start(t, ['Wave'], ['Weak', 'Spare', 'Other'], [true]); g.hits(g.a)
  assert.equal(g.harm('Weak'), 10); assert.equal(g.harm('Spare'), 10); assert.ok(!g.q(g.a)); assert.ok(g.q(g.b)); g.first(g.b); assert.notDeepEqual(g.active(1), ['Weak'])
  const tails = start(t, ['Wave'], ['Weak', 'Spare'], [false]); tails.hits(tails.a); assert.equal(tails.harm('Spare'), 0); assert.ok(!tails.q(tails.b)); assert.deepEqual(tails.active(1), ['Weak'])
})
test('counters on itself, and then Energy only if it is still there', t => {
  const g = start(t, ['Drummer'], ['Plain'], [true], {}, ['Fire Energy', 'Water Energy']); g.stow(g.deck); g.hits(g.a)
  assert.equal(g.harm('Drummer', 0), 30); const ids = g.q()!.cards!.filter(c => c.ok).map(c => c.id).slice(0, 2); assert.equal(ids.length, 2); g.a.do({ do: 'answer', step: g.q()!.step, port: 'pick', ids }); assert.equal(g.tied('Drummer'), 3)
  const out = start(t, ['Frail Drummer', 'Spare'], ['Plain'], [true], {}, ['Fire Energy']); out.stow(out.deck); out.hits(out.a); assert.ok(!out.q()?.cards?.some(c => c.front?.name === 'Fire Energy'))
})
test('hits the Active Pokemon or drags up a Benched one first', t => {
  const g = start(t, ['Tongue'], ['Plain', 'Spare', 'Other'], [true]); g.hits(g.a); assert.equal(g.q()!.choices!.length, 2); g.answer(g.a, 1); g.pick('Other')
  assert.deepEqual(g.active(1), ['Other']); assert.equal(g.harm('Other'), 20); assert.equal(g.harm('Plain'), 0); assert.ok(g.card('Other', 1).turn)
  const stay = start(t, ['Tongue'], ['Plain', 'Spare'], [false]); stay.hits(stay.a); stay.answer(stay.a, 0); assert.equal(stay.harm('Plain'), 20); assert.ok(!stay.card('Plain', 1).turn)
  const alone = start(t, ['Tongue'], ['Plain'], [false]); alone.hits(alone.a); assert.ok(!alone.q()); assert.equal(alone.harm('Plain'), 20)
})
test('whoever has fewer Energy cards on the Active Pokemon switches it', t => {
  const mine = start(t, ['Magnet', 'Spare'], ['Plain', 'Other'], [true], { b: ['Water Energy', 'Water Energy'] }); mine.hits(mine.a); mine.first(mine.a); assert.equal(mine.harm('Plain'), 20); assert.deepEqual(mine.active(0), ['Spare']); assert.deepEqual(mine.active(1), ['Plain'])
  const theirs = start(t, ['Magnet', 'Spare'], ['Plain', 'Other', 'Small'], [true], { a: ['Fire Energy', 'Fire Energy'] }); theirs.hits(theirs.a); assert.ok(theirs.q(theirs.b)); theirs.first(theirs.b); assert.deepEqual(theirs.active(0), ['Magnet']); assert.notDeepEqual(theirs.active(1), ['Plain'])
  const same = start(t, ['Magnet', 'Spare'], ['Plain', 'Other']); same.hits(same.a); assert.deepEqual([same.active(0), same.active(1)], [['Magnet'], ['Plain']])
})
test('flips until heads, and each tails puts an Energy card under the deck', t => {
  const g = start(t, ['Tail'], ['Plain'], [false, false, true], { b: ['Water Energy', 'Water Energy', 'Water Energy'] }); g.hits(g.a); g.first()
  assert.equal(g.harm('Plain'), 30); assert.equal(g.tied('Plain', 1), 1); assert.equal(g.data.seats[1]!.piles[g.deck].length + g.b.hand().length, 2)
  const none = start(t, ['Tail'], ['Plain'], [true]); none.hits(none.a); assert.equal(none.tied('Plain', 1), 1)
})
test('the opponent may pay two cards before the damage', t => {
  const hand = (g: ReturnType<typeof start>, n: number) => { for (let i = 0; i < n; i++) g.data.seats[1]!.piles.hand.push({ ...structuredClone(g.card('Plain', 1)), id: `hand ${i}`, zone: 'hand', up: false }) }
  const pays = start(t, ['Bargain'], ['Plain']); hand(pays, 3); pays.hits(pays.a); assert.equal(pays.harm('Plain'), 0); assert.ok(!pays.q(pays.a)); pays.port('yes', pays.b); const q = pays.q(pays.b)!; pays.b.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.slice(0, 2).map(c => c.id) }); assert.equal(pays.data.seats[1]!.piles.hand.length, 1); assert.equal(pays.harm('Plain'), 10)
  const not = start(t, ['Bargain'], ['Plain']); hand(not, 2); not.hits(not.a); not.port('no', not.b); assert.equal(not.harm('Plain'), 80)
  const poor = start(t, ['Bargain'], ['Plain']); hand(poor, 1); poor.hits(poor.a); assert.ok(!poor.q(poor.b)); assert.equal(poor.harm('Plain'), 80)
})
test('more damage for its namesake in the discard pile, which goes into the deck', t => {
  const g = start(t, ['Spite'], ['Plain'], [true], {}, ['Spite']); g.stow(g.discard); g.hits(g.a); g.first()
  assert.equal(g.harm('Plain'), 80); assert.equal(g.data.seats[0]!.piles[g.discard].length, 0); assert.equal(g.data.seats[0]!.piles[g.deck].length, 1)
  const none = start(t, ['Spite'], ['Plain']); none.hits(none.a); assert.equal(none.harm('Plain'), 40)
})
test('each heads discards an Energy of its own and one of the Defending Pokemon', t => {
  const g = start(t, ['Ruin'], ['Plain'], [true, false, true], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], b: ['Water Energy'] }); g.hits(g.a); g.first(); assert.equal(g.harm('Plain'), 50); assert.equal(g.tied('Ruin'), 1); assert.equal(g.tied('Plain', 1), 0)
  const none = start(t, ['Ruin'], ['Plain'], [true], { a: ['Water Energy'] }); none.hits(none.a); assert.equal(none.harm('Plain'), 50); assert.equal(none.tied('Plain', 1), 1)
})
test('each heads costs an Energy, and with too few of them the attack does nothing', t => {
  const g = start(t, ['Ember'], ['Plain'], [true, true], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }); g.hits(g.a); g.first(); assert.equal(g.harm('Plain'), 70); assert.equal(g.tied('Ember'), 1)
  const few = start(t, ['Ember'], ['Plain'], [true, true]); few.hits(few.a); few.first(); assert.equal(few.harm('Plain'), 0); assert.equal(few.tied('Ember'), 1)
  const tails = start(t, ['Ember'], ['Plain'], [false]); tails.hits(tails.a); assert.equal(tails.harm('Plain'), 30); assert.equal(tails.tied('Ember'), 1)
})
test('the discarded Special Energy still adds its damage, after Weakness', t => {
  const real = start(t, ['Shade'], ['Weak'], [true], { a: ['Darkness Energy'] }); real.hits(real.a); real.first(); assert.equal(real.harm('Weak'), 110); assert.equal(real.tied('Shade'), 0)
  const plain = start(t, ['Shade'], ['Plain'], [true], { a: ['Darkness Energy'] }); plain.hits(plain.a); plain.first(); assert.equal(plain.harm('Plain'), 60)
  const other = start(t, ['Shade'], ['Plain'], [true], { a: ['Night Energy'] }); other.hits(other.a); other.first(); assert.equal(other.harm('Plain'), 50); assert.equal(other.tied('Shade'), 0)
  const none = start(t, ['Shade'], ['Plain']); none.hits(none.a); assert.equal(none.harm('Plain'), 30); assert.equal(none.tied('Shade'), 1)
})
test('a shield on heads hits back with Weakness, for one turn', t => {
  const g = start(t, ['Mirror'], ['Weak'], [true]); g.hits(g.a); g.hits(g.b); assert.equal(g.harm('Mirror', 0), 0); assert.equal(g.harm('Weak'), 40)
  const tails = start(t, ['Mirror'], ['Weak'], [false]); tails.hits(tails.a); tails.hits(tails.b); assert.equal(tails.harm('Mirror', 0), 20); assert.equal(tails.harm('Weak'), 0)
})
test('a shield on tails lasts until an attack does damage', t => {
  const g = start(t, ['Blur'], ['Plain'], [false, true, false]); g.hits(g.a); assert.equal(g.data.marks?.length, 1); g.hits(g.b); assert.equal(g.harm('Blur', 0), 0); assert.equal(g.data.marks?.length, 1)
  g.data.turn.n += 2; g.data.turn.seat = 1; g.hits(g.b); assert.equal(g.harm('Blur', 0), 20); assert.equal(g.data.marks?.length ?? 0, 0)
})
test('more HP and a stronger attack until it is Benched', t => {
  const g = start(t, ['Grower'], ['Plain'], [true]); g.hits(g.a); assert.equal(g.data.marks?.length, 2)
  const tails = start(t, ['Grower'], ['Plain'], [false]); tails.hits(tails.a); assert.equal(tails.data.marks?.length ?? 0, 0)
})
test('the damage beyond the HP that were left hits the attacker', t => {
  const g = start(t, ['Burner'], ['Small', 'Other']); g.hits(g.a); assert.equal(g.harm('Burner', 0), 70)
  const lives = start(t, ['Burner'], ['Tail', 'Other']); lives.hits(lives.a); assert.equal(lives.harm('Burner', 0), 0)
})
test('counters that are not needed to Knock Out go to the Bench', t => {
  const g = start(t, ['Roarer'], ['Small', 'Other', 'Spare']); g.hits(g.a); assert.ok(g.q()); g.pick('Other'); for (let i = 0; i < 4; i++) g.pick('Spare'); assert.equal(g.harm('Other'), 10); assert.equal(g.harm('Spare'), 40)
  const all = start(t, ['Roarer'], ['Plain', 'Other']); all.hits(all.a); assert.ok(!all.q()); assert.equal(all.harm('Plain'), 80); assert.equal(all.harm('Other'), 0)
})
test('namesakes from the deck count for the damage', t => {
  const g = start(t, ['Swarmling'], ['Plain'], [true], {}, ['Swarmling', 'Swarmling']); g.stow(g.deck); g.hits(g.a); g.port('yes'); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok).map(c => c.id) }); assert.equal(g.harm('Plain'), 30)
  const no = start(t, ['Swarmling'], ['Plain'], [true], {}, ['Swarmling']); no.stow(no.deck); no.hits(no.a); no.port('no'); assert.equal(no.harm('Plain'), 10)
})
