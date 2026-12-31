import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Foe: mon(), Fodder: mon('[C] Tap: 10 damage.'),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  Cancelor: mon("Poke-Power: Cancel. Once during your opponent's turn, when your opponent's Pokemon uses any Poke-Power, you may discard 2 cards from your hand and prevent all effects of that Poke-Power. (This counts as that Pokemon using its Poke-Power.) This power can't be used if Cancelor is affected by a Special Condition. | [C] Tap: 10 damage."),
  Sprayer: { Stage: 'Trainer', Text: "You may play this card during your opponent's turn when your opponent's Pokemon uses any Poke-Power. Prevent all effects of that Poke-Power. (This counts as that Pokemon using its Poke-Power.) If you have 2 or less Pokemon SP in play, you can't play this card." },
  Sleepy: mon("Poke-Power: Nap. Once during your turn (before your attack), you may draw a card. If you do, your turn ends. This power can't be used if Sleepy is affected by a Special Condition. | [C] Tap: 10 damage."),
  Spinner: mon("Poke-Power: Spin. Once during your turn (before your attack), you may have your opponent flip 2 coins. If both of them are heads, your turn ends. This power can't be used if Spinner is affected by a Special Condition. | [C] Tap: 10 damage."),
  Blaster: mon("Poke-Power: Blast. Once during your turn (before your attack), you may use this power. If you do, Blaster is Knocked Out. Draw a card. This power can't be used if Blaster is affected by a Special Condition. | [C] Tap: 10 damage."),
  Sacrificer: mon("Poke-Power: Sacrifice. Once during your turn (before your attack), you may choose 1 of your Pokemon in play and that Pokemon is Knocked Out. This power can't be used if Sacrificer is affected by a Special Condition. | [C] Tap: 10 damage."),
  Gazer: mon("Poke-Power: Gaze. Once during each player's turn, you may draw a card. | [C] Tap: 10 damage."),
  Shifter: mon("Ability: Swap Shift. As long as this Pokemon is in the Active Spot, each Supporter card in your opponent's hand has the effect ''Draw 3 cards.'' (This happens instead of the card's usual effect.)"),
  PriceSup: { Stage: 'Trainer - Supporter', Text: 'You can play this card only if you discard another card from your hand. | Draw 5 cards.' },
  NeedSup: { Stage: 'Trainer - Supporter', Text: 'You can use this card only if you go second, and only on your first turn. | Draw 6 cards.' },
  Hydrant: mon('Pokemon Power: Gush. You may make Spray do 10 more damage for each [W] Energy attached to this Pokemon, but not used to pay for Spray\'s Energy cost. | [L] Spray: 20 damage.'),
  Tentacler: mon('[W][C] Dark Tentacle: 30 damage. During your opponent\'s next turn, the Defending Pokemon can\'t evolve except from effects of attacks or Pokemon Powers. (Benching that Pokemon ends this effect.)', { Type: 'Water' }),
  'Stage 1 - Foe': mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Foe' }),
  'Stage 1 - Shifter Foe': mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Shifter Foe' }),
  'Stage 1 - Quick Foe': mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Quick Foe' }),
  'Stage 1 - Grow Foe': mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Grow Foe' }),
  'Shifter Foe': mon("Poke-Power: Shift. Once during your turn (before your attack), you may search your deck for a card that evolves from this Pokemon and put it onto this Pokemon to evolve it. | [C] Tap: 10 damage."),
  'Quick Foe': mon('Poke-Power: Quick. Once during your turn (before your attack), you may put any Pokemon card from your hand onto this Pokemon to evolve it. | [C] Tap: 10 damage.'),
  'Grow Foe': mon('[C] Grow: 10 damage. Search your deck for a card that evolves from this Pokemon and put it onto this Pokemon to evolve it.'),
  'Sp One': mon('[C] Tap: 10 damage.', { Stage: 'Basic (SP)' }), 'Sp Two': mon('[C] Tap: 10 damage.', { Stage: 'Basic (SP)' }), 'Sp Three': mon('[C] Tap: 10 damage.', { Stage: 'Basic (SP)' }),
  Hexer: mon("[C] Hex: 10 damage. Your opponent can't play any Pokemon from his or her hand to evolve the Defending Pokemon during his or her next turn.", { Type: 'Fire' }),
  DoubleHex: mon("[C] Hex: 10 damage. During your opponent's next turn, the Defending Pokemon can't evolve except from effects of attacks or Pokemon Powers. (Benching that Pokemon ends this effect.) Your opponent can't play any Pokemon from his or her hand to evolve the Defending Pokemon during his or her next turn.", { Type: 'Fire' }),
  Lull: mon('[C] Lull: 10 damage. The Defending Pokemon is now Asleep.', { Type: 'Fire' }),
  Binder: mon("Poke-Body: Binding Aura. Your opponent can't play any Basic Pokemon or Evolution cards from his or her hand to evolve an Asleep Pokemon and can't attach any Energy cards from his or her hand to an Asleep Pokemon. | [C] Hit: 10 damage.", { Type: 'Fire' }),
  'Sweet Drop': { Stage: 'Trainer', Text: 'Choose 1 of your Basic Pokemon in play. If you have a Stage 1 or Stage 2 card that evolves from that Pokemon in your hand, put that card on the Basic Pokemon. (This counts as evolving that Pokemon.)' },
}
const game = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { room } = g, { data } = room.game, discard = room.game.rules.discard!
  const deck = room.game.rules.deck!
  const pile = (seat: number, zone = discard) => data.seats[seat].piles[zone].map((c: { print: number }) => data.prints[c.print].name)
  return { ...g, data, discard, deck, pile }
}
const feed = (g: ReturnType<typeof game>, seat: number, n = 1) => g.room.game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name: 'Fodder', set: '', faces: ['x'], fields: CARDS.Fodder })), g.deck, 'x')
const toHand = (g: ReturnType<typeof game>, seat: number, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
const powerUse = (g: ReturnType<typeof game>, name: string, seat = 1) => {
  const v = seat ? g.b : g.a, card = g.card(name, seat)!
  v.do({ do: 'ability', id: card.id })
  const q = g.q(v)
  if (q?.choices?.some(c => c.port === 'power')) { const c = q.choices.find(c => c.port === 'power')!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}
const pickCards = (g: ReturnType<typeof game>, v: ReturnType<typeof game>['a'], names: string[]) => {
  const q = g.q(v)!; const left = q.cards!.filter(c => c.ok); const ids = names.map(n => { const i = left.findIndex(c => c.front.name === n)!; return left.splice(i, 1)[0].id })
  v.do({ do: 'answer', step: q.step, port: 'pick', ids })
}
const finish = (g: ReturnType<typeof game>) => { for (let i = 0; i < 6; i++) { if (g.q(g.a)) g.answer(g.a); else if (g.q(g.b)) g.answer(g.b); else break } }

test('a cancelled Poke-Power that ends the turn still ends it', t => {
  const g = game(t, ['Plain', 'Cancelor'], ['Sleepy'], {}, ['Fodder', 'Fodder', 'Fodder']); feed(g, 1, 2)
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 1)
  powerUse(g, 'Sleepy')
  const q = g.q(g.a)!; assert.equal(q.hint, 'Use Cancel of Cancelor?')
  g.a.do({ do: 'answer', step: q.step, port: 'yes' }); pickCards(g, g.a, ['Fodder', 'Fodder'])
  finish(g)
  assert.equal(g.data.turn.seat, 0, 'the turn ends although the power was prevented')

  const h = game(t, ['Plain', 'Cancelor'], ['Sleepy'], {}, ['Fodder', 'Fodder', 'Fodder']); feed(h, 1, 2)
  h.a.do({ do: 'turnto', by: 1 }); powerUse(h, 'Sleepy')
  const hq = h.q(h.a)!; h.a.do({ do: 'answer', step: hq.step, port: 'no' })
  finish(h)
  assert.equal(h.data.turn.seat, 0, 'the normal case still ends the turn')
})

test('a cancelled Poke-Power that Knocks Out its own Pokemon still does so, and draws nothing', t => {
  const g = game(t, ['Plain', 'Cancelor'], ['Blaster', 'Next'], {}, ['Fodder', 'Fodder', 'Fodder']); feed(g, 1, 2)
  g.a.do({ do: 'turnto', by: 1 }); const b0 = g.b.hand().length
  powerUse(g, 'Blaster')
  const q = g.q(g.a)!; g.a.do({ do: 'answer', step: q.step, port: 'yes' }); pickCards(g, g.a, ['Fodder', 'Fodder'])
  finish(g)
  assert.ok(g.pile(1).includes('Blaster'), 'Blaster is Knocked Out')
  assert.equal(g.b.hand().length, b0, 'no card is drawn')
})

test('a cancelled Poke-Power does not Knock Out a chosen Pokemon, nor end a turn that depends on a coin', t => {
  const g = game(t, ['Plain', 'Cancelor'], ['Sacrificer', 'Next'], {}, ['Fodder', 'Fodder', 'Fodder'])
  g.a.do({ do: 'turnto', by: 1 })
  powerUse(g, 'Sacrificer')
  const q = g.q(g.a)!; g.a.do({ do: 'answer', step: q.step, port: 'yes' }); pickCards(g, g.a, ['Fodder', 'Fodder'])
  finish(g)
  assert.ok(g.card('Sacrificer', 1), 'nothing is Knocked Out')
  assert.ok(g.card('Next', 1), 'the chosen Pokemon stays')

  const s = game(t, ['Plain', 'Cancelor'], ['Spinner'], {}, ['Fodder', 'Fodder', 'Fodder'])
  s.room.game.coin = () => true
  s.a.do({ do: 'turnto', by: 1 }); powerUse(s, 'Spinner')
  const sq = s.q(s.a)!; s.a.do({ do: 'answer', step: sq.step, port: 'yes' }); pickCards(s, s.a, ['Fodder', 'Fodder'])
  finish(s)
  assert.equal(s.data.turn.seat, 1, 'the turn does not end: the coins were never flipped')

  const u = game(t, ['Plain'], ['Spinner'], {})
  u.room.game.coin = () => true
  u.a.do({ do: 'turnto', by: 1 }); powerUse(u, 'Spinner'); finish(u)
  assert.equal(u.data.turn.seat, 0, 'the normal case with two heads still ends the turn')
})

const KEEP = "Poke-Power: Keep. Once during your opponent's turn, if this Pokemon would be Knocked Out by damage from an attack, you may flip a coin. If heads, the Defending Pokemon is Knocked Out. | [C] Tap: 10 damage."
Object.assign(CARDS, { Keeper: mon(KEEP, { HP: '10' }), Hitter: mon('[C] Tap: 10 damage.') })
/** Carries on with the attack and what it starts, answering each question: the owner of Keeper says yes. Returns what was asked, by seat and hint. */
const strike = (g: ReturnType<typeof game>, v: typeof g.a) => {
  v.do({ do: 'allow' }); v.do({ do: 'attack' }); const asked: string[] = []
  for (let i = 0; i < 8; i++) {
    const seat = g.q(g.a) ? g.a : g.q(g.b) ? g.b : null; if (!seat) break
    const q = g.q(seat)!, attack = q.choices?.find(c => c.port === 'attack')
    if (attack) { seat.do({ do: 'answer', step: q.step, port: attack.port, value: attack.value }); continue }
    asked.push(`${seat === g.a ? 'Ann' : 'Bob'}: ${q.hint}`); seat.do({ do: 'answer', step: q.step, port: 'yes' })
  }
  return asked
}

test('a Poke-Power used in the turn of the other player is not offered a cancel to the owner of the cancel', t => {
  const g = game(t, ['Keeper'], ['Hitter', 'Cancelor'], {}, [])
  toHand(g, 1, ['Fodder', 'Fodder', 'Fodder']); g.a.do({ do: 'turnto', by: 1 })
  const asked = strike(g, g.b)
  assert.ok(asked.some(h => /Ann: Do you use it/.test(h)) || asked.some(h => /^Ann: /.test(h)), 'the owner of Keeper is asked about its power')
  assert.ok(!asked.some(h => /Cancel/.test(h)), 'Cancel is not offered in the turn of its owner')
})

test('a Trainer that cancels a Poke-Power is not offered in the turn of its owner', t => {
  const g = game(t, ['Sp One', 'Sp Two', 'Sp Three'], ['Keeper'], {}, ['Sprayer'])
  const asked = strike(g, g.a)
  assert.ok(asked.some(h => /^Bob: /.test(h)), 'the owner of Keeper is asked about its power')
  assert.ok(!asked.some(h => /Sprayer/.test(h)), 'Play Sprayer is not offered in the turn of its owner')
})

Object.assign(CARDS, { Gibberish: { Stage: 'Trainer - Supporter', Text: 'Zorp the frobnicated gleeb until the moon wobbles.' } })
const handOf = (g: ReturnType<typeof game>, seat: number) => g.pile(seat, HAND)

test('a Supporter that Swap Shift gives another effect draws 3 cards, and pays no price of its own', t => {
  const g = game(t, ['Shifter'], ['Plain'], {}, []); feed(g, 1, 5); toHand(g, 1, ['PriceSup'])
  g.a.do({ do: 'turnto', by: 1 }); g.put(g.b, 'PriceSup', 1.32, -0.72, true); finish(g)
  assert.equal(g.q(g.b) ?? null, null, 'nothing is asked of the player')
  assert.equal(handOf(g, 1).length, 4, 'only the 3 cards are drawn, on top of the card drawn for the turn')
  assert.equal(g.pile(1, g.deck).length, 1, 'and the rest stay in the deck')
  assert.ok(g.pile(1).includes('PriceSup'), 'the Supporter itself is discarded')

  const n = game(t, ['Shifter'], ['Plain'], {}, []); feed(n, 1, 5); toHand(n, 1, ['NeedSup'])
  n.a.do({ do: 'turnto', by: 1 }); n.put(n.b, 'NeedSup', 1.32, -0.72, true); finish(n)
  assert.equal(handOf(n, 1).length, 4, 'its needs of its own do not stop it: 3 cards more, on top of the turn draw')

  const u = game(t, ['Shifter'], ['Plain'], {}, []); feed(u, 1, 5); toHand(u, 1, ['Gibberish'])
  u.a.do({ do: 'turnto', by: 1 }); u.put(u.b, 'Gibberish', 1.32, -0.72, true); finish(u)
  assert.equal(handOf(u, 1).length, 4, 'a Supporter whose text cannot be read draws 3 as well')
})

test('without the Ability, the Supporter keeps its own price, and one that cannot be read is done by hand', t => {
  const g = game(t, ['Plain'], ['Plain'], {}, []); feed(g, 1, 5); toHand(g, 1, ['PriceSup', 'Fodder'])
  g.a.do({ do: 'turnto', by: 1 }); g.put(g.b, 'PriceSup', 1.32, -0.72, true)
  assert.ok(!handOf(g, 1).includes('PriceSup'), 'it is played, as the price is paid by another card in hand')
  const h = game(t, ['Plain'], ['Plain'], {}, []); feed(h, 1, 5); toHand(h, 1, ['NeedSup'])
  h.a.do({ do: 'turnto', by: 1 }); h.put(h.b, 'NeedSup', 1.32, -0.72, true)
  assert.deepEqual(handOf(h, 1), ['Fodder'], 'its text is not read, so the players do it by hand and nothing is drawn')
})

test('a Pokemon Power that adds damage for each spare Energy is used once in a turn, and adds it once', t => {
  const g = game(t, ['Hydrant'], ['Plain'], { a: ['Lightning Energy', 'Water Energy'] }, [])
  g.a.do({ do: 'allow' }); g.a.do({ do: 'ability', id: g.card('Hydrant', 0)!.id })
  const q = g.q(g.a); assert.ok(q, 'the power is offered'); g.answer(g.a)
  g.a.do({ do: 'ability', id: g.card('Hydrant', 0)!.id })
  assert.ok(!g.q(g.a)?.choices?.some(c => c.port === 'power'), 'it cannot be used again this turn')
  assert.match(g.notices(g.a).at(-1) ?? '', /has been used this turn/)
  g.hit()
  assert.equal(g.harm('Plain'), 30, 'one more 10 for the one spare [W] Energy, not 20')
})

/** Answers what is asked of the player, picking the card with this name when cards are offered. */
const settle = (g: ReturnType<typeof game>, v: ReturnType<typeof game>['a'], name: string) => {
  for (let i = 0; i < 6 && g.q(v); i++) {
    const q = g.q(v)!, c = q.cards?.find(c => c.ok && c.front.name === name)
    if (q.cards) { v.do({ do: 'answer', step: q.step, port: 'pick', ids: c ? [c.id] : [] }); continue }
    const attack = q.choices?.find(c => c.port === 'attack'); if (attack) { v.do({ do: 'answer', step: q.step, port: attack.port, value: attack.value }); continue }
    g.answer(v)
  }
}
const toDeck = (g: ReturnType<typeof game>, seat: number, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), g.deck, 'x')
const evolveFrom = (g: ReturnType<typeof game>, seat: number, id: string, on: string) => { const v = seat ? g.b : g.a; v.do({ do: 'evolve', id, on }) }

test('the Defending Pokemon that Dark Tentacle hits cannot evolve from the hand, nor with a Trainer', t => {
  const g = game(t, ['Tentacler'], ['Foe', 'Next'], { a: ['Water Energy', 'Fire Energy'] }, [])
  toHand(g, 1, ['Stage 1 - Foe', 'Sweet Drop'])
  g.hit(); assert.equal(g.data.turn.seat, 1, 'the attack ended the turn')
  const evo = g.b.hand().find(c => c.front.name === 'Stage 1 - Foe')!
  evolveFrom(g, 1, evo.id, g.card('Foe', 1)!.id)
  assert.ok(g.b.hand().some(c => c.front.name === 'Stage 1 - Foe'), 'it stays in the hand')
  assert.ok(g.card('Foe', 1), 'Foe is still there')

  g.put(g.b, 'Sweet Drop', 1.32, -0.72, true)
  for (let i = 0; i < 4 && g.q(g.b); i++) {
    const q = g.q(g.b)!; const foe = q.cards?.find(c => c.front.name === 'Foe'); if (foe) assert.equal(foe.ok, false, 'Foe cannot be chosen')
    g.answer(g.b)
  }
  assert.ok(g.b.hand().some(c => c.front.name === 'Stage 1 - Foe'), 'the Trainer does not evolve it')
  assert.ok(g.card('Foe', 1), 'Foe is still there')
})

test('a Pokemon Power or an attack that evolves the Defending Pokemon from the deck works, and so does a power from the hand', t => {
  const d = game(t, ['Tentacler'], ['Shifter Foe'], { a: ['Water Energy', 'Fire Energy'] }, [])
  toDeck(d, 1, ['Stage 1 - Shifter Foe', 'Fodder', 'Fodder', 'Fodder', 'Fodder', 'Fodder', 'Fodder']); d.hit(); d.b.do({ do: 'allow' })
  const c0 = game(t, ['Plain'], ['Shifter Foe'], {}, []); toDeck(c0, 1, ['Stage 1 - Shifter Foe', 'Fodder', 'Fodder', 'Fodder', 'Fodder', 'Fodder', 'Fodder']); c0.a.do({ do: 'turnto', by: 1 }); powerUse(c0, 'Shifter Foe', 1); 
  powerUse(d, 'Shifter Foe', 1); settle(d, d.b, 'Stage 1 - Shifter Foe')
  assert.ok(d.card('Stage 1 - Shifter Foe', 1), 'the power evolved it from the deck')

  const h = game(t, ['Tentacler'], ['Quick Foe'], { a: ['Water Energy', 'Fire Energy'] }, [])
  toHand(h, 1, ['Stage 1 - Quick Foe']); h.hit(); h.b.do({ do: 'allow' })
  powerUse(h, 'Quick Foe', 1)
  settle(h, h.b, 'Stage 1 - Quick Foe')
  assert.ok(h.card('Stage 1 - Quick Foe', 1), 'the power evolved it from the hand')

  const k = game(t, ['Tentacler'], ['Grow Foe'], { a: ['Water Energy', 'Fire Energy'], b: ['Fire Energy'] }, [])
  toDeck(k, 1, ['Stage 1 - Grow Foe', 'Fodder', 'Fodder', 'Fodder', 'Fodder', 'Fodder', 'Fodder']); k.hit(); k.b.do({ do: 'allow' }); k.b.do({ do: 'attack' }); settle(k, k.b, 'Stage 1 - Grow Foe')
  assert.ok(k.card('Stage 1 - Grow Foe', 1), 'the attack evolved it from the deck')
})

test('a Pokemon Power that evolves from the hand is refused under the wording without the exception', t => {
  const g = game(t, ['Hexer'], ['Quick Foe'], { a: ['Fire Energy'] }, [])
  toHand(g, 1, ['Stage 1 - Quick Foe']); g.hit(); assert.equal(g.data.turn.seat, 1)
  powerUse(g, 'Quick Foe', 1); settle(g, g.b, 'Stage 1 - Quick Foe')
  assert.ok(g.b.hand().some(c => c.front.name === 'Stage 1 - Quick Foe'), 'it stays in the hand')
  assert.ok(g.card('Quick Foe', 1), 'Quick Foe is not evolved')
})

test('a Pokemon Power that evolves from the hand is refused while the Defending Pokemon is Asleep under the Poke-Body', t => {
  const g = game(t, ['Lull', 'Binder'], ['Quick Foe'], { a: ['Fire Energy'] }, [])
  g.room.game.coin = () => false // tails: it stays Asleep at the Checkup
  toHand(g, 1, ['Stage 1 - Quick Foe']); g.hit(); assert.equal(g.data.turn.seat, 1)
  powerUse(g, 'Quick Foe', 1); settle(g, g.b, 'Stage 1 - Quick Foe')
  assert.ok(g.b.hand().some(c => c.front.name === 'Stage 1 - Quick Foe'), 'refused while Asleep')

  const h = game(t, ['Hitter', 'Binder'], ['Quick Foe'], { a: ['Fire Energy'] }, [])
  h.room.game.coin = () => false
  toHand(h, 1, ['Stage 1 - Quick Foe']); h.hit(); assert.equal(h.data.turn.seat, 1)
  powerUse(h, 'Quick Foe', 1); settle(h, h.b, 'Stage 1 - Quick Foe')
  assert.ok(h.card('Quick Foe', 1), 'not Asleep: the power evolves it from the hand')
})

test('when one wording without the exception also holds, a Pokemon Power from the hand is still refused', t => {
  const g = game(t, ['DoubleHex'], ['Quick Foe'], { a: ['Fire Energy'] }, [])
  toHand(g, 1, ['Stage 1 - Quick Foe']); g.hit(); assert.equal(g.data.turn.seat, 1)
  powerUse(g, 'Quick Foe', 1); settle(g, g.b, 'Stage 1 - Quick Foe')
  assert.ok(g.b.hand().some(c => c.front.name === 'Stage 1 - Quick Foe'), 'refused, whatever the exception says')
})
