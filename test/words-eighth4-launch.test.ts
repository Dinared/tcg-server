import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '120', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Foe: mon(), 'Fire Energy': energy, 'Water Energy': energy, 'Psychic Energy': energy,
  Striker: mon('[C] Smash: 30 damage. The Defending Pokemon is now Confused.', { Type: 'Water' }),
  Ring: { Stage: 'Trainer - Stadium', Text: "Prevent all effects of an attack, including damage done by either player's Active Pokemon. If an Active Pokemon uses an attack, that attack ends, and discard this card." },
  Gym: { Stage: 'Trainer - Stadium', Text: "Whenever a player attacks with a Pokemon with Zog in its name, they may flip a coin. If heads, and if that Pokemon's attack does damage to the Defending Pokemon (after applying Weakness and Resistance), that attack does 10 more damage to the Defending Pokemon. If tails, the attacking Pokemon does 10 damage to itself in addition to whatever its attack usually does." },
  'Zog Pal': mon('[C] Tap: 20 damage.'),
  'Zog Missy': mon('[C] Whiff: 20 damage. Flip a coin. If tails, this attack does nothing.'),
  'Zog Flailer': mon('[C] Flail: 10x damage. This attack does 10 damage times the number of damage counters on this Pokemon.'),
  'Zog X': mon("Pokemon Power: Surge. Whenever 1 of your Pokemon with Zog in its name uses its Hidden Power attack, flip a coin until you get tails. That attack does 10 more damage for each heads. If you have more than 1 this Pokemon in play, use only 1 [Surge] each turn. | [P] Hidden Power: 10 damage. You may flip a coin. If tails, this attack does nothing. If heads, this attack's base damage is 30.", { Type: 'Psychic' }),
  Zing: mon('[C] First Shot: 20 damage. | [C] Second Shot: 30 damage.'),
  'Zing LV.X': mon("Poke-Body: Relay. Once during your turn, when you put Zing LV.X onto Zing and use First Shot, you may use another attack of Zing afterward. This power can't be used if Zing is affected by a Special Condition. | [C] First Shot: 20 damage. | [C] Second Shot: 30 damage. | Put this card onto your Active Zing. Zing LV.X can use any attack, Poke-Power, or Poke-Body from its previous Level.", { Stage: 'Level-Up - Zing' }),
  Thorny: mon("Poke-Body: Thorn. If this Pokemon is in the Active Spot and is damaged by an attack from your opponent's Pokemon (even if this Pokemon is Knocked Out), the Attacking Pokemon is now Confused."),
  Smoker: mon("[C] Smoke: 10 damage. If the Defending Pokemon tries to attack during your opponent's next turn, your opponent flips a coin. If tails, that attack does nothing."),
  Will: { Stage: 'Trainer', Text: 'The next time you flip any number of coins for the effect of an attack, Ability, or Trainer card this turn, choose heads or tails for the first coin flip.' },
}

/** Coins come from `seq` first, then from `then`. */
const start = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], seq: boolean[] = [], then = true) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { data } = game, flips = { n: 0 }
  game.coin = () => { flips.n++; return seq.length ? seq.shift()! : then }
  const add = (seat: number, names: string[], zone = HAND) => { game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  const playTrainer = (seat: number, name: string) => {
    const v = seat ? g.b : g.a, c = data.seats[seat].piles[HAND].find(q => data.prints[q.print].name === name)
    assert.ok(c, `${name} is in the hand of seat ${seat}`)
    v.do({ do: 'place', moves: [{ id: c.id, ...toTable(seats(2)[seat], 1.32, -0.72) }], up: true })
  }
  const attack = (v = g.a, label = 'Smash') => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v)
    if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
    for (let i = 0; g.q(v) && i < 8; i++) g.answer(v)
  }
  return { ...g, game, data, add, playTrainer, attack, flips }
}

test('a Stadium that ends an attack ends it before the Confusion coin, with no damage and no coin', t => {
  const g = start(t, ['Striker'], ['Foe'], { a: ['Water Energy'] }, [], [], false)
  g.add(0, ['Ring']); g.playTrainer(0, 'Ring')
  g.card('Striker', 0)!.turn = 2
  g.attack(g.a)
  assert.equal(g.flips.n, 0, 'no coin is flipped at all')
  assert.equal(g.harm('Striker', 0), 0, 'the Confused attacker takes no damage')
  assert.equal(g.harm('Foe', 1), 0, 'no damage to the Defending Pokemon')
  assert.deepEqual(g.data.shared['*Stadium'] ?? [], [], 'the Stadium is discarded')
  assert.equal(g.data.turn.n, 4, 'the turn goes on to its end as after an attack')
})

test('without that Stadium a Confused attacker flips for Confusion and takes 30 on tails', t => {
  const h = start(t, ['Striker'], ['Foe'], { a: ['Water Energy'] }, [], [false], false)
  h.card('Striker', 0)!.turn = 2
  h.attack(h.a)
  assert.equal(h.flips.n, 1, 'the Confusion coin is flipped')
  assert.equal(h.harm('Striker', 0), 30, 'Confused and tails: 30 to itself')
  assert.equal(h.harm('Foe', 1), 0)
})

test('the 10 damage to itself from a Stadium comes after the attack, so an attack counting counters does 0 first', t => {
  const g = start(t, ['Zog Flailer'], ['Foe'], { a: ['Water Energy'] }, [], [false], false)
  g.add(0, ['Gym']); g.playTrainer(0, 'Gym')
  g.attack(g.a, 'Flail')
  assert.equal(g.harm('Foe', 1), 0, 'the attack with no counters does nothing')
  assert.equal(g.harm('Zog Flailer', 0), 10, 'the 10 damage to itself still comes')
})

test('the damage to itself still comes when the attack does nothing to the opponent', t => {
  const g = start(t, ['Zog Missy'], ['Foe'], { a: ['Water Energy'] }, [], [false, false], false)
  g.add(0, ['Gym']); g.playTrainer(0, 'Gym')
  g.attack(g.a, 'Whiff')
  assert.equal(g.harm('Foe', 1), 0)
  assert.equal(g.harm('Zog Missy', 0), 10, 'tails from the Stadium still does 10 to itself')
})

test('a Stadium that adds 10 on heads still adds it, and a normal attack with tails still takes 10 to itself', t => {
  const g = start(t, ['Zog Pal'], ['Foe'], { a: ['Water Energy'] }, [], [true], false)
  g.add(0, ['Gym']); g.playTrainer(0, 'Gym')
  g.attack(g.a, 'Tap')
  assert.equal(g.harm('Foe', 1), 30, 'heads: 20 plus 10')
  const h = start(t, ['Zog Pal'], ['Foe'], { a: ['Water Energy'] }, [], [false], false)
  h.add(0, ['Gym']); h.playTrainer(0, 'Gym')
  h.attack(h.a, 'Tap')
  assert.equal(h.harm('Foe', 1), 20, 'tails: the attack is not changed')
  assert.equal(h.harm('Zog Pal', 0), 10, 'tails: 10 to itself')
})

test('the Hidden Power base damage set by a coin keeps the 10 more damage of two heads from its Poke-Body', t => {
  const g = start(t, ['Zog X'], ['Foe'], { a: ['Psychic Energy'] }, [], [true, true, false, true], false)
  g.attack(g.a, 'Hidden')
  assert.equal(g.harm('Foe', 1), 50, 'two heads from the Poke-Body add 20 to the base damage of 30')
  const h = start(t, ['Zog X'], ['Foe'], { a: ['Psychic Energy'] }, [], [true, true, false, false], false)
  h.attack(h.a, 'Hidden')
  assert.equal(h.harm('Foe', 1), 0, 'the attack does nothing on tails')
})

test('the Hidden Power attack that does nothing still does nothing with heads from the Poke-Body', t => {
  const g = start(t, ['Zog X'], ['Foe'], { a: ['Psychic Energy'] }, [], [true, true, false], false)
  g.attack(g.a, 'Hidden')
  assert.equal(g.harm('Foe', 1), 0, 'the attack does nothing')
})

const evolve = (g: ReturnType<typeof start>, from: string, to: string) => {
  const c = g.card(from)!; delete (c as unknown as { since?: number }).since
  g.a.do({ do: 'evolve', id: g.a.hand().find(h => h.front.name === to)!.id, on: c.id })
}
test('a Pokemon whose second attack is cut off by a Special Condition from its first attack gets no second attack', t => {
  const g = start(t, ['Zing'], ['Thorny'], { a: ['Fire Energy'] }, ['Zing LV.X'], [], true)
  g.game.coin = () => true; evolve(g, 'Zing', 'Zing LV.X')
  g.attack(g.a, 'First')
  assert.equal(g.card('Zing LV.X', 0)!.turn, 2, 'Thorn confused it')
  assert.equal(g.data.turn.n, 4, 'the turn ends as usual, no second attack')
})

test('a second attack of the same name follows a first attack that leaves no Special Condition', t => {
  const g = start(t, ['Zing'], ['Plain'], { a: ['Fire Energy'] }, ['Zing LV.X'], [], true)
  evolve(g, 'Zing', 'Zing LV.X')
  g.attack(g.a, 'First')
  assert.equal(g.data.turn.n, 3, 'the turn is still going after the first attack')
  g.attack(g.a, 'First')
  assert.equal(g.harm('Plain', 1), 40, 'the same attack again')
})

test('the first coin of Smokescreen-style coins is chosen by the player who has Will, and the Confusion coin does not use it up', t => {
  const g = start(t, ['Smoker'], ['Foe'], { b: ['Fire Energy'] }, [], [], true)
  g.attack(g.a, 'Smoke')
  assert.equal(g.data.turn.n, 4)
  g.add(1, ['Will']); g.playTrainer(1, 'Will')
  assert.ok((g.data as { standing?: { effect: { rule: string } }[] }).standing?.some(s => s.effect.rule === 'choose coin'), 'Will is in play for this turn')
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const pick = g.q(g.b)!, tap = pick.choices.find(c => c.port === 'attack' && c.label.startsWith('Tap'))!
  g.b.do({ do: 'answer', step: pick.step, port: tap.port, value: tap.value })
  const q = g.q(g.b)
  assert.ok(q, 'Bob is asked to choose heads or tails for the first coin')
  g.b.do({ do: 'answer', step: q!.step, port: 'coin', value: 1 })
  for (let i = 0; g.q(g.b) && i < 8; i++) g.answer(g.b)
  assert.equal(g.harm('Smoker', 0), 10, 'heads lets the attack go on')
  assert.ok(!(g.data as { standing?: { effect: { rule: string } }[] }).standing?.some(s => s.effect.rule === 'choose coin'), 'the choice is used up')
})

test('a tails chosen for the Smokescreen-style coin stops that attack', t => {
  const g = start(t, ['Smoker'], ['Foe'], { b: ['Fire Energy'] }, [], [], true)
  g.attack(g.a, 'Smoke')
  g.add(1, ['Will']); g.playTrainer(1, 'Will')
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const pick = g.q(g.b)!, tap = pick.choices.find(c => c.port === 'attack' && c.label.startsWith('Tap'))!
  g.b.do({ do: 'answer', step: pick.step, port: tap.port, value: tap.value })
  const q = g.q(g.b)!
  g.b.do({ do: 'answer', step: q.step, port: 'coin', value: 0 })
  for (let i = 0; g.q(g.b) && i < 8; i++) g.answer(g.b)
  assert.equal(g.harm('Smoker', 0), 0, 'tails stops the attack')
})
