import assert from 'node:assert/strict'
import test from 'node:test'
import { HANDHELD } from '../client/src/music.ts'
import { compareMusic } from '../client/src/musicComparison.ts'
import { MusicSync } from '../client/src/musicSync.ts'
import { MusicTrace } from '../client/src/musicTrace.ts'
import { RoomMusic } from '../server/music.ts'
import { compareMusic as compareMusicCli } from '../tools/compareMusic.ts'

const epoch = '00000000-0000-4000-8000-000000000001'
const restarted = '00000000-0000-4000-8000-000000000002'
const beat = (step: number, serverDeadline = step, changes = {}) => ({
  epoch, step, serverDeadline, connection: 1, stream: 1, fade: false, ...changes,
})
const trace = (...downbeats: ReturnType<typeof beat>[]) => ({ version: 1, dropped: 0, downbeats })

test('compares common steps across local reconnects and separates the clock after restart', () => {
  const players = [trace(
    beat(0), beat(32), beat(64), beat(96), beat(128),
    beat(160, 30, { epoch: restarted, connection: 2, fade: true, recoveryBars: 0.5 }),
  ), trace(
    beat(32, 32.02, { fade: true, recoveryBars: 1 }), beat(96, 96.04, { connection: 3 }),
    beat(128, 128.01),
    beat(160, 30.05, { epoch: restarted, connection: 4, fade: true }),
  ), trace(
    beat(32, 32.01), beat(64), beat(96, 96.015),
    beat(160, 30.01, { epoch: restarted, connection: 4 }),
  )]

  const { clocks } = compareMusic(players)
  assert.equal(clocks.length, 2)
  assert.equal(clocks[0].observedDownbeats, 5)
  assert.equal(clocks[0].overlappingDownbeats, 3)
  assert.equal(clocks[0].overlapSeconds.toFixed(3), '63.995')
  assert.deepEqual(clocks[0].duplicateInOverlap, [0, 0, 0])
  assert.equal(clocks[0].matchedDownbeats, 2)
  assert.equal(clocks[0].p95Ms?.toFixed(2), '40.00')
  assert.equal(clocks[0].maxMs?.toFixed(2), '40.00')
  assert.deepEqual(clocks[0].listeners[1], {
    missingDownbeats: 2, missingInOverlap: 1, duplicateDownbeats: 0, fades: 1, recoveryBars: [1],
  })
  assert.equal(clocks[1].matchedDownbeats, 1)
  assert.equal(clocks[1].overlapSeconds, 0)
  assert.equal(clocks[1].maxMs?.toFixed(2), '50.00')
  assert.deepEqual(clocks[1].listeners[0].recoveryBars, [0.5])
})

test('excludes duplicated steps from spread and reports incomplete exports', () => {
  const { clocks: [clock], listeners } = compareMusic([
    { ...trace(beat(32), beat(32, 32.02), beat(64), beat(64, 5, { epoch: restarted })), dropped: 12 },
    trace(beat(32), beat(64, 64.01)),
  ])
  assert.equal(clock.overlappingDownbeats, 2)
  assert.equal(clock.matchedDownbeats, 1)
  assert.equal(clock.maxMs?.toFixed(2), '10.00')
  assert.equal(clock.listeners[0].duplicateDownbeats, 1)
  assert.deepEqual(clock.duplicateInOverlap, [1, 0])
  assert.deepEqual(listeners[0], { dropped: 12, unsharedDownbeats: 1 })
})

test('reports common deadline duration and counts only extra entries at overlapping steps', () => {
  const traces = [
    trace(beat(128, 80), beat(0, 0), beat(32, 20), beat(32, 21), beat(64, 39), beat(64, 40), beat(64, 41)),
    trace(beat(96, 60), beat(64, 42), beat(64, 43), beat(128, 82)),
    trace(beat(32, 22), beat(64, 40), beat(128, 78)),
  ]
  const { clocks: [clock] } = compareMusic(traces)
  assert.equal(clock.overlapSeconds, 36)
  assert.deepEqual(clock.duplicateInOverlap, [2, 1, 0])
  assert.deepEqual(clock.listeners.map(listener => listener.duplicateDownbeats), [3, 1, 0])
  assert.equal(compareMusicCli, compareMusic)
})

test('clamps disjoint deadline intervals to zero even if the steps overlap', () => {
  const { clocks: [clock] } = compareMusic([
    trace(beat(32, 20), beat(64, 40)),
    trace(beat(32, 50), beat(64, 70)),
  ])
  assert.equal(clock.matchedDownbeats, 2)
  assert.equal(clock.overlapSeconds, 0)
})

test('uses the nearest rank for p95 and reports no spread for disjoint coverage', () => {
  const steps = Array.from({ length: 20 }, (_, index) => index * 32)
  const listener = trace(...steps.map(step => beat(step)))
  const { clocks: [clock] } = compareMusic([
    listener,
    trace(...steps.map((step, index) => beat(step, step + (index + 1) / 1000))),
  ])
  assert.equal(clock.p95Ms?.toFixed(2), '19.00')
  assert.equal(clock.maxMs?.toFixed(2), '20.00')
  assert.equal(compareMusic([listener, trace(beat(640))]).clocks[0].p95Ms, null)
})

test('rejects incompatible room clock identities and malformed traces', () => {
  const listener = trace(beat(32))
  assert.throws(() => compareMusic([listener]), /at least two/)
  assert.throws(() => compareMusic([listener, , listener]), /Listener 2 has an invalid version 1/)
  assert.throws(() => compareMusic([listener, { ...listener, downbeats: Array(1) }]), /invalid downbeat 1/)
  assert.throws(() => compareMusic([listener, trace(beat(32, 32, { epoch: restarted }))]), /no room clock in common/)
  assert.throws(() => compareMusic([listener, trace()]), /no room clock in common/)
  assert.throws(() => compareMusic([listener, { ...listener, version: 2 }]), /invalid version 1/)
  assert.throws(() => compareMusic([listener, trace(beat(32, NaN))]), /invalid downbeat 1/)
  assert.throws(() => compareMusic([listener, trace(beat(32, 32, { epoch: undefined }))]), /invalid downbeat 1/)
})

test('compares JSON exports from listeners with independent scheduler clock origins', () => {
  const room = new RoomMusic(HANDHELD, 'room')
  room.start(100)
  room.update(100, { seat: 0, theme: 'fire', heat: 0, fighting: false, attacks: 0, low: false }, [])
  const snapshot = room.snapshot(100)
  const exports = [20, 50].map((offset, index) => {
    const trace = new MusicTrace()
    const sync = new MusicSync(HANDHELD, () => assert.fail('unexpected snapshot request'), trace)
    sync.receive(snapshot)
    sync.observe({ t: 'musicPong', localSent: 90 - offset, serverReceived: 90.05, serverSent: 90.05 }, 90.1 - offset)
    const anchor = { localTime: 99.9 - offset, audioTime: index * 5 }
    while (sync.next(anchor, 4, () => true)) {}
    return JSON.parse(JSON.stringify(trace.export()))
  })

  const { clocks: [clock] } = compareMusic(exports)
  assert.ok(clock.matchedDownbeats >= 2)
  assert.equal(clock.p95Ms?.toFixed(2), '0.00')
  assert.deepEqual(clock.listeners.map(listener => [listener.fades, listener.recoveryBars]), [[1, [0]], [1, [0]]])
})
