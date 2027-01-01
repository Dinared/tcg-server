import assert from 'node:assert/strict'
import { HAND } from '../../shared/zones.ts'
import { driven, mon } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Retreating.
// Each card below is a minimal card with the wording that the ruling is about.

const energy = { Stage: 'Energy' }
const pad = mon('[C] Tap: 10 damage.')

type G = ReturnType<ReturnType<typeof driven>>
const view = (g: G, seat: number) => (seat ? g.b : g.a)
const ask = (g: G, seat: number) => g.q(view(g, seat))
/** Like driven() but attacks without /allow, so the rules limits still apply. */
const auto = (cards: Record<string, Record<string, string>>) => {
  const d = driven(cards)
  return (...args: Parameters<typeof d>) => {
    const g = d(...args)
    const attack = (label: string, seat = 0) => {
      const v = view(g, seat)
      v.do({ do: 'attack' })
      const q = ask(g, seat)
      if (!q) return
      const c = q.choices?.find(c => c.port === 'attack' && c.label.startsWith(label))
      assert.ok(c, `${label} is offered among ${q.choices?.map(c => c.label).join(', ')}`)
      v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
    }
    return { ...g, attack }
  }
}

const stock = (g: G, seat: number, zone: string, cards: Record<string, Record<string, string>>, names: string[]) => {
  g.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), zone, 'x')
}
const namesIn = (g: G, seat: number, zone: string) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
const idInHand = (g: G, seat: number, name: string) => {
  const card = (g.data.seats[seat].piles[HAND] ?? []).find(c => g.data.prints[c.print].name === name)
  assert.ok(card, `${name} is in seat ${seat}'s hand`)
  return card.id
}
const attachmentId = (g: G, name: string, seat: number) => {
  const host = g.card(name, seat)
  assert.ok(host, `${name} is in play`)
  const card = g.data.table.find(c => c.on === host.id && !c.under)
  assert.ok(card, `${name} has a card attached`)
  return card.id
}
const answerPort = (g: G, seat: number, port: string) => {
  const v = view(g, seat), q = ask(g, seat)
  assert.ok(q, `seat ${seat} is asked`)
  const c = q.choices?.find(c => c.port === port)
  assert.ok(c, `${port} is among ${q.choices?.map(c => c.port).join(', ')}`)
  v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
const pickCards = (g: G, seat: number, names: string[]) => {
  const v = view(g, seat), q = ask(g, seat)
  assert.ok(q?.cards, `seat ${seat} chooses cards`)
  const ids: string[] = []
  for (const name of names) {
    const found: { id: string; ok: boolean; front?: { name?: string } | null } | undefined = q.cards.find(c => c.ok && (c.front?.name ?? '') === name && !ids.includes(c.id))
    assert.ok(found, `${name} can be chosen from ${q.cards.filter(c => c.ok).map(c => c.front?.name).join(', ')}`)
    ids.push(found.id)
  }
  v.do({ do: 'answer', step: q.step, port: 'pick', ids })
}
const pickSome = (g: G, seat: number, n: number, name?: string) => {
  const v = view(g, seat), q = ask(g, seat)
  assert.ok(q?.cards, `seat ${seat} chooses cards`)
  const ok = q.cards.filter(c => c.ok && (!name || (c.front?.name ?? '') === name))
  const ids = ok.slice(0, n).map(c => c.id)
  assert.equal(ids.length, n, `${n} cards offered`)
  v.do({ do: 'answer', step: q.step, port: 'pick', ids })
}
const lots = (name = 'Pad') => Array.from({ length: 12 }, () => name)

// --------------------------------------------------------------------------------------------------------------------
// modern/834/a: Retreating keeps damage but removes Special Conditions.
// https://compendium.pokegym.net/ruling/834/
// Q: If my Active Pokemon has taken damage and I retreat it, does the damage go away?
// A: No. Retreating does not remove damage. (But it does remove Poison, Confusion, Sleep, or anything else that's the
//    result of a Pokemon's attack, including special attacks like Porygon's Conversion.)
// --------------------------------------------------------------------------------------------------------------------
const RETREAT_DAMAGE = {
  Retreater: mon('[C] Tap: 10 damage.', { HP: '200', 'Retreat Cost': '0' }),
  Reserve: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Poisoner: mon('[C] Venom: 10 damage. The Defending Pokemon is now Poisoned.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const retreatKeepsDamage: Variant = {
  name: 'rule',
  expected: 'Retreating keeps the damage counters on the Pokemon while removing its Poison, so it takes no more poison damage on the Bench.',
  run: t => {
    const g = auto(RETREAT_DAMAGE)(t, ['Retreater', 'Reserve'], ['Poisoner'], {
      b: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.pass(0)
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    g.attack('Venom', 1)
    assert.equal(g.harm('Retreater', 0), 20, 'Venom did 10 damage and Poison added 1 damage counter at the end of Bob\'s turn')
    assert.equal(g.card('Retreater', 0)!.counters.blue, 1, 'Retreater is Poisoned')
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn')

    g.a.do({ do: 'retreat' })
    const q = ask(g, 0)
    assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the free retreat is confirmed')
    answerPort(g, 0, 'yes')
    assert.equal(g.slot('Retreater', 0), 'bench', 'Retreater went to the Bench')
    assert.equal(g.slot('Reserve', 0), 'active', 'Reserve is now Ann\'s Active Pokemon')
    assert.equal(g.harm('Retreater', 0), 20, 'the damage stayed on Retreater')
    assert.equal(g.card('Retreater', 0)!.counters.blue, undefined, 'the Poison was removed')

    g.pass(0)
    assert.equal(g.harm('Retreater', 0), 20, 'the Benched Retreater takes no more poison damage')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/835/a: Retreating swaps the Active Pokemon with one on the Bench, so it cannot return itself.
// https://compendium.pokegym.net/ruling/835/
// Q: If I have Zubat (no retreat cost) as my Active and retreat him, can I bring him back as Active or do I have to
//    bring up another Benched Pokemon?
// A: When you retreat a Pokemon, you are swapping it (a switch) with another on the bench. So in this case, Zubat goes
//    to the bench, and you bring up a different Pokemon from your bench.
// --------------------------------------------------------------------------------------------------------------------
const FREE_RETREAT = {
  Zubat: mon('[C] Tap: 10 damage.', { HP: '100', 'Retreat Cost': '0' }),
  OtherA: mon('[C] Tap: 10 damage.', { HP: '100' }),
  OtherB: mon('[C] Tap: 10 damage.', { HP: '100' }),
  Pad: pad,
}
const freeRetreatSwap: Variant = {
  name: 'rule',
  expected: 'Retreating Zubat for free puts Zubat on the Bench and brings up one of the other Benched Pokemon; Zubat is not offered as the new Active Pokemon.',
  run: t => {
    const g = auto(FREE_RETREAT)(t, ['Zubat', 'OtherA', 'OtherB'], ['Pad'], {
      deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.a.do({ do: 'retreat' })
    answerPort(g, 0, 'yes')
    const q = ask(g, 0)
    assert.ok(q?.cards, 'a new Active Pokemon is chosen from the Bench')
    assert.deepEqual(q!.cards.filter(c => c.ok).map(c => c.front?.name).toSorted(), ['OtherA', 'OtherB'], 'Zubat is not a choice for the new Active Pokemon')
    pickCards(g, 0, ['OtherA'])
    assert.equal(g.slot('OtherA', 0), 'active', 'OtherA is now Ann\'s Active Pokemon')
    assert.equal(g.slot('Zubat', 0), 'bench', 'Zubat went to the Bench')
    assert.equal(g.slot('OtherB', 0), 'bench', 'OtherB stayed on the Bench')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/836/a: A full Bench does not prevent retreating.
// https://compendium.pokegym.net/ruling/836/
// Q: Can I retreat my Active Pokemon if my bench is full?
// A: Yup, when you retreat you are switching your active for one on your bench.
// --------------------------------------------------------------------------------------------------------------------
const FULL_BENCH = {
  Active: mon('[C] Tap: 10 damage.', { HP: '200', 'Retreat Cost': '0' }),
  B1: mon('[C] Tap: 10 damage.', { HP: '200' }),
  B2: mon('[C] Tap: 10 damage.', { HP: '200' }),
  B3: mon('[C] Tap: 10 damage.', { HP: '200' }),
  B4: mon('[C] Tap: 10 damage.', { HP: '200' }),
  B5: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
}
const fullBenchRetreat: Variant = {
  name: 'rule',
  expected: 'With a full Bench of 5 Pokemon, retreating still works: the Active Pokemon swaps with one of the 5 Benched Pokemon and the Bench stays full.',
  run: t => {
    const g = auto(FULL_BENCH)(t, ['Active', 'B1', 'B2', 'B3', 'B4', 'B5'], ['Pad'], {
      deck: lots(), bobsDeck: lots(), coins: [],
    })
    assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on).length, 6, 'Ann has 6 Pokemon in play, with a full Bench')
    g.a.do({ do: 'retreat' })
    answerPort(g, 0, 'yes')
    pickCards(g, 0, ['B1'])
    assert.equal(g.slot('B1', 0), 'active', 'B1 is now the Active Pokemon')
    assert.equal(g.slot('Active', 0), 'bench', 'the retreating Active Pokemon went to the Bench')
    assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on).length, 6, 'the Bench is still full after the swap')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/837/a: A free retreat cost cannot be overpaid to discard Energy.
// https://compendium.pokegym.net/ruling/837/
// Q: Can you over pay retreat cost? I mean like if you wanted to get rid of a Darkness Energy from a free retreat
//    pokemon, could you discard the darkness anyway when you retreat?
// A: No.
// --------------------------------------------------------------------------------------------------------------------
const RETREAT_COST = {
  Free: mon('[C] Tap: 10 damage.', { HP: '200', 'Retreat Cost': '0' }),
  Costly: mon('[C] Tap: 10 damage.', { HP: '200', 'Retreat Cost': '1' }),
  Reserve: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Darkness Energy': energy,
}
const noOverpay: Variant = {
  name: 'rule',
  expected: 'A Pokemon with a free Retreat Cost discards no Energy when it retreats, while a Retreat Cost of 1 discards one Energy.',
  run: t => {
    // Free retreat: the attached Darkness Energy cannot be discarded.
    const g = auto(RETREAT_COST)(t, ['Free', 'Reserve'], ['Pad'], {
      a: ['Darkness Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.a.do({ do: 'retreat' })
    const q = ask(g, 0)
    assert.equal(q?.cards ?? null, null, 'no Energy is asked for on a free retreat')
    answerPort(g, 0, 'yes')
    assert.equal(g.slot('Free', 0), 'bench', 'Free retreated')
    assert.deepEqual(g.on('Free', 0), ['Darkness Energy'], 'the Darkness Energy stayed attached to Free')
    assert.deepEqual(namesIn(g, 0, g.game.rules.discard!), [], 'nothing was discarded for the free retreat')

    // Control: a Retreat Cost of 1 must discard one attached Energy.
    const h = auto(RETREAT_COST)(t, ['Costly', 'Reserve'], ['Pad'], {
      a: ['Darkness Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    h.a.do({ do: 'retreat' })
    answerPort(h, 0, 'yes')
    assert.equal(h.slot('Costly', 0), 'bench', 'Costly retreated after paying its cost')
    assert.deepEqual(h.on('Costly', 0), [], 'the Darkness Energy was discarded for the cost')
    assert.deepEqual(namesIn(h, 0, h.game.rules.discard!), ['Darkness Energy'])
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/838/a: Team Aqua Hideout raises Retreat Cost: a Pokemon with no Retreat Cost gets 1, while a Poke-BODY that
// reduces the cost to zero still keeps it at zero.
// https://compendium.pokegym.net/ruling/838/
// Q: Team Aqua Hideout increases the Retreat Cost for certain types of Pokemon - how does this affect a Pokemon that
//    has a Poke-BODY that reduces the cost to zero, or a Pokemon that doesn't have a cost to retreat?
// A: If a Pokemon doesn't have a Retreat Cost, it now has a cost of one. If a Poke-BODY reduces the cost to zero, the
//    cost remains zero.
// Printing: MA_078, Team Aqua Hideout: Each Pokemon that does not have Team Aqua in its name pays [C] more to retreat.
// --------------------------------------------------------------------------------------------------------------------
const HIDEOUT = {
  'Team Aqua Hideout': { Stage: 'Trainer - Stadium', Text: 'This card stays in play when you play it. Discard this card if another Stadium comes into play. | Each Pokemon that does not have Team Aqua in its name pays [C] more to retreat.' },
  NoCost: { Stage: 'Basic', HP: '100', Type: 'Water', Text: '[C] Tap: 10 damage.' },
  Levitate: mon('Poke-Body: Levitate. This Pokemon has no Retreat Cost. | [C] Tap: 10 damage.', { HP: '100', Type: 'Water', 'Retreat Cost': '2' }),
  Cost1: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Water', 'Retreat Cost': '1' }),
  Reserve: mon('[C] Tap: 10 damage.', { HP: '100', Type: 'Water' }),
  Pad: pad,
  'Water Energy': energy,
}
const hideout: Variant = {
  name: 'rule',
  expected: 'Without Team Aqua Hideout a Pokemon with no Retreat Cost retreats for free; with it that Pokemon needs 1 Energy, while a Poke-BODY that reduces its Retreat Cost to 0 still retreats for free.',
  run: t => {
    // Baseline: no Retreat Cost means a free retreat.
    const base = auto(HIDEOUT)(t, ['NoCost', 'Reserve'], ['Pad'], {
      deck: lots(), bobsDeck: lots(), coins: [],
    })
    base.a.do({ do: 'retreat' })
    answerPort(base, 0, 'yes')
    assert.equal(base.slot('NoCost', 0), 'bench', 'NoCost retreats for free without the Stadium')

    // With Team Aqua Hideout, that same Pokemon now has a Retreat Cost of 1: it cannot retreat without Energy.
    const g = auto(HIDEOUT)(t, ['NoCost', 'Reserve'], ['Pad'], {
      hand: ['Team Aqua Hideout'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.lay('Team Aqua Hideout')
    g.a.do({ do: 'retreat' })
    assert.equal(g.q(g.a) ?? null, null, 'no retreat is offered without the Energy for its new cost')
    assert.match(g.notices(g.a).at(-1)!, /^It takes 1 Energy to retreat NoCost, and it has less/)
    assert.equal(g.slot('NoCost', 0), 'active', 'NoCost is still the Active Pokemon')
    assert.equal(g.slot('Reserve', 0), 'bench')

    stock(g, 0, HAND, HIDEOUT, ['Water Energy'])
    g.a.do({ do: 'attach', ids: [idInHand(g, 0, 'Water Energy')], to: g.card('NoCost', 0)!.id })
    g.a.do({ do: 'retreat' })
    answerPort(g, 0, 'yes')
    assert.equal(g.slot('NoCost', 0), 'bench', 'with 1 Energy NoCost paid the cost of 1 and retreated')
    assert.deepEqual(namesIn(g, 0, g.game.rules.discard!), ['Water Energy'], 'the 1 Energy was discarded for its Retreat Cost')

    // A Poke-BODY that reduces its own Retreat Cost to zero keeps the cost at zero under the Stadium.
    const h = auto(HIDEOUT)(t, ['Levitate', 'Reserve'], ['Pad'], {
      hand: ['Team Aqua Hideout'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    h.lay('Team Aqua Hideout')
    assert.equal(h.on('Levitate', 0).length, 0, 'Levitate has no Energy attached')
    h.a.do({ do: 'retreat' })
    const q = ask(h, 0)
    assert.ok(q?.choices?.some(c => c.port === 'yes'), 'Levitate\'s Retreat Cost remains zero under Team Aqua Hideout')
    answerPort(h, 0, 'yes')
    assert.equal(h.slot('Levitate', 0), 'bench', 'Levitate retreated for free')
    assert.deepEqual(namesIn(h, 0, h.game.rules.discard!), [], 'nothing was discarded for the free retreat')

    // Control: a printed Retreat Cost of 1 is raised to 2 by the Stadium.
    const c = auto(HIDEOUT)(t, ['Cost1', 'Reserve'], ['Pad'], {
      hand: ['Team Aqua Hideout'], a: ['Water Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    c.lay('Team Aqua Hideout')
    c.a.do({ do: 'retreat' })
    assert.match(c.notices(c.a).at(-1)!, /^It takes 2 Energy to retreat Cost1, and it has less/)
    assert.equal(c.slot('Cost1', 0), 'active', 'Cost1 cannot retreat with only 1 Energy against its raised cost')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/839/a: Retreating discards Energy attached to the Pokemon, not from the hand.
// https://compendium.pokegym.net/ruling/839/
// Q: When I retreat my Pokemon, do I discard the Energy from my hand or from the Pokemon?
// A: From the Pokemon.
// --------------------------------------------------------------------------------------------------------------------
const ENERGY_SOURCE = {
  Costly: mon('[C] Tap: 10 damage.', { HP: '200', 'Retreat Cost': '1' }),
  Reserve: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Darkness Energy': energy,
}
const retreatEnergyFromPokemon: Variant = {
  name: 'rule',
  expected: 'Retreating discards the Energy attached to the Active Pokemon, leaving an Energy card of the same name in the hand.',
  run: t => {
    const g = auto(ENERGY_SOURCE)(t, ['Costly', 'Reserve'], ['Pad'], {
      a: ['Darkness Energy'], hand: ['Darkness Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    const attached = attachmentId(g, 'Costly', 0)
    const held = idInHand(g, 0, 'Darkness Energy')
    g.a.do({ do: 'retreat' })
    answerPort(g, 0, 'yes')
    assert.equal(g.slot('Costly', 0), 'bench', 'Costly retreated')
    const discarded = g.data.seats[0].piles[g.game.rules.discard!] ?? []
    assert.equal(discarded.length, 1, 'one Energy was discarded')
    assert.equal(discarded[0].id, attached, 'the discarded card is the Energy that was attached to Costly')
    assert.ok((g.data.seats[0].piles[HAND] ?? []).some(c => c.id === held), 'the Darkness Energy in the hand is still in the hand')
    assert.equal(g.data.table.some(c => c.id === attached && c.on), false, 'the attached Energy left play')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/2127/a: An Energy card providing more than one Energy can pay a Retreat Cost with fewer cards.
// https://compendium.pokegym.net/ruling/2127/
// Q: How do you Retreat using Energy Cards that provide more than one Energy?
// A: Essentially you can discard a number of Energy cards equal to the total Retreat Cost, or you can discard until
//    you've fulfilled the Energy requirement in the Retreat Cost; but you cannot discard more Energy cards than the
//    total Retreat Cost. For example, if a Pokemon has a Retreat Cost of 2 you could discard either 1 or 2 Double
//    Turbo Energy to retreat it.
// Printing: BRS_151 (SWSH9_151), Double Turbo Energy: As long as this card is attached to a Pokemon, it provides
//    [C][C] Energy.
// --------------------------------------------------------------------------------------------------------------------
const DOUBLE_TURBO = {
  Cost2: mon('[C] Tap: 10 damage.', { HP: '200', 'Retreat Cost': '2' }),
  Reserve: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Double Turbo Energy': { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides [C][C] Energy. The attacks of the Pokemon this card is attached to do 20 less damage to your opponent's Pokemon (before applying Weakness and Resistance)." },
}
const multiEnergyRetreat: Variant = {
  name: 'rule',
  expected: 'With Retreat Cost 2, one Double Turbo Energy pays the cost, two can also both be discarded, and more cards than the Retreat Cost cannot be discarded.',
  run: t => {
    // One Double Turbo Energy is enough to pay a Retreat Cost of 2.
    const one = auto(DOUBLE_TURBO)(t, ['Cost2', 'Reserve'], ['Pad'], {
      a: ['Double Turbo Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    one.a.do({ do: 'retreat' })
    answerPort(one, 0, 'yes')
    assert.equal(one.slot('Cost2', 0), 'bench', 'one Double Turbo Energy paid the Retreat Cost of 2')
    assert.deepEqual(namesIn(one, 0, one.game.rules.discard!), ['Double Turbo Energy'], 'the one Double Turbo Energy was discarded')

    // With two attached, either 1 or 2 may be discarded.
    const two = auto(DOUBLE_TURBO)(t, ['Cost2', 'Reserve'], ['Pad'], {
      a: ['Double Turbo Energy', 'Double Turbo Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    two.a.do({ do: 'retreat' })
    answerPort(two, 0, 'yes')
    const q = ask(two, 0)
    assert.ok(q?.cards, 'the Energy to discard is chosen')
    assert.deepEqual([q!.least, q!.most], [1, 2], 'either 1 or 2 Double Turbo Energy may be discarded')
    pickCards(two, 0, ['Double Turbo Energy'])
    assert.equal(two.slot('Cost2', 0), 'bench', 'one Double Turbo Energy was enough')
    assert.deepEqual(namesIn(two, 0, two.game.rules.discard!), ['Double Turbo Energy'], 'one was discarded')

    const both = auto(DOUBLE_TURBO)(t, ['Cost2', 'Reserve'], ['Pad'], {
      a: ['Double Turbo Energy', 'Double Turbo Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    both.a.do({ do: 'retreat' })
    answerPort(both, 0, 'yes')
    pickCards(both, 0, ['Double Turbo Energy', 'Double Turbo Energy'])
    assert.equal(both.slot('Cost2', 0), 'bench', 'both Double Turbo Energy may also be discarded')
    assert.deepEqual(namesIn(both, 0, both.game.rules.discard!), ['Double Turbo Energy', 'Double Turbo Energy'], 'both were discarded')

    // With three attached and a Retreat Cost of 2, no more than 2 cards may be discarded.
    const three = auto(DOUBLE_TURBO)(t, ['Cost2', 'Reserve'], ['Pad'], {
      a: ['Double Turbo Energy', 'Double Turbo Energy', 'Double Turbo Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    three.a.do({ do: 'retreat' })
    answerPort(three, 0, 'yes')
    const q3 = ask(three, 0)
    assert.ok(q3?.cards, 'the Energy to discard is chosen')
    assert.equal(q3!.most, 2, 'no more Energy cards than the Retreat Cost of 2 may be discarded')
    pickSome(three, 0, 2)
    assert.equal(three.slot('Cost2', 0), 'bench', 'two Double Turbo Energy paid the cost')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/1676/a: A retreat that began while Fusion Strike Energy stopped Swaying Strangle completes after the
// Fusion Strike Energy is discarded to pay the Retreat Cost.
// https://compendium.pokegym.net/ruling/1676/
// Q: If I have a confused or poisoned Genesect V with 2 Fusion Strike Energy attached, and my opponent has a Cradily
//    with the "Swaying Strangle" Ability in play, would I be able to Retreat after I have discarded the 2 Fusion
//    Strike Energy cards as the cost, or would I no longer be able to Retreat?
// A: Since you began the Retreat process while Swaying Strangle was prevented by the Fusion Strike Energy, you get to
//    complete the action and Retreat even after discarding the 2 Fusion Strike Energy cards. The behavior is also
//    similar with Flygon's "Labyrinth of Sand" ability or Snorlax's "Block" ability.
// Printings: SM12_011 (Cradily, Swaying Strangle), SWSH8_244 (Fusion Strike Energy), SWSH3_091 (Flygon), BW8_101
//    (Snorlax)
// --------------------------------------------------------------------------------------------------------------------
const SWAYING = {
  'Genesect V': { Stage: 'Basic (V) (Fusion Strike)', HP: '190', Type: 'Metal', Weakness: 'Fire x2', 'Retreat Cost': '2', Text: "Ability: Fusion Strike System. Once during your turn, you may draw cards until you have as many cards in your hand as you have Fusion Strike Pokemon in play. | [M][M][C] Techno Blast: 210 damage. During your next turn, this Pokemon can't attack. | When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards." },
  Reserve: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Cradily: { Stage: 'Stage 2 - Lileep', HP: '150', Type: 'Grass', 'Retreat Cost': '3', Text: "Ability: Swaying Strangle. Your opponent's Pokemon that are affected by Special Conditions can't retreat. | [G][C][C] Poison Tentacles: 110 damage. Your opponent's Active Pokemon is now Poisoned." },
  'Fusion Strike Energy': { Stage: 'Energy - Special', Text: "This card can only be attached to a Fusion Strike Pokemon. If this card is attached to anything other than a Fusion Strike Pokemon, discard this card. As long as this card is attached to a Pokemon, it provides every type of Energy but provides only 1 Energy at a time. Prevent all effects of your opponent's Pokemon's Abilities done to the Pokemon this card is attached to." },
  'Grass Energy': energy,
  Pad: pad,
}
const fusionStrikeRetreat: Variant = {
  name: 'rule',
  expected: 'A Confused Genesect V with 2 Fusion Strike Energy can start and complete its retreat, discarding both Fusion Strike Energy as the cost, even though Swaying Strangle applies once they are gone; without Fusion Strike Energy, Swaying Strangle refuses the retreat.',
  run: t => {
    // Control: Swaying Strangle stops a Confused Genesect V without Fusion Strike Energy.
    const no = auto(SWAYING)(t, ['Genesect V', 'Reserve'], ['Cradily'], {
      a: ['Grass Energy', 'Grass Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    no.card('Genesect V', 0)!.turn = 2
    no.a.do({ do: 'retreat' })
    assert.equal(no.q(no.a) ?? null, null, 'no retreat is offered')
    assert.match(no.notices(no.a).at(-1)!, /can't retreat, because of Cradily/)
    assert.equal(no.slot('Genesect V', 0), 'active', 'Genesect V stayed Active')

    // With 2 Fusion Strike Energy, Swaying Strangle is prevented when the retreat begins, so it completes.
    const g = auto(SWAYING)(t, ['Genesect V', 'Reserve'], ['Cradily'], {
      a: ['Fusion Strike Energy', 'Fusion Strike Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    assert.deepEqual(g.on('Genesect V', 0), ['Fusion Strike Energy', 'Fusion Strike Energy'], 'both Fusion Strike Energy are attached')
    g.card('Genesect V', 0)!.turn = 2
    g.a.do({ do: 'retreat' })
    const q = ask(g, 0)
    assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the retreat is allowed because Fusion Strike Energy prevented Swaying Strangle')
    answerPort(g, 0, 'yes')
    assert.equal(g.slot('Reserve', 0), 'active', 'Reserve is now the Active Pokemon')
    assert.equal(g.slot('Genesect V', 0), 'bench', 'Genesect V completed the retreat after discarding the Fusion Strike Energy')
    assert.deepEqual(namesIn(g, 0, g.game.rules.discard!).toSorted(), ['Fusion Strike Energy', 'Fusion Strike Energy'], 'both Fusion Strike Energy were discarded as the cost')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/834/a', variants: [retreatKeepsDamage] },
  { key: 'modern/835/a', variants: [freeRetreatSwap] },
  { key: 'modern/836/a', variants: [fullBenchRetreat] },
  { key: 'modern/837/a', variants: [noOverpay] },
  { key: 'modern/838/a', variants: [hideout] },
  { key: 'modern/839/a', variants: [retreatEnergyFromPokemon] },
  { key: 'modern/2127/a', variants: [multiEnergyRetreat] },
  { key: 'modern/1676/a', variants: [fusionStrikeRetreat] },
]

export default scenarios
