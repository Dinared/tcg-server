import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { checkCourse } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import type { Viewer } from './room.ts'

const mon = (Stage: string, Text = '') => ({ Stage, HP: '60', Type: 'Grass', Text }), only = (Stage: string, Text = 'Dance.') => ({ Stage, Text })
const CARDS: Record<string, Record<string, string>> = {
  Bug: mon('Basic'), Fish: mon('Basic'), Moth: mon('Stage 1 - Bug'), Queen: mon('Stage 2 - Moth'), Quick: mon('Basic', '<Quick> This Pokemon can evolve during your first turn or the turn you play it.'), Quicker: mon('Stage 1 - Quick'),
  'Grass Energy': { Stage: 'Energy' }, 'Odd Energy': { Stage: 'Energy - Special' }, Tim: only('Trainer - Supporter'), Vera: only('Supporter', 'If you go first, you may use this card during your first turn. Dance.'),
  Net: only('Trainer - Item'), Belt: only('Trainer - Pokemon Tool'), Cape: only('Trainer - Item - Pokemon Tool'), Pool: only('Trainer - Stadium'), Lake: only('Stadium'), 'Pool (B)': only('Trainer - Stadium'),
}
/** Ann's turn with one or more of these cards in her hand. */
function turn(t: TestContext, hand: Record<string, number>, n = 5) {
  const g = table(t, 'pokemon', ['Draw', 'Play'], undefined, NO_AUTO, CARDS), { room, all: [a, b], load } = g, { data } = room.game; load(a, hand); a.do({ do: 'draw', n: 60 }); load(b, { Bug: 20 }); b.do({ do: 'draw', n: 3 }); a.do({ do: 'turnto', by: 1 }); data.turn.n = n
  const card = (v: Viewer, name: string) => v.hand().find(c => c.front.name === name)!.id, on = (name: string) => data.table.find(c => data.prints[c.print].name === name)!, why = (f: () => void, v = a) => { v.got = []; const before = JSON.stringify(data); f(); const w = g.notices(v)[0] ?? null; if (w) assert.equal(JSON.stringify(data), before, 'nothing changes'); return w?.split('. If a card')[0] ?? null }
  let x = 0; const bench = (name: string, v = a) => why(() => v.do({ do: 'place', moves: [{ id: card(v, name), x: x++ * 0.7 - 3, z: v === a ? 2 : -2 }], up: true }), v), attach = (name: string, to: string) => why(() => a.do({ do: 'attach', ids: [card(a, name)], to: on(to).id })), evolve = (name: string, to: string) => why(() => a.do({ do: 'evolve', id: card(a, name), on: on(to).id }))
  const share = (name: string) => why(() => a.do({ do: 'pile', ids: [card(a, name)], zone: '*Stadium', at: 'top', ...(data.shared['*Stadium'].length ? { old: 'Discard' } : {}) }))
  return { ...g, a, b, data, card, on, bench, attach, evolve, share, why, next: () => { a.do({ do: 'turnto', by: 1 }); a.do({ do: 'turnto', by: 1 }) } }
}

test('one Supporter each turn, and none in the very first one', t => {
  const g = turn(t, { Tim: 3, Net: 2, Vera: 1 }); assert.equal(g.bench('Tim'), null); assert.equal(g.bench('Tim'), 'You have played a Supporter this turn already'); assert.equal(g.bench('Net'), null, 'Items are not counted'); assert.equal(g.bench('Net'), null)
  g.next(); assert.equal(g.bench('Vera'), null); assert.equal(g.bench('Tim'), 'You have played a Supporter this turn already')
  const first = turn(t, { Tim: 1, Vera: 1 }, 1); assert.equal(first.bench('Tim'), 'Whoever begins cannot play a Supporter in the first turn'); assert.equal(first.bench('Vera'), null, 'it says so itself')
})
test('one Energy each turn from the hand, but moving it is free', t => {
  const g = turn(t, { Bug: 1, Fish: 1, 'Grass Energy': 2, 'Odd Energy': 1 }); g.bench('Bug'); g.bench('Fish'); assert.equal(g.attach('Grass Energy', 'Bug'), null); assert.equal(g.attach('Odd Energy', 'Bug'), 'You have played an Energy this turn already'); assert.equal(g.bench('Grass Energy'), 'You have played an Energy this turn already', 'not by a detour either')
  assert.equal(g.why(() => g.a.do({ do: 'attach', ids: [g.on('Grass Energy').id], to: g.on('Fish').id })), null); assert.equal(g.on('Grass Energy').on, g.on('Fish').id); g.next(); assert.equal(g.attach('Odd Energy', 'Bug'), null)
  const both = turn(t, { Bug: 1, 'Grass Energy': 2 }); both.bench('Bug'); assert.equal(both.why(() => both.a.do({ do: 'attach', ids: both.a.hand().map(c => c.id), to: both.on('Bug').id })), 'You have played an Energy this turn already', 'two at once are two')
})
test('one Tool on each Pokémon', t => {
  const g = turn(t, { Bug: 1, Fish: 1, Belt: 2, Cape: 1 }); g.bench('Bug'); g.bench('Fish'); assert.equal(g.attach('Belt', 'Bug'), null); assert.equal(g.attach('Cape', 'Bug'), 'Bug has a tool already'); assert.equal(g.attach('Cape', 'Fish'), null)
  assert.equal(g.why(() => g.a.do({ do: 'attach', ids: [g.on('Cape').id], to: g.on('Bug').id })), 'Bug has a tool already', 'not from another Pokémon either'); assert.equal(g.why(() => g.a.do({ do: 'attach', ids: [g.on('Belt').id], to: g.on('Bug').id })), null)
})
test('a Stadium takes the place of another one, once each turn and never the same', t => {
  const g = turn(t, { Pool: 1, 'Pool (B)': 1, Lake: 1 }), names = (l: { print: number }[]) => l.map(c => g.data.prints[c.print].name); assert.equal(g.share('Pool'), null); assert.equal(g.share('Lake'), 'You have played a Stadium this turn already'); assert.deepEqual(names(g.data.shared['*Stadium']), ['Pool'], 'the old one stays when the new one is refused')
  g.next(); assert.equal(g.share('Pool (B)'), 'Pool is in play already'); assert.equal(g.share('Lake'), null); assert.deepEqual([names(g.data.shared['*Stadium']), names(g.data.seats[0].piles.Discard)], [['Lake'], ['Pool']])
})
test('evolving takes time, and the right card', t => {
  const g = turn(t, { Bug: 1, Fish: 1, Moth: 2, Queen: 1 }); g.bench('Bug'); g.bench('Fish'); assert.equal(g.evolve('Moth', 'Bug'), 'Bug came into play this turn'); assert.equal(g.bench('Moth'), 'Moth has to be put on a Bug'); g.next()
  assert.equal(g.evolve('Moth', 'Fish'), 'Moth evolves from Bug, not from Fish'); assert.equal(g.evolve('Moth', 'Bug'), null); assert.equal(g.evolve('Queen', 'Moth'), 'Moth came into play this turn', 'once each turn'); g.next(); assert.equal(g.evolve('Queen', 'Moth'), null)
  const early = turn(t, { Bug: 1, Moth: 1, Quick: 1, Quicker: 1 }, 1); early.bench('Bug'); early.bench('Quick'); assert.equal(early.evolve('Moth', 'Bug'), 'Nothing can evolve in your first turn'); assert.equal(early.evolve('Quicker', 'Quick'), null, 'its text says so')
})
test('six Pokémon in play, only in your own turn, and nothing is checked before the game begins', t => {
  const g = turn(t, { Bug: 7 }); for (let i = 0; i < 6; i++) assert.equal(g.bench('Bug'), null); assert.equal(g.bench('Bug'), 'There is no room left on your Bench'); assert.equal(g.bench('Bug', g.b), 'It is not your turn')
  const free = table(t, 'pokemon', ['Draw', 'Play'], undefined, NO_AUTO, CARDS), [a] = free.all; free.load(a, { Tim: 2 }); a.do({ do: 'draw', n: 2 }); free.put(a, 'Tim', ...ACTIVE, true); free.put(a, 'Tim', ...BENCH, true); assert.equal(free.room.game.data.table.length, 2)
})
test('/allow lets one card through, and everybody is told', t => {
  const g = turn(t, { Tim: 4 }); g.bench('Tim'); g.lines(g.b); g.a.do({ do: 'allow' }); assert.ok(g.lines(g.b).includes('Ann may play one card more than the rules allow')); assert.equal(g.bench('Tim'), null); assert.ok(g.lines(g.b).includes('Ann plays one card more than the rules allow')); assert.match(g.bench('Tim')!, /already/)
  g.a.do({ do: 'allow' }); g.next(); assert.equal(g.bench('Tim'), null); assert.match(g.bench('Tim')!, /already/, 'it is gone with the turn')
})
test('faults in "limits" are found', () => {
  const o = plugins.get('pokemon')!, l = o.limits!; for (const bad of [{ ...l, inPlay: { n: 0, why: 'x' } }, { ...l, attached: { hat: 1 } }, { ...l, evolve: { early: '(' } }, { ...l, each: [{ what: 'X', when: {}, n: 0 }] }]) assert.throws(() => checkCourse({ ...o, limits: bad }))
})
