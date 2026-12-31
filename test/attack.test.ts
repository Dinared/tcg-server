import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { damage, pays, provides, spare } from '../plugins/pokemon/attack.ts'
import { planned } from '../plugins/pokemon/play.ts'
import { readAttacks } from '../plugins/pokemon/text.ts'
import { seats } from '../shared/layout.ts'
import { slotOf } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import type { Viewer } from './room.ts'

const mon = (Text: string, Type = 'Fire', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type, Text, ...more }), energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const CARDS: Record<string, Record<string, string>> = {
  Wall: mon('[C] Lean: 10 damage.', 'Water', { Weakness: 'Fire x2', Resistance: 'Grass -30', 'Retreat Cost': '2' }), Frail: mon('', 'Grass', { HP: '30' }), Slab: mon('', 'Metal'),
  Burner: mon('[R] Ember: 30 damage. | [R][R][C] Blaze: 120 damage. Discard 2 Energy attached to this Pokemon. | [C] Gaze: Look away.'),
  Twin: mon('[C] Toss: 20x damage. Flip 2 coins. This attack does 20 damage for each heads. | [C] Bash: 20+ damage. Flip a coin. If heads, this attack does 30 more damage. | [C] Miss: 50 damage. Flip a coin. If tails, this attack does nothing.', 'Grass'),
  Snare: mon("[C] Web: 10 damage. Your opponent's Active Pokemon is now Paralyzed. | [C] Snipe: This attack does 20 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)", 'Colorless'),
  Tired: mon("[C] Slam: 60 damage. During your next turn, this Pokemon can't attack. | [C] Hide: Prevent all damage done to this Pokemon by attacks during your opponent's next turn.", 'Colorless'),
  Odd: mon('[C] Riddle: 40 damage. Your opponent sings a song. | [C] Guess: 40 damage. This attack does more damage if it rains.', 'Colorless'), Counter: mon("[C] Pile: 10+ damage. This attack does 10 more damage for each Energy attached to your opponent's Active Pokemon.", 'Colorless'), Spread: mon("[C] Rain: Put 3 damage counters on your opponent's Pokemon in any way you like.", 'Colorless'),
  Push: mon("[C] Shove: 10 damage. Move an Energy attached to the Defending Pokemon to 1 of your opponent's Benched Pokemon.", 'Colorless'),
  Grudge: mon('[C] Payback: 10+ damage. This attack does 10 more damage for each damage counter on this Pokemon.', 'Colorless'), Shell: mon('Ability: Hard Shell. This Pokemon takes 20 less damage from attacks (after applying Weakness and Resistance).', 'Metal'), Veil: mon('Ability: Veil. If the moon is full, attacks do 50 less damage to this Pokemon.', 'Metal'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Double Energy': energy('Double Energy provides [C][C] Energy.'),
}
/** Ann's third turn. Each has these Pokémon, the first one Active, and Ann's has this Energy. */
function match(t: TestContext, anns: string[], bobs: string[], on: string[] = [], coins: boolean[] = []) {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game
  const lay = (v: Viewer, names: string[], more: string[]) => { const n: Record<string, number> = {}; for (const c of [...names, ...more]) n[c] = (n[c] ?? 0) + 1; load(v, n); v.do({ do: 'draw', n: 60 }); names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.66 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true)) }
  lay(a, anns, [...on, ...Array(6).fill('Water Energy')]); lay(b, bobs, Array(8).fill('Water Energy')); for (const v of [a, b]) for (const c of v.hand().filter(c => c.front.name === 'Water Energy').slice(0, 6)) v.do({ do: 'pile', ids: [c.id], zone: 'Deck', at: 'top' })
  const card = (n: string) => data.table.find(c => data.prints[c.print].name === n)!; for (const e of on) a.do({ do: 'attach', ids: [a.hand().find(c => c.front.name === e)!.id], to: card(anns[0]).id })
  a.do({ do: 'turnto', by: 1 }); data.turn.n = 3; room.game.coin = () => coins.shift() ?? false; g.lines(a); g.lines(b)
  const harm = (n: string) => (card(n).counters.white ?? 0) * 10, labels = (v: Viewer) => g.last(v)?.question?.choices.map(c => c.label) ?? []
  const attack = (n: string, v = a) => { v.do({ do: 'attack' }); const i = labels(v).findIndex(l => l.startsWith(n)); assert.ok(i >= 0, `${n} of ${labels(v)}; ${g.notices(v).at(-1)}`); g.answer(v, i) }
  const pick = (v: Viewer, ...want: string[]) => { const q = g.last(v)!.question!; v.do({ do: 'answer', step: q.step, port: 'pick', ids: want.map(n => q.cards!.find(c => c.front.name === n)!.id) }) }
  return { ...g, a, b, data, card, harm, labels, attack, pick, active: (s: number) => data.table.filter(c => c.holder === s && !c.on && slotOf({ ours: plugins.get('pokemon')!, me: s, seat: seats(2)[s] }, c) === 'active').map(c => data.prints[c.print].name) }
}

test('what Energy provides, and what it pays for', () => {
  const e = (name: string, Text?: string) => provides({ name, fields: Text ? energy(Text) : { Stage: 'Energy' } })
  assert.deepEqual(e('Fire Energy').units, ['R']); assert.deepEqual(e('X', 'X provides [C][C] Energy.').units, ['C', 'C']); assert.deepEqual(e('X', 'While in play, X provides every type of Energy but provides only 1 Energy at a time.').units, ['*'])
  assert.deepEqual(e('X', 'As long as this card is attached to a Pokemon, it provides 2 in any combination of [W] Energy and [F] Energy.').units, ['WF', 'WF']); const odd = e('X', 'This card provides [C][C][C] Energy only while it is attached to an Evolution Pokemon.'); assert.deepEqual([odd.sure, odd.units.length, odd.most], [false, 3, ['*', '*', '*']])
  assert.ok(pays(['R', 'W'], ['R', 'C'])); assert.ok(!pays(['W', 'W'], ['R', 'C'])); assert.ok(!pays(['R'], ['R', 'C'])); assert.ok(pays(['*', 'R'], ['R', 'W']), 'each is used where it fits'); assert.ok(pays(['WF', 'W'], ['W', 'F'])); assert.ok(!pays(['C', 'C'], ['R'])); assert.ok(pays([], []))
  assert.equal(spare(['W', 'W', 'R'], ['W', 'C'], 'W'), 1); assert.equal(spare(['W', 'W'], ['W', 'C'], 'W'), 0)
})
test('damage is worked out in the order of the rules', () => {
  const c = (more: Record<string, string>) => ({ name: 'X', fields: { Stage: 'Basic', ...more } }), by = c({ Type: 'Fire' }), hit = (more: Record<string, string>, h: Partial<Parameters<typeof damage>[0]> = {}) => damage({ by, to: c(more), n: 50, active: true, ignore: [], mine: [], theirs: [], ...h }).n
  assert.equal(hit({}), 50); assert.equal(hit({ Weakness: 'Fire x2' }), 100); assert.equal(hit({ Weakness: 'Fire +20' }), 70); assert.equal(hit({ Weakness: 'Fire/Water x2' }), 100); assert.equal(hit({ Weakness: 'Water x2' }), 50); assert.equal(hit({ Resistance: 'Fire -30' }), 20); assert.equal(hit({ Weakness: 'Fire x2' }, { active: false }), 50); assert.equal(hit({ Weakness: 'Fire x2' }, { ignore: ['weakness'] }), 50)
  const on = { who: 'this' } as const, mine = [{ effect: { rule: 'deals more', on, n: 20 } as const, why: 'a' }], theirs = [{ effect: { rule: 'takes less', on, n: 30 } as const, why: 'b' }]; assert.equal(hit({ Weakness: 'Fire x2' }, { mine, theirs }), 110); assert.equal(hit({ Weakness: 'Fire x2' }, { mine, theirs, ignore: ['effects'] }), 140); assert.equal(hit({}, { theirs: [{ effect: { rule: 'prevent', on, what: 'damage' }, why: 'c' }] }), 0)
})
test('an attack costs Energy, counts Weakness and ends the turn', t => {
  const g = match(t, ['Burner'], ['Wall'], ['Fire Energy']), { a, b, data } = g; a.do({ do: 'attack' }); assert.deepEqual(g.labels(a), ['Ember [R] 30', 'Gaze [C]', 'No attack']); assert.equal(g.last(b)!.question, null); g.answer(a, 2); assert.equal(g.last(a), null); assert.equal(data.turn.n, 3, 'nothing has happened'); g.lines(b)
  g.attack('Ember'); assert.equal(g.harm('Wall'), 60); assert.deepEqual([data.turn.n, data.turn.seat], [4, 1]); assert.ok(g.lines(b).some(l => /Wall takes 60 damage \(30 ×2 Weakness\) and now has 60/.test(l)))
  a.do({ do: 'attack' }); assert.equal(g.notices(a).at(-1), 'It is not your turn'); b.do({ do: 'attack' }); assert.match(g.notices(b).at(-1)!, /^Wall has no attack it can use now with the Energy it has\. If a card/); b.do({ do: 'allow' }); g.attack('Lean', b); assert.equal(g.harm('Burner'), 10); assert.equal(data.turn.n, 5)
})
test('the table is told of attacks, but not when nobody attacks after all', t => {
  const g = match(t, ['Burner'], ['Wall'], ['Fire Energy']), { a, room } = g; assert.equal(room.game.info().attacks, 0)
  g.attack('No attack'); assert.equal(room.game.info().attacks, 0); g.attack('Ember'); assert.equal(room.game.info().attacks, 1); a.do({ do: 'attack' }); assert.equal(room.game.info().attacks, 1)
})
test('Energy is discarded after the damage, and whoever attacks chooses it', t => {
  const g = match(t, ['Burner'], ['Slab'], ['Fire Energy', 'Fire Energy', 'Double Energy']); g.attack('Blaze'); assert.equal(g.harm('Slab'), 120); const q = g.last(g.a)!.question!; assert.deepEqual([q.least, q.most, q.cards!.length], [1, 2, 3], 'one that provides two is enough'); g.pick(g.a, 'Fire Energy'); assert.match(g.notices(g.a).at(-1)!, /^That is too little Energy/); g.pick(g.a, 'Double Energy'); assert.deepEqual(g.data.seats[0].piles.Discard.map(c => g.data.prints[c.print].name), ['Double Energy']); assert.equal(g.data.turn.n, 4)
})
test('coins change the damage before it is done', t => {
  const at = (n: string, coins: boolean[]) => { const g = match(t, ['Twin'], ['Slab'], ['Water Energy'], coins); g.attack(n); return g.harm('Slab') }
  assert.equal(at('Toss', [true, true]), 40); assert.equal(at('Toss', [false, false]), 0); assert.equal(at('Bash', [true]), 50); assert.equal(at('Bash', [false]), 20); assert.equal(at('Miss', [false]), 0); assert.equal(at('Miss', [true]), 50)
})
test('conditions, the bench and damage counters', t => {
  const g = match(t, ['Snare'], ['Wall', 'Slab', 'Frail'], ['Water Energy'], [true]); g.attack('Web'); assert.equal(g.harm('Wall'), 10); assert.equal(g.card('Wall').turn, 1); g.b.do({ do: 'allow' }); assert.equal(g.data.turn.seat, 1)
  const s = match(t, ['Snare'], ['Wall', 'Slab', 'Frail'], ['Water Energy']); s.attack('Snipe'); assert.deepEqual(s.last(s.a)!.question!.cards!.map(c => c.front.name).sort(), ['Frail', 'Slab']); s.pick(s.a, 'Slab'); assert.deepEqual([s.harm('Wall'), s.harm('Slab')], [0, 20])
  const r = match(t, ['Spread'], ['Wall', 'Slab'], ['Water Energy']); r.attack('Rain'); for (const n of ['Slab', 'Wall', 'Slab']) r.pick(r.a, n); assert.deepEqual([r.harm('Wall'), r.harm('Slab'), r.data.turn.n], [10, 20, 4])
  const e = match(t, ['Counter'], ['Wall'], ['Water Energy']); e.b.do({ do: 'allow' }); e.data.table.push({ ...e.card('Water Energy'), id: 'more', on: e.card('Wall').id, holder: 1, owner: 1 }); e.attack('Pile'); assert.equal(e.harm('Wall'), 20)
})
test('Asleep and Paralyzed Pokémon do not attack, and Confused ones may hurt themselves', t => {
  const g = match(t, ['Burner'], ['Slab'], ['Fire Energy'], [false]); g.card('Burner').turn = 3; g.a.do({ do: 'attack' }); assert.match(g.notices(g.a).at(-1)!, /^Burner is Asleep/); g.card('Burner').turn = 2; g.attack('Ember'); assert.deepEqual([g.harm('Slab'), g.harm('Burner'), g.data.turn.n], [0, 30, 4])
})
test('whoever begins does not attack in the first turn, and nobody attacks twice', t => {
  const g = match(t, ['Odd'], ['Slab'], ['Water Energy']); g.data.turn.n = 1; g.a.do({ do: 'attack' }); assert.match(g.notices(g.a).at(-1)!, /^Whoever begins cannot attack in the first turn/); g.data.turn.n = 3
  g.attack('Riddle'); assert.equal(g.harm('Slab'), 40, 'the damage has nothing to do with the rest'); assert.deepEqual([g.data.turn.n, g.data.turn.phase], [3, 2], 'the rest is done by hand first'); assert.ok(g.lines(g.b).some(l => /do what Riddle says by hand/.test(l))); g.a.do({ do: 'attack' }); assert.match(g.notices(g.a).at(-1)!, /^You have attacked this turn already/); g.a.do({ do: 'phase', by: 1 }); assert.equal(g.data.turn.n, 4)
  const h = match(t, ['Odd'], ['Slab'], ['Water Energy']); h.attack('Guess'); assert.equal(h.harm('Slab'), 0, 'nobody knows how much it is')
})
test('what an attack says about the next turns counts, until the card leaves its place', t => {
  const g = match(t, ['Tired', 'Wall'], ['Burner'], ['Water Energy']); g.attack('Slam'); g.b.do({ do: 'turnto', by: 1 }); g.a.do({ do: 'attack' }); assert.match(g.notices(g.a).at(-1)!, /^Tired can't attack this turn/); g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 }); g.attack('Slam'); assert.equal(g.harm('Burner'), 120)
  const h = match(t, ['Tired'], ['Burner'], ['Water Energy']); h.attack('Hide'); h.b.do({ do: 'allow' }); h.attack('Ember', h.b); assert.equal(h.harm('Tired'), 0); h.a.do({ do: 'turnto', by: 1 }); h.b.do({ do: 'allow' }); h.attack('Ember', h.b); assert.equal(h.harm('Tired'), 30)
})
test('abilities that are understood count, and others are pointed out', t => {
  const g = match(t, ['Burner'], ['Shell'], ['Fire Energy']); g.attack('Ember'); assert.equal(g.harm('Shell'), 10); const h = match(t, ['Burner'], ['Veil'], ['Fire Energy']); h.attack('Ember'); assert.equal(h.harm('Veil'), 30); assert.ok(h.lines(h.b).some(l => /look at Veil, whose text may change that/.test(l)))
})
test('a knock-out is asked about before the next turn begins', t => {
  const g = match(t, ['Burner'], ['Frail', 'Slab', 'Wall'], ['Fire Energy']); g.attack('Ember'); assert.equal(g.data.turn.n, 3); g.answer(g.b); assert.equal(g.data.turn.n, 3); g.pick(g.b, 'Wall'); assert.deepEqual(g.active(1), ['Wall']); assert.deepEqual([g.data.turn.n, g.data.turn.seat], [4, 1])
  const last = match(t, ['Burner'], ['Frail'], ['Fire Energy']); last.attack('Ember'); last.answer(last.b); assert.equal(last.data.turn.n, 3, 'the game is over'); assert.ok(last.lines(last.a).some(l => /no Pokémon left in play, so Ann wins/.test(l)))
})
test('damage counters are counted, not a tenth of them', t => {
  const g = match(t, ['Grudge'], ['Slab'], ['Water Energy']); g.card('Grudge').counters.white = 4; g.attack('Payback'); assert.equal(g.harm('Slab'), 50)
})
test('Energy of the opponent is moved among their own Pokémon', t => {
  const g = match(t, ['Push'], ['Wall', 'Slab'], ['Water Energy']); g.data.table.push({ ...g.card('Water Energy'), id: 'theirs', on: g.card('Wall').id, holder: 1, owner: 1 }); g.attack('Shove'); assert.equal(g.data.table.find(c => c.id === 'theirs')!.on, g.card('Slab').id); assert.equal(g.data.turn.n, 4)
})
test('an attack is saved while it waits', t => {
  const g = match(t, ['Snare'], ['Wall', 'Slab', 'Frail'], ['Water Energy']); g.attack('Snipe'); const { data } = g.again().game; assert.equal(data.effect?.name, 'Snipe'); assert.ok(data.effect?.ends)
})
test('only the damage is done if the rest has nothing to do with it', () => {
  const p = (text: string) => { const r = planned(readAttacks({ name: 'X', text, hp: '60' })[0]); return [r.whole, ...r.steps.map(s => s.do)] }
  assert.deepEqual(p('[C] A: 20 damage.'), [true, 'hit']); assert.deepEqual(p('[C] A: 20 damage. Clap.'), [false, 'hit', 'by hand']); assert.deepEqual(p('[C] A: 20 damage. If it rains, this attack does nothing.'), [false, 'by hand']); assert.deepEqual(p('[C] A: 20+ damage. Clap.'), [false, 'by hand'])
})
