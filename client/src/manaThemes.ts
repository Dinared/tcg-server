import { callBar, chorus, sephiroth } from './sephiroth.ts'
import { outgoingTrack } from './musicVariation.ts'
import { substitute } from './manaInstruments.ts'
import { ozai, ozaiMotif } from './ozai.ts'
import { fireTheme, fitCoil } from './azula.ts'
import type { Band, Mode, Player, Style, Tone, Track } from './music.ts'
import { withHarmony } from './musicHarmony.ts'
import { type Drum, KIT, Orchestra, ready } from './orchestra.ts'
import { chordsOf, into, LYDIAN, MAJOR, MINOR, MIXOLYDIAN, type Part, read, step } from './themes.ts'

/**
 * Music for Magic, one theme for each colour of mana and one for colorless. Melodies are written as in themes.ts. All themes have the same form and the same bars,
 * so that several colours can play together: the first gives the melody, its chords and its key, and the others bring what is theirs into it.
 */
interface Theme {
  name: string; /** What it should feel like. */ mood: string; key: number; scale: number[]
  /** Beats a minute: calm with nothing on the field, calm with a lot on it, and in a fight. */
  pace: [number, number, number]
  /** Played as A B A C, eight bars each. */
  a: Part; b: Part; c: Part
  /** The call of this colour, four bars that go along with any melody: steps from the root of whatever chord there is, so 1, 3 and 5 always fit. */
  motif: string
  /** For each sixteenth of a bar, calm and in a fight: 0 to 5 are the root, third and fifth of the chord and the same an octave up. */
  figure: Record<Mode, string>; bass: Record<Mode, string>
  /** `x` is loud, `o` soft. */
  drums: Record<Mode, Partial<Record<Drum, string>>>; timpani: string
  /** How loud the drums are, calm and in a fight. */
  kit: [number, number]
  /** Two drums that lead from one part into the next in a fight. */
  fill: [Drum, Drum]
  band: Record<Mode, Record<Role, Seat[]>>
}
/** `lead` has the melody and `other` takes it over in the second part; `glory` joins the chords at the height of it. */
type Role = 'lead' | 'other' | 'motif' | 'figure' | 'pad' | 'glory' | 'bass'
/** A player with the middle of the range where the instrument sounds best: melodies are moved there by octaves. */
type Seat = Player & { mid?: number }

const sing = (of: string, mid: number, loud: number, pan = 0, more: Partial<Seat> = {}): Seat => ({ of, mid, loud, pan, hall: 0.4, rise: 0.03, fall: 0.22, ...more })
const pluck = (of: string, mid: number, loud: number, pan = 0, more: Partial<Seat> = {}): Seat => ({ of, mid, loud, pan, hall: 0.35, fall: 0.9, ...more })
/** Strings and brass that strike short notes. */
const strike = (of: string, mid: number, loud: number, pan = 0, more: Partial<Seat> = {}): Seat => ({ of, mid, loud, pan, hall: 0.25, rise: 0.008, fall: 0.12, hold: 0.8, ...more })
const swell = (of: string, loud: number, pan = 0, more: Partial<Seat> = {}): Seat => ({ of, mid: 60, loud, pan, hall: 0.5, rise: 0.35, fall: 0.8, ...more })

export const COLORS: Record<string, Theme> = {
  white: { name: 'White', mood: 'Banners over an open plain: a hymn that becomes a march', key: 62, scale: MAJOR, pace: [80, 98, 126],
    a: { chords: '1 5 6 4 1 4 2 5', tune: "1-- 2 3- 5- | 5-- 4 2--- | 3-- 5 6- 1'- | 6----- 5- | 3-- 4 5- 3'- | 1'-- 2' 1'- 6- | 4-- 5 6- 1'- | 7--- 5--- " },
    b: { chords: '6 3 4 1 2 6 4 5', tune: "1'-- 7 6- 3- | 5-- 6 7--- | 6-- 5 4- 1'- | 5----- 3- | 4-- 5 6- 2'- | 1'-- 7 6--- | 4- 6- 1'- 4'- | 2'--- 7--- " },
    c: { chords: '4 5 3 6 4 5 1 5', tune: "4'-- 3' 1'- 6- | 2'-- 3' 5'- 2'- | 3'-- 2' 7- 5- | 1'-- 2' 3'--- | 4'-- 5' 4'- 1'- | 5'-- 4' 2'- 7- | 1'--- 3'- 5'- | 5'--- 2'--- " },
    motif: "..1/1/35--- | 5--- 3--- | ..1/1/35-1'- | 5----- . . ",
    figure: { idle: '0...2...3...4...', combat: '0.00200032002000' }, bass: { idle: '0.......2.......', combat: '0..00...2..22...' },
    drums: { idle: { boom: 'o...............', triangle: '........o.......' }, combat: { boom: 'x.......x.....x.', snare: 'x..oo.o.x..oo.oo', taiko: 'x.....o.x.....o.' } }, timpani: '0.......2...2.2.', kit: [0.4, 0.29], fill: ['snare', 'taiko'],
    band: {
      idle: { lead: [sing('horn', 60, 0.6, -0.15)], other: [sing('oboe', 72, 0.42, 0.2), sing('strings', 60, 0.16, -0.2)], motif: [sing('trumpet', 67, 0.16, 0.35, { hall: 0.8, dull: 2600 })], figure: [pluck('harp', 55, 0.42, 0.35)], pad: [swell('slow', 0.15, -0.1)], glory: [swell('ooh', 0.13)], bass: [pluck('contrabass', 38, 0.42, 0.15, { rise: 0.05, fall: 0.3 })] },
      combat: { lead: [sing('trumpet', 72, 0.42, 0.15), sing('strings', 72, 0.34, -0.3)], other: [sing('horn', 60, 0.5, -0.25), sing('strings', 72, 0.3, -0.3)], motif: [sing('horn', 58, 0.42, -0.4), sing('trombone', 54, 0.2, 0.4)], figure: [strike('stringsShort', 55, 0.26, -0.35), strike('celloShort', 50, 0.2, 0.35)], pad: [swell('brass', 0.07, 0.1, { rise: 0.1 }), swell('strings', 0.06, -0.2)], glory: [swell('choir', 0.19, 0, { rise: 0.12 }), pluck('bells', 67, 0.07, 0.3)], bass: [strike('contrabassShort', 38, 0.45, 0.2, { fall: 0.2 }), strike('trombone', 43, 0.17, 0.3)] },
    } },
  blue: { name: 'Blue', mood: 'Moonlight on deep water: a melody that asks, and a current below it', key: 64, scale: [0, 2, 3, 5, 7, 9, 10], pace: [84, 104, 134],
    a: { chords: '1 7 4 4 1 3 4 5', tune: ". 5 1' 2' 3'-- 2' | 7--- 4--- | . 4 6 1' 2'-- 1' | 6------- | . 5 1' 2' 3'- 5'- | 5'-- 3' 7--- | 6- 1'- 4'- 3' 1' | 2'----- . . " },
    b: { chords: '3 7 1 4 3 7 4 5', tune: "7-- 3' 2'- 7- | 2'-- 7 4--- | 5-- 1' 3'- 1'- | 4'----- 3'- | 7- 3'- 5'-- 3' | 4'-- 2' 7--- | 1' 2' 4'- 6'- 4'- | 5'--- 2'--- " },
    c: { chords: '4 5 1 7 4 5 1 5', tune: "6'-- 4' 1'- 4'- | 5'-- 2' 7- 2'- | 3' 2' 1' 5 3'- 5'- | 4'--- 2'--- | 6- 1'- 4'- 6'- | 7'-- 5' 2'--- | 3'-- 2' 1'--- | 5----- . . " },
    motif: "5 3 1 3 5- 1'- | . 1' 5 3 5--- | 5 3 1 3 5- 3'- | . 3' 1' 5 1'--- ",
    figure: { idle: '0.2.3.4.5.4.3.2.', combat: '0234543202345432' }, bass: { idle: '0.....2.3.......', combat: '0..0..2.0..0..3.' },
    drums: { idle: { shaker: 'o...o...o...o.o.', triangle: '....o...........' }, combat: { boom: 'x..x......x.....', ride: 'x.o.x.o.x.o.x.oo', taikoHigh: '......o..o..x.o.', rim: '....x.......x...', shaker: 'o.oxo.oxo.oxo.ox' } }, timpani: '0..0......2.....', kit: [0.45, 0.28], fill: ['taikoHigh', 'taiko'],
    band: {
      idle: { lead: [sing('flute', 76, 0.5, 0.1, { hall: 0.55 })], other: [sing('clarinet', 69, 0.5, -0.2)], motif: [pluck('celesta', 81, 0.24, -0.4, { hall: 0.6 })], figure: [pluck('harp', 57, 0.34, 0.35), pluck('vibraphone', 69, 0.07, -0.35)], pad: [swell('glass', 0.08, 0.15), swell('slow', 0.09, -0.2)], glory: [swell('ooh', 0.12)], bass: [pluck('bass', 40, 0.4, 0, { fall: 0.5 })] },
      combat: { lead: [sing('violin', 76, 0.42, -0.25), sing('flute', 84, 0.26, 0.2)], other: [sing('horn', 64, 0.42, -0.1), sing('clarinet', 76, 0.28, 0.25)], motif: [pluck('celesta', 84, 0.24, 0.4), pluck('pizzicato', 72, 0.24, 0.3)], figure: [pluck('harp', 57, 0.3, 0.4, { fall: 0.4 }), strike('stringsShort', 57, 0.2, -0.35)], pad: [swell('tremolo', 0.09, -0.15), swell('glass', 0.05, 0.2)], glory: [swell('choir', 0.17, 0, { rise: 0.15 })], bass: [strike('contrabassShort', 40, 0.38, 0.2), pluck('bass', 40, 0.38, 0, { fall: 0.3 })] },
    } },
  black: { name: 'Black', mood: 'Candles in a crypt: a lament that will not stay buried', key: 60, scale: MINOR, pace: [72, 90, 122],
    a: { chords: '1 1 6 4 1 7 6 5M', tune: "1--- 5--- | 6-- 5 3- 1- | 6-- 1' 6- 3- | 4--- 6--- | 5--- 1'- 5- | 7-- 6 4--- | 3- 6- 1'-- 6 | #7--- 5--- " },
    b: { chords: '6 3 4 1 6 4 5M 5M', tune: "3'--- 1'- 6- | 7--- 5--- | 6-- 5 4- 1'- | 5----- 3- | 3'-- 2' 1'- 6- | 4'-- 3' 1'--- | 2'-- 3' 2'- #7- | 5--- #7--- " },
    c: { chords: '1 7 6 5M 4 1 5M 1', tune: "5'--- 3'- 1'- | 4'--- 2'- 7- | 3'--- 1'- 6- | 2'- #7- 5--- | 6- 1'- 4'-- 3' | 3'- 1'- 5--- | 2'-- 1' #7- 5- | 1'------- " },
    motif: "5--- 6-- 5 | 3----- 1- | 5--- 1'- 5- | 6-- 5 3--- ",
    figure: { idle: '0.....2.1.....2.', combat: '0.02010.0.020103' }, bass: { idle: '0...............', combat: '0.....0.0...2.1.' },
    drums: { idle: { boom: 'x..o............' }, combat: { boom: 'x.....x.x.......', snare: '....x.......x...', taiko: 'x.o...x...o.o.oo', cymbal: '........o.......' } }, timpani: '0.....0.0.....2.', kit: [0.34, 0.31], fill: ['taiko', 'boom'],
    band: {
      idle: { lead: [sing('cello', 55, 0.6, 0.15, { rise: 0.05 })], other: [sing('bassoon', 55, 0.3, -0.2), sing('ooh', 67, 0.3, 0.1)], motif: [sing('violin', 67, 0.2, -0.4, { hall: 0.7, rise: 0.12 })], figure: [pluck('harp', 48, 0.36, -0.3, { dull: 1800 }), pluck('celesta', 72, 0.09, 0.4, { hall: 0.8 })], pad: [swell('choir', 0.11, 0, { hall: 0.7 }), swell('organ', 0.035)], glory: [swell('tremolo', 0.13, -0.2)], bass: [sing('organ', 36, 0.2, 0, { rise: 0.1, fall: 0.4 }), sing('contrabass', 36, 0.36, 0.2, { rise: 0.08 })] },
      combat: { lead: [sing('strings', 67, 0.42, -0.25), sing('horn', 60, 0.36, 0.15)], other: [sing('choir', 67, 0.46, 0), sing('cello', 60, 0.3, 0.3)], motif: [sing('trombone', 48, 0.44, 0.35), sing('bassoon', 48, 0.2, 0.2)], figure: [strike('celloShort', 48, 0.36, 0.35), strike('stringsShort', 48, 0.22, -0.3)], pad: [swell('organ', 0.08, 0, { rise: 0.05, fall: 0.3 }), swell('tremolo', 0.06, -0.2)], glory: [swell('choir', 0.19, 0, { rise: 0.1 }), pluck('bells', 60, 0.08, -0.3)], bass: [strike('contrabassShort', 36, 0.46, 0.15), strike('organ', 36, 0.2, 0), strike('trombone', 40, 0.18, 0.3)] },
    } },
  red: { name: 'Red', mood: 'Sparks in dry grass: a restless dance that catches fire', key: 57, scale: MINOR, pace: [92, 116, 148],
    a: { chords: '1 1 7 6 1 3 4 5M', tune: "1-- 5-- 4 3 | 5-- 1'-- 7 5 | 4-- 7-- 5 4 | 3-- 6-- 5 3 | 1-- 5-- 7 1' | 3'-- 2' 7- 5- | 6-- 1'-- 4'- | 2'--- #7--- " },
    b: { chords: '6 7 1 1 4 1 5M 5M', tune: "1'-- 6-- 1' 3' | 2'-- 7-- 2' 4' | 3'-- 1'-- 5- | 3' 2' 1' 7 5--- | 4'-- 1'-- 6- | 5'-- 3'-- 1'- | 2' 3' 2' #7 5- #7- | 2'--- . 5/ 5/ #7 2' " },
    c: { chords: '1 7 6 7 1 7 4 5M', tune: "5'-- 3'-- 1'- | 4'-- 2'-- 7- | 3'-- 1'-- 6- | 4'-- 2'-- 4'- | 5'- 5'/ 4'/ 3' 5'- 1''- | 7'-- 4'-- 2'- | 6'-- 4' 1'- 4'- | 5'--- #7'--- " },
    motif: "1 . 1 3 5 . 3 . | 5 . 3 . 1 . . . | 1 . 1 3 5 . 1' . | 5/5/3 1 . 5- . . ",
    figure: { idle: '0..2..3...2.1.2.', combat: '0002003000200120' }, bass: { idle: '0..0..2...0...2.', combat: '0.0000.00.000.23' },
    drums: { idle: { bongoLow: 'x.....o.....o...', bongo: '...o......o...o.', shaker: 'o.o.o.o.o.o.o.o.', tambourine: '............o...' }, combat: { rockKick: 'x..x..x.x..x..x.', rockSnare: '....x.......x..o', taiko: 'x..x..x...x.x.x.', tambourine: 'x.o.x.o.x.o.x.o.' } }, timpani: '0.....0...0...2.', kit: [0.36, 0.19], fill: ['rockSnare', 'taiko'],
    band: {
      idle: { lead: [pluck('guitar', 69, 0.55, -0.1, { fall: 0.5 }), sing('fiddle', 69, 0.14, 0.3, { rise: 0.08 })], other: [sing('fiddle', 69, 0.52, 0.2)], motif: [pluck('steel', 60, 0.26, 0.4, { fall: 0.3 })], figure: [pluck('steel', 55, 0.24, 0.35, { fall: 0.4 }), pluck('dulcimer', 67, 0.08, -0.4, { fall: 0.4 })], pad: [swell('strings', 0.075, -0.1)], glory: [swell('horn', 0.12, 0.1)], bass: [pluck('bass', 38, 0.45, 0, { fall: 0.3 })] },
      combat: { lead: [sing('brass', 69, 0.42, 0.1, { rise: 0.012 }), sing('overdrive', 69, 0.2, -0.3, { rise: 0.01, hall: 0.2 })], other: [sing('fiddle', 76, 0.36, 0.3), sing('horn', 62, 0.36, -0.2)], motif: [sing('trumpet', 69, 0.3, 0.4, { rise: 0.008 }), strike('trombone', 57, 0.3, 0.3)], figure: [strike('palm', 45, 0.36, -0.4, { hall: 0.12 }), strike('stringsShort', 57, 0.26, 0.35)], pad: [swell('overdrive', 0.045, 0.35, { rise: 0.02, fall: 0.2, hall: 0.2 }), swell('strings', 0.07, -0.2, { rise: 0.1 })], glory: [swell('choir', 0.16, 0, { rise: 0.08 })], bass: [strike('fingered', 38, 0.44, 0, { hall: 0.08 }), strike('trombone', 40, 0.2, 0.25)] },
    } },
  green: { name: 'Green', mood: 'Old trees and wide roots: a folk tune that grows into a stampede', key: 65, scale: MIXOLYDIAN, pace: [86, 108, 138],
    a: { chords: '1 7 4 1 1 4 7 1', tune: "1' 2' 3'-- 2' 1' 5 | 2'-- 1' 7- 4- | 6 1' 4-- 5 6 1' | 5----- 1' 2' | 3'-- 2' 1'- 3'- | 4'-- 3' 1'- 6- | 7 1' 2' 4' 2'- 7- | 1'----- . . " },
    b: { chords: '4 1 7 4 4 1 2 5', tune: "4'-- 1' 6- 1'- | 3'-- 1' 5--- | 2' 1' 7 1' 2'- 4'- | 1'----- 6- | 6 1' 4'-- 3' 1'- | 5'-- 3' 1'--- | 4'-- 3' 2'- 6- | 2'--- 7- 5- " },
    c: { chords: '1 4 1 7 1 4 7 1', tune: "5' 3' 1' 3' 5'--- | 6'-- 4' 1'- 4'- | 5'-- 3' 1'- 3'- | 4' 3' 2' 7 2'--- | 3' 4' 5'-- 3' 1'- | 4'-- 6' 4'- 1'- | 2' 4' 2' 7 4- 7- | 1'--- 5--- " },
    motif: "5/6/5 3 5 1' 5 3- | 5-- 3 1--- | 5/6/5 3 5 1'- 3'- | 1'-- 5 3--- ",
    figure: { idle: '0..2..3.4..3..2.', combat: '0.23.23.0.23.432' }, bass: { idle: '0.....0.2.......', combat: '0..0..2.0..0..2.' },
    drums: { idle: { conga: 'x.....o.....o...', tambourine: '........o.......' }, combat: { boom: 'x.......x..x....', tomLow: 'x..x..x.x..x..x.', tom: '....x.......x.o.', tambourine: 'x.o.x.oox.o.x.oo', taiko: 'x..o..x...o.x...' } }, timpani: '0.......0..0..2.', kit: [0.36, 0.23], fill: ['tom', 'tomLow'],
    band: {
      idle: { lead: [sing('panflute', 75, 0.5, -0.1, { hall: 0.5 })], other: [sing('fiddle', 70, 0.52, 0.2)], motif: [sing('whistle', 82, 0.12, 0.4, { hall: 0.7 })], figure: [pluck('guitar', 55, 0.36, 0.3), pluck('marimba', 67, 0.16, -0.35)], pad: [swell('slow', 0.12, 0)], glory: [swell('horn', 0.12, -0.1)], bass: [pluck('bass', 41, 0.45, 0, { fall: 0.6 })] },
      combat: { lead: [sing('horn', 65, 0.52, -0.15), sing('fiddle', 77, 0.32, 0.25)], other: [sing('whistle', 84, 0.22, 0.2), sing('strings', 72, 0.46, -0.25)], motif: [sing('panflute', 77, 0.3, 0.4), pluck('dulcimer', 72, 0.2, 0.35)], figure: [pluck('marimba', 60, 0.32, 0.35, { hall: 0.2 }), strike('stringsShort', 53, 0.26, -0.35)], pad: [swell('strings', 0.075, -0.1, { rise: 0.12 }), swell('horn', 0.06, 0.2, { rise: 0.1 })], glory: [swell('choir', 0.16, 0, { rise: 0.12 }), swell('brass', 0.05, 0.2, { rise: 0.08 })], bass: [strike('contrabassShort', 41, 0.44, 0.15), pluck('bass', 41, 0.34, 0, { fall: 0.25 })] },
    } },
  colorless: { name: 'Colorless', mood: 'A machine older than the stars: glass, clockwork and a lot of empty space', key: 59, scale: LYDIAN, pace: [76, 96, 128],
    a: { chords: '1 2 1 7 6 2 3 5', tune: "1--- 5--- | 6--- 4- 2- | 5--- 1'- 5- | 7--- 2'--- | 3'----- 1'- | 6- 2'- 4'- 2'- | 7-- 3' 5'--- | 2'------- " },
    b: { chords: '3 6 2 5 3 6 1 2', tune: "5'--- 3'--- | 1'--- 6--- | 4'--- 2'- 6- | 7------- | 5'- 7'- 3'--- | 6- 1'- 3'- 6'- | 5'--- 1'--- | 4'------- " },
    c: { chords: '2 1 2 3 6 3 2 5', tune: "6'--- 4'--- | 5'--- 3'- 1'- | 4'- 6'- 2'--- | 7'--- 5'--- | 6'-- 3' 1'--- | 5'-- 7 3'--- | 4'--- 6- 2'- | 2'------- " },
    motif: "1- 5- 1'--- | . 5 1' 5 2--- | 1- 5- 3'--- | . 1' 5 1' 5--- ",
    figure: { idle: '0..3....2..5....', combat: '0.3.2.0.3.2.0.3.' }, bass: { idle: '0...............', combat: '0.0.0.2.0.0.0.3.' },
    drums: { idle: { claves: 'o.......o.......', triangleShut: '....o.....o.....' }, combat: { kick: 'x..x..x.x..x..x.', blockHigh: 'x...o...x...o...', block: '..o...o...o...oo', cowbell: '....x.......x...', taiko: 'x.....x.....x...' } }, timpani: '0.......0.......', kit: [0.6, 0.24], fill: ['taiko', 'kick'],
    band: {
      idle: { lead: [pluck('vibraphone', 71, 0.4, 0, { hall: 0.7 }), sing('glass', 71, 0.12, 0, { hall: 0.7 })], other: [sing('clarinet', 69, 0.42, -0.15, { hall: 0.6 })], motif: [pluck('kalimba', 76, 0.36, 0.4, { hall: 0.6 })], figure: [pluck('kalimba', 64, 0.42, -0.35, { hall: 0.5 }), pluck('glockenspiel', 84, 0.08, 0.4, { hall: 0.8 })], pad: [swell('halo', 0.09, -0.1, { rise: 0.6 }), swell('glass', 0.05, 0.2)], glory: [swell('ooh', 0.11)], bass: [sing('contrabass', 38, 0.34, 0, { rise: 0.2, fall: 0.5 })] },
      combat: { lead: [sing('brass', 66, 0.34, 0), sing('glass', 78, 0.2, 0.2), pluck('vibraphone', 78, 0.18, -0.3)], other: [sing('strings', 72, 0.48, -0.2), pluck('glockenspiel', 84, 0.12, 0.3)], motif: [sing('horn', 59, 0.4, -0.35), pluck('bells', 66, 0.07, 0.35)], figure: [pluck('kalimba', 64, 0.24, 0.4, { hall: 0.2, fall: 0.3 }), strike('celloShort', 52, 0.3, -0.35)], pad: [swell('halo', 0.09, 0.1, { rise: 0.15 }), swell('tremolo', 0.055, -0.2)], glory: [swell('choir', 0.17, 0, { rise: 0.15 })], bass: [strike('contrabassShort', 38, 0.44, 0.1), strike('fingered', 38, 0.24, 0)] },
    } },
}

/** Who brings what, by how many colours there are: the first has the melody, and each number is a place in the list of colours. */
const SHARES = {
  lead: [0, 0, 0, 0, 0, 0], second: [0, 1, 1, 1, 1, 1], drums: [0, 1, 1, 1, 1, 1], figure: [0, 1, 2, 2, 2, 2], bass: [0, 0, 2, 2, 4, 4], pad: [0, 0, 0, 3, 3, 3],
}
type Share = keyof typeof SHARES
const owner = (k: Share, count: number) => SHARES[k][Math.min(count, 6) - 1]
const TOLD: Record<Share, string> = { lead: 'melody and chords', second: 'second melody', drums: 'drums', figure: 'accompaniment', bass: 'bass', pad: 'held chords' }
/** What each colour brings to a mix, in words. */
export const sharesOf = (names: string[]) => names.map((name, i) => ({ name, brings: (Object.keys(SHARES) as Share[]).filter(k => owner(k, names.length) === i).map(k => TOLD[k]) }))

const SIXTEENTH = 0.25, clashes = (a: number, b: number) => [1, 11].includes(Math.abs(a - b) % 12)
/** Which octave a melody around `mean` goes to. */
const octave = (mid: number, mean: number) => 12 * Math.round((mid - mean) / 12)

/** Writes out one version, for one colour or several. */
function write(mode: Mode, all: Theme[]): { tones: Tone[]; band: Band } {
  const of = (k: Share) => all[owner(k, all.length)], tune = of('lead'), second = of('second'), mixed = all.length > 1, fight = mode === 'combat', out: Tone[] = []
  const parts = [tune.a, tune.b, tune.a, tune.c], sung = parts.flatMap(p => read(tune, p)), mean = sung.reduce((s, n) => s + n.note, 0) / sung.length
  // Set the register before substituting players from the other themes.
  const move = (l: Seat[], from: number) => l.map(({ mid = from, ...p }): Player => ({ ...p, up: octave(mid, from) }))
  // The parts below are written around these notes.
  const FIGURE = 60, PAD = 60, LOW = 40, MOTIF = 67
  const band: Band = { lead: move(tune.band[mode].lead, mean), leadB: move(tune.band[mode].other, mean), duet: move(tune.band[mode].other, mean).map(p => ({ ...p, loud: p.loud * 0.5 })), motif: move(tune.band[mode].motif, MOTIF), figure: move(tune.band[mode].figure, FIGURE), pad: move(tune.band[mode].pad, PAD), glory: move(tune.band[mode].glory, PAD), bass: move(tune.band[mode].bass, LOW), timpani: [{ of: 'timpani', loud: 0.42, hall: 0.35, fall: 0.8 }], drum: [{ of: 'drums', loud: second.kit[fight ? 1 : 0], hall: fight ? 0.28 : 0.4 }] }
  const call = second.motif.split('|').map(bar => read({ name: `${second.name}, call`, key: 0, scale: [0, 1, 2, 3, 4, 5, 6] }, { chords: '', tune: bar }))
  parts.forEach((p, round) => {
    const from = round * 32, notes = read(tune, p), chords = chordsOf(tune, p), height = round === 3
    for (const n of notes) {
      const v = n.at % 4 === 0 ? 1 : n.at % 1 ? 0.84 : 0.92; if (round !== 1) out.push(['lead', from + n.at, n.beats, n.note, v])
      if (round === 1) out.push(['leadB', from + n.at, n.beats, n.note, v])
      // The tune has company below it when it comes back, on the nearest tones of the chord.
      if (n.beats >= (fight ? 0.5 : 1) && (height || fight && round === 2)) out.push(['duet', from + n.at, n.beats, Math.max(...chords[Math.floor(n.at / 4)].flatMap(k => [k - 24, k - 12, k, k + 12]).filter(k => k <= n.note - 3)), fight ? 0.85 : 0.7])
    }
    chords.forEach((c, i) => {
      const at = from + i * 4, degree = Number(p.chords.split(' ')[i][0]) - 1, last = i === 7, near = (low: number) => into(c[0], low, low + 11) - c[0]
      const each = (pattern: string, f: (q: number, x: string, beats: number) => void) => [...pattern].forEach((x, k, a) => { if (x === '.') return; let e = k + 1; while (e < a.length && a[e] === '.') e++; f(k, x, (e - k) * SIXTEENTH) })
      // The call of the second colour. Where it would rub against the melody it goes to the next tone of the chord that does not.
      if (mixed || round > 1) for (const n of call[i % 4]) {
        const root = step(tune, degree), d = n.note, raw = n.degree === 3 ? c[1] + 12 * Math.floor(d / 7) : step(tune, degree + d), low = near(MOTIF - 8)
        const over = notes.filter(m => m.at < i * 4 + n.at + n.beats - 0.01 && m.at + m.beats > i * 4 + n.at + 0.01), free = (k: number) => !over.some(m => clashes(m.note, k)) && (n.beats < 1 || !c.some(t => clashes(t, k)) || c.some(t => (t - k) % 12 === 0))
        const note = [raw, ...c.flatMap(k => [k, k + 12]).sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw))].find(free); if (note !== undefined && root === c[0]) out.push(['motif', at + n.at, n.beats, note + low, round === 0 ? 0.7 : 0.95])
      }
      const f = near(FIGURE - 6), chord = [c[0], c[1], c[2], c[3], c[1] + 12, c[2] + 12]
      each(of('figure').figure[mode], (k, x, beats) => out.push(['figure', at + k * SIXTEENTH, beats, chord[Number(x)] + f, k % 8 === 0 ? 1 : k % 4 === 0 ? 0.88 : k % 2 ? 0.66 : 0.76]))
      each(of('bass').bass[mode], (k, x, beats) => out.push(['bass', at + k * SIXTEENTH, beats, chord[Number(x)] + near(LOW - 6), k ? 0.8 : 1]))
      // Each tone of the chord stays as close as it can to those before it.
      for (const k of c.slice(0, 3)) { const n = into(k, PAD - 6, PAD + 5); out.push(['pad', at, 4, n, 0.9]); if (height || fight && round === 1 && i > 3) out.push(['glory', at, 4, n + (height ? 12 : 0), height ? 1 : 0.7]) }
      for (const [name, pattern] of Object.entries(second.drums[mode])) [...pattern].forEach((x, k) => { if (x !== '.' && !(fight && last && k > 9)) out.push(['drum', at + k * SIXTEENTH, SIXTEENTH, KIT.indexOf(name as Drum), x === 'x' ? 1 : 0.5]) })
      if (fight) {
        each(second.timpani, (k, x, beats) => { if (!last || k < 10) out.push(['timpani', at + k * SIXTEENTH, beats, into(chord[Number(x)], 40, 51), k ? 0.65 : 0.95]) })
        if (!i) out.push(['drum', at, 1, KIT.indexOf('crash'), height ? 0.85 : 0.6]); if (height && i === 4) out.push(['drum', at, 1, KIT.indexOf('cymbal'), 0.7])
        if (last) for (const [k, d, v] of [[10, 0, 0.45], [11, 0, 0.5], [12, 0, 0.65], [13, 1, 0.65], [14, 0, 0.8], [14, 1, 0.8], [15, 1, 0.95]] as const) out.push(['drum', at + k * SIXTEENTH, SIXTEENTH, KIT.indexOf(second.fill[d]), v])
      }
    })
  })
  return { tones: out.sort((a, b) => a[1] - b[1]), band }
}

const AND = '+', VERSUS = '>'
export const THEMES: Record<string, { name: string; mood: string; pace: [number, number, number] }> = {
  ...COLORS,
  sephiroth: { name: 'Sephiroth', mood: 'A low chant climbs through the strings. Twice the choir calls over tolling bells.', pace: [76, 94, 172] },
  azula: { name: 'Fire Lord Azula', mood: 'A coiling flute between the horn calls', pace: [72, 90, 128] },
  ozai: { name: 'Fire Lord Ozai', mood: 'A royal procession of horns and low brass gives way to a choral oath', pace: [66, 80, 112] },
  'fire-nation': { name: 'Fire Nation', mood: 'Two ranks of war drums trade calls under the horns', pace: [72, 90, 128] },
}
const listOf = (id: string) => {
  const names = id.split(AND)
  return new Set(names).size === names.length && names.every(n => Object.hasOwn(THEMES, n)) ? names : null
}
const mixOf = (all: string[], k: 0 | 1 | 2) => (THEMES[all[0]].pace[k] + all.reduce((s, id) => s + THEMES[id].pace[k], 0)) / (all.length + 1)
export const tuneOf = (id: string) => id.split(VERSUS)[0].split(AND)[0]
const character = (id: string) => !Object.hasOwn(COLORS, id)

function solo(mode: Mode, id: string) {
  if (id === 'sephiroth') return sephiroth(mode)
  if (id === 'ozai') return ozai(mode)
  if (id === 'azula' || id === 'fire-nation') return fireTheme(id, mode)
  return write(mode, [COLORS[id]])
}

function arrange(mode: Mode, ids: string[]) {
  const [first, second] = ids
  // Colour scores can fit one another's calls and figures to the lead chords.
  // The through-composed scores instead share their actual drum performances.
  const colorsOnly = ids.every(id => !character(id))
  const score = colorsOnly ? write(mode, ids.map(id => COLORS[id])) : solo(mode, first)
  const { band } = score
  if (second && !colorsOnly) {
    const donor = solo(mode, second)
    band.drum = donor.band.drum
    // The exposed calls belong to the solo score. Keep the host pulse
    // where Sephiroth's visiting drum part would leave a two-bar rest.
    const keep = score.tones.filter(([part, at]) => part !== 'drum' || second === 'sephiroth' && callBar(Math.floor(at / 4)))
    // Azula brings her own line even when another theme supplies the drums.
    if (first !== 'azula' && ids.includes('azula')) {
      const azula = second === 'azula' ? donor : solo(mode, 'azula')
      band.coil = azula.band.coil
      band.shake = azula.band.shake
      const line = azula.tones.filter(([part]) => part === 'coil' || part === 'shake')
      keep.push(...fitCoil(line, keep))
    }
    score.tones = keep.concat(donor.tones.filter(([part]) => part === 'drum')).sort((a, b) => a[1] - b[1])
    if (character(first)) {
      band.leadB = band.lead
      for (const tone of score.tones) if (tone[0] === 'lead' && tone[1] >= 32 && tone[1] < 64) tone[0] = 'leadB'
    }
  }
  if (ids.includes('sephiroth')) chorus(score, first !== 'sephiroth', mode === 'combat' || ids.length > 1)
  if (!second) return score
  const roles: Record<string, Share> = { leadB: 'second', motif: 'second', rally: 'second', figure: 'figure', pursuit: 'figure', answer: 'figure', bass: 'bass', pad: 'pad', organ: 'pad' }
  for (const [part, role] of Object.entries(roles)) {
    const donor = ids[owner(role, ids.length)]
    if (band[part] && donor !== first) band[part] = substitute(band[part], donor)
  }
  return score
}

/** First theme leads. Themes after ">" accompany it only during combat. */
export function trackNamed(id: string): Track | null {
  const sides = id.split(VERSUS)
  if (sides.length > 2) return null
  const [calm, fight = calm] = sides.map(listOf)
  if (!calm || !fight || calm[0] !== fight[0]) return null
  const a = arrange('idle', calm), b = arrange('combat', fight)
  const track: Track = { len: 128, bpm: mixOf(fight, 2), pace: [mixOf(calm, 0), mixOf(calm, 1)], tune: tuneOf(id), band: { idle: a.band, combat: b.band }, idle: a.tones, combat: b.tones }
  if (track.tune === 'colorless') track.variationTune = 'mana-colorless'
  return withHarmony(track, () => {
    const lead = calm[0]
    if (character(lead)) {
      // The character scores use open or dissonant voicings. Take the bass
      // and held backing at the downbeat, including Ozai's court chant.
      const chords: number[][] = Array.from({ length: 32 }, () => [])
      for (const [part, at, beats, note] of a.tones) {
        if (at % 4 === 0 && beats >= 2 && (part === 'bass' || part === 'pad' || part === 'organ' || part === 'voices')) chords[at / 4].push(note)
      }
      return chords
    }
    const color = COLORS[lead]
    return [color.a, color.b, color.a, color.c].flatMap(p => chordsOf(color, p))
  })
}
/** The colours of a player and, for the fight, of the opponents. Those of the opponents take the place of all but the first. */
export function themeFor(mine: string[], foes: string[] = []): string {
  const calm = mine.join(AND), fight = [mine[0], ...foes.filter(f => f !== mine[0])].join(AND); return foes.length && fight !== calm ? calm + VERSUS + fight : calm
}
const tracks = new Map<string, Track | null>()
export { ozaiMotif }
/** The music of Magic. */
export const MANA: Style = { outgoingTrack, tuneOf, motif: ozaiMotif, find(theme) { let t = tracks.get(theme); if (t === undefined) tracks.set(theme, t = trackNamed(theme)); return t }, instruments: (c, out, track, routed) => new Orchestra(c, out, track, routed), ready, atOnce: true }
