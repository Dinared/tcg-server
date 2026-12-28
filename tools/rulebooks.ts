/**
 *   node tools/rulebooks.ts      writes docs/rulebooks.md, the list of all rulebooks and their rules
 *   node tools/rulebooks.ts data/records/<table>.jsonl [words]      why things happened by themselves at a recorded table, or only runs with these words
 * A recording knows hidden cards: do not read one while its game goes on.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readOurs } from '../server/ours.ts'
import { catalog } from '../server/rules/catalog.ts'
import { readable, type TraceRun } from '../server/rules/rulebook.ts'

const [file, ...words] = process.argv.slice(2), ROOT = join(import.meta.dirname, '..')
if (!file) { writeFileSync(join(ROOT, 'docs/rulebooks.md'), catalog(readOurs(join(ROOT, 'plugins')))); console.log('Written: docs/rulebooks.md') }
else for (const line of readFileSync(file, 'utf8').split('\n')) if (line.includes('"what":"rules"')) {
  const { at, runs } = JSON.parse(line) as { at: string; runs: TraceRun[] }, want = words.join(' ').toLowerCase()
  const texts = runs.map(r => readable([r]).join('\n')).filter(t => t.toLowerCase().includes(want)); if (texts.length) console.log(`${at}\n${texts.join('\n')}\n`)
}
