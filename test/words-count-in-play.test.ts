import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const LOST = 'Lost Zone'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Pebble: mon(), Fluff: mon(), Tough: mon(undefined, { Resistance: 'Fire -20' }), Mossbit: mon(), Tidedrop: mon(), Spriglet: mon(), Wisplet: mon(),
  Root: mon(), Stem: mon(undefined, { Stage: 'Stage 1 - Root' }), Bud: mon(undefined, { Stage: 'Stage 2 - Stem' }),
  Darkling: mon(undefined, { Type: 'Darkness' }), 'Dark Wing': mon(undefined, { Type: 'Water' }),
  Sparkix: mon(undefined, { Type: 'Lightning' }), Trinket: item('Draw a card.'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' },
  Maulix: mon('[C] Maul: 30+ damage. This attack does 30 damage plus 20 damage times the number of your opponent\'s Benched Pokemon minus the number of your Benched Pokemon. (For example, if your opponent has 3 Benched Pokemon and you have 1, this attack will do 30 damage plus 40 more damage.)'),
  Seekling: mon('[C] Seek: Search your deck for a number of [L] Energy cards up to the number of Seekling in play (both yours and your opponent\'s) and attach them to Seekling. Shuffle your deck afterward.'),
  Hurlix: mon('[C] Hurl: Look at your opponent\'s hand and choose a number of Pokemon you find there up to the number of [P] Energy attached to Hurlix. Put the Pokemon you chose in the Lost Zone.'),
  Hollowix: mon('[C] Hollow: Choose a number of your opponent\'s Stage 1 or Stage 2 Evolved Pokemon up to the amount of Energy attached to Hollowix. Remove the highest Stage Evolution card from each of those Pokemon and put those cards back into your opponent\'s hand.'),
  Tailix: mon('[L] Tail: Choose Basic [L] Energy cards from your discard pile up to the amount of Energy attached to all of your opponent\'s Pokemon and attach them to your [L] Pokemon in any way you like.', { Type: 'Lightning' }),
  Sparkwhip: mon('[C] Whip: Choose a number of your opponent\'s Pokemon up to the amount of Energy attached to Sparkwhip. This attack does 20 damage to each of them.'),
  Benchwhip: mon('[C] Whip: 60 damage. Choose a number of your opponent\'s Benched Pokemon up to the amount of [M] Energy attached to Benchwhip. This attack does 20 damage to each of them. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'),
  Heatix: mon('Poke-Power: Warmover. Once during your turn (before your attack), you may count the total number of Energy cards attached to all of your Pokemon and all of your opponent\'s Pokemon. If your opponent has more total Energy cards attached, you may search your deck for 1 [R] Energy card and attach it to 1 of your Benched Pokemon, if any. Shuffle your deck afterward. This power can\'t be used if Heatix is affected by a Special Condition. | [C] Tap: 10 damage.'),
  Tentix: mon('Poke-Power: Graspix. Once during your turn (before your attack), as long as the number of Energy cards attached to the Defending Pokemon is less than the number of Energy cards attached to your Active Pokemon, you may choose an Energy card, if any in your opponent\'s discard pile and attach it to the Defending Pokemon. This power can\'t be used if Tentix is affected by a Special Condition. | [C] Tap: 10 damage.'),
  Chantix: mon('[C] Chant: Count the number of Basic Pokemon or Evolution cards in your discard pile. Put that many damage counters on the Defending Pokemon. You can\'t put more than 6 damage counters on the Defending Pokemon in this way.'),
  Countix: mon('[C] Count: 50+ damage. Count the number of Pokemon you have in play with damage counters on them. Flip a coin. If heads, this attack does 50 damage plus 10 more damage for each of those Pokemon.'),
  Growix: mon('[C] Grow: Count the number of your opponent\'s Pokemon. Search your deck for up to that number of Basic Pokemon and put them onto your Bench. Shuffle your deck afterward.'),
  Slashix: mon('[C] Slash: 30 damage. As long as the Defending Pokemon\'s remaining HP is 60 or less, this attack\'s base damage is 60 instead of 30.'),
  Playix: mon('[C] Swipe: 10 damage. If you played Playix from your hand during this turn, this attack\'s base damage is 40 instead of 10.'),
  Darkix: mon('[C] Punish: 40+ damage. If the Defending Pokemon is a [D] Pokemon or has Dark in its name, this attack does 40 damage plus 30 more damage.'),
  Moveix: mon('Poke-Power: Burstix Power. Once during your turn when you play Moveix from your hand to evolve 1 of your Pokemon, count the number of your opponent\'s Benched Pokemon. You may search your deck for up to that number of [R] Energy cards and attach them to 1 of your [R] Pokemon. Shuffle your deck afterward. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Root' }),
  Eggix: mon('Poke-Power: Eggix Power. Once during your turn (before your attack), if Root is anywhere under Eggix, you may choose a number of cards in your hand up to the amount of Energy attached to Eggix and put those cards on top of your deck. Shuffle your deck afterward. Then, draw that many cards. This power can\'t be used if Eggix is affected by a Special Condition. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Root' }),
  Miraclix: mon('[C] Miracle: Flip 3 coins. Choose a number of your Pokemon in play up to the number of heads. For each of those Pokemon, search your deck for a card that evolves from that Pokemon and put it onto that Pokemon to evolve it. Then, shuffle your deck.'),
  Sprayix: mon('[C] Spray: 30 damage. Choose 3 of your opponent\'s Benched Pokemon and this attack does 10 damage to each of them. (Don\'t apply Weakness and Resistance for Benched Pokemon.) If your opponent has fewer than 3 Benched Pokemon, do the damage to each of them.'),
}

const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; discard?: string[]; bHand?: string[]; bDeck?: string[]; bDiscard?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Pebble'], o.on, o.hand ?? []), { game } = g.room, { rules } = game
  let coin = 0; game.coin = () => o.coins?.[coin++] ?? true
  if (!rules.zones.some(z => z.label === LOST)) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: LOST, label: LOST })
  for (const s of Object.values(game.data.seats)) s.piles[LOST] ??= []
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.discard ?? [], 0, rules.discard!); add(o.bDeck ?? [], 1); add(o.bHand ?? [], 1, HAND); add(o.bDiscard ?? [], 1, rules.discard!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), hand = (seat = 0) => pile(HAND, seat).toSorted(), lost = (seat = 0) => pile(LOST, seat)
  const q = (seat = 0) => g.q(seat ? g.b : g.a)
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const v = seat ? g.b : g.a, qq = g.q(v), cards: Card[] = qq?.cards ?? []; assert.ok(qq && qq.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c: Card | undefined = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(c => c.ok).map(c => c.front.name)}`); ids.push(c.id) }
    v.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const use = (name: string) => {
    const c = g.card(name); assert.ok(c, name); g.a.do({ do: 'ability', id: c.id })
    for (let i = 0; i < 3; i++) { const qq = q(); if (!qq) break; const p = qq.choices.find(c => c.port === 'power' && c.label === 'Use it') ?? qq.choices.find(c => c.port === 'power'); if (p) { g.a.do({ do: 'answer', step: qq.step, port: 'power', value: p.value }); continue } const y = qq.choices.find(c => c.port === 'yes'); if (y) { g.a.do({ do: 'answer', step: qq.step, port: 'yes' }); continue } break }
  }
  const attack = (name?: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const qq = q(); if (qq?.choices[0]?.port === 'attack') { const c = name ? qq.choices.find(c => c.port === 'attack' && c.label.startsWith(name)) : qq.choices[0]; assert.ok(c, `${name ?? 'attack'} is not offered`); g.a.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value }) } }
  return { ...g, rules, add, pile, hand, lost, q, pick, use, attack, energy: (n: string, seat = 0) => g.data.table.filter(c => c.on === g.card(n, seat)?.id).map(c => g.data.prints[c.print].name).toSorted(), hurt: (n: string, k: number, seat = 0) => { const c = g.card(n, seat); assert.ok(c, n); c.counters.white = k }, log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}

test('benched Pokemon are compared by a subtraction that never goes below zero', t => {
  const g = match(t, { anns: ['Maulix'], bobs: ['Pebble', 'Mossbit', 'Tidedrop', 'Spriglet'], on: { a: ['Fire Energy'] } })
  g.hit(); assert.equal(g.harm('Pebble'), 90)
  const h = match(t, { anns: ['Maulix', 'Mossbit', 'Tidedrop'], bobs: ['Pebble', 'Spriglet'], on: { a: ['Fire Energy'] } })
  h.hit(); assert.equal(h.harm('Pebble'), 30)
  const e = match(t, { anns: ['Maulix', 'Mossbit'], bobs: ['Pebble', 'Spriglet'], on: { a: ['Fire Energy'] } })
  e.hit(); assert.equal(e.harm('Pebble'), 30)
})

test('Energy is searched and attached up to how many of the named Pokemon are in play on both sides', t => {
  const g = match(t, { anns: ['Seekling'], bobs: ['Seekling', 'Mossbit'], on: { a: ['Lightning Energy'] }, deck: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Trinket'] })
  g.attack(); const q = g.q()!; assert.equal(q.most, 2); assert.equal(q.least, 0); g.pick(['Lightning Energy', 'Lightning Energy'])
  assert.deepEqual(g.energy('Seekling'), ['Lightning Energy', 'Lightning Energy', 'Lightning Energy']); assert.match(g.log(), /shuffle/)
  const h = match(t, { anns: ['Seekling'], bobs: ['Seekling', 'Mossbit'], on: { a: ['Lightning Energy'] }, deck: ['Lightning Energy', 'Lightning Energy'], discard: ['Trinket'] })
  h.attack(); assert.equal(h.q()!.most, 2); h.pick([]); assert.deepEqual(h.energy('Seekling'), ['Lightning Energy'])
})

test('Pokemon in the revealed hand are sent to the Lost Zone up to the Energy on this Pokemon, and none may be chosen', t => {
  const g = match(t, { anns: ['Hurlix'], bobs: ['Pebble'], on: { a: ['Psychic Energy', 'Psychic Energy'] }, bHand: ['Mossbit', 'Tidedrop', 'Trinket'] })
  g.attack(); const q = g.q()!; assert.equal(q.least, 0); assert.equal(q.most, 2); assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Mossbit', 'Tidedrop'])
  g.pick(['Mossbit', 'Tidedrop']); assert.deepEqual(g.lost(1).toSorted(), ['Mossbit', 'Tidedrop']); assert.deepEqual(g.hand(1), ['Trinket'])
  const h = match(t, { anns: ['Hurlix'], bobs: ['Pebble'], on: { a: ['Psychic Energy'] }, bHand: ['Mossbit'] })
  h.attack(); assert.equal(h.q()!.most, 1); h.pick([]); assert.deepEqual(h.lost(1), []); assert.deepEqual(h.hand(1), ['Mossbit'])
})

test('up to the Energy on this Pokemon, evolved Pokemon of the opponent are devolved into their hand', t => {
  const g = match(t, { anns: ['Hollowix'], bobs: ['Pebble', 'Root', 'Stem'], on: { a: ['Psychic Energy'] } })
  const root = g.card('Root', 1)!, stem = g.card('Stem', 1)!; root.on = stem.id; root.under = true
  g.attack(); assert.equal(g.q()!.most, 1); g.pick(['Stem']); assert.equal(g.card('Stem', 1), undefined); assert.ok(g.card('Root', 1)); assert.ok(g.hand(1).includes('Stem'))
  const h = match(t, { anns: ['Hollowix'], bobs: ['Pebble', 'Root', 'Stem'], on: { a: ['Psychic Energy'] } })
  const r2 = h.card('Root', 1)!, s2 = h.card('Stem', 1)!; r2.on = s2.id; r2.under = true
  h.attack(); assert.equal(h.q()!.least, 0); h.pick([]); assert.ok(h.card('Stem', 1)); assert.ok(!h.hand(1).includes('Stem'))
})

test('Basic Energy in the discard pile is attached to the right-type Pokemon in any way one likes', t => {
  const g = match(t, { anns: ['Tailix', 'Sparkix'], bobs: ['Pebble'], on: { a: ['Lightning Energy'], b: ['Fire Energy', 'Fire Energy'] }, discard: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Trinket'] })
  g.attack(); const q = g.q()!; assert.equal(q.most, 2); assert.equal(q.least, 0); g.pick(['Lightning Energy', 'Lightning Energy'])
  g.pick(['Sparkix']); g.pick(['Tailix']); assert.deepEqual(g.energy('Sparkix'), ['Lightning Energy']); assert.deepEqual(g.energy('Tailix'), ['Lightning Energy', 'Lightning Energy']); assert.equal(g.pile(g.rules.discard!).length, 2)
  const h = match(t, { anns: ['Tailix'], bobs: ['Pebble'], on: { a: ['Lightning Energy'] }, discard: ['Lightning Energy'] })
  h.attack(); assert.ok(!h.q()); assert.deepEqual(h.energy('Tailix'), ['Lightning Energy']); assert.ok(h.pile(h.rules.discard!).includes('Lightning Energy'))
})

test('a Power that compares all Energy on both sides searches only when the opponent has more', t => {
  const g = match(t, { anns: ['Heatix', 'Sparkix'], bobs: ['Pebble'], on: { a: [], b: ['Fire Energy'] }, deck: ['Fire Energy'] })
  g.use('Heatix'); g.pick(['Fire Energy']); assert.deepEqual(g.energy('Sparkix'), ['Fire Energy'])
  const h = match(t, { anns: ['Heatix', 'Sparkix'], bobs: ['Pebble'], on: { a: [], b: [] }, deck: ['Fire Energy'] })
  h.use('Heatix'); assert.ok(!h.q()); assert.ok(h.pile(h.rules.deck!).includes('Fire Energy'))
})

test('a Power that compares Energy cards on the defender and the Active Pokemon takes an Energy from the discard pile', t => {
  const g = match(t, { anns: ['Tentix'], bobs: ['Pebble'], on: { a: ['Fire Energy', 'Water Energy'], b: ['Fire Energy'] }, bDiscard: ['Fire Energy'] })
  g.use('Tentix'); assert.ok(!g.q()); assert.deepEqual(g.energy('Pebble', 1), ['Fire Energy', 'Fire Energy']); assert.deepEqual(g.pile(g.rules.discard!, 1), [])
  const h = match(t, { anns: ['Tentix'], bobs: ['Pebble'], on: { a: ['Water Energy'], b: ['Fire Energy', 'Water Energy'] }, bDiscard: ['Fire Energy'] })
  h.use('Tentix'); assert.ok(!h.q()); assert.deepEqual(h.energy('Pebble', 1), ['Fire Energy', 'Water Energy']); assert.deepEqual(h.pile(h.rules.discard!, 1), ['Fire Energy'])
})

test('Basic and Evolution cards in the discard pile become damage counters, capped at six', t => {
  const g = match(t, { anns: ['Chantix'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, discard: ['Mossbit', 'Root', 'Stem', 'Fire Energy', 'Water Energy'] })
  g.attack(); assert.equal(g.harm('Pebble'), 30)
  const h = match(t, { anns: ['Chantix'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, discard: ['Mossbit', 'Tidedrop', 'Spriglet', 'Wisplet', 'Root', 'Stem', 'Bud', 'Darkling', 'Trinket'] })
  h.attack(); assert.equal(h.harm('Pebble'), 60)
})

test('Pokemon in play with damage counters are counted, and a coin decides whether more damage is added', t => {
  const g = match(t, { anns: ['Countix', 'Mossbit'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, coins: [true] })
  g.hurt('Countix', 1); g.attack(); assert.equal(g.harm('Pebble'), 60)
  const h = match(t, { anns: ['Countix', 'Mossbit'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, coins: [false] })
  h.hurt('Countix', 1); h.attack(); assert.equal(h.harm('Pebble'), 50)
  const i = match(t, { anns: ['Countix', 'Mossbit'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, coins: [true] })
  i.hurt('Countix', 1); i.hurt('Mossbit', 2); i.attack(); assert.equal(i.harm('Pebble'), 70)
})

test('the number of the opponent\'s Pokemon is searched as Basic Pokemon onto the Bench', t => {
  const g = match(t, { anns: ['Growix'], bobs: ['Pebble', 'Mossbit', 'Tidedrop'], on: { a: ['Fire Energy'] }, deck: ['Spriglet', 'Wisplet', 'Fluff', 'Trinket'] })
  g.attack(); const q = g.q()!; assert.equal(q.most, 3); assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fluff', 'Spriglet', 'Wisplet']); g.pick(['Spriglet', 'Wisplet'])
  assert.equal(g.slot('Spriglet'), 'bench'); assert.equal(g.slot('Wisplet'), 'bench')
  const h = match(t, { anns: ['Growix'], bobs: ['Pebble', 'Mossbit'], on: { a: ['Fire Energy'] }, deck: ['Spriglet', 'Wisplet'] })
  h.attack(); assert.equal(h.q()!.most, 2); h.pick([]); assert.equal(h.card('Spriglet'), undefined); assert.ok(h.pile(h.rules.deck!).includes('Spriglet'))
})

test('the base damage of an attack changes with the remaining HP, or with having been played from the hand', t => {
  const g = match(t, { anns: ['Slashix'], bobs: ['Tough'], on: { a: ['Fire Energy'] } }); g.hit(); assert.equal(g.harm('Tough'), 10)
  const h = match(t, { anns: ['Slashix'], bobs: ['Tough'], on: { a: ['Fire Energy'] } }); h.hurt('Tough', 14, 1); h.hit(); assert.equal(h.harm('Tough'), 180)
  const i = match(t, { anns: ['Slashix'], bobs: ['Tough'], on: { a: ['Fire Energy'] } }); i.hurt('Tough', 13, 1); i.hit(); assert.equal(i.harm('Tough'), 140)
  const p = match(t, { anns: ['Playix'], bobs: ['Pebble'], on: { a: ['Fire Energy'] } }); p.hit(); assert.equal(p.harm('Pebble'), 10)
  const q = match(t, { anns: ['Playix'], bobs: ['Pebble'], on: { a: ['Fire Energy'] } }); q.data.sent = [q.data.prints.findIndex(p => p.name === 'Playix')]; q.hit(); assert.equal(q.harm('Pebble'), 40)
})

test('a Pokemon is weak to a Dark type or to Dark in its name', t => {
  for (const [foe, n] of [['Darkling', 70], ['Dark Wing', 70], ['Mossbit', 40]] as const) { const g = match(t, { anns: ['Darkix'], bobs: [foe], on: { a: ['Fire Energy'] } }); g.hit(); assert.equal(g.harm(foe), n, foe) }
})

test('choosing up to the Energy on this Pokemon damages each chosen Pokemon', t => {
  const g = match(t, { anns: ['Sparkwhip'], bobs: ['Pebble', 'Mossbit', 'Tidedrop'], on: { a: ['Fire Energy', 'Water Energy'] } })
  g.attack(); assert.equal(g.q()!.most, 2); assert.equal(g.q()!.least, 0); g.pick(['Pebble', 'Mossbit'])
  assert.deepEqual([g.harm('Pebble'), g.harm('Mossbit'), g.harm('Tidedrop')], [20, 20, 0])
  const k = match(t, { anns: ['Sparkwhip'], bobs: ['Pebble', 'Mossbit'], on: { a: ['Fire Energy'] } })
  k.attack(); assert.equal(k.q()!.most, 1); k.pick(['Pebble']); assert.deepEqual([k.harm('Pebble'), k.harm('Mossbit')], [20, 0])
  const h = match(t, { anns: ['Benchwhip'], bobs: ['Pebble', 'Mossbit', 'Tidedrop'], on: { a: ['Fire Energy', 'Metal Energy', 'Metal Energy'] } })
  h.attack(); assert.equal(h.q()!.most, 2); h.pick(['Mossbit', 'Tidedrop']); assert.deepEqual([h.harm('Pebble'), h.harm('Mossbit'), h.harm('Tidedrop')], [60, 20, 20])
})

test('fewer Benched Pokemon than asked takes the damage on each of them', t => {
  const g = match(t, { anns: ['Sprayix'], bobs: ['Pebble', 'Mossbit'], on: { a: ['Fire Energy'] } })
  g.attack(); assert.deepEqual([g.harm('Pebble'), g.harm('Mossbit')], [30, 10])
})

test('complicated powers and attacks about counting in play are read whole', () => {
  for (const [name, text, kind] of [
    ['Moveix', CARDS.Moveix.Text, 'ability'], ['Eggix', CARDS.Eggix.Text, 'ability'],
  ] as const) assert.equal(readPokemon({ name, hp: '100', text })[0].kind, kind, name)
  const t = readPokemon({ name: 'Miraclix', hp: '100', text: CARDS.Miraclix.Text })[0] as { kind: string; steps?: unknown[] }
  assert.equal(t.kind, 'attack'); assert.equal(t.steps?.length, 3)
})

test('a chosen Pokemon in play evolves from the deck after the coins say how many may be chosen', t => {
  const g = match(t, { anns: ['Miraclix', 'Root'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, deck: ['Stem', 'Trinket'], coins: [true, false, false] })
  g.attack(); assert.equal(g.q()!.most, 1); g.pick(['Root']); g.pick(['Stem']); assert.equal(g.slot('Stem'), 'bench'); assert.equal(g.card('Root')!.on, g.card('Stem')!.id)
  const h = match(t, { anns: ['Miraclix', 'Root'], bobs: ['Pebble'], on: { a: ['Fire Energy'] }, deck: ['Stem'], coins: [false, false, false] })
  h.attack(); if (h.q()) { assert.equal(h.q()!.most, 0); h.pick([]) } assert.ok(!h.q()); assert.equal(h.slot('Root'), 'bench'); assert.ok(h.pile(h.rules.deck!).includes('Stem'))
})

test('cards chosen from hand go on top, the deck is shuffled, and that many are drawn', t => {
  const g = match(t, { anns: ['Eggix', 'Root'], bobs: ['Pebble'], hand: ['Mossbit', 'Tidedrop'], deck: ['Spriglet', 'Wisplet', 'Fluff'], on: { a: ['Fire Energy', 'Water Energy'] } })
  const root = g.card('Root', 0)!; root.on = g.card('Eggix', 0)!.id; root.under = true
  g.use('Eggix'); const q = g.q()!; assert.equal(q.least, 0); assert.equal(q.most, 2); g.pick(['Mossbit', 'Tidedrop'])
  assert.ok(!g.q()); assert.equal(g.pile(g.rules.deck!).length, 3); assert.equal(g.hand().length, 2)
})
