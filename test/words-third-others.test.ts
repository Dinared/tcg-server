import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const cards = {
  Plain: mon(), Mate: mon(), Filler: { Stage: 'Trainer - Item', Text: '' },
  Rocketeer: { Stage: 'Trainer - Supporter', Text: "Flip a coin. If heads, search your deck for any card and put it into your hand. Shuffle your deck afterward. If tails, you can't play Trainer cards until the end of your next turn." },
  Draw: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  'Dealer Roe': { Stage: 'Trainer - Supporter', Text: 'Each player either draws or discard cards until they have 5 cards in their hand. (Your opponent does this first.)' },
}

test('each player with more than 5 cards discards down to 5, and each with fewer draws up to 5', t => {
  const g = match(t, cards, ['Plain'], ['Plain'], {}, ['Dealer Roe', ...Array<string>(6).fill('Filler')])
  g.room.game.add(1, Array.from({ length: 10 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), 'Deck', 'x')
  g.room.game.add(1, Array.from({ length: 2 }, () => ({ plugin: 'pokemon', name: 'Filler', set: '', faces: ['x'], fields: cards.Filler })), HAND, 'x')
  g.put(g.a, 'Dealer Roe', 1.32, -0.72, true)
  const q = g.q()
  assert.ok(q?.cards, 'Ann chooses the card to discard')
  g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards.find(c => c.ok)!.id] })
  assert.equal(g.a.hand().length, 5)
  assert.equal(g.b.hand().length, 5)
})

test('the draw-or-discard wording reads as a draw up to and a discard down to, the opponent first', () => {
  const [line] = readPokemon({ name: 'Dealer Roe', hp: '', text: cards['Dealer Roe'].Text })
  assert.equal(line.kind, 'play')
  assert.deepEqual(line.steps, [
    { do: 'by', who: 'opponent', steps: [{ do: 'draw up to', n: 5 }, { do: 'discard down', to: 5 }] },
    { do: 'draw up to', n: 5 }, { do: 'discard down', to: 5 },
  ])
})

test('a Pokemon Tool in the form of an attached card that keeps Energy on a Pokemon with a name reads as cards that stay', () => {
  const [line] = readPokemon({ name: 'Protector', hp: '', text: "Attach Protector to 1 of your Pokemon with Ruby in its name. Energy cards attached to that Pokemon can't be removed by your opponent's attacks or Trainer cards. (This doesn't stop the rest of the attack or Trainer card from working normally.)" })
  assert.equal(line.kind, 'several')
  assert.deepEqual(line.parts[0], { kind: 'only', of: [{ is: 'pokemon', titled: 'Ruby' }] })
  assert.deepEqual(line.parts[1], { kind: 'always', effect: { rule: 'cards stay', on: { who: 'attached' }, of: [{ is: 'energy' }], leave: true, attack: true, from: [{ is: 'trainer' }], foe: true } })
})

test('a stadium that makes Weakness ignored reads as hits through, for one kind on another with a name', () => {
  const [line] = readPokemon({ name: 'Gate', hp: '', text: 'Ignore Weakness when a [W] Pokemon does damage to a Pokemon with Quill in its name.' })
  assert.deepEqual(line, { kind: 'always', effect: { rule: 'hits through', on: { side: 'both', type: 'W' }, what: ['weakness'], to: { side: 'both', titled: 'Quill' } } })
})

test('a Trainer whose only sentence ends in an exclamation mark reads as shuffling the deck', () => {
  const [line] = readPokemon({ name: 'Mixer', hp: '', text: 'Shuffle your deck!' })
  assert.deepEqual(line, { kind: 'play', steps: [{ do: 'shuffle', who: 'you' }] })
})

test('a stadium that adds damage to the Defending Pokemon-EX reads with that tag as the target', () => {
  const [line] = readPokemon({ name: 'Arena', hp: '', text: "The attacks of each [F] Pokemon in play (both yours and your opponent's) do 20 more damage to the Defending Pokemon-EX (before applying Weakness and Resistance)." })
  assert.deepEqual(line, { kind: 'always', effect: { rule: 'deals more', on: { side: 'both', type: 'F' }, n: 20, to: { side: 'opponent', at: 'active', tag: 'EX' } } })
})

test('an Energy that provides every type once at a time and puts a counter on its Pokemon when attached from the hand', () => {
  const [line] = readPokemon({ name: 'Prism Energy', hp: '', text: 'Attach Prism Energy to 1 of your Pokemon. While in play, Prism Energy provides every type of Energy but provides only 1 Energy at a time. (Has no effect other than providing Energy.) When you attach this card from your hand to 1 of your Pokemon, put 1 damage counter on that Pokemon. (While not in play, Prism Energy counts as [C] Energy.)' })
  assert.equal(line.kind, 'several')
  const [, provides, attached] = line.kind === 'several' ? line.parts : []
  assert.deepEqual(provides, { kind: 'provides', units: ['*'] })
  assert.deepEqual(attached, { kind: 'attached', steps: [{ do: 'counters', n: 1, on: { who: 'this' } }] })
})

test('after tails, a Trainer that stops you from playing Trainer cards until your next turn stops your own Trainer cards', t => {
  const g = match(t, cards, ['Plain'], ['Plain'], {}, ['Rocketeer', 'Draw'])
  g.room.game.coin = () => false
  g.put(g.a, 'Rocketeer', 1.32, -0.72, true)
  g.put(g.a, 'Draw', 1.32, -0.72, true)
  assert.match(g.said()!, /Rocketeer keeps you from playing Draw/)
  assert.ok(g.a.hand().some(c => c.front.name === 'Draw'))
})

test('after heads, the same Trainer does not stop you from playing Trainer cards', t => {
  const g = match(t, cards, ['Plain'], ['Plain'], {}, ['Rocketeer', 'Draw'])
  g.room.game.coin = () => true
  g.put(g.a, 'Rocketeer', 1.32, -0.72, true)
  g.put(g.a, 'Draw', 1.32, -0.72, true)
  assert.ok(!g.a.hand().some(c => c.front.name === 'Draw'))
})
