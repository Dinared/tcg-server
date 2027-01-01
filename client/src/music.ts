import { BAR, MedleyTiming, MusicTiming, ScoreTiming, STEP, handoffGain, isPercussion, modeGain, type MedleyFrame, type Mode, type MusicEvent, type MusicPosition, type Now, type ScoreFrame, type TimingStyle, type TrackTiming } from '../../shared/music.ts'
import type { MusicCue } from '../../shared/musicMemory.ts'
import { maxBeatsPerSecond } from '../../shared/harmony.ts'
import { vary } from './musicVariation.ts'
import { options } from './options.ts'
import { pokemonTiming } from '../../plugins/pokemon/music.ts'
import { MusicOutput, type Release } from './musicOutput.ts'
import type { MusicSync } from './musicSync.ts'

export { AFTER, FAST, FULL, MESH, slowest, type Mode, type Now } from '../../shared/music.ts'
export { mood } from '../../plugins/pokemon/music.ts'

/** What plays, the beat it begins at, how many beats it lasts, the note as MIDI counts them, and how loud it is, 0 to 1. */
export type Tone = [part: string, at: number, beats: number, note: number, loud: number]
/** Both versions have the same bars, so one can go on where the other was. */
export interface Track extends TrackTiming { /** Rounder sounds, for tracks that are harsh without. */ warm?: boolean; /** The part of the time the wave of the melody is high. */ duty?: number; /** Keep the same lead voice across both mode mixes. */ leadSound?: Pick<Track, 'warm' | 'duty'>; /** Speed and sound of the calm version, where they are not those of the fight. */ calm?: Pick<Track, 'bpm' | 'warm' | 'duty'>; pace?: [number, number]; /** Who plays which part, for music with real instruments. */ band?: Record<Mode, Band>; idle: Tone[]; combat: Tone[] }

/** An instrument in a part, by the name of its recording. */
export interface Player { of: string; /** Steps up or down. */ up?: number; loud: number; /** -1, left, to 1. */ pan?: number; /** How much of it goes into the hall, 0 to 1. */ hall?: number; /** Seconds to swell and to die away. */ rise?: number; fall?: number; /** Part of the length of a note it is held. */ hold?: number; /** Highest frequency that comes through. */ dull?: number; /** Begins so many steps away from the note, and is there after so many seconds or at its end. */ slide?: readonly [steps: number, seconds: number]; /** Beat of each note and semitones to glide at its end. */ glides?: ReadonlyMap<number, number>; /** How far a held note rocks, in hundredths of a step. */ sway?: number }
export type Band = Record<string, Player[]>
/** What plays the tones of a track. */
export interface Instruments { play(m: Mode, tone: Tone, t: number, second: number): void; release(group: Release, end: number, start?: number): void; hush(): void; leave(done?: () => void): void }
/** The music of a game: its themes, and what they are played with. */
export interface Style extends TimingStyle<Track> { instruments(c: BaseAudioContext, out: AudioNode, track: Track, routed?: boolean): Instruments; /** Whether everything for a track is loaded. Begins to load it otherwise. */ ready?(c: BaseAudioContext, track: Track): boolean }

/** Music is planned this many seconds ahead, so that a busy page does not make it stumble: more where the page is often busy. */
const AHEAD = [0.2, 1]
const LEVEL: Record<Mode, number> = { idle: 0.8, combat: 0.95 }
/** What is left of the music while somebody speaks. */
const UNDER = 0.35

/** An instrument of its own while a Pokémon is close to being beaten: a nervous knocking on the root of each bar, twice as busy in a fight. */
export function alarm(t: Track, mode: Mode, bar: number): Tone[] {
  const bass = t.combat.filter(e => e[0] === 'bass' && e[1] < bar + BAR), root = bass.find(e => e[1] >= bar) ?? bass.at(-1); if (!root) return []
  const n = 72 + root[3] % 12, at = mode === 'idle' ? [[0, 0], [0.5, 0], [2, 0], [2.5, 7]] : [[0, 0], [0.5, 0], [1, 7], [1.5, 0], [2, 0], [2.5, 0], [3, 7], [3.5, 12]]
  return at.map(([q, up]): Tone => ['alarm', bar + q, 0.4, n + up, q % 2 ? 0.75 : 1])
}

export interface Sound { mode: Mode; tone: Tone }
const softer = (list: Sound[], by: (part: string) => number) => list.flatMap(({ mode, tone }): Sound[] => { const k = by(tone[0]); return k > 0.03 ? [{ mode, tone: [tone[0], tone[1], tone[2], tone[3], tone[4] * k] }] : [] })

function renderScore(frame: ScoreFrame<Track>): Sound[] {
  const { fear, mix, callback } = frame
  const track = frame.variation ? vary(frame.track, frame.variation) : frame.track
  // A returning lead recalls two bars of the opening with the current band.
  // The score clock keeps running underneath, including throughout evolutions.
  const beat = callback?.kind === 'return' ? callback.offset : frame.beat
  const bar = Math.floor(beat / BAR) * BAR
  const due = (mode: Mode, more: Tone[]) => [...track[mode], ...more].filter(e => e[1] >= beat - 1e-6 && e[1] < beat + STEP - 1e-6).map((tone): Sound => ({ mode, tone }))
  const sounds = (['idle', 'combat'] as const).flatMap(mode => {
    if (mode === 'idle' ? mix === 1 : mix === 0) return []
    return softer(due(mode, fear ? alarm(track, mode, bar) : []), part => modeGain(frame, mode, part))
  })
  if (callback?.kind === 'commander') {
    // Reinforce the call with combat percussion even when the lead is calm.
    const parts = ['drum', 'timpani', 'rally', 'motif']
    sounds.push(...softer(due('combat', []), part => parts.includes(part) ? 0.3 * callback.intensity * (1 - mix) : 0))
  }
  if (callback?.kind === 'return' || callback?.kind === 'winner') {
    // Bring the recalled melody forward by thinning the accompaniment.
    return softer(sounds, part => ['lead', 'lead2', 'leadB'].includes(part) ? 1 : 0.55)
  }
  return sounds
}

/** Render the two sides planned by the shared timeline with their local notes. */
export function renderMedley(frame: MedleyFrame<Track>): { sounds: (Sound & { track: Track })[]; second: number } {
  const sounds = (['old', 'now'] as const).flatMap(side => {
    const score = frame[side]
    if (!score) return []
    const notes = renderScore(score)
    return (frame.progress < 1 ? softer(notes, part => handoffGain(frame, side, part)) : notes).map(sound => ({ ...sound, track: score.track }))
  })
  const { route, now } = frame
  if (now && route && route.kind !== 'stagger') {
    const { track, beat } = now
    const mode = now.mix < 0.5 ? 'idle' : 'combat'
    const remaining = (route.resume || track.len) - beat
    // Even a rest in both drum charts should carry the beat through the break.
    if (remaining > 0 && beat % 1 === 0 && !sounds.some(s => isPercussion(s.tone[0]))) {
      sounds.push({ track, mode, tone: [track.band ? 'drum' : 'k', beat, 0.25, 0, 0.55] })
    }
    if (frame.progress === 0 && route.note !== undefined) {
      sounds.push({ track, mode, tone: ['lead', beat, Math.min(BAR, remaining - 0.5), route.note, 0.6] })
    }
  }
  return { sounds, second: frame.second }
}

/** One theme as it is played: how much of the fight is in it, how fast it is, and with what. */
export class Score extends ScoreTiming<Track> {
  /** Goes on in the same place with other instruments. */
  with(track: Track) { const score = new Score(track); score.restore(this.save()); return score }

  /** What sounds in the next step, and how many beats a minute it has. */
  step(): { sounds: Sound[]; bpm: number } {
    const frame = this.advance()
    return { sounds: renderScore(frame), bpm: frame.bpm }
  }
}

/** Turns one theme into another while both run on the same beat. */
export class Medley extends MedleyTiming<Track, Score> {
  constructor() { super((track, beat) => new Score(track, beat)) }

  /** What to play next, from which of the two, and how many seconds a beat lasts. */
  step() { return renderMedley(this.advance()) }
}

interface Voice { /** A pulse wave that is high for this part of the time. */ duty?: number; loud: number; rise?: number; fall?: number; /** What is left of the loudness at the end. */ sag?: number; cut?: number; echo?: boolean; vibrato?: number; pan?: number }
/** The sounds of an old handheld: pulse waves, a triangle and noise. */
export class Synth implements Instruments {
  private sound: Record<Mode, Pick<Track, 'warm' | 'duty'>>
  private leadSound: Track['leadSound']
  private output: MusicOutput<{ bus: Record<Mode, GainNode>; echo?: DelayNode }>
  private hissing: AudioBuffer
  private waves = new Map<number, PeriodicWave>()
  private live = new Set<AudioScheduledSourceNode>()

  private c: BaseAudioContext

  constructor(c: BaseAudioContext, out: AudioNode, track: Track, routed = false) {
    this.c = c
    this.sound = { idle: track.calm ?? track, combat: track }
    this.leadSound = track.leadSound
    this.hissing = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.hissing.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.output = new MusicOutput(c, out, gate => {
      const bus = { idle: new GainNode(c, { gain: LEVEL.idle }), combat: new GainNode(c, { gain: LEVEL.combat }) }
      for (const b of Object.values(bus)) b.connect(gate)
      return { bus }
    }, routed)
  }
  private delay(out: AudioNode) {
    const c = this.c
    const echo = new DelayNode(c, { delayTime: 0.38, maxDelayTime: 1 })
    const again = new GainNode(c, { gain: 0.32 }), dull = new BiquadFilterNode(c, { type: 'lowpass', frequency: 1700 })
    echo.connect(dull).connect(again).connect(echo)
    dull.connect(new GainNode(c, { gain: 0.5 })).connect(out)
    return echo
  }
  private pulse(duty: number) {
    let w = this.waves.get(duty); if (w) return w
    const re = new Float32Array(48), im = new Float32Array(48); for (let k = 1; k < 48; k++) re[k] = 2 / (k * Math.PI) * Math.sin(Math.PI * k * duty)
    this.waves.set(duty, w = this.c.createPeriodicWave(re, im)); return w
  }
  private run(n: AudioScheduledSourceNode, from: number, to: number) { this.live.add(n); n.onended = () => this.live.delete(n); n.start(from); n.stop(to) }
  /** Nothing more comes from it once what it has begun is over. */
  leave(done?: () => void) { setTimeout(() => { this.hush(); done?.() }, 6000) }
  release(group: Release, end: number, start?: number) { this.output.release(group, end, start) }
  hush() { for (const n of this.live) n.stop(); this.live.clear(); this.output.clear() }

  private tone(m: Mode, part: string, t: number, d: number, note: number, { duty, loud, rise = 0.004, fall = 0.03, sag = 1, cut, echo, vibrato, pan = 0 }: Voice) {
    const sound = part === 'lead' || part === 'lead2' ? this.leadSound ?? this.sound[m] : this.sound[m]
    if (sound.warm && duty) { duty = 0.5; cut = Math.min(cut ?? 2000, 2000); rise = Math.max(rise, 0.014); fall = Math.max(fall, 0.07); loud *= 0.9 }
    const c = this.c, o = new OscillatorNode(c, { type: 'triangle', frequency: 440 * 2 ** ((note - 69) / 12) }), g = new GainNode(c, { gain: 0 }), p = new StereoPannerNode(c, { pan }), end = t + Math.max(d, rise + 0.01), off = end + fall + 0.02
    if (duty) o.setPeriodicWave(this.pulse(duty))
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.linearRampToValueAtTime(loud * sag, end); g.gain.linearRampToValueAtTime(0, end + fall)
    const from: AudioNode = cut ? o.connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: cut })) : o
    const output = this.output.forPart(part)
    from.connect(g).connect(p).connect(output.bus[m])
    if (echo) p.connect(output.echo ??= this.delay(output.bus.idle))
    if (vibrato && d > 0.45) { const v = new OscillatorNode(c, { frequency: 5.5 }), deep = new GainNode(c, { gain: 0 }); deep.gain.setValueAtTime(0, t + 0.25); deep.gain.linearRampToValueAtTime(vibrato, t + 0.5); v.connect(deep).connect(o.detune); this.run(v, t, off) }
    this.run(o, t, off)
  }
  private fading(m: Mode, part: string, from: AudioNode, t: number, d: number, loud: number) { const g = new GainNode(this.c, { gain: 0 }); g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.0005, t + d); from.connect(g).connect(this.output.forPart(part).bus[m]) }
  private hiss(m: Mode, part: string, t: number, d: number, loud: number, type: BiquadFilterType, frequency: number) {
    const s = new AudioBufferSourceNode(this.c, { buffer: this.hissing, loop: true }); this.fading(m, part, s.connect(new BiquadFilterNode(this.c, { type, frequency })), t, d, loud); this.run(s, t, t + d + 0.02)
  }
  private drop(m: Mode, part: string, t: number, from: number, to: number, d: number, loud: number) {
    const o = new OscillatorNode(this.c); o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + d * 0.6); this.fading(m, part, o, t, d, loud); this.run(o, t, t + d + 0.02)
  }
  /** `t` is when, `second` how long a beat lasts. */
  play(m: Mode, [part, , beats, n, v]: Tone, t: number, second: number) {
    const d = beats * second, duty = (this.leadSound ?? this.sound[m]).duty ?? 0.25
    switch (part) {
      case 'lead': return this.tone(m, part, t, d * 0.94, n, { duty, loud: 0.15 * v, sag: 0.7, vibrato: 9 })
      case 'harm': return this.tone(m, part, t, d * 0.9, n, { duty: 0.5, loud: 0.075 * v, sag: 0.6, pan: -0.3 })
      case 'extra': return this.tone(m, part, t, d * 0.9, n, { duty: 0.125, loud: 0.075 * v, sag: 0.6, pan: 0.35 })
      case 'bass': this.tone(m, part, t, d * 0.9, n, { loud: 0.27 * v, sag: 0.8 }); return this.tone(m, part, t, d * 0.9, n, { duty: 0.5, loud: 0.05 * v, sag: 0.5, cut: 900 })
      case 'lead2': return this.tone(m, part, t, d * 0.94, n, { duty, loud: 0.15 * v, rise: 0.008, fall: 0.08, sag: 0.6, cut: 2400, echo: true, vibrato: 8 })
      case 'harm2': return this.tone(m, part, t, d * 0.7, n, { duty: 0.5, loud: 0.07 * v, fall: 0.05, sag: 0.4, cut: 1500, pan: -0.3 })
      case 'bass2': return this.tone(m, part, t, d * 0.85, n, { loud: 0.27 * v, rise: 0.006, sag: 0.6 })
      case 'pad': return this.tone(m, part, t, d, n, { duty: 0.5, loud: 0.034 * v, rise: 0.5, fall: 0.7, cut: 750, pan: (n % 3 - 1) * 0.4 })
      // A thin bell: the note, and above it one that fits badly
      case 'alarm': this.tone(m, part, t, 0.1, n, { duty: 0.125, loud: 0.15 * v, rise: 0.002, fall: 0.12, sag: 0.35 }); return this.tone(m, part, t, 0.06, n + 19, { loud: 0.08 * v, rise: 0.002, fall: 0.1, sag: 0.3 })
      // Drums: kick, tom, snare, rim, closed and open hi-hat, crash
      case 'k': return this.drop(m, part, t, 150, 45, 0.17, 0.42 * v)
      case 't': return this.drop(m, part, t, 210, 85, 0.2, 0.3 * v)
      case 's': this.hiss(m, part, t, 0.14, 0.2 * v, 'highpass', 1300); return this.drop(m, part, t, 230, 140, 0.08, 0.13 * v)
      case 'r': return this.hiss(m, part, t, 0.05, 0.12 * v, 'bandpass', 1900)
      case 'h': return this.hiss(m, part, t, 0.035, 0.1 * v, 'highpass', 7500)
      case 'o': return this.hiss(m, part, t, 0.16, 0.085 * v, 'highpass', 6500)
      case 'c': return this.hiss(m, part, t, 0.9, 0.13 * v, 'highpass', 4500)
    }
  }
}

/** The music of Pokémon. */
export const HANDHELD: Style = { ...pokemonTiming, instruments: (c, out, track, routed) => new Synth(c, out, track, routed) }

type SharedPlayback = Pick<MusicSync<Track>, 'next' | 'recover' | 'recovering' | 'activeTracks'>

/** Plays the theme of whoever has the turn: calmer most of the time, and in full in a fight. */
export class Music {
  private ctx: AudioContext | null = null; private out: GainNode | null = null; private synths = new Map<Track, Instruments>(); private timing: MusicTiming<Track>
  private at = 0; private ahead = AHEAD[0]; private woke = 0; private timer = 0; private under = false; private closed = false
  private sync: SharedPlayback | null = null
  private entry: GainNode | null = null
  private audioBlocked = false
  private awaitingDownbeat = false
  private wake = () => {
    if (this.sync && this.timer && !document.hidden && this.ctx?.state !== 'running') this.resume()
    this.go()
  }
  private style: Style
  private routed: boolean
  private bassReleased = false
  private script?: { events: readonly MusicEvent[]; appliedAt?: number }
  private retiring = new Set<Instruments>()
  /** Where in which track it is, or null while nothing plays. */
  get place() { const s = this.timing.medley.now; return s && this.timer ? { track: s.track, beat: s.beat, mix: s.mix, variation: s.variation, cue: this.timing.currentCue, route: this.timing.medley.handoff?.kind } : null }
  constructor(style: Style = HANDHELD, seed?: string) {
    this.style = style; this.timing = new MusicTiming(style, seed); this.routed = seed !== undefined
    // Browsers stay silent until the first click on a page.
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, this.wake); document.addEventListener('visibilitychange', this.wake)
  }
  reset(seed: string) {
    this.stop()
    this.hush()
    for (const y of this.synths.values()) this.retire(y)
    this.synths.clear()
    this.timing = new MusicTiming(this.style, seed)
    this.script = undefined
    this.routed = true
  }
  save() { return this.timing.save() }
  /** Resume a saved position with optional inputs dated in absolute steps. */
  restore(position: MusicPosition, events: readonly MusicEvent[] = []) {
    const timing = new MusicTiming(this.style)
    timing.restore(position)
    this.stop()
    this.hush()
    for (const y of this.synths.values()) this.retire(y)
    this.synths.clear()
    this.timing = timing
    this.script = events.length ? { events } : undefined
    this.routed = !!position.adaptive || !!position.medley.route
    this.go()
  }
  cue(event: MusicCue) { this.timing.cue(event); this.go() }
  follow(now: Now) {
    if (this.timing.follow(now, !this.timer)) this.go()
  }
  /** Switch between a room's shared timeline and local playback. */
  useSync(sync: SharedPlayback | null) {
    if (this.sync === sync) return
    this.stop()
    this.hush()
    this.synths.clear()
    this.sync = sync
    this.awaitingDownbeat = !!sync
    this.setEntry(sync ? 0 : 1)
    this.go()
  }
  updateSync() { this.go() }
  private loaded(track: Track | null | undefined) { return !track || !this.ctx || (this.style.ready?.(this.ctx, track) ?? true) }
  private loud() { return options.music * (this.under ? UNDER : 1) }
  /** Goes on from another beat of the track. */
  seek(beat: number) { const s = this.timing.medley.now; if (!s) return; s.seek(beat); this.hush() }
  /** After a change of the volume. Shared playback keeps its position through mute. */
  volume() { if (this.ctx) this.out!.gain.setTargetAtTime(this.loud(), this.ctx.currentTime, 0.05); this.go() }
  /** Makes way for somebody who speaks. */
  duck(on: boolean) { if (on === this.under) return; this.under = on; if (this.ctx) this.out!.gain.setTargetAtTime(this.loud(), this.ctx.currentTime, on ? 0.08 : 0.6) }
  private get silent() { return this.timing.silent }
  private go() {
    if (this.closed || document.hidden || !this.sync && (this.silent || !options.music)) return this.stop()
    if (this.timer || navigator.userActivation && !navigator.userActivation.hasBeenActive) return
    if (!this.ctx) {
      const c = this.ctx = new AudioContext()
      this.out = new GainNode(c, { gain: this.loud() })
      this.entry = new GainNode(c, { gain: this.sync ? 0 : 1 })
      this.entry.connect(this.out).connect(new DynamicsCompressorNode(c, { threshold: -8, ratio: 8, attack: 0.003, release: 0.15 })).connect(c.destination)
    }
    this.resume()
    this.at = this.ctx.currentTime + 0.1; this.woke = performance.now()
    this.timer = window.setInterval(() => this.plan(), 25)
  }
  private resume() { void this.ctx?.resume().catch(() => {}) }
  private setEntry(level: number, at?: number) {
    if (!this.entry || !this.ctx) return
    const { currentTime } = this.ctx, { gain } = this.entry
    gain.cancelScheduledValues(currentTime)
    gain.setValueAtTime(at === undefined ? level : 0, currentTime)
    if (at !== undefined) {
      gain.setValueAtTime(0, at)
      gain.linearRampToValueAtTime(level, at + 0.12)
    }
  }
  private plan() {
    const c = this.ctx!, woke = performance.now(), gap = (woke - this.woke) / 1000; this.woke = woke
    if (this.sync) return this.planShared(woke / 1000, gap)
    this.ahead = Math.min(AHEAD[1], Math.max(AHEAD[0], this.ahead * 0.999, gap * 1.5))
    // After a pause, such as a computer that slept, it goes on from now and does not catch up.
    if (this.at < c.currentTime) this.at = c.currentTime + 0.05
    while (this.at < c.currentTime + this.ahead) {
      const script = this.script
      if (script && script.appliedAt !== this.timing.nextStep) {
        script.appliedAt = this.timing.nextStep
        this.timing.applyEvents(script.events)
      }
      this.timing.turn(track => this.loaded(track)); if (this.silent) return this.stop()
      if (!this.loaded(this.timing.medley.now?.track) || !this.loaded(this.timing.medley.outgoing)) { this.at = c.currentTime + 0.1; return }
      const frame = this.timing.advance()
      this.play(frame, this.at, this.timing.medley.busy)
      this.at += STEP * frame.second
    }
    if (!this.timing.medley.busy) for (const [t, y] of this.synths) if (t !== this.timing.medley.now?.track) { this.retire(y); this.synths.delete(t) }
  }
  private recover() {
    this.sync?.recover()
    this.waitForDownbeat()
  }
  private waitForDownbeat() {
    if (this.awaitingDownbeat) return
    this.awaitingDownbeat = true
    this.setEntry(0)
    this.hush()
  }
  private planShared(localTime: number, gap: number) {
    const sync = this.sync!, c = this.ctx!
    const blocked = c.state !== 'running'
    if (blocked && !this.audioBlocked || gap > 0.25) this.recover()
    this.audioBlocked = blocked
    if (blocked) return

    const anchor = { localTime, audioTime: c.currentTime }
    for (let next; (next = sync.next(anchor, AHEAD[0], track => this.loaded(track)));) {
      const { frame, at, fade, busy } = next
      if (fade) {
        this.waitForDownbeat()
        this.awaitingDownbeat = false
        this.setEntry(1, Math.max(at, c.currentTime))
      }
      this.play(frame, at, busy)
    }
    if (sync.recovering) this.waitForDownbeat()
    for (const [track, instruments] of this.synths) if (!sync.activeTracks.includes(track)) {
      this.retire(instruments)
      this.synths.delete(track)
    }
  }
  private play(frame: MedleyFrame<Track>, at: number, busy: boolean) {
    const c = this.ctx!, { old, progress, route } = frame
    const { sounds, second } = renderMedley(frame)
    const outgoing = old && this.synths.get(old.track)
    if (!route || progress === 0) this.bassReleased = false
    if (route?.kind === 'stagger' && progress >= 0.5 && !this.bassReleased) {
      outgoing?.release('bass', at)
      this.bassReleased = true
    } else if (route && route.kind !== 'stagger' && progress === 0 && outgoing && old && frame.now) {
      // Only percussion and a compatible shared tone can enter during the bridge.
      // Let the last chord decay into that space, even if the pickup accelerates.
      const { track, beat } = frame.now
      const remaining = (route.resume || track.len) - beat
      const fastest = Math.max(maxBeatsPerSecond(old.track), maxBeatsPerSecond(track))
      // Leave a little headroom for the shared clock's deadline corrections.
      const fade = Math.min(1.5 * second, 0.9 * remaining / fastest)
      outgoing.release('pitch', at + fade, at)
    }
    for (const { track, mode, tone } of sounds) {
      const offset = tone[1] % STEP
      const when = at + (offset > STEP - 1e-6 ? 0 : offset) * second
      if (this.sync && when < c.currentTime) continue
      let instruments = this.synths.get(track)
      if (!instruments) this.synths.set(track, instruments = this.style.instruments(c, this.entry!, track, this.routed || !!this.sync))
      instruments.play(mode, tone, when, second)
    }
    if (route?.kind === 'stagger' && !busy) outgoing?.release('pitch', at + STEP * second)
  }
  private retire(y: Instruments) {
    this.retiring.add(y)
    y.leave(() => this.retiring.delete(y))
  }
  private hush() {
    for (const y of this.synths.values()) y.hush()
    for (const y of this.retiring) y.hush()
    this.bassReleased = false
  }
  private stop() {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = 0
    if (this.sync) this.recover()
    else if (!this.silent) this.hush()
  }
  close() {
    if (this.closed) return; this.closed = true; this.stop(); this.hush(); void this.ctx?.close(); for (const e of ['pointerdown', 'keydown']) removeEventListener(e, this.wake); document.removeEventListener('visibilitychange', this.wake)
  }
}
