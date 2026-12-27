import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readOurs } from '../server/ours.ts'
import { deck, setup, Viewer } from './room.ts'

test('an older table gets our plugin, with its counters for players who already sit there', t => {
  const s = setup(t), room = s.rooms.create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'deck', name: 'D', text: deck('a') } as never); const before = a.pile('Deck'), key = a.key!
  s.rooms.close(); s.ours.set('test', { ...readOurs('plugins').get('magic')!, zones: { Deck: { at: [1, 1] }, Gone: { at: [0, 0] } } })
  const again = s.again().get(room.id)!, b = new Viewer(again, null, key), me = () => b.got.flatMap(m => (m.t === 'players' ? m.players : [])).filter(p => p.name === 'Ann').at(-1)!
  assert.deepEqual(b.pile('Deck'), before); assert.deepEqual(me().stats, [20, 0, 0, 0, 0], 'the Poison it had is not added again'); assert.deepEqual(me().damage, {})
  const w = b.got.find(m => m.t === 'welcome')!; assert.ok(w.t === 'welcome' && w.room.ours && w.room.zones.find(z => z.key === 'Deck')!.x === 1)
  const c = new Viewer(again, 'Bob'); b.do({ do: 'damage', from: c.seat!, by: 3 }); assert.deepEqual([me().damage, me().stats[0]], [{ [c.seat!]: 3 }, 17])
})
