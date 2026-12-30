import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { seats, toTable } from '../shared/layout.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (name: string, text: string, label = 'Poke-Power', more: Record<string, string> = {}) => mon(`${label}: ${name}. ${text} | [C] Tap: 50 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), 'Fire Energy': { Stage: 'Energy' }, 'React Energy': { Stage: 'Energy' },
  Mossy: able('Reach', "Once during your turn (before your attack), if this Pokemon has no React Energy cards attached to it, you may search your deck for a React Energy card and attach it to this Pokemon. Shuffle your deck afterward. This power can't be used if this Pokemon is affected by a Special Condition."),
  Hollow: able('Hush', "Once during your turn (before your attack), if you have Hollow on your Bench, you may look at the top card of your opponent's deck and put it back on top of his or her deck."),
  Foreteller: able('Foreteller', 'Once during your turn (before your attack), you may draw a card. Then, discard a card from your hand. If you discard an Energy card, draw 1 more card.'),
  Lure: able('Ring', "Once during your turn (before your attack), if this Pokemon is your Active Pokemon, you may choose 1 of your opponent's Benched Pokemon that has a maximum HP of 100 or more and switch it with 1 of the Defending Pokemon. This power can't be used if this Pokemon is affected by a Special Condition."),
  Big: mon(undefined, { HP: '100' }), Big2: mon(undefined, { HP: '120' }), Small: mon(undefined, { HP: '60' }),
  'Unown Keep': able('Keep', "Your opponent's attacks, Pokemon Powers, and Trainer cards can't discard Energy cards from your Pokemon with Unown in their names. (Any other effects still happen.)", 'Pokemon Power'),
  Shedder: able('Shed', 'Once during your turn, you may discard all Energy attached to the Defending Pokemon.'),
  Burner: mon('[C] Burn: 10 damage. Discard all Energy attached to the Defending Pokemon.'),
  Gravel: able('Gravity', "If your opponent's Active Pokemon retreats and has 40 or more remaining HP, put 3 damage counters on that Pokemon. You can't use more than 1 Gravity Poke-Body each turn.", 'Poke-Body'),
  Low: mon(undefined, { HP: '30' }), Mid: mon(undefined, { HP: '40' }), High: mon(undefined, { HP: '60' }), Next: mon(undefined, { HP: '60' }),
  Brawny: able('Guard', 'As long as Brawny is your Active Pokemon, any damage done to Brawny by your opponent\'s Pokemon is increased by 60 (after applying Weakness and Resistance).', 'Poke-Body'),
  Tangle: able('Mend', 'Whenever you attach a React Energy card from your hand to this Pokemon, remove all damage counters from this Pokemon.', 'Poke-Body'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const give = (names: string[], seat = 0, zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const view = (seat: number): Viewer => (seat === 0 ? g.a : g.b)
  const held = (n: string, seat = 0) => game.data.seats[seat].piles[HAND].find(c => game.data.prints[c.print].name === n)!.id
  const use = (n: string, seat = 0) => { view(seat).do({ do: 'ability', id: g.card(n, seat).id }) }
  const tie = (n: string, to: string, seat = 0) => { view(seat).do({ do: 'attach', ids: [held(n, seat)], to: g.card(to, seat).id }) }
  const place = (n: string, seat = 0, x = 0) => { const id = held(n, seat); view(seat).do({ do: 'place', moves: [{ id, ...toTable(seats(10)[seat], BENCH[0] + x * 0.66, BENCH[1]) }], up: true }) }
  const evolve = (from: string, to: string, seat = 0) => { const c = g.card(from, seat); delete (c as unknown as { since?: number }).since; view(seat).do({ do: 'evolve', id: held(to, seat), on: c.id }) }
  const settle = () => {
    for (let i = 0; i < 30 && (g.q() || g.q(g.b)); i++) {
      const v = g.q() ? g.a : g.b, q = g.q(v)!
      if (q.cards) { const ok = q.cards.filter(c => c.ok).slice(0, Math.max(q.least ?? 1, 1)); v.do({ do: 'answer', step: q.step, port: 'pick', ids: ok.map(c => c.id) }) }
      else { const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) }
    }
  }
  const attack = (n?: string, seat = 0) => { const v = view(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); if (q?.choices[0]?.port === 'attack') { const c = n ? q.choices.find(c => c.label.startsWith(n)) : q.choices[0]; if (!c) return false; v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value }) } return true }
  const pass = (seat = 0) => view(seat).do({ do: 'turnto', by: 1 })
  return { ...g, game, rules, give, held, use, tie, place, evolve, settle, attack, pass, view }
}

test('the search power reads as a search for React Energy, only while none is attached', () => {
  const [line] = readPokemon({ name: 'Mossy', hp: '200', text: CARDS.Mossy.Text.split(' | ')[0] })
  assert.equal(line.kind, 'ability')
  assert.deepEqual(line.needs, { not: { on: { who: 'this' }, stuck: 'React Energy' } })
  assert.deepEqual(line.steps, [{ do: 'may', steps: [{ do: 'take', take: [{ n: 1, of: [{ is: 'energy', named: 'React Energy' }] }], from: { zone: 'deck', who: 'you' }, to: { who: 'this' } }, { do: 'shuffle', who: 'you' }] }])
})

test('a healing body reads React Energy from the hand as a fed trigger that heals all damage', () => {
  const [line] = readPokemon({ name: 'Mend', hp: '200', text: CARDS.Tangle.Text.split(' | ')[0] })
  assert.equal(line.kind, 'ability')
  assert.deepEqual(line.fed, { by: 'you', of: [{ is: 'energy', named: 'React Energy' }] })
  assert.deepEqual(line.steps, [{ do: 'heal', n: 'all', on: { who: 'this' } }])
})

test('a power that needs a copy of its name on the Bench reads as any copy in play on the Bench', () => {
  const [line] = readPokemon({ name: 'Hollow', hp: '200', text: CARDS.Hollow.Text.split(' | ')[0] })
  assert.equal(line.kind, 'ability')
  assert.deepEqual(line.needs, { inPlay: 1, of: { is: 'pokemon', same: true }, bench: true })
  assert.deepEqual(line.steps, [{ do: 'may', steps: [{ do: 'look', top: 1, of: 'opponent' }, { do: 'leave on top' }] }])
})

test('a search power is offered to its player only while no React Energy is attached', t => {
  const g = match(t, ['Mossy'], ['Plain'])
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'React Energy', set: '', faces: ['x'], fields: CARDS['React Energy'] }], 'Deck', 'x')
  g.use('Mossy')
  assert.ok(g.q(), 'the owner is asked')
  assert.ok(!g.q(g.b), 'the opponent is not asked')
  const h = match(t, ['Mossy'], ['Plain'], { a: ['React Energy'] })
  h.use('Mossy')
  assert.ok(!h.q(), 'nothing is offered while React Energy is attached')
})

test('the whole power is one may: draw, discard, and draw again after an Energy discard', () => {
  const [line] = readPokemon({ name: 'Foreteller', hp: '200', text: CARDS.Foreteller.Text.split(' | ')[0] })
  assert.equal(line.kind, 'ability')
  assert.deepEqual(line.steps, [{ do: 'may', steps: [
    { do: 'draw', n: 1 },
    { do: 'discard', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'you' } },
    { do: 'if', test: { threw: [{ is: 'energy' }] }, steps: [{ do: 'draw', n: 1 }] },
  ] }])
})

test('a retreat counter needs 40 or more remaining HP, read as more than 30 since HP come in tens', () => {
  const [line] = readPokemon({ name: 'Gravel', hp: '200', text: 'Poke-Body: Gravity. If your opponent\'s Active Pokemon retreats and has 40 or more remaining HP, put 3 damage counters on that Pokemon.' })
  assert.equal(line.kind, 'ability')
  assert.deepEqual(line.always, {
    rule: 'retreat trigger', on: { side: 'opponent', at: 'active' }, when: 'retreats',
    steps: [{ do: 'each', on: { who: 'that' }, steps: [{ do: 'if', test: { not: { on: { who: 'that' }, hp: 30 } }, steps: [{ do: 'counters', n: 3, on: { who: 'that' } }] }] }],
  })
})

const deck = (g: ReturnType<typeof match>, n: number) => g.room.game.add(0, Array.from({ length: n }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Deck', 'x')

test('declining the power keeps the hand and the deck as they were', t => {
  const g = match(t, ['Foreteller'], ['Plain'], {}, ['Plain'])
  deck(g, 3)
  g.use('Foreteller')
  g.view(0).do({ do: 'answer', step: g.q()!.step, port: 'no' })
  assert.equal(g.a.hand().length, 1)
})

test('using the power draws, discards, and draws again only when an Energy card was the discard', t => {
  const energy = match(t, ['Foreteller'], ['Plain'], {}, ['Fire Energy'])
  deck(energy, 3)
  energy.use('Foreteller')
  energy.view(0).do({ do: 'answer', step: energy.q()!.step, port: 'power', value: 0 })
  energy.pick('Fire Energy')
  energy.settle()
  assert.equal(energy.a.hand().length, 2, 'draw 1, discard Energy, draw 1 more')

  const plain = match(t, ['Foreteller'], ['Plain'], {}, ['Plain'])
  deck(plain, 3)
  plain.use('Foreteller')
  plain.view(0).do({ do: 'answer', step: plain.q()!.step, port: 'power', value: 0 })
  plain.pick('Plain')
  plain.settle()
  assert.equal(plain.a.hand().length, 1, 'draw 1, discard a card that is not Energy, no more')
})

for (const [name, counters] of [['Low', 0], ['Mid', 3], ['High', 3]] as const) {
  test(`a retreating Pokemon with ${name === 'Low' ? 30 : name === 'Mid' ? 40 : 60} HP left takes counters only from 40 HP up`, t => {
    const g = match(t, ['Gravel'], [name, 'Next'], { b: ['Fire Energy'] })
    g.pass()
    g.b.do({ do: 'retreat' }); g.settle()
    assert.equal(g.harm(name, 1), counters * 10)
    assert.equal(g.slot('Next', 1), 'active')
  })
}

test('a switch offers only benched Pokemon of 100 maximum HP or more, and the owner decides', t => {
  const g = match(t, ['Lure'], ['Plain', 'Big', 'Big2', 'Small'])
  g.use('Lure')
  g.view(0).do({ do: 'answer', step: g.q()!.step, port: 'power', value: 0 })
  assert.ok(!g.q(g.b), 'the opponent is not asked')
  g.pick('Big2'); g.settle()
  assert.equal(g.slot('Big2', 1), 'active'); assert.equal(g.slot('Big', 1), 'bench'); assert.equal(g.slot('Small', 1), 'bench')
})

test('a Lure Ring with one benched Pokemon of 100 maximum HP or more switches it without a choice', t => {
  const g = match(t, ['Lure'], ['Plain', 'Big', 'Small'])
  g.use('Lure')
  g.view(0).do({ do: 'answer', step: g.q()!.step, port: 'power', value: 0 })
  g.settle()
  assert.equal(g.slot('Big', 1), 'active'); assert.equal(g.slot('Small', 1), 'bench')
})

test('a Lure Ring with no benched Pokemon of 100 maximum HP or more cannot be used', t => {
  const g = match(t, ['Lure'], ['Plain', 'Small'])
  g.use('Lure')
  assert.equal(g.q(), undefined)
  assert.equal(g.slot('Plain', 1), 'active')
})

const attached = (g: ReturnType<typeof match>, name: string, seat: number) => g.data.table.filter(q => q.on === g.card(name, seat)!.id).map(q => g.data.prints[q.print].name)

test('an opponent attack cannot discard the Energy of a Pokemon with Unown in its name, but a Pokemon without it loses its Energy', t => {
  const g = match(t, ['Unown Keep'], ['Burner'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.pass()
  g.attack('Burn', 1); g.settle()
  assert.deepEqual(attached(g, 'Unown Keep', 0), ['Fire Energy'])
  const h = match(t, ['Plain'], ['Burner'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  h.pass()
  h.attack('Burn', 1); h.settle()
  assert.deepEqual(attached(h, 'Plain', 0), [])
})

test("an opponent's Pokemon Power cannot discard the Energy of a Pokemon with Unown in its name", t => {
  const g = match(t, ['Unown Keep'], ['Shedder'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.pass()
  g.use('Shedder', 1); g.settle()
  assert.deepEqual(attached(g, 'Unown Keep', 0), ['Fire Energy'])
  const h = match(t, ['Plain'], ['Shedder'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  h.pass()
  h.use('Shedder', 1); h.settle()
  assert.deepEqual(attached(h, 'Plain', 0), [])
})

test('an opponent attack adds 60 to the damage on Brawny only while it is the Active Pokemon', t => {
  const g = match(t, ['Brawny'], ['Burner'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.pass()
  g.attack('Burn', 1); g.settle()
  assert.equal(g.harm('Brawny', 0), 70)
  const h = match(t, ['Plain', 'Brawny'], ['Burner'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  h.pass()
  h.attack('Burn', 1); h.settle()
  assert.equal(h.harm('Brawny', 0), 0)
})
