import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const POLLEN = 'Pokemon Power: Sneezy Dust. As long as Mothwing is in play, cards in any player\'s discard piles are not affected by attacks or Pokemon Powers. This power stops working if Mothwing becomes Asleep, Confused, or Paralyzed.'
const HASTEN = "Pokemon Power: Hasten. Once during your turn (before your attack), you may flip a coin. If heads, prevent all effects of attacks, including damage, done to any of your Pokemon with Unown in its name during your opponent's next turn. If you have more than 1 Unown Dee in play, use only 1 [Hasten] each turn. This power can be used even if Unown Dee is Asleep, Confused, or Paralyzed."
const BALLOON = "Poke-Power: Puff Prick. Once during your opponent's turn, if this Pokemon is in the Active Spot and is damaged by an attack (even if this Pokemon is Knocked Out), you may flip a coin. If heads, the Attacking Pokemon is now Poisoned. Put 2 damage counters instead of 1 on that Pokemon between turns. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed."
const CARDS: Record<string, Record<string, string>> = {
  'Hue Energy': { Stage: 'Energy - Special', Text: 'This card provides every type of Energy but provides only 1 Energy at a time.' },
  Puffer: mon(BALLOON + ' | [C] Pop: 10 damage.', { HP: '60' }),
  Hopper: mon('[C] Hop: 10 damage.'),
  Plain: mon(), Recaller: mon('[C] Recall: 10 damage. Put 1 Basic Pokemon from your discard pile into your hand.'), Mothwing: mon(POLLEN + ' | [C] Dust: 10 damage.'),
  Glider: mon('[C] Glide: 10 damage. Put 1 Basic Pokemon from your discard pile into your hand.'), 'Fire Energy': energy,
  Lumber: mon("Poke-Power: Gusto. Once during your turn (before your attack), if Lumber is your Active Pokemon, you may flip a coin. If heads, Lumber's Slow Swat attack's base damage is 130 during this turn. If tails, Lumber can't attack or retreat during this turn. (If Lumber is no longer your Active Pokemon, this effect ends.) | [C] Slow Swat: 20 damage."),
  Wall: mon(undefined, { HP: '200' }),
  Blossom: mon("Poke-Power: Signal. When you attach a [G] Energy card or [P] Energy card from your hand to this Pokemon during your turn, you may use this power. If you attach a [G] Energy card, the Defending Pokemon is now Confused. If you attach a [P] Energy card, the Defending Pokemon is now Poisoned. This power can't be used if this Pokemon is affected by a Special Condition. | [C] Tap: 10 damage.", { HP: '90' }),
  Reactor: mon("Poke-Power: Feel. Once during your turn (before your attack), when you attach a [G] or [P] Energy card from your hand to this Pokemon (excluding effects of attacks or Poke-Powers), you may use this power. If you attach a [G] Energy card, the Defending Pokemon is now Asleep. If you attach a [P] Energy card, the Defending Pokemon is now Poisoned. This power can't be used if this Pokemon is affected by a Special Condition. | [C] Tap: 10 damage.", { HP: '90' }), 'Grass Energy': energy, 'Psychic Energy': energy,
  Speeder: mon("Poke-Power: Quick Charge. Once during your turn (before your attack), you may flip a coin until you get tails. For each heads, search your discard pile for a basic [R] Energy card or a basic [L] Energy card and attach it to this Pokemon. This power can't be used if this Pokemon is affected by a Special Condition or if you have another this Pokemon in play.", { HP: '90' }), 'Lightning Energy': energy, 'Water Energy': energy,
  'Unown Dee': mon(HASTEN + ' | [C] Scratch: 10 damage.', { HP: '60' }),
  Eye: mon('[C] Blink: 10 damage.', { HP: '60' }),
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }) => match(t, CARDS, anns, bobs, on)
/** Puts a card of the given name into the discard pile of a player. */
const discard = (g: ReturnType<typeof start>, seat: number, name: string) => g.room.game.add(seat, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }], g.room.game.rules.discard!, 'x')
const inDiscard = (g: ReturnType<typeof start>, seat: number, name: string) => g.data.seats[seat].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === name)

test('a Basic Pokemon in a discard pile stays there while a Pokemon with Sneezy Dust is in play', t => {
  const g = start(t, ['Recaller'], ['Mothwing']); discard(g, 0, 'Plain'); g.hit()
  assert.ok(inDiscard(g, 0, 'Plain'), 'the card is still in the discard pile'); assert.equal(g.a.hand().some(h => h.front.name === 'Plain'), false)
})

test('the discard pile of the opponent is protected too', t => {
  const g = start(t, ['Mothwing'], ['Recaller']); discard(g, 1, 'Plain'); g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); for (let i = 0; i < 9 && (g.q() || g.q(g.b)); i++) g.answer(g.q() ? g.a : g.b)
  assert.ok(inDiscard(g, 1, 'Plain'), 'the card is still in the opponent discard pile'); assert.equal(g.b.hand().some(h => h.front.name === 'Plain'), false)
})

test('without that Pokemon in play the attack takes the card as usual', t => {
  const g = start(t, ['Recaller'], ['Plain']); discard(g, 0, 'Plain'); g.hit()
  assert.equal(inDiscard(g, 0, 'Plain'), false); assert.equal(g.a.hand().some(h => h.front.name === 'Plain'), true)
})

test('Sneezy Dust works from the Bench, and stops while its Pokemon is Asleep', t => {
  const bench = start(t, ['Recaller'], ['Plain', 'Mothwing']); discard(bench, 0, 'Plain'); bench.hit()
  assert.ok(inDiscard(bench, 0, 'Plain'), 'from the Bench too')
  const ill = start(t, ['Recaller'], ['Mothwing']); ill.card('Mothwing', 1)!.turn = 3; discard(ill, 0, 'Plain'); ill.hit()
  assert.equal(inDiscard(ill, 0, 'Plain'), false, 'not while Asleep'); assert.equal(ill.a.hand().some(h => h.front.name === 'Plain'), true)
})

const gusto = (g: ReturnType<typeof start>, on: boolean) => { g.a.do({ do: 'ability', id: g.card('Lumber')!.id }); const c = g.q()?.choices.find(c => c.port === 'power'); if (c && on) say(g, c.port, c.value) }
const say = (g: ReturnType<typeof start>, port: string, value?: number) => g.a.do({ do: 'answer', step: g.q()!.step, port, ...(value === undefined ? {} : { value }) })

test('Gusto makes the attack 130 when the coin is heads, and nothing changes when it is declined', t => {
  const heads = start(t, ['Lumber'], ['Wall']); heads.room.game.coin = () => true; gusto(heads, true); heads.hit()
  assert.equal(heads.harm('Wall'), 130, 'the base damage is 130 instead of 20')
  const declined = start(t, ['Lumber'], ['Wall']); declined.room.game.coin = () => true; declined.hit(); assert.equal(declined.harm('Wall'), 20, 'the power was not used')
})

test('with tails Lumber can neither attack nor retreat this turn', t => {
  const g = start(t, ['Lumber', 'Hopper'], ['Wall']); g.room.game.coin = () => false; gusto(g, true)
  g.a.do({ do: 'attack' }); assert.equal(g.q(), undefined, 'no attack is offered'); assert.match(g.notices(g.a).at(-1)!, /can't attack this turn/)
  assert.equal(g.harm('Wall'), 0); g.away(); assert.equal(g.slot('Lumber'), 'active', 'no retreat either')
})

test('Gusto is used once in a turn and only from the Active Spot', t => {
  const bench = start(t, ['Hopper', 'Lumber'], ['Wall']); bench.room.game.coin = () => true; bench.a.do({ do: 'ability', id: bench.card('Lumber')!.id })
  assert.equal(bench.q(), undefined, 'a Benched Lumber cannot use it')
  const g = start(t, ['Lumber'], ['Wall']); g.room.game.coin = () => true; gusto(g, true)
  g.a.do({ do: 'ability', id: g.card('Lumber')!.id }); assert.ok(!g.q()?.choices.some(c => c.port === 'power'), 'not a second time'); assert.match(g.notices(g.a).at(-1)!, /has been used this turn/)
})

test('Puff Prick poisons the attacker on heads, and the poison then does 2 counters', t => {
  const g = start(t, ['Hopper'], ['Puffer']); g.room.game.coin = () => true; g.hit()
  assert.ok(!g.q(), 'Ann is not asked'); assert.ok(g.q(g.b), 'Bob, the player who owns Puffer, is asked')
  const b = g.q(g.b)!; g.b.do({ do: 'answer', step: b.step, port: 'yes' })
  assert.equal(g.card('Hopper')!.counters.blue, 1, 'poisoned'); assert.equal(g.harm('Hopper', 0), 20, 'poison is 2 counters, instead of 1')
})

test('declining the coin, or tails, leaves the attacker alone', t => {
  const no = start(t, ['Hopper'], ['Puffer']); no.room.game.coin = () => true; no.hit(); no.b.do({ do: 'answer', step: no.q(no.b)!.step, port: 'no' })
  assert.equal(no.card('Hopper')!.counters.blue, undefined); assert.equal(no.harm('Hopper', 0), 0)
  const tails = start(t, ['Hopper'], ['Puffer']); tails.room.game.coin = () => false; tails.hit(); tails.b.do({ do: 'answer', step: tails.q(tails.b)!.step, port: 'yes' })
  assert.equal(tails.card('Hopper')!.counters.blue, undefined, 'not poisoned on tails'); assert.equal(tails.harm('Hopper', 0), 0)
})

test('Puff Prick works only from the Active Spot, and not while Asleep', t => {
  const bench = start(t, ['Hopper'], ['Plain', 'Puffer']); bench.room.game.coin = () => true; bench.hit()
  assert.equal(bench.q(bench.b), undefined, 'a Benched Puffer is not asked'); assert.equal(bench.card('Hopper')!.counters.blue, undefined)
  const ill = start(t, ['Hopper'], ['Puffer']); ill.room.game.coin = () => true; ill.card('Puffer', 1)!.turn = 3; ill.hit()
  assert.equal(ill.q(ill.b), undefined, 'not while Asleep')
})

const hasten = (g: ReturnType<typeof start>) => { g.a.do({ do: 'ability', id: g.card('Unown Dee')!.id }); const c = g.q()?.choices.find(c => c.port === 'power'); if (c) g.a.do({ do: 'answer', step: g.q()!.step, port: 'power', value: c.value }) }
/** Bob's turn: his Active Pokemon attacks. */
const bobHits = (g: ReturnType<typeof start>) => { g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); for (let i = 0; i < 9 && (g.q() || g.q(g.b)); i++) g.answer(g.q() ? g.a : g.b) }

test('Hasten prevents the attacks on Unown Pokemon during the next turn of the opponent on heads', t => {
  const g = start(t, ['Unown Dee', 'Plain'], ['Hopper']); g.room.game.coin = () => true; hasten(g); bobHits(g)
  assert.equal(g.harm('Unown Dee', 0), 0, 'the attack does nothing'); assert.equal(g.harm('Hopper', 1), 0)
  const other = start(t, ['Plain', 'Eye'], ['Hopper']); other.room.game.coin = () => true; bobHits(other)
  assert.equal(other.harm('Plain', 0), 10, 'a Pokemon without Unown in its name is hit')
})

test('on tails the attacks on Unown Pokemon still do their damage', t => {
  const g = start(t, ['Unown Dee', 'Plain'], ['Hopper']); g.room.game.coin = () => false; hasten(g); bobHits(g)
  assert.equal(g.harm('Unown Dee', 0), 10)
})

test('Hasten can be used while Unown Dee is Asleep, and only one copy uses it each turn', t => {
  const ill = start(t, ['Unown Dee'], ['Hopper']); ill.card('Unown Dee')!.turn = 3; ill.room.game.coin = () => true; hasten(ill); bobHits(ill)
  assert.equal(ill.harm('Unown Dee', 0), 0, 'it works while Asleep')
  const twice = start(t, ['Unown Dee', 'Unown Dee'], ['Hopper']); twice.room.game.coin = () => true
  const [first, second] = twice.data.table.filter(c => c.holder === 0 && twice.data.prints[c.print].name === 'Unown Dee')
  twice.a.do({ do: 'ability', id: first.id }); assert.ok(twice.q()?.choices.some(c => c.port === 'power'), 'the first copy can use it')
  const c = twice.q()!.choices.find(c => c.port === 'power')!; twice.a.do({ do: 'answer', step: twice.q()!.step, port: 'power', value: c.value })
  twice.a.do({ do: 'ability', id: second.id }); assert.ok(!twice.q()?.choices.some(c => c.port === 'power'), 'the second copy cannot use it this turn')
  assert.match(twice.notices(twice.a).at(-1)!, /has been used this turn/)
})

/** Coins in order; the last one repeats. */
const flips = (g: ReturnType<typeof start>, coins: boolean[]) => { let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)] }
const charge = (g: ReturnType<typeof start>, on = true) => { g.a.do({ do: 'ability', id: g.card('Speeder')!.id }); const c = g.q()?.choices.find(c => c.port === 'power'); if (c && on) g.a.do({ do: 'answer', step: g.q()!.step, port: 'power', value: c.value }) }
const attached = (g: ReturnType<typeof start>) => g.data.table.filter(c => c.on === g.card('Speeder')!.id).map(c => g.data.prints[c.print].name)

/** Nothing attached at the start. */
const NONE = { b: ['Fire Energy'] }
test('Quick Charge takes one basic Energy of its types for each heads, and stops at tails', t => {
  const g = start(t, ['Speeder'], ['Hopper'], NONE); flips(g, [true, true, false]); for (const e of ['Fire Energy', 'Lightning Energy', 'Water Energy', 'Fire Energy']) discard(g, 0, e)
  charge(g); for (const want of ['Fire Energy', 'Lightning Energy']) if (g.q()) g.pick(want)
  assert.deepEqual(attached(g).sort(), ['Fire Energy', 'Lightning Energy'], 'two heads, two cards; the Water Energy stays')
  assert.equal(g.data.seats[0].piles[g.room.game.rules.discard!].length, 2)
})

test('declining the power, or a second Speeder in play, changes nothing', t => {
  const no = start(t, ['Speeder'], ['Hopper'], NONE); flips(no, [true, false]); discard(no, 0, 'Fire Energy'); charge(no, false)
  assert.deepEqual(attached(no), [])
  const two = start(t, ['Speeder', 'Speeder'], ['Hopper'], NONE); flips(two, [true, false]); discard(two, 0, 'Fire Energy')
  const [first] = two.data.table.filter(c => c.holder === 0 && two.data.prints[c.print].name === 'Speeder')
  two.a.do({ do: 'ability', id: first.id }); assert.ok(!two.q()?.choices.some(c => c.port === 'power'), 'not with another in play')
})

test('Quick Charge does not work while its Pokemon is Asleep', t => {
  const ill = start(t, ['Speeder'], ['Hopper'], NONE); ill.card('Speeder')!.turn = 3; flips(ill, [true, false]); discard(ill, 0, 'Fire Energy')
  ill.a.do({ do: 'ability', id: ill.card('Speeder')!.id }); assert.ok(!ill.q()?.choices.some(c => c.port === 'power'), 'stops working while Asleep')
  assert.deepEqual(attached(ill), [])
})

/** Attaches an Energy card from Ann's hand to Reactor, then answers her power if it is offered. */
const feel = (g: ReturnType<typeof start>, name: string, on: string | boolean = 'Reactor') => { const use = on !== false; const who = typeof on === 'string' ? on : 'Reactor'; g.a.do({ do: 'attach', ids: [g.a.hand().find(h => h.front.name === name)!.id], to: g.card(who)!.id }); if (use && g.q()?.choices.some(c => c.port === 'yes')) g.a.do({ do: 'answer', step: g.q()!.step, port: 'yes' }) }

test('Feel makes the Defending Pokemon Asleep after Grass Energy, and Poisoned after Psychic Energy', t => {
  const g = match(t, CARDS, ['Reactor'], ['Hopper'], NONE, ['Grass Energy']); feel(g, 'Grass Energy')
  assert.ok(g.card('Hopper', 1)!.turn, 'Asleep'); assert.equal(g.card('Hopper', 1)!.counters.blue, undefined)
  const p = match(t, CARDS, ['Reactor'], ['Hopper'], NONE, ['Psychic Energy']); feel(p, 'Psychic Energy')
  assert.equal(p.card('Hopper', 1)!.counters.blue, 1, 'Poisoned'); assert.ok(!p.card('Hopper', 1)!.turn)
})

test('Feel is not offered for other Energy, is not used when declined, and works once a turn', t => {
  const fire = match(t, CARDS, ['Reactor'], ['Hopper'], NONE, ['Fire Energy']); feel(fire, 'Fire Energy')
  assert.ok(!fire.card('Hopper', 1)!.turn, 'Fire is not one of its Energy')
  const no = match(t, CARDS, ['Reactor'], ['Hopper'], NONE, ['Grass Energy']); feel(no, 'Grass Energy', false)
  assert.ok(!no.card('Hopper', 1)!.turn, 'declined')
  const twice = match(t, CARDS, ['Reactor'], ['Hopper'], NONE, ['Grass Energy', 'Psychic Energy']); feel(twice, 'Grass Energy')
  feel(twice, 'Psychic Energy')
  assert.equal(twice.card('Hopper', 1)!.counters.blue, undefined, 'not again in the turn')
})

test('Signal confuses the Defending Pokemon after Grass Energy, and poisons it after Psychic Energy', t => {
  const g = match(t, CARDS, ['Blossom'], ['Hopper'], NONE, ['Grass Energy']); feel(g, 'Grass Energy', 'Blossom')
  assert.equal(g.card('Hopper', 1)!.turn, 2, 'Confused')
  assert.equal(g.card('Hopper', 1)!.counters.blue, undefined, 'not Poisoned by Grass')
  const p = match(t, CARDS, ['Blossom'], ['Hopper'], NONE, ['Psychic Energy']); feel(p, 'Psychic Energy', 'Blossom')
  assert.equal(p.card('Hopper', 1)!.counters.blue, 1, 'Poisoned')
  assert.ok(!p.card('Hopper', 1)!.turn, 'not Confused by Psychic')
  const both = match(t, CARDS, ['Blossom'], ['Hopper'], NONE, ['Hue Energy']); feel(both, 'Hue Energy', 'Blossom')
  assert.equal(both.card('Hopper', 1)!.turn, 2); assert.equal(both.card('Hopper', 1)!.counters.blue, 1, 'an Energy of every type does both')
  const old = match(t, CARDS, ['Blossom'], ['Hopper'], { a: ['Grass Energy'] }, ['Psychic Energy']); for (const c of old.data.table) if (c.on) c.laid = old.data.turn.n
  feel(old, 'Psychic Energy', 'Blossom'); assert.ok(!old.card('Hopper', 1)!.turn, 'only the Energy attached just now counts'); assert.equal(old.card('Hopper', 1)!.counters.blue, 1)
})

test('Signal does nothing for other Energy, and is refused while the Pokemon is affected by a Special Condition', t => {
  const fire = match(t, CARDS, ['Blossom'], ['Hopper'], NONE, ['Fire Energy']); fire.a.do({ do: 'attach', ids: [fire.a.hand().find(h => h.front.name === 'Fire Energy')!.id], to: fire.card('Blossom')!.id })
  assert.ok(!fire.q()?.choices.some(c => c.port === 'yes'), 'not offered for Fire')
  const ill = match(t, CARDS, ['Blossom'], ['Hopper'], NONE, ['Grass Energy']); ill.card('Blossom')!.turn = 3
  ill.a.do({ do: 'attach', ids: [ill.a.hand().find(h => h.front.name === 'Grass Energy')!.id], to: ill.card('Blossom')!.id })
  assert.ok(!ill.q()?.choices.some(c => c.port === 'yes'), 'refused while Asleep')
})
