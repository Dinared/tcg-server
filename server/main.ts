import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { CardDb } from './cardDb.ts'
import { demo } from './demo.ts'
import { Downloads, PRIORITY } from './downloads.ts'
import { Fronts } from './fronts.ts'
import { Plugins } from './plugins.ts'
import { parseRoll, roll } from './roll.ts'

const PORT = Number(process.env.PORT ?? 3000), HOST = process.env.HOST ?? '127.0.0.1'
const production = process.env.NODE_ENV === 'production'
const ROOT = join(import.meta.dirname, '..')
const DATA = process.env.DATA_DIR ?? join(ROOT, 'data')
/** Pictures and files that an installed LackeyCCG already has are linked instead of downloaded. LACKEY_DIR= (empty) turns that off. */
const wanted = process.env.LACKEY_DIR ?? join(homedir(), 'Games/LackeyCCGWin'), LACKEY = wanted && existsSync(join(wanted, 'plugins')) ? wanted : null
const FIRST = (process.env.PLUGINS ?? 'http://magicplugin.normalitycomics.com/update/updatelist.txt https://pkmncards.com/lackey/updatelist.txt').split(/\s+/).filter(Boolean)
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp' }

const json = (res: ServerResponse, value: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
}
async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []; let size = 0
  for await (const c of req) { size += c.length; if (size > 64_000) throw new TypeError('too large'); parts.push(c) }
  try { return JSON.parse(Buffer.concat(parts).toString()) } catch { throw new TypeError('not JSON') }
}
async function file(res: ServerResponse, path: string, cache: string) {
  const s = await stat(path).catch(() => null)
  if (!s?.isFile()) { res.writeHead(404).end(); return }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': cache, 'x-content-type-options': 'nosniff' })
  createReadStream(path).on('error', () => res.destroy()).pipe(res)
}

/** Installing and downloading is for whoever sits at the server, not for guests, tunnels or other web pages. */
function isHost(req: IncomingMessage) {
  const from = req.socket.remoteAddress ?? '', host = (req.headers.host ?? '').replace(/:\d+$/, '')
  return /^(::1|(::ffff:)?127\.)/.test(from) && ['localhost', '127.0.0.1', '[::1]'].includes(host) && !req.headers['x-forwarded-for'] && !req.headers.forwarded
}

const downloads = new Downloads(), db = new CardDb(join(DATA, 'cards.db')), log = (t: string) => console.log(t)
const plugins = new Plugins({ dir: join(DATA, 'plugins'), downloads, db, lackey: LACKEY, log }), fronts = new Fronts(plugins)

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname.startsWith('/img/')) {
      const p = fronts.open(url.pathname.slice(5), req.socket.remoteAddress ?? '')
      if (p === 'waiting') return void res.writeHead(202, { 'cache-control': 'no-store', 'retry-after': '1' }).end()
      return p ? await file(res, p, 'private, max-age=86400, immutable') : void res.writeHead(404, { 'cache-control': 'no-store' }).end()
    }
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
      const got = db.search(id, (q.get('q') ?? '').slice(0, 200), Math.max(0, Math.floor(Number(q.get('from')) || 0)))
      return json(res, { total: got.total, cards: got.cards.map(c => ({ id: c.id, set: c.set, front: fronts.front(c, PRIORITY.browsing) })) })
    }
    if (url.pathname === '/api/demo') {
      const n = (k: string, d: number, max: number) => Math.min(max, Math.max(1, Number(url.searchParams.get(k)) || d))
      const game = url.searchParams.get('game') === 'magic' ? 'magic' : 'pokemon', p = plugins.installed.get(game)
      if (!p) return json(res, { error: `The ${game} plugin is still being installed` }, 503)
      return json(res, demo(p, db, fronts, join(plugins.folder(p.id, 'files'), 'decks'), LACKEY, n('players', 2, 10), n('size', 60, 200)))
    }
    if (url.pathname === '/api/roll' && req.method === 'POST') return json(res, roll(parseRoll(await body(req))))
    if (vite) return vite.middlewares(req, res)
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '')
    await file(res, join(ROOT, 'dist', rel === '/' ? 'index.html' : rel), rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  } catch (e) {
    if (e instanceof TypeError || e instanceof URIError) return json(res, { error: e.message }, 400)
    console.error(e)
    if (!res.headersSent) json(res, { error: 'server error' }, 500)
  }
})
const vite = production ? null : await (await import('vite')).createServer({ configFile: join(ROOT, 'vite.config.ts'), server: { middlewareMode: { server }, hmr: { server } }, appType: 'spa' })
await plugins.open()
server.listen(PORT, HOST, () => console.log(`Table ready: http://${HOST}:${PORT}`))
for (const u of FIRST) if (![...plugins.installed.values()].some(p => p.saved.url === u)) plugins.update(u).catch(() => {})
plugins.daily(); setInterval(() => plugins.daily(), 3_600_000).unref()
