import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readOurs } from '../server/ours.ts'
import { deck, setup, Viewer } from './room.ts'

test('an older table gets our plugin, with its counters for players who already sit there', t => {
  const s = setup(t), room = s.rooms.create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'deck', name: 'D', text: deck('a') } as never); const before = a.pile('Deck'), key = a.key!
  s.rooms.close(); s.ours.set('test', { ...readOurs('plugins').get('magic')!, zones: { Deck: { at: [1, 1] }, Gone: { at: [0, 0] } } })
  const again = s.again().get(room.id)!, b = new Viewer(again, null, key), me = () => b.got.flatMap(m => (m.t === 'players' ? m.players : [])).filter(p => p.name === 'Ann').at(-1)!
  assert.deepEqual(b.pile('Deck'), before); assert.deepEqual(me().stats, [20, 0, 0, 0], 'the Poison it had is not added again'); assert.deepEqual(me().damage, {})
  const w = b.got.find(m => m.t === 'welcome')!; assert.ok(w.t === 'welcome' && w.room.ours && w.room.zones.find(z => z.key === 'Deck')!.x === 1)
  const c = new Viewer(again, 'Bob'); b.do({ do: 'damage', from: c.seat!, by: 3 }); assert.deepEqual([me().damage, me().stats[0]], [{ [c.seat!]: 3 }, 17])
})
test('a table from when the tax was counted for each player keeps its counters in place', t => {
  const s = setup(t), magic = readOurs('plugins').get('magic')!, ours = { ...magic, zones: { Discard: { at: [1, 1] as [number, number], open: true as const } }, tax: { ...magic.tax!, zone: 'Discard' } }, { tax: _, ...before } = ours
  s.ours.set('test', { ...before, stats: [...magic.stats!, { label: 'Commander tax', initial: 0 }] }); const room = s.rooms.create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'deck', name: 'D', text: deck('a') })
  a.do({ do: 'stat', index: 4, op: '=', n: 6 }); a.do({ do: 'stat', index: 3, op: '=', n: 1 }); a.do({ do: 'pile', ids: ['~0.29.Deck'], zone: 'Discard', at: 'top' }); a.do({ do: 'save', name: 'old' }); s.rooms.close(); s.ours.set('test', ours)
  const again = s.again().get(room.id)!, b = new Viewer(again, null, a.key), stats = () => again.game.data.seats[0].stats, top = () => (b.pile('Discard') as { id: string; tax?: number }[])[0]
  assert.deepEqual([again.game.rules.stats.map(q => q.label).slice(2), stats()], [['Energy', 'Experience', 'Commander tax'], [20, 0, 0, 1, 6]])
  b.do({ do: 'place', moves: [{ id: top().id, x: 0, z: 0 }], up: true }); assert.equal(b.view.table[0].tax, 2); assert.deepEqual(stats(), [20, 0, 0, 1, 6])
  // The number on the card survives the server as well, and going back to the game saved before.
  s.rooms.close(); again.close(); const later = s.again().get(room.id)!, c = new Viewer(later, null, a.key); assert.equal(c.view.table[0].tax, 2)
  c.do({ do: 'propose', what: 'load', name: 'old' }); assert.equal(c.view.table.length, 0); assert.deepEqual(later.game.data.seats[0].stats, [20, 0, 0, 1, 6])
})
test('only the one who put the cards there is told that a row is full, and it is not kept', t => {
  const s = setup(t); s.ours.set('test', { ...readOurs('plugins').get('magic')!, zones: {} }); const room = s.rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), w = new Viewer(room, null, null, true)
  a.do({ do: 'deck', name: 'D', text: deck('a') }); const full = (v: Viewer) => v.take().flatMap(m => (m.t === 'log' ? m.lines : [])).filter(l => /is full/.test(l.text)), take = (n: number) => a.do({ do: 'transfer', from: 'Deck', to: 'table', pick: 'top', at: 'top', n, up: true, spots: [{ x: 0, z: 0 }] })
  take(7); assert.deepEqual([a, b, w].map(v => full(v).length), [0, 0, 0])
  take(3); assert.deepEqual([a, b, w].map(full), [[{ seat: null, name: '', text: 'The row of other permanents is full. "Tidy up" makes room' }], [], []])
  assert.deepEqual(full(new Viewer(room, null, a.key)), [])
})
