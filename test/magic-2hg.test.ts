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
import { Viewer } from './room.ts'

const phases = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard']
const cards: Record<string, Record<string, string>> = {
  Plains: { Type: 'Basic Land - Plains', ColorID: 'W' },
  Forest: { Type: 'Basic Land - Forest', ColorID: 'G' },
  Swamp: { Type: 'Basic Land - Swamp', ColorID: 'B' },
  Mountain: { Type: 'Basic Land - Mountain', ColorID: 'R' },
  Island: { Type: 'Basic Land - Island', ColorID: 'U' },
  Bear: { Type: 'Creature - Bear', Cost: '{0}', Power: '2', Toughness: '2' },
  Giant: { Type: 'Creature - Giant', Cost: '{0}', Power: '15', Toughness: '15' },
  Wall: { Type: 'Creature - Wall', Cost: '{0}', Power: '0', Toughness: '5' },
  Reply: { Type: 'Instant', Cost: '{0}' },
  Drain: { Type: 'Sorcery', Cost: '{0}', Text: 'Each opponent loses 3 life.' },
  Infect8: { Type: 'Sorcery', Cost: '{0}', Text: 'Target player gets 8 poison counters.' },
  Infect7: { Type: 'Sorcery', Cost: '{0}', Text: 'Target player gets 7 poison counters.' },
  PingA: { Type: 'Creature - Imp', Cost: '{0}', Power: '1', Toughness: '1', Text: 'When PingA enters, target player loses 1 life.' },
  PingB: { Type: 'Creature - Imp', Cost: '{0}', Power: '1', Toughness: '1', Text: 'When PingB enters, target player loses 2 life.' },
  Warden: { Type: 'Creature - Human', Cost: '{0}', Power: '1', Toughness: '1', Text: 'Whenever another creature enters, you gain 1 life.' },
}

const q = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked?.question
const choice = (v: Viewer, port: string, label = '') => q(v)?.choices.find(c => c.port === port && c.label.includes(label))
function act(v: Viewer, port: string, label = '') {
  const x = choice(v, port, label)
  assert.ok(x, `${port} ${label} missing in ${JSON.stringify(q(v))}`)
  v.do({ do: 'answer', step: q(v)!.step, port, value: x.value })
}
function snapshotCheck(game: Game, viewers: Viewer[]) {
  const restored = new Game(game.rules, JSON.parse(JSON.stringify(game.data)))
  assert.deepEqual(restored.info(), game.info())
  for (const v of viewers) assert.deepEqual(restored.asked(v.seat), game.asked(v.seat))
  assert.deepEqual(restored.asked(null), game.asked(null))
  assert.equal(JSON.stringify(restored.data), JSON.stringify(game.data))
}
function turnsState(game: Game) {
  return (game.data.saved!.magic as { turns: Record<string, any> }).turns
}
function lifeOf(game: Game, seat: number | null) {
  return game.data.seats[seat!].stats[0]
}
function poisonOf(game: Game, seat: number | null) {
  return game.data.seats[seat!].stats[1]
}
function stepNext(all: Viewer[], game: Game) {
  const g = game.info().guide!
  const asker = all.find(v => q(v))
  assert.ok(asker, `No player asked at ${g.label}`)
  const cur = q(asker)!
  if (choice(asker, 'none')) act(asker, 'none')
  else if (choice(asker, 'block')) act(asker, 'block')
  else if (choice(asker, 'discard')) asker.do({ do: 'answer', step: cur.step, port: 'discard', ids: asker.hand().slice(0, cur.least).map(x => x.id) })
  else act(asker, 'pass')
}
function advanceToStep(all: Viewer[], game: Game, targetLabel: string) {
  for (let i = 0; i < 120; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined || g.label === targetLabel) return
    stepNext(all, game)
  }
  assert.fail(`Did not reach ${targetLabel}`)
}
function passRound(all: Viewer[], game: Game) {
  const beforeStack = game.info().guide!.stack.length
  const beforeLabel = game.info().guide!.label
  const beforeTurn = game.data.turn.n
  for (let i = 0; i < 12; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined) return
    if (g.stack.length !== beforeStack || g.label !== beforeLabel || game.data.turn.n !== beforeTurn) return
    const asker = all.find(v => q(v))
    assert.ok(asker, `No asker at ${g.label}`)
    if (q(asker)?.title === 'Order triggered abilities') {
      act(asker, 'stack')
      continue
    }
    act(asker, 'pass')
  }
  assert.fail(`Round stuck at ${beforeLabel}`)
}

function thgTable(t: TestContext, names = ['Ann', 'Bob', 'Cara', 'Dan']) {
  const dir = mkdtempSync(join(tmpdir(), 'magic-2hg-'))
  const magic = readOurs('plugins').get('magic') as Ours
  const zone = (label: string, owner: string, others: string) =>
    `<gamezone><label>${label}</label><isshared>no</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
  const info = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Library', 'no', 'no')}${zone('Graveyard', 'yes', 'yes')}${zone('Exiled', 'yes', 'yes')}${zone('Command', 'yes', 'yes')}${zone('Sideboard', 'yes', 'no')}
    <deckzone><label>Deck</label><shuffle>yes</shuffle><gamezonetoloadto>Library</gamezonetoloadto></deckzone>
    <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat>
    <playerstat><label>Poison</label><initialvalue>0</initialvalue></playerstat>
    <definition><kind>ISYOURFACEDOWNVISIBLE</kind></definition></plugin>`)
  const find = (plugin: string, want: { name: string }): Print | undefined =>
    cards[want.name] ? { plugin, name: want.name, set: 'S', faces: [want.name], fields: cards[want.name] } : undefined
  const front = (p: Print) => ({ url: `/img/${p.name}`, name: p.name, text: p.fields.Text ?? '', ...kindOf(magic, p.fields) })
  const services = {
    dir, ours: new Map([['magic', magic]]),
    plugins: { installed: new Map([['magic', { data: { info }, pictures: { state: () => 'here', wantOnly: () => {} }, folder: () => dir }]]), folder: () => dir },
    downloads: { keepOnly: () => {} },
    db: { find, get: () => undefined, evolvedFrom: () => new Set<string>() },
    mentions: new Mentions({ find, titled: () => [], named: () => new Map() } as never, { front, keywords: () => new Map() }),
    fronts: { front, back: () => '/img/back', other: () => null, face: () => null, artFile: () => null },
  } as unknown as Services
  let rooms = cardRooms(services)
  t.after(() => { rooms.close(); rmSync(dir, { recursive: true, force: true }) })
  const room = rooms.create('magic')
  room.game.rules.phases.splice(0, 9, ...phases)
  room.game.coin = () => true
  room.game.shuffle = () => {}
  const all = names.map(n => new Viewer(room, n))
  const loadDeck = (v: Viewer, list: string[]) => {
    v.do({ do: 'deck', name: 'D', text: ['Deck:', ...list.map(n => `1 ${n}`)].join('\n') })
  }
  const propose = () => {
    all[0].do({ do: 'propose', what: 'new-game', format: 'Two-Headed Giant', guided: 'turns' })
    const warn = all[0].got.findLast(m => m.t === 'chooseFormat')
    if (warn) all[0].do({ do: 'propose', what: 'new-game', format: 'Two-Headed Giant', guided: 'turns', confirmation: warn.confirmation })
    for (const v of all.slice(1)) v.do({ do: 'agree', yes: true })
  }
  // Default teams with clockwise([0,1,2,3]) = [2,0,1,3]: Team 1 = [Cara(2), Ann(0)], Team 2 = [Bob(1), Dan(3)].
  const start = (startingPrimary = 2, keepAll = true) => {
    propose()
    const chooser = all.find(v => q(v))!
    snapshotCheck(room.game, all)
    chooser.do({ do: 'answer', step: q(chooser)!.step, port: 'start', value: startingPrimary })
    if (keepAll) for (let i = 0; i < all.length; i++) act(all.find(v => q(v))!, 'keep')
  }
  return { room, all, game: room.game, loadDeck, propose, start, again: () => { rooms.close(); rooms = cardRooms(services); return rooms.get(room.id)! } }
}

const filler = (n: number, card = 'Plains') => Array.from({ length: n }, () => card)

test('Two-Headed Giant stays manual for invalid seat counts', t => {
  for (const names of [['Ann', 'Bob'], ['Ann', 'Bob', 'Cara']]) {
    const { all, game, loadDeck, propose } = thgTable(t, names)
    for (const v of all) loadDeck(v, filler(10))
    propose()
    assert.equal(game.guidanceActive, false)
    assert.equal(game.info().format, 'Two-Headed Giant')
    assert.equal(game.data.seats[0].stats[0], 30)
  }
})

test('2HG setup gives 30 shared life, free mulligan, skips turn 1 draw, and both teammates draw/land/discard', t => {
  const { all, game, loadDeck, start, again } = thgTable(t)
  const [ann, bob, cara, dan] = all
  for (const v of all) loadDeck(v, filler(12))
  start(2, false)
  // One free mulligan per player (CR 103.5c).
  for (let i = 0; i < 4; i++) {
    const asker = all.find(v => q(v))!
    act(asker, asker === cara ? 'mulligan' : 'keep')
  }
  assert.equal(q(cara)?.title, 'Opening hand')
  assert.equal(cara.hand().length, 7)
  act(cara, 'keep')

  for (const v of all) assert.equal(lifeOf(game, v.seat), 30)
  assert.equal(game.info().guide!.label, 'Upkeep')
  assert.deepEqual(turnsState(game).teams, [[2, 0], [1, 3]])
  snapshotCheck(game, all)

  // Starting team [Cara(2), Ann(0)] skips Turn 1 draw step (CR 103.8b, 810.6).
  passRound(all, game)
  assert.equal(game.info().guide!.label, 'Precombat main')
  assert.equal(cara.hand().length, 7)
  assert.equal(ann.hand().length, 7)

  // Both teammates on active team can play a land each on the team's turn (CR 805.4c).
  act(cara, 'land', 'Plains')
  assert.equal(choice(cara, 'land'), undefined)
  assert.ok(choice(ann, 'land', 'Plains'))
  act(ann, 'land', 'Plains')
  assert.equal(choice(ann, 'land'), undefined)

  // Advance to Turn 2: opposing team [Bob(1), Dan(3)] BOTH draw (CR 805.4b).
  advanceToStep(all, game, 'Draw')
  assert.equal(game.data.turn.n, 2)
  assert.equal(bob.hand().length, 8)
  assert.equal(dan.hand().length, 8)

  // Cleanup asks Bob to discard 1, then Dan to discard 1.
  advanceToStep(all, game, 'Cleanup')
  snapshotCheck(game, all)
  const resumed = again()
  const rAll = all.map((v, i) => new Viewer(resumed, ['Ann', 'Bob', 'Cara', 'Dan'][i], v.key))
  const firstDiscarder = rAll.find(v => q(v))!
  assert.equal(firstDiscarder.seat, bob.seat)
  firstDiscarder.do({ do: 'answer', step: q(firstDiscarder)!.step, port: 'discard', ids: [firstDiscarder.hand()[0].id] })
  const secondDiscarder = rAll.find(v => q(v))!
  assert.equal(secondDiscarder.seat, dan.seat)
  secondDiscarder.do({ do: 'answer', step: q(secondDiscarder)!.step, port: 'discard', ids: [secondDiscarder.hand()[0].id] })
  assert.equal(rAll[1].hand().length, 7)
  assert.equal(rAll[3].hand().length, 7)
  assert.equal(resumed.game.data.turn.n, 3)
})

test('2HG team priority requires all teammates to pass and resets when a teammate acts', t => {
  const { all, game, loadDeck, start, again } = thgTable(t)
  const [ann, bob, cara, dan] = all
  loadDeck(cara, [...filler(7), 'Plains'])
  loadDeck(ann, ['Reply', ...filler(10)])
  loadDeck(bob, ['Reply', ...filler(10)])
  loadDeck(dan, filler(11))
  start(2)
  advanceToStep(all, game, 'Precombat main')

  // Both teammates on the active team are prompted simultaneously (CR 805.5).
  assert.ok(q(cara))
  assert.ok(q(ann))
  assert.equal(q(bob), null)
  assert.equal(q(dan), null)

  // Cara passes; Ann still has priority while Cara waits.
  act(cara, 'pass')
  assert.equal(q(cara), null)
  assert.ok(q(ann))
  assert.equal(turnsState(game).passes, 0)
  snapshotCheck(game, all)

  // Ann casts Reply, resetting team priority so both teammates can act again.
  act(ann, 'cast', 'Reply')
  act(ann, 'confirm')
  assert.ok(q(cara))
  assert.ok(q(ann))
  assert.equal(turnsState(game).passes, 0)

  // Both teammates pass; now opposing team [Bob, Dan] gets priority together.
  act(cara, 'pass')
  act(ann, 'pass')
  assert.equal(q(cara), null)
  assert.equal(q(ann), null)
  assert.ok(q(bob))
  assert.ok(q(dan))
  assert.equal(turnsState(game).passes, 1)

  // Resume mid-team-priority and verify exact state agreement.
  const resumed = again()
  const rAll = all.map((v, i) => new Viewer(resumed, ['Ann', 'Bob', 'Cara', 'Dan'][i], v.key))
  assert.ok(q(rAll[1]))
  assert.ok(q(rAll[3]))
  act(rAll[1], 'cast', 'Reply')
  act(rAll[1], 'confirm')
  assert.ok(q(rAll[1]))
  assert.ok(q(rAll[3]))
  act(rAll[1], 'pass')
  act(rAll[3], 'pass')
  // Active team [Cara, Ann] gets priority again before Bob's Reply resolves.
  assert.equal(resumed.game.info().guide!.stack.length, 2)
  assert.ok(q(rAll[2]))
  assert.ok(q(rAll[0]))
})

test('2HG shared combat combines attackers/blockers across teammates and Drain hits each opponent', t => {
  const { all, game, loadDeck, start } = thgTable(t)
  const [ann, bob, cara, dan] = all
  loadDeck(cara, ['Bear', 'Drain', ...filler(10)])
  loadDeck(ann, ['Bear', ...filler(10)])
  loadDeck(bob, ['Wall', ...filler(10)])
  loadDeck(dan, filler(12))
  start(2)
  advanceToStep(all, game, 'Precombat main')

  // Cast Drain: hits BOTH opposing teammates (3 each = 6 shared life loss, CR 810.9).
  act(cara, 'cast', 'Drain')
  act(cara, 'confirm')
  passRound(all, game) // resolves Drain
  assert.equal(lifeOf(game, bob.seat), 24)
  assert.equal(lifeOf(game, dan.seat), 24)
  assert.equal(lifeOf(game, cara.seat), 30)

  // Cast bears on Turn 1 so they're ready on Turn 3.
  act(cara, 'cast', 'Bear')
  act(cara, 'confirm')
  passRound(all, game)
  act(ann, 'cast', 'Bear')
  act(ann, 'confirm')
  passRound(all, game)

  // Advance to Turn 2 so Bob casts Wall, then Turn 3 Declare attackers.
  advanceToStep(all, game, 'Declare attackers')
  assert.equal(game.data.turn.n, 1)
  advanceToStep(all, game, 'Precombat main')
  assert.equal(game.data.turn.n, 2)
  act(bob, 'cast', 'Wall')
  act(bob, 'confirm')
  passRound(all, game)
  advanceToStep(all, game, 'Declare attackers')
  assert.equal(game.data.turn.n, 2)
  advanceToStep(all, game, 'Postcombat main')
  advanceToStep(all, game, 'Declare attackers')
  assert.equal(game.data.turn.n, 3)
  snapshotCheck(game, all)

  // Both Cara's and Ann's Bears appear in the combined attack prompt (CR 805.10b).
  act(cara, 'toggle', 'Cara')
  act(cara, 'target', 'Attack Dan')
  act(cara, 'toggle', 'Ann')
  act(cara, 'target', 'Attack Bob')
  act(cara, 'attack')
  passRound(all, game)

  // Bob's Wall can block Cara's Bear even though it is attacking Dan (CR 805.10d)!
  assert.equal(game.info().guide!.label, 'Declare blockers')
  assert.ok(q(bob))
  snapshotCheck(game, all)
  act(bob, 'choose', 'Wall')
  act(bob, 'assign', 'Cara')
  act(bob, 'block')
  passRound(all, game)
  // Ann's Bear (2) goes through unblocked to Bob, lowering shared team life from 24 to 22.
  assert.equal(lifeOf(game, bob.seat), 22)
  assert.equal(lifeOf(game, dan.seat), 22)
})

test('2HG orders triggers from both active teammates together before nonactive team (CR 805.7)', t => {
  const { all, game, loadDeck, start } = thgTable(t)
  const [ann, bob, cara] = all
  loadDeck(cara, ['Warden', ...filler(10)])
  loadDeck(ann, ['Warden', ...filler(10)])
  loadDeck(bob, ['Warden', ...filler(10)])
  loadDeck(all[3], ['Bear', ...filler(10)])
  // Put Warden on Cara, Ann, Bob by letting Cara/Ann cast on turn 1, Bob on turn 2.
  start(2)
  advanceToStep(all, game, 'Precombat main')
  act(cara, 'cast', 'Warden')
  act(cara, 'confirm')
  passRound(all, game)
  act(ann, 'cast', 'Warden')
  act(ann, 'confirm')
  passRound(all, game) // resolves Ann's Warden -> Cara's Warden triggers onto stack
  passRound(all, game) // resolves Cara's Warden trigger
  assert.equal(lifeOf(game, cara.seat), 31)
  assert.equal(lifeOf(game, ann.seat), 31)

  advanceToStep(all, game, 'Declare attackers')
  advanceToStep(all, game, 'Precombat main')
  assert.equal(game.data.turn.n, 2)
  act(bob, 'cast', 'Warden')
  act(bob, 'confirm')
  passRound(all, game) // resolves Bob's Warden -> BOTH Cara & Ann Wardens trigger together
  assert.equal(q(cara)?.title, 'Order triggered abilities')
  assert.equal(q(cara)?.choices.length, 2)
})

test('2HG shared team losses: 0 life, 15 shared poison, failed draw and concession', t => {
  // 1) Shared life reaching 0 via two Giants on Turn 3.
  {
    const { all, game, loadDeck, start } = thgTable(t)
    const [ann, bob, cara] = all
    loadDeck(cara, ['Giant', ...filler(10)])
    loadDeck(ann, ['Giant', ...filler(10)])
    loadDeck(bob, filler(12))
    loadDeck(all[3], filler(12))
    start(2)
    advanceToStep(all, game, 'Precombat main')
    act(cara, 'cast', 'Giant')
    act(cara, 'confirm')
    passRound(all, game)
    act(ann, 'cast', 'Giant')
    act(ann, 'confirm')
    passRound(all, game)
    advanceToStep(all, game, 'Declare attackers')
    advanceToStep(all, game, 'Postcombat main')
    advanceToStep(all, game, 'Declare attackers')
    advanceToStep(all, game, 'Postcombat main')
    advanceToStep(all, game, 'Declare attackers')
    assert.equal(game.data.turn.n, 3)
    act(cara, 'toggle', 'Cara')
    act(cara, 'target', 'Attack Bob')
    act(cara, 'toggle', 'Ann')
    act(cara, 'target', 'Attack Dan')
    act(cara, 'attack')
    passRound(all, game)
    act(bob, 'block')
    passRound(all, game)
    assert.equal(lifeOf(game, bob.seat), 0)
    assert.equal(lifeOf(game, all[3].seat), 0)
    assert.deepEqual(game.info().guide!.winner, 2)
    assert.deepEqual(turnsState(game).winners, [2, 0])
    snapshotCheck(game, all)
  }

  // 2) Shared 15 poison counters (8 to Bob + 7 to Dan = 15 shared poison -> team loses, CR 810.10, 704.6b).
  {
    const { all, game, loadDeck, start } = thgTable(t)
    const [, bob, cara, dan] = all
    loadDeck(cara, ['Infect8', 'Infect7', ...filler(10)])
    for (const v of [all[0], bob, dan]) loadDeck(v, filler(12))
    start(2)
    advanceToStep(all, game, 'Precombat main')
    act(cara, 'cast', 'Infect8')
    act(cara, 'target', 'Bob')
    act(cara, 'confirm')
    passRound(all, game)
    assert.equal(poisonOf(game, bob.seat), 8)
    assert.equal(poisonOf(game, dan.seat), 8)
    assert.equal(game.info().guide!.winner, undefined)
    act(cara, 'cast', 'Infect7')
    act(cara, 'target', 'Dan')
    act(cara, 'confirm')
    passRound(all, game)
    assert.equal(poisonOf(game, bob.seat), 15)
    assert.equal(poisonOf(game, dan.seat), 15)
    assert.deepEqual(turnsState(game).winners, [2, 0])
  }

  // 3) Empty-library failed draw by one teammate loses for the whole team (CR 810.8a).
  {
    const { all, game, loadDeck, start } = thgTable(t)
    loadDeck(all[0], filler(10))
    loadDeck(all[1], filler(7)) // Bob has 0 cards left to draw on Turn 2!
    loadDeck(all[2], filler(10))
    loadDeck(all[3], filler(10))
    start(2)
    advanceToStep(all, game, 'Draw')
    assert.equal(game.info().guide!.winner, 2)
    assert.deepEqual(turnsState(game).winners, [2, 0])
  }

  // 4) Concession by one player immediately eliminates their whole team (CR 810.8b).
  {
    const { all, game, loadDeck, start, again } = thgTable(t)
    for (const v of all) loadDeck(v, filler(10))
    start(2)
    all[3].do({ do: 'out', on: true }) // Dan concedes -> Team 2 [Bob, Dan] loses immediately.
    assert.equal(game.info().guide!.winner, 2)
    assert.deepEqual(turnsState(game).winners, [2, 0])
    const resumed = again()
    assert.equal(resumed.game.info().guide!.winner, 2)
    assert.equal(resumed.game.asked(0), null)
  }
})
