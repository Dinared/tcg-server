import assert from 'node:assert/strict'
import test from 'node:test'
import { renderMedley, type Track, type Tone } from '../client/src/music.ts'
import { routeHandoff, type HarmonyBar } from '../shared/harmony.ts'
import { isPercussion, MusicTiming, STEP } from '../shared/music.ts'

const major = [0, 4, 7]
function track(tune: string, chord = major) {
  const harmony: HarmonyBar[] = Array.from({ length: 32 }, () => ({ chord, safe: true, idle: [], combat: [] }))
  const tones: Tone[] = Array.from({ length: 128 }, (_, at) => ['bass', at, 1, 36 + chord[0], 1])
  return { len: 128, bpm: 120, tune, harmony, idle: tones, combat: tones }
}

test('a release still sounding at the actual change can rule out an otherwise compatible pickup', () => {
  const a = track('a'), b = track('b')
  a.harmony[1].combat.push({ note: 61, at: 3, end: 4, release: 0.25 })
  assert.equal(routeHandoff(a, b, 4, 120, 0).kind, 'stagger')
  for (const mix of [0.5, 1]) {
    const route = routeHandoff(a, b, 4.25, 120.25, mix)
    assert.deepEqual(route, { kind: 'common', note: 64, resume: 124, conflicts: [61] })
    assert.equal(routeHandoff(a, b, 4.5, 120.5, mix).kind, 'stagger')
  }
  b.harmony[31].chord = [1, 5, 8]
  assert.equal(routeHandoff(a, b, 4, 120, 0).kind, 'pulse')
  b.harmony[31].safe = false
  assert.deepEqual(routeHandoff(a, b, 4, 120, 0), { kind: 'common', note: 60, resume: 0 })
})

const tracks: Record<string, Track> = {
  a: track('a'), b: track('b', [0, 5, 9]), c: track('c', [1, 5, 8]),
  missing: { ...track('missing'), harmony: undefined }, variant: track('a'), compatible: track('compatible'),
}
const style = { find: (name: string) => tracks[name], tuneOf: (name: string) => tracks[name].tune! }
const input = (theme: string) => ({ theme, attacks: 0, fighting: false, heat: 0, low: false })
function start(seed?: string) {
  const timing = new MusicTiming(style, seed)
  timing.follow(input('a'))
  for (let i = 0; i < 8 / STEP; i++) timing.step()
  return timing
}

test('bridges carry the pulse, sound one shared note at most, then admit only the new bass', () => {
  for (const name of ['b', 'c', 'missing', 'compatible']) {
    const clock = start('game')
    clock.follow(input(name))
    for (let i = 0; i < 8 / STEP; i++) {
      const frame = clock.step()
      const { sounds } = renderMedley(frame)
      const pitches = sounds.filter(s => !isPercussion(s.tone[0]))
      if (name === 'compatible') {
        assert.equal(frame.route?.kind, 'stagger')
        if (i % 8 === 0) assert.deepEqual(pitches.map(s => s.track.tune), [i < 32 ? 'a' : name])
        continue
      }
      assert.equal(frame.route?.kind, name === 'b' ? 'common' : 'pulse')
      if (i < 32) {
        if (i % 8 === 0) assert.ok(sounds.some(s => isPercussion(s.tone[0])))
        assert.deepEqual(pitches.map(s => s.tone[3]), name === 'b' && !i ? [60] : [])
      } else if (i % 8 === 0) assert.deepEqual(pitches.map(s => s.track.tune), [name])
    }
    assert.equal(clock.step().route, undefined)
  }
})

test('a fractional handoff restores its route and starts only the latest pending destination on time', () => {
  const clock = start('game')
  clock.step()
  clock.follow(input('b'))
  const first = clock.step()
  assert.equal(first.route?.kind, 'common')
  clock.follow(input('missing'))
  clock.follow(input('c'))
  const restored = new MusicTiming(style)
  restored.restore(JSON.parse(JSON.stringify(clock.save())))
  for (let i = 1; i < 63; i++) {
    const frame = clock.step()
    assert.deepEqual(restored.step(), frame)
    assert.equal(frame.now?.theme, 'b')
    assert.deepEqual(frame.route, first.route)
  }
  const next = clock.step()
  assert.deepEqual(restored.step(), next)
  assert.equal(next.old?.beat, 0)
  assert.equal(next.now?.theme, 'c')
})

test('same tune keeps its beat and the original player does not opt in', () => {
  const adaptive = start('game'), original = start()
  adaptive.step()
  adaptive.follow(input('variant'))
  const same = adaptive.step()
  assert.equal(same.now?.beat, STEP)
  assert.equal(same.route, undefined)
  original.follow(input('c'))
  assert.equal(original.step().route, undefined)
})
