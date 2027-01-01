import { BAR, isPercussion, type Mode } from '../../shared/music.ts'
import { maxBeatsPerSecond, type HarmonyBar, type HeldNote } from '../../shared/harmony.ts'
import type { Tone, Track } from './music.ts'

const pitchClasses = (chord: number[]) => [...new Set(chord.map(note => (note % 12 + 12) % 12))]

// The envelopes of the pitched parts in Synth. The longest voice of the
// layered combat bass determines its release.
const synth: Record<string, { hold: number; rise?: number; fall?: number; pulse?: true }> = {
  lead: { hold: 0.94, pulse: true },
  harm: { hold: 0.9, pulse: true },
  extra: { hold: 0.9, pulse: true },
  bass: { hold: 0.9, pulse: true },
  lead2: { hold: 0.94, rise: 0.008, fall: 0.08, pulse: true },
  harm2: { hold: 0.7, fall: 0.05, pulse: true },
  bass2: { hold: 0.85, rise: 0.006 },
  pad: { hold: 1, rise: 0.5, fall: 0.7, pulse: true },
}

function soundNotes(track: Track, mode: Mode, [part, at, beats, note, loud]: Tone, beatsPerSecond: number): HeldNote[] {
  if (loud <= 0) return []
  if (track.band) {
    if (isPercussion(part)) return []
    // The written envelope is an upper bound when samples run out sooner.
    // The dry voice stops after 1.3 times the release in Orchestra.
    return (track.band[mode][part] ?? []).filter(p => p.loud > 0).map(p => ({
      note: note + (p.up ?? 0), at,
      end: at + Math.max(beats * (p.hold ?? 1), ((p.rise ?? 0.004) + 0.02) * beatsPerSecond),
      release: (p.fall ?? 0.2) * 1.3,
    }))
  }
  if (!Object.hasOwn(synth, part)) return []
  const voice = synth[part]
  const sound = mode === 'idle' ? track.calm ?? track : track
  const warm = voice.pulse && (part === 'lead' || part === 'lead2' ? track.leadSound ?? sound : sound).warm
  const rise = Math.max(voice.rise ?? 0.004, warm ? 0.014 : 0)
  return [{
    note, at,
    end: at + Math.max(beats * voice.hold, (rise + 0.01) * beatsPerSecond),
    release: Math.max(voice.fall ?? 0.03, warm ? 0.07 : 0),
  }]
}

function barsOf(track: Track, chords: number[][]): HarmonyBar[] {
  const bars: HarmonyBar[] = chords.map(chord => ({ chord: pitchClasses(chord), safe: true, idle: [], combat: [] }))
  const beatsPerSecond = maxBeatsPerSecond(track)
  for (const mode of ['idle', 'combat'] as const) {
    for (const tone of track[mode]) for (const note of soundNotes(track, mode, tone, beatsPerSecond)) {
      const through = note.end + note.release * beatsPerSecond
      for (let i = Math.floor(note.at / BAR); i * BAR < through; i++) {
        const target = bars[i % bars.length]
        const shift = Math.floor(i / bars.length) * track.len
        target[mode].push(shift ? { ...note, at: note.at - shift, end: note.end - shift } : note)
        // Entering here would miss a note that is still in its written hold.
        if (note.at < i * BAR && note.end > i * BAR) target.safe = false
      }
    }
    for (const bar of bars) bar[mode].sort((a, b) => a.at - b.at)
  }
  return bars
}

const chordSources = new WeakMap<Track, () => number[][]>()

/** Expose harmony on demand so the legacy player does not build note envelopes. */
export function withHarmony(track: Track, chords: () => number[][]): Track {
  chordSources.set(track, chords)
  let harmony: HarmonyBar[] | undefined
  Object.defineProperty(track, 'harmony', { get: () => harmony ??= barsOf(track, chords()) })
  return track
}

/** Rebuild envelopes for a track whose instruments or notes have been changed. */
export function inheritHarmony(track: Track, source: Track): Track {
  const chords = chordSources.get(source)
  return chords ? withHarmony(track, chords) : track
}
