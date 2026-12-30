import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const SEATS = seats(10)

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Target: mon(), Wall: mon(),
  Seed: mon(), Sprout: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  Hush: mon("[C] Hush: Discard an Energy attached to 1 of your opponent's Benched Pokemon."),
  Mill: mon("[C] Mill: Discard the top 2 cards of your opponent's deck."),
  Scoop: mon("[C] Scoop: Return 1 of your opponent's Benched Pokemon and all attached cards to their hand."),
  Fetch: mon('[C] Fetch: Put a card from your discard pile into your hand.'),
  Watchbird: mon("Ability: Bench Ward. Basic Energy attached to your Benched Pokemon can't be discarded by an effect of your opponent's Item or Supporter cards. | [C] Tap: 50 damage."),
  Keeper: mon("Ability: Basic Ward. Basic Energy attached to your Basic Pokemon can't be discarded by effects of your opponent's attacks, Abilities, or Trainer cards. | [C] Tap: 50 damage."),
  Colony: mon("Ability: Pile Ward. Cards in your opponent's discard pile can't be put into their hand by an effect of your opponent's Abilities or Trainer cards. | [C] Tap: 50 damage."),
  Screen: mon("Ability: Deck Ward. Trainer cards in your opponent's discard pile can't be put into their deck by an effect of your opponent's Item or Supporter cards. | [C] Tap: 50 damage."),
  Tail: mon("Ability: Held Ward. Energy attached to your Pokemon can't be put into your hand, deck, or discard pile by an effect of your opponent's Item or Supporter cards. | [C] Tap: 50 damage."),
  Calm: mon("Ability: Scoop Ward. Your opponent's Pokemon in play and all attached cards can't be put into your opponent's hand. | [C] Tap: 50 damage."),
  Block: mon("Ability: Hurt Ward. Your opponent's Pokemon that have any damage counters on them, and any cards attached to those Pokemon, can't be put into your opponent's hand. | [C] Tap: 50 damage."),
  Dam: mon("Ability: Bench Deck Ward. As long as this Pokemon is on your Bench, cards in your deck can't be discarded by effects of your opponent's attacks, Abilities, Item cards, or Supporter cards. | [C] Tap: 50 damage."),
  Cap: tool("As long as the Pokemon this card is attached to is in the Active Spot, cards in your deck can't be discarded by effects of your opponent's attacks, Abilities, Item cards, Pokemon Tool cards, or Supporter cards."),
  Tower: stadium('If the effect of a Pokemon Power, attack, Energy card, or Trainer card would put a card in a discard pile into its owner\'s hand, that card stays in that discard pile instead.'),
  KeptField: stadium("Prevent all damage done to Pokemon that don't have a Rule Box (both yours and your opponent's) by attacks from the opponent's Pokemon ex and Pokemon V. (Pokemon ex, Pokemon V, etc. have Rule Boxes.) This card can't be put into your hand or deck from the discard pile."),
  DrainItem: item("Discard an Energy attached to 1 of your opponent's Benched Pokemon."),
  DrainSupporter: supporter("Discard an Energy attached to 1 of your opponent's Benched Pokemon."),
  BounceItem: item("Put an Energy attached to 1 of your opponent's Pokemon into your opponent's hand."),
  Retrieve: item('Put a card from your discard pile into your hand.'),
  ShuffleTrainer: item('Shuffle a Trainer card from your discard pile into your deck.'),
  ShuffleAny: item('Shuffle a card from your discard pile into your deck.'),
  'Fire Test Energy': { Stage: 'Energy' }, 'Water Test Energy': { Stage: 'Energy' }, 'Lightning Test Energy': { Stage: 'Energy' }, 'Odd Test Energy': { Stage: 'Energy - Special', Text: 'This test card provides [C] Energy.' },
  'Nova Test Energy': { Stage: 'Energy - Special', Text: 'This test card provides [C] Energy.' },
  Blaster: mon('[C] Blast: 50 damage.'), BigBlaster: mon('[C] Blast: 80 damage.'), Hit30: mon('[C] Smash: 30 damage.'), Hit40: mon('[C] Smash: 40 damage.'), Hard: mon('[C] Tap: 50 damage.', { Resistance: 'Fire -30' }),
  Sleeper: mon('[C] Sleep: 30 damage. The Defending Pokemon is now Asleep.'),
  StageSleeper: mon('[C] Sleep: 30 damage. The Defending Pokemon is now Asleep.', { Stage: 'Stage 1 - Seed' }),
  BigStage: mon('[C] Smash: 40 damage.', { Stage: 'Stage 1 - Seed' }),
  Ark: mon('Ability: Cloudy Cover. If any of your [G] Pokemon or [R] Pokemon would be damaged by an attack, reduce that damage by 10 (after applying Weakness and Resistance). | [C] Tap: 50 damage.', { Type: 'Fire' }),
  ArkW: mon('Ability: Cloudy Cover. If any of your [G] Pokemon or [R] Pokemon would be damaged by an attack, reduce that damage by 10 (after applying Weakness and Resistance). | [C] Tap: 50 damage.', { Type: 'Water' }),
  GuardMon: mon('Ability: Basic Wall. If this Pokemon would be damaged by an attack, reduce that damage by 10 for each basic Energy card attached to this Pokemon. The maximum amount of damage that can be reduced by Basic Wall is 20. | [C] Tap: 50 damage.'),
  Barrier: mon('Ability: Sturdy Cover. Whenever an attack by a Basic Pokemon (including your own) does 20 or more damage to this Pokemon (after applying Weakness and Resistance), reduce that damage to 10. (Any other effects of attacks still happen.) This power stops working while this Pokemon is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage.'),
  SmallShell: mon('Ability: Small Shell. Whenever an attack (including your own) does 40 or less damage to this Pokemon (after applying Weakness and Resistance), reduce that damage to 10. (Any other effects of attacks still happen.) This power stops working while this Pokemon is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage.'),
  IceShield: mon("Ability: Chill Ward. Any damage done by an opponent's attack to each of your [W] Pokemon that has any [W] Energy attached to it is reduced by 20 (after applying Weakness and Resistance). | [C] Tap: 50 damage."),
  Sniper: mon("[C] Snipe: This attack does 50 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Weak: mon('[C] Tap: 50 damage.', { Type: 'Water', Weakness: 'Fire x2' }),
  PlasmaField: stadium("Each Pokemon that has any Nova Test Energy attached to it (both yours and your opponent's) has no Weakness."),
  Sparky: mon('Ability: Spark Ward. As long Sparky has any [L] Energy attached to it, Sparky has no Weakness. | [C] Tap: 50 damage.', { Weakness: 'Fire x2' }),
  Drake: mon("Ability: Coil Aura. As long as Drake has any basic [R] Energy cards and any basic [L] Energy cards attached to it, prevent all effects, except damage, by an opponent's attack done to Drake. | [C] Tap: 50 damage."),
  Evolva: mon("Ability: Growing Hide. As long as Evolva is an Evolved Pokemon, prevent all effects of opponent's attacks, except damage, done to Evolva and Evolva has no Weakness. | [C] Tap: 50 damage.", { Stage: 'Stage 1 - Seed', Weakness: 'Fire x2' }),
  Swiftling: mon("Ability: Needle Ward. Prevent all effects, including damage, done to Swiftling by your opponent's attacks from his or her Basic Pokemon. | [C] Tap: 50 damage."),
  Alpha: mon('[C] Strike: 30 damage.', { Weakness: 'Fire x2' }), Beta: mon('[C] Strike: 30 damage.', { Weakness: 'Fire x2' }), Gamma: mon('[C] Strike: 30 damage.', { Weakness: 'Fire x2' }),
  AncientProt: mon('Ability: Olden Guard. Each of your Alpha, Beta, and Gamma has no Weakness. | [C] Tap: 50 damage.'),
  AncientTent: mon("Ability: Olden Reach. Damage done to your opponent's Pokemon by your Alpha, Beta, or Gamma isn't affected by Resistance. | [C] Tap: 50 damage."),
  IronSkull: mon("Ability: Hard Brow. IronSkull's attack's damage isn't affected by Resistance, Poke-Powers, Poke-Bodies, or any other effects on the Defending Pokemon. | [C] Strike: 60 damage."),
  Soft: mon('Ability: Soft Padding. This Pokemon takes 20 less damage from attacks (after applying Weakness and Resistance). | [C] Tap: 50 damage.', { Resistance: 'Fire -30' }),
  Solaris: mon("Ability: Sun Cover. If you have Luna in play, your Solaris and Luna take 50 less damage from your opponent's attacks (after applying Weakness and Resistance). You can't apply more than 1 Sun Cover Ability at a time. | [C] Tap: 50 damage."),
  Luna: mon(undefined, { Type: 'Water' }),
  Warden: mon("[C] Ward: During your opponent's next turn, prevent all damage done to each of your Pokemon by attacks from your opponent's Pokemon. (If this Pokemon is no longer your Active Pokemon, this effect ends.) | [C] Tap: 50 damage."),
  Pull: item("Switch 1 of your opponent's Benched Pokemon with their Active Pokemon."),
}

function match(t: TestContext, anns: string[], bobs: string[], more: { on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, more.on ?? {}, more.hand ?? []), { game } = g.room, { rules } = game
  game.coin = () => false
  const name = (c: { print: number }) => g.data.prints[c.print].name
  const stock = (seat: number, names: string[], zone = rules.discard!) => game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(name)
  const raw = (seat: number, zone: string, n: string) => g.data.seats[seat].piles[zone].find(c => name(c) === n)
  const who = (seat: number): Viewer => (seat ? g.b : g.a), q = (seat = 0) => g.q(who(seat))
  const hand = (seat = 0) => pile(HAND, seat), gone = (seat = 0) => pile(rules.discard!, seat)
  const give = (seat: number, names: string[], zone = rules.deck!) => stock(seat, names, zone)
  const attach = (seat: number, card: string, to: string, hostSeat = seat) => {
    if (!raw(seat, HAND, card)) stock(seat, [card], HAND)
    game.data.turn.seat = seat; delete game.data.went; delete game.data.played
    who(seat).do({ do: 'attach', ids: [raw(seat, HAND, card)!.id], to: g.card(to, hostSeat).id })
  }
  const detach = (seat: number, card: string) => {
    const c = g.data.table.find(q => q.on && q.holder === seat && name(q) === card); assert.ok(c, `${card} is attached`)
    game.data.turn.seat = seat; who(seat).do({ do: 'attach', ids: [c.id], to: null })
  }
  const field = (seat: number, n: string) => {
    if (!raw(seat, HAND, n)) stock(seat, [n], HAND)
    game.data.turn.seat = seat; who(seat).do({ do: 'pile', ids: [raw(seat, HAND, n)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  }
  const play = (seat: number, n: string) => { if (!raw(seat, HAND, n)) stock(seat, [n], HAND); game.data.turn.seat = seat; who(seat).do({ do: 'place', moves: [{ id: raw(seat, HAND, n)!.id, ...toTable(SEATS[seat], 1.32, -0.72) }], up: true }) }
  const pick = (names: string[], seat = 0) => {
    const ask = q(seat); assert.ok(ask?.cards, `nothing to pick ${names.join(', ')}`)
    const cards = ask.cards, ids: string[] = []
    for (const n of names) { const c = cards.find((o: { id: string; ok: boolean; front: { name: string } }) => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} can be chosen`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: ask.step, port: 'pick', ids })
  }
  const use = (seat: number, n: string) => { game.data.turn.seat = seat; who(seat).do({ do: 'ability', id: g.card(n, seat).id }); const ask = q(seat); if (ask?.choices.some((c: { port: string }) => c.port === 'power')) who(seat).do({ do: 'answer', step: ask.step, port: 'power', value: ask.choices.find((c: { port: string }) => c.port === 'power')!.value }) }
  const attack = (seat: number, n: string) => {
    game.data.turn.seat = seat; who(seat).do({ do: 'allow' }); who(seat).do({ do: 'attack' }); const ask = q(seat); assert.ok(ask, `no attack question for ${n}`)
    const choices = ask.choices as { port: string; label: string; value?: number }[], c = choices.find(o => o.port === 'attack' && o.label.startsWith(n))
    assert.ok(c, `no attack ${n}`); who(seat).do({ do: 'answer', step: ask.step, port: 'attack', value: c.value })
  }
  return { ...g, game, rules, stock, pile, raw, who, q, hand, gone, give, attach, detach, field, play, pick, use, attack }
}
type G = ReturnType<typeof match>
const held = (g: G, name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat).id).map(c => g.data.prints[c.print].name)

test('guard wordings are read as protections, not card-name rules', () => {
  const read = (text: string) => readPokemon({ name: 'Test', text, hp: text.startsWith('Ability:') ? '100' : undefined })[0]
  const watch = read("Ability: Bench Ward. Basic Energy attached to your Benched Pokemon can't be discarded by an effect of your opponent's Item or Supporter cards.")
  assert.equal(watch.kind, 'ability'); if (watch.kind === 'ability') assert.deepEqual(watch.always, { rule: 'cards stay', on: { side: 'you', at: 'bench' }, of: [{ is: 'energy', basic: true }], to: ['discard'], from: [{ is: 'item' }, { is: 'supporter' }], foe: true })
  const deck = read("Ability: Bench Deck Ward. As long as this Pokemon is on your Bench, cards in your deck can't be discarded by effects of your opponent's attacks, Abilities, Item cards, or Supporter cards.")
  assert.equal(deck.kind, 'ability'); if (deck.kind === 'ability') {
    assert.deepEqual(deck.needs, { on: { who: 'this' }, at: 'bench' })
    assert.deepEqual(deck.always, { rule: 'cards stay', place: { zone: 'deck', who: 'you' }, to: ['discard'], attack: true, ability: true, from: [{ is: 'item' }, { is: 'supporter' }], foe: true })
  }
  const tower = read("If the effect of a Pokemon Power, attack, Energy card, or Trainer card would put a card in a discard pile into its owner's hand, that card stays in that discard pile instead.")
  assert.equal(tower.kind, 'always'); if (tower.kind === 'always') assert.deepEqual(tower.effect, { rule: 'cards stay', place: { zone: 'discard', who: 'both' }, to: ['hand'] })
})

test('Basic Energy attached to the right Pokemon cannot be discarded by the named sources', t => {
  // FCO: an opponent's attack cannot discard Basic Energy from a Basic Pokemon.
  const g = match(t, ['Hush'], ['Wall', 'Keeper', 'Target'], { on: { a: ['Fire Test Energy'] } }); g.attach(1, 'Water Test Energy', 'Target')
  g.attack(0, 'Hush'); assert.deepEqual(held(g, 'Target', 1), ['Water Test Energy'], 'it stays attached'); assert.ok(!g.gone(1).includes('Water Test Energy'))
  // FCO keeps it from a Trainer card too, while Special Energy is not Basic Energy.
  const h = match(t, [], ['Wall', 'Keeper', 'Target'], { hand: ['DrainItem'] }); h.attach(1, 'Water Test Energy', 'Target'); h.attach(1, 'Odd Test Energy', 'Target')
  h.play(0, 'DrainItem')
  assert.deepEqual(held(h, 'Target', 1), ['Water Test Energy'], 'Special Energy is still discarded'); assert.deepEqual(h.gone(1), ['Odd Test Energy'])
  // FCO does not protect a Stage 1 Pokemon.
  const k = match(t, ['Hush'], ['Wall', 'Keeper', 'Sprout'], { on: { a: ['Fire Test Energy'] } }); k.attach(1, 'Water Test Energy', 'Sprout')
  k.attack(0, 'Hush'); assert.ok(k.gone(1).includes('Water Test Energy'))
  // ASR only protects from an Item or Supporter, not from an attack.
  const a = match(t, ['Hush'], ['Wall', 'Watchbird', 'Target'], { on: { a: ['Fire Test Energy'] } }); a.attach(1, 'Water Test Energy', 'Target')
  a.attack(0, 'Hush'); assert.ok(a.gone(1).includes('Water Test Energy'), 'an attack still discards it')
  const b = match(t, [], ['Wall', 'Watchbird', 'Target'], { hand: ['DrainItem', 'DrainSupporter'] }); b.attach(1, 'Water Test Energy', 'Target')
  b.play(0, 'DrainItem'); assert.deepEqual(held(b, 'Target', 1), ['Water Test Energy']); assert.ok(!b.gone(1).includes('Water Test Energy'))
  b.play(0, 'DrainSupporter'); assert.deepEqual(held(b, 'Target', 1), ['Water Test Energy']); assert.ok(!b.gone(1).includes('Water Test Energy'))
})

test('cards in a discard pile or deck stay there against the named effects', t => {
  // PAR: an opponent's Ability keeps Ann from taking her own card back with her own Trainer.
  const g = match(t, ['Fetch'], ['Colony'], { on: { a: ['Fire Test Energy'] }, hand: ['Retrieve'] }); g.give(0, ['Next'], g.rules.discard!)
  g.play(0, 'Retrieve'); assert.ok(g.gone(0).includes('Next')); assert.ok(!g.hand(0).includes('Next'))
  g.attack(0, 'Fetch'); g.pick(['Next']); assert.ok(g.hand(0).includes('Next'), 'an attack is not an Ability or Trainer card')
  // MEW: only Trainer cards are kept from being shuffled into the deck.
  const m = match(t, [], ['Screen'], { hand: ['ShuffleAny', 'ShuffleTrainer'] }); m.give(0, ['Retrieve', 'Fire Test Energy'], m.rules.discard!)
  m.play(0, 'ShuffleAny'); assert.ok(m.pile(m.rules.deck!, 0).includes('Fire Test Energy')); assert.ok(m.gone(0).includes('Retrieve'))
  m.give(0, ['Retrieve'], m.rules.discard!); m.play(0, 'ShuffleTrainer'); assert.ok(m.gone(0).includes('Retrieve')); assert.ok(!m.pile(m.rules.deck!, 0).includes('Retrieve'))
  // WP: a Stadium stops every effect from taking a card out of a discard pile into its owner's hand.
  const w = match(t, ['Fetch'], ['Wall'], { on: { a: ['Fire Test Energy'] }, hand: ['Retrieve'] }); w.field(0, 'Tower'); w.give(0, ['Next'], w.rules.discard!)
  w.play(0, 'Retrieve'); assert.ok(w.gone(0).includes('Next')); assert.ok(!w.hand(0).includes('Next'))
  w.attack(0, 'Fetch'); assert.ok(w.gone(0).includes('Next')); assert.ok(!w.hand(0).includes('Next'))
  // SFA: a card in the discard pile cannot put itself into the hand or deck.
  const s = match(t, [], ['Wall'], { hand: ['Retrieve'] }); s.give(0, ['KeptField'], s.rules.discard!)
  s.play(0, 'Retrieve'); assert.ok(s.gone(0).includes('KeptField')); assert.ok(!s.hand(0).includes('KeptField'))
  const d = match(t, [], ['Wall'], { hand: ['ShuffleAny'] }); d.give(0, ['KeptField'], d.rules.discard!)
  d.play(0, 'ShuffleAny'); assert.ok(d.gone(0).includes('KeptField')); assert.ok(!d.pile(d.rules.deck!, 0).includes('KeptField'))
})

test('Pokemon and attached cards cannot be put into the hand or moved off their host', t => {
  // TWM: all of the opponent's Pokemon, and what is attached to them.
  const g = match(t, ['Scoop', 'Calm'], ['Wall', 'Next'], { on: { a: ['Fire Test Energy'] } }); g.attack(0, 'Scoop')
  assert.equal(g.slot('Next', 1), 'bench'); assert.ok(!g.hand(1).includes('Next'))
  const a = match(t, ['Calm'], ['Wall', 'Target'], { hand: ['BounceItem'] }); a.attach(1, 'Water Test Energy', 'Target'); a.play(0, 'BounceItem')
  assert.deepEqual(a.data.table.filter(c => c.on === a.card('Target', 1).id).map(c => a.data.prints[c.print].name), ['Water Test Energy'])
  // TEU: only the opponent's Pokemon that have damage counters are protected.
  const h = match(t, ['Scoop', 'Block'], ['Wall', 'Next', 'Third'], { on: { a: ['Fire Test Energy'] } }); h.card('Next', 1).counters.white = 1
  h.attack(0, 'Scoop'); h.pick(['Third']); assert.ok(h.hand(1).includes('Third')); assert.equal(h.slot('Next', 1), 'bench')
  // CRE: Energy attached to your Pokemon stays out of hand and discard against the opponent's Item or Supporter.
  const c = match(t, [], ['Tail', 'Target'], { hand: ['BounceItem', 'DrainItem'] }); c.attach(1, 'Water Test Energy', 'Target')
  c.play(0, 'BounceItem'); assert.deepEqual(c.data.table.filter(q => q.on === c.card('Target', 1).id).map(q => c.data.prints[q.print].name), ['Water Test Energy'])
  c.play(0, 'DrainItem'); assert.deepEqual(c.data.table.filter(q => q.on === c.card('Target', 1).id).map(q => c.data.prints[q.print].name), ['Water Test Energy'])
  const d = match(t, ['Hush'], ['Tail', 'Target'], { on: { a: ['Fire Test Energy'] } }); d.attach(1, 'Water Test Energy', 'Target')
  d.attack(0, 'Hush'); assert.ok(d.gone(1).includes('Water Test Energy'), 'an attack is not an Item or Supporter')
})

test('cards in a deck are kept from being discarded, while the condition holds', t => {
  const g = match(t, ['Mill'], ['Wall', 'Dam'], { on: { a: ['Fire Test Energy'] } }); g.give(1, ['Plain', 'Plain', 'Plain', 'Plain'])
  g.attack(0, 'Mill'); assert.equal(g.gone(1).filter(n => n === 'Plain').length, 0)
  const h = match(t, ['Mill'], ['Dam', 'Wall'], { on: { a: ['Fire Test Energy'] } }); h.give(1, ['Plain', 'Plain', 'Plain', 'Plain'])
  h.attack(0, 'Mill'); assert.equal(h.gone(1).filter(n => n === 'Plain').length, 2, 'on the Bench only')
  const a = match(t, ['Mill'], ['Wall'], { on: { a: ['Fire Test Energy'], b: ['Cap'] } }); a.give(1, ['Plain', 'Plain', 'Plain', 'Plain'])
  a.attack(0, 'Mill'); assert.equal(a.gone(1).filter(n => n === 'Plain').length, 0)
  const b = match(t, ['Mill'], ['Wall', 'Target'], { on: { a: ['Fire Test Energy'] } }); b.attach(1, 'Cap', 'Target'); b.give(1, ['Plain', 'Plain', 'Plain', 'Plain'])
  b.attack(0, 'Mill'); assert.equal(b.gone(1).filter(n => n === 'Plain').length, 2, 'not while on the Bench')
  const c = match(t, ['Mill'], ['Wall'], { on: { a: ['Fire Test Energy'], b: ['Cap'] } }); c.detach(1, 'Cap'); c.give(1, ['Plain', 'Plain', 'Plain', 'Plain'])
  c.attack(0, 'Mill'); assert.equal(c.gone(1).filter(n => n === 'Plain').length, 2, 'the Tool is gone')
})

test('damage guard wordings are read as shared reductions', () => {
  const read = (text: string, hp?: string) => readPokemon({ name: 'Test', text, hp: hp ?? (text.startsWith('Ability:') || text.startsWith('Poke-Body:') || text.startsWith('Pokemon Power:') ? '100' : undefined) })[0]
  const ar = read('Ability: Cloudy Cover. If any of your [G] Pokemon or [R] Pokemon would be damaged by an attack, reduce that damage by 10 (after applying Weakness and Resistance).')
  assert.equal(ar.kind, 'ability'); if (ar.kind === 'ability') assert.deepEqual(ar.always, { rule: 'takes less', on: { side: 'you', of: [{ is: 'pokemon', type: 'G' }, { is: 'pokemon', type: 'R' }] }, n: 10 })
  const aq = read('Poke-Body: Basic Wall. If this Pokemon would be damaged by an attack, reduce that damage by 10 for each basic Energy card attached to this Pokemon. The maximum amount of damage that can be reduced by Basic Wall is 20.')
  assert.equal(aq.kind, 'ability'); if (aq.kind === 'ability') assert.deepEqual(aq.always, { rule: 'takes less', on: { who: 'this' }, n: { each: 10, per: { count: 'attached', on: { who: 'this' }, of: [{ is: 'energy', basic: true }] }, cap: 20 } })
  const fixed = read('Ability: Sturdy Cover. Whenever an attack by a Basic Pokemon (including your own) does 20 or more damage to this Pokemon (after applying Weakness and Resistance), reduce that damage to 10. (Any other effects of attacks still happen.) This power stops working while this Pokemon is Asleep, Confused, or Paralyzed.')
  assert.equal(fixed.kind, 'ability'); if (fixed.kind === 'ability') assert.deepEqual([fixed.always, fixed.notSpecial], [{ rule: 'takes less', on: { who: 'this' }, n: 0, least: 20, becomes: 10, from: [{ is: 'pokemon', stage: 'basic' }] }, 'turned'])
  const names = read('Ability: Olden Guard. Each of your Alpha, Beta, and Gamma has no Weakness.')
  assert.equal(names.kind, 'ability'); if (names.kind === 'ability') assert.deepEqual(names.always, { rule: 'no weakness', on: { side: 'you', of: [{ is: 'pokemon', named: 'Alpha' }, { is: 'pokemon', named: 'Beta' }, { is: 'pokemon', named: 'Gamma' }] } })
  const field = read('Each Pokemon that has any Nova Test Energy attached to it (both yours and your opponent\'s) has no Weakness.', '')
  assert.equal(field.kind, 'always'); if (field.kind === 'always') assert.deepEqual(field.effect, { rule: 'no weakness', on: { side: 'both', hasAttached: { n: 1, of: [{ is: 'energy', named: 'Nova Test Energy' }] } } })
})

test('damage reduction and fixed damage apply to all of the right Pokemon', t => {
  for (const [who, expected] of [['Ark', 40], ['ArkW', 50]] as const) {
    const g = match(t, [who], ['Blaster'], { on: { b: ['Fire Test Energy'] } }); g.attack(1, 'Blast'); assert.equal(g.harm(who, 0), expected)
  }
  for (const [energies, expected] of [[[], 50], [['Fire Test Energy'], 40], [['Fire Test Energy', 'Fire Test Energy'], 30], [['Fire Test Energy', 'Fire Test Energy', 'Fire Test Energy'], 30], [['Fire Test Energy', 'Odd Test Energy'], 40]] as const) {
    const g = match(t, ['GuardMon'], ['Blaster'], { on: { b: ['Fire Test Energy'] } }); for (const e of energies) g.attach(0, e, 'GuardMon')
    g.attack(1, 'Blast'); assert.equal(g.harm('GuardMon', 0), expected, `${energies.length} energies`)
  }
})

test('damage can be reduced to a fixed amount for a range', t => {
  const g = match(t, ['Barrier'], ['Hit40'], { on: { b: ['Fire Test Energy'] } }); g.attack(1, 'Smash'); assert.equal(g.harm('Barrier', 0), 10)
  const h = match(t, ['Barrier'], ['BigStage'], { on: { b: ['Fire Test Energy'] } }); h.attack(1, 'Smash'); assert.equal(h.harm('Barrier', 0), 40, 'only for a Basic attacker')
  const a = match(t, ['SmallShell'], ['Hit30'], { on: { b: ['Fire Test Energy'] } }); a.attack(1, 'Smash'); assert.equal(a.harm('SmallShell', 0), 10)
  const b = match(t, ['SmallShell'], ['Blaster'], { on: { b: ['Fire Test Energy'] } }); b.attack(1, 'Blast'); assert.equal(b.harm('SmallShell', 0), 50, 'only up to 40')
})

test('attacks from the stated kinds are reduced or protected against the right side', t => {
  const g = match(t, ['IceShield', 'Weak'], ['Sniper'], { on: { b: ['Fire Test Energy'] } }); g.attach(0, 'Water Test Energy', 'Weak'); g.attack(1, 'Snipe')
  assert.equal(g.harm('Weak', 0), 30)
  const h = match(t, ['IceShield', 'Weak'], ['Sniper'], { on: { b: ['Fire Test Energy'] } }); h.attack(1, 'Snipe')
  assert.equal(h.harm('Weak', 0), 50, 'no Water Test Energy')
  const k = match(t, ['IceShield', 'Plain'], ['Sniper'], { on: { b: ['Fire Test Energy'] } }); k.attach(0, 'Water Test Energy', 'Plain'); k.attack(1, 'Snipe')
  assert.equal(k.harm('Plain', 0), 50, 'not a Water Pokemon')
  const s = match(t, ['Swiftling'], ['Sleeper'], { on: { b: ['Fire Test Energy'] } }); s.attack(1, 'Sleep')
  assert.deepEqual([s.harm('Swiftling', 0), s.card('Swiftling', 0).turn], [0, 0], 'a Basic attacker is turned away')
  const u = match(t, ['Swiftling'], ['StageSleeper'], { on: { b: ['Fire Test Energy'] } }); u.attack(1, 'Sleep')
  assert.equal(u.harm('Swiftling', 0), 30); assert.notEqual(u.card('Swiftling', 0).turn, 0, 'an evolved attacker is not')
})

test('Weakness and Resistance can be taken away by abilities, Energy and a Stadium', t => {
  const g = match(t, ['Sparky'], ['Hit30'], { on: { a: ['Lightning Test Energy'], b: ['Fire Test Energy'] } }); g.attack(1, 'Smash'); assert.equal(g.harm('Sparky', 0), 30)
  const h = match(t, ['Sparky'], ['Hit30'], { on: { b: ['Fire Test Energy'] } }); h.attack(1, 'Smash'); assert.equal(h.harm('Sparky', 0), 60)
  const p = match(t, ['Weak'], ['Hit30'], { on: { b: ['Fire Test Energy'] } }); p.field(0, 'PlasmaField'); p.attach(0, 'Nova Test Energy', 'Weak'); p.attack(1, 'Smash'); assert.equal(p.harm('Weak', 0), 30)
  const q = match(t, ['Weak'], ['Hit30'], { on: { b: ['Fire Test Energy'] } }); q.field(0, 'PlasmaField'); q.attack(1, 'Smash'); assert.equal(q.harm('Weak', 0), 60, 'no Nova Test Energy attached')
  const d = match(t, ['Drake'], ['Sleeper'], { on: { a: ['Fire Test Energy', 'Lightning Test Energy'], b: ['Fire Test Energy'] } }); d.attack(1, 'Sleep')
  assert.deepEqual([d.harm('Drake', 0), d.card('Drake', 0).turn], [30, 0], 'effects are prevented, damage is not')
  const e = match(t, ['Drake'], ['Sleeper'], { on: { a: ['Fire Test Energy'], b: ['Fire Test Energy'] } }); e.attack(1, 'Sleep')
  assert.ok(e.card('Drake', 0).turn !== 0, 'only one basic Energy')
  const j = match(t, ['Evolva'], ['Sleeper'], { on: { b: ['Fire Test Energy'] } }); j.attack(1, 'Sleep')
  assert.deepEqual([j.harm('Evolva', 0), j.card('Evolva', 0).turn], [30, 0], 'evolved: no Weakness and no effect')
  const a = match(t, ['Alpha', 'AncientProt'], ['Hit30'], { on: { b: ['Fire Test Energy'] } }); a.attack(1, 'Smash'); assert.equal(a.harm('Alpha', 0), 30)
  const w = match(t, ['Weak', 'AncientProt'], ['Hit30'], { on: { b: ['Fire Test Energy'] } }); w.attack(1, 'Smash'); assert.equal(w.harm('Weak', 0), 60, 'a name not in the list')
  const r = match(t, ['Alpha', 'AncientTent'], ['Hard'], { on: { a: ['Fire Test Energy'] } }); r.attack(0, 'Strike'); assert.equal(r.harm('Hard'), 30)
  const z = match(t, ['Alpha'], ['Hard'], { on: { a: ['Fire Test Energy'] } }); z.attack(0, 'Strike'); assert.equal(z.harm('Hard'), 0, 'Resistance normally takes away all of it')
})

test('ignoring all effects on the Defending Pokemon, and protection from a named Ability', t => {
  const g = match(t, ['IronSkull'], ['Soft'], { on: { a: ['Fire Test Energy'] } }); g.attack(0, 'Strike'); assert.equal(g.harm('Soft'), 60)
  const s = match(t, ['Solaris', 'Luna'], ['BigBlaster'], { on: { b: ['Fire Test Energy'] } }); s.attack(1, 'Blast'); assert.equal(s.harm('Solaris', 0), 30)
  const no = match(t, ['Solaris', 'Plain'], ['BigBlaster'], { on: { b: ['Fire Test Energy'] } }); no.attack(1, 'Blast'); assert.equal(no.harm('Solaris', 0), 80, 'Luna is not in play')
})

test('a lasting guard ends when its Pokemon leaves its place', t => {
  const g = match(t, ['Warden', 'Plain'], ['Blaster'], { on: { a: ['Fire Test Energy'], b: ['Fire Test Energy'] } }); g.attack(0, 'Ward'); g.attack(1, 'Blast')
  assert.equal(g.harm('Warden', 0), 0)
  const h = match(t, ['Warden', 'Plain'], ['Blaster'], { on: { a: ['Fire Test Energy'], b: ['Fire Test Energy'] } }); h.attack(0, 'Ward'); h.play(1, 'Pull'); if (h.q(1)?.cards) h.pick(['Plain'], 1)
  assert.equal(h.slot('Plain', 0), 'active'); h.attack(1, 'Blast'); assert.equal(h.harm('Plain', 0), 50, 'the guard left the Active Spot')
})
