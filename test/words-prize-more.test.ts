import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const tool = (Text: string) => ({ Stage: 'Trainer - Item - Pokemon Tool', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium comes into play.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Side: mon(undefined, { Type: 'Water' }), Other: mon(undefined, { Type: 'Water' }),
  Frail: mon(undefined, { HP: '50' }), Two: mon(undefined, { Type: 'Water' }), Three: mon(undefined, { Type: 'Water' }), Moss: mon(), Tide: mon(), Pebble: mon(), Spriglet: mon(), Wisplet: mon(), Runelet: mon(), Glimlet: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  'Shade GX': mon('[D] Tap: 50 damage.', { Stage: 'Basic (GX)', Type: 'Darkness', HP: '150' }),
  'Dusk EX': mon('[D] Tap: 50 damage.', { Stage: 'Basic (EX)', Type: 'Darkness', HP: '150' }),
  Binder: mon("[D][C][+] Dark Pull GX: Put 2 in any combination of [D] Pokemon-GX and [D] Pokemon-EX from your discard pile onto your Bench. If this Pokemon has at least 1 extra Energy attached to it (in addition to this attack's cost), attach 2 Energy cards from your discard pile to each Pokemon that you put onto your Bench in this way. (You can't use more than 1 GX attack in a game.)", { Type: 'Darkness', HP: '300' }),
  Tossy: mon("[W][W][+] Lucky Flip GX: 10+ damage. Flip a coin. If heads, this attack does 100 more damage. If this Pokemon has at least 6 extra [W] Energy attached to it (in addition to this attack's cost), flip 10 coins instead, and this attack does 100 more damage for each heads. (You can't use more than 1 GX attack in a game.)", { Type: 'Water', HP: '300' }),
  Wing: mon("[R][R][L][L][+] Break Wing GX: This attack does 170 damage to 1 of your opponent's Benched Pokemon. If you played Boon from your hand during this turn, this attack also does 170 damage to 1 of your opponent's other Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) (You can't use more than 1 GX attack in a game.)", { HP: '300' }),
  Boon: supporter('Draw a card.'),
  Tally: mon('[C] Tally: 20+ damage. This attack does 100 more damage for each Prize card your opponent took during their last turn.'),
  Taker: mon('[C] Take: Take 2 Prize cards.'),
  Push: mon('[C] Push: You can use this attack only if you have at least 3 more Prize cards remaining than your opponent. Attach all [L] Energy cards from your discard pile to your Pokemon in any way you like.', { Type: 'Lightning' }),
  Burst: mon('[L] Burst: Choose Basic [L] Energy cards from your discard pile up to the number of Prize cards your opponent has taken and attach them to your Pokemon in any way you like.', { Type: 'Lightning' }),
  Zaplet: mon("[L] Share: Choose Basic [L] Energy cards from your discard pile up to the amount of Energy attached to all of your opponent's Pokemon and attach them to your [L] Pokemon in any way you like.", { Type: 'Lightning' }),
  Spark: mon(undefined, { Type: 'Lightning' }),
  AllPeek: item('Look at all of your face down Prize cards!'),
  OnePeek: mon('Poke-Power: Glimpse. Once during your turn (before your attack), you may look at 1 of your Prize cards. Return that Prize card face down. This power can be used even if this Pokemon is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage.'),
  SwapTop: item('Look at the top card of your deck. You may switch that card with 1 of your face-down Prize cards. (The cards stay face down.)'),
  PeekSwap: mon('[C] Peek Swap: Look at your Prize cards without showing your opponent. Choose 1 of the Prize cards and switch it with the top card of your deck without looking at the top card of your deck. If you have no cards in your deck, this attack does nothing.'),
  Reprize: item("Look at your opponent's Prize cards. You may have your opponent shuffle them into their deck. If you do, your opponent takes that many cards from the top of their deck and sets them aside as their new Prize cards (without looking at them)."),
  AskGift: supporter('Ask your opponent if each player may take a Prize card. If yes, each player takes a Prize card. If no, you draw 4 cards.'),
  AskDraw: mon('[C] Plead: Ask your opponent if you may draw 2 cards. If yes, draw 2 cards. If no, this attack does 20 damage to the Defending Pokemon.'),
  One: mon("Poke-Power: Nod. Once during your turn (before your attack), if you have One, Two, and Three on your Bench, you may ask your opponent to take a Prize card. If he or she does, you take a Prize card. If he or she doesn't, draw a card. | [C] Tap: 50 damage."),
  Market: stadium("When a [R] Pokemon (yours or your opponent's) that has any [R] Energy attached to it is Knocked Out by damage from an opponent's attack, that player takes 1 fewer Prize card. Whenever any player plays an Item or Supporter card from their hand, prevent all effects of that card done to this Stadium card. | " + STADIUM_RULE),
  Ember: mon('[C] Tap: 50 damage. | When your Pokemon-GX is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (GX)', HP: '40' }),
  Emblem: mon('[C] Tap: 50 damage. | When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', Type: 'Water', HP: '60' }),
  Smack: mon('[C] Smack: 100 damage.'),
  Ribbon: tool("Attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached. | If the Pokemon V this card is attached to has ''Emblem'' in its name and is Knocked Out by damage from an attack from your opponent's Pokemon, that player takes 1 fewer Prize card. | You may play any number of Item cards during your turn."),
}

function match(t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  let flips = 0; const coins = opts.coins ?? [true]; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const v = (seat = 0) => (seat ? g.b : g.a)
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const hand = (seat = 0) => pile(HAND, seat).toSorted()
  const answer = (port: string, value?: number, seat = 0) => {
    const q = g.q(v(seat)); assert.ok(q, `expected a question for seat ${seat}`)
    const c = q.choices.find(c => c.port === port && (value === undefined || c.value === value)); assert.ok(c, `no ${port} ${value} among ${q.choices.map(c => `${c.port}:${c.value}:${c.label}`).join(', ')}`)
    v(seat).do({ do: 'answer', step: q.step, port, ...(value === undefined ? {} : { value }) })
  }
  const off = (seat = 1) => { const q = g.q(v(seat)); assert.ok(q, 'expected a Knock Out question'); const c = q.choices[0]; v(seat).do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  const pick = (names: string[], seat = 0) => {
    const q = g.q(v(seat)); assert.ok(q?.cards, `nothing to pick ${names.join(', ')} from`)
    const ids: string[] = []; for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    v(seat).do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const play = (name: string, seat = 0) => g.put(v(seat), name, 1.32, -0.72, true)
  const go = (name: string, seat = 0) => {
    const vv = v(seat); vv.do({ do: 'attack' })
    const q = g.q(vv); assert.ok(q, 'no attack question')
    const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `no attack ${name} in ${q.choices.map(c => c.label).join(', ')}`)
    vv.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  }
  const ability = (name: string, seat = 0) => {
    const vv = v(seat); vv.do({ do: 'ability', id: g.card(name, seat)!.id })
    const q = g.q(vv); if (q?.choices.some(c => c.port === 'power')) vv.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  }
  const turn = (seat: number) => { if (g.data.turn.seat === seat) return; v(g.data.turn.seat ?? 0).do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, seat) }
  const attached = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name) : [] }
  const layStadium = (name: string) => { add([name], 0, HAND); const c = g.data.seats[0].piles[HAND].find(c => g.data.prints[c.print].name === name)!; v(0).do({ do: 'pile', ids: [c.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' }) }
  const logs = (seat = 0) => v(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  return { ...g, game, rules, add, pile, hand, answer, off, pick, play, go, ability, turn, attached, layStadium, logs, flips: () => flips }
}

test('the invented cards for extra Prize and GX wordings are all read', () => {
  for (const [name, fields] of Object.entries(CARDS)) {
    if (['Plain', 'Next', 'Wet', 'Side', 'Other', 'Frail', 'Two', 'Three', 'Tossy', 'Fire Energy', 'Water Energy', 'Darkness Energy', 'Lightning Energy', 'Shade GX', 'Dusk EX', 'Ember', 'Emblem', 'Smack'].includes(name)) continue
    assert.ok(readPokemon({ name, text: fields.Text, hp: fields.HP }).every(l => l.kind !== 'manual'), name)
  }
})

test('extra Energy attaches cards to each Pokemon put onto the Bench in this way', t => {
  const g = match(t, ['Binder'], ['Plain'], { on: { a: ['Darkness Energy', 'Water Energy'] } })
  g.add(['Shade GX', 'Dusk EX'], 0, 'Discard'); g.add(['Darkness Energy', 'Darkness Energy', 'Water Energy', 'Water Energy'], 0, 'Discard')
  g.go('Dark Pull')
  assert.ok(!g.q(), 'without extra Energy nothing is attached')
  assert.deepEqual([g.slot('Shade GX'), g.slot('Dusk EX')], ['bench', 'bench'])
  assert.deepEqual([g.attached('Shade GX'), g.attached('Dusk EX')], [[], []])

  const h = match(t, ['Binder'], ['Plain'], { on: { a: ['Darkness Energy', 'Water Energy', 'Water Energy'] } })
  h.add(['Shade GX', 'Dusk EX'], 0, 'Discard'); h.add(['Darkness Energy', 'Water Energy', 'Water Energy'], 0, 'Discard')
  h.go('Dark Pull')
  assert.deepEqual(h.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Darkness Energy', 'Water Energy', 'Water Energy'])
  h.pick(['Darkness Energy', 'Water Energy'])
  assert.ok(!h.q())
  assert.deepEqual([h.attached('Shade GX').length, h.attached('Dusk EX').length].toSorted(), [1, 2], 'the last one goes to the second Pokemon')

  const i = match(t, ['Binder'], ['Plain'], { on: { a: ['Darkness Energy', 'Water Energy', 'Water Energy'] } })
  i.add(['Shade GX', 'Dusk EX'], 0, 'Discard'); i.add(['Darkness Energy', 'Darkness Energy', 'Water Energy', 'Water Energy'], 0, 'Discard')
  i.go('Dark Pull')
  i.pick(['Darkness Energy', 'Darkness Energy'])
  assert.ok(!i.q())
  assert.deepEqual([i.attached('Shade GX').length, i.attached('Dusk EX').length], [2, 2])
  assert.deepEqual([...i.attached('Shade GX'), ...i.attached('Dusk EX')].toSorted(), ['Darkness Energy', 'Darkness Energy', 'Water Energy', 'Water Energy'])
})

test('six extra Energy changes one coin into ten, and counts heads for damage', t => {
  const run = (energies: string[], coins: boolean[]) => {
    const g = match(t, ['Tossy'], ['Plain'], { on: { a: energies }, coins }); g.go('Lucky Flip'); assert.ok(!g.q()); return { dmg: g.harm('Plain'), flips: g.flips() }
  }
  assert.deepEqual(run(['Water Energy', 'Water Energy'], [true]), { dmg: 110, flips: 1 })
  assert.deepEqual(run(['Water Energy', 'Water Energy'], [false]), { dmg: 10, flips: 1 })
  assert.deepEqual(run([...Array<string>(8).fill('Water Energy')], [true, true, true, false, false, false, false, false, false, false]), { dmg: 310, flips: 10 })
  assert.deepEqual(run([...Array<string>(7).fill('Water Energy'), 'Fire Energy'], [true]), { dmg: 110, flips: 1 }, 'six extra of the type, not seven total')
})

test('a GX attack hits one Benched Pokemon, and another only after the named Supporter', t => {
  const g = match(t, ['Wing'], ['Plain', 'Wet', 'Side'], { on: { a: ['Fire Energy', 'Fire Energy', 'Lightning Energy', 'Lightning Energy'] } })
  g.go('Break Wing'); assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Side', 'Wet'])
  g.pick(['Wet']); assert.ok(!g.q()); assert.deepEqual(['Wet', 'Side'].map(n => g.harm(n)), [170, 0])

  const h = match(t, ['Wing'], ['Plain', 'Wet', 'Side', 'Other'], { on: { a: ['Fire Energy', 'Fire Energy', 'Lightning Energy', 'Lightning Energy'] }, hand: ['Boon'] })
  h.play('Boon'); h.go('Break Wing'); h.pick(['Wet'])
  assert.deepEqual(h.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Other', 'Side'], 'the first one cannot be chosen twice')
  h.pick(['Side']); assert.ok(!h.q()); assert.deepEqual(['Wet', 'Side', 'Other'].map(n => h.harm(n)), [170, 170, 0])

  const one = match(t, ['Wing'], ['Plain', 'Wet'], { on: { a: ['Fire Energy', 'Fire Energy', 'Lightning Energy', 'Lightning Energy'] }, hand: ['Boon'] })
  one.play('Boon'); one.go('Break Wing'); assert.ok(!one.q()); assert.equal(one.harm('Wet'), 170)
})

test('Prize cards taken on the last turn add damage, and a lead in Prizes allows the attack', t => {
  const g = match(t, ['Tally'], ['Taker'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } })
  g.add(Array<string>(4).fill('Plain'), 1, 'Prizes'); g.add(['Plain'], 0, 'Prizes')
  g.turn(1); g.go('Take', 1); assert.ok(!g.q()); assert.equal(g.pile('Prizes', 1).length, 2)
  g.go('Tally'); assert.ok(!g.q()); assert.equal(g.harm('Taker'), 220)
  const h = match(t, ['Tally'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.add(['Plain'], 0, 'Prizes'); h.go('Tally'); assert.ok(!h.q()); assert.equal(h.harm('Plain'), 20)

  for (const [mine, theirs, ok] of [[5, 2, true], [4, 2, false]] as const) {
    const p = match(t, ['Push'], ['Plain'], { on: { a: ['Lightning Energy'] } }); p.add(Array<string>(mine).fill('Plain'), 0, 'Prizes'); p.add(Array<string>(theirs).fill('Plain'), 1, 'Prizes'); p.add(['Lightning Energy', 'Lightning Energy'], 0, 'Discard')
    p.a.do({ do: 'attack' }); const q = p.q(), c = q?.choices.find(c => c.port === 'attack' && c.label.startsWith('Push'))
    assert.equal(!!c, ok, `${mine} against ${theirs}`)
    if (c) { p.a.do({ do: 'answer', step: q!.step, port: 'attack', value: c.value }); assert.ok(!p.q()); assert.deepEqual(p.attached('Push').toSorted(), ['Lightning Energy', 'Lightning Energy', 'Lightning Energy']) }
  }
})

test('as many Basic Energy cards as the opponent took are chosen and attached', t => {
  const g = match(t, ['Burst'], ['Plain'], { on: { a: ['Lightning Energy'] } })
  g.add(Array<string>(4).fill('Plain'), 1, 'Prizes'); g.add(Array<string>(3).fill('Lightning Energy'), 0, 'Discard')
  g.go('Burst')
  assert.equal(g.q()?.cards?.filter(c => c.ok).length, 3); assert.equal(g.q()?.least, 0); assert.equal(g.q()?.most, 2)
  g.pick(['Lightning Energy', 'Lightning Energy']); assert.ok(!g.q())
  assert.equal(g.attached('Burst').length, 3); assert.deepEqual(g.pile('Discard').filter(n => n === 'Lightning Energy').length, 1)

  const h = match(t, ['Burst'], ['Plain'], { on: { a: ['Lightning Energy'] } })
  h.add(Array<string>(6).fill('Plain'), 1, 'Prizes'); h.add(['Lightning Energy'], 0, 'Discard'); h.go('Burst'); assert.ok(!h.q()); assert.deepEqual(h.attached('Burst'), ['Lightning Energy'], 'with none taken, nothing is attached')

  const z = match(t, ['Zaplet', 'Spark', 'Wet'], ['Plain'], { on: { a: ['Lightning Energy'], b: ['Fire Energy'] } })
  z.add(['Lightning Energy', 'Lightning Energy'], 0, 'Discard'); z.go('Share')
  assert.equal(z.q()?.most, 1); z.pick(['Lightning Energy'])
  assert.deepEqual(z.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Spark', 'Zaplet'], 'only the matching type can be chosen')
  z.pick(['Spark']); assert.ok(!z.q()); assert.deepEqual(z.attached('Spark'), ['Lightning Energy']); assert.deepEqual(z.attached('Wet'), [])
})

test('looking at Prize cards shows them only to the one who looks, and a power works while Asleep', t => {
  const g = match(t, ['OnePeek'], ['Plain'], { hand: ['AllPeek'] })
  g.add(['Wet', 'Next'], 0, 'Prizes'); g.lines(g.b); g.play('AllPeek')
  assert.deepEqual(g.q()?.cards?.map(c => c.front.name), ['Wet', 'Next']); assert.ok(!g.q(g.b))
  g.answer('pick'); assert.ok(!g.q())
  assert.doesNotMatch(g.logs(1), /Wet|Next/)

  const h = match(t, ['OnePeek'], ['Plain']); h.add(['Wet', 'Next'], 0, 'Prizes'); h.card('OnePeek').turn = 3
  h.ability('OnePeek'); assert.deepEqual(h.q()?.choices.map(c => c.label), ['1', '2']); assert.equal(h.q()?.cards, undefined)
  h.answer('n', 1); assert.deepEqual(h.q()?.cards?.map(c => c.front.name), ['Next']); assert.ok(!h.q(h.b)); h.answer('pick')
  assert.ok(!h.q()); assert.doesNotMatch(h.logs(1), /Wet|Next/)
})

test('a chosen face-down Prize and the top card of a deck change places, unless the deck is empty', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['SwapTop'] })
  g.add(['Next', 'Wet'], 0, 'Prizes'); g.add(['Plain', 'Side', 'Other'], 0)
  const top = g.pile('Deck').at(-1)
  g.lines(g.b); g.play('SwapTop'); assert.deepEqual(g.q()?.cards?.map(c => c.front.name), [top])
  g.answer('pick'); g.answer('yes'); assert.deepEqual(g.q()?.choices.map(c => c.label), ['1', '2'])
  g.answer('n', 1); assert.ok(!g.q())
  assert.equal(g.pile('Deck').at(-1), 'Wet'); assert.equal(g.pile('Prizes')[1], top); assert.deepEqual(g.data.seats[0].piles.Prizes.map(c => c.up), [false, false])
  assert.doesNotMatch(g.logs(1), /Wet|Plain|Side|Other/)

  const h = match(t, ['PeekSwap'], ['Plain'], { on: { a: ['Fire Energy'] } })
  h.add(['Next', 'Wet'], 0, 'Prizes'); h.go('Peek Swap'); assert.ok(!h.q(), 'no deck, so the attack does nothing'); assert.deepEqual(h.pile('Prizes'), ['Next', 'Wet'])
  const i = match(t, ['PeekSwap'], ['Plain'], { on: { a: ['Fire Energy'] } })
  i.add(['Next', 'Wet'], 0, 'Prizes'); i.add(['Plain', 'Side', 'Other'], 0); i.go('Peek Swap')
  assert.deepEqual(i.q()?.cards?.map(c => c.front.name), ['Next', 'Wet']); i.answer('pick')
  assert.deepEqual(i.q()?.choices.map(c => c.label), ['1', '2']); i.answer('n', 0)
  assert.ok(!i.q()); assert.equal(i.pile('Deck').at(-1), 'Next'); assert.deepEqual(i.pile('Prizes'), ['Other', 'Wet']); assert.ok(!i.logs(1).includes('Next'))
})

test("the opponent's Prizes may be shuffled away and replaced without looking", t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Reprize'] })
  g.add(['Moss', 'Tide', 'Pebble'], 1, 'Prizes'); g.add(['Spriglet', 'Wisplet', 'Runelet', 'Glimlet'], 1)
  g.lines(g.b); g.play('Reprize')
  assert.deepEqual(g.q(g.a)?.cards?.map(c => c.front.name).toSorted(), ['Moss', 'Pebble', 'Tide']); assert.equal(g.q(g.b)?.cards, undefined)
  g.answer('pick'); g.answer('no'); assert.ok(!g.q()); assert.deepEqual(g.pile('Prizes', 1).toSorted(), ['Moss', 'Pebble', 'Tide'])

  const h = match(t, ['Plain'], ['Plain'], { hand: ['Reprize'] })
  h.add(['Moss', 'Tide', 'Pebble'], 1, 'Prizes'); h.add(['Spriglet', 'Wisplet', 'Runelet', 'Glimlet'], 1)
  h.lines(h.b); h.play('Reprize'); h.answer('pick'); h.answer('yes'); assert.ok(!h.q())
  assert.equal(h.pile('Prizes', 1).length, 3); assert.equal(h.pile('Deck', 1).length, 4); assert.ok(h.data.seats[1].piles.Prizes.every(c => !c.up))
  assert.deepEqual([...h.pile('Prizes', 1), ...h.pile('Deck', 1)].toSorted(), ['Glimlet', 'Moss', 'Pebble', 'Runelet', 'Spriglet', 'Tide', 'Wisplet'])
  assert.doesNotMatch(h.logs(0), /Spriglet|Wisplet|Runelet|Glimlet/)
})

test('the opponent decides whether each player takes a Prize, and decides whether cards are drawn', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['AskGift'] }); g.add(['Next', 'Wet'], 0, 'Prizes'); g.add(['Side', 'Other'], 1, 'Prizes')
  g.play('AskGift'); assert.ok(!g.q(g.a)); g.answer('yes', undefined, 1); assert.ok(!g.q())
  assert.deepEqual([g.pile('Prizes').length, g.pile('Prizes', 1).length], [1, 1]); assert.deepEqual([g.hand().length, g.hand(1).length], [1, 1])

  const h = match(t, ['Plain'], ['Plain'], { hand: ['AskGift'] }); h.add(['Next', 'Wet'], 0, 'Prizes'); h.add(['Side', 'Other'], 1, 'Prizes'); h.add(['Plain', 'Next', 'Wet', 'Side'], 0)
  h.play('AskGift'); h.answer('no', undefined, 1); assert.ok(!h.q())
  assert.deepEqual([h.pile('Prizes').length, h.pile('Prizes', 1).length], [2, 2]); assert.equal(h.hand().length, 4)

  const a = match(t, ['AskDraw'], ['Plain'], { on: { a: ['Fire Energy'] } }); a.add(['Next', 'Wet'], 0)
  a.go('Plead'); a.answer('yes', undefined, 1); assert.ok(!a.q()); assert.deepEqual(a.hand(), ['Next', 'Wet']); assert.equal(a.harm('Plain'), 0)
  const b = match(t, ['AskDraw'], ['Plain'], { on: { a: ['Fire Energy'] } }); b.add(['Next', 'Wet'], 0)
  b.go('Plead'); b.answer('no', undefined, 1); assert.ok(!b.q()); assert.deepEqual(b.hand(), []); assert.equal(b.harm('Plain'), 20)
})

test('an Ability asks the opponent to take a Prize, and taking it gives one back', t => {
  const g = match(t, ['Plain', 'One', 'Two', 'Three'], ['Plain'])
  g.add(['Wet', 'Next'], 0, 'Prizes'); g.add(['Side', 'Other'], 1, 'Prizes')
  g.ability('One'); assert.ok(!g.q(g.a)); g.answer('yes', undefined, 1); assert.ok(!g.q())
  assert.deepEqual([g.pile('Prizes').length, g.pile('Prizes', 1).length], [1, 1]); assert.equal(g.hand().length, 1); assert.equal(g.hand(1).length, 1)

  const h = match(t, ['Plain', 'One', 'Two', 'Three'], ['Plain'])
  h.add(['Wet', 'Next'], 0, 'Prizes'); h.add(['Side', 'Other'], 1, 'Prizes'); h.add(['Plain'], 0)
  h.ability('One'); h.answer('no', undefined, 1); assert.ok(!h.q())
  assert.deepEqual([h.pile('Prizes').length, h.pile('Prizes', 1).length], [2, 2]); assert.deepEqual(h.hand(), ['Plain'])

  const u = match(t, ['One', 'Two', 'Three'], ['Plain']); u.add(['Wet'], 0, 'Prizes')
  u.a.do({ do: 'ability', id: u.card('One')!.id }); assert.equal(u.q() ?? null, null, 'it has to be on the Bench with the others')
})

test('a Stadium and a Tool each take one Prize fewer when the chosen Pokemon is Knocked Out', t => {
  const g = match(t, ['Plain'], ['Ember'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] } }); g.add(['Wet', 'Next'], 0, 'Prizes'); g.layStadium('Market')
  g.go('Tap'); g.off(1); assert.ok(!g.q()); assert.equal(g.pile('Prizes', 0).length, 1, 'two Prizes become one')

  const h = match(t, ['Plain'], ['Ember'], { on: { a: ['Fire Energy'] } }); h.add(['Wet', 'Next'], 0, 'Prizes'); h.layStadium('Market')
  h.go('Tap'); h.off(1); assert.ok(!h.q()); assert.equal(h.pile('Prizes', 0).length, 0, 'no [R] Energy, so both Prizes are taken')

  const r = match(t, ['Emblem'], ['Smack'], { on: { a: ['Ribbon'], b: ['Fire Energy'] } }); r.add(['Wet', 'Next', 'Side'], 1, 'Prizes')
  r.turn(1); r.go('Smack', 1); r.off(0); assert.ok(!r.q()); assert.equal(r.pile('Prizes', 1).length, 2, 'the Tool takes one fewer')

  const n = match(t, ['Emblem'], ['Smack'], { on: { b: ['Fire Energy'] } }); n.add(['Wet', 'Next', 'Side'], 1, 'Prizes')
  n.turn(1); n.go('Smack', 1); n.off(0); assert.ok(!n.q()); assert.equal(n.pile('Prizes', 1).length, 1, 'without the named Tool no Prize is saved')
})
