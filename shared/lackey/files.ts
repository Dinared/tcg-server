import { blocks, lines, uncomment, unescape, value, values, yes } from './text.ts'

export interface ListedFile { dest: string; url: string; sum: number | null }
export interface UpdateList {
  name: string; date: string; files: ListedFile[]
  /** Folders that hold all card pictures. */
  generalUrls: string[]
  /** Names of files that contain more `imageUrls`. */
  urlFiles: string[]
  /** Picture path to web address, one by one. */
  imageUrls: [string, string][]
}
const isUrl = (s: string | undefined): s is string => /^https?:\/\//i.test(s ?? '')

export function parseUpdateList(text: string): UpdateList {
  const all = lines(text), [name = '', date = ''] = (all.shift() ?? '').split('\t').map(s => s.trim())
  const out: UpdateList = { name, date, files: [], generalUrls: [], urlFiles: [], imageUrls: [] }
  let section = ''
  for (const l of all) {
    const row = l.trim(); if (!row) continue
    const head = /^(Card\w+):$/i.exec(row); if (head) { section = head[1].toLowerCase(); continue }
    const p = row.split(/\t+/).map(s => s.trim())
    if (section === 'cardgeneralurls') { if (isUrl(row)) out.generalUrls.push(row.endsWith('/') ? row : `${row}/`) }
    else if (section === 'cardurlfiles') out.urlFiles.push(p[0])
    else if (section === 'cardimageurls') { const q = imageRow(row); if (q) out.imageUrls.push(q) }
    else if (isUrl(p[1])) out.files.push({ dest: p[0].replaceAll('\\', '/'), url: p[1], sum: /^-?\d+$/.test(p[2] ?? '') ? Number(p[2]) : null })
  }
  if (!name || (!out.files.length && !out.generalUrls.length)) throw new Error('this is not a Lackey update list')
  return out
}
function imageRow(row: string): [string, string] | null {
  const m = /^(.+?)\s+(https?:\/\/.+)$/i.exec(row)
  return m ? [m[1].replaceAll('\\', '/'), m[2].trim()] : null
}
/** A helper file named under CardURLFiles. */
export const parseImageUrls = (text: string) => lines(text).map(l => imageRow(l.trim())).filter(r => r !== null)

export interface CardRow { name: string; set: string; /** One picture per side. */ faces: string[]; fields: Record<string, string> }
/** The first three columns are always name, set and picture, whatever they are called. */
export function parseCards(text: string): { columns: string[]; cards: CardRow[] } {
  const all = lines(text), columns = (all.shift() ?? '').split('\t').map(s => s.trim()), cards: CardRow[] = []
  while (columns.length > 3 && !columns.at(-1)) columns.pop()
  if (columns.length < 3) throw new Error('card data has fewer than three columns')
  for (const l of all) {
    const c = l.split('\t'); if (!c[0]?.trim() || c.length < 2) continue
    const fields: Record<string, string> = {}
    for (let i = 3; i < columns.length; i++) { const v = c[i]?.trim(); if (v && columns[i]) fields[columns[i]] = v }
    cards.push({ name: c[0].trim(), set: c[1].trim(), faces: (c[2] ?? '').split(',').map(f => f.trim()).filter(Boolean), fields })
  }
  return { columns, cards }
}

export const parseCardFileList = (text: string) => values(uncomment(text), 'filetoinclude').filter(Boolean)

export interface Format { label: string; sets: string[]; /** Decided card by card, in the columns `Legal` and `Banned`, and not by set. */ legal?: true }
export const parseFormats = (text: string): Format[] => blocks(uncomment(text), 'format').map(b => ({ label: value(b.body, 'label') ?? '', sets: values(b.body, 'set').filter(Boolean) }))

/** The old way to name card files and formats: a count, then that many lines. */
export function parseSetList(text: string): { files: string[]; formats: Format[] } {
  const all = lines(text).map(l => l.trim()).filter(Boolean)
  const count = () => { const n = Number(all[0]); if (!Number.isInteger(n) || n < 0) return 0; all.shift(); return n }
  const files = all.splice(0, count()), formats: Format[] = []
  for (let n = count(); n > 0 && all.length; n--) { const label = all.shift()!; formats.push({ label, sets: all.splice(0, count()) }) }
  return { files, formats }
}

export interface Version { date: string; versionUrl?: string; updateUrl?: string; message?: string }
export function parseVersion(text: string): Version {
  const s = uncomment(text)
  return { date: value(s, 'lastupdateYYMMDD') ?? '', versionUrl: value(s, 'versionurl'), updateUrl: value(s, 'updateurl'), message: value(s, 'message') || undefined }
}
export function parseUninstall(text: string): { date: string; paths: string[] } | null {
  const s = uncomment(text)
  if (!/<uninstall>/i.test(s)) return null
  // One plugin writes <removepath> where </removepath> should be, which leaves empty blocks behind.
  return { date: value(s, 'dateYYMMDD') ?? '', paths: values(s, 'removepath').filter(Boolean).map(p => p.replaceAll('\\', '/')) }
}

export interface Rule { field: string; test: string; data: string }
export interface Pack {
  title: string; image?: string; kind?: string; format?: string; doubles: boolean; common: Rule[]
  chances: { weight: number; parts: { count: number; rules: Rule[]; /** Drawn from this sheet, not by rules. */ sheet?: string }[] }[]
  /** Real boosters: pictures of cards and how often each comes. */
  sheets?: Record<string, Sheet>
}
export interface Sheet { cards: [string, number][]; /** Every colour is there at least once. */ balance?: true; /** All cards of the sheet, always together. */ fixed?: true; doubles?: true }
const rules = (s: string, tag: string): Rule[] => blocks(s, tag).map(b => ({ field: value(b.body, 'field') ?? '', test: (value(b.body, 'eval') ?? 'IS').toUpperCase(), data: value(b.body, 'data') ?? '' }))
export const parsePacks = (text: string): Pack[] => (/^\s*PACKNAME:/im.test(text) ? oldPacks(text) : blocks(uncomment(text), 'pack').map(({ body: b }) => ({
  title: value(b, 'packtitle') ?? '', image: value(b, 'packimage'), kind: value(b, 'packkind'), format: value(b, 'packformat'), doubles: yes(value(b, 'packdoubles')),
  common: rules(b, 'packcommoncrit'),
  chances: blocks(b, 'chance').map(c => ({ weight: Number(value(c.body, 'prob') ?? 1) || 1, parts: blocks(c.body, 'kind').map(k => ({ count: Number(value(k.body, 'qty') ?? 1) || 1, rules: rules(k.body, 'crit') })) })),
})))
/** The old format: a name, a picture, a row count, then `quantity  IGNOREDOUBLES  rule count  Set IS "x"  …` */
function oldPacks(text: string): Pack[] {
  const out: Pack[] = []
  for (const l of lines(text)) {
    const head = /^\s*(PACKNAME|IMAGENAME):\s*"([^"]*)"/i.exec(l), row = /^\s*(\d+)\s+(\w+)\s+\d+\s+(.+)$/.exec(l), p = out.at(-1)
    if (head?.[1].toUpperCase() === 'PACKNAME') out.push({ title: head[2], doubles: false, common: [], chances: [{ weight: 1, parts: [] }] })
    else if (head && p) p.image = head[2]
    else if (row && p) {
      p.doubles ||= row[2].toUpperCase() === 'ALLOWDOUBLES'
      const found = [...row[3].matchAll(/([^\t"]+?)\s+([A-Z]+)\s+"([^"]*)"/g)].map(m => ({ field: m[1].trim(), test: m[2], data: m[3] }))
      if (Number(row[1])) p.chances[0].parts.push({ count: Number(row[1]), rules: found })
    }
  }
  return out
}

export interface DeckCard { name: string; set?: string; image?: string; count: number }
export interface Deck { title?: string; game?: string; /** Read from a plain list, whose headings need not be zones. */ plain?: true; zones: { name: string; cards: DeckCard[] }[] }
/** A .dek file, or a plain list such as `4 Lightning Bolt` with zone names ending in a colon. */
export function parseDeck(text: string): Deck {
  const zones: Deck['zones'] = []
  const add = (zone: string, card: DeckCard) => {
    let z = zones.find(q => q.name === zone); if (!z) zones.push(z = { name: zone, cards: [] })
    const same = z.cards.find(c => c.name === card.name && c.set === card.set && c.image === card.image)
    if (same) same.count += card.count; else z.cards.push(card)
  }
  if (/<deck\b/i.test(text)) {
    for (const z of blocks(text, 'superzone')) for (const c of blocks(z.body, 'card')) {
      const n = blocks(c.body, 'name')[0]; if (!n) continue
      const attribute = (s: string, k: string) => { const m = new RegExp(`${k}="([^"]*)"`, 'i').exec(s); return m ? unescape(m[1]) : undefined }
      add(attribute(z.attributes, 'name') ?? 'Deck', { name: unescape(n.body).trim(), set: value(c.body, 'set') || undefined, image: attribute(n.attributes, 'id') || undefined, count: 1 })
    }
    if (!zones.length) throw new Error('this deck has no cards')
    return { title: value(text, 'title') || undefined, game: value(text, 'game'), zones }
  }
  let zone = 'Deck'
  for (const l of lines(text)) {
    const row = l.trim(), m = /^(SB:\s*)?(\d+)\s*x?\s+(.+)$/i.exec(row), head = /^([^<>:]+):\s*\d*$/.exec(row)
    if (m) add(m[1] ? 'Sideboard' : zone, { name: m[3], count: Math.min(999, Number(m[2])) }); else if (head) zone = head[1].trim(); else if (/^(deck|main ?deck|sideboard|commander|companion)$/i.test(row)) zone = row
  }
  if (!zones.length) throw new Error('no cards found in this deck')
  return { zones, plain: true }
}
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
/** A deck file the way Lackey writes it: one line for every single card. */
export const writeDeck = (d: Deck & { game: string }): string => ['<deck version="0.8">', '\t<meta>', `\t\t<game>${escape(d.game)}</game>`, '\t</meta>',
  ...d.zones.flatMap(z => [`\t<superzone name="${escape(z.name)}">`, ...z.cards.flatMap(c => Array.from({ length: c.count }, () => `\t\t<card><name id="${escape(c.image ?? '')}">${escape(c.name)}</name><set>${escape(c.set ?? '')}</set></card>`)), '\t</superzone>']), '</deck>', ''].join('\n')
/** A list to paste somewhere else. */
export const writeList = (d: Deck): string => d.zones.filter(z => z.cards.length).map((z, i) => [...(i ? [`${z.name}:`] : []), ...z.cards.map(c => `${c.count} ${c.name}`)].join('\n')).join('\n\n')

export interface StartCard { id: number; owner: string; x: number; y: number }
/** Cards that are on the table when a game begins. `id` is a place in Lackey's sorted card list. */
export const parseStart = (text: string): StartCard[] => blocks(value2(text, 'table'), 'card').map(({ body: b }) => ({
  id: Number(value(b, 'id')), owner: value(b, 'owner') ?? 'PLAYER0', x: Number(value(b, 'x') ?? 0) || 0, y: Number(value(b, 'y') ?? 0) || 0,
})).filter(c => Number.isInteger(c.id))
const value2 = (s: string, tag: string) => blocks(uncomment(s), tag)[0]?.body ?? ''

/** The buttons with ready-made chat lines and commands. */
export const parseChat = (text: string) => lines(text).map(l => l.trim()).filter(Boolean)
