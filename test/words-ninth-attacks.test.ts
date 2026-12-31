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
  return { ...g, data, rules, q, ans, pick, choose, attack, attach, toolsOn }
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
