/** Matches that are played again in the background: how they are written down, and what a table looks like at any time. Nothing here depends on when or how often it is asked. */

export type Kind = 'pokemon' | 'energy' | 'trainer'
/** Where cards lie. What a player used just now is `aside` until its effect is over. */
export type Spot = 'deck' | 'hand' | 'prizes' | 'discard' | 'active' | 'bench' | 'stadium' | 'aside'
/**
 * What a player does. With a card: `draw` takes it from the deck to the hand and `take` from anywhere else, `return` puts it back into the deck, `prize` sets it aside as a prize,
 * `play` puts it on the spot `target`, `attach` and `evolve` on the card `target`, `switch` swaps it with the card `target`, `attack` is what it does.
 */
export type Action = 'draw' | 'take' | 'return' | 'prize' | 'play' | 'attach' | 'evolve' | 'switch' | 'attack' | 'discard' | 'shuffle' | 'coin' | 'turn' | 'win'
export interface Move { /** Seconds since the match began. */ at: number; seat: number; action: Action; /** Number of a card: first the deck of seat 0, then that of seat 1. */ card?: number; target?: number | Spot }
export interface Match {
  id: string; game: string
  /** Where it was written down, under which license, and what the source did not tell. */
  source: string; license: string; guessed: string
  /** What is worth knowing about each different card: its kind, and the letter of its Energy type or a number that tells it from others by a colour. Never its name. */
  looks: [kind: Kind, tint?: string | number][]
  /** For each seat its cards, as places in `looks`. */
  decks: number[][]
  /** By time. */
  moves: Move[]
}

/** What lies where. Each pile goes from bottom to top, a row or a hand from left to right. */
export interface Board { piles: Record<Spot, number[]>[]; /** The card that another one is attached to or lies under. */ on: Map<number, number>; turn: number | null }
const empty = (): Record<Spot, number[]> => ({ deck: [], hand: [], prizes: [], discard: [], active: [], bench: [], stadium: [], aside: [] })
export function begin(m: Pick<Match, 'decks'>): Board {
  let n = 0
  return { piles: m.decks.map(d => ({ ...empty(), deck: d.map(() => n++) })), on: new Map(), turn: null }
}
export const ownerOf = (m: Pick<Match, 'decks'>, card: number) => (card < m.decks[0].length ? 0 : 1)
const find = (b: Board, card: number) => { for (const p of b.piles) for (const pile of Object.values(p)) { const i = pile.indexOf(card); if (i >= 0) return { pile, i } } return null }
const SPOTS: Partial<Record<Action, Spot>> = { draw: 'hand', take: 'hand', return: 'deck', prize: 'prizes', discard: 'discard' }

/** Changes the board by one move. */
export function apply(b: Board, m: Move) {
  const { action, card, target } = m
  if (action === 'turn') b.turn = m.seat
  if (action === 'win') b.turn = null
  if (card === undefined || action === 'attack') return
  const from = find(b, card)
  if (action === 'switch') {
    const other = typeof target === 'number' ? find(b, target) : null
    if (from && other) { from.pile[from.i] = target as number; other.pile[other.i] = card }
    return
  }
  if (action === 'evolve') {
    const old = find(b, target as number); if (!old) return
    if (from) from.pile.splice(from.i, 1)
    // It may have been in the same pile, so its place is looked up again.
    const at = find(b, target as number)!; at.pile[at.i] = card; b.on.delete(card)
    for (const [c, host] of b.on) if (host === target) b.on.set(c, card)
    b.on.set(target as number, card); return
  }
  if (from) from.pile.splice(from.i, 1)
  b.on.delete(card)
  if (action === 'attach') { b.on.set(card, target as number); return }
  const spot = action === 'play' ? target as Spot : SPOTS[action]
  if (spot) b.piles[m.seat][spot].push(card)
}
/** The board after the first `n` moves. */
export function boardAfter(m: Pick<Match, 'decks' | 'moves'>, n: number): Board { const b = begin(m); for (const v of m.moves.slice(0, n)) apply(b, v); return b }
/** How many moves were made by `t` seconds. */
export function movesBy(moves: Move[], t: number): number {
  let low = 0, high = moves.length
  while (low < high) { const mid = (low + high) >> 1; if (moves[mid].at <= t) low = mid + 1; else high = mid }
  return low
}

/** After the last move both look at the end for a while, then they gather their cards, shuffle, and the next match begins. In seconds. */
export const LOOK = 12, GATHER = 6, SHUFFLE = 32
export const lengthOf = (m: Pick<Match, 'moves'>) => (m.moves.at(-1)?.at ?? 0) + LOOK
export interface Showing { /** Which match is on. */ match: number; phase: 'play' | 'gather' | 'shuffle'; /** Seconds since this phase began. */ t: number }
/** How long the whole list takes until it repeats, in seconds. */
export const period = (list: Pick<Match, 'moves'>[]) => list.reduce((n, m) => n + lengthOf(m) + GATHER + SHUFFLE, 0)
/**
 * What table `table` of `tables` shows at `now`, in milliseconds since 1970 by the clock of the server. All tables go through the same list one after the
 * other and forever, each from another place in it, so everybody sees the same without the server having to remember anything.
 */
export function showing(list: Pick<Match, 'moves'>[], table: number, tables: number, now: number): Showing | null {
  const all = period(list); if (!list.length || !(all > 0)) return null
  let t = (now / 1000 + all * table / tables) % all; if (t < 0) t += all
  for (let match = 0; match < list.length; match++) for (const [phase, long] of [['play', lengthOf(list[match])], ['gather', GATHER], ['shuffle', SHUFFLE]] as const) {
    if (t < long) return { match, phase, t }
    t -= long
  }
  // Only rounding gets here.
  return { match: 0, phase: 'play', t: 0 }
}

/** Follows the clock of the server. Ours may be wrong, or be set while we play, so it is only used to count from what the server said last. */
export class ServerClock {
  private said = 0; private at = 0; private known = false; private ticks: () => number
  constructor(ticks: () => number = () => performance.now()) { this.ticks = ticks }
  hear(now: number) { this.said = now; this.at = this.ticks(); this.known = true }
  /** Milliseconds since 1970, or null until the server told the time. */
  get now(): number | null { return this.known ? this.said + this.ticks() - this.at : null }
}
