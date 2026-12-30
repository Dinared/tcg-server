import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BattleAction } from '../shared/battle.ts'
import type { ActionCue } from '../shared/messages.ts'
import type { Room } from '../server/rooms.ts'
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
  Spark: mon('[C] Ember: 10 damage.'),
  Wall: mon('[C] Tackle: 10 damage.', { Type: 'Water' }),
  Slab: mon('As long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks.', { Type: 'Metal' }),
  Frail: mon('', { Type: 'Grass', HP: '10' }),
  'Fire Energy': { Stage: 'Energy - Basic', Text: '' }, 'Grass Energy': { Stage: 'Energy - Basic', Text: '' },
}

/** Two players and a spectator, who see the same table. */
const three = (g: { a: Viewer; b: Viewer; room: Room }) => ({ a: g.a, b: g.b, s: new Viewer(g.room, null, null, true) })
/** The poison counter of this game, which is how a card says it is Poisoned. */
const POISON = (g: { room: Room }) => g.room.game.rules.ours!.texts!.poisoned as string
const kinds = (x: BattleAction) => x.outcomes.map(q => (q.what === 'condition' ? q.which : q.what))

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
  const g = driven(CARDS)(t, ['Burner', 'Slab'], ['Wall'], { hand: ['SSH_183'] }), { a, b } = three(g)
  cuesOf(a); cuesOf(b)
  const active = g.card('Burner'), bench = g.card('Slab'), was = [{ x: active.x, z: active.z }, { x: bench.x, z: bench.z }]
  g.play('SSH_183'); g.settle(() => ['Slab']); const [x] = actsOf(a)
  assert.equal(x.key, 'SSH_183')
  const [o] = x.outcomes
  assert.equal(o.what, 'switch')
  if (o.what !== 'switch' || o.from.at !== 'card' || o.to.at !== 'card') return assert.fail('two cards')
  assert.deepEqual([o.from.x, o.from.z, o.to.x, o.to.z], [was[0].x, was[0].z, was[1].x, was[1].z])
  assert.deepEqual(actsOf(b), [x])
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
test('an attack without a key keeps its cue and gives no action', t => {
  const g = driven(CARDS)(t, ['Spark'], ['Wall'], { a: ['Fire Energy'] }), { a, b } = three(g)
  cuesOf(a); cuesOf(b); g.attack('Ember'); g.settle()
  assert.deepEqual(actsIn(a), [])
  assert.deepEqual(cuesOf(a).map(c => [c.kind, c.title]), [['attack', 'Ember']])
  assert.deepEqual(actsIn(b), [])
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
