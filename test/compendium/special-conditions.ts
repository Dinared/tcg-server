import assert from 'node:assert/strict'
import { HAND } from '../../shared/zones.ts'
import { driven, mon } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Special Conditions and Weakness/Resistance.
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

/** Puts named cards into a player's hand. */
const stock = (g: G, seat: number, zone: string, cards: Record<string, Record<string, string>>, names: string[]) => {
  g.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), zone, 'x')
}
const discardZone = (g: G) => g.game.rules.discard!
const namesIn = (g: G, seat: number, zone: string) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
const idsIn = (g: G, seat: number, zone: string, name: string) => (g.data.seats[seat].piles[zone] ?? []).filter(c => g.data.prints[c.print].name === name).map(c => c.id)
const idInHand = (g: G, seat: number, name: string) => {
  const id = idsIn(g, seat, HAND, name)[0]
  assert.ok(id, `${name} is in seat ${seat}'s hand`)
  return id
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
// modern/849/a: Sudowoodo — Watch and Learn after a failed Confusion check.
// https://compendium.pokegym.net/ruling/849/
// Q: What happens if my opponent failed a Confusion check last turn and I try to use Sudowoodo's "Watch and Learn"
//    attack? Would Sudowoodo take 3 damage counters?
// A: If the Pokemon failed its attack because of Confused, an attack was not used. Sudowoodo's Watch and Learn would
//    simply do nothing.
// Printing: BKP_067, Sudowoodo: [F][C] Watch and Learn: If your opponent's Pokemon used an attack during his or her
//    last turn, use it as this attack.
// --------------------------------------------------------------------------------------------------------------------
const WATCH = {
  Sudowoodo: mon("[F][C] Watch and Learn: If your opponent's Pokemon used an attack during his or her last turn, use it as this attack.", { HP: '110', Type: 'Fighting', 'Retreat Cost': '1' }),
  Striker: mon('[C] Strike: 50 damage.', { HP: '200', Type: 'Water' }),
  Pad: pad,
  'Fighting Energy': energy,
  'Fire Energy': energy,
}
const watchAndLearn: Variant = {
  name: 'rule',
  expected: 'After the opponent failed a Confusion check last turn, Sudowoodo\'s Watch and Learn does nothing and Sudowoodo takes no damage counters.',
  run: t => {
    const g = auto(WATCH)(t, ['Sudowoodo'], ['Striker'], {
      a: ['Fighting Energy', 'Fire Energy'], b: ['Fire Energy'], coins: [false],
      deck: lots(), bobsDeck: lots(),
    })
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn')
    g.pass(0)
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    g.card('Striker', 1)!.turn = 2
    g.attack('Strike', 1)
    assert.equal(g.flips(), 1, 'Bob\'s Confusion check was flipped')
    assert.equal(g.harm('Striker', 1), 30, 'failing Confusion put 3 damage counters on Striker')
    assert.equal(g.harm('Sudowoodo', 0), 0, 'no attack reached Sudowoodo')
    assert.equal(g.card('Striker', 1)!.turn, 2, 'Striker is still Confused')

    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn again')
    g.attack('Watch and Learn')
    assert.equal(g.flips(), 1, 'Watch and Learn flips no extra coin')
    assert.equal(g.harm('Striker', 1), 30, 'Watch and Learn did nothing, as no attack was used last turn')
    assert.equal(g.harm('Sudowoodo', 0), 0, 'Sudowoodo does not take 3 damage counters')
    assert.equal(g.q(g.a) ?? null, null, 'no attack or choice was carried out')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/850/a: Nidoking's Toxic double Poison is replaced by a later single Poison.
// https://compendium.pokegym.net/ruling/850/
// Q: If an opponent already has Nidoking's Toxic double Poison, then next turn I use a "normal Poison" attack, does
//    the opponent retain Toxic's double Poison condition or does it now become a single Poison condition?
// A: It would gain a single Poison effect (the new effect replaces the old one).
// Printing: BS_011, Nidoking: [G][G][G] Toxic: 20 damage. The Defending Pokemon is now Poisoned. It now takes 20
//    Poison damage instead of 10 after each player's turn (even if it was already Poisoned).
// Printing: BS_069, Weedle: [G] Poison Sting: 10 damage. Flip a coin. If heads, the Defending Pokemon is now Poisoned.
// --------------------------------------------------------------------------------------------------------------------
const TOXIC = {
  Nidoking: mon("[G][G][G] Toxic: 20 damage. The Defending Pokemon is now Poisoned. It now takes 20 Poison damage instead of 10 after each player's turn (even if it was already Poisoned). | [C] Poison Sting: 10 damage. Flip a coin. If heads, the Defending Pokemon is now Poisoned.", { HP: '200', Type: 'Grass', 'Retreat Cost': '2' }),
  Weedle: mon('[C] Venom: 20 damage. The Defending Pokemon is now Poisoned.', { HP: '200', Type: 'Grass' }),
  Pad: pad,
  'Grass Energy': energy,
  'Fire Energy': energy,
}
const poisonReplaced: Variant = {
  name: 'rule',
  expected: 'After Toxic put double Poison on the Defending Pokemon, a later normal Poison attack replaces it with a single Poison effect, so the next checkup puts 1 damage counter, not 2.',
  run: t => {
    const g = auto(TOXIC)(t, ['Nidoking'], ['Weedle'], {
      a: ['Grass Energy', 'Grass Energy', 'Grass Energy'], b: ['Fire Energy'], coins: [true],
      deck: lots(), bobsDeck: lots(),
    })
    g.attack('Toxic')
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    assert.equal(g.harm('Weedle', 1), 40, 'Toxic did 20 damage and the double Poison put 2 damage counters at the end of Ann\'s turn')
    assert.equal(g.card('Weedle', 1)!.counters.blue, 1, 'Weedle is Poisoned')

    g.attack('Venom', 1)
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn again')
    assert.equal(g.harm('Weedle', 1), 60, 'the double Poison was still in effect at the end of Bob\'s turn')
    assert.equal(g.harm('Nidoking', 0), 30, 'Nidoking took Venom\'s 20 damage and 1 poison counter')

    g.attack('Poison Sting')
    assert.equal(g.flips(), 1, 'Poison Sting flipped its coin')
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn again')
    assert.equal(g.harm('Weedle', 1), 80, 'Poison Sting did 10 and the new single Poison put only 1 damage counter at the end of Ann\'s turn')
    assert.equal(g.card('Weedle', 1)!.counters.blue, 1, 'Weedle is still Poisoned')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/851/a: Checking for Confusion comes before any choice or cost of the attack.
// https://compendium.pokegym.net/ruling/851/
// Q: (TPCi Rules Team) Checking for Confusion should be the very first thing you deal with after you announce what
//    attack you want to use. It must be done prior to making any choices the attack requires (such as choosing an
//    opponent's Pokemon), paying any costs (such as discarding energy), flipping a coin to see if the attack fails,
//    etc. As soon as you announce which attack you are going to use, you must check for Confusion immediately.
// --------------------------------------------------------------------------------------------------------------------
const CONFUSION_FIRST = {
  Flarer: mon("[R] Flare: Discard 2 [R] Energy cards attached to this Pokemon in order to use this attack. Choose 1 of your opponent's Benched Pokemon. This attack does 30 damage to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)", { HP: '100', Type: 'Fire' }),
  BobActive: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Benched1: mon(),
  Benched2: mon(),
  Pad: pad,
  'Fire Energy': energy,
}
const confusionFirst: Variant = {
  name: 'rule',
  expected: 'When Confused, a failed Confusion check stops the attack before its Energy cost is discarded or a Benched Pokemon is chosen; on heads the cost is paid and the choice is made.',
  run: t => {
    // Tails: the Confusion check fails before any cost or choice.
    const g = auto(CONFUSION_FIRST)(t, ['Flarer'], ['BobActive', 'Benched1', 'Benched2'], {
      a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], coins: [false], deck: lots(), bobsDeck: lots(),
    })
    g.card('Flarer', 0)!.turn = 2
    g.attack('Flare')
    assert.equal(g.flips(), 1, 'only the Confusion coin was flipped')
    assert.equal(g.harm('Flarer', 0), 30, 'the failed Confusion check put 3 damage counters on Flarer')
    assert.equal(g.harm('BobActive', 1), 0, 'the attack did nothing')
    assert.equal(g.harm('Benched1', 1) + g.harm('Benched2', 1), 0, 'no Benched Pokemon was damaged')
    assert.equal(g.on('Flarer', 0).filter(n => n === 'Fire Energy').length, 3, 'the attack cost was not paid')
    assert.equal(g.q(g.a) ?? null, null, 'no choice for the attack was asked')
    assert.equal(g.data.turn.seat, 1, 'the failed attack ended Ann\'s turn')

    // Heads: the same attack pays its cost and asks for its target.
    const h = auto(CONFUSION_FIRST)(t, ['Flarer'], ['BobActive', 'Benched1', 'Benched2'], {
      a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], coins: [true], deck: lots(), bobsDeck: lots(),
    })
    h.card('Flarer', 0)!.turn = 2
    h.attack('Flare')
    const cost = ask(h, 0)
    assert.ok(cost?.cards, 'the attack cost asks for 2 Fire Energy to discard')
    assert.deepEqual([cost!.least, cost!.most], [2, 2])
    pickCards(h, 0, ['Fire Energy', 'Fire Energy'])
    const target = ask(h, 0)
    assert.ok(target?.cards, 'the attack asks which Benched Pokemon is damaged')
    assert.deepEqual(target!.cards.filter(c => c.ok).map(c => c.front?.name).toSorted(), ['Benched1', 'Benched2'])
    pickCards(h, 0, ['Benched1'])
    assert.equal(h.harm('Benched1', 1), 30, 'Flare did 30 damage to the chosen Benched Pokemon')
    assert.equal(h.harm('Flarer', 0), 0, 'the Confusion check came up heads')
    assert.equal(h.on('Flarer', 0).filter(n => n === 'Fire Energy').length, 1, 'exactly the 2 Fire Energy of the cost were discarded')
    assert.equal(h.flips(), 1)
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/852/a: Burn puts 2 damage counters, then flips to see whether it is removed.
// https://compendium.pokegym.net/ruling/852/
// Q: (Sun & Moon FAQ) The Burned special condition has changed from Sun & Moon and onward. Now when a Pokemon is
//    Burned in between turns you first put two damage counters on that Pokemon then flip to see if the Burned
//    condition is removed (heads) or if it remains (tails).
// --------------------------------------------------------------------------------------------------------------------
const BURN = {
  Sear: mon('[C] Sear: 10 damage. The Defending Pokemon is now Burned.', { HP: '200', Type: 'Fire' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const burnOrder: Variant = {
  name: 'rule',
  expected: 'Between turns Burned puts 2 damage counters on the Pokemon and then flips: heads removes Burned, tails leaves it Burned, and the damage is placed in both cases.',
  run: t => {
    const run = (heads: boolean) => {
      const g = auto(BURN)(t, ['Sear'], ['Dummy'], {
        a: ['Fire Energy'], coins: [heads], deck: lots(), bobsDeck: lots(),
      })
      g.attack('Sear')
      assert.equal(g.flips(), 1, 'the coin for Burned is flipped')
      assert.equal(g.harm('Dummy', 1), 30, 'Sear did 10 damage and Burned put 2 damage counters before the flip')
      assert.equal(g.card('Dummy', 1)!.counters.red, heads ? undefined : 1, heads ? 'heads removed Burned' : 'tails kept Burned')
      assert.equal(g.data.turn.seat, 1)
    }
    run(true)
    run(false)
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/853/a: Paralysis lasts through the paralyzed Pokemon's next turn, then ends.
// https://compendium.pokegym.net/ruling/853/
// Q: Can you explain the process of Paralysis for me?
// A: I paralyze your Pokemon on MY TURN. On YOUR TURN it's Paralyzed, and at the end of YOUR turn it is UNPARALYZED.
//    Back on MY TURN, it is NOT PARALYZED.
// --------------------------------------------------------------------------------------------------------------------
const PARALYSIS = {
  Licker: mon('[C] Lick: 30 damage. Flip a coin. If heads, the Defending Pokemon is now Paralyzed.', { HP: '200' }),
  Bruiser: mon('[C] Smash: 20 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const paralysis: Variant = {
  name: 'rule',
  expected: 'A Pokemon Paralyzed on Ann\'s turn cannot attack on Bob\'s turn, is unparalyzed at the end of Bob\'s turn, and can attack normally on Bob\'s next turn.',
  run: t => {
    const g = auto(PARALYSIS)(t, ['Licker'], ['Bruiser'], {
      a: ['Fire Energy'], b: ['Fire Energy'], coins: [true], deck: lots(), bobsDeck: lots(),
    })
    g.attack('Lick')
    assert.equal(g.flips(), 1)
    assert.equal(g.card('Bruiser', 1)!.turn, 1, 'Bruiser was Paralyzed by Lick')
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    assert.equal(g.card('Bruiser', 1)!.turn, 1, 'Bruiser is still Paralyzed during Bob\'s turn')

    g.b.do({ do: 'attack' })
    assert.equal(g.q(g.b) ?? null, null, 'no attack is offered while Paralyzed')
    assert.match(g.notices(g.b).at(-1)!, /Bruiser is Paralyzed and can't attack/)
    assert.equal(g.data.turn.seat, 1, 'the refused attack changed nothing')

    g.pass(1)
    assert.equal(g.card('Bruiser', 1)!.turn, 0, 'Paralysis ended at the end of Bob\'s turn')
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn, and Bruiser is not Paralyzed')

    g.pass(0)
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn again')
    g.b.do({ do: 'attack' })
    assert.ok(g.q(g.b)?.choices?.some(c => c.port === 'attack' && c.label.startsWith('Smash')), 'Bruiser can attack normally on its next turn')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/854/a: An Asleep Pokemon flips to wake at the end of the same turn it fell Asleep, and Poison
// damages at the end of the same turn it was applied.
// https://compendium.pokegym.net/ruling/854/
// Q: Do I flip a coin to see if my Asleep Pokemon wakes up at the end of the same turn that it fell Asleep?
// A: Yes. You also place Poison damage at the end of the same turn a Pokemon got Poisoned.
// --------------------------------------------------------------------------------------------------------------------
const WAKING = {
  Sedate: mon('[C] Lull: The Defending Pokemon is now Asleep. | [C] Venom: 10 damage. The Defending Pokemon is now Poisoned.', { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const waking: Variant = {
  name: 'rule',
  expected: 'An Asleep Pokemon flips to wake at the end of the same turn it fell Asleep, and a Pokemon Poisoned that turn takes 1 poison counter at the end of that same turn.',
  run: t => {
    const sleep = (heads: boolean) => {
      const g = auto(WAKING)(t, ['Sedate'], ['Dummy'], {
        a: ['Fire Energy'], coins: [heads], deck: lots(), bobsDeck: lots(),
      })
      g.attack('Lull')
      assert.equal(g.flips(), 1, 'the wake-up coin is flipped at the end of the same turn it fell Asleep')
      assert.equal(g.card('Dummy', 1)!.turn, heads ? 0 : 3, heads ? 'heads wakes at once' : 'tails stays Asleep')
      assert.equal(g.data.turn.seat, 1)
    }
    sleep(true)
    sleep(false)

    const p = auto(WAKING)(t, ['Sedate'], ['Dummy'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    p.attack('Venom')
    assert.equal(p.harm('Dummy', 1), 20, 'Venom did 10 damage and Poison placed 1 damage counter at the end of the same turn')
    assert.equal(p.card('Dummy', 1)!.counters.blue, 1, 'Dummy is Poisoned')
    assert.equal(p.data.turn.seat, 1)
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/855/a: Benching resets attack effects.
// https://compendium.pokegym.net/ruling/855/
// Q: Does benching ALWAYS 'reset' the Pokemon completely?
// A: Benching always reset attack effects.
// --------------------------------------------------------------------------------------------------------------------
const BENCH_RESETS = {
  Pachirisu: mon("[L] Electrified Incisors: 10 damage. During your opponent's next turn, whenever they attach an Energy card from their hand to the Defending Pokemon, place 8 damage counters on that Pokemon.", { HP: '100', Type: 'Lightning' }),
  Defender: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water', 'Retreat Cost': '0' }),
  Spare: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water', 'Retreat Cost': '1' }),
  Pad: pad,
  'Lightning Energy': energy,
  'Water Energy': energy,
}
const benchingResets: Variant = {
  name: 'rule',
  expected: 'Energy attached while Defender is the Defending Pokemon puts 8 damage counters on it, but after it retreats to the Bench that attack effect is gone and attaching Energy to it adds no counters.',
  run: t => {
    const g = auto(BENCH_RESETS)(t, ['Pachirisu'], ['Defender', 'Spare'], {
      a: ['Lightning Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    stock(g, 1, HAND, BENCH_RESETS, ['Water Energy', 'Water Energy'])
    g.attack('Electrified Incisors')
    assert.equal(g.harm('Defender', 1), 10, 'Electrified Incisors did 10 damage')
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')

    g.b.do({ do: 'attach', ids: [idInHand(g, 1, 'Water Energy')], to: g.card('Defender', 1)!.id })
    assert.equal(g.harm('Defender', 1), 90, 'attaching Energy to the Defending Pokemon put 8 damage counters on it')

    g.b.do({ do: 'retreat' })
    const q = ask(g, 1)
    assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the retreat is confirmed')
    answerPort(g, 1, 'yes')
    assert.equal(g.slot('Defender', 1), 'bench', 'Defender retreated to the Bench')
    assert.equal(g.slot('Spare', 1), 'active', 'Spare is Bob\'s new Active Pokemon')
    assert.equal(g.harm('Defender', 1), 90, 'retreating did not remove its damage')

    g.b.do({ do: 'attach', ids: [idInHand(g, 1, 'Water Energy')], to: g.card('Defender', 1)!.id })
    assert.equal(g.harm('Defender', 1), 90, 'benching reset Electrified Incisors, so the attach put no damage counters on Defender')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/856/a: Poison lasts until the Pokemon is Benched, Evolved, or Knocked Out.
// https://compendium.pokegym.net/ruling/856/
// Q: How long does Poison last?
// A: Until the Pokemon is Benched, Evolved, or Knocked Out.
// --------------------------------------------------------------------------------------------------------------------
const POISON_DURATION = {
  Venom: mon('[C] Venom: 10 damage. The Defending Pokemon is now Poisoned.', { HP: '200' }),
  Seed: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Grass', 'Retreat Cost': '1' }),
  Bloom: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Seed', HP: '200', Type: 'Grass', 'Retreat Cost': '1' }),
  Frail: mon('[C] Tap: 10 damage.', { HP: '20', Type: 'Grass' }),
  Other: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Grass', 'Retreat Cost': '0' }),
  Pad: pad,
  'Fire Energy': energy,
  'Grass Energy': energy,
}
const poisonDuration: Variant = {
  name: 'rule',
  expected: 'Poison keeps placing a damage counter while the Pokemon stays in play, ends when it is Benched or Evolved (leaving its damage), and ends when it is Knocked Out by the poison.',
  run: t => {
    // While it stays in play Poison keeps going.
    const g = auto(POISON_DURATION)(t, ['Venom'], ['Seed', 'Other'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Venom')
    assert.equal(g.harm('Seed', 1), 20, 'Venom did 10 damage and 1 poison counter at the end of Ann\'s turn')
    g.pass(1)
    assert.equal(g.harm('Seed', 1), 30, 'Poison put another counter at the end of Bob\'s turn')
    g.pass(0)
    assert.equal(g.harm('Seed', 1), 40, 'Poison keeps going while Seed stays in play')

    // Benching ends Poison.
    const b = auto(POISON_DURATION)(t, ['Venom'], ['Seed', 'Other'], {
      a: ['Fire Energy'], b: ['Grass Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    b.attack('Venom')
    assert.equal(b.card('Seed', 1)!.counters.blue, 1, 'Seed is Poisoned')
    b.b.do({ do: 'retreat' })
    const rq = ask(b, 1)
    assert.ok(rq?.choices?.some(c => c.port === 'yes'), 'the retreat is confirmed')
    answerPort(b, 1, 'yes')
    assert.equal(b.slot('Seed', 1), 'bench')
    assert.equal(b.card('Seed', 1)!.counters.blue, undefined, 'benching ended Poison')
    assert.equal(b.harm('Seed', 1), 20, 'benching did not remove its damage')

    // Evolving ends Poison, but not damage.
    const e = auto(POISON_DURATION)(t, ['Venom'], ['Seed', 'Other'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    e.attack('Venom')
    assert.equal(e.card('Seed', 1)!.counters.blue, 1, 'Seed is Poisoned')
    stock(e, 1, HAND, POISON_DURATION, ['Bloom'])
    delete (e.card('Seed', 1) as unknown as { since?: number }).since
    e.b.do({ do: 'evolve', id: idInHand(e, 1, 'Bloom'), on: e.card('Seed', 1)!.id })
    assert.equal(e.slot('Bloom', 1), 'active')
    assert.equal(e.harm('Bloom', 1), 20, 'evolving kept the damage counters')
    assert.equal(e.card('Bloom', 1)!.counters.blue, undefined, 'evolving ended Poison')

    // Being Knocked Out by Poison also ends it.
    const k = auto(POISON_DURATION)(t, ['Venom'], ['Frail', 'Other'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    k.attack('Venom')
    const q = ask(k, 1)
    if (q?.choices?.some(c => c.port === 'out')) answerPort(k, 1, 'out')
    assert.ok(!k.card('Frail', 1), 'Poison Knocked Out the 20 HP Pokemon')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/857/a: A failed Confusion check does not use up the one GX attack per game.
// Q: If my Confused Pokemon tries to use a GX attack and flips Tails, does that use up my "one GX attack per game"?
// A: No. The attack was not used, so the GX attack is still available.
// --------------------------------------------------------------------------------------------------------------------
const GX_CONFUSION = {
  GXer: mon("[C] Mega GX: 100 damage. (You can't use more than 1 GX attack in a game.)", { Stage: 'Basic (GX)', HP: '200', Type: 'Fire' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '300', Type: 'Fire' }),
  Pad: pad,
  'Fire Energy': energy,
}
const gxConfusion: Variant = {
  name: 'rule',
  expected: 'A Confused GX attacker that flips tails takes Confusion damage without spending its GX attack; when its next attempt flips heads the GX attack is used and spent.',
  run: t => {
    const g = auto(GX_CONFUSION)(t, ['GXer'], ['Dummy'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [false, true],
    })
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn')
    g.card('GXer', 0)!.turn = 2
    g.attack('Mega GX')
    assert.equal(g.flips(), 1, 'the Confusion coin was flipped')
    assert.equal(g.harm('GXer', 0), 30, 'tails put 3 damage counters on the Attacking Pokemon')
    assert.equal(g.harm('Dummy', 1), 0, 'the GX attack did nothing')
    assert.ok(!(g.data.done ?? []).includes('0 gx'), 'the failed Confusion check did not spend the GX attack')

    assert.equal(g.data.turn.seat, 1, 'Bob\'s turn follows')
    g.pass(1)
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn again')
    g.attack('Mega GX')
    assert.equal(g.flips(), 2, 'the second attempt flipped its Confusion coin')
    assert.equal(g.harm('Dummy', 1), 100, 'heads let the GX attack through')
    assert.ok((g.data.done ?? []).includes('0 gx'), 'the executed GX attack is now spent')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/858/a: Waking up after the other player's turn lets a Pokemon act normally on its own turn.
// https://compendium.pokegym.net/ruling/858/
// Q: If my Pokemon fell asleep and it wakes up next turn, will it be able to attack on that turn or the next?
// A: You flip at the end of each player's turn. If it wakes up after the other player's turn, BEFORE yours, then
//    it would act normal on your turn.
// --------------------------------------------------------------------------------------------------------------------
const WAKE_ORDER = {
  AnnMon: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Sleeper: mon('[C] Lull: The Defending Pokemon is now Asleep.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const wakeOrder: Variant = {
  name: 'rule',
  expected: 'When the Asleep Pokemon wakes up after the opponent\'s turn, it attacks normally on its own turn; when it stays Asleep it cannot attack on that turn.',
  run: t => {
    const run = (heads: boolean) => {
      const g = auto(WAKE_ORDER)(t, ['AnnMon'], ['Sleeper'], {
        a: ['Fire Energy'], b: ['Fire Energy'], coins: [heads], deck: lots(), bobsDeck: lots(),
      })
      assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn')
      g.pass(0)
      assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
      g.attack('Lull', 1)
      assert.equal(g.flips(), 1, 'the wake-up coin is flipped at the end of Bob\'s turn')
      assert.equal(g.data.turn.seat, 0, 'Ann\'s turn is next')
      assert.equal(g.card('AnnMon', 0)!.turn, heads ? 0 : 3, heads ? 'waking up before its turn lets it act normally' : 'tails keeps it Asleep')
      if (heads) {
        g.attack('Tap')
        assert.equal(g.harm('Sleeper', 1), 10, 'AnnMon attacked normally on the turn it woke up')
      } else {
        g.a.do({ do: 'attack' })
        assert.equal(g.q(g.a) ?? null, null, 'no attack is offered while Asleep')
        assert.match(g.notices(g.a).at(-1)!, /AnnMon is Asleep and can't attack/)
      }
    }
    run(true)
    run(false)
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/859/a: You still flip when an attack tries to Poison an already Poisoned Pokemon.
// https://compendium.pokegym.net/ruling/859/
// Q: If the Defending Pokemon has a status change (like Poison) but an attack requires you to flip to see if the
//    same condition is afflicted, do you still have to flip? (Eg - Weedle's Poison Sting reads "Flip a coin. If heads,
//    the Defending Pokemon is Poisoned.")
// A: Yes, you have to though I can understand why you would consider it redundant.
// Printing: BS_069, Weedle: [G] Poison Sting: 10 damage. Flip a coin. If heads, the Defending Pokemon is now Poisoned.
// --------------------------------------------------------------------------------------------------------------------
const POISON_STING = {
  Weedle: mon('[C] Poison Sting: 10 damage. Flip a coin. If heads, the Defending Pokemon is now Poisoned.', { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const poisonStingFlip: Variant = {
  name: 'rule',
  expected: 'Poison Sting flips its coin even though the Defending Pokemon is already Poisoned.',
  run: t => {
    const g = auto(POISON_STING)(t, ['Weedle'], ['Dummy'], {
      a: ['Fire Energy'], coins: [false], deck: lots(), bobsDeck: lots(),
    })
    g.card('Dummy', 1)!.counters.blue = 1
    g.attack('Poison Sting')
    assert.equal(g.flips(), 1, 'the coin was flipped even though Dummy was already Poisoned')
    assert.equal(g.harm('Dummy', 1), 20, 'Poison Sting did 10 damage and the existing Poison added 1 damage counter')
    assert.equal(g.card('Dummy', 1)!.counters.blue, 1, 'Dummy is still Poisoned')
    assert.equal(g.data.turn.seat, 1)
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/860/a: An attack that puts an already Asleep Pokemon to Sleep still gets its wake-up flip.
// https://compendium.pokegym.net/ruling/860/
// Q: If you use an attack that puts your opponent's Pokemon to Sleep (like Haunter's Nightmare), and the Defending
//    Pokemon was already Asleep before you attacked, do you still have to flip a coin after the attack to see if it
//    wakes up?
// A: Yes, they get to flip at the end of each player's turn.
// Printing: FO_008, Haunter: [P] Nightmare: The Defending Pokemon is now Asleep. (Modern wording: [C] Nightmare: 10
//    damage. The Defending Pokemon is now Asleep.)
// --------------------------------------------------------------------------------------------------------------------
const ALREADY_ASLEEP_ATTACK = {
  Haunter: mon('[C] Nightmare: 10 damage. The Defending Pokemon is now Asleep.', { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const alreadyAsleepFlip: Variant = {
  name: 'rule',
  expected: 'After Nightmare puts an already Asleep Defending Pokemon to Sleep again, it still flips to wake at the end of the turn.',
  run: t => {
    const g = auto(ALREADY_ASLEEP_ATTACK)(t, ['Haunter'], ['Dummy'], {
      a: ['Fire Energy'], coins: [false], deck: lots(), bobsDeck: lots(),
    })
    g.card('Dummy', 1)!.turn = 3
    g.attack('Nightmare')
    assert.equal(g.flips(), 1, 'the wake-up coin was flipped even though Dummy was already Asleep')
    assert.equal(g.harm('Dummy', 1), 10, 'Nightmare did 10 damage')
    assert.equal(g.card('Dummy', 1)!.turn, 3, 'tails kept Dummy Asleep')
    assert.equal(g.data.turn.seat, 1)
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/861/a: An Asleep Pokemon has to flip at the end of each turn; it cannot choose to stay Asleep.
// https://compendium.pokegym.net/ruling/861/
// Q: If your Active Pokemon is Asleep, do you have to flip at the end of each turn, or can you stay Asleep if you wish?
// A: You have to flip.
// --------------------------------------------------------------------------------------------------------------------
const FORCED_WAKE = {
  Sleeper: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
}
const forcedWake: Variant = {
  name: 'rule',
  expected: 'An Asleep Pokemon flips at the end of every turn without the player choosing to stay Asleep.',
  run: t => {
    const g = auto(FORCED_WAKE)(t, ['Sleeper'], ['Dummy'], {
      coins: [false, false], deck: lots(), bobsDeck: lots(),
    })
    g.card('Sleeper', 0)!.turn = 3
    g.pass(0)
    assert.equal(g.flips(), 1, 'the Asleep Pokemon flips at the end of Ann\'s turn')
    assert.equal(g.card('Sleeper', 0)!.turn, 3, 'tails kept it Asleep')
    assert.equal(g.data.turn.seat, 1)
    g.pass(1)
    assert.equal(g.flips(), 2, 'it flips again at the end of Bob\'s turn')
    assert.equal(g.card('Sleeper', 0)!.turn, 3, 'tails kept it Asleep')
    assert.equal(g.data.turn.seat, 0)
    assert.equal(g.q(g.a) ?? null, null, 'no optional choice about staying Asleep was asked')
    assert.equal(g.q(g.b) ?? null, null, 'no optional choice about staying Asleep was asked')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/862/a: A check that an attack requires for another Special Condition is forced, not optional.
// https://compendium.pokegym.net/ruling/862/
// Q: If you "Paralyzed" your opponent's Active Pokemon and then use an attack that says "Flip a coin. If heads, your
//    opponent's Active Pokemon is now Confused.", is that attack a forced check or optional?
// A: It is a forced check.
// --------------------------------------------------------------------------------------------------------------------
const FORCED_CHECK = {
  Tagger: mon("[C] Tag: 20 damage. Flip a coin. If heads, your opponent's Active Pokemon is now Confused.", { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const forcedCheck: Variant = {
  name: 'rule',
  expected: 'An attack\'s coin flip for Confused is still made when the Defending Pokemon is already Paralyzed.',
  run: t => {
    const g = auto(FORCED_CHECK)(t, ['Tagger'], ['Dummy'], {
      a: ['Fire Energy'], coins: [false], deck: lots(), bobsDeck: lots(),
    })
    g.card('Dummy', 1)!.turn = 1
    g.attack('Tag')
    assert.equal(g.flips(), 1, 'the coin was flipped even though Dummy was already Paralyzed')
    assert.equal(g.harm('Dummy', 1), 20, 'Tag did 20 damage')
    assert.equal(g.card('Dummy', 1)!.turn, 1, 'tails left Dummy Paralyzed')
  },
}

// modern/863/a is blocked, see the batch report: the server does not model tournament time being called and
// finishing the current turn before between-turns Special Conditions.

// --------------------------------------------------------------------------------------------------------------------
// modern/864/a: Evolving removes Special Conditions but not damage.
// https://compendium.pokegym.net/ruling/864/
// Q: In the rules it states that when a Pokemon evolves it becomes free of Poison, Sleep, Confusion, Paralysis, or
//    anything else that may be the result of an attack. Does this mean that damage is also taken off of it when it
//    evolves?
// A: No.
// --------------------------------------------------------------------------------------------------------------------
const EVOLUTION = {
  Venom: mon('[C] Venom: 10 damage. The Defending Pokemon is now Poisoned.', { HP: '200' }),
  Seed: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Grass' }),
  Bloom: mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Seed', HP: '200', Type: 'Grass' }),
  Pad: pad,
  'Fire Energy': energy,
}
const evolution: Variant = {
  name: 'rule',
  expected: 'Evolving a Poisoned Pokemon removes Poison but keeps its damage counters.',
  run: t => {
    const g = auto(EVOLUTION)(t, ['Venom'], ['Seed'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Venom')
    assert.equal(g.harm('Seed', 1), 20, 'Seed has 20 damage and is Poisoned')
    assert.equal(g.card('Seed', 1)!.counters.blue, 1)
    stock(g, 1, HAND, EVOLUTION, ['Bloom'])
    delete (g.card('Seed', 1) as unknown as { since?: number }).since
    g.b.do({ do: 'evolve', id: idInHand(g, 1, 'Bloom'), on: g.card('Seed', 1)!.id })
    assert.equal(g.slot('Bloom', 1), 'active')
    assert.equal(g.harm('Bloom', 1), 20, 'evolving did not remove the damage')
    assert.equal(g.card('Bloom', 1)!.counters.blue, undefined, 'evolving removed Poison')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/865/a: Poison damages at the end of the same turn the Pokemon was Poisoned.
// https://compendium.pokegym.net/ruling/865/
// Q: My opponent attacks my Active, which causes 20 damage and Poisons it. Her turn is over. Do I then have to put
//    1 more damage [counter] on it because it is still Poisoned?
// A: Yes.
// --------------------------------------------------------------------------------------------------------------------
const POISON_TICK = {
  Venom: mon('[C] Venom: 20 damage. The Defending Pokemon is now Poisoned.', { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
  'Fire Energy': energy,
}
const poisonTick: Variant = {
  name: 'rule',
  expected: 'A Pokemon Poisoned by an attack takes 1 poison damage counter at the end of that same turn.',
  run: t => {
    const g = auto(POISON_TICK)(t, ['Venom'], ['Dummy'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Venom')
    assert.equal(g.data.turn.seat, 1, 'Ann\'s turn is over')
    assert.equal(g.harm('Dummy', 1), 30, 'Venom did 20 damage and Poison added 1 damage counter at the end of the same turn')
    assert.equal(g.card('Dummy', 1)!.counters.blue, 1, 'Dummy is Poisoned')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/866/a: The player whose Pokemon is Asleep flips the wake-up coin.
// https://compendium.pokegym.net/ruling/866/
// Q: When a Pokemon is put to Asleep who flips the coin at the end of the turn?
// A: The person whose Pokemon is asleep.
// --------------------------------------------------------------------------------------------------------------------
const WHO_FLIPS = {
  AnnMon: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Dummy: mon('[C] Tap: 10 damage.', { HP: '200' }),
  Pad: pad,
}
const whoFlips: Variant = {
  name: 'rule',
  expected: 'At the end of the turn, the owner of the Asleep Pokemon (Bob) flips the wake-up coin.',
  run: t => {
    const g = auto(WHO_FLIPS)(t, ['AnnMon'], ['Dummy'], {
      coins: [false], deck: lots(), bobsDeck: lots(),
    })
    g.card('Dummy', 1)!.turn = 3
    g.a.got = []
    g.pass(0)
    assert.equal(g.flips(), 1, 'one wake-up coin was flipped')
    const rolls = g.a.got.filter(m => m.t === 'roll') as { t: 'roll'; seat: number }[]
    assert.equal(rolls.length, 1, 'one coin roll was shown')
    assert.equal(rolls[0].seat, 1, 'Bob, whose Pokemon is Asleep, flipped the coin')
    assert.equal(g.card('Dummy', 1)!.turn, 3, 'tails kept Dummy Asleep')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/867/a: Gameplay / Special Conditions
// https://compendium.pokegym.net/ruling/867/
// Q: When both Active Pokemon are Asleep, who tries to wake up first?
// A: Usually you do them at the same time. If for some future reason it would matter, then the player whose turn is
//    next would flip first.
// --------------------------------------------------------------------------------------------------------------------
const bothAsleep: Variant = {
  name: 'rule',
  expected: 'At the end of a turn in which both Active Pokemon are Asleep, Bob, whose turn is next, flips his wake-up coin before Ann.',
  run: t => {
    const g = auto(WHO_FLIPS)(t, ['AnnMon'], ['Dummy'], {
      coins: [false, false], deck: lots(), bobsDeck: lots(),
    })
    g.card('AnnMon', 0)!.turn = 3
    g.card('Dummy', 1)!.turn = 3
    g.a.got = []
    g.pass(0)
    assert.equal(g.flips(), 2, 'both Active Pokemon flip a wake-up coin')
    const rolls = g.a.got.filter(m => m.t === 'roll') as { t: 'roll'; seat: number }[]
    assert.deepEqual(rolls.map(r => r.seat), [1, 0], 'Bob, whose turn is next, flips first and Ann second')
    assert.equal(g.card('AnnMon', 0)!.turn, 3, 'tails kept AnnMon Asleep')
    assert.equal(g.card('Dummy', 1)!.turn, 3, 'tails kept Dummy Asleep')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/874/a: Zap Zone's "any effects" does not ignore Clear Humming's effect that gives Altaria no Weakness.
// Q: Altaria has Weakness to Lightning but Clear Humming gives it no Weakness. What happens when Zebstrika attacks with
//    Zap Zone, which makes its attack's damage ignore effects on the opponent's Active Pokemon?
// A: "Any effects" does not include effects that alter Weakness or Resistance, so Weakness does not apply.
// Printing: XY6_074 Altaria, XY9_049 Zebstrika.
// --------------------------------------------------------------------------------------------------------------------
const ZAP_ZONE = {
  Zebstrika: mon("Ability: Zap Zone. Damage from the attacks of your [L] Pokemon isn't affected by any effects on your opponent's Active Pokemon. | [C][C] Crashing Bolt: 50+ damage. If your opponent's Active Pokemon has [F] Resistance, this attack does 60 more damage.", { HP: '120', Type: 'Lightning' }),
  Altaria: mon("Ability: Clear Humming. Each of your [C] Pokemon has no Weakness. | [C][C] Wing Attack: 30 damage.", { HP: '90', Type: 'Colorless', Weakness: 'Lightning x2' }),
  PlainColorless: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Colorless', Weakness: 'Lightning x2' }),
  Pad: pad,
  'Fire Energy': energy,
}
const zapWeaknessAltered: Variant = {
  name: 'rule',
  expected: 'Zap Zone does not ignore Clear Humming, so Zebstrika\'s 50-damage attack does 50 to Altaria with no Weakness; it still does 100 to a Lightning-Weak Pokemon without that effect.',
  run: t => {
    const g = auto(ZAP_ZONE)(t, ['Zebstrika'], ['Altaria'], {
      a: ['Fire Energy', 'Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Crashing Bolt')
    assert.equal(g.harm('Altaria', 1), 50, 'Clear Humming kept Weakness from doubling Crashing Bolt under Zap Zone')

    const h = auto(ZAP_ZONE)(t, ['Zebstrika'], ['PlainColorless'], {
      a: ['Fire Energy', 'Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    h.attack('Crashing Bolt')
    assert.equal(h.harm('PlainColorless', 1), 100, 'without Clear Humming, Weakness still doubles the 50 damage')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/875/a: Zap Zone does not ignore Weakness.
// https://compendium.pokegym.net/ruling/875/
// Q: If my Zebstrika with the "Zap Zone" Ability attacks a Pokemon with {L} Weakness, does the Weakness get ignored
//    because of "Zap Zone"?
// A: No, Weakness & Resistance are game mechanics, they are not effects that would be ignored because of Zap Zone.
// Printing: XY9_049, Zebstrika: Ability: Zap Zone. Damage from the attacks of your [L] Pokemon isn't affected by any
//    effects on your opponent's Active Pokemon.
// --------------------------------------------------------------------------------------------------------------------
const zapWeakness: Variant = {
  name: 'rule',
  expected: 'Zap Zone does not ignore Weakness, so Zebstrika\'s 50-damage attack does 100 to a Lightning-Weak Pokemon.',
  run: t => {
    const g = auto(ZAP_ZONE)(t, ['Zebstrika'], ['PlainColorless'], {
      a: ['Fire Energy', 'Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Crashing Bolt')
    assert.equal(g.harm('PlainColorless', 1), 100, 'Lightning Weakness still doubles Crashing Bolt under Zap Zone')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/876/a: An attack that ignores "any effects" still does not ignore Clear Humming's no-Weakness effect.
// Q: The term "any effects" does not include effects that alter Weakness and Resistance.
// --------------------------------------------------------------------------------------------------------------------
const ANY_EFFECTS = {
  Blaster: mon("[L] Blast: 50 damage. This attack's damage isn't affected by any effects on the Defending Pokemon.", { HP: '120', Type: 'Lightning' }),
  Altaria: ZAP_ZONE.Altaria,
  Weak: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Colorless', Weakness: 'Lightning x2' }),
  Pad: pad,
  'Lightning Energy': energy,
}
const anyEffectsWeakness: Variant = {
  name: 'rule',
  expected: 'An attack whose damage isn\'t affected by any effects still respects Clear Humming\'s no-Weakness effect: it does 50 to Altaria and 100 to a Lightning-Weak Pokemon without it.',
  run: t => {
    const g = auto(ANY_EFFECTS)(t, ['Blaster'], ['Altaria'], {
      a: ['Lightning Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Blast')
    assert.equal(g.harm('Altaria', 1), 50, 'Clear Humming kept Weakness from doubling the 50 damage')

    const h = auto(ANY_EFFECTS)(t, ['Blaster'], ['Weak'], {
      a: ['Lightning Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    h.attack('Blast')
    assert.equal(h.harm('Weak', 1), 100, 'without Clear Humming, Weakness still doubles the 50 damage')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/877/a: Each type of a dual-type Pokemon still counts for Weakness and Resistance.
// https://compendium.pokegym.net/ruling/877/
// Q: At a recent tournament, the TO ruled that if a Pokemon has resistance to a particular type, and a dual-type
//    Pokemon is that type and something else, it doesn't affect that Pokemon's attack at all. Is this true?
// A: No. If a Pokemon has more than one type, each type still counts against the Defending Pokemon's Weaknesses or
//    Resistances.
// --------------------------------------------------------------------------------------------------------------------
const DUAL_TYPE = {
  Dual: mon('[C] Mixed: 50 damage.', { HP: '200', Type: 'Fire/Water' }),
  WaterOnly: mon('[C] Mixed: 50 damage.', { HP: '200', Type: 'Water' }),
  Resisted: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water', Resistance: 'Fire -30' }),
  Weak: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water', Weakness: 'Fire x2' }),
  Pad: pad,
  'Fire Energy': energy,
}
const dualType: Variant = {
  name: 'rule',
  expected: 'A Fire/Water dual-type attacker is still reduced by Resistance to Fire and doubled by Weakness to Fire; a Water-only attacker is affected by neither.',
  run: t => {
    const g = auto(DUAL_TYPE)(t, ['Dual'], ['Resisted'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Mixed')
    assert.equal(g.harm('Resisted', 1), 20, 'the Fire half of the dual-type attacker is reduced by Resistance to Fire')
    const h = auto(DUAL_TYPE)(t, ['Dual'], ['Weak'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    h.attack('Mixed')
    assert.equal(h.harm('Weak', 1), 100, 'the Fire half of the dual-type attacker is doubled by Weakness to Fire')

    const i = auto(DUAL_TYPE)(t, ['WaterOnly'], ['Resisted'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    i.attack('Mixed')
    assert.equal(i.harm('Resisted', 1), 50, 'a Water-only attacker is not affected by Resistance to Fire')
    const j = auto(DUAL_TYPE)(t, ['WaterOnly'], ['Weak'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    j.attack('Mixed')
    assert.equal(j.harm('Weak', 1), 50, 'a Water-only attacker is not doubled by Weakness to Fire')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/823/a: A dual-type attacker multiplies once for each matching Weakness entry.
// Q: If "Raikou & Suicune LEGEND" (Lightning/Water) attacks "Suicune & Entei LEGEND" (Weakness Lightning/Water x2),
//    how is weakness calculated?
// A: Since the defender is Weak to both of the attacker's types, the damage is multiplied x4.
// --------------------------------------------------------------------------------------------------------------------
const DUAL_WEAKNESS = {
  Dual: mon('[C] Bolt: 100 damage.', { HP: '160', Type: 'Lightning/Water' }),
  Single: mon('[C] Bolt: 100 damage.', { HP: '160', Type: 'Lightning' }),
  Both: mon('[C] Tap: 10 damage.', { HP: '160', Type: 'Water/Fire', Weakness: 'Lightning/Water x2' }),
  Additive: mon('[C] Tap: 10 damage.', { HP: '300', Type: 'Colorless', Weakness: 'Lightning/Water +20' }),
  FireWater: mon('[C] Bolt: 100 damage.', { HP: '160', Type: 'Fire/Water' }),
  Resisted: mon('[C] Tap: 10 damage.', { HP: '300', Type: 'Colorless', Resistance: 'Fire/Water -30' }),
  Pad: pad,
  'Fire Energy': energy,
}
const dualWeakness: Variant = {
  name: 'rule',
  expected: 'A Lightning/Water attacker hitting a Weakness Lightning/Water x2 defender does four times its damage; a single-type attacker does twice, additive dual Weakness adds once per matching type, and dual Resistance reduces once per matching type.',
  run: t => {
    const g = auto(DUAL_WEAKNESS)(t, ['Dual'], ['Both'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    g.attack('Bolt')
    assert.equal(g.harm('Both', 1), 400, 'both Lightning and Water Weakness applied, so 100 became x4')

    const h = auto(DUAL_WEAKNESS)(t, ['Single'], ['Both'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    h.attack('Bolt')
    assert.equal(h.harm('Both', 1), 200, 'a Lightning-only attacker applies the Lightning Weakness only once')

    const i = auto(DUAL_WEAKNESS)(t, ['Dual'], ['Additive'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    i.attack('Bolt')
    assert.equal(i.harm('Additive', 1), 140, 'the +20 Weakness applied for both matching types')
    const j = auto(DUAL_WEAKNESS)(t, ['Single'], ['Additive'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    j.attack('Bolt')
    assert.equal(j.harm('Additive', 1), 120, 'a Lightning-only attacker adds the +20 once')

    const k = auto(DUAL_WEAKNESS)(t, ['FireWater'], ['Resisted'], {
      a: ['Fire Energy'], deck: lots(), bobsDeck: lots(), coins: [],
    })
    k.attack('Bolt')
    assert.equal(k.harm('Resisted', 1), 40, 'both Fire and Water Resistance applied, reducing 100 by 30 twice')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/823/a', variants: [dualWeakness] },
  { key: 'modern/849/a', variants: [watchAndLearn] },
  { key: 'modern/850/a', variants: [poisonReplaced] },
  { key: 'modern/851/a', variants: [confusionFirst] },
  { key: 'modern/852/a', variants: [burnOrder] },
  { key: 'modern/853/a', variants: [paralysis] },
  { key: 'modern/854/a', variants: [waking] },
  { key: 'modern/855/a', variants: [benchingResets] },
  { key: 'modern/856/a', variants: [poisonDuration] },
  { key: 'modern/857/a', variants: [gxConfusion] },
  { key: 'modern/858/a', variants: [wakeOrder] },
  { key: 'modern/859/a', variants: [poisonStingFlip] },
  { key: 'modern/860/a', variants: [alreadyAsleepFlip] },
  { key: 'modern/861/a', variants: [forcedWake] },
  { key: 'modern/862/a', variants: [forcedCheck] },
  { key: 'modern/864/a', variants: [evolution] },
  { key: 'modern/865/a', variants: [poisonTick] },
  { key: 'modern/866/a', variants: [whoFlips] },
  { key: 'modern/867/a', variants: [bothAsleep] },
  { key: 'modern/874/a', variants: [zapWeaknessAltered] },
  { key: 'modern/875/a', variants: [zapWeakness] },
  { key: 'modern/876/a', variants: [anyEffectsWeakness] },
  { key: 'modern/877/a', variants: [dualType] },
]

export default scenarios
