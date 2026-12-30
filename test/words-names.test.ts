import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Colorless', Text, ...more })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Plix: mon(), Vorn: mon(), Tibb: mon(), 'Dark Tibb': mon(),
  Zib: mon('[C] Bloom: 10x damage. Does 10 damage times the number of cards with Zib in their names that you have in play (including this one).'),
  'Dark Zib': mon(),
  Spark: mon('[C] Mass: 10x damage. Does 10 damage times the total number of Plixes, Vorns, and Tibbs in play.'),
  'Zib I': mon("Poke-Power: Find. Once during your turn (before your attack), if you have Zib I, Zib [J], and Zib [K] on your Bench, you may draw a card. | [C] Tap: 10 damage.", { HP: '60' }),
  'Zib J': mon(), 'Zib K': mon(),
  'Nim One': mon("Poke-Power: Return. Once during your turn (before your attack), you may return 1 of your Pokemon with Nim in its name (other than Nim One) to your hand. | [C] Tap: 10 damage."),
  'Nim Two': mon(),
  Tarn: mon('Poke-Body: Aura. Each of your Plixes, Vorns, and Tarns has no Weakness. | [C] Tap: 10 damage.', { Weakness: 'Fire x2' }),
  Burn: mon('[C] Ember: 20 damage.', { Type: 'Fire' }),
  'Fire Energy': { Stage: 'Energy' },
  'Zib Quake': mon("[C] Quake: This attack does 10 damage to each Pokemon in play (both yours and your opponent's) (excluding any [D] Pokemon). (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Dar: mon(undefined, { Type: 'Darkness' }),
  'Zib Shell': mon("[C] Shell: This attack does 10 damage to each Pokemon (both yours and your opponent's) (excluding any this Pokemon). Don't apply Weakness and Resistance."),
  'Zib Muster': supporter("Search your hand or discard pile for a Pokemon with Team Quax in its name and put it onto your Bench. Treat the new Benched Pokemon as a Basic Pokemon. If it is a Stage 2 Pokemon, put 2 damage counters on that Pokemon."),
  Seed: mon(), 'Team Quax Basic': mon(), 'Team Quax Big': mon(undefined, { Stage: 'Stage 2 - Seed', HP: '150' }), 'Team Quax Small': mon(),
  'Zib Caller': mon('[C] Call: Search your deck for Pokemon that has Team Quax in its name, show up to 3 of them to your opponent, and put them into your hand. Shuffle your deck afterward.'),
  'Zib Evo': mon('[C] Raise: Search your deck for an Evolution card named Pip or Dark Pip and put it on this Pokemon. (This counts as evolving this Pokemon.) Shuffle your deck afterward.'),
  Pip: mon(undefined, { Stage: 'Stage 1 - Zib Evo' }), 'Dark Pip': mon(undefined, { Stage: 'Stage 1 - Zib Evo' }),
  'Zib Gull': mon('[C] Find: Search your deck for any Basic Pokemon or Evolution card not named Zib Gull. Show that card to your opponent, then put it into your hand. Shuffle your deck afterward.'),
  'Zib Singer': mon("Pokemon Power: Chorus. Whenever Zib Singer's attack damages the Defending Pokemon (after applying Weakness and Resistance), if there are more than 1 Plixes and Vorns in play (including your opponent's), that attack does 20 more damage (no matter how many heads you get). | [C] Sing: 10 damage.", { Type: 'Fire' }),
  Wettle: mon(undefined, { Type: 'Water', Weakness: 'Fire x2' }),
  'Zib Mirror': mon("[C] Mirror: 10+ damage. If 1 of your opponent's Pokemon in play has the same name as 1 of your Pokemon in play, this attack does 70 more damage."),
  'Zib Hush': mon('Ability: Hush. As long as this Pokemon is your Active Pokemon, ignore all Poke-Powers and Poke-Bodies other than Hush. | [C] Tap: 10 damage.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], more: { on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, more.on, more.hand ?? []), { game } = g.room, { rules } = game
  const who = (seat = 0) => (seat ? g.b : g.a)
  const add = (seat: number, names: string[], zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const hand = (seat = 0) => pile(HAND, seat).toSorted()
  const q = (seat = 0) => g.q(who(seat))
  const pick = (names: string[] = [], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, `no card to pick for seat ${seat}`); const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const choose = (label: string, seat = 0) => {
    const qq = q(seat); assert.ok(qq, `no question for ${label}`); const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`)
    who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const attack = (name: string, seat = 0) => {
    const v = who(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' }); const qq = q(seat); assert.ok(qq, 'no attack question')
    const c = qq.choices.find(o => o.label.includes(name)); assert.ok(c, `${name} is not offered among ${qq.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const use = (name: string, seat = 0) => {
    const v = who(seat); v.do({ do: 'ability', id: g.card(name, seat)!.id }); const qq = q(seat)
    if (qq?.choices.some(o => o.port === 'power' || o.port === 'ability' || o.label === 'Use it')) { const c = qq.choices.find(o => o.port === 'power' || o.port === 'ability') ?? qq.choices.find(o => o.label === 'Use it')!; v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const harm = (name: string, seat = 0) => (g.card(name, seat)?.counters.white ?? 0) * 10
  return { ...g, rules, add, pile, hand, q, pick, choose, attack, use, play, harm }
}

test('plural card names in counts and effects are matched to their cards', t => {
  const g = match(t, ['Spark', 'Plix'], ['Vorn', 'Tibb', 'Plain'], { on: { a: ['Fire Energy'] } })
  g.attack('Mass'); assert.ok(!g.q(), g.q()?.text); assert.equal(g.harm('Vorn', 1), 30)
})

test('a name list may include the card itself and keeps its own name when read', () => {
  const line = readPokemon({ name: 'Dark Tibb', hp: '100', text: "[C] Burst: 10x damage. Does 10 damage times the total number of Plixes, Vorns, and Dark Tibbs in play. Then, this attack does 10 damage to each Plix, Vorn, and Dark Tibb (even your own). Don't apply Weakness and Resistance." })[0]
  assert.equal(line.kind, 'attack')
  if (line.kind !== 'attack') return
  assert.deepEqual(line.steps[0], { do: 'base', n: { each: 10, per: { count: 'pokemon', which: { side: 'both', of: [{ is: 'pokemon', named: 'Plixes' }, { is: 'pokemon', named: 'Vorns' }, { is: 'pokemon', named: 'Dark Tibbs' }] } } } })
  assert.deepEqual(line.steps[1], { do: 'damage', n: 10, to: { side: 'both', pick: 'all', of: [{ is: 'pokemon', named: 'Plix' }, { is: 'pokemon', named: 'Vorn' }, { is: 'pokemon', named: 'Dark Tibb' }] } })
})

test('named groups give no Weakness, add damage by their names, and change Retreat Cost', t => {
  const guard = readPokemon({ name: 'Zib', hp: '100', text: 'Poke-Body: Guard. Each of your Plixes, Vorns, and Tibbs has no Weakness. | [C] Tap: 10 damage.' })[0]
  assert.equal(guard.kind, 'ability')
  if (guard.kind === 'ability') assert.deepEqual(guard.always, { rule: 'no weakness', on: { side: 'you', of: [{ is: 'pokemon', named: 'Plixes' }, { is: 'pokemon', named: 'Vorns' }, { is: 'pokemon', named: 'Tibbs' }] } })
  const boost = readPokemon({ name: 'Zib', hp: '100', text: 'Poke-Body: Boost. Your attacks by Plixes, Vorns, and Tibbs do 10 more damage to the Defending Pokemon. | [C] Tap: 10 damage.' })[0]
  assert.equal(boost.kind, 'ability')
  if (boost.kind === 'ability') assert.deepEqual(boost.always, { rule: 'deals more', on: { side: 'you', of: [{ is: 'pokemon', named: 'Plixes' }, { is: 'pokemon', named: 'Vorns' }, { is: 'pokemon', named: 'Tibbs' }] }, n: 10, to: { side: 'opponent', at: 'active' } })
  const bonds = readPokemon({ name: 'Zib', hp: '100', text: 'Poke-Body: Bonds. The Retreat Cost for Plixes, Vorns, and Tibbs is 0. | [C] Tap: 10 damage.' })[0]
  assert.equal(bonds.kind, 'ability')
  if (bonds.kind === 'ability') assert.deepEqual(bonds.always, { rule: 'retreat costs', on: { side: 'both', of: [{ is: 'pokemon', named: 'Plixes' }, { is: 'pokemon', named: 'Vorns' }, { is: 'pokemon', named: 'Tibbs' }] }, n: 0 })
  const g = match(t, ['Burn'], ['Tarn'], { on: { a: ['Fire Energy'] } }); g.attack('Ember'); assert.equal(g.harm('Tarn', 1), 20, 'Weakness does not count')
  const h = match(t, ['Zib Singer', 'Plix'], ['Wettle', 'Vorn'], { on: { a: ['Fire Energy'] } }); h.attack('Sing'); assert.equal(h.harm('Wettle', 1), 40, '20 after Weakness, then 20 more')
  const i = match(t, ['Zib Singer', 'Plix'], ['Wettle', 'Plain'], { on: { a: ['Fire Energy'] } }); i.attack('Sing'); assert.equal(i.harm('Wettle', 1), 20, 'not enough named Pokemon are in play')
})

test('a plural single name is not taken for a card name by the old count wording', () => {
  assert.equal(readPokemon({ name: 'Odd', hp: '100', text: '[C] Odd: 10x damage. Does 10 damage times the number of Plixes you have in play.' })[0].kind, 'manual')
})

test('cards with a title, including the card itself, are counted', t => {
  const line = readPokemon({ name: 'Zib', hp: '100', text: '[C] Bloom: 10x damage. Does 10 damage times the number of cards with Zib in their names that you have in play (including this one).' })[0]
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.kind === 'attack' && line.steps[0], { do: 'base', n: { each: 10, per: { count: 'pokemon', which: { side: 'you', pick: 'all', is: 'pokemon', titled: 'Zib' } } } })
  const g = match(t, ['Zib', 'Zib', 'Dark Zib'], ['Plain', 'Zib'], { on: { a: ['Fire Energy'] } })
  g.attack('Bloom'); assert.ok(!g.q(), g.q()?.text); assert.equal(g.harm('Plain', 1), 30, 'only your cards with the title count')
})

test('bracketed title names are matched by their plain names', t => {
  const line = readPokemon({ name: 'Zib I', hp: '60', text: 'Poke-Power: Find. Once during your turn (before your attack), if you have Zib I, Zib [J], and Zib [K] on your Bench, you may draw a card. | [C] Tap: 10 damage.' })[0]
  assert.equal(line.kind, 'ability')
  if (line.kind === 'ability') assert.deepEqual(line.needs, { both: [{ on: { who: 'this' }, at: 'bench' }, { onBench: ['Zib [J]', 'Zib [K]'] }] })
  const g = match(t, ['Plain', 'Zib I', 'Zib J', 'Zib K'], ['Plain']); g.add(0, ['Plix']); const before = g.hand().length
  g.use('Zib I'); assert.equal(g.hand().length, before + 1)
  const h = match(t, ['Plain', 'Zib I', 'Zib J'], ['Plain']); h.add(0, ['Plix']); const was = h.hand().length
  h.use('Zib I'); assert.equal(h.hand().length, was)
})

test('a return may leave out the card itself', t => {
  const g = match(t, ['Nim One', 'Nim Two'], ['Plain']); g.use('Nim One'); if (g.q()?.cards) g.pick(['Nim Two'])
  assert.deepEqual(g.hand(), ['Nim Two']); assert.ok(g.card('Nim One')); assert.ok(!g.card('Nim Two'))
})

test('a list of names can leave out the card itself and another kind of card', t => {
  const quake = match(t, ['Zib Quake', 'Plain'], ['Dar', 'Plain'], { on: { a: ['Fire Energy'] } })
  quake.attack('Quake'); assert.ok(!quake.q(), quake.q()?.text)
  assert.deepEqual([quake.harm('Zib Quake', 0), quake.harm('Plain', 0), quake.harm('Dar', 1), quake.harm('Plain', 1)], [10, 10, 0, 10])
  const shell = match(t, ['Zib Shell'], ['Plain', 'Zib Shell'], { on: { a: ['Fire Energy'] } })
  shell.attack('Shell'); assert.ok(!shell.q(), shell.q()?.text)
  assert.deepEqual([shell.harm('Zib Shell', 0), shell.harm('Plain', 1), shell.harm('Zib Shell', 1)], [0, 10, 0])
})

test('a search for Pokemon with a team in their names puts one onto the Bench as Basic, with counters for Stage 2', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Zib Muster', 'Team Quax Big'] })
  g.play('Zib Muster'); g.choose('Your hand'); if (g.q()?.cards) g.pick(['Team Quax Big'])
  assert.equal(g.slot('Team Quax Big', 0), 'bench'); assert.equal(g.harm('Team Quax Big', 0), 20)
  assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  const h = match(t, ['Plain'], ['Plain'], { hand: ['Zib Muster'] }); h.add(0, ['Team Quax Basic'], h.rules.discard!)
  h.play('Zib Muster'); h.choose('Your discard pile'); if (h.q()?.cards) h.pick(['Team Quax Basic'])
  assert.equal(h.slot('Team Quax Basic', 0), 'bench'); assert.equal(h.harm('Team Quax Basic', 0), 0)
})

test('an Evolution card named in a list can evolve this Pokemon', t => {
  const g = match(t, ['Zib Evo'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(0, ['Pip', 'Dark Pip', 'Plain'])
  g.attack('Raise'); g.pick(['Dark Pip'])
  assert.equal(g.slot('Dark Pip', 0), 'active'); assert.ok(g.card('Dark Pip')); assert.ok(!g.card('Dark Pip').under)
})

test('a search can leave out the card itself by name', t => {
  const g = match(t, ['Zib Gull'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(0, ['Zib Gull', 'Plix'])
  g.attack('Find'); if (g.q()?.cards) g.pick(['Plix'])
  assert.deepEqual(g.hand(), ['Plix']); assert.ok(g.pile('Deck').includes('Zib Gull'))
})

test('showing up to three cards with a title takes them to the hand', t => {
  const g = match(t, ['Zib Caller'], ['Plain'], { on: { a: ['Fire Energy'] } })
  g.add(0, ['Team Quax Basic', 'Team Quax Big', 'Team Quax Small', 'Plain'])
  g.attack('Call'); assert.ok(g.q()?.cards, 'the cards are shown to the opponent'); g.pick(['Team Quax Basic', 'Team Quax Small'])
  assert.deepEqual(g.hand(), ['Team Quax Basic', 'Team Quax Small'])
})

test('a card can leave Poke-Powers and Poke-Bodies out by name', () => {
  const line = readPokemon({ name: 'Zib Hush', hp: '100', text: 'Ability: Hush. As long as this Pokemon is your Active Pokemon, ignore all Poke-Powers and Poke-Bodies other than Hush. | [C] Tap: 10 damage.' })[0]
  assert.equal(line.kind, 'ability')
  if (line.kind === 'ability') {
    assert.deepEqual(line.needs, { on: { who: 'this' }, at: 'active' })
    assert.deepEqual(line.always, { rule: 'no abilities', on: { side: 'both' }, labels: ['Poke-Power', 'Poke-Body'], but: 'Hush' })
  }
})

test('the same name in play is a condition', t => {
  const line = readPokemon({ name: 'Zib Mirror', hp: '100', text: "[C] Mirror: 10+ damage. If 1 of your opponent's Pokemon in play has the same name as 1 of your Pokemon in play, this attack does 70 more damage." })[0]
  assert.equal(line.kind, 'attack')
  if (line.kind === 'attack') assert.deepEqual(line.steps[0], { do: 'if', test: { sharedName: [{ side: 'opponent' }, { side: 'you' }] }, steps: [{ do: 'more', n: 70 }] })
  const same = match(t, ['Zib Mirror', 'Plain'], ['Plain'], { on: { a: ['Fire Energy'] } }); same.attack('Mirror'); assert.equal(same.harm('Plain', 1), 80)
  const other = match(t, ['Zib Mirror', 'Plix'], ['Wettle'], { on: { a: ['Fire Energy'] } }); other.attack('Mirror'); assert.equal(other.harm('Wettle', 1), 10)
})
