import assert from 'node:assert/strict'
import test from 'node:test'
import { MusicSync } from '../client/src/musicSync.ts'
import { HANDHELD } from '../client/src/music.ts'
import { MANA } from '../client/src/manaThemes.ts'
import { RoomMusic } from '../server/music.ts'
import { BAR, STEP, type Now } from '../shared/music.ts'
import type { MusicSnapshot } from '../shared/messages.ts'

const board = (theme: string, heat = 0, fighting = false, attacks = 0): Now =>
  ({ seat: 0, theme, heat, fighting, attacks, low: false })

function sample(sent: number, offset = 0) {
  return { t: 'musicPong' as const, localSent: sent, serverReceived: sent + offset + 0.05, serverSent: sent + offset + 0.05 }
}

test('stale packets are ignored, sequence gaps request a fresh position, and rematches reset the stream', () => {
  let requests = 0
  const sync = new MusicSync(HANDHELD, () => requests++)
  const room = new RoomMusic(HANDHELD, 'first')
  room.start(0)
  room.update(0, board('fire'), [])
  const start = room.snapshot(0)
  assert.equal(sync.receive(start), true)
  assert.equal(sync.receive(start), false)
  assert.equal(sync.next({ localTime: 0, audioTime: 0 }, 0.2, () => true), null)
  room.update(1, board('water'), [])
  const skipped = room.snapshot(1)
  room.update(2, board('grass'), [])
  assert.equal(sync.receive(room.snapshot(2)), true)
  assert.equal(requests, 1)
  assert.equal(sync.receive(skipped), false)
  const rematch = new RoomMusic(HANDHELD, 'second')
  rematch.start(2)
  rematch.update(2, board('water'), [])
  assert.equal(sync.receive(rematch.snapshot(2)), true)
  assert.equal(sync.receive(room.snapshot(3)), false)
  assert.equal(requests, 1)
})

test('expired notes and unavailable samples are skipped until a downbeat, even across a large clock jump', () => {
  let requests = 0
  const sync = new MusicSync(MANA, () => requests++)
  const room = new RoomMusic(MANA, 'lab')
  room.start(0)
  room.update(0, board('blue'), [])
  sync.receive(room.snapshot(0))
  sync.observe(sample(0), 0.1)
  assert.equal(sync.next({ localTime: 2, audioTime: 1 }, 0.2, () => false), null)
  function rejoin(localTime: number, audioTime: number) {
    const next = sync.next({ localTime, audioTime }, 4, () => true)!
    assert.ok(next.fade)
    assert.equal(next.frame.now!.beat % BAR, 0)
    assert.ok(next.at > audioTime && next.at - audioTime < 4)
  }
  rejoin(2.3, 1.3)
  rejoin(7, 2)
  for (let i = 0; i < 3; i++) assert.equal(sync.next({ localTime: 90, audioTime: 3 }, 0.2, () => true), null)
  assert.equal(requests, 1)
  sync.receive(room.snapshot(90))
  sync.observe(sample(90), 90.1)
  rejoin(90.1, 3.1)
})

test('a paused monotonic clock discards pre-sleep estimates without waiting for old samples to age out', () => {
  const room = new RoomMusic(HANDHELD, 'clock')
  room.start(0)
  room.update(0, board('grass'), [])
  const sync = new MusicSync(HANDHELD, () => assert.fail('valid snapshot'))
  for (let i = 0; i < 12; i++) sync.observe(sample(i), i + 0.1)
  sync.receive(room.snapshot(20))
  sync.observe(sample(12, 8), 12.1)
  const next = sync.next({ localTime: 12.1, audioTime: 1 }, 4, () => true)!
  assert.ok(next.fade && next.at > 1 && next.at < 5)
  assert.equal(next.frame.now!.beat % BAR, 0)
})

test('a restart during a winner cue preserves the remaining phrase and releases it once', () => {
  const room = new RoomMusic(HANDHELD, 'winner')
  room.start(0)
  const lead = { game: 'winner', seat: 0, theme: 'fire', tune: 'fire' }
  room.update(0, board('fire'), [{ ...lead, kind: 'lead', seq: 1 }])
  room.update(8, board('water'), [{ ...lead, theme: 'water', tune: 'water', kind: 'lead', seq: 2 }])
  room.update(16, board('water'), [{ ...lead, kind: 'winner', seq: 3 }])
  const save = JSON.parse(JSON.stringify(room.save(18)))
  assert.equal(save.position.adaptive.callback.kind, 'winner')
  const restarted = new RoomMusic(HANDHELD, 'winner', save)
  restarted.start(0)
  const sync = new MusicSync(HANDHELD, () => assert.fail('unexpected gap'))
  sync.receive(restarted.snapshot(0))
  sync.observe(sample(0), 0.1)
  const anchor = { localTime: 0.1, audioTime: 0 }
  const ending = sync.next(anchor, 4, () => true)!
  assert.equal(ending.frame.now?.callback?.kind, 'winner')
  assert.equal(ending.frame.now?.callback?.offset, BAR)
  const after = restarted.snapshot(8)
  assert.equal(after.position.playing, HANDHELD.waiting)
  assert.equal(after.position.adaptive?.memory.seq, 3)
  assert.deepEqual(JSON.parse(JSON.stringify(after.position)), JSON.parse(JSON.stringify(room.snapshot(26).position)))
})

for (const [name, style, a, b] of [['Pokémon', HANDHELD, 'fire', 'water'], ['Magic lab', MANA, 'blue', 'red']] as const) {
  test(name + ' schedules two players and a mid-handoff spectator over ten minutes', t => {
    let seed = 73
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    const room = new RoomMusic(style, 'game')
    room.start(0)
    const changes = new Map([
      [0, board(a)], [10, board(a, 1)], [20, board(a, 1, true)],
      [25, board(b, 1, false, 1)], [110, board(b, 0, false, 1)],
      [150, board(a, 0, false, 1)], [310, board(b, 1, false, 1)],
    ])
    const peers = [0, 0, 152].map((join, i) => {
      const sync = new MusicSync(style, () => assert.fail('unexpected snapshot gap'))
      const drift = [125, -110, 145][i] * 1e-6, rate = 1 + [-90, 80, 115][i] * 1e-6
      const local = (now: number) => [21, -12, 51][i] + now * (1 + drift)
      const scheduled = new Map<number, number>()
      const queue: { at: number; receive: () => void }[] = []
      function snapshot(data: MusicSnapshot, now: number) {
        const copy = JSON.parse(JSON.stringify(data))
        queue.push({ at: now + 0.045 + random() * 0.03, receive: () => sync.receive(copy) })
      }
      function tick(now: number) {
        if (now < join) return
        if ((now - join) % 2 === 0) {
          const trip = 0.12 + random() * 0.03
          const midpoint = now + trip / 2 + [0.008, -0.006, 0.002][i] + (random() - 0.5) * 0.024
          queue.push({ at: now + trip, receive: () => sync.observe({
            t: 'musicPong', localSent: local(now), serverReceived: midpoint, serverSent: midpoint,
          }, local(now + trip)) })
        }
        for (let k = queue.length - 1; k >= 0; k--) if (queue[k].at <= now) queue.splice(k, 1)[0].receive()
        if (i === 1 && now >= 230 && now < 250) return // tab suspension
        const anchor = { localTime: local(now), audioTime: (now - join) * rate }
        for (let note; (note = sync.next(anchor, 0.2, () => true));) {
          const { frame, at } = note
          assert.ok(at >= anchor.audioTime)
          if (frame.now!.beat % BAR !== 0) continue
          assert.ok(!scheduled.has(frame.at))
          scheduled.set(frame.at, join + at / rate)
        }
      }
      return { join, snapshot, tick, scheduled }
    })
    for (let i = 0; i < 600 * 40; i++) {
      const now = i / 40, change = changes.get(now)
      if (change) room.update(now, change, [])
      if (change || now % 5 === 0 || now === 152) {
        const snap = room.snapshot(now)
        if (now === 152) assert.ok(snap.position.medley.old)
        for (const peer of peers) if (now >= peer.join) peer.snapshot(snap, now)
      }
      for (const peer of peers) peer.tick(now)
    }
    const skews: number[] = []
    for (const [step, time] of peers[0].scheduled) {
      const times = [time]
      for (const peer of peers.slice(1)) {
        if (time < peer.join + 4 || peer === peers[1] && time >= 230 && time < 254) continue
        const heard = peer.scheduled.get(step)
        assert.ok(heard !== undefined, 'missing downbeat at ' + time)
        times.push(heard)
      }
      if (times.length > 1) skews.push(Math.max(...times) - Math.min(...times))
    }
    const p95 = skews.sort((a, b) => a - b)[Math.ceil(0.95 * skews.length) - 1]
    t.diagnostic(skews.length + ' downbeats, p95 ' + (1000 * p95).toFixed(1) + ' ms')
    assert.ok(skews.length > 200 && p95 <= 0.05)
    for (const [peer, time] of [[peers[2], 152], [peers[1], 250]] as const) {
      const first = [...peer.scheduled].find(([, at]) => at >= time)!
      const previous = [...peers[0].scheduled].filter(([, at]) => at < time).at(-1)!
      assert.ok(first[0] - previous[0] <= 2 * BAR / STEP)
    }
  })
}
