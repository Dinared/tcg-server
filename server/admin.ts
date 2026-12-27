import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { readdir, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import type { AdminStatus, DiskUse } from '../shared/types.ts'
import { Refused } from './game.ts'
import type { Plugins } from './plugins.ts'
import type { Rooms } from './rooms.ts'
import type { Uploads } from './uploads.ts'

const DAY = 86_400_000, KEEP = 10, PARTS = ['rooms', 'uploads'] as const
const NAME = /^\d{4}-\d\d-\d\d( \d\d-\d\d-\d\d)?$/
/** Space a folder takes, and how much of that is shared with another folder, such as Lackey's. */
async function sizeOf(dir: string): Promise<{ size: number; shared: number }> {
  const files = (await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])).filter(f => f.isFile()); let size = 0, shared = 0
  for (let i = 0; i < files.length; i += 200) for (const s of await Promise.all(files.slice(i, i + 200).map(f => stat(join(f.parentPath, f.name)).catch(() => null)))) if (s) { size += s.size; if (s.nlink > 1) shared += s.size }
  return { size, shared }
}
const two = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`

/** What the person who runs the server can see and do: disk use, tables, backups. */
export class Admin {
  private o: { data: string; plugins: Plugins; rooms: Rooms; uploads: Uploads; /** Tables nobody opened for this many days are deleted; 0 keeps them all. */ days: number; log?: (t: string) => void }
  private disk: { at: number; use: Promise<{ use: DiskUse[]; free: number }> } | null = null
  constructor(o: Admin['o']) { this.o = o }
  private get folder() { return join(this.o.data, 'backups') }

  async status(): Promise<AdminStatus> {
    if (!this.disk || Date.now() - this.disk.at > 60_000) this.disk = { at: Date.now(), use: this.measure() }
    return { ...await this.disk.use, tables: this.o.rooms.list(), backups: this.backups(), days: this.o.days }
  }
  private async measure() {
    const { data, plugins } = this.o, at = (label: string, ...path: string[]) => sizeOf(join(data, ...path)).then(s => ({ label, ...s })), use: DiskUse[] = []
    for (const id of plugins.installed.keys()) { const files = await at('', 'plugins', id, 'files'), pics = await at(`${id}: pictures and files`, 'plugins', id, 'images'); use.push({ ...pics, size: pics.size + files.size }) }
    const cards = ['cards.db', 'cards.db-wal', 'cards.db-shm'].reduce((n, f) => n + (statSync(join(data, f), { throwIfNoEntry: false })?.size ?? 0), 0)
    // Backups are links to the same files, so counting them would count everything twice.
    use.push({ label: 'Card search', size: cards, shared: 0 }, { ...await at('Tables and saved games', 'rooms'), shared: 0 }, { ...await at('Portraits and playmats', 'uploads'), shared: 0 })
    const f = await statfs(data); return { use, free: f.bavail * f.bsize }
  }
  forget() { this.disk = null }

  backups(): string[] { return existsSync(this.folder) ? readdirSync(this.folder).filter(d => NAME.test(d)).sort().reverse() : [] }
  /** Keeps tables, saved games and shared pictures as they are now. A table is always written as a new file, so links to the old ones are enough. */
  backup(name = (() => { const d = new Date(); return `${day(d)} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}` })()): string {
    this.o.rooms.saveAll()
    const to = join(this.folder, name), part = join(this.folder, '.part'); if (existsSync(to)) return name
    rmSync(part, { recursive: true, force: true })
    for (const p of PARTS) {
      mkdirSync(join(part, p), { recursive: true }); const from = join(this.o.data, p)
      for (const f of existsSync(from) ? readdirSync(from) : []) if (!f.endsWith('.part')) try { linkSync(join(from, f), join(part, p, f)) } catch { copyFileSync(join(from, f), join(part, p, f)) }
    }
    renameSync(part, to)
    for (const old of this.backups().slice(KEEP)) rmSync(join(this.folder, old), { recursive: true })
    return name
  }
  /** Brings back tables and pictures that are gone. Whatever is there now stays as it is. */
  putBack(name: string): number {
    if (!this.backups().includes(name)) throw new Refused('There is no such backup')
    let n = 0
    for (const p of PARTS) for (const f of readdirSync(join(this.folder, name, p))) {
      const to = join(this.o.data, p, f); if (existsSync(to)) continue
      copyFileSync(join(this.folder, name, p, f), to); if (/^[\w-]{12}\.json$/.test(f)) { n++; this.o.rooms.touch(f.slice(0, 12)) }
    }
    this.forget(); return n
  }
  /** Once a day: a backup first, then tables nobody uses any more and pictures without a table go. */
  daily(now = Date.now()) {
    const today = day(new Date(now)); if (this.backups().some(b => b === today)) return
    try {
      this.backup(today)
      for (const t of this.o.rooms.list()) if (!t.open && (t.players.length ? this.o.days > 0 && now - t.used > this.o.days * DAY : now - t.used > DAY)) { this.o.rooms.remove(t.id); this.o.log?.(`Table ${t.id} was not used for a long time and is deleted. The backup of ${today} still has it`) }
      this.o.uploads.tidy(this.o.rooms.pictures(), now - DAY); this.forget()
    } catch (e) { this.o.log?.(`The daily backup failed: ${(e as Error).message}`) }
  }
  removePlugin(id: string) {
    if (this.o.rooms.list().some(t => t.plugin === id)) throw new Refused('Delete the tables of this game first')
    this.o.plugins.remove(id); this.forget()
  }
}
