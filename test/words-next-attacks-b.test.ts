import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Next: mon(), Root: mon(), 'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Small: mon(undefined, { HP: '20' }), Sixty: mon(undefined, { HP: '60' }),
  Rimmer: mon('[C] Rimmer: Draw a card for each of your Pokemon in play that has a Retreat Cost of exactly 4.', { 'Retreat Cost': '4' }),
  Four: mon('', { 'Retreat Cost': '4' }), Two: mon('', { 'Retreat Cost': '2' }),
  Halve: mon("[C] Halve: Put damage counters on your opponent's Active Pokemon until its remaining HP is halved, rounded down.", { HP: '200' }),
  Filler: mon(),
}

test('draw counts only the Pokemon in play with that exact Retreat Cost', t => {
  const g = match(t, cards, ['Rimmer', 'Four', 'Two'], ['Plain'], { a: ['Fire Energy'] })
  for (const seat of [0, 1]) g.room.game.add(seat, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')
  const before = g.a.hand().filter(c => c.front.name === 'Filler').length
  g.hit()
  assert.equal(g.a.hand().filter(c => c.front.name === 'Filler').length - before, 2)
})

test('counters bring the opponent Active Pokemon to half its remaining HP, rounded down', t => {
  for (const [hp, counters] of [['Small', 1], ['Sixty', 3]] as const) {
    const g = match(t, { ...cards, Plain: mon(undefined, { HP: hp === 'Small' ? '20' : '60' }) }, ['Halve'], ['Plain'], { a: ['Fire Energy'] })
    g.hit()
    assert.equal(g.harm('Plain'), counters * 10)
  }
})

test('the halving wording reads as counters until the remaining HP is halved', () => {
  const [line] = readPokemon({ name: 'Halver', hp: '200', text: "[C] Halve: Put damage counters on your opponent's Active Pokemon until its remaining HP is halved, rounded down." })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps.map(s => s.do), ['counters'])
})

test('a Retreat Cost of exactly a number reads as a condition on Pokemon in play', () => {
  const [line] = readPokemon({ name: 'Drawer', hp: '60', text: '[C] Draw: Draw a card for each of your Pokemon in play that has a Retreat Cost of exactly 3.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [{ do: 'draw', n: { each: 1, per: { count: 'pokemon', which: { side: 'you', fare: 3 } } } }])
})

test('a Pokemon type can be named in words, for counts and tests', () => {
  const [bench] = readPokemon({ name: 'Sparker', hp: '60', text: '[C] Bolt: 20+ damage. This attack does 20 more damage for each of your Benched Lightning Pokemon.' })
  assert.equal(bench.kind, 'attack')
  assert.deepEqual(bench.steps, [{ do: 'more', n: { each: 20, per: { count: 'pokemon', which: { side: 'you', at: 'bench', type: 'L' } } } }])
  const [test] = readPokemon({ name: 'Sparker', hp: '60', text: '[C] Zap: 20 damage. If you have any Lightning Pokemon on your Bench, draw a card.' })
  assert.equal(test.kind, 'attack')
  assert.deepEqual(test.steps, [{ do: 'if', test: { inPlay: 1, of: { type: 'L' }, bench: true }, steps: [{ do: 'draw', n: 1 }] }])
})

test('two more damage amounts after a coin add up for heads', () => {
  const [line] = readPokemon({ name: 'Splasher', hp: '60', text: '[C] Splash: 20+ damage. Flip a coin. If heads, this attack does 20 more damage plus 10 more damage.' })
  assert.equal(line.kind, 'attack')
  assert.deepEqual(line.steps, [{ do: 'flip', coins: 1 }, { do: 'if', test: { coins: 'heads' }, steps: [{ do: 'more', n: 30 }] }])
})

test('putting a Pokemon and its cards in your hand reads with either wording', () => {
  for (const text of ['[C] Back: Return 1 of your Pokemon and all cards attached to it in your hand.', '[C] Back: Put 1 of your Pokemon and all cards attached to it into your hand.', '[C] Back: Return 1 of your Pokemon and all cards attached to it to your hand.']) {
    const [line] = readPokemon({ name: 'Back', hp: '60', text })
    assert.equal(line.kind, 'attack', text)
    assert.deepEqual(line.steps, [{ do: 'pick up', take: { side: 'you', pick: 1 }, to: { zone: 'hand', who: 'you' } }])
  }
})

test('more damage that depends on a test on the Bench reads with or without a damage base', () => {
  for (const text of ['[C] Bolt: 10+ damage. Does 20 more damage if you have any Lightning Pokemon on your Bench.', '[C] Bolt: 10 damage. This attack does 20 more damage if you have any Lightning Pokemon on your Bench.']) {
    const [line] = readPokemon({ name: 'Bolt', hp: '60', text })
    assert.equal(line.kind, 'attack', text)
    assert.deepEqual(line.steps, [{ do: 'if', test: { inPlay: 1, of: { type: 'L' }, bench: true }, steps: [{ do: 'more', n: 20 }] }])
  }
})

test('the worked example of the halving wording must agree with it', () => {
  const text = (k: number) => `[C] Halve: Put damage counters on your opponent's Active Pokemon until its remaining HP is halved, rounded down. (If your opponent's Active Pokemon has 30 HP remaining, put ${k} damage counters on it.)`
  const [right] = readPokemon({ name: 'Halver', hp: '200', text: text(2) })
  assert.equal(right.kind, 'attack')
  assert.deepEqual(right.steps.map(s => s.do), ['counters'])
  assert.equal(readPokemon({ name: 'Halver', hp: '200', text: text(3) })[0].kind, 'manual')
})
