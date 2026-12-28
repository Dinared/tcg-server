import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test, type TestContext } from 'node:test'

// ui.ts needs a page as soon as it is loaded; sending a picture does not.
registerHooks({ resolve: (name, context, next) => (name === './ui.ts' ? { url: 'data:text/javascript,export const el = null', shortCircuit: true } : next(name, context)) })
const { fit, sharePicture, unsent } = await import('../client/src/profile.ts')

/** A browser's storage and network, until the test is over. */
function browser(t: TestContext, saved: Record<string, string>, fetch: typeof globalThis.fetch) {
  const real = { fetch: globalThis.fetch, storage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage')! }
  t.after(() => { globalThis.fetch = real.fetch; if (real.storage) Object.defineProperty(globalThis, 'localStorage', real.storage); else delete (globalThis as { localStorage?: unknown }).localStorage })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => saved[k] ?? null } })
  globalThis.fetch = fetch
}

test('a saved picture is sent without fetching its data: address, and a refusal is told', async t => {
  const saved: Record<string, string> = { mat: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0, 200]).toString('base64')}` }, sent: [string, RequestInit][] = []
  let answer = () => Response.json({})
  // As a browser does under our content security policy.
  browser(t, saved, async (url, init) => { if (String(url).startsWith('data:')) throw new TypeError('refused by the policy'); sent.push([String(url), init!]); return answer() })
  await sharePicture('r', 'key', 'mat'); const [url, init] = sent.pop()!
  assert.equal(url, '/api/rooms/r/mat'); assert.equal(init.method, 'PUT'); assert.deepEqual([...await (init.body as Blob).bytes()], [0xff, 0xd8, 0, 200])
  delete saved.mat; await sharePicture('r', 'key', 'mat'); assert.equal(sent.pop()![1].method, 'DELETE')
  answer = () => Response.json({ error: 'Too many pictures. Wait a while' }, { status: 429 }); await assert.rejects(sharePicture('r', 'key', 'mat'), /Too many pictures/)
  answer = () => { throw new TypeError('NetworkError') }; await assert.rejects(sharePicture('r', 'key', 'mat'), /does not answer/)
})

test('what did not arrive stays to be sent, and a newer picture waits for the older one', async t => {
  const picture = (n: number) => `data:image/jpeg;base64,${Buffer.from([n]).toString('base64')}`
  const saved: Record<string, string> = { mat: picture(1) }, sent: number[] = [], answers: ((ok: boolean) => void)[] = []
  browser(t, saved, async (_, init) => { sent.push(init!.body ? (await (init!.body as Blob).bytes())[0] : 0); return new Promise(done => answers.push(ok => done(Response.json({}, { status: ok ? 200 : 500 })))) })
  const answer = async (ok: boolean) => { while (!answers.length) await new Promise(setImmediate); answers.shift()!(ok) }
  unsent.clear()
  const first = assert.rejects(sharePicture('r', 'key', 'mat')); await answer(false); await first
  assert.deepEqual([...unsent], ['mat'])
  const again = sharePicture('r', 'key', 'mat'); await answer(true); await again
  assert.deepEqual([...unsent], []); assert.deepEqual(sent.splice(0), [1, 1])

  // Two newer choices while an older one is on its way and then fails: only the newest follows, once.
  const old = assert.rejects(sharePicture('r', 'key', 'mat')); while (!answers.length) await new Promise(setImmediate)
  saved.mat = picture(2); const second = sharePicture('r', 'key', 'mat'); delete saved.mat; const third = sharePicture('r', 'key', 'mat')
  await new Promise(setImmediate); assert.deepEqual(sent, [1])
  await answer(false); await old; await answer(true); await Promise.all([second, third])
  assert.deepEqual(sent, [1, 0]); assert.deepEqual([...unsent], [])

  // Chosen while an older one is on its way, but not sent: still to be sent after that one arrived.
  const running = sharePicture('r', 'key', 'mat'); while (!answers.length) await new Promise(setImmediate)
  unsent.add('mat'); await answer(true); await running; assert.deepEqual([...unsent], ['mat'])
})

test('a picture is kept as large as it is, up to the size of a mat', () => {
  const mat: [number, number] = [2048, 1195]
  assert.deepEqual(fit(6000, 4000, mat), { w: 2048, h: 1195 }); assert.deepEqual(fit(6000, 4000, mat, 0.5), { w: 1024, h: 598 })
  // Only the part that shows counts, and nothing is made larger than it was.
  assert.deepEqual(fit(1220, 712, mat), { w: 1220, h: 712 }); assert.deepEqual(fit(5000, 598, mat), { w: 1025, h: 598 }); assert.deepEqual(fit(1, 1, mat), { w: 1, h: 1 })
})
