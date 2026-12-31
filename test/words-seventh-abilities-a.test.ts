import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), 'Fire Energy': { Stage: 'Energy' },
  Striker: mon('[C] Smash: 120 damage.'), Helper: mon(),
  Phoenix: mon("Pokemon Power: Homeward. When Phoenix is Knocked Out, you may return it to your hand after discarding it. This power can't be used if Phoenix is Asleep, Confused, or Paralyzed when it is Knocked Out."),
  Time: mon("Poke-Power: Time Travel. If this Pokemon would be Knocked Out by damage from an opponent's attack, you may flip a coin. If heads, this Pokemon is not Knocked Out, discard all cards attached to this Pokemon, and put this Pokemon on the bottom of your deck. | [C] Tap: 10 damage."),
  Root: mon(undefined, { Type: 'Fire' }), Sprout: mon(undefined, { Type: 'Grass' }), Ember: mon(),
  Grove: mon("Poke-Power: Bloom. Once during your turn (before your attack), when you play Grove from your hand to evolve 1 of your Pokemon, you may choose as many of your [G] Pokemon in play as you like. For each [G] Pokemon you choose, search your deck for an Evolution card that evolves from that Pokemon and evolve it. Shuffle your deck afterward. | [C] Tap: 50 damage.", { Stage: 'Stage 1 - Root', Type: 'Grass' }),
  SproutEvo: mon(undefined, { Stage: 'Stage 1 - Sprout', Type: 'Grass' }), GroveEvo: mon(undefined, { Stage: 'Stage 2 - Grove', Type: 'Grass' }), EmberEvo: mon(undefined, { Stage: 'Stage 1 - Ember' }),
  Pip: mon("Pokemon Power: Caller. This power can only be used when a Pokemon evolves. Search your deck for a card that evolves from Pip and attach it to Pip. This counts as evolving Pip. Shuffle your deck afterward. This power can't be used if Pip is Asleep, Confused, or Paralyzed. | [C] Nudge: 10 damage."),
  Piplume: mon(undefined, { Stage: 'Stage 1 - Pip' }), Other: mon(), OtherEvo: mon(undefined, { Stage: 'Stage 1 - Other' }),
}
type G = ReturnType<typeof match>
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const view = (seat: number): Viewer => (seat === 0 ? g.a : g.b)
  const piles = (seat: number) => g.data.seats[seat].piles
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const held = (n: string, seat = 0) => piles(seat)[HAND].find(c => game.data.prints[c.print].name === n)!.id
  const evolve = (from: string, to: string, seat = 0) => { const c = g.card(from, seat)!; delete (c as unknown as { since?: number }).since; view(seat).do({ do: 'evolve', id: held(to, seat), on: c.id }) }
  const names = (seat: number, zone: string) => piles(seat)[zone].map(c => game.data.prints[c.print].name)
  const bench = (name: string) => view(0).do({ do: 'place', moves: [{ id: held(name), ...toTable(seats(2)[0], BENCH[0], BENCH[1]) }], up: true })
  const prize = (seat: number, n = 1) => game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Prizes', 'x')
  return { ...g, game, rules, view, piles, give, held, evolve, names, bench, prize }
}
/** Ann's turn passes to Bob, whose Active then attacks Ann's Active. */
const bobTurn = (g: G) => { g.a.do({ do: 'turnto', by: 1 }) }
const bobAttack = (g: G, name = 'Smash') => {
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const q = g.q(g.b); if (q?.choices?.some(c => c.port === 'attack')) {
    const c = q.choices.find(c => c.label.startsWith(name))!; g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
}
const bobSwing = (g: G, name = 'Smash') => { bobTurn(g); bobAttack(g, name) }
/** Answers the question of a player that offers these ports, and returns the question that was asked. */
const answerPort = (g: G, seat: number, port: string) => {
  const v = g.view(seat), q = g.q(v)!
  const c = q.choices!.find(c => c.port === port)!
  v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  return q
}
/** Picks the cards with these names among the ones offered. */
const answerPick = (g: G, seat: number, wanted: string[], cands = 'ok') => {
  const v = g.view(seat), q = g.q(v)!
  const picked = wanted.map(n => q.cards!.find(c => c.front.name === n && (cands === 'ok' ? c.ok : true))!.id)
  v.do({ do: 'answer', step: q.step, port: 'pick', ids: picked })
  return q
}

test('a Pokemon that is Knocked Out may go back to its hand after being discarded, and a Prize card is still taken', t => {
  const g = match(t, ['Phoenix', 'Helper'], ['Striker'], { b: ['Fire Energy'] })
  g.prize(1); const prizes = g.piles(1).Prizes.length
  bobSwing(g)
  const q = g.q(g.a); assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the owner is asked whether to use the power')
  answerPort(g, 0, 'yes')
  assert.ok(g.a.hand().some(h => h.front.name === 'Phoenix'), 'the card is back in the hand')
  assert.ok(!g.names(0, g.rules.discard!).includes('Phoenix'), 'it is not in the discard pile')
  assert.equal(g.piles(1).Prizes.length, prizes - 1, 'the opponent still takes a Prize card')
  assert.ok(g.card('Helper'), 'the other Pokemon is still there')
})

test('declining the power lets the Knock Out happen as usual', t => {
  const g = match(t, ['Phoenix', 'Helper'], ['Striker'], { b: ['Fire Energy'] })
  g.prize(1); const prizes = g.piles(1).Prizes.length
  bobSwing(g)
  answerPort(g, 0, 'no')
  if (g.q(g.a)) answerPort(g, 0, 'out')
  assert.ok(!g.a.hand().some(h => h.front.name === 'Phoenix'), 'not in the hand')
  assert.ok(g.names(0, g.rules.discard!).includes('Phoenix'), 'it is in the discard pile')
  assert.equal(g.piles(1).Prizes.length, prizes - 1, 'the opponent takes a Prize card')
})

test('the power is not offered when the Pokemon is Asleep, Confused, or Paralyzed as it is Knocked Out', t => {
  const g = match(t, ['Phoenix', 'Helper'], ['Striker'], { b: ['Fire Energy'] })
  bobTurn(g); g.card('Phoenix')!.turn = 3
  bobAttack(g)
  assert.ok(!g.q(g.a)?.choices?.some(c => c.port === 'yes'), 'the owner is not asked')
  if (g.q(g.a)) answerPort(g, 0, 'out')
  assert.ok(g.names(0, g.rules.discard!).includes('Phoenix'), 'it is discarded')
})

test('a coin at a Knock Out discards the cards attached to this Pokemon and puts it on the bottom of the deck with no Prize card', t => {
  const g = match(t, ['Time', 'Helper'], ['Striker'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.prize(1); const prizes = g.piles(1).Prizes.length
  g.give(['Plain', 'Plain']); g.game.coin = () => true
  bobSwing(g)
  const q = g.q(g.a); assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the owner is asked before the Knock Out question')
  answerPort(g, 0, 'yes')
  assert.ok(!g.q(g.a) && !g.q(g.b), 'the usual Knock Out question is not asked')
  assert.equal(g.card('Time'), undefined, 'it is not in play')
  assert.equal(g.names(0, g.rules.deck!)[0], 'Time', 'it is on the bottom of the deck')
  assert.ok(g.names(0, g.rules.discard!).includes('Fire Energy'), 'the card attached to it is discarded, not kept on it')
  assert.ok(!g.names(0, g.rules.deck!).includes('Fire Energy'), 'the attached card does not go to the deck with it')
  assert.equal(g.piles(1).Prizes.length, prizes, 'the opponent takes no Prize card')
})

test('declining the coin at a Knock Out lets the Knock Out happen as usual', t => {
  const g = match(t, ['Time', 'Helper'], ['Striker'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.prize(1); const prizes = g.piles(1).Prizes.length
  bobSwing(g)
  answerPort(g, 0, 'no')
  if (g.q(g.a)) answerPort(g, 0, 'out')
  assert.ok(g.names(0, g.rules.discard!).includes('Time'), 'it is in the discard pile')
  assert.equal(g.piles(1).Prizes.length, prizes - 1, 'the opponent takes a Prize card')
})

test('playing the evolved Grass Pokemon may evolve other Grass Pokemon in play from the deck, but not the others', t => {
  const g = match(t, ['Root', 'Sprout'], ['Plain'], {}, ['Grove', 'Ember'])
  g.bench('Ember'); assert.ok(g.card('Ember'), 'Ember is on the Bench')
  g.give(['SproutEvo', 'GroveEvo', 'EmberEvo'])
  g.evolve('Root', 'Grove')
  answerPort(g, 0, 'yes')
  const pick = g.q(g.a)!; assert.ok(pick.cards?.length, 'it asks which Pokemon to evolve')
  assert.deepEqual(pick.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['Grove', 'Sprout'], 'only your [G] Pokemon are offered')
  answerPick(g, 0, ['Sprout'])
  answerPick(g, 0, ['SproutEvo'])
  assert.ok(g.card('SproutEvo'), 'Sprout evolved from the deck')
  assert.ok(g.card('Grove'), 'Grove itself was not chosen')
  assert.equal(g.card('EmberEvo'), undefined, 'a Pokemon that is not [G] is not evolved')
  assert.ok(g.names(0, g.rules.deck!).includes('EmberEvo'), 'the other Evolution cards are still in the deck')
})

test('declining the power leaves the Grass Pokemon as they are', t => {
  const g = match(t, ['Root', 'Sprout'], ['Plain'], {}, ['Grove'])
  g.give(['SproutEvo'])
  g.evolve('Root', 'Grove')
  answerPort(g, 0, 'no')
  assert.equal(g.card('SproutEvo'), undefined, 'nothing was evolved')
  assert.ok(g.card('Grove'), 'Grove stays in play')
  assert.ok(g.names(0, g.rules.deck!).includes('SproutEvo'), 'the deck is unchanged')
})

test('the Grass Pokemon may evolve itself as well, and any number of the ones that fit', t => {
  const g = match(t, ['Root', 'Sprout'], ['Plain'], {}, ['Grove'])
  g.give(['SproutEvo', 'GroveEvo'])
  g.evolve('Root', 'Grove')
  answerPort(g, 0, 'yes')
  answerPick(g, 0, ['Grove', 'Sprout'])
  for (let k = 0; k < 2; k++) {
    const q = g.q(g.a)!, ok = q.cards!.filter(c => c.ok)
    assert.equal(ok.length, 1, 'each Pokémon is offered the one Evolution card that fits')
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [ok[0].id] })
  }
  assert.ok(g.card('GroveEvo'), 'Grove evolved')
  assert.ok(g.card('SproutEvo'), 'Sprout evolved too')
})

test('when another Pokemon evolves, the watch power may evolve this one from the deck', t => {
  const g = match(t, ['Other', 'Pip'], ['Plain'], {}, ['OtherEvo'])
  g.give(['Piplume'])
  g.evolve('Other', 'OtherEvo')
  const q = g.q(g.a); assert.ok(q?.choices?.some(c => c.port === 'yes'), 'its owner is asked')
  assert.ok(!g.q(g.b), 'the other player is not asked')
  answerPort(g, 0, 'yes')
  answerPick(g, 0, ['Piplume'])
  assert.ok(g.card('Piplume'), 'Pip evolved from the deck')
})

test('declining the watch power leaves this Pokemon as it is', t => {
  const g = match(t, ['Other', 'Pip'], ['Plain'], {}, ['OtherEvo'])
  g.give(['Piplume'])
  g.evolve('Other', 'OtherEvo')
  answerPort(g, 0, 'no')
  assert.equal(g.card('Piplume'), undefined)
  assert.ok(g.card('Pip'))
  assert.ok(g.names(0, g.rules.deck!).includes('Piplume'))
})

test('the watch power is not used while this Pokemon is Asleep', t => {
  const g = match(t, ['Other', 'Pip'], ['Plain'], {}, ['OtherEvo'])
  g.give(['Piplume']); g.card('Pip')!.turn = 3
  g.evolve('Other', 'OtherEvo')
  assert.ok(!g.q(g.a), 'its owner is not asked')
  assert.equal(g.card('Piplume'), undefined)
})

test('the watch power is also used when the opponent evolves a Pokemon, and its owner is asked', t => {
  const g = match(t, ['Pip', 'Helper'], ['Other'])
  g.give(['Piplume']); g.give(['OtherEvo'], 1, HAND)
  g.a.do({ do: 'turnto', by: 1 })
  const c = g.card('Other', 1)!; delete (c as unknown as { since?: number }).since
  g.b.do({ do: 'evolve', id: g.held('OtherEvo', 1), on: c.id })
  const q = g.q(g.a); assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the owner of Pip is asked during the opponent turn')
  assert.ok(!g.q(g.b), 'the player who evolved is not asked')
  answerPort(g, 0, 'yes')
  answerPick(g, 0, ['Piplume'])
  assert.ok(g.card('Piplume'), 'Pip evolved from the deck')
})
