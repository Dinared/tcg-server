import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Game, type Print } from '../server/game.ts'
import { Mentions } from '../server/mentions.ts'
import { cardRooms, type LegacyCardServices as Services } from '../server/modes/card.ts'
import { readOurs } from '../server/ours.ts'
import { parsePluginInfo } from '../shared/lackey/plugininfo.ts'
import { kindOf, type Ours } from '../shared/ours.ts'
import { table } from './course.ts'
import { Viewer } from './room.ts'

const phases = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard']
const creature = { Type: 'Creature - Bear', Cost: '{0}', Power: '2', Toughness: '2' }
const cards: Record<string, Record<string, string>> = {
  Plains: { Type: 'Basic Land - Plains' },
  Island: { Type: 'Basic Land - Island' },
  Forest: { Type: 'Basic Land - Forest' },
  Bear: creature,
  Big: { Type: 'Creature - Giant', Cost: '{0}', Power: '3', Toughness: '3' },
  Alpha: { Type: 'Creature - Cat', Cost: '{W}', Power: '1', Toughness: '1' },
  Reply: { Type: 'Instant', Cost: '{0}' },
  Counter: { Type: 'Instant', Cost: '{0}' },
  Spark: { Type: 'Instant', Cost: '{0}' },
}

const q = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked?.question
const choice = (v: Viewer, port: string, label = '') => q(v)?.choices.find(c => c.port === port && c.label.includes(label))
function act(v: Viewer, port: string, label = '') {
  const x = choice(v, port, label)
  assert.ok(x, `${port} ${label} missing in ${JSON.stringify(q(v))}`)
  v.do({ do: 'answer', step: q(v)!.step, port, value: x.value })
}
function passAll(viewers: Viewer[]) {
  for (const v of viewers) act(v, 'pass')
}
function passFrom(viewers: Viewer[], holder: number) {
  const start = viewers.findIndex(v => v.seat === holder)
  assert.ok(start >= 0)
  for (let i = 0; i < viewers.length; i++) act(viewers[(start + i) % viewers.length], 'pass')
}
function snapshotCheck(game: Game, viewers: Viewer[]) {
  const restored = new Game(game.rules, JSON.parse(JSON.stringify(game.data)))
  assert.deepEqual(restored.info(), game.info())
  for (const v of viewers) assert.deepEqual(restored.asked(v.seat), game.asked(v.seat))
  assert.deepEqual(restored.asked(null), game.asked(null))
  assert.equal(JSON.stringify(restored.data), JSON.stringify(game.data))
}

function startMultiplayer(
  t: TestContext,
  names = ['Ann', 'Bob', 'Cara'],
  decks: Record<string, number>[] = names.map(() => ({ Bear: 4, Reply: 4, Plains: 10 })),
  starter = 0,
) {
  const g = table(t, 'magic', phases, names, {}, cards)
  const { all, room, load } = g
  room.game.shuffle = () => {}
  all.forEach((v, i) => load(v, decks[i]))
  all[0].do({ do: 'propose', what: 'new-game', format: 'Casual / Freeform', guided: 'turns' })
  assert.equal(all[0].got.findLast(m => m.t === 'chooseFormat'), undefined)
  for (const v of all.slice(1)) {
    assert.equal(v.got.findLast(m => m.t === 'vote')?.guided, 'turns')
    v.do({ do: 'agree', yes: true })
  }
  const chooser = all.find(v => q(v))!
  chooser.do({ do: 'answer', step: q(chooser)!.step, port: 'start', value: starter })
  for (let i = 0; i < all.length; i++) {
    const v = all.find(p => q(p))!
    act(v, 'keep')
  }
  return { ...g, game: room.game }
}

function stepNext(all: Viewer[], game: Game) {
  const g = game.info().guide!
  const asker = all.find(v => q(v))!
  assert.ok(asker, `No player asked at ${g.label}`)
  const cur = q(asker)!
  if (choice(asker, 'none')) act(asker, 'none')
  else if (choice(asker, 'block')) act(asker, 'block')
  else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: cur.step, port: 'discard', ids: asker.hand().slice(0, cur.least).map(x => x.id) })
  else act(asker, 'pass')
}

function advanceToStep(all: Viewer[], game: Game, targetLabel: string) {
  for (let i = 0; i < 60; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined || g.label === targetLabel) return
    stepNext(all, game)
  }
  assert.fail(`Did not reach ${targetLabel}`)
}

function finishCurrentTurn(all: Viewer[], game: Game) {
  const start = game.data.turn.n
  for (let i = 0; i < 60 && game.data.turn.n === start && game.info().guide!.winner === undefined; i++) {
    stepNext(all, game)
  }
  assert.notEqual(game.data.turn.n, start, `Turn ${start} did not end`)
}

function exileTable(t: TestContext, names = ['Ann', 'Bob', 'Cara']) {
  const dir = mkdtempSync(join(tmpdir(), 'magic-mp-'))
  const magic = readOurs('plugins').get('magic') as Ours
  const zone = (label: string, owner: string, others: string) =>
    `<gamezone><label>${label}</label><isshared>no</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
  const info = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Library', 'no', 'no')}${zone('Graveyard', 'yes', 'yes')}${zone('Exiled', 'yes', 'yes')}${zone('Command', 'yes', 'yes')}${zone('Sideboard', 'yes', 'no')}
    <deckzone><label>Main</label><shuffle>yes</shuffle><gamezonetoloadto>Library</gamezonetoloadto></deckzone>
    <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat>
    <definition><kind>ISYOURFACEDOWNVISIBLE</kind></definition></plugin>`)
  const find = (plugin: string, want: { name: string }): Print | undefined =>
    cards[want.name] ? { plugin, name: want.name, set: 'S', faces: [want.name], fields: cards[want.name] } : undefined
  const front = (p: Print) => ({ url: `/img/${p.name}`, name: p.name, text: '', ...kindOf(magic, p.fields) })
  const services = {
    dir, ours: new Map([['magic', magic]]),
    plugins: { installed: new Map([['magic', { data: { info }, pictures: { state: () => 'here', wantOnly: () => {} }, folder: () => dir }]]), folder: () => dir },
    downloads: { keepOnly: () => {} },
    db: { find, get: () => undefined, evolvedFrom: () => new Set<string>() },
    mentions: new Mentions({ find, titled: () => [], named: () => new Map() } as never, { front, keywords: () => new Map() }),
    fronts: { front, back: () => '/img/back', other: () => null, face: () => null, artFile: () => null },
  } as unknown as Services
  const rooms = cardRooms(services)
  t.after(() => { rooms.close(); rmSync(dir, { recursive: true, force: true }) })
  const room = rooms.create('magic')
  room.game.rules.phases.splice(0, 9, ...phases)
  room.game.shuffle = () => {}
  const all = names.map(n => new Viewer(room, n))
  all.forEach(v => v.do({ do: 'deck', name: 'D', text: '4 Bear\n4 Reply\n10 Plains' }))
  all[0].do({ do: 'propose', what: 'new-game', format: 'Casual / Freeform', guided: 'turns' })
  for (const v of all.slice(1)) v.do({ do: 'agree', yes: true })
  const chooser = all.find(v => q(v))!
  chooser.do({ do: 'answer', step: q(chooser)!.step, port: 'start', value: 0 })
  for (let i = 0; i < all.length; i++) act(all.find(v => q(v))!, 'keep')
  return { room, all, game: room.game, again: () => { rooms.close(); return cardRooms(services).get(room.id)! } }
}

function turnsState(game: Game) {
  return (game.data.saved!.magic as { turns: Record<string, unknown> }).turns
}

test('three-seat priority rotation, first-turn draw, reload and four-seat clockwise order', t => {
  const { all: [a, b, c], game, again } = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Bear: 1, Reply: 1, Plains: 18 },
    { Counter: 1, Island: 19 },
    { Spark: 1, Forest: 19 },
  ])
  // Free mulligan was granted by config; starter still gets a draw step in 3-player.
  assert.equal((game.data.saved!.magic as { skipFirstDraw: boolean; freeMulligans: number }).skipFirstDraw, false)
  assert.equal((game.data.saved!.magic as { freeMulligans: number }).freeMulligans, 1)
  assert.equal(game.info().guide!.label, 'Upkeep')
  passAll([a, b, c])
  assert.equal(game.info().guide!.label, 'Draw')
  assert.equal(a.hand().length, 8)
  passAll([a, b, c])
  assert.equal(game.info().guide!.label, 'Precombat main')

  // Ann casts Bear -> Ann passes -> Bob responds -> Bob passes -> Cara passes -> Ann still gets priority!
  act(a, 'cast', 'Bear')
  act(a, 'confirm')
  assert.equal(game.info().guide!.priority, 0)
  act(a, 'pass')
  assert.equal(game.info().guide!.priority, 1)
  act(b, 'cast', 'Counter')
  act(b, 'confirm')
  assert.equal(game.info().guide!.priority, 1)
  assert.equal(game.info().guide!.passes, 0)
  assert.deepEqual(game.info().guide!.stack.map(s => [s.name, s.controller]), [['Bear', 0], ['Counter', 1]])
  act(b, 'pass')
  act(c, 'pass')
  // Ann MUST still receive priority before Counter resolves.
  assert.equal(game.info().guide!.priority, 0)
  assert.equal(game.info().guide!.passes, 2)
  assert.equal(game.info().guide!.stack.length, 2)
  snapshotCheck(game, [a, b, c])

  const resumed = again()
  const ann = new Viewer(resumed, 'Ann', a.key), bob = new Viewer(resumed, 'Bob', b.key), cara = new Viewer(resumed, 'Cara', c.key)
  assert.deepEqual(resumed.game.info().guide, game.info().guide)
  act(ann, 'cast', 'Reply')
  act(ann, 'confirm')
  assert.deepEqual(resumed.game.info().guide!.stack.map(s => s.name), ['Bear', 'Counter', 'Reply'])
  passAll([ann, bob, cara])
  assert.deepEqual(resumed.game.info().guide!.stack.map(s => s.name), ['Bear', 'Counter'])
  assert.equal(resumed.game.info().guide!.priority, 0)
  passAll([ann, bob, cara])
  assert.deepEqual(resumed.game.info().guide!.stack.map(s => s.name), ['Bear'])
  assert.equal(resumed.game.info().guide!.priority, 0)
  passAll([ann, bob, cara])
  assert.deepEqual(resumed.game.info().guide!.stack, [])
  assert.equal(resumed.game.data.table.length, 1)
  assert.equal(resumed.game.info().guide!.label, 'Precombat main')

  // Four-seat table follows clockwise([0,1,2,3]) = [2,0,1,3] -> from seat 0: Ann(0), Bob(1), Dan(3), Cara(2).
  const four = startMultiplayer(t, ['Ann', 'Bob', 'Cara', 'Dan'])
  const [p0, p1, p2, p3] = four.all
  const expected = [0, 1, 3, 2]
  for (let i = 0; i < expected.length; i++) {
    assert.equal(four.game.data.turn.n, i + 1)
    assert.equal(four.game.data.turn.seat, expected[i])
    finishCurrentTurn(four.all, four.game)
  }
  assert.equal(four.game.data.turn.n, 5)
  assert.equal(four.game.data.turn.seat, 0)
  assert.equal(p0.seat, 0); assert.equal(p1.seat, 1); assert.equal(p2.seat, 2); assert.equal(p3.seat, 3)
})

test('simultaneous triggers follow two-group APNAP ordering across reload and repeat cleanup', t => {
  const { all: [a, b, c], game, again } = startMultiplayer(t)
  // Queue 2 ordinary triggers for Ann, 1 for Bob, 1 for Cara, and 1 meta trigger for Ann.
  const state = turnsState(game)
  state.triggers = [
    { id: 't-a1', name: 'Ann Trigger 1', controller: 0 },
    { id: 't-a2', name: 'Ann Trigger 2', controller: 0 },
    { id: 't-b1', name: 'Bob Trigger', controller: 1 },
    { id: 't-c1', name: 'Cara Trigger', controller: 2 },
    { id: 't-am', name: 'Ann Meta Trigger', controller: 0, meta: true },
  ]
  // Trigger ordering kicks in before giving Ann priority after she casts nothing -> inject on next checkState via pass.
  act(a, 'pass')
  // Wait: Bob and Cara don't get priority before state check runs; Ann should be asked to order her 2 ordinary triggers!
  assert.equal(q(a)?.title, 'Order triggered abilities')
  assert.deepEqual(q(a)?.choices.map(x => x.label), ['Ann Trigger 1', 'Ann Trigger 2'])
  assert.equal(q(b), null)
  assert.equal(q(c), null)
  snapshotCheck(game, [a, b, c])

  const resumed = again()
  const ann = new Viewer(resumed, 'Ann', a.key), bob = new Viewer(resumed, 'Bob', b.key), cara = new Viewer(resumed, 'Cara', c.key)
  // Put Ann Trigger 2 first (bottom), then Ann Trigger 1 auto-stacks, then Bob, Cara, then Ann Meta (top).
  act(ann, 'stack', 'Ann Trigger 2')
  const stack = resumed.game.info().guide!.stack
  assert.deepEqual(stack.map(s => [s.name, s.controller, !!s.ability]), [
    ['Ann Trigger 2', 0, true],
    ['Ann Trigger 1', 0, true],
    ['Bob Trigger', 1, true],
    ['Cara Trigger', 2, true],
    ['Ann Meta Trigger', 0, true],
  ])
  assert.equal(resumed.game.info().guide!.priority, 1) // Bob was next after Ann passed before trigger check.
  // Resolve top to bottom.
  passFrom([ann, bob, cara], 1)
  assert.deepEqual(resumed.game.info().guide!.stack.map(s => s.name), ['Ann Trigger 2', 'Ann Trigger 1', 'Bob Trigger', 'Cara Trigger'])
  passAll([ann, bob, cara])
  assert.deepEqual(resumed.game.info().guide!.stack.map(s => s.name), ['Ann Trigger 2', 'Ann Trigger 1', 'Bob Trigger'])
  passAll([ann, bob, cara])
  passAll([ann, bob, cara])
  passAll([ann, bob, cara])
  assert.deepEqual(resumed.game.info().guide!.stack, [])

  // Cleanup trigger (514.3a) runs after cleanup discard (514.1), grants priority and repeats cleanup.
  advanceToStep([ann, bob, cara], resumed.game, 'End step')
  act(ann, 'pass')
  act(bob, 'pass')
  turnsState(resumed.game).triggers = [{ id: 't-cleanup', name: 'Cleanup Trigger', controller: 2 }]
  act(cara, 'pass')
  assert.equal(resumed.game.info().guide!.label, 'Cleanup')
  assert.equal(q(ann)?.title, 'Cleanup')
  ann.do({ do: 'answer', step: q(ann)!.step, port: 'discard', ids: [ann.hand()[0].id] })
  assert.equal(resumed.game.info().guide!.label, 'Cleanup')
  assert.equal(resumed.game.info().guide!.priority, 0)
  assert.deepEqual(resumed.game.info().guide!.stack.map(s => s.name), ['Cleanup Trigger'])
  passAll([ann, bob, cara])
  assert.equal(resumed.game.info().guide!.label, 'Cleanup')
  assert.equal(resumed.game.info().guide!.priority, 0)
  passAll([ann, bob, cara])
  assert.equal(resumed.game.data.turn.n, 2)
  assert.equal(resumed.game.data.turn.seat, 1)
  assert.equal(resumed.game.info().guide!.label, 'Upkeep')
})

test('multiplayer combat targets multiple defenders, asks blocks in APNAP order and preserves CR 508.8', t => {
  const { all: [a, b, c], game, again } = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Big: 1, Bear: 1, Plains: 18 },
    { Bear: 1, Island: 19 },
    { Bear: 1, Forest: 19 },
  ])
  // Cast Ann's creatures on turn 1, Bob's on turn 2, Cara's on turn 3, then attack on Ann's turn 4.
  advanceToStep([a, b, c], game, 'Precombat main')
  act(a, 'cast', 'Big'); act(a, 'confirm'); passAll([a, b, c])
  act(a, 'cast', 'Bear'); act(a, 'confirm'); passAll([a, b, c])
  finishCurrentTurn([a, b, c], game)
  advanceToStep([a, b, c], game, 'Precombat main')
  act(b, 'cast', 'Bear'); act(b, 'confirm'); passAll([b, c, a])
  finishCurrentTurn([a, b, c], game)
  advanceToStep([a, b, c], game, 'Precombat main')
  act(c, 'cast', 'Bear'); act(c, 'confirm'); passAll([c, a, b])
  finishCurrentTurn([a, b, c], game)
  assert.equal(game.data.turn.n, 4)
  assert.equal(game.data.turn.seat, 0)
  advanceToStep([a, b, c], game, 'Declare attackers')

  // Big attacks Bob, Bear attacks Cara. Save & reload mid-declaration.
  act(a, 'toggle', 'Big')
  assert.equal(q(a)?.text, 'Who should #1 Big 3/3 attack?')
  snapshotCheck(game, [a, b, c])
  const resumed = again()
  const ann = new Viewer(resumed, 'Ann', a.key), bob = new Viewer(resumed, 'Bob', b.key), cara = new Viewer(resumed, 'Cara', c.key)
  act(ann, 'target', 'Attack Bob')
  act(ann, 'toggle', 'Bear')
  act(ann, 'target', 'Attack Cara')
  act(ann, 'attack')
  const details = (v: Viewer) => v.got.findLast(m => m.t === 'table')?.info.guide?.details
  assert.deepEqual(details(ann), ['#1 Big 3/3 attacks Bob', '#2 Bear 2/2 attacks Cara'])
  passAll([ann, bob, cara])

  // Bob declares blockers first (APNAP).
  assert.equal(q(bob)?.title, 'Declare blockers')
  assert.equal(q(cara), null)
  act(bob, 'choose', 'Bear')
  assert.equal(choice(bob, 'assign', 'Big')?.label, 'Block #1 Big 3/3')
  assert.equal(choice(bob, 'assign', 'Bear'), undefined)
  act(bob, 'assign', 'Big')
  // Bob's draft is private until confirmed.
  assert.deepEqual(details(ann), ['#1 Big 3/3 attacks Bob', '#2 Bear 2/2 attacks Cara'])
  act(bob, 'block')

  // Cara declares blockers next and sees Bob's committed block but only her own attacker.
  assert.equal(q(cara)?.title, 'Declare blockers')
  assert.equal(q(bob), null)
  assert.match(details(cara)![0], /blocked by/)
  act(cara, 'choose', 'Bear')
  assert.equal(choice(cara, 'assign', 'Big'), undefined)
  act(cara, 'assign', 'Bear')
  act(cara, 'choose', 'Bear')
  act(cara, 'remove')
  act(cara, 'block')
  passAll([ann, bob, cara])

  // Simultaneous combat damage: Bob blocked Big (2/2 vs 3/3 -> Bob's Bear dies, Ann's Big has 2 damage); Cara takes 2.
  assert.equal(resumed.game.data.seats[1].stats[0], 20)
  assert.equal(resumed.game.data.seats[2].stats[0], 18)
  assert.equal(resumed.game.data.seats[1].piles.Discard.length, 1)
  assert.equal(resumed.game.info().guide!.label, 'Combat damage')
  assert.equal(resumed.game.info().guide!.priority, 0)

  // Verify attacking only Cara skips Bob, and removing all attackers after declare still runs blockers/damage (508.8).
  const g2 = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Bear: 1, Plains: 19 },
    { Bear: 1, Island: 19 },
    { Bear: 1, Forest: 19 },
  ])
  const [x, y, z] = g2.all
  advanceToStep([x, y, z], g2.game, 'Precombat main')
  act(x, 'cast', 'Bear'); act(x, 'confirm'); passAll([x, y, z])
  while (g2.game.data.turn.n < 4) {
    const asker = [x, y, z].find(v => q(v))!
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: q(asker)!.step, port: 'discard', ids: asker.hand().slice(0, q(asker)!.least).map(c => c.id) })
    else act(asker, 'pass')
  }
  advanceToStep([x, y, z], g2.game, 'Declare attackers')
  act(x, 'toggle', 'Bear')
  act(x, 'target', 'Attack Cara')
  act(x, 'attack')
  // Remove the declared attacker before Declare Blockers.
  g2.game.data.table.length = 0
  passAll([x, y, z])
  // CR 508.8: declaration occurred, so blockers window (skipped because no attackers attacking Cara? Wait: Cara is still prompted or priority!).
  assert.equal(g2.game.info().guide!.label, 'Declare blockers')
  // Cara has no attacking creatures left, so defenders list is empty and we get Declare blockers priority.
  assert.equal(g2.game.info().guide!.priority, 0)
  passAll([x, y, z])
  assert.equal(g2.game.info().guide!.label, 'Combat damage')
  passAll([x, y, z])
  assert.equal(g2.game.info().guide!.label, 'End of combat')

  // Verify attacking only Cara skips Bob directly when attacker stays.
  const g3 = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Bear: 1, Plains: 19 },
    { Bear: 1, Island: 19 },
    { Bear: 1, Forest: 19 },
  ])
  const [u, v, w] = g3.all
  advanceToStep([u, v, w], g3.game, 'Precombat main')
  act(u, 'cast', 'Bear'); act(u, 'confirm'); passAll([u, v, w])
  while (g3.game.data.turn.n < 4) {
    const asker = [u, v, w].find(p => q(p))!
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: q(asker)!.step, port: 'discard', ids: asker.hand().slice(0, q(asker)!.least).map(c => c.id) })
    else act(asker, 'pass')
  }
  advanceToStep([u, v, w], g3.game, 'Declare attackers')
  act(u, 'toggle', 'Bear')
  act(u, 'target', 'Attack Cara')
  act(u, 'attack')
  passAll([u, v, w])
  assert.equal(q(v), null)
  assert.equal(q(w)?.title, 'Declare blockers')
})

test('CR 800.4a/c/d elimination removes owned, reverts control, removes noncard stack items and exiles leftovers', t => {
  const { all: [a, b, c], game } = exileTable(t)
  // Advance to precombat main, Ann casts Bear, Bob casts Bear, Cara casts Bear.
  advanceToStep([a, b, c], game, 'Precombat main')
  act(a, 'cast', 'Bear'); act(a, 'confirm'); passAll([a, b, c])
  const annBear = game.data.table.find(x => x.owner === 0)!
  // Create Bob's permanent, Cara's permanent controlled by Bob (no control effect -> exiled to Cara's Exiled).
  const bobCard = game.data.seats[1].piles.Library.pop()!
  Object.assign(bobCard, { zone: 'table', holder: 1, up: true, id: 'bob-perm' })
  game.data.table.push(bobCard)

  const caraPerm = game.data.seats[2].piles.Library.pop()!
  Object.assign(caraPerm, { zone: 'table', holder: 1, up: true, id: 'cara-stolen-default' })
  game.data.table.push(caraPerm)

  // Ann's permanent temporarily controlled by Bob via state.controls (reverts to Ann & loses ready!).
  annBear.holder = 1
  const state = turnsState(game)
  state.controls = [{ card: annBear.id, controller: 1 }]
  state.ready = [annBear.id]

  // Stack: Bob's spell, Cara's spell controlled by Bob (no control effect -> exiled), Bob's ability, Ann's ability from Bob's source.
  const bobSpell = game.data.seats[1].piles.Library.pop()!
  Object.assign(bobSpell, { zone: 'stack', holder: 1, up: true, id: 'bob-spell' })
  const caraSpell = game.data.seats[2].piles.Library.pop()!
  Object.assign(caraSpell, { zone: 'stack', holder: 1, up: true, id: 'cara-spell-by-bob' })
  state.stack = [
    { id: 'bob-spell', controller: 1, owner: 1, card: bobSpell },
    { id: 'cara-spell-by-bob', controller: 1, owner: 2, card: caraSpell },
    { id: 'bob-ability', controller: 1, owner: 1, name: 'Bob Ability', source: 'bob-perm' },
    { id: 'ann-ability', controller: 0, owner: 0, name: 'Ann Ability', source: 'bob-perm' },
  ]
  state.triggers = [
    { id: 'bob-trig', name: 'Bob Trigger', controller: 1 },
    { id: 'ann-trig', name: 'Ann Trigger', controller: 0 },
  ]

  // Bob concedes.
  b.do({ do: 'out', on: true })
  assert.deepEqual(game.info().out, [1])
  assert.equal(game.info().guide!.winner, undefined)
  // Bob's permanent removed.
  assert.ok(!game.data.table.some(x => x.owner === 1))
  // Ann's permanent reverted to Ann and removed from ready (302.6).
  assert.equal(game.data.table.find(x => x.id === annBear.id)?.holder, 0)
  assert.ok(!(state.ready as string[]).includes(annBear.id))
  // Cara's permanent and spell still controlled by Bob were exiled into Cara's Exiled zone.
  assert.ok(!game.data.table.some(x => x.id === 'cara-stolen-default'))
  assert.equal(game.data.seats[2].piles.Exiled.length, 2)
  // Bob's spell and noncard ability removed; Ann's ability from Bob's source stays and Ann's trigger stacks (800.4d dropped Bob's).
  assert.equal(state.triggers, undefined)
  assert.deepEqual(game.info().guide!.stack.map(s => [s.id, s.controller]), [['ann-ability', 0], ['ann-trig', 0]])

  // Eliminated Bob cannot answer, concede again, or trigger byhand.
  const snap = JSON.stringify(game.data)
  assert.throws(() => game.act(1, { do: 'byhand' }), /out of the game/)
  assert.throws(() => game.act(1, { do: 'out', on: true }), /out of the game/)
  assert.throws(() => game.act(1, { do: 'answer', step: q(a)!.step, port: 'pass' }), /out of the game/)
  assert.equal(JSON.stringify(game.data), snap)
})

test('active player leaving mid-turn finishes without an active player (CR 800.4j) and preserves initial config', t => {
  const { all: [a, b, c], game } = startMultiplayer(t)
  assert.equal(game.data.turn.n, 1)
  assert.equal(game.data.turn.seat, 0)
  // Mark damage on Cara's creature to verify cleanup removes it even with no active player.
  const caraBear = game.data.seats[2].piles[game.rules.deck].pop()!
  Object.assign(caraBear, { zone: 'table', holder: 2, up: true, id: 'cara-bear', print: game.data.prints.findIndex(p => p.name === 'Bear') })
  game.data.table.push(caraBear)
  turnsState(game).marked = { 'cara-bear': 1 }

  // Ann concedes during Turn 1 Upkeep.
  a.do({ do: 'out', on: true })
  assert.equal(game.data.turn.seat, null)
  assert.equal(game.info().guide!.priority, 1)
  assert.equal(game.info().guide!.label, 'Upkeep')
  assert.equal(game.info().guide!.passes, 0)

  // Draw step draws for nobody.
  passAll([b, c])
  assert.equal(game.info().guide!.label, 'Draw')
  assert.equal(b.hand().length, 7)
  assert.equal(c.hand().length, 7)
  assert.equal(game.info().guide!.priority, 1)

  // Main phase allows no lands or creatures (no active player).
  passAll([b, c])
  assert.equal(game.info().guide!.label, 'Precombat main')
  assert.equal(choice(b, 'land'), undefined)
  assert.equal(choice(b, 'cast', 'Bear'), undefined)
  assert.ok(choice(b, 'cast', 'Reply'))

  // Declare attackers skips declare and 508.8 skips blockers and damage.
  passAll([b, c]) // Precombat main -> Beginning of combat
  passAll([b, c]) // Beginning of combat -> Declare attackers (priority only, no declare prompt)
  assert.equal(game.info().guide!.label, 'Declare attackers')
  assert.equal(q(b)?.title, 'Declare attackers')
  passAll([b, c]) // Declare attackers -> End of combat
  assert.equal(game.info().guide!.label, 'End of combat')

  // Cleanup skips discard, removes marked damage on surviving creatures, then Turn 2 begins for Bob (not Cara!).
  passAll([b, c]) // End of combat -> Postcombat main
  passAll([b, c]) // Postcombat main -> End step
  passAll([b, c]) // End step -> Cleanup (no discard) -> Turn 2 Upkeep
  assert.equal(game.data.turn.n, 2)
  assert.equal(game.data.turn.seat, 1)
  assert.equal(game.info().guide!.label, 'Upkeep')
  assert.equal(turnsState(game).marked, undefined)

  // Elimination down to 2 players never changes initial seating or skipFirstDraw.
  const g2 = startMultiplayer(t)
  const [x, y, z] = g2.all
  z.do({ do: 'out', on: true })
  assert.deepEqual((g2.game.data.saved!.magic as { seats: number[]; skipFirstDraw: boolean }).seats, [2, 0, 1])
  assert.equal((g2.game.data.saved!.magic as { skipFirstDraw: boolean }).skipFirstDraw, false)
  passAll([x, y])
  assert.equal(g2.game.info().guide!.label, 'Draw')
  assert.equal(x.hand().length, 8)
})

test('elimination reconciles every pending choice, SBA batches, disconnects and leaving a seat', t => {
  // 1. Conceding while holding priority after others passed passes priority with reset passes.
  const g1 = startMultiplayer(t)
  act(g1.all[0], 'pass')
  assert.equal(g1.game.info().guide!.passes, 1)
  g1.all[1].do({ do: 'out', on: true })
  assert.equal(g1.game.info().guide!.priority, 2)
  assert.equal(g1.game.info().guide!.passes, 0)

  // 2. Conceding during payment: caster concedes AND opponent owning a reserved land concedes.
  const g2 = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Alpha: 1, Plains: 19 }, { Plains: 20 }, { Forest: 20 },
  ])
  const borrowedLand = g2.game.data.seats[1].piles[g2.game.rules.deck].pop()!
  Object.assign(borrowedLand, { zone: 'table', holder: 0, up: true, turn: 0, id: 'bob-land-for-ann' })
  g2.game.data.table.push(borrowedLand)
  advanceToStep(g2.all, g2.game, 'Precombat main')
  act(g2.all[0], 'cast', 'Alpha')
  act(g2.all[0], 'spend', 'Plains')
  assert.equal(q(g2.all[0])?.title, 'Pay for the spell')
  // Bob concedes -> borrowed Plains leaves -> Ann's payment is invalidated and cancelled back to Ann's priority!
  g2.all[1].do({ do: 'out', on: true })
  assert.equal(q(g2.all[0])?.title, 'Precombat main')
  assert.equal(g2.game.info().guide!.priority, 0)

  // Caster conceding during payment passes priority to next survivor.
  if (!g2.game.data.table.some(x => x.owner === 0)) {
    act(g2.all[0], 'land', 'Plains')
  }
  act(g2.all[0], 'tap')
  act(g2.all[0], 'cast', 'Alpha')
  assert.equal(q(g2.all[0])?.title, 'Pay for the spell')
  g2.all[0].do({ do: 'out', on: true })
  assert.equal(g2.game.info().guide!.winner, 2)

  // 3. Conceding during block: current defender concedes -> next defender asked; active conceding exits block.
  const g3 = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Big: 2, Plains: 18 }, { Bear: 1, Island: 19 }, { Bear: 1, Forest: 19 },
  ])
  advanceToStep(g3.all, g3.game, 'Precombat main')
  act(g3.all[0], 'cast', 'Big'); act(g3.all[0], 'confirm'); passAll(g3.all)
  act(g3.all[0], 'cast', 'Big'); act(g3.all[0], 'confirm'); passAll(g3.all)
  while (g3.game.data.turn.n < 4) {
    const asker = g3.all.find(v => q(v))!
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: q(asker)!.step, port: 'discard', ids: asker.hand().slice(0, q(asker)!.least).map(c => c.id) })
    else act(asker, 'pass')
  }
  advanceToStep(g3.all, g3.game, 'Declare attackers')
  const [ga, gb, gc] = g3.all
  act(ga, 'toggle', '#1 Big'); act(ga, 'target', 'Attack Bob')
  act(ga, 'toggle', '#2 Big'); act(ga, 'target', 'Attack Cara')
  act(ga, 'attack')
  passAll([ga, gb, gc])
  assert.equal(q(gb)?.title, 'Declare blockers')
  gb.do({ do: 'out', on: true })
  assert.equal(q(gc)?.title, 'Declare blockers')
  assert.equal(g3.game.info().guide!.winner, undefined)

  // 4. Conceding during split, discard and trigger ordering.
  const g4 = startMultiplayer(t, ['Ann', 'Bob', 'Cara'], [
    { Big: 1, Plains: 19 }, { Bear: 2, Island: 18 }, { Bear: 1, Forest: 19 },
  ])
  const [ha, hb, hc] = g4.all
  advanceToStep([ha, hb, hc], g4.game, 'Precombat main')
  act(ha, 'cast', 'Big'); act(ha, 'confirm'); passAll([ha, hb, hc])
  while (g4.game.data.turn.n === 1) {
    const asker = [ha, hb, hc].find(v => q(v))!
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: q(asker)!.step, port: 'discard', ids: asker.hand().slice(0, q(asker)!.least).map(c => c.id) })
    else act(asker, 'pass')
  }
  advanceToStep([ha, hb, hc], g4.game, 'Precombat main')
  act(hb, 'cast', 'Bear'); act(hb, 'confirm'); passAll([hb, hc, ha])
  act(hb, 'cast', 'Bear'); act(hb, 'confirm'); passAll([hb, hc, ha])
  while (g4.game.data.turn.n < 4) {
    const asker = [ha, hb, hc].find(v => q(v))!
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: q(asker)!.step, port: 'discard', ids: asker.hand().slice(0, q(asker)!.least).map(c => c.id) })
    else act(asker, 'pass')
  }
  advanceToStep([ha, hb, hc], g4.game, 'Declare attackers')
  act(ha, 'toggle', 'Big'); act(ha, 'target', 'Attack Bob'); act(ha, 'attack')
  passAll([ha, hb, hc])
  act(hb, 'choose', '#1 Bear'); act(hb, 'assign', 'Big')
  act(hb, 'choose', '#2 Bear'); act(hb, 'assign', 'Big')
  act(hb, 'block')
  passAll([ha, hb, hc])
  assert.equal(q(ha)?.title, 'Assign combat damage')
  hb.do({ do: 'out', on: true })
  assert.equal(g4.game.info().guide!.label, 'Combat damage')
  assert.equal(g4.game.info().guide!.priority, 0)

  // Trigger ordering + disconnect + already-eliminated leaving seat.
  const g5 = startMultiplayer(t)
  const [da, db, dc] = g5.all
  turnsState(g5.game).triggers = [
    { id: 'ta1', name: 'A1', controller: 0 },
    { id: 'ta2', name: 'A2', controller: 0 },
  ]
  act(da, 'pass')
  assert.equal(q(da)?.title, 'Order triggered abilities')
  // Disconnect never eliminates a player; reconnecting restores the exact prompt.
  g5.room.leave(da.c!)
  assert.deepEqual(g5.game.info().out, [])
  const daBack = new Viewer(g5.room, 'Ann', da.key)
  assert.deepEqual(q(daBack), q(da))
  // Eliminating Bob while Ann orders keeps ordering active; Bob leaving their seat does not abort the game.
  db.do({ do: 'out', on: true })
  assert.equal(q(daBack)?.title, 'Order triggered abilities')
  db.do({ do: 'leave' })
  assert.equal(g5.game.guidanceActive, true)
  assert.equal(q(daBack)?.title, 'Order triggered abilities')

  // Active player conceding during discard completes cleanup and advances.
  const g6 = startMultiplayer(t)
  const [ea, eb, ec] = g6.all
  advanceToStep([ea, eb, ec], g6.game, 'End step')
  passAll([ea, eb, ec])
  assert.equal(q(ea)?.title, 'Cleanup')
  ea.do({ do: 'out', on: true })
  assert.equal(g6.game.data.turn.n, 2)
  assert.equal(g6.game.data.turn.seat, 1)
  assert.equal(g6.game.info().guide!.label, 'Upkeep')
  assert.ok(eb && ec)

  // 5. SBA loss batches: 1 of 3 continues, 2 of 3 ends with winner, 3 of 3 is a draw.
  const s1 = startMultiplayer(t)
  s1.game.data.seats[1].stats[0] = 0
  act(s1.all[0], 'pass')
  assert.deepEqual(s1.game.info().out, [1])
  assert.equal(s1.game.info().guide!.winner, undefined)

  const s2 = startMultiplayer(t)
  s2.game.data.seats[0].stats[0] = 0
  s2.game.data.seats[2].stats[0] = -3
  act(s2.all[0], 'pass')
  assert.deepEqual(s2.game.info().out, [0, 2])
  assert.equal(s2.game.info().guide!.winner, 1)

  const s3 = startMultiplayer(t)
  s3.game.data.seats[0].stats[0] = 0
  s3.game.data.seats[1].stats[0] = 0
  s3.game.data.seats[2].stats[0] = 0
  act(s3.all[0], 'pass')
  assert.deepEqual(s3.game.info().out, [0, 1, 2])
  assert.equal(s3.game.info().guide!.winner, null)
})
