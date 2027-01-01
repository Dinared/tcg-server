import assert from 'node:assert/strict'
import test from 'node:test'
import { deviceReport } from '../client/src/musicDeviceReport.ts'

const epoch = 'abcdef12-0000-4000-8000-000000000001'
const beat = (step: number, serverDeadline: number, extra = {}) => ({
  step, serverDeadline, epoch, fade: false, theme: 'private-label', ...extra,
})
const trace = (...downbeats: unknown[]) => ({ version: 1, dropped: 0, downbeats })

test('the device report separates scheduling exceptions from listening notes and omits raw identifiers', () => {
  const report = deviceReport([
    trace(beat(0, 0), beat(32, 2), beat(32, 2.01), beat(64, 4)),
    trace(beat(0, 0), beat(64, 4.06)),
    { ...trace(beat(0, 0, { fade: true, recoveryBars: 2.125 }), beat(32, 2), beat(64, 4)), dropped: 1 },
  ], ['Firefox / wired', '', 'Safari / speaker'], 'Heard an echo after the retry.')
  assert.match(report, /Player 1 — Firefox \/ wired/)
  assert.match(report, /Heard an echo after the retry\.[\s\S]*Scheduled downbeats/)
  assert.match(report, /p95 60.00 ms.*above target/)
  assert.match(report, /Player 1 — 0 missing, 1 duplicate/)
  assert.match(report, /Player 2 — 1 missing/)
  assert.match(report, /Late spectator — 1 dropped/)
  assert.match(report, /1 over two bars/)
  assert.match(report, /Check restart coverage/)
  assert.ok(!report.includes(epoch) && !report.includes('private-label'))
})

test('a review needs three traces and distinguishes missing evidence from zero skew', () => {
  const a = trace(beat(0, 0))
  assert.throws(() => deviceReport([a, a], [], ''), /three listeners/)
  assert.match(deviceReport([a, a, a], [], ''), /Identical traces/)
  const report = deviceReport([a, trace(beat(32, 2)), trace(beat(64, 4))], [], '')
  assert.match(report, /No listening observations/)
  assert.match(report, /p95 unavailable/)
  assert.match(report, /recovery unavailable/)
})
