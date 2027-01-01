import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '0', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Pad: mon('[C] Tap: 10 damage.'),
  'Fire Energy': energy,
  // Both halves of one card from the deck, and none if there is no pair.
  Sigil: mon('[C] Relic: Search your deck for both halves of a Pokemon LEGEND, show them to your opponent, and put them into your hand. Shuffle your deck afterward.'),
  'Twin LEGEND (Z-1)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Twin LEGEND (Z-2)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Twirl LEGEND (Z-1)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Water' }),
  'Twirl LEGEND (Z-2)': mon(undefined, { Stage: 'Legend', HP: '140', Type: 'Water' }),
  // Both players may evolve one of their Pokemon with a card from the deck.
  Songster: mon('[C] Duet: Your opponent may choose 1 of his or her Pokemon and search his or her deck for a card that evolves from that Pokemon. Your opponent attaches that card to that Pokemon. This counts as evolving that Pokemon. Either way, you may do the same, and then each player who searched shuffles his or her deck.'),
  'Songster Top': mon(undefined, { Stage: 'Stage 1 - Songster', HP: '300', Type: 'Fire' }),
  Seed: mon('[C] Drop: 10 damage.', { Type: 'Water' }),
  Sprout: mon('[C] Drop: 10 damage.', { Type: 'Water' }),
  'Seed Top': mon(undefined, { Stage: 'Stage 1 - Seed', HP: '300', Type: 'Water' }),
  // Energy of another player that an attack, Ability or Trainer card discards from a Pokemon goes to its owner's hand.
  Keep: { Stage: 'Trainer - Stadium', Text: "Whenever an attack, Pokemon Power, or Trainer card discards another player's non-[C] Energy card from a Pokemon, return that Energy card to its owner's hand. (Energy cards that are discarded when that Pokemon is Knocked Out don't count.)" },
  Siphon: mon('[C] Sip: 10 damage. Discard an Energy card attached to the Defending Pokemon.'),
  Burner: mon('[R] Burn: Discard an Energy card attached to this Pokemon.', { Type: 'Fire' }),
  Foe: mon('[C] Tap: 10 damage.', { Type: 'Water' }),
  Frail: mon('[C] Tap: 10 damage.', { Type: 'Water', HP: '10' }),
  Powerhouse: mon("Poke-Power: Sip. Once during your turn, you may discard an Energy card attached to 1 of your opponent's Pokemon. | [C] Tap: 10 damage.", { Type: 'Water' }),
  'Colorless Energy': { Stage: 'Energy' },
  Strip: { Stage: 'Trainer - Item', Text: "Discard an Energy card attached to 1 of your opponent's Pokemon." },
  Sweep: { Stage: 'Trainer - Item', Text: "Choose a Pokemon Tool or Special Energy card attached to a Pokemon in play (both yours and your opponent's) and discard it." },
  'Chromal Energy': { Stage: 'Energy - Special', Text: 'Provides every type of Energy but provides only 1 Energy at a time.' },
  'Dual Dull Energy': { Stage: 'Energy - Special', Text: 'Provides [C][C] Energy.' },
}

/** Ann and Bob at their third turn, with cards added to either deck. */
const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; bDeck?: string[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Pad'], o.bobs ?? ['Pad'], o.on, o.hand ?? []), { game } = g.room, { data, rules } = game
  const add = (names: string[], seat = 0) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x') }
  add(o.deck ?? []); add(o.bDeck ?? [], 1)
  const view = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.last(view(seat))?.question
  /** Answers with one of the choices of the question. */
  const choose = (label: string, seat = 0) => {
    const qq = q(seat), c = qq?.choices.find(c => c.label === label)
    assert.ok(qq && c, `${label} not among ${qq?.choices.map(c => c.label)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const qq = q(seat), cards: Card[] = qq?.cards ?? []; assert.ok(qq && qq.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c: Card | undefined = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(c => c.ok).map(c => c.front.name)}`); ids.push(c.id) }
    view(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const answerIds = (ids: string[], seat = 0) => { const qq = q(seat); assert.ok(qq); view(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids }) }
  const attack = (label: string, seat = 0) => {
    view(seat).do({ do: 'allow' }); view(seat).do({ do: 'attack' })
    const qq = q(seat), c = qq?.choices.find(c => c.port === 'attack' && c.label.startsWith(label))
    assert.ok(qq && c, `${label} not among ${qq?.choices.map(c => c.label)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const hand = (seat = 0) => data.seats[seat].piles[HAND].map(c => data.prints[c.print].name)
  const deck = (seat = 0) => (data.seats[seat].piles[rules.deck!] ?? []).map(c => data.prints[c.print].name).toSorted()
  const discard = (seat = 0) => (data.seats[seat].piles[(game as any).rules.discard!] ?? []).map(c => data.prints[c.print].name).toSorted()
  const log = (seat = 0) => g.lines(view(seat)).join('\n')
  const stadium = (name: string) => { const c = g.a.hand().find(c => c.front.name === name); assert.ok(c, `${name} in hand`); g.a.do({ do: 'pile', ids: [c.id], zone: '*Stadium', at: 'top' }) }
  const useAbility = (name: string) => { const c = g.card(name, 0); assert.ok(c, name); g.a.do({ do: 'ability', id: c.id }); for (let i = 0; i < 3; i++) { const qq = q(0), pick = qq?.choices.find(c => c.port === 'power') ?? qq?.choices.find(c => c.port === 'yes'); if (!qq || !pick) break; g.a.do({ do: 'answer', step: qq.step, port: pick.port, value: pick.value }) } }
  return { ...g, game, data, q, choose, pick, answerIds, attack, hand, deck, discard, log, stadium, useAbility }
}

test('both halves of one LEGEND come from the deck together, and are shown to the opponent', t => {
  const g = match(t, { anns: ['Sigil'], bobs: ['Pad'], on: { a: ['Fire Energy'] }, deck: ['Twin LEGEND (Z-1)', 'Twin LEGEND (Z-2)', 'Pad'] })
  g.attack('Relic')
  assert.ok(g.q(0)?.cards, 'Ann chooses the two halves'); assert.ok(!g.q(1), 'Bob is not asked')
  g.pick(['Twin LEGEND (Z-1)', 'Twin LEGEND (Z-2)'])
  assert.deepEqual(g.hand(0).filter(n => /Twin/.test(n)).toSorted(), ['Twin LEGEND (Z-1)', 'Twin LEGEND (Z-2)'], 'both halves came into the hand')
  assert.ok(!g.q(0), 'nothing else is asked')
  assert.match(g.log(1), /Twin LEGEND/, 'the halves were shown to the opponent')
  assert.doesNotMatch(JSON.stringify(g.q(0) ?? {}), /Twin/)
})

test('halves of two different LEGENDs cannot be taken, and a lone half is not taken at all', t => {
  const g = match(t, { anns: ['Sigil'], bobs: ['Pad'], on: { a: ['Fire Energy'] }, deck: ['Twin LEGEND (Z-1)', 'Twin LEGEND (Z-2)', 'Twirl LEGEND (Z-1)', 'Twirl LEGEND (Z-2)', 'Pad'] })
  g.attack('Relic')
  assert.equal(g.q(0)?.cards!.filter(c => c.ok).length, 4, 'both pairs are offered')
  const step = g.q(0)!.step
  g.answerIds([g.q(0)!.cards!.find(c => c.front.name === 'Twin LEGEND (Z-1)')!.id, g.q(0)!.cards!.find(c => c.front.name === 'Twirl LEGEND (Z-1)')!.id])
  assert.equal(g.q(0)?.step, step, 'mixing halves of two LEGENDs does not go through')
  g.pick(['Twirl LEGEND (Z-2)', 'Twirl LEGEND (Z-1)'])
  assert.deepEqual(g.hand(0).filter(n => /LEGEND/.test(n)).toSorted(), ['Twirl LEGEND (Z-1)', 'Twirl LEGEND (Z-2)'], 'the chosen pair came into the hand')
  assert.deepEqual(g.deck(0).filter(n => /Twin LEGEND/.test(n)).toSorted(), ['Twin LEGEND (Z-1)', 'Twin LEGEND (Z-2)'], 'the other pair stays in the deck')

  const one = match(t, { anns: ['Sigil'], bobs: ['Pad'], on: { a: ['Fire Energy'] }, deck: ['Twin LEGEND (Z-1)'] })
  one.attack('Relic')
  assert.ok(!one.q(0), 'there is no pair to choose')
  assert.deepEqual(one.hand(0).filter(n => /LEGEND/.test(n)), [], 'the lone half is not taken')
  assert.deepEqual(one.deck(0).filter(n => /LEGEND/.test(n)), ['Twin LEGEND (Z-1)'], 'and it stays in the deck')
})

test('either player may evolve one Pokemon from the deck, with the opponent first, and only a searcher shuffles', t => {
  const g = match(t, { anns: ['Songster', 'Pad'], bobs: ['Seed'], on: { a: ['Fire Energy'] }, deck: ['Songster Top', 'Pad', 'Pad'], bDeck: ['Seed Top', 'Pad', 'Pad'] })
  g.attack('Duet')
  assert.ok(g.q(1), 'Bob is asked first'); assert.ok(!g.q(0), 'Ann is not asked yet')
  g.choose('Yes', 1)
  assert.equal(g.q(1)?.cards?.filter(c => c.ok).length, 1, 'Bob chooses his evolution from the deck')
  g.pick(['Seed Top'], 1)
  assert.ok(g.card('Seed Top', 1), 'Seed evolved into Seed Top')
  assert.equal(g.slot('Seed Top', 1), 'active')
  assert.match(g.log(1), /shuffles their Deck/, 'Bob searched, so he shuffled')

  assert.ok(g.q(0), 'Ann is asked either way')
  g.choose('Yes', 0)
  assert.ok(g.q(0)?.cards?.some(c => c.ok && c.front.name === 'Songster'), 'Ann chooses the Pokemon that evolves')
  g.pick(['Songster'])
  assert.ok(g.q(0)?.cards?.some(c => c.ok && c.front.name === 'Songster Top'), 'Ann chooses her evolution')
  g.pick(['Songster Top'])
  assert.ok(g.card('Songster Top', 0), 'Songster evolved into Songster Top')
  assert.ok(!g.q(0) && !g.q(1), 'nothing else is asked')
})

test('when the opponent declines, the other player may still evolve, and a searcher with no card still shuffles', t => {
  const g = match(t, { anns: ['Songster'], bobs: ['Seed'], on: { a: ['Fire Energy'] }, deck: ['Songster Top', 'Pad', 'Pad'], bDeck: ['Seed Top', 'Pad', 'Pad'] })
  g.attack('Duet')
  g.choose('No', 1)
  assert.ok(g.card('Seed', 1) && !g.card('Seed Top', 1), 'Bob did not evolve')
  assert.doesNotMatch(g.log(1), /shuffles their Deck/, 'Bob searched nothing, so he did not shuffle')
  assert.ok(g.q(0), 'Ann is asked anyway')
  g.choose('Yes', 0); g.pick(['Songster Top'])
  assert.ok(g.card('Songster Top', 0), 'Ann evolved her Pokemon')

  const none = match(t, { anns: ['Songster', 'Pad'], bobs: ['Seed'], on: { a: ['Fire Energy'] }, deck: ['Pad', 'Pad'], bDeck: ['Pad', 'Pad'] })
  none.attack('Duet')
  assert.ok(none.q(1), 'Bob may still choose to search')
  none.choose('Yes', 1)
  assert.equal(none.q(1)?.most, 0, 'there is no card that evolves from Seed')
  none.pick([], 1)
  assert.ok(none.card('Seed', 1), 'nothing evolved')
  assert.match(none.log(1), /shuffles their Deck/, 'Bob searched his deck, so he shuffles even finding nothing')
  none.choose('No', 0)
  assert.ok(!none.q(0), 'Ann declined and nothing else is asked')
  assert.ok(none.card('Songster', 0))
})

test("another player's non-Colorless Energy that an attack or Trainer card discards goes back to its owner's hand", t => {
  const g = match(t, { anns: ['Siphon'], bobs: ['Foe'], on: { a: ['Fire Energy'], b: ['Fire Energy'] }, hand: ['Keep'] })
  g.stadium('Keep'); g.attack('Sip')
  assert.deepEqual(g.hand(1), ['Fire Energy'], 'the Fire Energy came back to the hand of its owner, Bob')
  assert.ok(!g.discard(1).includes('Fire Energy'), 'it is not in the discard pile')
  assert.equal(g.harm('Foe', 1), 10, 'the attack still did its damage')

  const color = match(t, { anns: ['Siphon'], bobs: ['Foe'], on: { a: ['Fire Energy'], b: ['Colorless Energy'] }, hand: ['Keep'] })
  color.stadium('Keep'); color.attack('Sip')
  assert.deepEqual(color.hand(1), [], 'a Colorless Energy is not returned')
  assert.ok(color.discard(1).includes('Colorless Energy'), 'it stays in the discard pile')

  const own = match(t, { anns: ['Burner'], bobs: ['Foe'], on: { a: ['Fire Energy'] }, hand: ['Keep'] })
  own.stadium('Keep'); own.attack('Burn')
  assert.deepEqual(own.hand(0), [], 'Attacking Pokemon does not get its own discarded Energy back')
  assert.ok(own.discard(0).includes('Fire Energy'))
})

test("an opponent's Trainer card or Pokemon Power that discards Energy gives it back, but a Knock Out does not", t => {
  const g = match(t, { anns: ['Pad'], bobs: ['Foe'], on: { a: ['Fire Energy'], b: ['Fire Energy'] }, hand: ['Keep', 'Strip'] })
  g.stadium('Keep'); g.put(g.a, 'Strip', 1.32, -0.72, true)
  assert.deepEqual(g.hand(1), ['Fire Energy'], 'Bob gets back the Energy that Ann\'s Item discarded')
  assert.ok(!g.discard(1).includes('Fire Energy'))

  const power = match(t, { anns: ['Powerhouse'], bobs: ['Foe'], on: { a: ['Fire Energy'], b: ['Fire Energy'] }, hand: ['Keep'] })
  power.stadium('Keep'); power.useAbility('Powerhouse')
  assert.deepEqual(power.hand(1), ['Fire Energy'], 'the Pokemon Power of Ann returned Bob\'s Energy')

  const ko = match(t, { anns: ['Pad'], bobs: ['Frail'], on: { a: ['Fire Energy'], b: ['Fire Energy'] }, hand: ['Keep'] })
  ko.stadium('Keep'); ko.attack('Tap'); const qq = ko.q(1); if (qq) { const c = qq.choices.find(c => /Knocked Out/.test(c.label)) ?? qq.choices[0]; ko.b.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  assert.deepEqual(ko.hand(1), [], 'Energy discarded because the Pokemon was Knocked Out does not return')
  assert.ok(ko.discard(1).includes('Fire Energy'))
})

test('a Special Energy returned by a Trainer card goes to the hand of its owner, while one that provides only Colorless does not', t => {
  const g = match(t, { anns: ['Pad'], bobs: ['Foe'], on: { a: ['Fire Energy'], b: ['Chromal Energy'] }, hand: ['Keep', 'Sweep'] })
  g.stadium('Keep'); g.put(g.a, 'Sweep', 1.32, -0.72, true)
  assert.deepEqual(g.hand(1), ['Chromal Energy'], 'the non-Colorless Special Energy came back to Bob')
  assert.ok(!g.discard(1).includes('Chromal Energy'))

  const dull = match(t, { anns: ['Pad'], bobs: ['Foe'], on: { a: ['Fire Energy'], b: ['Dual Dull Energy'] }, hand: ['Keep', 'Sweep'] })
  dull.stadium('Keep'); dull.put(dull.a, 'Sweep', 1.32, -0.72, true)
  assert.deepEqual(dull.hand(1), [], 'an Energy that provides only Colorless is not returned')
  assert.ok(dull.discard(1).includes('Dual Dull Energy'))
})
