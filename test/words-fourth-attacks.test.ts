import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Filler: mon(),
  Evolved: { Stage: 'Stage 1 - Plain', HP: '200', Type: 'Fire', Text: '' },
  'Fire Energy': { Stage: 'Energy' },
  Belt: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Look at this.' },
  Plunderer: mon("[C] Plunder: 10 damage. Before doing damage, discard any Trainer cards attached to the Defending Pokemon."),
  Strip: mon("[C] Strip: 10 damage. Before doing damage, discard any Pokemon Tool cards attached to the Defending Pokemon."),
  Searcher: mon("[C] Search: Search your deck for any 1 card and put it into your hand. Shuffle your deck afterward."),
  Breaker: mon('[P][C] Breaking Impact: Choose 1 of your opponent\'s Pokemon. This attack does 10 damage for each [C] Energy in that Pokemon\'s Retreat Cost to that Pokemon (after applying effects to the Retreat Cost). (Don\'t apply Weakness and Resistance for Benched Pokemon.)'),
  Three: mon('', { 'Retreat Cost': '3' }), Two: mon('', { 'Retreat Cost': '2' }),
  Sunner: mon('[C] Sun Soak: Flip a coin. If heads, remove all damage counters from this Pokemon, search your deck for an Evolution card that evolves from this Pokemon, and put it onto this Pokemon. (This counts as evolving this Pokemon.) Shuffle your deck afterward.'),
  Sunnier: { Stage: 'Stage 1 - Sunner', HP: '200', Type: 'Fire', Text: '' },
  Heartfin: mon("[C] Rendezvous: Reveal the top card of your deck and put it into your hand. If that card is a Pokemon, draw 2 cards."),
  Octo: mon("[W][W] Octazooka: 40 damage. Any time the Defending Pokemon tries to attack, your opponent flips a coin. If tails, that attack does nothing. (If the Defending Pokemon is no longer your opponent's Active Pokemon, this effect ends.)"),
  Tap: mon('[C] Tap: 10 damage.'),
  Night: mon("[P][P][C] Night Spin: 50 damage. Prevent all effects of an attack, including damage, done to this Pokemon by your opponent's Pokemon that has 2 or less Energy attached to it during your opponent's next turn."),
  'Psychic Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Charger: mon("[F][C][C][C] Charge Through: 60+ damage. You may do 60 damage plus 40 more damage and 40 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) If you do, this Pokemon does 40 damage to itself.", { HP: '300' }),
  Volt: mon("[L][L][C] Voltage Shoot: Discard 2 [L] Energy cards from your hand and choose 1 of your opponent's Pokemon. This attack does 80 to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  'Lightning Energy': { Stage: 'Energy' },
  Needle: mon("[G] Shoot Needle: Flip 2 coins. For each heads, choose 1 of your opponent's Pokemon and this attack does 10 damage to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) (You can choose the same Pokemon more than once, but you can't do more than 10 damage to that Pokemon in this way.)"),
  Drum: mon("[R][R][C] Flame Drum: 80 damage. If Cub isn't anywhere under this Pokemon, discard 2 Energy cards from your hand. (If you can't discard 2 Energy cards from your hand, this attack does nothing.)"),
  Baleful: mon("[C] Baleful Wind: Choose a card from your opponent's hand without looking and discard it. If you discarded a Trainer, Supporter, or Stadium card, choose 1 more card from your opponent's hand without looking and discard it."),
  Lonely: mon('[P][C] Loneliness: 30+ damage. You may show your hand to your opponent. If you do and if you don\'t have any Pokemon in your hand, this attack does 30 damage plus 30 more damage.'),
  Eggo: mon('[F][F][C][C] Super Eggsplosion: 50x damage. Discard as many Energy cards as you like attached to your Pokemon. For each Energy card you discarded, flip a coin. This attack does 50 damage times the number of heads.'),
  Grudgekin: mon('[P] Darkness Switch: Discard an Energy card attached to Grudgekin, and then switch all damage counters on Grudgekin with those on the Defending Pokemon. (If an effect of this attack is prevented, this attack does nothing.)'),
  Hand: mon("[C] Hand: If any of your opponent's Active Pokemon are Evolved Pokemon, search your deck for any 1 card and put it into your hand. Shuffle your deck afterward."),
}

/** The attacker uses the attack, choosing the attack if asked. */
const start = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  let q = g.q(); if (q?.choices?.[0]?.port === 'attack') { g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }); q = g.q() }
  return q
}
/** Uses the attack and answers a may-question with `yes`. */
const attack = (g: ReturnType<typeof match>, yes: boolean) => { const q = start(g); if (q && q.choices?.some((c: { port: string }) => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: yes ? 'yes' : 'no' }) }
const toolOn = (g: ReturnType<typeof match>, seat: number) => g.data.table.some(c => g.data.prints[c.print].name === 'Belt' && c.holder === seat && c.on !== undefined)
const stepsOf = (l: object) => (l as { steps: unknown }).steps
/** Puts cards into a seat's deck, as the search of an attack needs. */
const fill = (g: ReturnType<typeof match>, seat: number, n: number) => g.room.game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')

test('discarding any Trainer cards attached to the Defending Pokemon happens before damage', t => {
  const g = match(t, cards, ['Plunderer'], ['Plain'], { a: ['Fire Energy'], b: ['Belt'] })
  assert.equal(toolOn(g, 1), true)
  start(g)
  assert.equal(toolOn(g, 1), false, 'the Tool is discarded')
  assert.equal(g.harm('Plain'), 10)
})

test('a Defending Pokemon without a Tool takes the damage and nothing else happens', t => {
  const g = match(t, cards, ['Strip'], ['Plain'], { a: ['Fire Energy'] })
  start(g)
  assert.equal(g.harm('Plain'), 10)
})

test('any Pokemon Tool cards before damage read the same as all of them', () => {
  const [any] = readPokemon({ name: 'Strip', hp: '200', text: cards.Strip.Text })
  const [all] = readPokemon({ name: 'Plunder', hp: '200', text: "[C] Plunder: 10 damage. Before doing damage, discard all Pokemon Tool cards attached to the Defending Pokemon." })
  assert.equal(any.kind, 'attack')
  assert.deepEqual(stepsOf(any), stepsOf(all))
  assert.deepEqual(stepsOf(any), [{ do: 'strip', take: [{ n: 'all', of: [{ is: 'tool' }] }], from: { who: 'defending' }, first: true }])
})

test('a search for any card of the deck works, and the attacker gets it into the hand', t => {
  const g = match(t, cards, ['Searcher'], ['Plain'], { a: ['Fire Energy'] })
  fill(g, 0, 3)
  const before = g.a.hand().length
  start(g)
  const q = g.q(); if (q?.cards) g.pick('Filler')
  assert.equal(g.a.hand().length - before, 1)
})

test('when the opponent Active Pokemon is an Evolved Pokemon, the search happens, otherwise not', t => {
  for (const [defender, extra] of [['Evolved', 1], ['Plain', 0]] as const) {
    const g = match(t, cards, ['Hand'], [defender], { a: ['Fire Energy'] })
    fill(g, 0, 3)
    const before = g.a.hand().length
    start(g)
    const q = g.q(); if (q?.cards) g.pick('Filler')
    assert.equal(g.a.hand().length - before, extra, defender)
  }
})

test('the wording with any of the Active Pokemon reads as a test of the Active Pokemon', () => {
  const [line] = readPokemon({ name: 'Hand', hp: '200', text: cards.Hand.Text })
  assert.equal(line.kind, 'attack')
  assert.deepEqual((stepsOf(line) as { test: unknown }[])[0].test, { on: { side: 'opponent', at: 'active' }, is: [{ is: 'pokemon', stage: 'evolution' }] })
})

test('damage for each Energy in the Retreat Cost of the chosen Pokemon, to that Pokemon', t => {
  const g = match(t, cards, ['Breaker'], ['Three', 'Two'], { a: ['Fire Energy', 'Fire Energy'] })
  start(g)
  g.pick('Two')
  assert.equal(g.harm('Two'), 20)
  assert.equal(g.harm('Three'), 0)
})

test('a coin that shows heads heals the attacker and evolves it from the deck, tails does neither', t => {
  for (const heads of [true, false]) {
    const g = match(t, cards, ['Sunner'], ['Plain'], { a: ['Fire Energy'] })
    g.room.game.add(0, [{ plugin: 'pokemon', name: 'Sunnier', set: '', faces: ['x'], fields: cards.Sunnier }], 'Deck', 'x')
    g.room.game.coin = () => heads
    g.card('Sunner', 0)!.counters.white = 3
    start(g)
    const q = g.q(); if (q?.cards) g.pick('Sunnier')
    assert.equal(g.card('Sunner', 0)?.counters.white ?? 0, heads ? 0 : 3)
    assert.equal(!!g.card('Sunnier', 0), heads)
  }
})

test('the top card goes to the hand, and when it is a Pokemon two more cards are drawn', t => {
  for (const [top, extra] of [['Plain', 3], ['Fire Energy', 1]] as const) {
    const g = match(t, cards, ['Heartfin'], ['Plain'], { a: ['Fire Energy'] })
    fill(g, 0, 4)
    g.room.game.add(0, [{ plugin: 'pokemon', name: top, set: '', faces: ['x'], fields: (cards as Record<string, Record<string, string>>)[top] }], 'Deck', 'x')
    const before = g.a.hand().length
    start(g)
    assert.equal(g.a.hand().length - before, extra, top)
  }
})

test('while the Defending Pokemon tries to attack, the opponent flips a coin, and tails stops that attack', t => {
  for (const heads of [false, true]) {
    const g = match(t, cards, ['Octo'], ['Tap'], { a: ['Water Energy', 'Water Energy'], b: ['Fire Energy'] })
    g.room.game.coin = () => heads
    start(g)
    for (let i = 0; i < 6 && g.data.turn.seat !== 1; i++) g.a.do({ do: 'turnto', by: 1 })
    g.room.game.coin = () => heads
    g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
    const q = g.q(g.b); if (q?.choices?.[0]?.port === 'attack') g.b.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value })
    assert.equal(g.harm('Octo', 0), heads ? 10 : 0, `heads ${heads}`)
  }
})

test('during the next turn, an attack from a Pokemon with 2 or less Energy does nothing to this Pokemon, one with more does damage', t => {
  for (const [energy, damage] of [[2, 0], [3, 10]] as const) {
    const g = match(t, cards, ['Night'], ['Tap'], { a: ['Psychic Energy', 'Psychic Energy', 'Fire Energy'], b: Array(energy).fill('Fire Energy') })
    start(g)
    for (let i = 0; i < 6 && g.data.turn.seat !== 1; i++) g.a.do({ do: 'turnto', by: 1 })
    g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
    const q = g.q(g.b); if (q?.choices?.[0]?.port === 'attack') g.b.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value })
    assert.equal(g.harm('Night', 0), damage, `energy ${energy}`)
  }
})

test('the Charge Through may: yes adds 40 and hits a chosen Benched Pokemon and the attacker, no is the plain 60', t => {
  for (const yes of [true, false]) {
    const g = match(t, cards, ['Charger'], ['Plain', 'Mate'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy'] })
    attack(g, yes)
    assert.equal(g.harm('Plain'), yes ? 100 : 60)
    assert.equal(g.harm('Mate'), yes ? 40 : 0)
    assert.equal(g.harm('Charger', 0), yes ? 40 : 0)
  }
})

test('Voltage Shoot discards 2 Lightning cards from the hand, then does 80 to the chosen Pokemon; with fewer than 2 it does nothing', t => {
  for (const [hand, damage] of [[2, 80], [1, 0]] as const) {
    const g = match(t, cards, ['Volt'], ['Plain', 'Mate'], { a: ['Lightning Energy', 'Lightning Energy'] }, Array(hand).fill('Lightning Energy'))
    const before = g.a.hand().filter(c => c.front.name === 'Lightning Energy').length
    start(g)
    const q = g.q(); if (q?.cards) g.pick('Mate')
    assert.equal(g.harm('Mate'), damage, `hand ${hand}`)
    assert.equal(g.a.hand().filter(c => c.front.name === 'Lightning Energy').length, hand === 2 ? before - 2 : before, `hand ${hand} cards`)
  }
})

test('Shoot Needle: each heads picks a Pokemon for 10, two heads must pick two different Pokemon, no heads does nothing', t => {
  for (const [coins, picks, expect] of [[[false, false], [], [0, 0]], [[true, false], ['Mate'], [0, 10]], [[true, true], ['Mate', 'Plain'], [10, 10]]] as const) {
    const g = match(t, cards, ['Needle'], ['Plain', 'Mate'], { a: ['Grass Energy', 'Grass Energy', 'Fire Energy'] })
    const left = [...coins]
    g.room.game.coin = () => left.shift() ?? false
    start(g)
    for (const name of picks) { const q = g.q(); if (q?.cards) g.pick(name) }
    assert.equal(g.harm('Plain'), expect[0], `plain ${coins}`)
    assert.equal(g.harm('Mate'), expect[1], `mate ${coins}`)
  }
})

test('Flame Drum discards 2 Energy from the hand for its 80 damage, and with fewer than 2 in hand it does nothing', t => {
  for (const [hand, damage] of [[2, 80], [1, 0]] as const) {
    const g = match(t, cards, ['Drum'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, Array(hand).fill('Fire Energy'))
    const before = g.a.hand().length
    start(g)
    assert.equal(g.harm('Plain'), damage, `hand ${hand}`)
    assert.equal(g.a.hand().length, hand === 2 ? before - 2 : before, `hand ${hand} cards`)
  }
})

test('Baleful Wind discards one card of the opponent hand, and a second one only after a Trainer, Supporter or Stadium', t => {
  for (const [trainer, discarded] of [[false, 1], [true, 2]] as const) {
    const g = match(t, cards, ['Baleful'], ['Plain'], { a: ['Fire Energy'], b: [] }, [])
    const pile = trainer ? ['Belt', 'Belt'] : Array(3).fill('Fire Energy')
    g.room.game.add(1, pile.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: (cards as Record<string, Record<string, string>>)[name] })), g.room.game.rules.deck, 'x')
    g.b.do({ do: 'draw', n: pile.length })
    const before = g.b.hand().length
    start(g)
    assert.equal(before - g.b.hand().length, discarded, `trainer ${trainer}`)
  }
})

test('Loneliness adds 30 only after showing a hand with no Pokemon in it', t => {
  for (const [pokemonInHand, expect] of [[false, 60], [true, 30]] as const) {
    const g = match(t, cards, ['Lonely'], ['Plain'], { a: ['Psychic Energy', 'Fire Energy'] }, pokemonInHand ? ['Plain'] : ['Fire Energy'])
    start(g)
    const q = g.q(); if (q?.choices?.some((c: { port: string }) => c.port === 'yes')) g.a.do({ do: 'answer', step: q.step, port: 'yes' })
    assert.equal(g.harm('Plain'), expect, `pokemon in hand ${pokemonInHand}`)
  }
})

test('Darkness Switch discards an Energy and swaps the damage counters of both Pokemon', t => {
  const g = match(t, cards, ['Grudgekin'], ['Plain'], { a: ['Psychic Energy', 'Fire Energy'] })
  g.card('Plain', 1).counters.white = 3
  start(g)
  g.pick('Psychic Energy')
  assert.equal(g.harm('Grudgekin', 0), 30, 'the counters move to the attacker')
  assert.equal(g.harm('Plain'), 0, 'the defender loses them')
})

test('Darkness Switch moves the attacker counters to an undamaged Defending Pokemon', t => {
  const g = match(t, cards, ['Grudgekin'], ['Plain'], { a: ['Psychic Energy', 'Fire Energy'] })
  g.card('Grudgekin', 0).counters.white = 2
  start(g)
  g.pick('Psychic Energy')
  assert.equal(g.harm('Grudgekin', 0), 0, 'the attacker is left with none')
  assert.equal(g.harm('Plain'), 20, 'the defender takes them')
})

test('Super Eggsplosion flips a coin for each Energy discarded and does 50 for each heads', t => {
  for (const [picked, heads, expect, left] of [[2, true, 100, 2], [2, false, 0, 2], [0, true, 0, 4]] as const) {
    const g = match(t, cards, ['Eggo'], ['Plain'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy'] })
    g.room.game.coin = () => heads
    start(g)
    g.pick(...Array.from({ length: picked }, () => 'Fire Energy'))
    assert.equal(g.harm('Plain'), expect, `discarded ${picked} heads ${heads}`)
    assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Fire Energy' && c.holder === 0).length, left)
  }
})
