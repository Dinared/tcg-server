import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Quaternion, Raycaster, Scene, type Texture, Vector3 } from 'three'
import type { Card } from '../client/src/cards.ts'
import { covers, Holograms, SHOWN, standing } from '../client/src/holograms.ts'
import { options } from '../client/src/options.ts'
import { Downloads, HttpError, PRIORITY } from '../server/downloads.ts'
import { Fronts } from '../server/fronts.ts'
import type { Print } from '../server/game.ts'
import { readOurs } from '../server/ours.ts'
import { Pictures } from '../server/pictures.ts'
import type { Plugins } from '../server/plugins.ts'
import { type Answers, scryfall } from '../plugins/magic/pictures.ts'
import { asideOf, buttonsFor, checkHolograms, checkPapers, checkVitals, type Field, kindOf, type Ours, press, vitalsOf, windowOf } from '../shared/ours.ts'
import { seats, toTable } from '../shared/layout.ts'
import type { CardView } from '../shared/types.ts'
import { TABLE } from '../shared/zones.ts'
import { deck, setup, Viewer } from './room.ts'

const magic = readOurs('plugins').get('magic')!, pokemon = readOurs('plugins').get('pokemon')!, SPOT = { x: 0, z: 0 }

// ---- Who is told what.
function game(t: TestContext) {
  const s = setup(t), room = s.rooms.create('test'), ann = new Viewer(room, 'Ann'), bob = new Viewer(room, 'Bob'), eve = new Viewer(room, null)
  ann.do({ do: 'deck', name: 'D', text: deck('a') }); ann.do({ do: 'draw', n: 5 })
  const all = [ann, bob, eve], played = () => all.map(v => v.take().flatMap(m => (m.t === 'state' ? m.played ?? [] : []))); played()
  return { ...s, room, ann, bob, eve, all, played, put: (up: boolean, x = 0) => { const { id } = ann.hand()[0]; ann.do({ do: 'place', moves: [{ id, x, z: 0 }], up }); return ann.view.table.at(-1)!.id } }
}
test('only those who may see a card get the address of its art, and only while it is in play', t => {
  const { ann, bob, eve, all, put } = game(t), arts = () => all.map(v => JSON.stringify([v.view, v.got]).includes('/art/')), clear = () => { for (const v of all) v.take() }
  assert.deepEqual(arts(), [false, false, false], 'not for a card in the hand, not even for its player')
  const id = put(false); assert.deepEqual(arts(), [false, false, false], 'face down there is none for the owner either')
  ann.do({ do: 'peek', id }); assert.deepEqual(arts(), [false, false, false], 'knowing the card changes nothing')
  ann.do({ do: 'flip', ids: [id] }); assert.deepEqual(arts(), [true, true, true]); ann.do({ do: 'flip', ids: [id] }); clear(); assert.deepEqual(arts(), [false, false, false])
  ann.do({ do: 'hide' }); ann.do({ do: 'flip', ids: [id] }); assert.deepEqual(arts(), [true, false, false], 'hidden cards are face down for everybody else')
  ann.do({ do: 'hide' }); assert.deepEqual([bob, eve].map(v => (v.view.table[0].front as { art?: object }).art), [{ url: `/art/${ann.view.table[0].front!.name}` }, { url: `/art/${ann.view.table[0].front!.name}` }])
})
test('a card counts as played when it comes to lie face up, but not again for those who come back', t => {
  const { ann, bob, again, room, played, put, rooms } = game(t), three = (id: string) => [[id], [id], [id]], none = [[], [], []]
  const a = put(true); assert.deepEqual(played(), three(a)); ann.do({ do: 'place', moves: [{ id: a, x: 1, z: 0 }] }); ann.do({ do: 'turn', ids: [a], turn: 1 }); ann.do({ do: 'counter', ids: [a], color: 'red', by: 1 }); assert.deepEqual(played(), none, 'moving it is not playing it')
  bob.do({ do: 'control', ids: [a] }); assert.deepEqual(played(), none); ann.do({ do: 'control', ids: [a] }); played()
  const b = put(false); assert.deepEqual(played(), none); ann.do({ do: 'flip', ids: [b] }); assert.deepEqual(played(), three(b)); ann.do({ do: 'flip', ids: [b] }); ann.do({ do: 'flip', ids: [b] }); assert.deepEqual(played(), three(b))
  const c = put(true, 2); played(); ann.do({ do: 'attach', ids: [ann.hand()[0].id], to: c }); assert.deepEqual(played(), none, 'attached to another one'); ann.do({ do: 'attach', ids: [ann.view.table.find(q => q.on)!.id], to: null }); assert.deepEqual(played(), none, 'taken off it was there already')
  ann.do({ do: 'spawn', name: 'Tok', at: [SPOT] }); assert.deepEqual(played(), three(ann.view.table.at(-1)!.id))
  ann.do({ do: 'hide' }); const d = put(true, 3); assert.deepEqual(played(), [[d], [], []]); ann.do({ do: 'hide' }); assert.deepEqual(played(), none, 'shown again, they are not played now')
  ann.do({ do: 'save', name: 'x' }); ann.do({ do: 'propose', what: 'clear-table' }); bob.do({ do: 'agree', yes: true }); ann.do({ do: 'propose', what: 'load', name: 'x' }); bob.do({ do: 'agree', yes: true }); assert.equal(ann.view.table.length, 6); assert.deepEqual(played(), none, 'nor are those of a saved game')
  const back = (r = room) => { const v = new Viewer(r, null, ann.key); assert.equal(v.view.table.length, 6); assert.ok(v.view.table.some(q => q.front)); return v.states().flatMap(m => m.played ?? []) }
  assert.deepEqual(back(), []); rooms.close(); const later = again().get(room.id)!; assert.deepEqual(back(later), []); const v = new Viewer(later, null, ann.key); v.take(); v.do({ do: 'turn', ids: [a], turn: 0 }); assert.deepEqual(v.states().flatMap(m => m.played ?? []), [], 'the first move after a restart does not play them all')
})
test('a stadium is in play too, other piles are not', t => {
  const s = setup(t); s.ours.set('test', { ...pokemon, zones: {} }); const ann = new Viewer(s.rooms.create('test'), 'Ann'); ann.do({ do: 'deck', name: 'D', text: deck('a') }); ann.do({ do: 'draw', n: 3 }); ann.take()
  const to = (zone: string) => { ann.do({ do: 'pile', ids: [ann.hand()[0].id], zone, at: 'top' }); return ann.states().flatMap(m => m.played ?? []) }
  assert.deepEqual(to('Discard'), []); assert.deepEqual(to('*Stack'), []); const played = to('*Stadium'), [card] = ann.pile('*Stadium', 99) as { id: string; front: object }[]; assert.deepEqual(played, [card.id]); assert.ok('art' in card.front)
  assert.ok(!('art' in (ann.pile('*Stack', 99) as { front: object }[])[0].front))
})

// ---- Where the art comes from.
const PIC = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(80)])
test('art waits in the same queue as all pictures, is asked for once with the scan, and lies with the pictures of the plugin', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'art-')), downloads = new Downloads({ retryMs: 5 }), asked: string[] = [], known: Answers = new Map(); t.after(() => rmSync(dir, { recursive: true, force: true }))
  const side = (name: string) => ({ name, image_uris: { large: `http://p/large/${name}`, art_crop: `http://p/art/${name}` } }), cards: Record<string, object> = { 1: side('Elf'), 2: { name: 'Delver // Bug', card_faces: [side('Delver'), side('Bug')] }, 3: { name: 'Plain', image_uris: { large: 'http://p/large/Plain' } } }
  const get = async (u: string) => { asked.push(u); await new Promise(r => setTimeout(r, 2)); if (!u.startsWith('http://x/')) return PIC; const c = cards[u.split('/').at(-1)!]; if (!c) throw new HttpError(404, u); return Buffer.from(JSON.stringify(c)) }
  const make = () => { const p = new Pictures('magic', dir, downloads, null); p.elsewhere = (f, c, art) => scryfall({ get }, f, c, 'http://x', art ? 'art_crop' : 'large', known); p.setCards([['Elf', '1'], ['Delver', '2a'], ['Bug', '2b'], ['Plain', '3']].map(([name, n]) => ({ name, set: 'abc', faces: [`abc/${n}`] })), { general: [], single: new Map() }, false); return p }
  const p = make(), plugins = { installed: new Map([['magic', { pictures: p }]]) } as unknown as Plugins, fronts = new Fronts(plugins, new Map([['magic', magic]])), idle = async () => { while (downloads.running || downloads.waiting) await new Promise(r => setTimeout(r, 5)) }
  const print = (name: string, n: string): Print => ({ plugin: 'magic', name, set: 'abc', faces: [`abc/${n}`], fields: { Type: 'Creature - Elf' } }), elf = print('Elf', '1'), art = (c: Print) => (fronts.front(c, 1, true).art as { url: string }).url, state = (url: string) => fronts.open(url.slice(5), 'me')
  assert.equal(fronts.front(elf, 1).art, undefined); assert.match(art(elf), /^\/img\/[\da-f-]{36}$/, 'the address says nothing about the card'); assert.notEqual(art(elf), fronts.front(elf, 1).url); assert.equal(art(elf), art(elf))
  p.wantOnly('Ann', [elf, print('Delver', '2a'), print('Bug', '2b')].flatMap(c => [{ path: fronts.face(c)!, priority: PRIORITY.table }, { path: fronts.artFile(c)!, priority: PRIORITY.table + 0.5 }])); assert.equal(state(art(elf)), 'waiting'); await idle()
  assert.equal(downloads.peak, 2); assert.deepEqual(asked.filter(a => a.startsWith('http://x/')).sort(), ['http://x/cards/abc/2', 'http://x/cards/abc/2', 'http://x/cards/abc/2a', 'http://x/cards/abc/2b', 'http://x/cards/abc/1'].sort(), 'one answer has both pictures'); assert.equal(known.size, 0)
  for (const n of ['Elf', 'Delver', 'Bug']) assert.ok(asked.includes(`http://p/art/${n}`) && asked.includes(`http://p/large/${n}`), n)
  assert.equal(state(art(elf)), join(dir, '.art/abc/abc/1.jpg')); assert.ok(existsSync(join(dir, '.art/abc/abc/2b.jpg'))); assert.deepEqual(p.counts(), { total: 4, have: 3, missing: 0 }, 'art is not counted as a card')
  // Nothing is asked again after a restart or an update of the plugin.
  asked.length = 0; const later = make(); later.want('me', later.art('abc/abc/1.jpg'), 1); assert.equal(later.state(later.art('abc/abc/1.jpg')), 'here'); await idle(); assert.deepEqual(asked, [])
  // Without art the browser gets a plain "there is none", and the card itself still comes.
  const plain = print('Plain', '3'); assert.equal(state(art(plain)), 'waiting'); state(fronts.front(plain, 1).url); await idle(); assert.equal(state(art(plain)), null); assert.equal(state(fronts.front(plain, 1).url), join(dir, 'abc/abc/3.jpg'))
  assert.equal(p.state(p.art('abc/abc/77.jpg')), 'missing', 'cards that nobody knows are not asked for'); assert.ok(readdirSync(join(dir, '.art')).every(f => f === 'abc'))
})
test('our plugins say which kinds keep their hologram, and where the art of Pokémon cards is', () => {
  assert.deepEqual([magic.holograms!.stay, pokemon.holograms!.stay], [['creature'], ['pokemon', 'evolution']]); assert.equal(magic.holograms!.windows, undefined)
  const at = (set: string, Stage: string, Rarity = 'Common', HP = '60') => windowOf(pokemon.holograms!, set, { Stage, Rarity, HP })!
  const longret = at('DAA', 'Stage 1 - Stripet'), old = at('BS', 'Basic'), full = at('BRS', 'Basic (V)', 'Rare Ultra'), item = at('DAA', 'Trainer - Item'), person = at('PAR', 'Trainer - Supporter', 'Rare Ultra')
  assert.ok(Math.abs(longret[0] - 0.08) < 0.03 && Math.abs(longret[2] - 0.92) < 0.03 && Math.abs(longret[1] - 0.1) < 0.03 && Math.abs(longret[3] - 0.47) < 0.03)
  assert.ok(old[0] > longret[0] && full[2] > longret[2] && item[1] > longret[1] && person[3] > item[3]); assert.equal(at('SWP', 'V-UNION'), undefined, 'a quarter of a picture'); assert.equal(at('Tokens', ''), undefined)
  const fronts = new Fronts({ installed: new Map() } as unknown as Plugins, new Map([['pokemon', pokemon]])), print = { plugin: 'pokemon', name: 'Longret', set: 'DAA', faces: ['DAA_136'], fields: { Stage: 'Stage 1 - Stripet', HP: '110' } }
  assert.deepEqual(fronts.front(print, 1, true).art, { at: longret }); assert.equal(fronts.front(print, 1).art, undefined); assert.equal(fronts.artFile(print), null, 'nothing is downloaded for it')
  for (const bad of [{ stay: ['dragon'] }, {}, { stay: [], windows: [{ when: {}, at: [0.5, 0, 0.4, 1] }] }, { stay: [], windows: [{ when: { Stage: '(' } }] }, { stay: [], windows: [{ when: {}, at: [0, 0, 2, 1] }] }]) assert.throws(() => checkHolograms({ ...pokemon, holograms: bad as never }), JSON.stringify(bad))
  assert.doesNotThrow(() => checkHolograms({ ...pokemon, holograms: undefined }))
})

// ---- What is left of a card, and what the browser shows.
const view = (id: string, more: Partial<CardView> & { kind?: string; name?: string } = {}): CardView => { const { kind = 'creature', name = id, ...rest } = more; return { id, owner: 0, holder: 0, zone: TABLE, index: 0, faceUp: true, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null, front: { url: `/img/${name}`, name, text: '', kind, art: { at: [0.1, 0.1, 0.9, 0.5] } }, ...rest } }
const printed = (o: Ours, fields: Record<string, string>, more: Partial<CardView> = {}): CardView => ({ ...view('c'), front: { url: '', name: 'c', text: '', ...kindOf(o, fields) }, ...more })
const bear = { Type: 'Creature - Bear', Power: '2', Toughness: '3' }
test('attack and defense follow the counters of a creature, and with no defense left it is beaten', () => {
  const now = (counters: Record<string, number>, fields: Record<string, string> = bear) => { const v = vitalsOf(magic, printed(magic, fields, { counters })); return v && [`${v.power}/${v.health}`, v.hurt, v.beaten] }
  assert.deepEqual(now({}), ['2/3', false, false]); assert.deepEqual(now({ orange: 1 }), ['2/2', true, false]); assert.deepEqual(now({ green: 2, orange: 1 }), ['4/4', false, false]); assert.deepEqual(now({ red: 1 }), ['1/2', true, false])
  assert.deepEqual(now({ orange: 3 }), ['2/0', true, true]); assert.deepEqual(now({ orange: 3, green: 1 }), ['3/1', true, false]); assert.deepEqual(now({ blue: 5 }), ['2/3', false, false])
  assert.deepEqual(now({ orange: 9 }, { ...bear, Power: '*', Toughness: '1+*' }), ['*/1+*−9', true, false], 'nobody can tell'); assert.equal(now({}, { Type: 'Artifact - Vehicle', Power: '3', Toughness: '3' }), null)
  for (const more of [{ faceUp: false }, { on: 'x' }, { zone: 'Graveyard' }]) assert.equal(vitalsOf(magic, printed(magic, bear, more)), null)
})
test('HP go down by what each damage counter stands for', () => {
  const now = (white: number) => vitalsOf(pokemon, printed(pokemon, { Stage: 'Basic', HP: '50' }, { counters: { white } }))!
  assert.deepEqual(now(1), { power: null, health: '40', hurt: true, beaten: false }); assert.ok(now(5).beaten); assert.ok(now(9).beaten)
})
test('both games have a button for damage', () => {
  for (const [o, fields, label, color] of [[magic, bear, '+1 damage', 'orange'], [pokemon, { Stage: 'Basic', HP: '50' }, '+10 damage', 'white'], [pokemon, { Stage: 'Stage 1 - Elf', HP: '50' }, '+10 damage', 'white']] as const) {
    const f = { ours: o, views: [printed(o, fields)], me: 0, seat: seats(2)[0], lines: {} } as unknown as Field, b = buttonsFor(f, 'c').find(q => q.label === label)!
    assert.deepEqual(press(b, f, 'c').steps, [{ do: 'counter', ids: ['c'], color, by: 1 }])
  }
  for (const bad of [{ kinds: ['dragon'], health: 'HP', changes: {} }, { kinds: [], changes: {} }, { kinds: [], health: 'HP', changes: { pink: [0, 1] } }, { kinds: [], health: 'HP', changes: { green: [1] } }]) assert.throws(() => checkVitals({ ...magic, vitals: bad as never }), JSON.stringify(bad))
})
const ids = (views: CardView[], showing: string[] = []) => standing(views, ['creature'], new Set(showing)).map(v => v.id)
test('one hologram for a stack of equal cards, and none for cards that are attached or face down', () => {
  assert.deepEqual(ids([view('a'), view('land', { kind: 'land', x: 3 })]), ['a']); assert.deepEqual(ids([view('a'), view('land', { kind: 'land', x: 3 })], ['land']), ['a', 'land'])
  const stack = [0, 1, 2].map(i => view(`t${i}`, { name: 'Soldier', index: i, x: i * 0.12, z: i * 0.05 })); assert.deepEqual(ids(stack), ['t2']); assert.deepEqual(ids([...stack, view('t3', { name: 'Soldier', index: 3, x: 1 })]), ['t2', 't3'], 'one that lies beside it has its own')
  assert.deepEqual(ids([stack[0], view('other', { index: 1, x: 0.1 })]), ['t0', 'other']); assert.deepEqual(ids([view('stage 1', { index: 0, on: 'stage 2', under: true }), view('aura', { on: 'stage 2' }), view('stage 2', { index: 2 })], ['aura']), ['stage 2'])
  assert.deepEqual(ids([view('x', { faceUp: false, front: null }), view('y', { front: { url: '', name: 'y', text: '', kind: 'creature' } })], ['x']), [], 'without art there is none')
  assert.deepEqual(ids([view('s1', { zone: '*Stadium', kind: 'stadium' }), view('s2', { zone: '*Stadium', kind: 'stadium', index: 1 })], ['s1', 's2']), ['s2'])
})
function shown(t: TestContext, ...views: CardView[]) {
  const before = { ...options }; t.after(() => Object.assign(options, before)); Object.assign(options, { calm: false, holograms: true, quality: 'high' })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const scene = new Scene(), cards = new Map<string, Card>(), clock = { now: 0 }, eye = new Vector3(0, 2, 5)
  const set = (...all: CardView[]) => { cards.clear(); for (const v of all) cards.set(v.id, { view: v, t: 1, now: { p: new Vector3(v.x, 0.02, v.z), q: new Quaternion() }, front: { picture: { image: { width: 600, height: 840 } } as Texture, users: 1 } } as Card) }; set(...views)
  const h = new Holograms(scene, cards, ['creature'], () => {}, () => clock.now), run = (s: number) => { let moving = false; for (let i = 0; i < s * 20; i++) { clock.now += 50; moving = h.update(0.05, eye) } return moving }
  return { h, scene, cards, set, run, eye }
}
test('creatures keep theirs and then stand still, other cards show it for 10 seconds', t => {
  const { h, run, scene, set } = shown(t, view('elf'), view('ring', { kind: 'artifact', x: 2 })); h.sync(); run(2); assert.deepEqual(h.seen, ['elf'], 'what was there before is not shown again')
  assert.equal(run(1), false, 'nothing has to be drawn again and again'); h.sync(['ring']); assert.equal(run(0.2), true); run(1); assert.deepEqual(h.seen, ['elf', 'ring'])
  run(SHOWN / 1000 / 2); h.sync(); run(SHOWN / 1000 / 2 - 2); assert.deepEqual(h.seen, ['elf', 'ring'], 'other moves do not change the time'); run(2); assert.deepEqual(h.seen, ['elf']); h.sync(); run(1); assert.equal(scene.children.length, 1)
  set(view('elf', { faceUp: false, front: null })); h.sync(); run(1); assert.equal(scene.children.length, 0); set(view('elf')); h.sync(['elf']); run(1); assert.deepEqual(h.seen, ['elf'])
})
test('those that stay are half as big again, those shown for a moment twice as big', t => {
  const { h, run, scene } = shown(t, view('elf'), view('ring', { kind: 'artifact', x: 2 })); h.sync(['ring']); run(1)
  const [elf, ring] = scene.children.map(m => m.scale); assert.ok(Math.abs(elf.x - 0.54 * 1.5) < 1e-9); assert.ok(Math.abs(ring.x - 0.54 * 2) < 1e-9); assert.ok(Math.abs(ring.y / elf.y - 2 / 1.5) < 1e-9)
})
test('numbers stand at the right below the art, change with damage, and go away with the hologram of a beaten card', t => {
  const real = globalThis.document, said: string[] = [], g = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 40 }) : k === 'fillText' ? (s: string) => said.push(s) : () => {}), set: () => true })
  globalThis.document = { createElement: () => ({ getContext: () => g }) } as unknown as Document; t.after(() => { globalThis.document = real })
  const { scene, cards, set, eye } = shown(t), elf = (orange: number) => { const v = view('elf', { counters: { orange } }); v.front!.vitals = { power: '2', health: '3' }; return v }
  const h = new Holograms(scene, cards, ['creature'], () => {}, () => 0, v => vitalsOf(magic, v)), go = (n: number) => { said.length = 0; set(elf(n)); h.sync(); for (let i = 0; i < 30; i++) h.update(0.05, eye) }
  go(0); assert.deepEqual(said, ['2/', '3']); const [art, text] = scene.children; assert.equal(scene.children.length, 2)
  assert.ok(Math.abs(text.position.x + text.scale.x / 2 - art.position.x - art.scale.x / 2) < 1e-9, 'their right edges meet'); assert.ok(text.scale.y < 0.12 * 1.5, 'it ends below the art')
  go(1); assert.deepEqual(said, ['2/', '2']); assert.equal(scene.children.length, 2); go(3); assert.equal(scene.children.length, 0); go(2); assert.deepEqual(h.seen, ['elf']); assert.equal(scene.children.length, 2)
})
test('they catch no clicks, turn to whoever looks, and let the card you point at be seen', t => {
  const { h, run, scene, eye } = shown(t, view('elf')); h.sync(); run(1); const [m] = scene.children, ray = new Raycaster(eye, new Vector3(0, 0.3, 0).sub(eye).normalize())
  assert.deepEqual(ray.intersectObjects(scene.children, true), []); assert.equal(m.rotation.y, 0); eye.set(5, 2, 0); run(0.1); assert.ok(Math.abs(m.rotation.y - Math.PI / 2) < 1e-9); assert.equal(m.rotation.x, 0)
  const at = new Vector3(), from = new Vector3(0, 2, 5); assert.ok(covers(at, 0.5, 0.5, from, new Vector3(0, 0, -0.5))); assert.ok(!covers(at, 0.5, 0.5, from, new Vector3(0, 0, 0.5)), 'in front of it'); assert.ok(!covers(at, 0.5, 0.5, from, new Vector3(1, 0, -0.5)), 'beside it'); assert.ok(!covers(at, 0.5, 0.5, from, new Vector3(0, 0, -4)), 'seen over it')
  const light = () => (m as unknown as { material: { uniforms: { light: { value: number } } } }).material.uniforms.light.value; eye.set(0, 2, 5); run(1); assert.equal(light(), 1); for (let i = 0; i < 20; i++) h.update(0.05, eye, 'elf'); assert.ok(light() < 0.3); run(1); assert.equal(light(), 1)
})
test('less movement shows them at once, and Options can switch them off', t => {
  const { h, run, scene } = shown(t, view('elf')); options.calm = true; h.sync(); assert.equal(run(0.05), false); assert.deepEqual(h.seen, ['elf'])
  options.holograms = false; run(0.05); assert.equal(scene.children.length, 0); options.holograms = true; run(0.05); assert.deepEqual(h.seen, ['elf'])
})
test('equal cards share one picture of their art, and pictures nobody needs are thrown away', async t => {
  let made = 0, gone = 0; const real = { fetch: globalThis.fetch, bitmap: globalThis.createImageBitmap }; t.after(() => { globalThis.fetch = real.fetch; globalThis.createImageBitmap = real.bitmap })
  globalThis.fetch = (async (u: string) => (u.includes('none') ? new Response('', { status: 404 }) : new Response('x'))) as typeof fetch; globalThis.createImageBitmap = (async () => { made++; return { width: 500, height: 400, close() {} } }) as unknown as typeof createImageBitmap
  const own = (id: string, art: string, x: number) => { const v = view(id, { x }); v.front!.art = { url: `/img/${art}` }; return v }, { h, run, scene, set } = shown(t), come = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)) }
  set(own('a', 'one', 0), own('b', 'one', 2), own('c', 'none', 4)); h.sync(); await come(); run(1); assert.deepEqual(h.seen, ['a', 'b'], 'without art the card is just a card'); assert.equal(made, 1)
  const texture = (scene.children[0] as unknown as { material: { uniforms: { map: { value: Texture } } } }).material.uniforms.map.value; texture.addEventListener('dispose', () => gone++)
  for (let i = 0; i < 40; i++) { set(own(`n${i}`, `n${i}`, 0)); h.sync(); await come(); run(1) }
  assert.equal(gone, 1); assert.ok(h.pictures <= 13); assert.equal(scene.children.length, 1)
})
test('only the Active of a plugin that says so has its papers aside, and only for the reader\'s own side', () => {
  const at = (seat: number, z: number) => toTable(seats(2)[seat], 0, z), card = (holder: number, x: number, z: number) => view('a', { holder, x, z })
  const mine = at(0, -0.72)
  assert.equal(asideOf(pokemon, seats(2)[0], card(0, mine.x, mine.z), true), true, 'your Active')
  assert.equal(asideOf(pokemon, seats(2)[0], card(0, mine.x, mine.z), false), false, 'the same across the table is not')
  assert.equal(asideOf(pokemon, seats(2)[0], card(0, at(0, 0.58).x, at(0, 0.58).z), true), false, 'your Bench stays')
  assert.equal(asideOf(pokemon, seats(2)[1], card(1, at(1, -0.72).x, at(1, -0.72).z), true), true, 'whoever holds the Active, on its own side')
  assert.equal(asideOf(magic, seats(2)[0], card(0, mine.x, mine.z), true), false, 'magic does not say so')
  assert.equal(asideOf(pokemon, seats(2)[0], { ...card(0, mine.x, mine.z), zone: 'Discard' }, true), false, 'a card in a pile is no card in play')
  assert.throws(() => checkPapers({ ...pokemon, slots: pokemon.slots.map(s => (s.key === 'active' ? { ...s, papers: 'front' } : s)) } as unknown as Ours), 'only "aside" is known')
  assert.throws(() => checkPapers({ ...pokemon, slots: pokemon.slots.map(s => (s.key === 'bench' ? { ...s, papers: 'aside' } : s)) } as unknown as Ours), 'a row of slots cannot have papers aside')
  assert.doesNotThrow(() => checkPapers(pokemon))
})
