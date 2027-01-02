import { randomUUID } from 'node:crypto'
import { constants, copyFileSync, linkSync, mkdirSync, openSync, closeSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { type Downloads, HttpError, PRIORITY } from './downloads.ts'
import { pictureSize } from './uploads.ts'
import { isPicture, safePath, withEnding } from './lackeyFiles.ts'

export interface Sources { general: string[]; /** Lower-case path → address. */ single: Map<string, string> }
/** One side of a card: where its picture lives in Lackey and where it can be fetched. */
export interface Face { path: string; name: string; card: string }
/** A better place for pictures than the plugin's own server, which is then asked only for the rest. */
export type Elsewhere = (file: string, card: string, /** Only the art of the card. */ art?: true) => Promise<Uint8Array>
export type State = 'here' | 'waiting' | 'missing'

/** The art of cards lies in a folder beside the sets, under the names of their pictures. Lackey has no use for it. */
const ART = '.art/'
const list = (dir: string) => { try { return readdirSync(dir, { withFileTypes: true }) } catch { return [] } }
/** Same file in two places without using space twice; a copy if the disks differ. Never replaces anything. */
function link(from: string, to: string) {
  mkdirSync(dirname(to), { recursive: true })
  try { linkSync(from, to) } catch (e) {
    if (['EXDEV', 'EPERM', 'EMLINK', 'ENOTSUP'].includes((e as NodeJS.ErrnoException).code!)) copyFileSync(from, to, constants.COPYFILE_EXCL); else throw e
  }
}
export function pictureOnDisk(path: string) {
  let fd: number
  try { fd = openSync(path, 'r') } catch { return false }
  try { const b = Buffer.alloc(64); return isPicture(b.subarray(0, readSync(fd, b))) } finally { closeSync(fd) }
}

/** Pictures narrower than this are replaced by a scan, if there is one. Those of the plugins are 312 wide. */
const SMALL = 600
function isSmall(path: string) {
  let fd: number
  try { fd = openSync(path, 'r') } catch { return false }
  try { const b = Buffer.alloc(65536), size = pictureSize(b.subarray(0, readSync(fd, b))); return !!size && size.w < SMALL } catch { return false } finally { closeSync(fd) }
}

/** The card pictures of one plugin. Each is fetched once, when somebody needs it, and then kept. */
export class Pictures {
  private here = new Set<string>()
  private gone = new Set<string>()
  private faces = new Map<string, Face>()
  private sources: Sources = { general: [], single: new Map() }
  private reuse = false
  private readonly plugin: string; private readonly dir: string; private readonly downloads: Downloads; private readonly lackey: string | null
  elsewhere: Elsewhere | null = null
  /** Whether a picture could be better: known once somebody wanted it. */
  private poor = new Map<string, boolean>()
  private newer = new Map<string, number>()
  /** How many pictures were replaced by better ones, all together. */
  renewed = 0
  /** Goes up when a picture is replaced, so that it gets a new address. */
  version(path: string) { return this.newer.get(path) ?? 0 }
  onError: (text: string) => void = () => {}

  /** `lackey` is the `setimages` folder of this plugin in an installed Lackey, if there is one. */
  constructor(plugin: string, dir: string, downloads: Downloads, lackey: string | null) {
    this.plugin = plugin; this.dir = dir; this.downloads = downloads; this.lackey = lackey
    const scan = (at: string) => { for (const f of list(join(dir, at))) if (f.isDirectory()) scan(`${at}${f.name}/`); else if (!f.name.endsWith('.part')) this.here.add(at + f.name) }
    scan('')
  }

  face(set: string, file: string, card = ''): Face | null {
    // One card data file has a picture name with a folder in it, so the parts are checked together.
    const p = safePath(`${this.reuse ? 'general' : set}/${withEnding(file)}`)
    return p ? { path: p.toLowerCase(), name: p, card } : null
  }
  /** Called after every install or update, with every card there is. */
  setCards(cards: { name: string; set: string; faces: string[] }[], sources: Sources, reuse: boolean) {
    this.sources = sources; this.reuse = reuse; this.faces.clear(); this.gone.clear()
    for (const c of cards) for (const f of c.faces) { const q = this.face(c.set, f, c.name); if (q) this.faces.set(q.path, q) }
  }
  added(path: string) { this.here.add(path) }

  /** Links every picture Lackey already has. Safe to repeat. */
  async adopt(): Promise<{ linked: number; bad: string[] }> {
    const out = { linked: 0, bad: [] as string[] }; if (!this.lackey) return out
    const wanted = new Map<string, Face[]>()
    for (const f of this.faces.values()) if (!this.here.has(f.path)) { const d = dirname(f.path); wanted.get(d)?.push(f) ?? wanted.set(d, [f]) }
    // Names differ in case here and there, so every folder is read once and looked up in lower case.
    const read = new Map<string, Map<string, string>>()
    const inside = (dir: string) => {
      let m = read.get(dir); if (!m) read.set(dir, m = new Map(list(join(this.lackey!, dir)).map(f => [f.name.toLowerCase(), f.name])))
      return m
    }
    const real = (path: string) => path.split('/').reduce<string | null>((at, part) => { const name = at === null ? undefined : inside(at).get(part); return name === undefined ? null : join(at!, name) }, '')
    let n = 0
    for (const [dir, faces] of wanted) {
      const folder = real(dir); if (folder === null) continue
      for (const f of faces) {
        const file = inside(folder).get(basename(f.path)); if (!file) continue
        const from = join(this.lackey, folder, file)
        if (pictureOnDisk(from)) {
          try { link(from, join(this.dir, f.path)); out.linked++ } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
          this.here.add(f.path)
        } else out.bad.push(join(folder, file))
        if (++n % 200 === 0) await new Promise(r => setImmediate(r))
      }
    }
    return out
  }

  /** The path of the art of the card with this picture. */
  art(path: string) { return ART + path }
  private cardOf(path: string) { return this.faces.get(path.startsWith(ART) ? path.slice(ART.length) : path) }
  state(path: string): State { return this.here.has(path) ? 'here' : this.gone.has(path) || (this.elsewhere ? path.startsWith(ART) && !this.cardOf(path) : !this.urls(path).length) ? 'missing' : 'waiting' }
  file(path: string) { return join(this.dir, path) }
  counts() {
    let have = 0, missing = 0
    for (const p of this.faces.keys()) if (this.here.has(p)) have++; else if (this.gone.has(p)) missing++
    return { total: this.faces.size, have, missing }
  }
  private urls(path: string): string[] {
    const one = this.sources.single.get(path); if (one) return [one]
    const name = this.faces.get(path)?.name; if (!name) return []
    return this.sources.general.map(g => g + name.slice(name.indexOf('/') + 1).split('/').map(encodeURIComponent).join('/'))
  }

  /** Queues what is missing. `who` is the player it is for: players of equal urgency take turns. */
  want(who: string, path: string, priority: number) {
    if (this.state(path) !== 'waiting') return
    this.downloads.want(this.key(path), who, priority, () => this.fetch(path), e => { this.gone.add(path); this.onError(`${path.startsWith(ART) ? 'the art of ' : ''}${this.cardOf(path)?.name}: ${e.message}`) })
  }
  /** Everything one player needs now, most urgent first; what they no longer need leaves the queue. */
  wantOnly(who: string, wants: { path: string; priority: number }[]) {
    const best = new Map<string, number>()
    for (const w of wants) best.set(w.path, Math.min(w.priority, best.get(w.path) ?? Infinity))
    const better = [...best].filter(([path]) => this.improvable(path))
    this.downloads.keepOnly(who, new Set([...[...best.keys()].map(this.key), ...better.map(([path]) => this.scan(path))]))
    for (const [path, priority] of best) this.want(who, path, priority)
    for (const [path, priority] of better) this.downloads.want(this.scan(path), who, PRIORITY.better + priority / 100, () => this.improve(path), () => this.poor.set(path, false))
  }
  wantAll(on: boolean) {
    const who = `all ${this.plugin}`
    if (!on) return this.downloads.keepOnly(who, new Set())
    for (const p of this.faces.keys()) this.want(who, p, PRIORITY.all)
  }
  private improvable(path: string) {
    if (!this.elsewhere || !this.here.has(path) || !this.faces.has(path)) return false
    let p = this.poor.get(path); if (p === undefined) this.poor.set(path, p = isSmall(this.file(path))); return p
  }
  private async improve(path: string) {
    const f = this.faces.get(path); if (!f) return
    const bytes = await this.elsewhere!(f.name, f.card); this.poor.set(path, false)
    // Lackey keeps its own small picture: `save` puts a new file in the place of ours.
    if (isPicture(bytes)) { this.save(path, bytes); this.newer.set(path, this.version(path) + 1); this.renewed++ }
  }
  private scan = (path: string) => `scan ${this.plugin} ${path}`
  private key = (path: string) => `picture ${this.plugin} ${path}`

  private async fetch(path: string) {
    if (path.startsWith(ART)) {
      const { name, card } = this.cardOf(path)!, bytes = await this.elsewhere!(name, card, true); if (!isPicture(bytes)) throw new HttpError(415, 'http://elsewhere')
      return this.save(path, bytes)
    }
    const urls = this.urls(path), face = this.faces.get(path)
    if (this.elsewhere && face) try {
      const bytes = await this.elsewhere(face.name, face.card); if (isPicture(bytes)) return this.save(path, bytes)
    } catch (e) { if (!urls.length) throw e }
    for (const [i, url] of urls.entries()) {
      try {
        const bytes = await this.downloads.get(url)
        if (!isPicture(bytes)) throw new HttpError(415, url)
        this.save(path, bytes); if (this.elsewhere) this.poor.set(path, false); return
      } catch (e) { if (!(e instanceof HttpError) || e.status >= 500 || e.status === 429 || i === urls.length - 1) throw e }
    }
  }
  /** Written beside and then renamed: nobody sees half a picture, and a file linked from Lackey is never written into. */
  save(path: string, bytes: Uint8Array) {
    const to = this.file(path), part = `${to}.${randomUUID()}.part`
    mkdirSync(dirname(to), { recursive: true })
    try { writeFileSync(part, bytes); renameSync(part, to) } catch (e) { rmSync(part, { force: true }); throw e }
    this.here.add(path); this.share(path)
  }
  /** Lets Lackey see the new picture too. Whatever Lackey has under that name stays. */
  private share(path: string) {
    const name = this.faces.get(path)?.name; if (!this.lackey || !name) return
    try { if (statSync(this.lackey).isDirectory()) link(this.file(path), join(this.lackey, name)) } catch { /* It has one already, or is read-only. */ }
  }
}
