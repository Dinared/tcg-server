import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { seats, toTable } from '../shared/layout.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { readAttacks, readPokemon } from '../plugins/pokemon/text.ts'
import { planned, playable } from '../plugins/pokemon/play.ts'

const mon = (Text = '[C] Nudge: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const LETTER: Record<string, string> = { Fire: 'R', Water: 'W', Grass: 'G', Psychic: 'P', Lightning: 'L', Fighting: 'F' }
const energy = (Type = 'Fire') => ({ Stage: 'Energy', Text: `Provides [${LETTER[Type] ?? 'R'}].` })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Seed: mon(),
  'Fire Energy': energy(), 'Water Energy': energy('Water'), 'Grass Energy': energy('Grass'), 'Psychic Energy': energy('Psychic'),
  GiftTwo: supporter('Draw 2 cards.'), GiftOne: supporter('Draw a card.'),
  WishSwap: item('Look at 1 of your Prize cards. Then ask your opponent if you may switch that card with 1 of the cards in your hand. If your opponent accepts and if you have any other cards in your hand, switch those cards. If your opponent declines, return the Prize card face down and draw a card.'),
  PrizePick: mon('[-] Prize Pick: Choose 1 face-down Prize card (yours or your opponent\'s) and put it face up. If that card is a Supporter card, use the effect of that card as the effect of this attack. (That card remains face up for the rest of the game.) | [C] Nudge: 20 damage.'),
  Weak: mon(undefined, { Type: 'Water', Weakness: 'Grass x2', Resistance: 'Grass -30' }),
  Weedy: mon('[G][G] Marker Fury: Your opponent puts 3 markers onto his or her Pokemon (divided as he or she chooses). (More than 1 marker can be put on the same Pokemon.) Then, this attack does 10 damage to each Pokemon for each marker on it. Don\'t apply Weakness and Resistance. Remove the markers at the end of the turn. | [C] Nudge: 20 damage.', { Type: 'Grass' }),
  Lord: mon('[-] Tidal Draw: If you have 6 Lord in play and each of them is a different type, search your deck for up to 6 basic Energy cards. Attach each of those Energy cards to a different Pokemon you have in play. Shuffle your deck afterward. | [C] Nudge: 20 damage.'),
}

function match(t: TestContext, opts: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) {
  const g = duel(t, CARDS, opts.anns ?? ['Plain'], opts.bobs ?? ['Zed'], opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  const v = (seat = 0) => (seat ? g.b : g.a)
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const prize = (seat = 0) => g.data.seats[seat].piles.Prizes ?? []
  const pile = (zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const raw = (zone: string, seat = 0) => g.data.seats[seat].piles[zone] ?? []
  const hand = (seat = 0) => pile(HAND, seat).toSorted()
  const q = (seat = 0) => g.q(v(seat)) ?? undefined
  const play = (name: string, seat = 0) => g.put(v(seat), name, 1.32 + seat * 5, -0.72, true)
  const pick = (names: string[], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, `nothing to pick ${names.join(', ')} from`)
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen among ${qq.cards.filter(o => o.ok).map(o => o.front.name).join(', ')}`); ids.push(c.id) }
    v(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const pickDone = (seat = 0) => { const qq = q(seat); assert.ok(qq?.cards, 'no card question'); v(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids: [] }) }
  const answer = (port = 'pick', value?: number, seat = 0) => {
    const qq = q(seat); assert.ok(qq, `no question for seat ${seat}`)
    assert.ok(qq.choices.some(c => c.port === port), `no ${port} among ${qq.choices.map(c => c.port)}`)
    v(seat).do({ do: 'answer', step: qq.step, port, ...(value === undefined ? {} : { value }) })
  }
  const attack = (name: string, seat = 0) => {
    const vv = v(seat); vv.do({ do: 'allow' }); vv.do({ do: 'attack' })
    const qq = q(seat); assert.ok(qq, 'no attack question')
    const c = qq.choices.find(o => o.port === 'attack' && o.label.startsWith(name)); assert.ok(c, `${name} is not offered among ${qq.choices.map(o => o.label)}`)
    vv.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value })
  }
  const logs = (seat = 0) => v(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  /** Six of one name, each of a different type, can be on the table. */
  const lord = (Type: string, at: number) => { game.add(0, [{ plugin: 'pokemon', name: 'Lord', set: '', faces: ['x'], fields: { ...CARDS.Lord, Type } }], HAND, 'x'); const id = game.data.seats[0].piles[HAND].at(-1)!.id; v(0).do({ do: 'place', moves: [{ id, ...toTable(seats(10)[0], BENCH[0] + at * 0.66, BENCH[1]) }], up: true }) }
  const on = (id: string) => g.data.table.filter(c => c.on === id).map(c => g.data.prints[c.print].name).toSorted()
  const marks = (name: string, seat = 1) => (g.data.marks ?? []).filter(m => m.card === g.card(name, seat)?.id).map(m => m.effect as { rule?: string; marker?: string })
  const harm = (name: string, seat = 1) => ((g.data.table.find(c => c.holder === seat && g.data.prints[c.print].name === name)?.counters.white ?? 0) * 10)
  return { ...g, game, rules, v, add, prize, pile, raw, hand, q, play, pick, pickDone, answer, attack, logs, lord, on, marks, harm }
}

test('the invented cards for Prize cards are read', () => {
  assert.ok(readPokemon({ name: 'Lord', text: CARDS.Lord.Text, hp: CARDS.Lord.HP }).every(l => l.kind !== 'manual'), `Lord is manual: ${JSON.stringify(readPokemon({ name: 'Lord', text: CARDS.Lord.Text, hp: CARDS.Lord.HP }))}`)
  for (const name of ['WishSwap', 'GiftTwo']) {
    const lines = readPokemon({ name, text: CARDS[name].Text }); assert.ok(lines.every(l => l.kind !== 'manual'), `${name} is manual: ${JSON.stringify(lines)}`)
    assert.ok(playable(lines), `${name} is not playable`)
  }
  const card = { name: 'PrizePick', text: CARDS.PrizePick.Text, hp: CARDS.PrizePick.HP }; assert.ok(readPokemon(card).every(l => l.kind !== 'manual'), `PrizePick is manual: ${JSON.stringify(readPokemon(card))}`)
  assert.ok(readAttacks(card).every(a => planned(a).whole), 'Prize Pick has an attack that is not whole')
})

test('a face-down Prize card of either player may be turned face up, and a Supporter there is used', t => {
  const g = match(t, { anns: ['PrizePick'], bobs: ['Zed'] })
  g.add(['Plain', 'Seed'], 0, 'Prizes'); g.add(['Zed', 'GiftTwo'], 1, 'Prizes'); g.add(['Seed', 'Seed', 'Seed'], 0, 'Deck')
  const before = g.hand(0).length, theirs = g.hand(1).length
  g.attack('Prize Pick')
  const q = g.q(0); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['Yours 1', 'Yours 2', "Opponent's 1", "Opponent's 2"])
  assert.ok(!g.q(1), 'only the attacking player chooses the Prize card')
  assert.equal(q.cards, undefined); assert.doesNotMatch(JSON.stringify(q), /Plain|Seed|Zed|GiftTwo/)
  g.answer('n', 3)
  assert.ok(!g.q(0))
  assert.equal(g.raw('Prizes', 1)[1].up, true); assert.equal(g.raw('Prizes', 1)[0].up, false)
  assert.ok(g.raw('Prizes', 0).every(c => !c.up), 'nothing of the other side is turned')
  assert.equal(g.hand(0).length, before + 2, 'the Supporter drawn by its effect is for the attacking player')
  assert.equal(g.hand(1).length, theirs, 'and not for its owner')
  assert.deepEqual(g.pile('Prizes', 1), ['Zed', 'GiftTwo'], 'the Supporter stays face up in the Prizes')
  assert.match(g.logs(0), /GiftTwo/)
})

test('a Prize card that is no Supporter is only turned face up, and the card may be one of either side', t => {
  const g = match(t, { anns: ['PrizePick'], bobs: ['Zed'] })
  g.add(['Plain', 'GiftTwo'], 0, 'Prizes'); g.add(['Zed', 'Seed'], 1, 'Prizes'); g.add(['Seed', 'Seed', 'Seed'], 0, 'Deck')
  const before = g.hand(0).length
  g.attack('Prize Pick'); g.answer('n', 2)
  assert.equal(g.raw('Prizes', 1)[0].up, true); assert.equal(g.hand(0).length, before)
  assert.ok(g.raw('Prizes', 0).every(c => !c.up))
  const own = match(t, { anns: ['PrizePick'], bobs: ['Zed'] })
  own.add(['GiftTwo', 'Plain'], 0, 'Prizes'); own.add(['Zed', 'Seed'], 1, 'Prizes'); own.add(['Seed', 'Seed', 'Seed'], 0, 'Deck')
  const had = own.hand(0).length
  own.attack('Prize Pick'); own.answer('n', 0)
  assert.equal(own.raw('Prizes', 0)[0].up, true); assert.equal(own.hand(0).length, had + 2)
  assert.ok(own.raw('Prizes', 1).every(c => !c.up))
})

test('Spare Prize cards already face up are not chosen, and with none face down the attack does nothing', t => {
  const g = match(t, { anns: ['PrizePick'], bobs: ['Zed'] })
  g.add(['Plain', 'GiftTwo'], 0, 'Prizes'); g.add(['Zed', 'Seed'], 1, 'Prizes')
  g.prize(0)[0].up = true; g.prize(1)[0].up = true
  g.attack('Prize Pick')
  const q = g.q(0); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['Yours 2', "Opponent's 2"])
  g.answer('n', 3)
  assert.ok(!g.q(0)); assert.equal(g.raw('Prizes', 1)[1].up, true); assert.equal(g.raw('Prizes', 0)[1].up, false)
  const one = match(t, { anns: ['PrizePick'], bobs: ['Zed'] })
  one.add(['Plain', 'GiftTwo'], 0, 'Prizes'); one.add(['Seed', 'Zed'], 1, 'Prizes')
  one.prize(0)[0].up = true; one.prize(0)[1].up = true; one.prize(1)[0].up = true
  const had = one.hand(0).length
  one.attack('Prize Pick')
  assert.ok(!one.q(0), 'the one card that lies face down is turned without a question')
  assert.equal(one.raw('Prizes', 1)[1].up, true); assert.equal(one.raw('Prizes', 1)[1].id !== undefined, true)
  assert.equal(one.hand(0).length, had)
  const none = match(t, { anns: ['PrizePick'], bobs: ['Zed'] })
  none.add(['Plain', 'GiftTwo'], 0, 'Prizes'); none.add(['Seed', 'Zed'], 1, 'Prizes')
  for (const seat of [0, 1]) for (const c of none.prize(seat)) c.up = true
  none.attack('Prize Pick')
  assert.ok(!none.q(0)); assert.ok(!none.q(1))
  assert.equal(none.hand(0).length, had)
})

test('the looked-at Prize card is switched with a card of the hand when the opponent agrees', t => {
  const g = match(t, { hand: ['WishSwap', 'Plain', 'Seed'] })
  g.add(['Zed', 'Zed'], 0, 'Prizes')
  g.play('WishSwap')
  answerPrize(g, 1, 'Zed')
  assert.ok(g.q(0), 'the looked-at Prize card is shown to its owner')
  const shown = g.q(0)!; assert.equal(shown.cards?.length, 1); assert.equal(shown.cards![0].front.name, 'Zed')
  assert.ok(!g.q(1), 'and not to the opponent')
  g.pickDone(0)
  assert.ok(g.q(1), 'the opponent is asked whether the cards may be switched')
  assert.equal(g.q(1)!.choices.map(c => c.port).join(','), 'yes,no')
  assert.doesNotMatch(JSON.stringify(g.q(1)), /Zed/, 'the opponent sees no Prize card')
  g.answer('yes', undefined, 1)
  assert.ok(g.q(0)?.cards, 'the player chooses a card of the hand')
  g.pick(['Seed'], 0)
  assert.ok(!g.q(0)); assert.ok(!g.q(1))
  assert.deepEqual(g.hand(0), ['Plain', 'Zed'], 'the Prize card came into the hand')
  assert.ok(g.pile('Discard').includes('WishSwap'), 'the card played itself is in the discard pile')
  assert.deepEqual(g.pile('Prizes'), ['Zed', 'Seed'], 'and the hand card lies in its place face down')
  assert.ok(g.raw('Prizes')[1].up !== true, 'face down again')
  assert.doesNotMatch(g.logs(1), /Zed|Seed|Plain/)
})

test('when the opponent declines, the Prize card stays and its owner draws a card', t => {
  const g = match(t, { hand: ['WishSwap', 'Plain', 'Seed'] })
  g.add(['Zed', 'Zed'], 0, 'Prizes'); g.add(['Seed', 'Seed'], 0, 'Deck')
  g.play('WishSwap'); answerPrize(g, 0, 'Zed'); g.pickDone(0)
  const had = g.hand(0).length, deck = g.pile('Deck').length
  g.answer('no', undefined, 1)
  assert.ok(!g.q(0)); assert.ok(!g.q(1))
  assert.deepEqual(g.pile('Prizes'), ['Zed', 'Zed']); assert.ok(g.raw('Prizes').every(c => !c.up))
  assert.equal(g.hand(0).length, had + 1, 'a card is drawn')
  assert.equal(g.pile('Deck').length, deck - 1)
})

test('a player with no other cards in the hand switches nothing when the opponent agrees', t => {
  const g = match(t, { hand: ['WishSwap'] })
  g.add(['Zed', 'Zed'], 0, 'Prizes')
  g.play('WishSwap'); answerPrize(g, 0, 'Zed'); g.pickDone(0)
  const had = g.hand(0).length
  g.answer('yes', undefined, 1)
  assert.ok(!g.q(0)); assert.ok(!g.q(1), 'there is no card to choose')
  assert.deepEqual(g.pile('Prizes'), ['Zed', 'Zed']); assert.ok(g.raw('Prizes').every(c => !c.up))
  assert.equal(g.hand(0).length, had)
})

/** Chooses the Prize card to look at and checks it is that one. */
function answerPrize(g: ReturnType<typeof match>, at: number, name: string) {
  const q = g.q(0); assert.ok(q, 'the player chooses which Prize card to look at')
  assert.equal(q.cards, undefined); assert.doesNotMatch(JSON.stringify(q), /Zed|Plain|Seed/)
  g.answer('n', at)
  assert.ok(g.q(0), 'the Prize card is shown')
  assert.equal(g.q(0)!.cards![0].front.name, name)
}

test('six of this Pokemon of different types let one Energy from the deck go onto each', t => {
  const g = match(t, { anns: ['Lord'], bobs: ['Zed'] })
  for (const [i, Type] of ['Water', 'Grass', 'Psychic', 'Lightning', 'Fighting'].entries()) g.lord(Type, i)
  g.add(['Fire Energy', 'Water Energy', 'Grass Energy', 'Psychic Energy', 'Fire Energy'], 0, 'Deck')
  g.attack('Tidal Draw')
  let q = g.q(0); assert.ok(q?.cards, 'the Energy cards of the deck are chosen')
  assert.deepEqual(q.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Fire Energy', 'Grass Energy', 'Psychic Energy', 'Water Energy'])
  const picked: string[] = q.cards!.filter(c => c.ok).slice(0, 3).map(c => c.front.name); g.pick(picked)
  const hosts: string[] = []
  for (let i = 0; i < 3; i++) {
    const qq = g.q(0); assert.ok(qq?.cards, 'each Energy card is attached to a Pokemon')
    const ok = qq.cards!.filter(c => c.ok); assert.equal(ok.length, 6 - i, 'only Pokemon that have not been given one are offered')
    assert.ok(ok.every(c => !hosts.includes(c.id)))
    const host = ok[0].id; hosts.push(host)
    g.v(0).do({ do: 'answer', step: qq.step, port: 'pick', ids: [host] })
  }
  assert.ok(!g.q(0)); assert.equal(new Set(hosts).size, 3, 'three different Pokemon')
  assert.deepEqual(hosts.flatMap(id => g.on(id)).toSorted(), picked.toSorted(), 'the Energy cards chosen are the ones attached')
  assert.deepEqual(g.pile('Deck').filter(n => n.endsWith('Energy')).length, 2, 'the rest of the deck is shuffled back')
})

test('fewer Energy cards may be chosen, and only that many Pokemon get one', t => {
  const g = match(t, { anns: ['Lord'], bobs: ['Zed'] })
  for (const [i, Type] of ['Water', 'Grass', 'Psychic', 'Lightning', 'Fighting'].entries()) g.lord(Type, i)
  g.add(['Fire Energy', 'Water Energy', 'Grass Energy'], 0, 'Deck')
  g.attack('Tidal Draw')
  g.pick(['Fire Energy', 'Water Energy'])
  const hosts: string[] = []
  for (let i = 0; i < 2; i++) { const qq = g.q(0); assert.ok(qq?.cards); const host = qq.cards!.filter(c => c.ok).at(-1)!.id; hosts.push(host); g.v(0).do({ do: 'answer', step: qq.step, port: 'pick', ids: [host] }) }
  assert.ok(!g.q(0)); assert.equal(new Set(hosts).size, 2)
  assert.equal(hosts.flatMap(id => g.on(id)).length, 2)
  assert.deepEqual(g.pile('Deck'), ['Grass Energy'], 'a card not chosen stays in the deck')
})

test('without six of this Pokemon of different types the attack does nothing', t => {
  for (const types of [['Water', 'Grass', 'Psychic', 'Lightning'], ['Water', 'Water', 'Grass', 'Psychic', 'Lightning', 'Fighting']]) {
    const g = match(t, { anns: ['Lord'], bobs: ['Zed'] })
    for (const [i, Type] of types.entries()) g.lord(Type, i)
    g.add(['Fire Energy', 'Water Energy'], 0, 'Deck')
    g.attack('Tidal Draw')
    assert.ok(!g.q(0), 'nothing is asked')
    assert.ok(!g.q(1))
    assert.deepEqual(g.pile('Deck').toSorted(), ['Fire Energy', 'Water Energy'], 'nothing is attached')
    assert.equal(g.data.table.filter(c => g.data.prints[c.print].name === 'Lord').flatMap(c => g.on(c.id)).length, 0)
  }
})

test('the opponent puts the markers of the attack, one by one, and each of them adds damage', t => {
  const g = match(t, { anns: ['Weedy'], bobs: ['Weak', 'Zed'], on: { a: ['Grass Energy', 'Grass Energy'] } })
  g.attack('Marker Fury')
  const sizes: number[] = []
  for (const who of ['Weak', 'Weak', 'Zed']) {
    const q = g.q(1); assert.ok(q?.cards, 'the opponent chooses where a marker goes'); assert.ok(!g.q(0), 'not the attacking player')
    g.v(1).do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok && c.front.name === who)!.id] }); sizes.push(g.marks('Weak').length + g.marks('Zed').length)
  }
  assert.ok(!g.q(1)); assert.ok(!g.q(0))
  assert.deepEqual(sizes, [1, 2, 0], 'one marker after the other, and the last turn of the attack takes the rest')
  assert.equal(g.harm('Weak'), 20, '20 for two markers, and no Weakness or Resistance')
  assert.equal(g.harm('Zed'), 10, '10 for one marker')
  assert.match(g.logs(0), /marker/)
})

test('all three markers may go onto one Pokemon', t => {
  const g = match(t, { anns: ['Weedy'], bobs: ['Weak', 'Zed'], on: { a: ['Grass Energy', 'Grass Energy'] } })
  g.attack('Marker Fury')
  for (let i = 0; i < 3; i++) { const q = g.q(1); assert.ok(q?.cards); g.v(1).do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok && c.front.name === 'Weak')!.id] }) }
  assert.ok(!g.q(1)); assert.ok(!g.q(0)); assert.equal(g.harm('Weak'), 30, '30 for three markers, through Weakness and Resistance')
  assert.equal(g.harm('Zed'), 0)
})
