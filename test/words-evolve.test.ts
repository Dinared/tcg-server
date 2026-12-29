import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readAttacks, readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), support = (Text: string) => ({ Stage: 'Trainer - Supporter', Text }), tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Weak: mon(), Other: mon(),
  Seed: mon(), Sprout: mon(undefined, { Stage: 'Stage 1 - Seed' }), Bud: mon(undefined, { Stage: 'Stage 1 - Seed' }), Bloom: mon(undefined, { Stage: 'Stage 2 - Sprout' }),
  GrownGx: mon(undefined, { Stage: 'Stage 1 (GX) - Seed' }),
  Mib: mon(), Mib2: mon(undefined, { Stage: 'Stage 1 - Mib' }), Nek: mon(), Nek2: mon(undefined, { Stage: 'Stage 1 - Nek' }),
  SporeEvo: mon('[C] Shift: Search your deck for a card that evolves from SporeEvo. Attach it to SporeEvo. This counts as evolving SporeEvo. Shuffle your deck afterward.', { Type: 'Grass' }),
  SporeEvo2: mon(undefined, { Stage: 'Stage 1 - SporeEvo', Type: 'Grass' }),
  Basker: mon('[C] Basker: Flip a coin. If heads, remove all damage counters from Basker. Search your deck for a card that evolves from Basker and attach that card to Basker. This counts as evolving Basker. Shuffle your deck afterward.', { Type: 'Grass' }),
  Basker2: mon(undefined, { Stage: 'Stage 1 - Basker', Type: 'Grass' }),
  Chain1: mon(undefined, { Stage: 'Stage 1 - Chain', Type: 'Grass' }), Chain2: mon(undefined, { Stage: 'Stage 2 - Chain1', Type: 'Grass' }),
  Chain: mon('[-] Chain: Search your deck for a card that evolves from 1 of your [G] Pokemon and put it onto that Pokemon to evolve it. If that Pokemon is now a Stage 1 Pokemon, search your deck for a Stage 2 Pokemon that evolves from that Pokemon and put it onto that Pokemon to evolve it. Then, shuffle your deck.', { Type: 'Grass' }),
  ActiveGrow: support('Search your deck for a card that evolves from your Active Pokemon (choose 1 if there are 2) and put it on your Active Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward.'),
  GxGrow: support('Search your deck for a Pokemon-GX that evolves from 1 of your Pokemon and put it onto that Pokemon to evolve it. Then, shuffle your deck. (You can\'t use this card during your first turn or on a Pokemon that was put into play this turn.) When you play this card, you may discard 2 other cards from your hand. If you do, search your deck for up to 2 basic Energy cards and attach them to the Pokemon you evolved in this way.'),
  DevHand: item('Choose 1 of your evolved Pokemon. Take the highest Stage Evolution card from that Pokemon and put it into your hand. (You can\'t evolve a Pokemon the turn you devolve it.)'),
  Spiral: mon('[C] Spiral: If your opponent has any Evolved Pokemon in play, choose 1 of them and flip a coin. If heads, remove the highest Stage Evolution card on that Pokemon and have your opponent shuffle it into his or her deck.'),
  Sporeling: mon('[C] Sporeling: Choose any number of your Mibs and Neks. Then, for each Pokemon you chose in this way, you may search your deck for a card that evolves from that Pokemon and attach it to that Pokemon. (This counts as evolving those Pokemon.) Shuffle your deck afterward.', { Type: 'Grass' }),
  Evo: mon('Pokemon Power: Bloom. Whenever you attach an Energy card to Evo, flip a coin. If heads, search your deck for a card that evolves from Evo that is the same type as the Energy card you attached to Evo. Attach that card to Evo. This counts as evolving Evo. Shuffle your deck afterward. This power can\'t be used if Evo is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.', { Type: 'Grass' }),
  EvoGrass: mon(undefined, { Stage: 'Stage 1 - Evo', Type: 'Grass' }), EvoFire: mon(undefined, { Stage: 'Stage 1 - Evo', Type: 'Fire' }), EvoWater: mon(undefined, { Stage: 'Stage 1 - Evo', Type: 'Water' }),
  HandEvo: mon('Poke-Power: Bloom. Whenever you attach an Energy card from your hand to HandEvo, you may search your deck for a card that evolves from HandEvo that is the same type as the Energy card you attached to HandEvo. Put that card onto HandEvo. (This counts as evolving HandEvo.) Shuffle your deck afterward. This power can\'t be used when you attach an Energy card to HandEvo as part of an attack\'s effect. | [-] Feed: Attach a basic Energy card from your hand to this Pokemon.', { Type: 'Fire' }),
  HandFire: mon(undefined, { Stage: 'Stage 1 - HandEvo', Type: 'Fire' }),
  Reawaken: mon('Poke-Power: Rebirth. Once during your turn (before your attack), you may flip a coin. If heads, search your deck for a card that evolves from Odd Shell and put it onto your Bench. Shuffle your deck afterward. Treat that card as a Basic Pokemon. This power can\'t be used if Reawaken is Asleep, Confused, or Paralyzed (or if your Bench is full). | [C] Tap: 10 damage.'),
  Capsule: item('Flip a coin. If heads, search your deck for a card that evolves from Odd Shell and put it onto your Bench or put a card that evolves from Odd Shell from your hand onto your Bench. Either way, treat the new card as a Basic Pokemon. If you searched your deck, shuffle it. (You can\'t play this card if your Bench is full.)'),
  Nymph: mon('Poke-Power: Nymph. Once during your turn (before your attack), if Nymph is your Active Pokemon, you may flip a coin, if heads search your deck for a card that evolves from Nymph and put it onto Nymph. (This counts as evolving Nymph.) Shuffle your deck afterward. This power can\'t be used if Nymph is affected by a Special Condition. | [C] Tap: 10 damage.'),
  Nymph2: mon(undefined, { Stage: 'Stage 1 - Nymph' }),
  TmGrow: { Stage: 'Trainer - Technical Machine', Text: "Attach this card to 1 of your Pokemon in play. That Pokemon may use this card's attack instead of its own. | [-] Tool Grow. Search your deck for a card that evolves from 1 of your Pokemon and put it onto that Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward." },
  TmDev: { Stage: 'Trainer - Technical Machine', Text: "Attach this card to 1 of your Pokemon in play. That Pokemon may use this card's attack instead of its own. | [-] Tool Dev. Choose 1 of your opponent's Evolved Pokemon (excluding Pokemon LV.X). Remove the highest Stage Evolution card from that Pokemon and put that card back into your opponent's hand." },
  RelicBuddy: support('Search your deck or discard pile for a Trainer card that has Fossil in its name or a Stage 1 or Stage 2 Evolution card that evolves from a Fossil. Show it to your opponent and put it into your hand. If you searched your deck, shuffle your deck afterward.'),
  'Odd Fossil': item('Nothing.'), FossilCub: mon(undefined, { Stage: 'Stage 1 - Odd Fossil' }), FossilKing: mon(undefined, { Stage: 'Stage 2 - Fossil Cub' }),
  SapCub: mon(undefined, { Stage: 'Stage 1 - Ancient Sap' }), FossilBasic: mon(undefined, { Stage: 'Basic' }),
  'Team Tide Blob': mon(), 'Team Tide Grow': mon(undefined, { Stage: 'Stage 1 - Team Tide Blob' }),
  Tideband: tool("Attach Tideband to 1 of your Pokemon with Team Tide in its name that doesn't already have a Pokemon Tool attached to it. If that Pokemon is Knocked Out, discard this card. | At any time between turns, if the Pokemon Tideband is attached to is your Active Pokemon, search your deck for a card that evolves from that Pokemon and put it on that Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward, then discard Tideband."),
  'Grass Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  'Any Energy': { Stage: 'Energy - Special', Text: 'While in play, Any Energy provides every type of Energy but provides only 1 Energy at a time.' },
  ShellCub: mon(undefined, { Stage: 'Stage 1 - Odd Shell' }),
}

const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; discard?: string[]; bHand?: string[]; bDeck?: string[]; bDiscard?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Next'], o.on, o.hand ?? []), { game } = g.room, rules = game.rules
  let coin = 0; game.coin = () => o.coins?.[coin++] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.discard ?? [], 0, rules.discard!); add(o.bDeck ?? [], 1); add(o.bHand ?? [], 1, HAND); add(o.bDiscard ?? [], 1, rules.discard!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), who = (seat = 0) => (seat ? g.b : g.a)
  const hand = (seat = 0) => pile(HAND, seat).toSorted(), gone = (seat = 0) => pile(rules.discard!, seat), deck = (seat = 0) => pile(rules.deck!, seat)
  const say = (label: string, seat = 0) => { const q = g.q(who(seat)); assert.ok(q, `no question for ${label}`); const c = q.choices.find(x => x.label === label); assert.ok(c, `${label} is not among ${q.choices.map(x => x.label)}`); who(seat).do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const q = g.q(who(seat)), cards: Card[] = q?.cards ?? []; assert.ok(q && q.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c: Card | undefined = cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const useAbility = (name: string) => { const c = g.card(name); assert.ok(c, name); g.a.do({ do: 'ability', id: c.id }); const q = g.q(); if (q) { const c0 = q.choices.find(x => x.port === 'power' && x.label === 'Use it') ?? q.choices.find(x => x.port === 'power'); if (c0) g.a.do({ do: 'answer', step: q.step, port: c0.port, value: c0.value }) } }
  const attack = (name: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') { const c = q.choices.find(x => x.port === 'attack' && x.label.startsWith(name)); assert.ok(c, `${name} is not among ${q.choices.map(x => x.label)}`); g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } }
  const attach = (name: string, to: string, seat = 0) => { const v = who(seat), c = v.hand().find(x => x.front.name === name); assert.ok(c, `${name} in hand`); v.do({ do: 'attach', ids: [c.id], to: g.card(to, seat).id }) }
  const evolve = (name: string, onto: string, seat = 0) => { const v = who(seat), c = v.hand().find(x => x.front.name === name); assert.ok(c, `${name} in hand`); v.do({ do: 'evolve', id: c.id, on: g.card(onto, seat).id }) }
  const log = () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n')
  return { ...g, add, pile, hand, gone, deck, say, pick, play, useAbility, attack, attach, evolve, log }
}

const okNames = (g: ReturnType<typeof match>) => g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted() ?? []


test('a search evolves twice only when the first card is a Stage 1', t => {
  const g = match(t, { anns: ['Chain'], deck: ['Chain1', 'Chain2', 'Other', 'Zed'] }); g.attack('Chain')
  assert.deepEqual(okNames(g), ['Chain1']); g.pick(['Chain1']); assert.deepEqual(okNames(g), ['Chain2']); g.pick(['Chain2']); assert.ok(!g.q()); assert.equal(g.slot('Chain2'), 'active'); assert.ok(g.card('Chain')); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Chain'], deck: ['Chain1', 'Chain2', 'Other', 'Zed'] }); h.attack('Chain'); h.pick([]); assert.ok(!h.q()); assert.equal(h.slot('Chain'), 'active'); assert.match(h.log(), /shuffles their/)
})

test('a search of the Active Pokemon picks only one of two cards', t => {
  const g = match(t, { anns: ['Seed'], hand: ['ActiveGrow'], deck: ['Sprout', 'Bud', 'Other'] }); g.play('ActiveGrow'); assert.deepEqual(okNames(g), ['Bud', 'Sprout']); g.pick(['Sprout']); assert.ok(!g.q()); assert.equal(g.slot('Sprout'), 'active'); assert.ok(!g.card('Bud')); assert.deepEqual(g.deck().toSorted(), ['Bud', 'Other']); assert.match(g.log(), /shuffles their/)
})

test('a coin for healing does not stop the evolution search', t => {
  for (const heads of [true, false]) {
    const g = match(t, { anns: ['Basker'], on: { a: ['Fire Energy'] }, deck: ['Basker2', 'Other', 'Zed'], coins: [heads] }); g.card('Basker').counters.white = 3; g.attack('Basker'); assert.equal(g.harm('Basker', 0), heads ? 0 : 30); assert.deepEqual(okNames(g), ['Basker2']); g.pick(['Basker2']); assert.ok(!g.q()); assert.equal(g.slot('Basker2'), 'active'); assert.match(g.log(), /shuffles their/)
  }
})

test('any number of named Pokemon can each evolve from the deck', t => {
  const g = match(t, { anns: ['Sporeling', 'Mib', 'Nek'], on: { a: ['Fire Energy'] }, deck: ['Mib2', 'Nek2', 'Other', 'Zed'] }); g.attack('Sporeling')
  assert.deepEqual(okNames(g), ['Mib', 'Nek']); g.pick(['Mib', 'Nek']); g.say('Yes'); assert.deepEqual(okNames(g), ['Mib2']); g.pick(['Mib2']); g.say('Yes'); assert.deepEqual(okNames(g), ['Nek2']); g.pick(['Nek2'])
  assert.ok(!g.q()); assert.equal(g.slot('Mib2'), 'bench'); assert.equal(g.slot('Nek2'), 'bench'); assert.ok(g.card('Mib')); assert.ok(g.card('Nek')); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Sporeling', 'Mib', 'Nek'], on: { a: ['Fire Energy'] }, deck: ['Mib2', 'Nek2'] }); h.attack('Sporeling'); h.pick([]); assert.ok(!h.q()); assert.equal(h.slot('Mib'), 'bench'); assert.equal(h.slot('Nek'), 'bench'); assert.ok(!h.card('Mib2'))
})

test('searching for an evolution and attaching it with a period works', t => {
  const g = match(t, { anns: ['SporeEvo'], on: { a: ['Fire Energy'] }, deck: ['SporeEvo2', 'Other', 'Zed'] }); g.attack('Shift'); assert.deepEqual(okNames(g), ['SporeEvo2']); g.pick(['SporeEvo2']); assert.ok(!g.q()); assert.equal(g.slot('SporeEvo2'), 'active'); assert.match(g.log(), /shuffles their/)
})

test('taking the top stage back to the hand marks the Pokemon as fresh', t => {
  const g = match(t, { anns: ['Seed'], hand: ['Sprout', 'DevHand'] }); g.evolve('Sprout', 'Seed'); assert.equal(g.slot('Sprout'), 'active'); g.play('DevHand'); assert.ok(!g.q()); assert.equal(g.slot('Seed'), 'active'); assert.ok(g.hand().includes('Sprout')); assert.ok(!g.card('Sprout')); assert.equal(g.card('Seed').since, 3)
})

test('a coin decides whether the top stage of the opponent goes to their deck', t => {
  const setup = (heads: boolean) => { const g = match(t, { anns: ['Spiral'], bobs: ['Sprout', 'Seed'], on: { a: ['Fire Energy'] }, bDeck: ['Other', 'Zed'], coins: [heads] }); const s = g.card('Sprout', 1)!, seed = g.card('Seed', 1)!; seed.on = s.id; seed.under = true; g.attack('Spiral'); return g }
  const g = setup(true); assert.ok(!g.card('Sprout', 1)); assert.ok(!g.card('Seed', 1).on); assert.match(g.log(), /shuffles their/)
  const h = setup(false); assert.ok(h.card('Sprout', 1)); assert.equal(h.card('Seed', 1).on, h.card('Sprout', 1).id)
  const n = match(t, { anns: ['Spiral'], bobs: ['Next'], on: { a: ['Fire Energy'] }, coins: [true] }); n.attack('Spiral'); assert.ok(!n.q()); assert.ok(!n.card('Sprout', 1))
})

test('an Evolution search can find any type for a Special Energy and works on a fresh Pokemon', t => {
  const types = () => ({ anns: ['Evo'], hand: ['Any Energy'], deck: ['EvoGrass', 'EvoFire', 'EvoWater', 'Other'] })
  const g = match(t, types()); g.attach('Any Energy', 'Evo'); assert.deepEqual(okNames(g), ['EvoFire', 'EvoGrass', 'EvoWater']); g.pick(['EvoWater']); assert.ok(!g.q()); assert.equal(g.slot('EvoWater'), 'active'); assert.match(g.log(), /shuffles their/)
  const f = match(t, { anns: ['Evo'], hand: ['Grass Energy'], deck: ['EvoGrass', 'EvoFire'] }); f.card('Evo').since = 3; f.attach('Grass Energy', 'Evo'); assert.deepEqual(okNames(f), ['EvoGrass']); f.pick(['EvoGrass']); assert.equal(f.slot('EvoGrass'), 'active')
  const w = match(t, { anns: ['Evo'], hand: ['Water Energy'], deck: ['EvoGrass', 'EvoFire'], coins: [false] }); w.attach('Water Energy', 'Evo'); assert.ok(!w.q()); assert.equal(w.slot('Evo'), 'active')
})

test('an ability that asks for Energy from the hand does not fire for an attack effect', t => {
  const g = match(t, { anns: ['HandEvo'], hand: ['Fire Energy'], deck: ['HandFire', 'Other', 'Zed'] }); g.attach('Fire Energy', 'HandEvo'); g.say('Use it'); assert.deepEqual(okNames(g), ['HandFire']); g.pick(['HandFire']); assert.ok(!g.q()); assert.equal(g.slot('HandFire'), 'active')
  const h = match(t, { anns: ['HandEvo'], hand: ['Fire Energy'], deck: ['HandFire'] }); h.attack('Feed'); assert.ok(!h.q()); assert.ok(!h.card('HandFire')); assert.equal(h.data.table.filter(c => c.on === h.card('HandEvo').id).length, 1)
})

test('a coin ability on the Bench brings a new Basic from the deck or nothing', t => {
  const g = match(t, { anns: ['Reawaken'], deck: ['ShellCub', 'Other', 'Zed'], coins: [true] }); g.useAbility('Reawaken'); assert.deepEqual(okNames(g), ['ShellCub']); g.pick(['ShellCub']); assert.ok(!g.q()); assert.equal(g.slot('ShellCub'), 'bench'); assert.match(g.log(), /shuffles their/); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  const h = match(t, { anns: ['Reawaken'], deck: ['ShellCub', 'Other'], coins: [false] }); h.useAbility('Reawaken'); assert.ok(!h.q()); assert.ok(!h.card('ShellCub')); assert.doesNotMatch(JSON.stringify(h.data.marks ?? {}), /counts as basic/)
  const f = match(t, { anns: ['Reawaken', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'], deck: ['ShellCub'] }); f.useAbility('Reawaken'); assert.match(f.said()!, /can't be used now/); assert.ok(!f.q())
})

test('a Trainer sends an evolving card from the deck or the hand to the Bench as Basic', t => {
  const g = match(t, { hand: ['Capsule', 'ShellCub'], deck: ['Other'], bDeck: ['Odd Shell'] }); g.play('Capsule'); g.say('From your hand'); assert.ok(!g.q()); assert.equal(g.slot('ShellCub'), 'bench'); assert.match(JSON.stringify(g.data.marks), /counts as basic/); assert.doesNotMatch(g.log(), /shuffles their/)
  const h = match(t, { hand: ['Capsule'], deck: ['ShellCub', 'Other', 'Zed'], coins: [true] }); h.play('Capsule'); h.say('From your deck'); assert.deepEqual(okNames(h), ['ShellCub']); h.pick(['ShellCub']); assert.ok(!h.q()); assert.equal(h.slot('ShellCub'), 'bench'); assert.match(JSON.stringify(h.data.marks), /counts as basic/); assert.match(h.log(), /shuffles their/)
  const n = match(t, { hand: ['Capsule'], deck: ['ShellCub'], coins: [false] }); n.play('Capsule'); assert.ok(!n.q()); assert.ok(!n.card('ShellCub'))
  const m = match(t, { hand: ['Capsule'], deck: ['Other', 'Zed'], coins: [true] }); m.play('Capsule'); m.say('From your deck'); assert.deepEqual(okNames(m), []); m.pick([]); assert.ok(!m.q()); assert.ok(!m.card('ShellCub')); assert.match(m.log(), /shuffles their/)
})

test('an ability can evolve on the first or a fresh turn and stops with a Special Condition', t => {
  for (const [fresh, turn] of [[false, 3], [true, 3], [true, 1]] as const) {
    const g = match(t, { anns: ['Nymph'], deck: ['Nymph2', 'Other', 'Zed'], coins: [true] }); if (fresh) g.card('Nymph').since = 3; g.data.turn.n = turn; g.useAbility('Nymph'); assert.deepEqual(okNames(g), ['Nymph2']); g.pick(['Nymph2']); assert.ok(!g.q()); assert.equal(g.slot('Nymph2'), 'active'); assert.match(g.log(), /shuffles their/)
  }
  const h = match(t, { anns: ['Nymph'], deck: ['Nymph2'], coins: [false] }); h.useAbility('Nymph'); assert.ok(!h.q()); assert.equal(h.slot('Nymph'), 'active')
  const s = match(t, { anns: ['Nymph'], deck: ['Nymph2'] }); s.card('Nymph').turn = 3; s.useAbility('Nymph'); assert.match(s.said()!, /Special Condition/); assert.ok(!s.q())
})

test('a Technical Machine lends its attack', t => {
  const g = match(t, { anns: ['Seed'], hand: ['TmGrow'], deck: ['Sprout', 'Other', 'Zed'] }); g.attach('TmGrow', 'Seed'); g.attack('Tool Grow'); assert.deepEqual(okNames(g), ['Sprout']); g.pick(['Sprout']); assert.ok(!g.q()); assert.equal(g.slot('Sprout'), 'active'); assert.match(g.log(), /shuffles their/)
  const h = match(t, { anns: ['Seed'], bobs: ['Sprout', 'Seed'], hand: ['TmDev'] }); const s = h.card('Sprout', 1)!, seed = h.card('Seed', 1)!; seed.on = s.id; seed.under = true; h.attach('TmDev', 'Seed'); h.attack('Tool Dev'); assert.ok(!h.q()); assert.ok(!h.card('Sprout', 1)); assert.ok(h.hand(1).includes('Sprout'))
})

test('Fossil cards and their evolutions are searched from deck or discard', t => {
  const g = match(t, { hand: ['RelicBuddy'], deck: ['Odd Fossil', 'FossilCub', 'FossilKing', 'SapCub', 'FossilBasic', 'Other'] }); g.play('RelicBuddy'); g.say('Your deck'); assert.deepEqual(okNames(g), ['FossilCub', 'FossilKing', 'Odd Fossil']); g.pick(['FossilCub']); assert.ok(!g.q()); assert.ok(g.hand().includes('FossilCub')); assert.match(g.log(), /shuffles their/)
  const h = match(t, { hand: ['RelicBuddy'], deck: ['Other'], discard: ['Odd Fossil', 'SapCub', 'FossilKing', 'Other'] }); h.play('RelicBuddy'); h.say('Your discard pile'); assert.deepEqual(okNames(h), ['FossilKing', 'Odd Fossil']); h.pick(['FossilKing']); assert.ok(!h.q()); assert.ok(h.hand().includes('FossilKing')); assert.doesNotMatch(h.log(), /shuffles their/)
})

test('a Tool evolves the Active Pokemon between turns and is discarded', t => {
  const g = match(t, { anns: ['Team Tide Blob'], hand: ['Tideband'], deck: ['Team Tide Grow', 'Other', 'Zed'] }); g.attach('Tideband', 'Team Tide Blob'); g.a.do({ do: 'turnto', by: 1 })
  if (g.q()) { assert.deepEqual(okNames(g), ['Team Tide Grow']); g.pick(['Team Tide Grow']) }
  assert.equal(g.slot('Team Tide Grow'), 'active'); assert.ok(!g.card('Tideband')); assert.match(g.log(), /shuffles their/)
  const b = match(t, { anns: ['Plain'], hand: ['Tideband'], deck: ['Team Tide Grow', 'Other'] }); b.attach('Tideband', 'Plain'); assert.ok(!b.card('Tideband')); assert.match(b.said() ?? '', /can't be attached/)
  const h = match(t, { anns: ['Plain', 'Team Tide Blob'], hand: ['Tideband'], deck: ['Team Tide Grow', 'Other', 'Zed'] }); h.attach('Tideband', 'Team Tide Blob'); h.a.do({ do: 'turnto', by: 1 }); assert.ok(!h.q()); assert.equal(h.card('Tideband')?.on, h.card('Team Tide Blob')?.id); assert.ok(!h.card('Team Tide Grow'))
})

test('a Supporter evolves into a GX and then attaches Energy only when paid', t => {
  const g = match(t, { anns: ['Seed'], hand: ['GxGrow', 'Zed', 'Weak', 'Bud'], deck: ['GrownGx', 'Fire Energy', 'Water Energy', 'Other'] }); g.play('GxGrow'); g.say('Yes'); g.pick(['Zed', 'Weak']); assert.deepEqual(okNames(g), ['GrownGx']); g.pick(['GrownGx']); assert.deepEqual(okNames(g), ['Fire Energy', 'Water Energy']); g.pick(['Fire Energy', 'Water Energy']); assert.ok(!g.q()); assert.equal(g.slot('GrownGx'), 'active'); assert.equal(g.data.table.filter(c => c.on === g.card('GrownGx').id && !c.under).length, 2); assert.deepEqual(g.gone().toSorted(), ['GxGrow', 'Weak', 'Zed']); assert.ok(g.hand().includes('Bud'))
  const n = match(t, { anns: ['Seed'], hand: ['GxGrow', 'Zed', 'Weak'], deck: ['GrownGx', 'Fire Energy'] }); n.play('GxGrow'); n.say('No'); n.pick(['GrownGx']); assert.ok(!n.q()); assert.equal(n.slot('GrownGx'), 'active'); assert.equal(n.data.table.filter(c => c.on === n.card('GrownGx').id && !c.under).length, 0)
  const d = match(t, { anns: ['Seed'], hand: ['GxGrow', 'Zed', 'Weak', 'Bud'], deck: ['Fire Energy', 'Water Energy', 'Other'] }); d.play('GxGrow'); d.say('Yes'); d.pick(['Zed', 'Weak']); assert.deepEqual(okNames(d), []); d.pick([]); if (d.q()) { assert.equal(d.q()!.most, 0); d.pick([]) } assert.ok(!d.q()); assert.equal(d.slot('Seed'), 'active'); assert.doesNotMatch(d.log(), /Fire Energy|Water Energy/)
  const f = match(t, { anns: ['Seed'], hand: ['GxGrow', 'Zed', 'Weak', 'Bud'], deck: ['GrownGx'] }); f.card('Seed').since = 3; f.play('GxGrow'); f.say('Yes'); f.pick(['Zed', 'Weak']); if (f.q()) f.pick([]); if (f.q()) f.pick([]); assert.ok(!f.q()); assert.equal(f.slot('Seed'), 'active'); assert.ok(!f.card('GrownGx'))
})

test('a Technical Machine attack reads as one attack, and supports its two wordings', () => {
  const one = readPokemon({ name: 'TmGrow', text: CARDS.TmGrow.Text }), two = readPokemon({ name: 'TmDev', text: CARDS.TmDev.Text })
  assert.equal(one.at(-1)?.kind, 'attack'); assert.equal(two.at(-1)?.kind, 'attack')
  assert.equal(readAttacks({ name: 'TmGrow', text: CARDS.TmGrow.Text })[0]?.name, 'Tool Grow'); assert.equal(readAttacks({ name: 'TmDev', text: CARDS.TmDev.Text })[0]?.name, 'Tool Dev')
})
