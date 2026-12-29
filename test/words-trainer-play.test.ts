import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { playable } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text }), stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium card comes into play.', SUPPORTER_RULE = ' | You may play only 1 Supporter card during your turn.', ITEM_RULE = ' | You may play any number of Item cards during your turn.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Damp: mon(undefined, { Type: 'Water' }), Dark: mon(undefined, { Type: 'Darkness' }),
  Seed: mon(undefined, { Type: 'Grass' }), Sprout: mon(undefined, { Stage: 'Stage 1 - Seed', Type: 'Grass' }), Blaze: mon(undefined, { Stage: 'Stage 1 - Seed', Type: 'Fire' }),
  Pump: mon('Ability: Busy. During your turn, you may play 2 Supporter cards. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Seed' }),
  Order: mon('Ability: Order. As long as this Pokemon is in the Active Spot, your turn does not end when you use Turner. | [C] Tap: 10 damage.'),
  Splash: mon('[C] Splash: Put 2 damage counters on 1 of your opponent\'s Benched Pokemon. | [C] Hit: 30 damage.'),
  Find: mon('[W] Dig: 10 damage. Search your deck for a Stadium card, show it to your opponent, and put it into your hand. Shuffle your deck afterward. If there is any Stadium card in play, discard it.', { Type: 'Water' }),
  'Water Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' },
  Boost: supporter('You can play this card only if you have more Prize cards remaining than your opponent. During this turn, you can play 3 Supporter cards (including this card).' + SUPPORTER_RULE),
  Sop: supporter('Draw 1 card.' + SUPPORTER_RULE),
  Returner: supporter('Draw 2 cards. If you drew any cards in this way and if Home is in play, shuffle this Returner into your deck instead of discarding it.' + SUPPORTER_RULE),
  SameType: supporter('Draw 2 cards. If both Active Pokemon are the same type, draw 2 more cards.' + SUPPORTER_RULE),
  SwapBack: supporter('Each player puts a Pokemon from his or her discard pile into his or her hand. (Your opponent chooses first.)' + SUPPORTER_RULE),
  Turner: supporter('Draw a card. Your turn ends.' + SUPPORTER_RULE),
  LookSame: item('Search your deck for a Pokemon with the same name as 1 of your Pokemon in play, reveal it, and put it into your hand. Shuffle your deck afterward.' + ITEM_RULE),
  LookPile: item('Search your deck for a Pokemon with the same name as a Pokemon in your discard pile, reveal it, and put it into your hand. Then, shuffle your deck.' + ITEM_RULE),
  LookFoe: item('Search your deck for a Pokemon with the same name as 1 of your opponent\'s Pokemon in play, reveal it, and put it into your hand. Then, shuffle your deck.' + ITEM_RULE),
  LookKind: item('Search your deck for a Pokemon with the same type as 1 of your opponent\'s Pokemon in play, reveal it, and put it into your hand. Then, shuffle your deck.' + ITEM_RULE),
  NoBasics: item('In order to play this card, you can\'t have any Basic Pokemon cards in your hand. Draw a card.' + ITEM_RULE),
  BadPile: item('Search your deck for a Pokemon, reveal it, and put it into your hand. Then, shuffle your deck. If any Zed is in your discard pile, you can\'t play this card.' + ITEM_RULE),
  Home: stadium(STADIUM_RULE), Park: stadium(STADIUM_RULE),
  Cage: stadium('Prevent all damage counters from being placed on Benched Pokemon (both yours and your opponent\'s) by effects of attacks and Abilities from the opponent\'s Pokemon. (Damage from attacks is still taken.) | ' + STADIUM_RULE),
  Lasts: stadium('Each player\'s [G] Pokemon can evolve into [G] Pokemon during the turn they play those Pokemon, except during their first turn. | ' + STADIUM_RULE),
  Firsts: stadium('Each player\'s [G] Pokemon can evolve during their first turn or the turn they plays those Pokemon. | ' + STADIUM_RULE),
}

const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; discard?: string[]; bDeck?: string[]; bDiscard?: string[]; bHand?: string[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Next'], o.on, o.hand ?? []), { game } = g.room, rules = game.rules
  const add = (names: string[], seat = 0, zone: string = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.discard ?? [], 0, rules.discard!); add(o.bDeck ?? [], 1); add(o.bDiscard ?? [], 1, rules.discard!); add(o.bHand ?? [], 1, HAND)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), who = (seat = 0) => (seat ? g.b : g.a)
  const hand = (seat = 0) => pile(HAND, seat).toSorted(), gone = (seat = 0) => pile(rules.discard!, seat), deck = (seat = 0) => pile(rules.deck!, seat)
  const play = (name: string) => g.put(g.a, name, 1.32, -0.72, true), lay = (name: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === name)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  const pick = (names: string[] = [], seat = 0) => {
    const q = g.q(who(seat)), cards: { ok: boolean; id: string; front: { name: string } }[] = q?.cards ?? []; assert.ok(q && q.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c = cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const okNames = (seat = 0) => g.q(who(seat))?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted() ?? []
  const attack = (name: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') { const c = q.choices.find(x => x.port === 'attack' && x.label.startsWith(name)); assert.ok(c, `${name} is not among ${q.choices.map(x => x.label)}`); g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } }
  const evolve = (name: string, onto: string, seat = 0) => { const v = who(seat), c = v.hand().find(x => x.front.name === name); assert.ok(c, `${name} in hand`); v.do({ do: 'evolve', id: c.id, on: g.card(onto, seat).id }) }
  const said = (seat = 0) => g.notices(seat ? g.b : g.a).at(-1) ?? ''
  return { ...g, add, pile, hand, gone, deck, play, lay, pick, okNames, attack, evolve, said }
}

const allRead = (name: string) => readPokemon({ name, text: CARDS[name].Text, hp: CARDS[name].HP })

test('the new Trainer wordings are read, and carried out when they can be', () => {
  for (const name of ['Boost', 'Sop', 'Returner', 'SameType', 'SwapBack', 'Turner', 'LookSame', 'LookPile', 'LookFoe', 'LookKind', 'NoBasics', 'BadPile']) { const ls = allRead(name); assert.ok(ls.every(l => l.kind !== 'manual'), name); assert.ok(playable(ls), name) }
  for (const name of ['Cage', 'Lasts', 'Firsts', 'Home', 'Park']) assert.ok(allRead(name).every(l => l.kind !== 'manual'), name)
  const boost = allRead('Boost')[0]; assert.deepEqual(boost.kind === 'play' ? [boost.needs, boost.steps] : null, [{ prizes: 'you are behind' }, [{ do: 'lasting', until: 'end of turn', effect: { rule: 'play limit', who: 'you', of: [{ is: 'supporter' }], n: 3 } }]])
  const pump = allRead('Pump')[0]; assert.deepEqual(pump.kind === 'ability' ? pump.always : null, { rule: 'play limit', who: 'you', of: [{ is: 'supporter' }], n: 2 })
  const same = allRead('SameType')[0]; assert.deepEqual(same.kind === 'play' ? same.steps : null, [{ do: 'draw', n: 2 }, { do: 'if', test: { shared: [{ side: 'you', at: 'active' }, { side: 'opponent', at: 'active' }] }, steps: [{ do: 'draw', n: 2 }] }])
  for (const [name, like] of [['LookSame', { what: 'name', from: 'you' }], ['LookPile', { what: 'name', from: 'discard' }], ['LookFoe', { what: 'name', from: 'opponent' }], ['LookKind', { what: 'type', from: 'opponent' }]] as const) { const line = allRead(name)[0]; assert.equal(line.kind, 'play'); assert.deepEqual(line.kind === 'play' ? line.steps[0] : null, { do: 'take', take: [{ n: 1, of: [{ is: 'pokemon' }], like }], from: { zone: 'deck', who: 'you' }, reveal: true, to: { zone: 'hand', who: 'you' } }, name) }
  const lasts = allRead('Lasts')[0]; assert.deepEqual(lasts.kind === 'always' ? lasts.effect : null, { rule: 'evolves at once', on: { side: 'both', type: 'G' }, into: { is: 'pokemon', type: 'G' }, notFirst: true })
})

test('a Supporter may be played twice with an Ability, and three times after the right Supporter', t => {
  const g = match(t, { anns: ['Pump'], hand: ['Sop', 'Sop', 'Sop'], deck: ['Zed', 'Zed', 'Zed'] })
  g.play('Sop'); assert.deepEqual([g.deck().length, g.gone()], [2, ['Sop']]); g.play('Sop'); assert.deepEqual([g.deck().length, g.gone().filter(n => n === 'Sop').length], [1, 2])
  g.play('Sop'); assert.match(g.said(), /played 2 Supporter cards this turn already/); assert.equal(g.deck().length, 1, 'the third is not played')
  const h = match(t, { anns: ['Plain'], hand: ['Sop', 'Sop'], deck: ['Zed', 'Zed'] }); h.play('Sop'); assert.equal(h.deck().length, 1); h.play('Sop'); assert.match(h.said(), /played a Supporter this turn already/); assert.equal(h.deck().length, 1)
  const b = match(t, { anns: ['Plain'], hand: ['Boost', 'Sop', 'Sop', 'Sop'], deck: ['Zed', 'Zed', 'Zed'] }); b.add(['Plain'], 0, 'Prizes'); b.play('Boost'); assert.deepEqual([b.deck().length, b.gone()], [3, ['Boost']]); b.play('Sop'); b.play('Sop'); assert.equal(b.deck().length, 1); b.play('Sop'); assert.match(b.said(), /played 3 Supporter cards this turn already/)
})

test('a Supporter that asks for the Prize count is not played when the count is not higher', t => {
  const g = match(t, { anns: ['Plain'], hand: ['Boost', 'Sop'], deck: ['Zed', 'Zed'] }); g.play('Boost'); assert.match(g.lines(g.a).join('\n'), /by hand: what it asks for is not so/); assert.ok(!g.deck().includes('Boost'), 'not played from the deck')
})

test('a card is not played when its condition on the hand or discard pile is not met', t => {
  const g = match(t, { anns: ['Plain'], hand: ['NoBasics', 'Damp'], deck: ['Zed'] }); g.play('NoBasics'); assert.match(g.lines(g.a).join('\n'), /by hand: what it asks for is not so/); assert.equal(g.deck().length, 1)
  const h = match(t, { anns: ['Plain'], hand: ['NoBasics'], deck: ['Zed'] }); h.play('NoBasics'); assert.ok(!/by hand/.test(h.lines(h.a).join('\n'))); assert.equal(h.deck().length, 0)
  const b = match(t, { anns: ['Plain'], hand: ['BadPile'], discard: ['Zed'], deck: ['Damp', 'Next'] }); b.play('BadPile'); assert.match(b.lines(b.a).join('\n'), /by hand: what it asks for is not so/); assert.equal(b.deck().length, 2)
  const c = match(t, { anns: ['Plain'], hand: ['BadPile'], discard: ['Next'], deck: ['Damp', 'Next'] }); c.play('BadPile'); assert.deepEqual(c.okNames(), ['Damp', 'Next']); assert.ok(!/by hand/.test(c.lines(c.a).join('\n')))
})

test('a Supporter returns itself to the deck only when cards were drawn and a named Stadium is in play', t => {
  const g = match(t, { anns: ['Plain'], hand: ['Returner'], deck: ['Zed', 'Zed', 'Zed'] }); g.play('Returner'); assert.deepEqual([g.deck().sort(), g.gone().includes('Returner')], [['Zed'], true])
  const h = match(t, { anns: ['Plain'], hand: ['Returner', 'Home'], deck: ['Zed', 'Zed', 'Zed'] }); h.lay('Home'); h.play('Returner'); assert.ok(h.deck().includes('Returner')); assert.ok(!h.gone().includes('Returner')); assert.equal(h.deck().length, 2)
  const k = match(t, { anns: ['Plain'], hand: ['Returner', 'Home'], deck: [] }); k.lay('Home'); k.play('Returner'); assert.ok(k.gone().includes('Returner'), 'nothing drawn means no return')
})

test('a Stadium found by an attack is kept, and one already in play is discarded', t => {
  const g = match(t, { anns: ['Find'], on: { a: ['Water Energy'] }, deck: ['Park', 'Zed'] }); g.attack('Dig'); assert.deepEqual(g.okNames(), ['Park']); g.pick(['Park']); assert.ok(g.hand().includes('Park')); assert.equal(Object.values(g.data.shared).flat().length, 0)
  const h = match(t, { anns: ['Find'], hand: ['Home'], on: { a: ['Water Energy'] }, deck: ['Park', 'Zed'] }); h.lay('Home'); h.attack('Dig'); h.pick(['Park']); assert.ok(h.hand().includes('Park')); assert.equal(Object.values(h.data.shared).flat().length, 0); assert.ok(h.gone().includes('Home'))
})

test('a Stadium can keep damage counters off Benched Pokemon, but not damage', t => {
  const g = match(t, { anns: ['Splash'], bobs: ['Next', 'Damp'], on: { a: ['Fire Energy'] } }); g.attack('Splash'); if (g.q()) g.pick(['Damp'], 1); assert.equal(g.harm('Damp', 1), 20)
  const h = match(t, { anns: ['Splash'], bobs: ['Next', 'Damp'], hand: ['Cage'], on: { a: ['Fire Energy'] } }); h.lay('Cage'); h.attack('Splash'); if (h.q()) h.pick(['Damp'], 1); assert.equal(h.harm('Damp', 1), 0)
  const hit = match(t, { anns: ['Splash'], bobs: ['Next', 'Damp'], hand: ['Cage'], on: { a: ['Fire Energy'] } }); hit.lay('Cage'); hit.attack('Hit'); assert.equal(hit.harm('Next', 1), 30)
  const k = match(t, { anns: ['Splash'], bobs: ['Next', 'Damp'], on: { a: ['Fire Energy'] } }); k.attack('Hit'); assert.equal(k.harm('Next', 1), 30)
})

test('a Stadium can let Grass Pokemon evolve into Grass Pokemon, except in the first turn', t => {
  const g = match(t, { anns: ['Seed'], hand: ['Sprout', 'Blaze', 'Lasts'] }); g.lay('Lasts'); g.card('Seed').since = g.data.turn.n; g.evolve('Sprout', 'Seed'); assert.equal(g.slot('Sprout'), 'active')
  const h = match(t, { anns: ['Seed'], hand: ['Blaze', 'Lasts'] }); h.lay('Lasts'); h.card('Seed').since = h.data.turn.n; h.evolve('Blaze', 'Seed'); assert.match(h.said(), /came into play this turn/)
  const k = match(t, { anns: ['Seed'], hand: ['Sprout', 'Firsts'] }); k.lay('Firsts'); k.data.turn.n = 1; k.card('Seed').since = 1; k.evolve('Sprout', 'Seed'); assert.equal(k.slot('Sprout'), 'active')
  const m = match(t, { anns: ['Seed'], hand: ['Sprout', 'Lasts'] }); m.lay('Lasts'); m.data.turn.n = 1; m.card('Seed').since = 1; m.evolve('Sprout', 'Seed'); assert.match(m.said(), /first turn/)
})

test('a Supporter lets each player return a Pokemon from their discard pile to their hand, opponent first', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Next'], hand: ['SwapBack'], discard: ['Zed', 'Next'], bDiscard: ['Damp', 'Plain'] }); g.play('SwapBack'); assert.ok(g.q(g.b), 'Bob is asked first'); assert.equal(g.q(g.a), null); g.pick(['Damp'], 1); assert.ok(g.q(g.a)); g.pick(['Zed']); assert.ok(g.hand().includes('Zed')); assert.ok(g.hand(1).includes('Damp'))
})

test('a Supporter draws more only when both Active Pokemon have the same type', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Next'], hand: ['SameType'], deck: ['Zed', 'Zed', 'Zed', 'Zed'] }); g.play('SameType'); assert.equal(g.deck().length, 0); assert.equal(g.hand().length, 4)
  const h = match(t, { anns: ['Plain'], bobs: ['Damp'], hand: ['SameType'], deck: ['Zed', 'Zed', 'Zed', 'Zed'] }); h.play('SameType'); assert.equal(h.deck().length, 2); assert.equal(h.hand().length, 2)
})

test('a search can ask for a Pokemon with the same name or type as another one', t => {
  const inPlay = match(t, { anns: ['Plain'], hand: ['LookSame'], deck: ['Plain', 'Next', 'Zed'] }); inPlay.play('LookSame'); assert.deepEqual(inPlay.okNames(), ['Plain']); inPlay.pick(['Plain']); assert.ok(inPlay.hand().includes('Plain'))
  const inPile = match(t, { anns: ['Plain'], hand: ['LookPile'], deck: ['Zed', 'Next'], discard: ['Zed'] }); inPile.play('LookPile'); assert.deepEqual(inPile.okNames(), ['Zed']); inPile.pick(['Zed']); assert.ok(inPile.hand().includes('Zed'))
  const foe = match(t, { anns: ['Plain'], bobs: ['Damp'], hand: ['LookFoe'], deck: ['Damp', 'Next'] }); foe.play('LookFoe'); assert.deepEqual(foe.okNames(), ['Damp']); foe.pick(['Damp']); assert.ok(foe.hand().includes('Damp'))
  const kind = match(t, { anns: ['Plain'], bobs: ['Damp'], hand: ['LookKind'], deck: ['Damp', 'Plain'] }); kind.play('LookKind'); assert.deepEqual(kind.okNames(), ['Damp']); kind.pick(['Damp']); assert.ok(kind.hand().includes('Damp'))
})

test('an Ability in the Active Spot can keep the turn going after a card that would end it', t => {
  const g = match(t, { anns: ['Order'], bobs: ['Next'], hand: ['Turner'], deck: ['Zed'] }); g.play('Turner'); assert.deepEqual([g.data.turn.seat, g.data.turn.n, g.deck().length], [0, 3, 0])
  const h = match(t, { anns: ['Plain', 'Order'], bobs: ['Next'], hand: ['Turner'], deck: ['Zed'] }); h.play('Turner'); assert.notEqual(h.data.turn.seat, 0)
})
