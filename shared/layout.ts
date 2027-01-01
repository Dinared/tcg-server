/** Table measurements. 1 unit = 10 cm. Shared so the server's dice use the same table the players see. */
export const CARD_W = 0.63, CARD_H = 0.88
/** Twice a real card's thickness, so stacks read well on screen. */
export const CARD_T = 0.006
/** How high the floor is; the table is at 0. Feet and stools stand on it. */
export const FLOOR = -2.4
export const MAT_W = 6.1, MAT_D = 3.56, GAP = 0.2

export interface Seat { index: number; x: number; z: number; yaw: number }
/** Outer bounds of a table surface. `mats` marks where personal mats end and shared zones begin, when a layout has them. */
export interface TableBounds { left: number; right: number; depth: number; mats?: number }
export interface CameraPose { y: number; back: number; pitch: number }
/** Geometry of a tabletop: where seats sit, how large the surface is, turn order, and where a seated camera starts. */
export interface TableLayout {
  readonly id: string
  seats(count: number): Seat[]
  bounds(taken: number[], extras?: { x: number; z: number }[]): TableBounds
  clockwise(taken: number[]): number[]
  home: CameraPose
}

/** Two rows facing each other. Even seats sit on the near side, odd seats opposite; columns fill outwards. */
export function seats(count: number): Seat[] {
  const col = (c: number) => (c % 2 ? (c + 1) / 2 : -c / 2)
  return Array.from({ length: count }, (_, i) => {
    const near = i % 2 === 0
    return { index: i, x: col(Math.floor(i / 2)) * (MAT_W + GAP), z: (near ? 1 : -1) * (MAT_D + GAP) / 2, yaw: near ? 0 : Math.PI }
  })
}

export interface TableTop { left: number; right: number; /** The right side of the mats, where the shared zones begin. */ mats: number; /** From front to back, with the middle at 0. */ depth: number }
/** The table top for the players who are here: there are always mats for two, and one for every seat up to the last one taken. */
export function tableTop(taken: number[], zones: { shared: boolean; x: number }[]): TableTop {
  const xs = seats(Math.max(2, ...taken.map(s => s + 1))).map(s => s.x), mats = Math.max(...xs) + MAT_W / 2
  return { left: Math.min(...xs) - MAT_W / 2 - 0.55, right: mats + Math.max(0.55, ...zones.filter(z => z.shared).map(z => z.x + 0.7)), mats, depth: 2 * MAT_D + GAP + 0.9 }
}
/** The nearest places where all of each card is on the table, however it is turned there later. Cards that move together stop as a whole and keep their distances. Only where they need more room than there is do they
 *  move closer together, evenly. Places that are all on the table stay as they are. */
export function allOnTable(t: TableTop, at: { x: number; z: number }[]): { x: number; z: number }[] {
  const half = CARD_H / 2, far = t.depth / 2 - half
  const fit = (all: number[], min: number, max: number) => {
    const from = Math.min(...all), to = Math.max(...all), by = Math.max(0, min - from) + Math.min(0, max - to), squeeze = (max - min) / (to - from)
    return (v: number) => Math.max(min, Math.min(max, squeeze < 1 ? min + (v - from) * squeeze : v + by))
  }
  const x = fit(at.map(p => p.x), t.left + half, t.right - half), z = fit(at.map(p => p.z), -far, far)
  return at.map(p => ({ x: x(p.x), z: z(p.z) }))
}

/** Seat-local position to table position. Local +z points at the player, +x to their right. */
export function toTable(s: Seat, x: number, z: number): { x: number; z: number } {
  if (s.yaw === 0) return { x: s.x + x, z: s.z + z }
  if (s.yaw === Math.PI) return { x: s.x - x, z: s.z - z }
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
  return { x: s.x + x * c + z * sn, z: s.z - x * sn + z * c }
}

/** Table position to seat-local position. */
export function toSeat(s: Seat, x: number, z: number): { x: number; z: number } {
  if (s.yaw === 0) return { x: x - s.x, z: z - s.z }
  if (s.yaw === Math.PI) return { x: s.x - x, z: s.z - z }
  const dx = x - s.x, dz = z - s.z, c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
  return { x: dx * c - dz * sn, z: dx * sn + dz * c }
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
  /** The middle of the cards when the hand is this far up: 0 is tucked away, 1 all the way up. */
  const height = (raise: number) => -1 + size * (0.42 * raise - 0.3 * (1 - raise))
  return {
    size, width, step, height,
    /** The card you point at, all of it in view, also at the ends of a big hand. */
    raised: (i: number) => ({ x: Math.max(-side, Math.min(side, (i - (n - 1) / 2) * step)), y: -1 + gap + big / 2, size: big }),
    /** The card whose strip is here. */
    at: (x: number) => Math.max(0, Math.min(n - 1, Math.floor((x + width / 2) / step + (n - 1) / 2))),
    /** The part of the screen that is your hand, from the bottom edge up: half its width and its top, both from -1 to 1. An open hand reaches higher, so it does not flicker; a shut one ends just above its cards, which `rest` this far up. */
    area: (open: boolean, rest = 0.5) => ({ half: Math.min(1, Math.max(0.2, (step * (n - 1) + width) / 2 / aspect + 0.05)), top: open ? -0.42 : height(rest) + size / 2 + 0.004 }),
  }
}

export interface Box { left: number; top: number; right: number; bottom: number }
/** The lowest a preview at the left may reach, in pixels: 8 above the top of the resting hand. The hand rests at its middle, so this does not move while you look around. */
export function handLimit(aspect: number, height: number) { return (1 - handOnScreen(1, aspect).area(false).top) / 2 * height - 8 }
/**
 * Where the large preview goes, in pixels: on the left from the top of the window down to the hand, at the width it can take `home`; unless it would
 * lie over the card pointed at. Then beside the chat, or below it where the window is too narrow for that, at the old `width` down to the bottom.
 * `height` is what it would like to have. Once `aside` it stays there until the left is clear for a preview of any height, so going along the hand moves it only once.
 */
export function previewPlace(o: { window: { width: number; height: number }; width: number; height: number; home: { width: number; height: number }; hand: number; card: Box | null; chat: Box; aside: boolean; at?: { x: number; y: number } }) {
  const { window: w, card, chat } = o, edge = 12, top = 104, bottom = w.height - edge
  const clear = (x: number, y: number, width: number, height: number) => !card || card.right <= x || card.left >= x + width || card.bottom <= y || card.top >= y + height
  const left = { x: edge, y: edge, aside: false, width: o.home.width, bottom: o.hand }
  if (!card || clear(left.x, left.y, left.width, o.aside ? Infinity : o.home.height)) return left
  // Beside the chat only if there is room for a card between both places: else a neighbour in the hand would send it on. The corner that resizes the chat stays free.
  const beside = { x: chat.left - 28 - o.width, y: top, aside: true, width: o.width, bottom }, below = { x: w.width - edge - o.width, y: Math.max(top, chat.bottom + 8), aside: true, width: o.width, bottom }
  // Where it already is, if that is still free: it does not change from one place aside to the other.
  const held = [beside, below].find(p => o.aside && o.at?.x === p.x && o.at?.y === p.y && clear(p.x, p.y, o.width, Infinity)); if (held) return held
  if (beside.x >= edge + o.width + card.right - card.left && clear(beside.x, beside.y, o.width, Infinity)) return beside
  if (bottom - below.y >= w.height / 2 && clear(below.x, below.y, o.width, Infinity)) return below
  // Nothing aside is free: the left at the old width, which covers the least.
  return { ...left, width: o.width }
}

/** The seats in the order a turn goes round the table. */
export function clockwise(taken: number[]): number[] {
  const all = seats(Math.max(0, ...taken) + 1).filter(s => taken.includes(s.index)), side = (near: boolean) => all.filter(s => !s.yaw === near).sort((a, b) => (near ? b.x - a.x : a.x - b.x))
  return [...side(true), ...side(false)].map(s => s.index)
}

/** Card-table layout: two opposing rows of personal playmats, with shared zones to the right. */
export const opposingMatsLayout: TableLayout = {
  id: 'opposing-mats',
  seats,
  bounds: (taken, extras = []) => tableTop(taken, extras.map(e => ({ shared: true, x: e.x }))),
  clockwise,
  home: HOME,
}

/** Shared-board layout: players sit around the perimeter of a central board (e.g. for TTRPGs or board games). */
export function aroundBoardLayout(boardW = 10, boardD = 7, margin = 1.4): TableLayout {
  const halfW = boardW / 2, halfD = boardD / 2
  const ring = (count: number): Seat[] => {
    const out: Seat[] = []
    for (let i = 0; i < count; i++) {
      // Seat 0 sits at the near center (e.g. GM/head); remaining seats distribute clockwise around the perimeter.
      const angle = (i / Math.max(1, count)) * Math.PI * 2
      const x = Math.sin(angle) * (halfW + margin * 0.4)
      const z = Math.cos(angle) * (halfD + margin * 0.4)
      out.push({ index: i, x, z, yaw: Math.atan2(x, z) })
    }
    return out
  }
  return {
    id: 'around-board',
    seats: ring,
    bounds: () => ({ left: -(halfW + margin), right: halfW + margin, depth: boardD + margin * 2 }),
    clockwise: taken => [...taken].sort((a, b) => a - b),
    home: { y: 3.2, back: 3.6, pitch: -0.62 },
  }
}
