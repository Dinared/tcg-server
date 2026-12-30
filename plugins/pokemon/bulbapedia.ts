import { LETTER, type Printed } from './check.ts'

/** How many pages one question may ask for. */
export const PAGES = 50
export const pagesUrl = (titles: string[], api = 'https://bulbapedia.bulbagarden.net/w/api.php') => `${api}?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(titles.join('|'))}`

/** The page of a card, such as "Dialga LV.X (DP Promo 17)". A reprint often leads on to the page of the first print. `set` is a set of TCGdex. */
export function pageTitle(name: string, set: { id: string; name: string }, number: string): string {
  const card = name.replace(/\[(\w)\]/g, '$1').replace(/ (EX|GX)$/, '-$1').replace(/[★⭐]/g, '☆').replace(/◇/g, '♢'), promo = / Black Star Promos$/.test(set.name)
  const called = set.name.replace(/ Black Star Promos$/, ' Promo').replace(/ (Trainer Gallery|Galarian Gallery|Shiny Vault)$/, '').replace(/^Expedition Base Set$/, 'Expedition')
  return `${card} (${/^ex\d/.test(set.id) ? 'EX ' : ''}${called} ${promo ? number.replace(/^\D*0*/, '') : number.replace(/^0+(?=\d)/, '')})`
}

/** The end of what opens with {{ at `from`. */
function closing(s: string, from: number): number {
  let depth = 0
  for (let i = from; i < s.length - 1; i++) { const two = s.slice(i, i + 2); if (two === '{{') { depth++; i++ } else if (two === '}}') { i++; if (!--depth) return i + 1 } }
  return -1
}
/** Its parts between the | that do not belong to something inside it. */
function parts(s: string): string[] {
  const out = ['']; let depth = 0
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2)
    if (two === '{{' || two === '[[') { depth++; out[out.length - 1] += two; i++ } else if (two === '}}' || two === ']]') { depth--; out[out.length - 1] += two; i++ } else if (s[i] === '|' && !depth) out.push(''); else out[out.length - 1] += s[i]
  }
  return out
}
const ALONE: Record<string, string> = { e: '{C}', sic: '', 'Prism Star': '◇', Star: 'Star', star: 'Star', LEGEND: 'LEGEND' }
/** What a reader sees. "{{tt|Persian|this Pokémon}}" is what is printed, and a hint. A template that is not known stays, so that the page is not used. */
function shown(s: string): string {
  let t = s.replace(/<!--.*?-->/gs, '').replace(/<ref.*?(<\/ref>|\/>)/gs, '').replace(/&nbsp;/g, ' ')
  for (let was = ''; was !== t;) {
    was = t
    t = t.replace(/\{\{((?:[^{}]|\{\w\})*)\}\}/g, (all, inside: string) => {
      const [what, ...p] = inside.split('|').map(q => q.trim())
      if (!p.length) return ALONE[what] ?? all
      return what === 'e' ? (LETTER[p[0]] ? `{${LETTER[p[0]]}}` : all) : what === 'TCG ID' ? p[3] ?? p[1] ?? '' : ['tt', 'uwr', 'SP'].includes(what) ? p[0] : p.at(-1)!
    })
  }
  return t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]*>/g, ' ').replace(/\[([A-Z][\w' ]*)\]/g, '$1').replace(/\)\.\(/g, '). (').replace(/\s+/g, ' ').trim()
}
const costOf = (s = '') => [...s.matchAll(/\{\{e(?:\|(\w+))?\}\}/g)].map(q => q[1] ?? 'Colorless')
const POWER = /^(Ability|Pokémon Power|Poké-POWER|Poké-BODY|AncientTrait|Held Item)$/

/** The attacks and powers on the page of a card, and what a Trainer or a special Energy does. Null if it has none, or if some of it cannot be made out. */
export function readPage(name: string, text: string): Printed | null {
  const out: Printed = { name, attacks: [], abilities: [], other: [] }
  for (const m of text.matchAll(/\{\{(?:Cardtext\/([^\n|}]+)|TCGTrainerText\b)/g)) {
    const kind = m[1]?.trim() ?? 'Trainer', plain = /^(Trainer|Energy|TM)$/.test(kind); if (kind !== 'Attack' && !plain && !POWER.test(kind)) continue
    const end = closing(text, m.index); if (end < 0) return null
    const p = new Map(parts(text.slice(m.index + 2, end - 2)).slice(1).map(q => { const at = q.indexOf('='); return [q.slice(0, at).trim(), q.slice(at + 1).trim()] as const }))
    if (plain) {
      const does = shown(p.get('effect') ?? ''), attack = p.get('ToolAttack') ? shown(p.get('attackname') ?? '') : '', says = shown(p.get('attackeffect') ?? ''); if (/\{\{|\}\}|\[\[|\]\]/.test(does + attack + says)) return null
      if (does) out.other.push(does); if (attack) out.attacks.push({ name: attack, cost: costOf(p.get('attackcost')), damage: shown(p.get('attackdamage') ?? ''), text: says }); continue
    }
    const called = shown((p.get('name') ?? p.get('trait') ?? '').replace(/^\{\{uwr\|[^{}]*\}\}\s*\[(.*)\]$/, '$1')), effect = shown(p.get('effect') ?? '')
    if (!called || /\{\{|\}\}|\[\[|\]\]/.test(called + effect)) return null
    if (kind === 'Attack') out.attacks.push({ name: called, cost: costOf(p.get('cost')), damage: shown(p.get('damage') ?? ''), text: effect }); else out.abilities.push({ name: called, text: effect })
  }
  return out.attacks.length + out.abilities.length + out.other.length ? out : null
}
/** The pages in an answer, by the title that was asked for. */
export function pagesOf(answer: unknown, titles: string[]): Map<string, string> {
  const q = (answer as { query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages: { title: string; revisions?: { slots: { main: { content: string } } }[] }[] } }).query; if (!q) throw new Error('Bulbapedia did not understand the question')
  const on = new Map([...(q.normalized ?? []), ...(q.redirects ?? [])].map(r => [r.from, r.to])), text = new Map(q.pages.flatMap(p => (p.revisions ? [[p.title, p.revisions[0].slots.main.content] as const] : [])))
  return new Map(titles.flatMap(t => { let to = t; for (let i = 0; i < 4 && on.has(to); i++) to = on.get(to)!; const found = text.get(to); return found ? [[t, found] as const] : [] }))
}
