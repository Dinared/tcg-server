import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }, off = "This power can't be used if"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Brute: mon('[C] Smash: 200 damage.'), Hard: mon('[C] Bash: 50 damage. | [C] Tap: 10 damage.'), Damp: mon(undefined, { Type: 'Water', Weakness: 'Fire x2' }), Dry: mon(undefined, { Type: 'Water' }),
  Bolt: mon(`Pokemon Power: Pull. As often as you like during your turn (before your attack), you may take 1 Energy card attached to 1 of your Bolts, Coils, or Dark Coils and attach it to a different 1 of your Bolts, Coils, or Dark Coils. ${off} Bolt is Asleep, Confused, or Paralyzed.`), Coil: mon(),
  Runner: mon('Pokemon Power: Panic. Whenever Runner attacks, flip 2 coins. If both of them are tails, that attack does nothing. Instead, shuffle Runner and all cards attached to it into your deck. (This power works even if Runner is Confused.) | [C] Splash: 50 damage.'),
  Seer: mon(`Pokemon Power: Glimpse. Once during your turn (before your attack), you may look at one of the following: the top card of either player's deck, a random card from your opponent's hand, or one of either player's Prizes. ${off} Seer is Asleep, Confused, or Paralyzed.`),
  Mixer: mon(`Poke-Power: Mix. Once during your turn (before your attack), if Mixer is your Active Pokemon, you may flip a coin. If heads, choose 2 of your opponent's Pokemon that have Energy cards attached to them. Choose 1 of the Energy cards attached to each of those Pokemon and switch them between the Pokemon. ${off} Mixer is affected by a Special Condition.`),
  Scales: mon("Poke-Body: Shimmer. If an Active Pokemon has Weakness to any of the types of Energy attached to Scales, Scales's attacks do 40 more damage to that Pokemon (before applying Weakness and Resistance). Shimmer Poke-Body can't be used if Scales has any Special Energy cards attached to it. | [C] Claw: 10 damage.", { Type: 'Colorless' }),
  Glare: mon('Pokemon Power: Glower. Once during your turn (before your attack), choose 1 of your opponent\'s Benched Pokemon that has a Pokemon Power. That power stops working until the end of this turn. This effect ends if that Pokemon leaves the Bench. | [C] Spray: This attack does 20 damage to each of your opponent\'s Benched Pokemon. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'),
  Thorn: mon("Pokemon Power: Hide. Prevent all damage done to Thorn by attacks."),
  Desperate: mon(`Pokemon Power: Last Stand. If Desperate's remaining HP are 20 or less, you may make its Horn attack's base damage 80 instead of 30. ${off} Desperate is Asleep, Confused, or Paralyzed. | [C] Horn: 30 damage.`),
  Mind: mon("Poke-Power: Blank. Once during your opponent's turn, if Mind is damaged by an opponent's attack (even if Mind is Knocked Out), you may use this power. The Attacking Pokemon can't use that attack during your opponent's next turn."),
  Lava: mon("Pokemon Power: Pool. If Lava is your Active Pokemon and moves to the Bench, remove 1 [R] Energy card attached to Lava, if any, and attach it to the new Active Pokemon. (You can't choose an Energy card that you used to pay the Retreat Cost.) | [C] Tap: 10 damage.", { RetreatCost: '1' }),
  Burst: mon(`Poke-Power: Boom. Once during your turn (before your attack), you may discard Burst and all the cards attached to it (this counts as Knocking Out Burst). If you do, search your discard pile for 5 Energy cards and attach them to any of your Pokemon (excluding Pokemon-ex) in any way you like. ${off} Burst is affected by a Special Condition.`),
  Digger: mon('Poke-Power: Rebuild. Once during your turn (before your attack), if you have a basic Energy card in your hand, you may search your deck for a Shellet or Finnet card, show it to your opponent, and put it into your hand. Then put a basic Energy card from your hand into your deck. Shuffle your deck afterward.'), Shellet: mon(), Finnet: mon(),
  Aroma: mon("Poke-Body: Scent. As long as Aroma has any React Energy cards attached to it, remove 1 damage counter from each of your Pokemon (excluding Pokemon-ex) that has any React Energy cards attached to it between turns. You can't use more than 1 Scent Poke-Body each turn."),
  Eel: mon('Poke-Body: Charge. Each React Energy card attached to all of your Clam and Eel provides 2 Energy of every type but has no effect other than providing Energy. | [W][F] Surge: 60 damage.'), Clam: mon('[W][F] Snap: 60 damage.'), Stranger: mon('[W][F] Snap: 60 damage.'),
  'Fire Energy': energy, 'Water Energy': energy, 'React Energy': { Stage: 'Special Energy', Text: 'React Energy provides [C] Energy.' },
}
const start = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = { a: ['Fire Energy'], b: ['Fire Energy'] }, coins = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]; return g
}
type G = ReturnType<typeof duel>
const add = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
const say = (g: G, port: string, value?: number, v = g.a) => v.do({ do: 'answer', step: g.q(v)!.step, port, ...(value === undefined ? {} : { value }) })
const power = (g: G, n: string) => { g.a.do({ do: 'ability', id: g.card(n)!.id }); const c = g.q()?.choices.find(c => c.port === 'power'); if (c) say(g, c.port, c.value) }
const on = (g: G, n: string, seat = 0) => g.data.table.filter(c => c.on === g.card(n, seat)?.id).map(c => g.data.prints[c.print].name)
const deck = (g: G, seat = 0) => (g.data.seats[seat].piles.Deck ?? []).map(c => g.data.prints[c.print].name)

test('Energy goes between those with one of the names, and to no other', t => {
  const g = start(t, ['Bolt', 'Coil', 'Plain'], ['Plain']); power(g, 'Bolt'); if (g.q()?.cards) { assert.ok(!g.q()!.cards!.some(c => c.ok && c.front.name === 'Plain')); g.pick(g.q()!.cards!.find(c => c.ok)!.front.name) }
  assert.deepEqual([on(g, 'Bolt'), on(g, 'Coil'), on(g, 'Plain')], [[], ['Fire Energy'], []])
  const ill = start(t, ['Bolt', 'Coil'], ['Plain']); ill.card('Bolt')!.turn = 3; power(ill, 'Bolt'); assert.deepEqual(on(ill, 'Bolt'), ['Fire Energy'], 'not while Asleep')
})

test('two tails put the attacker into the deck instead of attacking, one heads is enough', t => {
  const g = start(t, ['Runner', 'Plain'], ['Other'], undefined, [false, false]); g.hit()
  assert.equal(g.card('Runner'), undefined); assert.deepEqual(deck(g).sort(), ['Fire Energy', 'Runner']); assert.equal(g.harm('Other'), 0)
  const lucky = start(t, ['Runner', 'Plain'], ['Other'], undefined, [false, true]); lucky.hit(); assert.ok(lucky.card('Runner')); assert.equal(lucky.harm('Other'), 50)
})

test('one of five places is looked at, and only by the one who asked', t => {
  const g = start(t, ['Seer'], ['Plain'], { b: [] }); add(g, 1, 'Deck', ['Hard']); add(g, 1, 'hand', ['Brute']); power(g, 'Seer')
  assert.equal(g.q()!.choices.length, 5); const at = g.q()!.choices.findIndex(c => /hand/.test(c.label)); say(g, g.q()!.choices[at].port, g.q()!.choices[at].value)
  const { step, cards } = g.q()!; assert.deepEqual(cards!.map(c => c.front.name), ['Brute']); assert.ok(!g.q(g.b)); assert.ok(!g.lines(g.b).concat(g.lines(g.a)).some(l => /Brute/.test(l)), 'the log does not name it')
  g.a.do({ do: 'answer', step, port: 'pick', ids: [] }); assert.ok(!g.q()); assert.equal(g.b.hand().length, 1, 'it stays in the hand')
})

test('two Pokemon of the opponent each give the other an Energy card', t => {
  const g = start(t, ['Mixer'], ['Plain', 'Other'], { b: ['Fire Energy', 'Water Energy'] }), water = g.data.table.find(c => c.holder === 1 && c.on && g.data.prints[c.print].name === 'Water Energy')!
  water.on = g.card('Other', 1)!.id; power(g, 'Mixer'); assert.equal(g.q()!.cards!.length, 2); g.pick('Fire Energy'); if (g.q()) g.pick('Water Energy')
  assert.deepEqual([on(g, 'Plain', 1), on(g, 'Other', 1)], [['Water Energy'], ['Fire Energy']])
  const one = start(t, ['Mixer'], ['Plain', 'Other'], { b: ['Fire Energy'] }); power(one, 'Mixer'); assert.equal(one.q(), undefined); assert.deepEqual(on(one, 'Plain', 1), ['Fire Energy'], 'one with Energy is not enough')
  const tails = start(t, ['Mixer'], ['Plain', 'Other'], { b: ['Fire Energy', 'Water Energy'] }, [false]); tails.data.table.find(c => c.holder === 1 && c.on)!.on = tails.card('Other', 1)!.id; power(tails, 'Mixer'); assert.equal(tails.q(), undefined)
})

test('more damage to those that are weak to its Energy, once, and not with Special Energy', t => {
  const g = start(t, ['Scales'], ['Damp']); g.hit(); assert.equal(g.harm('Damp'), 50, 'it is Colorless itself, so Weakness does not count')
  const other = start(t, ['Scales'], ['Damp'], { a: ['Water Energy'] }); other.hit(); assert.equal(other.harm('Damp'), 10)
  const none = start(t, ['Scales'], ['Dry']); none.hit(); assert.equal(none.harm('Dry'), 10)
  const special = start(t, ['Scales'], ['Damp'], { a: ['Fire Energy', 'React Energy'] }); special.hit(); assert.equal(special.harm('Damp'), 10)
})

test('one power on the Bench stops for this turn', t => {
  const g = start(t, ['Glare', 'Plain'], ['Plain', 'Thorn', 'Other']); power(g, 'Glare'); if (g.q()) say(g, g.q()!.choices[0].port, g.q()!.choices[0].value); g.hit(); assert.equal(g.harm('Thorn'), 20); assert.equal(g.harm('Other'), 20)
  const not = start(t, ['Glare', 'Plain'], ['Plain', 'Thorn', 'Other']); not.hit(); assert.equal(not.harm('Thorn'), 0, 'without it the power still works'); assert.equal(not.harm('Other'), 20)
})

test('a stronger attack by choice, while few HP are left', t => {
  const g = start(t, ['Desperate'], ['Plain']); g.card('Desperate')!.counters.white = 8; g.hit(); assert.equal(g.harm('Plain'), 30, 'only if it was chosen')
  const yes = start(t, ['Desperate'], ['Plain']); yes.card('Desperate')!.counters.white = 8; power(yes, 'Desperate'); yes.hit(); assert.equal(yes.harm('Plain'), 80)
  const well = start(t, ['Desperate'], ['Plain']); well.card('Desperate')!.counters.white = 7; power(well, 'Desperate'); well.hit(); assert.equal(well.harm('Plain'), 30, '30 HP are too many')
})

test('the attack that hurt it cannot be used in the next turn, others can', t => {
  const g = start(t, ['Hard'], ['Mind', 'Plain']); g.a.do({ do: 'attack' }); const c = g.q()!.choices.find(c => /Bash/.test(c.label))!; say(g, c.port, c.value)
  assert.equal(g.harm('Mind'), 50); assert.ok(!g.q(), 'the one who was hurt is asked'); say(g, g.q(g.b)!.choices[0].port, g.q(g.b)!.choices[0].value, g.b)
  assert.equal(g.data.turn.seat, 1); g.b.do({ do: 'turnto', by: 1 }); g.lines(g.a); g.a.do({ do: 'attack' }); assert.ok(!g.q()?.choices.some(c => /Bash/.test(c.label) && c.port === 'attack'), 'not that one');  assert.equal(g.harm('Mind') + (g.q() ? 10 : 0), 60, 'but the other')
})

test('Energy goes along to the new Active Pokemon', t => {
  const g = start(t, ['Lava', 'Plain'], ['Other'], { a: ['Water Energy', 'Fire Energy'] }); g.away(); for (let i = 0; i < 4 && g.q(); i++) { const q = g.q()!; if (q.cards) g.pick(q.cards.find(c => c.ok && c.front.name !== 'Fire Energy')?.front.name ?? 'Fire Energy'); else say(g, q.choices[0].port, q.choices[0].value) }
  assert.ok(on(g, 'Plain').includes('Fire Energy')); assert.deepEqual(on(g, 'Lava').includes('Fire Energy'), false)
})

test('it Knocks itself Out and all Energy that is there comes back, up to five', t => {
  const g = start(t, ['Plain', 'Burst'], ['Other'], {}); add(g, 0, 'Discard', ['Fire Energy', 'Water Energy']); power(g, 'Burst'); for (let i = 0; i < 6 && g.q(); i++) { const q = g.q()!; if (q.cards) g.pick(...q.cards.filter(c => c.ok).map(c => c.front.name)); else say(g, q.choices[0].port, q.choices[0].value) }
  assert.equal(g.card('Burst'), undefined); assert.deepEqual(on(g, 'Plain').sort(), ['Fire Energy', 'Water Energy'])
})

test('Energy goes into the deck only for a card that was found', t => {
  for (const [there, left] of [['Finnet', ['Finnet']], ['Plain', ['Fire Energy']]] as const) {
    const g = start(t, ['Digger'], ['Other'], {}, [true], ['Fire Energy']); add(g, 0, 'Deck', [there]); power(g, 'Digger')
    for (let i = 0; i < 4 && g.q(); i++) { const q = g.q()!; if (q.cards) g.pick(...q.cards.filter(c => c.ok).slice(0, 1).map(c => c.front.name)); else say(g, q.choices[0].port, q.choices[0].value) }
    assert.deepEqual(g.a.hand().map(c => c.front.name), left)
  }
})

test('Energy with this name counts twice for two of theirs, and as any type', t => {
  for (const [who, dealt] of [['Eel', 60], ['Clam', 60], ['Stranger', 0]] as const) { const g = start(t, [who, 'Eel'], ['Other'], { a: ['React Energy'] }); g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a); assert.equal(g.harm('Other'), dealt, who) }
})

test('between turns those with that Energy lose a damage counter', t => {
  const g = start(t, ['Aroma', 'Plain'], ['Other'], { a: ['React Energy'] }); for (const n of ['Aroma', 'Plain']) g.card(n)!.counters.white = 3
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.harm('Aroma', 0), 20); assert.equal(g.harm('Plain', 0), 30, 'without the Energy')
})
