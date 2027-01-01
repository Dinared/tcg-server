import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), boss = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Seed: mon(), Wet: mon(undefined, { Type: 'Water' }), Weak: mon(undefined, { HP: '80' }),
  Sprout: mon(undefined, { Stage: 'Stage 1 - Seed' }), Bloom: mon(undefined, { Stage: 'Stage 2 - Sprout' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Fairy Energy': { Stage: 'Energy' },
  Cheer: boss('Draw a card.'), OldSupport: { Stage: 'Trainer - Supporter (Ancient)', Text: 'Draw a card.' },
  'A Red Ball': item('Draw a card.'), 'A Blue Ball': item('Draw a card.'),
  Gadget: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Holds.' }, Machine: { Stage: 'Trainer - Technical Machine', Text: 'Works.' }, Shovel: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Holds.' },
  Fling: item("Choose a random card from your opponent's hand, and your opponent reveals that card and shuffles it into their deck."),
  Ask: item('Ask your opponent if each player may take a Prize card. If yes, each player takes a Prize card. If no, you draw 4 cards.'),
  AskPick: item('Choose a Trainer card from your discard pile. Then, ask your opponent if you may put it into your hand. If yes, put that card into your hand. If no, draw 3 cards.'),
  Plead: mon('[C] Plead: Ask your opponent if you may draw 2 cards. If yes, draw 2 cards. If no, this attack does 20 damage to the Defending Pokemon.'),
  PleaTwo: mon("[C] Plea Two: Choose 2 cards from your discard pile. Then, ask your opponent if you may put them into your hand. If yes, put those cards into your hand. If no, this attack does 80 damage to your opponent's Active Pokemon."),
  Nod: mon("Poke-Power: Nod. Once during your turn (before your attack), you may ask your opponent to take a Prize card. If they does, you take a Prize card. If they doesn't, draw a card. | [C] Tap: 50 damage."),
  EitherFace: mon('[C] Either Face: Choose a player. That player shuffles their hand into their deck and draws 4 cards.'),
  Looker: item("Look at your opponent's hand, then choose you or your opponent. That player shuffles their hand into their deck and draws up to 5 cards."),
  NewHand: item('Shuffle your hand into your deck, then draw a new hand of the same number of cards.'),
  Engage: item('Your opponent may shuffle their hand into their deck and then draw 4 cards. Either way, you may shuffle your hand into your deck and draw 4 cards.'),
  PeekFive: item("Look at 5 cards from the top of your opponent's deck and put them back in the same order."),
  TopFour: item("Look at the top 4 cards of your opponent's deck. Put them back on top of your opponent's deck in any order."),
  TopCard: item("Look at the top card of your opponent's deck and put it back on top of their deck."),
  CoinTop: mon("[C] Coin Top: Flip a coin. If heads, look at the top 4 cards of your opponent's deck, and put them back on top of your opponent's deck in any order. If tails, look at the top 4 cards of your deck, and put them back on top of your deck in any order."),
  Pile: mon('[P][C] Pile: 40 damage. Look at a number of cards on top of your opponent\'s deck equal to the number of Energy cards attached to the Defending Pokemon. Put those cards in any order, and then put them back on top of your opponent\'s deck.'),
  Flutter: mon("[C] Flutter: 20 damage. Flip a coin. If heads, look at your opponent's hand and choose 1 card. Your opponent discards the card you chose."),
  Aside: mon("[D][C] Aside: 30 damage. Look at your opponent's hand and choose 1 Basic Pokemon or Evolution card you find there. Your opponent puts it at the bottom of their deck."),
  Brain: mon("[P] Brain: Your opponent reveals their hand. Choose a card from there and put it on the bottom of your opponent's deck."),
  Fetch: mon("[C] Fetch: Your opponent reveals their hand, and you put an Item card you find there on the bottom of your opponent's deck."),
  Init: item("Flip 2 coins. If either of them is heads, look at your opponent's hand. For each heads, choose 1 card from your opponent's hand and put it on the bottom of your opponent's deck in any order."),
  Aroma: mon('[Y] Aroma: Flip 2 coins. If either of them is heads, your opponent reveals their hand. For each heads, choose a card you find there. Your opponent shuffles those cards into their deck.'),
  MakePay: mon("[C] Make Pay: 20 damage. If your opponent has 4 or more cards in their hand, they reveal their hand. Discard cards you find there until your opponent has exactly 4 cards in their hand."),
  Ominous: mon('[P] Ominous: Your opponent reveals their hand. If they have 4 or more cards in their hand, choose all but 3, and your opponent shuffles the chosen cards into their deck.'),
  Rob: mon("[D] Rob: Look at your opponent's hand. If your opponent has any Pokemon Tool or Technical Machine cards in their hand, put those cards on top of their deck. Your opponent shuffles their deck afterward."),
  Scam: mon("[C] Scam: Look at your opponent's hand. You may have your opponent shuffle a Supporter card you find there into their deck. If you do, your opponent draws a card."),
  PeekOne: mon("Poke-Power: Peek One. Once during your turn (before your attack), you may look at 1 of your Prize cards. Return that Prize card face down. This power can be used even if this Pokemon is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage."),
  SeeAll: item('Look at all of your face down Prize cards!'),
  SwapPrizes: item("Look at your opponent's Prize cards. You may have your opponent shuffle them into their deck. If you do, your opponent takes that many cards from the top of their deck and sets them aside as their new Prize cards (without looking at them)."),
  Moon: mon("Poke-Power: Dark Moon. As long as this Pokemon is your Active Pokemon and has a [D] Energy attached to it, once during your turn (before your attack), you may look at your opponent's hand. Choose from it a number of cards up to the number of [D] Energy attached to this Pokemon and shuffle them into your opponent's deck. Your opponent then draws the same number of cards from their deck. This power can't be used if this Pokemon is affected by a Special Condition. | [C] Tap: 50 damage."),
  Hurl: mon("[P] Hurl: Look at your opponent's hand and choose a number of Pokemon you find there up to the number of [P] Energy attached to this Pokemon. Put the Pokemon you chose in the Lost Zone."),
  Hollow: mon("[P] Hollow: Choose a number of your opponent's Stage 1 or Stage 2 Evolved Pokemon up to the amount of Energy attached to this Pokemon. Remove the highest Stage Evolution card from each of those Pokemon and put those cards back into your opponent's hand."),
  Collapse: mon("[C][C] Collapse: Discard the top card of your opponent's deck. If you played an Ancient Supporter card from your hand during this turn, discard 3 more cards in this way."),
  Sink: mon("[C] Sink: Discard the top card of your opponent's deck. If this Pokemon has a Shovel attached, discard 2 more cards from the top of your opponent's deck."),
  Burner: mon('[R] Burner: Discard all [R] Energy from this Pokemon. Then, discard a card from the top of your opponent\'s deck for each Energy you discarded in this way.'),
}

function match(t: TestContext, anns: string[], bobs: string[], more: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[]; deck?: string[]; theirs?: string[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, more.on ?? {}, more.hand ?? []), { game } = g.room, { rules } = game
  let i = 0; game.coin = () => more.coins?.[i++] ?? true
  rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: 'Lost Zone', label: 'Lost Zone' })
  for (const seat of [0, 1]) g.data.seats[seat].piles['Lost Zone'] = []
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  add(more.deck ?? [], 0); add(more.theirs ?? [], 1)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const who = (seat: number) => (seat ? g.b : g.a)
  const q = (seat = 0) => g.q(who(seat))
  const say = (label: string, seat = 0) => { const qq = q(seat); assert.ok(qq, `there is no question for ${label}`); const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`); who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  const answer = (port: string, seat = 0, value?: number) => { const qq = q(seat); assert.ok(qq, `there is no ${port} question`); const c = qq.choices.find(o => o.port === port && (value === undefined || o.value === value)); assert.ok(c, `${port} ${value} is not among ${qq.choices.map(o => `${o.port}:${o.value}`)}`); who(seat).do({ do: 'answer', step: qq.step, port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  const pick = (names: string[], seat = 0) => { const qq = q(seat); assert.ok(qq?.cards, `nothing to pick ${names.join(', ')} from`); const ids: string[] = []; for (const n of names) { const c: { id: string } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) } who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids }) }
  const done = (seat = 0) => { const qq = q(seat); assert.ok(qq?.cards, 'nothing to dismiss'); who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids: [] }) }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const use = (n: string) => { g.a.do({ do: 'ability', id: g.card(n).id }); if (q()?.choices[0]?.port === 'power') answer('power') }
  const go = (name?: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const qq = q(); assert.ok(qq, 'no attack question'); const c = qq.choices.find(o => o.port === 'attack' && (name ? o.label.startsWith(name) : true)); assert.ok(c, `no attack ${name}`); g.a.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value }) }
  const hand = (seat = 0) => pile(HAND, seat).toSorted(), gone = (seat = 0) => pile(rules.discard!, seat).toSorted(), lost = (seat = 0) => pile('Lost Zone', seat).toSorted()
  const log = (seat = 0) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n')
  const give = (names: string[], seat = 0, zone = rules.deck!) => add(names, seat, zone)
  const evolve = (seat: number, n: string, from: string) => { dataTurn(seat); who(seat).do({ do: 'evolve', id: g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === n)!.id, on: g.card(from, seat).id }) }
  const dataTurn = (seat: number) => { g.data.turn.seat = seat }
  const attach = (name: string, to: string, seat = 0) => { who(seat).do({ do: 'attach', ids: [g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === name)!.id], to: g.card(to, seat).id }) }
  return { ...g, game, rules, add, give, pile, q, say, answer, pick, done, play, use, go, hand, gone, lost, log, evolve, attach }
}

test('ashen bargain lets the opponent choose whether each takes a Prize or you draw', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Plain'], ['Plain'], { hand: ['Ask'], deck: ['Next', 'Next', 'Next', 'Next'] }); g.add(['Seed'], 0, 'Prizes'); g.add(['Wet'], 1, 'Prizes'); g.play('Ask')
    assert.ok(g.q(1), 'the opponent is asked'); assert.ok(!g.q(0)); g.answer(yes ? 'yes' : 'no', 1)
    assert.ok(!g.q()); assert.equal(g.hand(1).includes('Wet'), yes); assert.equal(g.hand().includes('Seed'), yes); assert.equal(g.hand().filter(n => n === 'Next').length, yes ? 0 : 4)
  }
})

test('a picked card from the discard pile is only taken if the opponent agrees', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Plain'], ['Plain'], { hand: ['AskPick'], deck: ['Next', 'Next', 'Next'] }); g.add(['Cheer', 'Gadget'], 0, 'Discard'); g.play('AskPick')
    assert.ok(!g.q(1), 'nobody is asked before the card is chosen'); g.pick(['Cheer']); assert.ok(!g.q(0)); assert.match(JSON.stringify(g.q(1)), /It is about Cheer/); assert.match(g.log(1), /chooses Cheer from their discard pile/); g.answer(yes ? 'yes' : 'no', 1)
    assert.equal(g.hand().includes('Cheer'), yes); assert.equal(g.gone().includes('Cheer'), !yes); assert.ok(g.gone().includes('Gadget')); assert.equal(g.hand().filter(n => n === 'Next').length, yes ? 0 : 3)
  }
})

test('a plea asks the opponent before drawing or dealing damage', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Plead'], ['Plain'], { deck: ['Next', 'Next'] }); g.go('Plead'); assert.ok(g.q(1)); assert.ok(!g.q(0)); g.answer(yes ? 'yes' : 'no', 1)
    assert.ok(!g.q()); assert.equal(g.hand().filter(n => n === 'Next').length, yes ? 2 : 0); assert.equal(g.harm('Plain'), yes ? 0 : 20)
  }
})

test('two cards of the discard pile go to the hand only when the opponent allows it, else damage', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['PleaTwo'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Cheer', 'Gadget', 'Next'], 0, 'Discard'); g.go('Plea Two'); assert.ok(!g.q(1)); g.pick(['Cheer', 'Gadget']); assert.match(JSON.stringify(g.q(1)), /Cheer and Gadget|Gadget and Cheer/); g.answer(yes ? 'yes' : 'no', 1)
    assert.ok(!g.q()); assert.equal(g.hand().includes('Cheer'), yes); assert.equal(g.hand().includes('Gadget'), yes); assert.equal(g.gone().includes('Cheer'), !yes); assert.equal(g.harm('Plain'), yes ? 0 : 80)
  }
  const few = match(t, ['PleaTwo'], ['Plain'], { on: { a: ['Fire Energy'] } }); few.add(['Cheer'], 0, 'Discard'); few.go('Plea Two'); few.answer('yes', 1); assert.ok(!few.q()); assert.ok(few.hand().includes('Cheer'))
  const none = match(t, ['PleaTwo'], ['Plain'], { on: { a: ['Fire Energy'] } }); none.go('Plea Two'); none.answer('no', 1); assert.equal(none.harm('Plain'), 80, 'the opponent is asked even if there is no card')
})

test('a power asks the opponent to take a Prize, and only then you take one', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Nod'], ['Plain'], { deck: ['Next'] }); g.add(['Seed'], 0, 'Prizes'); g.add(['Wet'], 1, 'Prizes'); g.use('Nod')
    assert.ok(g.q(1)?.choices.some(c => c.port === 'yes')); assert.ok(!g.q(0)); g.answer(yes ? 'yes' : 'no', 1)
    assert.ok(!g.q()); assert.equal(g.pile('Prizes', 1).length, yes ? 0 : 1); assert.equal(g.pile('Prizes', 0).length, yes ? 0 : 1); assert.equal(g.hand().filter(n => n === 'Next').length, yes ? 0 : 1)
  }
})

test('a chosen player shuffles their hand into the deck and draws four', t => {
  for (const who of ['You', 'Your opponent']) {
    const g = match(t, ['EitherFace'], ['Plain'], { on: { a: ['Fire Energy'] }, deck: ['Next', 'Next', 'Next', 'Next', 'Next', 'Next', 'Next', 'Next'], theirs: ['Next', 'Next', 'Next', 'Next', 'Next', 'Next', 'Next', 'Next'] }); g.add(['Wet', 'Wet'], 1, HAND); g.add(['Seed'], 0, HAND); g.go('Either Face'); g.say(who)
    assert.ok(!g.q(), 'drawing is automatic'); assert.equal(g.hand(0).length, who === 'You' ? 4 : 1); assert.equal(g.hand(1).length, who === 'Your opponent' ? 5 : 3)
    assert.equal(g.hand(0).length + g.hand(1).length + g.pile(g.rules.deck!).length + g.pile(g.rules.deck!, 1).length + g.gone().length, 19, 'cards are conserved')
  }
})

test('look at a hand, then choose the player to shuffle and draw up to five', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Looker'], deck: Array<string>(20).fill('Next') }); g.add(['Wet', 'Seed'], 1, HAND); g.play('Looker'); g.say('Your opponent'); assert.ok(g.q(1), 'the opponent chooses how many to draw'); g.answer('n', 1, 2)
  assert.ok(!g.q()); assert.equal(g.hand(1).length, 2); assert.equal(g.hand().length, 0); assert.equal(g.gone().includes('Looker'), true)
})

test('shuffling a hand into the deck and drawing the same number keeps the hand size', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['NewHand', 'Next', 'Wet'], deck: ['Seed', 'Zed', 'Plain'] }); g.play('NewHand'); assert.ok(!g.q()); assert.equal(g.hand().length, 2); assert.equal(g.pile(g.rules.deck!).length, 3); assert.equal(g.gone().includes('NewHand'), true)
})

test('either player may shuffle their hand and draw four, the opponent first', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Engage', 'Next'], deck: Array<string>(12).fill('Seed'), theirs: Array<string>(12).fill('Seed') }); g.add(['Wet', 'Wet'], 1, HAND); g.play('Engage'); g.answer('yes', 1); g.answer('yes', 0)
  assert.ok(!g.q()); assert.equal(g.hand(1).length, 4); assert.equal(g.hand().length, 4)
  const no = match(t, ['Plain'], ['Plain'], { hand: ['Engage', 'Next'], deck: Array<string>(12).fill('Seed') }); no.add(['Wet', 'Wet'], 1, HAND); no.play('Engage'); no.answer('no', 1); no.answer('no', 0); assert.equal(no.hand(1).length, 2); assert.equal(no.hand().length, 1)
})

test('the top cards of the other deck can be looked at without changing them', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['PeekFive'], theirs: ['Zed', 'Seed', 'Wet', 'Weak', 'Next', 'Plain'] }); g.play('PeekFive'); assert.ok(g.q(0)?.cards); assert.ok(!g.q(1)); g.done(0); assert.ok(!g.q()); assert.deepEqual(g.pile('Deck', 1), ['Zed', 'Seed', 'Wet', 'Weak', 'Next', 'Plain']); assert.doesNotMatch(g.log(), /Zed|Seed|Wet|Weak|Next|Plain/)
  const h = match(t, ['Plain'], ['Plain'], { hand: ['TopCard'], theirs: ['Zed', 'Seed'] }); h.play('TopCard'); assert.deepEqual(h.q(0)!.cards!.map(c => [c.front.name, c.ok]), [['Seed', false]]); assert.ok(!h.q(1)); h.done(0); assert.ok(!h.q()); assert.deepEqual(h.pile('Deck', 1), ['Zed', 'Seed']); assert.doesNotMatch(h.log(), /Zed|Seed/)
})

test('the top cards of the other deck can be put back in another order by who looked', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['TopFour'], theirs: ['Zed', 'Seed', 'Wet', 'Weak', 'Next'] }); g.play('TopFour')
  assert.equal(g.q(0)!.cards!.length, 4); assert.ok(!g.q(1)); g.pick(['Wet']); assert.ok(g.q(0)?.cards, 'more are ordered, one at a time'); g.pick(['Seed']); g.pick(['Next']); assert.ok(!g.q())
  assert.equal(g.pile('Deck', 1).length, 5); assert.equal(g.pile('Deck', 1).at(-1), 'Wet'); assert.equal(g.pile('Deck', 1)[0], 'Zed'); assert.doesNotMatch(g.log(), /Zed|Seed|Wet|Weak|Next/)
  const h = match(t, ['Plain'], ['Plain'], { hand: ['TopFour'], theirs: ['Zed', 'Seed', 'Wet', 'Weak', 'Next'] }); h.play('TopFour'); h.pick(['Seed']); h.pick(['Next']); h.pick(['Weak']); assert.ok(!h.q()); assert.deepEqual(h.pile('Deck', 1), ['Zed', 'Wet', 'Weak', 'Next', 'Seed'])
})

test('a coin decides whose top four cards are put back in any order', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['CoinTop'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [heads], deck: ['Zed', 'Seed', 'Wet', 'Weak', 'Next'], theirs: ['Zed', 'Seed', 'Wet', 'Weak', 'Next'] }); g.go('Coin Top')
    assert.equal(g.q(0)!.cards!.length, 4); g.pick(['Seed']); g.pick(['Weak']); g.pick(['Next']); assert.ok(!g.q())
    if (heads) { assert.equal(g.pile('Deck', 0).at(-1), 'Next'); assert.ok(g.hand(1).includes('Seed')); assert.equal(g.pile('Deck', 1).at(-1), 'Weak') }
    else { assert.equal(g.pile('Deck', 1).at(-1), 'Weak'); assert.equal(g.pile('Deck', 0).at(-1), 'Seed'); assert.ok(g.hand(1).includes('Next')) }
  }
})

test('the number of cards looked at on top of the other deck is the Energy attached to the Defending Pokemon', t => {
  const g = match(t, ['Pile'], ['Plain'], { on: { a: ['Psychic Energy', 'Psychic Energy'], b: ['Water Energy', 'Water Energy'] }, theirs: ['Zed', 'Seed', 'Wet', 'Weak'] }); g.go('Pile'); assert.ok(g.q(0)?.cards); g.pick(['Wet']); assert.ok(!g.q())
  assert.deepEqual(g.pile('Deck', 1), ['Zed', 'Seed', 'Weak']); assert.ok(g.hand(1).includes('Wet'), 'the chosen top card is drawn at the start of the next turn')
  const h = match(t, ['Pile'], ['Plain'], { on: { a: ['Psychic Energy', 'Psychic Energy'] }, theirs: ['Zed', 'Seed'] }); h.go('Pile'); assert.ok(!h.q()); assert.deepEqual(h.hand(1), ['Seed']); assert.deepEqual(h.pile('Deck', 1), ['Zed'])
})

test('a coin decides whether a card of the revealed hand is discarded or the attack does nothing', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Flutter'], ['Plain'], { coins: [heads] }); g.add(['Cheer', 'Next'], 1, HAND); g.go('Flutter'); assert.ok(g.q(0)?.cards || !heads); assert.ok(!g.q(1)); if (heads) { g.pick(['Cheer']); assert.deepEqual(g.hand(1), ['Next']); assert.deepEqual(g.gone(1), ['Cheer']) } else { assert.ok(!g.q()); assert.deepEqual(g.hand(1), ['Cheer', 'Next']); assert.equal(g.harm('Plain'), 20) }
  }
})

test('a chosen Basic or Evolution card of the revealed hand goes under the deck, and other cards are not offered', t => {
  const g = match(t, ['Aside'], ['Plain'], { on: { a: ['Darkness Energy', 'Darkness Energy'] }, theirs: ['Weak'] }); g.add(['Cheer', 'Next', 'Sprout'], 1, HAND); g.go('Aside'); assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Sprout']); g.pick(['Sprout']); assert.ok(!g.q()); assert.deepEqual(g.pile('Deck', 1), ['Sprout']); assert.deepEqual(g.hand(1), ['Cheer', 'Next', 'Weak'])
})

test('any revealed card can be chosen for the bottom of the opponent deck', t => {
  for (const choose of ['Cheer', 'Next']) { const g = match(t, ['Brain'], ['Plain'], { on: { a: ['Psychic Energy'] }, theirs: ['Weak'] }); g.add(['Cheer', 'Next'], 1, HAND); g.go('Brain'); g.pick([choose]); assert.deepEqual(g.pile('Deck', 1), [choose]); assert.deepEqual(g.hand(1), ['Weak'].concat(['Cheer', 'Next'].filter(n => n !== choose)).toSorted()) }
  const h = match(t, ['Fetch'], ['Plain'], { theirs: ['Weak'] }); h.add(['Cheer', 'Next'], 1, HAND); h.go('Fetch'); assert.ok(!h.q()?.cards); assert.deepEqual(h.hand(1), ['Cheer', 'Next', 'Weak']); const i = match(t, ['Fetch'], ['Plain'], { theirs: ['Weak'] }); i.add(['Gadget', 'A Red Ball', 'A Blue Ball', 'Cheer'], 1, HAND); i.go('Fetch'); assert.deepEqual(i.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['A Blue Ball', 'A Red Ball'], 'the old-style Tool is not an Item card for Fetch'); i.pick(['A Red Ball']); assert.deepEqual(i.pile('Deck', 1), ['A Red Ball']); assert.deepEqual(i.hand(1), ['A Blue Ball', 'Cheer', 'Gadget', 'Weak'])
})

test('for each heads one card of the revealed hand goes under the deck, but no coin means no choice', t => {
  for (const [coins, n] of [[[false, false], 0], [[true, false], 1], [[true, true], 2]] as const) {
    const g = match(t, ['Plain'], ['Plain'], { hand: ['Init'], coins: [...coins] }); g.add(['Cheer', 'Next', 'Wet'], 1, HAND); g.play('Init')
    const chosen: string[] = []; for (let k = 0; k < n; k++) { const qq = g.q(0); assert.ok(qq?.cards, `${coins} card ${k}`); const c = qq.cards.find(o => o.ok)!; chosen.push(c.front.name); g.pick([c.front.name]) }
    assert.ok(!g.q()); assert.deepEqual(g.pile('Deck', 1).slice(-n).toSorted(), chosen.toSorted()); assert.equal(g.hand(1).length, 3 - n)
  }
})

test('revealed cards are shuffled into the opponent deck for each heads', t => {
  for (const [coins, n] of [[[false, false], 0], [[true, false], 1], [[true, true], 2]] as const) {
    const g = match(t, ['Aroma'], ['Plain'], { on: { a: ['Fairy Energy'] }, coins: [...coins] }); g.add(['Cheer', 'Next', 'Wet'], 1, HAND); g.add(['Zed', 'Seed', 'Weak'], 1); g.go('Aroma')
    for (let k = 0; k < n; k++) { const qq = g.q(0); assert.ok(qq?.cards); g.pick([qq.cards.find(o => o.ok)!.front.name]) }
    assert.ok(!g.q()); assert.equal(g.hand(1).length + g.pile('Deck', 1).length, 6); assert.equal(g.hand(1).length, 4 - n, 'and one is drawn for the next turn')
  }
})

test('a revealed hand is cut to four or all but three, choosing only which cards go', t => {
  const g = match(t, ['MakePay'], ['Plain']); g.add(['Cheer', 'Next', 'Wet', 'Seed', 'Weak', 'Zed'], 1, HAND); g.go('Make Pay'); assert.equal(g.q(0)!.least, 2); assert.equal(g.q(0)!.most, 2); g.pick(['Cheer', 'Weak']); assert.equal(g.hand(1).length, 4); assert.deepEqual(g.gone(1).toSorted(), ['Cheer', 'Weak'])
  const h = match(t, ['MakePay'], ['Plain']); h.add(['Cheer', 'Next', 'Wet'], 1, HAND); h.go('Make Pay'); assert.ok(!h.q()); assert.deepEqual(h.hand(1), ['Cheer', 'Next', 'Wet'])
  const i = match(t, ['Ominous'], ['Plain'], { on: { a: ['Psychic Energy'] } }); i.add(['Cheer', 'Next', 'Wet', 'Seed', 'Weak'], 1, HAND); i.add(['Zed', 'Zed'], 1); i.go('Ominous'); assert.equal(i.q(0)!.least, 2); i.pick(['Cheer', 'Weak']); assert.equal(i.hand(1).length, 4, 'three kept and one drawn for the next turn'); assert.equal(i.pile('Deck', 1).length, 3)
  const j = match(t, ['Ominous'], ['Plain'], { on: { a: ['Psychic Energy'] } }); j.add(['Cheer', 'Next', 'Wet'], 1, HAND); j.go('Ominous'); assert.ok(!j.q()?.cards); assert.deepEqual(j.hand(1), ['Cheer', 'Next', 'Wet'])
})

test('Tools and Technical Machines of a revealed hand are shuffled back, and a Supporter may be', t => {
  const g = match(t, ['Rob'], ['Plain'], { on: { a: ['Darkness Energy'] } }); g.add(['Gadget', 'Machine', 'Next'], 1, HAND); g.go('Rob'); assert.ok(!g.q()?.cards); assert.equal(g.hand(1).length + g.pile('Deck', 1).length, 3); assert.ok(g.hand(1).includes('Next')); assert.deepEqual(g.hand(1).concat(g.pile('Deck', 1)).toSorted(), ['Gadget', 'Machine', 'Next'])
  const h = match(t, ['Rob'], ['Plain'], { on: { a: ['Darkness Energy'] } }); h.add(['Next', 'Cheer'], 1, HAND); h.go('Rob'); assert.ok(!h.q()); assert.deepEqual(h.hand(1), ['Cheer', 'Next'])
  const s = match(t, ['Scam'], ['Plain'], { hand: ['Scam'] }); s.add(['Cheer', 'Next'], 1, HAND); s.go('Scam'); s.answer('yes', 0); assert.ok(!s.q()); assert.deepEqual(s.hand(1), ['Cheer', 'Next']); assert.deepEqual(s.pile('Deck', 1), [])
  const no = match(t, ['Scam'], ['Plain'], { hand: ['Scam'] }); no.add(['Next'], 1, HAND); no.go('Scam'); assert.ok(!no.q()?.choices?.some(c => c.port === 'yes')); assert.deepEqual(no.hand(1), ['Next'])
  const decline = match(t, ['Scam'], ['Plain'], { hand: ['Scam'] }); decline.add(['Cheer'], 1, HAND); decline.go('Scam'); decline.answer('no', 0); assert.deepEqual(decline.hand(1), ['Cheer']); assert.deepEqual(decline.pile('Deck', 1), [])
})

test('looking at one or all face down Prize cards shows them only to their owner and changes nothing', t => {
  const g = match(t, ['PeekOne'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Zed', 'Seed'], 0, 'Prizes'); g.use('PeekOne'); assert.deepEqual(g.q(0)!.choices!.map(c => c.label), ['1', '2']); g.answer('n', 0, 0); assert.deepEqual(g.q(0)!.cards!.map(c => [c.front.name, c.ok]), [['Zed', false]]); assert.ok(!g.q(1)); g.done(0); assert.ok(!g.q()); assert.deepEqual(g.pile('Prizes', 0), ['Zed', 'Seed']); assert.doesNotMatch(g.log(), /Zed|Seed/)
  const h = match(t, ['Plain'], ['Plain'], { hand: ['SeeAll'] }); h.add(['Zed', 'Seed', 'Wet'], 0, 'Prizes'); h.play('SeeAll'); assert.deepEqual(h.q(0)!.cards!.map(c => c.front.name).toSorted(), ['Seed', 'Wet', 'Zed']); assert.ok(h.q(0)!.cards!.every(c => !c.ok)); assert.ok(!h.q(1)); h.done(0); assert.ok(!h.q()); assert.deepEqual(h.pile('Prizes', 0), ['Zed', 'Seed', 'Wet']); assert.doesNotMatch(h.log(), /Zed|Seed|Wet/)
})

test("the opponent's Prize cards may be shuffled into their deck and replaced face down", t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Plain'], ['Plain'], { hand: ['SwapPrizes'] }); g.add(['Zed', 'Seed'], 1, 'Prizes'); g.add(['Next', 'Wet', 'Weak'], 1); g.play('SwapPrizes')
    assert.deepEqual(g.q(0)!.cards!.map(c => [c.front.name, c.ok]).toSorted(), [['Seed', false], ['Zed', false]]); assert.ok(!g.q(1)); g.done(0); g.answer(yes ? 'yes' : 'no', 0); assert.ok(!g.q())
    assert.equal(g.pile('Prizes', 1).length, 2); assert.equal(g.pile('Deck', 1).length, 3); assert.ok(g.data.seats[1].piles['Prizes'].every(c => !c.up)); assert.doesNotMatch(g.log(), /Zed|Seed|Next|Wet|Weak/)
    if (!yes) assert.deepEqual(g.pile('Prizes', 1).toSorted(), ['Seed', 'Zed'])
  }
})

test('a power with a Darkness Energy shuffles up to as many chosen cards and the opponent draws as many', t => {
  const g = match(t, ['Moon'], ['Plain'], { on: { a: ['Darkness Energy', 'Darkness Energy'] } }); g.add(['Cheer', 'Next', 'Wet'], 1, HAND); g.use('Moon')
  assert.ok(g.q(0)?.cards); assert.equal(g.q(0)!.most, 2); assert.ok(!g.q(1)); g.pick(['Cheer', 'Next']); assert.ok(!g.q())
  assert.deepEqual(g.hand(1), ['Cheer', 'Next', 'Wet']); assert.deepEqual(g.pile('Deck', 1), [], 'the two cards are shuffled in and two are drawn')
  const h = match(t, ['Moon'], ['Plain'], { on: { a: ['Darkness Energy'] } }); h.add(['Cheer', 'Next'], 1, HAND); h.add(['Wet', 'Wet'], 1); h.use('Moon'); h.pick([]); assert.ok(!h.q()); assert.deepEqual(h.hand(1), ['Cheer', 'Next']); assert.equal(h.pile('Deck', 1).length, 2, 'choosing none draws none')
  const none = match(t, ['Moon'], ['Plain']); none.add(['Cheer'], 1, HAND); none.use('Moon'); assert.ok(!none.q(0) && !none.q(1), 'no Darkness Energy, no power')
})

test('as many Pokemon as Psychic Energy are picked from the revealed hand and put in the Lost Zone', t => {
  for (const energy of [1, 0]) {
    const g = match(t, ['Hurl'], ['Plain'], { on: { a: energy ? ['Psychic Energy'] : [] } }); g.add(['Cheer', 'Next', 'Wet'], 1, HAND); g.go('Hurl')
    if (energy) { assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Wet']); g.pick(['Next']); assert.deepEqual(g.lost(1), ['Next']) } else assert.ok(!g.q(0)?.cards)
    assert.ok(!g.q()); assert.deepEqual(g.hand(1), energy ? ['Cheer', 'Wet'] : ['Cheer', 'Next', 'Wet'])
  }
})

test('up to as many opponent Evolved Pokemon as Energy attached lose their top card to their hand', t => {
  const g = match(t, ['Hollow'], ['Seed', 'Zed'], { on: { a: ['Psychic Energy', 'Psychic Energy'] } }); g.give(['Sprout', 'Bloom'], 1, HAND); g.evolve(1, 'Sprout', 'Seed'); g.card('Sprout', 1)!.since = 0; g.evolve(1, 'Bloom', 'Sprout'); g.data.turn.seat = 0; g.go('Hollow')
  const q = g.q(0); assert.ok(q?.cards); assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Bloom']); g.pick(['Bloom'])
  assert.ok(!g.q()); assert.ok(g.hand(1).includes('Bloom')); assert.equal(g.slot('Sprout', 1), 'active'); assert.equal(g.slot('Zed', 1), 'bench'); assert.ok(g.card('Sprout', 1), 'the Stage 1 is still there')
})

test('the top of the opponent deck is discarded, with more for an Ancient Supporter played this turn', t => {
  const g = match(t, ['Collapse'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'] } }); g.add(['Zed', 'Seed', 'Wet', 'Weak'], 1); g.go('Collapse'); assert.deepEqual(g.gone(1), ['Weak']); assert.equal(g.pile('Deck', 1).length, 2); assert.ok(g.hand(1).includes('Wet'))
  const h = match(t, ['Collapse'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'] }, hand: ['OldSupport'] }); h.add(['Zed', 'Seed', 'Wet', 'Weak'], 1); h.play('OldSupport'); h.go('Collapse'); assert.deepEqual(h.gone(1).toSorted(), ['Seed', 'Weak', 'Wet', 'Zed']); assert.deepEqual(h.pile('Deck', 1), [])
})

test('a Shovel on the attacker discards two more cards of the opponent deck', t => {
  const g = match(t, ['Sink'], ['Plain'], { on: { a: ['Shovel'] } }); g.add(['Zed', 'Seed', 'Wet', 'Weak'], 1); g.go('Sink'); assert.deepEqual(g.gone(1).toSorted(), ['Seed', 'Weak', 'Wet']); assert.equal(g.pile('Deck', 1).length, 0)
  const h = match(t, ['Sink'], ['Plain']); h.add(['Zed', 'Seed', 'Wet', 'Weak'], 1); h.go('Sink'); assert.deepEqual(h.gone(1), ['Weak']); assert.equal(h.pile('Deck', 1).length, 2); assert.ok(h.hand(1).includes('Wet'))
})

test('discarding all Fire Energy from this Pokemon discards that many from the opponent deck', t => {
  const g = match(t, ['Burner'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'] } }); g.add(['Zed', 'Seed', 'Wet'], 1); g.go('Burner'); assert.deepEqual(g.gone(1).toSorted(), ['Seed', 'Wet']); assert.equal(g.pile('Deck', 1).length, 0); assert.ok(g.hand(1).includes('Zed')); assert.ok(g.gone().includes('Fire Energy'))
})

test('a random card of a hand is revealed and shuffled into its deck', t => {
  const line = readPokemon({ name: 'Fling', text: "Choose a random card from your opponent's hand, and your opponent reveals that card and shuffles it into their deck." })[0]
  assert.equal(line.kind, 'play'); assert.deepEqual((line as { steps: unknown }).steps, [{ do: 'discard', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'opponent' }, random: true, into: 'deck' }])
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Fling'] }); g.add(['Cheer', 'Next'], 1, HAND); g.add(['Zed'], 1); g.play('Fling')
  assert.ok(!g.q()); assert.equal(g.hand(1).length + g.pile('Deck', 1).length, 3); assert.equal(g.hand(1).length, 1); assert.equal(g.pile('Deck', 1).length, 2)
})
