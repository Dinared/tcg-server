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
  Island: { Type: 'Basic Land - Island', ColorID: 'U' },
  Swamp: { Type: 'Basic Land - Swamp', ColorID: 'B' },
  Forest: { Type: 'Basic Land - Forest', ColorID: 'G' },
  Wastes: { Type: 'Basic Land' },
  Alpha: { Type: 'Legendary Creature - Cat', Cost: '{W}', Power: '12', Toughness: '12', ColorID: 'W', Text: 'Partner' },
  Beta: { Type: 'Legendary Creature - Dog', Cost: '{U}', Power: '10', Toughness: '10', ColorID: 'U', Text: 'Partner' },
  Solo: { Type: 'Legendary Creature - Giant', Cost: '{W}', Power: '4', Toughness: '4', ColorID: 'W' },
  Titan: { Type: 'Legendary Creature - Elder', Cost: '{0}', Power: '21', Toughness: '21', ColorID: 'W' },
  Brute: { Type: 'Legendary Creature - Ogre', Cost: '{0}', Power: '11', Toughness: '11', ColorID: 'W' },
  Brawler: { Type: 'Legendary Creature - Knight', Cost: '{0}', Power: '5', Toughness: '5', ColorID: 'U' },
  Bear: { Type: 'Creature - Bear', Cost: '{0}', Power: '4', Toughness: '4' },
  Blocker: { Type: 'Creature - Wall', Cost: '{0}', Power: '5', Toughness: '5' },
  Reply: { Type: 'Instant', Cost: '{0}' },
}

const q = (v: Viewer) => v.got.findLast(m => m.t === 'asked')?.asked?.question
const choice = (v: Viewer, port: string, label = '') => q(v)?.choices.find(c => c.port === port && c.label.includes(label))
function act(v: Viewer, port: string, label = '') {
  const x = choice(v, port, label)
  assert.ok(x, `${port} ${label} missing in ${JSON.stringify(q(v))}`)
  v.do({ do: 'answer', step: q(v)!.step, port, value: x.value })
}
function passAll(viewers: Viewer[]) {
  for (let i = 0; i < viewers.length; i++) {
    const asker = viewers.find(v => q(v))
    assert.ok(asker, `No player asked on pass ${i + 1}`)
    act(asker, 'pass')
  }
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
function detailsOf(v: Viewer) {
  return v.got.findLast(m => m.t === 'table')?.info.guide?.details ?? []
}
function commandView(v: Viewer, seat: number) {
  return v.view.zones[`${seat}/Command`] as ({ id: string; front: { name: string } } | null)[]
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
  for (let i = 0; i < 80; i++) {
    const g = game.info().guide!
    if (g.winner !== undefined || g.label === targetLabel) return
    stepNext(all, game)
  }
  assert.fail(`Did not reach ${targetLabel}`)
}
function finishTurn(all: Viewer[], game: Game) {
  const start = game.data.turn.n
  for (let i = 0; i < 80 && game.data.turn.n === start && game.info().guide!.winner === undefined; i++) {
    stepNext(all, game)
  }
  assert.notEqual(game.data.turn.n, start, `Turn ${start} did not end`)
}

function commanderTable(t: TestContext, names = ['Ann', 'Bob']) {
  const dir = mkdtempSync(join(tmpdir(), 'magic-cmd-'))
  const magic = readOurs('plugins').get('magic') as Ours
  const zone = (label: string, owner: string, others: string) =>
    `<gamezone><label>${label}</label><isshared>no</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
  // Match data/plugins/magic/files/plugininfo.txt (Command is hidden until CR 103.2c turns cards face up).
  const info = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Library', 'no', 'no')}${zone('Graveyard', 'yes', 'yes')}${zone('Exiled', 'yes', 'yes')}${zone('Command', 'no', 'no')}${zone('Sideboard', 'yes', 'no')}
    <deckzone><label>Deck</label><shuffle>yes</shuffle><gamezonetoloadto>Library</gamezonetoloadto></deckzone>
    <deckzone><label>Command</label><shuffle>yes</shuffle><gamezonetoloadto>Command</gamezonetoloadto></deckzone>
    <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat>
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
  const loadDeck = (v: Viewer, commanders: string[], main: Record<string, number>) => {
    const lines = [
      ...(commanders.length ? ['Commander:', ...commanders.map(c => `1 ${c}`)] : []),
      'Deck:',
      ...Object.entries(main).map(([n, k]) => `${k} ${n}`),
    ]
    v.do({ do: 'deck', name: 'D', text: lines.join('\n') })
  }
  const propose = (format: 'Commander' | 'Brawl', guided: 'turns' | true = 'turns') => {
    all[0].do({ do: 'propose', what: 'new-game', format, guided })
    const warn = all[0].got.findLast(m => m.t === 'chooseFormat')
    if (warn) all[0].do({ do: 'propose', what: 'new-game', format, guided, confirmation: warn.confirmation })
    for (const v of all.slice(1)) v.do({ do: 'agree', yes: true })
  }
  const start = (format: 'Commander' | 'Brawl', starter = 0, keepAll = true) => {
    propose(format, 'turns')
    const chooser = all.find(v => q(v))!
    chooser.do({ do: 'answer', step: q(chooser)!.step, port: 'start', value: starter })
    if (keepAll) for (let i = 0; i < all.length; i++) act(all.find(v => q(v))!, 'keep')
  }
  return { room, all, game: room.game, loadDeck, propose, start, again: () => { rooms.close(); rooms = cardRooms(services); return rooms.get(room.id)! } }
}

const bottom = (v: Viewer, n: number) => v.do({ do: 'answer', step: q(v)!.step, port: 'bottom', ids: v.hand().slice(0, n).map(c => c.id) })

test('Commander and Brawl setup matrix: life, free mulligans, starter draw, CR 103.2c face-up command zone and reload', t => {
  // 1. Commander duel: 40 life, 0 free mulligans (bottom 1 then 2), starter skips draw step.
  const c2 = commanderTable(t, ['Ann', 'Bob'])
  const [a2, b2] = c2.all
  c2.loadDeck(a2, ['Solo'], { Plains: 99 })
  c2.loadDeck(b2, ['Solo'], { Plains: 99 })
  c2.start('Commander', 0, false)
  // Commanders are face up in Command before dealing (visible to opponents and spectators) and never shuffled into Library.
  const spec2 = new Viewer(c2.room, 'Observer', null, true)
  assert.deepEqual(commandView(a2, 0).map(c => c?.front.name), ['Solo'])
  assert.deepEqual(commandView(b2, 0).map(c => c?.front.name), ['Solo'])
  assert.deepEqual(commandView(spec2, 0).map(c => c?.front.name), ['Solo'])
  assert.equal(c2.game.data.seats[0].piles.Library.length, 92)
  assert.equal(c2.game.data.seats[0].stats[0], 40)
  snapshotCheck(c2.game, c2.all)
  const r2 = c2.again(), ra2 = new Viewer(r2, 'Ann', a2.key), rb2 = new Viewer(r2, 'Bob', b2.key)
  assert.deepEqual(commandView(rb2, 0).map(c => c?.front.name), ['Solo'])
  act(ra2, 'mulligan'); act(rb2, 'keep')
  assert.equal(q(ra2)?.least, 1)
  bottom(ra2, 1)
  act(ra2, 'mulligan')
  assert.equal(q(ra2)?.least, 2)
  bottom(ra2, 2)
  act(ra2, 'keep')
  assert.equal(r2.game.info().guide!.label, 'Upkeep')
  passAll([ra2, rb2])
  assert.equal(r2.game.info().guide!.label, 'Precombat main')
  assert.equal(ra2.hand().length, 5)
  assert.equal(commandView(ra2, 0).length, 1)

  // 2. Commander 4-player FFA: 40 life, 1 free mulligan (bottom 0 then 1), starter draws on turn 1, clockwise order.
  const c4 = commanderTable(t, ['Ann', 'Bob', 'Cara', 'Dan'])
  for (const v of c4.all) c4.loadDeck(v, ['Solo'], { Plains: 99 })
  c4.start('Commander', 0, false)
  assert.equal(c4.game.data.seats[0].stats[0], 40)
  act(c4.all[0], 'mulligan')
  for (let i = 1; i < 4; i++) act(c4.all.find(v => q(v))!, 'keep')
  // First mulligan is free (no bottom prompt).
  assert.equal(q(c4.all[0])?.title, 'Opening hand')
  assert.equal(c4.all[0].hand().length, 7)
  act(c4.all[0], 'mulligan')
  assert.equal(q(c4.all[0])?.least, 1)
  bottom(c4.all[0], 1)
  act(c4.all[0], 'keep')
  assert.equal(c4.all[0].hand().length, 6)
  assert.equal(c4.game.info().guide!.label, 'Upkeep')
  passAll(c4.all)
  assert.equal(c4.game.info().guide!.label, 'Draw')
  assert.equal(c4.all[0].hand().length, 7)
  assert.deepEqual(c4.game.data.saved!.magic && (c4.game.data.saved!.magic as { seats: number[] }).seats, [2, 0, 1, 3])

  // 3. Brawl duel: 25 life, 1 free mulligan (bottom 0 then 1), starter skips draw step.
  const b2t = commanderTable(t, ['Ann', 'Bob'])
  for (const v of b2t.all) b2t.loadDeck(v, ['Solo'], { Plains: 59 })
  b2t.start('Brawl', 0, false)
  assert.equal(b2t.game.data.seats[0].stats[0], 25)
  act(b2t.all[0], 'mulligan'); act(b2t.all[1], 'keep')
  assert.equal(q(b2t.all[0])?.title, 'Opening hand')
  act(b2t.all[0], 'mulligan')
  assert.equal(q(b2t.all[0])?.least, 1)
  bottom(b2t.all[0], 1)
  act(b2t.all[0], 'keep')
  assert.equal(b2t.game.info().guide!.label, 'Upkeep')
  passAll(b2t.all)
  assert.equal(b2t.game.info().guide!.label, 'Precombat main')

  // 4. Brawl 3-player FFA: 30 life, ONLY 1 free mulligan (bottom 0 then 1), starter gets Upkeep then Draw.
  const b3 = commanderTable(t, ['Ann', 'Bob', 'Cara'])
  for (const v of b3.all) b3.loadDeck(v, ['Solo'], { Plains: 59 })
  b3.start('Brawl', 0, false)
  assert.equal(b3.game.data.seats[0].stats[0], 30)
  act(b3.all[0], 'mulligan')
  for (let i = 1; i < 3; i++) act(b3.all.find(v => q(v))!, 'keep')
  assert.equal(q(b3.all[0])?.title, 'Opening hand')
  act(b3.all[0], 'mulligan')
  assert.equal(q(b3.all[0])?.least, 1)
  bottom(b3.all[0], 1)
  act(b3.all[0], 'keep')
  assert.equal(b3.game.info().guide!.label, 'Upkeep')
  assert.equal(b3.all[0].hand().length, 6)
  passAll(b3.all)
  assert.equal(b3.game.info().guide!.label, 'Draw')
  assert.equal(b3.all[0].hand().length, 7)
})

test('command-zone casting, tax, cancel vs countered cast, CR 903.9a choices, Brawl tax and duplicate-copy isolation', t => {
  const { all: [a, b], game, loadDeck, start, again } = commanderTable(t)
  // Include a warning-overridden duplicate copy of Solo in Ann's hand; it is NOT a commander.
  loadDeck(a, ['Solo'], { Solo: 1, Plains: 20 })
  loadDeck(b, [], { Blocker: 1, Plains: 20 })
  start('Commander', 0)
  advanceToStep([a, b], game, 'Precombat main')

  // Cancel during payment does NOT raise tax.
  act(a, 'land', 'Plains')
  act(a, 'command', 'Solo')
  assert.equal(q(a)?.title, 'Pay for the spell')
  act(a, 'cancel')
  assert.deepEqual(detailsOf(a), [])
  assert.equal(commandView(a, 0).length, 1)

  // Completed cast raises tax immediately and bypasses the legacy battlefield-entry tax hook.
  act(a, 'command', 'Solo')
  act(a, 'spend', 'Plains')
  act(a, 'confirm')
  assert.ok(detailsOf(a).some(line => line.includes('Solo (Ann) · tax {2}')))
  assert.equal(commandView(a, 0).length, 0)
  const soloOnStack = game.info().guide!.stack[0]
  assert.equal(soloOnStack.name, 'Solo')
  const rawStackCard = (turnsState(game).stack as { card: { tax?: number; ext?: Record<string, unknown> } }[])[0].card
  assert.equal(rawStackCard.tax, undefined)
  assert.equal(rawStackCard.ext?.designated, '0:0')

  // Simulate countering Solo on the stack by moving it to graveyard; CR 903.9a prompts owner immediately.
  const stackItem = (turnsState(game).stack as any[]).pop()!
  stackItem.card.zone = 'Graveyard'
  stackItem.card.up = false
  game.data.seats[0].piles.Graveyard.push(stackItem.card)
  act(a, 'pass')
  assert.equal(q(a)?.title, 'Commander')
  assert.equal(q(b), null)
  assert.match(q(a)!.text, /graveyard/)
  snapshotCheck(game, [a, b])
  const r1 = again(), a1 = new Viewer(r1, 'Ann', a.key), b1 = new Viewer(r1, 'Bob', b.key)
  assert.deepEqual(q(a1), q(a))
  act(a1, 'command')
  assert.equal(commandView(a1, 0).length, 1)
  assert.equal(r1.game.data.seats[0].piles.Graveyard.length, 0)

  // Next turn: cast duplicate Solo from hand for {W} (no tax!), and verify it triggers neither 903.9a nor tax increase.
  finishTurn([a1, b1], r1.game)
  advanceToStep([a1, b1], r1.game, 'Precombat main')
  act(b1, 'cast', 'Blocker'); act(b1, 'confirm'); passAll([b1, a1])
  finishTurn([a1, b1], r1.game)
  advanceToStep([a1, b1], r1.game, 'Precombat main')
  // Only 1 Plains in play, so taxed Solo from command zone cannot be cast, only duplicate from hand.
  assert.equal(choice(a1, 'command', 'Solo'), undefined)
  act(a1, 'cast', 'Solo')
  act(a1, 'spend', 'Plains')
  act(a1, 'confirm')
  assert.ok(detailsOf(a1).some(line => line.includes('tax {2}')))
  assert.ok(!detailsOf(a1).some(line => line.includes('tax {4}')))
  passAll([a1, b1])
  // Play 2 more Plains over the next turns so Ann can cast her real commander for {W} + {2}.
  act(a1, 'land', 'Plains')
  finishTurn([a1, b1], r1.game)
  finishTurn([a1, b1], r1.game)
  advanceToStep([a1, b1], r1.game, 'Precombat main')
  act(a1, 'land', 'Plains')
  act(a1, 'command', 'Solo')
  assert.match(q(a1)!.text, /plus \{2\} commander tax/)
  act(a1, 'spend', 'Plains')
  // Save and reload mid-payment with tax locked in.
  snapshotCheck(r1.game, [a1, b1])
  const r2 = again(), a2 = new Viewer(r2, 'Ann', a.key), b2 = new Viewer(r2, 'Bob', b.key)
  assert.deepEqual(q(a2), q(a1))
  act(a2, 'spend', 'Plains')
  act(a2, 'spend', 'Plains')
  act(a2, 'confirm')
  passAll([a2, b2])
  assert.ok(detailsOf(a2).some(line => line.includes('tax {4}')))

  // Kill the real commander (and the duplicate copy) in combat via Bob's 5/5 Blocker.
  advanceToStep([a2, b2], r2.game, 'Declare attackers')
  // Turn 5: real Solo was cast THIS turn (summoning sick), so only the duplicate copy may attack; attack with both on turn 7.
  const attackChoices = q(a2)!.choices.filter(c => c.port === 'toggle')
  assert.equal(attackChoices.length, 1)
  act(a2, 'none')
  finishTurn([a2, b2], r2.game)
  finishTurn([a2, b2], r2.game)
  advanceToStep([a2, b2], r2.game, 'Declare attackers')
  const toggleChoices = q(a2)!.choices.filter(c => c.port === 'toggle')
  assert.equal(toggleChoices.length, 2)
  act(a2, 'toggle', toggleChoices[0].label)
  act(a2, 'toggle', toggleChoices[1].label)
  act(a2, 'attack')
  passAll([a2, b2])
  // Block the real commander (ext.designated === '0:0').
  const realSolo = r2.game.data.table.filter(c => c.holder === 0 && c.up && !c.on)
    .map((c, i) => ({ c, i })).find(x => x.c.ext?.designated === '0:0')!
  act(b2, 'choose', 'Blocker')
  act(b2, 'assign', `#${realSolo.i + 1} Solo`)
  act(b2, 'block')
  passAll([a2, b2])
  // Real commander died -> 903.9a prompt; choose "Leave it there".
  assert.equal(q(a2)?.title, 'Commander')
  act(a2, 'stay')
  assert.equal(q(a2)?.title, 'Combat damage')
  // Not re-prompted on subsequent passes, and not castable from command zone.
  passAll([a2, b2])
  assert.equal(q(a2)?.title, 'End of combat')
  assert.equal(r2.game.data.seats[0].piles.Graveyard.some(c => c.ext?.designated === '0:0'), true)

  // Moving the commander from graveyard to exile prompts 903.9a again (new zone instance!).
  const grave = r2.game.data.seats[0].piles.Graveyard
  const [exiled] = grave.splice(grave.findIndex(c => c.ext?.designated === '0:0'), 1)
  exiled.zone = 'Exiled'
  r2.game.data.seats[0].piles.Exiled.push(exiled)
  act(a2, 'pass')
  assert.equal(q(a2)?.title, 'Commander')
  assert.match(q(a2)!.text, /exile/)
  act(a2, 'command')
  assert.equal(commandView(a2, 0).length, 1)
  assert.equal(r2.game.data.seats[0].piles.Exiled.length, 0)

  // Brawl also charges commander tax.
  const br = commanderTable(t)
  br.loadDeck(br.all[0], ['Solo'], { Plains: 20 })
  br.loadDeck(br.all[1], [], { Plains: 20 })
  br.start('Brawl', 0)
  advanceToStep(br.all, br.game, 'Precombat main')
  act(br.all[0], 'land', 'Plains')
  act(br.all[0], 'command', 'Solo')
  act(br.all[0], 'spend', 'Plains')
  act(br.all[0], 'confirm')
  assert.ok(detailsOf(br.all[0]).some(line => line.includes('tax {2}')))
})

test('CR 903.9b hand and library replacement and cleanup CR 514.3a', t => {
  const { all: [a, b], game, loadDeck, start, again } = commanderTable(t)
  loadDeck(a, ['Titan'], { Plains: 20 })
  loadDeck(b, [], { Plains: 20 })
  start('Commander', 0)
  advanceToStep([a, b], game, 'Precombat main')
  act(a, 'command', 'Titan'); act(a, 'confirm'); passAll([a, b])
  assert.equal(game.data.table.length, 1)

  // Queue hand replacement while commander is on battlefield; card stays on battlefield until answered.
  turnsState(game).commanders.pending = [{ commander: '0:0', to: 'hand' }]
  act(a, 'pass')
  assert.equal(q(a)?.title, 'Commander replacement')
  assert.equal(q(b), null)
  assert.equal(game.data.table.length, 1)
  assert.equal(a.hand().length, 7)
  snapshotCheck(game, [a, b])
  const r1 = again(), a1 = new Viewer(r1, 'Ann', a.key), b1 = new Viewer(r1, 'Bob', b.key)
  assert.deepEqual(q(a1), q(a))
  act(a1, 'command')
  // Went straight from battlefield to Command zone, never entering hand.
  assert.equal(r1.game.data.table.length, 0)
  assert.equal(commandView(a1, 0).length, 1)
  assert.equal(a1.hand().length, 7)

  // Advance to Postcombat main (Ann's pass triggered the check, Bob's ends Precombat main), then play a land.
  advanceToStep([a1, b1], r1.game, 'Postcombat main')
  act(a1, 'land', 'Plains')
  finishTurn([a1, b1], r1.game)
  finishTurn([a1, b1], r1.game)
  advanceToStep([a1, b1], r1.game, 'Precombat main')
  act(a1, 'land', 'Plains')
  act(a1, 'command', 'Titan'); act(a1, 'spend', 'Plains'); act(a1, 'spend', 'Plains'); act(a1, 'confirm'); passAll([a1, b1])
  assert.ok(detailsOf(a1).some(line => line.includes('tax {4}')))
  turnsState(r1.game).commanders.pending = [{ commander: '0:0', to: 'hand' }]
  act(a1, 'pass')
  act(a1, 'proceed')
  assert.equal(r1.game.data.table.some(c => c.ext?.designated === '0:0'), false)
  assert.equal(a1.hand().some(c => c.front.name === 'Titan'), true)
  advanceToStep([a1, b1], r1.game, 'Postcombat main')

  // Cast Titan from hand with NO tax and verify command-zone tax count stays {4}.
  act(a1, 'cast', 'Titan'); act(a1, 'confirm'); passAll([a1, b1])
  assert.ok(detailsOf(a1).some(line => line.includes('tax {4}')))
  assert.ok(!detailsOf(a1).some(line => line.includes('tax {6}')))

  // Queue library bottom replacement: choose command, then queue again and choose proceed.
  turnsState(r1.game).commanders.pending = [{ commander: '0:0', to: 'library', at: 'bottom' }]
  act(a1, 'pass')
  act(a1, 'command')
  assert.equal(commandView(a1, 0).length, 1)
  act(b1, 'pass')
  turnsState(r1.game).commanders.pending = [{ commander: '0:0', to: 'library', at: 'bottom' }]
  act(a1, 'pass')
  act(a1, 'proceed')
  assert.equal(commandView(a1, 0).length, 0)
  assert.equal(r1.game.data.seats[0].piles.Library[0].ext?.designated, '0:0')

  // Discard a commander during Cleanup -> CR 903.9a prompt -> choose command -> CR 514.3a priority & second Cleanup!
  const c2 = commanderTable(t)
  const [x, y] = c2.all
  c2.loadDeck(x, ['Titan'], { Plains: 20 })
  c2.loadDeck(y, [], { Plains: 20 })
  c2.start('Commander', 0)
  advanceToStep([x, y], c2.game, 'Precombat main')
  act(x, 'command', 'Titan'); act(x, 'confirm'); passAll([x, y])
  turnsState(c2.game).commanders.pending = [{ commander: '0:0', to: 'hand' }]
  act(x, 'pass')
  act(x, 'proceed') // Titan is now in Ann's 8-card hand.
  assert.equal(x.hand().length, 8)
  advanceToStep([x, y], c2.game, 'Cleanup')
  const titanInHand = x.hand().find(c => c.front.name === 'Titan')!
  x.do({ do: 'answer', step: q(x)!.step, port: 'discard', ids: [titanInHand.id] })
  assert.equal(q(x)?.title, 'Commander')
  act(x, 'command')
  // CR 514.3a: moving a commander via 903.9a grants priority during Cleanup and runs another Cleanup.
  assert.equal(c2.game.info().guide!.label, 'Cleanup')
  assert.equal(c2.game.info().guide!.priority, 0)
  passAll([x, y])
  assert.equal(c2.game.info().guide!.label, 'Upkeep')
  assert.equal(c2.game.info().guide!.priority, 1)
  const cleanups = x.got.flatMap(m => m.t === 'log' ? m.lines : []).filter(l => l.text.includes('Cleanup'))
  assert.equal(cleanups.length, 2)
})

test('partner independent tax, two commanders controlled by one player, control change, CR 800.4a exile prompt and concession', t => {
  // 1. Partner pair: independent tax and separate 21-damage tracking (12 + 10 = 22 does NOT kill!).
  const g1 = commanderTable(t, ['Ann', 'Bob'])
  const [a, b] = g1.all
  g1.loadDeck(a, ['Alpha', 'Beta'], { Plains: 1, Island: 1, Wastes: 20 })
  g1.loadDeck(b, [], { Plains: 20 })
  g1.start('Commander', 0)
  advanceToStep([a, b], g1.game, 'Precombat main')
  act(a, 'land', 'Plains')
  act(a, 'command', 'Alpha'); act(a, 'spend', 'Plains'); act(a, 'confirm'); passAll([a, b])
  assert.ok(detailsOf(a).some(l => l.includes('Alpha (Ann) · tax {2}')))
  assert.ok(!detailsOf(a).some(l => l.includes('Beta')))
  finishTurn([a, b], g1.game)
  finishTurn([a, b], g1.game)
  advanceToStep([a, b], g1.game, 'Precombat main')
  act(a, 'land', 'Island')
  act(a, 'command', 'Beta'); act(a, 'spend', 'Island'); act(a, 'confirm'); passAll([a, b])
  assert.ok(detailsOf(a).some(l => l.includes('Alpha (Ann) · tax {2}')))
  assert.ok(detailsOf(a).some(l => l.includes('Beta (Ann) · tax {2}')))
  // Both attack on next turn for 12 + 10 = 22 combined damage -> Bob drops 40 -> 18, does NOT lose!
  finishTurn([a, b], g1.game)
  finishTurn([a, b], g1.game)
  advanceToStep([a, b], g1.game, 'Declare attackers')
  act(a, 'toggle', 'Alpha')
  act(a, 'toggle', 'Beta')
  act(a, 'attack')
  passAll([a, b]); act(b, 'block'); passAll([a, b])
  assert.equal(g1.game.data.seats[1].stats[0], 18)
  assert.equal(g1.game.info().guide!.winner, undefined)
  assert.ok(detailsOf(a).some(l => l.includes('Alpha (Ann) · 12 commander damage to Bob')))
  assert.ok(detailsOf(a).some(l => l.includes('Beta (Ann) · 10 commander damage to Bob')))
  // Next combat: Alpha hits Bob for 12 more (total 24 >= 21 from Alpha) -> Bob loses with 6 life remaining!
  finishTurn([a, b], g1.game)
  finishTurn([a, b], g1.game)
  advanceToStep([a, b], g1.game, 'Declare attackers')
  act(a, 'toggle', 'Alpha')
  act(a, 'attack')
  passAll([a, b]); act(b, 'block'); passAll([a, b])
  assert.equal(g1.game.data.seats[1].stats[0], 6)
  assert.equal(g1.game.info().guide!.winner, 0)

  // 2. 3-player FFA: damage from Ann's commander carries across control change to Bob alongside Bob's own commander.
  const g2 = commanderTable(t, ['Ann', 'Bob', 'Cara'])
  const [p0, p1, p2] = g2.all
  g2.loadDeck(p0, ['Brute'], { Plains: 20 })
  g2.loadDeck(p1, ['Brawler'], { Island: 20 })
  g2.loadDeck(p2, [], { Plains: 20 })
  g2.start('Commander', 0)
  advanceToStep([p0, p1, p2], g2.game, 'Precombat main')
  act(p0, 'command', 'Brute'); act(p0, 'confirm'); passAll([p0, p1, p2])
  finishTurn([p0, p1, p2], g2.game)
  advanceToStep([p0, p1, p2], g2.game, 'Precombat main')
  act(p1, 'command', 'Brawler'); act(p1, 'confirm'); passAll([p1, p2, p0])
  finishTurn([p0, p1, p2], g2.game)
  finishTurn([p0, p1, p2], g2.game)
  // Ann's turn 4: Brute hits Cara for 11.
  advanceToStep([p0, p1, p2], g2.game, 'Declare attackers')
  act(p0, 'toggle', 'Brute'); act(p0, 'target', 'Attack Cara'); act(p0, 'attack')
  passAll([p0, p1, p2]); act(p2, 'block'); passAll([p0, p1, p2])
  assert.equal(g2.game.data.seats[2].stats[0], 29)
  assert.ok(detailsOf(p0).some(l => l.includes('Brute (Ann) · 11 commander damage to Cara')))
  // Bob takes control of Ann's Brute before Bob's turn begins so untap and CR 302.6 control history run naturally.
  const brute = g2.game.data.table.find(c => c.ext?.designated === '0:0')!
  brute.holder = 1
  ;(turnsState(g2.game).controls ??= []).push({ card: brute.id, controller: 1 })
  finishTurn([p0, p1, p2], g2.game)
  advanceToStep([p0, p1, p2], g2.game, 'Declare attackers')
  act(p1, 'toggle', 'Brute'); act(p1, 'target', 'Attack Cara')
  act(p1, 'toggle', 'Brawler'); act(p1, 'target', 'Attack Cara')
  act(p1, 'attack')
  passAll([p1, p2, p0]); act(p2, 'block'); passAll([p1, p2, p0])
  // Cara took 11 + 11 = 22 from Brute (Ann) across control change -> eliminated with 13 life left!
  assert.equal(g2.game.data.seats[2].stats[0], 13)
  assert.deepEqual(g2.game.info().out, [2])
  assert.equal(g2.game.info().guide!.winner, undefined)
  assert.ok(detailsOf(p1).some(l => l.includes('Brute (Ann) · 22 commander damage to Cara')))
  assert.ok(detailsOf(p1).some(l => l.includes('Brawler (Bob) · 5 commander damage to Cara')))

  // 3. CR 800.4a step 4 exiling another player's commander triggers 903.9a exile choice for owner.
  const g3 = commanderTable(t, ['Ann', 'Bob', 'Cara'])
  const [x0, x1, x2] = g3.all
  g3.loadDeck(x0, ['Titan'], { Plains: 20 })
  g3.loadDeck(x1, [], { Plains: 20 })
  g3.loadDeck(x2, [], { Plains: 20 })
  g3.start('Commander', 0)
  advanceToStep([x0, x1, x2], g3.game, 'Precombat main')
  act(x0, 'command', 'Titan'); act(x0, 'confirm'); passAll([x0, x1, x2])
  // Bob holds Titan without a control effect entry -> Bob conceding exiles Titan under CR 800.4a step 4.
  g3.game.data.table.find(c => c.ext?.designated === '0:0')!.holder = 1
  x1.do({ do: 'out', on: true })
  assert.equal(q(x0)?.title, 'Commander')
  assert.match(q(x0)!.text, /exile/)
  act(x0, 'command')
  assert.equal(commandView(x0, 0).length, 1)

  // 4. Conceding during commander (903.9a) and replace (903.9b) prompts reconciles cleanly.
  const g4 = commanderTable(t, ['Ann', 'Bob', 'Cara'])
  g4.loadDeck(g4.all[0], ['Titan'], { Plains: 20 })
  g4.loadDeck(g4.all[1], [], { Plains: 20 })
  g4.loadDeck(g4.all[2], [], { Plains: 20 })
  g4.start('Commander', 0)
  advanceToStep(g4.all, g4.game, 'Precombat main')
  act(g4.all[0], 'command', 'Titan'); act(g4.all[0], 'confirm'); passAll(g4.all)
  turnsState(g4.game).commanders.pending = [{ commander: '0:0', to: 'hand' }]
  act(g4.all[0], 'pass')
  assert.equal(q(g4.all[0])?.title, 'Commander replacement')
  g4.all[0].do({ do: 'out', on: true })
  assert.equal(g4.game.info().guide!.winner, undefined)
  assert.equal(g4.game.info().guide!.priority, 1)

  const g5 = commanderTable(t, ['Ann', 'Bob', 'Cara'])
  g5.loadDeck(g5.all[0], ['Titan'], { Plains: 20 })
  g5.loadDeck(g5.all[1], [], { Plains: 20 })
  g5.loadDeck(g5.all[2], [], { Plains: 20 })
  g5.start('Commander', 0)
  advanceToStep(g5.all, g5.game, 'Precombat main')
  act(g5.all[0], 'command', 'Titan'); act(g5.all[0], 'confirm'); passAll(g5.all)
  const titan = g5.game.data.table.splice(0, 1)[0]
  titan.zone = 'Graveyard'
  g5.game.data.seats[0].piles.Graveyard.push(titan)
  act(g5.all[0], 'pass')
  assert.equal(q(g5.all[0])?.title, 'Commander')
  g5.all[0].do({ do: 'out', on: true })
  assert.equal(g5.game.info().guide!.winner, undefined)
  assert.equal(g5.game.info().guide!.priority, 1)
})

test('21 combat damage from one commander ends a Commander duel but not Brawl', t => {
  // Commander duel: 40 -> 19 life, immediate SBA loss from 21 commander damage.
  const cmd = commanderTable(t, ['Ann', 'Bob'])
  cmd.loadDeck(cmd.all[0], ['Titan'], { Plains: 20 })
  cmd.loadDeck(cmd.all[1], [], { Plains: 20 })
  cmd.start('Commander', 0)
  advanceToStep(cmd.all, cmd.game, 'Precombat main')
  act(cmd.all[0], 'command', 'Titan'); act(cmd.all[0], 'confirm'); passAll(cmd.all)
  finishTurn(cmd.all, cmd.game)
  finishTurn(cmd.all, cmd.game)
  advanceToStep(cmd.all, cmd.game, 'Declare attackers')
  act(cmd.all[0], 'toggle', 'Titan'); act(cmd.all[0], 'attack')
  passAll(cmd.all); act(cmd.all[1], 'block'); passAll(cmd.all)
  assert.equal(cmd.game.data.seats[1].stats[0], 19)
  assert.equal(cmd.game.info().guide!.winner, 0)
  const resumed = cmd.again()
  assert.equal(resumed.game.info().guide!.winner, 0)

  // Brawl duel: 25 -> 4 life, game continues (CR 903.12h).
  const b2 = commanderTable(t, ['Ann', 'Bob'])
  b2.loadDeck(b2.all[0], ['Titan'], { Plains: 20 })
  b2.loadDeck(b2.all[1], [], { Plains: 20 })
  b2.start('Brawl', 0)
  advanceToStep(b2.all, b2.game, 'Precombat main')
  act(b2.all[0], 'command', 'Titan'); act(b2.all[0], 'confirm'); passAll(b2.all)
  finishTurn(b2.all, b2.game)
  finishTurn(b2.all, b2.game)
  advanceToStep(b2.all, b2.game, 'Declare attackers')
  act(b2.all[0], 'toggle', 'Titan'); act(b2.all[0], 'attack')
  passAll(b2.all); act(b2.all[1], 'block'); passAll(b2.all)
  assert.equal(b2.game.data.seats[1].stats[0], 4)
  assert.equal(b2.game.info().guide!.winner, undefined)
  assert.equal(b2.game.info().guide!.priority, 0)

  // Brawl 3-player FFA: 30 -> 9 life, game continues (CR 903.12h).
  const b3 = commanderTable(t, ['Ann', 'Bob', 'Cara'])
  b3.loadDeck(b3.all[0], ['Titan'], { Plains: 20 })
  b3.loadDeck(b3.all[1], [], { Plains: 20 })
  b3.loadDeck(b3.all[2], [], { Plains: 20 })
  b3.start('Brawl', 0)
  advanceToStep(b3.all, b3.game, 'Precombat main')
  act(b3.all[0], 'command', 'Titan'); act(b3.all[0], 'confirm'); passAll(b3.all)
  finishTurn(b3.all, b3.game)
  finishTurn(b3.all, b3.game)
  finishTurn(b3.all, b3.game)
  advanceToStep(b3.all, b3.game, 'Declare attackers')
  act(b3.all[0], 'toggle', 'Titan'); act(b3.all[0], 'target', 'Attack Bob'); act(b3.all[0], 'attack')
  passAll(b3.all); act(b3.all[1], 'block'); passAll(b3.all)
  assert.equal(b3.game.data.seats[1].stats[0], 9)
  assert.equal(b3.game.info().guide!.winner, undefined)
  assert.equal(b3.game.info().guide!.priority, 0)
})
