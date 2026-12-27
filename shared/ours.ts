import { parseLine, type Context, type Local } from './commands.ts'
import { CARD_H, CARD_W, type Seat, toSeat, toTable } from './layout.ts'
import type { ToServer } from './messages.ts'
import type { CardView } from './types.ts'
import { HAND, seatOf, TABLE, type Zone, type ZoneSet } from './zones.ts'

/** A place on the mat for cards in play. It only decides where buttons put cards; anything can be dragged anywhere. */
export interface Slot { key: string; label: string; at: [number, number]; /** From one place to the next. */ step?: [number, number]; max: number }
export interface Grid { columns: number; rows: number; step: [number, number] }
/** What a button does. Zones go by their Lackey label. */
export type Play =
  | { place: string; down?: boolean }
  /** To the card in a slot, or to one the player clicks. */
  | { attach: string }
  | { evolve: 'match' | 'pick' } | { devolve: true }
  | { to: string }
  /** Whatever lies there goes to the pile of its owner first. */
  | { replace: string; old: string }
  | { counter: string; by?: number; toggle?: true } | { turn: number } | { switch: string } | { turnup: string[] }
  | { move: { from: string; to: string; n: number; reveal?: true } } | { run: string }
export interface Button {
  label: string; do?: Play | Play[]; menu?: Button[]
  /** Only for cards in this slot, or not in it. */
  in?: string; not?: string
  /** Buttons with another number stand on a line of their own. */
  row?: number
}
/** One of OUR plugins: what it adds to a plugin of Lackey. */
export interface Ours {
  extends: string
  /** How much of each attached card shows. */
  peek: number
  zones: Record<string, { at: [number, number]; grid?: Grid }>
  shared: { label: string; at: [number, number] }[]
  slots: Slot[]
  counters: Record<string, { worth?: number; /** Physical counters, from large to small, in single counters. */ chips?: number[]; marker?: 'poison' | 'burn'; /** Middle of the counters on the card, 0 to 1. */ at?: [number, number] }>
  /** Counters that go away, together with the turn of the card, when it leaves its slot or evolves. */
  conditions: string[]
  /** The first one whose patterns all fit. `from` finds what a card evolves from. */
  kinds: { key: string; when: Record<string, string>; from?: [field: string, pattern: string] }[]
  /** A number printed on the card that a counter is compared with. */
  limit?: { field: string; counter: string; label: string }
  /** Size of a coin, 1 being the ordinary one. */
  coin?: number
  hand: Record<string, Button[]>; table: Record<string, Button[]>; attached: Button[]
  /** For cards in zones that are laid out as a grid. */
  spread: Record<string, Button[]>
  bar: Button[]
  /** What dropping a card of this kind onto one of your own cards does. */
  drop: Record<string, 'attach' | 'evolve'>
}
/** Fields go by any spelling of capitals. */
export function kindOf(o: Ours, fields: Record<string, string>): { kind?: string; from?: string; limit?: number } {
  const get = (name: string) => { for (const k in fields) if (k.toLowerCase() === name.toLowerCase()) return fields[k]; return '' }
  const k = o.kinds.find(q => Object.entries(q.when).every(([f, p]) => new RegExp(p, 'i').test(get(f)))), from = k?.from && new RegExp(k.from[1], 'i').exec(get(k.from[0]))?.[1], limit = o.limit ? parseInt(get(o.limit.field)) : NaN
  return { ...(k ? { kind: k.key } : {}), ...(from ? { from: from.trim() } : {}), ...(limit ? { limit } : {}) }
}
/** Lays the zones out the way ours says. Zones that Lackey's plugin no longer has are left out; their names are returned. */
export function layOut<T extends ZoneSet>(set: T, o: Ours): { set: T; missing: string[] } {
  const zones = set.zones.map((z): Zone => { const { grid: _, ...rest } = z, p = !z.shared && o.zones[z.label]; return p ? { ...rest, x: p.at[0], z: p.at[1], ...(p.grid ? { grid: p.grid } : {}) } : rest })
  for (const s of o.shared) { const z: Zone = { key: `*${s.label}`, label: s.label, owner: true, others: true, shared: true, x: s.at[0], z: s.at[1] }, i = zones.findIndex(q => q.key === z.key); if (i < 0) zones.push(z); else zones[i] = z }
  return { set: { ...set, zones }, missing: Object.keys(o.zones).filter(l => !set.zones.some(z => z.label === l && !z.shared)) }
}

/** Everything a button needs to know. */
export interface Field { ours: Ours; views: CardView[]; me: number; seat: Seat; lines: Context }
type Steps = (ToServer | Local)[]
export interface Done { steps: Steps; notes: string[]; /** Asks the player to click a card first. */ pick?: { hint: string; then: (id: string, now: Field) => Done } }
const done = (steps: Steps, ...notes: string[]): Done => ({ steps, notes })
/** "Charmander (BS)" and "Charmander (B2-1)" are both a Charmander. */
export const plainName = (n: string) => n.replace(/ \([^()]*\)$/, '').trim().toLowerCase()
const local = (f: Field, v: CardView) => toSeat(f.seat, v.x, v.z)
/** Cards of this player that lie on their own, not attached to another. */
export const hosts = (f: Field) => f.views.filter(v => v.zone === TABLE && v.holder === f.me && !v.on)
const places = (s: Slot) => Array.from({ length: s.max }, (_, i) => ({ x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0) }))
const covers = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) < CARD_W * 0.8 && Math.abs(a.z - b.z) < CARD_H * 0.6
/** The slot a card lies in: the nearest one it covers. */
export function slotOf(f: Field, v: CardView): string | null {
  if (v.zone !== TABLE || v.holder !== f.me) return null
  const p = local(f, v), near = f.ours.slots.flatMap(s => places(s).map(q => ({ key: s.key, d: covers(p, q) ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity }))).sort((a, b) => a.d - b.d)[0]
  return near && near.d < Infinity ? near.key : null
}
export const inSlot = (f: Field, key: string) => hosts(f).filter(v => slotOf(f, v) === key)
/** The next free place of a slot. When all are taken the card lies across them: rules may allow more than usual. */
export function freePlace(f: Field, key: string): { x: number; z: number; full: string | null } {
  const s = f.ours.slots.find(q => q.key === key)!, taken = hosts(f).map(v => local(f, v)), all = places(s), free = all.find(p => !taken.some(t => covers(t, p)))
  const extra = Math.max(0, inSlot(f, key).length - s.max), last = all[extra % all.length], p = free ?? { x: last.x + (s.max === 1 ? 0.14 * (extra + 1) : 0.06), z: last.z + 0.28 * (s.max === 1 ? 0.5 * (extra + 1) : 1 + Math.floor(extra / all.length)) }
  return { ...toTable(f.seat, p.x, p.z), full: free ? null : `${s.label} is full already, so the card lies across` }
}
/** Own cards that this card can evolve from, by name. */
export function matches(f: Field, v: CardView): CardView[] {
  const from = v.front?.from?.toLowerCase().split(' or '); return from ? hosts(f).filter(h => h.front && h.id !== v.id && from.includes(plainName(h.front.name))) : []
}
const zoneKey = (f: Field, label: string) => f.lines.room.zones.find(z => z.label.toLowerCase() === label.toLowerCase())?.key

/** What must be asked of the server for one button. `id` is the card it belongs to. */
export function perform(play: Play, f: Field, id: string | null): Done {
  const v = id ? f.views.find(q => q.id === id) : undefined, room = f.lines.room
  if ('run' in play) { const r = parseLine(play.run, f.lines); return done(r.steps, ...r.errors) }
  if ('move' in play) {
    const { from, to, n, reveal } = play.move, a = zoneKey(f, from), b = zoneKey(f, to); if (!a || !b) return done([], `This game has no ${a ? to : from}`)
    return f.views.some(q => q.zone === a && q.holder === seatOf(a, f.me)) ? done([{ do: 'transfer', from: a, to: b, pick: 'top', n, at: 'top', up: true, ...(reveal ? { reveal } : {}) }]) : done([], `There are no cards in ${from}`)
  }
  if ('turnup' in play) { const ids = play.turnup.flatMap(s => inSlot(f, s)).filter(q => !q.faceUp).map(q => q.id); return ids.length ? done([{ do: 'flip', ids }]) : done([], 'All of them are face up already') }
  if (!v) return done([])
  if ('place' in play) { const p = freePlace(f, play.place); return done([{ do: 'place', moves: [{ id: v.id, x: p.x, z: p.z }], up: !play.down }], ...(p.full ? [p.full] : [])) }
  if ('to' in play) { const z = zoneKey(f, play.to); return z ? done([{ do: 'pile', ids: [v.id], zone: z, at: 'top', all: true }]) : done([], `This game has no ${play.to}`) }
  if ('replace' in play) {
    const z = zoneKey(f, play.replace), old = zoneKey(f, play.old); if (!z || !old) return done([], `This game has no ${play.replace}`)
    const there = f.views.filter(q => q.zone === z).map(q => q.id); return done([...(there.length ? [{ do: 'pile', ids: there, zone: old, at: 'top' } as const] : []), { do: 'pile', ids: [v.id], zone: z, at: 'top' }])
  }
  if ('attach' in play) {
    const to = play.attach === 'pick' ? undefined : inSlot(f, play.attach)[0], on = (t: string) => done([{ do: 'attach', ids: [v.id], to: t }])
    if (to) return on(to.id)
    return { ...done([], ...(play.attach === 'pick' ? [] : ['There is no card yet'])), ...(play.attach === 'pick' ? { pick: { hint: 'Click the card it should be attached to. Escape stops.', then: on } } : {}) }
  }
  if ('evolve' in play) {
    const on = (t: string) => done([{ do: 'evolve', id: v.id, on: t }]), all = play.evolve === 'match' ? matches(f, v) : []
    return all.length === 1 ? on(all[0].id) : { ...done([]), pick: { hint: 'Click the card that it goes on. Damage and attached cards stay. Escape stops.', then: on } }
  }
  if ('devolve' in play) return done([{ do: 'devolve', id: v.id }])
  if ('counter' in play) return done([play.toggle ? { do: 'counter', ids: [v.id], color: play.counter, set: v.counters[play.counter] ? 0 : 1 } : { do: 'counter', ids: [v.id], color: play.counter, by: play.by ?? 1 }])
  if ('turn' in play) return done([{ do: 'turn', ids: [v.id], turn: v.turn === play.turn ? 0 : play.turn }])
  const leaves = (q: CardView): Steps => { const off: Steps = f.ours.conditions.filter(c => q.counters[c]).map(c => ({ do: 'counter', ids: [q.id], color: c, set: 0 })); if (q.turn) off.unshift({ do: 'turn', ids: [q.id], turn: 0 }); return off }
  const there = inSlot(f, play.switch)[0], swap = (a: CardView, b: CardView): Done => done([{ do: 'place', moves: [{ id: a.id, x: b.x, z: b.z }, { id: b.id, x: a.x, z: a.z }] }, ...leaves(a), ...leaves(b)])
  if (!there) { const p = freePlace(f, play.switch); return done([{ do: 'place', moves: [{ id: v.id, x: p.x, z: p.z }] }]) }
  if (there.id !== v.id) return swap(there, v)
  return { ...done([]), pick: { hint: 'Click the card to switch with. Escape stops.', then: (t, now) => { const own = hosts(now).find(h => h.id === v.id), q = hosts(now).find(h => h.id === t || now.views.some(a => a.id === t && a.on === h.id)); return own && q && q !== own ? swap(own, q) : done([]) } } }
}
/** Is what this button switches on, on? */
export const isOn = (b: Button, v: CardView) => !!b.do && ('turn' in b.do ? v.turn === b.do.turn : 'counter' in b.do && !!b.do.toggle && !!v.counters[b.do.counter])
/** An amount in physical counters, as few as possible. */
export function change(n: number, chips: number[]): { chip: number; n: number }[] { return [...chips].sort((a, b) => b - a).flatMap(chip => { const k = Math.floor(n / chip); n -= k * chip; return k ? [{ chip, n: k }] : [] }) }
/** The buttons for one card. */
export function buttonsFor(f: Field, id: string): Button[] {
  const v = f.views.find(q => q.id === id), o = f.ours; if (!v) return []
  const fits = (l: Button[] | undefined) => (l ?? []).filter(b => { if (b.do && 'devolve' in b.do && !f.views.some(q => q.on === id && q.under)) return false; const s = b.in || b.not ? slotOf(f, v) : null; return (!b.in || b.in === s) && (!b.not || b.not !== s) })
  if (v.zone === HAND && v.holder === f.me) {
    const kind = o.hand[v.front?.kind ?? ''] ?? o.hand.other ?? [], from = matches(f, v)
    // One button for each card it can go on.
    return kind.flatMap(b => (b.do && 'evolve' in b.do && b.do.evolve === 'match' ? from.map((h): Button => ({ label: `${b.label} ${h.front!.name.replace(/ \([^()]*\)$/, '')}${from.length > 1 ? ` (${o.slots.find(s => s.key === slotOf(f, h))?.label.toLowerCase() ?? 'table'})` : ''}`, do: { evolve: 'match' }, target: h.id } as Button & { target: string })) : [b]))
  }
  if (v.zone !== TABLE) return o.spread[room(f, v.zone)] ?? []
  if (v.holder !== f.me) return []
  return v.on ? o.attached : fits(v.front ? o.table[v.front.kind ?? ''] ?? o.table.other : o.table.hidden)
}
const room = (f: Field, key: string) => f.lines.room.zones.find(z => z.key === key)?.label ?? ''
/** Runs all parts of a button. */
export function press(b: Button, f: Field, id: string | null): Done {
  const target = (b as { target?: string }).target; if (target && id) return done([{ do: 'evolve', id, on: target }])
  const all = [b.do ?? []].flat().map(p => perform(p, f, id)); return { steps: all.flatMap(d => d.steps), notes: all.flatMap(d => d.notes), pick: all.find(d => d.pick)?.pick }
}
/** What happens when a card is dropped on one of the player's own: attaching or evolving, if it is that kind of card. */
export function dropped(f: Field, id: string, x: number, z: number): Steps | null {
  const v = f.views.find(q => q.id === id), what = v?.front && f.ours.drop[v.front.kind ?? '']; if (!v || !what || f.views.some(q => q.on === id)) return null
  const all = (what === 'evolve' ? matches(f, v) : hosts(f).filter(h => h.id !== id && ['attach', 'evolve', undefined].includes(f.ours.drop[h.front?.kind ?? '']) && f.ours.drop[h.front?.kind ?? ''] !== 'attach'))
    .filter(h => Math.abs(h.x - x) < CARD_W * 0.55 && Math.abs(h.z - z) < CARD_H * 0.55).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  if (!all.length || v.on === all[0].id) return null
  return [what === 'evolve' ? { do: 'evolve', id, on: all[0].id } : { do: 'attach', ids: [id], to: all[0].id }]
}
