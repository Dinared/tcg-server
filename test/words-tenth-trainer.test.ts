import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { Viewer, type Viewer as View } from './room.ts'

/** Tenth batch: cards that answer Trainers being played, and that protect a player and their hand. All cards are invented. */
const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const SUPP = ' | You may play only 1 Supporter card during your turn.'
const ITEM = ' | You may play any number of Item cards during your turn.'
const STAD = 'This card stays in play after being played. Discard this card if another Stadium card comes into play.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Filler: mon(), Wall: mon(),
  Guardian: mon("Ability: Guard. Prevent all effects of attacks done to you or your hand by your opponent's Pokemon. Remove any existing effects. | [C] Tap: 10 damage."),
  Dewy: mon('Ability: Dew. Whenever your opponent plays a Supporter card from their hand, prevent all effects of that card done to you or your hand. | [C] Tap: 10 damage.'),
  Mind: mon("Poke-Power: Reflection. Whenever your opponent plays a Trainer card, you may flip a coin. If heads, that card does nothing. Put it on top of your opponent's deck. This power can't be used if Mind is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  Pillager: mon('[C] Pillage: 30 damage. Your opponent discards a card from their hand.'),
  Shuffler: mon('[C] Shuffle: Your opponent shuffles their hand into their deck, then draws 3 cards.'),
  Revealer: mon('[C] Peek: Your opponent reveals their hand.'),
  Mark: mon("[C] Mark: Put 2 damage counters on your opponent's Active Pokemon."),
  Locker: mon("[C] Lock: 10 damage. During your opponent's next turn, your opponent can't play any Item cards from their hand."),
  Ransack: supporter('Your opponent discards a card from their hand.' + SUPP),
  Rearrange: supporter('Your opponent shuffles their hand into their deck, then draws 3 cards.' + SUPP),
  Inspect: supporter('Your opponent reveals their hand.' + SUPP),
  Stampede: supporter("Put 2 damage counters on 1 of your opponent's Pokemon." + SUPP),
  ItemRansack: item('Your opponent discards a card from their hand.' + ITEM),
  DrawItem: item('Draw a card.' + ITEM),
  DrawSupporter: supporter('Draw 2 cards.' + SUPP),
  PayItem: item('Discard a card from your hand in order to play this card. Draw 2 cards.' + ITEM),
  Cap: tool('The Pokemon this card is attached to gets +20 HP.'),
  Ground: stadium(`${STAD} | Whenever a player plays a Trainer card other than a Stadium card, they flip a coin. If heads, that player plays that card normally. If tails, the player can't play that card. If the card isn't put into play, the player's opponent may use that card instead, if they do everything required in order to play that card (like discarding cards). Either way, the card goes to its owner's discard pile.`),
  Park: stadium(STAD),
  Juice: { Stage: 'Energy' },
  Doll: item('Put this card onto your Bench as a Basic Pokemon. Remove the damage counters and Special Conditions from it.' + ITEM),
  Plus: item('Attach this card to 1 of your Pokemon. The attached Pokemon gets +10 damage. (This card stays in play.)'),
  EndItem: item('Draw a card. Your turn ends.' + ITEM),
  Dazer: mon('[C] Daze: The Defending Pokemon is now Confused. | [C] Shock: The Defending Pokemon is now Paralyzed. | [C] Slumber: The Defending Pokemon is now Asleep. | [C] Tap: 10 damage.'),
  Switcher: supporter("Switch 1 of your opponent's Benched Pokemon with their Active Pokemon." + SUPP),
  Mill: mon('[C] Mill: Your opponent discards the top card of their deck. | [C] Tap: 10 damage.'),
}

function match(t: TestContext, o: { anns?: string[]; bobs?: string[]; hand?: string[]; bHand?: string[]; bDeck?: string[]; deck?: string[]; bDiscard?: string[]; discard?: string[] } = {}) {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Other'], undefined, o.hand ?? []), { game } = g.room, { rules, data } = game
  const view = (seat: number): View => (seat ? g.b : g.a), q = (seat = 0) => g.q(view(seat))
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.discard ?? [], 0, rules.discard!); add(o.bDeck ?? [], 1); add(o.bHand ?? [], 1, HAND); add(o.bDiscard ?? [], 1, rules.discard!)
  const pile = (zone: string, seat = 0) => data.seats[seat].piles[zone].map(c => data.prints[c.print].name)
  const hand = (seat = 0) => pile(HAND, seat).toSorted(), gone = (seat = 0) => pile(rules.discard!, seat), deck = (seat = 0) => pile(rules.deck!, seat)
  const card = (name: string, seat = 0) => data.table.find(c => data.prints[c.print].name === name && c.holder === seat && !c.on)!
  const raw = (seat: number, zone: string, n: string) => data.seats[seat].piles[zone].find(c => data.prints[c.print].name === n)
  const ensure = (seat: number, name: string) => { if (!raw(seat, HAND, name)) add([name], seat, HAND); return raw(seat, HAND, name)!.id }
  const play = (seat: number, name: string) => { const id = ensure(seat, name); data.turn.seat = seat; view(seat).do({ do: 'place', moves: [{ id, ...toTable(seats(2)[seat], 1.32, -0.72) }], up: true }) }
  const stadiumKey = rules.zones.find(z => z.label === 'Stadium')!.key
  const field = (seat: number, name: string) => { const id = ensure(seat, name); data.turn.seat = seat; view(seat).do({ do: 'pile', ids: [id], zone: stadiumKey, at: 'top' }) }
  const attach = (seat: number, name: string, to: string) => { const id = ensure(seat, name); data.turn.seat = seat; view(seat).do({ do: 'attach', ids: [id], to: card(to, seat).id }) }
  const place = (seat: number, name: string, x = 0) => { const id = ensure(seat, name); data.turn.seat = seat; view(seat).do({ do: 'place', moves: [{ id, ...toTable(seats(2)[seat], BENCH[0] + x * 0.66, BENCH[1]) }], up: true }) }
  const attack = (seat: number, name: string): void => {
    data.turn.seat = seat; view(seat).do({ do: 'allow' }); view(seat).do({ do: 'attack' }); const ask = q(seat); assert.ok(ask, `no attack question for ${name}`)
    const c = ask.choices.find(x => x.port === 'attack' && x.label.startsWith(name)); assert.ok(c, `${name} is not among ${ask.choices.map(x => x.label)}`)
    view(seat).do({ do: 'answer', step: ask.step, port: 'attack', value: c.value })
  }
  const yes = (seat: number) => { const ask = q(seat); assert.ok(ask, 'expected a yes/no question'); const c = ask.choices.find(x => x.port === 'yes'); assert.ok(c, `no yes in ${ask.choices.map(x => x.label)}`); view(seat).do({ do: 'answer', step: ask.step, port: c.port, value: c.value }) }
  const no = (seat: number) => { const ask = q(seat); assert.ok(ask, 'expected a yes/no question'); const c = ask.choices.find(x => x.port === 'no'); assert.ok(c, `no no in ${ask.choices.map(x => x.label)}`); view(seat).do({ do: 'answer', step: ask.step, port: c.port, value: c.value }) }
  const pick = (seat: number, names: string[]): void => {
    const ask = q(seat); assert.ok(ask?.cards, `nothing to pick for ${names.join(', ')}`); const ids: string[] = []
    for (const n of names) { const c: { ok: boolean; id: string; front: { name: string } } | undefined = ask.cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} cannot be chosen among ${ask.cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    view(seat).do({ do: 'answer', step: ask.step, port: 'pick', ids })
  }
  return { ...g, game, data, rules, view, q, add, pile, hand, gone, deck, card, raw, ensure, play, field, attach, place, attack, yes, no, pick, said: (seat = 0) => g.notices(seat ? g.b : g.a).at(-1) ?? '' }
}

test('a player and their hand can be kept safe from attacks, while their Pokemon still take the damage', t => {
  const g = match(t, { anns: ['Pillager'], bobs: ['Guardian', 'Plain'], bHand: ['Filler', 'Filler'] })
  const before = g.hand(1).length
  g.attack(0, 'Pillage')
  assert.equal(g.card('Guardian', 1).counters.white, 3, 'the damage is done')
  assert.equal(g.hand(1).length, before, 'the hand discard is kept away')
  assert.doesNotMatch(g.lines(g.a).join('\n'), /Filler/, 'the hand is not named')
  const m = match(t, { anns: ['Mark'], bobs: ['Guardian', 'Plain'], bHand: ['Filler'] })
  m.attack(0, 'Mark')
  assert.equal(m.card('Guardian', 1).counters.white, 2, 'effects on a Pokemon are not done to the player')
})

test('a Supporter is kept from the protected player and hand, while an attack and an Item still work', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Dewy', 'Wall'], hand: ['Rearrange'], bHand: ['Filler', 'Filler', 'Filler'], bDeck: ['Plain', 'Plain', 'Plain'] })
  const before = g.hand(1).length, deckBefore = g.deck(1).length
  g.play(0, 'Rearrange')
  assert.equal(g.hand(1).length, before, 'the hand is not shuffled')
  assert.equal(g.deck(1).length, deckBefore, 'and no cards are drawn for it')
  const h = match(t, { anns: ['Plain'], bobs: ['Dewy', 'Wall'], hand: ['Inspect'], bHand: ['Filler'] })
  const lines = () => h.lines(h.a).join('\n'); lines()
  h.play(0, 'Inspect')
  assert.doesNotMatch(lines(), /reveals/, 'the hand is not revealed')
  const a = match(t, { anns: ['Plain'], bobs: ['Dewy', 'Wall'], hand: ['ItemRansack'], bHand: ['Filler', 'Filler'] })
  const n = a.hand(1).length; a.play(0, 'ItemRansack'); a.pick(1, ['Filler']); assert.equal(a.hand(1).length, n - 1, 'an Item is not a Supporter')
  const b = match(t, { anns: ['Pillager'], bobs: ['Dewy', 'Wall'], bHand: ['Filler', 'Filler'] })
  const k = b.hand(1).length; b.attack(0, 'Pillage'); b.pick(1, ['Filler']); assert.equal(b.hand(1).length, k - 1, 'an attack is not a Supporter')
  const c = match(t, { anns: ['Plain'], bobs: ['Dewy', 'Wall'], hand: ['Stampede'], bHand: ['Filler'] })
  c.play(0, 'Stampede'); c.pick(0, ['Wall']); assert.equal(c.card('Wall', 1).counters.white, 2, 'effects on a Pokemon are not done to the player')
})

test('the ability that removes existing attack effects on the player takes them away when it comes into play', t => {
  const g = match(t, { anns: ['Plain', 'Plain'], bobs: ['Locker'], hand: ['DrawItem', 'Guardian'], deck: ['Filler'] })
  g.attack(1, 'Lock')
  g.play(0, 'DrawItem')
  assert.match(g.said(0), /keeps you from playing/, 'the attack kept Items away')
  g.place(0, 'Guardian', 1)
  g.play(0, 'DrawItem')
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 1, 'the old effect is gone and the Item is played')
})

test('the same ability keeps a new attack from locking the player', t => {
  const g = match(t, { anns: ['Guardian', 'Plain'], bobs: ['Locker'], hand: ['DrawItem'], deck: ['Filler'] })
  g.attack(1, 'Lock')
  g.play(0, 'DrawItem')
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 1)
})

test('an optional power answers a Trainer before it works, on heads the card does nothing and goes on top of the deck', t => {
  for (const [heads, top] of [[true, true], [false, false]] as const) {
    const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['DrawItem'], deck: ['Filler', 'Filler'] })
    g.game.coin = () => heads
    g.play(0, 'DrawItem')
    assert.ok(g.q(1), 'the power owner is asked'); g.yes(1)
    if (top) {
      assert.ok(g.deck(0).includes('DrawItem'), 'it goes on top of its owner deck')
      assert.ok(!g.gone(0).includes('DrawItem'), 'not to the discard pile')
      assert.equal(g.hand(0).filter(n => n === 'Filler').length, 0, 'it draws nothing')
    } else {
      assert.ok(g.gone(0).includes('DrawItem'), 'on tails it is discarded')
      assert.equal(g.hand(0).filter(n => n === 'Filler').length, 1, 'and it draws its card')
    }
  }
})

test('the power may not be used, and it does not work while its Pokemon is turned', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['DrawItem'], deck: ['Filler'] })
  g.play(0, 'DrawItem'); g.no(1)
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 1); assert.ok(!g.q(1))
  const h = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['DrawItem'], deck: ['Filler'] })
  h.card('Mind', 1).turn = 3
  h.play(0, 'DrawItem'); assert.ok(!h.q(1), 'not asked while Asleep'); assert.equal(h.hand(0).filter(n => n === 'Filler').length, 1)
})

test('every copy of the power answers a played card, and only the opponent plays trigger it', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind', 'Mind'], hand: ['DrawSupporter', 'DrawSupporter'], deck: ['Filler', 'Filler', 'Filler', 'Filler'] })
  g.game.coin = () => false
  g.play(0, 'DrawSupporter'); assert.ok(g.q(1)); g.no(1); assert.ok(g.q(1), 'the second copy is asked too'); g.no(1)
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 2)
  const h = match(t, { anns: ['Mind'], bobs: ['Plain'], hand: ['DrawItem'], deck: ['Filler'] })
  h.play(0, 'DrawItem'); assert.ok(!h.q(0), 'its own player playing does not trigger it'); assert.equal(h.hand(0).filter(n => n === 'Filler').length, 1)
})

test('a Stadium makes a player flip for a Trainer, on tails it is discarded and the other player may use it', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'DrawSupporter', 'DrawSupporter'], deck: ['Filler', 'Filler', 'Filler', 'Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => true
  g.play(0, 'DrawSupporter'); assert.equal(g.hand(0).filter(n => n === 'Filler').length, 2, 'heads plays it normally'); assert.ok(g.gone(0).includes('DrawSupporter'))
  const h = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'DrawSupporter', 'DrawSupporter'], deck: ['Filler', 'Filler', 'Filler', 'Filler'], bDeck: ['Filler', 'Filler'] })
  h.field(0, 'Ground'); h.game.coin = () => false
  h.play(0, 'DrawSupporter')
  assert.ok(h.q(1), 'the opponent may use it instead'); h.no(1)
  assert.ok(h.gone(0).includes('DrawSupporter')); assert.equal(h.hand(0).filter(n => n === 'Filler').length, 0, 'it did nothing')
  h.game.coin = () => true
  h.play(0, 'DrawSupporter'); assert.equal(h.hand(0).filter(n => n === 'Filler').length, 2, 'the failed Supporter did not use up the turn')
})

test('when the other player uses the card instead, they pay its price and it does its work for them', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'PayItem', 'Filler'], bHand: ['Filler'], bDeck: ['Filler', 'Filler', 'Filler'], deck: ['Filler', 'Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => false
  g.play(0, 'PayItem')
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 0, 'Ann still discarded the price before the flip')
  assert.ok(g.q(1), 'Bob may use it instead'); g.yes(1)
  assert.equal(g.hand(1).filter(n => n === 'Filler').length, 2, 'Bob paid the price from his own hand and drew 2')
  assert.ok(g.gone(0).includes('PayItem'), 'the card goes to its owner discard pile')
  const h = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'PayItem', 'Filler'], bHand: ['Filler'], bDeck: ['Filler', 'Filler'], deck: ['Filler', 'Filler'] })
  h.field(0, 'Ground'); h.game.coin = () => false
  h.play(0, 'PayItem'); h.no(1)
  assert.ok(h.gone(0).includes('PayItem')); assert.equal(h.hand(1).filter(n => n === 'Filler').length, 1, 'nothing was paid or drawn by Bob')
})

test('a Stadium card is not affected by this Stadium, and a Tool that flips tails is simply discarded', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'Park'] })
  g.field(0, 'Ground'); g.game.coin = () => false; delete g.data.played
  g.field(0, 'Park')
  assert.equal(Object.values(g.data.shared).flat().filter(c => g.data.prints[c.print].name === 'Park').length, 1, 'a Stadium is put into play without a flip')
  const h = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'Cap'] })
  h.field(0, 'Ground'); h.game.coin = () => false
  h.attach(0, 'Cap', 'Plain')
  assert.ok(h.gone(0).includes('Cap'), 'the Tool is discarded')
  assert.equal(h.card('Plain').counters.white ?? 0, 0)
})

test('the power answers a Tool and a Stadium, which are Trainers without an effect of their own', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Cap'], deck: ['Filler', 'Filler'] })
  g.game.coin = () => true
  g.attach(0, 'Cap', 'Plain')
  assert.ok(g.q(1), 'the owner is asked for a Tool'); g.yes(1)
  assert.ok(!g.card('Plain').on && !g.data.table.some(c => g.data.prints[c.print].name === 'Cap'), 'the Tool is not attached')
  assert.ok(g.deck(0).includes('Cap'), 'it goes on top of its owner deck')
  const h = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Park'], deck: ['Filler'] })
  h.game.coin = () => true
  h.field(0, 'Park')
  assert.ok(h.q(1), 'the owner is asked for a Stadium'); h.yes(1)
  assert.ok(!Object.values(h.data.shared).flat().some(c => h.data.prints[c.print].name === 'Park'), 'the Stadium is not put into play')
  assert.ok(h.deck(0).includes('Park'), 'it goes on top of its owner deck')
})

test('a card that does nothing is still counted as played, and the Stadium works for both players', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['DrawSupporter', 'DrawSupporter'], deck: ['Filler', 'Filler', 'Filler'] })
  g.game.coin = () => true
  g.play(0, 'DrawSupporter'); g.yes(1)
  assert.ok(g.deck(0).includes('DrawSupporter'))
  const remain = g.hand(0).length
  g.play(0, 'DrawSupporter')
  assert.equal(g.hand(0).length, remain, 'the second Supporter is not played')
  assert.match(g.said(0), /Supporter/)
  const h = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['DrawItem'], bHand: ['DrawItem'], bDeck: ['Filler', 'Filler'], deck: ['Filler'] })
  h.field(0, 'Ground'); h.game.coin = () => false
  h.play(1, 'DrawItem')
  assert.ok(h.q(0), 'the other player is asked'); h.no(0)
  assert.ok(h.gone(1).includes('DrawItem')); assert.equal(h.hand(1).filter(n => n === 'Filler').length, 0)
})
test('a Tool or Stadium that a Slowking answers is played once, the owner is not asked again', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Cap'], deck: ['Filler'] })
  g.game.coin = () => false
  g.attach(0, 'Cap', 'Plain'); assert.ok(g.q(1), 'asked'); g.yes(1)
  assert.ok(!g.q(1), 'the Tool is not asked about again'); assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'Cap' && c.on), 'and it is attached on tails')
  const h = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Park'] })
  h.game.coin = () => false
  h.field(0, 'Park'); assert.ok(h.q(1), 'asked'); h.no(1)
  assert.ok(!h.q(1), 'the Stadium is not asked about again'); assert.ok(Object.values(h.data.shared).flat().some(c => h.data.prints[c.print].name === 'Park'), 'and it is in play')
})
test('a card that a Slowking puts back is the next card the owner draws', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['DrawItem', 'DrawSupporter'], deck: ['Filler', 'Filler', 'Filler'] })
  g.game.coin = () => true
  g.play(0, 'DrawItem'); g.yes(1)
  g.game.coin = () => false; g.play(0, 'DrawSupporter'); if (g.q(1)) g.no(1)
  assert.ok(g.hand(0).includes('DrawItem'), 'the card on top is drawn')
})
for (const [status, move] of [['Confused', 'Daze'], ['Paralyzed', 'Shock'], ['Asleep', 'Slumber']] as const)
  test(`a Slowking that is ${status} does not answer a Trainer`, t => {
    const g = match(t, { anns: ['Dazer'], bobs: ['Mind'], hand: ['DrawItem'], deck: ['Filler'] })
    g.game.coin = () => false; g.attack(0, move); g.game.coin = () => true // tails: the Special Condition stays
    g.data.turn.seat = 0; g.play(0, 'DrawItem')
    assert.ok(!g.q(1), 'not asked'); assert.equal(g.hand(0).filter(n => n === 'Filler').length, 1, 'and the card is played')
  })
test('two Slowking: once the first puts the card back, the second is not asked about it', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind', 'Mind'], hand: ['DrawItem'], deck: ['Filler'] })
  g.game.coin = () => true
  g.play(0, 'DrawItem'); assert.ok(g.q(1), 'the first is asked'); g.yes(1)
  assert.ok(!g.q(1), 'the second is not asked about a card that is gone')
})
test('a Slowking does not answer a Pokemon played by the other player', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Plain'] })
  g.game.coin = () => true
  g.place(0, 'Plain', 1); assert.ok(!g.q(1), 'not asked about a Pokemon')
})
test('the other player is not flipped for again when they use a card that a Stadium cancelled', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'DrawItem'], bHand: ['DrawItem'], bDeck: ['Filler'], deck: ['Filler'] })
  g.field(0, 'Ground'); let flips = 0; g.game.coin = () => { flips++; return false }
  g.play(0, 'DrawItem'); assert.ok(g.q(1)); g.yes(1)
  assert.equal(flips, 1, 'only the player who played it flipped')
  assert.equal(g.hand(1).filter(n => n === 'Filler').length, 1, 'the other player drew as the card says')
})
test('Chaos Gym stops once another Stadium replaces it, and then Trainers are played normally', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Wall', 'Plain'], hand: ['Ground', 'Park', 'DrawSupporter', 'DrawSupporter'], deck: ['Filler', 'Filler', 'Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => false; delete g.data.played
  g.view(0).do({ do: 'pile', ids: [g.ensure(0, 'Park')], zone: g.rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top', old: 'Discard' } as never)
  assert.deepEqual(Object.values(g.data.shared).flat().map(c => g.data.prints[c.print].name), ['Park'], 'the Chaos Gym is discarded')
  g.play(0, 'DrawSupporter')
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 2, 'no coin is flipped and the Supporter is played')
})
test('Chaos Gym heads lets a Trainer through to a Slowking, which can still put it back', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Ground', 'DrawItem'], deck: ['Filler'] })
  g.field(0, 'Ground'); g.no(1); g.game.coin = () => true
  g.play(0, 'DrawItem'); assert.ok(g.q(1), 'the Slowking is asked'); g.yes(1)
  assert.ok(g.deck(0).includes('DrawItem'), 'it goes on top of its owner deck')
})
test('an Ability of a Pokemon on the Bench still answers a Trainer when the Active has Bodyguard', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Guardian', 'Mind'], hand: ['DrawItem'], deck: ['Filler'] })
  g.game.coin = () => false
  g.play(0, 'DrawItem'); assert.ok(g.q(1), 'asked'); g.no(1)
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 1)
})
test('the Mind Games answer survives saving and loading, and the turn cannot pass while it is open', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['DrawItem'], deck: ['Filler'] })
  g.game.coin = () => true
  g.play(0, 'DrawItem'); assert.ok(g.q(1), 'asked')
  g.view(0).do({ do: 'turnto', by: 1 } as never)
  assert.equal(g.data.turn.seat, 0, 'the turn did not pass')
  const room = g.again(), back = room.game
  assert.ok(back.data.waiting || back.data.effect, 'the play is still waiting')
  assert.equal(back.data.turn.seat, 0)
  room.game.coin = () => true
  const bob = new Viewer(room, null, g.b.key), ask = bob.got.findLast(m => m.t === 'asked')?.asked
  assert.ok(ask?.question, 'Bob is still asked after loading')
  const yes = ask!.question!.choices.find(c => c.port === 'yes')!
  bob.do({ do: 'answer', step: ask!.question!.step, port: yes.port, value: yes.value })
  const after = room.game.data
  assert.ok(!after.seats[0].piles[HAND].some(c => after.prints[c.print].name === 'DrawItem'), 'the card is not in the hand')
  assert.ok(after.seats[0].piles[room.game.rules.deck!].map(c => after.prints[c.print].name).includes('DrawItem'), 'it goes on top of the deck, once')
})
test('a Bodyguard does not stop the Pokemon it is on from attacking, its own attacks still deal damage', t => {
  const g = match(t, { anns: ['Guardian'], bobs: ['Plain'] })
  g.attack(0, 'Tap')
  assert.equal(g.card('Plain', 1).counters.white, 1, 'the own attack deals its damage')
})
test('a Bodyguard does not stop a Trainer from making the other player discard, and not the deck', t => {
  const g = match(t, { anns: ['Mill'], bobs: ['Guardian', 'Plain'], bDeck: ['Filler', 'Filler'], bHand: ['Filler', 'Filler'] })
  g.attack(0, 'Mill')
  assert.equal(g.gone(1).length, 1, 'the top card of the deck is discarded, the deck is not protected')
})
test('a Dew Guard does not stop the protected player from drawing for a Supporter they play themselves', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Dewy', 'Wall'], bHand: ['DrawSupporter'], bDeck: ['Filler', 'Filler', 'Filler'] })
  const n = g.hand(1).length; g.play(1, 'DrawSupporter')
  assert.equal(g.hand(1).length, n - 1 + 2, 'the own Supporter draws')
})
test('a Dew Guard on the Bench protects the hand the same way', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Wall', 'Plain'], hand: ['Ransack'], bHand: ['Filler', 'Filler'] })
  g.place(1, 'Dewy', 0)
  const n = g.hand(1).length; g.play(0, 'Ransack'); assert.equal(g.hand(1).length, n, 'the hand is not discarded from')
})
test('a Dew Guard does not stop a Supporter from switching the Pokemon of the protected player', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Dewy', 'Wall'], hand: ['Switcher'] })
  g.play(0, 'Switcher')
  assert.match(g.lines(g.a).join('\n'), /Wall is now Active instead of Dewy/, 'the Active is switched')
})
test('a Slowking of the player who played a card answers the other player using it after a tails', t => {
  for (const [heads, onTop] of [[true, true], [false, false]] as const) {
    const g = match(t, { anns: ['Mind'], bobs: ['Plain'], hand: ['Ground', 'DrawItem'], bDeck: ['Filler'], deck: ['Filler'] })
    g.field(0, 'Ground'); g.game.coin = () => false
    g.play(0, 'DrawItem'); assert.ok(g.q(1), 'the other player may use it'); g.yes(1)
    assert.ok(g.q(0), 'the Slowking of the player who played it is asked'); g.game.coin = () => heads; g.yes(0)
    if (onTop) {
      assert.ok(g.deck(0).includes('DrawItem'), 'it goes on top of the owner deck')
      assert.equal(g.hand(1).filter(n => n === 'Filler').length, 0, 'the other player does not draw')
    } else assert.equal(g.hand(1).filter(n => n === 'Filler').length, 1, 'on tails the use goes on and the other player draws')
  }
})
test('two Slowking are each asked, and each flips a coin', t => {
  const g = match(t, { anns: ['Mind', 'Mind'], bobs: ['Plain'], bHand: ['DrawItem'], bDeck: ['Filler'] })
  let flips = 0; g.game.coin = () => { flips++; return false }
  g.play(1, 'DrawItem'); assert.ok(g.q(0), 'the first is asked'); g.yes(0)
  assert.ok(g.q(0), 'the second is asked'); g.yes(0)
  assert.equal(flips, 2, 'one flip each')
})
test('an Energy card is never answered by a Slowking', t => {
  const g = match(t, { anns: ['Mind'], bobs: ['Plain'], hand: ['Juice'] })
  g.game.coin = () => true
  g.attach(0, 'Juice', 'Mind')
  assert.ok(!g.q(1), 'not asked about an Energy card')
  assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'Juice' && c.on), 'and the Energy is attached')
})
test('a Supporter that a Chaos Gym lets the other player use is used once a turn, and a card that ends the turn does not end it', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'DrawSupporter', 'DrawSupporter'], bDeck: ['Filler', 'Filler', 'Filler'], deck: ['Filler', 'Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => false
  g.play(0, 'DrawSupporter'); assert.ok(g.q(1)); g.yes(1)
  assert.equal(g.hand(1).filter(n => n === 'Filler').length, 2, 'the other player used it')
  g.play(0, 'DrawSupporter')
  assert.ok(!g.q(1), 'the other player may not use a second Supporter this turn')
  assert.equal(g.data.turn.seat, 0, 'the turn is still the one of the player who played')
})
test('a card that ends the turn, used by the other player, does not end the turn', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'EndItem'], bDeck: ['Filler'], deck: ['Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => false
  g.play(0, 'EndItem'); assert.ok(g.q(1)); g.yes(1)
  assert.equal(g.data.turn.seat, 0, 'the turn goes on')
  assert.equal(g.hand(1).filter(n => n === 'Filler').length, 1, 'the card was used')
})
test('a card with no effect of its own, that puts something into play, is not used by the other player', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'Doll', 'Plus'], bDeck: ['Filler'], deck: ['Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => false
  g.play(0, 'Doll'); assert.ok(!g.q(1), 'the doll is not offered'); assert.ok(g.gone(0).includes('Doll'), 'it goes to the discard pile')
  g.attach(0, 'Plus', 'Plain'); assert.ok(!g.q(1), 'the attached card is not offered'); assert.ok(g.gone(0).includes('Plus'), 'it goes to the discard pile')
})
test('a Chaos Gym question survives saving and loading, and the other player can answer it', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Other'], hand: ['Ground', 'DrawItem'], bDeck: ['Filler'], deck: ['Filler'] })
  g.field(0, 'Ground'); g.game.coin = () => false
  g.play(0, 'DrawItem'); assert.ok(g.q(1), 'asked')
  const room = g.again(); room.game.coin = () => true
  const bob = new Viewer(room, null, g.b.key), ask = bob.got.findLast(m => m.t === 'asked')?.asked
  assert.ok(ask?.question, 'the other player is still asked after loading')
  const yes = ask!.question!.choices.find(c => c.port === 'yes')!
  bob.do({ do: 'answer', step: ask!.question!.step, port: yes.port, value: yes.value })
  const after = room.game.data
  assert.equal(after.seats[1].piles[HAND].filter(c => after.prints[c.print].name === 'Filler').length, 1, 'the other player used it and drew')
  assert.ok(after.seats[0].piles[room.game.rules.discard!].some(c => after.prints[c.print].name === 'DrawItem'), 'the card goes to its owner discard pile')
})
test('a card that a Slowking puts back still costs its owner the price, which is paid before the Slowking is asked', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['PayItem', 'Filler'], deck: ['Filler', 'Filler'] })
  g.game.coin = () => true
  g.play(0, 'PayItem'); g.yes(1)
  assert.equal(g.hand(0).filter(n => n === 'Filler').length, 0, 'the price was discarded')
  assert.ok(g.deck(0).includes('PayItem'), 'the card is on top of its owner deck')
})
test('a Doll, which is a Trainer when it is played, is answered by a Slowking', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Mind'], hand: ['Doll'], deck: ['Filler'] })
  g.game.coin = () => true
  g.play(0, 'Doll'); assert.ok(g.q(1), 'asked'); g.yes(1)
  assert.ok(g.deck(0).includes('Doll'), 'it goes on top of its owner deck')
})
test('the other player also pays the price before a Slowking answers their use of the card', t => {
  const g = match(t, { anns: ['Mind'], bobs: ['Other'], hand: ['Ground', 'PayItem', 'Filler'], bHand: ['Filler'], bDeck: ['Filler', 'Filler', 'Filler'], deck: ['Filler', 'Filler'] })
  g.field(0, 'Ground'); const coins = [false, true]; g.game.coin = () => coins.shift()!
  g.play(0, 'PayItem'); g.yes(1); assert.ok(g.q(0), 'the owner may answer the use'); g.yes(0)
  assert.equal(g.hand(1).filter(n => n === 'Filler').length, 0, 'Bob paid and drew nothing')
  assert.ok(g.deck(0).includes('PayItem'), 'the card is on top of its owner deck'); assert.equal(coins.length, 0, 'one flip for each')
  assert.ok(g.lines(g.all[0]).some(l => l.includes('Reflection of Mind')), 'the Pokemon that answers is named')
})
