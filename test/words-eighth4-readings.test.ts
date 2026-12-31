import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Colorless', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Striker: mon('[C] Smash: 30 damage. The Defending Pokemon is now Confused.'),
  Plain: mon(),
  Basic: mon(),
  'Water Energy': { Stage: 'Energy' },
  'Tutor Choice': { Stage: 'Trainer - Supporter', Text: "You can play only one Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card. | Search your deck for any Spark and switch it with any Spark you have in play. Any cards attached to Spark and damage counters on it are now on the new Pokemon. (Remove all Special Conditions and effects from Spark.) Put Spark on top of your deck. Shuffle your deck afterward." },
  'Fire Spark': mon('[C] Tap: 10 damage.', { Type: 'Fire' }),
  'Water Spark': mon('[C] Tap: 10 damage.', { Type: 'Water' }),
  Blazer: mon('[C] Blaze: 30 damage.', { Type: 'Fighting' }),
  Quaker: mon('[C] Quake: 10 damage. Does 10 damage to each of your Benched Pokemon.', { Type: 'Fighting' }),
  Berry: mon('Berry: If this Pokemon is damaged by an attack from your opponent\'s [F] Pokemon, remove 4 damage counters at the end of that turn. | [C] Tap: 10 damage.', { HP: '120' }),
  'Stage Reset': { Stage: 'Trainer', Text: 'Choose 1 of your own Pokemon in play and a Stage of Evolution. Discard all Evolution cards of that Stage or higher attached to that Pokemon. That Pokemon is no longer Asleep, Confused, Paralyzed, Poisoned, or anything else that might be the result of an attack (just as if you had evolved it).' },
  Shifter: mon('Ability: Transform. During your turn (before your attack), you may put a Basic Pokemon from your hand on top of this Pokemon. (This does not count as playing that Pokemon or evolving.) This Pokemon is now that Pokemon. (Any cards attached to this Pokemon, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon.)', { HP: '70' }),
  'Filler Basic': mon('[C] Splash: 50 damage.', { HP: '120', Type: 'Water' }),
  'Filler Evo': { Stage: 'Stage 1 - Filler Basic', HP: '150', Type: 'Water', Text: '[C] Splash: 60 damage.' },
  Hater: mon('[C] Hit: 10+ damage. If the Defending Pokemon is a Basic Pokemon, this attack does 10 damage plus 50 more damage.'),
  Ranker: mon('[C] Hit: 10+ damage. If the Defending Pokemon is an Evolved Pokemon, this attack does 10 damage plus 50 more damage.'),
  Burner: mon("Poke-Power: Mark. Once during your turn (before your attack), you may put a Ember marker on 1 of your opponent's Pokemon. | [C][C] Mass Barrage: Your opponent puts 3 markers onto his or her Pokemon (divided as he or she chooses). (More than 1 marker can be put on the same Pokemon.) Then, this attack does 10 damage to each Pokemon for each marker on it. Don't apply Weakness and Resistance. Remove the markers at the end of the turn."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room
  for (const seat of [0, 1]) game.add(seat, Array.from({ length: 6 }, () => ({ plugin: 'pokemon', name: 'Basic', set: '', faces: ['x'], fields: CARDS.Basic })), game.rules.deck, 'x')
  const strike = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); for (let i = 0; i < 8 && g.q(g.a); i++) g.answer(g.a) }
  const confused = (seat = 1) => g.lines(seat ? g.b : g.a).some(l => /is now Confused/.test(l))
  return { ...g, strike, confused }
}
/** Puts the card of the given name under the Pokemon of the given name, as an earlier stage does. */
const under = (g: ReturnType<typeof match>, top: string, low: string) => { const w = g.card(top, 1)!, c = g.card(low, 1)!; c.on = w.id; c.under = true }
const rotom = (t: TestContext, pick: string | undefined) => {
  const g = match(t, ['Fire Spark'], ['Plain'], { a: ['Water Energy'] }, ['Tutor Choice'])
  g.room.game.add(0, ['Water Spark', 'Basic'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  g.card('Fire Spark', 0)!.counters.white = 2
  g.put(g.a, 'Tutor Choice', 1.32, -0.72, true)
  for (let i = 0; i < 3 && g.q(g.a); i++) {
    const question = g.q(g.a)!; assert.ok(question.cards)
    const ok = question.cards!.filter(c => c.ok)
    const deck = ok.some(c => c.front.name === 'Water Spark') && !ok.some(c => c.front.name === 'Fire Spark')
    if (deck) { assert.ok(!ok.some(c => c.front.name === 'Basic'), 'only Spark are offered'); g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: pick ? [ok.find(c => c.front.name === pick)!.id] : [] }) }
    else g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: [ok.find(c => c.front.name === 'Fire Spark')!.id] })
  }
  return g
}

test('A Supporter reads any Spark by its name in them, from the deck, and keeps the old one when none is taken', t => {
  const g = rotom(t, 'Water Spark')
  const mow = g.card('Water Spark', 0)!
  assert.equal(g.slot('Water Spark'), 'active', 'the Spark with another name in it is now in play')
  assert.equal(mow.counters.white, 2, 'damage counters stay on the new Pokemon')
  assert.ok(g.data.table.some(c => c.on === mow.id && g.data.prints[c.print].name === 'Water Energy'), 'and so does the Energy')
  assert.equal(g.card('Fire Spark', 0), undefined, 'the old Spark went to the deck')

  const h = rotom(t, undefined)
  assert.ok(h.card('Fire Spark', 0), 'with no card taken the old Spark stays')
  assert.equal(h.card('Fire Spark', 0)!.counters.white, 2)
})

test('Mass Barrage counts only its own 3 markers, not an Ember marker put on the Pokemon before', t => {
  const g = match(t, ['Burner'], ['Plain'], { a: ['Water Energy', 'Water Energy'] })
  g.a.do({ do: 'ability', id: g.card('Burner')!.id })
  for (let i = 0; i < 8 && g.q(g.a); i++) {
    const question = g.q(g.a)!, pick = question.cards?.find(c => c.ok && c.front.name === 'Plain')
    if (question.cards) { g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: pick ? [pick.id] : [] }); continue }
    const c = question.choices.find(c => c.port === 'power') ?? question.choices[0]
    g.a.do({ do: 'answer', step: question.step, port: c.port, value: c.value })
  }
  assert.ok(g.card('Plain', 1), 'the Ember marker is on the Defending Pokemon')
  g.strike()
  assert.equal(g.harm('Plain', 1), 30, 'three markers of this attack, 10 each, and not the Ember marker too')
  const plain = match(t, ['Burner'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); plain.strike()
  assert.equal(plain.harm('Plain', 1), 30, 'without a marker from before, it is still 30')
})

test('an item that heals when damaged by a Fighting Pokemon of the opponent is read for the opponent only', t => {
  const foe = match(t, ['Blazer'], ['Berry'])
  foe.strike(); assert.equal(foe.harm('Berry', 1), 0, 'the opponent\'s Fighting attack is healed at the end of the turn')
  const [item] = readPokemon({ name: 'Berry', hp: '120', text: CARDS.Berry.Text })
  assert.deepEqual(item, { kind: 'ability', label: 'Held item', name: 'Berry', when: 'damaged', attacker: [{ is: 'pokemon', type: 'F' }], foe: true, steps: [{ do: 'lasting', until: 'end of turn', effect: { rule: 'heal later', on: { who: 'this' }, n: 40 } }] })
})

/** Uses the Transform Ability of the Pokemon, putting the Basic from the hand named `pick` on it. */
const transform = (g: ReturnType<typeof match>, id: string, pick: string) => {
  g.a.do({ do: 'ability', id })
  for (let i = 0; i < 8 && g.q(g.a); i++) {
    const question = g.q(g.a)!
    if (question.cards) { g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: [question.cards.find(c => c.ok && c.front.name === pick)!.id] }); continue }
    const c = question.choices.find(c => c.port === 'power') ?? question.choices.find(c => c.port === 'yes') ?? question.choices[0]
    g.a.do({ do: 'answer', step: question.step, port: c.port, value: c.value })
  }
}
/** The Defending Pokemon is hit by the Active Pokemon of Bob's, on his turn. */
const bobHits = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  for (let i = 0; i < 8 && g.q(g.b); i++) g.answer(g.b)
}

test('a Basic that Transform put on a Pokemon counts as Basic, and not as evolved', t => {
  const g = match(t, ['Shifter'], ['Hater'], { b: ['Fire Energy'] }, ['Filler Basic'])
  transform(g, g.card('Shifter')!.id, 'Filler Basic')
  assert.equal(g.card('Shifter', 0)?.under, true, 'the Shifter card lies under the new Pokemon')
  bobHits(g)
  assert.equal(g.harm('Filler Basic', 0), 60, 'a Basic Pokemon: 10 plus 50 more')

  const h = match(t, ['Shifter'], ['Ranker'], { b: ['Fire Energy'] }, ['Filler Basic'])
  transform(h, h.card('Shifter')!.id, 'Filler Basic')
  bobHits(h)
  assert.equal(h.harm('Filler Basic', 0), 10, 'not an Evolved Pokemon')
})

test('after an evolution card goes onto a Transform Pokemon, it is an Evolved Pokemon', t => {
  const g = match(t, ['Shifter'], ['Ranker'], { b: ['Fire Energy'] }, ['Filler Basic', 'Filler Evo'])
  transform(g, g.card('Shifter')!.id, 'Filler Basic')
  g.card('Filler Basic', 0)!.since = 1
  const evo = g.a.hand().find(c => c.front.name === 'Filler Evo')!
  g.a.do({ do: 'evolve', id: evo.id, on: g.card('Filler Basic', 0)!.id })
  assert.ok(g.card('Filler Evo', 0), 'the evolution card is on the Pokemon')
  bobHits(g)
  assert.equal(g.harm('Filler Evo', 0), 60, 'an Evolved Pokemon: 10 plus 50 more')
})

/** The names of the cards in the discard pile of the first player. */
const discardOf = (g: ReturnType<typeof match>) => g.data.seats[0].piles[g.room.game.rules.discard!].map((c: { print: number }) => g.data.prints[c.print].name)
const playReset = (g: ReturnType<typeof match>, pick: string | undefined) => {
  g.a.do({ do: 'allow' }); g.put(g.a, 'Stage Reset', 1.32, -0.72, true)
  for (let i = 0; i < 4 && g.q(g.a); i++) {
    const question = g.q(g.a)!
    if (question.cards) { const ok = question.cards.filter(c => c.ok); g.a.do({ do: 'answer', step: question.step, port: 'pick', ids: [(ok.find(c => c.front.name === pick) ?? ok[0]).id] }); continue }
    g.answer(g.a)
  }
}

test('a Stage reset cannot choose a Transform Basic, which has no earlier stage under it', t => {
  const g = match(t, ['Shifter'], ['Hater'], {}, ['Filler Basic', 'Stage Reset'])
  transform(g, g.card('Shifter')!.id, 'Filler Basic')
  playReset(g, undefined)
  assert.ok(g.card('Filler Basic', 0), 'the Basic is still in play')
  assert.equal(g.card('Shifter', 0)?.under, true, 'the card under it stays there')
  assert.equal(g.a.hand().filter(c => c.front.name === 'Shifter').length, 0, 'and nothing goes to the hand')
})

test('a Stage reset takes off only the Stage 1 on a Transform Basic, which stays Basic with the card under it', t => {
  const g = match(t, ['Shifter'], ['Hater'], {}, ['Filler Basic', 'Filler Evo', 'Stage Reset'])
  transform(g, g.card('Shifter')!.id, 'Filler Basic')
  g.card('Filler Basic', 0)!.since = 1
  g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Filler Evo')!.id, on: g.card('Filler Basic', 0)!.id })
  assert.ok(g.card('Filler Evo', 0), 'the Stage 1 is on the Basic')
  playReset(g, 'Filler Evo')
  assert.ok(g.card('Filler Basic', 0), 'the Basic is on top again')
  assert.equal(g.card('Filler Evo', 0), undefined, 'the Stage 1 is gone')
  assert.equal(g.card('Shifter', 0)?.under, true, 'the card under the Basic stays')
  assert.ok(discardOf(g).includes('Filler Evo'), 'the Stage 1 went to the discard pile')
  bobHits(g)
  assert.equal(g.harm('Filler Basic', 0), 60, 'and the Basic still counts as Basic')
})

test('an item of a Fighting Pokemon does not heal the damage its own player\'s attack does to its Bench', t => {
  const g = match(t, ['Quaker', 'Berry'], ['Plain'])
  g.strike(); g.a.do({ do: 'turnto', by: 1 })
  assert.equal(g.harm('Berry', 0), 10, 'the Bench took the damage and it is not healed')
})
