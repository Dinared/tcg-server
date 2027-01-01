import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { loadRules } from '../tools/magicrules.ts'
import { parseRules, type Entry } from '../tools/magicRulesParser.ts'
import { indexRules } from '../tools/magicRulesSearch.ts'

// Invented entries keep these checks independent of the published edition.
const source = `Magic: The Gathering Comprehensive Rules
These rules are effective as of January 1, 2026.

Contents
1. Workshop
100. Parts
Glossary
Credits
1. Workshop

100. Parts

100.2. Blue gears
Example: A small wheel.
Another line.

100.2a One tooth.
100.2b Two teeth.
100.2c Three teeth.
100.2z. Last gear.
100.2aa Spare gear.
100.20 A blue box of gears.
101. Assembly
101.1. See rules 100.2a–c and 100.2b.
101.2. See rule 100.2 and section 1.

Glossary

Blue Gears
1. A spare part.
2. See rule 100.2.

Wheel
See rule 100.

Credits
A. Writer`
const ids = (entries: Entry[]) => entries.map(e => e.id)
const book = parseRules('\ufeff' + source.replaceAll('\n', '\r\n'))
const index = indexRules(book)

test('rule lookup keeps examples, descendants and irregular punctuation', () => {
  assert.equal(book.effective, 'January 1, 2026')
  assert.deepEqual(ids(index.search('100.2')), ['100.2', '100.2a', '100.2b', '100.2c', '100.2z', '100.2aa'])
  assert.deepEqual(ids(index.search('100.2AA')), ['100.2aa'])
  assert.equal(index.search('100.2')[0].text, 'Blue gears\nExample: A small wheel.\nAnother line.')
  assert.deepEqual(ids(index.search('100.20')), ['100.20'])
  assert.deepEqual(ids(index.search('100.99')), [])
})

test('phrase search ranks the glossary first and preserves multiple definitions', () => {
  const matches = index.search('blue GEARS')
  assert.deepEqual(ids(matches), ['Blue Gears', '100.2'])
  assert.match(matches[0].text, /2\. See rule/)
})

test('reverse references distinguish descendants and expand abbreviated ranges once', () => {
  assert.deepEqual(ids(index.refs('100.2')), ['101.2', 'Blue Gears'])
  for (const suffix of ['a', 'b', 'c']) assert.deepEqual(ids(index.refs('100.2' + suffix)), ['101.1'])
  assert.deepEqual(ids(index.refs('100')), ['Wheel'])
  assert.deepEqual(ids(index.refs('1')), ['101.2'])
})

test('first lookup follows the TXT link and a failed refresh preserves offline search', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'magic-rules-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'cache', 'rules.txt')
  const page = '<a href="https://media.wizards.com/2099/downloads/MagicCompRules 20990101.txt">TXT</a>'
  const get = async (url: string) => {
    if (url === 'https://magic.wizards.com/en/rules') return page
    assert.equal(url, 'https://media.wizards.com/2099/downloads/MagicCompRules%2020990101.txt')
    return source
  }
  assert.deepEqual(await loadRules(file, false, get), book)
  await assert.rejects(loadRules(file, true, async () => page))
  assert.deepEqual(await loadRules(file, false, async () => assert.fail('went online')), book)
})
