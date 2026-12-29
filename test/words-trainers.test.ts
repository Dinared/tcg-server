import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), boss = (Text: string) => ({ Stage: 'Trainer - Supporter', Text }), place = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const FIRM = 'Whenever any player plays an Item or Supporter card from their hand, prevent all effects of that card done to this Stadium card.', LOOK = 'Your opponent reveals their hand.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Zed: mon(), Hard: mon(undefined, { Resistance: 'Fire -30' }), Grown: mon(undefined, { Stage: 'Stage 1 - Plain' }), Star: mon('[C] Blast-GX: 100 damage. (You can\'t use more than 1 GX attack in a game.)', { Stage: 'Basic (GX)' }),
  Soft: mon(undefined, { Weakness: 'Fire x2' }), Shell: mon('Ability: Shell. This Pokemon takes 30 less damage from attacks (after applying Weakness and Resistance).'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Odd Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' }, Band: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +50 HP.' },
  Salve: item('Remove up to 2 damage counters from 1 of your Pokemon.'), Bracer: item('Discard 1 Energy card attached to your own Pokemon in order to remove up to 4 damage counters from that Pokemon.'), Wake: item('Your Active Pokemon is no longer Asleep, Confused, Paralyzed, or Poisoned.'),
  Drain: item('Heal 80 damage from 1 of your Pokemon that has at least 2 Energy attached. If you healed any damage in this way, discard 2 Energy from it.'), Fold: item('Choose 1 of your Pokemon in play and return its Basic Pokemon card to your hand. (Discard all cards attached to that card.)'), Net: item("Put 1 of your Pokemon that isn't a Pokemon V or a Pokemon-GX into your hand. (Discard all attached cards.)"),
  Broom: item("Choose up to 2 in any combination of Pokemon Tool cards and Stadium cards in play (yours or your opponent's) and discard them."), Void: item("Choose a Pokemon Tool or Special Energy card attached to 1 of your opponent's Pokemon, or any Stadium card in play, and put it in the Lost Zone."), Fee: item('You can use this card only if you put another card from your hand in the Lost Zone. Draw a card.'),
  Invite: item(`${LOOK} Put any number of Basic Pokemon you find there onto your opponent's Bench.`), Lure: item("Your opponent reveals their hand, and you put a Basic Pokemon you find there onto your opponent's Bench. If you put a Pokemon onto their Bench in this way, switch in that Pokemon to the Active Spot."), Mimic: boss(`${LOOK} You may choose a Supporter card you find there and use the effect of that card as the effect of this card.`), Gift: boss('Draw 2 cards.'),
  Trim: boss('Your opponent discards cards from their hand until they have 3 cards in their hand.'), Under: item('Look at the bottom 4 cards of your deck and put 2 of them into your hand. Put the other cards back on the bottom of your deck in any order.'), Raise: item('Look at the bottom 3 cards of your deck and put them on top of your deck in any order.'),
  Even: boss('Each player shuffles his or her hand into his or her deck. Then, draw 6 cards. Your opponent draws 3 cards.'), Hush: item("Until the end of your turn, your opponent's Active Pokemon has no Abilities. (This includes Pokemon that come into play during that turn.)"), Toxin: item("If an attack from a Pokemon with Plain in its name does damage to a Defending Pokemon this turn, that Pokemon is then Poisoned."),
  Twice: item('You can play this card only if there is any Stadium card in play. Discard that Stadium card. During this turn, your Star can use its GX attack even if you have used your GX attack.'), Push: item('Attach Push to your Active Pokemon. At the end of your turn, discard Push. If this Pokemon\'s attack does damage to the Defending Pokemon (after applying Weakness and Resistance), the attack does 10 more damage to the Defending Pokemon.'),
  Thorns: place('Whenever any player attaches an Energy card from their hand to 1 of their non-[P] Pokemon, put 2 damage counters on that Pokemon.'), Spring: place('Once during each of his or her turns, whenever a player attaches an Energy card from his or her hand to 1 of his or her Benched Pokemon, he or she removes 1 damage counter, if any, from that Pokemon.'), Ditch: place('Whenever either player puts a Basic Pokemon from their hand onto their Bench, put 2 damage counters on that Pokemon.'),
  Smooth: place('Each Pokemon in play has no Resistance.'), Rock: place(`Once during each player's turn, that player may discard a [R] Energy from their hand. If they do, they draw 3 cards. ${FIRM}`), Shade: place("All Pokemon that have any [W] or [L] Energy attached (both yours and your opponent's) take 20 less damage from attacks from the opponent's Pokemon (after applying Weakness and Resistance)."),
}
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game, pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), key = (label: string) => rules.zones.find(z => z.label === label)!.key
  // The plugin of the tests has no such zone.
  if (!rules.zones.some(z => z.label === 'Lost Zone')) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: 'Lost', label: 'Lost Zone' })
  for (const s of Object.values(game.data.seats)) s.piles.Lost ??= []
  const deck = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  return { ...g, deck, hand: (seat = 0) => pile(HAND, seat), pile, gone: (seat = 0) => pile(rules.discard!, seat), lost: (seat = 0) => pile(key('Lost Zone'), seat), ground: () => game.data.shared[key('Stadium')].map(c => g.data.prints[c.print].name), holds: (names: string[]) => { deck(names, 1); g.b.do({ do: 'draw', n: names.length }) }, play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), choose: (value: number) => g.a.do({ do: 'answer', step: g.q()!.step, port: 'n', value }), feed: (n: string, to: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === n)!.id], to: g.card(to).id }) }
}

test('so many damage counters or fewer are removed', t => {
  const g = match(t, ['Plain', 'Next'], ['Zed'], ['Salve']); g.card('Next').counters.white = 5; g.play('Salve'); g.pick('Next'); assert.match(g.q()!.hint!, /How many/); g.choose(1); assert.equal(g.harm('Next', 0), 40); assert.ok(!g.q())
  const h = match(t, ['Plain'], ['Zed'], ['Bracer'], { a: ['Fire Energy'] }); h.card('Plain').counters.white = 5; h.play('Bracer'); h.choose(4); assert.deepEqual([h.harm('Plain', 0), h.card('Fire Energy')], [10, undefined])
  const i = match(t, ['Plain'], ['Zed'], ['Bracer']); i.play('Bracer'); assert.match(i.lines(i.a).join(), /by hand/)
})
test('only what a card names is cured', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Wake']), c = g.card('Plain'), { data, room } = g, x = room.game.rules.ours!.texts!; c.counters[x.poisoned as string] = 1; c.counters[x.burned as string] = 1; g.play('Wake'); assert.ok(data); assert.deepEqual([c.counters[x.poisoned as string], c.counters[x.burned as string]], [undefined, 1])
})
test('only Pokémon with enough Energy are asked about', t => {
  const g = match(t, ['Plain', 'Next'], ['Zed'], ['Drain'], { a: ['Fire Energy', 'Water Energy'] }); g.card('Plain').counters.white = 9; g.card('Next').counters.white = 9; g.play('Drain'); assert.deepEqual([g.harm('Plain', 0), g.harm('Next', 0), g.gone().includes('Fire Energy')], [10, 90, true])
})
test('the Basic Pokémon comes back, or all of its stages', t => {
  for (const [n, hand, gone] of [['Fold', ['Plain'], ['Band', 'Fold', 'Grown']], ['Net', ['Grown', 'Plain'], ['Band', 'Net']]] as const) {
    const g = match(t, ['Plain', 'Next'], ['Zed'], [n, 'Grown'], { a: ['Band'] }); g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Grown')!.id, on: g.card('Plain').id }); g.play(n); g.pick('Grown'); assert.deepEqual([g.hand().toSorted(), g.gone().toSorted()], [[...hand], [...gone]], n)
  }
})
test('attached cards and Stadiums are chosen together', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Smooth', 'Broom'], { b: ['Band'] }); g.lay('Smooth'); g.play('Broom'); g.pick('Band', 'Smooth'); assert.deepEqual([g.ground(), g.gone(1)], [[], ['Band']]); assert.ok(g.gone().includes('Smooth'))
  const h = match(t, ['Plain'], ['Zed'], ['Void'], { b: ['Odd Energy'] }); h.play('Void'); assert.deepEqual(h.lost(1), ['Odd Energy'])
  const i = match(t, ['Plain'], ['Zed'], ['Rock', 'Broom'], { b: ['Band'] }); i.lay('Rock'); i.play('Broom'); assert.deepEqual(i.q()!.cards!.map(c => c.front.name), ['Band'])
  const j = match(t, ['Plain'], ['Zed'], ['Fee', 'Wet']); j.deck(['Next']); j.play('Fee'); assert.deepEqual([j.lost(), j.hand()], [['Wet'], ['Next']])
})
test('Pokémon go from the hand of the opponent to their Bench', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Invite']); g.holds(['Wet', 'Gift', 'Next']); g.play('Invite'); assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Next', 'Wet']); g.pick('Wet'); assert.deepEqual([g.slot('Wet', 1), g.hand(1).toSorted()], ['bench', ['Gift', 'Next']])
  const h = match(t, ['Plain'], ['Zed'], ['Lure']); h.holds(['Wet']); h.play('Lure'); assert.deepEqual([h.slot('Wet', 1), h.slot('Zed', 1)], ['active', 'bench'])
})
test('a Supporter of the opponent is used from their hand', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Mimic']); g.deck(['Wet', 'Next', 'Zed']); g.holds(['Gift', 'Wet']); g.play('Mimic'); g.pick('Gift'); assert.equal(g.hand().length, 2); assert.deepEqual([g.gone(), g.hand(1).toSorted()], [['Mimic'], ['Gift', 'Wet']])
  const h = match(t, ['Plain'], ['Zed'], ['Mimic']); h.holds(['Trim']); h.play('Mimic'); h.pick('Trim'); assert.deepEqual(h.hand(1), ['Trim'])
})
test('a hand is discarded down to so many cards', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Trim']); g.holds(['Wet', 'Next', 'Gift', 'Zed', 'Plain']); g.play('Trim'); assert.ok(!g.q()); const q = g.q(g.b)!; assert.equal(q.cards!.length, 5); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.slice(0, 2).map(c => c.id) }); assert.deepEqual([g.hand(1).length, g.gone(1).length], [3, 2])
})
test('the bottom of the deck is looked at', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Under']); g.deck(['Wet', 'Next', 'Gift', 'Zed', 'Plain', 'Plain']); const low = g.pile('Deck').slice(0, 4); g.play('Under'); assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), low.toSorted()); g.pick(low[0], low[2]); assert.deepEqual([g.hand().toSorted(), g.pile('Deck').length], [[low[0], low[2]].toSorted(), 4])
  const h = match(t, ['Plain'], ['Zed'], ['Raise']); h.deck(['Wet', 'Next', 'Gift', 'Zed', 'Plain']); const [a, b, c, ...rest] = h.pile('Deck'); h.play('Raise'); h.pick(b); h.pick(a); assert.deepEqual(h.pile('Deck'), [...rest, c, a, b])
})
test('"draw" after what each player does is only about whoever plays it', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Even']); g.deck(Array<string>(9).fill('Wet')); g.deck(Array<string>(9).fill('Next'), 1); g.play('Even'); assert.deepEqual([g.hand().length, g.hand(1).length], [6, 3])
})
test('effects of a turn change what attacks do', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Toxin'], { a: ['Fire Energy'] }); g.play('Toxin'); g.hit(); assert.equal(g.harm('Zed'), 60); assert.equal(g.card('Zed', 1).counters[g.room.game.rules.ours!.texts!.poisoned as string], 1)
  const h = match(t, ['Next'], ['Zed'], ['Toxin'], { a: ['Fire Energy'] }); h.play('Toxin'); h.hit(); assert.equal(h.card('Zed', 1).counters[h.room.game.rules.ours!.texts!.poisoned as string], undefined)
  const i = match(t, ['Plain'], ['Hard'], ['Push'], { a: ['Fire Energy'] }); i.feed('Push', 'Plain'); i.hit(); assert.equal(i.harm('Hard'), 30)
})
test('Resistance does not count under a Stadium', t => {
  const g = match(t, ['Plain'], ['Hard'], ['Smooth'], { a: ['Fire Energy'] }); g.lay('Smooth'); g.hit(); assert.equal(g.harm('Hard'), 50); const h = match(t, ['Plain'], ['Hard'], [], { a: ['Fire Energy'] }); h.hit(); assert.equal(h.harm('Hard'), 20)
})
test('a GX attack can be used once more', t => {
  for (const again of [true, false]) { const g = match(t, ['Star'], ['Zed'], ['Smooth', 'Twice'], { a: ['Fire Energy'] }); g.data.done = ['0 gx']; g.lay('Smooth'); if (again) g.play('Twice'); g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Zed'), again ? 100 : 0) }
})
test('a Stadium does something whenever a Pokémon gets Energy or comes into play', t => {
  const g = match(t, ['Plain', 'Next'], ['Zed'], ['Thorns', 'Fire Energy']); g.lay('Thorns'); g.feed('Fire Energy', 'Next'); assert.equal(g.harm('Next', 0), 20)
  const h = match(t, ['Plain', 'Next'], ['Zed'], ['Spring', 'Fire Energy', 'Water Energy']); h.lay('Spring'); h.card('Next').counters.white = 5; h.card('Plain').counters.white = 5; h.a.do({ do: 'allow' }); h.feed('Fire Energy', 'Plain'); assert.equal(h.harm('Plain', 0), 50); h.feed('Water Energy', 'Next'); assert.equal(h.harm('Next', 0), 40)
  const i = match(t, ['Plain'], ['Zed'], ['Ditch', 'Wet']); i.lay('Ditch'); i.put(i.a, 'Wet', -1.3, 0.5, true); i.a.do({ do: 'allow' }); assert.equal(i.slot('Wet'), 'bench'); assert.equal(i.harm('Wet', 0), 20)
})
test('an Ability is gone for a turn, and a Stadium looks at the Energy', t => {
  for (const hush of [true, false]) { const g = match(t, ['Plain'], ['Shell'], ['Hush'], { a: ['Fire Energy'] }); if (hush) g.play('Hush'); g.hit(); assert.equal(g.harm('Shell'), hush ? 50 : 20) }
  for (const b of [['Water Energy'], []]) { const g = match(t, ['Plain'], ['Soft'], ['Shade'], { a: ['Fire Energy'], b }); g.lay('Shade'); g.hit(); assert.equal(g.harm('Soft'), b.length ? 80 : 100) }
})
