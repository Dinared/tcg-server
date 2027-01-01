import type { BattleAction } from '../../shared/battle.ts'
import type { Box, Seat } from '../../shared/layout.ts'
import type { ActionCue, Arrow } from '../../shared/messages.ts'
import type { CardView, Gaze, RollResult } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'
import type {
  ActionPanelState, FigureSpec, ListenerPose, MatSpec, PickedCard, Point2,
  PointerSurface, RendererCallbacks, ScreenPoint, SyncOptions, TableRenderer, Vec3,
} from './tableRenderer.ts'

export interface NativeHostBridge {
  send(json: string): void
  version?: string
  platform?: string
}

const FLY_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
])

const BASE_EYE: Vec3 = [0, 4.4, 5.4]
const DEFAULT_PITCH = -0.68
const MIN_PITCH = -1.45
const MAX_PITCH = 0.25

/** Returns the native CEF host bridge when injected into the page. */
export function getNativeHost(): NativeHostBridge | null {
  const host = (globalThis as { __nativeHost?: NativeHostBridge }).__nativeHost
  return host && typeof host.send === 'function' ? host : null
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

function eyeForSeat(seat: Seat | undefined, zoom: number): Vec3 {
  if (!seat) return [BASE_EYE[0], BASE_EYE[1], BASE_EYE[2]]
  const cos = Math.cos(seat.yaw), sin = Math.sin(seat.yaw)
  const dist = clamp(5.4 - zoom * 0.4, 1.2, 11)
  const height = clamp(4.4 - zoom * 0.22, 1.0, 9.5)
  return [seat.x + sin * dist, height, seat.z + cos * dist]
}

/**
 * Spike TableRenderer implementation backed by the Rust wgpu renderer over CEF IPC.
 * Never acquires a WebGL/2D canvas context so `<canvas id="table">` remains transparent.
 */
export function createNativeRenderer(init: {
  canvas: HTMLCanvasElement
  seats: Seat[]
  me: number
}, host: NativeHostBridge): TableRenderer {
  document.documentElement?.classList?.add('native-host')

  const send = (payload: Record<string, unknown>) => {
    host.send(JSON.stringify(payload))
  }

  let seats: Seat[] = init.seats.slice()
  const me = init.me
  const cardMap = new Map<string, CardView>()
  const selectedSet = new Set<string>()
  const dragged = new Map<string, Vec3>()
  let focusId: string | null = null
  let callbacks: RendererCallbacks | null = null
  let rafId = 0
  let disposed = false
  let width = typeof innerWidth === 'number' ? innerWidth : 1280
  let height = typeof innerHeight === 'number' ? innerHeight : 720
  let yaw = seats[Math.max(0, me)]?.yaw ?? 0
  let pitch = DEFAULT_PITCH
  let zoom = 0
  let eye: Vec3 = eyeForSeat(seats[Math.max(0, me)], zoom)

  send({ op: 'sceneMode', playing: true, me, seats: seats.length })

  const emitFrame = (t: number, frameTick: (now: number) => void) => {
    frameTick(t)
    callbacks?.onAfterDraw()
  }

  const updateGaze = (nextYaw: number, nextPitch: number, nextEye: Vec3) => {
    yaw = nextYaw
    pitch = clamp(nextPitch, MIN_PITCH, MAX_PITCH)
    eye = nextEye
    callbacks?.onCameraMoved()
  }

  const mouthPosition = (seat: number): Vec3 => {
    const s = seats[seat]
    return s ? [s.x, 1.4, s.z] : [0, 1.4, -3.5]
  }

  const renderer: TableRenderer = {
    card(id: string) {
      return cardMap.get(id)
    },
    *cards() {
      yield* cardMap.values()
    },
    cardPosition(id: string): Vec3 | null {
      const c = cardMap.get(id)
      return c ? [c.x, c.zone === TABLE ? 0.02 + c.index * 0.004 : 0.02, c.z] : null
    },
    cardScreenBox(id: string): Box | null {
      const p = renderer.cardScreenPoint(id)
      if (!p) return null
      return { left: p.x - 45, top: p.y - 63, right: p.x + 45, bottom: p.y + 63 }
    },
    cardScreenPoint(id: string): ScreenPoint | null {
      const c = cardMap.get(id)
      if (!c) return null
      const dx = c.x - eye[0]
      const dz = c.z - eye[2]
      const scale = Math.min(width, height) * 0.14
      const sx = width * 0.5 + dx * scale
      const sy = height * 0.5 + (dz + 2.5) * scale * 0.55
      const visible = sx >= -100 && sx <= width + 100 && sy >= -100 && sy <= height + 100
      return { x: sx, y: sy, visible }
    },
    scriptAnchor(id: string, _isGridZone: boolean): ScreenPoint | null {
      const p = renderer.cardScreenPoint(id)
      return p ? { x: p.x, y: p.y - 72, visible: p.visible } : null
    },
    cardsInRect(x0: number, y0: number, x1: number, y1: number, filter: (view: CardView) => boolean): string[] {
      const minX = Math.min(x0, x1), maxX = Math.max(x0, x1)
      const minY = Math.min(y0, y1), maxY = Math.max(y0, y1)
      const hits: string[] = []
      for (const v of cardMap.values()) {
        if (!filter(v)) continue
        const p = renderer.cardScreenPoint(v.id)
        if (p && p.visible && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) hits.push(v.id)
      }
      return hits
    },
    get selected(): ReadonlySet<string> {
      return selectedSet
    },
    setSelected(ids: Iterable<string>) {
      selectedSet.clear()
      for (const id of ids) selectedSet.add(id)
    },
    addSelected(id: string) {
      selectedSet.add(id)
    },
    deleteSelected(id: string) {
      selectedSet.delete(id)
    },
    clearSelected() {
      selectedSet.clear()
    },
    get focus() {
      return focusId
    },
    setFocus(id: string | null) {
      focusId = id
    },
    setHovered() {},
    setPointed() {},
    setHolding() {},
    setDragged(positions: ReadonlyMap<string, Vec3> | null) {
      dragged.clear()
      if (positions) for (const [k, v] of positions) dragged.set(k, v)
    },
    clearDragged() {
      dragged.clear()
    },
    hasDragged(id?: string) {
      return id === undefined ? dragged.size > 0 : dragged.has(id)
    },
    syncCards(views: CardView[], _opt?: SyncOptions) {
      cardMap.clear()
      for (const v of views) cardMap.set(v.id, v)
      send({
        op: 'syncCards',
        cards: views.map(v => ({
          id: v.id,
          holder: v.holder,
          zone: v.zone,
          index: v.index,
          faceUp: v.faceUp,
          x: v.x,
          z: v.z,
          turn: v.turn,
          on: v.on,
        })),
      })
    },
    overHand() { return false },
    handArea() { return { half: 0.5, top: -0.6 } },
    handBare() { return true },
    handRest() { return 0.5 },
    handDropIndex() { return 'top' },
    behindHand() { return false },
    pickCard(): PickedCard | null { return null },
    groundAt(x: number, y: number, h: number): Vec3 | null {
      const nx = width > 0 ? (x / width) * 2 - 1 : 0
      const ny = height > 0 ? (y / height) * 2 - 1 : 0
      return [nx * 4, h, ny * 3]
    },
    underPointer(x: number, y: number): PointerSurface | null {
      const p = renderer.groundAt(x, y, 0)
      return p ? { p, pile: null } : null
    },
    pileAt(_p: Point2) { return null },
    pickFigure() { return null },
    pickWatcherHead() { return null },
    cameraLook(dx: number, dy: number) {
      updateGaze(yaw - dx * 0.005, pitch - dy * 0.004, eye)
      send({ op: 'cameraLook', dx, dy })
    },
    cameraZoom(amount: number) {
      zoom = clamp(zoom - amount * 0.01, -4, 6)
      updateGaze(yaw, pitch, eyeForSeat(seats[Math.max(0, me)], zoom))
      send({ op: 'cameraZoom', amount })
    },
    cameraReset() {
      zoom = 0
      const s = seats[Math.max(0, me)]
      updateGaze(s?.yaw ?? 0, DEFAULT_PITCH, eyeForSeat(s, zoom))
      send({ op: 'cameraReset' })
    },
    cameraVisit(seat: Seat) {
      zoom = 0
      updateGaze(seat.yaw, DEFAULT_PITCH, eyeForSeat(seat, zoom))
      send({ op: 'cameraVisit', index: seat.index, x: seat.x, z: seat.z, yaw: seat.yaw })
    },
    cameraBounce() {},
    cameraFlyKey(code: string, down: boolean): boolean {
      if (!FLY_KEYS.has(code)) return false
      send({ op: 'cameraFly', code, down })
      return true
    },
    cameraFlyFast(fast: boolean) {
      send({ op: 'cameraFlyFast', fast })
    },
    cameraFlyStop() {
      send({ op: 'cameraFlyStop' })
    },
    gaze(): Gaze {
      return { eye: [...eye], yaw, pitch }
    },
    setMarks(_arrows: Arrow[], _color: (seat: number) => string, _at: (id: string) => Point2 | null) {},
    sketchMark() {},
    async setPlayers(input: { figures: FigureSpec[]; seats: Seat[]; mats: (MatSpec | null)[]; views: CardView[] }) {
      seats = input.seats.slice()
      send({
        op: 'setPlayers',
        seats: input.seats.map(s => ({ index: s.index, x: s.x, z: s.z, yaw: s.yaw })),
        mats: input.mats.map(m => (m ? { color: m.color } : null)),
      })
    },
    setAuras() {},
    setGaze() {},
    setReach() {},
    setMyReach() {},
    resetFigures() {},
    playRoll(result: RollResult, seat: number, text: string) {
      callbacks?.onRollDone(result, seat, text)
    },
    shotActive: false,
    dismissShot() { return false },
    stopPlayback() {},
    offerActions(_actions: BattleAction[], _now: number) {},
    offerCue(_cue: ActionCue, _now: number) {},
    actionPanelState(): ActionPanelState {
      return { cue: null, box: null, compact: false }
    },
    listenerPose(): ListenerPose {
      const cp = Math.cos(pitch), sp = Math.sin(pitch)
      const sy = Math.sin(yaw), cy = Math.cos(yaw)
      return {
        position: [...eye],
        forward: [-sy * cp, sp, -cy * cp],
        up: [sy * sp, cp, cy * sp],
      }
    },
    mouthPosition,
    mouthDistance(seat: number): number {
      const m = mouthPosition(seat)
      return Math.hypot(m[0] - eye[0], m[1] - eye[1], m[2] - eye[2])
    },
    setConnected() {},
    applyOptions() {},
    resize(nextWidth: number, nextHeight: number) {
      width = Math.max(1, nextWidth)
      height = Math.max(1, nextHeight)
    },
    redraw() {},
    step() {},
    start(nextCallbacks: RendererCallbacks, frameTick: (t: number) => void) {
      callbacks = nextCallbacks
      if (typeof requestAnimationFrame !== 'function') return
      const loop = (t: number) => {
        if (disposed) return
        emitFrame(t, frameTick)
        rafId = requestAnimationFrame(loop)
      }
      rafId = requestAnimationFrame(loop)
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
      rafId = 0
      callbacks = null
      send({ op: 'sceneMode', playing: false })
    },
  }

  return renderer
}
