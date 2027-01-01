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
import { isDeepStrictEqual, promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import type { CompendiumManifest, ManifestDecision, ManifestSource } from './compendiumManifest.ts'

const gzipAsync = promisify(gzip), gunzipAsync = promisify(gunzip)

const BASE = 'https://compendium.pokegym.net'
const ROOT = join(import.meta.dirname, '..')
const CACHE = join(process.env.DATA_DIR ?? join(ROOT, 'data'), 'compendium')
const MANIFEST_FILE = join(ROOT, 'test', 'fixtures', 'compendium', 'manifest.json')
const LEGACY: Record<string, string> = {
  'compendium.html': 'WotC compendium (through 2003)',
  'compendium-ex.html': 'EX compendium',
  'compendium-lvx.html': 'LV.X compendium',
  'compendium-bw.html': 'BW compendium',
}
const LEGACY_ERAS: Record<string, string> = {
  wotc: 'compendium.html',
  ex: 'compendium-ex.html',
  lvx: 'compendium-lvx.html',
  bw: 'compendium-bw.html',
}
const WEEK = 7 * 24 * 60 * 60 * 1000, HOUR = 60 * 60 * 1000

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', raquo: '>', laquo: '<', hellip: '...', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', copy: '©', reg: '®', trade: '™', times: '×', bull: '•', shy: '' }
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

// ---------------------------------------------------------------------------
// Inventory parsing, reconciliation and refresh support
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
}
const normalizeSpace = (text: string): string => text.replace(/\s+/g, ' ').trim()
/** Normalized decision passage used for change detection. */
export const normalizePassage = (text: string): string => text
  .replace(/\r\n?/g, '\n')
  .replace(/[ \t\f\v]+/g, ' ')
  .replace(/ *\n */g, '\n')
  .replace(/\n{2,}/g, '\n')
  .trim()
/** Digest of a normalized source passage. */
export const passageDigest = (text: string): string => `sha256:${createHash('sha256').update(normalizePassage(text)).digest('hex')}`
function shortSummary(text: string, max = 240): string {
  const s = normalizeSpace(text)
  return s.length <= max ? s : `${s.slice(0, max - 3).trimEnd()}...`
}
function parseDateFromSource(source: string | null): string | null {
  if (!source) return null
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(source)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(source)
  if (m) {
    const month = MONTHS[m[1].toLowerCase()]
    if (month) return `${m[3]}-${String(month).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`
  }
  m = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/.exec(source)
  if (m) {
    let year = Number(m[3]); if (year < 100) year += year >= 50 ? 1900 : 2000
    return `${year}-${String(Number(m[1])).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`
  }
  return null
}

function innerMain(html: string): string {
  const main = /<main\b[^>]*id=["']content["'][^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1]
  return main ?? html
}
function detailContent(html: string): string | null {
  const main = /<main\b[^>]*id=["']content["'][^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1]
  if (main !== undefined) return main
  const articles = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map(m => m[1])
  return articles.length ? articles.join('\n') : null
}

export interface ModernEntry {
  id: string
  url: string
  categories: string[]
  pairs: { q: string; a: string }[]
  single: string | null
  source: string
  cards: string[]
}
export interface CategoryEntry {
  id: string
  url: string
  categories: string[]
  appearances: number
}

function rulingIds(html: string, context: string): string[] {
  const ids = new Set<string>()
  const add = (url: string) => {
    const trimmed = url.trim()
    if (!/\/ruling\//i.test(trimmed)) return
    const m = /\/ruling\/(\d+)\/?$/i.exec(trimmed)
    if (!m) throw new Error(`Missing ruling ID in ${context}: ${trimmed}`)
    ids.add(m[1])
  }
  for (const m of html.matchAll(/(?:copyToClipboard|shareRuling)\s*\(\s*['"]([^'"]+)['"]/gi)) add(m[1])
  for (const m of html.matchAll(/href\s*=\s*["']([^"']*\/ruling\/[^"']*)["']/gi)) add(m[1])
  for (const m of html.matchAll(/\bid\s*=\s*["']post-(\d+)["']/gi)) ids.add(m[1])
  return [...ids]
}

function rulingFields(html: string, context: string): Omit<ModernEntry, 'id' | 'url'> {
  const dtCount = (html.match(/<dt\b/gi) ?? []).length
  const pairs = [...html.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)]
    .map(m => ({ q: oneLine(plain(m[1])), a: oneLine(plain(m[2])) }))
    .filter(p => p.q || p.a)
  if (dtCount !== pairs.length) throw new Error(`Malformed question/answer markup in ${context}`)
  const singleMatch = /<dl\b[^>]*class=["'][^"']*single-entry[^"']*["'][^>]*>([\s\S]*?)<\/dl>/i.exec(html)
  let single: string | null = null
  if (singleMatch) {
    const dds = [...singleMatch[1].matchAll(/<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)].map(m => oneLine(plain(m[1]))).filter(Boolean)
    if (!dds.length) throw new Error(`Single-entry ruling has no text in ${context}`)
    single = dds.join(' ')
  }
  if (pairs.length && single) throw new Error(`Ruling has both question/answer pairs and a single entry in ${context}`)
  if (!pairs.length && !single) throw new Error(`Missing ruling text in ${context}`)
  const categoryMatch = /<div\b[^>]*class=["'][^"']*ruling-categories[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html)
  const categories = categoryMatch
    ? [...new Set([...categoryMatch[1].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map(m => oneLine(plain(m[1]))).filter(Boolean))]
    : []
  const sourceHtml = /<div\b[^>]*id=["']source["'][^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1]
  const source = sourceHtml === undefined ? '' : oneLine(plain(sourceHtml)).replace(/^Source:\s*/i, '')
  if (!source) throw new Error(`Missing source in ${context}`)
  const cards = [...new Set([...html.matchAll(/<img\b[^>]*(?:alt|title)=["']([^"']+)["']/gi)]
    .map(m => m[1])
    .filter(code => /^[A-Za-z0-9-]+(?:_[A-Za-z0-9-]+|\.png)$/i.test(code)))]
  return { categories, pairs, single, source, cards }
}

/** Parse the all-rulings-by-date listing into one entry per post ID. */
export function parseModernListing(html: string): ModernEntry[] {
  const scope = innerMain(html)
  for (const m of scope.matchAll(/<div\b[^>]*class=["'][^"']*\bruling-(?!categories\b)([^"'\s]*)/gi)) {
    if (!/^\d+$/.test(m[1])) throw new Error(`Missing ruling ID in listing block: class ruling-${m[1]}`)
  }
  const starts = [...scope.matchAll(/<div\b[^>]*class=["'][^"']*\bruling-(\d+)\b[^"']*["'][^>]*>/gi)]
    .map(m => ({ id: m[1], start: m.index + m[0].length }))
  const out: ModernEntry[] = []
  const byId = new Map<string, number>()
  for (let i = 0; i < starts.length; i++) {
    const { id, start } = starts[i]
    const nextStart = starts[i + 1]?.start ?? scope.length
    const rawTail = scope.slice(start, nextStart)
    const footer = rawTail.search(/<\/footer>/i)
    let end = nextStart
    if (footer >= 0) end = start + footer + '</footer>'.length
    else {
      const nextEntry = rawTail.search(/<div\b[^>]*class=["'][^"']*entry-summary/i)
      if (nextEntry >= 0) end = start + nextEntry
    }
    const block = scope.slice(start, Math.max(start, end))
    const context = `modern listing ruling ${id}`
    const fields = rulingFields(block, context)
    const ids = rulingIds(block, context)
    for (const got of ids) if (got !== id) throw new Error(`Conflicting record IDs in ${context}: ${ids.join(', ')}`)
    if (ids.length !== 1) throw new Error(`Missing ruling ID in ${context}`)
    const entry: ModernEntry = { id, url: `${BASE}/ruling/${id}/`, ...fields }
    const previous = byId.get(id)
    if (previous === undefined) { byId.set(id, out.length); out.push(entry) }
    else {
      const existing = out[previous]
      const same = JSON.stringify(existing.pairs) === JSON.stringify(entry.pairs) && existing.single === entry.single && normalizeSpace(existing.source) === normalizeSpace(entry.source)
      if (!same) throw new Error(`Conflicting copies for modern ruling ${id} in listing`)
      existing.categories = [...new Set([...existing.categories, ...entry.categories])]
    }
  }
  return out
}

/** Parse the by-category listing, collapsing repeated posts and retaining every category. */
export function parseByCategory(html: string): CategoryEntry[] {
  const scope = innerMain(html)
  for (const m of scope.matchAll(/<div\b[^>]*class=["'][^"']*\bruling-(?!categories\b)([^"'\s]*)/gi)) {
    if (!/^\d+$/.test(m[1])) throw new Error(`Missing ruling ID in category block: class ruling-${m[1]}`)
  }
  const token = /<h3\b[^>]*>([\s\S]*?)<\/h3>|<h4\b[^>]*>([\s\S]*?)<\/h4>|<section\b[^>]*class=["'][^"']*\bruling\b[^"']*["'][^>]*>|<div\b[^>]*class=["'][^"']*\bruling-(\d+)\b[^"']*["'][^>]*>/gi
  const entries = new Map<string, CategoryEntry>()
  let h3 = '', h4 = '', sections = 0, ruled = 0
  for (const m of scope.matchAll(token)) {
    if (m[1] !== undefined) h3 = oneLine(plain(m[1]))
    else if (m[2] !== undefined) h4 = oneLine(plain(m[2]))
    else if (m[3] !== undefined) {
      ruled++
      const id = m[3]
      const existing = entries.get(id)
      if (existing) existing.appearances++
      else entries.set(id, { id, url: `${BASE}/ruling/${id}/`, categories: [], appearances: 1 })
      const entry = entries.get(id)!
      for (const label of [h3, h4]) if (label && !entry.categories.includes(label)) entry.categories.push(label)
    } else sections++
  }
  if (sections > ruled) throw new Error(`Category listing has ${sections} ruling sections but only ${ruled} ruling IDs`)
  return [...entries.values()]
}

/** Parse a WordPress ruling sitemap into unique numeric ruling IDs. */
export function parseSitemap(xml: string): string[] {
  const ids = new Set<string>()
  for (const m of xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)) {
    const loc = decode(m[1].trim())
    if (loc === `${BASE}/ruling/` || loc === `${BASE}/ruling`) continue
    const id = /\/ruling\/(\d+)\/?$/.exec(loc)?.[1]
    if (!id) throw new Error(`Missing ruling ID in sitemap: ${loc}`)
    ids.add(id)
  }
  return [...ids].sort((a, b) => Number(a) - Number(b))
}

/** Verify that the date listing, category listing and sitemap describe the same set of posts. */
export function reconcileModernIds(byDate: string[], byCategory: string[], sitemap: string[]): void {
  const sets: [string, Set<string>][] = [['by-date', new Set(byDate)], ['by-category', new Set(byCategory)], ['sitemap', new Set(sitemap)]]
  for (const [name, set] of sets) if (!set.size) throw new Error(`Empty modern inventory in ${name} listing`)
  const reference = sets[0][1]
  for (const [name, set] of sets.slice(1)) {
    const missing = [...reference].filter(id => !set.has(id))
    const extra = [...set].filter(id => !reference.has(id))
    if (missing.length || extra.length) {
      throw new Error(`Conflicting modern inventories: ${name} is missing ${missing.length} and has ${extra.length} extra post IDs (${[...missing, ...extra].slice(0, 10).join(', ')})`)
    }
  }
}

/** Parse one modern ruling detail page (main#content, falling back to <article>). */
export function parseModernDetail(html: string, requestedId?: string): ModernEntry {
  const content = detailContent(html)
  if (content === null) throw new Error('Modern detail page has no main content')
  const ids = rulingIds(content, `detail page ${requestedId ?? ''}`.trim())
  for (const m of html.matchAll(/\bid\s*=\s*["']post-(\d+)["']/gi)) if (!ids.includes(m[1])) ids.push(m[1])
  if (!ids.length) throw new Error(`Missing ruling ID in detail page ${requestedId ?? ''}`.trim())
  const unique = new Set(ids)
  if (unique.size > 1) throw new Error(`Conflicting ruling IDs in detail page ${requestedId ?? ''}: ${[...unique].join(', ')}`)
  const id = [...unique][0]
  if (requestedId && id !== requestedId) throw new Error(`Detail page ID disagreement: requested ${requestedId}, page says ${id}`)
  const fields = rulingFields(content, `detail page ${id}`)
  return { id, url: `${BASE}/ruling/${id}/`, ...fields }
}

/** Fail when a detail page disagrees with the listing record for the same post. */
export function verifyDetailAgainstListing(listing: ModernEntry, detail: ModernEntry): void {
  const problem = (what: string) => { throw new Error(`Conflicting copies for modern ruling ${listing.id}: ${what}`) }
  if (listing.id !== detail.id) problem(`listing id ${listing.id} vs detail id ${detail.id}`)
  if (listing.url !== detail.url) problem(`listing URL ${listing.url} vs detail URL ${detail.url}`)
  if (normalizeSpace(listing.source) !== normalizeSpace(detail.source)) problem(`source ${JSON.stringify(listing.source)} vs ${JSON.stringify(detail.source)}`)
  const a = new Set(listing.categories), b = new Set(detail.categories)
  if (a.size !== b.size || [...a].some(x => !b.has(x))) problem(`categories ${JSON.stringify(listing.categories)} vs ${JSON.stringify(detail.categories)}`)
  if (listing.pairs.length !== detail.pairs.length) problem(`question count ${listing.pairs.length} vs ${detail.pairs.length}`)
  for (let i = 0; i < listing.pairs.length; i++) {
    if (oneLine(listing.pairs[i].q) !== oneLine(detail.pairs[i].q)) problem(`question ${i + 1} differs`)
    if (oneLine(listing.pairs[i].a) !== oneLine(detail.pairs[i].a)) problem(`answer ${i + 1} differs`)
  }
  if ((listing.single === null) !== (detail.single === null)) problem('single-entry vs question/answer mismatch')
  if (listing.single !== null && oneLine(listing.single) !== oneLine(detail.single ?? '')) problem('single-entry text differs')
}

/** Verify the by-category collapsed categories agree with the date listing/detail record. */
export function verifyCategoryAgainstListing(listing: ModernEntry, category: CategoryEntry): void {
  const a = new Set(listing.categories), b = new Set(category.categories)
  if (a.size !== b.size || [...a].some(x => !b.has(x))) {
    throw new Error(`Conflicting copies for modern ruling ${listing.id}: listing categories ${JSON.stringify(listing.categories)} vs by-category ${JSON.stringify(category.categories)}`)
  }
}


// ---------------------------------------------------------------------------
// Legacy compendium extraction and auditing
// ---------------------------------------------------------------------------

export interface LegacySkip { reason: string; detail: string }
export interface DecisionDraft {
  era: string
  parent: string
  url: string
  source: string | null
  date: string | null
  categories: string[]
  printings: string[]
  summary: string
  digest: string
  kind?: 'qa' | 'note'
}
export interface CandidateSection {
  era: string
  parent: string
  /** Slug or numeric anchor before collision suffixes are applied. */
  base: string
  anchor: string | null
  decisions: DecisionDraft[]
}
export interface LegacyParseResult {
  era: string
  file: string
  url: string
  posts: number
  sections: CandidateSection[]
  decisions: DecisionDraft[]
  skips: LegacySkip[]
}

function legacyLines(html: string): string[] {
  let x = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<button\b[\s\S]*?<\/button>/gi, ' ')
    .replace(/<span\b[^>]*class=["'][^"']*copiedLink[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ')
    .replace(/<mm:[^>]*>/gi, ' ').replace(/<\/mm:[^>]*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\r?\n/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|dt|dd|blockquote|tr|section|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  x = decode(x)
  return x.split('\n').map(line => line.replace(/[ \t\r\f\v]+/g, ' ').trim()).filter(Boolean)
}
function visibleText(html: string): string {
  const stripped = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<button\b[\s\S]*?<\/button>/gi, ' ')
    .replace(/<span\b[^>]*class=["'][^"']*copiedLink[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ')
    .replace(/<mm:[^>]*>/gi, ' ').replace(/<\/mm:[^>]*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  return normalizeSpace(decode(stripped.replace(/<[^>]+>/g, ' ')))
}
const SOURCE_HINT = /(?:WotC|PUI|TPCi|Rules Team|Chat|FAQ|Announcement|Update|Organized Play|Pok[eé]mon|Compendium|Website|Prerelease|World Championships|Item\s+\d|\bpost-Q\d+|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}|\b(?:19|20)\d{2}\b)/i
const CROSS_REF = /^(?:\*+\s*)?see\s*also\b/i
const Q_START = /^Q\d*\s*[.:]\s*/i
const A_START = /^A\d*\s*[.:]\s*/i
const STAR_START = /^\*/

function splitLegacySource(text: string): { text: string; source: string | null; date: string | null } {
  const t = normalizeSpace(text)
  const m = /\(([^()]*)\)\s*[.!]?$/.exec(t)
  if (m && SOURCE_HINT.test(m[1])) {
    const source = normalizeSpace(m[1])
    return { text: t.slice(0, m.index).trim(), source, date: parseDateFromSource(source) }
  }
  return { text: t, source: null, date: null }
}

interface RawLegacyDecision {
  kind: 'qa' | 'note'
  summary: string
  passage: string
  source: string | null
  date: string | null
  skip?: string
}
function legacyDecisionsFromBlock(html: string): RawLegacyDecision[] {
  const rawLines: string[] = []
  for (const line of legacyLines(html)) {
    // Split markers that share a line with surrounding text in compact markup.
    for (const part of line.replace(/\s+(?=(?:Q\d*|A\d*)\s*[.:]\s)/g, '\n').split('\n')) {
      const trimmed = part.trim()
      if (trimmed) rawLines.push(trimmed)
    }
  }
  const groups: { kind: 'qa' | 'note'; lines: string[] }[] = []
  let current: { kind: 'qa' | 'note'; lines: string[] } | null = null
  for (const line of rawLines) {
    const kind: 'qa' | 'note' | null = Q_START.test(line) ? 'qa' : STAR_START.test(line) ? 'note' : null
    if (kind || !current) {
      current = { kind: kind ?? 'note', lines: [line] }
      groups.push(current)
    } else current.lines.push(line)
  }
  const out: RawLegacyDecision[] = []
  for (const group of groups) {
    const first = group.lines[0]
    const isQa = group.kind === 'qa' || group.lines.slice(1).some(l => A_START.test(l))
    if (isQa) {
      let questionFirst = first
      if (Q_START.test(questionFirst)) questionFirst = questionFirst.replace(Q_START, '')
      else questionFirst = questionFirst.replace(/^(?:\.\s*|\/\/\s*)/, '')
      const rest = group.lines.slice(1)
      const answerAt = rest.findIndex(l => A_START.test(l))
      const qLines = answerAt >= 0 ? [questionFirst, ...rest.slice(0, answerAt)] : [questionFirst]
      const aLines = authorizeAnswerLines(answerAt >= 0 ? rest.slice(answerAt) : rest)
      let question = normalizeSpace(qLines.join(' '))
      let answer = normalizeSpace(aLines.join(' '))
      let source: string | null = null
      let date: string | null = null
      if (answer) {
        const stripped = splitLegacySource(answer)
        answer = stripped.text; source = stripped.source; date = stripped.date
      }
      if (!source && question) {
        const stripped = splitLegacySource(question)
        question = stripped.text; source = stripped.source; date = stripped.date
      }
      if (!question && !answer) continue
      const passage = answer ? `${normalizePassage(question)}\n${normalizePassage(answer)}` : normalizePassage(question)
      out.push({ kind: 'qa', summary: shortSummary(question || answer), passage, source, date })
    } else {
      let text = normalizeSpace(group.lines.join(' '))
      if (CROSS_REF.test(text.replace(/^\*+\s*/, ''))) {
        out.push({ kind: 'note', summary: shortSummary(text), passage: normalizePassage(text), source: null, date: null, skip: 'cross-reference note' })
        continue
      }
      text = text.replace(/^\*+\s*/, '')
      const stripped = splitLegacySource(text)
      text = stripped.text
      if (!text) continue
      out.push({ kind: 'note', summary: shortSummary(text), passage: normalizePassage(text), source: stripped.source, date: stripped.date })
    }
  }
  return out
}
function authorizeAnswerLines(lines: string[]): string[] {
  return lines.map(l => l.replace(A_START, ''))
}

export function sectionSlug(title: string): string {
  const cleaned = title
    .replace(/\[see also[^\]]*\]/gi, ' ')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  const slug = cleaned.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'section'
}
function headingKey(title: string): string {
  return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function skipSample(text: string, width = 120): string {
  return shortSummary(text, width)
}
function pushDecision(out: DecisionDraft[], raw: RawLegacyDecision, era: string, parent: string, url: string, skips: LegacySkip[]): void {
  if (raw.skip) {
    skips.push({ reason: raw.skip, detail: skipSample(raw.summary) })
    return
  }
  out.push({
    era, parent, url, source: raw.source, date: raw.date,
    categories: [], printings: [], summary: raw.summary,
    digest: passageDigest(raw.passage), kind: raw.kind,
  })
}

// --- WotC -----------------------------------------------------------------
function parseLegacyWotc(html: string, file: string): LegacyParseResult {
  const url = `${BASE}/${file}`
  const skips: LegacySkip[] = []
  const clean = html.replace(/\r/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
  let work = clean
  const sectionHeaderRe = /<A\s+NAME=["'][^"']+["']\s*>\s*<\/A>[\s\S]*?<\/B>/gi
  work = work.replace(sectionHeaderRe, m => {
    skips.push({ reason: 'section heading/navigation', detail: skipSample(visibleText(m)) })
    return ' '.repeat(m.length)
  })
  const navBarRe = /<P\b[^>]*>\s*<FONT\b[^>]*>\s*<B>\s*\[\s*<\/B>[\s\S]*?<B>\s*\]/gi
  work = work.replace(navBarRe, m => {
    skips.push({ reason: 'navigation bar', detail: skipSample(visibleText(m.replace(/<B>\s*\]/i, ''))) })
    return ' '.repeat(m.length)
  })
  const headings: { start: number; end: number; title: string }[] = []
  for (const m of work.matchAll(/==/g)) {
    const start = m.index
    const close = work.indexOf('</B>', start)
    if (close < 0 || close - start > 400) throw new Error(`Malformed WotC heading near offset ${start}`)
    let end = close + 4
    // Consume heading continuation tags such as [See Also: Errata] or split set labels.
    for (let guard = 0; guard < 10; guard++) {
      const foot = work.slice(end, Math.min(work.length, end + 700))
      const stopAt = foot.search(/<BR\b|<\/P\b/i)
      const span = stopAt >= 0 ? foot.slice(0, stopAt) : foot
      const tagAt = span.search(/<B\b|<A\b/i)
      if (tagAt >= 0 && visibleText(span.slice(0, tagAt)) === '') {
        const nextClose = work.indexOf('</B>', end + tagAt)
        if (nextClose > end && nextClose - start < 1000) { end = nextClose + 4; continue }
      }
      break
    }
    const tail = work.slice(end, Math.min(work.length, end + 60))
    const tailStop = tail.search(/<BR\b|<\/P\b|<P\b/i)
    const tailSpan = tailStop >= 0 ? tail.slice(0, tailStop) : tail
    const tailVisible = visibleText(tailSpan)
    if (tailVisible && /^[)\].,;:\s]+$/.test(tailVisible)) end += tailSpan.length
    const title = normalizeSpace(decode(work.slice(start + 2, end).replace(/<[^>]+>/g, ' '))).replace(/\[See Also:\s*Errata\s*\]/i, '[See Also: Errata ]')
    if (!title) throw new Error(`Malformed empty WotC heading near offset ${start}`)
    headings.push({ start, end, title })
  }
  if (!headings.length) throw new Error('No WotC headings found')
  // Front matter before the first heading is audited as introduction/navigation.
  const preamble = work.slice(0, headings[0].start)
  if (visibleText(preamble)) {
    if (!/<title\b/i.test(html)) throw new Error(`Unclassified WotC front matter: ${skipSample(visibleText(preamble), 160)}`)
    skips.push({ reason: 'front matter/introduction/navigation', detail: skipSample(visibleText(preamble)) })
  }
  // Back matter after the last heading starts at the footer rule.
  const last = headings.at(-1)!
  const afterLast = work.slice(last.end)
  const hrAt = afterLast.search(/<HR\b/i)
  const footerStart = hrAt >= 0 ? last.end + hrAt : work.length
  if (hrAt >= 0) {
    const footer = work.slice(footerStart)
    if (visibleText(footer)) {
      if (!/(?:Last Updated|Team Compendium|Proudly Hosted|pkcompendium|Click HERE|email-protected|Rules Compendium)/i.test(visibleText(footer))) {
        throw new Error(`Unclassified WotC footer: ${skipSample(visibleText(footer), 160)}`)
      }
      skips.push({ reason: 'footer/back matter', detail: skipSample(visibleText(footer)) })
    }
  }
  const sections: CandidateSection[] = []
  const all: DecisionDraft[] = []
  for (let i = 0; i < headings.length; i++) {
    const h = headings[i]
    const contentEnd = i + 1 < headings.length ? headings[i + 1].start : footerStart
    const content = work.slice(h.end, contentEnd)
    const raw = legacyDecisionsFromBlock(content)
    const decisions: DecisionDraft[] = []
    for (const d of raw) pushDecision(decisions, d, 'wotc', h.title, url, skips)
    if (!decisions.length && raw.length === 0 && visibleText(content)) {
      throw new Error(`Unclassified WotC section content in ${h.title}: ${skipSample(visibleText(content), 160)}`)
    }
    if (decisions.length || raw.length > 0) {
      sections.push({ era: 'wotc', parent: h.title, base: sectionSlug(h.title), anchor: null, decisions })
      all.push(...decisions)
    }
  }
  return { era: 'wotc', file, url, posts: headings.length, sections, decisions: all, skips }
}

// --- EX / LVX / BW --------------------------------------------------------
const ALLOWED_H1: Record<string, Set<string>> = {
  ex: new Set(),
  lvx: new Set(['introduction', 'team', 'rulings', 'alphabetical index']),
  bw: new Set(['introduction', 'rulings', 'alphabetical index']),
}
const ALLOWED_H2: Record<string, Set<string>> = {
  ex: new Set(['team compendium ex', 'errata', 'pokemon powers', 'pokemon attacks', 'pokemon items', 'trainers', 'energy cards', 'general gameplay', 'two on two gameplay', 'team gameplay']),
  lvx: new Set(['errata', 'meta-rulings', 'pokemon attacks', 'pokemon items', 'pokemon powers', 'trainer, supporter and stadium cards', 'energy cards', 'general gameplay', 'two on two gameplay', 'team gameplay']),
  bw: new Set(['errata', 'meta-rulings', 'attacks', 'abilities', 'trainers', 'energy', 'gameplay', 'team battle']),
}
const FOOTER_HINT = /\b(?:For MORE information|Expert Rules FAQ|Click HERE|Compiled by|Last Updated|Proudly Hosted|Rules Compendium|Team Compendium)\b/i

function cleanHeadingTitle(raw: string, level: number, era: string): string {
  let x = raw
    .replace(/<button\b[\s\S]*?<\/button>/gi, ' ')
    .replace(/<span\b[^>]*class=["'][^"']*copiedLink[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ')
  x = normalizeSpace(decode(x.replace(/<[^>]+>/g, ' ')))
  if (level === 3 && era !== 'wotc') x = x.replace(/^==\s*/, '')
  return normalizeSpace(x)
}

function stripSectionChrome(region: string, skips: LegacySkip[]): string {
  let rest = region.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, raw => {
    const text = visibleText(raw)
    if (/class=["'][^"']*\banav\b/i.test(raw) || /^\[\s*Top\s*\|/i.test(text)) {
      skips.push({ reason: 'navigation', detail: skipSample(text) })
      return ' '
    }
    if (/class=["'][^"']*(?:cdesc|settop)\b/i.test(raw) || /\bclass=["']cdesc["']/i.test(raw)) {
      skips.push({ reason: 'section description/navigation', detail: skipSample(text) })
      return ' '
    }
    if (/^\[?\s*Team Gameplay,/i.test(text)) {
      skips.push({ reason: 'section status note (no rulings)', detail: skipSample(text) })
      return ' '
    }
    if (FOOTER_HINT.test(text)) {
      skips.push({ reason: 'footer/navigation', detail: skipSample(text) })
      return ' '
    }
    return raw
  })
  rest = rest.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, raw => {
    const text = visibleText(raw)
    if (/\bclass=["'][^"']*\bcatlinks\b/i.test(raw)) {
      skips.push({ reason: 'category navigation table', detail: skipSample(text) })
      return ' '
    }
    if (/^\[\s*Top\s*\|/i.test(text) || FOOTER_HINT.test(text)) {
      skips.push({ reason: 'navigation/footer table', detail: skipSample(text) })
      return ' '
    }
    return raw
  })
  return rest
}

function parseLegacyHeadingPage(html: string, era: 'ex' | 'lvx' | 'bw', file: string): LegacyParseResult {
  const url = `${BASE}/${file}`
  const skips: LegacySkip[] = []
  const hasTitle = /<title\b/i.test(html)
  let work = html.replace(/\r/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  const headMatch = /<head\b[\s\S]*?<\/head>/i.exec(work)
  if (headMatch) {
    skips.push({ reason: 'document head/metadata', detail: skipSample(visibleText(headMatch[0])) })
    work = work.replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
  }
  const headings = [...work.matchAll(/<h([123])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(m => ({
    level: Number(m[1]) as 1 | 2 | 3,
    start: m.index,
    end: m.index + m[0].length,
    title: cleanHeadingTitle(m[2], Number(m[1]), era),
    anchor: null as string | null,
  }))
  if (!headings.length) throw new Error(`No legacy headings found in ${era}`)
  for (const h of headings) {
    const key = headingKey(h.title)
    if (h.level === 1 && !ALLOWED_H1[era].has(key)) throw new Error(`Unclassified heading (h1) in ${era}: ${h.title}`)
    if (h.level === 2 && !ALLOWED_H2[era].has(key)) throw new Error(`Unclassified heading (h2) in ${era}: ${h.title}`)
  }
  const sections: CandidateSection[] = []
  const activeByHeading: { heading: typeof headings[number]; section: CandidateSection }[] = []
  let prev: typeof headings[number] | null = null
  let prevEnd = 0
  const ensureActive = () => {
    const found = activeByHeading.find(a => a.heading === prev)
    if (!found) throw new Error(`Internal legacy section state error in ${era}`)
    return found.section
  }
  const classifyRegion = (region: string, next: typeof headings[number] | null) => {
    if (!prev) {
      const text = visibleText(region)
      if (text) {
        if (!hasTitle) throw new Error(`Unclassified content before the first heading in ${era}: ${skipSample(text, 160)}`)
        skips.push({ reason: 'front matter/introduction/navigation', detail: skipSample(text) })
      }
      return
    }
    if (prev.level === 1) {
      const title = headingKey(prev.title)
      const reason = title === 'introduction' ? 'front matter/introduction'
        : title === 'team' ? 'front matter/credits'
          : title === 'rulings' ? 'section overview/navigation'
            : 'index/navigation'
      const text = visibleText(region)
      if (text) skips.push({ reason, detail: skipSample(text) })
      return
    }
    if (prev.level === 2) {
      const key = headingKey(prev.title)
      if (era === 'ex' && key === 'team compendium ex') {
        const text = visibleText(region)
        if (text) skips.push({ reason: 'front matter/credits', detail: skipSample(text) })
        return
      }
      const rest = stripSectionChrome(region, skips)
      const text = visibleText(rest)
      if (text) {
        if (FOOTER_HINT.test(text) || /^\[\s*Team Gameplay,/i.test(text) || /^[-=_\s]+$/.test(text)) {
          skips.push({ reason: 'footer/navigation', detail: skipSample(text) })
          return
        }
        throw new Error(`Unclassified content under ${era} section "${prev.title}": ${skipSample(text, 160)}`)
      }
      return
    }
    // prev is a decision heading (h3)
    const section = ensureActive()
    if (era === 'ex') {
      const blocks = [...region.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/gi)]
      for (const m of blocks) {
        const raw = m[0]
        if (/class=["'][^"']*\banav\b/i.test(raw)) {
          skips.push({ reason: 'navigation', detail: skipSample(visibleText(raw)) })
          continue
        }
        const parsed = legacyDecisionsFromBlock(raw)
        for (const d of parsed) pushDecision(section.decisions, d, era, prev.title, url, skips)
      }
      const leftover = region.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, ' ')
      const cleaned = stripSectionChrome(leftover, skips)
      const text = visibleText(cleaned)
      if (text) {
        if (/^[-=_\s]+$/.test(text)) skips.push({ reason: 'footer/navigation', detail: skipSample(text) })
        else throw new Error(`Unclassified content in ${era} section "${prev.title}": ${skipSample(text, 160)}`)
      }
      return
    }
    const blocks = [...region.matchAll(/<blockquote\b[^>]*class=["']?QA[\s\S]*?<\/blockquote>/gi)]
    for (const m of blocks) {
      const parsed = legacyDecisionsFromBlock(m[0])
      for (const d of parsed) pushDecision(section.decisions, d, era, prev.title, url, skips)
    }
    const leftover = region.replace(/<blockquote\b[^>]*class=["']?QA[\s\S]*?<\/blockquote>/gi, ' ')
    const cleaned = stripSectionChrome(leftover, skips)
    const text = visibleText(cleaned)
    if (text) {
      if (/^[-=_\s]+$/.test(text)) skips.push({ reason: 'footer/navigation', detail: skipSample(text) })
      else throw new Error(`Unclassified content in ${era} section "${prev.title}": ${skipSample(text, 160)}`)
    }
    if (!blocks.length && visibleText(region)) throw new Error(`Malformed QA block in ${era} section "${prev.title}"`)
  }
  for (const h of headings) {
    const region = work.slice(prevEnd, h.start)
    if (h.level === 3 && (era === 'lvx' || era === 'bw')) {
      const anchors = [...region.matchAll(/<a\b[^>]*\bname\s*=\s*["']?(\d+)["']?[^>]*>/gi)]
      h.anchor = anchors.length ? anchors.at(-1)![1] : null
    }
    classifyRegion(region, h)
    if (h.level === 3) {
      const section: CandidateSection = {
        era,
        parent: h.title,
        base: (era === 'lvx' || era === 'bw') && h.anchor ? h.anchor : sectionSlug(h.title),
        anchor: h.anchor,
        decisions: [],
      }
      sections.push(section)
      activeByHeading.push({ heading: h, section })
    }
    prev = h
    prevEnd = h.end
  }
  classifyRegion(work.slice(prevEnd), null)
  for (const section of sections) {
    if (!section.decisions.length) throw new Error(`Legacy section "${section.parent}" in ${era} has no decisions`)
  }
  const all = sections.flatMap(s => s.decisions)
  return { era, file, url, posts: headings.filter(h => h.level === 3).length, sections, decisions: all, skips }
}

/** Parse the decisions and audited skips of one legacy compendium page. */
export function parseLegacyDecisions(html: string, eraOrFile: string): LegacyParseResult {
  const file = LEGACY_ERAS[eraOrFile] ?? (Object.values(LEGACY_ERAS).includes(eraOrFile) ? eraOrFile : null)
  if (!file) throw new Error(`Unknown legacy compendium "${eraOrFile}"`)
  const era = Object.entries(LEGACY_ERAS).find(([, f]) => f === file)![0] as 'wotc' | 'ex' | 'lvx' | 'bw'
  if (era === 'wotc') return parseLegacyWotc(html, file)
  return parseLegacyHeadingPage(html, era, file)
}


// ---------------------------------------------------------------------------
// Stable key assignment and manifest diffing
// ---------------------------------------------------------------------------

function suffixIndex(suffix: string): number {
  let n = 0
  for (const ch of suffix) n = n * 26 + (ch.charCodeAt(0) - 96)
  return n - 1
}
function suffixForIndex(index: number): string {
  let n = index + 1, out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(97 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}
function splitKey(key: string): { era: string; section: string; suffix: string } | null {
  const parts = key.split('/')
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null
  return { era: parts[0], section: parts[1], suffix: parts[2] }
}
function summarySimilarity(a: string, b: string): number {
  const ta = new Set(normalizeSpace(a).toLowerCase().match(/[a-z0-9]+/g) ?? [])
  const tb = new Set(normalizeSpace(b).toLowerCase().match(/[a-z0-9]+/g) ?? [])
  if (!ta.size || !tb.size) return 0
  let common = 0
  for (const t of ta) if (tb.has(t)) common++
  return common / (ta.size + tb.size - common)
}
function requiredOf(decision: ManifestDecision | undefined): string[] {
  return Array.isArray(decision?.required) && decision.required.length ? [...decision.required] : ['rule']
}

/**
 * Assign durable keys and suffixes. Matches candidate decisions against the
 * baseline within the same parent/section, preserving existing suffixes and
 * reviewed required variants across reordering and edits.
 */
export function assignDecisionKeys(sections: CandidateSection[], baseline: CompendiumManifest | null): ManifestDecision[] {
  interface BaseSection { era: string; parent: string; section: string; decisions: ManifestDecision[] }
  const baseByEraParent = new Map<string, BaseSection[]>()
  const baselinePrefixes = new Map<string, Set<string>>()
  const baseByKey = new Map<string, ManifestDecision>()
  for (const d of baseline?.decisions ?? []) {
    baseByKey.set(d.key, d)
    const parsed = splitKey(d.key)
    if (!parsed) continue
    if (!baselinePrefixes.has(parsed.era)) baselinePrefixes.set(parsed.era, new Set())
    baselinePrefixes.get(parsed.era)!.add(parsed.section)
    const groupKey = `${parsed.era}|${d.parent}`
    let list = baseByEraParent.get(groupKey)
    if (!list) { list = []; baseByEraParent.set(groupKey, list) }
    let section = list.find(s => s.section === parsed.section)
    if (!section) { section = { era: parsed.era, parent: d.parent, section: parsed.section, decisions: [] }; list.push(section) }
    section.decisions.push(d)
  }
  for (const sectionsList of baseByEraParent.values()) {
    for (const section of sectionsList) section.decisions.sort((a, b) => suffixIndex(splitKey(a.key)?.suffix ?? 'a') - suffixIndex(splitKey(b.key)?.suffix ?? 'a'))
  }
  const assignedPrefixes = new Map<string, Set<string>>()
  const outputs: ManifestDecision[] = []
  const emit = (key: string, draft: DecisionDraft, required: string[]) => {
    if (baseByKey.has(key) && outputs.some(o => o.key === key)) throw new Error(`Duplicate decision key ${key}`)
    outputs.push({
      key,
      era: draft.era,
      parent: draft.parent,
      url: draft.url,
      source: draft.source,
      date: draft.date,
      categories: [...draft.categories],
      printings: [...draft.printings],
      summary: draft.summary,
      digest: draft.digest,
      required,
    })
  }
  // Handle candidate sections era by era in document order.
  for (const era of new Set(sections.map(s => s.era))) {
    const eraSections = sections.filter(s => s.era === era)
    const usedPrefixes = new Set(baselinePrefixes.get(era) ?? [])
    const assignedForEra = assignedPrefixes.get(era) ?? new Set<string>()
    assignedPrefixes.set(era, assignedForEra)
    const claimedBaseSections = new Set<BaseSection>()
    for (const candidate of eraSections) {
      const groupKey = `${era}|${candidate.parent}`
      const baseCandidates = (baseByEraParent.get(groupKey) ?? []).filter(s => !claimedBaseSections.has(s))
      let matchedBase: BaseSection | null = null
      if (baseCandidates.length) {
        let best: BaseSection | null = null, bestScore = -1, bestBaseBonus = false
        for (const baseSection of baseCandidates) {
          let score = 0
          const baseDigests = new Map<string, number>()
          for (const d of baseSection.decisions) baseDigests.set(d.digest, (baseDigests.get(d.digest) ?? 0) + 1)
          for (const draft of candidate.decisions) {
            const count = baseDigests.get(draft.digest) ?? 0
            if (count > 0) { score += 10; baseDigests.set(draft.digest, count - 1); continue }
            if (baseSection.decisions.some(d => normalizeSpace(d.summary) === normalizeSpace(draft.summary))) score += 1
          }
          const bonus = baseSection.section === candidate.base
          if (score > bestScore || (score === bestScore && bonus && !bestBaseBonus)) {
            best = baseSection; bestScore = score; bestBaseBonus = bonus
          }
        }
        matchedBase = best
        if (matchedBase) claimedBaseSections.add(matchedBase)
      }
      let sectionPrefix: string
      if (matchedBase) sectionPrefix = matchedBase.section
      else {
        let n = 1
        sectionPrefix = candidate.base
        while (usedPrefixes.has(sectionPrefix) || assignedForEra.has(sectionPrefix)) {
          n++
          sectionPrefix = `${candidate.base}-${n}`
        }
      }
      usedPrefixes.add(sectionPrefix)
      assignedForEra.add(sectionPrefix)
      const baseDecisions = matchedBase ? [...matchedBase.decisions] : []
      const draftKey = new Map<DecisionDraft, string>()
      const draftRequired = new Map<DecisionDraft, string[]>()
      const claimedBase = new Set<ManifestDecision>()
      // 1. digest matches
      for (const draft of candidate.decisions) {
        const found = baseDecisions.find(d => !claimedBase.has(d) && d.digest === draft.digest)
        if (found) { claimedBase.add(found); draftKey.set(draft, splitKey(found.key)!.suffix); draftRequired.set(draft, requiredOf(found)) }
      }
      // 2. identical summary fallback (same text, changed metadata or in-place edit)
      for (const draft of candidate.decisions) {
        if (draftKey.has(draft)) continue
        const found = baseDecisions.find(d => !claimedBase.has(d) && normalizeSpace(d.summary) === normalizeSpace(draft.summary))
        if (found) { claimedBase.add(found); draftKey.set(draft, splitKey(found.key)!.suffix); draftRequired.set(draft, requiredOf(found)) }
      }
      // 3. conservative in-place edit pairing by similar summary within the section.
      const remainingBaseline = baseDecisions.filter(d => !claimedBase.has(d))
      const remainingDrafts = candidate.decisions.filter(d => !draftKey.has(d))
      for (const draft of remainingDrafts) {
        let best: ManifestDecision | null = null, bestSimilarity = 0.49
        for (const base of remainingBaseline) {
          if (claimedBase.has(base)) continue
          const similarity = summarySimilarity(base.summary, draft.summary)
          if (similarity > bestSimilarity) { best = base; bestSimilarity = similarity }
        }
        if (best) { claimedBase.add(best); draftKey.set(draft, splitKey(best.key)!.suffix); draftRequired.set(draft, requiredOf(best)) }
      }
      // Reserve every baseline suffix in this section even when removed.
      const usedSuffixIndexes = new Set<number>()
      for (const base of baseDecisions) usedSuffixIndexes.add(suffixIndex(splitKey(base.key)!.suffix))
      for (const suffix of draftKey.values()) usedSuffixIndexes.add(suffixIndex(suffix))
      for (const draft of candidate.decisions) {
        let suffix = draftKey.get(draft)
        if (!suffix) {
          let index = 0
          while (usedSuffixIndexes.has(index)) index++
          usedSuffixIndexes.add(index)
          suffix = suffixForIndex(index)
          draftKey.set(draft, suffix)
          draftRequired.set(draft, ['rule'])
        }
        const key = `${era}/${sectionPrefix}/${suffix}`
        emit(key, draft, draftRequired.get(draft) ?? ['rule'])
      }
    }
  }
  // Preserve unselected baseline decisions when callers merge partial refreshes.
  if (baseline) {
    for (const d of baseline.decisions) {
      if (!sections.some(s => s.era === d.era)) {
        if (!outputs.some(o => o.key === d.key)) outputs.push({ ...d, categories: [...d.categories], printings: [...d.printings], required: requiredOf(d) })
      }
    }
  }
  outputs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return outputs
}

export interface DecisionChange {
  key: string
  before: ManifestDecision
  after: ManifestDecision
  fields: string[]
}
export interface ManifestDiff {
  added: ManifestDecision[]
  removed: ManifestDecision[]
  changed: DecisionChange[]
  identical: boolean
}
const DECISION_FIELDS: (keyof ManifestDecision)[] = ['era', 'parent', 'url', 'source', 'date', 'categories', 'printings', 'summary', 'digest', 'required']

export function diffManifests(baseline: CompendiumManifest | null, candidate: CompendiumManifest): ManifestDiff {
  const before = new Map((baseline?.decisions ?? []).map(d => [d.key, d]))
  const after = new Map(candidate.decisions.map(d => [d.key, d]))
  const added = candidate.decisions.filter(d => !before.has(d.key))
  const removed = (baseline?.decisions ?? []).filter(d => !after.has(d.key))
  const changed: DecisionChange[] = []
  for (const decision of candidate.decisions) {
    const old = before.get(decision.key)
    if (!old) continue
    const fields = DECISION_FIELDS.filter(f => !isDeepStrictEqual(old[f], decision[f]))
    if (fields.length) changed.push({ key: decision.key, before: old, after: decision, fields })
  }
  return { added, removed, changed, identical: baseline !== null && isDeepStrictEqual(baseline, candidate) }
}

// ---------------------------------------------------------------------------
// Pagination helper
// ---------------------------------------------------------------------------
export interface PageResult<T> { items: T[]; next: string | null }
export async function crawlPages<T>(
  fetchPage: (url: string) => Promise<PageResult<T>>,
  startUrl: string,
  options: { maxPages?: number } = {},
): Promise<{ pages: string[]; items: T[] }> {
  const maxPages = options.maxPages ?? 200
  const seen = new Set<string>()
  const pages: string[] = []
  const items: T[] = []
  let url: string | null = startUrl
  while (url) {
    if (seen.has(url)) throw new Error(`Pagination loop: page URL repeated: ${url}`)
    if (pages.length >= maxPages) throw new Error(`Pagination did not end after ${maxPages} pages`)
    seen.add(url); pages.push(url)
    const result = await fetchPage(url)
    items.push(...result.items)
    url = result.next
  }
  return { pages, items }
}

// ---------------------------------------------------------------------------
// Cache reads/writes and refresh
// ---------------------------------------------------------------------------
async function fetchBytesWithRetry(url: string, attempts = 4): Promise<{ bytes: Uint8Array; charset: string }> {
  let lastError: unknown = new Error(`Failed to fetch ${url}`)
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'tcg-server compendium tool' } })
      if (!res.ok) {
        const err = new Error(`${res.status} ${res.statusText}: ${url}`) as Error & { fatal?: boolean }
        if (res.status < 500 && res.status !== 429) err.fatal = true
        throw err
      }
      const bytes = new Uint8Array(await res.arrayBuffer()), type = res.headers.get('content-type') ?? ''
      const head = new TextDecoder('windows-1252').decode(bytes.slice(0, 4096))
      let charset = (/charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8').toLowerCase()
      if (charset === 'iso-8859-1') charset = 'windows-1252'
      return { bytes, charset }
    } catch (error) {
      if ((error as { fatal?: boolean }).fatal) throw error
      lastError = error
      if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)))
    }
  }
  throw lastError
}
function decodeBytes(bytes: Uint8Array, charset: string): string {
  try { return new TextDecoder(charset).decode(bytes) } catch { return new TextDecoder('utf-8').decode(bytes) }
}
async function fetchTextFresh(url: string): Promise<string> {
  const { bytes, charset } = await fetchBytesWithRetry(url)
  return decodeBytes(bytes, charset)
}
function writeCacheText(name: string, text: string): void {
  const file = join(CACHE, name)
  mkdirSync(join(file, '..'), { recursive: true })
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  writeFileSync(temp, text)
  renameSync(temp, file)
}
const DETAIL_DIR = join(CACHE, 'detail')
async function writeDetailCache(id: string, bytes: Uint8Array): Promise<void> {
  mkdirSync(DETAIL_DIR, { recursive: true })
  const file = join(DETAIL_DIR, `${id}.html.gz`)
  const compressed = await gzipAsync(Buffer.from(bytes))
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  writeFileSync(temp, compressed)
  renameSync(temp, file)
}
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++
      if (index >= items.length) return
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

const LISTING_URLS: Record<string, string> = {
  'listings/all-rulings-by-date.html': `${BASE}/all-rulings-by-date/`,
  'listings/all-rulings-by-category.html': `${BASE}/all-rulings-by-category/`,
  'listings/ruling-sitemap.xml': `${BASE}/ruling-sitemap.xml`,
  'listings/ruling-sitemap2.xml': `${BASE}/ruling-sitemap2.xml`,
}

async function assembleModernArchive(
  byDateText: string,
  byCategoryText: string,
  sitemapTexts: string[],
  getDetailHtml: (id: string) => Promise<string>,
): Promise<{ source: ManifestSource; sections: CandidateSection[] }> {
  const listing = parseModernListing(byDateText)
  if (!listing.length) throw new Error('Empty modern archive listing')
  const byCategory = parseByCategory(byCategoryText)
  const sitemapIds = [...new Set(sitemapTexts.flatMap(text => parseSitemap(text)))]
  reconcileModernIds(listing.map(e => e.id), byCategory.map(e => e.id), sitemapIds)
  const categoryById = new Map(byCategory.map(e => [e.id, e]))
  for (const entry of listing) {
    const category = categoryById.get(entry.id)
    if (!category) throw new Error(`Missing modern ruling ${entry.id} in by-category listing`)
    verifyCategoryAgainstListing(entry, category)
  }
  const details = await mapLimit(listing, 6, async entry => {
    const html = await getDetailHtml(entry.id)
    const detail = parseModernDetail(html, entry.id)
    verifyDetailAgainstListing(entry, detail)
    return detail
  })
  const detailById = new Map(details.map(d => [d.id, d]))
  const sorted = [...listing].sort((a, b) => Number(a.id) - Number(b.id))
  const sections: CandidateSection[] = sorted.map(entry => {
    const detail = detailById.get(entry.id)
    if (!detail) throw new Error(`Missing detail page for modern ruling ${entry.id}`)
    const baseFields = {
      era: 'modern',
      parent: entry.id,
      url: detail.url,
      source: entry.source,
      date: parseDateFromSource(entry.source),
      categories: entry.categories,
      printings: detail.cards,
    }
    const decisions: DecisionDraft[] = entry.pairs.length
      ? entry.pairs.map(pair => ({
        ...baseFields,
        summary: shortSummary(pair.q),
        digest: passageDigest(`${normalizePassage(pair.q)}\n${normalizePassage(pair.a)}`),
        kind: 'qa' as const,
      }))
      : [{
        ...baseFields,
        summary: shortSummary(entry.single ?? ''),
        digest: passageDigest(entry.single ?? ''),
        kind: 'note' as const,
      }]
    return { era: 'modern', parent: entry.id, base: entry.id, anchor: null, decisions }
  })
  const decisionCount = sections.reduce((sum, s) => sum + s.decisions.length, 0)
  const source: ManifestSource = {
    era: 'modern',
    name: 'Modern Compendium',
    url: LISTING_URLS['listings/all-rulings-by-date.html'],
    pages: details.length,
    posts: listing.length,
    decisions: decisionCount,
  }
  return { source, sections }
}

async function refreshModern(): Promise<{ source: ManifestSource; sections: CandidateSection[] }> {
  const names = Object.keys(LISTING_URLS)
  const texts = await Promise.all(names.map(async name => {
    const text = await fetchTextFresh(LISTING_URLS[name])
    writeCacheText(name, text)
    return text
  }))
  return assembleModernArchive(texts[0], texts[1], [texts[2], texts[3]], async id => {
    const { bytes, charset } = await fetchBytesWithRetry(`${BASE}/ruling/${id}/`)
    await writeDetailCache(id, bytes)
    return decodeBytes(bytes, charset)
  })
}

function assembleLegacyPage(era: 'wotc' | 'ex' | 'lvx' | 'bw', html: string): { source: ManifestSource; sections: CandidateSection[]; skips: LegacySkip[] } {
  const file = LEGACY_ERAS[era]
  const parsed = parseLegacyDecisions(html, era)
  const source: ManifestSource = {
    era,
    name: LEGACY[file] ?? era,
    url: `${BASE}/${file}`,
    pages: 1,
    posts: parsed.posts,
    decisions: parsed.decisions.length,
  }
  return { source, sections: parsed.sections, skips: parsed.skips }
}

async function refreshLegacyEra(era: 'wotc' | 'ex' | 'lvx' | 'bw'): Promise<{ source: ManifestSource; sections: CandidateSection[]; skips: LegacySkip[] }> {
  const file = LEGACY_ERAS[era]
  const html = await fetchTextFresh(`${BASE}/${file}`)
  writeCacheText(`legacy-${file}`, html)
  return assembleLegacyPage(era, html)
}

function readBaselineManifest(): CompendiumManifest | null {
  if (!existsSync(MANIFEST_FILE)) return null
  const parsed = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8')) as CompendiumManifest
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.decisions)) throw new Error(`Malformed baseline manifest ${MANIFEST_FILE}`)
  return parsed
}
export function buildCandidateManifest(
  snapshot: string,
  baseline: CompendiumManifest | null,
  sources: ManifestSource[],
  sections: CandidateSection[],
): CompendiumManifest {
  const decisions = assignDecisionKeys(sections, baseline)
  const sourceOrder = ['modern', 'wotc', 'ex', 'lvx', 'bw']
  const sourceMap = new Map(sources.map(s => [s.era, s]))
  const baseSourceMap = new Map((baseline?.sources ?? []).map(s => [s.era, s]))
  const orderedSources: ManifestSource[] = []
  for (const era of sourceOrder) {
    const source = sourceMap.get(era) ?? baseSourceMap.get(era)
    if (source) orderedSources.push({ ...source })
  }
  for (const source of sources) if (!orderedSources.some(s => s.era === source.era)) orderedSources.push({ ...source })
  const totalPages = orderedSources.reduce((sum, s) => sum + (s.pages ?? 0), 0)
  const manifest: CompendiumManifest = {
    version: 1,
    snapshot,
    sources: orderedSources,
    totals: { pages: totalPages, decisions: decisions.length },
    decisions,
  }
  return manifest
}

export interface RefreshFromInputs {
  snapshot?: string
  baseline?: CompendiumManifest | null
  modern?: {
    listingHtml: string
    byCategoryHtml: string
    sitemaps: string[]
    details: Record<string, string> | Map<string, string>
  }
  legacy?: Partial<Record<'wotc' | 'ex' | 'lvx' | 'bw', string>>
}
/** Pure refresh entry point with injectable listings, legacy pages and detail pages. */
export async function refreshFromInputs(inputs: RefreshFromInputs): Promise<{ manifest: CompendiumManifest; diff: ManifestDiff }> {
  const baseline = inputs.baseline ?? null
  const sources: ManifestSource[] = []
  const sections: CandidateSection[] = []
  for (const era of ['wotc', 'ex', 'lvx', 'bw'] as const) {
    const html = inputs.legacy?.[era]
    if (!html) continue
    const result = assembleLegacyPage(era, html)
    sources.push(result.source)
    sections.push(...result.sections)
  }
  if (inputs.modern) {
    const details = inputs.modern.details
    const getDetail = async (id: string): Promise<string> => {
      const html = details instanceof Map ? details.get(id) : details[id]
      if (!html) throw new Error(`Missing injected detail page for modern ruling ${id}`)
      return html
    }
    const result = await assembleModernArchive(inputs.modern.listingHtml, inputs.modern.byCategoryHtml, inputs.modern.sitemaps, getDetail)
    sources.push(result.source)
    sections.push(...result.sections)
  }
  const manifest = buildCandidateManifest(inputs.snapshot ?? new Date().toISOString().slice(0, 10), baseline, sources, sections)
  return { manifest, diff: diffManifests(baseline, manifest) }
}

function formatManifestDiff(baseline: CompendiumManifest | null, candidate: CompendiumManifest, diff: ManifestDiff): string {
  const lines: string[] = []
  lines.push(`candidate diff vs test/fixtures/compendium/manifest.json`)
  lines.push(`snapshot: ${candidate.snapshot}${baseline && baseline.snapshot !== candidate.snapshot ? ` (baseline ${baseline.snapshot})` : ''}`)
  const sourceOrder = ['modern', 'wotc', 'ex', 'lvx', 'bw']
  const eraSet = new Set([...candidate.sources.map(s => s.era), ...(baseline?.sources ?? []).map(s => s.era), ...sourceOrder])
  lines.push('sources:')
  for (const era of sourceOrder) {
    const after = candidate.sources.find(s => s.era === era)
    const before = baseline?.sources.find(s => s.era === era)
    if (!after && !before) continue
    const fmt = (s: ManifestSource) => `pages ${s.pages}, posts ${s.posts ?? '?'}, decisions ${s.decisions}`
    let line = `  ${era}: ${after ? fmt(after) : 'absent'}`
    if (before && after && !isDeepStrictEqual(before, after)) line += ` (baseline ${fmt(before)})`
    else if (!before && after) line += ' (new)'
    else if (before && !after) line += ` (removed; baseline ${fmt(before)})`
    lines.push(line)
  }
  void eraSet
  const baselineTotals = baseline?.totals
  const postTotal = candidate.sources.reduce((sum, s) => sum + (s.posts ?? 0), 0)
  const baselinePostTotal = (baseline?.sources ?? []).reduce((sum, s) => sum + (s.posts ?? 0), 0)
  lines.push(`totals: pages ${candidate.totals.pages}, posts ${postTotal}, decisions ${candidate.totals.decisions}${baselineTotals ? ` (baseline pages ${baselineTotals.pages}, posts ${baselinePostTotal}, decisions ${baselineTotals.decisions})` : ''}`)
  lines.push(`added: ${diff.added.length}`)
  for (const d of diff.added) lines.push(`  + ${d.key}`)
  lines.push(`removed: ${diff.removed.length}`)
  for (const d of diff.removed) lines.push(`  - ${d.key}`)
  lines.push(`changed: ${diff.changed.length}`)
  for (const c of diff.changed) {
    const digestNote = c.fields.includes('digest') ? ` digest ${c.before.digest.slice(0, 23)}... -> ${c.after.digest.slice(0, 23)}...` : ''
    lines.push(`  ~ ${c.key} (${c.fields.join(', ')})${digestNote}`)
  }
  lines.push(`baseline identical: ${diff.identical ? 'yes' : 'no'}`)
  return lines.join('\n')
}

interface RefreshOptions { write: boolean; today: string; selected: Set<string> }
function refreshOptions(argv: string[]): RefreshOptions {
  const o: RefreshOptions = { write: false, today: new Date().toISOString().slice(0, 10), selected: new Set(['modern', 'wotc', 'ex', 'lvx', 'bw']) }
  let modernFlag = false, legacyFlag = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--write') o.write = true
    else if (arg === '--today') {
      const value = argv[++i]
      if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('--today requires YYYY-MM-DD')
      o.today = value
    } else if (arg === '--modern') modernFlag = true
    else if (arg === '--legacy') legacyFlag = true
    else throw new Error(`Unknown refresh option: ${arg}`)
  }
  if (modernFlag || legacyFlag) {
    o.selected = new Set()
    if (modernFlag || !legacyFlag) o.selected.add('modern')
    if (legacyFlag || !modernFlag) for (const era of ['wotc', 'ex', 'lvx', 'bw']) o.selected.add(era)
  }
  return o
}

async function refreshCommand(argv: string[]): Promise<void> {
  let o: RefreshOptions
  try { o = refreshOptions(argv) } catch (error) { console.error((error as Error).message); process.exitCode = 1; return }
  try {
    const baseline = readBaselineManifest()
    const sources: ManifestSource[] = []
    const sections: CandidateSection[] = []
    for (const era of ['wotc', 'ex', 'lvx', 'bw'] as const) {
      if (!o.selected.has(era)) continue
      const result = await refreshLegacyEra(era)
      sources.push(result.source)
      sections.push(...result.sections)
      const skipCounts = new Map<string, { count: number; sample: string }>()
      for (const skip of result.skips) {
        const existing = skipCounts.get(skip.reason)
        if (existing) existing.count++
        else skipCounts.set(skip.reason, { count: 1, sample: skip.detail })
      }
      for (const [reason, info] of skipCounts) console.log(`legacy audit ${era}: ${info.count} ${reason} (e.g. ${info.sample.slice(0, 100)})`)
    }
    if (o.selected.has('modern')) {
      const result = await refreshModern()
      sources.push(result.source)
      sections.push(...result.sections)
    }
    const candidate = buildCandidateManifest(o.today, baseline, sources, sections)
    const diff = diffManifests(baseline, candidate)
    console.log(formatManifestDiff(baseline, candidate, diff))
    if (diff.identical) {
      console.log('No changes; manifest left untouched.')
      return
    }
    if (!o.write) {
      process.exitCode = 1
      return
    }
    mkdirSync(join(MANIFEST_FILE, '..'), { recursive: true })
    const text = `${JSON.stringify(candidate, null, 2)}\n`
    const temp = `${MANIFEST_FILE}.${process.pid}.tmp`
    writeFileSync(temp, text)
    renameSync(temp, MANIFEST_FILE)
    console.log(`Wrote ${MANIFEST_FILE}`)
  } catch (error) {
    console.error(`Refresh failed: ${(error as Error).message}`)
    process.exitCode = 1
  }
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
  const searchUrl = new URL(`${BASE}/`)
  searchUrl.searchParams.set('s', query)
  const nextPage = (address: string, count: number): string | null => {
    if (count < 10) return null
    const pageNumber = Number(/\/page\/(\d+)\//.exec(address)?.[1] ?? 1)
    const s = new URL(address).searchParams.get('s') ?? query
    return `${BASE}/page/${pageNumber + 1}/?s=${encodeURIComponent(s)}`
  }
  const { items } = await crawlPages(async address => {
    const html = await modernPage(address, o.refresh)
    const got = parseModernArticles(html, address)
    return { items: got, next: nextPage(address, got.length) }
  }, searchUrl.toString(), { maxPages: 200 })
  return items.slice(0, o.limit)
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
  node tools/compendium.ts refresh [--modern|--legacy] [--write] [--today YYYY-MM-DD]
Quoted phrases are searched as a phrase. Pages are cached in data/compendium.
Card text is not in the compendium; check the official card database, TCGdex or a printed card.`)
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  if (!command || command === '--help' || command === '-h' || command === 'help') { usage(); return }
  if (command === 'refresh') { await refreshCommand(rest); return }
  const o = options(rest)
  if (command === 'search') await search(o)
  else if (command === 'category') await category(o)
  else if (command === 'show') await show(o)
  else { console.error(`Unknown command "${command}".`); usage(); process.exitCode = 1 }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main()
