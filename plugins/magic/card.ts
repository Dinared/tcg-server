import { plain } from '../../server/news.ts'
import type { CardRow } from '../../shared/lackey/files.ts'

/** A card as Scryfall describes it, as far as it matters here. */
export interface ScryfallSide { name: string; mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string; loyalty?: string; defense?: string; colors?: string[]; image_uris?: Record<string, string> }
export interface ScryfallCard extends ScryfallSide {
  id: string; oracle_id?: string; layout: string; lang: string; released_at: string; set: string; set_type: string; collector_number: string; rarity: string; digital: boolean; oversized?: boolean; games: string[]
  cmc?: number; color_identity?: string[]; keywords?: string[]; booster?: boolean; card_faces?: ScryfallSide[]; legalities?: Record<string, string>; all_parts?: { id: string; component: string; name: string }[]
}

// The plugin writes colours the way they are printed on cards, not in a fixed order.
const ORDER = new Map(['W', 'U', 'B', 'R', 'G', 'WU', 'UB', 'BR', 'RG', 'GW', 'WB', 'UR', 'BG', 'RW', 'GU', 'WUB', 'UBR', 'BRG', 'RGW', 'GWU', 'RWB', 'GUR', 'WBG', 'URW', 'BGU', 'WUBR', 'UBRG', 'BRGW', 'RGWU', 'GWUB', 'WUBRG'].map(c => [[...c].sort().join(''), c]))
export const colours = (c: string[] = []) => ORDER.get([...c].sort().join('')) ?? ''
const RARITY: Record<string, string> = { common: 'C', uncommon: 'U', rare: 'R', mythic: 'M', special: 'S', bonus: 'B' }
const dash = (s: string) => plain(s).replace(/[—–−]/g, '-')
/** Rules text in one line. Explanations in brackets are left out, as in the plugin. */
const rules = (s = '') => dash(s.replace(/ ?\([^()]*\)/g, '')).replaceAll('•', '-').split('\n').map(l => l.trim()).filter(Boolean).join(' | ')
const NUMBERS = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const amount = (word: string) => Math.max(0, NUMBERS.indexOf(word.toLowerCase()))
const button = (label: string, line: string, auto = false) => `<s>${auto ? '<a>y</a>' : ''}<l>${label}</l><f>${line}</f></s>`

/** Cards with a picture on both sides; each side is then a card of its own. */
const twoSided = (c: ScryfallCard) => (c.card_faces?.length ?? 0) > 1 && !!c.card_faces![0].image_uris
export const isToken = (c: ScryfallCard) => /^(token|double_faced_token|emblem)$/.test(c.layout) || c.set_type === 'token' || /\bToken\b/.test(c.type_line ?? '')
/** Lines that say something, in any order. How a card names itself does not matter. */
const said = (s: string) => new Set(s.split(/ ?\| ?/).map(l => l.toLowerCase().replace(/this (creature|token|artifact|enchantment|land|permanent)/g, 'this').replace(/[^a-z0-9{}+/-]/g, '')).filter(Boolean))
/** What has to change in a card of the plugin to say what Scryfall says. Only the side in front, as other sides are written in many ways; tokens are the plugin's own. */
export function mend(own: Pick<CardRow, 'fields'>, row: Pick<CardRow, 'fields'>): Record<string, string> {
  const out: Record<string, string> = {}, { fields: a } = own, { fields: b } = row, odd = /[^\x20-\x7e]/
  for (const k of ['Cost', 'Power', 'Toughness']) if (b[k] && a[k] !== b[k] && !odd.test(b[k])) out[k] = b[k]
  if (a.Type && b.Type && !/^(Token|Card)\b/.test(a.Type) && !/^(Token|Card)\b/.test(b.Type) && a.Type !== b.Type) out.Type = b.Type
  const [front, ...rest] = (a.Text ?? '').split(' // '), now = (b.Text ?? '').split(' // ')[0].trim(), had = said(front)
  if (now && !now.startsWith('// ') && !odd.test(now) && [...said(now)].some(l => !had.has(l))) out.Text = [now, ...rest].join(' // ')
  return out
}
/** Its picture as the plugin names it: set and number. */
export const keyOf = (c: Pick<ScryfallCard, 'set' | 'collector_number'>) => `${c.set}/${c.collector_number}`.toLowerCase()

/** The name of a token says what it looks like, because many share a name: `[hob] Dragon (R 6/6 Flying)`. */
export function tokenName(s: ScryfallSide, set: string): string {
  const words = rules(s.oracle_text), able = /^[A-Z][a-z]+( strike)?(, [a-z ]+)*$/.test(words) && words.length < 40 ? words.replace(/(?<=, |^)\w/g, x => x.toUpperCase()).replaceAll(',', '') : ''
  const look = [colours(s.colors), s.power !== undefined ? `${s.power}/${s.toughness}` : '', able].filter(Boolean).join(' ')
  return `[${set}] ${plain(s.name)}${s.power !== undefined && look ? ` (${look})` : ''}`
}

/**
 * Writes a card the way the Magic plugin does, so that search, buttons and the tidy-up treat both alike.
 * `sets` gives the plugin's name of a set; `token` finds the name of a token by Scryfall's number for it.
 */
export function convert(c: ScryfallCard, sets: (code: string) => string, token: (id: string) => string | undefined = () => undefined): CardRow[] {
  const set = sets(c.set), sides = twoSided(c) ? c.card_faces! : [c]
  return sides.flatMap((side, i) => {
    // The other side is a card of its own for the hand if it has a cost or both sides are lands, and a token otherwise.
    const back = i > 0, cast = back && (!!side.mana_cost || c.layout === 'modal_dfc'), second = back && !cast, made = isToken(c), parts = twoSided(c) ? [side] : c.card_faces ?? [c], type = dash(side.type_line ?? c.type_line ?? '')
    const own = twoSided(c) || !c.card_faces ? side : { ...c, ...c.card_faces[0], colors: c.colors ?? c.card_faces[0].colors }
    // Halves that can both be cast from the hand stand side by side; an adventure only adds to the text.
    const halves = c.layout === 'split' && !twoSided(c), name = halves ? c.name : own.name, fields: Record<string, string> = { ActualSet: c.set }
    const put = (k: string, v: string | undefined) => { if (v) fields[k] = v }
    put('Color', colours(own.colors ?? c.colors)); if (!made && !second) put('ColorID', colours(c.color_identity))
    if (!second) put('Cost', halves ? parts.map(p => p.mana_cost ?? '').join(' // ') : own.mana_cost)
    put('ManaValue', String(c.cmc ?? (own as { cmc?: number }).cmc ?? 0))
    const kind = halves ? type : dash(own.type_line ?? type)
    put('Type', (second || made) && !kind.startsWith('Token') ? `Token ${kind}` : kind); put('Power', own.power); put('Toughness', own.toughness); put('Loyalty', own.loyalty ?? own.defense)
    put('Rarity', made ? 'T' : RARITY[c.rarity]); if (c.booster === false && !made && !second) put('DraftQualities', 'notInPacks')
    const basic = /^Basic .*- (\w+)$/.exec(kind)?.[1], main = ['Creature', 'Planeswalker', 'Battle', 'Land', 'Artifact', 'Enchantment', 'Instant', 'Sorcery'].find(k => kind.includes(k))
    if (!made && !second) put('Sound', (basic ?? main)?.toLowerCase())
    const all = rules(own.oracle_text), scripts: string[] = [], alive = /Creature/.test(kind), flying = alive && /(^|\| |, )flying\b/i.test(all), grown = /This (?:creature|token|artifact|enchantment|land) enters with (\w+) ([+-])1\/[+-]1 counters? on it/.exec(all)
    const start = [/(^|\| )(This \w+|This land|[^|.]{2,40}) enters tapped/.test(all) ? '/cr90' : '', /^\d+$/.test(own.loyalty ?? '') ? `/ccblue=${own.loyalty}` : '', own.defense ? `/ccblue=${own.defense}` : '', /\bSaga\b/.test(kind) ? '/ccblue=1' : '',
      grown && amount(grown[1]) ? `/cc${grown[2] === '+' ? 'green' : 'red'}=${amount(grown[1])}` : '', flying ? '/ch' : ''].filter(Boolean)
    if (sides.length > 1 && !back && !made) scripts.push(button(sides[1].mana_cost || c.layout === 'modal_dfc' ? 'Create other side' : 'Transform', `/spawn [${set}] ${plain(sides[1].name)}`))
    const tokens = new Set(c.all_parts?.filter(p => p.component === 'token' && p.id !== c.id).map(p => p.id)), several = amount(/\bcreate (two|three|four|five|six)\b/i.exec(all)?.[1] ?? '')
    for (const id of tokens) { const n = made ? undefined : token(id); if (n) { const line = button(`Create ${/^\[[^\]]*\] (.+?)(?: \(.*)?$/.exec(n)?.[1] ?? n}`, `/spawn${tokens.size === 1 && several > 1 ? `x${several}` : ''} ${n}`); if (!scripts.includes(line)) scripts.push(line) } }
    for (const m of all.matchAll(/\b(surveil|scry) (\d+)\b|\blook at the top (?:(two|three|four|five|six|seven) cards|card) of your library/gi)) {
      const n = m[1] ? Number(m[2]) : m[3] ? amount(m[3]) : 1, line = button(m[1] ? `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${n}` : `Look at top ${m[3] ? `${m[3]} cards` : 'card'}`, `/vp1pt${n}`); if (!scripts.includes(line)) scripts.push(line)
    }
    if (start.length) if (scripts.length) scripts.unshift(button('Initialize', start.join(';'), true)); else scripts.push(start.join(';'))
    put('Script', scripts.join(' '))
    const text = halves ? parts.map(p => rules(p.oracle_text)).join(' // ') : [rules(own.oracle_text), ...(twoSided(c) ? (back || made ? [] : [`// ${plain(sides[1].name)} [${dash(sides[1].type_line ?? '')}] ${rules(sides[1].oracle_text)}${sides[1].power !== undefined ? ` ${sides[1].power}/${sides[1].toughness}` : ''}`]) : parts.slice(1).map(p => `// ${plain(p.name)} | ${[p.mana_cost, dash(p.type_line ?? ''), rules(p.oracle_text)].filter(Boolean).join(' | ')}`))].filter(Boolean).join(' ')
    put('Text', text)
    return [{ name: made ? tokenName(own, set) : second ? `[${set}] ${plain(name)}` : plain(name), set, faces: [`${c.set}/${c.collector_number}${sides.length > 1 ? 'ab'[i] : ''}`], fields }]
  })
}
