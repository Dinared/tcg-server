import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { seats, toTable } from '../shared/layout.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { HAND } from '../shared/zones.ts'
const SEATS = seats(10)

const mon = (Text = '[-] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text = 'Attach this card to 1 of your Pokemon.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const machine = (Text = 'Attach this card to 1 of your Pokemon in play.') => ({ Stage: 'Trainer - Technical Machine', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(), Foe: mon(), FoeBench: mon(), BenchOne: mon(), BenchTwo: mon(), DarkHost: mon('[C] Tap: 50 damage.', { Type: 'Darkness' }),
  FoeEx: mon('[C] Bash: 30 damage.', { Stage: 'Basic (EX)' }), MyEx: mon('[C] Bash: 30 damage.', { Stage: 'Basic (EX)' }),
  Sweeper: mon("[C] Wave: This attack does 30 damage to each of your opponent's Pokemon. Your opponent's Active Pokemon is now Confused. (Don't apply Weakness and Resistance for Benched Pokemon.)", { Stage: 'Basic (EX)' }),
  Mover: mon("[-] Shift: Move a Pokemon Tool card attached to 1 of your opponent's Pokemon to another of your opponent's Pokemon (excluding Pokemon that already has a Pokemon Tool attached to it). (If an effect of this attack is prevented, this attack does nothing.)"),
  Hinder: tool("Attach this Pokemon Tool to 1 of your opponent's Pokemon-EX that doesn't already have a Pokemon Tool attached to it. | The attacks of the Pokemon this card is attached to cost [C] more."),
  Jammer: tool("Attach this Pokemon Tool to 1 of your opponent's Pokemon-EX that doesn't already have a Pokemon Tool attached to it. | The attacks of the Pokemon this card is attached to do 20 less damage to all Defending Pokemon (before applying Weakness and Resistance). (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Gadget: tool(), Trinket: tool(), 'Charm Bit': tool(), 'Other Bit': tool(),
  Warden: mon("Ability: Gate. As long as this Pokemon is in play, your opponent can't play Pokemon Tool cards. Remove any Pokemon Tool cards attached to your opponent's Pokemon and put them into their discard pile. | [C] Tap: 50 damage."),
  Flood: mon("Ability: Flood. As long as this Pokemon is in play, each player can't play any Technical Machine cards from their hand. Discard all Technical Machine cards in play (both yours and your opponent's). | [C] Tap: 50 damage."),
  Gamma: mon("Ability: Mark. Whenever you attach a Pokemon Tool card that has ''Charm Bit'' in its name from your hand to this Pokemon during your turn, you may leave your opponent's Active Pokemon Confused. | [C] Tap: 50 damage."),
  Whip: mon('[C] Lash: 50+ damage. If you attached a Pokemon Tool card from your hand to this Pokemon during this turn, this attack does 70 more damage.'),
  Taker: mon("[C] Rob: Look at your opponent's hand. Choose all Technical Machine and Pokemon Tool cards there and put them into their deck. Your opponent shuffles the deck afterward."),
  Pitcher: mon("[C] Pitch: 20+ damage. You may discard a combination of up to 2 Pokemon Tool cards and Rocket's Secret Machine cards from your hand. If you do, this attack does 20 damage plus 30 more damage for each card you discarded."),
  Retriever: mon("[C] Pick: Search your discard pile for Pokemon Tool cards and Rocket's Secret Machine cards. You may show either 1 Pokemon Tool card or Rocket's Secret Machine card to your opponent and put it into your hand, or show a combination of 3 Pokemon Tool cards or Rocket's Secret Machine cards to your opponent and shuffle them into your deck."),
  Scout: { Stage: 'Trainer - Supporter', Text: 'Search your deck for up to 2 Technical Machine and/or Pokemon Tool cards, show them to your opponent, and then put them into your hand. Shuffle your deck afterward.' },
  Delivery: mon('[C] Fetch: Search your deck for a Technical Machine or Pokemon Tool card, show it to your opponent, and put it into your hand. Shuffle your deck afterward.'),
  Pulse: mon('[C] Pulse: 30 damage. If this Pokemon has a Technical Machine card attached to it, the Defending Pokemon is now Asleep and Burned.'),
  Kite: mon('Poke-Body: Bridge. You may attach any Technical Machine to this Pokemon. | [C] Tap: 50 damage.'),
  'Cube One': machine(), 'Dark Cube': machine('Attach this card to 1 of your [D] Pokemon in play.'),
  'Secret Chip': { Stage: "Trainer (Rocket's Secret Machine)", Text: 'Draw a card.' },
  Giver: mon("Pokemon Power: Gift. When you play this Pokemon from your hand, your opponent may search his or her deck for a Pokemon Tool card, show that card to you, and put it into his or her hand. Either way, you may do the same, and then each player who searched shuffles his or her deck. | [C] Tap: 50 damage."),
  'Fire Energy': { Stage: 'Energy' },
}

const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy', ...opts.on?.a ?? []], b: opts.on?.b ?? [] }, opts.hand ?? []), { rules } = g.room.game
  const name = (c: { print: number }) => g.data.prints[c.print].name
  const stock = (seat: number, names: string[], zone = rules.deck!) => g.room.game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(name)
  const raw = (zone: string, seat: number, n: string) => g.data.seats[seat].piles[zone].find(c => name(c) === n)
  const whose = (seat: number) => (seat ? g.b : g.a)
  const attach = (seat: number, n: string, host: string, hostSeat = seat) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const c = raw(HAND, seat, n)!
    const was = g.data.turn.seat; g.data.turn.seat = seat
    whose(seat).do({ do: 'attach', ids: [c.id], to: g.data.table.find(q => q.holder === hostSeat && !q.on && name(q) === host)!.id })
    g.data.turn.seat = was
  }
  const tryAttach = (seat: number, n: string, host: string, hostSeat = seat) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const c = raw(HAND, seat, n)!, was = g.data.turn.seat; g.data.turn.seat = seat
    const w = why(() => whose(seat).do({ do: 'attach', ids: [c.id], to: g.data.table.find(q => q.holder === hostSeat && !q.on && name(q) === host)!.id }), seat)
    g.data.turn.seat = was
    return w
  }
  const attack = (seat = 0, which = 0) => {
    const v = whose(seat)
    if (g.data.turn.seat !== seat) g.a.do({ do: 'turnto', by: 1 })
    v.do({ do: 'attack' })
    const q = g.q(v)
    if (q?.choices.some(c => c.port === 'attack')) { const c = q.choices.filter(c => c.port === 'attack')[which]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  }
  const pick = (want: string[], seat = 0) => {
    const v = whose(seat), q = g.q(v); assert.ok(q?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of want) { const c: { id: string } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen from ${q.cards.map(o => o.front.name)}`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const choose = (label: string, seat = 0) => {
    const v = whose(seat), q = g.q(v); assert.ok(q, `no question for ${label}`)
    const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const why = (f: () => void, seat = 0) => {
    const v = whose(seat); v.got = []
    const before = JSON.stringify(g.data); f()
    const w = g.notices(v)[0] ?? null
    if (w) assert.equal(JSON.stringify(g.data), before, 'nothing changes when refused')
    return w
  }
  const placeRaw = (seat: number, n: string, x: number, z: number) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const id = raw(HAND, seat, n)!.id
    whose(seat).do({ do: 'place', moves: [{ id, ...toTable(SEATS[seat], x, z) }], up: true })
  }
  const place = (seat: number, n: string, bench = 0) => placeRaw(seat, n, BENCH[0] + bench * 0.66, BENCH[1])
  const playTrainer = (seat: number, n: string) => placeRaw(seat, n, 1.32, -0.72)
  const hand = (seat = 0) => pile(HAND, seat)
  return { ...g, rules, stock, pile, raw, attach, tryAttach, attack, pick, choose, why, place, playTrainer, whose, hand }
}

test('the new wordings are read into the shared steps', () => {
  const read = (text: string, name = 'Off', hp?: string) => readPokemon({ name, text, hp })[0]
  const move = read("[-] Shift: Move a Pokemon Tool card attached to 1 of your opponent's Pokemon to another of your opponent's Pokemon (excluding Pokemon that already has a Pokemon Tool attached to it). (If an effect of this attack is prevented, this attack does nothing.)", 'Mover', '100')
  assert.equal(move.kind, 'attack'); if (move.kind === 'attack') assert.deepEqual(move.steps, [{ do: 'move energy', take: [{ n: 1, of: [{ is: 'tool' }] }], from: { side: 'opponent', pick: 1 }, to: { side: 'opponent', pick: 1, other: true, tooled: false } }])
  const attachLine = read("Attach this Pokemon Tool to 1 of your opponent's Pokemon-EX that doesn't already have a Pokemon Tool attached to it.", 'Hinder')
  assert.equal(attachLine.kind, 'only'); if (attachLine.kind === 'only') assert.deepEqual(attachLine.of, [{ is: 'pokemon', tag: 'EX', tooled: false, attachSide: 'opponent' }])
  const less = read("The attacks of the Pokemon this card is attached to do 20 less damage to all Defending Pokemon (before applying Weakness and Resistance). (Don't apply Weakness and Resistance for Benched Pokemon.)", 'Jammer')
  assert.equal(less.kind, 'always'); if (less.kind === 'always') assert.deepEqual(less.effect, { rule: 'deals less', on: { who: 'attached' }, n: 20, to: { side: 'opponent' } })
  const owner = read("When this card is removed from a Pokemon for any reason, put this card in its owner's discard pile.", 'Hinder')
  assert.deepEqual(owner, { kind: 'rule', rule: 'owner discard' })
  const trigger = read("Ability: Mark. Whenever you attach a Pokemon Tool card that has ''Charm Bit'' in its name from your hand to this Pokemon during your turn, you may leave your opponent's Active Pokemon Confused.", 'Gamma', '100')
  assert.equal(trigger.kind, 'ability'); if (trigger.kind === 'ability') {
    assert.equal(trigger.when, 'fed'); assert.deepEqual(trigger.fed, { by: 'you', of: [{ is: 'tool', titled: 'Charm Bit' }], laid: true })
    assert.deepEqual(trigger.steps, [{ do: 'may', steps: [{ do: 'condition', which: ['confused'], on: { side: 'opponent', at: 'active' } }] }])
  }
  const attached = read('[C] Lash: 50+ damage. If you attached a Pokemon Tool card from your hand to this Pokemon during this turn, this attack does 70 more damage.', 'Whip', '100')
  assert.equal(attached.kind, 'attack'); if (attached.kind === 'attack') assert.deepEqual(attached.steps, [{ do: 'if', test: { on: { who: 'this' }, attached: { is: 'tool' } }, steps: [{ do: 'more', n: 70 }] }])
  const combo = read("[C] Pitch: 20+ damage. You may discard a combination of up to 2 Pokemon Tool cards and Rocket's Secret Machine cards from your hand. If you do, this attack does 20 damage plus 30 more damage for each card you discarded.", 'Pitcher', '100')
  assert.equal(combo.kind, 'attack'); if (combo.kind === 'attack') assert.deepEqual(combo.steps, [{ do: 'may', steps: [{ do: 'discard', take: [{ n: 2, upTo: true, of: [{ is: 'tool' }, { is: 'card', trait: "Rocket's Secret Machine" }] }], from: { zone: 'hand', who: 'you' } }] }, { do: 'if', test: { did: true }, steps: [{ do: 'more', n: { each: 30, per: { count: 'discarded' } } }] }])
  const dual = read("[C] Pick: Search your discard pile for Pokemon Tool cards and Rocket's Secret Machine cards. You may show either 1 Pokemon Tool card or Rocket's Secret Machine card to your opponent and put it into your hand, or show a combination of 3 Pokemon Tool cards or Rocket's Secret Machine cards to your opponent and shuffle them into your deck.", 'Retriever', '100')
  assert.equal(dual.kind, 'attack'); if (dual.kind === 'attack') assert.deepEqual(dual.steps, [{ do: 'may', steps: [{ do: 'choose', n: 1, of: [[{ do: 'take', take: [{ n: 1, of: [{ is: 'tool' }, { is: 'card', trait: "Rocket's Secret Machine" }] }], from: { zone: 'discard', who: 'you' }, to: { zone: 'hand', who: 'you' } }], [{ do: 'shuffle in', from: { zone: 'discard', who: 'you' }, take: [{ n: 3, of: [{ is: 'tool' }, { is: 'card', trait: "Rocket's Secret Machine" }] }] }]], names: ['Into your hand', 'Into your deck'] }] }])
  const bridge = read('Poke-Body: Bridge. You may attach any Technical Machine to this Pokemon.', 'Kite', '100')
  assert.equal(bridge.kind, 'ability'); if (bridge.kind === 'ability') assert.deepEqual(bridge.always, { rule: 'takes machines', on: { who: 'this' } })
  const warp = read('[C] Warp: 30 damage. Flip a coin. If heads, choose a card from your discard pile and put it on top of your deck.', 'Kite', '100')
  assert.equal(warp.kind, 'attack'); if (warp.kind === 'attack') assert.deepEqual(warp.steps, [{ do: 'flip', coins: 1 }, { do: 'if', test: { coins: 'heads' }, steps: [{ do: 'take', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'discard', who: 'you' }, to: { zone: 'top', who: 'you' } }] }])
  const lock = read("Ability: Gate. As long as this Pokemon is in play, your opponent can't play Pokemon Tool cards. Remove any Pokemon Tool cards attached to your opponent's Pokemon and put them into their discard pile.", 'Warden', '100')
  assert.equal(lock.kind, 'ability'); if (lock.kind === 'ability') { assert.deepEqual(lock.always, { rule: 'cannot play', who: 'opponent', of: [{ is: 'tool' }] }); assert.deepEqual(lock.also, [{ rule: 'discards held', on: { side: 'opponent' }, of: [{ is: 'tool' }] }]) }
  const flood = read("Ability: Flood. As long as this Pokemon is in play, each player can't play any Technical Machine cards from their hand. Discard all Technical Machine cards in play (both yours and your opponent's).", 'Flood', '100')
  assert.equal(flood.kind, 'ability'); if (flood.kind === 'ability') assert.deepEqual(flood.also, [{ rule: 'discards held', on: { side: 'both' }, of: [{ is: 'card', trait: 'Technical Machine' }] }])
  const gift = read("Pokemon Power: Gift. When you play this Pokemon from your hand, your opponent may search his or her deck for a Pokemon Tool card, show that card to you, and put it into his or her hand. Either way, you may do the same, and then each player who searched shuffles his or her deck.", 'Giver', '100')
  assert.equal(gift.kind, 'ability'); if (gift.kind === 'ability') assert.equal(gift.when, 'played')
  const cunning = read("Poke-Power: Cunning. Once during your turn (before your attack), you may look at the top card of your opponent's deck. Then, you may shuffle their deck. This power can't be used if this Pokemon is affected by a Special Condition.", 'Off', '100')
  assert.equal(cunning.kind, 'ability'); if (cunning.kind === 'ability') assert.deepEqual(cunning.steps, [{ do: 'may', steps: [{ do: 'look', top: 1, of: 'opponent' }, { do: 'may', steps: [{ do: 'shuffle', who: 'opponent' }] }] }])
})

test('a Tool moves to an opponent Pokémon without one, and no Tool is lost without a place', t => {
  const g = match(t, ['Mover'], ['Foe', 'BenchOne', 'BenchTwo'], { on: { b: ['Gadget'] } })
  g.attack()
  const q = g.q()!; assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['BenchOne', 'BenchTwo'])
  g.pick(['BenchTwo'])
  assert.equal(g.data.table.find(c => c.on === g.card('BenchTwo', 1)!.id)?.print, g.data.table.find(c => g.data.prints[c.print].name === 'Gadget')?.print)
  assert.equal(g.data.table.filter(c => c.on === g.card('BenchTwo', 1)!.id && g.data.prints[c.print].name === 'Gadget').length, 1)
  assert.ok(!g.data.table.some(c => c.on === g.card('Foe', 1)!.id))

  const blocked = match(t, ['Mover'], ['Foe', 'BenchOne', 'BenchTwo'], { on: { b: ['Gadget'] } }); blocked.attach(1, 'Trinket', 'BenchOne')
  blocked.attack(); blocked.pick(['Gadget'])
  assert.ok(!blocked.q(), 'only BenchTwo is left')
  const onTwo = blocked.data.table.filter(c => c.on === blocked.card('BenchTwo', 1)!.id).map(c => blocked.data.prints[c.print].name)
  assert.deepEqual(onTwo, ['Gadget']); assert.deepEqual(blocked.data.table.filter(c => c.on === blocked.card('BenchOne', 1)!.id).map(c => blocked.data.prints[c.print].name), ['Trinket'])

  const nowhere = match(t, ['Mover'], ['Foe'], { on: { b: ['Gadget'] } }); nowhere.attack(); assert.ok(!nowhere.q())
  assert.deepEqual(nowhere.data.table.filter(c => c.on === nowhere.card('Foe', 1)!.id).map(c => nowhere.data.prints[c.print].name), ['Gadget'])
})

test('a Tool for an opposing Pokémon-EX stays where it was put, and changes its attacks', t => {
  for (const [host, seat, msg] of [['Foe', 1, /can't be attached/], ['MyEx', 0, /can't be attached/]] as const) {
    const g = match(t, ['Plain', 'MyEx'], ['Foe', 'FoeEx'])
    const w = g.tryAttach(0, 'Hinder', host, seat)
    assert.match(w ?? '', msg)
    assert.ok(g.raw(HAND, 0, 'Hinder'), 'the refused Tool stays in the hand')
  }
  const g = match(t, ['Plain'], ['FoeEx'], { on: { b: ['Fire Energy'] } })
  assert.equal(g.tryAttach(0, 'Hinder', 'FoeEx', 1), null)
  const toolCard = g.data.table.find(c => g.data.prints[c.print].name === 'Hinder')!
  assert.equal(toolCard.on, g.card('FoeEx', 1)!.id)
  assert.equal(g.pile(g.rules.discard!, 0).includes('Hinder'), false)
  assert.match(g.tryAttach(0, 'Gadget', 'FoeEx', 1) ?? '', /already/)
  g.attack(1)
  assert.equal(g.harm('Plain', 0), 0, 'the attack costs one more Energy now')

  const bare = match(t, ['Plain'], ['FoeEx'], { on: { b: ['Fire Energy'] } })
  bare.attack(1); assert.equal(bare.harm('Plain', 0), 30, 'without the Tool one Energy is enough')

  const removed = match(t, ['Plain'], ['FoeEx'], { on: { b: ['Fire Energy'] } }); removed.tryAttach(0, 'Hinder', 'FoeEx', 1)
  const id = removed.data.table.find(c => removed.data.prints[c.print].name === 'Hinder')!.id
  removed.a.do({ do: 'pile', ids: [id], zone: removed.rules.discard!, at: 'top' })
  assert.ok(removed.pile(removed.rules.discard!, 0).includes('Hinder'), 'it goes to the discard pile of its owner')
})

test('the Tool on an opposing Pokémon-EX makes its attacks weaker against the other side', t => {
  const g = match(t, ['Plain', 'Next'], ['Sweeper', 'FoeBench'], { on: { b: ['Fire Energy'] } })
  g.tryAttach(0, 'Jammer', 'Sweeper', 1)
  g.attack(1)
  assert.deepEqual([g.harm('Plain', 0), g.harm('Next', 0), g.harm('FoeBench', 1)], [10, 10, 0])
  const bare = match(t, ['Plain', 'Next'], ['Sweeper', 'FoeBench'], { on: { b: ['Fire Energy'] } })
  bare.attack(1)
  assert.deepEqual([bare.harm('Plain', 0), bare.harm('Next', 0), bare.harm('FoeBench', 1)], [30, 30, 0])
})

test('a Tool attached during the turn can add to the attack, and only the named Tool can trigger', t => {
  const no = match(t, ['Whip'], ['Plain']); no.attack(); assert.equal(no.harm('Plain'), 50)
  const yes = match(t, ['Whip'], ['Plain'])
  yes.attach(0, 'Gadget', 'Whip'); yes.attack(); assert.equal(yes.harm('Plain'), 120)
  const other = match(t, ['Whip', 'Next'], ['Plain'])
  other.attach(0, 'Gadget', 'Next'); other.attack(); assert.equal(other.harm('Plain'), 50, 'on another Pokemon it does not count')

  const mark = match(t, ['Gamma'], ['Plain'])
  mark.attach(0, 'Charm Bit', 'Gamma')
  assert.ok(mark.q(mark.a), 'the Ability asks');
  mark.answer(mark.a); assert.equal(mark.card('Plain', 1).turn ?? 0, 2, 'Confused')
  const markedNo = match(t, ['Gamma'], ['Plain'])
  markedNo.attach(0, 'Charm Bit', 'Gamma'); markedNo.answer(markedNo.a, 1); assert.equal(markedNo.card('Plain', 1).turn ?? 0, 0)
  const wrong = match(t, ['Gamma'], ['Plain'])
  wrong.attach(0, 'Other Bit', 'Gamma'); assert.ok(!wrong.q(wrong.a)); assert.equal(wrong.card('Plain', 1).turn ?? 0, 0)
})

test('Tools and Technical Machines are found in deck and hand, and both players may search on play', t => {
  const scout = match(t, ['Plain', 'Next'], ['Foe'])
  scout.stock(0, ['Cube One', 'Gadget', 'Other Bit'], scout.rules.deck!)
  scout.playTrainer(0, 'Scout')
  scout.pick(['Cube One', 'Gadget'])
  assert.ok(scout.hand().includes('Cube One') && scout.hand().includes('Gadget')); assert.ok(!scout.hand().includes('Other Bit'))
  assert.ok(scout.pile(scout.rules.discard!, 0).includes('Scout'))

  const fetch = match(t, ['Delivery'], ['Foe'])
  fetch.stock(0, ['Cube One', 'Secret Chip'], fetch.rules.deck!)
  fetch.attack()
  fetch.pick(['Cube One']); assert.ok(fetch.hand().includes('Cube One'))

  const taker = match(t, ['Taker'], ['Foe'])
  taker.stock(1, ['Cube One', 'Gadget', 'Secret Chip'], HAND)
  taker.attack()
  const log = taker.lines(taker.a).join('\n')
  assert.match(log, /shows their hand:.*(Cube One.*Gadget|Gadget.*Cube One)/)
  assert.match(log, /reveals and moves (Gadget, Cube One|Cube One, Gadget) from their hand to the top of their Deck/)
  assert.match(log, /shuffles their Deck/); assert.ok(taker.pile(HAND, 1).includes('Secret Chip'))
  assert.ok(!taker.pile(taker.rules.discard!, 1).some(n => n === 'Cube One' || n === 'Gadget'))
})

test('both players may search for a Tool when this Pokemon is played, and each shuffles only if they did', t => {
  const g = match(t, ['Plain'], ['Foe'])
  g.stock(0, ['Other Bit', 'Plain', 'Next'], g.rules.deck!); g.stock(1, ['Charm Bit', 'Plain', 'Next'], g.rules.deck!)
  g.place(0, 'Giver', 0)
  assert.ok(g.q(g.b), 'the opponent is asked first')
  g.answer(g.b, 0); g.pick(['Charm Bit'], 1)
  assert.ok(g.q(g.a), 'then you are asked')
  g.answer(g.a, 0); g.pick(['Other Bit'], 0)
  assert.ok(g.pile(HAND, 1).includes('Charm Bit')); assert.ok(g.pile(HAND, 0).includes('Other Bit'))
  assert.match(g.lines(g.b).join('\n'), /shuffle/i)

  const h = match(t, ['Plain'], ['Foe'])
  h.stock(0, ['Other Bit', 'Plain', 'Next'], h.rules.deck!); h.stock(1, ['Charm Bit', 'Plain', 'Next'], h.rules.deck!)
  h.place(0, 'Giver', 0); h.answer(h.b, 1); assert.ok(!h.q(h.b)); assert.ok(h.q(h.a))
  h.answer(h.a, 1); assert.ok(!h.pile(HAND, 1).includes('Charm Bit')); assert.ok(!h.pile(HAND, 0).includes('Other Bit'))
  assert.doesNotMatch(h.lines(h.a).join('\n'), /shuffles.*Deck/)
})

test('discarding from the hand and searching the discard pile count the right kinds', t => {
  const pitch = match(t, ['Pitcher'], ['Foe'])
  pitch.stock(0, ['Gadget', 'Secret Chip', 'Other Bit'], HAND)
  pitch.attack(); pitch.answer(pitch.a, 1); assert.equal(pitch.harm('Foe'), 20)
  const pitchTwo = match(t, ['Pitcher'], ['Foe'])
  pitchTwo.stock(0, ['Gadget', 'Secret Chip', 'Other Bit'], HAND)
  pitchTwo.attack(); pitchTwo.answer(pitchTwo.a, 0); pitchTwo.pick(['Gadget', 'Secret Chip'])
  assert.equal(pitchTwo.harm('Foe'), 80)
  assert.deepEqual(pitchTwo.pile(HAND, 0), ['Other Bit'])
  assert.ok(pitchTwo.pile(pitchTwo.rules.discard!, 0).includes('Gadget') && pitchTwo.pile(pitchTwo.rules.discard!, 0).includes('Secret Chip'))

  const retrieve = match(t, ['Retriever'], ['Foe'])
  retrieve.stock(0, ['Gadget', 'Secret Chip', 'Other Bit'], retrieve.rules.discard!)
  retrieve.attack(); retrieve.answer(retrieve.a, 0); retrieve.choose('Into your hand'); retrieve.pick(['Gadget'])
  assert.ok(retrieve.pile(HAND, 0).includes('Gadget')); assert.ok(retrieve.pile(retrieve.rules.discard!, 0).includes('Secret Chip'))

  const shuffle = match(t, ['Retriever'], ['Foe'])
  shuffle.stock(0, ['Gadget', 'Secret Chip', 'Other Bit'], shuffle.rules.discard!)
  shuffle.attack(); shuffle.answer(shuffle.a, 0); shuffle.choose('Into your deck')
  assert.deepEqual(shuffle.pile(shuffle.rules.discard!, 0).filter(n => ['Gadget', 'Secret Chip', 'Other Bit'].includes(n)), [])
  assert.deepEqual(shuffle.pile(shuffle.rules.deck!, 0).filter(n => ['Gadget', 'Secret Chip', 'Other Bit'].includes(n)).toSorted(), ['Gadget', 'Other Bit', 'Secret Chip'])
})

test('a Technical Machine attached to this Pokemon changes its attack, and Synchronicity lets one be put there', t => {
  const bare = match(t, ['Pulse'], ['Foe']); bare.attack(); assert.equal(bare.harm('Foe'), 30); assert.equal(bare.card('Foe', 1).turn ?? 0, 0)
  const withOne = match(t, ['Pulse'], ['Foe']); withOne.attach(0, 'Cube One', 'Pulse'); withOne.room.game.coin = () => false; withOne.attack()
  assert.equal(withOne.card('Foe', 1).turn, 3); assert.equal(withOne.card('Foe', 1).counters.red, 1); assert.match(withOne.lines(withOne.a).join('\n'), /is now Asleep[\s\S]*is now Burned/)

  const restricted = match(t, ['Plain'], ['Foe'])
  assert.match(restricted.tryAttach(0, 'Dark Cube', 'Plain') ?? '', /can't be attached/)
  const allowed = match(t, ['Kite'], ['Foe'])
  assert.equal(allowed.tryAttach(0, 'Dark Cube', 'Kite'), null)
  assert.ok(allowed.data.table.some(c => c.on === allowed.card('Kite')!.id && allowed.data.prints[c.print].name === 'Dark Cube'))
  const dark = match(t, ['DarkHost'], ['Foe']); assert.equal(dark.tryAttach(0, 'Dark Cube', 'DarkHost'), null)
})

test('cards that stop Tools or Technical Machines remove what is already attached and refuse new ones', t => {
  const gate = match(t, ['Plain', 'Warden'], ['Foe'], { on: { b: ['Gadget'] } })
  gate.place(0, 'Warden', 0)
  assert.ok(!gate.data.table.some(c => gate.data.prints[c.print].name === 'Gadget'))
  assert.ok(gate.pile(gate.rules.discard!, 1).includes('Gadget'))
  gate.stock(1, ['Trinket'], HAND)
  const g1 = gate.raw(HAND, 1, 'Trinket')!, was = gate.data.turn.seat; gate.data.turn.seat = 1
  const refused = gate.why(() => gate.b.do({ do: 'attach', ids: [g1.id], to: gate.card('Foe', 1)!.id }), 1)
  gate.data.turn.seat = was
  assert.ok(refused); assert.ok(gate.raw(HAND, 1, 'Trinket'))

  const flood = match(t, ['Plain'], ['Foe', 'BenchOne'], { on: { a: ['Cube One'], b: ['Cube One'] } })
  assert.ok(flood.data.table.some(c => flood.data.prints[c.print].name === 'Cube One'))
  flood.place(0, 'Flood', 1)
  assert.ok(!flood.data.table.some(c => flood.data.prints[c.print].name === 'Cube One'))
  assert.ok(flood.pile(flood.rules.discard!, 0).includes('Cube One') && flood.pile(flood.rules.discard!, 1).includes('Cube One'))
  flood.stock(0, ['Cube One'], HAND)
  const blocked = flood.why(() => flood.a.do({ do: 'attach', ids: [flood.raw(HAND, 0, 'Cube One')!.id], to: flood.card('Plain', 0)!.id }))
  assert.ok(blocked); assert.ok(flood.raw(HAND, 0, 'Cube One'))
})
