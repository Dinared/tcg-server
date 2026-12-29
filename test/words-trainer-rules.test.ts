import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { playable } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { ACTIVE, BENCH, table } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string, more: Record<string, string> = {}) => ({ Stage: 'Trainer - Item', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(),
  'Fire Energy': { Stage: 'Energy' },
  DuoSnap: item('You may play 2 DuoSnap cards at once. - If you played 1 card, draw a card. - If you played 2 cards, draw cards until you have 4 cards in your hand. (This effect works one time for 2 cards.)'),
  Quadraft: item('You may use 4 Quadraft cards at once. - If you used 1 card, heal 10 damage from your Active Pokemon. - If you used 4 cards, heal all damage from each of your Pokemon. (This effect works one time for 4 cards.)'),
  Pairdraw: item('You must play 2 Pairdraw cards at once. (This effect works one time for 2 cards.) Draw 2 cards.'),
  Fourfold: item('You may play 4 Fourfold cards at once. | If you played 1 card, look at the top card of your deck. | If you played 4 cards, take a Prize card. (This effect works one time for 4 cards.)'),
  PrizePlay: item('You can play this card only if you took it as a face-down Prize card, before you put it into your hand. Flip a coin. If heads, take 1 more Prize card.'),
  DeckPlay: item('You can play this card only if you drew it from your deck at the beginning of your turn, before you put it into your hand. Draw 3 cards.'),
  PrizeMon: mon("Ability: Wish. If you took this Pokemon as a face-down Prize card during your turn and your Bench isn't full, before you put it into your hand, you may put it onto your Bench and take 1 more Prize card. | [C] Tap: 10 damage."),
  StartMon: mon('Ability: Start. If you go second, and if this Pokemon is in your hand when you are setting up to play, you may put it face down as your Active Pokemon or on your Bench. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Plain' }),
  FrontMon: mon('Ability: Front. If this Pokemon is in your hand when you are setting up to play, you may put it face down as your Active Pokemon. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Plain' }),
  DollItem: item("If this card is in your hand when you are setting up to play, you may put it face down in the Active Spot or on your Bench as if it were a 120-HP Basic [C] Pokemon. (You can do this only when you are setting up to play.) At any time during your turn, you may discard this card from play. This card can't be affected by any Special Conditions and can't retreat. If this card is Knocked Out, your opponent can't take any Prize cards for it. | You may play any number of Item cards during your turn.", { HP: '120', Type: 'Colorless' }),
  Fossil30: item("Play this card as if it were a 30-HP Basic [C] Pokemon. At any time during your turn (before your attack), you may discard this card from play. This card can't retreat. If this card is Knocked Out, your opponent can't take any Prize cards for it. | You may play as many Item cards as you like during your turn (before your attack).", { HP: '30', Type: 'Colorless' }),
  Fossil70: item('Play this card as if it were a 70-HP Basic [C] Pokemon. At any time during your turn, you may discard this card from play. This card can\'t be affected by any Special Conditions, and it can\'t retreat. | You may play any number of Item cards during your turn.', { HP: '70', Type: 'Colorless' }),
  NoStart: mon("Ability: Rest. Put this Pokemon into play only with the effect of Helper's Boost Ability. (When you are setting up to play, you cannot put it face down as your Active Pokemon or on your Bench.) | [C] Tap: 10 damage."),
}

const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; hand?: string[]; deck?: string[]; discard?: string[]; prizes?: string[]; on?: { a?: string[]; b?: string[] } } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Next'], o.on, o.hand ?? []), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  add(o.deck ?? []); add(o.discard ?? [], 0, rules.discard!); add(o.prizes ?? [], 0, 'Prizes')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const playMany = (names: string[]) => {
    const used = new Set<string>(), ids = names.map(n => { const c = g.a.hand().find(c => c.front.name === n && !used.has(c.id)); assert.ok(c, n); used.add(c.id); return c.id })
    const { x, z } = toTable(seats(2)[0], 1.32, -0.72)
    g.a.do({ do: 'place', moves: ids.map(id => ({ id, x, z })), up: true })
  }
  return { ...g, add, pile, play, playMany, hand: (seat = 0) => pile(HAND, seat), gone: (seat = 0) => pile(rules.discard!, seat), deck: (seat = 0) => pile(rules.deck!, seat), prizes: (seat = 0) => pile('Prizes', seat) }
}

test('the new Trainer rule wordings are read and carried out when they can be', () => {
  for (const name of ['DuoSnap', 'Quadraft', 'Pairdraw', 'Fourfold', 'PrizePlay', 'DeckPlay']) {
    const lines = readPokemon({ name, text: CARDS[name].Text }); assert.ok(lines.every(l => l.kind !== 'manual'), name); assert.ok(playable(lines), name)
  }
  for (const name of ['PrizeMon', 'StartMon', 'FrontMon', 'DollItem']) assert.ok(readPokemon({ name, text: CARDS[name].Text, hp: CARDS[name].HP }).every(l => l.kind !== 'manual'), name)
  for (const name of ['Fossil30', 'Fossil70', 'NoStart']) assert.ok(readPokemon({ name, text: CARDS[name].Text, hp: CARDS[name].HP }).every(l => l.kind !== 'manual'), name)
})

test('cards played at once choose their branch by how many were played and discard all of them', t => {
  const one = match(t, { hand: ['DuoSnap', 'Zed'], deck: ['Plain', 'Plain', 'Plain', 'Plain'] }); one.play('DuoSnap')
  assert.deepEqual([one.hand().length, one.deck().length, one.gone()], [2, 3, ['DuoSnap']])
  assert.ok(one.hand().includes('Zed'))

  const two = match(t, { hand: ['DuoSnap', 'DuoSnap', 'Zed'], deck: ['Plain', 'Plain', 'Plain', 'Plain'] }); two.playMany(['DuoSnap', 'DuoSnap'])
  assert.deepEqual([two.hand().length, two.deck().length], [4, 1]); assert.deepEqual(two.gone().toSorted(), ['DuoSnap', 'DuoSnap'])

  const single = match(t, { hand: ['Fourfold'], deck: ['Plain', 'Plain'], prizes: ['Zed', 'Zed'] }); single.play('Fourfold')
  const look = single.q(single.a); if (look) { const c = look.choices[0]; single.a.do({ do: 'answer', step: look.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  assert.deepEqual([single.prizes().length, single.gone()], [2, ['Fourfold']])

  const four = match(t, { hand: ['Fourfold', 'Fourfold', 'Fourfold', 'Fourfold'], deck: ['Plain'], prizes: ['Zed', 'Zed'] }); four.playMany(Array(4).fill('Fourfold'))
  assert.deepEqual([four.prizes().length, four.hand(), four.gone().filter(n => n === 'Fourfold').length], [1, ['Zed'], 4])
})

test('a card that must be played with another copy adds it, plays once, and refuses when it is missing', t => {
  const two = match(t, { hand: ['Pairdraw', 'Pairdraw', 'Zed'], deck: ['Plain', 'Plain', 'Plain'] }); two.play('Pairdraw')
  assert.deepEqual([two.hand().length, two.deck().length, two.gone().filter(n => n === 'Pairdraw').length], [3, 1, 2])
  assert.ok(two.hand().includes('Zed'))

  const one = match(t, { hand: ['Pairdraw', 'Zed'], deck: ['Plain', 'Plain', 'Plain'] }); one.a.got = []; one.play('Pairdraw')
  assert.match(one.said() ?? '', /must be played together with 1 more card/); assert.deepEqual(one.hand().toSorted(), ['Pairdraw', 'Zed']); assert.equal(one.deck().length, 3)

  const tooMany = match(t, { hand: ['Pairdraw', 'Pairdraw', 'Pairdraw'] }); tooMany.a.got = []; tooMany.playMany(['Pairdraw', 'Pairdraw', 'Pairdraw'])
  assert.match(tooMany.said() ?? '', /cannot be played together/); assert.equal(tooMany.hand().length, 3)

  const wrong = match(t, { hand: ['Fourfold', 'Fourfold', 'Zed'], deck: ['Plain'], prizes: ['Zed'] }); wrong.a.got = []; wrong.playMany(['Fourfold', 'Fourfold'])
  assert.match(wrong.said() ?? '', /cannot be played together/); assert.deepEqual([wrong.hand().toSorted(), wrong.prizes()], [['Fourfold', 'Fourfold', 'Zed'], ['Zed']])
})

test('four cards at once heal all damage, and one heals a little', t => {
  const one = match(t, { hand: ['Quadraft'] }); one.card('Plain').counters.white = 3; one.play('Quadraft'); assert.equal(one.harm('Plain', 0), 20)
  const four = match(t, { hand: ['Quadraft', 'Quadraft', 'Quadraft', 'Quadraft'] }); four.card('Plain').counters.white = 3; four.playMany(Array(4).fill('Quadraft'))
  assert.equal(four.harm('Plain', 0), 0); assert.equal(four.gone().filter(n => n === 'Quadraft').length, 4)
})

test('a card taken face down from the prizes can be played, but not one from anywhere else or one that lay face up', t => {
  const legal = match(t, { prizes: ['Zed', 'PrizePlay'], deck: ['Plain', 'Plain', 'Plain', 'Plain'] }); legal.room.game.coin = () => true
  legal.a.do({ do: 'transfer', from: 'Prizes', to: HAND, pick: 'top', at: 'top', up: false, n: 1 }); assert.ok(legal.hand().includes('PrizePlay'))
  legal.play('PrizePlay'); assert.ok(!legal.q()); assert.deepEqual([legal.prizes(), legal.hand(), legal.gone()], [[], ['Zed'], ['PrizePlay']])

  const plain = match(t, { hand: ['PrizePlay'], prizes: ['Zed'] }); plain.room.game.coin = () => true; plain.play('PrizePlay')
  assert.match(plain.lines(plain.a).join('\n'), /by hand: what it asks for is not so/); assert.deepEqual([plain.prizes(), plain.gone()], [['Zed'], []])

  const facedUp = match(t, { prizes: ['Zed', 'PrizePlay'] }); facedUp.room.game.coin = () => true
  const card = facedUp.room.game.data.seats[0].piles.Prizes.find(c => facedUp.room.game.data.prints[c.print].name === 'PrizePlay')!; card.up = true
  facedUp.a.do({ do: 'transfer', from: 'Prizes', to: HAND, pick: 'top', at: 'top', up: true, n: 1 }); assert.ok(facedUp.hand().includes('PrizePlay'))
  facedUp.play('PrizePlay'); assert.match(facedUp.lines(facedUp.a).join('\n'), /by hand: what it asks for is not so/); assert.deepEqual(facedUp.prizes(), ['Zed'])
})

test('a card drawn at the beginning of the turn can be played, one drawn another way cannot', t => {
  const g = match(t, { deck: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'] }); g.add(['DeckPlay']); assert.equal(g.data.turn.seat, 0)
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 1) // Bob's turn
  g.b.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 0) // Ann's next turn: she draws the top card
  assert.ok(g.hand().includes('DeckPlay')); g.play('DeckPlay'); assert.equal(g.deck().length, 2); assert.ok(g.gone().includes('DeckPlay'))

  const h = match(t, { deck: ['DeckPlay'] }); h.a.do({ do: 'draw', n: 1 }); assert.ok(h.hand().includes('DeckPlay'))
  h.play('DeckPlay'); assert.match(h.lines(h.a).join('\n'), /by hand: what it asks for is not so/); assert.deepEqual(h.deck(), [])
})

test('a Pokemon taken face down from the prizes may come onto the Bench and take one more', t => {
  const g = match(t, { prizes: ['Zed', 'PrizeMon'], deck: ['Plain', 'Plain'] })
  g.a.do({ do: 'transfer', from: 'Prizes', to: HAND, pick: 'top', at: 'top', up: false, n: 1 })
  const id = g.a.hand().find(c => c.front.name === 'PrizeMon')!.id
  g.a.do({ do: 'ability', id }); assert.ok(g.q(g.a), 'the ability is offered')
  const q = g.q(g.a)!, use = q.choices.find(c => c.port === 'power')!; g.a.do({ do: 'answer', step: q.step, port: use.port, value: use.value })
  assert.equal(g.slot('PrizeMon'), 'bench'); assert.deepEqual([g.prizes(), g.hand()], [[], ['Zed']])

  const h = match(t, { hand: ['PrizeMon'] }); h.a.got = []; h.a.do({ do: 'ability', id: h.a.hand().find(c => c.front.name === 'PrizeMon')!.id })
  assert.match(h.said() ?? '', /can't be used now/); assert.ok(!h.data.table.some(c => h.data.prints[c.print].name === 'PrizeMon'))
})

test('cards in hand may be put down while setting up, as their text allows', t => {
  const setup = (ann: Record<string, number>, bob: Record<string, number>, begins: number) => {
    const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, undefined, CARDS), [a, b] = g.all
    g.load(a, ann); g.load(b, bob); a.do({ do: 'propose', what: 'new-game' }); b.do({ do: 'agree', yes: true })
    const { data } = g.room.game, winner = g.all.find(v => v.seat === data.setup!.winner)!, q = g.last(winner)!.question!, c = q.choices.find(c => c.value === begins)!
    winner.do({ do: 'answer', step: q.step, port: c.port, value: c.value }); return { ...g, a, b, data }
  }
  // Ann goes second, so her Stage 1 with the second-player ability can begin; Bob's Basic does too.
  const g = setup({ StartMon: 40 }, { Plain: 40 }, 1)
  assert.ok(g.a.hand().some(c => c.front.name === 'StartMon'))
  g.put(g.a, 'StartMon', ...ACTIVE, true); g.answer(g.a); g.put(g.b, 'Plain', ...ACTIVE, true); g.answer(g.b)
  assert.equal(g.data.setup, undefined); assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'StartMon' && c.holder === 0 && c.up))

  // The same card cannot begin when its player goes first.
  const first = table(t, 'pokemon', ['Draw', 'Play'], ['Ann'], undefined, CARDS); first.load(first.all[0], { StartMon: 40 })
  first.all[0].do({ do: 'propose', what: 'new-game' }); assert.equal(first.last(first.all[0])?.question?.title, 'No Basic Pokémon')
  const annFirst = setup({ StartMon: 40 }, { Plain: 40 }, 0)
  assert.equal(annFirst.last(annFirst.a)?.question?.title, 'No Basic Pokémon')

  // A Trainer card with HP and a setup line can be put down as well.
  const doll = setup({ DollItem: 40 }, { Plain: 40 }, 1)
  doll.put(doll.a, 'DollItem', ...ACTIVE, true); doll.answer(doll.a); doll.put(doll.b, 'Plain', ...ACTIVE, true); doll.answer(doll.b)
  assert.equal(doll.data.setup, undefined); assert.ok(doll.data.table.some(c => doll.data.prints[c.print].name === 'DollItem' && c.holder === 0 && c.up))

  // One that may only be Active is refused on the Bench.
  const wrong = setup({ FrontMon: 40 }, { Plain: 40 }, 1)
  wrong.put(wrong.a, 'FrontMon', ...BENCH, true); wrong.answer(wrong.a)
  assert.match(wrong.notices(wrong.a).at(-1) ?? '', /That card cannot be put there/); assert.ok(wrong.data.setup)
})
