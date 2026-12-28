import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * What the words of one game mean, from `keywords.json` in the folder of our plugin.
 *
 * A word can have a part that differs from card to card, which the explanation can repeat: `$n` is a number (`$N` writes it out), `$mana` mana symbols,
 * `$cost` mana symbols or whatever stands behind a dash, `$color` a colour, `$text` words up to a comma, `$rest` everything up to the end of the line,
 * `$list` the same without its "from". A second one of a kind is `$mana2`. The first word that fits counts, and `$this` is the kind of card, such as "this creature".
 */
interface Words {
  words: Record<string, string>
  /** Explained wherever the text mentions them. Without this, only where a line of the text is nothing but such words: the card itself has them then. */
  anywhere?: true
  /** What `anywhere` does not look at, such as names of attacks. */
  skip?: string
  /** What the card calls itself, by a pattern for its type. */
  this?: Record<string, string>
}
const PARTS: Record<string, string> = {
  n: '\\d+|X', mana: '(?:\\{[^}]+\\})+', color: 'white|blue|black|red|green|colorless|monocolored|multicolored', text: '[^,;.()]+', rest: '(?:(?! \\().)+', list: '(?:(?! \\().)+',
}
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen']
const capital = (s: string) => s && s[0].toUpperCase() + s.slice(1)
/** Behind a word: an explanation the text already has, then the next word or the end of the line. */
const END = '(?<told> ?\\([^()]*\\))?(?:[,;] |\\.?$)'

function pattern(word: string): RegExp {
  const parts = word.replace(/[.*+?^()|[\]\\]/g, '\\$&').replace(/ ?- ?(?=\$)/g, ' ?- ?').replace(/ \$cost\b/g, `(?: (?<cost>${PARTS.mana})| ?- ?(?<cost>${PARTS.rest}))`).replace(/(?<!\()\$([a-z]+)(\d?)/g, (_, kind: string, n: string) => `(?<${kind}${n}>${PARTS[kind]})`)
  return new RegExp(parts + END, 'iyd')
}

export class Keywords {
  private words: { word: string; means: string; at: RegExp }[]
  private o: Words
  constructor(o: Words) { this.o = o; this.words = Object.entries(o.words).map(([word, means]) => ({ word, means, at: o.anywhere ? new RegExp(`\\b${word}\\b`, 'i') : pattern(word) })) }

  /** One line for each word in this text that has an explanation, such as "Reach: This creature can block creatures with flying." */
  explain(type: string, text: string): string[] {
    if (this.o.anywhere) { const seen = this.o.skip ? text.replace(new RegExp(this.o.skip, 'gi'), '$1') : text; return this.words.filter(w => w.at.test(seen)).map(w => `${w.word}: ${w.means}`) }
    const found = new Map<string, string>(), told = new Set<string>()
    for (const { line, kind } of lines(type, text)) for (const w of this.read(line, kind)) if (w.told) told.add(w.name); else if (!found.has(w.line)) found.set(w.line, w.name)
    return [...found].filter(([, name]) => !told.has(name)).map(([line]) => line)
  }
  /**
   * Every word once, explained without a card: "Ward: Whenever this permanent becomes the target …, unless that player pays its ward cost."
   * Of several forms, such as `Ward $mana` and `Ward $cost`, the one that says least about the card is taken. `tag` is how people write it in the chat.
   */
  list(): { tag: string; name: string; means: string }[] {
    const all = new Map<string, { tag: string; name: string; means: string; rank: number }>()
    for (const { word, means } of this.words) {
      const name = word.replace(/(?<=\$.*)$| ?-? ?\$.*$/, '').replace(/-[A-Z].*$/, '').replace(/ (\d+|X, where X is)$/, '').replace(/ (from|for|with|onto)( .*)?$/, ''), tag = name.split(/[^\p{L}\p{N}]+/u).map((p, i) => (p.length === 1 && i && name.includes(`'${p}`) ? p : capital(p))).join('')
      const rank = name === word ? 0 : /\$cost/.test(word) ? 1 : /\$n/.test(word) ? 2 : /\$color/.test(word) ? 3 : 4, old = all.get(tag.toLowerCase()); if (old && old.rank <= rank) continue
      const cost = /-\$rest/.test(word), own: Record<string, string> = { this: 'this permanent', n: 'N', N: 'N', color: 'of the color it names', text: 'things it names', list: 'things it names', rest: cost ? 'its cost' : 'permanent of the kind it names' }
      all.set(tag.toLowerCase(), { tag, name, rank, means: capital(means.replace(/\ban additional \$(cost|mana)/g, 'an additional cost').replace(/\$([a-zA-Z]+)\d?/g, (_, k: string) => own[k] ?? 'its cost')) })
    }
    return [...all.values()].map(({ tag, name, means }) => ({ tag, name, means }))
  }
  /** The words of a line, or none if anything else stands there: "Haste" is an ability, "Haste makes waste" is not. */
  private read(line: string, type: string) {
    const all: { name: string; line: string; told: boolean }[] = []
    for (let at = 0; at < line.length;) {
      const hit = this.words.map(w => { w.at.lastIndex = at; return { w, m: w.at.exec(line) } }).find(q => q.m); if (!hit) return []
      const { w: { means }, m } = hit, g: Record<string, string | undefined> = m!.groups ?? {}, own = Object.entries(this.o.this ?? {}).find(([p]) => new RegExp(p, 'i').test(type))?.[1] ?? 'permanent'
      // "Ward {2}" is called "Ward", but "Protection from black" keeps its colour.
      const cut = Math.min(...['n', 'mana', 'cost', 'rest'].flatMap(k => (g[k] ? [m!.indices!.groups![k][0]] : [])), m![0].length + at), name = capital(line.slice(at, cut).replace(g.told ?? '', '').replace(/[\s,;.-]+$/, '').replace(/-[A-Z].*$/, '').replace(/ (\d+|X, where X is)$/, ''))
      const value = (k: string) => { const v = (g[k] ?? '').replace(/\.$/, '').trim(); return k === 'list' ? v.replace(/\bfrom /g, '') : v }
      const says = means.replace(/\ba \$(\w+)/g, (_, k: string) => `${/^[aeiou]/i.test(value(k)) ? 'an' : 'a'} $${k}`).replace(/\$(\w+)/g, (_, k: string) => (k === 'this' ? `this ${own}` : k === 'N' ? NUMBERS[Number(value('n'))] ?? value('n') : value(k)))
      all.push({ name, line: `${name}: ${capital(says)}`, told: !!g.told }); at += m![0].length
    }
    return all
  }
}

/** The lines of a card's text with the type of the side they are on. The other side follows behind `//`, as "Name [Type] text 2/2" or "Name | {1}{R} | Type | text". */
function lines(type: string, text: string): { line: string; kind: string }[] {
  return text.split(/(?:^| )\/\/ /).flatMap((side, i) => {
    const back = i ? /^([^|[\]]*) \[([^\]]*)\] ?/.exec(side) : null, second = i ? /^[^|]* \| (?:\{[^}]+\})+ \| ([^|]*) \| /.exec(side) : null, m = back ?? second
    const kind = back?.[2] ?? second?.[1] ?? type
    return side.slice(m?.[0].length ?? 0).split(/ ?\| ?|\n/).map(l => ({ line: (back ? l.replace(/ [\d*+-]+\/[\d*+-]+$/, '') : l).trim(), kind })).filter(l => l.line)
  })
}

/** Reads the words of our plugins, by the Lackey plugin they add to. A broken list is reported and left out. */
export function readKeywords(dir: string, log: (text: string) => void = console.error): Map<string, Keywords> {
  const all = new Map<string, Keywords>()
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const file = join(dir, name, 'keywords.json'); if (!existsSync(file)) continue
    try { all.set((JSON.parse(readFileSync(join(dir, name, 'plugin.json'), 'utf8')) as { extends: string }).extends, new Keywords(JSON.parse(readFileSync(file, 'utf8')) as Words)) } catch (e) { log(`The keywords of our plugin "${name}" cannot be used: ${(e as Error).message}`) }
  }
  return all
}
