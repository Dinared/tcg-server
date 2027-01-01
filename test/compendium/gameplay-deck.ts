import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about deck construction/legality and card names, 771-785, 1520, 1614, 1989,
// 1828, 1739, 1740, 1798 and 2235.
//
// Most of these are deck-construction legality rulings. Production has no deck-construction
// validator: Editor.legal only checks whether a card's set or Legal field is allowed by a format,
// including that format's Banned and Restricted lists, and nothing counts copies per card name or
// enforces card release dates or physical card formats. Those rulings remain blocked in the
// rollout backlog rather than being tested through a private helper or a weakened substitute.
//
// The rulings that are backed by production behavior and tested here are 1798 (evolution name
// matching) and 1828 (Pokemon ex naming in card effects).

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Colorless', 'Retreat Cost': '1', Text, ...more })

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon('[C] Tap: 50 damage.', { HP: '200', Type: 'Fire' }),
  Guard: mon('[C] Tap: 10 damage.'),
  Pad: mon('[C] Tap: 10 damage.'),
  'Fire Energy': { Stage: 'Energy' },

  // 1798: Unown [V] from the old series is a different card name from Unown V, the card that
  // Unown VSTAR evolves from.
  'Unown [V]': mon('[P] Hidden Power: 10 damage.', { HP: '90', Type: 'Psychic' }),
  'Unown V': mon('[P] Shady Stamp: 30 damage.', { HP: '180', Type: 'Psychic', 'Retreat Cost': '1', Stage: 'Basic (V)' }),
  'Unown VSTAR': mon('[P] Tri Power: 70x damage.', { HP: '270', Type: 'Psychic', Stage: 'VSTAR - Unown V' }),

  // 1828: the three Pokemon ex kinds. Original EX-series Pokemon ex have Stage "... (ex)" like
  // modern Pokemon ex; Pokemon-EX have Stage "... (EX)".
  'Old Ex': mon('[P] Tap: 10 damage.', { HP: '150', Type: 'Psychic', Stage: 'Stage 2 (ex) - Kirlia', 'Retreat Cost': '2' }),
  'New Ex': mon('[C] Tap: 10 damage.', { HP: '220', Type: 'Fire', Stage: 'Basic (ex)', RegMark: 'G' }),
  'Old EX': mon('[C] Tap: 10 damage.', { HP: '180', Type: 'Water', Stage: 'Basic (EX)' }),

  // 1828: an older wording that says "Pokemon-ex", a modern wording that says "Pokemon ex", and
  // the case-sensitive "Pokemon-EX" wording.
  'Old Ex Wording': mon("[C] Call Out: This attack does 50 damage to each of your opponent's Pokemon-ex.", { HP: '200', Type: 'Fire', 'Retreat Cost': '0' }),
  'Modern Ex Wording': mon("[C] Call Out: This attack does 50 damage to each of your opponent's Pokemon ex.", { HP: '200', Type: 'Fire', 'Retreat Cost': '0' }),
  'Dash EX Wording': mon("[C] Call Out: This attack does 50 damage to each of your opponent's Pokemon-EX.", { HP: '200', Type: 'Fire', 'Retreat Cost': '0' }),
  'Box Search': { Stage: 'Trainer - Item', Text: 'Search your deck for a Pokemon that has a Rule Box, reveal it, and put it into your hand. Then, shuffle your deck.' },
  'No Box Search': { Stage: 'Trainer - Item', Text: "Search your deck for a Pokemon that doesn't have a Rule Box, reveal it, and put it into your hand. Then, shuffle your deck." },

  // 2235: XY Mega Evolution Pokemon carry a Stage beginning "Mega"; SV Mega Evolution ex are
  // ordinary Stages with the "(Mega)" trait and the "(ex)" Stage marker.
  'Mega Old': mon('[P] Tap: 10 damage.', { HP: '210', Type: 'Psychic', Stage: 'Mega - Kirlia-EX', 'Retreat Cost': '1' }),
  'Mega New': mon('[P] Tap: 10 damage.', { HP: '310', Type: 'Psychic', Stage: 'Basic (ex) (Mega)', RegMark: 'J', 'Retreat Cost': '1' }),
  'Mega Old Call': mon("[P] Call: This attack does 50 damage to each of your opponent's Mega Evolution Pokemon.", { HP: '200', Type: 'Psychic' }),
  'Mega New Call': mon("[P] Call: This attack does 50 damage to each of your opponent's Mega Evolution Pokemon ex.", { HP: '200', Type: 'Psychic' }),
  'Psychic Energy': { Stage: 'Energy' },
}

// ---- modern/1798/a -----------------------------------------------------------------------------------------------
// Modern ruling 1798: https://compendium.pokegym.net/ruling/1798/
// Q: Can I evolve my Unown [V] from the Neo or Diamond & Pearl series into Unown VSTAR?
// A: No, you cannot. Unown [V] is a different card name than Unown V.
// Printings: SWSH12_66 (Unown VSTAR, Stage "VSTAR - Unown V"), SWSH12_65 (Unown V), DP6_79 (Unown [V]).
const unownNameMismatch: Variant = {
  name: 'rule',
  expected: 'Unown [V] cannot evolve into Unown VSTAR because "Unown [V]" is a different card name from "Unown V", while a Unown V in play can evolve into Unown VSTAR.',
  run: t => {
    // Refusal: the old Unown [V] is not the card Unown VSTAR evolves from.
    const g = driven(CARDS)(t, ['Unown [V]'], ['Guard'], { hand: ['Unown VSTAR'], deck: Array(10).fill('Pad'), bobsDeck: Array(10).fill('Pad') })
    const oldUnown = g.card('Unown [V]')!
    const star = g.a.hand().find(c => c.front.name === 'Unown VSTAR')!
    assert.equal(g.slot('Unown [V]'), 'active', 'Unown [V] is in the Active Spot')
    assert.equal(g.data.turn.n, 3, 'it is past Ann\'s first turn')
    g.a.got = []
    g.a.do({ do: 'evolve', id: star.id, on: oldUnown.id })
    assert.match(g.notices(g.a).at(-1) ?? '', /Unown VSTAR evolves from Unown V, not from Unown \[V\]/, 'the evolution is refused because the card names differ')
    assert.ok(g.a.hand().some(c => c.id === star.id), 'the refused Unown VSTAR stays in Ann\'s hand')
    assert.ok(!g.data.table.some(c => g.data.prints[c.print].name === 'Unown VSTAR'), 'no Unown VSTAR came into play')
    assert.equal(g.slot('Unown [V]'), 'active', 'Unown [V] is still the Active Pokemon')

    // Control: the same card evolves correctly onto a Pokemon whose name really is Unown V.
    const control = driven(CARDS)(t, ['Unown V'], ['Guard'], { hand: ['Unown VSTAR'], deck: Array(10).fill('Pad'), bobsDeck: Array(10).fill('Pad') })
    const unownV = control.card('Unown V')!
    const star2 = control.a.hand().find(c => c.front.name === 'Unown VSTAR')!
    control.a.got = []
    control.a.do({ do: 'evolve', id: star2.id, on: unownV.id })
    assert.deepEqual(control.notices(control.a), [], 'the matching evolution is not refused')
    assert.equal(control.slot('Unown VSTAR'), 'active', 'Unown VSTAR is now the Active Pokemon')
    assert.ok(!control.a.hand().some(c => c.id === star2.id), 'Unown VSTAR left the hand')
    assert.equal(control.data.table.find(c => c.id === unownV.id)?.under, true, 'Unown V lies under Unown VSTAR')
  },
}

// ---- modern/1828/a -----------------------------------------------------------------------------------------------
// Modern ruling 1828: https://compendium.pokegym.net/ruling/1828/
// Text: Here's some info regarding Pokemon ex:
// • Older cards that refer to Pokemon-ex should include modern Pokemon ex. Pokemon-ex and Pokemon ex
//   are the same. For example, "Gardevoir ex" from EX Sandstorm has the same name as "Gardevoir ex"
//   from Scarlet & Violet.
// • Pokemon ex from the SV series have a Rule Box, but Pokemon ex from the original EX series do
//   not have a Rule Box.
// • Pokemon ex are not Pokemon-EX. For example, "Gardevoir ex" from Scarlet & Violet does not have
//   the same name as "Gardevoir-EX" from XY-Primal Clash. Case-sensitivity matters.
// Printings: SS_96, SV1_86, XY5_105.
// The card-effect name matching below covers Pokemon-ex/Pokemon ex/Pokemon-EX equivalence. The
// Rule Box bullet is the separate "ruleBox" variant below: original EX-series Pokemon ex have no
// Rule Box while SV-era Pokemon ex do.
const exNames: Variant = {
  name: 'rule',
  expected: 'Wording that refers to Pokemon-ex or Pokemon ex matches both an original EX-series Pokemon-ex and a modern Pokemon ex, and not a Pokemon-EX; wording that refers to Pokemon-EX matches only Pokemon-EX.',
  run: t => {
    const room = (attacker: string) => {
      const g = driven(CARDS)(t, [attacker], ['Guard', 'Old Ex', 'New Ex', 'Old EX'], {
        a: ['Fire Energy'], deck: Array(10).fill('Pad'), bobsDeck: Array(10).fill('Pad'),
      })
      g.attack('Call Out')
      assert.equal(g.q(g.a) ?? null, null, 'the attack resolves without asking a question')
      return g
    }

    // Older wording "Pokemon-ex" includes modern Pokemon ex and excludes Pokemon-EX.
    const old = room('Old Ex Wording')
    assert.equal(old.harm('Old Ex', 1), 50, 'an original EX-series Pokemon-ex is hit')
    assert.equal(old.harm('New Ex', 1), 50, 'a modern Pokemon ex is included by the older wording')
    assert.equal(old.harm('Old EX', 1), 0, 'a Pokemon-EX is not a Pokemon-ex')
    assert.equal(old.harm('Guard', 1), 0, 'a plain Pokemon is not hit')

    // Modern wording "Pokemon ex" likewise includes original EX-series Pokemon-ex and excludes Pokemon-EX.
    const modern = room('Modern Ex Wording')
    assert.equal(modern.harm('Old Ex', 1), 50, 'an original EX-series Pokemon-ex is hit')
    assert.equal(modern.harm('New Ex', 1), 50, 'a modern Pokemon ex is hit')
    assert.equal(modern.harm('Old EX', 1), 0, 'a Pokemon-EX is not a Pokemon ex')

    // "Pokemon-EX" is a different, case-sensitive name: only Pokemon-EX is hit.
    const dash = room('Dash EX Wording')
    assert.equal(dash.harm('Old EX', 1), 50, 'a Pokemon-EX is hit by Pokemon-EX wording')
    assert.equal(dash.harm('Old Ex', 1), 0, 'an original EX-series Pokemon-ex is not a Pokemon-EX')
    assert.equal(dash.harm('New Ex', 1), 0, 'a modern Pokemon ex is not a Pokemon-EX')
  },
}

const exRuleBox: Variant = {
  name: 'ruleBox',
  expected: 'An original EX-series Pokemon ex has no Rule Box, while an SV-era Pokemon ex and a Pokemon-EX do: a search for a Pokemon without a Rule Box finds the original Pokemon ex, and a search for one with a Rule Box does not.',
  run: t => {
    const found = (search: string) => {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: [search], deck: ['Old Ex', 'New Ex', 'Old EX', 'Guard'], bobsDeck: Array(8).fill('Pad') })
      g.play(search)
      const q = g.q(g.a)
      assert.ok(q?.cards, `${search} asks which card to take from the deck`)
      return q.cards.filter(c => c.ok).map(c => c.front.name).toSorted()
    }
    assert.deepEqual(found('No Box Search'), ['Guard', 'Old Ex'], 'an original EX-series Pokemon ex has no Rule Box; an SV Pokemon ex and a Pokemon-EX do')
    assert.deepEqual(found('Box Search'), ['New Ex', 'Old EX'], 'an SV Pokemon ex and a Pokemon-EX have a Rule Box; original EX-series Pokemon ex do not')
  },
}

// ---- modern/2235/a -----------------------------------------------------------------------------------------------
// Modern ruling 2235: https://compendium.pokegym.net/ruling/2235/
// Text: Mega Evolution Pokemon ex are not the same as Mega Evolution Pokemon-EX from the XY series, and they do
// not interact with cards from the XY series that refer to "Mega Evolution Pokemon". Likewise, cards from the
// Mega Evolution series that refer to "Mega Evolution Pokemon" do not interact with cards from the XY series.
// All the cards from the XY series are referring to the Stage of the Pokemon (MEGA); since Mega Evolution Pokemon
// ex from the ME series are Basic, Stage 1, or Stage 2, they don't count.
const megaErasApart: Variant = {
  name: 'rule',
  expected: 'XY wording about a Mega Evolution Pokemon hits only an XY Stage "Mega" Pokemon and not an SV Mega Evolution ex, while wording about a Mega Evolution Pokemon ex hits only an SV Mega Evolution ex and not an XY Mega Evolution Pokemon.',
  run: t => {
    const room = (attacker: string) => {
      const g = driven(CARDS)(t, [attacker], ['Guard', 'Mega Old', 'Mega New'], {
        a: ['Psychic Energy'], deck: Array(10).fill('Pad'), bobsDeck: Array(10).fill('Pad'),
      })
      g.attack('Call')
      assert.equal(g.q(g.a) ?? null, null, 'the attack resolves without asking a question')
      return g
    }
    const old = room('Mega Old Call')
    assert.equal(old.harm('Mega Old', 1), 50, 'XY wording hits an XY Mega Evolution Pokemon')
    assert.equal(old.harm('Mega New', 1), 0, 'XY wording does not hit an SV Mega Evolution ex')
    assert.equal(old.harm('Guard', 1), 0, 'XY wording does not hit a plain Pokemon')

    const modern = room('Mega New Call')
    assert.equal(modern.harm('Mega New', 1), 50, 'SV wording hits an SV Mega Evolution ex')
    assert.equal(modern.harm('Mega Old', 1), 0, 'SV wording does not hit an XY Mega Evolution Pokemon')
    assert.equal(modern.harm('Guard', 1), 0, 'SV wording does not hit a plain Pokemon')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/1798/a', variants: [unownNameMismatch] },
  { key: 'modern/1828/a', variants: [exNames, exRuleBox] },
  { key: 'modern/2235/a', variants: [megaErasApart] },
]

export default scenarios
