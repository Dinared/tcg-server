import assert from 'node:assert/strict'
import { driven } from '../driven.ts'
import type { Viewer } from '../room.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about searching a deck and shuffling it.
// The search card is an invented minimal Item with the wording of the ruling; the deck cards are
// minimal Pokemon so that a deck has something in it to search.

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Next: mon(),
  Zed: mon(),
  'Water Energy': { Stage: 'Energy' },
  // The wording of Energy Search: "search your deck for a basic Energy card".
  EnergySearch: item('Search your deck for a basic Energy card, reveal it, and put it into your hand. Then, shuffle your deck.'),
  // A Poke Ball: "search your deck for a Pokemon".
  PokeBall: item('Search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck.'),
}

type G = ReturnType<ReturnType<typeof driven>>
const viewer = (g: G, seat: number) => (seat ? g.b : g.a)
const question = (g: G, seat = 0) => g.q(viewer(g, seat))
const zoneKey = (g: G, label: 'Deck' | 'Discard') => label === 'Deck' ? g.room.game.rules.deck! : g.room.game.rules.discard!
const pile = (g: G, label: 'Deck' | 'Discard', seat = 0) => (g.data.seats[seat].piles[zoneKey(g, label)] ?? []).map(c => g.data.prints[c.print].name)
const shuffled = (g: G, seat = 0, zone: 'Deck' | 'Discard' = 'Deck') => viewer(g, seat).states().some(s => s.shuffled === `${seat}/${zoneKey(g, zone)}`)

// modern/841/a — https://compendium.pokegym.net/ruling/841/
// Q: Could I use a Poké-POWER, Poké-BODY, Attack, or Trainer to search through my deck for a
// particular card if I already know that card is not in my deck (i.e. using Energy Search if you know
// there are no basic Energy left in the deck due to previous unsuccessful searches)?
// A: Yes you may, but if done repeatedly a judge may evaluate whether it's being used legitimately or
// merely as a stalling tactic.
const searchKnownAbsent: Variant = {
  name: 'rule',
  expected: 'A search card can still be played when the card it looks for is known not to be in the deck: the search is asked with nothing to take, nothing is taken, the deck is shuffled and the card is discarded.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['EnergySearch'], deck: ['Zed', 'Next', 'Zed'], bobsDeck: ['Zed'] })
    g.a.got = []
    g.play('EnergySearch')
    const q = question(g, 0)
    assert.ok(q?.cards, 'the search is asked even though there is no basic Energy left in the deck')
    assert.deepEqual(q.cards.filter(c => c.ok), [], 'no card can be chosen')
    assert.equal(q.least, 0, 'the player may take nothing')
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [] })
    assert.equal(question(g, 0) ?? null, null, 'the search is over')
    assert.equal(pile(g, 'Deck').length, 3, 'the cards stay in the deck')
    assert.deepEqual(g.a.hand(), [], 'nothing was put into the hand')
    assert.ok(shuffled(g, 0), 'the deck is shuffled afterwards all the same')
    assert.deepEqual(pile(g, 'Discard'), ['EnergySearch'], 'the search card was discarded after use')

    // Control: with a basic Energy card in the deck the search finds and takes it.
    const h = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['EnergySearch'], deck: ['Water Energy', 'Zed'], bobsDeck: ['Zed'] })
    h.play('EnergySearch')
    const hq = question(h, 0)
    assert.deepEqual(hq?.cards?.filter(c => c.ok).map(c => c.front.name), ['Water Energy'], 'the basic Energy card can be chosen')
    const energy = hq!.cards!.find(c => c.ok)!
    h.a.do({ do: 'answer', step: hq!.step, port: 'pick', ids: [energy.id] })
    assert.deepEqual(h.a.hand().map(c => c.front.name), ['Water Energy'], 'the basic Energy card went into the hand')
    assert.deepEqual(pile(h, 'Deck'), ['Zed'])
  },
}

// modern/843/a — https://compendium.pokegym.net/ruling/843/
// Q: Is a player allowed to count the number of cards in his/her deck during a game, provided he/she
// doesn't change the order of the cards? And if so, is it permissible to count your opponent's deck as well?
// A: Yes, the number of cards in both your and your opponent's deck are public information.
const deckCountsPublic: Variant = {
  name: 'rule',
  expected: 'The number of cards left in both players\' decks is public information: each player\'s view reports the current card count of its own deck and of the opponent\'s deck, and updates as cards are drawn.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], {
      deck: Array(5).fill('Zed'), bobsDeck: Array(3).fill('Zed'),
    })
    const counts = (v: Viewer) => ({ ann: v.view.zones['0/Deck'], bob: v.view.zones['1/Deck'] })
    g.pass(0) // Bob begins his turn and draws a card
    assert.equal(g.data.turn.seat, 1)
    assert.equal(pile(g, 'Deck', 0).length, 5, 'Ann has not drawn')
    assert.equal(pile(g, 'Deck', 1).length, 2, 'Bob drew one card')
    assert.deepEqual(counts(g.a), { ann: 5, bob: 2 }, 'Ann is told the count of both decks')
    assert.deepEqual(counts(g.b), { ann: 5, bob: 2 }, 'so is Bob')
    assert.equal(typeof g.a.view.zones['1/Deck'], 'number', 'the opponent\'s deck is a count, not its cards')
    assert.equal(typeof g.a.view.zones['0/Deck'], 'number', 'a hidden deck is a count for its owner here too')

    g.pass(1) // Ann begins her turn and draws a card
    assert.equal(pile(g, 'Deck', 0).length, 4)
    assert.deepEqual(counts(g.a), { ann: 4, bob: 2 }, 'Ann\'s own count went down, and she still sees Bob\'s')
    assert.deepEqual(counts(g.b), { ann: 4, bob: 2 }, 'Bob sees Ann\'s count drop too')
  },
}

// modern/844/a — https://compendium.pokegym.net/ruling/844/
// Q: When searching my deck, at what point can I no longer change my mind on which cards I am choosing?
// A: When something says to search your deck for cards you should search the deck, make your choice,
// and shuffle afterward. Once you begin shuffling you may not go back and change your choice unless
// your opponent allows you to do so.
const choiceLockedBeforeShuffle: Variant = {
  name: 'rule',
  expected: 'A search commits its choice and shuffles the deck at once: after answering, no further choice is offered, the deck is shuffled, and repeating the old answer with another card cannot change what was taken.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['PokeBall'], deck: ['Zed', 'Next', 'Zed', 'Zed'], bobsDeck: ['Zed'] })
    g.a.got = []
    g.play('PokeBall')
    const q = question(g, 0)
    const next = q?.cards?.find(c => c.ok && c.front.name === 'Next')
    assert.ok(next, 'the Pokemon in the deck can be chosen')
    const other = q!.cards!.find(c => c.ok && c.id !== next.id)!
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [next.id] })

    assert.equal(question(g, 0) ?? null, null, 'the search is over once the choice is made: no question lets the choice be changed')
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Next'], 'the chosen card is in the hand')
    assert.equal(pile(g, 'Deck').length, 3, 'the deck lost that one card')
    assert.ok(shuffled(g, 0), 'the deck was shuffled right after the choice')

    // The answer to the search can no longer be changed: repeating it with another card does nothing.
    const deckBefore = pile(g, 'Deck').toSorted()
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [other.id] })
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Next'], 'the hand still holds the originally chosen card')
    assert.deepEqual(pile(g, 'Deck').toSorted(), deckBefore, 'the deck is unchanged')
    assert.equal(question(g, 0) ?? null, null, 'still no question is left open')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/841/a', variants: [searchKnownAbsent] },
  { key: 'modern/843/a', variants: [deckCountsPublic] },
  { key: 'modern/844/a', variants: [choiceLockedBeforeShuffle] },
]

export default scenarios
