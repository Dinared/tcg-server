import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playable } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import { Viewer } from './room.ts'

const mon = (more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text: '', ...more })
const SMALL = ' | You may play any number of Item cards during your turn.'
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text: Text + SMALL })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Other: mon(), Third: mon(), Grow: mon({ Stage: 'Stage 1 - Plain' }), Zed: mon(), Trinket: item('Draw a card.'), 'Fire Energy': { Stage: 'Energy' },
  Dealer: { Stage: 'Trainer', Text: 'Draw up to 3 cards.' },
  Wager: { Stage: 'Trainer - Supporter', Text: "Each player shuffles their hand into their deck, and you and your opponent play ''Rock-Paper-Scissors.'' The player who wins draws up to 4 cards. The player who loses draws up to 2 cards. (You draw your cards first.)" },
  Capsule: { Stage: 'Trainer', Text: "Your opponent may choose 3 Basic Pokemon, Evolution, and/or basic Energy cards in their discard pile. (If your opponent doesn't have that many, they chooses all of them.) If your opponent chooses any cards, they shuffles them into their deck. Either way, you may do the same, and you can't play any more Trainer cards this turn." },
  Boost: { Stage: 'Trainer', Text: "Move 1 Energy card attached to the Defending Pokemon to another of your opponent's Pokemon. Or, switch 1 of your opponent's Benched Pokemon with 1 of the Defending Pokemon. Your opponent chooses the Defending Pokemon to switch." },
}
const cards = (names: string[]) => names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }))
const answerYes = (v: Viewer, q: { step: number; choices: { port: string; value?: number }[] }, yes = true) => {
  const c = q.choices.find(c => c.port === (yes ? 'yes' : 'no'))!; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}

test('the new trainer wordings are read whole and can be played', () => {
  for (const n of ['Wager', 'Capsule', 'Boost']) {
    const lines = readPokemon({ name: n, text: CARDS[n].Text }); assert.ok(lines.every(l => l.kind !== 'manual'), n); assert.ok(playable(lines), n)
  }
})

test('a wager with single quotes asks the winner how many cards to draw first, then the loser', t => {
  const setup = (win: boolean) => {
    const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Wager', 'Zed']), { game } = g.room, deck = game.rules.deck!
    game.add(0, cards(Array<string>(5).fill('Plain')), deck, 'x'); game.add(1, cards(Array<string>(5).fill('Plain')), deck, 'x')
    game.coin = () => win; g.put(g.a, 'Wager', 1.32, -0.72, true)
    return g
  }
  const g = setup(true), qa = g.q(g.a)!
  assert.equal(qa.choices[0].value, 4, 'the winner draws up to four')
  g.a.do({ do: 'answer', step: qa.step, port: 'n', value: 3 }); const qb = g.q(g.b)!
  assert.equal(qb.choices[0].value, 2, 'the loser draws up to two')
  g.b.do({ do: 'answer', step: qb.step, port: 'n', value: 1 })
  const deckKey = g.room.game.rules.deck!, discardKey = g.room.game.rules.discard!
  assert.equal(g.data.seats[0].piles[HAND].length, 3); assert.equal(g.data.seats[1].piles[HAND].length, 1)
  const names0 = (zone: string) => [...g.data.seats[0].piles[HAND], ...g.data.seats[0].piles[deckKey]].filter(q => g.data.prints[q.print].name === 'Zed')
  assert.equal(names0(deckKey).length, 1, 'the old hand was shuffled into the deck and is still there once')
  assert.ok(g.data.seats[0].piles[discardKey].some(c => g.data.prints[c.print].name === 'Wager'))

  const h = setup(false), first = h.q(h.a)!
  assert.equal(first.choices[0].value, 2, 'the loser draws first')
  h.a.do({ do: 'answer', step: first.step, port: 'n', value: 1 }); const second = h.q(h.b)!
  assert.equal(second.choices[0].value, 4, 'then the winner draws up to four')
  h.b.do({ do: 'answer', step: second.step, port: 'n', value: 1 }); assert.equal(h.data.seats[0].piles[HAND].length, 1)
})

test('a wager waits through a new start of the server and both players answer the same question', t => {
  const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Wager', 'Zed']), { game } = g.room, deck = game.rules.deck!
  game.add(0, cards(Array<string>(5).fill('Plain')), deck, 'x'); game.add(1, cards(Array<string>(5).fill('Plain')), deck, 'x'); game.coin = () => true
  g.put(g.a, 'Wager', 1.32, -0.72, true); assert.ok(g.q(g.a))
  const room = g.again(), a = new Viewer(room, null, g.a.key), b = new Viewer(room, null, g.b.key), qa = g.last(a)!.question!
  assert.equal(qa.choices[0].value, 4); a.do({ do: 'answer', step: qa.step, port: 'n', value: 1 })
  const qb = g.last(b)!.question!; assert.equal(qb.choices[0].value, 2); b.do({ do: 'answer', step: qb.step, port: 'n', value: 1 })
  assert.equal(room.game.data.seats[0].piles[HAND].length, 1); assert.equal(room.game.data.seats[1].piles[HAND].length, 1)
})

test('the opponent may shuffle three of their cards back, then you may do the same, and no more Trainers can be played either way', t => {
  const setup = (bDiscard: string[], aDiscard = ['Plain', 'Fire Energy', 'Grow']) => {
    const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Capsule', 'Trinket']), { game } = g.room, deck = game.rules.deck!, discard = game.rules.discard!
    game.add(0, cards(aDiscard), discard, 'x'); game.add(1, cards(bDiscard), discard, 'x')
    game.add(0, cards(Array<string>(4).fill('Plain')), deck, 'x'); game.add(1, cards(Array<string>(4).fill('Plain')), deck, 'x')
    g.put(g.a, 'Capsule', 1.32, -0.72, true)
    return g
  }
  const g = setup(['Plain', 'Fire Energy', 'Grow', 'Plain', 'Fire Energy']), game = g.room.game
  const bob = g.q(g.b)!; assert.deepEqual(bob.choices.map(c => c.port), ['yes', 'no'], 'the opponent decides first')
  answerYes(g.b, bob, true)
  const pick = g.q(g.b)!; assert.ok(pick.cards, 'the opponent chooses three of the five cards'); assert.equal(pick.least, 3); assert.equal(pick.most, 3)
  const chosen = pick.cards!.filter(c => c.ok).slice(0, 3).map(c => c.id)
  g.b.do({ do: 'answer', step: pick.step, port: 'pick', ids: chosen })
  const ann = g.q(g.a)!; assert.deepEqual(ann.choices.map(c => c.port), ['yes', 'no'], 'then you are asked')
  answerYes(g.a, ann, true); assert.ok(!g.q(g.a), 'you have exactly three, so all are chosen')
  assert.equal(g.data.seats[1].piles[game.rules.discard!].length, 2, 'the opponent shuffled three cards in')
  assert.deepEqual(g.data.seats[0].piles[game.rules.discard!].map(c => g.data.prints[c.print].name), ['Capsule'], 'you shuffled all your cards in')
  assert.equal(g.data.seats[1].piles[game.rules.deck!].length, 7)
  g.a.got = []; g.put(g.a, 'Trinket', 1.32, -0.72, true)
  assert.match(g.notices(g.a).at(-1) ?? '', /keeps you from playing Trinket/)
  assert.ok(g.a.hand().some(c => c.front.name === 'Trinket'), 'the Item stays in hand')

  const no = setup(['Plain', 'Fire Energy']), n = no.room.game, bobQ = no.q(no.b)!
  answerYes(no.b, bobQ, false)
  assert.equal(n.data.seats[1].piles[n.rules.discard!].length, 2, 'declined: nothing is shuffled')
  const annQ = no.q(no.a)!; assert.deepEqual(annQ.choices.map(c => c.port), ['yes', 'no'], 'you may still do the same')
  answerYes(no.a, annQ, true); assert.ok(!no.q(no.a), 'with fewer than three, all are taken without a choice')
  assert.deepEqual(n.data.seats[0].piles[n.rules.discard!].map(c => n.data.prints[c.print].name), ['Capsule'], 'all are shuffled')
  no.a.got = []; no.put(no.a, 'Trinket', 1.32, -0.72, true)
  assert.match(no.notices(no.a).at(-1) ?? '', /keeps you from playing Trinket/, 'the restriction counts either way')
})

test('when the opponent has no cards to shuffle the same wording still asks them and lets you act', t => {
  const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Capsule', 'Trinket']), { game } = g.room, discard = game.rules.discard!
  game.add(0, cards(['Plain']), discard, 'x'); game.add(0, cards(['Plain', 'Plain', 'Plain']), game.rules.deck!, 'x'); game.add(1, cards(['Plain', 'Plain']), game.rules.deck!, 'x')
  g.put(g.a, 'Capsule', 1.32, -0.72, true)
  const bob = g.q(g.b)!; answerYes(g.b, bob, true); assert.ok(!g.q(g.b), 'there is nothing to choose with an empty discard pile')
  const ann = g.q(g.a)!; assert.ok(ann); answerYes(g.a, ann, true); assert.deepEqual(g.data.seats[0].piles[discard].map(c => g.data.prints[c.print].name), ['Capsule'])
  assert.equal(g.data.seats[1].piles[discard].length, 0)
  g.a.got = []; g.put(g.a, 'Trinket', 1.32, -0.72, true); assert.match(g.notices(g.a).at(-1) ?? '', /keeps you from playing Trinket/)
})

test('a saved choice about the opponent\'s cards comes back with the same question', t => {
  const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Capsule']), { game } = g.room, discard = game.rules.discard!
  game.add(1, cards(['Plain', 'Grow', 'Fire Energy', 'Plain']), discard, 'x'); game.add(1, cards(Array<string>(4).fill('Plain')), game.rules.deck!, 'x')
  g.put(g.a, 'Capsule', 1.32, -0.72, true)
  const bob = g.q(g.b)!; answerYes(g.b, bob, true)
  const pick = g.q(g.b)!; assert.ok(pick.cards)
  const room = g.again(), b = new Viewer(room, null, g.b.key), q = g.last(b)!.question!
  assert.ok(q.cards, 'the opponent is asked again about the same cards')
  const ids = q.cards!.filter(c => c.ok).slice(0, 3).map(c => c.id)
  b.do({ do: 'answer', step: q.step, port: 'pick', ids })
  assert.equal(room.game.data.seats[1].piles[room.game.rules.discard!].length, 1)
})

test('one of the two effects is chosen, moving an Energy or switching with the choice of the opponent', t => {
  const setup = (bobs: string[]) => {
    const g = duel(t, CARDS, ['Plain'], bobs, { b: ['Fire Energy'] }, ['Boost'])
    g.room.game.coin = () => true; g.put(g.a, 'Boost', 1.32, -0.72, true)
    const q = g.q(g.a)!
    assert.deepEqual(q.choices.map(c => c.label), ['Move an Energy card', 'Switch the Defending Pokemon'])
    return { g, q }
  }
  const moved = setup(['Next', 'Other']), game = moved.g.room.game
  moved.g.a.do({ do: 'answer', step: moved.q.step, port: 'choose', value: 1 })
  const other = moved.g.card('Other', 1)!
  assert.ok(moved.g.data.table.some(c => c.on === other.id && moved.g.data.prints[c.print].name === 'Fire Energy'), 'the Energy card is on the other Pokemon')
  assert.ok(!moved.g.data.table.some(c => c.on === moved.g.card('Next', 1)!.id && moved.g.data.prints[c.print].name === 'Fire Energy'), 'and no longer on the Defending Pokemon')
  assert.ok(game.data.seats[0].piles[game.rules.discard!].some(c => game.data.prints[c.print].name === 'Boost'))

  const switched = setup(['Next', 'Other', 'Third'])
  switched.g.a.do({ do: 'answer', step: switched.q.step, port: 'choose', value: 2 })
  const ask = switched.g.q(switched.g.a)!; assert.ok(ask.cards, 'you choose which of the opponent\'s Benched Pokemon comes up')
  assert.ok(!switched.g.q(switched.g.b), 'the opponent is not asked')
  switched.g.a.do({ do: 'answer', step: ask.step, port: 'pick', ids: [switched.g.card('Third', 1)!.id] })
  assert.equal(switched.g.slot('Third', 1), 'active'); assert.equal(switched.g.slot('Next', 1), 'bench'); assert.equal(switched.g.slot('Other', 1), 'bench')
})

test('moving an Energy is not possible when the opponent has no other Pokemon, and the card is still used up', t => {
  const g = duel(t, CARDS, ['Plain'], ['Next'], { b: ['Fire Energy'] }, ['Boost'])
  g.put(g.a, 'Boost', 1.32, -0.72, true); const q = g.q(g.a)!
  g.a.do({ do: 'answer', step: q.step, port: 'choose', value: 1 })
  assert.ok(!g.q(g.a)); assert.ok(g.data.table.some(c => c.on === g.card('Next', 1)!.id && g.data.prints[c.print].name === 'Fire Energy'))
  assert.ok(g.data.seats[0].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === 'Boost'))
})

test('a wager always offers at least one card to each player, and an ordinary draw up to still offers none', t => {
  const setup = (win: boolean) => {
    const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Wager', 'Zed']), { game } = g.room, deck = game.rules.deck!
    game.add(0, cards(Array<string>(5).fill('Plain')), deck, 'x'); game.add(1, cards(Array<string>(5).fill('Plain')), deck, 'x')
    game.coin = () => win; g.put(g.a, 'Wager', 1.32, -0.72, true)
    return g
  }
  const g = setup(true), qa = g.q(g.a)!
  assert.deepEqual(qa.choices.map(c => c.value), [4, 3, 2, 1], 'the winner may not choose to draw none')
  g.a.do({ do: 'answer', step: qa.step, port: 'n', value: 1 }); const qb = g.q(g.b)!
  assert.deepEqual(qb.choices.map(c => c.value), [2, 1], 'the loser may not choose to draw none either')
  g.b.do({ do: 'answer', step: qb.step, port: 'n', value: 1 })

  const h = setup(false), first = h.q(h.a)!
  assert.deepEqual(first.choices.map(c => c.value), [2, 1], 'the loser may not draw none')
  h.a.do({ do: 'answer', step: first.step, port: 'n', value: 1 }); const second = h.q(h.b)!
  assert.deepEqual(second.choices.map(c => c.value), [4, 3, 2, 1], 'the winner may not draw none')

  const one = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Wager']), game = one.room.game, deck = game.rules.deck!, pile = game.data.seats[0].piles[deck]
  pile.splice(0, pile.length); game.add(0, cards(['Plain']), deck, 'x')
  game.coin = () => true; one.put(one.a, 'Wager', 1.32, -0.72, true)
  const only = one.q(one.a)!
  assert.deepEqual(only.choices.map(c => c.value), [1], 'with one card in the deck exactly one is offered')
  one.a.do({ do: 'answer', step: only.step, port: 'n', value: 1 })
  assert.equal(one.data.seats[0].piles[HAND].length, 1, 'and that card is drawn')

  const dealer = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Dealer']); dealer.room.game.add(0, cards(Array<string>(5).fill('Plain')), dealer.room.game.rules.deck!, 'x')
  dealer.put(dealer.a, 'Dealer', 1.32, -0.72, true)
  const up = dealer.q(dealer.a)!
  assert.deepEqual(up.choices.map(c => c.value), [3, 2, 1, 0], 'an ordinary draw up to still offers none')
})
