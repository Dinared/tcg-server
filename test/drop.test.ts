import assert from 'node:assert/strict'
import test from 'node:test'
import { Quaternion, Ray, Scene, Texture, Vector3 } from 'three'
import { SeatCamera } from '../client/src/camera.ts'
import { CARD_H, type Seat, seats, toTable } from '../shared/layout.ts'
import type { Ours } from '../shared/ours.ts'
import { HAND, type Zone } from '../shared/zones.ts'

// The client paints a few pictures as it loads; here nobody looks at them.
const brush: unknown = new Proxy(() => {}, { get: () => brush, apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { CardTable } = await import('../client/src/cards.ts')

/** A table with a pile of 60 on the deck of this seat, and the line of sight to a place on its mat. */
function deckTable(mine: Seat) {
  const c = new SeatCamera(mine), zone = (key: string, x: number, z: number, more: Partial<Zone> = {}): Zone => ({ key, label: key, owner: false, others: false, shared: false, x, z, ...more })
  const zones = [zone(HAND, 0, 0), zone('Deck', 2.65, -0.24), zone('Lost', 2.65, -1.22), zone('Prizes', -2.65, -1.22, { grid: { columns: 2, rows: 3, step: [0.66, 0.98] } })]
  const ours = { slots: [{ key: 'bench', label: 'Bench', at: [-1.32, 0.58], step: [0.66, 0], max: 5 }] } as unknown as Ours
  const table = new CardTable(new Scene(), seats(6), mine.index, c.cam, new Texture(), 100, { zones, worth: {}, cardActions: [], ours }, () => ({ p: new Vector3(), q: new Quaternion() }))
  table.sync(Array.from({ length: 60 }, (_, index) => ({ id: `d${index}`, owner: mine.index, holder: mine.index, zone: 'Deck', index, faceUp: false, front: null, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null })), { instant: true })
  table.update(1)
  return { c, table, see: (x: number, z: number, h = 0) => { const p = toTable(mine, x, z), eye = c.cam.position.clone(); return new Ray(eye, new Vector3(p.x, h, p.z).sub(eye).normalize()) } }
}
for (const mine of seats(4)) test(`seat ${mine.index}: a card comes down where you point, also on a high pile`, () => {
  const { table, see } = deckTable(mine), top = 60 * 0.0064
  const deck = table.under(see(2.65, -0.24, top))!, there = toTable(mine, 2.65, -0.24)
  assert.equal(deck.pile, 'Deck'); assert.ok(Math.hypot(deck.p.x - there.x, deck.p.z - there.z) < 0.05, 'on the pile, not on the place behind it')
  const mat = table.under(see(0.3, 0.4))!, p = toTable(mine, 0.3, 0.4)
  assert.equal(mat.pile, null); assert.ok(mat.p.distanceTo(new Vector3(p.x, 0, p.z)) < 1e-9)
})
for (const mine of seats(2)) test(`seat ${mine.index}: a pile does not take cards that are nearer to a place on the mat`, () => {
  const { table } = deckTable(mine), at = (x: number, z: number) => table.pileAt(toTable(mine, x, z))
  assert.equal(at(-1.6, 0.58), null, 'nearer to the bench'); assert.equal(at(-1.8, 0.7), 'Prizes'); assert.equal(at(-2.65, -1.22), 'Prizes')
  assert.equal(at(2.65, -0.74), 'Lost', 'the nearest pile, not the first'); assert.equal(at(2.65, -0.7), 'Deck'); assert.equal(at(1.9, -0.24), null)
})
test('only the cards of your hand hide what lies on the table', () => {
  const { table } = deckTable(seats(2)[0]), low = toTable(seats(2)[0], 0, 1.7), row = toTable(seats(2)[0], 0, 0.74), card = (index: number) => ({ id: `h${index}`, owner: 0, holder: 0, zone: HAND, index, faceUp: true, front: null, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null })
  assert.ok(!table.behindHand(low), 'a hand without cards')
  table.sync([0, 1, 2].map(card), { instant: true }); assert.ok(table.behindHand(low)); assert.ok(!table.behindHand(row), 'the row nearest to you')
  assert.ok(!table.behindHand({ x: low.x + 2.5, z: low.z }), 'beside the hand')
  table.dragged = new Map([0, 1, 2].map(i => [`h${i}`, new Vector3()])); assert.ok(!table.behindHand(low), 'all of them are being dragged')
})
test('the place that takes cards sinks with your hand when you look up', () => {
  const { c, table } = deckTable(seats(2)[0]), card = (index: number) => ({ id: `h${index}`, owner: 0, holder: 0, zone: HAND, index, faceUp: true, front: null, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null })
  table.sync([0, 1, 2].map(card), { instant: true })
  /** The upper edge of the cards as they are drawn once the hand has come to rest. */
  const edge = () => { table.raise = table.rest; table.update(1); const { p, q, s } = table.cards.get('h1')!.now; return new Vector3(0, 0, -CARD_H / 2).multiplyScalar(s).applyQuaternion(q).add(p).project(c.cam).y }
  const look = (pitch: number) => { c.pitch = pitch; c.look(0, 0) }
  for (const pitch of [-0.8, -0.443, -0.22, -0.12, 0.3]) { look(pitch); const top = edge(); assert.ok(!table.overHand(0, top + 0.02, false), `above the hand at ${pitch}`); assert.ok(table.overHand(0, top - 0.02, false), `on the hand at ${pitch}`) }
  assert.ok(!table.overHand(0, -0.7, false)); assert.ok(table.overHand(0, -0.7, true), 'an open hand stays up'); look(-0.443); assert.ok(table.overHand(0, -0.7, false))
  // A chosen card keeps the hand up, wherever you look.
  look(0.3); table.focus = 'h1'; assert.equal(table.rest, 1); assert.ok(table.overHand(0, -0.5, false))
})
