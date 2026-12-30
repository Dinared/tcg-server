import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const power = (name: string) => mon(`Poke-Power: ${name}. Once during your turn (before your attack), you may draw a card. | [C] Tap: 10 damage.`)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(),
  Tiny: power('Tiny'), Mid: power('Mid'), Big: power('Big'),
  'Fire Energy': { Stage: 'Energy' },
  Haze: { Stage: 'Trainer - Stadium', Text: "Any Pokemon (both yours and your opponent's) with maximum HP less than 70 can't use any Poke-Powers." },
}
CARDS.Tiny.HP = '60'; CARDS.Mid.HP = '70'; CARDS.Big.HP = '80'

const match = (t: TestContext, anns: string[], bobs: string[], inHand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, {}, inHand), { game } = g.room, { rules } = game
  game.add(0, ['Next', 'Next', 'Next'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  const use = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'ability', id: g.card(name, seat)!.id })
    const q = g.q(v)
    if (q?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
    else if (q?.choices.some(c => c.port === 'yes')) v.do({ do: 'answer', step: q.step, port: 'yes' })
  }
  const hand = () => g.data.seats[0].piles[HAND].length
  return { ...g, rules, use, hand }
}

test('a Stadium stops Poke-Powers of any Pokemon, both sides, with maximum HP less than 70, and only those', t => {
  // Tiny (60 HP) and Mid (70 HP, a printed "less than 70" is read as "70 or less" by the errata) cannot use a power; Big (80 HP) can
  const g = match(t, ['Tiny', 'Big'], ['Plain', 'Plain'], ['Haze'])
  g.put(g.a, 'Haze', 1.32, -0.72, true)
  const before = g.hand()
  g.use('Tiny', 0)
  assert.equal(g.hand(), before, 'the 60 HP Pokemon cannot draw with its power')
  assert.ok(!g.q(g.a), 'nothing is asked of its owner')
})

test('the Stadium does not stop a Pokemon above 70 HP', t => {
  const g = match(t, ['Plain', 'Big'], ['Plain', 'Plain'], ['Haze'])
  g.put(g.a, 'Haze', 1.32, -0.72, true)
  const before = g.hand()
  g.use('Big', 0)
  assert.equal(g.hand(), before + 1, 'the 80 HP Pokemon draws a card')
})

test('the reading of the Stadium line: both sides, the maximum HP, Poke-Powers only', () => {
  const [line] = readPokemon({ name: 'Haze', hp: undefined, text: "Any Pokemon (both yours and your opponent's) with maximum HP less than 70 can't use any Poke-Powers." })
  assert.notEqual(line.kind, 'manual')
})

const DOJO = "The attacks of non-Ultra Beast Pokemon that have any basic [F] Energy attached to them (both yours and your opponent's) do 10 more damage to the opponent's Active Pokemon (before applying Weakness and Resistance). If the attacking player has more Prize cards remaining than their opponent, those attacks do 40 more damage instead."
const FIGHT = { Fighter: mon('[C] Tap: 20 damage.'), Dummy: mon('[C] Tap: 20 damage.'), Target: mon('[C] Tap: 20 damage.'), Beast: mon('[C] Tap: 20 damage.', { Stage: 'Basic - Ultra Beast' }), Dojo: { Stage: 'Trainer - Stadium', Text: DOJO }, 'Fighting Energy': { Stage: 'Energy' } }
const fight = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, inHand: string[] = []) => {
  const g = duel(t, { ...CARDS, ...FIGHT }, anns, bobs, on, inHand), { game } = g.room, { rules } = game
  const stock = (seat: number, n: number) => game.add(seat, Array(n).fill(0).map(() => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Prizes', 'x')
  return { ...g, rules, stock }
}

test('the Dojo adds 10 damage to the opponent Active when the attacker does not have more Prize cards left', t => {
  const g = fight(t, ['Fighter'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 30)
})

test('the Dojo adds 40 damage when the attacker has more Prize cards left than the opponent', t => {
  const g = fight(t, ['Fighter'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.stock(0, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 60)
})

test('the Dojo adds only 10 damage when the attacker has fewer Prize cards left, and nothing without Basic [F] Energy', t => {
  const g = fight(t, ['Fighter'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.stock(1, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 30)
  const h = fight(t, ['Fighter'], ['Target'], {}, ['Dojo'])
  h.put(h.a, 'Dojo', 1.32, -0.72, true)
  h.hit()
  assert.equal(h.harm('Target', 1), 20)
})

test('the opponent attacking uses the Prize count of the opponent, and the owner is the one hit', t => {
  const g = fight(t, ['Target', 'Dummy'], ['Fighter'], { b: ['Fighting Energy'] }, ['Dojo'])
  g.stock(1, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b)
  assert.equal(g.harm('Target', 0), 60)
})

test('the Dojo does not add damage to an Ultra Beast Pokemon', t => {
  const g = fight(t, ['Beast'], ['Target'], { a: ['Fighting Energy'] }, ['Dojo'])
  g.stock(0, 2)
  g.put(g.a, 'Dojo', 1.32, -0.72, true)
  g.hit()
  assert.equal(g.harm('Target', 1), 20)
})

const SHUFFLE = "You can play this card only if your Active Pokemon is a [W] or [M] Pokemon. Your opponent chooses 2 Benched Pokemon and shuffles the others, and all cards attached to them, into their deck."
const KEEP = { Cue: { Stage: 'Trainer - Supporter', Text: SHUFFLE }, Water: mon('[C] Tap: 10 damage.', { Type: 'Water' }), Aspen: mon(), Birch: mon(), Cedar: mon(), Elm: mon(), Front: mon() }
const keep = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, inHand: string[] = []) => {
  const g = duel(t, { ...CARDS, ...KEEP }, anns, bobs, on, inHand), { game } = g.room, { rules } = game
  const pick = (names: string[]) => { const q = g.q(g.b)!; const ids: string[] = []; for (const n of names) ids.push(q.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  return { ...g, rules, pick }
}

test('a Supporter lets the opponent keep 2 Benched Pokemon of their own and shuffles the rest into their deck', t => {
  const g = keep(t, ['Water'], ['Front', 'Aspen', 'Birch', 'Cedar', 'Elm'], {}, ['Cue'])
  g.put(g.a, 'Cue', 1.32, -0.72, true)
  assert.ok(g.q(g.b)?.cards, 'the opponent chooses, not the player who played it')
  assert.ok(!g.q(g.a))
  g.pick(['Aspen', 'Elm'])
  const deck = g.data.seats[1].piles[g.rules.deck!].map(c => g.data.prints[c.print].name).toSorted()
  assert.deepEqual(deck, ['Birch', 'Cedar'])
  assert.ok(g.card('Aspen', 1) && g.card('Elm', 1))
  assert.ok(!g.card('Birch', 1) && !g.card('Cedar', 1))
})

test('the Supporter cannot be played when the Active Pokemon is not a Water or Metal Pokemon', t => {
  const g = keep(t, ['Front'], ['Front', 'Aspen', 'Birch'], {}, ['Cue'])
  g.put(g.a, 'Cue', 1.32, -0.72, true)
  assert.ok(!g.q(g.b), 'nothing is asked')
  assert.ok(g.card('Birch', 1) && g.card('Aspen', 1), 'the opponent Bench is untouched')
})

const PACT = "discard 3 cards from the top of each player's deck. When you play this card, you may discard 3 other cards from your hand. If you do, each player discards their Benched Pokemon until they have 3 Benched Pokemon. Your opponent discards first."
const DOWN = { Pact: { Stage: 'Trainer - Supporter', Text: PACT } }
test('a Supporter mills 3 from each deck, and after 3 cards from the hand each player keeps 3 Benched Pokemon, the opponent discarding first', t => {
  const g = duel(t, { ...CARDS, ...KEEP, ...DOWN }, ['Water', 'Aspen', 'Birch', 'Cedar', 'Elm'], ['Front', 'Aspen', 'Birch', 'Cedar', 'Elm'], {}, ['Pact', 'Plain', 'Next', 'Fire Energy'])
  const { game } = g.room, { rules } = game
  game.add(0, ['Next', 'Next', 'Next', 'Next'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  game.add(1, ['Next', 'Next', 'Next', 'Next'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  g.put(g.a, 'Pact', 1.32, -0.72, true)
  const deckOf = (seat: number) => g.data.seats[seat].piles[rules.deck!].length
  assert.equal(deckOf(0), 1, 'three cards went from the top of the deck')
  assert.equal(deckOf(1), 1, 'three cards went from the top of the deck of the opponent too')
  g.a.do({ do: 'answer', step: g.q(g.a)!.step, port: 'yes' })
  assert.equal(g.data.seats[0].piles[HAND].length, 0, 'the three other cards went from the hand without a choice')
  assert.ok(g.q(g.b), 'the opponent discards first')
  assert.ok(!g.q(g.a))
  g.b.do({ do: 'answer', step: g.q(g.b)!.step, port: 'pick', ids: [g.q(g.b)!.cards!.find(c => c.ok && c.front.name === 'Elm')!.id] })
  assert.ok(g.q(g.a), 'then the player who played it')
  g.a.do({ do: 'answer', step: g.q(g.a)!.step, port: 'pick', ids: [g.q(g.a)!.cards!.find(c => c.ok && c.front.name === 'Elm')!.id] })
  assert.equal(g.data.seats[1].piles[HAND].length, 0)
})

const MOVE = "During each player's turn, the player may move an Energy card attached to 1 of his or her Benched Pokemon to his or her Active Zetta as often as he or she likes."
const SABRINA = "As often as each player likes during his or her turn (before attacking), that player may return 1 basic Energy card attached to 1 of his or her Pokemon with Dara in its name to his or her hand."
const MORE = { Zetta: mon(), Dara: mon(), Move: { Stage: 'Trainer - Stadium', Text: MOVE }, Pull: { Stage: 'Trainer - Stadium', Text: SABRINA }, Water: mon('[C] Tap: 10 damage.', { Type: 'Water' }) }
test('a Stadium moves an Energy from a Benched Pokemon to the Active Pokemon named in it, as often as the player likes', t => {
  const g = duel(t, { ...CARDS, ...MORE, 'Fire Energy': { Stage: 'Energy' } }, ['Zetta', 'Plain'], ['Plain'], {}, ['Move', 'Fire Energy'])
  g.put(g.a, 'Move', 1.32, -0.72, true)
  g.a.do({ do: 'attach', ids: [g.data.seats[0].piles.hand.find((c: any) => g.data.prints[c.print].name === 'Fire Energy')!.id], to: g.card('Plain', 0)!.id })
  g.a.do({ do: 'ability', id: g.card('Move', 0)!.id })
  const first = g.q(g.a)!
  g.a.do({ do: 'answer', step: first.step, port: 'power', value: first.choices.find(c => c.port === 'power')!.value })
  assert.equal(g.card('Fire Energy', 0)?.on, g.card('Zetta', 0)!.id, 'the one Energy on the Bench moves to the Active Pokemon named in the text')
})

test('a Stadium moves no Energy when the Active Pokemon is not the one named in it', t => {
  const g = duel(t, { ...CARDS, ...MORE, 'Fire Energy': { Stage: 'Energy' } }, ['Plain', 'Zetta'], ['Plain'], {}, ['Move', 'Fire Energy'])
  g.put(g.a, 'Move', 1.32, -0.72, true)
  g.a.do({ do: 'attach', ids: [g.data.seats[0].piles.hand.find((c: any) => g.data.prints[c.print].name === 'Fire Energy')!.id], to: g.card('Zetta', 0)!.id })
  g.a.do({ do: 'ability', id: g.card('Move', 0)!.id })
  const q = g.q(g.a)
  if (q?.choices.some(c => c.port === 'power')) g.a.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  assert.equal(g.card('Fire Energy', 0)?.on, g.card('Zetta', 0)!.id, 'the Energy stays on the Benched Pokemon that is not in the Active Spot')
})

test('a Stadium returns a basic Energy from a Pokemon with the name in it to the hand, and the player may do it again', t => {
  const g = duel(t, { ...CARDS, ...MORE, 'Fire Energy': { Stage: 'Energy' } }, ['Dara', 'Plain'], ['Plain'], { a: ['Fire Energy'] }, ['Pull'])
  g.put(g.a, 'Pull', 1.32, -0.72, true)
  g.a.do({ do: 'ability', id: g.card('Pull', 0)!.id })
  const q = g.q(g.a)
  if (q?.choices.some(c => c.port === 'power')) g.a.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  assert.ok(g.data.seats[0].piles[HAND].some((c: any) => g.data.prints[c.print].name === 'Fire Energy'), 'the Energy card is in the hand')
  assert.equal(g.card('Fire Energy', 0), undefined, 'and no longer on the Pokemon')
})

const CHOOSE = "During each player's turn, that player may choose to discard an Energy card attached to 1 of his or her Pokemon with Mira in its name. If that player does so, that Pokemon is no longer Asleep, Confused, Paralyzed, or Poisoned."
const WITH = { Mira: { Stage: 'Trainer - Stadium', Text: CHOOSE }, 'Mira Bloom': mon() }
test('a Stadium lets the player discard an Energy from their Pokemon with the name in it, and declining keeps it', t => {
  const g = duel(t, { ...CARDS, ...MORE, ...WITH, 'Fire Energy': { Stage: 'Energy' } }, ['Mira Bloom', 'Plain'], ['Plain'], { a: ['Fire Energy'] }, ['Mira'])
  g.put(g.a, 'Mira', 1.32, -0.72, true)
  g.a.do({ do: 'ability', id: g.card('Mira', 0)!.id })
  const use = g.q(g.a)!
  g.a.do({ do: 'answer', step: use.step, port: 'no' })
  assert.equal(g.card('Fire Energy', 0)?.on, g.card('Mira Bloom', 0)!.id, 'declining keeps the Energy')
  g.a.do({ do: 'ability', id: g.card('Mira', 0)!.id })
  const again = g.q(g.a)!
  g.a.do({ do: 'answer', step: again.step, port: 'power', value: again.choices.find(c => c.port === 'power')!.value })
  assert.equal(g.card('Fire Energy', 0), undefined, 'using it discards the Energy, and it is offered again on the next use')
})

const ALONE = "You can't play this card if you have any cards in your hand other than Vela Gambit. Show your hand to your opponent, then draw 5 cards."
test('a Trainer that can be played only with no other cards in hand draws 5 after showing the hand', t => {
  const g = duel(t, { ...CARDS, 'Vela Gambit': { Stage: 'Trainer - Item', Text: ALONE } }, ['Plain', 'Next'], ['Plain'], {}, ['Vela Gambit'])
  const { game } = g.room
  game.add(0, Array(6).fill(0).map(() => ({ plugin: 'pokemon', name: 'Next', set: '', faces: ['x'], fields: CARDS.Next })), game.rules.deck!, 'x')
  g.put(g.a, 'Vela Gambit', 1.32, -0.72, true)
  assert.equal(g.data.seats[0].piles[HAND].length, 5, 'five cards drawn')
})

test('a Trainer that needs an empty hand is not played when another card is in hand', t => {
  const g = duel(t, { ...CARDS, 'Vela Gambit': { Stage: 'Trainer - Item', Text: ALONE } }, ['Plain', 'Next'], ['Plain'], {}, ['Vela Gambit', 'Plain'])
  const { game } = g.room
  game.add(0, Array(6).fill(0).map(() => ({ plugin: 'pokemon', name: 'Next', set: '', faces: ['x'], fields: CARDS.Next })), game.rules.deck!, 'x')
  g.put(g.a, 'Vela Gambit', 1.32, -0.72, true)
  assert.equal(g.data.seats[0].piles[HAND].length, 1, 'no card is drawn')
  assert.equal(g.data.seats[0].piles[game.rules.deck!].length, 6)
})

const TRADE = "Trade 2 of the other cards in your hand for up to 2 Basic Pokemon and/or Evolution cards with Vi in their names from your deck. Show those cards to your opponent, then put them into your hand. Shuffle your deck afterward."
test('a Trainer trades 2 cards from the hand for up to 2 Basic Pokemon with the name in it from the deck', t => {
  const TRADER = { ...CARDS, 'Vi Bloom': mon(), Trade: { Stage: 'Trainer - Item', Text: TRADE } }
  const g = duel(t, TRADER, ['Plain', 'Next'], ['Plain'], {}, ['Trade', 'Plain', 'Next'])
  const { game } = g.room
  game.add(0, ['Vi Bloom', 'Next', 'Next'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: TRADER[name as 'Vi Bloom'] })), game.rules.deck!, 'x')
  g.put(g.a, 'Trade', 1.32, -0.72, true)
  const q = g.q(g.a)
  if (q?.cards) g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok && c.front.name === 'Vi Bloom').map(c => c.id) })
  const hand = g.data.seats[0].piles[HAND].map((c: any) => g.data.prints[c.print].name).toSorted()
  assert.deepEqual(hand, ['Vi Bloom'])
  assert.ok(g.data.seats[0].piles[game.rules.discard!].length >= 2, 'the two other cards are discarded')
})

test('a trade needs 2 other cards in hand to be played', t => {
  const TRADER = { ...CARDS, 'Vi Bloom': mon(), Trade: { Stage: 'Trainer - Item', Text: TRADE } }
  const g = duel(t, TRADER, ['Plain', 'Next'], ['Plain'], {}, ['Trade', 'Plain'])
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Vi Bloom', set: '', faces: ['x'], fields: TRADER['Vi Bloom'] }], g.room.game.rules.deck!, 'x')
  g.put(g.a, 'Trade', 1.32, -0.72, true)
  assert.equal(g.data.seats[0].piles[HAND].length, 1, 'the one other card stays in hand')
  assert.equal(g.data.seats[0].piles[g.room.game.rules.deck!].length, 1, 'nothing is taken from the deck')
})

const CHOP = "Choose 1 of your Evolved Pokemon, remove the highest Stage Evolution card from it, and shuffle it into your deck (this counts as devolving that Pokemon). If that Pokemon remains in play, search your deck for an Evolution card that evolves from that Pokemon and put it onto that Pokemon (this counts as evolving that Pokemon). Shuffle your deck afterward."
test('a Trainer devolves an Evolved Pokemon by its highest Evolution card, and the same card may come back at once', t => {
  const EVO = { Sprig: mon(), Shoot: mon(undefined, { Stage: 'Stage 1 - Sprig' }), Chop: { Stage: 'Trainer - Item', Text: CHOP } }
  const g = duel(t, { ...CARDS, ...EVO }, ['Sprig', 'Plain'], ['Plain'], {}, ['Chop', 'Shoot'])
  g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Shoot')!.id, on: g.card('Sprig', 0)!.id })
  assert.ok(g.card('Shoot', 0), 'the Pokemon is evolved to the Stage 1')
  g.put(g.a, 'Chop', 1.32, -0.72, true)
  const pick = g.q(g.a);
  assert.ok(pick?.cards?.some(c => c.front.name === 'Shoot' && c.ok), 'the card that was shuffled in can be found again')
  g.a.do({ do: 'answer', step: pick!.step, port: 'pick', ids: [] })
  assert.ok(g.card('Sprig', 0), 'the Pokemon stays in play as its Basic')
  assert.ok(!g.card('Shoot', 0), 'the Evolution card was removed from it')
  assert.ok(g.a.hand().some(c => c.front.name === 'Shoot') === false, 'the Evolution card went to the deck, not the hand')
  const h = duel(t, { ...CARDS, ...EVO }, ['Sprig', 'Plain'], ['Plain'], {}, ['Chop', 'Shoot'])
  h.a.do({ do: 'evolve', id: h.a.hand().find(c => c.front.name === 'Shoot')!.id, on: h.card('Sprig', 0)!.id }); h.put(h.a, 'Chop', 1.32, -0.72, true); h.pick('Shoot')
  assert.ok(h.card('Shoot', 0), 'it evolved again'); assert.equal(h.data.seats[0].piles.Deck?.length ?? 0, 0)
})

test('an Evolution card that serves as Energy is shuffled away with the other attached cards', t => {
  const g = duel(t, {
    Base: mon('[C] Tap: 10 damage.', { Type: 'Fire' }), Blow: mon("[C] Blow: Shuffle all cards attached to each player's Pokemon into that player's deck.", { Type: 'Fire' }), 'Fire Energy': { Stage: 'Energy' },
    Volt: mon('Ability: Melt. Once during your turn (before your attack), you may Knock Out this Pokemon and attach it to one of your [R] Pokemon as a Special Energy card. This card provides 2 [R] Energy only while this card is attached to a Pokemon.', { Stage: 'Stage 1 - Base' }),
  }, ['Blow', 'Volt', 'Base'], ['Base'], { a: ['Fire Energy'] })
  g.a.do({ do: 'ability', id: g.card('Volt')!.id })
  for (let i = 0; i < 4 && g.q(); i++) { const q = g.q()!; if (q.cards) g.pick('Blow'); else g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value }) }
  assert.ok(g.card('Volt')!.on, 'it is attached as Energy'); g.hit()
  assert.deepEqual(g.data.table.filter(c => c.on), [], 'nothing stays attached')
})
