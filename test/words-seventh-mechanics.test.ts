import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { seats, toTable } from '../shared/layout.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '300', Type: 'Fire', 'Retreat Cost': '0', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Pad: mon('[C] Tap: 10 damage.'),
  A: mon('[C] Tap: 10 damage.'), B: mon('[C] Tap: 10 damage.'), C: mon('[C] Tap: 10 damage.'), D: mon('[C] Tap: 10 damage.'), E: mon('[C] Tap: 10 damage.'),
  'Fire Energy': energy, 'Grass Energy': energy, 'Darkness Energy': energy, 'Water Energy': energy,
  // Poison stops Poke-Bodies while it remains.
  Fermenter: mon("[G][C] Ferment: 10 damage. The Defending Pokemon is now Poisoned. As long as the Defending Pokemon remains Poisoned by this attack, it can't use any Poke-Body. | [C] Prod: 20 damage.", { Type: 'Grass', HP: '200' }),
  Shelled: mon("Poke-Body: Shell. Prevent all damage done to this Pokemon by attacks from your opponent's Pokemon. | [C] Tap: 10 damage.", { Type: 'Fire', HP: '200' }),
  Cure: { Stage: 'Trainer - Item', Text: 'Remove all Special Conditions from your Active Pokemon.' },
  // A challenge both players may accept, searching Basic Pokemon face down.
  Challenge: { Stage: 'Trainer - Item', Text: 'Ask your opponent if they accepts your challenge. If your opponent declines (or if both Benches are full), draw 2 cards. If your opponent accepts, each of you searches your decks for any number of Basic Pokemon cards and puts them face down onto your Benches. (A player can\'t do this if their Bench is full.) When you both have finished, shuffle your decks and turn those cards face up.' },
  // The opponent picks between two effects.
  Treaty: { Stage: 'Trainer - Item', Text: 'Your opponent chooses 1 of the following: everyone chooses 1 of their own Prizes and put it into their hand, or you draw a card.' },
  // Knock Out by an opponent's attack may be stopped by a coin.
  'Time Star': mon("Poke-Power: Time Travel. If this Pokemon would be Knocked Out by damage from an opponent's attack, you may flip a coin. If heads, this Pokemon is not Knocked Out, discard all cards attached to this Pokemon, and put this Pokemon on the bottom of your deck. | [C] Tap: 10 damage.", { HP: '60' }),
  Helper: mon('[C] Tap: 10 damage.'),
  Striker: mon('[C] Smash: 60 damage.'),
  // Discard a Pokemon of the revealed opponent hand to use one of its non-GX attacks.
  Snatcher: mon("[D] Hypnotic Reign: Your opponent reveals their hand. You may discard a Pokemon you find there and use one of that Pokemon's non-GX attacks as this attack. | [D][C][C] Dark Pressure: 80 damage.", { Type: 'Darkness' }),
  Handy: mon('[C][C] Nudge: 20 damage. | [C] Grand GX: 100 damage. (You can\'t use more than 1 GX attack in a game.)'),
  Target: mon(undefined, { HP: '300', Type: 'Water' }),
}

type G = ReturnType<typeof start>
const start = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Pad'], o.bobs ?? ['Pad'], o.on, o.hand ?? []), { game } = g.room, { data, rules } = game
  let n = 0; game.coin = () => o.coins?.[Math.min(n++, o.coins.length - 1)] ?? true
  const add = (seat: number, names: string[], zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  const piles = (seat: number) => data.seats[seat].piles
  const names = (seat: number, zone: string) => piles(seat)[zone].map(c => data.prints[c.print].name)
  const hold = (seat: number, name: string) => game.add(seat, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }], HAND, 'x')
  const yes = (seat: number, port: 'yes' | 'no' = 'yes') => { const q = g.q(seat ? g.b : g.a); const c = q?.choices.find(x => x.port === port); assert.ok(q && c, `${port} offered to ${seat}`); (seat ? g.b : g.a).do({ do: 'answer', step: q.step, port }) }
  const pick = (seat: number, want: string[]) => {
    const v = seat ? g.b : g.a, q = g.q(v); assert.ok(q?.cards, 'a card choice is asked')
    const ids = want.map(n => { const c = q.cards!.find(x => x.ok && x.front.name === n); assert.ok(c, `${n} can be chosen among ${q.cards!.filter(x => x.ok).map(x => x.front.name)}`); return c.id })
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const choose = (seat: number, label: string) => { const v = seat ? g.b : g.a, q = g.q(v), c = q?.choices.find(x => x.label === label); assert.ok(q && c, `${label} offered`); v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const pass = (seat: number) => (seat ? g.b : g.a).do({ do: 'turnto', by: 1 })
  const attack = (seat: number, label: string) => {
    const v = seat ? g.b : g.a
    v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v), c = q?.choices.find(x => x.port === 'attack' && x.label.startsWith(label)); assert.ok(q && c, `${label} offered`)
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const trainerAt = (seat: number, name: string) => {
    const v = seat ? g.b : g.a, pile = data.seats[seat].piles[HAND]
    if (!pile.some(c => data.prints[c.print].name === name)) hold(seat, name)
    const c = data.seats[seat].piles[HAND].find(k => data.prints[k.print].name === name)!; assert.ok(c, `${name} is in hand`)
    v.do({ do: 'place', moves: [{ id: c.id, ...toTable(seats(2)[seat], 1.32, -0.72) }], up: true })
  }
  return { ...g, game, data, rules, add, piles, names, hold, yes, pick, choose, pass, attack, trainerAt }
}

test('a poisoned Pokemon cannot use its Poke-Body, and curing the condition lets it work again', t => {
  const g = start(t, { anns: ['Fermenter'], bobs: ['Shelled'], on: { a: ['Grass Energy', 'Fire Energy'], b: ['Fire Energy'] } })
  // Before Poison, the Poke-Body prevents the attack's damage.
  g.attack(0, 'Ferment')
  assert.match(g.lines(g.a).join('\n'), /Shelled takes no damage \(10 prevented by Shelled\)/)
  assert.equal(g.game.data.table.find(c => c.id === g.card('Shelled', 1)?.id)?.counters.blue, 1, 'the Defending Pokemon is Poisoned')
  assert.equal(g.data.marks?.filter(m => m.card === g.card('Shelled', 1)?.id && (m.effect as { rule?: string }).rule === 'no abilities').length, 1, 'a lasting effect stops its Poke-Bodies')

  g.pass(1) // Bob's turn ends
  g.attack(0, 'Prod')
  assert.match(g.lines(g.a).join('\n'), /Shelled takes 20 damage/, 'while Poisoned, the Poke-Body is off and 20 damage gets through')

  // Removing the Special Condition ends the effect, so the Poke-Body works again.
  g.trainerAt(1, 'Cure')
  assert.equal(g.game.data.table.find(c => c.id === g.card('Shelled', 1)?.id)?.counters.blue, undefined, 'the Poison is gone')
  assert.equal(g.data.marks?.filter(m => m.card === g.card('Shelled', 1)?.id && (m.effect as { rule?: string }).rule === 'no abilities').length ?? 0, 0, 'the lasting effect is gone')
  g.pass(1)
  g.attack(0, 'Prod')
  assert.match(g.lines(g.a).join('\n'), /Shelled takes no damage \(20 prevented by Shelled\)/, 'the Poke-Body works again, so no damage gets through')
})

test('a challenge asks the opponent, and a decline draws two cards', t => {
  const g = start(t, { anns: ['Pad'], bobs: ['Pad'] })
  g.add(0, ['A', 'B']); g.add(1, ['C', 'D'])
  g.trainerAt(0, 'Challenge')
  const q = g.q(g.b); assert.ok(q?.choices.some(c => c.port === 'yes') && q.choices.some(c => c.port === 'no'), 'the opponent is asked to accept')
  assert.ok(!g.q(g.a), 'the player is not asked')
  g.yes(1, 'no')
  assert.equal(g.a.hand().length, 2, 'the Challenge card is gone and two cards are drawn')
  assert.ok(!g.q(g.a) && !g.q(g.b), 'nothing is searched')
})

test('an accepted challenge lays searched Basic Pokemon face down, then shuffles and turns them face up', t => {
  const g = start(t, { anns: ['Pad'], bobs: ['Pad'] })
  g.add(0, ['A', 'B']); g.add(1, ['C', 'D'])
  g.trainerAt(0, 'Challenge'); g.yes(1, 'yes')
  assert.ok(g.q(g.a)?.cards, 'the player searches first')
  assert.ok(!g.q(g.b), 'the other player is not asked yet')
  g.pick(0, ['A'])
  const down = g.data.table.find(c => c.id === g.card('A', 0)?.id); assert.equal(down?.up, false, 'the chosen card lies face down on the Bench')
  g.pick(1, ['C'])
  assert.ok(!g.q(g.a) && !g.q(g.b), 'nothing more is asked')
  assert.equal(g.data.table.find(c => c.id === g.card('A', 0)?.id)?.up, true, 'the card is turned face up')
  assert.equal(g.data.table.find(c => c.id === g.card('C', 1)?.id)?.up, true, 'both players cards are turned face up')
})

test('a challenge may take no cards, and when both Benches are full it draws two without asking', t => {
  const g = start(t, { anns: ['Pad'], bobs: ['Pad'] })
  g.add(0, ['A', 'B']); g.add(1, ['C', 'D'])
  g.trainerAt(0, 'Challenge'); g.yes(1, 'yes')
  g.pick(0, []); g.pick(1, [])
  assert.equal(g.data.table.filter(c => [g.card('A', 0)?.id, g.card('C', 1)?.id].includes(c.id)).length, 0, 'no Basic Pokemon were put onto a Bench')
  assert.ok(!g.q(g.a) && !g.q(g.b))

  const full = start(t, { anns: ['Pad', 'Pad', 'Pad', 'Pad', 'Pad', 'Pad'], bobs: ['Pad', 'Pad', 'Pad', 'Pad', 'Pad', 'Pad'] })
  full.add(0, ['A', 'B']); full.add(1, ['C', 'D'])
  full.trainerAt(0, 'Challenge')
  assert.ok(!full.q(full.b), 'when both Benches are full the opponent is not asked')
  assert.equal(full.a.hand().length, 2, 'two cards are drawn instead')
})

test('the opponent picks between two effects, and the chosen one is carried out', t => {
  const g = start(t, { anns: ['Pad'], bobs: ['Pad'] })
  g.add(0, ['A', 'B'], 'Prizes'); g.add(1, ['C', 'D'], 'Prizes')
  g.trainerAt(0, 'Treaty')
  const q = g.q(g.b); assert.ok(q?.choices.length === 2, 'the opponent chooses one of two effects')
  assert.ok(!g.q(g.a), 'only the opponent is asked')
  g.choose(1, 'Everyone takes a Prize')
  assert.equal(g.a.hand().length, 1, 'the player gets a Prize')
  assert.equal(g.b.hand().length, 1, 'the opponent gets a Prize too')

  const other = start(t, { anns: ['Pad'], bobs: ['Pad'] })
  other.add(0, ['A', 'B'], 'Prizes'); other.add(1, ['C', 'D'], 'Prizes')
  other.add(0, ['E'])
  other.trainerAt(0, 'Treaty'); other.choose(1, 'You draw a card')
  assert.equal(other.a.hand().length, 1, 'the player draws one card')
  assert.equal(other.b.hand().length, 0, 'the opponent draws nothing')
})

test('a coin at a Knock Out may not be Knocked Out and go to the bottom of the deck, with no Prize card', t => {
  const g = start(t, { anns: ['Time Star', 'Helper'], bobs: ['Striker'], on: { b: ['Fire Energy'] }, coins: [true] })
  g.add(1, ['A', 'B'], 'Prizes')
  g.add(0, ['A', 'B'])
  g.pass(0) // Bob's turn
  g.attack(1, 'Smash')
  g.yes(0, 'yes')
  assert.ok(!g.q(g.a) && !g.q(g.b), 'the rest of the Knock Out is not asked about')
  assert.equal(g.card('Time Star', 0), undefined, 'it is not in play')
  assert.ok(g.names(0, g.rules.deck!).includes('Time Star'), 'it is in the deck')
  assert.deepEqual(g.piles(0)[g.rules.deck!][0] && g.data.prints[g.piles(0)[g.rules.deck!][0].print].name, 'Time Star', 'on the bottom of the deck')
  assert.ok(!g.names(0, HAND).includes('Time Star'), 'it was not drawn or put in the hand')
  assert.equal(g.piles(1).Prizes.length, 2, 'the opponent takes no Prize card')
  assert.equal(g.slot('Helper', 0), 'active', 'another Pokemon takes the Active Spot')
})

test('with tails the power lets the Knock Out happen, and the opponent takes a Prize', t => {
  const g = start(t, { anns: ['Time Star', 'Helper'], bobs: ['Striker'], on: { b: ['Fire Energy'] }, coins: [false] })
  g.add(1, ['A', 'B'], 'Prizes')
  g.pass(0); g.attack(1, 'Smash'); g.yes(0, 'yes')
  const q = g.q(g.a); assert.ok(q, 'the usual Knock Out question comes'); assert.ok(q.choices.some(c => c.port === 'out'))
  g.a.do({ do: 'answer', step: q.step, port: 'out' })
  assert.equal(g.piles(1).Prizes.length, 1, 'the opponent takes a Prize card')
  assert.ok(g.names(0, g.rules.discard!).includes('Time Star'), 'it is in the discard pile')
})

test('a Pokemon from the revealed opponent hand may be discarded to use one of its non-GX attacks', t => {
  const g = start(t, { anns: ['Snatcher'], bobs: ['Target'], on: { a: ['Darkness Energy'] } })
  g.add(1, ['Handy'], HAND)
  g.attack(0, 'Hypnotic Reign')
  g.yes(0, 'yes')
  const q = g.q(g.a); assert.ok(q?.cards, 'the revealed Pokemon is chosen')
  g.pick(0, ['Handy'])
  assert.equal(g.harm('Target', 1), 20, 'Nudge (non-GX) was used, not the GX attack')
  assert.ok(g.names(1, g.rules.discard!).includes('Handy'), 'the card is discarded')
})

test('the Pokemon from the hand may also be left alone', t => {
  const g = start(t, { anns: ['Snatcher'], bobs: ['Target'], on: { a: ['Darkness Energy'] } })
  g.add(1, ['Handy'], HAND)
  g.attack(0, 'Hypnotic Reign')
  g.yes(0, 'no')
  assert.equal(g.harm('Target', 1), 0, 'nothing is used')
  assert.ok(g.names(1, HAND).includes('Handy'), 'the card stays in the hand')
})
