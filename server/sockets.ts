import type { IncomingMessage, Server } from 'node:http'
import { type WebSocket, WebSocketServer } from 'ws'
import { parseProfile, type Link, type Rooms } from './rooms.ts'

const HELLO_MS = 10_000, PASSWORD_MS = 300_000, MOST_SOCKETS = 300, BEAT_MS = 20_000
/** Messages a player may send: a short burst, then this many per second. */
const BURST = 120, RATE = 40
// Snapshots are self-contained. Let the next one catch up after a backlog.
const MUSIC_BACKLOG = 64 * 1024

/** Carries messages between browsers and rooms at /ws/<room>. */
export function connectSockets(server: Server, rooms: Rooms, allowed: (r: IncomingMessage) => boolean) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 300_000, perMessageDeflate: { threshold: 2000 } }), alive = new WeakSet<WebSocket>()
  server.on('upgrade', (req, socket, head) => {
    const m = /^\/ws\/([\w-]+)$/.exec(req.url ?? ''); if (!m) return // Vite has its own connection in development.
    if (wss.clients.size >= MOST_SOCKETS) return void socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n')
    if (!allowed(req)) return void socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    wss.handleUpgrade(req, socket, head, ws => connect(ws, m[1]))
  })
  setInterval(() => { for (const ws of wss.clients) { if (!alive.has(ws)) ws.terminate(); else { alive.delete(ws); ws.ping() } } }, BEAT_MS).unref()

  function connect(ws: WebSocket, id: string) {
    alive.add(ws); ws.on('pong', () => alive.add(ws)); ws.on('error', () => ws.terminate())
    let music = false
    const room = rooms.get(id), link: Link = {
      send(m) {
        if (ws.readyState !== ws.OPEN) return
        if ((m.t === 'music' || m.t === 'musicPong') && (!music || ws.bufferedAmount >= MUSIC_BACKLOG)) return
        ws.send(JSON.stringify(m))
      },
      close: () => ws.close(4001),
    }
    if (!room) { link.send({ t: 'gone', text: 'This table does not exist' }); return ws.close(4004) }
    let me: ReturnType<typeof room.join> = null, budget = BURST, last = Date.now()
    let hello = setTimeout(() => ws.close(4000), HELLO_MS)
    ws.on('close', () => { clearTimeout(hello); if (me) room.leave(me) })
    ws.on('message', data => {
      const now = Date.now(); budget = Math.min(BURST, budget + (now - last) / 1000 * RATE) - 1; last = now
      if (budget < 0) return ws.close(4008)
      let m: Record<string, unknown>
      try { m = JSON.parse(String(data)); if (!m || typeof m !== 'object') return } catch { return }
      try {
        // The first message says who this is: a key from an earlier visit, a profile to sit down or to `watch`, or neither to watch unseen.
        if (!me) { 
          if (m.do !== 'hello') return
          music = m.music === 1
          clearTimeout(hello); const key = typeof m.key === 'string' ? m.key : null, may = room.admits(key, m.password)
          if (may === 'full') { link.send({ t: 'gone', text: 'Too many people are at this table' }); return ws.close(4003) }
          if (may === 'yes') me = room.join(link, key, parseProfile(m.profile), m.watch === true); else { link.send({ t: 'password', text: may }); hello = setTimeout(() => ws.close(4000), PASSWORD_MS) }
          return
        }
        if (!music && (m.do === 'musicPing' || m.do === 'musicSnapshot')) return
        room.receive(me, m)
      } catch (e) { console.error(e) }
    })
  }
}
