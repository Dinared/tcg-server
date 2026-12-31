import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Psychic', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Striker: mon('[C] Smash: 120 damage.'),
  'Psychic Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Seer: mon("Poke-Power: Glimpse. Once during your turn (before your attack), if Seer is on your Bench, you may use this power. Put a coin next to your Active Pokemon without showing your opponent and cover it with your hand. Your opponent guesses if the coin is heads or tails. If he or she is wrong, draw a card. | [P] Tap: 10 damage."),
  Jester: mon("[P][C] Trick: Put a coin next to your Active Pokemon without showing your opponent and cover it with your hand. Your opponent guesses if the coin is heads or tails. If he or she is wrong, this attack does 50 damage to the Defending Pokemon. If he or she is right, Jester does 20 damage to itself, and this attack's damage isn't affected by Weakness or Resistance."),
}
const guess = (g: ReturnType<typeof duel>, heads: boolean, seat = 1) => {
  const q = g.q(seat === 0 ? g.a : g.b)!; assert.ok(q, 'the opponent is asked to guess')
  assert.ok(q.choices.some(c => c.port === 'coin' && c.label === 'Heads') && q.choices.some(c => c.port === 'coin' && c.label === 'Tails'), 'both guesses are offered')
  assert.ok(!g.q(seat === 0 ? g.b : g.a), 'only the guessing player is asked')
  const c = q.choices.find(c => c.label === (heads ? 'Heads' : 'Tails'))!
  ;(seat === 0 ? g.a : g.b).do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
const attackWith = (g: ReturnType<typeof duel>, v = g.a, label = 'Trick') => {
  v.do({ do: 'attack' })
  const q = g.q(v)
  if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}

test('a hidden coin wrong guess lets the power draw, and no result is logged before the guess', t => {
  const g = duel(t, CARDS, ['Plain', 'Seer'], ['Plain'])
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: CARDS.Striker }], 'Deck', 'x')
  g.room.game.coin = () => true
  g.a.do({ do: 'ability', id: g.card('Seer')!.id })
  g.answer(g.a)
  guess(g, false)
  assert.ok(g.a.hand().some(c => c.front.name === 'Striker'), 'a wrong guess draws a card')
  assert.ok(g.lines(g.b).some(l => /guesses tails/.test(l)), 'the guess is logged')
  assert.ok(!g.a.got.concat(g.b.got).some(m => m.t === 'log' && m.lines.some(l => /flips a coin/i.test(l.text))), 'the hidden coin result is never logged')
})

test('a hidden coin right guess does not draw, and a tails coin with a wrong guess false still draws', t => {
  const right = duel(t, CARDS, ['Plain', 'Seer'], ['Plain'])
  right.room.game.add(0, [{ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: CARDS.Striker }], 'Deck', 'x')
  right.room.game.coin = () => true
  right.a.do({ do: 'ability', id: right.card('Seer')!.id }); right.answer(right.a)
  guess(right, true)
  assert.ok(!right.a.hand().some(c => c.front.name === 'Striker'), 'a right guess draws nothing')

  const tails = duel(t, CARDS, ['Plain', 'Seer'], ['Plain'])
  tails.room.game.add(0, [{ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: CARDS.Striker }], 'Deck', 'x')
  tails.room.game.coin = () => false
  tails.a.do({ do: 'ability', id: tails.card('Seer')!.id }); tails.answer(tails.a)
  guess(tails, true)
  assert.ok(tails.a.hand().some(c => c.front.name === 'Striker'), 'tails with a heads guess is wrong, so draw')
})

test('the hidden coin power is not used while its card is the Active Pokemon', t => {
  const g = duel(t, CARDS, ['Seer'], ['Plain'])
  g.room.game.coin = () => true
  g.a.do({ do: 'ability', id: g.card('Seer')!.id })
  assert.ok(!g.q(g.a), 'its power is not offered from the Active Spot')
  assert.ok(!g.q(g.b), 'nobody is asked for a guess')
})

test('a hidden coin wrong guess makes the attack do 50 to the Defending Pokemon, for either coin result', t => {
  for (const coin of [true, false]) {
    const g = duel(t, CARDS, ['Jester'], ['Plain'], { a: ['Psychic Energy', 'Fire Energy'] })
    g.room.game.coin = () => coin
    attackWith(g)
    guess(g, !coin)
    assert.equal(g.harm('Plain', 1), 50, `wrong guess after ${coin ? 'heads' : 'tails'}`)
    assert.equal(g.harm('Jester', 0), 0, 'the attacker does not hurt itself')
  }
})

test('a hidden coin right guess makes the attacker do 20 damage to itself and nothing to the Defending Pokemon', t => {
  for (const coin of [true, false]) {
    const g = duel(t, CARDS, ['Jester'], ['Plain'], { a: ['Psychic Energy', 'Fire Energy'] })
    g.room.game.coin = () => coin
    attackWith(g)
    guess(g, coin)
    assert.equal(g.harm('Plain', 1), 0, 'no damage to the Defending Pokemon')
    assert.equal(g.harm('Jester', 0), 20, 'the attacker does 20 to itself')
  }
})

const tide = mon("Pokemon Power: Boost. You may make Soothe do 10 more damage for each [W] Energy attached to Tide, but not used to pay for Soothe's Energy cost. This power can't be used if Tide is Asleep, Confused, or Paralyzed. | [L][L] Soothe: 20 damage. Flip a coin. If heads, the Defending Pokemon is now Paralyzed.", { Type: 'Lightning' })
const TIDE_CARDS = { ...CARDS, Tide: tide, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' } }
const usePower = (g: ReturnType<typeof duel>, name: string, yes = true) => {
  g.a.do({ do: 'ability', id: g.card(name)!.id })
  const q = g.q(g.a); if (q?.choices?.some(c => c.port === 'power' || c.port === 'no')) {
    const c = q.choices.find(c => (yes ? c.port === 'power' : c.port === 'no')) ?? q.choices[0]; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
}

test('an optional power adds 10 damage for each Water Energy beyond the attack cost, and nothing when declined or absent', t => {
  for (const [on, use, n] of [[['Lightning Energy', 'Lightning Energy', 'Water Energy'], true, 30], [['Lightning Energy', 'Lightning Energy', 'Water Energy'], false, 20], [['Lightning Energy', 'Lightning Energy'], true, 20]] as const) {
    const g = duel(t, TIDE_CARDS, ['Tide'], ['Plain'], { a: [...on] })
    g.room.game.coin = () => true
    usePower(g, 'Tide', use)
    attackWith(g, g.a, 'Soothe')
    assert.equal(g.harm('Plain', 1), n, `${on.join(' + ')} with power ${use ? 'used' : 'declined'}`)
  }
})

test('the damage power is not offered while its Pokemon is Confused or Paralyzed', t => {
  const g = duel(t, TIDE_CARDS, ['Tide'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy', 'Water Energy'] })
  g.room.game.coin = () => true; g.card('Tide')!.turn = 2
  g.a.do({ do: 'ability', id: g.card('Tide')!.id })
  assert.ok(!g.q(g.a)?.choices?.some(c => c.port === 'power'), 'not offered while Confused')
  attackWith(g, g.a, 'Soothe')
  assert.equal(g.harm('Plain', 1), 20)
})

const wallText = "Poke-Body: Calm Wall. If your opponent's Pokemon that has 2 or less Energy cards attached to it attacks Wall, prevent all damage done to Wall from that attack. If Sprout is anywhere under Wall, prevent all effects of that attack, including damage, done to Wall."
const AIRY = {
  ...CARDS,
  Sprout: mon('[C] Tap: 10 damage.'),
  Wall: mon(wallText, { Stage: 'Stage 1 - Sprout' }),
  Hitter: mon('[C] Smash: 50 damage.'),
  Stinger: mon('[C] Sting: 30 damage. Flip a coin. If heads, the Defending Pokemon is now Paralyzed.'),
  'Twin Energy': { Stage: 'Energy - Special', Text: 'While this card is attached to a Pokemon, it provides every type of Energy but provides only 2 Energy at a time.' },
  'Water Energy': { Stage: 'Energy' },
}
const bobAttack = (g: ReturnType<typeof duel>, label: string) => {
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const q = g.q(g.b)
  if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}
const putWallOnSprout = (g: ReturnType<typeof duel>) => {
  const c = g.card('Sprout')!; delete (c as unknown as { since?: number }).since
  g.a.do({ do: 'evolve', id: g.a.hand().find(h => h.front.name === 'Wall')!.id, on: c.id })
}

test('a wall prevents attack damage from an attacker with 2 or fewer Energy cards, counting cards rather than units', t => {
  for (const [on, n] of [[['Fire Energy'], 0], [['Fire Energy', 'Fire Energy'], 0], [['Fire Energy', 'Fire Energy', 'Fire Energy'], 50]] as const) {
    const g = duel(t, AIRY, ['Wall'], ['Hitter'], { b: [...on] })
    bobAttack(g, 'Smash')
    assert.equal(g.harm('Wall', 0), n, `${on.length} Energy card${on.length === 1 ? '' : 's'} attached`)
  }
  const twin = duel(t, AIRY, ['Wall'], ['Hitter'], { b: ['Twin Energy', 'Twin Energy'] })
  bobAttack(twin, 'Smash')
  assert.equal(twin.harm('Wall', 0), 0, 'two Energy cards that give four Energy are still two cards')
})

test('a wall leaves an attack condition while it only prevents damage, but prevents all effects of a 2-Energy attacker with the Basic under it', t => {
  const plain = duel(t, AIRY, ['Wall'], ['Stinger'], { b: ['Fire Energy', 'Fire Energy'] })
  plain.room.game.coin = () => true
  bobAttack(plain, 'Sting')
  assert.equal(plain.harm('Wall', 0), 0, 'the damage is prevented')
  assert.equal(plain.card('Wall', 0)!.turn, 1, 'the Paralysis still happens')

  const under = duel(t, AIRY, ['Sprout'], ['Stinger'], { b: ['Fire Energy', 'Fire Energy'] }, ['Wall'])
  under.room.game.coin = () => true
  putWallOnSprout(under)
  assert.ok(under.card('Wall'), 'Wall evolved over Sprout')
  bobAttack(under, 'Sting')
  assert.equal(under.harm('Wall', 0), 0, 'the damage is prevented, and so is the Paralysis with the Basic under it')
  assert.notEqual(under.card('Wall', 0)!.turn, 1, 'the Paralysis is prevented')

  const three = duel(t, AIRY, ['Sprout'], ['Stinger'], { b: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, ['Wall'])
  three.room.game.coin = () => true
  putWallOnSprout(three)
  bobAttack(three, 'Sting')
  assert.equal(three.harm('Wall', 0), 30, 'three Energy cards are not prevented, even with the Basic under it')
  assert.equal(three.card('Wall', 0)!.turn, 1, 'the Paralysis happens too')
})

const SHIFTY = {
  ...CARDS,
  Shift: mon("Ability: Trade. As long as this Pokemon is in the Active Spot, each Supporter card in your opponent's hand has the effect ''Draw 3 cards.'' (This happens instead of the card's usual effect.) | [C] Tap: 10 damage."),
  Gift: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' },
}
test('an ability makes each Supporter card in the opponent hand draw 3 instead of its own effect', t => {
  const dealt = (bobs: string[]) => {
    const g = duel(t, SHIFTY, ['Plain'], bobs, {}, ['Gift']), deck = g.room.game.rules.deck!
    g.room.game.add(0, Array.from({ length: 6 }, () => ({ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: CARDS.Striker })), deck, 'x')
    const before = g.data.seats[0].piles[deck].length
    g.put(g.a, 'Gift', 1.32, -0.72, true)
    return before - g.data.seats[0].piles[deck].length
  }
  assert.equal(dealt(['Shift']), 3, 'the ability is in the Active Spot')
  assert.equal(dealt(['Plain', 'Shift']), 2, 'on the Bench the Supporter draws as usual')
  assert.equal(dealt(['Plain']), 2, 'without the ability it draws as usual')
})

const FUZZ_CARDS = {
  ...CARDS,
  Fuzz: mon('[C] First Shot: 20 damage. | [C] Second Shot: 30 damage.'),
  'Fuzz LV.X': mon("Poke-Body: Relay. Once during your turn, when you put Fuzz LV.X onto Fuzz and use First Shot, you may use another attack of Fuzz afterward. This power can't be used if Fuzz is affected by a Special Condition. | [C] First Shot: 20 damage. | [C] Second Shot: 30 damage. | Put this card onto your Active Fuzz. Fuzz LV.X can use any attack, Poke-Power, or Poke-Body from its previous Level.", { Stage: 'Level-Up - Fuzz' }),
}
const evolveTo = (g: ReturnType<typeof duel>, from: string, to: string) => {
  const c = g.card(from)!; delete (c as unknown as { since?: number }).since
  g.a.do({ do: 'evolve', id: g.a.hand().find(h => h.front.name === to)!.id, on: c.id })
}
test('a Pokemon put onto its earlier stage may attack again after the named attack, but only that turn', t => {
  const g = duel(t, FUZZ_CARDS, ['Fuzz'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }, ['Fuzz LV.X'])
  g.room.game.coin = () => true
  evolveTo(g, 'Fuzz', 'Fuzz LV.X')
  attackWith(g, g.a, 'First Shot')
  assert.equal(g.harm('Plain', 1), 20)
  assert.equal(g.data.turn.n, 3, 'the turn is still going after the first attack')
  attackWith(g, g.a, 'Second Shot')
  assert.equal(g.harm('Plain', 1), 50, 'another attack of it follows')
})

test('the second attack does not come without the earlier stage this turn, the named attack, or with a Special Condition', t => {
  const plain = duel(t, FUZZ_CARDS, ['Fuzz'], ['Plain'], { a: ['Fire Energy'] })
  plain.room.game.coin = () => true
  attackWith(plain, plain.a, 'First Shot')
  assert.equal(plain.data.turn.n, 4, 'without evolving there is no second attack')

  const other = duel(t, FUZZ_CARDS, ['Fuzz'], ['Plain'], { a: ['Fire Energy'] }, ['Fuzz LV.X'])
  other.room.game.coin = () => true; evolveTo(other, 'Fuzz', 'Fuzz LV.X')
  attackWith(other, other.a, 'Second Shot')
  assert.equal(other.data.turn.n, 4, 'using another attack first does not give a second one')

  const sick = duel(t, FUZZ_CARDS, ['Fuzz'], ['Plain'], { a: ['Fire Energy'] }, ['Fuzz LV.X'])
  sick.room.game.coin = () => true; evolveTo(sick, 'Fuzz', 'Fuzz LV.X'); sick.card('Fuzz LV.X')!.turn = 2
  attackWith(sick, sick.a, 'First Shot')
  assert.equal(sick.data.turn.n, 4, 'a Special Condition stops the power')
})

const DARK_CARDS = {
  ...CARDS,
  'Darkness Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Fledgling: mon('[C] Peck: 10 damage.'),
  Patron: mon("Poke-Body: Dark Gift. As long as Patron has the Energy necessary to use its attack, each of your Fledgling can use Patron's attack as its own without the Energy necessary to use that attack. | [D][D][C] Wing Slap: 50 damage."),
}
const attachTo = (g: ReturnType<typeof duel>, names: string[], to: string) => {
  for (const n of names) { g.a.do({ do: 'allow' }); g.a.do({ do: 'attach', ids: [g.a.hand().find(h => h.front.name === n)!.id], to: g.card(to)!.id }) }
}
test('a Pokemon lends its attack for free to each named Pokemon while it has the Energy for it', t => {
  const g = duel(t, DARK_CARDS, ['Fledgling', 'Patron'], ['Plain'], {}, ['Darkness Energy', 'Darkness Energy', 'Fire Energy'])
  attachTo(g, ['Darkness Energy', 'Darkness Energy', 'Fire Energy'], 'Patron')
  attackWith(g, g.a, 'Wing Slap')
  assert.equal(g.harm('Plain', 1), 50, 'the named Pokemon attacks without paying its cost')
  assert.equal(g.data.turn.n, 4)
})

test('the lent attack is not offered when the source lacks the Energy or is not in play', t => {
  const short = duel(t, DARK_CARDS, ['Fledgling', 'Patron'], ['Plain'], {}, ['Darkness Energy', 'Darkness Energy'])
  attachTo(short, ['Darkness Energy', 'Darkness Energy'], 'Patron')
  short.a.do({ do: 'attack' })
  assert.ok(!(short.q(short.a)?.choices ?? []).some(c => c.label.startsWith('Wing Slap')), 'two Energy are not enough for the source attack')
  const gone = duel(t, DARK_CARDS, ['Fledgling'], ['Plain'])
  gone.a.do({ do: 'attack' })
  assert.ok(!(gone.q(gone.a)?.choices ?? []).some(c => c.label.startsWith('Wing Slap')), 'no source, no lent attack')
})

const DNA_CARDS = {
  ...CARDS,
  'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Minnow: mon('[C] Splash: 10 damage.'),
  Leviathan: mon("Poke-Body: Mutation. Leviathan can use any attack from its Basic Pokemon. (You still have to pay for that attack's Energy cost.) If Leviathan uses any attack from its Basic Pokemon, that attack does 30 more damage to the Defending Pokemon (before applying Weakness and Resistance). | [W][C] Crush: 40 damage.", { Stage: 'Stage 1 - Minnow' }),
}
test('an evolved Pokemon uses its Basic attacks with its own Energy and does 30 more with them, not with its own attack', t => {
  const basic = duel(t, DNA_CARDS, ['Minnow'], ['Plain'], { a: ['Water Energy', 'Fire Energy'] }, ['Leviathan'])
  evolveTo(basic, 'Minnow', 'Leviathan')
  attackWith(basic, basic.a, 'Splash')
  assert.equal(basic.harm('Plain', 1), 40, 'the Basic attack does 10 plus 30')

  const own = duel(t, DNA_CARDS, ['Minnow'], ['Plain'], { a: ['Water Energy', 'Fire Energy'] }, ['Leviathan'])
  evolveTo(own, 'Minnow', 'Leviathan')
  attackWith(own, own.a, 'Crush')
  assert.equal(own.harm('Plain', 1), 40, 'its own attack gets no bonus')
})

test('the Basic attacks still need their Energy cost paid', t => {
  const g = duel(t, DNA_CARDS, ['Minnow'], ['Plain'], {}, ['Leviathan'])
  evolveTo(g, 'Minnow', 'Leviathan')
  g.a.do({ do: 'attack' })
  assert.ok(!(g.q(g.a)?.choices ?? []).some(c => c.label.startsWith('Splash')), 'no Energy, no borrowed attack')
})
