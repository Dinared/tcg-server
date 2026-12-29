import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** Music the host put in a folder for each plugin, one JSON file for each track. None comes with this project. */
export class Music {
  private dir: string
  constructor(dir: string) { this.dir = dir }
  names(plugin: string): string[] {
    const at = join(this.dir, plugin); if (!/^[\w-]+$/.test(plugin) || !existsSync(at)) return []
    return readdirSync(at).filter(f => /^[\w-]+\.json$/.test(f)).map(f => f.slice(0, -5)).sort()
  }
  /** Only tracks that are there can be asked for. */
  path(plugin: string, name: string): string | null { return this.names(plugin).includes(name) ? join(this.dir, plugin, `${name}.json`) : null }
}
