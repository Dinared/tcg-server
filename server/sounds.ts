import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugins } from './plugins.ts'

/** Sounds by name: those of the plugin first, then those of an installed LackeyCCG. Nothing is copied. */
export class Sounds {
  private plugins: Plugins; private lackey: string | null
  private lists = new Map<string, Map<string, string>>()
  constructor(plugins: Plugins, lackey: string | null) { this.plugins = plugins; this.lackey = lackey }
  private list(folder: string) {
    let l = this.lists.get(folder)
    if (!l) { l = new Map(existsSync(folder) ? readdirSync(folder).filter(f => /\.(wav|mp3|ogg)$/i.test(f)).map(f => [f.toLowerCase().replace(/\.\w+$/, ''), join(folder, f)]) : []); this.lists.set(folder, l) }
    return l
  }
  /** Only names of files that are there can be asked for. */
  path(plugin: string, name: string): string | null {
    if (!this.plugins.installed.has(plugin)) return null
    const n = name.toLowerCase().replace(/\.\w+$/, ''), folders = [join(this.plugins.folder(plugin, 'files'), 'sounds'), ...(this.lackey ? [join(this.lackey, 'plugins', plugin, 'sounds'), join(this.lackey, 'sounds')] : [])]
    const find = (s: string) => { for (const f of folders) { const p = this.list(f).get(s); if (p) return p } return null }
    return find(n)
  }
  /** Looks at the folders again, after an update for example. */
  forget() { this.lists.clear() }
}
