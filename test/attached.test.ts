import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text }), energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const AS = 'As long as this card is attached to a Pokemon, it provides', HERE = 'the Pokemon this card is attached to', ANY = 'every type of Energy but provides only', JOIN = 'When you attach this card from your hand to', HIT = "Knocked Out by damage from an attack from your opponent's Pokemon", COST = '(You still need the necessary Energy to use this attack.)'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '40' }), Wet: mon(undefined, { Type: 'Water' }), Grown: mon('[W][W] Splash: 70 damage.', { Stage: 'Stage 1 - Plain' }), Young: mon('[W][W] Splash: 70 damage.'), Typed: mon('[W][C] Drip: 30 damage.'), Pebble: mon('[C] Tick: 10 damage.'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Bloom: energy(`${AS} [C] Energy. If this card is attached to an Evolution Pokemon, it provides ${ANY} 2 Energy at a time.`), Lamp: energy(`${AS} ${ANY} 1 Energy at a time. If ${HERE} has any other Special Energy attached, this card provides [C] Energy instead.`),
  Late: energy(`${AS} [C] Energy. If you have more Prize cards remaining than your opponent, and if this card is attached to a Pokemon that doesn't have a Rule Box (Pokemon ex, Pokemon V, etc. have Rule Boxes), this card provides ${ANY} 2 Energy at a time.`),
  Damp: energy("This card can only be attached to [W] Pokemon. This card provides [W] Energy only while this card is attached to a [W] Pokemon. (If this card is attached to anything other than a [W] Pokemon, discard this card.)"),
  Cost: energy(`${AS} [C] Energy. ${JOIN} 1 of your Pokemon, put 1 damage counter on that Pokemon.`), Gift: energy(`${AS} [R] Energy. ${JOIN} a [R] Pokemon, draw 2 cards.`), Slide: energy(`${AS} [C] Energy. ${JOIN} your Active Pokemon, switch that Pokemon with 1 of your Benched Pokemon.`), Clean: energy(`${AS} [R] Energy. The [R] Pokemon this card is attached to recovers from all Special Conditions and can't be affected by any Special Conditions.`),
  Heir: tool(`If ${HERE} is ${HIT}, draw cards until you have 3 cards in your hand.`), Saver: tool(`If ${HERE} is ${HIT}, move up to 2 basic Energy cards from that Pokemon to 1 of your Benched Pokemon.`), Spite: tool(`If ${HERE} is ${HIT}, put 4 damage counters on the Attacking Pokemon.`),
  Berry: tool(`If ${HERE} is damaged by an attack from your opponent's [R] Pokemon, it takes 60 less damage (after applying Weakness and Resistance), and discard this card.`), Sash: tool(`If ${HERE} has full HP and would be ${HIT}, it is not Knocked Out, and its remaining HP becomes 10. Then, discard this card.`),
  Disk: tool(`The Pokemon this card is attached to can use the attack on this card. ${COST} If this card is attached to 1 of your Pokemon, discard it at the end of your turn. | [C] Beam: 90 damage.`), Shell: tool("If this card is attached to 1 of your Pokemon, discard it at the end of your opponent's turn. The Pokemon this card is attached to takes 30 less damage from your opponent's attacks (after applying Weakness and Resistance)."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { rules } = g.room.game; g.room.game.coin = () => true
  const stock = (seat: number, names: string[], zone = rules.deck) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), pile = (seat: number, zone: string) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const tie = (n: string, to: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === n)!.id], to: g.card(to).id }), gone = (n: string, seat = 0) => pile(seat, rules.discard!).includes(n)
  return { ...g, stock, pile, tie, gone, fix: (n: string, to: string) => { g.a.do({ do: 'allow' }); tie(n, to) }, labels: () => { g.a.do({ do: 'attack' }); return g.q()?.choices.map(c => c.label) }, end: () => { while (g.q(g.b)) g.answer(g.b) } }
}

test('what an Energy provides depends on what it is on', t => {
  for (const [host, on, can] of [['Young', ['Bloom'], false], ['Grown', ['Bloom'], true], ['Typed', ['Lamp', 'Fire Energy'], true], ['Typed', ['Lamp', 'Lamp'], false], ['Typed', ['Lamp', 'Bloom'], false]] as const) {
    const g = match(t, [host], ['Next'], { a: [...on] })
    assert.equal(!!g.labels(), can, `${on.join(' and ')} on ${host}`)
  }
})
test('some provide more to whoever is behind', t => {
  const g = match(t, ['Young'], ['Next'], { a: ['Late'] }); g.stock(0, Array(3).fill('Weak'), 'Prizes'); g.stock(1, Array(3).fill('Weak'), 'Prizes'); g.a.do({ do: 'attack' }); assert.equal(g.harm('Next'), 0); g.data.seats[1].piles.Prizes.pop(); g.hit(); assert.equal(g.harm('Next'), 70)
})
test('Energy only goes on who it is for, and leaves anybody else', t => {
  const g = match(t, ['Plain', 'Wet'], ['Next'], {}, ['Damp', 'Damp']); g.tie('Damp', 'Plain'); assert.match(g.said()!, /Damp can't be attached to Plain/); assert.equal(g.a.hand().length, 2)
  g.tie('Damp', 'Wet'); assert.equal(g.card('Damp').on, g.card('Wet').id); g.a.do({ do: 'attach', ids: [g.card('Damp').id], to: g.card('Plain').id }); assert.ok(!g.card('Damp')); assert.ok(g.gone('Damp')); assert.match(g.lines(g.a).join(), /Damp can't be on Plain/)
})
test('something can happen when a card is attached from the hand', t => {
  const g = match(t, ['Plain', 'Wet', 'Next'], ['Next'], {}, ['Cost', 'Gift', 'Gift', 'Slide', 'Slide']); g.stock(0, Array(6).fill('Weak')); g.fix('Cost', 'Wet'); assert.equal(g.harm('Wet', 0), 10); g.fix('Gift', 'Wet'); assert.equal(g.a.hand().length, 3, 'the wrong type'); g.fix('Gift', 'Plain'); assert.equal(g.a.hand().length, 4)
  g.fix('Slide', 'Wet'); assert.ok(!g.q(), 'not Active'); g.fix('Slide', 'Plain'); g.pick('Next'); assert.equal(g.slot('Next'), 'active'); assert.equal(g.slot('Plain'), 'bench')
  const h = match(t, ['Plain'], ['Next'], {}, ['Clean']); h.card('Plain').turn = 3; h.tie('Clean', 'Plain'); assert.equal(h.card('Plain').turn, 0)
})
test('something can happen when the Pokémon it is on is Knocked Out', t => {
  const g = match(t, ['Plain', 'Next'], ['Weak', 'Next'], { b: ['Heir'] }); g.stock(1, Array(6).fill('Plain')); g.hit(); assert.equal(g.pile(1, HAND).length, 3); g.end(); assert.ok(!g.card('Weak', 1))
  const h = match(t, ['Plain', 'Next'], ['Weak', 'Next'], { b: ['Saver', 'Fire Energy', 'Water Energy'] }); h.hit(); const q = h.q(h.b)!; assert.equal(q.cards!.length, 2); h.b.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.map(c => c.id) }); h.end(); const to = h.card('Next', 1).id; assert.deepEqual([h.card('Fire Energy', 1).on, h.card('Water Energy', 1).on], [to, to])
  const i = match(t, ['Plain', 'Next'], ['Weak', 'Next'], { b: ['Spite'] }); i.hit(); assert.equal(i.harm('Plain', 0), 40); const j = match(t, ['Plain', 'Next'], ['Next', 'Weak'], { b: ['Spite'] }); j.hit(); assert.equal(j.harm('Plain', 0), 0, 'it is still there')
})
test('some are discarded once they have helped', t => {
  const g = match(t, ['Plain'], ['Next'], { a: ['Fire Energy'], b: ['Berry'] }); g.hit(); assert.equal(g.harm('Next'), 0); assert.ok(g.gone('Berry', 1)); const h = match(t, ['Wet'], ['Next'], { b: ['Berry'] }); h.hit(); assert.equal(h.harm('Next'), 50); assert.ok(h.card('Berry', 1), 'the wrong type')
  const i = match(t, ['Plain'], ['Weak', 'Next'], { b: ['Sash'] }); i.hit(); assert.equal(i.harm('Weak'), 30); assert.ok(i.gone('Sash', 1)); const j = match(t, ['Pebble'], ['Weak', 'Next'], { b: ['Sash'] }); j.hit(); assert.equal(j.harm('Weak'), 10); assert.ok(j.card('Sash', 1), 'not needed yet')
})
test('attacks on a card, and cards that only stay for a turn', t => {
  const g = match(t, ['Plain'], ['Next'], { a: ['Fire Energy', 'Disk'], b: ['Shell'] }); assert.deepEqual(g.labels(), ['Tap [C] 50', 'Beam [C] 90', 'No attack']); g.a.do({ do: 'answer', step: g.q()!.step, port: 'attack', value: 1 }); assert.equal(g.harm('Next'), 60); assert.equal(g.data.turn.n, 4); assert.ok(g.gone('Disk')); assert.ok(g.gone('Shell', 1), "Ann is Bob's opponent")
})
