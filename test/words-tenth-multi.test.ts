import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const stream = '[C][C] Stream: 30 damage. Move 1 Energy card attached to the Defending Pokemon to the other Defending Pokemon. (Ignore this effect if your opponent has only 1 Defending Pokemon.)'
const split = '[C] Blast: 100 damage. If your opponent has more than 1 Defending Pokemon, you may do 50 damage to each of them instead.'
const kiss = '[C] Kiss: If there are 2 Defending Pokemon in play, choose 1 of the Defending Pokemon. That Pokemon is now Paralyzed. (If there is only 1 Defending Pokemon, this attack does nothing.)'
const switchAll = '[C] Pull: Your opponent switches each Defending Pokemon with his or her Benched Pokemon. If your opponent has only 1 Benched Pokemon, you choose the Defending Pokemon to switch.'
const lull = '[C][C] Lull: Remove 3 damage counters from each of your Active Pokemon. Each Defending Pokemon is now Asleep.'
const body = "Poke-Body: Ripple of Actions. As long as Zibble is your Active Pokemon, whenever your other Active Pokemon, if any, attacks, you may use Bump Up after the first attack (you still need the necessary Energy to use Bump Up). You can't use Bump Up more than once in this way even if your other Active Pokemon has the Ripple of Actions Poke-Body. | [C] Bump Up: Remove 1 damage counter from each of your Pokemon (including Zibble). | [C] Nudge: 10 damage."
const power = "Poke-Power: Shared Help. Once during your turn (before your attack), if Pombi is on your bench, you may flip a coin. If heads, each player removes up to 2 damage counters from his or her Active Pokemon. This power can't be used if you have already used another Pombi's Shared Help Poke-Power this turn. | [C] Tap: 10 damage."
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Foe: mon(), Next: mon(), Wet: mon(), 'Fire Energy': { Stage: 'Energy' },
  Mover: mon(stream), Splitter: mon(split), Kisser: mon(kiss), Switcher: mon(switchAll), Sleeper: mon(lull),
  Zibble: mon(body), Pombi: mon(power),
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
