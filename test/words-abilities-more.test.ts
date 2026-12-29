import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (name: string, text: string, label = 'Ability', more: Record<string, string> = {}) => mon(`${label}: ${name}. ${text} | [C] Tap: 50 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' },
  Tiny: mon(undefined, { HP: '50' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  Sip: mon('Poke-Power: Sip. Once during your turn (before your attack), you may draw a card. | [C] Tap: 50 damage.'),
  Mod: able('Mod', 'Once during your turn, you may draw a card.'),
  Nibbler: mon('[C] Nibble: 10 damage.'),
  Leak: able('Leak', "After your opponent's Pokemon uses a Poke-Power, put 2 damage counters on that Pokemon.", 'Poke-Body'),
  Gather: able('Gather', "After your opponent's Pokemon uses a Poke-Power, you may search your discard pile for a basic [D] Energy card and attach it to this Pokemon.", 'Poke-Body'),
  Return: able('Return', "If this Pokemon is Knocked Out by damage from an opponent's attack, put it into your hand instead of the discard pile. (Discard all cards attached to it.)", 'Ability', { HP: '50' }),
  Dragon: able('Dragon', "If this Pokemon is your Active Pokemon and is damaged but not Knocked Out by an opponent's attack, you may search your discard pile for an Energy card and attach it to this Pokemon.", 'Poke-Body', { HP: '50' }),
  Pull: able('Pull', "Once during your turn (before your attack), if you have basic Energy cards in your discard pile, you may discard any 1 card from your hand. Then search for up to 2 basic Energy cards from your discard pile, show them to your opponent, and put them into your hand.", 'Poke-Power'),
  Cycle: able('Cycle', 'Once during each of your turns (before your attack), you may draw a card.'),
  Harmonic: able('Harmonic', 'Whenever you attach an Energy card from your hand to 1 of your Pokemon, except with an attack, Ability, or Trainer card, attach up to 2 Energy cards to that Pokemon instead of 1.'),
  Pincher: able('Pincher', 'As long as this Pokemon is your Active Pokemon, when any of your Active Pokemon does damage to the Defending Pokemon, the attack does 10 more damage (before applying Weakness and Resistance).', 'Poke-Body'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const give = (names: string[], seat = 0, zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const held = (name: string, seat = 0) => g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === name)!.id
  const use = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'ability', id: g.card(name, seat)!.id })
    const q = g.q(v)
    if (q?.choices.some(c => c.port === 'power')) v.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  }
  const answer = (yes: boolean, seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q, 'there is a question'); assert.ok(q!.choices.some(c => c.port === (yes ? 'yes' : 'no')))
    v.do({ do: 'answer', step: q!.step, port: yes ? 'yes' : 'no' })
  }
  const pass = (seat = 0) => (seat ? g.b : g.a).do({ do: 'turnto', by: 1 })
  const attack = (seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const q = g.q(v); if (q?.choices[0]?.port === 'attack') v.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value })
  }
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const pick = (names: string[], seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, 'there are cards to choose')
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q!.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} can be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: q!.step, port: 'pick', ids })
  }
  const attach = (names: string[], to: string, seat = 0) => {
    const v = seat ? g.b : g.a, ids: string[] = []
    for (const n of names) { const c = g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === n && !ids.includes(c.id)); assert.ok(c, `${n} in hand`); ids.push(c.id) }
    v.do({ do: 'attach', ids, to: g.card(to, seat)!.id })
  }
  return { ...g, game, rules, give, held, use, answer, pass, attack, pile, pick, attach }
}

test('a power wording triggers after an opponent Poke-Power and not after an Ability or own power', t => {
  const g = match(t, ['Leak', 'Plain'], ['Sip'])
  // The opponent uses a Poke-Power: the body may be used, but it is not one of the powers offered to its own player.
  g.use('Leak', 0); assert.match(g.notices(g.a).at(-1) ?? '', /no ability that you use/)
  g.pass(0)
  g.give(['Next'], 1, g.rules.deck!)
  g.use('Sip', 1)
  assert.equal(g.harm('Sip', 1), 20, 'the power user takes the counters')
  assert.equal(g.harm('Plain', 0), 0)
  assert.ok(!g.q(g.b), 'nothing more is asked')

  const h = match(t, ['Leak', 'Plain'], ['Mod'])
  h.pass(0); h.use('Mod', 1)
  assert.equal(h.harm('Mod', 1), 0, 'an Ability is not a Poke-Power')

  const i = match(t, ['Sip', 'Leak'], ['Plain'])
  i.give(['Next'], 0, i.rules.deck!)
  i.use('Sip', 0)
  assert.equal(i.harm('Sip', 0), 0, 'its own side does not set it off')
  assert.equal(i.harm('Leak', 0), 0)
})

test('after an opponent Poke-Power the right player may attach a basic Energy from their discard pile', t => {
  const g = match(t, ['Gather'], ['Sip'], {}, [])
  g.give(['Darkness Energy', 'Fire Energy'], 0, g.rules.discard!)
  g.pass(0)
  g.give(['Next'], 1, g.rules.deck!)
  g.use('Sip', 1)
  const q = g.q(g.a); assert.ok(q?.cards, 'the owner of the Poke-Body is asked, not the one who used the Power')
  assert.ok(!g.q(g.b))
  assert.ok(q!.cards!.some(c => c.ok && c.front.name === 'Darkness Energy'))
  assert.ok(!q!.cards!.some(c => c.ok && c.front.name === 'Fire Energy'))
  assert.equal(q!.least, 0, 'it may be left undone')
  const dark = q!.cards!.find(c => c.ok && c.front.name === 'Darkness Energy')!
  g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [dark.id] })
  assert.equal(g.card('Darkness Energy', 0)?.on, g.card('Gather', 0)!.id)
  assert.ok(g.data.seats[0].piles[g.rules.discard!].some(c => g.data.prints[c.print].name === 'Fire Energy'))
  assert.equal(g.harm('Sip', 1), 0, 'the wording without damage leaves the power user alone')
})

test('a Pokemon Knocked Out by an attack returns itself to the hand and discards what is attached', t => {
  const g = match(t, ['Plain'], ['Return', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.attack(0)
  assert.ok(g.pile(HAND, 1).includes('Return'), 'the beaten Pokemon goes to its owner hand')
  assert.equal(g.data.seats[1].piles[g.rules.discard!].map(c => g.data.prints[c.print].name).filter(n => n === 'Fire Energy').length, 1)
  assert.ok(!g.pile(g.rules.discard!, 1).includes('Return'), 'not to the discard pile')
  assert.equal(g.card('Next', 1)?.holder, 1, 'the Bench takes its place')
})

test('a damaged Active Pokemon may attach an Energy from its discard pile, unless the attack Knocks it Out', t => {
  const g = match(t, ['Nibbler'], ['Dragon', 'Next'], { a: ['Fire Energy'] }, [])
  g.give(['Psychic Energy'], 1, g.rules.discard!)
  g.attack(0)
  assert.ok(!g.q(g.a), 'the attacker is not asked')
  const choose = g.q(g.b); assert.ok(choose?.cards, 'the owner of the damaged Pokemon is asked')
  assert.equal(choose!.least, 0)
  const energy = choose!.cards!.find(c => c.ok && c.front.name === 'Psychic Energy')!; assert.ok(energy)
  g.b.do({ do: 'answer', step: choose!.step, port: 'pick', ids: [energy.id] })
  assert.equal(g.card('Psychic Energy', 1)?.on, g.card('Dragon', 1)!.id)

  const ko = match(t, ['Plain'], ['Dragon', 'Next'], { a: ['Fire Energy'] }, [])
  ko.give(['Psychic Energy'], 1, ko.rules.discard!)
  ko.attack(0)
  const koQ = ko.q(ko.b); assert.ok(koQ?.choices.some(c => c.port === 'out'), 'only the Knock Out is asked')
  assert.ok(!koQ!.cards, 'the ability is not used when the attack Knocks it Out')
  ko.b.do({ do: 'answer', step: koQ!.step, port: 'out' })
  assert.equal(ko.pile(ko.rules.discard!, 1).includes('Psychic Energy'), true)

  const bench = match(t, ['Nibbler'], ['Plain', 'Dragon'], { a: ['Fire Energy'] }, [])
  bench.give(['Psychic Energy'], 1, bench.rules.discard!)
  bench.attack(0)
  assert.ok(!bench.q(bench.b), 'only while it is Active')
  assert.ok(bench.pile(bench.rules.discard!, 1).includes('Psychic Energy'))
})

test('an ability once during each of your turns works once, and a discarded Energy is not searched back', t => {
  const h = match(t, ['Cycle'], ['Plain'])
  h.give(['Next'], 0, h.rules.deck!)
  const before = h.pile(HAND, 0).length
  h.use('Cycle', 0)
  assert.equal(h.pile(HAND, 0).length, before + 1)
  h.use('Cycle', 0)
  assert.match(h.notices(h.a).at(-1) ?? '', /has been used this turn/)
  assert.equal(h.pile(HAND, 0).length, before + 1)

  const g = match(t, ['Pull'], ['Plain'], {}, ['Fire Energy', 'Fire Energy'])
  g.give(['Water Energy'], 0, g.rules.discard!)
  g.use('Pull', 0)
  g.pick(['Fire Energy'], 0)
  const choose = g.q(g.a); assert.ok(choose?.cards)
  assert.deepEqual(choose!.cards!.filter(c => c.ok).map(c => c.front.name), ['Water Energy'], 'the card just discarded cannot be chosen')
  assert.equal(choose!.least, 0)
  g.pick(['Water Energy'], 0)
  assert.deepEqual(g.pile(HAND, 0).toSorted(), ['Fire Energy', 'Water Energy'])
})

test('a static ability lets each of your Pokemon take a second Energy in a turn', t => {
  const g = match(t, ['Harmonic', 'Plain'], ['Plain'], {}, ['Fire Energy', 'Fire Energy', 'Fire Energy'])
  g.attach(['Fire Energy'], 'Plain', 0)
  g.attach(['Fire Energy'], 'Plain', 0)
  assert.equal(g.data.table.filter(c => c.on === g.card('Plain', 0)!.id).length, 2)
  g.attach(['Fire Energy'], 'Plain', 0)
  assert.equal(g.data.table.filter(c => c.on === g.card('Plain', 0)!.id).length, 2, 'not a third one')
  const h = match(t, ['Harmonic', 'Plain'], ['Plain'])
  h.pass(0); h.give(['Fire Energy', 'Fire Energy'], 1)
  h.attach(['Fire Energy'], 'Plain', 1); h.attach(['Fire Energy'], 'Plain', 1)
  assert.equal(h.data.table.filter(c => c.on === h.card('Plain', 1)!.id).length, 1, 'not on the other side')
})

test('a static ability that needs the Active Spot works there and stops when its Pokemon is on the Bench', t => {
  for (const [anns, left] of [[['Pincher'], 60], [['Plain', 'Pincher'], 50]] as const) {
    const g = match(t, [...anns], ['Plain'], { a: ['Fire Energy'] })
    g.attack(0)
    assert.equal(g.harm('Plain', 1), left, anns.join())
  }
})

test('the wordings are read as data', () => {
  const read = (text: string) => readPokemon({ name: 'Zed', text, hp: '100' })[0]
  const a = read('Ability: Wait. After your opponent\'s Pokemon uses a Poke-Power, put 2 damage counters on that Pokemon. | [C] Tap: 10 damage.')
  assert.equal(a.kind, 'ability'); if (a.kind === 'ability') {
    assert.equal(a.when, 'power'); assert.equal(a.label, 'Ability')
    assert.deepEqual(a.steps, [{ do: 'counters', n: 2, on: { who: 'that' } }])
  }
  const b = read(CARDS.Return.Text)
  assert.equal(b.kind, 'ability'); if (b.kind === 'ability') {
    assert.equal(b.when, 'beaten')
    assert.deepEqual(b.steps, [{ do: 'fall to hand' }])
  }
})
