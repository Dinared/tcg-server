import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import type { ActionCue } from '../shared/messages.ts'
import { HAND } from '../shared/zones.ts'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const SEAT = seats(10)
const CARDS: Record<string, Record<string, string>> = {
  Alpha: { Stage: 'Trainer', Text: 'Draw a card.' }, Beta: { Stage: 'Basic (V)', Text: 'Beta text.' }, Gamma: { Stage: 'Basic (V)', Text: 'Gamma text.' },
}
/** Two players with the same ten cards in hand, and a spectator. */
function game(t: TestContext) {
  const g = table(t, 'magic', undefined, undefined, {}, CARDS), { room, all: [a, b], load, put } = g, eve = new Viewer(room, null), { data } = room.game
  for (const v of [a, b]) { load(v, { Alpha: 2, Beta: 4, Gamma: 4 }); v.do({ do: 'draw', n: 10 }) }
  const name = (c: { print: number }) => data.prints[c.print].name, card = (n: string, seat = 0) => room.game.cards().find(c => name(c) === n && c.holder === seat)!
  const hand = (v: Viewer, n: string) => v.hand().find(c => c.front.name === n)!.id
  return { ...g, a, b, eve, card, hand, put, cues: (v: Viewer) => cuesOf(v), at: (x: number, z: number) => toTable(SEAT[0], x, z) }
}
/** The cues in the messages a viewer has taken so far. */
const cuesOf = (v: Viewer): ActionCue[] => v.take().flatMap(m => (m.t === 'state' && m.cue ? [m.cue] : []))

test('a card that is played face up is the one to look at, with what is printed on it', t => {
  const g = game(t), { a, b, eve } = g; g.cues(a); g.cues(b); g.cues(eve)
  g.put(a, 'Alpha', 0, 0, true)
  const cue = { id: g.card('Alpha').id, kind: 'play', name: 'Alpha', text: 'Draw a card.' }
  assert.deepEqual(g.cues(a), [cue]); assert.deepEqual(g.cues(b), [cue]); assert.deepEqual(g.cues(eve), [cue], 'spectators are told too')
  assert.ok(!JSON.stringify(g.room.game.data).includes('"cue'), 'the saved game keeps no cues')
})
test('several cards placed at once give the first one', t => {
  const g = game(t), { a } = g; g.cues(a)
  a.do({ do: 'place', moves: [{ id: g.hand(a, 'Gamma'), ...g.at(0, 0) }, { id: g.hand(a, 'Beta'), ...g.at(2, 0) }], up: true })
  assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['play', 'Gamma']])
})
test('a card that is played face down gives no cue', t => {
  const g = game(t), { a, b } = g; g.cues(a); g.cues(b)
  g.put(a, 'Beta', 0, 0, false)
  assert.deepEqual([g.cues(a), g.cues(b)], [[], []])
})
test('an attachment from hand is a play of the new card', t => {
  const g = game(t), { a } = g; g.put(a, 'Beta', 0, 0, true); const host = g.card('Beta'); g.cues(a)
  a.do({ do: 'attach', ids: [g.hand(a, 'Gamma')], to: host.id })
  assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['play', 'Gamma']])
})
test('a tap, an untap of everything and a move are told, but an unchanged place and a counter are not', t => {
  const g = game(t), { a } = g; g.put(a, 'Beta', 0, 0, true); const beta = g.card('Beta'); g.cues(a)
  a.do({ do: 'turn', ids: [beta.id], turn: 1 }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.id]), [['tap', beta.id]])
  a.do({ do: 'all', turn: 0 }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.id]), [['untap', beta.id]])
  a.do({ do: 'place', moves: [{ id: beta.id, ...g.at(1, 1) }] }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.id]), [['move', beta.id]])
  a.do({ do: 'place', moves: [{ id: beta.id, ...g.at(1, 1) }] }); assert.deepEqual(g.cues(a), [], 'an unchanged place')
  a.do({ do: 'counter', ids: [beta.id], color: 'white', by: 1 }); assert.deepEqual(g.cues(a), [], 'a counter alone')
})
test('a card dragged off its host is a detach, and a card that is attached is an attach', t => {
  const g = game(t), { a } = g; g.put(a, 'Beta', 0, 0, true); g.put(a, 'Gamma', 2, 0, true); const beta = g.card('Beta'), gamma = g.card('Gamma'); g.cues(a)
  a.do({ do: 'attach', ids: [gamma.id], to: beta.id }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['attach', 'Gamma']])
  a.do({ do: 'place', moves: [{ id: gamma.id, ...g.at(3, 3) }] }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['detach', 'Gamma']])
})
test('control and a flip are told', t => {
  const g = game(t), { a, b } = g; g.put(b, 'Beta', 0, 0, true); const bobs = g.card('Beta', 1); g.cues(a); g.cues(b)
  a.do({ do: 'control', ids: [bobs.id] }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['control', 'Beta']])
  assert.deepEqual(g.cues(b).map(c => [c.kind, c.name]), [['control', 'Beta']], 'Bob sees it too')
  g.put(a, 'Gamma', 2, 0, false); const gamma = g.card('Gamma'); g.cues(a)
  a.do({ do: 'flip', ids: [gamma.id] }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['flip', 'Gamma']])
})
test('a card that goes to the discard pile is a leave, but one that goes to the hand is not', t => {
  const g = game(t), { a } = g, discard = g.room.game.rules.discard!; g.put(a, 'Beta', 0, 0, true); const beta = g.card('Beta'); g.cues(a)
  a.do({ do: 'pile', ids: [beta.id], zone: HAND, at: 'top' }); assert.deepEqual(g.cues(a), [], 'back to the hand')
  g.put(a, 'Beta', 0, 0, true); const again = g.card('Beta'); g.cues(a)
  a.do({ do: 'pile', ids: [again.id], zone: discard, at: 'top' }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.name, c.id]), [['leave', 'Beta', again.id]])
})
test('a hidden seat gives no cue to others, nor its names or texts', t => {
  const g = game(t), { a, b, eve } = g; a.do({ do: 'hide' }); b.take(); eve.take()
  g.put(a, 'Alpha', 0, 0, true)
  assert.deepEqual(g.cues(a).map(c => c.name), ['Alpha'], 'the owner sees it')
  assert.deepEqual(g.cues(b), []); assert.deepEqual(g.cues(eve), [])
  assert.ok(!/Alpha|Draw a card/.test(JSON.stringify(b.take())), 'nothing of it is told to Bob')
})
test('joining and reconnecting give no cue', t => {
  const g = game(t), { a, room } = g; g.put(a, 'Alpha', 0, 0, true); g.cues(a)
  const cy = new Viewer(room, 'Cy'), back = new Viewer(room, null, a.key)
  assert.ok(!cy.got.some(m => m.t === 'state' && !!m.cue), 'Cy'); assert.ok(!back.got.some(m => m.t === 'state' && !!m.cue), 'Ann back')
})
test('starting again gives no cue', t => {
  const g = game(t), { a } = g; g.put(a, 'Alpha', 0, 0, true); g.cues(a)
  a.do({ do: 'restart' }); assert.deepEqual(g.cues(a), [])
})
test('a copy of a card is a play', t => {
  const g = game(t), { a } = g; g.put(a, 'Beta', 0, 0, true); g.cues(a)
  a.do({ do: 'clone', ids: [g.card('Beta').id], at: [{ x: 3, z: 3 }] }); assert.deepEqual(g.cues(a).map(c => [c.kind, c.name]), [['play', 'Beta']])
})
