import type { DeepPartial, EmitterSpec, HexColor } from './authoring.ts'
import { clone, deepFreeze, vary } from './authoring.ts'
import { LUNGE, type LungeTiming } from './moves.ts'
import type { SharedDefaults, SoundName } from './types.ts'

/** Every preset may override the shared defaults it uses. */
export interface WithShared { readonly shared?: DeepPartial<SharedDefaults> }
export interface Fade { readonly startMs: number; readonly durationMs: number; /** When set, fades as `(1 - t / spanMs) * gain` from `startMs` on. */ readonly gain?: number }
export interface Opacity { readonly from: number; readonly to: number }
export interface SoundAt { readonly sound: SoundName; readonly atMs: number }

/** Poison Powder, and any other mist: puff, drifting cloud and fade. Optional glitter sparkles around the cloud's path. */
export interface GlitterSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface MistPreset extends WithShared {
  readonly puff: EmitterSpec
  readonly cloud: { readonly color: HexColor; readonly travelMs: number; readonly bobRate: number; readonly growMs: number; readonly rate?: number }
  readonly fade: Fade
  readonly sounds: { readonly launch: SoundName; readonly contact: SoundName }
  readonly glitter?: GlitterSetting
}

/** Tackle and Ram: one charge with approach, wind-up, strike, bounce and return. */
export interface ChargePreset extends WithShared {
  readonly move: { readonly lift: number; readonly timing: LungeTiming }
  readonly launch: { readonly sound: SoundName }
  readonly hit: {
    readonly sound: SoundName
    readonly look: EmitterSpec
    readonly push: number
    readonly recoil: { readonly amount: number; readonly durationMs: number }
    readonly ring: { readonly color: HexColor; readonly durationMs: number; readonly r0: number; readonly r1: number }
  }
  readonly miss: { readonly sound: SoundName; readonly atMs: number }
}

export interface ArcSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly closeMs: number; readonly spread: number; readonly height: number; readonly size: number; readonly fade: Fade }
export interface GnawPreset extends WithShared {
  readonly arcs: readonly ArcSetting[]
  readonly contact: { readonly atMs: number; readonly sound: SoundName; readonly conditionsAtMs: number }
}

export interface LeafSweepSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly travelW: number; readonly height: number; readonly bob: number; readonly size: number; readonly spacing: number; readonly spinRate: number; readonly fade: Fade }
export interface SpiralSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly phase?: number; readonly fade?: Fade; readonly opacity?: Opacity; readonly opacityPeak?: number; readonly opacityRate?: number }
export interface GustPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt; readonly contact: SoundAt }
  readonly leaves: readonly LeafSweepSetting[]
  readonly spiral: SpiralSetting
}

export interface PanicPieceSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly swirl: number; readonly height: number; readonly bob: number; readonly size0: number; readonly sizeShrink: number; readonly opacity: Opacity }
export interface PanicPreset extends WithShared {
  readonly puff: EmitterSpec
  readonly burst: { readonly atMs: number; readonly sound: SoundName; readonly lift: number }
  readonly cloud: { readonly color: HexColor; readonly spanMs: number; readonly rate: number; readonly pulseRate: number; readonly size0: number; readonly pulseAmount: number; readonly height: number; readonly opacity: Opacity }
  readonly pieces: readonly PanicPieceSetting[]
  readonly contact: { readonly atMs: number; readonly conditionsAtMs: number; readonly sound: SoundName }
}

export interface BladeSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly acrossW: number; readonly depthW: number; readonly height: number; readonly yawForward: number; readonly yawSide: number; readonly fadeInMs: number; readonly fadeOutMs: number }
export interface CuttingPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt; readonly contact: SoundAt }
  readonly blades: readonly BladeSetting[]
}

export interface DizzySpiralSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly phase: number; readonly fade: Fade }
export interface DizzyingPreset extends WithShared {
  readonly sounds: readonly SoundAt[]
  readonly spirals: readonly DizzySpiralSetting[]
  readonly contact: { readonly atMs: number; readonly sound?: SoundName; readonly conditionsSpanMs: number }
}

export interface BlastLeafSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly swirl: number; readonly spinRate: number; readonly fade: Fade }
export interface BlastingPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt; readonly contact: SoundAt }
  readonly ring: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly fade: Fade }
  readonly leaves: readonly BlastLeafSetting[]
}

export interface CardbackSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly arcHeight: number }
export interface RadarPreset extends WithShared {
  readonly launch: SoundAt
  readonly ring: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number }
  readonly cards: CardbackSetting & { readonly per?: readonly DeepPartial<CardbackSetting>[] }
}

export interface FlopPreset extends WithShared {
  readonly hop: { readonly spanMs: number; readonly rate: number; readonly height: number; readonly turns: number }
  readonly rebound: { readonly durationMs: number; readonly rate: number; readonly height: number }
  readonly contact: { readonly sound: SoundName; readonly look: EmitterSpec }
}

export interface AssassinPreset extends WithShared {
  readonly launch: SoundAt
  readonly trail: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly sideFactor: number; readonly sideBase: number; readonly arcHeight: number; readonly lead: number; readonly fade: Fade }
  readonly contact: { readonly sound: SoundName }
}

export interface MiracleBurstSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly spread: number; readonly height: number; readonly spinRate: number; readonly opacity: Opacity }
export interface MiraclePreset extends WithShared {
  readonly bursts: readonly MiracleBurstSetting[]
  readonly contact: { readonly atMs: number; readonly sound: SoundName }
  readonly glow: { readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly opacity: Opacity; readonly height: number }
}

export interface SitSpiralSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly offsetW: number; readonly height: number; readonly spinRate: number; readonly fade: Fade }
export interface GustSitPreset extends WithShared {
  readonly spirals: readonly SitSpiralSetting[]
  readonly beats: { readonly sound: SoundName; readonly atMs: readonly number[] }
  readonly contact: { readonly atMs: number; readonly sound: SoundName }
}

/** Abilities, Trainers and Stadiums. */
export interface GlowSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly opacity: Opacity; readonly opacityPeak?: number; readonly opacityRate?: number }
export interface LeafCurlLeafSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly radius0: number; readonly radiusShrink: number; readonly height: number; readonly rise: number; readonly size0: number; readonly sizeShrink: number; readonly orbitSpin: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface LeafCurlPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly glow: GlowSetting
  readonly leaves: readonly LeafCurlLeafSetting[]
}

export interface ShellArcSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly openFromMs: number; readonly openDurationMs: number; readonly size: number; readonly height: number; readonly rise: number; readonly depth: number; readonly turn: number; readonly opacity: Opacity }
export interface ShellSplitPreset extends WithShared {
  readonly sounds: { readonly burst: SoundAt }
  readonly glow: GlowSetting
  readonly arcs: readonly ShellArcSetting[]
}

export interface TricoloredTrailSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly length: number; readonly startOffset: number; readonly growMs: number; readonly height: number; readonly fade: Fade }
export interface TricoloredPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly trails: readonly TricoloredTrailSetting[]
  readonly conditions: { readonly atMs: number; readonly spanMs: number }
}

export interface KogaPreset extends WithShared {
  readonly puff: EmitterSpec
  readonly gather: GlowSetting
  readonly dart: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number }
  readonly trail: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly maxTrail: number; readonly headSpanMs: number; readonly minLength: number; readonly height: number; readonly fade: Fade }
  readonly launch: SoundAt
  readonly contact: { readonly atMs: number; readonly sound: SoundName; readonly conditionsAtMs: number; readonly conditionsSpanMs: number }
}

export interface BeatSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly gapMs: number; readonly spanMs: number; readonly rate: number; readonly arcHeight: number; readonly tap?: SoundName; readonly per?: readonly DeepPartial<{ color: HexColor; rim: HexColor; fromMs: number; spanMs: number; rate: number; arcHeight: number; tap: SoundName }>[] }
export interface ProfessorPreset extends WithShared {
  readonly launch: SoundAt
  readonly sweep: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly lift: number; readonly turn: number; readonly size: number; readonly opacity: Opacity }
  readonly beats: BeatSetting
}

export interface HopSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly height: number }
export interface HoppingPreset extends WithShared {
  readonly tap: SoundName
  readonly hops: readonly HopSetting[]
}

export interface JanineCardSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly away: boolean; readonly radius: number; readonly growMs: number; readonly awayRadius: number; readonly awayFade: Fade; readonly turn: number; readonly spread: number; readonly liftStep: number; readonly size: number; readonly opacity: number }
export interface JaninePreset extends WithShared {
  readonly sounds: readonly SoundAt[]
  readonly cards: readonly JanineCardSetting[]
  readonly angleStart: number
  readonly angleStep: number
}

export interface NetBallPreset extends WithShared {
  readonly sound: SoundAt
  readonly net: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly sizeEnd: number; readonly sizeOpen: number; readonly closeRate: number; readonly height: number; readonly lift: number; readonly spinRate: number; readonly fadeInMs: number; readonly fadeOut: Fade }
}

export interface IncensePreset extends WithShared {
  readonly launch: SoundAt
  readonly clouds: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly swirlX: number; readonly swirlZ: number; readonly swirlRate: number; readonly height: number; readonly rise: number; readonly size0: number; readonly sizeGrow: number; readonly opacityPeak: number; readonly opacityRate: number }[]
}

export interface BugCatchingPreset extends WithShared {
  readonly sound: SoundAt
  readonly net: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly offsetW: number; readonly travelW: number; readonly height: number; readonly size: number; readonly fade: Fade }
  readonly leaves: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly radius: number; readonly orbit: number; readonly orbitRate: number; readonly height: number; readonly bob: number; readonly bobRate: number; readonly size: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }[]
  readonly sparkle: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number; readonly per?: readonly DeepPartial<{ color: HexColor; fromMs: number; spanMs: number; rate: number; size0: number; sizeGrow: number; height: number; spinRate: number; opacityPeak: number; opacityRate: number }>[] }
}

export interface SwitchTrailSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly bendHeight: number; readonly sideOffset: number; readonly lead: number; readonly fade: Fade }
export interface SwitchPreset extends WithShared {
  readonly launch: SoundAt
  readonly trails: readonly SwitchTrailSetting[]
}

export interface RodPreset extends WithShared {
  readonly empty: SoundAt
  readonly trail: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly minSize: number; readonly widthBase: number; readonly widthGrow: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly beats: BeatSetting
}

export interface TurffieldPreset extends WithShared {
  readonly launch: SoundAt
  readonly rings: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly rGrow: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }[]
  readonly leaves: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly height: number; readonly swayX: number; readonly driftZ: number; readonly swirlRate: number; readonly size: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }[]
}

export type Preset = MistPreset | ChargePreset | GnawPreset | GustPreset | PanicPreset | CuttingPreset | DizzyingPreset | BlastingPreset | RadarPreset | FlopPreset | AssassinPreset | MiraclePreset | GustSitPreset | LeafCurlPreset | ShellSplitPreset | TricoloredPreset | KogaPreset | ProfessorPreset | HoppingPreset | JaninePreset | NetBallPreset | IncensePreset | BugCatchingPreset | SwitchPreset | RodPreset | TurffieldPreset

const each = <T>(n: number, make: (i: number) => T): readonly T[] => Array.from({ length: n }, (_, i) => make(i))

// ---- Attack presets, matching the current defaults.
export const MIST_POISON: MistPreset = {
  puff: { young: '#8d5cd6', old: '#4b2f7a', rate: 1 },
  cloud: { color: '#9d6ad8', travelMs: 800, bobRate: 1, growMs: 500 },
  fade: { startMs: 600, durationMs: 400 },
  sounds: { launch: 'hiss', contact: 'tick' },
}

export const CHARGE_TACKLE: ChargePreset = {
  move: { lift: 0.3, timing: clone(LUNGE) },
  launch: { sound: 'whoosh' },
  hit: { sound: 'thump', look: { young: '#d8c39a', old: '#8a7756', rate: 1 }, push: 1, recoil: { amount: 0.12, durationMs: 350 }, ring: { color: '#d8c39a', durationMs: 500, r0: 0.2, r1: 0.9 } },
  miss: { sound: 'swish', atMs: 600 },
}
export const CHARGE_RAM: ChargePreset = { ...clone(CHARGE_TACKLE), move: { lift: 0.4, timing: clone(LUNGE) }, hit: { ...clone(CHARGE_TACKLE.hit), sound: 'knock' } }
/** Psyduck's Ram: Cute Bugs Ram with a short wind-up, a pale spray and a rubbery knock. */
const SHORT_LUNGE: LungeTiming = {
  approach: { settleMs: 180, holdMs: 80 },
  windUp: { durationMs: 60, pull: 0.08 },
  strike: { durationMs: 120 },
  bounce: { durationMs: 130, amount: 0.1 },
  ret: { durationMs: 360 },
  miss: { farMs: 780, liftEndMs: 880, returnStartMs: 960, endMs: 1060 },
}
export const RAM_PSYDUCK: ChargePreset = vary(CHARGE_RAM, {
  move: { lift: 0.35, timing: SHORT_LUNGE },
  hit: {
    sound: 'rubber',
    look: { young: '#e9f7ff', old: '#9cc7dd', rate: 2, n: 8, over: 0.22, life: [0.45, 0.8], size: [0.2, 0.34], up: [0.12, 0.32], out: 0.35 },
    push: 0.9,
    recoil: { amount: 0.1, durationMs: 300 },
    ring: { color: '#cdeeff', durationMs: 450, r0: 0.2, r1: 0.85 },
  },
  miss: { sound: 'swish', atMs: 520 },
})

export const GNAW: GnawPreset = {
  arcs: each(2, () => ({ color: '#f4f1e6', fromMs: 0, spanMs: 620, rate: 1, closeMs: 387.5, spread: 0.45, height: 0.1, size: 0.22, fade: { startMs: 372, durationMs: 248 } })),
  contact: { atMs: 380, sound: 'crunch', conditionsAtMs: 480 },
}

export const GUST_FST: GustPreset = {
  sounds: { launch: { sound: 'flutter', atMs: 0 }, contact: { sound: 'tick', atMs: 600 } },
  leaves: each(6, i => { const fromMs = i * 40, spanMs = 720 - fromMs; return { color: '#f2e6b8', fromMs, spanMs, rate: 1, travelW: 2.4, height: 0.12, bob: 0.04, size: 0.11, spacing: 0.14, spinRate: 1, fade: { startMs: 0.8 * spanMs, durationMs: 0.2 * spanMs } } }),
  spiral: { color: '#fbeec6', fromMs: 0, spanMs: 700, rate: 1, size0: 0.45, sizeGrow: 0.1, height: 0.1, spinRate: 1, fade: { startMs: 0, durationMs: 700 } },
}

export const PANIC_POISON: PanicPreset = {
  puff: { young: '#8d5cd6', old: '#4b2f7a', rate: 1 },
  burst: { atMs: 420, sound: 'pop', lift: 0.1 },
  cloud: { color: '#8e5cc7', spanMs: 420, rate: 1, pulseRate: 1, size0: 0.5, pulseAmount: 0.2, height: 0.1, opacity: { from: 0, to: 1 } },
  pieces: each(3, () => ({ color: '#8e5cc7', fromMs: 420, spanMs: 500, rate: 1, swirl: 0.1, height: 0.12, bob: 0.1, size0: 0.28, sizeShrink: 0.4, opacity: { from: 1, to: 0.4 } })),
  contact: { atMs: 800, conditionsAtMs: 650, sound: 'tick' },
}

export const CUTTING_WIND: CuttingPreset = {
  sounds: { launch: { sound: 'whistle', atMs: 0 }, contact: { sound: 'tick', atMs: 300 } },
  blades: each(2, i => { const fromMs = i * 60, spanMs = 520 - fromMs; return { color: '#e8f4ff', fromMs, spanMs, rate: 1, size: 0.7, acrossW: 1.1, depthW: 0.7, height: 0.12, yawForward: 2.2, yawSide: 1.4, fadeInMs: 0.1 * spanMs, fadeOutMs: 0.9 * spanMs } }),
}

export const DIZZYING_POISON: DizzyingPreset = {
  sounds: [{ sound: 'bubble', atMs: 100 }, { sound: 'bubble', atMs: 420 }],
  spirals: each(2, i => { const fromMs = i * 60, spanMs = 920 - fromMs; return { color: '#a463ff', fromMs, spanMs, rate: 1, size0: 0.42, sizeGrow: -0.08, height: 0.1, spinRate: 1, phase: i * Math.PI, fade: { startMs: 0.8 * spanMs, durationMs: 0.2 * spanMs } } }),
  contact: { atMs: 300, conditionsSpanMs: 800 },
}

export const BLASTING_WIND: BlastingPreset = {
  sounds: { launch: { sound: 'gale', atMs: 0 }, contact: { sound: 'tick', atMs: 500 } },
  ring: { color: '#dff5ff', fromMs: 0, spanMs: 700, rate: 1, r0: 0.2, r1: 2.4, height: 0.05, fade: { startMs: 0, durationMs: 700 } },
  leaves: each(8, i => { const fromMs = 120 + i * 30, spanMs = 1100 - fromMs; return { color: '#b8e88a', fromMs, spanMs, rate: 1, size: 0.12, height: 0.12, swirl: 0.4, spinRate: 1, fade: { startMs: 0.7 * spanMs, durationMs: 0.3 * spanMs, gain: 3.3 } } }),
}

export const RADAR_EYES: RadarPreset = {
  launch: { sound: 'ping', atMs: 0 },
  ring: { color: '#9fdcff', fromMs: 0, spanMs: 800, rate: 1, r0: 0.3, r1: 1.7, height: 0.05 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 600, spanMs: 600, rate: 1, arcHeight: 0.3 },
}

export const FLOP: FlopPreset = {
  hop: { spanMs: 500, rate: 1, height: 0.6, turns: 1 },
  rebound: { durationMs: 300, rate: 1, height: 0.12 },
  contact: { sound: 'slap', look: { young: '#fff4c8', old: '#c9a2ff', rate: 1 } },
}

export const ASSASSIN_FLIGHT: AssassinPreset = {
  launch: { sound: 'zip', atMs: 0 },
  trail: { color: '#c7f7ff', fromMs: 0, spanMs: 600, rate: 1, size: 0.45, height: 0.12, sideFactor: 0.5, sideBase: 0.8, arcHeight: 0.6, lead: 0.04, fade: { startMs: 540, durationMs: 60 } },
  contact: { sound: 'tick' },
}

const MIRACLE_COLORS = ['#ff8fd8', '#ffe27a', '#8ff0ff', '#b89cff', '#9dff9d']
export const MIRACLE_POWDER: MiraclePreset = {
  bursts: each(5, i => ({ color: MIRACLE_COLORS[i] as HexColor, fromMs: 120 + i * 30, spanMs: 700 - (120 + i * 30), rate: 1, size0: 0.14, sizeGrow: 0.1, spread: 0.35, height: 0.12, spinRate: 1, opacity: { from: 1, to: 0 } })),
  contact: { atMs: 300, sound: 'chime' },
  glow: { spanMs: 900, rate: 1, size0: 0.55, sizeGrow: 0.1, opacity: { from: 0.6, to: 0 }, height: 0.03 },
}

export const GUST_SIT: GustSitPreset = {
  spirals: each(2, () => ({ color: '#e2f4ff', fromMs: 0, spanMs: 520, rate: 1, size0: 0.26, sizeGrow: 0.1, offsetW: 0.9, height: 0.12, spinRate: 1, fade: { startMs: 468, durationMs: 52 } })),
  beats: { sound: 'airbeat', atMs: [240, 400] },
  contact: { atMs: 500, sound: 'tick' },
}

// ---- Ability, Trainer and Stadium presets.
export const ADAPTIVE_LEAF_CURL: LeafCurlPreset = {
  sounds: { launch: { sound: 'shimmer', atMs: 0 } },
  glow: { color: '#9be37a', fromMs: 0, spanMs: 1000, rate: 1, size0: 0.5, sizeGrow: 0.5, height: 0.03, opacity: { from: 0, to: 0 }, opacityPeak: 1, opacityRate: 1 },
  leaves: each(6, i => ({ color: '#8fe36a', fromMs: i * 60, spanMs: 1100 - i * 60, rate: 1, radius0: 0.5, radiusShrink: 0.5, height: 0.1, rise: 0.9, size0: 0.12, sizeShrink: 0.3, orbitSpin: 3, spinRate: 4, opacityPeak: 1, opacityRate: 1.2 })),
}

export const ADAPTIVE_SHELL_SPLIT: ShellSplitPreset = {
  sounds: { burst: { sound: 'pop', atMs: 300 } },
  glow: { color: '#cfe9ff', fromMs: 250, spanMs: 750, rate: 1, size0: 0.4, sizeGrow: 0.8, height: 0.04, opacity: { from: 0, to: 0 }, opacityPeak: 1, opacityRate: 1 },
  arcs: each(2, () => ({ color: '#f4fbff', fromMs: 0, spanMs: 900, rate: 1, openFromMs: 300, openDurationMs: 400, size: 0.55, height: 0.1, rise: 0.2, depth: 0.6, turn: 0.4, opacity: { from: 1, to: 0.3 } })),
}

export const TRICOLORED_SCALES: TricoloredPreset = {
  sounds: { launch: { sound: 'rattle', atMs: 0 } },
  trails: each(3, i => ({ color: ['#ff5f6d', '#ffd166', '#6bd8ff'][i] as HexColor, fromMs: 80, spanMs: 820, rate: 1, length: 0.6, startOffset: 0.2, growMs: 410, height: 0.12, fade: { startMs: 410, durationMs: 410 } })),
  conditions: { atMs: 380, spanMs: 700 },
}

export const KOGA_TRAP: KogaPreset = {
  puff: { young: '#8d5cd6', old: '#4b2f7a', rate: 1 },
  gather: { color: '#a45cff', fromMs: 0, spanMs: 250, rate: 1, size0: 0.04, sizeGrow: 0.08, height: 0.22, opacity: { from: 0, to: 1 } },
  dart: { color: '#b77bff', fromMs: 250, spanMs: 250, rate: 1, size: 0.28, height: 0 },
  trail: { color: '#8a4bd6', fromMs: 250, spanMs: 400, rate: 1, maxTrail: 0.4, headSpanMs: 250, minLength: 0.01, height: 0, fade: { startMs: 250, durationMs: 150 } },
  launch: { sound: 'dart', atMs: 250 },
  contact: { atMs: 500, sound: 'tick', conditionsAtMs: 650, conditionsSpanMs: 550 },
}

export const PROFESSOR_RESEARCH: ProfessorPreset = {
  launch: { sound: 'paper', atMs: 0 },
  sweep: { color: '#f7f2e4', fromMs: 0, spanMs: 520, rate: 1, lift: 0.25, turn: Math.PI * 0.5, size: 0.7, opacity: { from: 1, to: 0.5 } },
  beats: { color: '#5b2333', rim: '#9a5566', fromMs: 560, gapMs: 130, spanMs: 260, rate: 1, arcHeight: 0.18, tap: 'tap' },
}

export const HOPPING: HoppingPreset = {
  tap: 'tap',
  hops: each(3, i => ({ color: '#5b2333', rim: '#9a5566', fromMs: 60 + i * 150, spanMs: 350, rate: 1, height: 0.35 })),
}

export const JANINE: JaninePreset = {
  sounds: [{ sound: 'whisper', atMs: 0 }, { sound: 'whisper', atMs: 550 }],
  cards: each(4, i => ({ color: '#1f1420', rim: '#9a5566', fromMs: 0, spanMs: 1000, rate: 1, away: i % 2 === 1, radius: 0.9, growMs: 500, awayRadius: 1.1, awayFade: { startMs: 600, durationMs: 400 }, turn: 0.4, spread: 0.9, liftStep: 0.02, size: 1, opacity: 0.8 })),
  angleStart: -0.9,
  angleStep: 0.6,
}

export const NET_BALL: NetBallPreset = {
  sound: { sound: 'click', atMs: 400 },
  net: { color: '#5fe07a', fromMs: 0, spanMs: 600, rate: 1, sizeEnd: 0.6, sizeOpen: 0.5, closeRate: 1.6, height: 0.3, lift: 0.02, spinRate: 1, fadeInMs: 100, fadeOut: { startMs: 480, durationMs: 120 } },
}

export const EVOLUTION_INCENSE: IncensePreset = {
  launch: { sound: 'plume', atMs: 0 },
  clouds: each(5, i => ({ color: '#d6f2e0', fromMs: i * 90, spanMs: 1150 - i * 90, rate: 1, swirlX: 0.18, swirlZ: 0.12, swirlRate: 6, height: 0.15, rise: 1.2, size0: 0.25, sizeGrow: 0.3, opacityPeak: 0.7, opacityRate: 1 })),
}

export const BUG_CATCHING_SET: BugCatchingPreset = {
  sound: { sound: 'rustle', atMs: 200 },
  net: { color: '#c9b46a', fromMs: 0, spanMs: 650, rate: 1, offsetW: 0.7, travelW: 1.4, height: 0.14, size: 0.6, fade: { startMs: 487.5, durationMs: 162.5 } },
  leaves: each(8, i => ({ color: '#9fd46a', fromMs: 200 + i * 60, spanMs: 1000 - (200 + i * 60), rate: 1, radius: 0.5, orbit: i * 2.4, orbitRate: 4, height: 0.3, bob: 0.2, bobRate: 5, size: 0.1, spinRate: 6, opacityPeak: 1, opacityRate: 1 })),
  sparkle: { color: '#fffbe0', fromMs: 950, spanMs: 350, rate: 1, size0: 0.3, sizeGrow: 0.2, height: 0.08, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
}

export const SWITCH: SwitchPreset = {
  launch: { sound: 'slide', atMs: 0 },
  trails: each(2, () => ({ color: '#9fd8ff', fromMs: 0, spanMs: 700, rate: 1, size: 0.5, height: 0.14, bendHeight: 0.6, sideOffset: 0.25, lead: 0.04, fade: { startMs: 630, durationMs: 70 } })),
}

export const ORDINARY_ROD: RodPreset = {
  empty: { sound: 'ratchet', atMs: 0 },
  trail: { color: '#e8e0c8', fromMs: 0, spanMs: 1000, rate: 1, minSize: 0.01, widthBase: 0.4, widthGrow: 0.6, height: 0.1, opacityPeak: 1, opacityRate: 1 },
  beats: { color: '#5b2333', rim: '#9a5566', fromMs: 0, gapMs: 130, spanMs: 320, rate: 1, arcHeight: 0.18, tap: 'ratchet' },
}

export const TURFFIELD: TurffieldPreset = {
  launch: { sound: 'breeze', atMs: 0 },
  rings: each(3, i => ({ color: '#8ee06a', fromMs: i * 180, spanMs: 1000, rate: 1, r0: 0.3, rGrow: 2.6, height: 0.05, opacityPeak: 0.8, opacityRate: 1 })),
  leaves: each(6, i => ({ color: '#7ccd5c', fromMs: 200 + i * 70, spanMs: 1300 - (200 + i * 70), rate: 1, height: 0.12, swayX: 0.2, driftZ: 0.2, swirlRate: 8, size: 0.12, spinRate: 7, opacityPeak: 1, opacityRate: 1 })),
}

/** Tinkatink's Fairy Wind: the lab's fast pink mist, glitter around the contact and a breathy trill. */
export const FAIRY_WIND: MistPreset = varyMist(MIST_POISON, {
  puff: { young: '#ffd4ef', old: '#dc629e', rate: 2 },
  cloud: { color: '#ff93d2', travelMs: 400, bobRate: 2, growMs: 250 },
  fade: { startMs: 300, durationMs: 200 },
  sounds: { launch: 'hiss', contact: 'trill' },
  glitter: { color: '#ffe9f7', fromMs: 150, spanMs: 600, rate: 1, count: 5, size0: 0.08, sizeGrow: 0.06, height: 0.12, spread: 0.32, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
})

export const PRESETS = deepFreeze({
  'RCL_001/Gnaw': GNAW,
  'RCL_002/Ram': CHARGE_RAM,
  'FST_003/Gust': GUST_FST,
  'RCL_003/Panic Poison': PANIC_POISON,
  'RCL_003/Cutting Wind': CUTTING_WIND,
  'DAA_001/Dizzying Poison': DIZZYING_POISON,
  'DAA_001/Blasting Wind': BLASTING_WIND,
  'UNB_009/Radar Eyes': RADAR_EYES,
  'UNB_009/Flop': FLOP,
  'UNB_011/Assassin Flight': ASSASSIN_FLIGHT,
  'UNB_011/Poison Powder': MIST_POISON,
  'SIT_002/Miracle Powder': MIRACLE_POWDER,
  'SIT_002/Gust': GUST_SIT,
  'RCL_001/Adaptive Evolution': ADAPTIVE_LEAF_CURL,
  'RCL_002/Adaptive Evolution': ADAPTIVE_SHELL_SPLIT,
  'FST_003/Tricolored Scales': TRICOLORED_SCALES,
  'UNB_177': KOGA_TRAP,
  'SSH_178': PROFESSOR_RESEARCH,
  'SSH_165': HOPPING,
  'UNB_176': JANINE,
  'LOT_187': NET_BALL,
  'SSH_163': EVOLUTION_INCENSE,
  'TWM_143': BUG_CATCHING_SET,
  'SSH_183': SWITCH,
  'SSH_171': ORDINARY_ROD,
  'RCL_170': TURFFIELD,
  Tackle: CHARGE_TACKLE,
  'PAL_101/Fairy Wind': FAIRY_WIND,
  'ASR_028/Ram': RAM_PSYDUCK,
} as const)

export type PresetKey = keyof typeof PRESETS

/** Per-part merge of one preset over another, preserving omitted fields and producing fresh nested data. */
export function varyMist(base: MistPreset, overrides: DeepPartial<MistPreset>): MistPreset {
  return vary(base, overrides, 'mist')
}

/** The lab's Fairy Dust example: same path as Poison Powder, with a faster, lighter mist and no automatic outcome. */
export const FAIRY_MIST_EXAMPLE: MistPreset = varyMist(MIST_POISON, {
  puff: { young: '#ffd4ef', old: '#dc629e', rate: 2 },
  cloud: { color: '#ff93d2', travelMs: 400, bobRate: 2, growMs: 250 },
  fade: { startMs: 300, durationMs: 200 },
})
