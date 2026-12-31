import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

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
}

function match(t: TestContext, o: { anns?: string[]; bobs?: string[]; hand?: string[]; bHand?: string[]; bDeck?: string[]; deck?: string[]; bDiscard?: string[]; discard?: string[] } = {}) {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Other'], undefined, o.hand ?? []), { game } = g.room, { rules, data } = game
  const view = (seat: number): Viewer => (seat ? g.b : g.a), q = (seat = 0) => g.q(view(seat))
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
