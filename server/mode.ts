import type { Guidance } from '../shared/platformMessages.ts'
import type { TableLayout } from '../shared/layout.ts'
import type { Now, TimingStyle, TrackTiming } from '../shared/music.ts'
import type { MusicCue } from '../shared/musicMemory.ts'
import type { LogLine, MentionFront, MentionLink, Profile, RoomBaseInfo } from '../shared/platformMessages.ts'
import type { RollArea, RollObstacle, SeatRole, Viewer } from '../shared/types.ts'
import type { SavedMusicTimeline } from './music.ts'
import type { Recorder } from './recorder.ts'
import type { Drawn } from './roll.ts'

export class Refused extends Error {}
export const clean = (s: string, most: number) => s.replace(/\p{C}/gu, ' ').trim().slice(0, most)
/** Puts names in the place of seat numbers. The marks around them cannot occur in card names or chat. */
export const withNames = (text: string, name: (seat: number) => string) => text.replace(/\u0001(\d+)\u0001/g, (_, n: string) => name(Number(n)))

/** One open browser connection. The room does not care how messages travel. */
export interface Link { send<M extends { t: string }>(m: M): void; close(): void }

export interface SeatRecord extends Profile {
  key: string
  role?: SeatRole
  portrait: string | null
  mat: string | null
  deck: string | null
  /** Written down, not shown to anyone yet. */
  secret?: string
}

/** A line of the log as it is kept on disk: mode-specific mention references stay raw until sent. */
export type SavedLogLine = Omit<LogLine<MentionFront>, 'links'> & { links?: unknown[] }

export interface SavedRoom {
  id: string
  /** Tabletop mode identifier (e.g. 'card', 'sandbox'). Omitted in legacy card-table saves, which default to 'card'. */
  mode?: string
  plugin: string
  players: Record<number, SeatRecord>
  host: number | null
  log: SavedLogLine[]
  music?: { timeline: SavedMusicTimeline; input: unknown }
  /** Never the password itself. */
  password?: { salt: string; hash: string } | null
  /** Nobody may watch. */
  playersOnly?: boolean
  /** Mode-owned state for new modes. */
  state?: unknown
  /** Legacy card-mode fields preserved verbatim so existing saved rooms and backups stay compatible. */
  rules?: unknown
  game?: unknown
}

/** A named save kept beside the room in `<id>.saves.json`. */
export interface AsideSave {
  name: string
  at: number
  by: string
  players: Record<number, { name: string; deck: string | null }>
  /** Legacy card-mode snapshot field (`GameData`). */
  game?: unknown
  /** Generic mode snapshot field for non-card modes. */
  state?: unknown
}

/** View of a connected client exposed by Room to its active TableMode. */
export interface ModeClient {
  readonly link: Link
  readonly viewer: Viewer
  readonly seat: number | null
}

/** Mode-provided music source consumed by Room's shared RoomMusic timeline. */
export interface ModeMusicSource {
  readonly game: string
  readonly style: TimingStyle<TrackTiming>
  observe(saved?: unknown): { save(): unknown; sample(): { input: Now; cues: MusicCue[] } }
}

/** Narrow platform callbacks a TableMode uses to talk to its Room without knowing about sockets or moderation. */
export interface ModeContext {
  readonly id: string
  readonly saved: SavedRoom
  readonly record: Recorder | null
  clients(): Iterable<ModeClient>
  name(seat: number): string
  playerIds(): { seat: number; id: string }[]
  isHost(seat: number): boolean
  send<M extends { t: string }>(client: ModeClient, message: M): void
  broadcast<M extends { t: string }>(message: M, except?: ModeClient): void
  log(seat: number | null, text: string, more?: Partial<LogLine<MentionFront>>, links?: unknown[]): void
  throwDice(seat: number, text: string, dice: Drawn[], sound: string): void
  clearVote(): void
  tellPlayers(): void
  refreshMusic(joining?: ModeClient): void
  changed(): void
}

export interface PreparedProposal {
  name: string
  guided?: Guidance
  valid(): boolean
}

/**
 * Pluggable tabletop genre engine hosted inside a Room.
 * Owns authoritative game state, per-viewer redaction, layout geometry, mode commands and saves serialization.
 */
export interface TableMode {
  readonly kind: string
  readonly layout: TableLayout
  /** Proposals supported by this mode, mapped to log descriptions (e.g. `{ load: 'go back to a saved game' }`). */
  readonly proposals: Readonly<Record<string, string>>
  /** Room metadata sent inside the `welcome` message. */
  roomInfo(id: string, address: string | null): RoomBaseInfo
  /** Extra per-seat fields merged into `players` broadcast entries. */
  playerExtras(seat: number): Record<string, unknown>
  /** All seats currently tracked by this mode. */
  seats(): number[]
  /** Seats eligible for random picks (defaults to all seats). */
  activeSeats?(): number[]
  /** Whether a seat's local `[x, z]` reach point lies on the table. */
  reachAllowed(seat: number, x: number, z: number): boolean
  /** Dice drop area, obstacles and optional coin scale for a seated player. */
  rollSurface(seat: number): { area: RollArea; obstacles: RollObstacle[]; coin?: number }
  /** Seat lifecycle hooks. */
  onSeatJoin(seat: number): void
  onSeatLeave(seat: number, ctx: ModeContext): void
  /** Sends initial state to a newly joined client. */
  onClientJoin(client: ModeClient, ctx: ModeContext): void
  /** Cleans up per-client diff state on disconnect. */
  onClientLeave(client: ModeClient): void
  /** Handles a mode-specific message from a seated client. Returns true if handled. */
  receive(client: ModeClient, message: Record<string, unknown>, ctx: ModeContext): boolean
  /** Return false to pause before voting, or bind the vote to the reviewed state. */
  prepareProposal?(client: ModeClient, what: string, message: Record<string, unknown>): PreparedProposal | false | undefined
  /** Runs an approved proposal (including `'load'` with the selected `AsideSave`). */
  onProposal(what: string, aside: AsideSave | null, ctx: ModeContext, name?: string, guided?: Guidance): void
  /** Produces the mode payload stored in an AsideSave (`{ game }` or `{ state }`). */
  snapshot(): Pick<AsideSave, 'game' | 'state'>
  /** Copies current authoritative mode state back onto `saved` before disk persistence. */
  persist(saved: SavedRoom): void
  /** Optional chat mention parsing and link resolution. */
  findMentions?(text: string): unknown[]
  resolveMentions?(links: unknown[] | undefined): MentionLink<MentionFront>[]
  /** Optional periodic background work called by `Rooms.tick()`. */
  tick?(ctx: ModeContext): void
  /** Optional synchronized adaptive music source. */
  musicSource?(ctx: ModeContext): ModeMusicSource | null
  /** Current music stream identifier, if any (used to align saved music metadata). */
  musicSeed?(): string | undefined
  /** Optional list of downloadable deck files for `/api/rooms/:id/decks`. */
  deckNames?(): string[]
  /** Optional metadata written to the `open` record event. */
  recordOpen?(): Record<string, unknown>
  /** Optional initial state entries written right after `open` in recordings. */
  recordState?(): Map<string, unknown>
  /** Releases resources when the room closes. */
  close(): void
}

/** Factory registered on `Rooms` for creating and reopening tables of one mode. */
export interface ModeFactory<M extends TableMode = TableMode, S extends SavedRoom = SavedRoom> {
  readonly kind: string
  /** Creatable games advertised by `/api/games`. */
  games(): { id: string; mode: string; cards?: number; title?: string }[]
  /** Whether this factory can create a new table for `gameId`. */
  handles(gameId: string): boolean
  /** Builds the initial persisted room record and mode constructor for a new table. */
  create(id: string, gameId: string): { saved: S; createMode: (ctx: ModeContext) => M }
  /** Upgrades/validates a loaded saved room and returns its mode constructor. */
  open(saved: SavedRoom): { saved: S; createMode: (ctx: ModeContext) => M }
}
