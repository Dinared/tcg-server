import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Mesh, MeshLambertMaterial, PerspectiveCamera, Quaternion, Scene, Texture, Vector3 } from 'three'
import type { Card } from '../client/src/cards.ts'
import { anchorOf, FIT, towards } from '../client/src/cardSprites.ts'
import { SeatCamera } from '../client/src/camera.ts'
import { covers, Holograms } from '../client/src/holograms.ts'
import { options } from '../client/src/options.ts'
import { NOTE } from '../client/src/paper.ts'
import { CARD_H, CARD_T, CARD_W, seats, toTable } from '../shared/layout.ts'
import { asideOf, type Ours } from '../shared/ours.ts'
import type { CardFront, CardView } from '../shared/types.ts'
import { HAND, TABLE } from '../shared/zones.ts'

// The page is not drawn here: canvases are stubs, as in the battle tests.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { CardTable } = await import('../client/src/cards.ts')

const SEAT = seats(4)
const zones = [{ key: 'Deck', label: 'Deck', owner: false, others: false, shared: false, x: 0, z: 0 }]
const front = { url: '', name: 'Ram', text: '', kind: 'creature', art: { at: [0.1, 0.1, 0.9, 0.5] } } as unknown as CardFront
/** A card on the table of seat 0, or wherever `more` puts it. */
function view(id: string, more: Record<string, unknown> = {}): CardView {
  return { id, owner: 0, holder: 0, zone: TABLE, index: 0, faceUp: true, front, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, under: false, back: null, ...more } as unknown as CardView
}
/** Where a spot of the mat of seat 0 is, as the view gives it. */
const spot = (x: number, z: number) => { const p = toTable(SEAT[0], x, z); return { x: p.x, z: p.z } }
function table() {
  return new CardTable(new Scene(), SEAT, 0, new PerspectiveCamera(), new Texture(), 100, { zones, worth: {}, cardActions: [], ours: null }, () => ({ p: new Vector3(), q: new Quaternion() }))
}
/** The entries of `drawn`, by id. */
const drawnOf = (t: ReturnType<typeof table>) => new Map([...t.drawn()].map(d => [d.id, d]))
const same = (a: Vector3, b: Vector3, why = '') => assert.ok(a.distanceTo(b) < 1e-9, `${a.toArray()} is not ${b.toArray()} ${why}`)

test('drawn lists a card once, at the pose it is drawn at', () => {
  const t = table(); t.sync([view('a', spot(0.3, 0.2))], { instant: true }); t.update(1)
  const list = [...t.drawn()]
  assert.equal(list.length, 1); const [d] = list
  assert.equal(d.id, 'a'); assert.equal(d.view?.id, 'a'); assert.equal(d.faceUp, true); assert.equal(d.front, front)
  same(d.pose.p, t.cards.get('a')!.now.p); assert.equal(d.pose.s, 1)
})
test('drawn says which way the player of each card looks, however the card lies, and keeps that for a copy', () => {
  const t = table(), yaw = (id: string) => drawnOf(t).get(id)!.facing, far = toTable(SEAT[1], 0, 0.2)
  t.sync([view('mine', { ...spot(0, 0.2), turn: 2 }), view('theirs', { x: far.x, z: far.z, holder: 1, turn: 2 })], { instant: true }); t.update(1)
  assert.equal(yaw('mine'), 0); assert.equal(yaw('theirs'), Math.PI)
  const at = t.cards.get('theirs')!.now; t.pretend('theirs', at, front); t.sync([view('mine', spot(0, 0.2))], { instant: true }); t.update(1)
  t.pretend('theirs', { p: new Vector3(0, 0.2, 1), q: at.q, s: 1 }, front); assert.equal(drawnOf(t).get('theirs')!.view, null); assert.equal(yaw('theirs'), Math.PI, 'also when it is on the other half')
})
test('an attached card is drawn where its host is drawn, and follows a host that is drawn elsewhere', () => {
  const t = table(), at = spot(0, 0.2)
  t.sync([view('host', at), view('att', { ...at, on: 'host' })], { instant: true }); t.update(1)
  const off = new Vector3(0.5, 0.2, -0.1), lift = t.cards.get('host')!.now.p.clone().add(off)
  t.pretend('host', { p: lift, q: new Quaternion(), s: 1 }); t.update(0)
  const drawn = drawnOf(t), att = drawn.get('att')!
  same(att.pose.p, t.cards.get('att')!.now.p.clone().add(off)); same(drawn.get('host')!.pose.p, lift)
  // Written into the picture, the card is where it is listed.
  const m = t.cards.get('att')!.mesh!.matrix.elements; same(new Vector3(m[12], m[13], m[14]), att.pose.p)
  t.pretend('host', null); t.update(0); same(drawnOf(t).get('att')!.pose.p, t.cards.get('att')!.now.p, 'given back, it stands where it was')
})
test('a card drawn elsewhere during a shot is listed at that pose, and once', () => {
  const t = table(); t.sync([view('a', spot(0.3, 0.2))], { instant: true }); t.update(1)
  const was = t.cards.get('a')!.now.p.clone(), pose = { p: new Vector3(1, 0.5, 1), q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1), s: 0.8 }
  t.pretend('a', pose); t.update(0)
  const list = [...t.drawn()]; assert.equal(list.length, 1); same(list[0].pose.p, pose.p); assert.equal(list[0].pose.s, 0.8); assert.ok(list[0].pose.q.equals(pose.q))
  same(t.cards.get('a')!.now.p, was, 'the card itself did not move')
  t.pretend('a', null); t.update(0); same(drawnOf(t).get('a')!.pose.p, was)
})
test('a card that is gone is still drawn as a copy, with its front, until it is given back', () => {
  const t = table(), a = spot(-0.5, 0)
  t.sync([view('a', a), view('b', spot(0.5, 0))], { instant: true }); t.update(1)
  t.sync([view('a', a)], { instant: true }); t.update(1)
  assert.ok(!t.cards.has('b')); t.pretend('b', { p: new Vector3(0.1, 0.2, 0.3), q: new Quaternion(), s: 1 }, front); t.update(0)
  const drawn = drawnOf(t), copy = drawn.get('b')!
  assert.equal(copy.view, null); assert.equal(copy.front, front, 'the copy keeps the card it shows'); assert.equal(copy.faceUp, true); same(copy.pose.p, new Vector3(0.1, 0.2, 0.3))
  t.pretend('b', null); t.update(0); assert.ok(!drawnOf(t).has('b'), 'a copy that is given back is not drawn')
})
test('cards in your hand are not drawn on the table', () => {
  const t = table(); t.sync([view('t', spot(0, 0)), view('h', { zone: HAND, holder: 0, index: 0 })], { instant: true }); t.update(1)
  assert.equal(t.cards.get('h')!.held, true, 'it is in the hand'); assert.deepEqual([...drawnOf(t).keys()], ['t'])
})
test('each card is listed once, however many copies and poses it has', () => {
  const t = table(); t.sync([view('a', spot(0, 0)), view('b', spot(1, 0))], { instant: true }); t.update(1)
  t.pretend('a', { p: new Vector3(0, 1, 0), q: new Quaternion(), s: 1 }); t.pretend('b', { p: new Vector3(1, 1, 0), q: new Quaternion(), s: 1 }); t.pretend('gone', { p: new Vector3(2, 1, 0), q: new Quaternion(), s: 1 }, front); t.update(0)
  const ids = [...t.drawn()].map(d => d.id); assert.deepEqual(ids.sort(), ['a', 'b', 'gone']); assert.equal(new Set(ids).size, ids.length)
})

// ---- Counters: scraps of paper that lie where the reader sees them.
const ours = { counters: { white: { worth: 10, chips: [10, 5, 1], at: [0.5, 0.66] }, blue: { marker: 'poison' }, red: { marker: 'burn' } } } as unknown as Ours
/** The scraps on a card with 60 damage, Poison and Burn, from the middle of the card: damage first. */
function lying(holder: number, turn: number, reader: number | null) {
  const t = new CardTable(new Scene(), SEAT, 0, new PerspectiveCamera(), new Texture(), 100, { zones, worth: {}, cardActions: [], ours }, () => ({ p: new Vector3(), q: new Quaternion() })), at = toTable(SEAT[holder], 0, 0.2)
  t.paperOf = () => reader; t.sync([view('a', { x: at.x, z: at.z, holder, turn, counters: { white: 6, blue: 1, red: 1 } })], { instant: true }); t.update(1); t.update(1)
  const g = t.cards.get('a')!.extras!; g.updateMatrixWorld(true); const all = g.children.map(c => ({ at: c.getWorldPosition(new Vector3()).sub(g.position), top: new Vector3(1, 0, 0).applyQuaternion(c.getWorldQuaternion(new Quaternion())), size: c.scale.x })); return { damage: all.slice(0, 2), states: all.slice(2) }
}
test('on a card without a figure the scraps lie flat at their own places', () => {
  const { damage, states } = lying(0, 0, null); assert.equal(damage.length, 2); assert.equal(states.length, 2)
  assert.ok(damage.every(d => Math.abs(d.at.z - 0.16 * CARD_H) < 0.02)); same(new Vector3(states[0].at.x, 0, states[0].at.z), new Vector3((0.18 - 0.5) * CARD_W, 0, (0.36 - 0.5) * CARD_H))
  for (const s of [...damage, ...states]) assert.ok(s.top.z < -0.999, 'the top of what is written points away from you')
})
test('beside a paper with the HP, states lie behind the damage on your side and stand beside the paper across the table', () => {
  for (const reader of [0, Math.PI]) for (const holder of [0, 1]) for (const turn of [0, 1, 2, 3]) {
    const { damage, states } = lying(holder, turn, reader), k = Math.cos(reader), across = SEAT[holder].yaw !== reader, why = `reader ${reader}, card of ${holder}, turn ${turn}`
    // Towards the reader is positive.
    const near = (s: { at: Vector3 }) => s.at.z * k, half = (turn % 2 ? CARD_W : CARD_H) / 2
    for (const d of damage) { assert.ok(across ? near(d) < -0.1 : Math.abs(near(d)) < 0.03, why); assert.ok(d.top.z * k < -0.999, why) }
    for (const s of states) assert.ok(across ? near(s) > half && s.top.y > 0.5 : near(s) < -0.2 && Math.abs(s.top.y) < 1e-6, why)
    assert.ok(Math.abs(states[0].at.x - states[1].at.x) > (across ? 0.6 : 0.2), why)
  }
})
test('a note sticks out from under the foot of its card, over a card in the next row', () => {
  for (const holder of [0, 1]) for (const turn of [0, 1, 2, 3]) {
    const t = table(), at = toTable(SEAT[holder], 0, 0.2); t.sync([view('a', { x: at.x, z: at.z, holder, turn, note: '90 HP' })], { instant: true }); t.update(1)
    const c = t.cards.get('a')!, g = c.extras!; g.updateMatrixWorld(true); assert.equal(g.children.length, 1)
    // As seen from the card: its foot is at +z.
    const box = new Box3().setFromObject(g).applyMatrix4(g.matrixWorld.clone().invert()), why = `card of ${holder}, turn ${turn}`
    assert.ok(box.min.z < CARD_H / 2 && box.min.z > CARD_H / 2 - 0.05, `only its edge is under the card: ${why}`); assert.ok(box.max.z > CARD_H / 2 + 0.14, why)
    assert.ok(box.min.y > -CARD_T / 2 && box.max.y > CARD_T / 2, why)
    const foot = new Vector3(0, 0, 1).applyQuaternion(c.now.q); same(foot, new Vector3(0, 0, 1).applyQuaternion(g.quaternion), why)
  }
})

// ---- Holograms: the art makes way for a sprite, the label stays.
const eye = new Vector3(0, 2, 5)
const beside = { power: null, health: '40', hurt: false, beaten: false }
/** One creature on the table, with a hologram, and a `ready` check. The holograms are on, and nothing is calm. */
function holo(ready?: (front: CardFront | null) => boolean, sides?: { home: number | null; of(holder: number): number }, holder = 0, turned = 0) {
  const before = { ...options }; Object.assign(options, { calm: false, holograms: true, quality: 'high' })
  const v = view('elf', { holder, front: { ...front, name: 'Elf' } }), scene = new Scene(), cards = new Map<string, Card>()
  cards.set('elf', { view: v, t: 1, now: { p: new Vector3(0, CARD_T, 0), q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turned), s: 1 }, front: { picture: { image: { width: 600, height: 840 } } as Texture, users: 1 } } as unknown as Card)
  const h = new Holograms(scene, cards, ['creature'], () => {}, () => 0, () => beside, '', ready, sides)
  h.sync()
  type Piece = { material: { uniforms: Record<string, { value: number }>; opacity?: number }; position: Vector3 }
  // The art comes first, then the label; both are there once the hologram has been drawn.
  const run = (s: number) => { for (let i = 0; i < s * 20; i++) h.update(0.05, eye) }, pieces = () => ({ art: scene.children[0] as unknown as Piece, label: scene.children[1] as unknown as Piece })
  return { run, pieces, scene, restore: () => Object.assign(options, before), h }
}
test('without a ready sprite a hologram has its art and its label, as before', t => {
  const r = holo(); t.after(r.restore); r.run(1); const { art, label } = r.pieces()
  assert.equal(r.scene.children.length, 2); assert.ok(Math.abs(art.material.uniforms.power.value - 1) < 1e-9, 'the art is there'); assert.ok(label.material.opacity! > 0.5)
})
type Note = { visible: boolean; position: Vector3; rotation: { y: number } }
test('a ready sprite takes the art away, and the numbers move to a paper at the bottom of the card', t => {
  const r = holo(f => f?.name === 'Elf'); t.after(r.restore); r.run(1); const { art, label } = r.pieces(), note = r.scene.children[2] as unknown as Note
  assert.equal(r.h.noted('elf'), true); assert.equal(r.h.noted('else'), false)
  assert.equal(r.scene.children.length, 3); assert.ok(art.material.uniforms.power.value < 1e-9, 'no art'); assert.equal((label as unknown as Note).visible, false)
  // The printed top is at -z, where the figure stands.
  assert.equal(note.visible, true); assert.ok(note.position.z > 0.35 && note.position.z < 0.45, `${note.position.z}`); assert.ok(Math.abs(note.rotation.y) < 0.1, 'it looks to the reader')
  for (const off of [true, false]) { r.h.hidden = off; assert.equal(note.visible, !off); assert.equal((label as unknown as Note).visible, false, 'the hologram does not come back after a close look') }
})
test('papers stand on the side of whoever reads them, also on cards of others and on cards that lie turned', t => {
  for (const home of [0, Math.PI]) for (const holder of [0, 1]) for (const turn of [0, 1, 2]) {
    const yaw = holder * Math.PI, r = holo(() => true, { home, of: h => h * Math.PI }, holder, yaw - turn * Math.PI / 2); r.run(1); r.restore()
    const note = r.scene.children[2] as unknown as Note, mine = Math.cos(home), across = yaw !== home, at = note.position.z * mine
    assert.ok(Math.abs(note.position.x) < 1e-6); assert.ok(at > (turn === 1 ? 0.25 : 0.35) && (across ? at > 0.4 : at < 0.45), `reader ${home}, card of ${holder}, turn ${turn}: ${at}`); assert.ok(Math.abs(Math.cos(note.rotation.y) - mine) < 0.01)
  }
})
test('whoever only watches reads the papers from the side they are on', t => {
  const r = holo(() => true, { home: null, of: () => 0 }); t.after(r.restore); r.run(1); const note = r.scene.children[2] as unknown as Note
  assert.ok(note.position.z > 0); r.h.update(0.05, new Vector3(0, 2, 0.1)); assert.ok(note.position.z > 0); r.h.update(0.05, new Vector3(0, 2, -3)); assert.ok(note.position.z < 0); r.h.update(0.05, new Vector3(0, 2, -0.1)); assert.ok(note.position.z < 0, 'over the middle nothing changes')
})
test('the art fades out, rather than popping, and a sprite that is not ready leaves it be', t => {
  let on = false; const r = holo(() => on); t.after(r.restore); const power = () => r.pieces().art.material.uniforms.power.value
  r.run(1); assert.ok(power() > 0.99)
  on = true; r.run(0.1); const mid = power(); assert.ok(mid > 0 && mid < 1, `${mid}`)
  r.run(1); assert.ok(power() < 1e-9); on = false; r.run(1); assert.ok(power() > 0.99, 'back when the sprite is not ready')
})
test('a card that was just discarded is still listed as the one that lay on the table, while it is drawn there', () => {
  const t = table(); t.sync([view('a', spot(0, 0.2))], { instant: true }); t.update(1)
  t.sync([view('a', { zone: 'Deck', front: { ...front, name: 'discarded' } })], { instant: true }); const at = { p: new Vector3(0.4, 0.1, 0.2), q: new Quaternion(), s: 1 }
  t.pretend('a', at, front); const [d, ...more] = [...t.drawn()]
  assert.equal(more.length, 0); assert.equal(d.view, null); assert.equal(d.front, front); same(d.pose.p, at.p)
  t.pretend('a', null); assert.equal(drawnOf(t).get('a')!.view!.zone, 'Deck')
})

// ---- Your own Active: its papers stand beside it, not on it, and the figures of your Bench do not hide them.
const pokemonSlots = { ...ours, slots: [{ key: 'active', label: 'Active', at: [0, -0.72], max: 1, position: true, papers: 'aside' }, { key: 'bench', label: 'Bench', at: [-1.32, 0.58], step: [0.66, 0], max: 5 }] } as unknown as Ours
/** The height a sprite without a picture of its own stands at, as a part of the full size: the default of the Pokémon plugin. */
const TYPICAL = 0.6
/** Where the papers of your own Active are, from your seat, and whether one of the figures of your Bench (five, at the places of the slots, all facing you) covers its middle. `size` is how large each figure is, as a part of its full size; `turn` how the Active lies. */
function papersFrom(size: number, turn: number) {
  const mine = SEAT[0], camera = new SeatCamera(mine); for (let i = 0; i < 400; i++) camera.update(1 / 60)
  const eye = camera.cam.position.clone(), at = toTable(mine, 0, -0.72), pose = { p: new Vector3(at.x, CARD_T, at.z), q: new Quaternion(), s: 1 }
  const wide = size * FIT.w * CARD_W, tall = size * FIT.h * CARD_H, figures = [0, 1, 2, 3, 4].map(i => { const b = toTable(mine, -1.32 + 0.66 * i, 0.58); return anchorOf({ p: new Vector3(b.x, CARD_T, b.z), q: new Quaternion(), s: 1 }, mine.yaw) })
  const v = view('a', { x: at.x, z: at.z, holder: 0, turn, counters: { white: 6, blue: 1, red: 1 } }), now = { p: pose.p, q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0), s: 1 }
  const scene = new Scene(), cards = new Map<string, Card>([['a', { view: v, t: 1, now, front: { picture: { image: { width: 600, height: 840 } } as Texture, users: 1 } } as unknown as Card]])
  const hologram = new Holograms(scene, cards, ['creature'], () => {}, () => 0, () => beside, '', () => true, { home: 0, of: () => 0 }, (w, own) => asideOf(pokemonSlots, SEAT[w.holder], w, own))
  const before = { ...options }; Object.assign(options, { calm: true, holograms: true, quality: 'high' }); hologram.sync(); for (let i = 0; i < 20; i++) hologram.update(0.05, eye); Object.assign(options, before)
  const sheet = scene.children.find(m => m instanceof Mesh && m.material instanceof MeshLambertMaterial) as Mesh
  const counter = new CardTable(new Scene(), SEAT, 0, new PerspectiveCamera(), new Texture(), 100, { zones, worth: {}, cardActions: [], ours: pokemonSlots }, () => ({ p: new Vector3(), q: new Quaternion() }))
  counter.paperOf = () => 0; counter.sync([v], { instant: true }); counter.update(1); counter.update(1)
  const g = counter.cards.get('a')!.extras!; g.updateMatrixWorld(true)
  const papers = [{ name: 'the HP sheet', box: new Box3().setFromObject(sheet) }, ...g.children.filter(c => c.userData.scrap).map((c, i) => ({ name: `scrap ${i}`, box: new Box3().setFromObject(c) }))]
  return { eye, papers, figures, wide, tall, card: at, turn }
}
/** Whether a paper, seen from above, shares a point with the card that lies at `card`, turned `turn` quarters. */
function onCard(box: Box3, card: { x: number; z: number }, turn: number) {
  const half = turn % 2 ? { x: CARD_H / 2, z: CARD_W / 2 } : { x: CARD_W / 2, z: CARD_H / 2 }
  return box.min.x < card.x + half.x && box.max.x > card.x - half.x && box.min.z < card.z + half.z && box.max.z > card.z - half.z
}
const flat = (b: Box3) => new Box3(new Vector3(b.min.x, 0, b.min.z), new Vector3(b.max.x, 0, b.max.z))
test('the papers of your own Active lie beside it, on the card\'s sides and not on it, and do not touch each other', () => {
  for (const turn of [0, 1, 2, 3]) {
    const { papers, card } = papersFrom(TYPICAL, turn), why = `turned ${turn}`, [sheet, ...scraps] = papers
    assert.equal(papers.length, 5, `the sheet, two chips of damage, Poison and Burn: ${why}`)
    for (const p of papers) assert.ok(!onCard(p.box, card, turn), `${p.name} is off the card, ${why}`)
    assert.ok(sheet.box.max.x < card.x, `the HP sheet is on the left of the reader: ${why}`)
    for (const s of scraps) assert.ok(s.box.min.x > card.x, `${s.name} is on the right of the reader: ${why}`)
    for (let i = 0; i < papers.length; i++) for (let j = i + 1; j < papers.length; j++) assert.ok(!flat(papers[i].box).intersectsBox(flat(papers[j].box)), `${papers[i].name} and ${papers[j].name} do not overlap: ${why}`)
  }
})
test('from your seat, a figure of your Bench at its typical size hides none of the papers of your own Active', () => {
  for (const turn of [0, 1, 2, 3]) {
    const { papers, eye, figures, wide, tall } = papersFrom(TYPICAL, turn)
    for (const p of papers) { const mid = p.box.getCenter(new Vector3()); assert.ok(!figures.some(f => covers(f, wide, tall, eye, mid)), `${p.name} is seen over the Bench, turned ${turn}`) }
  }
})
test('your Bench, the Active of your opponents and plugins without the flag stay where they stood', () => {
  /** Where the sheet of a card in `slot` of `holder` stands, and where it stood before papers beside an Active. */
  const sheet = (holder: number, slot: 'active' | 'bench', o: Ours, reader: number) => {
    const at = toTable(SEAT[holder], 0, slot === 'active' ? -0.72 : 0.58), v = view('a', { x: at.x, z: at.z, holder }), pose = { p: new Vector3(at.x, CARD_T, at.z), q: new Quaternion(), s: 1 }
    const scene = new Scene(), cards = new Map<string, Card>([['a', { view: v, t: 1, now: pose, front: { picture: { image: { width: 600, height: 840 } } as Texture, users: 1 } } as unknown as Card]])
    const h = new Holograms(scene, cards, ['creature'], () => {}, () => 0, () => beside, '', () => true, { home: reader, of: hd => SEAT[hd].yaw }, (w, own) => asideOf(o, SEAT[w.holder], w, own))
    const before = { ...options }; Object.assign(options, { calm: true, holograms: true, quality: 'high' }); h.sync(); h.update(0.05, new Vector3(0, 2, 5)); Object.assign(options, before)
    const paper = scene.children.find(m => m instanceof Mesh && m.material instanceof MeshLambertMaterial) as Mesh, across = Math.cos(SEAT[holder].yaw - reader) < 0
    return { at: paper.position.clone(), was: towards(pose, reader + Math.PI, across ? NOTE.theirs : NOTE.own) }
  }
  assert.ok(sheet(0, 'bench', pokemonSlots, 0).at.distanceTo(sheet(0, 'bench', pokemonSlots, 0).was) < 1e-9, 'your Bench stays in front of its card')
  assert.ok(sheet(1, 'active', pokemonSlots, 0).at.distanceTo(sheet(1, 'active', pokemonSlots, 0).was) < 1e-9, 'the Active of an opponent stays')
  assert.ok(sheet(0, 'active', ours, 0).at.distanceTo(sheet(0, 'active', ours, 0).was) < 1e-9, 'plugins without the flag keep their places')
  const own = sheet(0, 'active', pokemonSlots, 0); assert.ok(own.at.distanceTo(own.was) > 0.2, 'your own Active is beside it')
  const watched = sheet(1, 'active', pokemonSlots, Math.PI); assert.ok(watched.at.distanceTo(watched.was) > 0.2, 'who watches from behind a player sees the papers of that player beside the Active')
})
