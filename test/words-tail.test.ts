import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Foe: mon(), Next: mon(), Other: mon(), Stage: mon(),
  Gauge: mon("[C] Gauge: 10+ damage. If, before doing damage, your opponent's Active Pokemon has fewer remaining HP than this Pokemon, this attack does 20 more damage."),
  GaugeMore: mon("[C] Gauge: 20+ damage. If, before doing damage, your opponent's Active Pokemon has more remaining HP than this Pokemon, this attack does 30 more damage."),
  CleanSwap: mon("[C] Swap: 20 damage. Before doing damage, you may choose 1 of your opponent's Benched Pokemon with no damage counters on it and switch the Defending Pokemon with it."),
  LitSwap: mon("[C] Swap: 20 damage. Before doing damage, you may choose 1 of your opponent's Benched Pokemon that has any Energy attached to it and switch that Pokemon with 1 of the Defending Pokemon."),
  Rattle: mon("[R] Rattle: 10+ damage. Flip a coin. If heads, this attack does 20 more damage. If this Pokemon has at least 1 extra [R] Energy attached to it (in addition to this attack's cost), flip 3 coins instead, and this attack does 20 more damage for each heads."),
  Spinner: mon("Poke-Power: Spin. Once during your turn (before your attack), discard a basic Energy card attached to 1 of your Pokemon. Then, choose a basic Energy card from your discard pile and attach it to that Pokemon. This power can't be used if this Pokemon is affected by a Special Condition. | [C] Tap: 10 damage."),
  Nibbler: mon("Poke-Power: Ambush. When you play Nibbler from your hand, you may choose 1 of your opponent's Pokemon. If you do, Nibbler does 10 damage to that Pokemon. Apply Weakness and Resistance. | [C] Tap: 10 damage."),
  Tosser: mon('[C] Toss: Discard an Energy card attached to Tosser, and then switch all damage counters on Tosser with those on the Defending Pokemon.'),
  Defogger: mon("[C] Blow: 40 damage. Before doing damage, you may discard any Stadium card in play. If you do, this attack's base damage is 70 instead of 40."),
  Tinder: mon(undefined, { Type: 'Water', Weakness: 'Fire x2' }),
  Field: { Stage: 'Trainer - Stadium', Text: 'Look around.' },
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}

const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; bHand?: string[]; deck?: string[]; bDeck?: string[]; discard?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Foe'], o.on, o.hand ?? []), { game } = g.room, rules = game.rules
  let flips = 0, coin = 0
  const coins = o.coins ?? [true]
  game.coin = () => { flips++; return coins[Math.min(coin++, coins.length - 1)] }
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.bDeck ?? [], 1); add(o.discard ?? [], 0, rules.discard!); add(o.bHand ?? [], 1, HAND)
  const q = (seat = 0) => g.q(seat ? g.b : g.a)
  const choose = (port: string, seat = 0, value?: number) => { const a = q(seat); assert.ok(a, `no question for ${port}`); const c = a.choices.find(x => x.port === port); assert.ok(c, `${port} is not among ${a.choices.map(x => x.port)}`); const v = value ?? c.value; (seat ? g.b : g.a).do({ do: 'answer', step: a.step, port, ...(v === undefined ? {} : { value: v }) }) }
  const pick = (names: string[], seat = 0) => {
    const a = q(seat), cards = a?.cards ?? []; assert.ok(a?.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c = cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    (seat ? g.b : g.a).do({ do: 'answer', step: a.step, port: 'pick', ids })
  }
  const attack = (name?: string) => { g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const a = q(); if (a?.choices[0]?.port === 'attack') { const c = name ? a.choices.find(x => x.port === 'attack' && x.label.startsWith(name)) : a.choices[0]; assert.ok(c, `${name ?? 'attack'} is not offered`); g.a.do({ do: 'answer', step: a.step, port: 'attack', value: c.value }) } }
  const attach = (name: string, to: string, seat = 0) => {
    const v = seat ? g.b : g.a; if (!v.hand().some(c => c.front.name === name)) add([name], seat, HAND)
    const was = game.data.turn.seat; if (seat) game.data.turn.seat = seat
    v.do({ do: 'allow' }); v.do({ do: 'attach', ids: [v.hand().find(c => c.front.name === name)!.id], to: g.card(to, seat).id }); delete game.data.allow
    if (seat) game.data.turn.seat = was
  }
  const ability = (name: string) => { const c = g.card(name); assert.ok(c, name); g.a.do({ do: 'ability', id: c.id }); if (q()?.choices[0]?.port === 'power') choose('power') }
  const attached = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat)?.id).map(c => g.data.prints[c.print].name).toSorted()
  const harm = (name: string, seat = 1) => (g.card(name, seat)?.counters.white ?? 0) * 10
  return { ...g, add, q, choose, pick, attack, attach, ability, attached, harm, flips: () => flips }
}

test('a condition before damage compares the remaining HP it had then', t => {
  const g = match(t, { anns: ['Gauge'], bobs: ['Foe'], on: { a: ['Fire Energy'] } })
  g.attack('Gauge'); assert.equal(g.harm('Foe'), 10, 'equal HP adds nothing, even though the hit makes it lower')
  const h = match(t, { anns: ['Gauge'], bobs: ['Foe'], on: { a: ['Fire Energy'] } })
  h.card('Foe', 1).counters.white = 5; h.attack('Gauge'); assert.equal(h.harm('Foe'), 30 + 50, '50 damage before, 30 more now')
  const m = match(t, { anns: ['GaugeMore'], bobs: ['Foe'], on: { a: ['Fire Energy'] } })
  m.card('GaugeMore').counters.white = 1; m.attack('Gauge'); assert.equal(m.harm('Foe'), 50, 'more HP on the other side adds its damage')
  const n = match(t, { anns: ['GaugeMore'], bobs: ['Foe'], on: { a: ['Fire Energy'] } })
  n.attack('Gauge'); assert.equal(n.harm('Foe'), 20, 'equal HP adds nothing here either')
})

test('before damage, only a clean or powered Bench Pokemon can be switched in', t => {
  const g = match(t, { anns: ['CleanSwap'], bobs: ['Foe', 'Next', 'Other'], on: { a: ['Fire Energy'] } })
  g.card('Other', 1).counters.white = 1
  g.attack('Swap'); g.choose('yes')
  assert.equal(g.slot('Next', 1), 'active'); assert.equal(g.slot('Foe', 1), 'bench')
  assert.equal(g.harm('Next'), 20, 'the damage goes to the new Defending Pokemon')
  assert.equal(g.harm('Foe'), 0); assert.equal(g.harm('Other'), 10, 'it still has its counter and is not chosen')
  const no = match(t, { anns: ['CleanSwap'], bobs: ['Foe', 'Next'], on: { a: ['Fire Energy'] } })
  no.attack('Swap'); no.choose('no'); assert.equal(no.slot('Foe', 1), 'active'); assert.equal(no.harm('Foe'), 20)
  const lit = match(t, { anns: ['LitSwap'], bobs: ['Foe', 'Next', 'Other'], on: { a: ['Fire Energy'] } })
  lit.attach('Water Energy', 'Other', 1)
  lit.attack('Swap'); lit.choose('yes'); assert.equal(lit.slot('Other', 1), 'active'); assert.equal(lit.harm('Other'), 20); assert.equal(lit.harm('Foe'), 0)
  const dry = match(t, { anns: ['LitSwap'], bobs: ['Foe', 'Next'], on: { a: ['Fire Energy'] } })
  dry.attack('Swap'); dry.choose('yes'); assert.equal(dry.slot('Foe', 1), 'active'); assert.equal(dry.harm('Foe'), 20)
})

test('extra Energy replaces the coin and turns the damage into one per heads', t => {
  for (const [heads, n, flips] of [[true, 30, 1], [false, 10, 1]] as const) {
    const g = match(t, { anns: ['Rattle'], bobs: ['Foe'], on: { a: ['Fire Energy'] }, coins: [heads] })
    g.attack('Rattle'); assert.equal(g.harm('Foe'), n); assert.equal(g.flips(), flips)
  }
  for (const [coins, n] of [[[true, true, false], 50], [[false, false, false], 10], [[true, true, true], 70]] as const) {
    const g = match(t, { anns: ['Rattle'], bobs: ['Foe'], on: { a: ['Fire Energy', 'Fire Energy'] }, coins: [...coins] })
    g.attack('Rattle'); assert.equal(g.harm('Foe'), n); assert.equal(g.flips(), 3)
  }
})

test('a power discards a basic Energy and brings another to the same Pokemon', t => {
  const g = match(t, { anns: ['Spinner', 'Next'], bobs: ['Foe'], on: { a: ['Fire Energy', 'Water Energy'] }, discard: ['Water Energy', 'Fire Energy'] })
  g.ability('Spinner'); assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  g.pick(['Fire Energy']); g.pick(['Water Energy'])
  assert.deepEqual(g.attached('Spinner'), ['Water Energy', 'Water Energy'])
  const gone = g.data.seats[0].piles[g.room.game.rules.discard!].map(c => g.data.prints[c.print].name)
  assert.ok(gone.includes('Fire Energy') && gone.includes('Fire Energy'), 'the discarded one is gone, and another Fire Energy was already there')
  assert.ok(!gone.includes('Water Energy'), 'the chosen Water Energy left the discard pile')
  const none = match(t, { anns: ['Spinner'], bobs: ['Foe'], discard: ['Water Energy'] })
  none.ability('Spinner'); assert.ok(!none.q(), 'there is no basic Energy to discard, so nothing happens')
})

test('an ability when played asks whether to choose and applies Weakness on the Bench', t => {
  const g = match(t, { anns: ['Plain'], bobs: ['Foe', 'Tinder'], hand: ['Nibbler'] })
  g.put(g.a, 'Nibbler', BENCH[0] + 0.2, BENCH[1], true); g.choose('yes'); g.pick(['Tinder'])
  assert.equal(g.harm('Tinder'), 20, '10 damage doubled by Weakness, also on the Bench')
  assert.equal(g.harm('Foe'), 0)
  const h = match(t, { anns: ['Plain'], bobs: ['Foe', 'Tinder'], hand: ['Nibbler'] })
  h.put(h.a, 'Nibbler', BENCH[0] + 0.2, BENCH[1], true); h.choose('no'); assert.equal(h.harm('Tinder'), 0); assert.equal(h.harm('Foe'), 0)
})

test('a discard followed by a counter swap is joined by ", and then"', t => {
  const g = match(t, { anns: ['Tosser'], bobs: ['Foe'], on: { a: ['Fire Energy'] } })
  g.card('Tosser').counters.white = 3; g.card('Foe', 1).counters.white = 1
  g.attack('Toss'); assert.equal(g.harm('Tosser', 0), 10); assert.equal(g.harm('Foe'), 30)
  assert.deepEqual(g.attached('Tosser'), [])
})

test('a Stadium may be discarded before damage to raise the base damage', t => {
  const g = match(t, { anns: ['Defogger'], bobs: ['Foe'], on: { a: ['Fire Energy'] }, hand: ['Field'] })
  g.lay('Field'); g.attack('Blow'); g.choose('yes'); assert.equal(g.harm('Foe'), 70); assert.equal(Object.values(g.data.shared).flat().length, 0)
  const h = match(t, { anns: ['Defogger'], bobs: ['Foe'], on: { a: ['Fire Energy'] }, hand: ['Field'] })
  h.lay('Field'); h.attack('Blow'); h.choose('no'); assert.equal(h.harm('Foe'), 40)
  const n = match(t, { anns: ['Defogger'], bobs: ['Foe'], on: { a: ['Fire Energy'] } })
  n.attack('Blow'); if (n.q()) n.choose('yes'); assert.equal(n.harm('Foe'), 40)
})

test('punctuation slips and old headers are read', () => {
  const read = (text: string, name = 'Zed') => readPokemon({ name, text, hp: '100' })[0]
  const gaze = read('[C] Gaze. The Defending Pokemon is now Paralyzed.')
  assert.equal(gaze.kind, 'attack'); if (gaze.kind === 'attack') { assert.equal(gaze.name, 'Gaze'); assert.deepEqual(gaze.steps, [{ do: 'condition', which: ['paralyzed'], on: { who: 'defending' } }]) }
  const splash = read('[W] Splash. Choose 1 of your opponent\'s Pokemon. This attack does 20 damage to that Pokemon. Don\'t apply Weakness or Resistance.')
  assert.equal(splash.kind, 'attack'); if (splash.kind === 'attack') { assert.equal(splash.name, 'Splash'); assert.deepEqual(splash.steps, [{ do: 'damage', n: 20, to: { side: 'opponent', pick: 1 } }, { do: 'ignore', what: ['weakness', 'resistance'] }]) }
  const dot = read('[C] Sling: 10 damage. Flip a coin. If heads, discard an Energy from this Pokemon. If you do. this attack does 20 more damage.')
  assert.equal(dot.kind, 'attack'); if (dot.kind === 'attack') assert.ok(dot.steps.some(q => q.do === 'if' && q.test && 'did' in q.test && q.steps.some(x => 'do' in x && x.do === 'more')))
  const tails = read('[C] Shake: 20 damage. Flip a coin. If tails. this Pokemon does 10 damage to itself.')
  assert.equal(tails.kind, 'attack'); if (tails.kind === 'attack') assert.ok(tails.steps.some(q => q.do === 'if' && q.test && 'coins' in q.test && q.test.coins === 'tails'))
  const note = read("[C] Wave: Choose 1 of your opponent's Pokemon. This attack does 20 damage to that Pokemon (Don't apply Weakness and Resistance for Benched Pokemon.) Zed can't attack during your next turn.")
  assert.equal(note.kind, 'attack'); if (note.kind === 'attack') assert.ok(note.steps.some(q => q.do === 'lasting' && q.effect.rule === 'no attack' && q.effect.on && 'who' in q.effect.on && q.effect.on.who === 'this'))
  const mega = read('[R][C] Call: Search your deck for M Wisp-EX, reveal it, and put it into your hand. Shuffle your deck afterward.', 'Wisp-EX')
  assert.equal(mega.kind, 'attack'); if (mega.kind === 'attack') assert.match(JSON.stringify(mega.steps), /"named":"M Wisp-EX"/)
})
