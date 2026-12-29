import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const stadium = (Text = 'A test stadium.') => ({ Stage: 'Trainer - Stadium', Text })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const machine = (Text = 'Attach this card to 1 of your Pokemon in play.') => ({ Stage: 'Trainer - Technical Machine', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Dummy: mon(), BenchOne: mon(), BenchTwo: mon(),
  Weak: mon(undefined, { HP: '40' }), Long: mon(undefined, { HP: '100', 'Retreat Cost': '4' }), Short: mon(undefined, { HP: '100', 'Retreat Cost': '3' }),
  Blaze: mon('[C] Smash: 120 damage.'), Tap: mon('[C] Tap: 50 damage.'), Heavy: mon('[C] Heavy: 250 damage.', { HP: '400' }),
  Mega: mon('[C] Mega: 250 damage.', { Stage: 'Mega - Evil (ex)', HP: '400' }),
  Flarewing: mon('When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', HP: '40', Type: 'Water', Weakness: 'Fire x2', 'Retreat Cost': '2' }),
  Tidefin: mon('When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', HP: '40', Type: 'Water', Weakness: 'Fire x2', 'Retreat Cost': '2' }),
  OtherV: mon('When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', HP: '40', Type: 'Water', Weakness: 'Fire x2', 'Retreat Cost': '2' }),
  Scatter: mon(undefined, { HP: '100', Text: 'Ability: Scatter. At the end of your opponent\'s turn, if this Pokemon has any damage counters on it, flip a coin. If tails, shuffle this Pokemon and all cards attached to it into your deck. | [C] Tap: 10 damage.' }),
  Drawer: mon('Ability: Draw. Once during your turn, you may draw a card. | [C] Tap: 10 damage.'),
  Caster: supporter('Until the end of your opponent\'s next turn, each Pokemon in play, in each player\'s hand, and in each player\'s discard pile has no Abilities. (This includes cards that come into play on that turn.)'),
  Hush: mon('[C] Hush: 30 damage. Until the end of your next turn, each player can\'t play any Supporter or Stadium cards from his or her hand.'),
  Seeker: mon('[-] Seek: Search your deck for a Stadium card, show it to your opponent, and put it into your hand. Shuffle your deck afterward. If there is any Stadium card in play, discard it.'),
  Sweeper: mon('[-] Sweep: 40 damage. Before doing damage, you may discard any Stadium card in play. If you do, this attack\'s base damage is 70 instead of 40.'),
  Returner: item('Return any Stadium card in play to its player\'s hand!'),
  Arena: stadium('An arena in play.'),
  ArenaTwo: stadium('Another arena in play.'),
  AegisField: stadium('A named arena.'),
  OtherField: stadium('A different arena.'),
  AegisDraw: mon('[-] Draw: If any Stadium card with Aegis in its name is in play, draw 3 cards.'),
  AegisHit: mon("Ability: Boost. As long as any Stadium card with Aegis in its name is in play, each of your Pokemon that has Delta on its card does 10 more damage to the Defending Pokemon (before applying Weakness and Resistance). | [C] Strike: 50 damage.", { Stage: 'Basic (Delta)' }),
  Buff: tool('If the Pokemon this card is attached to has a Retreat Cost of exactly 4, it gets +50 HP.'),
  Badge: tool("If the Pokemon V this card is attached to has ''Flarewing'' or ''Tidefin'' in its name, it has no Retreat Cost and no Weakness."),
  Ribbon: tool("If the Pokemon V this card is attached to has ''Flarewing'' in its name and is Knocked Out by damage from an attack from your opponent's Pokemon, that player takes 1 fewer Prize card."),
  Baton: tool('If the Pokemon this card is attached to has a Retreat Cost of exactly 4, is in the Active Spot, and is Knocked Out by damage from an attack from your opponent\'s Pokemon, move up to 3 Basic Energy cards from that Pokemon to your Benched Pokemon in any way you like.'),
  Bomb: tool("If the Pokemon this card is attached to isn't a Mega Evolution Pokemon ex, is in the Active Spot, and takes 240 or more damage from an attack from your opponent's Mega Evolution Pokemon ex (even if this Pokemon is Knocked Out), place 12 damage counters on the Attacking Pokemon. If you placed any damage counters in this way, discard this card."),
  Cup: tool('At the end of your turn (after your attack), if the Pokemon this card is attached to is in the Active Spot, you may attach a Basic Energy card from your discard pile to it.'),
  Left: tool('If the Pokemon this card is attached to is your Active Pokemon at the end of your turn, remove 1 damage counter from the Pokemon.'),
  NamedHit: mon("[-] Tap: 70+ damage. If this Pokemon has a Pokemon Tool card that has ''Charm'' in its name attached to it, this attack does 70 more damage."),
  ToolStrike: mon('[C] Hit: 90 damage. If the Defending Pokemon has no Pokemon Tool card attached to it, this attack does nothing.'),
  'Charm Bit': tool('Attach this card to 1 of your Pokemon.'),
  OtherTool: tool('Attach this card to 1 of your Pokemon.'),
  Stripper: mon('[-] Strip: Discard up to 2 Pokemon Tool cards attached to your opponent\'s Pokemon.'),
  Pulse: mon("[-] Pulse: 50 damage. Discard all of your opponent's Pokemon Tool cards and Stadium cards in play. If you do, prevent all effects, including damage, done to this Pokemon during your opponent's next turn."),
  Chant: mon('[-] Crash: 20x damage. Choose up to 4 in any combination of Pokemon Tool cards and Technical Machine cards in play (both yours and your opponent\'s) and discard them. This attack does 20 damage times the number of cards discarded in this way.'),
  Sandstorm: mon('[C][C] Spray: Discard 2 Energy from this Pokemon. If you discarded any Energy in this way, your opponent shuffles their Active Pokemon and all attached cards into their deck.'),
  Morpher: mon('[C] Change: Flip a coin. If heads, search your deck for a Pokemon and switch it with this Pokemon. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon. If you switched a Pokemon in this way, put this card into your deck. Then, shuffle your deck.'),
  Poke: mon('[C] Poke: 110 damage.'),
  Banish: mon("[C] Banish: Discard your opponent's Active Pokemon and all attached cards."),
  Boots: tool("If the Retreat Cost of the Pokemon this card is attached to is 3 or more, that Pokemon gets +20 HP and can't be Confused. (If that Pokemon is currently Confused, remove that Special Condition.)"),
  MachineCard: machine(),
  ReturnAll: mon('[C] Return: Flip a coin. If heads, you may return any number of your Pokemon in play and all cards attached to them to your hand.'),
  PutAll: mon('[C] Home: Put any number of your Pokemon in play and all cards attached to them into your hand. (You can\'t use more than 1 GX attack in a game.)'),
  Shuffler: item('Choose a Pokemon on your Bench. Shuffle it and any cards attached to it into your deck.'),
  Vanisher: mon('[-] Vanish: Shuffle Vanisher into your deck. (Discard all cards attached to Vanisher.)'),
  HomeBench: mon('[C] Home: If you have any Benched Pokemon, shuffle 1 of them and all cards attached to it into your deck.'),
  Flit: mon("[C] Flit: Choose 1 of your opponent's Benched Pokemon. Shuffle that Pokemon and all attached cards into their deck, and then shuffle this Pokemon and all attached cards into your deck. If your opponent has no Benched Pokemon, this attack does nothing."),
  FossilCall: mon('[C] Call: Search your deck for up to 2 Pokemon that evolve from an Item card that has \'\'Relic\'\' in its name and put them onto your Bench. Then, shuffle your deck.'),
  RelicItem: { Stage: 'Trainer - Item', Text: 'A relic.' },
  RelicKin: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Old Relic' }),
  UnrelatedKin: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Old Stone' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Dark Energy': { Stage: 'Energy' },
  DarkOne: mon('When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', Type: 'Darkness', HP: '40' }),
  Blower: item('Discard a Stadium in play.'),
  DarkStadium: stadium('When a [D] Pokemon (yours or your opponent\'s) that has any [D] Energy attached to it is Knocked Out by damage from an opponent\'s attack, that player takes 1 fewer Prize card. Whenever any player plays an Item or Supporter card from their hand, prevent all effects of that card done to this Stadium card.'),
  Slayer: mon('[C] Tap: 50 damage.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], opts: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean | (() => boolean) } = {}) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy', ...opts.on?.a ?? []], b: opts.on?.b ?? [] }, opts.hand ?? []), { game } = g.room, { rules } = game
  game.coin = typeof opts.coins === 'function' ? opts.coins : () => opts.coins !== false
  const name = (c: { print: number }) => g.data.prints[c.print].name
  const stock = (seat: number, names: string[], zone = rules.discard!) => game.add(seat, names.map(n => ({ plugin: 'pokemon', name: n, set: '', faces: ['x'], fields: CARDS[n] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map((c: { print: number }) => name(c))
  const raw = (zone: string, seat: number, n: string) => g.data.seats[seat].piles[zone].find((c: { print: number }) => name(c) === n)
  const whose = (seat: number) => (seat ? g.b : g.a)
  const attach = (seat: number, n: string, host: string, hostSeat = seat) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const c = raw(HAND, seat, n)!, was = game.data.turn.seat; game.data.turn.seat = seat
    whose(seat).do({ do: 'attach', ids: [c.id], to: g.data.table.find((q: { holder: number; on?: string | null; print: number }) => q.holder === hostSeat && !q.on && name(q) === host)!.id })
    game.data.turn.seat = was
  }
  const stadiumZone = rules.zones.find(z => z.label === 'Stadium')!.key
  const lay = (n: string, seat = 0) => {
    if (!raw(HAND, seat, n)) stock(seat, [n], HAND)
    const c = raw(HAND, seat, n)!, was = game.data.turn.seat; game.data.turn.seat = seat
    whose(seat).do({ do: 'pile', ids: [c.id], zone: stadiumZone, at: 'top' })
    game.data.turn.seat = was
  }
  const inStadium = (n: string) => (game.data.shared[stadiumZone] ?? []).some(c => name(c) === n)
  const attack = (seat = 0, which = 0) => {
    const v = whose(seat); if (game.data.turn.seat !== seat) g.a.do({ do: 'turnto', by: 1 })
    v.do({ do: 'attack' }); const q = g.q(v)
    if (q?.choices.some((c: { port: string }) => c.port === 'attack')) { const c = q.choices.filter((c: { port: string }) => c.port === 'attack')[which]; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  }
  const pick = (want: string[], seat = 0) => {
    const v = whose(seat), q = g.q(v); assert.ok(q?.cards, 'nothing to pick from')
    const ids: string[] = []
    for (const n of want) { const c: { id: string } | undefined = q.cards.find((o: { id: string; ok: boolean; front: { name: string } }) => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen from ${q.cards.map((o: { front: { name: string } }) => o.front.name)}`); ids.push(c.id) }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const choose = (label: string, seat = 0) => {
    const v = whose(seat), q = g.q(v); assert.ok(q, `no question for ${label}`)
    const c = q.choices.find((o: { label: string }) => o.label === label); assert.ok(c, `${label} is not among ${q.choices.map((o: { label: string }) => o.label)}`)
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const settle = () => {
    for (let i = 0; i < 20 && (g.q(g.a) || g.q(g.b)); i++) {
      const v = g.q(g.a) ? g.a : g.b, q = g.q(v)!
      if (q.cards) { const ids = q.cards.filter(c => c.ok).map(c => c.id).slice(0, q.most ?? q.cards.length); v.do({ do: 'answer', step: q.step, port: 'pick', ids }) }
      else g.answer(v)
    }
  }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const away = () => g.a.do({ do: 'retreat' })
  return { ...g, rules, stock, pile, raw, attach, lay, inStadium, attack, pick, choose, settle, play, away, whose, hand: (seat = 0) => pile(HAND, seat) }
}

test('the new tool, stadium and attached-card wordings are read into the shared steps', () => {
  const read = (text: string, name = 'Off', hp?: string) => readPokemon({ name, text, hp })[0]
  const buff = read('If the Pokemon this card is attached to has a Retreat Cost of exactly 4, it gets +50 HP.')
  assert.deepEqual(buff, { kind: 'always', needs: { on: { who: 'attached' }, fare: 4 }, effect: { rule: 'hp changes', on: { who: 'attached' }, n: 50 } })
  const badge = read("If the Pokemon V this card is attached to has ''Flarewing'' or ''Tidefin'' in its name, it has no Retreat Cost and no Weakness.")
  assert.equal(badge.kind, 'always'); if (badge.kind === 'always') { assert.deepEqual(badge.effect, { rule: 'free retreat', on: { who: 'attached', tag: 'V' } }); assert.deepEqual(badge.also, [{ rule: 'no weakness', on: { who: 'attached', tag: 'V' } }]) }
  const ribbon = read("If the Pokemon V this card is attached to has ''Flarewing'' in its name and is Knocked Out by damage from an attack from your opponent's Pokemon, that player takes 1 fewer Prize card.")
  assert.equal(ribbon.kind, 'always'); if (ribbon.kind === 'always') assert.equal((ribbon.effect as { n: number }).n, -1)
  const cup = read('At the end of your turn (after your attack), if the Pokemon this card is attached to is in the Active Spot, you may attach a Basic Energy card from your discard pile to it.')
  assert.equal(cup.kind, 'checkup'); if (cup.kind === 'checkup') { assert.equal(cup.turn, 'mine'); assert.deepEqual(cup.needs, { on: { who: 'attached' }, at: 'active' }) }
  const baton = read("If the Pokemon this card is attached to has a Retreat Cost of exactly 4, is in the Active Spot, and is Knocked Out by damage from an attack from your opponent's Pokemon, move up to 3 Basic Energy cards from that Pokemon to your Benched Pokemon in any way you like.")
  assert.equal(baton.kind, 'beaten'); if (baton.kind === 'beaten') assert.deepEqual(baton.steps, [{ do: 'move energy', take: [{ n: 3, upTo: true, of: [{ is: 'energy', basic: true }] }], from: { who: 'attached' }, to: { side: 'you', at: 'bench', spread: true } }])
  const strip = read("[C] Strip: Discard up to 2 Pokemon Tool cards attached to your opponent's Pokemon.", 'Off', '100')
  assert.equal(strip.kind, 'attack'); if (strip.kind === 'attack') assert.deepEqual(strip.steps, [{ do: 'strip', take: [{ n: 2, upTo: true, of: [{ is: 'tool' }] }], from: { side: 'opponent', pick: 'all' } }])
  const bench = read('Choose a Pokemon on your Bench. Shuffle it and any cards attached to it into your deck.')
  assert.deepEqual(bench, { kind: 'play', steps: [{ do: 'pick up', take: { side: 'you', at: 'bench', pick: 1 }, to: { zone: 'deck', who: 'you' } }] })
  const any = read('[C] Home: Put any number of your Pokemon in play and all cards attached to them into your hand. (You can\'t use more than 1 GX attack in a game.)', 'Off', '100')
  assert.equal(any.kind, 'attack'); if (any.kind === 'attack') assert.deepEqual(any.steps, [{ do: 'pick up', take: { side: 'you', pick: 'all', upTo: true }, to: { zone: 'hand', who: 'you' } }])
  const relic = read('[C] Call: Search your deck for up to 2 Pokemon that evolve from an Item card that has \'\'Relic\'\' in its name and put them onto your Bench. Then, shuffle your deck.', 'Off', '100')
  assert.equal(relic.kind, 'attack'); if (relic.kind === 'attack') assert.deepEqual(relic.steps, [{ do: 'take', take: [{ n: 2, upTo: true, of: [{ is: 'pokemon', stage: 'evolution', evolvedFromLike: 'Relic' }] }], from: { zone: 'deck', who: 'you' }, to: { zone: 'bench', who: 'you' } }, { do: 'shuffle', who: 'you' }])
  const boots = read("If the Retreat Cost of the Pokemon this card is attached to is 3 or more, that Pokemon gets +20 HP and can't be Confused. (If that Pokemon is currently Confused, remove that Special Condition.)")
  assert.equal(boots.kind, 'always'); if (boots.kind === 'always') assert.deepEqual(boots.also, [{ rule: 'no conditions', on: { who: 'attached' }, which: ['confused'], cure: true }])
  const comma = read("As long as Probe is attached to a Pokemon, that Pokemon has no Weakness, If that Pokemon is damaged by an opponent's attack, discard this card at the end of the turn.", 'Probe')
  assert.equal(comma.kind, 'several'); if (comma.kind === 'several') assert.equal(comma.parts.length, 2)
  const caster = read("Until the end of your opponent's next turn, each Pokemon in play, in each player's hand, and in each player's discard pile has no Abilities. (This includes cards that come into play on that turn.)")
  assert.equal(caster.kind, 'play'); if (caster.kind === 'play') assert.deepEqual(caster.steps.map(s => s.do), ['lasting', 'lasting'])
  const duo = read('You cannot play this card by itself. You must combine 2 different Twin Core from your hand to play as 1 Stadium card.')
  assert.equal(duo.kind, 'ability'); if (duo.kind === 'ability') assert.deepEqual(duo.steps, [{ do: 'combine', n: 2, from: 'hand' }])
})

test('a search for a Stadium puts it in the hand and discards one in play; a Stadium can return to the hand', t => {
  const g = match(t, ['Seeker'], ['Plain'])
  g.stock(0, ['Arena', 'Plain'], g.rules.deck!)
  g.attack(0); g.pick(['Arena'])
  assert.ok(g.hand().includes('Arena')); assert.ok(!g.pile(g.rules.discard!, 0).includes('Arena'))
  const h = match(t, ['Seeker'], ['Plain'])
  h.lay('Arena'); h.stock(0, ['ArenaTwo', 'Plain'], h.rules.deck!)
  h.attack(0); h.pick(['ArenaTwo'])
  assert.ok(h.hand().includes('ArenaTwo')); assert.ok(!h.inStadium('Arena')); assert.ok(h.pile(h.rules.discard!, 0).includes('Arena'))
  const r = match(t, ['Plain'], ['Plain'], { hand: ['Returner'] }); r.lay('ArenaTwo')
  r.play('Returner')
  assert.ok(!r.inStadium('ArenaTwo')); assert.ok(r.hand().includes('ArenaTwo'))
})

test('before damage a Stadium in play may be discarded to change the base damage', t => {
  const yes = match(t, ['Sweeper'], ['Plain']); yes.lay('Arena')
  yes.attack(0); yes.choose('Yes')
  assert.equal(yes.harm('Plain'), 70); assert.ok(!yes.inStadium('Arena')); assert.ok(yes.pile(yes.rules.discard!, 0).includes('Arena'))
  const no = match(t, ['Sweeper'], ['Plain']); no.lay('Arena')
  no.attack(0); no.choose('No')
  assert.equal(no.harm('Plain'), 40); assert.ok(no.inStadium('Arena'))
  const none = match(t, ['Sweeper'], ['Plain'])
  none.attack(0); none.choose('Yes')
  assert.equal(none.harm('Plain'), 40)
})

test('a Tool that changes HP needs the called-for Retreat Cost', t => {
  const good = match(t, ['Long'], ['Blaze'], { on: { b: ['Fire Energy'] }, hand: ['Buff'] }); good.attach(0, 'Buff', 'Long')
  good.attack(1); assert.ok(!good.q(good.a) && !good.q(good.b), 'it takes 120 on 150 HP'); assert.ok(good.card('Long'))
  const bad = match(t, ['Short'], ['Blaze'], { on: { b: ['Fire Energy'] }, hand: ['Buff'] }); bad.attach(0, 'Buff', 'Short')
  bad.attack(1); assert.ok(bad.q(bad.a) || bad.q(bad.b), '100 HP is not enough without the bonus')
})

test('a Tool also needs the right Retreat Cost for its HP and clears Confusion', t => {
  const good = match(t, ['Short'], ['Poke'], { on: { b: ['Fire Energy'] }, hand: ['Boots'] }); good.attach(0, 'Boots', 'Short'); good.attack(1); assert.ok(!good.q(good.a) && !good.q(good.b))
  const bad = match(t, ['Weak'], ['Poke'], { on: { b: ['Fire Energy'] }, hand: ['Boots'] }); bad.attach(0, 'Boots', 'Weak'); bad.attack(1); assert.ok(bad.q(bad.a) || bad.q(bad.b))
})

test('a named Tool removes Retreat Cost and Weakness only from matching Pokemon V', t => {
  const g = match(t, ['Flarewing', 'Next'], ['Plain'], { hand: ['Badge'] }); g.attach(0, 'Badge', 'Flarewing'); g.away(); g.settle()
  assert.equal(g.slot('Flarewing'), 'bench')
  const hit = match(t, ['Flarewing'], ['Plain'], { on: { b: ['Fire Energy'] }, hand: ['Badge'] }); hit.attach(0, 'Badge', 'Flarewing'); hit.attack(1); assert.equal(hit.harm('Flarewing', 0), 50)
  const bare = match(t, ['Flarewing'], ['Plain'], { on: { b: ['Fire Energy'] } }); bare.attack(1); assert.equal(bare.harm('Flarewing', 0), 100)
  const wrong = match(t, ['OtherV'], ['Plain'], { on: { b: ['Fire Energy'] }, hand: ['Badge'] }); wrong.attach(0, 'Badge', 'OtherV'); wrong.attack(1); assert.equal(wrong.harm('OtherV', 0), 100)
})

test('a named Tool reduces the Prizes for its Knocked Out Pokemon V', t => {
  const g = match(t, ['Plain'], ['Flarewing', 'Dummy'], { on: { a: ['Fire Energy'], b: ['Ribbon'] } })
  g.stock(0, ['Plain', 'Plain', 'Plain'], 'Prizes')
  g.attack(0); g.settle()
  assert.equal(g.pile('Prizes', 0).length, 2, 'one Prize instead of two')
  const h = match(t, ['Plain'], ['OtherV', 'Dummy'], { on: { a: ['Fire Energy'], b: ['Ribbon'] } })
  h.stock(0, ['Plain', 'Plain', 'Plain', 'Plain'], 'Prizes')
  h.attack(0); h.settle()
  assert.equal(h.pile('Prizes', 0).length, 2, 'two Prizes are taken without the name')
})

test('a Tool may move Basic Energy from a Knocked Out Active Pokemon to the Bench', t => {
  const g = match(t, ['Blaze'], ['Long', 'BenchOne'], { on: { a: ['Fire Energy'], b: ['Baton', 'Fire Energy'] } })
  g.stock(0, ['Plain', 'Plain', 'Plain'], 'Prizes')
  g.attack(0)
  if (g.q(g.a) || g.q(g.b)) g.settle()
  assert.equal(g.card('Fire Energy', 1)?.on, g.card('BenchOne', 1)?.id)
  assert.ok(!g.card('Baton', 1))
})

test('a Tool reacts to enough damage from a Mega Evolution Pokemon ex and discards itself', t => {
  const g = match(t, ['Mega'], ['Plain'], { on: { a: ['Fire Energy'], b: ['Bomb'] } })
  g.attack(0)
  assert.equal(g.harm('Mega', 0), 120)
  assert.ok(!g.card('Bomb', 1))
  const no = match(t, ['Heavy'], ['Plain'], { on: { a: ['Fire Energy'], b: ['Bomb'] } })
  no.attack(0); assert.equal(no.harm('Heavy', 0), 0); assert.ok(no.card('Bomb', 1))
})

test('a Tool heals its Active Pokemon at the end of its turn, and another attaches Energy there', t => {
  const g = match(t, ['Next'], ['Plain'], { on: { a: ['Left'] } })
  g.card('Next').counters.white = 2
  g.a.do({ do: 'turnto', by: 1 }); assert.equal(g.harm('Next', 0), 10)
  const j = match(t, ['Next'], ['Plain'], { on: { a: ['Cup'] } })
  j.stock(0, ['Water Energy'], j.rules.discard!)
  j.a.do({ do: 'turnto', by: 1 })
  while (j.q(j.a) || j.q(j.b)) j.settle()
  assert.equal(j.card('Water Energy', 0)?.on, j.card('Next', 0)?.id)
})

test('Tools and Technical Machines in play may be chosen and discarded, counting the cards', t => {
  const g = match(t, ['Chant'], ['Next'], { on: { a: ['Fire Energy', 'Charm Bit', 'MachineCard'], b: ['Charm Bit', 'MachineCard'] } })
  g.attack(0)
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Charm Bit', 'Charm Bit', 'MachineCard', 'MachineCard'])
  g.pick(['Charm Bit', 'MachineCard'])
  assert.equal(g.harm('Next'), 40)
  assert.ok(g.pile(g.rules.discard!, 0).includes('Charm Bit') && g.pile(g.rules.discard!, 0).includes('MachineCard'))
  const s = match(t, ['Stripper'], ['Next', 'Dummy'], { on: { b: ['Charm Bit'], } }); s.attach(1, 'OtherTool', 'Dummy')
  s.attack(0); s.pick(['Charm Bit', 'OtherTool'])
  assert.ok(!s.card('Charm Bit', 1) && !s.card('OtherTool', 1))
})

test('stadium and Tool cards of the opponent may be cleared to prevent effects', t => {
  const g = match(t, ['Pulse'], ['Next'], { on: { a: ['Fire Energy'], b: ['Charm Bit'] } }); g.lay('Arena')
  g.attack(0)
  assert.ok(!g.card('Charm Bit', 1)); assert.ok(!g.inStadium('Arena')); assert.ok(g.pile(g.rules.discard!, 1).includes('Charm Bit'))
})

test('one may return any number of owned Pokemon with all attached cards to hand', t => {
  const g = match(t, ['ReturnAll', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'], b: [] }, hand: [] }); g.attach(0, 'Fire Energy', 'BenchOne'); g.attach(0, 'Charm Bit', 'BenchOne')
  g.attack(0); g.choose('Yes'); g.pick(['BenchOne'])
  assert.ok(g.hand().includes('BenchOne')); assert.ok(g.hand().includes('Fire Energy')); assert.ok(g.hand().includes('Charm Bit'))
})

test('a chosen Benched Pokemon and its cards may be shuffled into the deck, and a Pokemon may shuffle itself away', t => {
  const f = match(t, ['Plain', 'BenchOne', 'BenchTwo'], ['Plain'], { hand: ['Shuffler'] }); f.attach(0, 'Fire Energy', 'BenchOne'); f.play('Shuffler'); f.pick(['BenchOne'])
  assert.ok(f.pile(f.rules.deck!, 0).includes('BenchOne') && f.pile(f.rules.deck!, 0).includes('Fire Energy'))
  const v = match(t, ['Vanisher'], ['Plain'], { on: { a: ['Fire Energy'] } }); v.attack(0)
  assert.ok(v.pile(v.rules.deck!, 0).includes('Vanisher')); assert.ok(v.pile(v.rules.discard!, 0).includes('Fire Energy'))
  const n = match(t, ['HomeBench', 'BenchOne'], ['Plain'], { on: { a: ['Fire Energy'] } }); n.attach(0, 'Fire Energy', 'BenchOne'); n.attack(0)
  assert.ok(n.pile(n.rules.deck!, 0).includes('BenchOne') && n.pile(n.rules.deck!, 0).includes('Fire Energy'))
})

test('a Pokemon is shuffled away with all its cards at the end of the opponent\'s turn only with counters and tails', t => {
  for (const [counters, coin, gone] of [[1, false, true], [1, true, false], [0, false, false]] as const) {
    const g = match(t, ['Plain'], ['Scatter'], { on: { a: ['Fire Energy'] }, coins: coin as boolean })
    g.card('Scatter', 1).counters.white = counters
    g.a.do({ do: 'turnto', by: 1 }); g.settle()
    assert.equal(!g.card('Scatter', 1), gone, `${counters} counters, heads=${coin}`)
  }
})

test('a stadium and an attack can take away abilities or forbid playing while they last', t => {
  const g = match(t, ['Drawer'], ['Plain'], { hand: ['Caster'] })
  g.a.do({ do: 'ability', id: g.card('Drawer').id }); assert.ok(g.q(g.a)?.choices.some(c => c.port === 'power'), 'before the card an Ability may be used')
  while (g.q(g.a) || g.q(g.b)) g.settle()
  g.play('Caster'); while (g.q(g.a) || g.q(g.b)) g.settle()
  const before = g.hand().length
  g.a.do({ do: 'ability', id: g.card('Drawer').id })
  assert.ok(!g.q(g.a), 'the Ability is gone')
  assert.equal(g.hand().length, before)
  const h = match(t, ['Plain'], ['Hush'], { on: { b: ['Fire Energy'] }, hand: ['Caster'] })
  h.attack(1); h.settle()
  const held = h.hand().length
  h.play('Caster')
  assert.ok(h.hand().includes('Caster'), 'the Supporter cannot be played')
  assert.equal(h.hand().length, held)
})

test('a Stadium with a name in play changes effects, and a Dark Stadium reduces Prizes and stands firm', t => {
  const g = match(t, ['AegisDraw'], ['Plain']); g.lay('AegisField'); g.stock(0, ['Plain', 'Next', 'Dummy'], g.rules.deck!)
  g.attack(0); assert.ok(['Plain', 'Next', 'Dummy'].every(n => g.hand().includes(n)))
  const noDraw = match(t, ['AegisDraw'], ['Plain']); noDraw.lay('OtherField'); noDraw.stock(0, ['Plain', 'Next', 'Dummy'], noDraw.rules.deck!)
  noDraw.attack(0); assert.ok(!noDraw.hand().includes('Plain'))
  const h = match(t, ['AegisHit'], ['Plain'], { on: { a: ['Fire Energy'] } }); h.lay('AegisField'); h.attack(0); assert.equal(h.harm('Plain'), 60)
  const bare = match(t, ['AegisHit'], ['Plain'], { on: { a: ['Fire Energy'] } }); bare.attack(0); assert.equal(bare.harm('Plain'), 50)
  const d = match(t, ['Slayer'], ['DarkOne', 'Dummy'], { on: { a: ['Fire Energy'], b: ['Dark Energy'] } }); d.lay('DarkStadium'); d.stock(0, ['Plain', 'Plain', 'Plain', 'Plain'], 'Prizes')
  d.attack(0); d.settle(); assert.equal(d.pile('Prizes', 0).length, 3)
  const f = match(t, ['Plain'], ['Plain'], { hand: ['Blower'] }); f.lay('DarkStadium'); f.play('Blower'); assert.ok(f.inStadium('DarkStadium'))
})

test('a search for Fossils evolving from an Item card fills the Bench', t => {
  const g = match(t, ['FossilCall'], ['Plain'])
  g.stock(0, ['RelicKin', 'UnrelatedKin', 'RelicItem'], g.rules.deck!)
  g.attack(0); g.pick(['RelicKin'])
  assert.ok(g.card('RelicKin')); assert.ok(!g.card('UnrelatedKin'))
})

test('the opponent Active Pokemon may be discarded with all attached cards', t => {
  const g = match(t, ['Banish'], ['Next'], { on: { b: ['Charm Bit'] } })
  g.attack(0)
  assert.ok(!g.card('Next', 1) && !g.card('Charm Bit', 1))
  assert.ok(g.pile(g.rules.discard!, 1).includes('Next') && g.pile(g.rules.discard!, 1).includes('Charm Bit'))
  assert.ok(!g.pile(g.rules.discard!, 0).includes('Next'))
})

test('discarding Energy in this way lets the opponent shuffle its Active Pokemon away', t => {
  const g = match(t, ['Sandstorm'], ['Next', 'Dummy'], { on: { a: ['Fire Energy'], b: ['Charm Bit'] } })
  g.attack(0)
  const gone = [...g.pile(g.rules.deck!, 1), ...g.hand(1)]
  assert.ok(gone.includes('Next') && gone.includes('Charm Bit')); assert.ok(!g.card('Next', 1)); assert.equal(g.slot('Dummy', 1), 'active')
})

test('a coin may search a Pokemon and switch it with this one, keeping attached cards and putting the old one in the deck', t => {
  const g = match(t, ['Morpher'], ['Plain'], { on: { a: ['Fire Energy'] } }); g.stock(0, ['Next', 'Dummy'], g.rules.deck!)
  g.attack(0); g.pick(['Next'])
  assert.equal(g.slot('Next'), 'active'); assert.ok(!g.card('Morpher')); assert.ok(g.pile(g.rules.deck!, 0).includes('Morpher')); assert.equal(g.card('Fire Energy')?.on, g.card('Next')?.id)
})

test('an attack shuffles the chosen opposing Bench Pokemon, then this Pokemon with its cards', t => {
  const g = match(t, ['Flit', 'BenchOne'], ['Next', 'Dummy'], { on: { a: ['Fire Energy'], b: [] } }); g.attach(1, 'Charm Bit', 'Dummy')
  g.attack(0); g.settle()
  const foe = [...g.pile(g.rules.deck!, 1), ...g.hand(1)]
  assert.ok(foe.includes('Dummy') && foe.includes('Charm Bit'))
  assert.ok(g.pile(g.rules.deck!, 0).includes('Flit') && g.pile(g.rules.deck!, 0).includes('Fire Energy'))
})

test('a named Tool adds damage, and an attack does nothing when the Defending Pokemon has no Tool', t => {
  const g = match(t, ['NamedHit'], ['Plain'], { hand: ['Charm Bit'] }); g.attach(0, 'Charm Bit', 'NamedHit'); g.attack(0); assert.equal(g.harm('Plain'), 140)
  const bare = match(t, ['NamedHit'], ['Plain']); bare.attack(0); assert.equal(bare.harm('Plain'), 70)
  const tooled = match(t, ['ToolStrike'], ['Next'], { hand: ['Charm Bit'] }); tooled.attach(1, 'Charm Bit', 'Next'); tooled.attack(0); assert.equal(tooled.harm('Next'), 90)
  const notool = match(t, ['ToolStrike'], ['Next']); notool.attack(0); assert.equal(notool.harm('Next'), 0)
})
