import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { slotOf } from '../shared/ours.ts'
import { seats } from '../shared/layout.ts'
import { ACTIVE, BENCH, plugins, table } from './course.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text: [...(Text ? [Text] : []), '[C] Tap: 50 damage.'].join(' | '), ...more }), able = (text: string, more = {}) => mon(`Ability: Gift. ${text}`, more)
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text }), stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const AFTER = '(after applying Weakness and Resistance)', BEFORE = '(before applying Weakness and Resistance)', BOTH = "(both yours and your opponent's)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Heavy: mon('', { 'Retreat Cost': '2' }), Light: mon('', { 'Retreat Cost': '1' }), Leaf: mon('', { Type: 'Grass', 'Retreat Cost': '1' }), Grown: mon('', { Stage: 'Stage 1 - Shell' }),
  Shell: able(`This Pokemon takes 30 less damage from attacks ${AFTER}.`), Roof: able(`All of your Pokemon take 20 less damage from your opponent's attacks ${AFTER}.`), Hedge: able("Prevent all damage done to this Pokemon by attacks from your opponent's Basic Pokemon."), Frail: able(`If this Pokemon has full HP, it takes 40 less damage from attacks ${AFTER}.`),
  Cheer: able(`Your Basic Pokemon's attacks do 20 more damage to your opponent's Active Pokemon ${BEFORE}.`), Mist: able('If any damage is done to this Pokemon by attacks, flip a coin. If heads, prevent that damage.'), Calm: able("This Pokemon can't be Asleep."), Thorn: able("If this Pokemon is in the Active Spot and is damaged by an attack from your opponent's Pokemon (even if this Pokemon is Knocked Out), put 3 damage counters on the Attacking Pokemon."),
  Breeze: able('Your Pokemon in play have no Retreat Cost.'), Root: able("This Pokemon can't retreat."), Song: mon('', { Text: "[C] Lull: Your opponent's Active Pokemon is now Asleep." }), Odd: able('Whenever a Pokemon retreats, its owner sings.'),
  Pads: tool(`The Pokemon this card is attached to takes 20 less damage from your opponent's attacks ${AFTER}.`), Wheels: tool('The Retreat Cost of the Pokemon this card is attached to is [C][C] less.'), Spikes: tool("If the Pokemon this card is attached to is in the Active Spot and is damaged by an attack from your opponent's Pokemon (even if it is Knocked Out), put 2 damage counters on the Attacking Pokemon."), Badge: tool("If the [G] Pokemon this card is attached to is in the Active Spot and is damaged by an attack from your opponent's Pokemon (even if it is Knocked Out), put 2 damage counters on the Attacking Pokemon."),
  Mud: stadium(`The Retreat Cost of each Basic Pokemon in play ${BOTH} is [C] more.`), 'Fire Energy': { Stage: 'Energy' }, 'Twin Energy': { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' },
}
/** Ann's third turn. The first Pokémon of each is Active; `on` says what is attached to those of Ann and of Bob. */
function match(t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, undefined, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game, name = (c: { print: number }) => data.prints[c.print].name
  const card = (n: string, seat = 0) => data.table.filter(c => name(c) === n && c.holder === seat)[0]
  const lay = (v: Viewer, names: string[], tied: string[], more: string[]) => {
    const n: Record<string, number> = {}; for (const c of [...names, ...tied, ...more]) n[c] = (n[c] ?? 0) + 1; load(v, n); v.do({ do: 'draw', n: 60 }); names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.66 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
    for (const c of tied) v.do({ do: 'attach', ids: [v.hand().find(h => h.front.name === c)!.id], to: data.table.find(q => q.holder === (v === a ? 0 : 1) && !q.on)!.id })
  }
  lay(a, anns, on.a ?? [], hand); lay(b, bobs, on.b ?? [], []); a.do({ do: 'turnto', by: 1 }); data.turn.n = 3; g.lines(a); g.lines(b)
  const q = (v = a) => g.last(v)?.question, harm = (n: string, seat = 1) => (card(n, seat)?.counters.white ?? 0) * 10, pick = (...want: string[]) => { const ids: string[] = []; for (const n of want) ids.push(q()!.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); a.do({ do: 'answer', step: q()!.step, port: 'pick', ids }) }
  return { ...g, a, b, data, card, q, pick, harm, said: () => g.notices(a).at(-1), hit: () => { a.do({ do: 'allow' }); a.do({ do: 'attack' }); if (q()) g.answer(a) }, away: () => a.do({ do: 'retreat' }), slot: (n: string, seat = 0) => slotOf({ ours: plugins.get('pokemon')!, me: seat, seat: seats(2)[seat] }, card(n, seat)), lay: (n: string) => a.do({ do: 'pile', ids: [a.hand().find(c => c.front.name === n)!.id], zone: room.game.rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' }) }
}
const dealt = (t: TestContext, anns: string[], bobs: string[], on = {}) => { const g = match(t, anns, bobs, on); g.hit(); return g.harm(bobs[0]) }

test('abilities change the damage by themselves', t => {
  assert.equal(dealt(t, ['Plain'], ['Plain']), 50); assert.equal(dealt(t, ['Plain'], ['Shell']), 20); assert.equal(dealt(t, ['Plain'], ['Plain', 'Roof']), 30); assert.equal(dealt(t, ['Plain', 'Roof'], ['Plain']), 50, 'only for its own side'); assert.equal(dealt(t, ['Plain', 'Cheer'], ['Plain']), 70); assert.equal(dealt(t, ['Grown', 'Cheer'], ['Plain']), 50, 'only for Basic ones')
  assert.equal(dealt(t, ['Plain'], ['Hedge']), 0); assert.equal(dealt(t, ['Grown'], ['Hedge']), 50, 'only from Basic ones')
})
test('what has to be true for that is looked at each time', t => {
  const g = match(t, ['Plain'], ['Frail']); g.hit(); assert.equal(g.harm('Frail'), 10); g.data.turn = { ...g.data.turn, seat: 0, n: 5 }; delete g.data.used; g.hit(); assert.equal(g.harm('Frail'), 60)
})
test('Tools change it for the Pokémon they are attached to', t => { assert.equal(dealt(t, ['Plain'], ['Plain'], { b: ['Pads'] }), 30); assert.equal(dealt(t, ['Plain'], ['Plain'], { a: ['Pads'] }), 50) })
test('a coin can prevent damage', t => {
  for (const heads of [true, false]) { const g = match(t, ['Plain'], ['Mist']); g.room.game.coin = () => heads; g.hit(); assert.equal(g.harm('Mist'), heads ? 0 : 50); assert.equal(g.lines(g.a).some(l => /Mist takes no damage \(50 prevented by Mist\)/.test(l)), heads) }
})
test('a Pokémon cannot get a condition that its text rules out', t => {
  const g = match(t, ['Song'], ['Calm']); g.hit(); assert.ok((l => l.some(q => /Calm is not affected/.test(q)) && !l.some(q => /now Asleep/.test(q)))(g.lines(g.b))); const h = match(t, ['Song'], ['Plain']); h.hit(); assert.ok(h.lines(h.b).some(l => /Plain is now Asleep/.test(l)))
})
test('whoever attacks can be hurt by it', t => {
  const g = match(t, ['Plain'], ['Thorn']); g.hit(); assert.deepEqual([g.harm('Thorn'), g.harm('Plain', 0)], [50, 30]); const h = match(t, ['Plain'], ['Plain'], { b: ['Spikes'] }); h.hit(); assert.equal(h.harm('Plain', 0), 20)
  const i = match(t, ['Plain'], ['Plain'], { b: ['Badge'] }); i.hit(); assert.equal(i.harm('Plain', 0), 0, 'it is not on a Grass one'); const k = match(t, ['Plain'], ['Leaf'], { b: ['Badge'] }); k.hit(); assert.equal(k.harm('Plain', 0), 20)
  const l = match(t, ['Plain'], ['Thorn', 'Plain']); l.card('Thorn', 1).counters.white = 19; l.hit(); assert.equal(l.harm('Plain', 0), 30, 'also if it is beaten')
})
test('retreating costs Energy, and only once in a turn', t => {
  const g = match(t, ['Heavy', 'Plain'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }); g.away(); assert.match(g.q()!.hint!, /costs 2 Energy/); assert.equal(g.last(g.b)!.question, null); g.answer(g.a, 1); assert.equal(g.slot('Heavy'), 'active', 'saying no costs nothing')
  g.away(); g.answer(g.a); assert.deepEqual([g.q()!.least, g.q()!.most], [2, 2]); g.pick('Fire Energy', 'Fire Energy'); assert.deepEqual([g.slot('Plain'), g.slot('Heavy')], ['active', 'bench']); assert.equal(g.data.seats[0].piles.Discard.length, 2); assert.equal(g.data.effect, undefined); assert.ok(g.lines(g.b).some(l => /Heavy retreats/.test(l)))
  g.away(); assert.match(g.said()!, /^You have retreated this turn already/); g.a.do({ do: 'allow' }); g.away(); g.answer(g.a); assert.equal(g.slot('Heavy'), 'active')
})
test('the Energy has to be enough, and one card can be worth more', t => {
  const g = match(t, ['Heavy', 'Plain'], ['Plain'], { a: ['Fire Energy'] }); g.away(); assert.match(g.said()!, /^It takes 2 Energy to retreat Heavy, and it has less/)
  const h = match(t, ['Heavy', 'Plain'], ['Plain'], { a: ['Fire Energy', 'Twin Energy'] }); h.away(); h.answer(h.a); h.pick('Fire Energy'); assert.match(h.said()!, /^That is too little Energy/); assert.ok(h.q()?.cards); h.pick('Twin Energy'); assert.equal(h.slot('Plain'), 'active')
})
test('texts change what retreating costs', t => {
  const cost = (anns: string[], on: string[], lay?: string) => { const g = match(t, anns, ['Plain'], { a: on }, lay ? [lay] : []); if (lay) g.lay(lay); g.away(); return g.q()?.hint ?? g.said()! }
  assert.match(cost(['Heavy', 'Breeze'], []), /costs nothing/); assert.match(cost(['Heavy', 'Plain'], ['Wheels']), /costs nothing/); assert.match(cost(['Light', 'Plain'], ['Fire Energy', 'Fire Energy'], 'Mud'), /costs 2 Energy/); assert.match(cost(['Light', 'Plain'], ['Fire Energy'], 'Mud'), /^It takes 2/)
  assert.match(cost(['Root', 'Plain'], []), /^Root can't retreat, because of Root/); assert.match(cost(['Plain'], []), /no Pokémon on your Bench/)
})
test('who cannot retreat, and texts that are not understood', t => {
  const g = match(t, ['Plain', 'Odd'], ['Plain']); g.away(); g.answer(g.a, 1); assert.ok(g.lines(g.a).some(l => /look at Odd, whose text may change how Plain retreats/.test(l))); g.card('Plain').turn = 1; g.away(); assert.match(g.said()!, /^Plain is (Paralyzed|Asleep) and can't retreat/); g.b.do({ do: 'retreat' }); assert.equal(g.notices(g.b).at(-1), 'It is not your turn')
})
test('what lies under a Pokémon says nothing any more', t => {
  const g = match(t, ['Plain'], ['Shell', 'Plain']); g.data.turn = { ...g.data.turn, seat: 1 }; const c = g.card('Shell', 1); c.under = true; c.on = g.card('Plain', 1).id; const p = g.card('Plain', 1); [p.x, p.z] = [c.x, c.z]; g.data.turn.seat = 0; g.hit(); assert.equal(g.harm('Plain'), 50)
})
