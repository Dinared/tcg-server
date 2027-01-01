import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Trainers in general.

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({
  Stage: 'Basic', HP: '150', Type: 'Fire', 'Retreat Cost': '1', Text, ...more,
})
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const tool = (Text = 'The Pokemon this card is attached to gets +20 HP.') => ({ Stage: 'Trainer - Pokemon Tool', Text })

type G = ReturnType<ReturnType<typeof driven>>

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Next: mon(),
  Zed: mon(),
  Pad1: mon(),
  Pad2: mon(),
  Pad3: mon(),
  Chosen: mon(),
  'Fire Energy': { Stage: 'Energy' },
  Ultra: item('Discard 2 cards from your hand. Search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
  Defender: { Stage: 'Trainer - Item', Text: "Attach Defender to 1 of your Pokemon. Discard this card at the end of your opponent's next turn. Any damage done to the Pokemon Defender is attached to by attacks is reduced by 20 (after applying Weakness and Resistance)." },
  Tool: tool(),
  'Old Tool': { Stage: 'Trainer - Item - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +20 HP.' },
  'New Tool': tool('The Pokemon this card is attached to gets +30 HP.'),
  'Item Search': item('Search your deck for an Item card, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'Tool Search': item('Search your deck for a Pokemon Tool card, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'Trainer Search': item('Search your deck for a Trainer card, reveal it, and put it into your hand. Then, shuffle your deck.'),
  TwoSearch: supporter('Search your deck for an Item card, reveal it, and put it into your hand. Then, shuffle your deck. Draw 2 cards.'),
  FindMon: item('Search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
  'Old Switch': item("Switch 1 of your opponent's Benched Pokemon with their Active Pokemon."),
  'New Switch': item("Switch in 1 of your opponent's Benched Pokemon to the Active Spot."),
}

const names = (g: G, zone: string, seat = 0) => g.pile(zone, seat)

// ---- modern/916/a -------------------------------------------------------------------------------------------------
// Modern ruling 916: https://compendium.pokegym.net/ruling/916/
// Q: What's the proper way to play a Trainer like Ultra Ball?
// A: When playing a Trainer you first put it onto the playing field (not directly into the Discard Pile). Then you do
// what the card says, such as discarding two cards (those go into the Discard Pile right away), searching your Deck,
// showing the selected Pokemon to your opponent before putting it directly into your hand, shuffling your Deck, etc.
// Finally, after everything is done, put the Trainer card into the Discard Pile.
// Printing: XY2_99 (Ultra Ball).
const trainerSequence: Variant = {
  name: 'rule',
  expected: 'Ultra Ball is on the field and not in the discard pile while it resolves; the two discarded cards go to the discard pile at once; the chosen Pokemon is shown to the opponent and put into the hand; the deck is shuffled after that; and the Trainer itself is discarded last.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Ultra', 'Pad1', 'Pad2', 'Pad3'], deck: ['Chosen', 'Zed', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    let shuffles = 0, chosenInHandAtShuffle: boolean | undefined, ultraInDiscardAtShuffle: boolean | undefined
    const original = g.game.shuffle
    g.game.shuffle = (cards: any[]) => {
      shuffles++
      chosenInHandAtShuffle = names(g, 'hand').includes('Chosen')
      ultraInDiscardAtShuffle = names(g, 'Discard').includes('Ultra')
      return original(cards)
    }

    g.play('Ultra')
    let q = g.q(g.a)
    assert.equal(q?.title, 'Ultra', 'the first action asks for the two cards to discard')
    assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'Ultra'), 'Ultra Ball is on the field while resolving')
    assert.deepEqual(names(g, 'Discard'), [], 'Ultra Ball is not in the discard pile yet')
    const cost = q!.cards!.filter(c => c.ok && ['Pad1', 'Pad2'].includes(c.front.name)).map(c => c.id)
    assert.equal(cost.length, 2, 'two cards are chosen to discard')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: cost })
    q = g.q(g.a)
    assert.equal(q?.title, 'Ultra', 'the next action asks for the Pokemon from the deck')
    assert.deepEqual(names(g, 'Discard').toSorted(), ['Pad1', 'Pad2'], 'the discarded cards went to the discard pile immediately')
    assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'Ultra'), 'Ultra Ball is still on the field during the search')
    assert.equal(g.q(g.b) ?? null, null, 'the opponent is not asked about the deck')

    const chosen = q!.cards!.find(c => c.ok && c.front.name === 'Chosen')
    assert.ok(chosen, 'Chosen can be searched from the deck')
    g.b.got = []
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [chosen.id] })
    assert.ok(names(g, 'hand').includes('Chosen'), 'the searched Pokemon is in Ann\'s hand')
    assert.deepEqual(names(g, 'Discard').toSorted(), ['Pad1', 'Pad2', 'Ultra'], 'Ultra Ball went to the discard pile after its actions')
    assert.ok(!g.data.table.some(c => g.data.prints[c.print].name === 'Ultra'), 'Ultra Ball is no longer on the field')
    assert.equal(shuffles, 1, 'the deck was shuffled after the search')
    assert.equal(chosenInHandAtShuffle, true, 'the chosen Pokemon is already in the hand when the deck is shuffled')
    assert.equal(ultraInDiscardAtShuffle, false, 'Ultra Ball is still not in the discard pile when the deck is shuffled')
    const shown = g.b.got.filter((m: any) => m.t === 'shown')
    assert.ok(shown.some((m: any) => m.cards.some((c: any) => c.name === 'Chosen')), 'the selected Pokemon was shown to the opponent')
    assert.ok(g.b.got.some((m: any) => m.t === 'log' && m.lines.some((l: any) => /reveals and moves Chosen/.test(l.text))), 'the opponent sees the reveal in the log')
  },
}

// ---- modern/917/a -------------------------------------------------------------------------------------------------
// Modern ruling 917: https://compendium.pokegym.net/ruling/917/
// Q: Can a Pokemon Tool be attached to a Pokemon that already has another trainer card (Defender, Plus Power, etc...)
// attached to it? A: Yes you could attach a tool to a Pokemon that had another trainer on it (as long as it isn't a Tool as well).
const toolWithOtherTrainer: Variant = {
  name: 'rule',
  expected: 'A Pokemon Tool can be attached to a Pokemon that already has the old non-Tool Trainer Defender attached to it, while a second Pokemon Tool cannot be attached.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Defender', 'Tool', 'Tool'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const active = g.card('Plain')!
    const defender = g.a.hand().find(c => c.front.name === 'Defender')!
    const tools = g.a.hand().filter(c => c.front.name === 'Tool')
    assert.equal(tools.length, 2, 'two Tool cards are in hand')

    // Defender is a Trainer card attached to the Pokemon but is not a Pokemon Tool.
    g.a.do({ do: 'attach', ids: [defender.id], to: active.id })
    assert.equal(g.data.table.find(c => c.id === defender.id)?.on, active.id, 'the non-Tool Trainer Defender is attached to the Pokemon')
    g.a.do({ do: 'attach', ids: [tools[0].id], to: active.id })
    assert.equal(g.data.table.find(c => c.id === tools[0].id)?.on, active.id, 'the Pokemon Tool is attached to a Pokemon that has Defender on it')
    assert.deepEqual(g.notices(g.a), [], 'attaching the Tool alongside Defender is legal')

    // Control: Defender is not a Tool, but a second Pokemon Tool still cannot be attached.
    g.a.got = []
    g.a.do({ do: 'attach', ids: [tools[1].id], to: active.id })
    assert.match(g.notices(g.a).at(-1) ?? '', /Plain has a tool already/, 'a second Pokemon Tool is refused')
    assert.ok(g.a.hand().some(c => c.id === tools[1].id), 'the refused second Tool stays in hand')
    assert.equal(g.data.table.filter(c => c.on === active.id).length, 2, 'only Defender and one Tool remain attached')
  },
}

// ---- modern/1814/a ------------------------------------------------------------------------------------------------
// Modern ruling 1814: https://compendium.pokegym.net/ruling/1814/
// Text: Beginning with the Scarlet & Violet expansion, "Pokemon Tool" will be its own category of Trainer card;
// Pokemon Tool cards will no longer be printed as Item cards. Pokemon Tool cards from all previous series will
// receive errata to align with these changes.
const oldToolNotItem: Variant = {
  name: 'rule',
  expected: 'An old-style Tool printed as "Trainer - Item - Pokemon Tool" is not found by an Item-card search, while it is still found by a Pokemon Tool search and a Trainer search.',
  run: t => {
    const found = (search: string) => {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: [search], deck: ['Old Tool', 'New Tool', 'FindMon', 'Zed'], bobsDeck: Array(8).fill('Zed') })
      g.play(search)
      const q = g.q(g.a)
      assert.ok(q?.cards, `${search} asks which card to take from the deck`)
      return q.cards.filter(c => c.ok).map(c => c.front.name).toSorted()
    }
    assert.deepEqual(found('Item Search'), ['FindMon'], 'the old-style Tool is not an Item card, nor is the modern Tool')
    assert.deepEqual(found('Tool Search'), ['New Tool', 'Old Tool'], 'both the old-style and modern Tools are Pokemon Tool cards')
    assert.deepEqual(found('Trainer Search'), ['FindMon', 'New Tool', 'Old Tool'], 'the old-style Tool is still a Trainer card')
  },
}

// ---- modern/1823/a -------------------------------------------------------------------------------------------------
// Modern ruling 1823: https://compendium.pokegym.net/ruling/1823/
// Text: Beginning with the Scarlet & Violet expansion, cards like Pokemon Catcher will now say "switch in 1 of your
// opponent's Benched Pokemon" to make it clear that the effect is on the Benched Pokemon. Likewise, the phrase "switch
// out" will be used if the effect is on the Active Pokemon. Older prints of these cards with different text that have
// the same game effect will therefore remain legal.
// Printings: SV1_187, SWSH1_175, SM1_126, BW2_95, XY0_36.
const switchWording: Variant = {
  name: 'rule',
  expected: 'Both the older "switch 1 of your opponent\'s Benched Pokemon with their Active Pokemon" wording and the newer "switch in 1 of your opponent\'s Benched Pokemon" wording switch the opponent\'s Benched Pokemon into the Active Spot.',
  run: t => {
    for (const card of ['Old Switch', 'New Switch']) {
      const g = driven(CARDS)(t, ['Plain'], ['Zed', 'Next'], { hand: [card], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
      g.play(card)
      const q = g.q(g.a)
      if (q?.cards) {
        const next = q.cards.find(c => c.ok && c.front.name === 'Next')
        assert.ok(next, 'the only Benched Pokemon can be chosen')
        g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [next.id] })
      }
      assert.equal(g.slot('Next', 1), 'active', `${card}: the opponent's Benched Pokemon is now Active`)
      assert.equal(g.slot('Zed', 1), 'bench', `${card}: the old Active Pokemon moved to the Bench`)
      assert.deepEqual(names(g, 'Discard'), [card], `${card}: the Trainer went to the discard pile`)
    }
  },
}

// ---- modern/921/a, modern/923/a and modern/928/a are blocked, see the batch report -------------------------------
// Technical Machine cards are classified as tool kind and the engine allows only one tool kind on a Pokemon,
// so attaching two Technical Machines (or two copies of the same one) to one Pokemon is refused. Reproduced:
// attaching TM1 then TM2 to Plain says "Plain has a tool already". 923 also needs both TMs attached to test
// that only one attack can then be used that turn.

// ---- modern/922/a -------------------------------------------------------------------------------------------------
// Modern ruling 922: https://compendium.pokegym.net/ruling/922/
// Q: Can you choose the order of effects when playing a Tag Team Supporter, or do you have to do them in the order
// stated on the card? A: You must do them in the order stated on the card. However, you don't have to meet the criteria
// for the first effect in order to do the second effect; for example, if the first effect says to search your deck but
// you don't have any cards in your deck you can still do the second effect as long as you meet its criteria.
// Printings: Cosmic Eclipse FAQ (2019-10-18), TPCi Rules Team (2019-10-31).
const supporterEffectsInOrder: Variant = {
  name: 'rule',
  expected: 'A Supporter with two effects does the first search first; when no Item can be found the second effect still draws 2 cards afterward.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['TwoSearch'], deck: ['Zed', 'Fire Energy', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const handBefore = g.a.hand().length
    g.play('TwoSearch')
    const q = g.q(g.a)
    assert.equal(q?.title, 'TwoSearch', 'the first effect is the deck search')
    assert.ok(q?.cards?.every(c => !c.ok), 'there is no Item card in the deck, so nothing can be chosen')
    assert.equal(q?.least, 0, 'no card is required')
    assert.equal(g.a.hand().length, handBefore - 1, 'the second effect has not happened before the search is answered')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [] })
    assert.equal(g.q(g.a) ?? null, null, 'no further question is needed')
    // The second effect still happened even though the first found nothing.
    assert.equal(names(g, 'hand').length, handBefore - 1 + 2, 'TwoSearch itself left the hand and 2 cards were drawn')
    assert.equal(names(g, 'Deck').length, 1, 'the 3-card deck lost exactly the 2 drawn cards')
    assert.deepEqual(names(g, 'Discard'), ['TwoSearch'], 'the Supporter was discarded')
  },
}

// ---- modern/924/a, modern/925/a and modern/930/a are blocked, see the batch report ---------------------------------
// 924: a draw Trainer is still playable and is discarded even when the deck is empty; the no-effect check
//      (idle/begin) does not cover drawing with no cards in the deck.
// 925: a healing Trainer is still playable on a Pokemon with no damage; the no-effect check does not cover
//      healing that would do nothing.
// 930: the text reader does not understand the old Pokemon Trader and Lass wordings (readPokemon returns manual),
//      and the engine skips shuffling a deck when "shuffle your hand into your deck" resolves with an empty hand,
//      so the zero-hand Gambler case cannot be demonstrated as the ruling requires.

// ---- modern/929/a -------------------------------------------------------------------------------------------------
// Modern ruling 929: https://compendium.pokegym.net/ruling/929/
// Q: If I use Pokemon Trader or Energy Search and there aren't any Pokemon or Energy in my deck, do I have to show my
// deck to my opponent? If there isn't any in my deck, do I get to put the Pokemon Trader or Energy Search back in my
// hand either? A: You don't have to show your deck and you don't put the trainer back in your hand [Ed. note: It goes
// into the discard pile].
const emptySearchNoShare: Variant = {
  name: 'rule',
  expected: 'Searching an empty-result deck for a Pokemon shows the deck only to its owner, puts nothing into the hand, and puts the Trainer into the discard pile rather than back into the hand.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['FindMon'], deck: ['Fire Energy', 'Fire Energy'], bobsDeck: ['Zed', 'Zed'] })
    g.play('FindMon')
    const q = g.q(g.a)
    assert.ok(q?.cards, 'the searching player sees the deck')
    assert.ok(q!.cards!.every(c => !c.ok), 'there is no Pokemon in the deck to take')
    assert.equal(g.q(g.b) ?? null, null, 'the opponent is not asked')
    assert.ok(!JSON.stringify(g.b.got).includes('Fire Energy'), 'the opponent is not shown the deck contents')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [] })
    assert.ok(!names(g, 'hand').includes('FindMon'), 'the Trainer is not returned to the hand')
    assert.deepEqual(names(g, 'Discard'), ['FindMon'], 'the Trainer is put into the discard pile')
    assert.equal(names(g, 'hand').length, 0, 'nothing was taken from the deck')

    // Control: when a Pokemon is in the deck, the search finds it and the Trainer still goes to the discard pile.
    const h = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['FindMon'], deck: ['Chosen', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    h.play('FindMon')
    const q2 = h.q(h.a)
    assert.ok(q2?.cards?.some(c => c.ok && c.front.name === 'Chosen'), 'Chosen can be searched')
    const chosen = q2!.cards!.find(c => c.ok && c.front.name === 'Chosen')!
    h.a.do({ do: 'answer', step: q2!.step, port: 'pick', ids: [chosen.id] })
    assert.ok(names(h, 'hand').includes('Chosen'), 'the searched Pokemon is in hand')
    assert.deepEqual(names(h, 'Discard'), ['FindMon'], 'the Trainer went to the discard pile')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/1814/a', variants: [oldToolNotItem] },
  { key: 'modern/1823/a', variants: [switchWording] },
  { key: 'modern/916/a', variants: [trainerSequence] },
  { key: 'modern/917/a', variants: [toolWithOtherTrainer] },
  { key: 'modern/922/a', variants: [supporterEffectsInOrder] },
  { key: 'modern/929/a', variants: [emptySearchNoShare] },
]

export default scenarios
