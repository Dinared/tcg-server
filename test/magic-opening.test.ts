import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const question = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked?.question
const choose = (v: Viewer, port: string, value?: number, ids?: string[]) => {
  const q = question(v)
  assert.ok(q && q.choices.some(x => x.port === port && x.value === value), JSON.stringify(q))
  v.do({ do: 'answer', step: q.step, port, value, ids })
}
const bottom = (v: Viewer, n: number) => choose(v, 'bottom', undefined, v.hand().slice(0, n).map(c => c.id))

function duel(t: TestContext, format = 'Casual / Freeform', size = 20) {
  const g = table(t, 'magic', ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard'])
  const { room, all: [a, b], load } = g
  room.game.coin = () => true
  room.game.shuffle = () => {}
  load(a, Object.fromEntries(Array.from({ length: size }, (_, i) => ['Private' + i, 1])))
  load(b, { Forest: size })
  const start = { do: 'propose', what: 'new-game', format, guided: true } as const
  a.do(start)
  const warning = a.got.findLast(m => m.t === 'chooseFormat')
  if (warning) {
    assert.equal(warning.guided, true)
    a.do({ ...start, confirmation: warning.confirmation })
  }
  assert.equal(b.got.findLast(m => m.t === 'vote')?.guided, true)
  b.do({ do: 'agree', yes: true })
  return { ...g, a, b }
}

test('guided opening chooses before dealing, redraws together, privately bottoms in order and resumes exactly once', t => {
  const { a, b, room, again } = duel(t)
  assert.equal(a.hand().length, 0)
  assert.equal(b.hand().length, 0)
  assert.equal(question(b), null)
  choose(a, 'start', 1)
  assert.equal(a.hand().length, 7)
  assert.equal(b.hand().length, 7)
  const original = b.hand().map(c => c.id)
  choose(b, 'mulligan')
  assert.deepEqual(b.hand().map(c => c.id), original)
  choose(a, 'mulligan')
  assert.ok(b.hand().every(c => !original.includes(c.id)))
  assert.equal(question(b)?.least, 1)
  bottom(b, 1)
  bottom(a, 1)
  choose(b, 'keep')
  choose(a, 'mulligan')
  assert.equal(question(a)?.least, 2)
  assert.equal(question(b), null)
  assert.equal(b.hand().length, 6)
  assert.doesNotMatch(JSON.stringify(b.got), /Private\d/)
  const watch = new Viewer(room, 'Observer', null, true)
  assert.doesNotMatch(JSON.stringify(watch.got), /Private\d/)
  const ids = a.hand().map(c => c.id)
  const resumed = again(), ann = new Viewer(resumed, 'Ann', a.key)
  assert.deepEqual(question(ann), question(a))
  assert.deepEqual(ann.hand().map(c => c.id), ids)
  const names = [ann.hand()[4].front.name, ann.hand()[1].front.name]
  choose(ann, 'bottom', undefined, [ids[4], ids[1]])
  const d = resumed.game.data
  assert.deepEqual(d.seats[0].piles.Deck.slice(0, 2).map(c => d.prints[c.print].name), names)
  choose(ann, 'keep')
  assert.equal(resumed.game.openingActive, false)
  assert.equal(d.turn.seat, 1)
  assert.equal(ann.hand().length, 5)
  assert.equal(d.seats[1].piles.hand.length, 6)
  assert.equal(question(ann), undefined)
  ann.do({ do: 'turnto', by: 1 })
  assert.equal(ann.hand().length, 6)
})

test('guided setup rejects wrong seats, stale answers, invalid selections and shortcuts without mutation', t => {
  const { a, b, room, notices, load } = duel(t)
  const step = question(a)!.step
  const before = JSON.stringify(room.game.data)
  b.do({ do: 'answer', step, port: 'start', value: 0 })
  a.do({ do: 'answer', step, port: 'start', value: 6 })
  a.do({ do: 'draw', n: 1 })
  a.do({ do: 'turnto', by: 1 })
  a.do({ do: 'propose', what: 'shuffle-all' })
  load(b, { Island: 60 })
  assert.equal(JSON.stringify(room.game.data), before)
  assert.ok(notices(b).length >= 2)
  choose(a, 'start', 0)
  a.do({ do: 'answer', step, port: 'start', value: 0 })
  assert.equal(a.hand().length, 7)
  choose(a, 'mulligan')
  choose(b, 'keep')
  bottom(a, 1)
  choose(a, 'mulligan')
  const now = JSON.stringify(room.game.data)
  const id = a.hand()[0].id
  for (const ids of [[id], [id, id], [id, b.hand()[0].id]]) choose(a, 'bottom', undefined, ids)
  assert.equal(JSON.stringify(room.game.data), now)
  a.do({ do: 'byhand' })
  assert.equal(room.game.openingActive, false)
  assert.equal(a.hand().length, 7)
})

test('Brawl has one free mulligan and a duel skips the starter draw', t => {
  const { a, b, room } = duel(t, 'Brawl')
  choose(a, 'start', 0)
  choose(a, 'mulligan')
  choose(b, 'keep')
  assert.equal(question(a)?.title, 'Opening hand')
  assert.equal(a.hand().length, 7)
  choose(a, 'mulligan')
  bottom(a, 1)
  choose(a, 'keep')
  assert.equal(a.hand().length, 6)
  assert.equal(room.game.data.seats[0].stats[0], 25)
})

test('a player who mulligans to zero cannot redraw again', t => {
  const { a, b, room } = duel(t)
  choose(a, 'start', 0)
  for (let n = 1; n <= 7; n++) {
    choose(a, 'mulligan')
    if (n === 1) choose(b, 'keep')
    bottom(a, n)
  }
  assert.equal(a.hand().length, 0)
  assert.equal(room.game.data.turn.seat, 0)
  assert.equal(room.game.openingActive, false)
})

test('a short deck can still start manually after overriding warnings', t => {
  const { a, room } = duel(t, 'Standard', 6)
  assert.equal(room.game.info().format, 'Standard')
  assert.equal(room.game.openingActive, false)
  assert.equal(a.hand().length, 0)
})

test('three-player setup asks clockwise, gives a free redraw and lets the starter draw', t => {
  const { all, load, room } = table(t, 'magic', ['Untap', 'Upkeep', 'Draw', 'Main 1'], ['Ann', 'Bob', 'Cara'])
  for (const v of all) load(v, { Forest: 20 })
  all[0].do({ do: 'propose', what: 'new-game', format: 'Casual / Freeform', guided: true })
  for (const v of all.slice(1)) v.do({ do: 'agree', yes: true })
  choose(all.find(v => question(v))!, 'start', 0)
  choose(all[0], 'mulligan')
  const second = all.find(v => question(v))!
  assert.notEqual(second, all[0])
  choose(second, 'keep')
  const third = all.find(v => question(v))!
  assert.notEqual(third, second)
  assert.notEqual(third, all[0])
  choose(third, 'keep')
  assert.equal(question(all[0])?.title, 'Opening hand')
  choose(all[0], 'keep')
  assert.equal(all[0].hand().length, 8)
  assert.equal(second.hand().length, 7)
  assert.equal(third.hand().length, 7)
})
