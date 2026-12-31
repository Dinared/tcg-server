import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Foe: mon(), FoeNext: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Striker: mon('[C] Smash: 30 damage. The Defending Pokemon is now Confused. Flip a coin. If heads, discard an Energy card attached to the Defending Pokemon.', { Type: 'Water' }),
  Other: stadium("Once during each player's turn, that player may draw a card."),
  Ring: stadium("Prevent all effects of an attack, including damage done by either player's Active Pokemon. If an Active Pokemon uses an attack, that attack ends, and discard this card."),
  KogaMon: mon('[C] Tap: 30 damage.'),
  KogaThing: tool('Attach KogaThing to your Active Pokemon with Koga in its name. If this Pokemon goes to your Bench, discard this card. When your opponent attacks, you may switch this Pokemon with 1 of your Benched Pokemon (Before damage or other effects of attacks).'),
  KogaBuddy: mon('[C] Tap: 30 damage.'),
}
const game = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { room } = g, { data } = room.game, discard = room.game.rules.discard!
  const ground = () => (data.shared['*Stadium'] ?? []).map((c: { print: number }) => data.prints[c.print].name)
  const pile = (seat: number, zone = discard) => data.seats[seat].piles[zone].map((c: { print: number }) => data.prints[c.print].name)
  return { ...g, data, discard, ground, pile }
}
const attack = (g: ReturnType<typeof game>, v = g.a, label = 'Smash') => {
  v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v)
  if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}

test('a Stadium that ends an attack discards itself when any Active Pokemon attacks, and nothing of the attack happens', t => {
  const g = game(t, ['Striker'], ['Foe'], { a: ['Water Energy'], b: ['Fire Energy'] }, ['Ring'])
  g.lay('Ring'); assert.deepEqual(g.ground(), ['Ring'])
  attack(g, g.a)
  for (let i = 0; g.q(g.a) && i < 8; i++) g.answer(g.a)
  assert.equal(g.harm('Foe'), 0, 'no damage')
  assert.equal(g.card('Foe', 1)!.turn ?? 0, 0, 'no Special Condition')
  assert.ok(g.card('Fire Energy', 1), 'the Energy was not discarded')
  assert.deepEqual(g.ground(), [], 'the Stadium was discarded')
  assert.ok(g.pile(0).includes('Ring'), 'it went to its owner\'s discard pile')

  const h = game(t, ['Striker'], ['Foe'], { a: ['Water Energy'], b: ['Fire Energy'] }, ['Ring'])
  h.lay('Ring'); h.a.do({ do: 'turnto', by: 1 }); attack(h, h.b, 'Tap')
  for (let i = 0; h.q(h.b) && i < 8; i++) h.answer(h.b)
  assert.equal(h.harm('Striker', 0), 0, 'the other player\'s attack ends as well')
  assert.deepEqual(h.ground(), [])
  assert.ok(h.pile(0).includes('Ring'), 'still the discard pile of the card\'s owner')
})

test('the Stadium stays until an Active Pokemon uses an attack', t => {
  const g = game(t, ['Striker'], ['Foe'], { a: ['Water Energy'] }, ['Ring'])
  g.lay('Ring'); assert.deepEqual(g.ground(), ['Ring'])
  g.a.do({ do: 'turnto', by: 1 }); assert.deepEqual(g.ground(), ['Ring'], 'no attack yet')
  g.b.do({ do: 'turnto', by: 1 })
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  const q = g.q(g.a)!; const c = q.choices.find(c => c.port === 'attack')!; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  for (let i = 0; g.q(g.a) && i < 8; i++) g.answer(g.a)
  assert.deepEqual(g.ground(), [], 'it was discarded by the attack')
})
