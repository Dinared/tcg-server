import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPictureFetcher } from '../client/src/pictures.ts'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('fetchPicture caps concurrency at 6 in-flight requests', async () => {
  let active = 0
  let peak = 0
  const gate = new Map<string, ReturnType<typeof deferred<Response>>>()
  const fetcher = createPictureFetcher({
    maxConcurrent: 6,
    fetchImpl: async url => {
      active++
      peak = Math.max(peak, active)
      const d = deferred<Response>()
      gate.set(url, d)
      try {
        return await d.promise
      } finally {
        active--
      }
    },
  })

  const tasks = Array.from({ length: 20 }, (_, i) => fetcher(`/img/c${i}`))
  await new Promise(ok => setImmediate(ok))
  assert.equal(peak, 6)
  assert.equal(gate.size, 6)

  let nextRelease = 0
  while (nextRelease < 20) {
    for (const [url, d] of [...gate.entries()]) {
      gate.delete(url)
      d.resolve(new Response(`ok:${url}`, { status: 200 }))
      nextRelease++
    }
    await new Promise(ok => setImmediate(ok))
  }

  const responses = await Promise.all(tasks)
  assert.equal(peak, 6)
  assert.equal(responses.length, 20)
  for (let i = 0; i < 20; i++) {
    assert.equal(await responses[i].text(), `ok:/img/c${i}`)
  }
})

test('fetchPicture deduplicates concurrent requests for the same URL with independent bodies', async () => {
  let calls = 0
  const d = deferred<Response>()
  const fetcher = createPictureFetcher({
    fetchImpl: async () => {
      calls++
      return await d.promise
    },
  })

  const p1 = fetcher('/img/same')
  const p2 = fetcher('/img/same')
  const p3 = fetcher('/img/same')
  await new Promise(ok => setImmediate(ok))
  assert.equal(calls, 1)

  d.resolve(new Response('shared-bytes', { status: 200 }))
  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  assert.equal(await r1.text(), 'shared-bytes')
  assert.equal(await r2.text(), 'shared-bytes')
  assert.equal(await r3.text(), 'shared-bytes')
})

test('fetchPicture releases concurrency slot while sleeping after 202', async () => {
  const sleepGate = deferred<void>()
  let slowCalls = 0
  let otherCalledWhileSleeping = false
  let sleeping = false
  const fetcher = createPictureFetcher({
    maxConcurrent: 1,
    sleep: async () => {
      sleeping = true
      await sleepGate.promise
      sleeping = false
    },
    fetchImpl: async url => {
      if (url === '/img/slow') {
        slowCalls++
        if (slowCalls === 1) return new Response(null, { status: 202 })
        return new Response('ready', { status: 200 })
      }
      if (sleeping) otherCalledWhileSleeping = true
      return new Response('fast', { status: 200 })
    },
  })

  const slowPromise = fetcher('/img/slow')
  await new Promise(ok => setImmediate(ok))
  assert.equal(sleeping, true)

  const fastRes = await fetcher('/img/fast')
  assert.equal(await fastRes.text(), 'fast')
  assert.equal(otherCalledWhileSleeping, true)

  sleepGate.resolve()
  const slowRes = await slowPromise
  assert.equal(await slowRes.text(), 'ready')
  assert.equal(slowCalls, 2)
})

test('fetchPicture retries 429 and 503 using Retry-After and backoff, then returns after exhaustion', async () => {
  const sleeps: number[] = []
  let attempts = 0
  const fetcher = createPictureFetcher({
    maxRetries: 3,
    random: () => 0,
    sleep: async ms => { sleeps.push(ms) },
    fetchImpl: async url => {
      attempts++
      if (url === '/img/recover') {
        if (attempts === 1) return new Response(null, { status: 429, headers: { 'retry-after': '2' } })
        if (attempts === 2) return new Response(null, { status: 503 })
        return new Response('recovered', { status: 200 })
      }
      return new Response('limited', { status: 429 })
    },
  })

  const okRes = await fetcher('/img/recover')
  assert.equal(okRes.status, 200)
  assert.equal(await okRes.text(), 'recovered')
  assert.deepEqual(sleeps, [2000, 800])

  sleeps.length = 0
  const exhausted = await fetcher('/img/always-429')
  assert.equal(exhausted.status, 429)
  assert.equal(await exhausted.text(), 'limited')
  assert.deepEqual(sleeps, [400, 800, 1600])
})

test('fetchPicture skips queued requests when wanted() becomes false', async () => {
  const blocker = deferred<Response>()
  const called: string[] = []
  let stillWanted = true
  const fetcher = createPictureFetcher({
    maxConcurrent: 1,
    fetchImpl: async url => {
      called.push(url)
      if (url === '/img/first') return await blocker.promise
      return new Response('ok', { status: 200 })
    },
  })

  const first = fetcher('/img/first')
  const cancelled = fetcher('/img/cancelled', () => stillWanted)
  const third = fetcher('/img/third')

  stillWanted = false
  blocker.resolve(new Response('first', { status: 200 }))

  assert.equal((await first).status, 200)
  await assert.rejects(() => cancelled, /no longer needed/)
  assert.equal((await third).status, 200)
  assert.deepEqual(called, ['/img/first', '/img/third'])
})
