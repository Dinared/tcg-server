import type { Band, Mode, Tone } from './music.ts'
import { KIT, type Drum } from './orchestra.ts'
import { into } from './themes.ts'

const roots = [
  38, 38, 39, 33, 38, 35, 34, 33,
  38, 41, 35, 36, 38, 38, 39, 33,
  34, 41, 36, 31, 34, 35, 39, 33,
  38, 39, 35, 33, 38, 38, 39, 38,
]
export const choirBar = (bar: number) => [12, 13, 28, 29].includes(bar)

type Phrase = [beat: number, length: number, pitch: number, strength: number][]

// Leave the opening to the strings. The low voices climb by a third.
// The upper voices answer with a longer D–F–E–A phrase over the bells.
const lower: Phrase = [
  [16, 2, 50, 0.65], [18, 2, 53, 0.72], [20, 3.5, 54, 0.65], [24, 3, 53, 0.76],
  [28, 3, 52, 0.54],
  [32, 3.5, 50, 0.74], [36, 3, 53, 0.82], [40, 3.5, 54, 0.7], [44, 3, 55, 0.8],
  [48, 3.5, 57, 0.83], [52, 1.75, 50, 0.75], [54, 2, 53, 0.68],
  [56, 3.25, 51, 0.72], [60, 3, 52, 0.56],

  [88, 3, 51, 0.55], [92, 3.5, 52, 0.68],
  [96, 3.5, 50, 0.82], [100, 3, 51, 0.74], [104, 3, 54, 0.84], [108, 3.5, 57, 0.9],
  [112, 2, 53, 0.86], [114, 2, 52, 0.72], [116, 3.5, 50, 0.85], [120, 3.5, 51, 0.7],
]

const upper: Phrase = [
  [34, 2, 65, 0.54], [36, 3.5, 68, 0.68], [40, 3, 66, 0.62], [44, 3.5, 63, 0.76],
  [48, 2, 62, 0.84], [50, 2.5, 65, 0.94], [52.5, 1.5, 64, 0.74], [54, 2, 69, 0.9],
  [56, 3.5, 70, 0.78], [60, 3, 69, 0.52],

  // A lone high voice returns above the harp before the low voices rejoin.
  [80.5, 3, 65, 0.47], [84, 3.5, 66, 0.52], [88, 3.5, 63, 0.61], [92, 3, 64, 0.72],
  [96, 3, 65, 0.77], [100, 3.5, 70, 0.8], [104, 3, 71, 0.86], [108, 3, 69, 0.74],
  [112, 3, 69, 0.93], [115, 1, 67, 0.8], [116, 2, 65, 0.86], [118, 2, 64, 0.75],
  [120, 3, 63, 0.72], [124, 3, 62, 0.48],
]

export function chorus({ band, tones }: { band: Band; tones: Tone[] }, guest: boolean) {
  // Guest voices share the register with the host brass and strings.
  // Spread them around the lead and give the upper melody a little more weight.
  band.lowerChoir = [{ of: 'ooh', loud: guest ? 0.4 : 0.32, pan: guest ? -0.48 : -0.18, rise: 0.14, fall: 0.52, hall: 0.36 }]
  band.upperChoir = [{ of: 'choir', loud: guest ? 0.42 : 0.29, pan: guest ? 0.48 : 0.2, rise: 0.18, fall: 0.55, hall: 0.42 }]

  // In a guest appearance, keep each line near its written register,
  // choosing from the host's sustained chord on each downbeat.
  const chords = Array.from({ length: roots.length }, () => new Set<number>())
  if (guest) for (const [part, at, , note] of tones) {
    if (at % 4 === 0 && ['bass', 'pad', 'organ'].includes(part)) chords[at / 4].add(note)
  }
  function sing(part: string, phrase: Phrase) {
    for (const [at, beats, pitch, strength] of phrase) {
      let note = pitch, distance = Infinity
      for (const tone of chords[Math.floor(at / 4)]) {
        const candidate = into(tone, pitch - 6, pitch + 5)
        if (Math.abs(candidate - pitch) < distance) {
          note = candidate
          distance = Math.abs(candidate - pitch)
        }
      }
      tones.push([part, at, beats, note, strength])
    }
  }
  sing('lowerChoir', lower)
  sing('upperChoir', upper)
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
    if (!(bar % 4) || choirBar(bar) || bar === 31) play('toll', 0, 2.75, 62, quiet ? 0.48 : 0.84)
    if (choirBar(bar)) {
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
