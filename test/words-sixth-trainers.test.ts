import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const RUINS = "Once during each player's turn (before he or she attacks), if he or she has not played a Supporter card, that player may reveal his or her hand to his or her opponent. If that player reveals his or her hand and there is no Supporter card there, that player draws a card."
const ZONE = "Once during each player's turn (before he or she attacks), if that player has an Evolution card in his or her hand, he or she may search his or her deck for a basic Energy card, show it to his or her opponent, and put it into his or her hand. Then that player chooses an Evolution card from his or her hand, shows it to his or her opponent, and puts it into his or her deck. That player shuffles his or her deck afterward."
const GYM = "Once during each player's turn (before attacking), that player may flip a coin. If heads, that player may shuffle 1 of his or her Pokemon in play with Zeno in its name and any cards attached to it into his or her deck."
const GATE = 'A player must discard 2 cards from his or her hand in order to play a Purge Card or Big Purge card.'
const CARDS: Record<string, Record<string, string>> = {
  Gate: { Stage: 'Trainer - Stadium', Text: GATE }, 'Purge Card': { Stage: 'Trainer - Item', Text: 'Draw a card.' }, 'Big Purge': { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  Gym: { Stage: 'Trainer - Stadium', Text: GYM }, 'Zeno Pal': mon(),
  Plain: mon(), Next: mon(), Ruins: { Stage: 'Trainer - Stadium', Text: RUINS }, Zone: { Stage: 'Trainer - Stadium', Text: ZONE }, Evo: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Trinket: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, Fresh: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  'Fire Energy': { Stage: 'Energy' },
}
/** Ann's turn with the Stadium `stadium` in play. `hand` is Ann's hand, `deck` the cards left for her to draw or search. */
const start = (t: TestContext, hand: string[], deck: string[] = ['Fresh', 'Fresh', 'Fresh'], stadium = 'Ruins', inPlay = ['Plain'], coins = [true], on: { a?: string[] } = {}) => {
  const g = duel(t, CARDS, inPlay, ['Next'], on, [stadium, ...hand]), { game } = g.room; let n = 0; game.coin = () => coins[Math.min(n++, coins.length - 1)]
  game.add(0, deck.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
  g.lay(stadium); g.lines(g.a); return g
}
type G = ReturnType<typeof start>
/** Ann uses the Stadium. Each question that comes is answered: `yes` for "may", `pick` for the cards chosen. */
const use = (g: G, name: string, yes = true, pick: string[][] = []) => {
  const id = Object.values(g.data.shared).flat().find(c => g.data.prints[c.print].name === name)!.id
  g.a.do({ do: 'ability', id })
  for (let i = 0; i < 6 && g.q(g.a); i++) {
    const q = g.q(g.a)!
    if (q.cards) { const ids: string[] = []; for (const n of pick.shift() ?? []) ids.push(q.cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids }); continue }
    const c = q.choices.find(c => c.port === (yes ? 'yes' : 'no')) ?? q.choices[0]; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
}
const pile = (g: G, key: string) => g.data.seats[0].piles[key].map(c => g.data.prints[c.print].name).toSorted()
const hand = (g: G) => pile(g, HAND)
const deck = (g: G) => pile(g, g.room.game.rules.deck!)
const gone = (g: G) => pile(g, g.room.game.rules.discard!)

test('once in a turn, without a Supporter played, the player may reveal the hand and draws if it has no Supporter', t => {
  const g = start(t, ['Trinket']), before = hand(g).length; use(g, 'Ruins'); assert.equal(hand(g).length, before + 1, 'no Supporter: one card drawn')
  const sup = start(t, ['Cheer', 'Trinket']), had = hand(sup).length; use(sup, 'Ruins'); assert.equal(hand(sup).length, had, 'a Supporter in the hand: nothing drawn')
  const no = start(t, ['Trinket']), kept = hand(no).length; use(no, 'Ruins', false); assert.equal(hand(no).length, kept, 'the player may decline')
  const twice = start(t, ['Trinket']); use(twice, 'Ruins'); const got = hand(twice).length
  use(twice, 'Ruins'); assert.equal(hand(twice).length, got, 'only once in the turn')
})

test('a Supporter played this turn stops the effect', t => {
  const g = start(t, ['Cheer', 'Trinket']); g.put(g.a, 'Cheer', 1.32, -0.72, true); const had = hand(g).length
  const id = Object.values(g.data.shared).flat().find(c => g.data.prints[c.print].name === 'Ruins')!.id
  g.a.do({ do: 'ability', id }); assert.ok(!g.q(g.a), 'not offered'); assert.equal(hand(g).length, had)
})

test('an Evolution card in the hand lets the basic Energy come in and an Evolution card go back to the deck', t => {
  const g = start(t, ['Evo', 'Trinket'], ['Fire Energy', 'Fresh'], 'Zone'), before = deck(g).length
  use(g, 'Zone', true, [['Fire Energy'], ['Evo']])
  assert.ok(hand(g).includes('Fire Energy'), 'the basic Energy is in the hand'); assert.ok(!hand(g).includes('Evo'), 'the Evolution card went')
  assert.equal(deck(g).length, before - 1 + 1, 'the deck holds the Evolution card and no Energy')
  assert.ok(deck(g).includes('Evo'), 'the Evolution card is in the deck again')
})

test('nothing is put back when no basic Energy was found, or when the player declines', t => {
  const none = start(t, ['Evo'], ['Fresh'], 'Zone'); use(none, 'Zone', true, [[]]); assert.ok(hand(none).includes('Evo'), 'no basic Energy: the second part is not done'); assert.ok(!deck(none).includes('Evo'))
  const no = start(t, ['Evo'], ['Fire Energy'], 'Zone'); use(no, 'Zone', false); assert.ok(hand(no).includes('Evo')); assert.deepEqual(hand(no).filter(n => n === 'Fire Energy'), [])
})

test('without an Evolution card in the hand the Stadium is not used', t => {
  const g = start(t, ['Trinket'], ['Fire Energy'], 'Zone'); const id = Object.values(g.data.shared).flat().find(c => g.data.prints[c.print].name === 'Zone')!.id
  g.a.do({ do: 'ability', id }); assert.ok(!g.q(g.a), 'not offered'); assert.deepEqual(hand(g).filter(n => n === 'Fire Energy'), [])
})

test('the Stadium shuffles a Pokemon with the title in its name and what is attached to it into the deck, on heads only', t => {
  const heads = start(t, [], ['Fresh'], 'Gym', ['Zeno Pal'], [true], { a: ['Fire Energy'] }), before = deck(heads).length; use(heads, 'Gym', true, [['Zeno Pal']])
    assert.ok(deck(heads).includes('Zeno Pal'), 'the Pokemon is shuffled in'); assert.ok(deck(heads).includes('Fire Energy'), 'with the Energy attached to it'); assert.equal(deck(heads).length, before + 2)
  const tails = start(t, [], ['Fresh'], 'Gym', ['Zeno Pal'], [false], { a: ['Fire Energy'] }); use(tails, 'Gym'); assert.ok(!deck(tails).includes('Zeno Pal'), 'tails: nothing')
  const bench = start(t, [], ['Fresh'], 'Gym', ['Plain', 'Zeno Pal']); use(bench, 'Gym', true, [['Zeno Pal']]); assert.ok(deck(bench).includes('Zeno Pal'), 'a Benched one counts too')
  const none = start(t, [], ['Fresh'], 'Gym', ['Plain'], [true]); use(none, 'Gym', true, [[]]); assert.ok(!deck(none).includes('Plain'), 'only the titled Pokemon')
})

test('a player discards 2 cards from the hand first to play a named card, and the card itself is not one of them', t => {
  const g = start(t, ['Purge Card', 'Trinket', 'Fresh', 'Fresh'], ['Fresh'], 'Gate'), before = hand(g).length
  g.put(g.a, 'Purge Card', 1.32, -0.72, true); const q = g.q(g.a); assert.ok(q?.cards, 'the player chooses what to discard')
  assert.ok(!q!.cards!.some(c => c.front.name === 'Purge Card'), 'the card played is not offered'); g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: q!.cards!.filter(c => c.ok && c.front.name !== 'Purge Card').slice(0, 2).map(c => c.id) })
  assert.equal(hand(g).length, before - 3 + 1, 'two discarded, the card played and its draw'); assert.ok(!hand(g).includes('Purge Card'))
  const exact = start(t, ['Purge Card', 'Trinket', 'Fresh'], ['Fresh'], 'Gate'); exact.put(exact.a, 'Purge Card', 1.32, -0.72, true); assert.deepEqual(hand(exact), ['Fresh'], 'the two others go without a choice, and the card drawn is the one left'); assert.deepEqual(gone(exact), ['Fresh', 'Purge Card', 'Trinket'])
  const short = start(t, ['Purge Card'], ['Fresh'], 'Gate'); short.put(short.a, 'Purge Card', 1.32, -0.72, true); assert.deepEqual(gone(short), [], 'not enough cards: nothing is discarded'); assert.deepEqual(deck(short), ['Fresh'], 'and nothing is drawn'); assert.ok(!short.q(short.a), 'nothing is asked')
  const other = start(t, ['Trinket', 'Fresh'], ['Fresh'], 'Gate'); other.put(other.a, 'Trinket', 1.32, -0.72, true); assert.ok(!other.q(other.a), 'other cards cost nothing extra')
})
