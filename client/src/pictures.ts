export interface PictureFetcherOptions {
  maxConcurrent?: number
  maxRetries?: number
  fetchImpl?: (url: string) => Promise<Response>
  sleep?: (ms: number) => Promise<void>
  random?: () => number
}

interface Waiter {
  wanted: () => boolean
  resolve: (response: Response) => void
  reject: (reason: unknown) => void
}

interface Entry {
  waiters: Set<Waiter>
}

const defaultSleep = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms))

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null
  const trimmed = header.trim()
  if (!trimmed) return null
  const secs = Number(trimmed)
  if (!Number.isFinite(secs) || secs < 0) return null
  return Math.min(15_000, Math.max(250, secs * 1000))
}

/** Creates a picture fetcher with bounded concurrency, in-flight URL deduplication, and 202/429/503 retries. */
export function createPictureFetcher(opts: PictureFetcherOptions = {}) {
  const maxConcurrent = Math.max(1, opts.maxConcurrent ?? 6)
  const maxRetries = Math.max(0, opts.maxRetries ?? 6)
  const fetchImpl = opts.fetchImpl ?? ((url: string) => fetch(url))
  const sleep = opts.sleep ?? defaultSleep
  const random = opts.random ?? Math.random

  const inFlight = new Map<string, Entry>()
  const queue: (() => void)[] = []
  let active = 0

  const acquire = () => {
    if (active < maxConcurrent) {
      active++
      return Promise.resolve()
    }
    return new Promise<void>(resolve => {
      queue.push(resolve)
    })
  }

  const release = () => {
    const next = queue.shift()
    if (next) next()
    else active--
  }

  const prune = (entry: Entry) => {
    for (const w of [...entry.waiters]) {
      if (!w.wanted()) {
        entry.waiters.delete(w)
        w.reject(new Error('no longer needed'))
      }
    }
    return entry.waiters.size > 0
  }

  const run = async (url: string, entry: Entry) => {
    let retries = 0
    try {
      for (;;) {
        if (!prune(entry)) return
        await acquire()
        let response: Response
        try {
          if (!prune(entry)) return
          response = await fetchImpl(url)
        } finally {
          release()
        }

        if (response.status === 202) {
          void response.body?.cancel?.().catch(() => {})
          await sleep(1200 + random() * 600)
          continue
        }
        if ((response.status === 429 || response.status === 503) && retries < maxRetries) {
          const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'))
          const delay = retryAfter ?? (Math.min(8000, 400 * 2 ** retries) + random() * 300)
          retries++
          void response.body?.cancel?.().catch(() => {})
          await sleep(delay)
          continue
        }

        if (!prune(entry)) {
          void response.body?.cancel?.().catch(() => {})
          return
        }
        const waiters = [...entry.waiters]
        entry.waiters.clear()
        inFlight.delete(url)
        for (let i = 0; i < waiters.length; i++) {
          waiters[i].resolve(i < waiters.length - 1 ? response.clone() : response)
        }
        return
      }
    } catch (err) {
      const waiters = [...entry.waiters]
      entry.waiters.clear()
      inFlight.delete(url)
      for (const w of waiters) w.reject(err)
    } finally {
      if (inFlight.get(url) === entry && entry.waiters.size === 0) {
        inFlight.delete(url)
      }
    }
  }

  return function fetchPicture(url: string, wanted: () => boolean = () => true): Promise<Response> {
    if (!wanted()) return Promise.reject(new Error('no longer needed'))
    return new Promise<Response>((resolve, reject) => {
      const waiter: Waiter = { wanted, resolve, reject }
      let entry = inFlight.get(url)
      if (entry) {
        entry.waiters.add(waiter)
        return
      }
      entry = { waiters: new Set([waiter]) }
      inFlight.set(url, entry)
      void run(url, entry)
    })
  }
}

/** Fetches a picture, waiting while the server is still getting it. `wanted` stops the wait when nobody needs it any more. */
export const fetchPicture = createPictureFetcher()

export async function loadPicture(url: string, options?: ImageBitmapOptions, wanted?: () => boolean, most = 0): Promise<ImageBitmap> {
  const r = await fetchPicture(url, wanted)
  if (!r.ok) throw new Error(`${r.status} for a picture`)
  const pic = await createImageBitmap(await r.blob(), options); if (!most || pic.width <= most) return pic
  const small = await createImageBitmap(pic, { resizeWidth: most, resizeHeight: Math.round(pic.height * most / pic.width), resizeQuality: 'high' }); pic.close(); return small
}
