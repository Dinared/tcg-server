import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats as seatPlaces } from '../shared/layout.ts'
import { slotOf } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const dark = (more: Record<string, string> = {}) => mon('', { Type: 'Darkness', ...more })
const tera = (more: Record<string, string> = {}) => mon('', { Type: 'Fire', Stage: 'Basic (Tera)', ...more })
const SEATS = seatPlaces(10), POKE = plugins.get('pokemon')!
const EXILE = "can't have more than 4 Benched Pokemon. If they have 5 or more Benched Pokemon, they discard Benched Pokemon until they have 4 Pokemon on the Bench. If more than one effect changes the number of Benched Pokemon allowed, use the smaller number."
const CARDS: Record<string, Record<string, string>> = {
  Foe: mon(), Plain: mon(), Wet: mon(undefined, { Type: 'Water' }),
  Gate: mon(`Ability: Deep Shade. If all of your Pokemon in play are [D] type, you can have up to 8 Pokemon on your Bench, and you can't put non-[D] Pokemon into play. (If this Ability stops working, discard Pokemon from your Bench until you have 5.) | [C] Tap: 10 damage.`, { Type: 'Darkness' }),
  Dust: mon(`Ability: Choking Air. As long as this Pokemon is in the Active Spot, your opponent can't have more than 3 Benched Pokemon. If they have 4 or more Benched Pokemon, they discard Benched Pokemon until they have 3 Pokemon on the Bench. If more than one effect changes the number of Benched Pokemon allowed, use the smaller number. | [C] Tap: 10 damage.`),
  Block: mon(`Ability: Barred Way. Your opponent ${EXILE} | [C] Tap: 10 damage.`),
  PackedRow: { Stage: 'Trainer - Stadium', Text: "Each player can't have more than 4 Benched Pokemon. If a player has 5 or more Benched Pokemon, they discard Benched Pokemon until they have 4 Pokemon on the Bench. The player who played this card discards first. If more than one effect changes the number of Benched Pokemon allowed, use the smaller number." },
  HighTier: { Stage: 'Trainer - Stadium', Text: "Each player who has any Tera Pokemon in play can have up to 8 Pokemon on their Bench. If a player no longer has any Tera Pokemon in play, that player discards Pokemon from their Bench until they have 5. When this card leaves play, both players discard Pokemon from their Bench until they have 5, and the player who played this card discards first." },
  Glint: tera({ HP: '120' }), Glint2: tera({ HP: '120' }),
  Guest: mon("Ability: Shove. Once during your turn (before your attack), you may have your opponent reveal their hand. Put a Basic Pokemon you find there onto your opponent's Bench. | [C] Tap: 10 damage."),
  Tiny: mon('', { HP: '50', Type: 'Water' }),
  PatchKit: { Stage: 'Trainer - Item', Text: "Put 1 Basic Pokemon card from your discard pile onto your Bench. Put damage counters on that Pokemon equal to half its HP (rounded down to the nearest 10). (You can't play PatchKit if your Bench is full.)" },
}
for (const n of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'B1', 'B2', 'B3', 'B4', 'B5', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9']) CARDS[n] = n.startsWith('T') ? mon(undefined, { Type: 'Water' }) : dark()
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

function match(t: TestContext, anns: string[], bobs: string[], hand: string[] = [], bhand: string[] = []) {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game
  const name = (c: { print: number }) => data.prints[c.print].name
  const lay = (v: Viewer, names: string[], extra: string[]) => {
    const all = [...names, ...extra], n: Record<string, number> = {}; for (const c of all) n[c] = (n[c] ?? 0) + 1
    load(v, n); v.do({ do: 'draw', n: all.length })
    names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.35 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
  }
  lay(a, anns, hand); lay(b, bobs, bhand); data.turn.n = 3; data.turn.seat = 0; g.lines(a); g.lines(b)
  const q = (v: Viewer = a) => g.last(v)?.question ?? null
  const discardKey = room.game.rules.discard!
  const handCard = (v: Viewer, n: string) => v.hand().find(c => c.front.name === n)!
  const putBench = (v: Viewer, n: string) => g.put(v, n, BENCH[0] + 0.2, BENCH[1], true)
  const pick = (v: Viewer, names: string[]) => {
    const a2 = q(v); assert.ok(a2, 'a question'); const ids = names.map(n => { const c = a2!.cards!.find(k => k.ok && k.front.name === n); assert.ok(c, `${n} can be chosen`); return c.id })
    v.do({ do: 'answer', step: a2!.step, port: 'pick', ids })
  }
  const shared = () => data.shared['*Stadium'] ?? []
  const playStadium = (v: Viewer, n: string) => { const c = handCard(v, n); v.do({ do: 'pile', ids: [c.id], zone: '*Stadium', at: 'top', ...(shared().length ? { old: 'Discard' } : {}) }) }
  const leaveStadium = () => { const c = shared()[0]; a.do({ do: 'pile', ids: [c.id], zone: discardKey, at: 'top' }) }
  const bench = (seat = 0) => data.table.filter(c => c.holder === seat && slotOf({ ours: POKE, me: seat, seat: SEATS[seat] }, c) === POKE.texts!.bench)
  const slot = (n: string, seat = 0) => { const c = data.table.find(c => name(c) === n && c.holder === seat); return c && slotOf({ ours: POKE, me: seat, seat: SEATS[seat] }, c) }
  return { ...g, a, b, data, name, q, discardKey, handCard, putBench, pick, shared, playStadium, leaveStadium, bench, slot }
}

test('a type-bound Ability allows more on the Bench, keeps other types out, and discards down when it stops', t => {
  const g = match(t, ['Gate', ...many('D', 5)], ['Foe'], ['D6', 'D7', 'D8', 'D9', 'Wet'])
  assert.equal(g.bench().length, 5)
  for (const n of ['D6', 'D7', 'D8']) g.putBench(g.a, n)
  assert.equal(g.bench().length, 8, 'with only Darkness Pokemon in play, the Bench holds eight')
  assert.equal(g.q(g.a), null, 'no question when nobody has too many')
  g.a.got = []; g.putBench(g.a, 'Wet')
  assert.match(g.notices(g.a)[0] ?? '', /keeps you from putting Wet into play/)
  assert.ok(g.handCard(g.a, 'Wet'), 'a non-Darkness Pokemon stays in the hand')
  g.a.got = []; g.putBench(g.a, 'D9')
  assert.match(g.notices(g.a)[0] ?? '', /no room left on your Bench/)
  const gate = g.data.table.find(c => g.name(c) === 'Gate')!
  g.a.do({ do: 'pile', ids: [gate.id], zone: g.discardKey, at: 'top' })
  const q = g.q(g.a)!; assert.ok(q); assert.equal(q.least, 3); assert.equal(q.most, 3); assert.equal(q.cards!.filter(c => c.ok).length, 8)
  g.pick(g.a, ['D6', 'D7', 'D8'])
  assert.equal(g.bench().length, 5, 'when the Ability stops working, the Bench is cut down to five')
})

test('an opposing Ability asks the Bench to be cut down to its number, and the smaller of two limits wins', t => {
  const g = match(t, ['Dust'], ['Foe', ...many('B', 5)])
  g.a.do({ do: 'phase', n: 0 })
  const q = g.q(g.b)!; assert.ok(q); assert.equal(q.least, 2); assert.equal(q.most, 2); assert.equal(q.cards!.filter(c => c.ok).length, 5)
  g.pick(g.b, ['B1', 'B2'])
  assert.equal(g.bench(1).length, 3)
  const h = match(t, ['Block'], ['Foe', ...many('B', 5)])
  h.a.do({ do: 'phase', n: 0 })
  const hq = h.q(h.b)!; assert.ok(hq); assert.equal(hq.least, 1); h.pick(h.b, ['B1']); assert.equal(h.bench(1).length, 4)
  const both = match(t, ['Dust'], ['Foe', ...many('B', 5)], ['PackedRow'])
  both.playStadium(both.a, 'PackedRow')
  const bq = both.q(both.b)!; assert.ok(bq); assert.equal(bq.least, 2); both.pick(both.b, ['B1', 'B2']); assert.equal(both.bench(1).length, 3, 'the smaller number, three, wins over four')
})

test('both players discard down for a Stadium, and the player who played it goes first', t => {
  const g = match(t, ['Plain', ...many('D', 5)], ['Foe', ...many('B', 5)], ['PackedRow'])
  g.playStadium(g.a, 'PackedRow');
  const first = g.q(g.a)!; assert.ok(first); assert.ok(!g.q(g.b), 'the other player waits'); assert.equal(first.least, 1)
  g.pick(g.a, ['D1'])
  const second = g.q(g.b)!; assert.ok(second); assert.equal(second.least, 1)
  g.pick(g.b, ['B1'])
  assert.deepEqual([g.bench(0).length, g.bench(1).length], [4, 4])
})

test('Tera limits, leaving play, and losing the last Tera all work', t => {
  const g = match(t, ['Glint', ...many('T', 5)], ['Glint2', ...many('B', 5)], ['HighTier', 'T8', 'T9'], ['T3', 'T4'])
  g.playStadium(g.a, 'HighTier')
  assert.equal(g.bench(0).length, 5)
  assert.equal(g.bench(1).length, 5)
  for (const n of ['T8', 'T9']) g.putBench(g.a, n)
  assert.equal(g.bench(0).length, 7)
  const tera = g.data.table.find(c => c.holder === 0 && g.name(c) === 'Glint')!
  g.a.do({ do: 'pile', ids: [tera.id], zone: g.discardKey, at: 'top' })
  const q = g.q(g.a)!; assert.ok(q); assert.equal(q.least, 2); g.pick(g.a, ['T8', 'T9'])
  assert.equal(g.bench(0).length, 5)
  // Rebuild with both sides having Tera, then take the Stadium away: both discard, the player who played it first.
  const h = match(t, ['Glint', ...many('T', 5)], ['Glint2', ...many('B', 5)], ['HighTier', 'T8', 'T9'], ['T3', 'T4'])
  h.playStadium(h.a, 'HighTier')
  for (const n of ['T8', 'T9']) h.putBench(h.a, n)
  const was = h.data.turn.seat; h.data.turn.seat = 1
  for (const n of ['T3', 'T4']) h.putBench(h.b, n)
  h.data.turn.seat = was
  assert.deepEqual([h.bench(0).length, h.bench(1).length], [7, 7])
  h.leaveStadium()
  const hq = h.q(h.a)!; assert.ok(hq, 'the player who played the Stadium discards first'); assert.ok(!h.q(h.b)); assert.equal(hq.least, 2); h.pick(h.a, ['T8', 'T9'])
  const bq = h.q(h.b)!; assert.ok(bq); assert.equal(bq.least, 2); h.pick(h.b, ['T3', 'T4'])
  assert.deepEqual([h.bench(0).length, h.bench(1).length], [5, 5])
})

test('a non-Darkness Pokemon cannot be put into play by an effect either', t => {
  const use = (g: ReturnType<typeof match>) => {
    g.data.turn.seat = 1
    const guest = g.data.table.find(c => g.name(c) === 'Guest')!
    g.b.do({ do: 'ability', id: guest.id })
    for (let i = 0; g.q(g.b) && i < 6; i++) {
      const q = g.q(g.b)!, c = q.choices.find(c => /use|yes/i.test(c.label)) ?? q.choices[0]
      g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
    }
  }
  const g = match(t, ['Gate', ...many('D', 4)], ['Guest'], ['Wet', 'D6'])
  use(g)
  assert.equal(g.slot('D6'), 'bench', 'the Darkness Basic from the hand comes to the Bench')
  assert.ok(g.handCard(g.a, 'Wet'), 'the non-Darkness Basic is left in the hand')
  const h = match(t, ['Gate', ...many('D', 4)], ['Guest'], ['Wet'])
  use(h)
  assert.ok(h.handCard(h.a, 'Wet'))
  assert.equal(h.bench().length, 4, 'nothing could be put onto the Bench')
})

test('a card that needs a free Bench place is not carried out when the Bench is full', t => {
  const g = match(t, ['Plain', 'D1'], ['Foe'], ['PatchKit', 'Tiny'])
  const tiny = g.handCard(g.a, 'Tiny').id
  g.a.do({ do: 'pile', ids: [tiny], zone: g.discardKey, at: 'top' })
  g.put(g.a, 'PatchKit', 1.32, -0.72, true)
  assert.equal(g.slot('Tiny'), 'bench')
  assert.equal(g.data.table.find(c => g.name(c) === 'Tiny')!.counters.white, 2, 'half of 50 HP is 20 damage')
  const h = match(t, ['Plain', ...many('D', 5)], ['Foe'], ['PatchKit', 'Tiny'])
  const id = h.handCard(h.a, 'Tiny').id
  h.a.do({ do: 'pile', ids: [id], zone: h.discardKey, at: 'top' })
  h.a.got = []; h.put(h.a, 'PatchKit', 1.32, -0.72, true)
  assert.match(h.lines(h.a).join('\n'), /by hand: what it asks for is not so, and it can't be played then/)
  assert.equal(h.slot('Tiny'), undefined)
})

test('after a Stadium is gone, the ordinary limit of five is in force again', t => {
  const g = match(t, ['Plain', ...many('D', 5)], ['Foe', ...many('B', 5)], ['PackedRow', 'D6', 'D7'])
  g.playStadium(g.a, 'PackedRow')
  g.pick(g.a, ['D1'])
  g.pick(g.b, ['B1'])
  g.leaveStadium()
  assert.deepEqual([g.bench(0).length, g.bench(1).length], [4, 4])
  g.putBench(g.a, 'D6')
  assert.equal(g.bench(0).length, 5, 'a fifth place is free again')
  g.a.got = []; g.putBench(g.a, 'D7')
  assert.match(g.notices(g.a)[0] ?? '', /no room left on your Bench/)
})
