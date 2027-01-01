import assert from 'node:assert/strict'
import { HAND } from '../../shared/zones.ts'
import { driven } from '../driven.ts'
import { buzzapChosenType, energyBurnCounts } from './energy-general.ts'
import type { Scenario, Variant } from './_types.ts'

// Legacy compendium decisions from the BW historical page:
// https://compendium.pokegym.net/compendium-bw.html
//
// All cards are invented with the exact wording that the rulings discuss. The
// scenarios exercise the production text reader and resolution path through a
// fresh room per variant.

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({
  Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '0', Text, ...more,
})
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })

const SWITCH_TEXT = 'Switch 1 of your Active Pokemon with 1 of your Benched Pokemon.'
const LUM_BERRY_TEXT = 'At the end of each turn, if the Pokemon this card is attached to is affected by any Special Conditions, it recovers from all of them, and discard this card.'

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Next: mon(),
  Zed: mon(),
  Other: mon('[C] Tap: 50 damage.', { Type: 'Water' }),

  Switch: item(SWITCH_TEXT),
  'Lum Berry': tool(LUM_BERRY_TEXT),

  'Fire Energy': { Stage: 'Energy' },
  'Water Energy': { Stage: 'Energy' },
  'Double Colorless Energy': { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' },
  'Odd Energy': { Stage: 'Energy - Special', Text: 'This card provides [W] Energy.' },
  'Dual Energy': { Stage: 'Energy - Special', Text: 'This card provides [R][G] Energy.' },

  // Search and discard effects that filter for a typed Energy card.
  FindDeck: item('Search your deck for a [W] Energy card, reveal it, and put it into your hand. Then, shuffle your deck.'),
  FindDiscard: item('Search your discard pile for a [W] Energy card, reveal it, and put it into your hand. Then, shuffle your deck.'),
  FlushHand: item('Discard a [W] Energy card from your hand. If you do, draw 2 cards.'),

  // Special Energy that changes its provided type but stays Special.
  Burn: mon('Poke-Power: Burn. Once during your turn (before your attack), you may turn all Energy attached to this Pokemon into [R] Energy for the rest of the turn. | [R] Tap: 10 damage. | [W] Splash: 20 damage.'),
  DiscardSpecial: item("Choose a Pokemon Tool or Special Energy card attached to a Pokemon in play (both yours and your opponent's) and discard it."),

  // Amount of Energy an Energy card provides.
  Multi: mon('[R][G] Mix: 30 damage. | [C][C] Pair: 10 damage.'),
  'One Of Every Type Energy': { Stage: 'Energy - Special', Text: 'This card provides every type of Energy but provides only 1 Energy at a time.' },
}

/** Plays Switch from Ann's hand and picks the named Benched Pokemon to bring to the Active Spot. */
function playSwitch(g: ReturnType<ReturnType<typeof driven>>, pickName: string) {
  const switchId = g.a.hand().find(c => c.front.name === 'Switch')!.id
  assert.ok(switchId in g.game.playable(0), 'Switch is offered as a legal play')
  g.play('Switch')
  const q = g.q(g.a)
  assert.ok(q?.cards, 'the owner is asked which Benched Pokemon to switch in')
  assert.equal(g.q(g.b) ?? null, null, 'the opponent is not asked')
  const chosen = q.cards.find(c => c.ok && c.front.name === pickName)
  assert.ok(chosen, `${pickName} can be chosen to switch in`)
  g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [chosen.id] })
  assert.equal(g.q(g.a) ?? null, null, 'no further choice is needed')
  return switchId
}

// ---- Switch rulings (bw/170).
const switchUnderCondition: Variant = {
  name: 'rule',
  expected: 'A Switch Trainer is legal while the Active Pokemon is Paralyzed, Confused or Asleep, and each one is switched to the Bench for the chosen Benched Pokemon.',
  run: t => {
    const conditions = [
      ['Paralyzed', (c: { turn?: number }) => { c.turn = 1 }],
      ['Confused', (c: { turn?: number }) => { c.turn = 2 }],
      ['Asleep', (c: { turn?: number }) => { c.turn = 3 }],
    ] as const
    for (const [label, afflict] of conditions) {
      const g = driven(CARDS)(t, ['Plain', 'Next', 'Zed'], ['Other'], { hand: ['Switch'] })
      const active = g.card('Plain')!
      afflict(active)
      assert.equal(active.turn, { Paralyzed: 1, Confused: 2, Asleep: 3 }[label], `${label}: the Active Pokemon has the Special Condition before the Switch`)
      const switchId = playSwitch(g, 'Next')
      assert.equal(g.slot('Next'), 'active', `${label}: the chosen Benched Pokemon becomes Active`)
      assert.equal(g.slot('Plain'), 'bench', `${label}: the affected Pokemon is switched out to the Bench`)
      assert.ok(g.data.seats[0].piles[g.room.game.rules.discard!].some(c => c.id === switchId), `${label}: the Switch goes to the discard pile`)
    }
  },
}

const switchDoesNotUseRetreat: Variant = {
  name: 'rule',
  expected: 'Switch does not count as the once-per-turn retreat: after switching, retreating in the same turn is still offered and works, while a second retreat is refused.',
  run: t => {
    // Control: without Switch the once-per-turn retreat limit is still enforced.
    const control = driven(CARDS)(t, ['Plain', 'Next', 'Zed'], ['Other'])
    control.a.do({ do: 'retreat' })
    const cq = control.q(control.a)
    assert.ok(cq, 'without Switch, retreat is offered')
    const cyes = cq.choices.find(c => c.port === 'yes') ?? cq.choices[0]
    control.a.do({ do: 'answer', step: cq.step, port: cyes.port, value: cyes.value })
    if (control.q(control.a)?.cards) {
      const pick = control.q(control.a)!.cards!.find(c => c.ok && c.front.name === 'Next')!
      control.a.do({ do: 'answer', step: control.q(control.a)!.step, port: 'pick', ids: [pick.id] })
    }
    assert.equal(control.slot('Next'), 'active', 'a first retreat works')
    control.a.got = []
    control.a.do({ do: 'retreat' })
    assert.match(control.notices(control.a).at(-1) ?? '', /retreated this turn already/, 'a second retreat in the same turn is refused')
    assert.equal(control.slot('Next'), 'active', 'the refused retreat does not move anything')

    // After Switch, a retreat is still available.
    const g = driven(CARDS)(t, ['Plain', 'Next', 'Zed'], ['Other'], { hand: ['Switch'] })
    playSwitch(g, 'Next')
    assert.equal(g.slot('Next'), 'active')
    assert.equal(g.slot('Plain'), 'bench')
    g.a.do({ do: 'retreat' })
    const q = g.q(g.a)
    assert.ok(q, 'retreat is offered after Switch')
    const yes = q.choices.find(c => c.port === 'yes') ?? q.choices[0]
    g.a.do({ do: 'answer', step: q.step, port: yes.port, value: yes.value })
    const pickQ = g.q(g.a)
    if (pickQ?.cards) {
      const pick = pickQ.cards.find(c => c.ok && c.front.name === 'Zed')!
      g.a.do({ do: 'answer', step: pickQ.step, port: 'pick', ids: [pick.id] })
    }
    assert.equal(g.slot('Zed'), 'active', 'retreating worked after Switch')
    assert.equal(g.slot('Next'), 'bench')
    // The limit itself still applies to a second retreat.
    g.a.got = []
    g.a.do({ do: 'retreat' })
    assert.match(g.notices(g.a).at(-1) ?? '', /retreated this turn already/)
    assert.equal(g.slot('Zed'), 'active')
  },
}

// ---- Energy cards in general (bw/176).
const energyToBench: Variant = {
  name: 'rule',
  expected: 'An Energy card from the hand may be attached to a Benched Pokemon, and production attach succeeds.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Next'], ['Other'], { hand: ['Fire Energy'] })
    const energy = g.a.hand().find(c => c.front.name === 'Fire Energy')!
    const bench = g.card('Next')!
    const ways = g.game.availability(0).options[energy.id]?.play ?? []
    assert.ok(ways.some(w => 'command' in w && JSON.stringify(w.command) === JSON.stringify({ do: 'attach', ids: [energy.id], to: bench.id })), 'attaching to the Benched Pokemon is offered')
    g.a.do({ do: 'attach', ids: [energy.id], to: bench.id })
    const attached = g.data.table.find(c => c.id === energy.id)
    assert.equal(attached?.on, bench.id, 'the Energy card is attached to the Benched Pokemon')
    assert.equal(g.data.table.filter(c => c.on === bench.id).length, 1)
    assert.ok(!g.a.hand().some(c => c.id === energy.id), 'the Energy card left the hand')
    assert.ok(g.game.playable(0) && !(energy.id in g.game.playable(0)), 'the Energy card is no longer offered in the hand')
  },
}

const oneEnergyPerTurn: Variant = {
  name: 'rule',
  expected: 'Only one Energy card can be attached per turn: after one attach, a second one is not offered and is refused with the state unchanged, while a first attach still works.',
  run: t => {
    // Control: the second Energy card is otherwise attachable when it is the first one.
    const control = driven(CARDS)(t, ['Plain', 'Next'], ['Other'], { hand: ['Double Colorless Energy'] })
    const dce = control.a.hand().find(c => c.front.name === 'Double Colorless Energy')!
    assert.ok(control.game.availability(0).options[dce.id]?.play?.some(w => 'command' in w && JSON.stringify(w.command) === JSON.stringify({ do: 'attach', ids: [dce.id], to: control.card('Plain')!.id })), 'Double Colorless Energy is otherwise attachable')
    control.a.do({ do: 'attach', ids: [dce.id], to: control.card('Plain')!.id })
    assert.equal(control.data.table.find(c => c.id === dce.id)?.on, control.card('Plain')!.id, 'the control attach succeeds')

    const g = driven(CARDS)(t, ['Plain', 'Next'], ['Other'], { hand: ['Fire Energy', 'Double Colorless Energy'] })
    const fire = g.a.hand().find(c => c.front.name === 'Fire Energy')!
    const second = g.a.hand().find(c => c.front.name === 'Double Colorless Energy')!
    const plain = g.card('Plain')!
    assert.ok(g.game.availability(0).options[second.id]?.play?.length, 'before any attach the second Energy is offered')

    g.a.do({ do: 'attach', ids: [fire.id], to: plain.id })
    assert.equal(g.data.table.find(c => c.id === fire.id)?.on, plain.id, 'the first Energy is attached')

    assert.ok(!(second.id in g.game.playable(0)), 'the second Energy is no longer offered as playable')
    assert.equal(g.game.availability(0).options[second.id], undefined, 'there is no attach option for it')

    g.a.got = []
    g.a.do({ do: 'attach', ids: [second.id], to: plain.id })
    assert.match(g.notices(g.a).at(-1) ?? '', /played an Energy this turn already/, 'the second attach is refused')
    assert.ok(g.a.hand().some(c => c.id === second.id), 'the refused Energy stays in the hand')
    assert.equal(g.data.table.filter(c => c.on === plain.id).length, 1, 'only the first Energy remains attached')
  },
}

const mayEndTurnWithoutEnergyOrAttack: Variant = {
  name: 'rule',
  expected: 'A player with Energy in hand and a powered Active Pokemon may end the turn without attaching Energy or attacking.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Next'], ['Other'], { a: ['Fire Energy'], hand: ['Water Energy', 'Fire Energy'] })
    const active = g.card('Plain')!
    const handBefore = g.a.hand().map(c => c.id).sort()
    const energyBefore = g.data.table.filter(c => c.on === active.id).map(c => c.id)
    assert.ok(handBefore.length >= 2, 'Ann has Energy cards in hand')
    assert.equal(g.data.turn.seat, 0)

    g.pass()

    assert.equal(g.data.turn.seat, 1, 'the turn advances to the opponent without attaching Energy or attacking')
    assert.deepEqual(g.a.hand().map(c => c.id).sort(), handBefore, 'no Energy was attached from the hand')
    assert.deepEqual(g.data.table.filter(c => c.on === active.id).map(c => c.id), energyBefore, 'the Active Pokemon has the same Energy attached')
    assert.equal(g.card('Other', 1)?.counters.white ?? 0, 0, 'the Active Pokemon did not attack')
  },
}

// ---- Special Energy typing outside play and in play (bw/176/e, f), and the amount it provides (bw/176/i).
const specialEnergyTypedOutsidePlay: Variant = {
  name: 'rule',
  expected: 'A Special Energy card that provides a particular type does not count as a typed Energy card in the deck, discard pile or hand, while a basic Energy of that type does.',
  run: t => {
    const names = (g: ReturnType<ReturnType<typeof driven>>, pile: 'hand' | 'deck' | 'discard', seat = 0) => {
      const key = pile === 'hand' ? HAND : pile === 'deck' ? g.room.game.rules.deck! : g.room.game.rules.discard!
      return g.data.seats[seat].piles[key].map(c => g.data.prints[c.print].name)
    }

    // Deck: Odd Energy (Special, provides [W]) is not found; Water Energy is.
    const deckSpecial = driven(CARDS)(t, ['Plain'], ['Other'], { deck: ['Odd Energy'], hand: ['FindDeck'] })
    deckSpecial.play('FindDeck')
    const deckSpecialQ = deckSpecial.q(deckSpecial.a)
    assert.ok(deckSpecialQ?.cards, 'the deck search shows the deck')
    assert.ok(deckSpecialQ.cards.every(c => !c.ok && c.front.name === 'Odd Energy'), 'the Special Energy cannot be chosen as a [W] Energy card')
    assert.equal(deckSpecialQ.least, 0, 'there is no card that fits')
    deckSpecial.a.do({ do: 'answer', step: deckSpecialQ.step, port: 'pick', ids: [] })
    assert.equal(deckSpecial.q(deckSpecial.a) ?? null, null)
    assert.ok(!names(deckSpecial, 'hand').includes('Odd Energy'), 'the Special Energy is not taken as a [W] Energy card from the deck')
    assert.ok(names(deckSpecial, 'deck').includes('Odd Energy'), 'it stays in the deck')
    const deckBasic = driven(CARDS)(t, ['Plain'], ['Other'], { deck: ['Water Energy'], hand: ['FindDeck'] })
    deckBasic.play('FindDeck')
    const deckBasicQ = deckBasic.q(deckBasic.a)
    assert.deepEqual(deckBasicQ?.cards?.filter(c => c.ok).map(c => c.front.name), ['Water Energy'], 'the basic Water Energy can be chosen from the deck')
    const water = deckBasicQ!.cards!.find(c => c.ok)!
    deckBasic.a.do({ do: 'answer', step: deckBasicQ!.step, port: 'pick', ids: [water.id] })
    assert.ok(names(deckBasic, 'hand').includes('Water Energy'), 'the basic Water Energy is taken from the deck')

    // Discard pile: the same distinction.
    const discardSpecial = driven(CARDS)(t, ['Plain'], ['Other'], { discard: ['Odd Energy'], hand: ['FindDiscard'] })
    discardSpecial.play('FindDiscard')
    assert.ok(!names(discardSpecial, 'hand').includes('Odd Energy'), 'the Special Energy is not taken as a [W] Energy card from the discard pile')
    assert.ok(names(discardSpecial, 'discard').includes('Odd Energy'), 'it stays in the discard pile')
    const discardBasic = driven(CARDS)(t, ['Plain'], ['Other'], { discard: ['Water Energy'], hand: ['FindDiscard'] })
    discardBasic.play('FindDiscard')
    assert.ok(names(discardBasic, 'hand').includes('Water Energy'), 'the basic Water Energy is taken from the discard pile')

    // Hand: a card that discards a [W] Energy card from the hand is not playable with only the Special Energy.
    const handSpecial = driven(CARDS)(t, ['Plain'], ['Other'], { hand: ['FlushHand', 'Odd Energy'], deck: ['Plain', 'Plain'] })
    const specialFlush = handSpecial.a.hand().find(c => c.front.name === 'FlushHand')!.id
    assert.ok(!(specialFlush in handSpecial.game.playable(0)), 'FlushHand is not offered with only the Special Energy in hand')
    assert.equal(handSpecial.game.availability(0).options[specialFlush], undefined, 'there is no play option for it')
    assert.equal(handSpecial.data.table.length, 2, 'nothing was put into play')
    assert.ok(names(handSpecial, 'hand').includes('Odd Energy'), 'the Special Energy is not a [W] Energy card to discard from the hand')

    const handBasic = driven(CARDS)(t, ['Plain'], ['Other'], { hand: ['FlushHand', 'Water Energy'], deck: ['Plain', 'Plain'] })
    const basicFlush = handBasic.a.hand().find(c => c.front.name === 'FlushHand')!.id
    assert.ok(basicFlush in handBasic.game.playable(0), 'FlushHand is offered when a basic Water Energy is in hand')
    handBasic.play('FlushHand')
    assert.ok(!names(handBasic, 'hand').includes('Water Energy'), 'the basic Water Energy is discarded from the hand')
    assert.ok(names(handBasic, 'discard').includes('Water Energy'), 'the basic Water Energy went to the discard pile')
    assert.equal(names(handBasic, 'deck').length, 0, 'the draw happened after discarding it')
  },
}

const specialEnergyRemainsSpecial: Variant = {
  name: 'rule',
  expected: 'A Special Energy card turned into Fire Energy for the turn only produces Fire Energy, yet it is still a Special Energy card and can be discarded as one.',
  run: t => {
    // After Burn, the Special Energy only pays for Fire attacks, not Water attacks.
    const types = driven(CARDS)(t, ['Burn'], ['Other'], { a: ['Odd Energy'] })
    types.use('Burn')
    assert.equal(types.data.table.filter(c => c.on === types.card('Burn')!.id).length, 1, 'the Special Energy is still attached')
    types.a.do({ do: 'attack' })
    const q = types.q(types.a)
    assert.ok(q?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Tap')), 'the Fire attack is payable by the burned Special Energy')
    assert.ok(!q?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Splash')), 'the Water attack is not payable once it provides only Fire')
    const no = q!.choices.find(c => c.port === 'no')!
    types.a.do({ do: 'answer', step: q!.step, port: no.port, value: no.value })

    // A card that removes a Special Energy still removes it after the type change.
    const discard = driven(CARDS)(t, ['Burn'], ['Other'], { a: ['Odd Energy'], hand: ['DiscardSpecial'] })
    discard.use('Burn')
    discard.play('DiscardSpecial')
    assert.ok(discard.data.seats[0].piles[discard.room.game.rules.discard!].some(c => discard.data.prints[c.print].name === 'Odd Energy'), 'the burned Special Energy is discarded as a Special Energy')
    assert.equal(discard.data.table.filter(c => c.on === discard.card('Burn')!.id).length, 0, 'it is no longer attached')
  },
}

const normalEnergyAmount: Variant = {
  name: 'rule',
  expected: 'The amount of Energy a card provides is the number of energy symbols it provides, regardless of how many different types are named: two symbols pay a two-Energy cost while one-provided-as-all-types pays only one.',
  run: t => {
    const dual = driven(CARDS)(t, ['Multi'], ['Other'], { a: ['Dual Energy'] })
    dual.a.do({ do: 'attack' })
    const q = dual.q(dual.a)
    const mix = q?.choices?.find(c => c.port === 'attack' && c.label.startsWith('Mix'))
    assert.ok(mix, 'one card providing [R][G] pays a two-Energy attack cost')
    dual.a.do({ do: 'answer', step: q!.step, port: mix!.port, value: mix!.value })
    assert.equal(dual.harm('Other'), 30, 'the attack does its damage')

    const single = driven(CARDS)(t, ['Multi'], ['Other'], { a: ['One Of Every Type Energy'] })
    single.a.got = []
    single.a.do({ do: 'attack' })
    assert.equal(single.q(single.a) ?? null, null, 'a card providing only 1 Energy cannot pay a two-Energy cost')
    assert.match(single.notices(single.a).at(-1) ?? '', /no attack it can use/)
    assert.equal(single.harm('Other'), 0, 'no attack happened')
  },
}

// ---- Lum Berry errata (bw/758).
const lumBerryRecoversAll: Variant = {
  name: 'rule',
  expected: 'With the errata wording attached to a Pokemon affected by any Special Conditions, at the end of the turn it recovers from all of them and the Tool is discarded. Coins are tails, so without the Tool the same conditions persist through the checkup.',
  run: t => {
    type G = ReturnType<ReturnType<typeof driven>>
    type Cond = { turn?: number; red?: boolean; blue?: boolean }
    /** Coins are tails: Asleep and Burned are not cured by a coin at the checkup. */
    const tails = (g: G) => { g.game.coin = () => false }
    const inflict = (host: { turn?: number; counters: Record<string, number> }, c: Cond) => {
      if (c.turn !== undefined) host.turn = c.turn
      if (c.red) host.counters.red = 1
      if (c.blue) host.counters.blue = 1
    }
    const state = (g: G, id: string) => g.data.table.find(c => c.id === id)!
    const hostOf = (g: G, id: string) => g.data.table.find(c => c.id === id)?.on
    const discarded = (g: G, seat: number, id: string) => g.data.seats[seat].piles[g.room.game.rules.discard!].some(c => c.id === id)
    const attachFromHand = (g: G, v: G['a'], host: { id: string }) => {
      const berry = v.hand().find(c => c.front.name === 'Lum Berry')!.id
      v.do({ do: 'attach', ids: [berry], to: host.id })
      assert.equal(hostOf(g, berry), host.id, 'Lum Berry is attached to the affected Pokemon')
      return berry
    }

    // Ann's Pokemon at the end of Ann's own turn, with or without Lum Berry attached during that turn.
    const annsTurnEnds = (cond: Cond, berry: boolean) => {
      const g = driven(CARDS)(t, ['Plain', 'Next'], ['Other'], { hand: berry ? ['Lum Berry'] : [] })
      tails(g)
      const host = g.card('Plain')!
      inflict(host, cond)
      const berryId = berry ? attachFromHand(g, g.a, host) : undefined
      g.pass()
      return { g, host: state(g, host.id), berryId }
    }
    // Bob's Pokemon at the end of Bob's own turn, with or without a Lum Berry that Bob attaches.
    const bobsTurnEnds = (berry: boolean) => {
      const g = driven(CARDS)(t, ['Other'], ['Plain', 'Next'])
      tails(g)
      g.pass()
      assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
      const host = g.card('Plain', 1)!
      inflict(host, { turn: 3, red: true, blue: true })
      let berryId: string | undefined
      if (berry) {
        g.game.add(1, [{ plugin: 'pokemon', name: 'Lum Berry', set: '', faces: ['x'], fields: CARDS['Lum Berry'] }], HAND, 'x')
        berryId = g.data.seats[1].piles[HAND].find(c => g.data.prints[c.print].name === 'Lum Berry')!.id
        g.b.do({ do: 'attach', ids: [berryId], to: host.id })
        assert.equal(hostOf(g, berryId), host.id, 'Bob\'s Lum Berry is attached to his affected Pokemon')
      }
      g.pass()
      return { g, host: state(g, host.id), berryId }
    }
    // Ann's Pokemon is Paralyzed during Bob's turn: it wears off only at the checkup after Ann's own next turn.
    const paralyzedThroughBobsTurn = (berry: boolean) => {
      const g = driven(CARDS)(t, ['Plain', 'Next'], ['Other'], { hand: berry ? ['Lum Berry'] : [] })
      tails(g)
      const host = g.card('Plain')!
      const berryId = berry ? attachFromHand(g, g.a, host) : undefined
      g.pass()
      assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
      inflict(host, { turn: 1 })
      g.pass()
      return { g, host: state(g, host.id), berryId }
    }

    // Asleep and Burned, plus Poisoned, at the end of Ann's turn.
    const sleepy = annsTurnEnds({ turn: 3, red: true, blue: true }, true)
    assert.equal(sleepy.host.turn ?? 0, 0, 'the Pokemon recovers from being Asleep')
    assert.equal(sleepy.host.counters.blue, undefined, 'Poisoned is gone')
    assert.equal(sleepy.host.counters.red, undefined, 'Burned is gone')
    assert.equal(hostOf(sleepy.g, sleepy.berryId!), undefined, 'Lum Berry is no longer attached')
    assert.ok(discarded(sleepy.g, 0, sleepy.berryId!), 'Lum Berry is in its owner discard pile')
    const sleepyControl = annsTurnEnds({ turn: 3, red: true, blue: true }, false)
    assert.equal(sleepyControl.host.turn, 3, 'without Lum Berry the Pokemon stays Asleep through the checkup')
    assert.equal(sleepyControl.host.counters.red, 1, 'without Lum Berry Burned stays')
    assert.equal(sleepyControl.host.counters.blue, 1, 'without Lum Berry Poisoned stays')

    // Confused and Poisoned at the end of Ann's turn: Confused is not cured by the checkup itself.
    const confused = annsTurnEnds({ turn: 2, blue: true }, true)
    assert.equal(confused.host.turn ?? 0, 0, 'the Pokemon recovers from being Confused')
    assert.equal(confused.host.counters.blue, undefined, 'Poisoned is gone')
    assert.ok(discarded(confused.g, 0, confused.berryId!), 'Lum Berry is in its owner discard pile')
    const confusedControl = annsTurnEnds({ turn: 2, blue: true }, false)
    assert.equal(confusedControl.host.turn, 2, 'without Lum Berry the Pokemon stays Confused')
    assert.equal(confusedControl.host.counters.blue, 1, 'without Lum Berry Poisoned stays')

    // Paralyzed during Bob\'s turn, so it has not yet worn off by its owner\'s turn ending.
    const paralyzed = paralyzedThroughBobsTurn(true)
    assert.equal(paralyzed.host.turn ?? 0, 0, 'the Pokemon recovers from being Paralyzed at the end of Bob\'s turn')
    assert.ok(discarded(paralyzed.g, 0, paralyzed.berryId!), 'Lum Berry is in its owner discard pile')
    const paralyzedControl = paralyzedThroughBobsTurn(false)
    assert.equal(paralyzedControl.host.turn, 1, 'without Lum Berry the Pokemon stays Paralyzed through Bob\'s turn end')

    // Bob\'s own Pokemon at the end of Bob\'s turn.
    const bob = bobsTurnEnds(true)
    assert.equal(bob.host.turn ?? 0, 0, 'Bob\'s Pokemon recovers from being Asleep')
    assert.equal(bob.host.counters.red, undefined, 'Burned is gone')
    assert.equal(bob.host.counters.blue, undefined, 'Poisoned is gone')
    assert.equal(hostOf(bob.g, bob.berryId!), undefined, 'Lum Berry is no longer attached')
    assert.ok(discarded(bob.g, 1, bob.berryId!), 'Bob\'s Lum Berry is in its owner discard pile')
    const bobControl = bobsTurnEnds(false)
    assert.equal(bobControl.host.turn, 3, 'without Lum Berry Bob\'s Pokemon stays Asleep')
    assert.equal(bobControl.host.counters.red, 1, 'without Lum Berry Burned stays')
  },
}

const scenarios: Scenario[] = [
  { key: 'bw/170/a', variants: [switchUnderCondition] },
  { key: 'bw/170/b', variants: [switchDoesNotUseRetreat] },
  { key: 'bw/176/a', variants: [energyToBench] },
  { key: 'bw/176/b', variants: [oneEnergyPerTurn] },
  { key: 'bw/176/c', variants: [mayEndTurnWithoutEnergyOrAttack] },
  { key: 'bw/176/e', variants: [specialEnergyTypedOutsidePlay] },
  { key: 'bw/176/f', variants: [specialEnergyRemainsSpecial] },
  // The same ruling as modern/667/a.
  { key: 'bw/176/g', variants: [{ ...buzzapChosenType, name: 'rule' }] },
  // The same ruling as modern/666/a.
  { key: 'bw/176/h', variants: [{ ...energyBurnCounts, name: 'rule' }] },
  { key: 'bw/176/i', variants: [normalEnergyAmount] },
  { key: 'bw/758/a', variants: [lumBerryRecoversAll] },
]

export default scenarios
