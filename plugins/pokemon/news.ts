import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import type { CardRow, Pack } from '../../shared/lackey/files.ts'
import type { Downloads } from '../../server/downloads.ts'
import { type NewCard, type News, type NewsSource, pictureKey, plain, stampOf, today } from '../../server/news.ts'
import { PAGES, pagesOf, pagesUrl, pageTitle, readPage } from './bulbapedia.ts'
import { corrections, doubtful, LETTER, type Printed } from './check.ts'

/** Older sets are complete in the plugin. */
const SINCE = '2023-01-01', DAYS = 7, DAY = 86_400_000
interface DexCard { localId: string; name: string; image: string | null }
export interface DexSet { id: string; name: string; releaseDate: string; serie: { id: string }; cards: DexCard[] | null }
export interface DexDetails extends DexCard {
  id: string; rarity?: string | null; category: string; hp?: number | null; types?: string[] | null; stage?: string | null; suffix?: string | null; evolveFrom?: string | null; effect?: string | null
  abilities?: { type: string; name: string; effect?: string | null }[] | null; attacks?: { name: string; cost?: string[] | null; damage?: string | number | null; effect?: string | null }[] | null
  weaknesses?: { type: string; value?: string | null }[] | null; resistances?: { type: string; value?: string | null }[] | null; retreat?: number | null; regulationMark?: string | null; trainerType?: string | null; energyType?: string | null
}
const DETAILS = 'id localId name image rarity category hp types stage suffix evolveFrom effect abilities { type name effect } attacks { name cost damage effect } weaknesses { type value } resistances { type value } retreat regulationMark trainerType energyType'

const RARITY: Record<string, string> = {
  'double rare': 'Double Rare', 'ultra rare': 'Rare Ultra', 'illustration rare': 'Rare Ultra', 'special illustration rare': 'Rare Ultra', 'hyper rare': 'Rare Secret', 'mega hyper rare': 'Rare Secret', 'secret rare': 'Rare Secret', 'ace spec rare': 'Rare', 'shiny rare': 'Rare Ultra', 'shiny ultra rare': 'Rare Ultra', 'black white rare': 'Rare Secret', 'holo rare': 'Rare Holo', rare: 'Rare', uncommon: 'Uncommon', common: 'Common', promo: 'Promo',
}
/** What is printed at the bottom of these cards. */
const RULE: Record<string, string> = {
  Supporter: 'You may play only 1 Supporter card during your turn.', Item: 'You may play any number of Item cards during your turn.', 'Pokemon Tool': 'You may attach any number of Pokemon Tools to your Pokemon during your turn. You may attach only 1 Pokemon Tool to each Pokemon, and it stays attached.',
  Stadium: "You may play only 1 Stadium card during your turn. Put it next to the Active Spot, and discard it if another Stadium comes into play. A Stadium with the same name can't be played.",
}
const words = (s: string | null | undefined) => plain(s ?? '').replace(/<[^>]*>/g, '').replace(/\{(\w)\}/g, '[$1]').replaceAll('×', 'x').replace(/[−–]/g, '-').replace(/\s*\n\s*/g, ' ').trim()
const sentence = (s: string) => (s && !/[.!?)]$/.test(s) ? `${s}.` : s)

/** Writes a card the way the Pokémon plugin does. The number behind the set in its name is added later. */
export function convertPokemon(c: DexDetails, set: string, promo = false, before?: string): CardRow {
  const fields: Record<string, string> = { 'Set #': `#${c.localId}` }, put = (k: string, v: string | undefined | null) => { if (v && v !== 'None') fields[k] = v }, name = words(c.name), ex = / ex$/.test(name), mega = /^Mega /.test(name) && ex, energy = c.category === 'Energy', trainer = c.category === 'Trainer'
  put('RegMark', c.regulationMark); if (!energy) put('Type', c.types?.join('/'))
  const kind = trainer ? c.trainerType === 'Tool' ? 'Pokemon Tool' : c.trainerType ?? '' : '', special = energy && c.energyType !== 'Normal' && !/^(Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy$/.test(name), ace = /ace spec/i.test(c.rarity ?? '')
  const from = words(c.evolveFrom) || (c.stage && c.stage !== 'Basic' ? before : ''), stage = (c.stage ?? 'Basic').replace(/^(Stage)(\d)$/, '$1 $2'), marks = ex ? ` (ex)${mega ? ' (Mega)' : ''}` : ''
  put('Stage', trainer ? `Trainer${kind ? ` - ${kind}` : ''}${ace ? ' (ACE SPEC)' : ''}` : energy ? `Energy${special ? ' - Special' : ''}${ace ? ' (ACE SPEC)' : ''}` : `${stage}${marks}${from ? ` - ${from}` : ''}`)
  put('HP', c.hp ? String(c.hp) : ''); const pairs = (l: DexDetails['weaknesses']) => l?.map(w => `${w.type} ${words(w.value)}`.trim()).join(', ')
  put('Weakness', pairs(c.weaknesses)); put('Resistance', pairs(c.resistances)); if (!trainer && !energy) put('Retreat Cost', String(c.retreat ?? 0))
  put('Rarity', promo ? 'Promo' : energy && !special ? 'Energy' : RARITY[(c.rarity ?? '').toLowerCase()] ?? c.rarity)
  put('Text', [ace ? "You can't have more than 1 ACE SPEC card in your deck." : '', ...(c.abilities ?? []).map(a => `${words(a.type)}: ${words(a.name)}. ${sentence(words(a.effect))}`.trim()), sentence(words(c.effect)),
    ...(c.attacks ?? []).filter(a => a).map(a => `${(a.cost ?? []).map(t => `[${LETTER[t] ?? 'C'}]`).join('')} ${words(a.name)}: ${[a.damage ? `${words(String(a.damage))} damage.` : '', sentence(words(a.effect))].filter(Boolean).join(' ')}`.trim()),
    RULE[kind] ?? '', mega ? 'When your Mega Evolution Pokemon ex is Knocked Out, your opponent takes 3 Prize cards.' : ex ? 'When your Pokemon ex is Knocked Out, your opponent takes 2 Prize cards.' : ''].filter(Boolean).join(' | '))
  return { name, set, faces: [`${set}_${c.localId}`], fields }
}

/** Only the number of `011`, `TG05` or `SWSH034`. */
const digits = (s: string) => Number(/(\d+)\D*$/.exec(s.replace(/\.\w+$/, ''))?.[1] ?? -1)
const bare = (s: string) => words(s).replace(/\s*\([^)]*\)$/, '').toLowerCase().replace(/♀/g, 'female').replace(/♂/g, 'male').replace(/δ|◇|\bdelta( species)?\b|\bprism star\b|\blv\.? ?x\b|\bbasic\b|\bstar\b|☆|\bmega\b|\bm\b(?= )|[- ]?\b(ex|gx|v|vmax|vstar|break|legend)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '')
/** The same card? Set and number fit already, so small differences in the name do not matter. */
const alike = (x: string, y: string) => x === y || (x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x) || x.slice(0, 5) === y.slice(0, 5)))

const PICTURES = 'https://assets.tcgdex.net/en/'
/** Which cards of the plugin are which ones of TCGdex. `same` goes from a picture to the id of the card there. */
export async function match(all: CardRow[], sets: DexSet[]) {
  // The plugin has its own short names for sets, and sometimes its own numbers: a gallery may go on after the main set.
  // Two sets are the same if enough names fit with the same difference between their numbers, or nearly all names without any.
  const cards = all.flatMap(c => (c.faces[0] ? [{ set: c.set, n: digits(c.faces[0].split('_').at(-1)!), name: bare(c.name), face: c.faces[0].toLowerCase(), hit: '' }] : []))
  const ours = new Map<string, typeof cards>(), at = new Map<string, { set: DexSet; card: DexCard; n: number }[]>(), votes = new Map<string, number>()
  for (const c of cards) ours.get(c.set)?.push(c) ?? ours.set(c.set, [c])
  for (const set of sets) for (const card of set.cards!) { const k = bare(card.name), h = { set, card, n: digits(card.localId) }; at.get(k)?.push(h) ?? at.set(k, [h]) }
  await pause()
  for (const c of cards) for (const h of at.get(c.name) ?? []) { const k = `${c.set}\n${h.set.id}\n${c.n - h.n}`; votes.set(k, (votes.get(k) ?? 0) + 1) }
  await pause()
  const byId = new Map(sets.map(s => [s.id, s])), called = new Map<string, string>(), had = new Set<string>(), paths: Record<string, string> = {}, same = new Map<string, string>()
  const found = (c: (typeof cards)[number], set: DexSet, card: DexCard, sure: boolean) => { if (sure) had.add(`${set.id} ${card.localId}`); if (!same.has(c.face)) same.set(c.face, `${set.id}-${card.localId}`); if (!c.hit && card.image?.startsWith(PICTURES)) paths[c.face] = c.hit = card.image.slice(PICTURES.length) }
  for (const [k, n] of [...votes].sort((a, b) => b[1] - a[1])) {
    const [name, id, by] = k.split('\n'), set = byId.get(id)!, mine = ours.get(name)!, size = set.cards!.length, sure = n >= size * 0.6 && (n > 4 || n === size)
    // A few cards may still fit when a promo set was only partly the same, but then the numbers have to be equal. A set can also go on with numbers like H1 after 150.
    const goesOn = !sure && n > 4 && called.get(id) === name
    if (!sure && !goesOn && !(n > 4 && (n >= mine.length * 0.4 || (n > 19 && by === '0')))) continue
    if (sure && !called.has(id)) called.set(id, name)
    // Some sets have two cards with the same number, such as 7 and AR7.
    const there = Map.groupBy(goesOn ? set.cards!.filter(c => /^[A-Z]+\d+$/.test(c.localId)) : set.cards!, c => digits(c.localId)); for (const c of mine) { if (goesOn && same.has(c.face)) continue; const all = (there.get(c.n - Number(by)) ?? []).filter(d => alike(bare(d.name), c.name)), d = all.find(d => bare(d.name) === c.name) ?? all[0]; if (d) found(c, set, d, sure) }
  }
  for (const set of sets) if (!called.has(set.id) && set.cards!.length > 9) for (const [name, mine] of ours) {
    const theirs = new Map(set.cards!.map(c => [bare(c.name), c])), fits = mine.filter(c => theirs.has(c.name)); if (mine.length > set.cards!.length * 1.5 || new Set(fits.map(c => c.name)).size < theirs.size * 0.8) continue
    called.set(set.id, name); for (const c of fits) found(c, set, theirs.get(c.name)!, true); break
  }
  await pause()
  return { cards, ours, called, had, paths, same }
}

const printed = (c: DexDetails): Printed => ({
  name: c.name, number: c.localId, hp: c.hp ? String(c.hp) : undefined, types: c.types ?? undefined, weaknesses: c.weaknesses?.map(w => [w.type, w.value ?? '']), resistances: c.resistances?.map(w => [w.type, w.value ?? '']), retreat: c.retreat ?? undefined,
  attacks: (c.attacks ?? []).filter(a => a?.name).map(a => ({ name: a.name, cost: a.cost ?? [], damage: String(a.damage ?? ''), text: a.effect ?? '' })), abilities: (c.abilities ?? []).filter(a => a?.name).map(a => ({ name: a.name, text: a.effect ?? '' })), other: c.effect ? [c.effect] : [],
})
/** A card in the files behind pokemontcg.io. */
interface TcgCard {
  id: string; number: string; name: string; hp?: string; types?: string[]; weaknesses?: { type: string; value: string }[]; resistances?: { type: string; value: string }[]; convertedRetreatCost?: number; rules?: string[]; ancientTrait?: { name: string; text: string }
  attacks?: { name: string; cost?: string[]; damage?: string; text?: string }[]; abilities?: { name: string; text?: string }[]
}
const printedTcg = (c: TcgCard): Printed => ({
  name: c.name, number: c.number, hp: c.hp, types: c.types, weaknesses: c.weaknesses?.map(w => [w.type, w.value]), resistances: c.resistances?.map(w => [w.type, w.value]), retreat: c.convertedRetreatCost ?? (c.hp ? 0 : undefined),
  attacks: (c.attacks ?? []).map(a => ({ name: a.name, cost: a.cost ?? [], damage: a.damage ?? '', text: a.text ?? '' })), abilities: [...(c.ancientTrait ? [c.ancientTrait] : []), ...(c.abilities ?? [])].map(a => ({ name: a.name, text: a.text ?? '' })), other: c.rules ?? [],
})
/** The files in a .tar whose names fit. */
export function* untar(b: Buffer, wanted: RegExp): Generator<[string, Buffer]> {
  const text = (from: number, n: number) => b.toString('latin1', from, from + n).replace(/\0.*$/s, '')
  for (let at = 0; at + 512 <= b.length && b[at];) {
    const size = parseInt(text(at + 124, 12), 8) || 0, name = [text(at + 345, 155), text(at, 100)].filter(Boolean).join('/')
    if (/^[0\0]?$/.test(text(at + 156, 1)) && wanted.test(name)) yield [name, b.subarray(at + 512, at + 512 + size)]
    at += 512 + Math.ceil(size / 512) * 512
  }
}
const pause = () => new Promise(r => setImmediate(r))

const WAY = 4
/** New Pokémon cards and large pictures for nearly all of them, from TCGdex, and what is wrong in those of the plugin. */
export const pokemonNews = (downloads: Downloads, o: { api?: string; /** The files of pokemontcg.io, all in one. */ second?: string; /** Bulbapedia. */ third?: string; now?: () => number } = {}): NewsSource => async (own, before, say) => {
  const api = o.api ?? 'https://api.tcgdex.net/v2', now = o.now?.() ?? Date.now(), day = today(now), old = before?.memory as { sets: string; own: string; read: number; /** How the check works. A new way reads everything again. */ way?: number } | undefined
  const json = async (url: string, most: number, question?: unknown) => JSON.parse(Buffer.from(await downloads.file(url, most, question)).toString()) as unknown
  const ask = async <T>(query: string) => { const r = await json(`${api}/graphql`, 60e6, { query }) as { data?: T }; if (!r.data) throw new Error('TCGdex did not understand the question'); return r.data }
  say('asking for new cards')
  const signature = (await json(`${api}/en/sets`, 5e6) as { id: string; cardCount: { total: number } }[]).map(s => `${s.id}:${s.cardCount.total}`).join(' '), mine = `${own.cards.length}/${own.cards.at(-1)?.name}`
  if (old && old.sets === signature && old.own === mine && old.way === WAY && now - old.read < DAYS * DAY) return { ...before!, checked: now }
  say('reading the list of all sets')
  // Cards of the phone game are left out.
  const sets = (await ask<{ sets: DexSet[] }>('{ sets { id name releaseDate serie { id } cards { localId name image } } }')).sets.filter(s => s.serie.id !== 'tcgp' && s.cards?.length)

  const { cards, ours, called, had, paths, same } = await match(own.cards, sets)

  // New cards. What a Pokémon evolves from is not always written down yet, but older cards know.
  const details = new Map<string, DexDetails>(), read = async (s: DexSet) => {
    const got = (await ask<{ cards: DexDetails[] }>(`{ cards(filters: { id: "${s.id.replace(/[^\w.-]/g, '')}-" }, pagination: { page: 1, itemsPerPage: 1000 }) { ${DETAILS} } }`)).cards, ids = new Set(s.cards!.map(c => `${s.id}-${c.localId}`)); for (const c of got) if (ids.has(c.id)) details.set(c.id, c)
  }
  const news: NewCard[] = [], packs: Pack[] = [], added: string[] = [], numbers = new Map<string, number>(), taken = new Set(cards.map(c => c.face))
  const evolves = new Map(own.cards.flatMap(c => { const f = / - (.+)$/.exec(c.fields.Stage ?? '')?.[1]; return f && /^(Stage|Mega)/.test(c.fields.Stage) ? [[bare(c.name), f] as const] : [] }))
  for (const c of own.cards) { const k = `${bare(c.name)} ${c.set}`; numbers.set(k, (numbers.get(k) ?? 0) + 1) }
  for (const s of sets.filter(q => q.releaseDate >= SINCE).sort((a, b) => a.releaseDate.localeCompare(b.releaseDate))) {
    const missing = s.cards!.filter(c => !had.has(`${s.id} ${c.localId}`)); if (!missing.length) continue
    say(`reading ${s.name}`)
    const known = called.get(s.id), code: string = known ?? await json(`${api}/en/sets/${encodeURIComponent(s.id)}`, 5e6).then(d => { const a = (d as { abbreviation?: { official?: string } }).abbreviation?.official?.split(':')[0]; return a && !ours.has(a) ? a : s.id.toUpperCase().replace(/[^A-Z0-9]/g, '') })
    await read(s); const fresh = missing.flatMap(c => details.get(`${s.id}-${c.localId}`) ?? []).filter(c => !taken.has(`${code}_${c.localId}`.toLowerCase()))
    const total = new Map<string, number>(), rows = fresh.sort((a, b) => a.localId.localeCompare(b.localId, 'en', { numeric: true })).map(c => ({ c, row: convertPokemon(c, code, /promo/i.test(s.name), evolves.get(bare(c.name))) })); for (const { row } of rows) { const k = `${bare(row.name)} ${code}`; total.set(k, (total.get(k) ?? 0) + 1) }
    for (const { c, row } of rows) {
      const k = `${bare(row.name)} ${code}`, n = (numbers.get(k) ?? 0) + 1; numbers.set(k, n)
      const face = row.faces[0].toLowerCase(); if (c.image?.startsWith(PICTURES)) paths[face] = c.image.slice(PICTURES.length)
      news.push({ key: face, out: s.releaseDate, row: { ...row, name: `${row.name} (${code}${n > 1 || total.get(k)! > 1 ? `-${n}` : ''})` } })
    }
    // A set the plugin does not know at all: its boosters are like those of the plugin's newest set.
    const like = own.packs.filter(p => p.common.some(r => /^set$/i.test(r.field))).at(-1), booster = !known && rows.filter(({ row }) => /^(Common|Uncommon|Rare)$/.test(row.fields.Rarity ?? '')).length > 40
    if (booster && s.releaseDate <= day) { added.push(code); if (like) packs.push({ ...like, title: `${s.name} Booster`, kind: 'Newest', common: like.common.map(r => (/^set$/i.test(r.field) ? { ...r, data: code } : r)) }) }
  }
  // Each card is compared with both sites, and Bulbapedia is asked about those in doubt. Without one of them nothing new is decided, and tomorrow it is tried again.
  let fixes = before?.fixes ?? {}, trouble = ''
  try {
    for (const [i, s] of sets.entries()) if (!s.cards!.every(c => details.has(`${s.id}-${c.localId}`))) { say(`checking the cards of ${s.name} (${i + 1} of ${sets.length})`); await read(s) }
    say('comparing all cards')
    const files = [...untar(await promisify(gunzip)(await downloads.file(o.second ?? 'https://codeload.github.com/PokemonTCG/pokemon-tcg-data/tar.gz/refs/heads/master', 40e6), { maxOutputLength: 400e6 }), /\/(sets|cards)\/en(\/[^/]+)?\.json$/)], second = new Map<string, TcgCard>(), theirs: DexSet[] = []
    const about = new Map((JSON.parse(files.find(([n]) => n.endsWith('/sets/en.json'))![1].toString()) as { id: string; name: string; releaseDate: string }[]).map(s => [s.id, s]))
    for (const [name, data] of files) { const s = about.get(/\/cards\/en\/(.+)\.json$/.exec(name)?.[1] ?? ''); if (!s) continue; const list = JSON.parse(data.toString()) as TcgCard[]; for (const c of list) second.set(c.id, c); theirs.push({ ...s, serie: { id: '' }, cards: list.map(c => ({ localId: c.number, name: c.name, image: null })) }); await pause() }
    const there = await match(own.cards, theirs), found: typeof fixes = {}, titles = new Map<string, string>(), setOf = new Map(sets.map(s => [s.id, s]))
    const known = own.cards.map(c => { const face = c.faces[0]?.toLowerCase() ?? '', a = second.get(there.same.get(face) ?? ''), b = details.get(same.get(face) ?? ''); return { c, face, b, both: [...(a ? [printedTcg(a)] : []), ...(b ? [printed(b)] : [])] } })
    for (const [i, { c, face, b, both }] of known.entries()) { const set = b && setOf.get(b.id.slice(0, b.id.lastIndexOf('-'))); if (set && doubtful(c, both)) titles.set(face, pageTitle(/ LV\.X \(/.test(c.name) && !/LV\.X/.test(b.name) ? `${b.name} LV.X` : b.name, set, b.localId)); if (i % 50 === 49) await pause() }
    say('looking up cards in doubt')
    const asked = [...new Set(titles.values())], pages = new Map<string, string>()
    for (let i = 0; i < asked.length; i += PAGES) { const some = asked.slice(i, i + PAGES); for (const [t, text] of pagesOf(await json(pagesUrl(some, o.third), 20e6), some)) pages.set(t, text) }
    for (const [i, { c, face, both }] of known.entries()) {
      const page = pages.get(titles.get(face) ?? ''), fix = corrections(c, both, page ? readPage(c.name, page) : null)
      if (Object.keys(fix).length) found[pictureKey(c.faces[0] ?? '')] = fix; if (i % 50 === 49) await pause()
    }
    fixes = found
  } catch (e) { trouble = `the cards could not be checked: ${(e as Error).message}` }

  const out: News = { stamp: '', checked: now, from: 'TCGdex', cards: news, packs: packs.length ? [{ title: '### Newest sets ###', doubles: false, common: [], chances: [] }, ...packs] : [], pictures: { base: PICTURES, ending: '/high.jpg', paths }, sets: added, fixes, ...(trouble ? { trouble } : {}), memory: { sets: signature, own: mine, read: trouble ? 0 : now, way: WAY } }
  out.stamp = stampOf(out); return out
}
