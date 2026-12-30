import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const RUINS = "Once during each player's turn (before he or she attacks), if he or she has not played a Supporter card, that player may reveal his or her hand to his or her opponent. If that player reveals his or her hand and there is no Supporter card there, that player draws a card."
const ZONE = "Once during each player's turn (before he or she attacks), if that player has an Evolution card in his or her hand, he or she may search his or her deck for a basic Energy card, show it to his or her opponent, and put it into his or her hand. Then that player chooses an Evolution card from his or her hand, shows it to his or her opponent, and puts it into his or her deck. That player shuffles his or her deck afterward."
const GYM = "Once during each player's turn (before attacking), that player may flip a coin. If heads, that player may shuffle 1 of his or her Pokemon in play with Zeno in its name and any cards attached to it into his or her deck."
const PSY = "Flip a coin. If heads, choose a Trainer card in your opponent's discard pile that isn't put in play (like PlusPower or Mysterious Fossil). You may use that card as if it were in your hand, if you do everything required in order to play that card (like discarding cards). The card stays in your opponent's discard pile."
const NARROW = 'No player may have more than 4 Pokemon on his or her Bench. When this card is played, if a player has 5 Pokemon on his or her Bench, that player chooses 1 of them and returns it and all cards attached to it to his or her hand. (If both players have to return a Pokemon, your opponent returns a Pokemon first.)'
const GROVE = "Once during each player's turn (before attacking), if that player's Bench isn't full, that player flips a coin. If heads, that player shows his or her opponent a basic Energy card from his or her hand. Then, that player searches his or her deck for a Basic Pokemon card of the same type (color) as the revealed Energy card and puts it onto his or her Bench. The player shuffles his or her deck afterward."
const GATE = 'A player must discard 2 cards from his or her hand in order to play a Purge Card or Big Purge card.'
const CARDS: Record<string, Record<string, string>> = {
  Gate: { Stage: 'Trainer - Stadium', Text: GATE }, Psy: { Stage: 'Trainer - Item', Text: PSY }, Cheer2: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Narrow: { Stage: 'Trainer - Stadium', Text: NARROW }, 'Purge Card': { Stage: 'Trainer - Item', Text: 'Draw a card.' }, 'Big Purge': { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  Gym: { Stage: 'Trainer - Stadium', Text: GYM }, 'Zeno Pal': mon(),
  Plain: mon(), Next: mon(), Ruins: { Stage: 'Trainer - Stadium', Text: RUINS }, Zone: { Stage: 'Trainer - Stadium', Text: ZONE }, Evo: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Cheer: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Trinket: { Stage: 'Trainer - Item', Text: 'Draw a card.' }, Fresh: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  'Fire Energy': { Stage: 'Energy' }, Dicey: { Stage: 'Trainer - Item', Text: 'Flip a coin. If tails, do 10 damage to your Active Pokemon. If heads, your opponent flips a coin. If tails, your opponent does 10 damage to his or her Active Pokemon. If heads, you flip a coin. Keep doing this until a player gets tails.' }, Huer: mon('[C] Hue Pair: Choose a basic Energy card in your hand and show it to your opponent. Then, search your deck for a Basic Pokemon or Evolution card of that Energy type, show it to your opponent, and put it into your hand. Shuffle your deck afterward.'), Grove: { Stage: 'Trainer - Stadium', Text: GROVE }, 'Water Energy': { Stage: 'Energy' }, Wet: mon(undefined, { Type: 'Water' }), Blaze: mon(), 'Long Drill': { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards. As long as Long Drill is next to your Active Pokemon, each of your Active Pokemon\'s attacks does 10 more damage to the Active Pokemon (before applying Weakness and Resistance).' }, Star: { Stage: 'Trainer - Pokemon Tool', Text: 'At any time between turns, if the Pokemon this card is attached to is Benched and has 2 or more damage counters on it, search your deck for an Evolution card that Pokemon evolves into and put it on top of that Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward. Then, discard this card.' }, Grown: { Stage: 'Stage 1 - Next' },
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

test('a full Bench gives up the Pokemon chosen to the hand, the opponent first, with what is attached to them', t => {
  const five = Array<string>(6).fill('Plain')
  const g = duel(t, CARDS, five, five, { a: ['Fire Energy'] }, ['Narrow', 'Fire Energy', 'Fire Energy']), table = g.data.table
  const benchOf = (seat: number) => table.filter(c => c.zone === 'table' && c.holder === seat && g.data.prints[c.print].name === 'Plain' && c.id !== g.card('Plain', seat)!.id)
  const energy = g.a.hand().find(c => c.front.name === 'Fire Energy')!, tied = benchOf(0)[0]
  g.a.do({ do: 'attach', ids: [energy.id], to: tied.id }); const onIt = () => g.data.table.find(c => c.on === tied.id && g.data.prints[c.print].name === 'Fire Energy'); assert.ok(onIt(), 'the Energy is on the Bench Pokemon')
  const hands = (seat: number) => g.data.seats[seat].piles[HAND].filter(c => g.data.prints[c.print].name === 'Plain').length
  const inHand = () => g.data.seats[0].piles[HAND].filter(c => g.data.prints[c.print].name === 'Fire Energy').length
  const before = [hands(0), hands(1)], held = inHand()
  g.lay('Narrow')
  const bob = g.q(g.b); assert.ok(bob?.cards, 'Bob is asked first'); assert.ok(!g.q(g.a), 'Ann waits')
  g.b.do({ do: 'answer', step: bob.step, port: 'pick', ids: [bob.cards!.find(c => c.ok)!.id] })
  const ann = g.q(g.a); assert.ok(ann?.cards, 'then Ann')
  g.a.do({ do: 'answer', step: ann.step, port: 'pick', ids: [tied.id] })
  assert.equal(benchOf(0).length, 4, 'Ann has four on the Bench'); assert.equal(benchOf(1).length, 4, 'Bob has four on the Bench')
  assert.equal(hands(0), before[0] + 1, 'Ann has the Pokemon back in the hand'); assert.equal(hands(1), before[1] + 1, 'Bob has one too')
  assert.equal(onIt(), undefined, 'and the Energy attached to it went with it'); assert.equal(inHand(), held + 1, 'the Energy is in the hand')
})

test('only a player with a full Bench is asked, and nobody at four', t => {
  const ann = duel(t, CARDS, Array<string>(6).fill('Plain'), Array<string>(4).fill('Plain'), {}, ['Narrow']); ann.lay('Narrow')
  assert.ok(!ann.q(ann.b), 'Bob has four, nothing to return'); assert.ok(ann.q(ann.a)?.cards, 'Ann chooses')
  const four = duel(t, CARDS, Array<string>(5).fill('Plain'), Array<string>(5).fill('Plain'), {}, ['Narrow']); four.lay('Narrow')
  assert.ok(!four.q(four.a) && !four.q(four.b), 'five on the Bench is fine when the Gym is not in play yet, four each is allowed')
})

test('heads lets the player use an Item of the opponent discard pile, which stays there, and tails or a refusal does nothing', t => {
  const play = (heads: boolean, yes = true) => {
    const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Psy']), { game } = g.room; game.coin = () => heads
    game.add(1, ['Trinket', 'Cheer2'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.discard!, 'x')
    game.add(0, ['Fresh'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
    const bobDiscard = () => g.data.seats[1].piles[game.rules.discard!].map(c => g.data.prints[c.print].name).toSorted()
    const hand0 = g.data.seats[0].piles[HAND].length
    g.put(g.a, 'Psy', 1.32, -0.72, true)
    for (let i = 0; i < 4 && g.q(g.a); i++) { const q = g.q(g.a)!; if (q.cards) { assert.ok(!q.cards.some(c => c.front.name === 'Cheer2'), 'a Supporter is not put in play, so it is not offered'); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards.find(c => c.ok && c.front.name === 'Trinket')!.id] }); continue } const c = q.choices.find(c => c.port === (yes ? 'yes' : 'no')) ?? q.choices[0]; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
    return { bobDiscard: bobDiscard(), drew: g.data.seats[0].piles[HAND].length - hand0 + 1, deckLeft: g.data.seats[0].piles[game.rules.deck!].length }
  }
  const won = play(true); assert.deepEqual(won.bobDiscard, ['Cheer2', 'Trinket'], 'the Item stays in the discard pile of the opponent'); assert.equal(won.drew, 1, 'the Item was used: a card drawn')
  const lost = play(false); assert.equal(lost.drew, 0, 'tails: nothing happens'); assert.deepEqual(lost.bobDiscard, ['Cheer2', 'Trinket'])
  const no = play(true, false); assert.equal(no.drew, 0, 'the player may decline')
})

test('the Tool is discarded between turns even if no Evolution card is found', t => {
  const g = duel(t, CARDS, ['Plain', 'Next'], ['Next'], {}, ['Star']), { game } = g.room; game.add(0, [{ plugin: 'pokemon', name: 'Fresh', set: '', faces: ['x'], fields: CARDS.Fresh }], game.rules.deck!, 'x')
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Star')!.id], to: g.card('Next').id }); g.card('Next').counters.white = 2; g.a.do({ do: 'turnto', by: 1 })
  if (g.q(g.a)) g.a.do({ do: 'answer', step: g.q(g.a)!.step, port: 'pick', ids: [] })
  assert.ok(!g.q(g.a)); assert.ok(g.data.seats[0].piles[game.rules.discard!].some(c => g.data.prints[c.print].name === 'Star'))
})

test('between turns a Tool on a Benched Pokemon with 2 damage counters evolves it from the deck, then is discarded', t => {
  const play = (counters: number) => {
    const g = duel(t, CARDS, ['Plain', 'Next'], ['Next'], {}, ['Star']), { game } = g.room; game.coin = () => true
    game.add(0, ['Grown', 'Fresh'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
    g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Star')!.id], to: g.card('Next').id }); g.card('Next').counters.white = counters
    g.a.do({ do: 'turnto', by: 1 }); if (g.q(g.a)?.cards) g.pick('Grown'); else if (g.q(g.a)) g.answer(g.a)
    return { g, pile: (zone: string) => g.data.seats[0].piles[zone].map(c => g.data.prints[c.print].name).toSorted() }
  }
  const { g, pile } = play(2)
  assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'Grown' && c.holder === 0), 'the Evolution card is put on the Benched Pokemon')
  assert.ok(pile(g.room.game.rules.discard!).includes('Star'), 'the Tool is discarded afterward')
  const less = play(1); assert.ok(less.g.card('Star'), 'with fewer than 2 damage counters nothing happens and the Tool stays')
})

test('a Supporter draws 2 and adds 10 damage to the Active Pokemon attacks this turn only, before Weakness and Resistance', t => {
  const plain = (played: boolean) => {
    const g = duel(t, CARDS, ['Plain'], ['Next'], { a: ['Fire Energy'] }, ['Long Drill']), { game } = g.room; game.coin = () => true
    game.add(0, ['Fresh', 'Fresh'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
    const hand0 = g.data.seats[0].piles[HAND].length
    if (played) g.put(g.a, 'Long Drill', 1.32, -0.72, true)
    const drew = g.data.seats[0].piles[HAND].length - hand0 + (played ? 1 : 0)
    g.hit(); return { harm: g.harm('Next'), drew }
  }
  const with_ = plain(true); assert.equal(with_.harm, 60, 'the Active Pokemon takes 10 more damage'); assert.equal(with_.drew, 2, 'the Supporter draws 2 cards')
  assert.equal(plain(false).harm, 50, 'without the Supporter the attack does its printed damage')
})

test('each turn a coin heads shows a basic Energy from the hand and puts a Basic Pokemon of its type from the deck on the Bench', t => {
  const heads = (coin: boolean) => { const g = start(t, ['Water Energy'], ['Blaze', 'Wet'], 'Grove', ['Plain'], [coin]); use(g, 'Grove', true, [['Wet']]); return g }
  const won = heads(true); assert.ok(won.data.table.some(c => won.data.prints[c.print].name === 'Wet' && c.holder === 0 && c.zone === 'table'), 'the Water Pokemon is put on the Bench'); assert.deepEqual(deck(won), ['Blaze'], 'the Pokemon of the other type stays in the deck')
  const lost = heads(false); assert.deepEqual(deck(lost), ['Blaze', 'Wet'], 'tails: nothing is searched')
})

test('an attack shows a basic Energy from the hand, then takes a Basic Pokemon of its type from the deck into the hand', t => {
  const g = duel(t, CARDS, ['Huer'], ['Next'], { a: ['Fire Energy'] }, ['Water Energy']), { game } = g.room; game.coin = () => true
  game.add(0, ['Blaze', 'Wet'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
  const names = new Set<string>(); g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  for (let i = 0; i < 4 && g.q(g.a); i++) { const q = g.q(g.a)!; if (q.cards) { for (const c of q.cards.filter(c => c.ok)) names.add(c.front.name); const c = q.cards.find(c => c.ok && c.front.name === 'Wet') ?? q.cards.find(c => c.ok)!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] }) } else g.answer(g.a) }
  assert.ok(!names.has('Blaze'), 'a Pokemon of another type is not offered')
  assert.ok(g.data.seats[0].piles[HAND].some(c => g.data.prints[c.print].name === 'Wet'), 'the Basic Pokemon of that type is put into the hand')
})

test('Dicey flips in turn, starting with the player, until a player gets tails, and the Active Pokemon of that player takes 10 damage', t => {
  const dig = (seq: boolean[]) => {
    const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Dicey']), { game } = g.room; let n = 0; game.coin = () => seq[Math.min(n++, seq.length - 1)]
    g.put(g.a, 'Dicey', 1.32, -0.72, true); return { mine: g.harm('Plain', 0), theirs: g.harm('Next', 1) }
  }
  assert.deepEqual(dig([false]), { mine: 10, theirs: 0 }, 'tails at once: the player does 10 damage to their own Active Pokemon')
  assert.deepEqual(dig([true, true, false]), { mine: 10, theirs: 0 }, 'heads, heads, then tails by the player: their own Active Pokemon')
  assert.deepEqual(dig([true, false]), { mine: 0, theirs: 10 }, 'heads, then tails by the opponent: the opponent Active Pokemon takes 10')
})
