import type { CardFront, DieKind, Gaze, RollResult } from './types.ts'
import type { ZoneSet } from './zones.ts'

/** What a player asks the server to do. Everything is about their own cards. */
export type Command =
  | { do: 'draw'; n: number }
  | { do: 'shuffle'; zone: string }
  | { do: 'pile'; ids: string[]; zone: string; at: 'top' | 'bottom' | number }
  | { do: 'place'; moves: { id: string; x: number; z: number }[]; up?: boolean }
  | { do: 'flip'; ids: string[] }
  | { do: 'turn'; ids: string[]; turn: number | 'next' }
  | { do: 'damage'; ids: string[]; by: number }
  | { do: 'untap' }
  | { do: 'stat'; index: number; by: number }
  | { do: 'peek'; id: string }
  | { do: 'browse'; zone: string }
  | { do: 'restart' }
export type ToServer =
  | Command
  | { do: 'deck'; text?: string; file?: string; name: string }
  | { do: 'say'; text: string }
  | { do: 'roll'; dice: DieKind[] }
  | { do: 'gaze'; gaze: Gaze }
  | { do: 'profile'; profile: Profile }
  | { do: 'leave' }
  | { do: 'remove'; seat: number }

export interface Profile { name: string; color: string }
export interface PlayerInfo extends Profile { seat: number; portrait: string | null; mat: string | null; online: boolean; stats: number[]; deck: string | null }
export interface SeenCard { id: string; front: CardFront }
export interface TableCard { id: string; owner: number; up: boolean; x: number; z: number; turn: number; damage: number; front: CardFront | null }
/** Zones a player may not look into are only a number: how many cards lie there. */
export interface TableView { zones: Record<string, number | SeenCard[]>; table: TableCard[] }

export interface StateMessage {
  t: 'state'; full: boolean
  /** Only what changed, by `seat/zone`. Null when the seat is gone. */
  zones: Record<string, number | SeenCard[] | null>
  table: { set: TableCard[]; /** All cards from bottom to top, when that changed. */ order?: string[] }
  /** Which card became which, so it can be seen moving. */
  moves: [from: string, to: string][]
  shuffled?: string
}
export interface LogLine { seat: number | null; name: string; text: string; chat?: boolean }
export interface RoomInfo extends ZoneSet { id: string; plugin: string; back: string; stats: string[]; /** What one point of damage is worth. */ step: number; peek: boolean }
export type ToClient =
  | { t: 'welcome'; room: RoomInfo; you: number | null; /** Proves who you are when you come back. */ key: string | null }
  | StateMessage
  | { t: 'players'; players: PlayerInfo[]; watching: number; host: number | null }
  | { t: 'log'; lines: LogLine[]; full?: boolean }
  | { t: 'gaze'; seat: number; gaze: Gaze }
  | { t: 'roll'; seat: number; name: string; result: RollResult }
  | { t: 'peek'; front: CardFront }
  | { t: 'browse'; zone: string; cards: SeenCard[] }
  | { t: 'left'; n: number }
  | { t: 'notice'; text: string }
  | { t: 'gone'; text: string }

/** Joins the changes in a message to what was known before. */
export function applyState(old: TableView, m: StateMessage): TableView {
  const zones = m.full ? {} : { ...old.zones }
  for (const [k, v] of Object.entries(m.zones)) if (v === null) delete zones[k]; else zones[k] = v
  const cards = new Map((m.full ? [] : old.table).map(c => [c.id, c])); for (const c of m.table.set) cards.set(c.id, c)
  const table = m.table.order ? m.table.order.flatMap(id => cards.get(id) ?? []) : [...cards.values()]
  return { zones, table }
}
