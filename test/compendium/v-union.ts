import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { ACTIVE, BENCH, table } from '../course.ts'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Pokemon V-UNION and Thorton switching a damaged Pokemon V.
// The V-UNION cards are invented with the wording of the four-part combination, and its pieces lend
// their statistics to the search cards and effects below.

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const FOUR = 'Once per game during your turn, combine 4 different Whole LEGEND from your discard pile and put them onto your Bench.'

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Next: mon(),
  Next2: mon(),
  Zed: mon(),
  BasicLow: mon(undefined, { HP: '60' }),
  HeavyMon: mon(undefined, { HP: '120', 'Retreat Cost': '4' }),
  Extra: mon(),
  'Fire Energy': { Stage: 'Energy' },
  'Water Energy': { Stage: 'Energy' },
  'Water Mon': mon(undefined, { Type: 'Water', HP: '120' }),
  // Each piece of the V-UNION is a Pokemon, and all four are needed to be one in play.
  ...Object.fromEntries([1, 2, 3, 4].map(n => [`Whole LEGEND (W-${n})`, mon(`${FOUR} | [C] Tap: 50 damage.`, { Stage: 'V-UNION', HP: '310', Type: 'Water' })])),
  'Tiny V-UNION (T-1)': mon(`${FOUR} | [C] Tap: 50 damage.`, { Stage: 'V-UNION', HP: '60', Type: 'Water', 'Retreat Cost': '4' }),

  // modern/1618/a: Heavy Ball and Level Ball, whose stat limits must ignore V-UNION pieces.
  'Level Ball': item('Search your deck for a Pokemon with 90 HP or less, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'Heavy Ball': item('Search your deck for a Pokemon with a Retreat Cost of 3 or more, reveal it, and put it into your hand. Shuffle your deck afterward.'),

  // modern/1619/a: Vaporeon VMAX's Bubble Pod, which puts one Water Pokemon from the discard pile
  // onto the Bench and cannot put a single V-UNION piece into play.
  Vaporeon: mon('[C] Bubble Pod: Put a [W] Pokemon from your discard pile onto your Bench. If you do, attach up to 3 [W] Energy cards from your discard pile to that Pokemon.', { Stage: 'VMAX (Dynamax) - Vaporeon V', HP: '300', Type: 'Water' }),

  // modern/1766/a: Thorton and the two Basic Pokemon it switches.
  'Basic V': mon('[C] Tap: 50 damage.', { Stage: 'Basic (V)', HP: '180', Type: 'Fire' }),
  Beth: mon(undefined, { HP: '60' }),
  Foe: mon('[C] Tap: 50 damage.', { HP: '200' }),
  Thorton: supporter('Choose a Basic Pokemon in your discard pile and switch it with 1 of your Basic Pokemon in play. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon. | You may play only 1 Supporter card during your turn.'),
}

type G = ReturnType<ReturnType<typeof driven>>
const viewer = (g: G, seat: number) => (seat ? g.b : g.a)
const question = (g: G, seat = 0) => g.q(viewer(g, seat))
const zoneKey = (g: G, label: 'Deck' | 'Discard' | 'Prizes') => label === 'Deck' ? g.room.game.rules.deck! : label === 'Discard' ? g.room.game.rules.discard! : g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key
const pile = (g: G, label: 'Deck' | 'Discard' | 'Prizes', seat = 0) => (g.data.seats[seat].piles[zoneKey(g, label)] ?? []).map(c => g.data.prints[c.print].name)
const inPlay = (g: G, seat = 0) => g.data.table.filter(c => c.holder === seat && !c.on)
const cardsIn = (g: G, seat: number, names: string[], zone: string) => g.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
const idsIn = (g: G, seat: number, label: 'Discard') => (g.data.seats[seat].piles[zoneKey(g, label)] ?? []).map(c => c.id)

// modern/1612/a — https://compendium.pokegym.net/ruling/1612/
// Q: Do Pokemon V-UNION count as one Pokemon or four for purposes of bench space or other effects?
// A: While in play a Pokemon V-UNION is made up of four Pokemon cards, but it counts as a single
// Pokemon occupying only one bench space or the Active Spot.
function assemble(g: G) {
  const parts = idsIn(g, 0, 'Discard')
  assert.equal(parts.length, 4, 'the four parts of the V-UNION lie in the discard pile')
  g.a.do({ do: 'ability', id: parts[0] })
  const q = question(g, 0)
  assert.ok(q, 'the V-UNION asks whether to combine its four parts')
  const power = q.choices.find(c => c.port === 'power')
  assert.ok(power, 'combining is offered')
  g.a.do({ do: 'answer', step: q.step, port: power.port, value: power.value })
  assert.equal(question(g, 0) ?? null, null, 'the assembly needs no further choice')
  return parts
}
const oneBenchSpace: Variant = {
  name: 'rule',
  expected: 'A Pokemon V-UNION built from its four parts counts as one Pokemon in play and fills exactly one Bench space: it leaves room for four other Benched Pokemon and no more.',
  run: t => {
    // The same board without the V-UNION: a fifth Pokemon can still be put onto the Bench.
    const control = driven(CARDS)(t, ['Plain', 'Next', 'Next2', 'Zed', 'BasicLow'], ['Zed'], { hand: ['Extra'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    assert.equal(inPlay(control, 0).length, 5, 'the Active Pokemon and four Benched Pokemon are in play')
    const extra = control.a.hand().find(c => c.front.name === 'Extra')!
    assert.ok(control.game.availability(0).options[extra.id]?.play?.length, 'without the V-UNION there is room on the Bench for another Pokemon')
    control.put(control.a, 'Extra', BENCH[0] + 4 * 0.66, BENCH[1], true)
    assert.equal(inPlay(control, 0).length, 6, 'the fifth Benched Pokemon is in play')

    const g = driven(CARDS)(t, ['Plain', 'Next', 'Next2', 'Zed', 'BasicLow'], ['Zed'], { hand: ['Extra'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    cardsIn(g, 0, ['Whole LEGEND (W-1)', 'Whole LEGEND (W-2)', 'Whole LEGEND (W-3)', 'Whole LEGEND (W-4)'], 'Discard')
    assemble(g)
    assert.equal(inPlay(g, 0).length, 6, 'the four parts make one Pokemon in play, next to the five already there')
    assert.equal(g.data.table.filter(c => c.holder === 0 && c.under).length, 3, 'three parts lie under the top part')
    assert.equal(g.slot('Whole LEGEND (W-1)'), 'bench', 'the assembled V-UNION is on the Bench')
    assert.deepEqual(pile(g, 'Discard'), [], 'all four parts left the discard pile')

    // The Bench is now full: four other Pokemon plus the one V-UNION.
    const next = g.a.hand().find(c => c.front.name === 'Extra')!
    assert.equal(g.game.availability(0).options[next.id]?.play?.length ?? 0, 0, 'there is no room on the Bench for another Pokemon')
    g.a.got = []
    g.put(g.a, 'Extra', BENCH[0] + 4 * 0.66, BENCH[1], true)
    assert.match(g.notices(g.a).at(-1) ?? '', /no room left on your Bench/, 'putting another Pokemon onto the Bench is refused')
    assert.equal(inPlay(g, 0).length, 6, 'nothing was put into play')
    assert.ok(g.a.hand().some(c => c.id === next.id), 'the refused Pokemon stays in the hand')
  },
}

// modern/1613/a — https://compendium.pokegym.net/ruling/1613/
// Q: Can I play a Pokemon V-UNION as my Active Pokemon or on my Bench during setup?
// A: A Pokemon V-UNION is not considered a Basic Pokemon, so you can't put it out while setting up to play.
const SETUP_CARDS: Record<string, Record<string, string>> = {
  Basic: { Stage: 'Basic', HP: '60', Type: 'Fire', Text: '[C] Tap: 10 damage.' },
  Union: { Stage: 'V-UNION', HP: '310', Type: 'Water', Text: FOUR },
}
const start = (g: ReturnType<typeof table>) => { g.all[0].do({ do: 'propose', what: 'new-game' }); for (const v of g.all.slice(1)) v.do({ do: 'agree', yes: true }) }
/** Deals hands until Ann holds a V-UNION piece, then tries to put it down at `spot`; the refusal is asserted. */
const refuseAt = (t: TestContext, spot: readonly [number, number], label: string) => {
  let shown = false
  for (let attempt = 0; attempt < 30 && !shown; attempt++) {
    const g = table(t, 'pokemon', ['Draw', 'Play'], ['Ann', 'Bob'], {}, SETUP_CARDS)
    const { all: [a, b], load, last, answer, put, notices } = g
    load(a, { Basic: 7, Union: 7 })
    load(b, { Basic: 14 })
    start(g)
    for (let n = 0; n < 40 && g.room.game.data.setup && !shown; n++) {
      for (const v of g.all) {
        const q = last(v)?.question
        if (!q) continue
        const union = v === a ? v.hand().find(c => c.front.name === 'Union') : undefined
        if (q.title === 'Put down your Pokémon' && union) {
          shown = true
          put(v, 'Union', ...spot)
          const dq = last(v)?.question ?? q
          v.do({ do: 'answer', step: dq.step, port: dq.choices[0].port })
          assert.match(notices(v).join(' '), /Only Basic Pok.mon can be put down before the game begins/, `the V-UNION piece is refused at the ${label} during setup`)
          assert.ok(g.room.game.data.setup, 'the game has not begun while a V-UNION piece is on the table')
          assert.equal(g.room.game.data.turn.seat, null, 'no turn has started')
          break
        }
        if (q.title === 'Put down your Pokémon') { put(v, 'Basic', ...ACTIVE); answer(v); continue }
        answer(v)
      }
    }
  }
  return shown
}
const notBasicDuringSetup: Variant = {
  name: 'rule',
  expected: 'A Pokemon V-UNION cannot be put down as the Active Pokemon or on the Bench while setting up: the setup refuses it with "Only Basic Pokemon can be put down", at each of those two spots, while a Basic Pokemon in the same hand is placed and the setup completes.',
  run: t => {
    for (const [label, spot] of [['Active Spot', ACTIVE], ['Bench', BENCH]] as const) {
      assert.ok(refuseAt(t, spot, label), `found a dealt hand that holds a V-UNION piece for the ${label}`)
    }

    // Control: a hand of Basic Pokemon is put down and the setup completes.
    const c = table(t, 'pokemon', ['Draw', 'Play'], ['Ann', 'Bob'], {}, SETUP_CARDS)
    const { all: [a, b], load, last, answer, put } = c
    load(a, { Basic: 14 })
    load(b, { Basic: 14 })
    start(c)
    for (let n = 0; n < 80 && c.room.game.data.setup; n++) {
      for (const v of c.all) {
        const q = last(v)?.question
        if (!q) continue
        if (q.title === 'Put down your Pokémon') { put(v, 'Basic', ...ACTIVE); answer(v); continue }
        answer(v)
      }
    }
    assert.equal(c.room.game.data.setup, undefined, 'the same setup with a Basic Pokemon in hand completes')
    assert.equal(c.room.game.data.table.length, 2, 'both players put down a Basic Pokemon')
    assert.notEqual(c.room.game.data.turn.seat, null, 'a turn begins')
  },
}

// modern/1766/a — https://compendium.pokegym.net/ruling/1766/
// Q: If I have a heavily damaged Basic Pokemon V in play, can I use Thorton to switch it with a
// regular one-prize Basic Pokemon from my discard pile?
// A: Yes, and if the new Basic Pokemon has less HP than the amount of damage counters it is
// immediately KO'd and will relinquish only one prize to your opponent.
// Printing: SWSH11_167 Thorton: "Choose a Basic Pokemon in your discard pile and switch it with 1 of
// your Basic Pokemon in play. Any attached cards, damage counters, Special Conditions, turns in play,
// and any other effects remain on the new Pokemon."
const thortonSwitch: Variant = {
  name: 'rule',
  expected: 'Thorton may switch a heavily damaged Basic Pokemon V in play with a regular Basic Pokemon from the discard pile; the damage counters stay on the new Basic Pokemon and, having less HP left than its damage, it is immediately Knocked Out and gives Bob only 1 Prize card.',
  run: t => {
    const g = driven(CARDS)(t, ['Basic V', 'Zed'], ['Foe'], {
      hand: ['Thorton'], discard: ['Beth'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'],
    })
    cardsIn(g, 0, ['Zed', 'Zed', 'Zed'], 'Prizes')
    cardsIn(g, 1, ['Zed', 'Zed', 'Zed', 'Zed'], 'Prizes')
    g.card('Basic V')!.counters.white = 9 // 90 damage on a 180 HP Basic Pokemon V: heavily damaged, not yet Knocked Out
    assert.ok(!g.q(g.a) && !g.q(g.b), 'nothing is waiting before Thorton is played')

    g.play('Thorton')
    const pick = question(g, 0)
    assert.ok(pick?.cards, 'Thorton asks which Basic Pokemon in play to switch out')
    assert.equal(pick.title, 'Thorton')
    assert.deepEqual(pick.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Basic V', 'Zed'], 'a Basic Pokemon V in play can be the one switched out')
    const v = pick.cards.find(c => c.ok && c.front.name === 'Basic V')!
    g.a.do({ do: 'answer', step: pick.step, port: 'pick', ids: [v.id] })

    const q = question(g, 0)
    assert.ok(q, 'the new Basic Pokemon is checked for being Knocked Out')
    assert.equal(q.title, 'Beth')
    assert.deepEqual(q.choices.map(c => c.port), ['out', 'stays'])
    assert.match(q.text ?? '', /90 damage and no HP left/, 'the 9 damage counters came over to the new Basic Pokemon')
    assert.deepEqual(inPlay(g, 0).map(c => g.data.prints[c.print].name).toSorted(), ['Beth', 'Zed'], 'Beth is in play in the place of the Basic Pokemon V')
    assert.equal(g.data.table.find(c => g.data.prints[c.print].name === 'Beth')!.counters.white, 9, 'the damage counters remain on the new Pokemon')
    assert.ok(pile(g, 'Discard', 0).includes('Basic V'), 'the Basic Pokemon V went to the discard pile')
    assert.ok(pile(g, 'Discard', 0).includes('Thorton'))

    g.a.do({ do: 'answer', step: q.step, port: 'out' })
    assert.ok(!inPlay(g, 0).some(c => g.data.prints[c.print].name === 'Beth'), 'the new Basic Pokemon is immediately Knocked Out')
    assert.deepEqual(pile(g, 'Discard', 0).toSorted(), ['Basic V', 'Beth', 'Thorton'], 'the Knocked Out Basic Pokemon also went to the discard pile')
    assert.equal(pile(g, 'Prizes', 1).length, 3, 'Bob takes exactly 1 Prize card, not 2 for the Basic Pokemon V that left play')
    assert.equal(g.data.seats[1].piles.hand.length, 1, 'Bob took that one Prize card into his hand')
    assert.equal(pile(g, 'Prizes', 0).length, 3, 'Ann took no Prize')

    // Control: with fewer damage counters than the new Basic Pokemon has HP it survives, and no Prize is taken.
    const h = driven(CARDS)(t, ['Basic V', 'Zed'], ['Foe'], {
      hand: ['Thorton'], discard: ['Beth'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'],
    })
    cardsIn(h, 1, ['Zed', 'Zed', 'Zed', 'Zed'], 'Prizes')
    h.card('Basic V')!.counters.white = 2 // 20 damage on a 60 HP Basic: it survives
    h.play('Thorton')
    const hp = question(h, 0)
    const hv = hp!.cards!.find(c => c.ok && c.front.name === 'Basic V')!
    h.a.do({ do: 'answer', step: hp!.step, port: 'pick', ids: [hv.id] })
    assert.equal(question(h, 0) ?? null, null, 'no Knock Out question when the new Basic Pokemon has HP left')
    const beth = h.data.table.find(c => h.data.prints[c.print].name === 'Beth')!
    assert.equal(beth.counters.white, 2, 'the damage counters came over and the Basic Pokemon V\'s prize count with it')
    assert.equal(pile(h, 'Prizes', 1).length, 4, 'Bob took no Prize card')
    assert.ok(pile(h, 'Discard', 0).includes('Basic V'), 'a Basic Pokemon V was still the one switched out')
  },
}

// modern/1618/a — https://compendium.pokegym.net/ruling/1618/
// Q: Can I use Heavy Ball or Level Ball to search for a Pokemon V-UNION card?
// A: No you can't. Even if a Pokemon V-UNION has a Retreat Cost of 3 or more when it's fully
// assembled, you still can't search for any of the parts with Heavy Ball. And even though some of
// the parts don't have any HP listed, you still can't search for them with Level Ball.
const unionNotInStatSearches: Variant = {
  name: 'rule',
  expected: 'Level Ball and Heavy Ball cannot search for a Pokemon V-UNION piece even when the piece prints 60 HP or a Retreat Cost of 4, while each can find a normal Pokemon with the matching stat.',
  run: t => {
    const found = (search: string) => {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], {
        hand: [search], deck: ['Tiny V-UNION (T-1)', 'BasicLow', 'HeavyMon'], bobsDeck: Array(8).fill('Zed'),
      })
      g.play(search)
      const q = question(g, 0)
      assert.ok(q?.cards, `${search} asks which card to take from the deck`)
      return q.cards.filter(c => c.ok).map(c => c.front.name).toSorted()
    }
    assert.deepEqual(found('Level Ball'), ['BasicLow'], 'the 60-HP V-UNION piece is not found by a 90-HP-or-less search')
    assert.deepEqual(found('Heavy Ball'), ['HeavyMon'], 'the Retreat Cost 4 V-UNION piece is not found by a Retreat Cost 3-or-more search')
  },
}

// modern/1619/a — https://compendium.pokegym.net/ruling/1619/
// Q: Can I choose one or more parts of Greninja V-UNION with Vaporeon VMAX's "Bubble Pod"
// attack, and play it on my Bench?
// A: Bubble Pod cannot put Greninja V-UNION into play because Bubble Pod will only get one card
// of the V-UNION, and one piece of a Pokemon V-UNION cannot be brought into play alone.
// Printing: SWSH7_30 Vaporeon VMAX ("Bubble Pod").
const noSingleUnionPiece: Variant = {
  name: 'rule',
  expected: 'Bubble Pod cannot put a single Pokemon V-UNION piece from the discard pile onto the Bench, while it can still put a normal Water Pokemon from the discard pile onto the Bench.',
  run: t => {
    const g = driven(CARDS)(t, ['Vaporeon'], ['Zed'], {
      a: ['Water Energy'], discard: ['Whole LEGEND (W-1)'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed'),
    })
    g.attack('Bubble Pod')
    assert.equal(question(g, 0) ?? null, null, 'the V-UNION piece cannot be chosen to come into play alone')
    assert.ok(pile(g, 'Discard', 0).includes('Whole LEGEND (W-1)'), 'the V-UNION piece stays in the discard pile')
    assert.ok(!inPlay(g, 0).some(c => g.data.prints[c.print].name === 'Whole LEGEND (W-1)'), 'no V-UNION piece came into play')

    // Control: a normal Water Pokemon in the discard pile is put onto the Bench.
    const h = driven(CARDS)(t, ['Vaporeon'], ['Zed'], {
      a: ['Water Energy'], discard: ['Whole LEGEND (W-1)', 'Water Mon', 'Water Energy'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed'),
    })
    h.attack('Bubble Pod')
    const q = question(h, 0)
    if (q?.cards) h.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [] })
    assert.equal(question(h, 0) ?? null, null, 'the attack resolves after the optional Energy attachment')
    assert.ok(inPlay(h, 0).some(c => h.data.prints[c.print].name === 'Water Mon'), 'the normal Water Pokemon came into play')
    assert.ok(!inPlay(h, 0).some(c => h.data.prints[c.print].name === 'Whole LEGEND (W-1)'), 'the V-UNION piece still did not come into play')
    assert.ok(pile(h, 'Discard', 0).includes('Whole LEGEND (W-1)'), 'the V-UNION piece stays in the discard pile')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/1612/a', variants: [oneBenchSpace] },
  { key: 'modern/1613/a', variants: [notBasicDuringSetup] },
  { key: 'modern/1618/a', variants: [unionNotInStatSearches] },
  { key: 'modern/1619/a', variants: [noSingleUnionPiece] },
  { key: 'modern/1766/a', variants: [thortonSwitch] },
]

export default scenarios
