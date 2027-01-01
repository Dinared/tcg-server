import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD_T, seats } from '../shared/layout.ts'
import type { RoomInfo } from '../shared/messages.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, TABLE, type Zone } from '../shared/zones.ts'

Object.assign(globalThis, {
  innerWidth: 1280,
  innerHeight: 720,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  document: {
    documentElement: { classList: { add() {} } },
  },
  location: { origin: 'http://127.0.0.1:3000' },
})

const { createNativeFlyCamera, createNativeSeatCamera } = await import('../client/src/nativeCamera.ts')
const { createNativeRenderer } = await import('../client/src/nativeRenderer.ts')

const ZONES: Zone[] = [
  { key: HAND, label: 'Hand', owner: true, others: false, shared: false, x: 0, z: 0 },
  { key: 'Deck', label: 'Deck', owner: true, others: false, shared: false, x: 2.65, z: -0.24 },
  { key: 'Discard', label: 'Discard', owner: true, others: false, shared: false, x: 2.65, z: 0.7 },
]

function makeInfo(): RoomInfo {
  return {
    id: 'room-1',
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
    worth: {},
    peek: true,
    ours: null,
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

test('NativeSeatCamera and NativeFlyCamera match seat, clamp, gaze, and fly behavior', () => {
  const layoutSeats = seats(2)
  const seatCam = createNativeSeatCamera(layoutSeats[0])
  assert.equal(seatCam.ready, true)
  const initialGaze = seatCam.gaze()
  assert.equal(initialGaze.yaw, 0)

  // Zooming forward from the seat leans toward the table (-Z).
  const initialZ = seatCam.position[2]
  seatCam.zoom(-300)
  seatCam.update(0.2, false)
  assert.ok(seatCam.position[2] < initialZ)
  // Looking clamps to neck turn limit when seated.
  seatCam.look(-5000, 0)
  assert.ok(seatCam.yaw <= Math.PI + 0.01)
  seatCam.visit(layoutSeats[1])
  assert.equal(seatCam.gliding, true)
  seatCam.update(1.0, true)
  seatCam.update(0.016, true)
  assert.equal(seatCam.gliding, false)
  seatCam.reset()
  seatCam.update(1.0, true)
  seatCam.update(0.016, true)
  assert.equal(seatCam.ready, true)

  const flyCam = createNativeFlyCamera(0)
  assert.equal(flyCam.flyKey('KeyW', true), true)
  assert.equal(flyCam.flyKey('KeyX', true), false)
  const zBefore = flyCam.position[2]
  flyCam.flyFast(true)
  flyCam.update(0.25, false)
  assert.ok(flyCam.position[2] < zBefore)
  flyCam.flyStop()
  const pose = flyCam.listenerPose()
  assert.equal(pose.forward.length, 3)
  assert.equal(pose.up.length, 3)
})

test('NativeTableRenderer stacks, picks, handles hand/piles, marks, coalesces IPC, and revokes visibility', async () => {
  const messages: Record<string, unknown>[] = []
  const canvas = { getContext: () => { throw new Error('must not acquire context') } } as unknown as HTMLCanvasElement
  const layoutSeats = seats(2)
  const renderer = createNativeRenderer(
    { canvas, info: makeInfo(), seats: layoutSeats, me: 0 },
    { send: json => { messages.push(JSON.parse(json) as Record<string, unknown>) } },
  )

  const cBottom = makeCard('bottom', { x: 0, z: 1.88, index: 0 })
  const cTop = makeCard('top', { x: 0, z: 1.88, index: 1 })
  const h0 = makeCard('h0', { zone: HAND, index: 0 })
  const h1 = makeCard('h1', { zone: HAND, index: 1 })

  renderer.syncCards([cBottom, cTop, h0, h1], { instant: true })
  const pBottom = renderer.cardPosition('bottom')!
  const pTop = renderer.cardPosition('top')!
  assert.ok(pTop[1] > pBottom[1] + CARD_T * 0.9, 'overlapping table cards must stack cleanly')

  // Screen projection & box picking hit the top stacked card.
  const sp = renderer.cardScreenPoint('top')!
  assert.equal(sp.visible, true)
  const picked = renderer.pickCard(sp.x, sp.y, false, false)
  assert.equal(picked?.view.id, 'top')
  assert.ok(renderer.cardsInRect(sp.x - 40, sp.y - 40, sp.x + 40, sp.y + 40, v => v.zone === TABLE).includes('top'))
  assert.ok(renderer.cardScreenBox('top') !== null)
  assert.ok(renderer.scriptAnchor('top', false) !== null)

  // Pile lookup matches Deck zone on seat 0.
  assert.equal(renderer.pileAt({ x: 2.65, z: 1.88 - 0.24 }), 'Deck')

  // Hand fan geometry and drop index work without Three.js.
  assert.equal(renderer.handBare(), false)
  assert.equal(renderer.overHand(640, 700, true), true)
  assert.ok(renderer.handArea(false).half > 0)
  const dropIdx = renderer.handDropIndex(100, [])
  assert.equal(dropIdx, 0)
  assert.equal(renderer.handDropIndex(1200, []), 'top')
  const handPicked = renderer.pickCard(640, 680, true, false)
  assert.ok(handPicked && handPicked.view.zone === HAND)

  // Marks and auras emit coalesced IPC.
  renderer.setAuras({ top: 'fire' })
  renderer.setMarks([{ seat: 0, from: { id: 'top' }, to: { x: 1, z: 1 } }], () => '#4875de', id => (id === 'top' ? { x: 0, z: 1.88 } : null))
  renderer.sketchMark({ from: { x: 0, z: 0 }, to: { x: 1, z: 0 }, color: '#ffd36b' })

  const beforeStep = messages.length
  renderer.step(100, 0.5)
  const emitted = messages.slice(beforeStep)
  assert.equal(emitted.filter(m => m.op === 'setMarks').length, 1)
  assert.equal(emitted.filter(m => m.op === 'frame').length, 1)
  const frame = emitted.find(m => m.op === 'frame')!
  const cardsOut = frame.cards as { id: string; frontUrl: string | null; inHand: boolean; aura: string | null }[]
  assert.equal(cardsOut.find(c => c.id === 'top')?.aura, '#35b83a')
  assert.equal(cardsOut.find(c => c.id === 'h0')?.inHand, true)
  assert.equal(cardsOut.find(c => c.id === 'top')?.frontUrl, '/img/top')

  // While the fire aura is stirring/fading in, step() keeps emitting frames; once auras clear and settle, idle steps emit none.
  const stirringBefore = messages.length
  renderer.step(116, 0.5)
  assert.equal(messages.length, stirringBefore + 1)
  renderer.setAuras({})
  for (let t = 166; t <= 900; t += 50) renderer.step(t, 0.5)
  const idleBefore = messages.length
  renderer.step(916, 0.5)
  assert.equal(messages.length, idleBefore)

  // Visibility revocation: removing `front` immediately clears `frontUrl` in the next IPC frame.
  renderer.syncCards([{ ...cTop, faceUp: false, front: null }], { instant: true })
  renderer.step(132, 0.5)
  const revokedFrame = messages.at(-1)!
  assert.equal(revokedFrame.op, 'frame')
  assert.equal((revokedFrame.cards as { id: string; frontUrl: string | null }[])[0].frontUrl, null)

  // Disconnecting or disposing immediately sends clearScope.
  renderer.setConnected(false)
  assert.equal(messages.at(-1)?.op, 'clearScope')
  renderer.dispose()
  assert.equal(messages.at(-1)?.op, 'clearScope')
})
