/** Lackey files come from many hands: old encodings, any line ending, and XML that is not quite XML. */
export function decode(bytes: Uint8Array): string {
  let s: string
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { s = new TextDecoder('windows-1252').decode(bytes) }
  return s.replace(/^\uFEFF/, '')
}
export const lines = (s: string) => s.split(/\r\n|\r|\n/)

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const unescape = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
})
/** Drops lines that are comments. A `//` inside a line is left alone: it is usually a web address. */
export const uncomment = (s: string) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/^[ \t]*\/\/.*$/gm, '')

export interface Block { tag: string; body: string; attributes: string }
/** All `<tag>…</tag>` blocks in order. Stray closing tags are ignored; a missing or misspelt closing tag ends at the next opening one. */
export function blocks(s: string, ...tags: string[]): Block[] {
  const out: Block[] = [], open = new RegExp(`<(${tags.join('|')})(\\s[^>]*)?>`, 'gi')
  for (let m = open.exec(s); m; m = open.exec(s)) {
    const rest = s.slice(open.lastIndex), end = rest.search(new RegExp(`</${m[1]}\\s*>`, 'i')), next = rest.search(new RegExp(`<${m[1]}(\\s[^>]*)?>`, 'i'))
    const stop = end >= 0 && (next < 0 || end < next) ? end : next >= 0 ? next : end >= 0 ? end : rest.length
    out.push({ tag: m[1].toLowerCase(), body: rest.slice(0, stop), attributes: m[2] ?? '' })
    open.lastIndex += stop
  }
  return out
}
export const values = (s: string, tag: string) => blocks(s, tag).map(b => unescape(b.body.replace(/<[^>]*$/, '')).trim())
export const value = (s: string, tag: string): string | undefined => values(s, tag)[0]
export const yes = (s: string | undefined) => /^(yes|y|true|1)$/i.test(s ?? '')
