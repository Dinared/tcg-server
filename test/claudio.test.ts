import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readOurs } from '../server/ours.ts'
import { MAT_W, seats, toTable } from '../shared/layout.ts'
import type { Arrow, Point, TableCard, TableInfo } from '../shared/messages.ts'
import { layOut } from '../shared/ours.ts'
import type { Zone, ZoneSet } from '../shared/zones.ts'
import { arrowText, drawn, type Seen } from '../tools/arrows.ts'
import { deck, setup, Viewer } from './room.ts'

const SEATS = seats(10), ours = readOurs('plugins').get('pokemon')!
const zone = (label: string): Zone => ({ key: label, label, owner: true, others: true, shared: false, x: 0, z: 0 })
const room = { ...layOut<ZoneSet>({ zones: ['Deck', 'Discard', 'Lost Zone', 'Prizes'].map(zone), deck: 'Deck', discard: 'Discard', loads: {} }, ours).set, ours }
const card = (id: string, name: string | null, seat: number, x: number, z: number): TableCard => ({ id, owner: seat, holder: seat, up: !!name, ...toTable(SEATS[seat], x, z), turn: 0, front: name ? { url: '', name, text: '' } : null })
const seen: Seen = { players: [{ seat: 0, name: 'Ann' }, { seat: 1, name: 'Bob' }], room, table: [card('a', 'Ty Lee, Chi Blocker', 0, 0, -0.72), card('b', 'Turtle Van', 1, 0, -0.72), card('c', null, 1, -0.68, 0.58)] }

test('Claudio reads arrows as names and places', () => {
  const say = (from: Point, to: Point, seat = 0) => arrowText({ seat, from, to }, seen), at = (seat: number, x: number, z: number) => toTable(SEATS[seat], x, z)
  assert.equal(say({ id: 'a' }, { id: 'b' }), 'arrow by Ann: Ty Lee, Chi Blocker -> Turtle Van')
  assert.equal(say({ id: 'b' }, { id: 'b' }, 1), 'ring by Bob: Turtle Van')
  assert.equal(say({ id: 'a' }, { id: 'c' }), "arrow by Ann: Ty Lee, Chi Blocker -> a face-down card on Bob's mat, Bench")
  assert.equal(say(at(1, 0.6, 0.6), at(1, -2.03, 0.74)), "arrow by Ann: Bob's mat, Bench -> Bob's mat, Prizes")
  assert.equal(say(at(0, 2.6, 0.8), at(0, 2.6, 0.8)), "ring by Ann: Ann's mat, Discard")
  assert.equal(say(at(0, 0, 1.6), at(3, 0, 1.6)), "arrow by Ann: Ann's mat -> a place beside the mats")
  assert.equal(arrowText({ seat: 3, from: at(2, 0, 1.6), to: { id: 'a' } }, { ...seen, players: [...seen.players, { seat: 3, name: 'Cy' }] }), 'arrow by Cy: an empty mat -> Ty Lee, Chi Blocker')
  assert.equal(say({ x: MAT_W / 2 + 0.8, z: 0.1 }, { x: 0, z: 0 }), 'arrow by Ann: the shared Stadium -> a place beside the mats')
  assert.equal(say({ id: 'x' }, { id: 'a' }), 'arrow by Ann: a card that is gone -> Ty Lee, Chi Blocker')
})

test('an arrow is told once, when it is drawn', t => {
  const { rooms } = setup(t), r = rooms.create('test'), a = new Viewer(r, 'Ann'), b = new Viewer(r, 'Bob'), w = new Viewer(r, null)
  for (const v of [a, b]) { v.do({ do: 'deck', text: deck(v === a ? 'A' : 'B'), name: 'd' }); v.do({ do: 'draw', n: 2 }) }
  a.do({ do: 'place', moves: a.hand().map((c, i) => ({ id: c.id, x: i, z: 1 })), up: true })
  let info: TableInfo | null = null; const [one, two] = w.view.table.map(c => c.id)
  /** The arrows a watcher takes for new. */
  const told = () => w.take().flatMap((m): Arrow[] => { if (m.t !== 'table') return []; const was = info; info = m.info; const q = was && drawn(was, m.info); return q ? [q] : [] })
  told(); const line: Arrow = { seat: 0, from: { id: one }, to: { id: two } }, draw = () => a.do({ do: 'arrow', from: line.from, to: line.to })
  draw(); assert.deepEqual(told(), [line])
  a.do({ do: 'global', index: 0, op: '+', n: 1 }); a.do({ do: 'turnto', by: 1 }); assert.deepEqual(told(), []); assert.equal(info!.arrows.length, 1)
  b.do({ do: 'arrow', from: { x: 0, z: 0 }, to: { x: 0, z: 0 } }); assert.equal(told().length, 1)
  draw(); assert.deepEqual(told(), [line], 'the same one again')
  a.do({ do: 'pile', ids: [two], zone: 'Discard', at: 'top' }); assert.deepEqual(told(), []); assert.equal(info!.arrows.length, 1, 'those to the card went with it')
  // The 13th takes the place of the first.
  for (let i = 0; i < 14; i++) { a.do({ do: 'arrow', from: { id: one }, to: { x: i % 12, z: 1 } }); assert.equal(told().length, 1) }
  b.do({ do: 'erase' }); assert.deepEqual(told(), []); draw(); assert.deepEqual(told(), [], 'its card is gone')
  const back = { ...info!, arrows: [line, { ...line, seat: 1 }] }; assert.equal(drawn(info!, back), null, 'a saved game')
})
