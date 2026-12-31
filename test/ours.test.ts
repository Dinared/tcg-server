import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game, parseCommand, type Print, type Rules } from '../server/game.ts'
import { readOurs } from '../server/ours.ts'
import { CARD_H, CARD_W, seats, tableTop, toSeat, toTable } from '../shared/layout.ts'
import { betweenFault, checkTax, homePlaces, tidy, tokenPlaces, type Button, buttonsFor, change, type Done, dropped, dropPlace, type Field, inSlot, kindOf, layOut, matches, type Ours, pileButtons, PLAIN, press, slotOf } from '../shared/ours.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, TABLE, type Zone } from '../shared/zones.ts'

const pokemon = readOurs('plugins').get('pokemon') as Ours, magic = readOurs('plugins').get('magic') as Ours, SEATS = seats(10)
const zone = (key: string, owner: boolean, others: boolean): Zone => ({ key, label: key === HAND ? 'Hand' : key, owner, others, shared: false, x: 0, z: 0 })
const FIELDS: Record<string, Record<string, string>> = {
  Forest: { Type: 'Basic Land - Forest' }, Island: { Type: 'Basic Land - Island' }, Elf: { Type: 'Creature - Elf' }, Boss: { Type: 'Legendary Creature - Elf' }, Grudge: { Type: 'Enchantment - Aura' }, Sword: { Type: 'Artifact - Equipment' }, Bolt: { Type: 'Instant' }, Soldier: { Type: 'Token Creature - Soldier' }, Jace: { Type: 'Legendary Planeswalker - Jace' }, Ring: { Type: 'Artifact' }, Treasure: { Type: 'Token Artifact - Treasure' },
  'Cindling (BS)': { Stage: 'Basic', HP: '50' }, 'Shellpup (BS)': { Stage: 'Basic', HP: '40' }, 'Cindrake (BS)': { Stage: 'Stage 1 - Cindling', HP: '80' }, 'Cindragon (BS)': { Stage: 'Stage 2 - Cindrake', HP: '120' },
  Fire: { Stage: 'Energy - Basic' }, Pool: { Stage: 'Trainer - Stadium' }, Lake: { Stage: 'Trainer - Stadium' }, Belt: { Stage: 'Trainer - Pokemon Tool' }, Potion: { Stage: 'Trainer - Item' }, Fossil: { Stage: 'Trainer - Item', HP: '60' },
}
/** A table where a player presses buttons, the way the client does. */
function table(cards: string[], seat = 0, ours = pokemon) {
  if (ours.setup) ours = { ...ours, setup: { ...ours.setup, auto: undefined } }
  const MAGIC = ours === magic, names = MAGIC ? ['Library', 'Graveyard', 'Exiled', 'Command', 'Sideboard'] : ['Deck', 'Discard', 'Prizes', 'Lost Zone']
  const { set } = layOut({ zones: [zone(HAND, true, false), ...names.map(n => { const open = /Discard|Lost|Grave|Exiled/.test(n); return zone(n, open, open) })], deck: names[0], discard: names[1], loads: {} }, ours)
  const rules = { ...set, version: 2, stats: MAGIC ? [{ label: 'Life', initial: 20 }, ...magic.stats!] : [], globals: [], phases: [], actions: [], cardActions: [], chat: [], worth: { white: 10 }, peek: true, backs: false, ours } as unknown as Rules, game = new Game(rules)
  game.sit(seat); if (MAGIC) game.sit(seat + 1); game.load(seat, cards.map((name): { print: Print; zone: string } => ({ print: { plugin: 'pokemon', name, set: 'S', faces: [name], fields: FIELDS[name] ?? {} }, zone: MAGIC && name.startsWith('Boss') ? 'Command' : names[0] })))
  const front = (p: Print) => ({ url: p.name, name: p.name, text: '', ...kindOf(ours, p.fields) })
  const views = (): CardView[] => {
    const v = game.view(seat, front), rest = { x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null }, out: CardView[] = []
    for (const [k, l] of Object.entries(v.zones)) { const [s, z] = k.split('/'), n = typeof l === 'number' ? l : l.length; for (let index = 0; index < n; index++) { const c = typeof l === 'number' ? null : l[index]; out.push({ ...rest, id: c ? c.id : `~${s}.${index}.${z}`, owner: Number(s), holder: Number(s), zone: z, index, faceUp: !!c, front: c?.front ?? null, tax: c?.tax }) } }
    v.table.forEach((c, index) => out.push({ ...rest, ...c, counters: c.counters ?? {}, note: c.note ?? '', hover: false, still: false, on: c.on ?? null, back: null, zone: TABLE, index, faceUp: c.up })); return out
  }
  const field = (): Field => ({ ours, views: views(), me: seat, seat: SEATS[seat], hidden: game.data.seats[seat].hidden, lines: { room: { ...rules, stats: rules.stats.map(s => s.label) } as unknown as Field['lines']['room'], ids: [], me: seat, spots: n => (ours.tokens ? tokenPlaces(field(), n, []) : Array.from({ length: n }, () => toTable(SEATS[seat], 0.68, -0.72))) } })
  const act = (d: Done): Done => { for (const s of d.steps) if (!('local' in s)) game.act(seat, s as Parameters<Game['act']>[1]); return d }
  const all = (name: string) => views().filter(v => v.front?.name.startsWith(name)), card = (name: string) => { const v = all(name)[0]; assert.ok(v, name); return v }
  const find = (l: Button[], label: string): Button => { const b = l.flatMap(q => [q, ...q.menu ?? []]).find(q => q.label.startsWith(label)); assert.ok(b, `${label} among ${l.map(q => q.label).join(', ')}`); return b }
  return {
    game, field, act, card, all, views,
    push: (id: string, label: string, target?: string) => { const f = field(), d = act(press(find(buttonsFor(f, id), label), f, id)); if (target) { assert.ok(d.pick, 'asks for a card'); act(d.pick.then(target, field())) } return d },
    bar: (label: string) => { const f = field(); return act(press(find(ours.bar, label), f, null)) },
    labels: (id: string) => buttonsFor(field(), id).map(b => b.label), slot: (name: string) => slotOf(field(), card(name)), count: (z: string) => views().filter(v => v.zone === z).length,
  }
}

test('kinds of Pokémon cards and what they evolve from', () => {
  const k = (f: Record<string, string>) => kindOf(pokemon, f)
  assert.deepEqual(k(FIELDS['Cindragon (BS)']), { kind: 'evolution', from: 'Cindrake', limit: 120, vitals: { health: '120' } })
  assert.deepEqual(k(FIELDS['Cindling (BS)']), { kind: 'pokemon', limit: 50, vitals: { health: '50' } }); assert.deepEqual(k(FIELDS.Fossil), { kind: 'pokemon', limit: 60, vitals: { health: '60' } })
  assert.deepEqual([FIELDS.Fire, FIELDS.Pool, FIELDS.Belt, FIELDS.Potion, {}].map(f => k(f).kind), ['energy', 'stadium', 'tool', 'trainer', undefined])
})
test('our mat is laid over the zones, and a zone that is gone is reported', () => {
  const { set, missing } = layOut({ zones: [zone('Deck', false, false), zone('New', true, true)], deck: 'Deck', discard: null, loads: {} }, pokemon)
  assert.deepEqual(missing.sort(), ['Discard', 'Lost Zone', 'Prizes']); assert.equal(set.zones.find(z => z.key === 'Deck')!.x, 2.65)
  assert.equal(set.zones.filter(z => z.shared).length, 1); assert.deepEqual(layOut(set, pokemon).set, set, 'a second time changes nothing')
})
test('damage in as few counters as possible', () => {
  assert.deepEqual(change(17, [10, 5, 1]), [{ chip: 10, n: 1 }, { chip: 5, n: 1 }, { chip: 1, n: 2 }]); assert.deepEqual(change(0, [10, 5, 1]), [])
})
for (const seat of [0, 1]) test(`a game with only buttons, from seat ${seat + 1}`, () => {
  const t = table(['Cindragon (BS)', 'Cindrake (BS)', 'Fire', 'Belt', 'Pool', 'Lake', 'Potion', 'Shellpup (BS)', 'Cindling (BS)', ...Array.from({ length: 12 }, (_, i) => `x${i}`)], seat)
  t.game.act(seat, { do: 'draw', n: 30 }); t.game.act(seat, { do: 'pile', ids: t.all('x').map(v => v.id), zone: 'Deck', at: 'top' })
  t.bar('Lay out 6 prizes'); assert.equal(t.count('Prizes'), 6)
  t.push(t.card('Cindling').id, 'Active, face down'); assert.equal(t.views().filter(v => v.zone === TABLE && !v.faceUp).length, 1)
  t.push(t.card('Shellpup').id, 'Bench, face down'); t.bar('Turn my Pokémon face up')
  assert.equal(t.slot('Cindling'), 'active'); assert.equal(t.slot('Shellpup'), 'bench')
  const home = toSeat(SEATS[seat], t.card('Cindling').x, t.card('Cindling').z); assert.ok(Math.abs(home.x) < 0.01 && Math.abs(home.z + 0.72) < 0.01)

  t.push(t.card('Fire').id, 'Attach to the Active'); t.push(t.card('Belt').id, 'Attach to…', t.card('Cindling').id)
  assert.equal(t.card('Fire').on, t.card('Cindling').id); assert.equal(t.card('Belt').on, t.card('Cindling').id)
  t.push(t.card('Cindling').id, '+50'); t.push(t.card('Cindling').id, 'Poisoned'); t.push(t.card('Cindling').id, 'Asleep')
  assert.deepEqual([t.card('Cindling').counters, t.card('Cindling').turn], [{ white: 5, blue: 1 }, 3])

  // Evolving keeps damage and cards, and cures.
  assert.ok(!t.labels(t.card('Cindragon').id).includes('Evolve Cindling')); assert.equal(matches(t.field(), t.card('Cindrake')).length, 1)
  const extra = t.card('Cindragon')
  assert.ok(matches(t.field(), { ...extra, front: { ...extra.front!, extraHosts: [t.card('Cindling').id] } }).some(h => h.id === t.card('Cindling').id))
  t.push(t.card('Cindrake').id, 'Evolve Cindling'); let c = t.card('Cindrake')
  assert.deepEqual([c.counters, c.turn, t.slot('Cindrake')], [{ white: 5 }, 0, 'active']); assert.ok(['Fire', 'Belt', 'Cindling'].every(n => t.card(n).on === c.id))
  t.push(t.card('Cindragon').id, 'Evolve Cindrake'); c = t.card('Cindragon')
  assert.ok(['Cindrake', 'Cindling'].every(n => t.card(n).x === c.x && t.card(n).z === c.z && t.card(n).on === c.id)); assert.notEqual(t.card('Fire').z, c.z)
  t.push(c.id, 'Devolve'); assert.equal(t.card('Cindragon').zone, HAND); assert.equal(t.card('Cindrake').on, null); assert.equal(t.card('Cindling').on, t.card('Cindrake').id); assert.deepEqual(t.card('Cindrake').counters, { white: 5 })
  assert.ok(t.labels(t.card('Cindrake').id).includes('Devolve')); assert.ok(!t.labels(t.card('Shellpup').id).includes('Devolve'))

  // Switching, both ways, takes the attached cards along and cures.
  t.push(t.card('Cindrake').id, 'Burned'); t.push(t.card('Cindrake').id, 'Switch with', t.card('Shellpup').id)
  assert.deepEqual([t.slot('Shellpup'), t.slot('Cindrake'), t.card('Fire').x, t.card('Cindrake').counters], ['active', 'bench', t.card('Cindrake').x, { white: 5 }])
  t.push(t.card('Cindrake').id, 'Make Active'); assert.equal(t.slot('Cindrake'), 'active')

  t.push(t.card('Pool').id, 'Play'); assert.equal(t.card('Pool').zone, '*Stadium'); t.push(t.card('Lake').id, 'Play'); assert.equal(t.card('Lake').zone, '*Stadium'); assert.equal(t.card('Pool').zone, 'Discard')
  t.push(t.card('Potion').id, 'Play'); assert.equal(t.slot('Potion'), 'play'); t.push(t.card('Potion').id, 'Discard'); assert.equal(t.card('Potion').zone, 'Discard')
  t.push(t.card('Cindrake').id, 'Knocked out'); assert.ok(['Cindrake', 'Cindling', 'Fire', 'Belt'].every(n => t.card(n).zone === 'Discard'))
  t.push(t.card('Shellpup').id, 'Make Active'); assert.equal(t.slot('Shellpup'), 'active')
  const hand = t.count(HAND); t.bar('Take a prize'); t.push(`~${seat}.2.Prizes`, 'Take this prize'); assert.deepEqual([t.count('Prizes'), t.count(HAND)], [4, hand + 2])
  t.bar('No Basic'); assert.equal(t.count(HAND), 7)
})
for (const [name, ours, deck, discard] of [['Pokémon', pokemon, 'Deck', 'Discard'], ['Magic', magic, 'Library', 'Graveyard']] as const) for (const seat of [0, 1]) test(`${name}: buttons for piles, from seat ${seat + 1}`, () => {
  const t = table(['Forest', 'Fire', ...Array.from({ length: 8 }, (_, i) => `x${i}`)], seat, ours), top = (z: string) => t.views().filter(v => v.zone === z && v.holder === seat).at(-1)!.id, push = (z: string, label: string) => { const f = t.field(), id = top(z); return t.act(press(pileButtons(f, id).find(b => b.label === label)!, f, id)) }
  push(deck, 'Draw'); push(deck, 'Draw'); assert.equal(t.count(HAND), 2); assert.deepEqual(push(deck, 'Shuffle').steps, [{ do: 'shuffle', zone: deck }]); assert.deepEqual(push(deck, 'Look through').steps, [{ do: 'browse', zone: deck }])
  push(deck, ours === magic ? 'Mill a card' : 'Discard the top card'); assert.equal(t.count(discard), 1); assert.deepEqual(push(discard, 'Look through').steps, [{ do: 'browse', zone: discard }]); push(discard, 'Top card to hand'); assert.deepEqual([t.count(discard), t.count(HAND), t.count(deck)], [0, 3, 7])
  // Every button works on a zone the game has, and none is about a single card.
  t.act({ steps: [{ do: 'transfer', from: deck, to: discard, pick: 'top', n: 5, at: 'top', up: true }], notes: [] })
  for (const [z, list] of Object.entries(ours.piles!)) { assert.ok(list.length <= 5); if (z !== 'Stadium') for (const b of list) { const d = press(b, t.field(), top(z)); assert.deepEqual([d.notes, d.steps.length, d.pick], [[], 1, undefined], `${z}: ${b.label}`) } }
  // Not for cards in the hand, nor for the piles of others.
  assert.deepEqual(pileButtons(t.field(), top(HAND)), []); assert.deepEqual(pileButtons({ ...t.field(), me: 5 }, top(deck)), [])
})
test('buttons for piles that no plugin of ours describes, and where each card has its own', () => {
  const t = table(Array.from({ length: 9 }, (_, i) => `x${i}`)), top = (z: string) => t.views().filter(v => v.zone === z).at(-1)!.id, labels = (z: string, ours = pokemon) => pileButtons({ ...t.field(), ours }, top(z)).map(b => b.label)
  t.bar('Lay out 6 prizes'); t.game.act(0, { do: 'transfer', from: 'Deck', to: 'Lost Zone', pick: 'top', at: 'top', up: true })
  assert.deepEqual([labels('Prizes'), labels('Lost Zone')], [[], ['Look through']]); assert.deepEqual([labels('Deck', PLAIN), labels('Prizes', PLAIN)], [['Draw', 'Shuffle', 'Look through'], ['Look through']])
  // Tables from before there were such buttons keep our plugin as it was.
  const { piles: _, ...old } = pokemon; assert.deepEqual(labels('Deck', old), ['Draw', 'Shuffle', 'Look through'])
})
test('Pokémon: the stadium is discarded with a button', () => {
  const t = table(['Pool'], 1); t.game.act(1, { do: 'draw', n: 1 }); t.push(t.card('Pool').id, 'Play'); const f = t.field(), id = t.card('Pool').id
  assert.deepEqual(press(pileButtons(f, id)[0], f, id).steps, [{ do: 'ability', id }], 'the first one uses it')
  t.act(press(pileButtons(f, id).find(b => b.label === 'Discard')!, f, id)); assert.equal(t.card('Pool').zone, 'Discard')
})
test('a full bench still takes a card, with a remark', () => {
  const t = table(Array.from({ length: 7 }, (_, i) => `Fossil${i}`));
  t.game.act(0, { do: 'draw', n: 7 }); const bench = pokemon.hand.pokemon.find(b => b.label === 'Bench')!, notes: string[] = []
  for (let i = 0; i < 7; i++) { const f = t.field(), id = f.views.find(v => v.zone === HAND)!.id; notes.push(...t.act(press(bench, f, id)).notes) }
  const at = inSlot(t.field(), 'bench'); assert.equal(at.length, 7); assert.equal(notes.length, 2); assert.equal(new Set(at.map(v => `${v.x} ${v.z}`)).size, 7)
})
test('dropping a card onto one it belongs to', () => {
  const t = table(['Cindling (BS)', 'Cindrake (BS)', 'Cindragon (BS)', 'Fire', 'Potion']); t.game.act(0, { do: 'draw', n: 5 }); t.push(t.card('Cindling').id, 'Active')
  const { x, z } = t.card('Cindling'), on = (n: string, dx = 0) => dropped(t.field(), t.card(n).id, x + dx, z)
  assert.equal((on('Fire')![0] as { do: string }).do, 'attach'); assert.equal((on('Cindrake')![0] as { do: string }).do, 'evolve'); assert.equal(on('Cindragon'), null); assert.equal(on('Potion'), null); assert.equal(on('Fire', 1), null)
})
for (const seat of [0, 1]) test(`Pokémon: dropping on the edge of an attached card, from seat ${seat + 1}`, () => {
  const t = table(['Cindling (BS)', 'Shellpup (BS)', 'Shellpup (BS)', 'Cindrake (BS)', 'Belt', ...Array.from({ length: 7 }, () => 'Fire')], seat); t.game.act(seat, { do: 'draw', n: 12 })
  const [near, active] = t.all('Shellpup').map(v => v.id), mander = t.card('Cindling').id, fire = t.all('Fire').map(v => v.id), belt = t.card('Belt').id, put = (id: string, x: number, z: number) => t.game.act(seat, { do: 'place', moves: [{ id, ...toTable(SEATS[seat], x, z) }], up: true })
  const on = (id: string, x: number, z: number) => { const p = toTable(SEATS[seat], x, z); return dropped(t.field(), id, p.x, p.z) }, to = (id: string, host: string) => [{ do: 'attach', ids: [id], to: host }]
  put(mander, 0, 0.58); put(near, 0.68, 0.58); put(active, 0, -0.72)
  // Without anything attached there is only mat behind the Pokémon.
  assert.equal(on(fire[6], 0, -0.1), null)
  t.game.act(seat, { do: 'attach', ids: fire.slice(0, 4), to: mander })
  // Four of them reach from 0.14 to -0.38, where they are nearer to the Active one than to their own.
  for (const z of [0.05, -0.1, -0.2]) for (const id of [fire[6], belt]) assert.deepEqual(on(id, 0, z), to(id, mander))
  assert.deepEqual(on(fire[6], 0.3, -0.1), to(fire[6], mander), 'at the side of its neighbour'); assert.equal(on(fire[6], 0.5, -0.1), null, 'beside them'); assert.equal(on(fire[6], 0, -0.1)!.length, 1)
  assert.deepEqual(on(t.card('Cindrake').id, 0, -0.1), [{ do: 'evolve', id: t.card('Cindrake').id, on: mander }]); assert.equal(on(t.card('Cindrake').id, 0.68, 0.05), null)
  // Neighbours keep their own, also where cards lie across each other: the one on top counts.
  t.game.act(seat, { do: 'attach', ids: [fire[4], belt], to: near }); assert.deepEqual(on(fire[6], 0.68, -0.05), to(fire[6], near)); assert.deepEqual(on(fire[6], 0.4, 0), to(fire[6], near))
  put(mander, 0, 0.58); assert.deepEqual(on(fire[6], 0, -0.33), to(fire[6], mander)); put(active, 0, -0.72); assert.deepEqual(on(fire[6], 0, -0.33), to(fire[6], active))
  // A card does not count as lying under itself, and one that is attached there already is not attached again.
  put(fire[5], 0.68, -0.1); assert.deepEqual(on(fire[5], 0.68, -0.05), to(fire[5], near)); assert.deepEqual(on(fire[0], 0, -0.1), [])
  assert.equal(on(fire[0], 0.68, -0.05), null, 'a loose card hides the edge'); put(fire[5], 2, 1.5); assert.deepEqual(on(fire[0], 0.68, -0.05), to(fire[0], near))
  // An earlier stage lies exactly under the new one; what is attached belongs to that.
  t.game.act(seat, { do: 'evolve', id: t.card('Cindrake').id, on: mander }); assert.deepEqual(on(fire[6], 0, -0.1), to(fire[6], t.card('Cindrake').id))
})
for (const seat of [0, 1]) test(`Magic: dropping on the edge of an attached card, from seat ${seat + 1}`, () => {
  const t = table(['Elf', 'Grudge', 'Grudge', 'Grudge', 'Sword', 'Sword', 'Sword', 'Forest', 'Forest', 'Ring', 'Soldier', 'Bolt'], seat, magic); t.game.act(seat, { do: 'draw', n: 12 })
  const elf = t.card('Elf').id, land = t.card('Forest').id, ring = t.card('Ring').id, [aura, aura2, aura3] = t.all('Grudge').map(v => v.id), [sword, sword2, sword3] = t.all('Sword').map(v => v.id)
  const put = (id: string, x: number, z: number) => t.game.act(seat, { do: 'place', moves: [{ id, ...toTable(SEATS[seat], x, z) }], up: true }), attach = (id: string, to: string) => t.game.act(seat, { do: 'attach', ids: [id], to })
  const on = (id: string, x: number, z: number) => { const p = toTable(SEATS[seat], x, z); return dropped(t.field(), id, p.x, p.z) }, to = (id: string, host: string) => [{ do: 'attach', ids: [id], to: host }]
  put(elf, 0, -0.8); assert.equal(on(sword, 0, -1.35), null, 'only mat behind the creature')
  // Aura or equipment, on the edge of either. Each edge shows 0.17 of a card.
  attach(aura, elf); for (const id of [sword, aura2]) assert.deepEqual(on(id, 0, -1.35), to(id, elf))
  attach(sword, elf); for (const id of [sword2, aura2]) assert.deepEqual(on(id, 0, -1.5), to(id, elf)); assert.equal(on(sword2, 0.4, -1.35), null, 'beside them')
  // The creature is tapped, and what is attached to it stands out further.
  t.game.act(seat, { do: 'turn', ids: [elf], turn: 1 }); assert.deepEqual(on(sword2, 0, -1.35), to(sword2, elf)); t.game.act(seat, { do: 'turn', ids: [elf], turn: 0 })
  // Whatever else is dropped there is not attached.
  for (const n of ['Soldier', 'Bolt', 'Ring']) assert.equal(on(t.card(n).id, 0, -1.35), null, n); assert.equal(on(t.all('Forest')[1].id, 0, -1.35), null)
  // Lands and other permanents hold auras too, also where these reach into the row in front: the card on top counts.
  put(land, 1.3, 0.74); put(ring, 1.3, -0.2); attach(aura2, land); assert.deepEqual(on(aura3, 1.3, 0.27), to(aura3, land)); assert.deepEqual(on(aura3, 1.3, 0.2), to(aura3, ring), 'the ring lies on top')
  put(land, 1.3, 0.74); assert.deepEqual(on(aura3, 1.3, 0.2), to(aura3, land), 'now the aura does')
  attach(aura3, ring); assert.deepEqual(on(sword2, 1.3, -0.75), to(sword2, ring))
  // Loose equipment holds nothing by dropping, neither on itself nor on the edge of an aura it has from the menu.
  put(sword2, -1.3, -0.2); assert.equal(on(sword3, -1.3, -0.2), null); attach(aura3, sword2); assert.equal(on(sword3, -1.3, -0.75), null)
})

test('kinds of Magic cards', () => {
  const k = (n: string) => kindOf(magic, FIELDS[n])
  assert.deepEqual(['Forest', 'Elf', 'Grudge', 'Sword', 'Bolt', 'Jace', 'Ring'].map(n => k(n).kind), ['land', 'creature', 'aura', 'equipment', 'spell', 'walker', 'permanent'])
  assert.deepEqual(k('Boss').tags, ['legendary']); assert.deepEqual(k('Soldier').tags, ['token'])
})
for (const seat of [0, 1]) test(`Magic: rows, stacks, commander and equipment, from seat ${seat + 1}`, () => {
  const t = table(['Boss', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Island', 'Elf', 'Elf', 'Grudge', 'Sword', 'Bolt', 'Jace', 'Ring'], seat, magic), at = (v: CardView) => toSeat(SEATS[seat], v.x, v.z)
  t.game.act(seat, { do: 'draw', n: 30 })
  for (let i = 0; i < 6; i++) t.push(t.all('Forest').find(v => v.zone === HAND)!.id, 'Play')
  const lands = t.all('Forest').map(at).sort((a, b) => a.x - b.x || a.z - b.z); assert.equal(t.all('Forest').filter(v => t.field() && slotOf(t.field(), v) === 'lands').length, 6)
  // Five on one stack, the sixth beside it.
  assert.ok(Math.abs(lands[1].x - lands[0].x - 0.12) < 1e-6 && Math.abs(lands[4].x - lands[0].x - 0.48) < 1e-6 && lands[5].x - lands[0].x > 0.9)
  t.push(t.card('Island').id, 'Play tapped'); assert.equal(t.card('Island').turn, 1); assert.equal(t.slot('Island'), 'lands')
  for (let i = 0; i < 2; i++) t.push(t.all('Elf').find(v => v.zone === HAND)!.id, 'Cast')
  const elves = t.all('Elf').map(at); assert.ok(Math.abs(elves[0].x - elves[1].x) > 0.6, 'creatures lie side by side')
  t.push(t.card('Bolt').id, 'Cast'); assert.equal(t.slot('Bolt'), 'spell'); t.push(t.card('Bolt').id, 'Graveyard'); assert.equal(t.card('Bolt').zone, 'Graveyard')
  t.push(t.card('Jace').id, 'Cast'); assert.equal(t.slot('Jace'), 'others'); t.push(t.card('Jace').id, '+2'); assert.deepEqual(t.card('Jace').counters, { blue: 2 })

  // The commander is open to all, and comes and goes.
  assert.equal(t.card('Boss').zone, 'Command'); t.push(t.card('Boss').id, 'Cast'); assert.equal(t.slot('Boss'), 'creatures'); assert.equal(t.card('Boss').tax, 2)
  t.push(t.card('Sword').id, 'Cast'); t.push(t.card('Sword').id, 'Attach to…', t.card('Boss').id); t.push(t.card('Grudge').id, 'Cast on…', t.card('Boss').id)
  assert.ok([t.card('Sword'), t.card('Grudge')].every(v => v.on === t.card('Boss').id)); assert.ok(!t.labels(t.card('Elf').id).includes('Command zone'))
  t.push(t.card('Boss').id, 'Command zone'); assert.equal(t.card('Boss').zone, 'Command'); assert.deepEqual([t.card('Sword').zone, t.card('Sword').on, t.slot('Sword')], [TABLE, null, 'others'])
  t.bar('Untap all'); assert.equal(t.card('Island').turn, 0)
})
test('Magic: every way from the command zone to the table raises the tax of that commander, and nothing else does', () => {
  const t = table(['Boss', 'Boss 2', 'Elf'], 0, magic), one = (n: string) => t.all(n).find(v => v.front!.name === n)!, id = (n = 'Boss') => one(n).id, tax = (n = 'Boss') => one(n).tax ?? 0, back = (n = 'Boss') => t.game.act(0, { do: 'pile', ids: [id(n)], zone: 'Command', at: 'top' }), at = { x: 0, z: 3 }
  t.game.act(0, { do: 'draw', n: 1 }); t.push(id(), 'Cast'); assert.deepEqual([tax(), tax('Boss 2')], [2, 0]); back(); assert.equal(tax(), 2)
  assert.match(t.game.act(0, { do: 'place', moves: [{ id: id(), ...at }], up: true }).log.map(l => l.text).join('\n'), /puts Boss .*\n: Commander tax of Boss is now 4$/); t.game.act(0, { do: 'place', moves: [{ id: id(), x: 1, z: 3 }] }); assert.equal(tax(), 4, 'moving it on the table is free'); back()
  t.game.act(0, { do: 'transfer', from: 'Command', to: TABLE, pick: 'top', at: 'top', up: true }); assert.equal(tax(), 6); back()
  t.push(id('Elf'), 'Cast'); assert.equal(tax('Elf'), 0); t.game.act(0, { do: 'attach', ids: [id()], to: id('Elf') }); assert.equal(tax(), 8); back()
  // To the hand it is not cast; from there neither. Putting it back in play is how a mistake is put right.
  t.push(id(), 'To hand'); assert.equal(tax(), 8); t.push(id(), 'Cast'); assert.equal(tax(), 8); back(); t.push(id(), 'Onto the battlefield'); assert.deepEqual([slotOf(t.field(), one('Boss')), tax()], ['creatures', 8]); back()
  t.push(id(), 'Tax −2'); assert.equal(tax(), 6); t.push(id(), 'Tax +2'); assert.equal(tax(), 8); t.game.act(0, { do: 'tax', ids: [id()], by: -50 }); assert.equal(tax(), 0); assert.equal(tax('Boss 2'), 0)
  t.push(id('Boss 2'), 'Cast'); assert.deepEqual([tax(), tax('Boss 2')], [0, 2]); t.game.act(0, { do: 'restart' }); assert.deepEqual(t.all('Boss').map(v => v.tax), [undefined, undefined])
})
test('Magic: the tax tells nobody where a commander is hidden', () => {
  const t = table(['Boss', 'Elf', 'Elf'], 0, magic), sent = (v: number | null) => JSON.stringify(t.game.view(v, p => ({ url: '', name: p.name, text: '' }))), id = () => t.card('Boss').id
  t.push(id(), 'Cast'); for (const v of [0, 1, null]) assert.match(sent(v), /"tax":2/)
  t.game.act(0, { do: 'flip', ids: [id()] }); assert.doesNotMatch(sent(1), /tax/); t.game.act(0, { do: 'flip', ids: [t.views().find(v => v.zone === TABLE)!.id] })
  t.push(id(), 'To hand'); assert.equal(t.card('Boss').tax, 2); for (const v of [1, null]) assert.doesNotMatch(sent(v), /tax/)
  assert.throws(() => t.game.act(0, { do: 'tax', ids: [id()], by: 2 }), /Everybody/); assert.equal(t.card('Boss').tax, 2)
  t.game.act(0, { do: 'pile', ids: [id()], zone: 'Library', at: 'top' }); for (const v of [0, 1, null]) assert.doesNotMatch(sent(v), /tax/)
  t.game.act(0, { do: 'draw', n: 1 }); t.game.act(0, { do: 'pile', ids: [id()], zone: 'Command', at: 'top' }); for (const v of [1, null]) assert.match(sent(v), /"tax":2/)
  assert.throws(() => t.game.act(1, { do: 'tax', ids: [id()], by: 2 }), /not your cards/)
})
test('the tax in a plugin and in messages is checked', () => {
  checkTax(magic); checkTax(pokemon); for (const bad of [null, { ...magic.tax, by: 0 }, { ...magic.tax, by: '2' }, { ...magic.tax, zone: 'Nowhere' }, { ...magic.tax, label: '' }]) assert.throws(() => checkTax({ ...magic, tax: bad } as Ours), /"tax"/)
  assert.throws(() => table(['Fire']).game.act(0, { do: 'tax', ids: ['~0.0.Deck'], by: 2 }), /no such counter/)
  assert.deepEqual(parseCommand({ do: 'tax', ids: ['a'], by: -2 }), { do: 'tax', ids: ['a'], by: -2 }); for (const by of [0, 0.5, '2', 1e6, undefined]) assert.equal(parseCommand({ do: 'tax', ids: ['a'], by }), null)
  const place = { do: 'place', moves: [{ id: 'a', x: 0, z: 0 }] }; assert.deepEqual([parseCommand({ ...place, free: true }), parseCommand({ ...place, free: 1 })], [{ ...place, free: true }, place])
})
test('Magic: auras leave with their creature, equipment stays', () => {
  const t = table(['Elf', 'Grudge', 'Sword'], 0, magic); t.game.act(0, { do: 'draw', n: 3 }); t.push(t.card('Elf').id, 'Cast')
  for (const n of ['Grudge', 'Sword']) t.push(t.card(n).id, n === 'Sword' ? 'Cast' : 'Cast on…', n === 'Sword' ? undefined : t.card('Elf').id); t.push(t.card('Sword').id, 'Attach to…', t.card('Elf').id)
  t.push(t.card('Elf').id, 'Graveyard'); assert.deepEqual(['Elf', 'Grudge', 'Sword'].map(n => t.card(n).zone), ['Graveyard', 'Graveyard', TABLE])
})
test('Magic: many cards are tidied into their rows', () => {
  const t = table([...Array.from({ length: 14 }, (_, i) => (i % 2 ? 'Forest' : 'Island')), ...Array.from({ length: 12 }, () => 'Elf')], 0, magic); t.game.act(0, { do: 'draw', n: 40 })
  t.game.act(0, { do: 'place', moves: t.views().filter(v => v.zone === HAND).map((v, i) => ({ id: v.id, x: -1.9 + (i * 0.37) % 3.9, z: SEATS[0].z + (v.front!.name === 'Elf' ? -1.1 : 0.8) })), up: true })
  t.bar('Tidy up'); const f = t.field(), row = (n: string) => t.all(n).map(v => toSeat(SEATS[0], v.x, v.z))
  assert.ok(row('Elf').every(p => Math.abs(p.z + 1.14) < 1e-6 && p.x > -2 && p.x < 2.3)); assert.equal(new Set(row('Elf').map(p => p.x.toFixed(3))).size, 12)
  assert.equal([...row('Forest'), ...row('Island')].filter(p => Math.abs(p.z - 0.74) < 1e-6).length, 4, 'fourteen lands make four stacks')
  const again = tidy(f), now = new Map(f.views.map(v => [v.id, v])); assert.ok(again.every(m => Math.abs(m.x - now.get(m.id)!.x) < 1e-6 && Math.abs(m.z - now.get(m.id)!.z) < 1e-6), 'a second time moves nothing')
  const tokens = tokenPlaces(t.field(), 12, []); assert.equal(new Set(tokens.map(p => `${p.x.toFixed(3)} ${p.z.toFixed(3)}`)).size, 12)
})
test('Magic: tidying takes a Treasure out of the creature row', () => {
  const t = table(['Treasure', 'Treasure', 'Elf'], 0, magic); t.game.act(0, { do: 'draw', n: 3 }); const f = t.field(), at = tokenPlaces(f, 3, [])
  t.game.act(0, { do: 'place', moves: f.views.filter(v => v.zone === HAND).map((v, i) => ({ id: v.id, ...at[i] })), up: true }); assert.equal(t.slot('Treasure'), 'creatures')
  t.bar('Tidy up'); assert.deepEqual([...t.all('Treasure').map(v => slotOf(t.field(), v)), t.slot('Elf')], ['others', 'others', 'creatures'])
})
for (const seat of [0, 1]) test(`Magic: cards played while they were hidden are tidied into the row of their kind once they are shown, from seat ${seat + 1}`, () => {
  const t = table(['Forest', 'Forest', 'Ring', 'Elf', 'Sword', 'Jace', 'Grudge', 'Island', 'Bolt'], seat, magic), names = ['Forest', 'Ring', 'Elf', 'Sword', 'Jace', 'Island'], slots = () => names.map(t.slot); t.game.act(seat, { do: 'draw', n: 9 }); t.game.act(seat, { do: 'hide' })
  for (const v of t.views().filter(q => q.zone === HAND && !/Grudge|Bolt/.test(q.front!.name))) t.push(v.id, /Forest|Island/.test(v.front!.name) ? 'Play' : 'Cast')
  const forest = t.all('Forest')[1].id; t.game.act(seat, { do: 'attach', ids: [t.card('Grudge').id], to: forest }); t.game.act(seat, { do: 'place', moves: [{ id: t.card('Bolt').id, ...toTable(SEATS[seat], 1.95, -1.14) }], up: true })
  assert.deepEqual(new Set(slots()), new Set(['creatures'])); t.bar('Tidy up'); assert.deepEqual(new Set(slots()), new Set(['creatures']), 'hidden cards stay in their row')
  // Shown again, but one lies face down.
  t.game.act(seat, { do: 'hide' }); const down = t.card('Island').id, put = (id: string) => slotOf(t.field(), t.views().find(v => v.id === id)!); t.game.act(seat, { do: 'flip', ids: [down] }); t.bar('Tidy up')
  assert.deepEqual(names.slice(0, 5).map(t.slot), ['lands', 'others', 'creatures', 'others', 'others']); assert.equal(put(down), 'creatures'); assert.equal(put(t.card('Bolt').id), 'creatures', 'no row for its kind')
  const land = t.views().find(v => v.id === forest)!, aura = t.card('Grudge'); assert.deepEqual([put(forest), aura.on, aura.x], ['lands', forest, land.x]); assert.ok(Math.abs(Math.abs(aura.z - land.z) - 0.17) < 1e-9)
  // Whatever lies outside the rows stays there.
  t.game.act(seat, { do: 'place', moves: [{ id: t.card('Elf').id, ...toTable(SEATS[seat], 0, 1.6) }] }); const { x, z } = t.card('Elf'); t.bar('Tidy up'); assert.deepEqual([t.card('Elf').x, t.card('Elf').z], [x, z])
})
test('Magic: commander damage goes off life and is counted for each opponent', () => {
  const t = table(['Elf'], 0, magic), s = () => t.game.data.seats[0]
  t.game.act(0, { do: 'damage', from: 1, by: 7 }); t.game.act(0, { do: 'damage', from: 1, by: -2 }); assert.deepEqual([s().damage, s().stats[0]], [{ 1: 5 }, 15])
  t.game.act(0, { do: 'damage', from: 1, by: -50 }); assert.deepEqual([s().damage, s().stats[0]], [{}, 20]); assert.throws(() => t.game.act(0, { do: 'damage', from: 7, by: 1 }))
})
/** Plays cards out of a pile somebody looks through: the view of the table does not know them. */
function fromPile(t: ReturnType<typeof table>, names: string[]) {
  const pile = t.game.act(0, { do: 'browse', zone: t.game.rules.deck }).reply as { cards: { id: string; print: number }[] }, left = [...pile.cards]
  const cards = names.map(n => { const c = left.splice(left.findIndex(q => t.game.data.prints[q.print].name === n), 1)[0]; return { id: c.id, front: { url: n, name: n, text: '', ...kindOf(t.field().ours, FIELDS[n]) } } })
  const f = t.field(); assert.ok(!f.views.some(v => cards.some(c => c.id === v.id)), 'the view does not have them')
  const to = homePlaces(f, cards), moves = to.flatMap(h => (h ? [{ id: h.card.id, x: h.card.x, z: h.card.z }] : [])); if (moves.length) t.game.act(0, { do: 'place', moves, up: true }); return to
}
const spots = (t: ReturnType<typeof table>) => t.views().filter(v => v.zone === TABLE).map(v => `${v.x.toFixed(2)} ${v.z.toFixed(2)}`)
test('Magic: cards played from the library go to the row of their kind', () => {
  const t = table(['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Island', 'Elf', 'Ring', 'Bolt'], 0, magic); fromPile(t, ['Forest']); assert.equal(t.slot('Forest'), 'lands')
  fromPile(t, ['Forest', 'Elf', 'Island', 'Ring', 'Bolt', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'])
  assert.deepEqual(['Forest', 'Island', 'Elf', 'Ring', 'Bolt'].map(t.slot), ['lands', 'lands', 'creatures', 'others', 'spell']); assert.equal(inSlot(t.field(), 'lands').length, 8); assert.equal(new Set(spots(t)).size, 11)
  // Five on the first stack, the Island next to it, the other two after that.
  const x = t.all('Forest').map(v => toSeat(SEATS[0], v.x, v.z).x); assert.equal(x.filter(q => q < -1.4).length, 5); assert.ok(Math.max(...x) > -0.7)
  // Places promised to cards that are not there yet are kept free.
  const elf = { id: 'e', front: t.card('Elf').front }, first = homePlaces(t.field(), [elf])[0]!.card, second = homePlaces(t.field(), [elf], [first])[0]!.card; assert.ok(second.x - first.x > 0.6)
})
test('Magic: a full row is told, and nothing lies exactly on another card', () => {
  const t = table(Array(20).fill('Elf'), 0, magic), to = fromPile(t, Array(20).fill('Elf'))
  assert.equal(to.filter(h => h!.full).length, 13); assert.match(to[7]!.full!, /creatures is full/); assert.equal(new Set(spots(t)).size, 20)
})
test('the other side of the table plays towards its own player', () => {
  const card = [{ id: 'a', front: { url: '', name: 'Forest', text: '', kind: 'land' } }], [near, far] = [0, 1].map(s => { const p = homePlaces(table(['Forest'], s, magic).field(), card)[0]!.card; return toSeat(SEATS[s], p.x, p.z) })
  assert.ok(Math.abs(near.x - far.x) < 1e-9 && Math.abs(near.z - far.z) < 1e-9)
})
test('Pokémon played from the deck go to the Bench, and cards without a place of their own, or not known, are left to others', () => {
  const t = table([...Array(7).fill('Shellpup (BS)'), ...Array(7).fill('Potion'), 'Fire'])
  const to = fromPile(t, ['Shellpup (BS)', 'Fire', 'Potion']); assert.deepEqual([t.slot('Shellpup'), to[1], t.slot('Potion')], ['bench', null, 'play'])
  assert.match(fromPile(t, [...Array(6).fill('Shellpup (BS)'), ...Array(6).fill('Potion')])[5]!.full!, /Bench is full/); assert.equal(new Set(spots(t)).size, 14)
  assert.deepEqual(homePlaces(t.field(), [{ id: 'x', front: null }]), [null])
})

/** The places of all cards on the table, by name, as slots. */
const lie = (t: ReturnType<typeof table>, me = 0) => t.game.data.table.map(c => `${t.game.data.prints[c.print].name}: ${slotOf({ ours: t.game.rules.ours!, me, seat: SEATS[me] }, c)}`).sort()
const FREE = { x: 0.3, z: 0.4 }, at = (n: number) => Array.from({ length: n }, (_, i) => ({ x: FREE.x + i * 0.1, z: FREE.z }))
for (const seat of [0, 1]) test(`Magic: cards nobody looked at go to the row of their kind when they arrive face up, from seat ${seat + 1}`, () => {
  const t = table(['Forest', 'Elf', 'Ring', 'Forest', 'Island', 'Elf'], seat, magic), top = () => `~${seat}.${t.game.data.seats[seat].piles.Library.length - 1}.Library`
  // "Top card to the table", then "Move cards", with places that are only a suggestion.
  t.game.act(seat, { do: 'place', moves: [{ id: top(), ...FREE }], up: true, home: true }); assert.deepEqual(lie(t, seat), ['Forest: lands'])
  t.game.act(seat, { do: 'transfer', from: 'Library', to: TABLE, pick: 'top', at: 'top', n: 5, up: true, spots: at(5) })
  assert.deepEqual(lie(t, seat), ['Elf: creatures', 'Elf: creatures', 'Forest: lands', 'Forest: lands', 'Island: lands', 'Ring: others']); assert.equal(new Set(spots(t)).size, 6)
  const [a, b] = t.all('Forest'), [p, q] = [a, b].map(v => toSeat(SEATS[seat], v.x, v.z)); assert.ok(Math.abs(Math.abs(p.x - q.x) - 0.12) < 1e-9, 'equal lands are a stack'); assert.ok(Math.abs(toSeat(SEATS[seat], t.card('Island').x, 0).x - p.x) > 0.5)
})
test('Magic: a place somebody chose stays, and a card that others see from behind keeps its kind to itself', () => {
  const t = table(['Forest', 'Forest', 'Elf', 'Elf', 'Forest', 'Elf'], 0, magic), top = () => `~0.${t.game.data.seats[0].piles.Library.length - 1}.Library`, last = () => { const { x, z } = t.game.data.table.at(-1)!; return { x, z } }
  t.game.act(0, { do: 'place', moves: [{ id: top(), ...FREE }], up: true }); assert.deepEqual(last(), FREE)
  const down = [t.game.act(0, { do: 'place', moves: [{ id: top(), ...FREE }], up: false, home: true }), t.game.act(0, { do: 'transfer', from: 'Library', to: TABLE, pick: 'top', at: 'top', up: false, spots: [FREE] })]
  assert.deepEqual(t.game.data.table.map(({ x, z }) => ({ x, z })), [FREE, FREE, FREE]); assert.ok(down.every(o => !/Forest|Elf|land|creature/i.test(JSON.stringify(o.log))))
  t.game.act(0, { do: 'hide' }); t.game.act(0, { do: 'place', moves: [{ id: top(), ...FREE }], up: true, home: true }); assert.deepEqual(last(), FREE)
  t.game.act(0, { do: 'transfer', from: 'Library', to: TABLE, pick: 'top', at: 'top', up: true, spots: [FREE] }); assert.deepEqual(last(), FREE)
})
test('Magic: a full row is told once when the server chose the place, and only for cards that go to it', () => {
  const t = table([...Array(16).fill('Elf'), 'Forest'], 0, magic), n = () => t.game.data.seats[0].piles.Library.length, take = (n: number, up = true) => t.game.act(0, { do: 'transfer', from: 'Library', to: TABLE, pick: 'top', at: 'top', n, up, spots: at(n) })
  t.game.act(0, { do: 'draw', n: 1 }); const known = t.card('Elf').id; assert.deepEqual(take(6).notes, [])
  // A card from the hand and two from the library: one row, one note.
  const o = t.game.act(0, { do: 'place', moves: [known, `~0.${n() - 1}.Library`, `~0.${n() - 2}.Library`].map(id => ({ id, ...FREE })), up: true, home: true })
  assert.deepEqual(o.notes, ['The row of creatures is full. "Tidy up" makes room']); assert.ok(!/full/.test(JSON.stringify(o.log)))
  assert.deepEqual(take(2).notes, o.notes); assert.ok(!take(1, false).notes?.length)
  t.game.act(0, { do: 'hide' }); assert.ok(!take(1).notes?.length); t.game.act(0, { do: 'hide' })
  t.game.act(0, { do: 'pile', ids: ['~0.0.Library'], zone: 'Library', at: 'top' }); assert.deepEqual(take(1).notes, []); assert.equal(t.slot('Forest'), 'lands')
})
for (const seat of [0, 1]) test(`Magic: while a player hides their cards, no button tells the kind by the place, from seat ${seat + 1}`, () => {
  const names = ['Forest', 'Island', 'Elf', 'Ring', 'Bolt', 'Jace', 'Boss'], hidden = (name: string, label: string) => {
    const t = table(['Forest', ...names], seat, magic); t.game.act(seat, { do: 'draw', n: 30 }); t.push(t.card('Forest').id, 'Play'); t.game.act(seat, { do: 'hide' })
    t.push(t.all(name).find(v => v.zone !== TABLE)!.id, label); const c = t.game.data.table.at(-1)!; return [c.x, c.z]
  }
  const to = [...names.map(n => hidden(n, n === 'Forest' || n === 'Island' ? 'Play' : 'Cast')), hidden('Bolt', 'Onto the battlefield'), hidden('Island', 'Play tapped'), hidden('Elf', 'Face down')]
  assert.equal(new Set(to.map(p => p.join(' '))).size, 1)
})
test('Magic: equal cards that others see from behind make no stacks', () => {
  const t = table(['Forest', 'Forest', 'Forest', 'Treasure', 'Sword', 'Elf'], 0, magic), hand = (n: string) => t.all(n).find(v => v.zone === HAND)!.id; t.game.act(0, { do: 'draw', n: 30 })
  const apart = () => { const x = inSlot(t.field(), 'lands').map(v => toSeat(SEATS[0], v.x, v.z)).sort((a, b) => a.x - b.x); assert.ok(x.every((p, i) => Math.abs(p.z - 0.74) < 1e-9 && (!i || p.x - x[i - 1].x > 0.6)), JSON.stringify(x)) }
  // Hidden: dropped by hand, tidied up, and the equipment that stays behind.
  t.push(hand('Forest'), 'Play'); t.game.act(0, { do: 'hide' }); assert.deepEqual(byHand(t, 0, hand('Forest'), -1.9, 0.8), [-1.9, 0.74]); byHand(t, 0, hand('Forest'), 0, 0.8); byHand(t, 0, hand('Treasure'), 1.3, 0.8); t.bar('Tidy up'); apart(); assert.equal(inSlot(t.field(), 'lands').length, 4)
  const elf = hand('Elf'), sword = hand('Sword'); t.push(elf, 'Cast'); t.game.act(0, { do: 'attach', ids: [sword], to: elf }); t.push(elf, 'Graveyard'); assert.equal(t.slot('Sword'), 'creatures', 'where any card goes')
  // Only turned over, one by one.
  t.game.act(0, { do: 'hide' }); t.game.act(0, { do: 'flip', ids: inSlot(t.field(), 'lands').map(v => v.id) }); t.bar('Tidy up'); apart(); assert.equal(inSlot(t.field(), 'lands').length, 4)
  t.game.act(0, { do: 'flip', ids: inSlot(t.field(), 'lands').map(v => v.id) }); t.bar('Tidy up'); assert.equal(t.slot('Treasure'), 'others'); assert.throws(apart, 'face up they are a stack again')
})
test('Pokémon: hidden cards still go to the Active place and the Bench, but Trainer cards to any free place', () => {
  const t = table(['Shellpup (BS)', 'Cindling (BS)', 'Potion']); t.game.act(0, { do: 'draw', n: 3 }); t.game.act(0, { do: 'hide' })
  t.push(t.card('Shellpup').id, 'Active'); t.push(t.card('Cindling').id, 'Bench'); t.push(t.card('Potion').id, 'Play'); assert.deepEqual(['Shellpup', 'Cindling', 'Potion'].map(t.slot), ['active', 'bench', null])
})
test('hidden cards without a place for their kind go to the free places, also in games without rows', () => {
  const t = table(['Fire', 'Shellpup (BS)', 'Fire', 'Potion']); t.game.act(0, { do: 'transfer', from: 'Deck', to: TABLE, pick: 'top', at: 'top', n: 4, up: true, spots: at(4) })
  assert.deepEqual([t.slot('Shellpup'), t.slot('Potion')], ['bench', 'play']); assert.deepEqual(t.game.data.table.filter((_, i) => i % 2 === 0).map(c => c.x), [at(4)[0].x, at(4)[2].x])
  const plain = table(['Forest', 'Elf']); (plain.game.rules as { ours: Ours | null }).ours = null; plain.game.act(0, { do: 'transfer', from: 'Deck', to: TABLE, pick: 'top', at: 'top', n: 2, up: true, spots: at(2) }); assert.deepEqual(plain.game.data.table.map(({ x, z }) => ({ x, z })), at(2))
  assert.deepEqual(parseCommand({ do: 'place', moves: [{ id: 'a', x: 1, z: 1 }], up: true, home: true }), { do: 'place', moves: [{ id: 'a', x: 1, z: 1 }], up: true, home: true })
})

/** Drops a card the way the client does, at a spot of the player's own mat, and tells where it lies then. */
function byHand(t: ReturnType<typeof table>, seat: number, id: string, x: number, z: number) {
  const p = toTable(SEATS[seat], x, z), goal = dropPlace(t.field(), t.views().filter(v => v.id === id || v.on === id).map(v => v.id), id, p, t.game.seats)
  t.game.act(seat, { do: 'place', moves: [{ id, ...goal ?? p }], up: true }); const v = t.views().find(q => q.id === id)!, q = toSeat(SEATS[seat], v.x, v.z); return [q.x, q.z].map(n => Math.round(n * 1000) / 1000 + 0)
}
for (const seat of [0, 1]) test(`Magic: a card dropped in a row lines up with those the buttons put there, from seat ${seat + 1}`, () => {
  const t = table(['Elf', 'Elf', 'Elf', 'Jace', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Grudge'], seat, magic), put = (id: string, x: number, z: number) => byHand(t, seat, id, x, z), hand = (n: string) => t.all(n).find(v => v.zone === HAND)!.id
  t.game.act(seat, { do: 'draw', n: 30 }); t.push(hand('Elf'), 'Cast')
  // The place next to the pointer, not the next one in the row; any kind of card.
  const elf = hand('Elf'); assert.deepEqual(put(elf, -0.5, -1.3), [-0.65, -1.14]); assert.deepEqual(put(hand('Jace'), -1.5, -0.95), [-1.3, -1.14])
  assert.deepEqual(put(elf, -0.55, -1), [-0.65, -1.14], 'a small push changes nothing'); t.push(hand('Elf'), 'Cast'); assert.equal(new Set(t.views().filter(v => v.zone === TABLE).map(v => v.x)).size, 4)
  // On top of a card on purpose it stays there, in line; outside the rows it stays anywhere.
  assert.deepEqual(put(elf, -1.8, -1.3), [-1.8, -1.14]); assert.deepEqual(put(elf, -0.3, 1.5), [-0.3, 1.5])
  // Attached cards come along.
  const aura = hand('Grudge'); t.game.act(seat, { do: 'attach', ids: [aura], to: elf }); assert.deepEqual(put(elf, 1.2, -1.2), [1.3, -1.14]); assert.deepEqual([t.card('Grudge').on, t.card('Grudge').x], [elf, t.views().find(v => v.id === elf)!.x])
  // Equal lands go on the stack they are dropped on, and the sixth beside it.
  t.push(hand('Forest'), 'Play'); assert.deepEqual(put(hand('Forest'), -1.9, 0.8), [-1.83, 0.79]); const far = hand('Forest'); assert.deepEqual(put(far, 0.7, 0.6), [0.65, 0.74]); assert.deepEqual(put(far, -1.7, 0.6), [-1.71, 0.84])
  // A tapped one does not go on a stack of untapped ones.
  t.game.act(seat, { do: 'turn', ids: [far], turn: 1 }); assert.deepEqual(put(far, -1.75, 0.6), [-1.75, 0.74]); t.game.act(seat, { do: 'turn', ids: [far], turn: 0 }); put(far, -1.75, 0.6)
  for (let i = 0; i < 2; i++) put(hand('Forest'), -1.7, 0.7); assert.deepEqual(put(hand('Forest'), -1.1, 0.7), [-0.65, 0.74])
  // Several cards at once keep their arrangement.
  assert.equal(dropPlace(t.field(), [elf, far], elf, toTable(SEATS[seat], 0, -1.1), t.game.seats), null)
})
test('Magic: a card dropped in a crowded row does not jump away', () => {
  const t = table(Array.from({ length: 12 }, () => 'Elf'), 0, magic); t.game.act(0, { do: 'draw', n: 12 }); const id = () => t.all('Elf').find(v => v.zone === HAND)!.id, set = (...xs: number[]) => t.game.act(0, { do: 'place', moves: t.all('Elf').filter(v => v.zone === HAND).slice(0, xs.length).map((v, i) => ({ id: v.id, ...toTable(SEATS[0], xs[i], -1.14) })), up: true })
  // Cards that lie between the places leave no place free, but there is room for one between them.
  set(-0.35, 0.95); assert.deepEqual(byHand(t, 0, id(), 0.22, -1), [0.3, -1.14])
  set(-1.95, -1.6, -1.2, -0.8, 1.6, 1.95); const [x, z] = byHand(t, 0, id(), -1.42, -1.3); assert.deepEqual([x, z], [-1.42, -1.14])
})
for (const seat of [0, 1]) test(`Pokémon: dropping on the bench and switching by hand, from seat ${seat + 1}`, () => {
  const t = table(['Cindling (BS)', 'Shellpup (BS)', 'Fossil', 'Fire', 'Potion'], seat), put = (n: string, x: number, z: number) => byHand(t, seat, t.card(n).id, x, z); t.game.act(seat, { do: 'draw', n: 5 })
  assert.deepEqual(put('Cindling', 0.2, -0.6), [0, -0.72]); assert.deepEqual(put('Shellpup', 0.1, 0.4), [0, 0.58]); assert.deepEqual(put('Fossil', 0.4, 0.7), [0.66, 0.58]); t.push(t.card('Fire').id, 'Attach to the Active')
  // The Active one goes onto the bench card, that one to the free place, and the first one where it was.
  assert.deepEqual(put('Cindling', 0.1, 0.5), [0.1, 0.5]); assert.deepEqual(put('Shellpup', -0.1, -0.8), [0, -0.72]); assert.deepEqual(put('Cindling', 0.1, 0.5), [0, 0.58]); assert.equal(t.card('Fire').on, t.card('Cindling').id)
  assert.deepEqual(put('Potion', 0.15, -0.5), [0.15, -0.5], 'a card held against the Active one stays on it')
})
/** Drops one card the way the client does: onto another card if it belongs there, or else where there is room. */
function letGo(t: ReturnType<typeof table>, seat: number, id: string, x: number, z: number) {
  const p = toTable(SEATS[seat], x, z), steps = dropped(t.field(), id, p.x, p.z); if (steps) t.act({ steps, notes: [] }); else byHand(t, seat, id, x, z)
  return t.views().find(v => v.id === id)!.on
}
for (const [name, ours, creature, cards] of [['Pokémon', pokemon, 'Shellpup (BS)', ['Fire', 'Belt', 'Fire', 'Potion']], ['Magic', magic, 'Elf', ['Grudge', 'Sword', 'Grudge', 'Ring']]] as const) for (const seat of [0, 1]) test(`${name}: an attached card dropped back on its own host stays, from seat ${seat + 1}`, () => {
  const t = table([creature, creature, ...cards], seat, ours); t.game.act(seat, { do: 'draw', n: 6 }); const [host, other] = t.all(creature).map(v => v.id), ids = t.views().filter(v => v.zone === HAND && v.id !== host && v.id !== other).map(v => v.id)
  byHand(t, seat, host, 0, 0.58); byHand(t, seat, other, 1.36, 0.58); for (const id of ids) t.game.act(seat, { do: 'attach', ids: [id], to: host })
  const before = JSON.stringify(t.game.data.table)
  // A little to every side, the last one too, which lies far behind its host, and whatever kind of card it is.
  for (const id of ids) { const v = t.views().find(q => q.id === id)!, at = toSeat(SEATS[seat], v.x, v.z); for (const [dx, dz] of [[0, 0], [0.1, 0], [-0.2, 0.1], [0, -0.3], [0.1, 0.2]]) assert.equal(letGo(t, seat, id, at.x + dx, at.z + dz), host) }
  assert.equal(JSON.stringify(t.game.data.table), before, 'nothing moved')
  // Another one takes it, and clearly away from both it comes off.
  assert.equal(letGo(t, seat, ids[0], 1.36, 0.5), other); for (const [i, [x, z]] of [[0.65, 0.5], [-0.65, 0.5], [0, 1.4], [0, -1.3]].entries()) assert.equal(letGo(t, seat, ids[i], x, z), null)
})
for (const seat of [0, 1]) test(`Magic: an aura dropped on a creature of somebody else goes on it, equipment does not, from seat ${seat + 1}`, () => {
  const t = table(['Grudge', 'Grudge', 'Sword', 'Ring', 'Elf'], seat, magic), other = seat ? seat + 1 : 1; t.game.act(seat, { do: 'draw', n: 5 })
  t.game.load(other, ['Elf', 'Sword'].map(name => ({ print: { plugin: 'magic', name: `Their ${name}`, set: 'S', faces: [name], fields: FIELDS[name] }, zone: 'Library' }))); t.game.act(other, { do: 'transfer', from: 'Library', to: TABLE, pick: 'top', at: 'top', n: 2, up: true })
  const elf = t.card('Their Elf'), [aura, aura2] = t.all('Grudge').map(v => v.id), at = toSeat(SEATS[seat], elf.x, elf.z), side = Math.sign(toSeat(SEATS[seat], SEATS[other].x, SEATS[other].z).z)
  for (const n of ['Sword', 'Ring', 'Elf']) assert.equal(dropped(t.field(), t.card(n).id, elf.x, elf.z), null, n)
  assert.equal(dropped(t.field(), aura, t.card('Their Sword').x, t.card('Their Sword').z), null, 'no aura on equipment')
  assert.equal(letGo(t, seat, aura, at.x + 0.1, at.z), elf.id); assert.equal(t.views().find(v => v.id === aura)!.holder, seat); assert.equal(t.card('Their Elf').holder, other)
  // On the edge of the first one, back on the creature, and off again.
  const edge = at.z - side * 0.5; assert.equal(dropped(t.field(), t.card('Sword').id, elf.x, toTable(SEATS[seat], 0, edge).z), null); assert.equal(letGo(t, seat, aura2, at.x, edge), elf.id)
  assert.equal(letGo(t, seat, aura, at.x + 0.1, at.z), elf.id); assert.equal(letGo(t, seat, aura, 0, -1.14), null); assert.equal(letGo(t, seat, aura, at.x, at.z), elf.id)
  // Equipment gets there with its button only, and then stays when it is dropped back.
  t.push(t.card('Sword').id, 'Cast'); t.push(t.card('Sword').id, 'Attach to…', elf.id); assert.equal(letGo(t, seat, t.card('Sword').id, at.x, at.z), elf.id)
})
test('Pokémon: nothing dropped on a Pokémon of somebody else goes on it', () => {
  const t = table(['Fire', 'Belt', 'Cindrake (BS)']); t.game.act(0, { do: 'draw', n: 3 }); t.game.sit(1)
  t.game.load(1, [{ print: { plugin: 'pokemon', name: 'Cindling (BS)', set: 'BS', faces: ['x'], fields: FIELDS['Cindling (BS)'] }, zone: 'Deck' }]); t.game.act(1, { do: 'transfer', from: 'Deck', to: TABLE, pick: 'top', at: 'top', up: true })
  const { x, z } = t.card('Cindling'); for (const n of ['Fire', 'Belt', 'Cindrake']) assert.equal(dropped(t.field(), t.card(n).id, x, z), null, n)
})
/** Another player gets these cards in play, each with one attached to it. */
function across(t: ReturnType<typeof table>, other: number, creature: string, on: string, xs: number[], z: number) {
  if (!t.game.data.seats[other]) t.game.sit(other)
  const deck = Object.hasOwn(t.game.data.seats[other].piles, 'Library') ? 'Library' : 'Deck', n = xs.length
  t.game.load(other, [...Array(n).fill(creature), ...Array(n).fill(on)].map((name: string) => ({ print: { plugin: 'pokemon', name: `Their ${name}`, set: 'S', faces: [name], fields: FIELDS[name] }, zone: deck })))
  t.game.act(other, { do: 'transfer', from: deck, to: TABLE, pick: 'top', at: 'top', n: n * 2, up: true })
  const all = t.all(`Their ${creature}`).map(v => v.id); t.game.act(other, { do: 'place', moves: all.map((id, i) => ({ id, ...toTable(SEATS[other], xs[i], z) })) }); t.all(`Their ${on}`).forEach((v, i) => t.game.act(other, { do: 'attach', ids: [v.id], to: all[i] })); return all
}
/** No other card on the table lies under or over this one. */
function assertClear(t: ReturnType<typeof table>, id: string, note = '') {
  const size = (v: CardView) => (v.turn % 2 ? [CARD_H, CARD_W] : [CARD_W, CARD_H]), all = t.views().filter(v => v.zone === TABLE), v = all.find(q => q.id === id)!, [w, h] = size(v)
  for (const q of all) if (q !== v && q.on !== id) assert.ok(Math.abs(q.x - v.x) >= (size(q)[0] + w) / 2 - 1e-6 || Math.abs(q.z - v.z) >= (size(q)[1] + h) / 2 - 1e-6, `${note} ${v.front?.name} at ${v.x}, ${v.z} touches ${q.front?.name} at ${q.x}, ${q.z}`)
}
for (const seat of [0, 1]) test(`Magic: a card that cannot be attached goes beside the card whose edge it is dropped on, from seat ${seat + 1}`, () => {
  const drop = (kind: string, home: string, n: number, name: string, dx: number, more: string[] = []) => {
    const t = table([kind, ...Array(n).fill('Grudge'), name, ...more], seat, magic); t.game.act(seat, { do: 'draw', n: 40 }); const host = t.all(kind)[0].id, id = t.all(name).at(-1)!.id; t.act(press(buttonsFor(t.field(), host)[0], t.field(), host))
    for (const q of t.all('Grudge')) t.game.act(seat, { do: 'attach', ids: [q.id], to: host }); for (const n of more) t.push(t.all(n).find(v => v.zone === HAND && v.id !== id)!.id, 'Cast')
    const h = t.views().find(v => v.id === host)!, at = toSeat(SEATS[seat], h.x, h.z); assert.equal(slotOf(t.field(), h), home)
    assert.equal(letGo(t, seat, id, at.x + dx, at.z - 0.44 - 0.17 * n + 0.08), null); assertClear(t, id, `${kind}, ${n} auras`); assert.equal(t.views().find(v => v.id === host)!.x, h.x)
    const v = t.views().find(q => q.id === id)!, to = toSeat(SEATS[seat], v.x, v.z); return [to.x - at.x, to.z - at.z].map(q => Math.round(q * 1000) / 1000 + 0)
  }
  for (const n of [1, 2, 4]) for (const name of ['Ring', 'Bolt', 'Boss', 'Forest']) assert.deepEqual(drop('Elf', 'creatures', n, name, 0.1), [0.65, 0])
  assert.deepEqual(drop('Forest', 'lands', 1, 'Ring', -0.1), [0.65, 0], 'in the same row, not in the one above'); assert.deepEqual(drop('Jace', 'others', 1, 'Ring', 0), [0.65, 0])
  assert.deepEqual(drop('Elf', 'creatures', 1, 'Ring', 0.1, ['Elf', 'Soldier']), [1.95, 0], 'the next free one')
  // The row is full: a free place in another one.
  assert.equal(drop('Elf', 'creatures', 1, 'Ring', 0, Array(6).fill('Elf'))[1], 0.94)
})
test('Magic: a card held against the creature itself still lies across it', () => {
  const t = table(['Elf', 'Grudge', 'Ring'], 0, magic); t.game.act(0, { do: 'draw', n: 3 }); t.push(t.card('Elf').id, 'Cast'); t.push(t.card('Grudge').id, 'Cast on…', t.card('Elf').id)
  assert.deepEqual(byHand(t, 0, t.card('Ring').id, -1.8, -1.3), [-1.8, -1.14])
})
for (const seat of [0, 1]) test(`Pokémon: a card that cannot be attached goes beside the Pokémon whose energy it is dropped on, from seat ${seat + 1}`, () => {
  const t = table(['Shellpup (BS)', 'Shellpup (BS)', 'Cindling (BS)', 'Potion', 'Fire', 'Fire', 'Fossil', 'Fossil', 'Fossil', 'Fossil'], seat); t.game.act(seat, { do: 'draw', n: 10 })
  const [active, bench] = t.all('Shellpup').map(v => v.id), [fire, fire2] = t.all('Fire').map(v => v.id), id = t.card('Cindling').id, potion = t.card('Potion').id, spot = (id: string) => { const v = t.views().find(q => q.id === id)!; return slotOf(t.field(), v) }
  t.push(active, 'Active'); t.push(bench, 'Bench'); t.game.act(seat, { do: 'attach', ids: [fire], to: active }); t.game.act(seat, { do: 'attach', ids: [fire2], to: bench })
  assert.equal(letGo(t, seat, id, -1.3, 0.09), null); assertClear(t, id); assert.equal(spot(id), 'bench'); assert.ok(Math.abs(toSeat(SEATS[seat], t.card('Cindling').x, 0).x + 0.66) < 1e-6)
  // Beside the Active one is no place that means something in the game.
  assert.equal(letGo(t, seat, potion, 0.1, -1.22), null); assertClear(t, potion); assert.equal(spot(potion), null)
  // Nor is there one beside a full bench.
  for (const v of t.all('Fossil').slice(0, 3)) t.push(v.id, 'Bench'); const last = t.all('Fossil').find(v => v.zone === HAND)!.id; assert.equal(letGo(t, seat, last, -1.3, 0.09), null); assertClear(t, last); assert.equal(spot(last), null)
})
/** Nor does it lie on the pile of anybody, or past the edge of the table. */
function assertFree(t: ReturnType<typeof table>, id: string, note = '') {
  const v = t.views().find(q => q.id === id)!, top = tableTop(t.game.seats, t.game.rules.zones), carried = t.views().filter(q => q.on === id); for (const q of [v, ...carried]) {
    assertClear(t, q.id === id ? id : v.id, note); assert.ok(q.x >= top.left + CARD_H / 2 - 1e-6 && q.x <= top.right - CARD_H / 2 + 1e-6 && Math.abs(q.z) <= (top.depth - CARD_H) / 2 + 1e-6, `${note} past the edge at ${q.x}, ${q.z}`)
    for (const s of t.game.seats) for (const z of t.game.rules.zones.filter(k => k.key !== HAND)) { const p = z.shared ? { x: top.mats + z.x, z: z.z } : toTable(SEATS[s], z.x, z.z); assert.ok(Math.abs(p.x - q.x) >= CARD_W - 1e-6 || Math.abs(p.z - q.z) >= CARD_H - 1e-6, `${note} on ${z.label} of seat ${s}`) }
  }
  assert.equal(v.zone, TABLE); return v
}
for (const seat of [0, 1]) for (const other of [seat ? 2 : 1, seat ? 3 : 2]) test(`Magic: a card that cannot be attached covers nothing at the creature of somebody else, seat ${seat + 1} at seat ${other + 1}`, () => {
  const t = table(['Ring', 'Bolt', 'Sword', 'Elf', 'Grudge', ...Array(7).fill('Elf')], seat, magic); t.game.act(seat, { do: 'draw', n: 12 })
  const xs = [-1.95, -1.3, -0.65, 0, 0.65, 1.3, 1.95]; across(t, other, 'Elf', 'Grudge', xs, -1.14); const before = t.views().filter(v => v.zone === TABLE).map(v => [v.id, v.x, v.z, v.holder])
  for (const n of ['Ring', 'Bolt', 'Sword']) for (const i of [0, 3, 6]) for (const dx of [-0.2, 0.1]) {
    const id = t.card(n).id, p = toSeat(SEATS[seat], ...Object.values(toTable(SEATS[other], xs[i] + dx, -1.14 - 0.52)) as [number, number]); assert.equal(letGo(t, seat, id, p.x, p.z), null)
    const v = assertFree(t, id, `${n} at ${i}, ${dx}`); assert.equal(v.holder, seat); assert.ok(Math.hypot(v.x - toTable(SEATS[seat], p.x, p.z).x, v.z - toTable(SEATS[seat], p.x, p.z).z) < 2.5, 'not far away')
    t.game.act(seat, { do: 'pile', ids: [id], zone: HAND, at: 'top' })
  }
  assert.deepEqual(t.views().filter(v => v.zone === TABLE).map(v => [v.id, v.x, v.z, v.holder]), before, 'theirs stay as they are')
  // With my own row full too, and with a card attached to the one that is dropped.
  const elves = t.views().filter(v => v.zone === HAND && v.front?.name === 'Elf').map(v => v.id); elves.slice(1).forEach((id, i) => t.game.act(seat, { do: 'place', moves: [{ id, ...toTable(SEATS[seat], xs[i], -1.14) }], up: true }))
  t.game.act(seat, { do: 'place', moves: [{ id: elves[0], ...toTable(SEATS[seat], 0, 1) }], up: true }); t.game.act(seat, { do: 'attach', ids: [t.all('Grudge').find(v => v.zone === HAND)!.id], to: elves[0] })
  const p = toSeat(SEATS[seat], ...Object.values(toTable(SEATS[other], 0, -1.66)) as [number, number]); letGo(t, seat, elves[0], p.x, p.z); assertFree(t, elves[0], 'with an aura'); assert.equal(t.views().filter(v => v.on === elves[0]).length, 1)
})
for (const seat of [0, 1]) test(`Pokémon: a card that cannot be attached covers neither a Pokémon of somebody else nor a place of theirs, from seat ${seat + 1}`, () => {
  const t = table(['Potion', 'Fire', 'Shellpup (BS)'], seat), other = 1 - seat; t.game.act(seat, { do: 'draw', n: 3 }); across(t, other, 'Cindling (BS)', 'Fire', [0], -0.72)
  for (const n of ['Potion', 'Fire', 'Shellpup']) {
    const id = t.card(n).id, p = toSeat(SEATS[seat], ...Object.values(toTable(SEATS[other], 0.1, -1.2)) as [number, number]); assert.equal(letGo(t, seat, id, p.x, p.z), null); const v = assertFree(t, id, n)
    for (const s of [seat, other]) assert.equal(slotOf({ ours: pokemon, me: s, seat: SEATS[s] }, { ...v, holder: s }), null, `${n} on a place of seat ${s + 1}`)
  }
})
for (const seat of [0, 1]) test(`Magic: a card that cannot be attached covers nothing when no place on your mat is free, from seat ${seat + 1}`, () => {
  const t = table(['Elf', 'Grudge', 'Ring', ...Array(24).fill('Elf')], seat, magic); t.game.act(seat, { do: 'draw', n: 40 }); const ids = t.views().filter(v => v.zone === HAND && v.front!.name === 'Elf').map(v => v.id)
  ids.slice(0, 24).forEach((id, i) => t.game.act(seat, { do: 'place', moves: [{ id, ...toTable(SEATS[seat], -1.95 + i % 8 * 0.65 * (i % 8 === 7 ? 0.98 : 1), [-1.14, -0.2, 0.74][Math.floor(i / 8)]) }], up: true }))
  t.game.act(seat, { do: 'attach', ids: [t.card('Grudge').id], to: ids[3] }); const ring = t.card('Ring').id; assert.equal(letGo(t, seat, ring, 0, -1.66), null); assertFree(t, ring)
})
for (const seat of [0, 1]) test(`Poison and Burn between turns, from seat ${seat + 1}`, () => {
  const t = table(['Cindling (BS)', 'Shellpup (BS)', 'Fire', 'x'], seat), id = (n: string) => t.card(n).id, white = (n: string) => t.card(n).counters.white ?? 0
  // Without a limit nobody is asked about knock-outs, which have tests of their own.
  Object.assign(t.game.rules, { ours: { ...t.game.rules.ours, limit: undefined }, phases: ['First', 'Main'], cardActions: [['white', 'Damage'], ['blue', 'Poison'], ['red', 'Burn']].map(([color, name]) => ({ kind: 'ADDCOUNTER', color, label: `Add ${name}` })) })
  const other = 1 - seat; t.game.sit(other); const go = (c: Parameters<Game['act']>[1]) => t.game.act(seat, c).log.map(l => l.text), mark = (n: string, color: string, set: number) => go({ do: 'counter', ids: [id(n)], color, set })
  go({ do: 'draw', n: 4 }); t.push(id('Cindling'), 'Active'); t.push(id('Shellpup'), 'Bench'); t.push(id('Fire'), 'Attach to the Active')
  mark('Cindling', 'blue', 1); mark('Shellpup', 'blue', 1); mark('Fire', 'red', 1)
  assert.equal(go({ do: 'turnto', by: 1 }).length, 1); assert.equal(white('Cindling'), 0, 'naming who begins is no turn')

  const log = go({ do: 'turnto', by: 1 }); assert.equal(white('Cindling'), 1); assert.equal(log.length, 2)
  assert.equal(log[0], `: between turns, Cindling (BS) of \u0001${seat}\u0001 takes 10 from Poison and now has Damage 10`)
  assert.deepEqual([white('Shellpup'), white('Fire')], [0, 0], 'only the Active itself')
  mark('Cindling', 'red', 1); go({ do: 'phase', by: 1 }); assert.equal(white('Cindling'), 1)
  assert.match(go({ do: 'phase', by: 1 })[0], /takes 10 from Poison and 20 from Burn and now has Damage 40$/); assert.equal(white('Cindling'), 4)

  go({ do: 'turnto', by: -1 }); go({ do: 'turnto', n: 9 }); go({ do: 'phase', n: 1 }); assert.equal(white('Cindling'), 4, 'not back, and not by number')
  mark('Cindling', 'blue', 0); go({ do: 'turnto', by: 1 }); assert.equal(white('Cindling'), 6)
  go({ do: 'flip', ids: [id('Cindling')] }); go({ do: 'turnto', by: 1 }); assert.equal(t.views().find(v => v.counters.red && !v.on)!.counters.white, 6, 'not face down')
  t.game.act(seat, { do: 'flip', ids: [t.views().find(v => v.counters.red && !v.on)!.id] }); for (let i = 0; i < 3; i++) t.game.act(other, { do: 'turnto', by: 1 })
  assert.deepEqual([t.slot('Cindling'), white('Cindling')], ['active', 12], 'whoever ends the turn')
  go({ do: 'out', on: true }); t.game.act(other, { do: 'turnto', by: 1 }); assert.ok(white('Cindling') === 12, 'nothing more once its player is out of the game')
})
test('what a counter does between turns has to fit the rest of the plugin', () => {
  const broken = (b: object) => betweenFault({ ...pokemon, counters: { ...pokemon.counters, blue: { between: { in: 'active', counter: 'white', amount: 10, ...b } } } })
  assert.equal(betweenFault(pokemon), null); assert.equal(broken({}), null)
  assert.match(broken({ in: 'nowhere' })!, /slot/); assert.match(broken({ counter: 'pink' })!, /pink/); for (const amount of [15, 0, -10, '1O']) assert.match(broken({ amount })!, /whole number/)
})
