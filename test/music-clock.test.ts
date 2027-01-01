import assert from 'node:assert/strict'
import test from 'node:test'
import { MusicClock } from '../client/src/musicClock.ts'
import { BAR, MusicTiming, STEP, type MusicEvent, type MusicPosition } from '../shared/music.ts'

test('the clock discounts server processing and favours recent low-latency samples', () => {
  const clock = new MusicClock()
  const anchor = { localTime: 10, audioTime: 3 }
  const schedule = () => clock.toAudioTime(16, anchor)
  assert.equal(schedule(), undefined)

  function exchange(sent: number, offset: number, outward: number, inward: number, processing = 0) {
    const received = sent + offset + outward
    clock.observe({
      localSent: sent,
      serverReceived: received,
      serverSent: received + processing,
      localReceived: sent + outward + processing + inward,
    })
  }

  for (let i = 0; i < 3; i++) exchange(i, 5, 0.01, 0.01, 0.1)
  for (let i = 3; i < 12; i++) exchange(i, 5, 0.125, 0.015)
  assert.ok(Math.abs(schedule()! - 4) < 1e-12)

  for (let i = 12; i < 24; i++) exchange(i, 5.1, 0.01, 0.01)
  assert.ok(Math.abs(schedule()! - 3.9) < 1e-12)
  clock.observe({ localSent: 30, localReceived: 29, serverReceived: 35, serverSent: 35 })
  assert.ok(Math.abs(schedule()! - 3.9) < 1e-12)
})

function listener(joined: number, localOffset: number, localDrift: number, audioDrift: number, asymmetry: number, seed: number) {
  const clock = new MusicClock()
  const local = (time: number) => localOffset + time * (1 + localDrift)
  const audio = (time: number) => (time - joined) * (1 + audioDrift)
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }

  const samples = Array.from({ length: Math.ceil((600 - joined) / 2) }, (_, i) => {
    const sent = joined + i * 2
    const roundTrip = 0.15 - 0.03 * random()
    const outward = roundTrip / 2 + asymmetry + 0.024 * (random() - 0.5)
    return {
      arrived: sent + roundTrip,
      sample: {
        localSent: local(sent),
        localReceived: local(sent + roundTrip),
        serverReceived: sent + outward,
        serverSent: sent + outward,
      },
    }
  })
  let next = 0
  return {
    schedule(downbeat: number): number | undefined {
      const now = downbeat - 0.25
      while (next < samples.length && samples[next].arrived <= now) clock.observe(samples[next++].sample)
      if (now < joined) return undefined
      const result = clock.toAudioTime(downbeat, { localTime: local(now), audioTime: audio(now) })
      if (result === undefined || result < audio(now)) return undefined
      return joined + result / (1 + audioDrift)
    },
  }
}

function measureDownbeats(downbeats: Map<number, number>, spectatorDownbeats: Map<number, number>, spectatorReady: number) {
  const players = [
    listener(0, 21, 125e-6, -90e-6, 0.008, 41),
    listener(0, -12, -110e-6, 80e-6, -0.006, 72),
  ]
  const spectator = listener(spectatorReady, 51, 145e-6, 115e-6, 0.002, 89)
  const skews: number[] = []
  let firstSpectatorDownbeat: number | undefined
  for (const [at, downbeat] of downbeats) {
    const schedules = players.map(peer => peer.schedule(downbeat))
    const spectatorDownbeat = spectatorDownbeats.get(at)
    const spectatorSchedule = spectatorDownbeat === undefined ? undefined : spectator.schedule(spectatorDownbeat)
    schedules.push(spectatorSchedule)
    if (downbeat >= 0.4) assert.ok(schedules[0] !== undefined && schedules[1] !== undefined)
    if (downbeat >= spectatorReady + 0.4) assert.ok(spectatorSchedule !== undefined)
    if (spectatorSchedule !== undefined) {
      firstSpectatorDownbeat ??= downbeat
      assert.ok(Math.abs(spectatorSchedule - downbeat) <= 0.05)
    }
    const scheduled = schedules.filter(time => time !== undefined)
    if (scheduled.length > 1) skews.push(Math.max(...scheduled) - Math.min(...scheduled))
  }
  skews.sort((a, b) => a - b)
  return { firstSpectatorDownbeat, samples: skews.length, p95: skews[Math.ceil(0.95 * skews.length) - 1] }
}

test('two players and a late spectator align to downbeats over ten minutes', t => {
  const track = { len: 128, bpm: 164, tune: 'fire' }
  const setup = () => new MusicTiming({ find: theme => theme === 'fire' ? track : null, tuneOf: theme => theme })
  const timing = setup()
  const ready = 184.17
  const input = { theme: 'fire', fighting: false, attacks: 0, heat: 0, low: false }
  const events: MusicEvent[] = [
    { at: 0, input },
    { at: 10 / STEP, input: { ...input, heat: 1 } },
  ]
  const downbeats = new Map<number, number>()
  const tempos: number[] = []
  const phrases: (string | null)[] = []
  let snapshot: { time: number; position: MusicPosition } | undefined
  for (let at = 0, time = 0; time < 600; at++) {
    if (!snapshot && time >= ready - 0.2) snapshot = { time, position: timing.save() }
    const step = timing.step(events)
    if (step.now && step.now.beat % BAR === 0) downbeats.set(at, time)
    if (step.now?.offset === 0 && at * STEP < track.len) phrases.push(step.now.phrase)
    if ([10, 12, 30].includes(at * STEP)) tempos.push(step.bpm)
    time += step.second * STEP
  }
  assert.deepEqual(phrases, ['A', 'B', 'A', 'C'])
  assert.ok(tempos[0] < tempos[1] && tempos[1] < tempos[2], 'tempo ramps through the fixed arrangement')

  assert.ok(snapshot)
  const spectatorTiming = setup()
  spectatorTiming.restore(snapshot.position)
  const spectatorDownbeats = new Map<number, number>()
  for (let time = snapshot.time; time < 600;) {
    const step = spectatorTiming.step(events)
    if (step.now && step.now.beat % BAR === 0) spectatorDownbeats.set(step.at, time)
    time += step.second * STEP
  }

  const { firstSpectatorDownbeat, samples, p95 } = measureDownbeats(downbeats, spectatorDownbeats, ready)
  assert.ok(firstSpectatorDownbeat !== undefined)
  assert.ok(firstSpectatorDownbeat >= ready)
  assert.ok(firstSpectatorDownbeat <= [...downbeats.values()].filter(time => time > ready)[1], 'spectator enters within two bars')
  assert.ok(samples > 300)
  t.diagnostic(`p95 scheduled downbeat skew ${(p95 * 1000).toFixed(2)} ms over ${samples} downbeats`)
  assert.ok(p95 <= 0.05)
})
