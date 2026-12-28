import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIR = join(import.meta.dirname, '../plugins')
/** What `<file>.ts` of each of our plugins exports under the name `what`, by the Lackey plugin it is for. A broken one is reported and left out. */
export async function ownCode<T extends { plugin: string }>(file: string, what: string): Promise<Map<string, T>> {
  const all = new Map<string, T>()
  for (const d of existsSync(DIR) ? readdirSync(DIR) : []) {
    const at = join(DIR, d, `${file}.ts`); if (!existsSync(at)) continue
    try { const got = (await import(pathToFileURL(at).href) as Record<string, T | undefined>)[what]; if (!got) throw new Error(`it exports no "${what}"`); all.set(got.plugin, got) } catch (e) { console.error(`${file}.ts of our plugin "${d}" cannot be used: ${(e as Error).message}`) }
  }
  return all
}
