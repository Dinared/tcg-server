import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Fronts } from '../server/fronts.ts'
import { readOurs } from '../server/ours.ts'
import type { Plugins } from '../server/plugins.ts'
import { ask, classify } from '../plugins/pokemon/spriteCoverage.ts'
import { speciesOf } from '../plugins/pokemon/species.ts'
import { SpriteFiles } from '../plugins/pokemon/sprites.ts'
import { ACTIVE, table } from './course.ts'

const pokemon = readOurs('plugins').get('pokemon')!
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]), WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'), GIF = Buffer.from('GIF89a\x01\0\x01\0\0\0', 'latin1'), JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])
/** A good manifest for the five species. */
const FULL: Record<string, unknown> = {
  10: { name: 'caterpie', height: 0.6, front: { file: '10-front.png', x: 0.02 }, back: { file: '10-back.png' } },
  11: { name: 'metapod', height: 0.5, front: { file: '11-front.png' }, back: { file: '11-back.png', y: -0.1 } },
  12: { name: 'butterfree', height: 0.8, front: { file: '12-front.webp' }, back: { file: '12-back.png' } },
  48: { name: 'venonat', height: 0.55, front: { file: '48-front.png' }, back: { file: '48-back.png' } },
  49: { name: 'venomoth', height: 0.7, front: { file: '49-front.png', x: -0.05, y: 0.05 }, back: { file: '49-back.png' } },
}
/** A folder with the pictures of the five species, the manifest (or none when null, or raw text) and any files that replace them. */
function made(t: TestContext, manifest: unknown = FULL, extra: Record<string, Buffer> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'sprites-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const n of [10, 11, 12, 48, 49]) { writeFileSync(join(dir, `${n}-front.png`), PNG); writeFileSync(join(dir, `${n}-back.png`), PNG) }
  writeFileSync(join(dir, '12-front.webp'), WEBP)
  for (const [name, bytes] of Object.entries(extra)) writeFileSync(join(dir, name), bytes)
  if (manifest !== null) writeFileSync(join(dir, 'manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest))
  return dir
}
const fronts = (dir: string, plugin = 'pokemon') => new Fronts({ installed: new Map() } as unknown as Plugins, new Map([[plugin, pokemon]]), undefined, new Map([[plugin, new SpriteFiles(dir)]]))
const card = (name: string, code: string, fields: Record<string, string> = { Stage: 'Basic', HP: '60', Type: 'Grass' }) => ({ plugin: 'pokemon', name, set: code.split('_')[0], faces: [code], fields })
const logged = (t: TestContext) => t.mock.method(console, 'error', () => {})

test('the eight printings of the Cute Bugs cards have their species, and a sprite only in play', t => {
  const f = fronts(made(t)), want: [string, string, number][] = [['RCL_001', 'Caterpie (RCL)', 10], ['RCL_002', 'Metapod (RCL)', 11], ['FST_003', 'Butterfree (FST)', 12], ['RCL_003', 'Butterfree (RCL)', 12], ['DAA_001', 'Butterfree V (DAA-1)', 12], ['UNB_009', 'Venonat (UNB-1)', 48], ['UNB_011', 'Venomoth (UNB)', 49], ['SIT_002', 'Venomoth (SIT)', 49]]
  for (const [code, name, species] of want) {
    const print = card(name, code); assert.equal(f.front(print, 1, true).sprite?.species, species, code); assert.equal(f.front(print, 1).sprite, undefined, `${code} in the hand`)
    assert.equal(f.front(print, 1, true).sprite?.height, FULL[species] && (FULL[species] as { height: number }).height, code)
  }
  assert.equal(f.front(card('Dusty Fossil', 'SK_001', { Stage: 'Trainer', Text: '' }), 1, true).sprite, undefined, 'a Trainer')
  assert.equal(f.front(card('Gloomur & Venonat', 'X_1'), 1, true).sprite, undefined, 'two Pokémon')
  assert.equal(f.front(card('Venomoth & Venonat', 'X_2'), 1, true).sprite, undefined, 'two species')
  assert.equal(f.front(card('Butterfree Mystery Drop', 'X_3'), 1, true).sprite?.species, 12, 'the name of the species is what counts')
})
test('a sprite has the species, both sides with their offsets, and addresses that are not the file names', t => {
  const f = fronts(made(t)), s = f.front(card('Venomoth (UNB)', 'UNB_011'), 1, true).sprite!
  assert.deepEqual({ ...s, front: { ...s.front, url: 'x' }, back: { ...s.back, url: 'x' } }, { species: 49, height: 0.7, front: { url: 'x', x: -0.05, y: 0.05 }, back: { url: 'x', x: 0, y: 0 } })
  assert.match(s.front.url, /^\/img\/[\w-]+$/); assert.doesNotMatch(s.front.url + s.back.url, /venomoth|front|back|png/i)
  assert.equal(f.front(card('Venomoth (UNB)', 'UNB_011'), 1, true).sprite!.front.url, s.front.url, 'the same address again')
})
test('a wrong or half entry is skipped with one line, and the others still work', t => {
  const bad: [string, unknown, string][] = [
    ['zero height', { ...FULL[10] as object, height: 0 }, 'height'], ['tall', { ...FULL[10] as object, height: 1.5 }, 'height'], ['height as text', { ...FULL[10] as object, height: '0.6' }, 'height'],
    ['offset too far', { ...FULL[10] as object, front: { file: '10-front.png', x: 0.6 } }, 'offsets'], ['offset not a number', { ...FULL[10] as object, back: { file: '10-back.png', y: 'low' } }, 'offsets'],
    ['path parts', { ...FULL[10] as object, front: { file: '../10-front.png' } }, 'plain file name'], ['folder', { ...FULL[10] as object, front: { file: 'art/10-front.png' } }, 'plain file name'], ['svg', { ...FULL[10] as object, front: { file: '10-front.svg' } }, 'plain file name'],
    ['missing file', { ...FULL[10] as object, back: { file: '10-gone.png' } }, 'missing'], ['half: no back', { name: 'caterpie', height: 0.6, front: { file: '10-front.png' } }, 'back is missing'],
    ['wrong name', { ...FULL[10] as object, name: 'metapod' }, 'number 10 is caterpie'], ['no name', { ...FULL[10] as object, name: '' }, 'needs a name'], ['key is not a number', 'ten', 'not a species number'],
  ]
  for (const [what, entry, why] of bad) {
    const key = what === 'key is not a number' ? 'ten' : '10', manifest = { ...FULL, 10: undefined, [key]: entry }
    if (key === 'ten') delete (manifest as Record<string, unknown>)[10]
    const log = logged(t), f = new SpriteFiles(made(t, JSON.parse(JSON.stringify(manifest))))
    assert.equal(f.of('Caterpie (RCL)'), null, what); assert.ok(f.of('Metapod (RCL)'), `${what}: the others stay`)
    assert.equal(log.mock.calls.length, 1, what); assert.match(String(log.mock.calls[0].arguments[0]), new RegExp(`skipped: .*${why}`), what)
    log.mock.restore()
  }
  const log = logged(t), dir = made(t, FULL, { '10-front.png': JPG }), f = new SpriteFiles(dir)
  assert.equal(f.of('Caterpie (RCL)'), null, 'a PNG that is JPEG inside'); assert.match(String(log.mock.calls[0].arguments[0]), /not a PNG picture/)
  const web = made(t, { 12: { ...FULL[12] as object, front: { file: '12-front.png' } } }, { '12-front.png': WEBP }); assert.equal(new SpriteFiles(web).of('Butterfree (RCL)'), null, 'WebP bytes in a PNG name')
  const moving = { 12: { ...FULL[12] as object, front: { file: '12-front.gif' } } }; assert.ok(new SpriteFiles(made(t, moving, { '12-front.gif': GIF })).of('Butterfree (RCL)'), 'a GIF'); assert.equal(new SpriteFiles(made(t, moving, { '12-front.gif': PNG })).of('Butterfree (RCL)'), null, 'PNG bytes in a GIF name')
  const short = made(t, { 49: { ...FULL[49] as object, front: { file: '49-front.png', x: 0.5 } } }); assert.ok(new SpriteFiles(short).of('Venomoth (SIT)'), 'an offset at the edge is fine')
})
test('a manifest that is not JSON, or not an object, gives no sprites and one line', t => {
  for (const raw of ['{ nope', '[1,2]']) { const log = logged(t), f = new SpriteFiles(made(t, raw)); assert.equal(f.of('Caterpie (RCL)'), null); assert.equal(log.mock.calls.length, 1, raw); log.mock.restore() }
})
test('without a manifest there are no sprites, and nothing is logged', t => {
  const log = logged(t), f = new SpriteFiles(made(t, null)); assert.equal(f.of('Caterpie (RCL)'), null); assert.equal(f.of('Venomoth (SIT)'), null); assert.equal(log.mock.calls.length, 0)
})
test('the manifest is read once, and again only when its time of change is new', t => {
  const dir = made(t, FULL), at = join(dir, 'manifest.json'), f = new SpriteFiles(dir), first = statSync(at).mtimeMs
  assert.ok(f.of('Caterpie (RCL)')); writeFileSync(at, JSON.stringify({ 11: FULL[11] })); utimesSync(at, first / 1000, first / 1000)
  assert.ok(f.of('Caterpie (RCL)'), 'same time of change: not read again'); writeFileSync(at, JSON.stringify({ 11: FULL[11] })); utimesSync(at, first / 1000 + 5, first / 1000 + 5)
  assert.equal(f.of('Caterpie (RCL)'), null, 'a new time of change is read'); assert.ok(f.of('Metapod (RCL)'))
  rmSync(at); assert.equal(f.of('Metapod (RCL)'), null, 'and a removed manifest removes the sprites')
})
test('a replaced picture gets a new address, and the same one stays while it is not replaced', t => {
  const dir = made(t), f = fronts(dir), print = card('Caterpie (RCL)', 'RCL_001'), before = f.front(print, 1, true).sprite!.front.url
  assert.equal(f.front(print, 1, true).sprite!.front.url, before)
  const file = join(dir, '10-front.png'); writeFileSync(file, PNG); utimesSync(file, statSync(file).atimeMs / 1000, statSync(file).mtimeMs / 1000 + 9)
  assert.notEqual(f.front(print, 1, true).sprite!.front.url, before)
})
test('a sprite is only for Pokémon that lie face up in play, and never for hidden cards', t => {
  const dir = made(t), g = table(t, 'pokemon', undefined, undefined, undefined, { Caterpie: { Stage: 'Basic', HP: '50', Type: 'Grass', Text: '' }, Potion: { Stage: 'Trainer - Item', Text: 'Dance.' } })
  const { room, all: [a, b], put } = g; Object.assign((room.mode as unknown as { s: object }).s, { fronts: fronts(dir, 'test') }); g.load(a, { Caterpie: 2, Potion: 1 }); a.do({ do: 'draw', n: 5 })
  const sprite = (v: typeof a) => v.view.table.map(c => (c.front as { sprite?: { species: number } } | null)?.sprite?.species)
  put(a, 'Caterpie', ...ACTIVE, true); assert.deepEqual(sprite(b), [10], 'face up in play is seen by the others'); assert.deepEqual(sprite(a), [10])
  put(a, 'Caterpie', -1.32, 0.58, false); assert.deepEqual(sprite(b), [10, undefined], 'face down is seen by no one')
  assert.ok(a.hand().every(c => (c.front as { sprite?: unknown }).sprite === undefined), 'nothing in the hand')
  a.do({ do: 'hide' }); a.do({ do: 'flip', ids: [a.view.table.at(-1)!.id] }); assert.deepEqual(sprite(a), [10, 10], 'the owner sees a hidden card'); assert.deepEqual(sprite(b), [undefined, undefined], 'nobody else does')
})
test('sprites work with cries off, which is only a sound', t => {
  const dir = made(t), f = fronts(dir), off = new Fronts({ installed: new Map() } as unknown as Plugins, new Map([['pokemon', { ...pokemon, cries: undefined }]]), undefined, new Map([['pokemon', new SpriteFiles(dir)]]))
  assert.deepEqual(speciesOf('Caterpie (RCL)'), [10]); assert.equal(f.front(card('Caterpie (RCL)', 'RCL_001'), 1, true).sprite?.species, 10); assert.equal(off.front(card('Caterpie (RCL)', 'RCL_001'), 1, true).sprite?.species, 10)
  assert.deepEqual(speciesOf('Butterfree V (DAA-1)'), [12]); assert.deepEqual(speciesOf('Gloomur & Venonat'), [48]); assert.deepEqual(speciesOf('Metapod & Caterpie'), [11, 10])
})
test('coverage says paired, incomplete, absent or unreachable, and a failed request is never absent', async () => {
  const body = (front: string | null, back: string | null) => ({ sprites: { front_default: front, back_default: back } })
  assert.equal(classify({ status: 200, body: body('a.png', 'b.png') }), 'paired'); assert.equal(classify({ status: 200, body: body('a.png', null) }), 'incomplete'); assert.equal(classify({ status: 200, body: body(null, 'b.png') }), 'incomplete')
  assert.equal(classify({ status: 200, body: body('', '  ') }), 'absent'); assert.equal(classify({ status: 200, body: { sprites: {} } }), 'absent'); assert.equal(classify({ status: 404 }), 'absent')
  assert.equal(classify(null), 'unreachable'); assert.equal(classify({ status: 403 }), 'unreachable'); assert.equal(classify({ status: 429 }), 'unreachable'); assert.equal(classify({ status: 200, body: 'not json' }), 'unreachable')
})
test('asking PokeAPI with a fake fetch gives the same answers, and no network', async () => {
  const json = (v: unknown, status = 200) => async () => new Response(JSON.stringify(v), { status })
  assert.equal(await ask(10, json({ sprites: { front_default: 'a', back_default: 'b' } })), 'paired'); assert.equal(await ask(11, json({ sprites: {} }, 404)), 'absent')
  assert.equal(await ask(12, async () => { throw new TypeError('fetch failed') }), 'unreachable'); assert.equal(await ask(48, async () => new Response('<html>', { status: 200 })), 'unreachable')
  assert.equal(await ask(49, async () => new Response('', { status: 403 })), 'unreachable', 'a refusal is not absent')
})

test('another form of a species has no sprite, as it looks different', t => {
  const f = new SpriteFiles(made(t))
  for (const n of ['Butterfree VMAX (DAA)', 'Alolan Caterpie (X)', 'M Venomoth EX (X)', 'Mega Venomoth ex (X)']) assert.equal(f.of(n), null, n)
  for (const n of ['Butterfree V (DAA-1)', "Erika's Caterpie (X)", 'Dark Venomoth (X)']) assert.ok(f.of(n), n)
})
test('every species of the Pokédex is known by name, not only the five offline ones', t => {
  for (const [card, id] of [['Tinkatink (SVI)', 957], ['Tinkatuff (SVI)', 958], ['Tinkaton (SVI)', 959], ['Pikachu (BS)', 25], ['Terapagos (SCR)', 1024]] as const) assert.deepEqual(speciesOf(card), [id], card)
  const dir = mkdtempSync(join(tmpdir(), 'sprites-all-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  const asked: string[] = [], image = Buffer.concat([GIF, Buffer.alloc(60)]), f = new SpriteFiles(dir, { file: async (url: string) => { asked.push(url); return image } })
  const s = f.of('Tinkatink (SVI)'); assert.equal(s?.species, 957); assert.equal(f.open(s!.front.path, 'view a', 1), 'waiting')
  return new Promise<void>(resolve => setImmediate(() => {
    assert.equal(f.open(s!.front.path, 'view a', 1), join(dir, '957-front.gif'))
    assert.deepEqual(asked, ['https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/957.gif']); resolve()
  }))
})
test('without a manifest the species are downloaded from PokeAPI when first needed', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sprites-down-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  const asked: string[] = [], image = Buffer.concat([GIF, Buffer.alloc(60)])
  const downloads = { file: async (url: string) => { asked.push(url); return image } }, f = new SpriteFiles(dir, downloads)
  assert.equal(f.of('Caterpie (RCL)')?.species, 10); assert.equal(f.of('Venomoth (SIT)')?.species, 49)
  assert.deepEqual(asked, [], 'nothing is downloaded until somebody asks for it')
  const s = f.of('Caterpie (RCL)')!, front = `${dir}/10-front.gif`, back = `${dir}/10-back.gif`
  assert.deepEqual({ ...s, front: { ...s.front, path: 'x' }, back: { ...s.back, path: 'x' } }, { species: 10, height: 0.6, front: { path: 'x', x: 0, y: 0, changed: 0 }, back: { path: 'x', x: 0, y: 0, changed: 0 } })
  assert.equal(f.open(s.front.path, 'view a', 1), 'waiting'); assert.equal(f.open(s.front.path, 'view b', 2), 'waiting')
  await new Promise(r => setImmediate(r))
  assert.equal(f.open(s.front.path, 'view a', 1), front); assert.equal(f.open(s.back.path, 'view a', 1), 'waiting')
  await new Promise(r => setImmediate(r))
  assert.equal(f.open(s.back.path, 'view a', 1), back)
  assert.equal(readFileSync(front, 'hex'), image.toString('hex')); assert.equal(readFileSync(back, 'hex'), image.toString('hex'))
  assert.deepEqual(asked, [
    'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/10.gif',
    'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/back/10.gif',
  ], 'each side is asked for once')
})
test('a species whose picture has another name at PokeAPI is asked for by that name, and kept by its number', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sprites-named-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  const asked: string[] = [], f = new SpriteFiles(dir, { file: async (url: string) => { asked.push(url); return Buffer.concat([GIF, Buffer.alloc(60)]) } }), s = f.of('Xerneas (X)')!
  for (const side of [s.front, s.back]) { f.open(side.path, 'view a', 1); await new Promise(r => setImmediate(r)) }
  assert.deepEqual(asked.map(u => u.split('/animated/')[1]), ['716-active.gif', 'back/716-active.gif']); assert.ok(existsSync(join(dir, '716-front.gif')))
})
test('a failed or wrong download is not kept, and is not asked for again at once', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sprites-bad-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [what, get] of [['offline', async () => { throw new Error('offline') }], ['a web page', async () => Buffer.from('<!doctype html>'.padEnd(200))], ['a still picture', async () => Buffer.concat([PNG, Buffer.alloc(60)])]] as const) {
    const log = logged(t), asked: string[] = [], f = new SpriteFiles(dir, { file: async (url: string) => { asked.push(url); return get() } }), s = f.of('Metapod (RCL)')!
    assert.equal(f.open(s.front.path, 'view a', 1), 'waiting', what); await new Promise(r => setImmediate(r))
    assert.equal(f.open(s.front.path, 'view a', 1), null, what); assert.equal(f.open(s.front.path, 'view a', 1), null, what)
    assert.equal(existsSync(s.front.path), false, what); assert.equal(asked.length, 1, what); assert.equal(log.mock.calls.length, 1, what); log.mock.restore()
  }
})
test('a manifest entry is kept over the downloaded picture', async t => {
  const dir = made(t), asked: string[] = [], f = new SpriteFiles(dir, { file: async (url: string) => { asked.push(url); return Buffer.concat([GIF, Buffer.alloc(60)]) } })
  const card = (name: string, code: string) => ({ plugin: 'pokemon', name, set: code.split('_')[0], faces: [code], fields: { Stage: 'Basic', HP: '60', Type: 'Grass' } })
  const fronts = new Fronts({ installed: new Map() } as unknown as Plugins, new Map([['pokemon', pokemon]]), undefined, new Map([['pokemon', f]]))
  const sp = fronts.front(card('Caterpie (RCL)', 'RCL_001'), 1, true).sprite!
  assert.equal(sp.height, 0.6); assert.deepEqual({ x: sp.front.x, y: sp.front.y }, { x: 0.02, y: 0 })
  assert.equal(fronts.open(sp.front.url.slice(5), 'a'), join(dir, '10-front.png')); assert.deepEqual(asked, [], 'nothing is downloaded for a supplied picture')
})
test('the address of a downloaded sprite is waiting, then serves the file', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sprites-front-')); t.after(() => rmSync(dir, { recursive: true, force: true }))
  const asked: string[] = [], image = Buffer.concat([GIF, Buffer.alloc(60)]), f = new SpriteFiles(dir, { file: async (url: string) => { asked.push(url); return image } })
  const fronts = new Fronts({ installed: new Map() } as unknown as Plugins, new Map([['pokemon', pokemon]]), undefined, new Map([['pokemon', f]]))
  const print = card('Butterfree (RCL)', 'RCL_003'), before = fronts.front(print, 1, true).sprite!
  assert.equal(fronts.open(before.front.url.slice(5), 'a'), 'waiting'); await new Promise(r => setImmediate(r))
  assert.equal(fronts.open(before.front.url.slice(5), 'a'), join(dir, '12-front.gif'))
  assert.equal(fronts.open(before.back.url.slice(5), 'a'), 'waiting'); await new Promise(r => setImmediate(r))
  assert.equal(fronts.open(before.back.url.slice(5), 'a'), join(dir, '12-back.gif'))
  assert.deepEqual(asked, [
    'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/12.gif',
    'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/back/12.gif',
  ])
  const after = fronts.front(print, 1, true).sprite!
  assert.notEqual(after.front.url, before.front.url, 'a new address once the picture is here')
  assert.equal(fronts.front(print, 1, false).sprite, undefined, 'still only in play')
})
