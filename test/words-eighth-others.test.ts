import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const ITEMS = ' | You may play any number of Item cards during your turn.'
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text: Text + ITEMS })
const CARDS: Record<string, Record<string, string>> = {
  Pad: mon('[C] Tap: 10 damage.'), Foe: mon('[C] Tap: 10 damage.', { Type: 'Water' }), Weakling: mon('[C] Tap: 10 damage.', { Type: 'Water', Weakness: 'Fire x2' }), A: mon(), B: mon(), C: mon(),
  'Relay Energy': { Stage: 'Energy - Special', Text: 'Relay Energy provides [C] Energy. Once during your turn, if the Pokemon Relay Energy is attached to is your Active Pokemon, you may search your deck for up to 2 Basic Pokemon and put them onto your Bench. If you do, shuffle your deck and your turn ends.' },
  'Bright Kin': { ...mon(), Stage: 'Stage 1 - Pad' }, 'Gloom Kin': { ...mon(), Stage: 'Stage 1 - Pad' }, 'Plain Kin': { ...mon(), Stage: 'Stage 1 - Pad' },
  Zippy: { ...mon('[C] Zap: 20 damage.'), Type: 'Lightning' }, Zippy2: mon(),
  Swap: { Stage: 'Trainer - Supporter', Text: "Search your deck for any Zippy and switch it with any Zippy you have in play. Any cards attached to Zippy and damage counters on it are now on the new Pokemon. (Remove all Special Conditions and effects from Zippy.) Put Zippy on top of your deck. Shuffle your deck afterward." },
  T1: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, T2: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, T3: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, T4: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  Request: { Stage: 'Trainer - Supporter', Text: "You can play only one Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card. | Search your discard pile for 2 different Trainer, Supporter, or Stadium cards, show them to your opponent, and your opponent chooses 1 of them. Put that card into your hand, and discard the other card. (If all Trainer, Supporter, and Stadium cards in your discard pile have the same name, choose 1 of them. Show that card to your opponent and put it into your hand.)" },
  Root: mon(), Step1: { ...mon(), Stage: 'Stage 1 - Root' }, Step2: { ...mon(), Stage: 'Stage 2 - Step1' },
  Devolution: { Stage: 'Trainer - Item', Text: 'Choose 1 of your own Pokemon in play and a Stage of Evolution. Discard all Evolution cards of that Stage or higher attached to that Pokemon. That Pokemon is no longer Asleep, Confused, Paralyzed, Poisoned, or anything else that might be the result of an attack (just as if you had evolved it).' },
  'Prize Energy': { Stage: 'Energy - Special', Text: 'As long as this card is attached to a Pokemon, it provides [C] Energy. If you took this card as a face-down Prize card during your turn, before you put it into your hand, you may attach this card to 1 of your Pokemon.' },
  Quiz: { Stage: 'Trainer', Text: 'Put an Evolution card from your hand face down in front of you. Your opponent guesses whether it is a Pokemon card with Bright in its name, a Pokemon card with Gloom in its name, or neither one. Flip the card over. If your opponent guessed right, he or she draws 3 cards. If your opponent guessed wrong, you draw 3 cards. Either way, return the card to your hand.' },
  Cord: tool('Attach Cord to 1 of your Pokemon that doesn\'t already have a Pokemon Tool attached to it. If that Pokemon is Knocked Out, discard this card. | As long as Cord is attached to a Pokemon, you may move an Energy card attached to that Pokemon to another of your Pokemon that has Cord attached to it. You may use this effect as often as you like during your turn.'),
  'Fire Energy': { Stage: 'Energy' },
  Stamp: mon("[R] Stamp: 20 damage. If the Defending Pokemon is a Team Plasma Pokemon, this attack does 30 more damage."),
  Badge: tool('The Pokemon this card is attached to is a Team Plasma Pokemon.'),
  Lens: tool("Damage from the attacks of the Pokemon this card is attached to is affected by Weakness and Resistance for your opponent's Benched Pokemon."),
  Sprayer: mon("[R] Scatter: This attack does 30 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Sure: mon("[R] Scatter: This attack does 30 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) This attack's damage isn't affected by Weakness, Resistance, or any other effects on your opponent's Active Pokemon."),
}
const go = (g: ReturnType<typeof duel>) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }); return g }

test('a Tool can make its Pokemon a Team Plasma Pokemon for what attacks ask of the Defending Pokemon', t => {
  const withBadge = go(duel(t, CARDS, ['Stamp'], ['Foe'], { a: ['Fire Energy'], b: ['Badge'] }))
  assert.equal(withBadge.harm('Foe', 1), 50, 'the Badge makes the Defending Pokemon a Team Plasma Pokemon')
  const without = go(duel(t, CARDS, ['Stamp'], ['Foe'], { a: ['Fire Energy'] }))
  assert.equal(without.harm('Foe', 1), 20, 'without the Badge it is not Team Plasma')
})

test('a Tool makes the damage of its Pokemon count Weakness and Resistance for the opponent Bench', t => {
  const lens = go(duel(t, CARDS, ['Sprayer'], ['Pad', 'Weakling'], { a: ['Fire Energy', 'Lens'] }))
  assert.equal(lens.harm('Weakling', 1), 60, 'Weakness counts for the Benched Pokemon with this Tool')
  assert.ok(lens.harm('Pad', 1) === 0)
  const plain = go(duel(t, CARDS, ['Sprayer'], ['Pad', 'Weakling'], { a: ['Fire Energy'] }))
  assert.equal(plain.harm('Weakling', 1), 30, 'without the Tool the Bench takes printed damage')
  const sure = go(duel(t, CARDS, ['Sure'], ['Pad', 'Weakling'], { a: ['Fire Energy', 'Lens'] }))
  assert.equal(sure.harm('Weakling', 1), 30, 'an attack that ignores Weakness and Resistance still ignores them')
})

const usePower = (g: ReturnType<typeof duel>, seat = 0) => { const v = seat ? g.b : g.a; v.do({ do: 'ability', id: g.card(seat ? 'Foe' : 'Stamp', seat)!.id }); const q = g.q(v); if (q?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value }) }

test('a special Energy attached to the Active Pokemon searches up to two Basic Pokemon, then ends the turn', t => {
  const g = duel(t, CARDS, ['Stamp'], ['Foe'], { a: ['Relay Energy'] })
  g.room.game.add(0, ['A', 'B', 'C'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  usePower(g); const pick = g.q(g.a)!; assert.ok(pick.cards, 'the player chooses up to two Basic Pokemon'); assert.equal(pick.most, 2); assert.equal(pick.least, 0)
  g.a.do({ do: 'answer', step: pick.step, port: 'pick', ids: pick.cards!.filter(c => c.ok && c.front.name !== 'C').map(c => c.id) })
  assert.equal(g.data.table.filter(c => c.holder === 0 && (g.data.prints[c.print].name === 'A' || g.data.prints[c.print].name === 'B')).length, 2, 'both are on the Bench')
  assert.equal(g.data.turn.seat, 1, 'the turn ended')
  assert.ok(g.data.seats[0].piles[g.room.game.rules.deck!].length >= 1, 'the deck was shuffled back')
})

/** Answers the search with no card taken, or with the choice that stands for taking none. */
const takeNone = (g: ReturnType<typeof duel>) => {
  for (let i = 0; i < 4 && g.q(g.a); i++) {
    const q = g.q(g.a)!
    if (q.choices?.length && q.cards?.length) g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value })
    else if (q.cards) g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [] })
    else g.answer(g.a)
  }
}
test('declining does not end the turn, but saying yes and taking no Basic Pokemon still shuffles and ends it', t => {
  const g = duel(t, CARDS, ['Stamp'], ['Foe'], { a: ['Relay Energy'] })
  g.room.game.add(0, ['A', 'B'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  g.a.do({ do: 'ability', id: g.card('Stamp', 0)!.id }); const no = g.q(g.a)!; const c = no.choices.find(x => x.port === 'no')!; assert.ok(c, 'the use can be declined')
  g.a.do({ do: 'answer', step: no.step, port: 'no', ...(c.value === undefined ? {} : { value: c.value }) })
  assert.equal(g.data.turn.seat, 0, 'declining ends nothing'); assert.ok(!g.q(g.a))
  usePower(g); takeNone(g)
  assert.equal(g.data.turn.seat, 1, 'taking none still ends the turn')
  assert.ok(g.data.seats[0].piles[g.room.game.rules.deck!].length >= 2, 'the deck was shuffled')
})

test('the Energy ability is offered with a full Bench, and then the turn ends with nothing put down', t => {
  const g = duel(t, CARDS, ['Stamp', 'Pad', 'Pad', 'Pad', 'Pad', 'Pad'], ['Foe'], { a: ['Relay Energy'] })
  g.room.game.add(0, ['A', 'B'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  g.a.do({ do: 'ability', id: g.card('Stamp', 0)!.id }); assert.ok(g.q(g.a)?.choices.some(c => c.port === 'power'), 'offered with a full Bench')
  g.a.do({ do: 'answer', step: g.q(g.a)!.step, port: 'power', value: g.q(g.a)!.choices.find(c => c.port === 'power')!.value })
  takeNone(g)
  assert.equal(g.data.table.filter(c => c.holder === 0 && (g.data.prints[c.print].name === 'A' || g.data.prints[c.print].name === 'B')).length, 0, 'nothing is put down')
  assert.equal(g.data.turn.seat, 1, 'the turn ends')
})

test('the Energy ability is still offered with no Basic Pokemon in the deck, and the turn ends', t => {
  const g = duel(t, CARDS, ['Stamp'], ['Foe'], { a: ['Relay Energy'] })
  g.a.do({ do: 'ability', id: g.card('Stamp', 0)!.id }); assert.ok(g.q(g.a)?.choices.some(c => c.port === 'power'), 'offered')
  g.a.do({ do: 'answer', step: g.q(g.a)!.step, port: 'power', value: g.q(g.a)!.choices.find(c => c.port === 'power')!.value })
  takeNone(g)
  assert.equal(g.data.turn.seat, 1, 'the turn ends')
})

test('the special Energy ability is only offered while it is attached to the Active Pokemon and only once a turn', t => {
  const g = duel(t, CARDS, ['Stamp', 'Pad'], ['Foe'], { a: ['Relay Energy'] })
  g.room.game.add(0, ['A', 'B'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  // Move the Energy from the Active Pokemon to the Benched one: the ability is no longer there.
  const energy = g.data.table.find(c => g.data.prints[c.print].name === 'Relay Energy')!, bench = g.card('Pad', 0)!
  g.a.do({ do: 'attach', ids: [energy.id], to: bench.id })
  usePower(g); const q = g.q(g.a); if (q) { const c = q.choices.find(x => x.port === 'power'); assert.ok(!c || !/Relay/.test(c.label), 'no power offered from the Bench') }
  // Put it back on the Active Pokemon and use it once; then it is not offered again this turn.
  g.a.do({ do: 'attach', ids: [energy.id], to: g.card('Stamp', 0)!.id })
  g.a.do({ do: 'ability', id: g.card('Stamp', 0)!.id }); const p = g.q(g.a)!; assert.ok(p.choices.some(x => x.port === 'power')); g.a.do({ do: 'answer', step: p.step, port: 'power', value: p.choices.find(x => x.port === 'power')!.value }); const pick = g.q(g.a)!; assert.ok(pick.cards); g.a.do({ do: 'answer', step: pick.step, port: 'pick', ids: [] })
  g.a.do({ do: 'ability', id: g.card('Stamp', 0)!.id }); assert.ok(!g.q(g.a)?.choices.some(x => x.port === 'power'), 'used once this turn')
})

test('a Tool moves an Energy card only to another Pokemon with the same Tool, as often as its player likes', t => {
  const g = duel(t, CARDS, ['Stamp', 'Pad', 'C'], ['Foe'], { a: ['Cord', 'Fire Energy', 'Fire Energy'] }, ['Cord'])
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Cord')!.id], to: g.card('Pad', 0)!.id })
  const host = g.card('Stamp', 0)!, pad = g.card('Pad', 0)!, other = g.card('C', 0)!
  g.a.do({ do: 'ability', id: host.id }); let q = g.q(g.a)!; assert.ok(q.choices.some(c => c.port === 'power'), 'offered')
  const use = (v = g.a) => { const qq = g.q(v); if (qq?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: qq.step, port: 'power', value: qq.choices.find(c => c.port === 'power')!.value }) }
  use()
  const pickEnergy = g.q(g.a)!; assert.ok(pickEnergy.cards, 'the Energy card is chosen')
  assert.deepEqual(pickEnergy.cards!.filter(c => c.ok).map(c => c.front.name), ['Fire Energy', 'Fire Energy'])
  g.a.do({ do: 'answer', step: pickEnergy.step, port: 'pick', ids: [pickEnergy.cards!.find(c => c.ok)!.id] })
  // destination: another Pokemon with the same Tool only
  const dest = g.q(g.a); if (dest) { assert.ok(dest.cards); assert.deepEqual(dest.cards!.filter(c => c.ok).map(c => c.front.name), ['Pad']); g.a.do({ do: 'answer', step: dest.step, port: 'pick', ids: [dest.cards!.find(c => c.ok)!.id] }) }
  assert.equal(g.data.table.filter(c => c.on === pad.id && g.data.prints[c.print].name === 'Fire Energy').length, 1, 'one Energy is on the other Pokemon with the same Tool')
  assert.equal(g.data.table.filter(c => c.on === other.id).length, 0, 'a Pokemon without the Tool is not a destination')
  assert.equal(g.data.table.filter(c => c.on === host.id && g.data.prints[c.print].name === 'Fire Energy').length, 1, 'one Energy stays')
  // use again in the same turn
  g.a.do({ do: 'ability', id: host.id }); use(); const again = g.q(g.a); if (again) g.a.do({ do: 'answer', step: again.step, port: 'pick', ids: [again.cards!.find(c => c.ok)!.id] }); const d2 = g.q(g.a); if (d2) g.a.do({ do: 'answer', step: d2.step, port: 'pick', ids: [d2.cards!.find(c => c.ok)!.id] })
  assert.equal(g.data.table.filter(c => c.on === pad.id && g.data.prints[c.print].name === 'Fire Energy').length, 2, 'used again as often as liked')
})

test('a Tool with no other Pokemon with the same Tool does not move an Energy card', t => {
  const g = duel(t, CARDS, ['Stamp', 'Pad'], ['Foe'], { a: ['Cord', 'Fire Energy'] })
  g.a.do({ do: 'ability', id: g.card('Stamp', 0)!.id }); const q = g.q(g.a); if (q?.choices.some(c => c.port === 'power')) g.a.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  for (let i = 0; i < 3 && g.q(g.a); i++) g.a.do({ do: 'answer', step: g.q(g.a)!.step, port: g.q(g.a)!.choices[0].port, ...(g.q(g.a)!.choices[0].value === undefined ? {} : { value: g.q(g.a)!.choices[0].value }) })
  assert.equal(g.data.table.filter(c => c.on === g.card('Pad', 0)!.id).length, 0, 'no Energy moved to a Pokemon without the Tool')
})

test('a name quiz asks only about Evolution cards and draws for the guesser when the guess is right', t => {
  for (const [card, guess] of [['Bright Kin', 'Bright in its name'], ['Gloom Kin', 'Gloom in its name'], ['Plain Kin', 'Neither one']] as const) {
    const g = duel(t, CARDS, ['Pad'], ['Foe'], {}, ['Quiz', 'Bright Kin', 'Gloom Kin', 'Plain Kin'])
    const add = (seat: number) => g.room.game.add(seat, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Pad', set: '', faces: ['x'], fields: CARDS.Pad })), g.room.game.rules.deck!, 'x')
    add(0); add(1)
    g.put(g.a, 'Quiz', 1.32, -0.72, true)
    const choose = g.q(g.a)!; assert.ok(choose.cards, 'the player chooses a card from their hand')
    assert.deepEqual(choose.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['Bright Kin', 'Gloom Kin', 'Plain Kin'], 'only Evolution cards are offered')
    g.a.do({ do: 'answer', step: choose.step, port: 'pick', ids: [choose.cards!.find(c => c.ok && c.front.name === card)!.id] })
    const q = g.q(g.b)!; assert.ok(q && !g.q(g.a), 'only the opponent guesses')
    assert.deepEqual(q.choices.map(c => c.label), ['Bright in its name', 'Gloom in its name', 'Neither one'])
    const correct = q.choices.find(c => c.label === guess)!
    const handA = g.a.hand().length, handB = g.b.hand().length
    g.b.do({ do: 'answer', step: q.step, port: correct.port, value: correct.value })
    assert.equal(g.b.hand().length, handB + 3, 'the opponent draws when right')
    assert.equal(g.a.hand().length, handA, 'the player draws nothing when the opponent is right')
    assert.ok(g.a.hand().some(c => c.front.name === card), 'the card stays in hand')
  }
})

test('a wrong name guess gives the player three cards and returns the card', t => {
  const g = duel(t, CARDS, ['Pad'], ['Foe'], {}, ['Quiz', 'Bright Kin', 'Plain Kin'])
  g.room.game.add(0, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Pad', set: '', faces: ['x'], fields: CARDS.Pad })), g.room.game.rules.deck!, 'x')
  g.put(g.a, 'Quiz', 1.32, -0.72, true)
  const choose = g.q(g.a)!; g.a.do({ do: 'answer', step: choose.step, port: 'pick', ids: [choose.cards!.find(c => c.ok && c.front.name === 'Bright Kin')!.id] })
  const q = g.q(g.b)!, wrong = q.choices.find(c => c.label === 'Gloom in its name')!
  const handA = g.a.hand().length, handB = g.b.hand().length
  g.b.do({ do: 'answer', step: q.step, port: wrong.port, value: wrong.value })
  assert.equal(g.a.hand().length, handA + 3, 'the player draws three on a wrong guess')
  assert.equal(g.b.hand().length, handB, 'the opponent draws nothing')
  assert.ok(g.a.hand().some(c => c.front.name === 'Bright Kin'), 'the card returns to the hand')
  assert.ok(!g.q(g.b) && !g.q(g.a), 'nothing else is asked')
})

test('a Supporter switches a named Pokemon from the deck, keeping what is on it but clearing its conditions', t => {
  const g = duel(t, CARDS, ['Zippy'], ['Foe'], { a: ['Fire Energy'] }, ['Swap'])
  g.room.game.add(0, ['Zippy', 'Pad', 'Pad'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  const active = g.card('Zippy', 0)!
  active.counters.white = 2; active.counters.blue = 1; active.counters.purple = 1
  g.put(g.a, 'Swap', 1.32, -0.72, true)
  // the target in play is chosen before the card from the deck
  for (let i = 0; i < 3 && g.q(g.a); i++) {
    const qq = g.q(g.a)!; assert.ok(qq.cards);
    const ok = qq.cards!.filter(c => c.ok); assert.ok(ok.length, 'cards are offered')
    g.a.do({ do: 'answer', step: qq.step, port: 'pick', ids: [ok.find(c => c.front.name === 'Zippy')!.id] })
  }
  const z = g.card('Zippy', 0)!
  assert.equal(z.counters.white, 2, 'damage counters stay')
  assert.equal(z.counters.blue, undefined, 'the Special Condition is removed')
  assert.ok(g.data.table.some(c => c.on === z.id && g.data.prints[c.print].name === 'Fire Energy'), 'attached cards stay')
  assert.ok(g.a.hand().some(c => c.front.name !== 'Swap') || g.data.seats[0].piles[g.room.game.rules.deck!].some(c => g.data.prints[c.print].name === 'Zippy'), 'the old card is back in the deck')
})

test('with no matching Pokemon to switch in, the one in play keeps its condition and the deck is shuffled', t => {
  const g = duel(t, CARDS, ['Zippy'], ['Foe'], {}, ['Swap'])
  g.room.game.add(0, ['Pad', 'Pad', 'Pad'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.room.game.rules.deck!, 'x')
  const active = g.card('Zippy', 0)!; active.counters.blue = 1
  g.put(g.a, 'Swap', 1.32, -0.72, true)
  for (let i = 0; i < 4 && g.q(g.a); i++) {
    const qq = g.q(g.a)!, c = qq.choices.find(x => x.port === 'pick') ?? qq.choices[0]
    g.a.do({ do: 'answer', step: qq.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  }
  assert.equal(g.card('Zippy', 0)!.counters.blue, 1, 'the original stays as it was')
  assert.equal(g.card('Zippy', 0)!.id, active.id)
})

test('a request takes two different Trainers from the discard pile and the opponent picks which one is kept', t => {
  const g = duel(t, CARDS, ['Pad'], ['Foe'], {}, ['Request'])
  const discard = g.room.game.rules.discard!, add = (names: string[]) => g.room.game.add(0, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), discard, 'x')
  add(['T1', 'T2', 'T3'])
  g.put(g.a, 'Request', 1.32, -0.72, true)
  const pick = g.q(g.a)!; assert.ok(pick.cards); assert.equal(pick.least, 2); assert.equal(pick.most, 2)
  assert.deepEqual(pick.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['T1', 'T2', 'T3'])
  const ids = ['T1', 'T3'].map(n => pick.cards!.find(c => c.ok && c.front.name === n)!.id)
  g.a.do({ do: 'answer', step: pick.step, port: 'pick', ids })
  const ask = g.q(g.b)!; assert.ok(ask && !g.q(g.a), 'the opponent chooses one of the two'); assert.ok(ask.cards)
  assert.deepEqual(ask.cards!.map(c => c.front.name).sort(), ['T1', 'T3'])
  g.b.do({ do: 'answer', step: ask.step, port: 'pick', ids: [ask.cards!.find(c => c.front.name === 'T1')!.id] })
  assert.ok(g.a.hand().some(c => c.front.name === 'T1'), 'the chosen card goes into the hand of the player')
  assert.ok(g.data.seats[0].piles[discard].some(c => g.data.prints[c.print].name === 'T3'), 'the other card stays in the discard pile')
})

test('a request when every Trainer in the pile has one name lets the player choose without the opponent', t => {
  const g = duel(t, CARDS, ['Pad'], ['Foe'], {}, ['Request'])
  const discard = g.room.game.rules.discard!, add = (names: string[]) => g.room.game.add(0, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), discard, 'x')
  add(['T1', 'T1', 'T2'])
  g.put(g.a, 'Request', 1.32, -0.72, true)
  // T2 has one name and T1 has another, so the two chosen are different names and the opponent picks
  const first = g.q(g.a)!; assert.ok(first.cards, 'with two different names the player chooses two'); assert.equal(first.least, 2)
  const ids = ['T1', 'T2'].map(n => first.cards!.find(c => c.ok && c.front.name === n)!.id)
  g.a.do({ do: 'answer', step: first.step, port: 'pick', ids })
  const askB = g.q(g.b); assert.ok(askB, 'the opponent picks between them')
  if (askB) { g.b.do({ do: 'answer', step: askB.step, port: 'pick', ids: [askB.cards![0].id] }) }

  const h = duel(t, CARDS, ['Pad'], ['Foe'], {}, ['Request'])
  const pile = h.room.game.rules.discard!; h.room.game.add(0, ['T1', 'T1'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), pile, 'x')
  h.put(h.a, 'Request', 1.32, -0.72, true)
  const pick = h.q(h.a)!; assert.ok(pick.cards, 'the player chooses one of the same-named cards'); assert.equal(pick.least, 1); assert.equal(pick.most, 1)
  assert.ok(!h.q(h.b), 'the opponent is not asked')
  h.a.do({ do: 'answer', step: pick.step, port: 'pick', ids: [pick.cards!.find(c => c.ok)!.id] })
  assert.ok(h.a.hand().some(c => c.front.name === 'T1'), 'the player puts that card into their hand')
  assert.equal(h.data.seats[0].piles[pile].filter(c => h.data.prints[c.print].name === 'T1').length, 1, 'the other stays in the discard pile')
})

const grow = (g: ReturnType<typeof duel>) => {
  const top = g.card('Step2', 0)!, mid = g.card('Step1', 0)!, base = g.card('Root', 0)!
  mid.on = top.id; mid.under = true; base.on = mid.id; base.under = true
}
test('a devolution card discards Evolution cards from a chosen Stage or higher and clears conditions but not damage', t => {
  const g = duel(t, CARDS, ['Step2', 'Step1', 'Root'], ['Foe'], {}, ['Devolution'])
  grow(g); const active = g.card('Step2', 0)!; active.counters.blue = 1; active.counters.white = 2
  g.put(g.a, 'Devolution', 1.32, -0.72, true)
  const q = g.q(g.a)!; assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['Stage 2', 'Stage 1'])
  g.a.do({ do: 'answer', step: q.step, port: 'n', value: q.choices.find(c => c.label === 'Stage 1')!.value })
  assert.ok(!g.card('Step2', 0) && !g.card('Step1', 0), 'both Evolution cards are gone')
  assert.ok(g.card('Root', 0) && !g.card('Root', 0)!.on, 'the Basic is there again')
  assert.equal(g.card('Root', 0)!.counters.white, 2, 'damage counters stay')
  assert.equal(g.card('Root', 0)!.counters.blue, undefined, 'the Special Condition is removed')
  assert.ok(g.data.seats[0].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === 'Step1'))
  assert.ok(g.data.seats[0].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === 'Step2'))
})
test('choosing the higher Stage of Evolution keeps the Stage below it in play', t => {
  const g = duel(t, CARDS, ['Step2', 'Step1', 'Root'], ['Foe'], {}, ['Devolution'])
  grow(g); const active = g.card('Step2', 0)!; active.counters.blue = 1; active.counters.white = 2
  g.put(g.a, 'Devolution', 1.32, -0.72, true)
  const q = g.q(g.a)!
  g.a.do({ do: 'answer', step: q.step, port: 'n', value: q.choices.find(c => c.label === 'Stage 2')!.value })
  assert.ok(!g.card('Step2', 0), 'the top Stage is discarded')
  assert.ok(g.card('Step1', 0), 'the Stage below remains')
  assert.ok(!g.card('Step1', 0)!.on, 'and is the Active Pokemon')
  assert.equal(g.card('Step1', 0)!.counters.white, 2, 'damage counters stay')
  assert.equal(g.card('Step1', 0)!.counters.blue, undefined, 'the condition is removed')
  assert.ok(g.card('Root', 0)!.on === g.card('Step1', 0)!.id, 'the Basic lies under it')
})
test('a Basic Pokemon has no Stage of Evolution to choose and is not touched', t => {
  const g = duel(t, CARDS, ['Root'], ['Foe'], {}, ['Devolution'])
  g.card('Root', 0)!.counters.blue = 1
  g.put(g.a, 'Devolution', 1.32, -0.72, true)
  assert.ok(!g.q(g.a), 'no question is asked')
  assert.equal(g.card('Root', 0)!.counters.blue, 1, 'it stays as it was')
})

test('a face-down Prize Energy may attach itself to a Pokemon before going into the hand, and provides Colorless', t => {
  const g = duel(t, CARDS, ['Pad', 'C'], ['Foe'], {}, [])
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Prize Energy', set: '', faces: ['x'], fields: CARDS['Prize Energy'] }], 'Prizes', 'x')
  g.a.do({ do: 'transfer', from: 'Prizes', to: 'hand', pick: 'top', at: 'top', up: false, n: 1 })
  const card = g.a.hand().find(c => c.front.name === 'Prize Energy')!; assert.ok(card)
  g.a.do({ do: 'ability', id: card.id }); const q = g.q(g.a)!; assert.ok(q.choices.some(c => c.port === 'power'), 'the ability is offered from the hand')
  if (q.choices.some(c => c.port === 'power')) g.a.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  const target = g.q(g.a); if (target) { assert.ok(target.cards); assert.deepEqual(target.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['C', 'Pad']); g.a.do({ do: 'answer', step: target.step, port: 'pick', ids: [target.cards!.find(c => c.ok && c.front.name === 'Pad')!.id] }) }
  assert.ok(g.data.table.some(c => c.on === g.card('Pad', 0)!.id && g.data.prints[c.print].name === 'Prize Energy'), 'the card is attached')
  assert.ok(!g.a.hand().some(c => c.front.name === 'Prize Energy'))
  assert.equal(g.data.table.filter(c => c.on === g.card('Pad', 0)!.id && g.data.prints[c.print].name === 'Prize Energy').length, 1)
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const aq = g.q(g.a)!; if (aq?.choices.some(c => c.port === 'attack')) g.a.do({ do: 'answer', step: aq.step, port: 'attack', value: aq.choices.find(c => c.port === 'attack')!.value })
  assert.equal(g.harm('Foe', 1), 10, 'it provides [C] Energy for the attack')
})

test('a face-up Prize card or one taken another way does not offer the attachment, and declining leaves it in hand', t => {
  const h = duel(t, CARDS, ['Pad'], ['Foe'], {}, [])
  h.room.game.add(0, [{ plugin: 'pokemon', name: 'Prize Energy', set: '', faces: ['x'], fields: CARDS['Prize Energy'] }], 'Prizes', 'x')
  h.data.seats[0].piles.Prizes[0].up = true
  h.a.do({ do: 'transfer', from: 'Prizes', to: 'hand', pick: 'top', at: 'top', up: true, n: 1 })
  const c1 = h.a.hand().find(c => c.front.name === 'Prize Energy')!; h.a.do({ do: 'ability', id: c1.id })
  assert.ok(!h.q(h.a)?.choices.some(q => q.port === 'power'), 'not when it lay face up')

  const d = duel(t, CARDS, ['Pad'], ['Foe'], {}, ['Prize Energy'])
  d.room.game.add(0, [{ plugin: 'pokemon', name: 'Prize Energy', set: '', faces: ['x'], fields: CARDS['Prize Energy'] }], 'Prizes', 'x')
  d.a.do({ do: 'transfer', from: 'Prizes', to: 'hand', pick: 'top', at: 'top', up: false, n: 1 })
  const other = d.a.hand().filter(c => c.front.name === 'Prize Energy').at(-1)!
  d.a.do({ do: 'ability', id: other.id }); const q = d.q(d.a)!; const no = q.choices.find(c => c.port === 'no')!; assert.ok(no)
  d.a.do({ do: 'answer', step: q.step, port: 'no', ...(no.value === undefined ? {} : { value: no.value }) })
  assert.ok(d.a.hand().some(c => c.front.name === 'Prize Energy'), 'declining leaves it in hand')
  assert.equal(d.data.table.filter(c => c.on === d.card('Pad', 0)!.id).length, 0)
})
