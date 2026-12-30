import { type Field, slotOf, vitalsOf } from '../../shared/ours.ts'
import type { Ours } from '../../shared/ours.ts'
import type { CardView } from '../../shared/types.ts'
import { TABLE } from '../../shared/zones.ts'
import { options } from './options.ts'
import { trackNamed, tuneOf } from './themes.ts'

/** What plays, the beat it begins at, how many beats it lasts, the note as MIDI counts them, and how loud it is, 0 to 1. */
export type Tone = [part: string, at: number, beats: number, note: number, loud: number]
export type Mode = 'idle' | 'combat'
/** Both versions have the same bars, so one can go on where the other was. */
export interface Track { /** In beats. */ len: number; /** Of the fight. */ bpm: number; /** Rounder sounds, for tracks that are harsh without. */ warm?: boolean; /** The part of the time the wave of the melody is high. */ duty?: number; /** Tracks with the same one have the same melody, or stages of it over the same chords. */ tune?: string; /** Speed and sound of the calm version, where they are not those of the fight. */ calm?: Pick<Track, 'bpm' | 'warm' | 'duty'>; /** Beats a minute of the calm version with nothing on the field and with all that counts, where they do not follow from the fight. */ pace?: [number, number]; /** Who plays which part, for music with real instruments. */ band?: Record<Mode, Band>; idle: Tone[]; combat: Tone[] }

/** An instrument in a part, by the name of its recording. */
export interface Player { of: string; /** Steps up or down. */ up?: number; loud: number; /** -1, left, to 1. */ pan?: number; /** How much of it goes into the hall, 0 to 1. */ hall?: number; /** Seconds to swell and to die away. */ rise?: number; fall?: number; /** Part of the length of a note it is held. */ hold?: number; /** Highest frequency that comes through. */ dull?: number; /** Begins so many steps away from the note, and is there after so many seconds or at its end. */ slide?: readonly [steps: number, seconds: number]; /** How far a held note rocks, in hundredths of a step. */ sway?: number }
export type Band = Record<string, Player[]>
/** What plays the tones of a track. */
export interface Instruments { play(m: Mode, tone: Tone, t: number, second: number): void; hush(): void; leave(): void }
/** The music of a game: its themes, and what they are played with. */
export interface Style { find(theme: string): Track | null; tuneOf(theme: string): string; instruments(c: BaseAudioContext, out: AudioNode, track: Track): Instruments; /** Whether everything for a track is loaded. Begins to load it otherwise. */ ready?(c: BaseAudioContext, track: Track): boolean; /** Another theme does not wait until the fight is over. */ atOnce?: true }

const BAR = 4
/** Beats that are planned at once. */
const STEP = 0.125
/** Music is planned this many seconds ahead, so that a busy page does not make it stumble: more where the page is often busy. */
const AHEAD = [0.2, 1]
/** Beats from the calm version to the fight and back, both heard at once meanwhile. */
const RISE = 4, FALL = 8
/** Beats that one theme takes to turn into another. */
export const MESH = 8
/** Beats of the fight after an attack. An attack ends the turn, so without them it would hardly be heard. */
export const AFTER = 12
/** So many cards on the field that count make the calm version as fast as it gets, which is this part of the speed of the fight. */
export const FULL = 14, FAST = 0.96
/** Beats a minute of the calm version with nothing on the field: about 99, a little more or less with the speed of the fight. */
export const slowest = (bpm: number) => 99 + (bpm - 164) / 4
/** Below 1 the first cards count for more than the later ones. */
const EARLY = 0.65
/** How much of the way from slow to fast it can go in one beat. */
const SHIFT = 0.04
/** An Active Pokémon with this part of its HP or less is close to being beaten. */
const WEAK = 1 / 3
const LEVEL: Record<Mode, number> = { idle: 0.8, combat: 0.95 }
/** What is left of the music while somebody speaks. */
const UNDER = 0.35

/** How far the game has come, 0 to 1, by the Energy and evolutions all players have in play, and whether the Active Pokémon of this player is close to being beaten. */
export function mood(ours: Ours | null, views: CardView[], seat: number, place: Field['seat']): { heat: number; low: boolean } {
  const lying = views.filter(v => v.zone === TABLE && v.faceUp && v.front), n = lying.filter(v => v.front!.kind === 'evolution' || v.front!.kind === 'energy' && v.on).length
  const low = !!ours?.texts && lying.some(v => {
    const left = v.holder === seat && !v.on ? vitalsOf(ours, v) : null
    return !!left && Number(left.health) <= Number(v.front!.vitals!.health) * WEAK && slotOf({ ours, me: seat, seat: place }, v) === ours.texts!.active
  })
  return { heat: Math.min(1, n / FULL), low }
}
/** An instrument of its own while a Pokémon is close to being beaten: a nervous knocking on the root of each bar, twice as busy in a fight. */
export function alarm(t: Track, mode: Mode, bar: number): Tone[] {
  const bass = t.combat.filter(e => e[0] === 'bass' && e[1] < bar + BAR), root = bass.find(e => e[1] >= bar) ?? bass.at(-1); if (!root) return []
  const n = 72 + root[3] % 12, at = mode === 'idle' ? [[0, 0], [0.5, 0], [2, 0], [2.5, 7]] : [[0, 0], [0.5, 0], [1, 7], [1.5, 0], [2, 0], [2.5, 0], [3, 7], [3.5, 12]]
  return at.map(([q, up]): Tone => ['alarm', bar + q, 0.4, n + up, q % 2 ? 0.75 : 1])
}

export interface Sound { mode: Mode; tone: Tone }
/** Melody, drums, bass and the rest change places one after the other. */
const GROUP: Record<string, 'tune' | 'drums' | 'bass'> = { lead: 'tune', lead2: 'tune', extra: 'tune', leadB: 'tune', duet: 'tune', motif: 'tune', alarm: 'tune', bass: 'bass', bass2: 'bass', k: 'drums', t: 'drums', s: 'drums', r: 'drums', h: 'drums', o: 'drums', c: 'drums', drum: 'drums', timpani: 'drums' }
const toward = (from: number, to: number, by: number) => from + Math.max(-by, Math.min(by, to - from)), part = (from: number, to: number, x: number) => Math.max(0, Math.min(1, (x - from) / (to - from)))
const softer = (list: Sound[], by: (part: string) => number) => list.flatMap(({ mode, tone }): Sound[] => { const k = by(tone[0]); return k > 0.03 ? [{ mode, tone: [tone[0], tone[1], tone[2], tone[3], tone[4] * k] }] : [] })

/** One theme as it is played: how much of the fight is in it, how fast it is, and with what. */
export class Score {
  beat: number; fighting = false; heat = 0; low = false
  /** From 0, calm, to 1, the fight. */
  mix = 0
  private left = 0; private now: number | null = null; private fear = 0; readonly track: Track
  constructor(track: Track, beat = 0) { this.track = track; this.beat = beat }
  /** Goes on in the same place with other instruments. */
  with(track: Track) { const s = new Score(track, this.beat); s.fighting = this.fighting; s.heat = this.heat; s.low = this.low; s.mix = this.mix; s.left = this.left; s.now = this.now; s.fear = this.fear; return s }
  attack() { this.left = AFTER }
  /** Nothing of a fight is left to play. */
  get over() { return !this.fighting && this.left <= 0 }
  /** What sounds in the next step, and how many beats a minute it has. */
  step(): { sounds: Sound[]; bpm: number } {
    const { track: t, beat } = this
    this.mix = toward(this.mix, this.over ? 0 : 1, STEP / (this.over ? FALL : RISE)); if (!this.fighting) this.left = Math.max(0, this.left - STEP)
    this.fear = toward(this.fear, this.low ? 1 : 0, STEP / RISE); this.now = this.now === null ? this.heat : toward(this.now, this.heat, SHIFT * STEP)
    const { mix, fear } = this, bar = Math.floor(beat / BAR) * BAR, due = (mode: Mode, more: Tone[]) => [...t[mode], ...more].filter(e => e[1] >= beat - 1e-6 && e[1] < beat + STEP - 1e-6).map((tone): Sound => ({ mode, tone }))
    // Both have the same melody, which adds up; everything else would sink in the middle if it did not stay a little louder.
    const share = (k: number) => (p: string) => (p === 'alarm' ? fear : 1) * (GROUP[p] === 'tune' ? k : Math.sin(k * Math.PI / 2))
    const sounds = (['idle', 'combat'] as const).flatMap(m => { const k = m === 'idle' ? 1 - mix : mix; return k ? softer(due(m, fear ? alarm(t, m, bar) : []), share(k)) : [] })
    this.beat = beat + STEP >= t.len - 1e-6 ? 0 : beat + STEP
    // However slow the fight is, the calm version stays below it.
    const own = t.calm?.bpm ?? t.bpm, [slow, fast] = t.pace ?? [slowest(own), Math.min(own, t.bpm) * FAST], calm = slow + (fast - slow) * this.now ** EARLY; return { sounds, bpm: calm + (t.bpm - calm) * mix }
  }
}

/** Turns one theme into another. Both run on the same beat meanwhile: first come the drums and chords of the new one, then its bass, and last its melody. */
export class Medley {
  now: Score | null = null; private old: Score | null = null; private at = 1; private long = MESH; private same = false; private bpm = 0
  get busy() { return this.at < 1 }
  /** Whether this has the melody that plays already. */
  goesOn(track: Track | null) { return !!track?.tune && track.tune === this.now?.track.tune }
  /** Null fades out. The new one comes in with its last two bars, which lead into its beginning, unless only the instruments change: then the melody goes on. */
  cross(track: Track | null) {
    const beat = this.now?.beat ?? 0; this.old = this.now; this.long = MESH - beat % BAR; this.at = 0; this.same = this.goesOn(track); this.now = track && (this.same ? this.old!.with(track) : new Score(track, track.len - this.long))
  }
  /** What to play next, from which of the two, and how many seconds a beat lasts. */
  step(): { sounds: (Sound & { track: Track })[]; second: number } {
    const p = this.at, { now, old } = this, a = p < 1 ? old?.step() : undefined, b = now?.step(); this.at = Math.min(1, p + STEP / this.long)
    const come = (g: string) => (GROUP[g] === 'tune' ? (this.same ? p : part(0.45, 1, p)) : GROUP[g] === 'drums' ? part(0, 0.6, p) : GROUP[g] === 'bass' ? (p < 0.5 ? 0 : 1) : Math.sin(p * Math.PI / 2)), go = (g: string) => (GROUP[g] === 'tune' ? 1 - (this.same ? p : part(0.25, 0.8, p)) : GROUP[g] === 'drums' ? 1 - part(0.1, 0.7, p) : GROUP[g] === 'bass' ? (p < 0.5 ? 1 : 0) : Math.cos(p * Math.PI / 2))
    const sounds = [...(a ? softer(a.sounds, go).map(s => ({ ...s, track: old!.track })) : []), ...(b ? (p < 1 ? softer(b.sounds, come) : b.sounds).map(s => ({ ...s, track: now!.track })) : [])]
    this.bpm = a && b ? a.bpm + (b.bpm - a.bpm) * p : b?.bpm ?? a?.bpm ?? this.bpm; if (this.at >= 1) this.old = null
    return { sounds, second: 60 / (this.bpm || 100) }
  }
}

interface Voice { /** A pulse wave that is high for this part of the time. */ duty?: number; loud: number; rise?: number; fall?: number; /** What is left of the loudness at the end. */ sag?: number; cut?: number; echo?: boolean; vibrato?: number; pan?: number }
/** The sounds of an old handheld: pulse waves, a triangle and noise. */
export class Synth implements Instruments {
  readonly bus: Record<Mode, GainNode>; private c: BaseAudioContext; private sound: Record<Mode, Pick<Track, 'warm' | 'duty'>>; private echo: DelayNode; private hissing: AudioBuffer
  private waves = new Map<number, PeriodicWave>(); private live = new Set<AudioScheduledSourceNode>()
  constructor(c: BaseAudioContext, out: AudioNode, track: Track) {
    this.c = c; this.sound = { idle: track.calm ?? track, combat: track }
    this.bus = { idle: new GainNode(c, { gain: LEVEL.idle }), combat: new GainNode(c, { gain: LEVEL.combat }) }; this.bus.idle.connect(out); this.bus.combat.connect(out)
    this.hissing = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.hissing.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.echo = new DelayNode(c, { delayTime: 0.38, maxDelayTime: 1 }); const again = new GainNode(c, { gain: 0.32 }), dull = new BiquadFilterNode(c, { type: 'lowpass', frequency: 1700 })
    this.echo.connect(dull).connect(again).connect(this.echo); dull.connect(new GainNode(c, { gain: 0.5 })).connect(this.bus.idle)
  }
  private pulse(duty: number) {
    let w = this.waves.get(duty); if (w) return w
    const re = new Float32Array(48), im = new Float32Array(48); for (let k = 1; k < 48; k++) re[k] = 2 / (k * Math.PI) * Math.sin(Math.PI * k * duty)
    this.waves.set(duty, w = this.c.createPeriodicWave(re, im)); return w
  }
  private run(n: AudioScheduledSourceNode, from: number, to: number) { this.live.add(n); n.onended = () => this.live.delete(n); n.start(from); n.stop(to) }
  /** Nothing more comes from it once what it has begun is over. */
  leave() { setTimeout(() => { this.hush(); for (const b of Object.values(this.bus)) b.disconnect() }, 6000) }
  hush() { for (const n of this.live) n.stop(); this.live.clear() }

  private tone(m: Mode, t: number, d: number, note: number, { duty, loud, rise = 0.004, fall = 0.03, sag = 1, cut, echo, vibrato, pan = 0 }: Voice) {
    if (this.sound[m].warm && duty) { duty = 0.5; cut = Math.min(cut ?? 2000, 2000); rise = Math.max(rise, 0.014); fall = Math.max(fall, 0.07); loud *= 0.9 }
    const c = this.c, o = new OscillatorNode(c, { type: 'triangle', frequency: 440 * 2 ** ((note - 69) / 12) }), g = new GainNode(c, { gain: 0 }), p = new StereoPannerNode(c, { pan }), end = t + Math.max(d, rise + 0.01), off = end + fall + 0.02
    if (duty) o.setPeriodicWave(this.pulse(duty))
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.linearRampToValueAtTime(loud * sag, end); g.gain.linearRampToValueAtTime(0, end + fall)
    const from: AudioNode = cut ? o.connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: cut })) : o
    from.connect(g).connect(p).connect(this.bus[m]); if (echo) p.connect(this.echo)
    if (vibrato && d > 0.45) { const v = new OscillatorNode(c, { frequency: 5.5 }), deep = new GainNode(c, { gain: 0 }); deep.gain.setValueAtTime(0, t + 0.25); deep.gain.linearRampToValueAtTime(vibrato, t + 0.5); v.connect(deep).connect(o.detune); this.run(v, t, off) }
    this.run(o, t, off)
  }
  private fading(m: Mode, from: AudioNode, t: number, d: number, loud: number) { const g = new GainNode(this.c, { gain: 0 }); g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.0005, t + d); from.connect(g).connect(this.bus[m]) }
  private hiss(m: Mode, t: number, d: number, loud: number, type: BiquadFilterType, frequency: number) {
    const s = new AudioBufferSourceNode(this.c, { buffer: this.hissing, loop: true }); this.fading(m, s.connect(new BiquadFilterNode(this.c, { type, frequency })), t, d, loud); this.run(s, t, t + d + 0.02)
  }
  private drop(m: Mode, t: number, from: number, to: number, d: number, loud: number) {
    const o = new OscillatorNode(this.c); o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + d * 0.6); this.fading(m, o, t, d, loud); this.run(o, t, t + d + 0.02)
  }
  /** `t` is when, `second` how long a beat lasts. */
  play(m: Mode, [part, , beats, n, v]: Tone, t: number, second: number) {
    const d = beats * second, duty = this.sound[m].duty ?? 0.25
    switch (part) {
      case 'lead': return this.tone(m, t, d * 0.94, n, { duty, loud: 0.15 * v, sag: 0.7, vibrato: 9 })
      case 'harm': return this.tone(m, t, d * 0.9, n, { duty: 0.5, loud: 0.075 * v, sag: 0.6, pan: -0.3 })
      case 'extra': return this.tone(m, t, d * 0.9, n, { duty: 0.125, loud: 0.075 * v, sag: 0.6, pan: 0.35 })
      case 'bass': this.tone(m, t, d * 0.9, n, { loud: 0.27 * v, sag: 0.8 }); return this.tone(m, t, d * 0.9, n, { duty: 0.5, loud: 0.05 * v, sag: 0.5, cut: 900 })
      case 'lead2': return this.tone(m, t, d * 0.94, n, { duty, loud: 0.15 * v, rise: 0.008, fall: 0.08, sag: 0.6, cut: 2400, echo: true, vibrato: 8 })
      case 'harm2': return this.tone(m, t, d * 0.7, n, { duty: 0.5, loud: 0.07 * v, fall: 0.05, sag: 0.4, cut: 1500, pan: -0.3 })
      case 'bass2': return this.tone(m, t, d * 0.85, n, { loud: 0.27 * v, rise: 0.006, sag: 0.6 })
      case 'pad': return this.tone(m, t, d, n, { duty: 0.5, loud: 0.034 * v, rise: 0.5, fall: 0.7, cut: 750, pan: (n % 3 - 1) * 0.4 })
      // A thin bell: the note, and above it one that fits badly
      case 'alarm': this.tone(m, t, 0.1, n, { duty: 0.125, loud: 0.15 * v, rise: 0.002, fall: 0.12, sag: 0.35 }); return this.tone(m, t, 0.06, n + 19, { loud: 0.08 * v, rise: 0.002, fall: 0.1, sag: 0.3 })
      // Drums: kick, tom, snare, rim, closed and open hi-hat, crash
      case 'k': return this.drop(m, t, 150, 45, 0.17, 0.42 * v)
      case 't': return this.drop(m, t, 210, 85, 0.2, 0.3 * v)
      case 's': this.hiss(m, t, 0.14, 0.2 * v, 'highpass', 1300); return this.drop(m, t, 230, 140, 0.08, 0.13 * v)
      case 'r': return this.hiss(m, t, 0.05, 0.12 * v, 'bandpass', 1900)
      case 'h': return this.hiss(m, t, 0.035, 0.1 * v, 'highpass', 7500)
      case 'o': return this.hiss(m, t, 0.16, 0.085 * v, 'highpass', 6500)
      case 'c': return this.hiss(m, t, 0.9, 0.13 * v, 'highpass', 4500)
    }
  }
}

/** What the table tells: whose theme it is, or null for silence, and what goes on. */
export interface Now { theme: string | null; /** It is the phase for attacks, or one is being carried out. */ fighting: boolean; /** Attacks so far. */ attacks: number; heat: number; low: boolean }

const tracks = new Map<string, Track | null>()
function find(theme: string): Track | null { let t = tracks.get(theme); if (t === undefined) tracks.set(theme, t = trackNamed(theme)); return t }
/** The music of Pokémon. */
const HANDHELD: Style = { find, tuneOf, instruments: (c, out, track) => new Synth(c, out, track) }

/** Plays the theme of whoever has the turn: calmer most of the time, and in full in a fight. */
export class Music {
  private ctx: AudioContext | null = null; private out: GainNode | null = null; private synths = new Map<Track, Instruments>(); private medley = new Medley()
  private at = 0; private ahead = AHEAD[0]; private woke = 0; private timer = 0; private now: Now | null = null; private playing: string | null = null; private next: { theme: string | null; track: Track | null } | null = null; private under = false; private closed = false
  private wake = () => this.go()
  private style: Style
  /** Where in which track it is, or null while nothing plays. */
  get place() { const s = this.medley.now; return s && this.timer ? { track: s.track, beat: s.beat, mix: s.mix } : null }
  constructor(style: Style = HANDHELD) {
    this.style = style
    // Browsers stay silent until the first click on a page.
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, this.wake); document.addEventListener('visibilitychange', this.wake)
  }
  follow(now: Now) {
    // Going back a step takes attacks away, and whoever comes later has not heard the earlier ones.
    const struck = this.now !== null && now.attacks > this.now.attacks, asked = this.now?.theme; this.now = now
    if (struck) this.medley.now?.attack()
    if (now.theme !== asked) this.ask(now.theme)
    this.tell()
  }
  /** An attack passes the turn on at once. Its music is that of whoever attacked, so the next one waits. */
  private tell() { const { now } = this, s = this.medley.now; if (!s || !now) return; const mine = now.theme !== null && this.playing !== null && this.style.tuneOf(now.theme) === this.style.tuneOf(this.playing); s.fighting = mine && now.fighting; s.low = mine && now.low; s.heat = now.heat }
  private ask(theme: string | null) { this.next = theme === this.playing ? null : { theme, track: theme === null ? null : this.style.find(theme) }; if (!this.timer) this.turn(); this.go() }
  /** Begins to turn into what is next, unless there is a fight to finish or it is still turning into something. */
  private turn() {
    const n = this.next, { medley: m } = this; if (!n || this.timer && (m.busy || m.now && !m.now.over && !m.goesOn(n.track) && !this.style.atOnce || !this.loaded(n.track))) return
    this.next = null; this.playing = n.theme; m.cross(n.track); this.tell()
  }
  private loaded(track: Track | null | undefined) { return !track || !this.ctx || (this.style.ready?.(this.ctx, track) ?? true) }
  private loud() { return options.music * (this.under ? UNDER : 1) }
  /** Goes on from another beat of the track. */
  seek(beat: number) { const s = this.medley.now; if (!s) return; s.beat = beat; for (const y of this.synths.values()) y.hush() }
  /** After a change of the volume. At 0 nothing is played at all. */
  volume() { if (this.ctx) this.out!.gain.setTargetAtTime(this.loud(), this.ctx.currentTime, 0.05); this.go() }
  /** Makes way for somebody who speaks. */
  duck(on: boolean) { if (on === this.under) return; this.under = on; if (this.ctx) this.out!.gain.setTargetAtTime(this.loud(), this.ctx.currentTime, on ? 0.08 : 0.6) }
  private get silent() { return !this.medley.now && !this.medley.busy && !this.next }
  private go() {
    if (this.silent || !options.music || document.hidden || this.closed) return this.stop()
    if (this.timer || navigator.userActivation && !navigator.userActivation.hasBeenActive) return
    if (!this.ctx) { const c = this.ctx = new AudioContext(); this.out = new GainNode(c, { gain: this.loud() }); this.out.connect(new DynamicsCompressorNode(c, { threshold: -8, ratio: 8, attack: 0.003, release: 0.15 })).connect(c.destination) }
    void this.ctx.resume(); this.at = this.ctx.currentTime + 0.1; this.woke = performance.now()
    this.timer = window.setInterval(() => this.plan(), 25)
  }
  private plan() {
    const c = this.ctx!, woke = performance.now(), gap = (woke - this.woke) / 1000; this.woke = woke
    this.ahead = Math.min(AHEAD[1], Math.max(AHEAD[0], this.ahead * 0.999, gap * 1.5))
    // After a pause, such as a computer that slept, it goes on from now and does not catch up.
    if (this.at < c.currentTime) this.at = c.currentTime + 0.05
    while (this.at < c.currentTime + this.ahead) {
      this.turn(); if (this.silent) return this.stop()
      if (!this.loaded(this.medley.now?.track)) { this.at = c.currentTime + 0.1; return }
      const { sounds, second } = this.medley.step(), inside = (at: number) => { const k = at % STEP; return k > STEP - 1e-6 ? 0 : k }
      for (const { track, mode, tone } of sounds) { let y = this.synths.get(track); if (!y) this.synths.set(track, y = this.style.instruments(c, this.out!, track)); y.play(mode, tone, this.at + inside(tone[1]) * second, second) }
      this.at += STEP * second
    }
    if (!this.medley.busy) for (const [t, y] of this.synths) if (t !== this.medley.now?.track) { y.leave(); this.synths.delete(t) }
  }
  /** It goes on later from the same place. */
  private stop() { if (!this.timer) return; clearInterval(this.timer); this.timer = 0; if (!this.silent) for (const y of this.synths.values()) y.hush() }
  close() {
    if (this.closed) return; this.closed = true; this.stop(); void this.ctx?.close(); for (const e of ['pointerdown', 'keydown']) removeEventListener(e, this.wake); document.removeEventListener('visibilitychange', this.wake)
  }
}
