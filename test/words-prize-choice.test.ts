import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Next: mon(), Mossbit: mon(), Tidedrop: mon(), Spriglet: mon(), Wisplet: mon(), 'Fire Energy': { Stage: 'Energy' },
  Guess: item("Choose 1 of your opponent's face-down Prizes. Guess whether it is an Energy card, a Trainer card, or a Pokemon (Basic or Evolution) card. Flip the card face up (and leave it face up). If you guessed right, draw 2 cards."),
  Swap: item("Turn 1 of your opponent's face-down Prize cards face up and choose a random card from your opponent's hand. Your opponent reveals that card. You may have your opponent switch those cards. (That Prize card remains face up for the rest of the game.)"),
  Shift: mon("Poke-Power: Prize Shift. Once during your turn (before your attack), you may choose a card from your hand and put it as a Prize card face up. If you do, choose 1 of your face-down Prize cards without looking and put it into your hand. This power can't be used if this Pokemon is affected by a Special Condition or if all of your Prize cards are face up. | [C] Tap: 50 damage."),
  See: mon('[C] See: Choose a card from your hand and put it as a Prize card face up. Then, choose 1 of your face-down Prize cards without looking and put it into your hand. This attack does nothing if all of your Prize cards are face up.'),
}
function match(t: TestContext, opts: { hand?: string[]; on?: { a?: string[]; b?: string[] }; anns?: string[]; bobs?: string[] } = {}) {
  const g = duel(t, CARDS, opts.anns ?? ['Plain'], opts.bobs ?? ['Plain'], opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  const add = (names: string[], seat = 0, zone = 'Prizes') => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const prize = (seat = 0) => g.data.seats[seat].piles.Prizes
  const pile = (zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const logs = (seat = 0) => (seat ? g.b : g.a).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  const answer = (port: string, value?: number, v = g.a) => { const q = g.q(v); assert.ok(q, 'expected a question'); const c = q.choices.find(c => c.port === port && c.value === value); assert.ok(c, `no ${port} ${value} among ${q.choices.map(c => `${c.port}:${c.value}:${c.label}`).join(', ')}`); v.do({ do: 'answer', step: q.step, port, ...(value === undefined ? {} : { value }) }) }
  const pick = (names: string[], seat = 0) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, `nothing to pick ${names.join(', ')} from`)
    const ids: string[] = []; for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const attack = (n: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); assert.ok(q); const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(n)); assert.ok(c); g.a.do({ do: 'answer', step: q.step, port: 'attack', value: c.value }) }
  const ability = (n: string) => { g.a.do({ do: 'ability', id: g.card(n).id }); if (g.q()?.choices[0]?.port === 'power') g.answer(g.a) }
  const hand = (seat = 0) => pile(HAND, seat).toSorted()
  return { ...g, rules, add, prize, pile, logs, answer, pick, play, attack, ability, hand }
}

test('guessing a face-down Prize card reveals only it and draws when right', t => {
  const g = match(t, { hand: ['Guess'], bobs: ['Plain'] }); g.add(['Mossbit', 'Tidedrop'], 1); g.add(['Zed', 'Next'], 0, g.rules.deck!); g.lines(g.a); g.play('Guess')
  let q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['1', '2']); assert.ok(!q.cards); assert.doesNotMatch(JSON.stringify(q), /Mossbit|Tidedrop/)
  g.answer('n', 0); q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['Energy card', 'Trainer card', 'Pokemon card'])
  g.answer('kind', 2); assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Next', 'Zed'])
  assert.deepEqual(g.prize(1).map(c => c.up), [true, false])
  const view = g.b.pile('Prizes', 1) as ({ front: { name: string } } | null)[]; assert.equal(view[0]?.front.name, 'Mossbit'); assert.equal(view[1], null); assert.doesNotMatch(JSON.stringify(view), /Tidedrop/)
  assert.match(g.logs(0), /Mossbit/); assert.doesNotMatch(g.logs(0), /Tidedrop/)

  const h = match(t, { hand: ['Guess'], bobs: ['Plain'] }); h.add(['Mossbit', 'Tidedrop'], 1); h.add(['Zed'], 0, h.rules.deck!); h.play('Guess'); h.answer('n', 1); h.answer('kind', 0)
  assert.ok(!h.q()); assert.deepEqual(h.hand(), []); assert.deepEqual(h.prize(1).map(c => c.up), [false, true])

  const one = match(t, { hand: ['Guess'], bobs: ['Plain'] }); one.add(['Mossbit'], 1); one.add(['Zed'], 0, one.rules.deck!); one.play('Guess')
  assert.deepEqual(one.q()?.choices.map(c => c.label), ['Energy card', 'Trainer card', 'Pokemon card']); one.answer('kind', 2)
  assert.ok(!one.q()); assert.deepEqual(one.hand(), ['Zed']); assert.deepEqual(one.prize(1).map(c => c.up), [true])
})

test('a card from hand becomes a face-up Prize card, and a chosen face-down one comes to hand', t => {
  const g = match(t, { anns: ['See'], hand: ['Spriglet', 'Wisplet'], bobs: ['Plain'], on: { a: ['Fire Energy'] } }); g.add(['Mossbit', 'Tidedrop'], 0); g.attack('See')
  g.pick(['Spriglet']); assert.ok(g.q()?.choices.length); g.answer('n', 0); assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Mossbit', 'Wisplet']); assert.deepEqual(g.prize(0).map(c => c.up), [false, true]); assert.deepEqual(g.pile('Prizes').toSorted(), ['Spriglet', 'Tidedrop'])
  assert.equal((g.a.pile('Prizes', 0) as ({ front: { name: string } } | null)[])[0], null); assert.equal((g.b.pile('Prizes', 0) as ({ front: { name: string } } | null)[])[1]?.front.name, 'Spriglet')
})

test('a face-up Prize power works from hand and cannot be used when all Prizes are face up', t => {
  const g = match(t, { anns: ['Shift'], hand: ['Spriglet', 'Wisplet'], bobs: ['Plain'] }); g.add(['Mossbit', 'Tidedrop'], 0)
  g.ability('Shift'); if (g.q()?.choices[0]?.port === 'yes') g.answer('yes'); g.pick(['Spriglet']); g.answer('n', 0)
  assert.deepEqual(g.hand(), ['Mossbit', 'Wisplet']); assert.deepEqual(g.prize(0).map(c => c.up), [false, true]); assert.deepEqual(g.pile('Prizes').toSorted(), ['Spriglet', 'Tidedrop'])
  const h = match(t, { anns: ['Shift'], hand: ['Spriglet'], bobs: ['Plain'] }); h.add(['Mossbit'], 0); h.prize(0)[0].up = true; h.ability('Shift'); assert.equal(h.q() ?? null, null); assert.deepEqual(h.hand(), ['Spriglet'])
})

test('an attack that does nothing when all Prizes are face up leaves hand and Prizes alone', t => {
  const g = match(t, { anns: ['See'], hand: ['Spriglet'], bobs: ['Plain'], on: { a: ['Fire Energy'] } }); g.add(['Mossbit', 'Tidedrop'], 0); g.prize(0).forEach(c => c.up = true); g.attack('See')
  assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Spriglet']); assert.equal(g.prize(0).length, 2)
})

test('turning an opponent Prize up and swapping it with a revealed hand card keeps the rest hidden', t => {
  const g = match(t, { hand: ['Swap'], bobs: ['Plain'] }); g.add(['Mossbit', 'Tidedrop'], 1); g.add(['Spriglet', 'Wisplet'], 1, HAND); g.lines(g.a); g.play('Swap')
  let q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.label), ['1', '2']); assert.doesNotMatch(JSON.stringify(q), /Mossbit|Tidedrop/)
  g.answer('n', 0); q = g.q(g.a); assert.ok(q); assert.deepEqual(q.choices.map(c => c.port), ['yes', 'no'])
  const revealed = ['Spriglet', 'Wisplet'].find(n => g.logs(0).includes(n)); assert.ok(revealed); const other = revealed === 'Spriglet' ? 'Wisplet' : 'Spriglet'
  const view = g.a.pile('Prizes', 1) as ({ front: { name: string } } | null)[]; assert.equal(view[0]?.front.name, 'Mossbit'); assert.equal(view[1], null); assert.doesNotMatch(JSON.stringify(view), /Tidedrop/)
  g.answer('yes'); assert.ok(!g.q()); assert.deepEqual(g.hand(1).toSorted(), [other, 'Mossbit'].toSorted()); assert.deepEqual(g.pile('Prizes', 1).toSorted(), [revealed, 'Tidedrop'].toSorted()); assert.deepEqual(g.prize(1).map(c => c.up), [true, false])
  const after = g.a.pile('Prizes', 1) as ({ front: { name: string } } | null)[]; assert.equal(after[0]?.front.name, revealed); assert.equal(after[1], null)
  assert.doesNotMatch(g.logs(0), /Tidedrop/)
  const h = match(t, { hand: ['Swap'], bobs: ['Plain'] }); h.add(['Mossbit', 'Tidedrop'], 1); h.add(['Spriglet', 'Wisplet'], 1, HAND); h.play('Swap'); h.answer('n', 0); h.answer('no')
  assert.ok(!h.q()); assert.deepEqual(h.hand(1).toSorted(), ['Spriglet', 'Wisplet']); assert.deepEqual(h.prize(1).map(c => c.up), [true, false])
})

test('no swap is offered without both a face-down Prize card and a hand card to reveal', t => {
  const g = match(t, { hand: ['Swap'], bobs: ['Plain'] }); g.add(['Mossbit'], 1); g.prize(1)[0].up = true; g.add(['Spriglet'], 1, HAND); g.lines(g.a); g.play('Swap')
  assert.ok(!g.q()); assert.match(g.logs(0), /Spriglet/); assert.deepEqual(g.hand(1), ['Spriglet']); assert.deepEqual(g.prize(1).map(c => c.up), [true])

  const h = match(t, { hand: ['Swap'], bobs: ['Plain'] }); h.add(['Mossbit'], 1); h.play('Swap')
  assert.ok(!h.q()); assert.deepEqual(h.hand(1), []); assert.deepEqual(h.prize(1).map(c => c.up), [true])
})
