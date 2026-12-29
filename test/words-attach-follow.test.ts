import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '300', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Wall: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' },
  Gather: mon('[C] Gather: 20 damage. If there are any [R] Energy cards in your discard pile, attach 1 of them to this Pokemon.'),
  Pick: mon('[C] Pick: 20 damage. If there are any [R] Energy cards in your discard pile, choose 1 of them and attach it to this Pokemon.'),
  Mend: mon('[C] Mend: Search your deck for a basic Energy card and attach it to this Pokemon. Shuffle your deck afterward. If you attached Energy in this way, heal 40 damage from this Pokemon.'),
  Shift: mon('[C] Shift: Search your deck for a [L] Energy and attach it to this Pokemon. Shuffle your deck afterward. If you attached Energy in this way, switch this Pokemon with 1 of your Benched Pokemon.'),
  Grab: mon('[C] Grab: Search your deck for a [L] Energy card attach it to this Pokemon. Shuffle your deck afterward.'),
  Shear: mon('[C] Shear: Discard the top 5 cards of your deck. If any of those cards are Fighting Energy cards, attach them to this Pokemon.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], more: { deck?: string[]; discard?: string[]; on?: { a?: string[] } } = {}) => {
  const g = duel(t, CARDS, anns, bobs, more.on), { game } = g.room
  const add = (names: string[], zone: string) => game.add(0, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  if (more.deck) add(more.deck, game.rules.deck!)
  if (more.discard) add(more.discard, game.rules.discard!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name).toSorted()
  const go = () => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const q = g.q(); if (q?.choices.some(c => c.port === 'attack')) g.a.do({ do: 'answer', step: q.step, port: 'attack', value: q.choices.find(c => c.port === 'attack')!.value }) }
  const pick = (names: string[] = []) => {
    const q = g.q(); assert.ok(q?.cards, 'there is a card question')
    const ids: string[] = []
    for (const n of names) { const c: { id: string } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id) }
    g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const tied = (name: string) => { const c = g.card(name); return g.data.table.filter(q => c && q.on === c.id).map(q => g.data.prints[q.print].name).toSorted() }
  return { ...g, add, pile, go, pick, tied, deck: game.rules.deck!, discard: game.rules.discard!, log: () => g.b.got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n') }
}

test('Energy in the discard pile is attached only if one fits, and one among several is chosen', t => {
  for (const n of ['Gather', 'Pick']) {
    const g = match(t, [n], ['Wall'], { discard: ['Fire Energy', 'Water Energy', 'Fire Energy'] }); g.go()
    const q = g.q(); assert.ok(q?.cards, n); assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Fire Energy', 'Fire Energy']); assert.equal(q.most, 1)
    g.pick(['Fire Energy']); assert.ok(!g.q()); assert.deepEqual(g.tied(n), ['Fire Energy']); assert.deepEqual(g.pile(g.discard), ['Fire Energy', 'Water Energy'])
    const h = match(t, [n], ['Wall'], { discard: ['Water Energy'] }); h.go(); assert.ok(!h.q()); assert.deepEqual(h.tied(n), []); assert.deepEqual(h.pile(h.discard), ['Water Energy'])
  }
})

test('a search attaches and shuffles before healing, and heals only when Energy was attached', t => {
  const g = match(t, ['Mend'], ['Wall'], { deck: ['Plain', 'Fire Energy', 'Other'] }); g.card('Mend').counters.white = 8; g.go(); g.pick(['Fire Energy'])
  assert.ok(!g.q()); assert.deepEqual(g.tied('Mend'), ['Fire Energy']); assert.equal(g.harm('Mend', 0), 40); assert.match(g.log(), /shuffles/)
  const h = match(t, ['Mend'], ['Wall'], { deck: ['Plain', 'Other'] }); h.card('Mend').counters.white = 8; h.go(); h.pick([])
  assert.ok(!h.q()); assert.deepEqual(h.tied('Mend'), []); assert.equal(h.harm('Mend', 0), 80); assert.match(h.log(), /shuffles/)
})

test('a search attaches and shuffles before switching, and switches only when Energy was attached', t => {
  const g = match(t, ['Shift', 'Other'], ['Wall'], { deck: ['Plain', 'Lightning Energy', 'Water Energy'] }); g.go(); g.pick(['Lightning Energy'])
  assert.ok(!g.q()); assert.deepEqual(g.tied('Shift'), ['Lightning Energy']); assert.equal(g.slot('Other'), 'active'); assert.equal(g.slot('Shift'), 'bench'); assert.match(g.log(), /shuffles/)
  const h = match(t, ['Shift', 'Other'], ['Wall'], { deck: ['Plain', 'Water Energy'] }); h.go(); h.pick([])
  assert.ok(!h.q()); assert.deepEqual(h.tied('Shift'), []); assert.equal(h.slot('Shift'), 'active'); assert.equal(h.slot('Other'), 'bench'); assert.match(h.log(), /shuffles/)
})

test('a search wording without "and" still attaches and shuffles', t => {
  const g = match(t, ['Grab'], ['Wall'], { deck: ['Plain', 'Lightning Energy', 'Water Energy'] }); g.go(); g.pick(['Lightning Energy'])
  assert.ok(!g.q()); assert.deepEqual(g.tied('Grab'), ['Lightning Energy']); assert.match(g.log(), /shuffles/); assert.deepEqual(g.pile(g.deck), ['Plain', 'Water Energy'])
})

test('top cards that are Energy of a named type are all attached, and the rest is discarded', t => {
  const g = match(t, ['Shear'], ['Wall'], { deck: ['Plain', 'Fighting Energy', 'Water Energy', 'Fighting Energy', 'Other', 'Plain'] }); g.go(); assert.ok(!g.q())
  assert.deepEqual(g.tied('Shear'), ['Fighting Energy', 'Fighting Energy']); assert.deepEqual(g.pile(g.deck), ['Plain']); assert.deepEqual(g.pile(g.discard), ['Other', 'Plain', 'Water Energy'])
  const h = match(t, ['Shear'], ['Wall'], { deck: ['Plain', 'Water Energy', 'Other', 'Fire Energy', 'Plain', 'Plain'] }); h.go(); assert.ok(!h.q())
  assert.deepEqual(h.tied('Shear'), []); assert.deepEqual(h.pile(h.deck), ['Plain']); assert.equal(h.pile(h.discard).length, 5)
})

test('the attachment comes before the shuffle and the follow-up', () => {
  for (const [text, kinds] of [
    [CARDS.Mend.Text.replace(/^\[C\] Mend: /, ''), ['take', 'shuffle', 'if']],
    [CARDS.Shift.Text.replace(/^\[C\] Shift: /, ''), ['take', 'shuffle', 'if']],
    [CARDS.Gather.Text.replace(/^\[C\] Gather: 20 damage\. /, ''), ['if']],
    [CARDS.Shear.Text.replace(/^\[C\] Shear: /, ''), ['look', 'take', 'rest']],
  ] as const) {
    const [line] = readPokemon({ name: 'Test', text: `[C] Move: ${text}`, hp: '300' })
    assert.equal(line.kind, 'attack'); assert.deepEqual(line.kind === 'attack' ? line.steps.map(s => s.do) : [], kinds)
  }
})
