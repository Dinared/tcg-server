export type Entry = { id: string, text: string }

const title = 'Magic: The Gathering Comprehensive Rules'
const effectiveDate = /^These rules are effective as of ([A-Z][a-z]+ \d{1,2}, \d{4})\.$/
const ruleLine = /^(\d+\.\s+|\d{3}\.\d+[a-z]*\.?\s+)(.+)$/

export function parseRules(source: string): { effective: string, rules: Entry[], glossary: Entry[] } {
  const lines = source.split(/\r\n?|\n/).map(line => line.trim())
  const header = lines.findIndex(Boolean)
  const date = lines.slice(header + 1).find(Boolean)?.match(effectiveDate)
  if (lines[header] !== title || !date) throw new Error('Expected the Magic comprehensive rules title and effective date')

  // The table of contents repeats the numbered headings and the two closing section names.
  const contents = lines.indexOf('Contents')
  const glossaryStart = lines.lastIndexOf('Glossary')
  const credits = lines.indexOf('Credits', glossaryStart + 1)
  const rulesStart = contents < 0 ? lines.findIndex(line => ruleLine.test(line)) : lines.indexOf('Credits', contents + 1) + 1
  if (rulesStart <= header || (contents >= 0 && rulesStart <= contents) || glossaryStart <= rulesStart || credits <= glossaryStart) {
    throw new Error('Expected numbered rules followed by the Glossary and Credits')
  }

  const rules: Entry[] = []
  const ruleIds = new Set<string>()
  let entry: Entry | undefined
  for (const line of lines.slice(rulesStart, glossaryStart)) {
    const match = line.match(ruleLine)
    if (match) {
      if (entry) entry.text = entry.text.trimEnd()
      const id = match[1].trimEnd().replace(/\.$/, '')
      if (ruleIds.has(id)) throw new Error(`Duplicate Magic rule ${id}`)
      ruleIds.add(id)
      entry = { id, text: match[2] }
      rules.push(entry)
    } else if (entry) entry.text += `\n${line}`
    else if (line) throw new Error('Expected a numbered rule at the start of the rules section')
  }
  if (entry) entry.text = entry.text.trimEnd()
  if (!rules.some(rule => rule.id.includes('.'))) throw new Error('Expected numbered rules in the rules section')

  const glossary: Entry[] = []
  const glossaryIds = new Set<string>()
  const definitions = lines.slice(glossaryStart + 1, credits).join('\n').trim()
  for (const block of definitions.split(/\n\n+/)) {
    const [id, ...description] = block.split('\n')
    if (!id || !description.length) throw new Error('Expected glossary terms with definitions')
    if (glossaryIds.has(id)) throw new Error(`Duplicate Magic glossary term ${id}`)
    glossaryIds.add(id)
    glossary.push({ id, text: description.join('\n') })
  }

  return { effective: date[1], rules, glossary }
}
