import assert from 'node:assert/strict'
import test from 'node:test'
import { HANDHELD, Music, type Track } from '../client/src/music.ts'
import { MusicSync } from '../client/src/musicSync.ts'
import { MusicTrace } from '../client/src/musicTrace.ts'
import { options } from '../client/src/options.ts'
import { RoomMusic } from '../server/music.ts'
import { BAR, STEP } from '../shared/music.ts'
import { compareMusic } from '../tools/compareMusic.ts'

const scenarios = [
  { name: 'two players and a late spectator recover shared playback through interruptions and restart', retryEnd: 18, duplicate: false },
  { name: 'reconnect inside the lookahead records a duplicate scheduled downbeat', retryEnd: 16.3, duplicate: true },
]

for (const { name, retryEnd, duplicate } of scenarios) test(name, t => {
  const spectatorJoin = 9
  const retryStart = 14
  const suspend = 22
  const wake = 31
  const samplesReady = 33
  const mute = 36
  const unmute = 42
  const restart = 45
  const secondClockOffset = 200
  let room = new RoomMusic(HANDHELD, 'table')
  room.start(0)
  room.update(0, { seat: 0, theme: 'fire', heat: 0, fighting: false, attacks: 0, low: false }, [])
  const firstClock = room.snapshot(0).traceId
  // Exercise the real local gain and interruption handling for player two.
  const context = { currentTime: 0, state: 'running', destination: {}, resume: async () => {}, close: async () => {} }
  const gains: Gain[] = []
  class Gain {
    target?: number
    gain = {
      cancelScheduledValues: () => {},
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      setTargetAtTime: (level: number) => { this.target = level },
    }
    constructor() { gains.push(this) }
    connect<T>(to: T) { return to }
  }
  let planPlayback: (() => void) | undefined
  let localTime = 0
  let samplesAvailable = false
  const events = new EventTarget()
  t.mock.method(performance, 'now', () => 1000 * localTime)
  const stubs = {
    AudioContext: function () { return context },
    GainNode: Gain,
    DynamicsCompressorNode: class { connect() {} },
    document: { hidden: false, addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    window: { setInterval(fn: () => void) { planPlayback = fn; return 1 } },
    clearInterval: () => { planPlayback = undefined },
  }
  for (const [key, value] of Object.entries(stubs)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key))
  }
  const initialVolume = options.music
  options.music = 0.4
  t.after(() => { options.music = initialVolume })
  const playback = new Music({
    ...HANDHELD,
    ready: () => samplesAvailable,
    instruments: () => ({ play() {}, release() {}, hush() {}, leave(done) { done?.() } }),
  })
  const listeners = [10, 20, 30].map(origin => ({ origin, trace: new MusicTrace(), sync: undefined as MusicSync<Track> | undefined }))

  for (let tick = 0; tick < 60 * 40; tick++) {
    const now = tick / 40
    if (now === restart) {
      const saved = JSON.parse(JSON.stringify(room.save(now)))
      room = new RoomMusic(HANDHELD, 'table', saved)
      room.start(now + secondClockOffset)
    }
    const server = now + (now >= restart ? secondClockOffset : 0)
    for (const [index, listener] of listeners.entries()) {
      const join = index === 2 ? spectatorJoin : 0
      if (now < join) continue

      const reconnect = now === restart || index === 0 && now === retryEnd
      const snapshot = !listener.sync || reconnect || now % 5 === 0
      if (!listener.sync || reconnect) {
        listener.sync = new MusicSync(HANDHELD, () => assert.fail('unexpected snapshot request'), listener.trace)
      }
      const { sync } = listener
      // The retry keeps the old scheduler running without packets until the new connection opens.
      const offline = index === 0 && now >= retryStart && now < retryEnd
      if (!offline && snapshot) sync.receive(room.snapshot(server))
      const deviceTime = now + listener.origin
      if (!offline && (snapshot || now % 2 === 0)) {
        sync.observe({
          t: 'musicPong', localSent: deviceTime - 0.125, serverReceived: server - 0.0625, serverSent: server - 0.0625,
        }, deviceTime)
      }
      if (index === 1) {
        const paused = Math.min(Math.max(now - suspend, 0), wake - suspend)
        localTime = deviceTime
        context.currentTime = deviceTime - paused
        context.state = now >= suspend && now < wake ? 'suspended' : 'running'
        samplesAvailable = now < suspend || now >= samplesReady
        playback.useSync(sync)
        if (now === mute || now === unmute) {
          options.music = now === mute ? 0 : 0.4
          playback.volume()
          assert.equal(gains[0].target, options.music)
        }
        planPlayback!()
      } else {
        while (sync.next({ localTime: deviceTime, audioTime: now + listener.origin - join }, 0.2, () => true)) {}
      }
    }
  }

  playback.close()

  const exports = listeners.map(({ trace }) => trace.export())
  const [first, second, spectator] = exports.map(trace => trace.downbeats.filter(beat => beat.epoch === firstClock))
  const interrupted = first.filter(beat => beat.serverDeadline >= suspend && beat.serverDeadline < samplesReady)
  assert.ok(interrupted.length > 0)
  assert.ok(interrupted.every(beat => second.every(other => other.step !== beat.step)))

  function assertEntry(beats: typeof first, readyAt: number, connection: number) {
    const entry = beats.find(beat => beat.serverDeadline >= readyAt && beat.connection === connection)
    assert.ok(entry?.fade, 'first scheduled downbeat fades in')
    assert.equal(entry.connection, connection)
    assert.ok(entry.recoveryBars !== undefined && entry.recoveryBars <= 2)
    const deadline = (beats === spectator ? first : spectator).filter(beat => beat.serverDeadline >= readyAt)[1]
    assert.ok(deadline && entry.step <= deadline.step, 'rejoins by the second available downbeat')
  }
  assertEntry(spectator, spectatorJoin, 1)
  assertEntry(first, retryEnd, 2)
  assertEntry(second, samplesReady, 1)

  const mutedDownbeats = first.filter(beat => beat.serverDeadline >= mute && beat.serverDeadline < unmute)
  assert.ok(mutedDownbeats.length >= 2)
  for (const beat of first.filter(beat => beat.serverDeadline >= mute)) {
    const muted = second.find(other => other.step === beat.step)
    assert.ok(muted && !muted.fade && muted.connection === 1)
  }

  const restored = exports.map(trace => trace.downbeats.filter(beat => beat.epoch !== firstClock))
  for (const beats of restored) {
    assert.ok(beats.length > 1 && beats[0].fade)
    assert.ok(beats[0].serverDeadline >= restart + secondClockOffset)
    assert.ok(beats[0].recoveryBars !== undefined && beats[0].recoveryBars <= 2)
    assert.ok(beats[0].step - first.at(-1)!.step <= 2 * BAR / STEP)
  }

  const { clocks, listeners: compared } = compareMusic(exports.map(trace => JSON.parse(JSON.stringify(trace))))
  assert.equal(clocks.length, 2)
  assert.deepEqual(compared, exports.map(() => ({ dropped: 0, unsharedDownbeats: 0 })))
  assert.deepEqual(clocks[0].listeners.map(listener => listener.missingInOverlap), [0, interrupted.length, 0])
  assert.deepEqual(clocks[1].listeners.map(listener => listener.missingInOverlap), [0, 0, 0])
  assert.deepEqual(clocks[0].listeners.map(listener => listener.duplicateDownbeats), [duplicate ? 1 : 0, 0, 0])
  assert.deepEqual(clocks[1].listeners.map(listener => listener.duplicateDownbeats), [0, 0, 0])
  for (const clock of clocks) {
    assert.ok(clock.matchedDownbeats > 1)
    assert.ok(clock.p95Ms !== null && clock.p95Ms <= 50)
  }
  if (duplicate) {
    // Replacing the sync hushes the old queue. Both scheduling entries appear
    // in the trace, so they cannot establish that either played twice.
    const [queued, requeued] = first.filter(beat => beat.serverDeadline >= retryEnd)
    assert.equal(queued.step, requeued.step)
    assert.deepEqual([queued.connection, requeued.connection], [1, 2])
    assert.ok(queued.serverDeadline < retryEnd + 0.2)
  }
})
