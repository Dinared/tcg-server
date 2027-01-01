import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FALLBACK, type BattleAction } from '../shared/battle.ts'
import type { ActionCue } from '../shared/messages.ts'
import type { CardRoom as Room } from '../server/modes/card.ts'
import { snapOf } from '../server/game.ts'
import { type Cards, driven, mon } from './driven.ts'
import { Viewer } from './room.ts'

/** The actions and cues in the messages a viewer has taken so far. */
const actsOf = (v: Viewer): BattleAction[] => v.take().flatMap(m => (m.t === 'state' && m.actions ? m.actions : []))
const cuesOf = (v: Viewer): ActionCue[] => v.take().flatMap(m => (m.t === 'state' && m.cue ? [m.cue] : []))
/** The same, but the messages stay where they are. */
const actsIn = (v: Viewer): BattleAction[] => v.got.flatMap(m => (m.t === 'state' && m.actions ? m.actions : []))

const Trainer = (Text: string, Stage = 'Trainer - Supporter') => ({ Stage, Text })
const CARDS: Cards = {
  UNB_177: Trainer("Your opponent's Active Pokemon is now Confused and Poisoned. | You may play only 1 Supporter card during your turn (before your attack)."),
  RCL_002: mon('Ability: Adaptive Evolution. This Pokemon can evolve during your first turn or the turn you play it. | [C][C] Ram: 20 damage.', { Stage: 'Stage 1 - RCL_001' }),
  RCL_001: mon('Ability: Adaptive Evolution. This Pokemon can evolve during your first turn or the turn you play it. | [C] Gnaw: 10 damage.'),
  FST_003: mon('Ability: Tricolored Scales. When you play this Pokemon from your hand to evolve 1 of your Pokemon during your turn, you may make your opponent\'s Active Pokemon Burned, Confused, and Poisoned. | [G][C] Gust: 90 damage.', { Stage: 'Stage 1 - FST_002' }),
  FST_002: mon('[C] Tackle: 10 damage.'),
  UNB_011: mon("[C] Assassin Flight: You can use this attack only if your opponent's Active Pokemon is affected by a Special Condition. This attack does 90 damage to 1 of your opponent's Benched Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) | [G] Poison Powder: 30 damage. Your opponent's Active Pokemon is now Poisoned.", { Type: 'Grass' }),
  SIT_002: mon('[G] Miracle Powder: 30 damage. Flip a coin. If heads, choose a Special Condition. Your opponent\'s Active Pokemon is now affected by that Special Condition. | [G][C] Gust: 70 damage.', { Type: 'Grass' }),
  SSH_183: Trainer('Switch your Active Pokemon with 1 of your Benched Pokemon. | You may play only 1 Supporter card during your turn.', 'Trainer - Item'),
  LOT_187: Trainer('Search your deck for a Basic [G] Pokemon or a [G] Energy card, reveal it, and put it into your hand. Then, shuffle your deck.', 'Trainer - Item'),
  Burner: mon('[C] Tackle: 10 damage.'),
  Spark: mon('[C] Sizzle: 10 damage.'),
  Wall: mon('[C] Tackle: 10 damage.', { Type: 'Water' }),
  Slab: mon('As long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks.', { Type: 'Metal' }),
  Frail: mon('', { Type: 'Grass', HP: '10' }),
  Healer: mon('[C] Tackle: 10 damage. Heal 30 damage from this Pokemon.'),
  Curer: mon('[C] Tackle: 10 damage. Remove all Special Conditions from this Pokemon.'),
  Zero: mon('[C] Tackle: 0 damage.'),
  TEU_025: mon('[C] Tackle: 20 damage. This Pokemon also does 20 damage to itself.', { HP: '30' }),
  Furnace: mon('[C] Tackle: 10 damage. Discard 2 [R] Energy attached to this Pokemon.'),
  Host: mon('[C] Tackle: 10 damage.'),
  Grown: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Host' }),
  Dark: mon('[C] Tackle: 10 damage.', { Type: 'Darkness' }),
  Dark2: mon('[C] Tackle: 10 damage.', { Type: 'Darkness' }),
  // The printing-only effect of a card that cures conditions where it is attached: TWM_143 was the earlier fixture, now PAL_193 is real too.
  TWM_143: { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides [C] Energy. The Pokemon this card is attached to recovers from all Special Conditions and can't be affected by any Special Conditions." },
  PAL_193: { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides [C] Energy. The Pokemon this card is attached to recovers from all Special Conditions and can't be affected by any Special Conditions." },
  'Fire Energy': { Stage: 'Energy - Basic', Text: '' }, 'Grass Energy': { Stage: 'Energy - Basic', Text: '' }, 'Darkness Energy': { Stage: 'Energy - Basic', Text: '' },
}

/** Two players and a spectator, who see the same table. */
const three = (g: { a: Viewer; b: Viewer; room: Room }) => ({ a: g.a, b: g.b, s: new Viewer(g.room, null, null, true) })
/** The poison counter of this game, which is how a card says it is Poisoned. */
const POISON = (g: { room: Room }) => g.room.game.rules.ours!.texts!.poisoned as string
const kinds = (x: BattleAction) => x.outcomes.map(q => (q.what === 'condition' ? q.which : q.what))
/** One completed action, the same for both players and the spectator. `g` keeps the messages until they are taken. */
const oneForAll = (g: { a: Viewer; b: Viewer; s: Viewer }): BattleAction => {
  const a = actsOf(g.a), b = actsOf(g.b), s = actsOf(g.s)
  assert.equal(a.length, 1, 'one action for Ann')
  assert.equal(b.length, 1, 'one action for Bob')
  assert.equal(s.length, 1, 'one action for the spectator')
  assert.deepEqual(b, a, 'Bob sees the same action')
  assert.deepEqual(s, a, 'the spectator sees the same action')
  return a[0]!
}

test("Koga's Trap is one action for both players and a spectator, with no cue for the play", t => {
  const g = driven(CARDS)(t, ['Burner'], ['Wall'], { a: ['Fire Energy'], hand: ['UNB_177'] }), { a, b, s } = three(g)
  cuesOf(a); cuesOf(b); cuesOf(s)
  g.play('UNB_177'); g.settle()
  const [x] = actsOf(a)
  assert.equal(x.key, 'UNB_177'); assert.equal(x.seat, 0)
  assert.deepEqual(actsOf(b), [x], 'Bob sees the same action')
  assert.deepEqual(actsOf(s), [x], 'the spectator too')
  assert.deepEqual(kinds(x), ['confused', 'poisoned'])
  assert.deepEqual(x.cue, { id: x.source.at === 'zone' ? '' : x.source.id, kind: 'play', name: 'UNB_177', title: 'UNB_177', text: "Your opponent's Active Pokemon is now Confused and Poisoned." } as ActionCue)
  assert.deepEqual(cuesOf(a), [], 'no ordinary cue for the play')
})
test("Koga's Trap is one action even when the Trainer is already in the discard pile, and each one has its own id", t => {
  const g = driven(CARDS)(t, ['Burner'], ['Wall'], { a: ['Fire Energy'], hand: ['UNB_177', 'UNB_177'] }), { a, b } = three(g)
  cuesOf(a); cuesOf(b)
  g.play('UNB_177'); g.settle(); const [x] = actsOf(a)
  assert.equal(g.pile('Discard', 0).includes('UNB_177'), true, 'the Trainer went to the discard pile')
  a.do({ do: 'allow' }); g.play('UNB_177'); g.settle(); const [y] = actsOf(a)
  assert.notEqual(x.id, y.id); assert.deepEqual(actsOf(b).map(q => q.id), [x.id, y.id])
})
test('Ram is an action with the hit it did, and Tackle is one too', t => {
  const g = driven(CARDS)(t, ['RCL_002'], ['Wall'], { a: ['Fire Energy', 'Fire Energy'] }), { a, b, s } = three(g)
  cuesOf(a); cuesOf(b); cuesOf(s)
  g.attack('Ram'); g.settle()
  const [x] = actsOf(a)
  assert.equal(x.key, 'RCL_002/Ram'); assert.equal(x.cue.kind, 'attack'); assert.equal(x.cue.cost, '[C][C]')
  assert.deepEqual(x.outcomes.map(q => (q.what === 'hit' ? [q.what, q.damage] : q.what)), [['hit', 20]])
  assert.deepEqual(actsOf(b), [x]); assert.deepEqual(actsOf(s), [x])
  assert.deepEqual(cuesOf(a), [])
  const g2 = driven(CARDS)(t, ['Burner'], ['Wall'], { a: ['Fire Energy'] }), c = three(g2)
  cuesOf(c.a); g2.attack('Tackle'); g2.settle()
  const [y] = actsOf(c.a)
  assert.deepEqual([y.key, y.outcomes.map(q => (q.what === 'hit' ? q.damage : 0))], ['Tackle', [10]])
})
test('a Tackle whose Confusion check fails is missed, and nothing is hit', t => {
  const g = driven(CARDS)(t, ['Burner'], ['Wall'], { a: ['Fire Energy'], coins: [false] }), { a, b } = three(g)
  g.card('Burner').turn = 2; cuesOf(a); cuesOf(b)
  g.attack('Tackle'); g.settle()
  const [x] = actsOf(a)
  assert.deepEqual([x.key, x.missed, x.outcomes], ['Tackle', true, []])
  assert.deepEqual(actsOf(b), [x])
})
test('Assassin Flight records the chosen Bench card, and is sent only after the answer', t => {
  const g = driven(CARDS)(t, ['UNB_011'], ['Wall', 'Slab', 'Frail'], { a: ['Grass Energy'] }), { a, b } = three(g)
  cuesOf(a); cuesOf(b)
  g.card('Wall', 1).counters[POISON(g)] = 1; const frail = g.card('Frail', 1), at = { x: frail.x, z: frail.z }
  g.attack('Assassin Flight')
  assert.deepEqual(actsIn(a), [], 'nothing while the question is open'); assert.deepEqual(actsIn(b), [])
  g.settle(() => ['Frail']); const [x] = actsOf(a)
  assert.equal(x.key, 'UNB_011/Assassin Flight')
  const [hit] = x.outcomes
  assert.equal(hit.what, 'hit')
  if (hit.what !== 'hit' || hit.target.at !== 'card') return assert.fail('a card was hit')
  assert.deepEqual([hit.target.id, hit.target.seat, hit.target.x, hit.target.z, hit.damage], [frail.id, 1, at.x, at.z, 90], 'the chosen Bench card, where it was, and the damage')
  assert.deepEqual(actsOf(b), [x])
})
test('Miracle Powder has the condition it chose on heads, and none on tails, with the damage either way', t => {
  const g = driven(CARDS)(t, ['SIT_002'], ['Wall'], { a: ['Grass Energy'], coins: [true] }), { a } = three(g)
  cuesOf(a); g.attack('Miracle Powder')
  const q = g.q(a)!; a.do({ do: 'answer', step: q.step, port: 'special', value: q.choices.findIndex(c => c.label === 'Poisoned') })
  g.settle(); const [x] = actsOf(a)
  assert.deepEqual(kinds(x), ['hit', 'poisoned'])
  assert.equal(x.outcomes[1].what, 'condition')
  const h = driven(CARDS)(t, ['SIT_002'], ['Wall'], { a: ['Grass Energy'], coins: [false] }), { a: tails } = three(h)
  cuesOf(tails); h.attack('Miracle Powder'); h.settle(); const [y] = actsOf(tails)
  assert.deepEqual(kinds(y), ['hit'])
  assert.deepEqual(y.outcomes.map(q => (q.what === 'hit' ? q.damage : null)), [30])
})
test('a hit that is prevented says so, with no damage', t => {
  const g = driven(CARDS)(t, ['UNB_011'], ['Wall', 'Slab', 'Frail'], { a: ['Grass Energy'] }), { a } = three(g)
  cuesOf(a); g.card('Wall', 1).counters[POISON(g)] = 1
  g.attack('Assassin Flight'); g.settle(() => ['Slab']); const [x] = actsOf(a)
  assert.deepEqual(x.outcomes.map(q => (q.what === 'hit' ? [q.damage, q.prevented] : q.what)), [[0, true]])
})
test('Switch has the places from before the exchange', t => {
  const g = driven(CARDS)(t, ['Burner', 'Slab'], ['Wall'], { hand: ['SSH_183'] }), { a, b, s } = three(g)
  cuesOf(a); cuesOf(b)
  const active = g.card('Burner'), bench = g.card('Slab'), was = [{ x: active.x, z: active.z }, { x: bench.x, z: bench.z }]
  g.play('SSH_183'); g.settle(() => ['Slab']); const x = oneForAll({ a, b, s })
  assert.equal(x.key, 'SSH_183')
  const [o] = x.outcomes
  assert.equal(o.what, 'switch')
  if (o.what !== 'switch' || o.from.at !== 'card' || o.to.at !== 'card') return assert.fail('two cards')
  assert.deepEqual([o.from.x, o.from.z, o.to.x, o.to.z], [was[0].x, was[0].z, was[1].x, was[1].z])
})
test('a search of a private deck shows opponents the count, and no ids', t => {
  const g = driven(CARDS)(t, ['Burner'], ['Wall'], { deck: ['Frail'], hand: ['LOT_187'] }), { a, b } = three(g)
  cuesOf(a); cuesOf(b); const id = g.room.game.cards().find(c => g.room.game.data.prints[c.print].name === 'Frail')!.id
  g.play('LOT_187'); g.settle(); const [x] = actsOf(a)
  assert.deepEqual(x.outcomes.map(q => (q.what === 'cards' ? q.n : q.what)), [1])
  const [y] = actsOf(b)
  assert.ok(!JSON.stringify(y).includes(id), 'no ids of cards that are not on the table')
  assert.deepEqual(y.outcomes.map(q => (q.what === 'cards' ? q.n : q.what)), [1])
})
test('an attack without a key reuses the fallback action and carries its cue', t => {
  const g = driven(CARDS)(t, ['Spark'], ['Wall'], { a: ['Fire Energy'] }), { a, b } = three(g)
  cuesOf(a); cuesOf(b); g.attack('Sizzle'); g.settle()
  const [x] = actsIn(a)
  assert.equal(x.key, FALLBACK)
  assert.deepEqual([x.cue.kind, x.cue.title], ['attack', 'Sizzle'])
  const [y] = actsIn(b)
  assert.equal(y.key, FALLBACK)
  assert.deepEqual([y.cue.kind, y.cue.title], ['attack', 'Sizzle'])
  assert.deepEqual(cuesOf(a), [], 'the cue is part of the action, not repeated')
})
test('Adaptive Evolution is an ability of its own on the evolved card, and no play', t => {
  const g = driven(CARDS)(t, ['RCL_001'], ['Wall'], { hand: ['RCL_002'] }), { a, b } = three(g)
  g.card('RCL_001').since = g.data.turn.n; cuesOf(a); cuesOf(b)
  a.do({ do: 'evolve', id: a.hand().find(c => c.front.name === 'RCL_002')!.id, on: g.card('RCL_001').id }); g.settle()
  const [x] = actsOf(a)
  assert.deepEqual([x.key, x.cue.kind, x.cue.name, x.outcomes], ['RCL_001/Adaptive Evolution', 'ability', 'RCL_002', []])
  assert.deepEqual(cuesOf(a), [], 'no play cue')
  assert.deepEqual(actsOf(b), [x])
})
test('an evolution on a later turn is an ordinary play, also onto a card with Adaptive Evolution', t => {
  const g = driven(CARDS)(t, ['RCL_001'], ['Wall'], { hand: ['RCL_002'] }), { a } = g; g.card('RCL_001').since = 1; cuesOf(a)
  a.do({ do: 'evolve', id: a.hand().find(c => c.front.name === 'RCL_002')!.id, on: g.card('RCL_001').id })
  const msgs = a.take(); assert.deepEqual(msgs.flatMap(m => (m.t === 'state' && m.actions) || []), []); assert.ok(msgs.some(m => m.t === 'state' && m.cue?.kind === 'play'))
})
test('Professor\'s Research discards face up and draws unseen', t => {
  const g = driven({ ...CARDS, SSH_178: Trainer('Discard your hand and draw 7 cards. | You may play only 1 Supporter card during your turn.') })(t, ['Burner'], ['Wall'], { hand: ['SSH_178', 'Spark'], deck: Array(8).fill('Frail') }), { a, b } = g; actsOf(b); g.play('SSH_178')
  const [x] = actsOf(b); assert.deepEqual(x.outcomes.map(q => q.what === 'cards' && [q.n, q.fronts?.map(f => f.name)]), [[1, ['Spark']], [7, undefined]])
  assert.equal(actsOf(a).length, 1)
})
test('Ordinary Rod and a Stadium are told as well', t => {
  const ROD = Trainer('Choose 1 or both: - Shuffle up to 2 Pokemon from your discard pile into your deck. - Shuffle up to 2 basic Energy cards from your discard pile into your deck.', 'Trainer - Item')
  const g = driven({ ...CARDS, SSH_171: ROD })(t, ['Burner'], ['Wall'], { hand: ['SSH_171'], deck: ['Wall', 'Slab'], discard: ['Frail', 'Spark'] }), { a } = g; actsOf(a); g.play('SSH_171'); g.settle()
  const [x] = actsOf(a); assert.equal(x.key, 'SSH_171'); assert.ok(x.outcomes.every(q => q.what === 'cards'))
  const field = Trainer("Once during each player's turn, that player may search their deck for an Evolution [G] Pokemon, reveal it, and put it into their hand. Then, that player shuffles their deck.", 'Trainer - Stadium')
  const h = driven({ ...CARDS, RCL_170: field, Moth: mon('', { Type: 'Grass', Stage: 'Stage 1 - Frail' }) })(t, ['Burner'], ['Wall'], { hand: ['RCL_170'], deck: ['Moth', 'Slab'] })
  h.lay('RCL_170'); actsOf(h.a); h.a.do({ do: 'ability', id: h.room.game.cards().find(c => h.data.prints[c.print].name === 'RCL_170')!.id }); h.settle(() => ['Moth']); const [y] = actsOf(h.a); assert.equal(y.key, 'RCL_170'); assert.equal(y.source.at, 'zone')
  assert.ok(y.outcomes.some(q => q.what === 'cards' && q.fronts?.[0].name === 'Moth'))
})
test('Tricolored Scales is an action once it is accepted, and the evolution keeps its cue', t => {
  const g = driven(CARDS)(t, ['FST_002'], ['Wall'], { hand: ['FST_003'] }), { a } = three(g)
  g.card('FST_002').since = 1; cuesOf(a)
  a.do({ do: 'evolve', id: a.hand().find(c => c.front.name === 'FST_003')!.id, on: g.card('FST_002').id })
  g.settle(() => 'yes'); const msgs = a.take(), [x] = msgs.flatMap(m => (m.t === 'state' && m.actions ? m.actions : [])), cues = msgs.flatMap(m => (m.t === 'state' && m.cue ? [m.cue] : []))
  assert.equal(x.key, 'FST_003/Tricolored Scales'); assert.deepEqual(kinds(x), ['burned', 'confused', 'poisoned'])
  assert.ok(cues.some(c => c.kind === 'play' && c.name === 'FST_003'))
})
test('Tricolored Scales declined is no action', t => {
  const g = driven(CARDS)(t, ['FST_002'], ['Wall'], { hand: ['FST_003'] }), { a } = three(g)
  g.card('FST_002').since = 1; cuesOf(a)
  a.do({ do: 'evolve', id: a.hand().find(c => c.front.name === 'FST_003')!.id, on: g.card('FST_002').id })
  g.settle(() => 'no'); assert.deepEqual(actsOf(a), [])
})
test('a hidden player is not shown what they did, nor is a face-down card', t => {
  const g = driven(CARDS)(t, ['Burner'], ['Wall'], {}), { game } = g.room
  const card = g.card('Burner'), front = () => ({ url: '', name: '', text: '' })
  const draft = () => ({ id: 'x', key: 'Tackle' as const, seat: 0, cue: { id: card.id, kind: 'attack' as const, name: 'Burner', text: '' }, source: snapOf(card), outcomes: [] })
  const seen = () => [0, 1, null].map(v => game.actionsFor(v, { log: [], moved: [], actions: [draft()] }, front).length)
  assert.deepEqual(seen(), [1, 1, 1])
  game.data.seats[0].hidden = true
  assert.deepEqual(seen(), [1, 0, 0], 'the owner still sees it')
  game.data.seats[0].hidden = false; card.up = false
  assert.deepEqual(seen(), [0, 0, 0], 'a face-down source is left out')
})
test('no actions are sent after a reconnect or after saving and loading', t => {
  const g = driven(CARDS)(t, ['Burner'], ['Wall'], { hand: ['UNB_177'] }), { a } = three(g)
  cuesOf(a); g.play('UNB_177'); g.settle(); assert.equal(actsOf(a).length, 1)
  const back = new Viewer(g.room, null, a.key); assert.deepEqual(actsIn(back), [], 'a reconnect is a full state')
  const again = g.again(), fresh = new Viewer(again, null, null, true); assert.deepEqual(actsIn(fresh), [])
})
test('an effect that is saved while its question is open gives exactly one action when it is resumed', t => {
  const g = driven(CARDS)(t, ['UNB_011'], ['Wall', 'Slab', 'Frail'], { a: ['Grass Energy'] }), { a, b } = three(g)
  g.card('Wall', 1).counters[POISON(g)] = 1; cuesOf(a); cuesOf(b)
  g.attack('Assassin Flight'); assert.ok(g.q(a))
  const room = g.again(), a2 = new Viewer(room, null, a.key), b2 = new Viewer(room, null, b.key)
  const q = a2.got.findLast(m => m.t === 'asked')
  assert.ok(q && q.t === 'asked' && q.asked?.question, 'the question is asked again')
  const pick = q.asked!.question!, frail = pick.cards!.find(c => c.ok && c.front.name === 'Frail')!
  a2.do({ do: 'answer', step: pick.step, port: 'pick', ids: [frail.id] })
  assert.equal(actsOf(a2).length, 1, 'one action for the player'); assert.equal(actsOf(b2).length, 1, 'and for Bob')
})
test('recovery records actual healing, and a cure without healing, in the action that caused it', t => {
  const g = driven(CARDS)(t, ['Healer'], ['Wall'], { a: ['Fire Energy'] }), { a, b, s } = three(g)
  const healer = g.card('Healer'); healer.counters.white = 2; cuesOf(a); cuesOf(b); cuesOf(s)
  g.attack('Tackle'); g.settle()
  const x = oneForAll({ a, b, s })
  assert.equal(x.key, 'Tackle')
  assert.deepEqual(x.outcomes.map(o => (o.what === 'hit' ? ['hit', o.damage] : o.what)), [['hit', 10], 'recovery'], 'hit then recovery in one action')
  const rec = x.outcomes[1]
  if (rec.what !== 'recovery' || rec.target.at !== 'card') return assert.fail('recovery of a card')
  assert.deepEqual([rec.target.id, rec.target.seat, rec.healed, rec.cured], [healer.id, 0, 20, []], 'the 30 healed only 20 that was there')
  assert.deepEqual(cuesOf(a), [], 'no duplicate close look beside the action')

  const h = driven(CARDS)(t, ['Curer'], ['Wall'], { a: ['Fire Energy'] }), { a: a2, b: b2, s: s2 } = three(h)
  const curer = h.card('Curer'); curer.counters[POISON(h)] = 1
  h.attack('Tackle'); h.settle()
  const y = oneForAll({ a: a2, b: b2, s: s2 })
  assert.deepEqual(y.outcomes.map(o => (o.what === 'hit' ? ['hit', o.damage] : o.what)), [['hit', 10], 'recovery'])
  const cure = y.outcomes[1]
  if (cure.what !== 'recovery' || cure.target.at !== 'card') return assert.fail('a cure of a card')
  assert.deepEqual([cure.target.id, cure.healed, cure.cured], [curer.id, 0, ['poisoned']], 'a cure without healing')
})
test('a canceled optional choice records nothing, and an empty search is still one neutral action', t => {
  const MAY = Trainer('You may heal 30 damage from 1 of your Pokemon.')
  const g = driven({ ...CARDS, SSH_165: MAY })(t, ['Host'], ['Wall'], { hand: ['SSH_165'] }), { a, b, s } = three(g)
  g.card('Host').counters.white = 2; g.play('SSH_165')
  const q = g.q(a)!; assert.equal(q.choices.find(c => c.port === 'no')?.label, 'No')
  assert.deepEqual(actsIn(a), [], 'nothing while the question is open'); assert.deepEqual(actsIn(b), []); assert.deepEqual(actsIn(s), [])
  g.settle(() => 'no')
  const x = oneForAll({ a, b, s })
  assert.deepEqual(x.outcomes, [], 'a resolved card with no visible result')
  assert.equal(g.card('Host').counters.white, 2, 'not healed')

  const h = driven(CARDS)(t, ['Host'], ['Wall'], { hand: ['LOT_187'], deck: ['Wall', 'Wall'] }), { a: a2, b: b2, s: s2 } = three(h)
  const hidden = h.data.seats[0].piles[h.room.game.rules.deck][0]!.id
  h.play('LOT_187'); h.settle()
  const y = oneForAll({ a: a2, b: b2, s: s2 })
  assert.equal(y.key, 'LOT_187'); assert.deepEqual(y.outcomes, [], 'an empty search has no cards outcome')
  assert.ok(!JSON.stringify(y).includes(hidden), 'no id of a card left in the deck')
})
test('attachments are grouped per host in resolution order, and several hosts each get theirs', t => {
  const ATTACH_ONE = Trainer('Search your deck for up to 2 Basic Energy cards and attach them to 1 of your Pokemon. Then, shuffle your deck.')
  const g = driven({ ...CARDS, SSH_165: ATTACH_ONE })(t, ['Burner'], ['Wall'], { hand: ['SSH_165'], deck: ['Fire Energy', 'Grass Energy'] }), { a, b, s } = three(g)
  const host = g.card('Burner'); g.play('SSH_165')
  const q = g.q(a)!; assert.deepEqual(actsIn(b), []); assert.deepEqual(actsIn(s), [])
  const picks = q.cards!.filter(c => c.ok), grass = picks.find(c => c.front.name === 'Grass Energy')!, fire = picks.find(c => c.front.name === 'Fire Energy')!
  a.do({ do: 'answer', step: q.step, port: 'pick', ids: [grass.id, fire.id] }); g.settle()
  const x = oneForAll({ a, b, s })
  assert.deepEqual(x.outcomes.map(o => o.what), ['attach'], 'one group, no separate pile transfer')
  const group = x.outcomes[0]
  if (group.what !== 'attach' || group.host.at !== 'card' || group.from?.at !== 'zone') return assert.fail('an attachment to a host from a pile')
  assert.equal(group.host.id, host.id)
  assert.deepEqual([group.n, group.from.zone, group.from.seat], [2, 'Deck', 0])
  assert.deepEqual(group.cards.map(c => (c.at === 'card' ? c.front.name : '')), ['Grass Energy', 'Fire Energy'], 'in the order they resolved')
  assert.equal(new Set(group.cards.map(c => (c.at === 'card' ? c.id : ''))).size, 2)

  const ATTACH_MANY = Trainer('Choose up to 2 of your [D] Pokemon. For each of those Pokemon, search your deck for a Basic [D] Energy card and attach it to that Pokemon. Then, shuffle your deck.')
  const h = driven({ ...CARDS, SSH_165: ATTACH_MANY })(t, ['Dark', 'Dark2'], ['Wall'], { hand: ['SSH_165'], deck: ['Darkness Energy', 'Darkness Energy'] }), { a: a2, b: b2, s: s2 } = three(h)
  const dark = h.card('Dark'), dark2 = h.card('Dark2'); h.play('SSH_165')
  const pick = h.q(a2)!
  a2.do({ do: 'answer', step: pick.step, port: 'pick', ids: pick.cards!.filter(c => c.ok).map(c => c.id) }); h.settle()
  const y = oneForAll({ a: a2, b: b2, s: s2 })
  assert.deepEqual(y.outcomes.map(o => o.what), ['attach', 'attach'], 'one outcome for each host, in order')
  const hosts = y.outcomes.map(o => (o.what === 'attach' && o.host.at === 'card' ? o.host.id : ''))
  assert.deepEqual(hosts, [dark.id, dark2.id])
  assert.ok(y.outcomes.every(o => o.what === 'attach' && o.n === 1 && o.cards.length === 1 && o.from?.at === 'zone' && o.from.zone === 'Deck'))
})
test('Bench placement and evolution record destination poses and their source piles', t => {
  const PUT = Trainer('Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck.')
  const g = driven({ ...CARDS, SSH_165: PUT })(t, ['Host'], ['Wall'], { hand: ['SSH_165'], deck: ['Frail'] }), { a, b, s } = three(g)
  g.play('SSH_165'); g.settle()
  const x = oneForAll({ a, b, s })
  assert.deepEqual(x.outcomes.map(o => o.what), ['bench'])
  const bench = x.outcomes[0]
  if (bench.what !== 'bench' || bench.card.at !== 'card' || bench.from?.at !== 'zone') return assert.fail('a card put onto the Bench from a pile')
  assert.deepEqual([bench.card.id, bench.card.front.name, bench.from.seat, bench.from.zone], [g.card('Frail').id, 'Frail', 0, 'Deck'])

  const grow = { ...CARDS, Grower: mon('[C] Tackle: 10 damage. Search your deck for a card that evolves from this Pokemon and put it onto this Pokemon to evolve it. Then, shuffle your deck.'), Grown: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Grower' }) }
  const h = driven(grow)(t, ['Grower'], ['Wall'], { a: ['Fire Energy'], deck: ['Grown'] }), { a: a2, b: b2, s: s2 } = three(h)
  const before = h.card('Grower'), was = { id: before.id, x: before.x, z: before.z }
  h.attack('Tackle'); h.settle()
  const y = oneForAll({ a: a2, b: b2, s: s2 })
  assert.deepEqual(y.outcomes.map(o => (o.what === 'hit' ? ['hit', o.damage] : o.what)), [['hit', 10], 'evolve'])
  const ev = y.outcomes[1]
  if (ev.what !== 'evolve' || ev.from.at !== 'card' || ev.to.at !== 'card' || ev.pile?.at !== 'zone') return assert.fail('an evolution from the deck')
  assert.deepEqual([ev.from.id, ev.from.front.name, ev.to.front.name, ev.pile.zone, ev.to.x, ev.to.z], [was.id, 'Grower', 'Grown', 'Deck', was.x, was.z])
})
test('a detach goes from the host to the pile without carrying card ids', t => {
  const g = driven(CARDS)(t, ['Furnace'], ['Wall'], { a: ['Fire Energy', 'Fire Energy'] }), { a, b, s } = three(g)
  const host = g.card('Furnace'); g.attack('Tackle'); g.settle()
  const x = oneForAll({ a, b, s })
  assert.deepEqual(x.outcomes.map(o => (o.what === 'hit' ? ['hit', o.damage] : o.what)), [['hit', 10], 'detach'])
  const det = x.outcomes[1]
  if (det.what !== 'detach' || det.host.at !== 'card' || det.to?.at !== 'zone') return assert.fail('cards taken off a host')
  assert.deepEqual([det.host.id, det.to.seat, det.to.zone, det.n], [host.id, 0, 'Discard', 2])
  assert.ok(det.cards.every(c => c.at === 'zone' && c.zone === 'Discard'), 'only the pile anchor, never the cards in a hidden zone')
})
test('a zero-damage hit is still a hit, without prevention', t => {
  const g = driven(CARDS)(t, ['Zero'], ['Wall'], { a: ['Fire Energy'] }), { a, b, s } = three(g)
  g.attack('Tackle'); g.settle()
  const x = oneForAll({ a, b, s })
  assert.deepEqual(x.outcomes.map(o => (o.what === 'hit' ? [o.damage, o.prevented] : o.what)), [[0, undefined]], 'zero damage is still a hit, not prevented')
})
test('a completed action carries the source card\'s printed type accent, first type when dual', t => {
  const g = driven({ ...CARDS, Dual: mon('[C] Tackle: 10 damage.', { Type: 'Water/Metal' }) })(t, ['Dual'], ['Wall'], { a: ['Fire Energy'] }), { a, b, s } = three(g)
  g.attack('Tackle'); g.settle()
  assert.equal(oneForAll({ a, b, s }).accent, 'W', 'first printed type of a dual-type source')
  const h = driven({ ...CARDS, Untyped: mon('[C] Tackle: 10 damage.', { Type: '' }) })(t, ['Untyped'], ['Wall'], { a: ['Fire Energy'] }), { a: ha, b: hb, s: hs } = three(h)
  h.attack('Tackle'); h.settle()
  assert.equal('accent' in oneForAll({ a: ha, b: hb, s: hs }), false, 'no accent token for a card with no printed type')
})
test('a turn-ending ability emits one action for all three and still ends the turn', t => {
  const Rest = mon('Ability: Rest. Once during your turn, you may draw 2 cards. If you use this Ability, your turn ends. | [C] Tackle: 10 damage.')
  const g = driven({ ...CARDS, SSH_165: Rest })(t, ['SSH_165'], ['Wall'], { a: [], deck: ['Spark', 'Spark'] }), { a, b, s } = three(g)
  g.use('SSH_165'); g.settle()
  const x = oneForAll({ a, b, s })
  assert.deepEqual([x.key, x.cue.kind, x.outcomes.map(o => (o.what === 'cards' ? [o.n, o.fronts] : o.what))], ['SSH_165', 'ability', [[2, undefined]]], 'the draw is counted, not the hidden cards')
  assert.equal(g.data.turn.seat, 1, 'the turn went on to Bob')
})
test('Hydro Tackle-style self-damage is a hit on its source, separate from the opponent even on a double KO', t => {
  const g = driven(CARDS)(t, ['TEU_025'], ['Frail'], { a: ['Fire Energy'] }), { a, b, s } = three(g)
  const attacker = g.card('TEU_025'), frail = g.card('Frail', 1); attacker.counters.white = 2
  g.attack('Tackle'); g.settle()
  const x = oneForAll({ a, b, s })
  const hits = x.outcomes.filter(o => o.what === 'hit')
  assert.equal(hits.length, 2, 'the opponent and the source are told apart')
  assert.ok(hits.every(o => o.what === 'hit' && o.damage === 20 && !o.prevented))
  const ids = hits.map(o => (o.what === 'hit' && o.target.at === 'card' ? o.target.id : ''))
  assert.deepEqual(ids.toSorted(), [attacker.id, frail.id].toSorted())
  assert.equal(x.source.at === 'card' ? x.source.id : '', attacker.id)
  assert.ok(hits.some(o => o.what === 'hit' && o.target.at === 'card' && o.target.id === frail.id), 'the opponent impact stays distinct')
  assert.equal(x.missed, undefined)
  assert.ok(!g.data.table.some(c => c.id === attacker.id || c.id === frail.id), 'both were Knocked Out')
})
test('Therapeutic Energy emits its printing-only effect once when the attachment clears a condition', t => {
  const g = driven(CARDS)(t, ['Host'], ['Wall'], { hand: ['TWM_143', 'Fire Energy'] }), { a, b, s } = three(g)
  const host = g.card('Host'); host.counters[POISON(g)] = 1; cuesOf(a)
  const energy = a.hand().find(c => c.front.name === 'TWM_143')!, fire = a.hand().find(c => c.front.name === 'Fire Energy')!
  a.do({ do: 'attach', ids: [energy.id], to: host.id })
  const x = oneForAll({ a, b, s })
  assert.equal(x.key, 'TWM_143'); assert.equal(x.cue.title, undefined, 'the printing alone names it'); assert.deepEqual(cuesOf(a), [], 'no ordinary play cue beside the effect')
  assert.deepEqual(x.outcomes.map(o => (o.what === 'recovery' ? [o.what, o.healed, o.cured] : o.what)), [['recovery', 0, ['poisoned']]])
  const rec = x.outcomes[0]
  if (rec.what !== 'recovery' || rec.target.at !== 'card') return assert.fail('the host recovered')
  assert.equal(rec.target.id, host.id)
  // A second attachment while the protection remains adds no new shot.
  a.do({ do: 'attach', ids: [fire.id], to: host.id })
  assert.deepEqual(actsOf(a), [], 'no repeated shot while protection persists')
  assert.equal(host.counters[POISON(g)], undefined)
})
test('Therapeutic Energy does nothing when there is no condition to clear', t => {
  const g = driven(CARDS)(t, ['Host'], ['Wall'], { hand: ['TWM_143'] }), { a } = three(g)
  const host = g.card('Host'), energy = a.hand().find(c => c.front.name === 'TWM_143')!
  a.do({ do: 'attach', ids: [energy.id], to: host.id })
  assert.deepEqual(actsIn(a), [], 'nothing to show')
})
test('Therapeutic Energy (PAL_193) emits its printing-only effect once when the attachment clears a condition, and not again while protection persists', t => {
  const g = driven(CARDS)(t, ['Host'], ['Wall'], { hand: ['PAL_193', 'Fire Energy'] }), { a, b, s } = three(g)
  const host = g.card('Host'); host.counters[POISON(g)] = 1; cuesOf(a)
  const energy = a.hand().find(c => c.front.name === 'PAL_193')!, fire = a.hand().find(c => c.front.name === 'Fire Energy')!
  a.do({ do: 'attach', ids: [energy.id], to: host.id })
  const x = oneForAll({ a, b, s })
  assert.equal(x.key, 'PAL_193')
  assert.equal(x.cue.title, undefined, 'the printing alone names it')
  assert.deepEqual(cuesOf(a), [], 'no ordinary play cue beside the effect')
  assert.deepEqual(x.outcomes.map(o => (o.what === 'recovery' ? [o.what, o.healed, o.cured] : o.what)), [['recovery', 0, ['poisoned']]])
  const rec = x.outcomes[0]
  if (rec.what !== 'recovery' || rec.target.at !== 'card') return assert.fail('the host recovered')
  assert.equal(rec.target.id, host.id)
  // A second attachment while the protection remains adds no new shot.
  a.do({ do: 'attach', ids: [fire.id], to: host.id })
  assert.deepEqual(actsOf(a), [], 'no repeated shot while protection persists')
  assert.equal(host.counters[POISON(g)], undefined)
})
