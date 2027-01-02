import type { BattleAction, BattlePlace, Condition, MoveName } from '../../shared/battle.ts'
import { CARD_H, CARD_W } from '../../shared/layout.ts'
import type { ActionCue } from '../../shared/messages.ts'
import type { CardFront } from '../../shared/types.ts'
import { MOVE_SPECS, moveVariant, type MoveFamily } from './battle/moveCatalog.ts'
import { play, stopAll, type SoundName } from './battle/sounds.ts'
import { holdFor, type NativeCardPose, type NativeShotPort } from './nativeActionCam.ts'
import {
  applyQuat, clamp, quatFromAxisAngle, quatMul, quatSlerp, smoothstep,
  vec3Add, vec3Dist, vec3Lerp, vec3Norm, vec3Scale, vec3Sub,
  type Quat,
} from './nativeMath.ts'
import { options } from './options.ts'
import type { Vec3 } from './tableRenderer.ts'

export type PropLook =
  | 'dart' | 'trail' | 'ring' | 'starburst' | 'arc' | 'blade' | 'spiral' | 'cloud' | 'bubble' | 'leaf'
  | 'net' | 'shield' | 'glow' | 'cardback' | 'sweep' | 'hammer' | 'star' | 'wave' | 'crescent' | 'prism'

export interface NativePropSample {
  look: PropLook
  p: [number, number, number]
  q: Quat
  s: number
  color: string
  rim?: string
  opacity: number
}

export interface NativeEmitter {
  shape: 'ember' | 'toon' | 'flame' | 'smoke'
  n: number
  from: 'marker' | 'card' | 'border'
  wait?: number
  over: number
  life: [number, number]
  size: [number, number]
  up: [number, number]
  out: number
  drag: number
  lift: number
  sway: number
  young: string
  old: string
  solid: number
}

export interface NativeParticleSpec {
  at: [number, number, number]
  wait: number
  speed: [number, number, number]
  life: number
  size: [number, number]
  shape: number
  seed: number
  drag: number
  lift: number
  sway: number
  solid: number
  young: string
  old: string
  rate: number
}

export interface NativeBurstEvent {
  pos: [number, number, number]
  yaw: number
  particles: NativeParticleSpec[]
}

export interface NativeCast {
  action: BattleAction
  source: NativeCardPose
  at(place: BattlePlace): NativeCardPose
  calm: boolean
}

interface NativeProp {
  look: PropLook
  color: string
  rim?: string
  from: number
  to: number
  sample(k: number, out: NativeCardPose): number | void
}

interface NativeMotion {
  id: string
  from: number
  to: number
  sample(ms: number, out: NativeCardPose): void
}

interface NativeMarker {
  at: number
  sound?: SoundName
  burst?: { pose: NativeCardPose; look: NativeEmitter[]; amount?: number; rate?: number }
}

export interface NativeTimeline {
  length: number
  bounds: Vec3[]
  motions: NativeMotion[]
  props: NativeProp[]
  markers: NativeMarker[]
}

export interface NativePlaybackParts {
  camera: NativeShotPort
  cast(action: BattleAction): NativeCast | null
  pretend(id: string, pose: NativeCardPose | null, front?: CardFront): void
  live(id: string): NativeCardPose | null
  gone(id: string): boolean
  onBurst(burst: NativeBurstEvent): void
  onClearEffects(): void
}

const UP: Vec3 = [0, 1, 0]
const BLEND_MS = 200
const SEEN_MAX = 1000
const CARDBACK = '#5b2333'
const CARDBACK_RIM = '#9a5566'
const SHAPES: readonly NativeEmitter['shape'][] = ['ember', 'toon', 'flame', 'smoke']
const CONDITION_COLORS: Record<Condition, string> = {
  poisoned: '#9a59d6',
  burned: '#f26a2e',
  confused: '#e2c94c',
  asleep: '#6fa0e8',
  paralyzed: '#f5d442',
}
const SPARK_LOOK: NativeEmitter[] = [
  { shape: 'ember', n: 10, from: 'marker', over: 0.2, life: [0.3, 0.6], size: [0.05, 0.02], up: [0.4, 0.9], out: 0.5, drag: 1.5, lift: -1.5, sway: 0, young: '#fff4c8', old: '#c9a2ff', solid: 0.3 },
]
const PUFF_LOOK: NativeEmitter[] = [
  { shape: 'smoke', n: 6, from: 'marker', over: 0.3, life: [0.5, 0.9], size: [0.2, 0.35], up: [0.1, 0.3], out: 0.25, drag: 2, lift: 0.02, sway: 0.02, young: '#8d5cd6', old: '#4b2f7a', solid: 1 },
]
const DUST_LOOK: NativeEmitter[] = [
  { shape: 'smoke', n: 7, from: 'marker', over: 0.25, life: [0.6, 1.0], size: [0.18, 0.3], up: [0.05, 0.2], out: 0.4, drag: 2.2, lift: 0.01, sway: 0.03, young: '#d8c39a', old: '#8a7756', solid: 1 },
]
const FLAME_LOOK: NativeEmitter[] = [
  { shape: 'flame', n: 12, from: 'marker', over: 0.28, life: [0.4, 0.75], size: [0.2, 0.28], up: [0.15, 0.5], out: 0.22, drag: 1.5, lift: 0.35, sway: 0.02, young: '#ff9a2e', old: '#d92a0c', solid: 0.6 },
  { shape: 'ember', n: 8, from: 'marker', over: 0.25, life: [0.5, 0.9], size: [0.05, 0.02], up: [0.4, 0.9], out: 0.45, drag: 1.2, lift: -0.9, sway: 0.02, young: '#ffd873', old: '#e2401a', solid: 0.35 },
]

function borderPoint(k: number): [number, number] {
  let d = (k % 1) * 2 * (CARD_W + CARD_H)
  const w = CARD_W * 0.5, h = CARD_H * 0.5
  if (d < CARD_W) return [d - w, -h]; d -= CARD_W
  if (d < CARD_H) return [w, d - h]; d -= CARD_H
  return d < CARD_W ? [w - d, h] : [-w, h - (d - CARD_W)]
}

/** Scatter particle specs around a card pose, honoring `options.calm` and `options.quality`. */
export function scatterParticles(
  look: NativeEmitter[],
  amountScale = 1,
  rate = 1,
  random = Math.random,
): NativeParticleSpec[] {
  if (options.calm) return []
  const qualityMul = options.quality === 'low' ? 0.5 : 1
  const amount = amountScale * qualityMul
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1
  const out: NativeParticleSpec[] = []
  for (const e of look) {
    const count = Math.max(0, Math.round(e.n * amount))
    for (let i = 0; i < count; i++) {
      const turn = random() * Math.PI * 2
      const far = Math.sqrt(random()) * 0.07
      const [x, z] = e.from === 'marker'
        ? [Math.cos(turn) * far, Math.sin(turn) * far]
        : e.from === 'card'
          ? [(random() - 0.5) * CARD_W * 0.8, (random() - 0.5) * CARD_H * 0.8]
          : borderPoint((i + random() * 0.6) / Math.max(1, count))
      const speedOut = e.out * (0.3 + 0.7 * random())
      out.push({
        at: [x, 0.01, z],
        wait: (e.wait ?? 0) + e.over * (e.from === 'border' ? i / Math.max(1, count) : random()),
        speed: [Math.cos(turn) * speedOut, e.up[0] + (e.up[1] - e.up[0]) * random(), Math.sin(turn) * speedOut],
        life: e.life[0] + (e.life[1] - e.life[0]) * random(),
        size: [
          e.size[0] * (0.75 + 0.5 * random()),
          e.size[1] * (0.75 + 0.5 * random()),
        ],
        shape: SHAPES.indexOf(e.shape),
        seed: random(),
        drag: e.drag,
        lift: e.lift,
        sway: e.sway,
        solid: e.solid,
        young: e.young,
        old: e.old,
        rate: safeRate,
      })
    }
  }
  return out
}

const put = (out: NativeCardPose, x: number, y: number, z: number, s = 1, yaw = 0) => {
  out.p[0] = x; out.p[1] = y; out.p[2] = z
  out.q = quatFromAxisAngle(UP, yaw)
  out.s = s
}
const heading = (dx: number, dz: number) => Math.atan2(-dz, dx)
const makePose = (): NativeCardPose => ({ p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 })
const clonePose = (p: NativeCardPose): NativeCardPose => ({ p: [p.p[0], p.p[1], p.p[2]], q: [p.q[0], p.q[1], p.q[2], p.q[3]], s: p.s })
const liftedPose = (p: NativeCardPose, dy = 0.04): NativeCardPose => ({ p: [p.p[0], p.p[1] + dy, p.p[2]], q: [p.q[0], p.q[1], p.q[2], p.q[3]], s: p.s })
const burstEnd = (b: NativeMarker['burst']): number => {
  if (!b) return 0
  const rate = b.rate && b.rate > 0 ? b.rate : 1
  return b.look.reduce((end, e) => Math.max(end, ((e.wait ?? 0) + e.over + e.life[1]) / rate * 1000), 0)
}

function placesOf(a: BattleAction): BattlePlace[] {
  const out: BattlePlace[] = [a.source]
  for (const o of a.outcomes) switch (o.what) {
    case 'hit': case 'condition': case 'recovery': out.push(o.target); break
    case 'switch': case 'cards': case 'evolve':
      out.push(o.from, o.to)
      if (o.what === 'evolve' && o.pile) out.push(o.pile)
      break
    case 'attach': out.push(o.host, ...o.cards); if (o.from) out.push(o.from); break
    case 'detach': out.push(o.host, ...o.cards); if (o.to) out.push(o.to); break
    case 'bench': out.push(o.card); if (o.from) out.push(o.from); break
  }
  return out
}

function boundsFor(poses: NativeCardPose[]): Vec3[] {
  const pts: Vec3[] = []
  for (const pose of poses) {
    const hw = (CARD_W * pose.s) * 0.55
    const hh = (CARD_H * pose.s) * 0.55
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pts.push(vec3Add(applyQuat([cx * hw, 0.08, cz * hh], pose.q), pose.p))
    }
  }
  return pts
}

function aheadOf(cast: NativeCast, dist = 1.2): NativeCardPose {
  const q = clonePose(cast.source).q
  const fwd = applyQuat([0, 0, -1], q)
  const p = vec3Add(cast.source.p, vec3Scale(fwd, dist * cast.source.s))
  return { p: [p[0], p[1], p[2]], q, s: cast.source.s }
}

function resolveFamily(key: string): { family: MoveFamily; color: string; rim: string; sound: SoundName } {
  const spec = (MOVE_SPECS as Record<string, { family: MoveFamily; color: string; rim: string } | undefined>)[key]
  if (spec) {
    return {
      family: spec.family,
      color: spec.color,
      rim: spec.rim,
      sound: `move:${key as MoveName}`,
    }
  }
  const lower = key.toLowerCase()
  if (/hydro|water|surf|splash|bubble|ice|aqua/.test(lower)) return { family: 'waterJet', color: '#7fc8ee', rim: '#4aa8d8', sound: 'splash' }
  if (/flame|fire|burn|singe|ember|heat|blast/.test(lower)) return { family: 'flameJet', color: '#ff8a42', rim: '#ffd08a', sound: 'sizzle' }
  if (/hammer|press|slam|crush|pound|blow/.test(lower)) return { family: 'press', color: '#c9b8a0', rim: '#a9b4c0', sound: 'slam' }
  if (/poison|powder|mist|smoke|confus|hypno|sleep|yawn/.test(lower)) return { family: 'status', color: '#a86cd8', rim: '#e0d0f5', sound: 'hiss' }
  if (/gust|wind|wing|air|tornado|hurricane/.test(lower)) return { family: 'gust', color: '#e8f4ff', rim: '#c4e0f0', sound: 'gale' }
  if (/bite|gnaw|crunch|fang/.test(lower)) return { family: 'jaws', color: '#d8c9a8', rim: '#e8b4a0', sound: 'crunch' }
  if (/slash|claw|cut|scissor|scratch|blade/.test(lower)) return { family: 'claw', color: '#e8f4ff', rim: '#ffd9d0', sound: 'snap' }
  if (/leaf|vine|seed|absorb|drain/.test(lower)) return { family: 'leaf', color: '#8ed27c', rim: '#9fd86a', sound: 'rustle' }
  if (/recover|heal|lunar|blessing|rest/.test(lower)) return { family: 'recover', color: '#78e8a8', rim: '#d8ffe8', sound: 'chime' }
  if (/ray|beam|psy|thunder|shock|spark|lightning/.test(lower)) return { family: 'ray', color: '#b9c8ff', rim: '#ffe9a0', sound: 'buzz' }
  return { family: 'charge', color: '#d8c39a', rim: '#ffd36b', sound: 'thump' }
}

/** Pure-TS battle animation timeline builder mirroring `client/src/battle/animations.ts`. */
export function nativeAnimate(cast: NativeCast): NativeTimeline {
  const { action } = cast
  const src = cast.source
  const resolved = resolveFamily(action.key)
  const hitTargets: { pose: NativeCardPose; prevented: boolean; conditions: Condition[] }[] = []
  const seenTargets: BattlePlace[] = []
  const samePlace = (a: BattlePlace, b: BattlePlace) =>
    a.at === 'card' && b.at === 'card' ? a.id === b.id : a.at === 'zone' && b.at === 'zone' && a.seat === b.seat && a.zone === b.zone

  for (const o of action.outcomes) {
    if (o.what === 'hit' || o.what === 'condition') {
      const idx = seenTargets.findIndex(p => samePlace(p, o.target))
      let entry = idx >= 0 ? hitTargets[idx] : undefined
      if (!entry) {
        seenTargets.push(o.target)
        entry = { pose: cast.at(o.target), prevented: false, conditions: [] }
        hitTargets.push(entry)
      }
      if (o.what === 'hit') entry.prevented ||= !!o.prevented
      else entry.conditions.push(o.which)
    }
  }

  const allPoses: NativeCardPose[] = [src, ...hitTargets.map(t => t.pose)]
  const target = hitTargets[0]?.pose ?? aheadOf(cast, Math.max(1.2, Math.abs(src.p[2]) * 1.6))
  const tl: NativeTimeline = { length: 1000, bounds: boundsFor(allPoses), motions: [], props: [], markers: [] }
  const addProp = (look: PropLook, color: string, from: number, to: number, sample: NativeProp['sample'], rim?: string) => {
    tl.props.push({ look, color, from, to, sample, ...(rim ? { rim } : {}) })
  }
  const addRing = (color: string, at: NativeCardPose, from: number, to: number, r0: number, r1: number) => {
    addProp('ring', color, from, to, (k, out) => { put(out, at.p[0], at.p[1] + 0.035, at.p[2], r0 + (r1 - r0) * k); return 1 - k })
  }
  const addBurst = (atMs: number, pose: NativeCardPose, look: NativeEmitter[], amount = 1, rate = 1) => {
    tl.markers.push({ at: atMs, burst: { pose: liftedPose(pose, 0.03), look, amount, rate } })
  }

  // Reduced motion: still glows and main sound only; zero card motion and zero particles.
  if (cast.calm) {
    const ms = 900
    const glowAt = (pose: NativeCardPose) => addProp('glow', '#ffd36b', 0, ms, (k, out) => {
      put(out, pose.p[0], pose.p[1] + 0.03, pose.p[2], pose.s * 1.35)
      return 0.55 * (1 - k)
    })
    glowAt(src)
    if (!action.missed) {
      for (const t of hitTargets) glowAt(t.pose)
    }
    tl.markers.push({ at: 0, sound: action.missed ? 'swish' : resolved.sound })
    tl.length = 1000
    return tl
  }

  const dx = target.p[0] - src.p[0]
  const dz = target.p[2] - src.p[2]
  const dist = Math.max(0.15, Math.hypot(dx, dz))
  const yaw = heading(dx, dz)
  const dirX = dx / dist, dirZ = dz / dist
  const sideX = -dirZ, sideZ = dirX
  const missed = !!action.missed
  const variant = action.key in MOVE_SPECS ? moveVariant(action.key as MoveName) : 0.5
  let contactAt = 650

  switch (resolved.family) {
    case 'charge':
    case 'roll':
    case 'flop':
    case 'jab':
    case 'dust': {
      contactAt = 650
      const srcId = action.source.at === 'card' ? action.source.id : null
      if (srcId) {
        const reach = Math.max(0.25, dist - CARD_H * 0.65)
        tl.motions.push({
          id: srcId,
          from: 0,
          to: 1200,
          sample(ms, out) {
            out.q = [src.q[0], src.q[1], src.q[2], src.q[3]]
            out.s = src.s
            let along = 0, lift = 0, across = 0
            if (missed) {
              const k = smoothstep(ms / 1200, 0, 1)
              along = Math.sin(Math.PI * k) * (reach + 0.35)
              across = Math.sin(Math.PI * k) * 0.55
              lift = Math.sin(Math.PI * k) * 0.35
            } else if (ms < 250) {
              along = smoothstep(ms / 250, 0, 1) * 0.12
              lift = smoothstep(ms / 250, 0, 1) * 0.18
            } else if (ms < 400) {
              along = 0.12
              lift = 0.18
            } else if (ms < 500) {
              along = 0.12 - smoothstep((ms - 400) / 100, 0, 1) * 0.24
              lift = 0.24
            } else if (ms < 650) {
              const k = (ms - 500) / 150
              along = -0.12 + k * k * (reach + 0.12)
              lift = 0.24 + k * 0.1
            } else if (ms < 800) {
              const k = 1 - (1 - (ms - 650) / 150) ** 2
              along = reach - k * 0.14
              lift = 0.34 * (1 - k * 0.4)
            } else {
              const k = smoothstep((ms - 800) / 400, 0, 1)
              along = (reach - 0.14) * (1 - k)
              lift = 0.2 * (1 - k)
            }
            out.p[0] = src.p[0] + dirX * along + sideX * across
            out.p[1] = src.p[1] + lift
            out.p[2] = src.p[2] + dirZ * along + sideZ * across
          },
        })
      }
      tl.markers.push({ at: 0, sound: 'whoosh' })
      if (!missed) {
        addBurst(contactAt, target, resolved.family === 'dust' ? DUST_LOOK : SPARK_LOOK, 1 + 0.3 * variant)
        addRing(resolved.color, target, contactAt, contactAt + 420, 0.2, 0.95)
      }
      break
    }
    case 'ray':
    case 'flameJet':
    case 'waterJet': {
      contactAt = 480
      const look: PropLook = resolved.family === 'flameJet' ? 'trail' : resolved.family === 'waterJet' ? 'wave' : 'dart'
      addProp(look, resolved.color, 120, 620, (k, out) => {
        const px = src.p[0] + dx * k
        const pz = src.p[2] + dz * k
        put(out, px, src.p[1] + 0.18 + Math.sin(k * Math.PI) * 0.14, pz, 0.75 + 0.55 * Math.sin(k * Math.PI), yaw)
        return Math.sin(k * Math.PI)
      }, resolved.rim)
      addProp('trail', resolved.rim, 100, 600, (k, out) => {
        const px = src.p[0] + dx * (0.5 * k)
        const pz = src.p[2] + dz * (0.5 * k)
        put(out, px, src.p[1] + 0.14, pz, Math.max(0.3, dist * k), yaw)
        return 0.75 * (1 - k * 0.5)
      })
      if (!missed) {
        addBurst(contactAt, target, resolved.family === 'flameJet' ? FLAME_LOOK : SPARK_LOOK)
        addRing(resolved.color, target, contactAt, contactAt + 420, 0.18, 0.85)
      }
      break
    }
    case 'wave':
    case 'gust': {
      contactAt = 560
      const waveLook: PropLook = resolved.family === 'wave' ? 'wave' : 'sweep'
      addProp(waveLook, resolved.color, 100, 820, (k, out) => {
        const e = smoothstep(k, 0, 1)
        put(out, src.p[0] + dx * e, src.p[1] + 0.12 + Math.sin(k * Math.PI) * 0.2, src.p[2] + dz * e, 0.8 + 0.7 * e, yaw)
        return Math.sin(Math.PI * k) * 0.92
      }, resolved.rim)
      if (!missed) {
        addBurst(contactAt, target, PUFF_LOOK, 0.9)
        addRing(resolved.rim, target, contactAt, contactAt + 480, 0.2, 1.05)
      }
      break
    }
    case 'orb':
    case 'star':
    case 'fireBurst': {
      contactAt = 540
      const orbLook: PropLook = resolved.family === 'star' ? 'star' : resolved.family === 'fireBurst' ? 'glow' : 'bubble'
      addProp(orbLook, resolved.color, 80, 620, (k, out) => {
        const p = vec3Lerp(src.p, target.p, k)
        put(out, p[0], p[1] + 0.15 + Math.sin(k * Math.PI) * 0.55, p[2], 0.35 + 0.25 * Math.sin(k * Math.PI), k * 6)
        return 0.95
      }, resolved.rim)
      if (!missed) {
        addProp('starburst', resolved.rim, contactAt, contactAt + 340, (k, out) => {
          put(out, target.p[0], target.p[1] + 0.08, target.p[2], 0.25 + 0.85 * k, k * 2)
          return 1 - k
        })
        addBurst(contactAt, target, resolved.family === 'fireBurst' ? FLAME_LOOK : SPARK_LOOK)
      }
      break
    }
    case 'status': {
      contactAt = 520
      addProp('cloud', resolved.color, 80, 960, (k, out) => {
        const e = smoothstep(Math.min(1, k * 1.4), 0, 1)
        const p = vec3Lerp(src.p, target.p, e)
        put(out, p[0], p[1] + 0.18 + Math.sin(k * 9) * 0.05, p[2], 0.45 + 0.55 * e, k * 1.5)
        return k < 0.7 ? 0.82 : 0.82 * (1 - (k - 0.7) / 0.3)
      })
      if (!missed) addBurst(contactAt, target, PUFF_LOOK)
      break
    }
    case 'jaws':
    case 'claw':
    case 'leaf': {
      contactAt = 460
      const bladeLook: PropLook = resolved.family === 'jaws' ? 'arc' : resolved.family === 'leaf' ? 'leaf' : 'blade'
      for (const sgn of [-1, 1]) {
        addProp(bladeLook, resolved.color, 200, 680, (k, out) => {
          const offset = (1 - Math.sin(Math.min(1, k * 1.5) * Math.PI * 0.5)) * 0.32 * sgn
          put(out, target.p[0] + sideX * offset, target.p[1] + 0.14, target.p[2] + sideZ * offset, 0.75 + 0.2 * k, yaw + sgn * (resolved.family === 'claw' ? 0.55 : 0.25))
          return Math.sin(Math.PI * k)
        })
      }
      if (!missed) addBurst(contactAt, target, resolved.family === 'leaf' ? DUST_LOOK : SPARK_LOOK)
      break
    }
    case 'press': {
      contactAt = 560
      addProp('hammer', resolved.color, 150, 740, (k, out) => {
        const drop = k < 0.65 ? smoothstep(k / 0.65, 0, 1) : 1
        put(out, target.p[0], target.p[1] + (1 - drop) * 0.9 + 0.08, target.p[2], 0.65 + 0.25 * drop, yaw)
        return k < 0.78 ? 1 : 1 - (k - 0.78) / 0.22
      }, resolved.rim)
      if (!missed) {
        addRing(resolved.rim, target, contactAt, contactAt + 420, 0.2, 1.0)
        addBurst(contactAt, target, DUST_LOOK)
      }
      break
    }
    case 'recover':
    case 'drain': {
      contactAt = 400
      addProp('glow', '#78e8a8', 60, 880, (k, out) => {
        put(out, src.p[0], src.p[1] + 0.05, src.p[2], 0.8 + 0.4 * k)
        return Math.sin(Math.PI * k) * 0.7
      })
      addProp('star', '#d8ffe8', 150, 850, (k, out) => {
        put(out, src.p[0], src.p[1] + 0.1 + k * 0.55, src.p[2], 0.35 + 0.15 * k, k * 4)
        return Math.sin(Math.PI * k)
      })
      break
    }
    default: {
      // cards / search / bench
      contactAt = 420
      addRing(resolved.color, src, 80, 620, 0.25, 0.95)
      addProp('star', resolved.rim, 140, 740, (k, out) => {
        put(out, src.p[0], src.p[1] + 0.1 + k * 0.45, src.p[2], 0.3 + 0.15 * k, k * 3)
        return Math.sin(Math.PI * k)
      })
      break
    }
  }

  // Contact, prevented shield, condition rings, and target recoil.
  if (missed) {
    tl.markers.push({ at: contactAt, sound: 'swish' })
  } else {
    tl.markers.push({ at: contactAt, sound: resolved.sound })
    for (let i = 0; i < hitTargets.length; i++) {
      const t = hitTargets[i]
      if (t.prevented) {
        addProp('shield', '#69c6ff', contactAt, contactAt + 520, (k, out) => {
          put(out, t.pose.p[0], t.pose.p[1] + 0.05, t.pose.p[2], 0.45 + 0.65 * k)
          return 1 - k
        })
        tl.markers.push({ at: contactAt, sound: 'shield' })
      } else {
        addProp('starburst', '#fff4c8', contactAt, contactAt + 280, (k, out) => {
          put(out, t.pose.p[0], t.pose.p[1] + 0.06, t.pose.p[2], 0.25 + 0.55 * k, k)
          return 1 - k
        })
        const targetPlace = seenTargets[i]
        if (targetPlace?.at === 'card') {
          tl.motions.push({
            id: targetPlace.id,
            from: contactAt,
            to: contactAt + 320,
            sample(ms, out) {
              const k = (ms - contactAt) / 320
              const push = Math.sin(k * Math.PI) * 0.14
              out.p[0] = t.pose.p[0] + dirX * push
              out.p[1] = t.pose.p[1] + Math.sin(k * Math.PI) * 0.04
              out.p[2] = t.pose.p[2] + dirZ * push
              out.q = [t.pose.q[0], t.pose.q[1], t.pose.q[2], t.pose.q[3]]
              out.s = t.pose.s
            },
          })
        }
      }
      t.conditions.forEach((cond, idx) => {
        addRing(CONDITION_COLORS[cond], t.pose, contactAt + 120 + idx * 140, contactAt + 640 + idx * 140, 0.2, 0.9)
      })
    }
  }

  // Outcome motion props for switch, evolve, attach, detach, bench, cards.
  for (const o of action.outcomes) {
    if (o.what === 'switch') {
      const a = cast.at(o.from), b = cast.at(o.to)
      addProp('cardback', CARDBACK, 120, 740, (k, out) => {
        const p = vec3Lerp(a.p, b.p, smoothstep(k, 0, 1))
        put(out, p[0], p[1] + Math.sin(k * Math.PI) * 0.35, p[2], 0.85, k * 2)
        return Math.sin(Math.PI * k)
      }, CARDBACK_RIM)
    } else if (o.what === 'evolve') {
      const to = cast.at(o.to)
      addProp('prism', '#ffe990', 100, 760, (k, out) => {
        put(out, to.p[0], to.p[1] + 0.12 + k * 0.3, to.p[2], 0.4 + 0.7 * k, k * 3.5)
        return 1 - k
      }, '#ffffff')
      addRing('#ffe990', to, 120, 700, 0.25, 1.1)
    } else if (o.what === 'cards' || o.what === 'attach' || o.what === 'detach' || o.what === 'bench') {
      const from = o.what === 'cards' ? o.from : o.what === 'attach' ? o.from : o.what === 'detach' ? o.host : o.from
      const to = o.what === 'cards' ? o.to : o.what === 'attach' ? o.host : o.what === 'detach' ? o.to : o.card
      if (from && to) {
        const a = cast.at(from), b = cast.at(to)
        if (vec3Dist(a.p, b.p) > 0.05) {
          addProp('cardback', CARDBACK, 100, 620, (k, out) => {
            const p = vec3Lerp(a.p, b.p, smoothstep(k, 0, 1))
            put(out, p[0], p[1] + 0.1 + Math.sin(k * Math.PI) * 0.4, p[2], 0.65)
            return Math.sin(Math.PI * k) * 0.95
          }, CARDBACK_RIM)
        }
      }
    }
  }

  tl.markers.sort((a, b) => a.at - b.at)
  let end = 1000
  for (const m of tl.motions) end = Math.max(end, m.to)
  for (const p of tl.props) end = Math.max(end, p.to)
  for (const m of tl.markers) end = Math.max(end, m.at + burstEnd(m.burst))
  tl.length = Math.max(1000, Math.ceil(end))
  return tl
}

type Entry = { action: BattleAction; cast: NativeCast } | { cue: ActionCue }
interface Current {
  tl: NativeTimeline | null
  cast: NativeCast | null
  start: number
  shot: boolean
  ends: number
  before: number
  touched: Set<string>
  ended: Set<NativeMotion>
  held: Map<string, { pose: NativeCardPose; front?: CardFront }>
  fronts: Map<string, CardFront>
}

/** Pure-TS port of `client/src/battle/playback.ts` emitting sampled props & bursts over IPC. */
export class NativePlayback {
  private queue: Entry[] = []
  private cur: Current | null = null
  private seen = new Set<string>()
  private last = 0
  private scratch = makePose()
  private parts: NativePlaybackParts
  activeProps: NativePropSample[] = []

  constructor(parts: NativePlaybackParts) {
    this.parts = parts
  }

  get busy(): boolean {
    return this.cur !== null || this.queue.length > 0
  }

  get participants(): ReadonlySet<string> | null {
    const c = this.cur
    if (!c?.cast) return null
    const ids = new Set<string>()
    for (const p of placesOf(c.cast.action)) if (p.at === 'card') ids.add(p.id)
    for (const m of c.tl?.motions ?? []) ids.add(m.id)
    return ids
  }

  offer(actions: BattleAction[], now: number) {
    this.last = now
    for (const action of actions) {
      if (this.seen.has(action.id)) continue
      if (this.seen.size >= SEEN_MAX) this.seen.clear()
      this.seen.add(action.id)
      const cast = this.parts.cast(action)
      if (cast) this.queue.push({ action, cast })
    }
  }

  cue(cue: ActionCue, now: number) {
    this.last = now
    const tail = this.queue.at(-1)
    if (tail && 'cue' in tail) this.queue[this.queue.length - 1] = { cue }
    else this.queue.push({ cue })
  }

  update(now: number): boolean {
    this.last = now
    let when = now
    for (;;) {
      const c = this.cur
      if (c) {
        if (c.shot && now >= c.start && now < c.ends && !this.parts.camera.active) {
          c.shot = false
          c.ends = c.start + (c.tl?.length ?? 0)
        }
        if (now < c.start) {
          this.activeProps = []
          return true
        }
        if (c.tl) this.frame(c, now)
        else this.activeProps = []
        if (now < c.ends) return true
        this.finish(c)
        this.cur = null
        this.activeProps = []
        when = Math.min(now, c.ends)
      }
      const next = this.queue.shift()
      if (!next) {
        this.activeProps = []
        return false
      }
      this.cur = this.begin(next, when)
    }
  }

  release(now = this.last) {
    this.parts.camera.dismiss()
    const c = this.cur
    if (!c || !c.shot) return
    c.shot = false
    c.start = Math.min(c.start, now)
    c.ends = c.start + (c.tl?.length ?? 0)
  }

  stop() {
    this.queue = []
    if (this.cur) {
      for (const id of this.cur.touched) this.parts.pretend(id, null)
    }
    this.cur = null
    this.seen.clear()
    this.activeProps = []
    this.parts.camera.dismiss()
    stopAll()
    this.parts.onClearEffects()
  }

  private begin(e: Entry, now: number): Current | null {
    const { camera } = this.parts
    if ('cue' in e) {
      const shot = camera.offer(e.cue, now)
      if (!shot) return null
      const start = camera.entersAt ?? now
      return this.current({ tl: null, cast: null, start, shot, ends: start + holdFor(0) })
    }
    const src = e.action.source
    const tl = nativeAnimate(e.cast)
    const target = placesOf(e.action).find(p => p.at === 'card' && (src.at !== 'card' || p.id !== src.id))
    let shot = false
    if (tl.bounds.length) {
      const bottom: Vec3 = target ? vec3Sub(e.cast.source.p, e.cast.at(target).p) : [0, 0, 1]
      const flat: Vec3 = [bottom[0], 0, bottom[2]]
      const hasBottom = flat[0] * flat[0] + flat[2] * flat[2] > 1e-6
      shot = camera.show({
        cue: e.action.cue,
        points: tl.bounds,
        bottom: hasBottom ? flat : undefined,
        length: tl.length,
      }, now)
    }
    const start = shot ? camera.entersAt ?? now : now
    return this.current({ tl, cast: e.cast, start, shot, ends: start + (shot ? holdFor(tl.length) : tl.length) })
  }

  private current(o: Pick<Current, 'tl' | 'cast' | 'start' | 'shot' | 'ends'>): Current {
    const fronts = new Map<string, CardFront>()
    for (const p of o.cast ? placesOf(o.cast.action) : []) {
      if (p.at === 'card') fronts.set(p.id, p.front)
    }
    const c: Current = { ...o, before: -1, touched: new Set(), ended: new Set(), held: new Map(), fronts }
    for (const p of o.cast ? placesOf(o.cast.action) : []) {
      if (p.at === 'card' && !c.held.has(p.id) && this.parts.gone(p.id)) {
        const pose = clonePose(o.cast!.at(p))
        c.held.set(p.id, { pose, front: p.front })
        c.touched.add(p.id)
        this.parts.pretend(p.id, pose, p.front)
      }
    }
    return c
  }

  private frame(c: Current, now: number) {
    const tl = c.tl!
    const ms = Math.min(now - c.start, tl.length)
    if (ms === c.before) return

    if (ms >= c.before) {
      for (const m of tl.markers) {
        if (!(c.before < m.at && m.at <= ms)) continue
        if (m.sound) play(m.sound)
        if (m.burst) {
          const particles = scatterParticles(m.burst.look, m.burst.amount ?? 1, m.burst.rate ?? 1)
          if (particles.length) {
            const xAxis = applyQuat([1, 0, 0], m.burst.pose.q)
            this.parts.onBurst({
              pos: [m.burst.pose.p[0], m.burst.pose.p[1], m.burst.pose.p[2]],
              yaw: Math.atan2(-xAxis[2], xAxis[0]),
              particles,
            })
          }
        }
      }
    }
    c.before = ms

    const sampled: NativePropSample[] = []
    if (ms < tl.length) {
      for (const p of tl.props) {
        if (ms < p.from || ms > p.to) continue
        const k = p.to > p.from ? clamp((ms - p.from) / (p.to - p.from), 0, 1) : 1
        const opacity = p.sample(k, this.scratch) ?? 1
        if (opacity <= 0.002) continue
        sampled.push({
          look: p.look,
          p: [this.scratch.p[0], this.scratch.p[1], this.scratch.p[2]],
          q: [this.scratch.q[0], this.scratch.q[1], this.scratch.q[2], this.scratch.q[3]],
          s: this.scratch.s,
          color: p.color,
          ...(p.rim ? { rim: p.rim } : {}),
          opacity,
        })
      }
    }
    this.activeProps = sampled

    for (const m of tl.motions) {
      if (ms < m.from || c.ended.has(m)) continue
      if (ms >= m.to) {
        c.ended.add(m)
        this.letGo(c, m.id)
        continue
      }
      m.sample(ms, this.scratch)
      const k = ms > m.to - BLEND_MS ? smoothstep((ms - (m.to - BLEND_MS)) / BLEND_MS, 0, 1) : 0
      const live = k > 0 ? this.parts.live(m.id) : null
      if (live) {
        const lp = vec3Lerp(this.scratch.p, live.p, k)
        this.scratch.p = [lp[0], lp[1], lp[2]]
        this.scratch.q = quatSlerp(this.scratch.q, live.q, k)
        this.scratch.s += (live.s - this.scratch.s) * k
      }
      c.touched.add(m.id)
      this.parts.pretend(m.id, clonePose(this.scratch), c.fronts.get(m.id))
    }
  }

  private letGo(c: Current, id: string) {
    const h = c.held.get(id)
    if (h) {
      this.parts.pretend(id, h.pose, h.front)
      return
    }
    c.touched.delete(id)
    this.parts.pretend(id, null)
  }

  private finish(c: Current) {
    for (const id of c.touched) this.parts.pretend(id, null)
    c.touched.clear()
  }
}
