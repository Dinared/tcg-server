import assert from 'node:assert/strict'
import test from 'node:test'
import { passages, prepareCycles, preparePassage } from '../client/src/musicPassages.ts'
import { BAR, MESH, MusicTiming, STEP } from '../shared/music.ts'

for (const passage of passages) {
  const ending = passage.arrangement.startsWith('ending-')
  for (const shortEnding of ending ? [false, true] : [false]) {
    test(`${passage.id} starts one bar early and continues into the next section${shortEnding ? ' (short)' : ''}`, () => {
      const adaptive = preparePassage(passage, 'adaptive', shortEnding)
      const baseline = preparePassage(passage, 'baseline', shortEnding)
      assert.ok(adaptive.position.adaptive?.seed)
      assert.equal(adaptive.position.adaptive.seed, baseline.position.adaptive?.seed)
      assert.equal(adaptive.position.at, adaptive.startAt - BAR / STEP)
      assert.equal(adaptive.position.medley.now?.beat, adaptive.frame.now!.beat - BAR)
      assert.equal(adaptive.startAt, baseline.startAt)
      assert.equal(adaptive.endAt, baseline.endAt)
      assert.equal(adaptive.frame.now?.beat, shortEnding ? 120 : ending ? 96 : 64)
      assert.equal(adaptive.frame.now?.variation?.tune, passage.theme.replace(/-mixed$/, ''))
      assert.equal(adaptive.frame.now?.variation?.arrangement, passage.arrangement)
      assert.equal(adaptive.frame.now?.variation?.section, ending ? 3 : 2)
      if (passage.theme.includes('-colorless')) assert.equal(adaptive.track.tune, 'colorless')

      if (shortEnding) {
        const fixed = new MusicTiming(baseline.style)
        fixed.restore(adaptive.position)
        assert.equal(fixed.step().now!.variation, undefined)
      }

      const varied = new MusicTiming(adaptive.style)
      const original = new MusicTiming(baseline.style)
      varied.restore(adaptive.position)
      original.restore(baseline.position)
      while (varied.nextStep <= adaptive.endAt) {
        const current = varied.step()
        const a = current.now!, b = original.step().now!
        assert.equal(a.beat, b.beat)
        assert.equal(a.bpm, b.bpm)
        assert.equal(a.mix, b.mix)
        assert.equal(a.mix, passage.mode === 'combat' ? 1 : 0)
        assert.equal(b.variation, undefined)
        if (current.at === adaptive.startAt) assert.deepEqual(current, adaptive.frame)
        if (current.at >= adaptive.startAt && current.at < adaptive.endAt) {
          assert.equal(a.variation?.arrangement, passage.arrangement)
        }
        if (current.at === adaptive.endAt) {
          if (ending) assert.equal(a.variation?.arrangement, 'opening')
          else assert.ok(a.variation?.arrangement.startsWith('ending-'))
        }
      }
    })
  }
}

for (const theme of new Set(passages.map(passage => passage.theme))) {
  test(`${theme} cycle comparison enters combat halfway through the opening at the same beat`, () => {
    const passage = passages.find(passage => passage.theme === theme)!
    const adaptive = prepareCycles(passage, 'adaptive')
    const baseline = prepareCycles(passage, 'baseline')
    assert.deepEqual(adaptive.events, baseline.events)
    assert.equal(adaptive.position.adaptive?.seed, baseline.position.adaptive?.seed)
    assert.equal(adaptive.position.at, baseline.position.at)
    assert.deepEqual(adaptive.position.input, baseline.position.input)
    const [combat] = adaptive.events
    assert.equal(combat.at, (MESH + 4 * BAR) / STEP)

    const varied = new MusicTiming(adaptive.style)
    const original = new MusicTiming(baseline.style)
    varied.restore(adaptive.position)
    original.restore(baseline.position)
    const endAt = (MESH + 3 * adaptive.track.len) / STEP
    const endings = new Set<string>()
    for (let at = 0; at < endAt; at++) {
      const a = varied.step(adaptive.events).now!, b = original.step(baseline.events).now!
      assert.equal(a.beat, b.beat)
      assert.equal(a.bpm, b.bpm)
      assert.equal(a.mix, b.mix)
      assert.equal(b.variation, undefined)
      if (at >= MESH / STEP) {
        assert.equal(a.variation?.tune, theme.replace(/-mixed$/, ''))
        assert.equal(a.variation?.section, Math.floor((at * STEP - MESH) / (8 * BAR)))
      }
      if (at < combat.at) assert.equal(a.mix, 0)
      if (at === combat.at) assert.equal(a.beat, 4 * BAR)
      if (at === combat.at + BAR / STEP) assert.ok(a.mix > 0)
      if (a.variation?.arrangement.startsWith('ending-')) endings.add(a.variation.arrangement)
    }
    assert.deepEqual(endings, new Set(['ending-fall', 'ending-rise']))
  })
}

test('later cycle shortcuts replay both backing patterns at matched beats and intensity', () => {
  for (const theme of ['water-mixed', 'green-mixed']) {
    for (const mode of ['calm', 'combat']) {
      const passage = passages.find(item => item.theme === theme && item.mode === mode)!
      const patterns = new Set<string>()
      for (const skip of [1, 2] as const) {
        const players = (['adaptive', 'baseline'] as const).map(version => {
          const { style, position, events, track } = prepareCycles(passage, version, skip)
          assert.equal(position.at * STEP, MESH + skip * track.len - BAR)
          assert.deepEqual(events, [])
          const timing = new MusicTiming(style)
          timing.restore(JSON.parse(JSON.stringify(position)))
          return timing
        })
        for (let beat = -BAR; beat <= 32; beat += STEP) {
          const [a, b] = players.map(player => player.step().now!)
          assert.equal(a.beat, b.beat)
          assert.equal(a.bpm, b.bpm)
          assert.equal(a.mix, b.mix)
          assert.equal(a.mix, mode === 'combat' ? 1 : 0)
          assert.equal(b.variation, undefined)
          if (beat === 0 || beat === 32) {
            assert.equal(a.beat, beat)
            assert.ok(a.variation?.pattern)
            patterns.add(a.variation.pattern)
          }
        }
      }
      assert.deepEqual(patterns, new Set(['offbeat', 'downbeat']))
    }
  }
})
