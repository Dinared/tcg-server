import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checksum, isPicture, place, safePath } from '../server/lackeyFiles.ts'
import { parseCards, parseDeck, parsePacks, parseSetList, parseStart, parseUninstall, parseUpdateList } from '../shared/lackey/files.ts'
import { parsePluginInfo } from '../shared/lackey/plugininfo.ts'
import { decode } from '../shared/lackey/text.ts'

test('checksum ignores line ends and counts bytes as signed', () => {
  assert.equal(checksum(Buffer.from('AB')), 65 + 66 - 1)
  assert.equal(checksum(Buffer.from('A\r\nB\n')), 65 + 66 - 1)
  assert.equal(checksum(Buffer.from([255, 128])), -1 - 128 - 1)
  assert.equal(checksum(Buffer.alloc(1_000_000, 127)), 126_999_999 % 100_000_000)
  assert.equal(checksum(Buffer.alloc(0)), -1)
})
test('update lists may use any line ending and all three picture sources', () => {
  for (const end of ['\r\n', '\n', '\r']) {
    const l = parseUpdateList(['Game\t01-02-26', 'plugins/g/a.txt\thttp://x/a.txt\t-12', 'plugins\\g\\b.txt\thttp://x/b b.txt', '', 'CardGeneralURLs:\t\t', 'http://x/img', 'CardURLFiles:', 'plugins/g/more.txt', 'CardImageURLs:', 'S/1.jpg\thttp://y/1.jpg'].join(end))
    assert.deepEqual([l.name, l.date], ['Game', '01-02-26'])
    assert.deepEqual(l.files, [{ dest: 'plugins/g/a.txt', url: 'http://x/a.txt', sum: -12 }, { dest: 'plugins/g/b.txt', url: 'http://x/b b.txt', sum: null }])
    assert.deepEqual([l.generalUrls, l.urlFiles, l.imageUrls], [['http://x/img/'], ['plugins/g/more.txt'], [['S/1.jpg', 'http://y/1.jpg']]])
  }
  assert.throws(() => parseUpdateList('<html><body>Not found</body></html>'))
})
test('listed files cannot leave their folder', () => {
  for (const p of ['../x.txt', 'plugins/../../x.txt', 'plugins/g/../../../x.txt', 'plugins\\..\\..\\x.txt', '/etc/passwd', 'secure/Preferences.txt', 'plugins/g/run.exe', 'plugins/g/a.txt\0.txt', 'LackeyCCG.exe', 'plugins/x.txt']) assert.equal(place(p), null, p)
  assert.deepEqual(place('plugins/G/sets/SetImages/BS/A.JPG'), { kind: 'image', path: 'bs/a.jpg' })
  assert.deepEqual(place('images/zonebackgrounds/z.jpg'), { kind: 'file', path: '_shared/images/zonebackgrounds/z.jpg' })
  assert.equal(safePath('a//./b'), 'a/b')
})
test('plugininfo with stray tags, comments and misspellings', () => {
  const i = parsePluginInfo(`<plugin>
    <deckzone><label>Deck</label><shuffle>yes</shuffle><gamezonetoloadto>Library</gamezonetoloadto></deckzone>
    <gamezone><label>Deck</label><visibletoowner>no</visibletoowner></gamezone></gamezone>
    <gamezone><label>Hand &amp; more</label><visibletoowner>yes</visibletoowner></gamezone>
    // <gamezone><label>Off</label></gamezone>
    <generalfunction><label>Back</label><kind>PEREVIOUSTURN</kind></generalfunction>
    <generalfunction><label>Mill</label><kind>TRANSFERCARD</kind><sourcezone>Deck</sourcezone></generalfunction>
    <cardfunction><label>Hurt</label><kind>ADDCOUNTERRED</kind></cardfunction><cardfunction></cardfunction>
    <definition><kind>REUSECARDIMAGES</kind></definition></plugin>`)
  assert.deepEqual(i.zones.map(z => z.label), ['Deck', 'Hand & more'])
  assert.deepEqual(i.deckZones, [{ label: 'Deck', loadsTo: 'Deck', shuffle: true }])
  assert.equal(i.actions[0].kind, 'PREVIOUSTURN'); assert.equal(i.actions[1].options?.sourcegamezone, 'Deck')
  assert.deepEqual([i.cardActions.length, i.cardActions[0].kind, i.cardActions[0].color], [1, 'ADDCOUNTER', 'red'])
  assert.equal(i.definitions.REUSECARDIMAGES, 'yes'); assert.equal(i.warnings.length, 1)
})
test('the old plugininfo format', () => {
  const i = parsePluginInfo('PLAYERSTAT0:"Life"\t20\rSUPERZONE0:"Deck"\t0\t0\rZONE0:"Deck"\t0\t0\rZONE1:"Hand"\t1\t0\rPHASE0:"Untap"\rGENERALFUNCTION0:"DRAWCARD"\t"Draw"\t1\rCARDFUNCTION0:"TURNOVER"\t"Flip"\t1\t5\t9\rISYOURFACEDOWNVISIBLE:"yes"')
  assert.equal(i.format, 'legacy')
  assert.deepEqual(i.playerStats, [{ label: 'Life', initial: 20 }]); assert.deepEqual(i.zones[1], { label: 'Hand', owner: true, others: false, shared: false })
  assert.deepEqual(i.cardActions[0], { kind: 'TURNOVER', label: 'Flip', button: true, x: 5, y: 9 }); assert.equal(i.definitions.ISYOURFACEDOWNVISIBLE, 'yes')
})
test('card data reads the first three columns by place', () => {
  const { cards } = parseCards('Card\tExpansion\tPic\tType\tText\r\nA\tS1\tf,b.png\tUnit\tHi\r\n\r\nB\tS2\t1.jpg\r\n')
  assert.deepEqual(cards, [{ name: 'A', set: 'S1', faces: ['f', 'b.png'], fields: { Type: 'Unit', Text: 'Hi' } }, { name: 'B', set: 'S2', faces: ['1.jpg'], fields: {} }])
})
test('decks, as files and as plain lists', () => {
  const d = parseDeck('<deck version="0.8"><meta><game>pokemon</game></meta><superzone name="Deck"><card><name id="BS_1">A &amp; B</name><set>BS</set></card><card><name id="BS_1">A &amp; B</name><set>BS</set></card></superzone></deck>')
  assert.deepEqual(d.zones, [{ name: 'Deck', cards: [{ name: 'A & B', set: 'BS', image: 'BS_1', count: 2 }] }])
  assert.deepEqual(parseDeck('4 Bolt\n2x Forest\nSideboard:\n1\tX-Ray').zones.map(z => [z.name, z.cards.map(c => `${c.count} ${c.name}`)]), [['Deck', ['4 Bolt', '2 Forest']], ['Sideboard', ['1 X-Ray']]])
  assert.throws(() => parseDeck('nothing here'))
})
test('packs in both formats, set lists, start and uninstall files', () => {
  assert.deepEqual(parsePacks('<pack><packtitle>P</packtitle><chance><prob>3</prob><kind><qty>2</qty><crit><field>Rarity</field><eval>IS</eval><data>C</data></crit></kind></chance></pack>')[0].chances, [{ weight: 3, parts: [{ count: 2, rules: [{ field: 'Rarity', test: 'IS', data: 'C' }] }] }])
  const [old] = parsePacks('PACKNAME: "Boost"\nIMAGENAME: "b"\n2\n5\tIGNOREDOUBLES\t2\tSet IS "Pre"\tRarity DOESNTCONTAIN  "Un"\n0\tIGNOREDOUBLES\t1\tSet IS "Pre"\n')
  assert.deepEqual([old.title, old.image, old.doubles, old.chances[0].parts], ['Boost', 'b', false, [{ count: 5, rules: [{ field: 'Set', test: 'IS', data: 'Pre' }, { field: 'Rarity', test: 'DOESNTCONTAIN', data: 'Un' }] }]])
  assert.deepEqual(parseSetList('2\na.txt\nb.txt\n\n1\nAll\n2\nX\nY'), { files: ['a.txt', 'b.txt'], formats: [{ label: 'All', sets: ['X', 'Y'] }] })
  assert.deepEqual(parseSetList('1\na.txt'), { files: ['a.txt'], formats: [] })
  assert.deepEqual(parseStart('<table><card><id>7</id><owner>PLAYER1</owner><x>1</x><y>2</y></card></table>'), [{ id: 7, owner: 'PLAYER1', x: 1, y: 2 }])
  assert.deepEqual(parseUninstall('<uninstall><removepath>a<removepath><removepath>b</removepath></uninstall>')?.paths, ['a', 'b'])
  assert.equal(parseUninstall('<html></html>'), null)
})
test('old encodings and picture content', () => {
  assert.equal(decode(Buffer.from([0xef, 0xbb, 0xbf, 0x50, 0x6f, 0x6b, 0xc3, 0xa9])), 'Poké'); assert.equal(decode(Buffer.from([0x50, 0x6f, 0x6b, 0xe9])), 'Poké')
  assert.ok(!isPicture(Buffer.from('1.2.3.4 whatever, repeated to be long enough to be taken for something real'))); assert.ok(isPicture(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(99)])))
})
test('parts of a deck without a zone in the game get a pile of their own', () => {
  const i = parsePluginInfo('SUPERZONE0:"Deck"\t0\t0\nSUPERZONE1:"Starting Company"\t1\t0\nZONE0:"Hand"\t1\t0\nZONE1:"Deck"\t0\t0\n')
  assert.deepEqual(i.deckZones.map(d => d.loadsTo), ['Deck', 'Starting Company']); assert.deepEqual(i.zones.at(-1), { label: 'Starting Company', owner: true, others: false, shared: false }); assert.equal(i.zones.length, 3)
})
