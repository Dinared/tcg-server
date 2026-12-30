import { pictureKey, plain } from '../../server/news.ts'
import type { CardRow } from '../../shared/lackey/files.ts'
import { readPokemon } from './text.ts'

/**
 * What is printed on a card, by a vote. The plugin and both card sites were typed in by hand, and each has mistakes of its own:
 * where the two sites agree, they are right; where they do not, the one that the plugin agrees with is. The plugin's word alone counts only for what no site knows.
 * One site alone can mend words but no numbers: each time that was compared with a picture of the card, the site was wrong.
 */
/** Read off pictures of the cards themselves, because both sites are wrong about these. */
const SEEN: Record<string, Record<string, string>> = {
  dr_004: { Resistance: 'Lightning/Fighting -30' }, dr_022: { Resistance: 'Lightning/Fighting -30' }, hsp_001: { HP: '100' }, mcd22_011: { 'Retreat Cost': '0' }, pk_094: { 'Retreat Cost': '0' }, ssh_036: { 'Retreat Cost': '1' }, tm_049: { 'Retreat Cost': '1' },
  p6_014: { Text: '[-] Scratch: 10 damage. | [R][C] Ember: 30 damage. Flip a coin. If tails, discard a [R] Energy attached to Chimchar.' },
}

/** A card as a site describes it. */
export interface Printed {
  name: string
  /** As in "H17" or "050". */
  number?: string
  hp?: string; types?: string[]; weaknesses?: [string, string][]; resistances?: [string, string][]; retreat?: number; from?: string
  attacks: { name: string; cost: string[]; damage: string; text: string }[]; abilities: { name: string; text: string }[]
  /** Everything else, such as what a Trainer does. */
  other: string[]
}
export const LETTER: Record<string, string> = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y', Dragon: 'N', Colorless: 'C' }
const TYPE = Object.keys(LETTER).join('|')
const SYMBOL = new RegExp(`(?<!\\b(?:Double|Dark|Holon|Special) )\\b(${TYPE})(?=(?:(?:,? (?:and/or|and|or) |, | )(?:${TYPE}|\\[\\w\\]))*(?:[ -](?:Energy|Pokemon|type|Resistance|Weakness|Basic Pokemon|Evolution|Mega Evolution|basic Energy|in your opponent's)\\b| (?:more|less)\\b))|(?<=\\b(?:is|is still|isn't|aren't) )(${TYPE})\\b`, 'g')
const SIGNS: Record<string, string> = { '♀': 'Female', '♂': 'Male', '◇': '{*}', '☆': '{star}', '★': '{star}', δ: 'Delta', α: 'Alpha', Ω: 'Omega', Δ: 'Delta', θ: 'Theta' }
/** Writes a text the way the plugin does: in one line, without accents, and with letters for the types of Energy. */
export const write = (s: string | null | undefined) => plain((s ?? '').replace(/[♀♂◇☆★δαΩΔθ]/g, c => SIGNS[c])).replace(/<[^>]*>/g, '').replace(/\{(\w)\}/g, '[$1]').replaceAll('×', 'x').replace(/[−–]/g, '-').replace(/\s*\n\s*/g, ' ').replace(/[^\x01-\x7e]+/g, ' ').replace(/ {2,}/g, ' ').replace(/(?:Colorless){2,}/g, m => '[C]'.repeat(m.length / 9)).replace(SYMBOL, m => `[${LETTER[m]}]`).replace(/\bmore then (?=\d)/g, 'more than ').replace(/\bMamga's/g, "Magma's").replace(/\b(look at the top \d+ cards) in (?=your deck)/g, '$1 of ').trim()
const NAME = Object.fromEntries(Object.entries(LETTER).map(([n, l]) => [l, n]))
const spelled = (m: string, l: string) => ([...l].every(q => NAME[q]) ? [...l].map(q => NAME[q]).join('') : m)
/** Two texts with the same key say the same. Explanations in brackets do not count, except whether something is before or after Weakness, nor how types of Energy are written. */
const key = (s: string) => write(s).replace(/\[(\w+)\]/g, spelled).replace(/\([^()]*\)/g, b => /\b(?:before|after) applying\b/i.exec(b)?.[0] ?? '').replace(/(\d)-(?= |$)/g, '$1minus').toLowerCase().replace(/[^a-z0-9+]/g, '')
/** The same with every comma, only not with spaces, capital letters and how symbols are written. */
const exact = (s: string) => write(s).replace(/"|''/g, '').replace(/\[(\w+)\]/g, spelled).replace(/ /g, '').toLowerCase()
const words = (s: string) => new Set(write(s).toLowerCase().match(/[a-z0-9+]+/g) ?? [])
/** From 0 to 1. */
const alike = (a: string, b: string) => { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; return x.size + y.size ? 2 * n / (x.size + y.size) : 1 }

/** The plugin's text stays if one of the sites has the same. Otherwise the sites are right, and of two that differ the one that is closer to the plugin's. */
export function vote(own: string, sites: string[], same = key): string {
  const mine = same(own); return !sites.length || sites.some(s => same(s) === mine) ? own : sites.length > 1 && same(sites[0]) !== same(sites[1]) ? sites.toSorted((a, b) => alike(own, b) - alike(own, a))[0] : sites[0]
}
/** The same for a sentence. One site alone may have mixed up two cards or stopped half way, so it has to be much like the plugin's. */
const numbers = (s: string) => (s.match(/\d+|heads|tails/g) ?? []).join()
const say = (own: string, sites: string[]) => (sites.length === 1 && own && (alike(own, sites[0]) < 0.6 || numbers(own) !== numbers(sites[0]) || key(own).startsWith(key(sites[0]))) ? own : vote(own, sites))
/** TCGdex often loses the symbols in a text. */
const symbols = (s: string) => (s.match(/\[\w\]/g) ?? []).join()
/**
 * And with Bulbapedia. The plugin and pokemontcg.io have many mistakes in common, so the plugin's word is no help where the sites differ: there the one that is closer to Bulbapedia is right.
 * `prints` are the wordings on its page, which can show several prints of a card, and the first is the one most like the plugin's. Its own wording has slips too and is only taken if no other one makes sense, which `reads` says, and never with numbers or sides of a coin that nobody else has.
 */
function worded(own: string, sites: string[], prints: string[], reads: (text: string) => boolean): string {
  let best = say(own, sites); const wiki = prints[0]
  if (wiki && sites.length > 1 && key(sites[0]) !== key(sites[1])) { const near = sites.find(s => key(s) === key(wiki)) ?? sites.toSorted((a, b) => alike(wiki, b) - alike(wiki, a))[0]; if (alike(near, wiki) > 0.6 && symbols(near) === symbols(wiki) && (reads(near) || !reads(best))) best = near }
  // Commas matter where both sites have the same ones.
  if (key(best) === key(own)) best = sites.length > 1 && exact(sites[0]) === exact(sites[1]) && exact(sites[0]) !== exact(own) && (reads(sites[0]) || !reads(own)) ? sites[0] : own
  if (prints.some(t => exact(t) === exact(best))) return best
  return wiki && !reads(best) && alike(best, wiki) > 0.6 && [own, ...sites].some(t => numbers(t) === numbers(wiki)) && reads(wiki) ? wiki : best
}

const ATTACK = /^((?:\[[^\]]*\])+) ?([^:]+?): ?(.*)$/, ABILITY = /^(Ability|Poke-Power|Poke-Body|Pokemon Power|Ancient Trait|[^.:|]*Ability): ([^.]+)\. ?(.*)$/
const DAMAGE = /^(\d+)([+x-]?) damage\.? ?/
/** Damage is often left out or loses its sign, and hardly ever made up: "20x" beats "20" if the text says what for, and "20" beats nothing. */
const damage = (signed: boolean, all: string[]) => all.map(t => DAMAGE.exec(t)?.[0].trim() ?? '').reduce((a, b) => (!a || signed && /^\d+ /.test(a) && /^\d+[+x-]/.test(b) && parseInt(a) === parseInt(b) ? b : a))

/** A symbol is missing, or it is not all in English. */
const BROKEN = / \.(?= |$)/, CJK = /[\u3040-\u30ff\u4e00-\u9fff]/
const damageOf = (t: string) => DAMAGE.exec(t)?.[0].trim().replace(/damage$/, 'damage.') ?? ''
/** Lines of one kind, of the plugin and of a site: first by name, then what is left over in the same order, if it is the same number. */
function pairs<T extends { name: string }>(own: { name: string }[], site: T[]): (T | undefined)[] {
  const left = [...site], out = own.map(o => { const i = left.findIndex(s => key(s.name) === key(o.name)); return i < 0 ? undefined : left.splice(i, 1)[0] })
  if (own.length === site.length) out.forEach((o, i) => { if (!o) out[i] = left.shift() })
  return out
}
/** "Fire/Fighting -30", as the plugin writes it. */
const pairsOf = (l: [string, string][] = []) => { const by = new Map<string, string[]>(); for (const [t, v] of l) { const n = write(v); by.set(n, [...(by.get(n) ?? []), t]) } return [...by].map(([v, t]) => `${t.join('/')} ${v}`.trim()).join(', ') }
const weak = (s: string) => s.toLowerCase().split(', ').flatMap(p => { const [, t = '', v = ''] = /^(\S+)\s*(.*)$/.exec(p.trim()) ?? []; return t.split('/').map(q => `${q} ${v}`) }).sort().join()
/**
 * What has to change in a card of the plugin. The better site comes first. `wiki` is the card on Bulbapedia, which is only asked about texts.
 * The sites share mistakes too. So a line that makes sense is not replaced by one that does not, unless Bulbapedia has the same. `hold` turns that off, to find out where it matters.
 */
export function corrections(card: Pick<CardRow, 'name' | 'faces' | 'fields'>, all: Printed[], wiki?: Printed | null, hold = true): Record<string, string> {
  // Some sets have several cards with one name, so a site can have been asked about the wrong one.
  const whole = (s: Printed) => [...s.abilities, ...s.attacks].map(a => `${a.name} ${'damage' in a ? a.damage : ''} ${a.text}`).join(' '), called = (card.fields.Text ?? '').split(' | ').flatMap(l => key((ATTACK.exec(l) ?? ABILITY.exec(l))?.[2] ?? '') || [])
  const number = (s: string | undefined) => (s ?? '').replace(/^#?0*/, '').toLowerCase(), same = (s: Printed) => number(s.number) !== '' && number(s.number) === number(card.fields['Set #']) && s.hp === card.fields.HP, shares = (s: Printed) => [...s.abilities, ...s.attacks].some(a => called.includes(key(a.name)))
  const right = (s: Printed) => !card.fields.HP || !whole(s).trim() || !card.fields.Text || alike(card.fields.Text, whole(s)) > 0.5
  // The plugin itself can have the attacks of another card. That takes two sites that agree on all of them.
  const other = !!card.fields.HP && all.length > 1 && called.length > 0 && all.every(s => same(s) && s.attacks.length > 0 && !s.abilities.length && !shares(s)) && key(whole(all[0])) === key(whole(all[1])) && !(card.fields.Text ?? '').split(' | ').some(l => ABILITY.test(l)), sites = other ? all : all.filter(right)
  if (wiki && !right(wiki)) wiki = null
  const out: Record<string, string> = {}, f = card.fields, seen = SEEN[pictureKey(card.faces[0] ?? '')] ?? {}, set = (k: string, v: string) => { v = seen[k] ?? v; if (v !== (f[k] ?? '')) out[k] = v }
  for (const k in seen) set(k, seen[k]); if (seen.Text || !sites.length) return out
  // What the card calls itself stays as the plugin has it: "Golem 4", without "LV.X", and "Metal Energy" without a symbol.
  const me = card.name.replace(/ \([^()]*\)$/, ''), short = me.replace(/ LV\.X$/, ''), plainly = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), names = [...new Set([me, short, ...sites.map(s => plain(s.name ?? ''))])].filter(n => n.length > 2).sort((a, b) => b.length - a.length).map(plainly), four = / 4$/.test(short) ? [`${plainly(short.slice(0, -2))} (?:E4|4|GL)(?: LV\\.X)?`] : []
  const itself = new RegExp(`(?<![\\w-])(?:${[...four, ...names, '(?!)'].join('|')})(?![\\w-])(?! ex\\b| V\\b)`, 'g'), styled = (t: string) => write(plain(t).replace(itself, m => (/ LV\.X$/.test(m) ? '\u0001' : '\u0002'))).replaceAll('\u0001', me).replaceAll('\u0002', short).replace(/"([^"]*)"/g, "''$1''")
  const known = (l: (string | undefined)[]) => l.filter(v => v !== undefined), flat = (s: string) => s.toLowerCase().split(/[,/]/).sort().join()
  if (f.HP && sites.length > 1) {
    set('HP', vote(f.HP, known(sites.map(s => s.hp)))); if (f.Type) set('Type', vote(f.Type, known(sites.map(s => s.types?.join('/'))), flat)); if (f['Retreat Cost']) set('Retreat Cost', vote(f['Retreat Cost'], known(sites.map(s => (s.retreat === undefined ? undefined : String(s.retreat))))))
    for (const [k, of] of [['Weakness', 'weaknesses'], ['Resistance', 'resistances']] as const) {
      const said = sites.map(s => pairsOf(s[of])).sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a))); { const v = vote(f[k] ?? '', said, weak), had = weak(f[k] ?? '').split(','); // Sites like to forget the second of two types.
        if (!v || had.length < 2 || !weak(v).split(',').every(w => had.includes(w))) set(k, v) }
    }
  }

  const lines = (f.Text ?? '').split(' | ').map(l => l.trim()).filter(Boolean), read = lines.map((l): { kind: 'attack' | 'ability' | 'other'; head: string; name: string; text: string } => { const a = ATTACK.exec(l); if (a) return { kind: 'attack', head: a[1], name: a[2], text: a[3] }; const b = ABILITY.exec(l); return b ? { kind: 'ability', head: b[1], name: b[2], text: b[3] } : { kind: 'other', head: '', name: '', text: l } })
  const written = (a: Printed['attacks'][number]) => `${a.cost.filter(t => LETTER[t]).map(t => `[${LETTER[t]}]`).join('') || '[-]'} ${styled(a.name)}: ${a.damage ? `${styled(a.damage)} damage. ` : ''}${styled(a.text)}`.trim()
  if (other) { const at = read.findIndex(l => l.kind === 'attack'), swap = <T>(l: T[], by: T[]) => l.flatMap((x, i) => (i === at ? by : read[i].kind === 'attack' ? [] : [x])); set('Text', swap(lines, sites[0].attacks.map(written)).join(' | ')); return out }
  const now = [...lines], reads = (text: string) => !readPokemon({ name: card.name, text, hp: f.HP }).some(l => l.kind === 'manual')
  /** The new line, or the plugin's if only that one makes sense. `told` is what Bulbapedia says, in each print, and `text` the same part of the new line. */
  const better = (i: number, line: string, text: string, told: string[]) => (hold && line !== lines[i] && !told.some(t => exact(t) === exact(text)) && !reads(line) && reads(lines[i]) ? lines[i] : line)
  // The attack on a Trainer card can stand there without its name, or with a full stop behind it. It is the one with the same cost that says the same.
  if (!f.HP && sites.length > 1) read.forEach((l, i) => {
    const [, head, said] = (l.kind === 'other' && /^((?:\[[^\]]*\])+) ?(.+)$/.exec(l.text)) || []; if (!head) return
    const hits = sites.map(s => s.attacks.find(a => symbols(written(a).split(' ')[0]) === symbols(head) && alike(said, written({ ...a, cost: [] }).slice(4)) > 0.8)), [a, b] = hits; if (!a || !b || key(a.name) !== key(b.name)) return
    const name = styled(a.name), text = said.toLowerCase().startsWith(name.toLowerCase()) ? said.slice(name.length).replace(/^[.:]? */, '') : said
    read[i] = { kind: 'attack', head, name, text }; now[i] = `${head} ${name}: ${text}`
  })
  for (const kind of ['attack', 'ability'] as const) {
    const at = read.flatMap((l, i) => (l.kind === kind ? [i] : [])), said = sites.map(s => pairs(at.map(i => read[i]), (kind === 'attack' ? s.attacks : s.abilities).filter(a => a.name)))
    // One page can show several prints of a card, one after the other.
    const theirs = wiki ? kind === 'attack' ? wiki.attacks : wiki.abilities : []
    at.forEach((i, n) => {
      const l = read[i], hits = said.map(s => s[n]).filter(s => s !== undefined); if (!hits.length) return
      const raw = hits.map(h => `${'damage' in h && h.damage ? `${styled(h.damage as string)} damage. ` : ''}${CJK.test(h.text) ? ' .' : styled(h.text)}`.trim()), rest = (t: string) => t.replace(DAMAGE, '')
      // The damage and the words are two questions, since a site can be wrong about one of them.
      const prints = theirs.filter(t => key(t.name) === key(l.name)).map(t => ({ text: styled(t.text), hit: 'damage' in t && t.damage ? damageOf(`${styled(t.damage as string)} damage. `) : '' })).sort((a, b) => alike(l.text, b.text) - alike(l.text, a.text)), told = prints.map(t => t.text)
      // Damage that only one site has is made up if Bulbapedia agrees with the plugin.
      const hit = kind !== 'attack' ? '' : hits.length < 2 || prints[0]?.hit === damageOf(l.text) && raw.some(t => damageOf(t) === prints[0].hit) ? damageOf(l.text) : damage(/\b(more|times|each|less|minus|instead)\b/.test(raw.join()), [vote(damageOf(l.text), raw.map(damageOf), s => s), ...raw.map(damageOf), damageOf(l.text)]), text = `${hit} ${worded(rest(l.text), raw.filter(t => !BROKEN.test(t)).map(rest), told, t => reads(`${kind === 'attack' ? `${l.head} ${l.name}: ${hit}` : `${l.head}: ${l.name}.`} ${t}`.trim()))}`.trim(), name = say(l.name, hits.map(h => styled(h.name)))
      const cost = kind === 'attack' ? vote(l.head, hits.flatMap(h => { const c = (h as Printed['attacks'][number]).cost; return hits.length > 1 ? [c.filter(t => LETTER[t]).map(t => `[${LETTER[t]}]`).join('') || '[-]'] : [] }), s => [...s.replace('-', '').matchAll(/\w/g)].map(String).sort().join()) : l.head
      now[i] = exact(text) === exact(l.text) && damageOf(text) === damageOf(l.text) && name === l.name && cost === l.head ? now[i] : better(i, kind === 'attack' ? `${cost} ${name}: ${text}`.trim() : `${l.head}: ${name}. ${text}`.trim(), rest(text), told)
    })
  }
  // An attack that two of them have can be missing, garbled, cut short, or stand in the plugin behind the end of another line.
  const more: string[] = [], begins = now.map(l => key(l.replace(/^(?:[[{][^\]}]*[\]}])+ ?/, '')))
  const lists = wiki ? [...sites, wiki] : sites
  for (const a of lists.length > 1 && f.HP ? lists[0].attacks : []) {
    const name = key(a.name), i = begins.findIndex((l, i) => l.startsWith(name) || l && read[i].kind === 'other' && name.startsWith(l)); if (!lists.slice(1).some(s => s.attacks.some(b => key(b.name) === name)) || i >= 0 && read[i].kind !== 'other') continue
    const line = written(a); if (i < 0) more.push(line); else { now[i] = line; read[i].kind = 'attack' }
  }
  read.forEach((l, i) => {
    // The small print is the plugin's own, in one wording for all cards.
    if (l.kind !== 'other' || readPokemon({ name: card.name, text: l.text, hp: f.HP })[0]?.kind === 'rule') return
    // Sites put several lines into one, so a line that is part of it is the same.
    const mine = key(l.text), like = (s: Printed) => { if (key(s.other.join(' ')).includes(mine)) return l.text; const best = s.other.map(styled).map(t => ({ t, n: alike(l.text, t) })).sort((a, b) => b.n - a.n)[0]; return best && best.n > 0.8 ? best.t : undefined }
    // Bulbapedia is wrong about Trainers as often as the others, so a line that a site agrees with stays if it makes sense.
    const hits = known(sites.map(like)) as string[]; if (!hits.length || hits.includes(l.text) && (!wiki || reads(l.text))) return
    const told = wiki ? wiki.other.map(styled).filter(t => alike(l.text, t) > 0.8).sort((a, b) => alike(l.text, b) - alike(l.text, a)) : [], text = worded(l.text, hits, told, reads); if (key(text) !== mine && (reads(text) || !hits.includes(l.text))) now[i] = better(i, text, text, told)
  })
  if (more.length) now.splice(read.findLastIndex(l => l.kind !== 'other') + 1, 0, ...more)
  const text = now.join(' | '); if (text !== lines.join(' | ')) out.Text = text
  return out
}

/** Whether Bulbapedia should be asked about a card: a source has another text, there is only one, or what comes out makes no sense. */
export function doubtful(card: Pick<CardRow, 'name' | 'faces' | 'fields'>, sites: Printed[]): boolean {
  if (!sites.length || !card.fields.HP && !card.fields.Text) return false
  if (sites.length < 2 || sites.some(s => corrections(card, [s, s], null, false).Text !== undefined)) return true
  return readPokemon({ name: card.name, text: corrections(card, sites, null, false).Text ?? card.fields.Text ?? '', hp: card.fields.HP }).some(l => l.kind === 'manual')
}
