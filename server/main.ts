import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { demo, imagePath } from './demo.ts'
import { parseRoll, roll } from './roll.ts'

const PORT = Number(process.env.PORT ?? 3000), HOST = process.env.HOST ?? '127.0.0.1'
const production = process.env.NODE_ENV === 'production'
const ROOT = join(import.meta.dirname, '..')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' }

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
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': cache })
  createReadStream(path).on('error', () => res.destroy()).pipe(res)
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname.startsWith('/img/')) {
      const path = imagePath(url.pathname.slice(5))
      return path ? await file(res, path, 'private, max-age=86400, immutable') : void res.writeHead(404).end()
    }
    if (url.pathname === '/api/demo') {
      const n = (k: string, d: number, max: number) => Math.min(max, Math.max(1, Number(url.searchParams.get(k)) || d))
      return json(res, demo(url.searchParams.get('game') === 'magic' ? 'magic' : 'pokemon', n('players', 2, 10), n('size', 60, 200)))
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
server.listen(PORT, HOST, () => console.log(`Table ready: http://${HOST}:${PORT}`))
