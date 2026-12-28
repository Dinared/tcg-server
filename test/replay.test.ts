import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { apply, begin, boardAfter, GATHER, lengthOf, type Match, movesBy, period, ServerClock, SHUFFLE, showing } from '../shared/replay.ts'
import { convert, type Episode, write } from '../tools/episodes.ts'
import { setup, Viewer } from './room.ts'

const DIR = new URL('../shared/matches/', import.meta.url), files = readdirSync(DIR).sort(), real = files.map(f => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as Match)
/** Made up for these tests. It is not a match anybody played. */
const made = (id: string, end: number): Match => ({
  id, game: 'pokemon', source: 'made up', license: 'none', guessed: 'everything', names: [['A', 'pokemon'], ['B', 'energy']], decks: [[0, 1, 0], [0, 1]],
  moves: [{ at: 1, seat: 0, action: 'draw', card: 2 }, { at: 2, seat: 0, action: 'play', card: 2, target: 'active' }, { at: 3, seat: 0, action: 'attach', card: 1, target: 2 }, { at: 4, seat: 0, action: 'evolve', card: 0, target: 2 }, { at: end, seat: 0, action: 'win' }],
})

test('a board follows the moves', () => {
  const m = made('a', 9), at = (n: number) => { const b = boardAfter(m, n), { deck, hand, active } = b.piles[0]; return { deck, hand, active, on: [...b.on] } }
  assert.deepEqual(at(0), { deck: [0, 1, 2], hand: [], active: [], on: [] }); assert.deepEqual(at(1), { deck: [0, 1], hand: [2], active: [], on: [] })
  assert.deepEqual(at(3), { deck: [0], hand: [], active: [2], on: [[1, 2]] })
  assert.deepEqual(at(4), { deck: [], hand: [], active: [0], on: [[1, 0], [2, 0]] }, 'what was attached goes along, and the old card lies under the new one')
  assert.deepEqual([0, 1, 1.5, 3, 99].map(t => movesBy(m.moves, t)), [0, 1, 1, 3, 5])
})
test('switching swaps two cards where they lie', () => {
  const b = begin({ decks: [[0, 0, 0], []] }); b.piles[0].active.push(...b.piles[0].deck.splice(0, 1)); b.piles[0].bench.push(...b.piles[0].deck.splice(0, 2))
  apply(b, { at: 0, seat: 0, action: 'switch', card: 0, target: 2 }); assert.deepEqual([b.piles[0].active, b.piles[0].bench], [[2], [1, 0]])
})

test('matches follow each other with a pause to gather and shuffle, and then begin again', () => {
  const list = [made('a', 100), made('b', 50)], first = lengthOf(list[0]), all = period(list), at = (s: number, table = 0) => showing(list, table, 2, s * 1000)
  assert.equal(all, first + lengthOf(list[1]) + 2 * (GATHER + SHUFFLE))
  assert.deepEqual(at(0), { match: 0, phase: 'play', t: 0 }); assert.deepEqual(at(first + 1), { match: 0, phase: 'gather', t: 1 }); assert.deepEqual(at(first + GATHER + 1), { match: 0, phase: 'shuffle', t: 1 })
  assert.deepEqual(at(first + GATHER + SHUFFLE + 5), { match: 1, phase: 'play', t: 5 }); assert.deepEqual(at(all + 3), at(3))
  assert.deepEqual(at(0, 1), at(all / 2), 'the tables are at different places in the list'); assert.equal(showing([], 0, 2, 0), null)
})
test('the time comes from the server, whatever the clock here says and however late somebody comes', () => {
  let ticks = 500; const early = new ServerClock(() => ticks); assert.equal(early.now, null)
  early.hear(1_800_000_000_000); ticks += 90_000; const late = new ServerClock(() => ticks - 77); late.hear(1_800_000_090_000)
  assert.equal(early.now, 1_800_000_090_000); assert.equal(late.now, early.now)
  // Changing the clock of the computer changes nothing.
  const now = Date.now; try { Date.now = () => 0; ticks += 10; assert.equal(early.now, 1_800_000_090_010) } finally { Date.now = now }
})

test('every match says where it is from, and can be played from the first move to the last', () => {
  assert.ok(real.length >= 10); assert.ok(files.reduce((n, f) => n + statSync(new URL(f, DIR)).size, 0) < 300_000, 'they are sent to every player')
  for (const m of real) {
    assert.match(m.source, /https:\/\//, m.id); assert.equal(m.license, 'CC0-1.0', m.id); assert.ok(m.guessed, m.id)
    const cards = m.decks.flat().length, b = begin(m); assert.deepEqual(m.decks.map(d => d.length), [60, 60], m.id); assert.ok(m.decks.flat().every(k => m.names[k]))
    let last = 0
    for (const v of m.moves) {
      const what = `${m.id} at ${v.at}`; assert.ok(v.at - last >= 0.49, `${what}: hands need time`); last = v.at
      for (const c of [v.card, v.target]) if (typeof c === 'number') assert.ok(c >= 0 && c < cards, what)
      if (v.action === 'attack') assert.ok(b.piles[v.seat].active.includes(v.card!), `${what}: only the active card attacks`)
      if (v.action === 'draw') assert.ok(b.piles[v.seat].deck.includes(v.card!), `${what}: cards are drawn from the deck`)
      apply(b, v)
      const all = [...b.piles.flatMap(p => Object.values(p).flat()), ...b.on.keys()]; assert.equal(all.length, cards, what); assert.equal(new Set(all).size, cards, `${what}: each card is in one place`)
      assert.ok(b.piles.every(p => p.active.length <= 1 && p.prizes.length <= 6), what)
    }
    assert.equal(m.moves.at(-1)!.action, 'win', m.id)
  }
  const hours = period(real) / 3600; assert.ok(hours > 2 && hours < 6, `${hours} hours until they repeat`)
})

test('everybody who comes to a table is told the time of the server, those who only watch too', t => {
  const room = setup(t).rooms.create('test'), before = Date.now()
  for (const v of [new Viewer(room, 'Ann'), new Viewer(room, null)]) { const w = v.got.find(m => m.t === 'welcome'); assert.ok(w?.t === 'welcome' && w.now >= before && w.now <= Date.now()) }
})

// ---- The converter, with a tiny episode made up for this test in the shape Kaggle uses.
const card = (serial: number, id: number, name: string) => ({ serial, id, name }), mon = (serial: number, more = {}) => ({ ...card(serial, 119, 'Dreepy'), energyCards: [], tools: [], preEvolution: [], ...more })
const side = (more: object) => ({ active: [], bench: [], deck: [], hand: [], discard: [], prize: [], ...more })
const fire = card(2, 2, 'Basic {R} Energy'), ball = card(3, 1121, 'Ultra Ball'), frame = (p: object, logs: object[]) => ({ current: { players: [side(p), side({ deck: [card(9, 119, 'Dreepy')] })], stadium: [] }, logs, select: { option: [1, 2, 3] } })
const episode = (...frames: object[]) => ({ info: { EpisodeId: 7 }, steps: [[{ visualize: [frame({ deck: [mon(1), fire, ball] }, []), ...frames] }]] }) as unknown as Episode
const drawn = [3, 2, 1].map(serial => ({ type: 'Draw', playerIndex: 0, serial }))

test('an episode becomes moves, and what its log leaves out comes from its boards', () => {
  const { match, fixes } = convert(episode(frame({ hand: [mon(1), fire, ball] }, drawn),
    frame({ active: [mon(1, { energyCards: [fire] })] }, [{ type: 'MoveCard', playerIndex: 0, serial: 1, fromArea: 2, toArea: 4 }, { type: 'Attach', playerIndex: 0, serial: 2, serialTarget: 1 }, { type: 'Play', playerIndex: 0, serial: 3 }]),
    frame({ active: [mon(1, { energyCards: [fire] })], discard: [ball] }, []), frame({ active: [mon(1, { energyCards: [fire] })], discard: [ball] }, [{ type: 'Attack', playerIndex: 0, serial: 1 }, { type: 'Result', result: 0 }])))
  assert.equal(fixes, 0); assert.deepEqual(match.names, [['Dreepy', 'pokemon'], ['Basic {R} Energy', 'energy'], ['Ultra Ball', 'trainer']]); assert.deepEqual(match.decks, [[0, 1, 2], [0]])
  assert.deepEqual(match.moves.map(({ at: _, ...m }) => m), [
    ...[2, 1, 0].map(c => ({ seat: 0, action: 'draw', card: c })), { seat: 0, action: 'play', card: 0, target: 'active' }, { seat: 0, action: 'attach', card: 1, target: 0 },
    { seat: 0, action: 'play', card: 2, target: 'aside' }, { seat: 0, action: 'discard', card: 2 }, { seat: 0, action: 'attack', card: 0 }, { seat: 0, action: 'win' },
  ])
  assert.deepEqual(JSON.parse(write(match)), match)
})
test('a board that the log does not lead to is counted, and followed', () => {
  const e = episode(frame({ hand: [mon(1), fire], discard: [ball] }, drawn)), { match, fixes } = convert(e)
  assert.equal(fixes, 1); assert.deepEqual(boardAfter(match, 99).piles[0].discard, [2]); assert.deepEqual(convert(e), { match, fixes }, 'the guessed times are the same each time')
  assert.throws(() => convert({ info: { EpisodeId: 1 }, steps: [] }), /No moves/)
})
