import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Frail: mon(undefined, { HP: '40' }), Tiny: mon(undefined, { HP: '30' }), Pebble: mon(), Fjord: mon(), Ember: mon(), Mossbit: mon(), Tidedrop: mon(), Pebblet: mon(), Runelet: mon(), Glimlet: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Pairix: mon('[C][C] Pairix: 60 damage.'), 'Pairix LV.X': mon('[C][C] Pairix: 60 damage.', { Stage: 'Level-Up - Pairix', HP: '100' }),
  Quillton: energy('Quillton provides [C] Energy. If you have more Prize cards left than your opponent and this card is attached to a Pokemon (excluding Pokemon LV.X), Quillton provides [C][C].'),
  Sprocket: mon('[C] Sprocket: 40 damage. If the Defending Pokemon is Knocked Out by this attack, take 1 more Prize card.'),
  Nibblewick: mon('[C] Nibblewick: This attack does 30 damage to 1 of your opponent\'s Pokemon. (Don\'t apply Weakness and Resistance for Benched Pokemon.) If 1 of your opponent\'s Pokemon is Knocked Out by damage from this attack, take 2 more Prize cards.'),
  Ashkettle: mon('Poke-Body: Hot Ashkettle. Whenever 1 of your opponent\'s Pokemon is Knocked Out by damage from this Pokemon\'s attacks, discard the top 3 cards from your opponent\'s deck. | [C] Tap: 40 damage.'),
  Spreadash: mon('Poke-Body: Hot Ash. Whenever 1 of your opponent\'s Pokemon is Knocked Out by damage from this Pokemon\'s attacks, discard the top 3 cards from your opponent\'s deck. | [C] Flash: This attack does 50 damage to each of your opponent\'s Pokemon.'),
  Lopsidra: mon("Poke-Body: Lopsidra. As long as you have more Prize cards left than your opponent, each of this Pokemon's attacks does 20 more damage to the Active Pokemon (before applying Weakness and Resistance) and damage done by the Active Pokemon to this Pokemon is reduced by 20 (after applying Weakness and Resistance). | [C] Tap: 50 damage."),
  Reckoner: mon('[C] Reckoner: 20+ damage. Does 20 damage times the number of Prize cards both players have taken.'),
  Behindery: mon('[C] Behindery: 20+ damage. If you have more Prize cards left than your opponent, this attack does 20 damage plus 10 more damage for each Prize card more than your opponent.'),
  Hardpulla: mon('[C] Hardpulla: Put 5 damage counters on the Defending Pokemon. Then, count the number of Prize cards your opponent has taken and put that many damage counters on the Defending Pokemon.'),
  Shocklet: mon('[C] Shocklet: 20 damage. If you have more Prize cards remaining than your opponent, their Active Pokemon is now Paralyzed.'),
  Pinionix: mon('[C] Pinionix: 60 damage. If the Defending Pokemon would be Knocked Out by damage from this attack, you may search your discard pile for any 1 card, show it to your opponent, and put it into your hand.'),
  Gatherling: mon('[R] Gatherling: 10 damage. Count the number of Prize cards your opponent has taken. Search your discard pile for up to that many [R] Energy cards and attach them to this Pokemon.'),
  Tireling: mon("Ability: Tireling. If you have 2, 4, or 6 Prize cards left, this Pokemon can't attack. | [C] Tap: 50 damage."),
  Wakelet: mon("Poke-Body: Wake Later. This Pokemon can't attack until your opponent has 3 or less Prize cards left. | [C] Tap: 50 damage."),
  Fivefold: item('If your opponent has 5 or more Prizes, draw 2 cards.'),
  Exactling: item('If your opponent has exactly 2 Prizes, draw 2 cards.'),
  Onlyling: item('If your opponent has only 1 Prize, draw 2 cards.'),
  Tallywick: item("Count the total number of Prize cards left (both yours and your opponent's). Look at that many cards from the top of your deck, choose as many energy cards as you like, show them to your opponent, and put them into your hand. Put the other cards back on top of your deck. Shuffle your deck afterward."),
}

const match = (t: TestContext, anns = ['Plain'], bobs = ['Zed'], hand: string[] = [], on: { a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const stock = (seat: number, n: number) => add(Array<string>(n).fill(seat ? 'Fjord' : 'Pebble'), seat, 'Prizes')
  const pick = (names: string[], seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const respond = (port: string, value?: number, seat = 0) => { const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q, 'nothing to answer'); v.do({ do: 'answer', step: q.step, port, ...(value === undefined ? {} : { value }) }) }
  const rest = () => { for (let i = 0; i < 20 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b, q = (g.q() ?? g.q(g.b))!; v.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const hit = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices[0]?.port === 'attack') g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices[0].value }) }
  const log = () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => ` ${l.name} ${l.text}`).join('\n')
  const attackable = () => { g.a.do({ do: 'attack' }); const q = g.q(); const yes = !!q?.choices.some(c => c.port === 'attack' && c.value === 0); if (yes) g.answer(g.a); return yes }
  return { ...g, add, pile, play, stock, pick, respond, rest, hit, log, attackable, hand: (seat = 0) => pile(HAND, seat).toSorted() }
}

test('conditions count the Prize cards left in each way a card says', t => {
  for (const [name, prizes, draws] of [['Fivefold', 5, 2], ['Fivefold', 4, 0], ['Exactling', 2, 2], ['Exactling', 3, 0], ['Onlyling', 1, 2], ['Onlyling', 2, 0]] as const) {
    const g = match(t, ['Plain'], ['Zed'], [name]); g.add(['Ember', 'Ember', 'Ember'], 0); g.stock(1, prizes); g.play(name)
    assert.equal(g.pile('Deck').length, 3 - draws, `${name} with ${prizes} Prizes`)
  }
})

test('an attack can take extra Prize cards when it Knocks the Defending Pokemon Out', t => {
  const g = match(t, ['Sprocket'], ['Frail'], [], { a: ['Fire Energy'] }); g.stock(0, 3); g.hit(); g.answer(g.b); assert.equal(g.pile('Prizes').length, 1)
  const h = match(t, ['Sprocket'], ['Zed'], [], { a: ['Fire Energy'] }); h.stock(0, 3); h.hit(); assert.equal(h.pile('Prizes').length, 3)
})

test('an attack can take two more Prize cards for a Knock Out of any of the opponent\'s Pokemon', t => {
  const g = match(t, ['Nibblewick'], ['Tiny'], [], { a: ['Fire Energy'] }); g.stock(0, 4); g.hit(); g.answer(g.b); assert.equal(g.pile('Prizes').length, 1)
  const h = match(t, ['Nibblewick'], ['Zed', 'Tiny'], [], { a: ['Fire Energy'] }); h.stock(0, 4); h.a.do({ do: 'attack' }); h.respond('attack', 0); h.pick(['Tiny']); h.rest(); assert.equal(h.pile('Prizes').length, 1, 'a Knocked Out Benched Pokemon counts too')
  const i = match(t, ['Nibblewick'], ['Zed'], [], { a: ['Fire Energy'] }); i.stock(0, 4); i.hit(); assert.equal(i.pile('Prizes').length, 4)
})

test('a Poke-Body discards three cards for every Pokemon Knocked Out by this Pokemon\'s attack', t => {
  const g = match(t, ['Ashkettle'], ['Frail'], [], { a: ['Fire Energy'] }); g.stock(0, 3); g.add(['Mossbit', 'Tidedrop', 'Pebblet', 'Runelet', 'Glimlet'], 1); g.hit(); g.answer(g.b)
  assert.deepEqual(g.pile('Deck', 1), ['Mossbit', 'Tidedrop']); assert.deepEqual(g.pile('Discard', 1).toSorted(), ['Frail', 'Glimlet', 'Pebblet', 'Runelet'])
  assert.doesNotMatch(g.log(), /Mossbit|Tidedrop|Pebblet/)
  const h = match(t, ['Ashkettle'], ['Frail'], [], { a: ['Fire Energy'] }); h.add(['Mossbit', 'Tidedrop', 'Pebblet'], 1, 'Deck'); h.hit(); assert.equal(h.pile('Deck', 1).length, 3, 'no Knock Out, no extra discards')
  const w = match(t, ['Spreadash'], ['Frail', 'Frail', 'Zed'], [], { a: ['Fire Energy'] }); w.add(['Mossbit', 'Tidedrop', 'Pebblet', 'Runelet', 'Glimlet', 'Ember', 'Pebble', 'Fjord', 'Runelet'], 1, 'Deck'); w.stock(0, 3); w.hit(); w.rest()
  assert.equal(w.pile('Deck', 1).length, 2, 'three cards for each of two Pokemon Knocked Out, less the one drawn next turn'); assert.equal(w.pile('Discard', 1).length, 8); assert.equal(w.pile('Prizes').length, 1)
  assert.doesNotMatch(w.log(), /Mossbit|Tidedrop|Pebblet|Runelet|Glimlet|Ember/)
  const o = match(t, ['Plain', 'Ashkettle'], ['Frail'], [], { a: ['Fire Energy'] }); o.add(['Mossbit', 'Tidedrop', 'Pebblet', 'Runelet'], 1, 'Deck'); o.hit(); o.answer(o.b)
  assert.equal(o.pile('Deck', 1).length, 4, 'only the attacks of the Pokemon with the ability count')
})

test('an Ability that only works while behind raises damage and lowers what comes back', t => {
  for (const [behind, hit] of [[true, 70], [false, 50]] as const) {
    const g = match(t, ['Lopsidra'], ['Plain'], [], { a: ['Fire Energy'] }); if (behind) { g.stock(0, 5); g.stock(1, 2) } else { g.stock(0, 3); g.stock(1, 3) } g.hit(); assert.equal(g.harm('Plain'), hit)
  }
  for (const [behind, hit] of [[true, 30], [false, 50]] as const) {
    const g = match(t, ['Plain'], ['Lopsidra'], [], { a: ['Fire Energy'] }); if (behind) { g.stock(0, 2); g.stock(1, 5) } else { g.stock(0, 3); g.stock(1, 3) } g.hit(); assert.equal(g.harm('Lopsidra'), hit)
  }
})

test('Prize cards taken by both players and Prize cards left more than the opponent are counted', t => {
  const g = match(t, ['Reckoner'], ['Zed'], [], { a: ['Fire Energy'] }); g.stock(0, 4); g.stock(1, 4); g.hit(); assert.equal(g.harm('Zed'), 80)
  const none = match(t, ['Reckoner'], ['Zed'], [], { a: ['Fire Energy'] }); none.stock(0, 6); none.stock(1, 6); none.hit(); assert.equal(none.harm('Zed'), 0)
  const h = match(t, ['Behindery'], ['Zed'], [], { a: ['Fire Energy'] }); h.stock(0, 5); h.stock(1, 2); h.hit(); assert.equal(h.harm('Zed'), 50)
  const i = match(t, ['Behindery'], ['Zed'], [], { a: ['Fire Energy'] }); i.stock(0, 3); i.stock(1, 3); i.hit(); assert.equal(i.harm('Zed'), 20)
})

test('counting Prize cards that the opponent has taken adds damage counters', t => {
  const g = match(t, ['Hardpulla'], ['Zed'], [], { a: ['Fire Energy'] }); g.stock(1, 4); g.hit(); assert.equal(g.harm('Zed'), 70)
  const h = match(t, ['Hardpulla'], ['Zed'], [], { a: ['Fire Energy'] }); h.stock(1, 6); h.hit(); assert.equal(h.harm('Zed'), 50)
})

test('a condition made true by the Prize cards can Paralyze the Active Pokemon of the opponent', t => {
  for (const [behind, turns] of [[true, 1], [false, 0]] as const) {
    const g = match(t, ['Shocklet'], ['Zed'], [], { a: ['Fire Energy'] }); if (behind) { g.stock(0, 5); g.stock(1, 2) } else { g.stock(0, 2); g.stock(1, 5) } g.hit(); assert.equal(g.card('Zed', 1).turn, turns)
  }
})

test('Prizes that the opponent has taken decide how many cards come from the discard pile', t => {
  const g = match(t, ['Gatherling'], ['Zed'], [], { a: ['Fire Energy'] }); g.stock(1, 4); g.add(['Fire Energy', 'Fire Energy', 'Fire Energy'], 0, 'Discard')
  g.hit(); g.pick(['Fire Energy', 'Fire Energy'])
  assert.equal(g.data.table.filter(c => c.on && g.data.prints[c.print].name === 'Fire Energy').length, 3)
  const h = match(t, ['Gatherling'], ['Zed'], [], { a: ['Fire Energy'] }); h.stock(1, 6); h.add(['Fire Energy'], 0, 'Discard'); h.hit(); assert.equal(h.q(), undefined); assert.equal(h.data.table.filter(c => c.on).length, 1)
})

test('a Pokemon cannot attack with 2, 4, or 6 Prize cards left', t => {
  for (const [left, can] of [[4, false], [5, true]] as const) {
    const g = match(t, ['Tireling'], ['Zed'], [], { a: ['Fire Energy'] }); g.stock(0, left); g.a.do({ do: 'attack' })
    assert.equal(!!g.q()?.choices.some(c => c.port === 'attack' && c.value === 0), can, `${left} Prize cards left`)
    if (can) g.answer(g.a); else { assert.match(g.said() ?? '', /can't attack/); continue }
    assert.equal(g.harm('Zed'), 50)
  }
})

test('a Pokemon cannot attack until the opponent has 3 or fewer Prize cards left', t => {
  for (const [left, can] of [[4, false], [3, true]] as const) {
    const g = match(t, ['Wakelet'], ['Zed'], [], { a: ['Fire Energy'] }); g.stock(1, left); g.a.do({ do: 'attack' })
    assert.equal(!!g.q()?.choices.some(c => c.port === 'attack' && c.value === 0), can, `${left} Prizes for the opponent`)
    if (can) g.answer(g.a); else { assert.match(g.said() ?? '', /can't attack/); continue }
    assert.equal(g.harm('Zed'), 50)
  }
})

test('only while behind and not on a Level-Up Pokemon does that Energy provide two', t => {
  for (const [who, behind, can] of [['Pairix', true, true], ['Pairix', false, false], ['Pairix LV.X', true, false]] as const) {
    const g = match(t, [who], ['Zed'], [], { a: ['Quillton'] }); if (behind) { g.stock(0, 5); g.stock(1, 2) } else { g.stock(0, 3); g.stock(1, 3) }
    assert.equal(g.attackable(), can, `${who} ${behind ? 'behind' : 'not behind'}`)
    if (can) assert.equal(g.harm('Zed'), 60)
  }
})

test('what would be Knocked Out lets one card be searched from the discard pile, if wanted', t => {
  const g = match(t, ['Pinionix'], ['Frail'], [], { a: ['Fire Energy'] }); g.add(['Ember'], 0, 'Discard'); g.stock(0, 3); g.hit()
  assert.equal(g.q()?.least, 0); assert.equal(g.q()?.most, 1); g.pick(['Ember']); g.answer(g.b); g.rest()
  assert.ok(g.hand().includes('Ember')); assert.ok(!g.pile('Discard').includes('Ember')); assert.equal(g.pile('Prizes').length, 2)
  const no = match(t, ['Pinionix'], ['Frail'], [], { a: ['Fire Energy'] }); no.add(['Ember'], 0, 'Discard'); no.stock(0, 3); no.hit(); no.pick([]); no.answer(no.b); no.rest()
  assert.ok(!no.hand().includes('Ember')); assert.ok(no.pile('Discard').includes('Ember'))
  const h = match(t, ['Pinionix'], ['Zed'], [], { a: ['Fire Energy'] }); h.add(['Ember'], 0, 'Discard'); h.hit(); h.rest()
  assert.ok(!h.hand().includes('Ember'), 'nothing is searched when it would not be Knocked Out')
})

test('that many cards are looked at, choosing Energy cards into the hand and shuffling the rest', t => {
  const g = match(t, ['Plain'], ['Zed'], ['Tallywick']); g.stock(0, 2); g.stock(1, 3)
  g.add(['Pebble', 'Fire Energy', 'Ember', 'Fire Energy', 'Water Energy', 'Mossbit', 'Tidedrop'], 0); g.play('Tallywick')
  const q = g.q(); assert.equal(q?.cards?.length, 5); assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy']); assert.deepEqual(q?.cards?.filter(c => !c.ok).map(c => c.front.name).toSorted(), ['Ember', 'Mossbit', 'Tidedrop']); g.pick(['Fire Energy', 'Water Energy'])
  assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Fire Energy', 'Water Energy']); assert.equal(g.pile('Deck').length, 5); assert.doesNotMatch(g.log(), /Mossbit|Tidedrop|Pebblet|Ember/)
})
