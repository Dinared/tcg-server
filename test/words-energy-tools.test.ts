import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const special = (Text: string) => ({ Stage: 'Energy - Special', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), BenchOne: mon(), Other: mon(), OtherTwo: mon(), DragonHost: mon(undefined, { Type: 'Dragon' }),
  Seed: mon(undefined, { Type: 'Grass' }), Grove: mon(undefined, { Stage: 'Stage 1 - Seed', Type: 'Grass' }),
  Canopy: mon(undefined, { Stage: 'Stage 2 - Grove', Type: 'Grass', HP: '160' }), Ember: mon(undefined, { Stage: 'Stage 2 - Ember', Type: 'Fire' }),
  Tide: mon(undefined, { Stage: 'Stage 2 - Tide', Type: 'Water' }), Spark: mon(undefined, { Stage: 'Stage 2 - Spark', Type: 'Lightning' }),
  Rival: mon(undefined, { Stage: 'Stage 2 - Rival', Type: 'Grass' }), ExHost: mon(undefined, { Stage: 'Basic (ex)' }),
  MetalHost: mon('[M] Clang: 30 damage.', { Type: 'Metal' }), ProviderHost: mon('[M] Clang: 30 damage.'), Fragile: mon(undefined, { HP: '40' }),
  Chirper: mon('Poke-Power: Draw. Once during your turn (before your attack), you may draw a card. | [C] Tap: 10 damage.', { 'Retreat Cost': '1' }),
  Hitter: mon('[C] Smash: 100 damage.'), Costly: mon(undefined, { HP: '100', 'Retreat Cost': '1' }),
  Tidal: mon('[W] Tidal Return: 20+ damage. You may return all basic [W] Energy cards attached to this Pokemon to your hand. If you do, this attack does 20 damage plus 10 more damage for each basic Energy card you returned.'),
  Surger: mon('[-] Surge Bomb: 20x damage. Move any number of [L] Energy from your Benched Pokemon to this Pokemon. This attack does 20 damage for each Energy card you moved in this way.'),
  Homeward: mon('[C] Homeward: Return this Pokemon and all basic Energy cards attached to it to your hand. If you have no Benched Pokemon, this attack does nothing.'),
  Drizzle: mon('[C] Drizzle: If you have [W] Energy cards in your hand, attach as many [W] Energy cards as you like to any of your Active Pokemon.'),
  Dreamer: mon('[C] Dreamy Mist: 30 damage. Attach a basic Energy card from your discard pile to each of your Basic Benched [N] Pokemon.'),
  Swap: mon('[C] Sync: If any Energy card attached to this Pokemon is the same type as any Energy card attached to the Defending Pokemon, discard 1 of those Energy cards from the Defending Pokemon.'),
  Flip: mon("[W] Flip: Choose 1 of your opponent's Benched Pokemon. This attack does 10 damage to that Pokemon. You may move an Energy card attached to that Pokemon to another of your opponent's Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Siphon: mon('[P][P] Siphon: If the Defending Pokemon has a Poke-Power or a Poke-Body, choose up to 2 basic Energy cards attached to 1 of your opponent\'s Pokemon and attach them to the Defending Pokemon.'),
  Mystic: mon('Poke-Power: Glow. Once during your turn (before your attack), you may draw a card. | [C] Tap: 30 damage.'),
  'Grass Energy': { Stage: 'Energy' }, 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  'Metal Energy': { Stage: 'Energy' },
  'Cobalt Energy': special("Cobalt Energy provides Metal Energy. (Doesn't count as a basic Energy card.) Damage done by attacks to the Pokemon that Cobalt Energy is attached to is reduced by 30 (after applying Weakness and Resistance). Ignore this effect if the Pokemon that Cobalt Energy is attached to isn't Metal."),
  'Umbra Energy': special("Umbra Energy provides Darkness Energy. (Doesn't count as a basic Energy card.)"),
  'Garden Call': supporter('Attach a basic Energy card from your hand to one of your Stage 2 [G], [R], or [W] Pokemon.'),
  'Hush Stone': tool("Attach this card to 1 of your Pokemon (excluding Pokemon-ex) that doesn't already have a Pokemon Tool attached to it. If the Pokemon this card is attached to is a Pokemon-ex, discard this card. | As long as this card is attached to an Active Pokemon, each player's Pokemon (both yours and your opponent's) can't use any Poke-Powers or Poke-Bodies."),
  'Cache Pack': tool("Attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached to it. | During your opponent's turn, if 1 of your Active Pokemon is Knocked Out by your opponent's attack, you may take 1 basic Energy card attached to that Knocked Out Pokemon and attach it to the Pokemon with this card attached to it. If you do, discard this card."),
  'Cinder Field': stadium("This card stays in play when you play it. Discard this card if another Stadium card comes into play. If another card with the same name is in play, you can't play this card. | Once during each player's turn, that player may choose a [R] or [F] Energy attached to 1 of his or her Pokemon and move that Energy to 1 of his or her Pokemon."),
  'Resting Lawn': stadium("This card stays in play when you play it. Discard this card if another Stadium card comes into play. If another card with the same name is in play, you can't play this card. | Once during each player's turn, when that player attaches an Energy card from his or her hand to 1 of his or her Benched Pokemon, he or she removes 1 damage counter from that Pokemon."),
  Backstage: stadium("Whenever a player's Active Pokemon moves to the Bench during their turn, put 2 damage counters on that Pokemon. | This Stadium stays in play when you play it. Discard it if another Stadium comes into play. If a Stadium with the same name is in play, you can't play this card."),
  'Plain Field': stadium('A quiet field.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[] } = {}) => {
  const g = duel(t, CARDS, anns, bobs, opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  game.coin = () => true
  const name = (c: { print: number }) => g.data.prints[c.print].name
  const stock = (seat: number, names: string[], zone = rules.discard!) => game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => name(c))
  const raw = (zone: string, seat: number, n: string) => g.data.seats[seat].piles[zone].find(c => name(c) === n)
  const whose = (seat: number) => (seat ? g.b : g.a)
  const q = (seat = 0) => g.q(whose(seat))
  const pick = (want: string[], seat = 0) => {
    const v = whose(seat), qq = q(seat); assert.ok(qq?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of want) {
      const c: { id: string } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id))
      assert.ok(c, `${n} cannot be chosen from ${qq.cards.map(o => o.front.name)}`); ids.push(c.id)
    }
    v.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const answer = (label: string, seat = 0) => {
    const v = whose(seat), qq = q(seat); assert.ok(qq, `no question for ${label}`)
    const c = qq.choices.find(o => o.label === label); assert.ok(c, `${label} is not among ${qq.choices.map(o => o.label)}`)
    v.do({ do: 'answer', step: qq.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
  }
  const attach = (seat: number, n: string, host: string, hostSeat = seat, allow = true) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const c = raw(HAND, seat, n)!, was = g.data.turn.seat; g.data.turn.seat = seat
    if (allow) whose(seat).do({ do: 'allow' })
    whose(seat).do({ do: 'attach', ids: [c.id], to: g.data.table.find(x => x.holder === hostSeat && !x.on && name(x) === host)!.id })
    delete game.data.allow
    g.data.turn.seat = was
  }
  const stadiumZone = rules.zones.find(z => z.label === 'Stadium')!.key
  const lay = (n: string, seat = 0) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const c = raw(HAND, seat, n)!, was = g.data.turn.seat; g.data.turn.seat = seat
    whose(seat).do({ do: 'pile', ids: [c.id], zone: stadiumZone, at: 'top', ...((g.data.shared[stadiumZone] ?? []).length ? { old: 'Discard' } : {}) })
    g.data.turn.seat = was
  }
  const inStadium = (n: string) => (g.data.shared[stadiumZone] ?? []).some(c => name(c) === n)
  const stadiumId = (n: string) => (g.data.shared[stadiumZone] ?? []).find(c => name(c) === n)!.id
  const usePower = (id: string, seat = 0) => {
    const v = whose(seat); v.do({ do: 'ability', id })
    const qq = q(seat); if (qq?.choices.some(c => c.port === 'power')) {
      const c = qq.choices.find(c => c.port === 'power' && c.label === 'Use it') ?? qq.choices.find(c => c.port === 'power')!
      v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
    }
  }
  const play = (n: string, seat = 0) => g.put(whose(seat), n, 1.32, -0.72, true)
  const attack = (seat = 0, which = 0) => {
    const v = whose(seat); if (g.data.turn.seat !== seat) g.a.do({ do: 'turnto', by: 1 })
    v.do({ do: 'attack' }); const qq = q(seat)
    if (qq?.choices.some(c => c.port === 'attack')) {
      const c = qq.choices.filter(c => c.port === 'attack')[which]
      v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
    }
  }
  const retreat = (seat = 0) => {
    const v = whose(seat); if (g.data.turn.seat !== seat) g.a.do({ do: 'turnto', by: 1 })
    v.do({ do: 'retreat' }); const qq = q(seat)
    if (qq?.choices.some(c => c.port === 'yes')) v.do({ do: 'answer', step: qq.step, port: 'yes', value: qq.choices.find(c => c.port === 'yes')!.value })
  }
  const settle = () => {
    for (let i = 0; i < 20 && (q(0) || q(1)); i++) {
      const seat = q(0) ? 0 : 1, v = whose(seat), qq = q(seat)!
      if (qq.cards) {
        const ids = qq.cards.filter(c => c.ok).map(c => c.id).slice(0, qq.most ?? qq.cards.length)
        v.do({ do: 'answer', step: qq.step, port: 'pick', ids })
      } else {
        const c = qq.choices.find(x => x.label === 'Yes' || x.label === 'Use it' || x.port === 'yes') ?? qq.choices[0]
        v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
      }
    }
  }
  return { ...g, game, rules, stock, pile, raw, whose, q, pick, answer, attach, lay, inStadium, stadiumId, usePower, play, attack, retreat, settle, hand: (seat = 0) => pile(HAND, seat) }
}

test('the new energy, tool, stadium and returned-energy wordings read into shared data', () => {
  const read = (text: string, name = 'Off', hp?: string) => readPokemon({ name, text, hp })
  const flat = (ls: ReturnType<typeof read>): any[] => ls.flatMap(l => (l.kind === 'several' ? flat(l.parts) : [l]))
  const call = read('Attach a basic Energy card from your hand to one of your Stage 2 [G], [R], or [W] Pokemon.', 'Garden Call')[0]
  assert.equal(call.kind, 'play'); if (call.kind === 'play') {
    assert.deepEqual(call.steps, [{ do: 'take', take: [{ n: 1, of: [{ is: 'energy', basic: true }] }], from: { zone: 'hand', who: 'you' }, to: { side: 'you', stage: 'stage2', any: [{ is: 'pokemon', type: 'G' }, { is: 'pokemon', type: 'R' }, { is: 'pokemon', type: 'W' }], pick: 1 } }])
  }
  const cobalt = flat(read(CARDS['Cobalt Energy'].Text, 'Cobalt Energy'))
  assert.ok(cobalt.some(l => l.kind === 'provides' && l.units.join() === 'M'))
  assert.ok(cobalt.some(l => l.kind === 'always' && l.needs && l.effect.rule === 'takes less' && l.effect.n === 30))
  const umbra = flat(read(CARDS['Umbra Energy'].Text, 'Umbra Energy'))
  assert.ok(umbra.some(l => l.kind === 'provides' && l.units.join() === 'D'))
  const hush = flat(read(CARDS['Hush Stone'].Text, 'Hush Stone'))
  assert.ok(hush.some(l => l.kind === 'always' && l.needs?.at === 'active' && l.effect.rule === 'no abilities' && l.effect.labels?.includes('Poke-Power')))
  const cache = flat(read(CARDS['Cache Pack'].Text, 'Cache Pack'))
  assert.ok(cache.some(l => l.kind === 'beaten' && l.steps[0].do === 'may'))
  const cinder = flat(read(CARDS['Cinder Field'].Text, 'Cinder Field'))
  assert.ok(cinder.some(l => l.kind === 'stadium' && l.use === 'once' && l.steps[0].do === 'may'))
  const lawn = flat(read(CARDS['Resting Lawn'].Text, 'Resting Lawn'))
  assert.ok(lawn.some(l => l.kind === 'whenever' && l.how === 'fed' && l.use === 'once' && l.at === 'bench'))
  const back = flat(read(CARDS['Backstage'].Text, 'Backstage'))
  assert.ok(back.some(l => l.kind === 'whenever' && l.how === 'back'))
  const tidal = read(CARDS.Tidal.Text, 'Tidal', '200')[0]
  assert.equal(tidal.kind, 'attack'); if (tidal.kind === 'attack') {
    assert.equal(tidal.steps[0].do, 'may')
    assert.ok(JSON.stringify(tidal.steps).includes('"count":"put"'))
  }
  const surge = read(CARDS.Surger.Text, 'Surger', '200')[0]
  assert.equal(surge.kind, 'attack'); if (surge.kind === 'attack') assert.equal((surge.steps[1] as { n: { per: { count: string } } }).n.per.count, 'put')
  const home = read(CARDS.Homeward.Text, 'Homeward', '200')[0]
  assert.equal(home.kind, 'attack'); if (home.kind === 'attack') {
    assert.deepEqual(home.steps[0], { do: 'if', test: { not: { inPlay: 1, bench: true } }, steps: [{ do: 'nothing' }] })
    assert.equal(home.steps[1].do, 'each')
  }
  const drizzle = read(CARDS.Drizzle.Text, 'Drizzle', '200')[0]
  assert.equal(drizzle.kind, 'attack'); if (drizzle.kind === 'attack') {
    assert.deepEqual((drizzle.steps[0] as { test: unknown }).test, { cards: 1, zone: { zone: 'hand', who: 'you' }, of: { is: 'energy', type: 'W' } })
  }
  const swap = read(CARDS.Swap.Text, 'Swap', '200')[0]
  assert.equal(swap.kind, 'attack'); if (swap.kind === 'attack') {
    assert.deepEqual((swap.steps[0] as { test: unknown }).test, { on: { who: 'this' }, sameType: { who: 'defending' }, of: { is: 'energy' } })
  }
})

test('basic Energy attaches only to the named kind of attached Pokemon', t => {
  const g = match(t, ['Canopy', 'Tide', 'Spark'], ['Rival'], { hand: ['Garden Call', 'Fire Energy'] })
  g.play('Garden Call')
  const q = g.q(0)!; assert.ok(q?.cards, 'it asks which Pokemon receives the Energy')
  const names = q.cards.filter(c => c.ok).map(c => c.front.name).toSorted()
  assert.deepEqual(names, ['Canopy', 'Tide'], 'Stage 1 and Lightning Pokemon, and the opponent, are not legal')
  g.pick(['Tide'])
  assert.ok(!g.q(0))
  assert.equal(g.card('Fire Energy')?.on, g.card('Tide')?.id)
  assert.ok(!g.card('Canopy')?.on && !g.card('Spark')?.on && !g.card('Rival', 1)?.on)

  const h = match(t, ['Dreamer', 'DragonHost', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'] } })
  h.stock(0, ['Water Energy'], h.rules.discard!)
  h.attack(0)
  assert.equal(h.card('Water Energy')?.on, h.card('DragonHost')?.id, 'only the Basic Benched Dragon Pokemon receives it')
  assert.notEqual(h.card('Water Energy')?.on, h.card('BenchOne')?.id)
  assert.notEqual(h.card('Water Energy')?.on, h.card('Dreamer')?.id)

  const hand = match(t, ['Drizzle'], ['Plain'], { on: { a: ['Fire Energy'] }, hand: ['Water Energy', 'Water Energy', 'Fire Energy'] })
  hand.attack(0); hand.pick(['Water Energy']); hand.settle()
  assert.ok(hand.card('Water Energy')?.on === hand.card('Drizzle')?.id, 'a Water Energy from the hand attaches to the Active Pokemon')
  assert.equal(hand.card('Fire Energy')?.on, hand.card('Drizzle')?.id, 'the other Energy stays attached')
})

test('Special Energy provides its named type and ignores its other effect on the wrong kind of host', t => {
  // Cobalt Energy pays a Metal attack cost on any host
  const pays = match(t, ['ProviderHost'], ['Plain'], { on: { a: ['Cobalt Energy'] } })
  pays.a.do({ do: 'allow' }); pays.a.do({ do: 'attack' })
  assert.ok(pays.q(0)?.choices.some(c => c.port === 'attack'), 'Metal Energy pays the [M] cost')
  pays.answer('Clang [M] 30', 0); pays.settle()
  assert.equal(pays.harm('Plain'), 30)

  // Its damage reduction applies only to a Metal Pokemon
  const metal = match(t, ['MetalHost'], ['Hitter'], { on: { a: ['Cobalt Energy'], b: ['Fire Energy'] } })
  metal.attack(1); metal.settle()
  assert.equal(metal.harm('MetalHost', 0), 70, '30 less damage on a Metal host')
  const fire = match(t, ['Plain'], ['Hitter'], { on: { a: ['Cobalt Energy'], b: ['Fire Energy'] } })
  fire.attack(1); fire.settle()
  assert.equal(fire.harm('Plain', 0), 100, 'nothing reduced on a host that is not Metal')
})

test('a Tool works only while attached to the right host and while it is Active', t => {
  const g = match(t, ['Chirper', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'] }, hand: ['Hush Stone', 'Fire Energy'] })
  g.attach(0, 'Hush Stone', 'Chirper')
  g.a.do({ do: 'ability', id: g.card('Chirper')!.id })
  assert.ok(!g.q(0), 'the active Poke-Power is blocked by the Tool')
  g.retreat(0); g.settle()
  assert.equal(g.slot('Chirper'), 'bench')
  g.stock(0, ['Plain'], g.rules.deck!)
  const before = g.hand(0).length
  g.a.do({ do: 'ability', id: g.card('Chirper')!.id })
  assert.ok(g.q(0)?.choices.some(c => c.port === 'power'), 'it works again when the host leaves the Active Spot')
  g.answer('Use it', 0); g.settle()
  assert.equal(g.hand(0).length, before + 1)

  const ex = match(t, ['ExHost'], ['Plain'], { hand: ['Hush Stone'] })
  const id = ex.raw(HAND, 0, 'Hush Stone')!.id
  ex.a.do({ do: 'attach', ids: [id], to: ex.card('ExHost')!.id })
  assert.ok(ex.raw(HAND, 0, 'Hush Stone'), 'a Tool that excludes a kind cannot be attached to it')
  assert.match(ex.said() ?? ex.lines(ex.a).at(-1)!, /can't be attached/)
})

test('a Tool that takes Energy from a beaten Active Pokemon moves it to its host and discards itself', t => {
  const g = match(t, ['Fragile', 'BenchOne'], ['Hitter'], { on: { b: ['Fire Energy'] }, hand: ['Cache Pack', 'Fire Energy'] })
  g.attach(0, 'Cache Pack', 'BenchOne')
  g.attach(0, 'Fire Energy', 'Fragile')
  g.stock(0, ['Plain', 'Plain', 'Plain'], 'Prizes')
  g.attack(1)
  if (g.q(0) || g.q(1)) g.settle()
  assert.equal(g.card('Fire Energy', 0)?.on, g.card('BenchOne')?.id, 'the basic Energy goes to the Tool host')
  assert.ok(!g.card('Cache Pack'), 'the Tool discards itself after use')
  assert.ok(g.pile(g.rules.discard!, 0).includes('Cache Pack'))
})

test('a Stadium may move only its own player Energy, once in each turn, and stops when replaced', t => {
  const g = match(t, ['Plain', 'Next'], ['Other', 'BenchOne'], { on: { a: ['Fire Energy'], b: ['Fire Energy'] }, hand: ['Cinder Field', 'Fire Energy'] })
  g.attach(0, 'Fire Energy', 'Next', 0)
  g.attach(1, 'Fire Energy', 'BenchOne', 1)
  g.lay('Cinder Field')
  const id = g.stadiumId('Cinder Field')
  g.usePower(id, 0)
  const choose = g.q(0)!; assert.ok(choose.cards, 'it asks which Energy to move')
  assert.ok(choose.cards.every(c => c.ok ? c.front.name === 'Fire Energy' : true))
  assert.ok(choose.cards.some(c => c.ok && c.on?.includes('Next')), 'only the Energy of the player whose turn it is is offered')
  assert.ok(!choose.cards.some(c => c.on?.includes('BenchOne')), 'the opponent Energy is not offered')
  const fromNext = choose.cards.find(c => c.ok && c.on?.includes('Next'))!
  g.a.do({ do: 'answer', step: choose.step, port: 'pick', ids: [fromNext.id] })
  const target = g.q(0)!; assert.ok(target.cards, 'it asks where the Energy goes')
  assert.deepEqual(target.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Next', 'Plain'])
  g.pick(['Plain'], 0)
  assert.ok(!g.q(0))
  assert.equal(g.card('Fire Energy', 0)?.on, g.card('Plain')?.id)
  const onBob = (host: string) => g.data.table.filter(c => g.data.prints[c.print].name === 'Fire Energy' && c.holder === 1 && c.on === g.card(host, 1)?.id).length
  assert.equal(onBob('BenchOne'), 1, 'the opponent Energy stayed')
  // already used this turn
  g.a.do({ do: 'ability', id }); assert.ok(!g.q(0)?.choices.some(c => c.port === 'power'))
  // the opponent can use it in their turn
  g.a.do({ do: 'turnto', by: 1 })
  g.usePower(id, 1)
  const theirs = g.q(1)!; assert.ok(theirs.cards?.some(c => c.on?.includes('BenchOne')))
  assert.ok(!theirs.cards?.some(c => c.on?.includes('Plain')))
  const fromBench = theirs.cards!.find(c => c.ok && c.on?.includes('BenchOne'))!
  g.b.do({ do: 'answer', step: theirs.step, port: 'pick', ids: [fromBench.id] })
  g.pick(['Other'], 1)
  const onBobAfter = (host: string) => g.data.table.filter(c => g.data.prints[c.print].name === 'Fire Energy' && c.holder === 1 && c.on === g.card(host, 1)?.id).length
  assert.equal(onBobAfter('BenchOne'), 0); assert.equal(onBobAfter('Other'), 2)
  // replacing the Stadium discards it and its action is gone
  g.lay('Plain Field', 1)
  assert.ok(!g.inStadium('Cinder Field')); assert.ok(g.pile(g.rules.discard!, 0).includes('Cinder Field'))
})

test('a Stadium triggers once for each player when they attach to their Bench, and only there', t => {
  const g = match(t, ['Plain', 'BenchOne'], ['Other', 'OtherTwo'], { hand: ['Resting Lawn', 'Fire Energy', 'Fire Energy', 'Fire Energy', 'Fire Energy'] })
  g.lay('Resting Lawn')
  g.card('BenchOne').counters.white = 2
  g.attach(0, 'Fire Energy', 'BenchOne')
  assert.equal(g.harm('BenchOne', 0), 10, 'one counter healed on the first attachment of the turn')
  g.attach(0, 'Fire Energy', 'BenchOne')
  assert.equal(g.harm('BenchOne', 0), 10, 'not healed twice in one turn')
  g.card('Plain', 0).counters.white = 2
  g.attach(0, 'Fire Energy', 'Plain')
  assert.equal(g.harm('Plain', 0), 20, 'not healed on the Active Pokemon')
  g.a.do({ do: 'turnto', by: 1 })
  g.lay('Plain Field', 1)
  assert.ok(!g.inStadium('Resting Lawn') && g.inStadium('Plain Field'))
  g.b.do({ do: 'turnto', by: 1 })
  g.attach(0, 'Fire Energy', 'BenchOne')
  assert.equal(g.harm('BenchOne', 0), 10, 'replaced Stadium no longer heals')
})

test('a Stadium puts damage counters on an Active Pokemon that moves to the Bench during its turn', t => {
  const g = match(t, ['Costly', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'] } })
  g.lay('Backstage')
  g.retreat(0); g.settle()
  assert.equal(g.slot('Costly'), 'bench')
  assert.equal(g.harm('Costly', 0), 20)
  const bare = match(t, ['Costly', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'] } })
  bare.retreat(0); bare.settle()
  assert.equal(bare.harm('Costly', 0), 0, 'no Stadium, no counters')
})

test('returning or moving Energy counts the cards that really moved', t => {
  const g = match(t, ['Tidal'], ['Plain'], { on: { a: ['Water Energy', 'Water Energy', 'Fire Energy'] } })
  g.attack(0); g.answer('Yes', 0); g.settle()
  assert.equal(g.harm('Plain'), 40, '20 plus 10 for each of the two returned Water Energy')
  assert.equal(g.pile(HAND, 0).filter(n => n === 'Water Energy').length, 2)
  assert.equal(g.card('Fire Energy')?.on, g.card('Tidal')?.id, 'other Energy stays attached')
  const no = match(t, ['Tidal'], ['Plain'], { on: { a: ['Water Energy', 'Fire Energy'] } })
  no.attack(0); no.answer('No', 0); no.settle()
  assert.equal(no.harm('Plain'), 20)
  assert.equal(no.card('Water Energy')?.on, no.card('Tidal')?.id)

  const surge = match(t, ['Surger', 'BenchOne'], ['Plain'], { on: { a: [] } })
  surge.attach(0, 'Lightning Energy', 'BenchOne')
  surge.attach(0, 'Fire Energy', 'BenchOne')
  surge.attack(0); surge.pick(['Lightning Energy']); surge.settle()
  assert.equal(surge.card('Lightning Energy')?.on, surge.card('Surger')?.id)
  assert.equal(surge.card('Fire Energy')?.on, surge.card('BenchOne')?.id)
  assert.equal(surge.harm('Plain'), 20)
})

test('a Pokemon can return itself and its basic Energy, leaving other cards behind', t => {
  const g = match(t, ['Homeward', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'] }, hand: ['Water Energy', 'Cobalt Energy'] })
  g.attach(0, 'Water Energy', 'Homeward')
  g.attach(0, 'Cobalt Energy', 'Homeward')
  g.attack(0); g.settle()
  assert.ok(g.pile(HAND, 0).includes('Homeward'))
  assert.ok(g.pile(HAND, 0).includes('Fire Energy') && g.pile(HAND, 0).includes('Water Energy'))
  assert.ok(g.pile(g.rules.discard!, 0).includes('Cobalt Energy'), 'Special Energy is left behind and discarded')
  const alone = match(t, ['Homeward'], ['Plain'], { on: { a: ['Fire Energy', 'Water Energy'] } })
  alone.attack(0); alone.settle()
  assert.ok(alone.card('Homeward'), 'with no Benched Pokemon the attack does nothing')
  assert.equal(alone.hand(0).filter(n => n === 'Fire Energy' || n === 'Water Energy').length, 0)
  assert.ok(alone.card('Water Energy')?.on === alone.card('Homeward')?.id)
})

test('Energy moves between the opponent Pokemon only, and from a chosen one to the Defending Pokemon', t => {
  const g = match(t, ['Flip'], ['Other', 'BenchOne', 'OtherTwo'], { on: { a: ['Water Energy'] } })
  g.attach(1, 'Fire Energy', 'BenchOne', 1)
  g.attach(1, 'Water Energy', 'BenchOne', 1)
  g.attach(1, 'Fire Energy', 'OtherTwo', 1)
  g.attack(0)
  const q = g.q(0)!; assert.ok(q.cards, 'it asks which of the opponent Bench Pokemon to hit')
  g.pick(['BenchOne'])
  const may = g.q(0)!; assert.ok(may.choices.some(c => c.label === 'Yes'))
  g.answer('Yes', 0)
  const energy = g.q(0)!; assert.ok(energy.cards, 'it asks which Energy to move')
  assert.ok(energy.cards.every(c => c.on?.includes('BenchOne')), 'only the chosen source Pokemon Energy is offered')
  assert.ok(!energy.cards.some(c => c.on?.includes('OtherTwo')))
  assert.ok(!energy.cards.some(c => c.on?.includes('Flip')))
  g.pick(['Fire Energy'])
  const target = g.q(0)!; assert.ok(target.cards, 'it asks where the Energy goes')
  assert.ok(target.cards.some(c => c.front.name === 'Other'))
  assert.ok(target.cards.some(c => c.front.name === 'OtherTwo'))
  assert.ok(!target.cards.some(c => c.front.name === 'BenchOne'))
  assert.ok(!target.cards.some(c => c.front.name === 'Flip'))
  g.pick(['Other'])
  assert.equal(g.card('Fire Energy', 1)?.on, g.card('Other', 1)?.id)
  assert.equal(g.card('Fire Energy', 1)?.holder, 1)
  assert.equal(g.card('Water Energy', 1)?.on, g.card('BenchOne', 1)?.id)

  const sip = match(t, ['Siphon', 'Mystic'], ['Mystic', 'BenchOne'], { on: { a: ['Psychic Energy', 'Psychic Energy'] } })
  sip.attach(1, 'Fire Energy', 'BenchOne', 1)
  sip.attach(1, 'Water Energy', 'BenchOne', 1)
  sip.attach(1, 'Cobalt Energy', 'BenchOne', 1)
  sip.attack(0)
  const pick = sip.q(0)!; assert.ok(pick.cards, 'it asks which opposing Pokemon has the Energy')
  assert.deepEqual(pick.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['BenchOne', 'Mystic'])
  sip.pick(['BenchOne'])
  const choose = sip.q(0)!; assert.ok(choose.cards, 'it asks for up to two basic Energy cards')
  assert.equal(choose.most, 2)
  assert.deepEqual(choose.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Fire Energy', 'Water Energy'])
  sip.pick(['Fire Energy', 'Water Energy']); sip.settle()
  assert.equal(sip.card('Fire Energy', 1)?.on, sip.card('Mystic', 1)?.id)
  assert.equal(sip.card('Water Energy', 1)?.on, sip.card('Mystic', 1)?.id)
  assert.equal(sip.card('Cobalt Energy', 1)?.on, sip.card('BenchOne', 1)?.id)
  const plain = match(t, ['Siphon'], ['Plain', 'BenchOne'], { on: { a: ['Psychic Energy', 'Psychic Energy'] } })
  plain.attach(1, 'Fire Energy', 'BenchOne', 1)
  plain.attack(0)
  assert.ok(!plain.q(0), 'no Poke-Power or Poke-Body means no move')
  assert.equal(plain.card('Fire Energy', 1)?.on, plain.card('BenchOne', 1)?.id)
})
