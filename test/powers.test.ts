import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), able = (text: string, more = {}, label = 'Ability') => mon(`${label}: Gift. ${text} | [C] Tap: 50 damage.`, more)
const card = (Stage: string) => (Text: string) => ({ Stage: `Trainer - ${Stage}`, Text }), supporter = card('Supporter'), item = card('Item'), tool = card('Pokemon Tool'), FED = 'from your hand to this Pokemon', HIT = "Knocked Out by damage from an attack from your opponent's Pokemon", COST = '(You still need the necessary Energy to use each attack.)'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { HP: '40' }), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, Pair: { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' }, Charm: tool('Nothing here.'), Bell: tool('Nothing there.'),
  Bath: able(`Whenever you attach a [W] Energy card ${FED}, remove all Special Conditions from it.`), Hue: able(`Whenever you attach a [W], [L], or [F] basic Energy card ${FED}, this Pokemon's type (color) becomes the same as that type of Energy until the end of the turn.`), Hop: able(`Once during your turn, if this Pokemon is on your Bench, when you attach an Energy card ${FED}, you may switch it with your Active Pokemon.`),
  Thorn: able('Whenever your opponent attaches an Energy card from their hand to 1 of their Pokemon, put 2 damage counters on that Pokemon.'), Thistle: able("Whenever your opponent attaches an Energy card from their hand to 1 of their Pokemon, put 2 damage counters on that Pokemon. The effect of Gift doesn't stack."),
  Curse: able(`If this Pokemon is in the Active Spot and is ${HIT}, put 6 damage counters on the Attacking Pokemon.`, { HP: '40' }), Will: able(`If this Pokemon is ${HIT}, search your deck for a card and put it into your hand. Then, shuffle your deck.`, { HP: '40' }), Doom: able(`If this Pokemon is ${HIT}, flip a coin. If heads, the Attacking Pokemon is Knocked Out.`, { HP: '40' }),
  Twin: able("Once during your turn (before your attack), you may search your deck for another this Pokemon and switch it with this Pokemon. (Any cards attached to this Pokemon, damage counters, Special Conditions, and effects on it are now on the new Pokemon.) If you do, put this Pokemon on top of your deck. Shuffle your deck afterward. You can't use more than 1 Gift Poke-Power each turn.", {}, 'Poke-Power'),
  Seed: mon('Ability: Root. Once during your turn, you may draw 2 cards. | [C] Sting: 20 damage.'), 'Bloom LV.X': mon('[C][C] Petal: 90 damage. | Put this card onto your Active Seed. Bloom LV.X can use any attack, Poke-Power, or Poke-Body from its previous Level.', { Stage: 'Level-Up - Seed' }), Sprout: mon('[C] Lash: 70 damage.', { Stage: 'Stage 1 - Seed' }),
  Mimic: able(`This Pokemon can use the attacks of any of your Benched Pokemon. ${COST}`), Elder: able(`Each of your evolved Pokemon can use any attack from its previous Evolutions. ${COST}`), Ghost: able(`This Pokemon can use the attacks of any Basic Pokemon in your discard pile. ${COST}`),
  Shield: able('Whenever your opponent plays an Item or Supporter card from their hand, prevent all effects of that card done to this Pokemon.'), Gust: supporter("Switch in 1 of your opponent's Benched Pokemon to the Active Spot."), Sting: item("Put 3 damage counters on 1 of your opponent's Pokemon."),
  Rack: able('This Pokemon may have up to 2 Pokemon Tools attached to it. If it loses this Ability, discard Pokemon Tools from it until only 1 remains.'), Free: mon("Ability: Gift. If you have 2 or more Pokemon Tool cards in your discard pile, ignore all Energy in the attack cost of each of this Pokemon's attacks. | [W][W][C] Wave: 80 damage."),
  Infant: mon("If this Baby Pokemon is your Active Pokemon and your opponent tries to attack, your opponent flips a coin (before doing anything required in order to use that attack). If tails, your opponent's turn ends without an attack. | [C] Tap: 50 damage.", { Stage: 'Baby', HP: '60' }), Doll: { Stage: 'Trainer', HP: '40', Text: "Play Doll as if it were a Basic Pokemon. While in play, Doll counts as a Pokemon (instead of a Trainer card). Doll has no attacks of its own, can't retreat, and can't be affected by any Special Conditions. If Doll is Knocked Out, it doesn't count as a Knocked Out Pokemon. (Discard it anyway.) At any time during your turn before your attack, you may discard Doll from play." },
  Boom: able("You must Knock Out this Pokemon in order to use this Ability. Once during your turn, you may put 5 damage counters on 1 of your opponent's Pokemon."), Damp: able("Pokemon in play (both yours and your opponent's) lose any Ability that requires the Pokemon using it to Knock Out itself."), Draw: able('Once during your turn, you may draw a card.'),
  Forge: able("As often as you like during your turn, you may attach a Basic [R] Energy card from your discard pile to 1 of your [R] Pokemon. If you attached Energy to a Pokemon in this way, put 2 damage counters on that Pokemon. You can't use this Ability on a Pokemon that would be Knocked Out."), Swift: mon('Ability: Gift. This Pokemon may attack twice a turn. (If the first attack Knocks Out your opponent\'s Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.) | [C] Tap: 50 damage. | [C] Kick: 30 damage.'),
  Wall: able("Prevent all damage done to this Pokemon by attacks from your opponent's Pokemon that have Special Energy attached."), Chain: able("Once during your turn, you may switch 1 of your Benched [R] Pokemon, except any this Pokemon, with your Active Pokemon. If you do, the new Active Pokemon is now Poisoned."), Away: able("Once during your turn, if this Pokemon is on your Bench, you may switch out your opponent's Active Pokemon to the Bench. (Your opponent chooses the new Active Pokemon.) If you do, discard this Pokemon and all attached cards."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { deck } = g.room.game.rules, stock = (seat: number, names: string[], zone = deck) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'), pile = (seat: number, zone: string) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name); g.room.game.coin = () => true
  return { ...g, deck, stock, pile, play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), fix: (n: string, to: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === n)!.id], to: g.card(to).id }) }, use: (n: string, seat = 0) => g.a.do({ do: 'ability', id: g.card(n, seat).id }), labels: () => { g.a.do({ do: 'attack' }); return g.q()?.choices.map(c => c.label) } }
}

test('something can happen when Energy is attached', t => {
  const g = match(t, ['Bath', 'Hop', 'Hue'], ['Plain'], {}, ['Fire Energy', 'Water Energy', 'Water Energy', 'Fire Energy', 'Water Energy']); g.card('Bath').turn = 3; g.fix('Fire Energy', 'Bath'); assert.equal(g.card('Bath').turn, 3, 'the wrong type'); g.fix('Water Energy', 'Bath'); assert.equal(g.card('Bath').turn, 0)
  g.fix('Water Energy', 'Hue'); assert.equal(g.data.marks!.length, 1); assert.match(g.lines(g.a).join(), /Hue is Water now/); g.fix('Fire Energy', 'Hop'); assert.ok(g.q()); g.answer(g.a); assert.equal(g.slot('Hop'), 'active')
  g.a.do({ do: 'retreat' }); while (g.q()) g.q()!.cards ? g.pick(g.q()!.cards![0].front.name) : g.answer(g.a); g.fix('Water Energy', 'Hop'); assert.ok(!g.q(), 'once in a turn')
})
test('it can also hurt whoever attaches it', t => {
  for (const [bobs, n] of [[['Thorn'], 20], [['Thorn', 'Thorn'], 40], [['Thistle', 'Thistle'], 20], [['Plain'], 0]] as const) { const g = match(t, ['Plain', 'Next'], [...bobs], {}, ['Fire Energy', 'Fire Energy']); g.fix('Fire Energy', 'Next'); assert.deepEqual([g.harm('Next', 0), g.harm('Plain', 0)], [n, 0]); g.fix('Fire Energy', 'Next'); assert.equal(g.harm('Next', 0), n * 2, 'for each card') }
})
test('a Pokémon that is Knocked Out can still do something', t => {
  const g = match(t, ['Plain', 'Next'], ['Curse', 'Next']); g.hit(); assert.equal(g.harm('Plain', 0), 60); while (g.q(g.b)) g.answer(g.b); assert.ok(!g.card('Curse', 1)); assert.equal(g.data.turn.n, 4)
  const h = match(t, ['Plain', 'Next'], ['Will', 'Next']); h.stock(1, ['Seed', 'Weak']); h.hit(); const q = h.q(h.b)!; assert.ok(q.cards, 'Bob is asked'); assert.equal(h.data.turn.n, 3, 'before the next turn'); assert.ok(!h.q()); h.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.front.name === 'Seed')!.id] }); assert.ok(h.pile(1, HAND).includes('Seed')); while (h.q(h.b)) h.answer(h.b); assert.equal(h.data.turn.n, 4)
  const i = match(t, ['Plain', 'Next'], ['Doom', 'Next']); i.hit(); for (let n = 0; n < 6; n++) for (const v of [i.a, i.b]) if (i.q(v)) i.answer(v); assert.ok(!i.card('Plain')); assert.ok(!i.card('Doom', 1))
  const j = match(t, ['Plain'], ['Next', 'Curse']); j.hit(); assert.equal(j.harm('Plain', 0), 0)
})
test('another one from the deck can take its place, with all that is on it', t => {
  const g = match(t, ['Twin', 'Twin'], ['Plain'], { a: ['Fire Energy'] }); g.stock(0, ['Twin', 'Next']); const c = g.card('Twin'); c.counters.white = 4; const print = c.print; g.use('Twin'); g.answer(g.a); assert.deepEqual(g.q()!.cards!.filter(k => k.ok).map(k => k.front.name), ['Twin']); g.pick('Twin')
  assert.equal(c.counters.white, 4); assert.notEqual(c.print, print); assert.equal(g.data.seats[0].piles[g.deck].filter(k => k.print === print).length, 1); assert.deepEqual(g.pile(0, g.deck).sort(), ['Next', 'Twin']); g.a.do({ do: 'ability', id: g.data.table.filter(k => k.holder === 0 && !k.on)[1].id }); assert.match(g.notices(g.a).at(-1)!, /has been used this turn/)
})
test('attacks and abilities of an earlier stage, or of others', t => {
  const g = match(t, ['Seed', 'Next'], ['Plain'], { a: ['Fire Energy'] }, ['Bloom LV.X']); delete g.card('Seed').since; g.a.do({ do: 'evolve', id: g.a.hand()[0].id, on: g.card('Seed').id }); g.stock(0, ['Next', 'Next', 'Next']); g.use('Bloom LV.X'); g.answer(g.a); assert.equal(g.a.hand().length, 2); assert.deepEqual(g.labels(), ['Sting [C] 20', 'No attack']); g.answer(g.a); assert.equal(g.harm('Plain'), 20)
  const h = match(t, ['Seed', 'Elder'], ['Plain'], { a: ['Fire Energy'] }, ['Sprout']); delete h.card('Seed').since; h.a.do({ do: 'evolve', id: h.a.hand()[0].id, on: h.card('Seed').id }); assert.deepEqual(h.labels(), ['Lash [C] 70', 'Sting [C] 20', 'No attack'])
  const i = match(t, ['Mimic', 'Sprout', 'Next'], ['Seed'], { a: ['Fire Energy'] }); assert.deepEqual(i.labels(), ['Tap [C] 50', 'Lash [C] 70', 'No attack']); const j = match(t, ['Ghost'], ['Plain'], { a: ['Fire Energy'] }); j.stock(0, ['Seed', 'Sprout'], 'Discard'); assert.deepEqual(j.labels(), ['Tap [C] 50', 'Sting [C] 20', 'No attack'])
})
test('Items and Supporters can be kept off a Pokémon', t => {
  const g = match(t, ['Plain'], ['Next', 'Shield', 'Weak'], {}, ['Gust', 'Sting']); g.play('Gust'); assert.equal(g.slot('Weak', 1), 'active', 'the only one it can choose'); g.play('Sting'); g.pick('Shield'); assert.equal(g.harm('Shield'), 0); assert.match(g.lines(g.a).join(), /Shield is not affected/)
  const h = match(t, ['Plain'], ['Shield', 'Weak'], {}, ['Gust']); h.play('Gust'); assert.equal(h.slot('Shield', 1), 'active'); assert.match(h.lines(h.a).join(), /not affected/)
})
test('more than one Tool, and attacks that cost nothing', t => {
  const g = match(t, ['Rack', 'Plain'], ['Next'], {}, ['Charm', 'Bell', 'Charm', 'Bell']), tie = (n: string, to: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === n)!.id], to: g.card(to).id }), left = () => g.a.hand().length
  tie('Charm', 'Rack'); tie('Bell', 'Rack'); assert.equal(left(), 2); tie('Charm', 'Rack'); assert.equal(left(), 2); assert.match(g.notices(g.a).at(-1)!, /has 2 cards like that already/); tie('Charm', 'Plain'); tie('Bell', 'Plain'); assert.equal(left(), 1)
  const h = match(t, ['Free'], ['Plain']); h.stock(0, ['Charm'], 'Discard'); h.a.do({ do: 'attack' }); assert.equal(h.harm('Plain'), 0); h.stock(0, ['Bell'], 'Discard'); h.a.do({ do: 'attack' }); if (h.q()) h.answer(h.a); assert.equal(h.harm('Plain'), 80)
})
test('some need heads to be attacked, and a doll gives no Prize card', t => {
  for (const heads of [true, false]) { const g = match(t, ['Plain'], ['Infant', 'Next']); g.room.game.coin = () => heads; g.hit(); assert.equal(g.harm('Infant'), heads ? 50 : 0); assert.equal(g.data.turn.n, 4) }
  const g = match(t, ['Plain'], ['Doll', 'Next']); g.stock(0, ['Next', 'Next'], 'Prizes'); g.hit(); while (g.q(g.b)) g.answer(g.b); assert.ok(!g.card('Doll', 1)); assert.equal(g.pile(0, 'Prizes').length, 2)
})
test('abilities that beat their own Pokémon can be taken away alone', t => {
  const g = match(t, ['Boom', 'Draw'], ['Plain', 'Damp']); g.use('Boom'); assert.match(g.notices(g.a).at(-1)!, /can't use Gift, because of Damp/); g.stock(0, ['Next']); g.use('Draw'); g.answer(g.a); assert.equal(g.a.hand().length, 1); const h = match(t, ['Boom', 'Draw'], ['Plain']); h.use('Boom'); assert.ok(h.q())
})
test('nobody attaches Energy to a Pokémon that would not live through it', t => {
  const g = match(t, ['Forge', 'Next', 'Weak'], ['Plain']); g.stock(0, ['Fire Energy', 'Fire Energy'], 'Discard'); g.card('Weak').counters.white = 2; g.use('Forge'); g.answer(g.a); g.pick('Fire Energy'); assert.deepEqual(g.q()!.cards!.map(c => c.front.name).sort(), ['Forge', 'Next']); g.pick('Next'); assert.equal(g.harm('Next', 0), 20)
})
test('two different attacks in a turn, and small ones', t => {
  const g = match(t, ['Swift'], ['Plain'], { a: ['Fire Energy'] }); g.a.do({ do: 'attack' }); g.answer(g.a); assert.equal(g.data.turn.n, 3); assert.deepEqual(g.labels(), ['Tap [C] 50', 'Kick [C] 30', 'No attack']); g.answer(g.a, 1); assert.equal(g.harm('Plain'), 80); assert.equal(g.data.turn.n, 4)
  for (const [e, n] of [['Pair', 0], ['Fire Energy', 50]] as const) { const h = match(t, ['Plain'], ['Wall'], { a: [e] }); h.hit(); assert.equal(h.harm('Wall'), n) }
  const i = match(t, ['Plain', 'Chain', 'Next'], ['Plain']); i.use('Chain'); i.answer(i.a); while (i.q()) i.pick(i.q()!.cards![0].front.name); assert.equal(i.slot('Next'), 'active'); assert.equal(i.card('Next').counters.blue, 1)
  const j = match(t, ['Plain', 'Away'], ['Plain', 'Next'], {}, []); j.use('Away'); while (j.q()) j.answer(j.a); while (j.q(j.b)) j.answer(j.b); assert.equal(j.slot('Next', 1), 'active'); assert.ok(!j.card('Away')); assert.ok(j.pile(0, 'Discard').includes('Away'))
})
