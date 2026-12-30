import type { Cast, Timeline } from './types.ts'

/** A stand-in until the animations are in: nothing is framed and nothing moves. */
export const animate = (_cast: Cast): Timeline => ({ length: 0, bounds: [], motions: [], props: [], markers: [] })
