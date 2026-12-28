import { CARD_H, CARD_W, MAT_D, MAT_W, seats, toSeat } from '../shared/layout.ts'
import type { Arrow, PlayerInfo, Point, RoomInfo, TableCard, TableInfo } from '../shared/messages.ts'
import { HAND } from '../shared/zones.ts'

/** What somebody beside the table knows of it. */
export interface Seen { players: Pick<PlayerInfo, 'seat' | 'name'>[]; room: Pick<RoomInfo, 'zones' | 'ours'>; table: TableCard[] }
type Spot = { x: number; z: number }
const SEATS = seats(10)
/** Whether a card's width and height around a line of places, from the first to the last, covers this one. */
const over = (p: Spot, x: number, z: number, dx = 0, dz = 0) => p.x > Math.min(x, x + dx) - CARD_W / 2 - 0.03 && p.x < Math.max(x, x + dx) + CARD_W / 2 + 0.03 && p.z > Math.min(z, z + dz) - CARD_H / 2 - 0.03 && p.z < Math.max(z, z + dz) + CARD_H / 2 + 0.03

/** A place in words: whose mat, and the slot or pile there. */
function placeText(p: Spot, { players, room }: Seen): string {
  // As in the browser, there are mats up to the last player's seat, and at least two.
  const mats = SEATS.slice(0, Math.max(2, ...players.map(a => a.seat + 1))), seat = mats.find(s => { const q = toSeat(s, p.x, p.z); return Math.abs(q.x) <= MAT_W / 2 && Math.abs(q.z) <= MAT_D / 2 })
  if (!seat) {
    // Shared zones lie to the right of the last mat.
    const edge = Math.max(...mats.map(s => s.x)) + MAT_W / 2, z = room.zones.find(q => q.shared && over(p, edge + q.x, q.z))
    return z ? `the shared ${z.label}` : 'a place beside the mats'
  }
  const q = toSeat(seat, p.x, p.z), name = players.find(a => a.seat === seat.index)?.name
  const label = room.ours?.slots.find(s => over(q, s.at[0], s.at[1], (s.max - 1) * (s.step?.[0] ?? 0), (s.max - 1) * (s.step?.[1] ?? 0)))?.label
    ?? room.zones.find(z => !z.shared && z.key !== HAND && over(q, z.x, z.z, ((z.grid?.columns ?? 1) - 1) * (z.grid?.step[0] ?? 0), ((z.grid?.rows ?? 1) - 1) * (z.grid?.step[1] ?? 0)))?.label
  return `${name ? `${name}'s mat` : 'an empty mat'}${label ? `, ${label}` : ''}`
}
function pointText(p: Point, seen: Seen): string {
  if (!('id' in p)) return placeText(p, seen)
  const c = seen.table.find(q => q.id === p.id); if (!c) return 'a card that is gone'
  return c.front?.name ?? `a face-down card on ${placeText(c, seen)}`
}
/** An arrow that goes nowhere is a ring; the browser draws very short ones as rings too. */
const isRing = ({ from, to }: Arrow) => ('id' in from ? 'id' in to && from.id === to.id : !('id' in to) && Math.hypot(to.x - from.x, to.z - from.z) < 0.3)
/** "arrow by Ann: Ty Lee, Chi Blocker -> Turtle Van", with only what a viewer can see. */
export function arrowText(a: Arrow, seen: Seen): string {
  const by = seen.players.find(p => p.seat === a.seat)?.name ?? 'nobody'
  return isRing(a) ? `ring by ${by}: ${pointText(a.from, seen)}` : `arrow by ${by}: ${pointText(a.from, seen)} -> ${pointText(a.to, seen)}`
}
/**
 * The arrow somebody has just drawn, if that is what changed. The server sends all arrows whenever anything in the message changes.
 * They stay until somebody wipes them all, a card they touch leaves the table, their player leaves or draws a 13th, or another game begins. New ones go to the end.
 */
export function drawn(old: TableInfo, now: TableInfo): Arrow | null {
  const same = (a: Arrow, b: Arrow) => JSON.stringify(a) === JSON.stringify(b)
  let i = 0, k = 0
  for (; k < now.arrows.length; k++, i++) { while (i < old.arrows.length && !same(old.arrows[i], now.arrows[k])) i++; if (i >= old.arrows.length) break }
  // Several at once were not drawn now: they came with a saved game.
  return now.arrows.length - k === 1 ? now.arrows[k] : null
}
