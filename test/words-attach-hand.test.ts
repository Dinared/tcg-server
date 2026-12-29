import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text = 'It sits here.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(), Dry: mon(),
  'Grass Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  'Odd Water Energy': { Stage: 'Energy - Special', Text: 'This card provides [W] Energy.' }, Gadget: tool(), Trinket: tool(),
  Provider: mon('[C] Offer: Attach up to 1 [G] or [D] Energy cards from your hand to your Pokemon.'),
  Drencher: mon('[C] Drench: 10 damage. You may attach up to 3 [W] Energy cards from your hand to your Pokemon in any way you like. If you do, heal 50 damage from those Pokemon for each card you attached to them in this way.'),
  Surger: mon('[W] Surge: 30x damage. This attack does 30 damage for each [W] Energy attached to this Pokemon. Before doing damage, you may attach any number of Basic [W] Energy cards from your hand to this Pokemon.'),
  Sipper: mon('[C] Sip: Choose up to 2 basic [W] Energy cards from you hand and attach them to this Pokemon. Remove 2 damage counter for each Energy card attached in this way.'),
  Gatherer: mon('[C] Gather: Search your deck for up to 2 Pokemon Tool cards and attach them to any of your Pokemon (excluding Pokemon that already have a Pokemon Tool attached to them). Shuffle your deck afterward.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { rules } = g.room.game
  const stock = (names: string[], seat = 0) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.deck!, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const inHand = (seat = 0) => pile(HAND, seat).toSorted()
  const onIt = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat)?.id).map(c => g.data.prints[c.print].name).toSorted()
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
  const attack = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices.some(c => c.port === 'attack')) g.answer(g.a) }
  return { ...g, stock, pile, inHand, onIt, pick, say, attack }
}

test('up to one Energy of two types asks which card and which Pokemon, or none', t => {
  const g = match(t, ['Provider', 'Plain'], ['Next'], ['Grass Energy', 'Darkness Energy', 'Water Energy'], { a: ['Fire Energy'] })
  g.attack()
  const q = g.q()!; assert.deepEqual([q.least, q.most], [0, 1]); assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Darkness Energy', 'Grass Energy'])
  assert.ok(!g.q(g.b), 'the opponent is not asked')
  g.pick(['Grass Energy'])
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Plain', 'Provider'])
  g.pick(['Plain']); assert.ok(!g.q()); assert.deepEqual(g.onIt('Plain'), ['Grass Energy']); assert.deepEqual(g.inHand(), ['Darkness Energy', 'Water Energy'])

  const h = match(t, ['Provider', 'Plain'], ['Next'], ['Darkness Energy'], { a: ['Fire Energy'] })
  h.attack(); h.pick(['Darkness Energy']); h.pick(['Provider']); assert.deepEqual(h.onIt('Provider').filter(n => n === 'Darkness Energy'), ['Darkness Energy'])

  const i = match(t, ['Provider', 'Plain'], ['Next'], ['Grass Energy'], { a: ['Fire Energy'] })
  i.attack(); i.pick([]); assert.ok(!i.q()); assert.deepEqual(i.onIt('Plain'), []); assert.deepEqual(i.inHand(), ['Grass Energy'])

  const j = match(t, ['Provider'], ['Next'], ['Water Energy'], { a: ['Fire Energy'] })
  j.attack(); assert.ok(!j.q()); assert.deepEqual(j.onIt('Provider').filter(n => n === 'Grass Energy' || n === 'Darkness Energy'), []); assert.deepEqual(j.inHand(), ['Water Energy'])
})

test('up to three Energy are shared out, and only those Pokemon are healed for what they got', t => {
  const g = match(t, ['Drencher', 'Plain', 'Wet', 'Dry'], ['Next'], ['Water Energy', 'Water Energy', 'Water Energy', 'Water Energy', 'Fire Energy'], { a: ['Fire Energy'] })
  for (const c of g.data.table) if (!c.on && g.data.prints[c.print].name === 'Drencher') c.counters.white = 15
  g.card('Plain').counters.white = 10; g.card('Wet').counters.white = 5; g.card('Dry').counters.white = 5
  g.attack()
  const q = g.q()!; assert.deepEqual([q.least, q.most], [0, 3]); assert.ok(q.cards!.filter(c => c.ok).every(c => c.front.name === 'Water Energy'))
  g.pick(['Water Energy', 'Water Energy', 'Water Energy'])
  assert.ok(!g.q(g.b), 'the opponent is not asked')
  g.pick(['Drencher']); g.pick(['Plain']); g.pick(['Drencher'])
  assert.ok(!g.q())
  assert.deepEqual([g.harm('Drencher', 0), g.harm('Plain', 0), g.harm('Wet', 0), g.harm('Dry', 0)], [50, 50, 50, 50])
  assert.deepEqual(g.onIt('Drencher').filter(n => n === 'Water Energy'), ['Water Energy', 'Water Energy'])
  assert.equal(g.onIt('Plain').filter(n => n === 'Water Energy').length, 1); assert.equal(g.onIt('Wet').filter(n => n === 'Water Energy').length, 0)

  const one = match(t, ['Drencher', 'Plain'], ['Next'], ['Water Energy', 'Fire Energy'], { a: ['Fire Energy'] }); one.card('Plain').counters.white = 5; one.attack(); one.pick(['Water Energy']); one.pick(['Plain']); assert.equal(one.harm('Plain', 0), 0); assert.equal(one.harm('Drencher', 0), 0); assert.equal(one.onIt('Plain').filter(n => n === 'Water Energy').length, 1)

  const none = match(t, ['Drencher', 'Plain'], ['Next'], ['Water Energy', 'Fire Energy'], { a: ['Fire Energy'] }); none.card('Plain').counters.white = 5; none.attack(); none.pick([]); assert.ok(!none.q()); assert.equal(none.harm('Plain', 0), 50); assert.deepEqual(none.onIt('Plain'), [])
})

test('any number of Basic Energy may be attached before doing damage', t => {
  const no = match(t, ['Surger'], ['Next'], ['Water Energy', 'Water Energy', 'Odd Water Energy'], { a: ['Water Energy'] })
  no.attack(); no.pick([]); assert.equal(no.harm('Next'), 30)

  const g = match(t, ['Surger'], ['Next'], ['Water Energy', 'Water Energy', 'Water Energy', 'Odd Water Energy'], { a: ['Water Energy'] })
  g.attack(); const q = g.q()!; assert.deepEqual([q.least, q.most], [0, 3]); assert.ok(q.cards!.filter(c => c.ok).every(c => c.front.name === 'Water Energy'))
  g.pick(['Water Energy', 'Water Energy']); assert.ok(!g.q()); assert.equal(g.harm('Next'), 90); assert.equal(g.onIt('Surger').filter(n => n === 'Water Energy').length, 3)

  const all = match(t, ['Surger'], ['Next'], ['Water Energy', 'Water Energy', 'Water Energy', 'Odd Water Energy'], { a: ['Water Energy'] })
  all.attack(); all.pick(['Water Energy', 'Water Energy', 'Water Energy']); assert.equal(all.harm('Next'), 120); assert.deepEqual(all.inHand(), ['Odd Water Energy'])

  const zero = match(t, ['Surger'], ['Next'], ['Water Energy'], { a: ['Water Energy'] })
  zero.attack(); zero.pick([]); assert.ok(!zero.q()); assert.equal(zero.harm('Next'), 30); assert.equal(zero.onIt('Surger').filter(n => n === 'Water Energy').length, 1)
})

test('each attached Energy removes two damage counters, up to two cards', t => {
  const g = match(t, ['Sipper'], ['Next'], ['Water Energy', 'Water Energy', 'Water Energy', 'Odd Water Energy'], { a: ['Fire Energy'] })
  g.card('Sipper').counters.white = 5
  g.attack(); const q = g.q()!; assert.deepEqual([q.least, q.most], [0, 2]); assert.ok(q.cards!.filter(c => c.ok).every(c => c.front.name === 'Water Energy'))
  g.pick(['Water Energy', 'Water Energy']); assert.ok(!g.q()); assert.equal(g.harm('Sipper', 0), 10); assert.equal(g.onIt('Sipper').filter(n => n === 'Water Energy').length, 2)

  const zero = match(t, ['Sipper'], ['Next'], ['Water Energy'], { a: ['Fire Energy'] }); zero.card('Sipper').counters.white = 5; zero.attack(); zero.pick([]); assert.ok(!zero.q()); assert.equal(zero.harm('Sipper', 0), 50); assert.deepEqual(zero.onIt('Sipper').filter(n => n === 'Water Energy'), [])

  const none = match(t, ['Sipper'], ['Next'], ['Odd Water Energy'], { a: ['Fire Energy'] }); none.card('Sipper').counters.white = 5; none.attack(); assert.ok(!none.q()); assert.equal(none.harm('Sipper', 0), 50); assert.deepEqual(none.onIt('Sipper').filter(n => n === 'Water Energy'), [])
})

test('Tools from the deck go to any Pokemon without one, and the deck is shuffled', t => {
  const g = match(t, ['Gatherer', 'Plain', 'Wet', 'Dry'], ['Next'], ['Gadget'], { a: ['Fire Energy'] }); g.stock(['Gadget', 'Trinket', 'Plain', 'Next'])
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Gadget')!.id], to: g.card('Wet').id })
  g.attack(); const q = g.q()!; assert.deepEqual([q.least, q.most], [0, 2]); assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Gadget', 'Trinket'])
  g.pick(['Gadget', 'Trinket'])
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Dry', 'Gatherer', 'Plain'], 'Wet already has a Tool')
  g.pick(['Plain'])
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Dry', 'Gatherer'], 'a Pokemon with a new Tool is left out')
  g.pick(['Gatherer']); assert.ok(!g.q())
  assert.deepEqual([g.onIt('Wet'), g.onIt('Plain').filter(n => n === 'Gadget' || n === 'Trinket'), g.onIt('Gatherer').filter(n => n === 'Gadget' || n === 'Trinket'), g.onIt('Dry')], [['Gadget'], ['Gadget'], ['Trinket'], []])
  assert.deepEqual(g.pile('Deck').toSorted(), ['Next', 'Plain']); assert.match(g.lines(g.b).join('\n'), /shuffles their Deck/)

  const zero = match(t, ['Gatherer', 'Plain'], ['Next'], [], { a: ['Fire Energy'] }); zero.stock(['Gadget', 'Trinket']); zero.attack(); zero.pick([]); assert.ok(!zero.q()); assert.deepEqual(zero.onIt('Plain'), []); assert.match(zero.lines(zero.b).join('\n'), /shuffles their Deck/)

  const none = match(t, ['Gatherer', 'Plain'], ['Next'], ['Gadget', 'Trinket'], { a: ['Fire Energy'] }); none.stock(['Gadget', 'Trinket'])
  none.a.do({ do: 'attach', ids: [none.a.hand().find(c => c.front.name === 'Gadget')!.id], to: none.card('Gatherer').id })
  none.a.do({ do: 'attach', ids: [none.a.hand().find(c => c.front.name === 'Trinket')!.id], to: none.card('Plain').id })
  none.attack(); assert.equal(none.q()?.most, 0); assert.match(none.q()!.hint!, /There is no card that fits/); none.pick([]); assert.ok(!none.q())
  assert.deepEqual([none.onIt('Gatherer').filter(n => n === 'Gadget' || n === 'Trinket'), none.onIt('Plain').filter(n => n === 'Gadget' || n === 'Trinket')], [['Gadget'], ['Trinket']])
})
