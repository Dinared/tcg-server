import assert from 'node:assert/strict'
import test from 'node:test'
import { passages, preparePassage } from '../client/src/musicPassages.ts'
import { BAR, MusicTiming, STEP } from '../shared/music.ts'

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
      assert.equal(adaptive.frame.now?.variation?.arrangement, passage.arrangement)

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
