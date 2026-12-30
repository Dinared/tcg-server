import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driven, mon } from './driven.ts'

const match = driven({
  Plain: mon(), 'Fire Energy': { Stage: 'Energy' }, Sprite: mon(), Hitter: mon('[C] Smack: 190 damage.'),
  Spite: mon('Ability: Spite. When this Pokemon is Knocked Out, search your deck for up to 2 Sprite and put them onto your Bench. Then, shuffle your deck. | [C] Crash: 10 damage. This Pokemon does 60 damage to itself.', { HP: '60' }),
  Proud: mon("Ability: Pride. If this Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, search your deck for up to 2 Sprite and put them onto your Bench. Then, shuffle your deck.", { HP: '60' }),
})
const deck = ['Sprite', 'Sprite', 'Plain']

test('an Ability for being Knocked Out in any way works for Poison, and for an own attack', t => {
  const g = match(t, ['Spite', 'Plain'], ['Plain'], { deck }); const c = g.card('Spite'); c.counters.white = 5; c.counters.blue = 1; g.pass(); g.settle()
  assert.equal(g.card('Spite'), undefined); assert.equal(g.card('Sprite') !== undefined, true); assert.equal(g.data.turn.seat, 1)
  const h = match(t, ['Spite', 'Plain'], ['Plain'], { a: ['Fire Energy'], deck }); h.attack('Crash'); h.settle(); assert.equal(h.card('Spite'), undefined); assert.ok(h.card('Sprite')); assert.equal(h.data.turn.seat, 1)
})

test('it works once for an attack of the opponent', t => {
  const g = match(t, ['Spite', 'Plain'], ['Hitter'], { b: ['Fire Energy'], deck }); g.pass(); g.attack('Smack', 1); let asked = 0; g.settle((text, seat) => { if (seat === 0 && /Sprite|deck/i.test(text)) asked++; return undefined })
  assert.equal(g.card('Spite'), undefined); assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Sprite').length, 1); assert.ok(asked <= 1)
})

test('one that needs damage from an attack does nothing for Poison', t => {
  const g = match(t, ['Proud', 'Plain'], ['Plain'], { deck }); const c = g.card('Proud'); c.counters.white = 5; c.counters.blue = 1; g.pass(); g.settle(); assert.equal(g.card('Proud'), undefined); assert.equal(g.card('Sprite'), undefined)
})
