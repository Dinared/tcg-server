import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium card comes into play.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(), Seed: mon(), Third: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Cobalt Energy': { Stage: 'Energy' },

  Snatcher: mon("[C] Snatch: 20 damage. Before doing damage, you may choose 1 of your opponent's Benched Pokemon with no damage counters on it and switch the Defending Pokemon with it."),
  Scattra: mon("Ability: Shuffle Away. At the end of your opponent's turn, if this Pokemon has any damage counters on it, flip a coin. If tails, shuffle this Pokemon and all cards attached to it into your deck. | [C] Tap: 10 damage."),
  Mender: mon('[C] Mend: Heal 30 damage from this Pokemon.'),
  Salver: mon('[W] Salve: Heal 30 damage from 1 of your Pokemon.'),
  Well: stadium("Whenever a Pokemon (yours or your opponent's) is healed, double the amount of damage healed. | " + STADIUM_RULE),
  Springy: mon("Ability: Spring. Once during your turn (before your attack), you may heal 20 damage from this Pokemon. | [W] Currents: 60+ damage. If any of your [W] Pokemon were healed during this turn, this attack does 60 more damage.", { Type: 'Water' }),
  Kindle: mon('Ability: Warm. Once during your turn (before your attack), you may heal 20 damage from this Pokemon. | [C] Tap: 10 damage.'),
  Block: mon("Ability: Block. Damage can't be healed from any Pokemon (both yours and your opponent's). (Damage counters can still be moved.) | [C] Tap: 10 damage."),
  Anchor: mon(),
  BlockIf: mon("Ability: Block. If you have Anchor in play, damage counters can't be removed from any Pokemon (both yours and your opponent's). (Damage counters can still be moved.) | [C] Tap: 10 damage."),
  Mover: mon('Ability: Move. Once during your turn (before your attack), you may move 1 damage counter from 1 of your Pokemon to another of your Pokemon. | [C] Tap: 10 damage.'),
  Cage: stadium("Prevent all damage counters from being placed on Benched Pokemon (both yours and your opponent's) by effects of attacks and Abilities from the opponent's Pokemon. (Damage from attacks is still taken.) | " + STADIUM_RULE),
  Veil: mon("Ability: Veil. Prevent all damage counters from being placed on your Benched Pokemon by effects of attacks used by your opponent's Basic Pokemon. | [C] Tap: 10 damage."),
  Daunt: mon("Ability: Daunt. Prevent all damage done to your Benched Pokemon by your opponent's attacks. Your opponent's attacks and Abilities can't put damage counters on your Benched Pokemon. | [C] Tap: 10 damage."),
  Sower: mon("[C] Sower: Put 2 damage counters on 1 of your opponent's Benched Pokemon."),
  SowerEvo: mon("[C] Sower: Put 2 damage counters on 1 of your opponent's Benched Pokemon.", { Stage: 'Stage 1 - Seed' }),
  Sprinkler: mon("Ability: Sprinkle. Once during your turn (before your attack), you may put 1 damage counter on 1 of your opponent's Pokemon. | [C] Tap: 10 damage."),
  Sprayer: mon("[C] Spray: This attack does 20 damage to each of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Packer: mon("Ability: Pack. If this Pokemon is in the Active Spot and is damaged by an attack from your opponent's Pokemon (even if this Pokemon is Knocked Out), put 3 damage counters on the Attacking Pokemon for each of your Aaa, Bbb, and Ccc in play. | [C] Tap: 10 damage."),
  Aaa: mon(), Bbb: mon(), Ccc: mon(),
  Coral: mon('[C] Coral: 80 damage. Heal from this Pokemon 20 damage for each Cobalt Energy attached to this Pokemon.'),
  Glow: mon("Ability: Glow. Once during your turn (before your attack), if this Pokemon has any basic [R] Energy attached to it, you may heal 50 damage from it. | [C] Tap: 10 damage."),
  Dust: mon("[C] Dust: 10 damage. Count the number of Basic Pokemon or Evolution cards in your discard pile. Put that many damage counters on the Defending Pokemon. You can't put more than 6 damage counters on the Defending Pokemon in this way."),
  Song: mon('[-] Counting Song: Put up to 3 damage counters on this Pokemon. Then, put that many damage counters on the Defending Pokemon.'),
  Ghosthead: mon("[-] Ghost Head: Put as many damage counters as you like on this Pokemon. (You can't put more than this Pokemon's remaining HP.) Put that many damage counters on the Defending Pokemon."),
  Countdown: mon("[C] Countdown: 50+ damage. Count the number of Pokemon you have in play with damage counters on them. Flip a coin. If heads, this attack does 50 damage plus 10 more damage for each of those Pokemon."),
}

const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const q = (v = g.a) => g.q(v)
  const claim = (port: string, label?: string | number, v = g.a) => {
    const x = q(v); assert.ok(x, 'nothing is asked')
    const c = x.choices.find(c => c.port === port && (label === undefined || (typeof label === 'number' ? c.value === label : c.label?.includes(label))))
    assert.ok(c, `no ${port} ${label}: ${x.choices.map(c => `${c.port}:${c.label}:${c.value}`).join(' | ')}`)
    v.do({ do: 'answer', step: x.step, port: c.port, value: c.value })
  }
  const pick = (name: string, v = g.a) => {
    const x = q(v); assert.ok(x?.cards, 'no cards are asked for')
    const c = x.cards.find(c => c.ok && c.front.name === name)
    assert.ok(c, `no ${name}: ${x.cards.map(c => `${c.front.name}${c.ok ? '' : '!'}`).join(',')}`)
    v.do({ do: 'answer', step: x.step, port: 'pick', ids: [c.id] })
  }
  const use = (n: string, v = g.a, seat = 0) => { v.do({ do: 'ability', id: g.card(n, seat).id }); if (q(v)?.choices[0]?.port === 'power') claim('power', undefined, v) }
  const go = (v = g.a) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); const x = q(v); if (x?.choices[0]?.port === 'attack') v.do({ do: 'answer', step: x.step, port: 'attack', value: x.choices[0].value }) }
  const rest = (v = g.a) => { for (let i = 0; q(v); i++) { assert.ok(i < 20, q(v)?.text); const x = q(v)!; if (x.cards) pick(x.cards.find(c => c.ok)!.front.name, v); else v.do({ do: 'answer', step: x.step, port: x.choices[0].port, value: x.choices[0].value }) } }
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  const harm = (n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10
  const hurt = (n: string, k: number, seat = 0) => { g.card(n, seat).counters.white = k }
  return { ...g, game, rules, pile, give, q, claim, pick, use, go, rest, pass, harm, hurt, flips: () => flips, hand: (seat = 0) => pile(HAND, seat) }
}

test('a benched Pokemon with damage counters is not chosen for the switch', t => {
  const g = match(t, ['Snatcher'], ['Plain', 'Next', 'Wet'], { a: ['Fire Energy'] }); g.hurt('Next', 1, 1); g.go()
  g.claim('yes'); assert.equal(g.slot('Wet', 1), 'active'); assert.equal(g.harm('Next'), 10); assert.equal(g.harm('Wet'), 20, 'the switch happens after the damage')
})

test('an ability can act at the end of the opposite turn, and shuffles only when damaged', t => {
  const g = match(t, ['Scattra', 'Next'], ['Plain'], { a: ['Fire Energy'] }, [], [false]); g.hurt('Scattra', 2); g.pass()
  assert.equal(g.flips(), 0, 'not at the end of its own turn'); assert.equal(g.data.turn.seat, 1)
  g.pass(g.b); assert.equal(g.flips(), 1); assert.ok(!g.card('Scattra')); const all = [...g.pile(g.rules.deck!, 0), ...g.hand(0)]; assert.ok(all.includes('Scattra')); assert.ok(all.includes('Fire Energy')); assert.equal(g.slot('Next'), 'active')
  const h = match(t, ['Scattra'], ['Plain'], {}, [], [true]); h.hurt('Scattra', 2); h.pass(); h.pass(h.b); assert.equal(h.flips(), 1); assert.ok(h.card('Scattra'), 'heads keeps it')
  const k = match(t, ['Scattra'], ['Plain']); k.pass(); k.pass(k.b); assert.equal(k.flips(), 0); assert.ok(k.card('Scattra'), 'nothing to do when undamaged')
})

test('a Stadium can double healing for either side', t => {
  const g = match(t, ['Mender'], ['Plain'], { a: ['Fire Energy'] }, ['Well']); g.hurt('Mender', 7); g.go(); assert.equal(g.harm('Mender', 0), 40)
  const h = match(t, ['Mender'], ['Plain'], { a: ['Fire Energy'] }, ['Well']); h.lay('Well'); h.hurt('Mender', 7); h.go(); assert.equal(h.harm('Mender', 0), 10)
  const k = match(t, ['Plain'], ['Mender'], { b: ['Fire Energy'] }, ['Well']); k.lay('Well'); k.hurt('Mender', 7, 1); k.pass(); k.go(k.b); assert.equal(k.harm('Mender'), 10, 'the opponent is healed too')
})

test('an attack grows when any matching Pokemon was healed this turn', t => {
  const g = match(t, ['Springy'], ['Plain'], { a: ['Water Energy'] }, [], [true]); g.hurt('Springy', 2); g.use('Springy'); g.go(); assert.equal(g.harm('Plain'), 120)
  const h = match(t, ['Springy'], ['Plain'], { a: ['Water Energy'] }); h.go(); assert.equal(h.harm('Plain'), 60, 'not healed')
  const k = match(t, ['Springy', 'Kindle'], ['Plain'], { a: ['Water Energy'] }); k.hurt('Kindle', 2); k.use('Kindle'); k.go(); assert.equal(k.harm('Plain'), 60, 'only a [W] Pokemon counts')
})

test('no healing applies to both sides, and doesn\'t stop moving counters', t => {
  const g = match(t, ['Mender', 'Block'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Mender', 5); g.go(); assert.equal(g.harm('Mender', 0), 50)
  const h = match(t, ['Plain', 'Block'], ['Mender'], { b: ['Fire Energy'] }); h.hurt('Mender', 5, 1); h.pass(); h.go(h.b); assert.equal(h.harm('Mender'), 50, 'the opponent cannot heal either')
  const m = match(t, ['Mover', 'Next', 'Wet', 'Block'], ['Plain']); m.hurt('Next', 2); m.use('Mover'); m.pick('Wet'); assert.deepEqual([m.harm('Next', 0), m.harm('Wet', 0)], [10, 10], 'counters may still be moved')
  const n = match(t, ['Mender', 'BlockIf'], ['Plain'], { a: ['Fire Energy'] }); n.hurt('Mender', 5); n.go(); assert.equal(n.harm('Mender', 0), 20, 'without the named Pokemon')
  const o = match(t, ['Mender', 'BlockIf', 'Anchor'], ['Plain'], { a: ['Fire Energy'] }); o.hurt('Mender', 5); o.go(); assert.equal(o.harm('Mender', 0), 50, 'with the named Pokemon')
})

test('a Stadium keeps counters off both benches, while bench damage still counts', t => {
  const g = match(t, ['Plain', 'Next'], ['Sower'], { b: ['Fire Energy'] }, ['Cage']); g.lay('Cage'); g.pass(); g.go(g.b); assert.equal(g.harm('Next', 0), 0); assert.match(g.lines(g.b).join(), /not affected/)
  const h = match(t, ['Plain', 'Next'], ['Sower'], { b: ['Fire Energy'] }); h.pass(); h.go(h.b); assert.equal(h.harm('Next', 0), 20)
  const k = match(t, ['Plain', 'Next'], ['Sower'], { b: ['Fire Energy'] }, ['Cage']); k.lay('Cage'); k.hurt('Next', 1, 0); k.pass(); k.go(k.b); assert.equal(k.harm('Next', 0), 10, 'an attack of the opponent is stopped too')
  const m = match(t, ['Plain', 'Next'], ['Sprayer'], { b: ['Fire Energy'] }, ['Cage']); m.lay('Cage'); m.pass(); m.go(m.b); assert.equal(m.harm('Next', 0), 20, 'damage from attacks is still taken')
  const n = match(t, ['Plain', 'Next'], ['Sprinkler'], {}, ['Cage']); n.lay('Cage'); n.pass(); n.use('Sprinkler', n.b, 1); n.pick('Next', n.b); assert.equal(n.harm('Next', 0), 0, 'an Ability is stopped as well')
})

test('an Ability can protect only the Bench, and only from Basic attackers, or stop counters and damage', t => {
  const b = match(t, ['Plain', 'Next'], ['Sower'], { b: ['Fire Energy'] }); b.pass(); b.go(b.b); assert.equal(b.harm('Next', 0), 20, 'without Veil')
  const h = match(t, ['Plain', 'Veil', 'Next'], ['Sower'], { b: ['Fire Energy'] }); h.pass(); h.go(h.b); h.pick('Next', h.b); assert.equal(h.harm('Next', 0), 0, 'Veil blocks counters from a Basic attacker')
  const k = match(t, ['Plain', 'Veil', 'Next'], ['SowerEvo'], { b: ['Fire Energy'] }); k.pass(); k.go(k.b); k.pick('Next', k.b); assert.equal(k.harm('Next', 0), 20, 'only Basic attackers are blocked')
  const m = match(t, ['Plain', 'Veil', 'Next'], ['Sprinkler']); m.pass(); m.use('Sprinkler', m.b, 1); m.pick('Next', m.b); assert.equal(m.harm('Next', 0), 10, 'Abilities are not blocked by Veil')
  const n = match(t, ['Plain', 'Next'], ['Sower'], { b: ['Fire Energy'] }); n.pass(); n.go(n.b); assert.equal(n.harm('Next', 0), 20, 'without Daunt')
  const o = match(t, ['Plain', 'Daunt', 'Next'], ['Sower'], { b: ['Fire Energy'] }); o.pass(); o.go(o.b); o.pick('Next', o.b); assert.equal(o.harm('Next', 0), 0)
  const p = match(t, ['Plain', 'Daunt', 'Next'], ['Sprayer'], { b: ['Fire Energy'] }); p.pass(); p.go(p.b); assert.equal(p.harm('Next', 0), 0, 'bench damage is prevented')
  const r = match(t, ['Plain', 'Next'], ['Sprayer'], { b: ['Fire Energy'] }); r.pass(); r.go(r.b); assert.equal(r.harm('Next', 0), 20)
})

test('counters are placed on the attacker for each named Pokemon in play', t => {
  const g = match(t, ['Packer', 'Aaa', 'Bbb'], ['Plain'], { b: ['Fire Energy'] }); g.pass(); g.go(g.b); assert.equal(g.harm('Plain'), 60)
  const h = match(t, ['Packer', 'Aaa', 'Ccc', 'Ccc'], ['Plain'], { b: ['Fire Energy'] }); h.pass(); h.go(h.b); assert.equal(h.harm('Plain'), 90)
  const k = match(t, ['Packer'], ['Plain'], { b: ['Fire Energy'] }); k.pass(); k.go(k.b); assert.equal(k.harm('Plain'), 0)
})

test('healing counts each named Energy card attached', t => {
  const g = match(t, ['Coral'], ['Plain'], { a: ['Cobalt Energy', 'Cobalt Energy'] }); g.hurt('Coral', 5); g.go(); assert.equal(g.harm('Coral', 0), 10)
  const h = match(t, ['Coral'], ['Plain'], { a: ['Cobalt Energy'] }); h.hurt('Coral', 5); h.go(); assert.equal(h.harm('Coral', 0), 30)
  const k = match(t, ['Coral'], ['Plain'], { a: ['Fire Energy', 'Fire Energy'] }); k.hurt('Coral', 5); k.go(); assert.equal(k.harm('Coral', 0), 50)
})

test('an Ability heals only if it has the basic Energy, and from itself', t => {
  const g = match(t, ['Glow'], ['Plain'], { a: ['Fire Energy'] }); g.hurt('Glow', 6); g.use('Glow'); assert.equal(g.harm('Glow', 0), 10)
  const h = match(t, ['Glow'], ['Plain'], { a: ['Water Energy'] }); h.hurt('Glow', 6); h.use('Glow'); assert.equal(h.harm('Glow', 0), 60)
})

test('counters are put on the Defending Pokemon by counting cards in the own discard pile, at most six', t => {
  const g = match(t, ['Dust'], ['Plain'], { a: ['Fire Energy'] }); g.give(['Plain', 'Next', 'Wet', 'Seed'], 0, g.rules.discard!); g.go(); assert.equal(g.harm('Plain'), 10 + 40)
  const h = match(t, ['Dust'], ['Plain'], { a: ['Fire Energy'] }); h.give(['Plain', 'Next', 'Wet', 'Seed', 'Plain', 'Next', 'Wet', 'Seed', 'Fire Energy'], 0, h.rules.discard!); h.go(); assert.equal(h.harm('Plain'), 10 + 60)
  const k = match(t, ['Dust'], ['Plain']); k.hurt('Plain', 1, 1); k.give(['Plain', 'Next'], 0, k.rules.discard!); k.go(); assert.equal(k.harm('Plain'), 10 + 10 + 20, 'only cards of the own discard pile count')
})

test('an attack may put counters on itself and then the same many on the defender', t => {
  const g = match(t, ['Song'], ['Plain']); g.go(); assert.deepEqual(g.q()!.choices.map(c => c.value), [0, 1, 2, 3]); g.claim('n', 2); assert.deepEqual([g.harm('Song', 0), g.harm('Plain')], [20, 20])
  const h = match(t, ['Song'], ['Plain']); h.go(); h.claim('n', 0); assert.deepEqual([h.harm('Song', 0), h.harm('Plain')], [0, 0])
  const k = match(t, ['Song'], ['Plain']); k.go(); k.claim('n', 3); assert.deepEqual([k.harm('Song', 0), k.harm('Plain')], [30, 30])
})

test('as many counters as wanted go on the attacker and the same many on the defender, up to its remaining HP', t => {
  const g = match(t, ['Ghosthead'], ['Plain']); g.hurt('Ghosthead', 3); g.go(); assert.deepEqual(g.q()!.choices.map(c => c.value), Array.from({ length: 18 }, (_, i) => i)); g.claim('n', 4); assert.deepEqual([g.harm('Ghosthead', 0), g.harm('Plain')], [70, 40])
  const h = match(t, ['Ghosthead'], ['Plain'], {}, [], []); h.hurt('Ghosthead', 16); h.go(); assert.deepEqual(h.q()!.choices.map(c => c.value), [0, 1, 2, 3, 4]); h.claim('n', 4); assert.deepEqual([h.harm('Ghosthead', 0), h.harm('Plain')], [200, 40])
})

test('an attack counts your damaged Pokemon before flipping a coin for more damage', t => {
  const g = match(t, ['Countdown', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy'] }, [], [true]); g.hurt('Countdown', 1); g.hurt('Wet', 2); g.go(); assert.equal(g.harm('Plain'), 70)
  const h = match(t, ['Countdown', 'Next', 'Wet'], ['Plain'], { a: ['Fire Energy'] }, [], [false]); h.hurt('Countdown', 1); h.hurt('Wet', 2); h.go(); assert.equal(h.harm('Plain'), 50)
  const k = match(t, ['Countdown', 'Next'], ['Plain'], { a: ['Fire Energy'] }); k.hurt('Plain', 1, 1); k.go(); assert.equal(k.harm('Plain'), 10 + 50, 'counters on the opponent are not counted')
})
