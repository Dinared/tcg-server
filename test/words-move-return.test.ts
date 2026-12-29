import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Zed: mon(), Rock: { ...mon(), Stage: 'Stage 1 - Plain' }, Elder: { ...mon(), Stage: 'Stage 1 - Plain' }, Host: mon(), Form: { ...mon(), Stage: 'Stage 1 - Host' }, FoeForm: { ...mon(), Stage: 'Stage 1 - Host' }, Wisp: mon(), Target: mon(), Extra: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' },
  Field: { Stage: 'Trainer - Stadium', Text: 'Look around.' },
  StadiumGrab: mon('[C] Grab: 10 damage. Search your deck for a Stadium card, show it to your opponent, and put it into your hand. Shuffle your deck afterward. If there is any Stadium card in play, discard it.'),
  Surge: mon("[C] Surge: 150 damage. Search your discard pile for 8 [R] Energy cards, show them to your opponent, and shuffle them into your deck. (This attack does nothing if you don't have 8 [R] Energy cards in your discard pile.)"),
  Rising: mon('Ability: Rising. Once during your turn (before your attack), if this Pokemon is in your discard pile, you may flip a coin. If heads, put this Pokemon onto your Bench and attach 3 different types of basic Energy cards from the discard pile to this Pokemon. | [C] Tap: 50 damage.'),
  Drift: mon("Ability: Drift. At the end of your opponent's turn, if this Pokemon has any damage counters on it, flip a coin. If tails, shuffle this Pokemon and all cards attached to it into your deck. | [C] Tap: 50 damage."),
  Tidy: supporter('Draw 4 cards. At the end of this turn, if you have 3 or more cards in your hand, shuffle cards from your hand into your deck until you have 2 cards in your hand.'),
  Sprinkle: mon('[C] Sprinkle: Discard 2 Energy from this Pokemon. If you discarded any Energy in this way, your opponent shuffles their Active Pokemon and all attached cards into their deck.'),
  Morph: mon("Poke-Power: Weather Change. Once during your turn (before your attack), you may search your deck for Sunny Morph, Rain Morph, or Snow-cloud Morph and switch it with Morph. (Any cards attached to Morph, damage counters, Special Conditions, and effects on it are now on the new Pokemon.) Shuffle Morph back into your deck. You can't use more than 1 Weather Change Poke-Power each turn. | [C] Tap: 20 damage."),
  'Sunny Morph': mon(), 'Rain Morph': mon(), 'Snow-cloud Morph': mon(),
  Shell: { ...mon('[C] Gather: Search your deck for Shell, Rock, or any Basic Pokemon and put as many of them as you like onto your Bench. Shuffle your deck afterward. Treat the new Benched Pokemon as Basic Pokemon.'), Stage: 'Stage 1 - Plain' },
  Swim: mon('[C] Call: Search your deck for Swim and put as many of them as you like onto your Bench. Shuffle your deck afterward.'),
  Fusion: mon('[C] Merge: Flip a coin. If heads, search your deck for a Pokemon and switch it with this Pokemon. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon. If you switched a Pokemon in this way, put this card into your deck. Then, shuffle your deck.'),
  Relay: mon('Ability: Relay. Once during your turn, when this Pokemon moves from the Active Spot to the Bench, you may search your deck for a Relay ex and switch it with this Pokemon. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon. If you switched a Pokemon in this way, put this card into your deck. Then, shuffle your deck. | [C] Tap: 50 damage.', { 'Retreat Cost': '0' }),
  'Relay ex': mon(),
  Trail: item('Choose a Pokemon on your Bench. Shuffle it and any cards attached to it into your deck.'),
  Recall: mon('[C] Recall: Flip a coin. If heads, you may return any number of your Pokemon in play and all cards attached to them to your hand.'),
  SwapOut: item('Switch 1 of your Benched Pokemon with your Active Pokemon.'),
  Paint: mon('[C] Paint: Flip a coin. If heads, the Defending Pokemon is now Confused. Then, choose 1 of your Benched Pokemon and switch this Pokemon with it.'),
  PickPlayer: supporter('Choose a player. That player shuffles their hand into their deck and draws 4 cards.'),
  SweepEnergy: mon("[C] Sweep: 10 damage. Choose an Energy card attached to the Defending Pokemon and put that card at the bottom of your opponent's deck."),
  WarmUp: mon('[R] Warm: If you have any Benched Pokemon, search your deck for a [R] Energy card and attach it to 1 of them. Then shuffle your deck.'),
  Home: mon('[F] Home: If you have any Benched Pokemon, shuffle 1 of them and all cards attached to it into your deck.'),
  Recycle: mon('[C] Recycle: Put 3 cards from your discard pile on the bottom of your deck in any order.'),
  Boom: mon('[C] Boom: 20 damage. Flip a coin. If heads, return this Pokemon and all cards attached to it to your hand. (Either way, this attack does its damage.)'),
  Recoil: mon("[C] Recoil: 20 damage. Return this Pokemon and all cards attached to it to your hand. (If you don't have any Benched Pokemon, this attack does nothing.)"),
  SparkMove: mon('[L] Move: 20 damage. Take 1 [L] Energy card attached to this Pokemon and attach it to 1 of your Benched Pokemon. If you have no Benched Pokemon, discard that Energy card.'),
  Unmake: mon("[P] Unmake: Choose an evolved Pokemon (your own or your opponent's). Return the highest Stage Evolution card on that Pokemon to its player's hand. That Pokemon is no longer Asleep, Confused, Paralyzed, or Poisoned, or anything else that might be the result of an attack (just as if you had evolved it)."),
}

const match = (t: TestContext, anns: string[], bobs: string[], more: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, more.on, more.hand ?? []), { game } = g.room, { rules } = game, coins = [...(more.coins ?? [])]
  game.coin = () => (coins.length ? coins.shift()! : true)
  const who = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.q(who(seat))
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const pick = (names: string[] = [], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, `no choice for seat ${seat}`)
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen among ${qq.cards.filter(o => o.ok).map(o => o.front.name)}`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const say = (label: string, seat = 0) => {
    const qq = q(seat); assert.ok(qq, `no question for ${label}`)
    const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`)
    who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const answer = (port: string, seat = 0, value?: number) => {
    const qq = q(seat); assert.ok(qq, 'no question'); assert.ok(qq.choices.some(o => o.port === port), `${port} is not among ${qq.choices.map(o => o.port)}`)
    who(seat).do({ do: 'answer', step: qq.step, port, ...(value === undefined ? {} : { value }) })
  }
  const attack = (name: string, seat = 0) => {
    const v = who(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' }); const qq = q(seat); assert.ok(qq, 'no attack question')
    const c = qq.choices.find(o => o.label.includes(name)); assert.ok(c, `${name} is not offered among ${qq.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const use = (name: string, seat = 0, inPile = false) => {
    const v = who(seat), id = inPile ? g.data.seats[seat].piles[rules.discard!].find(c => g.data.prints[c.print].name === name)!.id : g.card(name, seat)!.id
    v.do({ do: 'ability', id })
    const qq = q(seat)
    if (qq?.choices.some(o => o.port === 'power' || o.port === 'yes')) {
      const c = qq.choices.find(o => o.port === 'power') ?? qq.choices.find(o => o.port === 'yes')!
      v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
    }
  }
  const raw = (zone: string, seat: number, name: string) => g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)
  const play = (name: string, seat = 0) => g.put(who(seat), name, 1.32 + seat * 5, -0.72, true)
  const benched = [0, 0]
  const bench = (name: string, seat = 0) => g.put(who(seat), name, BENCH[0] + (benched[seat]++) * 0.66, BENCH[1], true)
  const attached = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name).toSorted() : [] }
  const evolve = (name: string, from: string, seat = 0) => { add([name], seat, HAND); const was = g.data.turn.seat; g.data.turn.seat = seat; who(seat).do({ do: 'evolve', id: raw(HAND, seat, name)!.id, on: g.card(from, seat)!.id }); g.data.turn.seat = was }
  return { ...g, game, rules, who, q, add, pile, pick, say, answer, attack, use, play, raw, bench, attached, evolve, hand: (seat = 0) => pile(HAND, seat), deck: (seat = 0) => pile(rules.deck!, seat), discard: (seat = 0) => pile(rules.discard!, seat), log: (seat = 1) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}

test('a Stadium searched from the deck may discard the Stadium in play', t => {
  const g = match(t, ['StadiumGrab'], ['Plain'], { hand: ['Field'] }); g.add(['Field', 'Next'], 0); g.lay('Field'); g.attack('Grab')
  assert.ok(g.q()?.cards, 'it asks which Stadium to take'); g.pick(['Field'])
  assert.deepEqual(g.hand(), ['Field'], 'the old Stadium is gone and the new one is in hand')
  assert.equal(Object.values(g.data.shared).flat().length, 0, 'the Stadium in play is discarded')
  const h = match(t, ['StadiumGrab'], ['Plain']); h.add(['Field', 'Next'], 0); h.attack('Grab'); h.pick(['Field']); assert.ok(h.hand().includes('Field')); assert.ok(!h.data.shared.Stadium?.length)
})

test('an attack that does nothing without enough cards in the discard pile does no damage and moves nothing', t => {
  const g = match(t, ['Surge'], ['Plain']); g.add(Array<string>(7).fill('Fire Energy'), 0, g.rules.discard!); g.attack('Surge')
  assert.ok(!g.q()); assert.equal(g.harm('Plain'), 0); assert.equal(g.discard().length, 7)
  const h = match(t, ['Surge'], ['Plain']); h.add(Array<string>(8).fill('Fire Energy'), 0, h.rules.discard!); h.attack('Surge')
  assert.equal(h.harm('Plain'), 150); assert.equal(h.discard().length, 0); assert.equal(h.deck().filter(n => n === 'Fire Energy').length, 8)
})

test('an ability from the discard pile comes to the Bench and attaches three different basic Energy', t => {
  const g = match(t, ['Plain'], ['Plain'], { coins: [true] }); g.add(['Rising', 'Fire Energy', 'Fire Energy', 'Water Energy', 'Lightning Energy'], 0, g.rules.discard!)
  g.use('Rising', 0, true); assert.ok(g.q()?.cards, 'it asks which types'); g.pick(['Fire Energy', 'Water Energy', 'Lightning Energy'])
  assert.ok(!g.q()); assert.equal(g.slot('Rising'), 'bench'); assert.deepEqual(g.attached('Rising'), ['Fire Energy', 'Lightning Energy', 'Water Energy']); assert.equal(g.discard().filter(n => n === 'Fire Energy').length, 1)
  const h = match(t, ['Plain'], ['Plain'], { coins: [false] }); h.add(['Rising', 'Fire Energy', 'Water Energy', 'Lightning Energy'], 0, h.rules.discard!)
  h.use('Rising', 0, true); assert.ok(!h.q()); assert.ok(!h.card('Rising')); assert.equal(h.discard().filter(n => n === 'Rising').length, 1)
})

test("at the end of the opponent's turn a damaged Pokemon may shuffle itself and attached cards into its deck on tails", t => {
  const g = match(t, ['Drift', 'Next'], ['Plain'], { on: { a: ['Water Energy'] }, coins: [false] }); g.card('Drift').counters.white = 2
  g.a.do({ do: 'turnto', by: 1 }); assert.ok(!g.q(), 'not at the end of its own turn'); assert.ok(g.card('Drift'))
  g.b.do({ do: 'turnto', by: 1 }); assert.ok(!g.q()); assert.ok(!g.card('Drift')); assert.deepEqual([...g.hand(), ...g.deck()].toSorted(), ['Drift', 'Water Energy']); assert.equal(g.discard().length, 0)
  const h = match(t, ['Drift', 'Next'], ['Plain'], { on: { a: ['Water Energy'] }, coins: [true] }); h.card('Drift').counters.white = 2
  h.a.do({ do: 'turnto', by: 1 }); h.b.do({ do: 'turnto', by: 1 }); assert.ok(h.card('Drift')); assert.ok(h.card('Water Energy'))
  const n = match(t, ['Drift', 'Next'], ['Plain'], { coins: [false] }); n.a.do({ do: 'turnto', by: 1 }); n.b.do({ do: 'turnto', by: 1 }); assert.ok(n.card('Drift'), 'no damage counters means no trigger')
})

test('at the end of the turn, cards are shuffled from the hand until two remain', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Tidy', 'A', 'B', 'C'] }); g.add(['Seed', 'Wet', 'Zed'], 0); g.play('Tidy')
  assert.deepEqual(g.hand().toSorted(), ['A', 'B', 'C', 'Seed', 'Wet', 'Zed'])
  g.a.do({ do: 'turnto', by: 1 }); assert.ok(g.q()?.cards?.length === 6, 'it asks which cards to keep')
  g.pick(['A', 'Seed']); assert.ok(!g.q()); assert.deepEqual(g.hand().toSorted(), ['A', 'Seed']); assert.equal(g.deck().length, 4); assert.deepEqual(g.discard(), ['Tidy'])
  const h = match(t, ['Plain'], ['Plain'], { hand: ['Tidy'] }); h.add(['Seed', 'Wet'], 0); h.play('Tidy'); h.a.do({ do: 'turnto', by: 1 }); assert.ok(!h.q(), 'fewer than three cards'); assert.deepEqual(h.hand().toSorted(), ['Seed', 'Wet'])
})

test('discarding any Energy lets the opponent shuffle their Active Pokemon and attached cards into their deck', t => {
  const g = match(t, ['Sprinkle'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'], b: ['Water Energy'] } }); g.attack('Sprinkle')
  assert.ok(!g.q()); assert.equal(g.attached('Sprinkle').length, 0); assert.ok(!g.card('Plain', 1)); assert.ok(g.deck(1).includes('Plain')); assert.equal(g.discard().length, 2)
  const one = match(t, ['Sprinkle'], ['Plain'], { on: { a: ['Fire Energy'], b: ['Water Energy'] } }); one.attack('Sprinkle'); assert.ok(!one.card('Plain', 1)); assert.equal(one.attached('Sprinkle').length, 0)
  const none = match(t, ['Sprinkle'], ['Plain'], { on: { b: ['Water Energy'] } }); none.attack('Sprinkle'); assert.ok(none.card('Plain', 1)); assert.equal(none.discard().length, 0)
})

test('searching a form and switching it with this Pokemon keeps what is attached and shuffles this card back', t => {
  const g = match(t, ['Morph'], ['Plain'], { on: { a: ['Water Energy'] } }); g.add(['Rain Morph', 'Sunny Morph', 'Seed'], 0); g.card('Morph').counters.white = 2
  g.use('Morph'); assert.ok(g.q()?.cards, 'it asks which form'); g.pick(['Rain Morph'])
  assert.ok(!g.q()); assert.equal(g.slot('Rain Morph'), 'active'); assert.ok(!g.card('Morph')); assert.ok(g.deck().includes('Morph')); assert.deepEqual(g.attached('Rain Morph'), ['Water Energy']); assert.equal(g.harm('Rain Morph', 0), 20)
  assert.ok(g.deck().includes('Sunny Morph') && g.deck().includes('Seed'))
})

test('named evolved cards and any Basic Pokemon can be put onto the Bench and count as Basic', t => {
  const g = match(t, ['Shell'], ['Plain']); g.add(['Shell', 'Rock', 'Wisp', 'Elder'], 0); g.attack('Gather')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Rock', 'Shell', 'Wisp']); g.pick(['Shell', 'Rock', 'Wisp'])
  assert.ok(!g.q()); assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Shell').length, 2); assert.equal(g.slot('Rock'), 'bench'); assert.equal(g.slot('Wisp'), 'bench'); assert.deepEqual(g.deck(), ['Elder']); assert.equal(g.data.marks?.length, 3); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  const h = match(t, ['Shell'], ['Plain']); h.add(['Shell', 'Rock', 'Wisp'], 0); h.attack('Gather'); h.pick([]); assert.ok(!h.q()); assert.deepEqual(h.deck().toSorted(), ['Rock', 'Shell', 'Wisp'])
})

test('a search for copies of the card itself puts as many as wanted onto the Bench', t => {
  const g = match(t, ['Swim'], ['Plain']); g.add(['Swim', 'Swim', 'Swim', 'Next'], 0); g.attack('Call'); g.pick(['Swim', 'Swim'])
  assert.ok(!g.q()); assert.equal(g.deck().toSorted().join(), ['Next', 'Swim'].toSorted().join()); assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Swim').length, 3)
})

test('a searched Pokemon takes the place of this Pokemon, cards attached and counters stay, and this card goes into the deck', t => {
  const g = match(t, ['Fusion'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [true] }); g.add(['Target', 'Seed'], 0); g.card('Fusion').counters.white = 3
  g.attack('Merge'); assert.ok(g.q()?.cards); g.pick(['Target'])
  assert.ok(!g.q()); assert.equal(g.slot('Target'), 'active'); assert.ok(!g.card('Fusion')); assert.ok(g.deck().includes('Fusion')); assert.deepEqual(g.attached('Target'), ['Fire Energy']); assert.equal(g.harm('Target', 0), 30); assert.ok(!g.deck(1).includes('Fusion'))
  const h = match(t, ['Fusion'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [false] }); h.add(['Target'], 0); h.attack('Merge'); assert.ok(!h.q()); assert.ok(h.card('Fusion')); assert.ok(!h.deck().includes('Fusion'))
})

test('an ability that triggers on going to the Bench swaps in the named Evolution and puts this card into the deck', t => {
  const g = match(t, ['Relay', 'Next'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Relay ex', 'Seed'], 0); g.card('Relay').counters.white = 2
  g.a.do({ do: 'retreat' }); g.answer('yes'); g.answer('yes'); assert.ok(g.q()?.cards); g.pick(['Relay ex'])
  assert.ok(!g.q()); assert.equal(g.slot('Relay ex'), 'bench'); assert.ok(g.deck().includes('Relay')); assert.deepEqual(g.attached('Relay ex'), ['Fire Energy']); assert.equal(g.harm('Relay ex', 0), 20)
})

test('choosing a Benched Pokemon shuffles it and its attached cards into the deck', t => {
  const g = match(t, ['Plain', 'Next', 'Wet'], ['Plain'], { hand: ['Trail', 'Seed'] }); const seed = g.a.hand().find(c => c.front.name === 'Seed')!; g.a.do({ do: 'attach', ids: [seed.id], to: g.card('Next')!.id })
  g.play('Trail'); assert.ok(g.q()?.cards); g.pick(['Next']); assert.ok(!g.q()); assert.ok(!g.card('Next')); assert.ok(g.deck().includes('Next') && g.deck().includes('Seed')); assert.ok(g.card('Wet'))
  const h = match(t, ['Plain'], ['Plain'], { hand: ['Trail'] }); h.add(['Next'], 0); h.play('Trail'); assert.ok(!h.q()); assert.ok(h.card('Plain'))
})

test('any number of your Pokemon in play may go back to the hand with their attached cards', t => {
  const g = match(t, ['Recall', 'Next', 'Wet'], ['Plain'], { on: { a: ['Water Energy'] }, coins: [true] }); g.attack('Recall'); g.answer('yes')
  assert.ok(g.q()?.cards); g.pick(['Next', 'Wet']); assert.ok(!g.q()); assert.ok(g.card('Recall')); assert.ok(g.hand().includes('Next') && g.hand().includes('Wet')); assert.deepEqual(g.attached('Next'), [])
  const h = match(t, ['Recall', 'Next'], ['Plain'], { coins: [true] }); h.attack('Recall'); h.answer('yes'); assert.ok(h.q()?.cards); h.pick([]); assert.ok(!h.q()); assert.ok(h.card('Next')); assert.ok(h.card('Recall'))
  const n = match(t, ['Recall', 'Next'], ['Plain'], { coins: [false] }); n.attack('Recall'); assert.ok(!n.q()); assert.ok(n.card('Next'))
})

test('switching the Bench with the Active Pokemon and switching after a coin both ask the right player', t => {
  const g = match(t, ['Plain', 'Next', 'Wet'], ['Plain'], { hand: ['SwapOut'] }); g.play('SwapOut'); assert.ok(g.q()?.cards); g.pick(['Wet']); assert.equal(g.slot('Wet'), 'active'); assert.equal(g.slot('Plain'), 'bench'); assert.deepEqual(g.discard(), ['SwapOut'])
  const h = match(t, ['Paint', 'Next'], ['Plain'], { coins: [true] }); h.attack('Paint'); assert.ok(!h.q()); assert.equal(h.slot('Next'), 'active'); assert.equal(h.card('Plain', 1).turn, 2)
  const k = match(t, ['Paint', 'Next'], ['Plain'], { coins: [false] }); k.attack('Paint'); assert.equal(k.slot('Paint'), 'active'); assert.equal(k.card('Plain', 1).turn, 0)
})

test('choosing a player shuffles only that hand into the deck and draws four', t => {
  const g = match(t, ['PickPlayer'], ['Plain'], { hand: ['PickPlayer', 'Next', 'Wet'] }); g.add(['Seed', 'Zed', 'Extra', 'Target'], 0); g.add(['Seed', 'Zed', 'Extra', 'Target'], 1); g.add(['Seed'], 1, HAND); g.play('PickPlayer'); g.say('You'); assert.equal(g.hand().length, 4); assert.deepEqual(g.hand(1), ['Seed']); assert.equal(g.deck(1).length, 4)
  const h = match(t, ['PickPlayer'], ['Plain'], { hand: ['PickPlayer', 'Next'] }); h.add(['Seed', 'Zed', 'Extra', 'Target'], 1); h.play('PickPlayer'); h.say('Your opponent'); assert.ok(!h.q()); assert.deepEqual(h.hand(1).sort(), ['Extra', 'Seed', 'Target', 'Zed']); assert.deepEqual(h.hand().toSorted(), ['Next']); assert.deepEqual(h.discard(), ['PickPlayer'])
})

test("an Energy attached to the Defending Pokemon is put on the bottom of the opponent's deck", t => {
  const g = match(t, ['SweepEnergy'], ['Plain'], { on: { b: ['Fire Energy', 'Water Energy'] } }); g.add(['Seed'], 1); g.attack('Sweep'); assert.ok(g.q()?.cards); g.pick(['Water Energy'])
  assert.equal(g.deck(1)[0], 'Water Energy'); assert.ok(g.hand(1).includes('Seed')); assert.ok(g.card('Fire Energy', 1)); assert.equal(g.discard().length, 0); assert.equal(g.harm('Plain'), 10)
  const n = match(t, ['SweepEnergy'], ['Plain']); n.attack('Sweep'); assert.ok(!n.q()); assert.equal(n.harm('Plain'), 10)
})

test('with a Benched Pokemon an Energy from the deck is attached to one, otherwise nothing happens', t => {
  const g = match(t, ['WarmUp', 'Next'], ['Plain']); g.add(['Fire Energy', 'Seed'], 0); g.attack('Warm'); g.pick(['Fire Energy'])
  assert.ok(!g.q()); assert.equal(g.attached('Next').length, 1); assert.ok(!g.deck().includes('Fire Energy'))
  const n = match(t, ['WarmUp'], ['Plain']); n.add(['Fire Energy'], 0); const before = n.deck(); n.attack('Warm'); assert.ok(!n.q()); assert.deepEqual(n.deck(), before)
})

test('if there is a Benched Pokemon, one of them and its attached cards are shuffled into the deck', t => {
  const g = match(t, ['Home', 'Next', 'Wet'], ['Plain'], { hand: ['Fire Energy'] }); const e = g.a.hand().find(c => c.front.name === 'Fire Energy')!; g.a.do({ do: 'attach', ids: [e.id], to: g.card('Next')!.id })
  g.attack('Home'); assert.ok(g.q()?.cards); g.pick(['Next']); assert.ok(!g.q()); assert.ok(!g.card('Next')); assert.ok(g.deck().includes('Next') && g.deck().includes('Fire Energy')); assert.ok(g.card('Wet'))
  const n = match(t, ['Home'], ['Plain']); n.attack('Home'); assert.ok(!n.q()); assert.ok(n.card('Home'))
})

test('cards put from the discard pile on the bottom of the deck keep the chosen order and leave the rest', t => {
  const g = match(t, ['Recycle'], ['Plain']); g.add(['Seed', 'Wet', 'Zed', 'Extra'], 0, g.rules.discard!); g.add(['Next'], 0); g.attack('Recycle'); g.pick(['Seed', 'Wet', 'Zed'])
  assert.deepEqual(g.discard(), ['Extra']); assert.deepEqual(g.deck().slice(0, 3).toSorted(), ['Seed', 'Wet', 'Zed']); assert.deepEqual(g.deck().slice(3), ['Next'])
})

test('returning this Pokemon from an attack still does its damage, and without a Bench the attack does nothing', t => {
  const g = match(t, ['Boom', 'Next'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [true] }); g.attack('Boom'); assert.ok(!g.q()); assert.equal(g.harm('Plain'), 20); assert.ok(g.hand().includes('Boom') && g.hand().includes('Fire Energy')); assert.equal(g.slot('Next'), 'active')
  const n = match(t, ['Boom', 'Next'], ['Plain'], { coins: [false] }); n.attack('Boom'); assert.equal(n.harm('Plain'), 20); assert.ok(n.card('Boom')); assert.equal(n.slot('Boom'), 'active')
  const r = match(t, ['Recoil'], ['Plain'], { on: { a: ['Fire Energy'] } }); r.attack('Recoil'); assert.ok(!r.q()); assert.equal(r.harm('Plain'), 0); assert.ok(r.card('Recoil')); assert.deepEqual(r.attached('Recoil'), ['Fire Energy'])
  const s = match(t, ['Recoil', 'Next'], ['Plain'], { on: { a: ['Fire Energy'] } }); s.attack('Recoil'); assert.equal(s.harm('Plain'), 20); assert.ok(s.hand().includes('Recoil') && s.hand().includes('Fire Energy')); assert.equal(s.slot('Next'), 'active')
})

test('an Energy attached to this Pokemon moves to the Bench, or is discarded when the Bench is empty', t => {
  const g = match(t, ['SparkMove', 'Next'], ['Plain'], { on: { a: ['Lightning Energy'] } }); g.attack('Move'); assert.deepEqual(g.attached('Next'), ['Lightning Energy']); assert.equal(g.harm('Plain'), 20)
  const n = match(t, ['SparkMove'], ['Plain'], { on: { a: ['Lightning Energy'] } }); n.attack('Move'); assert.ok(!n.q()); assert.equal(n.attached('SparkMove').length, 0); assert.deepEqual(n.discard(), ['Lightning Energy']); assert.equal(n.harm('Plain'), 20)
})

test('choosing an evolved Pokemon returns its top card to its owner hand and cures it', t => {
  const g = match(t, ['Unmake', 'Host'], ['Host'], { hand: ['Form'], on: { a: ['Psychic Energy'] } })
  g.evolve('Form', 'Host'); g.evolve('FoeForm', 'Host', 1)
  g.card('Form').counters.red = 1; g.card('FoeForm', 1).counters.blue = 1
  g.attack('Unmake'); assert.ok(g.q()?.cards, 'either side may be chosen'); g.pick(['FoeForm'])
  assert.ok(!g.q()); assert.ok(g.card('Form')); assert.equal(g.card('Form').counters.red, 1); assert.ok(!g.card('FoeForm', 1)); assert.ok(g.hand(1).includes('FoeForm')); assert.ok(g.card('Host', 1)); assert.deepEqual(g.raw(HAND, 1, 'FoeForm')!.counters, {})
  const h = match(t, ['Unmake', 'Host'], ['Plain'], { hand: ['Form'], on: { a: ['Psychic Energy'] } })
  h.evolve('Form', 'Host'); h.card('Form').counters.blue = 1
  h.attack('Unmake'); assert.ok(!h.q(), 'the only evolved Pokemon is taken without a question'); assert.ok(!h.card('Form')); assert.ok(h.hand().includes('Form')); assert.ok(h.card('Host')); assert.deepEqual(h.raw(HAND, 0, 'Form')!.counters, {})
})
