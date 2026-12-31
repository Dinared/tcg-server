import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const STADIUM_RULE = "This card stays in play when you play it. Discard this card if another Stadium card comes into play. If another card with the same name is in play, you can't play this card."
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Foe: mon(), FoeNext: mon(),
  Keep: stadium(`Whenever either player plays a Stadium card from their hand, discard that Stadium card after discarding this one. (The new Stadium card has no effect.) | ${STADIUM_RULE}`),
  Other: stadium(`Once during each player's turn, that player may draw a card. | ${STADIUM_RULE}`), Third: stadium(`Once during each player's turn, that player may draw a card. | ${STADIUM_RULE}`),
  Dusty: stadium(`Whenever either player switches their Poisoned Active Pokemon with 1 of their Benched Pokemon with the effect of a Trainer card, the new Active Pokemon is now affected by that Special Condition. | ${STADIUM_RULE}`),
  Swap: item('Switch your Active Pokemon with 1 of your Benched Pokemon.'), Pull: item("Switch 1 of your opponent's Benched Pokemon with their Active Pokemon."),
  Dashing: mon('[C] Dash: 10 damage. Switch this Pokemon with 1 of your Benched Pokemon.'),
  Berry: mon("Odd Berry: If Berry is damaged by an attack from your opponent's [F] Pokemon, remove 4 damage counters at the end of that turn. | [C] Hit: 10 damage.", { Type: 'Water' }),
  Puncher: mon('[C] Punch: 60 damage.', { Type: 'Fighting' }), Splasher: mon('[C] Splash: 60 damage.', { Type: 'Water' }), Nudger: mon('[C] Nudge: 30 damage.', { Type: 'Fighting' }),
  Arena: stadium(`Whenever a player attacks with a Pokemon with Bolt in its name, they may flip a coin. If heads, and if that Pokemon's attack does damage to the Defending Pokemon (after applying Weakness and Resistance), that attack does 10 more damage to the Defending Pokemon. If tails, the attacking Pokemon does 10 damage to itself in addition to whatever its attack usually does. | ${STADIUM_RULE}`),
  Seer: { Stage: 'Trainer - Supporter', Text: 'The next time you flip any number of coins for the effect of an attack, Ability, or Trainer card this turn, choose heads or tails for the first coin flip. | You may play only 1 Supporter card during your turn (before your attack).' },
  CoinItem: item('Flip a coin. If heads, draw a card. | You may play any number of Item cards during your turn.'),
  Flipper: mon('Ability: Flip. Once during your turn, you may flip a coin. If heads, draw a card. | [C] Tap: 10 damage.'),
  Reverse: mon('Ability: Reverse. Whenever your opponent flips a coin during their turn, treat it as tails. | [C] Tap: 10 damage.'),
  Twice: mon('[C] Two: 10 damage. Flip a coin. If heads, this attack does 10 more damage. Flip a coin. If heads, this attack does 20 more damage.'),
  Oops: { Stage: 'Trainer - Pokemon Tool', Text: "Attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached. | If the Pokemon this card is attached to uses an attack, if you flip any coins for the damage or effect of that attack, and if any of them are tails, draw 3 cards at the end of your turn. | You may play any number of Item cards during your turn." },
  Tosser: mon('[C] Toss: 10 damage. Flip a coin. If heads, this attack does 20 more damage.'), Mixer: mon('[C] Mix: Flip 2 coins. This attack does 10 damage times the number of heads.'),
  'Bolt Buddy': mon('[C] Zap: 30 damage.'), WeakFire: mon('[C] Nip: 10 damage.', { Type: 'Water', Weakness: 'Fire x2' }), HardFire: mon('[C] Zap: 30 damage.', { Type: 'Water', Resistance: 'Fire -30' }),
}

const game = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { room } = g, { data } = room.game, key = room.game.rules.zones.find(z => z.label === 'Stadium')!.key, discard = room.game.rules.discard!
  const give = (seat: number, name: string, n = 1) => room.game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
  const shared = () => (data.shared[key] ?? []).map((c: { print: number }) => data.prints[c.print].name)
  const pile = (seat: number, zone = discard) => data.seats[seat].piles[zone].map((c: { print: number }) => data.prints[c.print].name)
  const playStadium = (v: typeof g.a, seat: number, name: string) => { const c = data.seats[seat].piles[HAND]!.find((q: { print: number }) => data.prints[q.print].name === name)!; v.do({ do: 'pile', ids: [c.id], zone: key, at: 'top', ...(shared().length ? { old: 'Discard' } : {}) }) }
  const play = (name: string, seat = 0) => g.put(seat ? g.b : g.a, name, 1.32, -0.72, true)
  const why = (v: typeof g.a, f: () => void) => { v.got = []; const before = JSON.stringify(data); f(); const w = g.notices(v)[0] ?? null; if (w) assert.equal(JSON.stringify(data), before, 'nothing changes'); return w?.split('. If a card')[0] ?? null }
  return { ...g, data, discard, key, give, shared, pile, playStadium, play, why }
}
const accept = (g: ReturnType<typeof game>, v = g.a) => { for (let i = 0; g.q(v) && i < 12; i++) { const q = g.q(v)!; if (q.cards) g.pick(...q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.front.name)); else g.answer(v) } }

test('a Stadium discards the next Stadium played from either hand, and counts it', t => {
  const g = game(t, ['Plain'], ['Plain'], {}, ['Keep']); g.give(1, 'Other'); g.give(1, 'Third')
  g.playStadium(g.a, 0, 'Keep'); assert.deepEqual(g.shared(), ['Keep'])
  g.a.do({ do: 'turnto', by: 1 })
  g.playStadium(g.b, 1, 'Other'); assert.deepEqual(g.shared(), [], 'the new Stadium was discarded with the old one'); assert.deepEqual([g.pile(0), g.pile(1)], [['Keep'], ['Other']])
  assert.match(g.why(g.b, () => g.playStadium(g.b, 1, 'Third'))!, /Stadium this turn/, 'it still counts as the Stadium of the turn')
  const h = game(t, ['Plain'], ['Plain'], {}, ['Other']); h.playStadium(h.a, 0, 'Other'); assert.deepEqual(h.shared(), ['Other'], 'nothing keeps it out when no such Stadium is in play')
})

test('a Stadium gives the new Active Pokemon a condition a Trainer switch carried from the old one', t => {
  const g = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Dusty', 'Swap']); g.lay('Dusty')
  const old = g.card('Plain'); old.counters.blue = 1; old.worse = { blue: 30 }
  g.play('Swap'); accept(g)
  const fresh = g.card('Next'); assert.equal(g.slot('Next'), 'active'); assert.deepEqual([fresh.counters.blue, fresh.worse?.blue], [1, 30], 'with the stronger Poison it had'); assert.equal(old.counters.blue, undefined, 'the old one recovers as it leaves the Active Spot')
})
test('without that Stadium, a Trainer switch carries no condition, and neither does an opponent switch or a retreat', t => {
  const plain = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Swap']); plain.card('Plain').counters.blue = 1; plain.play('Swap'); accept(plain); assert.equal(plain.card('Next').counters.blue, undefined)
  const foe = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Dusty', 'Pull']); foe.lay('Dusty'); foe.card('Foe', 1).counters.blue = 1; foe.play('Pull'); accept(foe); assert.equal(foe.slot('FoeNext', 1), 'active'); assert.equal(foe.card('FoeNext', 1).counters.blue, undefined, 'an opponent Trainer does not do this')
  const away = game(t, ['Plain', 'Next'], ['Foe', 'FoeNext'], {}, ['Dusty']); away.lay('Dusty'); away.card('Plain').counters.blue = 1; away.a.do({ do: 'retreat' }); accept(away); assert.equal(away.slot('Next'), 'active'); assert.equal(away.card('Next').counters.blue, undefined, 'retreating does not do this')
  const dash = game(t, ['Dashing', 'Next'], ['Foe'], { a: ['Fire Energy'] }, ['Dusty']); dash.lay('Dusty'); dash.card('Dashing').counters.blue = 1; dash.a.do({ do: 'allow' }); dash.a.do({ do: 'attack' }); accept(dash); assert.equal(dash.slot('Next'), 'active'); assert.equal(dash.card('Next').counters.blue, undefined, 'an attack does not do this')
})

test('a bare ability line reacts to an attack from the named type, and heals its counters at the end of that turn', t => {
  const hit = (bobs: string[], foe: string, dmg: number) => {
    const g = game(t, [foe], bobs, { b: ['Fire Energy'] }); g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); accept(g, g.b)
    return g
  }
  const bold = hit(['Puncher'], 'Berry', 60); assert.equal(bold.harm('Berry', 0), 20, '4 damage counters went away at the end of that turn'); assert.equal(bold.data.turn.seat, 0)
  assert.equal(hit(['Splasher'], 'Berry', 60).harm('Berry', 0), 60, 'not from a [W] Pokemon')
  assert.equal(hit(['Nudger'], 'Berry', 30).harm('Berry', 0), 0, 'fewer counters than that, all of them go')
})

test('a Stadium asks the attacking player to flip for a named attack, and the extra damage comes after Weakness and Resistance', t => {
  const swing = (g: ReturnType<typeof game>, v: typeof g.a, yes: boolean | null) => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' })
    let q = g.q(v)
    if (q?.choices.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.port === 'attack')!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }); q = g.q(v) }
    if (q && yes !== null) { const c = q.choices.find(c => c.port === (yes ? 'yes' : 'no'))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
    return q
  }
  const run = (foe: string, heads: boolean, yes: boolean | null, stadium = true, name = 'Bolt Buddy') => {
    const g = game(t, [name], [foe], { a: name === 'Bolt Buddy' ? ['Fire Energy'] : ['Fire Energy'] }, [stadium ? 'Arena' : 'Swap']); if (stadium) g.lay('Arena'); g.room.game.coin = () => heads
    const q = swing(g, g.a, yes)
    return { g, q }
  }
  const heads = run('WeakFire', true, true); assert.ok(heads.q?.choices.some(c => c.port === 'yes'), 'the attacker is asked'); assert.equal(heads.g.harm('WeakFire', 1), 70, '60 from double Weakness and 10 after it'); assert.equal(heads.g.harm('Bolt Buddy', 0), 0)
  const tails = run('WeakFire', false, true); assert.equal(tails.g.harm('WeakFire', 1), 60); assert.equal(tails.g.harm('Bolt Buddy', 0), 10)
  const decline = run('WeakFire', true, false); assert.equal(decline.g.harm('WeakFire', 1), 60); assert.equal(decline.g.harm('Bolt Buddy', 0), 0)
  assert.equal(run('HardFire', true, true).g.harm('HardFire', 1), 0, 'no damage to add to after Resistance')
  const other = run('WeakFire', true, true, true, 'Plain'); assert.ok(!other.q?.choices.some(c => c.port === 'yes'), 'not another name'); assert.equal(other.g.harm('WeakFire', 1), 100, '50 doubled, and nothing more')
  assert.ok(!run('WeakFire', true, true, false).q?.choices.some(c => c.port === 'yes'), 'not without that Stadium')
  // Bob attacks too, and Bob is the one asked.
  const g = game(t, ['WeakFire'], ['Bolt Buddy'], { b: ['Fire Energy'] }, ['Arena']); g.lay('Arena'); g.room.game.coin = () => true; g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); const qb = g.q(g.b); assert.ok(qb); assert.equal(g.q(g.a), null); g.b.do({ do: 'answer', step: qb!.step, port: 'attack', value: 0 }); const may = g.q(g.b)!; assert.equal(may.choices[0].port, 'yes'); g.b.do({ do: 'answer', step: may.step, port: 'yes' }); assert.equal(g.harm('WeakFire', 0), 70)
})

test('a Tool draws for tails flipped for its own Pokemon attack, at the end of the turn', t => {
  const run = (attacker: string, coins: boolean[], tool = true, deck = 5) => {
    const g = game(t, [attacker], ['Plain'], { a: ['Fire Energy', ...(tool ? ['Oops'] : [])] }); let i = 0; g.room.game.coin = () => coins[Math.min(i++, coins.length - 1)]; const deckKey = g.room.game.rules.deck!; g.room.game.add(0, Array.from({ length: deck }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), deckKey, 'x')
    g.lines(g.a); const before = g.data.seats[0].piles[HAND]!.length; g.hit(); return { g, drew: g.data.seats[0].piles[HAND]!.length - before }
  }
  assert.equal(run('Tosser', [false]).drew, 3, 'a tail draws'); assert.equal(run('Tosser', [true]).drew, 0, 'heads do not')
  assert.equal(run('Mixer', [false]).drew, 3, 'one tail among the coins is enough'); assert.equal(run('Mixer', [true, true]).drew, 0)
  assert.equal(run('Plain', [false], true).drew, 0, 'no coins were flipped for it')
  assert.equal(run('Tosser', [false], false).drew, 0, 'no such Tool')
})

test('a Supporter chooses the first coin of a card effect once, and an effect of tails overrides it', t => {
  const answer = (g: ReturnType<typeof game>, v: typeof g.a, coin = 1) => {
    for (let i = 0; g.q(v) && i < 12; i++) { const q = g.q(v)!; const c = q.choices.find(c => c.port === 'coin') ?? q.choices.find(c => c.port === 'yes') ?? q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.port === 'coin' ? coin : c.value }) }
  }
  const attack = (card: string, chose: number | null, coins: boolean[], bobs = ['Plain']) => {
    const g = game(t, [card], bobs, { a: ['Fire Energy'] }, ['Seer']); let i = 0; g.room.game.coin = () => coins[Math.min(i++, coins.length - 1)]
    if (chose !== null) g.play('Seer')
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    let q = g.q(g.a); assert.ok(q?.choices.some(c => c.port === 'attack'), 'an attack is chosen first'); g.a.do({ do: 'answer', step: q!.step, port: 'attack', value: q!.choices.find(c => c.port === 'attack')!.value })
    q = g.q(g.a)
    if (chose !== null) { assert.ok(q?.choices.some(c => c.port === 'coin'), 'the Supporter asks'); assert.equal(g.q(g.b), null, 'only the right player is asked'); g.a.do({ do: 'answer', step: q!.step, port: 'coin', value: chose }); answer(g, g.a) }
    else { assert.ok(!q || !q.choices.some(c => c.port === 'coin')); if (q) answer(g, g.a) }
    return g
  }
  assert.equal(attack('Tosser', 1, [false]).harm('Plain', 1), 30, 'choosing heads makes the first coin heads')
  assert.equal(attack('Tosser', 0, [true]).harm('Plain', 1), 10, 'choosing tails makes it tails')
  assert.equal(attack('Tosser', null, [false]).harm('Plain', 1), 10, 'without it the coin is a tail')
  assert.equal(attack('Twice', 0, [true]).harm('Plain', 1), 30, 'only the first coin was chosen and the second came up heads')
  const reverse = attack('Tosser', 1, [false], ['Reverse']); assert.equal(reverse.harm('Reverse', 1), 10, 'a card that turns flips to tails wins')
  // A Supporter, an Ability and a Trainer card: the next coin flip uses it, and the one after does not.
  const g = game(t, ['Flipper'], ['Plain'], {}, ['Seer', 'CoinItem', 'CoinItem']); g.room.game.coin = () => false; g.room.game.add(0, Array.from({ length: 8 }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), g.room.game.rules.deck!, 'x')
  g.play('Seer'); const h0 = g.data.seats[0].piles[HAND]!.length; g.play('CoinItem'); const q = g.q(g.a)!; assert.ok(q.choices.some(c => c.port === 'coin')); g.a.do({ do: 'answer', step: q.step, port: 'coin', value: 1 }); assert.equal(g.data.seats[0].piles[HAND]!.length, h0, 'the Trainer card drew a card on heads'); g.play('CoinItem'); assert.ok(!g.q(g.a)); assert.equal(g.data.seats[0].piles[HAND]!.length, h0 - 1, 'the next coin flip is not chosen')
  // An Ability can use it too.
  const h = game(t, ['Flipper'], ['Plain'], {}, ['Seer']); h.room.game.coin = () => false; h.room.game.add(0, Array.from({ length: 5 }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), h.room.game.rules.deck!, 'x'); h.play('Seer'); const n0 = h.data.seats[0].piles[HAND]!.length; h.a.do({ do: 'ability', id: h.card('Flipper').id }); answer(h, h.a, 1); assert.equal(h.data.seats[0].piles[HAND]!.length, n0 + 1, 'an Ability drew on the chosen heads')
  // It ends with the turn.
  const e = game(t, ['Tosser'], ['Plain'], { a: ['Fire Energy'] }, ['Seer']); e.room.game.coin = () => false; e.play('Seer'); e.a.do({ do: 'turnto', by: 1 }); e.a.do({ do: 'turnto', by: 1 }); assert.equal(e.data.turn.seat, 0)
  e.a.do({ do: 'allow' }); e.a.do({ do: 'attack' }); const last = e.q(e.a)!; e.a.do({ do: 'answer', step: last.step, port: 'attack', value: last.choices.find(c => c.port === 'attack')!.value }); assert.ok(!e.q(e.a), 'nothing is asked in the next turn'); assert.equal(e.harm('Plain', 1), 10)
})
