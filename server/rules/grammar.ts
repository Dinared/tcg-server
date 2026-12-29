/**
 * Reads the sentences on cards. A wording is one line, such as `draw {n:number} card<s|>`:
 *   {name:rule}  something another rule reads, kept under that name
 *   <a|b|>       one of these, here also nothing; they can hold everything a wording can
 * Capital letters make no difference. Every way to read a text is tried, so a text with two meanings is noticed.
 */
export type Slots = Record<string, any>
/** Makes something of what was read. `undefined` means that this wording does not fit after all. */
type Build = (s: Slots) => unknown
type Node = { text: string } | { slot: string; rule: string } | { any: Node[][] }
type Way = { nodes: Node[]; build: Build } | { sign: RegExp; build: (m: RegExpExecArray) => unknown }
interface Found { end: number; value: unknown }
export type Reading = { ok: true; value: unknown } | { ok: false; why: 'unknown' | 'ambiguous'; /** Up to where some wording fitted. */ at: number }

function compile(wording: string): Node[] {
  let i = 0
  const read = (inside: boolean): Node[] => {
    const out: Node[] = []; let text = ''
    const flush = () => { if (text) out.push({ text: text.toLowerCase() }); text = '' }
    while (i < wording.length && !(inside && (wording[i] === '|' || wording[i] === '>'))) {
      if (wording[i] === '{') {
        const m = /^\{(\w+):(\w+)\}/.exec(wording.slice(i)); if (!m) throw new Error(`Bad slot in "${wording}"`)
        flush(); out.push({ slot: m[1], rule: m[2] }); i += m[0].length
      } else if (wording[i] === '<') {
        const any: Node[][] = []; flush()
        do { i++; any.push(read(true)) } while (wording[i] === '|')
        if (wording[i] !== '>') throw new Error(`"<" is not closed in "${wording}"`)
        out.push({ any }); i++
      } else text += wording[i++]
    }
    flush(); return out
  }
  return read(false)
}

/** The order in which something is said about a card makes no difference. */
const sorted = (value: unknown) => JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))

export class Grammar {
  private rules = new Map<string, Way[]>()
  private ways(rule: string) { return this.rules.get(rule) ?? this.rules.set(rule, []).get(rule)! }
  /** Adds wordings that all mean the same. */
  add(rule: string, wordings: string | string[], build: Build) { for (const w of [wordings].flat()) this.ways(rule).push({ nodes: compile(w), build }) }
  /** Adds something that is easier to say as a regular expression, such as a number. */
  sign(rule: string, sign: RegExp, build: (m: RegExpExecArray) => unknown) { this.ways(rule).push({ sign: new RegExp(sign, 'y'), build }) }
  /** Rules that are used but have no wording, which is always a mistake. */
  missing(): string[] {
    const used = new Set<string>(), look = (l: Node[]) => { for (const n of l) if ('slot' in n) used.add(n.rule); else if ('any' in n) n.any.forEach(look) }
    for (const w of [...this.rules.values()].flat()) if ('nodes' in w) look(w.nodes)
    return [...used].filter(r => !this.rules.has(r))
  }

  read(rule: string, text: string): Reading {
    const low = text.toLowerCase(), known = new Map<string, Found[]>(); let far = 0
    const follow = (nodes: Node[], k: number, at: number, slots: Slots, done: (end: number, slots: Slots) => void): void => {
      if (at > far) far = at
      if (k === nodes.length) return done(at, slots)
      const n = nodes[k]
      if ('text' in n) { if (low.startsWith(n.text, at)) follow(nodes, k + 1, at + n.text.length, slots, done) }
      else if ('any' in n) for (const one of n.any) follow(one, 0, at, slots, (end, s) => follow(nodes, k + 1, end, s, done))
      else for (const f of find(n.rule, at)) follow(nodes, k + 1, f.end, { ...slots, [n.slot]: f.value }, done)
    }
    const busy = new Set<string>()
    const find = (name: string, at: number): Found[] => {
      const key = `${name} ${at}`, old = known.get(key); if (old) return old
      if (busy.has(key)) throw new Error(`The rule "${name}" begins with itself`)
      const out: Found[] = [], seen = new Set<string>(); busy.add(key)
      const add = (end: number, value: unknown) => { const id = `${end} ${sorted(value)}`; if (value !== undefined && !seen.has(id)) { seen.add(id); out.push({ end, value }) } }
      const all: Found[] = []
      for (const w of this.rules.get(name) ?? []) {
        if ('nodes' in w) follow(w.nodes, 0, at, {}, (end, s) => { all.push({ end, value: w.build(s) }) })
        else { w.sign.lastIndex = at; const m = w.sign.exec(text); if (m) all.push({ end: at + m[0].length, value: w.build(m) }) }
      }
      for (const f of all) add(f.end, f.value)
      busy.delete(key); known.set(key, out); return out
    }
    const whole = find(rule, 0).filter(f => f.end === text.length)
    return whole.length === 1 ? { ok: true, value: whole[0].value } : { ok: false, why: whole.length ? 'ambiguous' : 'unknown', at: whole.length ? text.length : far }
  }
}
