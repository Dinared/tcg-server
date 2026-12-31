import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { Viewer } from './room.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const stream = '[C][C] Stream: 30 damage. Move 1 Energy card attached to the Defending Pokemon to the other Defending Pokemon. (Ignore this effect if your opponent has only 1 Defending Pokemon.)'
const split = '[C] Blast: 100 damage. If your opponent has more than 1 Defending Pokemon, you may do 50 damage to each of them instead.'
const kiss = '[C] Kiss: If there are 2 Defending Pokemon in play, choose 1 of the Defending Pokemon. That Pokemon is now Paralyzed. (If there is only 1 Defending Pokemon, this attack does nothing.)'
const switchAll = '[C] Pull: Your opponent switches each Defending Pokemon with his or her Benched Pokemon. If your opponent has only 1 Benched Pokemon, you choose the Defending Pokemon to switch.'
const lull = '[C][C] Lull: Remove 3 damage counters from each of your Active Pokemon. Each Defending Pokemon is now Asleep.'
const body = "Poke-Body: Ripple of Actions. As long as Zibble is your Active Pokemon, whenever your other Active Pokemon, if any, attacks, you may use Bump Up after the first attack (you still need the necessary Energy to use Bump Up). You can't use Bump Up more than once in this way even if your other Active Pokemon has the Ripple of Actions Poke-Body. | [C] Bump Up: Remove 1 damage counter from each of your Pokemon (including Zibble). | [C] Nudge: 10 damage."
const power = "Poke-Power: Shared Help. Once during your turn (before your attack), if Pombi is on your bench, you may flip a coin. If heads, each player removes up to 2 damage counters from his or her Active Pokemon. This power can't be used if you have already used another Pombi's Shared Help Poke-Power this turn. | [C] Tap: 10 damage."
const good = "Poke-Power: Good Neighbor. Once during your turn (before your attack), if Wigglytuff is on your bench, you may flip a coin. If heads, each player removes up to 2 damage counters from his or her Active Pokemon. This power can't be used if you have already used another Wigglytuff's Good Neighbor Poke-Power this turn. | [C][C] Do the Wave: 10x damage. Flip a coin. If heads, this attack does 10 damage times the number of Pokemon you have in play."
const resonate = '[C] Resonate: Your opponent switches each Defending Pokemon with his or her Benched Pokemon. If your opponent has only 1 Benched Pokemon, you choose the Defending Pokemon to switch. | [C][C] Healing Sound: Remove 3 damage counters from each of your Active Pokemon. Each Defending Pokemon is now Asleep.'
const splitBlast = '[R][R][R][C][C] Split Blast: 100 damage. Discard 1 Energy card attached to Typhlosion ex. If your opponent has more than 1 Defending Pokemon, you may do 50 damage to each of them instead.'
const kissLuv = '[C] Paralyzing Kiss: If there are 2 Defending Pokemon in play, choose 1 of the Defending Pokemon. That Pokemon is now Paralyzed. (If there is only 1 Defending Pokemon, this attack does nothing.) | [W][C] Fast Stream: 20 damage. Move 1 Energy card attached to the Defending Pokemon to the other Defending Pokemon. (Ignore this effect if your opponent has only 1 Defending Pokemon.)'
const seaFast = '[C][C] Fast Stream: 30 damage. Move 1 Energy card attached to the Defending Pokemon to the other Defending Pokemon. (Ignore this effect if your opponent has only 1 Defending Pokemon.)'
const chain = 'Poke-Body: Chain of Events. As long as Minun is your Active Pokemon, whenever your other Active Pokemon, if any, attacks, you may use Cheer On after the first attack (you still need the necessary Energy to use Cheer On). You can\'t use Cheer On more than once in this way even if your other Active Pokemon has the Chain of Events Poke-Body. | [C] Cheer On: Remove 1 damage counter from each of your Pokemon (including Minun). | [L][C] Special Circuit: Choose 1 of your opponent\'s Pokemon. This attack does 20 damage to that Pokemon. If you choose Pokemon that has a Poke-Power or Poke-Body, this attack does 40 damage instead. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'
const waterArrow = '[W] Water Arrow: Choose 1 of your opponent\'s Pokemon. This attack does 20 damage to that Pokemon. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'
const plusle = "Poke-Body: Chain of Events. As long as Plusle is your Active Pokemon, whenever your other Active Pokemon, if any, attacks, you may use Cheer On after the first attack (you still need the necessary Energy to use Cheer On). You can't use Cheer On more than once in this way even if your other Active Pokemon has the Chain of Events Poke-Body. | [C] Cheer On: Remove 1 damage counter from each of your Pokemon (including Plusle). | [L][C] Extra Circuit: Choose 1 of your opponent's Pokemon. This attack does 20 damage to that Pokemon. If you choose Pokemon-ex, this attack does 40 damage instead. (Don't apply Weakness and Resistance for Benched Pokemon.)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Foe: mon(), Next: mon(), Wet: mon(), 'Fire Energy': { Stage: 'Energy' },
  Mover: mon(stream), Splitter: mon(split), Kisser: mon(kiss), Switcher: mon(switchAll), Sleeper: mon(lull),
  Zibble: mon(body), Pombi: mon(power),
  Wigglytuff: mon(good), Chimecho: mon(resonate), 'Typhlosion ex': mon(splitBlast), 'Ex Target': mon(undefined, { Stage: 'Basic (ex)' }), Luvdisc: mon(kissLuv), Seaking: mon(waterArrow + ' | ' + seaFast), Plusle: mon(plusle), Weak: mon(undefined, { Weakness: 'Water x2' }),
  Minun: mon(chain), 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
}

const read = (name: string) => readPokemon({ name, text: CARDS[name].Text, hp: CARDS[name].HP })

const game = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on), { game } = g.room
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const named = (name: string, seat = 0) => g.data.table.filter(c => g.data.prints[c.print].name === name && c.holder === seat)
  const counter = (name: string, n: number, seat = 0) => { const c = g.card(name, seat); assert.ok(c, name); c.counters.white = n }
  const usePower = (id: string, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'ability', id }); const q = g.q(v)
    if (q?.choices.some(c => c.port === 'power')) { const c = q.choices.find(c => c.port === 'power')!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  }
  const attack = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'allow' }); v.do({ do: 'attack' })
    for (let i = 0; i < 4; i++) {
      const q = g.q(v); if (!q) return
      const c = q.choices?.find(c => c.port === 'attack' && (c.label === name || c.label?.startsWith(`${name} `)))
      if (!c) return
      v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
    }
  }
  const pickNumber = (value: number, v = g.a) => {
    const q = g.q(v); assert.ok(q, 'a number is asked'); const c = q!.choices.find(c => c.port === 'n' && c.value === value)
    assert.ok(c, `no choice ${value}: ${q!.choices.map(c => c.label).join(', ')}`)
    v.do({ do: 'answer', step: q!.step, port: c.port, value: c.value })
  }
  const pickName = (name: string, v = g.a) => {
    const q = g.q(v); assert.ok(q?.cards, 'cards are asked'); const c = q!.cards!.find(c => c.ok && c.front.name === name); assert.ok(c, name)
    v.do({ do: 'answer', step: q!.step, port: 'pick', ids: [c.id] })
  }
  return { ...g, game, flips: () => flips, named, counter, usePower, attack, pickNumber, pickName }
}

test('a move to the other Defending Pokemon is ignored when there is only one', t => {
  assert.equal(read('Mover')[0].kind, 'attack')
  const g = game(t, ['Mover'], ['Foe'], { a: ['Fire Energy', 'Fire Energy'], b: ['Fire Energy', 'Fire Energy'] })
  g.attack('Stream')
  assert.ok(!g.q(g.a), 'nobody is asked where the Energy would go')
  assert.equal(g.harm('Foe'), 30)
  assert.equal(g.data.table.filter(c => c.on === g.card('Foe', 1)!.id).length, 2, 'the Energy stays on the Defending Pokemon')
})

test('a bigger hit that needs more than one Defending Pokemon never applies', t => {
  assert.equal(read('Splitter')[0].kind, 'attack')
  const g = game(t, ['Splitter'], ['Foe'], { a: ['Fire Energy'] })
  g.attack('Blast')
  assert.ok(!g.q(g.a))
  assert.equal(g.harm('Foe'), 100)
})

test('a coin condition that needs two Defending Pokemon does nothing with one', t => {
  assert.equal(read('Kisser')[0].kind, 'attack')
  const g = game(t, ['Kisser'], ['Foe'], { a: ['Fire Energy'] })
  g.attack('Kiss')
  assert.ok(!g.q(g.a))
  assert.equal(g.harm('Foe'), 0)
  assert.ok(!g.card('Foe', 1)!.turn, 'the Defending Pokemon is not Paralyzed')
})

test('each Defending Pokemon means the one that is there', t => {
  const g = game(t, ['Sleeper'], ['Foe'], { a: ['Fire Energy', 'Fire Energy'] }, [false])
  g.attack('Lull')
  assert.ok(g.card('Foe', 1)!.turn, 'the one Defending Pokemon is Asleep')
})

test('switching each Defending Pokemon switches the one there, chosen by the opponent when there is a choice', t => {
  assert.equal(read('Switcher')[0].kind, 'attack')
  const one = game(t, ['Switcher'], ['Foe', 'Next'], { a: ['Fire Energy'] })
  one.attack('Pull')
  assert.ok(!one.q(one.a), 'the attacker is not asked about one Benched Pokemon')
  assert.ok(!one.q(one.b), 'there is no choice for the opponent either')
  assert.equal(one.slot('Next', 1), 'active'); assert.equal(one.slot('Foe', 1), 'bench')

  const none = game(t, ['Switcher'], ['Foe'], { a: ['Fire Energy'] })
  none.attack('Pull')
  assert.ok(!none.q(none.b)); assert.equal(none.slot('Foe', 1), 'active')

  const two = game(t, ['Switcher'], ['Foe', 'Next', 'Wet'], { a: ['Fire Energy'] })
  two.attack('Pull')
  assert.ok(!two.q(two.a), 'the attacker does not choose')
  assert.ok(two.q(two.b)?.cards, 'the opponent chooses their new Active Pokemon')
  two.pickName('Next', two.b)
  assert.equal(two.slot('Next', 1), 'active'); assert.equal(two.slot('Foe', 1), 'bench')
})

test('a Poke-Body about another Active Pokemon reads as a trigger that never fires, and its attacks work', t => {
  const line = read('Zibble')[0]; assert.equal(line.kind, 'ability'); assert.equal(line.name, 'Ripple of Actions')
  assert.ok(line.kind === 'ability' && line.always?.rule === 'attack start')
  const g = game(t, ['Zibble', 'Next'], ['Foe'], { a: ['Fire Energy'] })
  g.attack('Nudge')
  assert.equal(g.harm('Foe'), 10)
  assert.ok(!g.q(g.a), 'no attack is offered after the first in this game')

  const h = game(t, ['Zibble', 'Next'], ['Foe'], { a: ['Fire Energy'] })
  h.counter('Zibble', 1); h.counter('Next', 2, 0)
  h.attack('Bump Up')
  assert.equal(h.harm('Zibble', 0), 0); assert.equal(h.harm('Next', 0), 10, 'the attack removes one counter from each of your Pokemon')
})

test('each player removes up to N counters from their own Active Pokemon, and the opponent chooses for theirs', t => {
  const lines = read('Pombi'), ability = lines[0]
  assert.equal(ability.kind, 'ability'); assert.equal(ability.name, 'Shared Help'); assert.equal(ability.oncePerName, true)
  assert.deepEqual(ability.needs, { on: { who: 'this' }, at: 'bench' })
  const g = game(t, ['Plain', 'Pombi'], ['Foe'])
  g.counter('Plain', 3); g.counter('Foe', 3, 1)
  g.usePower(g.named('Pombi', 0)[0].id)
  assert.equal(g.flips(), 1)
  assert.deepEqual(g.q(g.a)!.choices.map(c => c.value), [0, 1, 2])
  assert.ok(!g.q(g.b), 'the opponent is not asked first')
  g.pickNumber(0)
  const bobQ = g.q(g.b); assert.ok(bobQ, 'the opponent is asked about their own Active Pokemon')
  assert.ok(!g.q(g.a), 'the acting player has no question now')
  assert.deepEqual(bobQ!.choices.map(c => c.value), [0, 1, 2])
  g.a.do({ do: 'answer', step: bobQ!.step, port: 'n', value: 2 })
  assert.equal(g.harm('Foe'), 30, 'the other player cannot answer for the opponent')
  assert.ok(g.q(g.b), 'the opponent is still asked')
  g.pickNumber(2, g.b)
  assert.equal(g.harm('Plain', 0), 30, 'zero counters were removed')
  assert.equal(g.harm('Foe'), 10, 'two counters were removed')
})

test('each player may remove two counters, and may remove none', t => {
  for (const [a, b, left] of [[2, 2, 10], [2, 0, 30], [0, 0, 30]] as const) {
    const g = game(t, ['Plain', 'Pombi'], ['Foe']); g.counter('Plain', 3); g.counter('Foe', 3, 1)
    g.usePower(g.named('Pombi', 0)[0].id); g.pickNumber(a)
    assert.ok(g.q(g.b), 'the opponent is asked when their Active Pokemon is damaged')
    g.pickNumber(b, g.b)
    assert.ok(!g.q(g.a) && !g.q(g.b))
    assert.equal(g.harm('Plain', 0), (3 - a) * 10); assert.equal(g.harm('Foe'), left)
  }
})

test('tails removes nothing, and the Power needs the card on the Bench', t => {
  const g = game(t, ['Plain', 'Pombi'], ['Foe'], {}, [false]); g.counter('Plain', 3); g.counter('Foe', 3, 1)
  g.usePower(g.named('Pombi', 0)[0].id)
  assert.equal(g.flips(), 1); assert.ok(!g.q(g.a)); assert.ok(!g.q(g.b))
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [30, 30])

  const h = game(t, ['Pombi'], ['Foe']); h.counter('Pombi', 3); h.counter('Foe', 3, 1)
  h.usePower(h.named('Pombi', 0)[0].id)
  assert.equal(h.flips(), 0, 'the Power cannot be used from the Active Spot')
  assert.ok(!h.q(h.a)); assert.ok(!h.q(h.b))
  assert.deepEqual([h.harm('Pombi', 0), h.harm('Foe')], [30, 30])
})

test('another copy of the same Power cannot be used in the same turn', t => {
  const g = game(t, ['Plain', 'Pombi', 'Pombi'], ['Foe']); g.counter('Plain', 3); g.counter('Foe', 3, 1)
  const ids = g.named('Pombi', 0).map(c => c.id); assert.equal(ids.length, 2)
  g.usePower(ids[0]); g.pickNumber(2); g.pickNumber(2, g.b)
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [10, 10])
  const before = g.flips()
  g.usePower(ids[1])
  assert.equal(g.flips(), before, 'no second coin is flipped')
  assert.ok(!g.q(g.a)); assert.ok(!g.q(g.b))
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [10, 10])
})

const yesNo = (g: ReturnType<typeof game>, v: typeof g.a, port: 'yes' | 'no') => {
  const q = g.q(v); assert.ok(q, 'a question is asked'); const c = q!.choices.find(c => c.port === port || port === 'yes' && c.port === 'power'); assert.ok(c, `choice ${port}`)
  v.do({ do: 'answer', step: q!.step, port: c!.port, value: c!.value })
}

test('declining the coin flip flips nothing, heals nothing, and leaves the Power unused', t => {
  assert.equal(read('Wigglytuff')[0].kind, 'ability')
  const g = game(t, ['Plain', 'Wigglytuff'], ['Foe'], {}, [true]); g.counter('Plain', 3); g.counter('Foe', 3, 1)
  g.a.do({ do: 'ability', id: g.named('Wigglytuff', 0)[0].id })
  const id = g.named('Wigglytuff', 0)[0].id
  g.a.do({ do: 'ability', id }); yesNo(g, g.a, 'no')
  assert.equal(g.flips(), 0); assert.ok(!g.q(g.a)); assert.ok(!g.q(g.b))
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [30, 30])
  g.a.do({ do: 'ability', id }); assert.ok(g.q(g.a), 'the Power is still offered')
  yesNo(g, g.a, 'yes')
  assert.equal(g.flips(), 1)
  g.pickNumber(2); g.pickNumber(2, g.b)
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [10, 10])
})

test('an undamaged Active Pokemon gets no question, and the damaged player is still asked', t => {
  const mine = game(t, ['Plain', 'Wigglytuff'], ['Foe'], {}, [true]); mine.counter('Foe', 3, 1)
  mine.a.do({ do: 'ability', id: mine.named('Wigglytuff', 0)[0].id }); yesNo(mine, mine.a, 'yes')
  assert.ok(!mine.q(mine.a), 'the undamaged player is not asked'); assert.ok(mine.q(mine.b), 'the damaged opponent is asked')
  mine.pickNumber(2, mine.b); assert.equal(mine.harm('Foe'), 10)

  const theirs = game(t, ['Plain', 'Wigglytuff'], ['Foe'], {}, [true]); theirs.counter('Plain', 3)
  theirs.a.do({ do: 'ability', id: theirs.named('Wigglytuff', 0)[0].id }); yesNo(theirs, theirs.a, 'yes')
  assert.ok(theirs.q(theirs.a), 'the damaged player is asked'); assert.ok(!theirs.q(theirs.b), 'the undamaged opponent is not asked')
  theirs.pickNumber(2); assert.equal(theirs.harm('Plain', 0), 10)
})

test('the Power is usable again next turn', t => {
  const g = game(t, ['Plain', 'Wigglytuff'], ['Foe'], {}, [true]); g.counter('Plain', 6); g.counter('Foe', 6, 1)
  const id = g.named('Wigglytuff', 0)[0].id
  g.a.do({ do: 'ability', id }); yesNo(g, g.a, 'yes'); g.pickNumber(2); g.pickNumber(2, g.b)
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [40, 40])
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'turnto', by: 1 })
  g.a.do({ do: 'ability', id }); assert.ok(g.q(g.a), 'the Power is offered on the next turn'); yesNo(g, g.a, 'yes')
  assert.equal(g.flips(), 2)
  g.pickNumber(2); g.pickNumber(2, g.b)
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [20, 20])
})

test('Split Blast with one Defending Pokemon discards its own Energy and does 100, with no question', t => {
  assert.equal(read('Typhlosion ex')[0].kind, 'attack')
  const g = game(t, ['Typhlosion ex'], ['Foe'], { a: Array(5).fill('Fire Energy') })
  const before = g.data.table.filter(c => c.on === g.card('Typhlosion ex', 0)!.id).length
  g.attack('Split Blast')
  assert.ok(g.q(g.a)?.cards, 'the attacker chooses which of its Energy to discard'); g.pickName('Fire Energy')
  assert.ok(!g.q(g.a), 'the attacker is not asked about the 50 damage'); assert.ok(!g.q(g.b))
  assert.equal(g.harm('Foe'), 100)
  assert.equal(g.data.table.filter(c => c.on === g.card('Typhlosion ex', 0)!.id).length, before - 1, 'one Energy is discarded')
})

test('Resonate: the opponent chooses the new Active, and an empty Bench does nothing', t => {
  const two = game(t, ['Chimecho'], ['Foe', 'Next', 'Wet'])
  two.attack('Resonate')
  assert.ok(!two.q(two.a), 'the attacker is not asked'); assert.ok(two.q(two.b)?.cards, 'the opponent chooses')
  two.pickName('Next', two.b)
  assert.equal(two.slot('Next', 1), 'active'); assert.equal(two.slot('Foe', 1), 'bench')

  const none = game(t, ['Chimecho'], ['Foe'])
  none.attack('Resonate')
  assert.ok(!none.q(none.a)); assert.ok(!none.q(none.b))
  assert.equal(none.slot('Foe', 1), 'active')
})

test('Healing Sound removes 3 counters from the attacker Active and puts the Defending Pokemon to sleep', t => {
  const g = game(t, ['Chimecho'], ['Foe'], { a: ['Fire Energy', 'Fire Energy'] }, [false])
  g.counter('Chimecho', 3)
  g.attack('Healing Sound')
  assert.equal(g.harm('Chimecho', 0), 0); assert.ok(g.card('Foe', 1)!.turn, 'the Defending Pokemon is Asleep')
})

test('Paralyzing Kiss and Fast Stream on Luvdisc do nothing to the one Defending Pokemon', t => {
  assert.equal(read('Luvdisc')[0].kind, 'attack')
  const kiss = game(t, ['Luvdisc'], ['Foe'], { a: ['Fire Energy'] })
  kiss.attack('Paralyzing Kiss')
  assert.ok(!kiss.q(kiss.a)); assert.equal(kiss.harm('Foe'), 0); assert.ok(!kiss.card('Foe', 1)!.turn)

  const stream = game(t, ['Luvdisc'], ['Foe'], { a: ['Water Energy', 'Fire Energy'], b: ['Fire Energy'] })
  stream.attack('Fast Stream')
  assert.ok(!stream.q(stream.a), 'no Energy is moved'); assert.ok(!stream.q(stream.b))
  assert.equal(stream.harm('Foe'), 20)
  assert.equal(stream.data.table.filter(c => c.on === stream.card('Foe', 1)!.id).length, 1, 'the Energy stays on the Defending Pokemon')
})

test('Fast Stream on Seaking: 30 damage, and no Energy moves with one Defending Pokemon', t => {
  assert.equal(read('Seaking')[0].kind, 'attack')
  const g = game(t, ['Seaking'], ['Foe'], { a: ['Fire Energy', 'Fire Energy'], b: ['Fire Energy'] })
  g.attack('Fast Stream')
  assert.ok(!g.q(g.a)); assert.ok(!g.q(g.b))
  assert.equal(g.harm('Foe'), 30)
  assert.equal(g.data.table.filter(c => c.on === g.card('Foe', 1)!.id).length, 1)
})

for (const attack of ['Cheer On', 'Special Circuit']) {
  test(`Minun's own ${attack} does not set off its Chain of Events`, t => {
    const energy = attack === 'Cheer On' ? ['Lightning Energy'] : ['Lightning Energy', 'Lightning Energy']
    const g = game(t, ['Minun'], ['Foe'], { a: energy })
    g.counter('Minun', 1); g.counter('Foe', 2, 1)
    g.attack(attack)
    assert.ok(!g.q(g.a), 'no Chain of Events question'); assert.ok(!g.q(g.b))
  })
}

test('Minun on the Bench does not set off Chain of Events when the Active Pokemon attacks', t => {
  const g = game(t, ['Plain', 'Minun'], ['Foe'], { a: ['Fire Energy'] })
  g.counter('Minun', 1)
  g.attack('Tap')
  assert.equal(g.harm('Foe'), 10)
  assert.ok(!g.q(g.a), 'no Cheer On is offered'); assert.ok(!g.q(g.b))
  assert.equal(g.harm('Minun', 0), 10, 'the benched Minun is not healed')
})

test('Cheer On removes one counter from each of your Pokemon, Minun included', t => {
  const g = game(t, ['Minun', 'Plain'], ['Foe'], { a: ['Lightning Energy'] })
  g.counter('Minun', 1); g.counter('Plain', 1); g.counter('Foe', 2, 1)
  g.attack('Cheer On')
  assert.equal(g.harm('Minun', 0), 0); assert.equal(g.harm('Plain', 0), 0); assert.equal(g.harm('Foe'), 20)
})

test('a question for the opponent survives a save and is asked only to them', t => {
  const g = game(t, ['Plain', 'Wigglytuff'], ['Foe'], {}, [true]); g.counter('Plain', 3); g.counter('Foe', 3, 1)
  g.a.do({ do: 'ability', id: g.named('Wigglytuff', 0)[0].id }); yesNo(g, g.a, 'yes'); g.pickNumber(2)
  assert.ok(g.q(g.b), 'the opponent is asked')
  const room = g.again(), a2 = new Viewer(room, null, g.a.key), b2 = new Viewer(room, null, g.b.key)
  const asked = (v: Viewer) => (v.got.findLast(m => m.t === 'asked') as { asked?: { question?: { step: number, choices: { port: string, value?: number }[] } } } | undefined)?.asked?.question
  assert.ok(!asked(a2), 'the attacker is not asked')
  const q = asked(b2)
  assert.ok(q, 'the opponent is asked again')
  b2.do({ do: 'answer', step: q!.step, port: 'n', value: 2 })
  const foe = room.game.data.table.find(c => room.game.data.prints[c.print].name === 'Foe' && c.holder === 1)!
  assert.equal(foe.counters.white, 1, 'two counters were removed from the opponent Active')
})

test('Special Circuit does 40 to a chosen Pokemon with a Poke-Power and 20 to one without', t => {
  const power = game(t, ['Minun'], ['Foe', 'Pombi'], { a: ['Lightning Energy', 'Lightning Energy'] })
  power.attack('Special Circuit'); power.pickName('Pombi')
  assert.equal(power.harm('Pombi'), 40)

  const plain = game(t, ['Minun'], ['Foe', 'Pombi'], { a: ['Lightning Energy', 'Lightning Energy'] })
  plain.attack('Special Circuit'); plain.pickName('Foe')
  assert.equal(plain.harm('Foe'), 20)
})

test('Extra Circuit does 40 to a chosen Pokemon-ex and 20 to any other', t => {
  const ex = game(t, ['Plusle'], ['Foe', 'Ex Target'], { a: ['Lightning Energy', 'Lightning Energy'] })
  ex.attack('Extra Circuit'); ex.pickName('Ex Target')
  assert.equal(ex.harm('Ex Target'), 40)

  const plain = game(t, ['Plusle'], ['Foe', 'Ex Target'], { a: ['Lightning Energy', 'Lightning Energy'] })
  plain.attack('Extra Circuit'); plain.pickName('Foe')
  assert.equal(plain.harm('Foe'), 20)
})

test('Water Arrow on a benched Pokemon ignores its Weakness', t => {
  const g = game(t, ['Seaking'], ['Foe', 'Weak'], { a: ['Water Energy'] })
  g.attack('Water Arrow'); g.pickName('Weak')
  assert.equal(g.harm('Weak'), 20)
})

test('Do the Wave counts the Pokemon in play on heads and does nothing on tails', t => {
  const heads = game(t, ['Wigglytuff', 'Plain'], ['Foe'], { a: ['Fire Energy', 'Fire Energy'] }, [true])
  heads.attack('Do the Wave')
  assert.equal(heads.harm('Foe'), 20)

  const tails = game(t, ['Wigglytuff', 'Plain'], ['Foe'], { a: ['Fire Energy', 'Fire Energy'] }, [false])
  tails.attack('Do the Wave')
  assert.equal(tails.harm('Foe'), 0)
})

test('up to 2 removes only the counters that are there', t => {
  const g = game(t, ['Plain', 'Wigglytuff'], ['Foe'], {}, [true]); g.counter('Plain', 1); g.counter('Foe', 3, 1)
  g.a.do({ do: 'ability', id: g.named('Wigglytuff', 0)[0].id }); yesNo(g, g.a, 'yes')
  assert.deepEqual(g.q(g.a)!.choices.map(c => c.value), [0, 1])
  g.pickNumber(1); g.pickNumber(2, g.b)
  assert.deepEqual([g.harm('Plain', 0), g.harm('Foe')], [0, 10])
})

test('each player with the card may use it once in their own turn', t => {
  const g = game(t, ['Plain', 'Wigglytuff'], ['Foe', 'Wigglytuff'], {}, [true]); g.counter('Plain', 3); g.counter('Foe', 3, 1)
  g.a.do({ do: 'ability', id: g.named('Wigglytuff', 0)[0].id }); yesNo(g, g.a, 'yes'); g.pickNumber(0); g.pickNumber(0, g.b)
  assert.equal(g.flips(), 1)
  g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'ability', id: g.named('Wigglytuff', 1)[0].id }); assert.ok(g.q(g.b), "the other player's copy is offered in their own turn")
  yesNo(g, g.b, 'yes'); assert.equal(g.flips(), 2)
})
