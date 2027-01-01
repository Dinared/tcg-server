import assert from 'node:assert/strict'
import { driven } from '../driven.ts'
import { match as duel } from '../duel.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about attacks in general, each with the minimal card wording the ruling is about.
// Cards are invented for the wording under test; where a ruling depends on a card name or trait that name is kept.

type G = ReturnType<typeof duel>
type Cards = Record<string, Record<string, string>>
const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const energy = { Stage: 'Energy' }

const stock = (g: G, cards: Cards, seat: number, zone: string, names: string[]) => {
  if (names.length) g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: cards[name] })), zone, 'x')
}
const pile = (g: G, zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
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
const noAttack = (g: G, seat = 0) => {
  const v = seat ? g.b : g.a, q = g.q(v)
  assert.ok(q, 'an attack choice is asked')
  const c = q.choices.find(c => c.port === 'no')
  assert.ok(c, `No attack is offered among ${q.choices.map(c => c.label).join(', ')}`)
  v.do({ do: 'answer', step: q!.step, port: c.port, value: c.value })
}
const attached = (g: G, host: string, seat = 0) => {
  const card = g.card(host, seat)
  return card ? g.data.table.filter(c => c.on === card.id).map(c => g.data.prints[c.print].name) : []
}

// ---- modern/2301/a ------------------------------------------------------------------------------------------------
// Modern ruling 2301: https://compendium.pokegym.net/ruling/2301/
// With the release of the Ascended Heroes rulebook: For effects of attacks, if a card uses the phrase "up to X" you can
// choose any number between 0 and the maximum. For other effects (such as the effects of Trainer cards and Abilities),
// you can choose any number between 1 and the maximum. However, there is one exception: for any effect that allows you
// to search your deck or discard pile for any card you want and doesn't specify what kind, you must choose at least 1.
// If a card uses the phrase "any amount" or "any number" you can choose 0.
const upToMinimums: Variant = {
  name: 'rule',
  expected: 'An attack that picks up to 2 cards allows 0, while Trainer and Ability searches that pick up to 2 allow only 1..2 and an unspecified deck or discard search for up to 2 cards also requires at least 1.',
  run: t => {
    const CARDS: Cards = {
      Attacker: mon('[C] Reap: Search your discard pile for up to 2 Pokemon and put them into your hand.'),
      Target: mon(), Plain: mon(), A: mon(), B: mon(), Small: mon(undefined, { HP: '80' }),
      'Fire Energy': energy,
      Crate: item('Put up to 2 Pokemon, each with 90 HP or less, from your discard pile into your hand.'),
      Salvage: mon('Ability: Salvage. Once during your turn, you may search your discard pile for up to 2 Pokemon and put them into your hand. | [C] Tap: 10 damage.'),
      DeckAny: item('Search your deck for up to 2 cards and put them into your hand. Then, shuffle your deck.'),
      DiscardAny: item('Search your discard pile for up to 2 cards and put them into your hand.'),
      AncientCard: { Stage: 'Trainer - Item (Ancient)', Text: 'Draw a card.' },
      AncientSearch: item('Search your deck for up to 2 Ancient cards, reveal them, and put them into your hand. Then, shuffle your deck.'),
    }
    // Attack effect: 0 is a legal number to choose.
    {
      const g = duel(t, CARDS, ['Attacker'], ['Target'], { a: ['Fire Energy'] }, [])
      stock(g, CARDS, 0, g.room.game.rules.discard!, ['A', 'B'])
      attack(g, 'Reap')
      const q = g.q(g.a)
      assert.ok(q?.cards, 'the attack asks which cards to take')
      assert.equal(q.least, 0, 'an attack using up to 2 allows 0 cards')
      assert.equal(q.most, 2, 'an attack using up to 2 allows at most 2 cards')
      g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [] })
      assert.equal(pile(g, g.room.game.rules.discard!).length, 2, 'taking none leaves both cards in the discard pile')
      assert.equal(g.a.hand().length, 0, 'nothing was taken into the hand')
    }
    // Trainer effect: at least one eligible card must be chosen.
    {
      const g = duel(t, CARDS, ['Plain'], ['Target'], {}, ['Crate'])
      stock(g, CARDS, 0, g.room.game.rules.discard!, ['Small', 'Small'])
      g.put(g.a, 'Crate', 1.32, -0.72, true)
      const q = g.q(g.a)
      assert.ok(q?.cards, 'Crate asks which Pokemon to take')
      assert.equal(q.least, 1, 'a Trainer using up to 2 requires at least 1 card')
      assert.equal(q.most, 2, 'a Trainer using up to 2 allows at most 2 cards')
      const one = q.cards!.find(c => c.ok)!
      g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [one.id] })
      assert.equal(g.a.hand().length, 1, 'the chosen card went into the hand')
    }
    // Ability effect: at least one eligible card must be chosen.
    {
      const g = duel(t, CARDS, ['Salvage'], ['Target'], {}, [])
      stock(g, CARDS, 0, g.room.game.rules.discard!, ['A', 'B'])
      g.a.do({ do: 'ability', id: g.card('Salvage')!.id })
      const confirm = g.q(g.a)
      if (confirm?.choices?.some(c => c.port === 'power')) {
        const c = confirm.choices.find(c => c.port === 'power')!
        g.a.do({ do: 'answer', step: confirm.step, port: c.port, value: c.value })
      }
      const q = g.q(g.a)
      assert.ok(q?.cards, 'Salvage asks which Pokemon to take')
      assert.equal(q.least, 1, 'an Ability using up to 2 requires at least 1 card')
      assert.equal(q.most, 2, 'an Ability using up to 2 allows at most 2 cards')
    }
    // Unspecified deck search for "any card" requires at least one card.
    {
      const g = duel(t, CARDS, ['Plain'], ['Target'], {}, ['DeckAny'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, ['A', 'B'])
      g.put(g.a, 'DeckAny', 1.32, -0.72, true)
      const q = g.q(g.a)
      assert.ok(q?.cards, 'DeckAny asks which cards to take')
      assert.equal(q.least, 1, 'an unspecified deck search requires at least 1 card')
      assert.equal(q.most, 2, 'DeckAny allows at most 2 cards')
    }
    // Unspecified discard-pile search for "any card" requires at least one card.
    {
      const g = duel(t, CARDS, ['Plain'], ['Target'], {}, ['DiscardAny'])
      stock(g, CARDS, 0, g.room.game.rules.discard!, ['A', 'B'])
      g.put(g.a, 'DiscardAny', 1.32, -0.72, true)
      const q = g.q(g.a)
      assert.ok(q?.cards, 'DiscardAny asks which cards to take')
      assert.equal(q.least, 1, 'an unspecified discard search requires at least 1 card')
      assert.equal(q.most, 2, 'DiscardAny allows at most 2 cards')
    }
    // A filtered deck search (e.g. Ancient cards) still allows fail-to-find (least 0).
    {
      const g = duel(t, CARDS, ['Plain'], ['Target'], {}, ['AncientSearch'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, ['AncientCard', 'A'])
      g.put(g.a, 'AncientSearch', 1.32, -0.72, true)
      const q = g.q(g.a)
      assert.ok(q?.cards, 'AncientSearch asks which Ancient cards to take')
      assert.equal(q.least, 0, 'a filtered deck search for Ancient cards still allows fail-to-find (0)')
      assert.equal(q.most, 1, 'only the Ancient card matches')
    }
  },
}

// modern/313/a: https://compendium.pokegym.net/ruling/313/
// Q: Can I attack with a Pokémon if I just played it?
// A: Yes, as long as it's your Active Pokémon and it has the required Energy for the attack.
const justPlayed: Variant = {
  name: 'rule',
  expected: 'A Basic Pokémon played from the hand this turn can be switched into the Active Spot, given the required Energy, and attack; without that Energy it cannot.',
  run: t => {
    const CARDS: Cards = {
      Plain: mon(), Next: mon(), Newcomer: mon('[C] Tap: 60 damage.'),
      Swap: item('Switch your Active Pokemon with 1 of your Benched Pokemon.'),
      'Fire Energy': energy,
    }
    const g = duel(t, CARDS, ['Plain'], ['Next'], { b: ['Fire Energy'] }, ['Newcomer', 'Swap', 'Fire Energy'])
    g.put(g.a, 'Newcomer', -1.32, 0.58, true)
    assert.equal(g.slot('Newcomer', 0), 'bench', 'Newcomer was just played from the hand to the Bench this turn')
    const fire = g.a.hand().find(c => c.front.name === 'Fire Energy')!
    g.a.do({ do: 'attach', ids: [fire.id], to: g.card('Newcomer', 0)!.id })
    assert.deepEqual(attached(g, 'Newcomer'), ['Fire Energy'], 'Newcomer has the required Energy')
    g.put(g.a, 'Swap', 1.32, -0.72, true)
    assert.equal(g.slot('Newcomer', 0), 'active', 'Newcomer is now the Active Pokémon')
    attack(g, 'Tap')
    assert.equal(g.harm('Next', 1), 60, 'Newcomer attacked on the turn it was played')

    // Control: the same played Pokémon without its Energy cannot use the attack.
    const h = duel(t, CARDS, ['Plain'], ['Next'], { b: ['Fire Energy'] }, ['Newcomer', 'Swap'])
    h.put(h.a, 'Newcomer', -1.32, 0.58, true)
    h.put(h.a, 'Swap', 1.32, -0.72, true)
    assert.equal(h.slot('Newcomer', 0), 'active')
    assert.equal(attempt(h, 'Tap'), false, 'the attack is refused without the required Energy')
    assert.equal(h.harm('Next', 1), 0, 'no damage was done')
    assert.match(h.said() ?? '', /no attack it can use now/)
  },
}

// modern/314/a is blocked, see the batch report: leaving a declared attack, an illegal declaration
// and the opponent's permission to back out of the attack step are tournament procedures the
// action protocol does not model.

// modern/315/a: https://compendium.pokegym.net/ruling/315/
// W/R does not apply to the Bench unless specifically mandated by the card.
const benchWeakness: Variant = {
  name: 'rule',
  expected: 'An attack that damages each opposing Pokémon applies Weakness to the Active but not the Benched Pokémon; a card that says to apply Weakness and Resistance for the Bench does apply it there.',
  run: t => {
    const CARDS: Cards = {
      Spread: mon("[C] Spread: This attack does 60 damage to each of your opponent's Pokemon."),
      ApplySpread: mon("[C] Spread: This attack does 60 damage to each of your opponent's Pokemon. Also apply Weakness and Resistance for Benched Pokemon."),
      WeakActive: mon(undefined, { Type: 'Colorless', Weakness: 'Fire x2' }),
      WeakBench: mon(undefined, { Type: 'Colorless', Weakness: 'Fire x2' }),
      'Fire Energy': energy,
    }
    const g = duel(t, CARDS, ['Spread'], ['WeakActive', 'WeakBench'], { a: ['Fire Energy'] }, [])
    attack(g, 'Spread')
    assert.equal(g.harm('WeakActive', 1), 120, 'Weakness applies to the Active Pokémon')
    assert.equal(g.harm('WeakBench', 1), 60, 'Weakness does not apply to the Benched Pokémon')

    const h = duel(t, CARDS, ['ApplySpread'], ['WeakActive', 'WeakBench'], { a: ['Fire Energy'] }, [])
    attack(h, 'Spread')
    assert.equal(h.harm('WeakActive', 1), 120, 'Weakness applies to the Active Pokémon')
    assert.equal(h.harm('WeakBench', 1), 120, 'the card specifically mandates Weakness for the Bench')
  },
}

// modern/316/a: https://compendium.pokegym.net/ruling/316/
// Damage effects applied by the attacker are handled before weakness and resistance.
// Damage effects applied by the Defending Pokémon are handled after weakness and resistance.
const damageOrder: Variant = {
  name: 'rule',
  expected: 'A +10 attacker effect is applied before Weakness, and a -20 defender effect is applied after Weakness: (50+10)x2-20 = 100.',
  run: t => {
    const CARDS: Cards = {
      Aura: mon("Ability: Rally. This Pokemon's attacks do 10 more damage to the Defending Pokemon (before applying Weakness and Resistance). | [C] Tap: 50 damage."),
      Guard: { Stage: 'Trainer - Pokemon Tool', Text: 'Any damage done to the Pokemon this card is attached to by attacks is reduced by 20 (after applying Weakness and Resistance).' },
      Weak: mon('[C] Tap: 10 damage.', { Type: 'Colorless', Weakness: 'Fire x2' }),
      Plain: mon(),
      'Fire Energy': energy,
    }
    const g = duel(t, CARDS, ['Aura'], ['Weak'], { a: ['Fire Energy'], b: ['Guard'] }, [])
    assert.deepEqual(attached(g, 'Weak', 1), ['Guard'], 'Guard is attached to the defender')
    attack(g, 'Tap')
    assert.equal(g.harm('Weak', 1), 100, '50 plus 10 before Weakness, doubled, then 20 less after Weakness')

    const h = duel(t, CARDS, ['Aura'], ['Weak'], { a: ['Fire Energy'] }, [])
    attack(h, 'Tap')
    assert.equal(h.harm('Weak', 1), 120, 'without the defender effect: (50+10)x2')

    const i = duel(t, CARDS, ['Aura'], ['Plain'], { a: ['Fire Energy'], b: ['Guard'] }, [])
    attack(i, 'Tap')
    assert.equal(i.harm('Plain', 1), 40, 'without Weakness: (50+10)-20')
  },
}

// modern/317/a: https://compendium.pokegym.net/ruling/317/
// A Pokémon attack or Power that can only be used once per turn is reset if that Pokémon evolves
// or leaves play and can be used again if it comes into play again that same turn. A "can't use
// this attack next turn" status ends by benching, leaving play, evolving or devolving. Benching
// does not get around a Pokémon Power's once-per-turn limit.
const resetOncePerTurn: Variant = {
  name: 'rule',
  expected: 'A once-per-turn Ability is usable again after the Pokémon leaves play and is replayed or evolves in the same turn, but not merely after it moves to the Bench; a "can\'t use this attack during your next turn" effect ends when the Pokémon is benched.',
  run: t => {
    const CARDS: Cards = {
      Plain: mon(), Next: mon(), Pad: mon(),
      Gift: mon('Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.'),
      GiftEvo: mon('Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Gift' }),
      Rest: mon("[C] Hex: 20 damage. During your next turn, this Pokemon can't use Hex. | [C] Tap: 50 damage."),
      Push: mon('[C] Push: Your opponent switches the Defending Pokemon with 1 of their Benched Pokemon.'),
      Swap: item('Switch your Active Pokemon with 1 of your Benched Pokemon.'),
      PickUp: item('Choose 1 of your Pokemon in play. Return that Pokemon and all cards attached to it to your hand.'),
      'Fire Energy': energy,
    }
    // Leaving play and returning in the same turn resets the once-per-turn Ability.
    {
      const g = duel(t, CARDS, ['Plain', 'Gift'], ['Plain'], {}, ['PickUp'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, Array(10).fill('Pad'))
      const before = g.a.hand().length
      g.a.do({ do: 'ability', id: g.card('Gift', 0)!.id })
      consent(g)
      assert.equal(g.a.hand().length, before + 1, 'Gift drew a card once')
      g.put(g.a, 'PickUp', 1.32, -0.72, true)
      pick(g, ['Gift'])
      assert.ok(!g.card('Gift', 0), 'Gift left play')
      assert.ok(g.a.hand().some(c => c.front.name === 'Gift'), 'Gift is back in hand')
      g.put(g.a, 'Gift', -1.32, 0.58, true)
      assert.equal(g.slot('Gift', 0), 'bench', 'Gift is in play again this turn')
      const beforeReplay = g.a.hand().length
      g.a.do({ do: 'ability', id: g.card('Gift', 0)!.id })
      consent(g)
      assert.equal(g.a.hand().length, beforeReplay + 1, 'Gift could be used again after leaving play')
    }
    // Benching alone does not reset a Pokémon Power's once-per-turn limit.
    {
      const g = duel(t, CARDS, ['Gift', 'Next'], ['Plain'], {}, ['Swap'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, Array(10).fill('Pad'))
      g.a.do({ do: 'ability', id: g.card('Gift', 0)!.id })
      consent(g)
      g.put(g.a, 'Swap', 1.32, -0.72, true)
      assert.equal(g.slot('Gift', 0), 'bench', 'Gift moved to the Bench')
      const hand = g.a.hand().length
      g.a.do({ do: 'ability', id: g.card('Gift', 0)!.id })
      assert.equal(g.q(g.a) ?? null, null, 'the Ability is refused on the Bench')
      assert.match(g.said() ?? '', /has been used this turn/)
      assert.equal(g.a.hand().length, hand, 'no card was drawn')
    }
    // Evolving resets the once-per-turn Ability.
    {
      const g = duel(t, CARDS, ['Gift'], ['Plain'], {}, ['GiftEvo'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, Array(10).fill('Pad'))
      const before = g.a.hand().length
      g.a.do({ do: 'ability', id: g.card('Gift', 0)!.id })
      consent(g)
      assert.equal(g.a.hand().length, before + 1)
      const evo = g.a.hand().find(c => c.front.name === 'GiftEvo')!
      g.a.do({ do: 'evolve', id: evo.id, on: g.card('Gift', 0)!.id })
      assert.equal(g.slot('GiftEvo', 0), 'active')
      const beforeAgain = g.a.hand().length
      g.a.do({ do: 'ability', id: g.card('GiftEvo', 0)!.id })
      consent(g)
      assert.equal(g.a.hand().length, beforeAgain + 1, 'the evolved Pokémon could use its Ability again this turn')
    }
    // "Can't use this attack during your next turn" ends when the Pokémon is benched.
    {
      const g = duel(t, CARDS, ['Rest', 'Next'], ['Push'], { a: ['Fire Energy'], b: ['Fire Energy'] }, ['Swap'])
      attack(g, 'Hex')
      assert.equal(g.harm('Push', 1), 20)
      assert.equal(g.data.turn.seat, 1, 'Bob\'s turn follows')
      attack(g, 'Push', 1)
      assert.equal(g.slot('Rest', 0), 'bench', 'Bob\'s Push benched the Pokémon affected by the attack')
      assert.equal(g.slot('Next', 0), 'active')
      assert.equal(g.data.turn.seat, 0)
      g.put(g.a, 'Swap', 1.32, -0.72, true)
      assert.equal(g.slot('Rest', 0), 'active', 'Rest is back in the Active Spot')
      attack(g, 'Hex')
      assert.equal(g.harm('Push', 1), 40, 'Hex was usable again after leaving the Active Spot')
    }
  },
}

// modern/317/a, devolve: devolving also resets a once-per-turn Ability. The Stage 1 is the Pokemon that
// uses Gift; the Basic under it is what Dev (Devolution) leaves in play. Nothing else is evolved or moved
// between the use and the devolve, so only the devolve can reset the limit.
const devolveResets: Variant = {
  name: 'devolve',
  expected: 'A once-per-turn Ability used on a Stage 1 is refused again that turn without a devolve; after Devolution Spray devolves it back to the Basic, the Basic\'s once-per-turn Ability can be used again that turn.',
  run: t => {
    const CARDS: Cards = {
      Plain: mon(), Pad: mon(),
      Gift: mon('Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.'),
      GiftEvo: mon('Ability: Gift. Once during your turn, you may draw a card. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Gift' }),
      Dev: item("Devolve 1 of your evolved Pokemon and put the highest stage Evolution card on it into your hand. (That Pokemon can't evolve this turn.)"),
    }
    // Basic Gift in play, Stage 1 GiftEvo evolves it this turn, and Gift's Ability is used on the Stage 1.
    const setup = () => {
      const g = duel(t, CARDS, ['Gift'], ['Plain'], {}, ['GiftEvo', 'Dev'])
      stock(g, CARDS, 0, g.room.game.rules.deck!, Array(10).fill('Pad'))
      g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'GiftEvo')!.id, on: g.card('Gift', 0)!.id })
      assert.equal(g.slot('GiftEvo', 0), 'active', 'the Stage 1 is in play')
      const before = g.a.hand().length
      g.a.do({ do: 'ability', id: g.card('GiftEvo', 0)!.id })
      consent(g)
      assert.equal(g.a.hand().length, before + 1, 'Gift drew a card on the Stage 1')
      return g
    }
    // Control: without a devolve, the second use on the same Pokemon is refused.
    {
      const g = setup()
      const hand = g.a.hand().length
      g.a.got = []
      g.a.do({ do: 'ability', id: g.card('GiftEvo', 0)!.id })
      assert.equal(g.q(g.a) ?? null, null, 'the second use is refused without a question')
      assert.match(g.said() ?? '', /has been used this turn/, 'the second use is refused for the once-per-turn limit')
      assert.equal(g.a.hand().length, hand, 'no card was drawn')
    }
    // Devolve the Stage 1 back to the Basic in the same turn: the Basic's Ability can be used again.
    {
      const g = setup()
      g.put(g.a, 'Dev', 1.32, -0.72, true)
      const q = g.q(g.a)
      if (q?.cards) pick(g, ['GiftEvo'])
      assert.equal(g.q(g.a) ?? null, null, 'the devolve finished')
      assert.ok(g.a.hand().some(c => c.front.name === 'GiftEvo'), 'the Stage 1 is back in hand')
      assert.equal(g.card('GiftEvo', 0), undefined, 'the Stage 1 has left play')
      assert.equal(g.slot('Gift', 0), 'active', 'the Basic is in play again')
      const basic = g.data.table.find(c => g.data.prints[c.print].name === 'Gift' && c.holder === 0 && !(c as any).under)!
      const hand = g.a.hand().length
      g.a.do({ do: 'ability', id: basic.id })
      consent(g)
      assert.equal(g.a.hand().length, hand + 1, 'the devolved Basic\'s Ability was usable again this turn')
    }
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/318/a: Metronome may copy a GX attack while the GX attack is unused, which spends it; afterwards a GX attack
// cannot be chosen with Metronome.
// Q: Can I have Clefairy's "Metronome" copy a GX attack, and if so does it use up my "one GX attack per game"?
// A: Yes to both; once the GX attack has been used it cannot be chosen with Metronome.
// --------------------------------------------------------------------------------------------------------------------
const METRONOME_GX: Cards = {
  Clefairy: mon("[C] Metronome: Flip a coin. If heads, choose an attack on 1 of your opponent's Pokemon. Clefairy copies that attack except for its Energy cost. (You must still do anything else required in order to use that attack.) Clefairy performs that attack.", { HP: '200', Type: 'Colorless' }),
  Foe: mon("[C] Tap: 10 damage. | [C] Grand GX: 120 damage. (You can't use more than 1 GX attack in a game.)", { HP: '300', Type: 'Colorless' }),
  'Fire Energy': energy,
}
const metronomeGx: Variant = {
  name: 'rule',
  expected: 'Metronome copies Grand GX while the GX attack is unused and spends it; on the next turn Metronome no longer offers Grand GX and copies only the other attack.',
  run: t => {
    const g = duel(t, METRONOME_GX, ['Clefairy'], ['Foe'], { a: ['Fire Energy'] }, [])
    const coin = g.room.game.coin
    g.room.game.coin = () => true
    t.after(() => { g.room.game.coin = coin })

    attack(g, 'Metronome')
    let q = g.q(g.a)
    assert.ok(q?.choices?.some(c => c.port === 'move' && c.label.includes('Grand GX')), 'Grand GX is offered to Metronome before it is used')
    const gx = q!.choices.find(c => c.port === 'move' && c.label.includes('Grand GX'))!
    g.a.do({ do: 'answer', step: q!.step, port: gx.port, value: gx.value })
    assert.equal(g.harm('Foe', 1), 120, 'Metronome copied and performed Grand GX')
    assert.ok((g.data.done ?? []).includes('0 gx'), 'copying a GX attack spends the GX attack')

    assert.equal(g.data.turn.seat, 1, 'Bob\'s turn follows')
    g.b.do({ do: 'turnto', by: 1 })
    assert.equal(g.data.turn.seat, 0, 'it is Ann\'s turn again')
    attack(g, 'Metronome')
    q = g.q(g.a)
    assert.equal(q ?? null, null, 'no attack choice is asked: only the non-GX attack remains')
    assert.equal(g.harm('Foe', 1), 130, 'Metronome copied Tap for 10 more damage instead of offering Grand GX')
  },
}

// modern/319/a: https://compendium.pokegym.net/ruling/319/
// Q: Do you have to attack if you have enough Energy cards attached to your Pokémon?
// A: No, you always have the choice whether to attack on your turn or not.
const mayDeclineAttack: Variant = {
  name: 'rule',
  expected: 'A player with enough Energy may decline to attack and end the turn without any damage being done.',
  run: t => {
    const CARDS: Cards = { Plain: mon('[C] Tap: 50 damage.'), Next: mon(), 'Fire Energy': energy }
    const g = duel(t, CARDS, ['Plain'], ['Next'], { a: ['Fire Energy'] }, [])
    assert.deepEqual(attached(g, 'Plain'), ['Fire Energy'], 'Ann has enough Energy to attack')
    g.a.do({ do: 'attack' })
    const q = g.q(g.a)
    assert.ok(q?.choices.some(c => c.port === 'attack' && c.label.startsWith('Tap')), 'the legal attack is offered')
    noAttack(g)
    assert.equal(g.harm('Next', 1), 0, 'no attack was made')
    assert.equal(g.data.turn.seat, 0, 'declining the attack does not change whose turn it is')
    g.a.do({ do: 'turnto', by: 1 })
    assert.equal(g.data.turn.seat, 1, 'Ann ended her turn without attacking')
    assert.equal(g.harm('Next', 1), 0, 'Bob took no damage')
  },
}

// modern/320/a: https://compendium.pokegym.net/ruling/320/
// Placing damage counters is an effect: Weakness and Resistance do not apply, damage reduction
// does not block it, and damage triggers such as Base Set Machamp's Strike Back do not trigger.
const countersAreNotDamage: Variant = {
  name: 'rule',
  expected: 'Putting a damage counter is not modified by Weakness or by damage reduction and does not trigger a damage reaction, while a 10-damage attack is doubled by Weakness, reduced, and triggers the reaction.',
  run: t => {
    const CARDS: Cards = {
      Counter: mon('[C] Counter: Put 1 damage counter on the Defending Pokemon.'),
      Hit: mon('[C] Hit: 10 damage.'),
      Weak: mon('[C] Tap: 10 damage.', { Type: 'Colorless', Weakness: 'Fire x2' }),
      Oldguard: mon("Poke-Power: Backfire. Whenever your opponent's attack damages Oldguard (even if Oldguard is Knocked Out), this power does 10 damage to the attacking Pokemon. (Don't apply Weakness and Resistance.) | [C] Tap: 50 damage.", { Type: 'Water' }),
      Guard: { Stage: 'Trainer - Pokemon Tool', Text: 'Any damage done to the Pokemon this card is attached to by attacks is reduced by 20 (after applying Weakness and Resistance).' },
      'Fire Energy': energy,
    }
    // Weakness does not apply to counters, but does to damage.
    {
      const g = duel(t, CARDS, ['Counter'], ['Weak'], { a: ['Fire Energy'] }, [])
      attack(g, 'Counter')
      assert.equal(g.harm('Weak', 1), 10, 'one damage counter, not doubled by Weakness')
    }
    {
      const h = duel(t, CARDS, ['Hit'], ['Weak'], { a: ['Fire Energy'] }, [])
      attack(h, 'Hit')
      assert.equal(h.harm('Weak', 1), 20, '10 damage is doubled by Weakness')
    }
    // Damage reduction does not block counters, but does reduce damage.
    {
      const g = duel(t, CARDS, ['Counter'], ['Weak'], { a: ['Fire Energy'], b: ['Guard'] }, [])
      attack(g, 'Counter')
      assert.equal(g.harm('Weak', 1), 10, 'placing a counter is not blocked by damage reduction')
    }
    {
      const h = duel(t, CARDS, ['Hit'], ['Weak'], { a: ['Fire Energy'], b: ['Guard'] }, [])
      attack(h, 'Hit')
      assert.equal(h.harm('Weak', 1), 0, '20 reduced by 20 is 0')
    }
    // A damage reaction triggers for damage, not for placing a counter.
    {
      const g = duel(t, CARDS, ['Counter'], ['Oldguard'], { a: ['Fire Energy'] }, [])
      attack(g, 'Counter')
      assert.equal(g.harm('Oldguard', 1), 10, 'the counter was placed')
      assert.equal(g.harm('Counter', 0), 0, 'the reaction did not trigger for a counter')
    }
    {
      const h = duel(t, CARDS, ['Hit'], ['Oldguard'], { a: ['Fire Energy'] }, [])
      attack(h, 'Hit')
      assert.equal(h.harm('Oldguard', 1), 10)
      assert.equal(h.harm('Hit', 0), 10, 'the reaction triggered for damage')
    }
  },
}

// modern/322/a: https://compendium.pokegym.net/ruling/322/
// When a Pokémon attacks, the attack is of that Pokémon's type, not the type of the Energy cost.
const attackIsPokemonType: Variant = {
  name: 'rule',
  expected: 'A Water Pokémon\'s attack that costs [P][C] is a Water attack: a Water-Weak defender takes double damage, and a Psychic-Weak defender takes normal damage.',
  run: t => {
    const CARDS: Cards = {
      Golduck: mon('[P][C] Psybeam: 60 damage.', { Type: 'Water' }),
      WeakWater: mon(undefined, { Type: 'Colorless', Weakness: 'Water x2' }),
      WeakPsychic: mon(undefined, { Type: 'Colorless', Weakness: 'Psychic x2' }),
      'Psychic Energy': energy,
      'Fire Energy': energy,
    }
    const g = duel(t, CARDS, ['Golduck'], ['WeakWater'], { a: ['Psychic Energy', 'Fire Energy'] }, [])
    attack(g, 'Psybeam')
    assert.equal(g.harm('WeakWater', 1), 120, 'the Water Pokémon\'s attack is Water, so Weakness to Water doubles it')

    const h = duel(t, CARDS, ['Golduck'], ['WeakPsychic'], { a: ['Psychic Energy', 'Fire Energy'] }, [])
    attack(h, 'Psybeam')
    assert.equal(h.harm('WeakPsychic', 1), 60, 'the Psychic Energy in the cost does not make the attack Psychic')
  },
}

// modern/323/a: https://compendium.pokegym.net/ruling/323/
// "Defending Pokémon" is your opponent's Active Pokémon when you are attacking.
const defendingIsActive: Variant = {
  name: 'rule',
  expected: 'An attack that targets the Defending Pokémon hits and Paralyzes the opponent\'s current Active Pokémon, not the Pokémon that was Active earlier and is now on the Bench.',
  run: t => {
    const CARDS: Cards = {
      Lick: mon('[C] Lick: 30 damage. Flip a coin. If heads, the Defending Pokemon is now Paralyzed.', { HP: '100' }),
      Alert: mon('[C] Alarm: Draw a card. Then, switch Alert with 1 of your Benched Pokemon.'),
      Next: mon(),
      Plain: mon(),
      'Fire Energy': energy,
    }
    const g = duel(t, CARDS, ['Lick'], ['Alert', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [])
    const coin = g.room.game.coin
    g.room.game.coin = () => true
    t.after(() => { g.room.game.coin = coin })
    g.a.do({ do: 'turnto', by: 1 })
    assert.equal(g.data.turn.seat, 1, 'it is Bob\'s turn')
    attack(g, 'Alarm', 1)
    assert.equal(g.slot('Next', 1), 'active', 'Next is now Bob\'s Active Pokémon')
    assert.equal(g.slot('Alert', 1), 'bench', 'Alert moved to the Bench')
    assert.equal(g.data.turn.seat, 0)
    attack(g, 'Lick')
    assert.equal(g.harm('Next', 1), 30, 'the current Active Pokémon was damaged')
    assert.equal(g.harm('Alert', 1), 0, 'the Pokémon now on the Bench was not damaged')
    assert.equal(g.card('Next', 1)?.turn, 1, 'the current Active Pokémon is Paralyzed')
    assert.equal(g.card('Alert', 1)?.turn ?? 0, 0, 'the Pokémon now on the Bench is not Paralyzed')
  },
}

// modern/324/a: https://compendium.pokegym.net/ruling/324/
// Q: When a card's attack "does damage to itself", is this damage considered to be an ATTACK against
//    the Defending Pokemon? ... You Thunderpunched with Electabuzz and flipped tails. Would Electabuzz
//    receive 10 or 20 damage? Furthermore, would Defender prevent this damage?
// A: 1) 20, it is considered an attack. 2) assuming it was an attack that did damage to itself,
//    Defender would help with that damage. (WotC Chat, 2000-08-03)
// The modern rules card context is different: self-damage is not changed by Weakness or Resistance.
const wotcSelfDamage: Variant = {
  name: 'rule',
  expected: 'In the WotC era, 10 self-damage from a Lightning attack used by a Lightning-weak Pokemon is doubled to 20 by Weakness, and a Defender-style Tool reduces the 20 back to 0; under the default modern era the same attack does 10 to itself.',
  run: t => {
    const CARDS: Cards = {
      Electabuzz: mon('[L] Thunderpunch: 40 damage. Flip a coin. If tails, this Pokemon does 10 damage to itself.', { HP: '80', Type: 'Lightning', Weakness: 'Lightning x2' }),
      Harder: mon('[L] Thunderpunch: 40 damage. Flip a coin. If tails, this Pokemon does 20 damage to itself.', { HP: '80', Type: 'Lightning', Weakness: 'Lightning x2' }),
      Target: mon(undefined, { HP: '200' }),
      Guard: { Stage: 'Trainer - Pokemon Tool', Text: 'Any damage done to the Pokemon this card is attached to by attacks is reduced by 20 (after applying Weakness and Resistance).' },
      'Lightning Energy': energy,
    }
    const tails = (g: ReturnType<typeof duel>) => { const coin = g.room.game.coin; g.room.game.coin = () => false; t.after(() => { g.room.game.coin = coin }) }

    const weak = duel(t, CARDS, ['Electabuzz'], ['Target'], { a: ['Lightning Energy'] }, [], { era: 'wotc' })
    tails(weak)
    attack(weak, 'Thunderpunch')
    assert.equal(weak.harm('Electabuzz', 0), 20, 'Weakness doubles the 10 damage the attack does to itself when it is an attack under the WotC era')

    const guard = duel(t, CARDS, ['Electabuzz'], ['Target'], { a: ['Lightning Energy', 'Guard'] }, [], { era: 'wotc' })
    tails(guard)
    attack(guard, 'Thunderpunch')
    assert.equal(guard.harm('Electabuzz', 0), 0, 'Defender-style reduction applies to the self-damage as attack damage')

    const order = duel(t, CARDS, ['Harder'], ['Target'], { a: ['Lightning Energy', 'Guard'] }, [], { era: 'wotc' })
    tails(order)
    attack(order, 'Thunderpunch')
    assert.equal(order.harm('Harder', 0), 20, 'Weakness doubles 20 self-damage to 40 before Defender reduces it by 20 to 20')

    const modern = duel(t, CARDS, ['Electabuzz'], ['Target'], { a: ['Lightning Energy'] }, [])
    tails(modern)
    attack(modern, 'Thunderpunch')
    assert.equal(modern.harm('Electabuzz', 0), 10, 'the default modern era keeps self-damage unaffected by Weakness')
  },
}

// modern/811/a: https://compendium.pokegym.net/ruling/811/
// Q: Do you apply Pokemon Powers before status effects?
// A: Existing status effects are applied first, then Pokemon powers, then damage is assigned, then
//    lastly new status effects from the attack are applied (basically). (WotC Chat, 2000-09-07)
const wotcDamageOrder: Variant = {
  name: 'rule',
  expected: 'In the WotC era, an existing halving status effect applies before a Poke-Body that reduces damage by 20 (60 becomes 10), and the attack Confuses the defender only after the damage; a defender already affected by a Special Condition has its Poke-Body stopped (30 damage), while the default modern order gives 20.',
  run: t => {
    const CARDS: Cards = {
      Striker: mon('[C] Strike: 60 damage. The Defending Pokemon is now Confused.', { HP: '200', Type: 'Fire' }),
      Dim: mon("Poke-Body: Dense. Any damage done to this Pokemon by attacks is reduced by 20 (after applying Weakness and Resistance). This power stops working while this Pokemon is affected by a Special Condition. | [C] Guard: 10 damage. Whenever an attack does damage to this Pokemon (after applying Weakness and Resistance) during your opponent's next turn, that attack only does half the damage to this Pokemon (rounded down to the nearest 10).", { HP: '200', Type: 'Colorless', 'Retreat Cost': '0' }),
      'Fire Energy': energy,
      'Water Energy': energy,
      Plain: mon(),
    }
    const go = (era: 'modern' | 'wotc' | undefined, affected: boolean) => {
      const g = driven(CARDS)(t, ['Striker'], ['Dim'], { a: ['Fire Energy'], b: ['Water Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), ...(era ? { era } : {}) })
      g.pass(0)
      assert.equal(g.data.turn.seat, 1, 'Bob takes a turn to leave the halving status effect on Dim')
      g.attack('Guard', 1)
      assert.equal(g.data.turn.seat, 0, "Ann's next turn begins")
      if (affected) g.card('Dim', 1)!.turn = 2
      g.attack('Strike')
      return g
    }

    const wotc = go('wotc', false)
    assert.equal(wotc.harm('Dim', 1), 10, 'existing status effect halves 60 to 30 before the Poke-Body reduces it by 20')
    assert.equal(wotc.card('Dim', 1)?.turn, 2, "the attack's new Confused Special Condition is applied after damage")

    const already = go('wotc', true)
    assert.equal(already.harm('Dim', 1), 30, 'a Special Condition already affecting Dim stops its Poke-Body, leaving only the halving status effect')

    const modern = go(undefined, false)
    assert.equal(modern.harm('Dim', 1), 20, 'the default modern order applies the Poke-Body reduction before halving')
    assert.equal(modern.card('Dim', 1)?.turn, 2, 'the attack still applies its new Special Condition after damage')

    // Weakness applies before Pokemon Powers such as Invisible Wall (20 x2 = 40 >= 30 -> prevented).
    const WALL: Cards = {
      Psy: mon('[P] Psyshock: 20 damage.', { HP: '100', Type: 'Psychic' }),
      'Mr. Mime': mon('Pokemon Power: Invisible Wall. Whenever an attack (including your own) does 30 or more damage to Mr. Mime (after applying Weakness and Resistance), prevent that damage. (Any other effects of attacks still happen.) | [C] Tap: 10 damage.', { HP: '100', Type: 'Psychic', Weakness: 'Psychic x2' }),
      'Psychic Energy': energy,
    }
    const wall = duel(t, WALL, ['Psy'], ['Mr. Mime'], { a: ['Psychic Energy'] }, [], { era: 'wotc' })
    attack(wall, 'Psyshock')
    assert.equal(wall.harm('Mr. Mime', 1), 0, 'Weakness doubles 20 to 40 before Invisible Wall prevents 30 or more damage')
  },
}

// modern/325/a: https://compendium.pokegym.net/ruling/325/
// Q: When I attack, do I discard the Energy card(s) I used to power the attack?
// A: No. Unless that attack specifically says to discard an Energy, it stays attached.
const energyStays: Variant = {
  name: 'rule',
  expected: 'After an attack powered by Fire Energy, the Fire Energy stays attached to the Pokémon and no Energy is discarded.',
  run: t => {
    const CARDS: Cards = { Flare: mon('[R] Flare: 30 damage.'), Next: mon(), 'Fire Energy': energy }
    const g = duel(t, CARDS, ['Flare'], ['Next'], { a: ['Fire Energy', 'Fire Energy'] }, [])
    assert.deepEqual(attached(g, 'Flare'), ['Fire Energy', 'Fire Energy'])
    attack(g, 'Flare')
    assert.equal(g.harm('Next', 1), 30)
    assert.deepEqual(attached(g, 'Flare'), ['Fire Energy', 'Fire Energy'], 'both Fire Energy cards are still attached')
    assert.deepEqual(pile(g, g.room.game.rules.discard!), [], 'nothing went to the discard pile')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/327/a: A copied attack's optional fixed-count discard must be performed in full to get its bonus.
// Q: If an attack has an optional effect triggered by a discard, must a Pokémon copying that attack be able to do
//    the whole discard to get the additional effect?
// A: Yes. If the copier cannot perform the optional discard it still gets the base effect, and discards nothing.
// --------------------------------------------------------------------------------------------------------------------
const OPTIONAL_DISCARD: Cards = {
  Echoer: mon("[C] Echo: Flip a coin. If heads, choose 1 of the Defending Pokemon's attacks. Echo copies that attack except for its Energy cost. (You must still do anything else required in order to use that attack.) Echoer performs that attack.", { HP: '200', Type: 'Colorless' }),
  Target: mon('[C] Big Beat: 30+ damage. You may discard 2 Energy from this Pokemon. If you do, this attack does 30 more damage.', { HP: '300', Type: 'Colorless' }),
  'Fire Energy': energy,
  DCE: { Stage: 'Energy - Special', Text: 'This card provides [C][C] Energy.' },
}
const copiedOptionalDiscard: Variant = {
  name: 'rule',
  expected: 'With only 1 Energy attached, a copier cannot perform the optional discard of 2 Energy: it discards nothing and does only the 30 base damage; with 2 Energy (or 1 Double Colorless Energy providing 2 units) it discards and does 60.',
  run: t => {
    const go = (energies: string[]) => {
      const g = duel(t, OPTIONAL_DISCARD, ['Echoer'], ['Target'], { a: energies }, [])
      const coin = g.room.game.coin
      g.room.game.coin = () => true
      t.after(() => { g.room.game.coin = coin })
      attack(g, 'Echo')
      const q = g.q(g.a)
      assert.ok(q?.choices?.some(c => c.port === 'yes'), 'the optional discard asks whether to do it')
      const yes = q!.choices.find(c => c.port === 'yes')!
      g.a.do({ do: 'answer', step: q!.step, port: yes.port, value: yes.value })
      return g
    }

    const short = go(['Fire Energy'])
    assert.equal(short.harm('Target', 1), 30, 'with only 1 Energy the optional discard is declined and the attack does its base 30')
    assert.deepEqual(attached(short, 'Echoer'), ['Fire Energy'], 'the lone Energy stays attached')
    assert.deepEqual(pile(short, short.room.game.rules.discard!), [], 'nothing was discarded')

    const enough = go(['Fire Energy', 'Fire Energy'])
    assert.equal(enough.harm('Target', 1), 60, 'with 2 Energy the optional discard is paid and the attack does 30 more')
    assert.deepEqual(attached(enough, 'Echoer'), [], 'both Energy cards were discarded')
    assert.deepEqual(pile(enough, enough.room.game.rules.discard!).toSorted(), ['Fire Energy', 'Fire Energy'], 'both went to the discard pile')

    const dce = go(['DCE'])
    assert.equal(dce.harm('Target', 1), 60, 'one Double Colorless Energy provides 2 Energy units and pays the optional discard')
    assert.deepEqual(attached(dce, 'Echoer'), [], 'the Double Colorless Energy was discarded')
    assert.deepEqual(pile(dce, dce.room.game.rules.discard!), ['DCE'], 'the Double Colorless Energy went to the discard pile')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/2301/a', variants: [upToMinimums] },
  { key: 'modern/313/a', variants: [justPlayed] },
  { key: 'modern/315/a', variants: [benchWeakness] },
  { key: 'modern/316/a', variants: [damageOrder] },
  { key: 'modern/317/a', variants: [resetOncePerTurn, devolveResets] },
  { key: 'modern/318/a', variants: [metronomeGx] },
  { key: 'modern/319/a', variants: [mayDeclineAttack] },
  { key: 'modern/320/a', variants: [countersAreNotDamage] },
  { key: 'modern/322/a', variants: [attackIsPokemonType] },
  { key: 'modern/323/a', variants: [defendingIsActive] },
  { key: 'modern/324/a', variants: [wotcSelfDamage] },
  { key: 'modern/325/a', variants: [energyStays] },
  { key: 'modern/811/a', variants: [wotcDamageOrder] },
  { key: 'modern/327/a', variants: [copiedOptionalDiscard] },
]
export default scenarios
