import type { IncomingMessage, Server } from 'node:http'
import { type WebSocket, WebSocketServer } from 'ws'
import { parseProfile, type Rooms } from './rooms.ts'

const HELLO_MS = 10_000, BEAT_MS = 20_000
/** Messages a player may send: a short burst, then this many per second. */
const BURST = 120, RATE = 40

/** Carries messages between browsers and rooms at /ws/<room>. */
export function connectSockets(server: Server, rooms: Rooms, allowed: (r: IncomingMessage) => boolean) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 300_000, perMessageDeflate: { threshold: 2000 } }), alive = new WeakSet<WebSocket>()
  server.on('upgrade', (req, socket, head) => {
    const m = /^\/ws\/([\w-]+)$/.exec(req.url ?? ''); if (!m) return // Vite has its own connection in development.
    if (!allowed(req)) return void socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    wss.handleUpgrade(req, socket, head, ws => connect(ws, m[1]))
  })
  setInterval(() => { for (const ws of wss.clients) { if (!alive.has(ws)) ws.terminate(); else { alive.delete(ws); ws.ping() } } }, BEAT_MS).unref()

  function connect(ws: WebSocket, id: string) {
    alive.add(ws); ws.on('pong', () => alive.add(ws)); ws.on('error', () => ws.terminate())
    const room = rooms.get(id), link = { send: (m: unknown) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)) }, close: () => ws.close(4001) }
    if (!room) { link.send({ t: 'gone', text: 'This table does not exist' }); return ws.close(4004) }
    let me: ReturnType<typeof room.join> = null, budget = BURST, last = Date.now()
    const hello = setTimeout(() => ws.close(4000), HELLO_MS)
    ws.on('close', () => { clearTimeout(hello); if (me) room.leave(me) })
    ws.on('message', data => {
      const now = Date.now(); budget = Math.min(BURST, budget + (now - last) / 1000 * RATE) - 1; last = now
      if (budget < 0) return ws.close(4008)
      let m: Record<string, unknown>
      try { m = JSON.parse(String(data)); if (!m || typeof m !== 'object') return } catch { return }
      try {
        // The first message says who this is: a key from an earlier visit, a profile to sit down, or neither to watch.
        if (!me) { if (m.do === 'hello') { clearTimeout(hello); me = room.join(link, typeof m.key === 'string' ? m.key : null, parseProfile(m.profile)) } return }
        room.receive(me, m)
      } catch (e) { console.error(e) }
    })
  }
}
