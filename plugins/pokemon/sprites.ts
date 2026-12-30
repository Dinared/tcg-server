import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Sprites, SpriteFile, SpriteOf } from '../../server/sources.ts'
import { BUILT_IN, slug, speciesOf } from './species.ts'

/** Pictures of Pokémon that the owner of the server supplies in `manifest.json`, keyed by species number. Nothing is downloaded: the art is the owner's, and nothing is asked of any site. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), FILE = /^[\w-][\w.-]*\.(png|webp)$/, NUMBER = /^[1-9]\d{0,4}$/
/** Words of a card whose Pokémon looks different from what its species number shows, and " & " for two of them. */
const OTHER = / & |^(?:Alolan|Galarian|Hisuian|Paldean|Mega|M|Primal) | VMAX\b/

interface Side { path: string; x: number; y: number }
interface Entry { species: number; name: string; height: number; front: Side; back: Side }

/** The first bytes of a file, or null if it cannot be read. */
function head(path: string): Buffer | null {
  try { const fd = openSync(path, 'r'); try { const b = Buffer.alloc(12), n = readSync(fd, b, 0, 12, 0); return b.subarray(0, n) } finally { closeSync(fd) } } catch { return null }
}
/** One side of an entry, or why it is wrong. */
function side(dir: string, v: unknown, what: string): Side | string {
  if (!v || typeof v !== 'object') return `${what} is missing`
  const { file, x = 0, y = 0 } = v as Record<string, unknown>
  if (typeof file !== 'string' || !FILE.test(file)) return `${what} needs a plain file name ending in .png or .webp`
  if (![x, y].every(n => typeof n === 'number' && n >= -0.5 && n <= 0.5)) return `${what} offsets must be numbers from -0.5 to 0.5`
  const at = join(dir, file), h = head(at)
  if (!h) return `${what} file ${file} is missing`
  const ok = file.endsWith('.png') ? h.subarray(0, 8).equals(PNG) : h.length >= 12 && h.toString('latin1', 0, 4) === 'RIFF' && h.toString('latin1', 8, 12) === 'WEBP'
  return ok ? { path: at, x: x as number, y: y as number } : `${what} file ${file} is not a ${file.endsWith('.png') ? 'PNG' : 'WebP'} picture`
}
/** One entry of the manifest, or why it is wrong. The name must be the one the number has, if it has one of its own. */
function entry(dir: string, key: string, v: unknown): Entry | string {
  if (!NUMBER.test(key)) return 'the key is not a species number'
  if (!v || typeof v !== 'object') return 'it is not an object'
  const { name, height, front, back } = v as Record<string, unknown>, species = Number(key)
  if (typeof name !== 'string' || !slug(name)) return 'it needs a name'
  const known = [...BUILT_IN].find(([, n]) => n === species)?.[0]
  if (known && slug(name) !== known) return `number ${key} is ${known}, not ${name}`
  if (BUILT_IN.has(slug(name)) && BUILT_IN.get(slug(name)) !== species) return `${name} is another species`
  if (typeof height !== 'number' || !(height > 0 && height <= 1)) return 'height must be above 0 and at most 1'
  const f = side(dir, front, 'front'), b = side(dir, back, 'back')
  if (typeof f === 'string') return f
  if (typeof b === 'string') return b
  return { species, name: slug(name), height, front: f, back: b }
}

/** Reads the manifest of one game's sprites. Without a manifest there are none, and nothing is logged. */
export class SpriteFiles implements Sprites {
  private dir: string; private at: string
  private seen: number | undefined; private entries = new Map<number, Entry>(); private names = new Map<string, number>()
  constructor(dir: string) { this.dir = dir; this.at = join(dir, 'manifest.json') }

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
  /** The sprite of a card, if its name is exactly one species that has a good entry and both pictures are still there. */
  of(name: string): SpriteOf | null {
    this.read()
    // A card with two Pokémon has no sprite, even when only one of them is known, and neither has another form.
    const ids = OTHER.test(name.replace(/ \([^()]*\)$/, '')) ? [] : speciesOf(name, this.names); if (ids.length !== 1) return null
    const e = this.entries.get(ids[0]); if (!e) return null
    const front = this.file(e.front), back = this.file(e.back); if (!front || !back) return null
    return { species: e.species, height: e.height, front, back }
  }
  private file(s: Side): SpriteFile | null { try { return { path: s.path, x: s.x, y: s.y, changed: statSync(s.path).mtimeMs } } catch { return null } }
}
