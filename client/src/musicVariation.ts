import { PILOT_SECTIONS, type Variation } from '../../shared/musicVariation.ts'
import type { Tone, Track } from './music.ts'

type Arrangement = Variation['arrangement']
const variants = new WeakMap<Track, Map<Arrangement, Track>>()
const lead = new Set(['lead', 'lead2'])
const doubled = new Set(['extra', 'duet'])
const pulsed = new Set(['harm', 'harm2', 'figure'])
const bass = new Set(['bass', 'bass2'])
const drums = new Set(['k', 't', 's', 'r', 'h', 'o', 'c', 'drum', 'timpani', 'shake'])

function shaped(tone: Tone, note: number, loud: number, beats = tone[2]): Tone {
  return [tone[0], tone[1], beats, note, tone[4] * loud]
}

function arrange(tone: Tone, offset: number, choice: Arrangement, tune: Variation['tune']): Tone | undefined {
  const [part, , beats, note] = tone
  if (choice === 'light') {
    if (doubled.has(part)) return
    if (pulsed.has(part) || drums.has(part) || part === 'motif') {
      if (offset % 1) return
      return shaped(tone, note, offset % 4 === 0 ? 0.75 : 0.55)
    }
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return shaped(tone, note, 0.82)
    if (bass.has(part) && offset % 4 === 0) return shaped(tone, note, 0.85, 2)
    if (part === 'pad') return shaped(tone, note, 0.7)
    if (drums.has(part) && offset % 4 === 0) return shaped(tone, note, 0.38)
    return
  }
  if (offset < 24) return tone
  // The two cadences keep the original harmony and rhythm, including the other
  // colors' calls in mixed teams. The high answer rises into an accented dominant.
  // The low answer drops into the same harmony and lets the accompaniment recede.
  const rise = choice === 'ending-rise'
  const turn = rise && tune === 'fire' ? 30 : 28
  if (lead.has(part) && offset >= turn) return shaped(tone, note + (rise ? 12 : -12), rise ? 1 : 0.78)
  if (!rise && (doubled.has(part) || part === 'glory') && offset >= 28) return
  if (!rise && (drums.has(part) || pulsed.has(part) || part === 'motif')) return shaped(tone, note, 0.6)
  return tone
}

/** Reuse the same arrangement at each loop. The cached track retains the original beat grid. */
export function vary(track: Track, variation: Variation): Track {
  const { tune, arrangement } = variation
  if (track.tune !== tune || arrangement === 'opening' || arrangement === 'bridge') return track
  let cached = variants.get(track)
  if (!cached) variants.set(track, cached = new Map())
  const found = cached.get(arrangement)
  if (found) return found

  const { beats } = PILOT_SECTIONS[tune][arrangement]
  const slot = arrangement === 'light' || arrangement === 'sparse' ? 2 : 3
  const start = slot * beats, end = start + beats
  const apply = (tones: Tone[]) => tones.flatMap(tone => {
    const at = tone[1]
    if (at < start || at >= end) return [tone]
    const changed = arrange(tone, at - start, arrangement, tune)
    return changed ? [changed] : []
  })
  const result = { ...track, idle: apply(track.idle), combat: apply(track.combat) }
  cached.set(arrangement, result)
  return result
}
