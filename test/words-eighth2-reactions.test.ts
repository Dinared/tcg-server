import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Water', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), 'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Striker: mon('[C] Smash: 30 damage. The Defending Pokemon is now Confused.', { Type: 'Fire' }),
  Icewall: mon("Pokemon Power: Glacier Guard. You may reduce all damage done by attacks to Icewall by 10 (after applying Weakness and Resistance). (Any other effects of attacks still happen). This power can't be used if Icewall is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.", { Weakness: 'Fire x2' }),
  Flyer: mon("Poke-Body: Ward. If Flyer is damaged by an opponent's attack, you may discard up to 4 cards from your hand. If you do, any damage done to Flyer is reduced by 10 for each card you discarded. | [C] Tap: 10 damage.", { Type: 'Grass', Weakness: 'Fire x2' }),
  SwiftStriker: mon("[C] Swift: 30 damage. This attack's damage isn't affected by any effects on the Defending Pokemon.", { Type: 'Fire' }),
  Giver: { Stage: 'Trainer', Text: 'Attach Giver to your Active Pokemon. Unless that Pokemon gets Knocked Out, return Giver to your hand at the end of your turn. If that Pokemon attacks and does damage to the Defending Pokemon, you may reduce that damage by any amount (rounded to the nearest 10).' },
  Hero: mon('[C] Slam: 50 damage. This Pokemon does 10 damage to itself.', { HP: '100', Type: 'Fire' }),
  'Colorless Energy': { Stage: 'Energy' },
}
const answer = (g: ReturnType<typeof duel>, v = g.a, port: string, value?: number) => {
  const q = g.q(v)!, c = q.choices.find(c => c.port === port && (value === undefined || c.value === value))!
  assert.ok(c, `${port} ${value ?? ''} is offered`)
  v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}
const attack = (g: ReturnType<typeof duel>, v = g.a, label = 'Tap') => {
  v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v)
  if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}
const bobAttack = (g: ReturnType<typeof duel>, label = 'Smash') => { g.a.do({ do: 'turnto', by: 1 }); attack(g, g.b, label) }

test('an optional power reduces damage by 10 after Weakness and Resistance, and other effects still happen', t => {
  const yes = duel(t, CARDS, ['Striker'], ['Icewall'], { a: ['Fire Energy'] })
  attack(yes, yes.a, 'Smash')
  const q = yes.q(yes.b); assert.ok(q, 'the owner is asked whether to reduce'); assert.ok(!yes.q(yes.a))
  answer(yes, yes.b, 'yes')
  assert.equal(yes.harm('Icewall', 1), 50, '30 doubled by Weakness is 60, less 10')
  assert.equal(yes.card('Icewall', 1)!.turn, 2, 'the attack still confuses')

  const no = duel(t, CARDS, ['Striker'], ['Icewall'], { a: ['Fire Energy'] })
  attack(no, no.a, 'Smash'); assert.ok(no.q(no.b)); answer(no, no.b, 'no')
  assert.equal(no.harm('Icewall', 1), 60, 'declining leaves all of it')
  assert.equal(no.card('Icewall', 1)!.turn, 2)

  const locked = duel(t, CARDS, ['Striker'], ['Icewall'], { a: ['Fire Energy'] })
  locked.card('Icewall', 1)!.turn = 1; attack(locked, locked.a, 'Smash')
  assert.ok(!locked.q(locked.b), 'not used while Paralyzed')
  assert.equal(locked.harm('Icewall', 1), 60)
})

test('a Poke-Body may discard up to 4 cards to reduce the damage by 10 for each, after Weakness', t => {
  const g = duel(t, CARDS, ['Flyer'], ['Striker'], { b: ['Fire Energy'] }, ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'])
  bobAttack(g)
  assert.ok(g.q(g.a), 'the defender is asked'); assert.ok(!g.q(g.b))
  answer(g, g.a, 'yes')
  const q = g.q(g.a)!; assert.equal(q.least, 0); assert.equal(q.most, 4, 'up to 4 cards')
  const ids = q.cards!.filter(c => c.ok).slice(0, 3).map(c => c.id); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  assert.equal(g.harm('Flyer', 0), 30, '30 doubled by Weakness is 60, less 30 for three cards')
  assert.equal(g.a.hand().length, 2, 'three cards were discarded')
})

test('the Poke-Body may discard more cards than the damage and may reduce it to 0', t => {
  const g = duel(t, CARDS, ['Flyer'], ['Striker'], { b: ['Fire Energy'] }, ['Plain', 'Plain', 'Plain', 'Plain'])
  bobAttack(g); answer(g, g.a, 'yes')
  const q = g.q(g.a)!; const ids = q.cards!.filter(c => c.ok).slice(0, 3).map(c => c.id); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  assert.equal(g.harm('Flyer', 0), 30)
  const low = duel(t, { ...CARDS, Striker: mon('[C] Nudge: 10 damage.', { Type: 'Fire' }) }, ['Flyer'], ['Striker'], { b: ['Fire Energy'] }, ['Plain', 'Plain', 'Plain', 'Plain'])
  bobAttack(low, 'Nudge'); answer(low, low.a, 'yes')
  const q2 = low.q(low.a)!; const ids2 = q2.cards!.filter(c => c.ok).slice(0, 3).map(c => c.id); low.a.do({ do: 'answer', step: q2.step, port: 'pick', ids: ids2 })
  assert.equal(low.harm('Flyer', 0), 0, '20 damage is reduced by 30, so none goes through')
})

test('the Poke-Body is declined for nothing, and an effects-ignoring attack still lets the player discard but is not reduced', t => {
  const no = duel(t, CARDS, ['Flyer'], ['Striker'], { b: ['Fire Energy'] }, ['Plain', 'Plain', 'Plain'])
  bobAttack(no); answer(no, no.a, 'no')
  assert.equal(no.harm('Flyer', 0), 60); assert.equal(no.a.hand().length, 3)

  const sw = duel(t, CARDS, ['Flyer'], ['SwiftStriker'], { b: ['Fire Energy'] }, ['Plain', 'Plain', 'Plain'])
  bobAttack(sw, 'Swift'); assert.ok(sw.q(sw.a), 'the discard is still offered'); answer(sw, sw.a, 'yes')
  const q = sw.q(sw.a)!; const ids = q.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id); sw.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  assert.equal(sw.harm('Flyer', 0), 60, 'the attack ignores the reduction')
  assert.equal(sw.a.hand().length, 1, 'the cards are still discarded')
})

test('an attached Trainers reduction asks how much, only in tens up to the damage, and does not reduce its own damage', t => {
  const g = duel(t, CARDS, ['Hero'], ['Plain'], { a: ['Water Energy'] }, ['Giver'])
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Giver')!.id], to: g.card('Hero')!.id })
  attack(g, g.a, 'Slam')
  const q = g.q(g.a)!; assert.deepEqual(q.choices.map(c => c.label), ['0', '10', '20', '30', '40', '50'], 'only tens up to the printed damage')
  answer(g, g.a, 'n', 2)
  assert.equal(g.harm('Plain', 1), 30, '50 less 20')
  assert.equal(g.harm('Hero', 0), 10, 'its own damage is not reduced')
})

test('the attached Trainers reduction can be declined and can reduce all of the damage', t => {
  const none = duel(t, CARDS, ['Hero'], ['Plain'], { a: ['Water Energy'] }, ['Giver'])
  none.a.do({ do: 'attach', ids: [none.a.hand().find(c => c.front.name === 'Giver')!.id], to: none.card('Hero')!.id })
  attack(none, none.a, 'Slam'); answer(none, none.a, 'n', 0)
  assert.equal(none.harm('Plain', 1), 50)
  const all = duel(t, CARDS, ['Hero'], ['Plain'], { a: ['Water Energy'] }, ['Giver'])
  all.a.do({ do: 'attach', ids: [all.a.hand().find(c => c.front.name === 'Giver')!.id], to: all.card('Hero')!.id })
  attack(all, all.a, 'Slam'); answer(all, all.a, 'n', 5)
  assert.equal(all.harm('Plain', 1), 0)
})

test('the attached Trainer returns to the hand at the end of the turn, but not when its Pokemon is Knocked Out', t => {
  const g = duel(t, CARDS, ['Hero'], ['Plain'], { a: ['Water Energy'] }, ['Giver'])
  const id = g.a.hand().find(c => c.front.name === 'Giver')!.id
  g.a.do({ do: 'attach', ids: [id], to: g.card('Hero')!.id })
  g.a.do({ do: 'turnto', by: 1 }); g.lines(g.a)
  assert.ok(g.a.hand().some(c => c.front.name === 'Giver'), 'it came back to the hand')
  assert.ok(!g.card('Giver'), 'it is not attached any more')

  const ko = duel(t, { ...CARDS, Kamikaze: mon('[C] Recoil: 10 damage. This Pokemon does 100 damage to itself.', { HP: '100', Type: 'Fire' }) }, ['Kamikaze'], ['Plain'], { a: ['Water Energy'] }, ['Giver'])
  ko.a.do({ do: 'attach', ids: [ko.a.hand().find(c => c.front.name === 'Giver')!.id], to: ko.card('Kamikaze')!.id })
  attack(ko, ko.a, 'Recoil'); answer(ko, ko.a, 'n', 0)
  const out = ko.q(ko.a); if (out?.choices.some(c => c.port === 'out')) ko.a.do({ do: 'answer', step: out.step, port: 'out' })
  assert.ok(!ko.card('Kamikaze'), 'the Pokemon was Knocked Out')
  assert.ok(!ko.a.hand().some(c => c.front.name === 'Giver'), 'it does not come back from a Knock Out')
  assert.ok(ko.data.seats[0].piles[ko.room.game.rules.discard!].some(c => ko.data.prints[c.print].name === 'Giver'))
})

test('the Active Pokemon may switch out when an attack damages it, and the rest of the attack affects neither Pokemon', t => {
  const cards = { ...CARDS, Fleeing: mon("Pokemon Power: Escape. If an attack does damage to Fleeing while it's your Active Pokemon, you may switch it with 1 of your Benched Pokemon, which prevents all other effects of that attack on Fleeing. This power can't be used if Fleeing is already Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.") }
  const g = duel(t, cards, ['Fleeing', 'Next'], ['Striker'], { b: ['Fire Energy'] })
  bobAttack(g, 'Smash')
  const q = g.q(g.a); assert.ok(q, 'the owner is asked'); assert.ok(q!.choices.some(c => c.port === 'yes')); assert.ok(!g.q(g.b))
  answer(g, g.a, 'yes')
  assert.equal(g.harm('Fleeing', 0), 30, 'the damage is done before it flees')
  assert.equal(g.slot('Fleeing', 0), 'bench'); assert.equal(g.slot('Next', 0), 'active')
  assert.equal(g.card('Fleeing', 0)!.turn, 0, 'the old Active gets no Special Condition')
  assert.equal(g.card('Next', 0)!.turn, 0, 'and the new one does not either')
})

test('the switch power may be declined, is not used while Paralyzed, and only works while Active', t => {
  const cards = { ...CARDS, Fleeing: mon("Pokemon Power: Escape. If an attack does damage to Fleeing while it's your Active Pokemon, you may switch it with 1 of your Benched Pokemon, which prevents all other effects of that attack on Fleeing. This power can't be used if Fleeing is already Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.") }
  const no = duel(t, cards, ['Fleeing', 'Next'], ['Striker'], { b: ['Fire Energy'] })
  bobAttack(no, 'Smash'); answer(no, no.a, 'no')
  assert.equal(no.slot('Fleeing', 0), 'active', 'it stays Active'); assert.equal(no.card('Fleeing', 0)!.turn, 2, 'and gets the Confusion')

  const locked = duel(t, cards, ['Fleeing', 'Next'], ['Striker'], { b: ['Fire Energy'] })
  locked.card('Fleeing', 0)!.turn = 2; bobAttack(locked, 'Smash')
  assert.ok(!locked.q(locked.a), 'not used while Confused'); assert.equal(locked.slot('Fleeing', 0), 'active')

  const bench = duel(t, cards, ['Next', 'Fleeing'], ['Striker'], { b: ['Fire Energy'] })
  bobAttack(bench, 'Smash'); assert.ok(!bench.q(bench.a), 'not used from the Bench'); assert.equal(bench.slot('Fleeing', 0), 'bench')
  assert.equal(bench.card('Fleeing', 0)!.turn, 0)
})
