import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { CardDb } from './cardDb.ts'
import { Downloads, PRIORITY } from './downloads.ts'
import { Fronts } from './fronts.ts'
import { Plugins } from './plugins.ts'
import { Refused } from './game.ts'
import { Editor } from './editor.ts'
import { readOurs } from './ours.ts'
import { Rooms } from './rooms.ts'
import { Sounds } from './sounds.ts'
import { connectSockets } from './sockets.ts'
import { LARGEST, Uploads } from './uploads.ts'

const PORT = Number(process.env.PORT ?? 3000), HOST = process.env.HOST ?? '127.0.0.1'
const production = process.env.NODE_ENV === 'production'
const ROOT = join(import.meta.dirname, '..')
const DATA = process.env.DATA_DIR ?? join(ROOT, 'data')
/** Pictures and files that an installed LackeyCCG already has are linked instead of downloaded. LACKEY_DIR= (empty) turns that off. */
const wanted = process.env.LACKEY_DIR ?? join(homedir(), 'Games/LackeyCCGWin'), LACKEY = wanted && existsSync(join(wanted, 'plugins')) ? wanted : null
const FIRST = (process.env.PLUGINS ?? 'http://magicplugin.normalitycomics.com/update/updatelist.txt https://pkmncards.com/lackey/updatelist.txt').split(/\s+/).filter(Boolean)
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' }

const json = (res: ServerResponse, value: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
}
async function bytes(req: IncomingMessage, most: number): Promise<Buffer> {
  const parts: Buffer[] = []; let size = 0
  for await (const c of req) { size += c.length; if (size > most) throw new TypeError('too large'); parts.push(c) }
  return Buffer.concat(parts)
}
async function body(req: IncomingMessage, most = 64_000): Promise<unknown> { const b = await bytes(req, most); try { return JSON.parse(b.toString()) } catch { throw new TypeError('not JSON') } }
/** Browsers say which page a request comes from. Other sites must not play for you. */
const sameSite = (req: IncomingMessage) => { const o = req.headers.origin; return !!o && URL.canParse(o) && new URL(o).host === req.headers.host }
async function file(res: ServerResponse, path: string, cache: string) {
  const s = await stat(path).catch(() => null)
  if (!s?.isFile()) { res.writeHead(404).end(); return }
  res.writeHead(200, { 'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': cache, 'x-content-type-options': 'nosniff' })
  createReadStream(path).on('error', () => res.destroy()).pipe(res)
}

/** Installing and downloading is for whoever sits at the server, not for guests, tunnels or other web pages. */
function isHost(req: IncomingMessage) {
  const from = req.socket.remoteAddress ?? '', host = (req.headers.host ?? '').replace(/:\d+$/, '')
  return /^(::1|(::ffff:)?127\.)/.test(from) && ['localhost', '127.0.0.1', '[::1]'].includes(host) && !req.headers['x-forwarded-for'] && !req.headers.forwarded
}

const downloads = new Downloads(), db = new CardDb(join(DATA, 'cards.db')), log = (t: string) => console.log(t)
const plugins = new Plugins({ dir: join(DATA, 'plugins'), downloads, db, lackey: LACKEY, log }), ours = readOurs(join(ROOT, 'plugins')), fronts = new Fronts(plugins, ours)
const sounds = new Sounds(plugins, LACKEY), rooms = new Rooms({ dir: join(DATA, 'rooms'), plugins, db, fronts, downloads, sounds, ours }), editor = new Editor(plugins, db, fronts), uploads = new Uploads(join(DATA, 'uploads'))

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname.startsWith('/img/')) {
      const p = fronts.open(url.pathname.slice(5), req.socket.remoteAddress ?? '')
      if (p === 'waiting') return void res.writeHead(202, { 'cache-control': 'no-store', 'retry-after': '1' }).end()
      return p ? await file(res, p, 'private, max-age=86400, immutable') : void res.writeHead(404, { 'cache-control': 'no-store' }).end()
    }
    const heard = /^\/sound\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (heard) { const p = sounds.path(heard[1], heard[2]); return p ? await file(res, p, 'private, max-age=86400') : void res.writeHead(404, { 'cache-control': 'private, max-age=600' }).end() }
    if (url.pathname === '/api/plugins' && req.method === 'GET') return json(res, { host: isHost(req), waiting: downloads.waiting + downloads.running, plugins: plugins.status() })
    if (url.pathname === '/api/plugins' && req.method === 'POST') {
      if (!isHost(req) || !req.headers['content-type']?.startsWith('application/json')) return json(res, { error: 'Only the host can do this, at the computer that runs the server' }, 403)
      const b = await body(req) as { update?: unknown; pictures?: unknown; on?: unknown } | null
      if (typeof b?.update === 'string' && /^https?:\/\/\S+$/.test(b.update) && URL.canParse(b.update)) { plugins.update(b.update).catch(() => {}); return json(res, {}, 202) }
      const p = typeof b?.pictures === 'string' && plugins.installed.get(b.pictures)
      if (p) { p.pictures.wantAll(b!.on === true); return json(res, {}) }
      return json(res, { error: 'Give the web address of an updatelist.txt' }, 400)
    }
    if (url.pathname === '/api/cards') {
      const q = url.searchParams, id = q.get('plugin') ?? ''
      if (!plugins.installed.has(id)) return json(res, { error: 'That plugin is not installed' }, 404)
      // Pictures of the previous search are no longer looked at. What is still on screen asks again by itself.
      downloads.keepOnly(`view ${req.socket.remoteAddress ?? ''}`, new Set())
      const format = q.get('format'), got = db.search(id, (q.get('q') ?? '').slice(0, 300), Math.max(0, Math.floor(Number(q.get('from')) || 0)), 60, { sets: format ? editor.sets(plugins.installed.get(id)!, format) : undefined, one: q.has('one') })
      return json(res, { total: got.total, cards: got.cards.map(editor.card) })
    }
    if (url.pathname.startsWith('/api/editor/')) {
      const what = url.pathname.slice(12), q = url.searchParams, p = plugins.installed.get(q.get('plugin') ?? ''); if (!p) return json(res, { error: 'That plugin is not installed' }, 404)
      if (req.method === 'GET') {
        if (what === 'info') return json(res, editor.info(p))
        if (what === 'decks') return json(res, editor.list(p))
        if (what === 'deck') {
          const text = editor.file(p, q.get('file') ?? '')
          return text === null ? json(res, { error: 'There is no such deck' }, 404) : json(res, { text })
        }
      } else if (req.method === 'POST') {
        if (!sameSite(req)) return json(res, { error: 'Not from another page' }, 403)
        const b = await body(req, 400_000) as Record<string, unknown> | null, text = typeof b?.text === 'string' ? b.text : ''
        if (what === 'read') { try { return json(res, editor.read(p, text)) } catch (e) { return json(res, { error: `That deck could not be read: ${(e as Error).message}` }, 400) } }
        if (what === 'pack') { const got = editor.pack(p, String(b?.title)); return json(res, { cards: got.cards.map(editor.card), short: got.short }) }
        if (what === 'legal') { const sets = editor.sets(p, String(b?.format)); return json(res, { illegal: sets && Array.isArray(b?.names) ? db.illegal(p.id, b.names.slice(0, 1500).map(String), sets) : [] }) }
      }
      return json(res, { error: 'Not found' }, 404)
    }
    if (url.pathname === '/api/games') return json(res, plugins.status().filter(p => p.cards).map(p => ({ id: p.id, cards: p.cards })))
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!sameSite(req)) return json(res, { error: 'Not from another page' }, 403)
      const b = await body(req) as { plugin?: unknown } | null
      return json(res, { id: rooms.create(String(b?.plugin)).id }, 201)
    }
    const inRoom = /^\/api\/rooms\/([\w-]+)(?:\/(decks|portrait|mat))?$/.exec(url.pathname)
    if (inRoom) {
      const room = rooms.get(inRoom[1]), what = inRoom[2] as 'decks' | 'portrait' | 'mat' | undefined
      if (!room) return json(res, { error: 'This table does not exist' }, 404)
      if (!what) return json(res, { plugin: room.saved.plugin, players: Object.values(room.saved.players).map(p => ({ name: p.name, color: p.color })) })
      if (what === 'decks') return json(res, room.deckNames())
      const key = String(req.headers['x-key'] ?? '')
      if (!sameSite(req) || !(req.method === 'PUT' || req.method === 'DELETE')) return json(res, { error: 'Not allowed' }, 403)
      const name = req.method === 'DELETE' ? null : room.has(key) ? uploads.add(await bytes(req, LARGEST)) : null
      if (req.method === 'PUT' && !name) return json(res, { error: 'That picture cannot be used' }, 400)
      return room.setPicture(key, what, name) ? json(res, {}) : json(res, { error: 'You are not at this table' }, 403)
    }
    if (url.pathname.startsWith('/up/')) {
      const p = uploads.path(url.pathname.slice(4))
      return p ? await file(res, p, 'private, max-age=31536000, immutable') : void res.writeHead(404).end()
    }
    if (vite) return vite.middlewares(req, res)
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '')
    await file(res, join(ROOT, 'dist', rel === '/' || rel.startsWith('/t/') ? 'index.html' : rel), rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  } catch (e) {
    if (e instanceof Refused) return json(res, { error: e.message }, 400)
    if (e instanceof TypeError || e instanceof URIError) return json(res, { error: e.message }, 400)
    console.error(e)
    if (!res.headersSent) json(res, { error: 'server error' }, 500)
  }
})
const vite = production ? null : await (await import('vite')).createServer({ configFile: join(ROOT, 'vite.config.ts'), server: { middlewareMode: { server }, hmr: { server } }, appType: 'spa' })
await plugins.open()
connectSockets(server, rooms, sameSite)
setInterval(() => rooms.tick(), 1000).unref()
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { rooms.close(); process.exit(0) })
server.listen(PORT, HOST, () => console.log(`Table ready: http://${HOST}:${PORT}`))
for (const u of FIRST) if (![...plugins.installed.values()].some(p => p.saved.url === u)) plugins.update(u).catch(() => {})
plugins.daily(); setInterval(() => { plugins.daily(); sounds.forget() }, 3_600_000).unref()
