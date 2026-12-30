import type { Entry } from './magicRulesParser.ts'

const ruleId = /^[1-9]\d{2}(?:\.\d+[a-z]*)?$/
const sectionId = /^[1-9]$/
const dottedReference = /\b([1-9]\d{2}\.\d+[a-z]*)(?:\s*[-–—]\s*([1-9]\d{2}\.\d+[a-z]*|\d+[a-z]*|[a-z]+))?\b/gi
const headingReferences = /\b(?:rules?|sections?)\s+\d+(?:\.\d+[a-z]*)?(?:(?:,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+)\d+(?:\.\d+[a-z]*)?)*/gi

function normalizedId(id: string): string {
  return id.trim().toLowerCase().replace(/\.$/, '')
}

function words(text: string): string {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? ''
}

function containsPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `)
}

function containsRule(parent: string, child: string): boolean {
  if (parent === child) return true
  if (sectionId.test(parent)) return child.startsWith(parent)
  if (!parent.includes('.')) return child.startsWith(`${parent}.`)
  return /^\d+\.\d+$/.test(parent) &&
    child.startsWith(parent) && /^[a-z]+$/.test(child.slice(parent.length))
}

function endOfRange(start: string, end: string): string {
  if (end.includes('.')) return end
  if (/^[a-z]+$/.test(end)) return start.replace(/[a-z]*$/, end)
  return `${start.split('.')[0]}.${end}`
}

export function indexRules(book: { rules: Entry[]; glossary: Entry[] }): {
  search(query: string): Entry[]
  refs(id: string): Entry[]
} {
  const rules = book.rules.map(entry => ({ entry, id: normalizedId(entry.id) }))
  const positions = new Map(rules.map(({ id }, position) => [id, position]))
  const entries = [...book.rules, ...book.glossary].map(entry => ({
    entry, name: words(entry.id), body: words(entry.text),
  }))
  const references = new Map<string, Entry[]>()

  for (const { entry } of entries) {
    const targets = new Set<string>()
    for (const [, first, last] of entry.text.toLowerCase().matchAll(dottedReference)) {
      targets.add(first)
      if (!last) continue
      const end = endOfRange(first, last)
      targets.add(end)
      const from = positions.get(first)
      const to = positions.get(end)
      if (from === undefined || to === undefined) continue
      const hasLetter = /[a-z]$/.test(first)
      for (const { id } of rules.slice(from + 1, to)) {
        if (id.includes('.') && /[a-z]$/.test(id) === hasLetter) targets.add(id)
      }
    }
    for (const [list] of entry.text.matchAll(headingReferences)) {
      for (const [id] of list.matchAll(/\d+(?:\.\d+[a-z]*)?/gi)) {
        targets.add(id.toLowerCase())
      }
    }
    for (const id of targets) {
      if (!positions.has(id)) continue
      const sources = references.get(id)
      if (sources) sources.push(entry)
      else references.set(id, [entry])
    }
  }

  return {
    search(query) {
      const id = normalizedId(query)
      if (ruleId.test(id) || sectionId.test(id)) {
        return rules.filter(rule => containsRule(id, rule.id)).map(rule => rule.entry)
      }

      const phrase = words(query)
      if (!phrase) return []
      const matches: { entry: Entry; score: number }[] = []
      for (const { entry, name, body } of entries) {
        const score = name === phrase ? 4
          : containsPhrase(name, phrase) ? 3
          : body.startsWith(`${phrase} `) || body === phrase ? 2
          : containsPhrase(body, phrase) ? 1 : 0
        if (score) matches.push({ entry, score })
      }
      return matches.sort((a, b) => b.score - a.score).map(({ entry }) => entry)
    },
    refs(id) {
      return references.get(normalizedId(id))?.slice() ?? []
    },
  }
}
