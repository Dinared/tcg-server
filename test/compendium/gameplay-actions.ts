import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { HAND } from '../../shared/zones.ts'
import { driven, mon } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about game actions, Knock Outs and Prizes, win states, and LEGEND/Ability/Attack
// interactions. Each card below is a minimal card with the wording the ruling is about.

const energy = { Stage: 'Energy' }
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Zed: mon(),
  Prize: mon(undefined, { HP: '30' }),
  BasicA: mon(undefined, { HP: '60' }),
  BasicB: mon(undefined, { HP: '60' }),
  BasicC: mon(undefined, { HP: '60' }),
  BasicD: mon(undefined, { HP: '60' }),
  BasicE: mon(undefined, { HP: '60' }),
  BasicF: mon(undefined, { HP: '60' }),
  BasicG: mon(undefined, { HP: '60' }),
  'Fire Energy': energy,
  'Lightning Energy': energy,
  'Water Energy': energy,

  // 806: no limit to hand size, however many cards are drawn.
  'Draw 20': item('Draw 20 cards.'),

  // 883: the three ways to win.
  Smack: mon('[C] Smack: 60 damage.', { HP: '100' }),
  Frail: mon('[C] Tap: 10 damage.', { HP: '60', Type: 'Water' }),

  // 885: drawing the last card, then Knocking Out every opponent Pokemon.
  Raichu: mon("[L][L] Gigashock: 30 damage. This attack also does 10 damage to each of your opponent's Benched Pokemon.", { HP: '90', Type: 'Lightning' }),
  Tiny: mon(undefined, { HP: '20' }),

  // 886: Moltres' Wildfire discards the top cards of the opponent's deck.
  Wildfire: mon("[R] Wildfire: Discard the top 3 cards of your opponent's deck.", { HP: '100' }),

  // 889: Professor Juniper draws as many cards as there are left, losing only next turn.
  'Professor Juniper': supporter('Discard your hand and draw 7 cards.'),

  // 442: Boltund's Fighting Fangs (SWSH1_75, Sword & Shield 075).
  // [C][C] Big Bite: 50 damage. During your opponent's next turn, the Defending Pokemon can't retreat.
  // [L][C][C] Fighting Fangs: 90+ damage. If your opponent's Active Pokemon is a Pokemon V or
  // Pokemon-GX, this attack does 90 more damage.
  Boltund: mon("[C][C] Big Bite: 50 damage. During your opponent's next turn, the Defending Pokemon can't retreat. | [L][C][C] Fighting Fangs: 90+ damage. If your opponent's Active Pokemon is a Pokemon V or Pokemon-GX, this attack does 90 more damage.", { Stage: 'Stage 1 - Yamper', HP: '130', Type: 'Lightning', 'Weakness': 'Fighting x2', 'Retreat Cost': '1' }),
  'Charizard VMAX': mon(undefined, { Stage: 'VMAX (Gigantamax) - Charizard V', HP: '330', Type: 'Fire' }),
  'Victini V': mon(undefined, { Stage: 'Basic (V)', HP: '200', Type: 'Psychic' }),
  Dummy: mon(undefined, { HP: '330', Type: 'Colorless' }),

  // 467: Mantine's Group Swim (HGSS1_45, HeartGold & SoulSilver 045).
  // [W] Group Swim: Search your deck for a [W] Pokemon, show it to your opponent, and put it into
  // your hand. Shuffle your deck afterward.
  Mantine: mon("[W] Group Swim: Search your deck for a [W] Pokemon, show it to your opponent, and put it into your hand. Shuffle your deck afterward. | [W][W] Aqua Slash: 40 damage. Mantine can't attack during your next turn.", { Stage: 'Basic', HP: '80', Type: 'Water' }),
  'Lugia LEGEND (HS-1)': mon('Put this card from your hand onto your Bench only with the other half of Lugia LEGEND. | [R][W][L] Elemental Blast: 200 damage. Discard a [R] Energy, [W] Energy, and [L] Energy attached to Lugia LEGEND.', { Stage: 'Legend', HP: '130', Type: 'Water' }),
  'Lugia LEGEND (HS-2)': mon('Put this card from your hand onto your Bench only with the other half of Lugia LEGEND. | [R][W][L] Elemental Blast: 200 damage. Discard a [R] Energy, [W] Energy, and [L] Energy attached to Lugia LEGEND.', { Stage: 'Legend', HP: '130', Type: 'Water' }),
  'Ho-Oh LEGEND (HS-1)': mon('Put this card from your hand onto your Bench only with the other half of Ho-Oh LEGEND.', { Stage: 'Legend', HP: '140', Type: 'Fire' }),
  'Water Basic': mon(undefined, { HP: '100', Type: 'Water' }),

  // 765: Dark Dragonite's Summon Minions, without the reminder about a full Bench.
  'Dark Dragonair': mon(undefined, { Stage: 'Stage 1 - Dratini', HP: '90', Type: 'Colorless' }),
  'Dark Dragonite': mon('Ability: Summon Minions. When you play this Pokemon from your hand to evolve 1 of your Pokemon, search your deck for up to 2 Basic Pokemon and put them onto your Bench. Shuffle your deck afterward. | [C] Tap: 10 damage.', { Stage: 'Stage 2 - Dark Dragonair', HP: '70', Type: 'Colorless' }),
}

type G = ReturnType<ReturnType<typeof driven>>
const viewer = (g: G, seat: number) => (seat ? g.b : g.a)
const zoneKey = (g: G, zone: string) => zone === 'hand' ? HAND : g.game.rules.zones.find(z => z.label === zone)?.key ?? zone
const add = (g: G, seat: number, names: string[], zone: string) =>
  g.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zoneKey(g, zone), 'x')
const pile = (g: G, zone: string, seat = 0) =>
  (g.data.seats[seat].piles[zoneKey(g, zone)] ?? []).map(c => g.data.prints[c.print].name)
const question = (g: G, seat: number) => g.q(viewer(g, seat))
const logs = (g: G, seat = 0) =>
  viewer(g, seat).got.flatMap(m => (m.t === 'log' ? m.lines.map(l => `${l.seat ?? ''}:${l.text}`) : [])).filter(Boolean)
const pickNames = (g: G, seat: number, ...want: string[]) => {
  const v = viewer(g, seat), q = question(g, seat)
  assert.ok(q?.cards, `seat ${seat} is asked to pick cards`)
  const ids: string[] = []
  for (const name of want) {
    const found: { id: string; ok: boolean; front?: { name?: string } | null } | undefined = q.cards.find(c => c.ok && (c.front?.name ?? '') === name && !ids.includes(c.id))
    assert.ok(found, `${name} can be chosen from ${q.cards.filter(c => c.ok).map(c => c.front?.name).join(', ')}`)
    ids.push(found.id)
  }
  v.do({ do: 'answer', step: q.step, port: 'pick', ids })
}
const answerOut = (g: G, seat: number) => {
  const v = viewer(g, seat), q = question(g, seat)
  assert.ok(q, `seat ${seat} is asked whether a Pokemon is Knocked Out`)
  assert.ok(q.choices?.some(c => c.port === 'out'), `seat ${seat} is asked whether a Pokemon is Knocked Out`)
  v.do({ do: 'answer', step: q.step, port: 'out' })
}

// --------------------------------------------------------------------------------------------------------------------
// modern/806/a: Gameplay / Hand
// https://compendium.pokegym.net/ruling/806/
// Q: How many cards can I have in my hand?
// A: You can have as many cards as you draw. There is no limit to hand size.
// --------------------------------------------------------------------------------------------------------------------
const unlimitedHand: Variant = {
  name: 'rule',
  expected: 'A player who draws 25 cards over two Item cards keeps all 25 cards in hand, with no discard down and no hand-size limit.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Draw 20', 'Draw 20'], deck: Array.from({ length: 25 }, () => 'Plain'), bobsDeck: Array(5).fill('Plain') })
    g.play('Draw 20')
    assert.equal(pile(g, 'hand').length, 21, '20 cards were drawn and the other Draw 20 is still in hand')
    assert.equal(pile(g, 'Deck').length, 5, '5 cards remain in the deck')
    g.play('Draw 20')
    assert.equal(pile(g, 'hand').length, 25, 'the second Draw 20 drew the remaining 5 cards and all 25 stayed in hand')
    assert.equal(pile(g, 'Deck').length, 0, 'the deck is empty')
    assert.deepEqual(pile(g, 'Discard').toSorted(), ['Draw 20', 'Draw 20'], 'only the two played Item cards are in the discard pile')
    assert.ok(pile(g, 'hand').every(n => n === 'Plain'), 'every card drawn is still in the hand')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/883/a: Gameplay / Win States
// https://compendium.pokegym.net/ruling/883/
// Q: How do I win?
// A: You win when you draw your last Prize or when your opponent loses his or her Active Pokemon and
// doesn't have a Pokemon on the Bench to replace it. You also win if your opponent can't draw a card
// at the beginning of his or her turn because his or her deck ran out of cards, but this doesn't happen
// very often.
// --------------------------------------------------------------------------------------------------------------------
const winConditions: Variant = {
  name: 'rule',
  expected: 'A player wins by taking the last Prize card, by leaving the opponent with no Pokemon in play after a Knock Out, and by the opponent being unable to draw at the start of their turn from an empty deck.',
  run: t => {
    // Taking the last Prize card, with a Benched Pokemon still to promote.
    const g = driven(CARDS)(t, ['Smack'], ['Frail', 'Zed'], { a: ['Fire Energy'], deck: Array(5).fill('Plain'), bobsDeck: Array(5).fill('Plain') })
    add(g, 0, ['Prize'], 'Prizes')
    g.attack('Smack')
    answerOut(g, 1)
    assert.equal(pile(g, 'Prizes').length, 0, 'Ann took her last Prize card')
    assert.ok(logs(g).some(l => /0:has taken the last Prize card and wins/.test(l)), 'taking the last Prize card wins the game')
    assert.equal(g.slot('Zed', 1), 'active', 'Bob still had a Benched Pokemon to promote')

    // Leaving the opponent with no Pokemon in play, while Ann has Prizes left.
    const h = driven(CARDS)(t, ['Smack'], ['Frail'], { a: ['Fire Energy'], deck: Array(5).fill('Plain'), bobsDeck: Array(5).fill('Plain') })
    add(h, 0, ['Prize', 'Prize'], 'Prizes')
    h.attack('Smack')
    answerOut(h, 1)
    assert.equal(pile(h, 'Prizes').length, 1, 'Ann took a Prize card for the Knock Out')
    assert.ok(logs(h).some(l => /1:has no Pokémon left in play, so Ann wins/.test(l)), 'the opponent having no Pokemon left in play wins the game')
    assert.ok(pile(h, 'Discard', 1).includes('Frail'), 'Frail is in the discard pile')

    // The opponent's deck is empty at the start of their turn.
    const k = driven(CARDS)(t, ['Plain'], ['Zed'], { deck: Array(5).fill('Plain'), bobsDeck: [] })
    k.pass(0)
    assert.equal(k.data.turn.seat, 1, 'it is Bob\'s turn')
    assert.equal(pile(k, 'Deck', 1).length, 0, 'Bob\'s deck is empty')
    assert.ok(logs(k).some(l => /1:has no cards left to draw, so Ann wins/.test(l)), 'failing to draw at the start of a turn loses the game')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/885/a: Gameplay / Win States
// https://compendium.pokegym.net/ruling/885/
// Q: If I draw my last card. It is an Electric Energy so I use Raichu's Gigashock and it kills all of
// my opponents. Who wins?
// A: You do, because you won't actually lose for being out of cards until the beginning of your next
// turn.
// --------------------------------------------------------------------------------------------------------------------
const drawLastThenWin: Variant = {
  name: 'rule',
  expected: 'After Ann draws her last card and Knocks Out every one of Bob\'s Pokemon with Gigashock, Ann wins and is not lost for having an empty deck until the start of her next turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Raichu'], ['Frail', 'Tiny', 'Tiny'], { a: ['Lightning Energy'], deck: ['Lightning Energy'], bobsDeck: Array(5).fill('Plain') })
    add(g, 0, ['Prize', 'Prize', 'Prize', 'Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize', 'Prize'], 'Prizes')
    g.card('Frail', 1)!.counters.white = 3 // 60 HP with 30 damage: 30 HP left
    for (const c of g.data.table.filter(c => c.holder === 1 && g.data.prints[c.print].name === 'Tiny')) c.counters.white = 1 // 20 HP with 10 damage: 10 HP left
    g.pass(0)
    assert.equal(g.data.turn.seat, 1, 'Bob takes a turn before Ann draws her last card')
    g.pass(1)
    assert.equal(g.data.turn.seat, 0, 'Ann\'s next turn begins')
    assert.equal(pile(g, 'Deck').length, 0, 'Ann drew her last card at the start of her turn')
    assert.deepEqual(pile(g, 'hand'), ['Lightning Energy'], 'the last card drawn was the Lightning Energy')
    assert.ok(!logs(g).some(l => /^0:has no cards left to draw/.test(l)), 'Ann does not lose when she draws the last card')

    g.a.do({ do: 'attach', ids: [g.data.seats[0].piles[HAND].find(c => g.data.prints[c.print].name === 'Lightning Energy')!.id], to: g.card('Raichu')!.id })
    g.attack('Gigashock')
    for (let i = 0; i < 5 && question(g, 1); i++) answerOut(g, 1)
    assert.equal(question(g, 1) ?? null, null, 'the Knock Out questions end')
    assert.equal(g.data.table.filter(c => c.holder === 1 && !c.on).length, 0, 'all of Bob\'s Pokemon are gone')
    assert.ok(logs(g).some(l => /1:has no Pokémon left in play, so Ann wins/.test(l)), 'Ann wins the game')
    assert.ok(!logs(g).some(l => /^0:has no cards left to draw/.test(l)), 'Ann is not lost for her empty deck before her next turn')
    assert.equal(pile(g, 'Deck').length, 0, 'Ann\'s deck is still empty')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/886/a: Gameplay / Win States
// https://compendium.pokegym.net/ruling/886/
// Q: If my opponent had 3 cards left in his deck and I used Wildfire to discard the three cards, on
// his/her next turn do I win?
// A: Yup, you would, if someone cannot draw a card at the start of their turn like they are supposed
// to, they lose.
// --------------------------------------------------------------------------------------------------------------------
const wildfireDeckOut: Variant = {
  name: 'rule',
  expected: 'Wildfire discards Bob\'s last 3 deck cards, and at the start of Bob\'s turn he cannot draw, so Ann wins the game.',
  run: t => {
    const g = driven(CARDS)(t, ['Wildfire'], ['Frail'], { a: ['Fire Energy'], deck: Array(5).fill('Plain'), bobsDeck: ['Plain', 'Plain', 'Plain'] })
    add(g, 0, ['Prize', 'Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize'], 'Prizes')
    assert.deepEqual(pile(g, 'Deck', 1), ['Plain', 'Plain', 'Plain'], 'Bob has 3 cards left in his deck')
    g.attack('Wildfire')
    assert.equal(pile(g, 'Deck', 1).length, 0, 'Wildfire discarded the last 3 cards of Bob\'s deck')
    assert.equal(pile(g, 'Discard', 1).filter(n => n === 'Plain').length, 3, 'the 3 discarded cards went to Bob\'s discard pile')
    assert.equal(g.data.turn.seat, 1, 'Bob\'s turn begins')
    // Log lines carry the seat number, not the name: a deck-out line reads "1:has no cards left to draw, so Ann wins".
    assert.ok(logs(g).some(l => /^1:has no cards left to draw, so Ann wins$/.test(l)), 'Bob cannot draw and Ann wins')
    assert.ok(!logs(g).some(l => /^0:has no cards left to draw/.test(l)), 'Ann did not lose')
    assert.equal(g.slot('Frail', 1), 'active', 'Frail was not Knocked Out')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/889/a: Gameplay / Win States
// https://compendium.pokegym.net/ruling/889/
// Q: What happens if I use Professor [Juniper] and have less than 7 cards left in my deck? Do I lose
// immediately, or do I draw out the remainder of my deck and lose at the beginning of my next turn (if
// I don't do anything to replenish the deck like Recycle, Mr.Fuji, ...)?
// A: You only lose when you don't have any cards to draw on; the card draw you must do on the start
// of your turn. So you would lose on your next turn if you didn't somehow get some cards back into
// your [draw] deck.
// --------------------------------------------------------------------------------------------------------------------
const juniperShortDeck: Variant = {
  name: 'rule',
  expected: 'Professor Juniper draws the 4 remaining cards and Ann does not lose immediately; she loses only when she cannot draw at the start of her next turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Professor Juniper', 'BasicA', 'BasicB'], deck: ['Plain', 'Plain', 'Plain', 'Plain'], bobsDeck: Array(5).fill('Plain') })
    g.play('Professor Juniper')
    assert.equal(pile(g, 'Deck').length, 0, 'Ann drew the 4 cards that were left in her deck')
    assert.equal(pile(g, 'hand').length, 4, 'Ann drew the remainder of her deck')
    assert.ok(pile(g, 'hand').every(n => n === 'Plain'), 'the 4 drawn cards are in the hand')
    assert.ok(pile(g, 'Discard').includes('Professor Juniper'), 'Professor Juniper was discarded')
    assert.ok(pile(g, 'Discard').includes('BasicA') && pile(g, 'Discard').includes('BasicB'), 'the rest of the hand was discarded')
    assert.ok(!logs(g).some(l => /has no cards left to draw|wins/.test(l)), 'Ann does not lose immediately for drawing out her deck')
    assert.equal(g.data.turn.seat, 0, 'it is still Ann\'s turn')

    g.pass(0)
    assert.equal(g.data.turn.seat, 1, 'Bob\'s turn begins')
    g.pass(1)
    assert.equal(g.data.turn.seat, 0, 'Ann\'s next turn begins')
    assert.ok(logs(g).some(l => /0:has no cards left to draw, so Bob wins/.test(l)), 'Ann loses at the start of her next turn when her deck is empty')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/442/a: Attacks / Fighting Fangs / Gameplay / Pokemon V  [SWSH1_75]
// https://compendium.pokegym.net/ruling/442/
// Q: Are Pokemon VMAX considered as "Pokemon V" for the purposes of Boltund's "Fighting Fangs" attack?
// A: Yes, Pokemon VMAX are always considered to be Pokemon V.
// Printing: SWSH1_75, Boltund: [L][C][C] Fighting Fangs: 90+ damage. If your opponent's Active Pokemon
// is a Pokemon V or Pokemon-GX, this attack does 90 more damage.
// --------------------------------------------------------------------------------------------------------------------
const fightingFangsVmax: Variant = {
  name: 'rule',
  expected: 'Boltund\'s Fighting Fangs does 180 damage to an Active Pokemon VMAX, 180 to an Active Pokemon V, and 90 to an Active Pokemon that is neither.',
  run: t => {
    const g = driven(CARDS)(t, ['Boltund'], ['Charizard VMAX'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy'], deck: Array(5).fill('Plain'), bobsDeck: Array(5).fill('Plain') })
    g.attack('Fighting Fangs')
    assert.equal(g.harm('Charizard VMAX', 1), 180, 'Fighting Fangs does 90 + 90 to a Pokemon VMAX')

    const v = driven(CARDS)(t, ['Boltund'], ['Victini V'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy'], deck: Array(5).fill('Plain'), bobsDeck: Array(5).fill('Plain') })
    v.attack('Fighting Fangs')
    assert.equal(v.harm('Victini V', 1), 180, 'Fighting Fangs does 90 + 90 to a Pokemon V as well')

    const p = driven(CARDS)(t, ['Boltund'], ['Dummy'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy'], deck: Array(5).fill('Plain'), bobsDeck: Array(5).fill('Plain') })
    p.attack('Fighting Fangs')
    assert.equal(p.harm('Dummy', 1), 90, 'Fighting Fangs does only its base 90 to a Pokemon that is neither V nor GX')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/467/a: Attacks / Group Swim / Gameplay / LEGEND Pokemon  [HGSS1_45]
// https://compendium.pokegym.net/ruling/467/
// Q: Can I use Mantine's "Group Swim" attack to put one half of a Lugia LEGEND card in my hand?
// A: Yes. Either half of the Lugia LEGEND card is still considered "a Water-type Pokemon", so you can
// search for it with Group Swim.
// Printing: HGSS1_45, Mantine: [W] Group Swim: Search your deck for a [W] Pokemon, show it to your
// opponent, and put it into your hand. Shuffle your deck afterward.
// --------------------------------------------------------------------------------------------------------------------
const groupSwimLegend: Variant = {
  name: 'rule',
  expected: 'Group Swim offers either half of a Water-type Lugia LEGEND as a Pokemon it can search for, and does not offer a Fire-type LEGEND half.',
  run: t => {
    const g = driven(CARDS)(t, ['Mantine'], ['Zed'], {
      a: ['Water Energy'],
      deck: ['Lugia LEGEND (HS-1)', 'Lugia LEGEND (HS-2)', 'Ho-Oh LEGEND (HS-1)', 'Water Basic'],
      bobsDeck: Array(5).fill('Plain'),
    })
    g.attack('Group Swim')
    const q = question(g, 0)
    assert.ok(q?.cards, 'Group Swim asks for a card from the deck')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front?.name ?? '').toSorted(), ['Lugia LEGEND (HS-1)', 'Lugia LEGEND (HS-2)', 'Water Basic'], 'both halves of the Water-type Lugia LEGEND and the Water Pokemon can be chosen')
    assert.ok(q.cards.some(c => (c.front?.name ?? '') === 'Ho-Oh LEGEND (HS-1)' && !c.ok), 'the Fire-type LEGEND half is not a Water-type Pokemon')
    pickNames(g, 0, 'Lugia LEGEND (HS-1)')
    assert.ok(pile(g, 'hand').includes('Lugia LEGEND (HS-1)'), 'one half of Lugia LEGEND went into the hand')
    assert.ok(!pile(g, 'Deck').includes('Lugia LEGEND (HS-1)'), 'the chosen half left the deck')
    assert.ok(pile(g, 'Deck').includes('Lugia LEGEND (HS-2)'), 'the other half stayed in the deck')
    assert.ok(pile(g, 'Deck').includes('Ho-Oh LEGEND (HS-1)'), 'the Fire-type half stayed in the deck')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/765/a: Gameplay / Bench
// https://compendium.pokegym.net/ruling/765/
// Q: Dark Dragonite's Pokemon Power does not have the "you cannot use this Power if your bench is
// already full" text like most other Bench-building powers and attacks do. Does this mean that by
// using Dark Dragonite you can bypass the normal five-Pokemon limit to your bench?
// A: C'mon. That's silly. There isn't room to put the reminder text on every single card. The rule is
// the bench can only have 5 max (EVER).
// --------------------------------------------------------------------------------------------------------------------
const summonMinionsCap: Variant = {
  name: 'rule',
  expected: 'Summon Minions cannot put Basic Pokemon onto a full 5-Pokemon Bench, and with one free place it can put only that one Pokemon onto the Bench, not two.',
  run: t => {
    // Bench already full: the Ability adds nothing.
    const g = driven(CARDS)(t, ['Dark Dragonair', 'BasicA', 'BasicB', 'BasicC', 'BasicD', 'BasicE'], ['Zed'], {
      hand: ['Dark Dragonite'], deck: ['BasicF', 'BasicG'], bobsDeck: Array(5).fill('Plain'),
    })
    const fullHost = g.card('Dark Dragonair')!
    delete (fullHost as unknown as { since?: number }).since
    g.a.do({ do: 'evolve', id: g.a.hand().find(c => c.front.name === 'Dark Dragonite')!.id, on: fullHost.id })
    assert.equal(question(g, 0) ?? null, null, 'no search is carried out when the Bench is full')
    for (const n of ['BasicA', 'BasicB', 'BasicC', 'BasicD', 'BasicE']) assert.equal(g.slot(n, 0), 'bench', `${n} is still on the Bench`)
    assert.deepEqual(pile(g, 'Deck').toSorted(), ['BasicF', 'BasicG'], 'no Basic Pokemon was taken from the deck')
    assert.ok(!g.data.table.some(c => ['BasicF', 'BasicG'].includes(g.data.prints[c.print].name)), 'no Pokemon was added to the Bench')

    // One free Bench place: only one of the two searched Pokemon can be put onto the Bench.
    const h = driven(CARDS)(t, ['Dark Dragonair', 'BasicA', 'BasicB', 'BasicC', 'BasicD'], ['Zed'], {
      hand: ['Dark Dragonite'], deck: ['BasicE', 'BasicF'], bobsDeck: Array(5).fill('Plain'),
    })
    const host = h.card('Dark Dragonair')!
    delete (host as unknown as { since?: number }).since
    h.a.do({ do: 'evolve', id: h.a.hand().find(c => c.front.name === 'Dark Dragonite')!.id, on: host.id })
    const q = question(h, 0)
    assert.equal(q?.title, 'Summon Minions', 'Summon Minions asks which Basic Pokemon to put onto the Bench')
    assert.deepEqual(q?.cards?.filter(c => c.ok).map(c => c.front?.name).toSorted(), ['BasicE', 'BasicF'], 'both Basic Pokemon are offered')
    assert.equal(q?.least, 0, 'putting a Basic Pokemon onto the Bench is optional')
    assert.equal(q?.most, 1, 'only the one free Bench place may be filled')
    pickNames(h, 0, 'BasicE')
    assert.equal(h.slot('BasicE', 0), 'bench', 'the chosen Basic Pokemon filled the fifth Bench place')
    assert.equal(['BasicA', 'BasicB', 'BasicC', 'BasicD', 'BasicE'].filter(n => h.slot(n, 0) === 'bench').length, 5, 'the Bench now holds exactly 5 Pokemon')
    assert.deepEqual(pile(h, 'Deck'), ['BasicF'], 'the other searched Pokemon stayed in the deck')
    assert.ok(!h.data.table.some(c => h.data.prints[c.print].name === 'BasicF'), 'only one Pokemon was added to the table')
  },
}

// Decision keys that are blocked in this batch (see the batch report for the exact gap and next step):
// modern/804/a, modern/805/a, modern/807/a, modern/816/a: table procedure about forgotten or optional
//   actions and judge penalties, which the server does not model.
// modern/809/a: a multi-Prize Knock Out takes the top Prize cards in one transfer; no choice of Prize
//   cards one at a time (including face-up ones) is offered.
// modern/811/a: the historical damage-calculation order (status effects, Pokemon Powers, damage, new
//   status effects) is not modelled.
// modern/815/a: simultaneous Knock Outs award Prizes in the wrong order and promote during each Knock
//   Out rather than after both Prizes are taken (issue #197).
// modern/878/a, modern/880/a, modern/881/a: tournament Prize Loss penalties are not modelled.
// modern/879/a: no Tiebreaker Game outcome or Prize Loss penalty state.
// modern/882/a, modern/884/a, modern/1832/a: no win-condition counting (two against one) or Tiebreaker
//   Game; simultaneous wins are recorded as separate wins with no tiebreak.
// modern/245/a: Six Feet Under resolves, but its simultaneous win conditions are resolved by the first
//   recorded win, not by counting win conditions or a Tiebreaker Game.
// modern/626/a, modern/640/a: no Tiebreaker Game mode or Prize-advantage win condition.

const scenarios: Scenario[] = [
  { key: 'modern/442/a', variants: [fightingFangsVmax] },
  { key: 'modern/467/a', variants: [groupSwimLegend] },
  { key: 'modern/765/a', variants: [summonMinionsCap] },
  { key: 'modern/806/a', variants: [unlimitedHand] },
  { key: 'modern/883/a', variants: [winConditions] },
  { key: 'modern/885/a', variants: [drawLastThenWin] },
  { key: 'modern/886/a', variants: [wildfireDeckOut] },
  { key: 'modern/889/a', variants: [juniperShortDeck] },
]

export default scenarios
