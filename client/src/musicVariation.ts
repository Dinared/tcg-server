import { PILOT_SECTIONS, type Variation } from '../../shared/musicVariation.ts'
import type { Tone, Track } from './music.ts'
import { inheritHarmony } from './musicHarmony.ts'

type Arrangement = Variation['arrangement']
type Pattern = NonNullable<Variation['pattern']>
type Variant = Arrangement | `${'opening' | 'bridge'}-${Pattern}`
const variants = new WeakMap<Track, Map<Variant, Track>>()
const lead = new Set(['lead', 'lead2'])
const doubled = new Set(['extra', 'duet'])
const pulsed = new Set(['harm', 'harm2', 'figure'])
const bass = new Set(['bass', 'bass2'])
const drums = new Set(['k', 't', 's', 'r', 'h', 'o', 'c', 'drum', 'timpani', 'shake'])

function shaped(tone: Tone, note: number, loud: number, beats = tone[2]): Tone {
  return [tone[0], tone[1], beats, note, tone[4] * loud]
}

function grass(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , , note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    if (part === 'extra') return
    // Keep the offbeat replies in the synth accompaniment over a two-beat bass.
    if (pulsed.has(part)) return beat % 1 === 0.5 || beat % 2 === 1 ? shaped(tone, note, 0.68) : undefined
    if (bass.has(part)) return beat % 2 === 0 ? tone : undefined
    if (drums.has(part)) return part === 'k' || part === 'r' || part === 's' ? shaped(tone, note, 0.62) : undefined
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return shaped(tone, note, 0.9)
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.76, 1.5)
    if (part === 'pad') return shaped(tone, note, 0.6)
    if (pulsed.has(part) && offset % 8 === 6.5) return shaped(tone, note, 0.5)
    if (part === 'k' && offset % 8 === 0) return shaped(tone, note, 0.4)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    if (lead.has(part) && offset >= 28) return shaped(tone, note + 12, 1)
    if (part === 'extra' || part === 't') return shaped(tone, note, 1.1)
    return tone
  }
  // Let the bass and the last low answer carry the cadence into the opening.
  if (lead.has(part)) return shaped(tone, offset >= 28 ? note - 12 : note, 0.84)
  if (part === 'extra' && offset >= 28) return
  if (bass.has(part)) return beat % 2 === 0 ? shaped(tone, note, 0.7) : undefined
  if (drums.has(part) || pulsed.has(part)) return beat < 2 ? shaped(tone, note, 0.5) : undefined
  return tone
}

function white(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , , note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Leave room for the second color's call between the half-bar march pulses.
    if (part === 'duet') return
    if (part === 'figure' || part === 'bass' || drums.has(part)) {
      return beat % 2 === 0 ? shaped(tone, note, 0.72) : undefined
    }
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return shaped(tone, note, 0.9)
    if (part === 'pad') return tone
    if (part === 'bass') return beat === 0 ? shaped(tone, note, 0.7, 3) : undefined
    if (part === 'motif') return shaped(tone, note, 0.45)
    if (part === 'duet' || part === 'figure' || drums.has(part)) return
    return tone
  }
  if (choice === 'ending-rise') {
    // The tonic bar opens the fanfare, with the existing choir and drums in support.
    if (lead.has(part) && offset >= 24) return shaped(tone, note + 12, 1)
    if (part === 'glory' && offset >= 24) return shaped(tone, note, 1.18)
    return tone
  }
  if (offset < 16) return tone
  if (lead.has(part) && offset >= 28) return shaped(tone, note - 12, 0.8)
  if (part === 'glory') return
  if (part === 'duet' && offset >= 28) return
  if (drums.has(part) || part === 'figure') return beat === 0 ? shaped(tone, note, 0.45) : undefined
  return tone
}

function water(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , , note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Pick out a 3+3+2 pulse from whichever arpeggio the team is playing.
    if (pulsed.has(part)) return beat === 0 || beat === 1.5 || beat === 3 ? shaped(tone, note, 0.7) : undefined
    if (bass.has(part)) return shaped(tone, note, beat === 0 ? 0.9 : 0.45)
    if (drums.has(part)) return part === 'h' || part === 'k' && beat === 0 ? shaped(tone, note, 0.55) : undefined
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.66, 2.75)
    if (part === 'pad') return shaped(tone, note, 0.64)
    if (pulsed.has(part) && (offset % 8 === 6 || offset % 8 === 6.5)) return shaped(tone, note, 0.48)
    if (part === 'k' && offset % 8 === 0) return shaped(tone, note, 0.4)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    if (lead.has(part)) return shaped(tone, note + 12, 0.92)
    if (part === 'extra') return shaped(tone, note, 0.62)
    return tone
  }
  // The two closing bars hold the same chord. Let the final low answer
  // emerge over its root as the arpeggio and percussion fall away.
  if (lead.has(part)) return shaped(tone, offset >= 28 ? note - 12 : note, 0.84)
  if (part === 'extra') return offset < 28 ? shaped(tone, note, 0.55) : undefined
  if (bass.has(part) && offset >= 28) return beat === 0 ? shaped(tone, note, 0.66, 2.75) : undefined
  if (pulsed.has(part) || drums.has(part)) return offset < 28 && beat < 2 ? shaped(tone, note, 0.55) : undefined
  return tone
}

function green(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Short plucked answers leave space for the partner's call between the bass and drums.
    if (part === 'duet') return
    if (part === 'figure') {
      return beat === 0 || beat % 1 !== 0 ? shaped(tone, note, 0.7, Math.min(beats, 0.3)) : undefined
    }
    if (part === 'motif') return shaped(tone, note, 0.6)
    if (part === 'bass') return beat === 0 || beat >= 2 ? shaped(tone, note, 0.75) : undefined
    if (drums.has(part)) return beat % 2 === 0 ? shaped(tone, note, 0.55) : undefined
    return tone
  }
  if (choice === 'sparse') {
    if (part === 'lead') return tone
    if (part === 'bass' && beat === 0) return shaped(tone, note, 0.66, 3)
    if (part === 'pad') return shaped(tone, note, 0.75)
    if (part === 'motif' && offset % 8 >= 6) return shaped(tone, note, 0.42)
    return
  }
  if (choice === 'ending-rise') {
    if (part === 'lead' && offset >= 28) return shaped(tone, note + 12, 1)
    if ((part === 'glory' || part === 'timpani') && offset >= 24) return shaped(tone, note, 1.12)
    return tone
  }
  if (offset < 16) return tone
  if (part === 'lead' && offset >= 28) return shaped(tone, note - 12, 0.9)
  if (part === 'glory' || part === 'duet' && offset >= 28) return
  if (part === 'bass' && offset >= 28) return beat === 0 ? shaped(tone, note, 0.7, 3) : undefined
  if (part === 'motif' || part === 'figure' || drums.has(part)) {
    return offset < 28 && beat === 0 ? shaped(tone, note, 0.45) : undefined
  }
  return tone
}

function lightning(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Let short offbeat replies come through between the melody's bursts.
    const reply = beat === 1 || beat === 3 || beat === 3.5
    if (part === 'extra') return
    if (pulsed.has(part)) return reply ? shaped(tone, note, 0.65, Math.min(beats, 0.25)) : undefined
    if (bass.has(part)) return beat === 0 || beat >= 2 && beat < 3.5 ? shaped(tone, note, 0.75, Math.min(beats, 0.5)) : undefined
    if (drums.has(part)) {
      const hit = part === 'k' && beat === 0 || (part === 's' || part === 'r') && beat === 3 || part === 'h' && beat === 3.5
      return hit ? shaped(tone, note, 0.6) : undefined
    }
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.74, 0.5)
    if (part === 'pad') return shaped(tone, note, 0.62)
    if (part === 'k' && offset % 8 === 0) return shaped(tone, note, 0.4)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    // The sixteenth-note run releases into one high stab over the drum fill.
    if (lead.has(part) && offset >= 28) return shaped(tone, note + 12, 0.86)
    if (part === 't') return shaped(tone, note, 1.12)
    return tone
  }
  if (lead.has(part) && offset >= 25) return shaped(tone, note - 12, 0.88)
  if (part === 'extra' && offset >= 25) return
  if (bass.has(part) && offset >= 28) return beat === 0 ? shaped(tone, note, 0.68, 1.5) : undefined
  if (pulsed.has(part) || drums.has(part)) return offset < 28 && beat < 1 ? shaped(tone, note, 0.5) : undefined
  return tone
}

function red(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Short strums on the syncopations leave room for the other color's call.
    const stroke = beat === 0.75 || beat === 2.5 || beat === 3.5
    if (part === 'duet') return
    if (part === 'figure') return stroke ? shaped(tone, note, 0.78, Math.min(beats, 0.25)) : undefined
    if (part === 'bass') return beat === 0 || stroke ? shaped(tone, note, 0.76, Math.min(beats, 0.65)) : undefined
    if (drums.has(part)) return beat === 0 || stroke ? shaped(tone, note, 0.55) : undefined
    if (part === 'motif') return shaped(tone, note, 0.66)
    return tone
  }
  if (choice === 'sparse') {
    if (part === 'lead') return tone
    if (part === 'pad') return shaped(tone, note, 0.75)
    if (part === 'bass' && beat === 0) return shaped(tone, note, 0.7, 2.75)
    if (part === 'motif' && offset % 8 >= 6) return shaped(tone, note, 0.36)
    return
  }
  if (choice === 'ending-rise') {
    if (part === 'lead' && offset >= 28) return shaped(tone, note + 12, 0.92)
    if (offset >= 24 && (part === 'glory' || part === 'timpani')) return shaped(tone, note, 1.14)
    return tone
  }
  if (offset < 16) return tone
  if (part === 'lead' && offset >= 28) return shaped(tone, note - 12, 0.9)
  if (part === 'glory' || part === 'duet' && offset >= 28) return
  if (part === 'bass' && offset >= 28) return beat === 0 ? shaped(tone, note, 0.66, 3) : undefined
  if (part === 'motif' || part === 'figure' || drums.has(part)) {
    return offset < 28 && beat < 2 ? shaped(tone, note, 0.48) : undefined
  }
  return tone
}

function psychic(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Alternate an early arpeggio answer with a late one in the next bar.
    if (part === 'extra') return
    if (pulsed.has(part)) {
      const reply = offset % 8 === 1 || offset % 8 === 7
      return reply ? shaped(tone, note, 0.7, Math.min(beats, 0.4)) : undefined
    }
    if (bass.has(part)) return shaped(tone, note, beat === 0 ? 0.82 : 0.45)
    if (drums.has(part)) return part === 'k' ? shaped(tone, note, 0.5) : undefined
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.62, 1.5)
    if (part === 'pad') return shaped(tone, note, 0.63)
    if (pulsed.has(part) && offset % 8 === 7) return shaped(tone, note + 12, 0.4)
    if (part === 'k' && offset % 8 === 0) return shaped(tone, note, 0.36)
    return
  }
  if (offset < 28) return tone
  if (choice === 'ending-rise') {
    // The last two notes lift above the repeating figure and the drum roll.
    if (lead.has(part) && offset >= 30) return shaped(tone, note + 12, 0.88)
    if (part === 'extra' || pulsed.has(part)) return shaped(tone, note, 0.68)
    return tone
  }
  if (lead.has(part)) return shaped(tone, note - 12, 0.95)
  if (part === 'extra') return
  if (pulsed.has(part) || drums.has(part)) return beat === 0 ? shaped(tone, note, 0.42) : undefined
  if (bass.has(part)) return beat === 0 ? shaped(tone, note, 0.66, 2.5) : undefined
  return tone
}

function black(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Let an upper figure answer the low strike around the middle of the bar.
    if (part === 'duet') return
    if (part === 'figure') {
      const reply = beat >= 2 && beat <= 2.5
      return beat === 0 || reply ? shaped(tone, reply ? note + 12 : note, 0.5, Math.min(beats, 0.75)) : undefined
    }
    if (part === 'bass') return beat === 0 ? shaped(tone, note, 0.7, 2.75) : undefined
    if (drums.has(part)) return beat === 0 ? shaped(tone, note, 0.48) : undefined
    if (part === 'motif') return shaped(tone, note, 0.55)
    return tone
  }
  if (choice === 'sparse') {
    if (part === 'lead') return tone
    if (part === 'pad') return shaped(tone, note, 0.8)
    if (part === 'bass' && offset % 8 === 0) return shaped(tone, note, 0.68, 3.5)
    return
  }
  if (choice === 'ending-rise') {
    if (offset < 28) return tone
    if (part === 'lead') return shaped(tone, note + 12, 0.9)
    if (part === 'glory') return shaped(tone, note, 1.18)
    if (part === 'figure' || drums.has(part)) return beat === 0 ? shaped(tone, note, 0.65) : undefined
    return tone
  }
  if (offset < 24) return tone
  if (offset < 28) {
    return part === 'figure' || drums.has(part) ? shaped(tone, note, 0.5) : tone
  }
  // Close on a low held tonic over the organ and choir.
  if (part === 'lead') return shaped(tone, note - 12, 0.88)
  if (part === 'pad') return shaped(tone, note, 0.72)
  if (part === 'bass' && beat === 0) return shaped(tone, note, 0.65, 3.5)
}

function pokemonColorless(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , , note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Keep the half-beat replies over a two-beat bass and a single snare accent.
    if (part === 'extra') return
    if (pulsed.has(part)) {
      const reply = beat % 1 === 0.5 || part === 'harm2' && beat % 2 === 1
      return reply ? shaped(tone, note, 0.72) : undefined
    }
    if (bass.has(part)) return beat % 2 === 0 ? tone : undefined
    if (drums.has(part)) {
      const accent = part === 'k' && beat === 0 || (part === 's' || part === 'r') && beat === 1
      return accent ? shaped(tone, note, 0.7) : undefined
    }
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (part === 'pad') return shaped(tone, note, 0.72)
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.75, 0.75)
    if (part === 'k' && offset % 8 === 0) return shaped(tone, note, 0.45)
    return
  }
  if (offset < 28) return tone
  if (choice === 'ending-rise') {
    // Let the last sustained note jump out of the two short pickups.
    if (lead.has(part) && offset >= 30) return shaped(tone, note + 12, 0.92)
    if (part === 'extra') return shaped(tone, note, 0.7)
    if (part === 't') return shaped(tone, note, 1.08)
    return tone
  }
  if (lead.has(part)) return shaped(tone, note - 12, 0.92)
  if (part === 'extra') return
  if (bass.has(part)) return beat === 0 ? shaped(tone, note, 0.67, 2) : undefined
  if (pulsed.has(part) || drums.has(part)) return beat < 1 ? shaped(tone, note, 0.45) : undefined
  return tone
}

function manaColorless(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Short clockwork ticks frame an upper reply at the middle of each bar.
    if (part === 'duet') return
    if (part === 'figure') {
      return beat % 2 < 1 ? shaped(tone, beat >= 2 ? note + 12 : note, 0.62, Math.min(beats, 0.25)) : undefined
    }
    if (part === 'bass') return beat === 0 ? shaped(tone, note, 0.68, 2.5) : undefined
    if (drums.has(part)) return beat % 2 === 0 ? shaped(tone, note, 0.48) : undefined
    if (part === 'motif') return shaped(tone, note, 0.55)
    return tone
  }
  if (choice === 'sparse') {
    if (part === 'lead') return tone
    if (part === 'pad') return shaped(tone, note, 0.75)
    if (part === 'bass' && beat === 0) return shaped(tone, note, 0.64, 3)
    if (part === 'figure' && offset % 8 === 0) return shaped(tone, note + 12, 0.45, Math.min(beats, 0.5))
    return
  }
  if (choice === 'ending-rise') {
    if (offset < 28) return tone
    if (part === 'lead') return shaped(tone, note + 12, 0.9)
    if (part === 'glory') return shaped(tone, note, 1.08)
    if (part === 'figure') return shaped(tone, beat >= 2 ? note + 12 : note, 0.72)
    return tone
  }
  if (offset < 20) return tone
  if (part === 'glory') return
  if (offset < 28) {
    return part === 'figure' || drums.has(part) ? shaped(tone, note, 0.55) : tone
  }
  // Close the machinery down under the held dominant.
  if (part === 'lead') return shaped(tone, note - 12, 0.92)
  if (part === 'pad') return shaped(tone, note, 0.78)
  if (part === 'bass' && beat === 0) return shaped(tone, note, 0.62, 3.5)
}

function fighting(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  if (choice === 'light') {
    // Short replies answer the opening jab over a clipped kick and backbeat.
    if (part === 'extra') return
    if (pulsed.has(part)) {
      const reply = beat <= 2 && beat % 1 === 0 || beat === 2.75
      return reply ? shaped(tone, note, 0.7, Math.min(beats, 0.25)) : undefined
    }
    if (bass.has(part)) return beat === 0 || beat === 2 ? shaped(tone, note, 0.75, 0.35) : undefined
    if (drums.has(part)) {
      const hit = part === 'k' && (beat === 0 || beat === 1.5) || (part === 's' || part === 'r') && beat === 3
      return hit ? shaped(tone, note, 0.62) : undefined
    }
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (part === 'pad') return shaped(tone, note, 0.66)
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.65, 1.25)
    if (part === 'k' && offset % 8 === 4) return shaped(tone, note, 0.4)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    // The last two notes jump high as the tom roll gathers underneath.
    if (lead.has(part) && offset >= 30) return shaped(tone, note + 12, 0.92)
    if (part === 'extra' && offset >= 30) return shaped(tone, note, 0.65)
    if (part === 't') return shaped(tone, note, 1.08)
    return tone
  }
  if (offset < 28) return pulsed.has(part) || drums.has(part) ? shaped(tone, note, 0.55) : tone
  // Let the last answer drop into a held dominant with the drums out.
  if (lead.has(part)) return shaped(tone, offset >= 29.5 ? note - 12 : note, 0.92)
  if (part === 'pad') return shaped(tone, note, 0.68)
  if (bass.has(part) && beat === 0) return shaped(tone, note, 0.66, 3)
}

function darkness(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  // Bring back the light return's low call and high reply in the last two bars of the high ending.
  if (pulsed.has(part) && (choice === 'light' || choice === 'ending-rise' && offset >= 24)) {
    const reply = offset % 8
    return reply === 1 || reply === 7
      ? shaped(tone, reply === 7 ? note + 12 : note, 0.65, Math.min(beats, 0.32))
      : undefined
  }
  if (choice === 'light') {
    if (part === 'extra') return
    if (bass.has(part)) return beat % 2 === 0 ? shaped(tone, note, 0.72, 0.45) : undefined
    if (drums.has(part)) {
      const accent = part === 'k' && beat === 0 || (part === 's' || part === 'r') && beat === 1
      return accent ? shaped(tone, note, 0.58) : undefined
    }
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (part === 'pad') return shaped(tone, note, 0.7)
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.65, 0.75)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    if (lead.has(part) && offset >= 30) return shaped(tone, note + 12, 0.9)
    if (drums.has(part) && offset >= 30) return
    return tone
  }
  if (offset < 28) return pulsed.has(part) || drums.has(part) ? shaped(tone, note, 0.58) : tone
  // The last two notes drop over a held tonic that leads into the opening.
  if (lead.has(part)) return shaped(tone, offset >= 29.5 ? note - 12 : note, 0.9)
  if (part === 'pad') return shaped(tone, note, 0.7)
  if (bass.has(part) && beat === 0) return shaped(tone, note, 0.65, 3.25)
}

function metal(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  const accent = beat === 0 || beat === 1.5 || beat === 3
  if (choice === 'light') {
    // The riff accents three, three and two eighths against the four-beat bar.
    if (lead.has(part)) return shaped(tone, note, accent ? 1 : 0.82)
    if (part === 'extra') return
    if (bass.has(part) || pulsed.has(part)) {
      return accent ? shaped(tone, note, 0.74, Math.min(beats, 0.22)) : undefined
    }
    if (drums.has(part)) return accent ? shaped(tone, note, 0.62) : undefined
    if (part === 'pad') return shaped(tone, note, 0.65)
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (part === 'pad') return shaped(tone, note, 0.65)
    if (bass.has(part) && offset % 8 === 0) return shaped(tone, note, 0.68, 2.75)
    // A single high strike answers each pair of bars.
    if (pulsed.has(part) && offset % 8 === 7) return shaped(tone, note + 12, 0.54, Math.min(beats, 0.4))
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    if (lead.has(part) && offset >= 30) return shaped(tone, note + 12, 0.93)
    if (part === 'extra' && offset >= 30) return
    if (pulsed.has(part) || drums.has(part)) return accent ? shaped(tone, note, 0.72) : undefined
    return tone
  }
  if (offset < 28) {
    return pulsed.has(part) || drums.has(part) ? shaped(tone, note, 0.48) : tone
  }
  // The phrase drops into the dominant over a sustained bass and no drums.
  if (lead.has(part)) return shaped(tone, note - 12, 0.9)
  if (part === 'pad') return shaped(tone, note, 0.68)
  if (bass.has(part) && beat === 0) return shaped(tone, note, 0.68, 3.5)
}

function fairy(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4
  const raisedFourth = note % 12 === 11 // B-natural in F Lydian
  // Let the short upper chimes answer between bass accents in the light return
  // and bring them back under the rising cadence.
  if (pulsed.has(part) && (choice === 'light' || choice === 'ending-rise' && offset >= 24)) {
    return beat === 1 || beat === 3
      ? shaped(tone, note + 12, 0.52, Math.min(beats, 0.32))
      : undefined
  }
  if (choice === 'light') {
    if (lead.has(part)) return shaped(tone, note, raisedFourth ? 1.04 : 0.88)
    if (bass.has(part)) return beat === 0 || beat === 2 ? shaped(tone, note, 0.72, Math.min(beats, 0.65)) : undefined
    if (drums.has(part)) return part === 'k' && beat === 0 ? shaped(tone, note, 0.5) : undefined
    if (part === 'pad') return shaped(tone, note, 0.72)
    if (part === 'extra') return
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (part === 'pad') return shaped(tone, note, 0.64)
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.64, 2.75)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    // Keep the Lydian figure intact, then take the final G up an octave.
    if (lead.has(part)) return shaped(tone, offset === 30 ? note + 12 : note, raisedFourth ? 1.06 : 0.94)
    if (part === 'extra' || drums.has(part)) return shaped(tone, note, 0.62)
    return tone
  }
  if (lead.has(part)) return shaped(tone, offset >= 27 ? note - 12 : note, raisedFourth ? 1.02 : 0.88)
  if (offset < 28) return pulsed.has(part) || drums.has(part) ? shaped(tone, note, 0.5) : tone
  if (part === 'pad') return shaped(tone, note, 0.68)
  if (bass.has(part) && beat === 0) return shaped(tone, note, 0.68, 3.5)
}

function dragon(tone: Tone, offset: number, choice: Arrangement): Tone | undefined {
  const [part, , beats, note] = tone
  const beat = offset % 4, pair = offset % 8
  // Two short low strikes lead to a longer high answer late in the next bar.
  const calls = choice === 'light' || choice === 'ending-rise' && offset >= 24
  if (pulsed.has(part) && (calls || choice === 'sparse')) {
    if (calls && (pair === 1 || pair === 3)) return shaped(tone, note - 12, pair === 1 ? 0.7 : 0.58, Math.min(beats, 0.22))
    if (pair === 7) return shaped(tone, note + 12, choice === 'sparse' ? 0.46 : 0.6, 0.52)
    return
  }
  if (choice === 'light') {
    if (part === 'extra') return
    if (bass.has(part)) {
      return beat === 0 || beat === 1.5 ? shaped(tone, note, beat === 0 ? 0.82 : 0.68, Math.min(beats, 0.26)) : undefined
    }
    if (drums.has(part)) return part === 'k' && beat === 0 || part === 'h' && pair === 7 ? shaped(tone, note, 0.58) : undefined
    if (part === 'pad') return shaped(tone, note, 0.68)
    return tone
  }
  if (choice === 'sparse') {
    if (lead.has(part)) return tone
    if (part === 'pad') return shaped(tone, note, 0.58)
    if (bass.has(part) && beat === 0) return shaped(tone, note, 0.69, 2.75)
    return
  }
  if (offset < 24) return tone
  if (choice === 'ending-rise') {
    // The roll answers the final held C-sharp in the high register.
    if (lead.has(part) && offset === 30) return shaped(tone, note + 12, 0.92)
    if (part === 'extra' && offset >= 28) return shaped(tone, note, 0.58)
    return tone
  }
  if (offset < 28) return pulsed.has(part) || drums.has(part) ? shaped(tone, note, 0.55) : tone
  // Drop the last two notes into the space over a held F-sharp bass.
  if (lead.has(part)) return shaped(tone, offset >= 29.5 ? note - 12 : note, 0.9)
  if (part === 'pad') return shaped(tone, note, 0.62)
  if (bass.has(part) && beat === 0) return shaped(tone, note, 0.68, 3.5)
}

function arrange(tone: Tone, offset: number, choice: Arrangement, tune: Variation['tune']): Tone | undefined {
  if (tune === 'grass') return grass(tone, offset, choice)
  if (tune === 'white') return white(tone, offset, choice)
  if (tune === 'water') return water(tone, offset, choice)
  if (tune === 'green') return green(tone, offset, choice)
  if (tune === 'lightning') return lightning(tone, offset, choice)
  if (tune === 'red') return red(tone, offset, choice)
  if (tune === 'psychic') return psychic(tone, offset, choice)
  if (tune === 'black') return black(tone, offset, choice)
  if (tune === 'pokemon-colorless') return pokemonColorless(tone, offset, choice)
  if (tune === 'mana-colorless') return manaColorless(tone, offset, choice)
  if (tune === 'fighting') return fighting(tone, offset, choice)
  if (tune === 'darkness') return darkness(tone, offset, choice)
  if (tune === 'metal') return metal(tone, offset, choice)
  if (tune === 'fairy') return fairy(tone, offset, choice)
  if (tune === 'dragon') return dragon(tone, offset, choice)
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

function patternTone(tone: Tone, offset: number, pattern: Pattern): Tone {
  const [part, , beats, note] = tone
  if (!bass.has(part) && !pulsed.has(part) && !drums.has(part)) return tone

  const beat = offset % 4
  // The bass anchors each bar. In between, pick out either syncopated
  // replies or the two half-bar pulses from the team's existing parts.
  const accent = pattern === 'offbeat'
    ? beat % 1 !== 0 || beat === 3
    : beat % 2 === 0
  if (bass.has(part)) {
    if (beat === 0) return tone
    return accent ? shaped(tone, note, 0.88) : shaped(tone, note, 0.62, beats * 0.78)
  }
  if (drums.has(part)) {
    if (beat === 0 && (part === 'k' || part === 'timpani')) return tone
    return shaped(tone, note, accent ? 0.96 : 0.48)
  }
  return accent ? tone : shaped(tone, note, 0.48, beats * 0.68)
}

/** Reuse the same arrangement at each loop. The cached track retains the original beat grid. */
export function vary(track: Track, variation: Variation): Track {
  const { tune, arrangement, pattern } = variation
  if ((track.variationTune ?? track.tune) !== tune) return track
  const opening = arrangement === 'opening' || arrangement === 'bridge'
  if (opening && !pattern) return track
  const key: Variant = opening && pattern ? `${arrangement}-${pattern}` : arrangement
  let cached = variants.get(track)
  if (!cached) variants.set(track, cached = new Map())
  const found = cached.get(key)
  if (found) return found

  const { beats } = PILOT_SECTIONS[tune][arrangement]
  const slot = arrangement === 'opening' ? 0 : arrangement === 'bridge' ? 1
    : arrangement === 'light' || arrangement === 'sparse' ? 2 : 3
  const start = slot * beats, end = start + beats
  const apply = (tones: Tone[]) => tones.flatMap(tone => {
    const at = tone[1]
    if (at < start || at >= end) return [tone]
    const changed = opening && pattern ? patternTone(tone, at - start, pattern) : arrange(tone, at - start, arrangement, tune)
    return changed ? [changed] : []
  })
  // The source's harmony is lazy. Inherit its chord source without reading
  // or rebuilding the envelopes until a handoff actually needs them.
  const result = { ...track, idle: apply(track.idle), combat: apply(track.combat) }
  inheritHarmony(result, track)
  cached.set(key, result)
  return result
}

/** Include releases from the preceding section when routing a handoff. */
export function outgoingTrack(track: Track, choice: Variation): Track {
  const { arrangement, lastEnding, lastReturn } = choice
  const previous = arrangement === 'opening' ? lastEnding
    : arrangement === 'bridge' ? 'opening'
    : arrangement === 'light' || arrangement === 'sparse' ? 'bridge'
    : lastReturn
  if (previous) track = vary(track, { ...choice, arrangement: previous })
  return vary(track, choice)
}
