import { randomUUID } from 'node:crypto'
import { createReadStream, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip, gunzipSync } from 'node:zlib'
import type { Pack } from '../../shared/lackey/files.ts'
import type { Downloads } from '../../server/downloads.ts'
import { convert, isToken, keyOf, mend, type ScryfallCard } from './card.ts'
import { type NewCard, type News, type NewsSource, pictureKey, pictureKeys, plain, stampOf, today } from '../../server/news.ts'

/** Older sets are complete in the plugin, apart from promos and odd pictures. */
const SINCE = '2024-01-01'
const FORMATS: [string, string][] = [['Standard', 'standard'], ['Pioneer', 'pioneer'], ['Modern', 'modern'], ['Legacy', 'legacy'], ['Vintage', 'vintage'], ['Commander', 'commander'], ['Pauper', 'pauper']]
const LETTER: Record<string, string> = { legal: 'L', restricted: 'R', banned: 'B' }
/** Without news the big file is still read this often, for bans and corrections. */
const DAYS = 3, DAY = 86_400_000
const WITH_PACKS = /^(expansion|core|masters|draft_innovation)$/
/** Booster kinds of MTGJSON that people buy. Arena's, prerelease and promo packs are left out. */
const KINDS = ['play', 'draft', 'set', 'default', 'collector', 'jumpstart']

interface SetInfo { code: string; name: string; set_type: string; released_at: string; card_count: number; digital: boolean; parent_set_code?: string }
interface Sheet { cards: Record<string, number>; balanceColors?: boolean; fixed?: boolean; allowDuplicates?: boolean }
interface Booster { name?: string; boosters: { contents: Record<string, number>; weight: number }[]; sheets: Record<string, Sheet>; sourceSetCodes?: string[] }
interface JsonSet { data: { name: string; cards: { uuid: string; number: string }[]; tokens?: { uuid: string; number: string }[]; code: string; tokenSetCode?: string; booster?: Record<string, Booster> } }
interface Memory extends Record<string, unknown> { sets: string; read: number; own: string; packs: Record<string, { at: number; list: Pack[] }> }

const real = (s: { digital: boolean; set_type: string }) => !s.digital && !/^(memorabilia|minigame|funny|vanguard)$/.test(s.set_type)
/**
 * The newest Magic cards and what is legal where, from Scryfall; what is in a booster, from MTGJSON.
 * One small question a day; the big file only when there is something new, or after a few days.
 */
export const magicNews = (downloads: Downloads, o: { scryfall?: string; mtgjson?: string; now?: () => number } = {}): NewsSource => async (own, before, say) => {
  const scry = o.scryfall ?? 'https://api.scryfall.com', mtg = o.mtgjson ?? 'https://mtgjson.com/api/v5', now = o.now?.() ?? Date.now(), day = today(now), old = before?.memory as Memory | undefined
  say('asking for new cards')
  const json = async (url: string, most: number) => JSON.parse(Buffer.from(await downloads.file(url, most)).toString()) as { data: unknown }
  const sets = ((await json(`${scry}/sets`, 10e6)).data as SetInfo[]).filter(real), mine = `${own.cards.length}/${own.cards.at(-1)?.name}`
  const signature = sets.filter(s => s.released_at >= SINCE).map(s => `${s.code}${s.card_count}`).join(' ')
  const out = old && before!.cards.some(c => c.out <= day && c.out > today(old.read))
  const stale = !old || old.sets !== signature || old.own !== mine || !before!.fixes || out || now - old.read > DAYS * DAY

  let news = before
  if (stale) {
    const bulk = ((await json(`${scry}/bulk-data`, 1e6)).data as { type: string; jsonl_download_uri: string }[]).find(b => b.type === 'default_cards'); if (!bulk) throw new Error('Scryfall has no list of cards today')
    say('downloading the newest cards')
    const file = join(tmpdir(), `cards-${randomUUID()}.gz`)
    try { await downloads.save(bulk.jsonl_download_uri, file, 400e6); say('reading the newest cards'); news = { ...await read(file, own, sets), checked: now, packs: before?.packs ?? [], stamp: '' } } finally { rmSync(file, { force: true }) }
  }
  const packs = await boosters(old?.packs ?? {}, sets.filter(s => WITH_PACKS.test(s.set_type) && s.released_at >= SINCE && s.released_at <= day))
  const list = Object.values(packs).flatMap(p => p.list)
  news = { ...news!, checked: now, packs: list.length ? [{ title: '### Newest sets ###', doubles: false, common: [], chances: [] }, ...list] : [], memory: { sets: signature, own: mine, read: stale ? now : old!.read, packs } satisfies Memory }
  news.stamp = stampOf(news); return news

  /** What the boosters of these sets hold. Sets that are out for a while do not change any more and are not asked for again. */
  async function boosters(known: Memory['packs'], wanted: SetInfo[]): Promise<Memory['packs']> {
    const out: Memory['packs'] = {}, seen = new Map<string, JsonSet['data'] | null>()
    const fetchSet = async (code: string) => {
      if (!seen.has(code)) seen.set(code, await downloads.file(`${mtg}/${code}.json.gz`, 40e6).then(b => (JSON.parse(gunzipSync(b, { maxOutputLength: 400e6 }).toString()) as JsonSet).data, () => null)); return seen.get(code)!
    }
    for (const s of wanted.sort((a, b) => b.released_at.localeCompare(a.released_at))) {
      const k = known[s.code], young = now - Date.parse(s.released_at) < 60 * DAY
      if (k && (now - k.at < 7 * DAY || (!young && k.list.some(p => p.sheets)))) { out[s.code] = k; continue }
      say(`reading the boosters of ${s.name}`)
      const set = await fetchSet(s.code.toUpperCase()), list: Pack[] = []
      for (const kind of KINDS) {
        const b = set?.booster?.[kind]; if (!b) continue
        const picture = new Map<string, string>()
        for (const code of new Set([set.code, ...(b.sourceSetCodes ?? [])])) {
          const from = await fetchSet(code.toUpperCase()); if (!from) continue
          for (const c of from.cards) picture.set(c.uuid, `${from.code.toLowerCase()}/${c.number}`)
          for (const c of from.tokens ?? []) picture.set(c.uuid, `${(from.tokenSetCode ?? `T${from.code}`).toLowerCase()}/${c.number}`)
        }
        list.push({
          title: b.name ?? `${s.name} ${kind === 'default' ? 'Booster' : `${kind[0].toUpperCase()}${kind.slice(1)} Booster`}`, kind: 'Newest', doubles: false, common: [], chances: b.boosters.map(q => ({ weight: q.weight, parts: Object.entries(q.contents).map(([sheet, count]) => ({ count, rules: [], sheet })) })),
          sheets: Object.fromEntries(Object.entries(b.sheets).map(([n, q]) => [n, { cards: Object.entries(q.cards).flatMap(([id, w]): [string, number][] => { const p = picture.get(id); return p ? [[p, w]] : [] }), ...(q.balanceColors ? { balance: true as const } : {}), ...(q.fixed ? { fixed: true as const } : {}), ...(q.allowDuplicates ? { doubles: true as const } : {}) }])),
        })
      }
      // Nobody has written down yet what is inside: the usual number of each rarity.
      if (!list.length && s.set_type === 'expansion' && s.card_count > 150) {
        const rarity = (data: string) => [{ field: 'Rarity', test: 'IS', data }]
        list.push({ title: `${s.name} Booster (by rarity)`, kind: 'Newest', doubles: false, common: [{ field: 'ActualSet', test: 'IS', data: s.code }, { field: 'DraftQualities', test: 'DOESNTCONTAIN', data: 'notInPacks' }], chances: [[7, 'R'], [1, 'M']].map(([weight, r]) => ({ weight: weight as number, parts: [{ count: 1, rules: rarity(r as string) }, { count: 3, rules: rarity('U') }, { count: 10, rules: rarity('C') }] })) })
      }
      out[s.code] = { at: now, list }
    }
    return out
  }
}

/** Goes through all cards there are, line by line, so the server stays free for its games. */
async function read(file: string, own: Parameters<NewsSource>[0], sets: SetInfo[]): Promise<Pick<News, 'cards' | 'legal' | 'from' | 'fixes'>> {
  const have = pictureKeys(own.cards), known = new Set(own.cards.map(c => c.name.toLowerCase())), names: Record<string, string> = {}, wanted: ScryfallCard[] = [], tokens = new Map<string, ScryfallCard>(), rows = new Map(own.cards.flatMap(c => c.faces.map(f => [f.toLowerCase(), c.name] as const)))
  // The plugin's name for a set of Scryfall, where it has one: `alpha` for `lea`. Extra pictures of a set are in sets like `1tla`.
  const called = new Map<string, Map<string, number>>()
  for (const c of own.cards) { const code = c.faces[0]?.split('/')[0].toLowerCase(); if (!code || (/^\d/.test(c.set) && !/^\d/.test(code))) continue; const m = called.get(code) ?? called.set(code, new Map()).get(code)!; m.set(c.set, (m.get(c.set) ?? 0) + 1) }
  const main = new Map([...called].map(([code, m]) => [code, [...m].sort((a, b) => b[1] - a[1])[0][0]])), parent = new Map(sets.filter(s => s.set_type === 'token' && s.parent_set_code).map(s => [s.code, s.parent_set_code!]))
  const setName = (code: string) => main.get(code) ?? main.get(parent.get(code) ?? '') ?? parent.get(code) ?? code
  const sides = (c: ScryfallCard) => { const full = plain(c.name).toLowerCase(), first = full.split(' // ')[0]; return full === first ? [full] : [full, first] }
  const mine = new Map(own.cards.flatMap(c => (c.faces[0] ? [[pictureKey(c.faces[0]), c] as const] : []))), fixes: NonNullable<News['fixes']> = {}
  let n = 0
  for await (const line of createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line.startsWith('{')) continue
    let c: ScryfallCard; try { c = JSON.parse(line.replace(/,$/, '')) as ScryfallCard } catch { continue }
    n++
    const made = isToken(c)
    if (c.legalities && !made) { const marks = FORMATS.map(([, f]) => LETTER[c.legalities![f]] ?? '-').join(''); if (/[^-]/.test(marks)) for (const k of sides(c)) { const was = names[k]; names[k] = was && was !== marks ? [...marks].map((m, i) => (m === '-' ? was[i] : m)).join('') : marks } }
    if (made) tokens.set(c.id, c); else for (const row of have.has(keyOf(c)) ? convert(c, setName) : []) {
      const k = pictureKey(row.faces[0]), at = mine.has(k) ? k : k.replace(/a$/, ''), card = mine.get(at), fix = card && mend(card, row); if (fix && Object.keys(fix).length) fixes[at] = fix
    }
    if (!real(c) || c.oversized || have.has(keyOf(c)) || c.collector_number.length > 10 || !(c.games.includes('paper') || (!c.games.length && c.released_at > today()))) continue
    // Of promos and old sets only what the plugin does not have at all.
    if (made || (c.set_type !== 'promo' && c.released_at >= SINCE) || !sides(c).some(k => known.has(k))) wanted.push(c)
  }
  if (n < 1000 && have.size > 5000) throw new Error('the list of new cards is broken')
  const rowName = new Map<string, string>(), token = (id: string) => {
    if (!rowName.has(id)) { const c = tokens.get(id); rowName.set(id, c ? rows.get(keyOf(c)) ?? rows.get(`${keyOf(c)}a`) ?? convert(c, setName)[0].name : '') }
    return rowName.get(id) || undefined
  }
  wanted.sort((a, b) => a.released_at.localeCompare(b.released_at) || Number(b.booster === false) - Number(a.booster === false) || a.set.localeCompare(b.set) || a.collector_number.localeCompare(b.collector_number, 'en', { numeric: true }))
  const complete = new Map<string, number>(); for (const k of have) { const s = k.split('/')[0]; complete.set(s, (complete.get(s) ?? 0) + 1) }
  const cards: NewCard[] = []
  for (const c of wanted) {
    // The plugin's packs choose by set and rarity, so extra pictures in its sets must not count.
    const added = (complete.get(c.set) ?? 0) > 20, other = !isToken(c) && sides(c).some(k => known.has(k)) && (added || c.booster === false || c.set_type === 'promo' || c.set_type === 'box' || c.set_type === 'masterpiece')
    for (const row of convert(added && !isToken(c) ? { ...c, booster: false } : c, setName, token)) cards.push({ key: keyOf(c), out: c.released_at, ...(other ? { other: true as const } : {}), row })
  }
  return { cards, fixes, legal: { formats: FORMATS.map(f => f[0]), names }, from: 'Scryfall and MTGJSON' }
}
