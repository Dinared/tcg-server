import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Colorless', 'Retreat Cost': '0', Text, ...more })
const tool = (Text = 'It sits here.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Tricky: mon("[C] Tool Shift: Move a Pokemon Tool card attached to 1 of either player's Pokemon to another of that player's Pokemon that doesn't already have a Pokemon Tool attached to it. If there is no Pokemon to move the Pokemon Tool card to, this attack does nothing."),
  AnnOne: mon(), AnnTwo: mon(), AnnThree: mon(),
  BobOne: mon(), BobTwo: mon(), BobThree: mon(),
  Chip: tool(), Badge: tool(), Knob: tool(),
  'Glow Energy': { Stage: 'Energy' },
  Shelter: mon('Poke-Body: Shelter. Prevent all effects of attacks, except damage, done to this Pokemon.'),
  'Bolt ex': mon('[C] Tap: 10 damage.', { Stage: 'Basic' }),
  Flare: tool("When this card is removed from a Pokemon for any reason, put this card in its owner's discard pile."),
}

/** Ann and Bob at their third turn, with tools that can be attached to any of their Pokémon before the attack. */
const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Tricky'], o.bobs ?? ['BobOne'], o.on, o.hand ?? []), { game } = g.room, { data, rules } = game
  const view = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.q(view(seat))
  const ans = (port: string, value?: number, seat = 0) => {
    const qq = q(seat), c = qq?.choices.find(c => c.port === port && (value === undefined || c.value === value))
    assert.ok(qq && c, `${port} not among ${qq?.choices.map(c => `${c.port}:${c.label}`)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const qq = q(seat), cards: Card[] = qq?.cards ?? []; assert.ok(qq && qq.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c: Card | undefined = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(c => c.ok).map(c => c.front.name)}`); ids.push(c.id) }
    view(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const choose = (label: string, seat = 0) => {
    const qq = q(seat), c = qq?.choices.find(c => c.port === 'choose' && c.label === label)
    assert.ok(qq && c, `${label} is not among ${qq?.choices.map(c => `${c.port}:${c.label}`)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const attack = (label: string, seat = 0) => {
    view(seat).do({ do: 'allow' }); view(seat).do({ do: 'attack' })
    const qq = q(seat), c = qq?.choices.find(c => c.port === 'attack' && c.label.startsWith(label))
    assert.ok(qq && c, `${label} not among ${qq?.choices.map(c => c.label)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const attach = (seat: number, name: string, host: string) => {
    game.add(seat, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }], HAND, 'x')
    const card = [...data.seats[seat].piles[HAND]].reverse().find(c => data.prints[c.print].name === name), to = data.table.find(c => c.holder === seat && !c.on && data.prints[c.print].name === host)
    assert.ok(card && to, `${name} onto ${host}`); const was = data.turn.seat; data.turn.seat = seat
    try { view(seat).do({ do: 'attach', ids: [card.id], to: to.id }) } finally { data.turn.seat = was }
  }
  const toolsOn = (name: string, seat = 0) => data.table.filter(c => c.on === g.card(name, seat)?.id && data.prints[c.print].name in CARDS && CARDS[data.prints[c.print].name].Stage === 'Trainer - Pokemon Tool').map(c => data.prints[c.print].name).toSorted()
  return { ...g, data, rules, view, q, ans, pick, choose, attack, attach, toolsOn }
}

test('a Tool moves within the side that has both a Tool and a place for it', t => {
  const own = match(t, { anns: ['Tricky', 'AnnTwo'], bobs: ['BobOne'] })
  own.attach(0, 'Chip', 'Tricky'); own.attack('Tool Shift')
  own.choose('Your Pokemon')
  assert.deepEqual(own.toolsOn('Tricky'), [], 'the Tool left its first Pokemon')
  assert.deepEqual(own.toolsOn('AnnTwo'), ['Chip'], 'it went to the other Pokemon of the same side')
  assert.ok(!own.q() && !own.q(1), 'nobody has to decide anything else')

  const theirs = match(t, { anns: ['Tricky'], bobs: ['BobOne', 'BobTwo'] })
  theirs.attach(1, 'Badge', 'BobOne'); theirs.attack('Tool Shift')
  theirs.choose("Your opponent's Pokemon")
  assert.deepEqual(theirs.toolsOn('BobOne', 1), [], 'the Tool left the opposing Pokemon')
  assert.deepEqual(theirs.toolsOn('BobTwo', 1), ['Badge'], 'and went to another opposing Pokemon')
  assert.ok(!theirs.q() && !theirs.q(1), 'Ann made the choice, Bob was not asked')
})

test('the attacking player chooses which Tool-less Pokemon of that side receives the Tool', t => {
  const g = match(t, { anns: ['Tricky', 'AnnTwo', 'AnnThree'], bobs: ['BobOne'] })
  g.attach(0, 'Chip', 'Tricky'); g.attack('Tool Shift'); g.choose('Your Pokemon')
  assert.ok(g.q(), 'there are two Pokemon without a Tool')
  g.pick(['AnnThree'])
  assert.deepEqual(g.toolsOn('Tricky'), [])
  assert.deepEqual(g.toolsOn('AnnThree'), ['Chip'])
  assert.deepEqual(g.toolsOn('AnnTwo'), [])
})

test('one of several Tools is chosen, and either side may be chosen when both have a place', t => {
  const g = match(t, { anns: ['Tricky', 'AnnTwo', 'AnnThree'], bobs: ['BobOne', 'BobTwo'] })
  g.attach(0, 'Chip', 'Tricky'); g.attach(0, 'Badge', 'AnnTwo'); g.attach(1, 'Knob', 'BobOne')
  g.attack('Tool Shift')
  const first = g.q()!.choices.filter(c => c.port === 'choose').map(c => c.label).toSorted()
  assert.deepEqual(first, ['Your Pokemon', "Your opponent's Pokemon"], 'both sides have a Tool and a Tool-less Pokemon')
  g.choose("Your opponent's Pokemon")
  assert.deepEqual(g.toolsOn('BobOne', 1), [])
  assert.deepEqual(g.toolsOn('BobTwo', 1), ['Knob'])
  assert.deepEqual(g.toolsOn('Tricky'), ['Chip'], 'the Tools of Ann did not move')
  assert.deepEqual(g.toolsOn('AnnTwo'), ['Badge'])

  const many = match(t, { anns: ['Tricky', 'AnnTwo', 'AnnThree'], bobs: ['BobOne'] })
  many.attach(0, 'Chip', 'Tricky'); many.attach(0, 'Badge', 'AnnTwo')
  many.attack('Tool Shift'); many.choose('Your Pokemon')
  assert.ok(many.q()?.cards, 'the player chooses which Tool moves')
  many.pick(['Badge'])
  assert.deepEqual(many.toolsOn('AnnTwo'), [], 'the chosen Tool left')
  assert.deepEqual(many.toolsOn('AnnThree'), ['Badge'], 'and reached the only place without one')
  assert.deepEqual(many.toolsOn('Tricky'), ['Chip'], 'the other Tool stayed')
})

test('a Tool stays where it is when there is no Pokemon to move it to, and the attack asks nothing', t => {
  const none = match(t, { anns: ['Tricky'], bobs: ['BobOne'] })
  none.attach(0, 'Chip', 'Tricky'); none.attack('Tool Shift')
  assert.ok(!none.q(), 'no other Pokemon of Ann is without a Tool')
  assert.deepEqual(none.toolsOn('Tricky'), ['Chip'], 'the Tool stayed')

  const other = match(t, { anns: ['Tricky'], bobs: ['BobOne', 'BobTwo'] })
  other.attach(1, 'Badge', 'BobOne'); other.attach(1, 'Knob', 'BobTwo')
  other.attack('Tool Shift')
  assert.ok(!other.q(), 'Bob has a Tool but no Tool-less Pokemon to receive it')
  assert.deepEqual(other.toolsOn('BobOne', 1), ['Badge'])
  assert.deepEqual(other.toolsOn('BobTwo', 1), ['Knob'])

  const oneSide = match(t, { anns: ['Tricky', 'AnnTwo'], bobs: ['BobOne', 'BobTwo'] })
  oneSide.attach(1, 'Badge', 'BobOne'); oneSide.attach(1, 'Knob', 'BobTwo')
  oneSide.attach(0, 'Chip', 'Tricky'); oneSide.attack('Tool Shift')
  oneSide.choose('Your Pokemon')
  assert.deepEqual(oneSide.toolsOn('AnnTwo'), ['Chip'], 'only the valid side was offered')
  assert.deepEqual(oneSide.toolsOn('BobOne', 1), ['Badge'])
  assert.deepEqual(oneSide.toolsOn('BobTwo', 1), ['Knob'])
})

test('a protected Pokemon keeps its Tool, and the Tool of another Pokemon of that side still moves', t => {
  const g = match(t, { anns: ['Tricky'], bobs: ['Shelter', 'BobTwo', 'BobThree'] })
  g.attach(1, 'Badge', 'Shelter'); g.attach(1, 'Knob', 'BobTwo')
  g.attack('Tool Shift')
  if (g.q()) g.choose("Your opponent's Pokemon")
  assert.deepEqual(g.toolsOn('Shelter', 1), ['Badge'], 'the protected Pokemon keeps its Tool')
  assert.deepEqual(g.toolsOn('BobTwo', 1), [], 'the Tool of the other Pokemon left')
  assert.deepEqual(g.toolsOn('BobThree', 1), ['Knob'], 'and went to the Pokemon without one')
})

test('a protected Pokemon does not receive the Tool', t => {
  const none = match(t, { anns: ['Tricky', 'Shelter'], bobs: ['BobOne'] })
  none.attach(0, 'Chip', 'Tricky'); none.attack('Tool Shift')
  assert.ok(!none.q(), 'the only other Pokemon of Ann is protected')
  assert.deepEqual(none.toolsOn('Tricky'), ['Chip'], 'the Tool stayed')
  assert.deepEqual(none.toolsOn('Shelter'), [], 'and did not go to the protected Pokemon')

  const more = match(t, { anns: ['Tricky', 'Shelter', 'AnnTwo'], bobs: ['BobOne'] })
  more.attach(0, 'Chip', 'Tricky'); more.attack('Tool Shift')
  if (more.q()) more.choose('Your Pokemon')
  assert.deepEqual(more.toolsOn('AnnTwo'), ['Chip'], 'it went to the unprotected Pokemon')
  assert.deepEqual(more.toolsOn('Shelter'), [])
})

test('a side is not offered when only protected Pokemon can give or take a Tool', t => {
  const src = match(t, { anns: ['Tricky', 'AnnTwo'], bobs: ['Shelter', 'BobTwo'] })
  src.attach(0, 'Chip', 'Tricky'); src.attach(1, 'Badge', 'Shelter')
  src.attack('Tool Shift')
  const ask = src.q()
  assert.ok(!ask?.choices.some(c => c.label === "Your opponent's Pokemon"), 'the opponent has only a protected Tool')
  if (ask) src.choose('Your Pokemon')
  assert.deepEqual(src.toolsOn('AnnTwo'), ['Chip'], 'Ann moved her own Tool')
  assert.deepEqual(src.toolsOn('Shelter', 1), ['Badge'])

  const goal = match(t, { anns: ['Tricky'], bobs: ['Shelter', 'BobTwo'] })
  goal.attach(1, 'Knob', 'BobTwo'); goal.attack('Tool Shift')
  assert.ok(!goal.q(), 'the only place for the Tool is protected, so nothing is offered')
  assert.deepEqual(goal.toolsOn('BobTwo', 1), ['Knob'], 'the Tool stayed')
})

test('a Pokemon with two Tools gives one away but does not receive one', t => {
  const g = match(t, { anns: ['Tricky', 'AnnTwo'], bobs: ['BobOne'] })
  g.attach(0, 'Chip', 'Tricky')
  const tricky = g.data.table.find(c => g.data.prints[c.print].name === 'Tricky' && c.holder === 0)!, chip = g.data.table.find(c => c.on === tricky.id)!
  g.data.table.push({ ...chip, id: 'second-tool', on: tricky.id })
  g.attack('Tool Shift'); if (g.q()) g.choose('Your Pokemon')
  if (g.q()) g.pick(['Chip'])
  assert.deepEqual(g.toolsOn('AnnTwo'), ['Chip'], 'one of the two Tools went to the Pokemon without one')
  assert.equal(g.data.table.filter(c => c.on === tricky.id).length, 1, 'the other stayed')

  const alone = match(t, { anns: ['Tricky'], bobs: ['BobOne'] })
  alone.attach(0, 'Chip', 'Tricky')
  const host = alone.data.table.find(c => alone.data.prints[c.print].name === 'Tricky' && c.holder === 0)!, first = alone.data.table.find(c => c.on === host.id)!
  alone.data.table.push({ ...first, id: 'second-tool', on: host.id })
  alone.attack('Tool Shift')
  assert.ok(!alone.q(), 'the Pokemon with two Tools is no place for one')
  assert.equal(alone.data.table.filter(c => c.on === host.id).length, 2, 'both stayed')
})

test("a Tool that goes back to its owner's discard pile is not moved onto another Pokemon", t => {
  const g = match(t, { anns: ['Tricky'], bobs: ['Bolt ex', 'BobOne'] })
  const game = g.room.game, { data } = game, flare = (() => { game.add(0, [{ plugin: 'pokemon', name: 'Flare', set: '', faces: ['x'], fields: CARDS.Flare }], HAND, 'x'); return [...data.seats[0].piles[HAND]].reverse().find(c => data.prints[c.print].name === 'Flare')! })()
  const ex = data.table.find(c => c.holder === 1 && data.prints[c.print].name === 'Bolt ex')!
  const was = data.turn.seat; data.turn.seat = 0
  try { g.view(0).do({ do: 'attach', ids: [flare.id], to: ex.id }) } finally { data.turn.seat = was }
  assert.deepEqual(g.toolsOn('Bolt ex', 1), ['Flare'], 'Ann put the Tool on the opposing Pokemon-EX')
  g.attack('Tool Shift')
  if (g.q()) g.choose("Your opponent's Pokemon")
  assert.deepEqual(g.toolsOn('BobOne', 1), [], 'it did not go to the other Pokemon')
  assert.ok(data.seats[0].piles[game.rules.discard!].some(c => c.id === flare.id), "it went to its owner's discard pile")
})
