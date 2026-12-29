import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), boss = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const MIX = 'Then, shuffle your deck.', BACK = 'Shuffle the other cards back into your deck.', STAY = 'Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '40', 'Retreat Cost': '4' }), Zed: mon(), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'A Red Ball': item('Draw a card.'), 'A Blue Ball': item('Draw a card.'), Cheer: boss('Draw a card.'), Hut: { Stage: 'Trainer - Stadium', Text: 'Nothing.' },
  Split: item(`Search your deck for up to 2 Basic Energy cards of different types, reveal them, and put 1 of them into your hand. Attach the other to 1 of your Pokemon. ${MIX}`), Lucky: item('Flip 2 coins. Search your deck for a number of cards up to the number of heads, put them into your hand, and shuffle your deck.'),
  'Peek at it': item('Look at the top card of your deck. Put that card back on top of your deck, or discard that card.'),
  Reset: boss('Each player shuffles their hand into their deck. Then, draw 6 cards. Your opponent draws 3 cards.'), Keep: boss("Choose a card in your hand, and discard the other cards. If you do, draw 4 cards. (If you have no other cards in your hand, you can't use this card.)"), Swap: item('Put any number of cards from your hand on the bottom of your deck in any order. Then, draw that many cards.'), Lost: item('Put 2 cards from your hand in the Lost Zone. If you do, draw a card.'),
  Peek: boss('Look at the top 5 cards of your deck and put 3 of them into your hand. Put the other cards in the Lost Zone.'), Dig: item(`Reveal cards from the top of your deck until you reveal a Supporter card. Put it into your hand. ${BACK}`), Under: item('Flip a coin. If heads, draw the bottom 3 cards of your deck. If tails, draw the top 2 cards of your deck.'), Deep: item(`Look at the bottom 2 cards of your deck. You may reveal a Pokemon you find there and put it into your hand. ${BACK}`),
  Sort: item('Look at the top 3 cards of your deck. You may reveal a Pokemon or an Energy card you find there and put it into your hand. Put the other cards back in any order.'), Spy: item("Look at the top 3 cards of your opponent's deck and discard any number of Item cards you find there. Your opponent shuffles the other cards back into their deck."), Plant: item("Look at the top 3 cards of either player's deck and choose 1 of them. That player shuffles the other cards back into their deck. Then, put the card you chose on top of that deck."),
  Vote: item('Reveal the top 5 cards of your deck and have your opponent choose 2 of them. Discard the chosen cards and put the remaining cards into your hand.'), Double: item(`Choose a Basic Pokemon in your discard pile and switch it with 1 of your Basic Pokemon in play. ${STAY}`), Raise: item("Put a Basic Pokemon from your opponent's discard pile onto their Bench."), Crowd: boss('Draw 3 cards. If you drew any cards in this way, your opponent discards Pokemon from their Bench until they have 3.'),
  Leap: item(`Search your deck for a Basic Pokemon and put it onto your Bench. ${MIX} You may switch that Pokemon with your Active Pokemon.`), Boomerang: item('Draw a card. Then, flip a coin. If heads, put this Boomerang into your hand instead of the discard pile.'), Last: boss("Draw 2 cards. You can't play any more Trainer cards this turn."), Greedy: boss('Draw 4 cards. At the end of this turn, if you have 5 or more cards in your hand, discard your hand.'),
  Extra: boss(`Search your deck for a Stadium card, reveal it, and put it into your hand. ${MIX} When you play this card, you may discard 2 other cards from your hand. If you do, you may also search for a Supporter card in this way.`), Balls: item(`Search your deck for up to 2 different Item cards that have the word ''Ball'' in their name, reveal them, and put them into your hand. ${MIX}`), Heavy: item(`Search your deck for up to 3 Pokemon that have a Retreat Cost of exactly 4, reveal them, and put them into your hand. ${MIX}`),
  Purge: item('Discard a card from your hand. If you do, draw 2 cards. If you discarded an Energy card in this way, draw 2 more cards.'), Some: item("You may draw up to 3 cards, then your opponent may draw up to 3 cards."), Offer: boss('Draw 3 cards. Your opponent may draw a card. If they do, draw 1 more card.'), Trim: boss('Draw 1 card. If you drew any cards in this way, discard up to 3 cards from your hand. (You must discard at least 1 card.)'), Recount: item('Each player counts the cards in their hand, shuffles those cards into their deck, then draws that many cards.'),
  Seize: item("Your opponent reveals their hand. Choose 2 cards you find there. Your opponent shuffles those cards into their deck."), Grow: item(`Choose up to 2 of your Pokemon in play. For each of those Pokemon, search your deck for a card that evolves from that Pokemon and put it onto that Pokemon to evolve it. ${MIX} You can't use this card during your first turn or on a Pokemon that was put into play this turn.`),
  Either: item('Flip a coin. If heads, search your deck for a Pokemon and put it into your hand. If tails, search your deck for a Basic Energy card and put it into your hand. Shuffle your deck afterward.'), Shed: item('Discard the top 3 cards of your deck and put 1 of them into your hand.'),
}
const many = (name: string, n: number) => Array<string>(n).fill(name)
const match = (t: TestContext, hand: string[], deck: string[] = [], more: { anns?: string[]; bobs?: string[]; on?: { a?: string[] }; heads?: boolean[] } = {}) => {
  const g = duel(t, CARDS, more.anns ?? ['Plain'], more.bobs ?? ['Next'], more.on, hand), { game } = g.room; let i = 0; game.rules.zones.push({ ...game.rules.zones.find(z => z.key === game.rules.discard)!, key: 'Lost Zone', label: 'Lost Zone' }); for (const seat of [0, 1]) g.data.seats[seat].piles['Lost Zone'] = []; game.coin = () => more.heads?.[i++] ?? true
  const add = (names: string[], seat = 0, zone = game.rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'); add(deck)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), who = (seat: number) => (seat ? g.b : g.a)
  /** Answers with these cards, or with a choice by its label. */
  const say = (label: string, seat = 0) => { const q = g.q(who(seat)); assert.ok(q, `there is no question for ${label}`); const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map(o => o.label)}`); who(seat).do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const pick = (names: string[], seat = 0) => { const q = g.q(who(seat)); assert.ok(q?.cards, `nothing to pick ${names} from`); const ids: string[] = []; for (const n of names) { const c: { id: string } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) } who(seat).do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  return { ...g, add, pile, say, pick, hand: (seat = 0) => pile(HAND, seat).toSorted(), gone: (seat = 0) => pile('Discard', seat), play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}

test('of two cards from the deck one goes to the hand and the other to a Pokémon', t => {
  const g = match(t, ['Split'], ['Fire Energy', 'Water Energy', 'Zed']); g.play('Split'); g.pick(['Fire Energy', 'Water Energy']); g.pick(['Water Energy']); assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Water Energy']); assert.ok(g.card('Fire Energy').on); assert.deepEqual(g.gone(), ['Split']); assert.deepEqual(g.pile('Deck'), ['Zed'])
  const h = match(t, ['Split'], ['Fire Energy', 'Zed']); h.play('Split'); h.pick(['Fire Energy']); h.pick(['Fire Energy']); assert.ok(!h.q()); assert.deepEqual(h.hand(), ['Fire Energy'], 'a single one goes to the hand')
})
test('coins say how many cards can be taken', t => {
  const g = match(t, ['Lucky'], ['Zed', 'Weak', 'Seed'], { heads: [true, true] }); g.play('Lucky'); assert.equal(g.q()!.most, 2); g.pick(['Zed', 'Seed']); assert.deepEqual(g.hand(), ['Seed', 'Zed']); const h = match(t, ['Lucky'], ['Zed'], { heads: [false, false] }); h.play('Lucky'); assert.ok(!h.q()); assert.deepEqual(h.hand(), [])
})
test('one card of the hand is kept, or as many are drawn as were put away', t => {
  const g = match(t, ['Keep', 'Zed', 'Seed', 'Weak'], many('Next', 6)); g.play('Keep'); g.pick(['Seed']); assert.deepEqual(g.hand(), [...many('Next', 4), 'Seed']); assert.deepEqual(g.gone().toSorted(), ['Keep', 'Weak', 'Zed'])
  const h = match(t, ['Swap', 'Zed', 'Seed', 'Weak'], many('Next', 6)); h.play('Swap'); h.pick(['Zed', 'Seed']); assert.deepEqual(h.hand(), ['Next', 'Next', 'Weak']); assert.deepEqual(h.pile('Deck').slice(0, 2).toSorted(), ['Seed', 'Zed'])
  const i = match(t, ['Recount', 'Zed', 'Seed'], many('Next', 6)); i.add(many('Weak', 3), 1); i.add(['Zed'], 1, HAND); i.play('Recount'); assert.equal(i.hand().length, 2); assert.equal(i.hand(1).length, 1)
})
test('cards go to the Lost Zone, and half of a price is none', t => {
  const g = match(t, ['Lost', 'Zed', 'Seed', 'Weak'], ['Next']); g.play('Lost'); g.pick(['Zed', 'Seed']); assert.deepEqual(g.pile('Lost Zone').toSorted(), ['Seed', 'Zed']); assert.deepEqual(g.hand(), ['Next', 'Weak']); assert.doesNotMatch(g.log(), /Next/)
  const h = match(t, ['Lost', 'Zed'], ['Next']); h.play('Lost'); assert.deepEqual(h.hand(), []); assert.deepEqual(h.pile('Deck'), ['Next'], 'nothing is drawn for one card')
  const i = match(t, ['Peek'], ['Zed', 'Seed', 'Weak', 'Next', 'Hut', 'Cheer']); i.play('Peek'); i.pick(['Hut', 'Cheer', 'Weak']); assert.deepEqual(i.pile('Lost Zone').toSorted(), ['Next', 'Seed']); assert.deepEqual(i.pile('Deck'), ['Zed'])
})
test('cards are revealed until the right one comes', t => {
  const g = match(t, ['Dig'], ['Hut', 'Zed', 'Cheer', 'Seed', 'Weak']); g.play('Dig'); assert.deepEqual(g.hand(), ['Cheer']); assert.equal(g.pile('Deck').length, 4); assert.match(g.log(), /reveals Weak, Seed, Cheer/); assert.doesNotMatch(g.log(), /Hut|Zed/); const h = match(t, ['Dig'], ['Hut', 'Zed']); h.play('Dig'); assert.deepEqual(h.hand(), []); assert.equal(h.pile('Deck').length, 2)
})
test('the bottom of the deck is drawn from and looked at', t => {
  const deck = ['Zed', 'Seed', 'Weak', 'Hut', 'Cheer']; for (const [heads, got] of [[true, ['Seed', 'Weak', 'Zed']], [false, ['Cheer', 'Hut']]] as const) { const g = match(t, ['Under'], deck, { heads: [heads] }); g.play('Under'); assert.deepEqual(g.hand(), got); assert.match(g.log(), /(moves|draws) [23] cards/); assert.doesNotMatch(g.log(), /Zed|Seed|Weak|Hut|Cheer/) }
  const h = match(t, ['Deep'], deck); h.play('Deep'); assert.deepEqual(h.q()!.cards!.map(c => c.front.name).toSorted(), ['Seed', 'Zed']); h.pick(['Zed']); assert.deepEqual(h.hand(), ['Zed']); assert.equal(h.pile('Deck').length, 4)
})
test('what is left over is put back in any order', t => {
  const g = match(t, ['Sort'], ['Hut', 'Cheer', 'Zed', 'Seed']); g.play('Sort'); g.pick(['Zed']); g.pick(['Cheer']); assert.ok(!g.q()); assert.deepEqual(g.pile('Deck'), ['Hut', 'Seed', 'Cheer']); assert.deepEqual(g.hand(), ['Zed'])
})
test('the deck of the opponent is gone through, and only who looks sees it', t => {
  const g = match(t, ['Spy']); g.add(['Hut', 'A Red Ball', 'Zed', 'A Blue Ball'], 1); g.play('Spy'); assert.ok(!g.q(g.b)?.cards); assert.doesNotMatch(g.log(), /Zed/); g.pick(['A Red Ball']); assert.deepEqual(g.gone(1), ['A Red Ball']); assert.equal(g.pile('Deck', 1).length, 3); assert.doesNotMatch(g.log(), /Zed|Blue/)
  const h = match(t, ['Plant']); h.add(['Hut', 'Seed', 'Zed', 'Weak'], 1); h.play('Plant'); h.say("Your opponent's deck"); h.pick(['Seed']); assert.equal(h.pile('Deck', 1).at(-1), 'Seed'); assert.equal(h.pile('Deck', 1).length, 4); assert.doesNotMatch(h.log(), /Seed/)
})
test('the opponent chooses from revealed cards', t => {
  const g = match(t, ['Vote'], ['Hut', 'Zed', 'Seed', 'Weak', 'Cheer', 'Next']); g.play('Vote'); assert.ok(!g.q()?.cards); g.pick(['Zed', 'Cheer'], 1); assert.deepEqual(g.hand(), ['Next', 'Seed', 'Weak']); assert.deepEqual(g.gone().toSorted(), ['Cheer', 'Vote', 'Zed']); assert.deepEqual(g.pile('Deck'), ['Hut'])
})
test('a card of the discard pile takes the place of one in play', t => {
  const g = match(t, ['Double'], [], { on: { a: ['Fire Energy'] } }); g.add(['Zed', 'Seed'], 0, 'Discard'); g.card('Plain').counters.white = 3; g.play('Double'); g.pick(['Zed']); const c = g.card('Zed'); assert.ok(c); assert.equal(g.harm('Zed', 0), 30); assert.equal(g.card('Fire Energy').on, c.id); assert.equal(g.slot('Zed'), 'active'); assert.deepEqual(g.gone().toSorted(), ['Double', 'Plain', 'Seed'])
})
test('something happens on the Bench of the opponent', t => {
  const g = match(t, ['Raise']); g.add(['Zed', 'Cheer', 'Seed'], 1, 'Discard'); g.play('Raise'); g.pick(['Seed']); assert.equal(g.slot('Seed', 1), 'bench'); assert.deepEqual(g.gone(1), ['Zed', 'Cheer'])
  const h = match(t, ['Crowd'], many('Next', 4), { bobs: ['Next', 'Zed', 'Seed', 'Weak', 'Plain', 'Zed'] }); h.play('Crowd'); assert.ok(!h.q()?.cards); h.pick(['Weak', 'Plain'], 1); assert.deepEqual(h.gone(1).toSorted(), ['Plain', 'Weak']); assert.equal(h.hand().length, 3)
})
test('the Pokémon that came from the deck can become Active', t => {
  const g = match(t, ['Leap'], ['Zed', 'Seed']); g.play('Leap'); g.pick(['Zed']); g.say('Yes'); assert.equal(g.slot('Zed'), 'active'); assert.equal(g.slot('Plain'), 'bench'); const h = match(t, ['Leap'], ['Zed']); h.play('Leap'); h.pick([]); assert.ok(!h.q()); assert.equal(h.slot('Plain'), 'active')
})
test('a Trainer comes back to the hand', t => { for (const heads of [true, false]) { const g = match(t, ['Boomerang'], ['Zed', 'Seed'], { heads: [heads] }); g.play('Boomerang'); assert.equal(g.hand().includes('Boomerang'), heads); assert.equal(g.gone().includes('Boomerang'), !heads); assert.ok(!g.card('Boomerang')) } })
test('some cards say what cannot be played any more, or what happens when the turn ends', t => {
  const g = match(t, ['Last', 'A Red Ball', 'Zed'], many('Next', 4)); g.play('Last'); g.play('A Red Ball'); assert.ok(g.hand().includes('A Red Ball')); g.put(g.a, 'Zed', 0, 0.58, true); assert.ok(g.card('Zed'), 'only Trainers are kept back')
  for (const [n, left] of [[1, 0], [0, 4]]) { const h = match(t, ['Greedy', ...many('Zed', n)], many('Next', 6)); h.add(['Next', 'Next'], 1); h.play('Greedy'); assert.equal(h.hand().length, 4 + n); h.a.do({ do: 'turnto', by: 1 }); assert.equal(h.hand().length, left) }
})
test('more can be paid for more', t => {
  for (const pays of [true, false]) { const g = match(t, ['Extra', 'Zed', 'Seed', 'Weak'], ['Hut', 'Cheer', 'Next']); g.play('Extra'); g.say(pays ? 'Yes' : 'No'); if (pays) g.pick(['Zed', 'Seed']); g.pick(['Hut']); if (pays) g.pick(['Cheer']); assert.ok(!g.q()); assert.deepEqual(g.hand(), pays ? ['Cheer', 'Hut', 'Weak'] : ['Hut', 'Seed', 'Weak', 'Zed']) }
  const h = match(t, ['Extra', 'Zed'], ['Hut']); h.play('Extra'); h.pick(['Hut']); assert.deepEqual(h.hand(), ['Hut', 'Zed'], 'it cannot be paid with one card')
})
test('cards are looked for by their names and by what it costs to retreat', t => {
  const g = match(t, ['Balls'], ['A Red Ball', 'A Red Ball', 'A Blue Ball', 'Zed']); g.play('Balls'); g.pick(['A Red Ball', 'A Red Ball']); assert.ok(g.q(), 'both have the same name'); g.pick(['A Red Ball', 'A Blue Ball']); assert.deepEqual(g.hand(), ['A Blue Ball', 'A Red Ball']); const h = match(t, ['Heavy'], ['Zed', 'Weak']); h.play('Heavy'); assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Weak'])
})
test('what was discarded says how many are drawn, and at least one has to be', t => {
  for (const [card, n] of [['Fire Energy', 4], ['Zed', 2]] as const) { const g = match(t, ['Purge', card, 'Seed'], many('Next', 6)); g.play('Purge'); g.pick([card]); assert.equal(g.hand().length, n + 1) }
  const h = match(t, ['Trim', 'Zed', 'Seed'], ['Next']); h.play('Trim'); assert.equal(h.q()!.least, 1); h.pick(['Zed', 'Seed']); assert.deepEqual(h.hand(), ['Next']); const i = match(t, ['Shed'], ['Hut', 'Zed', 'Seed', 'Weak']); i.play('Shed'); i.pick(['Seed']); assert.deepEqual(i.hand(), ['Seed']); assert.deepEqual(i.gone().toSorted(), ['Shed', 'Weak', 'Zed'])
})
test('players say how many cards they draw', t => {
  const g = match(t, ['Some'], many('Next', 6)); g.add(many('Weak', 2), 1); g.play('Some'); g.say('2'); assert.equal(g.hand().length, 2); assert.ok(!g.q()); g.say('0', 1); assert.equal(g.hand(1).length, 0)
  for (const yes of [true, false]) { const h = match(t, ['Offer'], many('Next', 6)); h.add(['Weak'], 1); h.play('Offer'); h.say(yes ? 'Yes' : 'No', 1); assert.equal(h.hand().length, yes ? 4 : 3); assert.equal(h.hand(1).length, yes ? 1 : 0) }
})
test('cards from the hand of the opponent go to their deck', t => { const g = match(t, ['Seize'], ['Hut']); g.add(['Zed', 'Seed', 'Weak'], 1, HAND); g.play('Seize'); g.pick(['Zed', 'Weak']); assert.deepEqual(g.hand(1), ['Seed']); assert.deepEqual(g.pile('Deck', 1).toSorted(), ['Weak', 'Zed']); assert.deepEqual(g.pile('Deck'), ['Hut']) })
test('several Pokémon evolve from the deck', t => {
  const g = match(t, ['Grow'], ['Sprout', 'Sprout', 'Zed'], { anns: ['Plain', 'Seed', 'Seed'] }); for (const c of g.data.table) c.since = 1; g.play('Grow'); g.pick(['Seed', 'Seed']); g.pick(['Sprout']); g.pick(['Sprout']); assert.ok(!g.q()); assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Sprout' && !c.on).length, 2)
})
test('the deck is shuffled whichever way the coin falls', t => { for (const heads of [true, false]) { const g = match(t, ['Either'], ['Zed', 'Fire Energy', 'Hut'], { heads: [heads] }); g.play('Either'); g.pick([heads ? 'Zed' : 'Fire Energy']); assert.match(g.log(), /shuffles their/) } })
test('"each player shuffles, then draw" is for you alone when the opponent is spoken of next', t => {
  const g = match(t, ['Reset', 'Zed'], many('Next', 9)); g.add([...many('Weak', 6), 'Seed'], 1); g.add(['Seed'], 1, HAND); g.play('Reset'); assert.equal(g.hand().length, 6); assert.equal(g.hand(1).length, 3)
})
test('what is not certain stays unread', () => {
  for (const text of ['Draw 2 cards. Then, guess a number.', 'Put 1 of them into your hand.', 'Draw 2 cards. If you discarded an Energy card in this way, draw 2 more cards.']) assert.deepEqual(readPokemon({ name: 'Odd', text }).map(l => l.kind), ['manual'], text)
})
test('a card that is looked at is shown to nobody else, before one decides about it', t => {
  const g = match(t, ['Peek at it'], ['Zed', 'Seed']); g.play('Peek at it'); const q = g.q()!; assert.deepEqual(q.cards!.map(c => [c.front.name, c.ok]), [['Seed', false]]); assert.ok(!g.q(g.b)); assert.ok(!/Seed/.test(String(g.log())))
  g.pick([]); g.say('Discard it'); assert.ok(!g.q()); assert.deepEqual(g.gone().toSorted(), ['Peek at it', 'Seed'])
})
