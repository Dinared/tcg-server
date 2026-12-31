import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Thumper: mon('[C] Whack: 60 damage.'), Tapper: mon('[C] Whack: 50 damage.'),
  Scrammer: mon("Pokemon Power: Scram. If Scrammer ever has exactly 10 HP left, shuffle it and all cards attached to it into your deck. This power stops working while Scrammer is Asleep, Confused, or Paralyzed. | [F][F][F] Thrash: 60 damage.", { HP: '70', Type: 'Fighting' }),
}
const match = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => duel(t, CARDS, anns, bobs, on, hand)
const answer = (v: { do: (c: { do: 'answer'; step: number; port: string; value?: number; ids?: string[] }) => void }, q: { step: number; choices: { port: string; value?: number }[] }) => {
  const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}
const rest = (g: ReturnType<typeof duel>) => { for (let i = 0; i < 10 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b; answer(v, g.q(v)!) } }

test('a Pokemon that ever has exactly 10 HP left shuffles itself and what is attached into its deck', t => {
  const g = match(t, ['Thumper'], ['Scrammer'], { a: ['Fire Energy'], b: ['Fire Energy'] }), { rules } = g.room.game
  const deck = g.data.seats[1].piles[rules.deck], discard = g.data.seats[1].piles[rules.discard!]
  const name = (c: { print: number }) => g.data.prints[c.print].name
  g.hit(); rest(g)
  assert.ok(!g.card('Scrammer', 1), 'the Pokemon leaves the table')
  assert.ok(deck.some(c => name(c) === 'Scrammer'), 'it is in its deck')
  assert.ok(deck.some(c => name(c) === 'Fire Energy'), 'what was attached goes along into the deck')
  assert.ok(!discard.some(c => name(c) === 'Scrammer' || name(c) === 'Fire Energy'), 'neither goes to the discard pile')
})

test('the power does nothing at 20 HP left', t => {
  const g = match(t, ['Tapper'], ['Scrammer'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.hit(); rest(g)
  assert.equal(g.harm('Scrammer', 1), 50, 'the attack left 50 damage')
  assert.ok(g.card('Scrammer', 1), 'it is still there at 20 HP left')
})

test('the power stops working while Asleep, Confused, or Paralyzed', t => {
  for (const turned of [3, 2, 1]) {
    const g = match(t, ['Thumper'], ['Scrammer'], { a: ['Fire Energy'], b: ['Fire Energy'] })
    g.card('Scrammer', 1)!.turn = turned
    g.hit(); rest(g)
    assert.equal(g.harm('Scrammer', 1), 60, 'the attack left 10 HP')
    assert.ok(g.card('Scrammer', 1), `still there while turned (${turned})`)
  }
})
