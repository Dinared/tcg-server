import assert from 'node:assert/strict'
import test from 'node:test'
import { HANDHELD, type Track } from '../client/src/music.ts'
import { MusicSync } from '../client/src/musicSync.ts'
import { MusicTrace } from '../client/src/musicTrace.ts'
import { BAR, STEP } from '../shared/music.ts'
import { RoomMusic } from '../server/music.ts'

const epoch = '00000000-0000-4000-8000-000000000000'
const anchor = { localTime: 0, audioTime: 10 }
const ready = () => true
const snapshot = (game = 'private-game') => {
  const start = 100.5
  const room = new RoomMusic(HANDHELD, game)
  room.start(start)
  room.update(start, { seat: 2, theme: 'fire', heat: 0, fighting: false, attacks: 0, low: false }, [])
  return room.snapshot(start)
}

function clock(sync: MusicSync<Track>, localSent = 0, offset = 100) {
  const server = localSent + offset + 0.05
  sync.observe({ t: 'musicPong', localSent, serverReceived: server, serverSent: server }, localSent + 0.1)
}

function capture(trace?: MusicTrace) {
  const sync = new MusicSync(HANDHELD, () => assert.fail('unexpected snapshot request'), trace)
  clock(sync)
  return sync
}

test('downbeat trace reports the slewed audio deadline in estimated server seconds', () => {
  const trace = new MusicTrace()
  const sync = capture(trace)
  const start = snapshot()
  sync.receive(start)
  for (let i = 0; i < BAR / STEP; i++) assert.equal(sync.next(anchor, 4, ready)?.frame.at, i)

  // The clock moves by 10 ms, while the next audio deadline moves by only 1 ms.
  clock(sync, 0.2, 100.02)
  const next = sync.next(anchor, 4, ready)!
  const data = trace.export()
  assert.deepEqual(data.downbeats.map(x => [x.step, x.fade, x.theme]), [[0, true, 'fire'], [BAR / STEP, false, 'fire']])
  assert.equal(data.downbeats[0].recoveryBars, 0)
  assert.ok(Math.abs(data.downbeats[0].serverDeadline - start.serverTime) < 1e-9)
  assert.ok(Math.abs(data.downbeats[1].serverDeadline - (next.at - anchor.audioTime + 100.01)) < 1e-9)
  assert.equal(data.downbeats[1].recoveryBars, undefined)
  assert.ok(!JSON.stringify(data).includes(start.game))
})

test('trace labels reconnects and rematches and skips snapshots without an anonymous epoch', () => {
  const trace = new MusicTrace()
  const sync = capture(trace)
  const first = snapshot()
  assert.ok(sync.receive({ ...first, traceId: undefined }))
  assert.ok(sync.next(anchor, 4, ready))
  assert.deepEqual(trace.export().downbeats, [])

  const next = snapshot('second-private-game')
  assert.ok(sync.receive(next))
  assert.ok(sync.next(anchor, 4, ready))
  const reconnect = capture(trace)
  reconnect.receive(next)
  assert.ok(reconnect.next(anchor, 4, ready))
  const rematch = snapshot('third-private-game')
  reconnect.receive(rematch)
  assert.ok(reconnect.next(anchor, 4, ready))
  assert.deepEqual(trace.export().downbeats.map(({ connection, stream, epoch }) => [connection, stream, epoch]), [
    [1, 2, next.traceId], [2, 1, next.traceId], [2, 2, rematch.traceId],
  ])
})

test('recovery bars start at the first ready unexpired step and end at the fade downbeat', () => {
  const trace = new MusicTrace()
  const sync = capture(trace)
  sync.receive(snapshot())
  const resumed = { localTime: 0.75, audioTime: 10.75 }
  assert.equal(sync.next(resumed, 0.2, () => false), null)
  assert.deepEqual(trace.export().downbeats, [])
  const next = sync.next(resumed, 4, ready)!
  assert.equal(next.fade, true)
  assert.equal(next.frame.now!.beat % BAR, 0)
  const [record] = trace.export().downbeats
  assert.equal(record.step, next.frame.at)
  assert.ok(record.recoveryBars! > 0 && record.recoveryBars! < 1)
})

test('trace retains the latest 4096 records in order and isolates exported objects', () => {
  const trace = new MusicTrace()
  for (let step = 0; step < 4100; step++) trace.record({ connection: 1, stream: 1, epoch, step, serverDeadline: step, fade: false })
  const data = trace.export()
  assert.equal(data.version, 1)
  assert.equal(data.dropped, 4)
  assert.deepEqual(data.downbeats.map(x => x.step), Array.from({ length: 4096 }, (_, i) => i + 4))
  data.downbeats[0].step = -1
  assert.equal(trace.export().downbeats[0].step, 4)
})
