import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Weakling: mon('[C] Poke: 10 damage.'),
  Ironvine: mon("[C][C][C] Spike Hurl: 80 damage. This attack does 20 damage times the amount of [M] Energy attached to this Pokemon to 1 of your opponent's Benched Pokemon. You can't do more than 100 damage to a Benched Pokemon in this way. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Sludgy: mon('[W][W] Blight Wave: 50x damage. If your opponent\'s Active Pokemon is Poisoned, this attack does 50 damage for each damage counter on that Pokemon.'),
  'Metal Energy': energy, 'Fire Energy': energy, 'Water Energy': energy, 'Psychic Energy': energy,
  Wisp: mon('[P] Small Spite: During your opponent\'s next turn, if this Pokemon is Knocked Out by damage from an attack, discard an Energy attached to the Attacking Pokemon.', { HP: '30' }),
  Basher: mon('[W][C] Bash: 60 damage.'),
  Lookout: mon('[C][C] Long Watch: 30+ damage. If your opponent\'s Active Pokemon moved from the Bench to the Active Spot during your opponent\'s last turn, this attack does 120 more damage.'),
  Streamer: mon("[C][C] Plenty: During your next turn, you may attach any number of Energy cards from your hand to your Pokemon."),
  Sneerer: mon('[C] Foul Note: 10 damage. If the Defending Pokemon is Poisoned, put 3 more damage counters on that Pokemon between turns. This effect can be applied more than once.'),
  Tank: mon('[C] Wall: 0 damage.', { HP: '200' }),
  Zapper: mon("[W][C] Dissolve: 60 damage. Discard an Energy attached to the Defending Pokemon at the end of your opponent's next turn."),
  Burrower: mon('[W][C] Burrow Trap: Flip a coin. If tails, this attack does nothing. If heads, prevent all effects of an attack, including damage, done to this Pokemon during your opponent\'s next turn. If this Pokemon is your Active Pokemon at the end of your opponent\'s next turn, put 6 damage counters on 1 of your opponent\'s Benched Pokemon.'),
}
/** Ann attacks Bob's Active Pokemon. */
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => duel(t, CARDS, anns, bobs, on, hand)

test('damage to a Benched Pokemon counts the Metal Energy on the attacker and is never more than 100', t => {
  const bench = (on: string[]) => { const g = start(t, ['Ironvine'], ['Plain', 'Weakling'], { a: on }); g.hit(); return g }
  const two = bench(['Metal Energy', 'Metal Energy', 'Fire Energy']); assert.equal(two.harm('Weakling'), 40, 'two Metal Energy make 40'); assert.equal(two.harm('Plain'), 80, 'the Active one gets the printed 80')
  assert.equal(bench(['Metal Energy', 'Metal Energy', 'Metal Energy']).harm('Weakling'), 60, 'three make 60')
  assert.equal(bench(Array(6).fill('Metal Energy')).harm('Weakling'), 100, 'six would be 120, but it stops at 100')
})

test('a Poisoned Active Pokemon takes 50 for each damage counter on it, and nothing changes when it is not Poisoned', t => {
  const g = start(t, ['Sludgy'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); const d = g.card('Plain', 1)!; d.counters.white = 1; d.counters.blue = 1; g.hit()
  assert.equal(g.harm('Plain'), 70, 'the counter already there, 50 for it, and 10 more from the Poison between turns')
  const two = start(t, ['Sludgy'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); two.card('Plain', 1)!.counters.white = 2; two.card('Plain', 1)!.counters.blue = 1; two.hit()
  assert.equal(two.harm('Plain'), 120, 'two counters give 100, and the Poison adds 10')
  const h = start(t, ['Sludgy'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }); h.card('Plain', 1)!.counters.white = 2; h.hit()
  assert.equal(h.harm('Plain'), 20, 'not Poisoned: this attack does nothing')
})

test('an Energy of the Defending Pokemon goes at the end of the opponent\'s next turn, and the attacker chooses it', t => {
  const g = start(t, ['Zapper'], ['Plain'], { a: ['Water Energy', 'Water Energy'], b: ['Fire Energy', 'Fire Energy'] })
  const left = () => g.data.table.filter(c => c.on === g.card('Plain', 1)!.id).length
  g.hit(); assert.equal(g.harm('Plain'), 60); assert.equal(left(), 2, 'nothing goes yet')
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(left(), 2, 'not at the end of the turn that follows the attack')
  assert.ok(g.q(g.a)?.cards, 'the one who attacked is asked'); assert.ok(!g.q(g.b), 'the other player is not asked')
  g.pick('Fire Energy'); assert.equal(left(), 1, 'one Energy is discarded')
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 }); assert.ok(!g.q(g.a), 'it happens once'); assert.equal(left(), 1)
})

test('nothing is asked when the Defending Pokemon has no Energy at that time', t => {
  const g = start(t, ['Zapper'], ['Plain'], { a: ['Water Energy', 'Water Energy'] })
  g.hit(); g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 })
  assert.ok(!g.q(g.a))
})

test('heads blocks the next turn\'s attacks, and at its end the attacker puts 6 counters on a Benched Pokemon if this one is still Active', t => {
  const g = start(t, ['Burrower'], ['Plain', 'Weakling'], { a: ['Water Energy', 'Water Energy'], b: ['Water Energy'] }); g.room.game.coin = () => true
  g.hit()
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); g.answer(g.b, 0); assert.equal(g.harm('Burrower', 0), 0, 'the attack of the next turn is prevented')
  assert.ok(!g.q(g.a), 'one Benched Pokemon is the only choice, so nothing is asked'); assert.equal(g.harm('Weakling'), 60, 'six damage counters on the Benched Pokemon')
})

test('tails does nothing at all, so the next turn is not protected and nothing is put on the Bench', t => {
  const g = start(t, ['Burrower'], ['Plain', 'Weakling'], { a: ['Water Energy', 'Water Energy'], b: ['Water Energy'] }); g.room.game.coin = () => false
  g.hit()
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); g.answer(g.b, 0); assert.equal(g.harm('Burrower', 0), 50, 'not protected')
  assert.ok(!g.q(g.a), 'nobody is asked'); assert.equal(g.harm('Weakling'), 0)
})

test('an attack that Knocks out Wisp during the next turn costs the attacker an Energy, chosen by the one who used Small Spite', t => {
  const g = start(t, ['Wisp', 'Plain'], ['Basher'], { a: ['Psychic Energy'], b: ['Water Energy', 'Water Energy'] })
  const left = () => g.data.table.filter(c => c.on === g.card('Basher', 1)!.id).length
  g.hit(); assert.equal(left(), 2, 'nothing goes yet, the attack is in the next turn')
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); g.answer(g.b, 0)
  assert.ok(g.q(g.a), 'the one who used Small Spite is asked'); g.pick('Water Energy')
  assert.equal(left(), 1, 'one Energy of the Attacking Pokemon is discarded')
})

test('Small Spite asks nothing when the attack does not Knock out Wisp', t => {
  const g = start(t, ['Wisp', 'Plain'], ['Basher'], { a: ['Psychic Energy'], b: ['Water Energy', 'Water Energy'] })
  const left = () => g.data.table.filter(c => c.on === g.card('Basher', 1)!.id).length
  g.hit(); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); g.answer(g.b, 1)
  assert.ok(!g.q(g.a), 'Bob used No attack, so nothing is asked'); assert.equal(left(), 2)
})

test('Plenty lets the next turn attach any number of Energy from hand, but not the turn after', t => {
  const g = start(t, ['Streamer', 'Plain'], ['Plain'], { a: ['Water Energy', 'Water Energy'] }, ['Water Energy', 'Water Energy', 'Water Energy', 'Water Energy', 'Water Energy'])
  const on = () => g.data.table.filter(c => c.on === g.card('Streamer')!.id).length
  g.hit(); g.b.do({ do: 'turnto', by: 1 })
  for (let i = 0; i < 3; i++) g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Water Energy')!.id], to: g.card('Streamer')!.id })
  assert.equal(on(), 5, 'three more Energy in the next turn, with the two from before')
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 })
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Water Energy')!.id], to: g.card('Streamer')!.id })
  assert.equal(on(), 6, 'the turn after, the usual one Energy is still fine')
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Water Energy')!.id], to: g.card('Streamer')!.id })
  assert.equal(on(), 6, 'but no second one, as the effect is over')
})

test('Long Watch adds 120 when the opponent\'s Active Pokemon came up from the Bench during their last turn', t => {
  const g = start(t, ['Lookout', 'Plain'], ['Plain', 'Weakling'], { a: ['Water Energy', 'Water Energy'], b: ['Water Energy'] })
  g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'retreat' }); g.answer(g.b); g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.card('Weakling', 1)!.rose, 4, 'Weakling came up in Bob\'s turn, the one before this')
  g.hit(); assert.equal(g.harm('Weakling'), 150, '30 plus 120')
})

test('each use of Foul Note adds 3 more counters to the Poison at each Pokemon Checkup, while the Defending Pokemon is Poisoned', t => {
  const g = start(t, ['Sneerer'], ['Tank'], { a: ['Water Energy'], b: [] })
  g.card('Tank', 1)!.counters.blue = 1
  g.hit(); g.a.do({ do: 'turnto', by: 1 }); const one = g.harm('Tank')
  assert.equal(one, 90, 'the attack 10, and two Pokemon Checkups of 10 from Poison and 3 more counters (30) each')
  g.a.do({ do: 'turnto', by: 1 }); g.hit(); g.a.do({ do: 'turnto', by: 1 })
  assert.equal(g.harm('Tank') - one, 80, 'the second use adds 3 more: one Checkup of 10 from Poison and 6 counters (60), plus the attack 10')
})

test('the added counters are gone with the Poison, and a new Poison hurts as usual', t => {
  const g = start(t, ['Sneerer'], ['Tank'], { a: ['Water Energy'], b: [] }), tank = () => g.card('Tank', 1)!; tank().counters.blue = 1
  g.hit(); assert.equal(g.harm('Tank'), 50, 'the attack, and Poison with 3 more counters'); delete tank().counters.blue; g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.harm('Tank'), 50)
  tank().counters.blue = 1; g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.harm('Tank'), 60)
})
