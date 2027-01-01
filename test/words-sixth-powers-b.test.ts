import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Psy: mon('Ability: Mind Pulse. When you play M Psy from your hand to evolve this Pokemon, before it evolves, you may put 2 damage counters on your opponent\'s Active Pokemon and 3 damage counters on 1 of your opponent\'s Benched Pokemon.', { HP: '100' }),
  'M Psy': mon('[C] Surge: 10 damage.', { Stage: 'Stage 1 - Psy', HP: '150' }),
  'Plain Evo': mon(undefined, { Stage: 'Stage 1 - Psy', HP: '100' }),
  Bulk: mon('[C] Bash: 10 damage.', { HP: '200' }),
  Mush: mon('Ability: Mist Burst. Whenever you play a Pokemon that has the Spore attack from your hand during your turn, you may leave your opponent\'s Active Pokemon Asleep and Poisoned.'),
  Sporer: mon('[C] Spore: 10 damage.'), Sporer2: mon('[C] Spore: 10 damage.', { Stage: 'Stage 1 - Seedling' }), Seedling: mon('[C] Nap: 10 damage.'),
  Sprouter: mon('Ability: Fresh Start. When you play this Pokemon from your hand onto your Bench, you may draw 2 cards. | [C] Spore: 10 damage.'),
  Tiny: mon('[C] Nap: 10 damage.', { HP: '50' }),
  Friend: mon('[C] Nap: 10 damage.'),
  Blocker: mon('Ability: Vault Sign. Your opponent puts any Prize cards they would take in the Lost Zone instead of into their hand.'),
  Frail: mon('Ability: Vault Sign. Your opponent puts any Prize cards they would take in the Lost Zone instead of into their hand.', { HP: '50' }),
  Stone: tool('If the Pokemon this card is attached to is Knocked Out by damage from an attack from your opponent\'s Pokemon, that player discards any Prize cards they would take for that Knock Out instead of putting those cards into their hand.'),
  'Fire Energy': energy,
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
/** Ann attacks Bob. */
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { rules } = g.room.game
  if (!rules.zones.some(z => z.label === LOST)) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST })
  for (const seat of [0, 1]) g.data.seats[seat].piles[LOST] = []
  return g
}
const LOST = 'Lost Zone'
const piles = (g: ReturnType<typeof start>, seat: number) => g.data.seats[seat].piles
/** Ann has these Prize cards face down. */
const prized = (g: ReturnType<typeof start>) => g.room.game.add(0, ['Plain', 'Plain'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), 'Prizes', 'x')
const lost = (g: ReturnType<typeof start>) => piles(g, 0)[LOST].length

test('Prize cards for a Knock Out go to the Lost Zone while the Pokemon with the Lost Zone Ability is on the Bench', t => {
  const g = start(t, ['Plain'], ['Tiny', 'Blocker']); prized(g)
  const hand = piles(g, 0)[HAND].length, prizes = piles(g, 0).Prizes.length
  g.hit(); g.answer(g.b)
  assert.equal(lost(g), 1, 'the Prize card is in the Lost Zone')
  assert.equal(piles(g, 0)[HAND].length, hand, 'nothing went into the hand')
  assert.equal(piles(g, 0).Prizes.length, prizes - 1)
})

test('the Lost Zone Ability ends when its Pokemon is Knocked Out itself, so the Prize card goes to the hand', t => {
  const g = start(t, ['Plain'], ['Frail', 'Friend']); prized(g)
  const hand = piles(g, 0)[HAND].length
  g.hit(); g.answer(g.b)
  assert.equal(lost(g), 0)
  assert.equal(piles(g, 0)[HAND].length, hand + 1)
})

test('Prize cards for a Pokemon with the discard Tool that is Knocked Out by an attack are discarded, not taken', t => {
  const g = start(t, ['Plain'], ['Tiny', 'Friend'], { a: ['Fire Energy'], b: ['Fire Energy', 'Stone'] }); prized(g)
  const hand = piles(g, 0)[HAND].length, prizes = piles(g, 0).Prizes.length, discard = piles(g, 0).Discard.length
  g.hit(); g.answer(g.b)
  assert.equal(piles(g, 0)[HAND].length, hand, 'nothing went into the hand')
  assert.equal(lost(g), 0)
  assert.equal(piles(g, 0).Prizes.length, prizes - 1, 'the Prize card left the Prize cards')
  assert.equal(piles(g, 0).Discard.length, discard + 1, 'and went to the discard pile')
})

/** Ann plays a card from her hand onto her Pokemon to evolve it. */
const evolve = (g: ReturnType<typeof start>, name: string, onto: string) => { const c = g.a.hand().find(x => x.front.name === name); assert.ok(c, `${name} in hand`); g.a.do({ do: 'evolve', id: c.id, on: g.card(onto).id }) }

test('evolving the Pokemon with the ability by a named card puts the counters, as the player chooses', t => {
  const g = start(t, ['Psy'], ['Bulk', 'Plain'], FIRE, ['M Psy'])
  evolve(g, 'M Psy', 'Psy')
  g.answer(g.a)
  assert.equal(g.harm('Bulk', 1), 20, 'two counters on the Active Pokemon')
  assert.equal(g.harm('Plain', 1), 30, 'three counters on the chosen Benched Pokemon')
})

test('the player chooses which Benched Pokemon gets the three counters', t => {
  const g = start(t, ['Psy'], ['Bulk', 'Plain', 'Friend'], FIRE, ['M Psy'])
  evolve(g, 'M Psy', 'Psy'); g.answer(g.a); g.pick('Friend')
  assert.equal(g.harm('Friend', 1), 30); assert.equal(g.harm('Plain', 1), 0); assert.equal(g.harm('Bulk', 1), 20)
})

test('the counters are not put when the player says no', t => {
  const g = start(t, ['Psy'], ['Bulk', 'Plain'], FIRE, ['M Psy'])
  evolve(g, 'M Psy', 'Psy'); g.answer(g.a, 1)
  assert.equal(g.harm('Bulk', 1), 0); assert.equal(g.harm('Plain', 1), 0)
})

test('another card that evolves the Pokemon does not trigger the ability', t => {
  const g = start(t, ['Psy'], ['Bulk', 'Plain'], FIRE, ['Plain Evo'])
  evolve(g, 'Plain Evo', 'Psy')
  assert.ok(!g.q()); assert.equal(g.harm('Bulk', 1), 0)
})

test('a Pokemon with the Spore attack played from the hand to the Bench leaves the opponent Asleep and Poisoned, if the player says so', t => {
  const g = start(t, ['Plain', 'Mush'], ['Bulk'], FIRE, ['Sporer'])
  g.put(g.a, 'Sporer', -0.66, 0.58, true); g.answer(g.a)
  assert.equal(g.card('Bulk', 1)!.turn, 3, 'Asleep'); assert.ok(g.card('Bulk', 1)!.counters.blue, 'Poisoned')
})

test('the Spore Pokemon played from the hand does not leave the opponent Asleep when the player says no', t => {
  const g = start(t, ['Plain', 'Mush'], ['Bulk'], FIRE, ['Sporer'])
  g.put(g.a, 'Sporer', -0.66, 0.58, true); g.answer(g.a, 1)
  assert.ok(!g.card('Bulk', 1)!.turn)
})

test('a Pokemon with the Spore attack that evolves from the hand also counts as played', t => {
  const g = start(t, ['Seedling', 'Mush'], ['Bulk'], FIRE, ['Sporer2'])
  evolve(g, 'Sporer2', 'Seedling'); g.answer(g.a)
  assert.equal(g.card('Bulk', 1)!.turn, 3)
})

test('a Pokemon that is played still does what it says itself, before the one that watches it asks', t => {
  const g = start(t, ['Plain', 'Mush'], ['Bulk'], FIRE, ['Sprouter', 'Plain', 'Plain']); const deck = g.room.game.rules.deck
  g.a.do({ do: 'pile', ids: g.a.hand().filter(c => c.front.name === 'Plain').map(c => c.id), zone: deck, at: 'top' }); assert.equal(g.a.hand().length, 1)
  g.put(g.a, 'Sprouter', -0.66, 0.58, true); g.answer(g.a); assert.equal(g.a.hand().length, 2); g.answer(g.a); assert.equal(g.card('Bulk', 1)!.turn, 3)
})
