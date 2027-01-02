import { clamp, smoothstep, vec3Lerp } from './nativeMath.ts'
import type { Vec3 } from './tableRenderer.ts'

export interface NativeDay {
  to: Vec3
  light: number
  sun: number
  lamps: number
  shine: Vec3
  high: Vec3
  low: Vec3
  outside: Vec3
}

function hexToRgb(hex: string): Vec3 {
  const n = parseInt(hex.slice(1), 16)
  const srgb = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return [
    srgb(((n >> 16) & 0xff) / 255),
    srgb(((n >> 8) & 0xff) / 255),
    srgb((n & 0xff) / 255),
  ]
}

const mixed = (a: string, b: string, k: number): Vec3 => vec3Lerp(hexToRgb(a), hexToRgb(b), k)

/** Pure-TS port of `dayAt` from `client/src/daytime.ts`. Returns linear RGB vectors. */
export function dayAt(hour: number): NativeDay {
  const high = Math.cos(((hour - 13) / 12) * Math.PI) + 0.1
  const light = smoothstep(high, -0.15, 0.35)
  const golden = Math.exp(-(((high - 0.06) / 0.17) ** 2))
  const up = 0.1 + 0.65 * clamp(high, 0, 1.1)
  const side = clamp((hour - 13) / 6.5, -1, 1) * 0.8
  return {
    to: [-Math.cos(up) * Math.cos(side), Math.sin(up), Math.cos(up) * Math.sin(side)],
    light,
    sun: smoothstep(high, 0, 0.2),
    lamps: 1 - smoothstep(high, 0.12, 0.38),
    shine: mixed('#fff1d8', '#ff9d55', golden),
    high: vec3Lerp(mixed('#050a18', '#9cc4e8', light), hexToRgb('#7f86b0'), golden * 0.6),
    low: vec3Lerp(mixed('#0e1830', '#e4eef0', light), hexToRgb('#ff9a58'), golden * 0.85),
    outside: vec3Lerp(mixed('#0b1220', '#ffffff', light), hexToRgb('#a8705c'), golden * 0.5),
  }
}

/** Pure-TS port of `hourNow` from `client/src/daytime.ts`, honoring `?hour=21`. */
export function hourNow(now = new Date(), search = globalThis.location?.search ?? ''): number {
  const asked = new URLSearchParams(search).get('hour')
  const n = Number(asked)
  return asked && n >= 0 && n <= 24 ? n : now.getHours() + now.getMinutes() / 60
}
