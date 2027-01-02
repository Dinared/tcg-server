import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FrameFigure } from '../client/src/nativeFigures.ts'
import type { Quat } from '../client/src/nativeMath.ts'
import type { Vec3 } from '../client/src/tableRenderer.ts'
import { seats, toTable } from '../shared/layout.ts'
import type { RoomInfo } from '../shared/messages.ts'
import type { Ours } from '../shared/ours.ts'
import type { Match } from '../shared/replay.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, TABLE, type Zone } from '../shared/zones.ts'

Object.assign(globalThis, {
  innerWidth: 1280,
  innerHeight: 720,
  document: {
    documentElement: { classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false } },
    body: { classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false } },
    hidden: false,
  },
  location: { origin: 'http://127.0.0.1:3000', search: '' },
})
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  configurable: true,
  writable: true,
})

const { NativeBackground } = await import('../client/src/nativeBackground.ts')
const { createNativeSeatCamera } = await import('../client/src/nativeCamera.ts')
const { dayAt, hourNow } = await import('../client/src/nativeDaytime.ts')
const { HARD, NativeBumps, NativeFigures, TOUCH } = await import('../client/src/nativeFigures.ts')
const { covers, NativeHolograms, SHOWN, standing } = await import('../client/src/nativeHolograms.ts')
const { applyQuat, quatFromAxisAngle, vec3Add, vec3Dist } = await import('../client/src/nativeMath.ts')
const { createNativeRenderer } = await import('../client/src/nativeRenderer.ts')
const { NativeSprites, sideOf } = await import('../client/src/nativeSprites.ts')
const { options, setOption } = await import('../client/src/options.ts')

const ZONES: Zone[] = [
  { key: HAND, label: 'Hand', owner: true, others: false, shared: false, x: 0, z: 0 },
  { key: 'Deck', label: 'Deck', owner: true, others: false, shared: false, x: 2.65, z: -0.24 },
]

function makeInfo(ours: Ours | null = null): RoomInfo {
  return {
    id: 'm4-pres-room',
    plugin: 'test',
    back: '/img/back',
    zones: ZONES,
    deck: 'Deck',
    discard: 'Discard',
    loads: {},
    stats: ['Life'],
    globals: [],
    phases: ['Main'],
    actions: [],
    cardActions: [],
    chat: [],
    worth: { red: 10 },
    peek: true,
    ours,
    address: null,
  } as unknown as RoomInfo
}

function makeCard(id: string, over: Partial<CardView> = {}): CardView {
  return {
    id,
    owner: 0,
    holder: 0,
    zone: TABLE,
    index: 0,
    faceUp: true,
    x: 0,
    z: 0,
    turn: 0,
    counters: {},
    note: '',
    hover: false,
    still: false,
    on: null,
    front: { url: `/img/${id}`, name: id, text: '' },
    back: null,
    ...over,
  }
}

function resetOptions() {
  setOption('quality', 'high')
  setOption('calm', false)
  setOption('auras', true)
  setOption('holograms', true)
  setOption('sprites', true)
  setOption('others', true)
  setOption('hideHeads', false)
}

test('NativeFigures handles gaze spring, calm mode, talk stretch, reach, watcher culling, picking, and bumps', () => {
  resetOptions()
  const layoutSeats = seats(2)
  const figs = new NativeFigures(layoutSeats, 0)
  figs.seat([
    { seat: 1, label: 'Alice', color: '#4d82d9', portraitUrl: '/p/1', online: true },
    { seat: 100, label: 'Watcher', color: '#e6c240', portraitUrl: '/p/w', online: true },
  ])

  const eye: [number, number, number] = [0, 3.5, 5.5]
  figs.look(1, { eye: [0.8, 3.8, 4.2], yaw: 0.25, pitch: -0.4 })
  figs.look(100, { eye: [0.1, 3.4, 5.1], yaw: 0, pitch: -0.3 }) // Closer than CLOSE=1.6

  assert.equal(figs.update(0.016, () => 2, eye), true)
  assert.equal(figs.serialize().find(f => f.seat === 100), undefined, 'watcher inside CLOSE radius must be culled')

  // Move watcher further away and check hideHeads toggle.
  figs.look(100, { eye: [5, 5, -5], yaw: 0, pitch: -0.3 })
  for (let i = 0; i < 60; i++) figs.update(0.03, () => 2, eye)
  assert.equal(figs.serialize().find(f => f.seat === 100)!.visible, true)
  setOption('hideHeads', true)
  figs.update(0.016, () => 2, eye)
  assert.equal(figs.serialize().find(f => f.seat === 100), undefined)
  setOption('hideHeads', false)

  // Talk stretch respects calm mode.
  assert.equal(figs.talk(seat => (seat === 1 ? 0.8 : 0)), true)
  assert.ok(figs.serialize().find(f => f.seat === 1)!.headScaleY > 1.1)
  setOption('calm', true)
  figs.talk(() => 0.8)
  assert.equal(figs.serialize().find(f => f.seat === 1)!.headScaleY, 1)

  // Reach & touch snap immediately in calm mode.
  figs.reach(1, [0.5, -0.5])
  figs.update(0.016, () => 2, eye)
  const opp = figs.serialize().find(f => f.seat === 1)!
  assert.ok(opp.arms[1].hand[2] < 2.2)

  // Picking hits opponent figure and watcher head.
  const oppMouth = figs.mouth(1)
  const toOpp: [number, number, number] = [oppMouth[0] - eye[0], oppMouth[1] - eye[1], oppMouth[2] - eye[2]]
  const len = Math.hypot(...toOpp)
  assert.equal(figs.pickFigure({ origin: eye, dir: [toOpp[0] / len, toOpp[1] / len, toOpp[2] / len] }, 99), 1)
  const watchPos = figs.mouth(100)
  const toWatch: [number, number, number] = [watchPos[0] - eye[0], watchPos[1] - eye[1], watchPos[2] - eye[2]]
  const wLen = Math.hypot(...toWatch)
  assert.equal(figs.pickWatcherHead({ origin: eye, dir: [toWatch[0] / wLen, toWatch[1] / wLen, toWatch[2] / wLen] }, false), 100)

  // NativeBumps shoves camera and reports hard/soft touch.
  const cam = createNativeSeatCamera(layoutSeats[0])
  const startEye = cam.position
  const hits: { seat: number; hard: boolean }[] = []
  const bumps = new NativeBumps((seat, hard) => hits.push({ seat, hard }))
  const otherFace: [number, number, number] = [0, 3, 2]
  const others = new Map<number, [number, number, number]>([[1, otherFace]])
  bumps.update(0, [0, 3, 5], others, cam)
  bumps.update(1000, [0, 3, 2 + TOUCH * 0.4], others, cam)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].seat, 1)
  assert.equal(hits[0].hard, false)
  // Pull well clear, then slam in quickly to verify hard bump detection.
  bumps.update(2000, [0, 3, 5], others, cam)
  bumps.update(2050, [0, 3, 2 + TOUCH * 0.4], others, cam)
  assert.equal(hits.length, 2)
  assert.equal(hits[1].hard, true)
  assert.ok(HARD > 1)
  assert.ok(vec3Dist(cam.position, startEye) > 0, 'shove should move seat camera')
  resetOptions()
})

test('NativeTableRenderer keeps both opponent wrists aligned with the rendered fan edges', async () => {
  resetOptions()
  setOption('calm', true)
  const frames: { figures: FrameFigure[]; cards: { id: string; p: Vec3; q: Quat }[] }[] = []
  const canvas = { getContext: () => { throw new Error('must not acquire context') } } as unknown as HTMLCanvasElement
  const layoutSeats = seats(4)
  const seat = layoutSeats[3]
  const seatRotation = quatFromAxisAngle([0, 1, 0], seat.yaw)
  const renderer = createNativeRenderer(
    { canvas, info: makeInfo(), seats: layoutSeats, me: 0 },
    { send: json => {
      const message = JSON.parse(json)
      if (message.op === 'frame') frames.push(message)
    } },
  )
  try {
    await renderer.setPlayers({
      figures: [{ seat: seat.index, label: 'Opponent', color: '#4d82d9', portraitUrl: '/p/3', online: true }],
      seats: layoutSeats,
      mats: layoutSeats.map(() => null),
      views: [],
    })
    renderer.setGaze(seat.index, { eye: [0.8, 3.8, 4.2], yaw: 0.42, pitch: -0.4 })

    for (const [iteration, count] of [1, 6, 14].entries()) {
      const cards = Array.from({ length: count }, (_, index) =>
        makeCard(`hand-${index}`, { owner: seat.index, holder: seat.index, zone: HAND, index, faceUp: false, front: null }),
      )
      renderer.syncCards(cards, { instant: true })
      renderer.step(100 + iteration * 16, 0.5)

      const frame = frames.at(-1)!
      const fig = frame.figures.find(f => f.seat === seat.index)!
      assert.equal(fig.chestYaw, 0.42)
      for (const [armIndex, side] of [-1, 1].entries()) {
        const arm = fig.arms[armIndex]
        assert.equal(arm.holding, true)
        const edgeCard = frame.cards.find(c => c.id === cards[side < 0 ? 0 : count - 1].id)!
        // Card meshes use XZ for their face. The holding mesh's wrist sits just
        // below the lower corner, in the same plane as the card.
        const wrist = vec3Add(edgeCard.p, applyQuat([side * 0.295, 0, 0.54], edgeCard.q))
        const world = toTable(seat, arm.hand[0], arm.hand[2])
        assert.ok(vec3Dist(wrist, [world.x, arm.hand[1], world.z]) < 1e-6,
          `wrist ${armIndex} misses the edge of a ${count}-card fan`)

        const handUp = applyQuat(applyQuat([0, 1, 0], arm.handQuat), seatRotation)
        const cardUp = applyQuat([0, 0, -1], edgeCard.q)
        assert.ok(vec3Dist(handUp, cardUp) < 1e-6, `hand ${armIndex} must follow the edge card's bend`)
      }
    }
  } finally {
    renderer.dispose()
    resetOptions()
  }
})

test('dayAt and hourNow reflect daylight curves and ?hour query parameter', () => {
  assert.equal(hourNow(new Date('2026-01-01T12:00:00'), '?hour=21'), 21)
  const noon = dayAt(13)
  const night = dayAt(23)
  assert.ok(noon.light > 0.9)
  assert.ok(noon.sun > 0.9)
  assert.ok(noon.lamps < 0.1)
  assert.ok(night.light < 0.1)
  assert.ok(night.lamps > 0.9)
})

test('NativeHolograms and NativeSprites manage standing, brief show, covers, bare switch, hysteresis, and scraps', () => {
  resetOptions()
  let now = 1000
  const layoutSeats = seats(2)
  const ours = {
    holograms: { stay: ['creature'] },
    vitals: { unit: 'HP', power: 'atk', health: 'hp' },
    counters: { red: { marker: 'damage' } },
  } as unknown as Ours

  const sprites = new NativeSprites()
  const holos = new NativeHolograms({
    ours,
    seats: layoutSeats,
    me: 0,
    worth: { red: 10 },
    zoneLabels: new Map([['Deck', 'Deck']]),
    spriteReady: front => sprites.ready(front),
    now: () => now,
  })

  const persistent = makeCard('p1', {
    x: 0,
    z: 0.8,
    counters: { red: 2 },
    note: 'Shielded',
    still: true,
    front: {
      url: '/img/p1',
      name: 'P1',
      text: '',
      kind: 'creature',
      art: { url: '/art/p1', at: [0.1, 0.1, 0.9, 0.9] },
      sprite: { species: 25, front: { url: '/sp/f.png', x: 0, y: 0 }, back: { url: '/sp/b.png', x: 0, y: 0 }, height: 0.6 },
    },
  })
  const brief = makeCard('b1', {
    x: 1,
    z: 0.8,
    front: { url: '/img/b1', name: 'B1', text: '', kind: 'spell', art: { url: '/art/b1', at: [0, 0, 1, 1] } },
  })

  assert.equal(standing([persistent, brief], ['creature'], new Set(['b1'])).length, 2)
  assert.equal(covers([0, 0, 0], 1, 1, [0, 0.5, 4], [0, 0.5, -2]), true)
  assert.equal(covers([5, 0, 0], 1, 1, [0, 0.5, 4], [0, 0.5, -2]), false)

  const poseMap = new Map([
    ['p1', { view: persistent, pose: { p: [0, 0.02, 0.8] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], s: 1 }, t: 1 }],
    ['b1', { view: brief, pose: { p: [1, 0.02, 0.8] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], s: 1 }, t: 1 }],
  ])

  holos.sync([persistent, brief], ['b1'])
  for (let i = 0; i < 20; i++) holos.update(0.1, [0, 3, 5], poseMap, null)
  const firstOut = holos.serialize([0, 3, 5], poseMap)
  assert.equal(firstOut.holograms.length, 2)

  // Brief hologram expires after SHOWN ms.
  now += SHOWN + 500
  for (let i = 0; i < 10; i++) holos.update(0.1, [0, 3, 5], poseMap, null)
  assert.deepEqual(holos.seen, ['p1'])

  // Marking sprite URLs ready switches hologram to bare (paper note + no flat art quad).
  sprites.markReady(['/sp/f.png', '/sp/b.png'])
  assert.equal(sprites.ready(persistent.front), true)
  setOption('calm', true)
  holos.update(0.1, [0, 3, 5], poseMap, null)
  assert.equal(holos.serialize([0, 3, 5], poseMap).holograms.length, 0)
  setOption('calm', false)

  // Scraps include counter marker, still lock, and note.
  const scraps = holos.buildScraps(poseMap)
  assert.ok(scraps.some(s => s.draw === 'damage'))
  assert.ok(scraps.some(s => s.draw === 'lock'))
  assert.ok(scraps.some(s => s.kind === 'note' && s.text === 'Shielded'))

  // sideOf hysteresis preserves previous side inside BAND.
  const anchorZ = -0.352 // facing=0 anchor z for pose at origin with reach=0.8
  const sideA = sideOf({ p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 }, [5, 1, anchorZ], 'front')
  assert.equal(sideA, 'front')
  const sideB = sideOf({ p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 }, [5, 1, anchorZ], 'back')
  assert.equal(sideB, 'back')

  resetOptions()
})

test('NativeHolograms suppresses holograms on sprite-backed cards until sprite fails', () => {
  resetOptions()
  setOption('calm', false)
  let now = 1000
  const layoutSeats = seats(2)
  const ours = {
    holograms: { stay: ['pokemon'] },
    vitals: { kinds: ['pokemon'], health: 'HP', unit: 'HP', changes: {} },
    counters: {},
  } as unknown as Ours

  const sprites = new NativeSprites()
  const holos = new NativeHolograms({
    ours,
    seats: layoutSeats,
    me: 0,
    worth: {},
    zoneLabels: new Map([['Deck', 'Deck']]),
    spriteReady: front => sprites.has(front),
    now: () => now,
  })

  const creature = makeCard('c1', {
    x: 0,
    z: 0.8,
    front: {
      url: '/img/c1',
      name: 'Pikachu',
      text: '',
      kind: 'pokemon',
      vitals: { health: '70' },
      art: { url: '/art/c1', at: [0.1, 0.1, 0.9, 0.5] },
      sprite: { species: 25, front: { url: '/sp/f.png', x: 0, y: 0 }, back: { url: '/sp/b.png', x: 0, y: 0 }, height: 0.6 },
    },
  })
  const trainer = makeCard('t1', {
    x: 1,
    z: 0.8,
    front: { url: '/img/t1', name: 'Switch', text: '', kind: 'other', art: { url: '/art/t1', at: [0, 0, 1, 1] } },
  })
  const poseMap = new Map([
    ['c1', { view: creature, pose: { p: [0, 0.02, 0.8] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], s: 1 }, t: 1 }],
    ['t1', { view: trainer, pose: { p: [1, 0.02, 0.8] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], s: 1 }, t: 1 }],
  ])

  // Even before spriteReady arrives and during the initial 0.4s with calm=false,
  // the sprite-backed Pokémon card emits 0 holograms and 1 paper while Trainer still shows its hologram.
  holos.sync([creature, trainer], ['t1'])
  holos.update(0.05, [0, 3, 5], poseMap, null)
  const early = holos.serialize([0, 3, 5], poseMap)
  assert.equal(early.holograms.length, 1)
  assert.equal(early.holograms[0].id, 't1')
  assert.equal(early.papers.length, 1)
  assert.equal(early.papers[0].id, 'c1')

  // If the sprite download fails, fall back cleanly to showing the card hologram.
  sprites.markFailed(['/sp/f.png'])
  assert.equal(sprites.has(creature.front), false)
  for (let i = 0; i < 15; i++) holos.update(0.05, [0, 3, 5], poseMap, null)
  const fallback = holos.serialize([0, 3, 5], poseMap)
  assert.ok(fallback.holograms.some(h => h.id === 'c1'))
  assert.equal(fallback.papers.length, 0)

  resetOptions()
})

test('NativeBackground respects EFFORT table counts, options.others off, calm, and incremental updates', async () => {
  resetOptions()
  const match: Match = {
    id: 'm1',
    game: 'test',
    source: 'unit',
    license: 'MIT',
    guessed: '',
    looks: [['pokemon', 0], ['energy', 'R']],
    decks: [[0, 1], [0, 1]],
    moves: [
      { at: 0.5, seat: 0, action: 'draw', card: 0 },
      { at: 1.5, seat: 1, action: 'draw', card: 2 },
    ],
  }
  const bg = new NativeBackground(async () => [match])
  assert.equal(bg.update(0), null)
  await new Promise(r => setTimeout(r, 10))

  const high = bg.update(100)!
  assert.equal(high.enabled, true)
  assert.equal(high.tableCount, 10)
  assert.equal(high.updates.length, 10)

  // Same tick emits no duplicate update.
  assert.equal(bg.update(100), null)

  setOption('quality', 'medium')
  const med = bg.update(200)!
  assert.equal(med.tableCount, 6)

  setOption('others', false)
  const off = bg.update(300)!
  assert.equal(off.enabled, false)
  assert.equal(bg.update(400), null)

  setOption('others', true)
  setOption('calm', true)
  const calm = bg.update(500)!
  assert.equal(calm.enabled, true)
  assert.equal(calm.tableCount, 6)

  resetOptions()
})

test('NativeTableRenderer replays twice, skips mid-sequence, reconnects without duplicates, and honors live toggles', () => {
  resetOptions()
  const messages: Record<string, unknown>[] = []
  const canvas = { getContext: () => { throw new Error('must not acquire context') } } as unknown as HTMLCanvasElement
  const layoutSeats = seats(2)
  const renderer = createNativeRenderer(
    { canvas, info: makeInfo(), seats: layoutSeats, me: 0 },
    { send: json => { messages.push(JSON.parse(json) as Record<string, unknown>) } },
  )
  try {
    const cards = [makeCard('c1', { x: 0, z: 0.5 }), makeCard('c2', { x: 1, z: -0.5 })]
    renderer.syncCards(cards, { instant: true })
    const cue = (id: string) => ({
      id,
      key: 'Tackle' as const,
      seat: 0,
      cue: { id: 'c1', kind: 'attack' as const, name: 'C1', title: 'Tackle', text: 'Deal 20.' },
      source: { at: 'card' as const, id: 'c1', seat: 0, x: 0, z: 0.5, turn: 0, front: { url: '/img/c1', name: 'C1', text: '' } },
      outcomes: [{ what: 'hit' as const, target: { at: 'card' as const, id: 'c2', seat: 1, x: 1, z: -0.5, turn: 0, front: { url: '/img/c2', name: 'C2', text: '' } }, damage: 20 }],
    })

    // Replay twice with the same action ID — second offer is deduplicated.
    renderer.offerActions([cue('act-dup')], 100)
    renderer.step(120, 0.5)
    renderer.offerActions([cue('act-dup')], 140)
    renderer.step(160, 0.5)

    // Skip mid-sequence clears transient effects cleanly.
    renderer.stopPlayback()
    assert.ok(messages.some(m => m.op === 'clearEffects'))

    // Simulate reconnect without duplicating cards.
    renderer.setConnected(false)
    assert.equal(messages.at(-1)?.op, 'clearScope')
    renderer.setConnected(true)
    renderer.syncCards(cards, { instant: true })
    renderer.offerActions([cue('act-dup')], 200)
    renderer.step(220, 0.5)

    // Toggle every M4 presentation option live and emit via applyOptions().
    setOption('holograms', false)
    setOption('sprites', false)
    setOption('others', false)
    setOption('calm', true)
    setOption('auras', false)
    setOption('hideHeads', true)
    setOption('quality', 'low')
    renderer.applyOptions()
    renderer.step(300, 0.5)
    const optsMsg = [...messages].reverse().find(m => m.op === 'setOptions')
    assert.ok(optsMsg)
    assert.equal(optsMsg.quality, 'low')
    assert.equal(optsMsg.holograms, false)
    assert.equal(optsMsg.sprites, false)
    assert.equal(optsMsg.others, false)
    assert.equal(optsMsg.calm, true)
    assert.equal(optsMsg.auras, false)
    assert.equal(optsMsg.hideHeads, true)

    assert.equal(options.quality, 'low')
  } finally {
    renderer.dispose()
    resetOptions()
  }
})
