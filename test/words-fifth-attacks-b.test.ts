import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Mate: mon(), Filler: mon(),
  Typhoon: mon("[C] Gust: 20x damage. Does 20 damage times the number of Energy cards in your opponent's discard pile. Then, put those Energy cards on top of your opponent's deck. Your opponent shuffles their deck afterward."),
  Mothy: mon('[G] Aid: 30x damage. Does 30 damage times the number of different types of Gloam on your Bench.'),
  'Gloam Leaf Coat': mon(undefined, { Type: 'Grass' }), 'Gloam Sand Coat': mon(undefined, { Type: 'Fire' }), Gloamy: mon(undefined, { Type: 'Water' }),
  'Gloam Dye Coat': mon('Poke-Body: Dye. This Pokemon is now a [W] Pokemon.', { Type: 'Grass' }),
  Starmy: mon('[W] Drench: 20x damage. Choose as many [W] Energy attached to your Pokemon as you like. This attack does 20 damage times the number of Energy you chose. Shuffle those cards back into your deck.'),
  Caller: mon("[C] Dear Call: Choose 1 of your opponent's Pokemon. Search your deck for a Pokemon that is the same type as the Pokemon you chose, show it to your opponent, and put it into your hand. Shuffle your deck afterward."),
  Wet: mon(undefined, { Type: 'Water' }),
  Gale: mon("[C] Gale Sweep: 10 damage. Shuffle all cards attached to each player's Pokemon into that player's deck.", { Stage: 'Basic' }), 'Gale Two': mon("[C] Gale Sweep: 10 damage. Shuffle all cards attached to each player's Pokemon into that player's deck.", { Stage: 'Stage 1 - Gale' }),
  Duster: mon('[C] Dust Sweep: 100 damage. Discard all cards from both Active Pokemon.'), 'Duster Two': mon('[C] Dust Sweep: 100 damage. Discard all cards from both Active Pokemon.', { Stage: 'Stage 1 - Duster' }),
  Drifter: mon('[C] Drop Blast: 90 damage. You may have each player shuffle all cards attached to their Active Pokemon into their deck.'), 'Drifter Two': mon('[C] Drop Blast: 90 damage. You may have each player shuffle all cards attached to their Active Pokemon into their deck.', { Stage: 'Stage 1 - Drifter' }),
  Brooker: mon('[W][C] Brook Pulse: 10x damage. Search your discard pile for as many [W] Energy cards as you like, show them to your opponent, and this attack does 10 damage for each [W] Energy card you chose. Put those cards on top of your deck. Shuffle your deck afterward.'),
  Winder: mon("[C] Gale Sweep: 10 damage. Shuffle all cards attached to each player's Pokemon into that player's deck."),
  'Fire Energy': energy, 'Water Energy': energy, 'Grass Energy': energy,
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
/** Ann attacks Bob; `coins` is how the next coins fall. */
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }, coins: boolean[] = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  return g
}
type G = ReturnType<typeof duel>
const pile = (g: G, seat: number, zone: string) => g.data.seats[seat].piles[zone] ?? []
const deck = (g: G, seat: number) => pile(g, seat, 'Deck').length
const named = (g: G, cards: { print: number }[]) => cards.map(c => g.data.prints[c.print].name)
const add = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
/** Energy cards that Bob has in his deck or hand, after his draw that follows Ann's attack. */
const bobsEnergy = (g: G) => [...named(g, pile(g, 1, 'Deck')), ...named(g, pile(g, 1, 'hand'))].filter(n => n === 'Fire Energy').length

test('Energy cards in the opponent discard pile count for damage, then go to their deck, which they shuffle', t => {
  const g = start(t, ['Typhoon'], ['Plain']); add(g, 1, 'Discard', ['Fire Energy', 'Fire Energy', 'Plain'])
  g.hit()
  assert.equal(g.harm('Plain'), 40, 'twenty for each of the two Energy cards')
  assert.equal(bobsEnergy(g), 2, 'the two Energy cards went back into their deck')
  assert.deepEqual(named(g, pile(g, 1, 'Discard')), ['Plain'], 'only the Pokemon card stays in the discard pile')
})

test('with no Energy card in the opponent discard pile the attack does nothing and moves nothing', t => {
  const g = start(t, ['Typhoon'], ['Plain']); add(g, 1, 'Discard', ['Plain']); g.hit()
  assert.equal(g.harm('Plain'), 0); assert.equal(bobsEnergy(g), 0); assert.deepEqual(named(g, pile(g, 1, 'Discard')), ['Plain'])
})

test('the types of the named Pokemon on your Bench count once each, by the whole name of the form', t => {
  const g = start(t, ['Mothy', 'Gloam Leaf Coat', 'Gloam Sand Coat', 'Gloam Leaf Coat', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); g.hit()
  assert.equal(g.harm('Plain'), 60, 'two different types, thirty each')
  const h = start(t, ['Mothy', 'Gloam Leaf Coat', 'Gloam Leaf Coat', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); h.hit()
  assert.equal(h.harm('Plain'), 30, 'one type, thirty')
  const k = start(t, ['Mothy', 'Gloamy', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); k.hit()
  assert.equal(k.harm('Plain'), 0, 'a name only begun by Gloam is not Gloam, and nothing is counted')
})
test('the type that a Pokemon has now counts, after its type was changed', t => {
  const g = start(t, ['Mothy', 'Gloam Leaf Coat', 'Gloam Dye Coat', 'Plain'], ['Plain'], { a: ['Grass Energy'], b: ['Fire Energy'] }); g.hit()
  assert.equal(g.harm('Plain'), 60, 'Grass and the Water it was changed to')
})

test('shuffle all attached cards of each player Pokemon into that player deck, Active or on the Bench', t => {
  const g = start(t, ['Winder', 'Mate'], ['Plain', 'Mate'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  const mine = deck(g, 0), theirs = deck(g, 1) + pile(g, 1, 'hand').length; g.hit()
  assert.equal(g.harm('Plain'), 10)
  assert.ok(g.card('Winder', 0) && g.card('Plain', 1), 'the Pokemon themselves stay in play')
  assert.equal(deck(g, 0), mine + 1, 'the Energy of the attacker went into its deck')
  assert.equal(deck(g, 1) + pile(g, 1, 'hand').length, theirs + 1, 'and the Energy of the Defending Pokemon, which Bob may then draw')
})
test('an evolved Pokemon keeps the stage it evolved from and the evolution, only its Energy goes', t => {
  const g = start(t, ['Gale', 'Mate'], ['Plain', 'Mate'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [true], ['Gale Two'])
  g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Gale Two')!.id, on: g.card('Gale', 0)!.id })
  const mine = deck(g, 0); g.hit()
  assert.ok(g.card('Gale', 0), 'the Basic stage stays under it'); assert.ok(g.card('Gale Two', 0), 'and the evolved Pokemon is still Active')
  assert.equal(deck(g, 0), mine + 1, 'only the Energy went into the deck')
})
test('an evolution card attached to the Defending Pokemon stays too', t => {
  const g = start(t, ['Winder', 'Mate'], ['Plain', 'Mate'], { a: ['Fire Energy'], b: ['Gale Two', 'Fire Energy'] }); g.hit()
  assert.ok(g.card('Gale Two', 1), 'the evolution card of Bob stays in play')
})

/** Ann's attacker uses its attack and the choice of Energy is made by the second step. */
const chosen = (g: G) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); g.answer(g.a); return g.q() }
test('the Energy chosen for the attack is the damage and goes back into the deck', t => {
  const g = start(t, ['Starmy'], ['Plain'], { a: ['Water Energy', 'Water Energy'], b: ['Fire Energy'] }); const mine = deck(g, 0)
  const q = chosen(g); assert.ok(q?.cards, 'Ann chooses the Energy'); g.pick('Water Energy', 'Water Energy')
  assert.equal(g.harm('Plain'), 40, 'twenty for each of the two chosen'); assert.equal(deck(g, 0), mine + 2)
  const h = start(t, ['Starmy'], ['Plain'], { a: ['Water Energy', 'Water Energy'], b: ['Fire Energy'] }); chosen(h); h.pick('Water Energy')
  assert.equal(h.harm('Plain'), 20, 'one chosen, twenty')
  const k = start(t, ['Starmy'], ['Plain'], { a: ['Water Energy', 'Water Energy'], b: ['Fire Energy'] }); const q2 = chosen(k)!
  k.a.do({ do: 'answer', step: q2.step, port: 'pick', ids: [] })
  assert.equal(k.harm('Plain'), 0, 'none chosen, nothing'); assert.equal(deck(k, 0), 0, 'and no Energy moves')
})

test('Dear Call takes from the deck a Pokemon of the type of the Pokemon chosen from the opponent', t => {
  const g = start(t, ['Caller'], ['Plain', 'Wet'], { a: ['Fire Energy'], b: ['Fire Energy'] }); add(g, 0, 'Deck', ['Plain', 'Wet'])
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); g.answer(g.a)
  g.pick('Wet'); const deckChoice = g.q()!
  assert.equal(deckChoice.cards!.filter(c => c.ok).length, 1, 'only the Water Pokemon of the deck can be taken')
  g.pick('Wet')
  assert.deepEqual(named(g, pile(g, 0, 'hand')), ['Wet'], 'the Water Pokemon came to the hand')
  assert.deepEqual(named(g, pile(g, 0, 'Deck')), ['Plain'], 'the other one stays in the deck')
})

test('discard all cards from both Active Pokemon: attached Energy and Tools go, the Pokemon and its evolution stay', t => {
  const g = start(t, ['Duster'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); g.hit()
  assert.equal(g.harm('Plain'), 100); assert.deepEqual(named(g, pile(g, 0, 'Discard')), ['Fire Energy'], 'the Energy of Duster is discarded'); assert.deepEqual(named(g, pile(g, 1, 'Discard')), ['Fire Energy'], 'and that of Plain')
  assert.ok(g.card('Duster', 0), 'the Pokemon stays in play'); assert.ok(g.card('Plain', 1), 'and the Defending Pokemon too')
  const h = start(t, ['Duster'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [true], ['Duster Two'])
  h.a.do({ do: 'evolve', id: h.a.hand().find(c => c.front.name === 'Duster Two')!.id, on: h.card('Duster', 0)!.id })
  h.hit(); assert.ok(h.card('Duster', 0) && h.card('Duster Two', 0), 'the stage it evolved from stays under it, which is part of the Pokemon')
})

/** Whether the Energy of the player is in the deck or in the hand. */
const energyOf = (g: G, seat: number) => [...named(g, pile(g, seat, 'Deck')), ...named(g, pile(g, seat, 'hand'))].filter(n => n === 'Fire Energy').length
test('you may have each player shuffle the cards attached to their Active Pokemon into their deck', t => {
  const g = start(t, ['Drifter'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); g.answer(g.a); assert.equal(g.q()?.choices.map(c => c.port).join(), 'yes,no', 'you are asked')
  g.answer(g.a, 0); assert.equal(g.harm('Plain'), 90); assert.equal(energyOf(g, 0), 1, 'your Energy goes into your deck'); assert.equal(energyOf(g, 1), 1, 'and theirs into theirs')
  assert.ok(g.card('Drifter', 0) && g.card('Plain', 1), 'both Pokemon stay in play')
  const h = start(t, ['Drifter'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  h.a.do({ do: 'allow' }); h.a.do({ do: 'attack' }); h.answer(h.a); h.answer(h.a, 1)
  assert.equal(energyOf(h, 0), 0, 'declined: nothing moves'); assert.equal(energyOf(h, 1), 0); assert.equal(h.harm('Plain'), 90, 'the damage is still done')
})
test('the evolution the Active Pokemon came from stays when its cards are shuffled', t => {
  const g = start(t, ['Drifter'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [true], ['Drifter Two'])
  g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Drifter Two')!.id, on: g.card('Drifter', 0)!.id })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); g.answer(g.a); g.answer(g.a, 0)
  assert.ok(g.card('Drifter', 0) && g.card('Drifter Two', 0), 'both stages stay'); assert.equal(energyOf(g, 0), 1, 'only the Energy went into the deck')
})
test('the Water Energy chosen from the discard pile is the damage and goes on top of the deck', t => {
  const g = start(t, ['Brooker'], ['Plain'], { a: ['Water Energy', 'Water Energy'], b: ['Fire Energy'] }); add(g, 0, 'Discard', ['Water Energy', 'Water Energy', 'Fire Energy'])
  const q = chosen(g); assert.ok(q?.cards, 'Ann chooses the Energy from the discard pile'); g.pick('Water Energy')
  assert.equal(g.harm('Plain'), 10, 'ten for the one chosen'); assert.deepEqual(named(g, pile(g, 0, 'Deck')).slice(0, 1), ['Water Energy'], 'it is on top of the deck')
})
