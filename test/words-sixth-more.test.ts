import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Water', Text, ...more })
const DAZED = (n: string) => `This power can't be used if ${n} is Asleep, Confused, or Paralyzed.`
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Spare: mon(), Other: mon(), Small: mon('[C] Tap: 20 damage.', { HP: '20' }), Weak: mon('[C] Tap: 20 damage.', { Weakness: 'Water x2' }), Vee: mon('[C] Tap: 20 damage.', { Stage: 'Basic (V)', HP: '200' }),
  Helper: mon('Ability: Bustle. Once during your turn (before your attack), if this Pokemon is in your hand, you may reveal it. If you do, heal 10 damage and remove a Special Condition from your Active Pokemon. Then, discard this Pokemon.'),
  Comet: mon("Ability: Drop In. Once during your turn (before your attack), if this Pokemon is in your hand and your Bench isn't full, you may move your Active Pokemon to your Bench and play this Pokemon as your new Active Pokemon."),
  Pass: mon("Ability: High Road. Once during your turn (before your attack), if this Pokemon is in your hand, you may reveal it. If you do, look at the top card of your opponent's deck and put this Pokemon in the Lost Zone. If that card is a Supporter card, you may put it in the Lost Zone. If your opponent has no cards in their deck, you can't use this Ability.", { Stage: 'Stage 1 - Plain' }),
  Jabber: mon(`Pokemon Power: Quick Poke. Once during your turn (before your attack), you may flip a coin. If heads, do 20 damage to your opponent's Active Pokemon. (Apply Weakness and Resistance.) Either way, this ends your turn. ${DAZED('Jabber')}`),
  Curser: mon("Poke-Power: Dim Word. Once during your turn (before your attack), if Curser is your Active Pokemon, you may flip a coin. If heads, put 1 damage counter on 1 of your opponent's Pokemon. This power can't be used if Curser is affected by a Special Condition or if your other Active Pokemon is not Curser."),
  Diver: mon('[C] Tap: 20 damage.', { HP: '100' }), 'Diver LV.X': mon("Poke-Power: Two at Once. Once during your turn (before your attack), when you put Diver LV.X from your hand onto your Active Diver, you may use this power. For each of your opponent's Pokemon that is Knocked Out by damage from Diver's attacks this turn, take 1 more Prize card. | [C] Tap: 20 damage.", { Stage: 'Level-Up - Diver' }),
  Drain: mon('Ability: Pull In. Once during your turn (before your attack), you may move an Energy from 1 of your Pokemon to 1 of your Drain.'),
  Bud: mon('Ability: Together. Once during your turn, when you play a Pokemon from your hand to evolve 1 of your other Bud, you may search your deck for a card that evolves from this Pokemon and put it onto this Pokemon to evolve it. Then, shuffle your deck.'),
  Bloom: mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Bud' }), Blossom: mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Bud' }), 'Blossom-GX': mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Bud' }),
  Proud: mon("Pokemon Power: Noble Body. As long as Proud is your Active Pokemon, Proud and Energy cards attached to it aren't affected by effects from Trainer cards other than Stadium cards. As long as this power is active, discard any Trainer cards attached to Proud. (This power works even if Proud is Asleep, Confused, or Paralyzed.)"),
  Salve: { Stage: 'Trainer - Item', Text: 'Heal 20 damage from your Active Pokemon.' }, Snatch: { Stage: 'Trainer - Item', Text: "Discard an Energy attached to your opponent's Active Pokemon." }, Charm: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +20 HP.' },
  Stone: { Stage: 'Trainer - Item', Text: 'Search your deck for a Bloom, Blossom, Grown, or Elder, including Pokemon-GX, that evolves from 1 of your Pokemon in play, and put it onto that Pokemon to evolve it. Then, shuffle your deck. You can use this card during your first turn or on a Pokemon that was put into play this turn.' },
  Trickster: mon("[C] Fool: 30 damage. You may search your opponent's discard pile for up to 3 in any combination of Trainer, Supporter, or Stadium cards and put them into your opponent's hand."),
  Reviver: mon("[C] Revive: Put a Basic Pokemon V from your opponent's discard pile onto their Bench. If you do, put damage counters on that Pokemon until its remaining HP is 30."),
  Planner: mon("[C] Plan: Each player counts the number of cards in his or her opponent's hand. Each player shuffles his or her hand into his or her deck. Then, each player draws a number of cards up to the number of cards his or her opponent had. (You draw your cards first.)"),
  Party: mon('[C] Invite: For each of your Benched Bud, search your deck for a Blossom or Blossom-GX and put it onto that Bud to evolve it. Then, shuffle your deck.'),
  'Glyph Z': mon('[C] Shift: Remove as many damage counters as you like from each Glyph you have in play. Put that many damage counters on the Defending Pokemon.'), 'Glyph A': mon(),
  Sorter: mon("[C] Sort: Search either player's discard pile for up to any 2 cards, show them to your opponent, and put them on top of that player's deck in any order you like."),
  Mimer: mon('[C] Pose: Search your deck for a Supporter card and discard it. Shuffle your deck afterward. Then, use the effect of that card as the effect of this attack.'),
  Teacher: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Gadget: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  Husk: mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Bud' }), Shedder: mon("Poke-Power: Leave Behind. Once during your turn, when you play Shedder from your hand to evolve 1 of your Pokemon and if your Bench isn't full, you may put Husk onto your Bench as a Basic Pokemon from your hand or your discard pile.", { Stage: 'Stage 1 - Bud' }),
  Leader: mon("Poke-Body: Cheer On. If you have Plain, Spare, and Small in play, each of these Pokemon's attacks does 60 more damage to the Defending Pokemon (before applying Weakness and Resistance)."),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}
const LOST = 'Lost Zone', PRIZES = 'Prizes'
/** Ann attacks Bob. `coin` is how every coin falls. */
const start = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], coin = true, on: { a?: string[]; b?: string[] } = {}) => {
  const g = match(t, CARDS, anns, bobs, { a: ['Fire Energy'], b: ['Water Energy'], ...on }, hand); g.room.game.coin = () => coin
  const { rules } = g.room.game; if (!rules.zones.some(z => z.label === LOST)) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST }); for (const seat of [0, 1]) g.data.seats[seat].piles[LOST] = []
  const zones = { hand: 'hand', deck: rules.deck, discard: rules.discard!, lost: LOST, prizes: PRIZES }
  const put = (seat: number, zone: keyof typeof zones, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zones[zone], 'x')
  const names = (seat: number, zone: keyof typeof zones) => g.data.seats[seat].piles[zones[zone]].map(c => g.data.prints[c.print].name).sort()
  const hits = (v = g.a) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); if (g.last(v)?.question) g.answer(v) }
  /** Chooses these cards by name, or all that can be chosen. */
  const take = (v = g.a, ...only: string[]) => { const q = g.q(v)!; v.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards!.filter(c => c.ok && (!only.length || only.includes(c.front?.name ?? ''))).map(c => c.id) }) }
  const port = (p: string, v = g.a) => v.do({ do: 'answer', step: g.q(v)!.step, port: p })
  const evolve = (from: string, to: string, which = 0) => g.a.do({ do: 'evolve', id: g.a.hand().find(h => h.front.name === to)!.id, on: g.data.table.filter(c => c.holder === 0 && !c.on && g.data.prints[c.print].name === from)[which].id })
  const slots = (seat: number) => g.data.table.filter(c => c.holder === seat && !c.on).map(c => g.data.prints[c.print].name).sort(), active = (seat: number) => slots(seat).filter(n => g.slot(n, seat) === 'active')
  const use = () => { g.a.do({ do: 'ability' } as never); for (let i = 0; i < 3 && g.q()?.choices.some(c => c.port !== 'pick' && c.port !== 'n'); i++) g.answer(g.a) }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true), tied = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat)?.id && !c.under).length
  return { ...g, put, names, hits, take, port, evolve, slots, active, use, play, tied }
}

test('an Ability used from the hand heals and discards its card, and needs something to heal', t => {
  const g = start(t, ['Plain'], ['Other'], ['Helper']); g.card('Plain', 0).counters.white = 3; g.use(); assert.equal(g.harm('Plain', 0), 20); assert.deepEqual(g.names(0, 'discard'), ['Helper'])
  const none = start(t, ['Plain'], ['Other'], ['Helper']); none.use(); assert.deepEqual(none.names(0, 'discard'), []); assert.equal(none.a.hand().length, 1)
})
test('a card of the hand becomes the Active Pokemon, and the old one goes to the Bench', t => {
  const g = start(t, ['Plain'], ['Other'], ['Comet']); g.use(); assert.deepEqual(g.active(0), ['Comet']); assert.deepEqual(g.slots(0), ['Comet', 'Plain']); assert.equal(g.tied('Plain'), 1)
})
test('the card itself goes to the Lost Zone, and a Supporter on top of the other deck may follow', t => {
  const g = start(t, ['Plain'], ['Other'], ['Pass']); g.put(1, 'deck', ['Gadget', 'Teacher']); g.use(); if (g.q()) g.take(); assert.deepEqual(g.names(0, 'lost'), ['Pass']); assert.deepEqual([...g.names(1, 'lost'), ...g.names(1, 'deck')], ['Teacher', 'Gadget'])
  const other = start(t, ['Plain'], ['Other'], ['Pass']); other.put(1, 'deck', ['Teacher', 'Gadget']); other.use(); assert.ok(!other.q()?.cards?.some(c => c.ok)); if (other.q()) other.take(); assert.deepEqual(other.names(1, 'deck'), ['Gadget', 'Teacher'])
  const empty = start(t, ['Plain'], ['Other'], ['Pass']); empty.use(); assert.deepEqual(empty.names(0, 'lost'), [])
})
test('damage of a power counts Weakness, and the turn ends either way', t => {
  const g = start(t, ['Jabber'], ['Weak']); g.use(); assert.equal(g.harm('Weak'), 40); assert.equal(g.data.turn.seat, 1)
  const tails = start(t, ['Jabber'], ['Weak'], [], false); tails.use(); assert.equal(tails.harm('Weak'), 0); assert.equal(tails.data.turn.seat, 1)
})
test('a power that asks for the other Active Pokemon works between two players', t => {
  const g = start(t, ['Curser'], ['Other', 'Spare']); g.use(); g.take(g.a, 'Spare'); assert.equal(g.harm('Spare'), 10)
})
test('one more Prize card for each Pokemon Knocked Out in the turn it levels up', t => {
  const g = start(t, ['Diver'], ['Small', 'Other'], ['Diver LV.X']); g.put(0, 'prizes', ['Plain', 'Plain', 'Plain']); g.evolve('Diver', 'Diver LV.X'); assert.ok(g.q()); g.port('yes'); g.hits(); for (let i = 0; i < 3 && g.q(g.b); i++) g.answer(g.b); assert.equal(g.names(0, 'prizes').length, 1)
})
test('an Energy moves to the one with the Ability', t => {
  const g = start(t, ['Plain', 'Drain'], ['Other']); g.use(); if (g.q()?.cards) g.take(); assert.equal(g.tied('Drain'), 1); assert.equal(g.tied('Plain'), 0)
})
test('every other one of them may evolve as well when one evolves from the hand', t => {
  const g = start(t, ['Bud', 'Bud', 'Bud', 'Bud'], ['Other'], ['Bloom']); g.put(0, 'deck', ['Blossom', 'Blossom', 'Blossom', 'Plain']); g.evolve('Bud', 'Bloom')
  for (let i = 0; i < 9 && g.q(); i++) if (g.q()!.cards) { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok)!.id] }) } else g.answer(g.a)
  assert.deepEqual(g.slots(0), ['Bloom', 'Blossom', 'Blossom', 'Blossom'])
  const no = start(t, ['Bud', 'Bud'], ['Other'], ['Bloom']); no.put(0, 'deck', ['Blossom']); no.evolve('Bud', 'Bloom'); no.port('no'); assert.deepEqual(no.slots(0), ['Bloom', 'Bud']); assert.ok(!no.q())
})
test('Trainer cards of both players do nothing to it or its Energy while it is Active', t => {
  const g = start(t, ['Proud'], ['Other'], ['Salve']); g.card('Proud', 0).counters.white = 3; g.play('Salve'); assert.equal(g.harm('Proud', 0), 30)
  const foe = start(t, ['Plain'], ['Proud', 'Spare'], ['Snatch']); foe.play('Snatch'); for (let i = 0; i < 3 && foe.q()?.cards; i++) foe.take(); assert.equal(foe.tied('Proud', 1), 1)
  const bench = start(t, ['Plain', 'Proud'], ['Other'], ['Salve']); bench.card('Plain', 0).counters.white = 3; bench.play('Salve'); assert.equal(bench.harm('Plain', 0), 10)
})
test('an evolution with one of four names, also as GX, from the deck', t => {
  const g = start(t, ['Bud'], ['Other'], ['Stone']); g.card('Bud', 0).since = g.data.turn.n; g.put(0, 'deck', ['Blossom-GX', 'Plain']); g.play('Stone'); for (let i = 0; i < 3 && g.q(); i++) g.q()!.cards ? g.take() : g.answer(g.a); assert.deepEqual(g.slots(0), ['Blossom-GX'])
})
test('the opponent gets Trainer cards back from the discard pile, if the attacker wants', t => {
  const g = start(t, ['Trickster'], ['Other']); g.put(1, 'discard', ['Gadget', 'Teacher', 'Plain']); g.hits(); g.take(g.a, 'Gadget'); assert.equal(g.harm('Other'), 30); assert.ok(g.b.hand().some(c => c.front.name === 'Gadget')); assert.deepEqual(g.names(1, 'discard'), ['Plain', 'Teacher'])
})
test('a Pokemon V comes back to the other Bench with 30 HP left', t => {
  const g = start(t, ['Reviver'], ['Other']); g.put(1, 'discard', ['Vee', 'Plain']); g.hits(); if (g.q()) g.take(); assert.equal(g.harm('Vee'), 170); assert.deepEqual(g.names(1, 'discard'), ['Plain'])
})
test('both hands go into the decks, and each player draws up to what the other had', t => {
  const g = start(t, ['Planner'], ['Other'], ['Plain']); g.put(1, 'hand', ['Spare', 'Spare', 'Spare']); g.put(0, 'deck', ['Gadget', 'Gadget', 'Gadget', 'Gadget']); g.put(1, 'deck', ['Gadget', 'Gadget']); g.hits()
  assert.equal(g.q()!.choices.length, 4); g.answer(g.a); assert.equal(g.a.hand().length, 3); assert.equal(g.q(g.b)!.choices.length, 2); g.answer(g.b, 1); assert.ok(g.names(1, 'hand').length <= 1)
})
test('each Benched one evolves from the deck', t => {
  const g = start(t, ['Party', 'Bud', 'Bud'], ['Other']); g.put(0, 'deck', ['Blossom', 'Blossom-GX', 'Bloom']); g.hits(); for (let i = 0; i < 6 && g.q()?.cards; i++) { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok)!.id] }) }
  assert.deepEqual(g.slots(0), ['Blossom', 'Blossom-GX', 'Party']); assert.deepEqual(g.names(0, 'deck'), ['Bloom'])
})
test('counters of all that share the name go to the Defending Pokemon', t => {
  const g = start(t, ['Glyph Z', 'Glyph A', 'Spare'], ['Other']); for (const n of ['Glyph Z', 'Glyph A', 'Spare']) g.card(n, 0).counters.white = 2; g.hits(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front?.name).sort(), ['Glyph A', 'Glyph Z'])
  g.take(g.a, 'Glyph A'); if (g.q() && !g.q()!.cards) g.answer(g.a); assert.ok(g.harm('Other') > 0); assert.equal(g.harm('Other') + g.harm('Glyph A', 0), 20)
})
test('two cards from either discard pile go on top of that deck', t => {
  const g = start(t, ['Sorter'], ['Other']); g.put(0, 'discard', ['Gadget']); g.put(1, 'discard', ['Plain', 'Spare', 'Small']); g.hits(); g.answer(g.a, 1); g.take(g.a, 'Plain', 'Small'); assert.deepEqual(g.names(1, 'discard'), ['Spare']); assert.deepEqual(g.names(0, 'discard'), ['Gadget'])
})
test('a Supporter from the deck is discarded, and its effect is that of the attack', t => {
  const g = start(t, ['Mimer'], ['Other']); g.put(0, 'discard', ['Teacher']); g.put(0, 'deck', ['Teacher', 'Plain', 'Plain', 'Plain']); g.hits(); if (g.q()?.cards) g.take(); assert.equal(g.a.hand().length, 2); assert.deepEqual(g.names(0, 'discard'), ['Teacher', 'Teacher'])
})
test('one that evolved leaves another one behind, from the hand or the discard pile', t => {
  const g = start(t, ['Bud'], ['Other'], ['Shedder']); g.put(0, 'discard', ['Husk', 'Plain']); g.evolve('Bud', 'Shedder'); g.port('yes'); for (let i = 0; i < 3 && g.q(); i++) g.q()!.cards ? g.take() : g.answer(g.a); assert.deepEqual(g.slots(0), ['Husk', 'Shedder']); assert.deepEqual(g.names(0, 'discard'), ['Plain'])
  const h = start(t, ['Bud'], ['Other'], ['Shedder', 'Husk']); h.evolve('Bud', 'Shedder'); h.port('yes'); for (let i = 0; i < 3 && h.q(); i++) h.q()!.cards ? h.take() : h.answer(h.a); assert.deepEqual(h.slots(0), ['Husk', 'Shedder']); assert.equal(h.a.hand().length, 0)
})
test('three that are in play together all do more damage', t => {
  const g = start(t, ['Plain', 'Spare', 'Small', 'Leader'], ['Vee']); g.hits(); assert.equal(g.harm('Vee'), 80)
  const less = start(t, ['Plain', 'Spare', 'Leader'], ['Vee']); less.hits(); assert.equal(less.harm('Vee'), 20)
  const not = start(t, ['Bud', 'Plain', 'Spare', 'Small', 'Leader'], ['Vee']); not.hits(); assert.equal(not.harm('Vee'), 0)
})
