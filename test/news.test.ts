import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test, type TestContext } from 'node:test'
import { gzipSync } from 'node:zlib'
import { CardDb } from '../server/cardDb.ts'
import { Downloads } from '../server/downloads.ts'
import { Editor, openPack } from '../server/editor.ts'
import type { Fronts } from '../server/fronts.ts'
import { convert, type ScryfallCard } from '../plugins/magic/card.ts'
import { magicNews } from '../plugins/magic/news.ts'
import { type News, withNews } from '../server/news.ts'
import { type PluginData, Plugins } from '../server/plugins.ts'
import { pagesUrl } from '../plugins/pokemon/bulbapedia.ts'
import { convertPokemon, match, pokemonNews } from '../plugins/pokemon/news.ts'
import type { CardRow, Pack } from '../shared/lackey/files.ts'

const site = { files: new Map<string, Buffer>(), asked: [] as string[] }
const web = createServer((req, res) => {
  let body = ''; req.on('data', d => { body += d }); req.on('end', () => { const p = decodeURIComponent(req.url!) + (body ? ` ${/sets/.test(body) ? 'sets' : 'cards'}` : ''); site.asked.push(p); const f = site.files.get(p); if (f) res.end(f); else { res.statusCode = 404; res.end() } })
})
await new Promise<void>(ok => web.listen(0, '127.0.0.1', ok)); after(() => web.close())
const base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`, put = (p: string, v: unknown) => site.files.set(p, Buffer.isBuffer(v) ? v : Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)))

const row = (name: string, set: string, face: string, fields: Record<string, string> = {}): CardRow => ({ name, set, faces: [face], fields })
const own = (cards: CardRow[], more: Partial<PluginData> = {}): PluginData => ({ info: { definitions: {}, deckZones: [], zones: [] } as unknown as PluginData['info'], cards, formats: [], packs: [], warnings: [], ...more })
const legal = (l: string) => ({ standard: l, pioneer: l, modern: l, legacy: 'legal', vintage: 'legal', commander: 'legal', pauper: 'not_legal' })
const card = (name: string, set: string, n: string, more: Partial<ScryfallCard> = {}): ScryfallCard => ({ id: `${set}-${n}`, name, set, collector_number: n, layout: 'normal', lang: 'en', released_at: '2026-01-01', set_type: 'expansion', rarity: 'common', digital: false, games: ['paper'], type_line: 'Creature — Elf', mana_cost: '{G}', cmc: 1, colors: ['G'], color_identity: ['G'], power: '1', toughness: '1', oracle_text: '', legalities: legal('legal'), ...more })
function setup(t: TestContext) {
  site.files.clear(); site.asked.length = 0
  const dir = mkdtempSync(join(tmpdir(), 'news-')), db = new CardDb(join(dir, 'cards.db')), downloads = new Downloads({ retryMs: 5 }); downloads.allowPrivate = true
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }) }); return { dir, db, downloads }
}

test('cards are written the way the Magic plugin does it', () => {
  const [a] = convert(card('Æther Dragon', 'new', '5', { type_line: 'Legendary Creature — Dragon', oracle_text: 'Flying (It cannot be blocked.)\nChoose one —\n• Scry 2.\n• Create two 1/1 green Elf creature tokens.', color_identity: ['R', 'W'], rarity: 'mythic', all_parts: [{ id: 't', component: 'token', name: 'Elf' }] }), s => s, () => '[new] Elf (G 1/1)')
  assert.equal(a.name, 'Aether Dragon'); assert.equal(a.fields.Type, 'Legendary Creature - Dragon'); assert.equal(a.fields.ColorID, 'RW'); assert.equal(a.fields.Rarity, 'M')
  assert.equal(a.fields.Text, 'Flying | Choose one - | - Scry 2. | - Create two 1/1 green Elf creature tokens.')
  assert.equal(a.fields.Script, '<s><a>y</a><l>Initialize</l><f>/ch</f></s> <s><l>Create Elf</l><f>/spawnx2 [new] Elf (G 1/1)</f></s> <s><l>Scry 2</l><f>/vp1pt2</f></s>')
  const side = (name: string, type_line: string, mana_cost = '') => ({ name, type_line, mana_cost, oracle_text: '', colors: [], image_uris: { large: 'x' } })
  const two = convert(card('Day // Night', 'new', '6', { layout: 'transform', card_faces: [side('Day', 'Creature — Human', '{W}'), side('Night', 'Creature — Werewolf')] }), s => s)
  assert.deepEqual(two.map(r => [r.name, r.faces[0], r.fields.Type]), [['Day', 'new/6a', 'Creature - Human'], ['[new] Night', 'new/6b', 'Token Creature - Werewolf']]); assert.match(two[0].fields.Script, /Transform.*\/spawn \[new\] Night/)
  assert.equal(convert(card('Fire // Ice', 'new', '7', { layout: 'split', type_line: 'Instant // Instant', card_faces: [{ name: 'Fire', mana_cost: '{R}', oracle_text: 'Burn.' }, { name: 'Ice', mana_cost: '{U}', oracle_text: 'Tap.' }] }), s => s)[0].fields.Text, 'Burn. // Tap.')
  assert.equal(convert(card('Elf', 'tnew', '1', { layout: 'token', set_type: 'token', type_line: 'Token Creature — Elf', oracle_text: 'Trample, haste' }), () => 'new')[0].name, '[new] Elf (G 1/1 Trample Haste)')
})

const news = (cards: News['cards'], more: Partial<News> = {}): News => ({ stamp: 's', checked: 0, from: 'x', cards, packs: [], ...more })
test("the plugin's own card always wins, and previews are in no format", () => {
  const base = own([row('Bolt', 'old', 'old/1'), row('Late', 'nw', 'nw/2a')], { formats: [{ label: 'Modern', sets: ['old'] }, { label: 'House', sets: ['old'] }] })
  const all = withNews(base, news([{ key: 'nw/2', out: '2026-01-01', row: row('Late', 'nw', 'nw/2a') }, { key: 'nw/3', out: '2026-06-01', row: row('Soon', 'nw', 'nw/3') }, { key: 'old/9', out: '2025-01-01', other: true, row: row('Bolt', 'old', 'old/9') }], { legal: { formats: ['Standard', 'Modern'], names: { bolt: '-L', late: 'BR', soon: 'LL' } } }), '2026-03-01')
  assert.deepEqual(all.cards.map(c => c.faces[0]), ['old/9', 'old/1', 'nw/2a', 'nw/3'], 'an odd picture comes before the normal one')
  assert.deepEqual(all.cards.map(c => c.fields), [{ Legal: 'Modern' }, { Legal: 'Modern' }, { Legal: 'Modern', Banned: 'Standard', Restricted: 'Modern' }, { Preview: '2026-06-01' }])
  assert.deepEqual(all.formats.map(f => f.label), ['Standard', 'Modern', 'House'])
  const pack = (set: string): Pack => ({ title: set, doubles: false, common: [{ field: 'Set', test: 'IS', data: set }], chances: [] })
  const more = withNews(own([row('A', 'S1', 'S1_1')], { formats: [{ label: 'Now', sets: ['S1'] }, { label: 'Then', sets: ['S0'] }], packs: [pack('S0'), pack('S1')] }), news([], { sets: ['S2'] }))
  assert.deepEqual(more.formats.map(f => f.sets), [['S1', 'S2'], ['S0']])
})

test('Magic news: new cards, formats and real boosters, and only asked for when something changed', async t => {
  const { dir, db, downloads } = setup(t); let now = Date.parse('2026-03-01')
  const set = (code: string, released_at: string, card_count: number, more = {}) => ({ code, name: code.toUpperCase(), set_type: 'expansion', released_at, card_count, digital: false, ...more })
  const sets = [set('old', '2020-01-01', 3), set('new', '2026-01-01', 4), set('tnew', '2026-01-01', 1, { set_type: 'token', parent_set_code: 'new' }), set('fut', '2026-04-01', 1)]
  const cards = [card('Known', 'old', '1', { released_at: '2020-01-01', legalities: legal('banned') }), card('Known', 'old', '2', { released_at: '2020-01-01', legalities: legal('banned') }), card('Forgotten', 'old', '3', { released_at: '2020-01-01' }),
    card('Fresh', 'new', '1', { all_parts: [{ id: 'tnew-1', component: 'token', name: 'Imp' }] }), card('Rarest', 'new', '2', { rarity: 'rare' }), card('Known', 'new', '3', { booster: false, legalities: legal('banned') }), card('Arena', 'new', '4', { games: ['arena'], digital: true }), card('Art', 'new', '5', { set_type: 'memorabilia' }),
    card('Imp', 'tnew', '1', { layout: 'token', set_type: 'token', type_line: 'Token Creature — Imp', colors: ['B'] }), card('Tomorrow', 'fut', '1', { released_at: '2026-04-01', legalities: legal('not_legal') })]
  put('/s/sets', { data: sets }); put('/s/bulk-data', { data: [{ type: 'default_cards', jsonl_download_uri: `${base}/bulk.gz` }] }); put('/bulk.gz', gzipSync(cards.map(c => JSON.stringify(c)).join('\n')))
  put('/m/NEW.json.gz', gzipSync(JSON.stringify({ data: { code: 'NEW', name: 'New', cards: [{ uuid: 'a', number: '1' }, { uuid: 'b', number: '2' }], tokens: [], booster: { play: { name: 'New Play Booster', boosters: [{ contents: { common: 2, rare: 1 }, weight: 1 }], sheets: { common: { cards: { a: 5, gone: 5 }, allowDuplicates: true }, rare: { cards: { b: 1 } } } }, arena: { boosters: [], sheets: {} } } } })))
  const source = magicNews(downloads, { scryfall: `${base}/s`, mtgjson: `${base}/m`, now: () => now }), plugin = own([row('Known', 'old', 'old/1')])
  const got = (await source(plugin, null, () => {}))!
  assert.deepEqual(got.cards.map(c => c.row.name).sort(), ['Forgotten', 'Fresh', 'Known', 'Rarest', 'Tomorrow', '[new] Imp (B 1/1)'], 'no second picture of an old card, no digital or art cards')
  const all = withNews(plugin, got, '2026-03-01'); await db.replace('magic', '1', all.cards)
  assert.match(db.search('magic', 'fresh').cards[0].fields.Script, /\/spawn \[new\] Imp \(B 1\/1\)/); assert.equal(db.find('magic', { name: 'Known' })!.set, 'old', 'a plain list gets the normal picture')
  const p = { id: 'magic', data: all }, editor = new Editor({} as Plugins, db, {} as Fronts); assert.deepEqual(editor.legal(p as never, 'Standard', ['Fresh', 'Known', 'Tomorrow']), { illegal: ['Known', 'Tomorrow'], banned: ['Known'], single: [] })
  assert.deepEqual(db.search('magic', '', 0, 9, { legal: 'Standard', one: true }).cards.map(c => c.name).sort(), ['Forgotten', 'Fresh', 'Rarest']); assert.equal(db.search('magic', 'pioneer').total, 0, 'names of formats are no text of a card'); assert.equal(db.search('magic', 'banned:pioneer').total, 2)
  const pack = all.packs.find(k => k.title === 'New Play Booster')!; assert.deepEqual(openPack(db, 'magic', pack).cards.map(c => c.name), ['Fresh', 'Fresh', 'Rarest'])
  assert.equal(all.packs.length, 2, 'nothing for a set that is not out')

  site.asked.length = 0; now += 86_400_000; const again = (await source(plugin, got, () => {}))!; assert.deepEqual(site.asked, ['/s/sets']); assert.equal(again.stamp, got.stamp)
  sets[1].card_count++; put('/s/sets', { data: sets }); await source(plugin, again, () => {}); assert.ok(site.asked.includes('/bulk.gz'))
  site.asked.length = 0; now = Date.parse('2026-04-02'); await source(plugin, again, () => {}); assert.ok(site.asked.includes('/bulk.gz'), 'a set that comes out is read again')
  void dir
})

test('Pokémon news: sets are recognised by their cards, new sets get boosters and formats', async t => {
  const { downloads } = setup(t), image = (s: string, n: string) => `https://assets.tcgdex.net/en/x/${s}/${n}`
  const dex = (id: string, releaseDate: string, names: string[], first = 1, serie = 'sv') => ({ id, name: `Set ${id}`, releaseDate, serie: { id: serie }, cards: names.map((name, i) => ({ localId: String(first + i).padStart(3, '0'), name, image: image(id, String(first + i)) })) })
  const animals = ['Acra', 'Budoof', 'Combuzz', 'Dotto', 'Eevoo', 'Fadough'], many = Array.from({ length: 50 }, (_, i) => `Mon${String.fromCharCode(97 + i % 26)}${i}`)
  const sets = [dex('sv1', '2023-02-01', [...animals, 'Glumm ex']), dex('gal', '2023-02-01', ['Hoppo', 'Ilna', 'Jinxa', 'Klonk', 'Wavecalf']), dex('sv2', '2026-02-01', many), dex('P1', '2026-02-01', animals, 1, 'tcgp')]
  put('/en/sets', sets.map(s => ({ id: s.id, cardCount: { total: s.cards.length } }))); put('/graphql sets', { data: { sets } }); put('/en/sets/sv2', { abbreviation: { official: 'ZZZ' } })
  const plugin = own([...animals.map((n, i) => row(`${n} (AAA)`, 'AAA', `AAA_00${i + 1}`)), ...['Hoppo', 'Ilna', 'Jinxa', 'Klonk', 'Wavecalf'].map((n, i) => row(`${n} (AAA)`, 'AAA', `AAA_1${i + 1}`))], { packs: [{ title: 'A Booster', doubles: false, common: [{ field: 'Set', test: 'IS', data: 'AAA' }], chances: [{ weight: 1, parts: [{ count: 3, rules: [{ field: 'Rarity', test: 'IS', data: 'Common' }] }] }] }], formats: [{ label: 'Standard', sets: ['AAA'] }] })
  const answer = (id: string) => sets.find(s => s.id === id)!.cards.map(c => ({ ...c, id: `${id}-${c.localId}`, category: 'Pokemon', rarity: 'Common', hp: 60, types: ['Grass'], stage: 'Basic' }))
  put('/graphql cards', { data: { cards: [...answer('sv1'), ...answer('sv2')] } })
  const source = pokemonNews(downloads, { api: base, now: () => Date.parse('2026-03-01') }), got = (await source(plugin, null, () => {}))!
  assert.equal(got.cards.length, 51); assert.equal(got.cards[0].row.name, 'Glumm ex (AAA)'); assert.equal(got.cards[1].row.set, 'ZZZ'); assert.ok(!got.cards.some(c => /Hoppo|Acra/.test(c.row.name)), 'a gallery that goes on with the numbers is known')
  assert.equal(got.pictures!.paths.aaa_12, 'x/gal/2'); assert.equal(got.pictures!.paths.zzz_001, 'x/sv2/1')
  const all = withNews(plugin, got); assert.deepEqual(all.formats[0].sets, ['AAA', 'ZZZ']); assert.equal(all.packs[1].title, 'Set sv2 Booster'); assert.equal(all.packs[1].common[0].data, 'ZZZ')
  site.asked.length = 0; await source(plugin, got, () => {}); assert.deepEqual(site.asked, ['/en/sets'])
})
test('Pokémon news: cards in doubt are looked up in Bulbapedia, and numbers may go on with H1', async t => {
  const { downloads } = setup(t), names = ['Acra', 'Budoof', 'Combuzz', 'Dotto', 'Eevoo', 'Fadough', 'Glumm', 'Hoppo', 'Ilna', 'Jinxa', 'Klonk', 'Lampo', 'Minnu', 'Nidda', 'Oddo', 'Pikka', 'Quill', 'Rattu'], extra = names.slice(0, 5), ids = [...names.map((n, i) => [n, String(i + 1)]), ...extra.map((n, i) => [n, `H${i + 1}`])]
  const now = "Flip a coin. If heads, the Defending Pokémon can't retreat during your next turn.", next = now.replace('your next', "your opponent's next"), text = (n: string, odd: string) => (n === 'Acra' ? odd : 'Draw a card.')
  const sets = [{ id: 'e1', name: 'Tides', releaseDate: '2003-01-01', serie: { id: 'e' }, cards: ids.map(([name, localId]) => ({ localId, name, image: null })) }]
  const file = (name: string, v: unknown) => { const text = JSON.stringify(v), b = Buffer.alloc(512 + Math.ceil(Buffer.byteLength(text) / 512) * 512); b.write(name, 0); b.write(Buffer.byteLength(text).toString(8).padStart(11, '0'), 124); b.write('0', 156); b.write(text, 512); return b }
  put('/en/sets', [{ id: 'e1', cardCount: { total: ids.length } }]); put('/graphql sets', { data: { sets } }); put('/graphql cards', { data: { cards: ids.map(([name, localId]) => ({ id: `e1-${localId}`, localId, name, image: null, category: 'Pokemon', hp: 60, types: ['Water'], retreat: 1, attacks: [{ name: 'Splash', cost: ['Water'], damage: 20, effect: text(name, next) }] })) } })
  put('/second.gz', gzipSync(Buffer.concat([file('x/sets/en.json', [{ id: 'e1', name: 'Tides', releaseDate: '2003/01/01' }]), file('x/cards/en/e1.json', ids.map(([name, number]) => ({ id: `e1-${number}`, number, name, hp: '60', types: ['Water'], convertedRetreatCost: 1, attacks: [{ name: 'Splash', cost: ['Water'], damage: '20', text: text(name, now) }] }))), Buffer.alloc(1024)])))
  const { pathname, search } = new URL(pagesUrl(['Acra (Tides 1)', 'Acra (Tides H1)'], `${base}/wiki`)), page = { slots: { main: { content: `{{Cardtext/Attack\n|cost={{e|Water}}\n|name=Splash\n|damage=20\n|effect=${next}\n}}` } } }
  put(decodeURIComponent(pathname + search), { query: { redirects: [{ from: 'Acra (Tides H1)', to: 'Acra (Tides 1)' }], pages: [{ title: 'Acra (Tides 1)', revisions: [page] }] } })
  const plugin = own(ids.map(([n], i) => row(`${n} (TI)`, 'TI', `TI_${String(i < names.length ? i + 1 : i - names.length + 51).padStart(3, '0')}`, { HP: '60', Type: 'Water', 'Retreat Cost': '1', Text: `[W] Splash: 20 damage. ${text(n, now).replace('é', 'e')}` }))), o = { api: base, second: `${base}/second.gz`, third: `${base}/wiki`, now: () => Date.parse('2026-03-01') }
  const got = (await pokemonNews(downloads, o)(plugin, null, () => {}))!, right = { Text: `[W] Splash: 20 damage. ${next.replace('é', 'e')}` }
  assert.equal(got.trouble, undefined); assert.deepEqual(got.fixes, { ti_001: right, ti_051: right }); assert.equal(site.asked.filter(p => p.startsWith('/wiki')).length, 1)
  // Without an answer everything stays as it was.
  site.files.delete(decodeURIComponent(pathname + search)); const later = (await pokemonNews(downloads, { ...o, now: () => Date.parse('2026-03-20') })(plugin, got, () => {}))!; assert.deepEqual(later.fixes, got.fixes); assert.match(later.trouble!, /could not be checked/)
})
test('cards numbered like H1 belong to the ones the plugin counts on with', async () => {
  const names = ['Acra', 'Budoof', 'Combuzz', 'Dotto', 'Eevoo', 'Fadough', 'Glumm', 'Hoppo', 'Ilna', 'Jinxa', 'Klonk', 'Lampo', 'Minnu', 'Nidda', 'Oddo', 'Pikka', 'Quill', 'Rattu'], extra = names.slice(0, 5), at = (n: string, i: number) => row(`${n} (TI)`, 'TI', `TI_${String(i).padStart(3, '0')}`)
  const { same } = await match([...names.map((n, i) => at(n, i + 1)), ...extra.map((n, i) => at(n, i + 51))], [{ id: 'e1', name: 'Tides', releaseDate: '2003-01-01', serie: { id: 'e' }, cards: [...names.map((name, i) => ({ localId: String(i + 1), name, image: null })), ...extra.map((name, i) => ({ localId: `H${i + 1}`, name, image: null }))] }])
  assert.equal(same.get('ti_001'), 'e1-1'); assert.equal(same.get('ti_051'), 'e1-H1'); assert.equal(same.get('ti_055'), 'e1-H5')
})
test('cards are written the way the Pokémon plugin does it', () => {
  const c = convertPokemon({ id: 'x', localId: '003', name: 'Mega Treetoad ex', image: null, category: 'Pokemon', rarity: 'Double rare', hp: 380, types: ['Grass'], stage: 'Stage2', retreat: 4, abilities: [{ type: 'Ability', name: 'Solar', effect: 'Move a {G} Energy' }], attacks: [{ name: 'Dump', cost: ['Grass', 'Colorless'], damage: '20×', effect: 'Heal this Pokémon.' }], weaknesses: [{ type: 'Fire', value: '×2' }] }, 'MEG', false, 'Vinetoad')
  assert.deepEqual(c.fields, { 'Set #': '#003', Type: 'Grass', Stage: 'Stage 2 (ex) (Mega) - Vinetoad', HP: '380', Weakness: 'Fire x2', 'Retreat Cost': '4', Rarity: 'Double Rare', Text: 'Ability: Solar. Move a [G] Energy. | [G][C] Dump: 20x damage. Heal this Pokemon. | When your Mega Evolution Pokemon ex is Knocked Out, your opponent takes 3 Prize cards.' })
})

test('a plugin with news: laid on top, kept after a failure and after a restart', async t => {
  const { dir, db, downloads } = setup(t), INFO = '<plugin><gamezone><label>Deck</label></gamezone><deckzone><label>Deck</label></deckzone></plugin>'
  put('/p.txt', INFO); put('/c.txt', 'Name\tSet\tImageFile\tType\nAnt\tS1\tant\tUnit'); put('/u.txt', ['Test\t01-01-26', `plugins/Test/plugininfo.txt\t${base}/p.txt\t`, `plugins/Test/sets/a.txt\t${base}/c.txt\t`, 'CardGeneralURLs:', `${base}/img/`].join('\n'))
  let broken = false, stamp = '1'; const make = () => new Plugins({ dir: join(dir, 'plugins'), downloads, db, news: { test: async () => { if (broken) throw new Error('no answer'); return news([{ key: 'bee', out: '2020-01-01', row: row('Bee', 'S2', 'bee') }], { stamp, checked: 5, pictures: { base: `${base}/large/`, ending: '.jpg', paths: { bee: 'b' } } }) } } }), plugins = make(), p = () => plugins.installed.get('test')!
  await plugins.update(`${base}/u.txt`); assert.equal(db.search('test', '').total, 2); assert.equal(p().own.cards.length, 1); assert.equal(plugins.status()[0].news!.cards, 1)
  put('/large/b.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(90, 1)])); p().pictures.want('x', 's2/bee.jpg', 1); while (downloads.running || downloads.waiting) await new Promise(r => setTimeout(r, 5)); assert.equal(p().pictures.state('s2/bee.jpg'), 'here')
  broken = true; await plugins.update(`${base}/u.txt`); assert.equal(db.search('test', 'bee').total, 1); assert.equal(plugins.status()[0].news!.error, 'no answer'); assert.equal(plugins.status()[0].error, null)
  const again = make(); await again.open(); assert.equal(again.installed.get('test')!.data.cards.length, 2)
  // The author adds the card: it is there once.
  broken = false; stamp = '2'; put('/c.txt', 'Name\tSet\tImageFile\tType\nAnt\tS1\tant\tUnit\nBee\tS2\tbee\tOwn'); await plugins.update(`${base}/u.txt`); const bees = db.search('test', 'bee'); assert.equal(bees.total, 1); assert.equal(bees.cards[0].fields.Type, 'Own')
})
