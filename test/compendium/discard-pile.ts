import assert from 'node:assert/strict'
import { match as duel } from '../duel.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about the discard pile.

type G = ReturnType<typeof duel>
type Cards = Record<string, Record<string, string>>
const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const energy = { Stage: 'Energy' }

const stock = (g: G, cards: Cards, seat: number, zone: string, names: string[]) => {
  if (names.length) g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), zone, 'x')
}
const pile = (g: G, zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
const pick = (g: G, names: string[], seat = 0) => {
  const v = seat ? g.b : g.a, q = g.q(v)
  assert.ok(q?.cards, 'a card choice is asked')
  const cards = q!.cards as { id: string; ok: boolean; front: { name: string } }[], ids: string[] = []
  for (const name of names) {
    const c = cards.find(c => c.ok && c.front.name === name && !ids.includes(c.id))
    assert.ok(c, `${name} can be chosen among ${cards.filter(c => c.ok).map(c => c.front.name).join(', ')}`)
    ids.push(c.id)
  }
  v.do({ do: 'answer', step: q!.step, port: 'pick', ids })
}

// modern/786/a is blocked, see the batch report: whether the Deck is above or below the Discard
// Pile is a physical table layout, not modeled by the engine.

// modern/787/a: https://compendium.pokegym.net/ruling/787/
// Whenever any cards move from a Zone anyone can see (such as the Discard Pile) to one not anyone
// can see (such as your Hand), that card must be revealed to all players.
const revealOnDiscardToHand: Variant = {
  name: 'rule',
  expected: 'When a card moves from the public discard pile into Ann\'s hand without the card text saying to show it, Bob is still told which card moved.',
  run: t => {
    const CARDS: Cards = {
      Plain: mon(), Other: mon(),
      Crate: item('Put up to 2 Pokemon, each with 90 HP or less, from your discard pile into your hand.'),
      Small: mon(undefined, { HP: '80' }),
      'Fire Energy': energy,
    }
    const g = duel(t, CARDS, ['Plain'], ['Other'], {}, ['Crate'])
    stock(g, CARDS, 0, g.room.game.rules.discard!, ['Small'])
    g.b.take(); g.a.take()
    g.put(g.a, 'Crate', 1.32, -0.72, true)
    const q = g.q(g.a)
    assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front.name), ['Small'])
    pick(g, ['Small'])
    assert.ok(g.a.hand().some(c => c.front.name === 'Small'), 'Small moved to Ann\'s hand')
    assert.ok(!pile(g, g.room.game.rules.discard!).includes('Small'))
    const seenByBob = g.lines(g.b).join('\n')
    assert.match(seenByBob, /Small/, 'Bob is shown which card moved from the discard pile to Ann\'s hand')
  },
}

// modern/788/a is blocked, see the batch report: whether the Deck and Discard Pile are on the
// left or right side of the field is a physical table layout, not modeled by the engine.

// modern/789/a: https://compendium.pokegym.net/ruling/789/
// Q: ... can a discard pile only be examined when you have official business there?
// A: Discard piles are open knowledge (either player could look through them).
const discardIsOpen: Variant = {
  name: 'rule',
  expected: 'After Ann discards a card, Bob\'s view of Ann\'s discard pile contains the card itself, so either player can examine it.',
  run: t => {
    const CARDS: Cards = { Plain: mon(), Other: mon(), Marker: item('Draw a card.'), 'Fire Energy': energy }
    const g = duel(t, CARDS, ['Plain'], ['Other'], {}, ['Marker'])
    stock(g, CARDS, 0, g.room.game.rules.deck!, ['Fire Energy'])
    g.put(g.a, 'Marker', 1.32, -0.72, true)
    const own = g.a.pile('Discard', 0) as { front: { name: string } }[]
    const viewed = g.b.pile('Discard', 0) as { front: { name: string } }[]
    assert.deepEqual(own.map(c => c.front.name), ['Marker'], 'the card is in Ann\'s discard pile')
    assert.deepEqual(viewed.map(c => c.front.name), ['Marker'], 'Bob can see the card in Ann\'s discard pile')
  },
}

// modern/790/a is blocked, see the batch report: keeping the discard pile as a single neatly
// stacked pile, and whether it may be split in two, is a physical table procedure.

// modern/791/a is blocked, see the batch report: counting the discard pile or deck and whether
// doing so too often is stalling is a tournament procedure, not an engine action.

const scenarios: Scenario[] = [
  { key: 'modern/787/a', variants: [revealOnDiscardToHand] },
  { key: 'modern/789/a', variants: [discardIsOpen] },
]
export default scenarios
