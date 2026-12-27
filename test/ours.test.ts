import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game, type Print, type Rules } from '../server/game.ts'
import { readOurs } from '../server/ours.ts'
import { seats, toSeat } from '../shared/layout.ts'
import { type Button, buttonsFor, change, type Done, dropped, type Field, inSlot, kindOf, layOut, matches, type Ours, press, slotOf } from '../shared/ours.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, TABLE, type Zone } from '../shared/zones.ts'

const ours = readOurs('plugins').get('pokemon') as Ours, SEATS = seats(10)
const zone = (key: string, owner: boolean, others: boolean): Zone => ({ key, label: key === HAND ? 'Hand' : key, owner, others, shared: false, x: 0, z: 0 })
const FIELDS: Record<string, Record<string, string>> = {
  'Charmander (BS)': { Stage: 'Basic', HP: '50' }, 'Squirtle (BS)': { Stage: 'Basic', HP: '40' }, 'Charmeleon (BS)': { Stage: 'Stage 1 - Charmander', HP: '80' }, 'Charizard (BS)': { Stage: 'Stage 2 - Charmeleon', HP: '120' },
  Fire: { Stage: 'Energy - Basic' }, Pool: { Stage: 'Trainer - Stadium' }, Lake: { Stage: 'Trainer - Stadium' }, Belt: { Stage: 'Trainer - Pokemon Tool' }, Potion: { Stage: 'Trainer - Item' }, Fossil: { Stage: 'Trainer - Item', HP: '60' },
}
/** A table where a player presses buttons, the way the client does. */
function table(cards: string[], seat = 0) {
  const { set } = layOut({ zones: [zone(HAND, true, false), zone('Deck', false, false), zone('Discard', true, true), zone('Prizes', false, false), zone('Lost Zone', true, true)], deck: 'Deck', discard: 'Discard', loads: {} }, ours)
  const rules = { ...set, version: 2, stats: [], globals: [], phases: [], actions: [], cardActions: [], chat: [], worth: { white: 10 }, peek: true, backs: false, ours } as unknown as Rules, game = new Game(rules)
  game.sit(seat); game.load(seat, cards.map((name): { print: Print; zone: string } => ({ print: { plugin: 'pokemon', name, set: 'S', faces: [name], fields: FIELDS[name] ?? {} }, zone: 'Deck' })))
  const front = (p: Print) => ({ url: p.name, name: p.name, text: '', ...kindOf(ours, p.fields) })
  const views = (): CardView[] => {
    const v = game.view(seat, front), rest = { x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, back: null }, out: CardView[] = []
    for (const [k, l] of Object.entries(v.zones)) { const [s, z] = k.split('/'), n = typeof l === 'number' ? l : l.length; for (let index = 0; index < n; index++) out.push({ ...rest, id: typeof l === 'number' ? `~${s}.${index}.${z}` : l[index].id, owner: Number(s), holder: Number(s), zone: z, index, faceUp: typeof l !== 'number', front: typeof l === 'number' ? null : l[index].front }) }
    v.table.forEach((c, index) => out.push({ ...rest, ...c, counters: c.counters ?? {}, note: c.note ?? '', hover: false, still: false, on: c.on ?? null, back: null, zone: TABLE, index, faceUp: c.up })); return out
  }
  const field = (): Field => ({ ours, views: views(), me: seat, seat: SEATS[seat], lines: { room: { ...rules } as unknown as Field['lines']['room'], ids: [], me: seat, spots: () => [] } })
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
  const k = (f: Record<string, string>) => kindOf(ours, f)
  assert.deepEqual(k(FIELDS['Charizard (BS)']), { kind: 'evolution', from: 'Charmeleon', limit: 120 })
  assert.deepEqual(k(FIELDS['Charmander (BS)']), { kind: 'pokemon', limit: 50 }); assert.deepEqual(k(FIELDS.Fossil), { kind: 'pokemon', limit: 60 })
  assert.deepEqual([FIELDS.Fire, FIELDS.Pool, FIELDS.Belt, FIELDS.Potion, {}].map(f => k(f).kind), ['energy', 'stadium', 'tool', 'trainer', undefined])
})
test('our mat is laid over the zones, and a zone that is gone is reported', () => {
  const { set, missing } = layOut({ zones: [zone('Deck', false, false), zone('New', true, true)], deck: 'Deck', discard: null, loads: {} }, ours)
  assert.deepEqual(missing.sort(), ['Discard', 'Lost Zone', 'Prizes']); assert.equal(set.zones.find(z => z.key === 'Deck')!.x, 2.65)
  assert.equal(set.zones.filter(z => z.shared).length, 1); assert.deepEqual(layOut(set, ours).set, set, 'a second time changes nothing')
})
test('damage in as few counters as possible', () => {
  assert.deepEqual(change(17, [10, 5, 1]), [{ chip: 10, n: 1 }, { chip: 5, n: 1 }, { chip: 1, n: 2 }]); assert.deepEqual(change(0, [10, 5, 1]), [])
})
for (const seat of [0, 1]) test(`a game with only buttons, from seat ${seat + 1}`, () => {
  const t = table(['Charizard (BS)', 'Charmeleon (BS)', 'Fire', 'Belt', 'Pool', 'Lake', 'Potion', 'Squirtle (BS)', 'Charmander (BS)', ...Array.from({ length: 12 }, (_, i) => `x${i}`)], seat)
  t.game.act(seat, { do: 'draw', n: 30 }); t.game.act(seat, { do: 'pile', ids: t.all('x').map(v => v.id), zone: 'Deck', at: 'top' })
  t.bar('Lay out 6 prizes'); assert.equal(t.count('Prizes'), 6)
  t.push(t.card('Charmander').id, 'Active, face down'); assert.equal(t.views().filter(v => v.zone === TABLE && !v.faceUp).length, 1)
  t.push(t.card('Squirtle').id, 'Bench, face down'); t.bar('Turn my Pokémon face up')
  assert.equal(t.slot('Charmander'), 'active'); assert.equal(t.slot('Squirtle'), 'bench')
  const home = toSeat(SEATS[seat], t.card('Charmander').x, t.card('Charmander').z); assert.ok(Math.abs(home.x) < 0.01 && Math.abs(home.z + 0.72) < 0.01)

  t.push(t.card('Fire').id, 'Attach to the Active'); t.push(t.card('Belt').id, 'Attach to…', t.card('Charmander').id)
  assert.equal(t.card('Fire').on, t.card('Charmander').id); assert.equal(t.card('Belt').on, t.card('Charmander').id)
  t.push(t.card('Charmander').id, '+50'); t.push(t.card('Charmander').id, 'Poisoned'); t.push(t.card('Charmander').id, 'Asleep')
  assert.deepEqual([t.card('Charmander').counters, t.card('Charmander').turn], [{ white: 5, blue: 1 }, 3])

  // Evolving keeps damage and cards, and cures.
  assert.ok(!t.labels(t.card('Charizard').id).includes('Evolve Charmander')); assert.equal(matches(t.field(), t.card('Charmeleon')).length, 1)
  t.push(t.card('Charmeleon').id, 'Evolve Charmander'); let c = t.card('Charmeleon')
  assert.deepEqual([c.counters, c.turn, t.slot('Charmeleon')], [{ white: 5 }, 0, 'active']); assert.ok(['Fire', 'Belt', 'Charmander'].every(n => t.card(n).on === c.id))
  t.push(t.card('Charizard').id, 'Evolve Charmeleon'); c = t.card('Charizard')
  assert.ok(['Charmeleon', 'Charmander'].every(n => t.card(n).x === c.x && t.card(n).z === c.z && t.card(n).on === c.id)); assert.notEqual(t.card('Fire').z, c.z)
  t.push(c.id, 'Devolve'); assert.equal(t.card('Charizard').zone, HAND); assert.equal(t.card('Charmeleon').on, null); assert.equal(t.card('Charmander').on, t.card('Charmeleon').id); assert.deepEqual(t.card('Charmeleon').counters, { white: 5 })
  assert.ok(t.labels(t.card('Charmeleon').id).includes('Devolve')); assert.ok(!t.labels(t.card('Squirtle').id).includes('Devolve'))

  // Switching, both ways, takes the attached cards along and cures.
  t.push(t.card('Charmeleon').id, 'Burned'); t.push(t.card('Charmeleon').id, 'Switch with', t.card('Squirtle').id)
  assert.deepEqual([t.slot('Squirtle'), t.slot('Charmeleon'), t.card('Fire').x, t.card('Charmeleon').counters], ['active', 'bench', t.card('Charmeleon').x, { white: 5 }])
  t.push(t.card('Charmeleon').id, 'Make Active'); assert.equal(t.slot('Charmeleon'), 'active')

  t.push(t.card('Pool').id, 'Play'); assert.equal(t.card('Pool').zone, '*Stadium'); t.push(t.card('Lake').id, 'Play'); assert.equal(t.card('Lake').zone, '*Stadium'); assert.equal(t.card('Pool').zone, 'Discard')
  t.push(t.card('Potion').id, 'Play'); assert.equal(t.slot('Potion'), 'play'); t.push(t.card('Potion').id, 'Discard'); assert.equal(t.card('Potion').zone, 'Discard')
  t.push(t.card('Charmeleon').id, 'Knocked out'); assert.ok(['Charmeleon', 'Charmander', 'Fire', 'Belt'].every(n => t.card(n).zone === 'Discard'))
  t.push(t.card('Squirtle').id, 'Make Active'); assert.equal(t.slot('Squirtle'), 'active')
  const hand = t.count(HAND); t.bar('Take a prize'); t.push(`~${seat}.2.Prizes`, 'Take this prize'); assert.deepEqual([t.count('Prizes'), t.count(HAND)], [4, hand + 2])
  t.bar('No Basic'); assert.equal(t.count(HAND), 7)
})
test('a full bench still takes a card, with a remark', () => {
  const t = table(Array.from({ length: 7 }, (_, i) => `Fossil${i}`));
  t.game.act(0, { do: 'draw', n: 7 }); const bench = ours.hand.pokemon.find(b => b.label === 'Bench')!, notes: string[] = []
  for (let i = 0; i < 7; i++) { const f = t.field(), id = f.views.find(v => v.zone === HAND)!.id; notes.push(...t.act(press(bench, f, id)).notes) }
  const at = inSlot(t.field(), 'bench'); assert.equal(at.length, 7); assert.equal(notes.length, 2); assert.equal(new Set(at.map(v => `${v.x} ${v.z}`)).size, 7)
})
test('dropping a card onto one it belongs to', () => {
  const t = table(['Charmander (BS)', 'Charmeleon (BS)', 'Charizard (BS)', 'Fire', 'Potion']); t.game.act(0, { do: 'draw', n: 5 }); t.push(t.card('Charmander').id, 'Active')
  const { x, z } = t.card('Charmander'), on = (n: string, dx = 0) => dropped(t.field(), t.card(n).id, x + dx, z)
  assert.equal((on('Fire')![0] as { do: string }).do, 'attach'); assert.equal((on('Charmeleon')![0] as { do: string }).do, 'evolve'); assert.equal(on('Charizard'), null); assert.equal(on('Potion'), null); assert.equal(on('Fire', 1), null)
})
