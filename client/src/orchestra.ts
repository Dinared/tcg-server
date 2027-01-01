import { MusicOutput, type Release } from './musicOutput.ts'
import type { Instruments, Mode, Player, Tone, Track } from './music.ts'

/** The recordings that `tools/orchestra.py` made: notes one after the other, each in a place of `slot` seconds. */
type Recording = { slot: number } & ({ low: number; by: number; n: number } | { names: string[] })
const FOLDER = '/orchestra/'
/** The drums by the number they have as a note. */
export const KIT = ['boom', 'taiko', 'taikoHigh', 'kick', 'snare', 'crash', 'cymbal', 'ride', 'tomLow', 'tom', 'rockKick', 'rockSnare', 'rim', 'tambourine', 'shaker', 'conga', 'bongo', 'bongoLow', 'block', 'blockHigh', 'claves', 'triangle', 'triangleShut', 'cowbell', 'timbale', 'timbaleLow'] as const
export type Drum = (typeof KIT)[number]

let index: Promise<Record<string, Recording>> | null = null
interface Loaded { is: Recording; sound: AudioBuffer }
/** By name. Null where a file could not be had: then that instrument is silent, and the others play. */
const loaded = new Map<string, Loaded | null>(), loading = new Set<string>()
async function load(c: BaseAudioContext, name: string) {
  loading.add(name); const get = async (f: string) => { const r = await fetch(FOLDER + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r }
  try { const is = (await (index ??= get('index.json').then(r => r.json())))[name], sound = await c.decodeAudioData(await (await get(`${name}.mp3`)).arrayBuffer()); loaded.set(name, { is, sound }) } catch (e) { console.warn('No instrument', name, e); loaded.set(name, null) }
}
export const castOf = (t: Track) => [...new Set([...Object.values(t.band ?? {}).flatMap(b => Object.values(b).flat().map(p => p.of)), 'drums'])]
/** Whether all instruments of a track are there. Loads those that are not. */
export function ready(c: BaseAudioContext, t: Track): boolean {
  let all = true; for (const n of castOf(t)) if (!loaded.has(n)) { all = false; if (!loading.has(n)) void load(c, n) } return all
}

/** The echo of a hall, made from noise that dies away, its high part first. */
function hall(c: BaseAudioContext) {
  const seconds = 2.8, n = Math.round(seconds * c.sampleRate), b = c.createBuffer(2, n, c.sampleRate), late = Math.round(0.018 * c.sampleRate)
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let y = 0; for (let i = late; i < n; i++) { const x = (i - late) / (n - late), open = 0.55 * (1 - x) ** 2 + 0.04; y += open * ((Math.random() * 2 - 1) - y); d[i] = y * Math.exp(-6.2 * x) / Math.sqrt(open) } }
  return b
}
const halls = new WeakMap<AudioNode, AudioBuffer>()
const sharedHalls = new WeakMap<AudioNode, ConvolverNode>()
const LEVEL: Record<Mode, number> = { idle: 0.95, combat: 0.8 }
/** How far from the beat players are at most, in seconds: nobody plays like a machine. */
const LOOSE = 0.007

/** Plays a track with recordings of real instruments, which all sit in the same hall. */
export class Orchestra implements Instruments {
  private output: MusicOutput<{ bus: Record<Mode, GainNode>; hall: ConvolverNode; strips: Record<Mode, Map<Player, AudioNode>>; sends: Set<GainNode> }>
  private live = new Set<AudioScheduledSourceNode>()

  private c: BaseAudioContext
  private track: Track

  constructor(c: BaseAudioContext, out: AudioNode, track: Track, routed = false) {
    this.c = c
    this.track = track
    let impulse = halls.get(out)
    if (!impulse) halls.set(out, impulse = hall(c))
    const buffer = impulse
    this.output = new MusicOutput(c, out, gate => {
      const bus = { idle: new GainNode(c, { gain: LEVEL.idle }), combat: new GainNode(c, { gain: LEVEL.combat }) }
      let hall = routed ? undefined : sharedHalls.get(out)
      if (!hall) {
        hall = new ConvolverNode(c, { buffer })
        hall.connect(routed ? gate : out)
        if (!routed) sharedHalls.set(out, hall)
      }
      for (const b of Object.values(bus)) b.connect(gate)
      const idle = new Map<Player, AudioNode>()
      return { bus, hall, strips: { idle, combat: routed ? new Map() : idle }, sends: new Set() }
    }, routed, ({ sends }) => { for (const send of sends) send.disconnect() })
  }
  /** Where a player sits, and how far back. */
  private strip(m: Mode, part: string, p: Player) {
    const { bus, hall, strips, sends } = this.output.forPart(part)
    let s = strips[m].get(p); if (s) return s
    const c = this.c, pan = new StereoPannerNode(c, { pan: p.pan ?? 0 }); s = p.dull ? new BiquadFilterNode(c, { type: 'lowpass', frequency: p.dull, Q: 0.4 }) : pan; if (s !== pan) s.connect(pan)
    const send = new GainNode(c, { gain: (p.hall ?? 0.3) * LEVEL[m] })
    pan.connect(bus[m]); pan.connect(send).connect(hall)
    sends.add(send); strips[m].set(p, s)
    return s
  }
  private sound(m: Mode, part: string, p: Player, note: number, t: number, d: number, v: number, beat: number) {
    const got = loaded.get(p.of); if (!got) return
    const { is, sound } = got; let k: number, rate = 1
    if ('names' in is) { k = is.names.indexOf(KIT[note]); if (k < 0) return } else { const n = note + (p.up ?? 0); k = Math.max(0, Math.min(is.n - 1, Math.round((n - is.low) / is.by))); rate = 2 ** ((n - is.low - k * is.by) / 12) }
    const drum = 'names' in is, rise = p.rise ?? 0.004, fall = p.fall ?? 0.2, long = drum ? is.slot - 0.1 : Math.min(d * (p.hold ?? 1), (is.slot - 0.1) / rate - fall), loud = p.loud * v, end = t + Math.max(long, rise + 0.02)
    const g = new GainNode(this.c, { gain: 0 }), s = new AudioBufferSourceNode(this.c, { buffer: sound, playbackRate: rate })
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.setValueAtTime(loud, end); g.gain.setTargetAtTime(0, end, fall / 4)
    if (p.slide) { const [steps, seconds] = p.slide; s.detune.setValueAtTime(steps * 100, t); s.detune.linearRampToValueAtTime(0, Math.min(t + seconds, end)) }
    const glide = p.glides?.get(beat)
    if (glide) {
      // Arrive on the next pitch before the two samples crossfade.
      s.detune.setValueAtTime(0, end - Math.min(0.1, d * 0.4))
      s.detune.linearRampToValueAtTime(glide * 100, end)
    }
    if (p.sway && end - t > 0.5) { const o = new OscillatorNode(this.c, { frequency: 5.2 + Math.random() * 0.6 }), deep = new GainNode(this.c, { gain: 0 }); deep.gain.setValueAtTime(0, t + 0.25); deep.gain.linearRampToValueAtTime(p.sway, t + 0.6); o.connect(deep).connect(s.detune); this.run(o, t, end + fall * 1.3) }
    s.connect(g).connect(this.strip(m, part, p)); this.live.add(s); s.onended = () => { this.live.delete(s); g.disconnect() }; s.start(t, k * is.slot); s.stop(end + fall * 1.3)
  }
  private run(source: OscillatorNode, start: number, end: number) {
    this.live.add(source)
    source.onended = () => this.live.delete(source)
    source.start(start)
    source.stop(end)
  }

  play(m: Mode, [part, beat, beats, note, v]: Tone, t: number, second: number) {
    for (const p of this.track.band?.[m][part] ?? []) this.sound(m, part, p, note, t + Math.random() * LOOSE, beats * second, v * (0.94 + Math.random() * 0.06), beat)
  }
  release(group: Release, end: number, start?: number) { this.output.release(group, end, start) }
  hush() { for (const s of this.live) s.stop(); this.live.clear(); this.output.clear() }
  /** Nothing more comes from it once what it has begun is over. */
  leave(done?: () => void) { setTimeout(() => { this.hush(); done?.() }, 6000) }
}
