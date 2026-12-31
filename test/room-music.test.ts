import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MUSIC_AHEAD, RoomMusic } from '../server/music.ts'
import type { MusicSnapshot } from '../shared/messages.ts'
import { MusicTiming, STEP, type Now, type TimingStyle, type TrackTiming } from '../shared/music.ts'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const tracks = { green: { len: 128, bpm: 160, tune: 'green' }, blue: { len: 128, bpm: 130, tune: 'blue' } }
const style: TimingStyle<TrackTiming> = {
  find: theme => tracks[theme as keyof typeof tracks] ?? null,
  tuneOf: theme => theme,
}
const input = (theme: string, attacks = 0, fighting = false): Now => ({ theme, attacks, fighting, low: false, heat: 0.5 })

test('room snapshots carry queued public changes and match the shared score as tempo changes', () => {
  const room = new RoomMusic(style, 'game')
  room.start(10)
  assert.equal(room.update(10, input('green'), []), true)
  assert.equal(room.update(10.01, input('green'), []), false)
  assert.equal(room.update(10.02, input('green', 1, true), []), true)
  assert.equal(room.update(10.03, input('blue', 1), []), true)
  const before = room.snapshot(10.03)
  assert.equal(before.seq, 3)
  assert.deepEqual(before.events.map(event => event.input.theme), ['green', 'blue'])

  const listener = new MusicTiming(style)
  listener.restore(before.position)
  let time = before.serverTime
  let at = before.position.at
  while (time < 13) {
    for (const event of before.events.filter(event => event.at === at)) {
      assert.ok(time >= 10.02 + MUSIC_AHEAD)
      listener.follow(event.input)
    }
    time += listener.step().second * STEP
    at++
  }
  const after = room.snapshot(13)
  assert.equal(after.serverTime, time)
  assert.deepEqual(after.position, listener.save())
  assert.equal(after.events.length, 0)
})

test('a pause and a fresh process clock preserve a handoff and its queued changes', () => {
  const room = new RoomMusic(style, 'game')
  room.start(2)
  room.update(2, input('green'), [])
  room.update(6, input('blue'), [])
  room.update(7.4, input('blue', 1, true), [])
  room.pause(7.5)
  const saved = JSON.parse(JSON.stringify(room.save(300)))
  assert.ok(saved.position.medley.progress < 1)
  assert.equal(saved.position.medley.old?.theme, 'green')
  assert.equal(saved.position.medley.now?.theme, 'blue')
  assert.equal(saved.events.length, 1)

  const restored = new RoomMusic(style, 'game', saved)
  restored.start(0)
  const after = restored.snapshot(0)
  assert.equal(after.serverTime, saved.remaining)
  assert.equal(after.seq, saved.seq)
  assert.deepEqual(JSON.parse(JSON.stringify(after.position)), saved.position)
  assert.deepEqual(after.events, saved.events)
  room.start(501)
  assert.deepEqual(restored.snapshot(2).position, room.snapshot(503).position)
})

const last = (v: Viewer): MusicSnapshot => {
  const snapshot = v.got.findLast(m => m.t === 'music')
  assert.ok(snapshot)
  return snapshot
}

test('players and anonymous listeners share music and recover it after the room closes', t => {
  let now = 100_000
  t.mock.method(performance, 'now', () => now)
  const game = table(t, 'pokemon', undefined, ['Ann'])
  const { room, all: [ann] } = game
  const viewer = new Viewer(room, null)
  assert.deepEqual(last(viewer), last(ann))
  assert.equal(last(viewer).serverTime, now / 1000)

  viewer.do({ do: 'musicPing', localSent: 17 })
  assert.deepEqual(viewer.got.at(-1), { t: 'musicPong', localSent: 17, serverReceived: 100, serverSent: 100 })
  viewer.do({ do: 'musicSnapshot' })
  assert.deepEqual(last(viewer), last(ann))

  now += 6000
  room.tickMusic()
  assert.deepEqual(last(viewer), last(ann))
  assert.ok(last(viewer).position.at > 0)
  const before = last(viewer)
  assert.ok(before.traceId)
  assert.notEqual(before.traceId, before.game)
  room.leave(viewer.c!)
  room.leave(ann.c!)
  now += 500_000
  const reopened = game.again()
  const late = new Viewer(reopened, null)
  const after = last(late)
  assert.equal(after.game, before.game)
  assert.ok(after.traceId)
  assert.notEqual(after.traceId, before.traceId)
  assert.equal(after.seq, before.seq)
  assert.deepEqual(after.position, before.position)
  assert.ok(after.serverTime >= now / 1000 && after.serverTime < now / 1000 + 0.1)

  const host = new Viewer(reopened, null, ann.key)
  host.do({ do: 'save', name: 'before' })
  host.do({ do: 'propose', what: 'load', name: 'before' })
  assert.notEqual(last(host).game, after.game)
  assert.deepEqual(last(host), last(late))
  const loaded = last(host)
  host.do({ do: 'propose', what: 'new-game' })
  assert.notEqual(last(host).game, loaded.game)
  assert.notEqual(last(host).traceId, loaded.traceId)
  assert.equal(last(host).seq, 1)
})

test('production keeps the timeline off even when reopening a room with a development music seed', t => {
  const game = table(t, 'pokemon', undefined, ['Ann'])
  const seed = game.room.game.info().music?.seed
  assert.ok(seed)
  const previous = process.env.NODE_ENV
  try {
    process.env.NODE_ENV = 'production'
    const reopened = game.again()
    const listener = new Viewer(reopened, null)
    listener.do({ do: 'musicPing', localSent: 3 })
    listener.do({ do: 'musicSnapshot' })
    reopened.tickMusic()
    assert.equal(reopened.game.info().music?.seed, seed)
    assert.ok(!listener.got.some(m => m.t === 'music' || m.t === 'musicPong'))
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previous
  }
})
