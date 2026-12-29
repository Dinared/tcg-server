import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const place = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const LOST = 'in the Lost Zone', ATTACHED = 'and all cards attached to it'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Strong: mon('[C] Smash: 150 damage.'), Next: mon(), Tiny: mon(undefined, { HP: '50', Type: 'Water' }), Small: mon(undefined, { HP: '60', Type: 'Water' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, Band: { Stage: 'Trainer - Pokemon Tool', Text: 'Look at this.' },
  'Secret Relic': { Stage: 'Trainer - Item', Text: 'Look at this.' },
  Sinker: mon(`[C] Drag Under: 100 damage. If any of your opponent's Pokemon would be Knocked Out by damage from this attack, put that Pokemon ${ATTACHED} ${LOST} instead of discarding it.`),
  Tapper: mon(`[C] Tap: 50 damage. If any of your opponent's Pokemon would be Knocked Out by damage from this attack, put that Pokemon ${ATTACHED} ${LOST} instead of discarding it.`),
  Drowner: mon(`Ability: Sink. If your opponent's Pokemon is Knocked Out by damage from this Pokemon's attacks, put that Pokemon ${ATTACHED} ${LOST} instead of the discard pile. | [C] Pull: 100 damage.`),
  Gate: mon(`Ability: Abyss. As long as this Pokemon is your Active Pokemon, if any of your opponent's Pokemon would be Knocked Out, put that Pokemon ${LOST} instead of discarding. (Discard all cards attached to that Pokemon.) | [C] Crush: Put 20 damage counters on your opponent's Active Pokemon.`),
  Hollow: place(`Whenever a Pokemon (either yours or your opponent's) is Knocked Out, put that Pokemon ${LOST} instead of the discard pile. (Discard all attached cards.)`),
  Kaboom: mon('[C] Kaboom: Both Active Pokemon are Knocked Out.'),
  Biter: mon(`[C] Bite: 100 damage. If the Defending Pokemon is Knocked Out by this attack, put the Defending Pokemon and all cards attached to in the Lost Zone instead of the discard pile.`),
  Barrage: mon(`[C] Barrage: This attack does 50 damage to 2 of your opponent's Pokemon. If a Pokemon is Knocked Out by this damage, put that Pokemon ${ATTACHED} ${LOST} instead of the discard pile.`),
  Drain: mon(`[C] Drain: 100 damage. Choose 2 Energy attached to this Pokemon and put them in the Lost Zone. If any of your opponent's Pokemon would be Knocked Out by damage from this attack, put that Pokemon ${ATTACHED} ${LOST} instead of discarding it.`),
  Cleanse: mon(`[C] Cleanse: Put your opponent's Active Pokemon ${ATTACHED} ${LOST}.`),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy', ...on.a ?? []], b: on.b }, hand), { game } = g.room, { rules } = game
  if (!rules.zones.some(z => z.label === 'Lost Zone')) rules.zones.push({ ...rules.zones.find(z => z.key === rules.discard)!, key: 'Lost', label: 'Lost Zone' })
  for (const s of Object.values(game.data.seats)) s.piles.Lost ??= []
  const add = (names: string[], seat: number, zone: string) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const lost = (seat = 0) => pile('Lost', seat).toSorted(), discard = (seat = 0) => pile(rules.discard!, seat).toSorted()
  const rest = () => { for (let i = 0; i < 20 && (g.q() || g.q(g.b)); i++) { const q = (g.q() ?? g.q(g.b))!, v = g.q() ? g.a : g.b; v.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const hit = () => { go(); rest() }
  const stock = (seat: number, names: string[], zone: string) => add(names, seat, zone)
  const log = () => [...g.a.got, ...g.b.got].flatMap(m => (m.t === 'log' ? m.lines.map(l => l.text) : []))
  return { ...g, add, pile, lost, discard, rest, go, hit, stock, log, lay: (n: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === n)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' }) }
}

test('an attack sends the beaten Pokemon and all cards attached to it to the Lost Zone', t => {
  const g = match(t, ['Sinker'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); g.stock(0, ['Plain', 'Plain', 'Plain'], 'Prizes')
  g.hit()
  assert.deepEqual(g.lost(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(g.discard(1), [])
  assert.ok(!g.card('Small', 1)); assert.equal(g.pile('Prizes').length, 2, 'the Prize is still taken')
  const h = match(t, ['Strong'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); h.hit()
  assert.deepEqual(h.discard(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(h.lost(1), [])
  const i = match(t, ['Tapper'], ['Small', 'Next'], { b: ['Water Energy'] }); i.hit()
  assert.ok(i.card('Small', 1), 'an attack that does not Knock it Out leaves it alone')
  assert.equal(i.card('Water Energy', 1)?.on, i.card('Small', 1).id); assert.deepEqual(i.lost(1), [])
})

test('an Ability that sends its own beaten foes to the Lost Zone only works for its attacks', t => {
  const g = match(t, ['Drowner'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); g.hit()
  assert.deepEqual(g.lost(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(g.discard(1), [])
  const h = match(t, ['Strong', 'Drowner'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); h.hit()
  assert.deepEqual(h.discard(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(h.lost(1), [])
})

test('an Ability that works while Active sends opponent Pokemon to the Lost Zone, and discards what they carry', t => {
  const g = match(t, ['Gate'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); g.hit()
  assert.deepEqual(g.lost(1), ['Small']); assert.deepEqual(g.discard(1), ['Band', 'Water Energy'])
  const h = match(t, ['Strong', 'Gate'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); h.hit()
  assert.deepEqual(h.discard(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(h.lost(1), [])
})

test('a Stadium sends every beaten Pokemon to the Lost Zone and discards attached cards, also its own', t => {
  const g = match(t, ['Kaboom', 'Next'], ['Small', 'Next'], { a: ['Band'], b: ['Water Energy', 'Band'] }, ['Hollow']); g.lay('Hollow'); g.hit()
  assert.ok(g.lost(0).includes('Kaboom')); assert.ok(g.lost(1).includes('Small'))
  assert.ok(g.discard(0).includes('Band')); assert.ok(g.discard(1).includes('Band') && g.discard(1).includes('Water Energy'))
  assert.deepEqual([...g.lost(0), ...g.lost(1)].filter(n => n === 'Band'), [])
  const h = match(t, ['Kaboom', 'Next'], ['Small', 'Next'], { a: ['Band'], b: ['Water Energy', 'Band'] }, ['Hollow']); h.hit()
  assert.ok(!h.card('Kaboom') && h.discard(0).includes('Kaboom')); assert.ok(!h.card('Small') && h.discard(1).includes('Small'))
  assert.ok(!h.lost(0).includes('Kaboom') && !h.lost(1).includes('Small'))
})

test('other wordings of a Knock Out to the Lost Zone work, including a damaged typo', t => {
  const g = match(t, ['Biter'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); g.hit()
  assert.deepEqual(g.lost(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(g.discard(1), [])
  const h = match(t, ['Barrage'], ['Tiny', 'Tiny', 'Next'], { b: ['Water Energy', 'Band'] }); h.go(); h.rest()
  assert.ok(h.lost(1).includes('Tiny')); assert.ok(!h.discard(1).includes('Tiny')); assert.equal(h.lost(1).filter(n => n === 'Tiny').length, 2)
})

test('putting a Pokemon and its attached cards in the Lost Zone is not a Knock Out', t => {
  const g = match(t, ['Cleanse'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); g.stock(0, ['Plain', 'Plain', 'Plain'], 'Prizes'); g.hit()
  assert.deepEqual(g.lost(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(g.discard(1), []); assert.equal(g.pile('Prizes').length, 3)
  assert.ok(!g.card('Small', 1)); assert.ok(g.card('Next', 1))
})

test('two Energy attached to the attacker go to the Lost Zone with its beaten foe', t => {
  const g = match(t, ['Drain'], ['Small', 'Next'], { a: ['Fire Energy', 'Fire Energy'], b: ['Water Energy', 'Band'] }); g.hit()
  assert.deepEqual(g.lost(0), ['Fire Energy', 'Fire Energy']); assert.deepEqual(g.lost(1), ['Band', 'Small', 'Water Energy']); assert.deepEqual(g.discard(0), [])
})

test('nothing hidden is named when a Pokemon goes to the Lost Zone', t => {
  const g = match(t, ['Sinker'], ['Small', 'Next'], { b: ['Water Energy', 'Band'] }); g.add(['Secret Relic'], 1, HAND); g.add(['Secret Relic'], 1, g.room.game.rules.deck!); g.hit()
  assert.ok(g.lost(1).includes('Small'))
  assert.ok(!g.log().some(line => line.includes('Secret Relic')))
  assert.ok(!JSON.stringify(g.a.got).includes('Secret Relic'))
})
