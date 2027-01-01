import { outgoingTrack } from '../../client/src/musicVariation.ts'
import type { GameMusic } from '../../server/modes/cardMusic.ts'
import { familyMotif, NEUTRAL, themeAgainst, trackNamed, tuneOf } from '../../client/src/themes.ts'
import type { PlayerInfo, TableCard, TableInfo } from '../../shared/messages.ts'
import { FULL, type Now } from '../../shared/music.ts'
import type { MusicCue } from '../../shared/musicMemory.ts'
import { type Field, type Ours, slotOf, vitalsOf } from '../../shared/ours.ts'
import type { CardView } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'

type Player = Pick<PlayerInfo, 'id' | 'seat'>
type Lead = { seat: number; theme: string }
type SeatMemory = { id: string; theme: string | null }
interface PokemonMusicPosition {
  game?: string
  seq: number
  finished: boolean
  seats: [number, SeatMemory][]
}

/** Observe only the public lead of each seat. Bench changes affect the band, not the lead history. */
export class PokemonMusic {
  private seats: Map<number, SeatMemory>
  private seq: number
  private game?: string
  private finished: boolean

  constructor(saved?: PokemonMusicPosition) {
    this.game = saved?.game
    this.seq = saved?.seq ?? 0
    this.finished = saved?.finished ?? false
    this.seats = new Map(saved?.seats.map(([seat, value]) => [seat, { ...value }]))
  }

  save(): PokemonMusicPosition {
    return { game: this.game, seq: this.seq, finished: this.finished, seats: [...this.seats].map(([seat, value]) => [seat, { ...value }]) }
  }

  update(info: Pick<TableInfo, 'types' | 'out' | 'music'> & Partial<Pick<TableInfo, 'hidden'>>, players: readonly Player[], tuneOf: (theme: string) => string): MusicCue[] {
    if (!info.music) return []
    const { seed, winner } = info.music, events: MusicCue[] = []
    const add = (seat: number, kind: MusicCue['kind'], theme: string | null = null, tune: string | null = null) =>
      events.push({ game: seed, seq: ++this.seq, seat, kind, theme, tune })
    if (seed !== this.game) {
      this.game = seed
      this.seq = 0
      this.seats.clear()
      // A late listener cannot know the winner's opening theme.
      this.finished = winner !== undefined
      add(0, 'reset')
    }
    if (this.finished) return events
    for (const [seat, previous] of this.seats) {
      if (players.some(p => p.seat === seat && p.id === previous.id)) continue
      add(seat, 'replace')
      this.seats.delete(seat)
    }
    for (const { seat, id } of players) {
      const theme = info.out.includes(seat) || info.hidden?.includes(seat) ? null : info.types?.[seat]?.[0] ?? null
      const previous = this.seats.get(seat)?.theme ?? null
      this.seats.set(seat, { id, theme })
      if (theme === previous) continue
      const tune = theme === null ? null : tuneOf(theme)
      // A public stage change within a family continues the current tune.
      const continues = previous !== null && tune === tuneOf(previous)
      add(seat, continues ? 'evolve' : 'lead', theme, tune)
    }
    if (winner !== undefined) {
      add(winner, 'winner')
      this.finished = true
    }
    return events
  }
}

const WEAK = 1 / 3

type MoodCard = Pick<CardView, 'zone' | 'faceUp' | 'front' | 'on' | 'counters' | 'holder' | 'x' | 'z'>

/** Field intensity and whether the Active Pokémon has at most a third of its HP left. */
export function mood(ours: Ours | null, views: readonly MoodCard[], seat: number, place: Field['seat']): { heat: number; low: boolean } {
  const lying = views.filter(v => v.zone === TABLE && v.faceUp && v.front), n = lying.filter(v => v.front!.kind === 'evolution' || v.front!.kind === 'energy' && v.on).length
  const low = !!ours?.texts && lying.some(v => {
    const left = v.holder === seat && !v.on ? vitalsOf(ours, v) : null
    return !!left && Number(left.health) <= Number(v.front!.vitals!.health) * WEAK && slotOf({ ours, me: seat, seat: place }, v) === ours.texts!.active
  })
  return { heat: Math.min(1, n / FULL), low }
}

// Tracks provide the same harmonic metadata to the room and the browser.
const tracks = new Map<string, ReturnType<typeof trackNamed>>()
function find(theme: string) {
  const cached = tracks.get(theme), track = cached === undefined ? trackNamed(theme) : cached
  tracks.delete(theme)
  tracks.set(theme, track)
  if (tracks.size > 64) tracks.delete(tracks.keys().next().value!)
  return track
}
export const pokemonTiming = { motif: familyMotif, outgoingTrack, waiting: NEUTRAL, find, tuneOf }

export interface PokemonMusicInputPosition {
  observer: PokemonMusicPosition
  fronts: [number, string][]
  heard: Lead | null
}

/** The table-wide arrangement. The caller supplies the same public cards and players for every listener. */
export class PokemonMusicInput {
  private observer: PokemonMusic
  private fronts: Map<number, string>
  private heard: Lead | null

  constructor(saved?: PokemonMusicInputPosition) {
    this.observer = new PokemonMusic(saved?.observer)
    this.fronts = new Map(saved?.fronts)
    this.heard = saved?.heard ? { ...saved.heard } : null
  }

  save(): PokemonMusicInputPosition {
    return { observer: this.observer.save(), fronts: [...this.fronts], heard: this.heard && { ...this.heard } }
  }

  update(info: TableInfo, players: readonly Player[], ours: Ours, phases: readonly string[], cards: readonly TableCard[], seats: readonly Field['seat'][]): { input: Now; cues: MusicCue[] } {
    const cues = this.observer.update(info, players, tuneOf)
    for (const cue of cues) {
      if (cue.kind === 'reset') { this.fronts.clear(); this.heard = null }
      if (cue.kind === 'replace') {
        this.fronts.delete(cue.seat)
        if (this.heard?.seat === cue.seat) this.heard = null
      }
    }

    const { turn, attacks, attacking, types, out, hidden } = info
    const shown = (seat: number) => hidden.includes(seat) || out.includes(seat) ? undefined : types?.[seat]
    const occupied = new Set(players.map(p => p.seat))
    for (const seat of this.fronts.keys()) if (!occupied.has(seat)) this.fronts.delete(seat)
    for (const seat of occupied) {
      const types = shown(seat)
      if (types?.length) this.fronts.set(seat, types[0])
      else if (!types) this.fronts.delete(seat)
    }

    const seat = turn.seat, current = seat !== null && occupied.has(seat) ? shown(seat) : undefined
    let theme = NEUTRAL
    if (seat !== null && current) {
      if (current.length) {
        const foes = [...this.fronts].filter(([s]) => s !== seat).sort(([a], [b]) => Number(a < seat) - Number(b < seat) || a - b)
        theme = themeAgainst(current, foes.map(([, lead]) => lead))
      } else if (this.heard?.seat === seat) theme = this.heard.theme
    }
    this.heard = seat === null ? null : { seat, theme }

    const feeling = seat !== null && current && seats[seat]
      ? mood(ours, cards.filter(v => !hidden.includes(v.holder)).map(v => ({ ...v, faceUp: v.up, zone: TABLE, on: v.on ?? null, counters: v.counters ?? {} })), seat, seats[seat])
      : { heat: 0, low: false }
    return { input: { seat, theme, attacks, fighting: !!current && (!!attacking || !!ours.phases?.[phases[turn.phase]]?.attack), ...feeling }, cues }
  }
}

export const music: GameMusic = {
  plugin: 'pokemon',
  style: pokemonTiming,
  observe: saved => new PokemonMusicInput(saved as PokemonMusicInputPosition | undefined),
}
