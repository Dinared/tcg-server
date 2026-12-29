import { Color, MathUtils, Vector3 } from 'three'

/** How the light is at one time of the day. */
export interface Day {
  /** Where the sun is, seen from the room. The windows are on the left, so it always stands there. */
  to: Vector3
  /** How bright it is outside, how much the sun itself shines in, and how far the lamps are turned up, each 0 to 1. */
  light: number; sun: number; lamps: number
  /** The colours of the sun, of the sky up high and low, and of what stands outside. */
  shine: Color; high: Color; low: Color; outside: Color
}
const mixed = (a: string, b: string, k: number) => new Color(a).lerp(new Color(b), k), { smoothstep, clamp } = MathUtils

/** The light at this hour, 0 to 24. Nobody is asked where they live, so the sun rises at about half past six and sets at about half past seven everywhere. */
export function dayAt(hour: number): Day {
  const high = Math.cos((hour - 13) / 12 * Math.PI) + 0.1, light = smoothstep(high, -0.15, 0.35), golden = Math.exp(-(((high - 0.06) / 0.17) ** 2))
  const up = 0.1 + 0.65 * clamp(high, 0, 1.1), side = clamp((hour - 13) / 6.5, -1, 1) * 0.8
  return {
    to: new Vector3(-Math.cos(up) * Math.cos(side), Math.sin(up), Math.cos(up) * Math.sin(side)),
    light, sun: smoothstep(high, 0, 0.2), lamps: 1 - smoothstep(high, 0.12, 0.38),
    shine: mixed('#fff1d8', '#ff9d55', golden), high: mixed('#050a18', '#9cc4e8', light).lerp(new Color('#7f86b0'), golden * 0.6), low: mixed('#0e1830', '#e4eef0', light).lerp(new Color('#ff9a58'), golden * 0.85),
    outside: mixed('#0b1220', '#ffffff', light).lerp(new Color('#a8705c'), golden * 0.5),
  }
}
/** The hour here. `?hour=21` in the address shows another one. */
export function hourNow(now = new Date(), search = globalThis.location?.search ?? ''): number {
  const asked = new URLSearchParams(search).get('hour'), n = Number(asked)
  return asked && n >= 0 && n <= 24 ? n : now.getHours() + now.getMinutes() / 60
}
