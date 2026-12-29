import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Seed: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  'Odd Energy': { Stage: 'Energy - Special', Text: 'This card provides [R] Energy.' },
  'A Red Ball': item('Draw a card.'),
  Peer: mon('[C] Bug Out: 10 damage.'),
  Bugger: mon("[C] Bug Out: 50x damage. Reveal the bottom 7 cards of your deck, and this attack does 50 damage for each Pokemon you find there that has the Bug Out attack. Then, shuffle any revealed Pokemon back into your deck. Discard the other cards."),
  Lava: mon('[R] Lava Burst: 20x damage. Discard the top 5 cards of your deck. (If there are fewer than 5 cards in your deck, discard all of them.) This attack does 20 damage for each [R] Energy card you discarded in this way.'),
  Dish: mon('[C] Dish Out: Draw a card from the top and the bottom of your deck.'),
  Fork: item('Look at the top card of your deck, and then choose 1: - Discard your hand and draw 5 cards. - Discard your hand and draw 5 cards from the bottom of your deck.'),
  Baby: mon('[C] Baby Outing: Look at the top 3 cards of your deck, and then choose 1 of those cards and put it into your hand. Shuffle the rest into your deck afterward.'),
  Delt: mon("Poke-Power: Delta Control. Once during your turn (before your attack), you may look at the top 4 cards of your deck, choose 1 of them, and put it into your hand. Put the 3 other cards on the bottom of your deck in any order. This power can't be used if Delt is affected by a Special Condition. | [C] Tap: 10 damage."),
  Pitcha: mon("Ability: Pitch a Pitcha. Once during your turn, if this Pokemon is in your hand, you may reveal it and put it on the bottom of your deck. If you do, draw a card. You can't use more than 1 Pitch a Pitcha Ability each turn. | [C] Tap: 10 damage."),
  Sync: mon('[C] Sync: 10+ damage. If any basic Energy card attached to this Pokemon is the same type as any Energy attached to the Defending Pokemon, this attack does 10 damage plus 30 more damage.'),
  Howler: mon("Pokemon Power: Howl. When you play Howler from your hand, you may discard the top 5 cards of your deck. (If you have fewer cards in your deck than that, discard all of them.) If any of those are [R] Energy cards, attach them to any of your [R] Pokemon of your choice. Using this power ends your turn. | [R] Tap: 10 damage."),
  Geyser: mon('[C] Geyser: 100+ damage. You may do 20 more damage for each [W] Energy attached to this Pokemon. If you do, discard the top 2 cards of your deck.'),
  Grower: mon("Poke-Power: Grow. Once during your turn, when you put Grower into play, you may look at the top 5 cards of your deck and attach all Energy cards you find there to Grower. Discard the other cards. | [C] Tap: 10 damage."),
  Thief: mon("[C] Haughty: Reveal the top 10 cards of your opponent's deck. You may choose an attack from a Pokemon you find there and use it as this attack. Shuffle the revealed cards into your opponent's deck."),
  Bash: mon('[C] Bash: 30 damage.'),
  Zap: mon('[C] Zap: 20 damage.'),
  Huge: mon('[C] Huge: 100 damage.'),
  Scorch: mon("[R] Scorch: Show the top card of your opponent's deck to all players. If it's a Trainer card, discard it."),
  Flipper: mon("[W] Flip Find: Your opponent looks at the top 3 cards of his or her deck. If any of them are basic Energy cards, he or she may show any number of them to you and put them into his or her hand. You do the same. Either way, each player shuffles his or her deck."),
  Arcader: item('Shuffle your deck, then reveal the top 3 cards of it. If at least 2 of those cards share the same name, put all the ones with that name into your hand and shuffle the rest into your deck. If none of them do, shuffle all 3 into your deck.'),
  Cinder: mon("Poke-Power: Falling Ash. When you play Cinder from your hand to evolve your Active Pokemon, you may discard the top 3 cards of your deck and and then shuffle 3 basic Energy cards from your discard pile into your deck. If you do, your opponent does the same. | [R] Tap: 10 damage.", { Stage: 'Stage 1 - Seed' }),
  Toy: { Stage: 'Trainer - Item', HP: '30', Text: "Play this card as if it were a 30-HP [C] Basic Pokemon. At any time during your turn (before your attack), if this Pokemon is your Active Pokemon, you may discard all cards from it and put it on the bottom of your deck. This card can't retreat. If this card is Knocked Out, your opponent can't take any Prize cards for it." },
}

const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  game.coin = () => true
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const sorted = (zone: string, seat = 0) => pile(zone, seat).toSorted()
  const top = (n: number, seat = 0) => pile(rules.deck!, seat).slice(-n).reverse()
  const who = (seat = 0) => (seat ? g.b : g.a)
  const q = (seat = 0) => g.q(who(seat))
  const pick = (names: string[] = [], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of names) { const card: { id: string; ok: boolean; front: { name: string } } | undefined = (qq.cards as any[]).find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(card, `${n} cannot be picked`); ids.push(card.id) }
    who(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const say = (label: string, seat = 0) => {
    const qq = q(seat); assert.ok(qq, `no question for ${label}`)
    const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`)
    who(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const go = (attack: string) => {
    g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
    const qq = q(0); assert.ok(qq, 'no attack question')
    const c = qq.choices.find(o => o.label.includes(attack)); assert.ok(c, `${attack} is not offered`)
    g.a.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const use = (id: string, seat = 0) => {
    who(seat).do({ do: 'ability', id })
    const qq = q(seat); const c = qq?.choices.find(o => o.port === 'power')
    if (c) who(seat).do({ do: 'answer', step: qq!.step, port: c.port, value: c.value })
  }
  const bench = (name: string) => g.put(g.a, name, BENCH[0] + 4 * 0.66, BENCH[1], true), play = (name: string) => g.put(g.a, name, 1.32, -0.72, true)
  const tied = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name).toSorted() : [] }
  const log = (seat = 1) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`.trim()).join('\n')
  return { ...g, rules, add, pile, sorted, top, who, q, pick, say, go, use, bench, tied, play, log, hand: (seat = 0) => sorted(HAND, seat), gone: (seat = 0) => sorted(rules.discard!, seat) }
}

test('the invented bottom-deck cards are all read', () => {
  for (const [name, fields] of Object.entries(CARDS)) {
    if (!fields.Text || name === 'Plain' || name === 'Next' || name === 'Seed' || name === 'Zed' || name === 'Wet' || name === 'A Red Ball') continue
    assert.ok(readPokemon({ name, text: fields.Text, hp: fields.HP }).every(l => l.kind !== 'manual'), name)
  }
})

test('revealing the bottom counts only Pokemon with the attack, shuffles all Pokemon back and discards other cards', t => {
  const g = match(t, ['Bugger'], ['Plain'])
  g.add(['Peer', 'A Red Ball', 'Plain', 'Fire Energy', 'Peer', 'Seed', 'Water Energy', 'Zed', 'Next'], 0)
  g.go('Bug Out'); assert.ok(!g.q())
  assert.equal(g.harm('Plain'), 100)
  assert.deepEqual(g.sorted('Deck'), ['Next', 'Peer', 'Peer', 'Plain', 'Seed', 'Zed'])
  assert.deepEqual(g.gone(), ['A Red Ball', 'Fire Energy', 'Water Energy'])
  assert.match(g.log(), /Peer/); assert.match(g.log(), /A Red Ball/)
  assert.doesNotMatch(g.log(), /Zed|Next/, 'only the revealed bottom cards are named')

  for (const [deck, damage, left] of [[['Peer', 'Seed', 'A Red Ball'], 50, ['Peer', 'Seed']], [['Plain', 'A Red Ball'], 0, ['Plain']], [[], 0, []]] as const) {
    const h = match(t, ['Bugger'], ['Plain']); h.add([...deck], 0); h.go('Bug Out'); assert.ok(!h.q()); assert.equal(h.harm('Plain'), damage); assert.deepEqual(h.sorted('Deck'), [...left].toSorted())
  }
})

test('discarding the top counts only the Energy cards discarded, also when fewer are there', t => {
  const g = match(t, ['Lava'], ['Plain']); g.add(['Fire Energy', 'Zed', 'Fire Energy', 'Water Energy', 'Seed'], 0); g.go('Lava B'); assert.equal(g.harm('Plain'), 40); assert.deepEqual(g.gone(), ['Fire Energy', 'Fire Energy', 'Seed', 'Water Energy', 'Zed']); assert.deepEqual(g.pile('Deck'), [])
  for (const [deck, damage, gone] of [[['Fire Energy', 'Zed'], 20, 2], [['Zed'], 0, 1], [[], 0, 0]] as const) {
    const h = match(t, ['Lava'], ['Plain']); h.add([...deck], 0); h.go('Lava B'); assert.equal(h.harm('Plain'), damage); assert.equal(h.gone().length, gone); assert.deepEqual(h.pile('Deck'), [])
  }
})

test('a card is drawn from the top and the bottom, and only the drawing player sees them', t => {
  const g = match(t, ['Dish'], ['Plain']); g.add(['Wet', 'Seed', 'Next', 'Zed'], 0); g.go('Dish Out'); assert.deepEqual(g.hand().toSorted(), ['Wet', 'Zed']); assert.deepEqual(g.pile('Deck'), ['Seed', 'Next']); assert.doesNotMatch(g.log(), /Wet|Seed|Next|Zed/)
  for (const [deck, hand] of [[['Seed'], ['Seed']], [[], []]] as const) {
    const h = match(t, ['Dish'], ['Plain']); h.add([...deck], 0); h.go('Dish Out'); assert.deepEqual(h.hand(), [...hand]); assert.deepEqual(h.pile('Deck'), [])
  }
})

test('the top card may be looked at before choosing which end of the deck to draw from', t => {
  const g = match(t, ['Fork'], ['Plain'], ['Fork', 'Next', 'Seed']); g.add(['Plain', 'Next', 'Seed', 'Zed', 'Wet', 'Fire Energy'], 0)
  g.play('Fork'); assert.deepEqual(g.q(0)!.cards!.map(c => [c.front.name, c.ok]), [['Fire Energy', false]]); assert.ok(!g.q(1)?.cards); assert.doesNotMatch(g.log(), /Fire Energy/)
  g.pick([], 0); g.say('Discard your hand and draw 5 cards from the bottom of your deck', 0)
  assert.deepEqual(g.hand().toSorted(), ['Next', 'Plain', 'Seed', 'Wet', 'Zed']); assert.deepEqual(g.pile('Deck'), ['Fire Energy']); assert.deepEqual(g.gone(), ['Fork', 'Next', 'Seed']); assert.doesNotMatch(g.log(), /Fire Energy|Plain|Zed/)

  const h = match(t, ['Fork'], ['Plain'], ['Fork', 'Seed']); h.add(['Plain', 'Next', 'Seed', 'Zed', 'Wet', 'Fire Energy'], 0)
  h.play('Fork'); h.pick([], 0); h.say('Discard your hand and draw 5 cards', 0)
  assert.deepEqual(h.hand().toSorted(), ['Fire Energy', 'Next', 'Seed', 'Wet', 'Zed']); assert.deepEqual(h.pile('Deck'), ['Plain']); assert.deepEqual(h.gone(), ['Fork', 'Seed'])

  const s = match(t, ['Fork'], ['Plain'], ['Fork', 'Seed']); s.add(['Plain', 'Next', 'Zed'], 0); s.play('Fork'); s.pick([], 0); s.say('Discard your hand and draw 5 cards from the bottom of your deck', 0)
  assert.deepEqual(s.hand().toSorted(), ['Next', 'Plain', 'Zed']); assert.deepEqual(s.pile('Deck'), [])
  const e = match(t, ['Fork'], ['Plain'], ['Fork']); e.play('Fork'); assert.ok(!e.q(0)?.cards); e.say('Discard your hand and draw 5 cards', 0); assert.deepEqual(e.hand(), [])
})

test('looking at the top cards may choose one for the hand and shuffle the rest back', t => {
  const g = match(t, ['Baby'], ['Plain']); g.add(['Plain', 'Next', 'Seed', 'Zed', 'Wet'], 0); g.go('Baby Outing')
  const q = g.q(0)!; assert.deepEqual(q.cards!.map(c => c.front.name), ['Wet', 'Zed', 'Seed']); assert.ok(!g.q(1)?.cards); assert.doesNotMatch(g.log(), /Wet|Zed|Seed/)
  g.pick(['Zed']); assert.deepEqual(g.hand(), ['Zed']); assert.deepEqual(g.sorted('Deck'), ['Next', 'Plain', 'Seed', 'Wet']); assert.doesNotMatch(g.log(), /Zed/)
  const h = match(t, ['Baby'], ['Plain']); h.add(['Seed'], 0); h.go('Baby Outing'); assert.deepEqual(h.q(0)!.cards!.map(c => c.front.name), ['Seed']); h.pick(['Seed']); assert.deepEqual(h.hand(), ['Seed']); assert.deepEqual(h.pile('Deck'), [])
  const e = match(t, ['Baby'], ['Plain']); e.go('Baby Outing'); assert.ok(!e.q(0)); assert.deepEqual(e.hand(), [])
})

test('one of the top cards goes to the hand and the other cards under the deck', t => {
  const g = match(t, ['Delt'], ['Plain']); g.add(['Plain', 'Next', 'Seed', 'Zed', 'Wet', 'Fire Energy'], 0); g.use(g.card('Delt').id)
  const q = g.q(0)!; assert.deepEqual(q.cards!.map(c => c.front.name), ['Fire Energy', 'Wet', 'Zed', 'Seed']); assert.ok(!g.q(1)?.cards); assert.doesNotMatch(g.log(), /Fire Energy|Wet|Zed|Seed/)
  g.pick(['Wet']); assert.deepEqual(g.hand(), ['Wet']); assert.deepEqual(g.sorted('Deck'), ['Fire Energy', 'Next', 'Plain', 'Seed', 'Zed']); assert.deepEqual(g.top(2), ['Next', 'Plain']); assert.doesNotMatch(g.log(), /Wet|Fire Energy|Zed/)
  for (const [deck, chosen] of [[['Seed'], ['Seed']], [[], []]] as const) {
    const h = match(t, ['Delt'], ['Plain']); h.add([...deck], 0); h.use(h.card('Delt').id); if (chosen.length) h.pick([...chosen]); assert.deepEqual(h.hand(), [...chosen]); assert.deepEqual(h.pile('Deck'), [])
  }
})

test('an ability from the hand puts itself under the deck, revealing it, and then draws', t => {
  const g = match(t, ['Plain'], ['Next'], ['Pitcha']); g.add(['Wet', 'Seed'], 0)
  const card = g.a.hand().find(c => c.front.name === 'Pitcha')!; g.use(card.id); assert.deepEqual(g.hand(), ['Seed']); assert.deepEqual(g.pile('Deck'), ['Pitcha', 'Wet']); assert.match(g.log(), /Pitcha/)
  const line = readPokemon({ name: 'Pitcha', text: CARDS.Pitcha.Text, hp: '100' })[0]
  assert.equal(line.kind, 'ability'); assert.equal(line.name, 'Pitch a Pitcha'); assert.equal(line.from, 'hand'); assert.equal(line.oncePerName, true)
})

test('matching basic Energy types add more damage', t => {
  for (const [a, b, n] of [[['Fire Energy'], ['Fire Energy'], 40], [['Fire Energy'], ['Water Energy'], 10], [['Odd Energy'], ['Odd Energy'], 10], [[], ['Fire Energy'], 10]] as const) {
    const g = match(t, ['Sync'], ['Plain'], [], { a: [...a], b: [...b] }); g.go('Sync'); assert.equal(g.harm('Plain'), n, `${a} vs ${b}`)
  }
})

test('a played Pokemon may discard the top cards, attach the matching Energy anywhere and end the turn', t => {
  const g = match(t, ['Wet'], ['Next'], ['Howler']); g.add(['Plain', 'Fire Energy', 'Water Energy', 'Seed', 'Zed', 'Fire Energy'], 0)
  g.bench('Howler'); if (g.q(0)?.choices.some(c => c.label === 'Use it')) g.say('Use it', 0)
  assert.deepEqual(g.tied('Howler'), ['Fire Energy', 'Fire Energy']); assert.deepEqual(g.gone().toSorted(), ['Seed', 'Water Energy', 'Zed']); assert.equal(g.data.turn.seat, 1)
  assert.doesNotMatch(g.log(), /Seed|Water Energy|Zed/)

  const h = match(t, ['Wet'], ['Next'], ['Howler']); h.add(['Fire Energy', 'Seed'], 0); h.bench('Howler'); if (h.q(0)?.choices.some(c => c.label === 'No')) h.say('No', 0)
  assert.deepEqual(h.tied('Howler'), []); assert.deepEqual(h.sorted('Deck'), ['Fire Energy', 'Seed']); assert.equal(h.data.turn.seat, 0)
})

test('more damage may be done for Energy and then the top cards are discarded', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Geyser'], ['Plain'], [], { a: ['Water Energy', 'Water Energy'] }); g.add(['Plain', 'Seed', 'Zed'], 0); g.go('Geyser')
    if (g.q(0)?.choices.some(c => c.label === (yes ? 'Yes' : 'No'))) g.say(yes ? 'Yes' : 'No', 0)
    assert.equal(g.harm('Plain'), yes ? 140 : 100); assert.equal(g.pile('Deck').length, yes ? 1 : 3); assert.equal(g.gone().length, yes ? 2 : 0)
  }
})

test('a revealed top of the opponent deck offers its attacks, uses one and shuffles back', t => {
  const g = match(t, ['Thief'], ['Plain']); g.add(['Huge', 'Bash', 'A Red Ball', 'Zap', 'Fire Energy', 'A Red Ball', 'A Red Ball', 'A Red Ball', 'A Red Ball', 'A Red Ball', 'A Red Ball'], 1)
  g.go('Haughty'); assert.match(g.log(), /Bash/); assert.match(g.log(), /Zap/)
  const q = g.q(0)!; assert.ok(q.choices.some(c => c.label.includes('Bash'))); assert.ok(q.choices.some(c => c.label.includes('Zap'))); assert.equal(q.choices.length, 3); assert.ok(!q.choices.some(c => c.label.includes('Huge'))); assert.ok(q.choices.some(c => c.label === 'No attack'))
  g.say(q.choices.find(c => c.label.includes('Bash'))!.label, 0)
  assert.equal(g.harm('Plain'), 30); const all = [...g.pile('Deck', 1), ...g.hand(1)]; assert.equal(all.length, 11); assert.deepEqual(all.filter(n => ['Bash', 'Huge', 'Zap'].includes(n)).toSorted(), ['Bash', 'Huge', 'Zap']); assert.doesNotMatch(g.log(), /Huge/)
  const h = match(t, ['Thief'], ['Plain']); h.add(['Bash'], 1); h.go('Haughty'); h.say('No attack', 0); assert.equal(h.harm('Plain'), 0); assert.ok(h.hand(1).includes('Bash'))
  const e = match(t, ['Thief'], ['Plain']); e.add(['A Red Ball', 'Fire Energy'], 1); e.go('Haughty'); assert.ok(!e.q(0)); assert.equal(e.harm('Plain'), 0); assert.deepEqual([...e.pile('Deck', 1), ...e.hand(1)].toSorted(), ['A Red Ball', 'Fire Energy'])
  const n = match(t, ['Thief'], ['Plain']); n.go('Haughty'); assert.ok(!n.q(0)); assert.deepEqual(n.pile('Deck', 1), [])
})

test('a triggered top look attaches Energy found to this Pokemon and discards the rest', t => {
  const g = match(t, ['Plain'], ['Next'], ['Grower']); g.add(['Fire Energy', 'Seed', 'Water Energy', 'Zed', 'Plain'], 0); g.bench('Grower'); if (g.q(0)?.choices.some(c => c.label === 'Use it')) g.say('Use it', 0)
  assert.deepEqual(g.tied('Grower'), ['Fire Energy', 'Water Energy']); assert.deepEqual(g.gone().toSorted(), ['Plain', 'Seed', 'Zed']); assert.doesNotMatch(g.log(), /Seed|Plain|Zed/)
})


test('the evolved-active ability is read with and without the repeated word and the singular card', () => {
  for (const text of [CARDS.Cinder.Text.split(' | ')[0], "Poke-Power: Falling Ash. When you play Cinder from your hand to evolve your Active Pokemon, you may discard the top 3 cards of your deck and then shuffle 3 basic Energy card from your discard pile into your deck. If you do, your opponent does the same."]) {
    const line = readPokemon({ name: 'Cinder', text, hp: '100' })[0]
    assert.equal(line.kind, 'ability'); assert.equal(line.name, 'Falling Ash'); assert.equal(line.when, 'evolve')
    assert.equal(JSON.stringify(line.needs), JSON.stringify({ on: { who: 'this' }, at: 'active' }))
  }
  const toy = readPokemon({ name: 'Toy', text: CARDS.Toy.Text, hp: '30' })[0]
  assert.equal(toy.kind, 'several')
  assert.equal(toy.parts.length, 2)
})

test('showing the top card of the opponent deck discards it only when it is a Trainer', t => {
  const g = match(t, ['Scorch'], ['Plain']); g.add(['Seed', 'A Red Ball'], 1); g.go('Scorch')
  assert.ok(!g.q(0) && !g.q(1)); assert.deepEqual(g.gone(1), ['A Red Ball']); assert.deepEqual([...g.pile('Deck', 1), ...g.hand(1)].toSorted(), ['Seed']); assert.match(g.log(), /A Red Ball/); assert.doesNotMatch(g.log(), /Seed/)

  const h = match(t, ['Scorch'], ['Plain']); h.add(['Seed', 'Zed'], 1); h.go('Scorch')
  assert.ok(!h.q(0) && !h.q(1)); assert.deepEqual(h.gone(1), []); assert.deepEqual([...h.pile('Deck', 1), ...h.hand(1)].toSorted(), ['Seed', 'Zed']); assert.match(h.log(), /Zed/); assert.doesNotMatch(h.log(), /Seed/)

  const e = match(t, ['Scorch'], ['Plain']); e.go('Scorch'); assert.ok(!e.q(0) && !e.q(1)); assert.deepEqual(e.gone(1), []); assert.deepEqual(e.pile('Deck', 1), [])
})

test('sharing a name among the revealed top cards sends all of that name to the hand and shuffles the rest', t => {
  const g = match(t, ['Plain'], ['Next'], ['Arcader']); g.add(['Plain', 'Seed', 'Plain'], 0); g.play('Arcader')
  assert.ok(!g.q(0)); assert.deepEqual(g.hand().toSorted(), ['Plain', 'Plain']); assert.deepEqual(g.pile('Deck'), ['Seed'])
  assert.match(g.log(), /Plain/); assert.match(g.log(), /Seed/)

  const h = match(t, ['Plain'], ['Next'], ['Arcader']); h.add(['Plain', 'Next', 'Seed'], 0); h.play('Arcader')
  assert.deepEqual(h.hand(), []); assert.deepEqual(h.pile('Deck').toSorted(), ['Next', 'Plain', 'Seed']); assert.match(h.log(), /Plain/); assert.match(h.log(), /Next/); assert.match(h.log(), /Seed/)

  const e = match(t, ['Plain'], ['Next'], ['Arcader']); e.add(['Fire Energy', 'Water Energy', 'Odd Energy'], 0); e.play('Arcader')
  assert.deepEqual(e.hand().toSorted(), ['Fire Energy', 'Water Energy']); assert.deepEqual(e.pile('Deck'), ['Odd Energy'])

  const a = match(t, ['Plain'], ['Next'], ['Arcader']); a.add(['Zed', 'Zed', 'Zed'], 0); a.play('Arcader')
  assert.deepEqual(a.hand().toSorted(), ['Zed', 'Zed', 'Zed']); assert.deepEqual(a.pile('Deck'), [])

  const s = match(t, ['Plain'], ['Next'], ['Arcader']); s.add(['Plain', 'Plain'], 0); s.play('Arcader')
  assert.deepEqual(s.hand().toSorted(), ['Plain', 'Plain']); assert.deepEqual(s.pile('Deck'), [])

  const z = match(t, ['Plain'], ['Next'], ['Arcader']); z.play('Arcader'); assert.ok(!z.q(0)); assert.deepEqual(z.hand(), []); assert.deepEqual(z.pile('Deck'), [])
})

test('the opponent looks and may show basic Energy first, then the attacker does, and then both shuffle', t => {
  const g = match(t, ['Flipper'], ['Plain']); g.add(['Plain', 'Zed', 'Fire Energy', 'Seed', 'Water Energy'], 0); g.add(['Next', 'Fire Energy', 'Water Energy', 'Zed'], 1)
  g.go('Flip Find')
  assert.ok(!g.q(0), 'the opponent decides first'); const bq = g.q(1)!; assert.ok(bq.cards)
  assert.deepEqual(bq.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy']); assert.ok(!g.q(0)?.cards)
  g.pick(['Fire Energy'], 1); assert.deepEqual(g.hand(1), ['Fire Energy']); assert.match(g.log(), /Fire Energy/); assert.doesNotMatch(g.log(), /Zed|Next|Seed/)
  const aq = g.q(0)!; assert.ok(aq.cards); assert.deepEqual(aq.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  g.pick(['Water Energy'], 0); assert.ok(!g.q(0) && !g.q(1)); assert.deepEqual(g.hand(0), ['Water Energy'])
  assert.deepEqual(g.pile('Deck', 0).toSorted(), ['Fire Energy', 'Plain', 'Seed', 'Zed']); assert.deepEqual([...g.pile('Deck', 1), ...g.hand(1)].toSorted(), ['Fire Energy', 'Next', 'Water Energy', 'Zed'])
  assert.match(g.log(), /Water Energy/); assert.doesNotMatch(g.log(), /Seed|Next|Zed|Plain/)

  const n = match(t, ['Flipper'], ['Plain']); n.add(['Plain', 'Water Energy'], 0); n.add(['Next', 'Fire Energy'], 1); n.go('Flip Find')
  n.pick([], 1); n.pick([], 0); assert.ok(!n.q(0) && !n.q(1)); assert.deepEqual(n.hand(0), [])
  assert.deepEqual(n.pile('Deck', 0).toSorted(), ['Plain', 'Water Energy']); assert.deepEqual([...n.pile('Deck', 1), ...n.hand(1)].toSorted(), ['Fire Energy', 'Next'])
  assert.doesNotMatch(n.log(), /Fire Energy|Water Energy|Plain|Next/)

  const e = match(t, ['Flipper'], ['Plain']); e.add([], 0); e.add(['Fire Energy'], 1); e.go('Flip Find')
  e.pick(['Fire Energy'], 1); assert.ok(!e.q(0)); assert.deepEqual(e.hand(1), ['Fire Energy']); assert.deepEqual(e.pile('Deck', 0), []); assert.deepEqual(e.pile('Deck', 1), [])

  const z = match(t, ['Flipper'], ['Plain']); z.add(['Zed'], 1); z.go('Flip Find')
  z.pick([], 1); assert.ok(!z.q(0)); assert.deepEqual([...z.pile('Deck', 1), ...z.hand(1)], ['Zed'])
})

test('evolving the Active Pokemon lets both players discard the top cards and shuffle basic Energy back', t => {
  const g = match(t, ['Seed'], ['Plain'], ['Cinder']); g.add(['Zed', 'Next', 'Wet', 'A Red Ball'], 0); g.add(['Huge', 'Zap', 'Plain', 'A Red Ball'], 1)
  g.add(['Fire Energy', 'Fire Energy', 'Water Energy'], 0, g.rules.discard!); g.add(['Fire Energy', 'Water Energy', 'Water Energy'], 1, g.rules.discard!)
  const hand = g.a.hand().find(c => c.front.name === 'Cinder')!; g.a.do({ do: 'evolve', id: hand.id, on: g.card('Seed').id })
  assert.ok(g.q(0)?.choices.some(c => c.label === 'Use it')); g.say('Use it', 0); assert.ok(!g.q(0))
  assert.deepEqual(g.pile('Deck', 0).toSorted(), ['Fire Energy', 'Fire Energy', 'Water Energy', 'Zed'])
  assert.deepEqual(g.pile('Deck', 1).toSorted(), ['Fire Energy', 'Huge', 'Water Energy', 'Water Energy'])
  assert.deepEqual(g.gone(0), ['A Red Ball', 'Next', 'Wet']); assert.deepEqual(g.gone(1), ['A Red Ball', 'Plain', 'Zap'])
  assert.doesNotMatch(g.log(), /A Red Ball|Next|Wet|Plain|Zap/)

  const h = match(t, ['Seed'], ['Plain'], ['Cinder']); h.add(['Zed', 'Next', 'Wet', 'A Red Ball'], 0); h.add(['Huge', 'Zap', 'Plain', 'A Red Ball'], 1)
  h.add(['Fire Energy', 'Fire Energy', 'Water Energy'], 0, h.rules.discard!); h.add(['Fire Energy', 'Water Energy', 'Water Energy'], 1, h.rules.discard!)
  const card = h.a.hand().find(c => c.front.name === 'Cinder')!; h.a.do({ do: 'evolve', id: card.id, on: h.card('Seed').id }); h.say('No', 0)
  assert.deepEqual(h.pile('Deck', 0), ['Zed', 'Next', 'Wet', 'A Red Ball']); assert.deepEqual(h.gone(0), ['Fire Energy', 'Fire Energy', 'Water Energy'])

  const b = match(t, ['Plain', 'Seed'], ['Plain'], ['Cinder']); b.add(['Zed', 'Next', 'Wet', 'A Red Ball'], 0); b.add(['Fire Energy', 'Fire Energy', 'Water Energy'], 0, b.rules.discard!)
  const bc = b.a.hand().find(c => c.front.name === 'Cinder')!; b.a.do({ do: 'evolve', id: bc.id, on: b.card('Seed').id }); assert.ok(!b.q(0))
  assert.deepEqual(b.pile('Deck', 0), ['Zed', 'Next', 'Wet', 'A Red Ball']); assert.deepEqual(b.gone(0), ['Fire Energy', 'Fire Energy', 'Water Energy'])
})

test('a Trainer played as a Basic Pokemon can discard its attached cards and go to the bottom of the deck', t => {
  const g = match(t, ['Toy'], ['Plain'], [], { a: ['Fire Energy', 'Odd Energy'] }); g.add(['Zed', 'Seed'], 0)
  g.use(g.card('Toy').id); assert.ok(!g.q(0)); assert.equal(g.card('Toy'), undefined)
  assert.deepEqual(g.pile('Deck'), ['Toy', 'Zed', 'Seed']); assert.deepEqual(g.gone().toSorted(), ['Fire Energy', 'Odd Energy'])
  const h = match(t, ['Plain', 'Toy'], ['Plain']); const toy = h.card('Toy')!; h.use(toy.id); assert.ok(!h.q(0)); assert.ok(h.card('Toy'))
})
