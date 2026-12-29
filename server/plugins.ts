import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { type CardRow, type Format, type ListedFile, type Pack, parseCardFileList, parseCards, parseFormats, parseImageUrls, parsePacks, parseSetList, parseUpdateList, parseVersion, type UpdateList } from '../shared/lackey/files.ts'
import { type PluginInfo, parsePluginInfo } from '../shared/lackey/plugininfo.ts'
import { decode, yes } from '../shared/lackey/text.ts'
import type { PluginStatus } from '../shared/types.ts'
import type { CardDb } from './cardDb.ts'
import { type Downloads, HttpError } from './downloads.ts'
import { checksum, looksLikeWebPage, place } from './lackeyFiles.ts'
import { Refused } from './game.ts'
import { type NewsSource, phase, pictureKey, readNews, withNews, writeNews } from './news.ts'
import { type Elsewhere, Pictures } from './pictures.ts'

const FILES = 'files', SAVED = 'plugin.json', NEWS = 'news.json', DAY = 86_400_000
/** Card data is read again when this changes. */
const READER = 1

export interface PluginData { info: PluginInfo; cards: CardRow[]; formats: Format[]; packs: Pack[]; warnings: string[] }
interface Saved { id: string; url: string; date: string; message?: string; checked: number; stamp: string; want: Record<string, number | null>; sources: { general: string[]; single: [string, string][] }; warnings: string[] }

const walk = (dir: string): string[] => { try { return readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => relative(dir, join(f.parentPath, f.name))) } catch { return [] } }
/** Without these files a plugin makes no sense, so an update that cannot get them is given up. */
export const essential = (path: string) => /^(plugininfo|listofcarddatafiles|setlist|formats)\.txt$|^sets\/[^/]+\.txt$/.test(path)

/** Reads an installed plugin folder. Problems in single files become warnings; no usable plugininfo is an error. */
export function readPlugin(dir: string): PluginData {
  const text = (p: string) => { try { return decode(readFileSync(join(dir, p))) } catch { return null } }
  const warnings: string[] = []
  const attempt = <T>(what: string, f: () => T, otherwise: T): T => { try { return f() } catch (e) { warnings.push(`${what}: ${(e as Error).message}`); return otherwise } }
  const info = parsePluginInfo(text('plugininfo.txt') ?? (() => { throw new Error('plugininfo.txt is missing') })())
  const old = parseSetList(text('setlist.txt') ?? ''), listed = parseCardFileList(text('listofcarddatafiles.txt') ?? '')
  const present = walk(join(dir, 'sets')).filter(f => f.endsWith('.txt') && !f.includes('/')).sort()
  let names = (listed.length ? listed : old.files).map(f => f.toLowerCase()).map(f => (f.endsWith('.txt') ? f : `${f}.txt`)).filter(f => present.includes(f))
  if (!names.length) names = present
  const cards = names.flatMap(f => attempt(f, () => parseCards(text(`sets/${f}`)!).cards, []))
  const formats = attempt('formats.txt', () => parseFormats(text('formats.txt') ?? ''), [])
  const packs = walk(join(dir, 'packs')).filter(f => /\.(xml|txt)$/.test(f)).sort().flatMap(f => attempt(f, () => parsePacks(text(`packs/${f}`)!), []))
  if (!cards.length) warnings.push('no cards were found')
  return { info, cards, formats: formats.length ? formats : old.formats, packs, warnings: [...info.warnings, ...warnings] }
}

const REMOVED = 'removed.json'
/** One installed plugin. */
export class Plugin {
  saved: Saved
  /** With the newest cards laid over it. */
  data: PluginData
  /** Only what the plugin's author made. */
  own: PluginData
  /** About the cards on top: how many, from where, and when somebody last looked. */
  news: { cards: number; previews: number; from: string; checked: number; phase: string } | null = null
  readonly pictures: Pictures
  constructor(saved: Saved, data: PluginData, pictures: Pictures) { this.saved = saved; this.data = this.own = data; this.pictures = pictures }
  get id() { return this.saved.id }
}
export interface Settings { dir: string; downloads: Downloads; db: CardDb; /** Folder of an installed LackeyCCG. */ lackey?: string | null; /** Where else to look for pictures, by plugin. */ elsewhere?: Record<string, Elsewhere>; /** Where cards come from that a plugin does not have yet. */ news?: Record<string, NewsSource>; log?: (text: string) => void }

export class Plugins {
  readonly installed = new Map<string, Plugin>()
  private busy = new Map<string, { id?: string; text: string; done: number; of: number }>()
  private failed = new Map<string, string>()
  private o: Settings; private log: (text: string) => void
  constructor(o: Settings) { this.o = o; this.log = o.log ?? (() => {}) }

  private dir = (id: string) => join(this.o.dir, id)
  /** Decks of the host lie apart from the plugins, because an update replaces all files of a plugin. */
  folder(id: string, part: 'files' | 'images' | 'decks') { return part === 'decks' ? join(dirname(this.o.dir), 'decks', id) : join(this.dir(id), part) }
  private inLackey(id: string) {
    if (!this.o.lackey) return null
    const root = join(this.o.lackey, 'plugins')
    try { const real = readdirSync(root).find(d => d.toLowerCase() === id); return real ? join(root, real) : null } catch { return null }
  }

  /** Opens everything that was installed earlier. */
  async open() {
    mkdirSync(this.o.dir, { recursive: true })
    for (const id of readdirSync(this.o.dir)) {
      const dir = this.dir(id); if (!existsSync(join(dir, SAVED))) continue
      try {
        // A crash between the two renames of an update leaves the old files under this name.
        if (!existsSync(join(dir, FILES)) && existsSync(join(dir, 'files.old'))) renameSync(join(dir, 'files.old'), join(dir, FILES))
        await this.load(JSON.parse(readFileSync(join(dir, SAVED), 'utf8')) as Saved)
      } catch (e) { this.failed.set(id, (e as Error).message); this.log(`${id}: could not be opened: ${(e as Error).message}`) }
    }
  }
  private async load(saved: Saved, own = readPlugin(join(this.dir(saved.id), FILES))) {
    const news = this.o.news?.[saved.id] ? readNews(join(this.dir(saved.id), NEWS)) : null, data = withNews(own, news), now = phase(news), stamp = now ? `${saved.stamp} ${now}` : saved.stamp
    const real = this.inLackey(saved.id)
    const pictures = this.installed.get(saved.id)?.pictures ?? new Pictures(saved.id, join(this.dir(saved.id), 'images'), this.o.downloads, real && join(real, 'sets/setimages'))
    const at = news?.pictures
    pictures.elsewhere = this.o.elsewhere?.[saved.id] ?? (at ? file => {
      const path = at.paths[pictureKey(file.slice(file.indexOf('/') + 1))]; if (!path) throw new HttpError(404, at.base); return this.o.downloads.get(`${at.base}${path}${at.ending}`)
    } : null)
    pictures.onError = t => this.log(`${saved.id}: no picture for ${t}`)
    if (this.o.db.stamp(saved.id) !== stamp) await this.o.db.replace(saved.id, stamp, data.cards)
    pictures.setCards(data.cards, { general: saved.sources.general, single: new Map(saved.sources.single) }, yes(data.info.definitions.REUSECARDIMAGES))
    let p = this.installed.get(saved.id)
    if (p) { p.saved = saved; p.data = data } else this.installed.set(saved.id, p = new Plugin(saved, data, pictures))
    p.own = own; p.news = news && { cards: data.cards.length - own.cards.length, previews: data.cards.filter(c => c.fields.Preview).length, from: news.from, checked: news.checked, phase: now }
    const got = await pictures.adopt()
    if (got.linked) this.log(`${saved.id}: linked ${got.linked} pictures from Lackey`)
    if (got.bad.length) this.log(`${saved.id}: ${got.bad.length} pictures in Lackey are damaged and will be downloaded instead: ${got.bad.slice(0, 5).join(', ')}`)
  }

  status(): PluginStatus[] {
    const out: PluginStatus[] = [...this.installed.values()].map(p => ({
      id: p.id, url: p.saved.url, date: p.saved.date, message: p.saved.message, checked: p.saved.checked, cards: p.data.cards.length, news: p.news && { cards: p.news.cards, previews: p.news.previews, from: p.news.from, checked: p.news.checked, ...(this.newsFailed.has(p.id) ? { error: this.newsFailed.get(p.id) } : {}) },
      pictures: p.pictures.counts(), warnings: [...p.data.warnings, ...p.saved.warnings], busy: null, error: this.failed.get(p.saved.url) ?? null,
    }))
    for (const [url, b] of this.busy) {
      const p = out.find(q => q.url === url)
      if (p) p.busy = b; else out.push({ id: b.id ?? '', url, date: '', checked: 0, cards: 0, pictures: { total: 0, have: 0, missing: 0 }, warnings: [], busy: b, error: null })
    }
    for (const [url, error] of this.failed) if (!out.some(p => p.url === url)) out.push({ id: '', url, date: '', checked: 0, cards: 0, pictures: { total: 0, have: 0, missing: 0 }, warnings: [], busy: null, error })
    return out
  }

  /** Installs a plugin or brings it up to date. Returns whether anything changed. */
  async update(url: string): Promise<boolean> {
    if (this.busy.has(url)) return false
    const step = { text: 'reading the update list', done: 0, of: 0 } as { id?: string; text: string; done: number; of: number }
    this.busy.set(url, step); this.failed.delete(url)
    if (this.removed().includes(url)) writeFileSync(join(this.o.dir, REMOVED), JSON.stringify(this.removed().filter(u => u !== url)))
    try { const changed = await this.run(url, step); return await this.look(url, step) || changed } catch (e) {
      this.failed.set(url, (e as Error).message); this.log(`${url}: ${(e as Error).message}`); throw e
    } finally { this.busy.delete(url) }
  }

  private newsFailed = new Map<string, string>()
  /** Asks for cards that the plugin does not have yet. When that fails, everything stays as it was. */
  private async look(url: string, step: { text: string; done: number; of: number }): Promise<boolean> {
    const p = [...this.installed.values()].find(q => q.saved.url === url), source = p && this.o.news?.[p.id]; if (!p || !source) return false
    const path = join(this.dir(p.id), NEWS), before = readNews(path), was = p.news?.phase ?? ''
    step.done = step.of = 0
    try {
      const news = await source(p.own, before, t => { step.text = t }); this.newsFailed.delete(p.id)
      // Taken away while this was going on.
      if (this.installed.get(p.id) !== p) return false
      if (news?.trouble) this.log(`${p.id}: ${news.trouble}`)
      if (news) writeNews(path, news)
      if (phase(news ?? before) === was) { if (news && p.news) p.news.checked = news.checked; return false }
      step.text = 'adding the newest cards'; await this.load(p.saved, p.own)
      this.log(`${p.id}: ${p.news?.cards} newer cards from ${p.news?.from}`); return true
    } catch (e) { this.newsFailed.set(p.id, (e as Error).message); this.log(`${p.id}: the newest cards could not be read: ${(e as Error).message}`); return false }
  }

  private async run(url: string, step: { id?: string; text: string; done: number; of: number }): Promise<boolean> {
    const { downloads } = this.o, listed = parseUpdateList(decode(await downloads.file(url, 30e6))), id = idOf(listed)
    step.id = id
    const known = this.installed.get(id)
    if (known && known.saved.url !== url && this.busy.has(known.saved.url)) throw new Error(`${id} is already being updated`)
    if (known && known.saved.url !== url && new URL(known.saved.url).host !== new URL(url).host) throw new Error(`"${id}" is already installed from ${new URL(known.saved.url).host}`)
    const dir = this.dir(id), live = join(dir, FILES), next = join(dir, 'files.new'), lackey = this.inLackey(id)
    const before = known?.saved.want ?? {}, want: Saved['want'] = {}, warnings: string[] = []
    // Later entries win, as they do when Lackey downloads the list from top to bottom.
    const files = new Map<string, ListedFile & { kind: 'file' | 'image' }>()
    let refused = 0
    for (const f of listed.files) { const p = place(f.dest); if (p) files.set(`${p.kind}:${p.path}`, { ...f, dest: p.path, kind: p.kind }); else refused++ }
    if (refused) warnings.push(`${refused} listed files are not used here (fonts, skins, programs and the like)`)

    rmSync(next, { recursive: true, force: true }); mkdirSync(next, { recursive: true })
    const put = (path: string, bytes: Uint8Array) => { const to = join(next, path); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes) }
    step.text = 'downloading files'; step.of = files.size
    let changed = 0, doubt = false
    const loose = new Set<string>()
    const images: [string, Uint8Array][] = []
    const one = async (key: string, f: ListedFile & { kind: 'file' | 'image' }) => {
      const now = f.kind === 'file' ? join(live, f.dest) : join(dir, 'images', f.dest), keep = () => {
        if (f.kind === 'file') { const to = join(next, f.dest); mkdirSync(dirname(to), { recursive: true }); try { linkSync(now, to) } catch { copyFileSync(now, to) } }
      }
      const have = existsSync(now)
      if (have && f.sum !== null && key in before && before[key] === f.sum) { want[key] = f.sum; return keep() }
      const use = (bytes: Uint8Array) => { changed++; want[key] = f.sum; if (f.kind === 'file') put(f.dest, bytes); else images.push([f.dest, bytes]) }
      const mine = lackey && inFolder(lackey, f.kind === 'file' ? f.dest : `sets/setimages/${f.dest}`)
      if (mine && f.sum !== null) { const b = readFileSync(mine); if (checksum(b) === f.sum) return use(b) }
      let problem: string
      try {
        const b = Buffer.from(await downloads.file(f.url)), right = f.sum === null || checksum(b) === f.sum
        if (right) return use(b)
        // Many authors list wrong checksums, so a file that looks right is used. It is not marked as done:
        // the next check asks again, in case the list was published before the file.
        if (b.length && !looksLikeWebPage(b)) {
          warnings.push(`${f.dest} does not match its checksum`)
          if (essential(f.dest)) doubt = true
          if (have && b.equals(readFileSync(now))) keep(); else use(b)
          delete want[key]; loose.add(key); return
        }
        problem = 'the site sent something else'
      } catch (e) { problem = (e as Error).message }
      if (essential(f.dest) && f.kind === 'file') throw new Error(`${f.dest}: ${problem}; ${known ? 'the installed version stays' : 'nothing was installed'}`)
      warnings.push(`${f.dest}: ${problem}`)
      if (have) { want[key] = before[key]; keep() }
    }
    try {
      // The files that can stop an update go first, so a broken one does not fetch the rest for nothing.
      for (const first of [true, false]) {
        const results = await Promise.allSettled([...files].filter(([, f]) => (f.kind === 'file' && essential(f.dest)) === first).map(([k, f]) => one(k, f).finally(() => { step.done++ })))
        const bad = results.find(r => r.status === 'rejected'); if (bad) throw bad.reason
        if (first) readPlugin(next)
      }
      step.text = 'reading cards'
      const data = readPlugin(next), had = known?.own.cards.length ?? 0
      if (doubt && data.cards.length < had * 0.8) throw new Error(`the new files have only ${data.cards.length} of ${had} cards and wrong checksums; the installed version stays`)
      const single = new Map(listed.imageUrls.map(([p, u]) => [p.toLowerCase(), u]))
      for (const name of listed.urlFiles) {
        const p = place(name.includes('/') ? name : `plugins/${id}/${name}`)
        try { for (const [k, u] of parseImageUrls(decode(readFileSync(join(next, p!.path))))) single.set(k.toLowerCase(), u) } catch { warnings.push(`${name} is missing, so some pictures cannot be found`) }
      }
      const version = existsSync(join(next, 'version.txt')) ? parseVersion(decode(readFileSync(join(next, 'version.txt')))) : null
      const saved: Saved = {
        id, url, date: listed.date || version?.date || '', message: version?.message, checked: Date.now(), want, sources: { general: listed.generalUrls, single: [...single] }, warnings,
        stamp: changed || !known ? `${READER} ${randomUUID()}` : known.saved.stamp,
      }
      const removed = Object.keys(before).some(k => !(k in want) && !loose.has(k)), moved = JSON.stringify(known?.saved.sources) !== JSON.stringify(saved.sources)
      if (known && !changed && !removed && !moved) { known.saved = { ...saved }; this.save(saved); return false }
      if (removed && known) saved.stamp = `${READER} ${randomUUID()}`
      this.swap(dir, live, next); this.save(saved)
      for (const [path, bytes] of images) {
        const to = join(dir, 'images', path), part = `${to}.part`
        mkdirSync(dirname(to), { recursive: true }); writeFileSync(part, bytes); renameSync(part, to)
      }
      await this.load(saved, data)
      for (const [path] of images) this.installed.get(id)!.pictures.added(path)
      this.log(`${id} ${saved.date}: ${changed} files changed, ${data.cards.length} cards`)
      return true
    } finally { rmSync(next, { recursive: true, force: true }) }
  }
  private swap(dir: string, live: string, next: string) {
    const old = join(dir, 'files.old')
    rmSync(old, { recursive: true, force: true })
    if (existsSync(live)) renameSync(live, old)
    renameSync(next, live)
    rmSync(old, { recursive: true, force: true })
  }
  private save(s: Saved) { const to = join(this.dir(s.id), SAVED); writeFileSync(`${to}.part`, JSON.stringify(s)); renameSync(`${to}.part`, to) }

  /** Deletes a plugin with its pictures. Pictures that Lackey has as well stay there. */
  remove(id: string) {
    const p = this.installed.get(id); if (!p) throw new Refused('That plugin is not installed')
    if (this.busy.has(p.saved.url)) throw new Refused('This plugin is being updated right now')
    p.pictures.wantAll(false); this.installed.delete(id); this.o.db.remove(id); rmSync(this.dir(id), { recursive: true, force: true })
    writeFileSync(join(this.o.dir, REMOVED), JSON.stringify([...this.removed(), p.saved.url]))
  }
  /** Plugins that were taken away on purpose do not come back with the next start. */
  removed(): string[] { try { return JSON.parse(readFileSync(join(this.o.dir, REMOVED), 'utf8')) as string[] } catch { return [] } }

  /** Looks for new cards once a day. */
  async daily() {
    for (const p of [...this.installed.values()]) if (Date.now() - p.saved.checked > DAY || (this.o.news?.[p.id] && !p.news)) await this.update(p.saved.url).catch(() => {
      // Try again tomorrow, not every hour.
      p.saved.checked = Date.now()
    })
  }
}

/** The plugin's folder name in Lackey, which is also its name in deck files. */
function idOf(l: UpdateList): string {
  const n = new Map<string, number>()
  for (const f of l.files) { const m = /^plugins\/([^/]+)\//i.exec(f.dest); if (m) n.set(m[1].toLowerCase(), (n.get(m[1].toLowerCase()) ?? 0) + 1) }
  const id = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  if (!/^[a-z0-9][\w .-]{0,60}$/.test(id)) throw new Error('the update list does not say which plugin it is for')
  return id
}
/** Finds a file whatever its case is. */
function inFolder(root: string, path: string): string | null {
  let at = root
  for (const part of path.split('/')) {
    const direct = join(at, part)
    if (existsSync(direct)) { at = direct; continue }
    try { const m = readdirSync(at).find(f => f.toLowerCase() === part); if (!m) return null; at = join(at, m) } catch { return null }
  }
  return statSync(at).isFile() ? at : null
}
