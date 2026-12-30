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

const mine = (g: ReturnType<typeof start>, seat: number, names: string[], zone: 'hand' | 'deck' | 'discard') => { const l = g.data.seats[seat]!.piles[zone === 'hand' ? 'hand' : zone === 'deck' ? g.deck : g.discard]; for (const n of names) { let print = g.data.prints.findIndex(p => p.name === n); if (print < 0) print = g.data.prints.push({ ...structuredClone(g.data.prints[0]), name: n, fields: MORE[n] ?? CARDS[n] }) - 1; l.push({ ...structuredClone(g.card(g.active(seat)[0], seat)), id: `${zone} ${seat} ${n} ${l.length}`, print, zone: zone === 'hand' ? 'hand' : zone === 'deck' ? g.deck : g.discard, up: zone === 'discard' }) } }
const names = (g: ReturnType<typeof start>, seat: number, zone: 'hand' | 'deck' | 'discard') => g.data.seats[seat]!.piles[zone === 'hand' ? 'hand' : zone === 'deck' ? g.deck : g.discard].map(c => g.data.prints[c.print].name).sort()
const MORE: Record<string, Record<string, string>> = {
  Finisher: mon("[C] Crush: If your opponent has 5 or more Prizes, draw 3 cards. If your opponent has only 1 Prize, choose 2 Energy cards attached to the Defending Pokemon (1 if there is only 1). Your opponent shuffles those cards into his or her deck."),
  Heaper: mon('[C] Pile: 40+ damage. Search your discard pile for all Energy cards and show them to your opponent. If you find any [M] Special Energy cards there this attack does 40 damage plus 30 more damage. Put all of those Energy cards on top of your deck. Shuffle your deck afterward.'),
  Peeker: mon("[C] Peek: 30+ damage. Choose 1 card from your opponent's hand without looking. Look at the card you chose. If that card is a Trainer card, this attack does 30 damage plus 30 more damage, and discard that card. If that card is not a Trainer card, return it to your opponent's hand."),
  Trader: mon("[C] Trade: Look at your opponent's hand and choose 1 card, then have your opponent shuffle that card into his or her deck. Then, show your opponent your hand and he or she chooses 1 card. Shuffle that card into your deck."),
  Giver: mon("[C] Give: Flip a coin. If heads, look at the top card of your opponent's deck. If it's a Trainer card, put it in your opponent's discard pile; otherwise, put it into his or her hand."),
  Nurse: mon('[C] Care: Remove 2 damage counters (1 if there is only 1) from each of your Pokemon. Remove no damage counters from Nurse.'),
  Kicker: mon('[C] Kick: Flip a coin. If heads, choose an Energy card attached to the Defending Pokemon. Your opponent moves that card to 1 of his or her other Pokemon. (If your opponent has no Benched Pokemon, this attack does nothing.)'),
  Coral: mon("[C] Glow: Draw a number of cards up to the number of your opponent's Basic Pokemon in play. (You can't have more than 10 cards in your hand in this way.)"),
  Flash: mon("[C] Touch: If you have any Benched Pokemon, switch 1 of them with Flash. As long as that Pokemon is your Active Pokemon, it can't become Asleep, Confused, Paralyzed, or Poisoned. (All other effects of attacks, Pokemon Powers, and Trainer cards still happen.)"),
  Baton: mon('[C] Pass: 30 damage. If you have any [W] Pokemon on your Bench, remove all [R] Energy cards from Baton and attach them to 1 of those Pokemon, then switch Baton with that Pokemon.'),
  Bubble: mon('[C] Leap: 30 damage. If you have any Benched Pokemon, flip a coin. If heads, take 2 Energy cards attached to Bubble and attach them to 1 of your Benched Pokemon. Then return Bubble and all cards attached to it to your hand.'),
  Miner: mon('[C] Dig: Search your deck for a Trainer card, show it to your opponent, and put it into your hand. If that card is a Pokemon Tool card, you may attach it to 1 of your Pokemon instead. Shuffle your deck afterward.'),
  Pairing: mon("[C] Force: 30+ damage. If Pairing has any React Energy cards attached to it, this attack does 30 damage plus 10 more damage for each Plain and Pairing (both yours and your opponent's) in play."),
  Sleeper: mon('[C] Lull: 10 damage. The Defending Pokemon is now Asleep.'),
  Potion: { Stage: 'Trainer', Text: 'Draw a card.' }, Charm: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +10 HP.' }, 'Metal Energy': { Stage: 'Energy - Special', Text: 'Provides [M] Energy.' }, 'React Energy': { Stage: 'Energy - Special', Text: 'Provides [C] Energy.' }, 'Fire Stone': { Stage: 'Energy' },
}
Object.assign(CARDS, MORE)

test('Energy goes into the deck when the opponent has one Prize, and cards are drawn when they have five', t => {
  const prizes = (g: ReturnType<typeof start>, n: number) => { const l = g.data.seats[1]!.piles.Prizes; for (let i = 0; i < n; i++) l.push({ ...structuredClone(g.card('Plain', 1)), id: `prize ${i}`, zone: 'Prizes', up: false }) }
  const last = start(t, ['Finisher'], ['Plain', 'Spare'], [true], { b: ['Water Energy', 'Water Energy', 'Water Energy'] }); prizes(last, 1); last.hits(last.a); const q = last.q()!; last.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id) }); assert.equal(last.tied('Plain', 1), 1); assert.equal(last.data.seats[1]!.piles[last.deck].length + last.b.hand().length, 2)
  const early = start(t, ['Finisher'], ['Plain', 'Spare']); prizes(early, 5); mine(early, 0, ['Plain', 'Plain', 'Plain', 'Plain'], 'deck'); early.hits(early.a); assert.equal(names(early, 0, 'hand').length, 3); assert.equal(early.tied('Plain', 1), 1)
})
test('all Energy of the discard pile goes into the deck, and a special one adds damage', t => {
  const g = start(t, ['Heaper'], ['Plain']); mine(g, 0, ['Metal Energy', 'Fire Energy', 'Plain'], 'discard'); g.hits(g.a); g.first(); assert.equal(g.harm('Plain'), 70); assert.deepEqual(names(g, 0, 'discard'), ['Plain']); assert.equal(names(g, 0, 'deck').length, 2)
  const no = start(t, ['Heaper'], ['Plain']); mine(no, 0, ['Fire Energy'], 'discard'); no.hits(no.a); no.first(); assert.equal(no.harm('Plain'), 40); assert.deepEqual(names(no, 0, 'deck'), ['Fire Energy'])
})
test('only the attacker sees the card, and a Trainer is discarded for more damage', t => {
  const g = start(t, ['Peeker'], ['Plain']); mine(g, 1, ['Potion'], 'hand'); g.lines(g.b); g.hits(g.a); assert.equal(g.q()!.cards![0].front.name, 'Potion'); assert.ok(!g.q(g.b)); assert.ok(!g.lines(g.b).some(l => l.includes('Potion'))); g.answer(g.a); assert.equal(g.harm('Plain'), 60); assert.deepEqual(names(g, 1, 'discard'), ['Potion'])
  const no = start(t, ['Peeker'], ['Plain']); mine(no, 1, ['Spare'], 'hand'); no.lines(no.b); no.hits(no.a); no.answer(no.a); assert.equal(no.harm('Plain'), 30); assert.deepEqual(names(no, 1, 'hand'), ['Spare']); assert.ok(!no.lines(no.b).some(l => l.includes('Spare')))
  const none = start(t, ['Peeker'], ['Plain']); none.hits(none.a); assert.equal(none.harm('Plain'), 30)
})
test('each player chooses a card of the other hand', t => {
  const g = start(t, ['Trader'], ['Plain']); mine(g, 1, ['Potion', 'Spare'], 'hand'); mine(g, 0, ['Other', 'Small'], 'hand'); g.hits(g.a); g.pick('Potion'); assert.ok(!g.q(g.a)); const q = g.q(g.b)!; g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.front.name === 'Small')!.id] })
  assert.deepEqual(names(g, 0, 'hand'), ['Other']); assert.deepEqual(names(g, 0, 'deck'), ['Small']); assert.equal(names(g, 1, 'hand').concat(names(g, 1, 'deck')).length, 2)
})
test('the top card of the other deck is discarded or given', t => {
  const g = start(t, ['Giver'], ['Plain']); mine(g, 1, ['Spare', 'Potion'], 'deck'); g.hits(g.a); assert.equal(g.q()!.cards![0].front.name, 'Potion'); assert.ok(!g.q(g.b)); g.answer(g.a); assert.deepEqual(names(g, 1, 'discard'), ['Potion'])
  const gift = start(t, ['Giver'], ['Plain']); mine(gift, 1, ['Potion', 'Potion', 'Spare'], 'deck'); gift.hits(gift.a); gift.answer(gift.a); assert.ok(names(gift, 1, 'hand').includes('Spare')); assert.deepEqual(names(gift, 1, 'discard'), [])
  const tails = start(t, ['Giver'], ['Plain'], [false]); mine(tails, 1, ['Spare', 'Potion'], 'deck'); tails.hits(tails.a); assert.ok(!tails.q()); assert.deepEqual(names(tails, 1, 'discard'), [])
})
test('heals all others, also those with its name, but not itself', t => {
  const g = start(t, ['Nurse', 'Spare', 'Nurse'], ['Plain']); for (const c of g.data.table.filter(c => c.holder === 0 && !c.on)) c.counters.white = 3
  g.hits(g.a); assert.deepEqual(g.data.table.filter(c => c.holder === 0 && !c.on).map(c => [g.data.prints[c.print].name, c.counters.white]), g.data.table.filter(c => c.holder === 0 && !c.on).map((c) => [g.data.prints[c.print].name, c.was === 'active' ? 3 : 1]))
})
test('the opponent chooses where the Energy goes', t => {
  const g = start(t, ['Kicker'], ['Plain', 'Spare', 'Other'], [true]); g.hits(g.a); assert.ok(!g.q(g.a)); const q = g.q(g.b)!; assert.equal(q.cards!.filter(c => c.ok).length, 2); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.front.name === 'Other')!.id] }); assert.equal(g.tied('Other', 1), 1); assert.equal(g.tied('Plain', 1), 0)
  const alone = start(t, ['Kicker'], ['Plain'], [true]); alone.hits(alone.a); assert.equal(alone.tied('Plain', 1), 1); const tails = start(t, ['Kicker'], ['Plain', 'Spare'], [false]); tails.hits(tails.a); assert.equal(tails.tied('Plain', 1), 1)
})
test('draws up to a number, but never more than fit into the hand', t => {
  const g = start(t, ['Coral'], ['Plain', 'Spare', 'Other']); mine(g, 0, Array(9).fill('Plain'), 'hand'); mine(g, 0, Array(5).fill('Plain'), 'deck'); g.hits(g.a); assert.deepEqual(g.q()!.choices!.map(c => c.value), [1, 0]); g.answer(g.a); assert.equal(names(g, 0, 'hand').length, 10)
  const few = start(t, ['Coral'], ['Plain', 'Spare', 'Other']); mine(few, 0, Array(5).fill('Plain'), 'deck'); few.hits(few.a); assert.deepEqual(few.q()!.choices!.map(c => c.value), [3, 2, 1, 0])
})
test('the one that came up gets no Special Conditions', t => {
  const g = start(t, ['Flash', 'Spare', 'Other'], ['Sleeper'], [false]); g.hits(g.a); g.pick('Spare'); assert.deepEqual(g.active(0), ['Spare']); g.hits(g.b); assert.equal(g.harm('Spare', 0), 10); assert.ok(!g.card('Spare').turn)
  const alone = start(t, ['Flash'], ['Sleeper'], [false]); alone.hits(alone.a); alone.hits(alone.b); assert.ok(alone.card('Flash').turn)
})
test('takes its Energy along to the one it switches with', t => {
  const g = start(t, ['Baton', 'Spare', 'Other'], ['Plain'], [true], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] }); g.hits(g.a); g.pick('Other'); assert.equal(g.harm('Plain'), 30); assert.deepEqual(g.active(0), ['Other']); assert.equal(g.tied('Other'), 2); assert.equal(g.tied('Baton'), 1)
  const alone = start(t, ['Baton'], ['Plain']); alone.hits(alone.a); assert.equal(alone.harm('Plain'), 30); assert.equal(alone.tied('Baton'), 1)
})
test('hands on two Energy and returns to the hand, only with heads', t => {
  const g = start(t, ['Bubble', 'Spare', 'Other'], ['Plain'], [true], { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] }); g.hits(g.a); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id) }); g.pick('Other'); assert.equal(g.tied('Other'), 2); assert.equal(g.card('Bubble'), undefined); assert.ok(names(g, 0, 'hand').includes('Bubble')); assert.equal(names(g, 0, 'hand').length, 2)
  const tails = start(t, ['Bubble', 'Spare'], ['Plain'], [false]); tails.hits(tails.a); assert.equal(tails.harm('Plain'), 30); assert.deepEqual(tails.active(0), ['Bubble'])
})
test('a Tool that was found may be attached at once', t => {
  const g = start(t, ['Miner', 'Spare'], ['Plain']); mine(g, 0, ['Charm', 'Potion'], 'deck'); g.hits(g.a); g.pick('Charm'); g.port('yes'); g.pick('Spare'); assert.equal(g.tied('Spare'), 1); assert.deepEqual(names(g, 0, 'hand'), [])
  const no = start(t, ['Miner', 'Spare'], ['Plain']); mine(no, 0, ['Charm', 'Potion'], 'deck'); no.hits(no.a); no.pick('Charm'); no.port('no'); assert.deepEqual(names(no, 0, 'hand'), ['Charm'])
  const other = start(t, ['Miner', 'Spare'], ['Plain']); mine(other, 0, ['Charm', 'Potion'], 'deck'); other.hits(other.a); other.pick('Potion'); assert.ok(!other.q()); assert.deepEqual(names(other, 0, 'hand'), ['Potion'])
})
test('counts two names on both sides, with the right Energy only', t => {
  const g = start(t, ['Pairing', 'Pairing', 'Plain'], ['Plain', 'Spare'], [true], { a: ['React Energy'] }); g.hits(g.a); assert.equal(g.harm('Plain'), 70)
  const no = start(t, ['Pairing', 'Plain'], ['Plain']); no.hits(no.a); assert.equal(no.harm('Plain'), 30)
})
