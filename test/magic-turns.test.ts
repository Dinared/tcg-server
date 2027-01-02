import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Game } from '../server/game.ts'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const phases = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard']
const question = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked?.question
function answer(v: Viewer, port: string, ids?: string[]) {
  const q = question(v)
  assert.equal(q?.choices[0].port, port)
  v.do({ do: 'answer', port, step: q!.step, ids })
}

function duel(t: TestContext, size = 20) {
  const g = table(t, 'magic', phases)
  const { all: [a, b], load, room } = g
  room.game.coin = () => true
  load(a, { Plains: size })
  load(b, { Forest: size })
  a.do({ do: 'propose', what: 'new-game', format: 'Casual / Freeform', guided: 'turns' })
  assert.equal(b.got.findLast(m => m.t === 'vote')?.guided, 'turns')
  b.do({ do: 'agree', yes: true })
  a.do({ do: 'answer', port: 'start', step: question(a)!.step, value: 0 })
  answer(a, 'keep')
  answer(b, 'keep')
  return { ...g, a, b, game: room.game }
}

const windows = ['Upkeep', 'Draw', 'Precombat main', 'Beginning of combat', 'Declare attackers', 'End of combat', 'Postcombat main', 'End step']
test('guided duel runs 14 then 16 passes, survives every prompt and discards before the next turn', t => {
  const { game, a, b, again } = duel(t)
  const observer = new Viewer(a.room, 'Watcher', null, true)
  let previous = 0
  function check(v: Viewer) {
    const q = question(v)!
    assert.ok(q.step > previous)
    previous = q.step
    assert.equal(question(observer), null)
    const restored = new Game(game.rules, JSON.parse(JSON.stringify(game.data)))
    assert.deepEqual(restored.info(), game.info())
    for (const seat of [0, 1, null]) assert.deepEqual(restored.asked(seat), game.asked(seat))
    assert.equal(JSON.stringify(restored.data), JSON.stringify(game.data))
  }
  for (const [active, other] of [[a, b], [b, a]]) {
    const n = active === a ? 1 : 2
    let passes = 0
    for (const label of windows) {
      if (label === 'Draw' && n === 1) continue
      assert.equal(game.data.turn.n, n)
      assert.equal(game.data.turn.seat, active.seat)
      assert.equal(game.info().guide?.label, label)
      if (label === 'Upkeep') assert.equal(active.hand().length, 7)
      if (label === 'Draw') assert.equal(active.hand().length, 8)
      if (label === 'Declare attackers') {
        assert.equal(game.info().guide?.priority, undefined)
        check(active)
        answer(active, 'none')
      }
      for (const v of [active, other]) {
        assert.equal(game.info().guide?.priority, v.seat)
        assert.equal(game.info().guide?.passes, v === active ? 0 : 1)
        assert.equal(question(v)?.title, label)
        assert.equal(question(v === active ? other : active), null)
        check(v)
        answer(v, 'pass')
        passes++
      }
    }
    assert.equal(passes, n === 1 ? 14 : 16)
  }
  assert.equal(game.info().guide?.label, 'Cleanup')
  assert.equal(question(b)?.least, 1)
  assert.equal(question(a), null)
  check(b)
  const before = JSON.stringify(game.data)
  answer(b, 'discard', [a.hand()[0].id])
  assert.equal(JSON.stringify(game.data), before)
  answer(b, 'discard', [b.hand()[0].id])
  assert.equal(game.data.seats[1].piles.Discard.length, 1)
  assert.equal(b.hand().length, 7)
  assert.equal(game.data.turn.n, 3)
  answer(a, 'pass')
  answer(b, 'pass')
  assert.equal(a.hand().length, 8)
  const resumed = again(), ann = new Viewer(resumed, 'Ann', a.key)
  assert.equal(question(ann)?.title, 'Draw')
  assert.equal(ann.hand().length, 8)
})

test('only the priority holder may pass and leaving guidance preserves the current turn', t => {
  const { game, a, b, load } = duel(t)
  const pass = { do: 'answer', step: question(a)!.step, port: 'pass' } as const
  const before = JSON.stringify(game.data)
  b.do(pass)
  a.do({ ...pass, ids: [a.hand()[0].id] })
  a.do({ do: 'phase', by: 1 })
  a.do({ do: 'turnto', by: 1 })
  a.do({ do: 'draw', n: 1 })
  load(b, { Forest: 10 })
  b.do({ do: 'propose', what: 'shuffle-all' })
  assert.equal(JSON.stringify(game.data), before)
  a.do(pass)
  b.do(pass)
  assert.equal(game.info().guide?.priority, 1)
  answer(b, 'pass')
  assert.equal(game.info().guide?.label, 'Precombat main')
  a.do({ do: 'byhand' })
  assert.equal(game.info().guide, undefined)
  assert.equal(game.data.turn.phase, 3)
  a.do({ do: 'draw', n: 1 })
  assert.equal(a.hand().length, 8)
})

test('a failed draw ends the duel before draw priority and the result survives reload', t => {
  const { a, b, game, again } = duel(t, 7)
  assert.equal(game.info().guide?.winner, undefined)
  for (let i = 0; i < 7; i++) {
    if (question(a)?.choices[0].port === 'none') answer(a, 'none')
    answer(a, 'pass')
    answer(b, 'pass')
  }
  answer(b, 'pass')
  answer(a, 'pass')
  assert.equal(game.info().guide?.winner, 0)
  assert.deepEqual(game.info().out, [1])
  assert.equal(question(a), undefined)
  assert.equal(question(b), undefined)
  assert.equal(again().game.info().guide?.winner, 0)
})

test('a player can concede while the other has priority', t => {
  const { game, b } = duel(t)
  b.do({ do: 'out', on: true })
  assert.equal(game.info().guide?.winner, 0)
  assert.equal(game.info().guide?.priority, undefined)
})

test('turn practice is a duel option and survives the deck warning round trip', t => {
  const { all: [a, b], load, room } = table(t, 'magic', phases)
  load(a, { Plains: 20 })
  load(b, { Swamp: 20 })
  a.do({ do: 'propose', what: 'new-game' })
  assert.equal(a.got.findLast(m => m.t === 'chooseFormat')?.offerTurns, true)
  const request = { do: 'propose', what: 'new-game', format: 'Standard', guided: 'turns' } as const
  a.do(request)
  const warning = a.got.findLast(m => m.t === 'chooseFormat')
  assert.equal(warning?.guided, 'turns')
  assert.ok(warning?.confirmation)
  a.do({ ...request, confirmation: warning.confirmation })
  assert.equal(b.got.findLast(m => m.t === 'vote')?.guided, 'turns')
  b.do({ do: 'agree', yes: true })
  const chooser = question(a) ? a : b
  chooser.do({ do: 'answer', step: question(chooser)!.step, port: 'start', value: 1 })
  answer(b, 'keep')
  answer(a, 'keep')
  assert.equal(room.game.info().guide?.priority, 1)
  assert.equal(room.game.data.turn.seat, 1)
})

test('multiplayer still supports guided setup but cannot submit a duel turn request', t => {
  const { all: [a], notices, room } = table(t, 'magic', phases, ['Ann', 'Bob', 'Cara'])
  a.do({ do: 'propose', what: 'new-game' })
  assert.equal(a.got.findLast(m => m.t === 'chooseFormat')?.offerTurns, false)
  a.do({ do: 'propose', what: 'new-game', format: 'Standard', guided: 'turns' })
  assert.match(notices(a).at(-1)!, /two players/)
  assert.equal(room.game.guidanceActive, false)
})

test('drawing the last card is safe, but a failed draw and opponent life loss together are a draw', t => {
  for (const size of [8, 7]) {
    const { a, b, game } = duel(t, size)
    for (let i = 0; i < 7; i++) {
      if (question(a)?.choices[0].port === 'none') answer(a, 'none')
      answer(a, 'pass')
      answer(b, 'pass')
    }
    answer(b, 'pass')
    if (size === 7) game.data.seats[0].stats[0] = 0
    answer(a, 'pass')
    assert.equal(game.info().guide?.label, 'Draw')
    assert.equal(game.info().guide?.winner, size === 7 ? null : undefined)
    assert.equal(game.info().guide?.priority, size === 7 ? undefined : 1)
    assert.equal(b.hand().length, size)
  }
})
