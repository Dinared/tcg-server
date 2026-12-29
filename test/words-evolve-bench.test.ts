import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[-] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '120', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const STADIUM_RULE = 'This card stays in play when you play it. Discard this card if another Stadium card comes into play.'
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Fourth: mon(), Fifth: mon(), Sixth: mon(), Other: mon(),
  Seed: mon(), Sprout: mon(undefined, { Stage: 'Stage 1 - Seed' }), Bloom: mon(undefined, { Stage: 'Stage 2 - Sprout' }),
  Minnow: mon('[C] Quick Leap: Search your deck for an Evolution card named Fin or DarkFin and put it on Minnow. (This counts as evolving Minnow.) Shuffle your deck afterward.'),
  Fin: mon(undefined, { Stage: 'Stage 1 - Minnow' }), DarkFin: mon(undefined, { Stage: 'Stage 1 - Minnow' }),
  BasicA: mon(), BasicB: mon(), Alpha: mon(), Beta: mon(), Gamma: mon(), BabyOne: mon(undefined, { Stage: 'Basic (Baby)' }), EvoOne: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  OldOne: mon('Pokemon Power: Return. Once during your turn (before your attack), you may flip a coin. If heads, search your deck for a card named OldOne and put it on your Bench. Shuffle your deck afterward. Treat the new OldOne as a Basic Pokemon. This power can\'t be used if OldOne is Asleep, Confused, or Paralyzed (or if your Bench is full). | [F][C] Band: 10+ damage. Flip a coin. If heads, this attack does 10 damage plus 10 more damage for each Alpha, Beta, OldOne, and Gamma on your Bench.', { Stage: 'Stage 1 - Seed' }),
  RelicA: mon(undefined, { Stage: 'Stage 1 - Seed' }), RelicB: mon(undefined, { Stage: 'Stage 1 - Seed' }), RelicC: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  RelicD: mon(undefined, { Stage: 'Stage 1 - Seed' }), RelicE: mon(undefined, { Stage: 'Stage 1 - Seed' }), RelicF: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  Mote: mon(), 'Mote Plus': mon(),
  Spy: mon(undefined, { Stage: 'Basic (SP)' }), Spy2: mon(undefined, { Stage: 'Basic (SP)' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Darkness Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  'Special Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  Retreat1: mon(undefined, { 'Retreat Cost': '1' }),

  Manip: mon('Poke-Power: Manip. When you play Manip from your hand to evolve your Active Pokemon, you may put a Basic Pokemon (excluding Baby Pokemon) from your discard pile onto your Bench. Then, flip 3 coins. For each heads, choose a basic Energy card from your discard pile and attach it to that Pokemon. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Seed' }),
  Gather: mon('Poke-Power: Gather. Once during your turn (before your attack), when you play Gather from your hand to evolve 1 of your Pokemon, you may attach as many [W] Energy cards from your hand to Gather as you like. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Seed' }),
  Boat: mon('Ability: Boat. Once during your turn, when you play Boat from your hand to evolve 1 of your Pokemon, you may use this Ability. Each player puts a Basic Pokemon from their discard pile onto their Bench. (Your opponent puts a Basic Pokemon onto their Bench first.) | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Seed' }),
  Beacon: mon('Pokemon Power: Call. When you play Beacon from your hand, you may search your deck for a card with Mote in its name and put it onto your Bench. Shuffle your deck afterward. You can\'t use this power if your Bench is full. | [C] Hidden: 10 damage.'),
  Caller: mon('Poke-Power: Call. Once during your turn (before your attack), if Caller is on your Bench, you may flip coin. If heads, search your deck for any 1 Mote and put it onto your Bench. Shuffle your deck afterward. | [C] Hidden: 10 damage.'),
  Slick: mon('Poke-Body: Sticky. If Slick is switched or retreats to your Bench, move as many Energy cards attached to Slick as you like to the new Active Pokemon. | [-] Rollover: Switch this Pokemon with 1 of your Benched Pokemon. | [C] Lap: 20 damage.'),
  Vine: mon('Poke-Body: Pull. Once during your turn when Vine retreats, choose 1 of your opponent\'s Benched Pokemon and switch it with their Active Pokemon. | [-] Tap: 10 damage.', { 'Retreat Cost': '0' }),
  Surge: mon('[C] Calling Wave: Search your deck for up to 2 Tide and put them onto your Bench as Basic Pokemon. Put 2 damage counters on each of them. Shuffle your deck afterward.'),
  Tide: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  Zephyr: mon('[-] Drop Off: Put any 1 card from your discard pile into your hand. | [-] Lift Up: Search your deck for up to 2 Basic Pokemon and put them onto your Bench. For each Basic Pokemon you put onto your Bench, you may search your deck for a basic Energy card and attach it to that Pokemon. Shuffle your deck afterward. | [P][C] Bad Breeze: 40 damage. Flip a coin. If heads, the Defending Pokemon is now Confused and can\'t retreat during your opponent\'s next turn.'),
  Fetch: mon('[-] Call SP: Search your deck for up to 2 basic Pokemon SP and put them onto your Bench. Shuffle your deck afterward.'),
  Snagger: mon('[L] Snag Shock: Switch in 1 of your opponent\'s Benched Pokemon to the Active Spot. If you do, this attack does 60 damage to the new Active Pokemon, and then flip a coin. If heads, that Pokemon is now Paralyzed. | [C] Tap: 10 damage.'),
  Tangle: mon('[D] Collude: Switch in 1 of your opponent\'s Benched Pokemon to the Active Spot. If you do, this attack does 120 damage to the new Active Pokemon. If you didn\'t play Gadget from your hand during this turn, this attack does nothing. | [C] Tap: 10 damage.'),
  Gadget: item('Draw a card.'),
  Night: item('Flip a coin. If heads, put all cards in your hand on top of your deck. Then, search your deck for any 1 card and put it into your hand. Shuffle your deck afterward.'),
  Fossil: item('Flip a coin. If heads, search your deck for a RelicA, RelicB, RelicC, RelicD, RelicE, or RelicF and put it onto your Bench. Shuffle your deck afterward. If tails, put a RelicA, RelicB, RelicC, RelicD, RelicE, or RelicF from your hand onto your Bench. Treat the new Benched Pokemon as a Basic Pokemon.'),
  Warning: mon('[C] Alert: Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck. If your opponent\'s Active Pokemon is a Pokemon V, you may put up to 5 Basic Pokemon onto your Bench in this way instead.'),
  VCard: mon(undefined, { Stage: 'Basic (V)' }),
  Cave: stadium(`${STADIUM_RULE} If another card with the same name is in play, you can't play this card. | Once during each player's turn, that player may put a RelicA, RelicB, or RelicC onto his or her Bench from his or her hand. Treat the new Benched Pokemon as Basic Pokemon.`),
  Ruins: stadium(`${STADIUM_RULE} | Once during each player's turn (before attacking), that player may flip a coin. If heads, that player chooses 1 of his or her Evolved Pokemon in play and discards the top Evolution card from that Pokemon, devolving it.`),
  Park: stadium(`Whenever either player's Active Pokemon retreats, put any basic Energy that would be discarded into their hand instead of the discard pile. | ${STADIUM_RULE} If a Stadium with the same name is in play, you can't play this card.`),
}

const make = (t: TestContext, o: {
  anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; bHand?: string[]
  deck?: string[]; bDeck?: string[]; discard?: string[]; bDiscard?: string[]; coins?: boolean[]
} = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Next'], o.on, o.hand ?? []), { game } = g.room, rules = game.rules
  let coin = 0; game.coin = () => o.coins?.[coin++] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => { const f = CARDS[name]; assert.ok(f, name); return { plugin: 'pokemon', name, set: '', faces: ['x'], fields: f } }), zone, 'x') }
  add(o.deck ?? []); add(o.bDeck ?? [], 1); add(o.bHand ?? [], 1, HAND); add(o.discard ?? [], 0, rules.discard!); add(o.bDiscard ?? [], 1, rules.discard!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), who = (seat = 0) => (seat ? g.b : g.a)
  const raw = (zone: string, seat: number, name: string) => g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)
  const hand = (seat = 0) => pile(HAND, seat), deck = (seat = 0) => pile(rules.deck!, seat), gone = (seat = 0) => pile(rules.discard!, seat)
  const tied = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id && !q.under).map(q => g.data.prints[q.print].name).toSorted() : [] }
  const q = (seat = 0) => g.q(who(seat))
  const say = (label: string, seat = 0) => { const question = q(seat); assert.ok(question, `no question for ${label}`); const c = question.choices.find(x => x.label === label || x.label.startsWith(label)); assert.ok(c, `${label} is not among ${question.choices.map(x => x.label)}`); who(seat).do({ do: 'answer', step: question.step, port: c.port, value: c.value }) }
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const question = q(seat), cards: Card[] = question?.cards ?? []; assert.ok(question && question.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c = cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: question.step, port: 'pick', ids })
  }
  const auto = (seat = 0, once = false) => {
    for (let i = 0; i < (once ? 1 : 20) && q(seat); i++) {
      const question = q(seat)!
      if (question.cards) { const ok = question.cards.filter(c => c.ok); const n = Math.max(question.least ?? 1, 1); who(seat).do({ do: 'answer', step: question.step, port: 'pick', ids: ok.slice(0, Math.min(question.most ?? ok.length, n)).map(c => c.id) }) }
      else { const c = question.choices.find(x => x.port === 'yes') ?? question.choices[0]; who(seat).do({ do: 'answer', step: question.step, port: c.port, value: c.value }) }
    }
  }
  const tryAttack = (seat: number, name: string, free = false) => {
    const v = who(seat); if (free) v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const question = q(seat); if (!question) return false
    const c = question.choices.find(x => x.port === 'attack' && (x.label === name || x.label.startsWith(`${name} `) || x.label.startsWith(name)))
    if (!c) { const none = question.choices.find(x => x.port === 'no'); if (none) v.do({ do: 'answer', step: question.step, port: none.port, value: none.value }); return false }
    v.do({ do: 'answer', step: question.step, port: c.port, value: c.value }); return true
  }
  const attack = (seat: number, name: string) => tryAttack(seat, name, true)
  const retreat = (seat = 0, names: string[] = []) => {
    who(seat).do({ do: 'retreat' }); let picked = false
    for (let i = 0; i < 20 && q(seat); i++) {
      const question = q(seat)!
      if (question.cards) {
        const wanted = !picked && names.length ? names : null
        const ids = wanted ? wanted.map(n => { const c = question.cards!.find(x => x.ok && x.front.name === n); assert.ok(c, `${n} cannot be chosen among ${question.cards!.filter(x => x.ok).map(x => x.front.name)}`); return c.id }) : question.cards.filter(x => x.ok).slice(0, Math.max(question.least ?? 1, 1)).map(x => x.id)
        if (wanted) picked = true
        who(seat).do({ do: 'answer', step: question.step, port: 'pick', ids })
      } else {
        const c = question.choices.find(x => x.label === 'Retreat' || x.label === 'Yes' || x.port === 'yes') ?? question.choices[0]
        who(seat).do({ do: 'answer', step: question.step, port: c.port, value: c.value })
      }
    }
  }
  const attach = (name: string, to: string, seat = 0) => { if (!raw(HAND, seat, name)) add([name], seat, HAND); const c = raw(HAND, seat, name)!, was = game.data.turn.seat; if (seat) game.data.turn.seat = seat; who(seat).do({ do: 'attach', ids: [c.id], to: g.card(to, seat)!.id }); if (seat) game.data.turn.seat = was }
  const evolve = (name: string, onto: string, seat = 0) => { const v = who(seat), c = v.hand().find(x => x.front.name === name); assert.ok(c, `${name} in hand`); v.do({ do: 'evolve', id: c.id, on: g.card(onto, seat)!.id }) }
  const use = (name: string, seat = 0) => { const c = g.card(name, seat); assert.ok(c, name); who(seat).do({ do: 'ability', id: c.id }); const qq = q(seat); if (qq) { const c0 = qq.choices.find(x => x.port === 'power' && (x.label === 'Use it' || x.label.startsWith(name))) ?? qq.choices.find(x => x.port === 'power'); if (c0) who(seat).do({ do: 'answer', step: qq.step, port: c0.port, value: c0.value }) } }
  const play = (name: string, seat = 0) => g.put(who(seat), name, 1.32, -0.72, true)
  const stadiumKey = rules.zones.find(z => z.label === 'Stadium')!.key
  const playStadium = (name: string, seat = 0) => { const c = who(seat).hand().find(x => x.front.name === name)!; who(seat).do({ do: 'pile', ids: [c.id], zone: stadiumKey, at: 'top', ...(g.data.shared[stadiumKey]?.length ? { old: 'Discard' } : {}) }) }
  const stadiumAbility = (seat = 0) => { const id = Object.values(g.data.shared).flat()[0].id; who(seat).do({ do: 'ability', id }); const qq = q(seat); if (qq?.choices.some(x => x.port === 'power')) { const p = qq.choices.find(x => x.port === 'power' && (x.label === 'Use it' || x.label.startsWith('Use it'))) ?? qq.choices.find(x => x.port === 'power')!; who(seat).do({ do: 'answer', step: qq.step, port: p.port, value: p.value }) } }
  const log = (seat = 0) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => l.text).join('\n')
  const pass = (seat: number) => who(seat).do({ do: 'turnto', by: 1 })
  return { ...g, game, add, pile, raw, hand, deck, gone, tied, q, say, pick, auto, tryAttack, attack, retreat, attach, evolve, use, play, playStadium, stadiumAbility, log, pass }
}

test('the new evolution and bench wordings are read in full', () => {
  const names = ['Manip', 'Gather', 'Boat', 'Beacon', 'Caller', 'Slick', 'Vine', 'Surge', 'Zephyr', 'Fetch', 'Snagger', 'Tangle', 'Night', 'Fossil', 'Warning', 'Cave', 'Ruins', 'Park', 'OldOne']
  for (const name of names) {
    const f = CARDS[name], lines = readPokemon({ name, text: f.Text ?? '', hp: f.HP })
    assert.ok(lines.length && lines.every(l => l.kind !== 'manual'), `${name} is read in full: ${JSON.stringify(lines.filter(l => l.kind === 'manual'))}`)
  }
})

test('evolving onto the Active Spot lets a Basic from the discard pile come to the Bench with Energy', t => {
  const g = make(t, { anns: ['Seed'], hand: ['Manip'], discard: ['BasicA', 'BasicB', 'BabyOne', 'EvoOne', 'Water Energy', 'Water Energy', 'Fire Energy'], coins: [true, false, true] })
  g.evolve('Manip', 'Seed'); g.say('Use it')
  const first = g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted()
  assert.deepEqual(first, ['BasicA', 'BasicB'])
  g.pick(['BasicA']); g.pick(['Water Energy']); g.pick(['Fire Energy'])
  assert.ok(!g.q(0))
  assert.equal(g.slot('BasicA'), 'bench'); assert.deepEqual(g.tied('BasicA'), ['Fire Energy', 'Water Energy'])
  assert.ok(g.gone().includes('BabyOne') && g.gone().includes('EvoOne'), 'the excluded cards stay in the discard pile')
})

test('the same evolution trigger does not work from the Bench', t => {
  const g = make(t, { anns: ['Plain', 'Seed'], hand: ['Manip'], discard: ['BasicA'], coins: [true, false, true] })
  g.evolve('Manip', 'Seed')
  assert.ok(!g.q(0)); assert.equal(g.slot('Manip'), 'bench'); assert.ok(!g.card('BasicA'))
})

test('an evolution trigger attaches as many typed Energy as wanted from the hand', t => {
  const g = make(t, { anns: ['Seed'], hand: ['Gather', 'Water Energy', 'Water Energy', 'Fire Energy'] })
  g.evolve('Gather', 'Seed'); g.say('Use it')
  assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name), ['Water Energy', 'Water Energy'])
  g.pick(['Water Energy'])
  assert.ok(!g.q(0)); assert.deepEqual(g.tied('Gather'), ['Water Energy']); assert.deepEqual(g.hand(0).filter(n => n === 'Fire Energy' || n === 'Water Energy').toSorted(), ['Fire Energy', 'Water Energy'])
})

test('an evolution trigger lets the opponent put a Basic from their discard pile first', t => {
  const g = make(t, { anns: ['Seed'], bobs: ['Other'], hand: ['Boat'], discard: ['BasicA', 'BasicB'], bDiscard: ['Next', 'Third'] })
  g.evolve('Boat', 'Seed'); g.say('Use it')
  assert.ok(!g.q(0), 'our Basic is not chosen yet'); assert.ok(g.q(1)?.cards, 'the opponent chooses first')
  g.pick(['Next'], 1)
  assert.equal(g.slot('Next', 1), 'bench'); assert.ok(!g.card('BasicA'))
  assert.ok(g.q(0)?.cards); g.pick(['BasicA'])
  assert.ok(!g.q(0) && !g.q(1)); assert.equal(g.slot('BasicA'), 'bench'); assert.ok(!g.card('BasicB')); assert.ok(g.gone(0).includes('BasicB')); assert.ok(g.gone(1).includes('Third'))
})

test('playing a card from the hand searches for cards with that word in their names once', t => {
  const g = make(t, { anns: ['Plain'], hand: ['Beacon'], deck: ['Mote', 'Mote Plus', 'Other'] })
  g.put(g.a, 'Beacon', BENCH[0], BENCH[1], true)
  g.say('Use it'); g.pick(['Mote Plus'])
  assert.ok(!g.q(0)); assert.equal(g.slot('Mote Plus'), 'bench'); assert.ok(g.deck().includes('Mote'))
  const h = make(t, { anns: ['Plain', 'Next', 'Third', 'Fourth', 'Fifth'], hand: ['Beacon'], deck: ['Mote'] })
  h.put(h.a, 'Beacon', BENCH[0] + 4 * 0.66, BENCH[1], true)
  assert.ok(!h.q(0)); assert.ok(!h.card('Mote'))
})

test('a Bench power flips a coin and searches any one named card, but only on the Bench', t => {
  for (const heads of [true, false]) {
    const g = make(t, { anns: ['Plain', 'Caller'], deck: ['Mote', 'Mote Plus', 'Other'], coins: [heads] })
    g.use('Caller')
    if (heads) { assert.ok(g.q(0)?.cards); g.pick(['Mote']); assert.equal(g.slot('Mote'), 'bench'); assert.ok(g.deck().includes('Mote Plus')) } else { assert.ok(!g.q(0)); assert.ok(!g.card('Mote')) }
    assert.equal(g.slot('Caller'), 'bench')
  }
  const h = make(t, { anns: ['Caller'], deck: ['Mote'], coins: [true] })
  h.use('Caller'); assert.ok(!h.q(0)); assert.ok(!h.card('Mote'))
})

test('a named evolution search evolves from the deck and shuffles', t => {
  const g = make(t, { anns: ['Minnow'], deck: ['Fin', 'DarkFin', 'EvoOne', 'Other'] })
  g.attack(0, 'Quick Leap')
  assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['DarkFin', 'Fin'])
  g.pick(['Fin']); assert.ok(!g.q(0)); assert.equal(g.slot('Fin'), 'active'); assert.ok(g.card('Fin')); assert.match(g.log(), /shuffles/)
  const h = make(t, { anns: ['Minnow'], deck: ['Fin', 'DarkFin', 'Other'] })
  h.attack(0, 'Quick Leap'); h.pick(['DarkFin']); assert.equal(h.slot('DarkFin'), 'active')
})

test('searching for Basic SP takes only SP cards onto the Bench', t => {
  const g = make(t, { anns: ['Fetch'], deck: ['Spy', 'Spy2', 'Plain'] })
  g.attack(0, 'Call SP')
  assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Spy', 'Spy2'])
  g.pick(['Spy', 'Spy2']); assert.ok(!g.q(0)); assert.equal(g.slot('Spy'), 'bench'); assert.equal(g.slot('Spy2'), 'bench'); assert.ok(!g.card('Plain'))
})

test('a search onto the Bench marks its new Pokemon as Basic and puts 2 damage counters on each', t => {
  const g = make(t, { anns: ['Surge'], deck: ['Tide', 'Tide', 'Plain'] })
  g.attack(0, 'Calling Wave')
  g.pick(['Tide', 'Tide'])
  assert.ok(!g.q(0)); assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on && g.data.prints[c.print].name === 'Tide').length, 2)
  assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  assert.deepEqual(g.data.table.filter(c => c.holder === 0 && !c.on && g.data.prints[c.print].name === 'Tide' && c.counters.white).map(c => c.counters.white), [2, 2])
})

test('a Stadium puts chosen named cards from the hand onto the Bench as Basic', t => {
  const g = make(t, { anns: ['Plain'], hand: ['Cave', 'RelicA', 'RelicB'] })
  g.playStadium('Cave'); g.stadiumAbility(0); g.pick(['RelicA'])
  assert.ok(!g.q(0)); assert.equal(g.slot('RelicA'), 'bench'); assert.ok(g.hand(0).includes('RelicB')); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
})

test('a coin item puts a named card on the Bench as Basic from deck or hand', t => {
  const heads = make(t, { anns: ['Plain'], hand: ['Fossil'], deck: ['RelicB', 'Other'], coins: [true] })
  heads.play('Fossil'); heads.pick(['RelicB'])
  assert.ok(!heads.q(0)); assert.equal(heads.slot('RelicB'), 'bench'); assert.match(JSON.stringify(heads.data.marks), /counts as basic/)
  const tails = make(t, { anns: ['Plain'], hand: ['Fossil', 'RelicA'], deck: ['Other'], coins: [false] })
  tails.play('Fossil')
  assert.ok(!tails.q(0)); assert.equal(tails.slot('RelicA'), 'bench'); assert.match(JSON.stringify(tails.data.marks), /counts as basic/)
})

test('a Stadium flips a coin to devolve one of its player Evolved Pokemon into the discard pile', t => {
  const heads = make(t, { anns: ['Seed'], hand: ['Ruins', 'Sprout'], coins: [true] })
  heads.playStadium('Ruins'); heads.evolve('Sprout', 'Seed'); heads.stadiumAbility(0)
  assert.ok(!heads.q(0)); assert.equal(heads.slot('Seed'), 'active'); assert.ok(heads.gone().includes('Sprout')); assert.ok(!heads.card('Sprout'))
  const tails = make(t, { anns: ['Seed'], hand: ['Ruins', 'Sprout'], coins: [false] })
  tails.playStadium('Ruins'); tails.evolve('Sprout', 'Seed'); tails.stadiumAbility(0)
  assert.ok(!tails.q(0)); assert.equal(tails.slot('Sprout'), 'active'); assert.ok(!tails.gone().includes('Sprout'))
})

test('an attack switches the opposing Pokemon in and damages and paralyzes only the new Active Pokemon', t => {
  for (const heads of [true, false]) {
    const g = make(t, { anns: ['Snagger'], bobs: ['Plain', 'Next', 'Third'], coins: [heads] })
    g.attack(0, 'Snag Shock'); assert.ok(g.q(0)?.cards); g.pick(['Next'])
    assert.ok(!g.q(0)); assert.equal(g.slot('Next', 1), 'active'); assert.equal(g.harm('Next'), 60); assert.equal(g.harm('Plain'), 0)
    assert.equal(!!g.card('Next', 1).turn, heads)
  }
  const none = make(t, { anns: ['Snagger'], bobs: ['Plain'] })
  none.attack(0, 'Snag Shock'); assert.ok(!none.q(0)); assert.equal(none.slot('Plain', 1), 'active'); assert.equal(none.harm('Plain'), 0)
})

test('an attack does nothing unless its named card was played this turn, and that check ends with the turn', t => {
  const notPlayed = make(t, { anns: ['Tangle'], bobs: ['Plain', 'Next', 'Third'], hand: ['Gadget'] })
  notPlayed.attack(0, 'Collude')
  assert.ok(!notPlayed.q(0)); assert.equal(notPlayed.slot('Plain', 1), 'active'); assert.equal(notPlayed.harm('Plain'), 0)
  const played = make(t, { anns: ['Tangle'], bobs: ['Plain', 'Next', 'Third'], hand: ['Gadget'] })
  played.play('Gadget'); played.attack(0, 'Collude'); played.pick(['Next'])
  assert.equal(played.slot('Next', 1), 'active'); assert.equal(played.harm('Next'), 120)
  const later = make(t, { anns: ['Tangle'], bobs: ['Plain', 'Next', 'Third'], hand: ['Gadget'] })
  later.play('Gadget'); later.pass(0); later.pass(1); later.attack(0, 'Collude')
  assert.equal(later.slot('Plain', 1), 'active'); assert.equal(later.harm('Plain'), 0)
})

test('an attack that returns a card and searches takes cards from the hand, then the deck', t => {
  const g = make(t, { anns: ['Plain'], hand: ['Night', 'Next', 'Third'], deck: ['Fourth', 'Other'], coins: [true] })
  g.play('Night')
  assert.ok(g.q(0)?.cards); g.pick(['Other'])
  assert.ok(!g.q(0)); assert.ok(g.deck().includes('Next') && g.deck().includes('Third')); assert.ok(g.hand(0).includes('Other'))
  const h = make(t, { anns: ['Plain'], hand: ['Night', 'Next'], deck: ['Other'], coins: [false] })
  h.play('Night'); assert.ok(!h.q(0)); assert.deepEqual(h.hand(0).filter(n => n === 'Next'), ['Next'])
})

test('a warning searches one Basic normally and up to five against a V', t => {
  const plain = make(t, { anns: ['Warning'], bobs: ['Plain'], deck: ['BasicA', 'BasicB', 'Other'] })
  plain.attack(0, 'Alert'); assert.equal(plain.q(0)!.most, 1); plain.pick(['BasicA'])
  assert.equal(plain.slot('BasicA'), 'bench'); assert.ok(!plain.card('BasicB'))
  const v = make(t, { anns: ['Warning'], bobs: ['VCard'], deck: ['BasicA', 'BasicB', 'Third', 'Other'] })
  v.attack(0, 'Alert'); assert.equal(v.q(0)!.most, 4); v.pick(['BasicA', 'BasicB'])
  assert.ok(!v.q(0)); assert.equal(v.slot('BasicA'), 'bench'); assert.equal(v.slot('BasicB'), 'bench')
})

test('Lift Up puts up to two Basics on the Bench and may attach one basic Energy to each', t => {
  const g = make(t, { anns: ['Zephyr'], deck: ['BasicA', 'BasicB', 'Water Energy', 'Fire Energy', 'EvoOne'] })
  g.attack(0, 'Lift Up')
  assert.deepEqual(g.q(0)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['BasicA', 'BasicB'])
  g.pick(['BasicA', 'BasicB'])
  g.pick(['Water Energy'])
  g.pick(['Fire Energy'])
  assert.ok(!g.q(0)); assert.deepEqual(g.tied('BasicA'), ['Water Energy']); assert.deepEqual(g.tied('BasicB'), ['Fire Energy'])
  const h = make(t, { anns: ['Zephyr'], deck: ['BasicA', 'Water Energy', 'EvoOne'] })
  h.attack(0, 'Lift Up'); h.pick(['BasicA']); h.pick([])
  assert.ok(!h.q(0)); assert.equal(h.slot('BasicA'), 'bench'); assert.deepEqual(h.tied('BasicA'), [])
})

test('a coin ability brings a named copy to the Bench as Basic, and an attack counts it among other names', t => {
  const g = make(t, { anns: ['OldOne'], deck: ['OldOne', 'Other'], coins: [true] })
  g.use('OldOne'); assert.ok(g.q(0)?.cards); g.pick(['OldOne'])
  assert.ok(!g.q(0)); assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on && g.data.prints[c.print].name === 'OldOne').length, 2); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  const full = make(t, { anns: ['OldOne', 'Alpha', 'Beta', 'Gamma', 'Third', 'Fourth'], deck: ['OldOne'], coins: [true] })
  full.use('OldOne'); assert.ok(!full.q(0)); assert.equal(full.data.table.filter(c => c.holder === 0 && !c.on && full.data.prints[c.print].name === 'OldOne').length, 1); assert.match(full.said() ?? '', /can't be used now/)
  const attack = make(t, { anns: ['OldOne', 'Alpha', 'Beta', 'Gamma', 'OldOne'], bobs: ['Other'], coins: [true] })
  attack.attack(0, 'Band'); assert.equal(attack.harm('Other'), 50)
  const tails = make(t, { anns: ['OldOne', 'Alpha', 'Beta', 'Gamma', 'OldOne'], bobs: ['Other'], coins: [false] })
  tails.attack(0, 'Band'); assert.equal(tails.harm('Other'), 10)
})

test('a coin heads on the wind leaves the opposing Active Pokemon unable to retreat, and it ends after that turn', t => {
  const g = make(t, { anns: ['Zephyr'], bobs: ['Retreat1', 'Next'], on: { b: ['Fire Energy'] }, coins: [true] })
  g.attack(0, 'Bad Breeze')
  assert.ok(g.card('Retreat1', 1).turn); assert.equal(g.harm('Retreat1'), 40)
  g.retreat(1, ['Fire Energy'])
  assert.equal(g.slot('Retreat1', 1), 'active'); assert.match(g.log(1), /can't retreat/)
  g.pass(1); g.pass(0); g.retreat(1, ['Fire Energy'])
  assert.equal(g.slot('Next', 1), 'active'); assert.ok(g.gone(1).includes('Fire Energy'))
  const tails = make(t, { anns: ['Zephyr'], bobs: ['Retreat1', 'Next'], on: { b: ['Fire Energy'] }, coins: [false] })
  tails.attack(0, 'Bad Breeze'); tails.retreat(1, ['Fire Energy'])
  assert.equal(tails.slot('Next', 1), 'active')
})

test('a retreating body switches the opponent Benched Pokemon in', t => {
  const g = make(t, { anns: ['Vine', 'Plain'], bobs: ['Next', 'Third', 'Fourth'] })
  g.a.do({ do: 'retreat' }); g.say('Retreat')
  assert.equal(g.slot('Plain', 0), 'active'); assert.ok(g.q(0)?.cards)
  g.pick(['Third'])
  assert.ok(!g.q(0)); assert.equal(g.slot('Third', 1), 'active'); assert.equal(g.slot('Next', 1), 'bench'); assert.equal(g.slot('Vine', 0), 'bench')
})

test('Slick moves Energy to the new Active Pokemon when it switches or retreats', t => {
  const switched = make(t, { anns: ['Slick', 'Plain'], on: { a: ['Fire Energy', 'Water Energy'] } })
  switched.attack(0, 'Rollover'); switched.pick(['Fire Energy'])
  assert.equal(switched.slot('Plain'), 'active'); assert.deepEqual(switched.tied('Plain'), ['Fire Energy']); assert.deepEqual(switched.tied('Slick'), ['Water Energy'])
  const retreated = make(t, { anns: ['Slick', 'Plain'], on: { a: ['Fire Energy', 'Water Energy'] } })
  retreated.retreat(0, ['Water Energy'])
  assert.equal(retreated.slot('Plain'), 'active'); assert.deepEqual(retreated.tied('Plain'), ['Water Energy']); assert.deepEqual(retreated.tied('Slick'), ['Fire Energy'])
})

test('a Stadium puts basic Energy paid to retreat into the hand, but not Special Energy', t => {
  const basic = make(t, { anns: ['Retreat1', 'Plain'], hand: ['Park'], on: { a: ['Fire Energy'] } })
  basic.playStadium('Park'); basic.retreat(0, ['Fire Energy'])
  assert.equal(basic.slot('Plain'), 'active'); assert.ok(basic.hand(0).includes('Fire Energy')); assert.ok(!basic.gone(0).includes('Fire Energy'))
  const special = make(t, { anns: ['Retreat1', 'Plain'], hand: ['Park'], on: { a: ['Special Energy'] } })
  special.playStadium('Park'); special.retreat(0, ['Special Energy'])
  assert.equal(special.slot('Plain'), 'active'); assert.ok(special.gone(0).includes('Special Energy')); assert.ok(!special.hand(0).includes('Special Energy'))
  const theirs = make(t, { anns: ['Plain'], bobs: ['Retreat1', 'Next'], hand: ['Park'], on: { b: ['Water Energy'] } })
  theirs.playStadium('Park'); theirs.pass(0); theirs.retreat(1, ['Water Energy'])
  assert.equal(theirs.slot('Next', 1), 'active'); assert.ok(theirs.hand(1).includes('Water Energy')); assert.ok(!theirs.gone(1).includes('Water Energy'))
})
