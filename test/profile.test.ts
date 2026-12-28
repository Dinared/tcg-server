import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// ui.ts needs a page as soon as it is loaded; sending a picture does not.
registerHooks({ resolve: (name, context, next) => (name === './ui.ts' ? { url: 'data:text/javascript,export const el = null', shortCircuit: true } : next(name, context)) })
const { sharePicture } = await import('../client/src/profile.ts')

test('a saved picture is sent without fetching its data: address, and a refusal is told', async t => {
  const real = { fetch: globalThis.fetch, storage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage')! }
  t.after(() => { globalThis.fetch = real.fetch; if (real.storage) Object.defineProperty(globalThis, 'localStorage', real.storage); else delete (globalThis as { localStorage?: unknown }).localStorage })
  const saved: Record<string, string> = { mat: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0, 200]).toString('base64')}` }, sent: [string, RequestInit][] = []
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => saved[k] ?? null } })
  let answer = () => Response.json({})
  // As a browser does under our content security policy.
  globalThis.fetch = async (url, init) => { if (String(url).startsWith('data:')) throw new TypeError('refused by the policy'); sent.push([String(url), init!]); return answer() }
  await sharePicture('r', 'key', 'mat'); const [url, init] = sent.pop()!
  assert.equal(url, '/api/rooms/r/mat'); assert.equal(init.method, 'PUT'); assert.deepEqual([...await (init.body as Blob).bytes()], [0xff, 0xd8, 0, 200])
  delete saved.mat; await sharePicture('r', 'key', 'mat'); assert.equal(sent.pop()![1].method, 'DELETE')
  answer = () => Response.json({ error: 'Too many pictures. Wait a while' }, { status: 429 }); await assert.rejects(sharePicture('r', 'key', 'mat'), /Too many pictures/)
  answer = () => { throw new TypeError('NetworkError') }; await assert.rejects(sharePicture('r', 'key', 'mat'), /does not answer/)
})
