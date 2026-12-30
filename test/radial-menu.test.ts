import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardMenu, type CardMenuAction, type CardMenuSource, type RadialCardMenu } from '../client/src/cardActions.ts'
import { seats, toTable } from '../shared/layout.ts'
import type { ActionReference, CardActionAvailability, RoomInfo, ToServer } from '../shared/messages.ts'
import { buttonsFor, type Button, type Field, kindOf, type Ours, PLAIN } from '../shared/ours.ts'
import type { CardFront, CardView } from '../shared/types.ts'
import { HAND, TABLE } from '../shared/zones.ts'
import { plugins } from './course.ts'

const pokemon = plugins.get('pokemon') as Ours, magic = plugins.get('magic') as Ours, SEAT = seats(10)[0]
/** One card, the way the client has it: a face-up card with the fields given. */
function view(ours: Ours, id: string, name: string, fields: Record<string, string>, zone: string, pos?: [number, number], over: Partial<CardView> = {}): CardView {
  const front: CardFront = { url: name, name, text: '', ...kindOf(ours, fields) }, p = pos ? toTable(SEAT, pos[0], pos[1]) : { x: 0, z: 0 }
  return { id, owner: 0, holder: 0, zone, index: 0, faceUp: true, x: p.x, z: p.z, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, front, back: null, ...over } as CardView
}
const ACTIVE: [number, number] = [0, -0.72], BENCH: [number, number] = [-1.32, 0.58], PLAY: [number, number] = [1.32, -0.72]
const BASIC = { Stage: 'Basic', HP: '50' }, ENERGY = { Stage: 'Energy - Basic' }, TRAINER = { Stage: 'Trainer - Item' }
const ELF = { Type: 'Creature - Elf' }, JACE = { Type: 'Legendary Planeswalker - Jace' }
/** A room of the game with its zones, as the client gets it. `ours` null is a game without our plugin. */
function room(game: 'pokemon' | 'magic', ours: Ours | null, cardActions: RoomInfo['cardActions'] = []): RoomInfo {
  const names = game === 'pokemon' ? ['Deck', 'Discard', 'Lost Zone', 'Prizes'] : ['Library', 'Graveyard', 'Exiled', 'Command', 'Sideboard']
  const zones = [{ key: HAND, label: 'Hand', owner: true, others: false, shared: false, x: 0, z: 0 }, ...names.map(n => ({ key: n, label: n, owner: true, others: false, shared: false, x: 0, z: 0 }))]
  return { id: 't', plugin: 'test', back: '', zones, deck: names[0], discard: names[1], loads: {}, stats: [], globals: [], phases: [], actions: [], cardActions, chat: [], worth: { white: 10 }, peek: true, ours, address: null } as unknown as RoomInfo
}
/** The buttons the plugin gives for a card, from the real `buttonsFor`. */
function buttons(ours: Ours | null, room: RoomInfo, views: CardView[], id: string): Button[] {
  const field = { ours: ours ?? PLAIN, views, me: 0, seat: SEAT, hidden: false, lines: { room, ids: [], me: 0, spots: () => [] } } as unknown as Field
  return buttonsFor(field, id)
}
/** A menu for one card, and what its entries did when they were run. */
function menu(ours: Ours | null, game: 'pokemon' | 'magic', views: CardView[], id: string, o: { available?: CardActionAvailability; buttons?: Button[]; cardActions?: RoomInfo['cardActions'] } = {}) {
  const r = room(game, ours, o.cardActions), list = o.buttons ?? buttons(ours, r, views, id), calls: Record<string, unknown>[] = []
  const d: CardMenuSource['do'] = {
    press: b => { calls.push({ press: b }) }, send: m => { calls.push({ send: m }) }, run: line => { calls.push({ run: line }) }, act: (kind, color) => { calls.push({ act: kind, color }) },
    note: () => { calls.push({ note: true }) }, attach: () => { calls.push({ attach: true }) }, toPile: (zone, at) => { calls.push({ toPile: zone, at }) },
    faceDown: () => { calls.push({ faceDown: true }) }, faceUp: () => { calls.push({ faceUp: true }) }, setCounter: color => { calls.push({ setCounter: color }) },
  }
  const m = cardMenu({ view: views.find(v => v.id === id)!, me: 0, room: r, others: [{ seat: 1, name: 'Bob' }], buttons: list, available: o.available, do: d })
  return { m, calls, list }
}
const all = (m: RadialCardMenu): CardMenuAction[] => [...(m.primary?.options ?? []), ...m.information, ...m.status, ...m.movement, ...m.damage, ...m.more].flatMap(e => [e, ...(e.items ?? [])])
const ids = (list: CardMenuAction[]) => list.map(e => e.id)
const run = (m: RadialCardMenu) => { for (const e of all(m)) { e.run?.(); e.minus?.(); e.plus?.() } }
const ref = (label: string, extra: Omit<ActionReference, 'label'> = {}): ActionReference => ({ cost: '[R]', damage: '30', text: '', label, ...extra })
const NONE: CardActionAvailability = { play: [], activate: [], attack: [] }

test('the centre: attack first, then play, then activate, and none without a rule answer', () => {
  const r = { id: 'x', a: [ref('Ember')], p: [ref('Play')], c: [ref('Ability')] }
  for (const [name, avail, kind] of [
    ['everything', { play: r.p, activate: r.c, attack: r.a }, 'attack'], ['play and ability', { play: r.p, activate: r.c, attack: [] }, 'play'], ['ability only', { play: [], activate: r.c, attack: [] }, 'activate'],
    ['attack and play', { play: r.p, activate: [], attack: r.a }, 'attack'], ['attack only', { play: [], activate: [], attack: r.a }, 'attack'], ['nothing', NONE, null],
  ] as const) {
    const { m } = menu(pokemon, 'pokemon', [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], 'a', { available: avail as CardActionAvailability })
    assert.equal(m.primary?.kind ?? null, kind, name)
    assert.equal(m.primary?.label ?? null, kind === 'attack' ? 'ATTACK' : kind === 'play' ? 'PLAY' : kind === 'activate' ? 'ACTIVATE' : null, name)
  }
  assert.equal(menu(pokemon, 'pokemon', [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], 'a').m.primary, null, 'no rule answer, no centre')
})
test('several attacks open a chooser, and an ability beside an attack stays in More', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], avail: CardActionAvailability = { play: [], activate: [ref('Flare')], attack: [ref('Ember'), ref('Scorch')] }
  const { m } = menu(pokemon, 'pokemon', v, 'a', { available: avail })
  assert.equal(m.primary?.options.length, 2)
  assert.deepEqual(ids(m.more).slice(0, 1), ['ref:activate:"Flare"'])
  assert.equal(m.more[0].label, 'Flare', 'the ability keeps its own words')
})
test('the rule options run their command, or the button they stand for', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], send: ToServer = { do: 'attack', id: 'a', key: 'ember' }
  const attack = buttons(pokemon, room('pokemon', pokemon), v, 'a').find(b => b.label === 'Attack…')!
  const { m, calls } = menu(pokemon, 'pokemon', v, 'a', { available: { play: [], activate: [], attack: [ref('Ember', { command: send }), ref('Scorch', { button: attack })] } })
  m.primary!.options[0].run!(); m.primary!.options[1].run!()
  assert.deepEqual(calls, [{ send }, { press: attack }])
  assert.equal(ids(m.more).includes('do:{"run":"/attack"}'), false, 'the attack button is not in More twice')
})
test('Pokémon active: status, damage, movement and information', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE), view(pokemon, 'b', 'Shellpup', BASIC, TABLE, BENCH), view(pokemon, 'e', 'Fire', ENERGY, HAND)]
  const { m } = menu(pokemon, 'pokemon', v, 'a')
  assert.equal(m.title, 'Cindling')
  assert.deepEqual(ids(m.status), ['counter:blue:toggle', 'counter:red:toggle', 'turn:3', 'turn:2', 'turn:1'])
  assert.deepEqual(m.status.slice(0, 2).map(e => [e.label, e.on, e.keep]), [['Poisoned', false, true], ['Burned', false, true]])
  assert.deepEqual(ids(m.damage), ['counter:white:1', 'counter:white:5', 'counter:white:10'])
  assert.deepEqual(m.damage.map(e => e.label), ['Damage', '± 50', '± 100'])
  assert.equal(m.damage[0].value, '0/50', 'damage of the card against its health')
  assert.ok(ids(m.movement).includes('retreat'), 'retreat is a movement')
  assert.equal(m.movement.find(e => e.id === 'zone:Discard:top')?.key, 'X', 'knocked out is the discard, with its shortcut')
  assert.ok(!ids(m.movement).includes('tap'), 'a game with statuses has no tap')
  assert.equal(m.information[0].key, 'N'); assert.equal(m.information[0].label, 'Add note')
  assert.ok(!ids(m.status).includes('clear:all') && !ids(m.status).includes('clear:status'), 'nothing to clear')
})
test('Pokémon bench: no attack, and damage like the active', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE), view(pokemon, 'b', 'Shellpup', BASIC, TABLE, BENCH)]
  const { m } = menu(pokemon, 'pokemon', v, 'b', { available: NONE })
  assert.equal(m.primary, null)
  assert.deepEqual(m.status, []); assert.equal(m.damage.length, 3)
  assert.ok(!all(m).some(e => e.label === 'Attack…'))
})
test('Pokémon energy and trainers have no damage and no statuses, and play from the hand', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE), view(pokemon, 'f', 'Fire', ENERGY, HAND), view(pokemon, 't', 'Potion', TRAINER, HAND)]
  const energy = menu(pokemon, 'pokemon', v, 'f', { available: NONE }).m
  assert.deepEqual([energy.damage, energy.status], [[], []])
  assert.deepEqual(ids(energy.movement).filter(i => i.startsWith('attach')), ['attach:active', 'attach:pick'])
  assert.ok(ids(energy.movement).includes('place:free:down') && !ids(energy.movement).includes('place:free:up'), 'with our plugin there is no plain Play')
  const trainer = menu(pokemon, 'pokemon', v, 't', { available: { play: [ref('Play')], activate: [], attack: [] } }).m
  assert.equal(trainer.primary?.kind, 'play')
  assert.ok(ids(trainer.movement).includes('place:play:up') && ids(trainer.movement).includes('zone:Discard:top'))
  assert.equal(menu(pokemon, 'pokemon', v, 't', { available: NONE }).m.primary, null, 'a trainer that cannot be played is a full BACK')
})
test('Magic creature and planeswalker', () => {
  const c = [view(magic, 'c', 'Elf', ELF, TABLE, [0, 0], { counters: { orange: 1, green: 2 } }), view(magic, 'w', 'Jace', JACE, TABLE, [0, 0.5], { counters: { blue: 3 } })]
  const creature = menu(magic, 'magic', c, 'c').m
  assert.deepEqual(ids(creature.damage), ['counter:orange:1'])
  assert.equal(creature.damage[0].value, '1')
  assert.deepEqual(ids(creature.status), ['counter:green', 'clear:all'], 'counters on the card can be cleared')
  assert.equal(creature.status[0].value, '2'); assert.equal(creature.status[0].label, 'Green')
  const tap = creature.movement.find(e => e.id === 'tap')!
  assert.deepEqual([tap.label, tap.key], ['Tapped', 'T'], 'the plugin words, with the shortcut of tap')
  assert.equal(creature.movement.find(e => e.id === 'flip')?.key, 'F')
  const walker = menu(magic, 'magic', c, 'w').m
  assert.deepEqual(ids(walker.damage), [], 'a planeswalker takes no damage, as it has no damage button')
  assert.deepEqual(ids(walker.status), ['counter:blue', 'clear:all'])
  assert.equal(walker.status[0].value, '3')
})
test('a game without our plugin keeps the manual controls', () => {
  const v = [view(magic, 'c', 'Elf', ELF, TABLE, [0, 0], { counters: { green: 2 } }), view(magic, 'h', 'Elf', ELF, HAND)]
  const field = menu(null, 'magic', v, 'c'), inHand = menu(null, 'magic', v, 'h').m
  assert.deepEqual([field.m.damage, field.m.primary], [[], null])
  assert.ok(ids(field.m.movement).includes('tap') && ids(field.m.movement).includes('attach:pick') && ids(field.m.movement).includes('zone:Graveyard:top'))
  assert.ok(ids(inHand.movement).includes('place:free:up'), 'Play is there for a game without our plugin')
  assert.ok(ids(field.m.more).includes('peek') === false && ids(field.m.more).includes('show') && ids(field.m.more).includes('arrow'))
  assert.ok(ids(inHand.movement).includes('place:free:down') && ids(inHand.movement).includes('zone:Graveyard:top'))
})
test('every button of the plugin is reachable or represented, once', () => {
  const cases: [Ours | null, 'pokemon' | 'magic', CardView[], string][] = [
    [pokemon, 'pokemon', [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE), view(pokemon, 'b', 'Shellpup', BASIC, TABLE, BENCH)], 'a'],
    [pokemon, 'pokemon', [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE), view(pokemon, 'b', 'Shellpup', BASIC, TABLE, BENCH), view(pokemon, 'e', 'Fire', ENERGY, TABLE, BENCH, { on: 'b' })], 'e'],
    [pokemon, 'pokemon', [view(pokemon, 'f', 'Fire', ENERGY, HAND), view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], 'f'],
    [pokemon, 'pokemon', [view(pokemon, 't', 'Potion', TRAINER, HAND)], 't'],
    [magic, 'magic', [view(magic, 'c', 'Elf', ELF, TABLE, [0, 0]), view(magic, 'w', 'Jace', JACE, TABLE, [0, 0.5])], 'c'],
    [magic, 'magic', [view(magic, 'w', 'Jace', JACE, TABLE, [0, 0.5])], 'w'],
    [magic, 'magic', [view(magic, 'c', 'Elf', ELF, HAND)], 'c'],
  ]
  for (const [ours, game, v, id] of cases) for (const available of [undefined, NONE]) {
    const { m, calls, list } = menu(ours, game, v, id, { available })
    run(m)
    for (const b of list) {
      const c = b.do && 'counter' in (b.do as object) && !(b.do as { toggle?: true }).toggle ? (b.do as { counter: string }).counter : null
      const reached = calls.some(x => x.press === b) || (c !== null && calls.some(x => (x.send as { color?: string } | undefined)?.color === c))
      assert.ok(reached, `${id}: ${b.label} is reachable or represented`)
    }
    assert.deepEqual([...new Set(ids(all(m)))].length, ids(all(m)).length, 'ids are unique')
  }
})
test('labels do not matter: the groups stay the same', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], list = buttons(pokemon, room('pokemon', pokemon), v, 'a')
  const plain = menu(pokemon, 'pokemon', v, 'a', { buttons: list }).m, renamed = menu(pokemon, 'pokemon', v, 'a', { buttons: list.map(b => ({ ...b, label: 'x' })) }).m
  for (const g of ['status', 'damage', 'movement', 'more', 'information'] as const) assert.deepEqual(ids(renamed[g]), ids(plain[g]), g)
})
test('damage: minus stops at 0, and a line sets what is left', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE, { counters: { white: 3 } })], { m, calls } = menu(pokemon, 'pokemon', v, 'a')
  assert.equal(m.damage[0].value, '30/50')
  m.damage[1].minus!(); assert.deepEqual(calls.at(-1), { send: { do: 'counter', ids: ['a'], color: 'white', set: 0 } }, 'less than 50 left: set to 0')
  m.damage[0].minus!(); assert.deepEqual(calls.at(-1), { send: { do: 'counter', ids: ['a'], color: 'white', by: -1 } })
  m.damage[2].minus!(); assert.deepEqual(calls.at(-1), { send: { do: 'counter', ids: ['a'], color: 'white', set: 0 } })
  m.damage[2].plus!(); assert.deepEqual(calls.at(-1), { send: { do: 'counter', ids: ['a'], color: 'white', by: 10 } })
})
test('Clear Status clears the conditions and the turn, and leaves the damage', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE, { counters: { white: 3, blue: 1 }, turn: 3 })], { m, calls } = menu(pokemon, 'pokemon', v, 'a')
  const clear = m.status.find(e => e.id === 'clear:status')!
  assert.equal(clear.label, 'Clear Status'); clear.run!()
  assert.deepEqual(calls, [{ send: { do: 'counter', ids: ['a'], color: 'blue', set: 0 } }, { send: { do: 'turn', ids: ['a'], turn: 0 } }], 'damage is not among them')
  const all3 = menu(pokemon, 'pokemon', v, 'a').m
  assert.equal(all3.status.find(e => e.id === 'clear:all')?.label, 'Clear All')
  const clean = menu(pokemon, 'pokemon', [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], 'a').m
  assert.ok(!clean.status.some(e => e.id.startsWith('clear')))
})
test('Clear All runs the card action', () => {
  const v = [view(magic, 'c', 'Elf', ELF, TABLE, [0, 0], { counters: { green: 1 } })], { m, calls } = menu(magic, 'magic', v, 'c')
  m.status.find(e => e.id === 'clear:all')!.run!()
  assert.deepEqual(calls.at(-1), { act: 'CLEARCARD', color: undefined })
})
test('hand cards: no status, and what is in More for them', () => {
  const v = [view(magic, 'h', 'Elf', ELF, HAND)], { m } = menu(magic, 'magic', v, 'h')
  assert.deepEqual([m.information, m.status, m.damage], [[], [], []])
  // The hand has more movements than seven: the least important, here Another zone, move into More.
  assert.deepEqual(ids(m.more), ['zone:other', 'show'])
  assert.equal(m.more[1].label, 'Show this card to…'); assert.deepEqual(m.more[1].items?.map(e => e.label), ['Everybody', 'Bob'])
})
test('the whole menu has unique ids', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE, { counters: { white: 1, blue: 2 } }), view(pokemon, 'b', 'Shellpup', BASIC, TABLE, BENCH)]
  for (const id of ['a', 'b']) { const { m } = menu(pokemon, 'pokemon', v, id, { available: { play: [ref('P')], activate: [ref('A')], attack: [ref('X')] } }), list = ids(all(m)); assert.equal(new Set(list).size, list.length, id) }
})
test('an option keeps its id when the list around it changes', () => {
  const v = [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], attack = (key: string) => ref(key, { command: { do: 'attack', id: 'a', key } }), of = (...keys: string[]) => ids(menu(pokemon, 'pokemon', v, 'a', { available: { ...NONE, attack: keys.map(attack) } }).m.primary!.options)
  assert.equal(of('Ember', 'Scorch', 'Blaze')[2], of('Scorch', 'Blaze')[1])
})
test('Tap / untap stays within reach where turns are conditions', () => {
  const { m, calls } = menu(pokemon, 'pokemon', [view(pokemon, 'a', 'Cindling', BASIC, TABLE, ACTIVE)], 'a'), tap = m.more.find(e => e.id === 'tap')!
  assert.equal(tap.key, 'T'); tap.run!(); assert.deepEqual(calls, [{ act: 'MAKERIGHT90DEGREES', color: undefined }])
})
test("without our plugin the counters of Lackey's plugin stand with the state of the card, by their names", () => {
  const { m } = menu(null, 'magic', [view(magic, 'a', 'Elf', ELF, TABLE, BENCH)], 'a', { cardActions: [{ kind: 'ADDCOUNTER', label: 'Add Charge +1', color: 'red', button: false }, { kind: 'REMOVECOUNTER', label: 'Remove Charge', color: 'red', button: false }] })
  assert.deepEqual(m.status.map(e => [e.id, e.label, e.value]), [['counter:red', 'Charge', '0']])
})
