import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Tiny: mon('[C] Nap: 10 damage.', { HP: '50' }),
  Friend: mon('[C] Nap: 10 damage.'),
  Blocker: mon('Ability: Vault Sign. Your opponent puts any Prize cards they would take in the Lost Zone instead of into their hand.'),
  Frail: mon('Ability: Vault Sign. Your opponent puts any Prize cards they would take in the Lost Zone instead of into their hand.', { HP: '50' }),
  Stone: tool('If the Pokemon this card is attached to is Knocked Out by damage from an attack from your opponent\'s Pokemon, that player discards any Prize cards they would take for that Knock Out instead of putting those cards into their hand.'),
  'Fire Energy': energy,
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
/** Ann attacks Bob. */
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }) => {
  const g = duel(t, CARDS, anns, bobs, on), { rules } = g.room.game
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
