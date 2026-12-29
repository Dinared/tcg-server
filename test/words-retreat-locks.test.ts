import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[-] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', 'Retreat Cost': '1', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Heavy: mon('[-] Tap: 50 damage.', { 'Retreat Cost': '2' }),
  Soggy: mon('[-] Tap: 50 damage.', { Type: 'Water', Weakness: 'Fire x2' }),
  Guide: mon('Pokemon Power: Pack Aid. As long as Guide is Benched, pay 1 [C] less to retreat your Active Pokemon. | [-] Tap: 10 damage.'),
  Breeze: mon("Poke-Power: Windbreak. Once during your turn (before your attack), if Breeze is on your Bench, you may reduce your Active Pokemon's Retreat Cost to 0. | [-] Tap: 10 damage."),
  Skitter: mon('Ability: Scuttle. During your first turn, this Pokemon has no Retreat Cost. | [-] Tap: 10 damage.', { 'Retreat Cost': '2' }),
  Cups: mon('Poke-Body: Grip. As long as Cups is your Active Pokemon, whenever the Defending Pokemon retreats, discard all Energy cards attached to the Defending Pokemon when it goes to the Bench. | [-] Tap: 10 damage.'),
  Sink: mon("Pokemon Power: Hollow. Whenever your opponent's Active Pokemon retreats, your opponent flips a coin. If tails, this power does 20 damage to that Pokemon. (Don't apply Weakness and Resistance.) This power stops working while Sink is Asleep, Confused, or Paralyzed. | [-] Tap: 10 damage."),
  Watch: mon("Pokemon Power: Follow. As long as Watch is your Active Pokemon, whenever your opponent's Active Pokemon tries to retreat, flip a coin. If heads, put 1 damage counter on that Pokemon. Apply Weakness and Resistance. | [-] Tap: 10 damage."),
  Slime: mon("Ability: Slick Slide. When your opponent's Active Pokemon retreats, your opponent flips a coin. If tails, Energy for its Retreat Cost is not discarded, and they don't switch Pokemon. The effect of Slick Slide doesn't stack. | [-] Tap: 10 damage."),
  Crab: mon("[-] Pincer: 30 damage. Until the end of your opponent's next turn, as long as Crab is your Active Pokemon, the Defending Pokemon can't retreat, and if the effect of an attack, Pokemon Power, or Trainer card would change that player's Active Pokemon, that part of the effect does nothing."),
  Dripper: mon("[-] Nectar: 20+ damage. Flip a coin. If heads, this attack does 20 damage plus 10 more damage and, until the end of your next turn, as long as Dripper is your Active Pokemon, the Defending Pokemon can't retreat, and if the effect of an attack, Pokemon Power, or Trainer card would change that player's Active Pokemon, that part of the effect does nothing. If tails, this attack does 20 damage.", { 'Retreat Cost': '0' }),
  Poisoner: mon("[-] Bind: 30 damage. The Defending Pokemon is now Poisoned. Flip a coin. If heads, the Defending Pokemon can't retreat until the end of your opponent's next turn and if the effect of an attack, Pokemon Power, or Trainer card would change that player's Active Pokemon, that part of the effect does nothing."),
  Wag: mon("[-] Tail: Flip a coin. If heads, the Defending Pokemon can't attack Wag during your opponent's next turn. (Benching either Pokemon ends this effect.)", { 'Retreat Cost': '0' }),
  Stalk: mon("[-] Stalk: 30 damage. During your opponent's next turn, if the Defending Pokemon tries to retreat, do 10 damage to it. (Don't apply Weakness and Resistance.)"),
  Seeker: mon("[-] Seek Blast: This attack does 30 damage to 1 of your opponent's Benched Pokemon. If that Pokemon retreated from the Active Spot during your opponent's last turn, this attack does 120 damage instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Pull: { Stage: 'Trainer - Item', Text: "Switch 1 of your opponent's Benched Pokemon with their Active Pokemon." },
  Dash: { Stage: 'Trainer - Item', Text: 'Switch your Active Pokemon with 1 of your Benched Pokemon.' },
  'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true], more: { bHand?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  if (more.bHand) game.add(1, more.bHand.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
  const q = (v: Viewer = g.a) => g.q(v)
  const pick = (v: Viewer, names: string[] = []) => {
    const question = q(v)!; assert.ok(question.cards, 'there is no choice of cards')
    const ok = question.cards.filter(c => c.ok), named = ok.filter(c => c.front.name && names.includes(c.front.name))
    const least = question.least ?? 0, most = question.most ?? ok.length
    const want = named.length >= least && named.length > 0 ? Math.min(most, named.length) : Math.min(most, Math.max(least, 1))
    const from = named.length >= least && named.length > 0 ? named : ok
    v.do({ do: 'answer', step: question.step, port: 'pick', ids: from.slice(0, want).map(c => c.id) })
  }
  const auto = (v: Viewer, names: string[] = []) => {
    for (let i = 0; i < 30 && q(v); i++) {
      const question = q(v)!
      if (question.cards) pick(v, names)
      else { const c = question.choices!.find(c => c.port === 'yes') ?? question.choices![0]; v.do({ do: 'answer', step: question.step, port: c.port, value: c.value }) }
    }
  }
  const away = (v: Viewer, names: string[] = []) => { v.do({ do: 'retreat' }); auto(v, names) }
  const uses = (v: Viewer, name: string) => {
    v.do({ do: 'attack' }); const question = q(v), c = question?.choices?.find(c => c.port === 'attack' && c.label.startsWith(name))
    if (!c) return false
    v.do({ do: 'answer', step: question!.step, port: c.port, value: c.value }); return true
  }
  const play = (v: Viewer, name: string) => { g.put(v, name, 1.32, -0.72, true) }
  return { ...g, q, pick, auto, away, uses, play, flips: () => flips, pile: (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), attached: (name: string, seat = 0) => { const c = g.card(name, seat); return g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name) }, end: (v: Viewer) => v.do({ do: 'turnto', by: 1 }) }
}

test('a Benched card, a power, or the first turn changes what retreating costs', t => {
  const g = match(t, ['Heavy', 'Guide'], ['Plain'], { a: ['Fire Energy'] }); g.a.do({ do: 'retreat' }); assert.match(g.q()!.hint ?? '', /costs 1 Energy/); g.auto(g.a); assert.equal(g.slot('Heavy'), 'bench'); assert.equal(g.slot('Guide'), 'active'); assert.deepEqual(g.pile(g.room.game.rules.discard!), ['Fire Energy'])
  const stacked = match(t, ['Heavy', 'Guide', 'Guide'], ['Plain']); stacked.a.do({ do: 'retreat' }); assert.match(stacked.q()!.hint ?? '', /costs nothing/); stacked.auto(stacked.a); assert.equal(stacked.slot('Heavy'), 'bench')
  const other = match(t, ['Heavy', 'Plain'], ['Plain', 'Guide'], { a: ['Fire Energy'] }); other.away(other.a); assert.match(other.said()!, /^It takes 2 Energy to retreat Heavy/)
  const free = match(t, ['Heavy', 'Breeze'], ['Plain'], { a: ['Fire Energy'] }); free.a.do({ do: 'ability', id: free.card('Breeze', 0).id }); free.auto(free.a); free.a.do({ do: 'retreat' }); assert.match(free.q()!.hint ?? '', /costs nothing/); free.auto(free.a); assert.equal(free.slot('Heavy'), 'bench'); assert.deepEqual(free.attached('Heavy'), ['Fire Energy'])
  const activePower = match(t, ['Breeze', 'Plain'], ['Plain'], { a: ['Fire Energy'] }); activePower.a.do({ do: 'ability', id: activePower.card('Breeze').id }); assert.match(activePower.said()!, /can't be used now/); activePower.a.do({ do: 'retreat' }); assert.match(activePower.q()!.hint ?? '', /costs 1 Energy/)
  const early = match(t, ['Skitter', 'Plain'], ['Plain']); early.data.turn.n = 1; early.a.do({ do: 'retreat' }); assert.match(early.q()!.hint ?? '', /costs nothing/); early.auto(early.a); assert.equal(early.slot('Skitter'), 'bench')
  const later = match(t, ['Skitter', 'Plain'], ['Plain'], { a: ['Fire Energy'] }); later.away(later.a); assert.match(later.said()!, /^It takes 2 Energy to retreat Skitter/)
})

test('an attack keeps the Defending Pokemon from attacking, until either leaves', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Wag'], ['Plain', 'Next'], {}, [], [heads]); assert.ok(g.uses(g.a, 'Tail')); assert.equal(g.uses(g.b, 'Tap'), !heads); if (!heads) assert.equal(g.harm('Wag', 0), 50)
  }
  const stays = match(t, ['Wag', 'Next'], ['Plain', 'Zed'], {}, [], [true], { bHand: ['Dash'] }); assert.ok(stays.uses(stays.a, 'Tail')); stays.play(stays.b, 'Dash'); stays.auto(stays.b, ['Zed']); assert.equal(stays.slot('Zed', 1), 'active'); assert.ok(stays.uses(stays.b, 'Tap'))
  const leaves = match(t, ['Wag', 'Next'], ['Plain'], {}, [], [true]); assert.ok(leaves.uses(leaves.a, 'Tail')); assert.equal(leaves.uses(leaves.b, 'Tap'), false); leaves.end(leaves.b); leaves.away(leaves.a); assert.equal(leaves.slot('Wag'), 'bench'); leaves.end(leaves.a); assert.ok(leaves.uses(leaves.b, 'Tap'))
})

test('the Defending Pokemon cannot retreat or be switched, and only for so long', t => {
  const g = match(t, ['Crab'], ['Plain', 'Next'], { b: ['Fire Energy'] }, [], [], { bHand: ['Dash'] }); g.uses(g.a, 'Pincer'); g.away(g.b); assert.equal(g.slot('Plain', 1), 'active'); assert.equal(g.harm('Plain', 1), 30); g.play(g.b, 'Dash'); assert.equal(g.slot('Plain', 1), 'active'); assert.ok(g.lines(g.b).some(l => /not affected/.test(l)))
  g.end(g.b); g.end(g.a); g.away(g.b); assert.equal(g.slot('Next', 1), 'active')
  const noBond = match(t, ['Poisoner'], ['Plain', 'Next'], { b: ['Fire Energy'] }, [], [false]); noBond.uses(noBond.a, 'Bind'); assert.equal(noBond.card('Plain', 1).counters.blue, 1); noBond.away(noBond.b); assert.equal(noBond.slot('Next', 1), 'active')
  const bound = match(t, ['Poisoner'], ['Plain', 'Next'], { b: ['Fire Energy'] }, [], [true]); bound.uses(bound.a, 'Bind'); bound.away(bound.b); assert.equal(bound.slot('Plain', 1), 'active'); assert.equal(bound.card('Plain', 1).counters.blue, 1)
  const bonded = match(t, ['Dripper', 'Next'], ['Plain', 'Next', 'Zed'], { b: ['Fire Energy'] }, ['Pull', 'Pull'], [true]); bonded.uses(bonded.a, 'Nectar'); assert.equal(bonded.harm('Plain', 1), 30); bonded.away(bonded.b); assert.equal(bonded.slot('Plain', 1), 'active'); bonded.end(bonded.b); bonded.play(bonded.a, 'Pull'); bonded.auto(bonded.a, ['Zed']); assert.equal(bonded.slot('Plain', 1), 'active'); bonded.away(bonded.a); assert.equal(bonded.slot('Dripper'), 'bench'); bonded.play(bonded.a, 'Pull'); bonded.auto(bonded.a, ['Zed']); assert.equal(bonded.slot('Plain', 1), 'bench')
  const tails = match(t, ['Dripper', 'Next'], ['Plain', 'Next'], { b: ['Fire Energy'] }, [], [false]); tails.uses(tails.a, 'Nectar'); assert.equal(tails.harm('Plain', 1), 20); tails.away(tails.b); assert.equal(tails.slot('Next', 1), 'active')
})

test('a retreat sets off powers and effects, and a failed try does too', t => {
  for (const heads of [true, false]) {
    const g = match(t, ['Sink'], ['Plain', 'Zed'], { b: ['Fire Energy'] }, [], [heads]); g.end(g.a); g.away(g.b); assert.equal(g.slot('Plain', 1), 'bench'); assert.equal(g.harm('Plain', 1), heads ? 0 : 20); assert.equal(g.flips(), 1)
  }
  const off = match(t, ['Sink'], ['Plain', 'Zed'], { b: ['Fire Energy'] }, [], [false]); off.end(off.a); off.card('Sink').turn = 1; off.away(off.b); assert.equal(off.harm('Plain', 1), 0); assert.equal(off.flips(), 0)
  const bench = match(t, ['Plain', 'Sink'], ['Plain', 'Zed'], { b: ['Fire Energy'] }, [], [false]); bench.end(bench.a); bench.away(bench.b); assert.equal(bench.harm('Plain', 1), 20)
  const switched = match(t, ['Sink'], ['Plain', 'Zed'], { b: ['Fire Energy'] }, [], [false], { bHand: ['Dash'] }); switched.end(switched.a); switched.play(switched.b, 'Dash'); switched.auto(switched.b, ['Zed']); assert.equal(switched.slot('Zed', 1), 'active'); assert.equal(switched.harm('Plain', 1), 0); assert.equal(switched.flips(), 0)
  for (const heads of [true, false]) {
    const g = match(t, ['Watch'], ['Soggy', 'Zed'], { b: ['Fire Energy'] }, [], [heads]); g.end(g.a); g.away(g.b); assert.equal(g.harm('Soggy', 1), heads ? 10 : 0)
  }
  const benched = match(t, ['Plain', 'Watch'], ['Plain', 'Zed'], { b: ['Fire Energy'] }, [], [true]); benched.end(benched.a); benched.away(benched.b); assert.equal(benched.harm('Plain', 1), 0)
  const cards = match(t, ['Cups'], ['Heavy', 'Zed'], { b: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, [], [true]); cards.end(cards.a); cards.away(cards.b); assert.equal(cards.slot('Zed', 1), 'active'); assert.deepEqual(cards.attached('Heavy', 1), []); assert.equal(cards.pile(cards.room.game.rules.discard!, 1).length, 3)
  const noCups = match(t, ['Plain', 'Cups'], ['Heavy', 'Zed'], { b: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, [], [true]); noCups.end(noCups.a); noCups.away(noCups.b); assert.deepEqual(noCups.attached('Heavy', 1), ['Fire Energy']); assert.equal(noCups.pile(noCups.room.game.rules.discard!, 1).length, 2)
  const swap = match(t, ['Cups'], ['Heavy', 'Zed'], { b: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, [], [true], { bHand: ['Dash'] }); swap.end(swap.a); swap.play(swap.b, 'Dash'); swap.auto(swap.b, ['Zed']); assert.equal(swap.slot('Zed', 1), 'active'); assert.equal(swap.attached('Heavy', 1).length, 3); assert.equal(swap.pile(swap.room.game.rules.discard!, 1).filter(n => n === 'Fire Energy').length, 0)
  for (const heads of [true, false]) {
    const g = match(t, ['Slime'], ['Heavy', 'Zed'], { b: ['Fire Energy', 'Fire Energy'] }, [], [heads]); g.end(g.a); g.away(g.b)
    if (heads) { assert.equal(g.slot('Zed', 1), 'active'); assert.deepEqual(g.attached('Heavy', 1), []); assert.equal(g.pile(g.room.game.rules.discard!, 1).length, 2) }
    else { assert.equal(g.slot('Heavy', 1), 'active'); assert.equal(g.attached('Heavy', 1).length, 2); assert.equal(g.pile(g.room.game.rules.discard!, 1).length, 0); g.b.do({ do: 'retreat' }); assert.match(g.notices(g.b).at(-1)!, /retreated this turn already/) }
  }
  const stack = match(t, ['Plain', 'Slime', 'Slime'], ['Heavy', 'Zed'], { b: ['Fire Energy', 'Fire Energy'] }, [], [true, true]); stack.end(stack.a); stack.away(stack.b); assert.equal(stack.flips(), 1)
  const tried = match(t, ['Stalk', 'Slime'], ['Heavy', 'Zed'], { b: ['Fire Energy', 'Fire Energy'] }, [], [false]); tried.uses(tried.a, 'Stalk'); assert.equal(tried.harm('Heavy', 1), 30); tried.away(tried.b); assert.equal(tried.slot('Heavy', 1), 'active'); assert.equal(tried.harm('Heavy', 1), 40); assert.equal(tried.attached('Heavy', 1).length, 2)
  const done = match(t, ['Stalk'], ['Plain', 'Zed'], { b: ['Fire Energy'] }, [], [true]); done.uses(done.a, 'Stalk'); assert.equal(done.harm('Plain', 1), 30); done.away(done.b); assert.equal(done.slot('Plain', 1), 'bench'); assert.equal(done.harm('Plain', 1), 40); assert.deepEqual(done.attached('Plain', 1), [])
})

test('an attack does more to a Pokemon that retreated in the last turn', t => {
  const g = match(t, ['Seeker'], ['Plain', 'Next', 'Zed'], { b: ['Fire Energy'] }); g.end(g.a); g.away(g.b, ['Next']); assert.equal(g.slot('Next', 1), 'active'); g.end(g.b); assert.ok(g.uses(g.a, 'Seek Blast')); g.auto(g.a, ['Plain']); assert.equal(g.harm('Plain', 1), 120)
  g.end(g.b); assert.ok(g.uses(g.a, 'Seek Blast')); g.auto(g.a, ['Plain']); assert.equal(g.harm('Plain', 1), 150)
  const other = match(t, ['Seeker'], ['Plain', 'Next', 'Zed'], { b: ['Fire Energy'] }); other.end(other.a); other.away(other.b, ['Next']); other.end(other.b); assert.ok(other.uses(other.a, 'Seek Blast')); other.auto(other.a, ['Zed']); assert.equal(other.harm('Zed', 1), 30)
  const moved = match(t, ['Seeker'], ['Plain', 'Next', 'Zed'], {}, ['Pull']); moved.play(moved.a, 'Pull'); moved.auto(moved.a, ['Next']); assert.equal(moved.slot('Next', 1), 'active'); moved.end(moved.a); moved.end(moved.b); assert.ok(moved.uses(moved.a, 'Seek Blast')); moved.auto(moved.a, ['Plain']); assert.equal(moved.harm('Plain', 1), 30)
})
