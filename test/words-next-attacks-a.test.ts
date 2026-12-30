import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Other: mon(undefined, { Weakness: 'Fire x2' }),
  'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  Lodestar: mon('[C] Lodestar: 40+ damage. You may do 40 damage plus 10 more damage for each [L] Energy attached to this Pokemon. If you do, this Pokemon does 10 damage to itself.'),
  'Charm Tool': { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to has more HP.' },
  Booster: { Stage: 'Trainer', Text: 'Attach Booster to your Active Pokemon.' },
  Minus: mon('[C] Minus: 10 damage. Flip a coin. If heads, choose 1 Energy attached to the Defending Pokemon. Your opponent returns that card to his or her hand.'),
  Grab: mon("[C] Grab: Choose a Trainer card attached to 1 of your opponent's Pokemon. Your opponent shuffles that card into his or her deck."),
  Sting: mon('[C] Sting: 20+ damage. Flip a coin. If heads, this attack does 20 damage plus 10 more damage. If tails, this attack does damage and the Defending Pokemon is now Paralyzed.'),
  Dart: mon("[C] Dart: 10 damage. Choose an Energy card attached to the Defending Pokemon. Your opponent returns that card to their hand."),
}

test('a coin that shows heads returns the chosen Energy of the Defending Pokemon to its player hand', t => {
  for (const [heads, returned] of [[true, 1], [false, 0]] as const) {
    const g = match(t, cards, ['Minus'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] })
    g.room.game.coin = () => heads
    g.hit(); if (g.q()) g.answer(g.a)
    assert.equal(g.b.hand().filter(c => c.front.name === 'Water Energy').length, returned)
    assert.equal(g.harm('Plain'), 10)
  }
})

test('an attack can choose an energy of the Defending Pokemon and return it to its player hand', t => {
  const g = match(t, cards, ['Dart'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] })
  g.hit(); if (g.q()) g.answer(g.a)
  assert.equal(g.b.hand().filter(c => c.front.name === 'Water Energy').length, 1)
  assert.equal(g.harm('Plain'), 10)
})

test('an attack can shuffle any chosen Trainer card of the opponent into its deck, but no Energy', t => {
  for (const name of ['Charm Tool', 'Booster']) {
    const g = match(t, cards, ['Grab'], ['Plain'], { a: ['Fire Energy'], b: [name, 'Water Energy'] })
    g.hit(); while (g.q()) { const q = g.q()!; if (q.cards) g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards.find(c => c.ok)!.id] }); else g.answer(g.a) }
    assert.match(g.lines(g.b).join(' '), new RegExp(`moves ${name} to the top of their Deck`))
    assert.deepEqual(g.data.table.filter(c => c.on === g.card('Plain', 1).id).map(c => g.data.prints[c.print].name), ['Water Energy'])
  }
})

test('the attack keeps its damage and the coin decides the added damage and the condition', t => {
  for (const [heads, damage, paralyzed] of [[true, 30, false], [false, 20, true]] as const) {
    const g = match(t, cards, ['Sting'], ['Plain'], { a: ['Fire Energy'] })
    g.room.game.coin = () => heads
    g.hit()
    assert.equal(g.harm('Plain'), damage)
    assert.equal(/is now Paralyzed/.test(g.lines(g.a).join(' ')), paralyzed)
  }
})

test('an optional bonus counts each Energy of the type and the attacker takes the self damage only when it is chosen', t => {
  for (const [yes, damage, self] of [[true, 60, 10], [false, 40, 0]] as const) {
    const g = match(t, cards, ['Lodestar'], ['Plain'], { a: ['Lightning Energy', 'Lightning Energy'] })
    g.hit()
    assert.equal(g.q()?.choices[0]?.port, 'yes'); g.answer(g.a, yes ? 0 : 1)
    assert.equal(g.harm('Plain'), damage)
    assert.equal(g.harm('Lodestar', 0), self)
  }
})
