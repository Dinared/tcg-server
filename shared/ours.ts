import { parseLine, type Context, type Local } from './commands.ts'
import { CARD_H, CARD_W, MAT_W, type Seat, seats, tableTop, toSeat, toTable } from './layout.ts'
import type { ToServer } from './messages.ts'
import type { CardFront, CardView } from './types.ts'
import { cell, HAND, seatOf, TABLE, type Zone, type ZoneSet } from './zones.ts'

/** A place on the mat for cards in play. It only decides where buttons put cards; anything can be dragged anywhere. */
export interface Slot { key: string; label: string; at: [number, number]; /** From one place to the next. */ step?: [number, number]; max: number
  /** A strip across the mat instead of single places. */
  row?: true
  /** A position that matters in the game, not only a row for a kind of card: buttons also use it while the player hides their cards. */
  position?: true
  /** The papers of the card in this slot, when it is the reader's own, stand to the sides of it instead of on it or in front, so that figures in front of it do not hide them. Only for one card, not a row. */
  papers?: 'aside'
  /** Equal cards of these kinds or tags lie on each other, each one a bit further. */
  stack?: { of: string[]; by: [number, number]; max: number } }
export interface Grid { columns: number; rows: number; step: [number, number] }
/** What a button does. Zones go by their Lackey label. */
export type Play =
  /** `home` is the slot for the kind of the card. */
  | { place: string; down?: boolean; tapped?: boolean; /** Leaves the tax as it is. */ free?: true }
  /** Corrects the tax of the card by this much. */
  | { tax: number }
  /** To the card in a slot, or to one the player clicks. */
  | { attach: string }
  | { evolve: 'match' | 'pick' } | { devolve: true }
  | { to: string; at?: 'bottom' }
  /** Whatever lies there goes to the pile of its owner first. */
  | { replace: string; old: string }
  | { counter: string; by?: number; toggle?: true } | { turn: number } | { switch: string } | { turnup: string[] }
  | { move: { from: string; to: string; n: number; reveal?: true } } | { run: string }
  /** Turns all cards, adds to a player's counter, puts the rows in order, turns this card over. */
  | { all: number } | { stat: string; by: number } | { tidy: true } | { flip: true }
  /** Opens the pile that was clicked to look through it. */
  | { look: true }
  /** Uses what is printed on this card. The server asks for the rest. */
  | { use: true }
export interface Button {
  label: string; do?: Play | Play[]; menu?: Button[]
  /** Only for cards in this slot, or not in it. */
  in?: string; not?: string
  /** Only for cards with this tag, or with a counter or attached cards. */
  tag?: string
  /** Buttons with another number stand on a line of their own. */
  row?: number
}
/** `amount` is in what the counter stands for, such as 10 damage, not in single counters. */
export interface Between { in: string; counter: string; amount: number }
/** Where the art is on the picture of a card: left, top, right and bottom, 0 to 1. */
export type ArtWindow = [number, number, number, number]
/** Cards show their art standing over them: these kinds for as long as they lie there, all others for a moment when they are played.
 *  With `windows` the art is cut out of the picture of the card, by the first one whose patterns all fit; `Set` is the set of the card, and one without `at` has no art.
 *  Without `windows` the art is a picture of its own, from where the large scans come from. */
export interface HologramRules { stay: string[]; windows?: { when: Record<string, string>; at?: ArtWindow }[] }
/** What cards of these kinds can take, and their attack if they have one: the fields where it is printed, and what one of each counter changes in both. With nothing left a card is beaten. */
export interface VitalRules { kinds: string[]; health: string; power?: string; /** Stands behind the number. */ unit?: string; changes: Record<string, [power: number, health: number]> }
/** What makes a phase wait for the players: too many cards in the hand, or a card on the table that fits all that is given. */
export interface Wait {
  /** Said in the log. */
  why: string; hand?: number
  cards?: { /** As seen from whose turn it is. */ whose: 'own' | 'others' | 'all'; /** A pattern for the text of the card. */ text?: string; slot?: string; turned?: number; counter?: string }
}
/** What happens by itself when a phase begins. Without `goesOn` the players decide when it ends. */
export interface PhaseRule { untap?: true; draw?: number; /** At a table of two, whoever begins does not draw in the first turn. */ beginnerSkips?: true; /** Failing to draw here because the deck is empty loses the game. */ losesOnEmpty?: true; /** What counters add between turns is added now. */ between?: true; goesOn?: true; /** An attack brings the turn here. */ attack?: true; waits?: Wait[]
  /** Cards that get rid of a counter, or are turned upright again: after a coin shows heads, or in any case. `why` is what they are until then. */
  recovers?: { why: string; coin?: true; cards: { whose: 'own' | 'others' | 'all'; slot: string; turned?: number; counter?: string } }[] }
/** For the music of a player: the field with the type of a card, several with "/" between them, the types that have a theme, and the names that have one of their own, as a word in the name of the card. */
export interface ThemeRules { field: string; types: string[]; names?: string[]; /** Kinds of cards without that field, whose name says their type. */ named?: string[] }
/** Lets the server carry out what cards say once they are put in `slot`: the places and marks it needs for that. */
export interface TextRules { slot: string; active: string; bench: string; damage: string; poisoned: string; burned: string; asleep: number; confused: number; paralyzed: number }
/** What a player may play. It is only checked while turns are being played, and not for what cards do. */
export interface LimitRules {
  /** So many cards in one turn. `what` is their name in messages, `beginner` a pattern for the text of those that whoever begins may play in the first turn even so, when others may not be, and `other` leaves out the name of the card on the shared pile. */
  each: { what: string; when: Record<string, string>; n: number; beginner?: string; other?: true }[]
  /** How many of a kind can be attached to one card. */
  attached?: Record<string, number>
  /** How many cards with `vitals` a player has in play at most. */
  inPlay?: { n: number; /** Told to whoever has too many. */ why: string }
  /** Cards only evolve from what is printed on them, not in the first turn of a player nor in the turn they came into play. `early` is a pattern for the text of cards that may. */
  evolve?: { early: string }
}
/** How a game is set up with questions to the players, with one card in front and prizes. */
export interface SetupRules { hand: number; /** Fits the cards one can begin with. */ basic: Record<string, string>; active: string; prizes: { zone: string; n: number }; /** A new game begins by itself once every player at the table has loaded a deck, and whenever a deck is loaded. */ auto?: true }
/** One of OUR plugins: what it adds to a plugin of Lackey. */
export interface Ours {
  extends: string
  /** Render Pokémon energy symbols in card text and attack choices. */
  energyIcons?: true
  /** Rules era for games that keep historical rules. Defaults to "modern" when absent. */
  era?: 'modern' | 'wotc'
  /** Tournament Prize Loss penalties by the seat that received them, in Prizes the opponent needs fewer to win. */
  prizeLoss?: Record<number, number>
  /** How much of each attached card shows. */
  peek: number
  zones: Record<string, { at: [number, number]; grid?: Grid; /** Everybody may see these cards, whatever Lackey's plugin says. */ open?: true }>
  shared: { label: string; at: [number, number] }[]
  slots: Slot[]
  counters: Record<string, { worth?: number; /** Damage taken: shown as a line of minus and plus in the card menu. */ damage?: true; /** Physical counters, from large to small, in single counters. */ chips?: number[]; marker?: 'poison' | 'burn'; /** Shown as a die of this colour: ground and ink. */ die?: [string, string]; /** What it is called, when Lackey's plugin only names the colour. */ name?: string; /** Middle of the counters on the card, 0 to 1. */ at?: [number, number]; /** What a face-up card in this slot gets when the next turn begins. */ between?: Between }>
  /** Counters that go away, together with the turn of the card, when it leaves its slot or evolves. */
  conditions: string[]
  /** The first one whose patterns all fit. `from` finds what a card evolves from. */
  kinds: { key: string; when: Record<string, string>; from?: [field: string, pattern: string] }[]
  /** More about a card: a field that fits a pattern. */
  tags?: Record<string, [field: string, pattern: string]>
  /** The slot for each kind, with `other` for the rest. */
  home?: Record<string, string>
  /** Where new tokens go. */
  tokens?: string
  /** Kinds that stay on the table when the card they are attached to leaves it. */
  stays?: string[]
  /** More counters for each player. They show once they are used. */
  stats?: { label: string; initial: number }[]
  /** Damage counted for each opponent. It also goes off `stat`. */
  versus?: { label: string; limit: number; stat: string }
  /** What a card costs more for each time its player put it from this zone on the table. Every card keeps its own. */
  tax?: { label: string; zone: string; by: number }
  /** A number printed on the card that a counter is compared with. */
  limit?: { field: string; counter: string; label: string }
  /** By the name of the phase in Lackey's plugin. */
  phases?: Record<string, PhaseRule>
  setup?: SetupRules
  limits?: LimitRules
  /** Cards with `vitals` cry when they come and when they fall, if the server knows a cry for their name. */
  cries?: true
  /** Each player has music that plays in their turns. */
  themes?: ThemeRules
  texts?: TextRules
  /** Size of a coin, 1 being the ordinary one. */
  coin?: number
  hand: Record<string, Button[]>; table: Record<string, Button[]>; attached: Button[]
  /** For cards in zones that are laid out as a grid. */
  spread: Record<string, Button[]>
  /** For a click on one of the player's other piles or a shared one, by its label, with `*` for the rest. The most frequent ones only: a right click has them all. */
  piles?: Record<string, Button[]>
  bar: Button[]
  holograms?: HologramRules
  vitals?: VitalRules
  /** What dropping a card of this kind onto one of your own cards does. */
  drop: Record<string, 'attach' | 'evolve'>
  /** Of the kinds that `drop` attaches, those that also go onto cards of other players. */
  across?: string[]
  /** Dropping a card on the part of an attached card that shows is dropping it on the card that one is attached to. */
  edges?: true
}
/** What is wrong with what counters do between turns, if anything. */
export function betweenFault(o: Ours): string | null {
  for (const [key, { between: b }] of Object.entries(o.counters)) {
    if (!b) continue
    if (!o.slots.some(s => s.key === b.in)) return `counter "${key}" names a slot "${b.in}" that does not exist`
    if (!Object.hasOwn(o.counters, b.counter)) return `counter "${key}" adds to a counter "${b.counter}" that does not exist`
    const n = b.amount / (o.counters[b.counter].worth ?? 1); if (!Number.isInteger(n) || n < 1) return `counter "${key}" adds ${b.amount}, which is no whole number of "${b.counter}" counters`
  }
  return null
}
/** Throws when `tax` is not what the game can work with. */
export function checkTax(o: Ours) {
  const t = o.tax; if (t === undefined) return
  if (!t || typeof t.label !== 'string' || !t.label || typeof t.zone !== 'string' || !Object.hasOwn(o.zones, t.zone) || !Number.isInteger(t.by) || t.by < 1 || t.by > 9999) throw new Error('"tax" needs a label, one of the zones, and a whole number from 1')
}
/** Throws when a slot with `papers` is not one card in a place of its own. */
export function checkPapers(o: Ours) {
  for (const s of o.slots) { if (s.papers === undefined) continue; if (s.papers !== 'aside' || s.row || s.max !== 1) throw new Error(`slot "${s.key}" with "papers" must be "aside", one card and no row`) }
}
/** Throws when `phases`, `setup`, `limits` or `texts` is not what the game can work with. */
export function checkCourse(o: Ours) {
  const slot = (s: string | undefined) => { if (s !== undefined && !o.slots.some(q => q.key === s)) throw new Error(`there is no slot "${s}"`) }, count = (n: unknown) => Number.isInteger(n) && (n as number) > 0
  for (const [name, p] of Object.entries(o.phases ?? {})) {
    if (p.draw !== undefined && !count(p.draw)) throw new Error(`"draw" of the phase "${name}" must be a whole number from 1`)
    for (const { why, cards } of p.recovers ?? []) {
      slot(cards.slot); if (!why || (cards.turned === undefined) === (cards.counter === undefined) || cards.counter !== undefined && !Object.hasOwn(o.counters, cards.counter)) throw new Error(`"recovers" in the phase "${name}" needs "why" and either a counter or how the card is turned`)
    }
    for (const { why, hand, cards } of p.waits ?? []) {
      if (!why || (hand === undefined) === (cards === undefined)) throw new Error(`the phase "${name}" waits for a reason "why", and either "hand" or "cards"`)
      if (!cards) continue
      slot(cards.slot); if (cards.text !== undefined) new RegExp(cards.text); if (!['own', 'others', 'all'].includes(cards.whose)) throw new Error(`"whose" in the phase "${name}" must be own, others or all`)
      if (cards.counter !== undefined && !Object.hasOwn(o.counters, cards.counter)) throw new Error(`the phase "${name}" names a counter "${cards.counter}" that does not exist`)
    }
  }
  const x = o.texts; if (x) { for (const k of [x.slot, x.active, x.bench]) slot(k); for (const c of [x.damage, x.poisoned, x.burned]) if (!Object.hasOwn(o.counters, c)) throw new Error(`"texts" names a counter "${c}" that does not exist`) }
  const l = o.limits; if (l) {
    for (const e of l.each) { if (!e.what || !count(e.n)) throw new Error('"each" of "limits" needs "what" and a whole number from 1'); for (const p of [...Object.values(e.when), e.beginner ?? '']) new RegExp(p) }
    for (const [k, n] of Object.entries(l.attached ?? {})) if (!count(n) || !o.kinds.some(q => q.key === k)) throw new Error(`"attached" of "limits" needs one of the kinds and a whole number from 1: ${k}`)
    if (l.inPlay !== undefined && (!count(l.inPlay.n) || !l.inPlay.why)) throw new Error('"inPlay" of "limits" needs a whole number from 1 and "why"'); if (l.evolve) new RegExp(l.evolve.early)
  }
  if (o.era !== undefined && o.era !== 'modern' && o.era !== 'wotc') throw new Error('"era" must be "modern" or "wotc"')
  if (o.prizeLoss !== undefined) {
    if (!o.prizeLoss || typeof o.prizeLoss !== 'object' || Array.isArray(o.prizeLoss)) throw new Error('"prizeLoss" must be an object by seat')
    for (const [seat, n] of Object.entries(o.prizeLoss)) if (!/^\d+$/.test(seat) || !Number.isInteger(n) || n < 0) throw new Error(`"prizeLoss" needs a non-negative whole number for each seat: ${seat}`)
  }
  const s = o.setup; if (!s) return
  if (!count(s.hand) || !count(s.prizes?.n) || !Object.hasOwn(o.zones, s.prizes.zone)) throw new Error('"setup" needs a hand, and a number of prizes with one of the zones')
  slot(s.active); for (const p of Object.values(s.basic)) new RegExp(p)
}
/** Throws when `holograms` is not what the server and the browsers can work with. */
export function checkHolograms(o: Ours) {
  const h = o.holograms; if (h === undefined) return
  if (!h || !Array.isArray(h.stay) || h.stay.some(k => !o.kinds.some(q => q.key === k))) throw new Error('"holograms" needs a list "stay" of kinds')
  if (h.windows !== undefined && !Array.isArray(h.windows)) throw new Error('"windows" of "holograms" must be a list')
  for (const { when, at } of h.windows ?? []) {
    for (const p of Object.values(when)) new RegExp(p)
    if (at !== undefined && !(Array.isArray(at) && at.length === 4 && at.every(n => n >= 0 && n <= 1) && at[0] < at[2] && at[1] < at[3])) throw new Error(`"at" of a window must be left, top, right and bottom, 0 to 1: ${JSON.stringify(at)}`)
  }
}
/** Throws when `vitals` is not what the browsers can work with. */
export function checkVitals(o: Ours) {
  const r = o.vitals; if (r === undefined) return
  if (!r || typeof r.health !== 'string' || !Array.isArray(r.kinds) || r.kinds.some(k => !o.kinds.some(q => q.key === k))) throw new Error('"vitals" needs a list of kinds and the field "health"')
  for (const [c, by] of Object.entries(r.changes ?? {})) if (!Object.hasOwn(o.counters, c) || !Array.isArray(by) || by.length !== 2 || !by.every(Number.isFinite)) throw new Error(`"changes" of "vitals" needs a counter of this plugin and two numbers: ${c}`)
}
export interface Vitals { power: string | null; health: string; /** Has less than what is printed on it. */ hurt: boolean; beaten: boolean }
/** What is left of a card in play after its counters, or null for cards that have no such numbers or do not show them. */
export function vitalsOf<V extends Pick<CardView, 'front' | 'zone' | 'faceUp' | 'on' | 'counters'>>(o: Ours | null | undefined, v: V): Vitals | null {
  const r = o?.vitals, printed = v.front?.vitals; if (!r || !printed || v.zone !== TABLE || !v.faceUp || v.on) return null
  const by = [0, 0]; for (const [c, n] of Object.entries(v.counters)) (r.changes[c] ?? []).forEach((k, i) => { by[i] += k * n * (o.counters[c]?.worth ?? 1) })
  // "*" and the like stay as they are, with the change behind them: nobody can tell when such a card is beaten.
  const sum = (text: string, n: number) => (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text) ? String(Number(text) + n) : `${text}${n ? (n > 0 ? '+' : '−') + Math.abs(n) : ''}`), health = sum(printed.health, by[1])
  return { power: printed.power === undefined ? null : sum(printed.power, by[0]), health, hurt: by[1] < 0, beaten: Number(health) <= 0 }
}
/** The counter that is damage: the one the texts name, else the one the limit counts, else one the plugin marks as damage. Null for games without damage. */
export function damageCounter(o: Ours | null | undefined): string | undefined {
  if (!o) return undefined
  return o.texts?.damage ?? o.limit?.counter ?? Object.keys(o.counters).find(c => o.counters[c].damage)
}
/** Where the art is on a card of a game that cuts it out, if it has any. */
export const windowOf = (h: HologramRules, set: string, fields: Record<string, string>): ArtWindow | undefined => h.windows?.find(w => Object.entries(w.when).every(([f, p]) => new RegExp(p, 'i').test((f === 'Set' ? set : fields[f]) ?? '')))?.at
/** Stands in for ours in games that have none, so that their piles have buttons too. */
export const PLAIN: Ours = { extends: '', peek: 0, zones: {}, shared: [], slots: [], counters: {}, conditions: [], kinds: [], hand: {}, table: {}, attached: [], spread: {}, bar: [], drop: {} }
const LOOK: Button = { label: 'Look through', do: { look: true } }, DECK: Button[] = [{ label: 'Draw', do: { run: '/draw' } }, { label: 'Shuffle', do: { run: '/shuffle' } }, LOOK]
/** Fields go by any spelling of capitals. */
export function kindOf(o: Ours, fields: Record<string, string>): { kind?: string; from?: string; limit?: number; tags?: string[]; vitals?: CardFront['vitals'] } {
  const get = (name: string) => { for (const k in fields) if (k.toLowerCase() === name.toLowerCase()) return fields[k]; return '' }
  const k = o.kinds.find(q => Object.entries(q.when).every(([f, p]) => new RegExp(p, 'i').test(get(f)))), from = k?.from && new RegExp(k.from[1], 'i').exec(get(k.from[0]))?.[1], limit = o.limit ? parseInt(get(o.limit.field)) : NaN
  const tags = Object.entries(o.tags ?? {}).filter(([, [field, p]]) => new RegExp(p, 'i').test(get(field))).map(t => t[0])
  const r = o.vitals, health = r && k && r.kinds.includes(k.key) ? get(r.health).trim() : '', power = health && r?.power ? get(r.power).trim() : ''
  return { ...(k ? { kind: k.key } : {}), ...(from ? { from: from.trim() } : {}), ...(limit ? { limit } : {}), ...(tags.length ? { tags } : {}), ...(health ? { vitals: { ...(power ? { power } : {}), health } } : {}) }
}
/** Lays the zones out the way ours says. Zones that Lackey's plugin no longer has are left out; their names are returned. */
export function layOut<T extends ZoneSet>(set: T, o: Ours): { set: T; missing: string[] } {
  const zones = set.zones.map((z): Zone => { const { grid: _, ...rest } = z, p = !z.shared && o.zones[z.label]; return p ? { ...rest, x: p.at[0], z: p.at[1], ...(p.grid ? { grid: p.grid } : {}), ...(p.open ? { owner: true, others: true } : {}) } : rest })
  for (const s of o.shared) { const z: Zone = { key: `*${s.label}`, label: s.label, owner: true, others: true, shared: true, x: s.at[0], z: s.at[1] }, i = zones.findIndex(q => q.key === z.key); if (i < 0) zones.push(z); else zones[i] = z }
  return { set: { ...set, zones }, missing: Object.keys(o.zones).filter(l => !set.zones.some(z => z.label === l && !z.shared)) }
}

/** What it takes to find a place for a card. */
export interface Mat { ours: Ours; views: CardView[]; me: number; seat: Seat; /** This player hides their cards on the table from the others. */ hidden?: boolean }
/** Everything a button needs to know. */
export interface Field extends Mat { lines: Context }
type Steps = (ToServer | Local)[]
export interface Done { steps: Steps; notes: string[]; /** Asks the player to click a card first. */ pick?: { hint: string; then: (id: string, now: Field) => Done } }
const done = (steps: Steps, ...notes: string[]): Done => ({ steps, notes })
/** "Name (BS)" and "Name (B2-1)" are both called Name. */
export const plainName = (n: string) => n.replace(/ \([^()]*\)$/, '').trim().toLowerCase()
const local = (f: Pick<Field, 'seat'>, v: { x: number; z: number }) => toSeat(f.seat, v.x, v.z)
/** Cards of this player that lie on their own, not attached to another. */
export const hosts = (f: Mat) => f.views.filter(v => v.zone === TABLE && v.holder === f.me && !v.on)
export const places = (s: Slot) => Array.from({ length: s.max }, (_, i) => ({ x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0) }))
const covers = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) < CARD_W * 0.8 && Math.abs(a.z - b.z) < CARD_H * 0.6
/** Whether the papers of this card stand beside it, to its sides: it lies in a slot that says so, and it is on the reader's side (`own`, the same as not across the table). `seat` is the seat of its player. */
export function asideOf(o: Ours | null | undefined, seat: Seat, v: Pick<CardView, 'zone' | 'holder' | 'x' | 'z'>, own: boolean): boolean {
  if (!o?.slots || !own) return false
  const key = slotOf({ ours: o, me: v.holder, seat }, v)
  return !!o.slots.find(s => s.key === key)?.papers
}
/** The slot a card lies in: the nearest one it covers. */
export function slotOf(f: Pick<Field, 'ours' | 'me' | 'seat'>, v: Pick<CardView, 'zone' | 'holder' | 'x' | 'z'>): string | null {
  if (v.zone !== TABLE || v.holder !== f.me) return null
  const p = local(f, v), band = f.ours.slots.filter(s => s.row).map(s => ({ s, d: Math.abs(p.z - s.at[1]) })).sort((a, b) => a.d - b.d)[0]
  if (band) { const { s, d } = band; if (d < CARD_H * 0.52 && p.x > s.at[0] - 0.45 && p.x < s.at[0] + (s.max - 1) * (s.step?.[0] ?? 0) + 0.75) return s.key }
  const near = f.ours.slots.flatMap(s => places(s).map(q => ({ key: s.key, d: covers(p, q) ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity }))).sort((a, b) => a.d - b.d)[0]
  return near && near.d < Infinity ? near.key : null
}
export const inSlot = (f: Mat, key: string) => hosts(f).filter(v => slotOf(f, v) === key)
/** Others see the front of this card on the table. If not, its place must not tell what it is. */
const open = (f: Mat, v: CardView) => v.faceUp && !f.hidden
/** Nothing sets this card apart from others with its name. */
const same = (f: Mat, s: Slot, v: CardView) => !!s.stack && !!v.front && open(f, v) && [v.front.kind ?? '', ...v.front.tags ?? []].some(k => s.stack!.of.includes(k)) && !v.note && !Object.keys(v.counters).length && !f.views.some(q => q.on === v.id)
/** Where an equal card goes on a stack that lies there, if there is one with room. With `turn`, on stacks of cards turned like that. */
function stackTop(f: Mat, s: Slot, v: CardView, turn = 0, fits: (stack: { x: number; z: number }[]) => boolean = () => true): { x: number; z: number } | null {
  if (!s.stack || !same(f, s, v)) return null
  const { by, max } = s.stack, like = inSlot(f, s.key).filter(h => h.id !== v.id && h.faceUp && h.turn === turn && h.front?.name === v.front!.name && same(f, s, h)).map(h => local(f, h))
  const at = (x: number, z: number) => like.some(p => Math.abs(p.x - x) < 0.02 && Math.abs(p.z - z) < 0.02)
  for (const p of like) { if (at(p.x + by[0], p.z + by[1])) continue; let n = 1; while (at(p.x - n * by[0], p.z - n * by[1])) n++; if (n < max && fits(Array.from({ length: n }, (_, i) => ({ x: p.x - i * by[0], z: p.z - i * by[1] })))) return { x: p.x + by[0], z: p.z + by[1] } }
  return null
}
/** Puts every row in order: known cards in the row of their kind, equal cards on stacks, and closer together when there are many. */
export function tidy(f: Field): { id: string; x: number; z: number }[] {
  // Tokens are made in one row, and hidden cards go to any free place, whatever they are; once others see them they move to the row of their kind.
  const rows = f.ours.slots.filter(s => s.row), row = (v: CardView) => { const now = slotOf(f, v), home = open(f, v) && v.front ? homeOf(f.ours, v) : undefined; return rows.some(s => s.key === now) && rows.some(s => s.key === home) ? home : now }
  return rows.flatMap(s => {
    const groups: CardView[][] = [], step = s.step?.[0] ?? CARD_W, by = s.stack?.by ?? [0, 0]
    for (const v of hosts(f).filter(h => row(h) === s.key).sort((a, b) => local(f, a).x - local(f, b).x)) {
      const g = same(f, s, v) ? groups.find(q => q.length < s.stack!.max && q[0].front?.name === v.front!.name && q[0].turn === v.turn && q[0].faceUp === v.faceUp && same(f, s, q[0])) : undefined
      if (g) g.push(v); else groups.push([v])
    }
    const card = (g: CardView[]) => (g[0].turn % 2 ? CARD_H : CARD_W), wide = groups.map(g => card(g) + (g.length - 1) * by[0] + step - CARD_W), all = wide.reduce((a, b) => a + b, 0), room = s.max * step, last = wide.at(-1) ?? 0, k = all > room ? (room - last) / (all - last) : 1
    let x = s.at[0] - CARD_W / 2
    return groups.flatMap((g, i) => { const left = x + card(g) / 2; x += wide[i] * k; return g.map((v, j) => ({ id: v.id, ...toTable(f.seat, left + j * by[0], s.at[1] + j * by[1]) })) })
  })
}
/** Places for new tokens: next to each other in their row, several at once as a stack. */
export function tokenPlaces(f: Field, n: number, avoid: { x: number; z: number }[]): { x: number; z: number }[] {
  const s = f.ours.slots.find(q => q.key === f.ours.tokens)!, out: { x: number; z: number }[] = [], { by, max } = s.stack ?? { by: [0, 0], max: 1 }
  while (out.length < n) { const p = freePlace(f, s.key, undefined, [...avoid, ...out]), q = toSeat(f.seat, p.x, p.z); for (let j = 0; j < max && out.length < n; j++) out.push(toTable(f.seat, q.x + j * by[0], q.z + j * by[1])) }
  return out
}
export const homeOf = (o: Ours, v: Pick<CardView, 'front'>) => o.home?.[v.front?.kind ?? ''] ?? o.home?.other
/** The next free place of a slot. When all are taken the card lies across them: rules may allow more than usual. */
export function freePlace(f: Mat, key: string, v?: CardView, avoid: { x: number; z: number }[] = []): { x: number; z: number; full: string | null } {
  const s = f.ours.slots.find(q => q.key === key)!, onto = v && stackTop(f, s, v); if (onto) return { ...toTable(f.seat, onto.x, onto.z), full: null }
  const taken = [...hosts(f).filter(h => h.id !== v?.id).map(h => local(f, h)), ...avoid.map(p => toSeat(f.seat, p.x, p.z))], all = places(s), free = all.find(p => !taken.some(t => covers(t, p)))
  if (!free && s.row) {
    const n = Math.max(0, inSlot(f, key).length + avoid.length - s.max), k = n % Math.max(1, s.max - 1)
    return { ...toTable(f.seat, s.at[0] + (k + 0.5) * (s.step?.[0] ?? 0), s.at[1] + 0.07 * (1 + Math.floor(n / Math.max(1, s.max - 1)))), full: `The row of ${s.label.toLowerCase()} is full. "Tidy up" makes room` }
  }
  const extra = Math.max(0, inSlot(f, key).length - s.max), last = all[extra % all.length], p = free ?? { x: last.x + (s.max === 1 ? 0.14 * (extra + 1) : 0.06), z: last.z + 0.28 * (s.max === 1 ? 0.5 * (extra + 1) : 1 + Math.floor(extra / all.length)) }
  return { ...toTable(f.seat, p.x, p.z), full: free ? null : `${s.label} is full already, so the card lies across` }
}
/** Where known cards go that are played face up together: each one as if those before it lay there already, equal ones on a stack. Null for a card without a place for its kind. */
export function homePlaces(f: Mat, cards: { id: string; front: CardFront | null }[], avoid: { x: number; z: number }[] = []): ({ card: CardView; full: string | null } | null)[] {
  let views = f.views.filter(v => !cards.some(c => c.id === v.id))
  return cards.map(({ id, front }) => {
    const card: CardView = { id, owner: f.me, holder: f.me, zone: TABLE, index: 0, faceUp: true, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, front, back: null }, key = front && homeOf(f.ours, card); if (!key) return null
    const now = { ...f, views }, { full, ...p } = freePlace(now, key, card, avoid.filter(a => slotOf(f, { ...card, ...a }) === key)), at = toSeat(f.seat, p.x, p.z), others = [...hosts(now), ...avoid].map(o => toSeat(f.seat, o.x, o.z))
    // Across a full place there is room for a few only; the next ones still must not hide each other.
    while (full && others.some(o => Math.abs(o.x - at.x) < 0.02 && Math.abs(o.z - at.z) < 0.02)) { at.x += 0.12; at.z += 0.05 }
    Object.assign(card, toTable(f.seat, at.x, at.z)); views = [...views, card]; return { card, full }
  })
}
/** The card on top at this place of the table, leaving out the one being dropped and what is attached to it. */
const topAt = (f: Field, id: string, x: number, z: number) => f.views.filter(v => v.zone === TABLE && v.id !== id && v.on !== id && Math.abs(v.x - x) < (v.turn % 2 ? CARD_H : CARD_W) / 2 && Math.abs(v.z - z) < (v.turn % 2 ? CARD_W : CARD_H) / 2).sort((a, b) => b.index - a.index)[0]
/** The nearest place beside one of the player's cards where a card covers nothing, neither cards nor piles: in the row of that card, or in another one if it is full. Null if there is none. */
function clearPlace(f: Field, v: CardView, host: CardView, at: { x: number; z: number }): { x: number; z: number } | null {
  const size = (q: CardView) => (q.turn % 2 ? { w: CARD_H, h: CARD_W } : { w: CARD_W, h: CARD_H }), { w, h } = size(v), slot = (p: { x: number; z: number }) => slotOf(f, { ...toTable(f.seat, p.x, p.z), zone: TABLE, holder: f.me })
  const piles = f.lines.room.zones.filter(z => !z.shared && z.key !== HAND).flatMap(z => Array.from({ length: z.grid ? z.grid.columns * z.grid.rows : 1 }, (_, i) => { const c = cell(z, i); return { x: z.x + c.x, z: z.z + c.z, w: CARD_W, h: CARD_H } }))
  const lying = [...f.views.filter(q => q.zone === TABLE && q.id !== v.id && q.on !== v.id).map(q => ({ ...local(f, q), ...size(q) })), ...piles]
  const free = (p: { x: number; z: number }) => Math.abs(p.x) <= (MAT_W - w) / 2 && lying.every(q => Math.abs(q.x - p.x) > (q.w + w) / 2 - 1e-6 || Math.abs(q.z - p.z) > (q.h + h) / 2 - 1e-6)
  // Many attached cards reach into the next row: there the pointer means that one.
  const rows = f.ours.slots.filter(s => s.row), s = rows.find(q => q.key === slot(at) && Math.abs(q.at[1] - at.z) < CARD_H * 0.3) ?? f.ours.slots.find(q => q.key === slotOf(f, host)), z = s?.row ? s.at[1] : local(f, host).z
  const next = lying.filter(q => Math.abs(q.z - z) < (q.h + h) / 2).flatMap(q => [-1, 1].map(k => ({ x: q.x + k * ((q.w + w) / 2 + 0.02), z }))).filter(p => [s?.key, null].includes(slot(p)))
  // Single places come before the mat beside them; in a row all are alike.
  const own = s ? places(s) : [], far = (p: { x: number; z: number }) => Math.hypot(p.x - at.x, p.z - at.z)
  for (const all of [...(s?.row ? [[...own, ...next]] : [own, next]), rows.filter(q => q !== s).flatMap(places)]) { const p = all.filter(free).sort((a, b) => far(a) - far(b))[0]; if (p) return toTable(f.seat, p.x, p.z) }
  return null
}
/** The nearest place on the whole table where a card, with what is attached to it, covers nothing: no card, no pile of anybody, and if there is room elsewhere no place that means something in the game.
 *  In a row of the player it lines up if it can. Null if the table is full. */
function clearSpot(f: Field, v: CardView, players: number[], p: { x: number; z: number }): { x: number; z: number } | null {
  type Box = { x: number; z: number; w: number; h: number }
  const size = (q: CardView) => (q.turn % 2 ? { w: CARD_H, h: CARD_W } : { w: CARD_W, h: CARD_H }), { zones } = f.lines.room, top = tableTop(players, zones), taken = seats(Math.max(...players) + 1).filter(s => players.includes(s.index))
  const each = (z: Zone) => Array.from({ length: z.grid ? z.grid.columns * z.grid.rows : 1 }, (_, i) => { const c = cell(z, i); return { x: z.x + c.x, z: z.z + c.z } }), card = (q: { x: number; z: number }): Box => ({ ...q, w: CARD_W, h: CARD_H })
  const lying: Box[] = [...f.views.filter(q => q.zone === TABLE && q.id !== v.id && q.on !== v.id).map(q => ({ x: q.x, z: q.z, ...size(q) })), ...zones.filter(z => z.key !== HAND).flatMap(z => each(z).flatMap(c => (z.shared ? [card({ x: top.mats + c.x, z: c.z })] : taken.map(s => card(toTable(s, c.x, c.z))))))]
  const kept = f.ours.slots.filter(s => s.position).flatMap(places).flatMap(c => taken.map(s => card(toTable(s, c.x, c.z))))
  // The card and what is attached to it, as one: how wide, and how far it reaches from the middle of the card.
  const all = [{ by: 0, ...size(v) }, ...f.views.filter(q => q.on === v.id).map(q => ({ by: q.z - v.z, ...size(q) }))], w = Math.max(...all.map(q => q.w)), up = Math.min(...all.map(q => q.by - q.h / 2)), down = Math.max(...all.map(q => q.by + q.h / 2))
  const half = CARD_H / 2, far = top.depth / 2 - half, [x0, x1, z0, z1] = [top.left + half, top.right - half, -far - Math.min(...all.map(q => q.by)), far - Math.max(...all.map(q => q.by))]
  const across = (q: Box, z: number) => z + down > q.z - q.h / 2 + 1e-6 && z + up < q.z + q.h / 2 - 1e-6, beside = (q: Box, x: number) => Math.abs(q.x - x) < (q.w + w) / 2 - 1e-6
  const find = (not: Box[]) => {
    let best: { x: number; z: number } | null = null, least = Infinity
    // The nearest place touches what is in the way, so only the lines along the cards need a look.
    for (const z of [p.z, ...not.flatMap(q => [q.z - q.h / 2 - down - 0.02, q.z + q.h / 2 - up + 0.02])]) {
      if (z < z0 || z > z1 || Math.abs(z - p.z) >= least) continue
      const there = not.filter(q => across(q, z))
      for (const x of [p.x, ...there.flatMap(q => [-1, 1].map(k => q.x + k * ((q.w + w) / 2 + 0.02)))]) { const d = Math.hypot(x - p.x, z - p.z); if (d < least && x >= x0 && x <= x1 && !there.some(q => beside(q, x))) { least = d; best = { x, z } } }
    }
    return best
  }
  const spot = find([...lying, ...kept]) ?? find(lying), row = spot && f.ours.slots.find(s => s.row && s.key === slotOf(f, { ...spot, zone: TABLE, holder: f.me })); if (!row) return spot
  const lined = toTable(f.seat, local(f, spot).x, row.at[1]); return lined.z >= z0 && lined.z <= z1 && !lying.some(q => across(q, lined.z) && beside(q, lined.x)) ? lined : spot
}
/** Where one card (and what is attached to it) goes when it is dropped by hand in a slot: the same places the buttons use, but the one next to
 *  the pointer. `players` are the seats that are taken. Null leaves it where it was dropped: outside the slots, for several cards, and on top of a card in a slot that is no row. */
export function dropPlace(f: Field, ids: string[], lead: string, p: { x: number; z: number }, players: number[]): { x: number; z: number } | null {
  const v = f.views.find(q => q.id === lead); if (!v || f.views.some(q => ids.includes(q.id) && q.id !== lead && q.on !== lead)) return null
  // On the part of an attached card that shows it would cover that card, or in line with the row the one it is attached to.
  const edge = topAt(f, lead, p.x, p.z)?.on, host = edge && f.views.find(h => h.id === edge), clear = host && ((host.holder === f.me && clearPlace(f, v, host, toSeat(f.seat, p.x, p.z))) || clearSpot(f, v, players, p)); if (clear) return clear
  const key = slotOf(f, { ...v, x: p.x, z: p.z, zone: TABLE, holder: f.me }), s = f.ours.slots.find(q => q.key === key); if (!s) return null
  const at = toSeat(f.seat, p.x, p.z), step = s.step?.[0] ?? 0, far = (q: { x: number; z: number }) => Math.hypot(q.x - at.x, q.z - at.z)
  const taken = hosts(f).filter(h => h.id !== lead).map(h => local(f, h)), all = places(s).sort((a, b) => far(a) - far(b)), free = all.find(q => !taken.some(t => covers(t, q)))
  // A card that mostly covers another one is meant to: it must not jump to the place beside it.
  const over = taken.some(t => covers(t, at) && Math.abs(t.x - at.x) < step / 3), place = free && (free === all[0] || (!over && far(free) < step)) ? free : null
  const onto = v.faceUp ? stackTop(f, s, v, v.turn, stack => stack.some(q => covers(q, at) && (!place || far(q) < far(place)))) : null
  const goal = onto ?? place; if (goal) return toTable(f.seat, goal.x, goal.z)
  if (!s.row) return null
  // The cards may lie anywhere along the row after "Tidy up": in line, and beside them if there is a gap close by.
  const wide = (q: CardView) => (q.turn % 2 ? CARD_H : CARD_W), row = inSlot(f, s.key).filter(h => h.id !== lead).map(h => ({ x: local(f, h).x, w: (wide(h) + wide(v)) / 2 })), hits = (x: number) => row.some(h => Math.abs(h.x - x) < h.w - 1e-6)
  const beside = row.flatMap(h => [h.x - h.w - step + CARD_W, h.x + h.w + step - CARD_W]).filter(x => Math.abs(x - at.x) < step * 2 / 3 && x >= s.at[0] - 1e-6 && x <= s.at[0] + (s.max - 1) * step + 1e-6 && !hits(x)).sort((a, b) => Math.abs(a - at.x) - Math.abs(b - at.x))[0]
  return toTable(f.seat, hits(at.x) ? beside ?? at.x : at.x, s.at[1])
}
/** Own cards that match the printed name or an extra host allowed by the server. */
export function matches(f: Field, v: CardView): CardView[] {
  const from = v.front?.from?.toLowerCase().split(' or '), extra = v.front?.extraHosts; return from ? hosts(f).filter(h => h.front && h.id !== v.id && (from.includes(plainName(h.front.name)) || extra?.includes(h.id))) : []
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
  if ('all' in play) return done([{ do: 'all', turn: play.all }])
  if ('stat' in play) { const i = room.stats.indexOf(play.stat); return i < 0 ? done([]) : done([{ do: 'stat', index: i, op: '+', n: play.by }]) }
  if ('tidy' in play) { const moves = tidy(f); return moves.length ? done([{ do: 'place', moves }]) : done([], 'There is nothing to tidy up') }
  if (!v) return done([])
  if ('look' in play) return done([{ do: 'browse', zone: v.zone }])
  if ('flip' in play) return done([{ do: 'flip', ids: [v.id] }])
  if ('tax' in play) return done([{ do: 'tax', ids: [v.id], by: play.tax }])
  if ('place' in play) {
    const key = play.place === 'home' ? homeOf(f.ours, v) : play.place; if (!key) return done([])
    // The same free places that cards from hidden piles get, so that nobody can guess the kind.
    const p = f.hidden && (play.place === 'home' || !f.ours.slots.find(s => s.key === key)?.position) ? { ...f.lines.spots(1)[0], full: null } : freePlace(f, key, play.down || play.tapped ? undefined : v)
    return done([{ do: 'place', moves: [{ id: v.id, x: p.x, z: p.z }], up: !play.down, ...(play.free ? { free: true } : {}) }, ...(play.tapped ? [{ do: 'turn' as const, ids: [v.id], turn: 1 }] : [])], ...(p.full ? [p.full] : []))
  }
  if ('to' in play) { const z = zoneKey(f, play.to); if (z) {
    // Equipment, for example, stays behind.
    const stay = f.views.filter(q => q.on === v.id && q.holder === f.me && f.ours.stays?.includes(q.front?.kind ?? '')), moves: { id: string; x: number; z: number }[] = []
    for (const q of stay) { const p = open(f, q) ? freePlace(f, homeOf(f.ours, q)!, undefined, moves) : f.lines.spots(1)[0]; moves.push({ id: q.id, x: p.x, z: p.z }) }
    return done([...(moves.length ? [{ do: 'place', moves } as const] : []), { do: 'pile', ids: [v.id], zone: z, at: play.at ?? 'top', all: true }])
  }
  return done([], `This game has no ${play.to}`) }
  if ('replace' in play) {
    const z = zoneKey(f, play.replace), old = zoneKey(f, play.old); if (!z || !old) return done([], `This game has no ${play.replace}`)
    const there = f.views.filter(q => q.zone === z).map(q => q.id); return done([{ do: 'pile', ids: [v.id], zone: z, at: 'top', ...(there.length ? { old } : {}) }])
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
  if ('use' in play) return done([{ do: 'ability', id: v.id }])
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
  const fits = (l: Button[] | undefined) => (l ?? []).filter(b => { if (b.tag && !v.front?.tags?.includes(b.tag)) return false; if (b.do && 'devolve' in b.do && !f.views.some(q => q.on === id && q.under)) return false; const s = b.in || b.not ? slotOf(f, v) : null; return (!b.in || b.in === s) && (!b.not || b.not !== s) }), always = o.table['*'] ?? []
  if (v.zone === HAND && v.holder === f.me) {
    const kind = [...o.hand[v.front?.kind ?? ''] ?? o.hand.other ?? [], ...o.hand['*'] ?? []], from = matches(f, v)
    // One button for each card it can go on.
    return kind.flatMap(b => (b.do && 'evolve' in b.do && b.do.evolve === 'match' ? from.map((h): Button => ({ label: `${b.label} ${h.front!.name.replace(/ \([^()]*\)$/, '')}${from.length > 1 ? ` (${o.slots.find(s => s.key === slotOf(f, h))?.label.toLowerCase() ?? 'table'})` : ''}`, do: { evolve: 'match' }, target: h.id } as Button & { target: string })) : [b]))
  }
  if (v.zone !== TABLE) return o.spread[room(f, v.zone)] ?? []
  if (v.holder !== f.me) return []
  return v.on ? fits(o.attached) : fits([...(v.front ? o.table[v.front.kind ?? ''] ?? o.table.other : o.table.hidden) ?? [], ...always])
}
/** The buttons for the pile a card lies on. None where each card has its own, and none for piles of other players. */
export function pileButtons(f: Field, id: string): Button[] {
  const v = f.views.find(q => q.id === id), { piles, spread } = f.ours; if (!v || v.zone === TABLE || v.zone === HAND || v.holder !== seatOf(v.zone, f.me)) return []
  const label = room(f, v.zone); return spread[label] ? [] : piles?.[label] ?? (v.zone === f.lines.room.deck ? DECK : piles?.['*'] ?? [LOOK])
}
const room = (f: Field, key: string) => f.lines.room.zones.find(z => z.key === key)?.label ?? ''
/** Runs all parts of a button. */
export function press(b: Button, f: Field, id: string | null): Done {
  const target = (b as { target?: string }).target; if (target && id) return done([{ do: 'evolve', id, on: target }])
  const all = [b.do ?? []].flat().map(p => perform(p, f, id)); return { steps: all.flatMap(d => d.steps), notes: all.flatMap(d => d.notes), pick: all.find(d => d.pick)?.pick }
}
/** Less than about half a card away from here. */
const close = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) < CARD_W * 0.55 && Math.abs(a.z - b.z) < CARD_H * 0.55
/** Of the cards put down at these places, the attached ones that stay where they are: they did not get half a card away from their host, or from their own place. Those of one host stay or come off together. */
export function staying(views: CardView[], moves: { id: string; x: number; z: number }[]): string[] {
  const by = new Map(views.map(v => [v.id, v])), groups = Map.groupBy(moves, m => by.get(m.id)?.on ?? null)
  return [...groups].flatMap(([on, all]) => { const host = on && !moves.some(m => m.id === on) && by.get(on); return host && (all.every(m => close(m, by.get(m.id)!)) || all.every(m => close(m, host))) ? all.map(m => m.id) : [] })
}
/** What happens when a card is dropped on one of the player's own, or for some kinds on anybody's: attaching or evolving, if it is that kind of card. No steps at all when it is
 *  attached there already: half a card away from its host and from its own place it comes off. Null when it is only put down. */
export function dropped(f: Field, id: string, x: number, z: number): Steps | null {
  const v = f.views.find(q => q.id === id), what = v?.front && f.ours.drop[v.front.kind ?? '']; if (!v || !(what || v.on) || f.views.some(q => q.on === id)) return null
  const all = what === 'evolve' ? matches(f, v) : what ? f.views.filter(h => h.zone === TABLE && !h.on && (h.holder === f.me || f.ours.across?.includes(v.front!.kind!)) && h.id !== id && f.ours.drop[h.front?.kind ?? ''] !== 'attach') : [], own = f.views.find(q => q.id === v.on); if (own && !all.includes(own)) all.push(own)
  const at = { x, z }, near = all.filter(h => close(h, at)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  const edge = f.ours.edges && topAt(f, id, x, z)?.on, host = all.find(h => h.id === edge) ?? near[0] ?? (close(v, at) ? own : undefined); if (!host) return null
  return host === own ? [] : [what === 'evolve' ? { do: 'evolve', id, on: host.id } : { do: 'attach', ids: [id], to: host.id }]
}
