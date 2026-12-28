import type { Cry } from '../../shared/messages.ts'
import { options } from './options.ts'

/** What the sound chip of the Game Boy Advance made of a cry: so many samples a second, with so few steps of loudness. */
const RATE = 10_512, STEPS = 32
/** Between cries that come together, in seconds. */
const GAP = 0.45

/** Makes a recording sound like the old handheld. Whoever falls cries lower and lower, and fades. */
export function crunch(from: Float32Array, rate: number, low = false): Float32Array {
  let peak = 0; for (const v of from) peak = Math.max(peak, Math.abs(v)); if (!peak) return new Float32Array(from.length)
  const speed = (i: number) => (low ? 0.82 - 0.3 * Math.min(1, i / from.length) : 1), out: number[] = [], hold = rate / RATE; let at = 0, kept = 0, next = 0
  for (let i = 0; at < from.length; i++) {
    // Every sample is held until the next one, without smoothing: that is where the rasp comes from.
    if (i >= next) { next += hold; const fade = low ? 1 - (at / from.length) ** 3 : 1; kept = Math.round(from[Math.floor(at)] / peak * fade * STEPS) / STEPS }
    out.push(kept); at += speed(i)
  }
  return Float32Array.from(out)
}

let ctx: AudioContext | null = null, free = 0
const known = new Map<string, Promise<AudioBuffer | null>>()
async function load(c: AudioContext, plugin: string, { n, low }: Cry): Promise<AudioBuffer | null> {
  const r = await fetch(`/cry/${plugin}/${n}`); if (!r.ok) return null
  const got = await c.decodeAudioData(await r.arrayBuffer()), made = crunch(got.getChannelData(0), got.sampleRate, low), b = c.createBuffer(1, made.length, got.sampleRate); b.copyToChannel(made as Float32Array<ArrayBuffer>, 0); return b
}
/** Lets them cry, one after the other. */
export async function cry(plugin: string, all: Cry[]) {
  if (!all.length || !options.volume || document.hidden) return
  ctx ??= new AudioContext(); const c = ctx, asked = performance.now()
  // Browsers stay silent until the first click on a page. Nobody wants to hear what happened long before it.
  if (c.state !== 'running') { await c.resume(); if (performance.now() - asked > 1000) return }
  for (const one of all.slice(0, 6)) {
    const key = `${plugin} ${one.n}${one.low ? ' low' : ''}`; let b = known.get(key); if (!b) known.set(key, b = load(c, plugin, one).catch(() => null))
    const buffer = await b; if (!buffer) { known.delete(key); continue } if (performance.now() - asked > 8000) return
    const at = Math.max(c.currentTime + 0.01, free); free = at + Math.max(GAP, buffer.duration * 0.6)
    const s = new AudioBufferSourceNode(c, { buffer }); s.connect(new GainNode(c, { gain: options.volume * 0.5 })).connect(c.destination); s.start(at)
  }
}
