import type { TrackTiming } from './music.ts'

export const BAR = 4

export const maxBeatsPerSecond = (track: TrackTiming) =>
  Math.max(track.bpm, track.calm?.bpm ?? 0, ...(track.pace ?? [])) / 60

/** MIDI pitch, absolute onset and end in beats, then release in seconds. */
export interface HeldNote { note: number; at: number; end: number; release: number }
export interface HarmonyBar {
  chord: number[] // pitch classes
  safe: boolean // can enter on this downbeat without missing a held voice
  idle: HeldNote[]
  combat: HeldNote[]
}

export interface Handoff {
  kind: 'stagger' | 'common' | 'pulse'
  /** Incoming beat where pitched parts resume after a bridge. Zero means the loop opening. */
  resume?: number
  note?: number
  /** Outgoing MIDI notes to audition against the incoming harmony. */
  conflicts?: number[]
}

const clashes = (pitch: number, chord: number[]) => !chord.includes(pitch) &&
  chord.some(other => [1, 11].includes(Math.abs(pitch - other)))
const compatible = (a: number[], b: number[]) =>
  a.some(p => b.includes(p)) && !a.some(p => clashes(p, b)) && !b.some(p => clashes(p, a))

/** A pickup spans the rest of this bar and one complete bar. Check both
 * harmonies before letting them overlap. A bridge can skip the pickup's
 * first chord, so its shared tone must resolve into the actual return bar. */
export function routeHandoff(old: TrackTiming, next: TrackTiming, beat: number, entry: number, mix: number): Handoff {
  const i = Math.floor(beat / BAR), j = Math.floor(entry / BAR)
  const a = old.harmony?.[i], b = next.harmony?.[j]
  const after = old.harmony?.[(i + 1) % old.harmony.length], last = next.harmony?.[j + 1]
  const resume = last?.safe === false ? 0 : (j + 1) * BAR
  const target = resume ? last : next.harmony?.[0]
  if (!a?.chord.length || !b?.chord.length || !after?.chord.length || !last?.chord.length || !target?.chord.length)
    return { kind: 'pulse', resume }

  // Bound pre-existing releases by the outgoing score’s fastest tempo,
  // matching the arranger’s index of notes ringing across bar lines.
  const beatsPerSecond = maxBeatsPerSecond(old)
  const ringing = [...(mix < 1 ? a.idle : []), ...(mix > 0 ? a.combat : [])]
    .filter(n => n.at < beat && n.end + n.release * beatsPerSecond > beat)
  const conflicts = [...new Set(ringing.filter(n => clashes(n.note % 12, b.chord)).map(n => n.note))]
  if (!conflicts.length && b.safe && compatible(a.chord, b.chord) && compatible(after.chord, last.chord))
    return { kind: 'stagger' }

  const review = conflicts.length ? { conflicts } : {}
  const shared = a.chord.find(p => target.chord.includes(p) && !ringing.some(n => clashes(n.note % 12, [p])))
  // A very late change leaves too little room for an extra attack and release.
  if (shared !== undefined && (resume || next.len) - entry >= 1)
    return { kind: 'common', note: 60 + shared, resume, ...review }
  return { kind: 'pulse', resume, ...review }
}
