/**
 * Loads every plugin on Lackey's public list and reports what does not work.
 *   node tools/compat.ts [update list address …]
 * Only text files are fetched, at most two at a time, and kept in data/compat for the next run.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Downloads } from '../server/downloads.ts'
import { checksum, place } from '../server/lackeyFiles.ts'
import { essential, readPlugin } from '../server/plugins.ts'
import { parseChat, parseDeck, parseStart, parseUninstall, parseUpdateList, parseVersion } from '../shared/lackey/files.ts'
import { decode } from '../shared/lackey/text.ts'

const PAGE = 'https://www.lackeyccg.com/pluginlist.html', OUT = join(import.meta.dirname, '../data/compat')
const downloads = new Downloads({ timeoutMs: 25_000, retryMs: 1500 })
const urls = process.argv.length > 2 ? process.argv.slice(2) : [...new Set(decode(await downloads.file(PAGE)).match(/https?:\/\/[^"'<>\s]*updatelist[^"'<>\s]*/gi) ?? [])]
interface Row { name: string; result: 'works' | 'offline' | 'FAILS'; cards: number; text: string; notes: string[] }

async function check(url: string, i: number): Promise<Row> {
  const row: Row = { name: new URL(url).host, result: 'offline', cards: 0, text: '', notes: [] }
  let list
  try { list = await downloads.file(url) } catch (e) { row.text = (e as Error).message; return row }
  try {
    const l = parseUpdateList(decode(list)), dir = join(OUT, `${String(i).padStart(2, '0')}-${new URL(url).host}`); row.name = l.name; row.result = 'FAILS'
    let decks = 0, refused = 0
    await Promise.all(l.files.map(async f => {
      const p = place(f.dest); if (!p) { refused++; return }
      const deck = p.path.endsWith('.dek')
      if (p.kind !== 'file' || p.path.startsWith('_shared') || !/\.(txt|xml|dek)$/.test(p.path) || (deck && ++decks > 3)) return
      const to = join(dir, p.path)
      if (existsSync(to) && (f.sum === null || checksum(readFileSync(to)) === f.sum)) return
      try {
        const b = await downloads.file(f.url); if (f.sum !== null && checksum(b) !== f.sum) row.notes.push(`${p.path} does not match its checksum`)
        mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, b)
      } catch (e) { row.notes.push(`${essential(p.path) ? 'NEEDED: ' : ''}${p.path}: ${(e as Error).message}`) }
    }))
    const d = readPlugin(dir); row.notes.push(...d.warnings)
    for (const [name, read] of Object.entries({ 'version.txt': parseVersion, 'uninstall.txt': parseUninstall, 'start.txt': parseStart, 'defaultchat.txt': parseChat })) if (existsSync(join(dir, name))) read(decode(readFileSync(join(dir, name))))
    for (const f of l.files.map(q => place(q.dest)?.path).filter(q => q?.endsWith('.dek') && existsSync(join(dir, q)))) try { parseDeck(decode(readFileSync(join(dir, f!)))) } catch (e) { row.notes.push(`${f}: ${(e as Error).message}`) }
    row.cards = d.cards.length; row.result = d.cards.length ? 'works' : 'FAILS'
    if (refused) row.notes.push(`${refused} listed files are not used here`)
    row.text = `${d.info.format}, ${d.info.zones.length} zones, ${d.info.actions.length + d.info.cardActions.length} functions, ${d.formats.length} formats, ${d.packs.length} packs`
  } catch (e) { row.text = (e as Error).message }
  return row
}
const rows = await Promise.all(urls.map((u, i) => check(u, i).then(r => { console.error(`${r.result.padEnd(8)} ${r.name}`); return r })))
const n = (r: Row['result']) => rows.filter(q => q.result === r).length
const report = `# Plugin compatibility\n\n${rows.length} lists: ${n('works')} work, ${n('FAILS')} fail, ${n('offline')} are offline. Made by \`node tools/compat.ts\` on ${new Date().toISOString().slice(0, 10)}.\n\n| Plugin | Result | Cards | Contents | Notes |\n|---|---|---|---|---|\n${rows.map(r => `| ${r.name} | ${r.result} | ${r.cards || ''} | ${r.text} | ${r.notes.slice(0, 6).join('; ').replaceAll('|', '/')}${r.notes.length > 6 ? `; and ${r.notes.length - 6} more` : ''} |`).join('\n')}\n`
mkdirSync(join(import.meta.dirname, '../docs'), { recursive: true }); writeFileSync(join(import.meta.dirname, '../docs/compatibility.md'), report)
console.log(report.split('\n')[2])
process.exitCode = n('FAILS') ? 1 : 0
