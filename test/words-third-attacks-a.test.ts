import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Next: mon(),
  'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Belt: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Look at this.' },
  Sprayer: mon("[W][W][C][C] Spray: 80 damage. You may do 40 damage instead of 80 to the Defending Pokemon. If you do, this attack does 40 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Cutter: mon('[C] Cutter: 10+ damage. Flip 4 coins. This attack does 10 damage plus 10 more damage if exactly 1 is heads, or 20 more damage if exactly 2 are heads, or 40 more damage if exactly 3 are heads, or 80 more damage if all 4 are heads.'),
  Bolter: mon("[W][W] Bolt: 40 damage. If your opponent has any Benched Pokemon, choose 1 of them and this attack does 10 damage to that Pokemon for each [W] Energy attached to this Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Gadgeter: mon('[C][C] Gadget: 60 damage. If this Pokemon has a Pokemon Tool card attached to it, you may do 100 damage instead of 60 to the Defending Pokemon. If you do, discard that Pokemon Tool card.'),
  Blossy: mon('[C][C][C] Bloom: 50+ damage. If you have at least 3 Blossy in play, this attack does 50 damage plus 50 more damage.'),
  Quaker: mon("[W][C] Quake: 80 damage. Discard a [W] Energy card attached to this Pokemon. Does 10 damage to your Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Raider: mon('[G] Raid: 120 damage. Choose 1 of your Benched Grubby and shuffle that Pokemon and all attached cards into your deck. If you can\'t shuffle a Grubby into your deck, this attack does nothing.'),
  Grubby: mon(),
  Rocker: mon("[C][C][C][C] Rock: 80 damage. You may do 40 damage instead of 80 to the Defending Pokemon. If you do, during your opponent's next turn, any damage done to this Pokemon by attacks is reduced by 40 (after applying Weakness and Resistance)."),
  Hitter: mon('[C] Hit: 60 damage.'),
  Upstreamer: mon('[C] Upstream: 10x damage. Search your discard pile for all Energy cards. This attack does 10 damage times the number of Energy cards you find there. Show them to your opponent, and put them on top of your deck. Shuffle your deck afterward.'),
  Dogpile: mon('[C][C][C] Dogpile: 10x damage. Count the number of Pokemon on your Bench. This attack does 10 times that number of damage to the Defending Pokemon, and this Pokemon does 10 times that number of damage to itself.'),
  Potion: { Stage: 'Trainer - Item', Text: 'Heal 30 damage from 1 of your Pokemon.' }, Ticket: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' },
  Glider: mon('[R][C][C] Sand: 60+ damage. If you attach a [R] Energy card from your hand to this Pokemon during this turn, this attack does 60 damage plus 20 more damage.'),
  Row: mon('[C][C] Link: 50+ damage. This attack does 50 damage plus 30 more damage for each Row (excluding this one) you have in play.'),
  Echoer: mon('[C][C] Echo: 50 damage. Choose Item cards or Supporter cards. During your opponent\'s next turn, they can\'t play any of the chosen cards from their hand.'),
}

/** The attacker uses the attack, choosing the attack if asked. A question about what the text may do is answered with `yes`; other questions are left open. */
const start = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  let q = g.q(); if (q?.choices?.[0]?.port === 'attack') { g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }); q = g.q() }
  return q
}
const attack = (g: ReturnType<typeof match>, yes?: boolean) => {
  const q = start(g); if (q && yes !== undefined && q.choices?.some((c: { port: string }) => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' })
}

/** The steps of an attack line, read as such. */
const stepsOf = (l: object) => (l as { steps: unknown }).steps
const named = (g: ReturnType<typeof match>, name: string) => (v: number) => g.data.table.filter(c => g.data.prints[c.print].name === name && c.holder === v)
const inHand = (g: ReturnType<typeof match>, seat: number, name: string) => g.data.seats[seat].piles[HAND].some((c: { print: number }) => g.data.prints[c.print].name === name)
/** Puts cards into a player's hand, as a test of Trainer cards needs. */
const give = (g: ReturnType<typeof match>, seat: number, names: string[]) => { g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: (cards as Record<string, Record<string, string>>)[name] })), g.room.game.rules.deck, 'x'); g.b.do({ do: 'draw', n: names.length }) }
/** Ends the turn of whoever has it, until the other player has it. */
const endTurn = (g: ReturnType<typeof match>) => { const seat = g.data.turn.seat, v = seat === 0 ? g.a : g.b; for (let i = 0; i < 6 && g.data.turn.seat === seat; i++) v.do({ do: 'turnto', by: 1 }); }

test('a may-wording lowers the damage to the Defending Pokemon and hits one Benched Pokemon only if it is done', t => {
  for (const yes of [true, false]) {
    const g = match(t, cards, ['Sprayer'], ['Plain', 'Mate'], { a: ['Water Energy', 'Water Energy', 'Fire Energy', 'Fire Energy'] })
    attack(g, yes)
    assert.equal(g.harm('Plain'), yes ? 40 : 80)
    assert.equal(g.harm('Mate'), yes ? 40 : 0)
  }
})

test('a may-wording reads as a choice, and the damage to the Benched Pokemon has no Weakness or Resistance', () => {
  const [line] = readPokemon({ name: 'Sprayer', hp: '200', text: cards.Sprayer.Text })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(stepsOf(line), [{ do: 'may', steps: [{ do: 'base', n: 40 }, { do: 'damage', n: 40, to: { side: 'opponent', at: 'bench', pick: 1 }, bench: 'plain' }] }])
})

test('coins that give exactly one, two, three or all four heads add the matching amount', t => {
  for (const [coins, damage] of [[[false, false, false, false], 10], [[true, false, false, false], 20], [[true, true, false, false], 30], [[true, true, true, false], 50], [[true, true, true, true], 90]] as const) {
    const g = match(t, cards, ['Cutter'], ['Plain'], { a: ['Fire Energy'] })
    const left = [...coins]
    g.room.game.coin = () => left.shift() ?? false
    attack(g)
    assert.equal(g.harm('Plain'), damage, `coins ${coins.map(Number)}`)
  }
})

test('damage per Energy goes to the Benched Pokemon that is chosen', t => {
  const g = match(t, cards, ['Bolter'], ['Plain', 'Mate', 'Next'], { a: ['Water Energy', 'Water Energy', 'Water Energy'] })
  attack(g)
  g.pick('Mate')
  assert.equal(g.harm('Mate'), 30)
  assert.equal(g.harm('Next'), 0)
  assert.equal(g.harm('Plain'), 40)
})

test('a Pokemon Tool on the attacker lets the attack do more, and the Tool goes only after yes', t => {
  const belt = (g: ReturnType<typeof match>) => g.data.table.some(c => g.data.prints[c.print].name === 'Belt' && c.on !== undefined)
  const yes = match(t, cards, ['Gadgeter'], ['Plain'], { a: ['Belt', 'Fire Energy', 'Fire Energy'] })
  attack(yes, true)
  assert.equal(yes.harm('Plain'), 100)
  assert.equal(belt(yes), false, 'discarded')
  const no = match(t, cards, ['Gadgeter'], ['Plain'], { a: ['Belt', 'Fire Energy', 'Fire Energy'] })
  attack(no, false)
  assert.equal(no.harm('Plain'), 60)
  assert.equal(belt(no), true, 'kept when not done')
  const without = match(t, cards, ['Gadgeter'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  attack(without)
  assert.equal(without.harm('Plain'), 60)
  assert.equal(without.q(), undefined)
})

test('the extra damage counts only while there are three of that name in play', t => {
  for (const [names, damage] of [[['Blossy', 'Blossy', 'Blossy'], 100], [['Blossy', 'Blossy'], 50]] as const) {
    const g = match(t, cards, [...names], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
    attack(g)
    assert.equal(g.harm('Plain'), damage)
  }
})

test('discarding an Energy and damaging the own Benched Pokemon', t => {
  const g = match(t, cards, ['Quaker', 'Mate'], ['Plain'], { a: ['Water Energy', 'Water Energy', 'Fire Energy'] })
  const water = () => named(g, 'Water Energy')(0).filter(c => c.on !== undefined).length
  assert.equal(water(), 2)
  attack(g)
  if (g.q()) g.pick('Water Energy')
  assert.equal(water(), 1, 'one Water Energy is gone')
  assert.equal(g.harm('Plain'), 80)
  assert.equal(g.harm('Mate', 0), 10)
})

test('a chosen Benched Pokemon goes back into the deck, or the attack does nothing', t => {
  const g = match(t, cards, ['Raider', 'Grubby'], ['Plain'], { a: ['Grass Energy'] })
  attack(g)
  if (g.q()) g.pick('Grubby')
  assert.equal(g.harm('Plain'), 120)
  const none = match(t, cards, ['Raider'], ['Plain'], { a: ['Grass Energy'] })
  attack(none)
  assert.equal(none.harm('Plain'), 0)
  assert.equal(none.q(), undefined)
})

test('a choice between two kinds of card: the other kind can still be played in the next turn', t => {
  const g = match(t, cards, ['Echoer'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  const q = start(g)
  assert.ok(q, 'the attacker is asked')
  assert.equal(q.choices.length, 2)
  g.answer(g.a, 0)
  assert.equal(g.harm('Plain'), 50)
  give(g, 1, ['Potion', 'Ticket'])
  assert.equal(g.data.turn.seat, 1, 'the attack ends the turn of the attacker')
  g.put(g.b, 'Potion', 1.32, -0.72, true)
  assert.ok(inHand(g, 1, 'Potion'), 'the chosen kind is refused')
  g.put(g.b, 'Ticket', 1.32, -0.72, true)
  assert.ok(!inHand(g, 1, 'Ticket'), 'the other kind is played')
  endTurn(g); endTurn(g); assert.equal(g.data.turn.seat, 1)
  g.put(g.b, 'Potion', 1.32, -0.72, true)
  assert.ok(!inHand(g, 1, 'Potion'), 'the restriction ended after their turn')
})


test('a reduction that lasts through the opponent turn reads as a lasting effect on this Pokemon', () => {
  const [line] = readPokemon({ name: 'Rocker', hp: '200', text: cards.Rocker.Text })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(stepsOf(line), [{ do: 'may', steps: [{ do: 'base', n: 40 }, { do: 'lasting', until: "opponent's next turn", effect: { rule: 'takes less', on: { who: 'this' }, n: 40 } }] }])
})

test('a named card in the own discard pile adds damage, and the other copies of a name are counted without this one', () => {
  const [duo] = readPokemon({ name: 'Scout', hp: '60', text: '[P][C][C] Tail: 50+ damage. If Twin Pair is in your discard pile, this attack does 80 more damage.' })
  assert.deepEqual(stepsOf(duo), [{ do: 'if', test: { cards: 1, zone: { zone: 'discard', who: 'you' }, of: { is: 'card', named: 'Twin Pair' } }, steps: [{ do: 'more', n: 80 }] }])
  const [rows] = readPokemon({ name: 'Row', hp: '60', text: '[L][C] Link: 50+ damage. This attack does 50 damage plus 30 more damage for each Row (excluding this one) you have in play.' })
  assert.deepEqual(stepsOf(rows), [{ do: 'more', n: { each: 30, per: { count: 'pokemon', which: { side: 'you', of: [{ is: 'pokemon', named: 'Row', other: true }] } } } }])
})

test('a Pokemon type can be written in lower case', () => {
  const [line] = readPokemon({ name: 'Spark', hp: '60', text: '[L][L] Shock: 20+ damage. This attack does 20 more damage for each of your Benched lightning Pokemon.' })
  assert.deepEqual(stepsOf(line), [{ do: 'more', n: { each: 20, per: { count: 'pokemon', which: { side: 'you', at: 'bench', type: 'L' } } } }])
})

test('the Energy attached this turn from the hand counts for the attached test', () => {
  const [line] = readPokemon({ name: 'Glider', hp: '200', text: '[R][C][C] Sand: 60+ damage. If you attach a [R] Energy card from your hand to this Pokemon during this turn, this attack does 60 damage plus 20 more damage.' })
  assert.deepEqual(stepsOf(line), [{ do: 'base', n: 60 }, { do: 'if', test: { on: { who: 'this' }, attached: { is: 'energy', type: 'R' } }, steps: [{ do: 'more', n: 20 }] }])
})

test('the Retreat Costs of several named Pokemon add up', () => {
  const [line] = readPokemon({ name: 'Stomper', hp: '200', text: '[F][C][C] Footsteps: 30+ damage. This attack does 10 more damage for each [C] in the Retreat Cost of your Snuffle, this Pokemon, and Maulwhale.' })
  assert.deepEqual(stepsOf(line), [{ do: 'more', n: { each: 10, per: { count: 'retreat', on: { side: 'you', pick: 'all', of: [{ is: 'pokemon', named: 'Snuffle' }, { is: 'pokemon', named: 'Stomper' }, { is: 'pokemon', named: 'Maulwhale' }] } } } }])
})

test('the damage to each Pokemon in play is counted from the Bench, to the Defending Pokemon and to itself', t => {
  const g = match(t, cards, ['Dogpile', 'Mate', 'Next'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q(); if (q?.choices?.[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value })
  assert.equal(g.harm('Plain'), 20)
  assert.equal(g.harm('Dogpile', 0), 20)
})

test('a paralysis and poison are not added again after the same attack in the last turn', () => {
  const [line] = readPokemon({ name: 'Pricker', hp: '60', text: '[G][C][C] Needle Shock: 30 damage. The Defending Pokemon is now Paralyzed and Poisoned. Ignore this effect if any of your Pokemon used Needle Shock during your last turn.' })
  assert.deepEqual(stepsOf(line), [{ do: 'if', test: { not: { before: true, attack: 'Needle Shock' } }, steps: [{ do: 'condition', which: ['paralyzed', 'poisoned'], on: { who: 'defending' } }] }])
})

test('the Energy in the own discard pile is counted for the damage, and then goes back to the deck', t => {
  const g = match(t, cards, ['Upstreamer'], ['Plain'], { a: ['Fire Energy'] })
  g.room.game.add(0, Array.from({ length: 2 }, () => ({ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: cards['Fire Energy'] })), g.room.game.rules.discard!, 'x')
  const discard = () => g.data.seats[0].piles[g.room.game.rules.discard!].length
  assert.equal(discard(), 2)
  attack(g)
  assert.equal(g.harm('Plain'), 20)
  assert.equal(discard(), 0)
})


test('a Pokemon that needs two named Pokemon in play does nothing without them, and then discards all its Energy', () => {
  const [line] = readPokemon({ name: 'Mirror', hp: '200', text: "[P][P] Supreme: 200 damage. If you don't have Mindo LV.X and Willo LV.X in play, this attack does nothing. Discard all Energy attached to Mirror." })
  assert.deepEqual(stepsOf(line), [{ do: 'if', test: { not: { have: ['Mindo LV.X', 'Willo LV.X'] } }, steps: [{ do: 'nothing' }] }, { do: 'strip', take: [{ n: 'all', of: [{ is: 'energy' }] }], from: { who: 'this' } }])
})

test('Energy of the discard pile is counted and put back in a fixed order with a type', () => {
  const [line] = readPokemon({ name: 'Vortex', hp: '200', text: '[C] Dragon Vortex: 20x damage. Does 20 damage times the number of [W] Energy cards and [L] Energy cards in your discard pile. Then, shuffle all of those cards back into your deck.' })
  assert.deepEqual((stepsOf(line) as { do: string }[]).map(q => q.do), ['base', 'shuffle in'])
})

test('the reduction lasts through the opponent turn: their attack on this Pokemon does less, or the full damage if the may was not done', t => {
  for (const yes of [true, false]) {
    const g = match(t, cards, ['Rocker'], ['Hitter'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy'], b: ['Fire Energy'] })
    attack(g, yes)
    assert.equal(g.harm('Hitter'), yes ? 40 : 80)
    g.b.do({ do: 'phase', by: 1 })
    g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
    if (g.q(g.b)) g.answer(g.b)
    assert.equal(g.harm('Rocker', 0), yes ? 20 : 60, 'their 60 damage less 40, or all 60')
  }
})

test('Energy attached this turn from the hand adds the extra damage, Energy from an earlier turn does not', t => {
  const early = match(t, cards, ['Glider'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  attack(early)
  assert.equal(early.harm('Plain'), 60, 'no Energy from the hand this turn')
  const now = match(t, cards, ['Glider'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  now.room.game.add(0, [{ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: cards['Fire Energy'] }], now.room.game.rules.deck!, 'x')
  now.a.do({ do: 'draw', n: 1 })
  now.a.do({ do: 'allow' })
  now.a.do({ do: 'attach', ids: [now.a.hand().find(c => c.front.name === 'Fire Energy')!.id], to: now.card('Glider', 0)!.id })
  attack(now)
  assert.equal(now.harm('Plain'), 80)
})

test('the extra damage per Pokemon in the Retreat Costs is multiplied in a match', t => {
  const cost = { 'Retreat Cost': '2' }
  const g = match(t, { ...cards, Heavy: mon('[C][C] Press: 20 damage. This attack does 10 more damage for each [C] in the Retreat Cost of your Snuffle, this Pokemon, and Maulwhale.', cost), Snuffle: mon('', { 'Retreat Cost': '1' }), Maulwhale: mon('', { 'Retreat Cost': '3' }) }, ['Heavy', 'Snuffle', 'Maulwhale'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  attack(g)
  assert.equal(g.harm('Plain'), 20 + 10 * (2 + 1 + 3))
  const short = match(t, { ...cards, Heavy: mon('[C][C] Press: 20 damage. This attack does 10 more damage for each [C] in the Retreat Cost of your Snuffle, this Pokemon, and Maulwhale.', cost), Snuffle: mon('', { 'Retreat Cost': '1' }) }, ['Heavy', 'Snuffle'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  attack(short)
  assert.equal(short.harm('Plain'), 20 + 10 * (2 + 1), 'a Pokemon not in play adds nothing')
})

test('the damage per other Pokemon of the same name counts only those in play', t => {
  const g = match(t, cards, ['Row', 'Row', 'Row'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  attack(g)
  assert.equal(g.harm('Plain'), 50 + 30 * 2)
  const alone = match(t, cards, ['Row'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  attack(alone)
  assert.equal(alone.harm('Plain'), 50)
})
