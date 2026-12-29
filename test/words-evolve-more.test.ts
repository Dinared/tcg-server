import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium card comes into play.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Seed: mon(), Mid: mon(undefined, { Stage: 'Stage 1 - Seed' }), Top: mon(undefined, { Stage: 'Stage 2 - Mid' }), Branch: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  PsiBase: mon(undefined, { Type: 'Psychic' }), PsiOne: mon(undefined, { Type: 'Psychic', Stage: 'Stage 1 - PsiBase' }), PsiTwo: mon(undefined, { Type: 'Psychic', Stage: 'Stage 2 - PsiOne' }),
  SecondBase: mon(), SecondTop: mon(undefined, { Stage: 'Stage 1 - SecondBase' }), GrowMid: mon(undefined, { Stage: 'Stage 1 - Grow' }),
  Odd: { ...mon(), Stage: 'Stage 1 - Somebody Else' }, OddTwo: { ...mon(), Stage: 'Stage 2 - Odd' },
  Leaf: mon(undefined, { Type: 'Grass' }), LeafOne: { ...mon(undefined, { Type: 'Grass' }), Stage: 'Stage 1 - Leaf' }, Unwind: { Stage: 'Trainer - Item', Text: "Devolve 1 of your evolved Pokemon and put the highest Stage Evolution card on it into your hand. (That Pokemon can't evolve this turn.)" },
  Forest: { Stage: 'Trainer - Stadium', Text: "Each player's [G] Pokemon can evolve during his or her first turn or the turn he or she plays those Pokemon." },
  Grow: mon('Ability: Grow. Once during your turn (before your attack), you may put any Stage 1 card from your hand onto this Pokemon to evolve it. You can\'t use this Ability during your first turn or the turn this Pokemon was put into play. | [C] Tap: 10 damage.'),
  Herb: mon('Ability: Herb. Once during your turn (before your attack), you may use this Ability. Choose 1 of your Basic Pokemon in play. If you have a Stage 2 card in your hand that evolves from that Pokemon, put that card onto the Basic Pokemon to evolve it. You can use this Ability during your first turn or on a Pokemon that was put into play this turn. | [C] Tap: 10 damage.'),
  Ascend: mon(undefined, { Stage: 'Level-Up - Seed' }),
  'Psychic Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Timepiece: item('Devolve 1 of your evolved [P] Pokemon by putting any number of Evolution cards on it into your hand. (That Pokemon can\'t evolve this turn.)'),
  DeckSweep: item('Devolve 1 of your evolved Pokemon by shuffling any number of Evolution cards on it into your deck. (That Pokemon can\'t evolve this turn.)'),
  Beam: mon('[C] Beam: Devolve 1 of your opponent\'s evolved Pokemon by removing any number of Evolution cards from it. Your opponent shuffles those cards into their deck.'),
  Crush: mon('[C] Crush: 10 damage. If your opponent\'s Active Pokemon is an evolved Pokemon, devolve it by putting all of the Evolution cards on it into your opponent\'s hand.'),
  CoinDev: mon('[P] CoinDev: Flip a coin. If heads, choose 1 of either player\'s Evolved Pokemon, remove the highest Stage Evolution card from that Pokemon, and put it into that player\'s hand.'),
  Jewel: mon('[P] Jewel: Choose a number of your opponent\'s Stage 1 or Stage 2 Evolved Pokemon up to the amount of Energy attached to this Pokemon. Remove the highest Stage Evolution card from each of those Pokemon and put those cards back into your opponent\'s hand.'),
  Tune: mon('[C] Tune: Devolve as many of your Benched Pokemon as many times as you like. Put each Evolution card removed this way into your hand.'),
  Reclaim: mon('[C] Reclaim: Flip a coin. If heads, put a card that evolves from this Pokemon from your discard pile onto this Pokemon to evolve it.'),
  ReclaimOne: mon(undefined, { Stage: 'Stage 1 - Reclaim' }), ReclaimTwo: mon(undefined, { Stage: 'Stage 1 - Reclaim' }),
  Grasp: mon('[C] Grasp: Choose 1 of your Pokemon. Search your deck for a card that evolves from that Pokemon and put it onto that Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward.'),
  Lookup: mon('[C] Lookup: Flip a coin. If heads, search your deck for a Pokemon LV.X that levels up from 1 of your Pokemon, and put it onto that Pokemon (this counts as leveling up that Pokemon). Shuffle your deck afterward.'),
  Stage2Call: mon('[C] Stage2Call: For each Energy attached to this Pokemon, search your deck for a Stage 2 Pokemon, and put it onto your Bench. Shuffle your deck afterward.'),
  Stage2Skip: mon('[C] Stage2Skip: For each Energy attached to this Pokemon, search your deck for a Stage 2 Pokemon, except Stage2Skip, and put it onto your Bench. Then, shuffle your deck.', { Stage: 'Stage 2 - Mid' }),
  Trigger: mon('Poke-Power. Flash Look. Once during your turn (before your attack), when you put Trigger from your hand onto your Active Seed, you may put 1 damage counter on each of your opponent\'s Pokemon. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Seed' }),
  Shell: mon('Poke-Body: Shell. All damage done by attacks to this Pokemon from Evolved Pokemon is reduced by 10 (after applying Weakness and Resistance). | [C] Tap: 10 damage.'),
  Sidekick: mon('[C] Tap: 50 damage.'),
  Helper: mon('Ability: Cheer. As long as this Pokemon is on your Bench, your Sidekick\'s attacks do 30 more damage to your opponent\'s Active Evolution Pokemon (before applying Weakness and Resistance). | [C] Tap: 10 damage.'),
  Stranded: mon('Poke-Body: Veil. Each of your Pokemon that evolves from Seed has no Weakness, and that Pokemon\'s Retreat Cost is 0. | [C] Tap: 10 damage.'),
  Early: mon(undefined, { Type: 'Grass' }), GrassGrow: mon(undefined, { Type: 'Grass', Stage: 'Stage 1 - Early' }),
  Tower: { Stage: 'Trainer - Stadium', Text: `Whenever any player plays any Pokemon from his or her hand to Level-Up 1 of his or her Pokemon, remove 4 damage counters from that Pokemon. | ${STADIUM_RULE}` },
  Burnfield: { Stage: 'Trainer - Stadium', Text: `Put 4 damage counters instead of 2 on each Burned Pokemon between turns. The Special Condition Burned can't be removed by evolving or devolving the Burned Pokemon. | ${STADIUM_RULE}` },
  Growth: { Stage: 'Trainer - Stadium', Text: `Each player's [G] Pokemon can evolve during his or her first turn or the turn he or she plays those Pokemon. | ${STADIUM_RULE}` },
  Tree: item('Once during each player\'s turn, that player may search their deck for a Stage 1 Pokemon that evolves from 1 of their Basic Pokemon and put it onto that Pokemon to evolve it. If that Pokemon was evolved in this way, that player may search their deck for a Stage 2 Pokemon that evolves from that Pokemon and put it onto that Pokemon to evolve it. Then, that player shuffles their deck. (Players can\'t evolve a Basic Pokemon during their first turn or a Basic Pokemon that was put into play this turn.)', ),
  Twist: item('Once during each player\'s turn, that player may flip a coin. If heads, that player may play a Restored Pokemon from their hand onto their Bench.'),
  Relic: mon('[-] Relic: Search your deck for up to 2 Pokemon that evolve from an Item card that has \'\'Fossil\'\' in its name and put them onto your Bench. Then, shuffle your deck.'),
  Find: mon('[C] Find: Shuffle up to 4 in any combination of Moss Fossil and Blue Fossil cards from your discard pile into your deck.'),
  'Moss Fossil': item('Nothing.'), 'Blue Fossil': item('Nothing.'),
  FossilCub: mon(undefined, { Stage: 'Stage 1 - Moss Fossil' }), FossilTop: mon(undefined, { Stage: 'Stage 2 - FossilCub' }),
  Call2: mon('[C] Call2: For each Energy attached to this Pokemon, search your deck for a Stage 2 Pokemon, and put it onto your Bench. Then, shuffle your deck.'),
  Swarm: mon('[C] Swarm: Flip 3 coins. Choose a number of your Pokemon in play up to the number of heads. For each of those Pokemon, search your deck for a card that evolves from that Pokemon and put it onto that Pokemon to evolve it. Then, shuffle your deck.'),
  Urgent: mon('Ability: Urgent. Once during your turn, if this Pokemon\'s remaining HP is 30 or less, you may search your deck for a Big or Big ex and put it onto this Urgent to evolve it. Then, shuffle your deck. | [C] Tap: 10 damage.'),
  Big: mon(undefined, { Stage: 'Stage 1 - Urgent' }), 'Big ex': mon(undefined, { Stage: 'Stage 1 - Urgent' }),
  BenchLock: mon('Ability: Lock. As long as this Pokemon is your Active Pokemon, neither player can play Basic Pokemon or Evolution cards from his or her hand to evolve Benched Pokemon. | [C] Tap: 10 damage.'),
  Downer: mon('Poke-Power: Down. Once during your turn (before your attack), you may choose 1 of your opponent\'s Pokemon LV.X. Remove the Level-Up card from that Pokemon and have your opponent shuffle that card into their deck. The power can\'t be used if Downer is affected by a Special Condition. | [C] Tap: 10 damage.'),
  Restored: mon('[C] Tap: 10 damage.', { Stage: 'Restored - Moss Fossil' }),
  ItemPlay: item('Nothing here.'),
}
CARDS.Tree.Stage = 'Trainer - Stadium'
CARDS.Twist.Stage = 'Trainer - Stadium'

const match = (t: TestContext, o: {
  anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; bDeck?: string[]; discard?: string[]; bDiscard?: string[]; coins?: boolean[]
} = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Plain'], o.on, o.hand ?? []), { game } = g.room, { rules } = game
  game.before = n => ({ mid: ['seed'] } as Record<string, string[]>)[n] ?? []
  let coin = 0; game.coin = () => o.coins?.[coin++] ?? true
  const who = (seat = 0) => (seat ? g.b : g.a)
  const add = (names: string[] = [], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck, 0, rules.deck!); add(o.bDeck, 1, rules.deck!); add(o.discard, 0, rules.discard!); add(o.bDiscard, 1, rules.discard!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const handOf = (seat = 0) => pile(HAND, seat), deckOf = (seat = 0) => pile(rules.deck!, seat), gone = (seat = 0) => pile(rules.discard!, seat)
  const q = (seat = 0) => g.last(who(seat))?.question
  const answer = (port: string, value: number | undefined, seat = 0) => { const qq = q(seat); assert.ok(qq, `question for seat ${seat}`); const c = qq.choices.find(x => x.port === port && (value === undefined || x.value === value)); assert.ok(c, `${port}=${value} among ${qq.choices.map(x => `${x.port}=${x.value}`)}`); who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  const say = (label: string, seat = 0) => { const qq = q(seat); assert.ok(qq, `question for seat ${seat}`); const c = qq.choices.find(x => x.label === label); assert.ok(c, `${label} among ${qq.choices.map(x => x.label)}`); who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  const number = (value: number, seat = 0) => answer('n', value, seat)
  const pick = (names: string[] = [], seat = 0) => { const qq = q(seat); assert.ok(qq?.cards, `cards for seat ${seat}`); const ids: string[] = []; for (const n of names) { const c: { ok: boolean; id: string; front: { name: string } } | undefined = qq.cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} among ${qq.cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) } who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids }) }
  const okNames = (seat = 0) => q(seat)?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted() ?? []
  const attack = (name: string, seat = 0) => { const v = who(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' }); const qq = q(seat); if (qq) { const c = qq.choices.find(x => x.port === 'attack' && x.label.startsWith(name)); assert.ok(c, `${name} among ${qq.choices.map(x => x.label)}`); v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) } }
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const link = (top: string, mid: string, base: string, seat = 0) => { const t = g.card(top, seat)!, m = g.card(mid, seat)!, b = g.card(base, seat)!; m.on = t.id; m.under = true; b.on = m.id; b.under = true }
  const link1 = (top: string, base: string, seat = 0) => { const t = g.card(top, seat)!, b = g.card(base, seat)!; b.on = t.id; b.under = true }
  const stadium = (name: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === name)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  const stadiumAbility = () => { const id = Object.values(g.data.shared).flat()[0].id; g.a.do({ do: 'ability', id }); const qq = q(); if (qq?.choices[0]?.port === 'power') g.a.do({ do: 'answer', step: qq.step, port: qq.choices[0].port, value: qq.choices[0].value }) }
  const use = (name: string) => { const c = g.card(name); assert.ok(c, name); g.a.do({ do: 'ability', id: c.id }); const qq = q(); if (qq) { const c0 = qq.choices.find(x => x.port === 'power' && (x.label === 'Use it' || x.label.startsWith(name))) ?? qq.choices.find(x => x.port === 'power'); if (c0) g.a.do({ do: 'answer', step: qq.step, port: c0.port, value: c0.value }) } }
  const log = (seat = 0) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n')
  return { ...g, game, rule: rules, add, pile, handOf, deckOf, gone, q, answer, say, number, pick, okNames, attack, play, link, link1, stadium, stadiumAbility, use, log }
}

test('the new evolution and devolution wordings are read', () => {
  const read = (text: string, hp = '') => readPokemon({ name: 'Zed', text, hp })
  const one = (text: string, hp = '') => { const l = read(text, hp); assert.ok(l.every(x => x.kind !== 'manual'), JSON.stringify(l)); return l }
  const first = one('[C] Step: Devolve 1 of your evolved [P] Pokemon by putting any number of Evolution cards on it into your hand. (That Pokemon can\'t evolve this turn.)')[0]
  assert.deepEqual(first.kind === 'attack' && first.steps[0], { do: 'devolve', on: { side: 'you', stage: 'evolution', pick: 1, type: 'P' }, to: 'hand', n: 'any' })
  one("[C] Step: Devolve 1 of your opponent's evolved Pokemon by removing any number of Evolution cards from it. Your opponent shuffles those cards into their deck.")
  one("[P] Step: Choose an evolved Pokemon (your own or your opponent's). Return the highest Stage Evolution card on that Pokemon to its player's hand.")
  one('Poke-Power. Flash. Once during your turn (before your attack), when you put this Pokemon from your hand onto your Active Mate, you may put 1 damage counter on each of your opponent\'s Pokemon. | [C] Tap: 10 damage.', '100')
  const tower = one(`Whenever any player plays any Pokemon from his or her hand to Level-Up 1 of his or her Pokemon, remove 4 damage counters from that Pokemon. | ${STADIUM_RULE}`, '')
  assert.equal(tower[0].kind, 'whenever')
  const burn = one(`Put 4 damage counters instead of 2 on each Burned Pokemon between turns. The Special Condition Burned can't be removed by evolving or devolving the Burned Pokemon. | ${STADIUM_RULE}`, '')
  assert.equal(burn[0].kind, 'several')
})

test('an item devolves one Pokemon by any number of stages to the hand or deck', t => {
  const g = match(t, { anns: ['PsiTwo', 'PsiOne', 'PsiBase'], hand: ['Timepiece'] }); g.link('PsiTwo', 'PsiOne', 'PsiBase')
  g.play('Timepiece'); assert.deepEqual(g.q()?.choices.map(c => c.value).sort(), [0, 1, 2]); g.number(1)
  assert.ok(!g.card('PsiTwo')); assert.equal(g.slot('PsiOne'), 'active'); assert.ok(g.handOf().includes('PsiTwo')); assert.equal(g.card('PsiOne')!.since, g.data.turn.n)
  const h = match(t, { anns: ['PsiTwo', 'PsiOne', 'PsiBase'], hand: ['Timepiece'] }); h.link('PsiTwo', 'PsiOne', 'PsiBase')
  h.play('Timepiece'); h.number(2); assert.ok(!h.card('PsiTwo')); assert.ok(!h.card('PsiOne')); assert.equal(h.slot('PsiBase'), 'active'); assert.deepEqual(h.handOf().filter(n => /^Psi/.test(n)).toSorted(), ['PsiOne', 'PsiTwo'])
  const i = match(t, { anns: ['PsiTwo', 'PsiOne', 'PsiBase'], hand: ['DeckSweep'] }); i.link('PsiTwo', 'PsiOne', 'PsiBase')
  i.play('DeckSweep'); i.number(2); assert.equal(i.slot('PsiBase'), 'active'); assert.deepEqual(i.deckOf().filter(n => /^Psi/.test(n)).toSorted(), ['PsiOne', 'PsiTwo'])
})

test('an attack devolves the opponent by any number, all at once, or none', t => {
  const g = match(t, { anns: ['Beam'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase'] }); g.link('PsiTwo', 'PsiOne', 'PsiBase', 1)
  g.attack('Beam'); assert.ok(!g.q(1), 'the opponent is not asked'); g.number(2)
  assert.equal(g.slot('PsiBase', 1), 'active'); assert.deepEqual([...g.deckOf(1), ...g.handOf(1)].filter(n => /^Psi/.test(n)).toSorted(), ['PsiOne', 'PsiTwo']); assert.match(g.log(0), /takes PsiTwo off PsiOne/)
  const h = match(t, { anns: ['Crush'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase'] }); h.link('PsiTwo', 'PsiOne', 'PsiBase', 1)
  h.card('PsiTwo', 1)!.counters.blue = 1; h.card('PsiTwo', 1)!.turn = 2; h.card('PsiTwo', 1)!.counters.white = 2
  h.attack('Crush'); assert.ok(!h.q()); assert.equal(h.slot('PsiBase', 1), 'active'); assert.deepEqual(h.handOf(1).filter(n => /^Psi/.test(n)).toSorted(), ['PsiOne', 'PsiTwo']); assert.equal(h.card('PsiBase', 1)!.counters.white, 3); assert.equal(h.card('PsiBase', 1)!.counters.blue, undefined); assert.equal(h.card('PsiBase', 1)!.turn, 0)
  const n = match(t, { anns: ['Crush'], bobs: ['Plain'] }); n.attack('Crush'); assert.ok(!n.q()); assert.ok(n.card('Plain', 1)); assert.equal(n.harm('Plain'), 10)
})

test('either side\'s evolved Pokemon can be chosen on heads, and one from each target by energy', t => {
  const g = match(t, { anns: ['CoinDev', 'SecondTop', 'SecondBase'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase'], on: { a: ['Psychic Energy'] }, coins: [true] }); g.link1('SecondTop', 'SecondBase'); g.link('PsiTwo', 'PsiOne', 'PsiBase', 1)
  g.attack('CoinDev'); assert.deepEqual(g.okNames().toSorted(), ['PsiTwo', 'SecondTop']); g.pick(['SecondTop'])
  assert.ok(g.handOf().includes('SecondTop')); assert.equal(g.slot('SecondBase'), 'bench'); assert.ok(g.card('PsiTwo', 1))
  const h = match(t, { anns: ['CoinDev', 'SecondTop', 'SecondBase'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase'], on: { a: ['Psychic Energy'] }, coins: [false] }); h.link1('SecondTop', 'SecondBase'); h.link('PsiTwo', 'PsiOne', 'PsiBase', 1)
  h.attack('CoinDev'); assert.equal(h.q(), undefined); assert.ok(h.card('SecondTop')); assert.ok(h.card('PsiTwo', 1))

  const j = match(t, { anns: ['Jewel'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase', 'SecondTop', 'SecondBase'], on: { a: ['Psychic Energy', 'Psychic Energy'] } }); j.link('PsiTwo', 'PsiOne', 'PsiBase', 1); j.link1('SecondTop', 'SecondBase', 1)
  j.attack('Jewel'); assert.deepEqual(j.okNames().toSorted(), ['PsiTwo', 'SecondTop']); j.pick(['PsiTwo', 'SecondTop'])
  assert.equal(j.slot('PsiOne', 1), 'active'); assert.equal(j.slot('SecondBase', 1), 'bench'); assert.deepEqual(j.handOf(1).filter(n => /PsiTwo|SecondTop/.test(n)).toSorted(), ['PsiTwo', 'SecondTop'])
})

test('any number of Benched Pokemon devolve as often as one likes', t => {
  const g = match(t, { anns: ['Tune', 'PsiTwo', 'PsiOne', 'PsiBase', 'SecondTop', 'SecondBase'] }); g.link('PsiTwo', 'PsiOne', 'PsiBase'); g.link1('SecondTop', 'SecondBase')
  g.attack('Tune'); assert.deepEqual(g.okNames().toSorted(), ['PsiTwo', 'SecondTop']); g.pick(['PsiTwo'])
  assert.deepEqual(g.q()?.choices.map(c => c.value).sort(), [0, 1, 2]); g.number(2)
  assert.ok(!g.card('PsiTwo')); assert.ok(!g.card('PsiOne')); assert.equal(g.slot('PsiBase'), 'bench'); assert.deepEqual(g.handOf().filter(n => /^Psi/.test(n)).toSorted(), ['PsiOne', 'PsiTwo']); assert.ok(g.card('SecondTop')); assert.ok(g.card('SecondBase'))
  const h = match(t, { anns: ['Tune', 'PsiTwo', 'PsiOne', 'PsiBase'] }); h.link('PsiTwo', 'PsiOne', 'PsiBase'); h.attack('Tune'); h.pick([]); assert.ok(!h.q()); assert.ok(h.card('PsiTwo'))
})

test('a coin can evolve from the discard pile, and a chosen Pokemon evolves from the deck', t => {
  const g = match(t, { anns: ['Reclaim'], discard: ['ReclaimOne', 'ReclaimTwo'], coins: [true] }); g.attack('Reclaim'); assert.deepEqual(g.okNames().toSorted(), ['ReclaimOne', 'ReclaimTwo']); g.pick(['ReclaimOne'])
  assert.equal(g.slot('ReclaimOne'), 'active'); assert.deepEqual(g.gone().filter(n => n === 'ReclaimTwo'), ['ReclaimTwo'])
  const h = match(t, { anns: ['Reclaim'], discard: ['ReclaimOne'], coins: [false] }); h.attack('Reclaim'); assert.equal(h.slot('Reclaim'), 'active'); assert.deepEqual(h.gone(), ['ReclaimOne'])
  const i = match(t, { anns: ['Grasp', 'Seed', 'Plain'], deck: ['Mid', 'SecondTop'] }); i.attack('Grasp'); assert.deepEqual(i.okNames().toSorted(), ['Grasp', 'Plain', 'Seed']); i.pick(['Seed'])
  assert.deepEqual(i.okNames(), ['Mid']); i.pick(['Mid']); assert.equal(i.slot('Mid'), 'bench'); assert.ok(i.deckOf().includes('SecondTop'), 'not an evolution of Seed'); assert.ok(i.card('Grasp'))
})

test('a Stage 2 may go straight onto a Basic from the hand, first turn or fresh, but a Stage 1 onto itself cannot', t => {
  const g = match(t, { anns: ['Seed', 'Herb'], hand: ['Top', 'Mid'] }); g.use('Herb')
  assert.equal(g.slot('Top'), 'active'); assert.ok(g.handOf().includes('Mid'))
  const h = match(t, { anns: ['Seed', 'Herb'], hand: ['Top'] }); h.data.turn.n = 1; h.card('Seed')!.since = 1; h.use('Herb'); assert.equal(h.slot('Top'), 'active')
  const i = match(t, { anns: ['Grow'], hand: ['GrowMid'] }); i.card('Grow')!.since = i.data.turn.n; i.use('Grow'); assert.match(i.said() ?? '', /can't be used now/); assert.ok(!i.card('GrowMid'))
  const j = match(t, { anns: ['Grow'], hand: ['GrowMid'] }); j.card('Grow')!.since = 1; j.use('Grow'); assert.equal(j.slot('GrowMid'), 'active')
  const k = match(t, { anns: ['Grow'], hand: ['GrowMid'] }); k.card('Grow')!.since = 1; k.data.turn.n = 1; k.use('Grow'); assert.match(k.said() ?? '', /can't be used now/); assert.ok(!k.card('GrowMid'))
})

test('when a Level-Up card is played its name is the earlier one, and a Stadium heals it', t => {
  const g = match(t, { anns: ['Lookup', 'Seed'], deck: ['Ascend'] }); g.attack('Lookup'); assert.deepEqual(g.okNames().toSorted(), ['Lookup', 'Seed']); g.pick(['Seed'])
  assert.deepEqual(g.okNames(), ['Ascend']); g.pick(['Ascend']); assert.equal(g.slot('Ascend'), 'bench'); assert.ok(g.card('Lookup')); assert.ok(!g.card('Ascend').counters.white)
  const h = match(t, { anns: ['Lookup', 'Seed'], deck: ['Ascend'], coins: [false] }); h.attack('Lookup'); assert.ok(!h.q()); assert.equal(h.slot('Seed'), 'bench')
  const i = match(t, { anns: ['Seed'], hand: ['Tower', 'Ascend'] }); i.lay('Tower'); i.card('Seed')!.counters.white = 6; const c = i.handOf().includes('Ascend') ? i.a.hand().find(x => x.front.name === 'Ascend')! : null; assert.ok(c)
  i.a.do({ do: 'evolve', id: c.id, on: i.card('Seed')!.id }); assert.equal(i.card('Ascend')!.counters.white, 2)
})

test('Energy held lets the attack devolve two Stage 1/2 Pokemon, but no Energy means none', t => {
  const g = match(t, { anns: ['Jewel'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase', 'SecondTop', 'SecondBase'], on: { a: ['Psychic Energy'] } }); g.link('PsiTwo', 'PsiOne', 'PsiBase', 1); g.link1('SecondTop', 'SecondBase', 1)
  g.attack('Jewel'); assert.deepEqual(g.okNames().toSorted(), ['PsiTwo', 'SecondTop']); assert.equal(g.q()!.most, 1); g.pick(['PsiTwo']); assert.equal(g.slot('PsiOne', 1), 'active'); assert.ok(g.handOf(1).includes('PsiTwo'))
  const h = match(t, { anns: ['Jewel'], bobs: ['PsiTwo', 'PsiOne', 'PsiBase'] }); h.link('PsiTwo', 'PsiOne', 'PsiBase', 1); h.attack('Jewel'); assert.ok(!h.q()); assert.ok(h.card('PsiTwo', 1))
})

test('a named card on the Bench adds damage to another named card only against an Evolution Pokemon', t => {
  const g = match(t, { anns: ['Sidekick', 'Helper'], bobs: ['PsiOne', 'PsiBase'] }); g.link1('PsiOne', 'PsiBase', 1); g.attack('Tap'); assert.equal(g.harm('PsiOne', 1), 80)
  const h = match(t, { anns: ['Sidekick', 'Helper'], bobs: ['Plain'] }); h.attack('Tap'); assert.equal(h.harm('Plain', 1), 50)
  const i = match(t, { anns: ['Sidekick'], bobs: ['PsiOne', 'PsiBase'] }); i.link1('PsiOne', 'PsiBase', 1); i.attack('Tap'); assert.equal(i.harm('PsiOne', 1), 50)
})

test('attacks from an Evolved Pokemon do less to a named card, and evolving from a name gives no Weakness and no Retreat Cost', t => {
  const g = match(t, { anns: ['Mid', 'Seed'], bobs: ['Shell'] }); g.attack('Tap'); assert.equal(g.harm('Shell', 1), 40)
  const h = match(t, { anns: ['Plain'], bobs: ['Shell'] }); h.attack('Tap'); assert.equal(h.harm('Shell', 1), 50)
  const i = match(t, { anns: ['Stranded'], bobs: ['Mid', 'Seed'] }); i.link1('Mid', 'Seed', 1); assert.ok(JSON.stringify(i.data.marks ?? {}).includes('no weakness') === false)
  const p = readPokemon({ name: 'Stranded', text: CARDS.Stranded.Text.split(' | ')[0], hp: '200' })[0]
  assert.equal(p.kind, 'ability'); assert.deepEqual(p.kind === 'ability' && p.always, { rule: 'no weakness', on: { side: 'you', evolvedFrom: 'Seed' } }); assert.deepEqual(p.kind === 'ability' && p.also, [{ rule: 'retreat costs', on: { side: 'you', evolvedFrom: 'Seed' }, n: 0 }])
})

test('a Stage 2 search for each Energy puts them on the Bench and a named card leaves itself out', t => {
  const g = match(t, { anns: ['Stage2Call'], on: { a: ['Fire Energy', 'Fire Energy'] }, deck: ['Top', 'PsiTwo', 'Plain'] }); g.attack('Stage2Call')
  assert.deepEqual(g.okNames().toSorted(), ['PsiTwo', 'Top']); g.pick(['Top']); assert.deepEqual(g.okNames(), ['PsiTwo']); g.pick(['PsiTwo'])
  assert.ok(!g.q()); assert.equal(g.slot('Top'), 'bench'); assert.equal(g.slot('PsiTwo'), 'bench'); assert.ok(g.deckOf().includes('Plain'))
  const h = match(t, { anns: ['Plain'], bobs: ['Stage2Skip'], on: { b: ['Fire Energy'] }, bDeck: ['Top', 'Stage2Skip'] }); h.a.do({ do: 'turnto', by: 1 }); h.b.do({ do: 'allow' }); h.b.do({ do: 'attack' }); const qq = h.q(1); assert.ok(qq); const c = qq.choices.find(x => x.port === 'attack')!; h.b.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  assert.deepEqual(h.okNames(1), ['Top']); h.pick(['Top'], 1); assert.equal(h.slot('Top', 1), 'bench')
})

test('a Stadium lets each player evolve a Grass Pokemon at once, and another lets players put a Restored Pokemon onto the Bench', t => {
  const g = match(t, { anns: ['Early', 'Plain'], hand: ['Growth', 'GrassGrow'], on: {} }); g.stadium('Growth'); const c = g.a.hand().find(x => x.front.name === 'GrassGrow')!; g.data.turn.n = 1; g.a.do({ do: 'evolve', id: c.id, on: g.card('Early')!.id }); assert.equal(g.slot('GrassGrow'), 'active')
  const h = match(t, { anns: ['Plain'], hand: ['Growth', 'GrassGrow'], on: {} }); h.stadium('Growth'); const c2 = h.a.hand().find(x => x.front.name === 'GrassGrow')!; h.data.turn.n = 1; h.a.do({ do: 'evolve', id: c2.id, on: h.card('Plain')!.id }); assert.ok(!h.card('GrassGrow'))
  const i = match(t, { anns: ['Plain'], hand: ['Twist', 'Restored'] }); i.stadium('Twist'); i.stadiumAbility(); i.say('Yes'); assert.equal(i.slot('Restored'), 'bench')
})

test('a Stadium evolves a Basic through Stage 1 and Stage 2, and a Stage 1/2 call can also be made by a Stadium', t => {
  const g = match(t, { anns: ['Seed'], hand: ['Tree'], deck: ['Mid', 'Top', 'Plain'] }); g.stadium('Tree'); g.stadiumAbility(); assert.deepEqual(g.okNames(), ['Mid']); g.pick(['Mid']); assert.deepEqual(g.okNames(), ['Top']); g.pick(['Top']); assert.equal(g.slot('Top'), 'active'); assert.ok(g.card('Mid')?.under); assert.ok(g.card('Seed')?.under)
  const h = match(t, { anns: ['Seed'], hand: ['Tree'], deck: ['Mid', 'Top'] }); h.stadium('Tree'); h.data.turn.n = 1; h.card('Seed')!.since = 1; h.stadiumAbility(); assert.equal(h.slot('Seed'), 'active'); assert.ok(h.deckOf().includes('Mid'))
})

test('a Restored card can be put onto the Bench from the hand by a Stadium, and an Item that searches Fossil cards puts them on the Bench', t => {
  const h = match(t, { anns: ['Relic'], deck: ['FossilCub', 'FossilTop', 'Moss Fossil', 'Plain'] }); h.attack('Relic'); assert.deepEqual(h.okNames().toSorted(), ['FossilCub', 'FossilTop']); h.pick(['FossilCub']); assert.equal(h.slot('FossilCub'), 'bench')
  const i = match(t, { anns: ['Find'], discard: ['Moss Fossil', 'Blue Fossil', 'Plain'] }); i.attack('Find'); assert.deepEqual(i.okNames().toSorted(), ['Blue Fossil', 'Moss Fossil']); i.pick(['Moss Fossil', 'Blue Fossil']); assert.ok(!i.gone().includes('Moss Fossil')); assert.ok(i.deckOf().includes('Moss Fossil')); assert.ok(i.gone().includes('Plain'))
})

test('a trigger when a Stage 1 is put onto the Active Pokemon works, but not on the Bench', t => {
  const g = match(t, { anns: ['Seed'], hand: ['Trigger'] }); const c = g.a.hand().find(x => x.front.name === 'Trigger')!; g.a.do({ do: 'evolve', id: c.id, on: g.card('Seed')!.id }); g.say('Use it'); assert.equal(g.slot('Trigger'), 'active'); assert.equal(g.card('Plain', 1)!.counters.white, 1)
  const h = match(t, { anns: ['Plain', 'Seed'], hand: ['Trigger'] }); const c2 = h.a.hand().find(x => x.front.name === 'Trigger')!; h.a.do({ do: 'evolve', id: c2.id, on: h.card('Seed')!.id }); assert.ok(!h.q()); assert.equal(h.card('Plain', 1)!.counters.white ?? 0, 0)
})

test('a Burned Pokemon takes more counters and keeps Burned when it evolves or devolves', t => {
  const g = match(t, { anns: ['Seed'], bobs: ['Plain'], hand: ['Burnfield'] }); g.stadium('Burnfield'); g.card('Plain', 1)!.counters.red = 1
  let flips = 0; g.game.coin = () => { flips++; return false }; g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.card('Plain', 1)!.counters.white, 4); assert.equal(g.card('Plain', 1)!.counters.red, 1)
  const h = match(t, { anns: ['Seed'], bobs: ['Mid', 'Seed'], hand: ['Burnfield'] }); h.stadium('Burnfield'); h.link1('Mid', 'Seed', 1); h.card('Mid', 1)!.counters.red = 1
  h.data.turn.seat = 1; h.b.do({ do: 'devolve', id: h.card('Mid', 1)!.id }); assert.equal(h.card('Seed', 1)!.counters.red, 1)
})

test('three coins can evolve as many Pokemon from the deck as there are heads', t => {
  const g = match(t, { anns: ['Swarm', 'Seed'], deck: ['Mid'], coins: [true, false, false] }); g.attack('Swarm'); assert.deepEqual(g.okNames().toSorted(), ['Seed', 'Swarm']); g.pick(['Seed'])
  assert.deepEqual(g.okNames(), ['Mid']); g.pick(['Mid']); assert.equal(g.slot('Mid'), 'bench'); assert.ok(g.card('Seed')?.under)
  const h = match(t, { anns: ['Swarm', 'Seed'], deck: ['Mid'], coins: [false, false, false] }); h.attack('Swarm'); assert.ok(!h.q()); assert.equal(h.slot('Seed'), 'bench')
})

test('an ability searches for a named evolution with or without ex when HP is low, and a Level-Up can be sent back to the deck', t => {
  const g = match(t, { anns: ['Urgent'], deck: ['Big', 'Big ex'] }); g.card('Urgent')!.counters.white = 17; g.use('Urgent'); assert.deepEqual(g.okNames().toSorted(), ['Big', 'Big ex']); g.pick(['Big']); assert.equal(g.slot('Big'), 'active')
  const h = match(t, { anns: ['Urgent'], deck: ['Big'] }); h.use('Urgent'); assert.match(h.said() ?? '', /can't be used now/); assert.ok(h.deckOf().includes('Big'))
  const i = match(t, { anns: ['Downer'], bobs: ['Ascend', 'Seed'] }); i.link1('Ascend', 'Seed', 1); i.use('Downer'); assert.equal(i.slot('Seed', 1), 'active'); assert.ok(i.deckOf(1).includes('Ascend'))
})

test('a Bench lock only works while its card is Active, for cards evolved from the hand onto the Bench', t => {
  const g = match(t, { anns: ['BenchLock', 'Seed'], hand: ['Mid'] }); const c = g.a.hand().find(x => x.front.name === 'Mid')!; g.a.do({ do: 'evolve', id: c.id, on: g.card('Seed')!.id }); assert.ok(!g.card('Mid'))
  const h = match(t, { anns: ['Plain', 'BenchLock', 'Seed'], hand: ['Mid'] }); const c2 = h.a.hand().find(x => x.front.name === 'Mid')!; h.a.do({ do: 'evolve', id: c2.id, on: h.card('Seed')!.id }); assert.ok(h.card('Mid'))
})

test('"any Stage 1 card" goes on whatever it evolves from, but a Stage 2 does not', t => {
  const g = match(t, { anns: ['Grow'], hand: ['Odd'] }); g.card('Grow')!.since = 1; g.use('Grow'); assert.equal(g.slot('Odd'), 'active')
  const h = match(t, { anns: ['Grow'], hand: ['OddTwo'] }); h.card('Grow')!.since = 1; h.use('Grow'); assert.ok(!h.card('OddTwo'))
})

test('a Pokemon that was devolved cannot evolve in that turn, even if a Stadium lets it evolve at once', t => {
  const g = match(t, { anns: ['LeafOne', 'Leaf'], hand: ['LeafOne', 'Unwind', 'Forest'] }); g.link1('LeafOne', 'Leaf'); g.stadium('Forest')
  const up = () => g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'LeafOne')!.id, on: g.card('Leaf')!.id })
  g.play('Unwind'); assert.ok(!g.card('LeafOne')); up(); assert.ok(!g.card('LeafOne')); assert.match(g.said() ?? '', /devolved this turn/)
  g.data.turn.n += 2; up(); assert.ok(g.card('LeafOne'))
})
