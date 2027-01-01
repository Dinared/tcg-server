import { fireTheme, roots } from './azula.ts'
import type { Band, Mode, Tone, Track } from './music.ts'
import { inheritHarmony } from './musicHarmony.ts'
import { KIT, type Drum } from './orchestra.ts'

const fanfare = [52, 59, 60, 59, 64]
const highFanfare = [52, 59, 64, 65, 64]

// The Fire Nation's bass and calls keep their places. Ozai answers the rising
// fifth with a climb to the octave, then holds court while the drums fall away.
export function ozai(mode: Mode) {
  const fight = mode === 'combat', nation = fireTheme('fire-nation', mode)
  const tones = nation.tones.filter(([part]) => part === 'bass' || part === 'lead')
  const band: Band = {
    bass: nation.band.bass,
    lead: [{ of: 'horn', loud: fight ? 0.54 : 0.42, rise: 0.035, pan: -0.2, hall: 0.36 },
      { of: 'trombone', loud: fight ? 0.33 : 0.2, pan: 0.18, rise: 0.05 }],
    rally: [{ of: 'trumpet', loud: fight ? 0.28 : 0.17, pan: 0.24, hall: 0.4, dull: fight ? 5200 : 2600 }],
    pad: [{ of: 'strings', loud: 0.16, rise: 0.24, fall: 0.45, pan: -0.26 }],
    organ: [{ of: 'organ', loud: fight ? 0.24 : 0.16, rise: 0.09, hall: 0.42 }],
    voices: [{ of: 'choir', loud: fight ? 0.32 : 0.26, rise: 0.17, fall: 0.48, hall: 0.55 }],
    low: [{ of: 'tuba', loud: fight ? 0.43 : 0.32, rise: 0.04, pan: 0.12 }],
    gong: [{ of: 'gong', loud: 0.58, hall: 0.45 }],
    timpani: nation.band.timpani, drum: nation.band.drum,
    ...(fight ? { pursuit: [{ of: 'celloShort', loud: 0.34, pan: -0.3, fall: 0.1 }] } : {}),
  }
  roots.forEach((root, bar) => {
    const play = (part: string, at: number, beats: number, note: number, loud: number) =>
      tones.push([part, 4 * bar + at, beats, note, loud])
    const hit = (at: number, drum: Drum, loud: number) => play('drum', at, 0.25, KIT.indexOf(drum), loud)
    const court = bar >= 16 && bar < 24, last = bar === 31, turn = bar % 4
    const length = last ? 2.5 : 3.75
    if (bar % 8 === 0) play('gong', 0, 6, 48, court ? 0.4 : bar === 24 ? 1 : 0.7)
    play('organ', 0, length, root + 12, court ? 0.5 : 0.78)
    play('pad', 0, length, root + 31, court ? 0.4 : 0.72)
    if (!court) play('pad', 0, length, 64, 0.56)

    if (court) {
      // Two choirs, the upper voices entering a beat after the lower ones.
      const chant = [52, 53, 58, 57, 52, 55, 59, 63][bar - 16]
      play('voices', 0, 3.6, chant, 0.88)
      play('voices', 1, 2.8, chant + 12, 0.58)
      if (bar < 20) return
    } else if (turn === 0) {
      const high = bar >= 24, short = bar === 4
      const call = high ? highFanfare : fanfare
      call.forEach((note, i) => {
        // The last call from the court sustains into the first three beats.
        if (bar === 24 && i < 3 || short && i === 4) return
        const at = [0, 1.75, 2, 3.5, 4][i], beats = [1.45, 0.22, 1.25, 0.42, 1.75][i]
        play('lead', at, beats, note, [1, 0.62, 0.88, 0.72, 1][i])
        if (fight || high || bar === 8) play('rally', at, beats, note + 12, i % 2 ? 0.48 : 0.8)
      })
    }
    if (bar >= 24) play('voices', 0, length, root + 24, last ? 0.9 : 0.68)

    // Broad steps on one and three. The pickup changes hands across the
    // four-bar phrase, leaving the last half-bar clear before the choir.
    const weight = court ? (bar - 19) / 5 : turn % 2 ? 0.76 : 1
    play('low', 0, last ? 2.5 : 1.55, root, weight)
    play('timpani', 0, 1.5, 28, weight)
    hit(0, 'boom', weight)
    if (last || bar === 15) return
    hit(2, 'taiko', 0.82 * weight)
    if (turn === 1) hit(3.5, 'taikoHigh', 0.54 * weight)
    if (turn === 3) {
      hit(3, 'taiko', 0.64 * weight)
      hit(3.75, 'taikoHigh', 0.78 * weight)
    }
    if (fight) {
      play('low', 2, 0.86, root, weight * 0.76)
      for (const at of [0, 0.75, 1, 2, 2.75, 3]) {
        if (turn === 3 && at > 2) break
        play('pursuit', at, at % 1 ? 0.18 : 0.46, root + (at % 1 ? 19 : 12), weight * (at % 2 ? 0.56 : 1))
      }
      hit(1, 'snare', 0.62 * weight)
      if (turn !== 3) hit(3, 'snare', 0.74 * weight)
    }
  })
  return { band, tones: tones.sort((a, b) => a[1] - b[1]) }
}

/** Expose the horn call and the oath over either accompaniment. */
export function ozaiMotif(track: Track): Track {
  if (track.tune !== 'ozai') return track

  const arrange = (tones: Tone[]) => tones.flatMap((tone): Tone[] => {
    const [part, at, beats, note, loud] = tone
    const bar = Math.floor(at / 4)
    // A mixed lineup may supply drums even in the four exposed choir bars.
    if (bar >= 16 && bar < 20 && ['drum', 'timpani', 'pursuit'].includes(part)) return []

    // Let the horns articulate the dotted opening without low brass or
    // borrowed percussion masking the short notes. The same balance applies
    // when the public lead-return cue recalls these two bars.
    const opening = bar < 2 && ['drum', 'timpani', 'pursuit', 'low', 'pad', 'organ'].includes(part)
    const oath = bar >= 16 && bar < 20 && ['pad', 'organ', 'bass'].includes(part)
    const finale = bar === 31 && part === 'voices'
    if (opening || oath) return [[part, at, beats, note, loud * (opening ? 0.55 : 0.65)]]
    // The choir carries the last pitch up an octave as the brass falls away.
    if (finale) return [[part, at, beats, note + 12, loud]]
    return [tone]
  })

  return inheritHarmony({ ...track, idle: arrange(track.idle), combat: arrange(track.combat) }, track)
}
