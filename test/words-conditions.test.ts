import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const body = (text: string, more: Record<string, string> = {}, label = 'Ability') => mon(`${label}: Trait. ${text} | [C] Tap: 10 damage.`, more)
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium card comes into play.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Seed: mon(), Next: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, Ascend: { ...mon(), Stage: 'Level-Up - Seed' },
  'Fire Energy': { Stage: 'Energy' },
  Kiln: body("Your opponent can't remove the Special Condition Burned by evolving or devolving his or her Burned Pokemon. (This also includes putting a Pokemon Level-Up card onto the Burned Pokemon.) Whenever your opponent flips a coin for the Special Condition Burned between turns, treat it as tails.", {}, 'Poke-Body'),
  Snorer: body('If this Pokemon is Asleep, flip 2 coins instead of 1 between turns. If either of them is tails, this Pokemon is still Asleep.'),
  Snoozer: body('If this Pokemon is Asleep, flip 2 coins instead of 1 during Pokemon Checkup. If either of them is tails, this Pokemon is still Asleep.'),
  Sopor: body('As long as this Pokemon is your Active Pokemon, a player flips 2 coins for each of his or her Pokemon that is Asleep between turns. If either coin is tails, that Pokemon is still Asleep.', {}, 'Poke-Body'),
  Drowse: body('As long as any Drowse are in play, a player flips 2 coins for each of his or her Pokemon that is Asleep at the end of each turn. If either of them is tails, that Pokemon is still Asleep. This power stops working if Drowse is Asleep, Confused, or Paralyzed.', {}, 'Pokemon Power'),
  Forest: { Stage: 'Trainer - Stadium', Text: `If a Pokemon is Asleep, its owner flips 2 coins instead of 1 for that Special Condition between turns. If either of them is tails, that Pokemon is still Asleep. | ${STADIUM_RULE}` },
  Smother: body("Whenever your opponent flips a coin for their Burned Pokemon during Pokemon Checkup, it doesn't recover from that Special Condition even if the result is heads."),
  Ashfield: { Stage: 'Trainer - Stadium', Text: `Whenever a player flips a coin for the Special Condition Burned between turns, that Special Condition isn't removed even if the result is heads. | ${STADIUM_RULE}` },
  Decay: body("The Special Condition Poisoned is not removed when your opponent's Pokemon evolve or devolve."),
  Miasma: body("Your opponent's Poisoned Pokemon don't recover from that Special Condition when they evolve or devolve."),
  Glare: body("As long as this Pokemon is your Active Pokemon, your opponent can't remove any Special Conditions by evolving or devolving his or her Pokemon. (This also including putting a Pokemon Level-Up card onto that Pokemon.)", {}, 'Poke-Body'),
  Valley: { Stage: 'Trainer - Stadium', Text: `Confused Pokemon (both yours and your opponent's) don't recover from that Special Condition when they evolve or devolve. | ${STADIUM_RULE}` },
  Wash: { Stage: 'Energy', Text: "If you play this card from your hand, the Pokemon you attach it to is no longer Asleep, Confused, Paralyzed, or Poisoned. Wash provides Colorless energy. (Doesn't count as a basic Energy card.)" },
  Void: { Stage: 'Trainer - Stadium', Text: `Special Conditions are not removed when Pokemon (both yours and your opponent's) evolve or devolve. | ${STADIUM_RULE}` },
  Whisper: mon("[C] Hush: 10 damage. Your opponent's Active Pokemon is now Asleep. Your opponent flips 2 coins instead of 1 between turns. If either of them is tails, that Pokemon is still Asleep."),
  Doze: mon('[C] Rest: 10 damage. This Pokemon is now Asleep. During Pokemon Checkup, flip 2 coins instead of 1. If either of them is tails, this Pokemon is still Asleep.'),
  Nightmare: mon('[C] Endless: 40 damage. The Defending Pokemon is now Asleep. Flip 2 coins instead of 1 between turns. If either of them is tails, the Defending Pokemon is still Asleep. If both of them are tails, the Defending Pokemon is Knocked Out.'),
  Scent: mon("[C] Perfume: Your opponent's Active Pokemon is now Confused. Put 6 damage counters instead of 3 on that Pokemon for this Special Condition."),
  Dizzy: mon("[C] Flash: Your opponent's Active Pokemon is now Confused. Put 8 damage counters instead of 3 on that Pokemon for this Special Condition."),
  Muddle: mon('[C] Step: The Defending Pokemon is now Confused. Put 6 damage counters instead of 3 on the Confused Pokemon.'),
}

const match = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { data } = game
  const give = (seat: number, names: string[], zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const held = (seat: number, name: string) => data.seats[seat].piles[HAND].find(c => data.prints[c.print].name === name)!
  const coins = (...vals: boolean[]) => { const q = [...vals]; let n = 0; game.coin = () => { assert.ok(q.length, 'a coin too many'); n++; return q.shift()! }; return () => n }
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  const evolve = (seat: number, name: string, from: string) => { const v = seat ? g.b : g.a; data.turn.seat = seat; v.do({ do: 'evolve', id: held(seat, name).id, on: g.card(from, seat).id }) }
  const devolve = (seat: number, name: string) => { const v = seat ? g.b : g.a; data.turn.seat = seat; v.do({ do: 'devolve', id: g.card(name, seat).id }) }
  return { ...g, game, give, held, coins, pass, evolve, devolve }
}

test('the wordings of the Special Condition variants are read', () => {
  const read = (text: string, hp = '100') => readPokemon({ name: 'Zed', text, hp })[0]
  const one = (text: string) => { const l = read(text); assert.equal(l.kind, 'attack', text); return l.kind === 'attack' ? l.steps : [] }
  assert.deepEqual(one('[C] Rest: This Pokemon is now Asleep. During Pokemon Checkup, flip 2 coins instead of 1. If either of them is tails, this Pokemon is still Asleep.'), [{ do: 'condition', which: ['asleep'], on: { who: 'this' }, coins: 2 }])
  assert.deepEqual(one('[C] Hush: 10 damage. Your opponent\'s Active Pokemon is now Asleep. Your opponent flips 2 coins instead of 1 between turns. If either of them is tails, that Pokemon is still Asleep.'), [{ do: 'condition', which: ['asleep'], on: { side: 'opponent', at: 'active' }, coins: 2 }])
  assert.deepEqual(one('[C] Endless: 40 damage. The Defending Pokemon is now Asleep. Flip 2 coins instead of 1 between turns. If either of them is tails, the Defending Pokemon is still Asleep. If both of them are tails, the Defending Pokemon is Knocked Out.'), [{ do: 'condition', which: ['asleep'], on: { who: 'defending' }, coins: 2, ko: true }])
  assert.deepEqual(one("[C] Perfume: Your opponent's Active Pokemon is now Confused. Put 6 damage counters instead of 3 on that Pokemon for this Special Condition."), [{ do: 'condition', which: ['confused'], on: { side: 'opponent', at: 'active' }, counters: 6 }])
  assert.deepEqual(one('[C] Step: The Defending Pokemon is now Confused. Put 6 damage counters instead of 3 on the Confused Pokemon.'), [{ do: 'condition', which: ['confused'], on: { who: 'defending' }, counters: 6 }])

  const ability = (text: string) => { const l = read(`Ability: Trait. ${text} | [C] Tap: 10 damage.`); assert.equal(l.kind, 'ability', text); return l }
  let a = ability('If this Pokemon is Asleep, flip 2 coins instead of 1 between turns. If either of them is tails, this Pokemon is still Asleep.')
  assert.deepEqual([a.kind === 'ability' && a.needs, a.kind === 'ability' && a.always], [{ on: { who: 'this' }, has: 'asleep' }, { rule: 'condition coins', on: { who: 'this' }, which: ['asleep'], coins: 2 }])
  a = ability('As long as this Pokemon is your Active Pokemon, each player flips 2 coins for his or her Pokemon that is Asleep between turns. If either coin is tails, that Pokemon is still Asleep.')
  assert.deepEqual([a.kind === 'ability' && a.needs, a.kind === 'ability' && a.always], [{ on: { who: 'this' }, at: 'active' }, { rule: 'condition coins', on: { side: 'both' }, which: ['asleep'], coins: 2 }])
  a = ability("Your opponent can't remove the Special Condition Burned by evolving or devolving his or her Burned Pokemon. (This also includes putting a Pokemon Level-Up card onto the Burned Pokemon.) Whenever your opponent flips a coin for the Special Condition Burned between turns, treat it as tails.")
  assert.deepEqual([a.kind === 'ability' && a.always, a.kind === 'ability' && a.also], [{ rule: 'keeps conditions', on: { side: 'opponent', sick: 'burned' }, which: ['burned'] }, [{ rule: 'condition recovery', on: { side: 'opponent', sick: 'burned' }, which: ['burned'], tails: true }]])
  a = ability("Whenever your opponent flips a coin for their Burned Pokemon during Pokemon Checkup, it doesn't recover from that Special Condition even if the result is heads.")
  assert.deepEqual(a.kind === 'ability' && a.always, { rule: 'condition recovery', on: { side: 'opponent', sick: 'burned' }, which: ['burned'], stays: true })
  a = ability("The Special Condition Poisoned is not removed when your opponent's Pokemon evolve or devolve.")
  assert.deepEqual(a.kind === 'ability' && a.always, { rule: 'keeps conditions', on: { side: 'opponent' }, which: ['poisoned'] })
  a = ability("Your opponent's Poisoned Pokemon don't recover from that Special Condition when they evolve or devolve.")
  assert.deepEqual(a.kind === 'ability' && a.always, { rule: 'keeps conditions', on: { side: 'opponent', sick: 'poisoned' }, which: ['poisoned'] })

  const line = (text: string) => { const l = read(text, ''); assert.equal(l.kind, 'always', text); return l.kind === 'always' ? l.effect : undefined }
  assert.deepEqual(line('If a Pokemon is Asleep, its owner flips 2 coins instead of 1 for that Special Condition between turns. If either of them is tails, that Pokemon is still Asleep.'), { rule: 'condition coins', on: { side: 'both' }, which: ['asleep'], coins: 2 })
  assert.deepEqual(line("Whenever a player flips a coin for the Special Condition Burned between turns, that Special Condition isn't removed even if the result is heads."), { rule: 'condition recovery', on: { side: 'both', sick: 'burned' }, which: ['burned'], stays: true })
  assert.deepEqual(line("Confused Pokemon (both yours and your opponent's) don't recover from that Special Condition when they evolve or devolve."), { rule: 'keeps conditions', on: { side: 'both', sick: 'confused' }, which: ['confused'] })
  assert.deepEqual(line("Special Conditions are not removed when Pokemon (both yours and your opponent's) evolve or devolve."), { rule: 'keeps conditions', on: { side: 'both' } })
  const p = read("Pokemon Power: Trait. Once during your turn (before your attack), you may use this power. Your Active Pokemon and the Defending Pokemon are no longer Asleep, Confused, Paralyzed, or Poisoned. This power can't be used if Zed is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.")
  assert.equal(p.kind, 'ability')
  assert.deepEqual(p.kind === 'ability' ? [p.use, p.notSpecial, p.steps] : [], ['once', 'turned', [{ do: 'may', steps: [{ do: 'cure these', which: ['asleep', 'confused', 'paralyzed', 'poisoned'], on: { side: 'you', at: 'active' } }, { do: 'cure these', which: ['asleep', 'confused', 'paralyzed', 'poisoned'], on: { who: 'defending' } }] }]])
})

test('a checkup can need two coins, and only all heads wakes it', t => {
  for (const who of ['Snorer', 'Snoozer']) {
    const g = match(t, ['Plain'], [who]); g.card(who, 1).turn = 3
    let count = g.coins(true, false); g.pass(); assert.equal(g.card(who, 1).turn, 3, `${who}: one tail leaves it Asleep`); assert.equal(count(), 2)
    g.coins(true, true); g.pass(g.b); assert.equal(g.card(who, 1).turn, 0, `${who}: two heads wakes it`)
  }
  const s = match(t, ['Sopor'], ['Plain']); s.card('Plain', 1).turn = 3
  const count = s.coins(true, false); s.pass(); assert.equal(s.card('Plain', 1).turn, 3); assert.equal(count(), 2, 'the Active ability makes the other player flip two coins')
})

test('a sleeping check needs both heads while an unaffected namesake is in play', t => {
  const read = readPokemon({ name: 'Drowse', hp: '200', text: CARDS.Drowse.Text })[0]
  assert.equal(read.kind, 'ability')
  if (read.kind === 'ability') { assert.equal(read.notSpecial, 'turned'); assert.deepEqual(read.always, { rule: 'condition coins', on: { side: 'both' }, which: ['asleep'], coins: 2 }) }
  const g = match(t, ['Plain', 'Drowse'], ['Other']); g.card('Other', 1).turn = 3
  const count = g.coins(true, false); g.pass(); assert.equal(count(), 2); assert.equal(g.card('Other', 1).turn, 3)
  g.coins(true, true); g.pass(g.b); assert.equal(g.card('Other', 1).turn, 0)
  const disabled = match(t, ['Drowse'], ['Other']); disabled.card('Drowse').turn = 1; disabled.card('Other', 1).turn = 3
  const single = disabled.coins(true); disabled.pass(); assert.equal(single(), 1); assert.equal(disabled.card('Other', 1).turn, 0)
  const second = match(t, ['Drowse', 'Drowse'], ['Other']); second.card('Drowse').turn = 1; second.card('Other', 1).turn = 3
  const both = second.coins(true, false); second.pass(); assert.equal(both(), 2); assert.equal(second.card('Other', 1).turn, 3)
})

test('an attack can make the opponent flip two coins, and both tails can beat it', t => {
  const g = match(t, ['Whisper'], ['Plain'], { a: ['Fire Energy'] }); let count = g.coins(true, false); g.hit()
  assert.equal(g.data.turn.seat, 1); assert.equal(g.card('Plain', 1).turn, 3); assert.equal(g.card('Plain', 1).deep?.coins, 2); assert.equal(count(), 2)
  g.coins(true, true); g.pass(g.b); assert.equal(g.card('Plain', 1).turn, 0)
  const d = match(t, ['Doze'], ['Plain'], { a: ['Fire Energy'] }); count = d.coins(true, false); d.hit(); assert.equal(d.card('Doze').turn, 3); assert.equal(count(), 2)

  const ko = match(t, ['Nightmare'], ['Plain', 'Other'], { a: ['Fire Energy'] }); ko.coins(false, false); ko.hit()
  assert.ok(!ko.card('Plain', 1)); assert.equal(ko.slot('Other', 1), 'active')
  const still = match(t, ['Nightmare'], ['Plain'], { a: ['Fire Energy'] }); still.coins(true, false); still.hit(); assert.ok(still.card('Plain', 1)); assert.equal(still.card('Plain', 1).turn, 3)
  const awake = match(t, ['Nightmare'], ['Plain'], { a: ['Fire Energy'] }); awake.coins(true, true); awake.hit(); assert.equal(awake.card('Plain', 1).turn, 0)
})

test('a Stadium can make every Asleep Pokemon flip two coins', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Forest']); g.lay('Forest'); g.card('Plain').turn = 3; g.card('Plain', 1).turn = 3
  let count = g.coins(true, false, true, false); g.pass(); assert.deepEqual([g.card('Plain').turn, g.card('Plain', 1).turn], [3, 3]); assert.equal(count(), 4)
  g.coins(true, true, true, true); g.pass(g.b); assert.deepEqual([g.card('Plain').turn, g.card('Plain', 1).turn], [0, 0])
})

test('Burned can be kept by forcing its coin to tails, or even on heads', t => {
  const g = match(t, ['Kiln'], ['Seed']); g.card('Seed', 1).counters.red = 1; let flips = 0; g.game.coin = () => { flips++; return true }; g.pass()
  assert.equal(g.card('Seed', 1).counters.red, 1, 'Heat Metal treats the coin as tails'); assert.equal(flips, 1, 'the coin is still flipped')
  const own = match(t, ['Kiln'], ['Seed']); own.card('Kiln').counters.red = 1; own.game.coin = () => true; own.pass(); assert.equal(own.card('Kiln').counters.red, undefined, 'only the opponent is kept Burned')
  const other = match(t, ['Kiln'], ['Seed']); other.card('Seed', 1).turn = 3; other.game.coin = () => true; other.pass(); assert.equal(other.card('Seed', 1).turn, 0, 'no other condition is changed')
  for (const setup of ['Smother', 'Ashfield'] as const) {
    const h = setup === 'Smother' ? match(t, [setup], ['Seed']) : match(t, ['Plain'], ['Seed'], {}, [setup])
    if (setup === 'Ashfield') h.lay('Ashfield')
    h.card('Seed', 1).counters.red = 1; let n = 0; h.game.coin = () => { n++; return true }; h.pass(); assert.equal(h.card('Seed', 1).counters.red, 1, `${setup}: heads does not recover`); assert.equal(n, 1, `${setup}: the coin is flipped`)
  }
})

test('Confused can put more damage counters on that Pokemon', t => {
  for (const [card, n] of [['Scent', 6], ['Dizzy', 8], ['Muddle', 6]] as const) {
    const g = match(t, [card], ['Plain'], { a: ['Fire Energy'], b: ['Fire Energy'] }); g.hit()
    assert.equal(g.card('Plain', 1).turn, 2, `${card}: Confused`); assert.equal(g.card('Plain', 1).deep?.hurt, n * 10)
    g.game.coin = () => false; g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b)
    assert.equal(g.harm('Plain', 1), n * 10, `${card}: ${n} damage counters`)
  }
})

test('conditions go away on evolving and devolving, unless a card keeps them', t => {
  const g = match(t, ['Plain'], ['Seed']); g.give(1, ['Sprout']); g.card('Seed', 1).since = 1; g.card('Seed', 1).counters.red = 1; g.card('Seed', 1).turn = 3
  g.evolve(1, 'Sprout', 'Seed'); assert.equal(g.card('Sprout', 1).counters.red, undefined); assert.equal(g.card('Sprout', 1).turn, 0)
  g.card('Sprout', 1).counters.blue = 1; g.card('Sprout', 1).turn = 2; g.devolve(1, 'Sprout'); assert.equal(g.card('Seed', 1).counters.blue, undefined); assert.equal(g.card('Seed', 1).turn, 0)

  const h = match(t, ['Kiln'], ['Seed']); h.give(1, ['Sprout']); h.card('Seed', 1).counters.red = 1; h.card('Seed', 1).counters.blue = 1
  h.evolve(1, 'Sprout', 'Seed'); assert.equal(h.card('Sprout', 1).counters.red, 1, 'Heat Metal keeps Burned'); assert.equal(h.card('Sprout', 1).counters.blue, undefined, 'but not Poisoned')
  const lv = match(t, ['Kiln'], ['Seed']); lv.give(1, ['Ascend']); lv.card('Seed', 1).counters.red = 1; lv.evolve(1, 'Ascend', 'Seed'); assert.equal(lv.card('Ascend', 1).counters.red, 1, 'also a Level-Up card')
  const dv = match(t, ['Kiln'], ['Seed']); dv.give(1, ['Sprout']); dv.evolve(1, 'Sprout', 'Seed'); dv.card('Sprout', 1).counters.red = 1; dv.devolve(1, 'Sprout'); assert.equal(dv.card('Seed', 1).counters.red, 1, 'also when it devolves')

  for (const card of ['Decay', 'Miasma']) {
    const p = match(t, [card], ['Seed']); p.give(1, ['Sprout']); p.card('Seed', 1).counters.blue = 1; p.card('Seed', 1).counters.red = 1; p.evolve(1, 'Sprout', 'Seed'); assert.equal(p.card('Sprout', 1).counters.blue, 1, `${card}: Poisoned stays`); assert.equal(p.card('Sprout', 1).counters.red, undefined, `${card}: Burned goes`)
  }
  const v = match(t, ['Seed'], ['Plain'], {}, ['Valley']); v.lay('Valley'); v.give(0, ['Sprout']); v.card('Seed').since = 1; v.card('Seed').turn = 2; v.card('Seed').counters.red = 1
  v.evolve(0, 'Sprout', 'Seed'); assert.equal(v.card('Sprout').turn, 2, 'the Stadium keeps Confused on both sides'); assert.equal(v.card('Sprout').counters.red, undefined)
  const all = match(t, ['Seed'], ['Plain'], {}, ['Void']); all.lay('Void'); all.give(0, ['Sprout']); all.card('Seed').since = 1; all.card('Seed').turn = 3; all.card('Seed').counters.red = 1
  all.evolve(0, 'Sprout', 'Seed'); assert.equal(all.card('Sprout').turn, 3); assert.equal(all.card('Sprout').counters.red, 1)

  const gl = match(t, ['Glare'], ['Seed']); gl.give(1, ['Sprout']); gl.card('Seed', 1).turn = 3; gl.card('Seed', 1).counters.red = 1
  gl.evolve(1, 'Sprout', 'Seed'); assert.equal(gl.card('Sprout', 1).turn, 3, 'Bind Eye keeps every condition while Active'); assert.equal(gl.card('Sprout', 1).counters.red, 1)
})

test('a cure wording takes away the named conditions when it is played onto a Pokemon', t => {
  const g = match(t, ['Plain'], ['Seed'], {}, ['Wash']); g.card('Plain').turn = 3; g.card('Plain').counters.blue = 1; g.card('Plain').counters.red = 1
  g.a.do({ do: 'attach', ids: [g.held(0, 'Wash').id], to: g.card('Plain').id })
  assert.equal(g.card('Plain').turn, 0); assert.equal(g.card('Plain').counters.blue, undefined); assert.equal(g.card('Plain').counters.red, 1, 'Burned is not named')
})
