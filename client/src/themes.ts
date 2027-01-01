import type { Tone, Track } from './music.ts'
import { inheritHarmony, withHarmony } from './musicHarmony.ts'

/**
 * Music of our own, one theme for each type of Energy. Melodies are written in steps of the scale: 1 to 7, `'` an octave up, `_` an octave down, `b` and `#` half a tone,
 * `.` a rest. Each is an eighth long, every `-` adds another, and `/` makes it a sixteenth. `|` ends a bar.
 */
interface Theme {
  /** All of one line of evolutions have the same here, and the same key and chords: their melodies are stages of one, so the music goes on when they evolve. */
  line?: string
  name: string; bpm: number; /** Step 1, as MIDI counts notes. */ key: number; scale: number[]
  /** Played one after the other as A B A C, eight bars each. */
  a: Part; b: Part; c: Part
  /** For each sixteenth or eighth of a bar: 0 to 3 are the root, third, fifth and octave of the chord. */
  bass: string; harm: string
  /** Kick, snare and hi-hat, for each sixteenth of a bar. */
  drums: [string, string, string]
  /** How the melody sounds: the part of the time its wave is high. */
  duty?: number; warm?: true
}
/** Steps the chords stand on, one for each bar; `M` makes the third major. */
export interface Part { chords: string; tune: string }

export type Scaled = Pick<Theme, 'name' | 'key' | 'scale'>

export const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], PHRYGIAN = [0, 1, 3, 5, 7, 8, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11], MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10]

export const THEMES: Record<string, Theme> = {
  grass: { name: 'Grass', bpm: 156, key: 67, scale: MAJOR, warm: true, bass: '0..02.0.3..02.02', harm: '.21.2.12.21.2.12',
    drums: ['x..x..x.x..x....', '....x.......x..x', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 1 4 1 6 4 2 5', tune: "5 3 5 6 5- 3 1 | 2 3 5- 3--- | 6 4 6 1' 6- 5 4 | 5--- 3--- | 1' 7 6 5 6- 3 5 | 6 1' 6 4 1- 4- | 2 4 6 5 4 3 2 4 | 5-- 6 7--- " },
    b: { chords: '6 3 4 1 6 3 4 5', tune: "1'-- 7 6- 3- | 5- 7 5 3--- | 4 5 6- 4 6 1'- | 5--- 1' 5 3- | 1'-- 7 6 7 1' 6 | 7- 5 3 5--- | 6 5 4 6 1'- 6- | 7 6 5 6 7 1' 2'- " },
    c: { chords: '4 5 3 6 4 5 1 5', tune: "6-- 1' 6--- | 7-- 2' 7--- | 5 7 3' 2' 7--- | 1' 7 6 3 6--- | 4 6 1' 3' 2'- 1'- | 7 2' 5' 4' 2'- 7- | 1'--- 3' 1' 5- | 7- 6- 5- 4- " } },
  fire: { name: 'Fire', bpm: 178, key: 64, scale: MINOR, bass: '0.0003.0.0003.0.', harm: '0121012101210121',
    drums: ['x..xx.x.x..xx.x.', '....x.......x.x.', 'x.x.x.x.x.x.x.xx'],
    a: { chords: '1 1 6 7 1 3 4 5M', tune: "1 1/ 1/ 3 4 5- 4 3 | 5-- 7 5 4 3 1 | 6- 3 1 3 6 1'- | 7-- 6 5 4 2- | 1 1/ 1/ 3 4 5- 7 1' | 7-- 5 7 5 3- | 4 4/ 4/ 6 1' 6- 5 4 | 5--- #7--- " },
    b: { chords: '6 7 1 1 6 7 5M 5M', tune: "1'-- 3' 1'- 6- | 7-- 2' 7- 5- | 3' 2' 1' 7 1'- 5- | 3 4 5 7 1'--- | 1'-- 3' 1'- 6- | 2'-- 4' 2'- 7- | 2' 1' #7 2' 5'--- | 5 #7 2' #7 5 4 2- " },
    c: { chords: '4 4 1 1 4 6 7 5M', tune: "4' 3'/ 4'/ 1' 6 4--- | 6 1' 4' 6' 4'- 1'- | 5' 4' 3' 1' 5--- | 1' 5 3 5 1'--- | 6 6/ 6/ 1' 4' 6'- 4'- | 3' 1' 6 1' 3'--- | 4' 2' 7 2' 4'- 2'- | #7 2' 5 #7 2'--- " } },
  water: { name: 'Water', bpm: 146, key: 62, scale: DORIAN, warm: true, bass: '0..2..3.', harm: '0123212301232123',
    drums: ['x.......x.x.....', '....x.......x...', '..x...x...x...x.'],
    a: { chords: '1 4 1 4 3 7 4 1', tune: "5--- 1'-- 7 | 6-- 5 4--- | 5- 3- 1- 3 4 | 6--- 4--- | 7-- 5 3- 5- | 2'-- 7 4- 7- | 6 7 1' 6 4- 6- | 5------- " },
    b: { chords: '7 3 4 1 7 3 4 5', tune: "4 7 2'- 4'- 2'- | 3'-- 2' 7--- | 1' 6 4 6 1'--- | 5- 1' 3' 1'--- | 4'-- 2' 7- 2'- | 5'-- 3' 7- 5- | 6- 1'- 4'- 3' 1' | 2'----- 7- " },
    c: { chords: '3 4 1 1 3 4 7 7', tune: "3'--- 7 5 3- | 4'--- 1' 6 4- | 5' 4' 3' 1' 5--- | 1'----- 7- | 5 7 3' 5' 3'- 7- | 6 1' 4' 6' 4'- 1'- | 2'-- 4' 2'- 7- | 4 7 2' 7 4--- " } },
  lightning: { name: 'Lightning', bpm: 190, key: 69, scale: MINOR, duty: 0.125, bass: '0.3.0.3.0.3.0.3.', harm: '0202020202020202',
    drums: ['x...x...x...x..x', '....x..x....x...', 'xxxxxxxxxxxxxxxx'],
    a: { chords: '1 1 7 7 6 6 5M 5M', tune: "1/ . / 1/ . / 5 . 3 1 5 . | 1/ 3/ 5/ 1'/ 5- 3 1 3- | 7_/ . / 7_/ . / 4 . 2 7_ 4 . | 7_/ 2/ 4/ 7/ 4- 2 4 7- | 6_/ . / 6_/ . / 3 . 1 3 6 . | 1'/ 6/ 3/ 6/ 1'- 6 3 1- | 2 . 5 . #7 . 2' . | 5/ #7/ 2'/ 5'/ 2' #7 5--- " },
    b: { chords: '1 3 7 4 1 3 6 5M', tune: "1'-- 5 3' 1' 5- | 7-- 5 3' 2' 7- | 2'-- 7 4' 2' 7- | 1'-- 4 6 1' 4'- | 3' 2' 1' 5 1'- 3'- | 5' 3' 7 3' 5'--- | 6 1' 3' 1' 6 3 1- | #7 2' 5' 2' #7--- " },
    c: { chords: '6 7 1 1 6 7 5M 5M', tune: "3'/ 3'/ 1' 3'/ 3'/ 1' 6--- | 4'/ 4'/ 2' 4'/ 4'/ 2' 7--- | 5'/ 5'/ 3' 5'/ 5'/ 3' 1'- 5- | 1' . 5 . 3 . 1 . | 6 1' 3' 6' 3'- 1'- | 7 2' 4' 7' 4'- 2'- | 5'/ 4'/ 2'/ #7/ 5- 2'- #7- | 5'--- . --- " } },
  psychic: { name: 'Psychic', bpm: 144, key: 71, scale: MINOR, duty: 0.5, bass: '0...3..2', harm: '0132013201320132',
    drums: ['x.....x.....x...', '........x.......', 'x..x..x..x..x.x.'],
    a: { chords: '1 6 1 6 4 1 2M 5M', tune: "5-- b5 5- 1'- | 6-- 5 3--- | 5-- b5 5- 3'- | 1'--- 6- 3- | 4-- 6 1'- 4- | 3-- 5 1'--- | 2 #4 6 1' 6- #4- | 5--- #7--- " },
    b: { chords: '6 3 4 1 6 3 5M 5M', tune: "3'----- 1'- | 7----- 5- | 6- 1' 6 4--- | 5- 3 5 1'--- | 3'-- 4' 3'- 1'- | 2'-- 3' 7--- | 2' #7 5 #7 2'--- | #7 5 2 5 #7--- " },
    c: { chords: '1 7 6 5M 1 7 6 5M', tune: "1' 5 3 5 1'- 5- | 7 4 2 4 7- 4- | 6 3 1 3 6- 3- | 5 #7 2' 5' 2'--- | 3'-- 1' 5--- | 2'-- 7 4--- | 1'-- 6 3--- | 2- 5- #7- 2'- " } },
  fighting: { name: 'Fighting', bpm: 162, key: 62, scale: MINOR, bass: '0.00..0.0.00..2.', harm: '0.02.0020.02.002',
    drums: ['x..x..x.x..x..x.', '....x.......x.xx', 'x...x...x...x...'],
    a: { chords: '1 7 6 7 1 7 4 5', tune: "1-- 1 5- 5- | 4-- 3 2--- | 1-- 1 6- 5- | 4- 5- 7--- | 1'-- 1' 5- 3- | 7-- 6 4--- | 6 5 4 6 1'- 6- | 5--- 5 5/ 5/ 7- " },
    b: { chords: '6 3 7 1 6 3 4 5M', tune: "3- 6- 1'--- | 7- 5- 3--- | 4- 7- 2'--- | 1'- 5- 3 4 5- | 6- 1'- 3'--- | 2'- 7- 5--- | 4 6 1' 4' 3'- 1'- | 2'--- #7--- " },
    c: { chords: '1 1 7 7 6 6 7 5M', tune: "1' . 1' 5 1' . 3' . | 5'-- 3' 1'--- | 7 . 7 4 7 . 2' . | 4'-- 2' 7--- | 6 . 6 3 6 . 1' . | 3'-- 1' 6--- | 7 1' 2' 4' 2'- 7- | 5 #7 2' 5' 2'- #7- " } },
  darkness: { name: 'Darkness', bpm: 152, key: 57, scale: PHRYGIAN, bass: '0..0..0.0..0.2.3', harm: '0.1.2.1.0.1.2.1.',
    drums: ['x..x....x.x.....', '....x.......x...', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 2 1 2 6 7 1 1', tune: "1-- 5 4 3 1- | 2-- 4 6--- | 5-- 1' 7 5 3- | 4 3 2- 6- 4- | 3-- 6 1'- 6- | 7- 4- 2--- | 3 4 5 3 1- 5- | 1'--- 5--- " },
    b: { chords: '4 1 2 1 4 6 2 2', tune: "6- 4 6 1'--- | 5- 3 5 1'- 5- | 4- 6 2' 6--- | 5- 4 3 1--- | 4' 1' 6 1' 4'- 1'- | 3'-- 1' 6--- | 2' 6 4 6 2'- 4'- | 6'--- 4'- 2'- " },
    c: { chords: '6 7 2 1 6 7 2 1', tune: "1'----- 6- | 7----- 4- | 2'--- 6- 4- | 1' 7 5 3 1--- | 3'-- 1' 6- 3- | 4'-- 2' 7- 4- | 6 2' 4' 2' 6'- 4'- | 5' 3' 1' 5 1'--- " } },
  metal: { name: 'Metal', bpm: 160, key: 64, scale: DORIAN, duty: 0.5, bass: '00.000.000.0003.', harm: '0...2...3...2...',
    drums: ['x.x...x.x.x...x.', '....x.......x...', 'x..xx..xx..xx.xx'],
    a: { chords: '1 1 4 4 7 7 1 1', tune: "1 5 1 5 7- 5- | 3 5 3 5 1'--- | 4 1' 4 1' 6- 1'- | 4 6 1' 6 4--- | 7_ 4 7_ 4 2- 4- | 7 4 2 4 7--- | 1 3 5 7 1'- 7- | 5----- 4 3 " },
    b: { chords: '3 7 4 1 3 7 4 5', tune: "3'--- 7--- | 2'--- 4- 7- | 1'--- 6- 4- | 5- 3- 1--- | 5- 7- 3'--- | 4'- 2'- 7--- | 6 6/ 6/ 1' 6 4'- 1'- | 2'--- 7- 5- " },
    c: { chords: '1 3 4 7 1 3 4 5', tune: "5'/ 1'/ 5'/ 1'/ 5'- 3'--- | 3'/ 7/ 3'/ 7/ 3'- 5'--- | 4'/ 1'/ 4'/ 1'/ 4'- 6'--- | 2' 4' 2' 7 4--- | 1'- 5- 3'- 1'- | 7- 3'- 5'- 3'- | 4'- 1'- 6- 1'- | 2'--- 5--- " } },
  fairy: { name: 'Fairy', bpm: 164, key: 65, scale: LYDIAN, warm: true, bass: '0..00.3.0..02.2.', harm: '3.212.1.3.212.12',
    drums: ['x..x..x...x..x..', '....x.......x...', 'x.x.x.xxx.x.x.xx'],
    a: { chords: '1 2 1 2 6 2 3 5', tune: "3' 1' 5 1' 3'- 5'- | 4'-- 2' 6--- | 5' 3' 1' 3' 5- 1'- | 2' 4' 6' 4' 2'--- | 1'-- 3' 6- 1'- | 2'- 6- 4 6 2'- | 7 5 3 5 7- 3'- | 2'----- 5- " },
    b: { chords: '6 3 2 1 6 3 2 5', tune: "1' 6 1' 3' 6'--- | 5' 3' 7 3' 5'--- | 4'- 2'- 6- 4'- | 3'----- 1'- | 6'-- 5' 3'- 1'- | 5'-- 3' 7- 5- | 6 2' 4' 6' 4'- 2'- | 7- 2'- 5'--- " },
    c: { chords: '2 1 2 1 6 3 2 5', tune: "6'/ 4'/ 2' 6'/ 4'/ 2' 6- 2'- | 5'/ 3'/ 1' 5'/ 3'/ 1' 5- 1'- | 4'--- 2'- 6- | 1'- 3'- 5'--- | 6'- 3'- 1'- 3'- | 5'- 3'- 7- 5- | 4 6 2' 4' 6'- 4'- | 5'--- 2'--- " } },
  dragon: { name: 'Dragon', bpm: 170, key: 59, scale: MINOR, bass: '0.000.000.003.2.', harm: '0012001200120012',
    drums: ['x.xx..x.x.xx..x.', '....x.......x...', 'x.x.x.x.x.x.x.x.'],
    a: { chords: '1 6 3 7 1 6 4 5M', tune: "1'--- 5-- 1' | 3'--- 1'- 6- | 7-- 3' 5'--- | 4'-- 3' 2'--- | 1'-- 2' 3'- 5'- | 6'--- 3'- 1'- | 4'-- 3' 1'- 6- | 5--- #7- 2'- " },
    b: { chords: '4 1 7 3 4 1 6 5M', tune: "6 1' 4' 1' 6'- 4'- | 5' 3' 1' 3' 5'--- | 4' 2' 7 2' 4'- 7- | 3'- 5'- 7'--- | 6'-- 5' 4'- 1'- | 3'-- 5' 1'--- | 6 1' 3' 6' 3'- 1'- | 2'- 5'- #7'--- " },
    c: { chords: '6 7 1 1 6 7 5M 5M', tune: "6'--- 3'--- | 7'--- 4'--- | 1' 3' 5' 3' 5'- 1'- | 5' 4' 3' 2' 1'--- | 3'-- 6' 3'- 1'- | 4'-- 7' 4'- 2'- | 5' 5'/ 5/ 2' 5' #7'- 5'- | 2' #7 5 #7 2'--- " } },
  colorless: { name: 'Colorless', bpm: 160, key: 60, scale: MIXOLYDIAN, duty: 0.25, bass: '0.000..02.003..3', harm: '..01.12...01.123',
    drums: ['x..x..x.x.x..x..', '....x.......x..x', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 7 4 1 1 7 4 5', tune: "1'-- 5 1' 2' 3'- | 2'-- 7 4--- | 6- 1' 6 4'- 1'- | 3'--- 1'- 5- | 1'-- 5 1' 3' 5'- | 4'-- 2' 7- 4'- | 1' 4' 6' 4' 1'- 6- | 2'----- 5- " },
    b: { chords: '6 4 1 7 6 4 7 5', tune: "3'- 1'- 6--- | 4'- 1'- 6- 4- | 5- 1' 3' 5'--- | 4'-- 3' 2'--- | 6 1' 3' 6' 3'- 1'- | 4' 1' 6 1' 4'--- | 2' 4' 7' 4' 2'- 7- | 5 7 2' 7 5'- 2'- " },
    c: { chords: '7 4 1 1 7 4 5 5', tune: "4'/ 4'/ 2' 7 2' 4'--- | 6'- 4'- 1'--- | 5'/ 5'/ 3' 1' 3' 5'--- | 1' 3' 5' 3' 1'--- | 7- 2'- 4'- 7'- | 6'-- 4' 1'--- | 2' 7 5 7 2'- 5'- | 7 . 2' . 5'--- " } },
}

/** Themes that only certain Pokémon have, in place of that of their type. The names are those in plugin.json. */
export const OWN: Record<string, Theme> = {
  caterpie: { name: 'Caterpie', line: 'caterpie', bpm: 140, key: 67, scale: MAJOR, warm: true, bass: '0..02..00.0.2..2', harm: '.11.2.12.11.2.12',
    drums: ['x..x....x..x....', '....x.......x..x', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 4 1 5 1 4 5 1', tune: "1 2 3 . 1 2 3 . | 4- 6 4- . 1'- | 5 3 1 . 5 3 1 . | 2- 5- 2- . . | 1 2 3 . 3 4 5 . | 6- 1' 6- . 4- | 7 5 2 . 2 5 7 . | 1'- 5- 1---" },
    b: { chords: '6 4 1 5 6 4 2 5', tune: "6- 1'- 3 . 6 . | 4- 6- 1'- . . | 5 . 3 . 5 . 1' . | 2- 5- 7- . . | 6 5 6 1' 6- 3- | 4- 1'- 6- 4- | 2 3 4 6 4- 2- | 5--- 7 . 2' ." },
    c: { chords: '4 5 6 3 4 2 5 1', tune: "1'- 6 . 4- 6- | 2'- 7 . 5- 7- | 3'- 1' . 6- 1'- | 7- 5 . 3--- | 1' 6 4 6 1'- 4'- | 2'- 6- 4--- | 7 2' 5 7 2'- 7- | 1'- 5- 1---" } },
  metapod: { name: 'Metapod', line: 'caterpie', bpm: 136, key: 67, scale: MAJOR, duty: 0.5, bass: '0.000.000.000.00', harm: '0..02..23..32..2',
    drums: ['x..xx...x..xx...', '....x.......x..x', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 4 1 5 1 4 5 1', tune: "1--- 3--- | 4----- 6- | 5--- 3--- | 2------- | 1--- 3- 5- | 6----- 4- | 7--- 2'--- | 1'-------" },
    b: { chords: '6 4 1 5 6 4 2 5', tune: "6--- 3--- | 4--- 1'--- | 5----- 3- | 2--- 5--- | 6--- 1'--- | 4----- 6- | 2--- 4--- | 5-------" },
    c: { chords: '4 5 6 3 4 2 5 1', tune: "1'--- 6--- | 2'--- 7--- | 3'----- 1'- | 7--- 3--- | 1'--- 4'--- | 2'----- 6- | 7--- 5--- | 1'-------" } },
  butterfree: { name: 'Butterfree', line: 'caterpie', bpm: 162, key: 67, scale: MAJOR, warm: true, bass: '0..02.3.0..02.32', harm: '0123212301232123',
    drums: ['x..x..x.x..x..x.', '....x.......x..x', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 4 1 5 1 4 5 1', tune: "1' 2' 3'- 5'- 3'- | 4'-- 6' 4'- 1'- | 5'- 3' 1' 5- 1'- | 2'--- 5'- 2'- | 1' 2' 3'- 5'- 1''- | 6'-- 1'' 6'- 4'- | 5' 7' 5' 2' 7- 2'- | 1'--- 5- 1'-" },
    b: { chords: '6 4 1 5 6 4 2 5', tune: "3'-- 1' 6- 1'- | 4'-- 1' 6- 1'- | 5'-- 3' 1'- 3'- | 2'- 5'- 7'--- | 6'- 3'- 1'- 3'- | 4' 6' 1'' 6' 4'--- | 6'-- 4' 2'- 4'- | 5'--- 2'- 7-" },
    c: { chords: '4 5 6 3 4 2 5 1', tune: "6'-- 1'' 6'- 4'- | 5'-- 7' 5'- 2'- | 1''-- 6' 3'- 1'- | 7' 5' 3' 5' 7'--- | 6'- 4'- 1'- 4'- | 2' 4' 6' 4' 2'--- | 5'- 7'- 2'- 5'- | 1'--- 3' 5' 1''-" } },
  venonat: { name: 'Venonat', line: 'venonat', bpm: 142, key: 62, scale: DORIAN, duty: 0.125, bass: '0..0..0.2..2..2.', harm: '0..23.3.0..23.32',
    drums: ['x..x..x....x....', '....x.......x.xx', 'xx.xx.xxxx.xx.xx'],
    a: { chords: '1 4 1 7 1 4 7 1', tune: "1 . 1 5 . 5 4 3 | 4 . 4 6 . 6 5 4 | 3 . 1 5 . 3 1- | 2- 4 7 4--- | 1 . 1 5 . 5 7 5 | 6 . 4 1' . 6 4- | 7 4 2 4 7- 2- | 1--- . . 5-" },
    b: { chords: '3 7 4 1 3 7 4 5', tune: "3- 5 . 7 . 5- | 4- 7 . 2' . 7- | 6 4 6 1' 6- 4- | 5- 3- 1--- | 7 . 5 . 3' . 7 . | 2' . 7 . 4' . 2' . | 1' 6 4 6 1'--- | 7- 5- 2- 5-" },
    c: { chords: '4 7 1 3 4 7 5 1', tune: "1' . 1' 6 4- 6- | 2' . 2' 7 4- 7- | 3' . 3' 1' 5- 1'- | 7- 5- 3--- | 4'- 1'- 6- 4- | 2'- 7- 4--- | 5 7 2' 7 5- 2- | 1--- 5- 1'-" } },
  venomoth: { name: 'Venomoth', line: 'venonat', bpm: 158, key: 62, scale: DORIAN, duty: 0.25, bass: '0..0..0.2..2..3.', harm: '0123012301230123',
    drums: ['x..x..x...x..x..', '....x..x....x.xx', 'xxx.xxx.xxx.xxx.'],
    a: { chords: '1 4 1 7 1 4 7 1', tune: "1' 1' 5'- 5' 4' 3'- | 4' 4' 6'- 6' 5' 4'- | 5'-- 4' 3'- 1'- | 2' 4' 7' 4' 2'--- | 1' 1' 5'- 7' 5' 3'- | 6'-- 4' 1'- 4'- | 7' 4' 2' 4' 7'- 2'- | 1'--- 5'---" },
    b: { chords: '3 7 4 1 3 7 4 5', tune: "7'-- 5' 3'- 5'- | 7'-- 4' 2'- 4'- | 6' 4' 1' 4' 6'--- | 5'- 3'- 1'--- | 3'-- 5' 7'--- | 2'-- 4' 7'--- | 6'- 4'- 1'- 4'- | 2'- 5'- 7'- 5'-" },
    c: { chords: '4 7 1 3 4 7 5 1', tune: "4'/ 6'/ 4' 1' 6 4'--- | 4'/ 7'/ 4' 2' 7 4'--- | 5'/ 1''/ 5' 3' 1' 5'--- | 7'- 5'- 3'- 5'- | 6'-- 4' 1'- 6'- | 7'-- 4' 2'- 7- | 5' 7' 2'' 7' 5'- 2'- | 1'--- 5'- 1''-" } },
  wurmple: { name: 'Wurmple', line: 'wurmple', bpm: 144, key: 62, scale: MAJOR, warm: true, bass: '0..0..0..0..2..2', harm: '.112.112.112.12.',
    drums: ['x..x..x..x..x...', '....x.......x..x', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 5 6 4 1 5 4 5', tune: "3-- 3-- 5- | 2-- 2-- 5- | 1-- 3-- 6- | 4-- 6-- 4- | 3-- 5-- 1'- | 7-- 5-- 2- | 4-- 6-- 1'- | 7-- 5--- ." },
    b: { chords: '6 3 4 1 6 3 2 5', tune: "6-- 1'-- 6- | 5-- 3-- 7- | 6-- 4-- 1'- | 5-- 3-- 1- | 1'-- 6-- 3- | 7-- 5-- 3- | 2-- 4-- 6- | 5-- 7-- 2'-" },
    c: { chords: '4 5 3 6 4 5 1 5', tune: "6-- 4-- 6- | 7-- 5-- 7- | 5-- 3-- 7- | 6-- 1'-- 3'- | 1'-- 6-- 4- | 2'-- 7-- 5- | 3'-- 1'-- 5- | 2'-- 7-- 5-" } },
  silcoon: { name: 'Silcoon', line: 'wurmple', bpm: 138, key: 62, scale: MAJOR, duty: 0.5, warm: true, bass: '0.......0.....2.', harm: '0123210101232101',
    drums: ['x.......x.....x.', '............x...', '..x...x...x...x.'],
    a: { chords: '1 5 6 4 1 5 4 5', tune: "3--- 5--- | 2----- 5- | 3--- 6--- | 4----- 6- | 5--- 1'--- | 7----- 5- | 6--- 4--- | 5-------" },
    b: { chords: '6 3 4 1 6 3 2 5', tune: "6--- 1'--- | 7--- 5--- | 6----- 4- | 5--- 3--- | 3'--- 1'--- | 7----- 3- | 4--- 6--- | 7--- 2'---" },
    c: { chords: '4 5 3 6 4 5 1 5', tune: "1'--- 6--- | 2'--- 7--- | 3'----- 7- | 1'--- 6--- | 4'--- 1'--- | 2'--- 5'--- | 3'----- 1'- | 2'-------" } },
  beautifly: { name: 'Beautifly', line: 'wurmple', bpm: 166, key: 62, scale: MAJOR, duty: 0.25, bass: '0..0..3.0..0..2.', harm: '0132013201320132',
    drums: ['x..x..x.x..x..x.', '....x.......x.x.', 'x.xxx.xxx.xxx.xx'],
    a: { chords: '1 5 6 4 1 5 4 5', tune: "3' 5'- 3'- 5' 1''- | 2' 5'- 2'- 5' 7'- | 3' 6'- 3'- 1' 6- | 4' 6'- 4'- 6' 1''- | 5'-- 3'-- 1'- | 7'-- 5'-- 2'- | 6' 4' 1' 4' 6'--- | 5'- 7'- 2'-- ." },
    b: { chords: '6 3 4 1 6 3 2 5', tune: "1''-- 6'-- 3'- | 7'-- 5'-- 3'- | 6'-- 4'-- 1'- | 5' 3' 1' 3' 5'--- | 6'- 3'- 1'- 6- | 7'- 5'- 3'- 7- | 4'-- 2'-- 6- | 5'-- 7'-- 2''-" },
    c: { chords: '4 5 3 6 4 5 1 5', tune: "1''/ 6'/ 4' 1' 4' 6'- 4'- | 2''/ 7'/ 5' 2' 5' 7'- 5'- | 7'-- 5'-- 3'- | 6'-- 1''-- 6'- | 4'- 6'- 1''--- | 5'- 7'- 2''--- | 3' 5' 1'' 5' 3'--- | 2'- 5'- 7'- 5'-" } },
}
const themeNamed = (id: string): Theme | null => (Object.hasOwn(THEMES, id) ? THEMES[id] : Object.hasOwn(OWN, id) ? OWN[id] : null)

/** Plays until the Pokémon of whoever has the turn have been seen, and tells nothing about their deck: open chords, and a melody that asks more than it answers. */
export const NEUTRAL = 'neutral'
const WAITING: Theme = { name: 'Before the match', bpm: 140, key: 60, scale: LYDIAN, warm: true, duty: 0.5, bass: '0.....2.3.....2.', harm: '0.2.3.2.0.2.3.2.',
  drums: ['x.........x.....', '............x...', '..x...x...x...x.'],
  a: { chords: '1 2 1 2 6 3 2 5', tune: "5--- 3'- 2'- | 2'--- 6--- | 5- 7- 1'- 3'- | 2'----- . . | 1'--- 6- 3- | 7--- 5--- | 6- 2'- 4'- 2'- | 2'----- . . " },
  b: { chords: '6 2 3 6 2 1 2 5', tune: "3'- 1'- 6--- | 4'- 2'- 6--- | 5'-- 3' 7--- | 1'----- . . | 2'- 4'- 6'- 4'- | 3'--- 5- 1'- | 6- 4- 6- 2'- | 7----- . . " },
  c: { chords: '1 6 2 5 1 3 2 5', tune: "3'-- 5' 3'- 1'- | 6--- 1'--- | 2'-- 4' 2'- 6- | 7--- 2'--- | 5'--- 3'- 1'- | 7--- 3'--- | 4'- 2'- 6- 4- | 5----- . . " } }

/** So many eighths a bar has. */
const EIGHTHS = 8
export const step = (t: Pick<Theme, 'key' | 'scale'>, n: number) => t.key + t.scale[(n % 7 + 7) % 7] + 12 * Math.floor(n / 7)
/** Melody of a part, in beats from its beginning. Throws where a bar is too long or too short. */
export function read(t: Scaled, p: Part): { at: number; beats: number; note: number; degree: number }[] {
  return p.tune.split('|').flatMap((bar, i) => {
    let at = 0; const out: ReturnType<typeof read> = []
    // Signs may stand apart from what they belong to.
    for (const [, sign, n, up, long] of bar.replace(/\s+(?=[-/])/g, '').matchAll(/([b#]?)([1-7.])(['_]*)(-*\/?)/g)) {
      const eighths = long === '/' ? 0.5 : 1 + long.length
      if (n !== '.') { const oct = [...up].reduce((s, c) => s + (c === '_' ? -1 : 1), 0); out.push({ at: i * 4 + at / 2, beats: eighths / 2, note: step(t, Number(n) - 1) + 12 * oct + (sign === '#' ? 1 : sign ? -1 : 0), degree: Number(n) }) }
      at += eighths
    }
    if (at !== EIGHTHS) throw new Error(`${t.name}, bar ${i + 1} of "${p.tune.slice(0, 20)}…" has ${at} eighths`); return out
  })
}
/** Root, third, fifth and octave of the chord of each bar. */
export function chordsOf(t: Scaled, p: Part): number[][] {
  return p.chords.split(' ').map(c => { const n = Number(c[0]) - 1, root = step(t, n), third = c.endsWith('M') ? 4 : step(t, n + 2) - root; return [root, root + third, root + (step(t, n + 4) - root), root + 12] })
}
export const into = (n: number, low: number, high: number) => { while (n < low) n += 12; while (n > high) n -= 12; return n }
const pattern = (p: string, bar: number, long: number) => [...p].flatMap((c, i) => (c === '.' ? [] : [{ at: bar * 4 + i * 4 / p.length, beats: 4 / p.length * long, tone: Number(c) }]))

/** Writes a theme out: every tone of its fight, and the calmer version with the same tune over less of the rest. */
export function trackOf(t: Theme): Track {
  const combat: Tone[] = [], idle: Tone[] = [], harmony: number[][] = []; let bar = 0
  for (const [round, p] of [t.a, t.b, t.a, t.c].entries()) {
    const tune = read(t, p), chords = chordsOf(t, p), from = bar * 4
    harmony.push(...chords)
    for (const n of tune) {
      combat.push(['lead', from + n.at, n.beats, n.note, 0.95]); idle.push(['lead2', from + n.at, n.beats, n.note, 0.85])
      // The second time the tune has company below it, on the nearest tones of the chord.
      if (round > 1 && n.beats >= 0.5) { const c = chords[Math.floor(n.at / 4)].flatMap(k => [k - 24, k - 12, k, k + 12]).filter(k => k <= n.note - 3), low = Math.max(...c); combat.push(['extra', from + n.at, n.beats, low, 0.8]) }
    }
    chords.forEach((c, i) => {
      const b = bar + i, at = b * 4, last = i === 7, rests = (q: number) => !tune.some(n => n.at < q - from + 0.5 && n.at + n.beats > q - from + 0.01)
      for (const h of pattern(t.harm, b, 0.9)) { const n = into(c[0], 52, 63) + c[h.tone] - c[0]; combat.push(['harm', h.at, h.beats, n, 0.8]); if (h.at % 1 === 0 || h.at % 0.5 === 0 && rests(h.at)) idle.push(['harm2', h.at, 0.45, n, 0.8]) }
      const low = into(c[0], 33, 44); for (const h of pattern(t.bass, b, 0.85)) combat.push(['bass', h.at, h.beats, low + c[h.tone] - c[0], h.at % 1 ? 0.8 : 0.95])
      // The calm version keeps what tells the themes apart: the same bass and drums, without the sixteenths, and softer between the beats.
      const steps = pattern(t.bass, b, 1).filter(h => h.at % 0.5 === 0); steps.forEach((h, k) => idle.push(['bass2', h.at, Math.min(1.8, ((steps[k + 1]?.at ?? at + 4) - h.at) * 0.9), low + c[h.tone] - c[0], h.at === at ? 0.95 : h.at % 1 ? 0.5 : 0.75]))
      const n = into(c[0], 48, 59); for (const k of [0, c[1] - c[0], c[2] - c[0]]) idle.push(['pad', at, 4, n + k, 0.7])
      // The last bar of each part leads into the next one with a roll.
      const [kick, snare, hat] = t.drums, hits = (p: string, part: string, loud: number) => [...p].forEach((x, k) => { if (x === 'x' && !(last && k > 9)) combat.push([part, at + k / 4, 0.2, 0, k % 4 ? loud * 0.75 : loud]) })
      hits(kick, 'k', 0.95); hits(snare, 's', 0.85); hits(hat, 'h', 0.5); if (!i) combat.push(['c', at, 0.2, 0, 0.7])
      if (last) for (const [k, part, loud] of [[10, 's', 0.5], [12, 's', 0.7], [13, 't', 0.6], [14, 't', 0.75], [15, 't', 0.9]] as const) combat.push([part, at + k / 4, 0.2, 0, loud])
      const thin = (p: string, part: string, loud: number) => [...p].forEach((x, k) => { if (x === 'x' && k % 2 === 0) idle.push([part, at + k / 4, 0.2, 0, k % 4 ? loud * 0.65 : loud]) })
      thin(kick, 'k', 0.65); thin(snare, 'r', 0.6); thin(hat, 'h', 0.28)
    })
    bar += 8
  }
  const inOrder = (a: Tone[]) => a.sort((p, q) => p[1] - q[1]); return withHarmony({ len: bar * 4, bpm: t.bpm, duty: t.duty, warm: t.warm, idle: inOrder(idle), combat: inOrder(combat) }, () => harmony)
}
/** Between the names of themes that are mixed, and between the calm version and the fight where they are mixed from different ones. */
const AND = '+', VERSUS = '>'
/** The theme for a Pokémon in front of the first type and a bench of the others. */
export const themeFor = ([front, ...bench]: string[]) => (bench.every(t => t === front) ? front : [front, ...bench].join(AND))
/** So many opponents are heard in a fight. */
const FOES = 3
/** The theme of a turn: calm it is that of `mine`, the Pokémon in front and the bench, and in a fight those the opponents have in front take the place of the bench. */
export function themeAgainst(mine: string[], foes: string[]): string {
  const calm = themeFor(mine), fight = foes.length ? themeFor([mine[0], ...[...new Set(foes)].slice(0, FOES)]) : calm; return fight === calm ? calm : calm + VERSUS + fight
}
/** Whose melody it has. That of one line of evolutions counts as the same. */
export const tuneOf = (id: string) => { const first = id.split(VERSUS)[0].split(AND)[0]; return themeNamed(first)?.line ?? first }
/** One theme, or several in one: the melody and its chords are those of the first, and the others share out how it is played. */
export function themeOf(id: string): Theme | null {
  if (id === NEUTRAL) return WAITING
  const all = id.split(AND).map(themeNamed); if (!all.every(t => t !== null)) return null
  const [tune, second = tune, third = second, fourth = third] = all
  return { ...tune, name: all.map(t => t.name).join(' and '), bpm: second.bpm, drums: second.drums, bass: third.bass, harm: fourth.harm, duty: fourth.duty, warm: fourth.warm }
}
const familyVoices = new Map<string, NonNullable<Track['leadSound']>>([
  ['caterpie', { warm: true }],
  ['metapod', { duty: 0.5 }],
  ['butterfree', { duty: 0.125 }],
])

/** Keep the three-step opening intact in each voice. Metapod holds the third
 * note, Caterpie repeats the cell, and Butterfree lifts it into a higher arch. */
function familyTheme(id: string): Theme | null {
  const theme = themeOf(id)
  if (!theme || id.split(AND)[0] !== 'metapod') return theme
  const a = { ...theme.a, tune: theme.a.tune.replace(/^[^|]+/, '1 2 3----- ') }
  return { ...theme, a }
}

function namedTrack(id: string, themed: (id: string) => Theme | null): Track | null {
  const [calm, fight = calm] = id.split(VERSUS).map(themed); if (!calm || !fight) return null
  const source = trackOf(fight), tune = tuneOf(id)
  if (tune === 'colorless') source.variationTune = 'pokemon-colorless'
  if (calm === fight) return Object.assign(source, { tune })
  const track = { ...source, tune, idle: trackOf(calm).idle, calm: { bpm: calm.bpm, duty: calm.duty, warm: calm.warm } }
  const [first, second] = id.split(VERSUS).map(tuneOf)
  return first === second ? inheritHarmony(track, source) : track
}

/** The track of a theme by its name. Both versions have the same melody and chords, so they can come from different mixes. */
export function trackNamed(id: string): Track | null {
  return namedTrack(id, themeOf)
}

/** Give an adaptive family lead its own voice even when the band changes. */
export function familyMotif(track: Track, id: string): Track {
  const [calm, combat = calm] = id.split(VERSUS).map(theme => theme.split(AND)[0])
  const leadSound = familyVoices.get(calm)
  if (!leadSound || calm !== combat) return track
  const arranged = namedTrack(id, familyTheme)
  if (!arranged) return track
  arranged.leadSound = leadSound
  return arranged
}
