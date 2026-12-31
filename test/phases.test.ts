import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkCourse, type Ours, type PhaseRule } from '../shared/ours.ts'
import { ACTIVE, NO_AUTO, plugins, table } from './course.ts'

test('Pokémon: a turn draws by itself, waits for the player, and Checkup leads into the next turn', t => {
  const { room, all: [a, b], load, lines } = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO), { data } = room.game, at = () => [data.turn.n, data.turn.seat, room.game.rules.phases[data.turn.phase], a.hand().length, b.hand().length]
  load(a, { Card: 20 }); load(b, { Card: 20 }); lines(a); a.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [1, 0, 'Play', 1, 0]); assert.deepEqual(lines(a), ['Ann : turn 1 for Ann', 'Ann draws a card', 'Ann : Play'])
  a.do({ do: 'phase', by: 1 }); assert.deepEqual(at(), [1, 0, 'Attack', 1, 0]); lines(a); a.do({ do: 'phase', by: 1 }); assert.deepEqual(at(), [2, 1, 'Play', 1, 1])
  assert.deepEqual(lines(a), ['Ann : turn 2 for Bob', 'Bob draws a card', 'Bob : Play'], 'the card is drawn by whose turn it is')
  b.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [3, 0, 'Play', 2, 1])
  // To put something right: nothing happens by itself.
  a.do({ do: 'turnto', by: -1 }); assert.deepEqual(at(), [2, 1, 'Draw', 2, 1]); a.do({ do: 'phase', n: 3 }); a.do({ do: 'phase', by: -1 }); a.do({ do: 'turnto', n: 7 }); assert.deepEqual(at(), [7, 1, 'Draw', 2, 1])
})
test('Pokémon: Checkup adds damage once and flips the coins for Burned and Asleep', t => {
  const { room, all: [a, b], load, lines, put } = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO), { data } = room.game; let coins: boolean[] = []; room.game.coin = () => { assert.ok(coins.length, 'a coin too many'); return coins.shift()! }
  load(a, { Basic: 20 }); load(b, { Basic: 20 }); a.do({ do: 'turnto', by: 1 }); put(a, 'Basic', ...ACTIVE, true); const [card] = data.table, now = () => [data.turn.seat, card.counters.white ?? 0, card.counters.red ?? 0, card.turn], end = (...with_: boolean[]) => { coins = with_; a.do({ do: 'turnto', by: 1 }); assert.deepEqual(coins, []) }
  a.do({ do: 'counter', ids: [card.id], color: 'red', set: 1 }); lines(b); a.got = []; end(false); assert.deepEqual(now(), [1, 2, 1, 0], 'tails: still Burned')
  const roll = a.got.find(m => m.t === 'roll')!; assert.ok(roll.t === 'roll' && roll.seat === 0 && roll.text === 'flips a coin for Basic, which is Burned: tails' && roll.result.dice[0].label === 'tails'); assert.ok(lines(b).includes('Ann : Basic is still Burned'))
  a.do({ do: 'turn', ids: [card.id], turn: 3 }); end(true, false); assert.deepEqual(now(), [0, 4, 0, 3], 'the damage comes before the coin'); end(true); assert.deepEqual(now(), [1, 4, 0, 0])
  // Paralyzed ends after a turn of its own player, without a coin.
  a.do({ do: 'turn', ids: [card.id], turn: 1 }); end(); assert.deepEqual(now(), [0, 4, 0, 1]); end(); assert.deepEqual(now(), [1, 4, 0, 0]); a.do({ do: 'turn', ids: [card.id], turn: 2 }); end(); end(); assert.equal(card.turn, 2, 'Confused stays')
})
test('an empty deck loses the game', t => {
  const { room, all: [a, b], load, lines } = table(t, 'pokemon', ['Draw', 'Play']); load(a, { Card: 1 }); load(b, { Card: 1 })
  a.do({ do: 'turnto', by: 1 }); a.do({ do: 'turnto', by: 1 }); lines(a); a.do({ do: 'turnto', by: 1 })
  assert.deepEqual(lines(a), ['Ann : turn 3 for Ann', 'Ann has no cards left to draw, so Bob wins']); assert.equal(room.game.data.turn.phase, 0); assert.equal(room.game.info().music?.winner, 1)
})
test('Magic: untaps, waits only for cards that may do something, and whoever begins a game of two does not draw', t => {
  const PHASES = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard'], { room, all: [a, b], load, lines, put } = table(t, 'magic', PHASES), { data } = room.game, at = () => [data.turn.seat, PHASES[data.turn.phase]]
  load(a, { Arena: 1, Mine: 1, Howl: 1, Blink: 1, Card: 3 }); load(b, { Card: 20 }); a.do({ do: 'draw', n: 7 }); a.do({ do: 'turnto', by: 1 }); assert.deepEqual([...at(), a.hand().length], [0, 'Main 1', 7], 'no card in the first turn')
  put(a, 'Blink', 0, 0, true); a.do({ do: 'turn', ids: [data.table[0].id], turn: 1 }); a.do({ do: 'turnto', by: 1 }); assert.deepEqual([...at(), b.hand().length], [1, 'Main 1', 1], 'a card that only names the next end step does not stop anybody')
  put(a, 'Arena', 0.8, 0, true); load(a, { Card: 9 }); assert.equal(data.table.length, 0); load(a, { Arena: 1, Mine: 1, Howl: 1, Card: 9, Spare: 9 }); a.do({ do: 'draw', n: 21 }); a.do({ do: 'pile', ids: a.hand().filter(c => c.front.name === 'Spare').map(c => c.id), zone: 'Deck', at: 'top' }); put(a, 'Arena', 0, 0, true)
  a.do({ do: 'turn', ids: [data.table[0].id], turn: 1 }); lines(a); b.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [0, 'Upkeep']); assert.equal(data.table[0].turn, 0)
  assert.deepEqual(lines(a), ['Bob : turn 3 for Ann', 'Ann untaps everything', 'Ann : Upkeep waits because of Arena: it may do something now'])
  a.do({ do: 'phase', by: 1 }); assert.deepEqual(at(), [0, 'Main 1']); a.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [0, 'Discard'], 'more than seven cards'); a.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [1, 'Main 1'], 'Arena is only about its own player')
  put(a, 'Howl', 1, 0, true); a.do({ do: 'turnto', by: 1 }); a.do({ do: 'phase', by: 1 }); a.do({ do: 'turnto', by: 1 }); a.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [1, 'Upkeep'], 'Howl is about the others')
  // A card that lies face down tells nothing by making the game wait.
  a.do({ do: 'flip', ids: data.table.map(c => c.id) }); b.do({ do: 'turnto', by: 1 }); assert.deepEqual(at(), [0, 'Main 1'])
})
test('a turn never runs into the next one, however the phases are set up', t => {
  const on: PhaseRule = { goesOn: true }, { room, all: [a] } = table(t, 'pokemon', ['One', 'Two'], ['Ann'], { phases: { One: on, Two: on } })
  a.do({ do: 'turnto', by: 1 }); assert.deepEqual([room.game.data.turn.n, room.game.data.turn.phase], [1, 1]); a.do({ do: 'phase', by: 1 }); assert.deepEqual([room.game.data.turn.n, room.game.data.turn.phase], [2, 1])
})
test('phases in a plugin are checked', () => {
  const o = plugins.get('pokemon')!, bad = (more: Partial<Ours>, why: RegExp) => assert.throws(() => checkCourse({ ...o, ...more }), why); checkCourse(o); checkCourse(plugins.get('magic')!)
  bad({ phases: { A: { draw: 0 } } }, /whole number/); bad({ phases: { A: { waits: [{ why: 'x' }] } } }, /either "hand" or "cards"/); bad({ phases: { A: { waits: [{ why: 'x', cards: { whose: 'all', slot: 'moon' } }] } } }, /no slot "moon"/)
  bad({ phases: { A: { waits: [{ why: 'x', cards: { whose: 'all', counter: 'pink' } }] } } }, /counter "pink"/); bad({ phases: { A: { recovers: [{ why: 'x', cards: { whose: 'all', slot: 'active' } }] } } }, /either a counter or how/)
})
