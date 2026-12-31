import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { checkCourse } from '../shared/ours.ts'
import { ACTIVE, BENCH, NO_AUTO, plugins, table } from './course.ts'
import { Viewer } from './room.ts'

const start = (g: ReturnType<typeof table>) => { g.all[0].do({ do: 'propose', what: 'new-game' }); for (const v of g.all.slice(1)) v.do({ do: 'agree', yes: true }) }
test('Pokémon: a whole setup, however often somebody has to draw again', t => {
  let redrawn = 0
  for (let i = 0; i < 25; i++) {
    const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup']), { room, all, last, answer, load } = g, { data } = room.game; load(all[0], { Basic: 3, Card: 37 }); load(all[1], { Basic: 20, Card: 20 })
    const winner = all[data.setup!.winner], other = all.find(v => v !== winner)!; assert.match(last(winner)!.question!.text, /coin/); assert.equal(winner.hand().length, 0, 'chooses before seeing any card'); assert.equal(other.hand().length, 7)
    answer(winner, 1); let extra = 0
    for (let n = 0; data.setup; n++) {
      assert.ok(n < 300, 'comes to an end')
      for (const v of all) {
        const q = last(v)?.question; if (!q) continue
        if (q.title === 'No Basic Pokémon') { assert.ok(!v.hand().some(c => c.front.name === 'Basic')); assert.equal(v.hand().length, 7) }
        if (q.title === 'Put down your Pokémon') { assert.ok(v.hand().some(c => c.front.name === 'Basic')); g.put(v, 'Basic', ...ACTIVE) }
        if (q.title === 'Extra cards') { extra = q.choices[0].value!; assert.equal(extra, data.setup.seats[1 - v.seat!].redrawn - data.setup.seats[v.seat!].redrawn) }
        answer(v)
      }
    }
    redrawn += extra; const begins = data.turn.seat!; assert.equal(begins, other.seat); assert.equal(data.turn.phase, 1)
    for (const v of all) { assert.equal(last(v), null); assert.equal(v.pile('Prizes'), 6); assert.equal(room.game.cards().filter(c => c.owner === v.seat).length, 40) }
    assert.ok(data.table.length === 2 && data.table.every(c => c.up)); assert.deepEqual(all.map(v => v.hand().length).reduce((a, b) => a + b), 13 + extra)
  }
  assert.ok(redrawn > 0, 'with 3 Basic Pokémon in 40 cards some hands have none')
})
/** Both have a hand with a Basic Pokémon and the first question is answered. */
function dealt(t: TestContext) { const g = table(t, 'pokemon', ['Draw', 'Play']); for (const v of g.all) g.load(v, { Basic: 40 }); g.answer(g.all[g.room.game.data.setup!.winner]); return g }
test('Pokémon: only Basic Pokémon can be put down, and one has to be Active', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play'], ['Ann']), { all: [a], room, answer, notices, put, last } = g; g.load(a, { Basic: 34, Card: 6 }); start(g); const { data } = room.game
  // One player needs no coin flip.
  if (last(a)!.question!.title === 'No Basic Pokémon') answer(a)
  answer(a); assert.match(notices(a).at(-1)!, /Active place first/); put(a, 'Basic', ...BENCH); answer(a); assert.match(notices(a).at(-1)!, /Active place first/)
  data.table[0].print = data.prints.findIndex(p => p.name === 'Card'); put(a, 'Basic', ...ACTIVE); answer(a); assert.match(notices(a).at(-1)!, /Only Basic/); assert.ok(data.setup); assert.equal(a.pile('Prizes'), 0)
  data.table[0].print = data.prints.findIndex(p => p.name === 'Basic'); a.do({ do: 'transfer', from: 'Deck', to: 'Prizes', pick: 'top', at: 'top', up: false, n: 2 }); answer(a); assert.equal(data.setup, undefined); assert.equal(a.pile('Prizes'), 6, 'those laid out before count')
})
test('Pokémon: extra cards for hands of the others, fewer or none if one likes', t => {
  const g = dealt(t), { all: [a, b], room, last, answer, put } = g, { data } = room.game; data.setup!.seats[1].redrawn = 2; for (const v of [a, b]) { put(v, 'Basic', ...ACTIVE); answer(v) }
  assert.equal(last(b)!.question, null); assert.deepEqual(last(b)!.waiting, ['Ann']); assert.deepEqual(last(a)!.question!.choices.map(c => c.label), ['Draw 2', 'Draw 1', 'None'])
  const q = last(a)!.question!; a.do({ do: 'answer', step: q.step, port: 'draw', value: 5 }); assert.equal(a.hand().length, 6, 'not more than there are')
  answer(a, 1); assert.equal(a.hand().length, 7); a.do({ do: 'answer', step: q.step, port: 'draw', value: 2 }); assert.equal(a.hand().length, 7, 'a second click is about a question that is over')
  put(a, 'Basic', ...BENCH); answer(a); assert.equal(data.setup, undefined); assert.equal(data.table.length, 3)
})
test('Pokémon: the questions are still there after the server starts again', t => {
  const g = dealt(t), { all: [a, b], put, answer } = g; put(a, 'Basic', ...ACTIVE); answer(a); const room = g.again(), c = new Viewer(room, null, a.key), d = new Viewer(room, null, b.key)
  assert.deepEqual([g.last(c)!.question, g.last(c)!.waiting], [null, ['Bob']]); assert.equal(g.last(d)!.question!.title, 'Put down your Pokémon'); put(d, 'Basic', ...ACTIVE); answer(d); assert.equal(room.game.data.setup, undefined); assert.notEqual(room.game.data.turn.seat, null)
})
test('Pokémon: nobody else learns what a player is asked', t => {
  const g = dealt(t), { all: [a, b], room, last } = g, w = new Viewer(room, null, null, true), { data } = room.game
  // A hand without a Basic Pokémon.
  data.setup!.seats[1].at = 'again'; b.got = []; b.do({ do: 'draw', n: 1 }); assert.equal(last(b)!.question!.title, 'No Basic Pokémon')
  for (const v of [a, w]) { assert.deepEqual(last(v)!.waiting.includes('Bob'), true); assert.ok(!JSON.stringify(v.got.filter(m => m.t === 'asked')).includes('No Basic')) }
  assert.equal(last(w)!.question, null)
})
test('Pokémon: anybody can end the questions, and so does what makes them pointless', t => {
  for (const end of [(v: Viewer) => v.do({ do: 'byhand' }), (v: Viewer) => v.do({ do: 'restart' }), (v: Viewer) => v.do({ do: 'leave' }), (v: Viewer) => v.do({ do: 'out', on: true })]) {
    const g = dealt(t), { all: [a, b], room, last, notices } = g; a.do({ do: 'turnto', by: 1 }); a.do({ do: 'phase', by: 1 }); assert.deepEqual(notices(a), ['The game is still being set up', 'The game is still being set up'])
    end(b); assert.equal(room.game.data.setup, undefined); assert.equal(last(a), null); assert.equal(a.hand().length, 7); a.do({ do: 'turnto', by: 1 }); assert.equal(room.game.data.turn.seat, 0)
  }
})
test('Pokémon: a deck without a Basic Pokémon is set up by hand', t => {
  const g = table(t, 'pokemon'), { all: [a, b], room, load, lines } = g; load(a, { Basic: 40 }); load(b, { Card: 40 }); assert.equal(room.game.data.setup, undefined); assert.ok(lines(a).some(l => l.includes('Set up by hand this time: the deck of Bob is too small or has no Basic Pokémon'))); assert.equal(a.hand().length, 0)
})
test('Pokémon: a new game begins by itself once every player has loaded a deck', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play']), { all: [a, b], room, load, lines } = g, { data } = room.game
  load(a, { Basic: 40 }); assert.equal(data.setup, undefined); assert.ok(!lines(a).some(l => l.includes('A new game begins')))
  load(b, { Basic: 40 }); assert.ok(data.setup, 'the second deck starts the game')
  const said = lines(a); assert.ok(said.some(l => l.includes('A new game begins')))
  assert.ok(said.findIndex(l => l.includes('Bob loads a deck of 40 cards')) < said.findIndex(l => l.includes('A new game begins')), 'the deck is loaded before the game begins')
})
test('Pokémon: loading a deck when all have one begins a new game again, or sets up by hand', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play']), { all, room, load, answer, put, lines } = g, { data } = room.game
  const [a, b] = all
  load(a, { Basic: 40 }); load(b, { Basic: 40 }); const before = data.setup; assert.ok(before)
  const winner = all[data.setup!.winner]; answer(winner); put(winner, 'Basic', ...ACTIVE); assert.equal(data.table.length, 1)
  load(a, { Basic: 40 }); assert.equal(data.table.length, 0, 'the cards are put back'); assert.ok(data.setup); assert.notEqual(data.setup, before, 'the setup begins again')
  lines(a)
  load(b, { Card: 40 }); assert.equal(data.setup, undefined); assert.equal(data.table.length, 0); assert.ok(lines(a).some(l => l.includes('Set up by hand this time: the deck of Bob is too small or has no Basic Pokémon')))
})
test('Pokémon: a plugin without the flag does not begin a game by itself', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play'], undefined, NO_AUTO), { all: [a, b], room, load, lines } = g
  load(a, { Basic: 40 }); load(b, { Basic: 40 }); assert.equal(room.game.data.setup, undefined); assert.ok(!lines(a).some(l => l.includes('A new game begins')))
})
test('Pokémon: a deck loaded while a vote is open starts the new game and clears the vote', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play']), { all: [a, b], load } = g
  load(a, { Basic: 40 }); load(b, { Basic: 40 }); b.got = []
  a.do({ do: 'propose', what: 'clear-table' }); assert.ok(b.got.some(m => m.t === 'vote' && m.what === 'clear-table' && m.ask))
  load(b, { Basic: 40 }); const vote = b.got.findLast(m => m.t === 'vote'); assert.ok(vote?.t === 'vote' && vote.what === null && !vote.ask)
})
test('setup in a plugin is checked', () => {
  const o = plugins.get('pokemon')!; assert.throws(() => checkCourse({ ...o, setup: { ...o.setup!, prizes: { zone: 'Moon', n: 6 } } }), /one of the zones/); assert.throws(() => checkCourse({ ...o, setup: { ...o.setup!, active: 'moon' } }), /no slot "moon"/)
})
