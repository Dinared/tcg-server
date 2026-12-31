import assert from 'node:assert/strict'
import test from 'node:test'
import { Music, type Style } from '../client/src/music.ts'
import { options } from '../client/src/options.ts'
import { prepareReview, scenarios } from '../client/src/musicReviewScenarios.ts'

test('review presets compare the same outgoing beats and cover the named routes', () => {
  const routes = new Map(scenarios.map(scenario => {
    const baseline = prepareReview(scenario, 'baseline')
    const adaptive = prepareReview(scenario, 'adaptive')
    assert.deepEqual(baseline.event, adaptive.event)
    assert.equal(baseline.frame.old?.beat, scenario.beat)
    assert.equal(adaptive.frame.old?.beat, scenario.beat)
    assert.equal(baseline.frame.route, undefined)
    assert.equal(baseline.frame.now?.beat, adaptive.frame.now?.beat)
    if (scenario.mode === 'combat') assert.ok(adaptive.frame.old!.mix > 0.9)
    return [scenario.id, adaptive.route]
  }))
  assert.equal(routes.get('white-blue-1'), 'common')
  assert.equal(routes.get('white-blue-4'), 'pulse')
  assert.equal(routes.get('white-blue-7'), 'stagger')
  assert.equal(routes.get('grass-fire-8'), 'pulse')
  assert.equal(routes.get('pokemon-character'), 'same tune')
})

test('local playback applies a review input at the exact score step after readiness', t => {
  const scenario = scenarios[0]
  const { style, position, event } = prepareReview(scenario, 'adaptive')
  const context = { currentTime: 0, destination: {}, resume: async () => {}, close: async () => {} }
  let tick: () => void
  class AudioNode {
    connect<T>(to: T) { return to }
  }

  const stubs = {
    AudioContext: function () { return context },
    GainNode: AudioNode,
    DynamicsCompressorNode: AudioNode,
    window: { setInterval(fn: () => void) { tick = fn; return 1 } },
    clearInterval: () => {},
    document: Object.assign(new EventTarget(), { hidden: false }),
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  for (const [key, value] of Object.entries(stubs)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key))
  }
  const initialVolume = options.music
  options.music = 0.4
  t.after(() => { options.music = initialVolume })

  let ready = false
  const playback: Style = {
    ...style,
    ready: () => ready,
    instruments: () => ({ play() {}, release() {}, hush() {}, leave(done) { done?.() } }),
  }
  const music = new Music(playback)
  try {
    music.restore(position, [event])

    const poll = () => { context.currentTime += 0.01; tick() }
    for (let index = 0; index < 100; index++) poll()
    assert.equal(music.save().at, position.at)
    ready = true
    for (let index = 0; index < 1000 && music.save().at < event.at; index++) poll()
    const before = music.save()
    assert.equal(before.at, event.at)
    assert.equal(before.medley.now?.theme, scenario.outgoing)
    for (let index = 0; index < 100 && music.save().at === event.at; index++) poll()
    const after = music.save()
    assert.equal(after.at, event.at + 1)
    assert.equal(after.medley.now?.theme, scenario.incoming)
    assert.equal(after.medley.old?.beat, scenario.beat + 0.125)
    assert.equal(after.medley.route?.kind, 'common')
  } finally {
    music.close()
  }
})
