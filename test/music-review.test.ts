import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { BAR, isPercussion, MESH, MusicTiming, STEP } from '../shared/music.ts'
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
  assert.equal(routes.get('white-blue-sparse'), 'stagger')
  assert.equal(routes.get('white-blue-ending-fall'), 'stagger')
  assert.equal(routes.get('white-blue-ending-rise'), 'pulse')
  assert.equal(routes.get('dragon-calm-ending-rise'), 'pulse')
})

test('passage handoffs replay seeded returns and alternate endings at matched score steps', () => {
  for (const outgoing of ['white', 'grass']) {
    for (const [arrangement, section] of [['sparse', 2], ['ending-fall', 3], ['ending-rise', 7]] as const) {
      const scenario = scenarios.find(item => item.outgoing === outgoing && item.id.endsWith(`-${arrangement}`))
      assert.ok(scenario?.passage)
      const baseline = prepareReview(scenario, 'baseline')
      const adaptive = prepareReview(scenario, 'adaptive')
      assert.equal(adaptive.frame.old?.variation?.arrangement, arrangement)
      assert.equal(adaptive.frame.old?.variation?.section, section)
      assert.ok(adaptive.frame.route)
      assert.equal(baseline.frame.old?.variation, undefined)
      assert.equal(adaptive.event.at, (MESH + scenario.passage.cycle * adaptive.from.len + scenario.beat) / STEP)
      assert.equal(adaptive.position.at, adaptive.event.at - BAR / STEP)
      assert.equal(baseline.position.at, adaptive.position.at)
      assert.equal(baseline.position.medley.now?.beat, adaptive.position.medley.now?.beat)
      assert.equal(baseline.frame.old?.bpm, adaptive.frame.old?.bpm)
      assert.equal(baseline.frame.old?.mix, adaptive.frame.old?.mix)

      const restored = new MusicTiming(adaptive.style)
      restored.restore(adaptive.position)
      while (restored.nextStep < adaptive.event.at) restored.step()
      assert.deepEqual(restored.step([adaptive.event]), adaptive.frame)
    }
  }
})

test('preview handoffs preserve the same tune or enter a new tune on its pickup', () => {
  for (const theme of ['water', 'green', 'lightning', 'red', 'psychic', 'black', 'pokemon-colorless', 'mana-colorless', 'fighting', 'darkness', 'metal', 'fairy', 'dragon']) {
    for (const mode of ['calm', 'combat']) {
      for (const [name, arrangement, section] of [
        ['sparse', 'sparse', 2], ['ending-fall', 'ending-fall', 3], ['ending-rise', 'ending-rise', 7], ['boundary', 'ending-fall', 3],
      ] as const) {
        const scenario = scenarios.find(item => item.id === `${theme}-${mode}-${name}`)
        assert.ok(scenario)
        const { frame, style, event, position, from, to } = prepareReview(scenario, 'adaptive')
        const baseline = prepareReview(scenario, 'baseline')
        assert.equal(frame.old?.variation?.tune, theme)
        assert.equal(frame.old?.variation?.arrangement, arrangement)
        assert.equal(frame.old?.variation?.section, section)
        assert.equal(frame.old?.bpm, baseline.frame.old?.bpm)
        assert.equal(frame.old?.mix, baseline.frame.old?.mix)
        if (mode === 'combat') {
          assert.equal(frame.same, true)
          assert.equal(frame.now?.beat, frame.old?.beat)
          assert.deepEqual(frame.now?.variation, frame.old?.variation)
          assert.notDeepEqual(to.combat, from.combat)
        } else {
          assert.equal(frame.same, false)
          assert.ok(frame.route)
          assert.equal(frame.now?.beat, to.len - MESH + scenario.beat % BAR)
          assert.equal(frame.now?.variation, undefined)
        }

        const restored = new MusicTiming(style)
        restored.restore(position)
        while (restored.nextStep < event.at) restored.step()
        assert.deepEqual(restored.step([event]), frame)
      }
    }
  }
})

function mockPlayback(t: TestContext) {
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

  return () => { context.currentTime += 0.01; tick() }
}

test('local playback applies a review input at the exact score step after readiness', t => {
  const scenario = scenarios[0]
  const { style, position, event } = prepareReview(scenario, 'adaptive')
  const poll = mockPlayback(t)
  let ready = false
  const playback: Style = {
    ...style,
    ready: () => ready,
    instruments: () => ({ play() {}, release() {}, hush() {}, leave(done) { done?.() } }),
  }
  const music = new Music(playback)
  try {
    music.restore(position, [event])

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

for (const scenario of scenarios.filter(item => item.id.endsWith('-ending-rise'))) {
  const { style, position, event, from, to, frame } = prepareReview(scenario, 'adaptive')
  const kind = frame.route?.kind
  if (kind !== 'common' && kind !== 'pulse') continue

  test(`adaptive high ending fades the outgoing pitch into the ${scenario.id} ${kind} handoff`, t => {
    const poll = mockPlayback(t)
    const timing = new MusicTiming(style)
    timing.restore(position)
    // Local playback starts scheduling 0.1 seconds after the mock clock starts.
    let eventTime = 0.1
    while (timing.nextStep < event.at) eventTime += STEP * timing.step().second

    const releases: { end: number; start?: number }[] = []
    let pickup: number | undefined
    const playback: Style = {
      ...style,
      ready: () => true,
      instruments: (_context, _out, track) => ({
        play(_mode, [part], at) {
          // A common route can play a bridge tone at the event itself.
          if (track === to && !isPercussion(part) && at > eventTime + 1e-6) pickup ??= at
        },
        release(group, end, start?: number) {
          if (track === from && group === 'pitch') releases.push({ end, start })
        },
        hush() {},
        leave(done) { done?.() },
      }),
    }

    const music = new Music(playback)
    try {
      music.restore(position, [event])
      for (let index = 0; index < 1000 && pickup === undefined; index++) poll()
      assert.ok(pickup !== undefined, 'the incoming pitched pickup plays')
      assert.equal(releases.length, 1, 'the outgoing pitch is released once')
      const [{ start, end }] = releases
      assert.ok(start !== undefined && Math.abs(start - eventTime) < 1e-6, 'the fade begins on the handoff step')
      assert.ok(end - start >= 0.25 - 1e-6, 'the outgoing pitch fades for at least a quarter second')
      assert.ok(end <= pickup + 1e-6, 'the outgoing fade ends by the pitched pickup')
    } finally {
      music.close()
    }
  })
}
