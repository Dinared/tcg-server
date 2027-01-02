import type { CardToClient, CardToServer, PlayerInfo, Proposal, RoomInfo } from './cardMessages.ts'
import type { LogLine as PlatformLogLine, PlatformToClient, PlatformToServer } from './platformMessages.ts'
import type { CardFront } from './types.ts'

export { WATCHERS, unnamed } from './platformMessages.ts'
export type { MentionFront, MentionLink, MusicChange, MusicPong, MusicRequest, MusicSnapshot, PlayerBase, Profile, RoomBaseInfo, SavedGame, UnnamedInfo, VoiceServer, WatcherInfo, PlatformToClient, PlatformToServer } from './platformMessages.ts'
export { applyState, cardViews, lifeStat, lostLife } from './cardMessages.ts'
export type { ActionCue, ActionKind, ActionReference, Arrow, Asked, CardActionAvailability, CardToClient, CardToServer, Command, Cry, Link, PlayerInfo, Point, Proposal, RoomInfo, SeenCard, StateMessage, TableCard, TableInfo, TableView, ZoneView } from './cardMessages.ts'

export type LogLine = PlatformLogLine<CardFront>
export type ToServer = PlatformToServer<Proposal> | CardToServer
export type ToClient = PlatformToClient<RoomInfo, PlayerInfo, Proposal, CardFront> | CardToClient
