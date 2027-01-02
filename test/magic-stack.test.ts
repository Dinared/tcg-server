import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const phases = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard']
const creature = { Type: 'Creature - Cat', Cost: '{W}', Power: '2', Toughness: '1' }
const cards = {
  Plains: { Type: 'Basic Land - Plains' }, Island: { Type: 'Basic Land - Island' },
  Zero: { ...creature, Toughness: '0', Cost: '{0}' },
  Negative: { ...creature, Toughness: '-1', Cost: '{0}' },
  Large: { ...creature, Power: '3', Toughness: '3', Cost: '{0}' },
  Small: { ...creature, Toughness: '2', Cost: '{0}' },
  Huge: { ...creature, Power: '21', Cost: '{0}' },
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

function duel(t: TestContext, first: Record<string, number> = { Plains: 2, Cat: 1, Reply: 1, Effect: 1, Blue: 1, Variable: 1 }, second: Record<string, number> = { Other: 1, Island: 20 }) {
  const g = table(t, 'magic', phases, ['Ann', 'Bob'], {}, cards)
  const { all: [a, b], room, load } = g
  room.game.coin = () => true
  room.game.shuffle = () => {}
  load(a, { ...first, Filler: 16 })
  load(b, second)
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

function castFree(a: Viewer, b: Viewer, name: string) {
  act(a, 'cast', name)
  act(a, 'confirm')
  pair(a, b)
}

function combat(t: TestContext, lethal = false) {
  const g = duel(t, { Large: 1, [lethal ? 'Huge' : 'Small']: 1 }, { Small: 2, Island: 18 })
  const { a, b, game } = g
  castFree(a, b, 'Large')
  castFree(a, b, lethal ? 'Huge' : 'Small')
  pair(a, b)
  pair(a, b)
  assert.equal(choice(a, 'toggle'), undefined)
  act(a, 'none')
  for (let i = 0; i < 4; i++) pair(a, b)
  pair(b, a)
  pair(b, a)
  castFree(b, a, 'Small')
  castFree(b, a, 'Small')
  finishTurn(b, a)
  for (let i = 0; i < 4; i++) pair(a, b)
  assert.equal(game.data.turn.n, 3)
  act(a, 'toggle', 'Large')
  act(a, 'toggle', 'Large')
  assert.ok(choice(a, 'none'))
  act(a, 'toggle', 'Large')
  act(a, 'toggle', lethal ? 'Huge' : 'Small')
  assert.equal(game.info().guide!.details, undefined)
  assert.ok(game.data.table.every(c => !c.turn))
  act(a, 'attack')
  assert.deepEqual(game.data.table.map(c => c.turn), [1, 1, 0, 0])
  pair(a, b)
  assert.equal(q(a), null)
  assert.equal(q(b)?.title, 'Declare blockers')
  return g
}

test('combat declarations and split damage survive reload, marked damage lasts until cleanup', t => {
  const { a, b, game, again } = combat(t)
  const details = game.info().guide!.details
  act(b, 'choose', '#1')
  act(b, 'assign', 'Small')
  act(b, 'choose', '#1')
  act(b, 'assign', 'Large')
  act(b, 'choose', '#2')
  act(b, 'assign', 'Large')
  assert.deepEqual(game.info().guide!.details, details)
  act(b, 'block')
  assert.equal(game.info().guide!.priority, 0)
  pair(a, b)
  assert.equal(q(a)?.title, 'Assign combat damage')
  act(a, 'point', '#2')
  assert.equal(game.data.seats[1].stats[0], 20)
  assert.equal(game.data.table.length, 4)
  const room = again(), ann = new Viewer(room, 'Ann', a.key), bob = new Viewer(room, 'Bob', b.key)
  assert.deepEqual(q(ann), q(a))
  act(ann, 'rest', '#1')
  const next = room.game
  assert.equal(next.data.seats[1].stats[0], 18)
  assert.equal(next.info().guide!.label, 'Combat damage')
  assert.equal(next.info().guide!.priority, 0)
  assert.deepEqual(next.data.table.map(c => c.turn), [1, 0])
  for (const seat of [0, 1]) assert.equal(next.data.seats[seat].piles[next.rules.discard!].length, 1)
  assert.match(next.info().guide!.details![0], /1 damage/)
  for (let i = 0; i < 3; i++) pair(ann, bob)
  assert.match(next.info().guide!.details![0], /1 damage/)
  pair(ann, bob)
  assert.equal(next.info().guide!.details, undefined)
  assert.equal(next.data.seats[1].stats[0], 18)
})

test('unblocked lethal damage ends the game before priority while other combatants still deal damage', t => {
  const { a, b, game } = combat(t, true)
  act(b, 'choose')
  act(b, 'assign', 'Huge')
  act(b, 'choose')
  act(b, 'remove')
  act(b, 'choose')
  act(b, 'assign', 'Large')
  act(b, 'block')
  pair(a, b)
  assert.equal(game.info().guide!.winner, 0)
  assert.equal(game.info().guide!.priority, undefined)
  assert.equal(game.data.seats[1].stats[0], -1)
  assert.equal(game.data.table.length, 3)
})

test('a blocked attacker stays blocked if its blocker leaves before damage', t => {
  const { a, b, game } = combat(t)
  act(b, 'choose')
  act(b, 'assign', 'Large')
  act(b, 'block')
  // Simulate removal in the response window without implementing a card effect.
  const [removed] = game.data.table.splice(2, 1)
  removed.zone = game.rules.discard!
  game.data.seats[1].piles[removed.zone].push(removed)
  pair(a, b)
  assert.equal(game.data.seats[1].stats[0], 18)
  assert.equal(game.info().guide!.label, 'Combat damage')
  assert.equal(game.data.table.length, 3)
})

test('declining all blocks deals full power and surviving attackers untap next turn', t => {
  const { a, b, game } = combat(t)
  act(b, 'block')
  pair(a, b)
  assert.equal(game.data.seats[1].stats[0], 15)
  for (let i = 0; i < 4; i++) pair(a, b)
  assert.equal(game.data.table[0].turn, 1)
  pair(b, a)
  pair(b, a)
  finishTurn(b, a)
  assert.equal(game.data.turn.n, 5)
  assert.equal(game.data.table[0].turn, 0)
})

test('nonpositive toughness is checked after resolution and before priority', t => {
  const { a, b, game } = duel(t, { Zero: 1, Negative: 1 })
  const grave = game.data.seats[0].piles[game.rules.discard!]
  for (const name of ['Zero', 'Negative']) {
    act(a, 'cast', name)
    act(a, 'confirm')
    assert.equal(game.info().guide!.stack[0].name, name)
    assert.equal(game.data.table.length, 0)
    pair(a, b)
    assert.equal(game.data.table.length, 0)
    assert.equal(game.data.prints[grave.at(-1)!.print].name, name)
    assert.equal(game.info().guide!.priority, 0)
  }
})

test('simultaneous losses and a creature death leave a saved draw with the stack intact', t => {
  const { a, b, game, again } = duel(t, { Large: 1, Reply: 1 })
  castFree(a, b, 'Large')
  act(a, 'cast', 'Reply')
  act(a, 'confirm')
  act(a, 'pass')
  act(b, 'cast', 'Other')
  act(b, 'confirm')
  act(b, 'pass')
  // Stand in for simultaneous changes from the resolving instant.
  game.data.seats[0].stats[0] = 0
  game.data.seats[1].stats[0] = -2
  const print = game.data.prints[game.data.table[0].print]
  print.fields = { ...print.fields, Toughness: '0' }
  act(a, 'pass')
  assert.equal(game.info().guide!.winner, null)
  assert.equal(game.info().guide!.priority, undefined)
  assert.deepEqual(game.info().out, [0, 1])
  assert.deepEqual(game.info().guide!.stack.map(c => c.name), ['Reply'])
  assert.equal(game.data.table.length, 0)
  for (const seat of [0, 1]) assert.equal(game.data.seats[seat].piles[game.rules.discard!].length, 1)
  assert.equal(q(a), undefined)
  assert.equal(q(b), undefined)
  const room = again()
  assert.deepEqual(room.game.info().guide, game.info().guide)
  assert.equal(room.game.guidanceActive, false)
  assert.throws(() => room.game.act(0, { do: 'byhand' }), /game is over/)
})

test('an action at cleanup gives priority and repeats cleanup after the stack clears', t => {
  const { a, b, game, lines } = duel(t, { Large: 1, Reply: 1 })
  castFree(a, b, 'Large')
  for (let i = 0; i < 5; i++) {
    if (choice(a, 'none')) act(a, 'none')
    pair(a, b)
  }
  assert.equal(game.info().guide!.label, 'End step')
  act(a, 'pass')
  // Simulate a toughness bonus expiring in cleanup.
  const print = game.data.prints[game.data.table[0].print]
  print.fields = { ...print.fields, Toughness: '0' }
  act(b, 'pass')
  assert.equal(game.data.table.length, 0)
  assert.equal(game.info().guide!.label, 'Cleanup')
  assert.equal(game.info().guide!.priority, 0)
  castFree(a, b, 'Reply')
  assert.equal(game.info().guide!.label, 'Cleanup')
  pair(a, b)
  assert.equal(game.info().guide!.label, 'Upkeep')
  assert.equal(game.info().guide!.priority, 1)
  assert.equal(lines(a).filter(line => line.includes('Cleanup')).length, 2)
})
