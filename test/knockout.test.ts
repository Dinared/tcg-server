import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats } from '../shared/layout.ts'
import { slotOf } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import { Viewer } from './room.ts'

const mon = (HP: string, Text = '') => ({ Stage: 'Basic', HP, Type: 'Grass', Text }), CARDS: Record<string, Record<string, string>> = {
  Bug: mon('60'), Fish: mon('60'), Wasp: mon('60'), Big: mon('200', 'When your Pokemon ex is Knocked Out, your opponent takes 2 Prize cards.'), Fossil: { ...mon('60'), Stage: 'Trainer - Item', Text: "If this card is Knocked Out, your opponent can't take any Prize cards for it." }, 'Grass Energy': { Stage: 'Energy' },
}
/** Ann's turn; Bob has these Pokémon, the first one Active, and each has three prizes. */
function match(t: TestContext, bobs: string[], prizes = 3) {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Checkup'], undefined, NO_AUTO, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game, lay = (v: Viewer, names: string[]) => names.forEach((n, i) => put(v, n, i ? BENCH[0] + (i - 1) * 0.66 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
  load(a, { Bug: 20 }); a.do({ do: 'draw', n: 3 }); lay(a, ['Bug', 'Bug']); const count: Record<string, number> = { 'Grass Energy': 3 }; for (const n of bobs) count[n] = (count[n] ?? 0) + 1; load(b, count); b.do({ do: 'draw', n: 30 }); lay(b, bobs); for (let i = 0; i < 3; i++) b.do({ do: 'pile', ids: [b.hand()[0].id], zone: 'Deck', at: 'top' })
  if (prizes) a.do({ do: 'transfer', from: 'Deck', pick: 'top', to: 'Prizes', at: 'top', up: false, n: prizes }); a.do({ do: 'turnto', by: 1 }); g.lines(a); g.lines(b)
  const on = (n: string, seat = 1) => data.table.find(c => c.holder === seat && data.prints[c.print].name === n)!, hurt = (n: string, by: number) => b.do({ do: 'counter', ids: [on(n).id], color: 'white', by }), slot = () => data.table.filter(c => c.holder === 1 && !c.on && slotOf({ ours: plugins.get('pokemon')!, me: 1, seat: seats(2)[1] }, c) === 'active').map(c => data.prints[c.print].name)
  return { ...g, a, b, data, on, hurt, slot, prizes: () => data.seats[0].piles.Prizes.length, gone: () => data.seats[1].piles.Discard.map(c => data.prints[c.print].name).sort() }
}

test('a Pokémon without HP is asked about, and nothing goes on until then', t => {
  const g = match(t, ['Bug', 'Fish', 'Wasp']), { a, b, data, last } = g; g.hurt('Bug', 5); assert.equal(last(b) ?? null, null); g.hurt('Bug', 1); const q = last(b)!.question!; assert.deepEqual(q.choices.map(c => c.label), ['Knocked Out', 'It has more HP than that']); assert.deepEqual(last(a), { question: null, card: 'Bug', waiting: ['Bob'] })
  a.do({ do: 'turnto', by: 1 }); assert.match(g.notices(a).at(-1)!, /^Bug has no HP left/); assert.equal(data.turn.n, 1); a.do({ do: 'allow' }); a.do({ do: 'place', moves: [{ id: a.hand()[0].id, x: 0, z: 2 }], up: true }); assert.equal(g.notices(a).at(-1), 'Bug has no HP left. Is it Knocked Out?', 'and no card is played'); a.do({ do: 'answer', step: q.step, port: 'out' }); assert.equal(g.gone().length, 0, 'only its own player answers')
  g.hurt('Bug', -1); assert.equal(last(b), null, 'a mistake is put right'); g.hurt('Bug', 1); const hand = a.hand().length; g.answer(b); assert.deepEqual(g.gone(), ['Bug']); assert.equal(g.prizes(), 2); assert.equal(a.hand().length, hand + 1)
  const n = last(b)!.question!; assert.deepEqual(n.cards!.map(c => c.front.name).sort(), ['Fish', 'Wasp']); a.do({ do: 'turnto', by: 1 }); assert.equal(g.notices(a).at(-1), 'A new Active Pokémon has to be chosen first'); b.do({ do: 'answer', step: n.step, port: 'pick', ids: ['x'] }); assert.ok(last(b)!.question)
  b.do({ do: 'answer', step: n.step, port: 'pick', ids: [n.cards!.find(c => c.front.name === 'Wasp')!.id] }); assert.equal(last(b), null); assert.deepEqual(g.slot(), ['Wasp']); a.do({ do: 'turnto', by: 1 }); assert.equal(data.turn.n, 2)
})
test('the only other Pokémon becomes Active by itself, and what is attached goes along', t => {
  const g = match(t, ['Big', 'Fish']), { b } = g; b.do({ do: 'draw', n: 1 }); b.do({ do: 'allow' }); b.do({ do: 'attach', ids: [b.hand()[0].id], to: g.on('Big').id }); g.hurt('Big', 20); g.answer(b); assert.deepEqual(g.gone(), ['Big', 'Grass Energy']); assert.deepEqual(g.slot(), ['Fish']); assert.equal(g.last(b), null); assert.equal(g.prizes(), 1, 'two prizes, as its text says')
})
test('no prize for a Fossil, and a card can have more HP than is printed', t => {
  const g = match(t, ['Fossil', 'Fish']), { b } = g; g.hurt('Fossil', 6); g.answer(b, 1); assert.equal(g.last(b), null); assert.deepEqual(g.gone(), []); g.hurt('Fossil', 1); assert.ok(g.last(b)!.question, 'more damage is a new question'); g.answer(b); assert.equal(g.prizes(), 3)
})
test('Checkup stops for a Pokémon that falls to Poison, and the next turn begins by itself after that', t => {
  const g = match(t, ['Bug', 'Fish', 'Wasp']), { a, b, data } = g; Object.assign(g.on('Bug').counters, { white: 5, blue: 1 }); a.do({ do: 'turnto', by: 1 }); assert.deepEqual([data.turn.n, data.turn.phase], [1, 2]); assert.ok(g.lines(a).includes('Ann : Checkup waits, because Bug has no HP left') || data.halted)
  g.answer(b); assert.equal(data.turn.n, 1, 'there is no Active Pokémon yet'); const room = g.again(), c = new Viewer(room, null, b.key), q = g.last(c)!.question!; assert.equal(q.title, 'Your Active Pokémon was Knocked Out', 'also after the server starts again')
  const n = c.hand().length; c.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards![0].id] }); assert.deepEqual([room.game.data.turn.n, room.game.data.turn.seat, room.game.data.turn.phase], [2, 1, 1]); assert.equal(c.hand().length, n + 1, 'with its card'); assert.equal(room.game.data.table.filter(k => k.counters.blue).length, 0)
})
test('the last prize or the last Pokémon ends it', t => {
  const g = match(t, ['Big', 'Fish'], 2); g.hurt('Big', 20); g.answer(g.b); assert.equal(g.prizes(), 0); assert.ok(g.lines(g.a).includes('Ann has taken the last Prize card and wins'))
  assert.equal(g.room.game.info().music?.winner, 0)
  const h = match(t, ['Bug']); h.hurt('Bug', 6); h.answer(h.b); assert.ok(h.lines(h.a).includes('Bob has no Pokémon left in play, so Ann wins'))
  const music = h.room.game.info().music!
  assert.equal(music.winner, 0)
  h.room.game.carryOut('new-game')
  assert.notEqual(h.room.game.info().music?.seed, music.seed)
  assert.equal(h.room.game.info().music?.winner, undefined)
})
test('"by hand" leaves everything where it is', t => {
  const g = match(t, ['Bug', 'Fish', 'Wasp']); g.hurt('Bug', 6); g.a.do({ do: 'byhand' }); assert.equal(g.last(g.b), null); assert.deepEqual(g.gone(), []); g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.n, 2)
})
test('saving and reloading mid-Knock-Out keeps the batch', t => {
  const g = match(t, ['Big', 'Fish'], 2), { a, b, data } = g
  data.seats[0].piles.Prizes[0].up = true
  g.hurt('Big', 20)
  const room = g.again(), b2 = new Viewer(room, null, b.key), kq = g.last(b2)!.question!
  assert.equal(kq.title, 'Big', 'the Knock Out question survives the reload')
  assert.deepEqual(kq.choices.map(c => c.port), ['out', 'stays'])
  b2.do({ do: 'answer', step: kq.step, port: 'out' })
  assert.ok(!room.game.data.table.some(c => c.holder === 1 && c.zone === 'table' && room.game.data.prints[c.print].name === 'Big'), 'the Knock Out continues after the reload')
  const a2 = new Viewer(room, null, a.key)
  assert.equal(g.last(a2)?.question?.title, 'Which Prize card?', 'Ann is asked to choose a Prize card after the reloaded Knock Out')
  assert.equal(room.game.data.seats[0].piles.Prizes.length, 2, 'the Prize cards are not taken until Ann chooses')
})
test('saving and reloading mid-Prize choice keeps the batch', t => {
  const g = match(t, ['Big', 'Fish'], 2), { a, b, data } = g
  data.seats[0].piles.Prizes[0].up = true
  g.hurt('Big', 20)
  g.answer(b)
  const room = g.again(), a2 = new Viewer(room, null, a.key), pq = g.last(a2)!.question!
  assert.equal(pq.title, 'Which Prize card?', 'the Prize choice survives the reload')
  assert.deepEqual(pq.choices.map(c => c.port), ['n', 'n'])
  const before = room.game.data.seats[0].piles.hand.length
  a2.do({ do: 'answer', step: pq.step, port: 'n', value: 0 })
  assert.equal(room.game.data.seats[0].piles.Prizes.length, 0, 'both Prize cards were taken, one at a time')
  assert.equal(room.game.data.seats[0].piles.hand.length, before + 2, 'both Prize cards went into the hand')
  assert.equal(room.game.data.table.some(c => c.holder === 1 && c.zone === 'table' && room.game.data.prints[c.print].name === 'Big'), false, 'the Knocked Out Big stays out of play')
  assert.equal(new Viewer(room, null, a.key).got.findLast(m => m.t === 'asked')?.asked ?? null, null, 'no choice is left after the reloaded batch completes')
})
