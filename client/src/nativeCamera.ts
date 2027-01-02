import { HOME, toSeat, type Seat } from '../../shared/layout.ts'
import type { Gaze } from '../../shared/types.ts'
import {
  applyQuat, cameraMatrices, clamp, quatFromYawPitch, smoothstep,
  vec3Add, vec3Dist, vec3Dot, vec3Len, vec3Lerp, vec3Norm, vec3Scale, vec3Sub,
  type Mat4, type Quat,
} from './nativeMath.ts'
import type { ListenerPose, Vec3 } from './tableRenderer.ts'

export const FOV = 56
export const NEAR = 0.3
export const FAR = 130

const LOWEST = 0.7, HIGHEST = 7, FARTHEST = 14, STEP = 0.004
const SETTLED = 0.002
const DAZED = 0.6
const TURN = 2.1
const OVER = { up: 1.2, ahead: 0.9, pitch: -0.85 }
const SKY_MIN: Vec3 = [-26, 0.5, -16]
const SKY_MAX: Vec3 = [26, 12, 16]
const FLY_SPEED = 6, FAST_SPEED = 16

const WAYS: Record<string, [number, number, number]> = {
  KeyW: [0, 0, 1], ArrowUp: [0, 0, 1],
  KeyS: [0, 0, -1], ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0], ArrowRight: [1, 0, 0],
  KeyE: [0, 1, 0], KeyQ: [0, -1, 0],
}

const around = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI
const stretched = (lean: number) => TURN + (Math.PI - TURN) * smoothstep(lean, 0.5, 2)
const clampSky = (v: Vec3): Vec3 => [
  clamp(v[0], SKY_MIN[0], SKY_MAX[0]),
  clamp(v[1], SKY_MIN[1], SKY_MAX[1]),
  clamp(v[2], SKY_MIN[2], SKY_MAX[2]),
]
const turnAway = (at: Vec3, to: Vec3, n: Vec3): Vec3 => {
  const into = vec3Dot(vec3Sub(to, at), n)
  return into < 0 ? vec3Add(to, vec3Scale(n, -into)) : to
}

export interface NativeCamera {
  readonly position: Vec3
  readonly quaternion: Quat
  readonly yaw: number
  readonly pitch: number
  readonly fov: number
  readonly near: number
  readonly far: number
  readonly gliding: boolean
  readonly ready: boolean
  forward(): Vec3
  up(): Vec3
  viewProj(aspect: number): Mat4
  invViewProj(aspect: number): Mat4
  look(dx: number, dy: number): void
  zoom(amount: number): void
  visit(s: Seat): void
  reset(): void
  bounce(): void
  shove(delta: Vec3, normal: Vec3): void
  flyKey(code: string, down: boolean): boolean
  flyFast(fast: boolean): void
  flyStop(): void
  gaze(): Gaze
  listenerPose(): ListenerPose
  update(dt: number, calm: boolean): boolean
}

function makeMatrixCache(getPos: () => Vec3, getQuat: () => Quat) {
  let cachedAspect = -1
  let cachedPos: Vec3 = [NaN, NaN, NaN]
  let cachedQuat: Quat = [NaN, NaN, NaN, NaN]
  let cached: ReturnType<typeof cameraMatrices> | null = null
  const get = (aspect: number) => {
    const p = getPos(), q = getQuat()
    if (
      !cached || cachedAspect !== aspect ||
      cachedPos[0] !== p[0] || cachedPos[1] !== p[1] || cachedPos[2] !== p[2] ||
      cachedQuat[0] !== q[0] || cachedQuat[1] !== q[1] || cachedQuat[2] !== q[2] || cachedQuat[3] !== q[3]
    ) {
      cachedAspect = aspect
      cachedPos = [p[0], p[1], p[2]]
      cachedQuat = [q[0], q[1], q[2], q[3]]
      cached = cameraMatrices(p, q, FOV, aspect, NEAR, FAR)
    }
    return cached
  }
  return get
}

/** Exact port of `SeatCamera` from `client/src/camera.ts` without Three.js. */
export function createNativeSeatCamera(home: Seat): NativeCamera {
  let yaw = home.yaw
  let pitch = HOME.pitch
  let position: Vec3 = [0, 0, 0]
  let quaternion: Quat = [0, 0, 0, 1]
  let lean: Vec3 = [0, 0, 0]
  let leanTo: Vec3 = [0, 0, 0]
  let turnTo: { yaw: number; pitch: number } | null = null
  let gliding = false
  let dazed = 0

  const spot = (s: Seat): Vec3 => [s.x, HOME.y, s.z + (home.yaw === 0 ? 1 : -1) * HOME.back]
  const seat = spot(home)
  const apply = () => {
    quaternion = quatFromYawPitch(yaw, pitch)
    position = vec3Add(seat, lean)
  }
  const hold = () => {
    const most = stretched(vec3Len(lean))
    yaw = clamp(yaw, home.yaw - most, home.yaw + most)
  }
  apply()

  const mats = makeMatrixCache(() => position, () => quaternion)

  const cam: NativeCamera = {
    get position(): Vec3 { return [position[0], position[1], position[2]] },
    get quaternion(): Quat { return [quaternion[0], quaternion[1], quaternion[2], quaternion[3]] },
    get yaw() { return yaw },
    get pitch() { return pitch },
    fov: FOV,
    near: NEAR,
    far: FAR,
    get gliding() { return gliding },
    get ready() {
      return !gliding && !turnTo && !dazed && vec3Len(lean) < SETTLED && vec3Len(leanTo) < SETTLED
    },
    forward: () => applyQuat([0, 0, -1], quaternion),
    up: () => applyQuat([0, 1, 0], quaternion),
    viewProj: aspect => mats(aspect).viewProj,
    invViewProj: aspect => mats(aspect).invViewProj,
    look(dx: number, dy: number) {
      turnTo = null
      yaw -= dx * 0.0028
      hold()
      pitch = clamp(pitch - dy * 0.0028, -1.5, 0.45)
      apply()
    },
    zoom(amount: number) {
      if (dazed) return
      gliding = false
      const step = Math.abs(amount) * STEP
      if (amount > 0) {
        const len = vec3Len(leanTo)
        const nextLen = Math.max(0, len - step)
        leanTo = len > 1e-8 ? vec3Scale(leanTo, nextLen / len) : [0, 0, 0]
        return
      }
      const raw = vec3Add(leanTo, vec3Scale(cam.forward(), step))
      const next: Vec3 = [raw[0], clamp(raw[1], LOWEST - seat[1], HIGHEST - seat[1]), raw[2]]
      if (vec3Len(next) <= FARTHEST) leanTo = next
    },
    visit(s: Seat) {
      const beside = s.yaw === home.yaw && s.index !== home.index
      leanTo = vec3Sub(spot(s), seat)
      if (beside) leanTo = vec3Add(leanTo, [0, OVER.up, (home.yaw ? 1 : -1) * OVER.ahead])
      turnTo = { yaw: home.yaw, pitch: beside ? OVER.pitch : HOME.pitch }
      gliding = true
    },
    reset() {
      cam.visit(home)
    },
    bounce() {
      if (vec3Len(lean) > 0.5) cam.reset()
      else {
        leanTo = [0, 0, 0]
        gliding = true
      }
      dazed = DAZED
    },
    shove(delta: Vec3, normal: Vec3) {
      lean = [lean[0] + delta[0], Math.max(LOWEST - seat[1], lean[1] + delta[1]), lean[2] + delta[2]]
      if (!gliding) leanTo = turnAway(lean, leanTo, normal)
      apply()
    },
    flyKey: () => false,
    flyFast: () => {},
    flyStop: () => {},
    gaze(): Gaze {
      const q = toSeat(home, position[0], position[2])
      return { eye: [q.x, position[1], q.z], yaw: yaw - home.yaw, pitch }
    },
    listenerPose(): ListenerPose {
      return {
        position: [position[0], position[1], position[2]],
        forward: applyQuat([0, 0, -1], quaternion),
        up: applyQuat([0, 1, 0], quaternion),
      }
    },
    update(dt: number, calm: boolean): boolean {
      dazed = Math.max(0, dazed - dt)
      const off = vec3Dist(lean, leanTo)
      const turn = turnTo ? Math.abs(turnTo.yaw - yaw) + Math.abs(turnTo.pitch - pitch) : 0
      if (!off && !turnTo) {
        gliding = false
        return dazed > 0
      }
      const k = calm ? 1 : 1 - Math.exp(-dt * 10)
      if (off < SETTLED) lean = [leanTo[0], leanTo[1], leanTo[2]]
      else lean = vec3Lerp(lean, leanTo, k)
      if (!turnTo) hold()
      if (turnTo) {
        if (turn < 0.001 || k === 1) {
          yaw = turnTo.yaw
          pitch = turnTo.pitch
          turnTo = null
        } else {
          yaw += (turnTo.yaw - yaw) * k
          pitch += (turnTo.pitch - pitch) * k
        }
      }
      apply()
      return true
    },
  }
  return cam
}

/** Exact port of `FlyCamera` from `client/src/camera.ts` without Three.js. */
export function createNativeFlyCamera(watcherIndex = 0): NativeCamera {
  const start = (watcherIndex % 2 ? 1 : -1) * Math.ceil(watcherIndex / 2) * 0.9
  let yaw = 0
  let pitch = HOME.pitch - 0.22
  let fast = false
  let gliding = false
  let dazed = 0
  let at: Vec3 = [start, HOME.y + 2.4, 5.8]
  let to: Vec3 = [at[0], at[1], at[2]]
  let quaternion: Quat = quatFromYawPitch(yaw, pitch)
  let turnTo: { yaw: number; pitch: number } | null = null
  const keys = new Set<string>()

  const apply = () => {
    quaternion = quatFromYawPitch(yaw, pitch)
  }
  const go = (x: number, y: number, z: number, nextYaw: number) => {
    to = clampSky([x, y, z])
    turnTo = { yaw: yaw + around(nextYaw - yaw), pitch: HOME.pitch - 0.22 }
    gliding = true
  }
  const mats = makeMatrixCache(() => at, () => quaternion)

  const cam: NativeCamera = {
    get position(): Vec3 { return [at[0], at[1], at[2]] },
    get quaternion(): Quat { return [quaternion[0], quaternion[1], quaternion[2], quaternion[3]] },
    get yaw() { return yaw },
    get pitch() { return pitch },
    fov: FOV,
    near: NEAR,
    far: FAR,
    get gliding() { return gliding },
    ready: false,
    forward: () => applyQuat([0, 0, -1], quaternion),
    up: () => applyQuat([0, 1, 0], quaternion),
    viewProj: aspect => mats(aspect).viewProj,
    invViewProj: aspect => mats(aspect).invViewProj,
    look(dx: number, dy: number) {
      turnTo = null
      yaw = around(yaw - dx * 0.0028)
      pitch = clamp(pitch - dy * 0.0028, -1.5, 1.5)
      apply()
    },
    zoom(amount: number) {
      if (dazed) return
      gliding = false
      to = clampSky(vec3Add(to, vec3Scale(cam.forward(), -amount * STEP)))
    },
    visit(s: Seat) {
      go(s.x, HOME.y + 2.4, s.z + (s.yaw ? -1 : 1) * HOME.back, s.yaw)
    },
    reset() {
      go(start, HOME.y + 2.4, 5.8, 0)
    },
    bounce() {
      cam.reset()
      dazed = DAZED
    },
    shove(delta: Vec3, normal: Vec3) {
      at = clampSky(vec3Add(at, delta))
      if (!gliding) to = clampSky(turnAway(at, to, normal))
      apply()
    },
    flyKey(code: string, down: boolean): boolean {
      if (!Object.hasOwn(WAYS, code)) return false
      if (down) keys.add(code)
      else keys.delete(code)
      return true
    },
    flyFast(nextFast: boolean) {
      fast = nextFast
    },
    flyStop() {
      keys.clear()
      fast = false
    },
    gaze(): Gaze {
      return { eye: [at[0], at[1], at[2]], yaw: around(yaw), pitch }
    },
    listenerPose(): ListenerPose {
      return {
        position: [at[0], at[1], at[2]],
        forward: applyQuat([0, 0, -1], quaternion),
        up: applyQuat([0, 1, 0], quaternion),
      }
    },
    update(dt: number, calm: boolean): boolean {
      dazed = Math.max(0, dazed - dt)
      if (keys.size && !dazed) {
        let wx = 0, wy = 0, wz = 0
        for (const k of keys) {
          const [x, y, z] = WAYS[k]
          wx += x; wy += y; wz -= z
        }
        const horiz = applyQuat([wx, 0, wz], quaternion)
        const dir: Vec3 = [horiz[0], horiz[1] + wy, horiz[2]]
        if (vec3Len(dir) > 1e-6) {
          turnTo = null
          gliding = false
          to = clampSky(vec3Add(to, vec3Scale(vec3Norm(dir), (fast ? FAST_SPEED : FLY_SPEED) * dt)))
        }
      }
      const off = vec3Dist(at, to)
      if (!off && !turnTo) {
        gliding = false
        return keys.size > 0 || dazed > 0
      }
      const k = calm ? 1 : 1 - Math.exp(-dt * 10)
      if (off < 0.002) at = [to[0], to[1], to[2]]
      else at = vec3Lerp(at, to, k)
      if (turnTo) {
        if (Math.abs(turnTo.yaw - yaw) + Math.abs(turnTo.pitch - pitch) < 0.001 || k === 1) {
          yaw = turnTo.yaw
          pitch = turnTo.pitch
          turnTo = null
        } else {
          yaw += (turnTo.yaw - yaw) * k
          pitch += (turnTo.pitch - pitch) * k
        }
      }
      apply()
      return true
    },
  }
  return cam
}
