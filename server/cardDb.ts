import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { CardRow } from '../shared/lackey/files.ts'

export interface Card extends CardRow { id: number; plugin: string }
type Row = { id: number; plugin: string; name: string; setname: string; faces: string; fields: string }
const card = (r: Row): Card => ({ id: r.id, plugin: r.plugin, name: r.name, set: r.setname, faces: JSON.parse(r.faces), fields: JSON.parse(r.fields) })
const pause = () => new Promise(r => setImmediate(r))
export const field = (c: Pick<CardRow, 'fields'>, name: string) => { for (const k in c.fields) if (k.toLowerCase() === name) return c.fields[k]; return '' }

/** All cards of all plugins, with full-text search. */
export class CardDb {
  private db: DatabaseSync
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS edition(id INTEGER PRIMARY KEY, plugin TEXT NOT NULL, stamp TEXT NOT NULL, live INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS card(id INTEGER PRIMARY KEY, edition INTEGER NOT NULL, name TEXT NOT NULL COLLATE NOCASE, setname TEXT NOT NULL COLLATE NOCASE, faces TEXT NOT NULL, fields TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS card_name ON card(edition, name, setname);
      CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(name, setname, type, text, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');`)
    // Leftovers of an import that was cut short.
    for (const e of this.db.prepare('SELECT id FROM edition WHERE live=0').all()) this.drop(e.id as number)
  }
  /** The search table reports internal row numbers that do not fit in a JavaScript number, and every later write repeats them. */
  private run(sql: string, ...args: SQLInputValue[]) { const q = this.db.prepare(sql); q.setReadBigInts(true); return Number(q.run(...args).lastInsertRowid) }
  close() { this.db.close() }

  private live(plugin: string) { return this.db.prepare('SELECT id, stamp FROM edition WHERE plugin=? AND live=1').get(plugin) as { id: number; stamp: string } | undefined }
  stamp(plugin: string) { return this.live(plugin)?.stamp }
  private drop(edition: number) {
    this.db.exec(`DELETE FROM search WHERE rowid IN (SELECT id FROM card WHERE edition=${Number(edition)})`)
    this.run('DELETE FROM card WHERE edition=?', edition)
    this.run('DELETE FROM edition WHERE id=?', edition)
  }

  /** Writes a new edition beside the old one in small steps, so games keep running, then switches over at once. */
  async replace(plugin: string, stamp: string, cards: CardRow[]) {
    const edition = this.run('INSERT INTO edition(plugin, stamp) VALUES(?,?)', plugin, stamp)
    const add = this.db.prepare('INSERT INTO card(edition,name,setname,faces,fields) VALUES(?,?,?,?,?)'), index = this.db.prepare('INSERT INTO search(rowid,name,setname,type,text) VALUES(?,?,?,?,?)')
    add.setReadBigInts(true); index.setReadBigInts(true)
    for (let i = 0; i < cards.length; i += 500) {
      this.steps(() => {
        for (const c of cards.slice(i, i + 500)) {
          const id = add.run(edition, c.name, c.set, JSON.stringify(c.faces), JSON.stringify(c.fields)).lastInsertRowid, type = field(c, 'type')
          index.run(id, c.name, c.set, type, Object.values(c.fields).join('\n'))
        }
      })
      await pause()
    }
    const old = this.live(plugin)
    this.steps(() => {
      if (old) this.run('UPDATE edition SET live=0 WHERE id=?', old.id)
      this.run('UPDATE edition SET live=1 WHERE id=?', edition)
    })
    while (old) {
      const ids = this.db.prepare('SELECT id FROM card WHERE edition=? LIMIT 500').all(old.id).map(r => r.id as number)
      if (!ids.length) { this.drop(old.id); break }
      this.steps(() => this.db.exec(`DELETE FROM search WHERE rowid IN (${ids}); DELETE FROM card WHERE id IN (${ids})`))
      await pause()
    }
  }
  private steps(f: () => void) { this.db.exec('BEGIN'); try { f(); this.db.exec('COMMIT') } catch (e) { this.db.exec('ROLLBACK'); throw e } }

  count(plugin: string) { return Number(this.db.prepare('SELECT count(*) n FROM card WHERE edition=?').get(this.live(plugin)?.id ?? -1)!.n) }
  get(id: number): Card | undefined {
    const r = this.db.prepare('SELECT c.*, e.plugin FROM card c JOIN edition e ON e.id=c.edition WHERE c.id=? AND e.live=1').get(id)
    return r && card(r as unknown as Row)
  }
  all(plugin: string): Card[] {
    return this.db.prepare('SELECT * FROM card WHERE edition=? ORDER BY id').all(this.live(plugin)?.id ?? -1).map(r => card({ ...r, plugin } as unknown as Row))
  }
  random(plugin: string, n: number): Card[] {
    return this.db.prepare('SELECT * FROM card WHERE edition=? ORDER BY random() LIMIT ?').all(this.live(plugin)?.id ?? -1, n).map(r => card({ ...r, plugin } as unknown as Row))
  }
  /** Finds the printing a deck asks for, or the closest one with that name. */
  find(plugin: string, want: { name: string; set?: string; image?: string }): Card | undefined {
    const same = this.db.prepare('SELECT * FROM card WHERE edition=? AND name=? ORDER BY id').all(this.live(plugin)?.id ?? -1, want.name).map(r => card({ ...r, plugin } as unknown as Row))
    const set = want.set?.toLowerCase(), image = want.image?.toLowerCase(), ofSet = same.filter(c => c.set.toLowerCase() === set)
    return ofSet.find(c => c.faces[0]?.toLowerCase() === image || c.faces.join(',').toLowerCase() === image) ?? ofSet[0] ?? same.at(-1)
  }

  /** Words may be cut short; `set:BS`, `type:dragon`, `name:` and `text:` look in one column. */
  search(plugin: string, query: string, offset = 0, limit = 60): { total: number; cards: Card[] } {
    const edition = this.live(plugin)?.id ?? -1, terms: string[] = []
    let set: string | undefined
    for (const m of query.matchAll(/(?:(name|set|type|text):)?(?:"([^"]*)"|(\S+))/gi)) {
      const words = (m[2] ?? m[3]).match(/[\p{L}\p{N}]+/gu), column = m[1]?.toLowerCase(); if (!words) continue
      if (column === 'set') { set = m[2] ?? m[3]; continue }
      terms.push(`${column ? `${column} : ` : ''}${words.map(w => `"${w}"`).join(' + ')}*`)
    }
    const args: SQLInputValue[] = [edition]; let where = 'c.edition=?', from = 'card c', order = 'c.name, c.id'
    if (set) { where += ' AND c.setname=?'; args.push(set) }
    if (terms.length) {
      from = 'search s JOIN card c ON c.id=s.rowid'; where += ' AND search MATCH ?'; args.push(terms.join(' AND '))
      order = 'bm25(search, 12, 2, 3, 1), c.name, c.id'
    }
    const total = Number(this.db.prepare(`SELECT count(*) n FROM ${from} WHERE ${where}`).get(...args)!.n)
    // A card with exactly the wanted name always comes first.
    const rows = this.db.prepare(`SELECT c.* FROM ${from} WHERE ${where} ORDER BY c.name=? DESC, ${order} LIMIT ? OFFSET ?`).all(...args, query.trim(), limit, offset)
    return { total, cards: rows.map(r => card({ ...r, plugin } as unknown as Row)) }
  }
}
