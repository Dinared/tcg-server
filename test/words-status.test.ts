import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '1', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium card comes into play.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Heavy: mon(undefined, { 'Retreat Cost': '3' }), Light: mon(undefined, { 'Retreat Cost': '1' }),
  Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  'Odd Energy': { Stage: 'Energy - Special', Text: 'This card provides [R] Energy.' },
  Sleep: mon('[C] Hush: The Defending Pokemon is now Asleep.'), Paralyze: mon('[C] Shake: The Defending Pokemon is now Paralyzed.'),
  Burn: mon('[C] Scorch: The Defending Pokemon is now Burned.'), Poison: mon('[C] Sour: The Defending Pokemon is now Poisoned.'),
  Daze: mon('[C] Lull: The Defending Pokemon is now Confused.'),
  Multi: mon('[G] Mix: 20+ damage. If this Pokemon has 3 Energy attached to it, the Defending Pokemon is now Burned and Poisoned. If this Pokemon has 4 or more Energy attached to it, this attack does 20 damage plus 40 more damage and the Defending Pokemon is now Asleep, Burned, and Poisoned.'),
  EmberCare: mon('Ability: Warmth. Once during your turn (before your attack), if this Pokemon has any basic [R] Energy attached to it, you may heal 50 damage from it. | [C] Tap: 10 damage.'),
  Rager: mon("Ability: Fury. If this Pokemon does any damage while it's Confused (even to itself), it does 30 more damage. | [C] Smack: 40 damage."),
  Verdant: mon("Ability: Green Veil. As long as this Pokemon is in play, each of your Active Pokemon that has [G] Energy attached to it can't be affected by any Special Conditions. | [C] Tap: 10 damage."),
  Chill: mon("Ability: Cold Ward. Each of your Pokemon that has any [W] Energy attached to it can't be Paralyzed. (If any of those Pokemon are Paralyzed, remove that Special Condition.) | [C] Tap: 10 damage."),
  Spiker: mon("Ability: Barbs. Whenever your opponent's Active Pokemon retreats, their new Active Pokemon is Poisoned. | [C] Tap: 10 damage."),
  Sludge: mon("Poke-Body: Muck. At the end of each player's turn, each of your opponent's Active Pokemon that has any [G] Energy attached to it is now Poisoned. If that Pokemon is already Poisoned, Muck Poke-Body does nothing to that Pokemon. | [C] Tap: 10 damage."),
  Miasma: mon('Ability: Fumes. At any time between turns, each player puts 1 more damage counter on his or her Poisoned Pokemon. | [C] Tap: 10 damage.'),
  Pyre: mon('Ability: Heat. As long as this Pokemon is your Active Pokemon, put 4 damage counters instead of 2 on Burned Pokemon between turns. | [C] Tap: 10 damage.'),
  Weep: mon('Poke-Body: Leak. As long as this Pokemon is your Active Pokemon, put 1 damage counter on each Pokemon that remains Poisoned between turns. | [C] Tap: 10 damage.'),
  Brace: tool("If the Retreat Cost of the Pokemon this card is attached to is 3 or more, that Pokemon gets +20 HP and can't be Confused. (If that Pokemon is currently Confused, remove that Special Condition.)"),
  FlameGround: { Stage: 'Trainer - Stadium', Text: `Put 4 damage counters instead of 2 on each Burned Pokemon between turns. The Special Condition Burned can't be removed by evolving or devolving the Burned Pokemon. | ${STADIUM_RULE}` },
  Returner: mon("[C] Return: Choose an evolved Pokemon (your own or your opponent's). Return the highest Stage Evolution card on that Pokemon to its player's hand. That Pokemon is no longer Asleep, Confused, Paralyzed, or Poisoned, or anything else that might be the result of an attack (just as if you had evolved it)."),
  Mixed: mon('[R] Mixed: 30+ damage. If this Pokemon has 3 or more different types of basic Energy cards attached to it, this attack does 30 damage plus 20 more damage and the Defending Pokemon is now Confused.'),
  BasicTypes: mon('[R] Basic Types: 30+ damage. If the Pokemon using this attack has [R] and [L] basic Energy cards attached to it, this attack does 30 damage plus 10 more damage and the Defending Pokemon is now Asleep and Poisoned.'),
  MoreEnergy: mon('[R] More Energy: 40+ damage. If you have more Energy in play than your opponent, this attack does 40 damage plus 20 more damage and the Defending Pokemon is now Burned and Confused.'),
}

const match = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { data } = game
  const give = (seat: number, names: string[], zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const held = (seat: number, name: string) => data.seats[seat].piles[HAND].find(c => data.prints[c.print].name === name)!
  const coins = (...vals: boolean[]) => { const q = [...vals]; let n = 0; game.coin = () => { assert.ok(q.length, 'a coin too many'); n++; return q.shift()! }; return () => n }
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  const evolve = (seat: number, name: string, from: string) => { const v = seat ? g.b : g.a; const was = data.turn.seat; data.turn.seat = seat; v.do({ do: 'evolve', id: held(seat, name).id, on: g.card(from, seat).id }); data.turn.seat = was }
  const answerAll = (v = g.a) => { for (let i = 0; i < 10 && (g.q(v) || g.q()); i++) { const who = g.q(v) ? v : g.a, q = g.q(who)!; if (q.cards) who.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) }); else { const c = q.choices.find(c => c.port === 'yes') ?? q.choices[0]; who.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } } }
  const ability = (v: typeof g.a, seat: number, name: string) => { v.do({ do: 'ability', id: g.card(name, seat)!.id }); for (let i = 0; i < 6 && g.q(v); i++) { const q = g.q(v)!; if (q.cards) v.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) }); else { const c = q.choices.find(c => c.port === 'yes') ?? q.choices.find(c => c.port === 'power') ?? q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) } } }
  const attack = (v: typeof g.a, name: string) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); const c = q?.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); if (!c) return false; v.do({ do: 'answer', step: q!.step, port: c.port, value: c.value }); return true }
  return { ...g, game, data, give, held, coins, pass, evolve, answerAll, ability, attack }
}

test('the status wordings and combined conditions are read', () => {
  const read = (text: string, hp = '100') => readPokemon({ name: 'Zed', text, hp })[0]
  const steps = (text: string, hp = '100') => { const l = read(text, hp); assert.equal(l.kind, 'attack', l.kind === 'manual' ? l.rest : text); return l.kind === 'attack' ? l.steps : [] }
  assert.deepEqual(steps('[G] Mix: 20 damage. If this Pokemon has 3 Energy attached to it, the Defending Pokemon is now Burned and Poisoned.'), [{ do: 'if', test: { on: { who: 'this' }, units: 3, exact: true }, steps: [{ do: 'condition', which: ['burned', 'poisoned'], on: { who: 'defending' } }] }])
  assert.deepEqual(steps('[R] Mix: 20+ damage. If this Pokemon has 4 or more Energy attached to it, this attack does 20 damage plus 40 more damage and the Defending Pokemon is now Asleep, Burned, and Poisoned.'), [{ do: 'if', test: { on: { who: 'this' }, units: 4 }, steps: [{ do: 'more', n: 40 }, { do: 'condition', which: ['asleep', 'burned', 'poisoned'], on: { who: 'defending' } }] }])
  assert.deepEqual(steps('[C] Heal: If this Pokemon has any basic [R] Energy attached to it, heal 10 damage from this Pokemon.'), [{ do: 'if', test: { on: { who: 'this' }, fuelled: { is: 'energy', type: 'R', basic: true } }, steps: [{ do: 'heal', n: 10, on: { who: 'this' } }] }])
  assert.deepEqual(steps('[C] Many: 30+ damage. If you have more Energy in play than your opponent, this attack does 30 damage plus 10 more damage.'), [{ do: 'if', test: { compare: [{ count: 'energy', on: { side: 'you', pick: 'all' } }, { count: 'energy', on: { side: 'opponent', pick: 'all' } }], is: 'more' }, steps: [{ do: 'more', n: 10 }] }])
  assert.deepEqual(steps('[C] Two: 30+ damage. If the Pokemon using this attack has [R] and [L] basic Energy cards attached to it, this attack does 30 damage plus 10 more damage.'), [{ do: 'if', test: { both: [{ on: { who: 'this' }, has: 'energy', type: 'R', basic: true }, { on: { who: 'this' }, has: 'energy', type: 'L', basic: true }] }, steps: [{ do: 'more', n: 10 }] }])
  const ab = read('Ability: Warm. Once during your turn (before your attack), if this Pokemon has any basic [R] Energy attached to it, you may heal 50 damage from it. | [C] Tap: 10 damage.')
  assert.equal(ab.kind, 'ability'); if (ab.kind === 'ability') assert.deepEqual([ab.needs, ab.steps], [{ on: { who: 'this' }, fuelled: { is: 'energy', type: 'R', basic: true } }, [{ do: 'may', steps: [{ do: 'heal', n: 50, on: { who: 'this' } }] }]])
  assert.deepEqual(steps('[C] Gleam. The Defending Pokemon is now Asleep.'), [{ do: 'condition', which: ['asleep'], on: { who: 'defending' } }])
  assert.deepEqual(steps('[C] Brill: 10 damage. Choose an Energy card attached to the Defending Pokemon, if any, and your opponent shuffles that card into his or her deck.'), [{ do: 'pick up', take: [{ n: 1, of: [{ is: 'energy' }] }], from: { who: 'defending' }, to: { zone: 'deck', who: 'opponent' } }])
  assert.deepEqual(steps("[C] Fling: 30+ damage. If this Pokemon has [R] and [L] basic Energy cards attached to it, this attack does 30 damage plus 10 more damage and lets you put 1 damage counter on each of your opponent's Benched Pokemon."), [{ do: 'if', test: { both: [{ on: { who: 'this' }, has: 'energy', type: 'R', basic: true }, { on: { who: 'this' }, has: 'energy', type: 'L', basic: true }] }, steps: [{ do: 'more', n: 10 }, { do: 'counters', n: 1, on: { side: 'opponent', at: 'bench', pick: 'all' } }] }])
})

test('combined damage and conditions follow the Energy attached', t => {
  for (const [n, dmg, names] of [[3, 50, [['burned', 1], ['poisoned', 1], ['asleep', 0]]], [4, 90, [['burned', 1], ['poisoned', 1], ['asleep', 1]]]] as const) {
    const g = match(t, ['Multi'], ['Plain'], { a: Array<string>(n).fill('Grass Energy') }); g.game.coin = () => false; assert.ok(g.attack(g.a, 'Mix')); assert.equal(g.harm('Plain'), dmg)
    const c = g.card('Plain', 1)!; assert.equal(c.counters.red ?? 0, names.find(q => q[0] === 'burned')![1]); assert.equal(c.counters.blue ?? 0, names.find(q => q[0] === 'poisoned')![1]); assert.equal(c.turn, names.find(q => q[0] === 'asleep')![1] ? 3 : 0)
  }
  const h = match(t, ['Mixed'], ['Plain'], { a: ['Fire Energy', 'Water Energy', 'Lightning Energy'] }); assert.ok(h.attack(h.a, 'Mixed')); assert.equal(h.harm('Plain'), 50); assert.equal(h.card('Plain', 1)!.turn, 2)
  const b = match(t, ['BasicTypes'], ['Plain'], { a: ['Fire Energy', 'Lightning Energy'] }); b.game.coin = () => false; assert.ok(b.attack(b.a, 'Basic Types')); assert.equal(b.harm('Plain'), 50); assert.equal(b.card('Plain', 1)!.turn, 3); assert.equal(b.card('Plain', 1)!.counters.blue, 1)
  const m = match(t, ['MoreEnergy'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'], b: ['Fire Energy'] }); m.game.coin = () => false; assert.ok(m.attack(m.a, 'More Energy')); assert.equal(m.harm('Plain'), 80); assert.equal(m.card('Plain', 1)!.counters.red, 1); assert.equal(m.card('Plain', 1)!.turn, 2)
})

test('a basic Energy condition is needed for the heal, and works when present', t => {
  const g = match(t, ['EmberCare'], ['Plain'], { a: ['Fire Energy'] }); g.card('EmberCare').counters.white = 5; g.ability(g.a, 0, 'EmberCare'); assert.equal(g.card('EmberCare').counters.white ?? 0, 0)
  const h = match(t, ['EmberCare'], ['Plain'], { a: ['Water Energy'] }); h.card('EmberCare').counters.white = 5; h.ability(h.a, 0, 'EmberCare'); assert.equal(h.card('EmberCare').counters.white, 5)
  const k = match(t, ['EmberCare'], ['Plain'], { a: ['Odd Energy'] }); k.card('EmberCare').counters.white = 5; k.ability(k.a, 0, 'EmberCare'); assert.equal(k.card('EmberCare').counters.white, 5)
})

test('damage done while Confused gets more, including the damage to itself', t => {
  const g = match(t, ['Rager'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); assert.ok(g.attack(g.a, 'Smack')); assert.equal(g.harm('Plain'), 40)
  const h = match(t, ['Rager'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); h.card('Rager').turn = 2; h.coins(true); assert.ok(h.attack(h.a, 'Smack')); assert.equal(h.harm('Plain'), 70)
  const k = match(t, ['Rager'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); k.card('Rager').turn = 2; k.coins(false); assert.ok(k.attack(k.a, 'Smack')); assert.equal(k.harm('Plain'), 0); assert.equal(k.harm('Rager', 0), 60)
})

test('a condition is kept away from Active Pokemon with the named Energy', t => {
  const g = match(t, ['Verdant'], ['Sleep'], { a: ['Grass Energy'], b: ['Fire Energy'] }); g.pass(g.a); assert.ok(g.attack(g.b, 'Hush')); assert.equal(g.card('Verdant').turn, 0)
  const h = match(t, ['Verdant'], ['Sleep'], { a: ['Water Energy'], b: ['Fire Energy'] }); h.pass(h.a); h.coins(false); assert.ok(h.attack(h.b, 'Hush')); assert.equal(h.card('Verdant').turn, 3)
  const i = match(t, ['Chill'], ['Paralyze'], { a: ['Water Energy'], b: ['Fire Energy'] }); i.pass(i.a); assert.ok(i.attack(i.b, 'Shake')); assert.equal(i.card('Chill').turn, 0)
  const j = match(t, ['Chill'], ['Paralyze'], { a: ['Grass Energy'], b: ['Fire Energy'] }); j.pass(j.a); assert.ok(j.attack(j.b, 'Shake')); assert.equal(j.card('Chill').turn, 1)
  const ch = readPokemon({ name: 'Zed', text: 'Ability: Cold Ward. Each of your Pokemon that has any [W] Energy attached to it can\'t be Paralyzed. (If any of those Pokemon are Paralyzed, remove that Special Condition.) | [C] Tap: 10 damage.', hp: '100' })[0]; assert.equal(ch.kind, 'ability'); if (ch.kind === 'ability') assert.deepEqual(ch.always, { rule: 'no conditions', on: { side: 'you', powered: 'W' }, which: ['paralyzed'], cure: true })
})

test('a Tool can keep Confused away only with enough Retreat Cost', t => {
  const g = match(t, ['Heavy'], ['Daze'], { a: ['Brace'], b: ['Fire Energy'] }); g.pass(g.a); assert.ok(g.attack(g.b, 'Lull')); assert.equal(g.card('Heavy').turn, 0)
  const h = match(t, ['Light'], ['Daze'], { a: ['Brace'], b: ['Fire Energy'] }); h.pass(h.a); assert.ok(h.attack(h.b, 'Lull')); assert.equal(h.card('Light').turn, 2)
})

test('retreating brings the condition to the new Active Pokemon', t => {
  const g = match(t, ['Spiker'], ['Plain', 'Next'], { b: ['Fire Energy'] }); g.pass(g.a); g.b.do({ do: 'retreat' }); g.answerAll(g.b)
  assert.equal(g.slot('Next', 1), 'active'); assert.equal(g.card('Next', 1)!.counters.blue, 1)
})

test('between turns, Poison and Burn do more with these effects', t => {
  const g = match(t, ['Sludge'], ['Plain'], { b: ['Grass Energy'] }); g.pass(g.a); assert.equal(g.card('Plain', 1)!.counters.blue, 1)
  const h = match(t, ['Sludge'], ['Plain'], { b: ['Water Energy'] }); h.pass(h.a); assert.equal(h.card('Plain', 1)!.counters.blue, undefined)
  const keep = match(t, ['Sludge'], ['Plain'], { b: ['Water Energy'] }); keep.card('Plain', 1)!.counters.blue = 1; keep.card('Plain', 1)!.worse = { blue: 20 }; keep.pass(keep.a); assert.equal(keep.card('Plain', 1)!.worse!.blue, 20, 'already Poisoned does nothing')
  const m = match(t, ['Miasma'], ['Plain']); m.card('Miasma').counters.blue = 1; m.card('Plain', 1)!.counters.blue = 1; m.pass(m.a); assert.equal(m.harm('Miasma', 0), 20); assert.equal(m.harm('Plain', 1), 20)
  const p = match(t, ['Pyre'], ['Plain']); p.card('Plain', 1)!.counters.red = 1; p.coins(true); p.pass(p.a); assert.equal(p.harm('Plain', 1), 40)
  const plain = match(t, ['Plain'], ['Plain']); plain.card('Plain', 1)!.counters.red = 1; plain.coins(true); plain.pass(plain.a); assert.equal(plain.harm('Plain', 1), 20)
  const f = match(t, ['Plain'], ['Plain'], {}, ['FlameGround']); f.lay('FlameGround'); f.card('Plain', 1)!.counters.red = 1; f.coins(true); f.pass(f.a); assert.equal(f.harm('Plain', 1), 40)
  const both = match(t, ['Weep'], ['Plain']); both.card('Weep').counters.blue = 1; both.card('Plain', 1)!.counters.blue = 1; both.pass(both.a); assert.equal(both.harm('Weep', 0), 20); assert.equal(both.harm('Plain', 1), 20)
  const bench = match(t, ['Plain', 'Weep'], ['Plain']); bench.card('Plain').counters.blue = 1; bench.card('Weep').counters.blue = 1; bench.card('Plain', 1)!.counters.blue = 1; bench.pass(bench.a); assert.equal(bench.harm('Plain', 0), 10); assert.equal(bench.harm('Plain', 1), 10)
  const keepBurn = match(t, ['Plain'], ['Seed'], {}, ['FlameGround']); keepBurn.give(1, ['Sprout']); keepBurn.lay('FlameGround'); keepBurn.card('Seed', 1)!.counters.red = 1; keepBurn.evolve(1, 'Sprout', 'Seed'); assert.equal(keepBurn.card('Sprout', 1)!.counters.red, 1)
  const loseBurn = match(t, ['Plain'], ['Seed']); loseBurn.give(1, ['Sprout']); loseBurn.card('Seed', 1)!.counters.red = 1; loseBurn.evolve(1, 'Sprout', 'Seed'); assert.equal(loseBurn.card('Sprout', 1)!.counters.red, undefined)
})

test('a move that returns an evolution cures the Pokemon and clears attack effects', t => {
  const g = match(t, ['Returner'], ['Seed'], { a: ['Fire Energy'] }); g.give(1, ['Sprout']); g.evolve(1, 'Sprout', 'Seed'); g.card('Sprout', 1)!.turn = 3; g.card('Sprout', 1)!.counters.blue = 1; g.coins(true)
  assert.ok(g.attack(g.a, 'Return')); const q = g.q(); if (q) { assert.ok(q.cards); g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards.find(c => c.ok && !c.on?.includes(g.card('Sprout', 1)?.id))!.id] }) }
  assert.ok(g.card('Seed', 1)); assert.equal(g.card('Seed', 1)!.turn, 0); assert.equal(g.card('Seed', 1)!.counters.blue, undefined)
})
