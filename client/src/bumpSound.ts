import { options } from './options.ts'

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
