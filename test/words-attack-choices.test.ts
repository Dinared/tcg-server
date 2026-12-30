import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Next: mon(), Root: mon(), 'Water Energy': { Stage: 'Energy' }, Other: mon(undefined, { Weakness: 'Fire x2' }), 'Fire Energy': { Stage: 'Energy' },
  Tiny: mon(undefined, { HP: '30' }), Small: mon(undefined, { HP: '20' }), Medium: mon(undefined, { HP: '90' }), Large: mon(undefined, { HP: '100' }), WeakFire: mon(undefined, { Weakness: 'Fire x2' }), WeakWater: mon(undefined, { Weakness: 'Water x2' }),
  Circle: mon('[C] Circle: 20x damage. This attack does 20 damage for each of your Benched Pokemon that has a maximum HP of 30.'),
  Appetite: mon("[C] Appetite: 50 damage. If your opponent's Active Pokemon's maximum HP is 100 or more, this attack does nothing."),
  Orb: mon("Spark Orb: If an Active Pokemon has Weakness to [R] type, Orb's attacks do 20 more damage to that Pokemon (before applying Weakness and Resistance). | [C] Tap: 30 damage."),
  Boost: mon('[C] Boost: 40+ damage. You may put all Energy attached to this Pokemon into your hand to have this attack do 70 more damage.'),
  Crackle: mon("[C] Prize: Discard 1 of your Prize cards. If it's an Energy card, attach it to 1 of your Pokemon."),
  Layer: mon("[C] Layer: 30 damage. If Root is anywhere under Layer, you may do 30 damage to any 1 Benched Pokemon instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Sickness: mon("[C] Sickness: 30 damage. If the Defending Pokemon is affected by any Special Conditions, you may do 30 damage to any 1 Benched Pokemon instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Current: mon("[C] Current: 30 damage. If your opponent has any [W] Energy attached to any of their Pokemon, you may do 30 damage to any 1 Benched Pokemon instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Frost: mon("[C] Frost: 30 damage. If any of your opponent's Pokemon have any [W] Energy attached to them, you may do 30 damage to 1 of your opponent's Benched Pokemon instead of their Active Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Pull: mon('[C] Pull: 30 damage. If your opponent has any Benched Pokemon, you may choose 1 of them and switch it with the Defending Pokemon (before doing damage or other effects of this attack). Either way, the Defending Pokemon is now Asleep.'),
  Fork: mon("[C] Fork: 20 damage. If you have Mate on your Bench, you may do 20 damage to any 1 Benched Pokemon instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Riddle: mon('[C] Riddle: Put a Pokemon from your hand face down in front of you. Your opponent guesses the type of that Pokemon, and then you reveal it. If your opponent guessed right, they draw 4 cards. If they guessed wrong, you draw 4 cards. Return the Pokemon to your hand.'),
  Secret: mon('[C] Secret: Choose a card from your hand and put it face down. Your opponent guesses if that card is a Pokemon, Trainer, or Energy card. Reveal the card. If your opponent guessed wrong, draw 2 cards. Put the card back into your hand.'),
  Leaf: mon(undefined, { Type: 'Grass' }), Filler: mon(),
  Tender: mon('[C] Tender: 60 damage. If the Defending Pokemon has no damage counters on it, this attack does 60 damage. If it has any, this attack does 30 damage.'),
}

test('damage depends on whether the defender already has counters', t => {
  for (const [before, damage] of [[0, 60], [1, 30]]) {
    const g = match(t, cards, ['Tender'], ['Plain'], { a: ['Fire Energy'] })
    g.card('Plain', 1).counters.white = before
    g.hit()
    assert.equal(g.harm('Plain'), before * 10 + damage)
  }
})

test('damage wording rejects an inconsistent printed amount', () => {
  const lines = readPokemon({ name: 'Tender', hp: '200', text: '[C] Tender: 70 damage. If the Defending Pokemon has no damage counters on it, this attack does 60 damage. If it has any, this attack does 30 damage.' })
  assert.equal(lines[0].kind, 'manual')
})


test('hand guessing asks the opponent and reveals only after the guess', t => {
  for (const [attack, guess, drawn] of [['Secret', 0, 0], ['Secret', 1, 2], ['Riddle', 0, 0], ['Riddle', 1, 4]] as const) {
    const g = match(t, cards, [attack], ['Plain'], { a: ['Fire Energy'] }, ['Leaf'])
    for (const seat of [0, 1]) g.room.game.add(seat, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    assert.ok(g.q(g.a)?.cards); assert.ok(!g.q(g.b)); g.pick('Leaf')
    assert.ok(g.q(g.b)); assert.ok(!g.q(g.a)); assert.doesNotMatch(JSON.stringify(g.q(g.b)), /Leaf/)
    g.answer(g.b, guess)
    assert.ok(!g.q(g.a)); assert.ok(!g.q(g.b)); assert.equal(g.a.hand().filter(c => c.front.name === 'Filler').length, drawn)
    assert.equal(g.b.hand().filter(c => c.front.name === 'Filler').length, attack === 'Riddle' && guess === 0 ? 4 : 1)
    assert.ok(g.a.hand().some(c => c.front.name === 'Leaf'))
    assert.match(g.lines(g.b).join(' '), /Leaf/)
  }
})

test('no eligible card means no guess and no draw', t => {
  const g = match(t, cards, ['Riddle'], ['Plain'], { a: ['Fire Energy'] }, ['Fire Energy'])
  for (const seat of [0, 1]) g.room.game.add(seat, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')
  g.hit(); assert.ok(!g.q(g.a)); assert.ok(!g.q(g.b)); assert.equal(g.a.hand().length, 1); assert.equal(g.b.hand().length, 1)
})


test('optional alternate damage hits a chosen Bench instead of the Active', t => {
  for (const target of ['Mate', 'Other']) {
    const g = match(t, cards, ['Fork', 'Mate'], ['Plain', 'Other'], { a: ['Fire Energy'] })
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    assert.equal(g.q()?.choices[0]?.port, 'yes'); g.answer(g.a)
    g.pick(target); assert.equal(g.harm('Plain'), 0); assert.equal(g.harm(target, target === 'Mate' ? 0 : 1), 20)
  }
  const g = match(t, cards, ['Fork', 'Mate'], ['Plain', 'Other'], { a: ['Fire Energy'] })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a); g.answer(g.a, 1)
  assert.equal(g.harm('Plain'), 20); assert.equal(g.harm('Other'), 0)
  const h = match(t, cards, ['Fork'], ['Plain', 'Other'], { a: ['Fire Energy'] }); h.hit(); assert.equal(h.harm('Plain'), 20); assert.equal(h.harm('Other'), 0)
})


test('optional switch comes before damage and the condition affects the current defender', t => {
  for (const accept of [true, false]) {
    const g = match(t, cards, ['Pull'], ['Plain', 'Other'], { a: ['Fire Energy'] }); g.room.game.coin = () => false
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    g.answer(g.a, accept ? 0 : 1); if (accept && g.q()) g.pick('Other')
    const target = accept ? 'Other' : 'Plain'; assert.equal(g.harm(target), accept ? 60 : 30); assert.notEqual(g.card(target, 1).turn, 0)
  }
  const h = match(t, cards, ['Pull'], ['Plain'], { a: ['Fire Energy'] }); h.room.game.coin = () => false; h.hit(); if (h.q()) h.answer(h.a, 1); assert.equal(h.harm('Plain'), 30); assert.notEqual(h.card('Plain', 1).turn, 0)
})


test('returning all Energy to hand boosts damage only when chosen', t => {
  for (const yes of [true, false]) {
    const g = match(t, cards, ['Boost'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    g.answer(g.a, yes ? 0 : 1); assert.equal(g.harm('Plain'), yes ? 110 : 40)
    assert.equal(g.a.hand().filter(c => c.front.name === 'Fire Energy').length, yes ? 2 : 0)
  }
})


test('counting maximum HP selects only exact values', t => {
  const g = match(t, cards, ['Circle', 'Tiny', 'Small', 'Medium'], ['Plain'], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.harm('Plain'), 20)
})

test('damage is cancelled at the maximum HP threshold', t => {
  for (const [target, amount] of [['Medium', 50], ['Large', 0]] as const) {
    const g = match(t, cards, ['Appetite'], [target], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.harm(target), amount)
  }
})

test('a held effect adds damage before matching Weakness', t => {
  for (const [target, amount] of [['WeakFire', 100], ['WeakWater', 30]] as const) {
    const g = match(t, cards, ['Orb'], [target], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.harm(target), amount)
  }
})


test('a discarded Prize Energy attaches, while other cards stay discarded', t => {
  for (const chooseEnergy of [true, false]) {
    const g = match(t, cards, ['Crackle', 'Mate'], ['Plain'], { a: ['Fire Energy'] })
    g.room.game.add(0, ['Fire Energy', 'Leaf'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name as keyof typeof cards] })), 'Prizes', 'x')
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    assert.ok(g.q()); assert.doesNotMatch(JSON.stringify(g.q()), /Fire Energy|Leaf/); g.answer(g.a, chooseEnergy ? 0 : 1)
    if (chooseEnergy) { assert.ok(g.q()?.cards); g.pick('Mate'); assert.equal(g.data.table.filter(c => c.on === g.card('Mate').id).length, 1) }
    assert.equal(g.data.seats[0].piles.Prizes.length, 1)
    const discard = g.data.seats[0].piles.Discard ?? []; assert.equal(discard.length, chooseEnergy ? 0 : 1)
  }
})

test('face-up Prize cards may be chosen and no Prize leaves nothing to do', t => {
  const g = match(t, cards, ['Crackle', 'Mate'], ['Plain'], { a: ['Fire Energy'] })
  g.room.game.add(0, ['Leaf', 'Fire Energy'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name as keyof typeof cards] })), 'Prizes', 'x')
  g.data.seats[0].piles.Prizes[1].up = true
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
  assert.match(JSON.stringify(g.q()), /Fire Energy/); assert.doesNotMatch(JSON.stringify(g.q()), /Leaf/); g.answer(g.a, 1); g.pick('Mate')
  assert.equal(g.data.table.filter(c => c.on === g.card('Mate').id).length, 1)
  const h = match(t, cards, ['Crackle'], ['Plain'], { a: ['Fire Energy'] }); h.hit(); assert.ok(!h.q()); assert.equal(h.data.seats[0].piles.Prizes?.length ?? 0, 0)
})


test('alternate target requires the named card underneath', t => {
  for (const under of [true, false]) {
    const g = match(t, cards, ['Layer', 'Root', 'Mate'], ['Plain', 'Other'], { a: ['Fire Energy'] })
    if (under) { const root = g.card('Root'); root.on = g.card('Layer').id; root.under = true }
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    if (under) { assert.equal(g.q()?.choices[0]?.port, 'yes'); g.answer(g.a); g.pick('Mate'); assert.equal(g.harm('Mate', 0), 30); assert.equal(g.harm('Plain'), 0) }
    else { assert.ok(!g.q()); assert.equal(g.harm('Plain'), 30) }
  }
})

test('opponent Energy enables the alternate target and its side restriction', t => {
  for (const [attack, energy] of [['Current', 'Water Energy'], ['Current', 'Fire Energy'], ['Frost', 'Water Energy']] as const) {
    const g = match(t, cards, [attack, 'Mate'], ['Plain', 'Other', 'Next'], { a: ['Fire Energy'], b: [energy] })
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    if (energy === 'Fire Energy') { assert.ok(!g.q()); assert.equal(g.harm('Plain'), 30); continue }
    g.answer(g.a); const q = g.q(); assert.ok(q?.cards); if (attack === 'Frost') assert.ok(!q.cards.some(c => c.ok && c.front.name === 'Mate'))
    g.pick('Other'); assert.equal(g.harm('Other'), 30); assert.equal(g.harm('Plain'), 0)
  }
})


test('a Special Condition enables the replacement', t => {
  for (const sick of [true, false]) {
    const g = match(t, cards, ['Sickness', 'Mate'], ['Plain', 'Other'], { a: ['Fire Energy'] }); if (sick) g.card('Plain', 1).counters.blue = 1
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') g.answer(g.a)
    if (sick) { g.answer(g.a); g.pick('Other'); assert.equal(g.harm('Other'), 30) } else { assert.ok(!g.q()); assert.equal(g.harm('Plain'), 30) }
  }
})
