import assert from 'node:assert/strict'
import test from 'node:test'
import { MusicTiming, STEP, type MusicEvent } from '../shared/music.ts'
import { MusicMemory, type MusicCue } from '../shared/musicMemory.ts'

const cue = (seq: number, seat: number, theme: string | null, kind: MusicCue['kind'] = 'lead', game = 'match'): MusicCue =>
  ({ game, seq, seat, kind, theme, tune: theme })

test('lead returns are spaced by elapsed beats across tune and seat handoffs, including after restore', () => {
  const style = { find: (theme: string) => ({ tune: theme, len: 128, bpm: 150 }), tuneOf: (theme: string) => theme }
  const timing = new MusicTiming(style, 'match')
  const event = (beat: number, seat: number, theme: string, ...cues: MusicCue[]): MusicEvent => ({
    at: beat / STEP, input: { seat, theme, fighting: false, attacks: 0, heat: 0, low: false }, cues,
  })
  const events = [
    event(0, 0, 'fire', cue(0, 0, 'fire'), cue(1, 1, 'grass')),
    event(8, 0, 'water', cue(2, 0, 'water'), cue(3, 1, 'lightning')),
    event(40, 0, 'fire', cue(4, 0, 'fire')),
    event(52, 1, 'grass', cue(5, 1, 'grass')),
  ]
  const entrances: [number, number, string | null][] = []
  let restored: typeof timing | undefined
  for (let beat = 0; beat < 128; beat += STEP) {
    const { now } = timing.step(events)
    if (restored) assert.deepEqual(restored.step(events).now?.callback, now?.callback)
    if (now?.callback?.offset === 0) entrances.push([beat, now.callback.seat, now.callback.theme])
    if (beat === 64) {
      restored = new MusicTiming(style)
      restored.restore(JSON.parse(JSON.stringify(timing.save())))
    }
  }
  assert.deepEqual(entrances, [[48, 0, 'fire'], [80, 1, 'grass']])
})

function waitingReturns() {
  const memory = new MusicMemory()
  memory.observe(cue(0, 0, 'fire'), 0)
  memory.observe(cue(1, 1, 'grass'), 0)
  memory.observe(cue(2, 0, 'water'), 8)
  memory.observe(cue(3, 1, 'lightning'), 8)
  memory.observe(cue(4, 0, 'fire'), 40)
  memory.observe(cue(5, 1, 'grass'), 40)
  assert.equal(memory.poll(40, false, 'fire', 40, 0)?.kind, 'return')
  return memory
}

test('a pending return remains eligible on the spacing boundary', () => {
  const memory = waitingReturns()
  assert.equal(memory.poll(71.875, false, 'grass', 52, 1), null)
  assert.equal(memory.poll(72, false, 'grass', 52, 1)?.kind, 'return')
  assert.equal(memory.poll(104, false, 'grass', 84, 1), null)
})

test('commander cues and the confirmed winner can play while a lead return waits', () => {
  const memory = waitingReturns()
  memory.observe(cue(6, 2, 'red', 'commander'), 41)
  assert.deepEqual(memory.poll(42, false, 'red', 42, 2), { kind: 'commander', seat: 2, theme: 'red', tune: 'red', intensity: 2 })
  assert.equal(memory.poll(47, false, 'grass', 47, 1), null)
  memory.observe(cue(7, 1, null, 'winner'), 48)
  assert.deepEqual(memory.poll(48, true, 'red', 42, 2), { kind: 'winner', seat: 1, theme: 'grass', tune: 'grass', intensity: 1 })
  assert.equal(memory.poll(80, false, 'grass', 80, 1), null)
})

test('seat replacement drops a waiting return and a rematch clears the spacing clock', () => {
  const memory = waitingReturns()
  memory.observe(cue(6, 0, null, 'replace'), 50)
  assert.equal(memory.poll(52, false, 'grass', 52, 1), null)
  memory.observe(cue(7, 1, null, 'replace'), 60)
  memory.observe(cue(8, 1, 'grass'), 61)
  assert.equal(memory.poll(72, false, 'grass', 52, 1), null)

  memory.observe(cue(0, 0, null, 'reset', 'rematch'), 0)
  memory.observe(cue(1, 0, 'fire', 'lead', 'rematch'), 0)
  memory.observe(cue(2, 0, 'grass', 'lead', 'rematch'), 1)
  memory.observe(cue(3, 0, 'fire', 'lead', 'rematch'), 33)
  assert.equal(memory.poll(33, false, 'fire', 33, 0)?.kind, 'return')
})

test('version 1 saves without a spacing clock retain their pending returns', () => {
  const memory = waitingReturns()
  const oldPosition = memory.save()
  delete oldPosition.lastReturnBeat
  const restored = new MusicMemory()
  restored.restore(JSON.parse(JSON.stringify(oldPosition)))
  assert.equal(restored.poll(71.875, false, 'grass', 52, 1)?.kind, 'return')
})
