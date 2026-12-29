import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const trainer = (Text: string, stage = 'Trainer - Item') => ({ Stage: stage, Text })
const energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Other: mon(), B1: mon(), B2: mon(), B3: mon(), Tiny: mon(undefined, { HP: '20' }), Strong: mon(undefined, { HP: '300' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Fairy Energy': { Stage: 'Energy' },
  'Dark Pal': mon('[D][D] Hit: 20 damage.', { Type: 'Darkness' }), "Rocket's Pal": mon('[D][D] Hit: 20 damage.', { Type: 'Darkness' }),
  Again: mon('[C] Back: 20 damage. Take another turn after this one. (Skip Pokemon Checkup.)'),
  'Dark Rush': mon('[C] Rush: 20 damage. Take another turn after this one. (Skip Pokemon Checkup.)', { Type: 'Darkness' }),
  Between: mon('[C] On: 20 damage. Take another turn after this one. (Skip the between-turns step.)'),
  Loper: mon("[C] Loop: Put 2 damage counters on 1 of your opponent's Pokemon. If your opponent's Pokemon is Knocked Out by this attack, take another turn after this one. (Skip Pokemon Checkup.) If 1 of your Pokemon used Loop during your last turn, this attack can't be used."),
  Puff: mon("[Y][Y] Puff: Take another turn after this one. (Skip the between-turns step.) If this Pokemon has at least 2 extra [Y] Energy attached to it (in addition to this attack's cost), your opponent shuffles all of their Benched Pokemon and all cards attached to them into their deck."),
  Haste: mon("Poke-Power: Jump. Once during your turn (before your attack), you may have your opponent flip 2 coins. If both of them are heads, your turn ends. If both of them are tails, after your opponent draws a card at the beginning of their next turn, their turn ends. This power can't be used if Haste is affected by a Special Condition. | [C] Tap: 10 damage."),
  'Alfa ex': mon("Poke-Power: Boost. Once during your turn (before your attack), you may attach a basic Energy card from your hand to your Alfa, Alfa ex, Beta, or Beta ex. If you do, your turn ends. This power can't be used if Alfa ex is affected by a Special Condition. | [C] Tap: 10 damage.", { Stage: 'Basic (ex)' }),
  Beta: mon(), 'Beta ex': mon(undefined, { Stage: 'Basic (ex)' }),
  Sneak: trainer("Flip 2 coins. If both of them are heads, choose 1 of your opponent's Benched Pokemon and return it and all cards attached to it to their hand. If 1 or both of them are tails, your turn ends immediately (you can't attack this turn)."),
  Snack: trainer('Choose up to 3 of your Benched Pokemon. For each of those Pokemon, search your deck for a different type of basic Energy card and attach it to that Pokemon. Then, shuffle your deck. Your turn ends.', 'Trainer - Supporter'),
  'Bond Energy': energy("Bond Energy can be attached only to a Pokemon that has Dark or Rocket's in its name. While in play, Bond Energy provides 2 [D] Energy. (Doesn't count as a basic Energy card.) If the Pokemon Bond Energy is attached to attacks, the attack does 10 more damage to the Active Pokemon (before applying Weakness and Resistance). When your turn ends, discard Bond Energy."),
  Fear: mon("[C] Fear: 10 damage. During your opponent's next turn, the Defending Pokemon can't attack. | [C] Tap: 10 damage."),
  Rest: mon("[C] Rest: 10 damage. This Pokemon can't attack during your next turn."), Rested: mon(undefined, { Stage: 'Stage 1 - Rest' }), Grown: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Avenger: mon('[C] Back: 20 damage. Take another turn after this one. (Skip Pokemon Checkup.) | [C] Even: 10+ damage. If this Pokemon was damaged by an attack during your opponent\'s last turn, this attack does 50 more damage.'),
  Shelter: trainer("During your opponent's next turn, all of your Pokemon take 30 less damage from attacks from your opponent's Pokemon (after applying Weakness and Resistance).", 'Trainer - Supporter'),
  Shardling: mon(undefined, { Stage: 'Stage 1 - Odd Shard' }),
  Lab: trainer("Once during each player's turn, that player may search their deck for up to 2 Pokemon that evolve from Odd Shard, put those Pokemon onto their Bench, and shuffle their deck. If a player searches their deck in this way, their turn ends.", 'Trainer - Stadium'),
}
const match = (t: TestContext, anns: string[], bobs: string[], more: { hand?: string[]; a?: string[]; b?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: more.a, b: more.b }, more.hand), { game } = g.room, { rules } = game
  let coins: boolean[] = []
  game.coin = () => coins.length ? coins.shift()! : true
  const add = (seat: number, names: string[], zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const count = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].length
  const q = (v = g.a) => g.last(v)?.question
  const pick = (v: Viewer, names: string[] = []) => {
    const qq = q(v); assert.ok(qq, 'there is a question')
    const ids: string[] = [], cards = qq.cards as { id: string; ok: boolean; front: { name: string } }[]
    for (const n of names) { const found = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(found, `${n} can be chosen`); ids.push(found.id) }
    v.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const stadium = (n: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === n)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  const tied = (n: string, seat = 0) => { const c = g.data.table.find(c => g.data.prints[c.print].name === n && c.holder === seat)!; return g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name) }
  const use = (n: string) => { const c = g.card(n); g.a.do({ do: 'ability', id: c.id }); if (q()?.choices[0]?.port === 'power') g.answer(g.a) }
  return { ...g, add, pile, count, q, pick, play, stadium, tied, use, coins: (l: boolean[]) => { coins = l } }
}

test('another turn is taken at once, without the between-turns step, and then the other player has theirs', t => {
  for (const card of ['Again', 'Between']) {
    const g = match(t, [card], ['Plain'], { a: ['Fire Energy'] }); g.card(card).counters.blue = 1; g.card('Plain', 1).counters.blue = 1
    const n = g.data.turn.n
    g.hit(); assert.equal(g.data.turn.seat, 0, card); assert.equal(g.data.turn.n, n + 1, card)
    assert.equal(g.harm(card, 0), 0, 'Poison did not add between the turns'); assert.equal(g.harm('Plain'), 20, 'only the attack hurt it')
    g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 1, `${card}: the other player comes after the second turn`); assert.equal(g.data.turn.n, n + 2); assert.equal(g.harm(card, 0), 10, 'Poison adds after the second turn'); assert.equal(g.harm('Plain'), 30)
  }
})
test('the extra turn is a new turn, draws a card, and the same attack cannot be used last turn', t => {
  const g = match(t, ['Loper'], ['Tiny', 'Next'], { a: ['Fire Energy'] }); g.add(0, ['Plain']); const n = g.data.turn.n, hand = g.count(HAND)
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); g.answer(g.a); g.pick(g.a, ['Tiny'])
  assert.ok(g.q(g.b), 'the other player is asked about the Knock Out'); g.answer(g.b)
  assert.equal(g.data.turn.seat, 0); assert.equal(g.data.turn.n, n + 1); assert.equal(g.count(HAND), hand + 1, 'a card was drawn for the extra turn')
  g.a.do({ do: 'attack' }); assert.match(g.said() ?? '', /no attack it can use now/)
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 1, 'then the turn goes on as usual')
})
test('no extra turn comes from counters that do not Knock the Pokemon Out', t => {
  const g = match(t, ['Loper'], ['Strong'], { a: ['Fire Energy'] }); const n = g.data.turn.n
  g.hit(); assert.equal(g.data.turn.seat, 1); assert.equal(g.data.turn.n, n + 1)
})
test('extra Energy beyond the cost puts all Benched Pokemon of the other player back into the deck', t => {
  const g = match(t, ['Puff'], ['Plain', 'Next'], { a: Array(4).fill('Fairy Energy'), b: ['Water Energy'] }); g.data.table.find(c => g.data.prints[c.print].name === 'Water Energy')!.on = g.card('Next', 1).id
  g.hit(); assert.ok(!g.card('Next', 1)); assert.ok(g.pile(g.room.game.rules.deck!, 1).includes('Next')); assert.ok(g.pile(g.room.game.rules.deck!, 1).includes('Water Energy')); assert.equal(g.data.turn.seat, 0)
  const h = match(t, ['Puff'], ['Plain', 'Next'], { a: Array(2).fill('Fairy Energy') }); h.hit(); assert.ok(h.card('Next', 1), 'without the extra Energy it stays')
})
test('a card can give its player an extra turn, and an ability can end the turn or wait for the next draw', t => {
  const g = match(t, ['Haste'], ['Plain']); g.coins([true, true]); g.use('Haste'); assert.equal(g.data.turn.seat, 1)
  const h = match(t, ['Haste'], ['Plain']); h.add(1, ['Fire Energy']); h.coins([false, false]); h.use('Haste'); assert.equal(h.data.turn.seat, 0); const n = h.data.turn.n, drawn = h.count(HAND, 1)
  h.a.do({ do: 'turnto', by: 1 }); assert.equal(h.data.turn.seat, 0, 'the other turn ended after the draw'); assert.equal(h.data.turn.n, n + 2); assert.equal(h.count(HAND, 1), drawn + 1)
  h.a.do({ do: 'turnto', by: 1 }); assert.equal(h.data.turn.seat, 1, 'the next turn of the other player is a normal one'); assert.equal(h.data.turn.n, n + 3)
  const i = match(t, ['Haste'], ['Plain']); i.card('Haste').counters.blue = 1; i.use('Haste'); assert.match(i.said() ?? '', /Special Condition/)
})
test('a card can return a Benched Pokemon of the other player and end the turn on tails', t => {
  const g = match(t, ['Plain'], ['Plain', 'Next'], { hand: ['Sneak'], b: ['Fire Energy'] }); g.coins([true, true]); g.data.table.find(c => g.data.prints[c.print].name === 'Fire Energy')!.on = g.card('Next', 1).id
  g.play('Sneak'); assert.ok(!g.card('Next', 1)); assert.ok(g.pile(HAND, 1).includes('Next')); assert.ok(g.pile(HAND, 1).includes('Fire Energy')); assert.equal(g.data.turn.seat, 0)
  const h = match(t, ['Plain'], ['Plain', 'Next'], { hand: ['Sneak'] }); const n = h.data.turn.n; h.coins([true, false]); h.play('Sneak'); assert.equal(h.data.turn.seat, 1); assert.equal(h.data.turn.n, n + 1); assert.ok(h.card('Next', 1))
})
test('a Supporter attaches different types of basic Energy to the chosen Benched Pokemon and ends the turn', t => {
  const g = match(t, ['Plain', 'B1', 'B2', 'B3'], ['Plain'], { hand: ['Snack'] }); g.add(0, ['Fire Energy', 'Fire Energy', 'Water Energy', 'Grass Energy'])
  g.play('Snack'); const bench = g.q()!.cards!.filter(c => c.ok); assert.equal(bench.length, 3); g.pick(g.a, ['B1', 'B2', 'B3'])
  g.pick(g.a, ['Fire Energy']); assert.equal(g.q()!.cards!.find(c => c.front.name === 'Fire Energy')!.ok, false, 'the same type cannot be chosen again'); g.pick(g.a, ['Water Energy']); g.pick(g.a, ['Grass Energy']); assert.deepEqual(g.tied('B1'), ['Fire Energy']); assert.deepEqual(g.tied('B2'), ['Water Energy']); assert.deepEqual(g.tied('B3'), ['Grass Energy']); assert.equal(g.data.turn.seat, 1)
})
test('an ability of a special Energy can attach a basic Energy, ends the turn, and only to those it names', t => {
  const g = match(t, ['Alfa ex', 'Beta ex', 'Other'], ['Plain'], { hand: ['Fire Energy'] }); g.use('Alfa ex'); g.pick(g.a, ['Beta ex']); assert.deepEqual(g.tied('Beta ex'), ['Fire Energy']); assert.deepEqual(g.tied('Other'), []); assert.equal(g.data.turn.seat, 1)
  const h = match(t, ['Alfa ex', 'Beta'], ['Plain'], { hand: ['Fire Energy'] }); h.use('Alfa ex'); h.pick(h.a, ['Alfa ex']); assert.deepEqual(h.tied('Alfa ex'), ['Fire Energy']); assert.equal(h.data.turn.seat, 1)
  const i = match(t, ['Alfa ex'], ['Plain'], { hand: ['Fire Energy'] }); i.card('Alfa ex').counters.blue = 1; i.use('Alfa ex'); assert.match(i.said() ?? '', /Special Condition/)
})
test('a special Energy attaches only to those it names, provides its Energy, adds damage and leaves at the end of the turn', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Bond Energy'] }); g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Bond Energy')!.id], to: g.card('Plain').id }); assert.match(g.said() ?? '', /Bond Energy can't be attached/); assert.equal(g.tied('Plain').length, 0)
  const h = match(t, ['Dark Pal'], ['Plain'], { hand: ['Bond Energy'] }); h.a.do({ do: 'attach', ids: [h.a.hand().find(c => c.front.name === 'Bond Energy')!.id], to: h.card('Dark Pal').id }); assert.deepEqual(h.tied('Dark Pal'), ['Bond Energy']); h.hit(); assert.equal(h.harm('Plain'), 30); assert.ok(!h.card('Bond Energy')); assert.ok(h.pile(h.room.game.rules.discard!).includes('Bond Energy'))
  const i = match(t, ["Rocket's Pal"], ['Plain'], { hand: ['Bond Energy'] }); i.a.do({ do: 'attach', ids: [i.a.hand().find(c => c.front.name === 'Bond Energy')!.id], to: i.card("Rocket's Pal").id }); assert.deepEqual(i.tied("Rocket's Pal"), ['Bond Energy'])
  const j = match(t, ['Dark Rush'], ['Plain'], { a: ['Fire Energy', 'Bond Energy'] }); j.hit(); assert.equal(j.data.turn.seat, 0, 'the extra turn starts'); assert.ok(!j.card('Bond Energy'), 'it leaves at the end of the turn, though Checkup is skipped')
})
test('a Stadium lets each player search for Pokemon that evolve from a named card and ends that turn', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Lab'] }); g.add(0, ['Shardling', 'Shardling', 'Other']); g.stadium('Lab'); const id = Object.values(g.data.shared).flat()[0].id
  g.a.do({ do: 'ability', id }); g.answer(g.a); assert.equal(g.q()!.cards!.filter(c => c.ok).length, 2); g.pick(g.a, ['Shardling', 'Shardling']); assert.equal(g.data.table.filter(c => c.holder === 0 && g.data.prints[c.print].name === 'Shardling').length, 2); assert.equal(g.data.turn.seat, 1)
})

test("what lasts for the opponent's next turn waits for it when an extra turn comes before", t => {
  for (const extra of [false, true]) {
    const g = match(t, ['Again'], ['Strong'], { hand: ['Shelter'], a: ['Fire Energy'], b: ['Fire Energy'] }); g.play('Shelter'); if (extra) { g.hit(); assert.equal(g.data.turn.seat, 0) }
    g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 1); assert.equal(g.data.standing?.[0].turn, g.data.turn.n, `extra turn: ${extra}`)
  }
})
test("a Pokemon was damaged during the opponent's last turn, also in an extra turn after it", t => {
  const g = match(t, ['Avenger'], ['Strong'], { a: ['Fire Energy'], b: ['Fire Energy'] }); g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'attack' }); g.answer(g.b); assert.equal(g.harm('Avenger', 0), 10); assert.equal(g.data.turn.seat, 0)
  const use = (n: string) => { g.a.do({ do: 'attack' }); const c = g.q()!.choices.find(c => c.label.startsWith(n))!; g.a.do({ do: 'answer', step: g.q()!.step, port: c.port, value: c.value }) }
  use('Back'); assert.equal(g.data.turn.seat, 0, 'the extra turn'); const was = g.harm('Strong'); use('Even'); assert.equal(g.harm('Strong'), was + 60)
})
test('evolving ends what an attack did to a Pokemon', t => {
  for (const grow of [false, true]) {
    const g = match(t, ['Fear'], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); g.a.do({ do: 'attack' }); g.answer(g.a); assert.equal(g.data.turn.seat, 1)
    if (grow) { g.add(1, ['Grown'], HAND); g.b.do({ do: 'evolve', id: g.data.seats[1].piles[HAND].find(c => g.data.prints[c.print].name === 'Grown')!.id, on: g.card('Plain', 1).id }); assert.ok(g.card('Grown', 1)) }
    g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b); assert.equal(g.harm('Fear', 0), grow ? 10 : 0, `evolved: ${grow}`)
  }
  const own = match(t, ['Rest'], ['Strong'], { hand: ['Rested'], a: ['Fire Energy'] }); own.a.do({ do: 'attack' }); own.answer(own.a); own.b.do({ do: 'turnto', by: 1 }); assert.equal(own.data.turn.seat, 0)
  own.a.do({ do: 'evolve', id: own.a.hand().find(c => c.front.name === 'Rested')!.id, on: own.card('Rest').id }); own.a.do({ do: 'attack' }); if (own.q()) own.answer(own.a); assert.equal(own.harm('Strong'), 20)
})
