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
  DrawOne: item('Draw a card.'),
  Juniper: supporter('Discard your hand and draw 7 cards.'),
  Torch: item("Discard a [R] Energy card from your hand. (If you can't discard a [R] Energy card, you can't play this card.) Draw 2 cards."),
  Heal30: item('Heal 30 damage from 1 of your Pokemon.'),
  HealUp: item('Remove up to 3 damage counters from 1 of your Pokemon.'),
  FlipHeal: item('Flip a coin. If heads, heal 30 damage from 1 of your Pokemon.'),
  'Life Herb': item('Flip a coin. If heads, heal 60 damage and remove all Special Conditions from 1 of your Pokemon.'),
  'Center Lady': supporter('Heal 60 damage and remove all Special Conditions from 1 of your Pokemon.'),
  CureAll: item('Remove all Special Conditions from 1 of your Pokemon.'),
  'TM Alpha': { Stage: 'Trainer - Technical Machine', Text: "Attach this card to 1 of your Pokemon in play. That Pokemon may use this card's attack instead of its own. | [-] Alpha: 20 damage." },
  'TM Beta': { Stage: 'Trainer - Technical Machine', Text: "Attach this card to 1 of your Pokemon in play. That Pokemon may use this card's attack instead of its own. | [-] Beta: 30 damage." },
  'Technical Machine: Boost': { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +20 HP.' },
  Twice: mon('[-] Tap: 50 damage. | This Pokemon may attack twice each turn. (If the first attack Knocks Out your opponent\'s Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.)'),
  Gambler: item('Shuffle your hand into your deck. Flip a coin. If heads, draw 8 cards. If tails, draw 1 card.'),
  Trader: item('Trade a card in your hand for a card in your deck. Show both cards to your opponent. Shuffle your deck afterward.'),
  Lass: item('You and your opponent show each other your hands, then shuffle all Trainer cards in your hand back into your deck.'),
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

// ---- modern/840/a -------------------------------------------------------------------------------------------------
// Modern ruling 840: https://compendium.pokegym.net/ruling/840/
// Q: Can I use Professor Elm's Training Method if there are zero cards left in my deck?
// A: No, you cannot search through your deck if there's nothing there to search. If there are cards in the deck you can
// fail to find a Pokemon because you don't know what may be in a deck, but since you do know whether there are ANY
// cards or not you cannot search through an empty deck.
const searchEmptyDeck: Variant = {
  name: 'rule',
  expected: 'A Trainer that searches the deck cannot be played while the deck has no cards; with a card in the deck it is played, finds that card and goes to the discard pile.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['FindMon'], bobsDeck: ['Zed', 'Zed'] })
    const id = g.a.hand().find(c => c.front.name === 'FindMon')!.id
    assert.ok(!(id in g.game.playable(0)), 'FindMon is not offered with an empty deck')
    assert.equal(g.game.availability(0).options[id], undefined, 'there is no play action for it')
    g.a.got = []
    g.play('FindMon')
    assert.match(g.lines(g.a).join('\n'), /FindMon says by hand: it would do nothing now/, 'the refusal is announced')
    assert.deepEqual(names(g, 'Discard'), [], 'the refused Trainer is not discarded')
    assert.deepEqual(names(g, 'hand'), [], 'the deck stays empty and nothing was taken')

    const h = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['FindMon'], deck: ['Chosen'], bobsDeck: ['Zed', 'Zed'] })
    h.play('FindMon')
    const q = h.q(h.a)
    assert.ok(q?.cards?.some(c => c.ok && c.front.name === 'Chosen'), 'Chosen can be searched')
    const chosen = q!.cards!.find(c => c.ok && c.front.name === 'Chosen')!
    h.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [chosen.id] })
    assert.ok(names(h, 'hand').includes('Chosen'), 'Chosen is in hand')
    assert.deepEqual(names(h, 'Discard'), ['FindMon'], 'FindMon went to the discard pile')
  },
}

// ---- modern/921/a and modern/928/a ------------------------------------------------------------------------------
// Modern ruling 921: https://compendium.pokegym.net/ruling/921/
// Q: Can you attach multiple copies of the same TM to the same Pokemon? A: Yes.
// Modern ruling 928: https://compendium.pokegym.net/ruling/928/
// Q: Can you attach 2 Technical Machines to the same Pokemon at the same time? A: Yes.
const tmCopiesStack: Variant = {
  name: 'rule',
  expected: 'Two copies of the same legacy Technical Machine can both be attached to one Pokemon, while a modern Pokemon Tool Technical Machine still follows the one-Tool-per-Pokemon limit.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['TM Alpha', 'TM Alpha', 'Technical Machine: Boost', 'Technical Machine: Boost'], bobsDeck: ['Zed'] })
    const active = g.card('Plain')!.id, of = (n: string) => g.a.hand().filter(c => c.front.name === n)
    const [a1, a2] = of('TM Alpha')
    g.a.got = []; g.a.do({ do: 'attach', ids: [a1.id], to: active }); assert.deepEqual(g.notices(g.a), [], 'the first TM attaches')
    g.a.got = []; g.a.do({ do: 'attach', ids: [a2.id], to: active }); assert.deepEqual(g.notices(g.a), [], 'a second copy of the same TM attaches')
    assert.deepEqual(g.on('Plain'), ['TM Alpha', 'TM Alpha'], 'both copies of the same TM are attached to Plain')

    const [m1, m2] = of('Technical Machine: Boost')
    g.a.got = []; g.a.do({ do: 'attach', ids: [m1.id], to: active }); assert.deepEqual(g.notices(g.a), [], 'a modern Tool TM attaches')
    g.a.got = []; g.a.do({ do: 'attach', ids: [m2.id], to: active })
    assert.match(g.notices(g.a).at(-1) ?? '', /Plain has a tool already/, 'a second modern Pokemon Tool TM is refused')
    assert.ok(g.a.hand().some(c => c.id === m2.id), 'the refused modern TM stays in hand')
  },
}

const tmDifferentStack: Variant = {
  name: 'rule',
  expected: 'Two different legacy Technical Machines can both be attached to the same Pokemon.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['TM Alpha', 'TM Beta'], bobsDeck: ['Zed'] })
    const active = g.card('Plain')!.id
    for (const name of ['TM Alpha', 'TM Beta']) {
      const card = g.a.hand().find(c => c.front.name === name)!
      g.a.got = []
      g.a.do({ do: 'attach', ids: [card.id], to: active })
      assert.deepEqual(g.notices(g.a), [], `${name} attaches`)
    }
    assert.deepEqual(g.on('Plain').toSorted(), ['TM Alpha', 'TM Beta'], 'both different TMs are attached to Plain')
  },
}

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

// ---- modern/923/a -------------------------------------------------------------------------------------------------
// Modern ruling 923: https://compendium.pokegym.net/ruling/923/
// Q: Can you play 2 TM's together on your active Pokemon? A: Yup. One attack per turn, doesn't matter if you have two
// copies of it. You can only use one cube to attack. You don't have two attacks.
const tmOneAttack: Variant = {
  name: 'rule',
  expected: 'With two Technical Machines attached to one Pokemon that may attack twice, both TM attacks are offered at first, but after one TM attack is used no further Technical Machine attack is offered that turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Twice'], ['Zed'], { hand: ['TM Alpha', 'TM Beta'], bobsDeck: ['Zed'] })
    const active = g.card('Twice')!.id
    for (const name of ['TM Alpha', 'TM Beta']) g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === name)!.id], to: active })
    g.a.do({ do: 'attack' })
    let q = g.q(g.a)
    assert.ok(q?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Alpha')), 'Alpha is offered')
    assert.ok(q?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Beta')), 'Beta is offered')
    const alpha = q!.choices.find(c => c.port === 'attack' && c.label.startsWith('Alpha'))!
    g.a.do({ do: 'answer', step: q!.step, port: alpha.port, value: alpha.value })
    assert.equal(g.harm('Zed', 1), 20, 'Alpha did 20 damage')

    g.a.got = []
    g.a.do({ do: 'attack' })
    q = g.q(g.a)
    assert.ok(q, 'the second attack choice is asked because Twice may attack twice')
    assert.ok(!q!.choices.some(c => c.port === 'attack' && /^(Alpha|Beta)/.test(c.label)), 'no Technical Machine attack is offered again this turn')
    assert.ok(q!.choices.some(c => c.port === 'attack' && c.label.startsWith('Tap')), 'the printed attack is still offered')
  },
}

// ---- modern/924/a and modern/925/a ------------------------------------------------------------------------------
// Modern ruling 924: https://compendium.pokegym.net/ruling/924/
// Q: Can you play Professor Juniper or Fiery Torch, or any draw Trainer, with no cards in your deck?
// A: No, you cannot play a Trainer when it is known that it will have no effect.
// Modern ruling 925: https://compendium.pokegym.net/ruling/925/
// Q: Could I play a trainer if it's obvious that it will have no effect (i.e. Life Herb on a Pokemon without any damage
// and with no Special Conditions on it)? A: No, you cannot play a card if it is obvious that you cannot do what the
// card is supposed to do at that moment.
const drawEmptyDeck: Variant = {
  name: 'rule',
  expected: 'A draw Trainer is not offered and does nothing with an empty deck; with a card in the deck it draws it and goes to the discard pile.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['DrawOne'], bobsDeck: ['Zed', 'Zed'] })
    const id = g.a.hand().find(c => c.front.name === 'DrawOne')!.id
    assert.ok(!(id in g.game.playable(0)), 'DrawOne is not offered with an empty deck')
    g.a.got = []
    g.play('DrawOne')
    assert.match(g.lines(g.a).join('\n'), /DrawOne says by hand: it would do nothing now/, 'the refusal is announced')
    assert.deepEqual(names(g, 'Discard'), [], 'the refused draw Trainer is not discarded')
    assert.deepEqual(names(g, 'hand'), [], 'no card was drawn')

    const h = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['DrawOne'], deck: ['Chosen'], bobsDeck: ['Zed', 'Zed'] })
    h.play('DrawOne')
    assert.deepEqual(names(h, 'hand'), ['Chosen'], 'the deck card was drawn')
    assert.deepEqual(names(h, 'Discard'), ['DrawOne'], 'DrawOne went to the discard pile')

    // Professor Juniper and Fiery Torch are also refused with an empty deck.
    for (const [card, extra] of [['Juniper', []], ['Juniper', ['Fire Energy']], ['Torch', ['Fire Energy']]] as const) {
      const e = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: [card, ...extra], bobsDeck: ['Zed', 'Zed'] })
      const cid = e.a.hand().find(c => c.front.name === card)!.id
      assert.ok(!(cid in e.game.playable(0)), `${card} is not offered with an empty deck`)
      e.a.got = []
      e.play(card)
      assert.match(e.lines(e.a).join('\n'), new RegExp(`${card} says by hand: it would do nothing now`), `${card}'s refusal is announced`)
      assert.deepEqual(names(e, 'Discard'), [], `the refused ${card} is not discarded`)
    }
  },
}

const healWithoutTarget: Variant = {
  name: 'rule',
  expected: 'A healing, damage-counter-removing, curing, or flip-gated healing Trainer is not offered and does nothing when no Pokemon has damage or a removable Special Condition, while each works on a damaged or affected Pokemon.',
  run: t => {
    for (const [card, counters, condition] of [['Heal30', 3, false], ['HealUp', 2, false], ['FlipHeal', 3, false], ['Life Herb', 3, false], ['Life Herb', 0, true], ['Center Lady', 3, false], ['Center Lady', 0, true], ['CureAll', 0, true]] as const) {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: [card], coins: [true], bobsDeck: ['Zed', 'Zed'] })
      const id = g.a.hand().find(c => c.front.name === card)!.id
      assert.ok(!(id in g.game.playable(0)), `${card} is not offered without a damaged or affected Pokemon`)
      g.a.got = []
      g.play(card)
      assert.match(g.lines(g.a).join('\n'), new RegExp(`${card} says by hand: it would do nothing now`), `${card}'s refusal is announced`)
      assert.deepEqual(names(g, 'Discard'), [], `the refused ${card} is not discarded`)

      const h = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: [card], coins: [true], bobsDeck: ['Zed', 'Zed'] })
      if (condition) h.card('Plain')!.turn = 3
      else h.card('Plain')!.counters.white = counters
      const hid = h.a.hand().find(c => c.front.name === card)!.id
      assert.ok(hid in h.game.playable(0), `${card} is offered with a damaged or affected Pokemon`)
      h.play(card)
      if (card === 'HealUp') {
        const q = h.q(h.a)
        const c = q?.choices?.find(c => c.port === 'n' && c.value === counters) ?? q?.choices?.[0]
        assert.ok(q && c, 'HealUp asks how many damage counters to remove')
        h.a.do({ do: 'answer', step: q!.step, port: c!.port, value: c!.value })
      } else if (h.q(h.a)) h.settle()
      assert.deepEqual(names(h, 'Discard'), [card], `${card} was played and discarded`)
      if (condition) assert.equal(h.card('Plain')!.turn ?? 0, 0, `${card} removed the Special Condition`)
      else assert.equal(h.harm('Plain', 0), 0, `${card} healed the damage`)
    }
  },
}

// ---- modern/930/a -------------------------------------------------------------------------------------------------
// Modern ruling 930: https://compendium.pokegym.net/ruling/930/
// Q: Last week you said that many cards (Lass, etc.) don't require shuffling their deck if they don't have any cards
// in their hand (Nov 30, 2000, Q4 & Q15). But, a previous ruling for Gambler said that you DO have to shuffle (May 11,
// 2000, Q131). Please clarify & confirm. Thanks.
// A: Read every card... on Gambler it specifically states 'shuffle your hand into your deck'. Since your 'hand' can be
// a 'hand' of zero cards you could shuffle if you had no cards in your hand in this case. However, cards that say
// trade a card in your hand for one in your deck, and you don't have one to trade; you can't shuffle in that case.
// Lass says 'shuffle all Trainer cards in your hand back into your deck. If you have no trainers, you can't shuffle your deck.'
const legacyTrainerShuffles: Variant = {
  name: 'rule',
  expected: 'Gambler still shuffles the deck with an empty hand; Pokemon Trader cannot be played or shuffle when no card is in hand to trade, and trades a hand card for a deck card when one is there; Lass shuffles Trainer cards from the hand into the deck but does not shuffle when no Trainer card is in hand.',
  run: t => {
    const watchShuffles = (g: G) => {
      let shuffles = 0
      const original = g.game.shuffle
      g.game.shuffle = (cards: any[]) => { shuffles++; return original(cards) }
      t.after(() => { g.game.shuffle = original })
      return () => shuffles
    }
    // Gambler: a hand of zero cards still shuffles the deck.
    {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Gambler'], deck: ['Chosen', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'], coins: [true] })
      const shuffles = watchShuffles(g)
      g.play('Gambler')
      g.settle()
      assert.equal(shuffles(), 1, 'Gambler shuffles the deck even when its player had no cards in hand')
      assert.deepEqual(names(g, 'Discard'), ['Gambler'], 'Gambler resolved and went to the discard pile')
    }

    // Pokemon Trader: with no card in hand to trade it cannot be played, and the deck is not shuffled.
    {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Trader'], deck: ['Chosen', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
      const shuffles = watchShuffles(g)
      const id = g.a.hand().find(c => c.front.name === 'Trader')!.id
      assert.ok(!(id in g.game.playable(0)), 'Trader is not offered with no card in hand to trade')
      g.play('Trader')
      assert.equal(shuffles(), 0, 'Trader does not shuffle when there is no card to trade')
      assert.deepEqual(names(g, 'Discard'), [], 'Trader did not resolve into its trade and the discard pile')
      assert.deepEqual(names(g, 'Deck').toSorted(), ['Chosen', 'Zed', 'Zed'], 'the deck was not changed by a trade')
    }

    // Control: with a card in hand, Trader trades it for a card from the deck and shuffles.
    {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Trader', 'Pad1'], deck: ['Chosen', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
      const shuffles = watchShuffles(g)
      g.play('Trader')
      for (let i = 0; i < 6; i++) {
        const q = g.q(g.a)
        if (!q) break
        if (q.cards) {
          const wanted = q.cards.find(c => c.ok && c.front.name === 'Chosen') ?? q.cards.find(c => c.ok && c.front.name === 'Pad1') ?? q.cards.find(c => c.ok)
          assert.ok(wanted, `a trade card can be chosen among ${q.cards.filter(c => c.ok).map(c => c.front.name).join(', ')}`)
          g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [wanted.id] })
        } else {
          const c = q.choices.find(c => c.port === 'yes') ?? q.choices[0]
          g.a.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
        }
      }
      assert.ok(names(g, 'hand').includes('Chosen'), 'the traded card from the deck is in hand')
      assert.ok(!names(g, 'hand').includes('Pad1'), 'the card traded from hand left the hand')
      assert.ok(names(g, 'Deck').includes('Pad1'), 'the traded hand card went into the deck')
      assert.equal(shuffles(), 1, 'Trader shuffled the deck after the trade')
      assert.deepEqual(names(g, 'Discard'), ['Trader'], 'Trader went to the discard pile after resolving')
    }

    // Lass: a Trainer card in hand is shuffled back into the deck; no Trainer in hand means no shuffle.
    {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Lass', 'DrawOne'], deck: ['Chosen', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
      const shuffles = watchShuffles(g)
      g.play('Lass')
      g.settle()
      assert.ok(!names(g, 'hand').includes('DrawOne'), 'the Trainer card left the hand')
      assert.ok(names(g, 'Deck').includes('DrawOne'), 'the Trainer card was shuffled back into the deck')
      assert.ok(shuffles() >= 1, 'Lass shuffled the deck when a Trainer card was in hand')
      assert.deepEqual(names(g, 'Discard'), ['Lass'], 'Lass went to the discard pile after resolving')
    }
    {
      const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Lass', 'Pad1'], deck: ['Chosen', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
      const shuffles = watchShuffles(g)
      g.play('Lass')
      g.settle()
      assert.ok(names(g, 'hand').includes('Pad1'), 'the non-Trainer card stayed in hand')
      assert.equal(shuffles(), 0, 'Lass does not shuffle when no Trainer card is in hand')
      assert.deepEqual(names(g, 'Discard'), ['Lass'], 'Lass still went to the discard pile after resolving')
    }
  },
}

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
  { key: 'modern/840/a', variants: [searchEmptyDeck] },
  { key: 'modern/916/a', variants: [trainerSequence] },
  { key: 'modern/917/a', variants: [toolWithOtherTrainer] },
  { key: 'modern/921/a', variants: [tmCopiesStack] },
  { key: 'modern/922/a', variants: [supporterEffectsInOrder] },
  { key: 'modern/923/a', variants: [tmOneAttack] },
  { key: 'modern/924/a', variants: [drawEmptyDeck] },
  { key: 'modern/925/a', variants: [healWithoutTarget] },
  { key: 'modern/928/a', variants: [tmDifferentStack] },
  { key: 'modern/929/a', variants: [emptySearchNoShare] },
  { key: 'modern/930/a', variants: [legacyTrainerShuffles] },
]

export default scenarios
