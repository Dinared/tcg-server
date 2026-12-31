import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const GUARD = 'Pokemon Power: Bench Guard. As long as this Pokemon is Benched, whenever 1 of your Benched Pokemon is damaged, you may do 10 of that damage to this Pokemon instead. (If more than 1 of your Benched Pokemon is damaged at the same time, you may use this power once for each of them.)'
const mon = (Text = '[C] Tap: 10 damage.', extra: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '120', Type: 'Fighting', Text, ...extra })
const CARDS: Record<string, Record<string, string>> = {
  Guardian: mon(GUARD), Front: mon(), Sitter: mon(),
  Sniper: mon('[C] Snipe: This attack does 30 damage to 1 of your opponent\'s Benched Pokemon. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'),
  'Fire Energy': { Stage: 'Energy' },
  Guard2: mon(GUARD), GuardLow: { ...mon(GUARD), HP: '10' }, Shield: mon('As long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks (both yours and your opponent\'s). | [C] Tap: 10 damage.'),
  Pebble: mon('[C] Pebble: This attack does 10 damage to 1 of your opponent\'s Benched Pokemon. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'),
  Hit: mon('[C] Hit: 10 damage.'), Mark: mon('[C] Mark: Put 2 damage counters on 1 of your opponent\'s Benched Pokemon.'),
  Quake: mon('[C] Quake: This attack does 10 damage to each of your Benched Pokemon.'),
  Zap: mon('Pokemon Power: Zap. Once during your turn (before your attack), this Pokemon does 10 damage to 1 of your opponent\'s Benched Pokemon. | [C] Tap: 10 damage.'),
  Sitter2: mon(), Sitter3: mon(), Ignore: mon('[C] Snipe: This attack does 30 damage to 1 of your opponent\'s Benched Pokemon. This attack\'s damage isn\'t affected by any effects on those Pokemon.'),
  Spray: mon("[C] Spray: This attack does 10 damage to each of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  GuardBig: mon(`${GUARD} | Ability: Pride. If this Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, put 2 damage counters on the Attacking Pokemon.`, { HP: '20' }),
  GuardHit: mon('Pokemon Power: Hit Guard. As long as this Pokemon is Benched, whenever 1 of your Benched Pokemon is damaged by an attack, you may do 10 of that damage to this Pokemon instead. | [C] Tap: 10 damage.'),
}
const game = (t: TestContext, anns: string[], bobs: string[]) => duel(t, CARDS, anns, bobs, { b: ['Fire Energy'] })
const match = (t: TestContext, anns: string[]) => duel(t, CARDS, anns, ['Sniper'], { b: ['Fire Energy'] })
const attack = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const q = g.q(g.b)!, c = q.choices.find(c => c.port === 'attack')!
  g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
const snipe = (g: ReturnType<typeof match>, target: string) => {
  attack(g)
  const q = g.q(g.b); if (!q?.cards) return
  const c = q.cards.find(c => c.ok && c.front.name === target)!
  assert.ok(c, `${target} can be chosen`); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] })
}
const answer = (g: ReturnType<typeof match>, yes: boolean) => {
  const q = g.q(g.a); assert.ok(q?.choices.some(c => c.port === (yes ? 'yes' : 'no')), 'the owner of the Benched Pokemon is asked')
  g.a.do({ do: 'answer', step: q!.step, port: yes ? 'yes' : 'no' })
}

test('a Benched Pokemon may move 10 of the attack damage to itself', t => {
  const g = match(t, ['Front', 'Guardian', 'Sitter']); snipe(g, 'Sitter'); answer(g, true)
  assert.equal(g.harm('Sitter', 0), 20, 'the damaged Benched Pokemon takes 10 less'); assert.equal(g.harm('Guardian', 0), 10, 'the Guardian takes 10')
  const h = match(t, ['Front', 'Guardian', 'Sitter']); snipe(h, 'Sitter'); answer(h, false)
  assert.equal(h.harm('Sitter', 0), 30); assert.equal(h.harm('Guardian', 0), 0)
})

test('it works only while the Guardian is Benched and only for another Benched Pokemon', t => {
  const g = match(t, ['Guardian', 'Front', 'Sitter']); snipe(g, 'Sitter')
  assert.ok(!g.q(g.a), 'nothing is asked while the Guardian is Active')
  assert.equal(g.harm('Sitter', 0), 30); assert.equal(g.harm('Guardian', 0), 0)
  const h = match(t, ['Front', 'Guardian']); snipe(h, 'Guardian')
  assert.ok(!h.q(h.a), 'a Guardian cannot redirect its own damage')
  assert.equal(h.harm('Guardian', 0), 30)
})

type Game = ReturnType<typeof game>
/** Bob uses an attack on a Benched Pokemon of Ann's, or on Ann's Active one, by the name given. */
const swing = (g: Game, name: string, target?: string, who: 0 | 1 = 1) => {
  const v = who ? g.b : g.a
  g.a.do({ do: 'turnto', by: 1 }); if (!who) g.b.do({ do: 'turnto', by: 1 })
  v.do({ do: 'allow' }); v.do({ do: 'attack' })
  const q = g.q(v); const c = q?.choices.find(c => c.port === 'attack'); if (c) v.do({ do: 'answer', step: q!.step, port: c.port, value: c.value })
  const p = g.q(v); if (target && p?.cards) { const t = p.cards.find(c => c.ok && c.front.name === target)!; assert.ok(t, `${target} can be chosen`); v.do({ do: 'answer', step: p.step, port: 'pick', ids: [t.id] }) }
}
/** Bob uses the Power of a Pokemon of his, and picks the Benched Pokemon of Ann's that it damages. */
const power = (g: Game, name: string, target: string) => {
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'ability', id: g.card(name, 1).id }); const q = g.q(g.b)
  if (q?.choices.some(c => c.port === 'power')) g.b.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
  const p = g.q(g.b); if (p?.cards) { const t = p.cards.find(c => c.ok && c.front.name === target)!; assert.ok(t, `${target} can be chosen`); g.b.do({ do: 'answer', step: p.step, port: 'pick', ids: [t.id] }) }
}
const yes = (g: Game) => { const q = g.q(g.a); assert.ok(q?.choices.some(c => c.port === 'yes'), 'Ann is asked'); g.a.do({ do: 'answer', step: q!.step, port: 'yes' }) }
const guards = (g: Game) => g.harm('Guardian', 0) + g.harm('Guard2', 0)

test('two guards cannot both move the same 10 damage', t => {
  const g = game(t, ['Front', 'Guardian', 'Guard2', 'Sitter'], ['Pebble'])
  swing(g, 'Pebble', 'Sitter')
  yes(g)
  assert.ok(!g.q(g.a), 'the second guard is not asked, nothing is left to move')
  assert.equal(guards(g), 10, 'only 10 of the damage goes to the guards'); assert.equal(g.harm('Sitter', 0), 0)
})

test('with 20 damage two guards may each take 10', t => {
  const g = game(t, ['Front', 'Guardian', 'Guard2', 'Sitter'], ['Sniper'])
  swing(g, 'Sniper', 'Sitter'); yes(g); yes(g)
  assert.equal(guards(g), 20); assert.equal(g.harm('Sitter', 0), 10)
})

test('a Benched Pokemon that prevents attack damage does not ask for a redirect', t => {
  const g = game(t, ['Front', 'Guardian', 'Shield'], ['Sniper'])
  swing(g, 'Sniper', 'Shield')
  assert.ok(!g.q(g.a), 'nothing is asked when no damage comes'); assert.equal(g.harm('Shield', 0), 0); assert.equal(g.harm('Guardian', 0), 0)
})

test('the question names the damaged Pokemon', t => {
  const g = game(t, ['Front', 'Guardian', 'Sitter'], ['Sniper'])
  swing(g, 'Sniper', 'Sitter')
  const q = g.q(g.a); assert.ok(q?.hint?.includes('Sitter') && q.hint.includes('Guardian'), `the question names both: ${q?.hint}`)
})

test('a Power that does damage to a Benched Pokemon can be redirected', t => {
  const g = game(t, ['Front', 'Guardian', 'Sitter'], ['Zap'])
  power(g, 'Zap', 'Sitter'); yes(g)
  assert.equal(g.harm('Sitter', 0), 0); assert.equal(g.harm('Guardian', 0), 10)
})

test('an ability worded "by an attack" does not react to a Power', t => {
  const g = game(t, ['Front', 'GuardHit', 'Sitter'], ['Zap'])
  power(g, 'Zap', 'Sitter')
  assert.ok(!g.q(g.a), 'nothing is asked'); assert.equal(g.harm('Sitter', 0), 10)
})

test('damage counters do not trigger a redirect', t => {
  const g = game(t, ['Front', 'Guardian', 'Sitter'], ['Mark'])
  swing(g, 'Mark', 'Sitter')
  assert.ok(!g.q(g.a)); assert.equal(g.harm('Sitter', 0), 20); assert.equal(g.harm('Guardian', 0), 0)
})

test('an attack on the Active Pokemon does not trigger a redirect', t => {
  const g = game(t, ['Front', 'Guardian', 'Sitter'], ['Hit'])
  swing(g, 'Hit')
  assert.ok(!g.q(g.a)); assert.equal(g.harm('Front', 0), 10); assert.equal(g.harm('Guardian', 0), 0)
})

test('your own attack on your Bench can be redirected, and each damaged Pokemon asks once', t => {
  const g = game(t, ['Quake', 'Guardian', 'Sitter'], ['Hit'])
  swing(g, 'Quake', undefined, 0)
  yes(g)
  assert.ok(!g.q(g.a), 'the Guardian is not asked for its own damage')
  assert.equal(g.harm('Sitter', 0), 0); assert.equal(g.harm('Guardian', 0), 20)
})

test('a Guardian Knocked Out by the moved damage is not asked again', t => {
  const g = game(t, ['Front', 'GuardLow', 'Sitter'], ['Sniper'])
  swing(g, 'Sniper', 'Sitter'); yes(g)
  const k = g.q(g.a); assert.ok(k?.choices.some(c => c.port === 'out'), 'the guard with no HP left is asked whether it is Knocked Out, as any Pokemon is')
  g.a.do({ do: 'answer', step: k!.step, port: 'out' })
  assert.ok(!g.q(g.a), 'no further question from the Knocked Out guard'); assert.equal(g.harm('Sitter', 0), 20)
})

test('an attack whose damage ignores the effects on the Benched Pokemon is not redirected', t => {
  const g = game(t, ['Front', 'Guardian', 'Sitter'], ['Ignore'])
  swing(g, 'Ignore', 'Sitter')
  assert.ok(!g.q(g.a), 'nothing is asked: the damage is not affected by the guard'); assert.equal(g.harm('Sitter', 0), 30); assert.equal(g.harm('Guardian', 0), 0)
})

test('a guard with 10 HP left is asked for each of three Benched Pokemon in one attack, and is Knocked Out only after', t => {
  const g = game(t, ['Front', 'GuardBig', 'Sitter', 'Sitter2', 'Sitter3'], ['Spray'])
  swing(g, 'Spray')
  const order: string[] = []
  for (let i = 0; i < 8; i++) {
    const q = g.q(g.a); if (!q) break
    if (q.choices.some(c => c.port === 'yes')) { order.push(q.hint!); g.a.do({ do: 'answer', step: q.step, port: 'yes' }) }
    else { order.push(q.title!); assert.equal(g.harm('GuardBig', 0), 40, 'it took 10 of its own and all 30, though it can bear 20'); g.a.do({ do: 'answer', step: q.step, port: 'out' }) }
  }
  assert.deepEqual(order.map(o => /^Do 10/.test(o) ? 'redirect' : 'knock out'), ['redirect', 'redirect', 'redirect', 'knock out'], 'three redirects, then the Knock Out once')
  assert.equal(g.harm('Sitter', 0), 0); assert.equal(g.harm('Sitter2', 0), 0); assert.equal(g.harm('Sitter3', 0), 0)
  assert.equal(g.harm('Spray', 1), 20, 'the Pride of the guard works once, for the Knock Out')
  assert.ok(!g.q(g.a), 'nothing more is asked')
})
