import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Frost: mon('[W][W][C] Frost Hold: 70 damage. If your opponent doesn\'t discard a card from his or her hand, the Defending Pokemon is now Paralyzed.'),
  Repel: mon("[C][C] Push Back: Flip a coin. If heads, your opponent returns the Defending Pokemon and all cards attached to it to his or her hand. (If your opponent doesn't have any Benched Pokemon or other Active Pokemon, this attack does nothing.)"),
  Blaze: mon("[R][R][R][C] Scorch: 120 damage. Flip a coin. If heads, discard 2 Energy cards attached to Blaze. If tails, discard 4 Energy cards attached to Blaze. (If you can't, this attack does nothing.)", { HP: '200' }),
  Pair: mon("[C] Spark: 120 damage. Flip a coin. If heads, discard 2 Energy cards attached to Pair. If tails, discard 4 Energy cards attached to Pair. (If you can't, this attack does nothing.)", { HP: '200' }),
  'Twin Energy': { Stage: 'Energy - Special', Text: 'Twin Energy provides [C][C] Energy.' },
  Retro: mon("[C] Hush: If your opponent has 5 or more Prizes, shuffle your hand into your deck and then draw 6 cards. If your opponent has exactly 2 Prizes, choose 1 of your opponent's Evolved Pokemon. Your opponent puts the top card on that Evolved Pokemon on the bottom of his or her deck. (This counts as devolving that Pokemon.)"), Evolved: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Gloop: mon('[W] Gloop: If an attack would do damage to this Pokemon during your opponent\'s next turn, your opponent flips a coin. If tails, prevent all damage to this Pokemon from that attack. (Any other effects of that attack happen.)'), Hard: mon('[C] Bash: 70 damage.'),
  Blazer: mon('[R][R][C] Kindle Ring: 100 damage. Discard 2 [R] Energy or 1 React Energy card attached to this Pokemon.', { HP: '200' }), 'React Energy': energy,
  Hunter: mon('[C][C][C][C] Guard Swipe: 60+ damage. If Cubling is on your Bench, this attack does 60 damage plus 20 more damage. If Cubling is on your Bench and has any damage counters on it, this attack does 60 damage plus 40 more damage and remove all damage counters from that Pokemon.', { HP: '200' }), Cubling: mon(),
  'Fire Energy': energy, 'Water Energy': energy, Spare: mon(),
}
/** Ann attacks Bob. `coins` is how the next coins fall. */
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  return g
}
type G = ReturnType<typeof duel>
const add = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
const FIRE = { a: ['Fire Energy', 'Fire Energy'] }
const ICE = { a: ['Water Energy', 'Water Energy', 'Fire Energy'] }
const energyOn = (g: G, n: string) => g.data.table.filter(c => c.on === g.card(n).id && !c.under).length
const harm = (g: G) => (g.card('Plain', 1).counters.white ?? 0) * 10
const paralyzed = (g: G) => /Plain is now Paralyzed/.test(g.lines(g.a).join('\n'))

test('Frost Hold paralyzes only when the opponent does not discard from the hand', t => {
  const none = start(t, ['Frost'], ['Plain'], ICE); none.hit(); assert.equal(none.q(none.b)?.choices.length, 2, 'Bob is asked')
  none.answer(none.b, 1); assert.ok(paralyzed(none), 'declined, so paralyzed')
  const declines = start(t, ['Frost'], ['Plain'], ICE); add(declines, 1, HAND, ['Spare']); declines.hit()
  declines.answer(declines.b, 1); assert.equal(declines.b.hand().length, 1, 'nothing discarded'); assert.ok(paralyzed(declines))
  const pays = start(t, ['Frost'], ['Plain'], ICE); add(pays, 1, HAND, ['Spare']); pays.hit(); pays.answer(pays.b, 0)
  assert.equal(pays.b.hand().length, 0, 'Bob discarded the card')
  assert.ok(!paralyzed(pays), 'discarded, so not paralyzed')
})

test('a coin that comes up heads returns the Defending Pokemon to the hand, if there is a Benched one', t => {
  const heads = start(t, ['Repel'], ['Plain', 'Spare'], FIRE, [true]); heads.hit(); assert.equal(heads.b.hand().length, 1, 'Plain went back to Bob\'s hand')
  const tails = start(t, ['Repel'], ['Plain', 'Spare'], FIRE, [false]); tails.hit(); assert.equal(tails.b.hand().length, 0, 'tails: Plain stays in play')
  const alone = start(t, ['Repel'], ['Plain'], FIRE, [true]); alone.hit(); assert.equal(alone.b.hand().length, 0, 'no Benched Pokemon: nothing happens')
})

test('a coin discards 2 or 4 Energy from the attacker, and when there are not enough the attack does nothing', t => {
  const fire = (n: number) => Array(n).fill('Fire Energy')
  /** Ann attacks, then chooses which Energy to discard when there are cards to choose from. */
  const burn = (g: G, n: number) => { g.hit(); const q = g.q(); if (q?.cards) g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.slice(0, n).map(c => c.id) }) }
  const heads = start(t, ['Blaze'], ['Plain'], { a: fire(4) }, [true]); burn(heads, 2); assert.equal(energyOn(heads, 'Blaze'), 2, 'two discarded on heads'); assert.equal(harm(heads), 120)
  const tails = start(t, ['Blaze'], ['Plain'], { a: fire(4) }, [false]); burn(tails, 4); assert.equal(energyOn(tails, 'Blaze'), 0, 'four discarded on tails')
  const short = start(t, ['Blaze'], ['Plain'], { a: fire(3) }, [false]); short.hit(); assert.equal(energyOn(short, 'Blaze'), 3, 'not 4: nothing is discarded'); assert.equal(harm(short), 0, 'and nothing happens')
  const one = start(t, ['Blaze'], ['Plain'], { a: fire(1) }, [true]); one.hit(); assert.equal(energyOn(one, 'Blaze'), 1, 'not 2: nothing'); assert.equal(harm(one), 0)
})

test('the count for Blazing Wave is of Energy cards, so one card that provides 2 is not 2 cards', t => {
  const g = start(t, ['Pair'], ['Plain'], { a: ['Twin Energy'] }, [true]); g.hit()
  assert.equal(energyOn(g, 'Pair'), 1, 'one card, so not enough to discard 2: the card stays'); assert.equal(harm(g), 0, 'and the attack does nothing')
})

test('Ancient Hush puts the top card of an Evolved Pokemon at the bottom of the deck, when the opponent has exactly 2 Prizes', t => {
  const two = start(t, ['Retro'], ['Evolved', 'Plain'], { a: ['Fire Energy'] }, [true]); add(two, 1, 'Prizes', ['Spare', 'Spare']); add(two, 1, 'Deck', ['Spare', 'Spare', 'Spare'])
  const base = two.card('Plain', 1)!, top = two.card('Evolved', 1)!; base.on = top.id; base.under = true
  two.hit(); const deck = two.data.seats[1].piles.Deck ?? []
  assert.equal(two.card('Evolved', 1), undefined, 'the Evolved Pokemon is gone from play'); assert.ok(two.card('Plain', 1), 'its basic is in play again')
  assert.equal(two.data.prints[deck[0].print].name, 'Evolved', 'the card went to the bottom of the deck')
  const three = start(t, ['Retro'], ['Evolved', 'Plain'], { a: ['Fire Energy'] }, [true]); add(three, 1, 'Prizes', ['Spare', 'Spare', 'Spare'])
  const low = three.card('Plain', 1)!; low.on = three.card('Evolved', 1)!.id; low.under = true
  three.hit(); assert.ok(three.card('Evolved', 1), 'with 3 Prizes nothing happens')
})

test('a coin of the opponent prevents the damage of their next attack on tails only', t => {
  for (const [coin, dealt] of [[false, 0], [true, 70]] as const) {
    const g = start(t, ['Gloop'], ['Hard'], { a: ['Water Energy'], b: ['Fire Energy'] }, [coin]); g.hit()
    g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b)
    assert.equal(g.harm('Gloop', 0), dealt, coin ? 'heads: the damage goes through' : 'tails: prevented')
  }
})

test('Kindle Ring discards 2 Fire Energy or 1 React Energy, the attacker chooses', t => {
  const pick = (g: G, n: number) => { const q = g.q(); if (q?.cards) g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.slice(0, n).map(c => c.id) }) }
  const fire = start(t, ['Blazer'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'React Energy'] }, [true]); fire.hit()
  assert.equal(fire.q()?.choices.length, 2, 'two ways to pay the discard'); fire.answer(fire.a, 0); pick(fire, 2)
  assert.equal(energyOn(fire, 'Blazer'), 1, 'two Fire Energy went, the React Energy stays')
  const react = start(t, ['Blazer'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'React Energy'] }, [true]); react.hit(); react.answer(react.a, 1); pick(react, 1)
  assert.equal(energyOn(react, 'Blazer'), 2, 'one React Energy went')
})

test('Guard Swipe adds 20 for a Cubling on the Bench, and 40 and a heal when that Cubling has damage', t => {
  const four = Array(4).fill('Water Energy'), harmOn = (g: G, n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10
  const alone = start(t, ['Hunter'], ['Plain'], { a: four }, [true]); alone.hit(); assert.equal(harmOn(alone, 'Plain'), 60, 'no Cubling: 60')
  const benched = start(t, ['Hunter', 'Cubling'], ['Plain'], { a: four }, [true]); benched.hit(); assert.equal(harmOn(benched, 'Plain'), 80, 'Cubling on the Bench: 60 plus 20')
  const hurt = start(t, ['Hunter', 'Cubling'], ['Plain'], { a: four }, [true]); const cub = hurt.card('Cubling', 0)!; cub.counters.white = 2
  hurt.hit(); assert.equal(harmOn(hurt, 'Plain'), 100, 'damaged Cubling: 60 plus 40'); assert.equal(harmOn(hurt, 'Cubling', 0), 0, 'and its counters are removed')
})
