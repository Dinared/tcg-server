import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILT_IN } from './species.ts'

/** Whether PokeAPI lists a picture of the front and of the back of a species. Only metadata: a reference is no permission to use the art. */
export type Coverage = 'paired' | 'incomplete' | 'absent' | 'unreachable'
/** What one answer says. `null` is no answer at all, which is never "absent". */
export function classify(res: { status: number; body?: unknown } | null): Coverage {
  if (!res || (res.status !== 200 && res.status !== 404)) return 'unreachable'
  if (res.status === 404) return 'absent'
  if (!res.body || typeof res.body !== 'object') return 'unreachable'
  const sprites = (res.body as { sprites?: Record<string, unknown> }).sprites ?? {}
  const has = (k: string) => typeof sprites[k] === 'string' && sprites[k].trim() !== ''
  const front = has('front_default'), back = has('back_default')
  return front && back ? 'paired' : front || back ? 'incomplete' : 'absent'
}
/** Asks PokeAPI about one species. A request that fails or is cut short is unreachable. */
export async function ask(n: number, fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch): Promise<Coverage> {
  let res: Response; try { res = await fetcher(`https://pokeapi.co/api/v2/pokemon/${n}`, { signal: AbortSignal.timeout(15_000) }) } catch { return 'unreachable' }
  if (res.status !== 200) return classify({ status: res.status })
  try { return classify({ status: 200, body: await res.json() }) } catch { return 'unreachable' }
}
export interface Cached { coverage: Coverage; checked: string }
/** The answers kept from earlier runs. Unreachable ones are asked again. */
export function load(file: string): Record<string, Cached> { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return {} } }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), DATA = process.env.DATA_DIR ?? join(ROOT, 'data'), file = join(DATA, 'sprites-coverage.json')
  const again = process.argv.includes('--again'), cache = load(file)
  for (const [n, name] of [...BUILT_IN].map(([name, n]) => [n, name] as const).sort((a, b) => a[0] - b[0])) {
    const old = cache[n]; let coverage: Coverage
    if (old && old.coverage !== 'unreachable' && !again) coverage = old.coverage
    else { coverage = await ask(n); cache[n] = { coverage, checked: new Date().toISOString() } }
    console.log(`${name} ${n}: ${coverage}`)
  }
  if (!existsSync(DATA)) mkdirSync(DATA, { recursive: true })
  writeFileSync(file, JSON.stringify(cache, null, 2) + '\n')
  console.log(`Kept in ${file}. A reference on PokeAPI is no permission to use the art.`)
}
