import assert from 'node:assert/strict'
import test from 'node:test'
import { tableMusicOptions, TableMusicRollout } from '../client/src/musicRollout.ts'
import { HANDHELD, type Music } from '../client/src/music.ts'
import type { MusicRequest } from '../shared/messages.ts'
import { PLAIN } from '../shared/ours.ts'
import { RoomMusic } from '../server/music.ts'

test('Pokémon tables default to adaptive music and keep trace capture development-only', () => {
  const pokemon = { ours: { ...PLAIN, extends: 'pokemon', themes: { field: 'Type', types: ['Fire'] } } }
  const options = (query: string, dev: boolean) => tableMusicOptions(pokemon, new URLSearchParams(query), dev)
  assert.deepEqual(options('', false), { adaptive: true, capture: false })
  assert.deepEqual(options('', true), { adaptive: true, capture: false })
  assert.deepEqual(options('adaptive=1&musicTrace=1', false), { adaptive: true, capture: false })
  assert.deepEqual(options('adaptive=1&musicTrace=1', true), { adaptive: true, capture: true })
  assert.deepEqual(options('adaptive=0&musicTrace=1', true), { adaptive: false, capture: false })
  assert.deepEqual(options('adaptive=0', false), { adaptive: false, capture: false })
  assert.deepEqual(tableMusicOptions({ ours: { ...pokemon.ours, extends: 'magic' } }, new URLSearchParams('adaptive=1'), true), { adaptive: false, capture: false })
  assert.deepEqual(tableMusicOptions({ ours: null }, new URLSearchParams(), false), { adaptive: false, capture: false })
})

test('local playback covers older servers and compatible scores can arrive on either side of table state', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const timers = new Map<number, { callback: () => void; delay: number }>()
  let nextTimer = 0
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout(callback: () => void, delay: number) {
        timers.set(++nextTimer, { callback, delay })
        return nextTimer
      },
      clearTimeout: (timer: number) => timers.delete(timer),
    },
  })
  t.after(() => original ? Object.defineProperty(globalThis, 'window', original) : Reflect.deleteProperty(globalThis, 'window'))

  const switches: Parameters<Music['useSync']>[0][] = []
  const requests: MusicRequest[] = []
  const rollout = new TableMusicRollout({ useSync: sync => switches.push(sync), updateSync() {} }, request => requests.push(request))

  const pong = (valid = true) => {
    const request = requests.at(-1)
    assert.ok(request?.do === 'musicPing')
    const { localSent } = request
    rollout.receive({ t: 'musicPong', localSent, serverReceived: 0, serverSent: 0 }, localSent + (valid ? 0.01 : -1))
  }

  rollout.match()
  assert.equal(switches.length, 0)
  assert.equal(requests.length, 0)

  const first = new RoomMusic(HANDHELD, 'first').snapshot(0)
  rollout.receive(first, 10)
  assert.equal(switches.length, 0)
  rollout.match(first.game)
  assert.deepEqual(requests.map(r => r.do), ['musicPing'])
  pong(false)
  assert.equal(switches.length, 0)
  pong()
  assert.ok(switches[0])

  rollout.disconnect()
  assert.equal(timers.size, 0)
  assert.equal(switches.length, 1)
  rollout.welcome()
  rollout.match()
  assert.equal(switches[1], null)

  const next = new RoomMusic(HANDHELD, 'next').snapshot(0)
  rollout.match(next.game)
  rollout.receive(first, 11)
  const future = { ...next, position: { ...next.position, version: 2 } }
  rollout.receive(future as typeof next, 11)
  assert.equal(switches.length, 2)
  assert.equal(requests.length, 1)
  rollout.receive(next, 12)
  pong()
  assert.ok(switches[2])
  assert.notEqual(switches[2], switches[0])

  const reset = new RoomMusic(HANDHELD, 'reset').snapshot(0)
  rollout.receive(reset, 13)
  assert.equal(switches.length, 3)
  rollout.match(reset.game)
  assert.equal(switches[3], null)
  pong()
  assert.ok(switches[4])

  const timeout = [...timers.values()].find(timer => timer.delay === 15_000)
  assert.ok(timeout)
  timeout.callback()
  assert.equal(switches[5], null)
  assert.equal(timers.size, 0)

  rollout.receive(reset, 14)
  pong()
  assert.ok(switches[6])
  rollout.match()
  assert.equal(switches[7], null)
  assert.equal(requests.length, 4)
})
