import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Giant: mon('[C] Smash: 90 damage.', { HP: '160' }), Dual: mon('[C] Alpha: 10 damage. | [C] Beta: 30 damage.'), 'Evolved Dual': mon('[C] Alpha: 10 damage. | [C] Beta: 30 damage.', { Stage: 'Stage 1 - Plain' }),
  Wavy: mon('[W][W] Wave: 60 damage.'), Burst: mon('[W] Blast: 30 damage. Discard 2 Energy attached to this Pokemon in order to use this attack.'), Quiet: mon(''),
  'Fire Energy': energy, 'Water Energy': energy,
  Echoer: mon("[C] Echo: Flip a coin. If heads, choose 1 of the Defending Pokemon's attacks. Echo copies that attack except for its Energy cost. (You must still do anything else required in order to use that attack.) (No matter what type the Defending Pokemon is, Echoer is still [c].) Echoer performs that attack."),
  Paidmon: mon("Poke-Power: Echo. Once during your turn, instead of Paidmon's normal attack, you may choose 1 of your opponent's Pokemon's attacks. Paidmon copies that attack including its Energy costs and anything else required in order to use that attack, such as discarding Energy cards. (No matter what type that Pokemon is, Paidmon's type is still Psychic.) This power can't be used if Paidmon is affected by a Special Condition. | [C] Tap: 10 damage."),
  Pilferer: mon("[C] Pilfer: Look at your opponent's hand and choose a Basic Pokemon or Evolution card you find there. Choose 1 of that Pokemon's attacks. Pilfer copies that attack except for its Energy Cost. (You must still do anything else required for that attack.) (No matter what type that Pokemon is, Pilferer's type is still [D].) Pilferer performs that attack."),
  Scribbler: mon("[C] Study: Discard a Basic Pokemon or Evolution card from your hand. Choose 1 of that card's attacks. Study copies this attack. This attack does nothing if Scribbler doesn't have the energy necessary to use that attack. (You must still do anything else required for that attack.) Scribbler performs that attack."),
  Recallmon: mon("[C] Recall: Choose an attack on 1 of your opponent's Pokemon in their discard pile. Recall copies that attack except for its Energy cost. (You must still do anything else required for that attack.) Recallmon performs that attack."),
  Scoutmon: mon("[C] Orders: Reveal the top 10 cards of your opponent's deck. You may choose an attack from a Pokemon you find there and use it as this attack. Shuffle the revealed cards into your opponent's deck."),
  Repeatmon: mon("[C] Repeat: 20 damage. Choose 1 of the Defending Pokemon's attacks. That Pokemon can use only that attack during your opponent's next turn."),
  Cyclemon: mon("[C] Hush: 10 damage. Choose 1 of the Defending Pokemon's attacks. During your opponent's next turn, that Pokemon can only use that attack."),
  Frightmon: mon('[C] Fright: If the Defending Pokemon is a Basic Pokemon, choose 1 of its attacks. That Pokemon can\'t use that attack during your opponent\'s next turn.'),
  V115: mon('[C] Encore: Choose 1 of the Defending Pokemon\'s attacks. That Pokemon can use only that attack during your opponent\'s next turn.'),
  Sagemon: mon('Ability: Dawn. This Pokemon can use the attacks of any of your Basic Pokemon in play. (You still need the necessary Energy to use each attack.) | [C] Tap: 10 damage.'),
  Bloommon: mon('Poke-Body: Kin. Bloommon can use the attacks of all Sprout, Leaf, Petal, Petal ex, or other Bloommon you have in play as its own. (You still need the necessary Energy to use each attack.) | [C] Tap: 10 damage.'),
  Sprout: mon('[W] Sip: 20 damage.'),
  Voidmon: mon("Poke-Body: Deep. Voidmon can use the attacks of all Pokemon in the Lost Zone (both yours and your opponent's). (You still need the necessary Energy to use each attack.) | [C] Tap: 10 damage."),
  Facemon: mon("Poke-Body: Mask. As long as Facemon is your Active Pokemon, its maximum HP is the same as your opponent's Active Pokemon. Facemon can use the attacks of that Pokemon as its own. (You still need the necessary Energy to use each attack.) If that Pokemon is no longer your opponent's Active Pokemon, choose 1 of your opponent's Active Pokemon for Facemon to copy. | [C] Tap: 10 damage.", { HP: '50' }),
  Sketchmon: mon('[C] Sketch: If the Defending Pokemon attacked last turn, and Sketchmon was in play during that attack, Sketchmon copies that attack except for its Energy costs and anything else required in order to use that attack.'),
  Triple: mon("[P] ESP: Flip 3 coins. If exactly 1 is heads, draw a card. If exactly 2 are heads, this attack does 20 damage. If all 3 are heads, choose 1 of the Defending Pokemon's attacks. Triple copies that attack except for its Energy costs. (No matter what type the Defending Pokemon is, Triple's type is still [W].)"),
  Meta: mon("[C] Metronome: Flip a coin. If heads, choose an attack on 1 of your opponent's Pokemon. Meta copies that attack except for its Energy cost. (You must still do anything else in order to use that attack.) (No matter what type the Defending Pokemon is, Meta's type is still [C].) Meta performs that attack. (Meta can make that attack even if it does not have the appropriate number or type of Energy attached to it necessary to make the attack.)"),
  Darkling: mon("[C] Dark Link: Flip a coin. If heads, choose an attack on 1 of your Pokemon in play that has Dark in its name (excluding this one). Darkling copies that attack except for its Energy cost. (You must still do anything else required for that attack.) (No matter what type that Pokemon is, Darkling's type is still [P][D].) Darkling performs that attack."),
  'Dark Twin': mon('[W] Spray: 30 damage.'),
  'Psychic Energy': energy,
  Looper: mon("[C] Again: Choose an attack on 1 of your opponent's Pokemon in their discard pile. Again copies that attack except for its Energy cost. (You must still do anything else required for that attack.) Looper performs that attack."),
}
const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, opts.on, opts.hand), { game } = g.room, { rules } = game
  if (!rules.zones.some(z => z.label === 'Lost Zone')) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: 'Lost', label: 'Lost Zone' })
  for (const s of Object.values(game.data.seats)) s.piles.Lost ??= []
  let flips = 0; game.coin = () => opts.coins?.[Math.min(flips++, opts.coins.length - 1)] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const q = (v = g.a) => g.q(v)
  const log = () => [...g.a.got, ...g.b.got].flatMap(m => (m.t === 'log' ? m.lines.map(l => l.text) : [])).join('\n')
  const answer = (v: typeof g.a, question: NonNullable<typeof g.q extends (...a: any[]) => infer R ? R : never>, port: string, value?: number, ids?: string[]) => v.do({ do: 'answer', step: question.step, port, ...(value === undefined ? {} : { value }), ...(ids ? { ids } : {}) })
  /** Answers questions in the order they come: `choose` picks a choice label or card name. */
  const settle = (choose?: (question: NonNullable<ReturnType<typeof q>>, v: typeof g.a) => { label?: string; card?: string | string[]; port?: string; value?: number } | void) => {
    for (let i = 0; i < 30 && (q(g.a) || q(g.b)); i++) {
      const v = q(g.a) ? g.a : g.b, question = q(v)!, want = choose?.(question, v)
      if (question.cards) {
        const ok = question.cards.filter(c => c.ok), chosen: string[] = []
        for (const name of want?.card ? (Array.isArray(want.card) ? want.card : [want.card]) : []) {
          const card = ok.find(c => c.front.name === name && !chosen.includes(c.id)); assert.ok(card, `${name} is not among ${ok.map(c => c.front.name)}`); chosen.push(card.id)
        }
        for (const c of ok) if (chosen.length < (question.least ?? 0) && !chosen.includes(c.id)) chosen.push(c.id)
        if (want?.port) { const c = question.choices.find(c => c.label === want.label || c.port === want.port)!; answer(v, question, c.port, c.value); continue }
        answer(v, question, 'pick', undefined, chosen); continue
      }
      const c = (want?.label ? question.choices.find(c => c.label.includes(want.label!)) : undefined) ?? (want?.port ? question.choices.find(c => c.port === want.port) : undefined) ?? (want?.value !== undefined ? question.choices.find(c => c.value === want.value) : undefined) ?? question.choices[0]
      assert.ok(c, `${JSON.stringify(want)} is not among ${question.choices.map(c => c.label)}`)
      answer(v, question, c.port, c.value)
    }
  }
  const use = (name: string) => { g.a.do({ do: 'ability', id: g.card(name).id }) }
  const attack = (v = g.a, name?: string) => { v.do({ do: 'attack' }); const question = q(v); if (question?.choices[0]?.port === 'attack') { const c = name ? question.choices.find(c => c.label.startsWith(name)) : question.choices.find(c => c.port === 'attack'); assert.ok(c, `attack ${name} is not offered`); answer(v, question, 'attack', c.value) } }
  return { ...g, add, pile, q, log, answer, settle, use, attack }
}

test('a copied attack ignores its Energy cost, but a coin can stop it', t => {
  const g = match(t, ['Echoer'], ['Wavy'], { on: { a: ['Fire Energy'] } }); g.attack(); g.settle(); assert.equal(g.harm('Wavy'), 60, 'no Water Energy is needed for the copied attack')
  const h = match(t, ['Echoer'], ['Wavy'], { on: { a: ['Fire Energy'] }, coins: [false] }); h.attack(); h.settle(); assert.equal(h.harm('Wavy'), 0, 'tails does not copy')
})

test('a copied attack still needs what else is required to use it', t => {
  const g = match(t, ['Echoer'], ['Burst'], { on: { a: ['Fire Energy'] } }); g.attack(); g.settle(); assert.equal(g.harm('Burst'), 0, 'not enough Energy to discard')
  const h = match(t, ['Echoer'], ['Burst'], { on: { a: ['Fire Energy', 'Fire Energy'] } }); h.attack(); h.settle(); assert.equal(h.harm('Burst'), 30); assert.equal(h.data.table.filter(c => c.on === h.card('Echoer').id).length, 0)
})

test('an Ability copies with its Energy cost paid, and with what else it needs', t => {
  const g = match(t, ['Paidmon'], ['Wavy'], { on: { a: ['Fire Energy'] } }); g.use('Paidmon'); g.settle(); assert.equal(g.harm('Wavy'), 0, 'the copied attack costs two Water Energy')
  const h = match(t, ['Paidmon'], ['Wavy'], { on: { a: ['Water Energy', 'Water Energy'] } }); h.use('Paidmon'); h.settle(); assert.equal(h.harm('Wavy'), 60); assert.ok(h.data.played?.attack, 'it is the attack of the turn')
  const i = match(t, ['Paidmon'], ['Burst'], { on: { a: ['Water Energy'] } }); i.use('Paidmon'); i.settle(); assert.equal(i.harm('Burst'), 0, 'one Energy cannot pay both the cost and the discard')
  const j = match(t, ['Paidmon'], ['Burst'], { on: { a: ['Water Energy', 'Water Energy', 'Water Energy'] } }); j.use('Paidmon'); j.settle(); assert.equal(j.harm('Burst'), 30)
})

test('an attack can be copied from the hand of the opponent without telling the log', t => {
  const g = match(t, ['Pilferer'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Quiet', 'Wavy'], 1, HAND)
  g.attack(); const ask = g.q()!; assert.deepEqual(ask.cards!.filter(c => c.ok).map(c => c.front.name), ['Wavy'], 'a Pokemon without attacks cannot be chosen')
  g.settle(q => q.cards ? { card: 'Wavy' } : undefined); assert.equal(g.harm('Plain'), 60); assert.ok(g.pile(HAND, 1).includes('Wavy'), 'the card stays in the hand')
  assert.ok(g.pile(HAND, 1).includes('Quiet'))
  assert.doesNotMatch(g.log(), /Wavy|Quiet/)
  const asked = g.b.got.filter(m => m.t === 'asked').map(m => JSON.stringify(m))
  assert.ok(!asked.some(s => s.includes('Wavy') || s.includes('Quiet')), 'the opponent is not shown the question')
  const h = match(t, ['Pilferer'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.add(['Dual'], 1, HAND)
  h.attack(); h.settle(q => q.cards ? { card: 'Dual' } : q.choices.some(c => c.label.includes('Beta')) ? { label: 'Beta' } : undefined); assert.equal(h.harm('Plain'), 30)
  assert.doesNotMatch(h.log(), /Dual|Beta/)
})

test('an attack can be copied from a card discarded from the hand, paid for if there is Energy', t => {
  const g = match(t, ['Scribbler'], ['Plain'], { on: { a: ['Water Energy', 'Water Energy'] }, hand: ['Wavy'] }); g.attack(); g.settle(q => q.cards ? { card: 'Wavy' } : undefined); assert.equal(g.harm('Plain'), 60); assert.ok(g.pile('Discard').includes('Wavy'), 'the card is discarded')
  const h = match(t, ['Scribbler'], ['Plain'], { on: { a: ['Water Energy'] }, hand: ['Wavy'] }); h.attack(); h.settle(q => q.cards ? { card: 'Wavy' } : undefined); assert.equal(h.harm('Plain'), 0, 'one Energy is not enough for the copied attack'); assert.ok(h.pile('Discard').includes('Wavy'))
  const i = match(t, ['Scribbler'], ['Plain'], { on: { a: ['Water Energy', 'Water Energy'] }, hand: ['Quiet'] }); i.attack(); i.settle(q => q.cards ? { card: 'Quiet' } : undefined); assert.equal(i.harm('Plain'), 0); assert.ok(i.pile('Discard').includes('Quiet'), 'a card with no attack is still discarded')
  const j = match(t, ['Scribbler'], ['Plain'], { on: { a: ['Water Energy'] }, hand: ['Dual'] }); j.attack(); j.settle(q => q.cards ? { card: 'Dual' } : q.choices.some(c => c.label.includes('Beta')) ? { label: 'Beta' } : undefined); assert.equal(j.harm('Plain'), 30); assert.ok(j.pile('Discard').includes('Dual'))
})

test('an attack can be copied from the discard pile of the opponent, and nothing happens without one', t => {
  const g = match(t, ['Recallmon'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Wavy'], 1, g.room.game.rules.discard!); g.attack(); g.settle(); assert.equal(g.harm('Plain'), 60)
  const h = match(t, ['Recallmon'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.attack(); h.settle(); assert.equal(h.harm('Plain'), 0)
})

test('the revealed top cards of the other deck may give an attack, and then are shuffled back', t => {
  const g = match(t, ['Scoutmon'], ['Plain'], { on: { a: ['Fire Energy'] } }); const deck = g.room.game.rules.deck!, n = g.data.seats[1].piles[deck].length
  g.add([...Array(9).fill('Fire Energy'), 'Wavy'], 1, deck); g.attack(); g.settle(); assert.equal(g.harm('Plain'), 60); assert.equal(g.data.seats[1].piles[deck].length + g.data.seats[1].piles[HAND].length, n + 10); assert.match(g.log(), /reveals [^\n]*Wavy/)
  const h = match(t, ['Scoutmon'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.add([...Array(10).fill('Fire Energy')], 1, h.room.game.rules.deck!); h.attack(); h.settle(q => q.choices.some(c => c.label === 'No') ? { label: 'Yes' } : undefined); assert.equal(h.harm('Plain'), 0)
})

test('an attack can forbid one attack, or allow only one, for the next turn', t => {
  for (const [card, want, damage] of [['Frightmon', 'Alpha', 30], ['Frightmon', 'Beta', 10]] as const) {
    const g = match(t, [card], ['Dual'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); g.attack(); g.settle(q => q.choices.some(c => c.label.includes(want)) ? { label: want } : undefined)
    assert.equal(g.data.turn.seat, 1)
    g.b.do({ do: 'attack' }); const qb = g.q(g.b)!, names = qb.choices.filter(c => c.port === 'attack').map(c => c.label)
    assert.deepEqual(names.map(s => s.split(' ')[0]), [want === 'Alpha' ? 'Beta' : 'Alpha']); const c = qb.choices.find(c => c.port === 'attack')!; g.b.do({ do: 'answer', step: qb.step, port: 'attack', value: c.value }); g.settle(); assert.equal(g.harm(card, 0), damage)
  }
  const h = match(t, ['Repeatmon'], ['Dual'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); h.attack(); h.settle(q => q.choices.some(c => c.label.includes('Beta')) ? { label: 'Beta' } : undefined); assert.equal(h.data.turn.seat, 1)
  h.b.do({ do: 'attack' }); const qb = h.q(h.b)!, names = qb.choices.filter(c => c.port === 'attack').map(c => c.label); assert.deepEqual(names.map(s => s.split(' ')[0]), ['Beta']); const c = qb.choices.find(c => c.port === 'attack')!; h.b.do({ do: 'answer', step: qb.step, port: 'attack', value: c.value }); h.settle(); assert.equal(h.harm('Repeatmon', 0), 30)
  const e = match(t, ['Cyclemon'], ['Dual'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); e.attack(); e.settle(q => q.choices.some(c => c.label.includes('Alpha')) ? { label: 'Alpha' } : undefined); assert.equal(e.data.turn.seat, 1); e.b.do({ do: 'attack' }); assert.deepEqual(e.q(e.b)!.choices.filter(c => c.port === 'attack').map(c => c.label.split(' ')[0]), ['Alpha'])
  const s = match(t, ['V115'], ['Dual'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); s.attack(); s.settle(q => q.choices.some(c => c.label.includes('Beta')) ? { label: 'Beta' } : undefined); assert.equal(s.data.turn.seat, 1); s.b.do({ do: 'attack' }); assert.deepEqual(s.q(s.b)!.choices.filter(c => c.port === 'attack').map(c => c.label.split(' ')[0]), ['Beta'])
  const o = match(t, ['Frightmon'], ['Evolved Dual'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); o.attack(); o.settle(); assert.ok(!o.q(), 'a non-Basic Defending Pokemon is not forbidden'); o.b.do({ do: 'attack' }); assert.deepEqual(o.q(o.b)!.choices.filter(c => c.port === 'attack').map(c => c.label.split(' ')[0]).sort(), ['Alpha', 'Beta'])
})

test('an Ability borrows attacks from Basic Pokemon in play, named relatives, the Lost Zone, and the Defending Pokemon', t => {
  const a = match(t, ['Sagemon', 'Wavy'], ['Plain'], { on: { a: ['Water Energy', 'Water Energy'] } }); a.attack(a.a, 'Wave'); a.settle(); assert.equal(a.harm('Plain'), 60)
  const b = match(t, ['Bloommon', 'Sprout'], ['Plain'], { on: { a: ['Water Energy'] } }); b.attack(b.a, 'Sip'); b.settle(); assert.equal(b.harm('Plain'), 20)
  const c = match(t, ['Voidmon'], ['Plain'], { on: { a: ['Water Energy', 'Water Energy'] } }); c.add(['Wavy'], 1, 'Lost'); c.attack(c.a, 'Wave'); c.settle(); assert.equal(c.harm('Plain'), 60)
  const e = match(t, ['Voidmon'], ['Plain'], { on: { a: ['Water Energy', 'Water Energy'] } }); e.add(['Wavy'], 0, 'Lost'); e.attack(e.a, 'Wave'); e.settle(); assert.equal(e.harm('Plain'), 60)
  const d = match(t, ['Facemon'], ['Wavy'], { on: { a: ['Water Energy', 'Water Energy'] } }); d.attack(d.a, 'Wave'); d.settle(); assert.equal(d.harm('Wavy'), 60)
})

test('an Ability copies the printed HP of the opposing Active Pokemon and its attacks', t => {
  const g = match(t, ['Facemon'], ['Giant'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } })
  g.a.do({ do: 'turnto', by: 1 }); g.settle(); g.b.do({ do: 'attack' }); const qb = g.q(g.b)!; if (qb?.choices[0]?.port === 'attack') g.b.do({ do: 'answer', step: qb.step, port: 'attack', value: qb.choices.find(c => c.port === 'attack')!.value }); g.settle(); assert.ok(g.card('Facemon'), '90 damage does not beat 160 HP copied from the Active Pokemon')
  assert.equal(g.harm('Facemon', 0), 90)
})

test('the last attack can be copied only by the same Defending Pokemon and only if this Pokemon was already in play', t => {
  // Bob's Wavy attacks Ann's Sketchmon first, and it stays in play.
  const g = match(t, ['Sketchmon'], ['Wavy'], { on: { a: ['Fire Energy'], b: ['Water Energy', 'Water Energy'] } })
  g.a.do({ do: 'turnto', by: 1 }); g.settle(); g.b.do({ do: 'attack' }); g.settle(); assert.equal(g.harm('Sketchmon', 0), 60)
  assert.equal(g.data.turn.seat, 0); g.attack(); g.settle(); assert.equal(g.harm('Wavy'), 60, 'the same Defending Pokemon attacked last turn')
  // A Sketchmon that came into play this turn was not there during that attack.
  const h = match(t, ['Sketchmon'], ['Wavy'], { on: { a: ['Fire Energy'], b: ['Water Energy', 'Water Energy'] } })
  h.a.do({ do: 'turnto', by: 1 }); h.settle(); h.b.do({ do: 'attack' }); h.settle(); h.card('Sketchmon').since = h.data.turn.n
  h.attack(); h.settle(); assert.equal(h.harm('Wavy'), 0, 'it was not in play during that attack')
  const i = match(t, ['Sketchmon'], ['Wavy'], { on: { a: ['Fire Energy'] } }); i.attack(); i.settle(); assert.equal(i.harm('Wavy'), 0, 'there was no attack last turn')
  // It ignores the Energy cost and anything else required to use the copied attack.
  const j = match(t, ['Sketchmon'], ['Burst'], { on: { a: ['Fire Energy'], b: ['Water Energy', 'Water Energy'] } })
  j.a.do({ do: 'turnto', by: 1 }); j.settle(); j.attack(j.b); j.settle(); assert.equal(j.harm('Sketchmon', 0), 30)
  assert.equal(j.data.table.filter(c => c.on === j.card('Burst', 1).id).length, 0, 'Burst discarded its Energy to attack')
  j.attack(); j.settle(); assert.equal(j.harm('Burst', 1), 30, 'Sketch copies Blast without discarding anything')
})

test('three coins can draw, damage or copy the Defending attack', t => {
  for (const [coins, harm, label] of [[[true, false, false], 0, 'draws'], [[true, true, false], 20, 'damages'], [[true, true, true], 60, 'copies']] as const) {
    const g = match(t, ['Triple'], ['Wavy'], { on: { a: ['Psychic Energy'] }, coins: [...coins] })
    const deck = g.room.game.rules.deck!, before = g.data.seats[0].piles[HAND].length; g.add(['Fire Energy'], 0, deck)
    g.attack(); g.settle(); assert.equal(g.harm('Wavy', 1), harm, label)
    if (label === 'draws') assert.equal(g.data.seats[0].piles[HAND].length, before + 1)
  }
})

test('a copied attack can be chosen from any opposing Pokemon, and ignores its Energy cost', t => {
  const g = match(t, ['Meta'], ['Plain', 'Wavy'], { on: { a: ['Fire Energy'] } }); g.attack(); g.settle(q => q.choices.some(c => c.label.includes('Wave')) ? { label: 'Wave' } : undefined); assert.equal(g.harm('Plain'), 60)
  const h = match(t, ['Meta'], ['Plain', 'Wavy'], { on: { a: ['Fire Energy'] }, coins: [false] }); h.attack(); h.settle(); assert.equal(h.harm('Plain'), 0)
})

test('a copied attack can come only from another Pokemon with Dark in its name, but multiple types stay', t => {
  const g = match(t, ['Darkling', 'Dark Twin'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.attack(); g.settle(); assert.equal(g.harm('Plain'), 30)
  const h = match(t, ['Darkling', 'Plain'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.attack(); h.settle(); assert.equal(h.harm('Plain'), 0, 'no other Pokemon with Dark in its name')
})

test('two attacks that copy each other stop', t => {
  const g = match(t, ['Looper'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.add(['Looper'], 1, g.room.game.rules.discard!); g.attack(); g.settle(); assert.match(g.log(), /only leads to itself/)
})
