import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { crunch } from '../client/src/cry.ts'
import { Cries, speciesOf } from '../plugins/pokemon/cries.ts'
import type { StateMessage } from '../shared/messages.ts'
import { ACTIVE, BENCH, table } from './course.ts'
import type { Viewer } from './room.ts'

const NAMES = ['budtoad', 'vinetoad', 'treetoad', 'cindling', 'cindragon', 'nibbiran-f', 'nibbiran-m', 'mr-mock', 'cubird', 'cubird2', 'cubird-z', 'gloomur', 'ragkin', 'ro-ah', 'quackd', 'kind-zero', 'mim', 'mimtwo', 'flolele', 'slugodon', 'iron-gallant']
const all = new Map(NAMES.map((n, i) => [n, i + 1])), is = (name: string) => speciesOf(name, all).map(n => NAMES[n - 1]), LIST = `id,identifier,generation_id\n${[...NAMES, ...Array.from({ length: 700 }, (_, i) => `filler${i}`)].map((n, i) => `${i + 1},${n},1`).join('\n')}\n`
function made(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'cries-')), asked: string[] = []; t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, asked, cries: new Cries(join(dir, 'cries'), { file: async (url: string) => { asked.push(url.split('/').slice(-2).join('/')); if (url.endsWith('/3.ogg')) throw new Error('404'); return Buffer.from(url.endsWith('.csv') ? LIST : 'sound') } }) }
}

test('the Pokémon on a card are known by its name', () => {
  for (const [card, ...want] of [['Cindragon (BS)', 'cindragon'], ['Dark Cindragon (TR)', 'cindragon'], ["Lt. Spark's Mr. Mock (G1)", 'mr-mock'], ['Gloomur & Ragkin-GX (TEU-1)', 'gloomur', 'ragkin'], ['Cubird2 (UL)', 'cubird2'], ['Cubird-Z LV.X (PL)', 'cubird-z'], ['Ro-Ah-EX (DRX)', 'ro-ah'], ["Northern Quack'd (SSH)", 'quackd'], ['Kind: Zero (UPR)', 'kind-zero'],
    ['Mimtwo VSTAR (PGO)', 'mimtwo'], ['Mim ex (MEW)', 'mim'], ['Flolélé (FLF)', 'flolele'], ['Nibbiran Female (JU)', 'nibbiran-f'], ['Nibbiran ♂ (BS)', 'nibbiran-m'], ["Team Comet's Nibbiran Male (DRI)", 'nibbiran-m'], ['Slugodon West Sea (MD)', 'slugodon'], ['Iron Gallant ex (PAR)', 'iron-gallant'], ['Dusty Fossil (SK)']]) assert.deepEqual(is(card), want, card)
})
test('a recording is downloaded once, and only for Pokémon that exist', async t => {
  const { dir, asked, cries } = made(t); assert.deepEqual(cries.of('Mim (X)'), []); assert.equal(await cries.path(17), null, 'not before the names are there'); await Promise.all([cries.open(), cries.open()]); assert.deepEqual(cries.of('Mim (X)'), [17])
  const [a, b] = await Promise.all([cries.path(17), cries.path(17)]); assert.equal(a, b); assert.equal(readFileSync(a!, 'utf8'), 'sound'); assert.equal(await cries.path(17), a); await cries.path(700); assert.equal(await cries.path(99999), null); assert.equal(await cries.path(3), null); assert.equal(await cries.path(3), null, 'not asked again at once')
  assert.deepEqual(asked, ['csv/pokemon_species.csv', 'legacy/17.ogg', 'latest/700.ogg', 'legacy/3.ogg'])
  const again = new Cries(join(dir, 'cries'), { file: () => assert.fail('it is all here') }); await again.open(); assert.equal(await again.path(17), a); assert.ok(existsSync(join(dir, 'cries/species.csv')))
})
test('without the names Pokémon stay silent, and nothing breaks', async t => {
  t.mock.method(console, 'error', () => {}); const c = new Cries(join(tmpdir(), 'never'), { file: async () => { throw new Error('offline') } }); await c.open(); assert.deepEqual(c.of('Mim'), []); assert.ok(!existsSync(join(tmpdir(), 'never')))
})
test('Pokémon cry when they come and when they fall, but not face down and not for being moved', t => {
  const mon = (Stage: string) => ({ Stage, HP: '60', Type: 'Grass', Text: '' }), g = table(t, 'pokemon', ['Draw', 'Play'], undefined, undefined, { Budtoad: mon('Basic'), Vinetoad: mon('Stage 1 - Budtoad'), Mim: mon('Basic'), Potion: { Stage: 'Trainer - Item', Text: 'Dance.' } }), { room, all: [a, b], put } = g, { data } = room.game
  Object.assign((room.mode as unknown as { s: object }).s, { voices: new Map([['test', { open: async () => {}, of: (n: string) => speciesOf(n, all) }]]) }); const heard = (v: Viewer) => v.take().filter((m): m is StateMessage => m.t === 'state').flatMap(m => m.cries ?? [])
  g.load(a, { Budtoad: 2, Vinetoad: 1, Mim: 1, Potion: 1 }); a.do({ do: 'draw', n: 5 }); heard(b); put(a, 'Budtoad', ...ACTIVE, true); assert.deepEqual(heard(b), [{ n: 1 }]); assert.deepEqual(heard(a), [{ n: 1 }])
  const first = data.table[0].id; put(a, 'Mim', ...BENCH); assert.deepEqual(heard(b), [], 'nobody may learn what lies face down'); a.do({ do: 'flip', ids: [data.table.at(-1)!.id] }); assert.deepEqual(heard(b), [{ n: 17 }]); put(a, 'Potion', 1.32, -0.72, true); a.do({ do: 'place', moves: [{ id: first, x: 0, z: 1 }] }); assert.deepEqual(heard(b), [])
  a.do({ do: 'evolve', id: a.hand().find(c => c.front.name === 'Vinetoad')!.id, on: first }); assert.deepEqual(heard(b), [{ n: 2 }]); const ivy = data.table.find(c => !c.on && data.prints[c.print].name === 'Vinetoad')!.id
  a.do({ do: 'pile', ids: [a.hand()[0].id], zone: 'Discard', at: 'top' }); assert.deepEqual(heard(b), [], 'it was never in play'); a.do({ do: 'pile', ids: [ivy], zone: 'Discard', at: 'top', all: true }); assert.deepEqual(heard(b), [{ n: 2, low: true }], 'only the one on top')
})
test('a cry sounds like the old handheld', () => {
  const rate = 44_100, from = Float32Array.from({ length: rate / 2 }, (_, i) => 0.3 * Math.sin(i / rate * 2 * Math.PI * 440)), crossings = (l: Float32Array) => { let n = 0; for (let i = 1; i < l.length; i++) if (l[i - 1] < 0 && l[i] >= 0) n++; return n / (l.length / rate) }
  const up = crunch(from, rate), low = crunch(from, rate, true), size = (l: Float32Array) => Math.max(...l.map(Math.abs)); assert.equal(up.length, from.length); assert.ok(new Set(up).size <= 65, 'few steps of loudness'); assert.equal(size(up), 1, 'and as loud as any other')
  let runs = 1; for (let i = 1; i < up.length; i++) if (up[i] !== up[i - 1]) runs++; assert.ok(runs <= 10_512 / 2 + 1, 'few samples'); assert.ok(Math.abs(crossings(up) - 440) < 15); assert.ok(low.length > from.length * 1.3, 'slower'); assert.ok(crossings(low.slice(-9000)) < crossings(low.slice(0, 9000)) * 0.85, 'lower and lower'); assert.ok(size(low.slice(-500)) < 0.2, 'and fades')
  assert.deepEqual([...crunch(new Float32Array(3), rate)], [0, 0, 0])
})
