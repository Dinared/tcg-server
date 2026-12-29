import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Base: mon(), Frail: mon(undefined, { HP: '10' }), Guard: mon(undefined, { HP: '10' }), Boomy: mon('[C] Boom: 10 damage. This Pokemon does 30 damage to itself.', { HP: '30' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Striker: mon('[C] Jab: 30 damage.'), Toxer: mon('[C] Tox: 20 damage. The Defending Pokemon is now Poisoned.'), Dazer: mon('[C] Daze: 20 damage. The Defending Pokemon is now Confused.'),
  Marker: mon('[C] Mark: Put 3 damage counters on the Defending Pokemon.'),
  Flooder: mon("[C] Flood: This attack does 10 damage to each of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Runner: mon('[C] Dash: Switch this Pokemon with 1 of your Benched Pokemon.'),
  Thief: mon('[C] Steal: Take 2 Prize cards.'),
  Echo: mon('[C] Reflect: If Echo was attacked last turn, do the final result of that attack on Echo to the Defending Pokemon.'),
  Kopi: mon("[C][C] Mirror: If the Defending Pokemon attacked last turn, and Kopi was in play during that attack, Kopi copies that attack except for its Energy costs and anything else required in order to use that attack."),
  Late: mon("[C][C] Mirror: If the Defending Pokemon attacked last turn, and Late was in play during that attack, Late copies that attack except for its Energy costs and anything else required in order to use that attack.", { Stage: 'Stage 1 - Base' }),
  Pursuer: mon("[C] Search: This attack does 30 damage to 1 of your opponent's Benched Pokemon. If that Pokemon retreated from the Active Spot during your opponent's last turn, this attack does 120 damage instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Drill: mon("[C] Low: All damage done to Drill during your opponent's next turn is reduced by 20 (after applying Weakness and Resistance). | [C] High: 60 damage. This attack can't be used unless Drill used its Low attack last turn."),
  Slap: mon("[C] Bop: 20+ damage. If an attack damaged Slap during your opponent's last turn, this attack does 20 damage plus 10 more damage. If not, this attack does 20 damage."),
  Chime: mon('[C] Snooze: The Defending Pokemon is now Asleep. | [C] Lull: If the Defending Pokemon is Asleep and was attacked with Snooze during your last turn, it is Knocked Out.'),
  Orb: mon("Pokemon Power: Glow. If an attack damaged Orb during your opponent's last turn and Orb was your Active Pokemon, Orb's Beam attack does that much more damage to the Defending Pokemon. This power can be used even if Orb is Confused. | [C] Beam: 10 damage."),
  Sparky: mon("Poke-Power: Cheer. Once during your turn (before your attack), if any Pokemon were Knocked Out during your opponent's last turn, you may draw 2 cards. You can't use more than 1 Cheer Poke-Power each turn. This power can't be used if Sparky is affected by a Special Condition. | [C] Zap: 10 damage."),
  Lazy: mon("Poke-Body: Slow. If Lazy used any attacks during your last turn, Lazy can't attack. | [C] Nudge: 20 damage."),
  Wish: mon("[C] Spite: If Wish was damaged by an attack during your opponent's last turn, this attack does the same amount of damage to the Defending Pokemon. | [C] Bop: 20 damage."),
  Warden: mon("[C] Fine: 20 damage. If a Guard you had in play was Knocked Out by damage from an opponent's attack during their last turn, put all Energy attached to the Defending Pokemon into your opponent's hand. | [C] Other: 10 damage."),
  Reply: mon("[C] Back: 20+ damage. If this Pokemon was damaged by an attack during your opponent's last turn while it was your Active Pokemon, this attack does 80 more damage."),
  Score: mon('[C] Tally: 20+ damage. This attack does 80 more damage for each Prize card your opponent took on their last turn.'),
}
const match = (t: TestContext, anns: string[], bobs: string[], o: { a?: string[]; b?: string[]; hand?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: o.a ?? ['Fire Energy', 'Fire Energy'], b: o.b ?? ['Fire Energy', 'Fire Energy'] }, o.hand ?? []), { game } = g.room, { rules } = game
  let flips = 0; const coins = o.coins ?? [true]; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const answer = (v = g.a, choose?: string) => {
    const q = g.q(v); assert.ok(q, 'there is no question')
    if (q.cards) { const ok = q.cards.filter(c => c.ok), want = choose ? ok.filter(c => c.front.name === choose) : ok.slice(0, Math.max(1, q.least ?? 1)); assert.ok(want.length, `no card ${choose}`); v.do({ do: 'answer', step: q.step, port: 'pick', ids: want.map(c => c.id) }) }
    else { const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  }
  /** Uses an attack by its name. False if it is not among those that can be used. */
  const uses = (v: any, name: string) => { v.do({ do: 'attack' }); const q = g.q(v); if (!q) return false; const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); if (!c) { const no = q.choices.find(c => c.port === 'no'); if (no) v.do({ do: 'answer', step: q.step, port: 'no' }); return false } v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value }); return true }
  const pass = (v: any = g.a) => v.do({ do: 'turnto', by: 1 })
  const finish = () => { for (let i = 0; i < 20 && (g.q() || g.q(g.b)); i++) { const q = (g.q() ?? g.q(g.b))!, v = g.q() ? g.a : g.b; v.do({ do: 'answer', step: q.step, port: q.choices[0].port, ...(q.cards ? { ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) } : { value: q.choices[0].value }) }) } }
  const retreat = (v: any = g.a, choose?: string) => { v.do({ do: 'retreat' }); for (let i = 0; g.q(v) && i < 5; i++) answer(v, i === 1 ? choose : undefined) }
  const give = (names: string[], seat = 0, zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const stock = (seat: number, n: number) => give(Array<string>(n).fill('Plain'), seat, 'Prizes')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const hand = (seat = 0) => pile(HAND, seat)
  const use = (v: any, seat: number, name: string) => { const c = g.card(name, seat); assert.ok(c, name); v.do({ do: 'ability', id: c.id }); const q = g.q(v); if (!q) return false; const power = q.choices.find(c => c.port === 'power'); if (power) v.do({ do: 'answer', step: q.step, port: 'power', value: power.value }); if (g.q(v)) answer(v); return true }
  return { ...g, answer, uses, pass, finish, retreat, give, stock, pile, hand, use }
}

test('the final result of an attack on this Pokemon is done back as damage and condition', t => {
  const g = match(t, ['Echo'], ['Striker'])
  g.pass(g.a); assert.equal(g.data.turn.seat, 1)
  assert.ok(g.uses(g.b, 'Jab'))
  assert.equal(g.data.turn.seat, 0)
  assert.ok(g.uses(g.a, 'Reflect'))
  assert.equal(g.harm('Striker'), 30)
  const h = match(t, ['Echo'], ['Striker'])
  assert.ok(h.uses(h.a, 'Reflect')); assert.equal(h.harm('Striker'), 0)
  const k = match(t, ['Echo'], ['Dazer'])
  k.pass(k.a); assert.ok(k.uses(k.b, 'Daze')); assert.ok(k.uses(k.a, 'Reflect'))
  assert.equal(k.harm('Dazer'), 20); assert.equal(k.card('Dazer', 1).turn, 2, 'the Confusion is done back too')
  const m = match(t, ['Echo'], ['Marker'])
  m.pass(m.a); assert.ok(m.uses(m.b, 'Mark')); assert.ok(m.uses(m.a, 'Reflect'))
  assert.equal(m.harm('Marker'), 0, 'damage counters are not done back')
  const b = match(t, ['Plain', 'Echo'], ['Flooder'], { hand: ['Fire Energy'] })
  b.a.do({ do: 'attach', ids: [b.a.hand().find(c => c.front.name === 'Fire Energy')!.id], to: b.card('Echo').id })
  b.pass(b.a); assert.ok(b.uses(b.b, 'Flood'))
  b.retreat(b.a, 'Echo'); assert.ok(b.uses(b.a, 'Reflect'))
  assert.equal(b.harm('Flooder'), 10, 'also when it was damaged on the Bench')
})

test('an attack the Defending Pokemon used last turn is copied, but not by a newly evolved copy', t => {
  const g = match(t, ['Kopi'], ['Striker'])
  g.pass(g.a); assert.ok(g.uses(g.b, 'Jab')); assert.ok(g.uses(g.a, 'Mirror'))
  assert.equal(g.harm('Striker'), 30)
  const h = match(t, ['Kopi'], ['Striker'])
  assert.ok(h.uses(h.a, 'Mirror')); assert.equal(h.harm('Striker'), 0)
  const k = match(t, ['Kopi'], ['Dazer'])
  k.pass(k.a); assert.ok(k.uses(k.b, 'Daze')); assert.ok(k.uses(k.a, 'Mirror'))
  assert.equal(k.harm('Dazer'), 20); assert.equal(k.card('Dazer', 1).turn, 2)
  const m = match(t, ['Base'], ['Striker'], { hand: ['Late'] })
  m.pass(m.a); assert.ok(m.uses(m.b, 'Jab'))
  const late = m.a.hand().find(c => c.front.name === 'Late')!
  m.a.do({ do: 'evolve', id: late.id, on: m.card('Base').id })
  assert.ok(m.uses(m.a, 'Mirror')); assert.equal(m.harm('Striker'), 0, 'it was not in play during the attack')
})

test('a Benched Pokemon that retreated, and not one switched by an attack, takes more damage', t => {
  const test = (how: 'retreat' | 'dash', choose: string) => {
    const g = match(t, ['Pursuer'], ['Runner', 'Next', 'Wet'], { a: ['Fire Energy'] })
    g.pass(g.a)
    if (how === 'retreat') { g.retreat(g.b, 'Next'); g.pass(g.b) } else { assert.ok(g.uses(g.b, 'Dash')); g.answer(g.b, 'Next') }
    assert.ok(g.uses(g.a, 'Search')); g.answer(g.a, choose)
    return [g.harm('Runner'), g.harm('Next'), g.harm('Wet')]
  }
  assert.deepEqual(test('retreat', 'Runner'), [120, 0, 0], 'chosen after retreating')
  assert.deepEqual(test('retreat', 'Wet'), [0, 0, 30], 'only the one that retreated')
  assert.deepEqual(test('dash', 'Runner'), [30, 0, 0], 'a switch is not a retreat')
})

test('an attack can be used only after the named attack in the last turn', t => {
  const g = match(t, ['Drill'], ['Plain'])
  assert.ok(!g.uses(g.a, 'High'), 'not before Low')
  assert.ok(g.uses(g.a, 'Low'))
  g.pass(g.b)
  assert.ok(g.uses(g.a, 'High'), 'after Low in the last turn')
  assert.equal(g.harm('Plain'), 60)
})

test('a Pokémon damaged by an attack last turn does more damage, but not from counters', t => {
  const g = match(t, ['Slap'], ['Striker'])
  assert.ok(g.uses(g.a, 'Bop')); assert.equal(g.harm('Striker'), 20)
  const h = match(t, ['Slap'], ['Striker'])
  h.pass(h.a); assert.ok(h.uses(h.b, 'Jab')); assert.ok(h.uses(h.a, 'Bop'))
  assert.equal(h.harm('Striker'), 30)
  const k = match(t, ['Slap'], ['Marker'])
  k.pass(k.a); assert.ok(k.uses(k.b, 'Mark')); assert.ok(k.uses(k.a, 'Bop'))
  assert.equal(k.harm('Marker'), 20, 'damage counters are not attack damage')
})

test('the same attack knocks out a sleeping Pokémon that was attacked with it last turn', t => {
  const g = match(t, ['Chime'], ['Plain'], { coins: [false] })
  assert.ok(g.uses(g.a, 'Snooze'))
  g.pass(g.b)
  assert.ok(g.uses(g.a, 'Lull'))
  assert.ok(!g.card('Plain', 1))
  const h = match(t, ['Chime'], ['Plain'], { coins: [false] })
  assert.ok(h.uses(h.a, 'Lull')); assert.ok(h.card('Plain', 1), 'not asleep')
  const k = match(t, ['Chime'], ['Plain'], { coins: [true] })
  assert.ok(k.uses(k.a, 'Snooze')); k.pass(k.b); assert.ok(k.uses(k.a, 'Lull')); assert.ok(k.card('Plain', 1), 'it woke up')
})

test('an attack does more when its Pokémon was damaged while Active last turn', t => {
  const g = match(t, ['Orb'], ['Striker'])
  assert.ok(g.uses(g.a, 'Beam')); assert.equal(g.harm('Striker'), 10)
  const h = match(t, ['Orb'], ['Striker'])
  h.pass(h.a); assert.ok(h.uses(h.b, 'Jab')); assert.ok(h.uses(h.a, 'Beam'))
  assert.equal(h.harm('Striker'), 40)
  const c = match(t, ['Orb'], ['Dazer'])
  c.pass(c.a); assert.ok(c.uses(c.b, 'Daze')); assert.ok(c.uses(c.a, 'Beam'))
  assert.equal(c.harm('Dazer'), 30, 'the power works even while Confused')
  const k = match(t, ['Plain', 'Orb'], ['Flooder'], { hand: ['Fire Energy'] })
  k.a.do({ do: 'attach', ids: [k.a.hand().find(c => c.front.name === 'Fire Energy')!.id], to: k.card('Orb').id })
  k.pass(k.a); assert.ok(k.uses(k.b, 'Flood'))
  k.retreat(k.a, 'Orb'); assert.ok(k.uses(k.a, 'Beam'))
  assert.equal(k.harm('Flooder'), 10, 'not while on the Bench')
})

test('a power can be used after any Pokémon was Knocked Out in the last turn', t => {
  const g = match(t, ['Sparky'], ['Boomy', 'Next'])
  g.stock(0, 3)
  assert.ok(!g.use(g.a, 0, 'Sparky'), 'no knockout last turn')
  g.pass(g.a); assert.ok(g.uses(g.b, 'Boom')); g.finish()
  g.give(['Wet', 'Wet'], 0, g.room.game.rules.deck)
  const had = g.a.hand().length
  assert.ok(g.use(g.a, 0, 'Sparky'))
  assert.equal(g.a.hand().length, had + 2)
})

test('a Pokémon that attacked last turn cannot attack again until it waits a turn', t => {
  const g = match(t, ['Lazy'], ['Plain'])
  assert.ok(g.uses(g.a, 'Nudge')); g.pass(g.b)
  assert.ok(!g.uses(g.a, 'Nudge'))
  g.pass(g.a); g.pass(g.b)
  assert.ok(g.uses(g.a, 'Nudge'))
})

test('damage from an attack last turn is done again by a later attack', t => {
  const g = match(t, ['Wish'], ['Striker'])
  assert.ok(g.uses(g.a, 'Spite')); assert.equal(g.harm('Striker'), 0)
  const h = match(t, ['Wish'], ['Striker'])
  h.pass(h.a); assert.ok(h.uses(h.b, 'Jab')); assert.ok(h.uses(h.a, 'Spite'))
  assert.equal(h.harm('Striker'), 30)
  const k = match(t, ['Wish'], ['Marker'])
  k.pass(k.a); assert.ok(k.uses(k.b, 'Mark')); assert.ok(k.uses(k.a, 'Spite'))
  assert.equal(k.harm('Marker'), 0, 'damage counters are not attack damage')
})

test('a named Pokémon Knocked Out by an attack last turn lets an attack return the Energy', t => {
  const g = match(t, ['Warden'], ['Flooder'])
  const before = g.hand(1).length
  assert.ok(g.uses(g.a, 'Fine')); assert.equal(g.hand(1).length, before, 'no Energy returned yet')
  const h = match(t, ['Warden', 'Guard'], ['Flooder'])
  h.stock(1, 3)
  h.pass(h.a); assert.ok(h.uses(h.b, 'Flood')); h.finish()
  assert.ok(!h.card('Guard'), 'the named Pokemon was Knocked Out')
  assert.ok(h.uses(h.a, 'Fine'))
  assert.equal(h.hand(1).filter(n => n === 'Fire Energy').length, 2)
  assert.equal(h.data.table.filter(c => c.on === h.card('Flooder', 1).id).length, 0)
})

test('the 80 more damage needs the damage while Active, not on the Bench', t => {
  const g = match(t, ['Reply'], ['Striker'])
  assert.ok(g.uses(g.a, 'Back')); assert.equal(g.harm('Striker'), 20)
  const h = match(t, ['Reply'], ['Striker'])
  h.pass(h.a); assert.ok(h.uses(h.b, 'Jab')); assert.ok(h.uses(h.a, 'Back'))
  assert.equal(h.harm('Striker'), 100)
  const k = match(t, ['Plain', 'Reply'], ['Flooder'], { hand: ['Fire Energy'] })
  k.a.do({ do: 'attach', ids: [k.a.hand().find(c => c.front.name === 'Fire Energy')!.id], to: k.card('Reply').id })
  k.pass(k.a); assert.ok(k.uses(k.b, 'Flood')); k.retreat(k.a, 'Reply'); assert.ok(k.uses(k.a, 'Back'))
  assert.equal(k.harm('Flooder'), 20, 'damaged on the Bench')
})

test('damage grows with the Prize cards the opponent took last turn', t => {
  const g = match(t, ['Score', 'Frail'], ['Flooder'])
  g.stock(1, 3)
  g.pass(g.a); assert.ok(g.uses(g.b, 'Flood')); g.finish()
  assert.ok(!g.card('Frail', 0), 'the Prize card was taken for a Knock Out')
  assert.ok(g.uses(g.a, 'Tally')); assert.equal(g.harm('Flooder'), 100)
  const f = match(t, ['Score'], ['Thief'])
  f.stock(1, 3)
  f.pass(f.a); assert.ok(f.uses(f.b, 'Steal')); assert.ok(f.uses(f.a, 'Tally'))
  assert.equal(f.harm('Thief'), 180)
  const h = match(t, ['Score'], ['Plain'])
  assert.ok(h.uses(h.a, 'Tally')); assert.equal(h.harm('Plain'), 20)
})
