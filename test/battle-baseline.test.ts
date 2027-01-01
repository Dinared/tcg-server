import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { animate } from '../client/src/battle/animations.ts'
import { ATTACK_KEYS, EFFECT_KEYS, TACKLE, type BattleKey, type BattleOutcome } from '../shared/battle.ts'
import { fakeCast, hit, outcomesOf, snapshotTimeline, tgt } from './battle-casts.ts'

const KEYS: BattleKey[] = [...ATTACK_KEYS, ...EFFECT_KEYS, TACKLE]
const baseline = JSON.parse(readFileSync(new URL('./fixtures/battle-baseline.json', import.meta.url), 'utf8')) as {
  version: number
  cases: Record<string, Record<string, unknown>>
}
const poisonOutcomes = (key: BattleKey): BattleOutcome[] => {
  const first = outcomesOf(key).find(o => o.what === 'hit'), where = first?.what === 'hit' ? first.target : tgt()
  return [...outcomesOf(key), { what: 'condition', target: where, which: 'poisoned' }]
}

test('the 27 existing keys match their captured baseline defaults, from both seats and all sampled outcomes', () => {
  const baselineKeys = Object.keys(baseline.cases) as BattleKey[]
  assert.equal(baselineKeys.length, 27)
  assert.equal(baseline.version, 1)
  for (const key of baselineKeys) {
    assert.ok(KEYS.includes(key), `baseline key ${key} is not in the registry`)
    const expected = baseline.cases[key]
    assert.ok(expected, `missing baseline for ${key}`)
    for (const yaw of [0, Math.PI]) {
      const seat = yaw === 0 ? 'near' : 'far'
      const cases: [string, ReturnType<typeof snapshotTimeline>][] = [
        [`hit-${seat}`, snapshotTimeline(animate(fakeCast(key, outcomesOf(key), { yaw })))],
        [`miss-${seat}`, snapshotTimeline(animate(fakeCast(key, outcomesOf(key), { yaw, missed: true })))],
        [`poisoned-${seat}`, snapshotTimeline(animate(fakeCast(key, poisonOutcomes(key), { yaw })))],
        [`prevented-${seat}`, snapshotTimeline(animate(fakeCast(key, [hit(tgt(), 0, { prevented: true })], { yaw })))],
      ]
      if (yaw === 0) cases.push(['calm-near', snapshotTimeline(animate(fakeCast(key, outcomesOf(key), { calm: true })))])
      for (const [name, now] of cases) assert.deepEqual(now, expected[name], `${key} ${name} differs from its captured baseline`)
    }
  }
})
