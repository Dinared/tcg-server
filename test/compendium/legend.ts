import assert from 'node:assert/strict'
import { BENCH } from '../course.ts'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Pokemon LEGEND and the search cards that look for one.
// Each card below is invented with the wording that the ruling is about: a LEGEND half names the
// other half in the set's own title, so that the two halves meet on the Bench as one Pokemon.

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })

const TWO = (legend: string) => `Put this card from your hand onto your Bench only with the other half of ${legend}.`
const TWO_PRIZES = 'When this Pokemon has been Knocked Out, your opponent takes 2 Prize cards.'

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Next: mon(),
  Zed: mon(),
  BasicLow: mon(undefined, { HP: '60' }),
  'Fire Energy': { Stage: 'Energy' },

  // Search cards that name "a Pokemon", a Basic Pokemon, or (for the backlog) a Retreat Cost or HP.
  'Poke Ball': item('Search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
  Collector: supporter('Search your deck for up to 3 Basic Pokemon, show them to your opponent, and put them into your hand. Shuffle your deck afterward.'),

  // An attack that hits each of the opponent's Pokemon, to Knock a LEGEND Out while it is one Pokemon.
  Spread: mon("[C] Spread: This attack does 140 damage to each of your opponent's Pokemon."),

  // Pt. 827: a LEGEND with no Prize rule of its own.
  'Pair LEGEND (XYZ-1)': mon(`${TWO('Pair LEGEND')} | [C] Tap: 50 damage.`, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Pair LEGEND (XYZ-2)': mon(`${TWO('Pair LEGEND')} | [C] Tap: 50 damage.`, { Stage: 'Legend', HP: '140', Type: 'Fire' }),

  // Pt. 828: a LEGEND whose two Pokemon give 2 Prize cards when Knocked Out.
  'Two LEGEND (TWO-1)': mon(`${TWO('Two LEGEND')} | [C] Tap: 50 damage. | ${TWO_PRIZES}`, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Two LEGEND (TWO-2)': mon(`${TWO('Two LEGEND')} | [C] Tap: 50 damage. | ${TWO_PRIZES}`, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
}

type G = ReturnType<ReturnType<typeof driven>>
const viewer = (g: G, seat: number) => (seat ? g.b : g.a)
const question = (g: G, seat = 0) => g.q(viewer(g, seat))
const zoneKey = (g: G, label: 'Deck' | 'Discard' | 'Prizes') => label === 'Deck' ? g.room.game.rules.deck! : label === 'Discard' ? g.room.game.rules.discard! : g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key
const pile = (g: G, label: 'Deck' | 'Discard' | 'Prizes', seat = 0) => (g.data.seats[seat].piles[zoneKey(g, label)] ?? []).map(c => g.data.prints[c.print].name)
const inPlay = (g: G, seat = 0) => g.data.table.filter(c => c.holder === seat && !c.on)
const cardsIn = (g: G, seat: number, names: string[], zone: string) => g.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')

// modern/827/a — https://compendium.pokegym.net/ruling/827/
// Q: Do Pokemon LEGEND count as one Pokemon or two for purposes of bench space, prizes taken, attack
// effects, Poke-POWERs, Poke-BODYs, and calculating damage?
// A: A Pokemon LEGEND is made up of two Pokemon cards each consisting of 1 half of the Pokemon, but it
// counts as a single Pokemon while in play; one bench space, one prize per KO [unless noted otherwise
// on the card], etc.
// Printing: HS_113 / HS_114 Lugia LEGEND, whose halves read "Put this card from your hand onto your
// Bench only with the other half of Lugia LEGEND."
const onePokemonOnePrize: Variant = {
  name: 'rule',
  expected: 'A Pokemon LEGEND assembled from its two halves counts as one Pokemon in play, uses one Bench space, and its opponent takes one Prize card when it is Knocked Out.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Spread'], {
      a: ['Fire Energy'], hand: ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)'],
      deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'],
    })
    cardsIn(g, 0, ['Zed', 'Zed', 'Zed'], 'Prizes')
    cardsIn(g, 1, ['Zed', 'Zed', 'Zed', 'Zed'], 'Prizes')
    assert.equal(inPlay(g, 0).length, 1, 'Ann starts with just her Active Pokemon in play')

    // Putting one half onto the Bench brings the other half from the hand with it.
    g.put(g.a, 'Pair LEGEND (XYZ-1)', BENCH[0] + 1.98, BENCH[1], true)
    assert.deepEqual(g.a.hand(), [], 'both halves left Ann\'s hand')
    assert.equal(g.data.table.filter(c => c.under).length, 1, 'one half lies under the other')
    assert.equal(inPlay(g, 0).length, 2, 'the two halves count as one Pokemon next to Plain, not two: three cards, two Pokemon')
    const leg = inPlay(g, 0).find(c => g.data.prints[c.print].name.startsWith('Pair LEGEND'))!
    assert.equal(g.slot(g.data.prints[leg.print].name, 0), 'bench', 'the LEGEND takes one Bench space')

    // Bob's attack hits each of Ann's Pokemon for 140, enough to Knock Out the LEGEND (140 HP).
    g.pass(0)
    assert.equal(g.data.turn.seat, 1)
    g.attack('Spread', 1)
    const q = question(g, 0)
    assert.ok(q, 'the LEGEND\'s owner is asked about the Knock Out')
    assert.ok(['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)'].includes(q.title), `the Knocked Out Pokemon is the LEGEND (was ${q.title})`)
    assert.deepEqual(q.choices.map(c => c.port), ['out', 'stays'])
    g.a.do({ do: 'answer', step: q.step, port: 'out' })

    assert.ok(!inPlay(g, 0).some(c => g.data.prints[c.print].name.startsWith('Pair LEGEND')), 'the LEGEND left play as one Pokemon')
    assert.deepEqual(pile(g, 'Discard', 0).toSorted(), ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)'], 'both halves go to the discard pile together')
    assert.equal(inPlay(g, 0).length, 1, 'only Plain, which survives the 140 damage, remains in play')
    assert.equal(pile(g, 'Prizes', 1).length, 3, 'Bob takes exactly one Prize card for the Knocked Out LEGEND')
    assert.equal(pile(g, 'Prizes', 0).length, 3, 'Ann takes no Prize')
  },
}

// modern/828/a — https://compendium.pokegym.net/ruling/828/
// Q: Do the LEGEND cards with two Pokemon on them (i.e. "Entei & Raikou LEGEND", etc.) count as two
// Pokemon while in play?
// A: No, they only count as a single Pokemon when in play, even if your opponent takes 2 Prize cards
// when they are knocked out.
// Printing: UL_090 Entei & Raikou LEGEND, which reads "When this Pokemon has been Knocked Out, your
// opponent takes 2 Prize cards."
const twoPokemonOnOneCard: Variant = {
  name: 'rule',
  expected: 'A LEGEND card with two Pokemon in its name still counts as one Pokemon in play, while its opponent takes 2 Prize cards when it is Knocked Out.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Spread'], {
      a: ['Fire Energy'], hand: ['Two LEGEND (TWO-1)', 'Two LEGEND (TWO-2)'],
      deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'],
    })
    cardsIn(g, 0, ['Zed', 'Zed', 'Zed'], 'Prizes')
    cardsIn(g, 1, ['Zed', 'Zed', 'Zed', 'Zed'], 'Prizes')

    g.put(g.a, 'Two LEGEND (TWO-1)', BENCH[0] + 1.98, BENCH[1], true)
    assert.equal(inPlay(g, 0).length, 2, 'the LEGEND with two Pokemon on it counts as a single Pokemon in play')
    assert.equal(g.data.table.filter(c => c.under).length, 1)

    g.pass(0)
    const bobHandBefore = g.data.seats[1].piles.hand.length
    g.attack('Spread', 1)
    const q = question(g, 0)
    assert.ok(q, 'the LEGEND\'s owner is asked about the Knock Out')
    assert.deepEqual(q.choices.map(c => c.port), ['out', 'stays'])
    g.a.do({ do: 'answer', step: q.step, port: 'out' })

    assert.ok(!inPlay(g, 0).some(c => g.data.prints[c.print].name.startsWith('Two LEGEND')), 'the LEGEND is gone from play')
    assert.deepEqual(pile(g, 'Discard', 0).toSorted(), ['Two LEGEND (TWO-1)', 'Two LEGEND (TWO-2)'])
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Bob takes 2 Prize cards because the card says so')
    assert.equal(g.data.seats[1].piles.hand.length, bobHandBefore + 2, 'Bob took both Prize cards into his hand')
    assert.equal(inPlay(g, 0).length, 1, 'Plain survives the 140 damage of the attack')
  },
}

// modern/1109/a — https://compendium.pokegym.net/ruling/1109/
// Q: Can I use cards that search for a Pokemon, like "Bebe's Search" or "Poke Ball" to get a Pokemon
// LEGEND card from my deck?
// A: Any effect that lets you search your deck or discard pile or do something from your hand with "a
// Pokemon" will let you use that effect on one half of a Pokemon LEGEND set, but not both halves.
// Printing: HGSS1_100 Pokemon Collector (searches "Basic Pokemon"); HGSS era Poke Ball (searches "a Pokemon").
const oneHalfNotBoth: Variant = {
  name: 'rule',
  expected: 'A card that searches the deck for "a Pokemon" can take one half of a Pokemon LEGEND into the hand, and cannot take both halves with that one search.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], {
      hand: ['Poke Ball'], deck: ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)', 'Zed'], bobsDeck: ['Zed'],
    })
    g.play('Poke Ball')
    const q = question(g, 0)
    assert.ok(q?.cards, 'the search asks which card to take')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)', 'Zed'], 'each half of the LEGEND is a Pokemon that the search can find')
    assert.equal(q.most, 1, 'the search is for a single Pokemon')

    const half = q.cards.find(c => c.ok && c.front.name === 'Pair LEGEND (XYZ-1)')!
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [half.id] })
    assert.equal(question(g, 0) ?? null, null, 'the search ends after that one card')
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Pair LEGEND (XYZ-1)'], 'exactly the chosen half was taken')
    assert.deepEqual(pile(g, 'Deck').toSorted(), ['Pair LEGEND (XYZ-2)', 'Zed'], 'the other half stays in the deck: one half, not both halves')
    assert.deepEqual(pile(g, 'Discard'), ['Poke Ball'], 'the search card was discarded after use')

    // Either half can be the one taken.
    const h = driven(CARDS)(t, ['Plain'], ['Zed'], {
      hand: ['Poke Ball'], deck: ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)'], bobsDeck: ['Zed'],
    })
    h.play('Poke Ball')
    const hq = question(h, 0)
    const other = hq?.cards?.find(c => c.ok && c.front.name === 'Pair LEGEND (XYZ-2)')
    assert.ok(other, 'the second half can be chosen as well')
    h.a.do({ do: 'answer', step: hq!.step, port: 'pick', ids: [other.id] })
    assert.deepEqual(h.a.hand().map(c => c.front.name), ['Pair LEGEND (XYZ-2)'], 'the other half was taken alone')
    assert.deepEqual(pile(h, 'Deck'), ['Pair LEGEND (XYZ-1)'], 'the first half stayed in the deck')
  },
}

// modern/1113/a — https://compendium.pokegym.net/ruling/1113/
// Q: Can I use "Pokemon Collector" to choose Pokemon LEGEND cards as part of the 3 Basic Pokemon I
// search for in my deck?
// A: No, because Pokemon Collector only lets you choose Basic Pokemon. Pokemon LEGEND are considered
// "Unevolved Pokemon" when in play, but they are not considered "Basic Pokemon".
// Printing: HGSS1_97 Pokemon Collector: "Search your deck for up to 3 Basic Pokemon, show them to your
// opponent, and put them into your hand. Shuffle your deck afterward."
const collectorNotBasic: Variant = {
  name: 'rule',
  expected: 'Pokemon Collector cannot choose either half of a Pokemon LEGEND among the Basic Pokemon it searches for; the two halves stay in the deck while a real Basic Pokemon is taken.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], {
      hand: ['Collector'], deck: ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)', 'BasicLow'], bobsDeck: ['Zed'],
    })
    g.play('Collector')
    const q = question(g, 0)
    assert.ok(q?.cards, 'the search asks which cards to take')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['BasicLow'], 'only the Basic Pokemon can be chosen')
    assert.deepEqual(q.cards.filter(c => !c.ok).map(c => c.front.name).toSorted(), ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)'], 'both LEGEND halves are shown, but cannot be chosen')

    const pick = q.cards.find(c => c.ok)!
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [pick.id] })
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['BasicLow'], 'the Basic Pokemon went into the hand')
    assert.deepEqual(pile(g, 'Deck').toSorted(), ['Pair LEGEND (XYZ-1)', 'Pair LEGEND (XYZ-2)'], 'neither LEGEND half was taken')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/827/a', variants: [onePokemonOnePrize] },
  { key: 'modern/828/a', variants: [twoPokemonOnOneCard] },
  { key: 'modern/1109/a', variants: [oneHalfNotBoth] },
  { key: 'modern/1113/a', variants: [collectorNotBasic] },
]

export default scenarios
