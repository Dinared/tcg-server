import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Downloads } from '../../server/downloads.ts'
import type { Voices } from '../../server/sources.ts'

const FROM = 'https://raw.githubusercontent.com/PokeAPI', LIST = `${FROM}/pokeapi/master/data/v2/csv/pokemon_species.csv`
/** Up to here the recordings of the old games are there. */
const OLD = 649, AGAIN = 10 * 60_000

/** As the list writes names: small letters, and hyphens for all that is no letter. */
const slug = (s: string) => s.replace(/♀| female\b/gi, '-f').replace(/♂| male\b/gi, '-m').normalize('NFD').replace(/[\u0300-\u036f'’.:]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** Which Pokémon are on a card, by their number: words around its name do not count, and "A & B" are two. */
export function speciesOf(name: string, all: Map<string, number>): number[] {
  return [...new Set(name.replace(/ \([^()]*\)$/, '').split(' & ').flatMap(part => {
    const words = slug(part).split('-')
    // The longest name counts, as one can begin like another.
    for (let n = Math.min(4, words.length); n > 0; n--) for (let i = 0; i + n <= words.length; i++) { const id = all.get(words.slice(i, i + n).join('-')); if (id) return [id] }
    return []
  }))]
}

/** The cries of Pokémon from PokéAPI, each downloaded once when it is first heard. The recordings belong to Nintendo, so they are kept with the data and not in the repository. */
export class Cries implements Voices {
  private dir: string; private downloads: Pick<Downloads, 'file'>
  private all: Map<string, number> | null = null; private loading: Promise<void> | null = null; private failed = new Map<number, number>(); private coming = new Map<number, Promise<string | null>>()
  constructor(dir: string, downloads: Pick<Downloads, 'file'>) { this.dir = dir; this.downloads = downloads }

  private keep(name: string, bytes: Uint8Array) { mkdirSync(this.dir, { recursive: true }); const to = join(this.dir, name); writeFileSync(`${to}.part`, bytes); renameSync(`${to}.part`, to); return to }
  private read(text: string) {
    const rows = text.split(/\r?\n/).map(l => l.split(',')), all = new Map(rows.flatMap(([id, name]) => (/^\d+$/.test(id) && name ? [[name, Number(id)] as const] : []))); if (all.size < 100) throw new Error('that is no list of Pokémon'); this.all = all
  }
  /** Gets the names ready. Without them nothing cries. */
  open(): Promise<void> {
    return this.loading ??= (async () => {
      const at = join(this.dir, 'species.csv'); try { if (existsSync(at)) return this.read(readFileSync(at, 'utf8')) } catch { /* A broken file is fetched again. */ }
      const got = await this.downloads.file(LIST, 2e6); this.read(Buffer.from(got).toString()); this.keep('species.csv', got)
    })().catch(e => { console.error(`Pokémon stay silent for now: ${(e as Error).message}`); setTimeout(() => { this.loading = null }, AGAIN).unref() })
  }
  /** The numbers of the Pokémon on a card. Empty until the names are there. */
  of(name: string): number[] { return this.all ? speciesOf(name, this.all) : [] }
  /** Where the recording lies, once it is here. Null if there is none. */
  path(id: number): Promise<string | null> {
    if (![...this.all?.values() ?? []].includes(id) || Date.now() - (this.failed.get(id) ?? -Infinity) < AGAIN) return Promise.resolve(null)
    const name = `${id}.ogg`, at = join(this.dir, name); if (existsSync(at)) return Promise.resolve(at)
    let p = this.coming.get(id)
    if (!p) this.coming.set(id, p = this.downloads.file(`${FROM}/cries/main/cries/pokemon/${id <= OLD ? 'legacy' : 'latest'}/${name}`, 1e6).then(b => this.keep(name, b)).catch(() => { this.failed.set(id, Date.now()); return null }).finally(() => this.coming.delete(id)))
    return p
  }
}
