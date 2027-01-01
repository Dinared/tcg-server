import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Abilities in general.

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({
  Stage: 'Basic', HP: '150', Type: 'Fire', 'Retreat Cost': '1', Text, ...more,
})

type G = ReturnType<ReturnType<typeof driven>>

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Zed: mon(),
  Drawer: mon('Ability: Single Draw. Once during your turn, you may draw a card. | [C] Tap: 10 damage.'),
  Many: mon('Ability: Many Draw. As often as you like during your turn, you may draw a card. | [C] Tap: 10 damage.'),
  Limited: mon("Ability: Single Draw. Once during your turn, you may draw a card. You can't use more than 1 Single Draw Ability each turn. | [C] Tap: 10 damage."),
  Seeker: mon('Ability: Seek. Once during your turn, you may search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck. | [C] Tap: 10 damage.'),
}

/** Uses the Ability on Ann's card and answers its optional confirmation. */
const activate = (g: G, id: string) => {
  g.a.do({ do: 'ability', id })
  const q = g.q(g.a)
  const power = q?.choices?.find((c: any) => c.port === 'power')
  if (q && power) g.a.do({ do: 'answer', step: q.step, port: power.port, value: power.value })
}

// ---- modern/1/a ---------------------------------------------------------------------------------------------------
// Modern ruling 1: https://compendium.pokegym.net/ruling/1/
// Q: Can I use the "Pokemon Power" [or Ability] of a Benched Pokemon?
// A: Yes.
const benchedAbility: Variant = {
  name: 'rule',
  expected: 'A Benched Pokemon with an Ability can use it: the Ability is offered on the Bench and draws a card.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Drawer'], ['Zed'], { deck: ['Zed', 'Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const drawer = g.card('Drawer')!
    assert.equal(g.slot('Drawer'), 'bench', 'Drawer is on the Bench')
    const ways = g.game.availability(0).options[drawer.id]?.activate ?? []
    assert.ok(ways.length > 0, 'the Benched Pokemon\'s Ability is offered')
    const before = g.a.hand().length
    activate(g, drawer.id)
    assert.equal(g.q(g.a) ?? null, null, 'no question remains')
    assert.equal(g.a.hand().length, before + 1, 'the Benched Pokemon\'s Ability drew a card')
  },
}

// ---- modern/2/a ---------------------------------------------------------------------------------------------------
// Modern ruling 2: https://compendium.pokegym.net/ruling/2/
// Q: Can Pokemon Powers [or Ability] be used all the time?
// A: Each Power [or Ability] tells you specifically when or how often it can be used.
const abilityTiming: Variant = {
  name: 'rule',
  expected: 'A "once during your turn" Ability can be used only once that turn, while an "as often as you like during your turn" Ability can be used more than once in the same turn.',
  run: t => {
    // Once during your turn: the second use is refused.
    const once = driven(CARDS)(t, ['Plain', 'Drawer'], ['Zed'], { deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const drawer = once.card('Drawer')!
    const before = once.a.hand().length
    activate(once, drawer.id)
    assert.equal(once.a.hand().length, before + 1, 'the once-per-turn Ability drew a card')
    once.a.got = []
    activate(once, drawer.id)
    assert.match(once.notices(once.a).at(-1) ?? '', /used this turn/, 'the second use is refused')
    assert.equal(once.a.hand().length, before + 1, 'nothing more was drawn')

    // As often as you like during your turn: two uses are both allowed.
    const often = driven(CARDS)(t, ['Plain', 'Many'], ['Zed'], { deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const many = often.card('Many')!
    const start = often.a.hand().length
    activate(often, many.id)
    activate(often, many.id)
    assert.equal(often.a.hand().length, start + 2, 'the as-often-as-you-like Ability was used twice in one turn')
  },
}

// ---- modern/3/a ---------------------------------------------------------------------------------------------------
// Modern ruling 3: https://compendium.pokegym.net/ruling/3/
// Q: Can you use Pokemon Powers [or Ability] that can be used "anytime" while the effect of another power is in progress?
// A: No.
// The pending effect is another Pokemon's Ability (Seeker's search), which waits for a card choice.
const abilityWhilePending: Variant = {
  name: 'rule',
  expected: 'While another Pokemon\'s Ability search is waiting for its card choice, a second Ability cannot be used; after the choice is answered, the second Ability can be used.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Drawer', 'Seeker'], ['Zed'], { deck: ['Plain', 'Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const drawer = g.card('Drawer')!
    const seeker = g.card('Seeker')!
    const before = g.a.hand().length

    // Seeker's Ability starts a search that waits for a card choice.
    activate(g, seeker.id)
    const q = g.q(g.a)
    assert.ok(q?.cards, 'the Seeker Ability asks for a card and is in progress')
    assert.equal(g.a.hand().length, before, 'no card has been put into hand yet')

    // Control: while the search waits, the second Ability is refused with the pending-effect notice.
    g.a.got = []
    activate(g, drawer.id)
    assert.match(g.notices(g.a).at(-1) ?? '', /Seek is not done yet/, 'the second Ability is refused while the search is in progress')
    assert.equal(g.a.hand().length, before, 'the second Ability did not draw a card while refused')

    // Answer the search question; the effect is now over.
    const pick = q!.cards.find(c => c.ok)!
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [pick.id] })
    assert.equal(g.q(g.a) ?? null, null, 'the search effect finished')
    assert.equal(g.a.hand().length, before + 1, 'the search put one card into hand')
    const afterSearch = g.a.hand().length
    activate(g, drawer.id)
    assert.equal(g.a.hand().length, afterSearch + 1, 'the second Ability works once the earlier effect is finished')
  },
}

// ---- modern/4/a ---------------------------------------------------------------------------------------------------
// Modern ruling 4: https://compendium.pokegym.net/ruling/4/
// Q: If I have 2 of the same Pokemon in play that have a Pokemon Power [or Ability], can I use that power twice?
// What powers wouldn't be useable twice, or more for that matter?
// A: Sure, depends on the particular power though. If you had two Muks for example, then only one power is necessary.
const twoCopiesAbility: Variant = {
  name: 'rule',
  expected: 'Two copies of a once-per-turn Ability can each be used once in the same turn, while two copies of an Ability limited to one use with that name can be used only once in total.',
  run: t => {
    // Two copies of the same once-per-turn Ability: each copy can be used once.
    const g = driven(CARDS)(t, ['Plain', 'Drawer', 'Drawer'], ['Zed'], { deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const drawers = g.data.table.filter(c => g.data.prints[c.print].name === 'Drawer')
    assert.equal(drawers.length, 2, 'two copies of the same Pokemon are in play')
    const before = g.a.hand().length
    activate(g, drawers[0].id)
    assert.equal(g.a.hand().length, before + 1, 'the first copy drew a card')
    activate(g, drawers[1].id)
    assert.equal(g.a.hand().length, before + 2, 'the second copy also drew a card in the same turn')
    g.a.got = []
    activate(g, drawers[1].id)
    assert.match(g.notices(g.a).at(-1) ?? '', /used this turn/, 'the second copy cannot be used twice')
    assert.equal(g.a.hand().length, before + 2, 'no extra card was drawn')

    // Two copies whose own wording allows only one Ability with that name each turn: one use in total.
    const limited = driven(CARDS)(t, ['Plain', 'Limited', 'Limited'], ['Zed'], { deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const copies = limited.data.table.filter(c => limited.data.prints[c.print].name === 'Limited')
    assert.equal(copies.length, 2, 'two copies of the limited Pokemon are in play')
    const start = limited.a.hand().length
    activate(limited, copies[0].id)
    assert.equal(limited.a.hand().length, start + 1, 'the first copy drew a card')
    limited.a.got = []
    activate(limited, copies[1].id)
    assert.match(limited.notices(limited.a).at(-1) ?? '', /Another Single Draw has been used this turn/, 'the second copy is refused because one Ability with that name was used')
    assert.equal(limited.a.hand().length, start + 1, 'the second copy drew no card')
  },
}

// ---- modern/5/a is blocked, see the batch report -------------------------------------------------------------
// The ruling is about a player announcing an Ability to the opponent; the server has no separate
// declaration/announcement step and only models the explicit ability command resolving its effect.

const scenarios: Scenario[] = [
  { key: 'modern/1/a', variants: [benchedAbility] },
  { key: 'modern/2/a', variants: [abilityTiming] },
  { key: 'modern/3/a', variants: [abilityWhilePending] },
  { key: 'modern/4/a', variants: [twoCopiesAbility] },
]

export default scenarios
