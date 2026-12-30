/**
 * Geometry of the radial card menu. Every box is given relative to the middle of the disc, in CSS pixels, with x to the right and y down.
 * It is pure, so the tests run it in node, and it does not touch the DOM.
 */

/** Diameter of the full disc. */
export const DIAMETER = 480
/** Diameter of the compact disc, used when the window is too small for the full one. */
export const COMPACT_DIAMETER = 300
/** Radius of the inner circle, where the centre buttons are. */
export const INNER = 78
/** Radius of the inner circle in the compact disc. */
export const COMPACT_INNER = 62
/** Height of one row of buttons. */
export const ROW = 26
/** Most rows each section holds. Left and right are the wide wedges of 120 degrees, top and bottom the narrow ones of 60. */
export const CAPACITY = { left: 8, right: 8, top: 3, bottom: 3 }
export type Side = keyof typeof CAPACITY
export interface Box { x: number; y: number; w: number; h: number }

/** Keeps boxes this far inside the outer circle, and this far out from the inner one. */
const EDGE = 6
const COMPACT_EDGE = 4
const SQRT3 = Math.sqrt(3)

/** Whether the full disc with an 8 px margin on every side does not fit the window. */
export function compact(width: number, height: number) {
  return width < DIAMETER + 16 || height < DIAMETER + 16
}

/** Moves the middle of a disc so that all of it lies in the window. An axis too small for the disc centres it. */
export function clampCenter(x: number, y: number, diameter: number, width: number, height: number, margin = 8): { x: number; y: number } {
  return { x: clampAxis(x, diameter, width, margin), y: clampAxis(y, diameter, height, margin) }
}
function clampAxis(c: number, diameter: number, size: number, margin: number) {
  const half = diameter / 2
  if (size - 2 * margin < diameter) return size / 2
  return Math.min(Math.max(c, margin + half), size - margin - half)
}

/**
 * The boxes of one section, in order: for left and right from the top down, for top and bottom from the inside out.
 * Every box lies inside its own wedge, between the inner and the outer circle, so no two sections can overlap.
 * With `compact` the section is one button in the 300 px disc. `n` is cut down to the capacity of the section.
 */
export function rows(side: Side, n: number, compact = false): Box[] {
  const count = Math.max(0, Math.min(n, compact ? 1 : CAPACITY[side]))
  if (!count) return []
  const wide = side === 'left' || side === 'right'
  const edge = compact ? COMPACT_EDGE : EDGE
  const outer = (compact ? COMPACT_DIAMETER : DIAMETER) / 2 - edge
  const inner = (compact ? COMPACT_INNER : INNER) + edge
  const maxWidth = compact ? 84 : wide ? 170 : side === 'bottom' ? 146 : 130
  if (!wide) {
    // Top and bottom: a box is in the wedge when its across distance is at most its out distance over sqrt(3).
    const half = maxWidth / 2
    const start = Math.max(inner, half * SQRT3)
    return Array.from({ length: count }, (_, i) => screen(side, start + i * ROW, start + (i + 1) * ROW, -half, half))
  }
  // Left and right: rows are stacked across the wedge, centred on the middle line. Each one takes all the room there is at its height, so they follow the round edges.
  return Array.from({ length: count }, (_, i) => {
    const a = (i - count / 2) * ROW, b = a + ROW, most = Math.max(Math.abs(a), Math.abs(b)), least = a < 0 && b > 0 ? 0 : Math.min(Math.abs(a), Math.abs(b))
    const start = Math.max(most / SQRT3, Math.sqrt(Math.max(0, inner * inner - least * least))), far = Math.sqrt(outer * outer - most * most)
    return screen(side, start, Math.min(start + maxWidth, far), a, b)
  })
}

/**
 * The box of the title of the card, in the top wedge beyond the rows, for the full disc only.
 * It is 150 px wide and 18 px high.
 */
export function titleBox(): Box {
  return screen('top', 198, 216, -75, 75)
}

/** A box given by its out range `u` and across range `v`, turned into the screen frame of its side. */
function screen(side: Side, u0: number, u1: number, v0: number, v1: number): Box {
  const [x0, x1, y0, y1] = side === 'left' ? [-u1, -u0, v0, v1] : side === 'right' ? [u0, u1, v0, v1] : side === 'top' ? [v0, v1, -u1, -u0] : [v0, v1, u0, u1]
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
