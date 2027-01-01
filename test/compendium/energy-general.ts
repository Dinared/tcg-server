import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from '../duel.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Energy cards in general.
// Each card is a minimal card with the wording the ruling depends on.

type G = ReturnType<typeof duel>
type Cards = Record<string, Record<string, string>>
const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const energy = { Stage: 'Energy' }
const special = (Text: string) => ({ Stage: 'Energy - Special', Text })

const stock = (g: G, cards: Cards, seat: number, zone: string, names: string[]) => {
  if (names.length) g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), zone, 'x')
}
const pile = (g: G, zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
const attached = (g: G, host: string, seat = 0) => {
  const card = g.card(host, seat)
  return card ? g.data.table.filter(c => c.on === card.id).map(c => g.data.prints[c.print].name) : []
}
const attempt = (g: G, name: string, seat = 0) => {
  const v = seat ? g.b : g.a
  v.do({ do: 'attack' })
  const q = g.q(v)
  if (!q) return false
  const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name))
  if (!c) {
    const none = q.choices.find(c => c.port === 'no')
    if (none) v.do({ do: 'answer', step: q.step, port: none.port, value: none.value })
    return false
  }
  v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  return true
}
const attack = (g: G, name: string, seat = 0) => { assert.ok(attempt(g, name, seat), `${name} is offered`) }
const noAttack = (g: G, seat = 0) => {
  const v = seat ? g.b : g.a, q = g.q(v)
  assert.ok(q, 'an attack choice is asked')
  const c = q.choices.find(c => c.port === 'no')
  assert.ok(c, `No attack is offered among ${q.choices.map(c => c.label).join(', ')}`)
  v.do({ do: 'answer', step: q!.step, port: c.port, value: c.value })
}
const pick = (g: G, names: string[], seat = 0) => {
  const v = seat ? g.b : g.a, q = g.q(v)
  assert.ok(q?.cards, 'a card choice is asked')
  const cards = q!.cards as { id: string; ok: boolean; front: { name: string } }[], ids: string[] = []
  for (const name of names) {
    const c = cards.find(c => c.ok && c.front.name === name && !ids.includes(c.id))
    assert.ok(c, `${name} can be chosen among ${cards.filter(c => c.ok).map(c => c.front.name).join(', ')}`)
    ids.push(c.id)
  }
  v.do({ do: 'answer', step: q!.step, port: 'pick', ids })
}
const consent = (g: G, seat = 0) => {
  const v = seat ? g.b : g.a, q = g.q(v)
  assert.ok(q, 'a question is asked')
  const c = q.choices.find(c => c.port === 'power' || c.port === 'yes') ?? q.choices.find(c => /^Use it/.test(c.label))
  assert.ok(c, `Use it is offered among ${q.choices.map(c => c.label).join(', ')}`)
  v.do({ do: 'answer', step: q!.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}

// modern/663/a is blocked, see the batch report: marking cards in a deck by turning them upside
// down is a physical table procedure, not an engine action or state.

// modern/664/a: https://compendium.pokegym.net/ruling/664/
// Q: Do you have to add Energy to a Pokémon and attack with your active Pokémon if you have
// Energies in your hand? A: No, you don't have to.
const noObligationToAttachOrAttack: Variant = {
  name: 'rule',
  expected: 'With a Fire Energy in hand and a legal attack on the Active Pokémon, a player may end the turn without attaching the Energy or attacking; attaching and attacking are both optional.',
  run: t => {
    const CARDS: Cards = { Plain: mon('[C] Tap: 50 damage.'), Next: mon(), 'Fire Energy': energy }
    const g = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Fire Energy'])
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Fire Energy'], 'Ann has an Energy card in hand')
    assert.deepEqual(attached(g, 'Plain'), [], 'Ann has not attached it')
    g.a.do({ do: 'turnto', by: 1 })
    assert.equal(g.data.turn.seat, 1, 'Ann ended her turn without attaching Energy or attacking')
    assert.deepEqual(g.a.hand().map(c => c.front.name), ['Fire Energy'], 'the Energy is still in her hand')
    assert.deepEqual(attached(g, 'Plain'), [], 'no Energy was attached')
    assert.equal(g.harm('Next', 1), 0, 'no attack was made')

    // Control: the same hand can be attached to the Active Pokémon, which can then attack.
    const h = duel(t, CARDS, ['Plain'], ['Next'], {}, ['Fire Energy'])
    const card = h.a.hand().find(c => c.front.name === 'Fire Energy')!
    h.a.do({ do: 'attach', ids: [card.id], to: h.card('Plain', 0)!.id })
    assert.deepEqual(attached(h, 'Plain'), ['Fire Energy'])
    attack(h, 'Tap')
    assert.equal(h.harm('Next', 1), 50, 'attaching and attacking are legal when chosen')
  },
}

// modern/665/a: https://compendium.pokegym.net/ruling/665/
// A Special Energy card remains a Special Energy card regardless of what happens to it. A Fire
// Burned Rainbow Energy may only produce Fire energy but it would still be considered a Special
// Energy card as well.
const specialRemainsSpecial: Variant = {
  name: 'rule',
  expected: 'After Quiet changes a Special Energy card to provide only Colorless Energy, it is still a Special Energy card for effects that check for one, and it no longer provides Fire Energy.',
  run: t => {
    const CARDS: Cards = {
      Quiet: mon('Ability: Gift. All Special Energy attached to Pokemon (both yours and your opponent\'s) provide [C] Energy and have no other effect. | [C] Tap: 10 damage.'),
      Checker: mon('[C] See: 10+ damage. If this Pokemon has any Special Energy cards attached to it, this attack does 50 more damage. | [R] Burn: 30 damage.'),
      Plain: mon(),
      'Flex Energy': special('While in play, this card provides every type of Energy but only 1 Energy at a time.'),
    }
    const g = duel(t, CARDS, ['Checker', 'Quiet'], ['Plain'], { a: ['Flex Energy'] }, [])
    // See is payable by the Colorless Energy Quiet provides; Burn is not, despite Flex being a Special Energy.
    g.a.do({ do: 'attack' })
    const q = g.q(g.a)
    assert.ok(q?.choices.some(c => c.port === 'attack' && c.label.startsWith('See')), 'Flex Energy provides the Colorless Energy for See')
    assert.ok(!q?.choices.some(c => c.port === 'attack' && c.label.startsWith('Burn')), 'Flex Energy no longer provides Fire Energy under Quiet')
    const see = q!.choices.find(c => c.port === 'attack' && c.label.startsWith('See'))!
    g.a.do({ do: 'answer', step: q!.step, port: 'attack', value: see.value })
    assert.equal(g.harm('Plain', 1), 60, 'the changed Special Energy still counts as Special Energy for See')

    // Control: without Quiet, Flex Energy provides every type and can pay the Fire attack too.
    const h = duel(t, CARDS, ['Checker'], ['Plain'], { a: ['Flex Energy'] }, [])
    attack(h, 'Burn')
    assert.equal(h.harm('Plain', 1), 30, 'without Quiet, Flex Energy also provides Fire Energy')
  },
}

// modern/666/a: https://compendium.pokegym.net/ruling/666/
// Any card that provides Energy is considered an Energy card of the type it provides. So a Double
// Colorless Energy turned into Fire Energy by Base Set Charizard's Energy Burn is one Fire Energy
// card that provides 2 Fire Energy: "[R] Energy card attached" counts one card, while
// "[R] Energy attached" counts two units (and gives two coin flips).
export const energyBurnCounts: Variant = {
  name: 'rule',
  expected: 'Energy Burn turns a Double Colorless Energy attached to Base Set Charizard into one Fire Energy card that provides 2 Fire Energy: "[R] Energy card attached" damage and coin flips count one card, while "[R] Energy attached" damage and coin flips count its two units.',
  run: t => {
    const CARDS: Cards = {
      Charizard: mon("Pokemon Power: Energy Burn. As often as you like during your turn (before your attack), you may turn all Energy attached to Charizard into [R] Energy for the rest of the turn. This power can't be used if Charizard is Asleep, Confused, or Paralyzed. | [R] Card Damage: 10+ damage. This attack does 20 more damage for each [R] Energy card attached to this Pokemon. | [R] Unit Damage: 10+ damage. This attack does 20 more damage for each [R] Energy attached to this Pokemon. | [R] Card Flip: Flip a coin for each [R] Energy card attached to this Pokemon. This attack does 20 damage times the number of heads. | [R] Unit Flip: Flip a coin for each [R] Energy attached to this Pokemon. This attack does 20 damage times the number of heads.", { Stage: 'Stage 2 - Charmeleon', HP: '120', Type: 'Fire' }),
      Target: mon('[C] Tap: 10 damage.', { HP: '200', Type: 'Water' }),
      'Double Colorless Energy': special('This card provides [C][C] Energy.'),
    }
    const burn = (attackName: string) => {
      const g = duel(t, CARDS, ['Charizard'], ['Target'], { a: ['Double Colorless Energy'] }, [])
      const original = g.room.game.coin
      let flips = 0
      g.room.game.coin = () => { flips++; return true }
      t.after(() => { g.room.game.coin = original })
      assert.equal(attempt(g, attackName), false, 'before Energy Burn the Colorless card cannot pay a [R] attack cost')
      g.a.do({ do: 'ability', id: g.card('Charizard', 0)!.id })
      for (let i = 0; i < 3 && g.q(g.a)?.choices; i++) {
        const q = g.q(g.a)!
        const c = q.choices.find(c => c.port === 'power' || c.port === 'yes') ?? q.choices.find(c => /^Use it/.test(c.label))
        if (!c) break
        g.a.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
      }
      assert.ok(g.room.game.rules.zones.length > 0, 'the room is still live after Energy Burn resolves')
      attack(g, attackName)
      return { g, flips: () => flips }
    }

    // Damage scaling: "[R] Energy card attached" counts the burned DCE once; "[R] Energy attached" counts its two units.
    const cardDamage = burn('Card Damage')
    assert.equal(cardDamage.g.harm('Target', 1), 30, 'one Fire Energy card gives 10 + 20 damage')
    const unitDamage = burn('Unit Damage')
    assert.equal(unitDamage.g.harm('Target', 1), 50, 'two Fire Energy units give 10 + 40 damage')

    // Coin flips: "[R] Energy card attached" gives one flip; "[R] Energy attached" gives two.
    const cardFlip = burn('Card Flip')
    assert.equal(cardFlip.flips(), 1, 'one Fire Energy card gives one coin flip')
    assert.equal(cardFlip.g.harm('Target', 1), 20, 'one heads gives 20 damage')
    const unitFlip = burn('Unit Flip')
    assert.equal(unitFlip.flips(), 2, 'two Fire Energy units give two coin flips')
    assert.equal(unitFlip.g.harm('Target', 1), 40, 'two heads give 40 damage')
  },
}

// modern/667/a: https://compendium.pokegym.net/ruling/667/
// If a card gives off Energy of any type then that card counts as an Energy card of that type.
// A Buzzap'd Electrode chosen to give 2 Grass Energy counts as a Grass Energy card and can be
// Energy Transferred by Venusaur's Pokémon Power.
// This variant covers fixed Grass wording only: the Electrode card here always gives [G] Energy.
// The Electrode that lets the player choose the type is covered by the chosenType variant below.
const buzzapIsGrassCard: Variant = {
  name: 'rule',
  expected: 'Electrode with fixed [G] wording, attached as a Special Energy card that provides 2 Grass Energy, is a Grass Energy card: it pays [G][G] itself and Venusaur\'s Energy Trans moves it from one Pokémon to another.',
  run: t => {
    const CARDS: Cards = {
      Electrode: mon('Ability: Buzzap. Once during your turn (before your attack), you may Knock Out this Pokemon and attach it to one of your [G] Pokemon as a Special Energy card. This card provides 2 [G] Energy only while this card is attached to a Pokemon. | [C] Tap: 10 damage.', { HP: '100', Type: 'Lightning' }),
      Venusaur: mon("Pokemon Power: Energy Trans. As often as you like during your turn (before your attack), you may take a Grass Energy card attached to 1 of your Pokemon and attach it to a different one. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed. | [G][G] Big: 40 damage.", { Type: 'Grass' }),
      Target: mon('[C] Tap: 10 damage.', { Type: 'Grass' }),
      Pad: mon(), 'Prize A': mon(), 'Prize B': mon(),
    }
    const g = duel(t, CARDS, ['Venusaur', 'Electrode', 'Target'], ['Pad'], {}, [])
    const prizes = g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key
    stock(g, CARDS, 1, prizes, ['Prize A', 'Prize B'])

    // Buzzap Electrode and attach it to Venusaur as a Special Energy card.
    g.a.do({ do: 'ability', id: g.card('Electrode', 0)!.id })
    consent(g)
    const q = g.q(g.a)
    assert.ok(q?.cards, 'Buzzap asks which [G] Pokémon receives Electrode')
    const ok = q!.cards.filter(c => c.ok).map(c => c.front.name).toSorted()
    assert.deepEqual(ok, ['Target', 'Venusaur'], 'both of Ann\'s Grass Pokémon can receive it')
    pick(g, ['Venusaur'])
    assert.deepEqual(attached(g, 'Venusaur'), ['Electrode'], 'Electrode is attached to Venusaur as Energy')

    // It provides 2 Grass Energy, enough for Venusaur's [G][G] attack on its own.
    g.a.do({ do: 'attack' })
    const choices = g.q(g.a)!.choices
    assert.ok(choices.some(c => c.port === 'attack' && c.label.startsWith('Big')), 'the one attached card provides 2 Grass Energy for [G][G]')
    noAttack(g)

    // It counts as a Grass Energy card, so Energy Trans can move it to Target.
    const energyTrans = () => {
      const offered = g.room.game.availability(0).options[g.card('Venusaur', 0)!.id]?.activate ?? []
      assert.ok(offered.some(o => o.label.startsWith('Energy Trans')), 'Energy Trans is offered')
      assert.ok(!offered.some(o => /Buzzap/.test(o.label)), 'the attached Electrode lends no Ability')
      g.a.do({ do: 'ability', id: g.card('Venusaur', 0)!.id })
      const abilityQ = g.q(g.a)
      const choose = abilityQ?.choices.find(c => c.port === 'power')!
      assert.ok(choose, 'the Ability is confirmed')
      g.a.do({ do: 'answer', step: abilityQ!.step, port: choose.port, ...(choose.value === undefined ? {} : { value: choose.value }) })
    }
    energyTrans()
    // Answer any choice of source or destination the engine asks; only Electrode and Target fit.
    for (let i = 0; i < 5 && g.q(g.a)?.cards; i++) {
      const nq = g.q(g.a)!
      const pickOne = nq.cards!.find(c => c.ok && (c.front.name === 'Electrode' || c.front.name === 'Target'))
      assert.ok(pickOne, 'a legal Energy Trans choice is offered')
      g.a.do({ do: 'answer', step: nq.step, port: 'pick', ids: [pickOne.id] })
    }
    assert.deepEqual(attached(g, 'Target'), ['Electrode'], 'Energy Trans moved the Electrode card as a Grass Energy card')
    assert.deepEqual(attached(g, 'Venusaur'), [], 'Venusaur no longer has the Energy card')
  },
}

// Same ruling, with an Electrode worded like the printed card: the player chooses the type of Energy.
export const buzzapChosenType: Variant = {
  name: 'chosenType',
  expected: 'Electrode, which Buzzap turns into an Energy card of a type the player chooses (Grass), provides 2 Grass Energy and is a Grass Energy card: it pays [G][G] itself and Venusaur\'s Energy Trans moves it from one Pokémon to another. Control: when Fire is chosen instead, Energy Trans cannot move it.',
  run: t => {
    const CARDS: Cards = {
      Electrode: mon("Pokemon Power: Buzzap. At any time during your turn (before your attack), you may Knock Out Electrode and attach it to 1 of your other Pokemon. If you do, choose a type of Energy. Electrode is now an Energy card (instead of a Pokemon) that provides 2 energy of that type. This power can't be used if Electrode is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.", { HP: '100', Type: 'Lightning' }),
      Venusaur: mon("Pokemon Power: Energy Trans. As often as you like during your turn (before your attack), you may take 1 [G] Energy card attached to 1 of your Pokemon and attach it to a different one. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed. | [G][G] Big: 40 damage.", { Type: 'Grass' }),
      Target: mon('[C] Tap: 10 damage.', { Type: 'Grass' }),
      Pad: mon(), 'Prize A': mon(), 'Prize B': mon(),
    }
    /** Buzzaps Electrode onto Venusaur as Energy of the given type. */
    const buzzap = (type: string) => {
      const g = duel(t, CARDS, ['Venusaur', 'Electrode', 'Target'], ['Pad'], {}, [])
      const prizes = g.room.game.rules.zones.find(z => z.label === 'Prizes')!.key
      stock(g, CARDS, 1, prizes, ['Prize A', 'Prize B'])

      // Buzzap Electrode, attach it to Venusaur, and choose its type.
      g.a.do({ do: 'ability', id: g.card('Electrode', 0)!.id })
      consent(g)
      const q = g.q(g.a)
      assert.ok(q?.cards, 'Buzzap asks which Pokémon receives Electrode')
      pick(g, ['Venusaur'])
      const typeQ = g.q(g.a)
      assert.ok(typeQ?.choices.some(c => c.label.includes(type)), `${type} is offered as a type among ${typeQ?.choices.map(c => c.label).join(', ')}`)
      const chosen = typeQ!.choices.find(c => c.label.includes(type))!
      g.a.do({ do: 'answer', step: typeQ!.step, port: chosen.port, ...(chosen.value === undefined ? {} : { value: chosen.value }) })
      assert.deepEqual(attached(g, 'Venusaur'), ['Electrode'], 'Electrode is attached to Venusaur as Energy')
      return g
    }
    const g = buzzap('Grass')

    // It provides 2 Grass Energy, enough for Venusaur's [G][G] attack on its own.
    g.a.do({ do: 'attack' })
    const choices = g.q(g.a)!.choices
    assert.ok(choices.some(c => c.port === 'attack' && c.label.startsWith('Big')), 'the one attached card provides 2 Grass Energy for [G][G]')
    noAttack(g)

    // It counts as a Grass Energy card, so Energy Trans can move it to Target.
    const energyTrans = () => {
      const offered = g.room.game.availability(0).options[g.card('Venusaur', 0)!.id]?.activate ?? []
      assert.ok(offered.some(o => o.label.startsWith('Energy Trans')), 'Energy Trans is offered')
      assert.ok(!offered.some(o => /Buzzap/.test(o.label)), 'the attached Electrode lends no Ability')
      g.a.do({ do: 'ability', id: g.card('Venusaur', 0)!.id })
      const abilityQ = g.q(g.a)
      const choose = abilityQ?.choices.find(c => c.port === 'power')!
      assert.ok(choose, 'the Ability is confirmed')
      g.a.do({ do: 'answer', step: abilityQ!.step, port: choose.port, ...(choose.value === undefined ? {} : { value: choose.value }) })
    }
    energyTrans()
    // Answer any choice of source or destination the engine asks; only Electrode and Target fit.
    for (let i = 0; i < 5 && g.q(g.a)?.cards; i++) {
      const nq = g.q(g.a)!
      const pickOne = nq.cards!.find(c => c.ok && (c.front.name === 'Electrode' || c.front.name === 'Target'))
      assert.ok(pickOne, 'a legal Energy Trans choice is offered')
      g.a.do({ do: 'answer', step: nq.step, port: 'pick', ids: [pickOne.id] })
    }
    assert.deepEqual(attached(g, 'Target'), ['Electrode'], 'Energy Trans moved the Electrode card as a Grass Energy card')
    assert.deepEqual(attached(g, 'Venusaur'), [], 'Venusaur no longer has the Energy card')

    // Control: an Electrode that gives Fire is not a Grass Energy card, so there is nothing for Energy Trans to move.
    const fire = buzzap('Fire')
    fire.a.do({ do: 'ability', id: fire.card('Venusaur', 0)!.id })
    const fireQ = fire.q(fire.a)
    assert.ok(!`${fireQ?.title} ${fireQ?.choices?.map(c => c.label).join(' ')}`.includes('Energy Trans'), 'Energy Trans is not offered for a Fire Electrode')
    assert.deepEqual(attached(fire, 'Venusaur'), ['Electrode'], 'the Fire Electrode stays on Venusaur')
  },
}

// Regression for issue #231, alongside the Buzzap scenarios above: an Electrode that becomes an Energy card
// attached to another Pokémon lends no Ability to its host, while a genuine Pokémon Tool still lends its Ability.
test('a Buzzap\'d Electrode attached as Energy lends no Ability to its host; a Tool still lends its Ability', t => {
  const CARDS: Cards = {
    Electrode: mon("Ability: Buzzap. Once during your turn (before your attack), you may Knock Out this Pokemon and attach it to one of your [G] Pokemon as a Special Energy card. This card provides 2 [G] Energy only while this card is attached to a Pokemon. | [C] Tap: 10 damage.", { HP: '100', Type: 'Lightning' }),
    Target: mon('[C] Tap: 10 damage.', { Type: 'Grass' }),
    Other: mon(),
    Helper: { Stage: 'Trainer - Pokemon Tool', Text: 'Ability: Help. Once during your turn, you may draw a card.' },
    Pad: mon(),
  }
  const g = duel(t, CARDS, ['Target', 'Electrode'], ['Other'], {}, [])
  g.a.do({ do: 'ability', id: g.card('Electrode', 0)!.id })
  consent(g)
  pick(g, ['Target'])
  assert.deepEqual(attached(g, 'Target'), ['Electrode'], 'Electrode is attached to Target as Energy')
  const targetId = g.card('Target', 0)!.id
  const lent = g.room.game.availability(0).options[targetId]?.activate ?? []
  assert.ok(!lent.some(o => /Buzzap/.test(o.label)), 'the converted Electrode lends no Buzzap Ability to Target')
  assert.deepEqual(lent, [], 'Target has no Ability from the attached Energy card')
  g.a.got = []
  g.a.do({ do: 'ability', id: targetId })
  assert.equal(g.q(g.a) ?? null, null, 'attempting to use the host\'s Ability asks nothing')
  assert.match(g.notices(g.a).at(-1) ?? '', /has no ability that you use/, 'the host has no Ability to use')

  // Control: an actual Pokémon Tool with an Ability still lends it to the Pokémon it is attached to.
  const h = duel(t, CARDS, ['Target'], ['Other'], { a: ['Helper'] }, [])
  stock(h, CARDS, 0, h.room.game.rules.deck!, ['Pad'])
  const host = h.card('Target', 0)!.id
  assert.ok((h.room.game.availability(0).options[host]?.activate ?? []).some(o => o.label === 'Help'), 'a genuine Tool lends its Ability to its host')
  h.a.do({ do: 'ability', id: host })
  let answer = h.q(h.a)
  assert.ok(answer?.choices?.some(c => c.port === 'power'), 'the lent Ability is confirmed')
  const confirm = answer!.choices.find(c => c.port === 'power')!
  h.a.do({ do: 'answer', step: answer!.step, port: confirm.port, value: confirm.value })
  answer = h.q(h.a)
  if (answer?.choices?.some(c => c.port === 'yes')) {
    const yes = answer.choices.find(c => c.port === 'yes')!
    h.a.do({ do: 'answer', step: answer.step, port: yes.port, value: yes.value })
  }
  assert.ok(h.a.hand().some(c => c.front.name === 'Pad'), 'the lent Help Ability drew a card')
})

// modern/668/a: https://compendium.pokegym.net/ruling/668/
// Most Special Energy cards that provide a particular energy type do not provide that type when
// it is in the deck, the discard pile, or in your hand.
const specialOnlyWhileAttached: Variant = {
  name: 'rule',
  expected: 'A Special Energy card that provides Fire Energy only while attached is not a Fire Energy card in the deck, discard pile or hand, but it does pay a Fire attack while attached.',
  run: t => {
    const CARDS: Cards = {
      Plain: mon(), Other: mon(), Attacker: mon('[R] Flare: 30 damage.'),
      Seeker: item('Search your deck for up to 2 [R] Energy cards and put them into your hand. Then, shuffle your deck.'),
      Digger: item('Search your discard pile for up to 2 [R] Energy cards and put them into your hand.'),
      HandBurn: item('Discard a [R] Energy card from your hand.'),
      'Fire Energy': energy,
      'Special Fire Energy': special('As long as this card is attached to a Pokemon, it provides [R] Energy.'),
    }
    // In the deck: not a Fire Energy card, but a basic Fire Energy is.
    {
      const g = duel(t, CARDS, ['Plain'], ['Other'], {}, ['Seeker'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, ['Fire Energy', 'Special Fire Energy'])
      g.put(g.a, 'Seeker', 1.32, -0.72, true)
      const q = g.q(g.a)
      assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front.name), ['Fire Energy'], 'the Special Energy is not offered as a Fire Energy card in the deck')
      pick(g, ['Fire Energy'])
      assert.ok(g.a.hand().some(c => c.front.name === 'Fire Energy'))
      assert.ok(!g.a.hand().some(c => c.front.name === 'Special Fire Energy'))
    }
    // In the discard pile: not a Fire Energy card.
    {
      const g = duel(t, CARDS, ['Plain'], ['Other'], {}, ['Digger'])
      stock(g, CARDS, 0, g.room.game.rules.discard!, ['Fire Energy', 'Special Fire Energy'])
      g.put(g.a, 'Digger', 1.32, -0.72, true)
      const q = g.q(g.a)
      assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front.name), ['Fire Energy'], 'the Special Energy is not offered as a Fire Energy card in the discard pile')
      pick(g, ['Fire Energy'])
      assert.ok(pile(g, g.room.game.rules.discard!).includes('Special Fire Energy'), 'the Special Energy stays in the discard pile')
    }
    // In the hand: not a Fire Energy card to discard.
    {
      const g = duel(t, CARDS, ['Plain'], ['Other'], {}, ['HandBurn', 'Fire Energy', 'Special Fire Energy'])
      g.put(g.a, 'HandBurn', 1.32, -0.72, true)
      const q = g.q(g.a)
      if (q?.cards) {
        assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Fire Energy'], 'only a real Fire Energy can be discarded from hand')
        pick(g, ['Fire Energy'])
      }
      assert.ok(g.a.hand().some(c => c.front.name === 'Special Fire Energy'), 'the Special Energy stays in hand')
      assert.ok(pile(g, g.room.game.rules.discard!).includes('Fire Energy'), 'the Fire Energy was discarded')
      assert.ok(!pile(g, g.room.game.rules.discard!).includes('Special Fire Energy'))
    }
    // Attached: it does provide Fire Energy and pays the attack.
    {
      const g = duel(t, CARDS, ['Attacker'], ['Other'], { a: ['Special Fire Energy'] }, [])
      attack(g, 'Flare')
      assert.equal(g.harm('Other', 1), 30, 'while attached it provides the Fire Energy for the attack')
    }
  },
}

// modern/669/a: https://compendium.pokegym.net/ruling/669/
// The normal amount of energy an Energy card provides equals the number of energy symbols in the
// corner of the card, regardless of how many different types of energy it provides.
const energySymbolCount: Variant = {
  name: 'rule',
  expected: 'An Energy card that provides every type but only 1 Energy at a time pays for one Energy, not [R][W]; a card with two symbols provides two Energy, and two such one-Energy cards together pay [R][W].',
  run: t => {
    const CARDS: Cards = {
      Mixer: mon('[R][W] Mix: 60 damage.'),
      Flame: mon('[R] Flame: 30 damage.'),
      Colorless2: mon('[C][C] Hit: 40 damage.'),
      Flex: special('While in play, this card provides every type of Energy but only 1 Energy at a time.'),
      Dual: special('This card provides [R][W] Energy.'),
      Double: special('This card provides [C][C] Energy.'),
      Plain: mon(),
    }
    // One Flex provides only 1 Energy even though it can be every type: [R][W] cannot be paid.
    {
      const g = duel(t, CARDS, ['Mixer'], ['Plain'], { a: ['Flex'] }, [])
      assert.equal(attempt(g, 'Mix'), false, 'one card providing every type still provides only 1 Energy')
      assert.match(g.said() ?? '', /no attack it can use now/)
      assert.equal(g.harm('Plain', 1), 0)
      assert.equal(attempt(g, 'Mix'), false)
    }
    // One Flex can pay a single [R].
    {
      const g = duel(t, CARDS, ['Flame'], ['Plain'], { a: ['Flex'] }, [])
      attack(g, 'Flame')
      assert.equal(g.harm('Plain', 1), 30, 'one unit of Energy pays [R]')
    }
    // Two Flex cards provide 2 Energy and pay [R][W].
    {
      const g = duel(t, CARDS, ['Mixer'], ['Plain'], { a: ['Flex', 'Flex'] }, [])
      attack(g, 'Mix')
      assert.equal(g.harm('Plain', 1), 60, 'two one-Energy cards provide 2 Energy')
    }
    // A card with two symbols provides 2 Energy, even with two different types.
    {
      const g = duel(t, CARDS, ['Mixer'], ['Plain'], { a: ['Dual'] }, [])
      attack(g, 'Mix')
      assert.equal(g.harm('Plain', 1), 60, '[R][W] symbols provide two Energy')
    }
    // And a card with two Colorless symbols provides 2 Colorless Energy.
    {
      const g = duel(t, CARDS, ['Colorless2'], ['Plain'], { a: ['Double'] }, [])
      attack(g, 'Hit')
      assert.equal(g.harm('Plain', 1), 40, '[C][C] symbols provide two Energy')
    }
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/664/a', variants: [noObligationToAttachOrAttack] },
  { key: 'modern/665/a', variants: [specialRemainsSpecial] },
  { key: 'modern/666/a', variants: [energyBurnCounts] },
  { key: 'modern/667/a', variants: [buzzapIsGrassCard, buzzapChosenType] },
  { key: 'modern/668/a', variants: [specialOnlyWhileAttached] },
  { key: 'modern/669/a', variants: [energySymbolCount] },
]
export default scenarios
