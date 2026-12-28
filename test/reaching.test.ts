import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseReach } from '../server/rooms.ts'
import { deck, setup, Viewer } from './room.ts'

const reaches = (v: Viewer) => v.got.flatMap(m => (m.t === 'reach' ? [m] : []))

test('where a hand reaches is a place on the table and nothing else', () => {
  assert.equal(parseReach(null), null); assert.deepEqual(parseReach([1.23456, -2]), [1.23, -2])
  for (const bad of [undefined, 1, 'x', {}, [], [1], [1, 2, 3], ['1', 2], [NaN, 0], [Infinity, 0], [61, 0], [null, 0]]) assert.equal(parseReach(bad), undefined)
})
test('the others are told where a hand reaches until it is back, also those who come later', t => {
  const { rooms } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), w = new Viewer(room, 'Wim', null, true)
  a.do({ do: 'deck', name: 'A', text: deck('A') }); a.do({ do: 'draw', n: 3 }); for (const v of [a, b, w]) v.take()
  const id = a.hand()[1].id, before = JSON.stringify(room.saved)
  room.receive(a.c!, { do: 'reach', at: [0.5, -1], id, ids: [id], index: 1 }); for (const v of [b, w]) assert.deepEqual(v.take(), [{ t: 'reach', seat: 0, at: [0.5, -1] }]); assert.deepEqual(a.take(), [])
  // Not on the table, no place at all, or somebody without hands.
  a.do({ do: 'reach', at: [0, 9] }); a.do({ do: 'reach', at: [-20, 0] }); room.receive(a.c!, { do: 'reach' }); room.receive(a.c!, { do: 'reach', at: { x: 0, z: 0 } }); w.do({ do: 'reach', at: [0, 0] }); b.do({ do: 'reach', at: null }); assert.deepEqual([a, b, w].flatMap(v => v.take()), [])
  const late = new Viewer(room, null); assert.deepEqual(reaches(late), [{ t: 'reach', seat: 0, at: [0.5, -1] }])
  assert.equal(JSON.stringify(room.saved), before)
  a.do({ do: 'reach', at: null }); assert.deepEqual(reaches(b), [{ t: 'reach', seat: 0, at: null }]); assert.deepEqual(reaches(new Viewer(room, null)), [])
})
test('a hand is back when the window that held the card is gone, or its player', t => {
  const { rooms } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), again = new Viewer(room, null, a.key), back = [{ t: 'reach', seat: 0, at: null }]
  again.do({ do: 'reach', at: [0, 0] }); b.take(); a.do({ do: 'reach', at: null }); room.leave(a.c!); assert.deepEqual(reaches(b), []); room.leave(again.c!); assert.deepEqual(reaches(b), back)
  const more = new Viewer(room, null, a.key); more.do({ do: 'reach', at: [0, 0] }); b.take(); more.do({ do: 'leave' }); assert.deepEqual(reaches(b), back); assert.deepEqual(reaches(new Viewer(room, null)), [])
})
test('where hands reach is not recorded', t => {
  const s = setup(t), room = s.again({ records: join(s.dir, 'records') }).create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'reach', at: [0, 0] }); a.do({ do: 'say', text: 'hi' })
  const text = readFileSync(join(s.dir, 'records', `${room.id}.jsonl`), 'utf8'); assert.ok(text.includes('"hi"')); assert.ok(!text.includes('reach'))
})
