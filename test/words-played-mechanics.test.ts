import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

/** Mechanics that a match has to show: what is flipped when a card is played, markers, Pokémon as Tools, open hands and the rest. All cards are invented. */
const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (label: string, name: string, text: string, more: Record<string, string> = {}) => mon(`${label}: ${name}. ${text} | [C] Tap: 10 damage.`, more)
const AS_TOOL = (n: string) => `Once during your turn (before your attack), if ${n} is on your Bench, you may discard all cards attached to ${n} and attach ${n} to 1 of your Pokemon as a Pokemon Tool card.`
const CARDS: Record<string, Record<string, string>> = {
  Lone: mon("Poke-Body: Dead End. As long as Lone is your Active Pokemon, your opponent's Lone can't attack. | [C] Tap: 10 damage."),
  Plain: mon(), Other: mon(), Third: mon(), Filler: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' },
  Snack: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, Aide: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' }, Hall: { Stage: 'Trainer - Stadium', Text: 'Each Pokemon in play gets +10 HP.' }, Court: { Stage: 'Trainer - Stadium', Text: 'Each Pokemon in play gets +20 HP.' },
  Quaker: mon("[C] Quake: 60 damage. During your opponent's next turn, whenever they try to use a Trainer card from their hand, they flip a coin. If tails, your opponent discards that Trainer card instead of using it."),
  Slimer: able('Ability', 'Goo', "As long as this Pokemon is in the Active Spot, whenever your opponent tries to attach an Energy card from their hand to a Pokemon, they must flip a coin. If tails, your opponent discards that Energy card instead of attaching it, and this doesn't use up their Energy attachment for the turn."),
  Jammer: able('Poke-Body', 'Jam', "After your opponent plays a Supporter card from his or her hand, put 1 damage counter on each of your opponent's Pokemon. You can't use more than 1 Jam Poke-Body each turn."),
  Winker: mon("[C] Wink: Flip a coin. If heads, your opponent can't draw a card at the beginning of his or her next turn."),
  Seer: able('Pokemon Power', 'Sight', 'Your opponent plays with his or her hand face up. This power stops working while Seer is affected by a Special Condition.'),
  Binder: able('Poke-Power', 'Bind', "Once during your turn (before your attack), if Binder is your Active Pokemon, you may put a Bind marker on 1 of your opponent's Pokemon. Any Pokemon that has any Bind markers on it can't use any Poke-Powers or Poke-Bodies. This power can't be used if Binder is affected by a Special Condition."),
  Shaker: mon("[C] Mark: Put a Shake marker on 1 of your opponent's Pokemon. | [C] Quake: Choose 1 of your opponent's Pokemon that has any Shake markers on it. That Pokemon is Knocked Out."),
  Healer: able('Poke-Power', 'Balm', 'Once during your turn, when you put Healer from your hand onto your Bench, you may remove all Special Conditions, Bind markers, and Shake markers from your Pokemon.'),
  Drawer: able('Poke-Power', 'Pull', 'Once during your turn (before your attack), you may draw a card.'), Grown: { ...able('Poke-Power', 'Pull', 'Once during your turn (before your attack), you may draw a card.'), Stage: 'Stage 1 - Drawer' },
  Helm: able('Poke-Power', 'Equip', `${AS_TOOL('Helm')} As long as Helm is attached to a Pokemon, that Pokemon gets +10 HP.`),
  Guard: able('Poke-Power', 'Ward', `${AS_TOOL('Guard')} As long as Guard is attached to a Pokemon, prevent all effects of attacks, excluding damage, done to that Pokemon.`),
  Keys: able('Ability', 'Lock', "Once during your turn (before your attack), if this Pokemon is on your Bench, you may discard all cards attached to this Pokemon and attach it to 1 of your Pokemon as a Pokemon Tool card. Prevent any damage done to the Pokemon this card is attached to by attacks from your opponent's Mega Evolution Pokemon. If this card is attached to a Pokemon, discard this card at the end of your opponent's turn."),
  Husk: able('Ability', 'Vessel', 'Once during your turn (before your attack), you may discard all cards attached to this Pokemon and attach it to 1 of your Pokemon as a Pokemon Tool card. When the Pokemon this card is attached to is Knocked Out, your opponent takes 1 fewer Prize card.'),
  Belt: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +20 HP.' },
  Lifter: able('Ability', 'Lift', 'Once during your turn, when your Plain moves from your Bench to the Active Spot, you may use this Ability. Move any amount of Energy from your Benched Pokemon to your Active Pokemon.'),
  Nap: mon('[C] Nap: The Defending Pokemon is now Asleep.'), Toxin: mon('[C] Toxin: The Defending Pokemon is now Poisoned.'), Hitter: mon('[C] Hit: 40 damage.'), Baker: mon("[C] Bake: Your opponent's Active Pokemon is now Burned."), Mega: mon('[C] Smash: 50 damage.', { Stage: 'Mega - Evil (ex)' }),
  Fruit: { Stage: 'Trainer - Tool', Text: 'At any time between turns, if there are at least 2 damage counters on the Pokemon Fruit is attached to, you may remove 2 of them and discard Fruit. At the start of each turn, if there are at least 2 damage counters on the Pokemon Fruit is attached to, remove 2 of them and discard Fruit.' },
  Herb: { Stage: 'Trainer - Tool', Text: 'At any time between turns, if the Pokemon Herb is attached to is Asleep, Confused, Paralyzed, or Poisoned, you may remove all those effects from that Pokemon and discard Herb. At the start of each turn, if the Pokemon Herb is attached to is Asleep, Confused, Paralyzed, or Poisoned, remove all of those effects from that Pokemon and discard Herb.' },
  Scarf: { Stage: 'Trainer - Tool', Text: 'Whenever you attach an Energy card from your hand to the Pokemon this card is attached to, heal 20 damage from it.' },
  Digger: able('Pokemon Power', 'Warp', "Once during your turn (before your attack), you may flip a coin. If heads, choose a Stadium card from your discard pile and put it into play. (If there's already a Stadium card in play, discard it.) This power can't be used if Digger is Asleep, Confused, or Paralyzed."),
  Caster: mon('[C] Cast: Search your deck for a Stadium card and play it. Shuffle your deck afterward.'),
  Sticky: able('Poke-Body', 'Glue', "As long as Sticky is in play, each player must pay an additional Colorless to retreat his or her Active Pokemon. Glue can't make a player pay more than an additional Colorless to retreat a Pokemon, even if there is more than 1 Sticky in play."),
  Heavy: able('Poke-Body', 'Weight', "Each Pokemon in play (both yours and your opponent's) gets -20 HP. No more than 20 HP can be reduced by all Weight Poke-Bodies."),
  Flamer: able('Poke-Body', 'Flare', "Any damage done by attacks to a Burned Pokemon (both yours and your opponent's) is increased by 40 (after applying Weakness and Resistance). No more than 40 damage can be added by all Flare Poke-Bodies."),
  'Rune A': mon('Pokemon Power: Rage. ' + 'Whenever 1 of your Pokemon with Rune in its name uses its Secret Force attack, that attack does 10 more damage for each damage counter on Rune A. If you have more than 1 Rune A in play, use only 1 [Rage] for each attack. | [C] Secret Force: 10 damage.'),
  'Rune B': mon('[C] Secret Force: 10 damage.'),
  Shadow: able('Poke-Body', 'Gloom', "Each basic [D] Energy card attached to your [D] Pokemon now has the effect If the Pokemon Darkness Energy is attached to attacks, the attack does 10 more damage to the Active Pokemon (before applying Weakness and Resistance). You can't use more than 1 Gloom Poke-Body each turn.", { Type: 'Darkness' }),
  Screen: able('Poke-Body', 'Shine', "As long as Partner is in play, any damage done to Screen by attacks from [R] Pokemon and [D] Pokemon is reduced by 30. You can't reduce more than 30 damage even if there is more than 1 Partner in play."), Partner: mon(),
  Blade: mon("[C] Cut: 40 damage. If the damage from this attack reduces your opponent's Active Pokemon's HP to 60 or less, that Pokemon is Knocked Out."), Small: mon(undefined, { HP: '100' }), Taller: mon(undefined, { HP: '110' }),
  Thrower: mon("[C] Throw: 40 damage. If the Defending Pokemon isn't an Evolved Pokemon, that Pokemon is Knocked Out instead of damaged by this attack."), Raised: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Sweets: mon('[C] Sweets: Search your deck for up to 5 Pokemon that are the same type as any Basic Energy attached to this Pokemon, reveal them, and put them into your hand. Then, shuffle your deck.'), Fish: mon(undefined, { Type: 'Water' }),
  Giver: mon('[C] Gift: For each of your Pokemon that has a Fine Cap attached, search your deck for a Basic Energy card and attach it to that Pokemon. Then, shuffle your deck.'), 'Fine Cap': { Stage: 'Trainer - Tool', Text: 'The Pokemon this card is attached to gets +20 HP.' },
  Finisher: mon("[C] Finish: Discard 2 basic [R] Energy cards or 2 basic [W] Energy cards attached to Finisher. If you discarded 2 basic [R] Energy cards, this attack does 100 damage to the Defending Pokemon. If you discarded 2 basic [W] Energy cards, this attack does 100 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) (If you can't discard cards, this attack does nothing.)"),
  Puller: mon("[C] Pull: If your opponent's Bench isn't full, look at his or her hand. Choose 1 Basic Pokemon you find there and put it onto your opponent's Bench. Then switch it with the Defending Pokemon. Your opponent chooses the Defending Pokemon to switch."),
  Raiser: mon("[C] Raise: Put a Basic Pokemon from each player's discard pile onto its owner's Bench."),
  Unwinder: mon("[C] Unwind: Flip a coin. If heads, choose a Special Energy card attached to 1 of your opponent's Pokemon and have your opponent shuffle that card into his or her deck."), 'Odd Energy': { Stage: 'Energy - Special', Text: 'Provides [C] Energy.' },
  Nurse: mon('[C] Nurse: Flip 3 coins. Remove a number of damage counters equal to the number of heads from your Pokemon in any way you like.'),
  Evener: mon('[C] Even: Each player either draws or discards cards until that player has 4 cards in his or her hand. (Your opponent does this first.)'),
  Smoker: mon("[C] Smoke: The Defending Pokemon is now Burned and Poisoned. Before applying these effects, you may switch 1 of the Defending Pokemon with 1 of your opponent's Benched Pokemon. The new Defending Pokemon is now Burned and Poisoned."),
  Fetcher: mon('[C] Fetch: Search your deck for a Basic Pokemon card or Evolution card for each Energy attached to Fetcher, show them to your opponent, and put them into your hand. Shuffle your deck afterward.'),
  Trader: mon('[C] Trade: Choose up to 3 cards from your hand and put them on top of your deck. Then search your deck for that many basic Energy cards. Show those cards to your opponent, then put them into your hand. Shuffle your deck afterward.'),
  Watcher: able('Poke-Power', 'Watch', "Once during your turn (before your attack), if you have Watcher on your Bench, you may look at the top card of your opponent's deck and put it back on top of his or her deck."),
  Dome: { Stage: 'Trainer - Stadium', Text: 'The attacks of each [F] Pokemon in play (both yours and your opponent\'s) do 20 more damage to the Defending Pokemon-EX (before applying Weakness and Resistance).' }, Digit: mon('[C] Hit: 40 damage.', { Type: 'Fighting' }), 'Grand-EX': mon(undefined, { Stage: 'Basic (EX)' }),
  Hammer: mon("[C] Smash: Discard a Pokemon Tool or Special Energy card from 1 of your opponent's Pokemon, or discard any Stadium card in play."),
  Sweeper: mon('[C] Sweep: Flip a coin. If heads, discard all Trainer cards your opponent has in play. If tails, discard all Trainer cards (excluding Supporter cards) you have in play.'), Dresser: mon("[C] Dress: Choose any number of your Benched Pokemon that don't already have a Pokemon Tool attached to them. For each of those Pokemon, search your deck for a Pokemon Tool card and attach it to that Pokemon. Then, shuffle your deck."),
  Mover: mon("Poke-Power: Shift. As often as you like during your turn (before your attack), move a Technical Machine card attached to 1 of your Pokemon to another of your Pokemon. This power can't be used if Mover is affected by a Special Condition. | [C] Load: 40+ damage. Does 40 damage plus 20 more damage for each Technical Machine card attached to Mover."),
  Tech: { Stage: 'Trainer - Technical Machine', Text: 'Attach this card to 1 of your Pokemon in play. That Pokemon may use this card\'s attack instead of its own.' },
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room; let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const view = (seat: number): Viewer => (seat === 0 ? g.a : g.b), named = (c: { print: number }) => game.data.prints[c.print].name
  const give = (names: string[], seat = 0, zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (seat: number, zone: string) => game.data.seats[seat].piles[zone].map(named)
  const key = (label: string) => game.rules.zones.find(z => z.label === label)?.key ?? label
  const discard = (seat = 0) => pile(seat, game.rules.discard!), hand2 = (seat = 0) => pile(seat, HAND)
  const held = (n: string, seat = 0) => game.data.seats[seat].piles[HAND].find(c => named(c) === n)!.id
  const place = (n: string, seat = 0, x = 0) => view(seat).do({ do: 'place', moves: [{ id: held(n, seat), ...toTable(seats(2)[seat], BENCH[0] + x * 0.66, BENCH[1]) }], up: true })
  const play = (n: string, seat = 0) => { view(seat).do({ do: 'pile', ids: [held(n, seat)], zone: key('Stadium'), at: 'top' }) }
  const use = (n: string, seat = 0) => view(seat).do({ do: 'ability', id: g.card(n, seat).id })
  const tie = (n: string, to: string, seat = 0) => view(seat).do({ do: 'attach', ids: [held(n, seat)], to: g.card(to, seat).id })
  const evolve = (from: string, to: string, seat = 0) => { const c = g.card(from, seat); c.since = 0; view(seat).do({ do: 'evolve', id: held(to, seat), on: c.id }) }
  const asked = () => (g.q() ? 0 : g.q(g.b) ? 1 : null)
  /** Answers whoever is asked: with cards of these names, or with the choice whose label holds this. */
  const say = (...what: string[]) => {
    const v = view(asked()!), q = g.q(v)!
    if (q.cards) { const ids: string[] = []; for (const n of what) ids.push(q.cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); v.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
    else { const c = q.choices.find(c => c.label.toLowerCase().includes(what[0].toLowerCase()))!; assert.ok(c, `${what[0]} is none of ${q.choices.map(c => c.label)}`); v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  }
  const attack = (n?: string, seat = 0) => { const v = view(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); if (q?.choices[0]?.port === 'attack') { const c = n ? q.choices.find(c => c.label.startsWith(n))! : q.choices[0]; v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value! }) } }
  const trainer = (n: string, seat = 0) => view(seat).do({ do: 'place', moves: [{ id: held(n, seat), ...toTable(seats(2)[seat], 1.32, -0.72) }], up: true })
  /** Answers whatever is asked: with one of these if it can be chosen, or else with what comes first. */
  const settle = (...want: string[]) => { for (let i = 0; i < 12 && asked() !== null; i++) { const q = g.q(view(asked()!))!; if (q.cards) { const l = q.cards.filter(c => c.ok); say((l.find(c => want.includes(c.front.name)) ?? l[0]).front.name) } else say(q.choices[0].label) } }
  const asleep = (n: string, seat = 0) => /Asleep/.test(JSON.stringify(g.lines(g.a))) && !!g.card(n, seat)
  const pass = (seat = 0) => view(seat).do({ do: 'turnto', by: 1 })
  const left = (n: string, seat = 0) => g.harm(n, seat), up = (n: string, seat = 0) => !!g.card(n, seat) && !g.card(n, seat).on
  return { ...g, game, view, give, pile, discard, hand2, held, place, play, use, tie, evolve, asked, say, attack, trainer, settle, asleep, pass, left, up }
}
const many = (n: string, k: number) => Array.from({ length: k }, () => n)
/** Cards for both decks, so that nobody runs out of them. */
const decks = (g: ReturnType<typeof match>) => { g.give(many('Filler', 9), 0, 'Deck'); g.give(many('Filler', 9), 1, 'Deck') }

test('a Trainer of the other player that shows tails comes to nothing and is discarded, until their turn is over', t => {
  for (const heads of [false, true]) {
    const g = match(t, ['Quaker'], ['Plain'], { a: ['Fire Energy'] }, [], [heads]); decks(g); g.give(['Snack', 'Hall', 'Aide', 'Fire Energy'], 1)
    g.attack(); assert.equal(g.data.turn.seat, 1); assert.equal(g.left('Plain', 1), 60)
    g.play('Hall', 1); assert.equal(g.discard(1).includes('Hall'), !heads); assert.equal(!!Object.values(g.data.shared).flat().length, heads)
    g.tie('Fire Energy', 'Plain', 1); assert.ok(g.card('Fire Energy', 1).on, 'Energy is no Trainer')
    let had = g.hand2(1).length; g.trainer('Snack', 1); assert.equal(g.hand2(1).length, had - 1 + (heads ? 1 : 0)); assert.ok(g.discard(1).includes('Snack'))
    had = g.hand2(1).length; g.trainer('Aide', 1); assert.equal(g.hand2(1).length, had - 1 + (heads ? 1 : 0))
    // It was the Supporter of this turn all the same.
    g.give(['Aide'], 1); const n = g.hand2(1).length; g.trainer('Aide', 1); assert.equal(g.hand2(1).length, n)
    g.pass(1); g.pass(0); assert.equal(g.data.turn.seat, 1); had = g.hand2(1).length; g.trainer('Aide', 1); assert.equal(g.hand2(1).length, had, 'no coin any more')
  }
})
test('Energy that shows tails is discarded, and the player may attach another one', t => {
  const g = match(t, ['Slimer', 'Other'], ['Plain'], {}, ['Fire Energy'], [false, true]); decks(g)
  g.tie('Fire Energy', 'Slimer'); assert.ok(g.card('Fire Energy').on, 'nothing for its own player'); g.pass()
  g.give(['Water Energy', 'Fire Energy', 'Darkness Energy'], 1)
  g.tie('Water Energy', 'Plain', 1); assert.ok(g.discard(1).includes('Water Energy'))
  g.tie('Fire Energy', 'Plain', 1); assert.ok(g.card('Fire Energy', 1).on)
  g.tie('Darkness Energy', 'Plain', 1); assert.ok(g.hand2(1).includes('Darkness Energy'), 'that was the one of this turn')
  const h = match(t, ['Other', 'Slimer'], ['Plain'], {}, [], [false]); decks(h); h.pass(); h.give(['Fire Energy'], 1); h.tie('Fire Energy', 'Plain', 1); assert.ok(h.card('Fire Energy', 1).on, 'only from the Active Spot')
})
test('a Supporter of the other player hurts all of theirs once in a turn, however many cards say so', t => {
  const g = match(t, ['Jammer', 'Jammer'], ['Plain', 'Other'], {}, ['Aide']); decks(g); g.trainer('Aide'); assert.equal(g.left('Plain', 1), 0, 'not after its own'); g.pass(); g.give(['Aide', 'Snack'], 1)
  g.trainer('Snack', 1); assert.equal(g.left('Plain', 1), 0)
  g.trainer('Aide', 1); assert.deepEqual([g.left('Plain', 1), g.left('Other', 1), g.left('Jammer', 0)], [10, 10, 0])
})
test('one draw is left out, and only that one', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Winker'], ['Plain'], { a: ['Fire Energy'] }, [], [heads]); decks(g); const had = g.hand2(1).length; g.attack()
    assert.equal(g.data.turn.seat, 1); assert.equal(g.hand2(1).length, had + (heads ? 0 : 1)); g.pass(1); g.pass(0); assert.equal(g.hand2(1).length, had + (heads ? 1 : 2))
  }
})
test('an open hand is told to the other player, only what is new, and never the hand of its own player', t => {
  const g = match(t, ['Other', 'Third'], ['Plain'], {}, ['Seer', 'Snack']); decks(g); g.give(['Hall'], 1); const seen = () => g.lines(g.b).join('\n') + g.lines(g.a).join('\n'); seen()
  g.place('Seer', 0, 1); const first = seen(); assert.match(first, /Hall/); assert.doesNotMatch(first, /Snack/)
  g.pass(); const drawn = seen(); assert.match(drawn, /Filler/); assert.doesNotMatch(drawn, /Hall/)
  g.pass(1); seen(); g.card('Seer').counters.blue = 1; g.pass(); assert.doesNotMatch(seen(), /reveals/, 'not with a Special Condition')
})
test('a marker takes the powers away, goes along when its Pokémon evolves, and can be removed', t => {
  const g = match(t, ['Binder', 'Other'], ['Drawer', 'Plain']); decks(g); g.use('Binder'); g.settle('Drawer'); g.pass(); g.give(['Grown', 'Healer'], 1)
  let had = g.hand2(1).length; g.use('Drawer', 1); assert.equal(g.hand2(1).length, had); assert.equal(g.asked(), null)
  g.evolve('Drawer', 'Grown', 1); assert.ok(g.card('Grown', 1)); had = g.hand2(1).length; g.use('Grown', 1); assert.equal(g.asked(), null); assert.equal(g.hand2(1).length, had)
  g.place('Healer', 1, 1); g.settle(); g.use('Grown', 1); g.settle(); assert.equal(g.hand2(1).length, had)
})
test('only one with a marker can be Knocked Out for it', t => {
  const g = match(t, ['Shaker'], ['Plain', 'Other'], { a: ['Fire Energy'] }); decks(g); g.give(many('Filler', 3), 0, 'Prizes'); g.attack('Quake'); assert.ok(g.card('Other', 1)); if (g.data.turn.seat !== 0) g.pass(1)

  g.attack('Mark'); g.say('Other'); assert.equal(g.data.turn.seat, 1); g.pass(1); g.attack('Quake'); if (g.asked() !== null) { assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Other']); g.say('Other') }
  assert.ok(!g.card('Other', 1)); assert.ok(g.card('Plain', 1))
})
test('a Pokémon becomes a Tool: what was on it is discarded, and its effect works from there', t => {
  const g = match(t, ['Plain', 'Helm', 'Other'], ['Hitter'], { b: ['Fire Energy'] }, ['Fire Energy', 'Belt']); decks(g); g.tie('Fire Energy', 'Helm'); g.tie('Belt', 'Other')
  g.use('Helm'); g.settle('Plain')
  const helm = g.card('Helm'); assert.equal(helm.on, g.card('Plain').id); assert.ok(g.discard().includes('Fire Energy'))
  // It is a Tool now, so there is no place for another one, and it is nobody's Pokémon any more.
  g.give(['Belt']); g.tie('Belt', 'Plain'); assert.ok(g.hand2().includes('Belt'))
  g.card('Plain').counters.white = 20; g.pass(); assert.ok(g.card('Plain'), 'it has 10 HP more'); g.card('Plain').counters.white = 0
  assert.doesNotThrow(() => JSON.stringify(g.data))
})
test('a Pokémon as a Tool keeps effects of attacks away, but not their damage', t => {
  const g = match(t, ['Plain', 'Guard'], ['Nap'], { b: ['Fire Energy'] }); decks(g); g.use('Guard'); g.settle('Plain'); g.pass(); g.attack(undefined, 1); assert.equal(g.asleep('Plain'), false)
  const h = match(t, ['Plain', 'Guard'], ['Nap'], { b: ['Fire Energy'] }); decks(h); h.pass(); h.attack(undefined, 1); assert.equal(h.asleep('Plain'), true)
})
test('one that stops Mega Evolution Pokémon leaves at the end of the turn of the opponent', t => {
  for (const [foe, harm] of [['Mega', 0], ['Hitter', 40]] as const) {
    const g = match(t, ['Plain', 'Keys'], [foe], { b: ['Fire Energy'] }); decks(g); g.use('Keys'); g.settle('Plain'); assert.ok(g.card('Keys').on); g.pass(); assert.ok(g.card('Keys').on)
    g.attack(undefined, 1); assert.equal(g.left('Plain', 0), harm); assert.ok(!g.card('Keys')); assert.ok(g.discard().includes('Keys'))
  }
})
test('another card may be used when the one it names comes to the front', t => {
  const g = match(t, ['Other', 'Lifter', 'Plain'], ['Filler'], { a: ['Fire Energy'] }, ['Water Energy']); decks(g); g.tie('Water Energy', 'Lifter'); g.a.do({ do: 'retreat' }); g.settle('Plain', 'Water Energy'); assert.equal(g.data.prints[g.data.table.find(c => c.id === g.card('Water Energy').on)!.print].name, 'Plain')
  const h = match(t, ['Plain', 'Lifter', 'Other'], ['Filler'], { a: ['Fire Energy'] }, ['Water Energy']); decks(h); h.tie('Water Energy', 'Lifter'); h.a.do({ do: 'retreat' }); h.settle('Other', 'Water Energy'); assert.equal(h.card('Water Energy').on, h.card('Lifter').id)
})
test('an attached Fruit asks its player between turns, and works by itself after that', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Plain'], ['Hitter'], { a: ['Fire Energy', 'Fruit'] }); decks(g); g.card('Plain').counters.white = 3; g.pass(); assert.equal(g.asked(), 0); g.say(yes ? g.q()!.choices[0].label : g.q()!.choices.at(-1)!.label); assert.equal(g.left('Plain', 0), 10); assert.ok(g.discard().includes('Fruit')); assert.equal(g.data.turn.seat, 1)
  }
  const h = match(t, ['Plain'], ['Hitter'], { a: ['Fire Energy', 'Fruit'] }); decks(h); h.card('Plain').counters.white = 1; h.pass(); assert.equal(h.asked(), null); assert.ok(h.card('Fruit'))
})
test('an attached Herb does not wait for a coin, and Burned is not among what it removes', t => {
  const g = match(t, ['Plain'], ['Hitter'], { a: ['Herb'] }); decks(g); g.card('Plain').counters.blue = 1; g.pass(); assert.equal(g.asked(), 0); g.settle(); assert.equal(g.left('Plain', 0), 0); assert.ok(g.discard().includes('Herb'))
  const h = match(t, ['Plain'], ['Baker'], { a: ['Herb'], b: ['Fire Energy'] }); decks(h); h.pass(); h.attack(undefined, 1); assert.equal(h.asked(), null); assert.ok(h.card('Herb'))
})
test('a Tool heals when Energy comes from the hand to its Pokémon, and to no other', t => {
  const g = match(t, ['Plain', 'Other'], ['Hitter'], { a: ['Scarf'] }, ['Fire Energy', 'Water Energy']); decks(g); g.card('Plain').counters.white = 5; g.card('Other').counters.white = 5; g.tie('Fire Energy', 'Plain'); assert.deepEqual([g.left('Plain', 0), g.left('Other', 0)], [30, 50])
  g.pass(); g.pass(1); g.tie('Water Energy', 'Other'); assert.deepEqual([g.left('Plain', 0), g.left('Other', 0)], [30, 50])
})
test('a Stadium comes from the discard pile or the deck into play, instead of the one that lies there', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Digger'], ['Plain'], {}, ['Court'], [heads]); g.play('Court'); g.give(['Hall'], 0, 'Discard'); g.use('Digger'); g.settle('Hall')
    assert.deepEqual(Object.values(g.data.shared).flat().map(c => g.data.prints[c.print].name), [heads ? 'Hall' : 'Court']); assert.equal(g.discard().includes('Court'), heads)
  }
  const h = match(t, ['Caster'], ['Plain'], { a: ['Fire Energy'] }, ['Court']); decks(h); h.play('Court'); h.give(['Hall'], 0, 'Deck'); h.attack(); h.say('Hall'); assert.deepEqual(Object.values(h.data.shared).flat().map(c => h.data.prints[c.print].name), ['Hall']); assert.ok(h.discard().includes('Court'))
})
test('what two cards say with the same name counts once', t => {
  const g = match(t, ['Plain', 'Sticky', 'Other'], ['Sticky'], { a: ['Fire Energy'] }); g.a.do({ do: 'retreat' }); g.settle('Other'); assert.equal(g.slot('Plain'), 'bench'); assert.ok(g.discard().includes('Fire Energy'))
  const none = match(t, ['Plain', 'Sticky', 'Other'], ['Filler']); none.a.do({ do: 'retreat' }); none.settle('Other'); assert.equal(none.slot('Plain'), 'active')
  const h = match(t, ['Blade', 'Heavy', 'Heavy'], ['Plain', 'Heavy'], { a: ['Fire Energy'] }); decks(h); h.card('Plain', 1).counters.white = 17; h.pass(); assert.ok(h.card('Plain', 1), '170 of 180')
  const f = match(t, ['Hitter', 'Flamer', 'Flamer'], ['Plain'], { a: ['Fire Energy'] }); decks(f); f.attack(); assert.equal(f.left('Plain', 1), 40); const b = match(t, ['Hitter', 'Flamer', 'Flamer'], ['Plain'], { a: ['Fire Energy'] }, [], [true]); decks(b); b.card('Plain', 1).counters.red = 1; b.attack(); assert.match(b.lines(b.a).join('\n'), /Plain takes 80 damage/)
})
test('the most damaged of several counts for the attack that is named', t => {
  const g = match(t, ['Rune B', 'Rune A', 'Rune A', 'Other'], ['Plain'], { a: ['Fire Energy'] }); decks(g); const [a, b] = g.data.table.filter(c => g.data.prints[c.print].name === 'Rune A'); a.counters.white = 1; b.counters.white = 4; g.attack(); assert.equal(g.left('Plain', 1), 50)
})
test('basic Energy of one type adds damage only for whom it is attached to', t => {
  const g = match(t, ['Shadow', 'Shadow'], ['Plain'], { a: ['Darkness Energy', 'Darkness Energy', 'Fire Energy'] }); decks(g); g.attack(); assert.equal(g.left('Plain', 1), 30)
  const h = match(t, ['Plain', 'Shadow'], ['Other'], { a: ['Darkness Energy'] }); decks(h); h.attack(); assert.equal(h.left('Other', 1), 10)
})
test('a partner in play makes damage less, on either side', t => {
  for (const [with_, harm] of [[['Partner', 'Partner'], 10], [[], 40]] as const) { const g = match(t, ['Hitter', ...with_], ['Screen'], { a: ['Fire Energy'] }); decks(g); g.attack(); assert.equal(g.left('Screen', 1), harm) }
})
test('one that is left with 60 HP by the damage is Knocked Out, and one with 70 is not', t => {
  for (const [foe, out] of [['Small', true], ['Taller', false]] as const) { const g = match(t, ['Blade'], [foe, 'Plain'], { a: ['Fire Energy'] }); decks(g); g.give(many('Filler', 3), 0, 'Prizes'); g.attack(); assert.equal(!g.card(foe, 1), out) }
})
test('one that is no Evolution is Knocked Out instead of damaged', t => {
  const g = match(t, ['Thrower'], ['Plain', 'Other'], { a: ['Fire Energy'] }); decks(g); g.give(many('Filler', 3), 0, 'Prizes'); g.attack(); assert.ok(!g.card('Plain', 1))
  const h = match(t, ['Thrower'], ['Raised', 'Other'], { a: ['Fire Energy'] }); decks(h); h.attack(); assert.equal(h.left('Raised', 1), 40)
})
test('a search is only for the types of the basic Energy that is attached', t => {
  const g = match(t, ['Sweets'], ['Plain'], { a: ['Water Energy'] }); g.give(['Fish', 'Fish', 'Plain'], 0, 'Deck'); g.attack(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Fish', 'Fish']); g.say('Fish', 'Fish'); assert.equal(g.hand2().filter(n => n === 'Fish').length, 2)
})
test('each Pokémon with the named Tool gets a basic Energy', t => {
  const g = match(t, ['Giver', 'Other', 'Third'], ['Plain'], { a: ['Fire Energy', 'Fine Cap'] }, ['Fine Cap']); g.tie('Fine Cap', 'Other'); g.give(['Water Energy', 'Water Energy', 'Water Energy'], 0, 'Deck'); g.attack(); while (g.asked() !== null) g.say('Water Energy')
  assert.deepEqual(g.data.table.filter(c => g.data.prints[c.print].name === 'Water Energy').map(c => g.data.prints[g.data.table.find(q => q.id === c.on)!.print].name).toSorted(), ['Giver', 'Other'])
})
test('a Technical Machine moves to another Pokémon, and is counted there', t => {
  const g = match(t, ['Mover', 'Other'], ['Plain'], { a: ['Fire Energy'] }, ['Tech']); decks(g); g.tie('Tech', 'Other'); g.use('Mover'); g.settle('Other', 'Tech')
  assert.ok(g.data.table.filter(c => g.data.prints[c.print].name === 'Tech').every(c => c.on === g.card('Mover').id)); g.attack('Load'); assert.equal(g.left('Plain', 1), 60)
})
test('one of the other player with the same name cannot attack while this one is Active', t => {
  const g = match(t, ['Lone', 'Plain'], ['Lone'], { a: ['Fire Energy'] }); decks(g); try { g.a.do({ do: 'attack' }) } catch { /* refused */ } g.settle(); assert.equal(g.left('Lone', 1), 0); assert.equal(g.data.turn.seat, 0)
  const h = match(t, ['Lone', 'Plain'], ['Plain', 'Lone'], { a: ['Fire Energy'] }); decks(h); h.a.do({ do: 'attack' }); h.settle(); assert.equal(h.left('Plain', 1), 10)
})
test('all Trainers of one player go, with a Stadium only if it is theirs', t => {
  for (const [heads, own] of [[true, 0], [true, 1], [false, 0], [false, 1]] as const) {
    const g = match(t, ['Sweeper'], ['Plain'], { a: ['Fire Energy', 'Belt'], b: ['Belt'] }, ['Hall'], [heads]); decks(g); g.play('Hall'); Object.values(g.data.shared).flat()[0].owner = own; g.attack(); g.settle()
    assert.deepEqual([!!g.card('Belt', 0), !!g.card('Belt', 1), Object.values(g.data.shared).flat().length], [heads, !heads, (heads ? own === 1 : own === 0) ? 0 : 1])
  }
})
test('several Pokémon without a Tool get one each from the deck', t => {
  const g = match(t, ['Dresser', 'Other', 'Third', 'Plain'], ['Filler'], { a: ['Fire Energy'] }, ['Belt']); g.tie('Belt', 'Third'); g.give(['Belt', 'Belt', 'Belt', 'Filler'], 0, 'Deck'); g.attack(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Other', 'Plain']); g.say('Other', 'Plain'); g.settle('Belt')
  assert.deepEqual(g.data.table.filter(c => g.data.prints[c.print].name === 'Belt').map(c => g.data.prints[g.data.table.find(q => q.id === c.on)!.print].name).toSorted(), ['Other', 'Plain', 'Third'])
})

test('one that discards a Tool leaves the Stadium where it is', t => {
  const g = match(t, ['Hammer'], ['Plain'], { a: ['Fire Energy'], b: ['Belt'] }, ['Hall']); decks(g); g.play('Hall'); g.attack(); g.settle('Belt'); assert.ok(!g.card('Belt', 1)); assert.equal(Object.values(g.data.shared).flat().length, 1)
})

test('one of two kinds of Energy is paid: it decides who is hurt, and too little of both does nothing', t => {
  const fire = match(t, ['Finisher'], ['Plain', 'Other'], { a: many('Fire Energy', 2) }); decks(fire); fire.attack(); fire.settle(); assert.deepEqual([fire.left('Plain', 1), fire.left('Other', 1), fire.discard().length], [100, 0, 2])
  const water = match(t, ['Finisher'], ['Plain', 'Other'], { a: many('Water Energy', 2) }); decks(water); water.attack(); water.say('Choice 2'); water.settle('Other'); assert.deepEqual([water.left('Plain', 1), water.left('Other', 1), water.discard().length], [0, 100, 2])
  const none = match(t, ['Finisher'], ['Plain', 'Other'], { a: ['Fire Energy', 'Water Energy'] }); decks(none); none.attack(); none.settle(); assert.deepEqual([none.left('Plain', 1), none.left('Other', 1)], [0, 0])
})
test('a Basic from the hand of the other player comes to their Active Spot', t => {
  const g = match(t, ['Puller'], ['Plain'], { a: ['Fire Energy'] }); decks(g); g.give(['Other', 'Snack'], 1); g.attack(); g.settle('Other'); assert.ok(g.card('Other', 1)); assert.ok(g.card('Plain', 1)); const spots = ['Other', 'Plain'].map(n => g.slot(n, 1)); assert.match(JSON.stringify(spots[0]), /active/i); assert.doesNotMatch(JSON.stringify(spots[1]), /active/i)
})
test('both players get a Basic back on their own Bench', t => {
  const g = match(t, ['Raiser'], ['Plain'], { a: ['Fire Energy'] }); decks(g); g.give(['Other', 'Snack'], 0, g.game.rules.discard!); g.give(['Third', 'Grown'], 1, g.game.rules.discard!); g.attack(); g.settle()
  assert.ok(g.card('Other', 0)); assert.ok(g.card('Third', 1)); assert.ok(!g.card('Grown', 1))
})
test('a Special Energy goes back into the deck of its player, but only with heads', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Unwinder'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy', 'Odd Energy'] }, [], [heads]); decks(g); g.attack(); g.settle()
    assert.equal(!!g.card('Odd Energy', 1), !heads); assert.ok(g.card('Fire Energy', 1)); assert.equal(g.pile(1, 'Deck').includes('Odd Energy') || g.hand2(1).includes('Odd Energy'), heads)
  }
})
test('one counter for each heads is removed', t => {
  const g = match(t, ['Nurse', 'Other'], ['Plain'], { a: ['Fire Energy'] }, [], [true, false, true]); decks(g); g.card('Nurse').counters.white = 3; g.card('Other').counters.white = 3; g.attack(); g.settle('Other'); assert.equal(g.left('Nurse', 0) + g.left('Other', 0), 40)
})
test('both players end with four cards', t => {
  const g = match(t, ['Evener'], ['Plain'], { a: ['Fire Energy'] }); decks(g); g.give(many('Snack', 6)); g.attack(); g.say('Snack', 'Snack'); assert.equal(g.hand2().length, 4); assert.equal(g.hand2(1).length, 5, 'four, and the draw of the next turn')
})
test('whoever is Active after the switch gets the conditions', t => {
  for (const swap of [true, false]) { const g = match(t, ['Smoker'], ['Plain', 'Other'], { a: ['Fire Energy'] }, [], [false]); decks(g); g.attack(); if (swap) g.settle('Other'); else { g.say('No'); g.settle() } assert.deepEqual([!!Object.keys(g.card('Plain', 1).counters).length, !!Object.keys(g.card('Other', 1).counters).length], [!swap, swap]) }
})
test('one Pokémon for each Energy', t => {
  const g = match(t, ['Fetcher'], ['Plain'], { a: many('Fire Energy', 2) }); decks(g); g.give(['Snack'], 0, 'Deck'); const had = g.hand2().length; g.attack(); g.say('Filler', 'Filler'); assert.equal(g.hand2().length, had + 2)
})
test('as many Energy cards as cards that were put on the deck', t => {
  const g = match(t, ['Trader'], ['Plain'], { a: ['Fire Energy'] }); decks(g); g.give(many('Water Energy', 4), 0, 'Deck'); g.give(many('Snack', 2)); g.attack(); g.say('Snack', 'Snack'); g.say('Water Energy', 'Water Energy'); assert.deepEqual([g.hand2().filter(n => n === 'Water Energy').length, g.hand2().includes('Snack')], [2, false])
})

test('a power that needs one of its own name on the Bench', t => {
  const alone = match(t, ['Watcher', 'Other'], ['Plain']); decks(alone); alone.use('Watcher'); assert.equal(alone.asked(), null)
  const two = match(t, ['Watcher', 'Watcher'], ['Plain']); decks(two); two.use('Watcher'); two.say('Use it'); assert.deepEqual(two.q()!.cards!.map(c => c.front.name), ['Filler']); assert.equal(two.pile(1, 'Deck').length, 9)
})
test('a Stadium of the same name cannot be put on the one in play', t => {
  const g = match(t, ['Caster'], ['Plain'], { a: ['Fire Energy'] }, ['Hall']); decks(g); g.give(['Hall', 'Court'], 0, 'Deck'); g.play('Hall'); g.attack(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Court'])
})
test('a Stadium that helps both players helps the other one as well', t => {
  const g = match(t, ['Grand-EX'], ['Digit'], { b: ['Fire Energy'] }, ['Dome']); decks(g); g.play('Dome'); g.pass(); g.attack(undefined, 1); assert.equal(g.left('Grand-EX', 0), 60)
})
