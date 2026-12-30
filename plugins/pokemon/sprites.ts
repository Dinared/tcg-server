import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Downloads } from '../../server/downloads.ts'
import type { Sprites, SpriteFile, SpriteOf } from '../../server/sources.ts'
import { SPECIES, slug, speciesOf } from './species.ts'

/** Where the sprites of the species come from when they are not supplied in the folder yet: moving pictures of every species, from both sides and in one style. */
const FROM = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), WEBP = Buffer.from('RIFF'), GIF = /^GIF8[79]a/, FILE = /^[\w-][\w.-]*\.(png|webp|gif)$/, NUMBER = /^[1-9]\d{0,4}$/
/** Species whose pictures have another name there than their number. */
const NAMED: Record<number, string> = { 716: '716-active' }
/** Words of a card whose Pokémon looks different from what its species number shows, and " & " for two of them. */
const OTHER = / & |^(?:Alolan|Galarian|Hisuian|Paldean|Mega|M|Primal) | VMAX\b/
/** How tall a downloaded sprite stands when no manifest entry gives a height. */
const HEIGHT = 0.6, AGAIN = 10 * 60_000, MOST = 2e6

interface Side { path: string; x: number; y: number }
interface Entry { species: number; name: string; height: number; front: Side; back: Side }

/** The first bytes of a file, or null if it cannot be read. */
function head(path: string): Buffer | null {
  try { const fd = openSync(path, 'r'); try { const b = Buffer.alloc(12), n = readSync(fd, b, 0, 12, 0); return b.subarray(0, n) } finally { closeSync(fd) } } catch { return null }
}
type Kind = 'png' | 'webp' | 'gif'
const TITLES: Record<Kind, string> = { png: 'PNG', webp: 'WebP', gif: 'GIF' }
/** What picture these bytes begin, or null if none that is known. */
function kindOf(b: Buffer): Kind | null {
  if (b.length >= PNG.length && b.subarray(0, PNG.length).equals(PNG)) return 'png'
  if (b.length >= 12 && b.subarray(0, 4).equals(WEBP) && b.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  return GIF.test(b.toString('latin1', 0, 6)) ? 'gif' : null
}
/** One side of an entry, or why it is wrong. */
function side(dir: string, v: unknown, what: string): Side | string {
  if (!v || typeof v !== 'object') return `${what} is missing`
  const { file, x = 0, y = 0 } = v as Record<string, unknown>
  if (typeof file !== 'string' || !FILE.test(file)) return `${what} needs a plain file name ending in .png, .webp or .gif`
  if (![x, y].every(n => typeof n === 'number' && n >= -0.5 && n <= 0.5)) return `${what} offsets must be numbers from -0.5 to 0.5`
  const at = join(dir, file), h = head(at)
  if (!h) return `${what} file ${file} is missing`
  const kind = FILE.exec(file)![1] as Kind
  return kindOf(h) === kind ? { path: at, x: x as number, y: y as number } : `${what} file ${file} is not a ${TITLES[kind]} picture`
}
/** One entry of the manifest, or why it is wrong. The name must be the one the number has, if it has one of its own. */
function entry(dir: string, key: string, v: unknown): Entry | string {
  if (!NUMBER.test(key)) return 'the key is not a species number'
  if (!v || typeof v !== 'object') return 'it is not an object'
  const { name, height, front, back } = v as Record<string, unknown>, species = Number(key)
  if (typeof name !== 'string' || !slug(name)) return 'it needs a name'
  const known = [...SPECIES].find(([, n]) => n === species)?.[0]
  if (known && slug(name) !== known) return `number ${key} is ${known}, not ${name}`
  if (SPECIES.has(slug(name)) && SPECIES.get(slug(name)) !== species) return `${name} is another species`
  if (typeof height !== 'number' || !(height > 0 && height <= 1)) return 'height must be above 0 and at most 1'
  const f = side(dir, front, 'front'), b = side(dir, back, 'back')
  if (typeof f === 'string') return f
  if (typeof b === 'string') return b
  return { species, name: slug(name), height, front: f, back: b }
}

/** The sprites of one game: entries in `manifest.json` if the owner supplies them, and otherwise animated pictures downloaded from PokeAPI when first needed. */
export class SpriteFiles implements Sprites {
  private dir: string; private at: string; private downloads: Pick<Downloads, 'file'> | null
  private seen: number | undefined; private entries = new Map<number, Entry>(); private names = new Map<string, number>()
  /** Where a downloaded side comes from, by its path on disk. */
  private sources = new Map<string, string>()
  private coming = new Map<string, Promise<void>>()
  /** When a download last failed, by path, so an offline site is not asked again at once. */
  private failed = new Map<string, number>()
  constructor(dir: string, downloads: Pick<Downloads, 'file'> | null = null) { this.dir = dir; this.at = join(dir, 'manifest.json'); this.downloads = downloads }

  /** Reads the manifest again only when its time of change is new. Bad entries are skipped, one line each. */
  private read() {
    let mtime: number; try { mtime = statSync(this.at).mtimeMs } catch { mtime = -1 }
    if (mtime === this.seen) return
    this.seen = mtime; this.entries = new Map(); this.names = new Map()
    if (mtime < 0) return
    let raw: unknown; try { raw = JSON.parse(readFileSync(this.at, 'utf8')) } catch { console.error(`Sprites are not used: ${this.at} is not JSON`); return }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { console.error(`Sprites are not used: ${this.at} is not an object`); return }
    for (const [key, v] of Object.entries(raw)) {
      const got = entry(this.dir, key, v)
      if (typeof got === 'string') { console.error(`Sprite ${key} skipped: ${got}`); continue }
      const taken = this.names.get(got.name); if (taken !== undefined && taken !== got.species) { console.error(`Sprite ${key} skipped: ${got.name} is already number ${taken}`); continue }
      this.entries.set(got.species, got); this.names.set(got.name, got.species)
    }
  }
  /** The sprite of a card, if its name is exactly one species. Without a manifest entry it is downloaded from PokeAPI when needed. */
  of(name: string): SpriteOf | null {
    this.read()
    // A card with two Pokémon has no sprite, even when only one of them is known, and neither has another form.
    const ids = OTHER.test(name.replace(/ \([^()]*\)$/, '')) ? [] : speciesOf(name, this.names); if (ids.length !== 1) return null
    const species = ids[0], e = this.entries.get(species)
    if (e) {
      const front = this.file(e.front), back = this.file(e.back); if (!front || !back) return null
      return { species: e.species, height: e.height, front, back }
    }
    if (!this.downloads) return null
    return { species, height: HEIGHT, front: this.auto(species, 'front'), back: this.auto(species, 'back') }
  }
  /** A side that is downloaded into the sprite folder on first use. */
  private auto(species: number, which: 'front' | 'back'): SpriteFile {
    const path = join(this.dir, `${species}-${which}.gif`)
    this.sources.set(path, `${FROM}/${which === 'back' ? 'back/' : ''}${NAMED[species] ?? species}.gif`)
    let changed = 0; try { changed = statSync(path).mtimeMs } catch { /* Not here yet. */ }
    return { path, x: 0, y: 0, changed }
  }
  /** Where a side lies, once it is here. Asking for a missing one starts its download. */
  open(path: string, _who: string, _priority: number): string | 'waiting' | null {
    if (existsSync(path)) return path
    const url = this.sources.get(path); if (!url || !this.downloads) return null
    if (Date.now() - (this.failed.get(path) ?? -Infinity) < AGAIN) return null
    if (!this.coming.has(path)) {
      this.coming.set(path, this.fetch(path, url).catch(e => {
        this.failed.set(path, Date.now())
        console.error(`Sprite ${path} could not be downloaded: ${(e as Error).message}`)
      }).finally(() => this.coming.delete(path)))
    }
    return 'waiting'
  }
  private async fetch(path: string, url: string) {
    const bytes = await this.downloads!.file(url, MOST)
    if (kindOf(Buffer.from(bytes)) !== 'gif') throw new Error('not a GIF picture')
    mkdirSync(this.dir, { recursive: true })
    const part = `${path}.part`
    try { writeFileSync(part, bytes); renameSync(part, path) } catch (e) { rmSync(part, { force: true }); throw e }
    this.failed.delete(path)
  }
  private file(s: Side): SpriteFile | null { try { return { path: s.path, x: s.x, y: s.y, changed: statSync(s.path).mtimeMs } } catch { return null } }
}
