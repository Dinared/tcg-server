import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { seats } from '../shared/layout.ts'
import type { ActionCue, Arrow, RoomInfo, ToServer } from '../shared/messages.ts'
import type { BattleAction } from '../shared/battle.ts'
import type { CardView, Gaze, RollResult } from '../shared/types.ts'
import { HAND, TABLE, type Zone } from '../shared/zones.ts'
import type {
  ActionPanelState, FigureSpec, ListenerPose, MatSpec, PickedCard, Point2,
  PointerSurface, RendererCallbacks, ScreenPoint, SyncOptions, TableRenderer, Vec3,
} from '../client/src/tableRenderer.ts'

// voice.ts imports noise-suppression assets via Vite ?url specifiers.
registerHooks({
  resolve: (name, context, next) => (name.startsWith('@sapphi-red/')
    ? { url: 'data:text/javascript,export default "";export const loadRnnoise = null, RnnoiseWorkletNode = null', shortCircuit: true }
    : next(name, context)),
})

function makeElement(id = '') {
  const styles = new Map<string, string>()
  const classes = new Set<string>()
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const el: Record<string, unknown> & { hidden: boolean; textContent: string; value: string; emit: (k: string, event: unknown) => void } = {
    id,
    hidden: false,
    textContent: '',
    value: '',
    offsetLeft: 0,
    offsetTop: 0,
    offsetWidth: 180,
    offsetHeight: 80,
    scrollHeight: 80,
    clientHeight: 80,
    scrollTop: 0,
    children: [] as unknown[],
    style: {
      visibility: '',
      left: '',
      top: '',
      width: '',
      height: '',
      maxHeight: '',
      setProperty: (k: string, v: string) => { styles.set(k, v) },
      removeProperty: (k: string) => { styles.delete(k) },
      getPropertyValue: (k: string) => styles.get(k) ?? '',
    },
    classList: {
      add: (...names: string[]) => { for (const n of names) classes.add(n) },
      remove: (...names: string[]) => { for (const n of names) classes.delete(n) },
      toggle: (name: string, force?: boolean) => {
        const on = force ?? !classes.has(name)
        if (on) classes.add(name); else classes.delete(name)
        return on
      },
      contains: (name: string) => classes.has(name),
    },
    addEventListener: (k: string, f: (...args: unknown[]) => void) => {
      let s = listeners.get(k); if (!s) listeners.set(k, s = new Set()); s.add(f)
    },
    removeEventListener: (k: string, f: (...args: unknown[]) => void) => { listeners.get(k)?.delete(f) },
    emit: (k: string, event: unknown) => { for (const f of [...listeners.get(k) ?? []]) f(event) },
    setPointerCapture: () => {},
    replaceChildren: (...kids: unknown[]) => { el.children = kids },
    append: (...kids: unknown[]) => { (el.children as unknown[]).push(...kids) },
    remove: () => {},
    focus: () => {},
    blur: () => {},
    matches: () => false,
    closest: () => null,
    contains: () => false,
    getBoundingClientRect: () => ({ left: 10, top: 20, right: 190, bottom: 100, width: 180, height: 80 }),
    querySelector: () => makeElement(),
    querySelectorAll: () => [],
  }
  return el
}

const elements = new Map<string, ReturnType<typeof makeElement>>()
const getEl = (id: string) => {
  let e = elements.get(id)
  if (!e) elements.set(id, e = makeElement(id))
  return e
}
const winListeners = new Map<string, Set<(...args: unknown[]) => void>>()
const docListeners = new Map<string, Set<(...args: unknown[]) => void>>()
const spoken: { text: string; volume: number }[] = []

Object.assign(globalThis, {
  innerWidth: 1280,
  innerHeight: 720,
  devicePixelRatio: 1,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  addEventListener: (k: string, f: (...args: unknown[]) => void) => {
    let s = winListeners.get(k); if (!s) winListeners.set(k, s = new Set()); s.add(f)
  },
  removeEventListener: (k: string, f: (...args: unknown[]) => void) => { winListeners.get(k)?.delete(f) },
  dispatchWindow: (k: string, e: unknown) => { for (const f of [...winListeners.get(k) ?? []]) f(e) },
  ResizeObserver: class { observe() {} },
  fetch: () => new Promise(() => {}),
  Audio: class { paused = true; volume = 0; currentTime = 0; onerror = null; cloneNode() { return this }; play() { return Promise.resolve() } },
  SpeechSynthesisUtterance: class { text: string; volume = 0; lang = ''; pitch = 1; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(text: string) { this.text = text } },
  speechSynthesis: { getVoices: () => [{}], speak: (u: { text: string; volume: number; onend: (() => void) | null }) => { spoken.push(u); u.onend?.() }, cancel: () => {}, addEventListener: () => {} },
  document: {
    hidden: false,
    body: makeElement('body'),
    documentElement: { classList: makeElement('html').classList, requestFullscreen: () => Promise.resolve() },
    fullscreenElement: null,
    getElementById: (id: string) => getEl(id),
    createElement: (tag: string) => makeElement(tag),
    querySelector: () => null,
    addEventListener: (k: string, f: (...args: unknown[]) => void) => {
      let s = docListeners.get(k); if (!s) docListeners.set(k, s = new Set()); s.add(f)
    },
    removeEventListener: (k: string, f: (...args: unknown[]) => void) => { docListeners.get(k)?.delete(f) },
  },
  window: globalThis,
})

const { connect } = await import('../client/src/input.ts')
const { startCardTable } = await import('../client/src/modes/card/surface.ts')
const { createNativeRenderer } = await import('../client/src/nativeRenderer.ts')

const ZONES: Zone[] = [
  { key: HAND, label: 'Hand', owner: true, others: false, shared: false, x: 0, z: 0 },
  { key: 'Deck', label: 'Deck', owner: true, others: false, shared: false, x: 2.65, z: -0.24 },
  { key: 'Discard', label: 'Discard', owner: true, others: false, shared: false, x: 2.65, z: 0.7 },
]

function makeRoomInfo(): RoomInfo {
  return {
    id: 'mock',
    plugin: 'test',
    back: '',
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
    front: { url: '', name: id, text: `Text for ${id}` },
    back: null,
    ...over,
  }
}

class MockTableRenderer implements TableRenderer {
  cardMap = new Map<string, CardView>()
  posMap = new Map<string, Vec3>()
  selectedSet = new Set<string>()
  focusId: string | null = null
  hoveredId: string | null = null
  pointedId: string | null = null
  holding = false
  dragged = new Map<string, Vec3>()
  shotActive = false
  connected = true
  callbacks: RendererCallbacks | null = null
  frameTick: ((t: number) => void) | null = null
  nextPick: PickedCard | null = null
  nextFigure: number | null = null
  nextSurface: PointerSurface | null = null
  nextGround: Vec3 | null = [0, 0, 0]
  nextOverHand = false
  nextHandBare = false
  nextDropIndex: number | 'top' = 'top'
  rectIds: string[] = []
  screenPoints = new Map<string, ScreenPoint>()
  scriptAnchors = new Map<string, ScreenPoint>()
  mouths = new Map<number, Vec3>()
  distances = new Map<number, number>()
  pose: ListenerPose = { position: [1, 2, 3], forward: [0, 0, -1], up: [0, 1, 0] }
  calls: { op: string; args: unknown[] }[] = []

  private record(op: string, ...args: unknown[]) { this.calls.push({ op, args }) }

  card(id: string) { return this.cardMap.get(id) }
  *cards() { yield* this.cardMap.values() }
  cardPosition(id: string) { return this.posMap.get(id) ?? null }
  cardScreenBox(id: string) { return this.cardMap.has(id) ? { left: 100, top: 100, right: 200, bottom: 240 } : null }
  cardScreenPoint(id: string) { return this.screenPoints.get(id) ?? { x: 400, y: 300, visible: true } }
  scriptAnchor(id: string, isGridZone: boolean) {
    this.record('scriptAnchor', id, isGridZone)
    return this.scriptAnchors.get(id) ?? { x: 520, y: 210, visible: true }
  }
  cardsInRect(x0: number, y0: number, x1: number, y1: number, filter: (view: CardView) => boolean) {
    this.record('cardsInRect', x0, y0, x1, y1)
    return this.rectIds.filter(id => { const v = this.cardMap.get(id); return !!v && filter(v) })
  }
  get selected(): ReadonlySet<string> { return this.selectedSet }
  setSelected(ids: Iterable<string>) { this.selectedSet = new Set(ids); this.record('setSelected', [...this.selectedSet]) }
  addSelected(id: string) { this.selectedSet.add(id) }
  deleteSelected(id: string) { this.selectedSet.delete(id) }
  clearSelected() { this.selectedSet.clear() }
  get focus() { return this.focusId }
  setFocus(id: string | null) { this.focusId = id; this.record('setFocus', id) }
  setHovered(id: string | null) { this.hoveredId = id; this.record('setHovered', id) }
  setPointed(id: string | null) { this.pointedId = id; this.record('setPointed', id) }
  setHolding(holding: boolean) { this.holding = holding; this.record('setHolding', holding) }
  setDragged(positions: ReadonlyMap<string, Vec3> | null) {
    this.dragged = positions ? new Map(positions) : new Map()
    this.record('setDragged', [...this.dragged.entries()])
  }
  clearDragged(nudge = true) { this.dragged.clear(); this.record('clearDragged', nudge) }
  hasDragged(id?: string) { return id === undefined ? this.dragged.size > 0 : this.dragged.has(id) }
  syncCards(views: CardView[], opt?: SyncOptions) {
    this.cardMap.clear()
    for (const v of views) { this.cardMap.set(v.id, v); this.posMap.set(v.id, [v.x, 0.02, v.z]) }
    this.record('syncCards', views.map(v => v.id), opt)
  }
  overHand(_x: number, _y: number, _open: boolean) { return this.nextOverHand }
  handArea() { return { half: 0.5, top: -0.6 } }
  handBare() { return this.nextHandBare }
  handRest() { return 0.5 }
  handDropIndex(x: number, excludeIds: readonly string[]) {
    this.record('handDropIndex', x, excludeIds)
    return this.nextDropIndex
  }
  behindHand() { return false }
  pickCard() { return this.nextPick }
  groundAt(_x: number, _y: number, _h: number) { return this.nextGround }
  underPointer() { return this.nextSurface }
  pileAt() { return null }
  pickFigure() { return this.nextFigure }
  pickWatcherHead() { return null }
  cameraLook(dx: number, dy: number) { this.record('cameraLook', dx, dy) }
  cameraZoom(amount: number) { this.record('cameraZoom', amount) }
  cameraReset() { this.record('cameraReset') }
  cameraVisit(seat: ReturnType<typeof seats>[number]) { this.record('cameraVisit', seat.index) }
  cameraBounce() { this.record('cameraBounce') }
  cameraFlyKey() { return false }
  cameraFlyFast() {}
  cameraFlyStop() {}
  gaze(): Gaze { return { eye: [0, 4, 6], yaw: 0, pitch: -0.5 } }
  setMarks(arrows: Arrow[], _color: (seat: number) => string, _at: (id: string) => Point2 | null) { this.record('setMarks', arrows.length) }
  sketchMark(line: { from: Point2; to: Point2; color: string } | null) { this.record('sketchMark', line) }
  async setPlayers(input: { figures: FigureSpec[]; seats: ReturnType<typeof seats>; mats: (MatSpec | null)[]; views: CardView[] }) {
    this.record('setPlayers', input.figures, input.seats.map(s => s.index), input.mats)
  }
  setAuras(playable: Record<string, string>) { this.record('setAuras', playable) }
  setGaze(seat: number, gaze: Gaze) { this.record('setGaze', seat, gaze) }
  setReach(seat: number, at: [x: number, z: number] | null) { this.record('setReach', seat, at) }
  setMyReach(at: Vec3 | null) { this.record('setMyReach', at) }
  resetFigures() { this.record('resetFigures') }
  playRoll(result: RollResult, seat: number, text: string) { this.record('playRoll', seat, text, result.dice.length) }
  dismissShot() { const was = this.shotActive; this.shotActive = false; this.record('dismissShot', was); return was }
  stopPlayback() { this.record('stopPlayback') }
  offerActions(actions: BattleAction[], now: number) { this.record('offerActions', actions.map(a => a.id), now) }
  offerCue(cue: ActionCue, now: number) { this.record('offerCue', cue.id, now) }
  actionPanelState(): ActionPanelState { return { cue: null, box: null, compact: false } }
  listenerPose() { this.record('listenerPose'); return this.pose }
  mouthPosition(seat: number) { this.record('mouthPosition', seat); return this.mouths.get(seat) ?? [0, 0, 0] }
  mouthDistance(seat: number) { this.record('mouthDistance', seat); return this.distances.get(seat) ?? 0 }
  setConnected(linked: boolean) { this.connected = linked; this.record('setConnected', linked) }
  applyOptions() { this.record('applyOptions') }
  resize(w: number, h: number) { this.record('resize', w, h) }
  redraw() { this.record('redraw') }
  step(t: number, raiseGoal: number) { this.record('step', t, raiseGoal) }
  start(callbacks: RendererCallbacks, frameTick: (t: number) => void) { this.callbacks = callbacks; this.frameTick = frameTick }
  dispose() { this.record('dispose') }
}

test('non-3D client modules have zero static imports of three', () => {
  const roots = [
    'table.ts', 'nativeRenderer.ts', 'modes/card/surface.ts', 'shell/connection.ts', 'input.ts', 'tableRenderer.ts',
    'lobby.ts', 'library.ts', 'editor.ts', 'ui.ts', 'windows.ts', 'radialMenu.ts', 'question.ts',
    'game.ts', 'voice.ts', 'music.ts', 'musicRollout.ts', 'musicSync.ts', 'musicTrace.ts',
    'speech.ts', 'pictures.ts', 'bumpSound.ts',
  ].map(name => resolve(import.meta.dirname, '..', 'client', 'src', name))
  const seen = new Set<string>()
  const importRe = /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
  const walk = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const src = readFileSync(file, 'utf8')
    for (const match of src.matchAll(importRe)) {
      const spec = match[1]
      assert.ok(spec !== 'three' && !spec.startsWith('three/'), `${file} imports ${spec}`)
      if (spec.startsWith('.') && /\.(?:ts|mts|js|mjs)$/.test(spec)) {
        const next = resolve(dirname(file), spec)
        walk(next)
      }
    }
  }
  for (const root of roots) walk(root)
  assert.ok(seen.size >= roots.length)
})

test('input.ts picks, hovers, selects, drags, drops, and sketches via MockTableRenderer', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const canvas = makeElement('canvas')
  const renderer = new MockTableRenderer()
  const c1 = makeCard('c1', { x: 0, z: 0 }), c2 = makeCard('c2', { x: 1, z: 0, zone: HAND, index: 1 })
  renderer.syncCards([c1, c2])
  renderer.rectIds = ['c1', 'c2']
  const sent: ToServer[] = [], placed: unknown[] = [], piled: unknown[] = [], toHand: unknown[] = [], selected: (string | undefined)[] = []
  const game = {
    me: 0,
    room: makeRoomInfo(),
    players: [{ seat: 0, color: '#4875de' }, { seat: 1, color: '#dc3b2b' }],
    info: { arrows: [], hidden: [], out: [] },
    mine: (v: CardView) => v.holder === 0,
    player: (s: number) => ({ seat: s, name: `P${s}`, color: '#4875de' }),
    zone: (k: string) => ZONES.find(z => z.key === k),
    views: () => [...renderer.cardMap.values()],
    top: () => 'c1',
    send: (m: ToServer) => sent.push(m),
    place: (moves: unknown) => placed.push(moves),
    toPile: (ids: string[], zone: string) => piled.push({ ids, zone }),
    toHand: (ids: string[], at: number | 'top') => toHand.push({ ids, at }),
    draw: () => sent.push({ do: 'draw', n: 1 }),
  }
  const input = connect({
    canvas: canvas as unknown as HTMLCanvasElement,
    renderer,
    game: game as never,
    seats: seats(2),
    browse: () => {},
    put: () => {},
    free: () => [{ x: 0, z: 0 }],
    run: () => {},
    steps: () => {},
    field: () => null,
    buttons: () => [],
    press: () => {},
    tableMenu: () => [],
    personMenu: () => [],
    whisper: () => {},
    selected: open => selected.push(open),
    shot: { get active() { return renderer.shotActive }, dismiss: () => renderer.dismissShot() },
  })
  t.after(() => input.dispose())

  // Hover table card shows preview after 220ms
  getEl('preview').hidden = true
  renderer.nextPick = { view: c1, pos: [0, 0.02, 0], distance: 3 }
  canvas.emit('pointermove', { clientX: 200, clientY: 200 })
  assert.equal(renderer.pointedId, 'c1')
  assert.equal(getEl('preview').hidden, true)
  t.mock.timers.tick(250)
  assert.equal(getEl('preview').hidden, false)

  // Click card selects it and requests radial menu
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 200, clientY: 200, shiftKey: false, ctrlKey: false })
  assert.deepEqual([...renderer.selected], ['c1'])
  assert.equal(selected.at(-1), 'c1')

  // Click figure visits seat
  renderer.nextPick = null
  renderer.nextFigure = 1
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 120 })
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 500, clientY: 120, shiftKey: false, ctrlKey: false })
  assert.ok(renderer.calls.some(c => c.op === 'cameraVisit' && c.args[0] === 1))
  renderer.nextFigure = null

  // Box selection calls cardsInRect and filters to table cards
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
  canvas.emit('pointermove', { clientX: 300, clientY: 300, movementX: 290, movementY: 290, shiftKey: false })
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 300, clientY: 300, shiftKey: false, ctrlKey: false })
  assert.ok(renderer.calls.some(c => c.op === 'cardsInRect'))
  assert.deepEqual([...renderer.selected], ['c1'])

  // Drag card on table and drop on table
  renderer.nextPick = { view: c1, pos: [0, 0.02, 0], distance: 3 }
  renderer.nextSurface = { p: [0.4, 0, 0.2], pile: null }
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
  canvas.emit('pointermove', { clientX: 260, clientY: 220, movementX: 60, movementY: 20, shiftKey: false })
  assert.ok(renderer.hasDragged('c1'))
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 260, clientY: 220, shiftKey: false, ctrlKey: false })
  assert.equal(placed.length, 1)

  // Drag card onto pile
  renderer.nextSurface = { p: [2.65, 0, 0.7], pile: 'Discard' }
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
  canvas.emit('pointermove', { clientX: 300, clientY: 220, movementX: 100, movementY: 20, shiftKey: false })
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 300, clientY: 220, shiftKey: false, ctrlKey: false })
  assert.deepEqual(piled, [{ ids: ['c1'], zone: 'Discard' }])

  // Drag card into hand uses handDropIndex
  renderer.nextOverHand = true
  renderer.nextDropIndex = 1
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
  canvas.emit('pointermove', { clientX: 240, clientY: 650, movementX: 40, movementY: 450, shiftKey: false })
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 240, clientY: 650, shiftKey: false, ctrlKey: false })
  assert.deepEqual(toHand, [{ ids: ['c1'], at: 1 }])
  renderer.nextOverHand = false

  // Shift-drag sketches arrow and sends arrow message
  renderer.nextPick = null
  renderer.nextGround = [0.2, 0, 0.3]
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
  renderer.nextGround = [1.2, 0, 0.5]
  canvas.emit('pointermove', { clientX: 250, clientY: 150, movementX: 150, movementY: 50, shiftKey: true })
  assert.ok(renderer.calls.some(c => c.op === 'sketchMark' && c.args[0] !== null))
  canvas.emit('pointerup', { button: 0, pointerId: 1, clientX: 250, clientY: 150, shiftKey: true, ctrlKey: false })
  assert.ok(sent.some(m => m.do === 'arrow'))

  // Active shot dismisses on left click and table key, while Home still resets camera
  renderer.shotActive = true
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
  assert.equal(renderer.shotActive, false)
  renderer.shotActive = true
  const drawBefore = sent.filter(m => m.do === 'draw').length
  ;(globalThis as unknown as { dispatchWindow: (k: string, e: unknown) => void }).dispatchWindow('keydown', { key: 'd', ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: makeElement(), preventDefault: () => {} })
  assert.equal(renderer.shotActive, false)
  assert.equal(sent.filter(m => m.do === 'draw').length, drawBefore)
  renderer.shotActive = true
  ;(globalThis as unknown as { dispatchWindow: (k: string, e: unknown) => void }).dispatchWindow('keydown', { key: 'Home', ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: makeElement(), preventDefault: () => {} })
  assert.ok(renderer.calls.some(c => c.op === 'cameraReset'))
})

test('modes/card/surface.ts startCardTable syncs state, anchors overlays, and queries spatial audio via MockTableRenderer', async t => {
  spoken.length = 0
  const renderer = new MockTableRenderer()
  renderer.distances.set(1, 9)
  renderer.mouths.set(1, [2, 1.5, -3])
  const info = makeRoomInfo()
  const c1 = makeCard('c1')
  const game = {
    id: 'mock',
    me: 0,
    head: null,
    key: null,
    host: 0,
    locked: false,
    playersOnly: false,
    watchers: [],
    unnamed: [],
    room: info,
    players: [
      { seat: 0, id: 'a', name: 'Alice', color: '#4875de', stats: [20], damage: {}, online: true, deck: 'Deck' },
      { seat: 1, id: 'b', name: 'Bob', color: '#dc3b2b', stats: [20], damage: {}, online: true, deck: 'Deck', portrait: '/p.png', mat: '/m.png' },
    ],
    info: { turn: { n: 1, phase: 0, seat: 0 }, globals: [], arrows: [{ seat: 0, from: { x: 0, z: 0 }, to: { x: 1, z: 0 } }], hidden: [], out: [], attacks: 0 },
    playable: { c1: 'pokemon' },
    options: {},
    clock: { now: 0 },
    player: (s: number) => game.players.find(p => p.seat === s),
    person: (s: number) => game.players.find(p => p.seat === s),
    zone: (k: string) => ZONES.find(z => z.key === k),
    views: () => [c1],
    mine: (v: CardView) => v.holder === 0,
    count: () => 1,
    top: () => 'c1',
    quietly: () => {},
    send: () => {},
  }
  const table = startCardTable(game as never, info, renderer, false, () => {})
  t.after(() => table.dispose())

  const action: BattleAction = { id: 'act-1', kind: 'attack', seat: 0, source: { at: 'card', id: 'c1', seat: 0, x: 0, z: 0, turn: 0, front: { url: '/c1.png', name: 'c1', text: '' } }, outcomes: [] } as unknown as BattleAction
  const cue: ActionCue = { id: 'cue-1', kind: 'play', name: 'c1', text: '' } as unknown as ActionCue
  table.change({ instant: true, actions: [action], cue })
  assert.ok(renderer.calls.some(c => c.op === 'syncCards'))
  assert.ok(renderer.calls.some(c => c.op === 'stopPlayback'))
  assert.ok(renderer.calls.some(c => c.op === 'offerActions' && (c.args[0] as string[])[0] === 'act-1'))
  assert.ok(renderer.calls.some(c => c.op === 'offerCue' && c.args[0] === 'cue-1'))
  assert.ok(renderer.calls.some(c => c.op === 'setMarks' && c.args[0] === 1))

  table.playable()
  assert.ok(renderer.calls.some(c => c.op === 'setAuras' && (c.args[0] as Record<string, string>).c1 === 'pokemon'))

  table.players()
  await Promise.resolve()
  const setPlayersCall = renderer.calls.find(c => c.op === 'setPlayers')
  assert.ok(setPlayersCall)
  assert.equal((setPlayersCall.args[0] as FigureSpec[])[0].portraitUrl, '/p.png')
  assert.equal((setPlayersCall.args[2] as (MatSpec | null)[])[1]?.pictureUrl, '/m.png')

  const g: Gaze = { eye: [0, 4, 5], yaw: 0.1, pitch: -0.3 }
  table.gaze(1, g)
  table.reach(1, [0.5, -0.5])
  table.roll(0, 'rolled', { fps: 60, frames: [], dice: [{ kind: 'd6', value: 4, label: '4', turn: [0, 0, 0, 1] }] })
  assert.ok(renderer.calls.some(c => c.op === 'setGaze' && c.args[0] === 1))
  assert.ok(renderer.calls.some(c => c.op === 'setReach' && c.args[0] === 1))
  assert.ok(renderer.calls.some(c => c.op === 'playRoll' && c.args[1] === 'rolled'))

  // Scripts anchor uses renderer.scriptAnchor during onAfterDraw
  const deckCard = makeCard('deckTop', { zone: 'Deck' })
  renderer.cardMap.set('deckTop', deckCard)
  renderer.focusId = 'deckTop'
  getEl('scripts').hidden = false
  renderer.callbacks!.onAfterDraw()
  assert.ok(renderer.calls.some(c => c.op === 'scriptAnchor' && c.args[0] === 'deckTop'))

  // Spatial audio: Speech queries mouthDistance (0 for self / -1, delegated for others)
  table.speak(0, 'Self message')
  assert.equal(renderer.calls.filter(c => c.op === 'mouthDistance').length, 0)
  table.speak(1, 'Opponent message')
  assert.ok(renderer.calls.some(c => c.op === 'mouthDistance' && c.args[0] === 1))
  assert.equal(spoken.at(-1)?.text, 'Opponent message')
  assert.equal(spoken.at(-1)?.volume, 0.5) // options.aloud (0.5) * 3 * NEAR (3) / distance (9) = 0.5

  // Frame tick queries listenerPose for Voice
  renderer.frameTick!(100)
  assert.ok(renderer.calls.some(c => c.op === 'step'))
  assert.ok(renderer.calls.some(c => c.op === 'listenerPose'))

  table.again()
  table.gone()
  assert.ok(renderer.calls.some(c => c.op === 'resetFigures'))
  assert.ok(renderer.calls.some(c => c.op === 'setConnected' && c.args[0] === true))
  assert.ok(renderer.calls.some(c => c.op === 'setConnected' && c.args[0] === false))
})

test('nativeRenderer sends structured IPC without acquiring a canvas context', async () => {
  const sent: Record<string, unknown>[] = []
  let contextCalls = 0
  const canvas = { getContext: () => { contextCalls++; return null } } as unknown as HTMLCanvasElement
  const layoutSeats = seats(2)
  const renderer = createNativeRenderer(
    { canvas, seats: layoutSeats, me: 0 },
    { send: json => { sent.push(JSON.parse(json) as Record<string, unknown>) } },
  )

  assert.equal(contextCalls, 0)
  assert.equal(document.documentElement.classList.contains('native-host'), true)
  assert.equal(sent[0]?.op, 'sceneMode')
  assert.equal(sent[0]?.playing, true)

  await renderer.setPlayers({
    figures: [],
    seats: layoutSeats,
    mats: [{ color: '#4875de', pictureUrl: null }, { color: '#dc3b2b', pictureUrl: null }],
    views: [],
  })
  assert.equal(sent.at(-1)?.op, 'setPlayers')

  const c1 = makeCard('c1', { x: 0.5, z: -0.25 })
  renderer.syncCards([c1])
  assert.equal(sent.at(-1)?.op, 'syncCards')
  assert.equal((sent.at(-1)?.cards as { id: string }[])[0]?.id, 'c1')

  renderer.cameraLook(12, -4)
  assert.equal(sent.at(-1)?.op, 'cameraLook')
  renderer.cameraZoom(100)
  assert.equal(sent.at(-1)?.op, 'cameraZoom')
  renderer.cameraReset()
  assert.equal(sent.at(-1)?.op, 'cameraReset')
  assert.equal(renderer.cameraFlyKey('KeyW', true), true)
  assert.equal(sent.at(-1)?.op, 'cameraFly')
  assert.equal(renderer.cameraFlyKey('KeyX', true), false)

  const pose = renderer.listenerPose()
  assert.equal(pose.position.length, 3)
  assert.ok(renderer.mouthDistance(1) > 0)

  renderer.dispose()
  assert.equal(sent.at(-1)?.op, 'sceneMode')
  assert.equal(sent.at(-1)?.playing, false)
  assert.equal(contextCalls, 0)
})
