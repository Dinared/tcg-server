import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Next: mon(),
  'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Belt: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Look at this.' },
  Sprayer: mon("[W][W][C][C] Spray: 80 damage. You may do 40 damage instead of 80 to the Defending Pokemon. If you do, this attack does 40 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Cutter: mon('[C] Cutter: 10+ damage. Flip 4 coins. This attack does 10 damage plus 10 more damage if exactly 1 is heads, or 20 more damage if exactly 2 are heads, or 40 more damage if exactly 3 are heads, or 80 more damage if all 4 are heads.'),
  Bolter: mon("[W][W] Bolt: 40 damage. If your opponent has any Benched Pokemon, choose 1 of them and this attack does 10 damage to that Pokemon for each [W] Energy attached to this Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Gadgeter: mon('[C][C] Gadget: 60 damage. If this Pokemon has a Pokemon Tool card attached to it, you may do 100 damage instead of 60 to the Defending Pokemon. If you do, discard that Pokemon Tool card.'),
  Blossy: mon('[C][C][C] Bloom: 50+ damage. If you have at least 3 Blossy in play, this attack does 50 damage plus 50 more damage.'),
  Quaker: mon("[W][C] Quake: 80 damage. Discard a [W] Energy card attached to this Pokemon. Does 10 damage to your Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Raider: mon('[G] Raid: 120 damage. Choose 1 of your Benched Grubby and shuffle that Pokemon and all attached cards into your deck. If you can\'t shuffle a Grubby into your deck, this attack does nothing.'),
  Grubby: mon(),
  Echoer: mon('[C][C] Echo: 50 damage. Choose Item cards or Supporter cards. During your opponent\'s next turn, they can\'t play any of the chosen cards from their hand.'),
}

/** The attacker uses the attack, choosing the attack if asked. A question about what the text may do is answered with `yes`; other questions are left open. */
const start = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  let q = g.q(); if (q?.choices?.[0]?.port === 'attack') { g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }); q = g.q() }
  return q
}
const attack = (g: ReturnType<typeof match>, yes?: boolean) => {
  const q = start(g); if (q && yes !== undefined && q.choices?.some((c: { port: string }) => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' })
}

test('a may-wording lowers the damage to the Defending Pokemon and hits one Benched Pokemon only if it is done', t => {
  for (const yes of [true, false]) {
    const g = match(t, cards, ['Sprayer'], ['Plain', 'Mate'], { a: ['Water Energy', 'Water Energy', 'Fire Energy', 'Fire Energy'] })
    attack(g, yes)
    assert.equal(g.harm('Plain'), yes ? 40 : 80)
    assert.equal(g.harm('Mate'), yes ? 40 : 0)
  }
})

test('a may-wording reads as a choice, and the damage to the Benched Pokemon has no Weakness or Resistance', () => {
  const [line] = readPokemon({ name: 'Sprayer', hp: '200', text: cards.Sprayer.Text })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [{ do: 'may', steps: [{ do: 'base', n: 40 }, { do: 'damage', n: 40, to: { side: 'opponent', at: 'bench', pick: 1 }, bench: 'plain' }] }])
})

test('coins that give exactly one, two, three or all four heads add the matching amount', t => {
  for (const [coins, damage] of [[[false, false, false, false], 10], [[true, false, false, false], 20], [[true, true, false, false], 30], [[true, true, true, false], 50], [[true, true, true, true], 90]] as const) {
    const g = match(t, cards, ['Cutter'], ['Plain'], { a: ['Fire Energy'] })
    const left = [...coins]
    g.room.game.coin = () => left.shift() ?? false
    attack(g)
    assert.equal(g.harm('Plain'), damage, `coins ${coins.map(Number)}`)
  }
})

test('damage per Energy goes to the Benched Pokemon that is chosen', t => {
  const g = match(t, cards, ['Bolter'], ['Plain', 'Mate', 'Next'], { a: ['Water Energy', 'Water Energy', 'Water Energy'] })
  attack(g)
  g.pick('Mate')
  assert.equal(g.harm('Mate'), 30)
  assert.equal(g.harm('Next'), 0)
  assert.equal(g.harm('Plain'), 40)
})

test('a Pokemon Tool on the attacker lets the attack do more, and nothing changes without one', t => {
  const withTool = match(t, cards, ['Gadgeter'], ['Plain'], { a: ['Belt', 'Fire Energy', 'Fire Energy'] })
  attack(withTool, true)
  assert.equal(withTool.harm('Plain'), 100)
  const without = match(t, cards, ['Gadgeter'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  attack(without)
  assert.equal(without.harm('Plain'), 60)
  assert.equal(without.q(), undefined)
})

test('the extra damage counts only while there are three of that name in play', t => {
  for (const [names, damage] of [[['Blossy', 'Blossy', 'Blossy'], 100], [['Blossy', 'Blossy'], 50]] as const) {
    const g = match(t, cards, [...names], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
    attack(g)
    assert.equal(g.harm('Plain'), damage)
  }
})

test('discarding an Energy and damaging the own Benched Pokemon', t => {
  const g = match(t, cards, ['Quaker', 'Mate'], ['Plain'], { a: ['Water Energy', 'Water Energy', 'Fire Energy'] })
  attack(g)
  if (g.q()) g.pick('Water Energy')
  assert.equal(g.harm('Plain'), 80)
  assert.equal(g.harm('Mate', 0), 10)
})

test('a chosen Benched Pokemon goes back into the deck, or the attack does nothing', t => {
  const g = match(t, cards, ['Raider', 'Grubby'], ['Plain'], { a: ['Grass Energy'] })
  attack(g)
  if (g.q()) g.pick('Grubby')
  assert.equal(g.harm('Plain'), 120)
  const none = match(t, cards, ['Raider'], ['Plain'], { a: ['Grass Energy'] })
  attack(none)
  assert.equal(none.harm('Plain'), 0)
  assert.equal(none.q(), undefined)
})

test('a choice between two kinds of card is asked of the attacker', t => {
  const g = match(t, cards, ['Echoer'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] })
  const q = start(g)
  assert.ok(q, 'the attacker is asked')
  assert.equal(q.choices.length, 2)
  g.answer(g.a, 1)
  assert.equal(g.harm('Plain'), 50)
})
