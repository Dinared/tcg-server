import type { Guidance, LogLine, MentionFront, MentionLink, MusicPong, MusicSnapshot, PlayerBase, Profile, RoomBaseInfo, SavedGame, UnnamedInfo, VoiceServer, WatcherInfo } from '../../../shared/platformMessages.ts'
import { ServerClock } from '../../../shared/replay.ts'
import type { Gaze, RollResult } from '../../../shared/types.ts'

export interface PlatformEvents<
  R extends RoomBaseInfo = RoomBaseInfo,
  P extends string = string,
  F extends MentionFront = MentionFront,
> {
  welcome(room: R, you: number | null): void
  players(): void
  log(lines: LogLine<F>[], full: boolean): void
  gaze(seat: number, g: Gaze): void
  reach(seat: number, at: [x: number, z: number] | null): void
  bump(seats: [number, number], hard: boolean): void
  music?(m: MusicSnapshot | MusicPong, received: number): void
  voice(m: { t: 'voice'; voices: { id: string; seat: number; muted: boolean; listens?: true }[]; you: string | null; servers: VoiceServer[] }): void
  signal(from: string, data: string): void
  roll(seat: number, text: string, r: RollResult): void
  whisper(m: { t: 'whisper'; from: string; to: string; text: string; links: MentionLink<F>[] }): void
  saves(l: SavedGame[]): void
  /** The table has a password. */
  password(text: string): void
  vote(m: { t: 'vote'; what: P | null; guided?: Guidance; by: string; waiting: string[]; name?: string; ask: boolean }): void
  notice(text: string): void
  /** The connection was lost (`trying`) or ended for good. */
  offline(text: string, trying: boolean): void
  online(): void
  /** Any mode-specific message not handled by the platform layer. */
  mode?(m: { t: string; [key: string]: unknown }): void
}

const seatKey = (room: string) => `seat ${room}`
export const savedKey = (room: string) => localStorage.getItem(seatKey(room))
/** What the server knows you by while you watch, or after the host sent you away. */
const watchKey = (room: string) => `watch ${room}`
const passKey = (room: string) => `password ${room}`
export const setPassword = (room: string, password: string) => { if (password) sessionStorage.setItem(passKey(room), password) }
export const forget = (room: string) => localStorage.removeItem(seatKey(room))

/**
 * Genre-agnostic WebSocket client for a tabletop room.
 * Handles reconnect backoff, seat/watcher keys, password handshake, presence, voice signaling,
 * dice rolls, chat, votes and saves; forwards mode-specific messages to subclasses or `on.mode`.
 */
export class RoomConnection<
  R extends RoomBaseInfo = RoomBaseInfo,
  Pl extends PlayerBase = PlayerBase,
  P extends string = string,
  F extends MentionFront = MentionFront,
  Out extends { do: string } = { do: string; [key: string]: unknown },
> {
  readonly id: string
  me = -1
  /** Your number while you watch. */
  head: number | null = null
  /** Lets you share your portrait. */
  key: string | null = null
  watchers: WatcherInfo[] = []
  unnamed: UnnamedInfo[] = []
  host: number | null = null
  room!: R
  players: Pl[] = []
  watching = 0
  locked = false
  playersOnly = false
  readonly clock = new ServerClock()

  private ws: WebSocket | null = null
  private ended = false
  private tries = 0
  /** The key said hello with. */
  private tried: string | null = null
  protected readonly events: PlatformEvents<R, P, F>
  private profile: Profile | null
  private watch: boolean
  private pass: string | undefined

  /** With `watch`, or without a profile and without an earlier seat, you only watch. */
  constructor(id: string, profile: Profile | null, watch: boolean, events: PlatformEvents<R, P, F>) {
    this.id = id
    this.watch = watch
    this.pass = sessionStorage.getItem(passKey(id)) ?? undefined
    this.profile = profile
    this.events = events
    this.connect()
  }

  private connect() {
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${this.id}`)
    ws.onopen = () => this.hello()
    ws.onmessage = e => this.handle(JSON.parse(String(e.data)) as { t: string; [key: string]: unknown })
    ws.onclose = () => {
      if (this.ended) return
      this.events.offline('Connection lost. Trying again…', true)
      setTimeout(() => this.connect(), Math.min(8000, 400 * 2 ** this.tries++) * (0.8 + Math.random() * 0.4))
    }
  }

  private hello() {
    this.key = null
    this.ws!.send(JSON.stringify({ do: 'hello', key: this.tried = savedKey(this.id) ?? localStorage.getItem(watchKey(this.id)), profile: this.profile, watch: this.watch, password: this.pass }))
  }

  /** Tries a password. It is kept until this tab is closed, for when the connection breaks. */
  enter(password: string) {
    this.pass = password
    setPassword(this.id, password)
    if (this.ws?.readyState === WebSocket.OPEN) this.hello()
  }

  /** Hook for subclasses to reset mode state when a fresh `welcome` arrives. */
  protected onWelcome(_room: R, _you: number | null) {}
  /** Hook for subclasses to handle mode-specific server messages. */
  protected onModeMessage(m: { t: string; [key: string]: unknown }) { this.events.mode?.(m) }

  private handle(m: { t: string; [key: string]: unknown }) {
    switch (m.t) {
      case 'welcome': {
        const w = m as { t: 'welcome'; room: R; you: number | null; head: number | null; key: string | null; now: number }
        this.tries = 0; this.clock.hear(w.now); this.room = w.room
        this.head = w.head; this.key = w.key
        if (w.key) localStorage.setItem((w.you === null ? watchKey : seatKey)(this.id), w.key)
        // A seat we lost while away: start over instead of showing someone else's table.
        if (this.me >= 0 && w.you !== this.me) return location.reload()
        this.me = w.you ?? -1
        this.onWelcome(w.room, w.you)
        this.events.online()
        return this.events.welcome(w.room, w.you)
      }
      case 'address':
        if (this.room) this.room.address = m.address as string | null
        return
      case 'players': {
        const p = m as { t: 'players'; players: Pl[]; watchers: WatcherInfo[]; unnamed: UnnamedInfo[]; host: number | null; watching: number; locked: boolean; playersOnly: boolean }
        this.players = p.players; this.watchers = p.watchers; this.unnamed = p.unnamed; this.host = p.host; this.watching = p.watching; this.locked = p.locked; this.playersOnly = p.playersOnly
        return this.events.players()
      }
      case 'log': return this.events.log(m.lines as LogLine<F>[], !!m.full)
      case 'gaze': return this.events.gaze(m.seat as number, m.gaze as Gaze)
      case 'reach': return this.events.reach(m.seat as number, m.at as [x: number, z: number] | null)
      case 'bump': return this.events.bump(m.seats as [number, number], m.hard as boolean)
      case 'music': case 'musicPong': return this.events.music?.(m as unknown as MusicSnapshot | MusicPong, performance.now() / 1000)
      case 'voice': return this.events.voice(m as { t: 'voice'; voices: { id: string; seat: number; muted: boolean; listens?: true }[]; you: string | null; servers: VoiceServer[] })
      case 'signal': return this.events.signal(m.from as string, m.data as string)
      case 'roll': return this.events.roll(m.seat as number, m.text as string, m.result as RollResult)
      case 'whisper': return this.events.whisper(m as { t: 'whisper'; from: string; to: string; text: string; links: MentionLink<F>[] })
      case 'vote': return this.events.vote(m as { t: 'vote'; what: P | null; guided?: Guidance; by: string; waiting: string[]; name?: string; ask: boolean })
      case 'saves': return this.events.saves(m.saves as SavedGame[])
      case 'password': return this.events.password(m.text as string)
      case 'notice': return this.events.notice(m.text as string)
      case 'gone': {
        this.ended = true
        // Another window of this browser may have sat down since.
        if ([this.tried, this.key].includes(savedKey(this.id))) forget(this.id)
        // The server still has to know you by it, or you would be somebody new.
        if (m.away) { const known = this.key ?? this.tried; if (known) localStorage.setItem(watchKey(this.id), known) }
        return this.events.offline(m.text as string, false)
      }
      default: return this.onModeMessage(m)
    }
  }

  send(m: Out) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
    else this.events.notice('Not connected right now')
  }

  /** For what nobody has to be told about when it does not get through. */
  quietly(m: Out) {
    if ((this.me >= 0 || this.head !== null) && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  gaze(gaze: Gaze) { this.quietly({ do: 'gaze', gaze } as unknown as Out) }
  reach(at: [x: number, z: number] | null) { this.quietly({ do: 'reach', at } as unknown as Out) }
  bump(seat: number, hard: boolean) { this.quietly({ do: 'bump', seat, hard } as unknown as Out) }
  roll(sides: number, n = 1) { this.send({ do: 'roll', sides, n } as unknown as Out) }

  /** A seated player, or somebody who watches. */
  person(seat: number) { return this.player(seat) ?? this.watchers.find(w => w.seat === seat) }
  player(seat: number) { return this.players.find(p => p.seat === seat) }

  close() { this.ended = true; this.ws?.close() }
}
