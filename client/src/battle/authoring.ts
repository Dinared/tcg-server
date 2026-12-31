import type { Emitter } from '../effects.ts'
import { RECIPES } from './sounds.ts'
import type { BuiltDefinition, Definition, SharedDefaults } from './types.ts'

/** A colour written as `#rrggbb`. */
export type HexColor = `#${string}`
const COLOR = /^#[0-9a-fA-F]{6}$/
const SOUND_KEYS = new Set(['sound', 'launch', 'contact', 'start', 'tap', 'swish', 'hiss'])
const TIME_KEY = /(?:Ms|ms)$|^(?:wait|over|delay|life|ms)$/
const RATE_KEY = /(?:rate|Rate)$/
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Rejects anything that is not a `#rrggbb` colour. */
export function checkColor(value: unknown, label = 'color'): HexColor {
  if (typeof value !== 'string' || !COLOR.test(value)) throw new Error(`${label}: expected a #rrggbb colour, got ${String(value)}`)
  return value as HexColor
}
/** Rejects times that are not finite and non-negative. */
export function checkTime(value: unknown, label = 'time'): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${label}: expected a finite time of at least 0, got ${String(value)}`)
  return value
}
/** Rejects rates that are not finite and strictly positive. */
export function checkRate(value: unknown, label = 'rate'): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error(`${label}: expected a finite rate above 0, got ${String(value)}`)
  return value
}
/** Rejects a start and duration that do not form a positive finite interval. */
export function checkInterval(startMs: unknown, durationMs: unknown, label = 'interval'): number {
  const start = checkTime(startMs, `${label} start`)
  const span = checkTime(durationMs, `${label} duration`)
  if (span <= 0) throw new Error(`${label}: inverted or empty interval, start ${start}, duration ${span}`)
  return start + span
}
/** Rejects an interval whose end is before its start. */
export function checkOrder(fromMs: unknown, toMs: unknown, label = 'interval'): number {
  const from = checkTime(fromMs, `${label} start`), to = checkTime(toMs, `${label} end`)
  if (to < from) throw new Error(`${label}: inverted interval, ${from} to ${to}`)
  return to
}

/** Validates a preset of colours, sounds, times, rates and intervals, however deep it is nested. */
export function validatePreset(value: unknown, label = 'preset'): void {
  const walk = (v: unknown, key: string, path: string) => {
    if (typeof v === 'string') {
      if (v.startsWith('#') || /color|rim|young|old/i.test(key)) checkColor(v, path)
      else if (SOUND_KEYS.has(key)) { if (!Object.hasOwn(RECIPES, v)) throw new Error(`${path}: unknown sound ${v}`) }
      else throw new Error(`${path}: expected a colour or a sound, got ${v}`)
      return
    }
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error(`${path}: not finite: ${v}`)
      if (RATE_KEY.test(key)) checkRate(v, path)
      else if (TIME_KEY.test(key)) checkTime(v, path)
      if (key === 'durationMs' && v <= 0) throw new Error(`${path}: inverted or empty interval, duration ${v}`)
      if (TIME_KEY.test(key) && v < 0) throw new Error(`${path}: negative time ${v}`)
      return
    }
    if (Array.isArray(v)) { v.forEach((item, i) => walk(item, key, `${path}[${i}]`)); return }
    if (isPlain(v)) {
      for (const [k, child] of Object.entries(v)) if (child !== undefined) walk(child, k, `${path}.${k}`)
      if (typeof v.startMs === 'number' && typeof v.durationMs === 'number') checkInterval(v.startMs, v.durationMs, path)
      if (typeof v.fromMs === 'number' && typeof v.toMs === 'number') checkOrder(v.fromMs, v.toMs, path)
      if (typeof v.startMs === 'number' && typeof v.endMs === 'number') checkOrder(v.startMs, v.endMs, path)
      if (typeof v.durationMs === 'number' && v.durationMs <= 0) throw new Error(`${path}: inverted or empty interval, duration ${v.durationMs}`)
    }
  }
  if (value !== undefined) walk(value, '', label)
}

/** Deeply copies plain objects and arrays. */
export function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => clone(item)) as T
  if (isPlain(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v)])) as T
  return value
}
/** Freezes an object and everything under it. */
export function deepFreeze<T>(value: T): T {
  if (isPlain(value) || Array.isArray(value)) {
    for (const child of Object.values(value)) if (typeof child === 'object' && child !== null) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

export type DeepPartial<T> = T extends readonly (infer U)[] ? readonly (DeepPartial<U> | undefined)[] : T extends object ? { readonly [K in keyof T]?: DeepPartial<T[K]> } : T

function merge<T>(base: T, override: DeepPartial<T> | undefined): T {
  if (override === undefined) return clone(base)
  if (Array.isArray(base) && Array.isArray(override)) {
    const out = base.map(item => clone(item)) as unknown[]
    for (let i = 0; i < override.length; i++) {
      const item = override[i]
      if (item === undefined) continue
      out[i] = i < base.length ? merge(base[i], item as DeepPartial<typeof base[number]>) : clone(item)
    }
    return out as T
  }
  if (isPlain(base) && isPlain(override)) {
    const out = clone(base) as Record<string, unknown>
    for (const [k, v] of Object.entries(override)) if (v !== undefined) out[k] = merge((base as Record<string, unknown>)[k], v as never)
    return out as T
  }
  return clone(override) as T
}

/** Merges overrides into a preset by named part, keeping omitted fields and producing fresh nested data. */
export function vary<P extends object>(base: P, overrides: DeepPartial<P>, label = 'preset'): P {
  const merged = merge(base, overrides)
  validatePreset(merged, label)
  return deepFreeze(merged)
}

/** Shared visual defaults. Every builder reads them, and a preset may override them by group. */
export const SHARED: SharedDefaults = deepFreeze({
  conditions: { poisoned: '#9b4dff', confused: '#c58bff', burned: '#ff8a2a', asleep: '#6d88d8', paralyzed: '#ffe14a' },
  contact: {
    starburst: { color: '#fff2c2', durationMs: 350, size0: 0.25, size1: 0.6 },
    ring: { color: '#ffffff', durationMs: 500, r0: 0.2, r1: 0.7 },
    shield: { color: '#9fe8ff', sound: 'shield', durationMs: 700, r0: 0.5, r1: 1.1 },
    conditionsDelayMs: 150,
    conditionsSpanMs: 900,
    recoil: { amount: 0.12, durationMs: 350 },
  },
  fallbackShield: { at: 300, durationMs: 700, color: '#9fe8ff', sound: 'shield', r0: 0.5, r1: 1.1 },
  miss: { sound: 'swish', fallbackAt: 400 },
  calm: { ms: 900, color: '#fff0b8', size: 1.05, opacity: 0.7 },
  cardbackRim: '#9a5566',
})

/** Merges overrides into a fresh copy of the shared visual defaults. */
export function varyShared(overrides: DeepPartial<SharedDefaults>, base: SharedDefaults = SHARED): SharedDefaults {
  const merged = merge(base, overrides)
  validatePreset(merged, 'shared')
  return deepFreeze(merged)
}
/** Reads the shared defaults of a preset, with its optional overrides. */
export function resolveShared(shared?: DeepPartial<SharedDefaults>): SharedDefaults {
  return shared ? varyShared(shared) : SHARED
}

/** Settings for a particle burst, on top of an existing emitter look. */
export interface EmitterSpec {
  readonly young: HexColor
  readonly old: HexColor
  /** Local clock multiplier of the burst: 2 plays it twice as fast. */
  readonly rate: number
  readonly n?: number
  readonly over?: number
  readonly wait?: number
  readonly life?: readonly [number, number]
  readonly size?: readonly [number, number]
  readonly up?: readonly [number, number]
  readonly out?: number
  /** Particle drift: how fast they slow, what pulls them up, and how far they swing. */
  readonly drag?: number
  readonly lift?: number
  readonly sway?: number
  readonly solid?: number
}
const EMITTER_NUM = ['n', 'over', 'wait', 'life', 'size', 'up', 'out', 'drag', 'lift', 'sway', 'solid'] as const
/** Fresh emitter data from a base look and a preset, never sharing or changing the base. */
export function emitterLook(base: Emitter, spec: EmitterSpec, label = 'emitter'): Emitter[] {
  validatePreset(spec, label)
  const out: Emitter = { ...base, young: spec.young, old: spec.old }
  for (const key of EMITTER_NUM) {
    const v = spec[key]
    if (v !== undefined) (out as unknown as Record<string, unknown>)[key] = Array.isArray(v) ? [...v] : v
  }
  return [out]
}

/** A part's own clock. With a rate above 1 its duration is divided by the rate, and `local` samples the original path at elapsed time times the rate. */
export interface PartClock {
  readonly from: number
  readonly to: number
  readonly durationMs: number
  readonly rate: number
  /** The original part time at normalised progress `k`. */
  local(k: number): number
}
export function partClock(fromMs: number, durationMs: number, rate = 1, label = 'part'): PartClock {
  const from = checkTime(fromMs, `${label} start`), dur = checkTime(durationMs, `${label} duration`), r = checkRate(rate, `${label} rate`)
  if (dur <= 0) throw new Error(`${label}: inverted or empty interval, duration ${dur}`)
  return { from, to: from + dur / r, durationMs: dur, rate: r, local: k => k * dur }
}

/** Attaches metadata to a builder result. */
export function built(definition: Definition, shared: SharedDefaults): BuiltDefinition {
  return Object.assign(definition, { shared })
}
