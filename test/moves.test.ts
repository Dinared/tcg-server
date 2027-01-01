import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), able = (text: string, more = {}) => mon(`Ability: Gift. ${text} | [C] Tap: 50 damage.`, more)
const card = (Stage: string) => (Text: string) => ({ Stage: `Trainer - ${Stage}`, Text }), supporter = card('Supporter'), item = card('Item'), FOE = "your opponent's Active Pokemon", NEXT = "During your opponent's next turn", PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Leafy: mon(undefined, { Type: 'Grass' }), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, Pair: { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' },
  Rush: mon('[C] Rush: 20+ damage. If this Pokemon moved from your Bench to the Active Spot this turn, this attack does 70 more damage.'), Late: mon("[C] Late: 90 damage. If this Pokemon didn't move from the Bench to the Active Spot this turn, this attack does nothing."), Leap: able("Once during your turn, when this Pokemon moves from your Bench to the Active Spot, you may put 3 damage counters on 1 of your opponent's Pokemon."),
  Mend: mon('[C] Mend: 10+ damage. If this Pokemon was healed during this turn, this attack does 80 more damage.'), Salve: item('Heal 30 damage from 1 of your Pokemon.'), Cue: mon('[C] Cue: 10+ damage. If you played a Supporter card from your hand during this turn, this attack does 60 more damage.'), Draw: supporter('Draw a card.'),
  Grudge: mon("[C] Grudge: 10+ damage. If this Pokemon was damaged by an attack during your opponent's last turn, this attack does that much more damage."), Venom: mon(`[C] Venom: Your opponent's Active Pokemon is now Poisoned. During Pokemon Checkup, put 4 damage counters on that Pokemon instead of 1.`),
  Lock: mon(`[C] Lock: 10 damage. ${NEXT}, they can't play any Item cards from their hand.`), Seal: able("As long as this Pokemon is in the Active Spot, your opponent can't play any Supporter cards from their hand."), Hail: mon(`[C] Hail: For each of your opponent's Pokemon, flip a coin. If heads, this attack does 30 damage to that Pokemon. ${PLAIN}`),
  Gift: item('Choose up to 2 of your Pokemon and attach a Basic Energy card from your discard pile to each of them.'), Sweep: supporter("Discard a Special Energy from each of your opponent's Pokemon."), Search: supporter('Your opponent reveals their hand, and you discard up to 2 Item cards you find there.'), Return: item('Put 1 of your Basic Pokemon and all attached cards into your hand.'), Escape: mon('[C] Escape: 40 damage. You may put this Pokemon into your hand. (Discard all cards attached to this Pokemon.)'),
  Shy: able("This Pokemon can't attack unless you have 3 or more [R] Pokemon in play."), Lure: supporter("Switch in 1 of your opponent's Benched [G] Pokemon to the Active Spot."), Refill: supporter('Draw cards until you have 2 cards in your hand. If none of your Pokemon have any Energy attached, draw cards until you have 4 cards in your hand instead.'), Rich: supporter('You can use this card only if you have any [G] Pokemon in play. Draw a card.'),
  Spite: mon(`[C] Spite: This attack does 20 damage to 1 of your opponent's Benched Pokemon for each damage counter on this Pokemon. ${PLAIN}`), Soft: mon(`[C] Soft: 10 damage. During your next turn, the Defending Pokemon takes 40 more damage from attacks (after applying Weakness and Resistance).`), Guard: able('Prevent all damage done to this Pokemon by attacks if that damage is 60 or less.'), Heavy: mon('[C] Heavy: 70 damage.'), Spin: mon('[C] Spin: 20x damage. Flip a coin for each Energy attached to this Pokemon. This attack does 20 damage for each heads.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), stock = (seat: number, names: string[], zone: string) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'); g.room.game.coin = () => true
  return { ...g, stock, play: (n: string, v = g.a) => g.put(v, n, 1.32, -0.72, true), up: () => { g.a.do({ do: 'retreat' }); while (g.q()) g.q()!.cards ? g.pick(g.q()!.cards![0].front.name) : g.answer(g.a) }, end: (v = g.a) => v.do({ do: 'turnto', by: 1 }) }
}

test('whoever comes from the Bench is known to have moved, for one turn', t => {
  const g = match(t, ['Rush'], ['Plain']); g.hit(); assert.equal(g.harm('Plain'), 20); const h = match(t, ['Plain', 'Rush'], ['Plain']); h.up(); assert.equal(h.slot('Rush'), 'active'); h.hit(); assert.equal(h.harm('Plain'), 90)
  const i = match(t, ['Late'], ['Plain']); i.hit(); assert.equal(i.harm('Plain'), 0); const j = match(t, ['Plain', 'Late'], ['Plain']); j.up(); j.hit(); assert.equal(j.harm('Plain'), 90); const k = match(t, ['Plain', 'Rush'], ['Plain']); k.up(); k.end(); k.end(k.b); k.hit(); assert.equal(k.harm('Plain'), 20)
})
test('an ability can wait for that', t => {
  const g = match(t, ['Plain', 'Leap'], ['Plain', 'Next']); g.a.do({ do: 'retreat' }); g.answer(g.a); assert.match(g.q()!.title, /Gift/); g.answer(g.a); g.pick('Next'); assert.equal(g.harm('Next'), 30)
})
test('attacks look back at what happened', t => {
  const g = match(t, ['Mend'], ['Plain'], {}, ['Salve']); g.card('Mend').counters.white = 5; g.play('Salve'); assert.equal(g.harm('Mend', 0), 20); g.hit(); assert.equal(g.harm('Plain'), 90); const h = match(t, ['Mend'], ['Plain'], {}, ['Salve']); h.hit(); assert.equal(h.harm('Plain'), 10)
  const i = match(t, ['Cue'], ['Plain'], {}, ['Draw']); i.play('Draw'); i.hit(); assert.equal(i.harm('Plain'), 70); const j = match(t, ['Grudge'], ['Plain']); j.end(); j.b.do({ do: 'allow' }); j.b.do({ do: 'attack' }); j.answer(j.b); assert.equal(j.data.turn.n, 5); j.hit(); assert.equal(j.harm('Plain'), 60)
})
test('Poison can be stronger, until it is gone', t => {
  const g = match(t, ['Venom'], ['Plain']); g.hit(); assert.equal(g.harm('Plain'), 40); g.b.do({ do: 'counter', ids: [g.card('Plain', 1).id], color: 'blue', by: -1 }); assert.equal(g.card('Plain', 1).worse, undefined)
})
test('some texts keep the opponent from playing cards', t => {
  const g = match(t, ['Lock'], ['Plain']); g.stock(1, ['Salve', 'Draw', 'Salve'], HAND); g.stock(1, ['Next', 'Next', 'Next'], g.room.game.rules.deck); g.hit(); g.play('Salve', g.b); assert.match(g.notices(g.b).at(-1)!, /Lock keeps you from playing Salve/); g.play('Draw', g.b); assert.equal(g.data.seats[1].piles.Discard.length, 1); g.b.do({ do: 'allow' }); g.play('Salve', g.b); assert.equal(g.data.seats[1].piles.Discard.length, 2)
  const h = match(t, ['Plain'], ['Seal', 'Next'], {}, ['Draw']); h.stock(0, ['Next'], h.room.game.rules.deck); h.play('Draw'); assert.match(h.said()!, /Seal keeps you from playing Draw/); assert.ok(h.a.hand().some(c => c.front.name === 'Draw')); const i = match(t, ['Plain'], ['Next', 'Seal'], {}, ['Draw']); i.stock(0, ['Next'], i.room.game.rules.deck); i.play('Draw'); assert.equal(i.data.seats[0].piles.Discard.length, 1)
})
test('the same can be done for one Pokémon after the other', t => {
  const g = match(t, ['Hail'], ['Plain', 'Next', 'Leafy']), coins = [true, false, true]; g.room.game.coin = () => coins.shift()!; g.hit(); assert.deepEqual([g.harm('Plain'), g.harm('Next'), g.harm('Leafy')], [30, 0, 30])
  const h = match(t, ['Plain', 'Next', 'Leafy'], ['Plain'], {}, ['Gift']); h.stock(0, ['Fire Energy', 'Water Energy', 'Fire Energy'], 'Discard'); h.play('Gift'); assert.deepEqual([h.q()!.least, h.q()!.most], [0, 2]); h.pick('Next', 'Leafy'); while (h.q()) h.pick(h.q()!.cards![0].front.name); assert.deepEqual(['Plain', 'Next', 'Leafy'].map(n => h.data.table.filter(c => c.on === h.card(n).id).length), [0, 1, 1])
  const i = match(t, ['Plain'], ['Plain', 'Next'], { b: ['Pair', 'Fire Energy'] }, ['Sweep']); i.play('Sweep'); assert.deepEqual(i.data.seats[1].piles.Discard.map(c => i.data.prints[c.print].name), ['Pair'])
})
test('cards from a hand that was shown can be chosen, and only those', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Search']); g.stock(1, ['Salve', 'Draw', 'Gift', 'Return'], HAND); g.play('Search'); assert.equal(g.q()!.cards!.length, 3); g.pick('Gift', 'Salve'); assert.equal(g.data.seats[1].piles.Discard.length, 2); assert.equal(g.b.hand().length, 2)
})
test('a Pokémon can go back to the hand, with its cards or without', t => {
  const g = match(t, ['Plain', 'Next'], ['Plain'], { a: ['Fire Energy'] }, ['Return']); g.play('Return'); g.pick('Plain'); assert.deepEqual(g.a.hand().map(c => c.front.name).sort(), ['Fire Energy', 'Plain']); assert.equal(g.slot('Next'), 'active')
  const h = match(t, ['Escape', 'Next'], ['Plain'], { a: ['Fire Energy'] }); h.hit(); h.answer(h.a); assert.deepEqual(h.a.hand().map(c => c.front.name), ['Escape']); assert.equal(h.data.seats[0].piles.Discard.length, 1); assert.equal(h.harm('Plain'), 40)
})
test('what is in play decides', t => {
  const g = match(t, ['Shy', 'Next'], ['Plain'], { a: ['Fire Energy'] }); g.a.do({ do: 'attack' }); assert.match(g.said()!, /can't attack/); const h = match(t, ['Shy', 'Next', 'Plain'], ['Plain'], { a: ['Fire Energy'] }); h.a.do({ do: 'attack' }); assert.ok(h.q())
  const i = match(t, ['Plain'], ['Plain', 'Next', 'Leafy'], {}, ['Lure']); i.play('Lure'); assert.equal(i.slot('Leafy', 1), 'active'); for (const [on, n] of [[[], 4], [['Fire Energy'], 2]] as const) { const j = match(t, ['Plain'], ['Plain'], { a: [...on] }, ['Refill']); j.stock(0, Array<string>(6).fill('Next'), j.room.game.rules.deck); j.play('Refill'); assert.equal(j.a.hand().length, n) }
  for (const [mine, n] of [['Leafy', 1], ['Next', 0]] as const) { const j = match(t, ['Plain', mine], ['Plain'], {}, ['Rich']); j.stock(0, ['Next', 'Next'], j.room.game.rules.deck); j.play('Rich'); assert.equal(j.a.hand().length, n) }
})
test('damage by what is on it, more in a later turn, or none if it is little', t => {
  const g = match(t, ['Spite'], ['Plain', 'Next']); g.card('Spite').counters.white = 3; g.hit(); assert.equal(g.harm('Next'), 60); const h = match(t, ['Soft'], ['Plain']); h.hit(); h.end(h.b); h.hit(); assert.equal(h.harm('Plain'), 60)
  const i = match(t, ['Plain'], ['Guard']); i.hit(); assert.equal(i.harm('Guard'), 0); const j = match(t, ['Heavy'], ['Guard']); j.hit(); assert.equal(j.harm('Guard'), 70); const k = match(t, ['Spin'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }); k.hit(); assert.equal(k.harm('Plain'), 60); const l = match(t, ['Spin'], ['Plain']); l.hit(); assert.equal(l.harm('Plain'), 0)
})
