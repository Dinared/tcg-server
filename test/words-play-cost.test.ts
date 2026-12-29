import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { playable } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }),
  Price: item("Discard a card from your hand. If you can't discard a card from your hand, you can't play this card."),
  Payer: item("Discard a card from your hand. If you can't discard a card from your hand, you can't play this card. | Draw a card."),
  Digger: item("You may discard any number of cards from your hand. Then, draw cards until you have 3 cards in your hand. If you can't draw any cards in this way, you can't play this card."),
  Crowded: item("Draw a card. | If you have 4 or more cards (including this one) in your hand, you can't play this card."),
  Above: item("If you have more than 3 cards (including this one) in your hand, you can't play this card. | Draw a card."),
  OnlyMay: item('You may use this card only if you have 2 or more cards in your hand. | Draw a card.'),
  OnlyCan: item('You can play this card only if you have 2 or more cards in your hand. | Draw a card.'),
  Drawer: item('Draw a card.'),
}
const match = (t: TestContext, hand: string[] = [], deck: string[] = []) => {
  const g = duel(t, CARDS, ['Plain'], ['Zed'], {}, hand), { game } = g.room, { rules } = game
  if (deck.length) game.add(0, deck.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name).toSorted()
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const pick = (...names: string[]) => {
    const q = g.q()!
    const ids = names.map(n => { const c = q.cards!.find(o => o.ok && o.front.name === n); assert.ok(c, n); return c.id })
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  return { ...g, pile, play, pick, hand: () => pile(HAND), gone: () => pile(rules.discard!) }
}

test('a discard cost that ends its line is read, and play lines join together', () => {
  const cost = [{ do: 'discard', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'you' } }]
  assert.deepEqual(playable(readPokemon({ name: 'Price', text: CARDS.Price.Text })), { cost, steps: [] })
  assert.deepEqual(playable(readPokemon({ name: 'Payer', text: CARDS.Payer.Text })), { cost, steps: [{ do: 'draw', n: 1 }] })
})

test('a card is refused when a card has to be discarded for it and there is none', t => {
  const g = match(t, ['Payer'], ['Next']); g.play('Payer')
  assert.match(g.lines(g.a).join('\n'), /by hand: you do not have the cards to discard for it/)
  assert.deepEqual([g.hand(), g.gone()], [[], []])

  const h = match(t, ['Payer', 'Wet'], ['Next']); h.play('Payer')
  assert.deepEqual([h.hand(), h.gone()], [['Next'], ['Payer', 'Wet']])

  const k = match(t, ['Payer', 'Wet', 'Zed'], ['Next']); k.play('Payer')
  assert.deepEqual(k.q()!.cards!.map(c => c.front.name).toSorted(), ['Wet', 'Zed'])
  k.pick('Wet')
  assert.deepEqual([k.hand(), k.gone()], [['Next', 'Zed'], ['Payer', 'Wet']])
})

test('a card that discards any number and draws up to a hand size needs a card to draw', t => {
  const g = match(t, ['Digger', 'Wet', 'Zed'], ['Next', 'Next', 'Next']); g.play('Digger')
  const q = g.q()!
  assert.deepEqual(q.cards!.map(c => c.front.name).toSorted(), ['Wet', 'Zed'])
  assert.equal(q.least, 0)
  g.pick('Wet')
  assert.deepEqual(g.hand(), ['Next', 'Next', 'Zed'])
  assert.ok(g.gone().includes('Digger') && g.gone().includes('Wet'))

  const h = match(t, ['Digger', 'Wet', 'Zed'], ['Next', 'Next', 'Next']); h.play('Digger'); h.pick()
  assert.deepEqual(h.hand(), ['Next', 'Wet', 'Zed'])

  const k = match(t, ['Digger', 'Wet']); k.play('Digger')
  assert.match(k.lines(k.a).join('\n'), /by hand: what it asks for is not so, and it can't be played then/)
  assert.ok(!k.q())
  assert.deepEqual(k.hand(), ['Wet'])
})

test('a hand-size restriction works in either order and at its limit', t => {
  for (const name of ['Crowded', 'Above']) {
    const g = match(t, [name, 'Wet', 'Zed'], ['Next']); g.play(name)
    assert.deepEqual(g.hand(), ['Next', 'Wet', 'Zed'])
    assert.ok(!/by hand/.test(g.lines(g.a).join('\n')))

    const h = match(t, [name, 'Wet', 'Zed', 'Plain'], ['Next']); h.play(name)
    assert.match(h.lines(h.a).join('\n'), /by hand: what it asks for is not so, and it can't be played then/)
    assert.deepEqual(h.hand(), ['Plain', 'Wet', 'Zed'])
  }
})

test('a card that may or can be used only if something is so can end its line there', t => {
  for (const name of ['OnlyMay', 'OnlyCan']) {
    const g = match(t, [name, 'Wet', 'Zed'], ['Next']); g.play(name)
    assert.deepEqual(g.hand(), ['Next', 'Wet', 'Zed'])
    assert.ok(!/by hand/.test(g.lines(g.a).join('\n')))

    const h = match(t, [name, 'Wet'], ['Next']); h.play(name)
    assert.match(h.lines(h.a).join('\n'), /by hand: what it asks for is not so, and it can't be played then/)
    assert.deepEqual(h.hand(), ['Wet'])
  }
})

test('an ordinary card still does what it says', t => {
  const g = match(t, ['Drawer'], ['Next']); g.play('Drawer')
  assert.deepEqual(g.hand(), ['Next'])
  assert.deepEqual(g.gone(), ['Drawer'])
})
