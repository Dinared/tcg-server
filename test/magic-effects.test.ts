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
import { auditDecks } from '../plugins/magic/text.ts'
import { Viewer } from './room.ts'

const phases = ['Untap', 'Upkeep', 'Draw', 'Main 1', 'Combat', 'Main 2', 'End', 'Discard']
const cards: Record<string, Record<string, string>> = {
  Plains: { Type: 'Basic Land - Plains', ColorID: 'W' },
  Island: { Type: 'Basic Land - Island', ColorID: 'U' },
  Mountain: { Type: 'Basic Land - Mountain', ColorID: 'R' },
  Forest: { Type: 'Basic Land - Forest', ColorID: 'G' },
  Bear: { Type: 'Creature - Bear', Cost: '{0}', Power: '2', Toughness: '2' },
  Giant: { Type: 'Creature - Giant', Cost: '{0}', Power: '5', Toughness: '5' },
  Knight: { Type: 'Creature - Knight', Cost: '{0}', Power: '2', Toughness: '2', Text: 'First strike' },
  Duelist: { Type: 'Creature - Soldier', Cost: '{0}', Power: '2', Toughness: '2', Text: 'Double strike' },
  Rats: { Type: 'Creature - Rat', Cost: '{0}', Power: '1', Toughness: '1', Text: 'Deathtouch' },
  Golem: { Type: 'Artifact Creature - Golem', Cost: '{0}', Power: '2', Toughness: '2', Text: 'Indestructible' },
  Titan: { Type: 'Artifact Creature - Golem', Cost: '{0}', Power: '5', Toughness: '5', Text: 'Indestructible' },
  Visionary: { Type: 'Creature - Elf Shaman', Cost: '{0}', Power: '1', Toughness: '1', Text: 'When this creature enters, draw a card.' },
  Warden: { Type: 'Creature - Human Cleric', Cost: '{0}', Power: '1', Toughness: '1', Text: 'Whenever another creature enters, you gain 1 life.' },
  Artist: { Type: 'Creature - Vampire', Cost: '{0}', Power: '0', Toughness: '1', Text: 'Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.' },
  Lord: { Type: 'Creature - Knight', Cost: '{0}', Power: '1', Toughness: '1', Text: 'Creatures you control have first strike.' },
  Anthem: { Type: 'Enchantment', Cost: '{0}', Text: 'Creatures you control get +1/+1.' },
  Humility: { Type: 'Enchantment', Cost: '{0}', Text: 'All creatures lose all abilities.' },
  Furnace: { Type: 'Enchantment', Cost: '{0}', Text: 'If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.' },
  Amp: { Type: 'Enchantment', Cost: '{0}', Text: 'If a source would deal damage to a permanent or player, it deals that much damage plus 1 instead.' },
  Rest: { Type: 'Enchantment', Cost: '{0}', Text: 'If a creature would die, exile it instead.' },
  Wheel: { Type: 'Enchantment', Cost: '{0}', Text: "If a creature would die, shuffle it into its owner's library instead." },
  Shock: { Type: 'Instant', Cost: '{0}', Text: 'Shock deals 2 damage to any target.' },
  Pump: { Type: 'Instant', Cost: '{0}', Text: 'Target creature gets +1/+1 until end of turn.' },
  Disfigure: { Type: 'Instant', Cost: '{0}', Text: 'Target creature gets -2/-2 until end of turn.' },
  Murder: { Type: 'Instant', Cost: '{0}', Text: 'Destroy target creature.' },
  Unsummon: { Type: 'Instant', Cost: '{0}', Text: "Return target creature to its owner's hand." },
  Shield: { Type: 'Instant', Cost: '{0}', Text: 'Prevent the next 2 damage that would be dealt to any target this turn.' },
  Humble: { Type: 'Instant', Cost: '{0}', Text: 'Target creature loses all abilities until end of turn.' },
  Shrink: { Type: 'Instant', Cost: '{0}', Text: 'Target creature has base power and toughness 1/1 until end of turn.' },
  TwinStrike: { Type: 'Instant', Cost: '{0}', Text: 'Target creature gains double strike until end of turn.' },
  Solo: { Type: 'Legendary Creature - Giant', Cost: '{0}', Power: '2', Toughness: '2', ColorID: 'W' },
  Flyer: { Type: 'Creature - Bird', Cost: '{0}', Power: '2', Toughness: '1', Text: 'Flying' },
  XSpell: { Type: 'Sorcery', Cost: '{X}{R}', Text: 'XSpell deals X damage to any target.' },
  Weird: { Type: 'Instant', Cost: '{0}', Text: 'Fateseal 2.' },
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
function castCard(all: Viewer[], caster: Viewer, name: string, targetLabel?: string) {
  act(caster, 'cast', name)
  if (targetLabel !== undefined) act(caster, 'target', targetLabel)
  act(caster, 'confirm')
  passAll(all)
}

function effectTable(t: TestContext, decks: Record<string, number>[], format: 'Casual / Freeform' | 'Commander' = 'Casual / Freeform', commanders: string[][] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'magic-fx-'))
  const magic = readOurs('plugins').get('magic') as Ours
  const zone = (label: string, owner: string, others: string) =>
    `<gamezone><label>${label}</label><isshared>no</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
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
  const all = decks.map((_, i) => new Viewer(room, i === 0 ? 'Ann' : 'Bob'))
  all.forEach((v, i) => {
    const cmds = commanders[i] ?? []
    const lines = [
      ...(cmds.length ? ['Commander:', ...cmds.map(c => `1 ${c}`)] : []),
      'Deck:',
      ...Object.entries(decks[i]).map(([n, k]) => `${k} ${n}`),
    ]
    v.do({ do: 'deck', name: 'D', text: lines.join('\n') })
  })
  all[0].do({ do: 'propose', what: 'new-game', format, guided: 'turns' })
  const warn = all[0].got.findLast(m => m.t === 'chooseFormat')
  if (warn) all[0].do({ do: 'propose', what: 'new-game', format, guided: 'turns', confirmation: warn.confirmation })
  for (const v of all.slice(1)) v.do({ do: 'agree', yes: true })
  const chooser = all.find(v => q(v))!
  chooser.do({ do: 'answer', step: q(chooser)!.step, port: 'start', value: 0 })
  for (let i = 0; i < all.length; i++) act(all.find(v => q(v))!, 'keep')
  return { room, all, game: room.game, again: () => { rooms.close(); rooms = cardRooms(services); return rooms.get(room.id)! } }
}

test('targeted damage and temporary modifier regression: pump survives & cleans up, unpumped dies, blink invalidates target (CR 400.7, 608.2b)', t => {
  // Run 1: Shock 2 to Bob's 2/2, Bob pumps +1/+1, save/reload, resolve pump then damage, cleanup leaves 2/2.
  const r1 = effectTable(t, [{ Shock: 1, Plains: 20 }, { Bear: 1, Pump: 1, Plains: 20 }])
  const [a1, b1] = r1.all
  finishTurn([a1, b1], r1.game)
  advanceToStep([a1, b1], r1.game, 'Precombat main')
  castCard([a1, b1], b1, 'Bear')
  finishTurn([a1, b1], r1.game)
  advanceToStep([a1, b1], r1.game, 'Precombat main')
  act(a1, 'cast', 'Shock')
  act(a1, 'target', 'Bob · #1 Bear 2/2')
  act(a1, 'confirm')
  act(a1, 'pass')
  act(b1, 'cast', 'Pump')
  act(b1, 'target', 'Bob · #1 Bear 2/2')
  act(b1, 'confirm')
  assert.equal(r1.game.info().guide!.priority, 1)
  snapshotCheck(r1.game, [a1, b1])
  const reloaded = r1.again(), ann = new Viewer(reloaded, 'Ann', a1.key), bob = new Viewer(reloaded, 'Bob', b1.key)
  assert.equal(reloaded.game.info().guide!.priority, 1)
  // Both pass -> Pump resolves, Bear becomes 3/3, Ann gets priority.
  passAll([ann, bob])
  assert.equal(reloaded.game.info().guide!.priority, 0)
  assert.deepEqual(reloaded.game.info().guide!.stack.map(s => s.name), ['Shock'])
  // Both pass -> Shock resolves dealing 2 damage to 3/3 (survives with 2 marked damage).
  passAll([ann, bob])
  assert.equal(reloaded.game.data.table.length, 1)
  assert.match(reloaded.game.info().guide!.details!.join(), /Bear 3\/3 · 2 damage/)
  // Advance past cleanup -> both +1/+1 and 2 marked damage expire together leaving a living 2/2!
  finishTurn([ann, bob], reloaded.game)
  assert.equal(reloaded.game.data.table.length, 1)
  assert.equal(reloaded.game.info().guide!.details, undefined)
  assert.equal((reloaded.game.data.saved!.magic as { turns: { effects?: unknown } }).turns.effects, undefined)

  // Run 2: without pump response, Shock destroys Bob's 2/2 before priority is offered.
  const r2 = effectTable(t, [{ Shock: 1, Plains: 20 }, { Bear: 1, Plains: 20 }])
  const [a2, b2] = r2.all
  finishTurn([a2, b2], r2.game)
  advanceToStep([a2, b2], r2.game, 'Precombat main')
  castCard([a2, b2], b2, 'Bear')
  finishTurn([a2, b2], r2.game)
  advanceToStep([a2, b2], r2.game, 'Precombat main')
  castCard([a2, b2], a2, 'Shock', 'Bob · #1 Bear 2/2')
  assert.equal(r2.game.data.table.length, 0)
  assert.equal(r2.game.data.seats[1].piles.Graveyard.length, 1)
  assert.equal(r2.game.info().guide!.priority, 0)

  // Run 3: move target away (Unsummon) and back (recast / blink) before Shock resolves -> CR 400.7 invalidates target, Shock fizzles.
  const r3 = effectTable(t, [{ Shock: 1, Plains: 20 }, { Bear: 1, Unsummon: 1, Plains: 20 }])
  const [a3, b3] = r3.all
  finishTurn([a3, b3], r3.game)
  advanceToStep([a3, b3], r3.game, 'Precombat main')
  castCard([a3, b3], b3, 'Bear')
  finishTurn([a3, b3], r3.game)
  advanceToStep([a3, b3], r3.game, 'Precombat main')
  act(a3, 'cast', 'Shock')
  act(a3, 'target', 'Bob · #1 Bear 2/2')
  act(a3, 'confirm')
  act(a3, 'pass')
  // Bob bounces Bear with Unsummon and then puts a fresh Bear straight back onto battlefield (simulating blink/re-entry).
  castCard([a3, b3], b3, 'Unsummon', 'Bob · #1 Bear 2/2')
  assert.equal(r3.game.data.table.length, 0)
  const bounced = r3.game.data.seats[1].piles.hand.find(c => r3.game.data.prints[c.print].name === 'Bear')!
  r3.game.data.seats[1].piles.hand.splice(r3.game.data.seats[1].piles.hand.indexOf(bounced), 1)
  Object.assign(bounced, { zone: 'table', holder: 1, up: true, id: 'bear-returned', ext: { ...bounced.ext, gen: ((bounced.ext?.gen as number) ?? 0) + 1 } })
  r3.game.data.table.push(bounced)
  // Both pass -> Shock checks target gen, sees mismatch, fizzles!
  passAll([a3, b3])
  assert.equal(r3.game.data.table.length, 1)
  assert.equal(r3.game.info().guide!.details, undefined)
  assert.equal(r3.game.data.seats[0].piles.Graveyard.length, 1)
  assert.ok(a3.got.flatMap(m => m.t === 'log' ? m.lines : []).some(l => l.text.includes('does not resolve')))
})

test('first strike and double strike combat damage steps, mid-combat responses, and CR 702.4c-d', t => {
  // 1. 2/2 first strike vs 2/2 vanilla: vanilla dies before regular damage step.
  const g1 = effectTable(t, [{ Knight: 1, Plains: 20 }, { Bear: 1, Plains: 20 }])
  const [a1, b1] = g1.all
  advanceToStep([a1, b1], g1.game, 'Precombat main')
  castCard([a1, b1], a1, 'Knight')
  finishTurn([a1, b1], g1.game)
  advanceToStep([a1, b1], g1.game, 'Precombat main')
  castCard([a1, b1], b1, 'Bear')
  finishTurn([a1, b1], g1.game)
  advanceToStep([a1, b1], g1.game, 'Declare attackers')
  act(a1, 'toggle', 'Knight'); act(a1, 'attack'); passAll([a1, b1])
  act(b1, 'choose', 'Bear'); act(b1, 'assign', 'Knight'); act(b1, 'block'); passAll([a1, b1])
  assert.equal(g1.game.info().guide!.label, 'First strike combat damage')
  assert.equal(g1.game.info().guide!.priority, 0)
  assert.equal(g1.game.data.table.length, 1)
  assert.equal(g1.game.data.seats[1].piles.Graveyard.length, 1)
  passAll([a1, b1])
  assert.equal(g1.game.info().guide!.label, 'Combat damage')
  assert.deepEqual(g1.game.info().guide!.details, [])

  // 2. Unblocked double strike deals 2, priority window pumps +1/+1, second step deals 3 (total 5).
  const g2 = effectTable(t, [{ Duelist: 1, Pump: 1, Plains: 20 }, { Plains: 20 }])
  const [a2, b2] = g2.all
  advanceToStep([a2, b2], g2.game, 'Precombat main')
  castCard([a2, b2], a2, 'Duelist')
  finishTurn([a2, b2], g2.game); finishTurn([a2, b2], g2.game)
  advanceToStep([a2, b2], g2.game, 'Declare attackers')
  act(a2, 'toggle', 'Duelist'); act(a2, 'attack'); passAll([a2, b2])
  act(b2, 'block'); passAll([a2, b2])
  assert.equal(g2.game.info().guide!.label, 'First strike combat damage')
  assert.equal(g2.game.data.seats[1].stats[0], 18)
  castCard([a2, b2], a2, 'Pump', 'Ann · #1 Duelist 2/2')
  passAll([a2, b2])
  assert.equal(g2.game.info().guide!.label, 'Combat damage')
  assert.equal(g2.game.data.seats[1].stats[0], 15)

  // 3. CR 702.4c (losing double strike stops second step) and CR 702.4d (granting double strike to first striker enables second step).
  const g3 = effectTable(t, [{ Duelist: 1, Humble: 1, Plains: 20 }, { Plains: 20 }])
  const [a3, b3] = g3.all
  advanceToStep([a3, b3], g3.game, 'Precombat main')
  castCard([a3, b3], a3, 'Duelist')
  finishTurn([a3, b3], g3.game); finishTurn([a3, b3], g3.game)
  advanceToStep([a3, b3], g3.game, 'Declare attackers')
  act(a3, 'toggle', 'Duelist'); act(a3, 'attack'); passAll([a3, b3])
  act(b3, 'block'); passAll([a3, b3])
  assert.equal(g3.game.data.seats[1].stats[0], 18)
  castCard([a3, b3], a3, 'Humble', 'Ann · #1 Duelist 2/2')
  passAll([a3, b3])
  assert.equal(g3.game.data.seats[1].stats[0], 18)

  const g4 = effectTable(t, [{ Knight: 1, TwinStrike: 1, Plains: 20 }, { Plains: 20 }])
  const [a4, b4] = g4.all
  advanceToStep([a4, b4], g4.game, 'Precombat main')
  castCard([a4, b4], a4, 'Knight')
  finishTurn([a4, b4], g4.game); finishTurn([a4, b4], g4.game)
  advanceToStep([a4, b4], g4.game, 'Declare attackers')
  act(a4, 'toggle', 'Knight'); act(a4, 'attack'); passAll([a4, b4])
  act(b4, 'block'); passAll([a4, b4])
  assert.equal(g4.game.data.seats[1].stats[0], 18)
  castCard([a4, b4], a4, 'TwinStrike', 'Ann · #1 Knight 2/2')
  passAll([a4, b4])
  assert.equal(g4.game.data.seats[1].stats[0], 16)
})

test('deathtouch, indestructible, Murder vs Disfigure, and cleared deathtouch flag (CR 702.2, 702.12, 704.5f-h)', t => {
  // 1. 1/1 deathtouch kills 5/5 vanilla in combat.
  const g1 = effectTable(t, [{ Rats: 1, Plains: 20 }, { Giant: 1, Plains: 20 }])
  const [a1, b1] = g1.all
  advanceToStep([a1, b1], g1.game, 'Precombat main')
  castCard([a1, b1], a1, 'Rats')
  finishTurn([a1, b1], g1.game)
  advanceToStep([a1, b1], g1.game, 'Precombat main')
  castCard([a1, b1], b1, 'Giant')
  finishTurn([a1, b1], g1.game)
  advanceToStep([a1, b1], g1.game, 'Declare attackers')
  act(a1, 'toggle', 'Rats'); act(a1, 'attack'); passAll([a1, b1])
  act(b1, 'choose', 'Giant'); act(b1, 'assign', 'Rats'); act(b1, 'block'); passAll([a1, b1])
  assert.equal(g1.game.data.table.length, 0)
  assert.equal(g1.game.data.seats[0].piles.Graveyard.length, 1)
  assert.equal(g1.game.data.seats[1].piles.Graveyard.length, 1)

  // 2. 1/1 deathtouch vs 5/5 indestructible: Titan survives; losing abilities later does NOT retroactively trigger deathtouch (704.5h).
  const g2 = effectTable(t, [{ Rats: 1, Humble: 1, Plains: 20 }, { Titan: 1, Plains: 20 }])
  const [a2, b2] = g2.all
  advanceToStep([a2, b2], g2.game, 'Precombat main')
  castCard([a2, b2], a2, 'Rats')
  finishTurn([a2, b2], g2.game)
  advanceToStep([a2, b2], g2.game, 'Precombat main')
  castCard([a2, b2], b2, 'Titan')
  finishTurn([a2, b2], g2.game)
  advanceToStep([a2, b2], g2.game, 'Declare attackers')
  act(a2, 'toggle', 'Rats'); act(a2, 'attack'); passAll([a2, b2])
  act(b2, 'choose', 'Titan'); act(b2, 'assign', 'Rats'); act(b2, 'block'); passAll([a2, b2])
  assert.equal(g2.game.data.table.length, 1)
  assert.match(g2.game.info().guide!.details!.join(), /Titan 5\/5.*1 damage/)
  castCard([a2, b2], a2, 'Humble', 'Bob · #1 Titan 5/5')
  assert.equal(g2.game.data.table.length, 1)

  // 3. Murder fails against 2/2 indestructible; Disfigure (-2/-2) puts it in graveyard via CR 704.5f.
  const g3 = effectTable(t, [{ Murder: 1, Disfigure: 1, Plains: 20 }, { Golem: 1, Plains: 20 }])
  const [a3, b3] = g3.all
  finishTurn([a3, b3], g3.game)
  advanceToStep([a3, b3], g3.game, 'Precombat main')
  castCard([a3, b3], b3, 'Golem')
  finishTurn([a3, b3], g3.game)
  advanceToStep([a3, b3], g3.game, 'Precombat main')
  castCard([a3, b3], a3, 'Murder', 'Bob · #1 Golem 2/2')
  assert.equal(g3.game.data.table.length, 1)
  castCard([a3, b3], a3, 'Disfigure', 'Bob · #1 Golem 2/2')
  assert.equal(g3.game.data.table.length, 0)
  assert.equal(g3.game.data.seats[1].piles.Graveyard.length, 1)
})

test('simultaneous deaths collect dies triggers with CR 603.10a, APNAP ordering, targeting reload, and ETB triggers', t => {
  const g = effectTable(t, [{ Visionary: 1, Warden: 1, Artist: 1, Bear: 1, Plains: 20 }, { Artist: 1, Bear: 1, Plains: 20 }])
  const [a, b] = g.all
  advanceToStep([a, b], g.game, 'Precombat main')
  // ETB self trigger: Visionary draws a card (7 -> 6 on cast -> 7 after draw).
  castCard([a, b], a, 'Visionary')
  assert.equal(g.game.info().guide!.stack.length, 1)
  passAll([a, b])
  assert.equal(a.hand().length, 7)
  // Warden gains 1 life when Bear enters (20 -> 21).
  castCard([a, b], a, 'Warden')
  castCard([a, b], a, 'Bear')
  assert.equal(g.game.info().guide!.stack.length, 1)
  passAll([a, b])
  assert.equal(g.game.data.seats[0].stats[0], 21)
  castCard([a, b], a, 'Artist')
  passAll([a, b]) // resolve Warden trigger
  finishTurn([a, b], g.game)
  advanceToStep([a, b], g.game, 'Precombat main')
  castCard([a, b], b, 'Artist')
  passAll([a, b]) // resolve Ann's Warden trigger
  castCard([a, b], b, 'Bear')
  passAll([a, b]) // resolve Ann's Warden trigger
  finishTurn([a, b], g.game)
  // Trade Bears in combat: both die simultaneously -> BOTH Artists trigger twice (Ann orders & targets first, Bob on top!).
  advanceToStep([a, b], g.game, 'Declare attackers')
  act(a, 'toggle', 'Bear'); act(a, 'attack'); passAll([a, b])
  act(b, 'choose', 'Bear'); act(b, 'assign', 'Bear'); act(b, 'block'); passAll([a, b])
  assert.equal(q(a)?.title, 'Order triggered abilities')
  act(a, 'stack', 'Artist trigger')
  assert.equal(q(a)?.title, 'Choose trigger target')
  snapshotCheck(g.game, [a, b])
  const reloaded = g.again(), ann = new Viewer(reloaded, 'Ann', a.key), bob = new Viewer(reloaded, 'Bob', b.key)
  assert.deepEqual(q(ann), q(a))
  act(ann, 'target', 'Bob')
  act(ann, 'target', 'Bob')
  assert.equal(q(bob)?.title, 'Order triggered abilities')
  act(bob, 'stack', 'Artist trigger')
  act(bob, 'target', 'Ann')
  act(bob, 'target', 'Ann')
  assert.equal(reloaded.game.info().guide!.stack.length, 4)
  // Resolve all 4 triggers: Ann gains 2/loses 2 (net 0 -> 24 after 3 Warden triggers), Bob gains 2/loses 2 (net 0 -> 20).
  for (let i = 0; i < 4; i++) passAll([ann, bob])
  assert.equal(reloaded.game.info().guide!.stack.length, 0)
  assert.equal(reloaded.game.data.seats[0].stats[0], 24)
  assert.equal(reloaded.game.data.seats[1].stats[0], 20)
})

test('live CR 616 competing replacements, preventions, die replacements, and Unsummon on commander (CR 903.9b)', t => {
  // 1. Furnace + Amp on Shock to Bob: save/reload at replacement choice, choose +1 first -> (2+1)*2 = 6.
  const g1 = effectTable(t, [{ Furnace: 1, Amp: 1, Shock: 1, Plains: 20 }, { Plains: 20 }])
  const [a1, b1] = g1.all
  advanceToStep([a1, b1], g1.game, 'Precombat main')
  castCard([a1, b1], a1, 'Furnace')
  castCard([a1, b1], a1, 'Amp')
  castCard([a1, b1], a1, 'Shock', 'Bob')
  assert.equal(q(b1)?.title, 'Replacement effect')
  snapshotCheck(g1.game, [a1, b1])
  const r1 = g1.again(), ann1 = new Viewer(r1, 'Ann', a1.key), bob1 = new Viewer(r1, 'Bob', b1.key)
  assert.deepEqual(q(bob1), q(b1))
  act(bob1, 'apply', '+1')
  assert.equal(r1.game.data.seats[1].stats[0], 14)
  assert.equal(ann1.seat, 0)

  // 2. Furnace + Shield (prevent 2) on Shock: choosing Prevent first reduces damage to 0 and skips Furnace.
  const g2 = effectTable(t, [{ Furnace: 1, Shock: 1, Plains: 20 }, { Shield: 1, Plains: 20 }])
  const [a2, b2] = g2.all
  advanceToStep([a2, b2], g2.game, 'Precombat main')
  castCard([a2, b2], a2, 'Furnace')
  act(a2, 'pass')
  castCard([a2, b2], b2, 'Shield', 'Bob')
  castCard([a2, b2], a2, 'Shock', 'Bob')
  assert.equal(q(b2)?.title, 'Replacement effect')
  act(b2, 'apply', 'Prevent')
  assert.equal(g2.game.data.seats[1].stats[0], 20)

  // 3. Competing die replacements (Rest in Peace vs Wheel) with Artist present: dies trigger does NOT fire!
  const g3 = effectTable(t, [{ Rest: 1, Wheel: 1, Murder: 1, Plains: 20 }, { Bear: 1, Artist: 1, Plains: 20 }])
  const [a3, b3] = g3.all
  advanceToStep([a3, b3], g3.game, 'Precombat main')
  castCard([a3, b3], a3, 'Rest')
  castCard([a3, b3], a3, 'Wheel')
  finishTurn([a3, b3], g3.game)
  advanceToStep([a3, b3], g3.game, 'Precombat main')
  castCard([a3, b3], b3, 'Artist')
  castCard([a3, b3], b3, 'Bear')
  finishTurn([a3, b3], g3.game)
  advanceToStep([a3, b3], g3.game, 'Precombat main')
  castCard([a3, b3], a3, 'Murder', 'Bob · #2 Bear 2/2')
  assert.equal(q(b3)?.title, 'Replacement effect')
  act(b3, 'apply', 'Exile')
  assert.equal(g3.game.data.seats[1].piles.Exiled.length, 1)
  assert.equal(g3.game.data.seats[1].piles.Graveyard.length, 0)
  assert.equal(g3.game.info().guide!.stack.length, 0)

  // 4. Unsummon targeting a commander queues CR 903.9b hand replacement.
  const g4 = effectTable(t, [{ Unsummon: 1, Plains: 20 }, { Plains: 20 }], 'Commander', [[], ['Solo']])
  const [a4, b4] = g4.all
  finishTurn([a4, b4], g4.game)
  advanceToStep([a4, b4], g4.game, 'Precombat main')
  act(b4, 'command', 'Solo'); act(b4, 'confirm'); passAll([b4, a4])
  act(b4, 'pass')
  castCard([b4, a4], a4, 'Unsummon', 'Bob · #1 Solo 2/2')
  assert.equal(q(b4)?.title, 'Commander replacement')
  act(b4, 'command')
  assert.equal(g4.game.data.seats[1].piles.Command.length, 1)
  assert.equal(g4.game.data.table.length, 0)
})

test('live CR 613 layers: base 1/1 + Anthem = 2/2, Humility suppresses Lord static ability', t => {
  const g = effectTable(t, [{ Lord: 1, Anthem: 1, Shrink: 1, Humility: 1, Plains: 20 }, { Bear: 1, Plains: 20 }])
  const [a, b] = g.all
  advanceToStep([a, b], g.game, 'Precombat main')
  castCard([a, b], a, 'Lord')
  castCard([a, b], a, 'Anthem')
  assert.ok(q(a)!.choices.every(c => !c.label.includes('Lord')))
  // Target Lord with Shrink (base 1/1) -> Anthem (+1/+1) still makes it 2/2!
  castCard([a, b], a, 'Shrink', 'Ann · #1 Lord 2/2 (first strike)')
  finishTurn([a, b], g.game)
  advanceToStep([a, b], g.game, 'Declare attackers')
  finishTurn([a, b], g.game)
  advanceToStep([a, b], g.game, 'Declare attackers')
  assert.ok(choice(a, 'toggle', 'Lord 2/2 (first strike)'))
  act(a, 'none')
  advanceToStep([a, b], g.game, 'Postcombat main')
  // Humility removes all abilities from Lord -> Lord stops granting first strike!
  castCard([a, b], a, 'Humility')
  finishTurn([a, b], g.game); finishTurn([a, b], g.game)
  advanceToStep([a, b], g.game, 'Declare attackers')
  const lordChoice = q(a)!.choices.find(c => c.port === 'toggle' && c.label.includes('Lord'))!
  assert.ok(lordChoice.label.includes('Lord 2/2'))
  assert.ok(!lordChoice.label.includes('first strike'))
})

test('unsupported cards are refused in priority prompts and reported by distinct card and deck', t => {
  const g = effectTable(t, [{ Flyer: 1, XSpell: 1, Weird: 1, Shock: 1, Plains: 20 }, { Plains: 20 }])
  const [a, b] = g.all
  advanceToStep([a, b], g.game, 'Precombat main')
  assert.equal(choice(a, 'cast', 'Flyer'), undefined)
  assert.equal(choice(a, 'cast', 'XSpell'), undefined)
  assert.equal(choice(a, 'cast', 'Weird'), undefined)
  assert.ok(choice(a, 'cast', 'Shock'))
  assert.equal(b.seat, 1)

  const report = auditDecks({
    Alpha: [
      { print: { plugin: 'magic', name: 'Flyer', set: 'S', faces: ['f'], fields: cards.Flyer } },
      { print: { plugin: 'magic', name: 'Flyer', set: 'S', faces: ['f'], fields: cards.Flyer } },
      { print: { plugin: 'magic', name: 'Shock', set: 'S', faces: ['s'], fields: cards.Shock } },
    ],
    Beta: [
      { print: { plugin: 'magic', name: 'Flyer', set: 'S', faces: ['f'], fields: cards.Flyer } },
      { print: { plugin: 'magic', name: 'XSpell', set: 'S', faces: ['x'], fields: cards.XSpell } },
    ],
  })
  assert.equal(report.supported, false)
  assert.deepEqual(report.byCard.map(c => [c.name, c.decks]), [
    ['Flyer', ['Alpha', 'Beta']],
    ['XSpell', ['Beta']],
  ])
})
