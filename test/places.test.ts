import assert from 'node:assert/strict'
import test from 'node:test'
import { readOurs } from '../server/ours.ts'
import { CARD_H, CARD_W, MAT_D, MAT_W, seats, toTable } from '../shared/layout.ts'
import { freePlace, layOut, type Ours, places, slotOf } from '../shared/ours.ts'
import type { CardView } from '../shared/types.ts'
import { cell, HAND, TABLE, type Zone, zonesOf } from '../shared/zones.ts'

const NAMES: Record<string, string[]> = { magic: ['Hand', 'Library', 'Graveyard', 'Exiled', 'Command', 'Sideboard'], pokemon: ['Hand', 'Deck', 'Discard', 'Prizes', 'Lost Zone'] }
const zones = (names: string[]) => zonesOf({ zones: names.map(label => ({ label, owner: true, others: true, shared: false })), deckZones: [] })
interface Spot { name: string; x: number; z: number }
/** Where the cards of these zones lie, each zone as a list. */
const spots = (all: Zone[]): Spot[][] => all.filter(z => z.key !== HAND && !z.shared).map(z => Array.from({ length: z.grid ? z.grid.columns * z.grid.rows : 1 }, (_, i) => { const c = cell(z, i); return { name: z.label, x: z.x + c.x, z: z.z + c.z } }))
/** What is left between the cards here and the edge of the mat. */
const margin = (l: Spot[]) => ({ side: MAT_W / 2 - CARD_W / 2 - Math.max(...l.map(p => Math.abs(p.x))), end: MAT_D / 2 - CARD_H / 2 - Math.max(...l.map(p => Math.abs(p.z))) })
function assertGood(groups: Spot[][], note: string) {
  const all = groups.flat(), left = margin(all.filter(p => p.x < 0)), right = margin(all.filter(p => p.x > 0)), { end } = margin(all)
  assert.ok(end > 0.08, `${note}: ${end} left at the ends`); for (const m of [left.side, right.side]) assert.ok(Math.abs(m - 0.085) < 1e-9, `${note}: ${m} left at a side`)
  // Cards of one zone may lie on each other, those of two may not.
  for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) for (const p of a) for (const q of b) assert.ok(Math.abs(p.x - q.x) > CARD_W + 0.02 - 1e-9 || Math.abs(p.z - q.z) > CARD_H + 0.02 - 1e-9, `${note}: ${p.name} at ${p.x}, ${p.z} touches ${q.name} at ${q.x}, ${q.z}`)
}
const all = readOurs('plugins')

for (const [plugin, names] of Object.entries(NAMES)) test(`${plugin}: every place is on the mat, with the same space at both sides, and none touches another`, () => {
  const ours = all.get(plugin) as Ours, { set, missing } = layOut(zones(names), ours); assert.deepEqual(missing, [])
  assertGood([...spots(set.zones), ...ours.slots.flatMap(s => places(s).map(p => [{ name: s.label, ...p }]))], plugin)
})
test('a mat for any plugin has room for eighteen zones', () => {
  // The first column is on the right, so there are two from the fourth zone on.
  for (let n = 4; n <= 18; n++) assertGood(spots(zones(['Hand', ...Array.from({ length: n }, (_, i) => `Zone ${i}`)]).zones), `${n} zones`)
})
for (const mine of seats(2)) test(`Pokémon: cards saved where the bench was before keep their places, seat ${mine.index}`, () => {
  const ours = all.get('pokemon') as Ours, was = [-1.36, -0.68, 0, 0.68, 1.36]
  for (const [i, x] of was.entries()) {
    const card = (id: string, p: { x: number; z: number }) => ({ id, zone: TABLE, holder: mine.index, ...p, on: null }) as CardView, views = was.filter(q => q !== x).map(q => card(`${q}`, toTable(mine, q, 0.58))), mat = { ours, views, me: mine.index, seat: mine }
    assert.equal(slotOf(mat, card('x', toTable(mine, x, 0.58))), 'bench')
    const p = freePlace(mat, 'bench'), want = toTable(mine, -1.32 + i * 0.66, 0.58); assert.equal(p.full, null); assert.ok(Math.hypot(p.x - want.x, p.z - want.z) < 1e-9)
    for (const v of views) assert.ok(Math.abs(v.x - p.x) >= CARD_W, 'the new card covers none of them')
  }
})
