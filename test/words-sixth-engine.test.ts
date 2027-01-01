import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Water', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Spare: mon(), Other: mon(), Third: mon(), Fourth: mon(), Small: mon('[C] Tap: 20 damage.', { HP: '20' }), Grown: mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Plain' }), Elder: mon('[C] Tap: 20 damage.', { Stage: 'Stage 2 - Grown' }),
  Hurry: { Stage: 'Trainer - Stadium', Text: 'Each player may evolve a Pokemon that he or she just played or evolved during that turn.' },
  Return: { Stage: 'Trainer - Supporter', Text: 'Each player returns 1 of his or her Benched Pokemon and all cards attached to it to his or her hand. (You return your Pokemon first.)' },
  Whirl: mon("Poke-Power: Great Whirl. Once during your turn (before your attack), you may use this power. Any player who has 4 or more Benched Pokemon chooses 3 of his or her Benched Pokemon. Put the other Benched Pokemon and all cards attached to them in the Lost Zone. (You choose your Pokemon first.) This power can't be used if Whirl is affected by a Special Condition. | [C] Tap: 20 damage."),
  Gate: mon("Poke-Body: Dark Toll. Whenever your opponent's Pokemon tries to attack, your opponent discards 1 card from his or her hand. (If your opponent can't discard 1 card, your opponent's Pokemon can't attack.) You can't use more than 1 Dark Toll Poke-Body each turn. | [C] Tap: 20 damage."),
  Slip: mon("Ability: Slip Off. When this Pokemon is Knocked Out, flip a coin. If heads, shuffle this Pokemon and all cards attached to it into your deck, and your opponent can't take any Prize cards for it.", { HP: '20' }),
  Caller: mon("Ability: Slow Swing. When your opponent's Active Pokemon is Knocked Out, flip a coin. If heads, choose which of your opponent's Benched Pokemon becomes their new Active Pokemon. | [C] Tap: 20 damage."),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}
const LOST = 'Lost Zone', PRIZES = 'Prizes'
/** Ann attacks Bob. `coin` is how every coin falls. */
const start = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], coin = true) => {
  const g = match(t, CARDS, anns, bobs, { a: ['Fire Energy'], b: ['Water Energy'] }, hand); g.room.game.coin = () => coin
  const { rules } = g.room.game; if (!rules.zones.some(z => z.label === LOST)) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST }); for (const seat of [0, 1]) g.data.seats[seat].piles[LOST] = []
  g.room.game.add(0, ['Plain', 'Plain'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), PRIZES, 'x')
  const names = (seat: number, zone: string) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name).sort()
  const hits = (v = g.a) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); if (g.last(v)?.question) g.answer(v) }
  const take = (name: string, v = g.a) => { const q = g.q(v)!; v.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok && c.front?.name === name)!.id] }) }
  const evolve = (from: string, to: string) => g.a.do({ do: 'evolve', id: g.a.hand().find(h => h.front.name === to)!.id, on: g.card(from, 0).id })
  const active = (seat: number) => g.data.table.filter(c => c.holder === seat && !c.on).map(c => g.data.prints[c.print].name).filter(n => g.slot(n, seat) === 'active')
  /** Goes on until Bob's Active Pokémon that has no HP left is out. */
  const out = () => { for (let i = 0; i < 4 && g.q(g.b)?.choices?.some(c => c.port === 'out'); i++) g.b.do({ do: 'answer', step: g.q(g.b)!.step, port: 'out' }) }
  return { ...g, deck: rules.deck, discard: rules.discard!, names, hits, take, evolve, active, out }
}

test('with the Stadium in play a Pokemon evolves in the turn it was played, and again', t => {
  const g = start(t, ['Plain'], ['Other'], ['Grown', 'Elder', 'Hurry']); g.card('Plain', 0).since = g.data.turn.n
  g.evolve('Plain', 'Grown'); assert.ok(!g.card('Grown', 0)); g.put(g.a, 'Hurry', 1.32, -0.72, true); g.evolve('Plain', 'Grown'); assert.ok(g.card('Grown', 0)); g.evolve('Grown', 'Elder'); assert.ok(g.card('Elder', 0))
})
test('each player takes a Benched Pokemon back, whoever plays the card first', t => {
  const g = start(t, ['Plain', 'Spare', 'Third'], ['Other', 'Small', 'Fourth'], ['Return']); g.put(g.a, 'Return', 1.32, -0.72, true); assert.ok(!g.q(g.b)); g.take('Third'); assert.ok(!g.q(g.a)); g.take('Small', g.b)
  assert.ok(g.a.hand().some(c => c.front.name === 'Third')); assert.ok(g.b.hand().some(c => c.front.name === 'Small')); assert.ok(g.card('Spare', 0) && g.card('Fourth', 1))
})
test('only one of the players needs a Benched Pokemon for that', t => {
  const g = start(t, ['Plain'], ['Other', 'Small', 'Fourth'], ['Return']); g.put(g.a, 'Return', 1.32, -0.72, true); g.take('Fourth', g.b); assert.deepEqual(g.b.hand().map(c => c.front.name), ['Fourth'])
})
test('Benched Pokemon beyond three go to the Lost Zone, and nobody takes a Prize card', t => {
  const g = start(t, ['Whirl', 'Plain', 'Spare', 'Third', 'Fourth'], ['Other', 'Small']); g.a.do({ do: 'ability' } as never); for (let i = 0; i < 3 && !g.q()?.cards; i++) g.answer(g.a); g.take('Spare')
  assert.deepEqual(g.names(0, LOST), ['Spare']); assert.ok(!g.q(g.b)); assert.ok(g.card('Small', 1)); assert.equal(g.names(0, PRIZES).length, 2)
})
test('an attack costs a card of the hand first, and cannot be used without one', t => {
  const g = start(t, ['Plain'], ['Gate'], ['Spare', 'Other']); g.hits(); assert.equal(g.harm('Gate'), 0); g.take('Other'); assert.equal(g.harm('Gate'), 20); assert.deepEqual(g.names(0, g.discard), ['Other']); assert.deepEqual(g.a.hand().map(c => c.front.name), ['Spare'])
  const none = start(t, ['Plain'], ['Gate']); none.hits(); assert.equal(none.harm('Gate'), 0); assert.ok(!none.q())
  const own = start(t, ['Gate'], ['Plain'], ['Spare']); own.hits(); assert.equal(own.harm('Plain'), 20); assert.equal(own.a.hand().length, 1)
})
test('with heads a Knocked Out Pokemon goes into the deck, and nobody takes a Prize card for it', t => {
  const g = start(t, ['Plain'], ['Slip', 'Spare']); g.hits(); g.out(); assert.ok(!g.card('Slip', 1)); const all = [...g.names(1, g.deck), ...g.b.hand().map(c => c.front.name)]; assert.ok(all.includes('Slip') && all.includes('Water Energy')); assert.deepEqual(g.names(1, g.discard), []); assert.equal(g.names(0, PRIZES).length, 2); assert.deepEqual(g.active(1), ['Spare'])
  const tails = start(t, ['Plain'], ['Slip', 'Spare'], [], false); tails.hits(); tails.out(); assert.deepEqual(tails.names(1, tails.discard), ['Slip', 'Water Energy']); assert.equal(tails.names(0, PRIZES).length, 1)
})
test('with heads the attacker chooses the next Active Pokemon', t => {
  const g = start(t, ['Caller'], ['Small', 'Spare', 'Other']); g.hits(); g.out(); assert.ok(!g.q(g.b)); assert.ok(g.q(g.a)?.cards); g.take('Other'); assert.deepEqual(g.active(1), ['Other']); assert.ok(!g.data.fallen && !g.data.chooser)
  const tails = start(t, ['Caller'], ['Small', 'Spare', 'Other'], [], false); tails.hits(); tails.out(); assert.ok(!tails.q(tails.a)); tails.take('Spare', tails.b); assert.deepEqual(tails.active(1), ['Spare'])
})
