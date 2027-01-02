import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Quaternion, Scene, Texture, Vector3 } from 'three'
import { readOurs } from '../server/ours.ts'
import { CARD_H, CARD_W, HOME, seats, toTable } from '../shared/layout.ts'
import type { Field, Ours } from '../shared/ours.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, TABLE, type Zone } from '../shared/zones.ts'

// The page the mouse moves over; nobody looks at it.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }), getElementById: () => brush, querySelector: () => null }, window: globalThis, innerWidth: 1600, innerHeight: 900, addEventListener: () => {}, ResizeObserver: class { observe() {} }, fetch: () => new Promise(() => {}) })
const { CardTable } = await import('../client/src/cards.ts'), { createCardTableTestRenderer } = await import('../client/src/threeRenderer.ts'), { connect } = await import('../client/src/input.ts'), { options } = await import('../client/src/options.ts')

const pokemon = readOurs('plugins').get('pokemon') as Ours, SEATS = seats(2), LAID = [['low', -0.02], ['high', 0.19], ['host', 0.4]] as const
/** A host with two attached cards and a loose one, and a mouse that drags them. */
function hands(me: number, ours: Ours | null) {
  const seat = SEATS[me], cam = new PerspectiveCamera(56, 1600 / 900, 0.3, 90), eye = toTable(seat, 0, HOME.back); cam.position.set(eye.x, 4, eye.z); cam.lookAt(seat.x, 0, seat.z); cam.updateMatrixWorld()
  const zones: Zone[] = [HAND, 'Deck'].map((key, i) => ({ key, label: key, owner: false, others: false, shared: false, x: 2.65 * i, z: -0.24 }))
  const card = (id: string, index: number, x: number, z: number, on: string | null = null): CardView => ({ id, owner: me, holder: me, zone: TABLE, index, faceUp: true, front: { url: '', name: id, text: '', kind: on ? 'energy' : 'pokemon' }, ...toTable(seat, x, z), turn: 0, counters: {}, note: '', hover: false, still: false, on, back: null })
  const views = [...LAID.map(([id, z], i) => card(id, i, 0, z, id === 'host' ? null : 'host')), card('loose', 3, -1.4, 0.4)]
  const cards = new CardTable(new Scene(), SEATS, me, cam, new Texture(), 100, { zones, worth: {}, cardActions: [], ours }, () => ({ p: new Vector3(), q: new Quaternion() })); cards.sync(views, { instant: true }); cards.update(1)
  const on = new Map<string, (e: unknown) => void>(), placed: { id: string; x: number; z: number }[][] = [], steps: unknown[] = []
  const field = (): Field | null => ours && { ours, views, me, seat, lines: { room: { zones }, ids: [], me, spots: () => [] } as unknown as Field['lines'] }
  const renderer = createCardTableTestRenderer({ cards, cam, seats: SEATS, me })
  const o = { canvas: { addEventListener: (k: string, f: (e: unknown) => void) => { on.set(k, f) }, setPointerCapture: () => {} }, renderer, seats: SEATS, selected: () => {}, field, steps: (s: unknown) => steps.push(s),
    game: { me, room: { zones, ours, discard: null, actions: [], cardActions: [], stats: [], globals: [], phases: [], chat: [] }, players: [{ seat: 0 }, { seat: 1 }], mine: (v: CardView) => v.holder === me, zone: (k: string) => zones.find(z => z.key === k), views: () => views, place: (m: typeof placed[0]) => placed.push(m) } }
  connect(o as unknown as Parameters<typeof connect>[0])
  const at = (type: string, x: number, z: number) => { const p = toTable(seat, x, z), q = new Vector3(p.x, 0.02, p.z).project(cam); on.get(type)!({ button: 0, pointerId: 1, clientX: (q.x + 1) * 800, clientY: (1 - q.y) * 450, preventDefault: () => {} }) }
  /** Drags the selected cards by the one that shows here, and tells which ones are put down, and how far away. Those that are not go back. */
  return (ids: string[], x: number, z: number, dx: number, dz: number) => {
    cards.selected.clear(); for (const id of ids) cards.selected.add(id); cards.dragged.clear(); placed.length = steps.length = 0; at('pointerdown', x, z)
    // First further away: only where they are let go counts.
    at('pointermove', x + 0.9, z - 0.5); at('pointermove', x + dx, z + dz); at('pointerup', x + dx, z + dz); assert.ok(placed.length < 2)
    return (placed[0] ?? []).map(m => m.id).sort().join()
  }
}
const LOW = [0.1, -0.4] as const, SMALL = [[0.05, 0], [-0.2, 0.1], [0.1, -0.25], [0, 0.3]] as const
for (const me of [0, 1]) for (const [name, ours, drop] of [['a game without our plugin', null, true], ['the option switched off', pokemon, false], ['our plugin', pokemon, true]] as const) test(`a small drag takes no card off its host, with ${name}, from seat ${me + 1}`, t => {
  const drag = hands(me, ours), was = options.drop; options.drop = drop; t.after(() => { options.drop = was })
  for (const [dx, dz] of SMALL) {
    assert.equal(drag(['low'], ...LOW, dx, dz), '', `one card by ${dx}, ${dz}`); assert.equal(drag(['low', 'high'], ...LOW, dx, dz), '', `both by ${dx}, ${dz}`)
    // A loose card that is dragged along moves, whichever of them is held; a host takes its cards with it.
    assert.equal(drag(['low', 'loose'], ...LOW, dx, dz), 'loose'); assert.equal(drag(['low', 'high', 'loose'], -1.4, 0.4, dx, dz), 'loose'); assert.equal(drag(['host'], 0, 0.6, dx, dz), 'high,host,low')
  }
  // Half a card away they come off, also towards the player past their host.
  for (const [dx, dz] of [[CARD_W * 0.6, 0], [-1, 0], [0, -CARD_H * 0.6], [0, 1.4]]) { assert.equal(drag(['low'], ...LOW, dx, dz), 'low', `one card by ${dx}, ${dz}`); assert.equal(drag(['low', 'high'], ...LOW, dx, dz), 'high,low', `both by ${dx}, ${dz}`) }
})
