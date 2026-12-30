/** Run node tools/magicrules.ts --help for examples. */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseRules } from './magicRulesParser.ts'
import { indexRules } from './magicRulesSearch.ts'

const page = 'https://magic.wizards.com/en/rules'
const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'tcg-server', 'MagicCompRules.txt')
const usage = `node tools/magicrules.ts [--json] [--update] [--refs] <number or phrase>
  702.2            Show a rule and its subrules
  "combat damage"  Search the glossary and rules
  --refs 702.2     Find entries citing this exact number
  --update         Refresh the local copy from ${page}`

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
  return response.text()
}

export async function loadRules(file: string, update: boolean, get = download) {
  if (!update && existsSync(file)) return parseRules(readFileSync(file, 'utf8'))
  const html = await get(page)
  const link = html.match(/href=["'](https:\/\/media\.wizards\.com\/[^"'<>]*MagicCompRules[^"'<>]*\.txt(?:\?[^"'<>]*)?)["']/i)
  if (!link) throw new Error(`Could not find the Comprehensive Rules TXT link at ${page}`)
  const source = await get(new URL(link[1]).href)
  const book = parseRules(source)
  // A failed refresh must leave the previous edition available for offline use.
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  try {
    writeFileSync(temp, source)
    renameSync(temp, file)
  } finally { rmSync(temp, { force: true }) }
  return book
}

async function main(args: string[]) {
  const { values: { help, update, refs, json }, positionals } = parseArgs({
    args, allowPositionals: true, options: {
      help: { type: 'boolean', short: 'h' }, update: { type: 'boolean', default: false },
      refs: { type: 'boolean' }, json: { type: 'boolean' },
    },
  })
  if (help) return console.log(usage)
  const query = positionals.join(' ').trim()
  if ((!query && !update) || (refs && !/^(?:[1-9]|[1-9]\d{2}(?:\.\d+[a-z]*)?)\.?$/i.test(query)))
    throw new Error(usage)
  const book = await loadRules(cache, update)
  const index = indexRules(book)
  const results = !query ? [] : refs ? index.refs(query.toLowerCase()) : index.search(query)
  if (json) console.log(JSON.stringify({ effective: book.effective, source: page, results }))
  else {
    console.log(`Magic Comprehensive Rules · ${book.effective} · ${page}`)
    for (const { id, text } of results) console.log(`\n${id}  ${text}`)
    if (query && !results.length) console.log('No matches.')
  }
}

if (import.meta.main) main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
