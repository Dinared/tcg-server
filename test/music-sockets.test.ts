import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { WebSocket } from 'ws'
import { connectSockets } from '../server/sockets.ts'
import type { ToClient } from '../shared/messages.ts'
import { plugins } from './course.ts'
import { setup } from './room.ts'

test('only listening sockets get scores and a backlog drops music without losing moves', { timeout: 10000 }, async t => {
  const { rooms, ours } = setup(t)
  ours.set('test', plugins.get('pokemon')!)
  const room = rooms.create('test')
  const server = createServer()
  connectSockets(server, rooms, () => true)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const port = address.port
  const clients: WebSocket[] = []
  async function join(name: string, music?: number) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/${room.id}`)
    clients.push(socket)
    const messages = on(socket, 'message')
    await once(socket, 'open')
    const send = (value: unknown) => socket.send(JSON.stringify(value))
    send({ do: 'hello', profile: { name, color: '#123456' }, music })
    return async (move = false) => {
      send({ do: 'musicSnapshot' })
      send({ do: 'musicPing', localSent: 1 })
      if (move) send({ do: 'spawn', name: 'Marker', at: [{ x: 1, z: 1 }] })
      // The response to this request follows all earlier replies on the same socket.
      send({ do: 'saves' })
      const received: string[] = []
      for (;;) {
        const packet: ToClient = JSON.parse(String((await messages.next()).value![0]))
        if (packet.t === 'saves') return received
        received.push(packet.t)
      }
    }
  }
  try {
    const legacy = await join('Legacy')
    const listener = await join('Listener', 1)
    const isMusic = (tag: string) => tag === 'music' || tag === 'musicPong'
    assert.deepEqual((await legacy()).filter(isMusic), [])
    const initial = await listener()
    assert.ok(initial.includes('music') && initial.includes('musicPong'))
    const backlog = t.mock.getter(WebSocket.prototype, 'bufferedAmount', () => 1024 * 1024)
    const delayed = await listener(true)
    assert.deepEqual(delayed.filter(isMusic), [])
    assert.ok(delayed.includes('state'))
    assert.ok((await legacy()).includes('state'))
    backlog.mock.restore()
    assert.deepEqual((await listener()).filter(isMusic), ['music', 'musicPong'])
  } finally {
    await Promise.all(clients.map(async client => {
      if (client.readyState === WebSocket.CLOSED) return
      const closed = once(client, 'close')
      client.close()
      await closed
    }))
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
