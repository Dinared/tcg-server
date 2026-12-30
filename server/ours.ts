import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { betweenFault, checkCourse, checkHolograms, checkPapers, checkTax, checkVitals, type Ours } from '../shared/ours.ts'

/** Reads OUR plugins, by the Lackey plugin they add to. A broken one is reported and left out: the game then has the ordinary mat. */
export function readOurs(dir: string, log: (text: string) => void = console.error): Map<string, Ours> {
  const all = new Map<string, Ours>()
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const file = join(dir, name, 'plugin.json'); if (!existsSync(file)) continue
    try { const o = JSON.parse(readFileSync(file, 'utf8')) as Ours; for (const k of o.kinds) for (const p of Object.values(k.when)) new RegExp(p); const fault = betweenFault(o); if (fault) throw new Error(fault); checkTax(o); checkPapers(o); checkCourse(o); checkHolograms(o); checkVitals(o); all.set(o.extends, o) } catch (e) { log(`Our plugin "${name}" cannot be used: ${(e as Error).message}`) }
  }
  return all
}
