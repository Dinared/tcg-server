import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { ACTIVE, BENCH, table } from '../course.ts'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const tool = (Text = 'It sits here.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const FOUR = 'Once per game during your turn, combine 4 different Whole V-UNION from your discard pile and put them onto your Bench.'

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }), Base: mon(),
  A1: mon(), A2: mon(), A3: mon(), A4: mon(), Heavy: mon(undefined, { 'Retreat Cost': '3' }),
  Grow: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  'Double Colorless Energy': { Stage: 'Energy - Special', Text: 'This card provides 2 [C] Energy.' },
  'Darkness Energy': { Stage: 'Energy' },
  // Trainer texts
  Dev: item("Devolve 1 of your evolved Pokemon and put the highest stage Evolution card on it into your hand. (That Pokemon can't evolve this turn.)"),
  Finder: item('Discard 2 cards from your hand. Then, put a Trainer card from your discard pile into your hand.'),
  Draw1: item('Draw a card.'),
  Boom: item('Put 6 damage counters on 1 of your Pokemon. Then, draw 2 cards.'),
  Even: supporter('Each player shuffles their hand into their deck. Then, draw 6 cards. Your opponent draws 3 cards.'),
  'search-any': item('Search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'search-basic': item('Search your deck for a Basic Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'Mysterious Treasure': item('Discard a card from your hand. If you do, search your deck for a [P] or [N] Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'Search V': item('Search your deck for a Pokemon V, reveal it, and put it into your hand. Then, shuffle your deck.'),
  // Hilda (WHT) and Grimsley's Move (PFL) wording
  Hilda: supporter('Search your deck for an Evolution Pokemon and an Energy card, reveal them, and put them into your hand. Then, shuffle your deck. | You may play only 1 Supporter card during your turn.'),
  Grim: supporter("Look at the top 7 cards of your deck and put a [D] Pokemon you find there onto your Bench. Shuffle the other cards and put them on the bottom of your deck. You can't use this card during your first turn. | You may play only 1 Supporter card during your turn."),
  // Tools and Stadiums
  Band: tool('The Pokemon this card is attached to gets +50 HP.'),
  RockA: stadium("Once during each player's turn, that player may discard a [R] Energy from their hand. If they do, they draw 3 cards."),
  RockB: stadium("Once during each player's turn, that player may discard a [W] Energy from their hand. If they do, they draw 2 cards."),
  RockC: stadium("Once during each player's turn, that player may discard a [G] Energy from their hand. If they do, they draw 1 card."),
  'RockA (2)': stadium("Once during each player's turn, that player may discard a [R] Energy from their hand. If they do, they draw 2 cards."),
  // Pokemon
  Frail: mon('[C] Tap: 10 damage.', { HP: '60', Type: 'Water' }),
  Hoopa: mon('[C] Hyperspace: Discard 2 Energy attached to this Pokemon. This attack does 100 damage to 1 of your opponent\'s Pokemon.', { 'Retreat Cost': '2' }),
  Mega: mon(undefined, { Stage: 'Mega - Plain', HP: '220' }),
  BreakBase: mon(undefined, { Stage: 'Break - Base', HP: '130' }),
  Dark1: mon(undefined, { Stage: 'Stage 1 - Other', Type: 'Darkness' }),
  Dark2: mon(undefined, { Stage: 'Stage 2 - Dark1', Type: 'Darkness' }),
  Psych: mon(undefined, { Type: 'Psychic' }),
  VCard: mon(undefined, { Stage: 'Basic (V)', HP: '200' }),
  MaxCard: mon(undefined, { Stage: 'VMAX', HP: '300' }),
  StarCard: mon(undefined, { Stage: 'VSTAR', HP: '270' }),
  UnionCard: mon(undefined, { Stage: 'V-UNION', HP: '150' }),
  VUnionA: mon(undefined, { Stage: 'V-UNION', HP: '310', Type: 'Psychic', 'Retreat Cost': '3' }),
  VUnionB: mon(undefined, { Stage: 'V-UNION', HP: '310', Type: 'Water', 'Retreat Cost': '3' }),
  VUnionNoHp: mon(undefined, { Stage: 'V-UNION', Type: 'Psychic', 'Retreat Cost': '3', HP: '' }),
  ...Object.fromEntries([1, 2, 3, 4, 5].map(n => [`Whole V-UNION (ABC-${n})`, mon(`${FOUR} | [C] Tap: 50 damage.`, { Stage: 'V-UNION' })])),
  StarBase: mon(undefined, { Stage: 'Basic (V)', HP: '200' }),
  StarVSTAR: mon("Ability: Starbirth. During your turn, you may draw a card. (You can't use more than 1 VSTAR Power in a game.) | [C] Star Attack: 100 damage. (You can't use more than 1 VSTAR Power in a game.)", { Stage: 'VSTAR - StarBase', HP: '270' }),
  StarBase2: mon(undefined, { Stage: 'Basic (V)', HP: '200' }),
  StarVSTAR2: mon("Ability: Starbirth. During your turn, you may draw a card. (You can't use more than 1 VSTAR Power in a game.) | [C] Star Attack: 100 damage. (You can't use more than 1 VSTAR Power in a game.)", { Stage: 'VSTAR - StarBase2', HP: '270' }),
  'Umbreon-GX': mon('[D] Strafe: 30 damage. You may switch this Pokemon with 1 of your Benched Pokemon. | [D][C] Dark Call GX: Discard 2 Energy from your opponent\'s Pokemon. (You can\'t use more than 1 GX attack in a game.)', { Type: 'Darkness', HP: '200', 'Retreat Cost': '2' }),
  Pika: mon('[C] Energized Tail: Search your deck for an Energy card, reveal it, and put it into your hand. Then, shuffle your deck. | [L][C] Pika Punch: 30 damage.', { Type: 'Lightning', HP: '70', 'Retreat Cost': '1' }),
}

const viewer = (g: any, seat = 0) => (seat ? g.b : g.a)
const names = (pile: { print: number }[], data: any): string[] => pile.map(c => data.prints[c.print].name)
const notices = (g: any, seat = 0): string[] => viewer(g, seat).got.filter((m: any) => m.t === 'notice').map((m: any) => m.text)
const rawDiscard = (g: any, seat = 0): { id: string; print: number }[] => g.data.seats[seat].piles[g.game.rules.discard!]

/** Answers the open question for a seat with the choice that matches. */
const choose = (g: any, seat: number, match: (choice: any) => boolean) => {
  const v = viewer(g, seat), q = g.q(v)
  assert.ok(q, `seat ${seat} is asked a question`)
  const c = q.choices.find(match)
  assert.ok(c, `the choice is offered: ${q.choices.map((x: any) => x.label).join(', ')}`)
  v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  return q
}

/** Picks the named cards from the open card question for a seat. */
const pickNames = (g: any, seat: number, wanted: string[]) => {
  const v = viewer(g, seat), q = g.q(v)
  assert.ok(q?.cards, `seat ${seat} is asked to pick cards`)
  const ids: string[] = []
  for (const n of wanted) {
    const c = q.cards.find((x: any) => x.ok && x.front.name === n && !ids.includes(x.id))
    assert.ok(c, `${n} can be chosen from ${q.cards.filter((x: any) => x.ok).map((x: any) => x.front.name).join(', ')}`)
    ids.push(c.id)
  }
  v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  return q
}

/** Plays the named card of a seat's hand onto the table. */
const playCard = (g: any, name: string, seat = 0) => g.put(viewer(g, seat), name, 1.32, -0.72, true)

/** Attacks with the named attack of the Active Pokemon, and asserts it was offered. */
const attackWith = (g: any, label: string, seat = 0) => {
  const v = viewer(g, seat)
  v.do({ do: 'attack' })
  const q = g.q(v)
  assert.ok(q, 'the attack question is asked')
  const c = q.choices.find((x: any) => x.port === 'attack' && x.label.startsWith(label))
  assert.ok(c, `${label} is offered among ${q.choices.map((x: any) => x.label).join(', ')}`)
  v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}


// --- modern/661/a -----------------------------------------------------------------------------------------------------
const attachBench: Variant = {
  name: 'rule',
  expected: 'An Energy card from the hand may be attached to a Benched Pokemon; the attachment is a legal choice and the Energy ends up on that Benched Pokemon.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Next'], ['Zed'], { hand: ['Fire Energy'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed'] })
    const energy = g.a.hand().find(c => c.front.name === 'Fire Energy')!
    const bench = g.card('Next')!
    assert.equal(g.slot('Plain'), 'active')
    assert.equal(g.slot('Next'), 'bench')
    const ways = g.game.availability(0).options[energy.id].play
    assert.ok(ways.some(w => w.label === 'Attach to Next'), 'the Benched Pokemon is offered as an attachment target')
    g.a.do({ do: 'attach', ids: [energy.id], to: bench.id })
    assert.deepEqual(notices(g), [])
    assert.equal(g.a.hand().length, 0)
    assert.deepEqual(names(g.data.table.filter(c => c.on === bench.id), g.data), ['Fire Energy'])
  },
}

// --- modern/662/a -----------------------------------------------------------------------------------------------------
const oneEnergyPerTurn: Variant = {
  name: 'rule',
  expected: 'After a Special Energy card is attached for the turn, attempting to attach another Energy card from the hand is refused and changes nothing; attaching is allowed again next turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Double Colorless Energy', 'Fire Energy'], deck: ['Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed', 'Zed'] })
    const active = g.card('Plain')!
    const dce = g.a.hand().find(c => c.front.name === 'Double Colorless Energy')!
    const fireEnergy = g.a.hand().find(c => c.front.name === 'Fire Energy')!
    g.a.do({ do: 'attach', ids: [dce.id], to: active.id })
    assert.deepEqual(names(g.data.table.filter(c => c.on === active.id), g.data), ['Double Colorless Energy'])
    const before = notices(g).length
    g.a.do({ do: 'attach', ids: [fireEnergy.id], to: active.id })
    const refused = notices(g).slice(before)
    assert.equal(refused.length, 1)
    assert.match(refused[0], /You have played an Energy this turn already/)
    assert.deepEqual(names(g.data.table.filter(c => c.on === active.id), g.data), ['Double Colorless Energy'])
    assert.ok(g.a.hand().some(c => c.id === fireEnergy.id))
    // Control: on the next turn another Energy card can be attached.
    g.pass()
    assert.equal(g.data.turn.seat, 1)
    g.pass()
    assert.equal(g.data.turn.seat, 0)
    g.a.do({ do: 'attach', ids: [fireEnergy.id], to: active.id })
    assert.deepEqual(names(g.data.table.filter(c => c.on === active.id), g.data).toSorted(), ['Double Colorless Energy', 'Fire Energy'])
    assert.ok(!g.a.hand().some(c => c.id === fireEnergy.id))
  },
}

// --- modern/833/a -----------------------------------------------------------------------------------------------------
const dceRetreat: Variant = {
  name: 'retreat',
  expected: 'Paying a Retreat Cost of 2 may discard both Double Colorless Energy cards attached (choosing one Energy from each); the Pokemon retreats and both cards go to the discard pile.',
  run: t => {
    const g = driven(CARDS)(t, ['Hoopa', 'Next'], ['Zed'], { a: ['Double Colorless Energy', 'Double Colorless Energy'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    g.away()
    choose(g, 0, c => c.port === 'yes')
    const q = g.q(g.a)!
    assert.ok(q.cards, 'which Energy to discard for the Retreat Cost is asked')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Double Colorless Energy', 'Double Colorless Energy'])
    pickNames(g, 0, ['Double Colorless Energy', 'Double Colorless Energy'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.slot('Hoopa'), 'bench')
    assert.equal(g.slot('Next'), 'active')
    assert.deepEqual(g.pile('Discard').toSorted(), ['Double Colorless Energy', 'Double Colorless Energy'])
    assert.equal(g.on('Hoopa').filter(n => n === 'Double Colorless Energy').length, 0)
  },
}

const dceAttack: Variant = {
  name: 'attack',
  expected: 'An attack that discards 2 Energy attached to the attacker may discard both Double Colorless Energy cards attached (choosing one Energy from each); both go to the discard pile and the attack does its damage.',
  run: t => {
    const g = driven(CARDS)(t, ['Hoopa'], ['Zed'], { a: ['Double Colorless Energy', 'Double Colorless Energy'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    attackWith(g, 'Hyperspace')
    const q = g.q(g.a)!
    assert.ok(q?.cards, 'which Energy to discard for the attack is asked')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Double Colorless Energy', 'Double Colorless Energy'])
    pickNames(g, 0, ['Double Colorless Energy', 'Double Colorless Energy'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.harm('Zed'), 100)
    assert.deepEqual(g.pile('Discard').toSorted(), ['Double Colorless Energy', 'Double Colorless Energy'])
    assert.equal(g.on('Hoopa').length, 0)
  },
}

const dceOpponent: Variant = {
  name: 'opponent',
  expected: 'An attack that discards 2 Energy from the opponent\'s Pokemon (Dark Call GX) may discard both Double Colorless Energy cards attached to the opponent\'s Active Pokemon (choosing one Energy from each); both go to the opponent\'s discard pile.',
  run: t => {
    const g = driven(CARDS)(t, ['Umbreon-GX'], ['Zed'], { a: ['Darkness Energy', 'Double Colorless Energy'], b: ['Double Colorless Energy', 'Double Colorless Energy'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    attackWith(g, 'Dark Call')
    const q = g.q(g.a)!
    assert.ok(q?.cards, 'which Energy to discard from the opponent\'s Pokemon is asked')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Double Colorless Energy', 'Double Colorless Energy'], 'both Double Colorless Energy on the opponent\'s Pokemon are offered')
    pickNames(g, 0, ['Double Colorless Energy', 'Double Colorless Energy'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.deepEqual(g.pile('Discard', 1).toSorted(), ['Double Colorless Energy', 'Double Colorless Energy'], 'both go to the opponent\'s discard pile')
    assert.equal(g.on('Zed', 1).length, 0, 'no Energy is left on the opponent\'s Pokemon')
    assert.deepEqual(g.on('Umbreon-GX').toSorted(), ['Darkness Energy', 'Double Colorless Energy'], 'the attacking Pokemon keeps its own Energy')
  },
}

// --- modern/792/a -----------------------------------------------------------------------------------------------------
const megaDevolve: Variant = {
  name: 'rule',
  expected: 'Devolution Spray can devolve a Mega Evolution Pokemon: the Mega card goes back to the hand while the underlying Pokemon and its attached Energy stay in play.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Mega', 'Dev'], a: ['Fire Energy'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const plain = g.card('Plain')!
    const megaId = g.a.hand().find(c => c.front.name === 'Mega')!.id
    g.a.do({ do: 'evolve', id: megaId, on: plain.id })
    assert.equal(g.slot('Mega'), 'active')
    assert.ok(g.data.table.some(c => c.id === plain.id && (c as any).under && c.on === megaId))
    playCard(g, 'Dev')
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(g.a.hand().some(c => c.front.name === 'Mega'), 'the Mega Evolution card is put into the hand')
    assert.ok(!g.data.table.some(c => c.id === megaId), 'the Mega card has left play')
    assert.equal(g.slot('Plain'), 'active', 'the underlying Pokemon stays in play')
    assert.deepEqual(g.on('Plain'), ['Fire Energy'], 'the attached Energy stays attached to the underlying Pokemon')
    assert.deepEqual(g.pile('Discard'), ['Dev'])
  },
}

// --- modern/795/a -----------------------------------------------------------------------------------------------------
const breakBenchEvolve: Variant = {
  name: 'rule',
  expected: 'A BREAK Evolution card can be put onto a Benched Pokemon that it evolves from, following the normal evolution rules.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Base'], ['Zed'], { hand: ['BreakBase'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const base = g.card('Base')!
    const breakId = g.a.hand().find(c => c.front.name === 'BreakBase')!.id
    g.a.do({ do: 'evolve', id: breakId, on: base.id })
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.slot('BreakBase'), 'bench')
    assert.equal(g.slot('Base'), 'bench')
    assert.ok(g.data.table.some(c => c.id === base.id && (c as any).under && c.on === breakId), 'the Basic card is under the BREAK card')
    assert.equal(g.a.hand().length, 0)
  },
}

// --- modern/873/a -----------------------------------------------------------------------------------------------------
const mulliganWait: Variant = {
  name: 'rule',
  expected: 'A player whose opponent mulligans is not asked to draw extra cards until the mulliganing player finally draws and places a Basic Pokemon; then they may draw 1 card for each extra mulligan.',
  run: t => {
    let done = false
    for (let attempt = 0; attempt < 120 && !done; attempt++) {
      const g = table(t, 'pokemon', ['Draw', 'Play'])
      const [a, b] = g.all
      g.load(a, { Basic: 60 }); g.load(b, { Card: 59, Basic: 1 })
      const data = g.room.game.data
      if (!data.setup) continue
      g.answer(g.all[data.setup.winner!])
      if (g.last(b)?.question?.title !== 'No Basic Pokémon') continue
      let mulligans = 0, placedA = false, placedB = false, askedEarly = false, extra: any = null
      for (let n = 0; n < 200 && data.setup; n++) {
        const qa = g.last(a)?.question, qb = g.last(b)?.question
        if (qa?.title === 'Extra cards') { extra = qa; break }
        if (qa?.title === 'Put down your Pokémon' && !placedA) { g.put(a, 'Basic', ...ACTIVE, true); g.answer(a); placedA = true; continue }
        if (qb?.title === 'No Basic Pokémon') {
          if (qa?.title === 'Extra cards') askedEarly = true
          const c = qb.choices.find((x: any) => x.port === 'redraw')!
          b.do({ do: 'answer', step: qb.step, port: c.port })
          mulligans++
          continue
        }
        if (qb?.title === 'Put down your Pokémon' && !placedB) {
          if (g.last(a)?.question?.title === 'Extra cards') askedEarly = true
          g.put(b, 'Basic', ...ACTIVE, true); g.answer(b); placedB = true; continue
        }
        const benchQ = qa?.title === 'More for your Bench?' ? qa : qb?.title === 'More for your Bench?' ? qb : null
        if (benchQ) {
          const v = qa?.title === 'More for your Bench?' ? a : b
          v.do({ do: 'answer', step: benchQ.step, port: benchQ.choices[0].port })
          continue
        }
        assert.fail(`unexpected question: Ann ${qa?.title}, Bob ${qb?.title}`)
      }
      if (!extra) continue
      // Bob had to mulligan, eventually drew a Basic and placed it; only then was Ann offered extra cards.
      assert.equal(askedEarly, false, 'Ann is not asked to draw for mulligans before Bob finally places a Basic Pokemon')
      assert.ok(mulligans >= 1)
      assert.equal(data.setup.seats[1].redrawn, mulligans)
      const values = extra.choices.map((c: any) => c.value).sort((x: number, y: number) => x - y)
      assert.deepEqual(values, Array.from({ length: mulligans + 1 }, (_, i) => i), `choices of how many extra cards to draw: ${extra.choices.map((c: any) => c.label).join(', ')}`)
      assert.ok(extra.choices.some((c: any) => c.label === 'None'), 'drawing extra cards is optional')
      const before = a.hand().length
      const deckBefore = data.seats[0].piles[g.room.game.rules.deck!].length
      const c = extra.choices.find((x: any) => x.value === mulligans)!
      a.do({ do: 'answer', step: extra.step, port: c.port, value: c.value })
      assert.equal(a.hand().length, before + Math.min(mulligans, deckBefore), 'Ann draws one card for each extra mulligan, up to the cards left in her deck')
      done = true
    }
    assert.ok(done, 'found a deal where Bob mulligans and later draws a Basic Pokemon')
  },
}

// --- modern/918/a -----------------------------------------------------------------------------------------------------
const trainerBeforeKO: Variant = {
  name: 'rule',
  expected: 'A Trainer card finishes all its actions before the game checks for a Knocked Out Pokemon: after the damage step Knocks Out a Pokemon, the rest of the Trainer is still completed and the Trainer is discarded before the Knock Out is handled.',
  run: t => {
    const g = driven(CARDS)(t, ['Frail', 'Plain'], ['Zed'], { hand: ['Boom'], deck: ['Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'], prizes: ['Zed', 'Zed'] })
    g.game.add(1, Array.from({ length: 3 }, () => ({ plugin: 'pokemon', name: 'Zed', set: '', faces: ['x'], fields: CARDS.Zed })), 'Prizes', 'x')
    playCard(g, 'Boom')
    const q1 = g.q(g.a)!
    assert.equal(q1.title, 'Boom')
    pickNames(g, 0, ['Frail'])
    const q2 = g.q(g.a)!
    assert.equal(q2.title, 'Frail')
    assert.deepEqual(q2.choices.map(c => c.port), ['out', 'stays'])
    // The whole Trainer has completed before the Knock Out is checked:
    assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Frail').length, 1, 'the Knocked Out threshold Pokemon is still on the table at the Knock Out question')
    assert.equal(g.a.hand().length, 2, 'the second action of the Trainer (draw 2 cards) has already happened')
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Zed', 'Zed'])
    assert.deepEqual(g.pile('Discard'), ['Boom'], 'the Trainer itself has gone to the discard pile before the Knock Out is checked')
    assert.equal(g.pile('Prizes', 1).length, 3)
    assert.equal(g.b.hand().length, 0)
    choose(g, 0, c => c.port === 'out')
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(!g.data.table.some(c => g.data.prints[c.print].name === 'Frail'), 'the Pokemon is Knocked Out afterwards')
    assert.deepEqual(g.pile('Discard').toSorted(), ['Boom', 'Frail'])
    assert.equal(g.slot('Plain'), 'active')
    assert.equal(g.pile('Prizes', 1).length, 2, 'Bob takes a Prize card for the Knock Out')
    assert.equal(g.b.hand().length, 1)
  },
}

// --- modern/919/a -----------------------------------------------------------------------------------------------------
const trainerOrder: Variant = {
  name: 'rule',
  expected: 'A Trainer card pays its cost, resolves its effect, and only then goes to the discard pile, so it cannot bring itself back from the discard pile with its own effect.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Finder', 'Zed', 'Wet', 'Plain'], discard: ['Draw1', 'Draw1'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const finder = g.a.hand().find(c => c.front.name === 'Finder')!
    playCard(g, 'Finder')
    const q1 = g.q(g.a)!
    assert.equal(q1.title, 'Finder')
    assert.deepEqual([q1.least, q1.most], [2, 2], 'the cost discards 2 cards from the hand')
    assert.deepEqual(q1.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Plain', 'Wet', 'Zed'])
    pickNames(g, 0, ['Plain', 'Zed'])
    const q2 = g.q(g.a)!
    assert.equal(q2.title, 'Finder')
    assert.deepEqual(q2.cards!.map(c => c.front.name).toSorted(), ['Draw1', 'Draw1'], 'only the other Trainer cards in the discard pile can be chosen')
    assert.ok(!q2.cards!.some(c => c.id === finder.id || c.front.name === 'Finder'), 'the Trainer being played is not in the discard pile during its own effect')
    pickNames(g, 0, ['Draw1'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(g.a.hand().some(c => c.front.name === 'Draw1'))
    assert.ok(g.a.hand().some(c => c.front.name === 'Wet'))
    assert.ok(rawDiscard(g, 0).some(c => c.id === finder.id), 'after resolving, the Trainer goes to the discard pile')
    assert.deepEqual(g.pile('Discard').toSorted(), ['Draw1', 'Finder', 'Plain', 'Zed'])
  },
}

// --- modern/920/a -----------------------------------------------------------------------------------------------------
const manyTrainers: Variant = {
  name: 'rule',
  expected: 'More than one Trainer card can be played during the same turn: three Item cards are all played, resolve and are discarded one after another.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Draw1', 'Draw1', 'Draw1'], deck: ['Zed', 'Zed', 'Zed', 'Zed', 'Zed'], bobsDeck: ['Zed'] })
    for (let i = 0; i < 3; i++) playCard(g, 'Draw1')
    assert.deepEqual(notices(g), [])
    assert.deepEqual(g.pile('Discard'), ['Draw1', 'Draw1', 'Draw1'], 'all three Item cards were played and discarded')
    assert.equal(g.pile('Deck').length, 2, 'each one drew a card')
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Zed', 'Zed', 'Zed'])
  },
}

// --- modern/926/a -----------------------------------------------------------------------------------------------------
/** A fresh room where Bob played RockA on his turn, so it is already in play at the start of Ann's turn. */
function withStadiumInPlay(t: TestContext, annHand: string[]) {
  const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: annHand, deck: Array(10).fill('Zed'), bobsDeck: Array(4).fill('Zed') })
  g.game.add(1, [{ plugin: 'pokemon', name: 'RockA', set: '', faces: ['x'], fields: CARDS.RockA }], 'hand', 'x')
  g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.data.turn.seat, 1)
  const played = g.data.seats[1].piles.hand.find(c => g.data.prints[c.print].name === 'RockA')!
  g.b.do({ do: 'pile', ids: [played.id], zone: '*Stadium', at: 'top' })
  assert.deepEqual(g.data.shared['*Stadium'].map(c => g.data.prints[c.print].name), ['RockA'])
  g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.data.turn.seat, 0)
  return g
}

const stadiumDifferent: Variant = {
  name: 'differentName',
  expected: 'A Stadium already in play can be used, then replaced by a Stadium with a different name from the hand, and the new Stadium can still be used during the same turn. Only one Stadium card can be played per turn: after the new Stadium was played, a third Stadium with another name is refused and stays in hand.',
  run: t => {
    const g = withStadiumInPlay(t, ['RockB', 'RockC', 'Fire Energy', 'Water Energy'])
    const rules = g.game.rules
    const handBefore = g.a.hand().length, deckBefore = g.pile('Deck').length
    // Use the Stadium already in play.
    const sid = g.data.shared['*Stadium'][0].id
    g.a.do({ do: 'ability', id: sid })
    choose(g, 0, c => c.port === 'power')
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.a.hand().length, handBefore - 1 + 3, 'RockA drew 3 cards')
    assert.equal(g.pile('Deck').length, deckBefore - 3)
    assert.ok(g.pile('Discard').includes('Fire Energy'))
    // Play a different Stadium from hand, replacing the old one.
    const rb = g.a.hand().find(c => c.front.name === 'RockB')!
    g.a.do({ do: 'pile', ids: [rb.id], zone: '*Stadium', at: 'top', old: rules.discard! })
    assert.deepEqual(g.data.shared['*Stadium'].map(c => g.data.prints[c.print].name), ['RockB'])
    assert.ok(!g.a.hand().some(c => c.id === rb.id))
    assert.ok(g.pile('Discard', 0).includes('RockA') || g.pile('Discard', 1).includes('RockA'), 'the old Stadium is discarded')
    // Use the new Stadium during the same turn.
    const sid2 = g.data.shared['*Stadium'][0].id
    const handBeforeB = g.a.hand().length, deckBeforeB = g.pile('Deck').length
    g.a.do({ do: 'ability', id: sid2 })
    choose(g, 0, c => c.port === 'power')
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.a.hand().length, handBeforeB - 1 + 2, 'RockB drew 2 cards in the same turn')
    assert.equal(g.pile('Deck').length, deckBeforeB - 2)
    assert.ok(g.pile('Discard').includes('Water Energy'))
    // A second Stadium card this turn, with yet another name, is refused.
    const rc = g.a.hand().find(c => c.front.name === 'RockC')!
    const before = notices(g).length
    g.a.do({ do: 'pile', ids: [rc.id], zone: '*Stadium', at: 'top', old: rules.discard! })
    const refused = notices(g).slice(before)
    assert.equal(refused.length, 1, 'the second Stadium is refused with a message')
    assert.match(refused[0], /You have played a Stadium this turn already/)
    assert.deepEqual(g.data.shared['*Stadium'].map(c => g.data.prints[c.print].name), ['RockB'], 'RockB stays in play')
    assert.ok(g.a.hand().some(c => c.id === rc.id), 'the second Stadium stays in the hand')
  },
}

const stadiumSame: Variant = {
  name: 'sameName',
  expected: 'A Stadium card with the same name as the one already in play cannot be played even after using the old one; it stays in the hand and the old Stadium stays in play.',
  run: t => {
    const g = withStadiumInPlay(t, ['RockA (2)', 'Fire Energy'])
    const rules = g.game.rules
    // Use the effect of the Stadium in play first.
    const sid = g.data.shared['*Stadium'][0].id
    const handBefore = g.a.hand().length
    g.a.do({ do: 'ability', id: sid })
    choose(g, 0, c => c.port === 'power')
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.a.hand().length, handBefore - 1 + 3, 'RockA drew 3 cards')
    assert.ok(g.pile('Discard').includes('Fire Energy'), 'the Energy was discarded for the effect')
    // Then the same-name Stadium from the hand is refused.
    const duplicate = g.a.hand().find(c => c.front.name === 'RockA (2)')!
    const before = notices(g).length
    g.a.do({ do: 'pile', ids: [duplicate.id], zone: '*Stadium', at: 'top', old: rules.discard! })
    const refused = notices(g).slice(before)
    assert.equal(refused.length, 1)
    assert.match(refused[0], /RockA is in play already/)
    assert.deepEqual(g.data.shared['*Stadium'].map(c => g.data.prints[c.print].name), ['RockA'])
    assert.ok(g.a.hand().some(c => c.id === duplicate.id), 'the card stays in the hand')
    assert.deepEqual(g.pile('Discard'), ['Fire Energy'], 'only the Energy for the effect is in the discard pile')
  },
}

// --- modern/927/a -----------------------------------------------------------------------------------------------------
const toolStaysEvolved: Variant = {
  name: 'rule',
  expected: 'A Pokemon Tool stays attached to the Pokemon when that Pokemon evolves.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Band', 'Grow'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const plain = g.card('Plain')!
    const band = g.a.hand().find(c => c.front.name === 'Band')!
    g.a.do({ do: 'attach', ids: [band.id], to: plain.id })
    assert.ok(g.data.table.some(c => c.id === band.id && c.on === plain.id))
    const grow = g.a.hand().find(c => c.front.name === 'Grow')!
    g.a.do({ do: 'evolve', id: grow.id, on: plain.id })
    assert.equal(g.slot('Grow'), 'active')
    assert.ok(g.data.table.some(c => c.id === band.id && c.on === grow.id), 'the Tool is still attached to the evolved Pokemon')
    assert.ok(g.data.table.some(c => c.id === plain.id && (c as any).under && c.on === grow.id), 'the Basic card is under it')
    assert.deepEqual(g.pile('Discard'), [])
  },
}

// --- modern/931/a -----------------------------------------------------------------------------------------------------
const shuffleTrainerStaysOut: Variant = {
  name: 'rule',
  expected: 'A Trainer that shuffles your hand into your deck does not shuffle itself back into the deck: the played card goes to the discard pile.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Even', 'Zed', 'Wet'], deck: Array(5).fill('Next'), bobsDeck: Array(4).fill('Next') })
    const even = g.a.hand().find(c => c.front.name === 'Even')!
    playCard(g, 'Even')
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(rawDiscard(g, 0).some(c => c.id === even.id), 'the played Supporter is in the discard pile')
    assert.equal(g.pile('Discard')[0], 'Even')
    assert.ok(!g.a.hand().some(c => c.id === even.id), 'the played card is not back in the hand')
    assert.ok(!g.data.seats[0].piles[g.game.rules.deck!].some(c => c.id === even.id), 'the played card is not shuffled into the deck')
    assert.equal(g.a.hand().length, 6, 'Ann shuffled her remaining hand into the deck and drew 6 cards')
    assert.equal(g.pile('Deck').length, 1, '2 old hand cards + 5 deck cards - 6 drawn')
    assert.equal(g.b.hand().length, 3, 'Bob drew 3 cards')
    assert.equal(g.pile('Deck', 1).length, 1)
  },
}

// --- modern/1615/a ---------------------------------------------------------------------------------------------------
const searchAnyVUnion: Variant = {
  name: 'rule',
  expected: 'An effect that searches the deck for "a Pokemon" can find a Pokemon V-UNION card and put it into the hand.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['search-any'], deck: ['VUnionA', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    playCard(g, 'search-any')
    const q = g.q(g.a)!
    assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['VUnionA', 'Zed'], 'the V-UNION piece is a Pokemon that can be searched')
    pickNames(g, 0, ['VUnionA'])
    assert.ok(g.a.hand().some(c => c.front.name === 'VUnionA'))
    assert.deepEqual(g.pile('Deck'), ['Zed'])
  },
}

// --- modern/1616/a ---------------------------------------------------------------------------------------------------
const searchBasicExcludesVUnion: Variant = {
  name: 'rule',
  expected: 'An effect that searches the deck for a Basic Pokemon cannot find a Pokemon V-UNION card, because its Stage is V-UNION, not Basic.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['search-basic'], deck: ['VUnionA', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    playCard(g, 'search-basic')
    const q = g.q(g.a)!
    assert.ok(q.cards!.some(c => c.front.name === 'VUnionA' && !c.ok), 'the V-UNION piece is shown but cannot be chosen')
    assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name), ['Zed'])
    pickNames(g, 0, ['Zed'])
    assert.ok(!g.a.hand().some(c => c.front.name === 'VUnionA'))
    assert.deepEqual(g.pile('Deck'), ['VUnionA'])
  },
}

// --- modern/1617/a ---------------------------------------------------------------------------------------------------
const mysteriousTreasureVUnion: Variant = {
  name: 'rule',
  expected: 'Mysterious Treasure can search a Mewtwo V-UNION card (a Psychic Pokemon even outside play) and put it into the hand.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Mysterious Treasure', 'Wet'], deck: ['VUnionA', 'VUnionB', 'Psych', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    playCard(g, 'Mysterious Treasure')
    const q = g.q(g.a)!
    assert.ok(q.cards, 'the search question is asked')
    assert.ok(q.cards.some(c => c.ok && c.front.name === 'VUnionA'), 'the Psychic V-UNION piece can be chosen')
    assert.ok(!q.cards.some(c => c.ok && c.front.name === 'VUnionB'), 'a Water V-UNION piece cannot')
    assert.ok(!q.cards.some(c => c.ok && c.front.name === 'Zed'))
    pickNames(g, 0, ['VUnionA'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(g.a.hand().some(c => c.front.name === 'VUnionA'))
    assert.ok(g.pile('Discard').includes('Mysterious Treasure'))
    assert.ok(g.pile('Discard').includes('Wet'))
  },
}

// --- modern/1667/a ---------------------------------------------------------------------------------------------------
const pokemonVKinds: Variant = {
  name: 'rule',
  expected: 'Pokemon V includes Pokemon V, Pokemon VMAX, Pokemon VSTAR and Pokemon V-UNION: a search for a Pokemon V can find all four kinds and not a plain Pokemon.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Search V'], deck: ['VCard', 'MaxCard', 'StarCard', 'UnionCard', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    playCard(g, 'Search V')
    const q = g.q(g.a)!
    assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['MaxCard', 'StarCard', 'UnionCard', 'VCard'])
    assert.ok(q.cards!.some(c => c.front.name === 'Zed' && !c.ok))
    pickNames(g, 0, ['UnionCard'])
    assert.ok(g.a.hand().some(c => c.front.name === 'UnionCard'))
  },
}

// --- modern/1668/a ---------------------------------------------------------------------------------------------------
const vstarAbilityThenAttack: Variant = {
  name: 'abilityThenAttack',
  expected: 'After using a VSTAR Ability, the VSTAR marker is set and no VSTAR attack from that Pokemon can be used for the rest of the game.',
  run: t => {
    const g = driven(CARDS)(t, ['StarBase'], ['Zed'], { hand: ['StarVSTAR'], a: ['Fire Energy'], deck: ['Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'StarVSTAR')!.id, on: g.card('StarBase')!.id })
    const star = g.card('StarVSTAR')!
    assert.ok((g.game.availability(0).options[star.id]?.activate ?? []).length > 0, 'the VSTAR Ability is available before the VSTAR Power is used')
    g.a.do({ do: 'ability', id: star.id })
    choose(g, 0, c => c.port === 'power')
    assert.equal(g.q(g.a) ?? null, null)
    assert.deepEqual(g.data.done, ['0 vstar'], 'the VSTAR marker is flipped over')
    assert.ok(g.a.hand().some(c => c.front.name === 'Zed'), 'the VSTAR Ability resolved')
    assert.deepEqual(g.game.availability(0).options[star.id]?.attack ?? [], [], 'no VSTAR attack is offered')
    const before = notices(g).length
    g.a.do({ do: 'attack' })
    assert.equal(g.q(g.a) ?? null, null, 'no attack question is asked')
    assert.equal(g.harm('Zed'), 0)
    const refusal = notices(g).slice(before)
    assert.ok(refusal.length >= 1, 'the attack is refused with a message')
    assert.match(refusal.join(' '), /no attack it can use now/)
  },
}

const vstarAttackThenAbility: Variant = {
  name: 'attackThenAbility',
  expected: 'After using a VSTAR attack, the VSTAR marker is set and no VSTAR Ability from that Pokemon can be used for the rest of the game, even on a later turn.',
  run: t => {
    const g = driven(CARDS)(t, ['StarBase'], ['Zed'], { hand: ['StarVSTAR'], a: ['Fire Energy'], deck: ['Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed', 'Zed'] })
    g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'StarVSTAR')!.id, on: g.card('StarBase')!.id })
    const star = g.card('StarVSTAR')!
    assert.ok((g.game.availability(0).options[star.id]?.activate ?? []).length > 0, 'the VSTAR Ability is available before the VSTAR Power is used')
    attackWith(g, 'Star Attack')
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.harm('Zed'), 100)
    assert.deepEqual(g.data.done, ['0 vstar'], 'the VSTAR marker is flipped over')
    assert.equal(g.data.turn.seat, 1, 'the attack ends Ann\'s turn')
    // Bob passes; Ann's next turn begins.
    g.pass()
    assert.equal(g.data.turn.seat, 0)
    assert.deepEqual(g.game.availability(0).options[star.id]?.activate ?? [], [], 'no VSTAR Ability is offered')
    const before = notices(g).length
    const handBefore = g.a.hand().length
    g.a.do({ do: 'ability', id: star.id })
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.a.hand().length, handBefore, 'the Ability did not resolve')
    const refusal = notices(g).slice(before)
    assert.ok(refusal.length >= 1)
    assert.match(refusal.join(' '), /used a VSTAR Power in this game already/)
  },
}

const vstarOtherPokemon: Variant = {
  name: 'otherPokemon',
  expected: 'The VSTAR Power limit is per player per game: after Ann uses a VSTAR Ability on one Pokemon, a different VSTAR Pokemon of hers can use neither its VSTAR Ability nor its VSTAR attack. Control: before any VSTAR Power is used, the second VSTAR Pokemon\'s Ability resolves.',
  run: t => {
    const g = driven(CARDS)(t, ['StarBase', 'StarBase2'], ['Zed'], { hand: ['StarVSTAR', 'StarVSTAR2'], a: ['Fire Energy'], deck: ['Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed', 'Zed'] })
    g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'StarVSTAR')!.id, on: g.card('StarBase')!.id })
    g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'StarVSTAR2')!.id, on: g.card('StarBase2')!.id })
    const star = g.card('StarVSTAR')!, star2 = g.card('StarVSTAR2')!
    assert.equal(g.slot('StarVSTAR'), 'active')
    assert.equal(g.slot('StarVSTAR2'), 'bench')
    // Control: the bench VSTAR Pokemon can use its VSTAR Ability while no VSTAR Power has been used.
    assert.ok((g.game.availability(0).options[star2.id]?.activate ?? []).length > 0, 'control: the second VSTAR Ability is available before any VSTAR Power is used')
    const handBeforeControl = g.a.hand().length
    g.a.do({ do: 'ability', id: star2.id })
    choose(g, 0, c => c.port === 'power')
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.a.hand().length, handBeforeControl + 1, 'control: the second Pokemon\'s VSTAR Ability drew a card')
    assert.deepEqual(g.data.done, ['0 vstar'], 'the VSTAR marker of the player is flipped over')
    // The other VSTAR Pokemon, the Active one, can use neither its Ability nor its attack.
    assert.deepEqual(g.game.availability(0).options[star.id]?.activate ?? [], [], 'no VSTAR Ability is offered to the other Pokemon')
    const beforeAbility = notices(g).length
    const handBefore = g.a.hand().length
    g.a.do({ do: 'ability', id: star.id })
    assert.equal(g.q(g.a) ?? null, null)
    assert.equal(g.a.hand().length, handBefore, 'the other Pokemon\'s Ability did not resolve')
    const refusal = notices(g).slice(beforeAbility)
    assert.ok(refusal.length >= 1, 'the Ability is refused with a message')
    assert.match(refusal.join(' '), /used a VSTAR Power in this game already/)
    assert.deepEqual(g.game.availability(0).options[star.id]?.attack ?? [], [], 'no VSTAR attack is offered to the other Pokemon')
    const beforeAttack = notices(g).length
    g.a.do({ do: 'attack' })
    assert.equal(g.q(g.a) ?? null, null, 'no attack question is asked')
    assert.equal(g.harm('Zed'), 0, 'no damage is dealt')
    const attackRefusal = notices(g).slice(beforeAttack)
    assert.ok(attackRefusal.length >= 1, 'the attack is refused with a message')
    assert.match(attackRefusal.join(' '), /no attack it can use now/)
  },
}

// --- modern/2204/a ---------------------------------------------------------------------------------------------------
const hildaSpecialEnergy: Variant = {
  name: 'rule',
  expected: 'Hilda can search the deck for an Evolution Pokemon and a Special Energy card, because it does not require the Energy card to be Basic Energy.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Hilda'], deck: ['Grow', 'Double Colorless Energy', 'Zed', 'Water Energy'], bobsDeck: ['Zed', 'Zed'] })
    playCard(g, 'Hilda')
    const q1 = g.q(g.a)!
    assert.deepEqual(q1.cards!.filter(c => c.ok).map(c => c.front.name), ['Grow'], 'the Evolution Pokemon is chosen first')
    pickNames(g, 0, ['Grow'])
    const q2 = g.q(g.a)!
    assert.deepEqual(q2.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Double Colorless Energy', 'Water Energy'], 'both the basic Energy and the Special Energy can be chosen')
    assert.ok(!q2.cards!.some(c => c.ok && c.front.name === 'Zed'))
    pickNames(g, 0, ['Double Colorless Energy'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(g.a.hand().some(c => c.front.name === 'Grow'))
    assert.ok(g.a.hand().some(c => c.front.name === 'Double Colorless Energy'), 'the Special Energy card is in the hand')
  },
}

// --- modern/2258/a ---------------------------------------------------------------------------------------------------
const grimsleyMove = (t: TestContext, deck: string[], picked: string, expectOk: string[]) => {
  const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Grim'], deck, bobsDeck: ['Zed', 'Zed'] })
  playCard(g, 'Grim')
  const q = g.q(g.a)!
  assert.ok(q.cards, 'Grimsley\'s Move looks at the top 7 cards of the deck')
  assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), expectOk.toSorted(), `only the [D] Pokemon can be put onto the Bench`)
  pickNames(g, 0, [picked])
  assert.equal(g.q(g.a) ?? null, null)
  assert.equal(g.slot(picked), 'bench')
  const placed = g.data.table.find(c => g.data.prints[c.print].name === picked)!
  assert.ok(!(placed as any).under && !placed.on, 'the Pokemon is put directly onto the Bench, not onto a Pokemon')
  return g
}

const grimsleyStage1: Variant = {
  name: 'stage1',
  expected: 'Grimsley\'s Move can put a Stage 1 Darkness Pokemon found in the top cards of the deck directly onto the Bench.',
  run: t => {
    grimsleyMove(t, ['Dark1', 'Zed', 'Wet', 'Plain', 'Next', 'Zed', 'Zed'], 'Dark1', ['Dark1'])
  },
}

const grimsleyStage2: Variant = {
  name: 'stage2',
  expected: 'Grimsley\'s Move can put a Stage 2 Darkness Pokemon found in the top cards of the deck directly onto the Bench.',
  run: t => {
    grimsleyMove(t, ['Dark2', 'Zed', 'Wet', 'Plain', 'Next', 'Zed', 'Zed'], 'Dark2', ['Dark2'])
  },
}

// --- modern/2447/a ---------------------------------------------------------------------------------------------------
const energizedTailSpecial: Variant = {
  name: 'rule',
  expected: 'Energized Tail can search the deck for a Special Energy card as well as Basic Energy, because it asks for any Energy card.',
  run: t => {
    const g = driven(CARDS)(t, ['Pika'], ['Zed'], { a: ['Lightning Energy'], deck: ['Double Colorless Energy', 'Zed', 'Water Energy'], bobsDeck: ['Zed', 'Zed'] })
    attackWith(g, 'Energized Tail')
    const q = g.q(g.a)!
    assert.equal(q.title, 'Energized Tail')
    assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Double Colorless Energy', 'Water Energy'])
    assert.ok(!q.cards!.some(c => c.ok && c.front.name === 'Zed'))
    pickNames(g, 0, ['Double Colorless Energy'])
    assert.equal(g.q(g.a) ?? null, null)
    assert.ok(g.a.hand().some(c => c.front.name === 'Double Colorless Energy'), 'the Special Energy card is in the hand')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/661/a', variants: [attachBench] },
  { key: 'modern/662/a', variants: [oneEnergyPerTurn] },
  { key: 'modern/833/a', variants: [dceRetreat, dceAttack, dceOpponent] },
  { key: 'modern/792/a', variants: [megaDevolve] },
  { key: 'modern/795/a', variants: [breakBenchEvolve] },
  { key: 'modern/873/a', variants: [mulliganWait] },
  { key: 'modern/918/a', variants: [trainerBeforeKO] },
  { key: 'modern/919/a', variants: [trainerOrder] },
  { key: 'modern/920/a', variants: [manyTrainers] },
  { key: 'modern/926/a', variants: [stadiumDifferent, stadiumSame] },
  { key: 'modern/927/a', variants: [toolStaysEvolved] },
  { key: 'modern/931/a', variants: [shuffleTrainerStaysOut] },
  { key: 'modern/1615/a', variants: [searchAnyVUnion] },
  { key: 'modern/1616/a', variants: [searchBasicExcludesVUnion] },
  { key: 'modern/1617/a', variants: [mysteriousTreasureVUnion] },
  { key: 'modern/1667/a', variants: [pokemonVKinds] },
  { key: 'modern/1668/a', variants: [vstarAbilityThenAttack, vstarAttackThenAbility, vstarOtherPokemon] },
  { key: 'modern/2204/a', variants: [hildaSpecialEnergy] },
  { key: 'modern/2258/a', variants: [grimsleyStage1, grimsleyStage2] },
  { key: 'modern/2447/a', variants: [energizedTailSpecial] },
]

export default scenarios
