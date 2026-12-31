import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '0', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Pad: mon('[C] Tap: 10 damage.'),
  'Fire Energy': energy, 'Water Energy': energy, 'Lightning Energy': energy, 'Grass Energy': energy,
  'Spark Energy': { Stage: 'Energy - Special', Text: 'Spark Energy provides [C] Energy.' },
  // A Resistance and a Weakness that are changed to chosen types.
  Dyer: mon("[C][C] Dye: You may change Dyer's Resistance to a type of your choice other than Colorless. If the Defending Pokemon has a Weakness, you may change it to a type of your choice other than Colorless. (Benching either Pokemon ends the effect on that Pokemon.) | [C] Nudge: 50 damage.", { Type: 'Fire', Resistance: 'Fighting -30' }),
  Foe: mon('[W] Splash: 50 damage.', { Type: 'Water', HP: '300', Weakness: 'Grass x2' }),
  // A type painted onto the Defending Pokemon, with a counter that says which.
  Painter: mon('[C] Paint: Flip a coin. If heads, choose a type (other than Colorless) and put a Coloring counter on the Defending Pokemon. That Pokemon is now the type you chose. If it already had a Coloring counter, remove the old one. If tails, this attack does nothing.', { Type: 'Colorless', Weakness: 'Fire x2' }),
  Target: mon('[C] Sling: 40 damage.', { Type: 'Water' }),
  'Target Top': mon('[C] Sling: 40 damage.', { Stage: 'Stage 1 - Target', Type: 'Water' }),
  // Energy from the discard pile of the opponent, and damage for what went onto each Pokemon.
  Snatcher: mon("[-] Snatch: Search your opponent's discard pile for up to 2 Energy cards and attach them to any of your opponent's Pokemon in any way you like. For each Energy card attached in this way, this attack does 20 damage to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)", { Type: 'Colorless' }),
  Guard: mon(undefined, { Type: 'Water', Resistance: 'Colorless -30' }),
  Trinket: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  // As many of the opponent's Evolved Pokemon go back a stage as the named Energy on this one.
  Wave: mon("[C][C] Wave: Count the number of Spark Energy cards attached to Wave and choose up to that number of your opponent's Evolved Pokemon. Remove the highest Stage Evolution card from each of those Pokemon, then have your opponent shuffle those cards into their deck."),
  Root: mon(), Mid: mon(undefined, { Stage: 'Stage 1 - Root' }), Top: mon(undefined, { Stage: 'Stage 2 - Mid' }),
  Lower: mon(), Hill: mon(undefined, { Stage: 'Stage 1 - Lower' }),
  // One of two pairs from the deck, one card of the pair or both.
  Chooser: mon('[C] Call: Search your deck for Cocoonling and Flutterfly, or Shellcocoon and Mothwing cards. Show 1 card or both cards of a pair to your opponent and put them into your hand. Shuffle your deck afterward.'),
  Cocoonling: mon(), Flutterfly: mon(), Shellcocoon: mon(), Mothwing: mon(),
  // Tails of one attack count as heads in the next turn.
  Locker: mon("[C] Lock-on: During your next turn, treat any tails flipped when using Locker's Zapper attack on the Defending Pokemon as if they were heads. (Benching or evolving either Pokemon ends this effect.) | [L][C] Zapper: 50 damage. Flip 2 coins. If both are heads, the Defending Pokemon is now Paralyzed. If either of them is tails, this attack does nothing.", { Type: 'Lightning' }),
  'Locker Top': mon('[L][C] Zapper: 50 damage. Flip 2 coins. If both are heads, the Defending Pokemon is now Paralyzed. If either of them is tails, this attack does nothing.', { Stage: 'Stage 1 - Locker', Type: 'Lightning' }),
  'Foe Top': mon('[W] Splash: 50 damage.', { Stage: 'Stage 1 - Foe', Type: 'Water' }),
}

/** Ann and Bob at their third turn, each with their own piles. The coins of the match fall as `coins` says. */
const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; bDiscard?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Pad'], o.bobs ?? ['Pad'], o.on, o.hand ?? []), { game } = g.room, { data, rules } = game
  let coin = 0
  game.coin = () => o.coins?.[coin++] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.bDiscard ?? [], 1, rules.discard!)
  const give = (seat: number, name: string) => { game.add(seat, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }], HAND, 'x') }
  const view = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.q(view(seat))
  const ans = (port: string, value?: number, seat = 0) => {
    const qq = q(seat), c = qq?.choices.find(c => c.port === port && (value === undefined || c.value === value))
    assert.ok(qq && c, `${port} not among ${qq?.choices.map(c => `${c.port}:${c.label}`)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  /** Answers with the choice that has this label. */
  const choose = (label: string, seat = 0) => {
    const qq = q(seat), c = qq?.choices.find(c => c.label === label)
    assert.ok(qq && c, `${label} not among ${qq?.choices.map(c => c.label)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  /** Picks the cards named, and nothing else. */
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const qq = q(seat), cards: Card[] = qq?.cards ?? []; assert.ok(qq && qq.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c: Card | undefined = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(c => c.ok).map(c => c.front.name)}`); ids.push(c.id) }
    view(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  /** Uses one attack of the one whose turn it is. */
  const attack = (label: string, seat = 0) => {
    view(seat).do({ do: 'allow' }); view(seat).do({ do: 'attack' })
    const qq = q(seat), c = qq?.choices.find(c => c.port === 'attack' && c.label.startsWith(label))
    assert.ok(qq && c, `${label} not among ${qq?.choices.map(c => c.label)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const pass = (seat = 0) => view(seat).do({ do: 'turnto', by: 1 })
  const retreat = (seat = 0) => { view(seat).do({ do: 'allow' }); view(seat).do({ do: 'retreat' }); const qq = q(seat); if (qq?.choices.some(c => c.port === 'yes')) ans('yes', undefined, seat) }
  const lot = (seat: number, zone: string) => (data.seats[seat].piles[zone] ?? []).map(c => data.prints[c.print].name).toSorted()
  const hand = (seat = 0) => lot(seat, HAND), deck = (seat = 0) => lot(seat, rules.deck!)
  const evolve = (seat: number, name: string, on: string) => {
    const card = data.seats[seat].piles[HAND].find(c => data.prints[c.print].name === name), was = data.turn.seat
    assert.ok(card, `${name} in the hand of ${seat}`); data.turn.seat = seat
    try { view(seat).do({ do: 'evolve', id: card.id, on: g.card(on, seat)!.id }) } finally { data.turn.seat = was }
  }
  const marks = (name: string, seat = 0, rule?: string) => (data.marks ?? []).filter(m => m.card === g.card(name, seat)?.id && (m.effect as { rule?: string }).rule === rule).map(m => m.effect)
  const energyOn = (name: string, seat = 0) => data.table.filter(c => c.on === g.card(name, seat)?.id && !c.under).map(c => data.prints[c.print].name).toSorted()
  const log = (seat = 0) => g.lines(view(seat)).join('\n')
  /** Makes the named card lie under the one above it, as it does when it has evolved. */
  const under = (name: string, on: string, seat = 1) => { const c = g.card(name, seat), h = g.card(on, seat); assert.ok(c && h, `${name} under ${on}`); c.on = h.id; c.under = true }
  return { ...g, game, data, q, ans, choose, pick, attack, pass, retreat, give, hand, deck, evolve, marks, energyOn, log, under }
}

test('a chosen type changes the Resistance of this Pokemon and the Weakness of the Defending Pokemon, and benching either ends it', t => {
  const g = match(t, { anns: ['Dyer', 'Pad'], bobs: ['Foe', 'Pad'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], b: ['Water Energy'] } })
  g.attack('Dye')
  assert.ok(g.q(), 'Ann is asked about her Resistance'); assert.ok(!g.q(1), 'Bob is not asked')
  g.ans('yes'); g.choose('Water')
  assert.ok(g.q()?.choices.some(c => c.port === 'yes'), 'the Defending Pokemon has a Weakness, so Ann may change it')
  g.ans('yes'); g.choose('Fire')
  assert.ok(!g.q(), 'nothing else is asked')
  g.attack('Splash', 1)
  assert.equal(g.harm('Dyer', 0), 20, 'the Resistance is now to Water, so only 20 of 50 gets through')
  g.attack('Nudge')
  assert.equal(g.harm('Foe', 1), 100, 'the Weakness is now Fire, which the Attacking Pokemon has, so 50 becomes 100')

  // Benching the Defending Pokemon ends the Weakness that was given to it.
  g.retreat(1); g.pass(1)
  g.attack('Nudge')
  assert.equal(g.harm('Pad', 1), 50, 'the new Defending Pokemon has no Weakness to Fire')
  g.retreat(1); g.pass(1)
  g.attack('Nudge')
  assert.equal(g.harm('Foe', 1) - 100, 50, 'the Weakness of the one that was Benched is what it was printed as again')
})

test('benching the Attacking Pokemon ends the Resistance that a chosen type gave it', t => {
  const g = match(t, { anns: ['Dyer', 'Pad'], bobs: ['Foe', 'Pad'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], b: ['Water Energy'] } })
  g.attack('Dye'); g.ans('yes'); g.choose('Water'); g.ans('yes'); g.choose('Fire')
  g.attack('Splash', 1); assert.equal(g.harm('Dyer', 0), 20)
  g.retreat(0); g.pass(0)
  g.attack('Splash', 1)
  assert.equal(g.harm('Pad', 0), 50, 'the new Defending Pokemon has no Resistance to Water')
  g.retreat(0); g.pass(0)
  g.attack('Splash', 1)
  assert.equal(g.harm('Dyer', 0) - 20, 50, 'the Resistance of the one that was Benched is what it was printed as again')
})

test('a chosen type is painted onto the Defending Pokemon, and tails does nothing', t => {
  const heads = match(t, { anns: ['Painter'], bobs: ['Target'], on: { a: ['Fire Energy'] }, coins: [true] })
  heads.attack('Paint'); heads.choose('Fire')
  assert.ok(!heads.q(), 'nothing else is asked')
  assert.equal(heads.marks('Target', 1, 'marker').length, 1, 'a Coloring counter is on it')
  heads.attack('Sling', 1)
  assert.equal(heads.harm('Painter', 0), 80, 'the Attacking Pokemon is Fire now, so the Weakness of Painter counts')

  const tails = match(t, { anns: ['Painter'], bobs: ['Target'], on: { a: ['Fire Energy'] }, coins: [false] })
  tails.attack('Paint')
  assert.ok(!tails.q(), 'nothing is chosen with tails')
  assert.equal(tails.marks('Target', 1, 'marker').length, 0, 'no counter')
  tails.attack('Sling', 1)
  assert.equal(tails.harm('Painter', 0), 40, 'the Attacking Pokemon is still Water')

  // Painting again takes the old counter away and leaves the new type.
  const again = match(t, { anns: ['Painter'], bobs: ['Target'], on: { a: ['Fire Energy'] }, coins: [true] })
  again.attack('Paint'); again.choose('Fire')
  again.attack('Sling', 1)
  assert.equal(again.harm('Painter', 0), 80)
  again.attack('Paint'); again.choose('Grass')
  assert.equal(again.marks('Target', 1, 'marker').length, 1, 'the old Coloring counter is gone and a new one is there')
  assert.equal(again.marks('Target', 1, 'types').length, 1, 'and the old type is gone with it, so only the new one is left')
  again.attack('Sling', 1)
  assert.equal(again.harm('Painter', 0), 120, 'Grass is not the type Painter is weak to, so 40 more')
})

test('a painted Pokemon keeps its counter and its type when it goes to the Bench and comes back', t => {
  const g = match(t, { anns: ['Painter'], bobs: ['Target', 'Pad'], on: { a: ['Fire Energy'] }, coins: [true] })
  g.attack('Paint'); g.choose('Fire')
  g.retreat(1); g.pass(1); g.pass(0)
  assert.equal(g.slot('Target', 1), 'bench')
  assert.equal(g.marks('Target', 1, 'marker').length, 1, 'the Coloring counter is still there on the Bench')
  assert.equal(g.marks('Target', 1, 'types').length, 1, 'and so is the type it was given')
  g.retreat(1)
  assert.equal(g.slot('Target', 1), 'active')
  g.attack('Sling', 1)
  assert.equal(g.harm('Painter', 0), 80, 'still Fire, so the Weakness of Painter counts')
})

test('a painted Pokemon that evolves loses its counter and its type, and the evolution has its printed type', t => {
  const g = match(t, { anns: ['Painter'], bobs: ['Target'], on: { a: ['Fire Energy'] }, coins: [true] })
  g.give(1, 'Target Top')
  g.attack('Paint'); g.choose('Fire')
  g.evolve(1, 'Target Top', 'Target')
  assert.equal(g.marks('Target Top', 1, 'marker').length, 0, 'the counter does not go on to the evolution')
  assert.equal(g.marks('Target Top', 1, 'types').length, 0, 'and neither does the type')
  assert.equal((g.data.marks ?? []).filter(m => ['marker', 'types'].includes((m.effect as { rule?: string }).rule ?? '')).length, 0, 'nothing is left behind')
  g.attack('Sling', 1)
  assert.equal(g.harm('Painter', 0), 40, 'the evolution is Water, so Painter is not weak to it')
})

test("Energy of the opponent's discard pile goes onto their Pokemon, and each one takes 20 for what went onto it", t => {
  const g = match(t, { anns: ['Snatcher'], bobs: ['Foe', 'Guard'], bDiscard: ['Water Energy', 'Fire Energy', 'Trinket'] })
  g.attack('Snatch')
  assert.ok(g.q()?.cards, 'Ann chooses the Energy cards'); assert.ok(!g.q(1), 'Bob is not asked')
  assert.deepEqual(g.q()?.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  g.pick(['Water Energy', 'Fire Energy'])
  g.pick(['Foe']); g.pick(['Foe'])
  assert.deepEqual(g.energyOn('Foe', 1), ['Fire Energy', 'Water Energy'])
  assert.equal(g.harm('Foe', 1), 40, 'two cards went onto it')

  const one = match(t, { anns: ['Snatcher'], bobs: ['Foe', 'Guard'], bDiscard: ['Water Energy', 'Fire Energy'] })
  one.attack('Snatch'); one.pick(['Water Energy', 'Fire Energy']); one.pick(['Foe']); one.pick(['Guard'])
  assert.equal(one.harm('Foe', 1), 20, 'one card on the Defending Pokemon')
  assert.equal(one.harm('Guard', 1), 20, 'one on the Benched Pokemon, without its Resistance, as it is on the Bench')

  const none = match(t, { anns: ['Snatcher'], bobs: ['Foe', 'Guard'], bDiscard: ['Trinket'] })
  none.attack('Snatch')
  assert.ok(!none.q(), 'there is no Energy card to choose')
  assert.equal(none.harm('Foe', 1), 0); assert.equal(none.harm('Guard', 1), 0)

  const spare = match(t, { anns: ['Snatcher'], bobs: ['Foe'], bDiscard: ['Water Energy', 'Fire Energy'] })
  spare.attack('Snatch'); spare.pick(['Fire Energy'])
  assert.equal(spare.harm('Foe', 1), 20, 'up to two may be chosen, so one is enough')
  assert.ok(!spare.q(), 'nothing else is asked')
})

test('as many Evolved Pokemon of the opponent go back a stage as the named Energy on this one', t => {
  const g = match(t, { anns: ['Wave'], bobs: ['Top', 'Mid', 'Root'], on: { a: ['Spark Energy'] } })
  g.under('Mid', 'Top'); g.under('Root', 'Mid')
  g.attack('Wave')
  assert.equal(g.q()?.least, 0, 'any number of them may be chosen, up to the one Energy')
  assert.equal(g.q()?.cards!.filter(c => c.ok).length, 1, 'only the Evolved one')
  g.pick(['Top'])
  assert.equal(g.card('Top', 1), undefined, 'the highest stage is gone')
  assert.equal(g.slot('Mid', 1), 'active', 'the one below takes its place')
  assert.ok([...g.deck(1), ...g.hand(1)].includes('Top'), 'and it was shuffled into the deck of its player, which then draws it')

  const two = match(t, { anns: ['Wave'], bobs: ['Top', 'Mid', 'Root', 'Hill', 'Lower'], on: { a: ['Spark Energy', 'Spark Energy'] } })
  two.under('Mid', 'Top'); two.under('Root', 'Mid'); two.under('Lower', 'Hill')
  two.attack('Wave')
  assert.equal(two.q()?.most, 2, 'two might be chosen')
  two.pick([])
  assert.ok(two.card('Top', 1) && !two.q(), 'none is chosen, and that is the end of it')

  const both = match(t, { anns: ['Wave'], bobs: ['Top', 'Mid', 'Root', 'Hill', 'Lower'], on: { a: ['Spark Energy', 'Spark Energy'] } })
  both.under('Mid', 'Top'); both.under('Root', 'Mid'); both.under('Lower', 'Hill')
  both.attack('Wave')
  assert.equal(both.q()?.most, 2)
  both.pick(['Top', 'Hill'])
  assert.equal(both.card('Top', 1), undefined); assert.equal(both.card('Hill', 1), undefined)
  assert.equal(both.slot('Mid', 1), 'active'); assert.equal(both.slot('Lower', 1), 'bench')
  assert.deepEqual([...both.deck(1), ...both.hand(1)].filter(n => /^(Top|Hill)$/.test(n)).toSorted(), ['Hill', 'Top'])

  const none = match(t, { anns: ['Wave'], bobs: ['Top', 'Mid', 'Root'], on: { a: ['Fire Energy'] } })
  none.under('Mid', 'Top'); none.under('Root', 'Mid')
  none.attack('Wave')
  assert.ok(!none.q(), 'no named Energy, so nothing is chosen')
  assert.ok(none.card('Top', 1))
})

test('one of two pairs of cards comes from the deck, one card of the pair or both', t => {
  const g = match(t, { anns: ['Chooser'], bobs: ['Pad'], deck: ['Cocoonling', 'Flutterfly'] })
  g.attack('Call')
  assert.deepEqual(g.q()?.choices.map(c => c.label), ['Cocoonling and Flutterfly'], 'only the pair that is there is offered')
  g.choose('Cocoonling and Flutterfly')
  assert.equal(g.q()?.most, 1, 'up to one of the first name'); g.pick(['Cocoonling'])
  assert.equal(g.q()?.most, 1, 'up to one of the second name'); g.pick(['Flutterfly'])
  assert.deepEqual(g.hand(0).filter(n => /Cocoonling|Flutterfly/.test(n)), ['Cocoonling', 'Flutterfly'], 'both came into the hand')
  assert.ok(!g.q(), 'nothing else is asked')

  const one = match(t, { anns: ['Chooser'], bobs: ['Pad'], deck: ['Cocoonling', 'Flutterfly'] })
  one.attack('Call'); one.choose('Cocoonling and Flutterfly'); one.pick(['Cocoonling']); one.pick([])
  assert.deepEqual(one.hand(0).filter(n => /Cocoonling|Flutterfly/.test(n)), ['Cocoonling'], 'only one card of the pair')
  assert.ok(one.deck(0).includes('Flutterfly'), 'and the other stays in the deck')

  const both = match(t, { anns: ['Chooser'], bobs: ['Pad'], deck: ['Cocoonling', 'Shellcocoon'] })
  both.attack('Call')
  assert.deepEqual(both.q()?.choices.map(c => c.label).toSorted(), ['Cocoonling and Flutterfly', 'Shellcocoon and Mothwing'], 'both pairs have a card')
  both.choose('Shellcocoon and Mothwing'); both.pick(['Shellcocoon'])
  assert.equal(both.q()?.most, 0, 'Mothwing is not in the deck, so nothing more may be taken')
  both.pick([])
  assert.deepEqual(both.hand(0).filter(n => /cocoon|Mothwing/.test(n)), ['Shellcocoon'])
  assert.ok(both.deck(0).includes('Cocoonling'), 'the other pair was never touched')

  const none = match(t, { anns: ['Chooser'], bobs: ['Pad'], deck: ['Trinket'] })
  none.attack('Call')
  assert.ok(!none.q(), 'no pair to choose')
  assert.deepEqual(none.deck(0), ['Trinket'], 'and the deck stays as it was')
})

test('tails of one attack count as heads in the next turn only, and only against the same Defending Pokemon', t => {
  const g = match(t, { anns: ['Locker'], bobs: ['Foe'], on: { a: ['Lightning Energy', 'Lightning Energy'], b: ['Water Energy'] }, coins: [false] })
  g.attack('Lock-on')
  assert.ok(!g.q(), 'the lock needs no answer')
  g.pass(1)
  g.attack('Zapper')
  assert.equal(g.harm('Foe', 1), 50, 'the tails count as heads, so the attack does its damage')
  assert.match(g.log(0), /Foe is now Paralyzed/)

  // The turn after the next one is not covered.
  const late = match(t, { anns: ['Locker'], bobs: ['Foe'], on: { a: ['Lightning Energy', 'Lightning Energy'], b: ['Water Energy'] }, coins: [false] })
  late.attack('Lock-on'); late.pass(1); late.pass(0); late.pass(1)
  late.attack('Zapper')
  assert.equal(late.harm('Foe', 1), 0, 'the tails are tails again')
  assert.doesNotMatch(late.log(0), /Foe is now Paralyzed/)

  // Benching the Defending Pokemon ends it.
  const benched = match(t, { anns: ['Locker'], bobs: ['Foe', 'Pad'], on: { a: ['Lightning Energy', 'Lightning Energy'], b: ['Water Energy'] }, coins: [false] })
  benched.attack('Lock-on'); benched.retreat(1); benched.pass(1)
  benched.attack('Zapper')
  assert.equal(benched.harm('Pad', 1), 0, 'the new Defending Pokemon was not the one that was locked')
  assert.doesNotMatch(benched.log(0), /Pad is now Paralyzed/)

  // Evolving the Defending Pokemon ends it.
  const grew = match(t, { anns: ['Locker'], bobs: ['Foe'], on: { a: ['Lightning Energy', 'Lightning Energy'], b: ['Water Energy'] }, coins: [false] })
  grew.give(1, 'Foe Top')
  grew.attack('Lock-on'); grew.evolve(1, 'Foe Top', 'Foe'); grew.pass(1)
  grew.attack('Zapper')
  assert.equal(grew.harm('Foe Top', 1), 0, 'the one that was locked was not the one that is there now')

  // Evolving this Pokemon ends it too.
  const away = match(t, { anns: ['Locker'], bobs: ['Foe'], on: { a: ['Lightning Energy', 'Lightning Energy'], b: ['Water Energy'] }, coins: [false] })
  away.give(0, 'Locker Top')
  away.attack('Lock-on'); away.pass(1)
  away.evolve(0, 'Locker Top', 'Locker')
  away.attack('Zapper')
  assert.equal(away.harm('Foe', 1), 0, 'the attack of the evolved Pokemon is not the one that was locked')
})
