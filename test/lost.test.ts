import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { lost } from '../tools/lost.ts'

const card = (text: string) => ({ name: 'Testmon', text, hp: '70' }), words = (text: string, at = 0) => lost(card(text), at).lost.map(l => `${l.word}>${l.to}`)

test('a number, a type and a side that are kept are not reported', () => {
  const l = lost(card('[C] Try: Draw 3 cards.')); assert.ok(l.readable > 0); assert.ok(!l.lost.some(q => q.word === '3'))
  assert.deepEqual(words('[R][C] Try: 30 damage. Discard 2 [R] Energy attached to this Pokemon.').filter(w => /^(\d|\[)/.test(w)), [])
})
test('a number that the data does not hold is reported with the words around it', () => {
  // The rest are 6 because 7 were looked at, so the reading leaves the number out.
  const l = lost({ name: 'Testball', text: 'Look at the top 7 cards from your deck. Choose a Basic Pokemon or Evolution card from those cards, show it to your opponent, and put it into your hand. Put the other 6 cards back on top of your deck. Shuffle your deck afterward.' }).lost
  assert.deepEqual(l.filter(q => /\d/.test(q.word)).map(q => [q.word, q.near]), [['6', 'Put the other [6] cards back on']])
})
test('a wording that forgets something is found', () => {
  const text = '[C] Try: Draw 3 cards.', forgets = (c: { name: string; text: string }) => JSON.parse(JSON.stringify(readPokemon(c)).replace(/("do":"draw","n":)\d+/g, '$11'))
  assert.ok(lost(card(text), 0, forgets).lost.some(q => q.word === '3'))
})
test('a line that is not read, or that is small print, has nothing to compare', () => {
  assert.equal(lost(card('[C] Try: Sing a song about 3 cards.')).tried, 0)
})
test('another line of the card can be checked', () => assert.ok(!words('[C] One: 10 damage. | [C] Two: Draw 2 cards.', 1).includes('2>3')))
