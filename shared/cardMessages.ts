import type { BattleAction } from './battle.ts'
import type { Action } from './lackey/plugininfo.ts'
import type { Button, Ours } from './ours.ts'
import type { Guidance, MentionLink, PlayerBase, RoomBaseInfo } from './platformMessages.ts'
import type { CardFront, CardView, FoundCard } from './types.ts'
import { HAND, placeId, TABLE, type ZoneSet } from './zones.ts'

type Spot = { x: number; z: number }
/** Changes a number the way Lackey writes it: set, add, subtract or multiply. */
interface Sum { index: number; op: '=' | '+' | '-' | '*'; n: number }
/** Where an arrow starts or ends: a card on the table, or a place. */
export type Point = { id: string } | Spot
/** One thing a player can do with a card now. The server checks it again when it is done. */
export interface ActionReference {
  label: string; /** As `[R][C]`. */ cost?: string; damage?: string; text?: string
  /** What to send for it, as it is. */ command?: Command
  /** Or the button of our plugin that does it, when the player's own window has to find the place. */ button?: Button
}
/** What a player can do with one card by the rules. */
export interface CardActionAvailability { play: ActionReference[]; activate: ActionReference[]; attack: ActionReference[] }
/** What a player asks the server to do. Unless said otherwise it is about cards they hold. */
export type Command =
  | { do: 'draw'; n: number }
  | { do: 'fill'; n: number }
  | { do: 'shuffle'; zone: string }
  | { do: 'pile'; ids: string[]; zone: string; at: 'top' | 'bottom' | number; /** What lies there goes to this zone first. */ old?: string; /** Takes along everything attached. */ all?: boolean; /** Shows everybody what moves, for a moment and in the log. */ reveal?: boolean; /** Tokens and cards that would go to somebody else stay where they are. */ mine?: boolean }
  | { do: 'transfer'; from: string; pick: 'top' | 'bottom' | 'random'; to: string; at: 'top' | 'bottom'; up: boolean; /** One card if left out. */ n?: number; /** For cards that arrive face down or have no place for their kind; the server knows which. */ spots?: Spot[]; reveal?: boolean }
  /** The whole hand at once. */
  | { do: 'hand'; to: string; at: 'top' | 'bottom' | 'shuffle' }
  | { do: 'place'; moves: (Spot & { id: string })[]; up?: boolean; reveal?: boolean; /** Without raising the tax. */ free?: boolean; /** Nobody chose these places: face up, a card goes where its kind goes, if there is such a place. */ home?: boolean }
  | { do: 'flip'; ids: string[] }
  | { do: 'turn'; ids: string[]; turn: number | 'next' }
  | { do: 'all'; turn: number }
  | { do: 'counter'; ids: string[]; color: string; by?: number; set?: number }
  /** Corrects what `tax` of our plugin counts for a card. */
  | { do: 'tax'; ids: string[]; by: number }
  | { do: 'note'; ids: string[]; text: string }
  /** `hover` lifts a card; `still` keeps it from turning when all are turned. Without `on` it switches. */
  | { do: 'mark'; ids: string[]; what: 'hover' | 'still'; on?: boolean }
  | { do: 'clear'; ids: string[] }
  | { do: 'clone'; ids: string[]; at: Spot[] }
  /** Any card on the table. */
  | { do: 'control'; ids: string[] }
  /** Cards from other places come to the table. */
  | { do: 'attach'; ids: string[]; /** Any card on the table, or null to take them off. */ to: string | null }
  /** Puts a card on top of another one, which gives it its counters, its note and everything attached. */
  | { do: 'evolve'; id: string; on: string }
  /** Puts a card on top of another one, which is the card from then on, and carries over all that is on it, also its conditions and turns in play. */
  | { do: 'cover'; id: string; on: string }
  /** Takes the top card off again, to the hand. */
  | { do: 'devolve'; id: string }
  /** Damage from another player that is counted apart. */
  | { do: 'damage'; from: number; by: number; seat?: number }
  | ({ do: 'stat'; seat?: number } & Sum)
  | ({ do: 'global' } & Sum)
  | { do: 'turnto'; n?: number; by?: number }
  /** Turns skip a player who is out. Only the host can do it for another `seat`. */
  | { do: 'out'; on: boolean; seat?: number }
  | { do: 'phase'; n?: number; by?: number }
  /** To the question the server asked: `step` says which one. */
  | { do: 'answer'; step: number; port: string; value?: number; /** Cards that were chosen. */ ids?: string[] }
  /** Ends the questions of the setup or of a card. The cards stay where they are. */
  | { do: 'byhand' }
  /** The next card of this player that a limit forbids can be played all the same. Everybody is told. */
  | { do: 'allow' }
  /** Asks which attack, and carries it out. With `id` only those of that card count, and `key` from an ActionReference names one, so that nothing is asked. */
  | { do: 'attack'; id?: string; key?: string }
  /** Takes the card in the place in front back to the others, for what that costs. */
  | { do: 'retreat' }
  /** Uses what this card in play lets its player do, or asks which one of all their cards. */
  | { do: 'ability'; id?: string; /** One of several on that card, from an ActionReference: nothing is asked. */ key?: string }
  | { do: 'peek'; id: string }
  | { do: 'browse'; zone: string; /** Only the top cards. */ n?: number }
  | { do: 'show'; zone?: string; n?: number; ids?: string[]; /** One player, or null for everybody. */ to: number | null }
  | { do: 'arrow'; from: Point; to: Point }
  | { do: 'erase' }
  | { do: 'hide' }
  | { do: 'restart' }

/** Things that change the game for everybody, and so need everybody's agreement. */
export type Proposal = 'swap-clockwise' | 'swap-counterclockwise' | 'clear-table' | 'shuffle-all' | 'new-game' | 'load'

export type CardToServer =
  | Command
  | { do: 'deck'; text?: string; pool?: string; file?: string; name: string; /** Refuse the deck if the game's building rules find a problem with it. */ strict?: boolean }
  /** Opens a booster pack into a zone. Which cards come is up to the server. */
  | { do: 'pack'; title: string; to: string }
  | { do: 'spawn'; name?: string; card?: number; at: Spot[] }
  | { do: 'tokens' }

export interface PlayerInfo extends PlayerBase { mat: string | null; stats: number[]; /** Such as commander damage, by the seat it came from. */ damage: Record<number, number>; deck: string | null }
export interface SeenCard { id: string; front: CardFront; /** Whose card it is, in a shared zone. */ owner?: number; /** What `tax` of our plugin counts, once it was used. */ tax?: number }
export interface TableCard {
  id: string; owner: number; holder: number; up: boolean; x: number; z: number; turn: number; front: CardFront | null
  /** Left out when there is nothing to tell. */
  counters?: Record<string, number>; note?: string; hover?: true; still?: true; under?: boolean; on?: string; back?: string; tax?: number; /** It is gone when it leaves the table. */ token?: true
}
/** A hidden zone is only a number: how many cards lie there. If some of them lie face up, those are SeenCards and the others are null. */
export type ZoneView = number | (SeenCard | null)[]
export interface TableView { zones: Record<string, ZoneView>; table: TableCard[] }

export interface StateMessage {
  t: 'state'; full: boolean
  /** Only what changed, by `seat/zone`. Null when the seat is gone. */
  zones: Record<string, ZoneView | null>
  table: { set: TableCard[]; /** All cards from bottom to top, when that changed. */ order?: string[] }
  /** Which card became which, so it can be seen moving. */
  moves: [from: string, to: string][]
  shuffled?: string
  /** Cards that have just been put face up on the table or turned over there, of those this viewer sees. Not the ones that were there before, such as when coming back. */
  played?: string[]
  /** Cards that have just come into play or left it for the discard pile. */
  cries?: Cry[]
  /** The one thing worth a close look in what just happened. Only for that moment: it is never saved. */
  cue?: ActionCue
  /** Attacks, abilities and cards with an animation that were just carried out to their end, in order. `cue` is never about one of these. */
  actions?: BattleAction[]
}
/** What happened to the card of a cue. */
export type ActionKind = 'play' | 'attack' | 'ability' | 'tap' | 'untap' | 'turn' | 'flip' | 'move' | 'switch' | 'attach' | 'detach' | 'control' | 'leave'
/** A close look at a card, for the Action Cam. It only names what this viewer sees. */
export interface ActionCue {
  /** The card to look at, by the id this viewer knows it by. */ id: string
  kind: ActionKind
  /** What is printed on that card. */ name: string
  /** The attack, ability or card that did it. Left out when nobody knows a cause, so that `text` is only what the card says. */ title?: string
  /** What an attack costs, as `[R][C]`, and its damage as printed, such as `30+`. */ cost?: string; damage?: string
  /** What is printed for that attack, ability or cause, or else on the card. It may be empty. */ text: string
  /** Another card that caused it. */ source?: { id: string; name: string }
}
/** The cry of what is on a card, by its number. `low` when it falls. */
export interface Cry { n: number; low?: true }
/** A card or mechanic that a text names, from letter `at` on. */
export type Link = MentionLink<CardFront>
export interface RoomInfo extends RoomBaseInfo, ZoneSet { chooseFormat?: boolean; cardPools?: boolean; plugin: string; back: string; stats: string[]; globals: string[]; phases: string[]; actions: Action[]; cardActions: Action[]; chat: string[]; /** What one counter of a colour stands for, when that is not 1. */ worth: Record<string, number>; peek: boolean; ours: Ours | null }
/** While a game is set up or a card is carried out: the question to this player, if there is one, and who else has to answer. */
export interface Asked { question: { step: number; title: string; text: string; choices: { port: string; value?: number; label: string }[]
  /** What to choose from, and how many. Those that are not `ok` are only there to be seen. */ hint?: string; cards?: { id: string; ok: boolean; front: CardFront; /** The card it is on. */ on?: string }[]; least?: number; most?: number; ordered?: boolean } | null; /** The card it is about, or null while the game is set up. */ card: string | null; waiting: string[] }
export interface Arrow { seat: number; from: Point; to: Point }
export interface TableInfo {
  guide?: {
    label: string; priority?: number; passes: number
    /** Absent while playing, null for a draw. */ winner?: number | null
    details?: string[]
    mana: Record<number, string[]>
    /** Bottom first. Only committed spells and abilities are public. */
    stack: { id: string; name: string; controller: number; owner: number; ability?: true }[]
  }
  format?: string
  /** Public match identity for development music. A winner requires an explicit rules announcement. */
  music?: { seed: string; winner?: number }
  turn: { n: number; phase: number; seat: number | null; /** What counters do between turns is already done. */ between?: true }; globals: number[]; arrows: Arrow[]; hidden: number[]; /** Seats that get no more turns. */ out: number[]; /** Attacks carried out at this table so far, with the one that waits for an answer. */ attacks: number; attacking?: true; /** In games with music for that: the type, or the name if that has its own, of what these seats have in front, then those on the bench, the most common first. Empty with nothing in front, and left out for players who show nothing. */ types?: Record<number, string[]>
}

export type CardToClient =
  | { t: 'chooseFormat'; guided?: Guidance; offerTurns?: boolean; hints: Record<string, string>; formats: readonly string[]; selected: string; warnings: string[]; confirmation?: string }
  | StateMessage
  | { t: 'peek'; front: CardFront }
  | { t: 'table'; info: TableInfo }
  | { t: 'browse'; zone: string; cards: SeenCard[]; /** Only the top of the pile. */ part: boolean }
  /** Cards somebody shows you. They carry no ids: those would let you recognise the cards later. */
  | { t: 'shown'; by: string; from: string; cards: CardFront[]; /** Seen in passing, while the cards move. */ brief?: true }
  | { t: 'tokens'; cards: FoundCard[] }
  /** Null when nobody is asked anything any more. */
  | { t: 'asked'; asked: Asked | null }
  /** The cards in your hand that you can play now and those in play that can attack or have an ability you can use, and the type of each, or '' if it has none. Nobody else is told. */
  | { t: 'playable'; cards: Record<string, string>; /** What can be done with each of these cards. */ options: Record<string, CardActionAvailability> }
  | { t: 'left'; n: number }

/** The counter a player loses by, if the game has one. */
export function lifeStat({ stats, ours }: Pick<RoomInfo, 'stats' | 'ours'>) { const name = (ours?.versus?.stat ?? 'Life').toLowerCase(); return stats.findIndex(s => s.toLowerCase() === name) }
/** Whether a player's life just ran out. */
export function lostLife(room: Pick<RoomInfo, 'stats' | 'ours'>, old: number[] | undefined, now: number[]) { const i = lifeStat(room); return i >= 0 && !!old && old[i] > 0 && now[i] <= 0 }

/** Joins the changes in a message to what was known before. */
export function applyState(old: TableView, m: StateMessage): TableView {
  const zones = m.full ? {} : { ...old.zones }
  for (const [k, v] of Object.entries(m.zones)) if (v === null) delete zones[k]; else zones[k] = v
  const cards = new Map((m.full ? [] : old.table).map(c => [c.id, c])); for (const c of m.table.set) cards.set(c.id, c)
  const table = m.table.order ? m.table.order.flatMap(id => cards.get(id) ?? []) : [...cards.values()]
  return { zones, table }
}

/** Every card as the table should show it. */
export function cardViews(view: TableView, zones: RoomInfo['zones'] | undefined): CardView[] {
  const out: CardView[] = [], still = { x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null }
  for (const [key, cards] of Object.entries(view.zones)) {
    const cut = key.indexOf('/'), owner = Number(key.slice(0, cut)), zone = key.slice(cut + 1)
    if (typeof cards === 'number') { for (let i = 0; i < cards; i++) out.push({ id: placeId(owner, zone, i), owner, holder: owner, zone, index: i, faceUp: false, front: null, ...still }) } else {
      // Only the top of a pile (or all that face up in a grid) can be seen, so only those need a picture.
      const grid = zones?.find(z => z.key === zone)?.grid
      cards.forEach((c, i) => c ? out.push({ id: c.id, owner: c.owner ?? owner, holder: owner, zone, index: i, faceUp: true, front: zone === HAND || grid || i >= cards.length - 3 ? c.front : null, ...still, tax: c.tax }) : out.push({ id: placeId(owner, zone, i), owner, holder: owner, zone, index: i, faceUp: false, front: null, ...still }))
    }
  }
  view.table.forEach((c, index) => out.push({ id: c.id, owner: c.owner, holder: c.holder, zone: TABLE, index, faceUp: c.up, x: c.x, z: c.z, turn: c.turn, counters: c.counters ?? {}, note: c.note ?? '', hover: !!c.hover, still: !!c.still, on: c.on ?? null, under: !!c.under, front: c.front, back: c.back ?? null, tax: c.tax, token: c.token }))
  return out
}
