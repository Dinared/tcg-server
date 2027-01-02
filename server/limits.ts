import type { IncomingMessage } from 'node:http'

const local = (a: string) => /^(::1|(::ffff:)?127\.)/.test(a)
const plain = (a: string) => a.replace(/^::ffff:/, '')
/** Other computers that pass visitors on, such as a web server in the same network. */
const PROXIES = new Set((process.env.PROXY ?? '').split(/[\s,]+/).filter(Boolean))
/** The address a request comes from. A tunnel on this computer or a known proxy passes on whom it speaks for, in the last entry; anyone could have written the others. */
export function whoIs(req: Pick<IncomingMessage, 'headers' | 'socket'>, proxies: Set<string> = PROXIES): string {
  const from = req.socket.remoteAddress ?? '', passed = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()
  return (local(from) || proxies.has(plain(from))) && /^[\da-f.:]{3,45}$/i.test(passed) ? passed : from
}
/** Administration is for whoever sits at the server, not for guests, tunnels or other web pages. */
export function isHost(req: Pick<IncomingMessage, 'headers' | 'socket'>): boolean {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '')
  return local(req.socket.remoteAddress ?? '') && ['localhost', '127.0.0.1', '[::1]'].includes(host) && !['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip', 'cf-connecting-ip'].some(h => req.headers[h])
}
/** Validates a runtime public URL override: null/empty clears it, valid http(s) URL normalizes to origin, anything else is undefined. */
export function parsePublicUrl(raw: unknown): string | null | undefined {
  if (raw === null) return null
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!URL.canParse(trimmed)) return undefined
  const u = new URL(trimmed)
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || !u.hostname) return undefined
  return u.origin
}
/** Lets everyone do something a number of times in a row, and after that only so often. */
export class Limit {
  private left = new Map<string, { n: number; at: number }>()
  private burst: number; private perSecond: number
  constructor(burst: number, perSecond: number) { this.burst = burst; this.perSecond = perSecond }
  ok(who: string, now = Date.now()): boolean {
    // Those who have waited long enough need no entry.
    if (this.left.size > 5000) for (const [k, v] of this.left) if (v.n + (now - v.at) / 1000 * this.perSecond >= this.burst) this.left.delete(k)
    const l = this.left.get(who), n = l ? Math.min(this.burst, l.n + (now - l.at) / 1000 * this.perSecond) : this.burst
    this.left.set(who, { n: n < 1 ? n : n - 1, at: now }); return n >= 1
  }
}
