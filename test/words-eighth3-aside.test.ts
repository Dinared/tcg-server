import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '120', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon('[C] Tap: 10 damage.'),
  'Fire Energy': energy, 'Water Energy': energy,
  // A power that takes up to two cards from the opponent's hand without looking, and gives them back at the end of the next turn.
  Levy: mon("Poke-Power: Hidden Levy. Once during your turn (before your attack), you may choose up to 2 cards from your opponent's hand without looking and put them face down next to the Defending Pokemon. (These cards are not in play or in your opponent's hand.) At the end of your opponent's next turn, return those cards to your opponent's hand. This power can't be used if Levy is affected by a Special Condition. | [C] Tap: 10 damage.", { HP: '30' }),
  // A Trainer that sets the whole hand aside on heads, and ends the turn on tails.
  Trickler: { Stage: 'Trainer', Text: "Flip a coin. If heads, your opponent sets aside all the cards in his or her hand face down. Nobody may look at those cards. At the end of your opponent's next turn, your opponent puts those cards back into his or her hand. If tails, your turn ends immediately (you can't attack this turn)." },
  ClearHand: { Stage: 'Trainer - Item', Text: 'Discard your hand.' },
  Striker: mon('[C] Smash: 50 damage.'),
  Helper: mon('[C] Tap: 10 damage.'),
  One: mon(), Two: mon(), Three: mon(),
}

type G = ReturnType<typeof start>
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coin: boolean | (() => boolean) = true) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { data, rules } = game
  game.coin = typeof coin === 'function' ? coin : () => coin
  const add = (seat: number, names: string[], zone = HAND) => { game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  const handOf = (seat: number) => data.seats[seat].piles[HAND].map(c => data.prints[c.print].name)
  const playTrainer = (seat: number, name: string) => {
    const v = seat ? g.b : g.a, c = data.seats[seat].piles[HAND].find(q => data.prints[q.print].name === name)
    assert.ok(c, `${name} is in the hand of seat ${seat}`)
    v.do({ do: 'place', moves: [{ id: c.id, ...toTable(seats(2)[seat], 1.32, -0.72) }], up: true })
  }
  const use = (name: string, seat = 0) => { const v = seat ? g.b : g.a; v.do({ do: 'ability', id: g.card(name, seat)!.id }); const q = g.q(v); if (q?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value }) }
  const answer = (seat: number, port: string, value?: number) => { const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q, `a question for seat ${seat}`); const c = q.choices.find(x => x.port === port && (value === undefined || x.value === value)); assert.ok(c, `${port} ${value ?? ''} offered`); v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const next = () => g.a.do({ do: 'turnto', by: 1 })
  return { ...g, game, data, rules, add, handOf, playTrainer, use, answer, next }
}

test('a power puts up to two cards of the opponent hand face down aside, hidden and not counted in hand, and returns them at the end of that opponent next turn', t => {
  const g = start(t, ['Levy'], ['Plain'], {}, [], true)
  g.add(1, ['One', 'Two', 'Three'])
  g.add(1, ['Plain'], g.rules.deck!)
  g.use('Levy')
  const qa = g.q(g.a); assert.ok(qa?.choices.length, 'Ann chooses how many up to two')
  assert.ok(!g.q(g.b), 'Bob is not asked')
  assert.ok(!/One|Two|Three/.test(JSON.stringify(qa)), 'the cards are chosen without looking at them')
  assert.deepEqual(qa!.choices.map(c => c.value).sort(), [0, 1, 2], 'up to two')
  g.answer(0, 'n', 2)
  assert.equal(g.handOf(1).length, 1, 'two cards left Bob hand')
  assert.equal(g.data.table.filter(c => /One|Two|Three/.test(g.data.prints[c.print].name)).length, 0, 'they are not in play')
  assert.ok(!/One|Two|Three/.test(g.lines(g.a).join(' ')), 'the log does not name them')
  const seen = (view: unknown) => (JSON.stringify(view).match(/"name":"(One|Two|Three)"/g) ?? []).length
  assert.equal(seen(g.b.view), 1, 'only the one card still in Bob hand is in the view, the two aside are hidden')
  assert.equal(g.data.seats[1].piles[g.rules.discard!].length, 0, 'not discarded')

  // On the opponent next turn they still do not count in hand and cannot be used.
  g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.handOf(1).length, 2, 'the one drawn this turn is in Bob hand, the two aside are not counted')
  assert.equal(seen(g.b.view), 1, 'still hidden during the next turn')

  // At the end of that turn they come back into the hand.
  g.next()
  assert.equal(g.handOf(1).length, 4, 'both cards returned at the end of the opponent next turn')
  assert.deepEqual(g.handOf(1).sort(), ['One', 'Plain', 'Three', 'Two'], 'all three cards are in hand again')
})

test('the power may choose none, and with an empty hand asks nothing, and one card chosen returns too', t => {
  const g = start(t, ['Levy'], ['Plain'], {}, [], true)
  g.add(1, ['One', 'Two'])
  g.use('Levy'); g.answer(0, 'n', 0)
  assert.equal(g.handOf(1).length, 2, 'no card was set aside')
  assert.ok(!g.q(g.a) && !g.q(g.b), 'no question remains')
  g.handOf(1)
  assert.deepEqual(g.handOf(1).sort(), ['One', 'Two'], 'both cards remain in hand')

  const h = start(t, ['Levy'], ['Plain'], {}, [], true)
  h.use('Levy')
  assert.ok(!h.q(h.a) && !h.q(h.b), 'with an empty hand the power just does nothing')
  assert.equal(h.data.table.filter(c => /One|Two|Three/.test(h.data.prints[c.print].name)).length, 0)

  const k = start(t, ['Levy'], ['Plain'], {}, [], true)
  k.add(1, ['One', 'Two'])
  k.use('Levy'); k.answer(0, 'n', 1)
  assert.equal(k.handOf(1).length, 1, 'one card is set aside')
  k.b.do({ do: 'turnto', by: 1 }); k.next()
  assert.deepEqual(k.handOf(1).sort(), ['One', 'Two'], 'the one card comes back at the end of that turn')
})

test('the power returns the cards even after the Pokemon that used it leaves play', t => {
  const g = start(t, ['Levy', 'Helper'], ['Striker'], { b: ['Fire Energy'] }, [], true)
  g.add(1, ['One', 'Two', 'Three'])
  g.use('Levy'); g.answer(0, 'n', 2)
  g.b.do({ do: 'turnto', by: 1 })
  // Bob attacks and Knocks Out Levy during the turn.
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); const q = g.q(g.b); assert.ok(q, 'Bob may attack')
  const c = q!.choices.find(x => x.port === 'attack')!; g.b.do({ do: 'answer', step: q!.step, port: 'attack', value: c.value })
  const ko = g.q(g.a); assert.ok(ko?.choices.some(x => x.port === 'out'), 'Levy is asked to be Knocked Out')
  g.a.do({ do: 'answer', step: ko!.step, port: 'out' })
  assert.equal(g.card('Levy', 0), undefined, 'Levy left play')
  assert.deepEqual(g.handOf(1).sort(), ['One', 'Three', 'Two'], 'the two cards still return at the end of the turn')
})

test('on heads the whole opponent hand is set aside, new cards drawn this turn are used, and they all come back at the end of that turn', t => {
  const g = start(t, ['Plain'], ['Plain'], {}, ['Trickler'], true)
  g.add(1, ['One', 'Two', 'Three'], HAND)
  g.add(1, ['ClearHand'], g.rules.deck!)
  g.playTrainer(0, 'Trickler')
  assert.equal(g.handOf(1).length, 0, 'the whole hand is set aside')
  assert.ok(!/One|Two|Three/.test(g.lines(g.a).join(' ')), 'the log does not name set aside cards')
  assert.ok(!/"name":"(One|Two|Three)"/.test(JSON.stringify(g.b.view)), 'nobody may see them')
  assert.equal(g.data.seats[0].piles[g.rules.discard!].length, 1, 'the Trainer is discarded')

  g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.handOf(1).length, 1, 'Bob draws a card for the turn and may use it')
  g.playTrainer(1, 'ClearHand')
  assert.equal(g.handOf(1).length, 0, 'the drawn card is discarded, not the cards set aside')
  assert.ok(!g.data.seats[1].piles[g.rules.discard!].some(c => /One|Two|Three/.test(g.data.prints[c.print].name)), 'none of the set aside cards was discarded')
  assert.ok(!/"name":"(One|Two|Three)"/.test(JSON.stringify(g.b.view)), 'still hidden')
  g.next()
  assert.deepEqual(g.handOf(1).sort(), ['One', 'Three', 'Two'], 'all three return at the end of the next turn')
})

test('on tails the turn ends immediately and no card is set aside', t => {
  const g = start(t, ['Plain'], ['Plain'], {}, ['Trickler'], false)
  g.add(1, ['One', 'Two', 'Three'], HAND)
  g.playTrainer(0, 'Trickler')
  assert.equal(g.handOf(1).length, 3, 'nothing was set aside')
  assert.equal(g.data.turn.seat, 1, 'the turn passed straight to Bob')
  assert.ok(!g.q(g.a), 'Ann cannot attack or continue this turn')
  g.next()
  assert.deepEqual(g.handOf(1).sort(), ['One', 'Three', 'Two'], 'the hand was never touched')
})

test('with an empty hand the Trainer may still be played on heads and sets nothing aside', t => {
  const g = start(t, ['Plain'], ['Plain'], {}, ['Trickler'], true)
  g.add(1, ['Plain'], g.rules.deck!)
  g.playTrainer(0, 'Trickler')
  assert.equal(g.handOf(1).length, 0)
  assert.ok(!g.q(g.a) && !g.q(g.b))
  g.b.do({ do: 'turnto', by: 1 }); g.next()
  assert.equal(g.handOf(1).length, 1, 'only the card drawn at the start of the turn')
})
