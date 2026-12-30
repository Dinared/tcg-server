import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '60' }),
  'Fire Energy': { Stage: 'Energy' },
  Stump: { Stage: 'Trainer - Stadium', Text: "Each player can't have more than 3 Benched Pokemon." },
  Rule: { Stage: 'Trainer - Stadium', Text: 'At any time between turns, each player puts 1 damage counter on his or her Pokemon-ex with maximum HP of at least 100.' },
  Coins: item('Flip 2 coins. For each heads, search your deck for a Basic Pokemon card other than a Baby Pokemon card, show it to your opponent, and put it into your hand. Shuffle your deck afterward.'),
  Baby: { Stage: 'Baby', HP: '60', Type: 'Fire', Text: '[C] Tap: 10 damage.' },
  Big: { Stage: 'Basic (ex)', HP: '200', Type: 'Fire', Text: '[C] Tap: 10 damage.' }, Large: { Stage: 'Basic (ex)', HP: '200', Type: 'Fire', Text: '[C] Tap: 10 damage.' },
}
const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, {}, hand), { game } = g.room, { rules } = game
  const deck = (names: string[], zone = rules.deck!) => game.add(0, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const answer = (port: string, value?: number) => { const q = g.q(); if (q) g.a.do({ do: 'answer', step: q.step, port, ...(value === undefined ? {} : { value }) }) }
  return { ...g, rules, deck, answer }
}

test('a search skips a Baby Pokemon when a Basic Pokemon is wanted', t => {
  const g = match(t, ['Plain'], ['Next'], ['Coins'])
  g.room.game.coin = () => true
  g.deck(['Weak', 'Baby'])
  g.put(g.a, 'Coins', 1.32, -0.72, true)
  const q = g.q()
  assert.ok(q?.cards, 'the player picks the Basic Pokemon')
  const offered = q.cards.filter(c => c.ok).map(c => c.front.name)
  assert.deepEqual(offered, ['Weak'])
})

test('between turns, each player puts a counter on their Pokemon-ex with maximum HP of at least 100', t => {
  const g = match(t, ['Big', 'Plain'], ['Large', 'Plain'], ['Rule'])
  g.put(g.a, 'Rule', 1.32, -0.72, true)
  g.a.do({ do: 'turnto', by: 1 })
  assert.equal(g.harm('Big', 0), 10)
  assert.equal(g.harm('Large', 1), 10)
  assert.equal(g.harm('Plain', 0), 0)
})

test('a Stadium that limits the Bench to 3 makes the player who played it discard first', t => {
  const g = match(t, ['Plain', 'Next', 'Next', 'Next', 'Next'], ['Plain', 'Next', 'Next', 'Next', 'Next'], ['Stump'])
  g.put(g.a, 'Stump', 1.32, -0.72, true)
  assert.ok(g.q(g.a), 'the player who played the Stadium discards first')
  assert.ok(!g.q(g.b))
})
