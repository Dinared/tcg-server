import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIR = join(process.env.APP_ROOT ?? (import.meta.dirname ? join(import.meta.dirname, '..') : process.cwd()), 'plugins')
const registered = new Map<string, Map<string, { plugin: string }>>()

/** Registers statically bundled plugin modules so packaged runtimes avoid dynamic filesystem imports. */
export function registerOwnCode<T extends { plugin: string }>(file: string, what: string, entries: readonly T[]) {
  registered.set(`${file}:${what}`, new Map(entries.map(entry => [entry.plugin, entry])))
}

/** What `<file>.ts` of each of our plugins exports under the name `what`, by the Lackey plugin it is for. A broken one is reported and left out. */
export async function ownCode<T extends { plugin: string }>(file: string, what: string): Promise<Map<string, T>> {
  const staticEntries = registered.get(`${file}:${what}`)
  if (staticEntries) return new Map(staticEntries as Map<string, T>)
  const all = new Map<string, T>()
  for (const d of existsSync(DIR) ? readdirSync(DIR) : []) {
    const at = join(DIR, d, `${file}.ts`); if (!existsSync(at)) continue
    try { const got = (await import(pathToFileURL(at).href) as Record<string, T | undefined>)[what]; if (!got) throw new Error(`it exports no "${what}"`); all.set(got.plugin, got) } catch (e) { console.error(`${file}.ts of our plugin "${d}" cannot be used: ${(e as Error).message}`) }
  }
  return all
}
