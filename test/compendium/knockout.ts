import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { HAND } from '../../shared/zones.ts'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern ruling 571: https://compendium.pokegym.net/ruling/571/
// Q: If the Defending Pokemon is Knocked Out by Dialga G LV.X's "Remove Lost" attack, is a coin still
// flipped to see if the Energy attached to the Defending Pokemon will be sent to the Lost Zone?
// A: Yes, you calculate the damage dealt first, then flip for the energies to go to the Lost Zone,
// and finally remove any Pokemon that are knocked out.
// Printing: PL1_122, Dialga G LV.X:
// [M][M][C][C] Remove Lost: 80 damage. Flip a coin until you get tails. For each heads, remove
// an Energy card attached to the Defending Pokemon and put it in the Lost Zone.

const DEFENDER_HP = 50
const LOST_ZONE = 'Lost Zone'
const CARDS: Record<string, Record<string, string>> = {
  'Dialga G': {
    Stage: 'Basic', HP: '120', Type: 'Metal',
    Text: '[M][M][C][C] Remove Lost: 80 damage. Flip a coin until you get tails. For each heads, remove an Energy card attached to the Defending Pokemon and put it in the Lost Zone.',
  },
  'Bench Ann': { Stage: 'Basic', HP: '60', Type: 'Metal' },
  Defender: { Stage: 'Basic', HP: String(DEFENDER_HP), Type: 'Water' },
  'Bench Bob': { Stage: 'Basic', HP: '60', Type: 'Water' },
  'Metal Energy': { Stage: 'Energy' },
  'Fire Energy': { Stage: 'Energy' },
  'Water Energy': { Stage: 'Energy' },
  'Prize A': { Stage: 'Basic', HP: '60', Type: 'Colorless' },
  'Prize B': { Stage: 'Basic', HP: '60', Type: 'Colorless' },
  'Prize C': { Stage: 'Basic', HP: '60', Type: 'Colorless' },
  Pad: { Stage: 'Basic', HP: '60', Type: 'Colorless' },
}

const idsOf = (pile: { id: string }[]) => pile.map(c => c.id)
const has = (pile: { id: string }[], id: string, times = 1) => pile.filter(c => c.id === id).length === times

/**
 * Builds a fresh room where Ann's Dialga G has Remove Lost powered and Bob's Defender has one Energy
 * attached and is one hit from being Knocked Out. Runs the attack with the given forced coins, watching
 * the table at every coin flip, answers Bob's Knock Out question explicitly, and checks the common
 * Knock Out and Prize outcome. Returns the resulting piles for each variant's own expectation.
 */
function play(t: TestContext, coins: boolean[]) {
  const g = driven(CARDS)(t, ['Dialga G', 'Bench Ann'], ['Defender', 'Bench Bob'], {
    a: ['Metal Energy', 'Metal Energy', 'Fire Energy', 'Fire Energy'],
    b: ['Water Energy'],
    prizes: ['Prize A', 'Prize B', 'Prize C'],
    deck: Array.from({ length: 20 }, () => 'Pad'),
    bobsDeck: Array.from({ length: 20 }, () => 'Pad'),
    coins,
  })
  const { game, data } = g, { rules } = game

  // The test table supplies only Deck and Prizes, so add the production Lost Zone before anything resolves.
  if (!rules.zones.some(z => z.label === LOST_ZONE)) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: 'Lost', label: LOST_ZONE })
  for (const s of Object.values(data.seats)) s.piles.Lost ??= []

  const defender = data.table.find(c => data.prints[c.print].name === 'Defender' && c.holder === 1 && !c.on)!
  const attacker = data.table.find(c => data.prints[c.print].name === 'Dialga G' && c.holder === 0 && !c.on)!
  const energy = data.table.find(c => c.on === defender.id)!
  assert.ok(attacker, 'the attacker is in play')
  assert.ok(defender, 'the Defender is in play')
  assert.ok(energy, 'the Defender has one Energy attached')
  assert.equal(data.prints[energy.print].name, 'Water Energy')
  assert.equal(data.table.filter(c => c.on === attacker.id).length, 4, 'the attacker has four Energy attached')
  assert.equal(data.table.filter(c => c.on === defender.id).length, 1, 'the Defender has exactly one Energy attached')
  assert.ok(data.table.some(c => c.holder === 0 && data.prints[c.print].name === 'Bench Ann'), 'Ann has a spare Benched Pokemon')
  assert.ok(data.table.some(c => c.holder === 1 && data.prints[c.print].name === 'Bench Bob'), 'Bob has a spare Benched Pokemon')

  const prizeKey = rules.zones.find(z => z.label === 'Prizes')!.key, discardKey = rules.discard!
  const prizeName = (c: { print: number }) => data.prints[c.print].name
  const prizesBefore = idsOf(data.seats[0].piles[prizeKey])
  const prizesBeforeNames = data.seats[0].piles[prizeKey].map(prizeName)
  const handBefore = data.seats[0].piles[HAND].length
  const handBeforeIds = new Set(idsOf(data.seats[0].piles[HAND]))
  assert.equal(prizesBefore.length, 3, 'Ann has Prize cards to take')
  assert.equal(new Set(prizesBeforeNames).size, 3, 'the Prize cards are distinct, to tell which one was taken')
  assert.equal(data.seats[1].piles[discardKey].length, 0, 'Bob has an empty discard pile to begin with')

  const discard0 = () => data.seats[0].piles[discardKey] ?? []
  const discard1 = () => data.seats[1].piles[discardKey] ?? []
  const lost0 = () => data.seats[0].piles.Lost ?? []
  const lost1 = () => data.seats[1].piles.Lost ?? []
  const damageOnDefender = () => {
    const card = data.table.find(c => c.id === defender.id)
    return card ? (card.counters.white ?? 0) * 10 : 0
  }

  // Capture the state at each coin flip: the damage has already been dealt (80 is lethal for 50 HP),
  // and the Defender and its attached Energy are still in play, so the Knock Out cleanup has not run yet.
  const scripted = game.coin
  let calls = 0
  const results: boolean[] = []
  game.coin = () => {
    calls++
    assert.ok(calls <= coins.length, `no more than ${coins.length} coin flips are made`)
    assert.ok(data.table.some(c => c.id === defender.id), 'the Defender is still in play when the coin is flipped')
    assert.ok(damageOnDefender() >= DEFENDER_HP, `the damage has reached the Knock Out threshold before the flip (was ${damageOnDefender()})`)
    assert.ok(data.table.find(c => c.id === energy.id)?.on === defender.id, 'the attached Energy is still on the Defender when the coin is flipped')
    assert.ok(!lost1().some(c => c.id === energy.id), 'the Energy is not in the Lost Zone before the flip resolves')
    assert.ok(!discard1().some(c => c.id === energy.id), 'the Energy is not in the discard pile before the flip resolves')
    assert.ok(!discard1().some(c => c.id === defender.id), 'the Defender is not in the discard pile before the flip resolves')
    const value = scripted()
    results.push(value)
    return value
  }
  t.after(() => { game.coin = scripted })

  g.attack('Remove Lost')

  // The flip must have happened, in the exact forced sequence.
  assert.ok(calls > 0, 'a coin was flipped for the attack')
  assert.deepEqual(results, coins, 'the coins came up as forced')
  assert.equal(g.flips(), coins.length, 'the attack made exactly the expected number of coin flips')

  // The Defender is one hit from Knock Out, so Bob is asked before it leaves play.
  const q = g.q(g.b)
  assert.ok(q, 'the Knock Out question is asked')
  assert.equal(q.title, 'Defender')
  assert.deepEqual(q.choices.map(c => c.port), ['out', 'stays'])
  assert.equal(g.q(g.a) ?? null, null, 'the question is for the Defender\'s owner')
  g.b.do({ do: 'answer', step: q.step, port: 'out' })
  assert.equal(g.q(g.b) ?? null, null, 'no further choice is needed to carry on')
  assert.equal(g.q(g.a) ?? null, null, 'no further choice is needed to carry on')

  // The Knock Out and the Prize award happen in both outcomes.
  assert.ok(!data.table.some(c => c.id === defender.id), 'the Knocked Out Defender is no longer on the table')
  assert.ok(has(discard1(), defender.id), 'the Knocked Out Defender goes to the discard pile')
  assert.ok(!lost1().some(c => c.id === defender.id), 'the Defender itself does not go to the Lost Zone')

  const prizesAfter = idsOf(data.seats[0].piles[prizeKey])
  const prizesAfterNames = data.seats[0].piles[prizeKey].map(prizeName)
  assert.equal(prizesAfter.length, prizesBefore.length - 1, 'Ann takes exactly one Prize card')
  const taken = prizesBeforeNames.filter(name => !prizesAfterNames.includes(name))
  assert.equal(taken.length, 1, 'one Prize card left Ann\'s Prizes')
  const hand = data.seats[0].piles[HAND]
  assert.equal(hand.length, handBefore + 1, 'Ann\'s hand gains one card')
  const gained = hand.filter(c => !handBeforeIds.has(c.id))
  assert.equal(gained.length, 1, 'the card Ann gained is her Prize card')
  assert.equal(prizeName(gained[0]), taken[0], 'the Prize card is in Ann\'s hand')

  return {
    data, defenderId: defender.id, energyId: energy.id, results, calls,
    onTable: (id: string) => data.table.some(c => c.id === id),
    discard0, discard1, lost0, lost1,
  }
}

/** Remove Lost sends its one attached Energy to the Lost Zone on heads, before the Defender is Knocked Out. */
const heads: Variant = {
  name: 'heads',
  expected: 'With the coin flips heads then tails, the one Energy attached to the Defending Pokemon is removed to the Lost Zone, then the Knocked Out Defender goes to the discard pile and Ann takes a Prize.',
  run: t => {
    const r = play(t, [true, false])
    assert.ok(has(r.lost1(), r.energyId), 'the exact attached Energy card is in the Lost Zone')
    assert.ok(has(r.lost1(), r.energyId, 1), 'the Energy card is in the Lost Zone exactly once')
    assert.ok(!r.lost1().some(c => c.id === r.defenderId), 'the Defender is not in the Lost Zone')
    assert.ok(!has(r.discard1(), r.energyId), 'the Energy card is not in the discard pile')
    assert.ok(!r.discard0().some(c => c.id === r.energyId), 'the Energy card is not in Ann\'s discard pile either')
    assert.ok(!r.onTable(r.energyId), 'the Energy has left play')
  },
}

/** Remove Lost removes nothing on tails, so the Energy goes to the discard pile with the Knocked Out Defender. */
const tails: Variant = {
  name: 'tails',
  expected: 'With the coin flip tails, no Energy is removed, so the one Energy attached to the Defending Pokemon goes to the discard pile with the Knocked Out Defender, and Ann takes a Prize.',
  run: t => {
    const r = play(t, [false])
    assert.ok(has(r.discard1(), r.energyId), 'the exact attached Energy card goes to the discard pile with the Defender')
    assert.ok(has(r.discard1(), r.energyId, 1), 'the Energy card is in the discard pile exactly once')
    assert.ok(has(r.discard1(), r.defenderId), 'the Defender is in the discard pile')
    assert.ok(!r.lost1().some(c => c.id === r.energyId), 'the Energy card is not in the Lost Zone')
    assert.ok(!r.lost0().some(c => c.id === r.energyId), 'the Energy card is not in Ann\'s Lost Zone either')
    assert.ok(!r.onTable(r.energyId), 'the Energy has left play')
  },
}

const scenarios: Scenario[] = [{ key: 'modern/571/a', variants: [heads, tails] }]
export default scenarios
