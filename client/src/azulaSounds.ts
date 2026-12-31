import { fitCoil, roots } from './azula.ts'
import type { Band, Mode, Player, Tone, Track } from './music.ts'
import { inheritHarmony } from './musicHarmony.ts'
import { KIT, type Drum } from './orchestra.ts'

/** Other instruments to try in the theme of Azula, on top of the score in azula.ts. The first of each is what the theme has now. */
export const CHOICES = {
  snake: { name: 'Coiling line', of: { shakuhachi: 'Shakuhachi', erhu: 'Erhu', englishHorn: 'English horn' } },
  call: { name: 'Horn call', of: { horns: 'Horns', erhu: 'Erhu', both: 'Erhu and horns' } },
  runs: { name: 'Plucked runs', of: { none: 'None', shamisen: 'Shamisen', zither: 'Zither' } },
} as const
export const LAYERS = {
  gongs: 'Gong and chimes', strings: 'String section', lowBrass: 'Low brass', guitars: 'Electric guitar and bass', kit: 'Rock drums', synths: 'Synths and sub-bass',
} as const
type Choice = keyof typeof CHOICES
export type Layer = keyof typeof LAYERS
export type Sounds = { [K in Choice]: keyof typeof CHOICES[K]['of'] } & { layers: Layer[] }
export const NOW: Sounds = { snake: 'shakuhachi', call: 'horns', runs: 'none', layers: [] }

/** The bow slides into each note, and the left hand rocks once a note is held. */
const erhu = { of: 'erhu', pan: 0.08, hall: 0.36, rise: 0.05, fall: 0.22, dull: 5200, slide: [-1.5, 0.11], sway: 24 } satisfies Partial<Player>

type Bow = [part: 'bow' | 'climb' | 'sink' | 'flick', at: number, beats: number, note: number, loud: number]
/**
 * The coiling line as an erhu plays it, by the bar where a phrase begins. The flute only breathes on three notes. This one is bowed
 * without a break: it circles a note, climbs away from it in a slide and sinks back, on the E, F and B flat of the horn call.
 */
export const PHRASES: Record<number, { bars: number; line: Bow[] }> = {
  2: { bars: 2, line: [
    ['bow', 0, 1.5, 70, 0.75], ['bow', 1.5, 0.25, 71, 0.7], ['bow', 1.75, 0.25, 70, 0.7], ['climb', 2, 1.5, 76, 0.9], ['bow', 3.5, 0.25, 77, 0.8], ['bow', 3.75, 0.25, 76, 0.8],
    ['bow', 4, 1, 77, 1], ['sink', 5, 0.5, 76, 0.85], ['sink', 5.5, 0.5, 74, 0.8], ['sink', 6, 1.75, 71, 0.85],
  ] },
  // Alone, from the lowest E up to the last horn call before the drums come back.
  16: { bars: 7, line: [
    ['bow', 0, 3, 64, 0.6], ['bow', 3, 0.5, 65, 0.6], ['bow', 3.5, 0.5, 64, 0.55],
    ['climb', 4, 2.5, 70, 0.75], ['sink', 6.5, 0.5, 69, 0.65], ['sink', 7, 0.5, 67, 0.6], ['sink', 7.5, 0.5, 65, 0.6],
    ['climb', 8, 1.5, 70, 0.75], ['bow', 9.5, 0.25, 71, 0.7], ['bow', 9.75, 0.25, 70, 0.7], ['climb', 10, 2, 76, 0.85],
    ['bow', 12, 2.25, 77, 0.95], ['sink', 14.25, 0.5, 76, 0.8], ['sink', 14.75, 0.375, 72, 0.75], ['sink', 15.125, 0.875, 69, 0.7],
    ['bow', 16, 2.5, 71, 0.75], ['bow', 18.5, 0.25, 72, 0.7], ['bow', 18.75, 0.25, 71, 0.7], ['sink', 19, 1, 67, 0.7],
    ['climb', 20, 2, 74, 0.85], ['sink', 22, 0.5, 70, 0.75], ['sink', 22.5, 1.25, 67, 0.75],
    ...[0, 0.5, 1, 1.25, 1.5, 1.75, 2, 2.25].map((at, i): Bow => ['flick', 24 + at, 0.25, [71, 71, 71, 71, 74, 74, 76, 76][i], 0.55 + i * 0.05]), ['climb', 26.5, 1.5, 77, 1],
  ] },
  28: { bars: 2, line: [
    ['climb', 0, 1.625, 76, 0.95], ['bow', 1.625, 0.25, 77, 0.8], ['bow', 1.875, 0.25, 76, 0.68], ['climb', 2.125, 1.875, 79, 1],
    ['sink', 4, 1, 77, 0.95], ['sink', 5, 0.5, 74, 0.85], ['sink', 5.5, 0.5, 70, 0.8], ['sink', 6, 1.75, 69, 0.85],
  ] },
}
/** What is left of the others under a phrase: nothing of those that play as high and as fast, and most of the drums. */
const UNDER: Record<string, number> = { run: 0, rally: 0, sweep: 0, chime: 0, power: 0.6, chug: 0.7, voices: 0.5, pursuit: 0.7, spiccato: 0.7, organ: 0.7, drum: 0.9, kit: 0.8, timpani: 0.9, sub: 1, lead: 1, leadB: 1 }
function solo(tones: Tone[], guest: boolean): Tone[] {
  const spans = Object.entries(PHRASES).map(([bar, { bars }]) => [Number(bar) * 4, (Number(bar) + bars) * 4])
  const others = tones.filter(e => e[0] !== 'coil' && e[0] !== 'shake').flatMap(([part, at, beats, note, loud]): Tone[] => {
    const k = spans.some(([from, to]) => at < to && at + beats > from) ? UNDER[part] ?? 0.8 : 1
    return k ? [[part, at, beats, note, loud * k]] : []
  })
  const bows = Object.entries(PHRASES).flatMap(([bar, { line }]) => {
    const phrase = line.map(([part, at, beats, note, loud]): Tone => [part, Number(bar) * 4 + at, beats, note, loud])
    return guest ? fitCoil(phrase, others) : phrase
  })
  return [...others, ...bows]
}

function motif(band: Band, { snake, call }: Sounds, fight: boolean) {
  if (snake === 'erhu') {
    const loud = fight ? 0.68 : 0.38, solo: Player = { ...erhu, loud, dull: 4600 }
    delete band.coil; delete band.shake
    band.bow = [solo]
    band.climb = [{ ...solo, slide: [-5, 0.2] }]
    band.sink = [{ ...solo, slide: [4, 0.18] }]
    band.flick = [{ ...solo, of: 'erhuShort', loud: loud * 0.9, rise: 0.004, fall: 0.1, slide: undefined, sway: undefined }]
  } else if (snake === 'englishHorn') {
    const reed = { of: 'englishHorn', pan: 0.12 }
    band.coil = [{ ...reed, loud: fight ? 0.6 : 0.42, hall: 0.36, rise: 0.09, fall: 0.3, dull: 2400, slide: [-0.6, 0.12], sway: 14 }]
    band.shake = [{ ...reed, loud: fight ? 0.62 : 0.46, hall: 0.26, rise: 0.012, fall: 0.07, dull: 3000 }]
  }
  if (call !== 'horns') {
    // The call lies below the lowest string, so the erhu plays it an octave higher.
    const solo: Player = { ...erhu, up: 12, loud: fight ? 0.62 : 0.46 }
    for (const part of ['lead', 'leadB']) if (band[part]) band[part] = [solo, ...(call === 'both' ? band[part].map(p => ({ ...p, loud: p.loud * 0.65 })) : [])]
  }
}

const PLAYERS: Record<Layer, (fight: boolean) => Band> = {
  gongs: fight => ({ gong: [{ of: 'gong', loud: fight ? 0.6 : 0.42, hall: 0.4, fall: 1.5 }], chime: [{ of: 'glockenspiel', loud: fight ? 0.22 : 0.16, pan: 0.35, hall: 0.6, fall: 1.2 }, { of: 'bells', up: -12, loud: 0.12, pan: 0.2, hall: 0.6, fall: 1.2 }] }),
  strings: fight => ({ spiccato: [{ of: 'stringsShort', loud: 0.34, pan: -0.35, hall: 0.24, fall: 0.09 }, { of: 'contrabassShort', up: -24, loud: 0.3, pan: 0.3, hall: 0.2, fall: 0.09 }], sweep: [{ of: 'tremolo', loud: fight ? 0.24 : 0.14, pan: -0.25, hall: 0.45, rise: 1.4, fall: 0.3 }] }),
  lowBrass: fight => ({ blast: [{ of: 'tuba', loud: fight ? 0.4 : 0.24, hall: 0.3, rise: fight ? 0.015 : 0.3, fall: 0.18 }, { of: 'trombone', up: 12, loud: fight ? 0.32 : 0.16, pan: 0.25, hall: 0.3, rise: fight ? 0.015 : 0.3, fall: 0.18, dull: fight ? 7000 : 1400 }] }),
  guitars: () => ({ chug: [{ of: 'palm', loud: 0.36, pan: -0.45, hall: 0.06, fall: 0.06 }], power: [{ of: 'overdrive', loud: 0.38, pan: 0.45, hall: 0.12, fall: 0.15, dull: 5000 }], pick: [{ of: 'fingered', loud: 0.38, hall: 0.04, fall: 0.08 }] }),
  kit: () => ({ kit: [{ of: 'drums', loud: 0.36, hall: 0.1 }] }),
  synths: fight => ({
    sub: [{ of: 'sine', loud: fight ? 0.42 : 0.26, hall: 0, rise: 0.02, fall: 0.15 }],
    dive: [{ of: 'sine', up: 12, loud: 0.6, hall: 0.05, rise: 0.005, fall: 0.5, slide: [14, 0.7] }],
    riser: [{ of: 'saw', loud: fight ? 0.42 : 0.2, hall: 0.4, rise: 1.6, fall: 0.06, dull: 3200, slide: [-12, 9] }],
  }),
}
// Steps above E that the runs use: the flat second and the missing third keep them close to the motif.
const SCALE = [0, 1, 5, 7, 10, 12, 13, 17]

function extra(mode: Mode, { runs, layers }: Sounds): Tone[] {
  const fight = mode === 'combat', tones: Tone[] = [], has = (l: Layer) => layers.includes(l)
  roots.forEach((root, bar) => {
    const play = (part: string, at: number, beats: number, note: number, loud: number) => { tones.push([part, bar * 4 + at, beats, note, loud]) }
    const hit = (at: number, drum: Drum, loud: number) => play('kit', at, 0.25, KIT.indexOf(drum), loud)
    const hollow = bar >= 16 && bar < 24, last = bar === 31, turn = bar % 4
    if (runs !== 'none' && !hollow && !last) {
      // Save the fast descent for the second half of a phrase. Let it land
      // early before the exposed solo, with just the riser carrying across.
      if (fight && turn === 3) {
        const run = bar === 15 ? [7, 6, 5, 4, 3, 2, 1, 0] : [7, 6, 5, 4, 5, 4, 3, 2, 3, 2, 1, 0]
        run.forEach((k, i) => play('run', 1 + i / 4, 0.24, 64 + SCALE[k], [0.92, 0.56, 0.72, 0.48][i % 4]))
      } else if (fight) {
        const start = turn === 1 ? 3 : 0, end = turn === 2 ? 4 : 8
        const figure = [0, 5, 3, 1, 0, 4, 3, 1]
        for (let i = start; i < end; i++) play('run', i / 2, 0.4, 52 + SCALE[figure[i]], [0.74, 0.38, 0.5, 0.7, 0.42, 0.52, 0.76, 0.36][i])
      } else if (bar % 2) {
        const times = turn === 1 ? [2, 2.5, 3] : [1.5, 2.25, 2.5]
        times.forEach((at, i) => play('run', at, 1, 64 + SCALE[[3, 1, 0][i]], [0.7, 0.5, 0.8][i]))
      }
    }
    if (has('gongs')) {
      if (bar % 8 === 0) play('gong', 0, 8, 48, bar === 24 ? 1 : bar === 16 ? 0.5 : 0.75)
      if (bar % 8 === 4) [76, 83, 77, 82].forEach((n, i) => play('chime', i / 4, i === 3 ? 2 : 0.5, n, [0.7, 0.8, 0.9, 1][i]))
    }
    if (has('strings')) {
      if (fight && !hollow && !last) {
        const strokes = turn % 2 ? [0, 1, 1.5, 2.5, 3] : [0, 0.5, 1.5, 2, 3]
        for (const at of strokes) play('spiccato', at, at % 1.5 ? 0.18 : 0.32, root + 24 + (at === 1.5 || at === 3 ? 7 : 0), at % 1.5 ? 0.46 : 0.9)
      }
      if (turn === 3 && !last) { play('sweep', 0, 3.75, 64, 0.8); play('sweep', 0, 3.75, bar === 23 ? 71 : 70, 0.8) }
    }
    if (has('lowBrass')) {
      if (!fight) { if (turn === 3 && !last) play('blast', 0, 3.5, root, 0.8) } else if (!hollow && bar % 2 === 0) { play('blast', 0, 0.9, root, 1); play('blast', 1.5, 0.4, root, 0.8); play('blast', 2, 1.2, root + 1, 0.95) } else if (bar >= 20 && hollow) play('blast', 0, 3, root, (bar - 18) / 6)
    }
    const kicks = [[0, 1.5, 3], [0, 1.5, 2.5], [0, 1.5, 3], [0, 1.5]][turn]
    const mutes = [[0.5, 1, 2, 2.5], [0.5, 0.75, 2, 3.5], [1, 2.5], [0.5, 1]][turn]
    if (fight && has('guitars')) {
      if (!hollow && !last) {
        // Bass follows the kick. The palm mutes answer between those notes.
        for (const at of kicks) {
          play('pick', at, 0.55, root, at ? 0.82 : 1)
          play('chug', at, 0.32, root + 12, at ? 0.86 : 1)
        }
        for (const at of mutes) play('chug', at, 0.16, root + 12, at % 0.5 ? 0.4 : 0.58)
      }
      if ((!hollow && turn === 0) || last) for (const up of [12, 19, 24]) play('power', 0, last ? 2 : 3.6, root + up, 0.9)
    }
    if (fight && has('kit') && !last) {
      if (!hollow) {
        for (const at of kicks) hit(at, 'rockKick', at ? 0.8 : 1)
        hit(1, 'rockSnare', 0.72)
        hit(3, 'rockSnare', turn === 3 ? 0.96 : 0.86)
        for (const [i, loud] of [0.38, 0.15, 0.26, 0.2, 0.32, 0.14, 0.28, 0.18].entries()) {
          if (turn !== 3 || i < 6) hit(i / 2, 'ride', loud)
        }
      } else if (bar === 23) for (const [i, at] of [2, 2.25, 2.5, 2.75].entries()) hit(at, 'rockSnare', 0.5 + i * 0.13)
    }
    if (has('synths')) {
      if (!hollow) play('sub', 0, last ? 2 : 3.6, root < 34 ? root : root - 12 < 28 ? root : root - 12, 0.9)
      if (bar === 0 || bar === 24) play('dive', 0, 2.5, 28, 0.9)
      if (bar === 15 || bar === 23) play('riser', 0, 4, 52, 1)
    }
  })
  return tones
}

/** The same track with these instruments. The horn calls stay, so one can turn into the other on the beat. */
export function dress(track: Track, sounds: Sounds): Track {
  // A guest brings only the coiling line. The other theme keeps its own
  // calls and backing, and Azula may be present on just one side of a fight.
  const chosen = track.tune === 'azula' ? sounds : { ...NOW, snake: sounds.snake }
  const made = (mode: Mode) => {
    const fight = mode === 'combat', band: Band = { ...track.band![mode] }
    if (!band.coil) return { band, tones: track[mode] }
    motif(band, chosen, fight)
    if (chosen.runs !== 'none') band.run = [{ of: chosen.runs, loud: fight ? 0.34 : 0.26, pan: -0.3, hall: 0.26, fall: 0.25 }]
    for (const l of chosen.layers) Object.assign(band, PLAYERS[l](fight))
    const all = [...track[mode], ...extra(mode, chosen)]
    return { band, tones: (chosen.snake === 'erhu' ? solo(all, track.tune !== 'azula') : all).sort((a, b) => a[1] - b[1]) }
  }
  const idle = made('idle'), combat = made('combat')
  return inheritHarmony({ ...track, band: { idle: idle.band, combat: combat.band }, idle: idle.tones, combat: combat.tones }, track)
}
