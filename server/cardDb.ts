import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { CardRow, Rule } from '../shared/lackey/files.ts'

export interface Card extends CardRow { id: number; plugin: string }
type Row = { id: number; plugin: string; name: string; setname: string; faces: string; fields: string }
const card = (r: Row): Card => ({ id: r.id, plugin: r.plugin, name: r.name, set: r.setname, faces: JSON.parse(r.faces), fields: JSON.parse(r.fields) })
const pause = () => new Promise(r => setImmediate(r))
export const field = (c: Pick<CardRow, 'fields'>, name: string) => { for (const k in c.fields) if (k.toLowerCase() === name) return c.fields[k]; return '' }

/** Columns about where a card may be played: only searched by name, as in `legal:modern`. */
const NOTES = new Set(['Legal', 'Banned', 'Restricted'])
/** Which cards a format has: all of some sets, or those that say so themselves. */
export interface Allowed { sets?: string[]; legal?: string }
const inFormat = (f: Allowed): { sql: string; args: SQLInputValue[] } => (f.legal ? { sql: "instr(', ' || coalesce(json_extract(c.fields, '$.Legal'), '') || ',', ?)", args: [`, ${f.legal},`] } : { sql: 'c.setname IN (SELECT value FROM json_each(?))', args: [JSON.stringify(f.sets ?? [])] })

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
      CREATE INDEX IF NOT EXISTS card_faces ON card(edition, faces);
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

  remove(plugin: string) { this.steps(() => { for (const e of this.db.prepare('SELECT id FROM edition WHERE plugin=?').all(plugin)) this.drop(e.id as number) }) }

  /** Writes a new edition beside the old one in small steps, so games keep running, then switches over at once. */
  async replace(plugin: string, stamp: string, cards: CardRow[]) {
    const edition = this.run('INSERT INTO edition(plugin, stamp) VALUES(?,?)', plugin, stamp)
    const add = this.db.prepare('INSERT INTO card(edition,name,setname,faces,fields) VALUES(?,?,?,?,?)'), index = this.db.prepare('INSERT INTO search(rowid,name,setname,type,text) VALUES(?,?,?,?,?)')
    add.setReadBigInts(true); index.setReadBigInts(true)
    for (let i = 0; i < cards.length; i += 500) {
      this.steps(() => {
        for (const c of cards.slice(i, i + 500)) {
          const id = add.run(edition, c.name, c.set, JSON.stringify(c.faces), JSON.stringify(c.fields)).lastInsertRowid, type = field(c, 'type')
          index.run(id, c.name, c.set, type, Object.entries(c.fields).filter(([k]) => !NOTES.has(k)).map(([, v]) => v).join('\n'))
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

  /** The card with this picture on its front. Unlike a name it says nothing about what the card is, and it stays the same after an update. */
  coded(plugin: string, code: string): Card | undefined {
    const from = JSON.stringify([code]).slice(0, -1), r = this.db.prepare('SELECT * FROM card WHERE edition=? AND faces>=? AND faces<? ORDER BY id LIMIT 1').get(this.live(plugin)?.id ?? -1, from, `${from}~`); return r && card({ ...r, plugin } as unknown as Row)
  }
  /** The fields of every card with this name, whatever set stands behind it. */
  printings(plugin: string, name: string): Record<string, string>[] {
    return (this.db.prepare("SELECT fields FROM card WHERE edition=? AND (name=? OR substr(name,1,?)=? COLLATE NOCASE)").all(this.live(plugin)?.id ?? -1, name, name.length + 2, `${name} (`) as { fields: string }[]).map(r => JSON.parse(r.fields) as Record<string, string>)
  }
  /** Every printing of the named card, oldest first by the order its card files list them. */
  printingHistory(plugin: string, name: string): { name: string; set: string; order: number; fields: Record<string, string> }[] {
    const edition = this.live(plugin)?.id ?? -1, base = name.replace(/ \([^()]*\)$/, '')
    return (this.db.prepare('SELECT name, setname, id, fields FROM card WHERE edition=? AND (name=? OR (name>=? AND name<?)) ORDER BY id').all(edition, base, `${base} (`, `${base} )`) as { name: string; setname: string; id: number; fields: string }[])
      .map(r => ({ name: r.name, set: r.setname, order: r.id, fields: JSON.parse(r.fields) as Record<string, string> }))
  }
  private evolving = new Map<string, { edition: number; names: Set<string> }>()
  /** The names, in small letters, that the cards of a plugin evolve from, as `read` finds them on each card. Read once for each edition, then kept. */
  evolvedFrom(plugin: string, read: (fields: Record<string, string>) => string[]): Set<string> {
    const edition = this.live(plugin)?.id ?? -1, got = this.evolving.get(plugin); if (got?.edition === edition) return got.names
    const names = new Set((this.db.prepare('SELECT fields FROM card WHERE edition=?').all(edition) as { fields: string }[]).flatMap(r => read(JSON.parse(r.fields) as Record<string, string>)))
    this.evolving.set(plugin, { edition, names }); return names
  }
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
    if (!same.length) return this.loose(plugin, want.name)
    const set = want.set?.toLowerCase(), image = want.image?.toLowerCase(), ofSet = same.filter(c => c.set.toLowerCase() === set)
    return ofSet.find(c => c.faces[0]?.toLowerCase() === image || c.faces.join(',').toLowerCase() === image) ?? ofSet[0] ?? same.at(-1)
  }

  /** Which of these names cards have, in any case, with the way the card writes it. */
  named(plugin: string, names: string[]): Map<string, string> {
    return new Map(this.db.prepare('SELECT DISTINCT name FROM card WHERE edition=? AND name IN (SELECT value FROM json_each(?))').all(this.live(plugin)?.id ?? -1, JSON.stringify(names)).map(r => [(r.name as string).toLowerCase(), r.name as string]))
  }
  /** One printing of each card with these words in its name. Words may be cut short. Names that begin like this come first, extras such as "[set] Name" last. */
  titled(plugin: string, text: string, limit: number): Card[] {
    const words = text.match(/[\p{L}\p{N}]+/gu), start = text.trim(); if (!words) return []
    return this.db.prepare(`SELECT c.*, max(c.id) FROM search s JOIN card c ON c.id=s.rowid WHERE c.edition=? AND search MATCH ? GROUP BY c.name
      ORDER BY c.name=? DESC, substr(c.name, 1, ?)=? COLLATE NOCASE DESC, c.name LIKE '[%', c.name LIMIT ?`).all(this.live(plugin)?.id ?? -1, words.map(w => `name : "${w}"*`).join(' AND '), start, [...start].length, start, limit).map(r => card({ ...r, plugin } as unknown as Row))
  }

  /** Names as other programs write them: with a set and number behind them, both sides of a card, or without the set that names in some plugins have. */
  private loose(plugin: string, name: string): Card | undefined {
    const edition = this.live(plugin)?.id ?? -1, plain = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").replace(/\s*\*F\*$/, '').trim()
    // The brackets sort right before each other, so this range is every name that goes on with " (".
    const named = (n: string) => this.db.prepare('SELECT * FROM card WHERE edition=? AND (name=? OR (name>=? AND name<?)) ORDER BY id').all(edition, n, `${n} (`, `${n} )`).map(r => card({ ...r, plugin } as unknown as Row))
    const energy: Record<string, string> = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy' }
    const tries: [string, string?, string?][] = [[name], [plain]], a = /^(.+?) [([]([\w-]+)[)\]](?: (\S+))?$/.exec(plain), b = /^(.+) ([A-Za-z0-9-]{2,7}) (\w*\d\w*)$/.exec(plain)
    if (a) tries.push([a[1], a[2], a[3]]); if (b) tries.push([b[1], b[2], b[3]])
    for (const [n, s, k] of [...tries]) { if (n.includes(' // ')) tries.push([n.split(' // ')[0], s, k]); const e = /^(?:Basic )?\{(\w)\} Energy$/.exec(n); if (e && energy[e[1]]) tries.push([`${energy[e[1]]} Energy`, s, k]) }
    for (const [n, s, k] of tries) {
      const all = named(n); if (!all.length) continue
      const ofSet = s ? all.filter(c => c.set.toLowerCase() === s.toLowerCase()) : [], digits = k?.replace(/^0+/, '')
      const number = (c: Card) => [...c.faces, field(c, 'set #'), field(c, 'number')].some(t => /(\w+)$/.exec(t.replace(/\.\w+$/, ''))?.[1].replace(/^0+/, '') === digits)
      return (digits && ofSet.find(number)) || (ofSet[0] ?? all.at(-1))
    }
  }

  private known = new Map<number, { name: string; values?: string[] }[]>()
  /** The columns of the card data. Counting takes a moment, so it is done once for each edition. */
  columns(plugin: string): { name: string; values?: string[] }[] {
    const id = this.live(plugin)?.id ?? -1; let got = this.known.get(id); if (got) return got
    const all = new Map<string, string[]>()
    for (const r of this.db.prepare('SELECT DISTINCT j.key k, CASE WHEN length(j.value)<24 THEN j.value END v FROM card c, json_each(c.fields) j WHERE c.edition=?').all(id)) { const k = r.k as string; const l = all.get(k) ?? all.set(k, []).get(k)!; if (l.length < 61) l.push(r.v as string) }
    got = [...all].filter(([k]) => !k.includes('"') && !/^(script|sound)$/i.test(k)).map(([name, v]) => ({ name, ...(v.length <= 60 && !v.includes(null!) ? { values: v.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) } : {}) }))
    this.known.clear(); this.known.set(id, got); return got
  }
  /** One condition on a column, or null when there is no such column. */
  private condition(plugin: string, column: string, op: string, value: string): { sql: string; args: SQLInputValue[] } | null {
    const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), name = flat(column); let x: string; const args: SQLInputValue[] = []
    if (name === 'name') x = 'c.name'; else if (name === 'set') x = 'c.setname'; else {
      const c = this.columns(plugin).find(q => flat(q.name) === name); if (!c) return null
      x = "coalesce(json_extract(c.fields, ?), '')"; args.push(`$."${c.name}"`)
    }
    if (op === ':') return { sql: `${x} LIKE ? ESCAPE '\\'`, args: [...args, `%${value.replace(/[\\%_]/g, '\\$&')}%`] }
    if (op === '=') return { sql: `${x} = ? COLLATE NOCASE`, args: [...args, value] }
    // Only numbers can be more or less: "X" and "*" are neither.
    return { sql: `(${x} GLOB '[0-9.+-]*' AND CAST(${x} AS REAL) ${op} ?)`, args: [...args, ...args, Number(value)] }
  }
  /** Numbers of all cards that fit the rules of a booster pack. */
  matching(plugin: string, rules: Rule[]): number[] {
    const all = rules.map(r => { const no = /^(DOESNT|DOES NOT|ISNT|IS ?NOT|NOT)/.test(r.test), q = this.condition(plugin, r.field, /CONTAIN/.test(r.test) ? ':' : '=', r.data); return q ? { sql: no ? `NOT ${q.sql}` : q.sql, args: q.args } : { sql: no ? '1' : '0', args: [] } })
    return this.db.prepare(`SELECT c.id FROM card c WHERE c.edition=?${all.map(q => ` AND ${q.sql}`).join('')}`).all(this.live(plugin)?.id ?? -1, ...all.flatMap(q => q.args)).map(r => r.id as number)
  }
  /** The card with this picture; `116` also finds the front side `116a`. */
  pictured(plugin: string, picture: string): Card | undefined {
    const q = this.db.prepare('SELECT * FROM card WHERE edition=? AND faces=? ORDER BY id DESC LIMIT 1'), id = this.live(plugin)?.id ?? -1
    // Numbers may have capital letters, which the plugin writes small.
    for (const f of new Set([picture, `${picture}a`, picture.toLowerCase()])) { const r = q.get(id, JSON.stringify([f])); if (r) return card({ ...r, plugin } as unknown as Row) }
  }
  /** Names that say something about a format: `Banned`, or `Restricted` to a single copy. */
  marked(plugin: string, names: string[], column: 'Banned' | 'Restricted', format: string): string[] {
    const q = this.db.prepare(`SELECT 1 FROM card c WHERE c.edition=? AND c.name=? AND instr(', ' || json_extract(c.fields, '$.${column}') || ',', ?) LIMIT 1`), id = this.live(plugin)?.id ?? -1
    return names.filter(n => q.get(id, n, `, ${format},`))
  }
  /** No printing has a status from the legality feed. A preview is known to be unavailable. */
  unrated(plugin: string, names: string[]): string[] {
    const q = this.db.prepare(`SELECT 1 FROM card WHERE edition=? AND name=? AND
      coalesce(json_extract(fields, '$.Legal'), json_extract(fields, '$.Banned'),
        json_extract(fields, '$.Restricted'), json_extract(fields, '$.Preview')) IS NOT NULL LIMIT 1`)
    const id = this.live(plugin)?.id ?? -1
    return names.filter(n => !q.get(id, n))
  }
  /** Names that a format does not have. */
  illegal(plugin: string, names: string[], f: Allowed): string[] {
    const only = inFormat(f), q = this.db.prepare(`SELECT 1 FROM card c WHERE c.edition=? AND c.name=? AND ${only.sql} LIMIT 1`), id = this.live(plugin)?.id ?? -1
    return names.filter(n => !q.get(id, n, ...only.args))
  }

  /** Words may be cut short; `set:BS`, `type:dragon`, `name:` and `text:` look in one column.
   * Any column of the card data works, also with = < > <= >=, and a minus in front leaves cards out. `one` shows one printing of each card. */
  search(plugin: string, query: string, offset = 0, limit = 60, o: Allowed & { one?: boolean } = {}): { total: number; cards: Card[] } {
    const edition = this.live(plugin)?.id ?? -1, terms: string[] = []
    let set: string | undefined
    const more: { sql: string; args: SQLInputValue[] }[] = []
    for (const m of query.matchAll(/(-)?(?:(name|set|type|text):)?(?:(?:([\p{L}][\p{L}\p{N}_#.]*)(:|<=|>=|=|<|>))?"([^"]*)"|(\S+))/giu)) {
      let value = m[5] ?? m[6], column = m[2]?.toLowerCase(), op = m[4] ?? ':', any = m[3]
      if (!column && !any) { const q = /^([\p{L}][\p{L}\p{N}_#.]*)(:|<=|>=|=|<|>)(.+)$/u.exec(m[6] ?? ''); if (q) [, any, op, value] = q }
      if (any || m[1]) {
        const number = /[<>]/.test(op), q = any || column ? (number && !Number.isFinite(Number(value)) ? null : this.condition(plugin, any ?? column!, column === 'set' ? '=' : op, value)) : { sql: `(c.name || ' ' || c.fields) LIKE ? ESCAPE '\\'`, args: [`%${value.replace(/[\\%_]/g, '\\$&')}%`] }
        if (q) { more.push(m[1] ? { sql: `NOT ${q.sql}`, args: q.args } : q); continue }
      }
      const words = (m[6] ?? value).match(/[\p{L}\p{N}]+/gu); if (!words) continue
      if (column === 'set') { set = value; continue }
      terms.push(`${column ? `${column} : ` : ''}${words.map(w => `"${w}"`).join(' + ')}*`)
    }
    const args: SQLInputValue[] = [edition]; let where = 'c.edition=?', from = 'card c', order = 'c.name, c.id'
    if (set) { where += ' AND c.setname=?'; args.push(set) }
    if (o.sets || o.legal) more.push(inFormat(o))
    for (const q of more) { where += ` AND ${q.sql}`; args.push(...q.args) }
    if (terms.length) {
      from = 'search s JOIN card c ON c.id=s.rowid'; where += ' AND search MATCH ?'; args.push(terms.join(' AND '))
      order = 'bm25(search, 12, 2, 3, 1), c.name, c.id'
    }
    if (o.one) {
      const hits = `WITH hit AS MATERIALIZED (SELECT c.id, c.name, ${terms.length ? 'bm25(search, 12, 2, 3, 1)' : '0'} r FROM ${from} WHERE ${where}), one AS (SELECT max(id) id, name, min(r) r FROM hit GROUP BY name)`
      const total = Number(this.db.prepare(`${hits} SELECT count(*) n FROM one`).get(...args)!.n), rows = this.db.prepare(`${hits} SELECT c.* FROM one JOIN card c ON c.id=one.id ORDER BY one.name=? DESC, one.r, one.name LIMIT ? OFFSET ?`).all(...args, query.trim(), limit, offset)
      return { total, cards: rows.map(r => card({ ...r, plugin } as unknown as Row)) }
    }
    const total = Number(this.db.prepare(`SELECT count(*) n FROM ${from} WHERE ${where}`).get(...args)!.n)
    // A card with exactly the wanted name always comes first.
    const rows = this.db.prepare(`SELECT c.* FROM ${from} WHERE ${where} ORDER BY c.name=? DESC, ${order} LIMIT ? OFFSET ?`).all(...args, query.trim(), limit, offset)
    return { total, cards: rows.map(r => card({ ...r, plugin } as unknown as Row)) }
  }
}
