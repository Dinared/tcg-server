import { BAR, routeHandoff, type HarmonyBar, type Handoff } from './harmony.ts'
import { MusicMemory, type MusicMemoryPosition, type MusicCue, type Callback } from './musicMemory.ts'
import { hasVariations, variation, type Variation } from './musicVariation.ts'

export { BAR } from './harmony.ts'

/** The musical inputs visible to everyone at the table. */
export interface Now {
  seat?: number | null
  theme: string | null
  /** Attack phase or an attack in progress. */
  fighting: boolean
  /** Public attack count, which can decrease on undo. */
  attacks: number
  heat: number
  low: boolean
}

export type Mode = 'idle' | 'combat'

/** Only the metadata needed to plan a track. */
export interface TrackTiming {
  /** Loop length in beats. */
  len: number
  /** Combat tempo in beats per minute. */
  bpm: number
  /** Tracks with the same tune can carry the melody through a handoff. */
  tune?: string
  /** Arrangement key when different games use the same public tune name. */
  variationTune?: Variation['tune']
  readonly harmony?: readonly HarmonyBar[]
  calm?: { bpm: number }
  /** Calm tempos at minimum and maximum heat. */
  pace?: readonly [number, number]
}

export interface TimingStyle<T extends TrackTiming> {
  find(theme: string): T | null
  tuneOf(theme: string): string
  /** Voice a character's own score without imposing the base theme form. */
  motif?(track: T, theme: string): T
  /** A new tune can begin its handoff during combat. */
  atOnce?: true
  waiting?: string
  /** Keep the original form while comparing seeded playback in the listening review. */
  fixedArrangement?: boolean
  /** Include leads awaiting listening approval in the review player only. */
  previewVariations?: boolean
  /** Resolve the envelopes of the arrangement that was sounding before a change. */
  outgoingTrack?(track: T, choice: Variation): T
}

/** Events arrive in public order. The date is the step before which to apply the input. */
export interface MusicEvent { at: number; input: Now; cues?: readonly MusicCue[] }

/** Durations in beats. A handoff lasts up to MESH beats and combat lingers for AFTER beats. */
export const STEP = 0.125, MESH = 8, AFTER = 12
/** Field cards for maximum heat and the calm tempo limit as a fraction of combat tempo. */
export const FULL = 14, FAST = 0.96
export const slowest = (bpm: number) => 99 + (bpm - 164) / 4
/** Combat fades in over four beats and out over eight. Heat changes by at most SHIFT per beat. */
const RISE = 4, FALL = 8, EARLY = 0.65, SHIFT = 0.04
const SECTION = 8 * BAR
const publicInput = ({ theme, fighting, attacks, heat, low, seat }: Now): Now => ({ theme, fighting, attacks, heat, low, ...(seat !== undefined && { seat }) })
const FORM = ['A', 'B', 'A', 'C'] as const

/** The timing state necessary to continue one side of a handoff. */
interface FormPosition {
  cycle: number
  active: number
  section?: number
  choice?: Variation
}

interface ScorePosition {
  form?: FormPosition
  beat: number
  fighting: boolean
  heat: number
  low: boolean
  mix: number
  tail: number
  pace: number | null
  fear: number
}

interface MedleyPosition {
  now: (ScorePosition & { theme: string }) | null
  old: (ScorePosition & { theme: string }) | null
  progress: number
  length: number
  route?: Handoff
  same: boolean
  bpm: number
}

/** A JSON position, independent of notes, sample availability, and local volume. */
export interface MusicPosition {
  version: 1
  at: number
  input: Now | null
  playing: string | null
  pending: { theme: string | null } | null
  medley: MedleyPosition
  adaptive?: {
    seed: string
    memory: MusicMemoryPosition
    callback?: Callback & { start: number }
    ended: boolean
  }
}

export interface ScoreFrame<T extends TrackTiming> {
  track: T
  theme: string | null
  beat: number
  section: number
  variation?: Variation
  callback?: Callback & { offset: number }
  phrase: typeof FORM[number] | null
  offset: number
  bpm: number
  mix: number
  fear: number
}

export interface MedleyFrame<T extends TrackTiming> {
  old: ScoreFrame<T> | null
  now: ScoreFrame<T> | null
  progress: number
  route?: Handoff
  same: boolean
  bpm: number
  second: number
}

const GROUP: Record<string, 'tune' | 'drums' | 'bass'> = { lead: 'tune', lead2: 'tune', extra: 'tune', leadB: 'tune', duet: 'tune', motif: 'tune', alarm: 'tune', bass: 'bass', bass2: 'bass', k: 'drums', t: 'drums', s: 'drums', r: 'drums', h: 'drums', o: 'drums', c: 'drums', drum: 'drums', timpani: 'drums' }
export const isPercussion = (part: string) => part === 'kit' || GROUP[part] === 'drums' && part !== 'timpani'
export const isBass = (part: string) => GROUP[part] === 'bass' || part === 'pick' || part === 'sub'
const toward = (from: number, to: number, by: number) => from + Math.max(-by, Math.min(by, to - from))
const between = (from: number, to: number, x: number) => Math.max(0, Math.min(1, (x - from) / (to - from)))

/** Identical melodies sum linearly, while the accompaniment stays louder through the middle of the blend. */
export function modeGain(frame: Pick<ScoreFrame<TrackTiming>, 'mix' | 'fear'>, mode: Mode, part: string) {
  const share = mode === 'idle' ? 1 - frame.mix : frame.mix
  return (part === 'alarm' ? frame.fear : 1) * (GROUP[part] === 'tune' ? share : Math.sin(share * Math.PI / 2))
}

/** Percussion and chords enter first, then bass, then the melody. Only one bass plays at a time. */
export function handoffGain(frame: Pick<MedleyFrame<TrackTiming>, 'progress' | 'same' | 'route' | 'now'>, side: 'old' | 'now', part: string) {
  const p = frame.progress
  const { route, now } = frame
  if (route) {
    if (isPercussion(part)) part = 'drum'
    else if (route.kind !== 'stagger') {
      return side === 'now' && now && route.resume && now.beat >= route.resume ? 1 : 0
    } else if (isBass(part)) part = 'bass'
  }
  if (side === 'now') {
    if (p >= 1) return 1
    switch (GROUP[part]) {
      case 'tune': return frame.same ? p : between(0.45, 1, p)
      case 'drums': return between(0, 0.6, p)
      case 'bass': return p < 0.5 ? 0 : 1
      default: return Math.sin(p * Math.PI / 2)
    }
  }
  switch (GROUP[part]) {
    case 'tune': return 1 - (frame.same ? p : between(0.25, 0.8, p))
    case 'drums': return 1 - between(0.1, 0.7, p)
    case 'bass': return p < 0.5 ? 1 : 0
    default: return Math.cos(p * Math.PI / 2)
  }
}

const REVIEW_ONLY = new Set<string>(['pokemon-colorless', 'mana-colorless', 'dragon'])
const variationTune = (track: TrackTiming) => track.variationTune ?? track.tune ?? ''

export class ScoreTiming<T extends TrackTiming> {
  fighting = false
  heat = 0
  low = false
  mix = 0
  private tail = 0
  private pace: number | null = null
  private fear = 0
  readonly track: T
  beat: number

  private seed?: string
  private readonly fixedArrangement: boolean
  private form?: FormPosition
  get variation() { return this.form?.choice }

  constructor(track: T, beat = 0, seed?: string, fixedArrangement = false) {
    this.fixedArrangement = fixedArrangement
    this.track = track
    this.beat = beat
    this.seed = seed
    // The last two bars on entry are a pickup, outside the first full cycle.
    if (seed !== undefined && !fixedArrangement) this.form = { cycle: beat > 0 ? -1 : 0, active: 0 }
  }

  save(): ScorePosition {
    const { beat, fighting, heat, low, mix, tail, pace, fear } = this
    return { beat, fighting, heat, low, mix, tail, pace, fear, ...(this.form && { form: { ...this.form } }) }
  }

  restore(position: ScorePosition) {
    const { beat, fighting, heat, low, mix, tail, pace, fear } = position
    if (position.form && !this.fixedArrangement) {
      this.form = { ...position.form }
      if (this.form.choice && (this.form.choice.tune !== variationTune(this.track) || !hasVariations(this.form.choice.tune))) {
        this.form.choice = undefined
        this.form.section = undefined
      }
    }
    Object.assign(this, { beat, fighting, heat, low, mix, tail, pace, fear })
  }

  seek(beat: number) {
    this.beat = beat
    if (this.form && this.form.cycle < 0) this.form.cycle = 0
  }

  attack() { this.tail = AFTER }
  get over() { return !this.fighting && this.tail <= 0 }

  advance(theme: string | null = null): ScoreFrame<T> {
    const { track, beat, over } = this
    this.mix = toward(this.mix, over ? 0 : 1, STEP / (over ? FALL : RISE))
    if (!this.fighting) this.tail = Math.max(0, this.tail - STEP)
    this.fear = toward(this.fear, this.low ? 1 : 0, STEP / RISE)
    this.pace = this.pace === null ? this.heat : toward(this.pace, this.heat, SHIFT * STEP)
    this.beat = beat + STEP >= track.len - 1e-6 ? 0 : beat + STEP
    const { mix, fear } = this
    const own = track.calm?.bpm ?? track.bpm
    const [slow, fast] = track.pace ?? [slowest(own), Math.min(own, track.bpm) * FAST]
    const calm = slow + (fast - slow) * this.pace ** EARLY
    const section = Math.floor(beat / SECTION)
    const form = this.form
    if (form) {
      const index = form.cycle * FORM.length + section
      if (index >= 0 && index !== form.section) {
        form.section = index
        form.choice = variation(this.seed!, variationTune(this.track), index, form.choice, form.active >= SECTION)
      }
      form.active = !over || this.heat >= 0.5 ? Math.min(SECTION, form.active + STEP) : 0
      if (this.beat === 0) form.cycle++
    }
    return { track, theme, beat, section, ...(form?.choice && { variation: form.choice }), phrase: FORM[section] ?? null, offset: beat - section * SECTION, bpm: calm + (track.bpm - calm) * mix, mix, fear }
  }
}

export class MedleyTiming<T extends TrackTiming, S extends ScoreTiming<T> = ScoreTiming<T>> {
  now: S | null = null
  private old: S | null = null
  private nowTheme: string | null = null
  private oldTheme: string | null = null
  private progress = 1
  private length = MESH
  private same = false
  private route?: Handoff
  get handoff() { return this.route }
  private bpm = 0

  private score: (track: T, beat?: number) => S

  constructor(score: (track: T, beat?: number) => S) { this.score = score }

  get busy() { return this.progress < 1 }
  goesOn(track: T | null) { return !!track?.tune && track.tune === this.now?.track.tune }

  cross(track: T | null, theme: string | null = null, adaptive = false, outgoingTrack?: TimingStyle<T>['outgoingTrack']) {
    const beat = this.now?.beat ?? 0
    this.old = this.now
    this.oldTheme = this.nowTheme
    this.length = MESH - beat % BAR
    this.progress = 0
    this.same = this.goesOn(track)
    this.now = track && this.score(track, this.same ? beat : track.len - this.length)
    this.nowTheme = theme
    this.route = undefined
    if (adaptive && !this.same && this.old && this.now) {
      // The last rendered step owns the releases, even on a section boundary.
      // The new tune starts with its original pickup before choosing a section.
      const { track, variation, mix } = this.old
      const outgoing = variation && outgoingTrack ? outgoingTrack(track, variation) : track
      this.route = routeHandoff(outgoing, this.now.track, beat, this.now.beat, mix)
    }
    if (this.same) this.now!.restore(this.old!.save())
  }

  get outgoing() { return this.old?.track }

  /** A confirmed ending starts directly on its opening downbeat. */
  reprise(track: T, theme: string) {
    this.now = this.score(track, 0)
    this.nowTheme = theme
    this.old = null
    this.oldTheme = null
    this.same = false
    this.route = undefined
    this.progress = 1
  }

  save(): MedleyPosition {
    const { now, old, nowTheme, oldTheme, progress, length, same, bpm } = this
    return {
      now: now && nowTheme !== null ? { ...now.save(), theme: nowTheme } : null,
      old: old && oldTheme !== null ? { ...old.save(), theme: oldTheme } : null,
      progress, length, same, bpm, ...(this.route && { route: this.route }),
    }
  }

  restore(position: MedleyPosition, find: (theme: string) => T | null) {
    const score = (state: MedleyPosition['now']) => {
      if (!state) return null
      const track = find(state.theme)
      if (!track) throw new Error(`Unknown music theme: ${state.theme}`)
      // A save from before this tune was approved has no form history.
      // Only the incoming side of a new-tune handoff is still in its pickup.
      const pickup = state === position.now && !position.same && position.progress < 1
      const side = this.score(track, pickup ? state.beat : 0)
      side.restore(state)
      return side
    }
    const now = score(position.now), old = score(position.old)
    const { progress, length, same, bpm } = position
    Object.assign(this, { now, old, route: position.route, nowTheme: position.now?.theme ?? null, oldTheme: position.old?.theme ?? null, progress, length, same, bpm })
  }

  advance(): MedleyFrame<T> {
    const { progress, same, route } = this
    const old = this.busy ? this.old?.advance(this.oldTheme) ?? null : null
    const now = this.now?.advance(this.nowTheme) ?? null
    this.progress = Math.min(1, progress + STEP / this.length)
    // A fractional pickup must finish before the opening downbeat.
    if (route && this.progress > 1 - 1e-9) this.progress = 1
    this.bpm = old && now ? old.bpm + (now.bpm - old.bpm) * progress : now?.bpm ?? old?.bpm ?? this.bpm
    if (!this.busy) { this.old = null; this.route = undefined }
    const bpm = this.bpm || 100
    return { old, now, progress, same, ...(route && { route }), bpm, second: 60 / bpm }
  }
}

/** The public event and playback decisions shared by the table, music lab, and headless callers. */
export class MusicTiming<T extends TrackTiming> {
  private at = 0
  get nextStep() { return this.at }
  private input: Now | null = null
  private playing: string | null = null
  private pending: { theme: string | null; track: T | null } | null = null

  private style: TimingStyle<T>
  private seed?: string
  private memory?: MusicMemory
  private callback?: Callback & { start: number }
  private ended = false
  readonly medley = new MedleyTiming<T>((track, beat) => {
    const preview = REVIEW_ONLY.has(variationTune(track))
    return new ScoreTiming(track, beat, this.seed, this.style.fixedArrangement || (preview && !this.style.previewVariations))
  })

  constructor(style: TimingStyle<T>, seed?: string) {
    this.style = style
    this.seed = seed
    if (seed !== undefined) this.memory = new MusicMemory()
  }

  cue(event: MusicCue) {
    if (!this.memory) return
    if (!this.memory.observe(event, this.at * STEP)) return
    if (event.kind === 'reset') {
      this.ended = false
      this.callback = undefined
    } else if (this.callback?.seat === event.seat && (event.kind === 'replace' || event.kind === 'lead' && event.tune !== this.callback.tune)) {
      this.callback = undefined
    }
    if (event.kind === 'winner') {
      this.callback = undefined
      this.callbacks()
    }
  }

  private callbacks() {
    if (!this.memory) return
    const beat = this.at * STEP, score = this.medley.now
    if (this.callback && beat - this.callback.start >= MESH) {
      if (this.callback.kind === 'winner') this.pending = this.destination(this.style.waiting ?? null)
      this.callback = undefined
    }
    const busy = !!this.callback || this.medley.busy || !!this.pending || !score?.over || score.beat % BAR !== 0
    // A section starts at the score's downbeat, which can follow a pickup or a handoff.
    const sectionStart = beat - (score?.beat ?? 0) % SECTION
    const cue = this.memory.poll(beat, busy, score?.track.tune ?? null, sectionStart, this.input?.seat)
    if (!cue) return
    if (cue.kind === 'winner') {
      const track = cue.theme && this.find(cue.theme)
      if (!track || !cue.theme) return
      this.ended = true
      this.playing = cue.theme
      this.pending = null
      this.medley.reprise(track, cue.theme)
    }
    this.callback = { ...cue, start: beat }
  }

  get currentCue() { return this.callback?.kind }
  get silent() { return !this.medley.now && !this.medley.busy && !this.pending }

  /** Returns whether the requested theme changed. A first observation does not replay previous attacks. */
  follow(input: Now, starting = false) {
    if (this.ended) return false
    const previous = this.input
    this.input = publicInput(input)
    if (previous && input.attacks > previous.attacks) this.medley.now?.attack()
    const changed = input.theme !== previous?.theme
    if (changed) {
      this.pending = input.theme === this.playing ? null : this.destination(input.theme)
      if (starting) this.turn()
    }
    this.tell()
    return changed
  }

  /** While playing, await the end of a handoff, the attack tail, and local readiness. At startup the first handoff can be staged before loading. */
  turn(ready?: (track: T | null) => boolean) {
    this.callbacks()
    const { pending, medley } = this
    if (!pending) return
    if (ready && (medley.busy || (medley.now && !medley.now.over && !medley.goesOn(pending.track) && !this.style.atOnce) || !ready(pending.track))) return
    this.pending = null
    this.playing = pending.theme
    medley.cross(pending.track, pending.theme, this.seed !== undefined, this.style.outgoingTrack)
    if (!this.ended) this.tell()
  }

  advance() {
    const frame = this.medley.advance(), cue = this.callback
    if (cue && frame.now && cue.tune === frame.now.track.tune &&
        (cue.kind === 'winner' || this.medley.now?.over && (this.input?.seat === undefined || this.input.seat === cue.seat))) {
      frame.now.callback = { ...cue, offset: this.at * STEP - cue.start }
    }
    return { at: this.at++, ...frame }
  }

  /** Apply the inputs dated for this step in their given order. */
  applyEvents(events: readonly MusicEvent[]) {
    for (const event of events) if (event.at === this.at) {
      this.follow(event.input)
      for (const cue of event.cues ?? []) this.cue(cue)
    }
  }

  /** Apply events, then plan with all tracks ready. */
  step(events: readonly MusicEvent[] = []) {
    this.applyEvents(events)
    this.turn(() => true)
    return this.advance()
  }

  save(): MusicPosition {
    const { at, input, playing, pending, medley } = this
    const adaptive = this.memory && { seed: this.seed!, memory: this.memory.save(), callback: this.callback, ended: this.ended }
    return { ...(adaptive && { adaptive }), version: 1, at, input: input && publicInput(input), playing, pending: pending && { theme: pending.theme }, medley: medley.save() }
  }

  restore(position: MusicPosition) {
    if (position.version !== 1) throw new Error(`Unsupported music position version: ${position.version}`)
    const { at, input, playing, pending } = position
    const { adaptive } = position
    this.seed = adaptive?.seed
    this.memory = adaptive && new MusicMemory()
    if (adaptive) this.memory!.restore(adaptive.memory)
    this.callback = adaptive?.callback
    this.ended = adaptive?.ended ?? false
    const destination = pending && this.destination(pending.theme)
    this.medley.restore(position.medley, theme => this.find(theme))
    Object.assign(this, { at, input: input && publicInput(input), playing, pending: destination })
  }

  private motifs = new WeakMap<T, T>()

  private find(theme: string) {
    const track = this.style.find(theme)
    if (!track || this.seed === undefined || this.style.fixedArrangement || !this.style.motif) return track
    let voiced = this.motifs.get(track)
    if (!voiced) {
      voiced = this.style.motif(track, theme)
      this.motifs.set(track, voiced)
    }
    return voiced
  }

  private destination(theme: string | null) { return { theme, track: theme === null ? null : this.find(theme) } }

  private tell() {
    const { input, playing, medley: { now } } = this
    if (!now || !input) return
    const mine = input.theme !== null && playing !== null && this.style.tuneOf(input.theme) === this.style.tuneOf(playing)
    now.fighting = mine && input.fighting
    now.low = mine && input.low
    now.heat = input.heat
  }
}
