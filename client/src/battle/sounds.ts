import { MOVE_KEYS, type MoveName } from '../../../shared/battle.ts'
import { options } from '../options.ts'
import { moveTimbre } from './moveCatalog.ts'

/** The sound of a shared attack, one for each move name. */
export type MoveSound = `move:${MoveName}`
/** All the sounds of `sounds.ts`. Each is made there, not loaded. */
export type SoundName =
  | 'dart' | 'tick' | 'whoosh' | 'thump' | 'swish' | 'shield' | 'bubble' | 'crunch' | 'knock' | 'flutter' | 'pop' | 'whistle' | 'coil' | 'gale' | 'ping' | 'slap' | 'zip'
  | 'hiss' | 'chime' | 'airbeat' | 'shimmer' | 'rattle' | 'paper' | 'tap' | 'whisper' | 'click' | 'plume' | 'rustle' | 'slide' | 'ratchet' | 'breeze'
  | 'trill' | 'rubber' | 'flick' | 'snap' | 'clink' | 'clang' | 'bump' | 'smack' | 'bell' | 'clank' | 'anvil' | 'slam' | 'crash' | 'twinkle' | 'plink' | 'pulse' | 'chirp' | 'grind' | 'patter' | 'whirl'
  | 'squeeze' | 'splash' | 'spurt' | 'rush' | 'wetthud' | 'roar' | 'bloop' | 'buzz' | 'swash' | 'crack' | 'breaker'
  | 'sweep' | 'glassy' | 'squall' | 'spring' | 'rise' | 'cleanse' | 'riffle' | 'sizzle' | 'plop' | 'glass' | 'brush' | 'release' | 'tinkle' | 'recede' | 'latch' | 'slosh' | 'trickle'
  | MoveSound

/** One voice of a sound. A tone glides from `from` to `to` Hz; noise (`wave: 'noise'`) is passed through a filter at `from` Hz, which glides to `to`. Its envelope rises over `attack` and falls over `decay`, both in seconds, from `at`. */
export interface Voice { wave: 'sine' | 'triangle' | 'square' | 'sawtooth' | 'noise'; from: number; to?: number; gain: number; at?: number; attack?: number; decay: number; filter?: BiquadFilterType; q?: number }
/** The voices of one sound. Shorter than 0.9 seconds. */
export type Recipe = Voice[]

const N = (filter: BiquadFilterType, from: number, gain: number, decay: number, extra: Partial<Voice> = {}): Voice => ({ wave: 'noise', filter, from, gain, decay, ...extra })
const T = (wave: Voice['wave'], from: number, gain: number, decay: number, extra: Partial<Voice> = {}): Voice => ({ wave, from, gain, decay, ...extra })
/** One own sound for each shared attack name, from its family timbre and name. */
const MOVE_RECIPES = Object.fromEntries(MOVE_KEYS.map((name: MoveName): [MoveSound, Recipe] => {
  const t = moveTimbre(name)
  return [`move:${name}`, [T(t.wave, t.from, 0.36, t.decay, { to: t.to, attack: 0.005 }), N(t.filter, t.noiseFrom, 0.3, t.noiseDecay, { to: t.noiseTo, q: t.q, attack: 0.004 })]]
})) as Record<MoveSound, Recipe>
/** Every sound of the battle animations, made here: nothing is loaded. */
export const RECIPES: Record<SoundName, Recipe> = {
  dart: [N('bandpass', 3000, 0.25, 0.22, { to: 1800, q: 4 }), T('sine', 900, 0.08, 0.12, { to: 1600 })],
  tick: [N('highpass', 4000, 0.35, 0.05, { attack: 0.002 }), T('sine', 2400, 0.1, 0.04)],
  whoosh: [N('bandpass', 400, 0.45, 0.35, { to: 1800, q: 1.2, attack: 0.15 })],
  thump: [T('sine', 140, 0.9, 0.25, { to: 55, attack: 0.002 }), N('highpass', 2500, 0.25, 0.02, { attack: 0.001 })],
  swish: [N('bandpass', 1500, 0.25, 0.18, { to: 700, attack: 0.05 })],
  shield: [T('sine', 880, 0.2, 0.35, { attack: 0.01 }), T('sine', 1320, 0.12, 0.3, { at: 0.03 })],
  bubble: [T('sine', 300, 0.25, 0.12, { to: 700, attack: 0.005 }), T('sine', 500, 0.15, 0.1, { to: 900, at: 0.08 })],
  crunch: [N('bandpass', 1800, 0.5, 0.12, { q: 2 }), N('highpass', 3500, 0.25, 0.05, { at: 0.03 })],
  knock: [T('sine', 180, 0.6, 0.18), T('sine', 240, 0.2, 0.1, { at: 0.01 })],
  flutter: [N('bandpass', 2200, 0.25, 0.4, { q: 6, attack: 0.02 }), T('triangle', 260, 0.05, 0.3)],
  pop: [T('sine', 600, 0.5, 0.08, { to: 200, attack: 0.002 })],
  whistle: [T('sine', 1800, 0.18, 0.3, { to: 2400, attack: 0.05 }), T('sine', 1810, 0.05, 0.3, { attack: 0.05 })],
  coil: [T('sawtooth', 200, 0.12, 0.3, { to: 500, attack: 0.02 }), N('bandpass', 1200, 0.1, 0.3)],
  gale: [N('lowpass', 300, 0.6, 0.6, { to: 120, attack: 0.05 }), T('sine', 70, 0.4, 0.5)],
  ping: [T('sine', 1320, 0.3, 0.6), T('sine', 2640, 0.08, 0.3)],
  slap: [N('bandpass', 900, 0.6, 0.09, { q: 1.5 }), T('sine', 220, 0.3, 0.08, { to: 120 })],
  zip: [N('highpass', 1500, 0.3, 0.2, { to: 5000, attack: 0.005 })],
  hiss: [N('highpass', 5000, 0.3, 0.35, { attack: 0.03 }), N('bandpass', 7000, 0.1, 0.3, { at: 0.05 })],
  chime: [T('sine', 1046, 0.25, 0.8), T('sine', 1568, 0.15, 0.7, { at: 0.02 })],
  airbeat: [N('lowpass', 800, 0.5, 0.18, { attack: 0.03 }), T('sine', 180, 0.2, 0.15)],
  shimmer: [T('sine', 900, 0.15, 0.5, { to: 1800, attack: 0.1 }), T('sine', 1350, 0.06, 0.4, { to: 2700, at: 0.15 })],
  rattle: [N('bandpass', 3000, 0.25, 0.04, { q: 8 }), N('bandpass', 3000, 0.25, 0.04, { q: 8, at: 0.05 }), N('bandpass', 3000, 0.25, 0.04, { q: 8, at: 0.1 }), N('bandpass', 3000, 0.25, 0.04, { q: 8, at: 0.15 })],
  paper: [N('highpass', 2500, 0.2, 0.25, { attack: 0.01 }), N('bandpass', 5000, 0.1, 0.15, { at: 0.05 })],
  tap: [T('sine', 200, 0.5, 0.05), N('highpass', 3000, 0.1, 0.02)],
  whisper: [N('bandpass', 2000, 0.18, 0.5, { q: 3, attack: 0.1 })],
  click: [N('highpass', 2000, 0.5, 0.05), T('sine', 1500, 0.3, 0.04)],
  plume: [T('sine', 350, 0.1, 0.7, { to: 500, attack: 0.15 }), N('lowpass', 900, 0.15, 0.7, { attack: 0.15 })],
  rustle: [N('bandpass', 3500, 0.3, 0.3, { q: 1, attack: 0.03 })],
  slide: [T('sine', 300, 0.2, 0.3, { to: 600, attack: 0.05 }), N('bandpass', 1000, 0.15, 0.3, { to: 2000 })],
  ratchet: [T('square', 1500, 0.15, 0.02), T('square', 1500, 0.15, 0.02, { at: 0.07 }), T('square', 1500, 0.15, 0.02, { at: 0.14 })],
  breeze: [N('bandpass', 900, 0.3, 0.6, { to: 400, attack: 0.3 })],
  trill: [N('bandpass', 3200, 0.22, 0.1, { to: 5200, q: 5, attack: 0.02 }), T('sine', 1150, 0.08, 0.08, { to: 1500, attack: 0.015 }), N('bandpass', 3600, 0.18, 0.09, { to: 5600, q: 5, at: 0.09 }), T('sine', 1300, 0.07, 0.08, { to: 1700, at: 0.09 }), T('triangle', 1600, 0.05, 0.1, { to: 2300, at: 0.18 })],
  rubber: [T('sine', 220, 0.5, 0.16, { to: 120, attack: 0.002 }), T('triangle', 480, 0.15, 0.2, { to: 260, at: 0.02 }), N('bandpass', 700, 0.18, 0.08, { to: 350, q: 2 })],
  flick: [N('highpass', 3000, 0.25, 0.06, { attack: 0.002 }), N('bandpass', 5500, 0.16, 0.1, { at: 0.03 }), T('sine', 900, 0.04, 0.05)],
  snap: [T('sawtooth', 240, 0.1, 0.22, { to: 760, attack: 0.02 }), N('highpass', 4500, 0.4, 0.06, { at: 0.22, attack: 0.001 }), T('square', 1200, 0.12, 0.04, { at: 0.22 })],
  clink: [T('sine', 2200, 0.22, 0.18), T('sine', 3310, 0.1, 0.14, { at: 0.01 }), N('highpass', 6500, 0.18, 0.04)],
  clang: [T('triangle', 1400, 0.3, 0.45, { to: 1300 }), T('sine', 2100, 0.16, 0.35, { at: 0.01 }), N('bandpass', 4200, 0.24, 0.12, { q: 4 })],
  bump: [T('sine', 160, 0.55, 0.14, { to: 80, attack: 0.002 }), N('bandpass', 1700, 0.16, 0.04, { q: 6 }), N('bandpass', 1700, 0.14, 0.04, { q: 6, at: 0.05 }), N('bandpass', 1700, 0.12, 0.04, { q: 6, at: 0.1 })],
  smack: [N('bandpass', 850, 0.65, 0.07, { q: 1.4 }), T('sine', 180, 0.4, 0.06, { to: 90 }), N('highpass', 3000, 0.12, 0.02)],
  bell: [T('sine', 880, 0.28, 0.65), T('sine', 1760, 0.14, 0.55, { at: 0.005 }), T('sine', 2640, 0.06, 0.4, { at: 0.01 })],
  clank: [N('bandpass', 2600, 0.5, 0.09, { q: 5 }), T('square', 1100, 0.18, 0.12, { to: 700 }), T('sine', 1900, 0.1, 0.08, { at: 0.01 })],
  anvil: [T('triangle', 720, 0.26, 0.5, { to: 700 }), T('sine', 1440, 0.14, 0.42, { at: 0.02 }), N('highpass', 3200, 0.2, 0.06, { at: 0.04 }), T('sine', 2160, 0.06, 0.3, { at: 0.04 })],
  slam: [T('sine', 95, 0.8, 0.38, { to: 42, attack: 0.002 }), N('lowpass', 220, 0.5, 0.25, { to: 90, attack: 0.005 }), N('highpass', 2400, 0.2, 0.03, { at: 0.005 })],
  crash: [N('lowpass', 500, 0.5, 0.45, { to: 140, attack: 0.004 }), T('triangle', 310, 0.24, 0.55, { to: 180 }), N('bandpass', 2100, 0.28, 0.2, { q: 3, at: 0.01 }), T('sine', 130, 0.4, 0.5, { to: 65, at: 0.02 })],
  twinkle: [T('sine', 1760, 0.12, 0.35, { attack: 0.01 }), T('sine', 2349, 0.1, 0.3, { at: 0.12 }), T('sine', 2960, 0.07, 0.25, { at: 0.24 })],
  plink: [T('sine', 2860, 0.22, 0.18, { attack: 0.001 }), T('sine', 4290, 0.08, 0.12, { at: 0.005 }), N('highpass', 6000, 0.08, 0.03)],
  pulse: [T('sine', 520, 0.2, 0.25, { to: 780, attack: 0.02 }), T('triangle', 780, 0.14, 0.22, { at: 0.12 }), N('bandpass', 1800, 0.18, 0.28, { to: 2600, q: 3, at: 0.06 }), T('sine', 1040, 0.1, 0.22, { at: 0.24 })],
  chirp: [T('sine', 900, 0.18, 0.18, { to: 1900, attack: 0.02 }), T('sine', 1200, 0.12, 0.16, { to: 2500, at: 0.14 }), N('bandpass', 2200, 0.1, 0.2, { to: 3800, q: 5, attack: 0.03 })],
  grind: [N('bandpass', 1200, 0.34, 0.05, { q: 8 }), N('bandpass', 1300, 0.3, 0.05, { q: 8, at: 0.07 }), N('bandpass', 1400, 0.28, 0.05, { q: 8, at: 0.14 }), N('bandpass', 1500, 0.26, 0.05, { q: 8, at: 0.21 }), T('sawtooth', 140, 0.16, 0.38, { to: 90 }), N('bandpass', 1500, 0.3, 0.36, { q: 4, attack: 0.04 })],
  patter: [T('sine', 260, 0.3, 0.04), N('highpass', 3200, 0.1, 0.02), T('sine', 280, 0.26, 0.04, { at: 0.07 }), N('highpass', 3200, 0.1, 0.02, { at: 0.07 }), T('sine', 300, 0.22, 0.04, { at: 0.14 }), N('highpass', 3200, 0.1, 0.02, { at: 0.14 }), T('sine', 260, 0.18, 0.04, { at: 0.21 })],
  whirl: [N('bandpass', 1500, 0.3, 0.18, { to: 600, attack: 0.03 }), T('sine', 360, 0.2, 0.25, { to: 180, attack: 0.04 }), N('bandpass', 1100, 0.45, 0.08, { q: 1.5, at: 0.12 }), T('sine', 240, 0.3, 0.07, { at: 0.12 })],
  squeeze: [N('bandpass', 1800, 0.25, 0.18, { to: 900, q: 6, attack: 0.02 }), T('sine', 420, 0.12, 0.2, { to: 260, attack: 0.01 }), N('highpass', 3600, 0.1, 0.08, { at: 0.16 })],
  splash: [N('bandpass', 2200, 0.35, 0.16, { to: 1200, q: 1.5, attack: 0.008 }), N('highpass', 4200, 0.18, 0.1, { at: 0.03 }), T('sine', 680, 0.1, 0.12, { to: 320, at: 0.02 })],
  spurt: [N('bandpass', 600, 0.3, 0.3, { to: 1900, q: 2, attack: 0.04 }), N('bandpass', 2400, 0.18, 0.22, { to: 1500, q: 3, at: 0.12 }), T('sine', 300, 0.16, 0.24, { to: 520, attack: 0.03 })],
  rush: [N('bandpass', 800, 0.4, 0.32, { to: 3600, q: 2.5, attack: 0.06 }), T('sawtooth', 240, 0.12, 0.3, { to: 900, attack: 0.04 }), T('sine', 520, 0.08, 0.2, { to: 1400, at: 0.1 })],
  wetthud: [T('sine', 115, 0.7, 0.22, { to: 48, attack: 0.003 }), N('lowpass', 480, 0.4, 0.18, { to: 160, attack: 0.005 }), N('bandpass', 900, 0.2, 0.12, { to: 420, q: 1.5, at: 0.01 })],
  roar: [N('lowpass', 260, 0.6, 0.45, { to: 90, attack: 0.03 }), T('sawtooth', 85, 0.35, 0.4, { to: 45, attack: 0.01 }), N('bandpass', 700, 0.18, 0.3, { to: 300, q: 1.2, at: 0.05 })],
  bloop: [T('sine', 620, 0.3, 0.16, { to: 180, attack: 0.01 }), T('triangle', 310, 0.12, 0.2, { to: 140, at: 0.07 }), N('lowpass', 600, 0.08, 0.12, { to: 220, at: 0.02 })],
  buzz: [T('sawtooth', 320, 0.16, 0.18, { to: 360, attack: 0.02 }), T('square', 640, 0.08, 0.16, { to: 720, at: 0.05 }), T('sawtooth', 300, 0.14, 0.16, { to: 340, at: 0.16 }), N('bandpass', 1800, 0.12, 0.3, { q: 5, attack: 0.03 })],
  swash: [N('bandpass', 1400, 0.35, 0.22, { to: 3600, q: 1.8, attack: 0.03 }), N('highpass', 5000, 0.2, 0.16, { at: 0.05 }), T('sine', 240, 0.16, 0.18, { to: 420, at: 0.02 })],
  crack: [N('highpass', 5200, 0.35, 0.05, { attack: 0.001 }), T('sine', 3200, 0.16, 0.2, { to: 2200, at: 0.01 }), T('triangle', 4800, 0.08, 0.16, { to: 6000, at: 0.03 }), N('bandpass', 2600, 0.18, 0.12, { q: 8, at: 0.04 })],
  breaker: [N('lowpass', 420, 0.55, 0.65, { to: 120, attack: 0.12 }), T('sine', 68, 0.3, 0.6, { to: 38, attack: 0.05 }), N('bandpass', 1200, 0.16, 0.3, { to: 500, q: 1.2, at: 0.16 })],
  // Abilities and support card effects.
  sweep: [N('bandpass', 1400, 0.3, 0.35, { to: 350, q: 1.2, attack: 0.03 }), T('sine', 320, 0.12, 0.12, { to: 180, at: 0.18 }), T('square', 900, 0.06, 0.04, { at: 0.22 })],
  glassy: [T('sine', 990, 0.18, 0.62, { to: 1480, attack: 0.12 }), T('triangle', 1485, 0.08, 0.55, { to: 2220, at: 0.06, attack: 0.08 }), N('highpass', 5200, 0.08, 0.45, { at: 0.04, attack: 0.1 }), T('sine', 1980, 0.05, 0.5, { at: 0.12 })],
  squall: [N('lowpass', 700, 0.4, 0.55, { to: 220, attack: 0.06 }), N('bandpass', 2600, 0.22, 0.45, { to: 4200, q: 4, at: 0.04, attack: 0.05 }), T('sine', 85, 0.22, 0.5, { to: 60, attack: 0.02 }), N('highpass', 4200, 0.12, 0.3, { at: 0.12 })],
  spring: [T('sine', 520, 0.22, 0.14, { to: 860, attack: 0.01 }), T('sine', 650, 0.18, 0.12, { to: 980, at: 0.1, attack: 0.01 }), T('sine', 780, 0.16, 0.12, { to: 1180, at: 0.2, attack: 0.01 }), T('sine', 920, 0.14, 0.12, { to: 1380, at: 0.3, attack: 0.01 }), N('bandpass', 2200, 0.1, 0.25, { to: 3200, q: 3, at: 0.08 })],
  rise: [T('triangle', 260, 0.2, 0.28, { to: 760, attack: 0.02 }), T('sine', 520, 0.3, 0.14, { to: 140, at: 0.24, attack: 0.002 }), T('sine', 1040, 0.08, 0.18, { to: 1560, at: 0.08, attack: 0.02 })],
  cleanse: [N('bandpass', 500, 0.28, 0.32, { to: 2800, q: 1.4, attack: 0.04 }), T('sine', 660, 0.16, 0.3, { to: 1320, attack: 0.03 }), T('triangle', 1320, 0.08, 0.28, { to: 1980, at: 0.08, attack: 0.04 }), N('highpass', 3600, 0.12, 0.2, { at: 0.16 })],
  riffle: [N('highpass', 2800, 0.22, 0.06, { attack: 0.002 }), N('bandpass', 5200, 0.18, 0.05, { q: 2, at: 0.05, attack: 0.002 }), N('highpass', 3000, 0.17, 0.05, { at: 0.1, attack: 0.002 }), N('bandpass', 5600, 0.15, 0.05, { q: 2, at: 0.15, attack: 0.002 }), N('highpass', 3200, 0.13, 0.06, { at: 0.2, attack: 0.002 }), N('bandpass', 5800, 0.11, 0.06, { q: 2, at: 0.25, attack: 0.002 }), N('bandpass', 1800, 0.1, 0.18, { at: 0.02, attack: 0.01 })],
  sizzle: [N('highpass', 3600, 0.25, 0.5, { to: 5200, attack: 0.03 }), N('bandpass', 4200, 0.18, 0.18, { to: 3000, q: 6, at: 0.06 }), T('sawtooth', 820, 0.08, 0.3, { to: 1240, attack: 0.02 }), T('sawtooth', 620, 0.07, 0.28, { to: 980, at: 0.12, attack: 0.02 }), N('bandpass', 5600, 0.14, 0.16, { at: 0.24, q: 3 })],
  plop: [T('sine', 190, 0.36, 0.13, { to: 95, attack: 0.004 }), N('lowpass', 600, 0.12, 0.08), T('sine', 200, 0.28, 0.12, { to: 100, at: 0.12, attack: 0.004 }), T('sine', 210, 0.22, 0.12, { to: 100, at: 0.24, attack: 0.004 }), N('lowpass', 520, 0.1, 0.07, { at: 0.24 })],
  glass: [T('sine', 2600, 0.24, 0.42, { attack: 0.001 }), T('sine', 3900, 0.12, 0.32, { at: 0.006 }), N('highpass', 6000, 0.1, 0.04, { attack: 0.001 }), T('triangle', 5200, 0.06, 0.28, { at: 0.02 })],
  brush: [N('bandpass', 1900, 0.26, 0.14, { to: 2600, q: 5, attack: 0.005 }), N('bandpass', 2400, 0.2, 0.12, { to: 1600, q: 4, at: 0.1 }), N('highpass', 4200, 0.1, 0.08, { at: 0.06 }), T('triangle', 280, 0.05, 0.1)],
  release: [T('sine', 420, 0.22, 0.45, { to: 280, attack: 0.05 }), T('triangle', 280, 0.12, 0.42, { to: 180, at: 0.04, attack: 0.05 }), N('lowpass', 900, 0.16, 0.42, { to: 420, attack: 0.08 }), T('sine', 660, 0.06, 0.3, { to: 440, at: 0.1 })],
  tinkle: [T('sine', 3200, 0.16, 0.22, { attack: 0.001 }), T('sine', 4200, 0.12, 0.2, { at: 0.07 }), T('sine', 5200, 0.09, 0.2, { at: 0.14 }), N('highpass', 6000, 0.08, 0.08, { at: 0.02 })],
  recede: [N('bandpass', 1800, 0.3, 0.58, { to: 450, q: 1.5, attack: 0.05 }), T('sine', 220, 0.16, 0.5, { to: 110, attack: 0.04 }), T('triangle', 440, 0.08, 0.36, { to: 220, at: 0.16 })],
  latch: [T('square', 900, 0.18, 0.04, { attack: 0.001 }), N('highpass', 3200, 0.4, 0.05, { attack: 0.001 }), T('sine', 1400, 0.14, 0.06, { at: 0.02 }), N('bandpass', 1800, 0.2, 0.04, { at: 0.12, q: 4 }), T('square', 600, 0.14, 0.05, { at: 0.12 })],
  slosh: [N('lowpass', 520, 0.3, 0.5, { to: 200, q: 2, attack: 0.06 }), T('sine', 170, 0.26, 0.26, { to: 95, attack: 0.02 }), T('sine', 150, 0.16, 0.24, { to: 85, at: 0.18, attack: 0.02 }), N('bandpass', 900, 0.12, 0.2, { to: 500, q: 1.5, at: 0.12 })],
  trickle: [N('bandpass', 2400, 0.22, 0.38, { to: 1500, q: 3, attack: 0.04 }), T('sine', 700, 0.12, 0.08, { to: 980, at: 0.02 }), T('sine', 820, 0.1, 0.08, { to: 1120, at: 0.12 }), T('sine', 960, 0.08, 0.08, { to: 1280, at: 0.22 }), N('bandpass', 3200, 0.1, 0.12, { at: 0.3, q: 4 })],
  ...MOVE_RECIPES,
}

type Ctor = new () => AudioContext
let ctx: AudioContext | null = null, noise: AudioBuffer | null = null
const live = new Set<AudioScheduledSourceNode>()
/** The one audio context, made on first use. Null when there is none yet, or it is suspended: a sound is then left out, never waited for. */
function context(): AudioContext | null {
  try {
    const g = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor }
    if (!ctx) { const C = g.AudioContext ?? g.webkitAudioContext; if (!C) return null; ctx = new C() }
    if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); return null }
    return ctx
  } catch { return null }
}
function noiseOf(c: AudioContext): AudioBuffer {
  if (!noise) { noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  return noise
}
/** Starts one voice at `t0`, and forgets it when it is over. */
function voice(c: AudioContext, v: Voice, t0: number, volume: number) {
  const start = t0 + (v.at ?? 0), attack = v.attack ?? 0.005, end = start + attack + v.decay, out = c.createGain()
  out.gain.setValueAtTime(0, start); out.gain.linearRampToValueAtTime(v.gain * volume, start + attack); out.gain.exponentialRampToValueAtTime(0.0001, end)
  const src: AudioScheduledSourceNode = v.wave === 'noise' ? Object.assign(c.createBufferSource(), { buffer: noiseOf(c), loop: true }) : Object.assign(c.createOscillator(), { type: v.wave })
  let node: AudioNode = src
  if (v.filter || v.wave === 'noise') {
    const f = c.createBiquadFilter(); f.type = v.filter ?? 'lowpass'; f.Q.value = v.q ?? 1; f.frequency.setValueAtTime(v.from, start)
    if (v.to) f.frequency.exponentialRampToValueAtTime(v.to, end)
    src.connect(f); node = f
  } else if (src instanceof OscillatorNode) {
    src.frequency.setValueAtTime(v.from, start); if (v.to) src.frequency.exponentialRampToValueAtTime(v.to, end)
  }
  node.connect(out).connect(c.destination)
  src.start(start); src.stop(end + 0.02); live.add(src); src.onended = () => { live.delete(src) }
}
/** Plays a sound, once, at the volume of the options. Silent when the volume is 0, the page is hidden, or there is no audio. Never throws. */
export function play(name: SoundName): void {
  try {
    if (!options.volume || (typeof document !== 'undefined' && document.hidden)) return
    const c = context(), recipe = RECIPES[name]
    if (!c || !recipe) return
    for (const v of recipe) voice(c, v, c.currentTime, options.volume)
  } catch { /* Without sound, the animation still goes on. */ }
}
/** Ends every sound that is playing now. */
export function stopAll(): void {
  for (const s of live) { try { s.stop() } catch { /* already done */ } }
  live.clear()
}
