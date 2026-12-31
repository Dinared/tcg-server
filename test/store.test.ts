import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test, type TestContext } from 'node:test'
import { CardDb } from '../server/cardDb.ts'
import { Downloads, HttpError, PRIORITY } from '../server/downloads.ts'
import { checksum } from '../server/lackeyFiles.ts'
import { Plugins } from '../server/plugins.ts'
import { scryfall } from '../plugins/magic/pictures.ts'

const picture = (tag: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(tag.padEnd(80, '.'))])
/** A pretend plugin site that writes down what is asked for. */
const site = { files: new Map<string, Buffer | number>(), asked: [] as string[], open: 0, most: 0, delay: 5 }
const web = createServer((req, res) => {
  const path = decodeURIComponent(req.url!); site.asked.push(path); site.most = Math.max(site.most, ++site.open)
  setTimeout(() => { site.open--; const f = site.files.get(path); if (Buffer.isBuffer(f)) res.end(f); else { res.statusCode = f ?? 404; res.end('sorry') } }, site.delay)
})
await new Promise<void>(ok => web.listen(0, '127.0.0.1', ok))
after(() => web.close())
const base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`

const INFO = '<plugin><gamezone><label>Deck</label></gamezone><deckzone><label>Deck</label></deckzone></plugin>'
function publish(files: Record<string, string>, extra: string[] = [], sums: Record<string, number> = {}) {
  const rows = Object.entries(files).map(([p, text]) => { site.files.set(`/${p}`, Buffer.from(text)); return `plugins/Test/${p}\t${base}/${p}\t${sums[p] ?? checksum(Buffer.from(text))}` })
  site.files.set('/updatelist.txt', Buffer.from(['Test\t01-01-26', ...rows, 'CardGeneralURLs:', `${base}/img/`, ...extra].join('\n')))
}
const cards = (...names: string[]) => ['Name\tSet\tImageFile\tType\tText', ...names.map(n => `${n}\tS1\t${n}\tUnit\tText of ${n}`)].join('\n')
function setup(t: TestContext, lackey: string | null = null) {
  site.files.clear(); site.asked.length = 0; site.most = 0; site.delay = 5
  const dir = mkdtempSync(join(tmpdir(), 'cards-')), downloads = new Downloads({ retryMs: 10 }); downloads.allowPrivate = true
  const db = new CardDb(join(dir, 'cards.db')), plugins = new Plugins({ dir: join(dir, 'plugins'), downloads, db, lackey })
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  return { dir, downloads, db, plugins, url: `${base}/updatelist.txt`, idle: async () => { while (downloads.running || downloads.waiting) await new Promise(r => setTimeout(r, 5)) } }
}

test('a changed update list makes its new cards appear without a restart', async t => {
  const { plugins, db, url } = setup(t)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant', 'Bee') })
  assert.equal(await plugins.update(url), true)
  assert.equal(db.search('test', 'be').cards[0].name, 'Bee'); assert.equal(db.search('test', 'cat').total, 0)
  site.asked.length = 0
  assert.equal(await plugins.update(url), false); assert.deepEqual(site.asked, ['/updatelist.txt'], 'nothing else is fetched when nothing changed')
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant', 'Bee'), 'sets/b.txt': cards('Cat') }); site.asked.length = 0
  assert.equal(await plugins.update(url), true)
  assert.deepEqual(site.asked, ['/updatelist.txt', '/sets/b.txt'], 'only the new file is fetched')
  assert.equal(db.search('test', 'cat').total, 1); assert.equal(db.search('test', '').total, 3); assert.equal(plugins.installed.get('test')!.pictures.counts().total, 3)
})
test('a broken update leaves the installed version alone', async t => {
  const { plugins, db, url, dir } = setup(t)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant') }); await plugins.update(url)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': '<!DOCTYPE html><html>Buy this domain</html>' }, [], { 'sets/a.txt': 1 })
  await assert.rejects(plugins.update(url), /stays/)
  site.files.set('/sets/a.txt', 404); await assert.rejects(plugins.update(url), /404/)
  publish({ 'plugininfo.txt': '<plugin></plugin>', 'sets/a.txt': cards('Ant', 'New') }); await assert.rejects(plugins.update(url), /no game zones/)
  assert.equal(db.search('test', '').total, 1); assert.match(readFileSync(join(dir, 'plugins/test/files/plugininfo.txt'), 'utf8'), /Deck/); assert.ok(!existsSync(join(dir, 'plugins/test/files.new')))
  assert.match(plugins.status()[0].error!, /no game zones/)
})
test('wrong checksums do not hold back new cards, but may not lose many', async t => {
  const { plugins, db, url } = setup(t), wrong = { 'sets/a.txt': 1 }
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant', 'Bee') }, [], wrong); assert.equal(await plugins.update(url), true)
  assert.equal(await plugins.update(url), false, 'the same file again is no change')
  site.files.set('/sets/a.txt', Buffer.from(cards('Ant', 'Bee', 'Cat'))); assert.equal(await plugins.update(url), true, 'a file that comes later than its list is found')
  assert.equal(db.search('test', 'cat').total, 1)
  site.files.set('/sets/a.txt', Buffer.from(cards('Ant'))); await assert.rejects(plugins.update(url), /only 1 of 3/); assert.equal(db.search('test', '').total, 3)
})
test('plugins survive a restart and removed files disappear', async t => {
  const { plugins, db, url, dir, downloads } = setup(t)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant'), 'sets/b.txt': cards('Bee') }); await plugins.update(url)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant') }); await plugins.update(url)
  assert.equal(db.search('test', '').total, 1)
  const again = new Plugins({ dir: join(dir, 'plugins'), downloads, db }); await again.open()
  assert.equal(again.installed.get('test')!.data.cards.length, 1); assert.equal(db.search('test', 'ant').total, 1)
})
test('pictures come two at a time, most urgent first, and players take turns', async t => {
  const { plugins, url, downloads, idle } = setup(t), names = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'hand', 'table']
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards(...names) }); for (const n of names) site.files.set(`/img/${n}.jpg`, picture(n))
  await plugins.update(url); const p = plugins.installed.get('test')!.pictures, at = (n: string) => `s1/${n}.jpg`
  site.asked.length = 0; site.most = 0; site.delay = 25
  p.wantOnly('A', names.slice(0, 4).map(n => ({ path: at(n), priority: PRIORITY.deck })))
  p.wantOnly('B', [...names.slice(4, 6).map(n => ({ path: at(n), priority: PRIORITY.deck })), { path: at('a4'), priority: PRIORITY.deck }])
  p.want('A', at('hand'), PRIORITY.hand); p.want('B', at('table'), PRIORITY.table)
  await idle()
  const order = site.asked.map(a => a.slice(5, -4))
  assert.equal(site.most, 2); assert.equal(downloads.peak, 2); assert.equal(new Set(order).size, names.length, 'each picture is fetched once'); assert.equal(order.length, names.length)
  assert.deepEqual(order.slice(2, 4), ['table', 'hand'], 'urgent ones overtake everything that has not started')
  assert.deepEqual(order.slice(4, 6), ['a4', 'a3'], 'players take turns: a4 is for both, so B gets it first')
  assert.deepEqual(p.counts(), { total: 8, have: 8, missing: 0 })
})
test('missing pictures are not asked for again, errors are retried, junk is refused', async t => {
  const { plugins, url, idle } = setup(t)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('none', 'busy', 'junk') }); await plugins.update(url)
  const p = plugins.installed.get('test')!.pictures; site.asked.length = 0
  site.files.set('/img/busy.jpg', 500); site.files.set('/img/junk.jpg', Buffer.from('<html>not a picture but quite long, long enough to pass for one</html>'))
  // The site works again once it has answered with an error, however long that takes.
  const mend = (req: IncomingMessage, res: ServerResponse) => { if (req.url!.includes('busy')) { web.off('request', mend); res.on('finish', () => site.files.set('/img/busy.jpg', picture('ok'))) } }
  web.on('request', mend)
  for (const n of ['none', 'busy', 'junk']) p.want('A', `s1/${n}.jpg`, 1)
  await idle(); for (const n of ['none', 'junk']) p.want('A', `s1/${n}.jpg`, 1); await idle()
  assert.equal(site.asked.filter(a => a.includes('none')).length, 1); assert.equal(site.asked.filter(a => a.includes('junk')).length, 1); assert.ok(site.asked.filter(a => a.includes('busy')).length > 1)
  assert.deepEqual(p.counts(), { total: 3, have: 1, missing: 2 })
})
test('what nobody needs any more leaves the queue', async t => {
  const { plugins, url, idle } = setup(t), names = Array.from({ length: 9 }, (_, i) => `c${i}`)
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards(...names) }); await plugins.update(url)
  const p = plugins.installed.get('test')!.pictures; site.asked.length = 0; site.delay = 20
  p.wantOnly('A', names.map(n => ({ path: `s1/${n}.jpg`, priority: 5 }))); p.want('B', 's1/c8.jpg', 5); p.wantOnly('A', [])
  await idle(); assert.ok(site.asked.length <= 3 && site.asked.includes('/img/c8.jpg'))
})
test('pictures are shared with Lackey in both directions without touching what it has', async t => {
  const lackey = mkdtempSync(join(tmpdir(), 'lackey-')); t.after(() => rmSync(lackey, { recursive: true, force: true }))
  const { plugins, url, dir, idle } = setup(t, lackey), theirs = join(lackey, 'plugins/Test/sets/setimages/S1'), ours = join(dir, 'plugins/test/images/s1')
  mkdirSync(join(theirs, 'Sub'), { recursive: true }); writeFileSync(join(theirs, 'Sub/Deep.jpg'), picture('deep')); writeFileSync(join(theirs, 'Old.jpg'), picture('old')); writeFileSync(join(theirs, 'Junk.jpg'), 'x'.repeat(100))
  publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Old', 'New', 'Junk', 'sub/deep') }); site.files.set('/img/New.jpg', picture('new')); site.files.set('/img/Junk.jpg', picture('good'))
  await plugins.update(url); const p = plugins.installed.get('test')!.pictures
  assert.equal(statSync(join(ours, 'old.jpg')).ino, statSync(join(theirs, 'Old.jpg')).ino); assert.equal(p.counts().have, 2)
  p.wantAll(true); await idle()
  assert.equal(statSync(join(ours, 'new.jpg')).ino, statSync(join(theirs, 'New.jpg')).ino)
  assert.equal(readFileSync(join(theirs, 'Junk.jpg'), 'utf8'), 'x'.repeat(100)); assert.equal(p.counts().have, 4); assert.ok(!site.asked.includes('/img/Old.jpg'))
})
test('downloads refuse private addresses', async () => {
  const d = new Downloads(); for (const u of ['http://127.0.0.1/x', 'http://192.168.1.1/x', 'http://localhost/x', 'file:///etc/passwd', 'http://[::1]/x', 'http://2130706433/']) await assert.rejects(d.file(u), u)
})
test('search finds parts of words, columns, accents and odd input', async t => {
  const { db } = setup(t), row = (name: string, set: string, type: string, text: string) => ({ name, set, faces: [name], fields: { Type: type, Text: text } })
  await db.replace('p', '1', [row('Mimtwo', 'BS', 'Psychic', 'Barrier'), row('Mim', 'PR', 'Psychic', 'Devolution Beam'), row('Flolélé', 'XY', 'Fairy', 'Mim is mentioned here')])
  const names = (q: string) => db.search('p', q).cards.map(c => c.name)
  assert.deepEqual(names('mim'), ['Mim', 'Mimtwo', 'Flolélé']); assert.deepEqual(names('flolele'), ['Flolélé']); assert.deepEqual(names('set:bs mim'), ['Mimtwo']); assert.deepEqual(names('type:psy').sort(), ['Mim', 'Mimtwo']); assert.deepEqual(names('"devolution beam"'), ['Mim'])
  for (const q of ['"', '* OR (', "'; DROP TABLE card; --", 'NEAR(', 'set:', ':', '-']) assert.doesNotThrow(() => names(q), q)
  assert.equal(db.find('p', { name: 'mim', set: 'nope' })?.set, 'PR')
})
test('the names that cards evolve from are read once for each edition of the cards', async t => {
  const { db } = setup(t), row = (name: string, stage: string) => ({ name, set: 'S', faces: [name], fields: { Stage: stage } })
  const read = (fields: Record<string, string>) => { reads++; const m = /^Stage \d - (.+)$/.exec(fields.Stage ?? ''); return m ? [m[1].toLowerCase()] : [] }
  let reads = 0
  await db.replace('p', '1', [row('Sprout', 'Basic'), row('Stem', 'Stage 1 - Sprout')])
  assert.deepEqual([...db.evolvedFrom('p', read)], ['sprout'])
  assert.deepEqual([...db.evolvedFrom('p', read)], ['sprout']); assert.equal(reads, 2, 'kept while the edition stays')
  await db.replace('p', '2', [row('Sprout', 'Basic'), row('Stem', 'Stage 1 - Sprout'), row('Bloom', 'Stage 2 - Stem')])
  assert.deepEqual([...db.evolvedFrom('p', read)].sort(), ['sprout', 'stem'], 'a new edition is read again')
  assert.deepEqual([...db.evolvedFrom('other', read)], [], 'a plugin without cards knows no names')
})
test('pictures the plugin does not have come from elsewhere, and only of the right card', async () => {
  const pic = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(80)]), asked: string[] = [], json = (o: object) => Buffer.from(JSON.stringify(o)), large = (u: string) => ({ image_uris: { large: u } })
  const cards: Record<string, object> = { '/cards/tle/245': { name: 'Zhao, the Seething Flame', ...large('zhao') }, '/cards/sld/762': { name: 'Mossy Vanguard', ...large('elf') }, '/cards/isd/51': { name: 'Digger of Riddles // Insectile Aberration', card_faces: [{ name: 'Digger of Riddles', ...large('delver') }, { name: 'Insectile Aberration', ...large('insect') }] } }
  const d = { get: async (u: string) => { asked.push(u); const c = cards[u.slice(8)]; if (u.startsWith('http://x/') && !c) throw new HttpError(404, 'http://x'); return c ? json(c) : pic } }, get = (f: string, n: string) => scryfall(d, f, n, 'http://x').then(() => asked.at(-1))
  assert.equal(await get('tle/tle/245', 'Zhao, the Seething Flame'), 'zhao'); assert.equal(await get('1sld/sld/temp_762.jpg', 'Mossy Vanguard'), 'elf'); assert.equal(await get('isd/isd/51', 'Insectile Aberration'), 'insect')
  assert.equal(await get('isd/isd/51b', 'Insectile Aberration'), 'insect'); await assert.rejects(get('sld/sld/762b', 'Mossy Vanguard'), /404/, 'another version is not the same picture')
  await assert.rejects(get('tle/tle/245', 'Another card'), /404/); await assert.rejects(get('tle/tle/999', 'Zhao'), /404/)
})
test('the better place is asked first, and small pictures are replaced once someone needs them', async t => {
  const lackey = mkdtempSync(join(tmpdir(), 'lackey-')); t.after(() => rmSync(lackey, { recursive: true })); mkdirSync(join(lackey, 'plugins/test/sets/setimages/S1'), { recursive: true })
  const { plugins, url, idle, dir, downloads, db } = setup(t, lackey); publish({ 'plugininfo.txt': INFO, 'sets/a.txt': cards('Ant', 'Bee', 'Cat', 'Dog') })
  const png = (w: number, n = 0) => { const b = Buffer.alloc(100, n); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(400, 20); return b }
  const theirs = join(lackey, 'plugins/test/sets/setimages/S1/Ant.jpg'); writeFileSync(theirs, png(312)); writeFileSync(join(lackey, 'plugins/test/sets/setimages/S1/Dog.jpg'), png(700)); site.files.set('/img/Cat.jpg', png(312)); await plugins.update(url)
  const asked: string[] = [], again = new Plugins({ dir: join(dir, 'plugins'), downloads, db, lackey, elsewhere: { test: async (_, card) => { asked.push(card); if (card === 'Cat') throw new HttpError(404, 'http://x'); return png(672, 1) } } }); await again.open()
  site.asked.length = 0; const p = again.installed.get('test')!.pictures, want = ['ant', 'bee', 'cat', 'dog'].map(n => ({ path: `s1/${n}.jpg`, priority: 1 })); p.wantOnly('me', want); await idle()
  // The dog is large already, only the cat had to come from the plugin's server.
  assert.deepEqual([...asked].sort(), ['Ant', 'Bee', 'Cat']); assert.deepEqual(site.asked, ['/img/Cat.jpg']); assert.equal(p.counts().have, 4); assert.equal(asked.at(-1), 'Ant', 'missing ones come before better ones')
  assert.equal(readFileSync(p.file('s1/ant.jpg')).readUInt32BE(16), 672); assert.equal(readFileSync(theirs).readUInt32BE(16), 312); assert.equal(p.renewed, 1); assert.deepEqual([p.version('s1/ant.jpg'), p.version('s1/bee.jpg')], [1, 0])
  p.wantOnly('me', want); await idle(); assert.equal(asked.length, 3, 'nothing is asked twice')
})
