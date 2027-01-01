import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { HAND } from '../../shared/zones.ts'
import { match as duel } from '../duel.ts'
import type { Scenario, Variant } from './_types.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })

const names = (g: ReturnType<typeof duel>, zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)

/** Adds cards to a seat's pile and returns nothing. */
const stock = (g: ReturnType<typeof duel>, seat: number, zone: string, cards: Record<string, Record<string, string>>, list: string[]) => {
  for (const name of list) g.room.game.add(seat, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] }], zone, 'x')
}

const idOf = (g: ReturnType<typeof duel>, seat: number, zone: string, name: string) => {
  const card = g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)
  assert.ok(card, `${name} is in seat ${seat} ${zone}`)
  return card.id
}

const pass = (g: ReturnType<typeof duel>, seat: number) => (seat === 0 ? g.a : g.b).do({ do: 'turnto', by: 1 })

/** Picks exactly these card names from the question on the given seat. */
const pickNames = (g: ReturnType<typeof duel>, seat: number, ...want: string[]) => {
  const v = seat === 0 ? g.a : g.b, q = g.q(v)
  assert.ok(q?.cards, 'a card choice is asked')
  const cards = q!.cards as { id: string; ok: boolean; front?: { name?: string } | null }[], ids: string[] = []
  for (const name of want) {
    const found: (typeof cards)[number] | undefined = cards.find(c => c.ok && (c.front?.name ?? '') === name && !ids.includes(c.id))
    assert.ok(found, `${name} can be chosen from ${cards.filter(c => c.ok).map(c => c.front?.name).join(', ')}`)
    ids.push(found.id)
  }
  v.do({ do: 'answer', step: q!.step, port: 'pick', ids })
}

/** Answers the pending question on a seat with the first choice whose label starts with the given text, or the first port. */
const choose = (g: ReturnType<typeof duel>, seat: number, label?: string, port?: string) => {
  const v = seat === 0 ? g.a : g.b, q = g.q(v)
  assert.ok(q && q.choices?.length, 'a choice is asked')
  const c = (label ? q!.choices.find(c => c.label.startsWith(label)) : undefined) ?? (port ? q!.choices.find(c => c.port === port) : undefined) ?? q!.choices[0]
  v.do({ do: 'answer', step: q!.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}

const attackWith = (g: ReturnType<typeof duel>, seat: number, label: string) => {
  const v = seat === 0 ? g.a : g.b
  v.do({ do: 'attack' })
  const q = g.q(v)
  if (!q) return
  const c = q.choices?.find(c => c.port === 'attack' && c.label.startsWith(label))
  assert.ok(c, `${label} is offered among ${q.choices?.map(c => c.label).join(', ')}`)
  v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}

/** Answers questions until none is pending on either seat, always using `say` if it returns a name to pick or label to choose. */
const settle = (g: ReturnType<typeof duel>, say?: (seat: number, q: NonNullable<ReturnType<typeof g.q>>) => string | string[] | undefined) => {
  for (let i = 0; i < 30; i++) {
    const seat = g.q(g.a) ? 0 : g.q(g.b) ? 1 : -1
    if (seat < 0) return
    const v = seat === 0 ? g.a : g.b, q = g.q(v)!
    if (q.cards) {
      const ok = q.cards.filter(c => c.ok), want = say?.(seat, q), wanted = typeof want === 'string' ? [want] : Array.isArray(want) ? want : []
      const ids: string[] = []
      for (const name of wanted) { const c = ok.find(c => (c.front?.name ?? '') === name && !ids.includes(c.id)); assert.ok(c, `${name} can be chosen`); ids.push(c.id) }
      for (const c of ok) if (ids.length < Math.max(1, q.least ?? 0) && !ids.includes(c.id)) ids.push(c.id)
      v.do({ do: 'answer', step: q.step, port: 'pick', ids })
    } else {
      const want = say?.(seat, q), label = typeof want === 'string' ? want : undefined
      const c = (label ? q.choices.find(c => c.label.startsWith(label)) : undefined) ?? q.choices[0]
      v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
    }
  }
  assert.fail('the questions do not end')
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2145/a: Team Rocket's Ampharos — Darkest Impulse triggers for each evolution in a turn, and does not stack.
// Q: Can I put 4 damage counters on both evolving Pokemon if they evolve two Pokemon from hand during the same turn?
// A: Yes. "Doesn't stack" only means two Ampharos would not both apply.
// --------------------------------------------------------------------------------------------------------------------
const DARKEST: Record<string, Record<string, string>> = {
  Ampharos: mon("Ability: Darkest Impulse. Whenever your opponent plays a Pokemon from their hand to evolve 1 of their Pokemon, put 4 damage counters on that Pokemon. The effect of Darkest Impulse doesn't stack. | [C] Tap: 10 damage.", { Stage: 'Stage 2 - Flaaffy', HP: '150', Type: 'Lightning' }),
  ZubatA: mon('[C] Tap: 10 damage.', { HP: '50', Type: 'Grass' }),
  ZubatB: mon('[C] Tap: 10 damage.', { HP: '50', Type: 'Grass' }),
  GolbatA: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - ZubatA', HP: '80', Type: 'Grass' }),
  GolbatB: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - ZubatB', HP: '80', Type: 'Grass' }),
}
const evolveFrom = (g: ReturnType<typeof duel>, seat: number, from: string, to: string) => {
  const host = g.card(from, seat)
  assert.ok(host, `${from} is in play`)
  delete (host as unknown as { since?: number }).since
  const v = seat === 0 ? g.a : g.b
  v.do({ do: 'evolve', id: idOf(g, seat, HAND, to), on: host.id })
}
const darkest: Variant = {
  name: 'rule',
  expected: 'One Ampharos puts 4 damage counters on each of two Pokemon evolved from the hand in the same turn, while two Ampharos put 4 and not 8 on one evolving Pokemon.',
  run: t => {
    // One Ampharos, two evolutions from Bob's hand in the same turn.
    const g = duel(t, DARKEST, ['Ampharos'], ['ZubatA', 'ZubatB'], {}, [])
    stock(g, 1, HAND, DARKEST, ['GolbatA', 'GolbatB'])
    pass(g, 0)
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    evolveFrom(g, 1, 'ZubatA', 'GolbatA')
    evolveFrom(g, 1, 'ZubatB', 'GolbatB')
    assert.equal(g.harm('GolbatA', 1), 40, 'the first evolving Pokemon got 4 damage counters')
    assert.equal(g.harm('GolbatB', 1), 40, 'the second evolving Pokemon also got 4 damage counters')

    // Two Ampharos, one evolution: the Ability does not stack.
    const h = duel(t, DARKEST, ['Ampharos', 'Ampharos'], ['ZubatA'], {}, [])
    stock(h, 1, HAND, DARKEST, ['GolbatA'])
    pass(h, 0)
    evolveFrom(h, 1, 'ZubatA', 'GolbatA')
    assert.equal(h.harm('GolbatA', 1), 40, 'only one Darkest Impulse applied, for 4 damage counters')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2149/a: Team Rocket's Porygon-Z — Reconstitute.
// Q: Can I use Team Rocket's Porygon-Z's "Reconstitute" Ability to discard two cards from my hand if I have no cards in
// my deck? A: No, because the discard is a cost to use its Ability. If you aren't able to draw a card, then you can't
// just pay the cost of the Ability.
// --------------------------------------------------------------------------------------------------------------------
const RECONSTITUTE: Record<string, Record<string, string>> = {
  'Porygon-Z': mon('Ability: Reconstitute. Once during your turn, you may discard 2 cards from your hand in order to draw a card. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Porygon2', HP: '150' }),
  A: mon(), B: mon(), Pad: mon(),
}
const reconstitute: Variant = {
  name: 'rule',
  expected: 'With an empty deck Reconstitute is refused before its discard cost is paid; with a card in the deck it discards 2 cards from the hand and draws 1.',
  run: t => {
    const g = duel(t, RECONSTITUTE, ['Porygon-Z'], ['A'], {}, ['A', 'B'])
    assert.equal(names(g, HAND).length, 2, 'Ann has two cards in hand')
    g.a.got = []
    g.a.do({ do: 'ability', id: g.card('Porygon-Z')!.id })
    assert.equal(g.q(g.a) ?? null, null, 'the Ability is refused without a question')
    assert.deepEqual(names(g, g.room.game.rules.discard!), [], 'no card was discarded for the cost')
    assert.equal(names(g, HAND).length, 2, 'both cards remain in hand')
    assert.match(g.said() ?? '', /Reconstitute of Porygon-Z would do nothing now/, 'the refusal is announced')

    const h = duel(t, RECONSTITUTE, ['Porygon-Z'], ['A'], {}, ['A', 'B'])
    stock(h, 0, h.room.game.rules.deck!, RECONSTITUTE, ['Pad'])
    h.a.do({ do: 'ability', id: h.card('Porygon-Z')!.id })
    if (h.q(h.a)?.choices?.some(c => c.port === 'power')) choose(h, 0, undefined, 'power')
    settle(h, (_seat, q) => (q.cards ? 'A' : undefined))
    assert.deepEqual(names(h, h.room.game.rules.discard!).toSorted(), ['A', 'B'], 'both cards were discarded for the cost')
    assert.deepEqual(names(h, HAND), ['Pad'], 'one card was drawn from the deck')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2151/a: Team Rocket's Orbeetle — Rocket Brain.
// Q: Must the damage also move to another Team Rocket's Pokemon? A: No, it can go to any of your Pokemon.
// --------------------------------------------------------------------------------------------------------------------
const ROCKET_BRAIN: Record<string, Record<string, string>> = {
  Orbeetle: mon("Ability: Rocket Brain. As often as you like during your turn, you may move 1 damage counter from 1 of your Team Rocket's Pokemon to another of your Pokemon. | [C] Tap: 10 damage.", { Stage: 'Stage 2 - Dottler', HP: '130', Type: 'Psychic' }),
  "Team Rocket's Grimer": mon('[C] Tap: 10 damage.', { HP: '80', Type: 'Darkness' }),
  Target: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Psychic' }),
  Other: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Psychic' }),
}
const rocketBrain: Variant = {
  name: 'rule',
  expected: 'Rocket Brain moves a damage counter from a damaged Team Rocket\'s Pokemon onto a non-Team Rocket\'s Pokemon of yours.',
  run: t => {
    const g = duel(t, ROCKET_BRAIN, ["Team Rocket's Grimer", 'Orbeetle', 'Target'], ['Other'], {}, [])
    g.card("Team Rocket's Grimer")!.counters.white = 1
    g.card('Target')!.counters.white = 1
    g.a.do({ do: 'ability', id: g.card('Orbeetle')!.id })
    // If the Ability is offered as a use, take it.
    if (g.q(g.a)?.choices?.some(c => c.port === 'power')) choose(g, 0, undefined, 'power')
    // The damaged Target is not Team Rocket's, so the source was settled to the only eligible Team Rocket's Pokemon, Grimer, without asking.
    const dest = g.q(g.a)
    assert.ok(dest?.cards, 'the destination is chosen')
    const ok = dest!.cards!.filter(c => c.ok).map(c => c.front?.name ?? '')
    assert.ok(ok.includes('Target'), 'the non-Team Rocket\'s Target is a legal destination')
    assert.ok(!ok.includes("Team Rocket's Grimer"), 'the source cannot be the destination')
    pickNames(g, 0, 'Target')
    assert.equal(g.harm("Team Rocket's Grimer", 0), 0, 'the source lost its damage counter')
    assert.equal(g.harm('Target', 0), 20, 'Target, which is not Team Rocket\'s, gained the counter')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2170/a: Okidogi — Adrena-Power with Luminous Energy and a Basic Fighting Energy.
// Q: Can Good Punch do 170 and also get the +100 HP? A: Yes, Luminous provides every type at all times.
// --------------------------------------------------------------------------------------------------------------------
const LUMINOUS = { Stage: 'Energy - Special', Text: 'As long as this card is attached to a Pokemon, it provides every type of Energy but provides only 1 Energy at a time. If the Pokemon this card is attached to has any other Special Energy attached, this card provides [C] Energy instead.' }
const ADRENA: Record<string, Record<string, string>> = {
  Okidogi: mon("Ability: Adrena-Power. If this Pokemon has any [D] Energy attached, it gets +100 HP, and the attacks it uses do 100 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance). | [F][C] Good Punch: 70 damage.", { HP: '130', Type: 'Fighting', 'Retreat Cost': '1' }),
  Dummy: mon('[C] Whack: 130 damage.', { HP: '300', Type: 'Fire', 'Retreat Cost': '1' }),
  'Fighting Energy': energy,
  'Fire Energy': energy,
  'Luminous Energy': LUMINOUS,
}
const adrenaPower: Variant = {
  name: 'rule',
  expected: 'With Luminous Energy and a Basic Fighting Energy, Adrena-Power gives +100 HP and Good Punch does 170 damage.',
  run: t => {
    const g = duel(t, ADRENA, ['Okidogi'], ['Dummy'], { a: ['Luminous Energy', 'Fighting Energy'], b: ['Fire Energy'] }, [])
    stock(g, 0, g.room.game.rules.deck!, ADRENA, Array.from({ length: 12 }, () => 'Fire Energy'))
    stock(g, 1, g.room.game.rules.deck!, ADRENA, Array.from({ length: 12 }, () => 'Fire Energy'))
    // Bob's 130 damage would Knock Out a 130 HP Okidogi. Adrena-Power's +100 HP keeps it alive.
    pass(g, 0)
    attackWith(g, 1, 'Whack')
    assert.equal(g.harm('Okidogi', 0), 130, 'Okidogi took 130 damage')
    assert.ok(g.card('Okidogi'), 'the +100 HP from Adrena-Power kept Okidogi in play')
    assert.equal(g.data.turn.seat, 0, 'Ann\'s attack follows Bob\'s')
    // Ann's attack on the next turn: Good Punch 70 + 100 from Adrena-Power.
    attackWith(g, 0, 'Good Punch')
    assert.equal(g.harm('Dummy', 1), 170, 'Good Punch did 70 plus the 100 from Adrena-Power')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2179/a and modern/2180/a: Conkeldurr — Craftsmanship.
// 2179: Luminous Energy is a Special Energy and provides every type, so it gives +40 HP.
// 2180: Prism Energy provides only Colorless on a non-Basic, so it does not give +40 HP.
// --------------------------------------------------------------------------------------------------------------------
const CRAFTSMANSHIP: Record<string, Record<string, string>> = {
  Conkeldurr: mon('Ability: Craftsmanship. This Pokemon gets +40 HP for each [F] Energy attached to it. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Timburr', HP: '130', Type: 'Fighting' }),
  Hitter: mon('[C] Smack: 130 damage.'),
  'Fighting Energy': energy,
  'Luminous Energy': LUMINOUS,
  'Prism Energy': { Stage: 'Energy - Special', Text: 'As long as this card is attached to a Pokemon, it provides [C] Energy. If this card is attached to a Basic Pokemon, this card provides every type of Energy but provides only 1 Energy at a time.' },
}
const craftsmanshipLuminous: Variant = {
  name: 'rule',
  expected: 'Luminous Energy is the only Special Energy attached to Conkeldurr and counts as a Fighting Energy, so Craftsmanship gives +40 HP.',
  run: t => {
    const g = duel(t, CRAFTSMANSHIP, ['Hitter'], ['Conkeldurr'], { a: ['Fighting Energy'], b: ['Luminous Energy'] }, [])
    assert.equal(g.data.table.filter(c => c.on === g.card('Conkeldurr', 1)!.id).length, 1, 'Luminous Energy is attached')
    attackWith(g, 0, 'Smack')
    assert.ok(g.card('Conkeldurr', 1), 'Conkeldurr survives 130 damage with the +40 HP')
    assert.equal(g.harm('Conkeldurr', 1), 130, 'it has 130 damage on it')
    // A Basic Fighting Energy is also a Fighting Energy and gives the same +40 HP.
    const h = duel(t, CRAFTSMANSHIP, ['Hitter'], ['Conkeldurr'], { a: ['Fighting Energy'], b: ['Fighting Energy'] }, [])
    attackWith(h, 0, 'Smack')
    assert.ok(h.card('Conkeldurr', 1), 'the Basic Fighting Energy also gives +40 HP')
  },
}
const craftsmanshipPrism: Variant = {
  name: 'rule',
  expected: 'Prism Energy attached to the non-Basic Conkeldurr provides only Colorless, so Craftsmanship gives no HP and 130 damage Knocks it Out; a Basic Fighting Energy does give +40 HP.',
  run: t => {
    const g = duel(t, CRAFTSMANSHIP, ['Hitter'], ['Conkeldurr'], { a: ['Fighting Energy'], b: ['Prism Energy'] }, [])
    attackWith(g, 0, 'Smack')
    // Conkeldurr has 130 HP and no bonus. Bob is asked whether it is Knocked Out.
    const q = g.q(g.b)
    assert.ok(q?.choices.some(c => c.port === 'out'), 'Conkeldurr is Knocked Out by 130 damage with Prism Energy attached')
    choose(g, 1, undefined, 'out')
    assert.ok(!g.card('Conkeldurr', 1), 'Conkeldurr left play')

    // Control: with a Basic Fighting Energy it has 170 HP and survives the same 130 damage.
    const h = duel(t, CRAFTSMANSHIP, ['Hitter'], ['Conkeldurr'], { a: ['Fighting Energy'], b: ['Fighting Energy'] }, [])
    attackWith(h, 0, 'Smack')
    assert.ok(h.card('Conkeldurr', 1), 'with a Fighting Energy Conkeldurr survives 130 damage')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2216/a: Mega Venusaur ex — Solar Transfer moves only a Basic [G] Energy, not Special Energy that provides [G].
// --------------------------------------------------------------------------------------------------------------------
const SOLAR: Record<string, Record<string, string>> = {
  MegaVenusaur: mon('Ability: Solar Transfer. As often as you like during your turn, you may move a Basic [G] Energy from 1 of your Pokemon to another of your Pokemon. | [C] Tap: 10 damage.', { Stage: 'Stage 2 (ex) (Mega) - Ivysaur', HP: '250', Type: 'Grass' }),
  Other: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Grass' }),
  'Grass Energy': energy,
  'Special Grass Energy': { Stage: 'Energy - Special', Text: 'As long as this card is attached to a Pokemon, it provides [G] Energy.' },
}
const solarTransfer: Variant = {
  name: 'rule',
  expected: 'Solar Transfer cannot move a Special Energy that provides Grass Energy; it moves a Basic Grass Energy from one of your Pokemon to another.',
  run: t => {
    const g = duel(t, SOLAR, ['MegaVenusaur', 'Other'], ['Other'], { a: ['Special Grass Energy'] }, [])
    g.a.do({ do: 'ability', id: g.card('MegaVenusaur')!.id })
    // The only attached Energy is Special, so Solar Transfer has nothing it may move and is not carried out.
    if (g.q(g.a)?.choices?.some(c => c.port === 'power')) {
      choose(g, 0, undefined, 'power')
      assert.ok(!g.q(g.a)?.cards, 'the Special Energy cannot be chosen to move')
    } else {
      assert.ok(!g.q(g.a), 'the Ability is refused before asking for a card')
    }
    assert.equal(g.card('Special Grass Energy', 0)?.on, g.card('MegaVenusaur')!.id, 'the Special Energy stayed attached')
    assert.ok(names(g, g.room.game.rules.deck!).length >= 0)

    // Control: a Basic Grass Energy in the same place can be moved to the other Pokemon.
    const h = duel(t, SOLAR, ['MegaVenusaur', 'Other'], ['Other'], { a: ['Special Grass Energy', 'Grass Energy'] }, [])
    h.a.do({ do: 'ability', id: h.card('MegaVenusaur')!.id })
    if (h.q(h.a)?.choices?.some(c => c.port === 'power')) choose(h, 0, undefined, 'power')
    settle(h, (_seat, q) => (q.cards ? 'Grass Energy' : undefined))
    assert.equal(h.card('Grass Energy', 0)?.on, h.card('Other', 0)!.id, 'the Basic Grass Energy moved to the other Pokemon')
    assert.equal(h.card('Special Grass Energy', 0)?.on, h.card('MegaVenusaur')!.id, 'the Special Energy stayed where it was')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2217/a: Spiritomb — Spiteful Swirl works from the Bench.
// --------------------------------------------------------------------------------------------------------------------
const SPITEFUL: Record<string, Record<string, string>> = {
  Spiritomb: mon("Ability: Spiteful Swirl. If your Active Darkness Pokemon is damaged by an attack from your opponent's Pokemon (even if your Active Darkness Pokemon is Knocked Out), place 1 damage counter on the Attacking Pokemon. | [C] Tap: 10 damage.", { HP: '100', Type: 'Darkness' }),
  DarkActive: mon('[C] Tap: 10 damage.', { HP: '150', Type: 'Darkness' }),
  Attacker: mon('[C] Strike: 50 damage.', { HP: '200', Type: 'Fire' }),
  'Fire Energy': energy,
}
const spitefulSwirl: Variant = {
  name: 'rule',
  expected: 'With Spiritomb on the Bench, Spiteful Swirl puts a damage counter on the opponent\'s Attacking Pokemon when the Active Darkness Pokemon is damaged.',
  run: t => {
    const g = duel(t, SPITEFUL, ['DarkActive', 'Spiritomb'], ['Attacker'], { b: ['Fire Energy'] }, [])
    pass(g, 0)
    attackWith(g, 1, 'Strike')
    assert.equal(g.harm('DarkActive', 0), 50, 'the Active Darkness Pokemon was damaged')
    assert.equal(g.harm('Attacker', 1), 10, 'Spiritomb\'s Ability worked from the Bench')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2223/a: Pachirisu — Electrified Incisors puts damage on the Defending Pokemon, so retreating clears it.
// --------------------------------------------------------------------------------------------------------------------
const INCISORS: Record<string, Record<string, string>> = {
  Pachirisu: mon("[L] Electrified Incisors: 10 damage. During your opponent's next turn, whenever they attach an Energy card from their hand to the Defending Pokemon, place 8 damage counters on that Pokemon.", { HP: '100', Type: 'Lightning' }),
  Defender: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water', 'Retreat Cost': '0' }),
  Spare: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water', 'Retreat Cost': '1' }),
  'Lightning Energy': energy,
  'Water Energy': energy,
}
const electrifiedIncisors: Variant = {
  name: 'rule',
  expected: 'Energy attached to the Defending Pokemon gets 8 damage counters, but after the opponent retreats it the new Active Pokemon does not have that effect.',
  run: t => {
    const g = duel(t, INCISORS, ['Pachirisu'], ['Defender', 'Spare'], { a: ['Lightning Energy'] }, [])
    stock(g, 1, HAND, INCISORS, ['Water Energy', 'Water Energy'])
    stock(g, 0, g.room.game.rules.deck!, INCISORS, Array.from({ length: 8 }, () => 'Water Energy'))
    stock(g, 1, g.room.game.rules.deck!, INCISORS, Array.from({ length: 8 }, () => 'Water Energy'))
    attackWith(g, 0, 'Electrified Incisors')
    assert.equal(g.harm('Defender', 1), 10, 'the attack did 10 damage')

    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    // Attaching Energy to the Defending Pokemon still triggers it.
    g.b.do({ do: 'attach', ids: [idOf(g, 1, HAND, 'Water Energy')], to: g.card('Defender', 1)!.id })
    assert.equal(g.harm('Defender', 1), 90, '8 damage counters were placed on the Defending Pokemon')
    // Retreating clears the effect from the old Active Pokemon; the new one is not affected.
    g.b.do({ do: 'retreat' })
    assert.ok(g.q(g.b)?.choices.some(c => c.port === 'yes'), 'the retreat is confirmed')
    choose(g, 1, 'Retreat')
    assert.equal(g.slot('Spare', 1), 'active', 'Spare is now Bob\'s Active Pokemon')
    g.b.do({ do: 'attach', ids: [idOf(g, 1, HAND, 'Water Energy')], to: g.card('Spare', 1)!.id })
    assert.equal(g.harm('Spare', 1), 0, 'the new Active Pokemon has no damage counters from Electrified Incisors')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2225/a: Ninetales — Supernatural Shapeshifter still uses a Supporter's effect after another Supporter was played.
// --------------------------------------------------------------------------------------------------------------------
const SHAPESHIFTER: Record<string, Record<string, string>> = {
  Ninetales: mon('[C] Supernatural Shapeshifter: Discard the top card of your deck, and if that card is a Supporter card, use the effect of that card as the effect of this attack.', { HP: '120', Type: 'Fire' }),
  Earlier: supporter('Draw a card.'),
  Professor: supporter('Draw 2 cards.'),
  Pad1: mon('[C] Tap: 10 damage.'), Pad2: mon('[C] Tap: 10 damage.'), Pad3: mon('[C] Tap: 10 damage.'), Drawn: mon('[C] Tap: 10 damage.'),
  'Fire Energy': energy,
}
const supernaturalShapeshifter: Variant = {
  name: 'rule',
  expected: 'After playing a Supporter this turn, the Supernatural Shapeshifter attack still discards a Supporter from the deck and uses its draw effect.',
  run: t => {
    const g = duel(t, SHAPESHIFTER, ['Ninetales'], ['Pad3'], { a: ['Fire Energy'] }, ['Earlier'])
    const deck = g.room.game.rules.deck!
    // One card below, drawn by the first Supporter, and more cards to be drawn by the Supporter from the attack.
    for (const name of ['Pad1', 'Pad2', 'Drawn']) stock(g, 0, deck, SHAPESHIFTER, [name])
    g.put(g.a, 'Earlier', 1.32, -0.72, true)
    assert.equal(g.data.played?.Supporter, 1, 'a Supporter has been played this turn')
    assert.deepEqual(names(g, deck), ['Pad1', 'Pad2'], 'the first Supporter drew its card')
    // Put Professor on top of the deck for the attack to discard.
    stock(g, 0, deck, SHAPESHIFTER, ['Professor'])
    assert.equal(g.data.seats[0].piles[deck].at(-1)!.id, idOf(g, 0, deck, 'Professor'), 'Professor is on top of the deck')
    const handBefore = names(g, HAND).length
    attackWith(g, 0, 'Supernatural Shapeshifter')
    assert.deepEqual(names(g, g.room.game.rules.discard!).toSorted(), ['Earlier', 'Professor'], 'the attack discarded Professor from the deck')
    assert.ok(names(g, HAND).includes('Pad1') && names(g, HAND).includes('Pad2'), 'the attack used Professor\'s effect and drew 2 cards')
    assert.equal(names(g, HAND).length, handBefore + 2, 'the Supporter effect drew exactly 2 cards')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2230/a: Iron Defender stacks; two copies reduce a 60-damage attack to 0 on your Metal Pokemon.
// --------------------------------------------------------------------------------------------------------------------
const IRON: Record<string, Record<string, string>> = {
  Attacker: mon('[C] Hit: 60 damage.', { HP: '200', Type: 'Fire' }),
  Wall: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Metal' }),
  'Iron Defender': item("During your opponent's next turn, all of your [M] Pokemon take 30 less damage from attacks from your opponent's Pokemon (after applying Weakness and Resistance). (This includes new Pokemon that come into play.)"),
  'Fire Energy': energy,
}
const ironDefender: Variant = {
  name: 'rule',
  expected: 'Two Iron Defender cards stack, so a 60-damage attack does 0 damage to your Metal Pokemon; with one copy it does 30 and with none 60.',
  run: t => {
    const play = (copies: number) => {
      const g = duel(t, IRON, ['Attacker'], ['Wall'], { a: ['Fire Energy'] }, [])
      stock(g, 0, g.room.game.rules.deck!, IRON, Array.from({ length: 6 }, () => 'Fire Energy'))
      stock(g, 0, g.room.game.rules.deck!, IRON, Array.from({ length: 6 }, () => 'Fire Energy'))
      stock(g, 1, g.room.game.rules.deck!, IRON, Array.from({ length: 6 }, () => 'Fire Energy'))
      stock(g, 1, g.room.game.rules.deck!, IRON, Array.from({ length: 6 }, () => 'Fire Energy'))
      if (copies) stock(g, 1, HAND, IRON, Array.from({ length: copies }, () => 'Iron Defender'))
      pass(g, 0)
      for (let i = 0; i < copies; i++) g.put(g.b, 'Iron Defender', 1.32 + 0.3 * i, -0.72, true)
      assert.equal(names(g, HAND, 1).filter(n => n === 'Iron Defender').length, 0, 'the Iron Defenders were played')
      pass(g, 1)
      assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn')
      attackWith(g, 0, 'Hit')
      return g.harm('Wall', 1)
    }
    assert.equal(play(2), 0, 'two Iron Defenders reduce 60 damage to 0')
    assert.equal(play(1), 30, 'one Iron Defender reduces 60 damage to 30')
    assert.equal(play(0), 60, 'without one the attack does 60')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2233/a: Risky Ruins damages Basic non-Darkness Pokemon put onto the Bench, also from Nest Ball.
// --------------------------------------------------------------------------------------------------------------------
const RISKY: Record<string, Record<string, string>> = {
  Plain: mon(),
  'Risky Ruins': stadium('Whenever any player puts a Basic non-[D] Pokemon onto their Bench during their turn, place 2 damage counters on that Pokemon.'),
  'Nest Ball': item('Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck.'),
  LightBasic: mon(undefined, { HP: '100', Type: 'Fire' }),
  DarkBasic: mon(undefined, { HP: '100', Type: 'Darkness' }),
  'Nest Ball 2': item('Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck.'),
}
const riskyRuins: Variant = {
  name: 'rule',
  expected: 'Risky Ruins puts 2 damage counters on a Basic non-Darkness Pokemon put onto the Bench by Nest Ball, and none on a Darkness Basic.',
  run: t => {
    const g = duel(t, RISKY, ['Plain'], ['Plain'], {}, ['Risky Ruins', 'Nest Ball', 'Nest Ball 2'])
    stock(g, 0, g.room.game.rules.deck!, RISKY, ['LightBasic', 'DarkBasic'])
    g.lay('Risky Ruins')
    g.put(g.a, 'Nest Ball', 1.32, -0.72, true)
    pickNames(g, 0, 'LightBasic')
    assert.equal(g.harm('LightBasic', 0), 20, 'Nest Ball put the Basic onto the Bench and Risky Ruins placed 2 damage counters')
    g.put(g.a, 'Nest Ball 2', 1.32, -0.72, true)
    pickNames(g, 0, 'DarkBasic')
    assert.equal(g.harm('DarkBasic', 0), 0, 'Risky Ruins ignores a Darkness Basic')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2234/a: Wally's Compassion heals a Mega Evolution Pokemon ex that has no Energy attached.
// --------------------------------------------------------------------------------------------------------------------
const WALLY: Record<string, Record<string, string>> = {
  Mega: mon('[C] Tap: 10 damage.', { Stage: 'Stage 2 (ex) (Mega) - Seed', HP: '300', Type: 'Fire' }),
  Plain: mon(),
  "Wally's Compassion": supporter("Heal all damage from 1 of your Mega Evolution Pokemon ex. If you healed any damage in this way, put all Energy attached to that Pokemon into your hand."),
}
const wallysCompassion: Variant = {
  name: 'rule',
  expected: 'Wally\'s Compassion can be played on a damaged Mega Evolution Pokemon ex with no Energy attached and heals all its damage.',
  run: t => {
    const g = duel(t, WALLY, ['Mega'], ['Plain'], {}, ["Wally's Compassion"])
    g.card('Mega')!.counters.white = 3
    assert.equal(g.data.table.filter(c => c.on === g.card('Mega')!.id).length, 0, 'the Mega Evolution Pokemon ex has no Energy attached')
    g.put(g.a, "Wally's Compassion", 1.32, -0.72, true)
    assert.equal(g.harm('Mega', 0), 0, 'all damage was healed')
    assert.deepEqual(names(g, g.room.game.rules.discard!), ["Wally's Compassion"], 'Wally\'s Compassion was played and discarded')
    assert.equal(g.q(g.a) ?? null, null, 'no further question was needed')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2236/a: Wild Growth and Jungle Totem are replacement effects, so each Basic Grass Energy only provides 2.
// --------------------------------------------------------------------------------------------------------------------
const GROWTH: Record<string, Record<string, string>> = {
  Meganium: mon('Ability: Wild Growth. Each Basic [G] Energy attached to your Pokemon provides [G][G] Energy. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Bayleef', HP: '150', Type: 'Grass' }),
  Venusaur: mon('Ability: Jungle Totem. Each Basic [G] Energy attached to your Pokemon provides [G][G] Energy. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Ivysaur', HP: '160', Type: 'Grass' }),
  Launcher: mon('[G][G][G][G] Big: 100 damage.', { HP: '200', Type: 'Grass' }),
  'Grass Energy': energy,
  'Water Energy': energy,
  Plain: mon(undefined, { HP: '200', Type: 'Water' }),
}
const wildGrowth: Variant = {
  name: 'rule',
  expected: 'With both Meganium and Venusaur in play, one Basic Grass Energy provides only 2 Grass Energy, not 4, so a four-Grass attack needs two Basic Grass Energy, not one.',
  run: t => {
    // With one Basic Grass Energy attached: only 2 units, not the 4 the additive reading would give.
    const g = duel(t, GROWTH, ['Launcher', 'Meganium', 'Venusaur'], ['Plain'], { a: ['Grass Energy'] }, [])
    g.a.do({ do: 'attack' })
    const q = g.q(g.a)
    assert.ok(!q?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Big')), 'the four-Grass attack is not offered with one Basic Grass Energy')
    if (q) choose(g, 0, 'No attack')

    // With two Basic Grass Energy attached: each gives 2, for exactly 4 units.
    const h = duel(t, GROWTH, ['Launcher', 'Meganium', 'Venusaur'], ['Plain'], { a: ['Grass Energy', 'Grass Energy'] }, [])
    attackWith(h, 0, 'Big')
    assert.equal(h.harm('Plain', 1), 100, 'the four-Grass attack was paid by two Basic Grass Energy and did 100 damage')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2247/a: Mismagius ex — Swirling Prose is only for the opponent's turn.
// --------------------------------------------------------------------------------------------------------------------
const SWIRLING: Record<string, Record<string, string>> = {
  Mismagius: mon("Ability: Swirling Prose. As long as this Pokemon is in the Active Spot, whenever your opponent's Active Pokemon moves to the Bench during their turn, their new Active Pokemon is now Confused. | [C] Blast: 100 damage.", { HP: '300', Type: 'Psychic' }),
  Small: mon('[C] Tap: 10 damage.', { HP: '50', Type: 'Psychic' }),
  Next: mon('[C] Tap: 10 damage.', { HP: '150', Type: 'Psychic', 'Retreat Cost': '0' }),
  'Fire Energy': energy,
  'Water Energy': energy,
}
const swirlingProse: Variant = {
  name: 'rule',
  expected: 'Swirling Prose does not Confuse the new Active Pokemon when the opponent\'s Active is Knocked Out during your turn, but it does when the opponent retreats during their turn.',
  run: t => {
    // Ann Knocks Out Bob's Active Pokemon during Ann's turn: the replacement is not "during their turn".
    const g = duel(t, SWIRLING, ['Mismagius'], ['Small', 'Next'], { a: ['Fire Energy'] }, [])
    attackWith(g, 0, 'Blast')
    settle(g, (seat, q) => {
      if (q.choices?.some(c => c.port === 'out')) return 'Out'
      return seat === 1 && q.cards ? 'Next' : undefined
    })
    assert.equal(g.slot('Next', 1), 'active', 'Next is Bob\'s new Active Pokemon')
    assert.notEqual(g.card('Next', 1)!.turn, 2, 'the new Active Pokemon is not Confused during Ann\'s turn')

    // Control: on Bob's own turn, retreating moves his Active to the Bench, so Swirling Prose Confuses the new one.
    const h = duel(t, SWIRLING, ['Mismagius'], ['Next', 'Small'], { a: [], b: [] }, [])
    pass(h, 0)
    assert.equal(h.data.turn.seat, 1, 'it is Bob\'s turn')
    h.b.do({ do: 'retreat' })
    if (h.q(h.b)?.choices?.some(c => c.port === 'yes')) choose(h, 1, 'Retreat')
    assert.equal(h.slot('Small', 1), 'active', 'Small is Bob\'s new Active Pokemon')
    assert.equal(h.card('Small', 1)!.turn, 2, 'the new Active Pokemon is now Confused')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2254/a: Munkidori's Adrena-Brain moves damage counters; that is not healing for Vileplume's Lively Flower.
// --------------------------------------------------------------------------------------------------------------------
const LIVELY: Record<string, Record<string, string>> = {
  Vileplume: mon('[G] Lively Flower: 60+ damage. If this Pokemon was healed during this turn, this attack does 120 more damage.', { HP: '200', Type: 'Grass' }),
  Munkidori: mon("Ability: Adrena-Brain. Once during your turn, you may move 3 damage counters from 1 of your Pokemon to 1 of your opponent's Pokemon. | [C] Tap: 10 damage.", { HP: '120', Type: 'Psychic' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '300', Type: 'Fire' }),
  Healer: item('Heal 30 damage from 1 of your Pokemon.'),
  'Grass Energy': energy,
}
const livelyFlower: Variant = {
  name: 'rule',
  expected: 'Moving 3 damage counters off Vileplume with Adrena-Brain does not count as healing, so Lively Flower does 60 damage; healing it does gives the +120.',
  run: t => {
    // Moving damage counters off Vileplume with Adrena-Brain.
    const g = duel(t, LIVELY, ['Vileplume', 'Munkidori'], ['Dummy'], { a: ['Grass Energy'] }, [])
    g.card('Vileplume')!.counters.white = 4
    g.a.do({ do: 'ability', id: g.card('Munkidori')!.id })
    if (g.q(g.a)?.choices?.some(c => c.port === 'power')) choose(g, 0, undefined, 'power')
    // Source (Vileplume) and target (Dummy) are the only eligible choices, so no cards are asked.
    assert.equal(g.harm('Vileplume', 0), 10, '3 damage counters moved off Vileplume')
    assert.equal(g.harm('Dummy', 1), 30, '3 damage counters moved onto the opponent\'s Pokemon')
    attackWith(g, 0, 'Lively Flower')
    assert.equal(g.harm('Dummy', 1), 90, 'Lively Flower did only its base 60 damage after the counters were moved')

    // Control: an effect that heals Vileplume during the turn turns on Lively Flower's +120.
    const h = duel(t, LIVELY, ['Vileplume'], ['Dummy'], { a: ['Grass Energy'] }, ['Healer'])
    h.card('Vileplume')!.counters.white = 4
    h.put(h.a, 'Healer', 1.32, -0.72, true)
    settle(h, (_seat, q) => (q.cards ? 'Vileplume' : undefined))
    assert.equal(h.harm('Vileplume', 0), 10, 'Healer healed 30 damage from Vileplume')
    attackWith(h, 0, 'Lively Flower')
    assert.equal(h.harm('Dummy', 1), 180, 'Lively Flower did 60 plus 120 after being healed')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2257/a: Battle Cage stops moved damage counters from being placed on a protected Benched Pokemon.
// Q: If Battle Cage is in play and I use Munkidori's "Adrena-Brain" Ability to try and move 3 damage counters from
//    one of my Pokemon to one of my opponent's Benched Pokemon, what happens?
// A: The three damage counters are removed from your Pokemon, but since they cannot be placed onto Benched Pokemon
//    they just vanish from play.
// --------------------------------------------------------------------------------------------------------------------
const BATTLE_CAGE: Record<string, Record<string, string>> = {
  Munkidori: mon("Ability: Adrena-Brain. Once during your turn, you may move 3 damage counters from 1 of your Pokemon to 1 of your opponent's Pokemon. | [C] Tap: 10 damage.", { HP: '120', Type: 'Psychic' }),
  Guard: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Fire' }),
  Target: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Water' }),
  'Fire Energy': energy,
  'Battle Cage': stadium("Prevent all damage counters from being placed on Benched Pokemon (both yours and your opponent's) by effects of attacks and Abilities from the opponent's Pokemon. (Damage from attacks is still taken.)"),
}
const movedCountersProtected: Variant = {
  name: 'rule',
  expected: 'With Battle Cage in play, Adrena-Brain removes the 3 damage counters from Ann\'s Pokemon but places none on the protected Benched Pokemon; without Battle Cage they go onto the Bench.',
  run: t => {
    const move = (cage: boolean) => {
      const g = duel(t, BATTLE_CAGE, ['Munkidori'], ['Guard', 'Target'], {}, cage ? ['Battle Cage'] : [])
      if (cage) g.lay('Battle Cage')
      g.card('Munkidori', 0)!.counters.white = 3
      g.a.do({ do: 'ability', id: g.card('Munkidori', 0)!.id })
      if (g.q(g.a)?.choices?.some(c => c.port === 'power')) choose(g, 0, undefined, 'power')
      settle(g, (_seat, q) => {
        if (q.cards) return q.cards.some(c => c.ok && c.front?.name === 'Target') ? 'Target' : undefined
        return q.choices?.some(c => c.label === '3') ? '3' : undefined
      })
      return g
    }
    const g = move(true)
    assert.equal(g.harm('Munkidori', 0), 0, 'the 3 damage counters were removed from the source Pokemon')
    assert.equal(g.harm('Target', 1), 0, 'the protected Benched Pokemon got no damage counters')
    assert.equal(g.harm('Guard', 1), 0, 'the other Pokemon got no damage counters either')

    const control = move(false)
    assert.equal(control.harm('Munkidori', 0), 0, 'the 3 damage counters were removed from the source Pokemon')
    assert.equal(control.harm('Target', 1), 30, 'without Battle Cage the 3 damage counters go onto the Benched Pokemon')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2310/a: Mist Energy prevents attack effects only, so Shell Spikes may still discard an Energy from its attacker.
// Q: If I have a Turtonator with "Shell Spikes" Ability active, what happens if it gets damaged by an opponent's attack
//    by a Pokemon that has a Mist Energy attached to it?
// A: Mist Energy only prevents effects of attacks and Shell Spikes is an Ability, so you will get to discard your
//    choice of an energy card from the attacking Pokemon.
// --------------------------------------------------------------------------------------------------------------------
const SHELL_SPIKES: Record<string, Record<string, string>> = {
  Turtonator: mon("Ability: Shell Spikes. If this Pokemon is in the Active Spot and is damaged by an attack from your opponent's Pokemon (even if this Pokemon is Knocked Out), discard an Energy from the Attacking Pokemon. | [R][R][C] Heat Breath: 80+ damage. Flip a coin. If heads, this attack does 80 more damage.", { HP: '120', Type: 'Fire' }),
  Attacker: mon('[C] Tap: 50 damage.', { HP: '200' }),
  'Mist Energy': { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides [C] Energy. Prevent all effects of attacks used by your opponent's Pokemon done to the Pokemon this card is attached to. (Existing effects are not removed. Damage is not an effect.)" },
  'Fire Energy': energy,
}
const shellSpikesMist: Variant = {
  name: 'rule',
  expected: 'Shell Spikes is an Ability, so Mist Energy does not prevent it: Ann chooses and discards the Mist Energy attached to her Attacking Pokemon.',
  run: t => {
    const g = duel(t, SHELL_SPIKES, ['Attacker'], ['Turtonator'], { a: ['Mist Energy', 'Fire Energy'] }, [])
    attackWith(g, 0, 'Tap')
    assert.equal(g.harm('Turtonator', 1), 50, 'Tap did 50 damage to Turtonator')
    settle(g, (_seat, q) => (q.cards ? 'Mist Energy' : undefined))
    const attached = g.data.table.filter(c => c.on === g.card('Attacker', 0)!.id).map(c => g.data.prints[c.print].name)
    assert.deepEqual(attached, ['Fire Energy'], 'Mist Energy was discarded by Shell Spikes and the Fire Energy stayed attached')
    const discard = g.room.game.rules.discard!
    assert.deepEqual(names(g, discard, 0), ['Mist Energy'], 'Mist Energy is in Ann\'s discard pile')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2261/a: Battle Cage does not stop Psychic Embrace from putting damage counters on your own Benched Pokemon.
// --------------------------------------------------------------------------------------------------------------------
const EMBRACE: Record<string, Record<string, string>> = {
  Gardevoir: mon("Ability: Psychic Embrace. As often as you like during your turn, you may attach a Basic [P] Energy card from your discard pile to 1 of your Psychic Pokemon. If you attached Energy to a Pokemon in this way, put 2 damage counters on that Pokemon. | [C] Tap: 10 damage.", { HP: '200', Type: 'Psychic' }),
  PsychicBench: mon('[C] Tap: 10 damage.', { HP: '150', Type: 'Psychic' }),
  Guard: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Fire' }),
  'Psychic Energy': energy,
  'Battle Cage': stadium("Prevent all damage counters from being placed on Benched Pokemon (both yours and your opponent's) by effects of attacks and Abilities from the opponent's Pokemon. (Damage from attacks is still taken.)"),
}
const psychicEmbrace: Variant = {
  name: 'rule',
  expected: 'With Battle Cage in play, Psychic Embrace still attaches the Psychic Energy to your Benched Psychic Pokemon and puts 2 damage counters on it.',
  run: t => {
    const g = duel(t, EMBRACE, ['Gardevoir', 'PsychicBench'], ['Guard'], {}, ['Battle Cage'])
    stock(g, 0, g.room.game.rules.discard!, EMBRACE, ['Psychic Energy'])
    g.lay('Battle Cage')
    g.a.do({ do: 'ability', id: g.card('Gardevoir')!.id })
    if (g.q(g.a)?.choices?.some(c => c.port === 'power')) choose(g, 0, undefined, 'power')
    settle(g, (_seat, q) => (q.cards ? 'PsychicBench' : undefined))
    assert.equal(g.card('Psychic Energy', 0)?.on, g.card('PsychicBench', 0)!.id, 'the Psychic Energy was attached to the Benched Pokémon')
    assert.equal(g.harm('PsychicBench', 0), 20, '2 damage counters were placed on your own Benched Pokémon')
  },
}

// modern/2310/a is covered by SHELL_SPIKES above: Mist Energy prevents attack effects only, not Abilities.

// --------------------------------------------------------------------------------------------------------------------
// modern/2343/a: Delphox — Flaring Magic cannot be used when you already have 8 or more cards in hand: the Energy
// discard is a cost, so with 8 you would be at 7 after it and draw nothing. With exactly 7 cards in hand, including a
// Basic Fire Energy, the cost leaves 6 and the Ability draws 1 card.
// --------------------------------------------------------------------------------------------------------------------
const FLARING: Record<string, Record<string, string>> = {
  Delphox: mon('Ability: Flaring Magic. Once during your turn, you may discard a Basic [R] Energy card from your hand in order to use this Ability. Draw cards until you have 7 cards in your hand. | [C] Tap: 10 damage.', { HP: '150', Type: 'Fire' }),
  A: mon(), B: mon(), C: mon(), D: mon(), E: mon(), F: mon(), G: mon(), H: mon(), Pad: mon(), Pad2: mon(),
  'Fire Energy': energy,
}
const flaringMagic: Variant = {
  name: 'rule',
  expected: 'With 8 or more cards in hand, Flaring Magic cannot be used and no Fire Energy is discarded; when it would draw cards (6 cards in hand), it discards the Fire Energy and draws until 7.',
  run: t => {
    const g = duel(t, FLARING, ['Delphox'], ['A'], {}, ['Fire Energy', 'A', 'B', 'C', 'D', 'E', 'F', 'G'])
    stock(g, 0, g.room.game.rules.deck!, FLARING, ['Pad', 'Pad2'])
    assert.equal(names(g, HAND).length, 8, 'Ann has 8 cards in hand')
    g.a.got = []
    g.a.do({ do: 'ability', id: g.card('Delphox')!.id })
    assert.equal(g.q(g.a) ?? null, null, 'the Ability is refused without a question')
    assert.deepEqual(names(g, g.room.game.rules.discard!), [], 'no Energy was discarded')
    assert.ok(names(g, HAND).includes('Fire Energy'), 'the Fire Energy is still in hand')
    assert.match(g.said() ?? '', /Flaring Magic of Delphox would do nothing now/, 'the refusal is announced')

    const h = duel(t, FLARING, ['Delphox'], ['A'], {}, ['Fire Energy', 'A', 'B', 'C', 'D', 'E'])
    stock(h, 0, h.room.game.rules.deck!, FLARING, ['Pad', 'Pad2'])
    assert.equal(names(h, HAND).length, 6, 'Ann has 6 cards in hand')
    h.a.do({ do: 'ability', id: h.card('Delphox')!.id })
    if (h.q(h.a)?.choices?.some(c => c.port === 'power')) choose(h, 0, undefined, 'power')
    settle(h, (_seat, q) => (q.cards ? 'Fire Energy' : undefined))
    assert.deepEqual(names(h, h.room.game.rules.discard!), ['Fire Energy'], 'the Basic Fire Energy was discarded')
    assert.equal(names(h, HAND).length, 7, 'Ann drew until she had 7 cards')
    assert.ok(names(h, HAND).includes('Pad') && names(h, HAND).includes('Pad2'), 'both deck cards were drawn')
  },
}

// Exactly 7 cards in hand including a Basic Fire Energy: the discard cost leaves 6, so Flaring Magic draws 1.
const flaringMagicSeven: Variant = {
  name: 'sevenCards',
  expected: 'With exactly 7 cards in hand including a Basic Fire Energy, Flaring Magic discards that Energy as its cost and draws 1 card to reach 7.',
  run: t => {
    const g = duel(t, FLARING, ['Delphox'], ['A'], {}, ['Fire Energy', 'A', 'B', 'C', 'D', 'E', 'F'])
    stock(g, 0, g.room.game.rules.deck!, FLARING, ['Pad'])
    assert.equal(names(g, HAND).length, 7, 'Ann has exactly 7 cards in hand')
    g.a.do({ do: 'ability', id: g.card('Delphox')!.id })
    if (g.q(g.a)?.choices?.some(c => c.port === 'power')) choose(g, 0, undefined, 'power')
    settle(g, (_seat, q) => (q.cards ? 'Fire Energy' : undefined))
    assert.deepEqual(names(g, g.room.game.rules.discard!), ['Fire Energy'], 'the Basic Fire Energy was discarded for the cost')
    assert.equal(names(g, HAND).length, 7, 'Ann ended with 7 cards in hand again')
    assert.ok(names(g, HAND).includes('Pad'), 'the top card of the deck was drawn')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2437/a: Slaking ex's Born to Slack does not stop Mew ex from borrowing Slaking ex's Great Swing.
// --------------------------------------------------------------------------------------------------------------------
const MEMORY_HELIX: Record<string, Record<string, string>> = {
  Mew: mon('Ability: Memory Helix. This Pokemon can use the attacks of any of your Benched Pokemon. (You still need the necessary Energy to use each attack.) | [C] Tap: 10 damage.', { HP: '180', Type: 'Psychic' }),
  Slaking: mon("Ability: Born to Slack. If your opponent has no Pokemon ex or Pokemon V in play, this Pokemon can't attack. | [C][C] Great Swing: 280 damage. Discard an Energy from this Pokemon.", { Stage: 'Stage 2 (ex) - Vigoroth', HP: '340', Type: 'Colorless' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '400', Type: 'Colorless' }),
  'Fire Energy': energy,
  'Water Energy': energy,
}
const memoryHelix: Variant = {
  name: 'rule',
  expected: 'Mew ex can use Slaking ex\'s Great Swing attack through Memory Helix even though Slaking ex\'s Born to Slack stops Slaking ex itself from attacking, and deals 280 damage.',
  run: t => {
    const g = duel(t, MEMORY_HELIX, ['Mew', 'Slaking'], ['Dummy'], { a: ['Fire Energy', 'Fire Energy'] }, [])
    const stage = g.data.prints[g.card('Dummy', 1)!.print].fields.Stage ?? ''
    assert.ok(!/\(ex\)|\(V\)/.test(stage), 'the opponent has no Pokemon ex or Pokemon V in play')
    attackWith(g, 0, 'Great Swing')
    if (g.q(g.a)?.cards) pickNames(g, 0, 'Fire Energy')
    assert.equal(g.harm('Dummy', 1), 280, 'Great Swing did 280 damage through Memory Helix')

    // Control, in a fresh game: Slaking ex itself is Active with enough Energy, and the opponent has no Pokemon ex or V,
    // so Born to Slack stops Slaking ex from attacking. Its Great Swing is not offered and nothing is done.
    const own = duel(t, MEMORY_HELIX, ['Slaking'], ['Dummy'], { a: ['Fire Energy', 'Fire Energy'] }, [])
    const energy = own.data.table.filter(c => c.on === own.card('Slaking', 0)!.id).length
    assert.equal(energy, 2, 'Slaking ex has the 2 Energy that Great Swing needs')
    assert.equal(own.slot('Slaking', 0), 'active', 'Slaking ex is the Active Pokemon')
    own.a.do({ do: 'attack' })
    const q = own.q(own.a)
    assert.ok(!q?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Great Swing')), 'Great Swing is not offered to Slaking ex')
    assert.equal(own.harm('Dummy', 1), 0, 'no damage was done to the opponent')

    // With a Pokemon ex on the opponent's side, the same Slaking ex can attack, so only Born to Slack stopped it above.
    const free = duel(t, MEMORY_HELIX, ['Slaking'], ['Dummy', 'Slaking'], { a: ['Fire Energy', 'Fire Energy'] }, [])
    free.a.do({ do: 'attack' })
    assert.ok(free.q(free.a)?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Great Swing')), 'Great Swing is offered once the opponent has a Pokemon ex in play')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2439/a: Alolan Exeggutor's Scale Up counts Grass Energy doubled by Meganium's Wild Growth.
// --------------------------------------------------------------------------------------------------------------------
const SCALE: Record<string, Record<string, string>> = {
  Exeggutor: mon('Ability: Scale Up. If this Pokemon has 6 or more [G] Energy attached, it gets +250 HP. | [C] Tap: 10 damage.', { HP: '100', Type: 'Grass' }),
  Meganium: mon('Ability: Wild Growth. Each Basic [G] Energy attached to your Pokemon provides [G][G] Energy. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Bayleef', HP: '150', Type: 'Grass' }),
  Hitter: mon('[C] Smash: 120 damage.', { HP: '200', Type: 'Fire' }),
  'Grass Energy': energy,
  'Fire Energy': energy,
}
const scaleUp: Variant = {
  name: 'rule',
  expected: 'With Wild Growth in play, Alolan Exeggutor\'s 3 Basic Grass Energy count as 6 Grass Energy, so Scale Up gives +250 HP and it survives 120 damage; without Wild Growth it is Knocked Out.',
  run: t => {
    const g = duel(t, SCALE, ['Exeggutor', 'Meganium'], ['Hitter'], { a: ['Grass Energy', 'Grass Energy', 'Grass Energy'], b: ['Fire Energy'] }, [])
    pass(g, 0)
    attackWith(g, 1, 'Smash')
    assert.equal(g.harm('Exeggutor', 0), 120, 'Exeggutor took 120 damage')
    assert.ok(g.card('Exeggutor'), 'Scale Up\'s +250 HP kept Exeggutor in play')

    const h = duel(t, SCALE, ['Exeggutor'], ['Hitter'], { a: ['Grass Energy', 'Grass Energy', 'Grass Energy'], b: ['Fire Energy'] }, [])
    pass(h, 0)
    attackWith(h, 1, 'Smash')
    const q = h.q(h.a)
    assert.ok(q?.choices.some(c => c.port === 'out'), 'without Wild Growth, 120 damage Knocks Out the 100 HP Exeggutor')
    choose(h, 0, undefined, 'out')
    assert.ok(!h.card('Exeggutor', 0), 'Exeggutor left play')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2450/a: Unown's Mysterious Signal still takes an extra Prize with Mist Energy or Hide 'n' Sneak on the target.
// --------------------------------------------------------------------------------------------------------------------
const SIGNAL: Record<string, Record<string, string>> = {
  Unown: mon("[P][P] Mysterious Signal: 40 damage. If your opponent's Pokemon is Knocked Out by damage from this attack, take 1 more Prize card.", { HP: '70', Type: 'Psychic' }),
  Target: mon('[C] Tap: 10 damage.', { HP: '30', Type: 'Water' }),
  Hidden: mon("Ability: Hide 'n' Sneak. Prevent all effects of your opponent's Pokemon's attacks and Abilities done to this Pokemon. (Damage is not an effect.) | [C] Tap: 10 damage.", { HP: '30', Type: 'Water' }),
  'Mist Energy': { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides [C] Energy. Prevent all effects of attacks from your opponent's Pokemon done to the Pokemon this card is attached to. (Existing effects are not removed. Damage is not an effect.)" },
  'Psychic Energy': energy,
  PrizeA: mon(), PrizeB: mon(), PrizeC: mon(),
}
const mysteriousSignal: Variant = {
  name: 'rule',
  expected: 'With Mysterious Signal, Ann takes 2 Prizes for the Knock Out both when the Defending Pokemon has Mist Energy attached and when it has the Hide \'n\' Sneak Ability.',
  run: t => {
    const test = (defender: string, on: string[]) => {
      const g = duel(t, SIGNAL, ['Unown'], [defender], { a: ['Psychic Energy', 'Psychic Energy'], b: on }, [])
      const prizes = g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key
      stock(g, 0, prizes, SIGNAL, ['PrizeA', 'PrizeB', 'PrizeC'])
      const before = names(g, prizes).length
      attackWith(g, 0, 'Mysterious Signal')
      settle(g, (_seat, q) => (q.choices?.some(c => c.port === 'out') ? 'Out' : q.cards ? 'PrizeA' : undefined))
      assert.equal(g.harm(defender, 1), 0, 'the target was Knocked Out')
      assert.equal(names(g, prizes).length, before - 2, 'Ann took 2 Prize cards (one normal and one extra)')
    }
    test('Target', ['Mist Energy'])
    test('Hidden', [])
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2451/a: Mist Energy does not prevent Scraggy's Nitpick from making the opponent shuffle and draw.
// --------------------------------------------------------------------------------------------------------------------
const NITPICK: Record<string, Record<string, string>> = {
  Scraggy: mon('[C] Nitpick: 10 damage. Your opponent shuffles their hand into their deck and draws 4 cards.', { HP: '70', Type: 'Darkness' }),
  Target: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water' }),
  'Mist Energy': { Stage: 'Energy - Special', Text: `As long as this card is attached to a Pokemon, it provides [C] Energy. Prevent all effects of attacks from your opponent's Pokemon done to the Pokemon this card is attached to. (Existing effects are not removed. Damage is not an effect.)` },
  'Water Energy': energy,
  'Fire Energy': energy,
  HandA: mon(), HandB: mon(), HandC: mon(),
}
const nitpick: Variant = {
  name: 'rule',
  expected: 'Mist Energy on the Defending Pokemon does not prevent Nitpick: the opponent shuffles their hand into their deck and draws 4 cards.',
  run: t => {
    const g = duel(t, NITPICK, ['Scraggy'], ['Target'], { a: ['Fire Energy'], b: ['Mist Energy'] }, [])
    const deck = g.room.game.rules.deck!
    stock(g, 1, HAND, NITPICK, ['HandA', 'HandB', 'HandC'])
    stock(g, 1, deck, NITPICK, Array.from({ length: 5 }, () => 'Water Energy'))
    const before = names(g, HAND, 1).length
    assert.equal(before, 3, 'Bob has 3 cards in hand')
    attackWith(g, 0, 'Nitpick')
    assert.equal(g.harm('Target', 1), 10, 'Nitpick did 10 damage')
    // Nitpick's effect drew 4 cards; Bob's own turn then began and he drew 1 more.
    assert.equal(names(g, HAND, 1).length, 5, 'Bob shuffled his 3 cards into his deck, drew 4, and drew 1 at the start of his turn')
    assert.equal(names(g, deck, 1).length, 3, 'the 8 cards in hand and deck ended as 5 in hand and 3 in deck')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2142/a: Surfer must finish and draw before Yanmega ex's Buzzing Boost is used.
// --------------------------------------------------------------------------------------------------------------------
const SURFER: Record<string, Record<string, string>> = {
  'Yanmega ex': mon('Ability: Buzzing Boost. Once during your turn, when this Pokemon moves from your Bench to the Active Spot, you may search your deck for up to 3 Basic [G] Energy cards and attach them to this Pokemon. Then, shuffle your deck. | [G][G][G][C] Jet: 100 damage.', { Stage: 'Stage 1 - Yanma', HP: '280', Type: 'Grass' }),
  Start: mon('[C] Tap: 10 damage.', { HP: '150', Type: 'Colorless' }),
  Surfer: supporter('Switch your Active Pokemon with 1 of your Benched Pokemon. If you do, draw cards until you have 5 cards in your hand.'),
  'Grass Energy': energy,
  Pad: mon(),
}
const surfer: Variant = {
  name: 'rule',
  expected: 'Surfer is completed first (switching in Yanmega ex and drawing the hand up to 5 cards), and only afterward does Buzzing Boost ask to search the deck for Basic Grass Energy.',
  run: t => {
    const g = duel(t, SURFER, ['Start', 'Yanmega ex'], ['Pad'], {}, ['Surfer'])
    const deck = g.room.game.rules.deck!
    // Put the Grass Energy under five Pad cards so Surfer draws the Pads and leaves all three Grass Energy in the deck.
    stock(g, 0, deck, SURFER, ['Grass Energy', 'Grass Energy', 'Grass Energy', 'Pad', 'Pad', 'Pad', 'Pad', 'Pad'])
    assert.equal(names(g, HAND).length, 1, 'Ann has only Surfer in hand')
    g.put(g.a, 'Surfer', 1.32, -0.72, true)
    assert.equal(g.slot('Yanmega ex', 0), 'active', 'Yanmega ex was switched into the Active Spot')
    assert.equal(g.slot('Start', 0), 'bench', 'Start went to the Bench')
    const q = g.q(g.a)
    assert.ok(q?.choices?.some(c => c.port === 'yes' || c.port === 'power'), 'Buzzing Boost asks its owner whether to use it')
    assert.equal(q!.title, 'Buzzing Boost – Yanmega ex')
    assert.equal(names(g, HAND).length, 5, 'Surfer drew the hand up to 5 cards before Buzzing Boost is asked')
    assert.ok(names(g, HAND).every(n => n === 'Pad'), 'Surfer drew the five Pad cards')
    choose(g, 0, 'Use it')
    assert.ok(g.q(g.a)?.cards, 'Buzzing Boost asks for Basic Grass Energy cards in the deck')
    pickNames(g, 0, 'Grass Energy', 'Grass Energy', 'Grass Energy')
    const attached = g.data.table.filter(c => c.on === g.card('Yanmega ex', 0)!.id).map(c => g.data.prints[c.print].name)
    assert.equal(attached.filter(n => n === 'Grass Energy').length, 3, 'Buzzing Boost attached the three Basic Grass Energy cards')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2146/a: Team Rocket's Ampharos — Darkest Impulse and Team Rocket's Golbat's Sneaky Bite happen together.
// Q: Can Golbat's owner use Sneaky Bite before Golbat is Knocked Out by the 4 damage counters? A: Yes, its owner chooses the order.
// --------------------------------------------------------------------------------------------------------------------
const SNEAKY: Record<string, Record<string, string>> = {
  Ampharos: DARKEST.Ampharos,
  Zubat: mon('[C] Tap: 10 damage.', { HP: '50', Type: 'Grass' }),
  Golbat: mon("Ability: Sneaky Bite. When you play this Pokemon from your hand to evolve 1 of your Pokemon during your turn, you may put 2 damage counters on 1 of your opponent's Pokemon. | [C] Tap: 10 damage.", { Stage: 'Stage 1 - Zubat', HP: '80', Type: 'Grass' }),
  Victim: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Fire' }),
}
const sneakyBite: Variant = {
  name: 'rule',
  expected: 'After Zubat with 40 damage evolves into Golbat, Golbat\'s owner may use Sneaky Bite (putting 2 damage counters on 1 of the opponent\'s Pokemon) before the 4 counters from Darkest Impulse Knock Golbat Out.',
  run: t => {
    const g = duel(t, SNEAKY, ['Ampharos', 'Victim'], ['Zubat'], {}, [])
    g.card('Zubat', 1)!.counters.white = 4
    stock(g, 1, HAND, SNEAKY, ['Golbat'])
    pass(g, 0)
    const host = g.card('Zubat', 1)!
    delete (host as unknown as { since?: number }).since
    g.b.do({ do: 'evolve', id: idOf(g, 1, HAND, 'Golbat'), on: host.id })
    assert.equal(g.harm('Golbat', 1), 80, 'Darkest Impulse put 4 damage counters on Golbat, which now has 80 damage')
    assert.ok(g.card('Golbat', 1), 'Golbat is still in play for its Ability')
    const q = g.q(g.b)
    assert.equal(q?.title, 'Sneaky Bite – Golbat', 'Golbat\'s owner is asked about Sneaky Bite before the Knock Out')
    choose(g, 1, 'Use it')
    pickNames(g, 1, 'Victim')
    assert.equal(g.harm('Victim', 0), 20, 'Sneaky Bite put 2 damage counters on Ann\'s Pokemon')
    // Only after that is the Knock Out of Golbat confirmed.
    assert.ok(g.q(g.b)?.choices?.some(c => c.port === 'out'), 'Golbat is Knocked Out after using its Ability')
    choose(g, 1, undefined, 'out')
    assert.ok(!g.card('Golbat', 1), 'Golbat has left play')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/2142/a', variants: [surfer] },
  { key: 'modern/2145/a', variants: [darkest] },
  { key: 'modern/2146/a', variants: [sneakyBite] },
  { key: 'modern/2149/a', variants: [reconstitute] },
  { key: 'modern/2151/a', variants: [rocketBrain] },
  { key: 'modern/2170/a', variants: [adrenaPower] },
  { key: 'modern/2179/a', variants: [craftsmanshipLuminous] },
  { key: 'modern/2180/a', variants: [craftsmanshipPrism] },
  { key: 'modern/2216/a', variants: [solarTransfer] },
  { key: 'modern/2217/a', variants: [spitefulSwirl] },
  { key: 'modern/2223/a', variants: [electrifiedIncisors] },
  { key: 'modern/2225/a', variants: [supernaturalShapeshifter] },
  { key: 'modern/2230/a', variants: [ironDefender] },
  { key: 'modern/2233/a', variants: [riskyRuins] },
  { key: 'modern/2234/a', variants: [wallysCompassion] },
  { key: 'modern/2236/a', variants: [wildGrowth] },
  { key: 'modern/2247/a', variants: [swirlingProse] },
  { key: 'modern/2254/a', variants: [livelyFlower] },
  { key: 'modern/2257/a', variants: [movedCountersProtected] },
  { key: 'modern/2261/a', variants: [psychicEmbrace] },
  { key: 'modern/2310/a', variants: [shellSpikesMist] },
  { key: 'modern/2343/a', variants: [flaringMagic, flaringMagicSeven] },
  { key: 'modern/2437/a', variants: [memoryHelix] },
  { key: 'modern/2439/a', variants: [scaleUp] },
  { key: 'modern/2450/a', variants: [mysteriousSignal] },
  { key: 'modern/2451/a', variants: [nitpick] },
]
export default scenarios
