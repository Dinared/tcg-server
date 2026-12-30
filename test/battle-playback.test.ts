import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Quaternion, Scene, Texture, Vector3 } from 'three'
import type { BattleAction } from '../shared/battle.ts'
import { ActionCam, HOLD_MS, TRAVEL_MS, type CardPose } from '../client/src/actionCam.ts'
import { SeatCamera } from '../client/src/camera.ts'
import { Playback, type PlaybackParts } from '../client/src/battle/playback.ts'
import type { Cast, Marker, Timeline } from '../client/src/battle/types.ts'
import { CARD_T, seats, toTable } from '../shared/layout.ts'
import type { ActionCue } from '../shared/messages.ts'

// The page is not drawn here; the table is built without one.
const brush: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : brush), apply: () => brush, set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => brush }) } })
const { CardTable } = await import('../client/src/cards.ts')

const UP = new Vector3(0, 1, 0)
const SEAT = seats(4)
const pose = (x: number, z: number): CardPose => ({ p: new Vector3(x, CARD_T, z), q: new Quaternion(), s: 1 })
const cue = (id: string): ActionCue => ({ id, kind: 'attack', name: 'Ram', title: 'Ram', text: 'Some text' })
const front = { url: '', name: 'Ram', text: '' }
/** The id of the close look on the screen, read through a call so that the type is not narrowed. */
const shownOf = (cam: ActionCam) => cam.shown?.id

/** An action of the card `src` at the seat's own mat, with a target `dst` on the same mat. */
function act(id: string, src = 'src', seat = 0, dst?: string): BattleAction {
  const place = (cardId: string, z: number) => { const at = toTable(SEAT[seat], 0, z); return { at: 'card' as const, id: cardId, seat, x: at.x, z: at.z, turn: 0, front } }
  return { id, key: 'RCL_002/Ram', seat, cue: cue(src), source: place(src, 0.8), outcomes: dst ? [{ what: 'hit', target: place(dst, -0.8), damage: 30 }] : [] }
}
/** A timeline of `length` ms that moves the card `motion` (if any) and passes markers at the given times. */
function timeline(length: number, marks: number[] = [], motion?: string): Timeline {
  const at = seats(4)[0], a = toTable(at, 0, 0.8), b = toTable(at, 0, -0.8)
  return {
    length, bounds: [new Vector3(a.x, CARD_T, a.z), new Vector3(b.x, CARD_T, b.z)],
    motions: motion ? [{ id: motion, from: 0, to: length, sample: (ms, out) => { out.p.set(a.x + ms / length * 0.2, CARD_T, a.z); out.q.identity(); out.s = 1 } }] : [],
    props: [], markers: marks.map((t): Marker => ({ at: t })),
  }
}

/** A rig with a seat, its camera, a stage that keeps every marker it passes, and copies of cards that are kept by id. */
function rig(opts: { eligible?: boolean; timelines?: Record<string, Timeline>; seat?: number } = {}) {
  const mine = SEAT[opts.seat ?? 0], seat = new SeatCamera(mine)
  for (let i = 0; i < 400; i++) seat.update(1 / 60)
  const state = { eligible: opts.eligible ?? true, gone: new Set<string>() }
  // A close look at an ordinary cue reads the card it is about: here one that stands on the mat.
  const cam = new ActionCam({ base: seat.cam, eligible: () => state.eligible && seat.ready, pose: () => pose(mine.x, mine.z) })
  const shows: { id: string; before: number; ms: number }[] = [], fired: { id: string; at: number }[] = [], pretended = new Map<string, CardPose>(), clears = { n: 0 }, built: string[] = []
  const timelines = opts.timelines ?? {}
  /** Which action a timeline belongs to, so that what the stage shows is known. */
  const owner = new Map<Timeline, string>()
  const stage = {
    show(line: Timeline, before: number, ms: number) {
      const id = owner.get(line) ?? '?'
      shows.push({ id, before, ms })
      for (const m of line.markers) if (m.at > before && m.at <= ms) fired.push({ id, at: m.at })
    },
    clear() { clears.n++ },
  }
  const parts: PlaybackParts = {
    stage, camera: cam,
    cast: (a: BattleAction): Cast | null => (a.id === 'nothing' ? null : { action: a, source: pose(0, 0), at: () => pose(0, 0), calm: false }),
    pretend: (id, p) => { if (p) pretended.set(id, p); else pretended.delete(id) },
    live: () => pose(0, 0), gone: id => state.gone.has(id),
    animate: (c: Cast) => { built.push(c.action.id); const tl = timelines[c.action.id] ?? timeline(1000); owner.set(tl, c.action.id); return tl },
  }
  const pb = new Playback(parts)
  /** The camera, then playback, then the camera again: a shot that playback starts is placed in the same frame. */
  const tick = (t: number) => { cam.update(t); const busy = pb.update(t); cam.update(t); return busy }
  return { seat, cam, pb, state, shows, fired, pretended, clears, built, tick }
}

test('a short animation holds four seconds after the entry and then returns to the exact seat', () => {
  const r = rig({ timelines: { a: timeline(1200, [0, 600]) } })
  r.pb.offer([act('a')], 0)
  assert.equal(r.tick(0), true); assert.equal(r.cam.phase, 'entering')
  assert.equal(r.tick(TRAVEL_MS - 1), true); assert.equal(r.fired.length, 0, 'nothing plays during the entry')
  assert.equal(r.tick(TRAVEL_MS), true); assert.equal(r.cam.phase, 'holding')
  assert.equal(r.tick(TRAVEL_MS + HOLD_MS - 1), true); assert.equal(r.cam.phase, 'holding')
  assert.equal(r.tick(TRAVEL_MS + HOLD_MS), false, 'playback is over at the end of the hold'); assert.equal(r.cam.phase, 'returning')
  assert.equal(r.fired.length, 2)
  r.tick(TRAVEL_MS + HOLD_MS + TRAVEL_MS); assert.equal(r.cam.active, false)
  assert.equal(r.cam.view, r.seat.cam)
})

test('a long animation holds for its own length, and the return begins when it is over', () => {
  const r = rig({ timelines: { a: timeline(5500, [0]) } })
  r.pb.offer([act('a')], 0); r.tick(0)
  const end = TRAVEL_MS + 5500
  r.tick(end - 1); assert.equal(r.cam.phase, 'holding')
  assert.equal(r.tick(end), false); assert.equal(r.cam.phase, 'returning', 'the return starts at the real end of the animation')
  r.tick(end + TRAVEL_MS / 2); assert.notEqual(r.cam.view, r.seat.cam, 'the return is still travelling')
  r.tick(end + TRAVEL_MS); assert.equal(r.cam.view, r.seat.cam)
})

test('the return lands exactly on the camera of the seat, from the seat of the other side too', () => {
  for (const seat of [0, 2]) {
    const r = rig({ seat, timelines: { a: timeline(1200) } })
    const at = r.seat.cam.position.clone(), turn = r.seat.cam.quaternion.clone()
    r.pb.offer([act('a', 'src', seat)], 0); r.tick(0); r.tick(TRAVEL_MS + HOLD_MS)
    r.tick(TRAVEL_MS + HOLD_MS + TRAVEL_MS)
    assert.equal(r.cam.view, r.seat.cam)
    assert.deepEqual(r.seat.cam.position.toArray(), at.toArray()); assert.deepEqual(r.seat.cam.quaternion.toArray(), turn.toArray())
  }
})

test('three queued actions play in order, one after another', () => {
  const r = rig({ timelines: { a: timeline(1000, [0]), b: timeline(1000, [0]), c: timeline(1000, [0]) } })
  r.pb.offer([act('a', 'a'), act('b', 'b'), act('c', 'c')], 0)
  const starts: string[] = []
  for (let t = 0; t <= 20000; t += 50) {
    const before = r.fired.length
    r.tick(t)
    if (r.fired.length > before) starts.push(r.fired.at(-1)!.id + '@' + t)
  }
  assert.deepEqual(r.built, ['a', 'b', 'c'])
  assert.deepEqual(starts.map(s => s.split('@')[0]), ['a', 'b', 'c'])
  const at = (s: string) => Number(starts.find(x => x.startsWith(s + '@'))!.split('@')[1])
  assert.ok(Math.abs(at('a') - TRAVEL_MS) <= 50, 'the first starts with its entry')
  assert.ok(Math.abs(at('b') - (TRAVEL_MS + HOLD_MS + TRAVEL_MS)) <= 50, 'the second starts with its entry, after the first is over')
  assert.ok(Math.abs(at('c') - (2 * (TRAVEL_MS + HOLD_MS + TRAVEL_MS) - TRAVEL_MS)) <= 50 + 1, 'the third likewise')
})

test('an ordinary close look offered in between waits for the animations in front of it', () => {
  const r = rig({ timelines: { a: timeline(1000) } })
  r.pb.offer([act('a')], 0); r.tick(0); r.tick(500)
  r.pb.cue(cue('plain'), 500)
  r.tick(1000); assert.equal(r.cam.shown?.id, 'src', 'the animation still shows')
  r.tick(TRAVEL_MS + HOLD_MS - 1); assert.equal(r.cam.shown?.id, 'src')
  r.tick(TRAVEL_MS + HOLD_MS); assert.equal(r.cam.shown, null, 'the look waits until the animation is over')
  r.tick(2 * TRAVEL_MS + HOLD_MS); assert.equal(shownOf(r.cam), 'plain')
})

test('a late frame still plays every marker once, in order, and ends where it should', () => {
  const marks = [0, 300, 1000, 4000, 5500]
  const r = rig({ timelines: { a: timeline(5500, marks) } })
  r.pb.offer([act('a')], 0)
  const times = [0]; for (let t = 16; t <= 2000; t += 16) times.push(t)
  times.push(12000); for (let t = 12016; t <= 14000; t += 16) times.push(t)
  for (const t of times) r.tick(t)
  assert.deepEqual(r.fired.map(f => f.at), marks, 'each marker passed once, in order')
  assert.equal(r.shows[0].before, -1, 'the first call starts from nothing')
  for (let i = 1; i < r.shows.length; i++) assert.equal(r.shows[i].before, r.shows[i - 1].ms, 'the times are continuous')
  assert.equal(r.pb.busy, false)
  assert.equal(r.cam.view, r.seat.cam, 'the camera is back in the seat')
})

test('dismissing mid-animation lets the camera go at once; the effect finishes and the shot is not reopened', () => {
  const r = rig({ timelines: { a: timeline(3000, [0, 2500]) } })
  r.pb.offer([act('a')], 0); r.tick(0); r.tick(1000)
  assert.equal(r.cam.shown?.id, 'src')
  r.pb.release(1000)
  assert.equal(r.cam.active, false); assert.equal(r.cam.view, r.seat.cam, 'the seat is back at once')
  assert.equal(r.tick(1500), true); assert.equal(r.cam.active, false, 'not reopened')
  assert.equal(r.tick(2000), true); assert.equal(r.cam.active, false)
  assert.equal(r.tick(TRAVEL_MS + 3000), false)
  assert.deepEqual(r.fired.map(f => f.at), [0, 2500], 'the markers still play')
  assert.equal(r.cam.active, false)
})

test('a prompt that lets the camera go in the middle of the animation does the same', () => {
  const r = rig({ timelines: { a: timeline(2000, [0]) } })
  r.pb.offer([act('a')], 0); r.tick(0); r.tick(800)
  r.state.eligible = false; r.cam.update(900)
  assert.equal(r.cam.active, false, 'the camera stopped on its own when it was no longer allowed')
  assert.equal(r.tick(900), true)
  r.state.eligible = true; r.tick(1000); assert.equal(r.cam.active, false, 'not reopened when the prompt is gone')
  assert.equal(r.tick(TRAVEL_MS + 2000), false)
})

test('an animation that cannot take the camera plays at once in the table view', () => {
  const r = rig({ eligible: false, timelines: { a: timeline(1000, [0, 400]) } })
  r.pb.offer([act('a')], 500)
  assert.equal(r.tick(500), true); assert.equal(r.cam.active, false); assert.equal(r.cam.view, r.seat.cam)
  assert.deepEqual(r.shows.map(s => s.ms), [0], 'it starts at once')
  r.tick(1000); assert.deepEqual(r.fired.map(f => f.at), [0, 400])
  assert.equal(r.tick(1500), false, 'it is over when its length is over')
})

test('a resize refits the points: all of them stay in the picture', () => {
  const r = rig({ timelines: { a: timeline(1200) } })
  r.pb.offer([act('a')], 0); r.tick(0); r.tick(TRAVEL_MS)
  let t = TRAVEL_MS
  for (const aspect of [16 / 9, 4 / 3, 9 / 16, 16 / 9]) {
    r.seat.cam.aspect = aspect; r.seat.cam.updateProjectionMatrix(); r.tick(t += 100)
    const H = 900, W = Math.round(H * aspect), box = r.cam.box(W, H)
    assert.ok(box, `the points are on screen at ${aspect}`)
    assert.ok(box.left >= W * (aspect < 1 ? 0.05 : 0.5) - 1e-6 && box.right <= W * 0.95 + 1e-6, `across at ${aspect}`)
    assert.ok(box.top >= H * 0.08 - 1e-6 && box.bottom <= H * 0.92 + 1e-6, `up at ${aspect}`)
  }
})

test('stop leaves no card drawn elsewhere and clears the stage', () => {
  const r = rig({ timelines: { a: timeline(3000, [0], 'src') } })
  r.pb.offer([act('a', 'src', 0, 'dst')], 0); r.tick(0); r.tick(500)
  assert.ok(r.pretended.has('src'), 'the mover is drawn where it is moving')
  r.pb.stop()
  assert.equal(r.pretended.size, 0); assert.equal(r.clears.n, 1); assert.equal(r.cam.active, false); assert.equal(r.pb.busy, false)
})

test('an action offered twice plays once', () => {
  const r = rig({ timelines: { a: timeline(1000, [0]) } })
  r.pb.offer([act('a'), act('a')], 0); r.pb.offer([act('a')], 10)
  for (let t = 0; t < 6000; t += 50) r.tick(t)
  assert.deepEqual(r.built, ['a'])
  assert.equal(r.fired.length, 1)
})

test('an action whose source is no longer allowed is dropped, and the others still play', () => {
  const r = rig({ timelines: { b: timeline(500, [0]) } })
  r.pb.offer([act('nothing'), act('b')], 0)
  for (let t = 0; t < 2000; t += 50) r.tick(t)
  assert.deepEqual(r.built, ['b'])
})

test('a motion ends where the card is: its last part blends into the live pose, then the copy is given back', () => {
  const line = timeline(1000, [], 'src'), r = rig({ timelines: { a: line } })
  r.pb.offer([act('a')], 0); r.tick(0)
  r.tick(TRAVEL_MS + 700)
  const near = r.pretended.get('src')!
  assert.ok(near.p.x > 0, 'the copy is moving')
  r.tick(TRAVEL_MS + 1000)
  assert.equal(r.pretended.has('src'), false, 'the copy is given back when the motion ends')
})

test('a motion blends into the live pose at its end', () => {
  const line = timeline(1000, [], 'src')
  const r = rig({ timelines: { a: line } })
  const live = pose(0.1234, 0.0)
  ;(r.pb as unknown as { parts: PlaybackParts }).parts.live = () => live
  r.pb.offer([act('a')], 0); r.tick(0)
  r.tick(TRAVEL_MS + 999)
  assert.ok(Math.abs(r.pretended.get('src')!.p.x - 0.1234) < 0.01, `ends on the card: ${r.pretended.get('src')!.p.x}`)
})

test('the same action at the same time takes the camera only once', () => {
  const r = rig({ timelines: { a: timeline(1000) } })
  r.pb.offer([act('a')], 0); r.pb.offer([act('a')], 0); r.tick(0)
  assert.equal(r.cam.shown, null); assert.equal(r.cam.phase, 'entering'); assert.deepEqual(r.built, ['a'])
})

test('an ordinary close look coalesces with the one before it when both wait', () => {
  const r = rig({ timelines: { a: timeline(1000) } })
  r.pb.offer([act('a')], 0); r.tick(0)
  r.pb.cue(cue('one'), 10); r.pb.cue(cue('two'), 20)
  r.tick(TRAVEL_MS + 1000); r.tick(2 * TRAVEL_MS + HOLD_MS + 1000)
  assert.equal(r.cam.shown?.id, 'two')
})

/** A card table with a seat's cards, for the copies that playback draws. */
test('pretend changes only what is drawn: the card keeps its place, and giving it back restores it exactly', () => {
  const zones = [{ key: 'Deck', label: 'Deck', owner: false, others: false, shared: false, x: 0, z: 0 }]
  const table = new CardTable(new Scene(), SEAT, 0, new PerspectiveCamera(), new Texture(), 100, { zones, worth: {}, cardActions: [], ours: null }, () => ({ p: new Vector3(), q: new Quaternion() }))
  const at = toTable(SEAT[0], 0.3, 0.2)
  const view = { id: 'card', owner: 0, holder: 0, zone: 'table', index: 0, faceUp: true, front, x: at.x, z: at.z, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, under: false, back: null } as unknown as Parameters<typeof table.sync>[0][number]
  table.sync([view], { instant: true }); table.update(1)
  const card = table.cards.get('card')!, now = card.now.p.clone(), mesh = card.mesh!
  const before = mesh.matrix.clone()
  const scene = (table as unknown as { scene: Scene }).scene, count = scene.children.length
  table.pretend('card', { p: new Vector3(1, 0.5, 1), q: new Quaternion(), s: 1 })
  table.update(0)
  assert.notDeepEqual(mesh.matrix.toArray(), before.toArray(), 'the copy is drawn at the pose')
  assert.deepEqual(card.now.p.toArray(), now.toArray(), 'the card itself did not move')
  assert.equal(table.pretending, true)
  table.pretend('card', null); table.update(0)
  assert.deepEqual(mesh.matrix.toArray(), before.toArray(), 'given back exactly')
  assert.equal(table.pretending, false)
  // A card that is not on the table is drawn as a copy, and the copy goes away with the pose.
  table.pretend('gone', { p: new Vector3(-1, 0.1, -1), q: new Quaternion(), s: 1 }, front)
  table.update(0)
  assert.equal(scene.children.length, count + 1, 'a copy of the front is drawn')
  table.pretend('gone', null); table.update(0)
  assert.equal(scene.children.length, count, 'the copy is removed')
  assert.equal(table.pretending, false)
})

test('an action after an ordinary close look waits for all of its hold, and has a shot of its own', () => {
  const r = rig({ timelines: { a: timeline(1000, [0]) } }), end = TRAVEL_MS + HOLD_MS
  r.pb.cue(cue('look'), 0); r.pb.offer([act('a')], 0); r.tick(0); assert.equal(r.cam.phase, 'entering')
  r.tick(end - 1); assert.equal(r.cam.phase, 'holding'); assert.equal(r.built.length, 0)
  r.tick(end); assert.deepEqual(r.built, ['a']); assert.equal(r.cam.phase, 'entering'); assert.equal(r.fired.length, 0)
  r.tick(end + TRAVEL_MS); assert.equal(shownOf(r.cam), 'src'); assert.equal(r.fired.length, 1)
})
test('cards that have left the table stay in the picture from the first moment to the last', () => {
  const r = rig({ timelines: { a: timeline(1000) } }); r.state.gone.add('src').add('dst')
  r.pb.offer([act('a', 'src', 0, 'dst')], 0); r.tick(0); assert.deepEqual([...r.pretended.keys()], ['src', 'dst'])
  r.tick(TRAVEL_MS + HOLD_MS - 1); assert.equal(r.pretended.size, 2); r.tick(TRAVEL_MS + HOLD_MS); assert.equal(r.pretended.size, 0)
})
test('the participants of the animation that plays are its source, its targets and the cards that move, and none when nothing plays', () => {
  const r = rig({ timelines: { a: timeline(1000, [], 'src') } }); assert.equal(r.pb.participants, null)
  r.pb.offer([act('a', 'src', 0, 'dst')], 0); r.tick(0); assert.deepEqual([...r.pb.participants!].sort(), ['dst', 'src'])
  r.tick(TRAVEL_MS + HOLD_MS); assert.equal(r.pb.participants, null, 'over, nobody takes part')
  r.pb.cue(cue('look'), 0); r.tick(TRAVEL_MS + HOLD_MS + 1000); assert.equal(r.pb.participants, null, 'an ordinary close look has no animation')
})
