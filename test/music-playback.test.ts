import assert from 'node:assert/strict'
import test from 'node:test'
import { Music, Score, type Style, type Track } from '../client/src/music.ts'
import { options } from '../client/src/options.ts'

test('shared playback uses audio deadlines through mute and waits for audio after interruption', t => {
  class Context {
    currentTime = 5
    state = 'suspended'
    destination = {}
    resume = async () => {}
    close = async () => {}
  }
  const context = new Context()
  const gains: Gain[] = []
  class Gain {
    changes: [operation: string, value: number, time?: number][] = []
    gain = {
      cancelScheduledValues: (time: number) => this.changes.push(['cancel', time]),
      setValueAtTime: (value: number, time: number) => this.changes.push(['set', value, time]),
      linearRampToValueAtTime: (value: number, time: number) => this.changes.push(['ramp', value, time]),
      setTargetAtTime: (value: number, time: number) => this.changes.push(['target', value, time]),
    }
    constructor() { gains.push(this) }
    connect<T>(to: T) { return to }
  }
  class Compressor {
    connect() {}
  }
  let tick: (() => void) | undefined
  const page = Object.assign(new EventTarget(), { hidden: false })
  const win = new EventTarget()
  let localTime = 20
  const stubs = {
    AudioContext: function () { return context },
    GainNode: Gain,
    DynamicsCompressorNode: Compressor,
    window: { setInterval(fn: () => void) { tick = fn; return 1 } },
    clearInterval: () => { tick = undefined },
    document: page,
    addEventListener: win.addEventListener.bind(win),
    removeEventListener: win.removeEventListener.bind(win),
    performance: { now: () => localTime * 1000 },
  }
  for (const [key, value] of Object.entries(stubs)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key))
  }
  const initialVolume = options.music
  t.after(() => { options.music = initialVolume })
  options.music = 0.4

  const track: Track = { tune: 'test', bpm: 120, len: 16, idle: [['lead', 0, 1, 69, 1]], combat: [] }
  const now = new Score(track).advance()
  const frame = { now, old: null, progress: 1, same: false, bpm: 120, second: 0.5, at: 0 }
  const plays: number[] = []
  let hushes = 0, recoveries = 0, ready = false, fade = true
  const style: Style = {
    find: () => track,
    tuneOf: theme => theme,
    ready: () => ready,
    instruments: () => ({
      play: (_mode, _tone, at) => plays.push(at),
      release: () => {},
      hush: () => { hushes++ },
      leave: () => {},
    }),
  }
  let deadline: number | undefined = 5.15
  const music = new Music(style)
  music.useSync({
    activeTracks: [track],
    recover: () => { recoveries++; fade = true },
    get recovering() { return fade },
    next: (anchor, ahead, loaded) => {
      assert.equal(anchor.localTime, localTime)
      assert.equal(anchor.audioTime, context.currentTime)
      if (!loaded(track) || deadline === undefined || deadline > anchor.audioTime + ahead) return null
      const next = { frame, at: deadline, fade, busy: false }
      deadline = undefined
      fade = false
      return next
    },
  })
  tick!()
  tick!()
  assert.equal(recoveries, 1)
  assert.deepEqual(plays, [])
  context.state = 'running'
  tick!()
  assert.deepEqual(plays, [])

  ready = true
  tick!()
  const [master, entry] = gains
  assert.deepEqual(plays, [5.15])
  assert.deepEqual(entry.changes.slice(-2), [['set', 0, 5.15], ['ramp', 1, 5.15 + 0.12]])

  options.music = 0
  music.volume()
  deadline = 5.17
  tick!()
  assert.deepEqual(plays, [5.15, 5.17])
  assert.equal(recoveries, 1)
  assert.deepEqual(master.changes.at(-1), ['target', 0, 5])

  options.music = 0.4
  music.volume()
  music.duck(true)
  assert.equal(master.changes.at(-1)?.[1], 0.4 * 0.35)
  assert.equal(hushes, 0)

  localTime += 2
  context.currentTime = 7
  deadline = 7.15
  tick!()
  assert.equal(recoveries, 2)
  assert.ok(hushes > 0)
  assert.equal(plays.at(-1), 7.15)
  assert.deepEqual(entry.changes.at(-2), ['set', 0, 7.15])

  page.hidden = true
  page.dispatchEvent(new Event('visibilitychange'))
  assert.equal(tick, undefined)
  assert.equal(recoveries, 3)
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  assert.equal(typeof tick, 'function')
  music.close()
})
