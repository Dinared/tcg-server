import type { CardRow, Pack } from '../shared/lackey/files.ts'
import type { Downloads } from './downloads.ts'
import { plain } from './magicCard.ts'
import { type NewCard, type News, type NewsSource, stampOf, today } from './news.ts'

/** Older sets are complete in the plugin. */
const SINCE = '2023-01-01', DAYS = 7, DAY = 86_400_000
interface DexCard { localId: string; name: string; image: string | null }
interface DexSet { id: string; name: string; releaseDate: string; serie: { id: string }; cards: DexCard[] | null }
export interface DexDetails extends DexCard {
  id: string; rarity?: string | null; category: string; hp?: number | null; types?: string[] | null; stage?: string | null; suffix?: string | null; evolveFrom?: string | null; effect?: string | null
  abilities?: { type: string; name: string; effect?: string | null }[] | null; attacks?: { name: string; cost?: string[] | null; damage?: string | number | null; effect?: string | null }[] | null
  weaknesses?: { type: string; value?: string | null }[] | null; resistances?: { type: string; value?: string | null }[] | null; retreat?: number | null; regulationMark?: string | null; trainerType?: string | null; energyType?: string | null
}
const DETAILS = 'id localId name image rarity category hp types stage suffix evolveFrom effect abilities { type name effect } attacks { name cost damage effect } weaknesses { type value } resistances { type value } retreat regulationMark trainerType energyType'

const LETTER: Record<string, string> = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y', Dragon: 'N', Colorless: 'C' }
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
    ...(c.attacks ?? []).map(a => `${(a.cost ?? []).map(t => `[${LETTER[t] ?? 'C'}]`).join('')} ${words(a.name)}: ${[a.damage ? `${words(String(a.damage))} damage.` : '', sentence(words(a.effect))].filter(Boolean).join(' ')}`.trim()),
    RULE[kind] ?? '', mega ? 'When your Mega Evolution Pokemon ex is Knocked Out, your opponent takes 3 Prize cards.' : ex ? 'When your Pokemon ex is Knocked Out, your opponent takes 2 Prize cards.' : ''].filter(Boolean).join(' | '))
  return { name, set, faces: [`${set}_${c.localId}`], fields }
}

/** Only the number of `011`, `TG05` or `SWSH034`. */
const digits = (s: string) => Number(/(\d+)\D*$/.exec(s.replace(/\.\w+$/, ''))?.[1] ?? -1)
const bare = (s: string) => words(s).replace(/\s*\([^)]*\)$/, '').toLowerCase().replace(/♀/g, 'female').replace(/♂/g, 'male').replace(/δ|◇|\bdelta( species)?\b|\bprism star\b|\blv\.? ?x\b|\bbasic\b|\bstar\b|☆|\bmega\b|\bm\b(?= )|[- ]?\b(ex|gx|v|vmax|vstar|break|legend)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '')
/** The same card? Set and number fit already, so small differences in the name do not matter. */
const alike = (x: string, y: string) => x === y || (x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x) || x.slice(0, 5) === y.slice(0, 5)))

/** New Pokémon cards and large pictures for nearly all of them, from TCGdex. */
export const pokemonNews = (downloads: Downloads, o: { api?: string; now?: () => number } = {}): NewsSource => async (own, before, say) => {
  const api = o.api ?? 'https://api.tcgdex.net/v2', now = o.now?.() ?? Date.now(), day = today(now), old = before?.memory as { sets: string; own: string; read: number } | undefined
  const json = async (url: string, most: number, question?: unknown) => JSON.parse(Buffer.from(await downloads.file(url, most, question)).toString()) as unknown
  const ask = async <T>(query: string) => { const r = await json(`${api}/graphql`, 60e6, { query }) as { data?: T }; if (!r.data) throw new Error('TCGdex did not understand the question'); return r.data }
  say('asking for new cards')
  const signature = (await json(`${api}/en/sets`, 5e6) as { id: string; cardCount: { total: number } }[]).map(s => `${s.id}:${s.cardCount.total}`).join(' '), mine = `${own.cards.length}/${own.cards.at(-1)?.name}`
  if (old && old.sets === signature && old.own === mine && now - old.read < DAYS * DAY) return { ...before!, checked: now }
  say('reading the list of all sets')
  // Cards of the phone game are left out.
  const sets = (await ask<{ sets: DexSet[] }>('{ sets { id name releaseDate serie { id } cards { localId name image } } }')).sets.filter(s => s.serie.id !== 'tcgp' && s.cards?.length)

  // The plugin has its own short names for sets, and sometimes its own numbers: a gallery may go on after the main set.
  // Two sets are the same if enough names fit with the same difference between their numbers, or nearly all names without any.
  const pause = () => new Promise(r => setImmediate(r)), cards = own.cards.flatMap(c => (c.faces[0] ? [{ set: c.set, n: digits(c.faces[0].split('_').at(-1)!), name: bare(c.name), face: c.faces[0].toLowerCase(), hit: '' }] : []))
  const ours = new Map<string, typeof cards>(), at = new Map<string, { set: DexSet; card: DexCard; n: number }[]>(), votes = new Map<string, number>()
  for (const c of cards) ours.get(c.set)?.push(c) ?? ours.set(c.set, [c])
  for (const set of sets) for (const card of set.cards!) { const k = bare(card.name), h = { set, card, n: digits(card.localId) }; at.get(k)?.push(h) ?? at.set(k, [h]) }
  await pause()
  for (const c of cards) for (const h of at.get(c.name) ?? []) { const k = `${c.set}\n${h.set.id}\n${c.n - h.n}`; votes.set(k, (votes.get(k) ?? 0) + 1) }
  await pause()
  const byId = new Map(sets.map(s => [s.id, s])), called = new Map<string, string>(), had = new Set<string>(), paths: Record<string, string> = {}, base = 'https://assets.tcgdex.net/en/'
  const found = (c: (typeof cards)[number], set: DexSet, card: DexCard, sure: boolean) => { if (sure) had.add(`${set.id} ${card.localId}`); if (!c.hit && card.image?.startsWith(base)) paths[c.face] = c.hit = card.image.slice(base.length) }
  for (const [k, n] of [...votes].sort((a, b) => b[1] - a[1])) {
    const [name, id, by] = k.split('\n'), set = byId.get(id)!, mine = ours.get(name)!, size = set.cards!.length, sure = n >= size * 0.6 && (n > 4 || n === size)
    // A few cards may still fit when a promo set was only partly the same, but then the numbers have to be equal.
    if (!sure && !(n > 4 && (n >= mine.length * 0.4 || (n > 19 && by === '0')))) continue
    if (sure && !called.has(id)) called.set(id, name)
    const there = new Map(set.cards!.map(c => [digits(c.localId), c])); for (const c of mine) { const d = there.get(c.n - Number(by)); if (d && alike(bare(d.name), c.name)) found(c, set, d, sure) }
  }
  for (const set of sets) if (!called.has(set.id) && set.cards!.length > 9) for (const [name, mine] of ours) {
    const theirs = new Map(set.cards!.map(c => [bare(c.name), c])), fits = mine.filter(c => theirs.has(c.name)); if (mine.length > set.cards!.length * 1.5 || new Set(fits.map(c => c.name)).size < theirs.size * 0.8) continue
    called.set(set.id, name); for (const c of fits) found(c, set, theirs.get(c.name)!, true); break
  }
  await pause()

  // New cards. What a Pokémon evolves from is not always written down yet, but older cards know.
  const news: NewCard[] = [], packs: Pack[] = [], fresh: string[] = [], numbers = new Map<string, number>(), taken = new Set(cards.map(c => c.face))
  const evolves = new Map(own.cards.flatMap(c => { const f = / - (.+)$/.exec(c.fields.Stage ?? '')?.[1]; return f && /^(Stage|Mega)/.test(c.fields.Stage) ? [[bare(c.name), f] as const] : [] }))
  for (const c of own.cards) { const k = `${bare(c.name)} ${c.set}`; numbers.set(k, (numbers.get(k) ?? 0) + 1) }
  for (const s of sets.filter(q => q.releaseDate >= SINCE).sort((a, b) => a.releaseDate.localeCompare(b.releaseDate))) {
    const missing = s.cards!.filter(c => !had.has(`${s.id} ${c.localId}`)); if (!missing.length) continue
    say(`reading ${s.name}`)
    const known = called.get(s.id), code: string = known ?? await json(`${api}/en/sets/${encodeURIComponent(s.id)}`, 5e6).then(d => { const a = (d as { abbreviation?: { official?: string } }).abbreviation?.official?.split(':')[0]; return a && !ours.has(a) ? a : s.id.toUpperCase().replace(/[^A-Z0-9]/g, '') })
    const wanted = new Set(missing.map(c => c.localId)), details = (await ask<{ cards: DexDetails[] }>(`{ cards(filters: { id: "${s.id.replace(/[^\w.-]/g, '')}-" }, pagination: { page: 1, itemsPerPage: 1000 }) { ${DETAILS} } }`)).cards.filter(c => c.id === `${s.id}-${c.localId}` && wanted.has(c.localId) && !taken.has(`${code}_${c.localId}`.toLowerCase()))
    const total = new Map<string, number>(), rows = details.sort((a, b) => a.localId.localeCompare(b.localId, 'en', { numeric: true })).map(c => ({ c, row: convertPokemon(c, code, /promo/i.test(s.name), evolves.get(bare(c.name))) })); for (const { row } of rows) { const k = `${bare(row.name)} ${code}`; total.set(k, (total.get(k) ?? 0) + 1) }
    for (const { c, row } of rows) {
      const k = `${bare(row.name)} ${code}`, n = (numbers.get(k) ?? 0) + 1; numbers.set(k, n)
      const face = row.faces[0].toLowerCase(); if (c.image?.startsWith(base)) paths[face] = c.image.slice(base.length)
      news.push({ key: face, out: s.releaseDate, row: { ...row, name: `${row.name} (${code}${n > 1 || total.get(k)! > 1 ? `-${n}` : ''})` } })
    }
    // A set the plugin does not know at all: its boosters are like those of the plugin's newest set.
    const like = own.packs.filter(p => p.common.some(r => /^set$/i.test(r.field))).at(-1), booster = !known && rows.filter(({ row }) => /^(Common|Uncommon|Rare)$/.test(row.fields.Rarity ?? '')).length > 40
    if (booster && s.releaseDate <= day) { fresh.push(code); if (like) packs.push({ ...like, title: `${s.name} Booster`, kind: 'Newest', common: like.common.map(r => (/^set$/i.test(r.field) ? { ...r, data: code } : r)) }) }
  }
  const out: News = { stamp: '', checked: now, from: 'TCGdex', cards: news, packs: packs.length ? [{ title: '### Newest sets ###', doubles: false, common: [], chances: [] }, ...packs] : [], pictures: { base, ending: '/high.jpg', paths }, sets: fresh, memory: { sets: signature, own: mine, read: now } }
  out.stamp = stampOf(out); return out
}
