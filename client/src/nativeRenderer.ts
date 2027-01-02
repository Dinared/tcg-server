import type { BattleAction, BattlePlace } from '../../shared/battle.ts'
import {
  type Box, CARD_H, CARD_T, CARD_W, handOnScreen, pileAt as layoutPileAt,
  type Seat, tableTop, toTable,
} from '../../shared/layout.ts'
import { type ActionCue, type Arrow, type Point, type RoomInfo, WATCHERS } from '../../shared/messages.ts'
import { places, type Slot } from '../../shared/ours.ts'
import type { CardFront, CardView, Gaze, RollResult } from '../../shared/types.ts'
import { cell, HAND, seatOf, SHARED, TABLE, type Zone } from '../../shared/zones.ts'
import { NativeActionCam, type NativeCardPose } from './nativeActionCam.ts'
import { NativeBackground } from './nativeBackground.ts'
import { NativePlayback } from './nativeBattle.ts'
import { createNativeFlyCamera, createNativeSeatCamera, type NativeCamera } from './nativeCamera.ts'
import { dayAt, hourNow } from './nativeDaytime.ts'
import { NativeDice } from './nativeDice.ts'
import { NativeBumps, NativeFigures } from './nativeFigures.ts'
import { NativeHolograms } from './nativeHolograms.ts'
import { buildMatPrintPayload } from './nativeMat.ts'
import {
  applyQuat, clamp, intersectPlaneY, ndcToScreen, projectPoint,
  quatFromAxisAngle, quatInvert, quatMul, quatSlerp, unprojectRay,
  vec3Add, vec3Dist, vec3Lerp, vec3Sub,
  type Quat, type Ray,
} from './nativeMath.ts'
import { NativeSprites } from './nativeSprites.ts'
import { options } from './options.ts'
import type {
  ActionPanelState, FigureSpec, ListenerPose, MatSpec, PickedCard, Point2,
  PointerSurface, RendererCallbacks, ScreenPoint, SyncOptions, TableRenderer,
  TableRendererInit, Vec3,
} from './tableRenderer.ts'

export interface NativeHostBridge {
  send(json: string): void
  version?: string
  platform?: string
}

export interface NativeTunnelState {
  state: 'stopped' | 'downloading' | 'starting' | 'running' | 'error'
  url: string | null
  error: string | null
  downloadedBytes: number
  totalBytes: number | null
  cached: boolean
}

export type NativeHostEvent =
  | { type: 'spriteReady'; urls: string[] }
  | { type: 'spriteFailed'; urls: string[] }
  | { type: 'hostState'; running: boolean; lan: boolean; url: string | null; publicUrl: string | null; tunnel?: NativeTunnelState; dataDir: string; lanIps: string[]; connectedPlayers: number; activeTables: number; logs: string[] }
  | { type: 'quitConfirm'; players: number; tables: number }
  | { type: 'diagnostics'; report: Record<string, unknown> }

const hostEventListeners = new Set<(event: NativeHostEvent) => void>()

export function onNativeHostEvent(fn: (event: NativeHostEvent) => void): () => void {
  hostEventListeners.add(fn)
  return () => { hostEventListeners.delete(fn) }
}

export function emitNativeHostEvent(event: NativeHostEvent) {
  for (const fn of [...hostEventListeners]) fn(event)
}

export interface NativeRendererInit extends Pick<TableRendererInit, 'canvas' | 'seats' | 'me'> {
  info?: RoomInfo
  head?: number | null
}

interface Pose { p: [number, number, number]; q: Quat; s: number }
type Space = 'world' | 'view'

interface NativeCard {
  view: CardView
  now: Pose
  from: Pose
  space: Space
  held: boolean
  y: number
  t: number
  dur: number
  delay: number
  lift: number
  side: number
  tap: boolean
}

interface ResolvedMark {
  from: [number, number]
  to: [number, number]
  color: string
}

interface AuraState {
  style: number
  color: string
  bright: string
  age: number
  time: number
  k: number
  leaving: boolean
}

const UP: Vec3 = [0, 1, 0]
const X_AXIS: Vec3 = [1, 0, 0]
const Z_AXIS: Vec3 = [0, 0, 1]
const FACE_DOWN: Quat = [0, 0, 1, 0]
const STAND: Quat = quatFromAxisAngle(X_AXIS, Math.PI / 2)
const AURA_POSE_TIME = 2
const AURA_SETTLE_SECS = 6
const AURA_STYLES: Record<string, { style: number; color: string; bright: string }> = {
  plain: { style: 0, color: '#35c75a', bright: '#c8ff9e' },
  grass: { style: 1, color: '#2f9e3c', bright: '#a8ec6a' },
  fire: { style: 2, color: '#35b83a', bright: '#eaff8a' },
  water: { style: 3, color: '#1fb878', bright: '#c4ffe6' },
  lightning: { style: 4, color: '#58d83a', bright: '#f2ffb8' },
  psychic: { style: 5, color: '#34c983', bright: '#ccffdc' },
  fighting: { style: 6, color: '#3f9f2f', bright: '#c6f268' },
  darkness: { style: 7, color: '#1f7a42', bright: '#a6ff8c' },
  metal: { style: 8, color: '#1fd67a', bright: '#e4fff0' },
  fairy: { style: 9, color: '#4fd67c', bright: '#efffd0' },
  dragon: { style: 10, color: '#249a52', bright: '#b6f59a' },
  colorless: { style: 11, color: '#6fce8b', bright: '#f2fff2' },
}
const FIGURE_RADIUS = 0.72

const wobble = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453
  return (s - Math.floor(s)) * 2 - 1
}
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const heavy = (t: number) => {
  const k = t - 1
  return 1 + 2.1 * k ** 3 + 1.1 * k ** 2
}
const yawQ = (a: number): Quat => quatFromAxisAngle(UP, a)
const makePose = (): Pose => ({ p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 })
const copyPose = (dst: Pose, src: Pose) => {
  dst.p[0] = src.p[0]; dst.p[1] = src.p[1]; dst.p[2] = src.p[2]
  dst.q[0] = src.q[0]; dst.q[1] = src.q[1]; dst.q[2] = src.q[2]; dst.q[3] = src.q[3]
  dst.s = src.s
}
const opponentFan = (n: number) => ({
  step: Math.min(0.24, 2.2 / Math.max(1, n)),
  bend: Math.min(0.05, 0.35 / Math.max(1, n)),
})

/** Returns the native CEF host bridge when injected into the page. */
export function getNativeHost(): NativeHostBridge | null {
  const host = (globalThis as { __nativeHost?: NativeHostBridge }).__nativeHost
  return host && typeof host.send === 'function' ? host : null
}

/**
 * Full Milestone 3 TableRenderer implementation backed by the Rust wgpu renderer over CEF IPC.
 * Runs deterministic cameras, stacking, hand layout, raycast picking, and anchor projection
 * synchronously with zero `three` imports and never acquires a canvas context.
 */
export function createNativeRenderer(init: NativeRendererInit, host: NativeHostBridge): TableRenderer {
  document.documentElement?.classList?.add('native-host')

  const send = (payload: Record<string, unknown>) => {
    host.send(JSON.stringify(payload))
  }

  let seats: Seat[] = init.seats.slice()
  const me = init.me
  const watching = me < 0
  const info = init.info
  const zones = new Map<string, Zone>((info?.zones ?? []).map(z => [z.key, z]))
  const sharedZones = (info?.zones ?? []).filter(z => z.shared)
  const slots: Slot[] = info?.ours?.slots ?? []
  const camera: NativeCamera = watching
    ? createNativeFlyCamera(Math.max(0, (init.head ?? 0) - WATCHERS))
    : createNativeSeatCamera(seats[me] ?? { index: 0, x: 0, z: 0, yaw: 0 })

  const cards = new Map<string, NativeCard>()
  const counts = new Map<string, number>()
  const heights = new Map<string, number>()
  const selectedSet = new Set<string>()
  const dragged = new Map<string, Vec3>()
  const auras = new Map<string, AuraState>()
  const pretended = new Map<string, { pose: NativeCardPose; front?: CardFront }>()
  const zoneLabels = new Map<string, string>((info?.zones ?? []).map(z => [z.key, z.label]))
  const faced = !watching || (init.head ?? null) !== null

  const figures = new NativeFigures(seats, me)
  const bumps = new NativeBumps((seat, hard) => callbacks?.onBump(seat, hard))
  const sprites = new NativeSprites()
  const holograms = new NativeHolograms({
    ours: info?.ours ?? null,
    seats,
    me,
    worth: info?.worth ?? {},
    zoneLabels,
    spriteReady: front => options.sprites && sprites.has(front),
  })
  const background = new NativeBackground()
  const unsubscribeSpriteReady = onNativeHostEvent(event => {
    if (event.type === 'spriteReady' && event.urls.length) {
      sprites.markReady(event.urls)
      frameDirty = true
    } else if (event.type === 'spriteFailed' && event.urls.length) {
      sprites.markFailed(event.urls)
      frameDirty = true
    }
  })

  let focusId: string | null = null
  let hoveredId: string | null = null
  let pointedId: string | null = null
  let holding = false
  let raise = 0.5
  let edge = tableTop(seats.slice(0, 2).map(s => s.index), sharedZones).mats
  let marks: ResolvedMark[] = []
  let sketch: ResolvedMark | null = null
  let callbacks: RendererCallbacks | null = null
  let rafId = 0
  let disposed = false
  let linked = true
  let closeUp = false
  let frameDirty = true
  let marksDirty = false
  let lastTime = typeof performance === 'object' ? performance.now() : 0
  let width = typeof innerWidth === 'number' && innerWidth > 0 ? innerWidth : 1280
  let height = typeof innerHeight === 'number' && innerHeight > 0 ? innerHeight : 720
  let lastLaidKey = ''

  const aspect = () => Math.max(0.1, width / Math.max(1, height))
  const myYaw = () => seats[me]?.yaw ?? 0
  const originUrl = () => (typeof location === 'object' && location?.origin ? location.origin : '')

  const sendOptions = () => {
    send({
      op: 'setOptions',
      quality: options.quality,
      calm: options.calm,
      auras: options.auras,
      holograms: options.holograms,
      sprites: options.sprites,
      others: options.others,
      hideHeads: options.hideHeads,
    })
  }

  const poseOfPlace = (place: BattlePlace): NativeCardPose => {
    if (place.at === 'card') {
      const seat = seats[place.seat] ?? seats[0] ?? { index: 0, x: 0, z: 0, yaw: 0 }
      const live = cards.get(place.id)
      return {
        p: [place.x, live?.view.zone === TABLE ? live.y : CARD_T / 2 + 0.004, place.z],
        q: yawQ(seat.yaw - (place.turn * Math.PI) / 2),
        s: 1,
      }
    }
    const owner = seatOf(place.zone, place.seat)
    const seat = seats[owner === SHARED ? Math.max(0, me) : place.seat] ?? seats[0] ?? { index: 0, x: 0, z: 0, yaw: 0 }
    const at = place.zone !== HAND && zones.has(place.zone) ? spot(owner, place.zone) : toTable(seat, 0, 1.55)
    return { p: [at.x, CARD_T / 2 + 0.004, at.z], q: yawQ(seat.yaw), s: 1 }
  }

  const shot = new NativeActionCam({
    baseEye: () => camera.position,
    baseQuat: () => camera.quaternion,
    fov: camera.fov,
    near: camera.near,
    far: camera.far,
    eligible: () => (callbacks?.isShotEligible() ?? true) && !watching && camera.ready,
    pose: id => {
      const p = pretended.get(id)
      if (p) return p.pose
      const c = cards.get(id)
      return c && c.view.faceUp && !!c.view.front && c.view.zone !== HAND ? c.now : null
    },
  })

  const playback = new NativePlayback({
    camera: shot,
    cast: action => {
      if (action.source.at === 'card' && !action.source.front.url) return null
      const known = new Map<string, NativeCardPose>()
      const at = (place: BattlePlace) => {
        const k = JSON.stringify(place)
        let p = known.get(k)
        if (!p) known.set(k, p = poseOfPlace(place))
        return p
      }
      return { action, source: at(action.source), at, calm: options.calm }
    },
    pretend: (id, pose, front) => {
      if (!pose) pretended.delete(id)
      else pretended.set(id, { pose: { p: [pose.p[0], pose.p[1], pose.p[2]], q: [pose.q[0], pose.q[1], pose.q[2], pose.q[3]], s: pose.s }, front })
      frameDirty = true
    },
    live: id => {
      const c = cards.get(id)
      return c ? { p: [c.now.p[0], c.now.p[1], c.now.p[2]], q: [c.now.q[0], c.now.q[1], c.now.q[2], c.now.q[3]], s: c.now.s } : null
    },
    gone: id => cards.get(id)?.view.zone !== TABLE,
    onBurst: burst => send({ op: 'burst', pos: burst.pos, yaw: burst.yaw, particles: burst.particles }),
    onClearEffects: () => send({ op: 'clearEffects' }),
  })

  const dice = new NativeDice((r, seat, text) => callbacks?.onRollDone(r, seat, text))

  const sendDaylight = () => {
    const day = dayAt(hourNow())
    send({ op: 'setDaylight', ...day })
  }

  send({
    op: 'initRoom',
    roomId: info?.id ?? '',
    origin: originUrl(),
    me,
    backUrl: info?.back ?? '',
    zones: info?.zones ?? [],
    slots,
  })
  send({
    op: 'setMatPrint',
    ...buildMatPrintPayload(info?.zones ?? [], slots),
  })
  sendOptions()
  sendDaylight()
  const daylightTimer = typeof setInterval === 'function' ? setInterval(sendDaylight, 60_000) : null
  ;(daylightTimer as { unref?: () => void } | null)?.unref?.()

  const spot = (holder: number, zoneKey: string): Point2 => {
    const z = zones.get(zoneKey)
    if (!z) return { x: 0, z: 0 }
    if (holder === SHARED) return { x: edge + z.x, z: z.z }
    const s = seats[holder] ?? seats[0]
    return toTable(s, z.x, z.z)
  }

  const stackTable = (views: CardView[]) => {
    heights.clear()
    const below: { x: number; z: number; w: number; h: number; y: number }[] = []
    for (const v of views) {
      if (v.zone !== TABLE) continue
      const w = v.turn % 2 ? CARD_H : CARD_W
      const h = v.turn % 2 ? CARD_W : CARD_H
      let y = 0.004 + CARD_T / 2
      for (const b of below) {
        if (Math.abs(b.x - v.x) < (b.w + w) / 2 && Math.abs(b.z - v.z) < (b.h + h) / 2) {
          y = Math.max(y, b.y + CARD_T + 0.0006)
        }
      }
      below.push({ x: v.x, z: v.z, w, h, y })
      heights.set(v.id, y)
    }
  }

  const handLayout = () => handOnScreen(Math.max(1, counts.get(`${me}/${HAND}`) ?? 0), aspect())

  const toView = (p: Pose) => {
    const invQ = quatInvert(camera.quaternion)
    const v = applyQuat(vec3Sub(p.p, camera.position), invQ)
    p.p = [v[0], v[1], v[2]]
    p.q = quatMul(invQ, p.q)
  }

  const toWorld = (p: Pose) => {
    const v = vec3Add(applyQuat(p.p, camera.quaternion), camera.position)
    p.p = [v[0], v[1], v[2]]
    p.q = quatMul(camera.quaternion, p.q)
  }

  const computeTarget = (c: NativeCard, out: Pose): Space => {
    const v = c.view
    const seat = seats[v.holder] ?? seats[0] ?? { index: 0, x: 0, z: 0, yaw: 0 }
    const float = dragged.get(v.id)
    out.s = 1

    if (v.holder === SHARED) {
      const at = spot(SHARED, v.zone)
      const k = v.index + at.x * 70
      if (float) out.p = [float[0], float[1], float[2]]
      else out.p = [at.x + wobble(k) * 0.008, 0.004 + (v.index + 0.5) * (CARD_T + 0.0004), at.z + wobble(k + 0.5) * 0.008]
      out.q = v.faceUp ? yawQ(myYaw()) : quatMul(yawQ(myYaw()), FACE_DOWN)
      return 'world'
    }
    if (float) {
      out.p = [float[0], float[1], float[2]]
      const q = yawQ(seat.yaw - (v.turn * Math.PI) / 2)
      out.q = v.faceUp ? q : quatMul(q, FACE_DOWN)
      return 'world'
    }
    if (v.zone === TABLE) {
      out.p = [v.x, c.y + (v.hover ? 0.28 : 0), v.z]
      const q = yawQ(seat.yaw - (v.turn * Math.PI) / 2)
      out.q = v.faceUp ? q : quatMul(q, FACE_DOWN)
      return 'world'
    }
    if (v.zone !== HAND) {
      const z = zones.get(v.zone)
      const qCell = z ? cell(z, v.index) : { x: 0, z: 0, layer: v.index }
      const at = z ? toTable(seat, z.x + qCell.x, z.z + qCell.z) : { x: seat.x, z: seat.z }
      const k = v.index + (z?.x ?? 0) * 700 + (z?.z ?? 0) * 100
      out.p = [at.x + wobble(k) * 0.008, 0.004 + (v.index + 0.5) * (CARD_T + 0.0004), at.z + wobble(k + 0.5) * 0.008]
      const q = yawQ(seat.yaw + wobble(k + 0.25) * 0.02)
      out.q = v.faceUp ? q : quatMul(q, FACE_DOWN)
      return 'world'
    }

    const n = counts.get(`${v.holder}/${HAND}`) ?? 1
    const a = v.index - (n - 1) / 2
    if (v.holder === me) {
      const up = (hoveredId ?? focusId) === v.id
      const { size, step, height: handY, raised } = handLayout()
      const bend = Math.min(0.04, 0.32 / n)
      const at = up
        ? raised(v.index)
        : {
            x: a * step,
            y: handY(raise) - a * a * step * bend * 0.45 + (selectedSet.has(v.id) ? size * 0.12 : 0),
            size,
          }
      const gap = Math.min(0.0022, 0.5 / n)
      const d = 1.5 - (up ? n * gap + 0.1 : v.index * gap)
      const h = d * Math.tan((camera.fov * Math.PI) / 360)
      out.s = (at.size * h) / CARD_H
      out.p = [at.x * h, at.y * h, -d]
      out.q = quatMul(quatFromAxisAngle(Z_AXIS, up ? 0 : -a * bend), STAND)
      return 'view'
    }

    // Opponent hands sit near their back edge, fanned and rotated away so fronts remain hidden.
    const hold = figures.hold(v.holder)
    const { step, bend } = opponentFan(n)
    const localPos = applyQuat([a * step, -a * a * step * bend * 0.5, a * 0.01], hold.q)
    const wp = vec3Add(hold.p, localPos)
    out.p = [wp[0], wp[1], wp[2]]
    out.q = quatMul(quatMul(hold.q, quatFromAxisAngle(Z_AXIS, -a * bend)), STAND)
    return 'world'
  }

  const startCardAnim = (c: NativeCard, o: { dur: number; delay: number; lift: number; side: number; tap: boolean }) => {
    const space: Space = c.view.zone === HAND && c.view.holder === me ? 'view' : 'world'
    copyPose(c.from, c.now)
    if (space === 'view') toView(c.from)
    c.space = space
    c.dur = o.dur
    c.delay = o.delay
    c.lift = o.lift
    c.side = o.side
    c.tap = o.tap
    c.t = 0
    frameDirty = true
  }

  const surfaceLift = (c: NativeCard) => {
    const eye = camera.position
    const denom = eye[1] - c.now.p[1] + c.now.s * CARD_H * 0.62
    if (denom <= 1e-6) return
    const k = Math.min(1, (eye[1] - 0.1) / denom)
    if (k <= 0) return
    const lifted = vec3Add(eye, [
      (c.now.p[0] - eye[0]) * k,
      (c.now.p[1] - eye[1]) * k,
      (c.now.p[2] - eye[2]) * k,
    ])
    c.now.p = [lifted[0], lifted[1], lifted[2]]
    c.now.s *= k
    c.lift *= k
    c.from.p = [c.now.p[0], c.now.p[1], c.now.p[2]]
    c.from.s = c.now.s
  }

  const updateCards = (dt: number): boolean => {
    let moving = false
    const goal = makePose()
    for (const c of cards.values()) {
      const space = computeTarget(c, goal)
      const float = dragged.has(c.view.id)
      const inHand = space === 'view'
      if (c.held && !inHand) surfaceLift(c)
      c.held = inHand
      if (c.t < 1) {
        if (c.delay > 0) c.delay -= dt
        else c.t = Math.min(1, c.t + dt / Math.max(1e-4, c.dur))
      }
      if (float) {
        const k = options.calm ? 1 : 1 - Math.exp(-dt * 26)
        const lp = vec3Lerp(c.now.p, goal.p, k)
        c.now.p = [lp[0], lp[1], lp[2]]
        c.now.q = quatSlerp(c.now.q, goal.q, k)
        c.now.s += (goal.s - c.now.s) * k
        c.t = 1
        moving = true
      } else if (c.t < 1) {
        const e = ease(c.t)
        const arc = Math.sin(Math.PI * c.t)
        const lp = vec3Lerp(c.from.p, goal.p, e)
        c.now.p = [lp[0], lp[1], lp[2]]
        c.now.q = quatSlerp(c.from.q, goal.q, c.tap ? heavy(c.t) : e)
        c.now.s = c.from.s + (goal.s - c.from.s) * e
        if (space === 'view') toWorld(c.now)
        else c.now.p[1] += arc * c.lift
        if (c.side) c.now.p[0] += c.side * arc
        moving = true
      } else {
        copyPose(c.now, goal)
        if (space === 'view') toWorld(c.now)
      }
    }
    return moving
  }

  const pickByRay = (ray: Ray, skip?: (c: NativeCard) => boolean): NativeCard | null => {
    let best: NativeCard | null = null
    let near = Infinity
    let bestHand = false
    for (const c of cards.values()) {
      if (skip?.(c)) continue
      const invQ = quatInvert(c.now.q)
      const invS = 1 / Math.max(1e-6, c.now.s)
      const rel = applyQuat(vec3Sub(ray.origin, c.now.p), invQ)
      const dir = applyQuat(ray.dir, invQ)
      const ox = rel[0] * invS, oy = rel[1] * invS, oz = rel[2] * invS
      const dx = dir[0] * invS, dy = dir[1] * invS, dz = dir[2] * invS
      if (Math.abs(dy) < 1e-6) continue
      const t = -oy / dy
      if (t <= 0) continue
      if (Math.abs(ox + dx * t) < CARD_W / 2 && Math.abs(oz + dz * t) < CARD_H / 2) {
        const better = c.held === bestHand ? t < near : c.held
        if (better) {
          near = t
          best = c
          bestHand = c.held
        }
      }
    }
    return best
  }

  const aimRay = (x: number, y: number): Ray =>
    unprojectRay(x, y, width, height, camera.position, camera.invViewProj(aspect()))

  const handRestValue = (): number => {
    if (focusId && cards.get(focusId)?.view.zone === HAND) return 1
    const fwd = camera.forward()
    return 0.5 * clamp((-0.12 - Math.asin(clamp(fwd[1], -1, 1))) / 0.2, 0, 1)
  }

  const handAreaValue = (open: boolean) => handLayout().area(open, handRestValue())

  const handBareValue = () => {
    for (const c of cards.values()) {
      if (c.view.holder === me && c.view.zone === HAND && !dragged.has(c.view.id)) return false
    }
    return true
  }

  const handAt = (ndcX: number): NativeCard | null => {
    if ((counts.get(`${me}/${HAND}`) ?? 0) === 0) return null
    const idx = handLayout().at(ndcX * aspect())
    for (const c of cards.values()) {
      if (c.view.holder === me && c.view.zone === HAND && c.view.index === idx) return c
    }
    return null
  }

  const mouthPosition = (seatIndex: number): Vec3 => figures.mouth(seatIndex)

  const buildViewsMap = () => {
    const map = new Map<string, { view: CardView; pose: NativeCardPose; t: number }>()
    for (const [id, c] of cards) {
      const override = pretended.get(id)
      map.set(id, {
        view: c.view,
        pose: override ? override.pose : c.now,
        t: c.t,
      })
    }
    return map
  }

  const flushMarks = () => {
    if (!marksDirty) return
    marksDirty = false
    send({ op: 'setMarks', marks, sketch })
  }

  const flushFrame = () => {
    flushMarks()
    if (!frameDirty || disposed) return
    frameDirty = false
    const world: NativeCard[] = []
    const hand: NativeCard[] = []
    for (const c of cards.values()) {
      if (c.held) hand.push(c)
      else world.push(c)
    }
    hand.sort((a, b) => {
      const aUp = (hoveredId ?? focusId) === a.view.id ? 1 : 0
      const bUp = (hoveredId ?? focusId) === b.view.id ? 1 : 0
      if (aUp !== bUp) return aUp - bUp
      return a.view.index - b.view.index
    })
    const serialize = (c: NativeCard) => {
      const override = pretended.get(c.view.id)
      const p = override ? override.pose.p : c.now.p
      const q = override ? override.pose.q : c.now.q
      const s = override ? override.pose.s : c.now.s
      const auraState = auras.get(c.view.id)
      return {
        id: c.view.id,
        p: [p[0], p[1], p[2]],
        q: [q[0], q[1], q[2], q[3]],
        s,
        faceUp: c.view.faceUp,
        inHand: c.held,
        selected: selectedSet.has(c.view.id),
        focused: focusId === c.view.id,
        hovered: hoveredId === c.view.id,
        pointed: pointedId === c.view.id,
        // Strict viewer-projected visibility: null immediately revokes GPU textures in Rust.
        frontUrl: linked && c.view.front?.url ? c.view.front.url : null,
        backUrl: c.view.back ?? null,
        aura: auraState && !auraState.leaving ? auraState.color : null,
      }
    }
    const ghostCards = [...pretended.entries()]
      .filter(([id]) => !cards.has(id))
      .map(([id, g]) => ({
        id,
        p: [g.pose.p[0], g.pose.p[1], g.pose.p[2]],
        q: [g.pose.q[0], g.pose.q[1], g.pose.q[2], g.pose.q[3]],
        s: g.pose.s,
        faceUp: true,
        inHand: false,
        selected: false,
        focused: false,
        hovered: false,
        pointed: false,
        frontUrl: linked && g.front?.url ? g.front.url : null,
        backUrl: null,
        aura: null,
      }))
    const auraList = linked
      ? [...auras.entries()].flatMap(([id, a]) => {
          const c = cards.get(id)
          if (!c || a.k <= 0.002 || (closeUp && c.held)) return []
          const override = pretended.get(id)
          const p = override ? override.pose.p : c.now.p
          const q = override ? override.pose.q : c.now.q
          const s = override ? override.pose.s : c.now.s
          const stir = options.calm ? 0 : clamp((AURA_SETTLE_SECS - a.age) / 1.5, 0, 1)
          return [{
            p: [p[0], p[1], p[2]],
            q: [q[0], q[1], q[2], q[3]],
            s,
            style: a.style,
            color: a.color,
            bright: a.bright,
            time: a.time,
            stir,
            power: a.k,
            crowd: c.held && c.view.index > 0 ? 1 : 0,
            inHand: c.held,
          }]
        })
      : []
    const visibleHand = closeUp ? [] : hand.map(serialize)
    const eye = shot.active ? shot.viewEye : camera.position
    const quat = shot.active ? shot.viewQuat : camera.quaternion
    const viewsMap = buildViewsMap()
    const holoData = linked ? holograms.serialize(eye, viewsMap) : { holograms: [], papers: [] }
    const scrapsOut = linked ? holograms.buildScraps(viewsMap) : []
    send({
      op: 'frame',
      camera: {
        eye,
        quat,
        fov: camera.fov,
        near: camera.near,
        far: camera.far,
      },
      cards: linked ? [...world.map(serialize), ...ghostCards, ...visibleHand] : [],
      auras: auraList,
      props: linked ? playback.activeProps : [],
      dice: linked ? dice.poses() : [],
      figures: linked ? figures.serialize() : [],
      holograms: holoData.holograms,
      papers: holoData.papers,
      scraps: scrapsOut,
      sprites: linked ? sprites.active : [],
    })
  }

  const nudge = (id: string | null, dur = 0.14) => {
    const c = id ? cards.get(id) : undefined
    if (c) startCardAnim(c, { dur, delay: 0, lift: 0, side: 0, tap: false })
  }

  const renderer: TableRenderer = {
    card(id: string) {
      return cards.get(id)?.view
    },
    *cards() {
      for (const c of cards.values()) yield c.view
    },
    cardPosition(id: string): Vec3 | null {
      const c = cards.get(id)
      return c ? [c.now.p[0], c.now.p[1], c.now.p[2]] : null
    },
    cardScreenBox(id: string): Box | null {
      const c = cards.get(id)
      if (!c) return null
      const to = makePose()
      if (computeTarget(c, to) === 'view') toWorld(to)
      const vp = camera.viewProj(aspect())
      const xs: number[] = []
      const ys: number[] = []
      for (const cx of [-1, 1]) {
        for (const cz of [-1, 1]) {
          const worldPt = vec3Add(to.p, applyQuat([cx * (CARD_W / 2) * to.s, 0, cz * (CARD_H / 2) * to.s], to.q))
          const ndc = projectPoint(worldPt, vp)
          if (ndc.z > 1) return null
          xs.push(((ndc.x + 1) * 0.5) * width)
          ys.push(((1 - ndc.y) * 0.5) * height)
        }
      }
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
    },
    cardScreenPoint(id: string): ScreenPoint | null {
      const c = cards.get(id)
      if (!c) return null
      const ndc = projectPoint(c.now.p, camera.viewProj(aspect()))
      return ndcToScreen(ndc, width, height)
    },
    scriptAnchor(id: string, isGridZone: boolean): ScreenPoint | null {
      const c = cards.get(id)
      if (!c) return null
      let px = c.now.p[0], py = c.now.p[1], pz = c.now.p[2]
      const k = seats[me]?.yaw ? 1 : -1
      if (!isGridZone) {
        const at = spot(c.view.holder, c.view.zone)
        px = at.x
        pz = at.z
      }
      pz += (k * CARD_H) / 2
      return ndcToScreen(projectPoint([px, py, pz], camera.viewProj(aspect())), width, height)
    },
    cardsInRect(x0: number, y0: number, x1: number, y1: number, filter: (view: CardView) => boolean): string[] {
      const loX = Math.min(x0, x1), hiX = Math.max(x0, x1)
      const loY = Math.min(y0, y1), hiY = Math.max(y0, y1)
      const vp = camera.viewProj(aspect())
      const hits: string[] = []
      for (const c of cards.values()) {
        if (!filter(c.view)) continue
        const ndc = projectPoint(c.now.p, vp)
        const s = ndcToScreen(ndc, width, height)
        if (s.visible && s.x > loX && s.x < hiX && s.y > loY && s.y < hiY) hits.push(c.view.id)
      }
      return hits
    },
    get selected(): ReadonlySet<string> {
      return selectedSet
    },
    setSelected(ids: Iterable<string>) {
      selectedSet.clear()
      for (const id of ids) selectedSet.add(id)
      frameDirty = true
    },
    addSelected(id: string) {
      selectedSet.add(id)
      frameDirty = true
    },
    deleteSelected(id: string) {
      selectedSet.delete(id)
      frameDirty = true
    },
    clearSelected() {
      selectedSet.clear()
      frameDirty = true
    },
    get focus() {
      return focusId
    },
    setFocus(id: string | null, doNudge = true) {
      if (id === focusId) return
      const old = focusId
      focusId = id
      if (doNudge) {
        nudge(old)
        nudge(id)
      }
      frameDirty = true
    },
    setHovered(id: string | null) {
      if (id === hoveredId) return
      const old = hoveredId
      hoveredId = id
      nudge(old)
      nudge(id)
      frameDirty = true
    },
    setPointed(id: string | null) {
      if (id === pointedId) return
      pointedId = id
      frameDirty = true
    },
    setHolding(nextHolding: boolean) {
      holding = nextHolding
      frameDirty = true
    },
    setDragged(positions: ReadonlyMap<string, Vec3> | null) {
      dragged.clear()
      if (positions) {
        for (const [k, v] of positions) dragged.set(k, [v[0], v[1], v[2]])
      }
      frameDirty = true
    },
    clearDragged(doNudge = true) {
      const heldIds = [...dragged.keys()]
      dragged.clear()
      if (doNudge) {
        for (const id of heldIds) nudge(id, 0.25)
      }
      frameDirty = true
    },
    hasDragged(id?: string) {
      return id === undefined ? dragged.size > 0 : dragged.has(id)
    },
    syncCards(views: CardView[], opt: SyncOptions = {}) {
      const instant = Boolean(opt.instant || options.calm)
      const lost = new Map<string, NativeCard[]>()
      const key = (v: CardView) => `${v.holder}/${v.zone}`
      const ids = new Set(views.map(v => v.id))
      const next = new Map<string, NativeCard>()
      const used = new Set<NativeCard>()
      const keep = (id: string, c: NativeCard | undefined) => {
        if (c && ids.has(id) && !used.has(c) && !next.has(id)) {
          next.set(id, c)
          used.add(c)
        }
      }
      for (const [from, to] of opt.moves ?? []) keep(to, cards.get(from))
      for (const v of views) keep(v.id, cards.get(v.id))
      for (const c of cards.values()) {
        if (!used.has(c)) {
          const k = key(c.view)
          const arr = lost.get(k)
          if (arr) arr.push(c)
          else lost.set(k, [c])
        }
      }
      cards.clear()
      for (const id of [...selectedSet]) {
        if (!ids.has(id)) selectedSet.delete(id)
      }
      counts.clear()
      for (const v of views) counts.set(key(v), (counts.get(key(v)) ?? 0) + 1)
      stackTable(views)

      let order = 0
      for (const v of views) {
        let c = next.get(v.id)
        const fresh = !c
        c ??= lost.get(key(v))?.shift() ?? {
          view: v,
          now: makePose(),
          from: makePose(),
          space: v.zone === HAND && v.holder === me ? 'view' : 'world',
          held: v.zone === HAND && v.holder === me,
          y: 0,
          t: 1,
          dur: 0.4,
          delay: 0,
          lift: 0,
          side: 0,
          tap: false,
        }
        cards.set(v.id, c)
        const old = c.view
        const y = heights.get(v.id) ?? 0
        const changed =
          old.zone !== v.zone || old.faceUp !== v.faceUp || old.x !== v.x || old.z !== v.z ||
          old.turn !== v.turn || old.hover !== v.hover || old.holder !== v.holder ||
          Math.abs(c.y - y) > 1e-4 || (v.zone !== TABLE && old.index !== v.index) ||
          (!holding && dragged.has(v.id))
        if (old.zone !== v.zone) selectedSet.delete(v.id)
        c.view = v
        c.y = y

        if (instant || (fresh && old === v)) {
          c.space = computeTarget(c, c.now)
          c.held = c.space === 'view'
          if (c.held) toWorld(c.now)
          c.t = 1
          if (!instant && v.zone === TABLE) {
            c.now.s = 0.02
            c.now.p[1] += 0.25
            startCardAnim(c, { dur: 0.45, delay: 0, lift: 0, side: 0, tap: false })
          }
          continue
        }
        const mixing = (opt.shuffled === key(v) || opt.shuffled === `*/${v.zone}`) && v.zone !== HAND
        if (!changed && !mixing) continue
        const moved = old.zone !== v.zone
        if (!instant && v.holder !== me && v.zone === TABLE) {
          figures.touch(v.holder, [v.x, y, v.z])
        }
        const tap = !moved && old.turn !== v.turn && old.x === v.x && old.z === v.z && old.faceUp === v.faceUp
        startCardAnim(c, {
          tap,
          dur: mixing ? 0.75 : tap ? 0.38 : moved ? 0.55 : old.faceUp !== v.faceUp ? 0.5 : 0.28,
          delay: mixing ? (v.index % 26) * 0.012 : moved ? order++ * 0.08 : 0,
          lift: mixing ? 0 : moved ? 0.55 : old.faceUp !== v.faceUp ? 0.5 : old.turn !== v.turn ? 0.06 : 0,
          side: mixing ? (v.index % 2 ? 0.52 : -0.52) * (0.9 + 0.1 * wobble(v.index)) : 0,
        })
      }
      if (!holding) dragged.clear()
      else {
        for (const id of [...dragged.keys()]) {
          if (!ids.has(id)) dragged.delete(id)
        }
      }
      if (opt.instant) playback.stop()
      holograms.sync(views, opt.played)
      frameDirty = true
    },

    overHand(x: number, y: number, open: boolean): boolean {
      const ndcX = (x / Math.max(1, width)) * 2 - 1
      const ndcY = 1 - (y / Math.max(1, height)) * 2
      const { half, top } = handAreaValue(open)
      return Math.abs(ndcX) < half && ndcY < top
    },
    handArea(open: boolean) {
      return handAreaValue(open)
    },
    handBare: handBareValue,
    handRest: handRestValue,
    handDropIndex(x: number, excludeIds: readonly string[]): number | 'top' {
      const ndcX = (x / Math.max(1, width)) * 2 - 1
      const vp = camera.viewProj(aspect())
      const row = [...cards.values()]
        .filter(c => c.view.holder === me && c.view.zone === HAND && !excludeIds.includes(c.view.id))
        .sort((a, b) => a.view.index - b.view.index)
      const i = row.findIndex(c => projectPoint(c.now.p, vp).x > ndcX)
      return i < 0 ? 'top' : i
    },
    behindHand(at: Point2): boolean {
      const ndc = projectPoint([at.x, 0, at.z], camera.viewProj(aspect()))
      const { half, top } = handAreaValue(false)
      return ndc.z < 1 && !handBareValue() && Math.abs(ndc.x) < half && ndc.y < top
    },
    pickCard(x: number, y: number, handOpen: boolean, skipDragged: boolean): PickedCard | null {
      const ndcX = (x / Math.max(1, width)) * 2 - 1
      const ray = aimRay(x, y)
      const c = (handOpen ? handAt(ndcX) : null) ?? pickByRay(ray, skipDragged ? q => dragged.has(q.view.id) : undefined)
      if (!c) return null
      return {
        view: c.view,
        pos: [c.now.p[0], c.now.p[1], c.now.p[2]],
        distance: vec3Dist(c.now.p, ray.origin),
      }
    },
    groundAt(x: number, y: number, h: number): Vec3 | null {
      return intersectPlaneY(aimRay(x, y), h)
    },
    underPointer(x: number, y: number): PointerSurface | null {
      const ray = aimRay(x, y)
      const c = pickByRay(ray, q => dragged.has(q.view.id) || (q.view.zone !== TABLE && (q.view.zone === HAND || (q.view.holder !== me && q.view.holder !== SHARED))))
      const p = intersectPlaneY(ray, c ? c.now.p[1] : 0)
      return p ? { p, pile: c && c.view.zone !== TABLE ? c.view.zone : null } : null
    },
    pileAt(p: Point2): string | null {
      const seat = seats[me]
      if (!seat) return null
      const piles = [...zones.values()].filter(z => z.key !== HAND).map(z => {
        const o = spot(z.shared ? SHARED : me, z.key)
        const k = seat.yaw && !z.shared ? -1 : 1
        const count = z.grid ? z.grid.columns * z.grid.rows : 1
        return {
          key: z.key,
          at: Array.from({ length: count }, (_, i) => cell(z, i)).map(c => ({ x: o.x + k * c.x, z: o.z + k * c.z })),
        }
      })
      const slotPlaces = slots.flatMap(s => places(s).map(q => toTable(seat, q.x, q.z)))
      return layoutPileAt(p, piles, slotPlaces)
    },
    pickFigure(x: number, y: number, cardDistance: number): number | null {
      return figures.pickFigure(aimRay(x, y), cardDistance)
    },
    pickWatcherHead(x: number, y: number, hasCard: boolean): number | null {
      return figures.pickWatcherHead(aimRay(x, y), hasCard)
    },

    cameraLook(dx: number, dy: number) {
      camera.look(dx, dy)
      frameDirty = true
      callbacks?.onCameraMoved()
    },
    cameraZoom(amount: number) {
      camera.zoom(amount)
      frameDirty = true
    },
    cameraReset() {
      camera.reset()
      frameDirty = true
    },
    cameraVisit(seat: Seat) {
      camera.visit(seat)
      frameDirty = true
    },
    cameraBounce() {
      camera.bounce()
      frameDirty = true
    },
    cameraFlyKey(code: string, down: boolean): boolean {
      const handled = camera.flyKey(code, down)
      if (handled) frameDirty = true
      return handled
    },
    cameraFlyFast(fast: boolean) {
      camera.flyFast(fast)
    },
    cameraFlyStop() {
      camera.flyStop()
    },
    gaze(): Gaze {
      return camera.gaze()
    },

    setMarks(arrows: Arrow[], color: (seat: number) => string, at: (id: string) => Point2 | null) {
      const place = (p: Point) => ('id' in p ? at(p.id) : p)
      marks = arrows.flatMap(a => {
        const from = place(a.from)
        const to = place(a.to)
        return from && to ? [{ from: [from.x, from.z], to: [to.x, to.z], color: color(a.seat) }] : []
      })
      marksDirty = true
    },
    sketchMark(line: { from: Point2; to: Point2; color: string } | null) {
      sketch = line ? { from: [line.from.x, line.from.z], to: [line.to.x, line.to.z], color: line.color } : null
      marksDirty = true
    },
    async setPlayers(input: { figures: FigureSpec[]; seats: Seat[]; mats: (MatSpec | null)[]; views: CardView[] }) {
      seats = input.seats.slice()
      figures.seat(input.figures)
      const bounds = tableTop(input.seats.map(s => s.index), sharedZones)
      const edgeChanged = bounds.mats !== edge
      edge = bounds.mats
      const key = JSON.stringify([
        input.seats.map((s, i) => [s.index, input.mats[i]?.color ?? null, input.mats[i]?.pictureUrl ?? null]),
        input.figures.map(f => [f.seat, f.label, f.color, f.portraitUrl, f.online]),
      ])
      if (key !== lastLaidKey || edgeChanged) {
        lastLaidKey = key
        send({
          op: 'setPlayers',
          edge,
          seats: input.seats.map(s => ({ index: s.index, x: s.x, z: s.z, yaw: s.yaw })),
          mats: input.mats.map(m => (m ? { color: m.color, pictureUrl: m.pictureUrl } : null)),
          figures: input.figures.map(f => ({ seat: f.seat, label: f.label, color: f.color, portraitUrl: f.portraitUrl, online: f.online })),
        })
        if (edgeChanged) renderer.syncCards(input.views, { instant: true })
      }
      frameDirty = true
    },
    setAuras(playable: Record<string, string>) {
      const now = options.auras ? playable : {}
      for (const [id, st] of auras) {
        if (!(id in now)) st.leaving = true
      }
      for (const [id, type] of Object.entries(now)) {
        const spec = AURA_STYLES[type] ?? AURA_STYLES.plain
        const existing = auras.get(id)
        if (existing) {
          existing.style = spec.style
          existing.color = spec.color
          existing.bright = spec.bright
          existing.leaving = false
          existing.age = 0
        } else {
          auras.set(id, {
            style: spec.style,
            color: spec.color,
            bright: spec.bright,
            age: 0,
            time: AURA_POSE_TIME,
            k: options.calm ? 1 : 0,
            leaving: false,
          })
        }
      }
      frameDirty = true
    },
    setGaze(seat: number, gaze: Gaze) {
      figures.look(seat, gaze)
      frameDirty = true
    },
    setReach(seat: number, at: [x: number, z: number] | null) {
      figures.reach(seat, at)
      frameDirty = true
    },
    setMyReach(at: Vec3 | null) {
      figures.reachFor(at)
    },
    resetFigures() {
      figures.letGo()
    },
    playRoll(result: RollResult, seat: number, text: string) {
      dice.play(result, seat, text)
      frameDirty = true
    },
    get shotActive(): boolean {
      return shot.active
    },
    dismissShot() {
      const was = shot.active
      playback.release(lastTime)
      if (was) frameDirty = true
      return was
    },
    stopPlayback() {
      playback.stop()
      pretended.clear()
      frameDirty = true
    },
    offerActions(actions: BattleAction[], now: number) {
      playback.offer(actions, now)
      frameDirty = true
    },
    offerCue(cue: ActionCue, now: number) {
      playback.cue(cue, now)
      frameDirty = true
    },
    actionPanelState(w: number, h: number): ActionPanelState {
      return { cue: shot.shown, box: shot.box(w, h), compact: shot.animated && w < h }
    },

    listenerPose(): ListenerPose {
      return camera.listenerPose()
    },
    mouthPosition,
    mouthDistance(seatIndex: number): number {
      return vec3Dist(mouthPosition(seatIndex), camera.position)
    },

    setConnected(nextLinked: boolean) {
      if (linked === nextLinked) return
      linked = nextLinked
      if (!linked) {
        playback.stop()
        dice.clear()
        auras.clear()
        pretended.clear()
        holograms.clear()
        sprites.clear()
        figures.clear()
        background.reset()
        send({ op: 'clearScope' })
      }
      frameDirty = true
    },
    applyOptions() {
      sendOptions()
      if (!options.auras) {
        for (const st of auras.values()) st.leaving = true
      }
      frameDirty = true
    },
    resize(nextWidth: number, nextHeight: number) {
      width = Math.max(1, nextWidth)
      height = Math.max(1, nextHeight)
      frameDirty = true
    },
    redraw() {
      frameDirty = true
    },
    step(t: number, raiseGoal: number) {
      const dt = Math.min(0.05, Math.max(0, (t - lastTime) / 1000))
      lastTime = t
      const lifting = Math.abs(raiseGoal - raise) > 0.002
      if (lifting) {
        raise = options.calm ? raiseGoal : raise + (raiseGoal - raise) * (1 - Math.exp(-dt * 11))
        frameDirty = true
      } else {
        raise = raiseGoal
      }
      const cameraMoving = camera.update(dt, options.calm)
      if (cameraMoving) {
        callbacks?.onCameraMoved()
        frameDirty = true
      }
      if (figures.talk(s => callbacks?.talkLevel(s) ?? 0)) frameDirty = true
      const myFace = faced ? figures.myFace(camera.gaze()) : null
      figures.mineAt = myFace
      if (myFace) bumps.update(t, myFace, figures.faces(), camera)
      if (figures.update(dt, s => counts.get(`${s}/${HAND}`) ?? 0, camera.position, camera.gaze())) frameDirty = true
      if (updateCards(dt)) frameDirty = true
      const viewsMap = buildViewsMap()
      const eyeNow = shot.active ? shot.viewEye : camera.position
      const pointedOrDragged = dragged.keys().next().value ?? pointedId
      if (holograms.update(dt, eyeNow, viewsMap, pointedOrDragged)) frameDirty = true
      const drawnCards = [...viewsMap.entries()]
        .filter(([, c]) => c.view.zone !== HAND)
        .map(([id, c]) => ({
          id,
          view: c.view,
          front: c.view.front,
          faceUp: c.view.faceUp,
          pose: c.pose,
          facing: seats[c.view.holder]?.yaw,
        }))
      const spritesMoving = sprites.update({
        cards: linked ? drawnCards : [],
        eye: eyeNow,
        nowMs: t,
        reader: options.holograms ? holograms.reader : undefined,
        only: shot.active && shot.animated ? playback.participants : null,
        hidden: !linked || !options.sprites || (shot.active && !shot.animated),
        pointed: pointedOrDragged,
      })
      if (spritesMoving) frameDirty = true
      const bgPayload = background.update(callbacks?.clockNow() ?? null)
      if (bgPayload) send({ op: 'setBackground', ...bgPayload })
      let aurasMoving = false
      for (const [id, st] of [...auras.entries()]) {
        if (!cards.has(id) || (st.leaving && st.k <= 0)) {
          auras.delete(id)
          aurasMoving = true
          continue
        }
        const prevK = st.k
        st.age += dt
        if (options.calm) {
          st.k = st.leaving ? 0 : 1
        } else {
          st.k = clamp(st.k + (st.leaving ? -dt : dt) / 0.35, 0, 1)
          const stir = clamp((AURA_SETTLE_SECS - st.age) / 1.5, 0, 1)
          if (stir > 0) {
            st.time += dt * stir
            aurasMoving = true
          }
        }
        if (st.k !== prevK || st.leaving) aurasMoving = true
      }
      if (aurasMoving) frameDirty = true
      if (dice.update(dt)) frameDirty = true
      shot.update(t, aspect())
      const playing = playback.update(t)
      const shooting = shot.update(t, aspect())
      if (playing || shooting) frameDirty = true
      if (closeUp !== shot.active) {
        closeUp = shot.active
        holograms.hidden = closeUp
        callbacks?.onShotChange(closeUp)
        frameDirty = true
      }
      flushFrame()
      callbacks?.onAfterDraw()
    },
    start(nextCallbacks: RendererCallbacks, frameTick: (t: number) => void) {
      callbacks = nextCallbacks
      lastTime = typeof performance === 'object' ? performance.now() : 0
      if (typeof requestAnimationFrame !== 'function') return
      const loop = (t: number) => {
        if (disposed) return
        frameTick(t)
        rafId = requestAnimationFrame(loop)
      }
      rafId = requestAnimationFrame(loop)
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
      rafId = 0
      if (daylightTimer !== null && typeof clearInterval === 'function') clearInterval(daylightTimer)
      unsubscribeSpriteReady()
      playback.stop()
      dice.clear()
      callbacks = null
      cards.clear()
      selectedSet.clear()
      dragged.clear()
      auras.clear()
      pretended.clear()
      holograms.clear()
      sprites.clear()
      figures.clear()
      background.reset()
      send({ op: 'clearScope' })
    },
  }

  return renderer
}
