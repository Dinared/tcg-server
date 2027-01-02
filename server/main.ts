import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { Admin } from './admin.ts'
import { CardDb } from './cardDb.ts'
import { Downloads, PRIORITY } from './downloads.ts'
import { Fronts } from './fronts.ts'
import { Mentions } from './mentions.ts'
import { readKeywords } from './keywords.ts'
import { isHost, Limit, parsePublicUrl, whoIs } from './limits.ts'
import { Plugins } from './plugins.ts'
import { Refused } from './mode.ts'
import { Editor } from './editor.ts'
import { readOurs } from './ours.ts'
import { cardModeFactory } from './modes/card.ts'
import { Rooms } from './rooms.ts'
import { Sounds } from './sounds.ts'
import { type GameSources, sources } from './sources.ts'
import { connectSockets } from './sockets.ts'
import { LARGEST, Uploads } from './uploads.ts'
import { voiceServers } from './voice.ts'

const PORT = Number(process.env.PORT ?? 3000), HOST = process.env.HOST ?? '127.0.0.1'
const production = process.env.NODE_ENV === 'production'
const ROOT = process.env.APP_ROOT ?? (import.meta.dirname ? join(import.meta.dirname, '..') : process.cwd())
const DATA = process.env.DATA_DIR ?? join(ROOT, 'data')
/** Pictures and files that an installed LackeyCCG already has are linked instead of downloaded. LACKEY_DIR= (empty) turns that off. */
const wanted = process.env.LACKEY_DIR ?? join(homedir(), 'Games/LackeyCCGWin'), LACKEY = wanted && existsSync(join(wanted, 'plugins')) ? wanted : null
const FIRST = (process.env.PLUGINS ?? 'http://magicplugin.normalitycomics.com/update/updatelist.txt https://pkmncards.com/lackey/updatelist.txt').split(/\s+/).filter(Boolean)
/** Where friends reach this server, such as https://my-table.example.net. Invitations then use it. */
const ADDRESS = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : null
/** Tells browsers how to reach each other for voice; empty for the home network only. */
const VOICE = voiceServers(process.env.VOICE_SERVERS ?? 'stun:stun.cloudflare.com:3478')
/** Tables nobody opened for so many days are deleted; 0 keeps them all. */
const DAYS = Number(process.env.TABLE_DAYS ?? 180); if (!(DAYS >= 0)) throw new Error('TABLE_DAYS must be a number of days')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' }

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

const downloads = new Downloads(), db = new CardDb(join(DATA, 'cards.db')), log = (t: string) => console.log(t)
/** What our plugins offer of one kind, by the plugin they add to. */
const from = <T>(make: (s: GameSources) => T | undefined): Record<string, T> => Object.fromEntries([...sources].flatMap(([id, s]) => { const got = make(s); return got ? [[id, got]] : [] }))
const plugins = new Plugins({ dir: join(DATA, 'plugins'), downloads, db, lackey: LACKEY, elsewhere: from(s => s.pictures?.(downloads)), news: from(s => s.news?.(downloads)), log }), ours = readOurs(join(ROOT, 'plugins')), sprites = new Map(Object.entries(from(s => s.sprites?.(join(DATA, 'sprites', s.plugin), downloads)))), fronts = new Fronts(plugins, ours, readKeywords(join(ROOT, 'plugins')), sprites)
const sounds = new Sounds(plugins, LACKEY), voices = new Map(Object.entries(from(s => s.voices?.(join(DATA, 'cries', s.plugin), downloads)))), mentions = new Mentions(db, fronts), rooms = new Rooms({ dir: join(DATA, 'rooms'), modes: [cardModeFactory({ plugins, db, fronts, mentions, downloads, voices, ours })], address: ADDRESS, voice: VOICE, records: process.env.RECORD === '1' ? join(DATA, 'records') : null }), editor = new Editor(plugins, db, fronts), uploads = new Uploads(join(DATA, 'uploads'))
const admin = new Admin({ data: DATA, plugins, rooms, uploads, days: DAYS, log })
/** Per address: questions to the server, and pictures sent to it. */
const asking = new Limit(120, 20), sending = new Limit(20, 0.02)
const POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x'), who = whoIs(req)
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin'); if (production) res.setHeader('content-security-policy', POLICY)
    if (url.pathname.startsWith('/api/') && !isHost(req) && !asking.ok(who)) return json(res, { error: 'Too fast. Wait a moment' }, 429)
    if (url.pathname.startsWith('/img/')) {
      const p = fronts.open(url.pathname.slice(5), who)
      if (p === 'waiting') return void res.writeHead(202, { 'cache-control': 'no-store', 'retry-after': '1' }).end()
      return p ? await file(res, p, 'private, max-age=86400, immutable') : void res.writeHead(404, { 'cache-control': 'no-store' }).end()
    }
    const heard = /^\/sound\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (heard) { const p = sounds.path(heard[1], heard[2]); return p ? await file(res, p, 'private, max-age=86400') : void res.writeHead(404, { 'cache-control': 'private, max-age=600' }).end() }
    const cried = /^\/cry\/([\w-]+)\/(\d{1,5})$/.exec(url.pathname)
    if (cried) { const p = await voices.get(cried[1])?.path(Number(cried[2])); return p ? await file(res, p, 'private, max-age=31536000, immutable') : void res.writeHead(404, { 'cache-control': 'private, max-age=600' }).end() }
    if (url.pathname === '/api/plugins' && req.method === 'GET') return json(res, { host: isHost(req), waiting: downloads.waiting + downloads.running, plugins: plugins.status() })
    if (url.pathname === '/api/plugins' && req.method === 'POST') {
      if (!isHost(req) || !req.headers['content-type']?.startsWith('application/json')) return json(res, { error: 'Only the host can do this, at the computer that runs the server' }, 403)
      const b = await body(req) as { update?: unknown; pictures?: unknown; on?: unknown } | null
      if (typeof b?.update === 'string' && /^https?:\/\/\S+$/.test(b.update) && URL.canParse(b.update)) { plugins.update(b.update).catch(() => {}); return json(res, {}, 202) }
      const p = typeof b?.pictures === 'string' && plugins.installed.get(b.pictures)
      if (p) { p.pictures.wantAll(b!.on === true); return json(res, {}) }
      return json(res, { error: 'Give the web address of an updatelist.txt' }, 400)
    }
    if (url.pathname === '/api/admin') {
      if (!isHost(req) || (req.method !== 'GET' && !sameSite(req))) return json(res, { error: 'Only the host can do this, at the computer that runs the server' }, 403)
      if (req.method === 'POST') {
        const b = await body(req) as Record<string, unknown> | null
        if (b && 'publicUrl' in b) {
          const next = parsePublicUrl(b.publicUrl)
          if (next === undefined) return json(res, { error: 'Give an http:// or https:// address' }, 400)
          rooms.setAddress(next)
          return json(res, { address: next })
        }
        if (b?.backup === true) admin.backup(); else if (typeof b?.putBack === 'string') return json(res, { tables: admin.putBack(b.putBack) })
        else if (typeof b?.table === 'string') { rooms.remove(b.table); admin.forget() } else if (typeof b?.plugin === 'string') admin.removePlugin(b.plugin); else return json(res, { error: 'Not known' }, 400)
        return json(res, {})
      }
      return json(res, await admin.status())
    }
    if (url.pathname === '/api/say' && req.method === 'POST') {
      if (!isHost(req) || !sameSite(req)) return json(res, { error: 'Only the host can do this, at the computer that runs the server' }, 403)
      const b = await body(req) as Record<string, unknown> | null, room = rooms.get(String(b?.table)); if (!room) return json(res, { error: 'This table does not exist' }, 404)
      room.speak(String(b?.name ?? ''), String(b?.text ?? ''), typeof b?.lang === 'string' ? b.lang : undefined, b?.aloud !== false); return json(res, {})
    }
    if (url.pathname === '/api/cards') {
      const q = url.searchParams, id = q.get('plugin') ?? ''
      if (!plugins.installed.has(id)) return json(res, { error: 'That plugin is not installed' }, 404)
      // Pictures of the previous search are no longer looked at. What is still on screen asks again by itself.
      downloads.keepOnly(`view ${who}`, new Set())
      const format = q.get('format'), got = db.search(id, (q.get('q') ?? '').slice(0, 300), Math.max(0, Math.floor(Number(q.get('from')) || 0)), 60, { ...(format ? editor.allowed(plugins.installed.get(id)!, format) : {}), one: q.has('one') })
      return json(res, { total: got.total, cards: got.cards.map(editor.card) })
    }
    if (url.pathname === '/api/mentions') {
      const q = url.searchParams, id = q.get('plugin') ?? ''
      return plugins.installed.has(id) ? json(res, mentions.suggest(id, q.get('sign') === '#' ? '#' : '@', (q.get('q') ?? '').slice(0, 150))) : json(res, { error: 'That plugin is not installed' }, 404)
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
        if (what === 'legal') return json(res, editor.legal(p, String(b?.format), Array.isArray(b?.names) ? b.names.slice(0, 1500).map(String) : []))
      }
      return json(res, { error: 'Not found' }, 404)
    }
    if (url.pathname === '/api/games') return json(res, rooms.games())
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (!sameSite(req)) return json(res, { error: 'Not from another page' }, 403)
      const b = await body(req) as { plugin?: unknown; game?: unknown; mode?: unknown; password?: unknown } | null
      return json(res, { id: rooms.create(String(b?.game ?? b?.plugin), typeof b?.password === 'string' ? b.password : '', typeof b?.mode === 'string' ? b.mode : undefined).id }, 201)
    }
    const inRoom = /^\/api\/rooms\/([\w-]+)(?:\/(decks|portrait|mat))?$/.exec(url.pathname)
    if (inRoom) {
      const room = rooms.get(inRoom[1]), what = inRoom[2] as 'decks' | 'portrait' | 'mat' | undefined
      if (!room) return json(res, { error: 'This table does not exist' }, 404)
      if (!what) return json(res, { plugin: room.saved.plugin, locked: !!room.saved.password, playersOnly: !!room.saved.playersOnly, players: Object.values(room.saved.players).map(p => ({ name: room.saved.password ? '' : p.name, color: p.color })) })
      if (what === 'decks') return json(res, room.deckNames())
      const key = String(req.headers['x-key'] ?? '')
      if (!sameSite(req) || !(req.method === 'PUT' || req.method === 'DELETE')) return json(res, { error: 'Not allowed' }, 403)
      if (req.method === 'PUT' && !sending.ok(who)) return json(res, { error: 'Too many pictures. Wait a while' }, 429)
      const name = req.method === 'DELETE' ? null : room.knows(key) ? uploads.add(await bytes(req, LARGEST)) : null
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
const vite = production || process.env.NO_VITE === '1' ? null : await (await import('vite')).createServer({ configFile: join(ROOT, 'vite.config.ts'), server: { middlewareMode: { server }, hmr: { server } }, appType: 'spa' })
await plugins.open()
connectSockets(server, rooms, sameSite)
setInterval(() => rooms.tick(), 1000).unref()
let stopping = false
const stop = () => { if (stopping) return; stopping = true; rooms.close(); db.close(); process.exit(0) }
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, stop)
if (process.env.EXIT_ON_STDIN_EOF === '1') {
  process.stdin.resume()
  process.stdin.once('end', stop)
  process.stdin.once('close', stop)
}
server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use already. Is the server running? Otherwise start it with PORT=3001` : e); process.exit(1) })
server.listen(PORT, HOST, () => {
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : PORT
  console.log(`Table ready: http://${HOST}:${port}${ADDRESS ? `\nFor friends: ${ADDRESS}` : ''}`)
})
const gone = plugins.removed()
for (const u of FIRST) if (!gone.includes(u) && ![...plugins.installed.values()].some(p => p.saved.url === u)) plugins.update(u).catch(() => {})
plugins.daily(); admin.daily(); setInterval(() => { plugins.daily(); admin.daily(); sounds.forget() }, 3_600_000).unref()
