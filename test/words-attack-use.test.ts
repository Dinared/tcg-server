import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text }), place = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }), Fighter: mon('[F] Punch: 20 damage.', { Type: 'Fighting' }),
  'Dark Pal': mon('[C] Tap: 10 damage.', { Type: 'Darkness' }), 'Delta Pal': mon('[C] Tap: 10 damage.', { Type: 'Water', Stage: 'Basic - Delta' }),
  Frail: mon(undefined, { HP: '40' }), Tank: mon(undefined, { HP: '500' }), Grassy: mon(undefined, { Type: 'Grass' }), Wetling: mon(undefined, { Type: 'Water' }), Sparky: mon(undefined, { Type: 'Lightning' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Fighting Energy': { Stage: 'Energy' },
  Swarm: mon('[C] Home GX: Put any number of your Pokemon in play and all cards attached to them into your hand. (You can\'t use more than 1 GX attack in a game.)', { Stage: 'Basic (GX)' }),
  RecallHome: mon('[C] Flood: Flip a coin. If heads, you may return any number of your Pokemon in play and all cards attached to them to your hand.'),
  Burner: mon('[C][C][C] Burn: 40+ damage. Discard an Energy card attached to Burner in order to use this attack. If the discarded card is a [R] Energy card, this attack does 40 damage plus 10 more damage.'),
  Ancestor: mon('[R][R] Flame: 70 damage.'), Heir: mon('[C] Old Ways: Use any attack from Heir\'s Basic Pokemon card or Evolution card. (Heir doesn\'t have to pay for that attack\'s Energy cost.)', { Stage: 'Stage 1 - Ancestor' }), HeirTwo: mon('[C] Old Ways: Use any attack from HeirTwo\'s Basic Pokemon card or Stage 1 Evolution card. (HeirTwo doesn\'t have to pay for that attack\'s Energy cost.)', { Stage: 'Stage 2 - Heir' }),
  Trick: mon("[C] Lock: During your next turn, treat any tails flipped when using Trick's Bolt attack as if they were heads. (Benching or evolving either Pokemon ends this effect.) | [L][C] Bolt: 50 damage. Flip 2 coins. If both are heads, the Defending Pokemon is now Paralyzed. If either of them is tails, this attack does nothing (not even damage)."),
  Union: mon("[D][C][+] Union GX: Put 2 in any combination of [D] Pokemon-GX and [D] Pokemon-EX from your discard pile onto your Bench. If this Pokemon has at least 1 extra Energy attached to it (in addition to this attack's cost), attach 2 Energy cards from your discard pile to each Pokemon that you put onto your Bench in this way. (You can't use more than 1 GX attack in a game.)", { Stage: 'Basic (GX)', Type: 'Darkness' }),
  DarkGX: mon(undefined, { Stage: 'Basic (GX)', Type: 'Darkness' }), DarkEX: mon(undefined, { Stage: 'Basic (EX)', Type: 'Darkness' }),
  Thrill: mon("[W][W][+] Thrill GX: 10+ damage. Flip a coin. If heads, this attack does 100 more damage. If this Pokemon has at least 2 extra [W] Energy attached to it (in addition to this attack's cost), flip 3 coins instead, and this attack does 100 more damage for each heads. (You can't use more than 1 GX attack in a game.)", { Type: 'Water' }),
  Trinity: mon('[C] Tri Star: 30 damage. You can use this attack only if you have [G], [W], and [L] Pokemon on your Bench. Search your deck for up to 3 basic Energy cards and attach them to your Pokemon in any way you like. Then, shuffle your deck.'),
  PrizeGap: mon('[C] Rally: You can use this attack only if you have at least 3 more Prize cards remaining than your opponent. Attach all [L] Energy cards from your discard pile to your Pokemon in any way you like.'),
  Alert: mon('[C] Alarm: Draw a card. Then, switch Alert with 1 of your Benched Pokemon. You can\'t use this attack if your Bench is empty.'),
  Call: mon('[W] Call: Search your deck for a Basic Pokemon named Call and put it onto your Bench. Shuffle your deck afterward. (You can\'t use this attack if your Bench is full.)'),
  Scare: mon("[G] Scare: If the Defending Pokemon's maximum HP is 50 or less, it can't attack Scare during your opponent's next turn. (Benching or evolving either Pokemon ends this effect.)"),
  Chill: mon("[W] Chill: 10 damage. During your opponent's next turn, Pokemon that have 2 or less Energy attached can't attack. (This includes new Pokemon that come into play.)", { Type: 'Water' }),
  FieldDark: place("Each Pokemon with Dark or Rocket's in its name (both yours and your opponent's) can use attacks on this card instead of its own. | [C] Feint: 30 damage."),
  FieldDelta: place("Each player's Pokemon that has Delta on its card can use attacks on this card instead of its own. | [C] Delta Tap: 40 damage."),
  Cube: { Stage: 'Trainer - Technical Machine', Text: "Attach this card to 1 of your [F] Pokemon in play. That Pokemon my use this card's attack instead of its own. At the end of your turn, discard Cube. | [F] Rage: 30 damage." },
  Memo: item("For your attack this turn, your Active Pokemon can use any attack from its Basic Pokemon card or any Evolution card attached to it. (You still have to pay for that attack's Energy cost.)"),
  Mimicmon: mon("Pokemon Power: Copy. As long as Mimicmon is your Active Pokemon, it copies all of the Defending Pokemon's attacks, including their costs. This power can't be used if Mimicmon is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  Blaster: mon('[R] Blast: 50 damage.'),
  Psylink: mon("Pokemon Power: Mind Link. Psylink always has a copy of every attack your [P] Pokemon in play have (including their Energy costs and anything else required in order to use those attacks, such as discarding Energy cards). This power can't be used if Psylink is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  MindPal: mon('[P] Mind: 40 damage.', { Type: 'Psychic' }),
  Elder: mon("Pokemon Power: Old Memory. Whenever an Evolved Pokemon attacks (even if it's your opponent's), it can use any attack from its Basic Pokemon card or any Evolution card attached to it. It still has to pay for that attack's Energy cost. This power stops working while Elder is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  Evo: mon('[R] Tap: 20 damage.', { Stage: 'Stage 1 - Ancestor' }),
  Loop: mon('[P] Loop: 20 damage. Return a [P] Energy card attached to Loop to your hand in order to use this attack.'),
  Blast: mon('[R][W][L] Blast: 90 damage. Discard a [R] Energy card, a [W] Energy card, and a [L] Energy card attached to Blast in order to use this attack.'),
  Gun: mon('[W][W][C] Gun: 30+ damage. Does 30 damage plus 10 more damage for each [W] Energy attached to Gun but not used to pay for this attack\'s Energy cost. Extra Energy after the 2nd doesn\'t count.', { Type: 'Water' }),
  Cannon: mon('[W][C] Cannon: 30+ damage. This attack does 30 damage plus 10 damage for each Energy attached to Cannon but not used to pay for this attack\'s Energy cost. You can\'t add more than 20 damage in this way.', { Type: 'Water' }),
}
const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; a?: string[]; b?: string[]; hand?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Zed'], { a: o.a, b: o.b }, o.hand ?? []), { game } = g.room, rules = game.rules
  let flips = 0; game.coin = () => o.coins?.[Math.min(flips++, o.coins.length - 1)] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const q = (v = g.a) => g.q(v)
  const pick = (...names: string[]) => {
    const qq = q()!; assert.ok(qq?.cards, 'no card can be chosen'); const ids: string[] = []
    const cards = qq.cards as { id: string; ok: boolean; front: { name: string } }[]
    for (const n of names) { const c = cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} among ${cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    g.a.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const settle = (choose?: (qq: any, v: any) => { card?: string | string[]; label?: string; port?: string; value?: number } | void) => {
    for (let i = 0; i < 30 && (q(g.a) || q(g.b)); i++) {
      const v = q(g.a) ? g.a : g.b, qq: any = q(v)!
      if (qq.cards) {
        const ok = qq.cards.filter((c: any) => c.ok), want = choose?.(qq, v), names = want?.card ? (Array.isArray(want.card) ? want.card : [want.card]) : [], ids: string[] = []
        for (const n of names) { const c = ok.find((c: any) => c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} among ${ok.map((c: any) => c.front.name)}`); ids.push(c.id) }
        for (const c of ok) if (ids.length < (qq.least ?? 0) && !ids.includes(c.id)) ids.push(c.id)
        v.do({ do: 'answer', step: qq.step, port: 'pick', ids: ids.slice(0, qq.most ?? ids.length) }); continue
      }
      const want = choose?.(qq, v), c = (want?.label ? qq.choices.find((c: any) => c.label.includes(want.label!)) : undefined) ?? (want?.port ? qq.choices.find((c: any) => c.port === want.port) : undefined) ?? (want?.value !== undefined ? qq.choices.find((c: any) => c.value === want.value) : undefined) ?? qq.choices.find((c: any) => c.port === 'yes') ?? qq.choices[0]
      assert.ok(c, 'a choice'); v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
    }
  }
  const attack = (name?: string, choose?: (qq: any, v: any) => any, seat = 0) => {
    const v = seat ? g.b : g.a; v.do({ do: 'attack' }); const qq = q(v)
    if (!qq) return false
    const c = name ? qq.choices.find(c => c.port === 'attack' && c.label.startsWith(name)) : qq.choices.find(c => c.port === 'attack')
    if (!c) { const no = qq.choices.find(c => c.port === 'no'); if (no) v.do({ do: 'answer', step: qq.step, port: 'no' }); return false }
    v.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value }); if (choose) settle(choose); return true
  }
  const pass = (v: any = g.a) => v.do({ do: 'turnto', by: 1 })
  const evolve = (name: string, onto: string, seat = 0) => { const v = seat ? g.b : g.a, c = v.hand().find(c => c.front.name === name); assert.ok(c, name); v.do({ do: 'evolve', id: c.id, on: g.card(onto, seat).id }) }
  const feed = (name: string, to: string, seat = 0) => { const v = seat ? g.b : g.a, c = v.hand().find(c => c.front.name === name); assert.ok(c, name); v.do({ do: 'attach', ids: [c.id], to: g.card(to, seat).id }) }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const harm = (n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10
  return { ...g, add, pile, q, pick, settle, attack, pass, evolve, feed, play, harm, hand: (seat = 0) => pile(HAND, seat).toSorted() }
}

test('any number of your Pokémon in play and what is attached to them go to your hand', t => {
  const g = match(t, { anns: ['Swarm', 'Next'], a: ['Water Energy'], hand: ['Fire Energy'] }); g.feed('Fire Energy', 'Next')
  assert.ok(g.attack('Home GX')); g.pick('Next'); g.settle()
  assert.ok(g.hand().includes('Next') && g.hand().includes('Fire Energy'), 'the Pokemon and its Energy come home')
  assert.ok(g.card('Swarm') && g.card('Water Energy'), 'the others stay')
  const h = match(t, { anns: ['Swarm', 'Next'], a: ['Water Energy'] }); assert.ok(h.attack('Home GX')); h.q()!.cards!.filter(c => c.ok).length && h.a.do({ do: 'answer', step: h.q()!.step, port: 'pick', ids: [] }); h.settle(); assert.ok(h.card('Next'), 'none is allowed')
  const r = match(t, { anns: ['RecallHome', 'Next'], a: ['Water Energy'], hand: ['Fire Energy'], coins: [true] }); r.feed('Fire Energy', 'Next'); assert.ok(r.attack('Flood')); r.settle(qq => qq.cards?.some((c: any) => c.front.name === 'Next') ? { card: 'Next' } : qq.choices?.some((c: any) => c.port === 'yes') ? { port: 'yes' } : undefined); assert.ok(r.hand().includes('Next') && r.hand().includes('Fire Energy'))
})

test('the discarded Energy card is told by its type', t => {
  for (const [energy, dmg] of [['Fire Energy', 50], ['Water Energy', 40]] as const) {
    const g = match(t, { anns: ['Burner'], a: [energy, energy, energy] }); assert.ok(g.attack('Burn')); if (g.q()?.cards) g.pick(energy); g.settle()
    assert.equal(g.harm('Zed'), dmg, energy)
  }
  const none = match(t, { anns: ['Burner'], a: ['Water Energy', 'Water Energy'] }); assert.ok(!none.attack('Burn'))
})

test('an attack can use the attacks of the cards below it without paying for them', t => {
  const g = match(t, { anns: ['Ancestor'], hand: ['Heir', 'Water Energy'] }); g.evolve('Heir', 'Ancestor'); g.feed('Water Energy', 'Heir')
  assert.ok(g.attack('Old Ways')); g.settle(qq => qq.choices?.some((c: any) => c.label.includes('Flame')) ? { label: 'Flame' } : undefined)
  assert.equal(g.harm('Zed'), 70, 'the Water Energy pays only for Old Ways')
  assert.deepEqual((readPokemon({ name: 'HeirTwo', hp: '200', text: CARDS.HeirTwo.Text })[0] as any).steps, [{ do: 'mimic', of: 'below', free: true }])
})

test('tails for a named attack count as heads in the next turn, but not for Confusion or after leaving', t => {
  const plain = match(t, { anns: ['Trick'], bobs: ['Zed'], a: ['Water Energy', 'Lightning Energy'], coins: [false] }); assert.ok(plain.attack('Bolt')); plain.settle(); assert.equal(plain.harm('Zed'), 0, 'without Lock the tails stop it')
  const g = match(t, { anns: ['Trick'], bobs: ['Zed'], a: ['Water Energy', 'Lightning Energy'], coins: [false] }); assert.ok(g.attack('Lock')); g.settle(); g.pass(g.b)
  assert.ok(g.attack('Bolt')); g.settle(); assert.equal(g.harm('Zed'), 50)
  const confused = match(t, { anns: ['Trick'], bobs: ['Zed'], a: ['Water Energy', 'Lightning Energy'], coins: [false] }); assert.ok(confused.attack('Lock')); confused.settle(); confused.pass(confused.b); confused.card('Trick').turn = 2
  assert.ok(confused.attack('Bolt')); confused.settle(); assert.equal(confused.harm('Zed'), 0, 'the Confusion flip is not for the attack'); assert.equal(confused.harm('Trick', 0), 30)
  const left = match(t, { anns: ['Trick'], bobs: ['Zed', 'Next'], a: ['Water Energy', 'Lightning Energy'], coins: [false] }); assert.ok(left.attack('Lock')); left.settle(); left.b.do({ do: 'retreat' }); if (left.q(left.b)) left.settle(); left.pass(left.b)
  assert.ok(left.attack('Bolt')); left.settle(); assert.equal(left.harm('Next', 1), 0, 'the Defending Pokemon left its place')
})

test('extra Energy on a GX attack lets it flip more coins instead', t => {
  const full = readPokemon({ name: 'Test', hp: '200', text: "[W][W][+] Thrill GX: 10+ damage. Flip a coin. If heads, this attack does 100 more damage. If this Pokemon has at least 6 extra [W] Energy attached to it (in addition to this attack's cost), flip 10 coins instead, and this attack does 100 more damage for each heads. (You can't use more than 1 GX attack in a game.)" })[0]
  assert.ok(full.kind === 'attack' && full.steps.some(q => q.do === 'if' && q.test && 'extraEnergy' in q.test && q.steps[0].do === 'flip' && q.steps[0].coins === 10))
  const g = match(t, { anns: ['Thrill'], bobs: ['Zed'], a: ['Water Energy', 'Water Energy'], coins: [true] }); assert.ok(g.attack('Thrill GX')); g.settle(); assert.equal(g.harm('Zed'), 110)
  const h = match(t, { anns: ['Thrill'], bobs: ['Zed'], a: ['Water Energy', 'Water Energy'], coins: [false] }); assert.ok(h.attack('Thrill GX')); h.settle(); assert.equal(h.harm('Zed'), 10)
  const i = match(t, { anns: ['Thrill'], bobs: ['Tank'], a: Array<string>(4).fill('Water Energy'), coins: [true, false, true] }); assert.ok(i.attack('Thrill GX')); i.settle(); assert.equal(i.harm('Tank'), 10 + 2 * 100)
})

test('an attack with extra Energy puts more Energy on the Pokémon it just put onto the Bench', t => {
  for (const extra of [false, true]) {
    const g = match(t, { anns: ['Union'], bobs: ['Zed'], a: ['Darkness Energy', 'Water Energy', ...(extra ? ['Water Energy'] : [])] })
    g.add(['DarkGX', 'DarkEX'], 0, g.room.game.rules.discard!); g.add(Array<string>(4).fill('Fire Energy'), 0, g.room.game.rules.discard!)
    assert.ok(g.attack('Union GX')); g.settle()
    assert.deepEqual(['DarkGX', 'DarkEX'].map(n => g.slot(n)), ['bench', 'bench'])
    const count = (n: string) => g.data.table.filter(c => c.on === g.card(n)?.id).length
    assert.deepEqual([count('DarkGX'), count('DarkEX')], extra ? [2, 2] : [0, 0])
  }
})

test('attacks can require a type on the Bench, a Prize lead, a bench state or a weak defender', t => {
  const missing = match(t, { anns: ['Trinity', 'Grassy', 'Wetling'], bobs: ['Zed'], a: ['Water Energy'] }); assert.ok(!missing.attack('Tri Star'))
  const ok = match(t, { anns: ['Trinity', 'Grassy', 'Wetling', 'Sparky'], bobs: ['Zed'], a: ['Water Energy'] }); assert.ok(ok.attack('Tri Star')); ok.settle(); assert.equal(ok.harm('Zed'), 30)
  for (const [mine, theirs, yes] of [[4, 1, true], [3, 1, false], [4, 2, false]] as const) {
    const g = match(t, { anns: ['PrizeGap'], bobs: ['Zed'], a: ['Water Energy'] }); g.add(Array<string>(mine).fill('Plain'), 0, 'Prizes'); g.add(Array<string>(theirs).fill('Frail'), 1, 'Prizes'); assert.equal(g.attack('Rally'), yes, `${mine} vs ${theirs}`)
  }
  const empty = match(t, { anns: ['Alert'], bobs: ['Zed'], a: ['Water Energy'] }); assert.ok(!empty.attack('Alarm'))
  const full = match(t, { anns: ['Alert', 'Next'], bobs: ['Zed'], a: ['Water Energy'] }); assert.ok(full.attack('Alarm')); full.settle(); assert.equal(full.slot('Next'), 'active')
  const none = match(t, { anns: ['Call', 'Plain', 'Next', 'Wet', 'Zed', 'Frail'], bobs: ['Zed'], a: ['Water Energy'] }); assert.ok(!none.attack('Call'), 'full bench is not allowed')
  const some = match(t, { anns: ['Call'], bobs: ['Zed'], a: ['Water Energy'] }); assert.ok(some.attack('Call'))
  for (const [foe, blocked] of [['Frail', true], ['Zed', false]] as const) {
    const g = match(t, { anns: ['Scare'], bobs: [foe], a: ['Grass Energy'], b: ['Fire Energy'] }); assert.ok(g.attack('Scare')); g.settle()
    const offered = g.attack('Tap', undefined, 1); if (offered) g.settle()
    assert.equal(!offered, blocked, `defender ${foe}`)
  }
})

test('a Pokémon with too little Energy cannot attack in the next turn, even after it switches in', t => {
  for (const [energy, can] of [[2, false], [3, true]] as const) {
    const g = match(t, { anns: ['Chill'], bobs: ['Zed'], a: ['Water Energy'], b: Array<string>(energy).fill('Fire Energy') }); assert.ok(g.attack('Chill')); g.settle()
    const offered = g.attack('Tap', undefined, 1); if (offered) g.settle(); assert.equal(offered, can, `${energy} Energy`)
  }
  const g = match(t, { anns: ['Chill'], bobs: ['Zed', 'Next'], a: ['Water Energy'], b: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }); assert.ok(g.attack('Chill')); g.settle()
  g.b.do({ do: 'retreat' }); g.settle(); assert.ok(g.attack('Tap', undefined, 1) === false, 'the new Active has no Energy')
})

test('a Stadium lets some Pokémon use its attack as their own', t => {
  const g = match(t, { anns: ['Dark Pal'], bobs: ['Zed'], a: ['Water Energy'], hand: ['FieldDark'] }); g.lay('FieldDark'); assert.ok(g.attack('Feint')); g.settle(); assert.equal(g.harm('Zed'), 30)
  const h = match(t, { anns: ['Plain'], bobs: ['Zed'], a: ['Water Energy'], hand: ['FieldDark'] }); h.lay('FieldDark'); assert.ok(!h.attack('Feint'), 'not for one without Dark in its name')
  const i = match(t, { anns: ['Delta Pal'], bobs: ['Zed'], a: ['Water Energy'], hand: ['FieldDelta'] }); i.lay('FieldDelta'); assert.ok(i.attack('Delta Tap')); i.settle(); assert.equal(i.harm('Zed'), 40)
  const j = match(t, { anns: ['Plain'], bobs: ['Zed'], a: ['Water Energy'], hand: ['FieldDelta'] }); j.lay('FieldDelta'); assert.ok(!j.attack('Delta Tap'))
})

test('a Technical Machine lends its attack, typo and all', t => {
  const g = match(t, { anns: ['Fighter'], bobs: ['Zed'], a: ['Fighting Energy'], hand: ['Cube'] }); const cube = g.a.hand().find(c => c.front.name === 'Cube')!; g.a.do({ do: 'attach', ids: [cube.id], to: g.card('Fighter').id })
  assert.ok(g.attack('Rage')); g.settle(); assert.equal(g.harm('Zed'), 30)
  const parsed = readPokemon({ name: 'Cube', text: CARDS.Cube.Text })[0]
  assert.equal(parsed.kind, 'several')
})

test('borrowed attacks are paid for and can come from stages, Psychic allies, a Trainer and the Defending Pokémon', t => {
  const r = match(t, { anns: ['Ancestor'], bobs: ['Zed'], a: ['Fire Energy', 'Fire Energy'], hand: ['Evo', 'Memo'] }); r.evolve('Evo', 'Ancestor'); r.play('Memo'); assert.ok(r.attack('Flame')); r.settle(); assert.equal(r.harm('Zed'), 70)
  const psy = match(t, { anns: ['Psylink', 'MindPal'], bobs: ['Zed'], a: ['Psychic Energy'] }); assert.ok(psy.attack('Mind')); psy.settle(); assert.equal(psy.harm('Zed'), 40)
  const mimic = match(t, { anns: ['Mimicmon'], bobs: ['Blaster'], a: ['Fire Energy'] }); assert.ok(mimic.attack('Blast')); mimic.settle(); assert.equal(mimic.harm('Blaster'), 50)
  const old = match(t, { anns: ['Ancestor', 'Elder'], bobs: ['Zed'], a: ['Fire Energy', 'Fire Energy'], hand: ['Evo'] }); old.evolve('Evo', 'Ancestor'); assert.ok(old.attack('Flame')); old.settle(); assert.equal(old.harm('Zed'), 70)
})

test('returning Energy and discarding three types can be costs of an attack', t => {
  const loop = match(t, { anns: ['Loop'], bobs: ['Zed'], a: ['Psychic Energy'] }); assert.ok(loop.attack('Loop')); loop.settle(); assert.equal(loop.harm('Zed'), 20); assert.ok(loop.hand().includes('Psychic Energy'))
  const none = match(t, { anns: ['Loop'], bobs: ['Zed'] }); assert.ok(!none.attack('Loop'))
  const blast = match(t, { anns: ['Blast'], bobs: ['Zed'], a: ['Fire Energy', 'Water Energy', 'Lightning Energy'] }); assert.ok(blast.attack('Blast')); blast.settle(); assert.equal(blast.harm('Zed'), 90)
  assert.deepEqual(blast.pile(blast.room.game.rules.discard!).toSorted(), ['Fire Energy', 'Lightning Energy', 'Water Energy'])
  const lack = match(t, { anns: ['Blast'], bobs: ['Zed'], a: ['Fire Energy', 'Water Energy'] }); assert.ok(!lack.attack('Blast'))
})

test('Energy beyond the cost adds damage, up to how much the card says', t => {
  for (const [extra, dmg] of [[0, 30], [2, 50], [3, 50]] as const) {
    const g = match(t, { anns: ['Gun'], bobs: ['Zed'], a: ['Water Energy', 'Water Energy', 'Fire Energy', ...Array<string>(extra).fill('Water Energy')] }); assert.ok(g.attack('Gun')); g.settle(); assert.equal(g.harm('Zed'), dmg, `${extra} extra`)
  }
  for (const [extra, dmg] of [[0, 30], [1, 40], [3, 50]] as const) {
    const g = match(t, { anns: ['Cannon'], bobs: ['Zed'], a: ['Water Energy', 'Fire Energy', ...Array<string>(extra).fill('Water Energy')] }); assert.ok(g.attack('Cannon')); g.settle(); assert.equal(g.harm('Zed'), dmg, `${extra} extra`)
  }
})
