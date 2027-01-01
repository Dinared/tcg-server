import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { MusicOutput } from '../client/src/musicOutput.ts'

class Gain {
  destination: unknown
  changes: [number, number][] = []
  gain = {
    setValueAtTime: (value: number, time: number) => this.changes.push([value, time]),
    linearRampToValueAtTime: (value: number, time: number) => this.changes.push([value, time]),
  }
  connect(destination: unknown) { this.destination = destination }
  disconnect() { this.destination = undefined }
}

test('routed releases fade scheduled bass and pitch without cutting percussion', t => {
  const stops: { time: number; complete: () => void }[] = []
  class Cleanup {
    onended?: () => void
    connect() {}
    start() {}
    stop(time: number) { stops.push({ time, complete: () => this.onended?.() }) }
  }
  Object.defineProperties(globalThis, {
    GainNode: { configurable: true, value: Gain },
    ConstantSourceNode: { configurable: true, value: Cleanup },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'GainNode')
    Reflect.deleteProperty(globalThis, 'ConstantSourceNode')
  })

  const out = {} as AudioNode, context = { currentTime: 1 } as BaseAudioContext
  const buses = new MusicOutput(context, out, gate => gate as unknown as Gain, true)
  const bass = buses.forPart('bass'), pitched = buses.forPart('lead'), percussion = buses.forPart('drum')
  assert.equal(buses.forPart('timpani'), pitched)
  assert.equal(buses.forPart('sub'), bass)
  buses.release('bass', 2)
  assert.deepEqual(bass.changes, [[1, 1.975], [0, 2]])
  assert.deepEqual(pitched.changes, [])
  assert.equal(bass.destination, out)
  assert.equal(stops[0].time, 2)
  stops[0].complete()
  assert.equal(bass.destination, undefined)
  const nextBass = buses.forPart('bass')
  assert.notEqual(nextBass, bass)
  assert.equal(nextBass.destination, out)

  buses.release('pitch', 3)
  assert.deepEqual(pitched.changes, [[1, 2.975], [0, 3]])
  assert.deepEqual(nextBass.changes, [[1, 2.975], [0, 3]])
  assert.equal(buses.forPart('drum'), percussion)
  assert.deepEqual(percussion.changes, [])
  assert.equal(percussion.destination, out)
  const held = buses.forPart('lead2'), low = buses.forPart('bass2')
  buses.release('pitch', 4.6, 4)
  for (const channel of [held, low]) {
    assert.deepEqual(channel.changes, [[1, 4], [0, 4.6]])
    assert.equal(channel.destination, out)
  }
  assert.equal(buses.forPart('drum'), percussion)
  assert.deepEqual(percussion.changes, [])
  for (const stop of stops.filter(s => s.time === 4.6)) stop.complete()
  assert.equal(held.destination, undefined)
  assert.equal(low.destination, undefined)
  buses.clear()
  assert.equal(pitched.destination, undefined)
  assert.equal(nextBass.destination, undefined)
  assert.equal(percussion.destination, undefined)

  const legacy = new MusicOutput(context, out, gate => gate)
  assert.equal(legacy.forPart('lead'), legacy.forPart('bass'))
  assert.equal(legacy.forPart('lead'), legacy.forPart('drum'))
})
