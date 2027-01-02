import type { Guidance } from '../shared/platformMessages.ts'
import { randomInt, randomUUID } from 'node:crypto'
import { COLORS, counterName } from '../shared/commands.ts'
import { field } from './cardDb.ts'
import type { Action } from '../shared/lackey/plugininfo.ts'
import { allOnTable, clockwise, seats as allSeats, tableTop, toTable } from '../shared/layout.ts'
import type { ActionCue, ActionKind, Arrow, Asked, CardActionAvailability, Command, Point, Proposal, SeenCard, StateMessage, TableCard, TableInfo, TableView } from '../shared/messages.ts'
import { type Button, homeOf, homePlaces, kindOf, type Ours, slotOf } from '../shared/ours.ts'
import type { CardFront, CardView } from '../shared/types.ts'
import { typeOf, typesOf } from './themes.ts'
import { clean, Refused, withNames } from './mode.ts'
import { type FormatConfiguration, formatsOf, type OpeningTable, type TurnTable, type Whereabouts } from './rules/formats.ts'
import { Trace } from './rules/rulebook.ts'
import { type CardOption, type CardTable, type Carried, codeOf, type GameCode, type Setup, type SetupSubject } from './rules/code.ts'
import type { CardPlayed } from './rules/limits.ts'
import { type BetweenTurns, cameIntoPlay, type IntoPlay, type PhaseBegins, tableBooks, type TableBooks } from './rules/table.ts'
import { HAND, parsePlace, placeId, SHARED, seatOf, sharedName, TABLE, type Zone, type ZoneSet } from '../shared/zones.ts'
import { FALLBACK, type BattleAction, type BattleOutcome, type BattlePlace, battleKey, type Condition } from '../shared/battle.ts'
import type { ActionDraft, CardSnap, DraftOutcome, PileSnap } from './battle.ts'

/** A card as printed. Copied into the game, so an update of the plugin does not change a game that is going on. */
export interface Print { plugin: string; name: string; set: string; faces: string[]; fields: Record<string, string> }
export interface GameCard {
  id: string; print: number
  /** Whose card it is. It always goes back to the piles of this player. */
  owner: number
  /** Whose pile it is in, or who controls it on the table. */
  holder: number
  zone: string; up: boolean; x: number; z: number; turn: number
  counters: Record<string, number>; note: string; hover: boolean; still: boolean
  /** The turn in which it came into play or evolved. */
  since?: number
  /** Attached, but another card that was attached after it is the one that counts. */
  spent?: true
  /** With so much damage its player said that it is not beaten. */
  spared?: number
  /** The attack that did damage to it last: whose it was, the turn, and how much damage there was then. */
  struck?: { by: string; turn: number; damage: number; /** How much of it was from that attack. */ n?: number }
  /** The turn in which it was put on an earlier stage. */ grown?: number
  /** The turn in which a stage on it was taken off by a card. */ shrunk?: number
  /** The slot it was in after the last command, so that one notices when it comes from the bench to the front. */ was?: string | null
  /** The turns in which it came to the front, and in which damage on it was healed. */ rose?: number; healed?: number
  /** The turn in which its player attached it, and no text did. */ laid?: number
  /** Conditions, by their counter, that do more damage between turns than usual: how much. */ worse?: Record<string, number>
  /** What a condition that depends on turns does, as long as it is turned like this: how many coins end it, how much it hurts, and whether all tails beat it. */ deep?: { turn: number; coins?: number; hurt?: number; ko?: boolean }
  /** The card it is attached to. */
  on: string | null
  /** An earlier stage, or the other half of a card: it lies exactly under the card it is attached to. */
  under?: boolean
  /** Under the card by Transform: the card it has become, which is no earlier stage. */
  cover?: true
  /** Made during the game. Tokens are gone once they leave the table. */
  made: boolean
  /** What `tax` of our plugin counts. It stays with the card wherever that goes. */
  tax?: number
  /** Where it lay before its last move into the hand, in which turn, and whether that was the draw at the turn's start. */
  from?: { zone: string; up: boolean; turn: number; start?: true }
  /** Plugin-owned per-card metadata stored as plain JSON. */
  ext?: Record<string, unknown>
}
export interface SeatState { pool?: string[]; piles: Record<string, GameCard[]>; stats: number[]; list: { print: number; zone: string }[]; hidden: boolean; /** Gets no more turns, but stays at the table. */ out?: boolean; /** What `versus` of our plugin counts, by the seat it came from. */ damage?: Record<number, number> }

/** Named records for pending decisions, delayed effects and per-turn history kept on `GameData`. */
export interface CardMark {
  card: string
  /** It goes on with the next stage, and back with the one before. */
  evolves?: true
  /** It is on the card only while that stays a stage, so it ends when the card changes its stage. */
  stage?: true
  slot?: string | null
  /** Null for as long as it stays there. */
  turn: number | null
  effect: unknown
}
export interface StandingEffect { seat: number; by?: string; why: string; turn: number | null; effect: unknown }
export interface QueuedArrival { card: string; how: 'bench' | 'heeded' | 'landed' | 'evolve' | 'front' | 'back' | 'fed' | 'beaten'; /** What was attached, or whose attack it was. */ by?: string; /** Who was beaten, if not the card itself. */ victim?: string }
export interface PendingEndWait { at: 'phase'; phase: number; ending: boolean; seat: number }
export interface PendingNextWait { at: 'next'; seat: number }

/** Reward cards owed to a player by one Knock Out, taken one card at a time. */
interface RewardTask { id: number; taker: number | null; n: number; binned: 'discard' | 'lost' | null; others: number; won?: boolean }
/** A place in the Active spot to fill after the reward cards of a batch are taken. */
interface PromoteTask { id: number; seat: number; front: boolean; won?: boolean }
/** Plugin-owned flow state kept in `GameData.saved`: batched Knock Outs, Prize choices and the Tiebreaker Game. */
interface GameFlow {
  prizes?: RewardTask[]
  promote?: PromoteTask[]
  pick?: { seat: number; step: number; task: number }
  none?: { seat: number; others: number }[]
  took?: number[]
  explicit?: number[]
  tiebreak?: boolean
  justTie?: boolean
  ended?: boolean
  acted?: boolean
  judge?: boolean
  step?: number
  next?: number
}

export interface GameData {
  // ---- Match & table state (lifetime: whole game).
  prints: Print[]
  seats: Record<number, SeatState>
  shared: Record<string, GameCard[]>
  table: GameCard[]
  globals: number[]
  turn: TableInfo['turn']
  arrows: Arrow[]
  music?: TableInfo['music']
  /** What the code of this game kept with the table, as plain JSON. */
  saved?: Record<string, unknown>
  openingStep?: number
  /** Cards of a player set aside, out of play and out of the hand. */
  aside?: Record<number, GameCard[]>
  /** What players have done that they can do once in a game. */
  done?: string[]
  /** Attacks that are over, of all matches. */
  attacks?: number
  /** Reward cards discarded instead of taken, by the player who would have taken them. */
  binned?: Record<number, number>
  /** Cards of a player that were beaten, in the last turn in which that happened. */
  lost?: Record<number, { turn: number; cards: { print: number; attack?: true }[] }>
  /** The last turn each player had, for what asks about their last turn. */
  last?: Record<number, number>
  /** What players did in the last turns, for cards that ask. */
  noted?: { seat: number; turn: number; what: unknown }[]

  // ---- Pending decisions & interrupted flow (lifetime: until answered or canceled).
  /** Only while a game is set up with questions. */
  setup?: Setup
  /** Only while a card is carried out and waits for somebody. */
  effect?: Carried
  /** Where the turn was interrupted at its end, while a card waits for somebody. */
  endWait?: PendingEndWait | PendingNextWait
  /** A play that waits for other cards to answer before it happens. */
  waiting?: { seat: number; card: string; cmd: Command; counts: string[]; sent: number[] }
  /** Whoever has to choose another card for the place in front. */
  fallen?: number[]
  /** Seats whose front slot waits until the card that emptied it is done. */
  held?: number[]
  /** Who chooses the replacement for them, by the seat it is for, if not they themselves. */
  chooser?: Record<number, number>
  /** The turn goes on once nobody has a beaten card any more. */
  halted?: true
  /** Goes up with every answer about beaten cards. */
  falls?: number

  // ---- Continuous & delayed effects (lifetime: turn count or until card leaves).
  /** What lasts on a card in this place during one turn. Without a place it stays with the card when it moves. */
  marks?: CardMark[]
  /** What is true for a turn whichever cards there are. `by` is the card that said so. */
  standing?: StandingEffect[]
  /** A turn of the same player follows this one, without what lies between turns if `skipBetween`. */
  extraTurn?: { seat: number; skipBetween?: true }
  /** Players whose next turn ends right after they have drawn at its beginning. */
  endAfterDraw?: number[]
  /** Who draws no card at the beginning of their next turn. */
  skipDraw?: number[]

  // ---- Per-turn tracking (cleared in `forget()` at the start of each turn).
  /** What a limit counted this turn, and which card it went to. */
  went?: { on: string; what: string }[]
  /** What was played this turn, by the names of the limits. */
  played?: Record<string, number>
  /** The cards that were played this turn, by their prints. */
  sent?: number[]
  /** Who may play one card against the limits. */
  allow?: number
  /** Once-per-turn actions already used this turn. */
  used?: string[]
  /** Cards that came into play or triggered reactions while another card was carried out. */
  came?: QueuedArrival[]
  /** Who may attack a second time in this turn. */
  again?: number
  /** A card that was carried out said it does not count for the limits of the turn. */
  spared?: true
}

export interface Rules extends ZoneSet {
  version: 2
  stats: { label: string; initial: number }[]; globals: { label: string; initial: number }[]; phases: string[]; actions: Action[]; cardActions: Action[]; chat: string[]
  worth: Record<string, number>; peek: boolean; /** Cards may have their own backs. */ backs: boolean; ours: Ours | null
}
/** How `played` counts an attack. */
const ATTACK = 'attack'
export const emptyGame = (): GameData => ({ prints: [], seats: {}, shared: {}, table: [], globals: [], turn: { n: 1, phase: 0, seat: null }, arrows: [] })

/** One condition of a card, kept while it changes its stage. */
interface HeldCondition { name: string; turn?: number; counter?: string; count?: number; deep?: GameCard['deep']; worse?: number }
/** A card that an action changed, and the card or printed line that caused it, while one was carried out. */
export interface Cue { card: GameCard; kind: ActionKind; cause?: { /** The card that did it, while it is known. */ card?: GameCard; name: string; text: string; cost?: string; damage?: string } }
/** The cards a command names, and how they were before it. */
interface Before { old: { card: GameCard; was: GameCard }[]; table: Set<GameCard> }
/** What an action did, before it is told to anyone. */
export interface Outcome {
  statsChanged?: boolean
  /** `{0}` stands for the name of the player in seat 0. */
  log: { text: string; sound?: string; /** Who it is about, if not whoever acted. */ seat?: number; /** The cards it names, which everybody may know. */ cards?: Print[] }[]
  moved: { card: GameCard; from: Origin; order: number }[]
  shuffled?: string
  /** Only for the player who asked. */
  reply?: { peek: GameCard } | { browse: string; cards: GameCard[]; part: boolean }
  /** Also only for them: which rows were full. */
  notes?: string[]
  /** For one player, or for everybody. */
  shown?: { to: number | null; from: string; cards: GameCard[]; brief?: true }
  /** Cards everybody sees in passing, besides `shown`. */
  passing?: { by: number; from: string; cards: GameCard[] }[]
  /** Coins that were flipped by the game: 1 is heads. */
  coins?: { seat: number; text: string; values: number[] }[]
  /** What the Action Cam may show of it, in order. Never saved. */
  cues?: Cue[]
  /** The actions that were carried out to their end by this command, in order. Told to whoever may see them. */
  actions?: ActionDraft[]
}
/** A card as it is now, as plain data. */
export const snapOf = (c: GameCard): CardSnap => ({ id: c.id, print: c.print, holder: c.holder, zone: c.zone, x: c.x, z: c.z, turn: c.turn, up: c.up })
interface Origin { id: string; seat: number; zone: string; index: number; size: number }

/** Lets a card evolve at once. Nobody uses it, so it is told with the evolution. */
const ADAPTIVE = 'Adaptive Evolution'
const MOST_CARDS = 5000, SEATS = allSeats(10), PEEKS = 0.21
const many = (n: number) => (n === 1 ? 'a card' : `${n} cards`)
const clamp = (n: number, most: number) => Math.max(-most, Math.min(most, n))
const sum = (old: number, op: string, n: number) => clamp(Math.trunc(op === '=' ? n : op === '+' ? old + n : op === '-' ? old - n : old * n), 999_999)
const seatName = (n: number) => `\u0001${n}\u0001`
/** Whether two origins of an outcome are the same pile or card. */
const samePlace = (a: PileSnap | CardSnap | undefined, b: PileSnap | CardSnap | undefined) =>
  !a || !b ? !a && !b : 'id' in a && 'id' in b ? a.id === b.id : !('id' in a) && !('id' in b) && a.seat === b.seat && a.zone === b.zone
/** Condition keys declared in a plugin's `texts` block (excluding slot and damage keys). */
const conditionKeys = (x: Record<string, string | number>): Condition[] =>
  Object.keys(x).filter(k => k !== 'slot' && k !== 'active' && k !== 'bench' && k !== 'damage') as Condition[]
export { clean, Refused, withNames }
/** What a question to a player looks like in here, with the cards themselves. */
/** A way to play a card from the hand: the button that says it, or the command for the card with the id it is given. A place the button of the plugin finds itself. */
interface Way { label: string; button?: Button; /** The slot it goes to, if that is one that can be full. */ slot?: string; make(id: string): Command }
/** A card that a card can be attached or evolved onto, with the name it is shown by. */
interface Host { card: GameCard; label: string }
export type AskedCards = Omit<Asked, 'question'> & { question: (Omit<NonNullable<Asked['question']>, 'cards'> & { cards?: { card: GameCard; ok: boolean; on?: string }[] }) | null }

/** The whole game. Nothing in here knows about connections; everything that leaves goes through `view` and `moves`. */
export class Game {
  readonly rules: Rules
  data: GameData
  /** Why things happened by themselves. It knows hidden cards. */
  readonly trace = new Trace()
  private books: TableBooks
  /** What only the game itself knows. */
  private code: GameCode | undefined
  /** For the tests: whether a coin shows heads. */
  coin = () => randomInt(2) === 1
  /** For the tests: roll a die with the given number of sides, returning 1..sides. */
  die: (sides: number) => number = sides => randomInt(sides) + 1
  /** For the tests: how a pile is shuffled. */
  shuffle = (l: GameCard[]) => { for (let i = l.length - 1; i > 0; i--) { const j = randomInt(i + 1); [l[i], l[j]] = [l[j], l[i]] } }
  /** A card that is drawn by the phase that begins a turn, so that texts can tell it from other draws. */
  private drawingStart = false
  /** What the cards with a name evolve from, as printed on them. Whoever makes the game knows all cards. */
  before: (name: string) => string[] = () => []
  /** Whether some card evolves from a card with this name, in small letters. Until the cards are known, every name may evolve, so that nothing is blocked. */
  evolves: (name: string) => boolean = () => true
  constructor(rules: Rules, data: GameData = emptyGame()) {
    this.rules = rules; this.data = data; this.books = tableBooks(rules); this.code = codeOf(rules.ours?.extends)
    for (const z of rules.zones) if (z.shared) data.shared[z.key] ??= []
    for (const s of Object.values(data.seats)) { s.damage ??= {}; for (const r of rules.stats.slice(s.stats.length)) s.stats.push(r.initial) }
    if (data.globals.length !== rules.globals.length) data.globals = rules.globals.map(g => g.initial)
    if (data.setup && (!rules.ours?.setup || !this.code?.setup || Object.entries(data.setup.seats).some(([s, q]) => !data.seats[Number(s)] || !this.code!.setup!.has(q.at)))) delete data.setup
    if (data.effect && (!rules.ours?.texts || !this.code?.cards)) delete data.effect
    this.keepOn()
  }

  private zone(key: string): Zone { const z = this.rules.zones.find(q => q.key === key); if (!z) throw new Refused('There is no such zone'); return z }
  private seat(n: number): SeatState { const s = this.data.seats[n]; if (!s) throw new Refused('You are not at the table'); return s }
  get seats() { return Object.keys(this.data.seats).map(Number) }
  /** Goes back to a saved game. Players who have come since start empty, and the cards of those who left are taken away. */
  replace(data: GameData, seats: number[]) {
    this.data = new Game(this.rules, data).data
    for (const s of this.seats) if (!seats.includes(s)) this.leave(s)
    for (const s of seats) if (!this.data.seats[s]) this.sit(s)
  }
  sit(seat: number) {
    this.data.seats[seat] = { piles: Object.fromEntries(this.rules.zones.filter(z => !z.shared).map(z => [z.key, []])), stats: this.rules.stats.map(s => s.initial), list: [], hidden: false, damage: {} }
  }
  leave(seat: number) {
    const config = this.configuration
    if (config?.seats?.includes(seat) && (config.opening || (config.turns && !this.data.seats[seat]?.out))) {
      this.releaseStack()
      delete config.opening
      delete config.turns
      delete config.guideTurns
    }
    this.endEffect(); this.remove(seat); delete this.data.seats[seat]; if (this.data.aside) delete this.data.aside[seat]; for (const s of Object.values(this.data.seats)) delete s.damage?.[seat]
    // Cards of others that this player held go back to their owners.
    const back = this.data.table.filter(c => c.holder === seat); for (const c of back) c.holder = c.owner; for (const c of back) this.arrange(c)
    if (this.data.turn.seat === seat) this.data.turn.seat = null
    if (this.data.setup?.seats[seat]) delete this.data.setup
    this.data.arrows = this.data.arrows.filter(a => a.seat !== seat); this.tidy(); this.keepOn()
  }
  /** Takes every card of a player out of the game, wherever it is. */
  private remove(owner: number) {
    const rest = (l: GameCard[]) => l.filter(c => c.owner !== owner)
    this.data.table = rest(this.data.table); this.data.shared = Object.fromEntries(Object.entries(this.data.shared).map(([k, l]) => [k, rest(l)]))
    for (const s of Object.values(this.data.seats)) for (const k in s.piles) s.piles[k] = rest(s.piles[k])
    if (this.data.aside) { for (const k in this.data.aside) this.data.aside[Number(k)] = rest(this.data.aside[Number(k)]); for (const k in this.data.aside) if (!this.data.aside[Number(k)].length) delete this.data.aside[Number(k)] }
    this.loose()
  }
  private pile(seat: number, zone: string): GameCard[] { return seat === SHARED ? this.data.shared[zone] : this.seat(seat).piles[zone] }
  /** Every pile there is: whose, which zone, and the cards. */
  private piles(): [number, Zone, GameCard[]][] {
    return this.rules.zones.flatMap((z): [number, Zone, GameCard[]][] => (z.shared ? [[SHARED, z, this.data.shared[z.key]]] : this.seats.map(s => [s, z, this.data.seats[s].piles[z.key]])))
  }
  cards(): GameCard[] { return [...this.data.table, ...(this.configuration?.turns?.stack ?? []).flatMap(item => item.card ? [item.card] : []), ...this.piles().flatMap(p => p[2]), ...Object.values(this.data.aside ?? {}).flat()] }

  // ---- What each player may see. `viewer` is null for spectators.
  private seesZone = (viewer: number | null, seat: number, zone: Zone) => (zone.others || (zone.owner && viewer !== null && (seat === SHARED || viewer === seat)))
    && !(viewer === seat && !zone.owner)
  private isPublic = (z: Zone) => z.owner && z.others
  sees(viewer: number | null, c: GameCard): boolean {
    if (c.zone !== TABLE) return c.up || this.seesZone(viewer, c.holder, this.zone(c.zone))
    return c.up && (!this.data.seats[c.holder]?.hidden || viewer === c.holder)
  }
  /** Everyone sees this card right now. */
  private open(c: GameCard) { return c.zone === TABLE ? this.sees(null, c) : this.isPublic(this.zone(c.zone)) }

  /** Piles that our plugin adds for cards in play, such as a stadium. */
  private inPlay = (z: Zone) => z.shared && this.isPublic(z) && !!this.rules.ours?.shared.some(s => z.key === `*${s.label}`)
  /** Every card that lies face up in play, by its name. */
  faceUp(): Map<string, GameCard> { return new Map([...this.data.table.filter(c => c.up), ...this.piles().flatMap(([, z, l]) => (this.inPlay(z) ? l : []))].map(c => [c.id, c])) }

  /** `front` is told which cards lie face up in play. */
  view(viewer: number | null, front: (p: Print, inPlay: boolean) => CardFront, back: (p: Print) => string | null = () => null): TableView {
    const zones: TableView['zones'] = {}
    for (const [seat, z, pile] of this.piles()) {
      const face = (c: GameCard) => {
        const f = front(this.data.prints[c.print], this.inPlay(z)), match = this.code?.cards?.extraHost
        if (!match || !f.from || z.key !== HAND || viewer !== seat) return f
        const t = this.desk({ log: [], moved: [] })
        const extraHosts = this.mons(seat).filter(m => this.open(m.card) && match(m.card, c, t)).map(m => m.card.id)
        return extraHosts.length ? { ...f, extraHosts } : f
      }
      const seen = (c: GameCard): SeenCard => ({ id: c.id, front: face(c), ...(z.shared ? { owner: c.owner } : {}), ...(c.tax === undefined ? {} : { tax: c.tax }) })
      const secret = pile.some(c => c.ext?.hidden && !c.up)
      zones[`${seat}/${z.key}`] = this.seesZone(viewer, seat, z) && !secret ? pile.map(seen) : pile.some(c => c.up) ? pile.map(c => (c.up ? seen(c) : null)) : pile.length
    }
    const table = this.data.table.map((c): TableCard => {
      const up = this.sees(viewer, c), print = this.data.prints[c.print], own = !up && this.rules.backs && print.faces.length > 1 ? back(print) : null
      return {
        id: c.id, owner: c.owner, holder: c.holder, up, x: c.x, z: c.z, turn: c.turn, front: up ? this.fresh(c, front(print, true)) : null,
        ...(Object.keys(c.counters).length ? { counters: { ...c.counters } } : {}), ...(c.note ? { note: c.note } : {}), ...(c.hover ? { hover: true } : {}), ...(c.still ? { still: true } : {}), ...(c.on ? { on: c.on } : {}), ...(c.under ? { under: true } : {}), ...(up && this.isToken(c) ? { token: true } : {}), ...(own ? { back: own } : {}), ...(up && c.tax !== undefined ? { tax: c.tax } : {}),
      }
    })
    return { zones, table }
  }
  /** The front of a card in play, with what it can take now. */
  private fresh(c: GameCard, f: CardFront): CardFront { const n = this.changed(c); return n === null ? f : { ...f, limit: n, ...(f.vitals ? { vitals: { ...f.vitals, health: String(n) } } : {}) } }
  /** The table cards any spectator can see, without consulting their piles or private views. */
  publicMusicCards(front: (p: Print, inPlay: boolean) => CardFront): TableCard[] {
    return this.data.table.filter(c => this.sees(null, c)).map(c => ({
      id: c.id, owner: c.owner, holder: c.holder, up: true, x: c.x, z: c.z, turn: c.turn,
      front: this.fresh(c, front(this.data.prints[c.print], true)), counters: { ...c.counters },
      ...(c.on && { on: c.on }),
    }))
  }
  /** The types of what each player has in play and shows. */
  private types(): Record<number, string[]> | undefined {
    const { themes } = this.rules.ours ?? {}, print = (m: { card: GameCard }) => this.data.prints[m.card.print]; if (!themes) return
    return Object.fromEntries((this.data.setup ? [] : this.seats).flatMap(s => { const all = this.mons(s).filter(m => this.open(m.card)), front = all.find(m => m.active); return all.length ? [[s, typesOf(themes, front && print(front), all.filter(m => m !== front).map(print))]] : [] }))
  }
  private get configuration() {
    const rules = formatsOf(this.rules.ours?.extends)
    return rules ? this.data.saved?.[rules.plugin] as FormatConfiguration | undefined : undefined
  }
  get openingActive() { return !!this.configuration?.opening }
  get guidanceActive() {
    const c = this.configuration
    return !!c?.opening || (!!c?.turns && c.turns.winner === undefined)
  }
  /** Preserve unresolved cards when moving from guided play to the manual tabletop. */
  private releaseStack() {
    const stack = this.configuration?.turns?.stack
    if (!stack) return
    const key = formatsOf(this.rules.ours?.extends)?.turns?.manualStackSlot
    const at = this.rules.ours?.slots.find(slot => slot.key === key)?.at ?? [0, 0]
    let i = 0
    for (const item of stack) {
      const card = item.card
      if (!card) continue
      card.zone = TABLE
      card.holder = item.controller
      this.put([card], [toTable(SEATS[card.holder], at[0] + i++ * 0.12, at[1])])
      this.data.table.push(card)
    }
    stack.length = 0
  }
  private exileZone() {
    const key = formatsOf(this.rules.ours?.extends)?.turns?.exileZone
    return (key && this.rules.zones.find(z => !z.shared && z.key === key)?.key)
      ?? this.rules.zones.find(z => !z.shared && /exil/i.test(z.label))?.key
  }
  private commandZone() { return this.rules.zones.find(z => !z.shared && /^command/i.test(z.label))?.key }
  private turnTable(o: Outcome): TurnTable {
    const statIndex = (label: string) => {
      const index = this.rules.stats.findIndex(s => s.label === label)
      if (index < 0) throw new Refused(`Missing counter: ${label}`)
      return index
    }
    const detachSpecial = (card: GameCard) => {
      if (card.zone === 'stack') {
        const stack = this.configuration?.turns?.stack
        const i = stack?.findIndex(item => item.card === card) ?? -1
        if (i >= 0) stack!.splice(i, 1)
      } else if (card.zone === 'aside') {
        const aside = this.data.aside?.[card.owner]
        if (aside?.includes(card)) aside.splice(aside.indexOf(card), 1)
        if (aside && !aside.length) delete this.data.aside![card.owner]
      }
      Object.assign(card, { id: randomUUID(), holder: card.owner, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, under: false, up: false })
      delete card.cover; delete card.since; delete card.spared; delete card.struck; delete card.was; delete card.rose; delete card.healed; delete card.grown; delete card.shrunk; delete card.worse; delete card.deep; delete card.from
    }
    const bump = (card: GameCard) => { card.ext = { ...card.ext, gen: (typeof card.ext?.gen === 'number' ? card.ext.gen : 0) + 1 } }
    return {
      trace: this.trace, name: seatName, say: (seat, text) => o.log.push({ seat, text }),
      hand: seat => this.pile(seat, HAND),
      print: card => this.data.prints[card.print],
      field: seat => this.data.table.filter(c => c.holder === seat && c.up && !c.on),
      tableCards: () => this.data.table,
      playPermanent: card => {
        this.move([card], TABLE, (l, cards) => l.push(...cards), o, () => card.holder)
        delete card.from
        card.id = randomUUID()
        bump(card)
        card.up = true
        this.put([card], this.homes(card.holder, [card], true, [], o))
      },
      hasStat: label => this.rules.stats.some(s => s.label === label),
      stat: (seat, label) => this.seat(seat).stats[statIndex(label)],
      adjustStat: (seat, label, delta) => {
        const index = statIndex(label)
        o.statsChanged = true
        return this.seat(seat).stats[index] += delta
      },
      bury: cards => {
        const zone = this.rules.discard!, rest: GameCard[] = []
        for (const card of cards) {
          bump(card)
          if (card.zone === 'stack' || card.zone === 'aside') {
            detachSpecial(card)
            card.zone = zone
            this.pile(card.owner, zone).push(card)
          } else rest.push(card)
        }
        if (rest.length) this.move(rest, zone, (pile, chosen) => pile.push(...chosen), o, card => card.owner)
      },
      exile: cards => {
        const zone = this.exileZone()
        const stack = this.configuration?.turns?.stack
        const aside = (card: GameCard) => {
          Object.assign(card, { zone: 'aside', holder: card.owner, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, under: false, up: false })
          delete card.cover; delete card.since; delete card.spared; delete card.struck; delete card.was; delete card.rose; delete card.healed; delete card.grown; delete card.shrunk; delete card.worse; delete card.deep; delete card.from
          ;(this.data.aside ??= {})[card.owner] = [...(this.data.aside?.[card.owner] ?? []), card]
        }
        const fromTable: GameCard[] = []
        for (const card of cards) {
          bump(card)
          if (card.zone === 'stack') {
            const idx = stack?.findIndex(item => item.card === card) ?? -1
            if (idx >= 0) stack!.splice(idx, 1)
            card.id = randomUUID()
            card.holder = card.owner
            card.up = false
            if (zone) {
              card.zone = zone
              this.pile(card.owner, zone).push(card)
            } else aside(card)
          } else fromTable.push(card)
        }
        if (fromTable.length) {
          if (zone) this.move(fromTable, zone, (pile, chosen) => pile.push(...chosen), o, c => c.owner)
          else {
            for (const card of fromTable) {
              const l = this.list(card)
              const i = l.indexOf(card)
              if (i >= 0) l.splice(i, 1)
              if (!this.isToken(card)) aside(card)
            }
            this.loose()
          }
        }
      },
      removeOwned: owner => {
        this.remove(owner)
        const stack = this.configuration?.turns?.stack
        if (stack) for (let i = stack.length - 1; i >= 0; i--) if (stack[i].card?.owner === owner) stack.splice(i, 1)
      },
      setController: (card, seat) => {
        if (card.holder === seat) return
        card.holder = seat
        if (card.zone === TABLE) this.put([card], this.homes(seat, [card], true, [], o))
      },
      out: seat => {
        this.seat(seat).out = true
        if (this.data.turn.seat === seat) this.data.turn.seat = null
      },
      tap: card => { card.turn = 1 },
      cast: card => {
        const from = card.zone === HAND || card.zone === this.commandZone() ? this.pile(card.holder, card.zone) : []
        const index = from.indexOf(card)
        if (index < 0) throw new Refused('That card is no longer available to cast')
        from.splice(index, 1)
        delete card.from
        Object.assign(card, { id: randomUUID(), zone: 'stack', up: true })
        bump(card)
        const turns = this.configuration!.turns!
        ;(turns.stack ??= []).push({ id: card.id, controller: card.holder, owner: card.owner, card })
      },
      locate: designatedId => {
        const exile = this.exileZone(), where = (zone: string): Whereabouts => zone === TABLE ? 'battlefield' : zone === 'stack' ? 'stack'
          : zone === HAND ? 'hand' : zone === this.rules.deck ? 'library' : zone === this.rules.discard ? 'graveyard'
          : zone === exile || zone === 'aside' ? 'exile' : zone === this.commandZone() ? 'command' : 'other'
        const card = this.cards().find(c => c.ext?.designated === designatedId)
        return card && { card, where: where(card.zone) }
      },
      toCommand: card => {
        const zone = this.commandZone()
        if (!zone) throw new Refused('There is no command zone')
        bump(card)
        if (card.zone === 'aside' || card.zone === 'stack') {
          detachSpecial(card)
          card.zone = zone
          this.pile(card.owner, zone).push(card)
        } else {
          this.move([card], zone, (pile, chosen) => pile.push(...chosen), o, c => c.owner)
          card.id = randomUUID()
        }
        card.up = true
      },
      toHand: card => {
        bump(card)
        if (card.zone === 'aside' || card.zone === 'stack') {
          detachSpecial(card)
          card.zone = HAND
          this.pile(card.owner, HAND).push(card)
        } else this.move([card], HAND, (pile, chosen) => pile.push(...chosen), o, c => c.owner)
      },
      toLibrary: (card, at) => {
        const deck = this.rules.deck
        bump(card)
        if (card.zone === 'aside' || card.zone === 'stack') {
          detachSpecial(card)
          card.zone = deck
          const pile = this.pile(card.owner, deck)
          if (at === 'bottom') pile.unshift(card)
          else pile.push(card)
        } else {
          this.move([card], deck, (pile, chosen) => {
            if (at === 'bottom') pile.unshift(...chosen)
            else pile.push(...chosen)
          }, o, c => c.owner)
        }
        if (at === 'shuffle') {
          this.mix(card.owner, deck)
          o.shuffled = `${card.owner}/${deck}`
        }
      },
      toBattlefield: (card, controller) => {
        const holder = controller ?? card.owner
        bump(card)
        if (card.zone === 'aside' || card.zone === 'stack') {
          detachSpecial(card)
          card.zone = TABLE
          card.holder = holder
          card.up = true
          this.data.table.push(card)
        } else {
          this.move([card], TABLE, (pile, chosen) => pile.push(...chosen), o, () => holder)
          card.id = randomUUID()
          card.holder = holder
          card.up = true
        }
        this.put([card], this.homes(holder, [card], true, [], o))
      },
      commandCards: seat => {
        const zone = this.commandZone()
        return zone ? this.pile(seat, zone) : []
      },
      setCommandFaceUp: (card, up, position) => {
        const zone = this.commandZone()
        if (!zone) throw new Refused('There is no command zone')
        const pile = this.pile(card.owner, zone)
        const idx = pile.indexOf(card)
        if (idx < 0) return
        card.up = up
        if (!up) {
          card.ext = { ...card.ext, hidden: true }
          card.id = randomUUID()
          bump(card)
        }
        if (position === 'top' || position === 'bottom') {
          pile.splice(idx, 1)
          if (position === 'bottom') pile.unshift(card)
          else pile.push(card)
        }
      },
      rollDie: sides => this.die(sides),
      resolve: permanent => {
        const item = this.configuration!.turns!.stack!.pop()!
        const card = item.card
        if (!card) return
        card.id = randomUUID()
        bump(card)
        if (permanent) {
          card.zone = TABLE
          card.holder = item.controller
          this.put([card], this.homes(card.holder, [card], true, [], o))
          this.data.table.push(card)
        } else {
          card.zone = this.rules.discard!
          card.holder = card.owner
          card.up = false
          this.pile(card.owner, card.zone).push(card)
        }
      },
      phase: (seat, n, phase, label) => {
        const newTurn = this.data.turn.n !== n || (seat !== null && this.data.turn.seat !== seat)
        if (newTurn) {
          this.forget()
          if (seat !== null) o.log.push({ seat, text: `begins turn ${n}`, sound: 'turn' })
        }
        this.data.turn = { seat, n, phase }
        o.log.push(seat === null ? { text: `— ${label}` } : { seat, text: `: ${label}` })
      },
      untap: seat => this.also(o, seat, { do: 'all', turn: 0 }),
      draw: seat => {
        if (!this.pile(seat, this.rules.deck).length) return false
        this.drawingStart = true
        try { this.also(o, seat, { do: 'draw', n: 1 }) } finally { this.drawingStart = false }
        return true
      },
      discard: (seat, ids) => {
        const cards = ids.map(id => this.pile(seat, HAND).find(c => c.id === id)!)
        this.move(cards, this.rules.discard!, (pile, chosen) => pile.push(...chosen), o, () => seat)
        o.log.push({ seat, text: `discards ${this.names(cards)}` })
      },
      finish: (losers, winner, winners) => {
        for (const seat of losers) this.seat(seat).out = true
        if (winners && winners.length > 1) {
          this.victory(winner!)
          o.log.push({ text: `— ${winners.map(seatName).join(' and ')} win the game` })
        } else if (winner === null) o.log.push({ text: '— The game is a draw.' })
        else {
          this.victory(winner)
          o.log.push({ seat: winner, text: 'wins the game' })
        }
      },
    }
  }
  private openingTable(o: Outcome): OpeningTable {
    const deck = this.rules.deck, hand = (seat: number) => this.pile(seat, HAND)
    return {
      trace: this.trace, name: seatName, say: (seat, text) => o.log.push({ seat, text }),
      size: seat => this.pile(seat, deck).length, hand,
      deal: (seat, n) => {
        if (hand(seat).length) {
          this.move([...hand(seat)], deck, (l, cards) => l.push(...cards), o, () => seat)
          this.mix(seat, deck)
          o.shuffled = `*/${deck}`
        }
        const top = this.pile(seat, deck).slice(-n).reverse()
        this.move(top, HAND, (l, cards) => l.push(...cards), o, () => seat)
        // Redraws must not animate a hidden card back to its new position.
        o.moved = []
      },
      bottom: (seat, ids) => {
        const cards = ids.map(id => hand(seat).find(c => c.id === id)!)
        this.move(cards, deck, (l, chosen) => l.unshift(...chosen), o, () => seat)
        o.moved = []
      },
      start: seat => this.startTurn(o, seat),
      designate: seat => {
        const zone = this.commandZone(), cards = zone ? this.pile(seat, zone) : []
        return cards.map((card, i) => {
          card.up = true
          const id = `${seat}:${i}`
          card.ext = { ...card.ext, designated: id }
          return { id, owner: seat, name: this.data.prints[card.print].name }
        })
      },
      hideCommand: seat => {
        const zone = this.commandZone()
        if (!zone) return
        for (const card of this.pile(seat, zone)) {
          card.up = false
          card.ext = { ...card.ext, hidden: true }
        }
      },
    }
  }
  private resetStats(seat: number, player: SeatState) {
    const initial = this.configuration?.initialStats
    const perSeat = this.configuration?.seatStats?.[seat]
    player.stats = this.rules.stats.map(q => perSeat?.[q.label] ?? initial?.[q.label] ?? q.initial)
    player.damage = {}
  }
  private guideInfo() {
    const state = this.configuration?.turns
    if (!state) return {}
    const { label, priority, passes, winner } = state
    const stack = (state.stack ?? []).map(item => ({
      id: item.id,
      name: item.card ? this.data.prints[item.card.print].name : item.name ?? 'Ability',
      controller: item.controller,
      owner: item.owner,
      ...(item.card ? {} : { ability: true as const }),
    }))
    const details = state.board?.length ? [...state.details ?? [], ...state.board] : state.details
    return { guide: { label, priority, passes, winner, details, mana: state.mana ?? {}, stack } }
  }
  info(): TableInfo { const types = this.types(); return { ...this.guideInfo(), ...(this.configuration && { format: this.configuration.format }), ...(types ? { types } : {}), ...(this.data.music && { music: { ...this.data.music } }), turn: this.data.turn, globals: this.data.globals, arrows: this.data.arrows, hidden: this.seats.filter(s => this.data.seats[s].hidden), out: this.seats.filter(s => this.data.seats[s].out), attacks: (this.data.attacks ?? 0) + (this.data.effect?.attacked ? 1 : 0), ...(this.data.effect?.attacked ? { attacking: true as const } : {}) } }
  private victory(seat: number) {
    if (this.data.music) this.data.music.winner = seat
  }
  /** State the game keeps for its plugin, under the plugin's name in `saved`. */
  private flowOf(create = false): GameFlow | undefined {
    const key = this.rules.ours?.extends; if (!key) return
    if (formatsOf(key)) return
    const old = this.data.saved?.[key] as GameFlow | undefined
    if (old || !create) return old
    const made: GameFlow = { prizes: [], promote: [] }
    ;(this.data.saved ??= {})[key] = made
    return made
  }
  /** Forgets the plugin flow when nothing is left of it. */
  private pruneFlow() {
    const key = this.rules.ours?.extends, f = this.flowOf(); if (!key || !f) return
    const busy = (f.prizes?.length ?? 0) + (f.promote?.length ?? 0) + (f.took?.length ?? 0) + (f.explicit?.length ?? 0) + (f.none?.length ?? 0)
      + (f.pick ? 1 : 0) + (f.tiebreak ? 1 : 0) + (f.justTie ? 1 : 0) + (f.judge ? 1 : 0) + (f.ended ? 1 : 0) + (f.acted ? 1 : 0)
    if (!busy) {
      if (this.data.saved) { delete this.data.saved[key]; if (!Object.keys(this.data.saved).length) delete this.data.saved }
    }
  }
  private markJudge(acted = false) { const f = this.flowOf(true); if (f) { f.judge = true; if (acted) f.acted = true } }
  private markExplicit(seat: number) {
    const f = this.flowOf(true); if (!f) return
    f.explicit = [...new Set([...(f.explicit ?? []), seat])]; f.judge = true; f.acted = true
  }
  private markTook(seat: number) {
    const f = this.flowOf(true); if (!f) return
    f.took = [...new Set([...(f.took ?? []), seat])]; f.judge = true; f.acted = true
  }
  /** The seats in the order of turns, beginning with the player whose turn comes next. */
  private around(list: number[]): number[] {
    const ring = clockwise(this.seats), start = this.data.turn.seat === null ? null : this.nextSeat(this.data.turn.seat, 1)
    if (start === null) return list
    const at = ring.indexOf(start), order = [...ring.slice(at), ...ring.slice(0, at)], rank = (s: number) => { const i = order.indexOf(s); return i < 0 ? order.length : i }
    return [...list].sort((a, b) => rank(a) - rank(b))
  }
  /** Whether a game outcome has already been reached. */
  private decided() { return !!this.flowOf()?.ended }
  private flowBusy() { const f = this.flowOf(); return !!f && ((f.prizes?.length ?? 0) > 0 || (f.promote?.length ?? 0) > 0) }
  /** Takes all reward cards owed for a batch, one at a time, and then promotes replacements in turn order. */
  private settleKOs(o: Outcome) {
    const f = this.flowOf(); if (!f || this.data.effect || this.beaten().length || f.pick) return
    if (f.prizes?.length) {
      const order = this.around(this.seats), rank = (s: number | null) => { const i = s === null ? -1 : order.indexOf(s); return i < 0 ? order.length : i }
      f.prizes.sort((a, b) => rank(a.taker) - rank(b.taker))
    }
    while (f.prizes?.length) {
      const task = f.prizes[0]
      if (!this.runRewards(o, task)) return
      f.prizes.shift()
    }
    if (f.promote?.length) {
      const tasks = this.around(f.promote.map(t => t.seat)).flatMap(s => f.promote!.filter(t => t.seat === s))
      const seen = new Set<number>(), groups: { seat: number; front: boolean; won: boolean }[] = []
      for (const t of tasks) {
        if (seen.has(t.seat)) continue
        seen.add(t.seat)
        const same = f.promote!.filter(q => q.seat === t.seat)
        groups.push({ seat: t.seat, front: same.some(q => q.front), won: same.some(q => q.won) })
      }
      f.promote = []
      for (const g of groups) this.succeed(o, g.seat, g.won, g.front)
    }
  }
  /** Awards the reward cards of one Knock Out one card at a time; false while a choice of a known card waits. */
  private runRewards(o: Outcome, task: RewardTask): boolean {
    const f = this.flowOf()!, zone = this.prizeZone, { prize } = this.code!.words
    if (!task.n) return true
    if (!zone || task.taker === null || !this.data.seats[task.taker].piles[zone].length) {
      if (task.others) o.log.push({ text: `: ${task.taker === null ? 'somebody' : seatName(task.taker)} may take ${prize.some(task.n)}` })
      return true
    }
    const pile = () => zone ? this.data.seats[task.taker!].piles[zone] : []
    while (task.n > 0 && pile().length) {
      if (pile().some(c => c.up)) {
        const step = 1_500_000 + ((f.step = ((f.step ?? 0) + 1) % 500_000))
        f.pick = { seat: task.taker, step, task: task.id }
        return false
      }
      this.takeReward(o, task, pile()[pile().length - 1])
    }
    return true
  }
  /** Moves one reward card into the hand (or its destination), logging the last Prize and marking the win condition. */
  private takeReward(o: Outcome, task: RewardTask, card: GameCard) {
    const f = this.flowOf()!, zone = this.prizeZone!, taker = task.taker!, { prize } = this.code!.words
    const to = task.binned === 'discard' ? (this.rules.discard ?? this.rules.deck) : task.binned === 'lost' ? (this.rules.zones.find(z => z.label === this.code?.cards?.lost)?.key ?? this.rules.discard ?? this.rules.deck) : HAND
    this.also(o, taker, { do: 'pile', ids: [card.id], zone: to, at: 'top' })
    task.n--
    if (task.binned === 'discard') (this.data.binned ??= {})[taker] = (this.data.binned[taker] ?? 0) + 1
    if (!this.data.seats[taker].piles[zone].length) {
      task.won = true; f.took = [...new Set([...(f.took ?? []), taker])]
      for (const p of f.promote ?? []) if (p.id === task.id) p.won = true
      delete this.data.halted
      o.log.push({ seat: taker, text: prize.last })
    }
  }
  /** The question for choosing which known Prize card to take now. */
  private rewardAsk(p: { seat: number; step: number; task: number }): AskedCards['question'] {
    const f = this.flowOf(), task = f?.prizes?.find(t => t.id === p.task) ?? f?.prizes?.[0], zone = this.prizeZone
    const pile = task?.taker !== null && task?.taker !== undefined && zone ? this.data.seats[task.taker].piles[zone] : []
    if (!pile.length) return null
    const label = this.code?.words.prize.which ?? 'Which card?'
    return {
      step: p.step, title: label, text: '', choices: pile.map((c, value) => ({
        port: 'n', value, label: c.up ? this.data.prints[c.print].name : String(value + 1),
      })),
    }
  }
  /** Answer to a pending choice among known Prize cards. */
  private answerRewards(o: Outcome, seat: number, c: Extract<Command, { do: 'answer' }>): boolean {
    const f = this.flowOf(), p = f?.pick; if (!p || !f) return false
    if (c.step !== p.step) return false
    if (seat !== p.seat) return true
    const task = f.prizes?.find(t => t.id === p.task) ?? f.prizes?.[0], zone = this.prizeZone
    const pile = task?.taker !== null && task?.taker !== undefined && zone ? this.data.seats[task.taker].piles[zone] : []
    const idx = c.port === 'n' ? c.value : undefined
    if (!task || idx === undefined || !Number.isInteger(idx) || idx < 0 || idx >= pile.length) return true
    delete f.pick
    this.takeReward(o, task, pile[idx])
    return true
  }
  /** Settles pending Knock Outs and evaluates the game once its resolution is complete. */
  private finishResolution(o: Outcome) {
    const d = this.data; if (d.setup) return
    this.settleKOs(o)
    if (d.effect || this.beaten().length || this.flowBusy() || this.flowOf()?.pick || d.fallen?.some(s => this.orphans(s).length)) return
    const f = this.flowOf(); if (!f?.judge) return
    delete f.judge
    this.evaluate(o)
  }
  /** Counts each player's satisfied win conditions and declares a winner or a Tiebreaker Game. */
  private evaluate(o: Outcome) {
    const d = this.data, f = this.flowOf(), code = this.code; if (!f || !code || d.setup) return
    const seats = this.seats.filter(s => d.seats[s] && !d.seats[s].out), tie = !!f.tiebreak && !f.justTie, acted = !!f.acted
    const left = (seat: number) => { const zone = this.prizeZone; return zone ? (d.seats[seat].piles[zone]?.length ?? 0) : 0 }
    const bare = (seat: number) => acted && !this.mons(seat).length && d.seats[seat].list.length > 0
    const desk = this.code?.winConditions || this.code?.prizesNeeded ? this.desk({ log: [], moved: [] }) : undefined
    const needed = (seat: number) => desk && this.code?.prizesNeeded ? this.code.prizesNeeded(seat, desk) : left(seat)
    const extra = new Set<number>()
    const scores = new Map<number, number>()
    for (const s of seats) {
      let n = 0
      if (f.took?.includes(s)) n++
      if (f.explicit?.includes(s)) n += 100
      const others = seats.filter(q => q !== s); if (others.length === 1 && bare(others[0])) n++
      if (tie && others.length === 1 && needed(s) < needed(others[0])) n++
      const more = desk && this.code?.winConditions ? this.code.winConditions(s, desk) : 0
      if (more) { n += more; extra.add(s) }
      scores.set(s, n)
    }
    const max = Math.max(0, ...scores.values())
    const gone = f.none ?? [], took = new Set(f.took ?? [])
    delete f.took; delete f.explicit; delete f.acted; delete f.none
    const win = max > 0 && seats.filter(s => scores.get(s) === max).length === 1 ? seats.find(s => scores.get(s) === max)! : undefined
    for (const rec of gone) if (bare(rec.seat)) o.log.push({ seat: rec.seat, text: `${code.words.prize.noneLeft}${win !== undefined && rec.others === 1 && win !== rec.seat ? `, so ${seatName(win)} wins` : ''}` })
    if (max > 0) {
      const leaders = seats.filter(s => scores.get(s) === max)
      if (leaders.length === 1) {
        const winner = leaders[0]
        f.ended = true; this.victory(winner); delete d.halted
        if (tie) o.log.push({ seat: winner, text: 'wins the game' })
        else if (extra.has(winner) && !took.has(winner)) o.log.push({ seat: winner, text: code.words.prize.penalty ?? 'wins the game' })
      } else if (!f.tiebreak) {
        f.tiebreak = true; f.justTie = true; f.ended = true; delete d.halted
        if (d.music) delete d.music.winner
        o.log.push({ text: 'The game goes to a Tiebreaker Game' })
      }
    }
    this.pruneFlow()
  }
  /** Tells a viewer which card went where, in the names that viewer knows the cards by. */
  moves(viewer: number | null, o: Outcome): StateMessage['moves'] {
    return o.moved.map(({ card, from, order }) => {
      const name = (id: string, seat: number, zone: string, index: number, size: number) => {
        if (zone === TABLE || this.seesZone(viewer, seat, this.zone(zone))) return id
        // Which card of a hand was played, or where a new one was put, is nobody's business.
        return placeId(seat, zone, zone === HAND ? Math.max(0, size - 1 - order) : index)
      }
      const pile = card.zone === TABLE ? [] : this.pile(card.holder, card.zone)
      return [name(from.id, from.seat, from.zone, from.index, from.size), name(card.id, card.holder, card.zone, pile.indexOf(card), pile.length)]
    })
  }

  // ---- Finding and moving cards.
  /** A card this player holds, or one in a shared zone. */
  private find(seat: number, id: string): GameCard | undefined {
    const at = parsePlace(id), own = this.seat(seat)
    if (at) return at.seat === seat ? own.piles[at.zone]?.[at.index] : at.seat === SHARED && Object.hasOwn(this.data.shared, at.zone) ? this.data.shared[at.zone][at.index] : undefined
    return this.data.table.find(c => c.id === id && c.holder === seat) ?? [...Object.values(own.piles), ...Object.values(this.data.shared)].flat().find(c => c.id === id)
  }
  private mine(seat: number, ids: string[], where?: string): GameCard[] {
    const got = [...new Set(ids.flatMap(id => this.find(seat, id) ?? []))]
    return where ? got.filter(c => c.zone === where) : got
  }
  private lying(ids: string[]) { return this.data.table.filter(c => ids.includes(c.id)) }
  private list(c: GameCard) { return c.zone === TABLE ? this.data.table : this.pile(c.holder, c.zone) }
  private isToken(c: GameCard) { const p = this.data.prints[c.print]; return c.made && (/token|emblem|marker|counter/i.test(field(p, 'type')) || /^tokens$/i.test(p.set) || !p.faces.length) }
  /** Cards that nothing holds on to any more: attachments of cards that left, and arrows to them. */
  private loose() {
    const here = new Set(this.data.table.map(c => c.id)), lost = (p: Point) => 'id' in p && !here.has(p.id)
    for (const c of this.data.table) if (c.on && !here.has(c.on)) { c.on = null; c.under = false; delete c.cover }
    this.data.arrows = this.data.arrows.filter(a => !lost(a.from) && !lost(a.to))
  }
  /** The other half of a card in a shared zone goes wherever that one goes. */
  private halves(cards: GameCard[]) {
    return [...new Set(cards.flatMap(c => { if (c.zone === TABLE || c.holder !== SHARED) return [c]; const l = this.list(c), top = l.find(q => q.id === c.on) ?? c; return [...l.filter(q => q.on === top.id), top] }))]
  }
  /** The half that lies on top, if this one lies under it in a shared zone. */
  private upper = (c: GameCard) => (c.zone === TABLE ? c : this.list(c).find(q => q.id === c.on) ?? c)
  /** The card that comes into play with this one, from the same hand or because it lies under it. */
  private mate(c: GameCard, among: GameCard[]) { const print = (q: GameCard) => this.data.prints[q.print]; return among[this.code?.cards?.mate?.(print(c), among.map(print)) ?? -1] }
  private move(cards: GameCard[], to: string, into: (list: GameCard[], cards: GameCard[]) => void, o: Outcome, holder: (c: GameCard) => number) {
    cards = this.halves(cards); const tied = cards.filter(c => c.zone !== TABLE && c.on).map(c => [c, c.on] as const)
    const from = cards.map((c): Origin => { const l = this.list(c); return { id: c.id, seat: c.holder, zone: c.zone, index: l.indexOf(c), size: l.length } })
    const was = cards.map(c => ({ up: c.up }))
    for (const c of cards) { const l = this.list(c); l.splice(l.indexOf(c), 1) }
    const target = to === TABLE ? null : this.zone(to), groups = new Map<number, GameCard[]>()
    cards.forEach((c, i) => {
      const seat = holder(c), inside = c.zone === to && c.holder === seat
      if (target && c.zone === TABLE && this.isToken(c)) return
      const old = from[i].zone
      c.zone = to; c.holder = seat
      if (target) {
        Object.assign(c, { turn: 0, counters: {}, note: '', hover: false, still: false, on: null, under: false, up: false }); delete c.cover; delete c.since; delete c.spared; delete c.struck; delete c.was; delete c.rose; delete c.healed; delete c.grown; delete c.shrunk; delete c.worse; delete c.deep
        if (to === HAND && old !== HAND) c.from = { zone: this.rules.zones.find(q => q.key === old)?.label ?? old, up: was[i].up, turn: this.data.turn.n, ...(this.drawingStart ? { start: true as const } : {}) }
        // A new name in every zone that somebody cannot see into: whoever saw this card before cannot recognise it later.
        if (!inside && !this.isPublic(target)) c.id = randomUUID()
      }
      const g = groups.get(seat) ?? []; groups.set(seat, [...g, c]); o.moved.push({ card: c, from: from[i], order: g.length })
    })
    if (target ? this.inPlay(target) : true) for (const [c, on] of tied) { c.on = on; c.under = true; if (!target) c.up = true }
    if (target) for (const [seat, g] of groups) into(this.pile(seat, to), g); else into(this.data.table, cards)
    if (target) this.loose()
  }
  /** Where a card goes when it leaves the table or changes zones: home, unless it only moves inside a pile. */
  private home = (to: string) => (c: GameCard) => (seatOf(to, 0) === SHARED ? SHARED : c.zone === to ? c.holder : c.owner)
  private mix(seat: number, zone: string) {
    const l = this.pile(seat, zone)
    this.shuffle(l)
    // Everybody sees where cards of an open pile end up, so those may keep their names.
    if (!this.isPublic(this.zone(zone))) for (const c of l) c.id = randomUUID()
  }
  private top() { return tableTop(this.seats, this.rules.zones) }
  /** Brings in cards that lie past the edge, themselves or with what is attached to them: from games saved when that was possible, or because the table got smaller. */
  private keepOn() {
    const top = this.top()
    for (const c of this.data.table.filter(q => !q.on)) { const [p] = allOnTable(top, [c, ...this.below(c, c)]); if (p.x !== c.x || p.z !== c.z) { Object.assign(c, p); this.arrange(c) } }
  }
  /** The cards attached to a host, from the one right under it to the lowest. */
  private attached(host: GameCard) { const all = this.data.table.filter(c => c.on === host.id).reverse(); return [...all.filter(c => c.under), ...all.filter(c => !c.under)] }
  /** Where they lie when the host lies at `p`: the top of each one shows. */
  private below(host: GameCard, p: { x: number; z: number }) {
    const on = this.attached(host), k = SEATS[host.holder]?.yaw ? -1 : 1
    // Many attached cards move closer together, so they do not reach the other side of the table.
    const peek = this.rules.ours?.peek ?? PEEKS, stages = on.filter(c => c.under).length, step = Math.min(peek, peek * 4 / Math.max(1, on.length - stages))
    return on.map((_, i) => ({ x: p.x, z: p.z - k * step * Math.max(0, i + 1 - stages) }))
  }
  /** Lays attached cards under their host. At the edge the host makes room for them. */
  private arrange(host: GameCard) {
    const t = this.data.table, on = this.attached(host)
    if (!on.length) return
    const at = allOnTable(this.top(), [host, ...this.below(host, host)]); [host, ...on].forEach((c, i) => Object.assign(c, at[i]))
    // The first one under the host is the last one before it in the list.
    const rest = t.filter(c => c.on !== host.id); rest.splice(rest.indexOf(host), 0, ...[...on].reverse())
    this.data.table = rest
  }
  /** What conditions a card has, by their names, so that those which stay can be put back. */
  private hold(c: GameCard): HeldCondition[] | null {
    const { ours } = this.rules, x = ours?.texts; if (!ours || !x) return null
    const out: HeldCondition[] = []
    for (const [name, by] of Object.entries(x)) {
      if (typeof by === 'number') { if (c.turn === by) out.push({ name, turn: by, ...(c.deep?.turn === by ? { deep: { ...c.deep } } : {}) }) }
      else if (ours.conditions.includes(by) && c.counters[by]) out.push({ name, counter: by, count: c.counters[by], ...(c.worse?.[by] !== undefined ? { worse: c.worse[by] } : {}) })
    }
    return out
  }
  /** Clears every condition and puts back only those that stay. */
  private restore(c: GameCard, held: HeldCondition[] | null, keep: string[]) {
    const { ours } = this.rules, x = ours?.texts; if (!ours || !x || !held) return
    c.turn = 0; delete c.deep; delete c.worse; for (const by of ours.conditions) delete c.counters[by]
    for (const h of held) if (keep.includes(h.name)) {
      if (h.turn !== undefined) { c.turn = h.turn; if (h.deep) c.deep = { ...h.deep } }
      if (h.counter) { c.counters[h.counter] = h.count ?? 1; if (h.worse !== undefined) (c.worse ??= {})[h.counter] = h.worse }
    }
  }
  /** Hands place, counters, note and everything attached on to another card. */
  private pass(from: GameCard, to: GameCard) {
    for (const a of this.data.table) if (a.on === from.id && a !== to) a.on = to.id
    // What lasts on a card ends when it changes its stage, unless a text says that it goes along.
    if (this.data.marks) this.data.marks = this.data.marks.filter(m => !(m.stage && m.card === from.id))
    for (const m of this.data.marks ?? []) if (m.card === from.id && m.slot === undefined) m.card = to.id
    delete to.cover; Object.assign(to, { x: from.x, z: from.z, turn: 0, on: null, under: false, counters: { ...from.counters }, note: from.note, hover: from.hover, still: from.still }); Object.assign(from, { counters: {}, note: '', turn: 0, hover: false, still: false })
  }
  private root(c: GameCard): GameCard { const h = c.on && this.data.table.find(q => q.id === c.on); return h ? h : c }
  private names(cards: GameCard[], seen: boolean[] = []) { return cards.length === 1 && (seen.length ? seen[0] || cards[0].zone === TABLE && this.open(cards[0]) : this.open(cards[0])) ? this.tell(cards[0]) : many(cards.length) }
  /** The name of a card, for the log. The next line that is written knows which cards it names. */
  private tell(c: GameCard) { const p = this.data.prints[c.print]; this.told.push(p); return p.name }
  private told: Print[] = []
  /** Cards attached to hosts during the command being resolved, for the printing-only effect of a card that cures conditions where it is attached. */
  private justAttached = new Set<string>()
  /** While a card is put away when its text is done: that is not an action of its own. */
  private quiet = false
  /** How deep commands of the game itself are nested. What a player does by hand is at 0, and no card that waits for an answer is the cause of that. */
  private depth = 0
  /** What an action did to a card, for the Action Cam. Nothing while an attack or ability that was announced goes on. */
  private cue(card: GameCard, kind: ActionKind, carried = this.depth > 0): Cue[] {
    if (this.quiet || carried && this.data.effect?.told) return []
    const cause = carried ? this.cause() : undefined; return [{ card, kind, ...(cause ? { cause } : {}) }]
  }
  /** The card and the printed line that make a movement happen, while a card is carried out. */
  private cause(): Cue['cause'] {
    const e = this.data.effect; if (!e) return undefined
    const card = this.cards().find(q => q.id === e.card)
    return { ...(card ? { card } : {}), name: e.name, text: e.text }
  }
  /** Notes in `o` what happened to a card, if the Action Cam should hear of it. */
  private note(o: Outcome, card: GameCard, kind: ActionKind) { const cues = this.cue(card, kind, true); if (cues.length) (o.cues ??= []).push(...cues) }
  /** Adds what an effect did to its action, if it is one that is told. */
  private record(e: Carried | ActionDraft | undefined, what: DraftOutcome) {
    const a = e && ('outcomes' in e ? e : e.action); if (!a) return
    // Repeated attachments to the same host and from the same place are one outcome, in the order they happened.
    if (what.what === 'attach') {
      const last = a.outcomes.at(-1)
      if (last?.what === 'attach' && last.host.id === what.host.id && samePlace(last.from, what.from)) {
        last.cards.push(...what.cards); last.n += what.n; return
      }
    }
    a.outcomes.push(what)
  }
  /** Where a card lies right now, as a pile that says nothing about what is in it. */
  private pileSnap(c: GameCard): PileSnap { return { seat: c.holder, zone: c.zone } }
  /** Moves that an action has already, as one command can be part of another. */
  private counted = new WeakSet<Outcome['moved'][number]>()
  /** What cards that an effect moved between piles did, for its action. Moves on the table, and the card itself, are not told. Counts always show, prints only where they are public. */
  private moved(draft: ActionDraft, moved: Outcome['moved'], revealed: Set<string>) {
    const groups = new Map<string, Extract<DraftOutcome, { what: 'cards' }>>()
    for (const m of moved) {
      const { card, from } = m; if (this.counted.has(m)) continue; this.counted.add(m)
      if (card.id === draft.source.id || card.zone === TABLE || from.zone === TABLE || (card.zone === from.zone && card.holder === from.seat)) continue
      const shown = this.isPublic(this.zone(from.zone)) || this.isPublic(this.zone(card.zone)) || revealed.has(card.id), k = `${from.seat}|${from.zone}|${card.holder}|${card.zone}|${shown}`
      const g = groups.get(k) ?? { what: 'cards' as const, from: { seat: from.seat, zone: from.zone }, to: { seat: card.holder, zone: card.zone }, n: 0, ...(shown ? { prints: [] as number[] } : {}) }
      g.n++; g.prints?.push(card.print); groups.set(k, g)
    }
    for (const g of groups.values()) draft.outcomes.push(g)
  }
  /** The cards a command names, as they are before it. */
  private targets(seat: number, c: Command): GameCard[] {
    switch (c.do) {
      case 'pile': case 'attach': return this.mine(seat, c.ids)
      case 'place': return this.mine(seat, c.moves.map(m => m.id))
      case 'flip': case 'turn': return this.mine(seat, c.ids, TABLE)
      case 'evolve': case 'cover': return this.mine(seat, [c.id])
      case 'devolve': return this.data.table.filter(q => q.id === c.id || q.on === c.id)
      case 'control': return this.lying(c.ids)
      case 'all': return this.data.table.filter(q => q.holder === seat)
      case 'transfer': return this.pile(seatOf(c.from, seat), c.from) ?? []
      default: return []
    }
  }
  private snapshot(seat: number, c: Command): Before { return { old: this.targets(seat, c).map(card => ({ card, was: { ...card } })), table: new Set(this.data.table) } }
  /** What a change to a card is for the Action Cam, from how it was, or null if nothing it shows changed. */
  private kindOf(was: GameCard, c: GameCard): ActionKind | null {
    if (c.zone !== TABLE) return c.zone !== was.zone && this.inPlay(this.zone(c.zone)) ? 'play' : was.zone === TABLE && this.isPublic(this.zone(c.zone)) ? 'leave' : null
    if (was.zone !== TABLE) return c.up ? 'play' : null
    if (c.holder !== was.holder) return 'control'
    if (c.on !== was.on) return c.on ? 'attach' : 'detach'
    if (c.up && !was.up) return 'flip'
    if (c.turn !== was.turn) return was.turn === 0 ? 'tap' : c.turn === 0 ? 'untap' : 'turn'
    return c.x !== was.x || c.z !== was.z ? 'move' : null
  }
  /** Puts in `o` what this command did to the cards it names. They come first, before what they caused. */
  private changes(o: Outcome, before: Before, c: Command) {
    const made = c.do === 'clone' ? this.data.table.filter(q => !before.table.has(q)).map(card => ({ card, kind: 'play' as ActionKind | null })) : []
    const cues = [...made, ...before.old.map(({ card, was }) => ({ card, kind: this.kindOf(was, card) }))].flatMap(q => (q.kind ? this.cue(q.card, q.kind) : []))
    if (cues.length || o.cues) o.cues = [...cues, ...(o.cues ?? [])]
  }
  /** The one thing the Action Cam shows a viewer of an action, if they see it: an attack, then an ability, a play, then the rest, in command order. `text` is what is printed on a card when no cause says more. */
  cueFor(viewer: number | null, o: Outcome, text: (print: Print) => string): ActionCue | undefined {
    const rank = (k: ActionKind) => (k === 'attack' ? 0 : k === 'ability' ? 1 : k === 'play' ? 2 : 3), shown = (c: GameCard) => (c.zone === TABLE ? this.sees(viewer, c) : this.isPublic(this.zone(c.zone)))
    const hit = (o.cues ?? []).map((q, i) => ({ q, i })).sort((a, b) => rank(a.q.kind) - rank(b.q.kind) || a.i - b.i).find(({ q }) => shown(q.card))?.q
    if (!hit) return undefined
    const { card, kind, cause } = hit, p = this.data.prints[card.print], from = cause?.card
    if (!cause || !from || !(from === card || shown(from))) return { id: card.id, kind, name: p.name, text: text(p) }
    return { id: card.id, kind, name: p.name, title: cause.name, text: cause.text, ...(cause.cost ? { cost: cause.cost } : {}), ...(cause.damage ? { damage: cause.damage } : {}), ...(from !== card ? { source: { id: from.id, name: this.data.prints[from.print].name } } : {}) }
  }
  private line(text: string, sound?: string): Outcome['log'][number] { const cards = this.told.splice(0); return { text, ...(sound ? { sound } : {}), ...(cards.length ? { cards } : {}) } }
  // Only a card's own sound plays. Moves have no general one: that is a spoken phrase in some plugins.
  private sound(cards: GameCard[]) { return cards.length === 1 && this.open(cards[0]) ? field(this.data.prints[cards[0].print], 'sound') : '' }
  /** Lays cards down, all of them on the table and with room for what is attached to them. */
  private put(cards: GameCard[], at: ({ x: number; z: number } | undefined)[]) {
    const spots = cards.map((c, i) => at[i] ?? at[0] ?? { x: SEATS[c.holder]?.x ?? 0, z: SEATS[c.holder]?.z ?? 0 }), to = allOnTable(this.top(), [...spots, ...cards.flatMap((c, i) => this.below(c, spots[i]))])
    cards.forEach((c, i) => Object.assign(c, to[i]))
  }

  /** Where cards go that were put on the table without choosing a place: to the one for their kind, if they have one, or else to `spots`.
   *  Whoever moves a hidden card does not know its kind. Where others see only the back, the place would tell them. */
  private homes(seat: number, cards: GameCard[], up: boolean | undefined, spots: ({ x: number; z: number } | undefined)[], o: Outcome) {
    const { ours } = this.rules, rest = cards.map((_, i) => spots[i] ?? spots[0]); if (!ours || !up || this.seat(seat).hidden) return rest
    const front = (c: GameCard): CardFront => { const p = this.data.prints[c.print]; return { url: '', name: p.name, text: '', ...kindOf(ours, p.fields) } }
    const views = this.data.table.filter(c => !cards.includes(c)).map((c, index): CardView => ({ ...c, index, faceUp: c.up, front: c.up ? front(c) : null, back: null }))
    const known = cards.map(c => ({ id: c.id, front: front(c) })), avoid = rest.filter((p, i) => p && !homeOf(ours, known[i])) as { x: number; z: number }[]
    const homes = homePlaces({ ours, views, me: seat, seat: SEATS[seat] }, known, avoid); o.notes = [...new Set(homes.flatMap(h => h?.full ?? []))]
    return homes.map((h, i) => h?.card ?? rest[i])
  }

  /** Forgets printings no card uses any more. */
  private tidy() {
    const used = new Map<number, number>(), prints: Print[] = [], keep = (n: number) => { let k = used.get(n); if (k === undefined) { used.set(n, k = prints.length); prints.push(this.data.prints[n]) } return k }
    for (const c of this.cards()) c.print = keep(c.print)
    for (const s of Object.values(this.data.seats)) for (const l of s.list) l.print = keep(l.print)
    if (this.data.sent) this.data.sent = this.data.sent.map(keep)
    this.data.prints = prints
  }
  private create(seat: number, print: number, zone: string, made: boolean): GameCard {
    return { id: randomUUID(), print, owner: seat, holder: seatOf(zone, seat), zone, up: false, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, made }
  }
  /** Whether the plugin wants a new game by itself: at least two players at the table, and each has a deck. */
  get autoNewGame(): boolean {
    return !!this.rules.ours?.setup?.auto && this.seats.length > 1 && this.seats.every(s => this.data.seats[s].list.length > 0)
  }
  /** Replaces all cards of a player by a new deck. */
  load(seat: number, cards: { print: Print; zone: string }[], pool?: string[]): Outcome {
    const s = this.seat(seat), index = new Map<string, number>()
    s.pool = pool
    s.list = cards.map(c => { const k = `${c.print.plugin}\t${c.print.name}\t${c.print.set}\t${c.print.faces}`; let n = index.get(k); if (n === undefined) { index.set(k, n = this.data.prints.length); this.data.prints.push(c.print) } return { print: n, zone: c.zone } })
    if (this.autoNewGame) { this.stopSetup({ log: [], moved: [] }); this.tidy(); return this.carryOut('new-game') }
    const o = this.restart(seat); this.stopSetup(o); this.tidy(); return o
  }
  private restart(seat: number): Outcome {
    const s = this.seat(seat); if (!s.list.length) throw new Refused('Load a deck first')
    this.remove(seat); s.hidden = false
    // The first card of a list lies on top, which is the end of a pile.
    for (const l of [...s.list].reverse()) this.pile(seatOf(l.zone, seat), l.zone).push(this.create(seat, l.print, l.zone, false))
    for (const l of Object.values(this.rules.loads)) if (l.shuffle) this.mix(seatOf(l.to, seat), l.to)
    this.resetStats(seat, s)
    return { log: [], moved: [], shuffled: `${seat}/${this.rules.deck}` }
  }
  /** Cards from outside the deck, such as a booster pack. They are gone when the player starts again. */
  add(seat: number, prints: Print[], zone: string, text: string): Outcome {
    this.seat(seat); const z = this.zone(zone), to = seatOf(zone, seat), pile = this.pile(to, zone); if (this.cards().filter(c => c.owner === seat).length + prints.length > 3000) throw new Refused('You have too many cards')
    for (const p of prints) pile.push(this.create(seat, this.data.prints.push(p) - 1, zone, false))
    return { log: [{ text: `${text}: ${prints.length} cards to ${z.shared ? sharedName(z) : zone === HAND ? 'their hand' : `their ${z.label}`}`, sound: 'shuffle' }], moved: [] }
  }
  /** Puts new cards on the table, such as tokens. */
  spawn(seat: number, print: Print, at: { x: number; z: number }[]): Outcome {
    this.seat(seat); if (this.data.table.length + at.length > 1000) throw new Refused('The table is full')
    let n = this.data.prints.findIndex(p => p.name === print.name && p.set === print.set && p.faces.join() === print.faces.join()); if (n < 0) n = this.data.prints.push(print) - 1
    const cards = at.map(() => { const c = this.create(seat, n, TABLE, true); c.up = true; return c })
    this.put(cards, at); this.data.table.push(...cards); this.told = []
    // They are all the same card, so several have a name too, but not while the others see only backs.
    const what = this.open(cards[0]) ? `${cards.length > 1 ? `${cards.length} × ` : ''}${this.tell(cards[0])}` : many(cards.length)
    return { log: [this.line(`makes ${what}`, 'spawncard')], moved: [], cues: cards.flatMap(card => this.cue(card, 'play')) }
  }
  /** Something for everybody, once all have agreed. */
  carryOut(what: Exclude<Proposal, 'load'>, config?: FormatConfiguration, guided: Guidance = false): Outcome {
    const o: Outcome = { log: [], moved: [] }, say = (text: string, sound?: string) => { o.log.push({ text, sound }) }
    if (what === 'swap-clockwise' || what === 'swap-counterclockwise') {
      const ring = clockwise(this.seats); if (what === 'swap-counterclockwise') ring.reverse()
      const hands = ring.map(s => [...this.data.seats[s].piles[HAND]]), next = new Map(ring.map((s, i) => [s, ring[(i + 1) % ring.length]]))
      this.move(hands.flat(), HAND, (l, c) => l.push(...c), o, c => next.get(c.holder)!)
      say('All hands go one player further'); return o
    }
    if (what === 'shuffle-all') { for (const s of this.seats) this.mix(s, this.rules.deck); o.shuffled = `*/${this.rules.deck}`; say('All decks are shuffled', 'shuffle'); return o }
    if (what === 'clear-table') { this.endEffect(); this.data.table = []; this.data.arrows = []; say('The table is cleared', 'cardclear'); return o }
    if (this.data.music) this.data.music = { seed: randomUUID() }
    const flowKey = this.rules.ours?.extends
    if (flowKey && this.data.saved) { delete this.data.saved[flowKey]; if (!Object.keys(this.data.saved).length) delete this.data.saved }
    if (config && flowKey) (this.data.saved ??= {})[flowKey] = config
    for (const s of this.seats) {
      const player = this.data.seats[s]
      delete player.out
      if (player.list.length) this.restart(s)
      else if (config) this.resetStats(s, player)
    }
    Object.assign(this.data, { turn: { n: 1, phase: 0, seat: null }, globals: this.rules.globals.map(g => g.initial), arrows: [] }); for (const k of ['played', 'allow', 'fallen', 'held', 'chooser', 'halted', 'marks', 'standing', 'lost', 'again', 'done', 'noted', 'endWait', 'extraTurn', 'endAfterDraw', 'skipDraw', 'last', 'aside', 'waiting', 'spared'] as const) delete this.data[k]
    o.shuffled = `*/${this.rules.deck}`
    say(config ? `A new game begins (${config.format})` : 'A new game begins', 'shuffle')
    const opening = formatsOf(flowKey)?.opening
    if (guided && config && opening) {
      if (guided === 'turns') config.guideTurns = true
      const seats = config.seats
      const chooser = seats.length === 2 ? seats[this.coin() ? 0 : 1] : seats[randomInt(seats.length)]
      const step = this.data.openingStep = (this.data.openingStep ?? 0) + 1
      if (!opening.begin(config, this.openingTable(o), chooser, step)) {
        delete config.guideTurns
        say('Set up by hand. Guided setup needs at least two players with enough cards for opening hands.')
      } else {
        this.data.openingStep = config.opening?.step ?? step
      }
    } else this.beginSetup(o)
    return o
  }

  /** Does something for a player as if they had asked for it. */
  private also(o: Outcome, seat: number, c: Command) {
    this.depth++; let r: Outcome; try { r = this.perform(seat, c) } finally { this.depth-- }
    o.log.push(...r.log.map(l => ({ seat, ...l }))); o.moved.push(...r.moved); if (r.cues) (o.cues ??= []).push(...r.cues); if (r.actions) (o.actions ??= []).push(...r.actions); if (r.shuffled) o.shuffled = r.shuffled; if (r.shown) (o.passing ??= []).push({ by: seat, from: r.shown.from || 'the table', cards: r.shown.cards })
    const draft = this.data.effect?.action; if (draft) this.moved(draft, r.moved, new Set([...r.shown?.to === null ? r.shown.cards.map(q => q.id) : [], ...(r.passing ?? []).flatMap(p => p.cards.map(q => q.id))]))
  }

  // ---- Turns and phases.
  private free() { if (this.data.setup) throw new Refused('The game is still being set up'); const p = this.pending(); if (p) throw new Refused(p) }
  /** Begins a phase and does what our plugin says. Whether it now waits for the players; when a turn is being ended, only a reason makes it wait. */
  private enter(o: Outcome, phase: number, ending = false): boolean {
    const d = this.data, seat = d.turn.seat!, st = this.seat(seat), name = this.rules.phases[phase] ?? '', { ours } = this.rules; d.turn.phase = phase
    const s: PhaseBegins = {
      phase: name, seat, first: d.turn.n === 1, players: this.configuration?.seats?.length ?? this.seats.filter(q => !d.seats[q].out).length, hand: st.piles[HAND].length, untap: false, draw: 0, loses: false, between: false, goesOn: false, waits: [], recovers: [],
      cards: ours ? d.table.map(card => ({ card, slot: slotOf({ ours, me: card.holder, seat: SEATS[card.holder] }, card), text: this.open(card) ? field(this.data.prints[card.print], 'text') : '' })) : [],
    }
    this.books.phase.run(s, this.trace, () => `${name || 'the turn'} of seat ${seat + 1}`)
    if (s.untap) this.also(o, seat, { do: 'all', turn: 0 })
    const pause = s.between && !this.data.turn.between
    if (pause) {
      if (!this.runEnding(o)) { this.data.endWait = { at: 'phase', phase, ending, seat }; return true }
      if (this.skipBetween()) this.data.turn.between = true; else this.between(o)
    }
    if (!this.skipBetween()) {
      const ring = clockwise(this.seats), start = d.turn.seat === null ? null : this.nextSeat(d.turn.seat, 1), at = start === null ? -1 : ring.indexOf(start)
      const order = at < 0 ? ring : [...ring.slice(at), ...ring.slice(0, at)], rank = new Map(order.map((s, i) => [s, i])), pairs = s.recovers.flatMap((r, ri) => (r.cards as GameCard[]).map((c, ci) => ({ r, c, ri, ci })))
      pairs.sort((a, b) => (rank.get(a.c.holder) ?? 1e9) - (rank.get(b.c.holder) ?? 1e9) || a.ri - b.ri || a.ci - b.ci)
      for (const { r, c } of pairs) {
        const got = this.code?.cards?.recover?.(c, r.why, r.coin, r.counter, this.desk(o))
        if (got?.gone) continue
        const recovers = got ? got.recovers : (() => { const n = !r.counter && c.deep?.turn === c.turn ? c.deep.coins ?? 1 : 1; return !r.coin || this.flip(o, c.holder, n, `${this.names([c])}, which is ${r.why}`).heads === n })()
        this.told = []
        if (recovers) { if (r.counter) { delete c.counters[r.counter]; if (c.worse) delete c.worse[r.counter] } else { c.turn = 0; delete c.deep } }
        o.log.push({ ...this.line(`: ${this.names([c])} is ${recovers ? 'no longer' : 'still'} ${r.why}`), seat: c.holder })
      }
    }
    if (pause && !this.skipBetween()) this.remained(o)
    if (s.between) {
      this.markJudge()
      this.finishResolution(o)
    }
    if (s.between && this.halt(o, name)) return true
    if (s.between && this.pending()) { this.data.halted = true; return true }
    // Nobody without a deck has to be told that it is empty.
    if (s.draw && d.skipDraw?.includes(seat)) { const left = d.skipDraw.filter(q => q !== seat); if (left.length) d.skipDraw = left; else delete d.skipDraw; o.log.push({ seat, text: 'draws no card at the beginning of this turn' }) } else if (s.draw && st.list.length) { if (st.piles[this.rules.deck].length) { this.drawingStart = true; try { this.also(o, seat, { do: 'draw', n: s.draw }) } finally { this.drawingStart = false } } else { const others = s.loses ? this.seats.filter(q => q !== seat && !d.seats[q].out) : []; if (others.length === 1) this.victory(others[0]); o.log.push({ seat, text: `has no cards left to draw${others.length === 1 ? `, so ${seatName(others[0])} wins` : ''}` }); s.goesOn = false } }
    const waits = s.waits.length > 0 || (!s.goesOn && !ending); if (!waits) return false
    if (phase && !s.waits.length) o.log.push({ seat, text: `: ${name}` })
    for (const w of s.waits) { const cards = w.cards as GameCard[]; o.log.push({ ...this.line(cards.length ? `: ${name} waits because of ${cards.slice(0, 5).map(c => this.names([c])).join(', ')}${cards.length > 5 ? ` and ${cards.length - 5} more` : ''}: ${w.why}` : `: ${name} waits: ${w.why}`), seat }) }
    return true
  }
  /** Goes on from the phase that is over, to the next one that waits. `ending` leaves out those that only wait for a player to go on. */
  private goOn(o: Outcome, seat: number, ending: boolean, from = this.data.turn.phase + 1) {
    const { turn } = this.data; if (this.nextSeat(turn.seat!, 1) === null) throw new Refused('Everybody is out of the game')
    for (let i = from; i < this.rules.phases.length; i++) if (this.enter(o, i, ending)) return
    this.nextTurn(o, seat)
  }
  /** Whether the turn just ending leaves out what lies between turns. */
  private skipBetween() { const x = this.data.extraTurn; return !!x?.skipBetween && x.seat === this.data.turn.seat }
  /** Whether this phase takes a card at its beginning. */
  private drawsAt(phase: number) { const name = this.rules.phases[phase]; return !!name && (this.rules.ours?.phases?.[name]?.draw ?? 0) > 0 }
  /** A turn was put in before the next player's. What lasts for a later turn goes by whose turn it is, so what waits for the others comes one later, and what waits for whoever goes on comes now. */
  private shift(now: number) {
    const own = now - 1 + this.seats.filter(s => !this.data.seats[s].out).length
    for (const m of [...this.data.marks ?? [], ...this.data.standing ?? []]) if (m.turn !== null && m.turn >= now && m.turn <= own) m.turn = m.turn === own ? now : m.turn + 1
  }
  /** The next turn, or the first one, for whoever presses the button. */
  private nextTurn(o: Outcome, seat: number) {
    const { turn } = this.data, given = this.data.extraTurn, extra = given && this.data.seats[given.seat] && !this.data.seats[given.seat].out ? given : undefined
    const next = extra ? extra.seat : turn.seat === null && !this.seat(seat).out ? seat : this.nextSeat(turn.seat ?? seat, 1); if (next === null) throw new Refused('Everybody is out of the game')
    if (turn.seat !== null) {
      if (!turn.between) {
        if (!this.runEnding(o)) { this.data.endWait = { at: 'next', seat }; return }
        if (this.skipBetween()) turn.between = true; else { this.between(o); this.remained(o) }
      }
      if (this.halt(o, 'The next turn')) return
      ;(this.data.last ??= {})[turn.seat] = turn.n
      turn.n = Math.min(9999, turn.n + 1)
      if (extra) this.shift(turn.n)
    }
    delete this.data.extraTurn
    this.startTurn(o, next)
  }
  private startTurn(o: Outcome, seat: number) {
    Object.assign(this.data.turn, { phase: 0, seat }); delete this.data.turn.between; delete this.data.endWait; this.forget(); delete this.data.halted
    o.log.push({ text: `: turn ${this.data.turn.n} for ${seatName(seat)}`, sound: 'turn' })
    // However the phases are set up, one turn never runs into the next.
    for (let i = 0; i < Math.max(1, this.rules.phases.length); i++) {
      const waits = this.enter(o, i)
      if (this.drawsAt(i) && this.data.endAfterDraw?.includes(seat)) {
        const left = this.data.endAfterDraw.filter(s => s !== seat); if (left.length) this.data.endAfterDraw = left; else delete this.data.endAfterDraw
        this.goOn(o, seat, true, i + 1); return
      }
      if (waits) return
    }
  }

  /** What only counts for one turn. */
  private forget() { const d = this.data; delete d.went; delete d.sent; delete d.played; delete d.allow; delete d.used; delete d.came; delete d.again }

  /** Coins that the game flips. Everybody sees them fall. */
  private flip(o: Outcome, seat: number, n: number | 'until tails' | 'until heads', why: string, as?: 'heads' | 'tails') {
    const coin = () => { const v = this.coin(); return as === 'tails' ? 0 : as === 'heads' ? 1 : v ? 1 : 0 }
    const values: number[] = []; if (typeof n === 'string') do values.push(coin()); while (values.at(-1) === (n === 'until tails' ? 1 : 0) && values.length < 100); else for (let i = 0; i < n; i++) values.push(coin())
    ;(o.coins ??= []).push({ seat, values, text: `flips ${values.length === 1 ? 'a coin' : `${values.length} coins`} for ${why}: ${values.map(v => (v ? 'heads' : 'tails')).join(', ')}` })
    return { coins: values.length, heads: values.filter(Boolean).length }
  }

  // ---- Carrying out what cards say.
  /** Generic card-table primitive adapter exposed to game plugins (`plugins/<game>/rules.ts`). */
  private desk(o: Outcome): CardTable {
    const d = this.data, ours = this.rules.ours!, x = ours.texts!, { deck, discard } = this.rules
    const key = { deck, bottom: deck, hand: HAND, discard: discard ?? deck, lost: this.rules.zones.find(z => z.label === this.code?.cards?.lost)?.key ?? discard ?? deck }
    const also = (seat: number, c: Command) => this.also(o, seat, c), piles = (seat: number) => this.seat(seat).piles
    const slot = (c: GameCard) => slotOf({ ours, me: c.holder, seat: SEATS[c.holder] }, c), print = (c: GameCard) => this.data.prints[c.print]
    const poke = (c: GameCard) => !!ours.vitals?.kinds.includes(kindOf(ours, print(c).fields).kind ?? ''), names = (l: string | undefined) => l?.toLowerCase().split(' or ').map(n => n.trim()) ?? []
    const well = (c: GameCard) => { const was = !!c.turn || (ours.conditions).some(k => c.counters[k]); c.turn = 0; for (const k of ours.conditions) delete c.counters[k]; return was }
    const say = (seat: number, text: string) => { o.log.push({ ...this.line(text), seat }) }
    const labelled = (seat: number, label: string) => { const z = this.rules.zones.find(q => !q.shared && q.label === label); return z && { key: z.key, label: z.label, cards: piles(seat)[z.key] } }
    return {
      seats: () => clockwise(this.seats).filter(s => !d.seats[s].out),
      hasSeat: seat => !!d.seats[seat],
      anySeat: () => this.seats[0],
      whose: () => d.turn.seat,
      turn: () => d.turn.n,
      zoneKey: kind => key[kind],
      zoneOf: label => { const z = this.rules.zones.find(q => !q.shared && q.label === label); return z ? { key: z.key, label: z.label } : undefined },
      zoneCards: (seat, zoneKey) => piles(seat)[zoneKey] ?? [],
      pile: (seat, zone) => piles(seat)[key[zone]],
      sharedInPlay: () => this.piles().filter(([, z]) => this.inPlay(z)).map(([, z, cards]) => ({ key: z.key, cards })),
      tableCards: seat => (seat === undefined ? d.table : d.table.filter(c => c.holder === seat)),
      owned: (seat, ids) => this.mine(seat, ids),
      print,
      prints: () => d.prints,
      all: () => [...d.table.filter(c => this.open(c)), ...this.piles().flatMap(([, z, l]) => (this.inPlay(z) ? l.filter(c => !c.under) : []))],
      faceDown: () => d.table.filter(c => !c.up && !c.on && !c.under),
      attached: c => d.table.filter(q => q.on === c.id),
      host: c => this.root(c),
      slotOf: slot,
      slotMax: slotKey => ours.slots.find(s => s.key === slotKey)?.max ?? 0,
      hasVitals: poke,
      isOpen: c => this.open(c),
      damageOn: c => (c.counters[x.damage] ?? 0) * (this.rules.worth[x.damage] ?? 1),

      run: also,
      placeInSlot: (seat, slotKey, ids, up = true, home = false) => {
        const s = ours.slots.find(q => q.key === slotKey); if (!s) return
        const p = toTable(SEATS[seat], ...s.at)
        also(seat, { do: 'place', moves: ids.map(id => ({ id, ...p })), up, ...(home ? { home: true } : {}) })
      },
      moveToZone: (cards, zoneKey, at) => {
        const put = at === 'bottom' ? (l: GameCard[], m: GameCard[]) => l.unshift(...m) : at === 'top' ? (l: GameCard[], m: GameCard[]) => l.push(...m) : (l: GameCard[], m: GameCard[]) => l.splice(Math.min(at, l.length), 0, ...m)
        this.move(cards, zoneKey, put, o, this.home(zoneKey))
      },
      shuffleZone: (seat, zoneKey, text) => { this.mix(seat, zoneKey); o.shuffled = `${seat}/${zoneKey}`; o.log.push({ ...this.line(text, 'shuffle'), seat }) },
      logShuffle: (seat, text) => { o.log.push({ ...this.line(text, 'shuffle'), seat }) },
      swapHiddenCards: (a, b) => { const held = a.print; a.print = b.print; b.print = held; a.id = randomUUID(); b.id = randomUUID() },
      clearMoved: () => { o.moved = [] },
      remark: (fromId, toId) => this.remark(fromId, toId),
      succeed: seat => this.succeed(o, seat),
      binned: seat => d.binned?.[seat] ?? 0,

      say,
      win: (seat, text = 'wins the game', prize = false) => { if (prize) this.markTook(seat); else this.markExplicit(seat); say(seat, text) },
      anotherTurn: skipBetween => { if (d.turn.seat !== null) d.extraTurn = { seat: d.turn.seat, ...(skipBetween ? { skipBetween: true as const } : {}) } },
      skipDraw: seat => { d.skipDraw = [...new Set([...(d.skipDraw ?? []), seat])] },
      // The last announcement of a card replaces the one before, such as a copied attack.
      act: (c, what, e) => {
        const p = print(c), key = battleKey(p, what.name) ?? battleKey(p)
        // An announced action with a key is told when it is over, so it has no cue now. Once something happened, the next one is not told.
        if (e && key) { if (!e.action?.outcomes.length) { e.action = { id: randomUUID(), key, seat: e.seat, cue: { id: c.id, kind: what.kind, name: p.name, title: what.name, text: what.text, ...(what.cost ? { cost: what.cost } : {}), ...(what.damage ? { damage: what.damage } : {}) }, source: snapOf(c), outcomes: [] }; e.told = true } return }
        if (e) delete e.action
        o.cues = [...(o.cues ?? []).filter(q => q.card !== c || q.kind !== what.kind || q.cause?.card !== c), { card: c, kind: what.kind, cause: { card: c, name: what.name, text: what.text, ...(what.cost ? { cost: what.cost } : {}), ...(what.damage ? { damage: what.damage } : {}) } }]
      },
      struck: (e, c, damage, prevented) => this.record(e, { what: 'hit', target: snapOf(c), damage, ...(prevented ? { prevented: true as const } : {}) }),
      missed: e => { if (e.action && !e.action.outcomes.some(q => q.what === 'hit')) e.action.missed = true },
      endAfterDraw: seat => { d.endAfterDraw = [...new Set([...(d.endAfterDraw ?? []), seat])] },
      lastTurn: seat => (d.noted ?? []).filter(q => q.seat === seat && q.turn === d.last?.[seat]).map(q => q.what),
      move: (seat, ids, to, reveal) => also(seat, { do: 'pile', ids, zone: key[to], at: to === 'bottom' ? 'bottom' : 'top', ...(reveal ? { reveal } : {}) }),
      cameFrom: c => (c.from && c.from.turn === d.turn.n ? { zone: c.from.zone, up: c.from.up, ...(c.from.start ? { start: true as const } : {}) } : null),
      sort: (seat, ids) => { const l = piles(seat)[deck], put = ids.flatMap(id => l.filter(c => c.id === id)); l.splice(0, l.length, ...l.filter(c => !put.includes(c)), ...put.reverse()) },
      stack: (seat, ids) => { const l = piles(seat)[deck], put = l.filter(c => ids.includes(c.id)); l.splice(0, l.length, ...l.filter(c => !put.includes(c))); this.mix(seat, deck); for (const c of put) c.id = randomUUID(); l.push(...put); o.shuffled = `${seat}/${deck}`; o.log.push({ ...this.line(`shuffles their deck and puts ${put.length === 1 ? 'a card' : many(put.length)} on top`, 'shuffle'), seat }) },
      early: () => d.turn.n <= this.seats.filter(s => !d.seats[s].out).length,
      fresh: c => c.since === d.turn.n,
      shrunk: c => c.shrunk === d.turn.n,
      from: c => names(kindOf(ours, print(c).fields).from),
      before: name => this.before(name).flatMap(names),
      evolves: name => this.evolves(name),
      swap: (seat, a, b) => { this.record(d.effect, { what: 'switch', from: snapOf(a), to: snapOf(b) }); const at = { x: a.x, z: a.z }; Object.assign(a, { x: b.x, z: b.z }); Object.assign(b, at); well(a); this.arrange(a); this.arrange(b); say(seat, `: ${this.names([b])} is now Active instead of ${this.names([a])}`); this.note(o, b, 'switch'); this.notice() },
      heal: (c, n) => { const worth = this.rules.worth[x.damage] ?? 1, old = c.counters[x.damage] ?? 0, now = n === 'all' ? 0 : Math.max(0, old - Math.round(n / worth)); if (now < old) { c.healed = d.turn.n; this.record(d.effect, { what: 'recovery', target: snapOf(c), healed: (old - now) * worth, cured: [] }) } if (now) c.counters[x.damage] = now; else delete c.counters[x.damage]; say(c.holder, `: ${this.names([c])} is healed of ${(old - now) * worth} damage and has ${now * worth} left`) },
      cure: (c, w, by) => {
        const conditions = conditionKeys(x as unknown as Record<string, string | number>)
        const present = (key: Condition) => { const tags = x[key]; return typeof tags === 'number' ? c.turn === tags : !!c.counters[tags] }
        const before = conditions.filter(present), removed = (w && conditions.includes(w as Condition) && present(w as Condition) ? [w as Condition] : []) as Condition[]
        if (w) {
          const tag = x[w as keyof typeof x]; if (typeof tag === 'number') c.turn = 0; else delete c.counters[tag]
          say(c.holder, `: ${this.names([c])} is not ${w[0].toUpperCase()}${w.slice(1)} any more`)
        } else { removed.push(...before); say(c.holder, well(c) ? `: ${this.names([c])} recovers from its conditions` : `: ${this.names([c])} has no conditions`) }
        if (!removed.length) return
        const what: DraftOutcome = { what: 'recovery', target: snapOf(c), healed: 0, cured: removed }
        if (d.effect?.action) { this.record(d.effect, what); return }
        // A recovery that is already part of an animated action belongs to that action.
        if (o.actions?.length) { this.record(o.actions.at(-1), what); return }
        // A card that cures where it is attached is an effect of its printing alone, once, when the attachment clears a condition.
        if (!by || !this.justAttached.has(by.id) || by.on !== c.id || by.under) return
        const p = print(by), key = battleKey(p)
        if (!key) return
        o.actions = [...o.actions ?? [], { id: randomUUID(), key, seat: by.holder, cue: { id: by.id, kind: 'play', name: p.name, text: field(p, 'text').split(' | ')[0] }, source: snapOf(by), outcomes: [what] }]
        o.cues = o.cues?.filter(q => q.card !== by || !(q.kind === 'play' || q.kind === 'attach' || q.kind === 'move'))
      },
      hurts: (c, w) => { const by = x[w as keyof typeof x]; return typeof by === 'string' ? c.worse?.[by] : undefined },
      afflict: (c, w, n, coins, ko) => { this.record(d.effect, { what: 'condition', target: snapOf(c), which: w as Condition }); const by = x[w as keyof typeof x]; if (typeof by === 'number') { c.turn = by; delete c.deep; if (coins || n || ko) c.deep = { turn: by, ...(coins ? { coins } : {}), ...(n ? { hurt: n } : {}), ...(ko ? { ko: true } : {}) } } else { c.counters[by] = 1; if (c.worse) delete c.worse[by]; if (n) (c.worse ??= {})[by] = n } say(c.holder, `: ${this.names([c])} is now ${w[0].toUpperCase()}${w.slice(1)}`) },
      laid: c => c.laid === d.turn.n,
      flip: (seat, n, why, as) => this.flip(o, seat, n, why, as),
      secretCoin: () => this.coin(),
      lying: (seat, label) => labelled(seat, label)?.cards ?? [],
      turnUp: (seat, label, ids) => {
        const z = labelled(seat, label); if (!z) return []
        const cards = z.cards.filter(c => !c.up && (!ids || ids.includes(c.id)))
        for (const c of cards) c.up = true
        return cards
      },
      aside: seat => d.aside?.[seat] ?? [],
      stow: (seat, ids) => { const hand = piles(seat)[HAND], cards = hand.filter(c => ids.includes(c.id)); if (!cards.length) return 0; for (const c of cards) hand.splice(hand.indexOf(c), 1); const list = ((d.aside ??= {})[seat] ??= []); for (const c of cards) { c.zone = 'aside'; c.holder = seat; c.up = false; c.on = null; delete c.under; list.push(c) } return cards.length },
      unstow: (seat, ids) => { const list = d.aside?.[seat] ?? [], cards = list.filter(c => ids.includes(c.id)); if (!cards.length) return 0; for (const c of cards) list.splice(list.indexOf(c), 1); for (const c of cards) { c.zone = HAND; c.holder = seat; c.up = false; c.from = { zone: 'aside', up: false, turn: d.turn.n } } piles(seat)[HAND].push(...cards); if (!list.length) delete d.aside![seat]; return cards.length },
      expose: (seat, zone, ids) => { const cards = piles(seat)[key[zone]].filter(c => ids.includes(c.id)); if (!cards.length) return; (o.passing ??= []).push({ by: seat, from: `their ${zone === 'hand' ? 'hand' : this.zone(deck).label}`, cards }); o.log.push({ ...this.line(`reveals ${cards.map(c => this.tell(c)).join(', ')}`), seat }) },
      has: (c, w) => { const by = x[w as keyof typeof x]; return typeof by === 'number' ? c.turn === by : !!c.counters[by] },
      hurt: (c, n, how, by) => { const worth = this.rules.worth[x.damage] ?? 1, now = Math.min(9999, (c.counters[x.damage] ?? 0) + Math.round(n / worth)); if (now) c.counters[x.damage] = now; o.log.push({ ...this.line(`: ${this.names([c])} takes ${n} damage${how ? ` (${how})` : ''} and now has ${now * worth}`), seat: c.holder }); if (by) c.struck = { by: by.id, turn: d.turn.n, damage: now * worth, n: n + (c.struck?.turn === d.turn.n && c.struck.by === by.id ? c.struck.n ?? 0 : 0) } },
      grew: c => c.grown === d.turn.n,
      noted: (seat, ago) => (d.noted ?? []).filter(q => q.seat === seat && q.turn === d.turn.n - ago).map(q => q.what),
      note: (seat, what) => { const keep = new Set([d.turn.n, ...Object.values(d.last ?? {})]); d.noted = [...(d.noted ?? []).filter(q => keep.has(q.turn)), { seat, turn: d.turn.n, what }] },
      rose: c => c.rose === d.turn.n,
      roseLast: c => c.rose === (d.last?.[c.holder] ?? d.turn.n - 1),
      healed: c => c.healed === d.turn.n,
      hitBefore: c => { const other = this.seats.find(s => s !== c.holder && !d.seats[s].out); return c.struck?.turn === ((other === undefined ? undefined : d.last?.[other]) ?? d.turn.n - 1) ? c.struck.n ?? 0 : 0 },
      played: what => (d.played?.[what] ?? 0) > 0,
      sent: () => (d.sent ?? []).flatMap(n => d.prints[n] ?? []),
      marks: c => (d.marks ?? []).filter(m => m.card === c.id && (m.turn ?? d.turn.n) === d.turn.n && (m.slot === undefined || m.slot === slot(c))).map(m => m.effect),
      unmark: (c, which) => { d.marks = d.marks?.filter(m => m.card !== c.id || !which(m.effect)) },
      mark: (c, after, effect, follows) => { (d.marks ??= []).push({ card: c.id, ...(follows ? {} : { slot: slot(c) }), ...(follows === 'evolves' ? { evolves: true as const } : {}), ...(follows === 'bench' ? { stage: true as const } : {}), turn: after === null ? null : d.turn.n + after, effect }) },
      opening: () => d.turn.n === 1 && this.seats.filter(s => !d.seats[s].out).length > 1,
      done: (seat, what) => !!d.done?.includes(`${seat} ${what}`),
      mean: (seat, what) => { (d.done ??= []).push(`${seat} ${what}`) },
      used: what => !!d.used?.includes(what),
      use: what => { (d.used ??= []).push(what) },
      lost: (seat, by) => { const l = d.lost?.[seat], other = by ?? this.seats.find(s => s !== seat && !d.seats[s].out), ago = other !== undefined && d.last?.[other] !== undefined ? d.last[other] : d.turn.n - 1; return l?.turn === ago ? l.cards.map(c => ({ print: d.prints[c.print], attack: !!c.attack })) : [] },
      standing: () => (d.standing ?? []).filter(m => (m.turn ?? d.turn.n) === d.turn.n),
      stand: (seat, after, effect, why, by) => { (d.standing ??= []).push({ seat, ...(by ? { by } : {}), why, turn: after === null ? null : d.turn.n + after, effect }) },
      recast: change => {
        const over = <T extends { effect: unknown }>(l: T[] | undefined, at: (m: T) => Parameters<typeof change>[1]) => l?.flatMap(m => { const effect = change(m.effect, at(m)); return effect === null ? [] : [{ ...m, effect }] })
        if (d.marks) d.marks = over(d.marks, m => ({ card: m.card })); if (d.standing) d.standing = over(d.standing, m => ({ seat: m.seat }))
      },
      beat: (c, how) => this.knockOut(o, c.holder, c, how),
      carry: (a, b, n) => { const worth = this.rules.worth[x.damage] ?? 1, k = Math.min(a.counters[x.damage] ?? 0, Math.round(n / worth)); if (!k || a === b) return; if (!(a.counters[x.damage] -= k)) delete a.counters[x.damage]; b.counters[x.damage] = Math.min(9999, (b.counters[x.damage] ?? 0) + k); say(a.holder, `: ${k * worth} damage goes from ${this.names([a])} to ${this.names([b])}, which now has ${b.counters[x.damage] * worth}`) },
      exchange: (c, id) => { const q = [deck, HAND, ...(discard ? [discard] : [])].flatMap(z => piles(c.holder)[z]).find(k => k.id === id); if (!q || q.owner !== c.owner) return; const was = this.names([c]); [c.print, q.print] = [q.print, c.print]; this.note(o, c, 'switch'); say(c.holder, `: ${this.names([c])} takes the place of ${was}`) },
      later: (c, how, by, victim) => { (d.came ??= []).push({ card: c.id, how, by: by.id, ...(victim ? { victim: victim.id } : {}) }) },
      leave: (c, to, alone, replacement, hold) => {
        const { x, z, holder: seat } = c, rest = alone ? d.table.filter(q => this.root(q) === c && q !== c && !q.under).map(q => q.id) : []
        if (rest.length) also(seat, { do: 'pile', ids: rest, zone: key.discard, at: 'top' })
        also(seat, { do: 'pile', ids: [c.id], zone: key[to], at: to === 'bottom' ? 'bottom' : 'top', all: true })
        if (replacement) also(seat, { do: 'place', moves: [{ id: replacement, x, z }], up: true })
        if (hold) (d.held ??= []).push(seat); else this.succeed(o, seat)
      },
      kept: name => d.saved?.[name],
      keep: (name, value) => { if (value === undefined) { if (d.saved) { delete d.saved[name]; if (!Object.keys(d.saved).length) delete d.saved } } else (d.saved ??= {})[name] = value },
      config: () => ours as unknown as Record<string, unknown>,
    }
  }
  /** Carries out a card that was just played, if all of its text is understood. Otherwise whoever played it does that, and is told so. */
  private carryCard(o: Outcome, seat: number) {
    const { ours } = this.rules, x = ours?.texts, d = this.data, code = this.code?.cards; if (!x || !code || d.setup || this.seat(seat).hidden || (d.turn.seat !== null && d.turn.seat !== seat)) return
    const fresh = o.moved.filter(({ card: c, from }) => c.zone === TABLE && from.zone === HAND && c.up && !c.on && c.holder === seat && slotOf({ ours: ours!, me: seat, seat: SEATS[seat] }, c) === x.slot)
    const hit = fresh[0]?.card; if (!hit) return
    const p = d.prints[hit.print], byHand = (why = '') => { (o.notes ??= []).push(`Do what ${p.name} says by hand${why && `: ${why}`}`) }; if (kindOf(ours!, p.fields).kind !== 'trainer' || !field(p, 'text')) return
    if (d.effect) return byHand(`${d.effect.name} is not done yet`)
    const play = code.read(p) ?? code.instead?.(seat, hit.id, this.desk(o)); if (!play) return byHand()
    const prints = fresh.map(({ card }) => d.prints[card.print]), rule = code.playGroup?.(p, prints)
    const group = rule ? fresh.filter(({ card }, i) => rule.same.includes(i)).map(({ card }) => card) : [hit]
    const e = code.begin({ seat, id: hit.id, name: p.name, text: field(p, 'text').split(' | ')[0], fromHand: true, ...(group.length > 1 ? { count: group.length } : {}) }, play, randomInt(1e6), this.desk(o)); if (typeof e === 'string') return byHand(e)
    if (group.length > 1) { e.count = group.length; e.also = group.filter(c => c.id !== hit.id).map(c => c.id) }
    // A Trainer with a key is told as an action once it is over, so its play is not shown on its own.
    if (battleKey(p)) { e.action = { id: randomUUID(), key: battleKey(p)!, seat, cue: { id: hit.id, kind: 'play', name: p.name, title: e.name, text: e.text }, source: snapOf(hit), outcomes: [] }; e.told = true; o.cues = o.cues?.filter(q => q.card !== hit || q.kind !== 'play') }
    d.effect = e; this.goOnWith(o, true)
  }
  /** Cards that just came into play, whose text may say that something happens then. Only what is played from the hand is `bench`, all else that comes there is `landed`. */
  private arrivals(o: Outcome, seat: number, how: 'bench' | 'evolve') {
    const { ours } = this.rules, d = this.data; if (!ours?.texts || !this.code?.cards?.arrives || d.setup || d.turn.seat !== seat || this.seat(seat).hidden) return
    const played = (from: string) => from === HAND && !(how === 'bench' && d.effect)
    for (const { card: c, from } of o.moved) if (c.zone === TABLE && (played(from.zone) || how === 'bench' && from.zone !== TABLE) && c.up && !c.on && c.holder === seat && (how === 'evolve' || slotOf({ ours, me: seat, seat: SEATS[seat] }, c) === ours.texts.bench)) (d.came ??= []).push({ card: c.id, how: played(from.zone) ? how : 'landed' })
  }
  /** Cards that were just attached from a hand, whoever did it: other cards may say that something happens then. */
  private fed(o: Outcome, own: boolean) {
    const { ours } = this.rules, d = this.data; if (!ours?.texts || !this.code?.cards?.arrives || d.setup || d.turn.seat === null || this.seat(d.turn.seat).hidden) return
    for (const { card: c, from } of o.moved) if (from.zone === HAND && c.zone === TABLE && c.up && c.on && !c.under && c.holder === d.turn.seat) { if (own) c.laid = d.turn.n; else delete c.laid; for (const id of [c.id, ...this.seats.flatMap(s => this.mons(s).map(m => m.card.id))]) (d.came ??= []).push({ card: id, how: 'fed', by: c.id }) }
  }
  /** Notices which cards came from the bench to the front, and forgets what belonged to conditions that are over. */
  private notice() {
    const { ours } = this.rules, d = this.data, x = ours?.texts; if (!x || d.setup) return
    for (const c of d.table) {
      if (c.deep && c.deep.turn !== c.turn) delete c.deep
      if (c.worse && !Object.keys(c.worse).some(k => c.counters[k])) delete c.worse
      if (c.on) continue; const slot = slotOf({ ours: ours!, me: c.holder, seat: SEATS[c.holder] }, c); if (slot === (c.was ?? null)) continue
      if (c.was === x.bench && slot === x.active) { c.rose = d.turn.n; if (d.turn.seat === c.holder && this.code?.cards?.arrives && !this.seat(c.holder).hidden) (d.came ??= []).push({ card: c.id, how: 'front' }) }
      if (c.was === x.active && slot === x.bench && d.turn.seat === c.holder && this.code?.cards?.arrives && !this.seat(c.holder).hidden) for (const s of this.seats) for (const { card: q } of this.mons(s)) (d.came ??= []).push({ card: q.id, how: 'back', by: c.id })
      if (slot) c.was = slot; else delete c.was
    }
  }
  /** Begins with the next one of them, once nothing else is carried out. */
  private welcome(o: Outcome) {
    const d = this.data; if (!d.effect && !d.setup && d.turn.seat !== null && this.rules.ours?.texts) this.code?.cards?.falls?.(this.desk(o))
    while (!d.effect && d.came?.length) {
      const { card, how, by, victim } = d.came.shift()!, c = d.table.find(q => q.id === card && !q.under && (!q.on || how === 'fed' || how === 'beaten') && this.open(q)); if (!c || c.holder !== d.turn.seat && how !== 'fed' && how !== 'beaten' && how !== 'back' && how !== 'heeded' || !this.mons(c.holder).some(m => m.card === this.root(c))) continue
      const e = this.code!.cards!.arrives!(c, how, randomInt(1e6), this.desk(o), d.table.find(q => q.id === by), d.table.find(q => q.id === victim)); if (!e) continue
      if ('byHand' in e) (o.notes ??= []).push(`Do what ${e.byHand} says by hand`); else { d.effect = e; this.goOnWith(o) }
    }
    if (d.came && !d.came.length) delete d.came
  }
  /** Goes on with the card until somebody is asked or it is done, and then puts it away. */
  private goOnWith(o: Outcome, fresh = false) {
    const e = this.data.effect; if (!e || !this.code!.cards!.run(e, this.desk(o))) return
    // Whose Active place was held open by this card is decided now that it is done.
    const { held } = this.data; if (held) { delete this.data.held; for (const s of held) this.succeed(o, s) }
    delete this.data.effect; if (e.action) { (o.actions ??= []).push(e.action); delete e.action }; if (e.attacked) this.attacked(); else if (e.ends) this.past()
    this.markJudge(true)
    if (e.spared) this.data.spared = true
    const twice = e.attacked && e.again; if (twice) this.data.again = e.seat
    // What somebody still gets for a card that was beaten comes before the next turn.
    if (e.ends && !twice) { const { came } = this.data; if (came) { this.data.came = came.filter(q => q.how === 'beaten' || q.how === 'back' || q.how === 'landed'); if (!this.data.came.length) delete this.data.came } if (!this.decided() && !this.over() && !this.halt(o, this.code!.words.turn)) if (this.pending() || this.data.came) this.data.halted = true; else this.goOn(o, e.seat, false) }
    // A play that waited for what other cards say goes on, or not if its card has left the hand.
    if (this.data.waiting) {
      const w = this.data.waiting; delete this.data.waiting
      const card = this.seat(w.seat).piles[HAND].find(c => c.id === w.card)
      if (card) {
        const r = this.act(w.seat, w.cmd, true)
        o.log.push(...r.log); o.moved.push(...r.moved); if (r.coins) (o.coins ??= []).push(...r.coins); if (r.shown) o.shown = r.shown; if (r.shuffled) o.shuffled = r.shuffled; if (r.passing) (o.passing ??= []).push(...r.passing); if (r.cues) (o.cues ??= []).push(...r.cues); if (r.actions) (o.actions ??= []).push(...r.actions); if (r.notes) (o.notes ??= []).push(...r.notes); if (r.reply) o.reply = r.reply
      } else {
        const d = this.data; for (const k of w.counts) (d.played ??= {})[k] = (d.played[k] ?? 0) + 1
        for (const i of w.sent) (d.sent ??= []).push(i)
      }
    }
    if (e.stays) return
    const { discard } = this.rules; if (!discard) return
    const cards = [e.card, ...e.also ?? []].flatMap(id => { const c = this.data.table.find(q => q.id === id); return c && c.holder === e.seat ? [c] : [] }); if (!cards.length) return
    // Putting the card away is not an action of its own.
    const quiet = this.quiet; this.quiet = true
    for (const c of cards) {
      // It has never been seen on the table when nobody had to be asked.
      if (fresh) (o.passing ??= []).unshift({ by: e.seat, from: 'their hand', cards: [c] })
      const label = this.code!.cards!.away?.(this.data.prints[c.print].fields), star = label && this.rules.zones.find(z => z.label === label); this.also(o, e.seat, { do: 'pile', ids: [c.id], zone: star ? star.key : discard, at: 'top', all: true })
    }
    this.quiet = quiet
  }
  /** There is no other attack this turn, and it is now in the phase for that, if there is one. */
  private attacked() { (this.data.played ??= {})[ATTACK] = 1; this.data.attacks = (this.data.attacks ?? 0) + 1; delete this.data.again; this.past() }
  /** Nothing else can be done in this turn. */
  private past() { const { turn } = this.data, at = this.rules.phases.findIndex(n => this.rules.ours?.phases?.[n]?.attack); if (at > turn.phase) turn.phase = at }
  /** Somebody has nothing left to play with, so there is no next turn. */
  private over() { return this.seats.some(s => !this.data.seats[s].out && this.data.seats[s].list.length > 0 && !this.mons(s).length) }
  /** Stops in the middle of a card. A deck that somebody may have looked through is shuffled. */
  private endEffect() { const e = this.data.effect; if (!e) return; delete this.data.effect; delete this.data.waiting; delete this.data.came; if (e.attacked) this.attacked(); for (const s of this.code!.cards!.shuffles(e)) if (this.data.seats[s]) this.mix(s, this.rules.deck) }

  // ---- Setting up a game with questions.
  private basic(c: GameCard) { return Object.entries(this.rules.ours!.setup!.basic).every(([f, p]) => new RegExp(p, 'i').test(field(this.data.prints[c.print], f.toLowerCase()))) }
  /** Where a card may be put down before the game begins, if anywhere. */
  private startAt(c: GameCard, second: boolean): ('active' | 'bench')[] | null {
    const said = this.code?.cards?.starts?.(this.data.prints[c.print], second)
    return said !== null && said !== undefined ? said : this.basic(c) ? ['active', 'bench'] : null
  }
  private canStart(c: GameCard) { return [true, false].some(second => !!this.startAt(c, second)?.length) }
  private beginSetup(o: Outcome) {
    delete this.data.setup; delete this.data.effect; const rules = this.code?.setup && this.rules.ours?.setup, d = this.data, seats = this.seats.filter(s => d.seats[s].list.length); if (!rules || !seats.length) return
    const poor = seats.filter(s => { const l = d.seats[s].piles[this.rules.deck]; return l.length <= rules.hand + rules.prizes.n || !l.some(c => this.canStart(c)) })
    if (poor.length || !this.prizeZone) { o.log.push({ text: `Set up by hand this time: ${poor.length ? `the deck of ${poor.map(seatName).join(' and ')} ${this.code!.words.setup.poor}` : this.code!.words.setup.noPrizes}` }); return }
    const before = this.code?.beforeCoin, precoin = !!before && seats.some(s => this.pile(s, this.rules.deck).slice(-rules.hand).some(c => !!before(this.data.prints[c.print])))
    if (precoin) { d.setup = { winner: -1, first: null, precoin: true, seats: Object.fromEntries(seats.map(s => [s, { ...this.code!.setup!.begin(), redrawn: 0 }])) }; this.settle(o); return }
    const winner = seats.length === 2 ? (this.coin() ? seats[0] : seats[1]) : seats.length === 1 ? seats[0] : seats[randomInt(seats.length)]
    d.setup = { winner, first: seats.length === 1 ? winner : null, seats: Object.fromEntries(seats.map(s => [s, { ...this.code!.setup!.begin(), redrawn: 0 }])) }
    if (seats.length > 1) o.log.push({ seat: winner, text: 'wins the coin flip and says who begins', sound: 'flipcoin' })
    this.settle(o)
  }
  private get prizeZone() { return this.rules.zones.find(z => !z.shared && z.label === this.rules.ours?.setup?.prizes.zone)?.key }
  private subject(o: Outcome, seat: number, value = 0): SetupSubject {
    const rules = this.rules.ours!.setup!, d = this.data, { piles } = this.seat(seat), mat = { ours: this.rules.ours!, me: seat, seat: SEATS[seat] }, say = this.code!.words.setup
    const draw = (n: number) => { if (piles[this.rules.deck].length) this.also(o, seat, { do: 'draw', n }) }
    const second = () => seat !== d.setup!.first
    return {
      seat, value, setup: d.setup!, name: seatName, draw, deal: () => draw(rules.hand), basic: () => piles[HAND].some(c => !!this.startAt(c, second())?.length),
      fault: () => {
        const own = d.table.filter(c => c.holder === seat && !this.isToken(c)), active = own.filter(c => slotOf(mat, c) === rules.active).length
        if (own.some(c => !this.startAt(c, second()))) return say.notBasic
        if (own.some(c => !this.startAt(c, second())!.includes(slotOf(mat, c) === rules.active ? 'active' : 'bench'))) return say.wrong
        return active === 1 ? null : active ? say.many : say.none
      },
      redraw: () => {
        this.also(o, seat, { do: 'show', zone: HAND, to: null })
        this.also(o, seat, { do: 'hand', to: this.rules.deck, at: 'shuffle' }); o.moved = []; draw(rules.hand)
      },
      // Somebody may have laid them out already.
      prizes: () => { const n = rules.prizes.n - piles[this.prizeZone!].length; if (n > 0 && piles[this.rules.deck].length) this.also(o, seat, { do: 'transfer', from: this.rules.deck, pick: 'top', to: this.prizeZone!, at: 'top', up: false, n }) },
      front: who => { const mat = { ours: this.rules.ours!, me: who, seat: SEATS[who] }, c = d.table.find(c => c.holder === who && !c.on && !this.isToken(c) && slotOf(mat, c) === rules.active); return c ? this.data.prints[c.print] : null },
      precoin: (who = seat) => {
        const hook = this.code?.beforeCoin; if (!hook) return []
        const seen = new Set<string>(), out: { id: string; name: string; only: number }[] = []
        for (const c of [...this.seat(who).piles[HAND]].reverse()) { const p = this.data.prints[c.print], said = hook(p); if (!said) continue; const key = p.name.toLowerCase(); if (seen.has(key)) continue; seen.add(key); out.push({ id: c.id, name: p.name, only: said.only }) }
        return out
      },
      playPrecoin: id => {
        const c = piles[HAND].find(q => q.id === id); if (!c || !piles[HAND].includes(c)) return
        const name = this.data.prints[c.print].name, discard = this.rules.discard!
        this.move([c], discard, (l, m) => l.push(...m), o, this.home(discard)); o.log.push({ ...this.line(`plays ${name}`), seat })
      },
      flipCoin: among => {
        const w = among.length === 2 ? (this.coin() ? among[0] : among[1]) : among[randomInt(among.length)]
        if (among.length > 1) o.log.push({ seat: w, text: 'wins the coin flip and says who begins', sound: 'flipcoin' }); return w
      },
      say: text => { o.log.push({ text }) },
    }
  }
  /** Lets everybody go on as far as they can without an answer, and begins the game once all are ready. */
  private settle(o: Outcome) {
    const { setup } = this.data; if (!setup) return
    const all = Object.keys(setup.seats).map(Number); let again = true
    while (again) again = all.map(s => this.code!.setup!.settle(setup.seats[s], this.subject(o, s), this.trace, () => `seat ${s + 1}`)).some(Boolean)
    if (!all.every(s => this.code!.setup!.place(setup.seats[s]).kind === 'end')) return
    delete this.data.setup
    for (const s of all) { const down = this.data.table.filter(c => c.holder === s && !c.up); if (down.length) this.also(o, s, { do: 'flip', ids: down.map(c => c.id) }) }
    this.startTurn(o, setup.first!)
  }
  // ---- Cards that have taken all they can. Nothing about them is saved but what was answered: lowering the damage takes the question away as well.
  private hiddenMon(c: GameCard) { return !c.up && !c.on && !c.under && c.zone === TABLE && !!this.code?.cards?.mon?.(c, this.desk({ log: [], moved: [] })) }
  private mons(seat: number) {
    const { ours } = this.rules, x = ours?.texts; if (!ours || !x) return []
    return this.data.table.filter(c => c.holder === seat && !c.on && ((this.open(c) && !!ours.vitals?.kinds.includes(kindOf(ours, this.data.prints[c.print].fields).kind ?? '')) || this.hiddenMon(c))).map(card => ({ card, active: slotOf({ ours, me: seat, seat: SEATS[seat] }, card) === x.active }))
  }
  private damageOn(c: GameCard) { const x = this.rules.ours!.limit!.counter; return (c.counters[x] ?? 0) * (this.rules.worth[x] ?? 1) }
  /** What it can take now, or null if that is what is printed on it. */
  private changed(c: GameCard): number | null {
    const { ours } = this.rules, code = this.code?.cards; if (!code?.limit || !ours?.texts || !ours.limit || !ours.vitals || c.on || c.zone !== TABLE || !this.open(c)) return null
    const printed = kindOf(ours, this.data.prints[c.print].fields).limit, now = printed ? code.limit(c, this.desk({ log: [], moved: [] })) : 0; return now && now !== printed ? now : null
  }
  private limitOf(c: GameCard) { return this.changed(c) ?? kindOf(this.rules.ours!, this.data.prints[c.print].fields).limit }
  private beaten(seat?: number): GameCard[] {
    const { ours } = this.rules, { data: d } = this; if (!ours?.texts || !ours.limit || !this.code?.prizes || d.turn.seat === null || d.setup) return []
    return (seat === undefined ? this.seats : [seat]).flatMap(s => this.mons(s)).map(m => m.card).filter(c => { const hp = this.limitOf(c), n = this.damageOn(c); return !!hp && n >= hp && c.spared !== n })
  }
  /** Those on the bench, for a player who lost the one in front and has not got a new one yet. */
  private heirs(seat: number) { const { fallen, chooser } = this.data; for (const s of fallen ?? []) if ((chooser?.[s] ?? s) === seat) { const l = this.orphans(s); if (l.length) return l } return [] }
  private orphans(seat: number) { const all = this.data.fallen?.includes(seat) && this.data.seats[seat] ? this.mons(seat) : []; return all.some(m => m.active) ? [] : all.map(m => m.card) }
  private halt(o: Outcome, what: string) {
    const all = this.beaten(); if (!all.length) return false
    this.data.halted = true; o.log.push(this.line(`: ${this.code!.words.beaten.waits(what, all.map(c => this.names([c])))}`)); return true
  }
  private fallAsks(seat: number): { title: string; text: string; hint?: string; choices: { port: string; label: string }[]; cards?: { card: GameCard; ok: boolean }[]; least?: number; most?: number } | null {
    const [c] = this.beaten(seat), heirs = this.heirs(seat); if (!c && !heirs.length) return null
    const { beaten, next } = this.code!.words
    if (c) return { title: this.data.prints[c.print].name, text: beaten.text(this.damageOn(c)), choices: [{ port: 'out', label: beaten.out }, { port: 'stays', label: beaten.stays }] }
    return { title: next.title, text: next.text, hint: next.hint, choices: [{ port: 'pick', label: 'Choose' }], cards: heirs.map(card => ({ card, ok: true })), least: 1, most: 1 }
  }
  private get fallStep() { return 2_000_000 + (this.data.falls ?? 0) }
  private answerFall(o: Outcome, seat: number, a: { step: number; port: string; ids?: string[] }) {
    const q = this.fallAsks(seat); if (!q || a.step !== this.fallStep || !q.choices.some(c => c.port === a.port)) return
    const [c] = this.beaten(seat), to = q.cards?.find(k => a.ids?.length === 1 && k.card.id === a.ids[0])?.card; if (!c && !to) return
    this.data.falls = ((this.data.falls ?? 0) + 1) % 1_000_000
    if (!c) this.promote(o, to!.holder, to!); else if (a.port === 'stays') { c.spared = this.damageOn(c); o.log.push(this.line(`: ${this.code!.words.beaten.stayed(this.names([c]), c.spared)}`)) } else this.knockOut(o, seat, c)
  }
  private promote(o: Outcome, seat: number, c: GameCard) {
    const { ours } = this.rules, at = ours!.slots.find(s => s.key === ours!.texts!.active)!.at; this.also(o, seat, { do: 'place', moves: [{ id: c.id, ...toTable(SEATS[seat], ...at) }] })
    o.log.push({ ...this.line(`: ${this.code!.words.next.came(this.names([c]))}`), seat }); this.data.fallen = this.data.fallen?.filter(s => s !== seat); if (this.data.chooser) delete this.data.chooser[seat]
  }
  private knockOut(o: Outcome, seat: number, c: GameCard, how?: { stays?: true; plain?: true }) {
    const d = this.data, print = d.prints[c.print], text = field(print, 'text'), others = this.seats.filter(s => s !== seat && !d.seats[s].out), taker = others.length === 1 ? others[0] : d.turn.seat !== seat ? d.turn.seat : null
    const s = c.struck, hit = s && s.turn === d.turn.n && s.damage === this.damageOn(c) ? this.cards().find(q => q.id === s.by) ?? null : null, own = this.code!.prizes!(text), front = this.mons(seat).some(m => m.card === c && m.active), depart = how?.stays || how?.plain ? null : this.code!.cards?.departs?.(c, hit, this.desk(o)), n = depart?.free ? 0 : this.code!.cards?.spoils?.(c, hit, own, this.desk(o)) ?? own, binned = this.code!.cards?.prizeTo?.(c, hit, this.desk(o)) ?? null, { beaten } = this.code!.words
    if (!d.turn.between) { const all = d.lost ??= {}; if (all[seat]?.turn !== d.turn.n) all[seat] = { turn: d.turn.n, cards: [] }; all[seat].cards.push({ print: c.print, ...(hit && hit.holder !== seat ? { attack: true as const } : {}) }) }
    const cardTo = depart?.card ?? 'discard', attachedTo = depart?.attached ?? 'discard', keyOf = (to: 'discard' | 'lost' | 'deck') => to === 'deck' ? this.rules.deck : (to === 'lost' ? this.rules.zones.find(z => z.label === this.code?.cards?.lost)?.key : undefined) ?? this.rules.discard ?? this.rules.deck
    o.log.push({ ...this.line(`: ${beaten.gone(this.names([c]))}`), seat })
    if (!how?.stays) {
      if (cardTo === attachedTo) this.also(o, seat, { do: 'pile', ids: [c.id], zone: keyOf(cardTo), at: 'top', all: true })
      else {
        const on = d.table.filter(a => a.on === c.id), rest = on.filter(a => !a.under).map(a => a.id), under = on.filter(a => a.under).map(a => a.id)
        if (rest.length) this.also(o, seat, { do: 'pile', ids: rest, zone: keyOf(attachedTo), at: 'top' })
        this.also(o, seat, { do: 'pile', ids: [...under, c.id], zone: keyOf(cardTo), at: 'top' })
      }
      if (cardTo === 'deck' || attachedTo === 'deck') this.also(o, seat, { do: 'shuffle', zone: this.rules.deck })
    }
    const f = this.flowOf(true)!, id = f.next = (f.next ?? 0) + 1
    if (n > 0) (f.prizes ??= []).push({ id, taker, n, binned, others: others.length })
    if (!how?.stays) (f.promote ??= []).push({ id, seat, front })
    f.judge = true; f.acted = true
  }
  /** Somebody may have lost the card in the place in front: another one takes it. */
  private succeed(o: Outcome, seat: number, won = false, beaten = false) {
    const d = this.data, left = this.mons(seat), others = this.seats.filter(s => s !== seat && !d.seats[s].out); this.markJudge(true); if (left.some(m => m.active)) return
    if (!left.length) { delete d.halted; const f = this.flowOf(true); if (f) f.none = [...(f.none ?? []), { seat, others: others.length }]; return }
    if (left.length === 1) this.promote(o, seat, left[0].card); else { d.fallen = [...new Set([...d.fallen ?? [], seat])]; const by = beaten ? this.code!.cards?.heirsBy?.(seat, this.desk(o)) ?? null : null; if (by !== null) (d.chooser ??= {})[seat] = by }
  }
  /** Goes on with a turn that was held up, once nobody has to answer any more. */
  private resume(o: Outcome) {
    const d = this.data; if (d.fallen && !d.fallen.some(s => this.orphans(s).length)) { delete d.fallen; delete d.chooser }
    if (d.endWait && !this.pending()) {
      const w = d.endWait; delete d.endWait
      if (w.at === 'phase') this.goOn(o, w.seat, w.ending, w.phase); else this.nextTurn(o, w.seat)
      return
    }
    if (d.halted && !this.pending()) { delete d.halted; if (d.turn.seat !== null && this.nextSeat(d.turn.seat, 1) !== null) this.goOn(o, d.turn.seat, false) }
  }
  private stopSetup(o: Outcome) {
    if (this.data.effect) { o.log.push({ text: `ends the questions. Do the rest of ${this.data.effect.name} by hand` }); this.endEffect() }
    delete this.data.waiting
    if (this.data.setup) { delete this.data.setup; o.log.push({ text: 'ends the questions. Set up the rest by hand' }) }
    for (const c of this.beaten()) c.spared = this.damageOn(c); delete this.data.fallen; delete this.data.chooser
  }
  /** What a player is asked, and whom the setup waits for. Others only learn that somebody has to answer, not what. Names are still seat numbers. */
  asked(viewer: number | null): AskedCards | null {
    const config = this.configuration, guidance = formatsOf(this.rules.ours?.extends)
    if (config?.turns && guidance?.turns) return guidance.turns.ask(config, this.turnTable({ log: [], moved: [] }), viewer)
    if (config?.opening && guidance?.opening) return guidance.opening.ask(config, this.openingTable({ log: [], moved: [] }), viewer)
    const { effect: e } = this.data, now = e && this.code!.cards!.asks(e, this.desk({ log: [], moved: [] }))
    if (e && now) { const { seat, text, ...q } = now; return { question: seat === viewer ? { step: e.step, title: e.name, text: e.text, hint: text, ...q } : null, card: e.name, waiting: seat === viewer ? [] : [seatName(seat)] } }
    const f = this.flowOf(), pick = f?.pick
    if (pick) {
      const q = viewer === pick.seat ? this.rewardAsk(pick) : null
      return { question: q, card: q?.title ?? null, waiting: viewer === pick.seat ? [] : [seatName(pick.seat)] }
    }
    const { setup } = this.data; if (!setup) {
      const falls = this.around(this.seats.filter(s => this.fallAsks(s))); if (!falls.length) return null
      const beaten = falls.filter(s => this.beaten(s).length), active = beaten.length ? falls : falls.slice(0, 1)
      const q = viewer !== null && this.data.seats[viewer] && active.includes(viewer) ? this.fallAsks(viewer) : null
      const { title, text, ...rest } = q ?? { title: '', text: '' }; return { question: q && { step: this.fallStep, title, text, ...rest as { choices: { port: string; label: string }[] } }, card: this.beaten().map(c => this.data.prints[c.print].name)[0] ?? this.code!.words.next.because, waiting: falls.filter(s => s !== viewer).map(seatName) }
    }
    const asks = (s: number) => { const p = this.code!.setup!.place(setup.seats[s]); return p.kind === 'ask' ? p : null }, p = viewer !== null && setup.seats[viewer] ? asks(viewer) : null, s = p && this.subject({ log: [], moved: [] }, viewer!)
    return { question: p && s ? { step: setup.seats[viewer!].step, title: p.title, text: p.text(s), choices: p.choices(s) } : null, card: null, waiting: Object.keys(setup.seats).map(Number).filter(q => q !== viewer && asks(q)).map(seatName) }
  }

  /** What cards say happens at the end of a turn, before anything happens between turns. False while a card waits for an answer. */
  private runEnding(o: Outcome): boolean {
    const { ours } = this.rules; if (!ours?.texts) return true
    for (let n = 0; n < 200; n++) {
      const e = this.code?.cards?.ending?.(this.desk(o)); if (!e) return true
      this.data.effect = e; this.goOnWith(o); if (this.data.effect) return false
    }
    throw new Error('The end of the turn does not come to an end')
  }
  /** What counters such as Poison add to the cards in their slot before the next turn. Whatever follows from it is up to the players. */
  private between(o: Outcome) {
    if (this.data.turn.between) return
    this.data.turn.between = true
    const { ours, worth, cardActions } = this.rules, { between } = this.books; if (!ours) return
    if (between.rules.length) for (const q of this.data.table) {
      const s: BetweenTurns = { card: q, slot: slotOf({ ours, me: q.holder, seat: SEATS[q.holder] }, q), out: !!this.data.seats[q.holder]?.out, add: [] }
      between.run(s, this.trace, () => `${this.data.prints[q.print].name} of seat ${q.holder + 1}`); if (!s.add.length) continue
      for (const b of s.add) { const n = q.worse?.[b.by]; if (n) b.amount = n }
      for (const b of s.add) q.counters[b.counter] = Math.min(9999, (q.counters[b.counter] ?? 0) + b.amount / (worth[b.counter] ?? 1))
      const now = [...new Set(s.add.map(b => b.counter))].map(k => `${counterName(cardActions, k)} ${q.counters[k] * (worth[k] ?? 1)}`).join(' and ')
      o.log.push(this.line(`: between turns, ${this.names([q])} of ${seatName(q.holder)} takes ${s.add.map(b => `${b.amount} from ${counterName(cardActions, b.by)}`).join(' and ')} and now has ${now}`))
    }
    if (ours.texts) this.code?.cards?.between?.(this.desk(o))
  }
  private remained(o: Outcome) { if (this.rules.ours?.texts) this.code?.cards?.remained?.(this.desk(o)) }
  /** What follows when a card comes onto the table, whichever way it went: a button, by hand or from the pile. */
  private intoPlay(o: Outcome, free: boolean) {
    const { intoPlay } = this.books; if (!intoPlay.rules.length) return
    for (const { card, from } of o.moved) if (cameIntoPlay(card, from.zone)) {
      const s: IntoPlay = { card, from: from.zone, free, tax: 0 }; intoPlay.run(s, this.trace, () => `${this.data.prints[card.print].name} from ${from.zone}`)
      if (s.tax) { card.tax = Math.min(9999, (card.tax ?? 0) + s.tax); o.log.push(this.line(`: ${this.rules.ours!.tax!.label} of ${this.names([card], [this.isPublic(this.zone(from.zone))])} is now ${card.tax}`)) }
    }
  }

  /** Whose turn comes after (1) or before (-1) that of a seat, among the players still in. Null when everybody is out. */
  private nextSeat(from: number, step: number): number | null {
    const ring = clockwise(this.seats), at = ring.indexOf(from), n = ring.length
    return ring.map((_, i) => ring[(at + step * (i + 1) + n * 2) % n]).find(s => !this.data.seats[s].out) ?? null
  }

  // ---- What a player may play.
  /** The cards of a command that count as played, one after the other as if those before were played already. Hidden ones tell nobody what they are, so they are left out. */
  private plays(seat: number, c: Command, trace = this.trace): CardPlayed[] {
    const d = this.data, ours = this.rules.ours!, { turn } = d, print = (q: GameCard) => d.prints[q.print], kind = (q: GameCard) => kindOf(ours, print(q).fields).kind ?? ''
    const alive = this.seats.filter(s => !d.seats[s].out).length, played = { ...d.played }, extra = new Map<string, string[]>(), went = [...d.went ?? []]; let inPlay = d.table.filter(q => q.holder === seat && !q.on && ours.vitals?.kinds.includes(kind(q))).length
    const maxInPlay = this.code?.cards?.bench ? 1 + this.code.cards.bench(seat, this.desk({ log: [], moved: [] })) : undefined
    const desk = () => this.desk({ log: [], moved: [] })
    const onto = c.do === 'attach' && c.to ? d.table.find(q => q.id === c.to) : undefined, to = onto && this.root(onto)
    const together = to ? this.code?.cards?.together?.(this.mine(seat, c.do === 'attach' ? c.ids : []).filter(q => q.zone === HAND), to, desk()) ?? null : null
    const allowance = this.code?.cards?.allowance?.(seat, desk())
    const one = (q: GameCard, as: CardPlayed['as'], host: GameCard | null = null, lies: string[] = []): CardPlayed => {
      const on = host && (extra.get(host.id) ?? d.table.filter(a => a.on === host.id && !a.under).map(a => this.code?.cards?.countsAs?.(a, desk()) ?? kind(a))); if (host) extra.set(host.id, [...on!, kind(q)])
      const again = host && as === 'attach' ? [...new Set([...(this.code?.cards?.twice?.(host, desk()) ? went.flatMap(w => (w.on === host.id ? [w.what] : [])) : []), ...(q.zone === HAND && together ? together : [])])] : []
      const extraHost = host && as === 'evolve' && q.zone === HAND && this.code?.cards?.extraHost?.(host, q, desk())
      const early = host && as === 'evolve' && this.code?.cards?.evolves?.(host, desk(), q)
      const s: CardPlayed = {
        seat, name: print(q).name, fields: print(q).fields, kind: kind(q), from: kindOf(ours, print(q).fields).from ?? null, as, fresh: q.zone === HAND, lies, own: turn.seat === seat, first: turn.n <= alive, begins: turn.n === 1 && alive > 1,
        onto: host && { ...(m => (m === null ? {} : { most: m }))(this.code?.cards?.holds?.(host, kind(q), desk()) ?? null), name: print(host).name, fields: print(host).fields, fresh: host.since === turn.n, has: on!, ...(again.length ? { again } : {}), ...(extraHost ? { extraHost: true as const } : {}), ...(early ? { early: true as const } : {}) }, busy: this.pending(), inPlay, ...(maxInPlay === undefined ? {} : { maxInPlay }), played: { ...played }, ...(allowance && Object.keys(allowance).length ? { allowance } : {}), why: [], counts: [],
      }
      this.books.play.run(s, trace, () => `${s.name} of seat ${seat + 1}`); for (const k of s.counts) { played[k] = (played[k] ?? 0) + 1; if (host && as === 'attach') went.push({ on: host.id, what: k }) } if (as === 'put') inPlay++; return s
    }
    const hand = (ids: string[]) => this.mine(seat, ids, HAND)
    switch (c.do) {
      case 'place': return c.up ? hand(c.moves.map(m => m.id)).map(q => one(q, 'put')) : []
      case 'attach': { const to = d.table.find(q => q.id === c.to), host = to && this.root(to); return host ? this.mine(seat, c.ids).filter(q => q !== host && q.on !== host.id && [HAND, TABLE].includes(q.zone)).map(q => one(q, 'attach', host)) : [] }
      case 'evolve': { const to = d.table.find(q => q.id === c.on), host = to && this.root(to); return host?.holder === seat ? hand([c.id]).map(q => one(q, 'evolve', host)) : [] }
      case 'pile': { const z = this.rules.zones.find(q => q.key === c.zone); const cs = hand(c.ids), pair = cs.length === 2 && this.mate(cs[0], [cs[1]]); return z && this.inPlay(z) ? (pair ? [cs[0]] : cs).map(q => one(q, 'share', null, d.shared[z.key].map(a => print(a).name))) : [] }
      default: return []
    }
  }
  private pending(): string | null {
    const { effect: e } = this.data; if (e) return `${e.name} is not done yet`
    const f = this.flowOf(); if (f?.pick) return this.code?.words.prize.pending ?? 'A card has to be chosen first'
    if (this.flowBusy()) return this.code?.words.prize.pending ?? 'The Knock Outs are not finished'
    const [c] = this.beaten(); if (c) return this.code!.words.beaten.pending(this.data.prints[c.print].name)
    return this.data.fallen?.some(s => this.orphans(s).length) ? this.code!.words.next.pending : null
  }

  /** The cards of a command that count as played, and every reason against it. Nothing is changed. */
  private against(seat: number, c: Command, trace = this.trace): { all: CardPlayed[]; why: string[] } {
    const d = this.data, all = d.turn.seat !== null && !d.setup && d.seats[seat] && this.books.play.rules.length ? this.plays(seat, c, trace) : [], bars = this.code?.cards?.bars
    return { all, why: [...new Set([...all.flatMap(s => s.why), ...(bars && this.rules.ours?.texts ? all.filter(s => s.fresh).flatMap(s => bars(seat, s, this.desk({ log: [], moved: [] }), s.as === 'attach' && c.do === 'attach' ? this.root(d.table.find(q => q.id === c.to)!) : s.as === 'evolve' && c.do === 'evolve' ? this.root(d.table.find(q => q.id === c.on)!) : undefined) ?? []) : [])])] }
  }
  /** What a player can do with each card now, by the rules: the cards in their hand that can be played, and those in play that can attack or have an ability
   *  that can be used. `cards` gives the type of each of them. Only that player may be told. None in games without limits, as nobody knows it there. */
  availability(seat: number): { cards: Record<string, string>; options: Record<string, CardActionAvailability> } {
    const d = this.data, { ours, discard } = this.rules, s = d.seats[seat], cards: Record<string, string> = {}, options: Record<string, CardActionAvailability> = {}
    if (!ours || !s || s.out || d.setup || d.turn.seat !== seat || !this.books.play.rules.length || this.pending()) return { cards, options }
    const put = (q: GameCard, type: string, part: Partial<CardActionAvailability>) => { cards[q.id] = type; options[q.id] = { ...(options[q.id] ?? { play: [], activate: [], attack: [] }), ...part } }
    // These are only questions, so they do not belong with the rules that were carried out.
    const quiet = new Trace(), known = new Map<number, Way[]>(), hosts = this.hosts(seat), desk = this.desk({ log: [], moved: [] })
    // Cards are played before the attack, and none says otherwise.
    for (const q of this.attacking() ? [] : s.piles[HAND]) {
      const p = d.prints[q.print], kind = kindOf(ours, p.fields).kind ?? ''; let ways = known.get(q.print)
      if (!ways) known.set(q.print, ways = this.playWays(seat, q, kind, hosts, quiet))
      if (ways.length) put(q, typeOf(ours.themes, p, kind), { play: ways.map(w => (w.button ? { label: w.label, button: w.button } : { label: w.label, command: w.make(q.id) })) })
    }
    const code = this.code?.cards, attack = this.attacking(), can = !attack || !d.played?.[ATTACK] || d.again === seat
    if (!ours.texts || !code || s.hidden) return { cards, options }
    // Abilities come before the attack, so in its phase only those shine that are used instead of one, and only while nobody has attacked.
    const atks = attack && can ? code.attackOptions?.(seat, desk) ?? [] : [], acts = code.abilityOptions?.(seat, desk) ?? [], usable = attack ? (can ? acts.filter(o => o.instead) : []) : acts
    const mine = this.mons(seat).map(m => m.card), others = [...desk.all().filter(q => q.zone !== TABLE), ...s.piles[HAND], ...(discard ? s.piles[discard].slice(-1) : [])]
    for (const q of attack ? mine : [...mine, ...others]) {
      const a = atks.filter(o => o.id === q.id), b = usable.filter(o => o.id === q.id)
      if (!a.length && !b.length) continue
      const p = d.prints[q.print], shown = (o: CardOption) => { const { id: _i, key: _k, instead: _n, ...rest } = o; return rest }
      // With one option of a sort the command needs no key, so that the usual question still confirms it.
      put(q, typeOf(ours.themes, p, kindOf(ours, p.fields).kind ?? ''), {
        attack: a.map(o => ({ ...shown(o), command: { do: 'attack', id: q.id, ...(a.length === 1 ? {} : { key: o.key }) } })),
        activate: b.map(o => ({ ...shown(o), command: { do: 'ability', id: q.id, ...(b.length === 1 ? {} : { key: o.key }) } })),
      })
    }
    return { cards, options }
  }
  /** The cards a player can do something with now, and the type of each. See `availability`. */
  playable(seat: number): Record<string, string> { return this.availability(seat).cards }
  /** Whether the turn is in the phase for attacks. */
  private attacking() { return !!this.rules.ours?.phases?.[this.rules.phases[this.data.turn.phase]]?.attack }
  /** The cards in play that a card can be attached or evolved onto. A name shared by several is told apart by where each lies. */
  private hosts(seat: number): Host[] {
    const d = this.data, { ours } = this.rules, vit = !!ours?.vitals, all = vit ? this.mons(seat).filter(m => this.open(m.card)).map(m => ({ card: m.card, where: m.active ? 'active' : '' })) : d.table.filter(q => q.holder === seat && !q.on).map(card => ({ card, where: '' }))
    let bench = 0; const named = all.map((h, i) => ({ card: h.card, name: d.prints[h.card.print].name.replace(/ \([^()]*\)$/, ''), where: vit ? (h.where || `bench ${++bench}`) : `card ${i + 1}` }))
    return named.map(h => ({ card: h.card, label: named.filter(o => o.name === h.name).length > 1 ? `${h.name} (${h.where})` : h.name }))
  }
  /** Whether a slot that the card would go to is full of the own cards that are not attached. Only a slot that matters in the game is checked. */
  private fullSlot(seat: number, key?: string): boolean {
    const { ours } = this.rules, slot = ours?.slots.find(s => s.key === key); if (!ours || !slot?.position) return false
    return this.data.table.filter(c => c.holder === seat && !c.on && slotOf({ ours, me: seat, seat: SEATS[seat] }, c) === key).length >= slot.max
  }
  /** The ways a card of the hand can be played, all of them that are legal. A place that is full is left out unless that leaves no way at all. Nothing if the card is idle. */
  private playWays(seat: number, q: GameCard, kind: string, hosts: Host[], quiet: Trace): Way[] {
    const { ours } = this.rules, legal = this.ways(ours!.hand[kind] ?? ours!.hand.other ?? [], hosts).filter(w => { const { all, why } = this.against(seat, w.make(q.id), quiet); return all.length > 0 && !why.length })
    if (!legal.length || this.idle(seat, q, kind)) return []
    const open = legal.filter(w => !this.fullSlot(seat, w.slot)); return open.length ? open : legal
  }
  /** What the buttons of a card in the hand would ask for, on every card it could go on. Each way is listed once. */
  private ways(buttons: Button[], hosts: Host[]): Way[] {
    const seen = new Set<string>()
    return buttons.flatMap(b => [b.do ?? []].flat().flatMap((play): Way[] => {
      if ('place' in play) return play.down ? [] : [{ label: b.label, button: b, slot: play.place, make: (id: string): Command => ({ do: 'place', moves: [{ id, x: 0, z: 0 }], up: true }) }]
      if ('attach' in play) return hosts.map(h => ({ label: `Attach to ${h.label}`, make: (id: string): Command => ({ do: 'attach', ids: [id], to: h.card.id }) }))
      if ('evolve' in play) return hosts.map(h => ({ label: `Evolve ${h.label}`, make: (id: string): Command => ({ do: 'evolve', id, on: h.card.id }) }))
      if ('replace' in play) { const z = this.rules.zones.find(z => z.label === play.replace); return z ? [{ label: b.label, button: b, make: (id: string): Command => ({ do: 'pile', ids: [id], zone: z.key, at: 'top' }) }] : [] }
      return []
    })).filter(w => { const k = `${w.label}\n${JSON.stringify(w.make(''))}`; return !seen.has(k) && !!seen.add(k) })
  }
  /** Whether what a card says could not even begin, such as when its price cannot be paid. With more than one opponent the players do it by hand, so nobody knows. */
  private idle(seat: number, q: GameCard, kind: string): boolean {
    const d = this.data, code = this.code?.cards, p = d.prints[q.print]; if (!code || !this.rules.ours?.texts || kind !== 'trainer' || this.seats.filter(s => !d.seats[s].out).length !== 2) return false
    const play = code.read(p), hand = this.seat(seat).piles[HAND], rule = code.playGroup?.(p, hand.map(c => d.prints[c.print])), same = rule ? rule.same.map(i => hand[i]).filter(c => c !== q) : [], desk = this.desk({ log: [], moved: [] })
    // Some are played together with others of the same name, and there have to be enough of them.
    const pairs = [...(rule?.must ? [] : [1]), ...(rule && same.length + 1 >= rule.n ? [rule.n] : [])]; if (!pairs.length) return true
    // Once they are played they are not in the hand any more, so they cannot pay for themselves.
    return !!play && pairs.every(n => { const gone = [q, ...same.slice(0, n - 1)], after: CardTable = { ...desk, pile: (who, zone) => (who === seat && zone === 'hand' ? desk.pile(who, zone).filter(c => !gone.includes(c)) : desk.pile(who, zone)) }
      return typeof code.begin({ seat, id: q.id, name: p.name, text: field(p, 'text').split(' | ')[0], fromHand: true, ...(n > 1 ? { count: n } : {}) }, play, 0, after) === 'string' })
  }
  /** Adds the cards that a card of the hand is played together with, and refuses counts that its text does not allow. */
  private gather(seat: number, c: Command): Command {
    if (c.do !== 'place' || c.up === false || this.data.setup || this.data.turn.seat === null) return c
    const { ours } = this.rules, x = ours?.texts; if (!ours || !x) return c
    const hand = this.seat(seat).piles[HAND], prints = hand.map(q => this.data.prints[q.print])
    const slotOfMove = (m: { x: number; z: number }) => slotOf({ ours, me: seat, seat: SEATS[seat] }, { zone: TABLE, holder: seat, x: m.x, z: m.z })
    const extra: typeof c.moves = [], seen = new Set<string>()
    for (const m of c.moves) {
      if (seen.has(m.id)) continue
      const card = hand.find(q => q.id === m.id); if (!card || slotOfMove(m) !== x.slot) continue
      const rule = this.code?.cards?.playGroup?.(this.data.prints[card.print], prints); if (!rule) continue
      const ids = new Set(rule.same.map(i => hand[i]?.id).filter((id): id is string => !!id))
      const chosen = c.moves.filter(q => q.id !== undefined && ids.has(q.id) && slotOfMove(q) === x.slot)
      for (const q of chosen) seen.add(q.id)
      let added = 0
      if (rule.must) for (const h of [...hand].reverse()) {
        if (chosen.length + added >= rule.n) break
        if (ids.has(h.id) && !chosen.some(q => q.id === h.id) && !extra.some(q => q.id === h.id)) { extra.push({ id: h.id, x: m.x, z: m.z }); added++ }
      }
      const total = chosen.length + added
      if (rule.must ? total > rule.n : total !== 1 && total !== rule.n) throw new Refused('Those cards cannot be played together')
    }
    return extra.length ? { ...c, moves: [...c.moves, ...extra] } : c
  }

  /** Carries out what a player asked for, or throws `Refused` without changing anything. */
  act(seat: number, c: Command, answered = false): Outcome {
    const config = this.configuration
    if (config?.turns) {
      const turns = formatsOf(this.rules.ours?.extends)?.turns, o: Outcome = { log: [], moved: [] }
      if (!turns || !config.seats.includes(seat)) throw new Refused('You are not in this guided game')
      if (config.turns.winner !== undefined) throw new Refused('The game is over')
      if (this.data.seats[seat]?.out) throw new Refused('You are out of the game')
      if (c.do === 'byhand') {
        for (const item of config.turns.stack ?? []) {
          if (!item.card) o.log.push({ seat: item.controller, text: `has ${item.name ?? 'an ability'} on the stack to resolve by hand` })
        }
        this.releaseStack()
        for (const [s, pool] of Object.entries(config.turns.mana ?? {})) {
          if (pool.length) o.log.push({ seat: Number(s), text: `has ${pool.map(x => `{${x}}`).join('')} to track by hand` })
        }
        for (const line of config.turns.board ?? []) o.log.push({ text: `— ${line} (track by hand)` })
        delete config.turns
        delete config.guideTurns
        o.log.push({ text: 'continues the game by hand' })
        return o
      }
      if (c.do === 'out' && c.on && (c.seat ?? seat) === seat) turns.concede(config, this.turnTable(o), seat)
      else if (c.do !== 'answer' || !turns.answer(config, this.turnTable(o), seat, c)) throw new Refused('Answer the current question or continue by hand')
      this.data.openingStep = config.turns.step
      return o
    }
    if (config?.opening) {
      if (!config.seats.includes(seat)) throw new Refused('You are not in this guided game')
      const o: Outcome = { log: [], moved: [] }, state = config.opening
      if (c.do === 'byhand') {
        delete config.opening
        delete config.guideTurns
        o.log.push({ text: 'continues setup by hand' })
        return o
      }
      const opening = formatsOf(this.rules.ours?.extends)?.opening
      if (c.do !== 'answer') throw new Refused('Finish setup or continue by hand first')
      const table = this.openingTable(o), turns = formatsOf(this.rules.ours?.extends)?.turns
      if (config.guideTurns && turns) table.start = starter => turns.begin(config, this.turnTable(o), starter, state.step)
      if (!opening?.answer(config, table, seat, c)) throw new Refused('That answer does not match the current question')
      this.data.openingStep = this.configuration?.turns?.step ?? state.step
      return o
    }
    const setup = !!this.data.setup; this.quiet = false; this.justAttached = new Set()
    const d = this.data, f0 = this.flowOf(); if (f0?.justTie) { delete f0.justTie; this.pruneFlow() }
    delete d.spared
    const cmd = d.seats[seat] && this.books.play.rules.length ? this.gather(seat, c) : c, { all, why } = this.against(seat, cmd)
    // An answer is all it takes, so no exception is made for that.
    const busy = this.pending(); if (busy && why.includes(busy)) throw new Refused(busy)
    if (why.length && d.allow !== seat) throw new Refused(`${why.join('. ')}. If a card says otherwise, /allow lets you play one card all the same`)
    // What comes to nothing goes from the hand to the discard pile instead of where it was meant to go.
    // Asked before the command is done, as the card is still in hand then.
    const adaptive = cmd.do === 'evolve' ? this.adaptive(seat, cmd) : null
    const foil = this.foil(seat, cmd, all); let o: Outcome
    if (foil?.how) o = foil.o
    else {
      const fresh = all.find(s => s.fresh)
      const ids = cmd.do === 'place' ? cmd.moves.map(m => m.id) : cmd.do === 'attach' || cmd.do === 'pile' ? cmd.ids : []
      const card = fresh && this.mine(seat, ids, HAND).find(c => d.prints[c.print].name === fresh.name && d.prints[c.print].fields === fresh.fields)
      const pre: Outcome = { log: [], moved: [] }
      // A play that has been answered by what other cards say is not asked about again.
      const before = !answered && card && fresh && this.code?.cards?.before?.(seat, { id: card.id, name: fresh.name, fields: fresh.fields }, this.desk(pre))
      if (before) {
        d.waiting = { seat, card: card.id, cmd, counts: all.flatMap(s => s.counts), sent: all.filter(s => s.fresh).map(s => d.prints.findIndex(p => p.name === s.name && p.fields === s.fields)).filter(i => i >= 0) }
        d.effect = before; this.goOnWith(pre); return pre
      }
      o = this.perform(seat, cmd)
    }
    if (foil && !foil.how) { o.log.unshift(...foil.o.log); if (foil.o.coins) o.coins = [...foil.o.coins, ...o.coins ?? []] }
    const sparedPlay = foil?.how === 'free' || !!d.spared || !!d.effect?.spared
    if (adaptive && !foil?.how) this.adapted(o, seat, adaptive)
    this.finishResolution(o)
    this.notice(); if (!foil?.how) this.fed(o, cmd.do === 'attach')
    const heeds = this.code?.cards?.heeds; if (heeds && this.rules.ours?.texts && all.some(s => s.fresh && heeds(s))) for (const s of this.seats) if (s !== seat) for (const { card: q } of this.mons(s)) (d.came ??= []).push({ card: q.id, how: 'heeded' })
    this.welcome(o); this.resume(o); this.comeBack(o); if (this.rules.ours?.texts && d.turn.seat !== null && !d.setup && !d.effect) { const wait = this.code?.cards?.tidy?.(this.desk(o)); if (wait) { d.effect = wait; this.goOnWith(o) } } if (d.standing) { d.standing = d.standing.filter(m => (m.turn ?? d.turn.n) >= d.turn.n); if (!d.standing.length) delete d.standing } if (d.marks && this.rules.ours) { d.marks = d.marks.filter(m => (m.turn ?? d.turn.n) >= d.turn.n && d.table.some(q => q.id === m.card && !q.on && (m.slot === undefined || slotOf({ ours: this.rules.ours!, me: q.holder, seat: SEATS[q.holder] }, q) === m.slot))); if (!d.marks.length) delete d.marks }
    if (why.length) { delete d.allow; o.log.push({ text: 'plays one card more than the rules allow' }) }
    if (!sparedPlay) for (const s of all) if (s.fresh) { const i = d.prints.findIndex(p => p.name === s.name && p.fields === s.fields); if (i >= 0) (d.sent ??= []).push(i) }
    if (!sparedPlay && cmd.do === 'attach' && all.some(s => s.counts.length)) { const on = d.table.find(q => q.id === cmd.to); if (on) (d.went ??= []).push(...all.flatMap(s => s.counts.map(what => ({ on: this.root(on).id, what })))) }
    if (!sparedPlay) for (const k of all.flatMap(s => s.counts)) (d.played ??= {})[k] = (d.played[k] ?? 0) + 1
    delete d.spared
    this.finishResolution(o)
    // Setting up is not an action, and neither is starting again.
    if (setup || d.setup || cmd.do === 'restart') { delete o.cues; delete o.actions }
    return o
  }
  /** The evolution that Adaptive Evolution of the card below allows: that one came into play this turn, or it is the first turn. Null otherwise. */
  private adaptive(seat: number, c: Extract<Command, { do: 'evolve' }>): { print: Print; next: GameCard } | null {
    const d = this.data, host = d.table.find(q => q.id === c.on && !q.on), [next] = this.mine(seat, [c.id]), print = host && d.prints[host.print]
    if (!host || !print || !next || battleKey(print, ADAPTIVE) === FALLBACK || !this.code?.cards?.evolves?.(host, this.desk({ log: [], moved: [] }), next)) return null
    return host.since === d.turn.n || d.turn.n <= this.seats.filter(s => !d.seats[s].out).length ? { print, next } : null
  }
  /** Tells the evolution that Adaptive Evolution allowed, as an ability of its own, and not as a play. Nothing else is in it. */
  private adapted(o: Outcome, seat: number, { print, next }: { print: Print; next: GameCard }) {
    const { data: d } = this; if (next.zone !== TABLE || !next.up) return
    o.cues = o.cues?.filter(q => q.card !== next || q.kind !== 'play')
    const text = field(print, 'text').split(' | ').find(l => l.includes(ADAPTIVE))?.replace(/^.*?Adaptive Evolution\. */, '') ?? ''
    o.actions = [{ id: randomUUID(), key: battleKey(print, ADAPTIVE)!, seat, cue: { id: next.id, kind: 'ability', name: d.prints[next.print].name, title: ADAPTIVE, text }, source: snapOf(next), outcomes: [] }, ...o.actions ?? []]
  }
  /** The actions of a command that one viewer may see, in order. Whatever is private to others is left out, with what it did. */
  actionsFor(viewer: number | null, o: Outcome, front: (p: Print, inPlay: boolean) => CardFront): BattleAction[] {
    const seen = (s: CardSnap) => s.zone !== TABLE || (s.up && (!this.data.seats[s.holder]?.hidden || viewer === s.holder))
    const card = (s: CardSnap): BattlePlace => (s.zone === TABLE ? { at: 'card', id: s.id, seat: s.holder, x: s.x, z: s.z, turn: s.turn, front: front(this.data.prints[s.print], true) } : { at: 'zone', seat: s.holder, zone: s.zone })
    const pile = (p: PileSnap): BattlePlace => ({ at: 'zone', seat: p.seat, zone: p.zone })
    /** A pile anchor, or a card pose only when this viewer may see the card. */
    const place = (s: PileSnap | CardSnap): BattlePlace | undefined => ('id' in s ? (seen(s) ? card(s) : undefined) : pile(s))
    const places = (l: CardSnap[]) => l.filter(seen).map(card)
    return (o.actions ?? []).flatMap((a): BattleAction[] => {
      if (!seen(a.source)) return []
      const outcomes = a.outcomes.flatMap((q): BattleOutcome[] => {
        switch (q.what) {
          case 'hit': return seen(q.target) ? [{ what: 'hit', target: card(q.target), damage: q.damage, ...(q.prevented ? { prevented: true as const } : {}) }] : []
          case 'condition': return seen(q.target) ? [{ what: 'condition', target: card(q.target), which: q.which }] : []
          case 'recovery': return seen(q.target) ? [{ what: 'recovery', target: card(q.target), healed: q.healed, cured: [...q.cured] }] : []
          case 'switch': return seen(q.from) && seen(q.to) ? [{ what: 'switch', from: card(q.from), to: card(q.to) }] : []
          case 'cards': return [{ what: 'cards', from: pile(q.from), to: pile(q.to), n: q.n, ...(q.prints ? { fronts: q.prints.map(p => front(this.data.prints[p], false)) } : {}) }]
          case 'attach': {
            if (!seen(q.host)) return []
            const from = q.from ? place(q.from) : undefined
            return [{ what: 'attach', host: card(q.host), cards: places(q.cards), n: q.n, ...(from ? { from } : {}) }]
          }
          case 'detach': {
            if (!seen(q.host)) return []
            return [{ what: 'detach', host: card(q.host), cards: places(q.cards), n: q.n, ...(q.to ? { to: pile(q.to) } : {}) }]
          }
          case 'bench': {
            if (!seen(q.card)) return []
            const from = q.from ? place(q.from) : undefined
            return [{ what: 'bench', card: card(q.card), ...(from ? { from } : {}) }]
          }
          case 'evolve': {
            if (!seen(q.from) || !seen(q.to)) return []
            return [{ what: 'evolve', from: card(q.from), to: card(q.to), ...(q.pile ? { pile: pile(q.pile) } : {}) }]
          }
        }
      })
      const accent = this.code?.cards?.accent?.(this.data.prints[a.source.print])
      return [{ id: a.id, key: a.key, seat: a.seat, cue: a.cue, source: card(a.source), ...(accent ? { accent } : {}), ...(a.missed ? { missed: true as const } : {}), outcomes }]
    })
  }
  /** Lets the game code say whether what is played comes to nothing. If so it is discarded from the hand, and maybe does not count. */
  private foil(seat: number, c: Command, all: CardPlayed[]): { o: Outcome; how: 'counts' | 'free' | null } | null {
    const { discard, ours } = this.rules, foiled = this.code?.cards?.foiled, fresh = all.filter(s => s.fresh); if (!foiled || !discard || !ours?.texts || !fresh.length) return null
    const ids = this.mine(seat, c.do === 'place' ? c.moves.map(m => m.id) : c.do === 'attach' || c.do === 'pile' ? c.ids : c.do === 'evolve' ? [c.id] : [], HAND).map(q => q.id), o: Outcome = { log: [], moved: [] }, desk = this.desk(o)
    const how = foiled(seat, fresh[0], desk); if (!how) return { o, how }
    o.log.push({ seat, text: `: ${fresh[0].name} does nothing and is discarded` }); this.also(o, seat, { do: 'pile', ids, zone: discard, at: 'top' }); return { o, how }
  }
  /** What stays on a card in play when it becomes another stage. */
  private remark(from: string, to: string) { for (const m of this.data.marks ?? []) if (m.card === from && m.evolves) m.card = to }
  /** Cards that say so go from the discard pile to the hand, if they were in play just before. */
  private comeBack(o: Outcome) {
    const { discard, ours } = this.rules, returns = this.code?.cards?.returns; if (!returns || !discard || !ours?.texts || this.data.turn.seat === null || this.data.setup) return
    for (const { card: c, from } of [...o.moved]) if (from.zone === TABLE && c.zone === discard && returns(this.data.prints[c.print])) this.also(o, c.holder, { do: 'pile', ids: [c.id], zone: HAND, at: 'top' })
  }
  private perform(seat: number, c: Command): Outcome {
    const before = this.snapshot(seat, c)
    const o: Outcome = { log: [], moved: [] }, s = this.seat(seat), d = this.data, say = (text: string, sound?: string) => { o.log.push(this.line(text, sound)) }; this.told = []
    const label = (key: string) => (key === HAND ? 'their hand' : this.zone(key).shared ? `the ${sharedName(this.zone(key))}` : `their ${this.zone(key).label}`), pileOf = (key: string) => { this.zone(key); return this.pile(seatOf(key, seat), key) }
    /** Every place these cards are in now. Where a card comes from is no secret: `moves` tells it to everybody. */
    const places = (cards: GameCard[]) => [...new Set(cards.map(q => (q.zone === TABLE ? 'the table' : label(q.zone))))].join(' and ')
    /** While a player hides their cards the others see only backs, so nothing said to everybody may tell which side is up. */
    const side = (up: boolean, down: string) => (up || s.hidden ? '' : down)
    const need = (cards: GameCard[]) => { if (!cards.length) throw new Refused('Those are not your cards'); return cards }
    const laid = (ids: string[]) => { const cards = need(this.mine(seat, ids)).filter(q => q.zone === TABLE); if (!cards.length) throw new Refused('The cards have to be on the table for that'); return cards }
    const draw = (n: number) => {
      const deck = s.piles[this.rules.deck], got = deck.slice(Math.max(0, deck.length - n)).reverse()
      if (!got.length) throw new Refused('There are no cards left to draw')
      this.move(got, HAND, (l, cards) => l.push(...cards), o, () => seat); say(`draws ${many(got.length)}`, 'draw')
    }
    /** Tells everybody which cards are moving. Reordering inside a pile stays private. */
    const reveal = (cards: GameCard[], from: string) => { o.shown = { to: null, from, cards: [...cards], brief: true }; return `${cards.slice(0, 12).map(q => this.tell(q)).join(', ')}${cards.length > 12 ? ` and ${cards.length - 12} more` : ''}` }
    switch (c.do) {
      case 'draw': draw(c.n); break
      case 'fill': { const n = c.n - s.piles[HAND].length; if (n > 0) draw(n); break }
      case 'shuffle': {
        const l = pileOf(c.zone); if (c.zone !== HAND && l.length < 2) break
        this.mix(seatOf(c.zone, seat), c.zone); o.shuffled = `${seatOf(c.zone, seat)}/${c.zone}`; say(`shuffles ${label(c.zone)}`, 'shuffle')
        break
      }
      case 'pile': {
        this.zone(c.zone); let cards = this.mine(seat, c.ids); if (!cards.length) break
        // Two halves of a card in play are played as one, whichever of them it was.
        const whole = this.inPlay(this.zone(c.zone)) ? (cards.length === 2 && this.mate(cards[0], [cards[1]]) ? cards[0] : cards.length === 1 && cards[0].zone !== c.zone ? cards[0] : undefined) : undefined
        const half = whole && (cards[1] ?? this.mate(whole, whole.zone === TABLE ? d.table.filter(q => q.on === whole.id && q.under) : s.piles[HAND].filter(q => q !== whole))); if (whole && half) cards = [half, whole]
        if (c.old !== undefined) { const there = pileOf(c.zone).filter(q => !cards.includes(q)); this.zone(c.old); if (there.length) this.also(o, seat, { do: 'pile', ids: there.map(q => q.id), zone: c.old, at: 'top' }) }
        if (c.all) cards = [...new Set(cards.flatMap(q => [q, ...(q.zone === TABLE ? d.table.filter(a => a.on === q.id) : [])]))]
        if (c.mine) {
          const stay = cards.filter(q => (q.zone === TABLE && this.isToken(q)) || ![seat, SHARED].includes(this.home(c.zone)(q)))
          // Said to everybody: whoever tries this with a hidden card learns something about it.
          if (stay.length) say(`leaves ${this.names(stay)} in place, because tokens and cards of others do not go to ${label(c.zone)}`)
          cards = cards.filter(q => !stay.includes(q)); if (!cards.length) break
        }
        const draft = this.data.effect?.action
        const attached = draft ? cards.flatMap(q => {
          if (q.zone !== TABLE || !q.on || q.under) return []
          const host = d.table.find(h => h.id === q.on)
          return host ? [{ q, host: snapOf(host), hostId: host.id }] : []
        }) : []
        const seen = cards.map(q => this.open(q)), from = new Set(cards.map(q => q.zone)), names = c.reveal && !from.has(c.zone) ? reveal(cards, places(cards)) : ''
        this.move(cards, c.zone, (l, m) => l.splice(c.at === 'top' ? l.length : c.at === 'bottom' ? 0 : Math.min(c.at, l.length), 0, ...m), o, this.home(c.zone)); if (whole && half) { half.on = whole.id; half.under = true }
        if (draft && attached.length) {
          const groups = new Map<string, { host: CardSnap; to: Map<string, { to?: PileSnap; cards: CardSnap[] }> }>()
          for (const { q, host, hostId } of attached) {
            const dest = q.zone === TABLE ? undefined : this.pileSnap(q), g = groups.get(hostId) ?? { host, to: new Map() }; groups.set(hostId, g)
            const gk = dest ? `${dest.seat}/${dest.zone}` : '', d = g.to.get(gk) ?? { ...(dest ? { to: dest } : {}), cards: [] as CardSnap[] }
            d.cards.push(snapOf(q)); g.to.set(gk, d)
          }
          for (const g of groups.values()) for (const d of g.to.values()) this.record(draft, { what: 'detach', host: g.host, cards: d.cards, n: d.cards.length, ...(d.to ? { to: d.to } : {}) })
        }
        if (from.size > 1 || !from.has(c.zone)) {
          const where = from.size === 1 && !from.has(TABLE) ? ` from ${label([...from][0])}` : ''
          say(`${names ? `reveals and moves ${names}` : `moves ${this.names(cards, seen)}`}${where} to ${c.zone === this.rules.deck && typeof c.at === 'string' ? `the ${c.at} of ` : ''}${label(c.zone)}`, this.sound(cards))
        }
        break
      }
      case 'transfer': {
        const l = pileOf(c.from); if (c.to !== TABLE) this.zone(c.to)
        if (!l.length) throw new Refused(`There are no cards in ${label(c.from).replace('their', 'your')}`)
        // One after the other, as by hand: of three cards moved to the discard pile, the first one ends lowest.
        const n = Math.min(c.n ?? 1, l.length), rest = [...l], cards = [...new Set(Array.from({ length: n }, () => this.upper(rest.splice(c.pick === 'top' ? rest.length - 1 : c.pick === 'bottom' ? 0 : randomInt(rest.length), 1)[0])))]
        const seen = cards.map(q => this.open(q)), which = c.pick === 'top' ? (n > 1 ? 'the top of ' : '') : c.pick === 'bottom' ? 'the bottom of ' : n > 1 ? 'random places in ' : 'a random place in ', names = c.reveal && c.to !== c.from ? reveal(cards, label(c.from)) : ''
        if (c.to === TABLE) { this.move(cards, TABLE, (t, m) => t.push(...m), o, () => seat); this.put(cards, this.homes(seat, cards, c.up, c.spots ?? [], o)); for (const q of cards) { q.up = c.up; this.arrange(q) } } else this.move(cards, c.to, (t, m) => (c.at === 'top' ? t.push(...m) : t.unshift(...[...m].reverse())), o, this.home(c.to))
        say(`${names ? `reveals and moves ${names}` : `moves ${this.names(cards, seen)}`} from ${which}${label(c.from)} to ${c.to === TABLE ? `the table${side(c.up, ', face down')}` : `${c.to === this.rules.deck || c.to === c.from ? `the ${c.at} of ` : ''}${label(c.to)}`}`, this.sound(cards))
        break
      }
      case 'hand': {
        const z = this.zone(c.to), cards = [...s.piles[HAND]], n = cards.length === 1 ? '1 card' : `${cards.length} cards`; if (!cards.length) throw new Refused('There are no cards in your hand')
        // Where others see the cards, their order would tell which ones were drawn last.
        if (z.others) for (let i = cards.length - 1; i > 0; i--) { const j = randomInt(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]] }
        this.move(cards, z.key, (l, m) => l.splice(c.at === 'bottom' ? 0 : l.length, 0, ...m), o, this.home(z.key))
        if (c.at !== 'shuffle') { say(`moves their whole hand (${n}) to ${z.key === this.rules.deck ? `the ${c.at} of ` : ''}${label(z.key)}`); break }
        for (const to of new Set([seatOf(z.key, seat), ...o.moved.map(m => m.card.holder)])) {
          this.mix(to, z.key); if (this.isPublic(z)) continue
          // Nobody may learn where the cards ended up, so they are said to be the ones now on top.
          const l = this.pile(to, z.key); o.moved.filter(m => m.card.holder === to).forEach((m, i) => { m.card = l[l.length - 1 - i] })
        }
        o.shuffled = `${seatOf(z.key, seat)}/${z.key}`; say(`shuffles their whole hand (${n}) into ${label(z.key)}`, 'shuffle')
        break
      }
      case 'place': {
        const at = new Map(c.moves.map(m => { const q = this.find(seat, m.id); return [q && this.upper(q), m] })); at.delete(undefined)
        let cards = [...at.keys()] as GameCard[]; if (!cards.length) break
        const fresh = cards.filter(q => q.zone !== TABLE), origin = places(fresh), seen = fresh.map(q => this.open(q)), turned = cards.filter(q => q.zone === TABLE && c.up !== undefined && q.up !== c.up), names = c.reveal && fresh.length ? reveal(fresh, origin) : ''
        const draft = this.data.effect?.action
        const pre = draft ? cards.map(q => {
          const host = q.zone === TABLE && q.on ? d.table.find(h => h.id === q.on) : undefined
          return { q, host: host ? snapOf(host) : undefined, stays: host ? cards.some(h => h.id === q.on) : false, from: q.zone === TABLE ? undefined : this.pileSnap(q), card: q.zone === TABLE ? snapOf(q) : undefined }
        }) : []
        // Dragged away from its host, a card comes off; moved together with it, it stays.
        for (const q of cards) if (q.on && !cards.some(h => h.id === q.on)) { q.on = null; q.under = false; delete q.cover }
        cards = cards.filter(q => !q.on)
        this.move(cards, TABLE, (l, m) => l.push(...m), o, () => seat)
        const to = cards.map(q => at.get(q)); this.put(cards, c.home ? this.homes(seat, cards, c.up, to, o) : to); for (const q of cards) q.up = c.up ?? q.up
        for (const q of cards) if (!q.on) this.arrange(q)
        if (draft) {
          for (const p of pre) if (p.host && !p.stays && cards.includes(p.q) && !p.q.on) this.record(draft, { what: 'detach', host: p.host, cards: [snapOf(p.q)], n: 1 })
          const { ours } = this.rules, bench = ours?.texts?.bench
          if (ours && bench) for (const q of cards) {
            if (slotOf({ ours, me: q.holder, seat: SEATS[q.holder] }, q) !== bench) continue
            const p = pre.find(x => x.q === q), from = p?.from ?? p?.card
            this.record(draft, { what: 'bench', card: snapOf(q), ...(from ? { from } : {}) })
          }
        }
        if (fresh.length) say(`${names ? `reveals and puts ${names}` : `puts ${this.names(fresh, seen)}`} from ${origin} on the table${side(fresh[0].up, ' face down')}`, this.sound(fresh))
        else if (turned.length) say(`turns over ${this.names(turned)}`, 'cardflip')
        break
      }
      case 'flip': {
        const cards = this.mine(seat, c.ids, TABLE); if (!cards.length) break
        const seen = cards.map(q => this.open(q))
        for (const q of cards) q.up = !q.up
        say(`turns ${this.names(cards, seen)} ${s.hidden ? 'over' : cards.some(q => q.up !== cards[0].up) ? 'over, some of them face up' : cards[0].up ? 'face up' : 'face down'}`, 'cardflip')
        break
      }
      case 'turn': { const cards = this.mine(seat, c.ids, TABLE); for (const q of cards) q.turn = c.turn === 'next' ? (q.turn ? 0 : 1) : c.turn; break }
      case 'all': { const t = d.table.filter(q => q.holder === seat && !q.still && !q.on && q.turn !== c.turn); for (const q of t) q.turn = c.turn; if (t.length) say(c.turn ? 'turns all their cards' : 'untaps everything', 'cardrotate'); break }
      case 'counter': {
        const cards = laid(c.ids), worth = this.rules.worth[c.color] ?? 1
        for (const q of cards) { const n = Math.max(0, Math.min(9999, c.set ?? (q.counters[c.color] ?? 0) + (c.by ?? 0))); if (n) q.counters[c.color] = n; else delete q.counters[c.color] }
        if (cards.length === 1) say(`: ${this.names(cards)} now has ${counterName(this.rules.cardActions, c.color)} ${(cards[0].counters[c.color] ?? 0) * worth}`)
        break
      }
      case 'tax': {
        const t = this.rules.ours?.tax; if (!t) throw new Refused('There is no such counter')
        // Elsewhere the log would tell which card it is.
        const cards = need(this.mine(seat, c.ids)).filter(q => this.open(q)); if (!cards.length) throw new Refused('Everybody has to see the card for that')
        for (const q of cards) { const old = q.tax ?? 0; q.tax = Math.max(0, Math.min(9999, old + c.by)); if (q.tax !== old) say(`: ${t.label} of ${this.names([q])} is now ${q.tax}`) }
        break
      }
      case 'note': { const cards = laid(c.ids); for (const q of cards) q.note = c.text; say(c.text ? `writes "${c.text}" on ${this.names(cards)}` : `removes the note from ${this.names(cards)}`, 'cardedit'); break }
      case 'mark': { const cards = laid(c.ids), on = c.on ?? !cards[0][c.what]; for (const q of cards) q[c.what] = on; if (c.what === 'still') say(on ? `keeps ${this.names(cards)} as it is when all cards turn` : `lets ${this.names(cards)} turn with the others`); break }
      case 'clear': { const cards = laid(c.ids); for (const q of cards) Object.assign(q, { counters: {}, note: '', turn: 0, hover: false, still: false }); say(`clears ${this.names(cards)}`, 'cardclear'); break }
      case 'clone': {
        const cards = laid(c.ids).filter(q => q.up); if (!cards.length) throw new Refused('Only cards lying face up can be copied')
        if (d.table.length + cards.length > 1000) throw new Refused('The table is full')
        const made = cards.map(q => Object.assign(this.create(seat, q.print, TABLE, true), { up: q.up, counters: { ...q.counters }, note: q.note }))
        this.put(made, c.at); d.table.push(...made); say(`makes a copy of ${this.names(cards)}`, 'spawncard')
        break
      }
      case 'control': {
        const cards = this.lying(c.ids).filter(q => q.holder !== seat); if (!cards.length) break
        const from = [...new Set(cards.map(q => q.holder))].map(seatName).join(' and '), name = this.names(cards)
        for (const q of cards) q.holder = seat
        // What is attached to them now lies towards the new side of the table.
        for (const q of cards) this.arrange(q)
        say(`takes control of ${name} from ${from}`)
        break
      }
      case 'attach': {
        const cards = c.to === null ? laid(c.ids) : need(this.mine(seat, c.ids))
        const draft = this.data.effect?.action
        if (c.to === null) {
          const hosts = cards.map(q => this.root(q)), before = hosts.map(q => snapOf(q))
          for (const q of cards) { q.on = null; q.under = false; delete q.cover; this.put([q], [{ x: q.x + 0.35, z: q.z }]) }
          for (const h of hosts) this.arrange(h)
          if (draft) {
            const groups = new Map<string, { host: CardSnap; cards: CardSnap[] }>()
            cards.forEach((q, i) => { const h = hosts[i]!, g = groups.get(h.id) ?? { host: before[i]!, cards: [] }; g.cards.push(snapOf(q)); groups.set(h.id, g) })
            for (const g of groups.values()) this.record(draft, { what: 'detach', host: g.host, cards: g.cards, n: g.cards.length })
          }
          break
        }
        const to = d.table.find(q => q.id === c.to); if (!to) break
        const host = this.root(to), own = cards.filter(q => q !== host); if (!own.length) break
        const pre = draft ? own.map(q => {
          const old = q.zone === TABLE && q.on ? d.table.find(h => h.id === q.on) : undefined
          return { q, from: q.zone === TABLE ? (old ? snapOf(old) : undefined) : this.pileSnap(q) }
        }) : []
        const fresh = own.filter(q => q.zone !== TABLE); if (fresh.length) { this.move(fresh, TABLE, (l, m) => l.push(...m), o, () => seat); for (const q of fresh) q.up = true }
        // Whatever hangs on a card that gets attached moves along to the new host.
        for (const q of own) { for (const a of d.table) if (a.on === q.id) { a.on = host.id; a.under = false; delete a.cover } q.on = host.id; q.under = false; delete q.cover; q.turn = 0 }
        d.table = [...own, ...d.table.filter(q => !own.includes(q))]
        this.arrange(host)
        for (const q of own) this.justAttached.add(q.id)
        if (draft) {
          const hostSnap = snapOf(host), groups = new Map<string, { from?: PileSnap | CardSnap; cards: CardSnap[] }>()
          for (const { q, from } of pre) {
            const k = from ? ('id' in from ? `c:${from.id}` : `p:${from.seat}/${from.zone}`) : ''
            const g = groups.get(k) ?? { ...(from ? { from } : {}), cards: [] as CardSnap[] }
            g.cards.push(snapOf(q)); groups.set(k, g)
          }
          for (const g of groups.values()) this.record(draft, { what: 'attach', host: hostSnap, cards: g.cards, n: g.cards.length, ...(g.from ? { from: g.from } : {}) })
        }
        say(`attaches ${this.names(own)} to ${this.names([host])}`)
        break
      }
      case 'evolve': {
        const card = need(this.mine(seat, [c.id]))[0], to = d.table.find(q => q.id === c.on); if (!to) break
        const host = this.root(to); if (host.holder !== seat) throw new Refused('That is not your card'); if (host === card) break
        if (this.code?.cards?.beforeChange && this.code.cards.beforeChange(host, 'evolve', this.desk(o)) === false) break
        const draft = this.data.effect?.action, fromSnap = draft ? snapOf(host) : undefined, pile = draft && card.zone !== TABLE ? this.pileSnap(card) : undefined
        const held = this.hold(host), keep = this.code?.cards?.keeps?.(host, 'evolve', this.desk(o)) ?? []
        const before = this.names([host]); if (card.zone !== TABLE) this.move([card], TABLE, (l, m) => l.push(...m), o, () => seat)
        this.pass(host, card); card.up = true; for (const k of ['was', 'rose', 'healed', 'struck'] as const) if (host[k] !== undefined) Object.assign(card, { [k]: host[k] }); this.restore(card, held, keep); this.remark(host.id, card.id); delete host.deep; delete host.worse
        card.grown = d.turn.n; Object.assign(host, { on: card.id, under: true })
        // The stage just covered comes first below the new one.
        d.table = [...d.table.filter(q => q !== host && q !== card), host, card]; this.arrange(card)
        if (draft && fromSnap) this.record(draft, { what: 'evolve', from: fromSnap, to: snapOf(card), ...(pile ? { pile } : {}) })
        say(`puts ${this.names([card])} on ${before}`, this.sound([card]))
        break
      }
      case 'cover': {
        const card = need(this.mine(seat, [c.id]))[0], to = d.table.find(q => q.id === c.on); if (!to) break
        const host = this.root(to); if (host.holder !== seat) throw new Refused('That is not your card'); if (host === card || card.zone === TABLE) break
        const draft = this.data.effect?.action, fromSnap = draft ? snapOf(host) : undefined, pile = draft ? this.pileSnap(card) : undefined
        const before = this.names([host]); this.move([card], TABLE, (l, m) => l.push(...m), o, () => seat); o.moved = o.moved.filter(m => m.card !== card); card.up = true
        // Everything that lay on it or was true of it goes over, conditions and turns in play as well.
        for (const a of d.table) if (a.on === host.id && a !== card) a.on = card.id
        if (d.marks) for (const m of d.marks) if (m.card === host.id) m.card = card.id
        const moved: Partial<GameCard> = {}
        for (const k of ['turn', 'counters', 'note', 'hover', 'still', 'since', 'spared', 'struck', 'grown', 'shrunk', 'was', 'rose', 'healed', 'laid'] as const) if (host[k] !== undefined) Object.assign(moved, { [k]: host[k] })
        if (host.worse) moved.worse = { ...host.worse }; if (host.deep) moved.deep = { ...host.deep }
        moved.counters = { ...host.counters }
        Object.assign(card, { x: host.x, z: host.z }, moved)
        for (const k of ['turn', 'counters', 'note', 'hover', 'still', 'since', 'spared', 'struck', 'grown', 'shrunk', 'was', 'rose', 'healed', 'laid', 'worse', 'deep'] as const) delete host[k]
        Object.assign(host, { turn: 0, counters: {}, note: '', hover: false, still: false, on: card.id, under: true, cover: true })
        d.table = [...d.table.filter(q => q !== host && q !== card), host, card]; this.arrange(card)
        if (draft && fromSnap) this.record(draft, { what: 'evolve', from: fromSnap, to: snapOf(card), ...(pile ? { pile } : {}) })
        say(`${this.names([card])} is put on ${before} and takes its place`, this.sound([card]))
        break
      }
      case 'devolve': {
        const card = this.root(laid([c.id])[0]), below = d.table.filter(q => q.on === card.id && q.under && !q.cover).at(-1); if (!below) throw new Refused('There is no earlier stage under it')
        const held = this.hold(card), keep = this.code?.cards?.keeps?.(card, 'devolve', this.desk(o)) ?? []
        const name = this.names([card]), up = this.open(card); Object.assign(below, { on: null, under: false }); this.pass(card, below); this.restore(below, held, keep); delete card.deep; delete card.worse
        this.move([card], HAND, (l, m) => l.push(...m), o, this.home(HAND)); this.arrange(below); say(`takes ${up ? name : 'a card'} off ${this.names([below])}`)
        break
      }
      case 'stat': {
        const who = c.seat ?? seat, r = this.rules.stats[c.index], t = d.seats[who]; if (!r || !t) throw new Refused('There is no such counter')
        const old = t.stats[c.index]; t.stats[c.index] = sum(old, c.op, c.n)
        say(who === seat ? `: ${r.label} is now ${t.stats[c.index]}` : `sets ${r.label} of ${seatName(who)} to ${t.stats[c.index]}`, t.stats[c.index] < old ? 'playerstatminus' : 'playerstatplus')
        break
      }
      case 'damage': {
        const v = this.rules.ours?.versus, who = c.seat ?? seat, t = d.seats[who]; if (!v || !t || !d.seats[c.from]) throw new Refused('There is no such counter')
        const list = t.damage ??= {}, old = list[c.from] ?? 0, now = Math.max(0, Math.min(9999, old + c.by)), i = this.rules.stats.findIndex(q => q.label === v.stat); if (now === old) break
        if (now) list[c.from] = now; else delete list[c.from]
        if (i >= 0) t.stats[i] -= now - old
        say(`${who === seat ? '' : `sets for ${seatName(who)}`}: ${v.label.toLowerCase()} from ${seatName(c.from)} is now ${now} of ${v.limit}${i >= 0 ? `, ${v.stat} ${t.stats[i]}` : ''}`, now > old ? 'playerstatminus' : 'playerstatplus')
        break
      }
      case 'global': {
        const r = this.rules.globals[c.index]; if (!r) throw new Refused('There is no such counter')
        const old = d.globals[c.index]; d.globals[c.index] = sum(old, c.op, c.n); say(`: ${r.label} is now ${d.globals[c.index]}`, d.globals[c.index] < old ? 'globalstatminus' : 'globalstatplus')
        break
      }
      case 'turnto': {
        this.free()
        const t = d.turn, n = Math.max(0, Math.min(9999, c.n ?? t.n + (c.by ?? 0)))
        // The first press names who begins: whoever presses it, if they are in the game.
        if (c.by && c.by > 0) { if (t.seat === null) this.nextTurn(o, seat); else this.goOn(o, seat, true); break }
        // Back, or to a number: to put something right, so nothing happens by itself.
        const next = !c.by ? t.seat : t.seat === null && !s.out ? seat : this.nextSeat(t.seat ?? seat, -1); if (c.by && next === null) throw new Refused('Everybody is out of the game')
        if (!c.by || t.seat !== null) t.n = n
        t.seat = next; delete t.between; delete d.endWait; this.forget()
        t.phase = 0; say(`: turn ${t.n}${t.seat === null ? '' : ` for ${seatName(t.seat)}`}`, 'turn')
        break
      }
      case 'out': {
        const who = c.seat ?? seat, t = d.seats[who]; if (!t) throw new Refused('That player is not here'); if (!!t.out === c.on) break
        if (c.on) t.out = true; else delete t.out
        if (d.setup?.seats[who] || d.effect) this.stopSetup(o)
        say(who === seat ? (c.on ? 'is out of the game' : 'is back in the game') : c.on ? `takes ${seatName(who)} out of the game` : `brings ${seatName(who)} back into the game`)
        if (!c.on || d.turn.seat !== who) break
        if (this.nextSeat(who, 1) === null) { Object.assign(d.turn, { phase: 0, seat: null }); delete d.turn.between } else this.nextTurn(o, seat)
        break
      }
      case 'phase': {
        const n = this.rules.phases.length; if (!n) throw new Refused('This game has no phases')
        this.free()
        if (c.by && c.by > 0 && d.turn.seat !== null) { this.goOn(o, seat, false); break }
        const to = c.n ?? d.turn.phase + (c.by ?? 0); if (to >= n && c.by) return this.perform(seat, { do: 'turnto', by: 1 })
        d.turn.phase = Math.max(0, Math.min(n - 1, to)); say(`: ${this.rules.phases[d.turn.phase]}`)
        break
      }
      case 'answer': {
        if (d.effect) { const done = d.effect.step === c.step && this.code!.cards!.answer(d.effect, seat, c, this.desk(o)); if (typeof done === 'string') throw new Refused(done); if (done) this.goOnWith(o); break }
        if (!d.setup) { if (this.answerRewards(o, seat, c)) break; this.answerFall(o, seat, c); break }
        const mine = d.setup?.seats[seat], p = mine && this.code!.setup!.place(mine)
        // A second click arrives when the question has already changed.
        if (!mine || mine.step !== c.step || p?.kind !== 'ask') break
        const subject = this.subject(o, seat, c.value); if (!p.choices(subject).some(q => q.port === c.port && q.value === c.value)) break
        const why = this.code!.setup!.take(mine, c.port, subject, this.trace, () => `seat ${seat + 1}`); if (why) throw new Refused(why.join('. ')); this.settle(o)
        break
      }
      case 'attack': {
        this.free(); const code = this.code?.cards; if (!code?.attack || !this.rules.ours?.texts) throw new Refused('Attacks are done by hand in this game')
        if (d.turn.seat !== seat) throw new Refused('It is not your turn'); if (s.hidden) throw new Refused('Show your cards on the table first')
        const free = d.allow === seat, tip = '. If a card says otherwise, /allow lets you do it all the same'; if (d.played?.[ATTACK] && !free && d.again !== seat) throw new Refused(`You have attacked this turn already${tip}`)
        if (c.key !== undefined && c.id === undefined) throw new Refused('Choose the card first')
        const e = code.attack(seat, randomInt(1e6), free, this.desk(o), c.id); if (typeof e === 'string') throw new Refused(`${e}${free ? '' : tip}`)
        // A key from the menu names the attack, so that nothing is asked. Checked before anything changes: a free attack that the key does not name just asks.
        const at = c.key === undefined || !code.attackAt ? null : code.attackAt(e, c.key, this.desk(o))
        if (c.key !== undefined && at === null && !free) throw new Refused('That attack cannot be used now')
        if (free) { delete d.allow; say('attacks without the limits of the rules') }
        // What it does is recorded for the effect on the table, so it has to be there before it is answered.
        d.effect = e; if (at !== null) code.answer(e, seat, { port: 'attack', value: at }, this.desk(o)); this.goOnWith(o); break
      }
      case 'ability': {
        this.free(); const code = this.code?.cards; if (!code?.ability || !this.rules.ours?.texts) throw new Refused('What cards in play let you do is done by hand in this game')
        if (d.turn.seat !== seat) throw new Refused('It is not your turn'); if (s.hidden) throw new Refused('Show your cards on the table first')
        const free = d.allow === seat, q = c.id === undefined ? null : d.table.find(q => q.id === c.id), id = q ? this.root(q).id : c.id ?? null
        if (c.key !== undefined && id === null) throw new Refused('Choose the card first')
        const e = code.ability(seat, id, randomInt(1e6), free, this.desk(o)); if (typeof e === 'string') throw new Refused(e)
        // As for an attack: a key names the ability, and a free one that the key does not name just asks.
        const at = c.key === undefined || !code.abilityAt ? null : code.abilityAt(e, c.key, this.desk(o))
        if (c.key !== undefined && at === null && !free) throw new Refused('That ability cannot be used now')
        if (free) { delete d.allow; say('uses it without the limits of the rules') }
        // What it does is recorded for the effect on the table, so it has to be there before it is answered.
        d.effect = e; if (at !== null) code.answer(e, seat, { port: 'power', value: at }, this.desk(o)); this.goOnWith(o); break
      }
      case 'retreat': {
        this.free(); const code = this.code?.cards; if (!code?.retreat || !this.rules.ours?.texts) throw new Refused('This is done by hand in this game')
        if (d.turn.seat !== seat) throw new Refused('It is not your turn'); if (s.hidden) throw new Refused('Show your cards on the table first')
        const free = d.allow === seat, e = code.retreat(seat, randomInt(1e6), free, this.desk(o)); if (typeof e === 'string') throw new Refused(`${e}${free ? '' : '. If a card says otherwise, /allow lets you do it all the same, and you pay for it by hand'}`)
        if (free) { delete d.allow; say('retreats without the limits of the rules') }
        d.effect = e; this.goOnWith(o); break
      }
      case 'byhand': this.stopSetup(o); break
      case 'allow': if (!this.books.play.rules.length) throw new Refused('This game has no limits'); d.allow = seat; say('may play one card more than the rules allow'); break
      case 'peek': {
        const q = this.mine(seat, [c.id], TABLE)[0]; if (!q || q.up) break
        if (!this.rules.peek) throw new Refused('This game does not allow looking at face-down cards')
        o.reply = { peek: q }; say(`looks at one of their ${s.hidden ? 'cards on the table' : 'face-down cards'}`, 'cardpeek')
        break
      }
      case 'browse': {
        const z = this.zone(c.zone), l = pileOf(c.zone), part = c.n !== undefined && c.n < l.length
        o.reply = { browse: z.key, cards: part ? l.slice(-c.n!) : [...l], part }
        if (!z.owner || z.shared) say(part ? `looks at the top ${c.n === 1 ? 'card' : `${c.n} cards`} of ${label(z.key)}` : `looks through ${label(z.key)}`, 'cardpeek')
        break
      }
      case 'show': {
        const cards = c.ids ? this.mine(seat, c.ids) : c.zone ? pileOf(c.zone).slice(c.n === undefined ? 0 : -c.n) : []; if (!cards.length) throw new Refused('There is nothing to show')
        if (c.to !== null && !d.seats[c.to]) throw new Refused('That player is not here')
        const from = c.ids ? '' : c.n === undefined ? label(c.zone!) : `the top of ${label(c.zone!)}`, names = cards.slice(-12).reverse().map(q => (c.to === null ? this.tell(q) : '')).join(', ')
        o.shown = { to: c.to, from, cards }
        say(c.to === null ? `shows ${from ? `${from}: ` : ''}${names}${cards.length > 12 ? ` and ${cards.length - 12} more` : ''}` : `shows ${many(cards.length)}${from ? ` from ${from}` : ''} to ${seatName(c.to)}`, 'revealingzone')
        break
      }
      case 'arrow': {
        const ok = (p: Point) => !('id' in p) || d.table.some(q => q.id === p.id); if (!ok(c.from) || !ok(c.to)) break
        d.arrows.push({ seat, from: c.from, to: c.to }); const own = d.arrows.filter(a => a.seat === seat); if (own.length > 12) d.arrows = d.arrows.filter(a => a !== own[0])
        break
      }
      case 'erase': d.arrows = []; break
      case 'hide': s.hidden = !s.hidden; say(s.hidden ? 'hides their cards on the table' : 'shows their cards on the table again', s.hidden ? 'concealingzone' : 'revealingzone'); break
      case 'restart': { const r = this.restart(seat); this.stopSetup(r); r.log.push({ text: 'starts again with the same deck', sound: 'shuffle' }); return r }
    }
    this.changes(o, before, c)
    if (c.do !== 'cover') for (const { card, from } of o.moved) if (cameIntoPlay(card, from.zone)) card.since = d.turn.n
    this.intoPlay(o, c.do === 'place' && !!c.free); if (c.do === 'place' || c.do === 'evolve') this.arrivals(o, seat, c.do === 'place' ? 'bench' : 'evolve'); if (c.do === 'place' || c.do === 'transfer') this.carryCard(o, seat)
    return o
  }
  get full() { return this.cards().length > MOST_CARDS }
}

/** Brings a table that was saved by an earlier version up to date. */
export function upgrade(data: GameData): GameData {
  const old = data as unknown as { table: (GameCard & { damage?: number })[]; seats: Record<number, SeatState> }, fresh = emptyGame()
  const card = (c: GameCard & { damage?: number }) => { const { damage, ...rest } = c; return { ...rest, holder: c.holder ?? c.owner, counters: c.counters ?? (damage ? { white: damage } : {}), note: c.note ?? '', hover: !!c.hover, still: !!c.still, on: c.on ?? null, made: !!c.made } }
  for (const s of Object.values(old.seats)) { s.hidden ??= false; for (const k in s.piles) s.piles[k] = s.piles[k].map(card) }
  return { ...fresh, ...data, table: old.table.map(card) }
}

/** The difference between two views, so an action does not send the whole table again. */
export function diff(old: TableView | null, now: TableView): Omit<StateMessage, 't' | 'moves' | 'shuffled'> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (!old) return { full: true, zones: now.zones, table: { set: now.table, order: now.table.map(c => c.id) } }
  const zones: StateMessage['zones'] = {}
  for (const k in now.zones) if (!same(old.zones[k], now.zones[k])) zones[k] = now.zones[k]
  for (const k in old.zones) if (!(k in now.zones)) zones[k] = null
  const before = new Map(old.table.map(c => [c.id, c])), order = now.table.map(c => c.id)
  return { full: false, zones, table: { set: now.table.filter(c => !same(before.get(c.id), c)), ...(same(old.table.map(c => c.id), order) ? {} : { order }) } }
}

const text = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most
const num = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most
const whole = (v: unknown, most: number, least = -most): v is number => num(v, most) && Number.isInteger(v) && v >= least
export const parseSpots = (v: unknown, most: number): { x: number; z: number }[] | null =>
  (Array.isArray(v) && v.length > 0 && v.length <= most && v.every(q => q && num(q.x, 100) && num(q.z, 100)) ? v.map(q => ({ x: q.x, z: q.z })) : null)

/** Checks everything that arrives from a browser. Returns null for anything unexpected. */
export function parseCommand(m: Record<string, unknown>): Command | null {
  const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200, flag = (v: unknown) => v === undefined || typeof v === 'boolean'
  const ids = Array.isArray(m.ids) && m.ids.length <= 1000 && m.ids.every(str) ? m.ids as string[] : null
  const sumOf = () => (whole(m.index, 100, 0) && ['=', '+', '-', '*'].includes(m.op as string) && whole(m.n, 999_999) ? { index: m.index, op: m.op as '=', n: m.n } : null)
  const point = (v: unknown): Point | null => { const p = v as { id?: unknown; x?: unknown; z?: unknown } | null; return !p || typeof p !== 'object' ? null : str(p.id) ? { id: p.id } : num(p.x, 100) && num(p.z, 100) ? { x: p.x, z: p.z } : null }
  const shows = m.reveal === true ? { reveal: true } : {}
  switch (m.do) {
    case 'draw': case 'fill': return whole(m.n, 1000, 1) ? { do: m.do, n: m.n } : null
    case 'shuffle': return str(m.zone) ? { do: 'shuffle', zone: m.zone } : null
    case 'browse': return str(m.zone) && (m.n === undefined || whole(m.n, 1000, 1)) ? { do: 'browse', zone: m.zone, ...(m.n === undefined ? {} : { n: m.n }) } : null
    case 'pile': return ids && str(m.zone) && (m.at === 'top' || m.at === 'bottom' || whole(m.at, 1000, 0)) ? { do: 'pile', ids, zone: m.zone, at: m.at, ...(m.all === true ? { all: true } : {}), ...(m.mine === true ? { mine: true } : {}), ...(str(m.old) ? { old: m.old } : {}), ...shows } : null
    case 'transfer': {
      const spots = m.spots === undefined ? undefined : parseSpots(m.spots, 1000)
      return str(m.from) && str(m.to) && ['top', 'bottom', 'random'].includes(m.pick as string) && (m.at === 'top' || m.at === 'bottom') && spots !== null && (m.n === undefined || whole(m.n, 1000, 1)) ? { do: 'transfer', from: m.from, to: m.to, pick: m.pick as 'top', at: m.at, up: m.up !== false, ...(m.n === undefined ? {} : { n: m.n }), ...(spots ? { spots } : {}), ...shows } : null
    }
    case 'hand': return str(m.to) && m.to !== HAND && (m.at === 'top' || m.at === 'bottom' || m.at === 'shuffle') ? { do: 'hand', to: m.to, at: m.at } : null
    case 'place': {
      const at = parseSpots(m.moves, 1000), list = m.moves as { id: unknown }[]
      return at && list.every(q => str(q.id)) && flag(m.up) ? { do: 'place', moves: at.map((p, i) => ({ id: list[i].id as string, ...p })), ...(m.up === undefined ? {} : { up: m.up as boolean }), ...shows, ...(m.free === true ? { free: true } : {}), ...(m.home === true ? { home: true } : {}) } : null
    }
    case 'flip': case 'clear': case 'control': return ids && { do: m.do, ids }
    case 'turn': return ids && (m.turn === 'next' || whole(m.turn, 3, 0)) ? { do: 'turn', ids, turn: m.turn } : null
    case 'all': return whole(m.turn, 3, 0) ? { do: 'all', turn: m.turn } : null
    case 'counter': return ids && COLORS.includes(m.color as string) && (whole(m.set, 9999, 0) || whole(m.by, 9999)) ? { do: 'counter', ids, color: m.color as string, ...(m.set === undefined ? { by: m.by as number } : { set: m.set as number }) } : null
    case 'tax': return ids && whole(m.by, 9999) && m.by ? { do: 'tax', ids, by: m.by } : null
    case 'note': return ids && text(m.text, 500) ? { do: 'note', ids, text: clean(m.text, 120) } : null
    case 'mark': return ids && (m.what === 'hover' || m.what === 'still') && flag(m.on) ? { do: 'mark', ids, what: m.what, ...(m.on === undefined ? {} : { on: m.on as boolean }) } : null
    case 'clone': { const at = parseSpots(m.at, 200); return ids && at && ids.length <= 200 ? { do: 'clone', ids, at } : null }
    case 'evolve': case 'cover': return str(m.id) && str(m.on) ? { do: m.do, id: m.id, on: m.on } : null
    case 'devolve': return str(m.id) ? { do: 'devolve', id: m.id } : null
    case 'attach': return ids && (m.to === null || str(m.to)) ? { do: 'attach', ids, to: m.to } : null
    case 'stat': { const q = sumOf(); return q && (m.seat === undefined || whole(m.seat, 9, 0)) ? { do: 'stat', ...q, ...(m.seat === undefined ? {} : { seat: m.seat }) } : null }
    case 'damage': return whole(m.from, 9, 0) && whole(m.by, 9999) && (m.seat === undefined || whole(m.seat, 9, 0)) ? { do: 'damage', from: m.from, by: m.by, ...(m.seat === undefined ? {} : { seat: m.seat }) } : null
    case 'global': { const q = sumOf(); return q && { do: 'global', ...q } }
    case 'turnto': case 'phase': return whole(m.n, 9999, 0) ? { do: m.do, n: m.n } : m.by === 1 || m.by === -1 ? { do: m.do, by: m.by } : null
    case 'out': return typeof m.on === 'boolean' && (m.seat === undefined || whole(m.seat, 9, 0)) ? { do: 'out', on: m.on, ...(m.seat === undefined ? {} : { seat: m.seat }) } : null
    case 'answer': return whole(m.step, 1e9, 0) && str(m.port) && (m.value === undefined || whole(m.value, 9999, 0)) && (m.ids === undefined || ids) ? { do: 'answer', step: m.step, port: m.port, ...(ids ? { ids } : {}), ...(m.value === undefined ? {} : { value: m.value }) } : null
    case 'byhand': case 'allow': case 'retreat': return { do: m.do }
    case 'attack': case 'ability': return (m.id === undefined || str(m.id)) && (m.key === undefined || str(m.key)) ? { do: m.do, ...(m.id === undefined ? {} : { id: m.id }), ...(m.key === undefined ? {} : { key: m.key }) } : null
    case 'peek': return str(m.id) ? { do: 'peek', id: m.id } : null
    case 'show': {
      if (m.to !== null && !whole(m.to, 9, 0)) return null
      return ids ? { do: 'show', ids, to: m.to } : str(m.zone) && (m.n === undefined || whole(m.n, 1000, 1)) ? { do: 'show', zone: m.zone, ...(m.n === undefined ? {} : { n: m.n }), to: m.to } : null
    }
    case 'arrow': { const from = point(m.from), to = point(m.to); return from && to ? { do: 'arrow', from, to } : null }
    case 'erase': case 'hide': case 'restart': return { do: m.do }
    default: return null
  }
}
