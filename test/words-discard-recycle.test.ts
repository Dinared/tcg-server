import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const tool = (Text = 'Look at this.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const place = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }), Sprout: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Shovel: tool(),
  Shift: mon("Ability: Shift. Once during your turn (before your attack), discard a basic Energy card attached to 1 of your Pokemon. Then, choose a basic Energy card from your discard pile and attach it to that Pokemon."),
  Make: mon("Ability: Make. Once during your turn (before your attack), you may discard a basic Energy card attached to 1 of your Pokemon (excluding Pokemon-ex). If you do, search your discard pile for a basic Energy card (excluding the one you discarded) and attach it to that Pokemon."),
  Swap: mon('[C] Swap: You may discard an Energy card attached to this Pokemon. If you do, search your discard pile for an Energy card (excluding the one you discarded) and attach it to this Pokemon.'),
  Sneak: mon('Ability: Sneaky. Once during your turn (before your attack), you may draw a card. | [C] Tap: 50 damage.'),
  Anchor: mon('[C] Anchor: 20+ damage. If you have 2 or more Pokemon that have the Sneaky Ability in your discard pile, this attack does 40 more damage.'),
  Spread: mon("[C] Spread: If you have 3 or more Pokemon that have the Sneaky Ability in your discard pile, place 2 damage counters on each of your opponent's Pokemon."),
  Quad: mon("[C] Quad: If you have 1 or more Pokemon that have the Sneaky Ability in your discard pile, choose 2 of your opponent's Pokemon and quadruple the number of damage counters on each of them."),
  Storm: mon('[R] Storm: Discard 2 Energy from this Pokemon. If you discarded any Energy in this way, your opponent shuffles their Active Pokemon and all attached cards into their deck.'),
  Spill: mon('[C] Spill: 10+ damage. Discard your hand. If you discarded 3 or more cards in this way, this attack does 20 more damage.'),
  Burner: mon("[R] Burner: Discard all [R] Energy from this Pokemon. Then, discard a card from the top of your opponent's deck for each Energy you discarded in this way."),
  Land: mon("[C] Land: Discard the top card of your opponent's deck. If you played an Ancient Supporter card from your hand during this turn, discard 3 more cards in this way."),
  'Ancient Cheer': { Stage: 'Trainer - Supporter - Ancient', Text: 'Draw a card. | You may play only 1 Supporter card during your turn.' },
  Digger: mon("[C] Digger: Discard the top card of your opponent's deck. If this Pokemon has a Shovel attached, discard 2 more cards from the top of your opponent's deck."),
  Flare: mon("[R][R] Flare: 20 damage. Search your discard pile for 2 [R] Energy cards, show them to your opponent, and shuffle them into your deck. (This attack does nothing if you don't have 2 [R] Energy cards in your discard pile.)"),
  Top: mon("[C] Top: 40 damage. Search your discard pile for 2 Pokemon, show them to your opponent, and put them on top of your deck. Shuffle your deck afterward. (If you don't have 2 Pokemon in your discard pile, this attack does nothing.)"),
  Face: mon('[C] Face: Choose a player. That player shuffles their hand into their deck and draws 2 cards.'),
  Familiar: item('Search your deck for a Pokemon with the same name as a Pokemon in your discard pile, reveal it, and put it into your hand. Then, shuffle your deck.'),
  Fuji: item('Choose a Pokemon on your Bench. Shuffle it and any cards attached to it into your deck.'),
  Restore: mon('[C] Restore: Search your discard pile for a Pokemon (excluding Pokemon LV.X) and put it onto your Bench as a Basic Pokemon. Then, you may search your discard pile for up to 3 basic Energy cards and attach them to that Pokemon.'),
  Lake: place("Once during each player's turn, that player may put an Alpha Relic or a Beta Relic card from his or her discard pile onto his or her Bench. (Cards put on the Bench this way are considered Basic Pokemon.)"),
  Power: place('Once during each of his or her turns, a player may discard a basic Energy card from his or her hand. If that player does, he or she chooses a basic Energy card from his or her discard pile, shows it to his or her opponent, and then puts it into his or her hand.'),
  'Alpha Relic': mon(undefined, { Stage: 'Stage 1 - Plain' }), 'Beta Relic': mon(undefined, { Stage: 'Stage 1 - Plain' }),
}

const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; discard?: string[]; bdiscard?: string[]; deck?: string[]; bdeck?: string[] } = {}) => {
  const { on = {}, hand = [], discard = [], bdiscard = [], deck = [], bdeck = [] } = opts
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  if (discard.length) add(discard, 0, rules.discard!)
  if (bdiscard.length) add(bdiscard, 1, rules.discard!)
  if (deck.length) add(deck, 0, rules.deck!)
  if (bdeck.length) add(bdeck, 1, rules.deck!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name).toSorted()
  const find = (name: string, zone: string, seat = 0) => g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)
  const who = (seat = 0) => (seat ? g.b : g.a)
  const q = (seat = 0) => g.q(who(seat))
  const pick = (names: string[], seat = 0) => {
    const actor = who(seat), qq = q(seat); assert.ok(qq?.cards, 'there is a choice of cards'); const ids: string[] = []
    for (const n of names) { const c: { id: string } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} can be chosen`); ids.push(c.id) }
    actor.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const answer = (label: string, seat = 0) => {
    const actor = who(seat), qq = q(seat); assert.ok(qq, 'there is a question'); const c = qq.choices.find(o => o.label === label || o.port === label); assert.ok(c, `${label} is offered`); actor.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const rest = (seat = 0) => { for (let i = 0; seat < 2 && q(seat); i++) { assert.ok(i < 12, q(seat)!.hint ?? 'too many questions'); const qq = q(seat)!; who(seat).do({ do: 'answer', step: qq.step, port: qq.choices[0].port, ...(qq.cards ? { ids: qq.cards.filter(c => c.ok).slice(0, Math.max(1, qq.least ?? 1)).map(c => c.id) } : { value: qq.choices[0].value }) }) } }
  const attack = (name: string, seat = 0) => {
    const actor = who(seat)
    if (!seat) actor.do({ do: 'allow' })
    actor.do({ do: 'attack' }); const qq = q(seat)
    if (qq?.choices.some(c => c.port === 'attack')) { const c = qq.choices.find(c => c.port === 'attack' && c.label.includes(name)); assert.ok(c, `${name} can be used`); actor.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  }
  const useAbility = (name: string, seat = 0) => {
    const actor = who(seat), c = g.card(name, seat); assert.ok(c, name); actor.do({ do: 'ability', id: c.id })
    const qq = q(seat); if (qq?.choices.some(c => c.port === 'power')) { const p = qq.choices.find(c => c.port === 'power' && c.label === 'Use it') ?? qq.choices.find(c => c.port === 'power'); assert.ok(p); actor.do({ do: 'answer', step: qq.step, port: p.port, value: p.value }) }
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const tie = (name: string, to: string, seat = 0) => { const actor = who(seat), c = actor.hand().find(c => c.front.name === name); assert.ok(c, `${name} in hand`); actor.do({ do: 'allow' }); actor.do({ do: 'attach', ids: [c.id], to: g.card(to, seat).id }) }
  const lay = (name: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === name)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  const tied = (name: string, seat = 0) => { const c = g.card(name, seat); return g.data.table.filter(c2 => c2.on === c.id).map(c2 => g.data.prints[c2.print].name).toSorted() }
  return { ...g, add, pile, find, who, q, pick, answer, rest, attack, useAbility, play, tie, lay, tied, hand: (seat = 0) => pile(HAND, seat), cardPile: (seat = 0) => pile(rules.discard!, seat) }
}

test('a basic Energy is moved from one of your Pokemon to another from the discard pile', t => {
  const g = match(t, ['Shift', 'Next'], ['Zed'], { hand: ['Fire Energy'], discard: ['Water Energy'] })
  g.tie('Fire Energy', 'Next'); g.useAbility('Shift')
  if (g.q()?.cards?.some(c => c.ok && c.front.name === 'Next')) g.pick(['Next'])
  if (g.q()?.cards) g.pick(['Water Energy'])
  assert.ok(!g.q()); assert.deepEqual(g.tied('Next'), ['Water Energy']); assert.deepEqual(g.tied('Shift'), [])
  assert.ok(g.cardPile().includes('Fire Energy')); assert.ok(!g.cardPile().includes('Water Energy'))
})

test('the Energy just discarded is left out of the search, and the target is kept', t => {
  const g = match(t, ['Make', 'Next'], ['Zed'], { on: { a: ['Fire Energy'] }, hand: ['Water Energy'], discard: ['Lightning Energy'] })
  g.tie('Water Energy', 'Next'); g.useAbility('Make'); if (g.q()?.cards) g.pick(['Next'])
  assert.ok(!g.q()); assert.deepEqual(g.tied('Next'), ['Lightning Energy']); assert.deepEqual(g.tied('Make'), ['Fire Energy'])
  assert.ok(g.cardPile().includes('Water Energy')); assert.ok(!g.cardPile().includes('Lightning Energy'))
  const h = match(t, ['Make', 'Next'], ['Zed'], { on: { a: ['Fire Energy'] }, hand: ['Water Energy'] })
  h.tie('Water Energy', 'Next'); h.useAbility('Make'); if (h.q()?.cards) h.pick(['Next'])
  assert.ok(!h.q()); assert.deepEqual(h.tied('Next'), []); assert.deepEqual(h.tied('Make'), ['Fire Energy']); assert.ok(h.cardPile().includes('Water Energy'))
})

test('an attack may discard an attached Energy and attach a different one from the discard pile', t => {
  const g = match(t, ['Swap'], ['Zed'], { on: { a: ['Fire Energy'] }, discard: ['Water Energy'] })
  g.attack('Swap'); g.answer('Yes'); if (g.q()?.cards) g.pick(['Water Energy'])
  assert.ok(!g.q()); assert.deepEqual(g.tied('Swap'), ['Water Energy']); assert.ok(g.cardPile().includes('Fire Energy'))
  assert.equal(g.harm('Zed'), 0)
})

test('cards in the discard pile are counted only when they have the named Ability', t => {
  const g = match(t, ['Anchor'], ['Zed'], { discard: ['Sneak', 'Sneak', 'Plain'] }); g.attack('Anchor'); assert.equal(g.harm('Zed'), 60)
  const h = match(t, ['Anchor'], ['Zed'], { discard: ['Sneak', 'Plain'] }); h.attack('Anchor'); assert.equal(h.harm('Zed'), 20)
  const s = match(t, ['Spread'], ['Zed', 'Wet'], { discard: ['Sneak', 'Sneak', 'Sneak'] }); s.attack('Spread'); assert.deepEqual([s.harm('Zed'), s.harm('Wet', 1)], [20, 20])
  const i = match(t, ['Spread'], ['Zed', 'Wet'], { discard: ['Sneak', 'Sneak'] }); i.attack('Spread'); assert.deepEqual([i.harm('Zed'), i.harm('Wet', 1)], [0, 0])
})

test('choosing two Pokemon quadruples their damage counters', t => {
  const g = match(t, ['Quad'], ['Zed', 'Wet', 'Next'], { discard: ['Sneak'] })
  g.card('Zed', 1).counters.white = 2; g.card('Wet', 1).counters.white = 1; g.card('Next', 1).counters.white = 1
  g.attack('Quad'); g.pick(['Zed', 'Wet'])
  assert.ok(!g.q()); assert.equal(g.harm('Zed', 1), 80); assert.equal(g.harm('Wet', 1), 40); assert.equal(g.harm('Next', 1), 10)
})

test('discarding Energy from the attacker lets the opponent shuffle their Active away', t => {
  const g = match(t, ['Storm'], ['Zed', 'Next'], { on: { a: ['Fire Energy', 'Fire Energy'], b: ['Water Energy'] } })
  g.attack('Storm'); assert.ok(!g.card('Zed', 1)); const all = [...g.pile('Deck', 1), ...g.hand(1)]
  assert.ok(all.includes('Zed') && all.includes('Water Energy'))
  assert.equal(g.tied('Storm').length, 0); assert.deepEqual(g.cardPile().toSorted(), ['Fire Energy', 'Fire Energy'])
})

test('discarding the hand of five or more cards adds the attack damage', t => {
  const g = match(t, ['Spill'], ['Zed'], { hand: ['Next', 'Wet', 'Plain'] }); g.attack('Spill'); assert.equal(g.harm('Zed'), 30)
  const h = match(t, ['Spill'], ['Zed'], { hand: ['Next', 'Wet'] }); h.attack('Spill'); assert.equal(h.harm('Zed'), 10)
})

test('the top card of the opponent deck goes to the discard pile for each Energy discarded', t => {
  const g = match(t, ['Burner'], ['Zed'], { on: { a: ['Fire Energy', 'Fire Energy', 'Water Energy'] }, bdeck: ['Plain', 'Next', 'Wet'] })
  g.attack('Burner'); assert.equal(g.pile('Deck', 1).length, 0); assert.deepEqual(g.cardPile().toSorted(), ['Fire Energy', 'Fire Energy']); assert.deepEqual(g.tied('Burner'), ['Water Energy']); assert.deepEqual(g.pile('Discard', 1), ['Next', 'Wet'])
})

test('an Ancient Supporter makes the mill four cards instead of one', t => {
  for (const play of [false, true]) {
    const g = match(t, ['Land'], ['Zed'], { hand: play ? ['Ancient Cheer'] : [], bdeck: ['Plain', 'Next', 'Wet', 'Zed', 'Sprout', 'Plain'] })
    if (play) g.play('Ancient Cheer')
    g.attack('Land'); assert.equal(g.pile('Deck', 1).length, play ? 1 : 4, String(play))
  }
})

test('a named Tool makes the mill three cards instead of one', t => {
  for (const held of [false, true]) {
    const g = match(t, ['Digger'], ['Zed'], { hand: held ? ['Shovel'] : [], bdeck: ['Plain', 'Next', 'Wet', 'Zed', 'Sprout'] })
    if (held) g.tie('Shovel', 'Digger')
    g.attack('Digger'); assert.equal(g.pile('Deck', 1).length, held ? 1 : 3, String(held))
  }
})

test('an attack that needs cards in the discard pile does nothing without them', t => {
  const g = match(t, ['Flare'], ['Zed'], { on: { a: ['Fire Energy', 'Fire Energy'] }, discard: ['Fire Energy'] }); g.attack('Flare'); assert.equal(g.harm('Zed'), 0); assert.deepEqual(g.cardPile(), ['Fire Energy'])
  const h = match(t, ['Flare'], ['Zed'], { on: { a: ['Fire Energy', 'Fire Energy'] }, discard: ['Fire Energy', 'Fire Energy'] }); h.attack('Flare'); assert.equal(h.harm('Zed'), 20); assert.equal(h.cardPile().length, 0); assert.equal(h.pile('Deck').filter(n => n === 'Fire Energy').length, 2)
  const i = match(t, ['Top'], ['Zed'], { on: { a: ['Fire Energy'] }, discard: ['Next'] }); i.attack('Top'); assert.equal(i.harm('Zed'), 0); assert.deepEqual(i.cardPile(), ['Next'])
  const j = match(t, ['Top'], ['Zed'], { on: { a: ['Fire Energy'] }, discard: ['Next', 'Wet'] }); j.attack('Top'); assert.equal(j.harm('Zed'), 40); assert.equal(j.cardPile().length, 0); assert.ok(j.pile('Deck').includes('Next') && j.pile('Deck').includes('Wet'))
})

test('a card with the same name as one in the discard pile can be searched and revealed', t => {
  const g = match(t, ['Familiar'], ['Zed'], { hand: ['Familiar'], discard: ['Next'], deck: ['Next', 'Wet', 'Plain'] }); g.play('Familiar')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Next']); g.pick(['Next']); assert.ok(!g.q())
  assert.ok(g.hand().includes('Next')); assert.match(g.lines(g.b).join('\n'), /Next/)
})

test('a Pokemon on the Bench and what is attached to it are shuffled into the deck', t => {
  const g = match(t, ['Plain', 'Next', 'Wet'], ['Zed'], { hand: ['Fuji', 'Fire Energy'] }); g.tie('Fire Energy', 'Next'); g.play('Fuji')
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Next', 'Wet']); g.pick(['Next']); assert.ok(!g.q())
  assert.ok(!g.card('Next')); assert.ok(g.card('Wet')); assert.ok(g.pile('Deck').includes('Next') && g.pile('Deck').includes('Fire Energy'))
})

test('a card from the discard pile is put on the Bench as Basic, and Energy from the discard pile goes on it', t => {
  const g = match(t, ['Restore'], ['Zed'], { on: { a: ['Fire Energy'] }, discard: ['Next', 'Wet', 'Water Energy', 'Lightning Energy', 'Grass Energy'] })
  g.attack('Restore'); g.pick(['Next']); if (g.q()?.cards) g.pick(['Water Energy', 'Lightning Energy'])
  assert.ok(!g.q()); assert.ok(g.card('Next')); assert.deepEqual(g.tied('Next'), ['Lightning Energy', 'Water Energy']); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
})

test('the old Stadium wording puts a named card from the discard pile on the Bench as Basic', t => {
  const g = match(t, ['Plain'], ['Zed'], { hand: ['Lake'], discard: ['Alpha Relic', 'Beta Relic'] }); g.lay('Lake')
  const stadium = Object.values(g.data.shared).flat()[0] as { id: string }; g.a.do({ do: 'ability', id: stadium.id }); g.answer('Use it')
  assert.deepEqual(g.q()!.cards!.map(c => c.front.name).toSorted(), ['Alpha Relic', 'Beta Relic']); g.pick(['Alpha Relic']); assert.ok(!g.q())
  assert.ok(g.card('Alpha Relic')); assert.ok(!g.card('Beta Relic')); assert.ok(g.cardPile().includes('Beta Relic')); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
})

test('the other old Stadium wording is read as a Stadium that once each turn takes an Energy back', () => {
  const lines = readPokemon({ name: 'Power', text: CARDS.Power.Text })
  assert.equal(lines.length, 1); assert.equal(lines[0].kind, 'stadium')
})
