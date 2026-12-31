import { MOVE_KEYS, TACKLE, type MoveName } from '../../../shared/battle.ts'
import { clone, deepFreeze, type HexColor } from './authoring.ts'
import {
  benchBounce, blasting, cardLift, charge, cutting, dustBump, fireBurst, flameJet, flop, gnaw, gust, jab, orb, press, ray, recovery, roll, scanSearch, starShot, status as statusBuilder, surfWave, waterJet,
} from './builders.ts'
import { MOVE_SPECS, moveVariant, type MoveFamily, type MoveSpec } from './moveCatalog.ts'
import { LUNGE } from './moves.ts'
import type {
  BenchBouncePreset, BlastingPreset, CardLiftPreset, ChargePreset, CuttingPreset, DustBumpPreset, FireBurstPreset, FlameJetPreset, FlopPreset, GnawPreset, GustPreset, JabPreset,
  OrbPreset, PressPreset, RayPreset, RecoveryPreset, RollPreset, ScanSearchPreset, StarShotPreset, StatusPreset, WavePreset, WaterJetPreset, BladeSetting, BlastLeafSetting, LeafSweepSetting, SpraySetting,
} from './presets.ts'
import { CHARGE_TACKLE } from './presets.ts'
import type { BuiltDefinition, SoundName } from './types.ts'

type AnyBuilder = (preset: never) => BuiltDefinition
const LAUNCH = 'whoosh' as const
const SWISH = 'swish' as const
const CARDBACK = '#5b2333' as const, CARDBACK_RIM = '#9a5566' as const

/** Colours of the printed-type accents an action may carry, by the plugin's opaque token. Kept clear of the shared condition colours. */
export const ACCENTS: Record<string, HexColor> = {
  G: '#8cc66b', R: '#e8795a', W: '#6fb3e6', L: '#f2d35c', P: '#b98ad0', F: '#cf9560', D: '#6d7487', M: '#b4bcc4', Y: '#f2a6c8', N: '#c9a26b', C: '#d8d4c8',
}
/** The accent colour of a token, or undefined when the token is not one of these. */
export function accentColour(token: string | undefined): HexColor | undefined {
  return token && Object.hasOwn(ACCENTS, token) ? ACCENTS[token] : undefined
}

function chargePreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): ChargePreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const preset: ChargePreset = {
    move: { lift: 0.3 + 0.12 * v, timing: clone(LUNGE) },
    launch: { sound: LAUNCH },
    hit: {
      sound: main,
      look: { young: accent ?? color, old: rim, rate: 1 + 0.4 * v, n: 7, over: 0.24, life: [0.5, 0.85], size: [0.18, 0.32], up: [0.08, 0.26], out: 0.35 },
      push: 0.8 + 0.4 * v,
      recoil: { amount: 0.1 + 0.06 * v, durationMs: 320 },
      ring: { color: accent ?? rim, durationMs: 460, r0: 0.2, r1: 0.85 + 0.2 * v },
    },
    miss: { sound: SWISH, atMs: 600 },
  }
  if (!spec.self) return preset
  return { ...preset, self: { atMs: 1040, sound: 'thump', ring: { color: rim, durationMs: 420, r0: 0.18, r1: 0.75, height: 0.04 }, scale: { base: 1, perDamage: 0.008, cap: 2.2 } } }
}

function jawsPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): GnawPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const arc = (c: HexColor): GnawPreset['arcs'][number] => ({ color: c, fromMs: 0, spanMs: 560, rate: 1, closeMs: 380, spread: 0.45, height: 0.1, size: 0.22, fade: { startMs: 360, durationMs: 200 } })
  return { arcs: [arc(accent ?? color), arc(accent ?? rim)], contact: { atMs: 380 - Math.round(20 * v), sound: main, conditionsAtMs: 480 } }
}

function clawPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): CuttingPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor, count = 1 + Math.round(v * 2)
  const blades = Array.from({ length: count }, (_, i): BladeSetting => {
    const fromMs = i * 50, spanMs = 480 - fromMs
    return { color: i % 2 ? rim : (accent ?? color), fromMs, spanMs, rate: 1, size: 0.7, acrossW: 1.1, depthW: 0.7, height: 0.12, yawForward: 2.2, yawSide: 1.4, fadeInMs: 0.1 * spanMs, fadeOutMs: 0.9 * spanMs }
  })
  return { sounds: { launch: { sound: SWISH, atMs: 0 }, contact: { sound: main, atMs: 260 + Math.round(40 * v) } }, blades }
}

function leafPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): BlastingPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const leaves = Array.from({ length: 6 }, (_, i): BlastLeafSetting => {
    const fromMs = i * 30, spanMs = 900 - fromMs
    return { color: i % 2 ? rim : (accent ?? color), fromMs, spanMs, rate: 1, size: 0.12, height: 0.12, swirl: 0.4, spinRate: 1, fade: { startMs: 0.7 * spanMs, durationMs: 0.3 * spanMs, gain: 1 } }
  })
  return {
    sounds: { launch: { sound: LAUNCH, atMs: 0 }, contact: { sound: main, atMs: 420 + Math.round(60 * v) } },
    ring: { color, fromMs: 0, spanMs: 600, rate: 1, r0: 0.2, r1: 2.0, height: 0.05, fade: { startMs: 0, durationMs: 600 } },
    leaves,
  }
}

function waterJetPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): WaterJetPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const spray = [0, 1, 2].map((i): SpraySetting => ({
    color: i % 2 ? rim : color, fromMs: 280 + i * 30, spanMs: 300, rate: 1.1 + 0.1 * i, size0: 0.07, sizeGrow: 0.05, height: 0.1, spread: 0.26, rise: 0.1, orbit: i * 1.7, orbitRate: 2.2, spinRate: 2, opacityPeak: 1, opacityRate: 1,
  }))
  return {
    sounds: { launch: { sound: 'squeeze', atMs: 0 } },
    jets: [{ color: accent ?? color, fromMs: 40, spanMs: 300 + Math.round(60 * v), rate: 1.2, size0: 0.45, sizeGrow: 0.1, height: 0.12, arcHeight: 0.08, sideStartW: 0, sideEndW: 0, opacityPeak: 0.95, opacityRate: 1 }],
    spray,
    contact: { atMs: 300, sound: main, conditionsAtMs: 380, conditionsSpanMs: 600 },
    scale: { base: 1, perDamage: 0.01 + 0.004 * v, cap: 2 + v },
  }
}

function wavePreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): WavePreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    sounds: { launch: { sound: LAUNCH, atMs: 0 } },
    waves: [{ color: accent ?? color, rim, fromMs: 40, spanMs: 480, rate: 1, size0: 0.5, sizeGrow: 0.35, height: 0.12, travelStart: 0.05, travelEnd: 0.95, sideStartW: 0, sideEndW: 0, spinRate: 0.3, opacityPeak: 0.9, opacityRate: 1 }],
    spray: [0, 1, 2].map((i): SpraySetting => ({ color: i % 2 ? rim : color, fromMs: 260 + i * 40, spanMs: 320, rate: 1.1, size0: 0.08, sizeGrow: 0.06, height: 0.12, spread: 0.28, rise: 0.12, orbit: i * 2.1, orbitRate: 2.4, spinRate: 2, opacityPeak: 0.95, opacityRate: 1 })),
    contact: { atMs: 460, sound: main, conditionsAtMs: 520, conditionsSpanMs: 600 },
    scale: { base: 1, perDamage: 0.008, cap: 1.8 },
  }
}

function gustPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): GustPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const leaves = Array.from({ length: 6 }, (_, i): LeafSweepSetting => {
    const fromMs = i * 40, spanMs = 720 - fromMs
    return { color: i % 2 ? rim : (accent ?? color), fromMs, spanMs, rate: 1, travelW: 2.4, height: 0.12, bob: 0.04, size: 0.11, spacing: 0.14, spinRate: 1, fade: { startMs: 0.8 * spanMs, durationMs: 0.2 * spanMs } }
  })
  return {
    sounds: { launch: { sound: LAUNCH, atMs: 0 }, contact: { sound: main, atMs: 460 + Math.round(80 * v) } },
    leaves,
    spiral: { color: accent ?? rim, fromMs: 0, spanMs: 650, rate: 1, size0: 0.45, sizeGrow: 0.1, height: 0.1, spinRate: 1, fade: { startMs: 0, durationMs: 650 } },
  }
}

function rayPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): RayPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const preset: RayPreset = {
    sounds: { launch: { sound: LAUNCH, atMs: 0 } },
    rays: [{ color: accent ?? color, fromMs: 40, spanMs: 360 + Math.round(60 * v), rate: 1, width: 0.35, minLength: 0.1, height: 0.14, growMs: 180, fade: { startMs: 240, durationMs: 180 } }],
    strands: [{ color: accent ?? rim, fromMs: 20, spanMs: 420, rate: 1, size0: 0.28, sizeGrow: 0.12, height: 0.16, sideW: 0.45, spinRate: 3, phase: 0, opacityPeak: 0.85, opacityRate: 1 }],
    shards: [{ color: rim, fromMs: 300, spanMs: 420, rate: 1, size0: 0.14, sizeGrow: 0.1, height: 0.12, spread: 0.4, orbit: 0, orbitRate: 3, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 }],
    contact: { atMs: 300, sound: main, conditionsAtMs: 380, conditionsSpanMs: 600 },
  }
  if (spec.family !== 'drain') return preset
  return { ...preset, heal: { color: accent ?? color, fromMs: 340, spanMs: 520, rate: 1, size0: 0.3, sizeGrow: 0.2, height: 0.1, opacityPeak: 0.9, opacityRate: 1 } }
}

function fireBurstPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): FireBurstPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    color, rim,
    launch: { sound: LAUNCH, atMs: 0 },
    burst: { color: accent ?? color, fromMs: 80, spanMs: 560, rate: 1, count: 5, size0: 0.16, sizeGrow: 0.22, spread: 0.34, height: 0.14, spinRate: 2 + v, opacityPeak: 1, opacityRate: 1 },
    ring: { color: rim, fromMs: 140, spanMs: 440, rate: 1, r0: 0.2, r1: 0.9 + 0.3 * v, height: 0.05, opacityPeak: 0.9, opacityRate: 1 },
    smoke: { color: rim, fromMs: 180, spanMs: 560, rate: 1, count: 4, size0: 0.16, sizeGrow: 0.2, spread: 0.22, height: 0.14, rise: 0.26, opacityPeak: 0.55, opacityRate: 1 },
    contact: { atMs: 300, sound: main, conditionsAtMs: 380, conditionsSpanMs: 600 },
  }
}

function flameJetPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): FlameJetPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    color: accent ?? color, rim,
    sounds: { launch: { sound: LAUNCH, atMs: 0 } },
    jet: { fromMs: 40, spanMs: 420, rate: 1, size0: 0.4, sizeGrow: 0.18, height: 0.14, arcHeight: 0.08, opacityPeak: 0.95, opacityRate: 1 },
    spray: [0, 1, 2].map((i): SpraySetting => ({ color: i % 2 ? rim : (accent ?? color), fromMs: 260 + i * 40, spanMs: 440, rate: 1.1, size0: 0.08, sizeGrow: 0.06, height: 0.12, spread: 0.3, rise: 0.14, orbit: i * 2, orbitRate: 2.2, spinRate: 2, opacityPeak: 0.95, opacityRate: 1 })),
    contact: { atMs: 300, sound: main, conditionsAtMs: 380, conditionsSpanMs: 600 },
    ...(spec.detach ? { chip: { color: rim, fromMs: 420, spanMs: 480, rate: 1, size0: 0.08, sizeGrow: 0.05, height: 0.16, fall: 0.4, spread: 0.25, spinRate: 3, opacityPeak: 0.9, opacityRate: 1, count: 2 } } : {}),
  }
}

function pressPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): PressPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    color: accent ?? color, rim,
    launch: { sound: LAUNCH, atMs: 0 },
    press: { fromMs: 100, spanMs: 300, rate: 1, lift: 0.5 + 0.3 * v, size0: 0.45, sizeGrow: 0.2, height: 0.16, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    ring: { color: rim, fromMs: 400, spanMs: 420, rate: 1, r0: 0.2, r1: 1.0 + 0.3 * v, height: 0.04, opacityPeak: 0.9, opacityRate: 1 },
    contact: { atMs: 400, sound: main, conditionsAtMs: 480, conditionsSpanMs: 600 },
  }
}

function jabPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): JabPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    color: accent ?? color, rim,
    launch: { sound: LAUNCH, atMs: 0 },
    stab: { fromMs: 80, spanMs: 260, rate: 1, size0: 0.2, sizeGrow: 0.3, height: 0.16, travelW: 0.8 + 0.15 * v, opacityPeak: 1, opacityRate: 1 },
    contact: { atMs: 340, sound: main, conditionsAtMs: 420, conditionsSpanMs: 600 },
  }
}

function rollPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): RollPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    color: accent ?? color, rim,
    move: { lift: 0.35, timing: clone(LUNGE) },
    launch: { sound: LAUNCH, atMs: 0 },
    spin: { color: accent ?? color, fromMs: 500, spanMs: 480, rate: 1, size0: 0.3, sizeGrow: 0.35, height: 0.08, spinRate: 4, opacityPeak: 0.9, opacityRate: 1 },
    hit: { sound: main, look: { young: accent ?? color, old: rim, rate: 1 + 0.3 * v, n: 7, over: 0.24, life: [0.5, 0.85], size: [0.18, 0.32], up: [0.08, 0.26], out: 0.35 }, push: 0.9, recoil: { amount: 0.1, durationMs: 320 }, ring: { color: rim, durationMs: 440, r0: 0.2, r1: 0.9 } },
    miss: { sound: SWISH, atMs: 600 },
  }
}

function orbPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): OrbPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    color: accent ?? color, rim,
    sounds: { launch: { sound: LAUNCH, atMs: 0 } },
    orb: { fromMs: 60, spanMs: 280, rate: 1, size0: 0.3, sizeGrow: 0.2, height: 0.16, arcHeight: 0.1 + 0.1 * v, spinRate: 3, opacityPeak: 1, opacityRate: 1 },
    halo: { color: rim, fromMs: 40, spanMs: 420, rate: 1, r0: 0.18, r1: 0.5, height: 0.12, opacityPeak: 0.8, opacityRate: 1 },
    contact: { atMs: 340, sound: main, conditionsAtMs: 420, conditionsSpanMs: 600 },
    scale: { base: 1, perDamage: 0.006, cap: 2 },
  }
}

function starPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): StarShotPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    sounds: { launch: { sound: LAUNCH, atMs: 0 } },
    stars: [{ color: accent ?? color, fromMs: 60, spanMs: 260, rate: 1, size0: 0.22, sizeGrow: 0.14, height: 0.14, sideW: 0, arcHeight: 0.1, spinRate: 3, opacityPeak: 1, opacityRate: 1 }],
    halos: [{ color: rim, fromMs: 40, spanMs: 380, rate: 1, atK: 0.6, r0: 0.2, r1: 0.5, height: 0.12, opacityPeak: 0.7, opacityRate: 1 }],
    contact: { atMs: 320, sound: main, impact: true, conditionsAtMs: 400, conditionsSpanMs: 600 },
  }
}

function statusPreset(spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName): StatusPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor, targeted = !!spec.targeted
  return {
    color, rim, targeted,
    sounds: { launch: { sound: LAUNCH, atMs: 0 } },
    swirl: { color: accent ?? color, fromMs: 100, spanMs: 620, rate: 1, size0: 0.3, sizeGrow: 0.2 + 0.1 * v, height: 0.14, spinRate: 3, opacityPeak: 0.9, opacityRate: 1 },
    ring: { color: rim, fromMs: 180, spanMs: 460, rate: 1, r0: 0.2, r1: 0.8, height: 0.05, opacityPeak: 0.8, opacityRate: 1 },
    glow: { color: accent ?? color, fromMs: 60, spanMs: 520, rate: 1, size0: 0.5, sizeGrow: 0.25, height: 0.1, opacityPeak: 0.8, opacityRate: 1 },
    contact: { atMs: 360, sound: main, conditionsAtMs: 460, conditionsSpanMs: 600 },
  }
}

function cardsPreset(spec: MoveSpec, _v: number, accent: HexColor | undefined, main: SoundName): CardLiftPreset {
  const color = spec.color as HexColor
  return {
    launch: { sound: main, atMs: 0 },
    flick: { color: accent ?? color, fromMs: 0, spanMs: 420, rate: 1, size0: 0.5, sizeGrow: 0.2, height: 0.12, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    cards: { color: CARDBACK, rim: CARDBACK_RIM, fromMs: 180, gapMs: 0, spanMs: 520, rate: 1.4, arcHeight: 0.34, tap: 'paper' },
  }
}

function searchPreset(spec: MoveSpec, _v: number, accent: HexColor | undefined, main: SoundName): ScanSearchPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    launch: { sound: main, atMs: 0 },
    scan: { color: accent ?? color, fromMs: 0, spanMs: 480, rate: 1, size0: 0.45, sizeGrow: 0.2, height: 0.1, spinRate: 1.5, opacityPeak: 0.9, opacityRate: 1, arcW: 1.4 },
    ring: { color: rim, fromMs: 0, spanMs: 520, rate: 1, r0: 0.2, r1: 0.9, height: 0.05, opacityPeak: 0.8, opacityRate: 1 },
    cards: { color: CARDBACK, rim: CARDBACK_RIM, fromMs: 200, gapMs: 0, spanMs: 520, rate: 1.3, arcHeight: 0.3, tap: 'paper' },
    sparkle: { color: rim, fromMs: 220, spanMs: 420, rate: 1, size0: 0.12, sizeGrow: 0.08, height: 0.14, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
  }
}

function benchPreset(spec: MoveSpec, _v: number, accent: HexColor | undefined, main: SoundName): BenchBouncePreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    sounds: { launch: { sound: main, atMs: 0 } },
    crumbs: { color: accent ?? color, fromMs: 120, spanMs: 520, rate: 1, count: 3, size0: 0.08, sizeGrow: 0.02, height: 0.1, arcHeight: 0.2, bounce: 0.08, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    land: { color: rim, fromMs: 260, spanMs: 360, rate: 1, r0: 0.14, r1: 0.5, height: 0.05, opacityPeak: 0.8, opacityRate: 1 },
  }
}

function recoverPreset(spec: MoveSpec, _v: number, accent: HexColor | undefined, main: SoundName): RecoveryPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    sounds: { launch: { sound: main, atMs: 0 } },
    heal: { color: accent ?? color, fromMs: 80, spanMs: 520, rate: 1, size0: 0.4, sizeGrow: 0.25, height: 0.1, opacityPeak: 0.9, opacityRate: 1 },
    cure: { color: rim, fromMs: 120, spanMs: 480, rate: 1, size0: 0.1, sizeGrow: 0.08, height: 0.12, rise: 0.3, spread: 0.24, spinRate: 2, opacityPeak: 0.8, opacityRate: 1, count: 3 },
    conditions: { atMs: 200, spanMs: 600 },
  }
}

function flopPreset(spec: MoveSpec, _v: number, accent: HexColor | undefined, main: SoundName): FlopPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  return {
    hop: { spanMs: 380, rate: 1, height: 0.3, turns: 1 },
    rebound: { durationMs: 260, rate: 1, height: 0.12 },
    contact: { sound: main, look: { young: accent ?? color, old: rim, rate: 1, n: 6, over: 0.3, life: [0.5, 0.9], size: [0.2, 0.35], up: [0.1, 0.3], out: 0.25 } },
  }
}

function dustPreset(spec: MoveSpec, _v: number, accent: HexColor | undefined, main: SoundName): DustBumpPreset {
  const color = spec.color as HexColor, rim = spec.rim as HexColor
  const cloud = (c: HexColor, i: number): DustBumpPreset['clouds'][number] => ({ color: c, fromMs: 80 + i * 60, spanMs: 620 - i * 20, rate: 1, size0: 0.35 - i * 0.05, sizeGrow: 0.25 - i * 0.03, height: 0.1 + i * 0.02, radius: 0.2 + i * 0.03, orbit: i * 2.1, orbitRate: 5 - i, shake: 0.05 - i * 0.01, shakeRate: 18 - i * 2, spinRate: 1.5, opacityPeak: 0.9 - i * 0.05, opacityRate: 1 })
  return {
    launch: { sound: LAUNCH, atMs: 0 },
    clouds: [cloud(accent ?? color, 0), cloud(rim, 1), cloud(accent ?? color, 2)],
    contact: { atMs: 360, sound: main, conditionsAtMs: 460, conditionsSpanMs: 700 },
    scale: { baseDamage: 30, fullDamage: 60, sizeBonus: 0.5, shakeBonus: 1.2 },
  }
}

const FACTORIES: Record<MoveFamily, (spec: MoveSpec, v: number, accent: HexColor | undefined, main: SoundName) => object> = {
  charge: chargePreset, jaws: jawsPreset, claw: clawPreset, leaf: leafPreset, waterJet: waterJetPreset, wave: wavePreset, gust: gustPreset, ray: rayPreset,
  fireBurst: fireBurstPreset, flameJet: flameJetPreset, press: pressPreset, jab: jabPreset, roll: rollPreset, orb: orbPreset, star: starPreset, status: statusPreset,
  cards: cardsPreset, search: searchPreset, bench: benchPreset, recover: recoverPreset, drain: rayPreset, flop: flopPreset, dust: dustPreset,
}
const FAMILY_BUILDER: Record<MoveFamily, AnyBuilder> = {
  charge, jaws: gnaw, claw: cutting, leaf: blasting, waterJet, wave: surfWave, gust, ray, fireBurst, flameJet, press, jab, roll, orb, star: starShot, status: statusBuilder,
  cards: cardLift, search: scanSearch, bench: benchBounce, recover: recovery, drain: ray, flop, dust: dustBump,
}
/** The builder of each shared attack name. */
export const MOVE_BUILDERS = Object.fromEntries(MOVE_KEYS.map(name => [name, name === TACKLE ? charge : FAMILY_BUILDER[MOVE_SPECS[name].family]])) as Record<MoveName, AnyBuilder>
/** One fresh, frozen preset for each shared attack name. Tackle keeps its prototype. */
export const MOVE_PRESETS = deepFreeze(Object.fromEntries(MOVE_KEYS.map(name => {
  if (name === TACKLE) return [name, CHARGE_TACKLE]
  const spec = MOVE_SPECS[name]
  return [name, FACTORIES[spec.family](spec, moveVariant(name), undefined, `move:${name}`)]
}))) as Record<MoveName, object>
/** A fresh variant of one move's preset with its accent slots retinted, or undefined for an unknown token or Tackle. */
export function accentedMovePreset(name: MoveName, token: string): object | undefined {
  const accent = accentColour(token)
  if (!accent || name === TACKLE) return undefined
  const spec = MOVE_SPECS[name]
  return deepFreeze(FACTORIES[spec.family](spec, moveVariant(name), accent, `move:${name}`))
}
/** The existing sound that stands in for each move family when a name has no sound of its own. */
export const FAMILY_SOUND: Record<MoveFamily, SoundName> = {
  charge: 'thump', jaws: 'crunch', claw: 'snap', leaf: 'rustle', waterJet: 'splash', wave: 'swash', gust: 'flutter', ray: 'buzz',
  fireBurst: 'pop', flameJet: 'roar', press: 'slam', jab: 'slap', roll: 'whirl', orb: 'pulse', star: 'twinkle', status: 'chime',
  cards: 'flick', search: 'chirp', bench: 'plop', recover: 'glassy', drain: 'bubble', flop: 'slap', dust: 'bump',
}
/** A definition for an attack name with no key of its own, reusing a family builder, its accent colour and an existing sound. */
export function fallbackMove(name: string, spec: MoveSpec, token: string | undefined): { definition: BuiltDefinition; main: SoundName } {
  const accent = accentColour(token), main = FAMILY_SOUND[spec.family]
  const preset = FACTORIES[spec.family](spec, moveVariant(name), accent, main)
  const builder = FAMILY_BUILDER[spec.family]
  const definition = (builder as unknown as (p: object) => BuiltDefinition)(preset)
  return { definition: Object.assign(definition, { main }), main }
}
