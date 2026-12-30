import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Weakling: mon('[C] Poke: 10 damage.'), Hard: mon('[C] Bash: 70 damage.'), Resenter: mon("Poke-Power: Grudge Shell. Once during your opponent's turn, if Resenter would be Knocked Out by damage from an attack, you may put 4 damage counters on the Attacking Pokemon and each of your opponent's Pokemon that has the same name as the Attacking Pokemon."), Mover: mon("Poke-Power: Calm Shift. Once during your turn, if Mover is on your Bench, you may choose 1 Special Condition from 1 of your Active Pokemon and remove that Special Condition. Then, 1 of the Defending Pokemon is now affected by that Special Condition that you chose."), Hopper: mon('[C] Hop: 100 damage. Switch this Pokemon with 1 of your Benched Pokemon.'), Diver: mon('[C] Dive: 100 damage. Shuffle this Pokemon and all cards attached to it into your deck.'),
  Shifter: mon("Ability: Shift. Once during your turn (before your attack), you may choose a Stage 1 Pokemon, except any Mirage, from your discard pile. If you do, discard this Pokemon and all attached cards, and put the chosen Pokemon in its place. | [C] Nudge: 10 damage.", { HP: '100' }),
  Drifter: mon("Ability: Drift. Once during your turn (before your attack), you may search your deck for Blimp, put this Pokemon and all cards attached to it in the Lost Zone, and put that Blimp in its place. Then, shuffle your deck. | [C] Nudge: 10 damage."),
  Blimp: mon('[C] Float: 20 damage.', { Stage: 'Stage 1 - Plain' }),
  Plainer: mon(undefined, { Stage: 'Stage 1 - Plain' }), Mirage: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Brute: mon('[C] Smash: 200 damage.'), Wisher: mon("Poke-Power: Last Request. Once during your opponent's turn, if Wisher would be Knocked Out by damage from an attack, you may search your deck for any 1 card and put it into your hand. Shuffle your deck afterward."), Fainter: mon("Poke-Power: Ghost Reflex. Once during your opponent's turn, if Fainter would be Knocked Out by damage from an attack, you may flip a coin. If heads, the Attacking Pokemon is Knocked Out."),
  Freebie: mon('[-] Slap: 70 damage.'),
  Skunker: mon("Poke-Power: Stink Out. Once during your turn (before your attack), when you play this Pokemon from your hand to evolve 1 of your Active Pokemon, you may choose 1 of the Defending Pokemon. If that Pokemon tries to attack during your opponent's next turn, that attack does nothing. (If the Defending Pokemon is no longer your opponent's Active Pokemon, this effect ends.)", { Stage: 'Stage 1 - Plain' }),
  'Fire Energy': energy,
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }, coins: boolean[] = [true], hand: string[] = []) => { const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]; return g }
type G = ReturnType<typeof start>
/** Uses the Ability of this name, and answers what it asks: `yes` for a "may", and the cards `names` in turn. */
const use = (g: G, n: string, yes = true, ...names: string[]) => {
  g.a.do({ do: 'ability', id: g.card(n).id }); let picks = [...names]
  for (let k = 0; k < 4 && g.q(); k++) {
    const q = g.q()!
    if (q.cards) { g.pick(...picks.splice(0)); continue }
    const c = q.choices.find(c => (yes ? c.port !== 'no' : c.port === 'no'))
    if (c) g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }); else break
  }
  return g
}
const discard = (g: G, seat: number) => g.data.seats[seat].piles.Discard ?? []
const name = (g: G, c: { print: number }) => g.data.prints[c.print].name
const put = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] })), zone, 'x')
/** The Lost Zone of the match, which the test board does not have yet. */
const lost = (g: G) => { const { zones } = g.room.game.rules; if (!zones.some(z => z.label === 'Lost Zone')) zones.push({ ...zones.find(z => z.key === g.room.game.rules.discard)!, key: 'Lost Zone', label: 'Lost Zone' }); for (const seat of [0, 1]) g.data.seats[seat].piles['Lost Zone'] = []; return g.data.seats[0].piles['Lost Zone'] ?? [] }

test('a Stage 1 Pokemon from the discard pile takes the place of this one, and this one is discarded with its cards', t => {
  const g = start(t, ['Shifter', 'Plain'], ['Plain']); put(g, 0, 'Discard', ['Plainer'])
  use(g, 'Shifter', true, 'Plainer')
  assert.ok(g.card('Plainer'), 'the Stage 1 Pokemon is in play'); assert.equal(g.card('Shifter'), undefined, 'this one is gone')
  assert.ok(discard(g, 0).some(c => name(g, c) === 'Shifter'), 'and it is in the discard pile')
})

test('a Stage 1 Pokemon named in the exception is not offered, and nothing happens without a choice', t => {
  const g = start(t, ['Shifter', 'Plain'], ['Plain']); put(g, 0, 'Discard', ['Mirage'])
  g.a.do({ do: 'ability', id: g.card('Shifter').id }); assert.equal(g.q()?.hint, 'Do you use it?'); g.a.do({ do: 'answer', step: g.q()!.step, port: 'power', value: 0 })
  assert.equal(g.q()?.cards, undefined, 'the only card in the discard pile is excepted, so there is no choice to make')
  assert.ok(g.card('Shifter'), 'this one stays'); assert.equal(g.card('Mirage'), undefined)
})

test('declining the "may" keeps this Pokemon in play', t => {
  const g = start(t, ['Shifter', 'Plain'], ['Plain']); put(g, 0, 'Discard', ['Plainer'])
  use(g, 'Shifter', false)
  assert.ok(g.card('Shifter'), 'still in play'); assert.equal(g.card('Plainer'), undefined)
})

test('a Pokemon that the lost-zone search does not find leaves this one in play, and the ability is used up', t => {
  const g = start(t, ['Drifter', 'Plain'], ['Plain']); const zone = lost(g)
  use(g, 'Drifter', true); assert.ok(g.card('Drifter'), 'nothing to find, so it stays'); assert.equal(zone.length, 0)
  put(g, 0, 'Deck', ['Blimp']); g.a.do({ do: 'ability', id: g.card('Drifter').id }); assert.equal(g.q(), undefined, 'used up for this turn, even though nothing was found')
  assert.equal(g.card('Blimp'), undefined)
})

test('the search for the Pokemon puts this one in the Lost Zone with its cards, and the found one takes its place', t => {
  const g = start(t, ['Drifter', 'Plain'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); const zone = lost(g); put(g, 0, 'Deck', ['Blimp'])
  use(g, 'Drifter', true, 'Blimp')
  assert.ok(g.card('Blimp'), 'the one found is in play'); assert.equal(g.card('Drifter'), undefined, 'this one is gone')
  assert.ok(zone.some(c => name(g, c) === 'Drifter'), 'to the Lost Zone'); assert.equal(g.data.table.filter(c => c.holder === 0 && c.on && name(g, c) === 'Fire Energy').length, 0, 'its Energy went along')
})

/** Ann attacks with the attack of this name, and Bob's questions are left for `react`. */
const swing = (g: G, name: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(g.a); if (q) { const c = q.choices.find(c => c.label.startsWith(name))!; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } }
/** Bob answers what his Pokemon asks: `yes` for a "may". */
const react = (g: G, yes = true) => { for (let k = 0; k < 3; k++) { const q = g.q(g.b); if (!q) break; const c = q.choices.find(c => (yes ? c.port !== 'no' : c.port === 'no')); if (!c) break; g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } }

test("Ghost Reflex knocks out the attacker on heads, and not on tails, when this Pokemon is knocked out by an attack", t => {
  for (const [coin, gone] of [[true, true], [false, false]] as const) {
    const g = start(t, ['Brute'], ['Fainter'], FIRE, [coin]); swing(g, 'Smash'); react(g)
    assert.equal(g.card('Fainter', 1), undefined, 'Fainter is knocked out either way'); assert.equal(!g.card('Brute'), gone, `heads ${coin}`)
  }
})

test("Ghost Reflex does nothing when this Pokemon survives, and when the player declines", t => {
  const g = start(t, ['Hard'], ['Fainter'], FIRE, [true]); swing(g, 'Bash')
  assert.ok(g.card('Fainter', 1)); assert.equal(g.q(g.b), undefined, 'no question for Bob'); assert.ok(g.card('Hard'))
  const d = start(t, ['Brute'], ['Fainter'], FIRE, [true]); swing(d, 'Smash'); react(d, false)
  assert.ok(d.card('Brute'), 'declined, so the attacker stays')
})

test('Last Request searches the deck for any card when this Pokemon would be Knocked Out by an attack, and only then', t => {
  const g = start(t, ['Brute'], ['Wisher'], FIRE, [true]); put(g, 1, 'Deck', ['Plain', 'Weakling']); const before = g.data.seats[1].piles.hand?.length ?? g.b.hand().length
  swing(g, 'Smash'); react(g); const q = g.q(g.b)
  if (q?.cards) g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards.find(c => c.ok && c.front.name === 'Weakling')!.id] })
  react(g)
  assert.equal(g.b.hand().length, before + 1, 'one card more in hand'); assert.equal(g.b.hand().at(-1)?.front.name, 'Weakling', 'the card chosen, not the top one')
  assert.ok(!g.card('Wisher', 1), 'and Wisher is knocked out')
  const h = start(t, ['Hard'], ['Wisher'], FIRE, [true]); put(h, 1, 'Deck', ['Plain']); swing(h, 'Bash'); assert.equal(h.q(h.b), undefined, 'not when it survives')
  const d = start(t, ['Brute'], ['Wisher'], FIRE, [true]); put(d, 1, 'Deck', ['Plain']); swing(d, 'Smash'); react(d, false); assert.equal(d.b.hand().length, 0, 'declined: nothing is searched')
})

test('Ghost Reflex knocks out an attacker that switched back to the Bench, and one that went to the deck is not knocked out', t => {
  const g = start(t, ['Hopper', 'Plain'], ['Fainter', 'Plain'], FIRE, [true]); swing(g, 'Hop'); react(g)
  assert.equal(g.card('Fainter', 1), undefined, 'the Fainter is knocked out')
  const q = g.q(g.a); if (q?.choices) g.a.do({ do: 'answer', step: q.step, port: q.choices[0].port, value: q.choices[0].value })
  assert.equal(g.card('Hopper'), undefined, 'the attacker that went to the Bench is knocked out too')
  assert.ok(discard(g, 0).some(c => name(g, c) === 'Hopper'), 'it is in the discard pile')
  const h = start(t, ['Diver', 'Plain'], ['Fainter', 'Plain'], FIRE, [true]); swing(h, 'Dive'); react(h)
  assert.equal(h.card('Fainter', 1), undefined, 'the Fainter is knocked out'); assert.ok(!h.card('Diver', 0), 'the attacker is in the deck, so nothing happens to it')
  assert.ok(h.data.seats[0].piles.Deck?.some(c => h.data.prints[c.print].name === 'Diver'), 'and it is in the deck')
})

/** Damage counters on each Pokemon of this seat with this name, in play. */
const counted = (g: G, seat: number, n: string) => g.data.table.filter(c => c.holder === seat && name(g, c) === n && !c.on).map(c => c.counters.white ?? 0)

test('Grudge Shell puts 4 damage counters on the attacker and on its namesakes of the other player, and only then', t => {
  const g = start(t, ['Brute', 'Brute', 'Plain'], ['Resenter'], FIRE, [true]); swing(g, 'Smash'); react(g)
  assert.equal(g.card('Resenter', 1), undefined, 'the Resenter is knocked out')
  assert.deepEqual(counted(g, 0, 'Brute').sort(), [4, 4], 'the attacker and its namesake get 4 counters each'); assert.equal(counted(g, 0, 'Plain')[0] ?? 0, 0, 'others are not hit')
  const h = start(t, ['Brute', 'Plain'], ['Resenter'], FIRE, [true]); swing(h, 'Smash'); react(h, false)
  assert.deepEqual(counted(h, 0, 'Brute'), [0], 'declined, so nothing is placed'); assert.ok(h.card('Brute'))
  const k = start(t, ['Hard', 'Plain'], ['Resenter'], FIRE, [true]); swing(k, 'Bash'); assert.equal(k.q(k.b), undefined, 'a Resenter that survives asks nothing')
})

/** The Special Conditions on a Pokemon, as the counters that stand for them. */
const conditions = (c: { counters: Record<string, number> }) => Object.keys(c.counters).filter(k => c.counters[k] > 0).sort()

test("Calm Shift moves a Special Condition of this player's Active Pokemon to the Defending Pokemon, only from the Bench", t => {
  const g = start(t, ['Plain', 'Mover'], ['Plain'], FIRE, [true]); g.card('Plain').counters.red = 1
  use(g, 'Mover', true); assert.deepEqual(conditions(g.card('Plain', 0)), [], 'the condition is removed from the Active Pokemon')
  assert.deepEqual(conditions(g.card('Plain', 1)), ['red'], 'and now affects the Defending Pokemon')
  const h = start(t, ['Mover', 'Plain'], ['Plain'], FIRE, [true]); h.card('Plain').counters.red = 1
  use(h, 'Mover', true); assert.deepEqual(conditions(h.card('Plain', 0)), ['red'], 'Mover is in the Active Spot, so nothing moves')
  const d = start(t, ['Plain', 'Mover'], ['Plain'], FIRE, [true]); d.card('Plain').counters.red = 1
  use(d, 'Mover', false); assert.deepEqual(conditions(d.card('Plain', 0)), ['red'], 'declined, so nothing moves')
})

/** Evolves this player's Active Pokemon into Skunker from the hand, and answers the questions that come with it with `yes`. */
const evolve = (g: G, yes = true) => {
  g.card('Plain', 0).since = 1
  g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Skunker')!.id, on: g.card('Plain', 0).id })
  for (let k = 0; k < 3 && g.q(); k++) { const q = g.q()!; const c = q.choices?.find(c => (yes ? c.port !== 'no' : c.port === 'no')); if (!c) break; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  return g
}
/** Bob attacks with the attack of this name on his turn. */
const bobSwing = (g: G, name: string) => { g.b.do({ do: 'attack' }); const q = g.q(g.b); if (q?.choices) { const c = q.choices.find(c => c.label.startsWith(name)); if (c) g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } return g }

test("Stink Out makes the Defending Pokemon's attack do nothing on the opponent's next turn, when Skunker evolves an Active Pokemon", t => {
  const g = start(t, ['Plain'], ['Hard'], FIRE, [true], ['Skunker']); evolve(g, true)
  assert.ok(g.card('Skunker'), 'evolved'); g.a.do({ do: 'turnto', by: 1 })
  bobSwing(g, 'Bash'); assert.equal(g.card('Skunker', 0)?.counters.white ?? 0, 0, 'the attack did nothing, so no damage')
})

test("Stink Out does nothing when declined, and the Defending Pokemon's attack goes on as usual", t => {
  const g = start(t, ['Plain'], ['Hard'], FIRE, [true], ['Skunker']); evolve(g, false)
  g.a.do({ do: 'turnto', by: 1 }); bobSwing(g, 'Bash')
  assert.ok((g.card('Skunker', 0)?.counters.white ?? 0) > 0, 'the attack hit, so damage is placed')
})

test("Stink Out ends when the Defending Pokemon is no longer the opponent's Active Pokemon", t => {
  const g = start(t, ['Plain'], ['Hard', 'Freebie'], FIRE, [true], ['Skunker']); evolve(g, true)
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'retreat' })
  for (let k = 0; k < 3 && g.q(g.b); k++) { const q = g.q(g.b)!; if (q.cards) { g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards[0].id] }); continue } const c = q.choices?.find(c => c.port !== 'no'); if (!c) break; g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  bobSwing(g, 'Slap')
  assert.equal(g.card('Skunker', 0)?.counters.white ?? 0, 7, 'the new Active Pokemon attacks as usual: 70 damage is 7 counters')
})
