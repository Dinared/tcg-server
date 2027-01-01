import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { seats } from '../../shared/layout.ts'
import { slotOf } from '../../shared/ours.ts'
import { HAND } from '../../shared/zones.ts'
import { ACTIVE, BENCH, plugins, table } from '../course.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about setting up the game.

const CARDS: Record<string, Record<string, string>> = {
  Plain: { Stage: 'Basic', HP: '100', Type: 'Colorless', Text: '' },
  Better: { Stage: 'Basic', HP: '100', Type: 'Water', Text: '' },
  NonBasic: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  NonBasic2: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  LegendA: { Stage: 'LEGEND', HP: '150', Type: 'Fire', Text: 'Put this card from your hand onto your Bench only with the other half of this Pokemon.' },
  LegendB: { Stage: 'LEGEND', HP: '150', Type: 'Fire', Text: 'Put this card from your hand onto your Bench only with the other half of this Pokemon.' },
}

/** A fresh setup with these two decks. Shuffling leaves piles alone unless a test sets it. */
function open(t: TestContext, annDeck: Record<string, number>, bobDeck: Record<string, number>) {
  const g = table(t, 'pokemon', ['Draw', 'Play'], undefined, undefined, CARDS), game = g.room.game
  game.shuffle = () => {}
  game.coin = () => true
  g.load(g.all[0], annDeck)
  g.load(g.all[1], bobDeck)
  return g
}

type G = ReturnType<typeof open>

const question = (g: G, seat: number) => g.last(g.all[seat])?.question ?? null
const names = (g: G, seat: number, zone: 'hand' | 'deck' | 'Prizes') => {
  const d = g.room.game.data, key = zone === 'hand' ? HAND : zone === 'deck' ? g.room.game.rules.deck! : g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key
  return (d.seats[seat].piles[key] ?? []).map(c => d.prints[c.print].name)
}
const answerChoice = (g: G, seat: number, match: (choice: any) => boolean) => {
  const v = g.all[seat], q = question(g, seat)
  assert.ok(q, `seat ${seat} is asked a question`)
  const c = q.choices.find(match)
  assert.ok(c, `the choice is offered: ${q.choices.map(x => x.label).join(', ')}`)
  v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
const beginWithAnn = (g: G) => answerChoice(g, 0, c => c.value === 0)
const placeActive = (g: G, seat: number, name = 'Plain') => g.put(g.all[seat], name, ...ACTIVE)
const placeBench = (g: G, seat: number, name: string) => g.put(g.all[seat], name, ...BENCH, true)
const done = (g: G, seat: number) => answerChoice(g, seat, c => c.port === 'done')
const basicsTop = (g: G) => (cards: any[]) => {
  const d = g.room.game.data, basic = (c: any) => /^Basic/.test(d.prints[c.print].fields.Stage ?? '')
  cards.sort((a, b) => Number(!basic(b)) - Number(!basic(a)))
}
const placeBoth = (g: G) => { placeActive(g, 0); done(g, 0); placeActive(g, 1); done(g, 1) }
const slot = (g: G, name: string, seat = 0) => {
  const d = g.room.game.data, card = d.table.find(c => d.prints[c.print].name === name && c.holder === seat && !c.on)
  assert.ok(card, `${name} is on the table for seat ${seat}`)
  return slotOf({ ours: plugins.get('pokemon')!, me: seat, seat: seats(2)[seat] }, card)
}

/** Sets up a game where Bob has to redraw once, then Ann gets the Extra cards prompt. */
function bobMulligansOnce(t: TestContext, annDeck: Record<string, number>) {
  const g = open(t, annDeck, { NonBasic: 7, Plain: 33 })
  beginWithAnn(g)
  placeActive(g, 0); done(g, 0)
  assert.equal(question(g, 0)?.title, undefined, 'Ann is waiting after placing her Pokemon')
  assert.equal(names(g, 0, 'Prizes').length, 6, 'Ann has laid out her six Prize cards')
  assert.equal(question(g, 1)?.title, 'No Basic Pokémon', 'Bob has no Basic Pokemon')
  g.room.game.shuffle = basicsTop(g)
  answerChoice(g, 1, c => c.port === 'redraw')
  placeActive(g, 1); done(g, 1)
  return g
}

// ---- modern/820/a -------------------------------------------------------------------------------------------------
// Modern ruling 820: https://compendium.pokegym.net/ruling/820/
// Q: Can I play a Pokemon LEGEND as my Active Pokemon or on my Bench during setup?
// A: No. Since a Pokemon LEGEND is not a Basic Pokemon you cannot play it during setup, even if you have both halves.
const legendDuringSetup: Variant = {
  name: 'rule',
  expected: 'During setup a Pokemon LEGEND cannot be the Active Pokemon or be put on the Bench, so setup cannot finish; an ordinary Basic Pokemon can be placed in both places and finishes setup.',
  run: t => {
    // LEGEND as the Active Pokemon: Done is refused and setup does not finish.
    const active = open(t, { Plain: 1, LegendA: 1, LegendB: 1, NonBasic: 37 }, { Plain: 40 })
    beginWithAnn(active)
    active.put(active.all[0], 'LegendA', ...ACTIVE)
    done(active, 0)
    assert.ok(active.room.game.data.setup, 'setup is still waiting when a LEGEND is in the Active Spot')
    assert.equal(active.room.game.data.turn.seat, null, 'the game has not begun')
    assert.equal(names(active, 0, 'Prizes').length, 0, 'no Prize cards were laid out')

    // LEGEND on the Bench: setup also does not finish.
    const bench = open(t, { Plain: 1, LegendA: 1, LegendB: 1, NonBasic: 37 }, { Plain: 40 })
    beginWithAnn(bench)
    placeActive(bench, 0)
    bench.put(bench.all[0], 'LegendA', ...BENCH, true)
    done(bench, 0)
    assert.ok(bench.room.game.data.setup, 'setup is still waiting when a LEGEND is on the Bench')
    assert.equal(bench.room.game.data.turn.seat, null, 'the game has not begun')
    assert.equal(names(bench, 0, 'Prizes').length, 0, 'no Prize cards were laid out')

    // Control: a Basic Pokemon in the Active Spot and on the Bench completes setup.
    const control = open(t, { Plain: 40 }, { Plain: 40 })
    beginWithAnn(control)
    placeActive(control, 0)
    placeBench(control, 0, 'Plain')
    done(control, 0)
    placeActive(control, 1); done(control, 1)
    assert.equal(control.room.game.data.setup, undefined, 'setup finishes with Basic Pokemon only')
    assert.notEqual(control.room.game.data.turn.seat, null, 'the game has begun')
  },
}

// ---- modern/821/a -------------------------------------------------------------------------------------------------
// Modern ruling 821: https://compendium.pokegym.net/ruling/821/
// Q: What if during setup the only Pokemon cards in my hand are Pokemon LEGEND halves?
// A: Since you have no Basic Pokemon to place Active you will let your opponent look at your hand, then shuffle and redraw your hand as described in the rulebook.
const legendOnlyHand: Variant = {
  name: 'rule',
  expected: 'With only Legend halves in the opening hand, the player is told there is no Basic Pokemon, shows that hand to the opponent, and shuffles and redraws a new hand containing a Basic Pokemon.',
  run: t => {
    const g = open(t, { LegendA: 4, LegendB: 3, Plain: 33 }, { Plain: 40 })
    beginWithAnn(g)
    const q = question(g, 0)
    assert.equal(q?.title, 'No Basic Pokémon', 'the player with only Legend halves is told there is no Basic Pokemon')
    assert.match(q!.text, /Show it to everybody, shuffle it into your deck and draw a new one/, 'the player is told to show the hand and redraw')
    assert.ok(names(g, 0, 'hand').every(n => n.startsWith('Legend')), 'the opening hand has only Legend halves')
    assert.equal(g.all[1].got.filter((m: any) => m.t === 'shown' && m.by === 'Ann').length, 0, 'the hand is not shown until the player chooses to redraw')

    g.room.game.shuffle = basicsTop(g)
    answerChoice(g, 0, c => c.port === 'redraw')
    assert.equal(g.room.game.data.setup!.seats[0].redrawn, 1, 'one redraw was counted')
    assert.ok(names(g, 0, 'hand').some(n => n === 'Plain'), 'the new hand contains a Basic Pokemon')
    const shown = (g.all[1].got as any[]).filter(m => m.t === 'shown' && m.by === 'Ann')
    assert.ok(shown.length > 0, 'the opponent was shown the Legend hand before it was shuffled back')
    assert.ok(shown.at(-1)!.cards.some((c: any) => c.name.startsWith('Legend')), 'the shown cards are the Legend halves')
    assert.equal(question(g, 0)?.title, 'Put down your Pokémon', 'the player may now place the Basic Pokemon')

    placeActive(g, 0); done(g, 0); placeActive(g, 1); done(g, 1)
    if (question(g, 1)?.title === 'Extra cards') answerChoice(g, 1, c => c.value === 0)
    assert.equal(g.room.game.data.setup, undefined, 'setup finishes after the redraw')
  },
}

// ---- modern/868/a -------------------------------------------------------------------------------------------------
// Modern ruling 868: https://compendium.pokegym.net/ruling/868/
// Q: Player-A has a Basic Pokemon but Player-B does not. On Player-A's draw 1 card for mulligan, say they draw a better
// choice for starting Pokemon; are they allowed to switch it out with the one they chose to be their 1st active before
// the mulligan? ... A: Player A continues setup and can choose to draw an extra card after setting aside Prize cards.
// Once placed, the active cannot be changed during setup, but a mulligan card can be placed onto the bench.
const betterStarterNoSwitch: Variant = {
  name: 'rule',
  expected: 'The extra card drawn for Bob\'s mulligan cannot replace Ann\'s already placed Active Pokemon during setup, but that new Basic Pokemon can be put onto her Bench instead.',
  run: t => {
    // The drawn Better card cannot replace the Active Pokemon.
    const g = bobMulligansOnce(t, { Plain: 7, NonBasic: 6, Better: 1, NonBasic2: 32 })
    assert.equal(question(g, 0)?.title, 'Extra cards', 'Ann is offered the extra card for Bob\'s mulligan')
    answerChoice(g, 0, c => c.value === 1)
    assert.ok(names(g, 0, 'hand').includes('Better'), 'the extra card drawn is the better Basic Pokemon')
    assert.equal(slot(g, 'Plain', 0), 'active', 'the Pokemon placed before the mulligan is still Active')
    g.put(g.all[0], 'Better', ...ACTIVE)
    done(g, 0)
    assert.ok(g.room.game.data.setup, 'setup does not finish with the better card put in the Active Spot')
    assert.equal(g.room.game.data.turn.seat, null, 'the game has not begun')

    // Control: the new Basic can be placed on the Bench instead.
    const h = bobMulligansOnce(t, { Plain: 7, NonBasic: 6, Better: 1, NonBasic2: 32 })
    answerChoice(h, 0, c => c.value === 1)
    placeBench(h, 0, 'Better')
    done(h, 0)
    assert.equal(h.room.game.data.setup, undefined, 'setup finishes with the new Basic on the Bench')
    assert.equal(slot(h, 'Plain', 0), 'active', 'the originally placed Active Pokemon is unchanged')
    assert.equal(slot(h, 'Better', 0), 'bench', 'the extra card drawn was placed onto the Bench')
  },
}

// ---- modern/869/a -------------------------------------------------------------------------------------------------
// Modern ruling 869: https://compendium.pokegym.net/ruling/869/
// Q: Do you have to draw [a] card when your opponent Mulligans?
// A: No, you don't. You MAY draw [an] extra card.
const extraCardOptional: Variant = {
  name: 'rule',
  expected: 'The player whose opponent mulliganed may choose None and draw no extra card, or choose to draw one and draw it; drawing is optional.',
  run: t => {
    const g = bobMulligansOnce(t, { Plain: 7, NonBasic: 33 })
    const q = question(g, 0)
    assert.equal(q?.title, 'Extra cards', 'Ann is asked whether to draw extra cards')
    assert.ok(q!.choices.some(c => c.value === 0 && c.label === 'None'), 'None is offered as a choice')
    const handBefore = names(g, 0, 'hand').length, deckBefore = names(g, 0, 'deck').length
    answerChoice(g, 0, c => c.value === 0)
    // Choosing None ends setup; the only card Ann gains is the ordinary draw at the start of her first turn.
    assert.equal(names(g, 0, 'hand').length, handBefore + 1, 'choosing None draws no extra card')
    assert.equal(names(g, 0, 'deck').length, deckBefore - 1, 'only the start-of-turn draw left the deck')
    assert.equal(g.room.game.data.setup, undefined, 'setup finishes')

    // Control: choosing to draw one card draws exactly one.
    const h = bobMulligansOnce(t, { Plain: 7, NonBasic: 33 })
    const handStart = names(h, 0, 'hand').length, deckStart = names(h, 0, 'deck').length
    answerChoice(h, 0, c => c.value === 1)
    assert.equal(names(h, 0, 'hand').length, handStart + 1, 'choosing Draw 1 draws a card')
    assert.equal(names(h, 0, 'deck').length, deckStart - 1, 'one card left the deck')
  },
}

// ---- modern/870/a -------------------------------------------------------------------------------------------------
// Modern ruling 870: https://compendium.pokegym.net/ruling/870/
// Q: If my opponent mulligans several times during setup, may I choose to take 1 card from the top of my deck, look at it,
// and then decide whether to continue drawing my next mulligan? A: When drawing cards for mulligans you must announce how
// many cards you are going to draw, up to the maximum allowed. If you don't announce a number ahead of time, then you
// must draw the maximum amount. You don't get to look and decide as each card is drawn.
const chooseNumberUpFront: Variant = {
  name: 'rule',
  expected: 'After several mulligans the owner of the extra cards chooses one number up to the maximum before drawing any; choosing one draws exactly one card without looking and continuing.',
  run: t => {
    const g = open(t, { Plain: 7, NonBasic: 33 }, { NonBasic: 14, Plain: 26 })
    beginWithAnn(g)
    placeActive(g, 0); done(g, 0)
    // Bob redraws once and still has no Basic Pokemon (the shuffle leaves the old non-Basic hand on top).
    assert.equal(question(g, 1)?.title, 'No Basic Pokémon', 'Bob has no Basic Pokemon')
    answerChoice(g, 1, c => c.port === 'redraw')
    assert.equal(question(g, 1)?.title, 'No Basic Pokémon', 'Bob still has no Basic Pokemon after the first redraw')
    assert.equal(g.room.game.data.setup!.seats[1].redrawn, 1, 'one redraw was counted')

    // Bob redraws a second time and finally draws a Basic Pokemon.
    g.room.game.shuffle = basicsTop(g)
    answerChoice(g, 1, c => c.port === 'redraw')
    assert.equal(question(g, 1)?.title, 'Put down your Pokémon', 'Bob now has a Basic Pokemon')
    assert.equal(g.room.game.data.setup!.seats[1].redrawn, 2, 'two redraws were counted')
    assert.notEqual(question(g, 0)?.title, 'Extra cards', 'Ann is not asked for extra cards before Bob places his Pokemon')
    placeActive(g, 1); done(g, 1)

    const q = question(g, 0)
    assert.equal(q?.title, 'Extra cards', 'Ann is asked for her extra cards after Bob placed his Pokemon')
    assert.deepEqual(q!.choices.map((c: any) => c.value).toSorted((a: any, b: any) => a - b), [0, 1, 2], 'the numbers up to the maximum of two are offered together')
    const handBefore = names(g, 0, 'hand').length, deckBefore = names(g, 0, 'deck').length
    answerChoice(g, 0, c => c.value === 1)
    assert.equal(names(g, 0, 'hand').length, handBefore + 1, 'choosing one announced one card and drew exactly one')
    assert.equal(names(g, 0, 'deck').length, deckBefore - 1, 'one card left the deck')
    assert.notEqual(question(g, 0)?.title, 'Extra cards', 'Ann is not asked again whether to continue drawing')
  },
}

// ---- modern/871/a -------------------------------------------------------------------------------------------------
// Modern ruling 871: https://compendium.pokegym.net/ruling/871/
// Q: In a sanctioned Tournament, does the player have to show his hand in the event they have no Basics at the start of
// the game? ... A: Yes, you still reveal your hand before you shuffle it back into your deck.
const showHandBeforeRedraw: Variant = {
  name: 'rule',
  expected: 'A player with no Basic Pokemon reveals that hand to the opponent before shuffling it into the deck and redrawing.',
  run: t => {
    const g = open(t, { Plain: 40 }, { NonBasic: 7, Plain: 33 })
    beginWithAnn(g)
    placeActive(g, 0); done(g, 0)
    assert.equal(question(g, 1)?.title, 'No Basic Pokémon', 'Bob has no Basic Pokemon')
    assert.equal(g.all[0].got.filter((m: any) => m.t === 'shown' && m.by === 'Bob').length, 0, 'Bob\'s hand is still hidden before he chooses to redraw')
    g.room.game.shuffle = basicsTop(g)
    answerChoice(g, 1, c => c.port === 'redraw')
    const shown = (g.all[0].got as any[]).filter(m => m.t === 'shown' && m.by === 'Bob')
    assert.ok(shown.length > 0, 'Ann is shown Bob\'s hand')
    assert.ok(shown.at(-1)!.cards.every((c: any) => c.name === 'NonBasic'), 'the shown cards are the hand Bob had')
    const shownAt = g.all[0].got.findIndex((m: any) => m.t === 'shown' && m.by === 'Bob')
    const shuffledAt = g.all[0].got.findIndex((m: any) => m.t === 'log' && m.lines.some((l: any) => /shuffles their whole hand/.test(l.text)))
    assert.ok(shownAt >= 0 && shuffledAt > shownAt, 'the hand is shown before it is shuffled into the deck')
  },
}

// ---- modern/872/a -------------------------------------------------------------------------------------------------
// Modern ruling 872: https://compendium.pokegym.net/ruling/872/
// Q: My opponent MUST put their basic down first before they draw 1 card for my mulligan, right? Say my opponent draws a
// better choice starter Pokemon when I mulligan, are they allowed to switch it out with another from their hand?
// A: They must place their active Pokemon and their prizes before optionally drawing a card for the mulligan. Once
// placed, the active cannot be changed during setup; but you are allowed to add a new Pokemon to your bench, if there is room.
const placeBeforeExtra: Variant = {
  name: 'rule',
  expected: 'Ann must have placed her Active Pokemon and six Prize cards before she may draw a card for Bob\'s mulligan; the drawn Pokemon cannot change her Active but can be added to her Bench.',
  run: t => {
    const g = open(t, { Plain: 7, NonBasic: 6, Better: 1, NonBasic2: 32 }, { NonBasic: 7, Plain: 33 })
    beginWithAnn(g)
    placeActive(g, 0); done(g, 0)
    assert.equal(names(g, 0, 'Prizes').length, 6, 'Ann has set aside her six Prize cards before drawing for the mulligan')
    assert.equal(question(g, 0)?.title, undefined, 'Ann is not asked for extra cards while Bob has not placed his Pokemon')
    assert.equal(question(g, 1)?.title, 'No Basic Pokémon', 'Bob has no Basic Pokemon')
    g.room.game.shuffle = basicsTop(g)
    answerChoice(g, 1, c => c.port === 'redraw')
    assert.notEqual(question(g, 0)?.title, 'Extra cards', 'Ann is still not asked for extra cards before Bob places his Pokemon')
    placeActive(g, 1); done(g, 1)
    const q = question(g, 0)
    assert.equal(q?.title, 'Extra cards', 'Ann is asked for extra cards only after Bob placed his Active Pokemon')
    assert.equal(names(g, 0, 'Prizes').length, 6, 'Ann\'s Prize cards were already laid out')

    answerChoice(g, 0, c => c.value === 1)
    assert.ok(names(g, 0, 'hand').includes('Better'), 'the extra draw found the better Basic Pokemon')
    assert.equal(slot(g, 'Plain', 0), 'active', 'the placed Active Pokemon cannot be changed during setup')
    placeBench(g, 0, 'Better')
    done(g, 0)
    assert.equal(g.room.game.data.setup, undefined, 'setup finishes')
    assert.equal(slot(g, 'Plain', 0), 'active', 'Ann\'s original Active Pokemon is still Active')
    assert.equal(slot(g, 'Better', 0), 'bench', 'the new Basic Pokemon was added to her Bench')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/820/a', variants: [legendDuringSetup] },
  { key: 'modern/821/a', variants: [legendOnlyHand] },
  { key: 'modern/868/a', variants: [betterStarterNoSwitch] },
  { key: 'modern/869/a', variants: [extraCardOptional] },
  { key: 'modern/870/a', variants: [chooseNumberUpFront] },
  { key: 'modern/871/a', variants: [showHandBeforeRedraw] },
  { key: 'modern/872/a', variants: [placeBeforeExtra] },
]

export default scenarios
