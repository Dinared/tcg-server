import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { CardDb } from '../server/cardDb.ts'
import { deckZone, Editor, openPack } from '../server/editor.ts'
import type { Fronts } from '../server/fronts.ts'
import type { Plugin, Plugins } from '../server/plugins.ts'
import { type CardRow, type Pack, parseDeck, writeDeck, writeList } from '../shared/lackey/files.ts'

const row = (name: string, set: string, image: string, fields: Record<string, string> = {}): CardRow => ({ name, set, faces: [image], fields }) as CardRow
async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'editor-')), files = join(dir, 'files'), own = join(dir, 'own'), db = new CardDb(join(dir, 'cards.db'))
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }) }); mkdirSync(join(files, 'decks'), { recursive: true })
  await db.replace('p', '1', [
    row('Sudden Spark', 'LEA', 'bolt1', { Type: 'Instant', Cost: '1', Rarity: 'C' }), row('Sudden Spark', 'M10', 'bolt2', { Type: 'Instant', Cost: '1', Rarity: 'C' }), row('Cloud Spirit', 'M10', 'air', { Type: 'Creature - Elemental', Cost: '5', Power: '4', Rarity: 'U' }),
    row('Swampgoyle', 'FUT', 'goyf', { Type: 'Creature - Bogoyle', Cost: '2', Power: '*', Rarity: 'R', Marks: 'notInPacks' }), row("Ærathi's & <Sons>", 'M10', 'sons', { Type: 'Creature', Cost: '12', Power: '10', Rarity: 'C' }), row('Blademutt V (SSH)', 'SSH', 'SSH_138', { Type: 'Pokemon', Number: '138' }), row('Blademutt V (CEL)', 'CEL', 'CEL_16', { Type: 'Pokemon', Number: '16' }),
  ])
  const pack: Pack = { title: 'M10', doubles: false, common: [{ field: 'Set', test: 'IS', data: 'M10' }], chances: [{ weight: 1, parts: [{ count: 1, rules: [{ field: 'Type', test: 'CONTAINS', data: 'Creature' }] }, { count: 2, rules: [{ field: 'Type', test: 'DOESNTCONTAIN', data: 'Elemental' }] }] }] }
  const p = { id: 'p', data: { formats: [{ label: 'Core', sets: ['M10'] }], packs: [{ title: 'Heading', doubles: false, common: [], chances: [] }, pack], info: { deckZones: [{ label: 'Deck' }, { label: 'Command' }, { label: 'Sideboard' }] } } } as unknown as Plugin
  const editor = new Editor({ folder: (_: string, part: string) => (part === 'decks' ? own : files) } as unknown as Plugins, db, { front: (c: { name: string }) => ({ url: '', name: c.name, text: '' }) } as unknown as Fronts)
  return { db, editor, p, pack, files, own }
}
test('any column can be searched, compared and left out', async t => {
  const { db } = await setup(t), names = (q: string, o = {}) => db.search('p', q, 0, 60, o).cards.map(c => c.name).sort().join()
  assert.equal(names('cost>=5'), "Cloud Spirit,Ærathi's & <Sons>"); assert.equal(names('power>3'), "Cloud Spirit,Ærathi's & <Sons>"); assert.equal(names('type:creature -rarity:c'), 'Cloud Spirit,Swampgoyle')
  assert.equal(names('rarity=u'), 'Cloud Spirit'); assert.equal(names('type:"creature - b"'), 'Swampgoyle'); assert.equal(names('cost>=x'), names('cost>=x')); assert.equal(names('-type:creature blademutt'), 'Blademutt V (CEL),Blademutt V (SSH)')
  assert.equal(db.search('p', 'spark').total, 2); assert.equal(db.search('p', 'spark', 0, 60, { one: true }).total, 1); assert.equal(db.search('p', 'name="sudden spark"').total, 2); assert.equal(names('spark', { sets: ['M10'] }), 'Sudden Spark')
  for (const odd of ['"', '-', '-"', 'x:', "a:'", 'nope>=3', 'type:%', '-:', ')(', 'cost<']) db.search('p', odd, 0, 60, { one: true })
  assert.deepEqual(db.illegal('p', ['Sudden Spark', 'Swampgoyle'], { sets: ['M10'] }), ['Swampgoyle']); assert.deepEqual(db.columns('p').find(c => c.name === 'Rarity')?.values, ['C', 'R', 'U'])
})
test('a deck comes back the same after writing it', async t => {
  const { editor, p } = await setup(t), deck = { game: 'p', zones: [{ name: 'Deck', cards: [{ name: "Ærathi's & <Sons>", set: 'M10', image: 'sons', count: 2 }, { name: 'Sudden Spark', set: 'LEA', image: 'bolt1', count: 1 }] }, { name: 'Command', cards: [] }] }, text = writeDeck(deck)
  assert.match(text, /^\t\t<card><name id="bolt1">Sudden Spark<\/name><set>LEA<\/set><\/card>$/m); assert.match(text, /<superzone name="Command">/)
  const got = editor.read(p, text); assert.deepEqual(got.missing, []); assert.deepEqual(got.zones[0].cards.map(l => [l.n, l.card.image, l.card.set]), [[2, 'sons', 'M10'], [1, 'bolt1', 'LEA']])
  assert.equal(parseDeck(text).zones[0].cards[0].name, "Ærathi's & <Sons>"); assert.equal(writeList(deck), "2 Ærathi's & <Sons>\n1 Sudden Spark")
})
test('lists from other programs are understood', async t => {
  const { editor, p } = await setup(t), read = (text: string) => { const d = editor.read(p, text); return [...d.zones.map(z => `${z.name}: ${z.cards.map(l => `${l.n} ${l.card.image}`).join(', ')}`), ...d.missing.map(m => `? ${m}`)] }
  assert.deepEqual(read('Commander\n1 Swampgoyle (FUT) 153\n\nDeck\n4x Sudden Spark (LEA) 161\n1 Cloud Spirit\n\nSideboard\n2 Sudden Spark (M10) 146'), ['Command: 1 goyf', 'Deck: 4 bolt1, 1 air', 'Sideboard: 2 bolt2'])
  assert.deepEqual(read('4 Sudden Spark\nSB: 1 Cloud Spirit\n1 Nothing Like It'), ['Deck: 4 bolt2', 'Sideboard: 1 air', '? Nothing Like It'])
  assert.deepEqual(read('Pokémon: 3\n2 Blademutt V SSH 138\n1 Blademutt V CEL 16'), ['Deck: 2 SSH_138, 1 CEL_16'])
  assert.throws(() => read('nothing here')); assert.throws(() => read(Array(60).fill('999 Cloud Spirit').join('\n')), /at most/)
  assert.equal(deckZone('Commander', ['Deck', 'Command']), 'Command'); assert.equal(deckZone('Creatures', ['Deck', 'Command']), undefined)
})
test('booster packs follow their rules', async t => {
  const { db, editor, p, pack } = await setup(t)
  for (let i = 0; i < 40; i++) { const { cards, short } = openPack(db, 'p', pack), names = cards.map(c => c.name); assert.ok(cards.every(c => c.set === 'M10')); assert.match(cards[0].fields.Type, /Creature/); assert.equal(new Set(names).size, names.length); assert.ok(!names.slice(1).includes('Cloud Spirit')); assert.equal(cards.length + short, 3) }
  // All cards of a set marked as not in packs: the mark is ignored.
  assert.equal(openPack(db, 'p', { ...pack, common: [{ field: 'Set', test: 'IS', data: 'FUT' }, { field: 'Marks', test: 'DOESNTCONTAIN', data: 'notInPacks' }] }).cards[0].name, 'Swampgoyle')
  assert.equal(openPack(db, 'p', { ...pack, doubles: true }).cards.length, 3); assert.throws(() => editor.pack(p, 'Heading')); assert.deepEqual(editor.info(p).packs.map(k => k.open), [false, true])
})
test('only decks of the plugin can be read', async t => {
  const { editor, p, files } = await setup(t); writeFileSync(join(files, 'decks/a.dek'), 'one'); assert.deepEqual(editor.list(p), { plugin: ['a.dek'] }); assert.equal(editor.file(p, 'a.dek'), 'one')
  assert.equal(editor.file(p, '../../../cards.db'), null)
})
test('decks of the host are listed beside those of the plugin', async t => {
  const { editor, p, files, own } = await setup(t); mkdirSync(own); writeFileSync(join(own, 'mine.dek'), 'mine'); writeFileSync(join(files, 'decks', 'theirs.dek'), 'theirs')
  assert.deepEqual(editor.list(p), { plugin: ['mine.dek', 'theirs.dek'] }); assert.equal(editor.file(p, 'mine.dek'), 'mine'); assert.equal(editor.file(p, 'theirs.dek'), 'theirs'); assert.equal(editor.file(p, '../cards.db'), null)
})
