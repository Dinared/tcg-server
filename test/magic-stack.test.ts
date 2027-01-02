import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const phases = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard']
const creature = { Type: 'Creature - Cat', Cost: '{W}', Power: '2', Toughness: '1' }
const cards = {
  Plains: { Type: 'Basic Land - Plains' }, Island: { Type: 'Basic Land - Island' },
  Cat: creature, Bear: { ...creature, Cost: '{1}{W}' }, Blue: { ...creature, Cost: '{U}' },
  Effect: { ...creature, Text: 'Flying' }, Variable: { ...creature, Cost: '{X}' },
  Reply: { Type: 'Instant', Cost: '{0}' }, Other: { Type: 'Instant', Cost: '{0}' },
}
const q = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked?.question
const choice = (v: Viewer, port: string, label = '') => q(v)?.choices.find(c => c.port === port && c.label.includes(label))
function act(v: Viewer, port: string, label = '') {
  const x = choice(v, port, label)
  assert.ok(x, `${port} ${label} missing in ${JSON.stringify(q(v))}`)
  v.do({ do: 'answer', step: q(v)!.step, port, value: x.value })
}
function pair(a: Viewer, b: Viewer) { act(a, 'pass'); act(b, 'pass') }

function duel(t: TestContext, first: Record<string, number> = { Plains: 2, Cat: 1, Reply: 1, Effect: 1, Blue: 1, Variable: 1 }) {
  const g = table(t, 'magic', phases, ['Ann', 'Bob'], {}, cards)
  const { all: [a, b], room, load } = g
  room.game.coin = () => true
  room.game.shuffle = () => {}
  load(a, { ...first, Filler: 16 })
  load(b, { Other: 1, Island: 20 })
  a.do({ do: 'propose', what: 'new-game', format: 'Casual / Freeform', guided: 'turns' })
  b.do({ do: 'agree', yes: true })
  act(a, 'start', 'I play')
  act(a, 'keep')
  act(b, 'keep')
  assert.equal(choice(a, 'land'), undefined)
  pair(a, b)
  return { ...g, a, b, game: room.game }
}

test('a land bypasses the stack, mana is immediate, and responding resolves one spell at a time across reload', t => {
  const { a, b, game, again } = duel(t)
  const total = game.cards().length
  const hidden = a.hand().find(c => c.front.name === 'Cat')!.id
  assert.equal(choice(a, 'cast', 'Cat'), undefined)
  act(a, 'land')
  assert.equal(game.data.table.length, 1)
  assert.deepEqual(game.info().guide!.stack, [])
  assert.equal(choice(a, 'land'), undefined)
  act(a, 'tap')
  assert.equal(game.data.table[0].turn, 1)
  assert.deepEqual(game.info().guide!.mana, { 0: ['W'] })
  for (const name of ['Blue', 'Variable', 'Effect']) assert.equal(choice(a, 'cast', name), undefined)
  act(a, 'cast', 'Cat')
  act(a, 'spend')
  act(a, 'confirm')
  assert.equal(game.data.table.length, 1)
  assert.equal(game.info().guide!.priority, 0)
  const first = game.info().guide!.stack[0]
  assert.notEqual(first.id, hidden)
  assert.equal(first.controller, 0)
  assert.equal(first.name, 'Cat')
  assert.equal(game.cards().length, total)
  assert.equal(q(b), null)
  const old = JSON.stringify(game.data)
  b.do({ do: 'answer', port: 'cast', step: q(a)!.step, value: 0 })
  assert.equal(JSON.stringify(game.data), old)
  act(a, 'pass')
  act(b, 'cast', 'Other')
  act(b, 'confirm')
  assert.equal(game.info().guide!.priority, 1)
  assert.equal(game.info().guide!.passes, 0)
  assert.deepEqual(game.info().guide!.stack.map(s => s.name), ['Cat', 'Other'])
  const expected = game.info().guide
  const room = again(), ann = new Viewer(room, 'Ann', a.key), bob = new Viewer(room, 'Bob', b.key)
  assert.deepEqual(room.game.info().guide, expected)
  pair(bob, ann)
  assert.equal(room.game.info().guide!.priority, 0)
  assert.deepEqual(room.game.info().guide!.stack, [first])
  assert.equal(room.game.data.seats[1].piles.Discard.length, 1)
  pair(ann, bob)
  assert.equal(room.game.info().guide!.priority, 0)
  assert.deepEqual(room.game.info().guide!.stack, [])
  assert.equal(room.game.info().guide!.label, 'Precombat main')
  assert.equal(room.game.data.table.length, 2)
  assert.notEqual(room.game.data.table[1].id, first.id)
  assert.equal(room.game.cards().length, total)
  pair(ann, bob)
  assert.equal(room.game.info().guide!.label, 'Beginning of combat')
})

test('staged mana payment is private, resumable and reversible until confirmed', t => {
  const { a, b, game, again } = duel(t)
  act(a, 'land')
  act(a, 'cast', 'Cat')
  assert.equal(game.info().guide!.priority, undefined)
  assert.equal(choice(a, 'confirm'), undefined)
  const before = JSON.stringify(game.data)
  for (const port of ['pass', 'confirm', 'tap']) a.do({ do: 'answer', port, step: q(a)!.step })
  a.do({ do: 'answer', port: 'spend', step: q(a)!.step, value: 99 })
  assert.equal(JSON.stringify(game.data), before)
  act(a, 'spend')
  assert.equal(game.data.table[0].turn, 0)
  assert.equal(a.hand().length, 6)
  assert.equal(q(b), null)
  assert.doesNotMatch(JSON.stringify(b.got), /Cat/)
  const room = again(), ann = new Viewer(room, 'Ann', a.key)
  assert.deepEqual(q(ann), q(a))
  act(ann, 'cancel')
  assert.equal(room.game.info().guide!.priority, 0)
  assert.equal(room.game.data.table[0].turn, 0)
  act(ann, 'cast', 'Cat')
  act(ann, 'spend')
  act(ann, 'confirm')
  assert.equal(room.game.data.table[0].turn, 1)
  assert.equal(ann.hand().length, 5)
  assert.equal(room.game.info().guide!.stack.length, 1)
})

test('mana persists during priority and resolution, clears at boundaries and land limits span both mains', t => {
  const { a, b, game } = duel(t)
  act(a, 'land')
  act(a, 'tap')
  act(a, 'cast', 'Reply')
  act(a, 'confirm')
  pair(a, b)
  assert.deepEqual(game.info().guide!.mana[0], ['W'])
  pair(a, b)
  assert.deepEqual(game.info().guide!.mana, {})
  pair(a, b)
  act(a, 'none')
  pair(a, b)
  pair(a, b)
  assert.equal(game.info().guide!.label, 'Postcombat main')
  assert.equal(choice(a, 'land'), undefined)
  pair(a, b)
  pair(a, b)
  pair(b, a)
  pair(b, a)
  act(b, 'land')
  act(b, 'pass')
  assert.equal(choice(a, 'cast', 'Cat'), undefined)
})

test('a caster can respond to their own spell and manual handoff preserves both pending cards', t => {
  const { a, b, game } = duel(t)
  act(a, 'land')
  act(a, 'cast', 'Cat')
  act(a, 'spend')
  act(a, 'confirm')
  act(a, 'cast', 'Reply')
  act(a, 'confirm')
  const stack = game.info().guide!.stack
  assert.deepEqual(stack.map(s => s.name), ['Cat', 'Reply'])
  b.do({ do: 'byhand' })
  assert.equal(game.info().guide, undefined)
  assert.deepEqual(game.data.table.slice(1).map(c => c.id), stack.map(s => s.id))
  assert.equal(game.data.table.every(c => c.up), true)
  assert.equal(game.data.table[0].turn, 1)
})

function finishTurn(active: Viewer, other: Viewer) {
  for (let i = 0; i < 6; i++) {
    if (choice(active, 'none')) act(active, 'none')
    pair(active, other)
  }
}

test('an off-turn mana ability resets the pass sequence without using the stack', t => {
  const { a, b, game } = duel(t)
  act(a, 'land')
  finishTurn(a, b)
  assert.equal(game.info().guide!.label, 'Upkeep')
  act(b, 'pass')
  assert.equal(game.info().guide!.passes, 1)
  act(a, 'tap')
  assert.equal(game.info().guide!.priority, 0)
  assert.equal(game.info().guide!.passes, 0)
  assert.deepEqual(game.info().guide!.stack, [])
  act(a, 'pass')
  assert.equal(game.info().guide!.priority, 1)
  assert.equal(game.info().guide!.label, 'Upkeep')
  act(b, 'pass')
  assert.equal(game.info().guide!.label, 'Draw')
  assert.deepEqual(game.info().guide!.mana, {})
})

test('specific and generic mana can come from a pool and a second land after untap', t => {
  const { a, b, game } = duel(t, { Plains: 1, Island: 1, Bear: 1, Cat: 1 })
  act(a, 'land', 'Plains')
  act(a, 'tap')
  finishTurn(a, b)
  pair(b, a)
  pair(b, a)
  act(b, 'land')
  finishTurn(b, a)
  assert.equal(game.data.turn.n, 3)
  assert.equal(game.data.table[0].turn, 0)
  pair(a, b)
  pair(a, b)
  assert.equal(choice(a, 'cast', 'Bear'), undefined)
  act(a, 'land', 'Island')
  act(a, 'tap', 'Island')
  act(a, 'cast', 'Bear')
  assert.equal(choice(a, 'spend', 'pool'), undefined)
  act(a, 'spend', 'Plains')
  assert.equal(choice(a, 'spend', 'Plains'), undefined)
  act(a, 'spend', 'pool')
  act(a, 'confirm')
  assert.equal(game.data.table[0].turn, 1)
  assert.equal(game.data.table[2].turn, 1)
  assert.deepEqual(game.info().guide!.mana[0], [])
  assert.equal(game.info().guide!.stack[0].name, 'Bear')
})

test('canceling a response preserves the earlier pass and the original spell', t => {
  const { a, b, game } = duel(t)
  act(a, 'cast', 'Reply')
  act(a, 'confirm')
  act(a, 'pass')
  const before = game.info().guide
  act(b, 'cast', 'Other')
  act(b, 'cancel')
  assert.deepEqual(game.info().guide, before)
  act(b, 'pass')
  assert.equal(game.info().guide!.priority, 0)
  assert.equal(game.info().guide!.stack.length, 0)
})
