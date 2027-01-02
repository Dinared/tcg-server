import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CardDb } from '../server/cardDb.ts'
import { configuration, deckWarnings, tableWarnings, zoneAliases } from '../plugins/magic/formats.ts'
import { readDeck } from '../server/decks.ts'
import { plugins, table } from './course.ts'
import { setup, Viewer } from './room.ts'

const prompt = (v: Viewer) => v.got.findLast(m => m.t === 'chooseFormat')
const vote = (v: Viewer) => v.got.findLast(m => m.t === 'vote')
const propose = (v: Viewer, format?: string, confirmation?: string) => v.do({ do: 'propose', what: 'new-game', format, confirmation })

test('Magic new game is host-only, defaults to Standard and checks decks privately before voting', t => {
  const { all: [a, b], room, notices, load, again } = table(t, 'magic')
  load(a, { Plains: 60 }); load(b, { Secret: 5 })
  a.do({ do: 'draw', n: 1 })
  propose(b, 'Commander')
  assert.match(notices(b).at(-1)!, /host/)
  propose(a, 'unknown')
  assert.match(notices(a).at(-1)!, /Unknown game format/)
  propose(a)
  assert.equal(prompt(a)?.selected, 'Standard')
  assert.ok(prompt(a)?.formats.includes('Commander'))
  propose(a, 'Commander')
  const warning = prompt(a)!
  assert.ok(warning.confirmation)
  assert.match(warning.warnings.join(' '), /Bob.*Duplicate/)
  assert.doesNotMatch(JSON.stringify(warning), /Secret/)
  assert.equal(prompt(b), undefined)
  assert.ok(!vote(b)?.what)
  assert.equal(a.hand().length, 1)
  propose(a, 'Commander', warning.confirmation)
  assert.equal(vote(b)?.name, 'Commander')
  assert.equal(vote(b)?.ask, true)
  assert.equal(room.game.info().format, undefined)
  b.do({ do: 'agree', yes: true })
  assert.equal(a.hand().length, 0)
  assert.equal(room.game.info().format, 'Commander')
  assert.equal(room.game.data.seats[1].stats[0], 40)
  a.do({ do: 'draw', n: 1 })
  assert.equal(again().game.info().format, 'Commander')
})

test('Magic warning overrides are bound to the reviewed format and deck lists, including through the vote', t => {
  const { all: [a, b], load, room } = table(t, 'magic')
  load(a, { Plains: 60 }); load(b, { Forest: 50 })
  propose(a, 'Standard')
  const token = prompt(a)!.confirmation!
  propose(a, 'Modern', token)
  assert.notEqual(prompt(a)?.confirmation, token)
  const old = prompt(a)!.confirmation!
  load(b, { Island: 42 })
  propose(a, 'Modern', old)
  assert.notEqual(prompt(a)?.confirmation, old)
  assert.ok(!vote(b)?.what)
  propose(a, 'Modern', prompt(a)?.confirmation)
  assert.ok(vote(b)?.ask)
  load(b, { Island: 41 })
  b.do({ do: 'agree', yes: true })
  assert.equal(room.game.info().format, undefined)
  propose(a, 'Casual / Freeform')
  assert.equal(vote(b)?.name, 'Casual / Freeform')
  b.do({ do: 'agree', yes: false })
  assert.equal(room.game.info().format, undefined)
  propose(a, 'Casual / Freeform')
  b.do({ do: 'agree', yes: true })
  assert.equal(room.game.info().format, 'Casual / Freeform')
})

test('Magic setup depends on both format and initial seating', () => {
  for (const [format, n, life, free, skip, damage] of [
    ['Standard', 2, 20, 0, true, null], ['Commander', 2, 40, 0, true, 21], ['Commander', 4, 40, 1, false, 21],
    ['Brawl', 2, 25, 1, true, null], ['Brawl', 3, 30, 1, false, null], ['Casual / Freeform', 3, 20, 1, false, null],
  ] as const) {
    const c = configuration(format, Array.from({ length: n }, (_, i) => i))
    assert.deepEqual([c.initialStats.Life, c.freeMulligans, c.skipFirstDraw, c.commanderDamage], [life, free, skip, damage])
  }
})

test('Magic warnings count sideboard copies, restrictions, basic lands and format legality', () => {
  const cards = (name: string, n: number, zone = 'Library') => Array.from({ length: n }, () => ({ print: { name, fields: {}, plugin: 'magic', set: 'S', faces: [] }, zone }))
  const legality = { plugin: 'magic', db: {
    illegal: (_: string, names: string[]) => names.filter(n => n === 'Banned'),
    marked: (_: string, names: string[], column: string) => names.filter(n => n === column),
    unrated: () => [],
  } }
  const check = (...extra: ReturnType<typeof cards>) => deckWarnings('Vintage', [...cards('Plains', 60), ...extra], 'Library', legality)
  assert.deepEqual(check(), [])
  assert.match(check(...cards('Spell', 4), ...cards('Spell', 1, 'Sideboard')).join(), /four copies/)
  assert.match(check(...cards('Restricted', 2)).join(), /restricted/)
  assert.match(check(...cards('Banned', 1)).join(), /banned/)
  assert.match(check(...cards('Island', 16, 'Sideboard')).join(), /15/)
  assert.match(deckWarnings('Draft', cards('Spell', 40), 'Library').join(), /No pool/)
  assert.match(deckWarnings('Sealed', cards('Spell', 39), 'Library').join(), /40/)
})

test('a legal reprint counts even if the submitted printing is older than the format', async t => {
  const db = new CardDb(':memory:')
  t.after(() => db.close())
  const old = { name: 'Example', set: 'Old', faces: ['old'], fields: {} }
  const current = { ...old, set: 'New', faces: ['new'], fields: { Legal: 'Standard' } }
  const land = { ...current, name: 'Forest', faces: ['land'] }
  await db.replace('magic', 'first', [old, current, land])
  const cards = [old, ...Array(59).fill(land)].map(print => ({ print, zone: 'Library' }))
  assert.deepEqual(deckWarnings('Standard', cards, 'Library', { db, plugin: 'magic' }), [])
  assert.match(deckWarnings('Standard', cards, 'Library').join(), /could not be verified/)
})

test('each Constructed format distinguishes bans, missing data and ineligible cards across both lists', async t => {
  const db = new CardDb(':memory:')
  t.after(() => db.close())
  const formats = ['Standard', 'Pioneer', 'Modern', 'Legacy', 'Vintage', 'Pauper'] as const
  const row = (name: string, fields: Record<string, string>) => ({ name, fields, faces: [name], set: 'S' })
  const basic = row('Forest', { Legal: formats.join(', ') })
  const missing = row('Unknown', {}), excluded = row('Unavailable', { Legal: '' })
  const banned = formats.map(f => row(f, { Banned: f, Legal: formats.filter(n => n !== f).join(', ') }))
  const single = row('Single', { Restricted: 'Vintage', Legal: formats.join(', ') })
  await db.replace('magic', 'one', [basic, missing, excluded, ...banned, single])
  for (const format of formats) {
    const check = (...side: typeof basic[]) => deckWarnings(format, [
      ...Array(60).fill({ print: basic, zone: 'Library' }), ...side.map(print => ({ print: { ...print, plugin: 'magic' }, zone: 'Sideboard' })),
    ], 'Library', { db, plugin: 'magic' })
    assert.deepEqual(check(...banned.filter(p => p.name !== format), single), [])
    assert.deepEqual(check(...banned), ['Includes banned cards'])
    assert.deepEqual(check(missing), ['Some cards have no legality data'])
    assert.deepEqual(check(excluded), ['Cards outside the format'])
    assert.deepEqual(check(single, single), format === 'Vintage' ? ['Multiple copies of a restricted card'] : [])
  }
})

test('an updated legality feed expires approval and does not rewrite an earlier game', async t => {
  const db = new CardDb(':memory:')
  t.after(() => db.close())
  const s = setup(t)
  s.ours.set('test', plugins.get('magic')!)
  s.plugins.installed.get('test')!.data.formats = [{ label: 'Standard', legal: true, sets: [] }]
  const update = (stamp: string, fields: Record<string, string>) => db.replace('test', stamp, [{ name: 'Forest', set: 'S', faces: ['forest'], fields }])
  await update('one', { Banned: 'Standard' })
  const rooms = s.again({ db }), room = rooms.create('test')
  const a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob')
  for (const v of [a, b]) v.do({ do: 'deck', name: 'Example', text: '60 Forest' })
  propose(a, 'Standard')
  const token = prompt(a)!.confirmation!
  assert.match(prompt(a)!.warnings.join(), /banned/)
  await update('two', { Legal: 'Modern' })
  propose(a, 'Standard', token)
  assert.match(prompt(a)!.warnings.join(), /outside/)
  assert.notEqual(prompt(a)?.confirmation, token)
  propose(a, 'Standard', prompt(a)?.confirmation)
  b.do({ do: 'agree', yes: true })
  rooms.close()
  await update('three', { Legal: 'Standard' })
  const restored = s.again({ db }).get(room.id)!
  assert.deepEqual(restored.game.data.saved?.magic, configuration('Standard', [0, 1], 'two'))
  const host = new Viewer(restored, 'Ann', a.key), other = new Viewer(restored, 'Bob', b.key)
  propose(host, 'Standard')
  assert.ok(vote(other)?.ask)
})

for (const format of ['Draft', 'Sealed'] as const) {
  test(`${format} checks individual private pools, fills the sideboard and permits an override`, t => {
    const { all: [a, b], room, again } = table(t, 'magic')
    a.do({ do: 'deck', name: 'A', text: '5 Spell\n35 Island\nSide:\n1 Spare', pool: '5 Spell\n19 Spare' })
    b.do({ do: 'deck', name: 'B', text: '39 Swamp\n1 Secret', pool: '1 Other' })
    assert.equal(room.game.data.seats[0].piles.Side.length, 19)
    assert.equal(room.game.data.seats[1].piles.Side.length, 1)
    const restored = again(), host = new Viewer(restored, 'Ann', a.key), guest = new Viewer(restored, 'Bob', b.key)
    propose(host, format)
    const warning = prompt(host)!
    assert.equal(warning.warnings.length, 1)
    assert.match(warning.warnings[0], /Bob.*exceed/)
    assert.doesNotMatch(JSON.stringify(warning), /Secret|Other/)
    assert.equal(prompt(guest), undefined)
    propose(host, format, warning.confirmation)
    guest.do({ do: 'agree', yes: true })
    assert.equal(restored.game.info().format, format)
    guest.do({ do: 'deck', name: 'New', text: '40 Plains' })
    propose(host, format)
    assert.match(prompt(host)!.warnings.join(), /Bob.*No pool/)
    guest.do({ do: 'deck', name: 'New', text: '38 Plains\n1 Wastes\n1 Snow-Covered Forest', pool: '1 Wastes' })
    propose(host, format)
    assert.match(prompt(host)!.warnings.join(), /Bob.*exceed/)
    guest.do({ do: 'deck', name: 'New', text: '38 Plains\n1 Wastes\n1 Snow-Covered Forest', pool: '1 Wastes\n1 Snow-Covered Forest' })
    propose(host, format)
    assert.ok(vote(guest)?.ask)
  })
}

test('Commander and Brawl check commanders, color identity, copy exceptions and the Brawl pool', () => {
  const card = (name: string, fields: Record<string, string> = {}) => ({ name, fields, plugin: 'magic', set: 'S', faces: [] })
  const many = (print: ReturnType<typeof card>, n: number, zone = 'Library') => Array.from({ length: n }, () => ({ print, zone }))
  const legality = { plugin: 'magic', db: { illegal: () => [], marked: (_: string, names: string[], column: string) => names.filter(n => n === column), unrated: () => [] } }
  const forest = card('Forest', { Type: 'Basic Land - Forest', ColorID: 'G' }), island = card('Island', { Type: 'Basic Land - Island', ColorID: 'U' })
  const elf = card('Elf Lord', { Type: 'Legendary Creature - Elf', Cost: '{1}{G}' })
  const walker = card('Walker', { Type: 'Legendary Planeswalker - Nissa', Cost: '{G}{G}' })
  const rats = card('Rats', { Type: 'Creature - Rat', Cost: '{B}', Text: 'A deck can have any number of cards named Rats.' })
  const dwarf = card('Dwarf', { Type: 'Creature - Dwarf', Cost: '{R}', Text: 'A deck can have up to seven cards named Dwarf.' })
  const hybrid = card('Hybrid', { Type: 'Creature', Text: '{G/U}: Untap this.' })
  const check = (format: 'Commander' | 'Brawl', commanders: ReturnType<typeof card>[], ...rest: ReturnType<typeof many>) => {
    const size = format === 'Commander' ? 100 : 60, used = commanders.length + rest.length
    return deckWarnings(format, [...commanders.map(print => ({ print, zone: 'Command' })), ...rest, ...many(forest, size - used)], 'Library', legality)
  }
  assert.deepEqual(check('Commander', [elf]), [])
  assert.deepEqual(check('Commander', [walker]), ['Ineligible commander'])
  assert.deepEqual(check('Brawl', [walker]), ['Brawl card pool and ban list could not be verified'])
  assert.deepEqual(check('Commander', [elf], ...many(island, 1), ...many(hybrid, 1)), ["Cards outside the commander's color identity"])
  assert.deepEqual(check('Commander', [card('Able', { Type: 'Creature', Text: 'Able can be your commander.', ColorID: 'UG' })], ...many(island, 1)), [])
  const black = card('Boss', { Type: 'Legendary Creature', Cost: '{B}{R}' })
  assert.deepEqual(check('Commander', [black], ...many(rats, 30), ...many(dwarf, 7)).filter(w => !/identity/.test(w)), [])
  assert.match(check('Commander', [black], ...many(dwarf, 8)).join(), /Duplicate/)
  assert.match(check('Commander', [elf], ...many(card('Banned', { Type: 'Land' }), 1)).join(), /banned/)
  const partner = (name: string, id: string) => card(name, { Type: 'Legendary Creature', Text: 'Partner', ColorID: id })
  assert.deepEqual(check('Commander', [partner('A', 'G'), partner('B', 'U')], ...many(island, 1)), [])
  assert.deepEqual(check('Commander', [elf, partner('B', 'U')]), ['Two commanders that cannot be partners'])
  const chooser = card('Chooser', { Type: 'Legendary Creature', Text: 'Choose a Background', ColorID: 'G' })
  assert.deepEqual(check('Commander', [chooser, card('Past', { Type: 'Legendary Enchantment - Background', ColorID: 'U' })]), [])
  assert.deepEqual(check('Commander', [card('Secret')]), ['Commander eligibility could not be verified', 'Color identity could not be verified'])
  assert.match(check('Commander', [elf], ...many(forest, 1, 'Sideboard')).join(), /Sideboards/)
  assert.match(deckWarnings('Vintage', [...many(forest, 50), ...many(rats, 10)], 'Library', legality).join(), /^$/)

  // Vehicles and Spacecraft with power/toughness (903.3, 903.12c).
  const wastes = card('Wastes', { Type: 'Basic Land' })
  const checkColorless = (format: 'Commander' | 'Brawl', commanders: ReturnType<typeof card>[]) => {
    const size = format === 'Commander' ? 100 : 60
    return deckWarnings(format, [...commanders.map(print => ({ print, zone: 'Command' })), ...many(wastes, size - commanders.length)], 'Library', legality)
  }
  const vehicle = card('Skyship', { Type: 'Legendary Artifact - Vehicle', Cost: '{3}', Power: '4', Toughness: '4' })
  const ship = card('Station', { Type: 'Legendary Artifact - Spacecraft', Cost: '{4}', Power: '5', Toughness: '6' })
  const dryShip = card('Empty Ship', { Type: 'Legendary Artifact - Spacecraft', Cost: '{4}' })
  assert.deepEqual(checkColorless('Commander', [vehicle]), [])
  assert.deepEqual(checkColorless('Brawl', [vehicle]), ['Brawl card pool and ban list could not be verified'])
  assert.deepEqual(checkColorless('Commander', [ship]), [])
  assert.deepEqual(checkColorless('Commander', [dryShip]), ['Ineligible commander'])

  // Partner variants (702.124i), Doctor's companion (702.124m) and Background eligibility (702.124k).
  const select = (name: string) => card(name, { Type: 'Legendary Creature - Turtle', Text: 'Partner-Character select', ColorID: 'G' })
  assert.deepEqual(check('Commander', [select('Leo'), select('Don')]), [])
  assert.deepEqual(check('Commander', [select('Leo'), partner('B', 'G')]), ['Two commanders that cannot be partners'])
  const doctor = card('Four', { Type: 'Legendary Creature - Time Lord Doctor', ColorID: 'G' })
  const extraDoctor = card('Extra', { Type: 'Legendary Creature - Time Lord Doctor Human', ColorID: 'G' })
  const companion = card('Sarah', { Type: 'Legendary Creature - Human', Text: "Doctor's companion", ColorID: 'G' })
  assert.deepEqual(check('Commander', [doctor, companion]), [])
  assert.deepEqual(check('Commander', [extraDoctor, companion]), ['Two commanders that cannot be partners'])
  assert.deepEqual(check('Commander', [card('Past', { Type: 'Legendary Enchantment - Background', ColorID: 'G' })]), ['Ineligible commander'])
  assert.deepEqual(check('Commander', [chooser, card('Plain Bg', { Type: 'Enchantment - Background', ColorID: 'G' })]), ['Ineligible commander', 'Two commanders that cannot be partners'])

  // Reminder text is ignored (903.4c).
  const whiteCmd = card('Light', { Type: 'Legendary Creature', Cost: '{W}' })
  const extort = card('Thrull', { Type: 'Creature', Cost: '{W}', Text: 'Extort (Whenever you cast a spell, you may pay {W/B}.)' })
  assert.deepEqual(check('Commander', [whiteCmd], ...many(extort, 1), ...many(card('Plains', { Type: 'Basic Land - Plains' }), 98)).filter(w => /identity/.test(w)), [])
  assert.deepEqual(deckWarnings('Commander', [
    { print: whiteCmd, zone: 'Command' }, { print: extort, zone: 'Library' }, ...many(card('Plains', { Type: 'Basic Land - Plains' }), 98),
  ], 'Library', legality), [])

  // Basic land types restriction (903.5d) and colorless commander rules (903.12e).
  const plainIsland = card('Island', { Type: 'Basic Land - Island' })
  const dual = card('Tundra', { Type: 'Land - Plains Island' })
  assert.deepEqual(check('Commander', [elf], ...many(plainIsland, 1)), ["Cards outside the commander's color identity"])
  assert.deepEqual(check('Commander', [elf], ...many(dual, 1)), ["Cards outside the commander's color identity"])
  const colorless = card('Eldrazi', { Type: 'Legendary Creature', Cost: '{5}' })
  const plainForest = card('Forest', { Type: 'Basic Land - Forest' })
  const nonbasicForest = card('Dryad Arbor', { Type: 'Land - Forest' })
  assert.deepEqual(deckWarnings('Commander', [{ print: colorless, zone: 'Command' }, ...many(wastes, 99)], 'Library', legality), [])
  assert.deepEqual(deckWarnings('Commander', [{ print: colorless, zone: 'Command' }, ...many(plainForest, 99)], 'Library', legality), ["Cards outside the commander's color identity"])
  assert.deepEqual(deckWarnings('Brawl', [{ print: colorless, zone: 'Command' }, ...many(plainForest, 59)], 'Library', legality), ['Brawl card pool and ban list could not be verified'])
  assert.deepEqual(deckWarnings('Brawl', [{ print: colorless, zone: 'Command' }, ...many(plainForest, 30), ...many(plainIsland, 29)], 'Library', legality), ["Cards outside the commander's color identity", 'Brawl card pool and ban list could not be verified'])
  assert.deepEqual(deckWarnings('Brawl', [{ print: colorless, zone: 'Command' }, ...many(nonbasicForest, 1), ...many(wastes, 58)], 'Library', legality), ["Cards outside the commander's color identity", 'Brawl card pool and ban list could not be verified'])
})

test('Two-Headed Giant, Planechase and Archenemy configurations and table warnings', () => {
  const thg4 = configuration('Two-Headed Giant', [0, 1, 2, 3])
  assert.deepEqual([thg4.initialStats.Life, thg4.poisonLoss, thg4.freeMulligans, thg4.skipFirstDraw, thg4.sharedLife, thg4.sharedTeamLoss], [30, 15, 1, true, true, true])
  assert.deepEqual(thg4.teams, [[2, 0], [1, 3]])
  assert.equal(thg4.manualOnly, undefined)

  const thg6 = configuration('Two-Headed Giant', [0, 1, 2, 3, 4, 5])
  assert.deepEqual([thg6.initialStats.Life, thg6.poisonLoss], [45, 20])
  assert.equal(thg6.teams?.length, 2)
  assert.equal(thg6.teams?.[0].length, 3)

  for (const count of [2, 3]) {
    const seats = Array.from({ length: count }, (_, i) => i)
    assert.equal(configuration('Two-Headed Giant', seats).manualOnly, true)
    assert.match(tableWarnings('Two-Headed Giant', seats).join(), /even number of at least 4/)
  }
  assert.deepEqual(tableWarnings('Two-Headed Giant', [0, 1, 2, 3]), [])

  const pc2 = configuration('Planechase', [0, 1])
  assert.deepEqual([pc2.initialStats.Life, pc2.freeMulligans, pc2.skipFirstDraw, pc2.planarDecks], [20, 0, true, true])
  const pc4 = configuration('Planechase', [0, 1, 2, 3])
  assert.deepEqual([pc4.initialStats.Life, pc4.freeMulligans, pc4.skipFirstDraw, pc4.planarDecks], [20, 1, false, true])

  const ae2 = configuration('Archenemy', [0, 1])
  assert.deepEqual([ae2.initialStats.Life, ae2.seatStats, ae2.fixedStarter, ae2.schemeOwner, ae2.skipFirstDraw], [20, { 0: { Life: 40 } }, 0, 0, true])
  assert.deepEqual(ae2.teams, [[0], [1]])
  const ae3 = configuration('Archenemy', [0, 1, 2])
  assert.deepEqual([ae3.initialStats.Life, ae3.seatStats, ae3.fixedStarter, ae3.schemeOwner, ae3.freeMulligans, ae3.skipFirstDraw], [20, { 0: { Life: 40 } }, 0, 0, 1, false])
  assert.deepEqual(ae3.teams, [[0], [1, 2]])
  assert.deepEqual(tableWarnings('Archenemy', [0]), ['Archenemy requires at least 2 players'])
  assert.deepEqual(tableWarnings('Planechase', [0]), ['Planechase requires at least 2 players'])
})

test('Two-Headed Giant, Planechase and Archenemy supplementary deck validation and zone aliases', () => {
  const card = (name: string, type: string) => ({ name, fields: { Type: type }, plugin: 'magic', set: 'S', faces: [] })
  const forest = card('Forest', 'Basic Land - Forest')
  const main60 = Array.from({ length: 60 }, () => ({ print: forest, zone: 'Library' }))
  const plane = (i: number) => ({ print: card(`Plane ${i}`, 'Plane - Test'), zone: 'Command' })
  const phenom = (i: number) => ({ print: card(`Phenom ${i}`, 'Phenomenon'), zone: 'Command' })
  const scheme = (i: number, ongoing = false) => ({ print: card(`Scheme ${i}`, ongoing ? 'Ongoing Scheme' : 'Scheme'), zone: 'Command' })

  // Two-Headed Giant uses normal 60+ main, no command zone, no feed legality check.
  assert.deepEqual(deckWarnings('Two-Headed Giant', main60, 'Library'), [])
  assert.match(deckWarnings('Two-Headed Giant', [...main60, plane(1)], 'Library').join(), /command zone/)

  // Planechase planar deck rules (CR 901.3).
  const validPlanar = [...Array.from({ length: 8 }, (_, i) => plane(i)), phenom(1), phenom(2)]
  assert.deepEqual(deckWarnings('Planechase', [...main60, ...validPlanar], 'Library'), [])
  assert.match(deckWarnings('Planechase', [...main60, ...validPlanar.slice(0, 9)], 'Library').join(), /at least 10/)
  assert.match(deckWarnings('Planechase', [...main60, ...validPlanar, phenom(3)], 'Library').join(), /at most 2 phenomenon/)
  assert.match(deckWarnings('Planechase', [...main60, ...validPlanar.slice(0, 9), plane(0)], 'Library').join(), /duplicate/)
  assert.match(deckWarnings('Planechase', [...main60, ...validPlanar, { print: forest, zone: 'Command' }], 'Library').join(), /only contain plane and phenomenon/)

  // Archenemy scheme deck rules (CR 904.3).
  const validSchemes = Array.from({ length: 10 }, (_, i) => [scheme(i, i === 0), scheme(i, i === 0)]).flat()
  assert.deepEqual(deckWarnings('Archenemy', [...main60, ...validSchemes], 'Library', undefined, undefined, { seat: 0, seats: [0, 1, 2] }), [])
  assert.deepEqual(deckWarnings('Archenemy', main60, 'Library', undefined, undefined, { seat: 1, seats: [0, 1, 2] }), [])
  assert.match(deckWarnings('Archenemy', [...main60, ...validSchemes.slice(0, 19)], 'Library', undefined, undefined, { seat: 0, seats: [0, 1, 2] }).join(), /at least 20/)
  assert.match(deckWarnings('Archenemy', [...main60, ...validSchemes.slice(0, 18), scheme(0), scheme(0)], 'Library', undefined, undefined, { seat: 0, seats: [0, 1, 2] }).join(), /at most two copies/)
  assert.match(deckWarnings('Archenemy', [...main60, ...validSchemes, { print: forest, zone: 'Command' }], 'Library', undefined, undefined, { seat: 0, seats: [0, 1, 2] }).join(), /only contain scheme/)
  assert.match(deckWarnings('Archenemy', [...main60, scheme(1)], 'Library', undefined, undefined, { seat: 1, seats: [0, 1, 2] }).join(), /Only the archenemy/)

  // Deck heading aliases map Planar: and Schemes: into Command.
  const zones = {
    zones: [
      { key: 'Library', label: 'Library', owner: false, others: false, shared: false, x: 0, z: 0 },
      { key: 'Command', label: 'Command', owner: true, others: true, shared: false, x: 0, z: 0 },
    ],
    deck: 'Library',
    discard: null,
    loads: { deck: { to: 'Library', shuffle: true }, command: { to: 'Command', shuffle: false } },
  }
  const db = { find: (plugin: string, want: { name: string }) => ({ id: 1, plugin, name: want.name, set: 'S', faces: [want.name], fields: {} }) }
  const planarDeck = readDeck('Deck:\n1 Forest\nPlanar:\n1 Plane 1\nPlanar Deck:\n1 Plane 2', 'magic', db, zones, { zoneAliases })
  assert.deepEqual(planarDeck.cards.map(c => [c.print.name, c.zone]), [['Forest', 'Library'], ['Plane 1', 'Command'], ['Plane 2', 'Command']])
  const schemeDeck = readDeck('Deck:\n1 Forest\nSchemes:\n2 Scheme 1\nScheme Deck:\n1 Scheme 2', 'magic', db, zones, { zoneAliases })
  assert.deepEqual(schemeDeck.cards.map(c => [c.print.name, c.zone]), [['Forest', 'Library'], ['Scheme 1', 'Command'], ['Scheme 1', 'Command'], ['Scheme 2', 'Command']])
})
