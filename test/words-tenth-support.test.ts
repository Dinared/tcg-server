import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { playable } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const SMALL = ' | You may play only 1 Supporter card during your turn.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), 'Fire Energy': { Stage: 'Energy' },
  EffectOn: mon('[C] Effect: If you have a Supporter card in play, use the effect on that card as the effect of this attack.'),
  EffectOf: mon('[C] Effect: If you have a Supporter card in play, use the effect of that card as the effect of this attack.'),
  Cheer: supporter('Draw 2 cards.' + SMALL),
  Big: supporter('Draw 3 cards.' + SMALL),
  Behind: supporter('You can play this card only if you have more Prize cards left than your opponent. Draw 2 cards.' + SMALL),
  Pay: supporter("Discard a card from your hand. If you can't discard a card from your hand, you can't play this card. Draw 2 cards." + SMALL),
  PayTwo: supporter("Discard 2 cards from your hand. If you can't discard 2 cards from your hand, you can't play this card. Draw a card." + SMALL),
  Fling: supporter('Discard a card from your hand.' + SMALL),
  Prying: mon('[C] Prying: Your opponent reveals his or her hand. You may choose a Supporter card you find there. If you do, your opponent plays that Supporter card. However, you make all decisions for that card. (That Supporter card is discarded.)'),
  Swapper: mon('[C][C][C] Swap Out: 60 damage. Put this Pokemon and all cards attached to it into your hand. If you do, you may play Pocket Doll from your hand as your new Active Pokemon.'),
  'Pocket Doll': {
    Stage: 'Trainer - Item', HP: '30', Type: 'Colorless',
    Text: "Play this card as if it were a 30-HP [C] Basic Pokemon. At any time during your turn (before your attack), if this Pokemon is your Active Pokemon, you may discard all cards from it and put it on the bottom of your deck. This card can't retreat. If this card is Knocked Out, your opponent can't take any Prize cards for it. | You may play any number of Item cards during your turn.",
  },
}

const start = (
  t: TestContext,
  anns: string[],
  bobs: string[],
  o: { handA?: string[]; handB?: string[]; deckA?: string[]; deckB?: string[]; discardA?: string[]; discardB?: string[]; prizesA?: string[]; prizesB?: string[]; onA?: string[]; onB?: string[] } = {},
) => {
  const g = duel(t, CARDS, anns, bobs, { a: o.onA ?? ['Fire Energy'], b: o.onB ?? [] }, o.handA ?? []), { room } = g, { game } = room, { rules } = game
  const zone = (label: string) => (label === 'hand' ? HAND : game.rules.zones.find(z => z.label === label)!.key)
  const add = (seat: number, names: string[] | undefined, label: string) => {
    if (!names?.length) return
    game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone(label), 'x')
  }
  add(0, o.deckA, 'Deck'); add(1, o.deckB, 'Deck'); add(0, o.discardA, 'Discard'); add(1, o.discardB, 'Discard')
  add(0, o.prizesA, 'Prizes'); add(1, o.prizesB, 'Prizes'); add(1, o.handB, 'hand')
  const v = (seat = 0) => (seat ? g.b : g.a)
  const q = (seat = 0) => g.q(v(seat))
  const pile = (seat: number, label: string) => g.data.seats[seat].piles[zone(label)].map(c => g.data.prints[c.print].name)
  const hand = (seat = 0) => pile(seat, 'hand').toSorted(), discard = (seat = 0) => pile(seat, 'Discard').toSorted(), deck = (seat = 0) => pile(seat, 'Deck')
  const pick = (seat: number, ...names: string[]) => {
    const qq = q(seat); assert.ok(qq?.cards, 'no card question')
    const ids = names.map(n => { const c = qq.cards!.find(c => c.ok && c.front.name === n); assert.ok(c, `${n} cannot be picked`); return c.id })
    v(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const say = (seat: number, port: string, value?: number) => {
    const qq = q(seat); assert.ok(qq, 'no question')
    const c = qq.choices.find(c => c.port === port && (value === undefined || c.value === value)); assert.ok(c, `${port} is not among ${qq.choices.map(c => c.port)}`)
    v(seat).do({ do: 'answer', step: qq.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  }
  const attack = (name: string, seat = 0) => {
    const vv = v(seat); vv.do({ do: 'allow' }); vv.do({ do: 'attack' })
    const qq = q(seat); assert.ok(qq, 'no attack question')
    const c = qq.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `${name} is not offered among ${qq.choices.map(c => c.label)}`)
    vv.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value })
  }
  const play = (name: string, seat = 0) => g.put(v(seat), name, 1.32, -0.72, true)
  const bench = (name: string, seat = 0, i = 1) => g.put(v(seat), name, BENCH[0] + (i - 1) * 0.66, BENCH[1], true)
  const lines = (seat = 0) => g.lines(v(seat)).join('\n')
  const turn = (seat: number) => { if (g.data.turn.seat === seat) return; v(g.data.turn.seat ?? 0).do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, seat) }
  return { ...g, game, rules, v, q, pile, hand, discard, deck, pick, say, attack, play, bench, lines, turn, zone }
}

test('the invented cards for using a Supporter are read whole', () => {
  for (const name of ['Cheer', 'Big', 'Behind', 'Pay', 'PayTwo', 'Fling']) {
    const lines = readPokemon({ name, text: CARDS[name].Text }); assert.ok(lines.every(l => l.kind !== 'manual'), name); assert.ok(playable(lines), name)
  }
  for (const name of ['EffectOn', 'EffectOf', 'Prying', 'Swapper']) {
    const lines = readPokemon({ name, text: CARDS[name].Text, hp: '100' }); assert.ok(lines.every(l => l.kind !== 'manual'), `${name}: ${JSON.stringify(lines)}`)
  }
  assert.ok(readPokemon({ name: 'Pocket Doll', text: CARDS['Pocket Doll'].Text, hp: '30' }).every(l => l.kind !== 'manual'))
  const line = readPokemon({ name: 'EffectOn', text: CARDS.EffectOn.Text, hp: '100' })[0]
  assert.equal(line.kind, 'attack'); if (line.kind === 'attack') assert.deepEqual(line.steps, [{ do: 'if', test: { inPlayCards: 1, of: [{ is: 'supporter' }], who: 'you' }, steps: [{ do: 'use supporter', from: 'played' }] }])
})

test('Effect uses the effect of a Supporter played this turn, and does nothing without one', t => {
  const none = start(t, ['EffectOn'], ['Plain'], { handA: ['Cheer'], deckA: ['Plain', 'Plain', 'Plain'] })
  none.attack('Effect')
  assert.ok(!none.q(0)); assert.deepEqual(none.hand(0), ['Cheer']); assert.equal(none.deck(0).length, 3)

  for (const card of ['EffectOn', 'EffectOf']) {
    const g = start(t, [card], ['Plain'], { handA: ['Cheer'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'] })
    g.play('Cheer'); assert.equal(g.deck(0).length, 2); assert.equal(g.hand(0).length, 2)
    g.attack('Effect'); assert.ok(!g.q(0)); assert.equal(g.deck(0).length, 0); assert.equal(g.hand(0).length, 4)
  }
})

test('a Supporter in play ends with the turn', t => {
  const g = start(t, ['EffectOn'], ['Plain'], { handA: ['Cheer'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'] })
  g.play('Cheer'); assert.equal(g.deck(0).length, 2)
  g.turn(1); g.turn(0)
  const deck = g.deck(0).length, hand = g.hand(0).length
  g.attack('Effect'); assert.equal(g.deck(0).length, deck); assert.equal(g.hand(0).length, hand)
})

test('Effect must meet the requirements of the Supporter and pay what it costs', t => {
  // More Prize cards left than the opponent when played, but not when the attack is used.
  const req = start(t, ['EffectOn'], ['Plain'], { handA: ['Behind'], prizesA: ['Plain'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'] })
  req.play('Behind'); assert.equal(req.deck(0).length, 4 - 2)
  req.a.do({ do: 'transfer', from: 'Prizes', to: 'Discard', pick: 'top', at: 'top', up: true, n: 1 })
  req.attack('Effect'); assert.equal(req.deck(0).length, 2); assert.match(req.lines(), /does nothing now/)

  const ok = start(t, ['EffectOn'], ['Plain'], { handA: ['Behind'], prizesA: ['Plain', 'Plain'], prizesB: ['Plain'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'] })
  ok.play('Behind'); ok.attack('Effect'); assert.equal(ok.deck(0).length, 0)

  // Its price is paid again each time its effect is used.
  const pay = start(t, ['EffectOn'], ['Plain'], { handA: ['Pay', 'Zed', 'Next'], deckA: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  pay.play('Pay'); pay.pick(0, 'Next'); assert.deepEqual(pay.discard(0).toSorted(), ['Next', 'Pay'])
  assert.equal(pay.deck(0).length, 3)
  pay.attack('Effect'); pay.pick(0, 'Zed'); assert.deepEqual(pay.discard(0).toSorted(), ['Next', 'Pay', 'Zed'])
  assert.equal(pay.deck(0).length, 1); assert.equal(pay.hand(0).length, 4)

  const cannot = start(t, ['EffectOn'], ['Plain'], { handA: ['PayTwo', 'Zed', 'Next'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'] })
  cannot.play('PayTwo'); assert.deepEqual(cannot.discard(0).toSorted(), ['Next', 'PayTwo', 'Zed'])
  assert.equal(cannot.hand(0).length, 1); assert.equal(cannot.deck(0).length, 3)
  cannot.attack('Effect'); assert.ok(!cannot.q(0)); assert.equal(cannot.deck(0).length, 3); assert.equal(cannot.hand(0).length, 1)
})

test('a Supporter recovered to the hand is still in play for Effect', t => {
  const g = start(t, ['EffectOn'], ['Plain'], { handA: ['Cheer'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'] })
  g.play('Cheer'); assert.deepEqual(g.discard(0), ['Cheer'])
  g.a.do({ do: 'transfer', from: 'Discard', to: HAND, pick: 'top', at: 'top', up: true, n: 1 })
  assert.equal(g.hand(0).filter(n => n === 'Cheer').length, 1); assert.deepEqual(g.discard(0), [])
  g.attack('Effect'); assert.equal(g.deck(0).length, 0); assert.equal(g.hand(0).filter(n => n === 'Cheer').length, 1); assert.equal(g.hand(0).length, 5)
})

test('the opponent reveals their hand, may have a Supporter played, and the attacker decides everything', t => {
  // Declining leaves the card in the hand.
  const no = start(t, ['Prying'], ['Plain'], { handA: ['Zed'], handB: ['Cheer'], deckB: ['Plain', 'Plain', 'Plain', 'Plain'], deckA: ['Plain', 'Plain', 'Plain'] })
  no.attack('Prying')
  assert.ok(no.q(0)?.choices.some(c => c.port === 'no')); assert.ok(!no.q(1))
  no.say(0, 'no')
  assert.ok(!no.q(0)); assert.ok(!no.q(1))
  assert.deepEqual(no.hand(1), ['Cheer', 'Plain']); assert.deepEqual(no.discard(1), []); assert.equal(no.deck(1).length, 3); assert.equal(no.deck(0).length, 3)
  const log = no.lines(1); assert.match(log, /Cheer/); assert.doesNotMatch(log, /Zed/)

  // Accepting plays the card and discards it; the owner's effect runs for the owner, not the attacker.
  const yes = start(t, ['Prying'], ['Plain'], { handB: ['Cheer'], deckB: ['Plain', 'Plain', 'Plain', 'Plain'], deckA: ['Plain', 'Plain', 'Plain'] })
  yes.attack('Prying'); yes.say(0, 'yes')
  assert.ok(!yes.q(0)); assert.ok(!yes.q(1))
  assert.deepEqual(yes.hand(1), ['Plain', 'Plain', 'Plain']); assert.deepEqual(yes.discard(1), ['Cheer']); assert.equal(yes.deck(1).length, 1)
  assert.equal(yes.deck(0).length, 3)
  assert.doesNotMatch(yes.lines(1), /does nothing/)

  // One Supporter among several is chosen by the attacker; the opponent is never asked.
  const many = start(t, ['Prying'], ['Plain'], { handB: ['Cheer', 'Big'], deckB: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  many.attack('Prying'); many.say(0, 'yes')
  assert.ok(many.q(0)?.cards && many.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted().join() === 'Big,Cheer'); assert.ok(!many.q(1))
  many.pick(0, 'Big')
  assert.ok(!many.q(0)); assert.ok(!many.q(1))
  assert.equal(many.hand(1).length, 5); assert.deepEqual(many.discard(1), ['Big']); assert.equal(many.deck(1).length, 1)

  // No Supporter there: nobody is asked, and nothing is discarded.
  const empty = start(t, ['Prying'], ['Plain'], { handB: ['Plain', 'Next'], deckB: ['Plain'], deckA: ['Plain'] })
  empty.attack('Prying')
  assert.ok(!empty.q(0)); assert.ok(!empty.q(1))
  assert.deepEqual(empty.hand(1), ['Next', 'Plain', 'Plain']); assert.deepEqual(empty.discard(1), []); assert.equal(empty.deck(1).length, 0)
  const emptyLog = empty.lines(1); assert.match(emptyLog, /Plain/); assert.match(emptyLog, /Next/)
})

test('all choices of a Supporter the opponent plays belong to the attacker, and its card goes to the owner discard', t => {
  const g = start(t, ['Prying'], ['Plain'], { handB: ['Fling', 'Big', 'Plain'], deckB: [], deckA: ['Plain', 'Plain'] })
  g.attack('Prying'); g.say(0, 'yes')
  // The attacker chooses the Supporter, then which card of the opponent's hand its effect discards.
  assert.ok(g.q(0)?.cards); assert.ok(!g.q(1))
  assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Big', 'Fling'])
  g.pick(0, 'Fling')
  assert.ok(g.q(0)?.cards, 'attacker chooses the card to discard'); assert.ok(!g.q(1))
  assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Big', 'Plain'])
  g.pick(0, 'Plain')
  assert.ok(!g.q(0)); assert.ok(!g.q(1))
  assert.deepEqual(g.hand(1), ['Big']); assert.deepEqual(g.discard(1).toSorted(), ['Fling', 'Plain']); assert.equal(g.deck(1).length, 0)
  assert.equal(g.deck(0).length, 2); assert.deepEqual(g.hand(0), [])
})

test('the Supporter the opponent plays checks its requirements on their side', t => {
  const fail = start(t, ['Prying'], ['Plain'], { handB: ['Behind'], prizesA: ['Plain', 'Plain', 'Plain'], prizesB: ['Plain'], deckB: ['Plain', 'Plain'], deckA: ['Plain'] })
  fail.attack('Prying'); fail.say(0, 'yes')
  assert.ok(!fail.q(0)); assert.ok(!fail.q(1))
  assert.deepEqual(fail.discard(1), ['Behind']); assert.equal(fail.deck(1).length, 1); assert.equal(fail.hand(1).length, 1); assert.match(fail.lines(1), /does nothing now/)

  const pass = start(t, ['Prying'], ['Plain'], { handB: ['Behind'], prizesA: ['Plain'], prizesB: ['Plain', 'Plain', 'Plain'], deckB: ['Plain', 'Plain', 'Plain'], deckA: ['Plain'] })
  pass.attack('Prying'); pass.say(0, 'yes')
  assert.equal(pass.deck(1).length, 0); assert.deepEqual(pass.discard(1), ['Behind']); assert.equal(pass.hand(1).length, 3)
})

test('using a Supporter of the opponent is not the attacker playing one', t => {
  // The attacker has already played a Supporter this turn, and the attack still works.
  const before = start(t, ['Prying'], ['Plain'], { handA: ['Cheer'], handB: ['Cheer'], deckA: ['Plain', 'Plain', 'Plain', 'Plain'], deckB: ['Plain', 'Plain', 'Plain'] })
  before.play('Cheer'); assert.equal(before.deck(0).length, 2)
  before.attack('Prying'); before.say(0, 'yes')
  assert.equal(before.deck(1).length, 0); assert.deepEqual(before.discard(1), ['Cheer'])
  assert.ok(before.discard(0).includes('Cheer'))

  // The opponent's Supporter played there does not keep them from playing one on their own turn.
  const after = start(t, ['Prying'], ['Plain'], { handA: ['Cheer'], handB: ['Big', 'Cheer'], deckA: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'], deckB: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'] })
  after.attack('Prying'); after.say(0, 'yes'); after.pick(0, 'Cheer')
  assert.equal(after.deck(1).length, 3)
  after.play('Big', 1); assert.equal(after.deck(1).length, 0); assert.deepEqual(after.discard(1).toSorted(), ['Big', 'Cheer'])
  assert.equal(after.deck(0).length, 5, 'the attacker drew nothing')
})

test('returning this Pokemon with all attached cards may put the named card into the empty Active spot', t => {
  const g = start(t, ['Swapper'], ['Plain'], { handA: ['Pocket Doll', 'Zed'], onA: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  g.attack('Swap Out')
  assert.equal(g.harm('Plain'), 60)
  assert.ok(g.q(0)?.choices.some(c => c.port === 'yes')); assert.ok(!g.q(1))
  g.say(0, 'yes')
  assert.ok(!g.q(0)); assert.ok(!g.q(1))
  assert.equal(g.slot('Pocket Doll'), 'active'); assert.equal(g.card('Swapper'), undefined)
  assert.ok(!g.hand(0).includes('Pocket Doll')); assert.ok(g.hand(0).includes('Swapper'))
  assert.deepEqual(g.hand(0).filter(n => n === 'Fire Energy'), ['Fire Energy', 'Fire Energy', 'Fire Energy'])
  assert.deepEqual(g.hand(0).filter(n => n === 'Zed'), ['Zed']); assert.deepEqual(g.discard(0), [])
  assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'Pocket Doll' && c.up && c.holder === 0))
})

test('the named card may be declined or missing, and is chosen among copies in the hand', t => {
  for (const hand of [['Pocket Doll', 'Zed'], ['Zed']]) {
    const g = start(t, ['Swapper'], ['Plain'], { handA: hand, onA: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
    g.attack('Swap Out')
    if (hand.includes('Pocket Doll')) { assert.ok(g.q(0)?.choices.some(c => c.port === 'no')); g.say(0, 'no') } else assert.ok(!g.q(0))
    assert.ok(!g.q(0)); assert.ok(!g.q(1))
    assert.equal(g.card('Pocket Doll'), undefined); assert.ok(g.hand(0).includes('Swapper'))
    assert.ok(g.hand(0).includes('Pocket Doll') === hand.includes('Pocket Doll'))
    assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on).length, 0)
  }

  const two = start(t, ['Swapper'], ['Plain'], { handA: ['Pocket Doll', 'Pocket Doll'], onA: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  two.attack('Swap Out'); two.say(0, 'yes')
  assert.ok(two.q(0)?.cards); assert.equal(two.q(0)!.cards!.filter(c => c.ok).length, 2)
  const chosen = two.q(0)!.cards!.filter(c => c.ok)[0]; two.a.do({ do: 'answer', step: two.q(0)!.step, port: 'pick', ids: [chosen.id] })
  assert.ok(!two.q(0)); assert.equal(two.slot('Pocket Doll'), 'active'); assert.deepEqual(two.hand(0).filter(n => n === 'Pocket Doll'), ['Pocket Doll'])
})

test('the named card that becomes Active follows its own rules', t => {
  const g = start(t, ['Swapper'], ['Plain'], { handA: ['Pocket Doll'], onA: ['Fire Energy', 'Fire Energy', 'Fire Energy'], deckA: ['Plain', 'Plain'] })
  g.attack('Swap Out'); g.say(0, 'yes')
  g.turn(1); g.turn(0)
  const id = g.card('Pocket Doll')!.id
  g.a.do({ do: 'ability', id })
  const q = g.q(0); assert.ok(q, 'its own ability is offered')
  const use = q.choices.find(c => c.port === 'power'); assert.ok(use)
  g.a.do({ do: 'answer', step: q.step, port: use.port, value: use.value })
  assert.equal(g.card('Pocket Doll'), undefined); assert.equal(g.deck(0).length, 2, 'one Plain was drawn in the new turn'); assert.equal(g.deck(0)[0], 'Pocket Doll', 'the bottom of a deck is the start of its list')
})

test('with one Benched Pokemon the named card still may be the new Active, and declining promotes that one', t => {
  const yes = start(t, ['Swapper', 'Next'], ['Plain'], { handA: ['Pocket Doll'], onA: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  yes.attack('Swap Out'); yes.say(0, 'yes')
  assert.ok(yes.card('Pocket Doll'), 'the doll is not in play'); assert.equal(yes.slot('Pocket Doll'), 'active'); assert.equal(yes.slot('Next'), 'bench')
  assert.ok(!yes.lines(0).includes('the Active place is not empty')); assert.ok(!yes.hand(0).includes('Pocket Doll'))

  const no = start(t, ['Swapper', 'Next'], ['Plain'], { handA: ['Pocket Doll'], onA: ['Fire Energy', 'Fire Energy', 'Fire Energy'] })
  no.attack('Swap Out'); no.say(0, 'no')
  assert.ok(no.card('Next')); assert.equal(no.slot('Next'), 'active'); assert.ok(!no.q(0))
})
