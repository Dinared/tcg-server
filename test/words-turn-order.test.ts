import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const STADIUM_RULE = "This card stays in play when you play it. Discard this card if another Stadium card comes into play."
const ABILITY_GIFT = 'Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Other: mon(), BenchPal: mon(), Strong: mon(undefined, { HP: '300' }),
  Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  Glass: tool('At the end of your turn (after your attack), if the Pokemon this card is attached to is in the Active Spot, you may attach a Basic Energy card from your discard pile to it. | You may attach any number of Pokemon Tools to your Pokemon during your turn. You may attach only 1 Pokemon Tool to each Pokemon, and it stays attached.'),
  Tuck: mon("Ability: Tuck. At the end of your opponent's turn, if this Pokemon has any damage counters on it, flip a coin. If tails, shuffle this Pokemon and all cards attached to it into your deck. | [C] Tap: 10 damage."),
  LongNap: supporter('Draw 2 cards. Your turn ends.'),
  Hush: supporter("Until the end of your opponent's next turn, each Pokemon in play, in each player's hand, and in each player's discard pile has no Abilities. (This includes cards that come into play on that turn.)"),
  Gift: mon(ABILITY_GIFT), Gift2: mon(ABILITY_GIFT),
  Hoarder: mon("Ability: Stash. Once during your turn, if this Pokemon is in your hand, you may reveal it and put it on the bottom of your deck. If you do, draw a card. You can't use more than 1 Stash Ability each turn. | [C] Tap: 10 damage."),
  Stay: mon('Ability: Stay. As long as this Pokemon is in the Active Spot, your turn does not end when you use LongNap. | [C] Tap: 10 damage.'),
  Extend: mon("Ability: Extend. As long as this Pokemon is your Active Pokemon, your turn does not end when you play DeepThought. | [C] Tap: 10 damage."),
  DeepThought: supporter('Draw 2 cards. Your turn ends.'),
  Warm: mon('Ability: Warm. As long as this Pokemon is your Active Pokemon, put 4 damage counters instead of 2 on Burned Pokemon between turns. | [C] Tap: 10 damage.'),
  FullHeat: stadium('Put 4 damage counters instead of 2 on each Burned Pokemon between turns. The Special Condition Burned can\'t be removed by evolving or devolving the Burned Pokemon. | ' + STADIUM_RULE),
  Poisoner: mon("[C] Poisoner: If your opponent's Active Pokemon is Poisoned, put 10 damage counters instead of 1 on that Pokemon between turns."),
  Frost: mon('[W][C] Frost: 20 damage. Flip a coin. If heads, your opponent can\'t attach Energy cards to the Defending Pokemon during his or her next turn.'),
  Cough: mon('[G] Cough: 20 damage. If your opponent attaches an Energy card to the Defending Pokemon during his or her next turn, that Pokemon becomes Poisoned.'),
  Frigid: mon("[W][C] Frigid: 30 damage. Until the end of your next turn, each player can't play any Supporter or Stadium cards from his or her hand."),
  Cheer: supporter('Draw a card.'), Stone: stadium(STADIUM_RULE), DrawTool: item('Draw a card.'),
  GrowFirst: stadium("Each player's [G] Pokemon can evolve during his or her first turn or the turn he or she plays those Pokemon. | " + STADIUM_RULE),
  GrowNext: stadium("Each player's [G] Pokemon can evolve into [G] Pokemon during the turn they play those Pokemon, except during their first turn. | " + STADIUM_RULE),
  GrassOne: mon(undefined, { Type: 'Grass' }), GrassTwo: mon(undefined, { Stage: 'Stage 1 - GrassOne', Type: 'Grass' }),
  FireOne: mon(undefined, { Type: 'Fire' }), FireTwo: mon(undefined, { Stage: 'Stage 1 - GrassOne', Type: 'Fire' }),
  FireFromFire: mon(undefined, { Stage: 'Stage 1 - FireOne', Type: 'Fire' }), GrassFromFire: mon(undefined, { Stage: 'Stage 1 - FireOne', Type: 'Grass' }),
  Walker: mon('Ability: Watch. As long as this Pokemon is your Active Pokemon, whenever your opponent puts a Basic Pokemon from their hand onto their Bench, put 2 damage counters on that Pokemon. | [C] Tap: 10 damage.'),
  Spores: mon("[G] Spores: 20 damage. During your opponent's next turn, when your opponent puts a Basic Pokemon from his or her hand onto his or her Bench, put 2 damage counters on that Pokemon."),
  Backer: mon('Ability: Return. Once during your turn, if this Pokemon is in your discard pile, you may put it onto your Bench. If you do, put 3 damage counters on this Pokemon. | [C] Tap: 10 damage.'),
  Sniper: mon("[C] Snipe: Choose 1 of your opponent's Pokemon. This attack does 30 damage to that Pokemon (Don't apply Weakness and Resistance for Benched Pokemon.) This Pokemon can't attack during your next turn."),
  Echoer: mon("[C] Whisper: 20 damage. During your next turn, this Pokemon's Whisper attack does 80 damage instead of 20. | [C] Tap: 10 damage."),
}
const match = (t: TestContext, anns: string[], bobs: string[], more: { hand?: string[]; a?: string[]; b?: string[]; bHand?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: more.a, b: more.b }, more.hand), { game } = g.room, { rules } = game
  let coins: boolean[] = []
  game.coin = () => coins.length ? coins.shift()! : true
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  if (more.bHand) add(more.bHand, 1, HAND)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const q = (v: Viewer = g.a) => g.last(v)?.question
  const pass = (v: Viewer = g.a) => v.do({ do: 'turnto', by: 1 })
  const answer = (v: Viewer = g.a, i = 0) => g.answer(v, i)
  const play = (v: Viewer, n: string) => g.put(v, n, 1.32, -0.72, true)
  const playStadium = (v: Viewer, n: string) => { const c = v.hand().find(c => c.front.name === n)!; v.do({ do: 'pile', ids: [c.id], zone: '*Stadium', at: 'top' }) }
  const attach = (v: Viewer, n: string, to: string) => { const seat = v === g.a ? 0 : 1, c = g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === n)!; assert.ok(c, n); v.do({ do: 'attach', ids: [c.id], to: g.card(to, seat)!.id }) }
  const held = (n: string, seat = 0) => g.data.table.filter(c => c.on === g.card(n, seat)?.id).map(c => g.data.prints[c.print].name).toSorted()
  const hand = (seat = 0) => { const z = seat ? g.b : g.a; return g.data.seats[seat].piles[HAND].map(c => ({ id: c.id, name: g.data.prints[c.print].name, view: z.hand().some(v => v.id === c.id) })) }
  const pick = (v: Viewer, names: string[]) => { const qq = q(v); assert.ok(qq?.cards, 'cards to pick'); const ids = names.map(n => { const c = qq!.cards!.find(k => k.ok && k.front.name === n)!; assert.ok(c, n); return c.id }); v.do({ do: 'answer', step: qq!.step, port: 'pick', ids }) }
  const useAbility = (v: Viewer, n: string) => {
    const id = g.card(n, v === g.a ? 0 : 1)?.id ?? v.hand().find(c => c.front.name === n)?.id
    assert.ok(id, `${n} to use`)
    v.do({ do: 'ability', id })
    for (let i = 0; i < 8 && q(v); i++) { const qq = q(v)!; const c = qq.choices.find(c => c.port === 'power' || c.port === 'yes') ?? qq.choices[0]; v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  }
  return { ...g, game, rules, add, pile, q, pass, answer, play, playStadium, attach, held, hand, pick, useAbility, coins: (l: boolean[]) => { coins = l } }
}

test('a Tool on the Active Pokemon may attach a Basic Energy from the discard pile at the end of its own turn only', t => {
  const g = match(t, ['Plain'], ['Plain'], { hand: ['Glass'], a: ['Fire Energy'] })
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Glass')!.id], to: g.card('Plain')!.id })
  g.data.table.find(c => g.data.prints[c.print].name === 'Fire Energy')!.on = null
  g.add(['Fire Energy'], 0, g.rules.discard!)
  g.pass(); const ask = g.q(g.a); assert.ok(ask, 'asked at the end of the turn'); assert.ok(ask.cards, 'the Energy in the discard pile can be picked')
  g.pick(g.a, ['Fire Energy']); assert.deepEqual(g.held('Plain'), ['Fire Energy', 'Glass']); assert.equal(g.data.turn.seat, 1)

  const bench = match(t, ['Plain', 'BenchPal'], ['Plain'], { hand: ['Glass'] })
  bench.a.do({ do: 'attach', ids: [bench.a.hand().find(c => c.front.name === 'Glass')!.id], to: bench.card('BenchPal')!.id })
  bench.add(['Fire Energy'], 0, bench.rules.discard!); bench.pass(); assert.equal(bench.q(bench.a) ?? null, null, 'only in the Active Spot'); assert.deepEqual(bench.held('BenchPal'), ['Glass'])

  const no = match(t, ['Plain'], ['Plain'], { hand: ['Glass'] })
  no.a.do({ do: 'attach', ids: [no.a.hand().find(c => c.front.name === 'Glass')!.id], to: no.card('Plain')!.id })
  no.add(['Fire Energy'], 0, no.rules.discard!); no.pass(); no.pick(no.a, []); assert.deepEqual(no.held('Plain'), ['Glass'])

  const theirs = match(t, ['Plain'], ['Plain'], { bHand: ['Glass'] })
  const bglass = theirs.data.seats[1].piles[HAND].find(c => theirs.data.prints[c.print].name === 'Glass')!; theirs.b.do({ do: 'attach', ids: [bglass.id], to: theirs.card('Plain', 1)!.id })
  theirs.add(['Fire Energy'], 1, theirs.rules.discard!); theirs.pass(); assert.ok(!theirs.q(theirs.a) && !theirs.q(theirs.b), 'not at the end of the other turn')
})

test("an ability triggers at the end of the opponent's turn only with damage on it, and a tail shuffles it away", t => {
  const g = match(t, ['Tuck'], ['Plain'], { a: ['Fire Energy'] })
  g.card('Tuck')!.counters.white = 1
  g.coins([false]); g.pass(); assert.ok(g.card('Tuck'), 'not at the end of its own turn'); assert.equal(g.data.turn.seat, 1)
  g.coins([false]); g.pass(g.b); assert.ok(!g.card('Tuck'), 'shuffled away at the end of the other turn'); const where = [...g.pile(g.rules.deck!), ...g.hand(0).map(c => c.name)]; assert.ok(where.includes('Tuck') && where.includes('Fire Energy'), 'with all that was attached to it'); assert.equal(g.data.turn.seat, 0)
  const heads = match(t, ['Tuck'], ['Plain']); heads.card('Tuck')!.counters.white = 1; heads.coins([true]); heads.pass(); heads.coins([true]); heads.pass(heads.b); assert.ok(heads.card('Tuck'), 'heads keeps it')
  const clean = match(t, ['Tuck'], ['Plain']); clean.coins([false]); clean.pass(); clean.pass(clean.b); assert.ok(clean.card('Tuck'), 'no damage, no flip')
})

test('an Active ability lets the turn go on when the named card would end it, and an ability can name an ability', t => {
  const g = match(t, ['Stay'], ['Plain'], { hand: ['LongNap', 'Cheer'] })
  g.play(g.a, 'LongNap'); assert.equal(g.data.turn.seat, 0, 'the turn goes on'); assert.equal(g.q(g.a) ?? null, null, 'nothing ends the turn')
  const h = match(t, ['Plain', 'Stay'], ['Plain'], { hand: ['LongNap'] })
  h.play(h.a, 'LongNap'); assert.equal(h.data.turn.seat, 1, 'on the Bench it does not help')
  const i = match(t, ['Extend'], ['Plain'], { hand: ['DeepThought'] })
  i.play(i.a, 'DeepThought'); assert.equal(i.data.turn.seat, 0, 'the other wording also works')
})

test('two Stadiums let [G] Pokemon evolve at once, for their host type and their target type, and not in the first turn when said so', t => {
  const grow = (stadiumName: string, first: boolean, host: string, evo: string) => {
    const g = match(t, [host], ['Plain'], { hand: [stadiumName, evo] })
    g.playStadium(g.a, stadiumName); g.data.turn.n = first ? 1 : 3; if (first) g.data.turn.seat = 0
    g.card(host)!.since = g.data.turn.n
    const id = g.a.hand().find(c => c.front.name === evo)!.id; g.a.do({ do: 'evolve', id, on: g.card(host)!.id }); return !!g.card(evo)
  }
  assert.equal(grow('GrowNext', false, 'GrassOne', 'GrassTwo'), true, 'a fresh [G] into [G] later')
  assert.equal(grow('GrowNext', false, 'GrassOne', 'FireTwo'), false, 'into another type')
  assert.equal(grow('GrowNext', false, 'FireOne', 'GrassFromFire'), false, 'from another type')
  assert.equal(grow('GrowNext', true, 'GrassOne', 'GrassTwo'), false, 'not in the first turn')
  assert.equal(grow('GrowFirst', true, 'GrassOne', 'GrassTwo'), true, 'the first turn wording')
  assert.equal(grow('GrowFirst', true, 'GrassOne', 'FireTwo'), true, 'any evolution of the [G] Pokemon')
  assert.equal(grow('GrowFirst', true, 'FireOne', 'FireFromFire'), false, 'not from another type')
})

test('between turns a Stadium, an Active ability and an attack can change how much a condition hurts', t => {
  const s = match(t, ['Seed'], ['Plain'], { hand: ['FullHeat'] }); s.playStadium(s.a, 'FullHeat'); s.card('Seed')!.counters.red = 1
  s.pass(); assert.equal(s.harm('Seed', 0), 40, 'base 2 counters and 2 more')
  assert.equal(s.card('Seed')!.counters.red, undefined, 'the coin was heads, so Burned went away')

  const grow = match(t, ['Seed'], ['Plain'], { hand: ['FullHeat', 'Sprout'] }); grow.playStadium(grow.a, 'FullHeat'); grow.card('Seed')!.counters.red = 1; grow.card('Seed')!.since = 1
  const sprout = grow.a.hand().find(c => c.front.name === 'Sprout')!.id; grow.a.do({ do: 'evolve', id: sprout, on: grow.card('Seed')!.id }); assert.equal(grow.card('Sprout')!.counters.red, 1, 'Burned stays on evolving')

  const w = match(t, ['Warm'], ['Plain']); w.card('Warm')!.counters.red = 1; w.pass(); assert.equal(w.harm('Warm', 0), 40)
  const off = match(t, ['Plain', 'Warm'], ['Plain']); off.card('Plain')!.counters.red = 1; off.pass(); assert.equal(off.harm('Plain', 0), 20, 'not while it is on the Bench')

  const p = match(t, ['Poisoner'], ['Strong'], { a: ['Fire Energy'] }); p.card('Strong', 1)!.counters.blue = 1
  p.hit(); assert.equal(p.harm('Strong', 1), 100, '10 counters instead of 1 as the turn ends')
  p.pass(p.b); assert.equal(p.harm('Strong', 1), 200, 'and again while it stays Poisoned')
  const q = match(t, ['Poisoner'], ['Strong'], { a: ['Fire Energy'] }); q.hit(); q.pass(q.b); assert.equal(q.harm('Strong', 1), 0, 'nothing when it is not Poisoned')
})

test('a Supporter takes away all abilities from play, from hands and from discard piles until the end of the opponent next turn', t => {
  const g = match(t, ['Gift', 'Hush'], ['Gift'], { hand: ['Hush'], bHand: ['Hoarder', 'Gift2'] }); g.add(['Backer'], 1, g.rules.discard!)
  g.a.do({ do: 'ability', id: g.card('Gift')!.id }); for (let i = 0; i < 5 && g.q(g.a); i++) g.answer(g.a)
  g.play(g.a, 'Hush')
  g.a.got = []; g.a.do({ do: 'ability', id: g.card('Gift')!.id }); assert.match(g.notices(g.a).at(-1) ?? '', /can't use|no ability/i, 'own abilities are gone too')
  g.pass()
  g.b.got = []
  const hoard = g.hand(1).find(c => c.name === 'Hoarder')!; g.b.do({ do: 'ability', id: hoard.id }); assert.match(g.notices(g.b).at(-1) ?? '', /can't use|no ability/i, 'an ability in the hand is gone')
  g.b.got = []; g.b.do({ do: 'ability', id: g.card('Gift', 1)!.id }); assert.match(g.notices(g.b).at(-1) ?? '', /can't use/i, 'an ability in play is gone')
  const backer = g.data.seats[1].piles[g.rules.discard!].find(c => g.data.prints[c.print].name === 'Backer')!; g.b.got = []; g.b.do({ do: 'ability', id: backer.id }); assert.match(g.notices(g.b).at(-1) ?? '', /can't use|no ability/i, 'an ability in the discard pile is gone')
  g.b.got = []; g.put(g.b, 'Gift2', -1.32 + 0.66, 0.58, true); const fresh = g.data.table.find(c => g.data.prints[c.print].name === 'Gift2')!; assert.ok(fresh, 'the new one came into play')
  g.b.do({ do: 'ability', id: fresh.id }); assert.match(g.notices(g.b).at(-1) ?? '', /can't use/i, 'also one that comes later')
  g.pass(g.b); g.a.got = []; g.a.do({ do: 'ability', id: g.card('Gift')!.id }); assert.doesNotMatch(g.notices(g.a).at(-1) ?? '', /can't use/i, 'after the next turn of the other it is back'); for (let i = 0; i < 5 && g.q(g.a); i++) g.answer(g.a)
})

test("until the end of the next turn no Supporter or Stadium may be played from either hand, but Items may", t => {
  const g = match(t, ['Frigid'], ['Plain'], { a: ['Water Energy', 'Water Energy'], hand: ['Cheer', 'Stone', 'DrawTool'], bHand: ['Cheer', 'Stone', 'DrawTool'] })
  g.hit(); assert.equal(g.data.turn.seat, 1)
  g.b.got = []; g.play(g.b, 'Cheer'); assert.ok(g.hand(1).some(c => c.name === 'Cheer'), 'a Supporter is held back on the next turn'); assert.match(g.notices(g.b).at(-1) ?? '', /keeps you from playing|Supporter/i)
  g.b.got = []; g.playStadium(g.b, 'Stone'); assert.ok(g.hand(1).some(c => c.name === 'Stone'), 'so is a Stadium')
  g.b.got = []; g.play(g.b, 'DrawTool'); assert.ok(!g.hand(1).some(c => c.name === 'DrawTool'), 'an Item is not held back')
  g.pass(g.b); g.a.got = []; g.play(g.a, 'Cheer'); assert.ok(g.hand(0).some(c => c.name === 'Cheer'), 'also in the turn of the one who attacked')
  g.pass(g.a); g.a.got = []; g.b.got = []; g.play(g.b, 'Cheer'); assert.ok(!g.hand(1).some(c => c.name === 'Cheer'), 'later it is allowed again')
})

test('a hit can stop the other side from attaching Energy to the Defending Pokemon for a turn, and another can poison it', t => {
  const g = match(t, ['Frost'], ['Plain'], { a: ['Water Energy', 'Water Energy'], bHand: ['Fire Energy'] }); g.coins([true]); g.hit(); assert.equal(g.data.turn.seat, 1)
  g.b.got = []; g.attach(g.b, 'Fire Energy', 'Plain'); assert.ok(g.hand(1).some(c => c.name === 'Fire Energy'), 'held back'); assert.match(g.notices(g.b).at(-1) ?? '', /Energy|attach/i)
  g.pass(g.b); g.pass(g.a); g.b.got = []; g.attach(g.b, 'Fire Energy', 'Plain'); assert.ok(!g.hand(1).some(c => c.name === 'Fire Energy'), 'later it is allowed')

  const h = match(t, ['Cough'], ['Plain'], { a: ['Grass Energy'], bHand: ['Fire Energy'] }); h.hit(); assert.equal(h.data.turn.seat, 1)
  h.attach(h.b, 'Fire Energy', 'Plain'); assert.equal(h.card('Plain', 1)!.counters.blue, 1, 'the attachment poisons the Defending Pokemon')
  const away = match(t, ['Cough'], ['Plain'], { a: ['Grass Energy'], bHand: ['Water Energy'] }); away.hit(); away.attach(away.b, 'Water Energy', 'Plain'); assert.equal(away.card('Plain', 1)!.counters.blue, 1, 'any Energy card attached during the turn does it')
  const none = match(t, ['Cough'], ['Plain'], { a: ['Grass Energy'] }); none.hit(); assert.equal(none.card('Plain', 1)!.counters.blue, undefined, 'nothing happens without an Energy in hand')
})

test('a Basic put onto the Bench from the hand can take counters at once or in the next turn', t => {
  const g = match(t, ['Walker'], ['Plain'], { bHand: ['Next'] }); g.pass(); g.put(g.b, 'Next', -1.32 + 0.66, 0.58, true); assert.equal(g.harm('Next', 1), 20)
  const off = match(t, ['Plain', 'Walker'], ['Plain'], { bHand: ['Next'] }); off.pass(); off.put(off.b, 'Next', -1.32 + 0.66, 0.58, true); assert.equal(off.harm('Next', 1), 0, 'not from the Bench')

  const a = match(t, ['Spores'], ['Plain'], { a: ['Grass Energy'], bHand: ['Next', 'Other'] }); a.hit(); assert.equal(a.data.turn.seat, 1)
  a.put(a.b, 'Next', -1.32 + 0.66, 0.58, true); assert.equal(a.harm('Next', 1), 20)
  a.pass(a.b); a.pass(a.a); a.put(a.b, 'Other', -1.32 + 1.32, 0.58, true); assert.equal(a.harm('Other', 1), 0, 'after that turn it is over')
})

test('an attack can choose a Bench Pokemon and lose the next attack, and one can grow an attack in the next turn', t => {
  const g = match(t, ['Sniper'], ['Plain', 'BenchPal'], { a: ['Fire Energy'] }); g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); if (g.q(g.a)?.choices[0]?.port === 'attack') g.answer(g.a); g.pick(g.a, ['BenchPal'])
  assert.equal(g.harm('BenchPal', 1), 30); g.pass(g.b); g.a.got = []; g.a.do({ do: 'attack' }); assert.match(g.said() ?? g.notices(g.a).at(-1) ?? '', /can't attack/i)
  const h = match(t, ['Echoer'], ['Plain'], { a: ['Fire Energy'] }); h.hit(); assert.equal(h.harm('Plain', 1), 20)
  h.pass(h.b); h.hit(); assert.equal(h.harm('Plain', 1), 100, '80 instead of 20 in the next turn')
})
