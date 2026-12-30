import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: '[C] Tap: 10 damage.' }
const cards: Record<string, Record<string, string>> = {
  Plain: mon, Pebble: mon, Secret: mon, Drawn: mon, Other: mon, 'Fire Energy': { Stage: 'Energy - Basic', Type: 'Fire' }, 'Water Energy': { Stage: 'Energy - Basic', Type: 'Water' },
  Remedy: { Stage: 'Trainer - Item', Text: "Heal 80 damage from 1 of your Pokemon. This card can't be put into your hand or deck from the discard pile." },
  ShuffleItems: { Stage: 'Trainer - Item', Text: 'Shuffle all Item cards from your discard pile into your deck.' },
  FindItems: { Stage: 'Trainer - Item', Text: 'Choose 3 Item cards from your discard pile (if there are fewer Item cards than choose, take all of them), show them to your opponent, and put them into your hand.' },
  Helper: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' },
  Sniff: { Stage: 'Trainer - Item', Text: "Choose a random card from your opponent's hand. Your opponent reveals that card. If it's a Pokemon card, discard it." },
  Big: { ...mon, Stage: 'Stage 2 - Pebble' },
  DrawIf: { Stage: 'Trainer - Item', Text: "Draw a card. If you don't have any Stage 2 Evolved Pokemon in play, draw 1 more cards." },
  MillField: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, that player may discard 2 cards from the top of their deck. If a player discarded any Item cards in this way, they put those Item cards into their hand." },
  Exchange: { Stage: 'Trainer - Item', Text: "Each player switches their Active Pokemon with 1 of their Benched Pokemon. Your opponent switches first. (If a player does not have a Benched Pokemon, they don't switch Pokemon.)" },
  Recover: { Stage: 'Trainer - Item', Text: 'Choose 3 basic Energy cards from your discard pile (if there are fewer basic Energy cards than choose, take all of them), show them to your opponent, and put them into your hand.' },
  Recycle: { Stage: 'Trainer - Item', Text: 'Count the number of cards in your discard pile and shuffle them into your deck. Then, discard that many cards from the top of your deck.' },
  Randomize: { Stage: 'Trainer - Item', Text: "Flip a coin. If heads, choose up to 2 cards at random from your opponent's hand (don't look at them). Your opponent shuffles those cards into their deck." },
  KindGuess: { Stage: 'Trainer - Item', Text: 'Put a card from your hand face down in front of you. Your opponent guesses whether it is an Energy card, a Trainer card, or a Pokemon (Basic or Evolution) card. Flip the card over. If your opponent guessed right, they draw 3 cards. If your opponent guessed wrong, you draw 3 cards. Either way, return the card to your hand.' },
  HpGuess: { Stage: 'Trainer - Item', Text: "Tell your opponent the name of a Pokemon in your hand and put that Pokemon face down in front of you. Your opponent guesses that Pokemon's HP, and then you reveal it. If your opponent guessed right, they draw 3 cards. If they guessed wrong, you draw 3 cards. Then, return the Pokemon to your hand." },
}
function setup(t: TestContext, card: string, hand: string[]) {
  const g = duel(t, cards, ['Plain'], ['Plain'], {}, [card, ...hand]), { game } = g.room
  const add = (names: string[], seat: number) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), game.rules.deck!, 'x')
  add(['Drawn', 'Other'], 0); add(['Drawn', 'Other'], 1)
  const handOf = (seat: number) => (g.data.seats[seat].piles[HAND] ?? []).map(c => g.data.prints[c.print].name).sort()
  const play = () => g.put(g.a, card, 1.32, -0.72, true)
  const choose = (name: string) => { const q = g.q(g.a); assert.ok(q?.cards); const c = q.cards.find(c => c.ok && c.front.name === name); assert.ok(c); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] }) }
  const guess = (n: number) => { const q = g.q(g.b); assert.ok(q); g.b.do({ do: 'answer', step: q.step, port: 'guess', value: n }) }
  return { ...g, play, choose, guess, handOf }
}

test('a hidden hand card is guessed by the opponent, then revealed and returned', t => {
  const g = setup(t, 'KindGuess', ['Secret', 'Pebble']); g.play(); g.choose('Secret')
  const q = g.q(g.b); assert.ok(q); assert.doesNotMatch(JSON.stringify(q), /Secret|Pebble/); assert.deepEqual(q.choices.map(c => c.label), ['Pokemon', 'Trainer', 'Energy'])
  g.guess(0); assert.deepEqual(g.handOf(1), ['Drawn', 'Other']); assert.deepEqual(g.handOf(0), ['Pebble', 'Secret'])
  const h = setup(t, 'KindGuess', ['Secret']); h.play(); h.choose('Secret'); h.guess(2)
  assert.deepEqual(h.handOf(0), ['Drawn', 'Other', 'Secret']); assert.deepEqual(h.handOf(1), [])
})

test('HP guessing names the selected Pokemon and handles a wrong guess and an empty pool', t => {
  const g = setup(t, 'HpGuess', ['Secret']); g.play(); g.choose('Secret'); const q = g.q(g.b); assert.ok(q); assert.match(JSON.stringify(q), /Secret/); g.guess(18)
  assert.deepEqual(g.handOf(0), ['Drawn', 'Other', 'Secret']); assert.deepEqual(g.handOf(1), [])
  const h = setup(t, 'HpGuess', ['Pebble']); h.play(); h.choose('Pebble'); h.guess(19); assert.deepEqual(h.handOf(1), ['Drawn', 'Other']); assert.deepEqual(h.handOf(0), ['Pebble'])
  const empty = setup(t, 'HpGuess', []); empty.play(); assert.ok(!empty.q(empty.a)); assert.ok(!empty.q(empty.b)); assert.deepEqual(empty.handOf(0), []); assert.deepEqual(empty.handOf(1), [])
})


test('shuffling a discard pile mills exactly the number of cards shuffled', t => {
  const g = setup(t, 'Recycle', []), { game } = g.room
  game.add(0, ['Secret', 'Pebble'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), game.rules.discard!, 'x')
  g.play()
  assert.equal(g.data.seats[0].piles[game.rules.discard!].length, 3) // includes the played Item
  assert.equal(g.data.seats[0].piles[game.rules.deck!].length, 2)
})

test('random hand cards are shuffled without exposing their names, and zero can be chosen', t => {
  for (const n of [0, 2]) {
    const g = setup(t, 'Randomize', []), { game } = g.room
    game.coin = () => true
    game.add(1, ['Secret', 'Pebble'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), HAND, 'x')
    g.lines(g.a); g.play(); const q = g.q(g.a); assert.ok(q); assert.doesNotMatch(JSON.stringify(q), /Secret|Pebble/)
    g.a.do({ do: 'answer', step: q.step, port: 'n', value: n })
    assert.equal(g.handOf(1).length, 2 - n)
    const logs = g.a.got.flatMap(m => m.t === 'log' ? m.lines : []).map(l => `${l.name} ${l.text}`).join('\n')
    assert.doesNotMatch(logs, /Secret|Pebble/)
  }
})


test('recovery takes all eligible cards when fewer than the requested number exist', t => {
  const g = setup(t, 'Recover', []), { game } = g.room
  game.add(0, ['Fire Energy', 'Water Energy', 'Secret'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), game.rules.discard!, 'x')
  g.play(); assert.deepEqual(g.handOf(0), ['Fire Energy', 'Water Energy'])
})

test('random selection does nothing on tails or when the opposing hand is empty', t => {
  const tails = setup(t, 'Randomize', []), { game } = tails.room
  game.coin = () => false
  game.add(1, [{ plugin: 'pokemon', name: 'Secret', set: '', faces: ['x'], fields: cards.Secret }], HAND, 'x')
  tails.play(); assert.ok(!tails.q(tails.a)); assert.deepEqual(tails.handOf(1), ['Secret'])
  const empty = setup(t, 'Randomize', []); empty.room.game.coin = () => true; empty.play(); assert.ok(!empty.q(empty.a)); assert.deepEqual(empty.handOf(1), [])
})


test('both players switch in order, and an empty Bench is skipped', t => {
  const g = duel(t, cards, ['Plain', 'Secret', 'Pebble'], ['Plain', 'Secret', 'Pebble'], {}, ['Exchange'])
  g.put(g.a, 'Exchange', 1.32, -0.72, true)
  let q = g.q(g.b); assert.ok(q?.cards); let c = q.cards.find(c => c.ok && c.front.name === 'Pebble'); assert.ok(c); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] })
  q = g.q(g.a); assert.ok(q?.cards); c = q.cards.find(c => c.ok && c.front.name === 'Secret'); assert.ok(c); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] })
  assert.equal(g.slot('Pebble', 1), 'active'); assert.equal(g.slot('Secret', 0), 'active')
  const h = duel(t, cards, ['Plain', 'Secret'], ['Plain'], {}, ['Exchange']); h.put(h.a, 'Exchange', 1.32, -0.72, true)
  assert.equal(h.slot('Secret', 0), 'active'); assert.equal(h.slot('Plain', 1), 'active')
})


test('a stadium returns only Items milled by the player using it', t => {
  for (const seat of [0, 1]) {
    const g = duel(t, cards, ['Plain'], ['Plain'], {}, ['MillField']), { game } = g.room
    g.lay('MillField'); const v = seat ? g.b : g.a; if (seat) g.data.turn.seat = 1
    const add = (names: string[], zone: string) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), zone, 'x')
    add(['Recover'], game.rules.discard!); add(['Secret', 'Randomize'], game.rules.deck!)
    const id = Object.values(g.data.shared).flat()[0].id; v.do({ do: 'ability', id })
    let q = g.q(v); assert.ok(q); if (q.choices[0]?.port === 'power') { const c = q.choices.find(c => c.label.startsWith('Use it')); assert.ok(c); v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }); q = g.q(v)! }
    if (q) { const yes = q.choices.find(c => c.port === 'yes'); assert.ok(yes); v.do({ do: 'answer', step: q.step, port: yes.port }) }
    const names = (zone: string) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name).sort()
    assert.deepEqual(names(HAND), ['Randomize']); assert.deepEqual(names(game.rules.discard!), ['Recover', 'Secret'])
  }
})


test('extra drawing depends on the Pokemon in play', t => {
  for (const stage2 of [false, true]) {
    const g = duel(t, cards, stage2 ? ['Plain', 'Big'] : ['Plain'], ['Plain'], {}, ['DrawIf']), { game } = g.room
    game.add(0, ['Secret', 'Pebble'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), game.rules.deck!, 'x')
    g.put(g.a, 'DrawIf', 1.32, -0.72, true)
    assert.equal(g.data.seats[0].piles[HAND].length, stage2 ? 1 : 2)
  }
})


test('a random revealed card is discarded only when it matches', t => {
  for (const [name, gone] of [['Secret', true], ['Helper', false]] as const) {
    const g = setup(t, 'Sniff', []), { game } = g.room
    game.add(1, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] }], HAND, 'x')
    g.lines(g.a); g.play(); assert.deepEqual(g.handOf(1), gone ? [] : [name])
    assert.equal((g.data.seats[1].piles[game.rules.discard!] ?? []).some(c => g.data.prints[c.print].name === name), gone)
    const logs = g.a.got.flatMap(m => m.t === 'log' ? m.lines : []).map(l => `${l.name} ${l.text}`).join('\n'); assert.match(logs, new RegExp(name))
  }
  const empty = setup(t, 'Sniff', []); empty.play(); assert.ok(!empty.q(empty.a)); assert.deepEqual(empty.handOf(1), [])
})


test('a healing Item remains in the discard pile when cards are recovered or shuffled', t => {
  const g = duel(t, cards, ['Plain'], ['Plain'], {}, ['Remedy', 'FindItems', 'ShuffleItems']), { game } = g.room
  g.card('Plain').counters.white = 10
  g.put(g.a, 'Remedy', 1.32, -0.72, true); if (g.q()?.cards) g.pick('Plain'); assert.equal(g.card('Plain').counters.white, 2)
  game.add(0, [{ plugin: 'pokemon', name: 'Randomize', set: '', faces: ['x'], fields: cards.Randomize }], game.rules.discard!, 'x')
  g.put(g.a, 'FindItems', 1.32, -0.72, true)
  const names = (zone: string) => (g.data.seats[0].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  assert.ok(names(game.rules.discard!).includes('Remedy')); assert.ok(!names(HAND).includes('Remedy')); assert.ok(names(HAND).includes('Randomize'))
  game.add(0, [{ plugin: 'pokemon', name: 'Randomize', set: '', faces: ['x'], fields: cards.Randomize }], game.rules.discard!, 'x')
  g.put(g.a, 'ShuffleItems', 1.32, -0.72, true)
  assert.ok(names(game.rules.discard!).includes('Remedy')); assert.ok(!names(game.rules.deck!).includes('Remedy')); assert.ok(names(game.rules.deck!).includes('Randomize'))
})
