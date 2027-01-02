import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameCard, Print } from '../server/game.ts'
import type { TurnTable } from '../server/rules/formats.ts'
import { evaluateLayers, type LayerInput } from '../plugins/magic/layers.ts'
import { applyCandidate, candidates, drain, type DamageEvent, type DieEvent, type ReplacementState } from '../plugins/magic/replacements.ts'

const mkObj = (id: string, power: number, toughness: number, more: Partial<LayerInput> = {}): LayerInput => ({
  cardId: id, gen: 0, timestamp: 1, owner: 0, controller: 0,
  isCreature: true, isLand: false, subtypes: [], keywords: [],
  power, toughness, ...more,
})

test('CR 613 layers: 7b before 7c regardless of timestamp, 7d switch example (CR 613.4d)', () => {
  // Base 1/1 (newer timestamp 10) vs +1/+1 (older timestamp 2) -> always 2/2!
  const res1 = evaluateLayers(
    [mkObj('a', 4, 4)],
    [
      { id: 'pump', timestamp: 2, layer: 7, sublayer: 'c', targetCardId: 'a', targetGen: 0, power: 1, toughness: 1 },
      { id: 'base', timestamp: 10, layer: 7, sublayer: 'b', targetCardId: 'a', targetGen: 0, power: 1, toughness: 1 },
    ],
  )
  assert.deepEqual([res1.get('a')!.power, res1.get('a')!.toughness], [2, 2])

  // CR 613.4d example: 1/3 + +0/+1 + switch -> 4/1; +5/+0 applied in 7c before switch -> 4/6!
  const res2 = evaluateLayers(
    [mkObj('a', 1, 3)],
    [
      { id: 'e1', timestamp: 1, layer: 7, sublayer: 'c', targetCardId: 'a', targetGen: 0, power: 0, toughness: 1 },
      { id: 'sw', timestamp: 2, layer: 7, sublayer: 'd', targetCardId: 'a', targetGen: 0, switchPT: true },
      { id: 'e2', timestamp: 3, layer: 7, sublayer: 'c', targetCardId: 'a', targetGen: 0, power: 5, toughness: 0 },
    ],
  )
  assert.deepEqual([res2.get('a')!.power, res2.get('a')!.toughness], [4, 6])
})

test('CR 613 Layer 6 timestamp vs dependency, Layer 4 dependency, and dependency loop (CR 613.8b)', () => {
  // Independent timestamp ordering in Layer 6: lose all (ts 1) then gain first strike (ts 2) -> has first strike.
  const ind1 = evaluateLayers(
    [mkObj('a', 2, 2, { keywords: ['deathtouch'] })],
    [
      { id: 'lose', timestamp: 1, layer: 6, scope: 'all creatures', loseAll: true },
      { id: 'gain', timestamp: 2, layer: 6, targetCardId: 'a', targetGen: 0, grant: ['first strike'] },
    ],
  )
  assert.deepEqual(ind1.get('a')!.keywords, ['first strike'])

  // Reverse timestamps: gain first strike (ts 1) then lose all (ts 2) -> no abilities.
  const ind2 = evaluateLayers(
    [mkObj('a', 2, 2, { keywords: ['deathtouch'] })],
    [
      { id: 'gain', timestamp: 1, layer: 6, targetCardId: 'a', targetGen: 0, grant: ['first strike'] },
      { id: 'lose', timestamp: 2, layer: 6, scope: 'all creatures', loseAll: true },
    ],
  )
  assert.deepEqual(ind2.get('a')!.keywords, [])

  // Layer 6 dependency: creature static granting first strike (ts 1) is removed by loseAll (ts 10) -> nobody has first strike.
  const depLose = evaluateLayers([
    mkObj('lord', 1, 1, { timestamp: 1, statics: [{ layer: 6, scope: 'own creatures', grant: ['first strike'] }] }),
    mkObj('other', 2, 2, { timestamp: 2 }),
    mkObj('hum', 0, 0, { timestamp: 10, isCreature: false, statics: [{ layer: 6, scope: 'all creatures', loseAll: true }] }),
  ])
  assert.deepEqual(depLose.get('lord')!.keywords, [])
  assert.deepEqual(depLose.get('other')!.keywords, [])

  // Layer 6 conditional dependency: "creatures with first strike have deathtouch" (ts 1) depends on "creatures you control have first strike" (ts 5).
  const depChain = evaluateLayers([
    mkObj('grantDT', 1, 1, { timestamp: 1, statics: [{ layer: 6, scope: 'creatures with first strike', grant: ['deathtouch'] }] }),
    mkObj('grantFS', 1, 1, { timestamp: 5, statics: [{ layer: 6, scope: 'own creatures', grant: ['first strike'] }] }),
  ])
  assert.deepEqual(depChain.get('grantDT')!.keywords, ['first strike', 'deathtouch'])
  assert.deepEqual(depChain.get('grantFS')!.keywords, ['first strike', 'deathtouch'])

  // Layer 4 dependency: "goblins are zombies" (ts 1) depends on "all creatures are goblins" (ts 5).
  const depL4 = evaluateLayers([
    mkObj('a', 2, 2, { timestamp: 2, subtypes: ['elf'] }),
    mkObj('toZombie', 1, 1, { timestamp: 1, isCreature: false, statics: [{ layer: 4, scope: 'goblins', setSubtype: 'zombie' }] }),
    mkObj('toGoblin', 1, 1, { timestamp: 5, isCreature: false, statics: [{ layer: 4, scope: 'all creatures', setSubtype: 'goblin' }] }),
  ])
  assert.deepEqual(depL4.get('a')!.subtypes, ['zombie'])

  // Dependency loop (CR 613.8b): two mutual loseAll effects on each other -> breaks loop by earliest timestamp!
  const loop = evaluateLayers([
    mkObj('x', 1, 1, { timestamp: 1, statics: [{ layer: 6, scope: 'all creatures', loseAll: true }] }),
    mkObj('y', 1, 1, { timestamp: 2, statics: [{ layer: 6, scope: 'all creatures', loseAll: true }] }),
  ])
  assert.equal(loop.get('x')!.loseAll, true)
  assert.equal(loop.get('y')!.loseAll, true)
})

function mockTable(defs: { id: string; owner: number; holder: number; print: Print }[]) {
  const prints = defs.map(d => d.print)
  const cards: GameCard[] = defs.map((d, i) => ({
    id: d.id, print: i, owner: d.owner, holder: d.holder, zone: 'table', up: true, x: 0, z: 0, turn: 0,
    counters: {}, note: '', hover: false, still: false, on: null, made: false, ext: { gen: 0, ts: i + 1 },
  }))
  return {
    tableCards: () => cards,
    print: (c: GameCard) => prints[c.print],
  } as unknown as TurnTable
}

test('CR 616 replacements: self bucket before other, competing orders, prevention recomputation, die replacements and 614.5', () => {
  const furnace: Print = { plugin: 'magic', name: 'Furnace', set: 'S', faces: ['f'], fields: { Type: 'Enchantment', Cost: '{0}', Text: 'If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.' } }
  const amp: Print = { plugin: 'magic', name: 'Amp', set: 'S', faces: ['a'], fields: { Type: 'Enchantment', Cost: '{0}', Text: 'If a source would deal damage to a permanent or player, it deals that much damage plus 1 instead.' } }
  const selfDie: Print = { plugin: 'magic', name: 'Colossus', set: 'S', faces: ['c'], fields: { Type: 'Creature', Cost: '{0}', Power: '2', Toughness: '2', Text: "If this creature would die, shuffle it into its owner's library instead." } }
  const exileDie: Print = { plugin: 'magic', name: 'Rest', set: 'S', faces: ['r'], fields: { Type: 'Enchantment', Cost: '{0}', Text: 'If a creature would die, exile it instead.' } }
  const shuffleDie: Print = { plugin: 'magic', name: 'Wheel', set: 'S', faces: ['w'], fields: { Type: 'Enchantment', Cost: '{0}', Text: "If a creature would die, shuffle it into its owner's library instead." } }

  // Competing damage replacements: double vs +1 on 2 -> (2*2)+1 = 5 vs (2+1)*2 = 6.
  const t1 = mockTable([
    { id: 'furn', owner: 0, holder: 0, print: furnace },
    { id: 'amp', owner: 0, holder: 0, print: amp },
  ])
  const runOrder = (firstLabel: string) => {
    const state: ReplacementState = { order: [0, 1] }
    const ev: DamageEvent = { kind: 'damage', sourceName: 'Shock', sourceController: 0, target: { kind: 'player', seat: 1 }, amount: 2, applied: [] }
    const s = { state, table: t1 }
    const c1 = candidates(s, ev)
    assert.equal(c1.length, 2)
    const first = c1.find(c => c.label.includes(firstLabel))!
    assert.equal(applyCandidate(s, ev, first.id), true)
    // CR 614.5: cannot re-apply the same effect.
    const c2 = candidates(s, ev)
    assert.equal(c2.length, 1)
    assert.equal(applyCandidate(s, ev, c2[0].id), true)
    assert.equal(candidates(s, ev).length, 0)
    return ev.amount
  }
  assert.equal(runOrder('Double'), 5)
  assert.equal(runOrder('+1'), 6)

  // CR 616.1f recomputation: prevent 2 before double yields 0 and drops double; double first yields 2.
  const t2 = mockTable([{ id: 'furn', owner: 0, holder: 0, print: furnace }])
  const preventTest = (preventFirst: boolean) => {
    const state: ReplacementState = {
      order: [0, 1],
      preventions: [{ id: 'p1', until: 'endOfTurn', target: { kind: 'player', seat: 1 }, remaining: 2, label: 'Prevent' }],
    }
    const ev: DamageEvent = { kind: 'damage', sourceName: 'Shock', sourceController: 0, target: { kind: 'player', seat: 1 }, amount: 2, applied: [] }
    const s = { state, table: t2 }
    const c1 = candidates(s, ev)
    assert.equal(c1.length, 2)
    const pick = c1.find(c => preventFirst ? c.label.includes('Prevent') : c.label.includes('Double'))!
    applyCandidate(s, ev, pick.id)
    if (preventFirst) {
      assert.equal(ev.amount, 0)
      assert.deepEqual(candidates(s, ev), [])
    } else {
      assert.equal(ev.amount, 4)
      const c2 = candidates(s, ev)
      assert.equal(c2.length, 1)
      applyCandidate(s, ev, c2[0].id)
      assert.equal(ev.amount, 2)
    }
    return ev.amount
  }
  assert.equal(preventTest(true), 0)
  assert.equal(preventTest(false), 2)

  // CR 616.1a self bucket beats CR 616.1e other bucket automatically.
  const t3 = mockTable([
    { id: 'col', owner: 1, holder: 1, print: selfDie },
    { id: 'rest', owner: 0, holder: 0, print: exileDie },
  ])
  const dieEv1: DieEvent = { kind: 'die', cardId: 'col', owner: 1, controller: 1, reason: 'lethal', applied: [] }
  const state3: ReplacementState = { order: [0, 1], pendingEvents: [dieEv1] }
  let result3: string | undefined
  drain({ state: state3, table: t3 }, () => {}, (_s, _ev, rep) => { result3 = rep?.to })
  assert.equal(result3, 'library')

  // Competing die replacements in other bucket: choosing exile skips library shuffle.
  const t4 = mockTable([
    { id: 'rest', owner: 0, holder: 0, print: exileDie },
    { id: 'wheel', owner: 0, holder: 0, print: shuffleDie },
  ])
  const dieEv2: DieEvent = { kind: 'die', cardId: 'x', owner: 1, controller: 1, reason: 'lethal', applied: [] }
  const state4: ReplacementState = { order: [0, 1] }
  const c4 = candidates({ state: state4, table: t4 }, dieEv2)
  assert.equal(c4.length, 2)
  applyCandidate({ state: state4, table: t4 }, dieEv2, c4.find(c => c.label.includes('Exile'))!.id)
  assert.deepEqual(dieEv2.replaced, { to: 'exile' })
  assert.deepEqual(candidates({ state: state4, table: t4 }, dieEv2), [])
})
