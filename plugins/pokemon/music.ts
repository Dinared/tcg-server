import type { PlayerInfo, TableInfo } from '../../shared/messages.ts'
import type { MusicCue } from '../../shared/musicMemory.ts'

/** Observe only the public lead of each seat. Bench changes affect the band, not the lead history. */
export class PokemonMusic {
  private seats = new Map<number, { id: string; theme: string | null }>()
  private seq = 0
  private game?: string
  private finished = false

  update(info: Pick<TableInfo, 'types' | 'out' | 'music'>, players: Pick<PlayerInfo, 'id' | 'seat'>[], tuneOf: (theme: string) => string): MusicCue[] {
    if (!info.music) return []
    const { seed, winner } = info.music, events: MusicCue[] = []
    const add = (seat: number, kind: MusicCue['kind'], theme: string | null = null) =>
      events.push({ game: seed, seq: ++this.seq, seat, kind, theme, tune: theme && tuneOf(theme) })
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
      const theme = info.out.includes(seat) ? null : info.types?.[seat]?.[0] ?? null
      const previous = this.seats.get(seat)?.theme
      this.seats.set(seat, { id, theme })
      if (theme === (previous ?? null)) continue
      // Two public stages from one musical family share the same phrase.
      const sameFamily = previous && theme && tuneOf(previous) === tuneOf(theme)
      add(seat, sameFamily ? 'evolve' : 'lead', theme)
    }
    if (winner !== undefined) {
      add(winner, 'winner')
      this.finished = true
    }
    return events
  }
}
