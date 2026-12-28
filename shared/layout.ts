/** Table measurements. 1 unit = 10 cm. Shared so the server's dice use the same table the players see. */
export const CARD_W = 0.63, CARD_H = 0.88
/** Twice a real card's thickness, so stacks read well on screen. */
export const CARD_T = 0.006
export const MAT_W = 6.1, MAT_D = 3.56, GAP = 0.2
/** How far from the middle of the table a card can be put down. */
export const EDGE_X = 20, EDGE_Z = 4.4

export interface Seat { index: number; x: number; z: number; yaw: number }

/** Two rows facing each other. Even seats sit on the near side, odd seats opposite; columns fill outwards. */
export function seats(count: number): Seat[] {
  const col = (c: number) => (c % 2 ? (c + 1) / 2 : -c / 2)
  return Array.from({ length: count }, (_, i) => {
    const near = i % 2 === 0
    return { index: i, x: col(Math.floor(i / 2)) * (MAT_W + GAP), z: (near ? 1 : -1) * (MAT_D + GAP) / 2, yaw: near ? 0 : Math.PI }
  })
}

/** Seat-local position to table position. Local +z points at the player, +x to their right. */
export function toTable(s: Seat, x: number, z: number): { x: number; z: number } {
  const k = s.yaw ? -1 : 1
  return { x: s.x + x * k, z: s.z + z * k }
}

/** Table position to seat-local position. */
export function toSeat(s: Seat, x: number, z: number): { x: number; z: number } {
  const k = s.yaw ? -1 : 1
  return { x: (x - s.x) * k, z: (z - s.z) * k }
}

/** The pile that takes a card put down here: the nearest one it reaches, unless a place for cards in play is nearer still. */
export function pileAt(p: { x: number; z: number }, piles: { key: string; at: { x: number; z: number }[] }[], places: { x: number; z: number }[]): string | null {
  const far = (q: { x: number; z: number }) => Math.hypot((p.x - q.x) / CARD_W, (p.z - q.z) / CARD_H)
  const near = piles.flatMap(({ key, at }) => at.filter(q => Math.abs(p.x - q.x) < CARD_W * 0.7 && Math.abs(p.z - q.z) < CARD_H * 0.6).map(q => ({ key, d: far(q) }))).sort((a, b) => a.d - b.d)[0]
  return near && !places.some(q => far(q) < near.d) ? near.key : null
}

/** Where a seated player's eyes start: height, distance behind the middle of their mat, and angle. */
export const HOME = { y: 2, back: 3.33, pitch: -0.443 }

/** Your own hand on the screen, for a window of this shape. The middle is 0, the bottom edge -1, a side edge `aspect`. Sizes are card heights. */
export function handOnScreen(n: number, aspect: number) {
  const size = 0.6, wide = CARD_W / CARD_H, width = size * wide, step = Math.min(width * 0.94, 1.3 * aspect / n), gap = 0.016
  // The raised card is larger, but in a narrow window no wider than fits.
  const big = Math.min(0.87, (aspect - gap) * 2 / wide), side = Math.max(0, aspect - gap - big * wide / 2)
  return {
    size, width, step,
    /** The card you point at, all of it in view, also at the ends of a big hand. */
    raised: (i: number) => ({ x: Math.max(-side, Math.min(side, (i - (n - 1) / 2) * step)), y: -1 + gap + big / 2, size: big }),
    /** The card whose strip is here. */
    at: (x: number) => Math.max(0, Math.min(n - 1, Math.floor((x + width / 2) / step + (n - 1) / 2))),
    /** The part of the screen that is your hand, from the bottom edge up: half its width and its top, both from -1 to 1. An open hand reaches higher, so it does not flicker. */
    area: (open: boolean) => ({ half: Math.min(1, Math.max(0.2, (step * (n - 1) + width) / 2 / aspect + 0.05)), top: open ? -0.42 : -0.66 }),
  }
}


/** The seats in the order a turn goes round the table. */
export function clockwise(taken: number[]): number[] {
  const all = seats(Math.max(0, ...taken) + 1).filter(s => taken.includes(s.index)), side = (near: boolean) => all.filter(s => !s.yaw === near).sort((a, b) => (near ? b.x - a.x : a.x - b.x))
  return [...side(true), ...side(false)].map(s => s.index)
}
