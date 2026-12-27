/** Table measurements. 1 unit = 10 cm. Shared so the server's dice use the same table the players see. */
export const CARD_W = 0.63, CARD_H = 0.88
/** Twice a real card's thickness, so stacks read well on screen. */
export const CARD_T = 0.006
export const MAT_W = 6.1, MAT_D = 3.56, GAP = 0.2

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

/** Where a seated player's eyes start: height, distance behind the middle of their mat, and angle. */
export const HOME = { y: 2, back: 3.33, pitch: -0.443 }


/** The seats in the order a turn goes round the table. */
export function clockwise(taken: number[]): number[] {
  const all = seats(Math.max(0, ...taken) + 1).filter(s => taken.includes(s.index)), side = (near: boolean) => all.filter(s => !s.yaw === near).sort((a, b) => (near ? b.x - a.x : a.x - b.x))
  return [...side(true), ...side(false)].map(s => s.index)
}
