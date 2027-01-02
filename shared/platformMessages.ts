import type { MusicPosition, Now } from './music.ts'
import type { MusicCue } from './musicMemory.ts'
import type { Gaze, RollResult, SeatRole } from './types.ts'

/** Minimal preview payload attached to inline chat or log links. Modes may attach richer fields. */
export interface MentionFront { url: string; name: string; text: string; explained?: string[] }
/** A referenced entry in a chat or log line, starting at character `at` for `n` characters. */
export interface MentionLink<F extends MentionFront = MentionFront> { at: number; n: number; front: F }
export interface LogLine<F extends MentionFront = MentionFront> { seat: number | null; name: string; text: string; chat?: boolean; sound?: string; aloud?: boolean; /** The language it is read in, when that is known. */ lang?: string; links?: MentionLink<F>[] }

export interface Profile { name: string; color: string }
/** Genre-agnostic participant metadata broadcast to everyone at the table. */
export interface PlayerBase extends Profile { seat: number; /** Another one after they left and sat down again. */ id: string; role?: SeatRole; portrait: string | null; online: boolean }
/** Somebody who watches, as a head that flies around. `seat` tells them apart from players wherever a message has a seat; it starts at `WATCHERS`. */
export interface WatcherInfo extends Profile { seat: number; /** Stays the same when the same browser comes back. */ id: string; portrait: string | null }
export const WATCHERS = 100
/** Somebody who watches without a profile. `n` only tells them apart: the first one is 1. */
export interface UnnamedInfo { /** Another one each time they come, so it says nothing about them. */ id: string; n: number }
/** What they are called. */
export const unnamed = (n: number) => `Unnamed ${n}`
export interface SavedGame { name: string; at: number; by: string; players: string[] }

/** Common fields shared by every room welcome payload regardless of game mode. */
export interface RoomBaseInfo { id: string; /** Tabletop mode identifier, such as 'card' or 'ttrpg'. */ mode?: string; /** Where friends can reach this server, when it knows. */ address: string | null }

/** As browsers want it for RTCPeerConnection. */
export interface VoiceServer { urls: string; username?: string; credential?: string }
export interface MusicChange { at: number; input: Now; cues: MusicCue[] }
/** Monotonic seconds. serverTime is the deadline of the first unsounded step.
 * Each snapshot stands alone, including all changes dated at or after that step. */
export interface MusicSnapshot {
  t: 'music'
  version: 1
  game: string
  /** Anonymous identifier for comparing schedules on one live timeline. */
  traceId?: string
  seq: number
  serverTime: number
  position: MusicPosition
  events: MusicChange[]
}
export interface MusicPong { t: 'musicPong'; localSent: number; serverReceived: number; serverSent: number }
export type MusicRequest = { do: 'musicPing'; localSent: number } | { do: 'musicSnapshot' }

/** False for manual play, true for guided setup, or continue guiding turns after setup. */
export type Guidance = boolean | 'turns'

/** Platform-level messages sent by a client that apply to any tabletop mode. */
export type PlatformToServer<P extends string = string> =
  | MusicRequest
  | { do: 'say'; text: string; /** Everybody's browser reads it out. */ aloud?: boolean }
  | { do: 'whisper'; to: number; text: string }
  | { do: 'secret'; text: string } | { do: 'reveal' }
  | { do: 'roll'; sides: number; n: number }
  | { do: 'random'; low: number; high: number; n: number }
  | { do: 'pick' }
  | { do: 'propose'; what: P; /** Which saved game to load. */ name?: string; format?: string; guided?: Guidance; confirmation?: string } | { do: 'agree'; yes: boolean }
  | { do: 'gaze'; gaze: Gaze }
  /** Where the right hand is while you drag: a place on the table as seen from your seat. Null once you let go. */
  | { do: 'reach'; at: [x: number, z: number] | null }
  /** Your face touched that of somebody else. `hard` when you were fast. */
  | { do: 'bump'; seat: number; hard: boolean }
  /** Whether you take part in the voice chat. The sound itself never comes to the server. */
  | { do: 'voice'; on: boolean; muted?: boolean; /** Only hears the others: no microphone is open. */ listens?: boolean }
  /** Something one browser has to tell another to connect their voices. */
  | { do: 'signal'; to: string; data: string }
  | { do: 'profile'; profile: Profile }
  /** Keeps the whole table under a name, to go back to later. The host can delete one. */
  | { do: 'save'; name: string } | { do: 'saves' } | { do: 'unsave'; name: string }
  /** For the host: a password for everyone who does not sit here yet, or none. */
  | { do: 'password'; password: string }
  /** For the host: only players may be here. Those who watch are sent away. */
  | { do: 'playersonly'; on: boolean }
  /** For the host: sends away another player or somebody who watches, by the `id` they have in the list. They cannot come back. */
  | { do: 'sendaway'; id: string }
  | { do: 'leave' }
  /** For the host: frees the seat of a player who is not connected. They can come back. */
  | { do: 'remove'; seat: number }

/** Platform-level messages broadcast from the server to clients in any tabletop mode. */
export type PlatformToClient<R extends RoomBaseInfo = RoomBaseInfo, Pl extends PlayerBase = PlayerBase, P extends string = string, F extends MentionFront = MentionFront> =
  | MusicSnapshot | MusicPong
  | { t: 'welcome'; room: R; you: number | null; /** Your number among those who watch, if you have a name. */ head: number | null; /** Proves who you are when you come back. */ key: string | null; /** The clock of the server, in milliseconds since 1970. */ now: number }
  | { t: 'address'; address: string | null }
  | { t: 'players'; players: Pl[]; /** Everybody without a seat. */ watching: number; /** Those of them who have a name, and so a head. */ watchers: WatcherInfo[]; /** The others, without a name. */ unnamed: UnnamedInfo[]; host: number | null; /** New people need a password. */ locked: boolean; /** Nobody may watch. */ playersOnly: boolean }
  | { t: 'log'; lines: LogLine<F>[]; full?: boolean }
  | { t: 'gaze'; seat: number; gaze: Gaze }
  /** Where a player's right hand is, seen from their seat, or null when it is back. */
  | { t: 'reach'; seat: number; at: [x: number, z: number] | null }
  /** Two faces touched. After a hard one both go back to where they started. */
  | { t: 'bump'; seats: [number, number]; hard: boolean }
  /** Everyone in the voice chat. `id` is new each time somebody begins; `you` is null while you are not in it. */
  | { t: 'voice'; voices: { id: string; seat: number; muted: boolean; listens?: true }[]; you: string | null; servers: VoiceServer[] }
  | { t: 'signal'; from: string; data: string }
  | { t: 'roll'; seat: number; name: string; /** What the log says once the dice lie still. */ text: string; result: RollResult }
  | { t: 'whisper'; from: string; to: string; text: string; links: MentionLink<F>[] }
  | { t: 'vote'; what: P | null; guided?: Guidance; by: string; waiting: string[]; /** The saved game or proposed format. */ name?: string; /** Whether you still have to answer. */ ask: boolean }
  | { t: 'notice'; text: string }
  | { t: 'saves'; saves: SavedGame[] }
  /** This table has a password. Say hello again with the right one. */
  | { t: 'password'; text: string }
  /** The host sent you away, or the table closed. */
  | { t: 'gone'; text: string; /** The host sent you away. */ away?: true }
