import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from '../shared/lackey/text.ts'
import type { Plugins } from './plugins.ts'

/** Sounds by name: those of the plugin first, then those of an installed LackeyCCG. Nothing is copied. */
export class Sounds {
  private plugins: Plugins; private lackey: string | null
  private lists = new Map<string, Map<string, string>>()
  private words: { sound: string; is: RegExp }[] = []
  constructor(plugins: Plugins, lackey: string | null) {
    this.plugins = plugins; this.lackey = lackey
    const at = lackey && join(lackey, 'sounds/chatconfig.txt')
    if (at && existsSync(at)) this.words = parseChatSounds(decode(readFileSync(at)))
  }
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
    return find(n) ?? (/^phase\d+$/.test(n) ? find('phase') : null)
  }
  /** The sound that belongs to something said in the chat. */
  said(text: string) { return this.words.find(w => w.is.test(text))?.sound ?? 'gamechat' }
  /** Looks at the folders again, after an update for example. */
  forget() { this.lists.clear() }
}

/** Lines like "gg.wav":"gg*","good game*". Several may share one line. */
export function parseChatSounds(text: string): { sound: string; is: RegExp }[] {
  return [...text.matchAll(/"([^"]+)\.wav"\s*:\s*((?:"[^"]*"\s*,?\s*?)+?)(?="[^"]+\.wav"\s*:|[\r\n]|$)/gi)].flatMap(m => [...m[2].matchAll(/"([^"]+)"/g)].map(p => ({
    sound: m[1].toLowerCase(), is: new RegExp(`^${p[1].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`, 'i'),
  })))
}
