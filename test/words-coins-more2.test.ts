import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const PLAIN = "(Don't apply Weakness and Resistance for Benched Pokemon.)"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Other: mon(), Actor: mon(), Wet: mon(undefined, { Type: 'Water' }), Zed: mon(), Zedder: mon(), Zedling: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Flock: mon('[C] Flock: 20+ damage. Flip a number of coins equal to the number of Zeds on your Bench. This attack does 20 damage plus 30 more damage for each heads.'),
  Choir: mon('[C] Choir: 20x damage. Flip a number of coins equal to the total number of Zeds, Zedders, and Zedlings you have in play. This attack does 20 damage times the number of heads.'),
  Lariat: mon('[C] Lariat: 40+ damage. Flip a coin. If heads, this attack does 40 damage plus 20 more damage if you have at least 1 Zed on your Bench. If tails, this attack does nothing.'),
  Cutter: mon('[C] Cutter: 10+ damage. Flip 3 coins. If all of them are heads, this attack does 10 damage plus 50 more damage. If not, this attack does 10 damage plus 20 more damage for each heads.'),
  Split: item('Flip 2 coins. If both are heads, put 2 damage counters on your opponent\'s Active Pokemon. If both are tails, put 1 damage counter on your Active Pokemon. If 1 is heads and 1 is tails, this card does nothing.'),
  Trash: mon('[C] Trash: Your opponent flips 3 coins. For each tails, they discard a card from their hand.'),
  Charge: mon('[C] Charge: 40+ damage. Flip 3 coins. This attack does 40 damage plus 10 more damage for each heads. Put a damage counter on this Pokemon for each heads.'),
  Aim: mon('[C] Aim: Flip 3 coins. For each heads, choose 1 of your opponent\'s Pokemon and put 1 damage counter on that Pokemon.'),
  Entropy: mon('[C] Entropy: 50 damage. Flip 3 coins. For each tails, discard 1 [R] Energy card from this Pokemon, if it has any.'),
  Crash: mon('[C] Crash: 100 damage. Flip 2 coins. For each tails, discard the top card of your deck. Ignore this effect if your opponent has any [W] Pokemon in play.'),
  Reclaim: mon('[C] Reclaim: Flip 2 coins. For each heads, if you have a [W] Energy card in your discard pile, put it into your hand.'),
  Wagerix: mon('[C] Wagerix: 50x damage. Flip 2 coins. This attack does 50 damage for each heads. If all of them are tails, you lose this game.'),
  Streak: mon('[C] Streak: 20x damage. Flip a coin until you get tails. This attack does 20 damage times the number of heads.'),
  Cat: mon(`[C] Cat: 20 damage. Flip a coin. If heads, this attack does 20 damage. If tails and if your opponent has any Benched Pokemon, they choose 1 of them and this attack does 20 damage to it. ${PLAIN}`),
}

function match(t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) {
  const g = duel(t, CARDS, anns, bobs, opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  let flips = 0; const coins = opts.coins ?? [true]; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const v = (seat = 0) => (seat ? g.b : g.a)
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  const pile = (zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const hand = (seat = 0) => pile(HAND, seat).toSorted()
  const pick = (names: string[] = [], seat = 0) => {
    const q = g.q(v(seat)); assert.ok(q?.cards, `nothing to pick from for seat ${seat}`)
    const cards = q.cards as { ok: boolean; id: string; front: { name: string } }[], ids: string[] = []
    if (!names.length) { const c = cards.find(c => c.ok); assert.ok(c, 'no card to pick'); ids.push(c.id) } else for (const n of names) {
      const c = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} cannot be chosen`); ids.push(c.id)
    }
    v(seat).do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const go = (name: string, seat = 0) => {
    const vv = v(seat); vv.do({ do: 'allow' }); vv.do({ do: 'attack' })
    const q = g.q(vv); assert.ok(q, 'no attack question')
    const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `no attack ${name} in ${q.choices.map(c => c.label).join(', ')}`)
    vv.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  }
  const play = (name: string, seat = 0) => g.put(v(seat), name, 1.32 + seat * 5, -0.72, true)
  const attached = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name) : [] }
  const logs = (seat = 0) => v(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  return { ...g, game, rules, add, pile, hand, pick, go, play, attached, logs, flips: () => flips }
}

test('the new coin wordings are read whole', () => {
  for (const text of [
    '[C] Zap: 10+ damage. Flip 2 coins. If all of them are heads, this attack does 10 damage plus 50 more damage. If not, this attack does 10 damage plus 20 more damage for each heads.',
    '[C] Zap: 10 damage. Flip a coin. If heads, this attack does 10 damage plus 10 more damage. If tails, this attack does 10 damage and this Pokemon does 10 damage to itself.',
  ]) assert.equal(readPokemon({ name: 'Testmon', text, hp: '200' })[0].kind, 'attack', text)
  const lost = readPokemon({ name: 'Testmon', text: '[C] Zap: 20x damage. Flip a coins. This attack does 20 damage times the number of heads. If you get 2 or more heads, this Pokemon is now Confused (after doing damage).', hp: '200' })[0]
  assert.ok(lost.kind === 'attack'); assert.deepEqual(lost.steps[0], { do: 'flip', coins: 3 }, 'the number that is missing here is 3 in print')
})

test('coins are counted from named Pokémon on your Bench and in play, never from the opponent', t => {
  const g = match(t, ['Flock', 'Zed', 'Zed'], ['Plain', 'Zed', 'Zed', 'Zed'], { on: { a: ['Fire Energy'] }, coins: [true, true] })
  g.go('Flock'); assert.equal(g.flips(), 2); assert.equal(g.harm('Plain'), 80)
  const h = match(t, ['Flock', 'Zed', 'Zed'], ['Plain', 'Zed', 'Zed', 'Zed'], { on: { a: ['Fire Energy'] }, coins: [false, false] })
  h.go('Flock'); assert.equal(h.flips(), 2); assert.equal(h.harm('Plain'), 20)

  const c = match(t, ['Choir', 'Zed', 'Zedder', 'Zedling'], ['Plain', 'Zed', 'Zedder'], { on: { a: ['Fire Energy'] }, coins: [true, true, false] })
  c.go('Choir'); assert.equal(c.flips(), 3); assert.equal(c.harm('Plain'), 40)
})

test('heads adds a bonus only when the named Pokémon is on your own Bench, and tails does nothing', t => {
  for (const [anns, bobs, head, dmg] of [
    [['Lariat', 'Zed'], ['Plain'], true, 60],
    [['Lariat'], ['Plain', 'Zed'], true, 40],
    [['Lariat', 'Zed'], ['Plain'], false, 0],
  ] as const) {
    const g = match(t, [...anns], [...bobs], { on: { a: ['Fire Energy'] }, coins: [head] }); g.go('Lariat')
    assert.equal(g.harm('Plain'), dmg, `${anns.join(',')} / ${bobs.join(',')} / ${head}`)
  }
})

test('all heads and not all heads split the damage after one flip of every coin', t => {
  for (const [coins, dmg] of [[[true, true, true], 60], [[true, true, false], 50], [[false, false, false], 10]] as const) {
    const g = match(t, ['Cutter'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [...coins] }); g.go('Cutter')
    assert.equal(g.flips(), 3); assert.equal(g.harm('Plain'), dmg, coins.join())
  }
})

test('both heads, both tails and one of each go to their own side or do nothing', t => {
  for (const [coins, foe, own] of [
    [[true, true], 2, 0],
    [[false, false], 0, 1],
    [[true, false], 0, 0],
  ] as const) {
    const g = match(t, ['Actor'], ['Plain'], { hand: ['Split'], coins: [...coins] }); g.play('Split')
    assert.equal(g.card('Plain', 1).counters.white ?? 0, foe); assert.equal(g.card('Actor', 0).counters.white ?? 0, own, coins.join())
  }
})

test('the opponent flips for tails and discards from their own hand, with no card if their hand is empty', t => {
  const g = match(t, ['Trash'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [true, false, false] })
  g.add(['Zed', 'Zedder', 'Zedling'], 1, HAND); g.add(['Other'], 0, HAND)
  const before = g.hand(0)
  g.go('Trash')
  assert.equal(g.flips(), 3)
  assert.ok(!g.q(g.a), 'the attacker does not choose')
  assert.ok(g.q(g.b)?.cards, 'the opponent chooses what to discard')
  g.pick([], 1); if (g.q(g.b)) g.pick([], 1)
  assert.equal(g.hand(1).length, 1); assert.deepEqual(g.hand(0), before)
  const e = match(t, ['Trash'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [false, false, false] })
  e.go('Trash'); assert.ok(!e.q(e.a) && !e.q(e.b), 'an empty hand asks nothing')
})

test('damage counters and Energy go only from the attacker for each heads or tails', t => {
  for (const [coins, heads] of [[[true, true, true, false], 3], [[true, false, false, false], 1], [[false, false, false, false], 0]] as const) {
    const g = match(t, ['Charge'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [...coins] }); g.go('Charge')
    assert.equal(g.harm('Plain'), 40 + 10 * heads, coins.join())
    assert.equal(g.card('Charge').counters.white ?? 0, heads)
  }

  const a = match(t, ['Aim'], ['Plain', 'Other'], { on: { a: ['Fire Energy'] }, coins: [true, false, false] }); a.go('Aim')
  assert.ok(a.q(a.a)?.cards, 'the attacker chooses a target'); a.pick(['Other'])
  assert.equal(a.card('Other', 1).counters.white ?? 0, 1); assert.equal(a.card('Plain', 1).counters.white ?? 0, 0); assert.equal(a.card('Aim').counters.white ?? 0, 0)
  for (const coins of [[false, false, false], [true, false, false]]) {
    const b = match(t, ['Aim'], ['Plain', 'Other'], { on: { a: ['Fire Energy'] }, coins: [...coins] }); b.go('Aim')
    if (coins[0]) { b.pick(['Plain']); assert.equal(b.card('Plain', 1).counters.white ?? 0, 1) } else assert.ok(!b.q(b.a), 'no heads asks nothing')
  }

  const e = match(t, ['Entropy'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'] }, coins: [false, true, true] }); e.go('Entropy')
  if (e.q(e.a)) e.pick(['Fire Energy'])
  assert.equal(e.attached('Entropy').length, 1)
  const f = match(t, ['Entropy'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [false, false, false] }); f.go('Entropy')
  assert.equal(f.attached('Entropy').length, 0, 'it discards only what is there')
})

test('ignoring a tail effect depends on the opponent having that type, not on your own side', t => {
  const deck = ['Zed', 'Zed', 'Zed', 'Zed'], cards = ['Plain']
  for (const [bobs, anns, milled] of [
    [cards, ['Crash'], 2],
    [[...cards, 'Wet'], ['Crash'], 0],
    [cards, ['Crash', 'Wet'], 2],
  ] as const) {
    const g = match(t, [...anns], [...bobs], { on: { a: ['Fire Energy'] }, coins: [false, false], hand: [] })
    g.add([...deck], 0, g.rules.deck!); const before = g.pile(g.rules.deck!, 0).length
    g.go('Crash'); assert.equal(g.pile(g.rules.deck!, 0).length, before - milled, `${anns} / ${bobs}`)
  }
})

test('each heads takes one discard card while there is one', t => {
  const g = match(t, ['Reclaim'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [true, true], hand: [] })
  g.add(['Water Energy'], 0, g.rules.discard!); g.go('Reclaim')
  if (g.q(g.a)) g.pick(['Water Energy'])
  assert.ok(g.hand(0).includes('Water Energy')); assert.equal(g.pile(g.rules.discard!, 0).length, 0)
  const e = match(t, ['Reclaim'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [true, true] }); e.go('Reclaim')
  assert.ok(!e.q(e.a)); assert.ok(!e.hand(0).includes('Water Energy'))
})

test('a flip until tails stops at the first tails, and all tails can lose the game', t => {
  for (const [coins, n, dmg] of [[[true, true, false], 3, 40], [[true, false], 2, 20], [[false], 1, 0]] as const) {
    const g = match(t, ['Streak'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [...coins] }); g.go('Streak')
    assert.equal(g.flips(), n); assert.equal(g.harm('Plain'), dmg, coins.join())
  }
  const g = match(t, ['Wagerix'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [false, false] }); g.go('Wagerix')
  assert.equal(g.harm('Plain'), 0); assert.match(g.logs(1), /wins the game/)
  const h = match(t, ['Wagerix'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [true, false] }); h.go('Wagerix')
  assert.equal(h.harm('Plain'), 50); assert.doesNotMatch(h.logs(1), /wins the game/)
})

test('tails may choose a Benched Pokemon of the opponent to damage instead of the Active one', t => {
  const g = match(t, ['Cat'], ['Plain', 'Other', 'Wet'], { on: { a: ['Fire Energy'] }, coins: [false] }); g.go('Cat')
  assert.ok(g.q(g.b)?.cards, 'the opponent chooses the Benched Pokemon')
  assert.ok(!g.q(g.a), 'the attacker does not choose')
  g.pick(['Other'], 1)
  assert.equal(g.harm('Other'), 20); assert.equal(g.harm('Wet'), 0); assert.equal(g.harm('Plain'), 0)
  const h = match(t, ['Cat'], ['Plain'], { on: { a: ['Fire Energy'] }, coins: [false] }); h.go('Cat')
  assert.ok(!h.q(h.a) && !h.q(h.b)); assert.equal(h.harm('Plain'), 0)
  const i = match(t, ['Cat'], ['Plain', 'Other'], { on: { a: ['Fire Energy'] }, coins: [true] }); i.go('Cat')
  assert.ok(!i.q(i.a) && !i.q(i.b)); assert.equal(i.harm('Plain'), 20); assert.equal(i.harm('Other'), 0)
})
