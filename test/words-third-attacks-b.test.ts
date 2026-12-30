import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), 'Fire Energy': { Stage: 'Energy' }, Filler: mon(),
  Choice: mon('[C] Selickt: Your opponent chooses to discard the top 3 cards of their deck or to discard 3 cards from their hand.'),
  Wing: mon('[C] Mysterious Wing: Your opponent may choose a Baby Pokemon, Basic Pokemon, or Evolution card from his or her discard pile and put it into his or her hand. Either way, you may do the same.'),
  Fish: mon('[C] Fish Out: Your opponent may choose up to 3 Baby Pokemon, Basic Pokemon, and/or Evolution cards from his or her discard pile and shuffle them into his or her deck. Either way, you may do the same.'),
  Sync: mon('[C] Sync: If this Pokemon and the Defending Pokemon have the same amount of Energy attached to them, pick any 1 card from your deck and put it into your hand. Shuffle your deck afterward.'),
}

test('a card found in the discard pile can be shown and then put into the hand', () => {
  const [line] = readPokemon({ name: 'Finder', hp: '60', text: '[C] Find: Search your discard pile for a Basic Pokemon, show it to your opponent, and then put it into your hand.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [{ do: 'take', take: [{ n: 1, of: [{ is: 'pokemon', stage: 'basic' }] }], from: { zone: 'discard', who: 'you' }, reveal: true, to: { zone: 'hand', who: 'you' } }])
})

test('two Pokemon types joined by or, with a Pokemon excluded by name', () => {
  const [line] = readPokemon({ name: 'Seeker', hp: '60', text: '[C] Seek: Search your deck for a [W] or [F] Pokemon (excluding Pokemon-ex), show it to your opponent, and put it into your hand. Shuffle your deck afterward.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [
    { do: 'take', take: [{ n: 1, of: [{ is: 'pokemon', type: 'W', but: [{ is: 'pokemon', tag: 'ex' }] }, { is: 'pokemon', type: 'F', but: [{ is: 'pokemon', tag: 'ex' }] }] }], from: { zone: 'deck', who: 'you' }, reveal: true, to: { zone: 'hand', who: 'you' } },
    { do: 'shuffle', who: 'you' },
  ])
})

test('each Pokemon with the card\'s own name in play may search for an Energy and attach it to that one, then shuffle', () => {
  const [line] = readPokemon({ name: 'Sparky', hp: '60', text: '[L] Static: For each Sparky in play, you may search your deck for a [L] Energy card and attach it to this Pokemon. Shuffle your deck afterward.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [
    { do: 'each', on: { side: 'both', pick: 'all', only: 'namesakes' }, steps: [{ do: 'may', steps: [{ do: 'take', take: [{ n: 1, of: [{ is: 'energy', type: 'L' }] }], from: { zone: 'deck', who: 'you' }, to: { who: 'this' } }] }] },
    { do: 'shuffle', who: 'you' },
  ])
  assert.equal(readPokemon({ name: 'Sparky', hp: '60', text: '[L] Static: For each Sparky in play, you may search your deck for a [L] Energy card and attach it to Other. Shuffle your deck afterward.' })[0].kind, 'manual')
})

test('discarding Energy in order to draw is a cost, and the draw follows it', () => {
  const [line] = readPokemon({ name: 'Eye', hp: '60', text: '[C] Third Eye: Discard 1 Energy card attached to this Pokemon in order to draw up to 3 cards.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [{ do: 'strip', take: [{ n: 1, of: [{ is: 'energy' }] }], from: { who: 'this' }, cost: true }, { do: 'draw some', n: 3 }])
})

test('the opponent chooses which of two discards happens', () => {
  const [line] = readPokemon({ name: 'Choice', hp: '60', text: '[C] Choice: Your opponent chooses to discard the top 3 cards of their deck or to discard 3 cards from their hand.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [{ do: 'by', who: 'opponent', steps: [{ do: 'choose', n: 1, of: [[{ do: 'mill', n: 3, who: 'them' }], [{ do: 'discard', take: [{ n: 3, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'them' } }]] }] }])
})

test('the opponent may take a card from the discard pile, and then you may do the same', () => {
  const [line] = readPokemon({ name: 'Wing', hp: '60', text: '[C] Wing: Your opponent may choose a Baby Pokemon, Basic Pokemon, or Evolution card from his or her discard pile and put it into his or her hand. Either way, you may do the same.' })
  assert.equal(line.kind, 'attack')
  const take = (who: 'them' | 'you') => ({ do: 'take', take: [{ n: 1, of: [{ is: 'pokemon', stage: 'basic' }, { is: 'pokemon', stage: 'evolution' }] }], from: { zone: 'discard', who }, to: { zone: 'hand', who } })
  assert.deepEqual(line.steps, [{ do: 'by', who: 'opponent', steps: [{ do: 'may', steps: [take('them')] }] }, { do: 'may', steps: [take('you')] }])
})

test('the same amount of Energy as the Defending Pokemon lets you pick a card from the deck', t => {
  const g = match(t, cards, ['Sync'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  for (const seat of [0, 1]) g.room.game.add(seat, Array.from({ length: 3 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')
  const before = g.a.hand().filter(c => c.front.name === 'Filler').length
  g.hit()
  g.pick('Filler')
  assert.equal(g.a.hand().filter(c => c.front.name === 'Filler').length - before, 1)
})

test('with a different amount of Energy there is nothing to pick', t => {
  const g = match(t, cards, ['Sync'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy', 'Fire Energy'] })
  for (const seat of [0, 1]) g.room.game.add(seat, Array.from({ length: 3 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')
  g.hit()
  assert.equal(g.q(), undefined)
})

const attachedTo = (g: ReturnType<typeof match>, name: string, seat: number) => {
  const target = g.card(name, seat)!
  return g.data.table.filter(c => c.on === target.id && c.holder === seat && g.room.game.data.prints[c.print].name === 'Lightning Energy').length
}

test('a namesake on each side: every Pokemon with the name may search, and all the Energy goes to the attacker', t => {
  const sparks = { Mareep: mon('[L] Static: For each Mareep in play, you may search your deck for a [L] Energy card and attach it to this Pokemon. Shuffle your deck afterward.', { Type: 'Lightning' }), 'Lightning Energy': { Stage: 'Energy', Type: 'Lightning' } }
  const g = match(t, { ...cards, ...sparks }, ['Mareep', 'Mareep'], ['Mareep', 'Plain'], {})
  for (let i = 0; i < 3; i++) g.room.game.add(0, [{ plugin: 'pokemon', name: 'Lightning Energy', set: '', faces: ['x'], fields: sparks['Lightning Energy'] }], g.room.game.rules.deck!, 'x')
  g.hit()
  for (let i = 0; i < 12 && g.q(); i++) {
    const q = g.q()!
    if (q.choices?.some(c => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: 'yes' })
    else g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok && c.front.name === 'Lightning Energy').slice(0, 1).map(c => c.id) })
  }
  assert.equal(attachedTo(g, 'Mareep', 0), 3, 'each of the three Mareep in play searched, so all three Energy are on the attacker')
  assert.equal(attachedTo(g, 'Mareep', 1), 0, 'none on the opponent Mareep')
})

const filler = (seat: number, zone: string, n: number, game: ReturnType<typeof match>['room']['game']) => game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), zone, 'x')

test('the opponent chooses to discard the top 3 cards of their deck, and you are not asked', t => {
  const g = match(t, cards, ['Choice'], ['Plain'], { a: ['Fire Energy'] })
  filler(1, g.room.game.rules.deck!, 5, g.room.game)
  const deck = () => g.data.seats[1].piles[g.room.game.rules.deck!].length
  g.hit()
  const q = g.q(g.b)
  assert.ok(q, 'the opponent is asked')
  assert.ok(!g.q(), 'the attacker is not asked')
  const before = deck()
  const c = q.choices[0]
  g.b.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  assert.ok(before - deck() >= 3, 'three cards come off the top of their deck')
  assert.equal(g.data.seats[1].piles[g.room.game.rules.discard!].length, 3, 'and they go to the discard pile')
})

test('the opponent may take a Pokemon from their discard pile, and then you may do the same even when they say no', t => {
  const g = match(t, cards, ['Wing'], ['Plain'], { a: ['Fire Energy'] })
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: cards.Plain }], g.room.game.rules.discard!, 'x')
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler }], g.room.game.rules.discard!, 'x')
  g.hit()
  const first = g.q(g.b)!
  assert.ok(first, 'the opponent is asked first')
  g.b.do({ do: 'answer', step: first.step, port: 'pick', ids: [] })
  const second = g.q()!
  assert.ok(second, 'then you are asked')
  g.pick('Filler')
  assert.ok(g.a.hand().some(c => c.front.name === 'Filler'))
})

test('the opponent may shuffle up to 3 Pokemon from their discard into their deck, and then you may do the same', t => {
  const g = match(t, cards, ['Fish'], ['Plain'], { a: ['Fire Energy'] })
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler }], g.room.game.rules.discard!, 'x')
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: cards.Plain }], g.room.game.rules.discard!, 'x')
  const deckA = () => g.data.seats[0].piles[g.room.game.rules.deck!].length
  const before = deckA()
  g.hit()
  const first = g.q(g.b)!
  assert.ok(first, 'the opponent is asked first')
  g.b.do({ do: 'answer', step: first.step, port: 'pick', ids: [] })
  g.pick('Filler')
  assert.equal(deckA() - before, 1)
})
