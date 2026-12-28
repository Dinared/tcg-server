import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test, type TestContext } from 'node:test'

// voice.ts loads the noise removal as vite does. Reading aloud does not need it.
registerHooks({ resolve: (name, context, next) => (name.startsWith('@sapphi-red/') ? { url: 'data:text/javascript,export default "";export const loadRnnoise = null, RnnoiseWorkletNode = null', shortCircuit: true } : next(name, context)) })

const put = (t: TestContext, name: string, value: unknown) => {
  const real = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  t.after(() => { if (real) Object.defineProperty(globalThis, name, real); else delete (globalThis as Record<string, unknown>)[name] })
}
let copies = 0
/** The options as a page finds them that was just opened. */
const opened = (): Promise<typeof import('../client/src/options.ts')> => import(`../client/src/options.ts?${++copies}`)

test('reading aloud starts with the volume it shared with the voices, then goes its own way', async t => {
  let saved: string | null = null; put(t, 'localStorage', { getItem: () => saved, setItem: (_: string, v: string) => { saved = v } })
  const volumes = async () => { const { options } = await opened(); return [options.voices, options.aloud] }
  assert.deepEqual(await volumes(), [0.5, 0.5])
  saved = '{"voices":0.2}'; assert.deepEqual(await volumes(), [0.2, 0.2])
  saved = '{"voices":0}'; assert.deepEqual(await volumes(), [0, 0])
  saved = '{"voices":0.2}'; (await opened()).setOption('voices', 0.9); assert.deepEqual(await volumes(), [0.9, 0.2])
  const o = await opened(); o.setOption('aloud', 0); assert.deepEqual(await volumes(), [0.9, 0]); o.setOption('voices', 0.1); assert.deepEqual(await volumes(), [0.1, 0])
})

test('messages are read at their own volume, and at 0 not at all', async t => {
  const spoken: { text: string; volume: number; onend: () => void }[] = []; let cancelled = 0
  put(t, 'localStorage', { getItem: () => null, setItem: () => {} }); put(t, 'window', globalThis); put(t, 'addEventListener', () => {})
  put(t, 'SpeechSynthesisUtterance', class { text: string; constructor(text: string) { this.text = text } })
  put(t, 'speechSynthesis', { getVoices: () => [{}], speak: (u: typeof spoken[0]) => spoken.push(u), cancel: () => { cancelled++ } })
  const { options, setOption } = await import('../client/src/options.ts'), { Speech } = await import('../client/src/speech.ts'), { Voice } = await import('../client/src/voice.ts')
  const s = new Speech({ distance: () => 6, notice: assert.fail }), texts = () => spoken.map(u => u.text), set = (v: number) => { setOption('aloud', v); s.volume() }
  // The players are muted, the messages are not.
  setOption('voices', 0); set(0.4); s.say(0, 'one'); s.say(1, 'two'); assert.equal(spoken[0].volume.toFixed(2), '0.60')
  set(0.2); assert.deepEqual(texts(), ['one']); spoken[0].onend(); assert.deepEqual(texts(), ['one', 'two']); assert.equal(spoken[1].volume.toFixed(2), '0.30')
  // Muting stops what is read and forgets what waits; the players are still heard.
  s.say(0, 'three'); setOption('voices', 0.5); set(0); assert.equal(cancelled, 1); s.say(0, 'four'); assert.deepEqual(texts(), ['one', 'two'])
  const v = new Voice({} as never), out = { gain: { value: 0 } }; Object.assign(v, { out }); v.volume(); assert.equal(out.gain.value, 1.5); assert.equal(options.aloud, 0)
  // The end of a stopped message, told late, does not cut into the next one.
  set(0.5); s.say(0, 'five'); s.say(0, 'six'); spoken[1].onend(); assert.deepEqual(texts(), ['one', 'two', 'five']); set(0)
})
