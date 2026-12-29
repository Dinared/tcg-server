import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), WAY = 'in any way you like', PUT = (k: string) => `Shuffle ${k} from your discard pile into your deck.`
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon("[C] Grow: Search your deck for a card that evolves from Seed, reveal it, and put it into your hand. Then, shuffle your deck."), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, Reed: { ...mon(), Stage: 'Stage 1 - Zed' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, Cape: { Stage: 'Trainer - Item - Pokemon Tool', Text: 'Look at this.' }, Field: { Stage: 'Trainer - Stadium', Text: 'Look around.' },
  Glance: mon("[C] Glance: Look at the top card of your opponent's deck."), Mixer: mon("[C] Mix: Look at the top card of your opponent's deck. You may have your opponent shuffle their deck."),
  Spread: item(`Look at the top 3 cards of your deck and attach up to 2 Basic Energy cards you find there to your Benched [R] Pokemon ${WAY}. Shuffle the other cards back into your deck.`), Burst: item(`Discard the top 3 cards of your deck, and attach any Energy cards you discarded in this way to your Benched [R] Pokemon ${WAY}.`),
  Bounce: mon("[C] Bounce: Put 2 of your opponent's Benched Pokemon and all cards attached to them into your opponent's hand."), Freeze: mon('[C] Freeze: Discard all Energy from both Active Pokemon.'),
  Give: mon("[C] Give: Move 2 damage counters from each of your Pokemon to 1 of your opponent's Pokemon."), Pour: mon("[C] Pour: Move all damage counters from each of your Pokemon to your opponent's Active Pokemon."),
  Straw: mon('[C] Straw: 80x damage. Your opponent reveals their hand, and this attack does 80 damage for each Energy card you find there.'), Flare: mon("[C] Flare: 80+ damage. Your opponent reveals their hand. This attack does 40 more damage for each Energy card in your opponent's hand."),
  Lone: item('You can play this card only when it is the last card in your hand. Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck. If you searched your deck in this way, draw 2 cards.'),
  Light: mon('[C] Light: 60 damage. The Retreat Cost for Light is 0 until the end of your next turn.', { 'Retreat Cost': '2' }), Backup: item(`Choose 1 or more: - ${PUT('a Pokemon')} - ${PUT('a Pokemon Tool card')} - ${PUT('a Stadium card')} - ${PUT('an Energy card')}`),
  Nap: item('Flip a coin. If heads, the Defending Pokemon is now Asleep.'), Crash: item("You may draw up to 5 cards, then your opponent may draw up to 5 cards. Your turn is over now (you don't get to attack)."),
  Porter: mon('Ability: Porter. When you play this Pokemon from your hand onto your Bench during your turn, you may search your deck for a Pokemon Tool card and attach it to this Pokemon. Then, shuffle your deck. | [C] Tap: 50 damage.'),
  Return: mon('Ability: Return. When you play this Pokemon from your hand onto your Bench during your turn, you may return all Energy attached to 1 of your Pokemon to your hand. | [C] Tap: 50 damage.'),
  Jam: mon(`Ability: Jam. When you play this Pokemon from your hand onto your Bench during your turn, you may attach up to 3 Energy cards from your opponent's discard pile to your opponent's Pokemon ${WAY}. | [C] Tap: 50 damage.`),
}
const match = (t: TestContext, anns: string[], bobs: string[], more: { hand?: string[]; deck?: string[]; theirs?: string[]; on?: { a?: string[]; b?: string[] } } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy', ...more.on?.a ?? []], b: more.on?.b }, more.hand ?? []), { game } = g.room; game.coin = () => true
  const add = (names: string[], seat: number, zone: string) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x'); add(more.deck ?? [], 0, game.rules.deck!); add(more.theirs ?? [], 1, game.rules.deck!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name).toSorted(), who = (seat: number) => (seat ? g.b : g.a)
  const say = (label: string, seat = 0) => { const q = g.q(who(seat)); assert.ok(q, `there is no question for ${label}`); const c = q.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map(o => o.label)}`); who(seat).do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const pick = (...names: string[]) => { const q = g.q()!, ids: string[] = []; for (const n of names) { const c = q.cards!.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) } g.a.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q()?.choices[0]?.port === 'attack') { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) } }
  return { ...g, add, pile, say, pick, go, shown: (v = g.a) => g.q(v)?.cards?.map(c => c.front.name), play: (n: string) => g.put(g.a, n, 1.32, -0.72, true), bench: (n: string) => { g.a.do({ do: 'allow' }); g.put(g.a, n, BENCH[0] + 4 * 0.66, BENCH[1], true) }, tied: (n: string, seat = 0) => { const c = g.card(n, seat); return g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name).toSorted() }, log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text) }
}

test('the top card of the other deck is shown only to whoever looks at it', t => {
  const g = match(t, ['Glance'], ['Plain'], { theirs: ['Zed', 'Wet'] }); g.go(); assert.deepEqual(g.shown(), ['Wet']); assert.ok(g.q()!.cards!.every(c => !c.ok)); assert.ok(!g.q(g.b)); g.pick(); assert.ok(!g.q()); assert.ok(!/Wet/.test(String(g.log())))
  assert.ok(g.log().some(l => /looks at the top card of the deck of the opponent/.test(l)))
  const h = match(t, ['Mixer'], ['Plain'], { theirs: ['Zed', 'Wet'] }); h.go(); assert.deepEqual(h.shown(), ['Wet']); h.pick(); h.say('Yes'); assert.ok(h.log().some(l => /shuffle/.test(l)))
  const e = match(t, ['Glance'], ['Plain']); e.go(); assert.ok(!e.q(), 'an empty deck shows nothing')
})
test('Energy that is found goes to Pokémon of that type on the Bench, one after the other', t => {
  const g = match(t, ['Plain', 'Next', 'Zed', 'Wet'], ['Plain'], { hand: ['Spread'], deck: ['Fire Energy', 'Water Energy', 'Seed'] }); g.play('Spread'); g.pick('Fire Energy', 'Water Energy')
  assert.deepEqual(g.shown()!.toSorted(), ['Next', 'Zed']); g.pick('Next'); g.pick('Zed'); assert.ok(!g.q()); assert.deepEqual([...g.tied('Next'), ...g.tied('Zed')].toSorted(), ['Fire Energy', 'Water Energy'])
  const h = match(t, ['Plain', 'Next'], ['Plain'], { hand: ['Burst'], deck: ['Fire Energy', 'Water Energy', 'Seed'] }); h.play('Burst'); assert.ok(!h.q()); assert.deepEqual(h.tied('Next'), ['Fire Energy', 'Water Energy']); assert.deepEqual(h.pile('Discard'), ['Burst', 'Seed'])
  const n = match(t, ['Plain', 'Wet'], ['Plain'], { hand: ['Burst'], deck: ['Fire Energy', 'Water Energy', 'Seed'] }); n.play('Burst'); assert.deepEqual(n.pile('Discard'), ['Burst', 'Fire Energy', 'Seed', 'Water Energy'], 'without one that fits they are discarded')
})
test('two Pokémon go back to the hand with all that is on them, or the only one', t => {
  const g = match(t, ['Bounce'], ['Plain', 'Next', 'Zed', 'Wet']); g.go(); assert.deepEqual(g.shown()!.toSorted(), ['Next', 'Wet', 'Zed']); g.pick('Next', 'Wet'); assert.ok(!g.q()); assert.ok(!g.card('Next', 1) && !g.card('Wet', 1) && g.card('Zed', 1)); assert.ok(['Next', 'Wet'].every(n => g.pile(HAND, 1).includes(n)))
  const h = match(t, ['Bounce'], ['Plain', 'Next']); h.go(); assert.ok(!h.q()); assert.ok(!h.card('Next', 1))
})
test('a card that evolves from this one is found, and no other', t => {
  const g = match(t, ['Seed'], ['Plain'], { deck: ['Sprout', 'Reed', 'Zed'] }); g.go(); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Sprout']); g.pick('Sprout'); assert.ok(g.pile(HAND).includes('Sprout')); assert.ok(/Sprout/.test(String(g.log())), 'everybody sees it')
})
test('damage counters come from each Pokémon, as many as are there', t => {
  const g = match(t, ['Give', 'Next', 'Zed'], ['Plain', 'Wet']); g.card('Give').counters.white = 3; g.card('Next').counters.white = 1; g.go(); assert.deepEqual(g.shown()!.toSorted(), ['Plain', 'Wet']); g.pick('Wet'); assert.ok(!g.q()); assert.deepEqual([g.harm('Give', 0), g.harm('Next', 0), g.harm('Wet'), g.harm('Plain')], [10, 0, 30, 0])
  const h = match(t, ['Pour', 'Next'], ['Plain']); h.card('Pour').counters.white = 3; h.card('Next').counters.white = 4; h.go(); assert.ok(!h.q()); assert.deepEqual([h.harm('Pour', 0), h.harm('Next', 0), h.harm('Plain')], [0, 0, 70])
})
test('Energy of both Active Pokémon goes to the discard pile of its own player', t => {
  const g = match(t, ['Freeze', 'Next'], ['Plain'], { on: { b: ['Water Energy'] } }); g.go(); assert.deepEqual([g.tied('Freeze'), g.tied('Plain', 1)], [[], []]); assert.deepEqual([g.pile('Discard'), g.pile('Discard', 1)], [['Fire Energy'], ['Water Energy']])
})
test('cards of a hand are counted once everybody sees it', t => {
  for (const [n, harm] of [['Straw', 160], ['Flare', 160]] as const) { const g = match(t, [n], ['Plain']); g.data.seats[1].piles[HAND].splice(0); g.add(['Fire Energy', 'Water Energy', 'Zed'], 1, HAND); g.go(); assert.ok(!g.q()); assert.equal(g.harm('Plain'), harm, n) }
})
test('cards are drawn for a search that belongs to the card', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Lone'], deck: ['Next', 'Wet', 'Fire Energy', 'Fire Energy'] }); g.play('Lone'); g.pick('Next'); assert.ok(g.card('Next')); assert.equal(g.pile(HAND).length, 2)
})
test('a Retreat Cost lasts until the end of the next turn', t => {
  const g = match(t, ['Light', 'Next'], ['Plain']); g.go(); assert.ok(g.log().some(l => /has no Retreat Cost/.test(l))); g.b.do({ do: 'turnto', by: 1 }); g.a.do({ do: 'allow' }); g.away(); assert.match(g.q()!.hint ?? '', /costs nothing/)
})
test('one or more of four things are chosen one after the other', t => {
  const set = () => { const g = match(t, ['Plain'], ['Plain'], { hand: ['Backup'] }); g.add(['Zed', 'Cape', 'Field', 'Fire Energy'], 0, 'Discard'); g.play('Backup'); return g }, names = (g: ReturnType<typeof set>) => g.q()!.choices.map(c => c.label)
  const g = set(), all = names(g); assert.equal(all.length, 4); g.say(all[3]); assert.deepEqual(names(g), [...all.slice(0, 3), 'That is all']); g.say(all[0]); g.say('That is all'); assert.ok(!g.q()); assert.deepEqual(g.pile('Discard'), ['Backup', 'Cape', 'Field'])
  const h = set(); for (const n of all) h.say(n); assert.ok(!h.q()); assert.deepEqual(h.pile('Discard'), ['Backup'])
})
test('other steps of single cards', t => {
  const n = match(t, ['Plain'], ['Next'], { hand: ['Nap'] }); n.play('Nap'); assert.ok(n.card('Next', 1).turn, 'it is Asleep')
  const c = match(t, ['Plain'], ['Next'], { hand: ['Crash'], deck: ['Zed', 'Zed'], theirs: ['Zed', 'Zed', 'Zed'] }), was = c.data.turn.n; c.play('Crash'); c.say('1'); assert.equal(c.data.turn.n, was); c.say('2', 1); assert.ok(!c.q(c.b)); assert.equal(c.data.turn.n, was + 1)
  const p = match(t, ['Plain'], ['Next'], { hand: ['Porter'], deck: ['Cape', 'Zed'] }); p.bench('Porter'); p.say('Use it'); p.pick('Cape'); assert.deepEqual(p.tied('Porter'), ['Cape'])
  const r = match(t, ['Plain', 'Next'], ['Next'], { hand: ['Return'], on: { a: ['Water Energy'] } }); r.bench('Return'); r.say('Use it'); r.pick('Plain'); assert.deepEqual(r.tied('Plain'), []); assert.deepEqual(r.pile(HAND), ['Fire Energy', 'Water Energy'])
  const j = match(t, ['Plain'], ['Next', 'Zed'], { hand: ['Jam'] }); j.add(['Fire Energy', 'Water Energy'], 1, 'Discard'); j.add(['Fire Energy'], 0, 'Discard'); j.bench('Jam'); j.say('Use it'); assert.equal(j.q()!.cards!.length, 2); j.pick('Fire Energy'); j.pick('Zed'); assert.deepEqual(j.tied('Zed', 1), ['Fire Energy']); assert.deepEqual(j.pile('Discard', 1), ['Water Energy']); assert.deepEqual(j.pile('Discard'), ['Fire Energy'])
})
