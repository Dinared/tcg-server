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

/** A self-damage mark on the attacker, drawn only when the source card was hit. */
export interface SelfSetting { readonly atMs: number; readonly sound: SoundName; readonly ring: { readonly color: HexColor; readonly durationMs: number; readonly r0: number; readonly r1: number; readonly height: number }; readonly scale: { readonly base: number; readonly perDamage: number; readonly cap: number } }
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
  readonly self?: SelfSetting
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

export interface SparkleSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }

/** Card lift and reel: card backs from a pile to the hand, with an optional paper flick, metallic glint or reel line. */
export interface CardLiftPreset extends WithShared {
  readonly launch: SoundAt
  readonly flick?: SparkleSetting
  readonly glint?: SparkleSetting
  readonly reel?: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly width: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
  readonly sparkle?: SparkleSetting
}

/** Scan and search: a scanning arc or ring over the source pile, then card backs hop to the hand. */
export interface ScanSearchPreset extends WithShared {
  readonly launch?: SoundAt
  readonly scan?: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number; readonly arcW: number }
  readonly ring?: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
  readonly sparkle?: SparkleSetting
}

export interface ContactSetting { readonly atMs: number; readonly sound: SoundName; readonly conditionsAtMs?: number; readonly conditionsSpanMs?: number }
export interface ImpactRingSetting { readonly color: HexColor; readonly atMs: number; readonly durationMs: number; readonly r0: number; readonly r1: number; readonly height: number }
export interface ChipSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly fall: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number; readonly count: number }

/** Hammer swing: a hammer head arcs sideways or overhead into the target, with a swing trail, optional sparks, ring and detach chip. */
export interface HammerSwingPreset extends WithShared {
  readonly launch: SoundAt
  readonly head: { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly backW: number; readonly sideStartW: number; readonly sideEndW: number; readonly arcHeight: number; readonly overshootW: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly trail: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly lead: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly sparks?: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly count: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly ring?: ImpactRingSetting
  readonly contact: ContactSetting
  readonly chip?: ChipSetting
}

/** Hammer press: a hammer head drops vertically with optional charge rim, shockwave rings scaled by damage and detach chip. */
export interface HammerPressPreset extends WithShared {
  readonly launch: SoundAt
  readonly charge?: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly head: { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height0: number; readonly height1: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly rings: readonly ImpactRingSetting[]
  readonly scale?: { readonly base: number; readonly perDamage: number; readonly cap: number }
  readonly contact: ContactSetting
  readonly chip?: ChipSetting
}

/** Star shot: one or more stars from the source, optional halos, with either a hit impact or condition-only marks. */
export interface StarShotPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly stars: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly sideW: number; readonly arcHeight: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }[]
  readonly halos?: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly atK: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }[]
  readonly contact: ContactSetting & { readonly impact: boolean }
}

/** Jaws: two tooth arcs close on the target, with an optional detach chip. */
export interface JawsPreset extends WithShared {
  readonly launch: SoundAt
  readonly jaws: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly closeMs: number; readonly spread: number; readonly height: number; readonly size: number; readonly fade: Fade }[]
  readonly contact: ContactSetting
  readonly chip?: ChipSetting
}

/** Dust bump: dust clouds shake around contact and grow with resolved damage above the base. */
export interface DustBumpPreset extends WithShared {
  readonly launch: SoundAt
  readonly clouds: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly radius: number; readonly orbit: number; readonly orbitRate: number; readonly shake: number; readonly shakeRate: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }[]
  readonly contact: ContactSetting
  readonly scale: { readonly baseDamage: number; readonly fullDamage: number; readonly sizeBonus: number; readonly shakeBonus: number }
}

/** Helix jab: a twisting helix curls into a tight jab. */
export interface HelixJabPreset extends WithShared {
  readonly launch: SoundAt
  readonly helixes: readonly { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly phase: number; readonly opacityPeak: number; readonly opacityRate: number }[]
  readonly contact: ContactSetting
}

/** Spin Turn: a spin and whirling slap, with crossing trails only when the swap is confirmed. */
export interface SpinTurnPreset extends WithShared {
  readonly launch: SoundAt
  readonly spin: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly slash: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcW: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly contact: ContactSetting
  readonly switch: { readonly launch: SoundAt; readonly trails: readonly SwitchTrailSetting[] }
}

/** Water jet: one or more jets from source to target, with optional spiralling column, curling wake and spray. */
export interface JetSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcHeight: number; readonly sideStartW: number; readonly sideEndW: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface JetSpiralSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly sideStartW: number; readonly sideEndW: number; readonly spinRate: number; readonly phase: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface WaveSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly travelStart: number; readonly travelEnd: number; readonly sideStartW: number; readonly sideEndW: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface SpraySetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spread: number; readonly rise: number; readonly orbit: number; readonly orbitRate: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface WaterJetPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly jets: readonly JetSetting[]
  readonly spirals?: readonly JetSpiralSetting[]
  readonly wakes?: readonly WaveSetting[]
  readonly spray?: readonly SpraySetting[]
  readonly contact: ContactSetting & { readonly splash?: SoundAt }
  readonly scale?: { readonly base: number; readonly perDamage: number; readonly cap: number }
}

/** Breaking wave: rolling crest props along the source-to-target path, with optional spray. */
export interface WavePreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly waves: readonly WaveSetting[]
  readonly spray?: readonly SpraySetting[]
  readonly contact: ContactSetting & { readonly splash?: SoundAt }
  readonly scale?: { readonly base: number; readonly perDamage: number; readonly cap: number }
}

/** Hydro Tackle: the charge under a bow wave, with a separate self-damage mark on the return. */
export interface HydroTacklePreset extends WithShared {
  readonly move: { readonly lift: number; readonly timing: LungeTiming }
  readonly launch: SoundAt
  readonly wave: WaveSetting
  readonly hit: { readonly sound: SoundName; readonly look: EmitterSpec; readonly push: number; readonly recoil: { readonly amount: number; readonly durationMs: number }; readonly ring: { readonly color: HexColor; readonly durationMs: number; readonly r0: number; readonly r1: number } }
  readonly spray?: readonly SpraySetting[]
  readonly self: { readonly atMs: number; readonly sound: SoundName; readonly ring: { readonly color: HexColor; readonly durationMs: number; readonly r0: number; readonly r1: number; readonly height: number }; readonly scale: { readonly base: number; readonly perDamage: number; readonly cap: number } }
  readonly miss: { readonly sound: SoundName; readonly atMs: number }
}

/** Spacing Out: a bubble floats above the user, with a healing ring and condition marks only when the outcomes give them. */
export interface SpacingOutPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly bubble: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly rise: number; readonly sway: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly heal: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly conditions: { readonly atMs: number; readonly spanMs: number }
}

/** Ray: a traced beam with optional twisting strands, contact shards and a tint glow driven by the applied condition. */
export interface RaySetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly width: number; readonly minLength: number; readonly height: number; readonly growMs: number; readonly fade: Fade }
export interface StrandSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly sideW: number; readonly spinRate: number; readonly phase: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RayShardSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spread: number; readonly orbit: number; readonly orbitRate: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RayTintSetting { readonly delayMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RayPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly rays: readonly RaySetting[]
  readonly strands?: readonly StrandSetting[]
  readonly shards?: readonly RayShardSetting[]
  readonly tint?: RayTintSetting
  readonly heal?: RecoveryHealSetting
  readonly contact: ContactSetting
}

/** Recovery effects: optional crescent, sweep or unwind, then healing light and cleared-condition wisps only when they happened. */
export interface RecoveryCrescentSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly fall: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RecoverySweepSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly lift: number; readonly turn: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RecoveryUnwindSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly count: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RecoveryHealSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface RecoveryCureSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly rise: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number; readonly count: number }
export interface RecoveryPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly crescent?: RecoveryCrescentSetting
  readonly sweep?: RecoverySweepSetting
  readonly unwind?: RecoveryUnwindSetting
  readonly heal: RecoveryHealSetting
  readonly cure: RecoveryCureSetting
  readonly conditions: { readonly atMs: number; readonly spanMs: number }
}

/** Attach effects: optional rain at the deck anchor or fountain arcs from the source, drops, pops and landing rings to ordered recipients. */
export interface AttachRainSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly radius: number; readonly height: number; readonly lift: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface AttachArcSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly bendHeight: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface AttachDropSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcHeight: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface AttachLandSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface AttachPopSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly rise: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface AttachPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly rain?: AttachRainSetting
  readonly arcs?: AttachArcSetting
  readonly drops?: AttachDropSetting
  readonly land: AttachLandSetting
  readonly pops?: AttachPopSetting
}

/** Card flows: optional wash, contracting ring or droplets along the ordered flows, then card backs and public-front sparkles. */
export interface CardFlowWashSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly bendHeight: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface CardFlowRingSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface CardFlowDropletsSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcHeight: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number; readonly count: number }
export interface CardFlowPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly wash?: CardFlowWashSetting
  readonly ring?: CardFlowRingSetting
  readonly droplets?: CardFlowDropletsSetting
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
  readonly sparkle?: SparkleSetting
}

/** Gather Materials: sweep the discard cost away, then drum out the draws. */
export interface GatherSweepSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly lift: number; readonly turn: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface GatherPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly sweep: GatherSweepSetting
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
}

/** Fan flow: evolution silhouettes fan out over the pile, then card backs travel and public fronts sparkle. */
export interface FanFlowPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly fan: { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly radius: number; readonly height: number; readonly arcHeight: number; readonly size0: number; readonly sizeGrow: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
  readonly sparkle?: SparkleSetting
}

/** Fog Crystal: violet mist gathers into a faceted prism, then cards travel to the hand. */
export interface PrismCloudSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly startRadius: number; readonly endRadius: number; readonly height: number; readonly rise: number; readonly spinRate: number; readonly size0: number; readonly sizeGrow: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface PrismGatherPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly clouds: readonly PrismCloudSetting[]
  readonly prism: { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
}

/** Irida: a ribbon sweeps around public finds, with card backs and sparkles only for revealed fronts. */
export interface RibbonFlowPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly ribbon: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly radius: number; readonly height: number; readonly size0: number; readonly sizeGrow: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly cards: BeatSetting & { readonly groupGapMs?: number }
  readonly sparkle?: SparkleSetting
}

/** Crispin: split sparks branch toward the hand and the attachment host from the ordered outcomes. */
export interface SplitSparksPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly branch: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly bendHeight: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly sparks: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly size: number; readonly height: number; readonly spread: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
}

/** Buddy-Buddy Poffin: crumbs bounce to newly occupied Bench spots with rings at the destinations. */
export interface BenchBouncePreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly crumbs: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcHeight: number; readonly bounce: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly land: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
}

/** Rare Candy: two bright bands spiral up the evolving stack, with an optional trail from the pile. */
export interface EvolveBandSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly rise: number; readonly spinRate: number; readonly phase: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface EvolvePileSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface EvolveBandsPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly bands: readonly EvolveBandSetting[]
  readonly pile?: EvolvePileSetting
}

/** Stadium to Bench: a sketch trail or stream runs from the Stadium zone anchor to each Bench card, with optional motes. */
export interface StadiumBenchTrailSetting { readonly color: HexColor; readonly rim?: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size: number; readonly height: number; readonly bendHeight: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface StadiumBenchMoteSetting { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spread: number; readonly rise: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
export interface StadiumBenchPreset extends WithShared {
  readonly sounds: { readonly launch: SoundAt }
  readonly trail: StadiumBenchTrailSetting
  readonly motes?: StadiumBenchMoteSetting
  readonly land: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
}

/** A burst of fire petals, a pressure ring and smoke at the target. */
export interface FireBurstPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly launch: SoundAt
  readonly burst: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly size0: number; readonly sizeGrow: number; readonly spread: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly ring: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly smoke?: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly count: number; readonly size0: number; readonly sizeGrow: number; readonly spread: number; readonly height: number; readonly rise: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly contact: ContactSetting
}

/** A sustained flame column from the source to the target, with spray and an optional detach chip. */
export interface FlameJetPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly sounds: { readonly launch: SoundAt }
  readonly jet: { readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcHeight: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly spray?: readonly SpraySetting[]
  readonly contact: ContactSetting
  readonly chip?: ChipSetting
}

/** A weighty downward press of the card onto the target with a ring. */
export interface PressPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly launch: SoundAt
  readonly press: { readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly lift: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly ring: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly contact: ContactSetting
}

/** A short pointed jab from the source to the target with a tip trail. */
export interface JabPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly launch: SoundAt
  readonly stab: { readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly travelW: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly contact: ContactSetting
}

/** A rolling charge with a spinning ring at contact. */
export interface RollPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly move: { readonly lift: number; readonly timing: LungeTiming }
  readonly launch: SoundAt
  readonly spin: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly hit: { readonly sound: SoundName; readonly look: EmitterSpec; readonly push: number; readonly recoil: { readonly amount: number; readonly durationMs: number }; readonly ring: { readonly color: HexColor; readonly durationMs: number; readonly r0: number; readonly r1: number } }
  readonly miss: { readonly sound: SoundName; readonly atMs: number }
}

/** A gathering orb that travels to the target inside a halo, scaling with resolved damage. */
export interface OrbPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly sounds: { readonly launch: SoundAt }
  readonly orb: { readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly arcHeight: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly halo: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly contact: ContactSetting
  readonly scale?: { readonly base: number; readonly perDamage: number; readonly cap: number }
}

/** A status move: a swirl and ring on the defender, or a glow on the source when it only shapes the user. */
export interface StatusPreset extends WithShared {
  readonly color: HexColor
  readonly rim: HexColor
  readonly targeted: boolean
  readonly sounds: { readonly launch: SoundAt }
  readonly swirl: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly spinRate: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly ring: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly r0: number; readonly r1: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly glow: { readonly color: HexColor; readonly fromMs: number; readonly spanMs: number; readonly rate: number; readonly size0: number; readonly sizeGrow: number; readonly height: number; readonly opacityPeak: number; readonly opacityRate: number }
  readonly contact: ContactSetting
}

export type Preset = MistPreset | ChargePreset | GnawPreset | GustPreset | PanicPreset | CuttingPreset | DizzyingPreset | BlastingPreset | RadarPreset | FlopPreset | AssassinPreset | MiraclePreset | GustSitPreset | LeafCurlPreset | ShellSplitPreset | TricoloredPreset | KogaPreset | ProfessorPreset | HoppingPreset | JaninePreset | NetBallPreset | IncensePreset | BugCatchingPreset | SwitchPreset | RodPreset | TurffieldPreset | CardLiftPreset | ScanSearchPreset | HammerSwingPreset | HammerPressPreset | StarShotPreset | JawsPreset | DustBumpPreset | HelixJabPreset | SpinTurnPreset | WaterJetPreset | WavePreset | HydroTacklePreset | SpacingOutPreset | RayPreset | RecoveryPreset | AttachPreset | CardFlowPreset | GatherPreset | FanFlowPreset | PrismGatherPreset | RibbonFlowPreset | SplitSparksPreset | BenchBouncePreset | EvolveBandsPreset | StadiumBenchPreset | FireBurstPreset | FlameJetPreset | PressPreset | JabPreset | RollPreset | OrbPreset | StatusPreset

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

export const COLLECT: CardLiftPreset = {
  launch: { sound: 'flick', atMs: 0 },
  flick: { color: '#f6eed8', fromMs: 0, spanMs: 420, rate: 1, size0: 0.5, sizeGrow: 0.2, height: 0.12, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 180, gapMs: 0, spanMs: 520, rate: 1.4, arcHeight: 0.34, tap: 'paper' },
}

export const SCRAP_PICKUP: CardLiftPreset = {
  launch: { sound: 'clink', atMs: 0 },
  glint: { color: '#d8e2ea', fromMs: 0, spanMs: 360, rate: 1.5, size0: 0.12, sizeGrow: 0.08, height: 0.14, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
  reel: { color: '#cfd6dc', fromMs: 60, spanMs: 520, rate: 1.2, width: 0.06, height: 0.16, opacityPeak: 0.9, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 180, gapMs: 0, spanMs: 520, rate: 1.2, arcHeight: 0.22, tap: 'clink' },
}

export const CORKSCREW_PUNCH: HelixJabPreset = {
  launch: { sound: 'coil', atMs: 0 },
  helixes: [
    { color: '#ff7fb8', fromMs: 0, spanMs: 340, rate: 1, size0: 0.42, sizeGrow: -0.3, height: 0.12, spinRate: 8, phase: 0, opacityPeak: 1, opacityRate: 1 },
    { color: '#ffb3d6', fromMs: 40, spanMs: 340, rate: 1, size0: 0.3, sizeGrow: -0.24, height: 0.18, spinRate: 5, phase: 1.5, opacityPeak: 1, opacityRate: 1 },
  ],
  contact: { atMs: 360, sound: 'snap', conditionsAtMs: 480, conditionsSpanMs: 600 },
}

export const ALLOY_ASWING: HammerSwingPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  head: { color: '#b8c2cc', rim: '#e8eef4', fromMs: 120, spanMs: 420, rate: 1.4, size0: 0.42, sizeGrow: 0.16, height: 0.16, backW: 0.35, sideStartW: -0.38, sideEndW: 0.22, arcHeight: 0.24, overshootW: 0.16, spinRate: 0.4, opacityPeak: 1, opacityRate: 1 },
  trail: { color: '#dfe8f0', fromMs: 120, spanMs: 420, rate: 1.4, size: 1.05, height: 0.14, lead: 0.18, opacityPeak: 0.85, opacityRate: 1 },
  contact: { atMs: 420, sound: 'clang', conditionsAtMs: 520, conditionsSpanMs: 700 },
}

export const PLAY_ROUGH: DustBumpPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  clouds: [
    { color: '#d9c7a8', fromMs: 80, spanMs: 620, rate: 1, size0: 0.35, sizeGrow: 0.25, height: 0.1, radius: 0.2, orbit: 0, orbitRate: 5, shake: 0.05, shakeRate: 18, spinRate: 1.5, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#c2ac8e', fromMs: 140, spanMs: 600, rate: 1, size0: 0.28, sizeGrow: 0.2, height: 0.14, radius: 0.26, orbit: 2.1, orbitRate: 4, shake: 0.04, shakeRate: 16, spinRate: 1.2, opacityPeak: 0.8, opacityRate: 1 },
    { color: '#eadcc0', fromMs: 200, spanMs: 560, rate: 1, size0: 0.22, sizeGrow: 0.18, height: 0.08, radius: 0.16, orbit: 4.2, orbitRate: 6, shake: 0.03, shakeRate: 20, spinRate: 1.8, opacityPeak: 0.85, opacityRate: 1 },
  ],
  contact: { atMs: 360, sound: 'bump', conditionsAtMs: 460, conditionsSpanMs: 700 },
  scale: { baseDamage: 30, fullDamage: 60, sizeBonus: 0.5, shakeBonus: 1.2 },
}

export const PULVERIZING_PRESS_TINKATUFF: HammerPressPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  head: { color: '#9aa4ae', rim: '#dde5ec', fromMs: 160, spanMs: 240, rate: 1, size0: 0.5, sizeGrow: 0.12, height0: 1.1, height1: 0.1, spinRate: 0.3, opacityPeak: 1, opacityRate: 1 },
  rings: [{ color: '#dfe7ee', atMs: 400, durationMs: 420, r0: 0.2, r1: 0.8, height: 0.04 }],
  contact: { atMs: 400, sound: 'smack', conditionsAtMs: 500, conditionsSpanMs: 700 },
}

export const SPECIAL_HAMMER: HammerPressPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  charge: { color: '#b488ff', fromMs: 0, spanMs: 420, rate: 1, r0: 0.25, r1: 0.75, height: 0.08, opacityPeak: 0.9, opacityRate: 1 },
  head: { color: '#808b96', rim: '#b488ff', fromMs: 180, spanMs: 300, rate: 1, size0: 0.46, sizeGrow: 0.16, height0: 1.25, height1: 0.1, spinRate: 0.35, opacityPeak: 1, opacityRate: 1 },
  rings: [{ color: '#c7a4ff', atMs: 480, durationMs: 520, r0: 0.22, r1: 1, height: 0.05 }],
  contact: { atMs: 480, sound: 'bell', conditionsAtMs: 580, conditionsSpanMs: 800 },
}

export const CRUSHING_BLOW: HammerPressPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  head: { color: '#8f989f', rim: '#cfd6da', fromMs: 100, spanMs: 220, rate: 1, size0: 0.42, sizeGrow: 0.08, height0: 0.85, height1: 0.08, spinRate: 0.4, opacityPeak: 1, opacityRate: 1 },
  rings: [{ color: '#cdd4d8', atMs: 320, durationMs: 360, r0: 0.16, r1: 0.7, height: 0.03 }],
  contact: { atMs: 320, sound: 'clank', conditionsAtMs: 420, conditionsSpanMs: 700 },
  chip: { color: '#c9b98a', fromMs: 420, spanMs: 520, rate: 1.2, size0: 0.12, sizeGrow: 0.03, height: 0.12, fall: 0.45, spread: 0.16, spinRate: 2.5, opacityPeak: 1, opacityRate: 1, count: 3 },
}

export const ALLOYED_HAMMER: HammerSwingPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  head: { color: '#a7b1bb', rim: '#e6edf2', fromMs: 160, spanMs: 360, rate: 1.2, size0: 0.4, sizeGrow: 0.2, height: 0.18, backW: 0.3, sideStartW: 0.05, sideEndW: -0.05, arcHeight: 0.5, overshootW: 0.12, spinRate: 0.5, opacityPeak: 1, opacityRate: 1 },
  trail: { color: '#e8eef2', fromMs: 160, spanMs: 360, rate: 1.2, size: 1.05, height: 0.16, lead: 0.2, opacityPeak: 0.85, opacityRate: 1 },
  sparks: { color: '#ffe9a8', fromMs: 120, spanMs: 360, rate: 1.2, size: 0.09, height: 0.14, count: 6, spread: 0.2, spinRate: 4, opacityPeak: 1, opacityRate: 1 },
  ring: { color: '#ffe4a3', atMs: 460, durationMs: 480, r0: 0.18, r1: 0.95, height: 0.06 },
  contact: { atMs: 460, sound: 'anvil', conditionsAtMs: 560, conditionsSpanMs: 800 },
}

export const BIG_HAMMER: HammerPressPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  head: { color: '#808a94', rim: '#d9e0e6', fromMs: 180, spanMs: 336, rate: 0.8, size0: 0.3, sizeGrow: 0.55, height0: 1.35, height1: 0.1, spinRate: 0.25, opacityPeak: 1, opacityRate: 1 },
  rings: [{ color: '#cbd4dc', atMs: 600, durationMs: 560, r0: 0.25, r1: 1.25, height: 0.05 }, { color: '#9aa6b2', atMs: 640, durationMs: 520, r0: 0.18, r1: 0.95, height: 0.04 }],
  scale: { base: 1, perDamage: 0.01, cap: 2.5 },
  contact: { atMs: 600, sound: 'slam', conditionsAtMs: 700, conditionsSpanMs: 900 },
}

export const PULVERIZING_PRESS_EX: HammerPressPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  head: { color: '#7f8992', rim: '#cfd8df', fromMs: 200, spanMs: 360, rate: 0.8, size0: 0.55, sizeGrow: 0.2, height0: 1.5, height1: 0.1, spinRate: 0.2, opacityPeak: 1, opacityRate: 1 },
  rings: [{ color: '#d8e0e7', atMs: 650, durationMs: 620, r0: 0.3, r1: 1.35, height: 0.06 }, { color: '#9faab4', atMs: 700, durationMs: 580, r0: 0.22, r1: 1.05, height: 0.05 }],
  contact: { atMs: 650, sound: 'crash', conditionsAtMs: 750, conditionsSpanMs: 900 },
}

export const SHINING_FINGERS: StarShotPreset = {
  sounds: { launch: { sound: 'shimmer', atMs: 0 } },
  stars: [
    { color: '#fff3b0', fromMs: 0, spanMs: 460, rate: 1.1, size0: 0.1, sizeGrow: 0.04, height: 0.12, sideW: -0.9, arcHeight: 0.25, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#ffd6ef', fromMs: 30, spanMs: 440, rate: 1.1, size0: 0.09, sizeGrow: 0.04, height: 0.16, sideW: -0.45, arcHeight: 0.3, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#fff8d8', fromMs: 60, spanMs: 420, rate: 1.1, size0: 0.11, sizeGrow: 0.04, height: 0.18, sideW: 0, arcHeight: 0.34, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#d9ecff', fromMs: 90, spanMs: 400, rate: 1.1, size0: 0.09, sizeGrow: 0.04, height: 0.16, sideW: 0.45, arcHeight: 0.3, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#ffe0f4', fromMs: 120, spanMs: 380, rate: 1.1, size0: 0.1, sizeGrow: 0.04, height: 0.12, sideW: 0.9, arcHeight: 0.25, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
  ],
  contact: { atMs: 260, sound: 'twinkle', impact: false, conditionsSpanMs: 900 },
}

export const MAGICAL_SHOT_RCL: StarShotPreset = {
  sounds: { launch: { sound: 'zip', atMs: 0 } },
  stars: [{ color: '#fff2b8', fromMs: 0, spanMs: 300, rate: 1.2, size0: 0.12, sizeGrow: 0.06, height: 0.12, sideW: 0, arcHeight: 0.12, spinRate: 3, opacityPeak: 1, opacityRate: 1 }],
  contact: { atMs: 250, sound: 'plink', impact: true, conditionsAtMs: 350, conditionsSpanMs: 600 },
}

export const MAGICAL_SHOT_VIV: StarShotPreset = {
  sounds: { launch: { sound: 'coil', atMs: 0 } },
  stars: [{ color: '#f3e8ff', fromMs: 0, spanMs: 420, rate: 1.05, size0: 0.2, sizeGrow: 0.14, height: 0.14, sideW: 0, arcHeight: 0.18, spinRate: 2, opacityPeak: 1, opacityRate: 1 }],
  halos: [
    { color: '#d9c2ff', fromMs: 60, spanMs: 340, rate: 1.1, atK: 0.3, r0: 0.28, r1: 0.42, height: 0.15, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#b7dcff', fromMs: 140, spanMs: 340, rate: 1.1, atK: 0.62, r0: 0.34, r1: 0.52, height: 0.16, opacityPeak: 0.9, opacityRate: 1 },
  ],
  contact: { atMs: 400, sound: 'pulse', impact: true, conditionsAtMs: 500, conditionsSpanMs: 700 },
}

export const FIND_A_FRIEND: ScanSearchPreset = {
  launch: { sound: 'chirp', atMs: 0 },
  scan: { color: '#dff6ff', fromMs: 0, spanMs: 520, rate: 1, size0: 0.9, sizeGrow: 0.55, height: 0.12, spinRate: 1.5, opacityPeak: 1, opacityRate: 1, arcW: 0.75 },
  ring: { color: '#9fe8ff', fromMs: 0, spanMs: 520, rate: 1, r0: 0.2, r1: 0.95, height: 0.06, opacityPeak: 0.9, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 420, gapMs: 0, spanMs: 520, rate: 1.2, arcHeight: 0.26, tap: 'tap' },
  sparkle: { color: '#fffbe0', fromMs: 620, spanMs: 380, rate: 1, size0: 0.16, sizeGrow: 0.1, height: 0.1, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
}

export const CRUNCH: JawsPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  jaws: [
    { color: '#c4ccd3', fromMs: 0, spanMs: 420, rate: 1.2, closeMs: 300, spread: 0.5, height: 0.14, size: 0.5, fade: { startMs: 350, durationMs: 150 } },
    { color: '#aab3bb', fromMs: 30, spanMs: 390, rate: 1.2, closeMs: 280, spread: 0.5, height: 0.18, size: 0.46, fade: { startMs: 325, durationMs: 140 } },
  ],
  contact: { atMs: 320, sound: 'grind', conditionsAtMs: 420, conditionsSpanMs: 700 },
  chip: { color: '#b9c7d4', fromMs: 420, spanMs: 500, rate: 1.1, size0: 0.12, sizeGrow: 0.04, height: 0.12, fall: 0.4, spread: 0.14, spinRate: 2.2, opacityPeak: 1, opacityRate: 1, count: 2 },
}

export const MINOR_ERRAND: ScanSearchPreset = {
  launch: { sound: 'patter', atMs: 0 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 120, gapMs: 190, spanMs: 300, rate: 1.4, arcHeight: 0.32, tap: 'patter', per: [{}, { spanMs: 260, arcHeight: 0.26, tap: 'patter' }] },
  sparkle: { color: '#fff6c8', fromMs: 520, spanMs: 340, rate: 1, size0: 0.12, sizeGrow: 0.08, height: 0.1, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
}

export const SPIN_TURN: SpinTurnPreset = {
  launch: { sound: 'whoosh', atMs: 0 },
  spin: { color: '#ffe9a8', fromMs: 0, spanMs: 360, rate: 1, size0: 0.35, sizeGrow: 0.25, height: 0.12, spinRate: 5, opacityPeak: 1, opacityRate: 1 },
  slash: { color: '#fff0c4', fromMs: 120, spanMs: 240, rate: 1, size0: 0.5, sizeGrow: 0.35, height: 0.14, arcW: 0.7, spinRate: 3, opacityPeak: 0.95, opacityRate: 1 },
  contact: { atMs: 360, sound: 'whirl', conditionsAtMs: 460, conditionsSpanMs: 700 },
  switch: {
    launch: { sound: 'slide', atMs: 480 },
    trails: [
      { color: '#9fd8ff', fromMs: 520, spanMs: 620, rate: 1, size: 0.55, height: 0.14, bendHeight: 0.6, sideOffset: 0.25, lead: 0.04, fade: { startMs: 560, durationMs: 60 } },
      { color: '#c8ecff', fromMs: 540, spanMs: 600, rate: 1, size: 0.5, height: 0.16, bendHeight: 0.55, sideOffset: 0.22, lead: 0.04, fade: { startMs: 540, durationMs: 60 } },
    ],
  },
}

/** Squirtle's Water Gun: a short narrow jet squeezed out with a splash. */
export const WATER_GUN_SQUIRTLE: WaterJetPreset = {
  sounds: { launch: { sound: 'squeeze', atMs: 0 } },
  jets: [{ color: '#bfe8ff', fromMs: 60, spanMs: 300, rate: 1.2, size0: 0.45, sizeGrow: 0.1, height: 0.12, arcHeight: 0.08, sideStartW: 0, sideEndW: 0, opacityPeak: 0.95, opacityRate: 1 }],
  spray: [
    { color: '#d8f4ff', fromMs: 280, spanMs: 320, rate: 1.1, size0: 0.07, sizeGrow: 0.05, height: 0.1, spread: 0.26, rise: 0.1, orbit: 0.4, orbitRate: 2.2, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#9fdcff', fromMs: 310, spanMs: 320, rate: 1.2, size0: 0.06, sizeGrow: 0.04, height: 0.14, spread: 0.3, rise: 0.12, orbit: 2.1, orbitRate: 2.8, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#e8fbff', fromMs: 330, spanMs: 300, rate: 1.3, size0: 0.05, sizeGrow: 0.04, height: 0.08, spread: 0.22, rise: 0.08, orbit: 4.3, orbitRate: 2.4, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
  ],
  contact: { atMs: 300, sound: 'splash', conditionsAtMs: 380, conditionsSpanMs: 600 },
}

/** Wartortle's Water Gun: a wider jet with a curling wake and a fuller spurt. */
export const WATER_GUN_WARTORTLE: WaterJetPreset = {
  sounds: { launch: { sound: 'squeeze', atMs: 0 } },
  jets: [{ color: '#9fdcff', fromMs: 40, spanMs: 400, rate: 1, size0: 0.7, sizeGrow: 0.25, height: 0.14, arcHeight: 0.1, sideStartW: 0, sideEndW: 0, opacityPeak: 0.95, opacityRate: 1 }],
  wakes: [{ color: '#6fc6ef', rim: '#e8fbff', fromMs: 140, spanMs: 420, rate: 1, size0: 0.45, sizeGrow: 0.25, height: 0.07, travelStart: 0.3, travelEnd: 0.95, sideStartW: 0.45, sideEndW: -0.25, spinRate: 0.4, opacityPeak: 0.8, opacityRate: 1 }],
  spray: [
    { color: '#d8f4ff', fromMs: 380, spanMs: 360, rate: 1.1, size0: 0.09, sizeGrow: 0.06, height: 0.1, spread: 0.3, rise: 0.12, orbit: 0.3, orbitRate: 2.2, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#9fdcff', fromMs: 410, spanMs: 340, rate: 1.2, size0: 0.08, sizeGrow: 0.05, height: 0.15, spread: 0.34, rise: 0.14, orbit: 1.7, orbitRate: 2.6, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#e8fbff', fromMs: 440, spanMs: 320, rate: 1.3, size0: 0.06, sizeGrow: 0.05, height: 0.09, spread: 0.25, rise: 0.1, orbit: 3.1, orbitRate: 2.4, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#bfe8ff', fromMs: 470, spanMs: 300, rate: 1.2, size0: 0.07, sizeGrow: 0.04, height: 0.13, spread: 0.28, rise: 0.11, orbit: 4.5, orbitRate: 2.9, spinRate: 2, opacityPeak: 0.85, opacityRate: 1 },
  ],
  contact: { atMs: 440, sound: 'spurt', splash: { sound: 'splash', atMs: 520 }, conditionsAtMs: 520, conditionsSpanMs: 650 },
}

/** Wartortle's Hydro Pump: one pressurized column wrapped in a spiral, with a rising rush. */
export const HYDRO_PUMP_WARTORTLE: WaterJetPreset = {
  sounds: { launch: { sound: 'squeeze', atMs: 0 } },
  jets: [{ color: '#a8e2ff', fromMs: 40, spanMs: 460, rate: 1, size0: 0.55, sizeGrow: 0.35, height: 0.12, arcHeight: 0.22, sideStartW: 0, sideEndW: 0, opacityPeak: 0.95, opacityRate: 1 }],
  spirals: [
    { color: '#8fd4ff', fromMs: 60, spanMs: 440, rate: 1.1, size0: 0.28, sizeGrow: 0.08, height: 0.16, sideStartW: 0.35, sideEndW: -0.1, spinRate: 4, phase: 0, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#d8f4ff', fromMs: 90, spanMs: 420, rate: 1.1, size0: 0.22, sizeGrow: 0.06, height: 0.2, sideStartW: -0.35, sideEndW: 0.1, spinRate: 3.2, phase: 1.7, opacityPeak: 0.85, opacityRate: 1 },
  ],
  spray: [
    { color: '#d8f4ff', fromMs: 470, spanMs: 340, rate: 1.1, size0: 0.08, sizeGrow: 0.05, height: 0.12, spread: 0.28, rise: 0.12, orbit: 0.5, orbitRate: 2.4, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#9fdcff', fromMs: 500, spanMs: 320, rate: 1.2, size0: 0.07, sizeGrow: 0.04, height: 0.16, spread: 0.32, rise: 0.14, orbit: 2.3, orbitRate: 2.8, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#e8fbff', fromMs: 520, spanMs: 300, rate: 1.3, size0: 0.06, sizeGrow: 0.04, height: 0.1, spread: 0.24, rise: 0.1, orbit: 4.1, orbitRate: 2.5, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
  ],
  contact: { atMs: 500, sound: 'rush', conditionsAtMs: 580, conditionsSpanMs: 650 },
}

/** Blastoise (TEU)'s Hydro Tackle: the charge under a bow wave with a wet thud and a self-damage mark on the return. */
export const HYDRO_TACKLE_TEU: HydroTacklePreset = {
  move: { lift: 0.35, timing: clone(LUNGE) },
  launch: { sound: 'whoosh', atMs: 0 },
  wave: { color: '#5fb8e6', rim: '#dff6ff', fromMs: 100, spanMs: 620, rate: 1, size0: 0.55, sizeGrow: 0.4, height: 0.12, travelStart: 0.05, travelEnd: 0.65, sideStartW: 0, sideEndW: 0, spinRate: 0.3, opacityPeak: 0.85, opacityRate: 1 },
  hit: { sound: 'wetthud', look: { young: '#dff5ff', old: '#6ea9c8', rate: 1.2, n: 7, over: 0.24, life: [0.5, 0.85], size: [0.18, 0.32], up: [0.08, 0.26], out: 0.35 }, push: 0.9, recoil: { amount: 0.1, durationMs: 320 }, ring: { color: '#bfe8ff', durationMs: 500, r0: 0.2, r1: 0.9 } },
  spray: [
    { color: '#dff6ff', fromMs: 620, spanMs: 380, rate: 1.1, size0: 0.08, sizeGrow: 0.05, height: 0.1, spread: 0.28, rise: 0.12, orbit: 0.5, orbitRate: 2.2, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#8fd4f4', fromMs: 650, spanMs: 360, rate: 1.2, size0: 0.07, sizeGrow: 0.04, height: 0.14, spread: 0.32, rise: 0.12, orbit: 2.1, orbitRate: 2.7, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#bfe8ff', fromMs: 680, spanMs: 340, rate: 1.3, size0: 0.06, sizeGrow: 0.04, height: 0.09, spread: 0.24, rise: 0.1, orbit: 4.3, orbitRate: 2.4, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
  ],
  self: { atMs: 1040, sound: 'splash', ring: { color: '#ffd27a', durationMs: 420, r0: 0.18, r1: 0.75, height: 0.04 }, scale: { base: 1, perDamage: 0.008, cap: 2.2 } },
  miss: { sound: 'swish', atMs: 600 },
}

/** Blastoise (PGO)'s Hydro Pump: twin jets converge with a low cannon roar, and their effect scales with damage. */
export const HYDRO_PUMP_PGO: WaterJetPreset = {
  sounds: { launch: { sound: 'squeeze', atMs: 0 } },
  jets: [
    { color: '#8fd4ff', fromMs: 40, spanMs: 520, rate: 1, size0: 0.5, sizeGrow: 0.15, height: 0.12, arcHeight: 0.18, sideStartW: 0.9, sideEndW: 0, opacityPeak: 0.95, opacityRate: 1 },
    { color: '#bfe8ff', fromMs: 55, spanMs: 505, rate: 1, size0: 0.5, sizeGrow: 0.15, height: 0.16, arcHeight: 0.14, sideStartW: -0.9, sideEndW: 0, opacityPeak: 0.95, opacityRate: 1 },
  ],
  wakes: [{ color: '#7fc8ee', rim: '#e8fbff', fromMs: 300, spanMs: 420, rate: 1, size0: 0.35, sizeGrow: 0.3, height: 0.1, travelStart: 0.35, travelEnd: 1, sideStartW: 0, sideEndW: 0, spinRate: 0.2, opacityPeak: 0.85, opacityRate: 1 }],
  spray: [
    { color: '#bfe8ff', fromMs: 520, spanMs: 360, rate: 1.1, size0: 0.09, sizeGrow: 0.06, height: 0.12, spread: 0.3, rise: 0.14, orbit: 0.4, orbitRate: 2.2, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
    { color: '#dff6ff', fromMs: 545, spanMs: 340, rate: 1.2, size0: 0.08, sizeGrow: 0.05, height: 0.16, spread: 0.34, rise: 0.16, orbit: 1.6, orbitRate: 2.6, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#7fc8ee', fromMs: 570, spanMs: 320, rate: 1.3, size0: 0.07, sizeGrow: 0.05, height: 0.1, spread: 0.26, rise: 0.11, orbit: 2.9, orbitRate: 2.4, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#bfe8ff', fromMs: 595, spanMs: 300, rate: 1.2, size0: 0.07, sizeGrow: 0.04, height: 0.14, spread: 0.28, rise: 0.13, orbit: 4.2, orbitRate: 2.8, spinRate: 2, opacityPeak: 0.85, opacityRate: 1 },
    { color: '#e8fbff', fromMs: 620, spanMs: 280, rate: 1.3, size0: 0.06, sizeGrow: 0.04, height: 0.09, spread: 0.22, rise: 0.1, orbit: 5.5, orbitRate: 2.3, spinRate: 2, opacityPeak: 0.85, opacityRate: 1 },
  ],
  contact: { atMs: 560, sound: 'roar', conditionsAtMs: 640, conditionsSpanMs: 700 },
  scale: { base: 1, perDamage: 0.006, cap: 2 },
}

/** Psyduck's Spacing Out: a bubble floats above the user with a hollow bloop, and a healing ring only for restored HP. */
export const SPACING_OUT_PSYDUCK: SpacingOutPreset = {
  sounds: { launch: { sound: 'bloop', atMs: 40 } },
  bubble: { color: '#bfe8ff', fromMs: 40, spanMs: 900, rate: 1, size0: 0.26, sizeGrow: 0.14, height: 0.3, rise: 0.55, sway: 0.07, spinRate: 1.2, opacityPeak: 0.9, opacityRate: 1 },
  heal: { color: '#8ff5b8', fromMs: 220, spanMs: 720, rate: 1, r0: 0.2, r1: 0.85, height: 0.04, opacityPeak: 0.95, opacityRate: 1 },
  conditions: { atMs: 260, spanMs: 700 },
}

/** Golduck's Psybeam: twisted violet strands with a wavering buzz and a tint only when Confusion is applied. */
export const PSYBEAM_GOLDUCK: RayPreset = {
  sounds: { launch: { sound: 'hiss', atMs: 0 } },
  rays: [
    { color: '#b07cff', fromMs: 30, spanMs: 440, rate: 1.1, width: 0.9, minLength: 0.05, height: 0.12, growMs: 360, fade: { startMs: 360, durationMs: 80 } },
    { color: '#8d5cff', fromMs: 50, spanMs: 420, rate: 1.1, width: 0.5, minLength: 0.04, height: 0.16, growMs: 340, fade: { startMs: 340, durationMs: 80 } },
  ],
  strands: [
    { color: '#c49bff', fromMs: 20, spanMs: 480, rate: 1.1, size0: 0.24, sizeGrow: 0.06, height: 0.16, sideW: 0.22, spinRate: 3.5, phase: 0, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#9a5cff', fromMs: 50, spanMs: 460, rate: 1.1, size0: 0.2, sizeGrow: 0.05, height: 0.2, sideW: 0.18, spinRate: 2.8, phase: 1.7, opacityPeak: 0.85, opacityRate: 1 },
  ],
  tint: { delayMs: 120, spanMs: 700, rate: 1, size0: 0.4, sizeGrow: 0.14, height: 0.06, opacityPeak: 0.75, opacityRate: 1 },
  contact: { atMs: 460, sound: 'buzz', conditionsAtMs: 560, conditionsSpanMs: 700 },
}

/** Golduck's Surf: a quick diagonal crest sweeps across the target with a foamy swash. */
export const SURF_GOLDUCK: WavePreset = {
  sounds: { launch: { sound: 'whoosh', atMs: 0 } },
  waves: [
    { color: '#4fb8e8', rim: '#e8fbff', fromMs: 40, spanMs: 340, rate: 1.2, size0: 0.65, sizeGrow: 0.35, height: 0.12, travelStart: 0.35, travelEnd: 1.15, sideStartW: -1.1, sideEndW: 1, spinRate: 0.35, opacityPeak: 0.95, opacityRate: 1 },
    { color: '#8fd8f4', rim: '#ffffff', fromMs: 70, spanMs: 320, rate: 1.2, size0: 0.45, sizeGrow: 0.25, height: 0.16, travelStart: 0.5, travelEnd: 1.2, sideStartW: -0.7, sideEndW: 0.8, spinRate: 0.5, opacityPeak: 0.8, opacityRate: 1 },
  ],
  spray: [
    { color: '#e8fbff', fromMs: 280, spanMs: 360, rate: 1.2, size0: 0.07, sizeGrow: 0.05, height: 0.1, spread: 0.28, rise: 0.1, orbit: 0.2, orbitRate: 2.4, spinRate: 2, opacityPeak: 0.95, opacityRate: 1 },
    { color: '#d8f4ff', fromMs: 310, spanMs: 340, rate: 1.3, size0: 0.06, sizeGrow: 0.04, height: 0.14, spread: 0.32, rise: 0.12, orbit: 2.1, orbitRate: 2.7, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#bfe8ff', fromMs: 340, spanMs: 320, rate: 1.2, size0: 0.05, sizeGrow: 0.04, height: 0.08, spread: 0.24, rise: 0.08, orbit: 4.2, orbitRate: 2.5, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
  ],
  contact: { atMs: 320, sound: 'swash', conditionsAtMs: 400, conditionsSpanMs: 600 },
}

/** Lapras's Ice Beam: a cold ray with a crystalline crack and a tint only when Paralysis is applied. */
export const ICE_BEAM_LAPRAS: RayPreset = {
  sounds: { launch: { sound: 'hiss', atMs: 0 } },
  rays: [
    { color: '#a8e8ff', fromMs: 30, spanMs: 380, rate: 1.2, width: 0.85, minLength: 0.05, height: 0.14, growMs: 300, fade: { startMs: 300, durationMs: 80 } },
    { color: '#e8fbff', fromMs: 55, spanMs: 350, rate: 1.2, width: 0.5, minLength: 0.04, height: 0.18, growMs: 280, fade: { startMs: 270, durationMs: 80 } },
  ],
  shards: each(4, i => ({ color: '#d8f8ff', fromMs: 330 + i * 20, spanMs: 360, rate: 1.2, size0: 0.08, sizeGrow: 0.06, height: 0.1, spread: 0.28, orbit: i * 1.57, orbitRate: 3, spinRate: 2.5, opacityPeak: 1, opacityRate: 1 })),
  tint: { delayMs: 100, spanMs: 750, rate: 1, size0: 0.35, sizeGrow: 0.12, height: 0.05, opacityPeak: 0.7, opacityRate: 1 },
  contact: { atMs: 360, sound: 'crack', conditionsAtMs: 460, conditionsSpanMs: 800 },
}

/** Lapras's Surf: a slower, broader wave rolls forward with a deep breaker. */
export const SURF_LAPRAS: WavePreset = {
  sounds: { launch: { sound: 'whoosh', atMs: 0 } },
  waves: [
    { color: '#3fa8d8', rim: '#dff8ff', fromMs: 60, spanMs: 900, rate: 1, size0: 0.9, sizeGrow: 0.55, height: 0.14, travelStart: 0.05, travelEnd: 1.2, sideStartW: 0, sideEndW: 0, spinRate: 0.12, opacityPeak: 0.95, opacityRate: 1 },
    { color: '#8fd8f4', rim: '#ffffff', fromMs: 240, spanMs: 720, rate: 1, size0: 0.6, sizeGrow: 0.35, height: 0.18, travelStart: 0.15, travelEnd: 1.15, sideStartW: 0, sideEndW: 0, spinRate: 0.18, opacityPeak: 0.75, opacityRate: 1 },
  ],
  spray: [
    { color: '#dff8ff', fromMs: 800, spanMs: 520, rate: 1, size0: 0.08, sizeGrow: 0.05, height: 0.12, spread: 0.3, rise: 0.12, orbit: 0.3, orbitRate: 2, spinRate: 2, opacityPeak: 0.95, opacityRate: 1 },
    { color: '#bfe8ff', fromMs: 850, spanMs: 500, rate: 1.1, size0: 0.07, sizeGrow: 0.04, height: 0.16, spread: 0.34, rise: 0.14, orbit: 1.9, orbitRate: 2.3, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#8fd4f4', fromMs: 900, spanMs: 480, rate: 1.1, size0: 0.06, sizeGrow: 0.04, height: 0.1, spread: 0.26, rise: 0.11, orbit: 3.4, orbitRate: 2.1, spinRate: 2, opacityPeak: 0.9, opacityRate: 1 },
    { color: '#dff8ff', fromMs: 950, spanMs: 460, rate: 1, size0: 0.06, sizeGrow: 0.04, height: 0.14, spread: 0.28, rise: 0.12, orbit: 4.9, orbitRate: 2.2, spinRate: 2, opacityPeak: 0.85, opacityRate: 1 },
  ],
  contact: { atMs: 800, sound: 'breaker', conditionsAtMs: 900, conditionsSpanMs: 650 },
}

/** Clefable's Lunar Blessing: a crescent lowers with a glassy swell; healing light and cleared-condition wisps only when they happened. */
export const LUNAR_BLESSING: RecoveryPreset = {
  sounds: { launch: { sound: 'glassy', atMs: 0 } },
  crescent: { color: '#fff1c4', rim: '#cfd8ff', fromMs: 0, spanMs: 1000, rate: 1, size0: 0.42, sizeGrow: 0.12, height: 0.42, fall: 0.35, spinRate: 0.25, opacityPeak: 1, opacityRate: 1 },
  heal: { color: '#8ff5b8', fromMs: 220, spanMs: 760, rate: 1, size0: 0.28, sizeGrow: 0.35, height: 0.05, opacityPeak: 0.9, opacityRate: 1 },
  cure: { color: '#d8f4ff', fromMs: 260, spanMs: 720, rate: 1, size0: 0.16, sizeGrow: 0.1, height: 0.12, rise: 0.45, spread: 0.22, spinRate: 1.5, opacityPeak: 0.85, opacityRate: 1, count: 3 },
  conditions: { atMs: 260, spanMs: 700 },
}

/** Full Heal: a clean sweep washes away removed conditions. */
export const FULL_HEAL: RecoveryPreset = {
  sounds: { launch: { sound: 'cleanse', atMs: 0 } },
  sweep: { color: '#e8fbff', fromMs: 100, spanMs: 720, rate: 1, size0: 0.3, sizeGrow: 0.5, height: 0.14, lift: 0.18, turn: 1.5, opacityPeak: 0.9, opacityRate: 1 },
  heal: { color: '#b8f5d0', fromMs: 200, spanMs: 700, rate: 1, size0: 0.25, sizeGrow: 0.25, height: 0.05, opacityPeak: 0.8, opacityRate: 1 },
  cure: { color: '#c8f6ff', fromMs: 160, spanMs: 760, rate: 1, size0: 0.18, sizeGrow: 0.12, height: 0.14, rise: 0.5, spread: 0.26, spinRate: 1.6, opacityPeak: 0.9, opacityRate: 1, count: 3 },
  conditions: { atMs: 180, spanMs: 700 },
}

/** Therapeutic Energy: unwind cleared condition marks from the host with a soft release. */
export const THERAPEUTIC_ENERGY: RecoveryPreset = {
  sounds: { launch: { sound: 'release', atMs: 0 } },
  unwind: { color: '#f4fbff', fromMs: 80, spanMs: 820, rate: 1, r0: 0.42, r1: 0.12, height: 0.06, count: 2, spinRate: 0.8, opacityPeak: 0.85, opacityRate: 1 },
  heal: { color: '#b8f5d0', fromMs: 200, spanMs: 700, rate: 1, size0: 0.24, sizeGrow: 0.22, height: 0.05, opacityPeak: 0.8, opacityRate: 1 },
  cure: { color: '#e2f8ff', fromMs: 160, spanMs: 760, rate: 1, size0: 0.18, sizeGrow: 0.1, height: 0.12, rise: 0.46, spread: 0.22, spinRate: 1.4, opacityPeak: 0.85, opacityRate: 1, count: 2 },
  conditions: { atMs: 160, spanMs: 700 },
}

/** Blastoise's Powerful Squall: swirl rain over the deck and drops to each actual attachment recipient. */
export const POWERFUL_SQUALL: AttachPreset = {
  sounds: { launch: { sound: 'squall', atMs: 0 } },
  rain: { color: '#bfe8ff', fromMs: 0, spanMs: 760, rate: 1, count: 4, radius: 0.42, height: 0.38, lift: 0.22, spinRate: 1.6, opacityPeak: 0.85, opacityRate: 1 },
  drops: { color: '#bfe8ff', fromMs: 180, spanMs: 560, rate: 1, size0: 0.06, sizeGrow: 0.06, height: 0.16, arcHeight: 0.28, spinRate: 2, opacityPeak: 0.95, opacityRate: 1 },
  land: { color: '#8fd4f4', fromMs: 640, spanMs: 480, rate: 1, r0: 0.16, r1: 0.66, height: 0.04, opacityPeak: 0.9, opacityRate: 1 },
}

/** Blastoise's Vitality Spring: fountain arcs fan to recipients with ascending water pops. */
export const VITALITY_SPRING: AttachPreset = {
  sounds: { launch: { sound: 'spring', atMs: 0 } },
  arcs: { color: '#9fe4ff', fromMs: 80, spanMs: 640, rate: 1, size: 0.6, height: 0.14, bendHeight: 0.55, opacityPeak: 0.9, opacityRate: 1 },
  pops: { color: '#e8fbff', fromMs: 340, spanMs: 620, rate: 1, size0: 0.07, sizeGrow: 0.05, height: 0.1, rise: 0.48, spread: 0.16, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
  land: { color: '#8ff0ff', fromMs: 520, spanMs: 500, rate: 1, r0: 0.16, r1: 0.62, height: 0.04, opacityPeak: 0.9, opacityRate: 1 },
}

/** Tinkaton's Gather Materials: sweep the discard cost away, then drum out the draws. */
export const GATHER_MATERIALS: GatherPreset = {
  sounds: { launch: { sound: 'sweep', atMs: 0 } },
  sweep: { color: '#f6eed8', fromMs: 0, spanMs: 500, rate: 1, size0: 0.5, sizeGrow: 0.25, height: 0.12, lift: 0.22, turn: 1.2, opacityPeak: 0.9, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 520, gapMs: 140, spanMs: 320, rate: 1.2, arcHeight: 0.24, tap: 'tap' },
}

/** Nessa: pull a tide from discard to hand with a receding wash. */
export const NESSA: CardFlowPreset = {
  sounds: { launch: { sound: 'recede', atMs: 0 } },
  wash: { color: '#4fb8e8', rim: '#e8fbff', fromMs: 60, spanMs: 700, rate: 1, size: 0.62, height: 0.12, bendHeight: 0.3, spinRate: 0.2, opacityPeak: 0.9, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 280, gapMs: 140, spanMs: 360, rate: 1.2, arcHeight: 0.22, tap: 'tap' },
}

/** Level Ball: contract a measuring ring over the deck with a latch snap. */
export const LEVEL_BALL: CardFlowPreset = {
  sounds: { launch: { sound: 'latch', atMs: 0 } },
  ring: { color: '#bfd8ff', fromMs: 60, spanMs: 620, rate: 1, r0: 0.85, r1: 0.28, height: 0.06, opacityPeak: 0.95, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 360, gapMs: 140, spanMs: 320, rate: 1.2, arcHeight: 0.22, tap: 'tap' },
}

/** Capacious Bucket: tip droplets toward the hand with a hollow slosh. */
export const CAPACIOUS_BUCKET: CardFlowPreset = {
  sounds: { launch: { sound: 'slosh', atMs: 0 } },
  droplets: { color: '#9fdcff', fromMs: 80, spanMs: 640, rate: 1, size0: 0.06, sizeGrow: 0.05, height: 0.16, arcHeight: 0.25, spread: 0.16, spinRate: 2, opacityPeak: 0.9, opacityRate: 1, count: 4 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 240, gapMs: 120, spanMs: 320, rate: 1.2, arcHeight: 0.22, tap: 'tap' },
}

/** Jacq: evolution silhouettes fan over the deck with a page riffle and sparkle only on revealed fronts. */
export const JACQ: FanFlowPreset = {
  sounds: { launch: { sound: 'riffle', atMs: 0 } },
  fan: { color: '#5b2333', rim: '#9a5566', fromMs: 0, spanMs: 760, rate: 1, count: 5, radius: 0.62, height: 0.1, arcHeight: 0.22, size0: 0.34, sizeGrow: 0.12, spinRate: 0.4, opacityPeak: 0.85, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 340, gapMs: 150, spanMs: 340, rate: 1.2, arcHeight: 0.26, tap: 'tap' },
  sparkle: { color: '#fffbe0', fromMs: 620, spanMs: 360, rate: 1, size0: 0.16, sizeGrow: 0.1, height: 0.1, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
}

/** Fog Crystal: violet mist gathers into a prism with a glass ping. */
export const FOG_CRYSTAL: PrismGatherPreset = {
  sounds: { launch: { sound: 'glass', atMs: 0 } },
  clouds: [
    { color: '#b07cff', fromMs: 40, spanMs: 780, rate: 1, startRadius: 0.62, endRadius: 0.12, height: 0.18, rise: 0.28, spinRate: 2, size0: 0.26, sizeGrow: 0.08, opacityPeak: 0.7, opacityRate: 1 },
    { color: '#8d5cff', fromMs: 120, spanMs: 720, rate: 1, startRadius: 0.5, endRadius: 0.08, height: 0.26, rise: 0.2, spinRate: 2.4, size0: 0.22, sizeGrow: 0.06, opacityPeak: 0.6, opacityRate: 1 },
    { color: '#d0b8ff', fromMs: 200, spanMs: 660, rate: 1, startRadius: 0.38, endRadius: 0.04, height: 0.12, rise: 0.34, spinRate: 1.8, size0: 0.18, sizeGrow: 0.05, opacityPeak: 0.65, opacityRate: 1 },
  ],
  prism: { color: '#e8dcff', rim: '#8d5cff', fromMs: 180, spanMs: 760, rate: 1, size0: 0.28, sizeGrow: 0.14, height: 0.26, spinRate: 0.3, opacityPeak: 1, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 380, gapMs: 140, spanMs: 340, rate: 1.2, arcHeight: 0.24, tap: 'tap' },
}

/** Irida: a blue ribbon sweeps around public finds with an icy tinkle. */
export const IRIDA: RibbonFlowPreset = {
  sounds: { launch: { sound: 'tinkle', atMs: 0 } },
  ribbon: { color: '#8fd8ff', fromMs: 100, spanMs: 720, rate: 1, radius: 0.42, height: 0.12, size0: 0.5, sizeGrow: 0.2, spinRate: 1.2, opacityPeak: 0.9, opacityRate: 1 },
  cards: { color: '#5b2333', rim: '#9a5566', fromMs: 220, gapMs: 140, spanMs: 340, rate: 1.2, arcHeight: 0.24, tap: 'tap' },
  sparkle: { color: '#e8fbff', fromMs: 520, spanMs: 360, rate: 1, size0: 0.16, sizeGrow: 0.1, height: 0.1, spinRate: 2, opacityPeak: 1, opacityRate: 1 },
}

/** Crispin: split sparks toward the hand and the attachment host with a sizzling split tone. */
export const CRISPIN: SplitSparksPreset = {
  sounds: { launch: { sound: 'sizzle', atMs: 0 } },
  branch: { color: '#ffd27a', fromMs: 60, spanMs: 520, rate: 1, size: 0.55, height: 0.14, bendHeight: 0.35, opacityPeak: 0.9, opacityRate: 1 },
  sparks: { color: '#fff0b0', fromMs: 300, spanMs: 460, rate: 1, count: 5, size: 0.1, height: 0.1, spread: 0.24, spinRate: 4, opacityPeak: 1, opacityRate: 1 },
}

/** Buddy-Buddy Poffin: crumbs bounce to newly occupied Bench spots with soft plops. */
export const BUDDY_POFFIN: BenchBouncePreset = {
  sounds: { launch: { sound: 'plop', atMs: 0 } },
  crumbs: { color: '#f0d8a8', fromMs: 80, spanMs: 620, rate: 1, count: 3, size0: 0.11, sizeGrow: 0.06, height: 0.16, arcHeight: 0.4, bounce: 0.12, spinRate: 2.5, opacityPeak: 1, opacityRate: 1 },
  land: { color: '#ffe8b8', fromMs: 560, spanMs: 480, rate: 1, r0: 0.18, r1: 0.64, height: 0.04, opacityPeak: 0.9, opacityRate: 1 },
}

/** Rare Candy: two bright bands spiral up the evolving stack with a rising pop. */
export const RARE_CANDY: EvolveBandsPreset = {
  sounds: { launch: { sound: 'rise', atMs: 0 } },
  bands: [
    { color: '#ffe9a8', fromMs: 60, spanMs: 760, rate: 1, size0: 0.32, sizeGrow: 0.12, height: 0.08, rise: 0.55, spinRate: 1.2, phase: 0, opacityPeak: 0.95, opacityRate: 1 },
    { color: '#ffb86a', fromMs: 120, spanMs: 740, rate: 1, size0: 0.26, sizeGrow: 0.1, height: 0.14, rise: 0.6, spinRate: 1.5, phase: 1.5, opacityPeak: 0.85, opacityRate: 1 },
  ],
  pile: { color: '#f6e0b0', fromMs: 0, spanMs: 520, rate: 1, size: 0.5, height: 0.14, opacityPeak: 0.85, opacityRate: 1 },
}

/** Artazon: sketch a bright trail from the Stadium to the new Bench spot with a brush scratch. */
export const ARTAZON: StadiumBenchPreset = {
  sounds: { launch: { sound: 'brush', atMs: 0 } },
  trail: { color: '#fff3b0', rim: '#8fe36a', fromMs: 60, spanMs: 760, rate: 1, size: 0.52, height: 0.12, bendHeight: 0.34, opacityPeak: 0.95, opacityRate: 1 },
  land: { color: '#fff7c8', fromMs: 700, spanMs: 440, rate: 1, r0: 0.16, r1: 0.62, height: 0.04, opacityPeak: 0.9, opacityRate: 1 },
}

/** Brooklet Hill: run a stream from the Stadium to the new Bench spot with a trickle. */
export const BROOKLET_HILL: StadiumBenchPreset = {
  sounds: { launch: { sound: 'trickle', atMs: 0 } },
  trail: { color: '#6fd0ff', rim: '#e8fbff', fromMs: 40, spanMs: 820, rate: 1, size: 0.5, height: 0.12, bendHeight: 0.4, opacityPeak: 0.9, opacityRate: 1 },
  motes: { color: '#c8f4ff', fromMs: 180, spanMs: 760, rate: 1, count: 5, size0: 0.05, sizeGrow: 0.04, height: 0.1, spread: 0.18, rise: 0.08, spinRate: 2, opacityPeak: 0.95, opacityRate: 1 },
  land: { color: '#8ff0ff', fromMs: 700, spanMs: 460, rate: 1, r0: 0.16, r1: 0.62, height: 0.04, opacityPeak: 0.9, opacityRate: 1 },
}

/** Gentle Dragons: existing attack and effect builders reused with retuned palettes. */
/** Dratini's Tail Snap: one quick dragon-coloured blade sweep. */
export const TAIL_SNAP_OBF: CuttingPreset = {
  sounds: { launch: { sound: 'whoosh', atMs: 0 }, contact: { sound: 'tick', atMs: 240 } },
  blades: [{ color: '#9fe6d8', fromMs: 0, spanMs: 460, rate: 1, size: 0.6, acrossW: 0.9, depthW: 0.55, height: 0.11, yawForward: 2.4, yawSide: 1.1, fadeInMs: 46, fadeOutMs: 414 }],
}

/** Dragonair's Tail Snap: a wider gold-edged sweep. */
export const TAIL_SNAP_ASC: CuttingPreset = vary(TAIL_SNAP_OBF, {
  sounds: { contact: { sound: 'dart', atMs: 260 } },
  blades: [{ color: '#ffd27a', size: 0.7, acrossW: 1.0 }],
})

/** Energy Hurricane: a teal and gold gust sweeping the target. */
export const ENERGY_HURRICANE: GustPreset = vary(GUST_FST, {
  sounds: { launch: { sound: 'whoosh', atMs: 0 }, contact: { sound: 'squall', atMs: 620 } },
  leaves: each(6, i => ({ color: i % 2 ? '#e6c97a' : '#9fe6d8' })),
  spiral: { color: '#c8f4e4' },
})

/** Dragon Impact: dragon-coloured jaws with a falling gold chip when Energy is discarded. */
export const DRAGON_IMPACT: JawsPreset = vary(CRUNCH, {
  launch: { sound: 'whoosh', atMs: 0 },
  jaws: each(2, i => ({ color: i ? '#e6c97a' : '#9a7cff' })),
  contact: { atMs: 320, sound: 'rattle', conditionsAtMs: 420, conditionsSpanMs: 700 },
  chip: { color: '#e6c97a' },
})

/** Buster Tail: two big dragon-coloured blades with a heavier sweep. */
export const BUSTER_TAIL: CuttingPreset = vary(CUTTING_WIND, {
  sounds: { launch: { sound: 'whoosh', atMs: 0 }, contact: { sound: 'sweep', atMs: 300 } },
  blades: each(2, i => ({ color: i ? '#e6c97a' : '#9a7cff', size: i ? 0.85 : 0.9, acrossW: 1.25, depthW: 0.8, height: i ? 0.16 : 0.14 })),
})

/** Humming Charge: existing energy rain and drops retuned to green and gold energy. */
export const HUMMING_CHARGE: AttachPreset = vary(POWERFUL_SQUALL, {
  sounds: { launch: { sound: 'plume', atMs: 0 } },
  rain: { color: '#a8ffd8' },
  drops: { color: '#ffe9a8' },
  land: { color: '#8fd4f4' },
})

/** Cotton Wings: a pale cotton and pink gust with a breeze. */
export const COTTON_WINGS: GustPreset = vary(GUST_FST, {
  sounds: { launch: { sound: 'whoosh', atMs: 0 }, contact: { sound: 'breeze', atMs: 560 } },
  leaves: each(6, i => ({ color: i % 2 ? '#ffd6ef' : '#f4fbff' })),
  spiral: { color: '#ffe4f2' },
})

/** Hop on My Back: the turquoise search scan over the deck. */
export const HOP_ON_MY_BACK: ScanSearchPreset = vary(FIND_A_FRIEND, {
  launch: { sound: 'rustle', atMs: 0 },
  scan: { color: '#7fd8ff' },
  ring: { color: '#d8f4ff' },
  sparkle: { color: '#e8fbff' },
})

/** Aqua Edge: a wider aqua jet with a splash. */
export const AQUA_EDGE: WaterJetPreset = vary(WATER_GUN_SQUIRTLE, {
  jets: [{ color: '#7fd8ff', size0: 0.62, sizeGrow: 0.2 }],
  spray: each(3, i => ({ color: ['#d8f4ff', '#7fd8ff', '#e8fbff'][i] as HexColor })),
})

/** Disarming Voice: a targeted pink swirl and ring that shows Confusion when applied. */
export const DISARMING_VOICE: StatusPreset = {
  color: '#ffc8e8',
  rim: '#e0b3ff',
  targeted: true,
  sounds: { launch: { sound: 'whoosh', atMs: 0 } },
  swirl: { color: '#ffc8e8', fromMs: 100, spanMs: 620, rate: 1, size0: 0.3, sizeGrow: 0.22, height: 0.14, spinRate: 3, opacityPeak: 0.9, opacityRate: 1 },
  ring: { color: '#e0b3ff', fromMs: 180, spanMs: 460, rate: 1, r0: 0.2, r1: 0.8, height: 0.05, opacityPeak: 0.8, opacityRate: 1 },
  glow: { color: '#ffc8e8', fromMs: 60, spanMs: 520, rate: 1, size0: 0.5, sizeGrow: 0.25, height: 0.1, opacityPeak: 0.8, opacityRate: 1 },
  contact: { atMs: 360, sound: 'whisper', conditionsAtMs: 460, conditionsSpanMs: 600 },
}

/** Evolutionary Guidance: the search scan retuned to teal and gold. */
export const EVOLUTIONARY_GUIDANCE: ScanSearchPreset = vary(FIND_A_FRIEND, {
  launch: { sound: 'chirp', atMs: 0 },
  scan: { color: '#9fe6d8' },
  ring: { color: '#e6c97a' },
  sparkle: { color: '#fff3c8' },
})

/** Tempting Tune: the incense plume in pink and gold with a whistling tune. */
export const TEMPTING_TUNE: IncensePreset = vary(EVOLUTION_INCENSE, {
  launch: { sound: 'whistle', atMs: 0 },
  clouds: each(5, i => ({ color: i % 2 ? '#ffd6ef' : '#e6c97a' })),
})

/** Hurricane Charge: fountain arcs of water and lightning energy. */
export const HURRICANE_CHARGE: AttachPreset = vary(VITALITY_SPRING, {
  sounds: { launch: { sound: 'gale', atMs: 0 } },
  arcs: { color: '#8fd4ff' },
  pops: { color: '#ffe06a' },
  land: { color: '#bfe8ff' },
})

/** Lance: the card fan in dark dragon purple with a gold rim. */
export const LANCE: FanFlowPreset = vary(JACQ, {
  sounds: { launch: { sound: 'chime', atMs: 0 } },
  fan: { color: '#3a2440', rim: '#e6c97a' },
  sparkle: { color: '#fff3c8' },
})

/** Crystal Cave: the healing sweep and light in crystal blue. */
export const CRYSTAL_CAVE: RecoveryPreset = vary(FULL_HEAL, {
  sounds: { launch: { sound: 'twinkle', atMs: 0 } },
  sweep: { color: '#d8f8ff' },
  heal: { color: '#9fe8ff', size0: 0.3, sizeGrow: 0.3 },
  cure: { color: '#e2f8ff' },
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
  'PAL_100/Collect': COLLECT,
  'PAL_100/Corkscrew Punch': CORKSCREW_PUNCH,
  'PAL_101/Scrap Pickup': SCRAP_PICKUP,
  'PAR_084/Alloy Aswing': ALLOY_ASWING,
  'PAL_104/Play Rough': PLAY_ROUGH,
  'PAL_104/Pulverizing Press': PULVERIZING_PRESS_TINKATUFF,
  'PAL_105/Special Hammer': SPECIAL_HAMMER,
  'PAR_085/Crushing Blow': CRUSHING_BLOW,
  'PAR_085/Alloyed Hammer': ALLOYED_HAMMER,
  'PAL_240/Big Hammer': BIG_HAMMER,
  'PAL_240/Pulverizing Press': PULVERIZING_PRESS_EX,
  'RCL_074/Shining Fingers': SHINING_FINGERS,
  'RCL_074/Magical Shot': MAGICAL_SHOT_RCL,
  'VIV_064/Magical Shot': MAGICAL_SHOT_VIV,
  'SSH_129/Find a Friend': FIND_A_FRIEND,
  'SSH_129/Crunch': CRUNCH,
  'PAF_036/Minor Errand-Running': MINOR_ERRAND,
  'PAF_036/Spin Turn': SPIN_TURN,
  'PGO_015/Water Gun': WATER_GUN_SQUIRTLE,
  'PGO_016/Water Gun': WATER_GUN_WARTORTLE,
  'PGO_016/Hydro Pump': HYDRO_PUMP_WARTORTLE,
  'TEU_025/Hydro Tackle': HYDRO_TACKLE_TEU,
  'PGO_017/Hydro Pump': HYDRO_PUMP_PGO,
  'ASR_028/Spacing Out': SPACING_OUT_PSYDUCK,
  'EVS_025/Psybeam': PSYBEAM_GOLDUCK,
  'EVS_025/Surf': SURF_GOLDUCK,
  'PGO_023/Ice Beam': ICE_BEAM_LAPRAS,
  'PGO_023/Surf': SURF_LAPRAS,
  'OBF_157/Tail Snap': TAIL_SNAP_OBF,
  'ASC_151/Tail Snap': TAIL_SNAP_ASC,
  'SIT_131/Energy Hurricane': ENERGY_HURRICANE,
  'UNM_151/Dragon Impact': DRAGON_IMPACT,
  'PGO_049/Buster Tail': BUSTER_TAIL,
  'SSP_134/Humming Charge': HUMMING_CHARGE,
  'SSP_134/Cotton Wings': COTTON_WINGS,
  'MEW_131/Hop on My Back': HOP_ON_MY_BACK,
  'MEW_131/Aqua Edge': AQUA_EDGE,
  'SSP_148/Disarming Voice': DISARMING_VOICE,
  'ASC_151/Evolutionary Guidance': EVOLUTIONARY_GUIDANCE,
  'EVS_106/Tempting Tune': TEMPTING_TUNE,
  'UNM_151/Hurricane Charge': HURRICANE_CHARGE,
  'SIT_159': LANCE,
  'EVS_144': CRYSTAL_CAVE,
  'PAL_105/Gather Materials': GATHER_MATERIALS,
  'VIV_064/Lunar Blessing': LUNAR_BLESSING,
  'TEU_025/Powerful Squall': POWERFUL_SQUALL,
  'PGO_017/Vitality Spring': VITALITY_SPRING,
  'CRZ_141': RARE_CANDY,
  'RCL_159': FULL_HEAL,
  'SVI_175': JACQ,
  'SCR_133': CRISPIN,
  'TEF_144': BUDDY_POFFIN,
  'CRE_140': FOG_CRYSTAL,
  'PAL_171': ARTAZON,
  'PAL_193': THERAPEUTIC_ENERGY,
  'ASR_147': IRIDA,
  'CRZ_136': NESSA,
  'BST_129': LEVEL_BALL,
  'RCL_156': CAPACIOUS_BUCKET,
  'GRI_120': BROOKLET_HILL,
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
