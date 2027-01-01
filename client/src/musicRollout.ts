import type { MusicPong, MusicRequest, MusicSnapshot, RoomInfo } from '../../shared/messages.ts'
import { HANDHELD, type Music, type Track } from './music.ts'
import { MusicConnection } from './musicSync.ts'
import type { MusicTrace } from './musicTrace.ts'

const SNAPSHOT_TIMEOUT = 15_000

export function tableMusicOptions(room: Pick<RoomInfo, 'ours'>, query: URLSearchParams, development: boolean) {
  const adaptive = room.ours?.extends === 'pokemon' && !!room.ours.themes && query.get('adaptive') !== '0'
  return { adaptive, capture: adaptive && development && query.get('musicTrace') === '1' }
}

/** Use the local arrangement until this socket delivers a compatible score for the table's match. */
export class TableMusicRollout {
  private seed?: string
  private connection?: MusicConnection<Track>
  private shared = false
  private timeout?: number
  private pending?: { message: MusicSnapshot; received: number }

  constructor(
    playback: Pick<Music, 'useSync' | 'updateSync'>,
    send: (request: MusicRequest) => void,
    trace?: MusicTrace,
  ) {
    this.playback = playback
    this.send = send
    this.trace = trace
  }

  private playback: Pick<Music, 'useSync' | 'updateSync'>
  private send: (request: MusicRequest) => void
  private trace?: MusicTrace

  match(seed?: string) {
    if (seed === this.seed) return false
    this.seed = seed
    this.detach()
    const pending = this.pending
    this.pending = undefined
    if (pending && pending.message.game === seed) this.receive(pending.message, pending.received)
    return true
  }

  /** Keep the current arrangement through a retry, with no further probes on the old socket. */
  disconnect() {
    this.pending = undefined
    this.clearTimeout()
    this.connection?.close()
  }

  /** Each socket can reconnect to an older server or a new monotonic clock. */
  welcome() {
    this.seed = undefined
    this.pending = undefined
    this.detach()
  }

  receive(message: MusicSnapshot | MusicPong, received: number) {
    if (message.t === 'musicPong') {
      const connection = this.connection
      if (!connection) return
      connection.receive(message, received)
      if (!this.shared && connection.sync.clockReady) {
        this.shared = true
        this.playback.useSync(connection.sync)
      }
      return
    }
    if (message.version !== 1 || message.position?.version !== 1) return
    if (message.game !== this.seed) {
      // A join can send its snapshot ahead of the first table state.
      this.pending = { message, received }
      return
    }
    const connection = this.connection ?? new MusicConnection(HANDHELD, this.send, this.trace)
    try {
      connection.receive(message, received)
    } catch {
      // A server on another revision can refer to tracks this client does not know.
      connection.close()
      this.detach()
      return
    }
    this.connection = connection
    this.clearTimeout()
    this.timeout = window.setTimeout(() => this.detach(), SNAPSHOT_TIMEOUT)
    if (this.shared) this.playback.updateSync()
  }

  private clearTimeout() {
    if (this.timeout !== undefined) window.clearTimeout(this.timeout)
    this.timeout = undefined
  }

  private detach() {
    this.clearTimeout()
    this.connection?.close()
    this.connection = undefined
    if (this.shared) {
      this.shared = false
      this.playback.useSync(null)
    }
  }
}
