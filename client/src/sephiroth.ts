import type { Band, Mode, Tone } from './music.ts'
import { KIT, type Drum } from './orchestra.ts'
import { into } from './themes.ts'

const roots = [
  38, 38, 39, 33, 38, 35, 34, 33,
  38, 41, 35, 36, 38, 38, 39, 33,
  34, 41, 36, 31, 34, 35, 39, 33,
  38, 39, 35, 33, 38, 38, 39, 38,
]
const callBar = (bar: number) => [12, 13, 28, 29].includes(bar)

// The bass and strings keep moving under each pair of calls. In a mix,
// leave the guest lines intact and pull the rest of the ensemble back.
export function chorus(score: { band: Band; tones: Tone[] }, guest: boolean) {
  const { band, tones } = score
  const level = guest ? 0.52 : 1
  band.chant = [{ of: 'choir', loud: 0.43 * level, pan: -0.16, rise: 0.025, fall: 0.14, hall: 0.38 }]
  band.descant = [{ of: 'ooh', loud: 0.33 * level, pan: 0.22, rise: 0.14, fall: 0.32, hall: 0.45 }]
  for (const vowel of ['seh', 'fee', 'roh']) {
    band[vowel] = [{ of: vowel, loud: 0.38, fall: 0.11, hall: 0.28 }, { of: 'choir', loud: 0.2, rise: 0.08, hall: 0.42 }]
  }
  const backing = tones.filter(([part]) => ['bass', 'pad', 'organ'].includes(part))
  for (const tone of tones) {
    if (callBar(Math.floor(tone[1] / 4)) && (guest ? !['coil', 'shake'].includes(tone[0]) : tone[0] === 'drum')) tone[4] *= 0.38
  }
  roots.forEach((root, bar) => {
    if (bar < 2 || bar >= 16 && bar < 22 || bar === 31) return
    const start = bar * 4
    // Keep the rhythm and register while following the host's chord.
    const chord = guest ? backing.filter(([, at, beats]) => at <= start && at + beats > start) : []
    const fit = (pitch: number) => {
      let note = pitch
      let distance = Infinity
      for (const [, , , n] of chord) {
        const candidate = into(n, pitch - 6, pitch + 5)
        if (Math.abs(candidate - pitch) < distance) {
          note = candidate
          distance = Math.abs(candidate - pitch)
        }
      }
      return note
    }
    const sing = (part: string, at: number, beats: number, pitch: number, loud: number) => {
      tones.push([part, start + at, beats, fit(pitch), loud])
    }
    if (callBar(bar)) {
      // Land the long syllable on the chord and transpose the pickup with it.
      const landing = fit(43)
      for (const note of [landing, landing + 12, landing + 24]) {
        tones.push(['seh', start + 0.25, 0.625, note + 2, 0.94])
        tones.push(['fee', start + 1.25, 0.5, note + 5, 0.82])
        tones.push(['roh', start + 2, 1.5, note, 1])
      }
      return
    }
    const high = bar >= 8 && bar < 16 || bar >= 24
    const base = root + 12
    // A clipped rising fourth, then a longer falling answer across the bar.
    const phrase = bar % 2 ? [[0, 1.25, 3], [1.75, 1.875, 0]] : [[0, 0.75, 0], [1, 0.5, 5], [2.5, 1.125, 3]]
    for (const [at, beats, step] of phrase) {
      sing('chant', at, beats, base + step, at ? 0.83 : 1)
      sing('chant', at, beats, base + step + (high ? 12 : -5), 0.69)
    }
    if (high) {
      sing('descant', 0, 3.5, base - 12, 0.78)
      sing('descant', 0.5, 1.5, base + 19, 0.82)
      sing('descant', 2, 1.75, base + (bar % 2 ? 15 : 17), 0.95)
    }
  })
  tones.sort((a, b) => a[1] - b[1])
}

export function sephiroth(mode: Mode) {
  const fight = mode === 'combat'
  const band: Band = {
    bass: [{ of: 'contrabass', loud: 0.38, rise: 0.04 }],
    pad: [{ of: 'viola', loud: 0.18, pan: -0.3, rise: 0.16 }],
    figure: [{ of: 'stringsShort', loud: 0.29, pan: -0.24, fall: 0.08 }],
    shriek: [{ of: 'violin', loud: 0.17, pan: 0.32, slide: [-3, 0.15], hall: 0.42 }],
    lead: [{ of: 'horn', loud: 0.31, pan: 0.18, rise: 0.035 }, { of: 'trombone', up: -12, loud: 0.2 }],
    swell: [{ of: 'horn', loud: 0.27, rise: 0.48, hall: 0.35 }],
    stab: [{ of: 'trumpet', loud: 0.23, up: 24 }, { of: 'tuba', loud: 0.3 }],
    reed: [{ of: 'clarinet', loud: 0.29, pan: 0.24 }],
    air: [{ of: 'flute', loud: 0.25, pan: -0.28 }],
    peak: [{ of: 'piccolo', loud: 0.12 }],
    keys: [{ of: 'piano', loud: 0.3, fall: 0.42 }],
    harp: [{ of: 'harp', loud: 0.27, pan: -0.2, fall: 0.55 }],
    toll: [{ of: 'bells', loud: 0.32, hall: 0.52, fall: 0.8 }],
    run: [{ of: 'marimba', loud: 0.25 }, { of: 'xylophone', loud: 0.16, up: 12 }],
    timpani: [{ of: 'timpani', loud: 0.45, fall: 0.34 }],
    drum: [{ of: 'drums', loud: fight ? 0.36 : 0.24, hall: 0.24 }],
  }
  const tones: Tone[] = []
  roots.forEach((root, bar) => {
    const play = (part: string, at: number, beats: number, note: number, loud: number) =>
      tones.push([part, bar * 4 + at, beats, note, loud])
    const hit = (at: number, drum: Drum, loud: number) => play('drum', at, 0.25, KIT.indexOf(drum), loud)
    const quiet = bar >= 16 && bar < 22 || bar === 31
    const tutti = bar >= 24 || bar >= 8 && bar < 16
    play('bass', 0, 3.75, root, quiet ? 0.43 : 0.84)
    play('pad', 0, 3.75, root + 19, quiet ? 0.45 : 0.74)
    if (!(bar % 4) || callBar(bar) || bar === 31) play('toll', 0, 2.75, 62, quiet ? 0.48 : 0.84)
    if (callBar(bar)) {
      play('timpani', 2, 1, 38, 0.48)
      return
    }
    if (quiet) {
      const arc = [12, 19, 27, 31, 36, 31, 27, 19]
      arc.forEach((n, i) => play(bar % 2 ? 'harp' : 'keys', i / 2, i === 7 ? 0.5 : 0.75, root + n, 0.58))
      play('reed', 0, 1.75, root + 27, 0.8)
      play('air', 1.75, 0.75, root + 31, 0.78)
      play('air', 2.5, 1.25, root + 36, 0.68)
      return
    }
    play('keys', 0, 1, root, 0.86)
    if (bar < 2) play('pad', 0, 3, root + 20, 0.65)
    const accents = bar % 2 ? [0, 2, 5] : [0, 3, 6]
    const ostinato = [12, 19, 13, 18, 19, 12, 15, 13]
    ostinato.forEach((step, i) => {
      const strong = accents.includes(i)
      if (fight || strong || bar < 8) play('figure', i / 2, 0.375, root + step, strong ? 0.92 : 0.47)
      if (!strong) return
      if (fight || !i) play('timpani', i / 2, 0.5, into(root, 38, 49), i ? 0.54 : 0.86)
      if (tutti || fight) play('stab', i / 2, 0.375, root, i ? 0.58 : 0.9)
    })
    if (tutti || bar % 4 === 3) {
      play('lead', 0, 0.5, root + 24, 0.96)
      play('swell', 0.5, 1.75, root + 24, 0.81)
      play('lead', 2.5, 1.25, root + (bar % 2 ? 19 : 27), 0.76)
    }
    if (bar % 4 === 3 || bar === 30) {
      play('shriek', 2.5, 1.25, root + 48, 0.83)
      if (fight || tutti) play('peak', 2.75, 1, root + 48, 0.62)
      const run = [0, 3, 7, 6, 10, 12, 15, 19]
      run.forEach((step, i) => {
        play('run', 2 + i / 4, 0.25, root + 24 + step, 0.72)
        if (fight) hit(2 + i / 4, i % 3 ? 'timbaleLow' : 'timbale', 0.6)
      })
    }
    if ([0, 8, 14, 24, 30].includes(bar)) hit(0, 'crash', 0.77)
    if (fight) hit(1.5, 'timbaleLow', 0.55)
  })
  return { band, tones }
}
