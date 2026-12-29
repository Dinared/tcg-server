import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }), Small: mon(undefined, { HP: '80' }), Big: mon(undefined, { HP: '120' }), Evo: { ...mon(), Stage: 'Stage 1 - Plain' },
  'Fire Energy': { Stage: 'Energy' },
  Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw a card. | You may play only 1 Supporter card during your turn.' },
  Oath: { Stage: 'Trainer - Supporter', Text: "Draw a card. During your turn, if this Oath is in your discard pile, you may discard 2 cards, except any Oath, from your hand. If you do, put this Oath into your hand. (This effect doesn't use up your Supporter card for the turn.) | You may play only 1 Supporter card during your turn." },
  Lure: item('Flip 3 coins. For each heads, choose an Evolution card from your discard pile, show it to your opponent, and put it into your hand.'),
  Crate: item('Put up to 2 Pokemon, each with 90 HP or less, from your discard pile into your hand.'),
  Snack: item('Heal 30 damage from your Active Pokemon. For each Snack card (not including this card) in your discard pile, heal 30 more damage.'),
  Heater: mon('[R] Warm: 20 damage. Choose 2 of your Benched Pokemon. Attach a [R] Energy card from your discard pile to each of those Pokemon.'),
  Inquire: mon("[C] Ask: Draw a card. If you didn't play any Supporter card from your hand during this turn, draw 2 more cards."),
}
const match = (t: TestContext, hand: string[] = [], discard: string[] = [], deck: string[] = [], on: { a?: string[]; b?: string[] } = {}, anns: string[] = ['Plain'], bobs: string[] = ['Zed']) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], zone: string) => game.add(0, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  if (discard.length) add(discard, rules.discard!)
  if (deck.length) add(deck, rules.deck!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name).toSorted()
  const find = (name: string, zone: string) => g.data.seats[0].piles[zone].find(c => g.data.prints[c.print].name === name)
  const answer = (label: string) => { const q = g.q(g.a)!; const c = q.choices.find(o => o.label === label || o.port === label)!; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const use = (name: string, zone = rules.discard!, yes = true) => {
    const c = find(name, zone); assert.ok(c, `${name} in ${zone}`); g.a.do({ do: 'ability', id: c.id })
    const q = g.q(g.a); if (q) { const choice = q.choices.find(o => (yes ? o.label === 'Use it' : o.label === 'No') || (yes ? o.port === 'power' : o.port === 'no'))!; assert.ok(choice, `${yes ? 'Use it' : 'No'} is offered`); g.a.do({ do: 'answer', step: q.step, port: choice.port, value: choice.value }) }
  }
  const pick = (...names: string[]) => {
    const q = g.q(g.a)!; const ids: string[] = []
    for (const name of names) { const c = q.cards!.find(o => o.ok && o.front.name === name && !ids.includes(o.id)); assert.ok(c, `${name} can be chosen`); ids.push(c.id) }
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const rest = () => { for (let i = 0; g.q(g.a); i++) { const q = g.q(g.a)!; g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const tied = (name: string, seat = 0) => { const c = g.card(name, seat); return g.data.table.filter(c2 => c2.on === c.id).map(c2 => g.data.prints[c2.print].name).toSorted() }
  return { ...g, add, find, answer, use, pick, rest, play, tied, hand: () => pile(HAND), gone: () => pile(rules.discard!), deck: () => pile(rules.deck!) }
}

test('a card in the discard pile can bring itself back by discarding two cards', t => {
  const g = match(t, ['Wet', 'Zed'], ['Oath'], ['Next']); g.use('Oath')
  assert.deepEqual([g.hand(), g.gone()], [['Oath'], ['Wet', 'Zed']])
})

test('the discard cost leaves out cards with the same name and asks when there are too many', t => {
  const g = match(t, ['Oath', 'Wet'], ['Oath']); g.use('Oath')
  assert.match(g.notices(g.a).at(-1) ?? '', /would do nothing now/)
  assert.deepEqual([g.hand(), g.gone()], [['Oath', 'Wet'], ['Oath']])

  const h = match(t, ['Wet', 'Zed', 'Plain'], ['Oath']); h.use('Oath')
  assert.deepEqual(h.q()!.cards!.map(c => c.front.name).toSorted(), ['Plain', 'Wet', 'Zed'])
  h.pick('Wet', 'Zed')
  assert.deepEqual([h.hand(), h.gone()], [['Oath', 'Plain'], ['Wet', 'Zed']])
})

test('using the discard effect does not use up the Supporter for the turn', t => {
  const g = match(t, ['Wet', 'Zed'], ['Oath'], ['Next'])
  g.use('Oath'); g.put(g.a, 'Oath', 1.32, -0.72, true)
  assert.deepEqual([g.hand(), g.deck()], [['Next'], []])
})

test('the discard effect can be used after playing a Supporter, and may be declined', t => {
  const g = match(t, ['Wet', 'Zed', 'Cheer'], ['Oath'], ['Next'])
  g.put(g.a, 'Cheer', 1.32, -0.72, true); g.use('Oath')
  g.pick('Wet', 'Zed')
  assert.deepEqual([g.hand(), g.gone()], [['Next', 'Oath'], ['Cheer', 'Wet', 'Zed']])

  const h = match(t, ['Wet'], ['Oath']); h.use('Oath', undefined, false)
  assert.deepEqual([h.hand(), h.gone()], [['Wet'], ['Oath']])
})

test('the play effect of the same line still works from the hand', t => {
  const g = match(t, ['Oath'], [], ['Next']); g.put(g.a, 'Oath', 1.32, -0.72, true)
  assert.deepEqual([g.hand(), g.gone()], [['Next'], ['Oath']])
})

test('cards chosen from the discard pile are shown and put into the hand', t => {
  const g = match(t, ['Lure'], ['Evo', 'Evo', 'Evo']); let flip = 0; g.room.game.coin = () => [true, true, false][flip++]
  g.lines(g.b); g.play('Lure'); g.pick('Evo'); g.pick('Evo')
  assert.deepEqual([g.hand(), g.gone()], [['Evo', 'Evo'], ['Evo', 'Lure']])
  assert.match(g.lines(g.b).join('\n'), /Evo/)

  const h = match(t, ['Crate'], ['Small', 'Small', 'Big']); h.play('Crate')
  assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Small', 'Small'])
  h.pick('Small', 'Small')
  assert.deepEqual([h.hand(), h.gone()], [['Small', 'Small'], ['Big', 'Crate']])
})

test('healing counts other cards with the same name in the discard pile', t => {
  for (const [copies, left] of [[0, 2], [2, 0]] as const) {
    const g = match(t, ['Snack'], Array<string>(copies).fill('Snack')); g.card('Plain').counters.white = 5; g.play('Snack')
    assert.equal(g.card('Plain').counters.white ?? 0, left, String(copies))
  }
})

test('an attack attaches a card from the discard pile to each chosen Pokemon', t => {
  const g = match(t, [], ['Fire Energy', 'Fire Energy'], [], { a: ['Fire Energy'] }, ['Heater', 'Wet', 'Zed'])
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }); g.rest()
  assert.deepEqual([g.tied('Wet'), g.tied('Zed')], [['Fire Energy'], ['Fire Energy']])
})

test('a card asks whether a Supporter was played from the hand this turn', t => {
  const g = match(t, [], [], ['Next', 'Next', 'Next', 'Next'], { a: ['Fire Energy'] }, ['Inquire'], ['Zed'])
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }); g.rest()
  assert.equal(g.deck().length, 1)

  const h = match(t, ['Cheer'], [], ['Next', 'Next', 'Next', 'Next'], { a: ['Fire Energy'] }, ['Inquire'], ['Zed'])
  h.play('Cheer'); h.a.do({ do: 'allow' }); h.a.do({ do: 'attack' }); const q2 = h.q()!; h.a.do({ do: 'answer', step: q2.step, port: 'attack', value: q2.choices[0].value }); h.rest()
  assert.equal(h.deck().length, 2)
})
