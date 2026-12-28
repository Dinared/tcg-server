import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Box3 } from 'three'
import { CARD_H, CARD_W, seats, toTable } from '../shared/layout.ts'
import { type Ours, places } from '../shared/ours.ts'
import { type Zone, zonesOf } from '../shared/zones.ts'
import { deck, setup, Viewer } from './room.ts'

// The client paints the mats; here nobody looks at them.
const brush: unknown = new Proxy(() => {}, { get: () => brush, apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { Room } = await import('../client/src/room.ts')

/** The table as it is drawn for this many seats. */
function drawn(zones: Zone[], count: number) {
  const room = new Room(zones); room.lay(seats(count), Array.from({ length: count }, () => null))
  return new Box3().setFromObject(room.scene.children.at(-1)!)
}
type Lying = { x: number; z: number; turn: number }
function assertOn(b: Box3, c: Lying, note: string) {
  const w = (c.turn % 2 ? CARD_H : CARD_W) / 2 - 1e-6, h = (c.turn % 2 ? CARD_W : CARD_H) / 2 - 1e-6
  assert.ok(c.x - w >= b.min.x && c.x + w <= b.max.x && c.z - h >= b.min.z && c.z + h <= b.max.z, `${note}: a card at ${c.x}, ${c.z} hangs over ${b.min.x} to ${b.max.x}, ${b.min.z} to ${b.max.z}`)
}
const FAR = [-99, 0, 99].flatMap(x => [-99, 0, 99].map(z => ({ x, z })))

test('no card hangs over the edge of the table, however many play', t => {
  const { rooms } = setup(t), room = rooms.create('test'), all: Viewer[] = []
  for (let n = 1; n <= 10; n++) {
    const v = new Viewer(room, `P${n}`); all.push(v); assert.equal(v.seat, n - 1); v.do({ do: 'deck', name: 'x', text: deck('A') })
    const b = drawn(room.saved.rules.zones, Math.max(2, n)), mine = () => v.view.table.filter(c => c.holder === v.seat)
    for (const p of FAR) {
      v.do({ do: 'draw', n: 1 }); const id = v.hand()[0].id; v.do({ do: 'place', moves: [{ id, ...p }], up: true })
      for (let turn = 0; turn < 4; turn++) { v.do({ do: 'turn', ids: [id], turn }); assertOn(b, v.view.table.find(c => c.id === id)!, `${n} players`) }
    }
    const [host, ...others] = mine().map(c => c.id); v.do({ do: 'attach', ids: others, to: host }); for (const c of mine()) assertOn(b, c, 'attached')
    v.do({ do: 'attach', ids: others, to: null }); for (const c of mine()) assertOn(b, c, 'taken off')
  }
  // The table gets smaller again, also under a card that lies there.
  all[0].do({ do: 'place', moves: [{ id: all[0].view.table.find(c => c.holder === 0)!.id, x: 99, z: 0 }] })
  for (const v of all.slice(2).reverse()) v.do({ do: 'leave' })
  const left = all[0].view.table; assert.ok(left.length); for (const c of left) assertOn(drawn(room.saved.rules.zones, 2), c, 'after they left')
})

test('every place of a mat can still be reached', t => {
  const { rooms } = setup(t), room = rooms.create('test'), players = Array.from({ length: 10 }, (_, i) => new Viewer(room, `P${i}`))
  const spots: { x: number; z: number }[] = ['magic', 'pokemon'].flatMap(p => { const o = JSON.parse(readFileSync(new URL(`../plugins/${p}/plugin.json`, import.meta.url), 'utf8')) as Ours; return [...o.slots.flatMap(places), ...Object.values(o.zones).map(z => ({ x: z.at[0], z: z.at[1] }))] })
  // A card in each corner of the mat, too.
  spots.push(...zonesOf({ zones: room.saved.rules.zones, deckZones: [] }).zones, ...[-1, 1].flatMap(x => [-1, 1].map(z => ({ x: x * (3.05 - CARD_W / 2), z: z * (1.78 - CARD_H / 2) }))))
  for (const v of players) {
    v.do({ do: 'deck', name: 'x', text: deck('A') }); v.do({ do: 'draw', n: 1 }); v.do({ do: 'place', moves: [{ id: v.hand()[0].id, x: 0, z: 0 }], up: true })
    for (const s of spots) { const p = toTable(seats(10)[v.seat!], s.x, s.z), id = v.view.table.find(c => c.holder === v.seat)!.id; v.do({ do: 'place', moves: [{ id, ...p }] }); const c = v.view.table.find(q => q.id === id)!; assert.ok(Math.hypot(c.x - p.x, c.z - p.z) < 1e-9, `${s.x}, ${s.z} of seat ${v.seat} is out of reach`) }
  }
})

test('cards saved past the edge come back onto the table, with what is attached to them', t => {
  const { rooms, again } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'deck', name: 'x', text: deck('A') }); a.do({ do: 'draw', n: 3 })
  a.do({ do: 'place', moves: a.hand().map(c => ({ id: c.id, x: 0, z: 0 })), up: true })
  const [host, on, inside] = a.view.table.map(c => c.id); a.do({ do: 'attach', ids: [on], to: host })
  const lie = (id: string, x: number, z: number) => Object.assign(room.game.data.table.find(c => c.id === id)!, { x, z })
  lie(host, 18, 4.4); lie(on, 18, 4.19); lie(inside, 1, 2); rooms.close()
  const back = new Viewer(again().get(room.id)!, null, a.key), at = (id: string) => back.view.table.find(c => c.id === id)!, b = drawn(room.saved.rules.zones, 2)
  assert.equal(back.view.table.length, 3); for (const c of back.view.table) assertOn(b, c, 'saved')
  assert.equal(at(on).on, host); assert.equal(at(on).x, at(host).x); assert.ok(at(host).z - at(on).z > 0.2, 'the attached card still shows')
  assert.deepEqual([at(inside).x, at(inside).z], [1, 2])
})
