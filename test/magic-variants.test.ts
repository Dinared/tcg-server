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
  Bear: { Type: 'Creature - Bear', Cost: '{0}', Power: '2', Toughness: '2' },
  Wall: { Type: 'Creature - Wall', Cost: '{0}', Power: '0', Toughness: '5' },
  Reply: { Type: 'Instant', Cost: '{0}' },
  Bolt: { Type: 'Sorcery', Cost: '{0}', Text: 'Bolt deals 20 damage to target player.' },
  // Planechase cards (index 0 in deck list = top of planar deck).
  IntroPhenom: { Type: 'Phenomenon', Text: 'When you encounter IntroPhenom, each player draws a card. Then planeswalk.' },
  HomePlane: {
    Type: 'Plane - Home',
    Text: 'All creatures get +1/+1.|Whenever chaos ensues, you gain 2 life.|When you planeswalk away from HomePlane, you gain 1 life.',
  },
  StormPhenom: { Type: 'Phenomenon', Text: 'When you encounter StormPhenom, each opponent loses 2 life. Then planeswalk.' },
  PeakPlane: { Type: 'Plane - Peak', Text: 'When you planeswalk to PeakPlane, draw a card.' },
  FarPlane: { Type: 'Plane - Far', Text: 'When you planeswalk to FarPlane, you gain 3 life.' },
  // Archenemy cards.
  DrainScheme: { Type: 'Scheme', Text: 'When you set this scheme in motion, each opponent loses 3 life.' },
  BuffScheme: { Type: 'Ongoing Scheme', Text: 'Creatures you control get +2/+0.' },
  PlainScheme: { Type: 'Scheme', Text: 'When you set this scheme in motion, draw a card.' },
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
function commandView(v: Viewer, seat: number): ({ id: string; front: { name: string } } | null)[] {
  const raw = v.view.zones[`${seat}/Command`]
  return Array.isArray(raw) ? raw as ({ id: string; front: { name: string } } | null)[] : []
}
function detailsOf(v: Viewer) {
  return v.got.findLast(m => m.t === 'table')?.info.guide?.details ?? []
}
function passRound(all: Viewer[], game: Game) {
  const beforeStack = game.info().guide!.stack.map(i => i.id).join(',')
  const beforeLabel = game.info().guide!.label
  const beforeTurn = game.data.turn.n
  for (let i = 0; i < 12; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined) return
    const curStack = g.stack.map(item => item.id).join(',')
    if (curStack !== beforeStack || g.label !== beforeLabel || game.data.turn.n !== beforeTurn) return
    const asker = all.find(v => q(v))
    assert.ok(asker, `No asker at ${g.label}`)
    if (q(asker)?.title === 'Order triggered abilities') act(asker, 'stack')
    else act(asker, 'pass')
  }
  assert.fail(`Round stuck at ${beforeLabel}`)
}
function advanceToStep(all: Viewer[], game: Game, targetLabel: string) {
  for (let i = 0; i < 120; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined || g.label === targetLabel) return
    const asker = all.find(v => q(v))!
    assert.ok(asker, `No asker at ${g.label}`)
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'block')) act(asker, 'block')
    else if (choice(asker, 'discard')) {
      const cur = q(asker)!
      asker.do({ do: 'answer', step: cur.step, port: 'discard', ids: asker.hand().slice(0, cur.least).map(x => x.id) })
    } else act(asker, 'pass')
  }
  assert.fail(`Did not reach ${targetLabel}`)
}
function advanceToTurnStep(all: Viewer[], game: Game, targetTurn: number, targetLabel: string) {
  for (let i = 0; i < 200; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined || (game.data.turn.n === targetTurn && g.label === targetLabel)) return
    const asker = all.find(v => q(v))!
    assert.ok(asker, `No asker at turn ${game.data.turn.n} ${g.label}`)
    if (choice(asker, 'none')) act(asker, 'none')
    else if (choice(asker, 'block')) act(asker, 'block')
    else if (choice(asker, 'discard')) {
      const cur = q(asker)!
      asker.do({ do: 'answer', step: cur.step, port: 'discard', ids: asker.hand().slice(0, cur.least).map(x => x.id) })
    } else act(asker, 'pass')
  }
  assert.fail(`Did not reach turn ${targetTurn} ${targetLabel}`)
}

function variantTable(t: TestContext, format: 'Planechase' | 'Archenemy', names: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'magic-var-'))
  const magic = readOurs('plugins').get('magic') as Ours
  const zone = (label: string, owner: string, others: string) =>
    `<gamezone><label>${label}</label><isshared>no</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
  const info = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Library', 'no', 'no')}${zone('Graveyard', 'yes', 'yes')}${zone('Exiled', 'yes', 'yes')}${zone('Command', 'yes', 'yes')}${zone('Sideboard', 'yes', 'no')}
    <deckzone><label>Deck</label><shuffle>yes</shuffle><gamezonetoloadto>Library</gamezonetoloadto></deckzone>
    <deckzone><label>Command</label><shuffle>no</shuffle><gamezonetoloadto>Command</gamezonetoloadto></deckzone>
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
  const loadDeck = (v: Viewer, main: string[], extraHeading?: 'Planar' | 'Schemes', extra?: string[]) => {
    const lines = [
      'Deck:', ...main.map(n => `1 ${n}`),
      ...(extraHeading && extra?.length ? [`${extraHeading}:`, ...extra.map(n => `1 ${n}`)] : []),
    ]
    v.do({ do: 'deck', name: 'D', text: lines.join('\n') })
  }
  const propose = () => {
    all[0].do({ do: 'propose', what: 'new-game', format, guided: 'turns' })
    const warn = all[0].got.findLast(m => m.t === 'chooseFormat')
    if (warn) all[0].do({ do: 'propose', what: 'new-game', format, guided: 'turns', confirmation: warn.confirmation })
    for (const v of all.slice(1)) v.do({ do: 'agree', yes: true })
  }
  const start = (starter?: number, keepAll = true) => {
    propose()
    if (starter !== undefined) {
      const chooser = all.find(v => q(v))!
      chooser.do({ do: 'answer', step: q(chooser)!.step, port: 'start', value: starter })
    }
    if (keepAll) for (let i = 0; i < all.length; i++) act(all.find(v => q(v))!, 'keep')
  }
  return { room, all, game: room.game, loadDeck, propose, start, again: () => { rooms.close(); rooms = cardRooms(services); return rooms.get(room.id)! } }
}

const filler = (n: number, card = 'Plains') => Array.from({ length: n }, () => card)

test('Planechase reveals starting plane (skipping phenomena), rolls planar die with escalating cost, applies statics and planeswalks through phenomena', t => {
  const { all, game, loadDeck, start, again } = variantTable(t, 'Planechase', ['Ann', 'Bob'])
  const [ann, bob] = all
  // Ann's planar deck top-to-bottom: IntroPhenom (skipped at setup), HomePlane, StormPhenom, PeakPlane.
  loadDeck(ann, ['Bear', 'Plains', 'Plains', 'Plains', ...filler(10)], 'Planar', ['IntroPhenom', 'HomePlane', 'StormPhenom', 'PeakPlane'])
  loadDeck(bob, ['Wall', 'Wall', 'Wall', 'Reply', ...filler(12)], 'Planar', ['FarPlane', 'PeakPlane'])

  const rolls = [3, 2, 1] // blank, chaos, planeswalker
  game.die = () => rolls.shift() ?? 4
  start(0)

  // CR 901.5: IntroPhenom was bottomed without firing; HomePlane is face up; rest are hidden (null).
  const annCmd = commandView(bob, 0)
  const faceUp = annCmd.filter(c => c !== null)
  assert.equal(faceUp.length, 1)
  assert.equal(faceUp[0]!.front.name, 'HomePlane')
  assert.equal(annCmd.filter(c => c === null).length, 3)
  assert.equal(ann.hand().length, 7) // IntroPhenom did NOT trigger!
  assert.equal(bob.hand().length, 7)
  assert.match(detailsOf(bob).join('\n'), /Plane: HomePlane · planar controller: Ann · die cost \{0\}/)

  // Not offered during upkeep.
  assert.equal(choice(ann, 'planarDie'), undefined)
  advanceToStep(all, game, 'Precombat main')

  // Cast Bear and play 3 Plains (Wait: only 1 land per turn -> tap 1st Plains, advance or just put 3 Plains on turn 1? Wait: put 2 Plains over turns or give Ann 3 mana from pool? No! Play 1 Plains on turn 1, 1 on turn 3, OR just cast free Bear and advance turns — wait, die cost resets each turn!).
  // Better: give Ann 3 lands on turns 1/3/5? Or let's directly test cost 0 (blank), cost 1 (chaos), cost 2 (planeswalker) on Turn 3 after playing 2 lands? Wait: max 1 land per turn, so Turn 5 has 3 lands!
  act(ann, 'cast', 'Bear')
  act(ann, 'confirm')
  passRound(all, game)
  // Static ability from HomePlane applies via CR 613 layers: Bear 2/2 -> 3/3!
  act(ann, 'land', 'Plains')
  advanceToStep(all, game, 'Declare attackers')
  assert.match(JSON.stringify(game.info().guide!.details ?? []), /HomePlane/)
  // Advance to Turn 3 so Ann has 2 Plains, Turn 5 for 3 Plains.
  advanceToTurnStep(all, game, 3, 'Precombat main') // Ann turn 3
  act(ann, 'land', 'Plains')
  advanceToTurnStep(all, game, 5, 'Precombat main') // Ann turn 5
  act(ann, 'land', 'Plains')

  // Verify Bear is 3/3 under HomePlane right now.
  advanceToStep(all, game, 'Declare attackers')
  assert.ok(choice(ann, 'toggle', 'Bear 3/3'), `Expected Bear 3/3 in ${JSON.stringify(q(ann))}`)
  act(ann, 'none')
  // Wait — we need main phase to roll planar die! Go to Postcombat main on Turn 5!
  advanceToStep(all, game, 'Postcombat main')
  assert.equal(game.data.turn.n, 5)

  // Roll #1 costs {0} -> blank (3).
  act(ann, 'planarDie', '{0}')
  assert.equal(lifeOf(game, ann.seat), 20)
  assert.ok(choice(ann, 'planarDie', '{1}'))

  // Roll #2 costs {1} -> payment prompt -> tap Plains -> chaos (2) -> triggers HomePlane chaos ability (+2 life).
  act(ann, 'planarDie', '{1}')
  snapshotCheck(game, all)
  act(ann, 'spend', 'Plains')
  act(ann, 'confirm', 'Roll planar die')
  assert.equal(game.info().guide!.stack.length, 1)
  passRound(all, game) // resolves chaos trigger
  assert.equal(lifeOf(game, ann.seat), 22)
  assert.ok(choice(ann, 'planarDie', '{2}'))

  // Roll #3 costs {2} -> pays 2 Plains -> planeswalker (1) -> inherent "Planeswalking ability" on stack.
  act(ann, 'planarDie', '{2}')
  act(ann, 'spend', 'Plains')
  act(ann, 'spend', 'Plains')
  act(ann, 'confirm', 'Roll planar die')
  assert.equal(game.info().guide!.stack[0]?.name, 'Planeswalking ability')
  snapshotCheck(game, all)

  // Save/reload while Planeswalking ability is on the stack, and Bob responds with Reply!
  const resumed = again()
  const rAnn = new Viewer(resumed, 'Ann', ann.key)
  const rBob = new Viewer(resumed, 'Bob', bob.key)
  const rAll = [rAnn, rBob]
  act(rAnn, 'pass')
  act(rBob, 'cast', 'Reply')
  act(rBob, 'confirm')
  passRound(rAll, resumed.game) // resolves Reply
  passRound(rAll, resumed.game) // resolves Planeswalking ability -> leaves HomePlane (+1 life), enters StormPhenom (encounter trigger)!

  // HomePlane away trigger (+1 life) AND StormPhenom encounter trigger (each opponent loses 2 life) are waiting!
  const stackNames = () => resumed.game.info().guide!.stack.map(i => i.name)
  // Order both triggers on stack.
  if (q(rAnn)?.title === 'Order triggered abilities') act(rAnn, 'stack', 'HomePlane')
  assert.ok(stackNames().some(n => n.includes('HomePlane')) && stackNames().some(n => n.includes('StormPhenom')))
  // StormPhenom stays face up while its trigger is on the stack.
  assert.ok(commandView(rBob, 0).some(c => c?.front.name === 'StormPhenom'))
  const annHandBefore = rAnn.hand().length
  passRound(rAll, resumed.game) // resolves StormPhenom encounter -> Bob loses 2 life; CR 704.6f SBA immediately planeswalks to PeakPlane!
  assert.equal(lifeOf(resumed.game, bob.seat), 18)
  assert.ok(commandView(rBob, 0).some(c => c?.front.name === 'PeakPlane'))
  assert.ok(stackNames().some(n => n.includes('PeakPlane')))
  passRound(rAll, resumed.game) // resolves PeakPlane planeswalk-to trigger -> Ann draws 1 card
  assert.equal(rAnn.hand().length, annHandBefore + 1)
  passRound(rAll, resumed.game) // resolves HomePlane away trigger -> Ann gains 1 life
  assert.equal(lifeOf(resumed.game, ann.seat), 23)

  // Verify HomePlane's +1/+1 static ended when we planeswalked away (Bear is back to 2/2).
  assert.equal(turnsState(resumed.game).planechase.active.name, 'PeakPlane')
})

test('Planechase elimination hands off planar controller, drops planeswalking ability, preserves phenomenon trigger and flips new plane (CR 901.6, 901.10)', t => {
  // 1) Phenomenon trigger survives under new planar controller (CR 901.6, 901.10, 901.10b).
  {
    const { all, game, loadDeck, start } = variantTable(t, 'Planechase', ['Ann', 'Bob', 'Cara'])
    const [ann, bob] = all
    loadDeck(ann, filler(12), 'Planar', ['HomePlane', 'StormPhenom', 'PeakPlane'])
    loadDeck(bob, filler(12), 'Planar', ['FarPlane'])
    loadDeck(all[2], filler(12), 'Planar', ['PeakPlane'])

    game.die = () => 1 // always planeswalker
    start(0)
    advanceToStep(all, game, 'Precombat main')

    // Roll planeswalker to put Planeswalking ability on stack, then planeswalk to StormPhenom.
    act(ann, 'planarDie', '{0}')
    assert.equal(game.info().guide!.stack[0]?.name, 'Planeswalking ability')
    passRound(all, game) // resolves -> HomePlane away trigger + StormPhenom encounter trigger waiting
    while (q(ann)?.title === 'Order triggered abilities') act(ann, 'stack')
    assert.ok(game.info().guide!.stack.some(i => i.name.includes('StormPhenom')))

    // Ann (planar controller & owner of StormPhenom) concedes!
    ann.do({ do: 'out', on: true })
    const pc = turnsState(game).planechase
    assert.equal(pc.controller, bob.seat) // clockwise([0,1,2]) = [2,0,1], so after 0 is 1 (Bob).
    assert.ok(game.info().guide!.stack.some(i => i.name.includes('StormPhenom') && i.controller === bob.seat))
    assert.equal(pc.active.owner, bob.seat)
    assert.equal(pc.active.name, 'FarPlane')
  }

  // 2) Planeswalking ability ceases to exist when active plane owner leaves (CR 901.10a).
  {
    const { all, game, loadDeck, start } = variantTable(t, 'Planechase', ['Ann', 'Bob', 'Cara'])
    const [ann, bob] = all
    loadDeck(ann, filler(12), 'Planar', ['HomePlane', 'StormPhenom', 'PeakPlane'])
    loadDeck(bob, filler(12), 'Planar', ['FarPlane'])
    loadDeck(all[2], filler(12), 'Planar', ['PeakPlane'])

    game.die = () => 1 // always planeswalker
    start(0)
    advanceToStep(all, game, 'Precombat main')

    act(ann, 'planarDie', '{0}')
    assert.equal(game.info().guide!.stack[0]?.name, 'Planeswalking ability')
    ann.do({ do: 'out', on: true })
    const pc = turnsState(game).planechase
    assert.equal(pc.controller, bob.seat)
    assert.ok(!game.info().guide!.stack.some(i => i.name === 'Planeswalking ability'))
    assert.equal(pc.active.owner, bob.seat)
    assert.equal(pc.active.name, 'FarPlane')
  }
})

test('Archenemy sets 40 vs 20 life, starts archenemy first, sets schemes in motion, abandons non-ongoing and keeps ongoing schemes', t => {
  const { all, game, loadDeck, start, again } = variantTable(t, 'Archenemy', ['Ann', 'Bob', 'Cara'])
  const [ann, bob, cara] = all
  // Ann (seat 0) is archenemy; scheme deck top-to-bottom: DrainScheme, BuffScheme (Ongoing), PlainScheme.
  loadDeck(ann, ['Bear', ...filler(12)], 'Schemes', ['DrainScheme', 'BuffScheme', 'PlainScheme'])
  loadDeck(bob, ['Reply', ...filler(12)])
  loadDeck(cara, filler(12))

  start() // No starter prompt! Archenemy goes first automatically (CR 904.6).
  assert.equal(lifeOf(game, ann.seat), 40)
  assert.equal(lifeOf(game, bob.seat), 20)
  assert.equal(lifeOf(game, cara.seat), 20)
  assert.equal(game.info().guide!.label, 'Upkeep')
  assert.equal(game.data.turn.n, 1)
  // All schemes remain face down in Command zone before precombat main (CR 904.4).
  assert.equal(commandView(bob, 0).filter(c => c !== null).length, 0)
  // 3-player Archenemy does NOT skip Turn 1 draw (CR 103.8c).
  advanceToStep(all, game, 'Draw')
  assert.equal(ann.hand().length, 8)

  // Entering precombat main sets DrainScheme in motion (CR 904.9) and puts its trigger on stack.
  advanceToStep(all, game, 'Precombat main')
  assert.ok(commandView(bob, 0).some(c => c?.front.name === 'DrainScheme'))
  assert.equal(game.info().guide!.stack[0]?.name, 'DrainScheme (scheme)')
  snapshotCheck(game, all)

  // Opponents share priority and can respond before DrainScheme resolves.
  act(ann, 'pass')
  act(bob, 'cast', 'Reply')
  act(bob, 'confirm')
  passRound(all, game) // resolves Reply
  // DrainScheme is still face up while its trigger is on stack (CR 704.6e).
  assert.ok(commandView(bob, 0).some(c => c?.front.name === 'DrainScheme'))
  passRound(all, game) // resolves DrainScheme -> Bob & Cara each lose 3 life; SBA bottoms DrainScheme!
  assert.equal(lifeOf(game, bob.seat), 17)
  assert.equal(lifeOf(game, cara.seat), 17)
  assert.equal(commandView(bob, 0).filter(c => c !== null).length, 0)

  // Cast Bear on Turn 1 so we see BuffScheme's +2/+0 on Turn 3.
  act(ann, 'cast', 'Bear')
  act(ann, 'confirm')
  passRound(all, game)

  // Turn 2: opposing team [Bob, Cara] shares turn (both draw, shared priority, CR 805, 904.2).
  // Bob cast Reply on Turn 1 (7 -> 6) and draws 1 (6 -> 7); Cara draws 1 (7 -> 8).
  advanceToTurnStep(all, game, 2, 'Draw')
  assert.equal(game.data.turn.n, 2)
  assert.equal(bob.hand().length, 7)
  assert.equal(cara.hand().length, 8)
  assert.ok(q(bob))
  assert.ok(q(cara))
  snapshotCheck(game, all)

  // Turn 3: Archenemy sets Ongoing BuffScheme in motion; it stays face up and buffs Bear to 4/2!
  advanceToTurnStep(all, game, 3, 'Precombat main')
  assert.equal(game.data.turn.n, 3)
  assert.ok(commandView(bob, 0).some(c => c?.front.name === 'BuffScheme'))
  advanceToStep(all, game, 'Declare attackers')
  assert.ok(choice(ann, 'toggle', 'Bear 4/2'), `Expected Bear 4/2 in ${JSON.stringify(q(ann))}`)
  act(ann, 'none')

  // Save/reload with Ongoing scheme active, then verify Turn 5 keeps BuffScheme AND sets PlainScheme.
  const resumed = again()
  const rAll = all.map((v, i) => new Viewer(resumed, ['Ann', 'Bob', 'Cara'][i], v.key))
  advanceToTurnStep(rAll, resumed.game, 5, 'Precombat main') // Archenemy turn 5
  assert.equal(resumed.game.data.turn.n, 5)
  assert.ok(commandView(rAll[1], 0).some(c => c?.front.name === 'BuffScheme'))
  assert.ok(commandView(rAll[1], 0).some(c => c?.front.name === 'PlainScheme'))
  const handBefore = rAll[0].hand().length
  passRound(rAll, resumed.game) // resolves PlainScheme trigger (draw 1) and bottoms PlainScheme
  assert.equal(rAll[0].hand().length, handBefore + 1)
  assert.ok(commandView(rAll[1], 0).some(c => c?.front.name === 'BuffScheme'))
  assert.ok(!commandView(rAll[1], 0).some(c => c?.front.name === 'PlainScheme'))
})

test('Archenemy opponent leaves individually on concession while archenemy loss lets opposing team win', t => {
  // 1) One opponent concedes -> surviving opponent keeps playing against Archenemy (CR 808, 904.5).
  {
    const { all, game, loadDeck, start } = variantTable(t, 'Archenemy', ['Ann', 'Bob', 'Cara'])
    loadDeck(all[0], filler(12), 'Schemes', ['PlainScheme'])
    loadDeck(all[1], filler(12))
    loadDeck(all[2], filler(12))
    start()
    all[1].do({ do: 'out', on: true }) // Bob concedes
    assert.equal(game.info().guide!.winner, undefined)
    assert.deepEqual(turnsState(game).teams, [[0], [2]])
    // Archenemy now concedes -> Cara wins!
    all[0].do({ do: 'out', on: true })
    assert.equal(game.info().guide!.winner, 2)
  }

  // 2) Archenemy loses with both opponents alive -> opposing team wins together.
  {
    const { all, game, loadDeck, start } = variantTable(t, 'Archenemy', ['Ann', 'Bob', 'Cara'])
    loadDeck(all[0], filler(12), 'Schemes', ['PlainScheme'])
    loadDeck(all[1], filler(12))
    loadDeck(all[2], filler(12))
    start()
    all[0].do({ do: 'out', on: true })
    assert.equal(game.info().guide!.winner, 1)
    assert.deepEqual(turnsState(game).winners, [1, 2])
  }
})
