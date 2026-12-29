import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon('[C] Tap: 30 damage.', { Weakness: 'Water x2' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Oldguard: mon("Poke-Power: Backfire. Whenever your opponent's attack damages Oldguard (even if Oldguard is Knocked Out), this power does 10 damage to the attacking Pokemon. (Don't apply Weakness and Resistance.) | [C] Tap: 50 damage.", { Type: 'Water' }),
  Bolt: mon("Poke-Power: Flash. Whenever your opponent's attack damages Bolt, unless that attack Knocks Out Bolt, flip a coin. If heads, put 1 damage counter on the attacking Pokemon. | [C] Tap: 50 damage."),
  Slip: mon("Poke-Power: Shuffle. Whenever your opponent's attack damages Slip, unless that attack Knocks Out Slip, flip a coin. If heads, shuffle Slip and all cards attached to it into your deck. | [C] Tap: 50 damage."),
  Grab: mon("Ability: Pick. If Grab is in the Active Spot and is damaged by an opponent's attack (even if it is Knocked Out), choose a random card from your opponent's hand. Your opponent reveals that card and puts it on the bottom of their deck. | [C] Tap: 50 damage."),
  Quiet: mon("Ability: Hush. Whenever your opponent's attack damages Quiet (even if it is Knocked Out), put 1 damage counter on the attacking Pokemon. This power can't be used if Quiet is Asleep, Confused, or Paralyzed when your opponent attacks. | [C] Tap: 50 damage."),
  Brace: mon("Ability: Brace. If Brace is your Active Pokemon and gets damaged (even if it's Knocked Out), flip a coin. If heads, put 2 damage counters on the attacking Pokemon. | [C] Tap: 50 damage."),
  Dozy: mon("Ability: Lull. During your opponent's turn, if Dozy is your Active Pokemon and is damaged by your opponent's attack (even if it's Knocked Out), flip a coin. If heads, the attacking Pokemon is now Asleep. This power stops working if Dozy is already Asleep, Confused, or Paralyzed when your opponent attacks. | [C] Tap: 50 damage."),
  Haze: mon("Poke-Body: Fog. If an attack does damage to Haze while it's your Active Pokemon (even if it's Knocked Out), flip a coin. If heads, your opponent's Active Pokemon is now Confused. This power works even while Haze is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage."),
  Restless: mon("Poke-Power: Sleep. If your opponent's attack does damage to Restless and Restless is already Asleep (even if it's Knocked Out), this power does 20 damage to the attacking Pokemon. | [C] Tap: 50 damage.", { Type: 'Water' }),
  Watch: mon("Poke-Body: Eyes. If your Active Pokemon is damaged by an opponent's attack (even if that Pokemon is Knocked Out), put 2 damage counters on the Attacking Pokemon. | [C] Tap: 50 damage."),
  Guard: mon("Poke-Body: Guard. If your Active Pokemon is damaged by an opponent's attack (even if that Pokemon is Knocked Out), put 2 damage counters on the Attacking Pokemon. You can't put more than 2 damage counters in this way. | [C] Tap: 50 damage."),
  Hook: tool("During your opponent's turn, if the Pokemon this card is attached to is your Active Pokemon and an opponent's attack damages it (even if it is Knocked Out), flip a coin. If heads, put 2 damage counters on the Defending Pokemon. Then, discard this card."),
  Riposte: mon("[C] Riposte: If an attack does damage to Riposte during your opponent's next turn (even if Riposte is Knocked Out), flip a coin. If heads, Riposte attacks the Defending Pokemon for an equal amount of damage. | [C] Tap: 50 damage.", { Type: 'Water' }),
  Cross: mon("[C] Cross: If an attack damages Cross during your opponent's next turn (even if Cross is Knocked Out), Cross attacks your opponent's Active Pokemon for double that amount of damage. | [C] Tap: 50 damage.", { Type: 'Water' }),
  Echo: mon("Ability: Echo. Whenever your opponent's attack damages Echo (even if Echo is Knocked Out), put 2 damage counters on the attacking Pokemon. | [C] Tap: 30 damage."),
  Mist: mon("[C] Veil: During your opponent's next turn, whenever your opponent's attack damages Mist (even if Mist is Knocked Out), your opponent's Active Pokemon is now Confused and Mist does 20 damage to each of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)", { HP: '40' }),
  Spray: mon("[C] Spray: This attack does 20 damage to each of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coin = true) => {
  const g = duel(t, CARDS, anns, bobs, on); g.room.game.coin = () => coin
  const pass = (v: Viewer) => v.do({ do: 'turnto', by: 1 })
  const uses = (v: Viewer, name: string) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v), c = q?.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); if (!c) return false; v.do({ do: 'answer', step: q!.step, port: 'attack', value: c.value }); return true }
  const rest = () => { for (let i = 0; i < 20 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b, q = g.q(v)!; const out = q.choices.find(c => c.port === 'out'); if (out) v.do({ do: 'answer', step: q.step, port: out.port }); else if (q.cards) v.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) }); else { const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) } } }
  return { ...g, pass, uses, rest }
}

test('an old wording with "attack damages" triggers on lethal damage and can be read from the Bench', t => {
  const g = match(t, ['Oldguard'], ['Weak']); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Oldguard', 0), 30); assert.equal(g.harm('Weak', 1), 10, 'the attacker is weak to Water, but the damage ignores Weakness')
  const h = match(t, ['Plain', 'Oldguard'], ['Spray']); h.pass(h.a); assert.ok(h.uses(h.b, 'Spray')); assert.equal(h.harm('Oldguard', 0), 20); assert.equal(h.harm('Spray', 1), 10, 'it is on the Bench, and the damage is not doubled')
  const k = match(t, ['Oldguard'], ['Weak']); k.pass(k.a); k.card('Oldguard').counters.white = 17; assert.ok(k.uses(k.b, 'Tap')); assert.equal(k.harm('Weak', 1), 10, 'it still hits back when that Knocks it Out'); k.rest(); assert.ok(!k.card('Oldguard'))
})

test('changing wording for the same damage trigger, with active and special conditions', t => {
  const g = match(t, ['Haze'], ['Weak']); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.card('Weak', 1).turn, 2)
  const h = match(t, ['Dozy'], ['Weak']); h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); const log = h.lines(h.b).join(); assert.match(log, /Weak is now Asleep/); assert.match(log, /Weak is no longer Asleep/)
  const i = match(t, ['Plain', 'Dozy'], ['Weak']); i.pass(i.a); assert.ok(i.uses(i.b, 'Tap')); assert.doesNotMatch(i.lines(i.b).join(), /Asleep/, 'only while Dozy is Active')
  const sleep = match(t, ['Restless'], ['Weak']); sleep.pass(sleep.a); sleep.card('Restless').turn = 3; assert.ok(sleep.uses(sleep.b, 'Tap')); assert.equal(sleep.harm('Weak', 1), 40, '20 damage is doubled by Weakness')
  const awake = match(t, ['Restless'], ['Weak']); awake.pass(awake.a); assert.ok(awake.uses(awake.b, 'Tap')); assert.equal(awake.harm('Weak', 1), 0)
})

test('an ability of another Pokemon watches the Active one when it is damaged', t => {
  const g = match(t, ['Plain', 'Watch'], ['Weak']); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Weak', 1), 20)
  const h = match(t, ['Plain'], ['Weak']); h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 0)
})

test('a Tool reacts while Active, then discards itself', t => {
  const g = match(t, ['Plain'], ['Weak'], { a: ['Hook'] }); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Weak', 1), 20); assert.ok(!g.card('Hook'))
  const h = match(t, ['Plain'], ['Weak'], { a: ['Hook'] }, false); h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 0); assert.ok(h.card('Hook'))
})

test('an attack can set a reaction for the next turn that works when its Pokemon is Knocked Out', t => {
  const g = match(t, ['Riposte'], ['Weak']); assert.ok(g.uses(g.a, 'Riposte')); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Weak', 1), 60, 'the reaction damage is doubled by Weakness')
  const h = match(t, ['Riposte'], ['Weak']); h.card('Riposte').counters.white = 18; assert.ok(h.uses(h.a, 'Riposte')); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 60); h.rest()
})

test('an attack that answers with damage does not count as an attack itself', t => {
  const g = match(t, ['Riposte'], ['Echo']); assert.ok(g.uses(g.a, 'Riposte')); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Riposte', 0), 30); assert.equal(g.harm('Echo', 1), 30, 'Echo does not hit back at the reaction')
})

test('a reaction can be double the damage, and it ends after that turn', t => {
  const g = match(t, ['Cross'], ['Plain']); assert.ok(g.uses(g.a, 'Cross')); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Plain', 1), 100)
  const h = match(t, ['Riposte'], ['Weak']); assert.ok(h.uses(h.a, 'Riposte')); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 60); h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 60, 'the reaction has ended')
})

test('a trigger can wait for the attack to leave it alive, and active ones need to be Active', t => {
  const g = match(t, ['Bolt'], ['Weak']); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Weak', 1), 10)
  const h = match(t, ['Bolt'], ['Weak']); h.pass(h.a); h.card('Bolt').counters.white = 18; assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 0)
  const i = match(t, ['Brace'], ['Weak']); i.pass(i.a); assert.ok(i.uses(i.b, 'Tap')); assert.equal(i.harm('Weak', 1), 20)
  const j = match(t, ['Plain', 'Brace'], ['Spray']); j.pass(j.a); assert.ok(j.uses(j.b, 'Spray')); assert.equal(j.harm('Brace', 0), 20); assert.equal(j.harm('Spray', 1), 0)
  const k = match(t, ['Plain', 'Dozy'], ['Spray']); k.pass(k.a); assert.ok(k.uses(k.b, 'Spray')); assert.equal(k.harm('Dozy', 0), 20); assert.doesNotMatch(k.lines(k.b).join(), /Asleep/)
})

test('a power that stops with a Special Condition does not react then', t => {
  const g = match(t, ['Quiet'], ['Weak']); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Weak', 1), 10)
  const h = match(t, ['Quiet'], ['Weak']); h.pass(h.a); h.card('Quiet').turn = 3; assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Weak', 1), 0)
})

test('a lasting reaction can affect both the attacker and its Bench, even when it is Knocked Out', t => {
  const g = match(t, ['Mist'], ['Weak', 'Next']); assert.ok(g.uses(g.a, 'Veil')); g.card('Mist').counters.white = 2; assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Next', 1), 20); assert.equal(g.card('Weak', 1).turn, 2); g.rest(); assert.ok(!g.card('Mist'))
})

test('a reaction can shuffle itself and its cards into the deck', t => {
  const g = match(t, ['Slip', 'Next'], ['Weak'], { a: ['Fire Energy'] }); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.ok(!g.card('Slip')); assert.equal(g.slot('Next'), 'active')
  const deck = g.data.seats[0].piles[g.room.game.rules.deck!].concat(g.data.seats[0].piles[HAND]).map(c => g.data.prints[c.print].name); assert.ok(deck.includes('Slip') && deck.includes('Fire Energy'))
  const h = match(t, ['Slip', 'Next'], ['Weak'], { a: ['Fire Energy'] }, false); h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); assert.ok(h.card('Slip')); assert.equal(h.card('Fire Energy').on, h.card('Slip').id)
})

test('a reaction can put a random card of the other hand on the bottom of their deck', t => {
  const g = match(t, ['Grab'], ['Weak']); g.room.game.add(1, [{ plugin: 'pokemon', name: 'Water Energy', set: '', faces: ['x'], fields: CARDS['Water Energy'] }], HAND, 'x'); const n = g.data.seats[1].piles[HAND].length; g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.data.seats[1].piles[HAND].length, n - 1); const deck = g.data.seats[1].piles[g.room.game.rules.deck!].map(c => g.data.prints[c.print].name); assert.ok(deck.includes('Water Energy')); assert.match(g.lines(g.a).join(), /Water Energy/)
})

test('a reaction with a limit in its text does not add up with a second copy, and one without does', t => {
  for (const [name, copies, harm] of [['Guard', 1, 20], ['Guard', 2, 20], ['Watch', 2, 40]] as const) {
    const g = match(t, ['Plain'], ['Next', ...Array<string>(copies).fill(name)], { a: ['Fire Energy'] }); g.hit()
    assert.equal(g.harm('Plain', 0), harm, `${copies} x ${name}`)
  }
})
