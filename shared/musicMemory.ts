/** Only the game plugin can establish these cues from public play. */
export interface MusicCue {
  game: string
  seq: number
  seat: number
  kind: 'lead' | 'commander' | 'evolve' | 'winner' | 'replace' | 'reset'
  theme: string | null
  tune: string | null
}

export interface Callback {
  kind: 'return' | 'commander' | 'evolve' | 'winner'
  seat: number
  theme: string | null
  tune: string | null
  intensity: number
}

interface Motif {
  theme: string
  tune: string | null
}

interface Departure {
  theme: string
  tune?: string | null
  at: number
  interveningLead: boolean
}

interface SeatMemory {
  seat: number
  opening: Motif | null
  lead: Motif | null
  departures: Departure[]
  pending: Callback | null
}

export interface MusicMemoryPosition {
  version: 1
  game: string | null
  seq: number
  seats: SeatMemory[]
  lastSection: number | null
  /** Elapsed room beat of the latest lead return, independent of the score's downbeat. */
  lastReturnBeat?: number
  ended: boolean
  ending: Callback | null
}

const SECTION_BEATS = 32
const RECENT_DEPARTURES = 4
const SEAT_LIMIT = 10

function empty(game: string | null = null, seq = -1): MusicMemoryPosition {
  return { version: 1, game, seq, seats: [], lastSection: null, ended: false, ending: null }
}

function identity(motif: Motif | Departure | null) {
  return motif?.tune ?? motif?.theme
}

export class MusicMemory {
  private position = empty()

  save(): MusicMemoryPosition {
    return structuredClone(this.position)
  }

  restore(position: MusicMemoryPosition) {
    if (position.version !== 1) throw new Error('Unsupported music memory position')
    this.position = structuredClone(position)
  }

  observe(event: MusicCue, beat: number) {
    const position = this.position
    if (event.game === position.game && event.seq <= position.seq) return
    if (event.kind === 'reset') {
      this.position = empty(event.game, event.seq)
      return true
    }
    if (position.game !== null && event.game !== position.game) return
    position.game = event.game
    position.seq = event.seq
    if (!Number.isInteger(event.seat) || event.seat < 0 || event.seat >= SEAT_LIMIT) return
    if (position.ended) return

    const existing = position.seats.find(seat => seat.seat === event.seat)
    if (event.kind === 'replace') {
      position.seats = position.seats.filter(seat => seat.seat !== event.seat)
      return true
    }
    if (event.kind === 'winner') {
      position.ended = true
      for (const seat of position.seats) seat.pending = null
      if (existing?.opening) position.ending = { kind: 'winner', seat: event.seat, ...existing.opening, intensity: 1 }
      return true
    }

    const motif = event.theme === null ? null : { theme: event.theme, tune: event.tune }
    if (motif === null && (event.kind !== 'lead' || !existing)) return
    const memory: SeatMemory = existing ?? { seat: event.seat, opening: null, lead: null, departures: [], pending: null }
    if (!existing) position.seats.push(memory)

    const previous = memory.lead
    const next = identity(motif)
    const continuation = next !== undefined && next === identity(previous)
    if (!continuation) {
      const departure = memory.departures.find(item => identity(item) === next || item.tune === undefined && item.theme === motif?.theme)
      memory.departures = memory.departures.filter(item => item !== departure)
      if (previous) memory.departures.unshift({ ...previous, at: beat, interveningLead: false })
      if (motif) for (const item of memory.departures) item.interveningLead = true
      memory.departures.length = Math.min(memory.departures.length, RECENT_DEPARTURES)
      memory.pending = null
      if (event.kind === 'lead' && motif && departure?.interveningLead && beat - departure.at >= SECTION_BEATS) {
        memory.pending = { kind: 'return', seat: event.seat, ...motif, intensity: 1 }
      }
    } else if (memory.pending?.kind === 'return' && motif) {
      Object.assign(memory.pending, motif)
    }

    memory.lead = motif
    memory.opening ??= motif
    if (motif && (event.kind === 'commander' || event.kind === 'evolve' && (!continuation || motif.theme === previous?.theme))) {
      // A command-zone return is already the second or a later entrance.
      memory.pending = { kind: event.kind, seat: event.seat, ...motif, intensity: event.kind === 'commander' ? 2 : 1 }
    }
    return true
  }

  poll(beat: number, busy: boolean, playingTune?: string | null, section = Math.floor(beat / SECTION_BEATS), activeSeat?: number | null): Callback | null {
    const position = this.position
    if (position.ending) {
      const ending = position.ending
      position.ending = null
      position.lastSection = section
      return ending
    }
    if (position.ended || busy || position.lastSection === section) return null
    for (const seat of position.seats) {
      if (activeSeat !== undefined && activeSeat !== seat.seat) continue
      const callback = seat.pending
      if (!callback || (playingTune !== undefined && callback.tune !== null && callback.tune !== playingTune)) continue
      if (callback.kind === 'return' && position.lastReturnBeat !== undefined && beat - position.lastReturnBeat < SECTION_BEATS) continue
      seat.pending = null
      position.lastSection = section
      if (callback.kind === 'return') position.lastReturnBeat = beat
      return callback
    }
    return null
  }
}
