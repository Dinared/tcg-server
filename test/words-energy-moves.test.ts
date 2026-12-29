import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const special = (Text: string) => ({ Stage: 'Energy - Special', Text })
const kind = { 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' } }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Wet: mon('[W] Splash: 40 damage.', { Type: 'Water' }), Spark: mon('[L] Zap: 30 damage.', { Type: 'Lightning' }), Iron: mon('[M] Clang: 20 damage.', { Type: 'Metal' }),
  Marker: item('Marker.'), Small: mon(), Pupmon: mon('[D] Pack: For each of your Benched Pupmon, search your deck for a Basic [D] Energy card and attach it to that Pupmon. Then, shuffle your deck.'),
  ...kind,
  'Odd Energy': special('This card provides [C] Energy.'),
  'Odd Grass': special('This card provides [G] Energy.'),
  'Odd Fire': special('This card provides [R] Energy.'),
  Shiftmon: mon('[C] Slip Along: You may move any number of basic [G] Energy cards attached to your Pokemon to your other Pokemon in any way you like.'),
  Swapsy: mon("[C] Parceling: Move as many Special Energy attached to your opponent's Pokemon to your opponent's other Pokemon in any way you like."),
  Breezeling: mon('[C] Gust Transfer: You may move as many Energy cards attached to your Pokemon as you like to any of your other Pokemon.'),
  Salvageling: mon('[C] Resalvage: You may discard an Energy card attached to Salvageling. If you do, search your discard pile for an Energy card (excluding the one you just discarded) and attach it to Salvageling.'),
  Craftmon: mon("Poke-Power: Mendcraft. Once during your turn (before your attack), you may discard a basic Energy card attached to 1 of your Pokemon (excluding Pokemon-ex). If you do, search your discard pile for a basic Energy card (excluding the one you discarded) and attach it to that Pokemon. This power can't be used if Craftmon is affected by a Special Condition. | [C] Tap: 10 damage."),
  Bestow3: mon("[C] Bestow: Attach 3 Energy cards from your opponent's discard pile to his or her Pokemon in any way you like."),
  BestowUp: mon("[C] Bestow: Attach up to 3 Energy cards from your opponent's discard pile to their Pokemon in any way you like."),
  Huddle: mon("[C] Huddle: For each of your opponent's Pokemon in play, attach a [P] Energy card from your discard pile to your Pokemon in any way you like."),
  Tallymon: mon('[L] Tally Up: Choose Basic [L] Energy cards from your discard pile up to the amount of Energy attached to all of your opponent\'s Pokemon and attach them to your [L] Pokemon in any way you like.', { Type: 'Lightning' }),
  Prizeling: mon('[C] Tap: Choose Basic [L] Energy cards from your discard pile up to the number of Prize cards your opponent has taken and attach them to your Pokemon in any way you like.'),
  Levelmon: mon("[C] Level Out: Attach [P] Energy cards from your discard pile to your Pokemon in any way you like until your Pokemon and your opponent's Pokemon have the same total amount of Energy attached."),
  Lastrow: mon('[L] Last Line: You can use this attack only if you have at least 3 more Prize cards remaining than your opponent. Attach all [L] Energy cards from your discard pile to your Pokemon in any way you like.'),
  Sipcase: item('Look at the top 6 cards of your deck and attach a basic Energy card you find there to a Basic Pokemon on your Bench. Shuffle the other cards back into your deck.'),
  Purgebird: mon('[C] Scour: Discard all Special Energy from each Pokemon.'),
  Patmouse: mon('[C] Patmouse: Attach a Basic Energy card from your hand to 1 of your Pokemon. Then remove 2 damage counters from that Pokemon.'),
  Mendmoth: mon('[C] Knit: 80 damage. Heal from this Pokemon 20 damage for each Odd Energy attached to this Pokemon.'),
  Emberwing: mon("Ability: Kindle Care. Once during your turn (before your attack), if this Pokemon has any basic [R] Energy attached to it, you may heal 50 damage from it. | [C] Tap: 10 damage."),
  Alloyhide: mon('Ability: Iron Hush. If this Pokemon has any [M] Energy attached to it, it has no Weakness. | [C] Tap: 10 damage.', { Weakness: 'Fire x2' }),
  Voltfin: mon('[C][C] Tumble: 20+ damage. This attack does 20 damage plus 10 damage for each [L] Energy attached to Voltfin. Flip a coin. If tails. Voltfin does 10 damage to itself for each [L] Energy attached to it.'),
  Parceling: mon("Poke-Power: Parcel Swap. Once during your turn (before your attack), discard a basic Energy card attached to 1 of your Pokemon. Then, choose a basic Energy card from your discard pile and attach it to that Pokemon. This power can't be used if Parceling is affected by a Special Condition. | [C] Tap: 10 damage."),
  Scooperling: mon('[C] Returner: Put a Small from your discard pile onto your Bench. Then, attach an Energy card from your discard pile to that Pokemon.'),
  Egglet: mon('[C] Hatch: Search your deck for a Basic Pokemon and put it onto your Bench. Then, search your deck for up to 2 basic Energy cards and attach them to that Pokemon. Shuffle your deck afterward.'),
  Retriever: mon('[C] Retriever: Attach 2 basic Energy cards from your discard pile to Retriever (1 if you have only 1).'),
  Voltpack: item('Flip a coin. If heads, search your discard pile for 2 Energy cards (1 if there is only 1), show them to your opponent, and shuffle them into your deck.'),
  Glintling: mon('[R] Glintling: 20 damage.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], opts: { hand?: string[]; on?: { a?: string[]; b?: string[] }; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game; let flips = 0
  game.coin = () => opts.coins?.[Math.min(flips++, opts.coins!.length - 1)] ?? true
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  const cards = (name: string, seat = 0) => g.data.table.filter(c => c.holder === seat && g.data.prints[c.print].name === name)
  const held = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name).toSorted() : [] }
  const heldBy = (host: { id: string }) => g.data.table.filter(q => q.on === host.id).map(q => g.data.prints[q.print].name).toSorted()
  const q = (v = g.a) => g.q(v)
  const pick = (names: string[], seat = 0) => {
    const v = seat ? g.b : g.a, qq = q(v); assert.ok(qq?.cards, `nothing to pick ${names.join(', ')}`)
    const ids: string[] = []; for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find((o: { id: string; ok: boolean; front: { name: string } }) => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen among ${qq.cards.filter(o => o.ok).map(o => o.front.name)}`); ids.push(c.id) }
    v.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const say = (label: string, seat = 0) => {
    const v = seat ? g.b : g.a, qq = q(v); assert.ok(qq, `no question for ${label}`)
    const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: qq.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  }
  const attack = (name?: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const qq = q(); if (qq?.choices.some(c => c.port === 'attack')) { const c = (name ? qq.choices.find(c => c.port === 'attack' && c.label.startsWith(name)) : qq.choices.find(c => c.port === 'attack'))!; assert.ok(c, name ?? 'an attack'); g.a.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value }) }
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const use = (name: string) => { g.a.do({ do: 'ability', id: g.card(name)!.id }); const qq = q(); if (qq?.choices.some(c => c.port === 'power')) { const c = qq.choices.find(c => c.port === 'power')!; g.a.do({ do: 'answer', step: qq.step, port: 'power', value: c.value }) } }
  const tie = (name: string, to: string, seat = 0) => { const v = seat ? g.b : g.a; v.do({ do: 'allow' }); v.do({ do: 'attach', ids: [v.hand().find(c => c.front.name === name)!.id], to: g.card(to, seat)!.id }) }
  return { ...g, game, pile, add, cards, held, heldBy, q, pick, say, attack, play, use, tie, harm: (n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10 }
}

test('basic Energy moves between your Pokemon, and Special Energy or another type does not', t => {
  const g = match(t, ['Shiftmon', 'Next'], ['Plain'], { on: { a: ['Fire Energy', 'Grass Energy', 'Odd Grass'] } })
  g.attack(); assert.ok(g.q()); g.say('Yes')
  const qq = g.q()!; assert.ok(qq.cards); assert.deepEqual(qq.cards.filter(c => c.ok).map(c => c.front.name), ['Grass Energy'])
  g.pick(['Grass Energy']); assert.ok(!g.q())
  assert.deepEqual(g.held('Next'), ['Grass Energy']); assert.deepEqual(g.held('Shiftmon'), ['Fire Energy', 'Odd Grass'])
  const none = match(t, ['Shiftmon'], ['Plain'], { on: { a: ['Fire Energy', 'Grass Energy'] } })
  none.attack(); none.say('Yes'); assert.ok(none.q()?.cards); none.pick([]); assert.ok(!none.q()); assert.deepEqual(none.held('Shiftmon'), ['Fire Energy', 'Grass Energy'], 'there is nowhere else to move it')
  const no = match(t, ['Shiftmon', 'Next'], ['Plain'], { on: { a: ['Fire Energy', 'Grass Energy'] } })
  no.attack(); no.say('No'); assert.ok(!no.q()); assert.deepEqual(no.held('Shiftmon'), ['Fire Energy', 'Grass Energy'])
})

test("Special Energy moves only between the opponent's own Pokemon", t => {
  const g = match(t, ['Swapsy'], ['Plain', 'Next'], { on: { a: ['Fire Energy'], b: ['Odd Energy', 'Water Energy'] } })
  g.attack(); assert.ok(g.q()?.cards); g.pick(['Odd Energy']); assert.ok(!g.q())
  assert.deepEqual(g.held('Plain', 1), ['Water Energy']); assert.deepEqual(g.held('Next', 1), ['Odd Energy']); assert.deepEqual(g.held('Swapsy'), ['Fire Energy'])
  const none = match(t, ['Swapsy'], ['Plain', 'Next'], { on: { a: ['Fire Energy'], b: ['Water Energy'] } })
  none.attack(); assert.ok(!none.q()); assert.deepEqual(none.held('Plain', 1), ['Water Energy']); assert.deepEqual(none.held('Next', 1), [])
})

test('any Energy can move from one of your Pokemon to any other', t => {
  const g = match(t, ['Breezeling', 'Next'], ['Plain'], { on: { a: ['Fire Energy', 'Water Energy'] } })
  g.attack(); g.say('Yes'); g.pick(['Water Energy']); assert.ok(!g.q())
  assert.deepEqual(g.held('Breezeling'), ['Fire Energy']); assert.deepEqual(g.held('Next'), ['Water Energy'])
  const no = match(t, ['Breezeling', 'Next'], ['Plain'], { on: { a: ['Fire Energy', 'Water Energy'] } })
  no.attack(); no.say('No'); assert.ok(!no.q()); assert.deepEqual(no.held('Next'), [])
})

test('discarding an attached Energy then taking one from the discard pile leaves out the discarded card', t => {
  const g = match(t, ['Salvageling'], ['Plain'], { on: { a: ['Fire Energy', 'Water Energy'] } }); g.add(['Grass Energy'], 0, g.room.game.rules.discard!)
  g.attack(); g.say('Yes'); g.pick(['Water Energy']); assert.ok(!g.q())
  assert.deepEqual(g.held('Salvageling').toSorted(), ['Fire Energy', 'Grass Energy']); assert.deepEqual(g.pile(g.room.game.rules.discard!), ['Water Energy'])
  const no = match(t, ['Salvageling'], ['Plain'], { on: { a: ['Fire Energy', 'Water Energy'] } }); no.add(['Grass Energy'], 0, no.room.game.rules.discard!)
  no.attack(); no.say('No'); assert.ok(!no.q()); assert.deepEqual(no.held('Salvageling').toSorted(), ['Fire Energy', 'Water Energy']); assert.deepEqual(no.pile(no.room.game.rules.discard!), ['Grass Energy'])
  const bare = match(t, ['Salvageling'], ['Plain'], { on: { a: ['Fire Energy', 'Water Energy'] } })
  bare.attack(); bare.say('Yes'); bare.pick(['Water Energy']); assert.ok(!bare.q()); assert.deepEqual(bare.held('Salvageling'), ['Fire Energy']); assert.deepEqual(bare.pile(bare.room.game.rules.discard!), ['Water Energy'])
})

test('a power trades a basic Energy of one Pokemon for one from the discard pile', t => {
  const g = match(t, ['Craftmon', 'Next'], ['Plain'], { hand: ['Water Energy', 'Grass Energy', 'Odd Energy'] })
  g.tie('Water Energy', 'Next')
  g.add(['Grass Energy', 'Odd Energy'], 0, g.room.game.rules.discard!)
  g.use('Craftmon'); assert.ok(!g.q())
  assert.deepEqual(g.held('Next'), ['Grass Energy']); assert.deepEqual(g.held('Craftmon'), [])
  assert.deepEqual(g.pile(g.room.game.rules.discard!).toSorted(), ['Odd Energy', 'Water Energy'])
  const bare = match(t, ['Craftmon', 'Next'], ['Plain'], { hand: ['Water Energy'] }); bare.tie('Water Energy', 'Next'); bare.use('Craftmon')
  assert.ok(!bare.q()); assert.deepEqual(bare.held('Next'), [])
})

test("Energy from the opponent's discard pile goes to their Pokemon, up to the amount", t => {
  const has = (g: ReturnType<typeof match>) => { const zone = g.room.game.rules.discard!; return g.pile(zone, 1).toSorted() }
  const g = match(t, ['Bestow3'], ['Plain', 'Next'], { on: { a: ['Fire Energy'] } }); g.add(['Water Energy', 'Grass Energy', 'Odd Energy'], 1, g.room.game.rules.discard!)
  g.attack(); assert.ok(!g.q(g.b)); g.pick(['Plain']); g.pick(['Next']); g.pick(['Next']); assert.ok(!g.q())
  assert.deepEqual([...g.held('Plain', 1), ...g.held('Next', 1)].toSorted(), ['Grass Energy', 'Odd Energy', 'Water Energy']); assert.equal(g.held('Plain', 1).length, 1); assert.equal(g.held('Next', 1).length, 2); assert.deepEqual(has(g), [])
  const up = match(t, ['BestowUp'], ['Plain', 'Next'], { on: { a: ['Fire Energy'] } }); up.add(['Water Energy', 'Grass Energy', 'Odd Energy', 'Fire Energy'], 1, up.room.game.rules.discard!)
  up.attack(); { const qq = up.q()!; assert.equal(qq.least, 0); assert.equal(qq.most, 3) }
  up.pick(['Water Energy', 'Grass Energy']); up.pick(['Plain']); up.pick(['Next']); assert.ok(!up.q())
  assert.deepEqual(up.held('Plain', 1), ['Water Energy']); assert.deepEqual(up.held('Next', 1), ['Grass Energy']); assert.deepEqual(has(up), ['Fire Energy', 'Odd Energy'])
})

test('one Psychic Energy is attached for each opposing Pokemon, then shared out', t => {
  const g = match(t, ['Huddle', 'Next'], ['Wet', 'Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Psychic Energy', 'Psychic Energy', 'Water Energy'], 0, g.room.game.rules.discard!)
  g.attack(); g.pick(['Psychic Energy']); g.pick(['Huddle']); g.pick(['Next']); assert.ok(!g.q())
  assert.deepEqual([g.held('Huddle'), g.held('Next')], [['Fire Energy', 'Psychic Energy'], ['Psychic Energy']]); assert.deepEqual(g.pile(g.room.game.rules.discard!), ['Water Energy'])
  const one = match(t, ['Huddle', 'Next'], ['Wet'], { on: { a: ['Fire Energy'] } }); one.add(['Psychic Energy', 'Psychic Energy'], 0, one.room.game.rules.discard!)
  one.attack(); one.pick(['Psychic Energy']); one.pick(['Huddle']); assert.ok(!one.q()); assert.deepEqual(one.held('Huddle'), ['Fire Energy', 'Psychic Energy']); assert.equal(one.pile(one.room.game.rules.discard!).length, 1)
  const none = match(t, ['Huddle'], ['Wet'], { on: { a: ['Fire Energy'] } }); none.attack(); assert.ok(!none.q())
})

test('Basic typed Energy from the discard pile comes up to the Energy of the opponent, and only to Pokemon of that type', t => {
  const g = match(t, ['Tallymon', 'Spark', 'Wet'], ['Plain'], { on: { a: ['Lightning Energy'], b: ['Fire Energy', 'Water Energy'] } })
  g.add(['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Fire Energy'], 0, g.room.game.rules.discard!)
  g.attack(); { const qq = g.q()!; assert.equal(qq.least, 0); assert.equal(qq.most, 2); assert.ok(qq.cards!.every(c => !c.ok || c.front.name === 'Lightning Energy')) }
  g.pick(['Lightning Energy']); const target = g.q()!; assert.ok(target.cards); assert.deepEqual(target.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Spark', 'Tallymon'])
  g.pick(['Spark']); assert.ok(!g.q()); assert.deepEqual(g.held('Spark'), ['Lightning Energy']); assert.deepEqual(g.held('Wet'), [])
  const zero = match(t, ['Tallymon'], ['Plain'], { on: { a: ['Lightning Energy'] } }); zero.add(['Lightning Energy'], 0, zero.room.game.rules.discard!)
  zero.attack(); assert.ok(!zero.q()); assert.deepEqual(zero.held('Tallymon'), ['Lightning Energy'])
})

test('Basic typed Energy comes up to the number of Prize cards the opponent has taken', t => {
  const g = match(t, ['Prizeling', 'Next'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Lightning Energy', 'Lightning Energy', 'Lightning Energy'], 0, g.room.game.rules.discard!)
  g.add(['Marker', 'Marker', 'Marker', 'Marker'], 1, 'Prizes')
  g.attack(); { const qq = g.q()!; assert.equal(qq.most, 2); assert.equal(qq.least, 0) }
  g.pick(['Lightning Energy', 'Lightning Energy']); g.pick(['Prizeling']); g.pick(['Next']); assert.ok(!g.q())
  assert.deepEqual([g.held('Prizeling'), g.held('Next')], [['Fire Energy', 'Lightning Energy'], ['Lightning Energy']])
  const none = match(t, ['Prizeling'], ['Plain'], { on: { a: ['Fire Energy'] } }); none.add(['Lightning Energy'], 0, none.room.game.rules.discard!)
  none.attack(); assert.ok(!none.q()); assert.deepEqual(none.held('Prizeling'), ['Fire Energy'])
})

test('Energy from the discard pile is attached until both sides have the same total', t => {
  const g = match(t, ['Levelmon', 'Next'], ['Wet'], { on: { a: ['Fire Energy'], b: ['Water Energy', 'Water Energy', 'Water Energy'] } })
  g.add(['Psychic Energy', 'Psychic Energy', 'Psychic Energy', 'Fire Energy'], 0, g.room.game.rules.discard!)
  g.attack(); { const qq = g.q()!; assert.equal(qq.least, 0); assert.equal(qq.most, 2); assert.ok(qq.cards!.every(c => !c.ok || c.front.name === 'Psychic Energy')) }
  g.pick(['Psychic Energy', 'Psychic Energy']); g.pick(['Levelmon']); g.pick(['Next']); assert.ok(!g.q())
  assert.deepEqual(g.held('Levelmon'), ['Fire Energy', 'Psychic Energy']); assert.deepEqual(g.held('Next'), ['Psychic Energy']); assert.deepEqual(g.pile(g.room.game.rules.discard!).toSorted(), ['Fire Energy', 'Psychic Energy'])
  const ahead = match(t, ['Levelmon'], ['Wet'], { on: { a: ['Fire Energy', 'Water Energy'], b: ['Water Energy'] } }); ahead.add(['Psychic Energy'], 0, ahead.room.game.rules.discard!)
  ahead.attack(); assert.ok(!ahead.q()); assert.deepEqual(ahead.pile(ahead.room.game.rules.discard!), ['Psychic Energy'])
})

test('an attack that needs three more Prize cards attaches all Lightning Energy from the discard pile', t => {
  const g = match(t, ['Lastrow', 'Next'], ['Wet'], { on: { a: ['Lightning Energy'] } }); g.add(['Lightning Energy', 'Lightning Energy', 'Water Energy'], 0, g.room.game.rules.discard!)
  g.add(['Marker', 'Marker', 'Marker', 'Marker', 'Marker'], 0, 'Prizes'); g.add(['Marker', 'Marker'], 1, 'Prizes')
  g.attack(); g.pick(['Lastrow']); g.pick(['Next']); assert.ok(!g.q())
  assert.deepEqual([g.held('Lastrow'), g.held('Next')], [['Lightning Energy', 'Lightning Energy'], ['Lightning Energy']]); assert.deepEqual(g.pile(g.room.game.rules.discard!), ['Water Energy'])
  const not = match(t, ['Lastrow'], ['Wet'], { on: { a: ['Lightning Energy'] } }); not.add(['Lightning Energy'], 0, not.room.game.rules.discard!)
  not.add(['Marker', 'Marker', 'Marker', 'Marker'], 0, 'Prizes'); not.add(['Marker', 'Marker'], 1, 'Prizes')
  not.a.do({ do: 'attack' }); assert.ok(!(not.q()?.choices ?? []).some(c => c.port === 'attack')); assert.deepEqual(not.pile(not.room.game.rules.discard!), ['Lightning Energy'])
})

test('a Pokemon searches the deck for a Basic Energy for each Benched namesake', t => {
  const g = match(t, ['Pupmon', 'Pupmon', 'Pupmon'], ['Plain'], { on: { a: ['Darkness Energy'] } }); g.add(['Darkness Energy', 'Darkness Energy', 'Fire Energy'], 0)
  g.attack(); g.pick(['Darkness Energy']); g.pick(['Darkness Energy']); assert.ok(!g.q())
  const puppies = g.cards('Pupmon'); assert.equal(puppies.length, 3)
  assert.deepEqual(puppies.map(p => g.heldBy(p)).map(h => h.filter(n => n === 'Darkness Energy').length), [1, 1, 1])
  assert.deepEqual(g.pile(g.room.game.rules.deck!), ['Fire Energy'])
  const bare = match(t, ['Pupmon'], ['Plain'], { on: { a: ['Darkness Energy'] } }); bare.add(['Darkness Energy'], 0); bare.attack(); assert.ok(!bare.q()); assert.deepEqual(bare.held('Pupmon'), ['Darkness Energy'])
  const l = readPokemon({ name: 'Lunarmon', hp: '100', text: 'Ability: Party. Once during your turn, if this Pokemon is in the Active Spot, for each of your Benched Lunarmon, you may search your deck for a [P] Energy card and attach it to that Lunarmon. Then, shuffle your deck. | [C] Tap: 10 damage.' })[0]
  assert.equal(l.kind, 'ability')
})

test('the top six cards give one basic Energy to a Basic Pokemon on the Bench', t => {
  const g = match(t, ['Plain', 'Next'], ['Wet'], { hand: ['Sipcase'], on: { a: ['Fire Energy'] } })
  g.add(['Deep1', 'Deep2', 'Marker', 'Odd Energy', 'Water Energy', 'Water Energy', 'Marker', 'Marker'], 0)
  g.play('Sipcase'); assert.ok(!g.q(g.b)); const qq = g.q()!; assert.ok(qq.cards); assert.deepEqual(qq.cards.filter(c => c.ok).map(c => c.front.name), ['Water Energy', 'Water Energy'])
  g.pick(['Water Energy']); assert.ok(!g.q()); assert.deepEqual(g.held('Next'), ['Water Energy']); assert.ok(!g.held('Plain').some(n => n === 'Water Energy'))
  assert.equal(g.pile(g.room.game.rules.deck!).length, 7); assert.ok(g.pile(g.room.game.rules.deck!).includes('Odd Energy'))
  const none = match(t, ['Plain', 'Next'], ['Wet'], { hand: ['Sipcase'], on: { a: ['Fire Energy'] } }); none.add(['Marker', 'Marker', 'Marker', 'Marker', 'Marker', 'Odd Energy'], 0)
  none.play('Sipcase'); assert.ok(!none.q()?.cards?.some(c => c.ok)); assert.deepEqual(none.held('Next'), [])
})

test('all Special Energy is discarded from every Pokemon, and basic Energy stays', t => {
  const g = match(t, ['Purgebird'], ['Plain'], { on: { a: ['Fire Energy', 'Odd Energy'], b: ['Water Energy', 'Odd Energy'] } })
  g.attack(); assert.ok(!g.q()); assert.deepEqual(g.held('Purgebird'), ['Fire Energy']); assert.deepEqual(g.held('Plain', 1), ['Water Energy'])
  assert.deepEqual(g.pile(g.room.game.rules.discard!).toSorted(), ['Odd Energy']); assert.deepEqual(g.pile(g.room.game.rules.discard!, 1).toSorted(), ['Odd Energy'])
})

test('a Basic Energy from the hand is attached and then two damage counters leave that Pokemon', t => {
  const g = match(t, ['Patmouse', 'Next'], ['Plain'], { hand: ['Grass Energy', 'Odd Energy'], on: { a: ['Fire Energy'] } }); g.card('Next')!.counters.white = 3
  g.attack(); const pickq = g.q()!; assert.ok(pickq.cards); assert.deepEqual(pickq.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Patmouse'])
  g.pick(['Next']); assert.ok(!g.q())
  assert.deepEqual(g.held('Next'), ['Grass Energy']); assert.equal(g.harm('Next', 0), 10)
  const none = match(t, ['Patmouse', 'Next'], ['Plain'], { hand: ['Odd Energy'], on: { a: ['Fire Energy'] } }); none.card('Next')!.counters.white = 3
  none.attack(); assert.ok(!none.q()); assert.equal(none.harm('Next', 0), 30); assert.deepEqual(none.held('Next'), [])
})

test('healing counts only the named Energy attached to the Pokemon', t => {
  const g = match(t, ['Mendmoth'], ['Plain'], { on: { a: ['Fire Energy', 'Odd Energy', 'Odd Energy', 'Water Energy'] } }); g.card('Mendmoth')!.counters.white = 5
  g.attack(); assert.equal(g.harm('Mendmoth', 0), 10)
  const none = match(t, ['Mendmoth'], ['Plain'], { on: { a: ['Fire Energy'] } }); none.card('Mendmoth')!.counters.white = 5
  none.attack(); assert.equal(none.harm('Mendmoth', 0), 50)
})

test('the ability heals only with a basic Fire Energy attached', t => {
  const g = match(t, ['Emberwing'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.card('Emberwing')!.counters.white = 5
  g.use('Emberwing'); assert.ok(!g.q()); assert.equal(g.harm('Emberwing', 0), 0)
  const special = match(t, ['Emberwing'], ['Plain'], { on: { a: ['Odd Fire'] } }); special.card('Emberwing')!.counters.white = 5
  special.use('Emberwing'); assert.ok(!special.q()); assert.equal(special.harm('Emberwing', 0), 50)
})

test('an Ability removes Weakness while Metal Energy is attached', t => {
  for (const [on, damage] of [[['Metal Energy'], 20], [['Fire Energy'], 40]] as const) {
    const g = duel(t, CARDS, ['Glintling'], ['Alloyhide'], { a: ['Fire Energy'], b: [...on] })
    const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const qq = g.q(); if (qq?.choices.some(c => c.port === 'attack')) g.a.do({ do: 'answer', step: qq.step, port: 'attack', value: qq.choices.find(c => c.port === 'attack')!.value }) }
    go(); assert.equal((g.card('Alloyhide', 1)!.counters.white ?? 0) * 10, damage, on.join())
  }
})

test('a period after If tails still gives self damage for each Lightning Energy', t => {
  for (const [heads, self] of [[true, 0], [false, 20]] as const) {
    const g = match(t, ['Voltfin'], ['Plain'], { on: { a: ['Lightning Energy', 'Lightning Energy'] }, coins: [heads] })
    g.attack(); assert.equal(g.harm('Plain'), 40); assert.equal(g.harm('Voltfin', 0), self)
  }
})

test('a power discards a basic Energy from one Pokemon and attaches a basic Energy from the discard pile to it', t => {
  const g = match(t, ['Parceling', 'Next'], ['Plain'], { hand: ['Water Energy', 'Grass Energy'] }); g.tie('Water Energy', 'Next'); g.add(['Grass Energy', 'Odd Energy'], 0, g.room.game.rules.discard!)
  g.use('Parceling'); const pickq = g.q()!; assert.ok(pickq.cards); assert.deepEqual(pickq.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Grass Energy', 'Water Energy'])
  g.pick(['Grass Energy']); assert.ok(!g.q()); assert.deepEqual(g.held('Next'), ['Grass Energy']); assert.deepEqual(g.pile(g.room.game.rules.discard!).toSorted(), ['Odd Energy', 'Water Energy'])
})

test('a card put onto the Bench from the discard pile then gets an Energy from the discard pile', t => {
  const g = match(t, ['Scooperling'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Small', 'Water Energy', 'Odd Energy'], 0, g.room.game.rules.discard!)
  g.attack(); assert.ok(g.q()?.cards); g.pick(['Water Energy']); assert.ok(!g.q())
  assert.ok(g.card('Small')); assert.deepEqual(g.held('Small'), ['Water Energy']); assert.deepEqual(g.pile(g.room.game.rules.discard!), ['Odd Energy'])
})

test('a Basic Pokemon and up to two basic Energy from the deck are put onto the Bench and attached', t => {
  const g = match(t, ['Egglet'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Marker', 'Water Energy', 'Water Energy', 'Odd Energy', 'Next'], 0)
  g.attack(); const qq = g.q()!; assert.ok(qq.cards); assert.deepEqual(qq.cards.filter(c => c.ok).map(c => c.front.name), ['Next'])
  g.pick(['Next']); const energies = g.q()!; assert.ok(energies.cards); assert.deepEqual(energies.cards.filter(c => c.ok).map(c => c.front.name), ['Water Energy', 'Water Energy']); assert.equal(energies.most, 2)
  g.pick(['Water Energy', 'Water Energy']); assert.ok(!g.q()); assert.ok(g.card('Next')); assert.deepEqual(g.held('Next').toSorted(), ['Water Energy', 'Water Energy']); assert.deepEqual(g.pile(g.room.game.rules.deck!).toSorted(), ['Marker', 'Odd Energy'])
})

test('two basic Energy from the discard pile attach to the attacker, or one if only one is there', t => {
  const g = match(t, ['Retriever'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Water Energy', 'Odd Energy'], 0, g.room.game.rules.discard!)
  g.attack(); assert.ok(!g.q()); assert.deepEqual(g.held('Retriever').toSorted(), ['Fire Energy', 'Water Energy']); assert.deepEqual(g.pile(g.room.game.rules.discard!).toSorted(), ['Odd Energy'])
  const empty = match(t, ['Retriever'], ['Plain'], { on: { a: ['Fire Energy'] } }); empty.attack(); assert.ok(!empty.q()); assert.deepEqual(empty.held('Retriever'), ['Fire Energy'])
  const charge = match(t, ['Plain'], ['Wet'], { hand: ['Voltpack'], coins: [true] }); charge.add(['Water Energy'], 0, charge.room.game.rules.discard!)
  charge.play('Voltpack'); assert.ok(!charge.q()); assert.equal(charge.pile(charge.room.game.rules.deck!).filter(n => n === 'Water Energy').length, 1); assert.deepEqual(charge.pile(charge.room.game.rules.discard!), ['Voltpack'])
})
