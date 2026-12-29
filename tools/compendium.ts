/**
 * Searches the Pokemon TCG Rulings Compendium.
 *   node tools/compendium.ts search <words...> [--limit N] [--modern|--legacy] [--full] [--refresh]
 *   node tools/compendium.ts category <name or slug> [--page N] [--limit N] [--full] [--refresh]
 *   node tools/compendium.ts show <url or ruling id> [--full] [--refresh]
 * The modern archive and the four older compendium pages on the same site are searched.
 * Pages are cached under data/compendium; --refresh fetches them again.
 * Card text itself is not in the compendium: check a reliable source such as the official card database or TCGdex.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://compendium.pokegym.net'
const ROOT = join(import.meta.dirname, '..')
const CACHE = join(process.env.DATA_DIR ?? join(ROOT, 'data'), 'compendium')
const LEGACY: Record<string, string> = {
  'compendium.html': 'WotC compendium (through 2003)',
  'compendium-ex.html': 'EX compendium',
  'compendium-lvx.html': 'LV.X compendium',
  'compendium-bw.html': 'BW compendium',
}
const WEEK = 7 * 24 * 60 * 60 * 1000, HOUR = 60 * 60 * 1000

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', raquo: '>', laquo: '<', hellip: '...', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' }
function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, key: string) => {
    if (key[0] === '#') {
      const code = key[1].toLowerCase() === 'x' ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return NAMED[key.toLowerCase()] ?? whole
  })
}
/** Plain text from a piece of HTML, keeping the breaks between paragraphs. */
export function plain(html: string): string {
  return decode(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<button[\s\S]*?<\/button>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|dt|dd|h[1-6]|blockquote|tr|section)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

export interface Ruling { id: string; url: string; categories: string[]; pairs: { q: string; a: string }[]; source: string; text: string; cards: string[] }
export interface LegacySection { page: string; title: string; url: string; content: string }

/** The rulings in a modern search, category or ruling page. */
export function parseModernArticles(html: string, pageUrl = BASE): Ruling[] {
  const blocks = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map(m => ({ block: m[0], inner: m[1] }))
  const main = /<main\b[^>]*id=["']content["'][^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1]
  if (!blocks.length && main) blocks.push({ block: main, inner: main })
  return blocks.flatMap(({ block, inner }) => {
    const pairs = [...inner.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)].map(m => ({ q: plain(m[1]), a: plain(m[2]) })).filter(p => p.q || p.a)
    const categoryHtml = /class=["'][^"']*ruling-categories[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(inner)?.[1] ?? ''
    const categories = [...new Set([...categoryHtml.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map(m => oneLine(plain(m[1]))).filter(Boolean))]
    const source = oneLine(plain(/id=["']source["'][^>]*>([\s\S]*?)<\/div>/i.exec(inner)?.[1] ?? '').replace(/^Source:\s*/i, ''))
    const copy = /copyToClipboard\(['"]([^'"]+)['"]\)/i.exec(block)?.[1]
    const id = /id=["']post-(\d+)["']/i.exec(block)?.[1] ?? /\/ruling\/(\d+)\/?/i.exec(pageUrl)?.[1] ?? /\/ruling\/(\d+)\/?/i.exec(copy ?? '')?.[1] ?? ''
    const url = copy && /^https?:\/\//.test(copy) ? copy : id ? `${BASE}/ruling/${id}/` : pageUrl
    const cards = [...new Set([...inner.matchAll(/<img\b[^>]*(?:alt|title)=["']([^"']+)["']/gi)].map(m => m[1]).filter(code => /^[A-Z0-9-]+(?:_[A-Z0-9-]+|\.png)$/i.test(code)))]
    const text = pairs.length ? pairs.map(p => `${p.q}\n${p.a}`).join('\n\n') : oneLine(plain(inner.replace(/<footer[\s\S]*?<\/footer>/i, '').replace(/<div class=["']ruling-categories["'][\s\S]*?<\/div>/i, '')))
    return pairs.length || text ? [{ id, url, categories, pairs, source, text, cards }] : []
  })
}

/** The sections of an old compendium page, split at its headings. */
export function parseLegacySections(html: string, page: string): LegacySection[] {
  const url = `${BASE}/${page}`, cleaned = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<span[^>]*class=["'][^"']*copiedLink[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ')
  const marks: { start: number; end: number; title: string }[] = []
  for (const re of [/<b>\s*==\s*([\s\S]*?)<\/b>/gi, /<h3[^>]*>\s*==\s*([\s\S]*?)<\/h3>/gi, /<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi]) {
    for (const m of cleaned.matchAll(re)) marks.push({ start: m.index, end: m.index + m[0].length, title: oneLine(plain(m[1])) })
    if (marks.length) break
  }
  marks.sort((a, b) => a.start - b.start)
  const skip = /^(introduction|team|rulings|errata|sources?|purpose|copyright|limited use authorization|top|index|general gameplay|team gameplay|pok[eé]mon powers|pok[eé]mon attacks|unown cards|trainer cards|energy cards)$/i
  return marks.flatMap((m, i) => {
    const content = plain(cleaned.slice(m.end, i + 1 < marks.length ? marks[i + 1].start : cleaned.length))
    if (!m.title || skip.test(m.title) || content.length < 5) return []
    return [{ page, title: m.title, url, content }]
  })
}

/** Category names and links from the site's navigation. */
export function parseCategories(html: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of html.matchAll(/href=['"]([^'"]*\/category\/[^'"]*)['"][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = decode(m[1]), label = oneLine(plain(m[2]))
    if (!label || /^(attacks|abilities|trainers|energy)$/i.test(label)) continue
    if (!out.has(label)) out.set(label, url.startsWith('http') ? url : `${BASE}${url}`)
  }
  return out
}

function queryParts(query: string): { phrases: string[]; words: string[] } {
  const phrases = [...query.matchAll(/"([^"]+)"/g)].map(m => oneLine(m[1]).toLowerCase()).filter(Boolean)
  const rest = query.replace(/"[^"]+"/g, ' ')
  return { phrases, words: rest.toLowerCase().split(/\s+/).filter(Boolean) }
}
/** Whether every quoted phrase and word is in the text. */
export function matchesQuery(text: string, query: string): boolean {
  const { phrases, words } = queryParts(query), hay = text.toLowerCase()
  return phrases.every(p => hay.includes(p)) && words.every(w => hay.includes(w))
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': 'tcg-server compendium tool' } })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`)
  const bytes = new Uint8Array(await res.arrayBuffer()), type = res.headers.get('content-type') ?? ''
  const head = new TextDecoder('windows-1252').decode(bytes.slice(0, 4096))
  let charset = (/charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8').toLowerCase()
  if (charset === 'iso-8859-1') charset = 'windows-1252'
  try { return new TextDecoder(charset).decode(bytes) } catch { return new TextDecoder('utf-8').decode(bytes) }
}

interface CacheOptions { refresh: boolean; ttl: number }
async function cached(name: string, url: string, { refresh, ttl }: CacheOptions): Promise<string> {
  mkdirSync(CACHE, { recursive: true })
  const file = join(CACHE, name)
  if (!refresh && existsSync(file) && Date.now() - statSync(file).mtimeMs < ttl) {
    try { return readFileSync(file, 'utf8') } catch { /* fetch it again */ }
  }
  const text = await fetchText(url), temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  writeFileSync(temp, text); renameSync(temp, file)
  return text
}
const hash = (url: string) => createHash('sha1').update(url).digest('hex').slice(0, 16)
const modernPage = (url: string, refresh: boolean, ttl = HOUR) => cached(`modern-${hash(url)}.html`, url, { refresh, ttl })

interface Options { refresh: boolean; full: boolean; modern: boolean; legacy: boolean; limit: number; page: number; words: string[] }
function options(argv: string[]): Options {
  const o: Options = { refresh: false, full: false, modern: true, legacy: true, limit: 10, page: 1, words: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--refresh') o.refresh = true
    else if (a === '--full') o.full = true
    else if (a === '--modern') o.legacy = false
    else if (a === '--legacy') o.modern = false
    else if (a === '--limit') o.limit = Math.max(1, Number(argv[++i]) || 10)
    else if (a === '--page') o.page = Math.max(1, Number(argv[++i]) || 1)
    else o.words.push(a)
  }
  return o
}

function excerpt(text: string, query: string, full: boolean, width = 900): string {
  if (full || text.length <= width) return text
  const hay = text.toLowerCase(), first = queryParts(query).words.concat(queryParts(query).phrases).map(q => hay.indexOf(q)).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0
  const from = Math.max(0, first - Math.floor(width / 3)), to = Math.min(text.length, from + width)
  return `${from ? '...' : ''}${text.slice(from, to).trim()}${to < text.length ? '...' : ''}`
}

function printRuling(r: Ruling, full: boolean): void {
  console.log(`\n[Modern] ${r.categories.join(' / ') || 'Ruling'}${r.cards.length ? `  [${r.cards.join(', ')}]` : ''}`)
  for (const { q, a } of r.pairs) { console.log(`Q: ${q}`); console.log(`A: ${excerpt(a, '', full, 2000)}`) }
  if (!r.pairs.length) console.log(excerpt(r.text, '', full, 2000))
  if (r.source) console.log(`Source: ${r.source}`)
  console.log(r.url)
}

async function modernSearch(o: Options, query: string): Promise<Ruling[]> {
  const out: Ruling[] = []
  for (let page = 1; page <= 5 && out.length < o.limit; page++) {
    const url = new URL(`${BASE}/`); url.searchParams.set('s', query)
    const address = page === 1 ? url.toString() : `${BASE}/page/${page}/?s=${encodeURIComponent(query)}`
    const html = await modernPage(address, o.refresh)
    const got = parseModernArticles(html, address)
    out.push(...got); if (got.length < 10) break
  }
  return out.slice(0, o.limit)
}

async function search(o: Options): Promise<void> {
  const query = o.words.join(' ').trim()
  if (!query) { console.error('Say what to search for.'); process.exitCode = 1; return }
  let shown = 0
  if (o.modern) {
    const found = await modernSearch(o, query)
    if (found.length) console.log(`Modern Compendium: ${found.length} result${found.length === 1 ? '' : 's'} for "${query}"`)
    for (const r of found) { printRuling(r, o.full); shown++ }
  }
  if (o.legacy) {
    const files = Object.keys(LEGACY)
    const pages = await Promise.all(files.map(async file => ({ file, html: await cached(`legacy-${file}`, `${BASE}/${file}`, { refresh: o.refresh, ttl: WEEK }) })))
    const all = pages.flatMap(({ file, html }) => parseLegacySections(html, file))
    const phrase = queryParts(query).phrases[0] ?? oneLine(query).toLowerCase()
    const found = all.filter(s => matchesQuery(`${s.title}\n${s.content}`, query)).map(s => {
      const title = s.title.toLowerCase(), content = s.content.toLowerCase()
      const score = (title.includes(phrase) ? 100 : 0) + queryParts(query).words.filter(w => title.includes(w)).length * 10 + (content.includes(phrase) ? 20 : 0)
      return { s, score }
    }).sort((a, b) => b.score - a.score).slice(0, o.limit).map(x => x.s)
    if (found.length) console.log(`\nLegacy Compendium: ${found.length} result${found.length === 1 ? '' : 's'} for "${query}"`)
    for (const s of found) {
      console.log(`\n[${LEGACY[s.page] ?? s.page}] ${s.title}`)
      console.log(excerpt(s.content, query, o.full))
      console.log(`${BASE}/${s.page}`)
      shown++
    }
  }
  if (!shown) console.log(`No rulings found for "${query}".`)
}

async function category(o: Options): Promise<void> {
  const query = oneLine(o.words.join(' ')).toLowerCase()
  if (!query) { console.error('Say which category.'); process.exitCode = 1; return }
  const home = await cached('home.html', `${BASE}/`, { refresh: o.refresh, ttl: WEEK }), cats = parseCategories(home)
  const slug = (url: string) => url.replace(/\/$/, '').split('/').at(-1)?.toLowerCase() ?? ''
  const exact = [...cats].filter(([label, url]) => label.toLowerCase() === query || slug(url) === query.replace(/\s+/g, '-'))
  const found = exact.length ? exact : [...cats].filter(([label, url]) => label.toLowerCase().includes(query) || slug(url).includes(query.replace(/\s+/g, '-')))
  if (!found.length) { console.error(`No category matches "${o.words.join(' ')}".`); process.exitCode = 1; return }
  if (found.length > 1 && !exact.length) {
    console.log(`Several categories match "${o.words.join(' ')}":`)
    for (const [label, url] of found.slice(0, 30)) console.log(`  ${label}  (${url})`)
    return
  }
  const [label, base] = exact.length === 1 ? exact[0] : found[0]
  const url = o.page === 1 ? base : `${base.replace(/\/$/, '')}/page/${o.page}/`
  const html = await modernPage(url, o.refresh), got = parseModernArticles(html, url)
  console.log(`${label}: ${got.length} ruling${got.length === 1 ? '' : 's'} on page ${o.page}`)
  for (const r of got.slice(0, o.limit)) printRuling(r, o.full)
}

async function show(o: Options): Promise<void> {
  const raw = o.words.join(' ').trim(); if (!raw) { console.error('Say a URL or ruling number.'); process.exitCode = 1; return }
  const url = /^\d+$/.test(raw) ? `${BASE}/ruling/${raw}/` : /^https?:\/\//.test(raw) ? raw : `${BASE}/${raw.replace(/^\//, '')}`
  const html = await modernPage(url, o.refresh, WEEK), got = parseModernArticles(html, url)
  if (!got.length) { console.log(excerpt(plain(html), '', o.full, 4000)); return }
  for (const r of got) printRuling(r, o.full)
}

function usage(): void {
  console.log(`Usage:
  node tools/compendium.ts search <words...> [--limit N] [--modern|--legacy] [--full] [--refresh]
  node tools/compendium.ts category <name or slug> [--page N] [--limit N] [--full] [--refresh]
  node tools/compendium.ts show <url or ruling id> [--full] [--refresh]
Quoted phrases are searched as a phrase. Pages are cached in data/compendium.
Card text is not in the compendium; check the official card database, TCGdex or a printed card.`)
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  if (!command || command === '--help' || command === '-h' || command === 'help') { usage(); return }
  const o = options(rest)
  if (command === 'search') await search(o)
  else if (command === 'category') await category(o)
  else if (command === 'show') await show(o)
  else { console.error(`Unknown command "${command}".`); usage(); process.exitCode = 1 }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main()
