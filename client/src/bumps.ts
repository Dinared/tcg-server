import { Vector3 } from 'three'
import type { View } from './camera.ts'
import { options } from './options.ts'

/** Two faces are never closer than this, from the middle of one head to the middle of the other. */
export const TOUCH = 0.85
/** Closing in faster than this, in units per second, is a bang and no kiss. Flying is slower, flying with Shift faster. */
export const HARD = 7
/** Heads have to part this much before they can touch again. */
const APART = 0.2
/** Speed is taken over about this many seconds: a single notch of the wheel must not count as a jump. */
const MEASURE = 0.1

/** Moves one head past another, both seen from the other one. Where they meet it slides along; `n` points from the other head to this one. Null when they do not meet. */
export function slide(from: Vector3, to: Vector3): { at: Vector3; n: Vector3; /** How far it would have gone into the other. */ lost: number } | null {
  // Heads that already overlap, such as after a bad connection, may part but not get closer.
  const r = Math.min(TOUCH, from.length()), d = to.clone().sub(from), a = d.lengthSq(), b = from.dot(d); if (b >= 0) return null
  const root = b * b - a * (from.lengthSq() - r * r); if (root < 0) return null
  const t = Math.max(0, (-b - Math.sqrt(root)) / a); if (t > 1) return null
  const at = from.clone().addScaledVector(d, t), n = at.lengthSq() > 1e-9 ? at.clone().normalize() : new Vector3(0, 1, 0), rest = d.multiplyScalar(1 - t), lost = Math.max(0, -rest.dot(n))
  return { at: at.add(rest).addScaledVector(n, lost), n, lost }
}

/** Keeps your face out of those of the others, and notices when they touch. */
export class Bumps {
  private last: Vector3 | null = null; private time = 0
  private known = new Map<number, { at: Vector3; /** Of your head, seen from theirs. */ speed: Vector3; touching: boolean }>()
  private touched: (seat: number, hard: boolean) => void
  constructor(touched: (seat: number, hard: boolean) => void) { this.touched = touched }

  /** `mine` is where your camera has just taken your head; it is moved to where it can be. `now` is in milliseconds. */
  update(now: number, mine: Vector3, others: Map<number, Vector3>, camera: Pick<View, 'shove' | 'gliding'>) {
    const before = this.last ?? mine.clone(), dt = Math.max(0.001, (now - this.time) / 1000), moved = before.distanceToSquared(mine) > 1e-10, gliding = camera.gliding; this.time = now
    for (const seat of this.known.keys()) if (!others.has(seat)) this.known.delete(seat)
    for (const [seat, at] of others) {
      let k = this.known.get(seat); if (!k) this.known.set(seat, k = { at: at.clone(), speed: new Vector3(), touching: false })
      const from = before.clone().sub(k.at), to = mine.clone().sub(at)
      k.speed.lerp(to.clone().sub(from).divideScalar(dt), 1 - Math.exp(-dt / MEASURE)); k.at.copy(at)
      // Who sits still is not pushed around: whoever comes closer is stopped by their own browser.
      const hit = moved ? slide(from, to) : null
      if (hit) {
        // On the way to a mat or back to the seat a head in the way is passed, over the top if need be.
        if (gliding) { hit.at.y += hit.lost * 0.5; const r = Math.min(TOUCH, from.length()); if (hit.at.length() < r) hit.at.setLength(r) }
        const stop = hit.at.add(at); camera.shove(stop.clone().sub(mine), hit.n); mine.copy(stop)
      }
      // The last bit of the way may take very long, so nearly there counts. Only who moved closer tells it.
      const far = mine.distanceTo(at), closer = moved && to.lengthSq() < from.lengthSq()
      if (hit || far < TOUCH + 0.03) {
        if (!k.touching && !gliding && (hit || closer)) this.touched(seat, -k.speed.dot(hit?.n ?? to.normalize()) > HARD)
        k.touching = true
      } else if (far > TOUCH + APART) k.touching = false
    }
    this.last = mine.clone()
  }
}

let ctx: AudioContext | null = null
/** A real one: "Beijo_no_Rosto.wav" by EdinaldoApSantos, https://freesound.org/s/391895/, CC0. */
let kissing: Promise<ArrayBuffer | null> | null = null
/** Fetches the kiss ahead of time, so that the first one is not late. */
export const readyKiss = () => (kissing ??= fetch(new URL('./kiss.mp3', import.meta.url)).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null))
let smack: AudioBuffer | null = null
/** Neither the plugins nor Lackey have such sounds. The bang is made here. */
export async function bumpSound(hard: boolean) {
  if (!options.volume || document.hidden) return
  ctx ??= new AudioContext()
  // Browsers stay silent until the first click on a page. A touch must not be heard long after it.
  if (ctx.state !== 'running') { const asked = performance.now(); await ctx.resume(); if (performance.now() - asked > 300) return }
  const out = new GainNode(ctx, { gain: options.volume }); out.connect(ctx.destination)
  if (hard) return bang(ctx, out, ctx.currentTime + 0.01)
  // Decoding uses up what it is given.
  if (!smack) { const file = await readyKiss(); if (!file) return; smack = await ctx.decodeAudioData(file.slice(0)) }
  const s = new AudioBufferSourceNode(ctx, { buffer: smack }); s.connect(out); s.start()
}
function noise(c: BaseAudioContext, seconds: number) {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return new AudioBufferSourceNode(c, { buffer: b })
}
/** Louder and softer again: each step is a time after `t` and how loud it is by then. */
function shape(c: BaseAudioContext, t: number, steps: [number, number][]) { const g = new GainNode(c, { gain: 0 }); g.gain.setValueAtTime(0.0001, t); for (const [at, to] of steps) g.gain.exponentialRampToValueAtTime(to, t + at); return g }
/** Two heads: a deep thud, a crack, and something hollow that rings on. */
export function bang(c: BaseAudioContext, out: AudioNode, t: number) {
  const thud = new OscillatorNode(c); thud.frequency.setValueAtTime(190, t); thud.frequency.exponentialRampToValueAtTime(48, t + 0.16)
  thud.connect(shape(c, t, [[0.003, 0.65], [0.35, 0.0001]])).connect(out); thud.start(t); thud.stop(t + 0.4)
  const crack = noise(c, 0.12), dull = new BiquadFilterNode(c, { type: 'lowpass', frequency: 3200 }); crack.connect(dull).connect(shape(c, t, [[0.002, 0.4], [0.1, 0.0001]])).connect(out); crack.start(t)
  for (const [f, loud] of [[410, 0.2], [655, 0.11]]) { const o = new OscillatorNode(c, { type: 'triangle', frequency: f }); o.connect(shape(c, t, [[0.003, loud], [0.2, 0.0001]])).connect(out); o.start(t); o.stop(t + 0.25) }
}
