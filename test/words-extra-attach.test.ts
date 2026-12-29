import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Other: mon(), Weak: mon(undefined, { Weakness: 'Lightning x2' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  Rainbow: { Stage: 'Energy - Special', Text: 'This card provides every type of Energy but provides only 1 Energy at a time.' },
  Spark: mon('[C] Zap: Flip a coin. If heads, attach a [L] Energy card from your hand to any of your Pokemon.'),
  Surfer: mon('[C] Surf: Attach a [W] Energy card from your hand to this Pokemon. If you do, switch it with 1 of your Benched Pokemon.'),
  Healer: mon('[C] Mend: 10 damage. You may attach up to 2 [G] Energy cards from your hand to your Benched Pokemon in any way you like. If you attached Energy to a Pokemon in this way, heal all damage from that Pokemon.'),
  Harvester: mon('Poke-Power: Harvest. Once during your turn (before your attack), if you attach an Energy card to your Active Pokemon as part of your turn, you may attach an additional Energy card to that Pokemon at the same time. This power can\'t be used if Harvester is affected by a Special Condition. | [C] Tap: 10 damage.'),
  Aide: { Stage: 'Trainer', Text: 'During this turn, instead of attaching your free Energy card, you may instead attach 2 [R] Energy cards to 1 of your Pokemon with Flint in its name. (Playing additional copies of this card this turn has no effect.)' },
  "Flint's Fox": mon(undefined, { Stage: 'Basic', Type: 'Fire' }),
  Tutor: { Stage: 'Trainer', Text: "Choose 1 of your Pokemon in play with Vince in its name. For the rest of your turn, you may evolve that Pokemon even if you just played or evolved it this turn or if this is your first turn. This effect also applies to the Pokemon it evolves into." },
  "Vince's Vine": mon(undefined, { Stage: 'Basic', Type: 'Grass' }),
  "Vince's Bloom": mon(undefined, { Stage: "Stage 1 - Vince's Vine", Type: 'Grass' }),
  "Vince's Tree": mon(undefined, { Stage: "Stage 2 - Vince's Bloom", Type: 'Grass' }),
  "Vince's Root": mon(undefined, { Stage: 'Basic', Type: 'Grass' }),
  "Vince's Root Bloom": mon(undefined, { Stage: "Stage 1 - Vince's Root", Type: 'Grass' }),
  'Other Grow': mon(undefined, { Stage: 'Stage 1 - Other', Type: 'Fire' }),
  Amp: mon("Pokemon Power: Conductivity. Whenever your opponent attaches an Energy card from his or her hand to a Pokemon, this power does 10 damage to that Pokemon. (Don't apply Weakness and Resistance.) This power stops working if you have more than 1 Amp in play or while Amp is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  'Amp Ex': mon("Poke-Body: Conductivity. As long as Amp Ex is in play, whenever your opponent attaches an Energy card to his or her Pokemon from hand, put 1 damage counter on that Pokemon. You can't put more than 1 damage counter even if there is more than 1 Amp Ex in play. | [C] Tap: 10 damage."),
  Ion: mon('Poke-Power: Ion Coating. You may use this power once during each of your turns (before your attack). All [L] Energy attached to your Active Pokemon becomes [W] Energy for the rest of the turn. (This effect ends if your Active Pokemon retreats or is returned to your hand.) This power can\'t be used if Ion is affected by a Special Condition. | [W] Glow: 20 damage.'),
  Wave: mon('[W][W] Stream: 50 damage.', { 'Retreat Cost': '0' }),
  Bolt: mon('[L] Spark: 30 damage.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { rules } = g.room.game
  const stock = (names: string[], seat = 0) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const inHand = (seat = 0) => pile(HAND, seat).toSorted()
  const held = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat)?.id).map(c => g.data.prints[c.print].name).toSorted()
  const pick = (names: string[], seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of names) { const c: { id: string } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const say = (label: string, seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q, `no question for ${label}`)
    const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const attack = (name?: string) => {
    g.a.do({ do: 'attack' }); const q = g.q()
    if (q?.choices.some(c => c.port === 'attack')) { const c = name ? q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)) : q.choices.find(c => c.port === 'attack'); assert.ok(c, name ?? 'attack'); g.a.do({ do: 'answer', step: q.step, port: 'attack', value: c.value }) }
  }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const ids = (names: string[], seat = 0) => { const v = seat ? g.b : g.a, got: string[] = []; for (const n of names) { const c = v.hand().find(c => c.front.name === n && !got.includes(c.id)); assert.ok(c, n); got.push(c.id) } return got }
  const attach = (names: string[], to: string, seat = 0) => g.a.do({ do: 'attach', ids: ids(names, seat), to: g.card(to, seat).id })
  const force = (names: string[], to: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attach', ids: ids(names), to: g.card(to).id }) }
  const use = (name: string) => { g.a.do({ do: 'ability', id: g.card(name).id }); const q = g.q(); if (q?.choices[0]?.port === 'power') g.a.do({ do: 'answer', step: q.step, port: 'power', value: q.choices[0].value }) }
  return { ...g, stock, pile, inHand, held, pick, say, attack, play, attach, force, use }
}

test('a coin attaches Energy to any of your Pokemon, and only of the named type', t => {
  const g = match(t, ['Spark', 'Plain'], ['Next'], ['Lightning Energy', 'Lightning Energy', 'Water Energy'], { a: ['Fire Energy'] }); g.room.game.coin = () => true
  g.attack(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Lightning Energy', 'Lightning Energy']); g.pick(['Lightning Energy'])
  assert.ok(g.q()?.cards, 'which Pokemon'); g.pick(['Plain']); assert.ok(!g.q()); assert.deepEqual(g.held('Plain'), ['Lightning Energy']); assert.deepEqual(g.held('Spark'), ['Fire Energy'])

  const tails = match(t, ['Spark', 'Plain'], ['Next'], ['Lightning Energy'], { a: ['Fire Energy'] }); tails.room.game.coin = () => false
  tails.attack(); assert.ok(!tails.q()); assert.deepEqual(tails.held('Spark'), ['Fire Energy']); assert.deepEqual(tails.inHand(), ['Lightning Energy'])

  const wrong = match(t, ['Spark', 'Plain'], ['Next'], ['Water Energy'], { a: ['Fire Energy'] }); wrong.room.game.coin = () => true
  wrong.attack(); assert.ok(!wrong.q()); assert.deepEqual(wrong.held('Plain'), []); assert.deepEqual(wrong.inHand(), ['Water Energy'])
})

test('Energy attached to the attacker switches if it was, and only then', t => {
  const g = match(t, ['Surfer', 'Other'], ['Next'], ['Water Energy', 'Water Energy', 'Fire Energy'], { a: ['Fire Energy'] }); g.attack()
  g.pick(['Water Energy']); assert.deepEqual(g.held('Surfer').filter(n => n === 'Water Energy').length, 1); assert.equal(g.slot('Surfer'), 'bench'); assert.equal(g.slot('Other'), 'active')

  const none = match(t, ['Surfer', 'Other'], ['Next'], ['Fire Energy'], { a: ['Fire Energy'] }); none.attack(); assert.ok(!none.q()); assert.equal(none.slot('Surfer'), 'active'); assert.deepEqual(none.inHand(), ['Fire Energy'])

  const last = match(t, ['Surfer', 'Other'], ['Next'], ['Water Energy'], { a: ['Fire Energy'] }); last.attack(); assert.ok(!last.q()); assert.equal(last.slot('Surfer'), 'bench'); assert.equal(last.slot('Other'), 'active'); assert.deepEqual(last.held('Surfer'), ['Fire Energy', 'Water Energy'])
})

test('up to two Energy go to the Bench in any way, and only those that got some are healed', t => {
  const g = match(t, ['Healer', 'Plain', 'Other'], ['Next'], ['Grass Energy', 'Grass Energy', 'Fire Energy'], { a: ['Fire Energy'] })
  g.card('Healer').counters.white = 1; g.card('Plain').counters.white = 5; g.card('Other').counters.white = 3
  g.attack(); const q = g.q()!; assert.deepEqual([q.least, q.most], [0, 2]); assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name), ['Grass Energy', 'Grass Energy'])
  g.pick(['Grass Energy']); g.pick(['Plain']); assert.ok(!g.q())
  assert.equal(g.harm('Plain', 0), 0); assert.equal(g.harm('Other', 0), 30); assert.equal(g.harm('Healer', 0), 10)

  const both = match(t, ['Healer', 'Plain', 'Other'], ['Next'], ['Grass Energy', 'Grass Energy'], { a: ['Fire Energy'] })
  both.card('Plain').counters.white = 5; both.card('Other').counters.white = 3
  both.attack(); both.pick(['Grass Energy', 'Grass Energy']); both.pick(['Plain']); both.pick(['Other'])
  assert.ok(!both.q()); assert.equal(both.harm('Plain', 0), 0); assert.equal(both.harm('Other', 0), 0); assert.deepEqual(both.held('Plain').filter(n => n === 'Grass Energy').length, 1); assert.deepEqual(both.held('Other').filter(n => n === 'Grass Energy').length, 1)

  const none = match(t, ['Healer', 'Plain', 'Other'], ['Next'], ['Grass Energy'], { a: ['Fire Energy'] })
  none.card('Plain').counters.white = 5; none.card('Other').counters.white = 3; none.attack(); none.pick([]); assert.ok(!none.q()); assert.equal(none.harm('Plain', 0), 50); assert.equal(none.harm('Other', 0), 30); assert.deepEqual(none.held('Plain').filter(n => n !== 'Fire Energy'), [])
})

test('a power lets the Active Pokemon get a second Energy, once, while its card is well', t => {
  const g = match(t, ['Harvester', 'Other'], ['Next'], ['Grass Energy', 'Grass Energy', 'Grass Energy']); g.attach(['Grass Energy'], 'Harvester'); g.attach(['Grass Energy'], 'Harvester')
  assert.equal(g.held('Harvester').length, 2); g.attach(['Grass Energy'], 'Harvester'); assert.equal(g.held('Harvester').length, 2, 'not a third one'); assert.deepEqual(g.inHand(), ['Grass Energy'])

  const bench = match(t, ['Harvester', 'Other'], ['Next'], ['Grass Energy', 'Grass Energy']); bench.attach(['Grass Energy'], 'Other'); bench.attach(['Grass Energy'], 'Harvester'); assert.deepEqual([bench.held('Other'), bench.held('Harvester')], [['Grass Energy'], []])

  const away = match(t, ['Harvester', 'Other'], ['Next'], ['Grass Energy', 'Grass Energy']); away.attach(['Grass Energy'], 'Harvester'); away.attach(['Grass Energy'], 'Other'); assert.deepEqual([away.held('Harvester'), away.held('Other')], [['Grass Energy'], []])

  const sick = match(t, ['Harvester', 'Other'], ['Next'], ['Grass Energy', 'Grass Energy']); sick.card('Harvester').turn = 3; sick.attach(['Grass Energy'], 'Harvester'); sick.attach(['Grass Energy'], 'Harvester'); assert.equal(sick.held('Harvester').length, 1)

  const two = match(t, ['Harvester', 'Harvester'], ['Next'], ['Grass Energy', 'Grass Energy', 'Grass Energy']); two.attach(['Grass Energy'], 'Harvester'); two.attach(['Grass Energy'], 'Harvester'); two.attach(['Grass Energy'], 'Harvester'); assert.equal(two.held('Harvester').length, 2)
})

test('a Trainer replaces the free Energy card with two Fire Energy for the named owner, together', t => {
  const g = match(t, ["Flint's Fox", 'Other'], ['Next'], ['Aide', 'Fire Energy', 'Fire Energy', 'Fire Energy', 'Water Energy']); g.play('Aide')
  g.attach(['Fire Energy', 'Fire Energy'], "Flint's Fox"); assert.equal(g.held("Flint's Fox").filter(n => n === 'Fire Energy').length, 2)
  g.attach(['Fire Energy'], "Flint's Fox"); assert.equal(g.held("Flint's Fox").filter(n => n === 'Fire Energy').length, 2)

  const wrong = match(t, ["Flint's Fox", 'Other'], ['Next'], ['Aide', 'Fire Energy', 'Fire Energy']); wrong.play('Aide'); wrong.attach(['Fire Energy', 'Fire Energy'], 'Other'); assert.deepEqual(wrong.held('Other'), [])

  const mixed = match(t, ["Flint's Fox"], ['Next'], ['Aide', 'Fire Energy', 'Water Energy']); mixed.play('Aide'); mixed.attach(['Fire Energy', 'Water Energy'], "Flint's Fox"); assert.deepEqual(mixed.held("Flint's Fox"), [])

  const one = match(t, ["Flint's Fox"], ['Next'], ['Aide', 'Fire Energy', 'Fire Energy']); one.play('Aide'); one.attach(['Fire Energy'], "Flint's Fox"); assert.equal(one.held("Flint's Fox").filter(n => n === 'Fire Energy').length, 1); one.attach(['Fire Energy'], "Flint's Fox"); assert.equal(one.held("Flint's Fox").filter(n => n === 'Fire Energy').length, 1)

  const twice = match(t, ["Flint's Fox"], ['Next'], ['Aide', 'Aide', 'Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy']); twice.play('Aide'); twice.play('Aide'); twice.attach(['Fire Energy', 'Fire Energy'], "Flint's Fox"); assert.equal(twice.held("Flint's Fox").filter(n => n === 'Fire Energy').length, 2); twice.attach(['Fire Energy', 'Fire Energy'], "Flint's Fox"); assert.equal(twice.held("Flint's Fox").filter(n => n === 'Fire Energy').length, 2)
})

test('a chosen Pokemon, and what it evolves into, can evolve at once', t => {
  const g = match(t, ["Vince's Vine", 'Other'], ['Next'], ['Tutor', "Vince's Bloom", "Vince's Tree", 'Other Grow']); g.play('Tutor')
  g.card("Vince's Vine").since = g.data.turn.n
  const bloom = g.a.hand().find(c => c.front.name === "Vince's Bloom")!.id
  g.a.do({ do: 'evolve', id: bloom, on: g.card("Vince's Vine").id }); assert.ok(g.card("Vince's Bloom"), 'evolved even though just played')
  const tree = g.a.hand().find(c => c.front.name === "Vince's Tree")!.id
  g.a.do({ do: 'evolve', id: tree, on: g.card("Vince's Bloom").id }); assert.ok(g.card("Vince's Tree"), 'and what it evolved into')
  const other = g.a.hand().find(c => c.front.name === 'Other Grow')!.id; g.card('Other').since = g.data.turn.n
  g.a.do({ do: 'evolve', id: other, on: g.card('Other').id }); assert.ok(!g.card('Other Grow'), 'not another Pokemon')

  const first = match(t, ["Vince's Vine"], ['Next'], ['Tutor', "Vince's Bloom"]); first.data.turn.n = 1; first.card("Vince's Vine").since = 1
  first.play('Tutor'); const b = first.a.hand().find(c => c.front.name === "Vince's Bloom")!.id; first.a.do({ do: 'evolve', id: b, on: first.card("Vince's Vine").id }); assert.ok(first.card("Vince's Bloom"), 'in the first turn')

  const pick = match(t, ["Vince's Vine", "Vince's Root"], ['Next'], ['Tutor', "Vince's Bloom", "Vince's Root Bloom"]); pick.play('Tutor'); pick.pick(["Vince's Vine"])
  pick.card("Vince's Vine").since = pick.data.turn.n; pick.card("Vince's Root").since = pick.data.turn.n
  const b2 = pick.a.hand().find(c => c.front.name === "Vince's Bloom")!.id, r2 = pick.a.hand().find(c => c.front.name === "Vince's Root Bloom")!.id
  pick.a.do({ do: 'evolve', id: b2, on: pick.card("Vince's Vine").id }); assert.ok(pick.card("Vince's Bloom")); pick.a.do({ do: 'evolve', id: r2, on: pick.card("Vince's Root").id }); assert.ok(!pick.card("Vince's Root Bloom"), 'the one that was not chosen')
})

test('Conductivity damages or counters the one that got Energy, once, with the limits of its text', t => {
  const g = match(t, ['Plain'], ['Amp'], ['Fire Energy']); g.attach(['Fire Energy'], 'Plain'); assert.equal(g.harm('Plain', 0), 10)

  const weak = match(t, ['Weak'], ['Amp'], ['Fire Energy']); weak.attach(['Fire Energy'], 'Weak'); assert.equal(weak.harm('Weak', 0), 10, 'no Weakness')

  const two = match(t, ['Plain'], ['Amp', 'Amp'], ['Fire Energy']); two.attach(['Fire Energy'], 'Plain'); assert.equal(two.harm('Plain', 0), 0, 'two copies stop')

  const sick = match(t, ['Plain'], ['Amp'], ['Fire Energy']); sick.card('Amp', 1).turn = 3; sick.attach(['Fire Energy'], 'Plain'); assert.equal(sick.harm('Plain', 0), 0)

  const ex = match(t, ['Plain'], ['Amp Ex', 'Amp Ex'], ['Fire Energy', 'Fire Energy']); ex.attach(['Fire Energy'], 'Plain'); assert.equal(ex.harm('Plain', 0), 10)
  ex.force(['Fire Energy'], 'Plain'); assert.equal(ex.harm('Plain', 0), 20)

  const both = match(t, ['Plain'], ['Amp', 'Amp Ex'], ['Fire Energy']); both.attach(['Fire Energy'], 'Plain'); assert.equal(both.harm('Plain', 0), 20, 'one of each both work')
})

test('Ion Coating turns only Lightning Energy on the Active into Water for the turn', t => {
  const g = match(t, ['Wave', 'Ion'], ['Next'], ['Lightning Energy', 'Lightning Energy'], { a: ['Lightning Energy'] }); g.attack(); assert.ok(!g.q(), 'two Water not there yet')
  g.use('Ion'); g.attack(); assert.ok(!g.q(), 'needs two Water'); g.force(['Lightning Energy'], 'Wave'); g.attack('Stream'); assert.equal(g.harm('Next'), 50)

  const once = match(t, ['Wave', 'Ion'], ['Next'], ['Lightning Energy', 'Lightning Energy'], { a: ['Lightning Energy'] }); once.use('Ion'); once.a.got = []; once.use('Ion'); assert.match(once.notices(once.a).join(' '), /been used this turn/)

  const sick = match(t, ['Wave', 'Ion'], ['Next'], ['Lightning Energy'], { a: ['Lightning Energy'] }); sick.card('Ion').turn = 3; sick.a.got = []; sick.use('Ion'); assert.ok(sick.notices(sick.a).length > 0, 'cannot be used while affected')
  sick.attack(); assert.ok(!sick.q(), 'the energy is still Lightning')

  const bolt = match(t, ['Bolt', 'Ion'], ['Next'], ['Lightning Energy'], { a: ['Lightning Energy'] }); bolt.attack('Spark'); assert.equal(bolt.harm('Next'), 30); bolt.use('Ion'); bolt.attack('Spark'); assert.ok(!bolt.q(), 'Lightning no longer pays for it')

  const rainbow = match(t, ['Bolt', 'Ion'], ['Next'], ['Rainbow'], { a: ['Lightning Energy'] }); rainbow.force(['Rainbow'], 'Bolt'); rainbow.use('Ion'); rainbow.attack('Spark'); assert.equal(rainbow.harm('Next'), 30, 'Rainbow is not fixed')

  const left = match(t, ['Wave', 'Ion'], ['Next'], [], { a: ['Lightning Energy'] }); left.use('Ion'); assert.ok(left.data.marks?.length); left.away(); if (left.q()) left.say('Retreat'); assert.equal(left.slot('Ion'), 'active'); assert.equal(left.data.marks, undefined, 'ends when it leaves the Active Spot')
})
