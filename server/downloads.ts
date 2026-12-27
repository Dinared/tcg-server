import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

export class HttpError extends Error {
  status: number
  constructor(status: number, url: string) { super(`${status} from ${new URL(url).host}`); this.status = status }
}
/** Lower goes first. */
export const PRIORITY = { plugin: 0, table: 1, hand: 2, top: 3, browsing: 4, deck: 5, /** Only a better version of what is there. */ better: 5.5, all: 6 } as const

interface Job {
  key: string; run: () => Promise<void>
  /** Who wants it, and how badly. */
  wants: Map<string, number>
  tries: number; after: number
}
export interface Options { connections?: number; retryMs?: number; timeoutMs?: number }

const PRIVATE = /^(localhost|.*\.local|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i

/**
 * The only way this server downloads anything. At most two downloads run at once, for all players and plugins together,
 * so we never put much load on the sites that host cards for free.
 */
export class Downloads {
  private jobs = new Map<string, Job>()
  private active = new Set<string>()
  private served = new Map<string, number>()
  private turn = 0
  private timer: NodeJS.Timeout | undefined
  private rest = new Map<string, number>()
  readonly connections: number
  private readonly retryMs: number; private readonly timeoutMs: number
  allowPrivate = false
  peak = 0
  constructor(o: Options = {}) { this.connections = o.connections ?? 2; this.retryMs = o.retryMs ?? 4000; this.timeoutMs = o.timeoutMs ?? 60_000 }

  get waiting() { return this.jobs.size - this.active.size }
  get running() { return this.active.size }
  has(key: string) { return this.jobs.has(key) }

  /** Fetches one file for a plugin, ahead of all pictures. A `question` is sent along as JSON. */
  file(url: string, maxBytes = 60e6, question?: unknown): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const key = `file ${url} ${++this.turn}`
      this.want(key, 'plugins', PRIORITY.plugin, async () => { resolve(await this.get(url, maxBytes, question)) }, reject)
    })
  }
  /** Fetches a very large file straight to disk, ahead of all pictures. */
  save(url: string, path: string, maxBytes: number): Promise<void> {
    return new Promise((resolve, reject) => {
      this.want(`file ${url} ${++this.turn}`, 'plugins', PRIORITY.plugin, async () => { await pipeline(this.read(url, maxBytes, 15 * 60_000), createWriteStream(path)); resolve() }, reject)
    })
  }
  /** Queues a job once, however many want it. `failed` hears about the final failure. */
  want(key: string, who: string, priority: number, run: () => Promise<void>, failed: (e: Error) => void = () => {}) {
    let j = this.jobs.get(key)
    if (!j) this.jobs.set(key, j = { key, wants: new Map(), tries: 0, after: 0, run: () => run().catch(e => this.again(j!, e, failed)) })
    j.wants.set(who, priority)
    this.next()
  }
  /** Replaces everything `who` wants: what is no longer mentioned is dropped if nobody else needs it. */
  keepOnly(who: string, keys: Set<string>) {
    for (const j of this.jobs.values()) if (!keys.has(j.key) && j.wants.delete(who) && !j.wants.size && !this.active.has(j.key)) this.jobs.delete(j.key)
  }

  private async again(j: Job, e: Error, failed: (e: Error) => void) {
    const status = e instanceof HttpError ? e.status : 0
    const hopeless = status >= 400 && status < 500 && status !== 429 && status !== 408
    if (hopeless || j.tries >= 4) { failed(e); return }
    j.after = Date.now() + this.retryMs * 4 ** j.tries++
    throw e
  }
  private next = () => {
    while (this.active.size < this.connections) {
      const now = Date.now(); let best: Job | undefined, rank = Infinity, who = '', soonest = Infinity
      for (const j of this.jobs.values()) {
        if (this.active.has(j.key)) continue
        if (j.after > now) { soonest = Math.min(soonest, j.after); continue }
        // Equal priority: whoever was served longest ago goes first.
        for (const [w, p] of j.wants) { const r = p * 1e9 + (this.served.get(w) ?? 0); if (r < rank) { rank = r; best = j; who = w } }
      }
      if (!best) { clearTimeout(this.timer); if (soonest < Infinity) this.timer = setTimeout(this.next, soonest - now + 5); return }
      const job = best
      this.served.set(who, ++this.turn); this.active.add(job.key); this.peak = Math.max(this.peak, this.active.size)
      job.run().then(() => this.jobs.delete(job.key), () => {}).finally(() => { this.active.delete(job.key); if (!job.wants.size) this.jobs.delete(job.key); this.next() })
    }
  }

  async get(url: string, maxBytes = 20e6, question?: unknown): Promise<Uint8Array> { const parts: Uint8Array[] = []; for await (const c of this.read(url, maxBytes, this.timeoutMs, question)) parts.push(c); return Buffer.concat(parts) }
  private async *read(url: string, maxBytes: number, timeout: number, question?: unknown): AsyncGenerator<Uint8Array> {
    const u = new URL(url), check = (h: string) => { if (!this.allowPrivate && PRIVATE.test(h)) throw new HttpError(403, url) }
    if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, url)
    check(u.hostname)
    const pause = (this.rest.get(u.host) ?? 0) - Date.now()
    if (pause > 0) await new Promise(r => setTimeout(r, Math.min(pause, 120_000)))
    const r = await fetch(u, { headers: { 'user-agent': 'card-table/1.0', accept: '*/*', ...(question ? { 'content-type': 'application/json' } : {}) }, ...(question ? { method: 'POST', body: JSON.stringify(question) } : {}), signal: AbortSignal.timeout(timeout) })
    check(new URL(r.url).hostname)
    if (r.status === 429 || r.status === 503) this.rest.set(u.host, Date.now() + 1000 * Math.min(120, Number(r.headers.get('retry-after')) || 20))
    if (!r.ok) { await r.body?.cancel(); throw new HttpError(r.status, url) }
    let size = 0
    for await (const c of r.body!) { size += c.length; if (size > maxBytes) throw new HttpError(413, url); yield c }
  }
}
