import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Third: mon(), Big: mon(undefined, { HP: '100' }), Blip: mon(undefined, { HP: '70' }), Breakable: mon(undefined, { HP: '70' }), WeakLeaf: mon(undefined, { Type: 'Grass', Weakness: 'Grass x2' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },

  Sweeper: mon('[C] Sweep: 30 damage. Before doing damage, remove 1 damage counter from the Defending Pokemon.'),
  Mutual: mon('[C] Share: You and your opponent remove 1 damage counter from each of your Pokemon with damage counters on them.'),
  Punch: mon('[C] Punch: 40- damage. If the Defending Pokemon has no damage counters on it, this attack does 40 damage. If it has any damage counters on it, this attack does 10 damage.'),
  Drainer: mon('[C] Drain: 30 damage. If Drainer does damage to the Defending Pokemon (after applying Weakness and Resistance), remove a number of damage counters from Drainer equal to half the damage done to the Defending Pokemon (rounded up to the nearest 10). If Drainer has fewer damage counters than that, remove all of them.', { Type: 'Grass' }),
  Venom: mon('[C] Bite: 10 damage. If this attack damages the Defending Pokemon, the Defending Pokemon is now Poisoned and you remove a number of damage counters from Venom equal to half that damage (rounded up to the nearest 10). If Venom has fewer damage counters than that, remove all of them. Either way, the Defending Pokemon is now Poisoned.', { Type: 'Grass' }),
  Sharer: mon("[C] Share: Flip a coin. If heads and if any of your Pokemon have any damage counters on them, then remove 2 damage counters from 1 of them (or 1 if it only has 1). If tails and if any of your opponent's Pokemon have any damage counters on them, choose 1 of them and remove 2 damage counters from it (or 1 if it only has 1)."),
  Hoarder: mon("[C] Hoard: 40 damage. You may discard all [L] Energy cards attached to Hoarder when you use this attack. If you do, put damage counters equal to the amount of Energy cards removed in this way on any number of your opponent's Benched Pokemon in the way you like. (For example, if you discard 3 [L] Energy cards, you can put 1 damage counter on 1 of your opponent's Benched Pokemon and 2 on another.)"),
  Sunny: mon('[C] Sun: Flip a coin. If heads, remove all damage counters from Sunny. Search your deck for a card that evolves from Sunny and attach that card to Sunny. This counts as evolving Sunny. Shuffle your deck afterward.', { Type: 'Grass' }),
  Grown: mon(undefined, { Stage: 'Stage 1 - Sunny' }),
  Kindler: mon("[C] Kind: Choose 1 of your opponent's Pokemon. Remove any number of damage counters from that Pokemon, then draw that many cards."),
  Summoner: mon("[C] Call: Choose 1 Basic Pokemon in any player's discard pile. Put it onto that player's Bench. Put a number of damage counters on that Pokemon equal to half its HP (rounded down to the nearest 10). (You can't put a Pokemon on a Bench that's full.)"),
  Comet: mon('[C] Comet: Your opponent discards the top card from his or her deck. Then you remove a damage counter from Comet.'),
  Washer: mon('[C] Wash: If you have any Benched Pokemon, flip a coin. If heads, remove all damage counters from 1 of your Benched Pokemon and discard all Energy cards attached to it.', { Type: 'Water' }),
  Shower: mon('[C] Shower: 30 damage. The Defending Pokemon is now Asleep. Remove 1 damage counter from each Benched Pokemon (yours and your opponent\'s) with any damage counters on it.', { Type: 'Water' }),

  Cheer: mon("Poke-Power: Cheer. Once during your turn (before your attack), choose 1 of your Benched Pokemon and flip a coin. If heads, count the number of Energy attached to Cheer and then remove that many damage counters from the chosen Benched Pokemon. This power can't be used if Cheer is affected by a Special Condition. | [C] Tap: 10 damage."),
  Mend: mon("Poke-Power: Mend. Once during your turn (before your attack), if your opponent has 3 or fewer Prizes, you may move 1 damage counter from 1 Pokemon (yours or your opponent's) to another (even if it would Knock Out the other Pokemon). This power can't be used if Mend is affected by a Special Condition. | [C] Tap: 10 damage."),
  Bloom: mon("Pokemon Power: Pollen. If an attack does damage to Bloom while it's your Active Pokemon (even if it's Knocked Out), flip a coin. If heads, your opponent's Active Pokemon is now Confused. This power works even while Bloom is Asleep, Confused, or Paralyzed. | [G][G][G] Drain Deep: 30 damage. If Bloom does damage to the Defending Pokemon (after applying Weakness and Resistance), remove a number of damage counters from Bloom equal to half the damage done to the Defending Pokemon (rounded up to the nearest 10). If Bloom has fewer damage counters than that, remove all of them.", { Type: 'Grass' }),
  'Echo One': mon("Poke-Power: Call. Once during your turn (before your attack), you may move 1 damage counter from 1 of your Pokemon with Echo in its name to Echo One. This power can't be used if Echo One has 10 HP left. This power can be used even if Echo One is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.", { HP: '40' }),
  'Echo Two': mon(),
  Puff: mon('Pokemon Power: Soft. When you play Puff from your hand, you may flip a coin. If heads, remove 8 damage counters from Puff. If tails, remove 4 damage counters from Puff. Either way, if Puff has fewer damage counters than that, remove all of them.', { Stage: 'Stage 1 - Seed' }),
  Breaker: mon('Pokemon Power: Break. When you play Breaker from your hand, if it is on your Bench, remove 3 damage counters from your Active Pokemon. If it has fewer damage counters than that, remove all of them. Then, switch Breaker with your Active Pokemon.', { Stage: 'Stage 1 - Seed' }),
  Helper: item('Discard 1 Energy card attached to 1 of your own Pokemon in order to remove up to 4 damage counters from that Pokemon.'),
  Ground: stadium('Whenever a Pokemon with Builder in its name evolves, its owner removes 2 damage counters from that Pokemon (or 1 if it only has 1).'),
  'Builder One': mon(), 'Builder Two': mon(undefined, { Stage: 'Stage 1 - Builder One' }),
  'Shadow One': mon(), Darkling: mon(undefined, { Type: 'Darkness' }),
  Striker: mon('[C] Beat: 50 damage. If the Defending Pokemon has Shadow in its name or is a [D] Pokemon, flip a coin. If heads, this attack does 100 damage instead of 50.'),
  Siphon: mon('[C] Siphon: Count the number of Energy attached to Siphon and then remove that many damage counters from this Pokemon.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const q = (v = g.a) => g.q(v)
  const claim = (port: string, label?: string | number, v = g.a) => { const x = q(v); assert.ok(x, 'nothing is asked'); const c = x.choices.find(c => c.port === port && (label === undefined || (typeof label === 'number' ? c.value === label : c.label?.includes(label)))); assert.ok(c, `no ${port} ${label}: ${x.choices.map(c => `${c.port}:${c.label}:${c.value}`).join(' | ')}`); v.do({ do: 'answer', step: x.step, port: c.port, value: c.value }) }
  const pick = (name: string, v = g.a) => { const x = q(v); assert.ok(x?.cards, 'no cards are asked for'); const c = x.cards.find(c => c.ok && c.front.name === name); assert.ok(c, `no ${name}: ${x.cards.map(c => c.front.name).join(',')}`); v.do({ do: 'answer', step: x.step, port: 'pick', ids: [c.id] }) }
  const use = (n: string) => { g.a.do({ do: 'ability', id: g.card(n).id }); if (q()?.choices[0]?.port === 'power') claim('power') }
  const go = (v = g.a) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); const x = q(v); if (x?.choices[0]?.port === 'attack') v.do({ do: 'answer', step: x.step, port: 'attack', value: x.choices[0].value }) }
  const rest = (v = g.a) => { for (let i = 0; q(v); i++) { assert.ok(i < 20, q(v)?.text); const x = q(v)!; if (x.cards) pick(x.cards.find(c => c.ok)?.front.name ?? x.cards[0].front.name, v); else v.do({ do: 'answer', step: x.step, port: x.choices[0].port, value: x.choices[0].value }) } }
  const feed = (n: string, to: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === n)!.id], to: g.card(to).id })
  return { ...g, game, rules, pile, give, q, claim, pick, use, go, rest, feed, hand: (seat = 0) => pile(HAND, seat), deck: rules.deck!, discard: rules.discard!, harm: (n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10, hurt: (n: string, k: number, seat = 0) => { g.card(n, seat).counters.white = k }, flips: () => flips }
}

test('a counter is removed before the damage, and Pokémon on both sides give one up', t => {
  const g = match(t, ['Sweeper'], ['Breakable'], { a: ['Fire Energy'] }); g.hurt('Breakable', 4, 1); g.go(); assert.ok(g.card('Breakable', 1), 'it would have been Knocked Out'); assert.equal(g.harm('Breakable'), 60)
  const h = match(t, ['Mutual', 'Next', 'Third'], ['Plain', 'Wet'], { a: ['Fire Energy'] }); h.hurt('Mutual', 2); h.hurt('Next', 1); h.hurt('Plain', 2, 1); h.hurt('Wet', 1, 1); h.go(); assert.deepEqual([h.harm('Mutual', 0), h.harm('Next', 0), h.harm('Third', 0), h.harm('Plain'), h.harm('Wet')], [10, 0, 0, 10, 0])
})

test('the printed damage is replaced by the one that is asked for', t => {
  const g = match(t, ['Punch'], ['Plain'], { a: ['Fire Energy'] }); g.go(); assert.equal(g.harm('Plain'), 40)
  const h = match(t, ['Punch'], ['Plain'], { a: ['Fire Energy'] }); h.hurt('Plain', 1, 1); h.go(); assert.equal(h.harm('Plain'), 20, '10 that was there and 10 more')
})

test('half of the damage that was done is healed, but only if it was done', t => {
  for (const [had, left] of [[5, 2], [2, 0]] as const) { const g = match(t, ['Drainer'], ['WeakLeaf'], { a: ['Grass Energy'] }); g.hurt('Drainer', had); g.go(); assert.equal(g.harm('WeakLeaf'), 60); assert.equal(g.harm('Drainer', 0), left * 10) }
})

test('the Defending Pokémon is Poisoned either way, and half of the damage is healed', t => {
  const g = match(t, ['Venom'], ['WeakLeaf'], { a: ['Grass Energy'] }); g.hurt('Venom', 3); g.go(); const poison = g.room.game.rules.ours!.texts!.poisoned as string
  assert.equal(g.harm('WeakLeaf'), 30, '20 from the attack and 10 from Poison between turns'); assert.equal(g.harm('Venom', 0), 20); assert.equal(g.card('WeakLeaf', 1).counters[poison], 1)
})

test('a coin picks which side loses counters, and there may be only one to lose', t => {
  const heads = match(t, ['Sharer', 'Next'], ['Plain'], { a: ['Fire Energy'] }, [], [true]); heads.hurt('Sharer', 3); heads.hurt('Plain', 2, 1); heads.go(); assert.deepEqual([heads.harm('Sharer', 0), heads.harm('Plain')], [10, 20])
  const tails = match(t, ['Sharer', 'Next'], ['Plain'], { a: ['Fire Energy'] }, [], [false]); tails.hurt('Sharer', 3); tails.hurt('Plain', 2, 1); tails.go(); assert.deepEqual([tails.harm('Sharer', 0), tails.harm('Plain')], [30, 0])
  const one = match(t, ['Sharer', 'Next'], ['Plain'], { a: ['Fire Energy'] }, [], [false]); one.hurt('Plain', 1, 1); one.go(); assert.equal(one.harm('Plain'), 0)
  const none = match(t, ['Sharer'], ['Plain'], { a: ['Fire Energy'] }, [], [true]); none.go(); assert.equal(none.harm('Plain'), 0)
})

test('Lightning Energy that was discarded becomes counters spread on the Bench', t => {
  const g = match(t, ['Hoarder'], ['Plain', 'Next', 'Wet'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Fire Energy'] }); g.go(); g.claim('yes')
  for (const name of ['Next', 'Next', 'Wet']) g.pick(name)
  assert.equal(g.harm('Plain'), 40); assert.deepEqual(['Next', 'Wet'].map(n => g.harm(n)), [20, 10]); assert.ok(g.card('Fire Energy')); assert.equal(g.card('Lightning Energy'), undefined)
  const no = match(t, ['Hoarder'], ['Plain', 'Next'], { a: ['Fire Energy'] }); no.go(); no.claim('no'); assert.equal(no.harm('Plain'), 40); assert.deepEqual(['Next', 'Wet'].map(n => no.harm(n, 1)), [0, 0])
})

test('a coin for healing does not stop the evolution that follows', t => {
  for (const [coin, left] of [[true, 0], [false, 30]] as const) {
    const g = match(t, ['Sunny'], ['Plain'], { a: ['Grass Energy'] }, [], [coin]); g.give(['Grown', 'Wet'], 0, g.deck); g.hurt('Sunny', 3); g.go()
    if (g.q()?.cards) g.pick('Grown')
    assert.equal(g.slot('Grown'), 'active'); assert.equal(g.harm('Grown', 0), left); assert.equal(g.pile(g.deck).length, 1)
  }
})

test('any number of counters may be removed to draw that many cards', t => {
  const g = match(t, ['Kindler'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Plain', 3, 1); g.give(['Next', 'Next', 'Next', 'Next'], 0, g.deck); g.go(); assert.deepEqual(g.q()!.choices.map(c => c.value), [0, 1, 2, 3]); g.claim('n', 2); assert.deepEqual([g.harm('Plain'), g.hand().length], [10, 2])
  const h = match(t, ['Kindler'], ['Plain'], { a: ['Fire Energy'] }); h.hurt('Plain', 2, 1); h.give(['Next', 'Next', 'Next'], 0, h.deck); h.go(); h.claim('n', 0); assert.deepEqual([h.harm('Plain'), h.hand().length], [20, 0])
})

test('a Basic Pokémon comes from either discard pile with half of its HP in counters', t => {
  const g = match(t, ['Summoner'], ['Plain'], { a: ['Fire Energy'] }); g.give(['Blip'], 1, g.discard); g.go(); g.claim('choose', "opponent's"); if (g.q()?.cards) g.pick('Blip'); assert.equal(g.slot('Blip', 1), 'bench'); assert.equal(g.harm('Blip'), 30)
  const h = match(t, ['Summoner'], ['Plain'], { a: ['Fire Energy'] }); h.give(['Big'], 0, h.discard); h.go(); h.claim('choose', 'Your discard'); if (h.q()?.cards) h.pick('Big'); assert.equal(h.slot('Big'), 'bench'); assert.equal(h.harm('Big', 0), 50)
  const full = match(t, ['Summoner'], ['Plain', 'Next', 'Wet', 'Seed', 'Third', 'Big'], { a: ['Fire Energy'] }); full.give(['Blip'], 1, full.discard); full.go(); full.claim('choose', "opponent's"); assert.ok(!full.card('Blip', 1), 'the Bench is full')
})

test('the top card of the opponent is discarded, and then one counter is removed from the attacker', t => {
  const g = match(t, ['Comet'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Comet', 2); g.give(['Next'], 1, g.deck); g.go(); assert.equal(g.harm('Comet', 0), 10); assert.deepEqual(g.pile(g.discard, 1), ['Next'])
})

test('a Bench may be chosen to lose all counters and Energy', t => {
  for (const coin of [true, false]) {
    const g = match(t, ['Washer', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy'] }, ['Water Energy'], [coin]); g.feed('Water Energy', 'Next'); g.hurt('Next', 3); g.hurt('Wet', 2); g.go()
    if (coin) { if (g.q()?.cards) g.pick('Next'); assert.deepEqual([g.harm('Next', 0), g.harm('Wet', 0)], [0, 20]); assert.equal(g.card('Water Energy'), undefined); assert.ok(g.card('Fire Energy')) } else { assert.deepEqual([g.harm('Next', 0), g.harm('Wet', 0)], [30, 20]); assert.ok(g.card('Water Energy')) }
  }
  const none = match(t, ['Washer'], ['Plain'], { a: ['Fire Energy'] }); none.go(); assert.equal(none.flips(), 0)
})

test('both Benches give up counters, except for the ones without any', t => {
  const g = match(t, ['Shower', 'Next', 'Third'], ['Plain', 'Wet', 'Seed'], { a: ['Water Energy'] }); g.hurt('Next', 2); g.hurt('Third', 1); g.hurt('Wet', 2, 1); g.hurt('Seed', 0, 1); g.go(); assert.deepEqual([g.harm('Next', 0), g.harm('Third', 0), g.harm('Plain'), g.harm('Wet'), g.harm('Seed')], [10, 0, 30, 10, 0]); assert.ok(g.lines(g.a).some(l => /Plain is now Asleep/.test(l)))
})

test('an Ability asks for Energy on its owner and removes counters from the chosen Bench', t => {
  for (const [coin, left] of [[true, 0], [false, 30]] as const) {
    const g = match(t, ['Cheer', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy'] }, ['Fire Energy'], [coin]); g.feed('Fire Energy', 'Cheer'); g.hurt('Next', 3); g.hurt('Wet', 2); g.use('Cheer')
    if (g.q()?.cards) g.pick('Next'); assert.equal(g.harm('Next', 0), coin ? 10 : 30); assert.equal(g.harm('Wet', 0), 20, coin ? 'not the one that was chosen' : 'tails changes nothing')
    assert.equal(g.flips(), 1)
  }
  const blocked = match(t, ['Cheer', 'Next'], ['Plain'], { a: ['Fire Energy'] }, [], [true]); blocked.hurt('Next', 3); blocked.card('Cheer').counters[blocked.room.game.rules.ours!.texts!.poisoned as string] = 1; blocked.use('Cheer'); assert.ok(!blocked.q()); assert.equal(blocked.harm('Next', 0), 30)
})

test('a counter moves between Pokémon of either player when the Prizes are low enough', t => {
  const g = match(t, ['Mend'], ['Plain', 'Next'], { a: ['Fire Energy'] }); g.give(['Plain', 'Plain', 'Plain'], 1, 'Prizes'); g.hurt('Plain', 2, 1); g.use('Mend')
  if (g.q()?.choices[0]?.port === 'yes') g.claim('yes'); if (g.q()?.cards) g.pick('Mend'); assert.deepEqual([g.harm('Mend', 0), g.harm('Plain')], [10, 10])
  const high = match(t, ['Mend'], ['Plain'], { a: ['Fire Energy'] }); high.give(['Plain', 'Plain', 'Plain', 'Plain'], 1, 'Prizes'); high.hurt('Plain', 2, 1); high.use('Mend'); while (high.q()) high.rest(); assert.equal(high.harm('Plain'), 20)
})

test('a damaged Active Pokémon may Confuse the attacker, and only while it is Active', t => {
  for (const coin of [true, false]) {
    const g = match(t, ['Bloom'], ['Plain'], { b: ['Fire Energy'] }, [], [coin]); g.a.do({ do: 'turnto', by: 1 }); g.go(g.b); const confused = Boolean(g.card('Plain', 1).turn)
    assert.equal(confused, coin)
  }
  const bench = match(t, ['Plain', 'Bloom'], ['Plain'], { b: ['Fire Energy'] }, [], [true]); bench.a.do({ do: 'turnto', by: 1 }); bench.go(bench.b); assert.ok(!bench.card('Plain', 1).turn)
})

test('half of the damage that an attack does is healed from the attacker', t => {
  for (const [had, left] of [[5, 2], [2, 0]] as const) { const g = match(t, ['Bloom'], ['WeakLeaf'], { a: ['Grass Energy', 'Grass Energy', 'Grass Energy'] }); g.hurt('Bloom', had); g.go(); assert.equal(g.harm('WeakLeaf'), 60); assert.equal(g.harm('Bloom', 0), left * 10) }
})

test('an Ability cannot be used with 10 HP left, and moves a counter from a named one', t => {
  const low = match(t, ['Echo One', 'Echo Two'], ['Plain'], { a: ['Fire Energy'] }); low.hurt('Echo One', 3); low.hurt('Echo Two', 2, 0); low.use('Echo One'); assert.ok(!low.q()); assert.equal(low.harm('Echo One', 0), 30)
  const ok = match(t, ['Echo One', 'Echo Two'], ['Plain'], { a: ['Fire Energy'] }); ok.hurt('Echo One', 2); ok.hurt('Echo Two', 2, 0); ok.use('Echo One'); if (ok.q()?.choices[0]?.port === 'yes') ok.claim('yes'); if (ok.q()?.cards) ok.pick('Echo Two'); assert.deepEqual([ok.harm('Echo One', 0), ok.harm('Echo Two', 0)], [30, 10])
})

test('a Pokémon played onto the Bench removes counters and takes the Active Spot', t => {
  for (const [had, left] of [[4, 1], [2, 0]] as const) {
    const g = match(t, ['Plain', 'Seed'], ['Plain'], {}, ['Breaker']); g.hurt('Plain', had); g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Breaker')!.id, on: g.card('Seed').id }); assert.equal(g.slot('Breaker'), 'active'); assert.equal(g.harm('Plain', 0), left * 10)
  }
  const active = match(t, ['Seed', 'Plain'], ['Plain'], {}, ['Breaker']); active.hurt('Seed', 3); active.a.do({ do: 'evolve', id: active.a.hand().find(c => c.front.name === 'Breaker')!.id, on: active.card('Seed').id }); assert.equal(active.slot('Breaker'), 'active'); assert.equal(active.harm('Breaker', 0), 30)
})

test('an Item discards one of your own Energy to heal up to four counters', t => {
  const g = match(t, ['Plain'], ['Plain'], { a: ['Fire Energy'] }, ['Helper']); g.hurt('Plain', 5); g.put(g.a, 'Helper', 1.32, -0.72, true); assert.match(g.q()!.hint!, /How many/); g.claim('n', 4); assert.deepEqual([g.harm('Plain', 0), g.card('Fire Energy')], [10, undefined])
  const two = match(t, ['Plain'], ['Plain'], { a: ['Fire Energy'] }, ['Helper']); two.hurt('Plain', 2); two.put(two.a, 'Helper', 1.32, -0.72, true); assert.deepEqual(two.q()!.choices.map(c => c.value), [1, 2]); two.claim('n', 2); assert.equal(two.harm('Plain', 0), 0)
  const none = match(t, ['Plain'], ['Plain'], {}, ['Helper']); none.hurt('Plain', 3); none.put(none.a, 'Helper', 1.32, -0.72, true); assert.match(none.lines(none.a).join(), /by hand/); assert.equal(none.harm('Plain', 0), 30)
})

test('when a named Pokémon evolves, its owner removes up to two counters', t => {
  const g = match(t, ['Builder One'], ['Plain'], {}, ['Ground', 'Builder Two']); g.lay('Ground'); g.hurt('Builder One', 3); g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Builder Two')!.id, on: g.card('Builder One').id }); assert.equal(g.harm('Builder Two', 0), 10)
  const one = match(t, ['Builder One'], ['Plain'], {}, ['Ground', 'Builder Two']); one.lay('Ground'); one.hurt('Builder One', 1); one.a.do({ do: 'evolve', id: one.a.hand().find(c => c.front.name === 'Builder Two')!.id, on: one.card('Builder One').id }); assert.equal(one.harm('Builder Two', 0), 0)
})

test('a Pokémon played from the hand onto the Bench heals by the coin and clamps to what is there', t => {
  for (const [coin, had, left] of [[true, 10, 20], [true, 6, 0], [false, 6, 20]] as const) {
    const g = match(t, ['Seed'], ['Plain'], {}, ['Puff'], [coin]); g.hurt('Seed', had); g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Puff')!.id, on: g.card('Seed').id }); assert.equal(g.q()?.choices[0]?.port, 'yes'); g.claim('yes'); assert.equal(g.harm('Puff', 0), left)
  }
})

test('the Defending Pokémon is named in a way or has a type for the bigger damage', t => {
  for (const [foe, coin, harm] of [['Plain', true, 50], ['Shadow One', true, 100], ['Shadow One', false, 50], ['Darkling', true, 100]] as const) {
    const g = match(t, ['Striker'], [foe], { a: ['Fire Energy'] }, [], [coin]); g.go(); assert.equal(g.harm(foe), harm, `${foe} ${coin}`)
  }
})

test('Energy attached to the attacker is counted and removed as counters', t => {
  const g = match(t, ['Siphon'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }); g.hurt('Siphon', 2); g.go(); assert.equal(g.harm('Siphon', 0), 0)
  const h = match(t, ['Siphon'], ['Plain'], { a: ['Fire Energy'] }); h.hurt('Siphon', 2); h.go(); assert.equal(h.harm('Siphon', 0), 10)
})
