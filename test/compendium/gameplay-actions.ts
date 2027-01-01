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

  // 809: Blacephalon turns a Prize card face up; a two-Prize Knock Out takes Prizes one at a time.
  Blacephalon: mon('[R] Blazer: 10+ damage. Turn 1 of your face-down Prize cards face up. If it\'s a [R] Energy card, this attack does 50 more damage. (That Prize card remains face up for the rest of the game.)', { HP: '130', Type: 'Fire' }),
  'Victim V': mon('When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', HP: '60', Type: 'Colorless' }),
  'Prize A': mon(undefined, { HP: '30' }),
  'Prize B': mon(undefined, { HP: '30' }),

  // 815: an attack that Knocks Out both Active Pokemon at the same time.
  Kaboom: mon('[C] Kaboom: Both Active Pokemon are Knocked Out.', { HP: '60' }),

  // 882 / 884 / 1832 / 245 / 626 / 640: simultaneous win conditions, Tiebreaker Game and Time Control.
  Magneton: mon('[L][L][C][C] Selfdestruct: 80 damage. Does 20 damage to each Pokemon on each player\'s Bench. (Don\'t apply Weakness and Resistance for Benched Pokemon.) Magneton does 80 damage to itself.', { HP: '60', Type: 'Lightning' }),
  Electrode: mon('[C][C][C] Mass Destruction: Both Electrode and the Defending Pokemon are now Knocked Out. If Electrode has any Special Energy cards attached to it, this attack does nothing.', { HP: '60', Type: 'Lightning' }),
  'Lumineon V': mon("Ability: Luminous Sign. When you play this Pokemon from your hand onto your Bench during your turn, you may search your deck for a Supporter card, reveal it, and put it into your hand. Then, shuffle your deck. | [W][C][C] Aqua Return: 120 damage. Shuffle this Pokemon and all attached cards into your deck. | When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Basic (V)', HP: '210', Type: 'Water' }),
  Defender: mon(undefined, { HP: '100', Type: 'Colorless' }),
  Cofagrigus: mon("Ability: Six Feet Under. Once during your turn (before your attack) you may Knock Out this Pokemon. If you do, put 3 damage counters on your opponent's Pokemon in any way you like. | [C] Tap: 10 damage.", { HP: '110', Type: 'Psychic' }),
  'Nihilego GX': mon("[P][P][P] Symbiont GX: Add the top 2 cards of your opponent's deck to their Prize cards. (You can't use more than 1 GX attack in a game.) | When your Pokemon-GX is Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Basic (GX)', HP: '210', Type: 'Psychic' }),
  'Palkia & Dialga LEGEND': mon("[M][M][C] Time Control: Discard all [M] Energy attached to Palkia & Dialga LEGEND. Add the top 2 cards of your opponent's deck to his or her Prize cards. | When this Pokemon has been Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Legend', HP: '150', Type: 'Water' }),
  'Metal Energy': energy,

  // 878 / 879 / 880 / 881: Stinger GX with tournament Prize Loss penalties.
  'Naganadel GX': mon("[C][C][C] Stinger GX: Both players shuffle their Prize cards into their decks. Then, each player puts the top 3 cards of their deck face down as their Prize cards. (You can't use more than 1 GX attack in a game.) | [C] Claw: 30 damage. | When your Pokemon-GX is Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Basic (GX)', HP: '210', Type: 'Psychic' }),
  Wish: mon('[C] Wish: Take a Prize card. Both Active Pokemon are Knocked Out.', { HP: '60' }),
  Mark: mon(undefined, { HP: '30' }),
  Spare: mon(undefined, { HP: '200' }),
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
const tiebreakState = (g: G) => (g.data.saved?.pokemon as { tiebreak?: boolean } | undefined)?.tiebreak === true
const setTiebreak = (g: G) => { const saved = g.data.saved ?? {}; g.data.saved = { ...saved, pokemon: { ...((saved.pokemon as Record<string, unknown> | undefined) ?? {}), tiebreak: true } } }
/** Answers the prompts that are only a formality in a given scenario: Knock Outs, promotions and any yes/no. */
const finish = (g: G) => {
  for (let i = 0; i < 25 && (question(g, 0) || question(g, 1)); i++) {
    const seat = question(g, 0) ? 0 : 1, q = question(g, seat)!
    if (q.cards) {
      const ok = q.cards.filter(c => c.ok)
      viewer(g, seat).do({ do: 'answer', step: q.step, port: 'pick', ids: ok.slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) })
    } else {
      const c = q.choices.find(c => c.port === 'out') ?? q.choices.find(c => c.port === 'yes') ?? q.choices[0]
      viewer(g, seat).do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
    }
  }
  assert.ok(!question(g, 0) && !question(g, 1), 'the questions end')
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

// --------------------------------------------------------------------------------------------------------------------
// modern/809/a: Attacks / Blazer / Gameplay / Knock Outs & Prizes  [SM10_32]
// https://compendium.pokegym.net/ruling/809/
// Q: If a player has some face up prize cards from using Blacephelon's "Blazer" attack and then takes a multi-prize
//    knockout, do they take their prizes one at a time or must they take all of them at once?
// A: Whenever you take more than one prize in a single action, each prize can be taken one at a time.
// --------------------------------------------------------------------------------------------------------------------
const blazerPrizes: Variant = {
  name: 'rule',
  expected: 'After Blazer turns one Prize card face up and Knocks Out a two-Prize Pokemon, Ann chooses that named face-up Prize card one at a time and the remaining face-down Prize is taken automatically in a second transfer.',
  run: t => {
    const g = driven(CARDS)(t, ['Blacephalon'], ['Victim V'], { a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Fire Energy', 'Prize A', 'Prize B'], 'Prizes')
    add(g, 1, ['Prize', 'Prize'], 'Prizes')
    const hand = pile(g, 'hand').length
    g.attack('Blazer')
    const turnUp = question(g, 0)
    assert.ok(turnUp?.choices, 'Blazer asks which face-down Prize card to turn face up')
    assert.deepEqual(turnUp.choices.map(c => c.label), ['1', '2', '3'], 'face-down Prize cards are offered by place only')
    assert.equal(turnUp.cards, undefined, 'no face-down Prize card is shown')
    g.a.do({ do: 'answer', step: turnUp.step, port: 'n', value: 0 })
    assert.equal(g.harm('Victim V', 1), 60, 'the face-up Fire Energy raised Blazer to 60 damage, Knocking Out the two-Prize Pokemon')
    answerOut(g, 1)
    const pickPrize = question(g, 0)
    assert.ok(pickPrize?.choices, 'Ann is asked which Prize card to take')
    assert.equal(pickPrize.title, 'Which Prize card?')
    assert.deepEqual(pickPrize.choices.map(c => c.label), ['Fire Energy', '2', '3'], 'the face-up Prize is named and the face-down ones only by place')
    assert.equal(pile(g, 'hand').length, hand, 'no Prize card is taken before Ann chooses')
    g.a.do({ do: 'answer', step: pickPrize.step, port: 'n', value: 0 })
    assert.equal(question(g, 0) ?? null, null, 'the remaining face-down Prize card needs no choice')
    assert.equal(pile(g, 'hand').length, hand + 2, 'Ann took both of the two Prize cards for the Knock Out')
    assert.ok(pile(g, 'hand').includes('Fire Energy'), 'the face-up Prize card was taken')
    assert.deepEqual(pile(g, 'Prizes'), ['Prize A'], 'the last Prize card stays face down in the pile')
    assert.equal(logs(g).filter(l => /moves a card from their Prizes to their hand/.test(l)).length, 2, 'each Prize card is taken by its own transfer, one at a time')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/815/a: Gameplay / Knock Outs & Prizes
// https://compendium.pokegym.net/ruling/815/
// Q: In the case where both players have Pokemon Knocked Out simultaneously, which player takes their prizes first?
// A: The player whose turn would be next takes their prizes first and then the other player takes their prizes. Then
//    the player whose turn would be next promotes a new Active Pokemon if needed, followed by the other player.
// --------------------------------------------------------------------------------------------------------------------
const simultaneousKnockOuts: Variant = {
  name: 'rule',
  expected: 'When Kaboom Knocks Out both Active Pokemon, Bob (whose turn is next) takes his Prize before Ann and then promotes his replacement before Ann promotes hers, with both Prizes taken before either promotion.',
  run: t => {
    const g = driven(CARDS)(t, ['Kaboom', 'Zed'], ['Tiny', 'Plain'], { a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Prize', 'Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize'], 'Prizes')
    g.attack('Kaboom')
    assert.ok(!question(g, 0) && !question(g, 1), 'no replacement choice is left when each has one Benched Pokemon')
    const lines = logs(g)
    const bobPrize = lines.findIndex(l => /^1:moves a card from their Prizes to their hand/.test(l))
    const annPrize = lines.findIndex(l => /^0:moves a card from their Prizes to their hand/.test(l))
    const bobActive = lines.findIndex(l => /^1:: Plain is now Active/.test(l))
    const annActive = lines.findIndex(l => /^0:: Zed is now Active/.test(l))
    assert.ok(bobPrize >= 0, 'Bob takes a Prize for the Knocked Out Pokemon')
    assert.ok(annPrize > bobPrize, 'Bob, whose turn is next, takes his Prize before Ann')
    assert.ok(bobActive > annPrize, 'Bob promotes only after both Prizes have been taken')
    assert.ok(annActive > bobActive, 'Ann promotes after Bob')
    assert.equal(g.slot('Plain', 1), 'active', 'Bob\'s replacement is Active')
    assert.equal(g.slot('Zed', 0), 'active', 'Ann\'s replacement is Active')
    assert.equal(pile(g, 'Prizes').length, 1, 'Ann took one Prize')
    assert.equal(pile(g, 'Prizes', 1).length, 1, 'Bob took one Prize')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/882/a: Gameplay / Win States
// https://compendium.pokegym.net/ruling/882/
// Q: At the end of a long match, I Selfdestruct Magneton. My opponent and I both take our last Prize cards. Who wins?
// A: If one of you has a Benched Pokemon to replace your Active Pokemon and the other player doesn't, then the
//    person who can replace his or her Active Pokemon wins. Otherwise, you play a Tiebreaker Game.
// --------------------------------------------------------------------------------------------------------------------
const selfdestructMagneton: Variant = {
  name: 'rule',
  expected: 'When Selfdestruct Knocks Out both Active Pokemon and both players take their last Prize card, the player with a Benched Pokemon wins by two win conditions to one; if neither has a Bench, the game goes to a Tiebreaker Game.',
  run: t => {
    const g = driven(CARDS)(t, ['Magneton', 'Zed'], ['Tiny'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Lightning Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Prize'], 'Prizes')
    add(g, 1, ['Prize'], 'Prizes')
    g.attack('Selfdestruct')
    finish(g)
    assert.equal(pile(g, 'Prizes').length, 0, 'Ann took her last Prize card')
    assert.equal(pile(g, 'Prizes', 1).length, 0, 'Bob took his last Prize card')
    assert.equal(g.data.music?.winner, 0, 'Ann has a Bench, so she meets two win conditions against Bob\'s one')
    assert.ok(!tiebreakState(g), 'no Tiebreaker Game is needed')
    assert.ok(logs(g).some(l => /^1:has no Pokémon left in play, so Ann wins/.test(l)), 'Bob has no Pokemon left in play')

    const h = driven(CARDS)(t, ['Magneton'], ['Tiny'], { a: ['Lightning Energy', 'Lightning Energy', 'Lightning Energy', 'Lightning Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(h, 0, ['Prize'], 'Prizes')
    add(h, 1, ['Prize'], 'Prizes')
    h.attack('Selfdestruct')
    finish(h)
    assert.equal(pile(h, 'Prizes').length, 0, 'Ann took her last Prize card')
    assert.equal(pile(h, 'Prizes', 1).length, 0, 'Bob took his last Prize card')
    assert.ok(tiebreakState(h), 'with neither player able to replace their Active Pokemon the win conditions are equal')
    assert.equal(h.data.music?.winner ?? null, null, 'There is no single winner: the game is a Tiebreaker Game')
    assert.ok(logs(h).some(l => /Tiebreaker Game/.test(l)), 'the Tiebreaker Game is announced')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/884/a: Attacks / Mass Destruction / Gameplay / Win States
// https://compendium.pokegym.net/ruling/884/
// Q: I have Hidden Legends Electrode and use "Mass Destruction" to knock out Electrode and the defending Pokemon. If I
//    have only one prize left and my opponent has more, but I have no bench and my opponent has a bench, do I still win?
// A: No, in this situation it would go to a Tiebreaker Game. However, if the opponent did not have any Pokemon on
//    their bench, the Electrode player would have two win conditions vs. one, and would therefore win the game.
// --------------------------------------------------------------------------------------------------------------------
const massDestruction: Variant = {
  name: 'rule',
  expected: 'Mass Destruction with Electrode on the last Prize and no Bench goes to a Tiebreaker Game when the opponent has a Bench, but the Electrode player wins two win conditions to one when the opponent has no Bench.',
  run: t => {
    const g = driven(CARDS)(t, ['Electrode'], ['Tiny', 'Zed'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize', 'Prize'], 'Prizes')
    g.attack('Mass Destruction')
    finish(g)
    assert.equal(pile(g, 'Prizes').length, 0, 'Ann took her last Prize card')
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Bob took one Prize, not his last')
    assert.ok(tiebreakState(g), 'Ann and Bob each meet one win condition, so a Tiebreaker Game follows')
    assert.equal(g.data.music?.winner ?? null, null, 'no single winner is declared in a Tiebreaker Game')
    assert.ok(logs(g).some(l => /Tiebreaker Game/.test(l)), 'the Tiebreaker Game is announced')

    const h = driven(CARDS)(t, ['Electrode'], ['Tiny'], { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(h, 0, ['Prize'], 'Prizes')
    add(h, 1, ['Prize', 'Prize', 'Prize'], 'Prizes')
    h.attack('Mass Destruction')
    finish(h)
    assert.equal(h.data.music?.winner, 0, 'Ann has two win conditions (last Prize and Bob has no Pokemon) to Bob\'s one')
    assert.ok(!tiebreakState(h), 'no Tiebreaker Game is needed')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/1832/a: Attacks / Aqua Return / Gameplay / Win States  [SWSH9_40]
// https://compendium.pokegym.net/ruling/1832/
// Q: If my Lumineon V attacks with "Aqua Return" to take my last prize card, but Lumineon V is my only Pokemon in play,
//    do I win because I took my last prize before shuffling Lumineon V into my deck or do I lose because Lumineon V
//    gets shuffled in before taking my last prize?
// A: Everything has to be resolved before you check for win conditions, and in this scenario both players have
//    achieved one win condition; the game would then be resolved by a Tiebreaker Game. However, if the opponent also
//    has no remaining Benched Pokemon then they would lose due to 2 win conditions vs. only 1!
// --------------------------------------------------------------------------------------------------------------------
const aquaReturnWin: Variant = {
  name: 'rule',
  expected: 'Aqua Return shuffles Lumineon V away and Knocks Out the defender: with the defender having a Bench both players meet one condition and the game is a Tiebreaker Game, while with no Bench Ann wins two conditions to one.',
  run: t => {
    const g = driven(CARDS)(t, ['Lumineon V'], ['Defender', 'Zed'], { a: ['Water Energy', 'Water Energy', 'Water Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Prize'], 'Prizes')
    g.attack('Aqua Return')
    assert.ok(!g.card('Lumineon V', 0), 'Aqua Return shuffled Lumineon V and its attached cards into the deck')
    answerOut(g, 1)
    finish(g)
    assert.equal(pile(g, 'Prizes').length, 0, 'Ann took her last Prize card for the Knocked Out Defender')
    assert.ok(tiebreakState(g), 'Ann took the last Prize while Bob has no Pokemon left, and Ann has no Pokemon left: one win condition each')
    assert.equal(g.data.music?.winner ?? null, null, 'the game is unresolved and a Tiebreaker Game takes place')
    assert.ok(logs(g).some(l => /Tiebreaker Game/.test(l)), 'the Tiebreaker Game is announced')

    const h = driven(CARDS)(t, ['Lumineon V'], ['Defender'], { a: ['Water Energy', 'Water Energy', 'Water Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(h, 0, ['Prize'], 'Prizes')
    h.attack('Aqua Return')
    answerOut(h, 1)
    finish(h)
    assert.equal(pile(h, 'Prizes').length, 0, 'Ann took her last Prize card')
    assert.equal(h.data.music?.winner, 0, 'Ann meets two win conditions (last Prize and Bob has no Pokemon) against Bob\'s one')
    assert.ok(!tiebreakState(h), 'no Tiebreaker Game is needed when one player has more win conditions')
    assert.ok(!logs(h).some(l => /^0:has no Pokémon left in play, so Bob wins/.test(l)), 'Bob\'s no-Pokemon win is not announced before the Knock Out and last Prize resolve')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/245/a: Abilities / Six Feet Under / Gameplay / Win States  [BW9_56]
// https://compendium.pokegym.net/ruling/245/
// Q: If I use Cofagrigus' "Six Feet Under" Ability and Cofagrigus is either my last Pokemon in play and/or is my
//    opponent's last prize, but the three damage counters placed onto my opponent's Pokemon allow me to KO their last
//    Pokemon and/or take my last prize, what happens next?
// A: If both players arrived at a win condition at the same time but one player has more win conditions than the
//    other (like KO'ing the last Pokemon AND taking their sixth prize), the player with the most win conditions met
//    wins the game. However, if both players have the same number of win conditions, the game is unresolved and a
//    Tiebreaker game takes place to determine the winner.
// --------------------------------------------------------------------------------------------------------------------
const sixFeetUnderWin: Variant = {
  name: 'rule',
  expected: 'Six Feet Under Knocks Out Cofagrigus and its three damage counters Knock Out Bob\'s last Pokemon; Ann takes her last Prize and leaves Bob with no Pokemon (two win conditions) against Bob\'s one for Ann having no Pokemon, so Ann wins.',
  run: t => {
    const g = driven(CARDS)(t, ['Cofagrigus'], ['Tiny'], { a: ['Psychic Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize', 'Prize'], 'Prizes')
    g.card('Tiny', 1)!.counters.white = 1 // 20 HP left: the three damage counters Knock it Out
    g.use('Cofagrigus')
    assert.ok(question(g, 1), 'the three damage counters leave Bob\'s last Pokemon with no HP left and ask to Knock it Out')
    answerOut(g, 1)
    finish(g)
    assert.ok(!g.card('Cofagrigus', 0), 'Six Feet Under Knocked Out Cofagrigus')
    assert.ok(!g.card('Tiny', 1), 'the three damage counters Knocked Out Bob\'s last Pokemon')
    assert.equal(pile(g, 'Prizes').length, 0, 'Ann took her last Prize card')
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Bob took one Prize for Cofagrigus, not his last')
    assert.equal(g.data.music?.winner, 0, 'Ann has two win conditions against Bob\'s one')
    assert.ok(!tiebreakState(g), 'no Tiebreaker Game is needed when one player has more win conditions')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/626/a: Attacks / Symbiont GX / Gameplay / Win States  [SM4_103, SM4_114, SM4_49, SMA_SV62]
// https://compendium.pokegym.net/ruling/626/
// Q: In a Tiebreaker game, if I add prizes to my opponent's field with Nihilego GX's "Symbiont GX" attack, is the game
//    still won by the next player to take a prize?
// A: A Tiebreaker game is complete when a player has achieved Prize advantage where they require fewer remaining
//    prizes than their opponent in order to win the game. So adding prizes in this scenario would give you the win.
// --------------------------------------------------------------------------------------------------------------------
const symbiontTiebreak: Variant = {
  name: 'rule',
  expected: 'In a Tiebreaker Game, Symbiont GX adds two cards to Bob\'s Prize cards, giving Ann fewer remaining Prizes than Bob, so Ann wins.',
  run: t => {
    const g = driven(CARDS)(t, ['Nihilego GX'], ['Zed'], { a: ['Psychic Energy', 'Psychic Energy', 'Psychic Energy'], deck: Array(10).fill('Plain'), bobsDeck: ['Plain', 'Plain', 'Plain'] })
    add(g, 0, ['Prize', 'Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize'], 'Prizes')
    setTiebreak(g)
    g.attack('Symbiont GX')
    assert.equal(pile(g, 'Prizes', 0).length, 2, 'Ann still has two Prize cards remaining')
    assert.equal(pile(g, 'Prizes', 1).length, 4, 'Symbiont GX added the top two cards of Bob\'s deck to his Prize cards')
    assert.equal(g.data.music?.winner, 0, 'Ann now has fewer remaining Prizes than Bob and wins the Tiebreaker Game')
    assert.ok(logs(g).some(l => /wins the game/.test(l)), 'Ann wins the game')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/640/a: Attacks / Time Control / Gameplay / Win States  [HGSS4_101, HGSS4_102]
// https://compendium.pokegym.net/ruling/640/
// Q: In a Tiebreaker game, if I add prizes to my opponent's field with Palkia & Dialga LEGEND's "Time Control" attack,
//    is the game still won by the next player to take a prize?
// A: A Tiebreaker game is complete when a player has achieved Prize advantage where they require fewer remaining
//    prizes than their opponent in order to win the game. So adding prizes in this scenario would give you the win.
// --------------------------------------------------------------------------------------------------------------------
const timeControlTiebreak: Variant = {
  name: 'rule',
  expected: 'In a Tiebreaker Game, Time Control discards all Metal Energy and adds the top two cards of Bob\'s deck to his Prize cards, giving Ann fewer remaining Prizes than Bob, so Ann wins.',
  run: t => {
    const g = driven(CARDS)(t, ['Palkia & Dialga LEGEND'], ['Zed'], { a: ['Metal Energy', 'Metal Energy', 'Water Energy'], deck: Array(10).fill('Plain'), bobsDeck: ['Plain', 'Plain', 'Plain'] })
    add(g, 0, ['Prize', 'Prize'], 'Prizes')
    add(g, 1, ['Prize', 'Prize'], 'Prizes')
    setTiebreak(g)
    g.attack('Time Control')
    assert.deepEqual(g.on('Palkia & Dialga LEGEND', 0), ['Water Energy'], 'Time Control discarded all the Metal Energy attached to Palkia & Dialga LEGEND')
    assert.equal(pile(g, 'Prizes', 1).length, 4, 'Time Control added the top two cards of Bob\'s deck to his Prize cards')
    assert.equal(g.data.music?.winner, 0, 'Ann now has fewer remaining Prizes than Bob and wins the Tiebreaker Game')
    assert.ok(logs(g).some(l => /wins the game/.test(l)), 'Ann wins the game')
  },
}

/** The hand-built fixture loads its decks after setup, so the first draw step may have recorded a deck-out winner; clear that artifact. */
const clearWinner = (g: G) => { if (g.data.music) delete g.data.music.winner }

// --------------------------------------------------------------------------------------------------------------------
// modern/878/a: Attacks / Stinger GX / Gameplay / Knock Outs & Prizes / Win States  [SM6_121, SM6_134, SM6_56, SMA_SV63]
// https://compendium.pokegym.net/ruling/878/
// Q: If I attack with Naganadel GX's "Stinger GX" attack, how would it work if my opponent has received a
//    "Double Prize Loss" or a "Quad Prize Loss" penalty earlier in the game?
// A: For a "Double Prize Loss" you only need to take one more prize from the remaining three to win the
//    game. If your opponent received a "Quad Prize Loss" you win the game because you have less than
//    four prizes remaining. (TPCi Rules Team, 2018-05-03)
// --------------------------------------------------------------------------------------------------------------------
const stingerPenalties: Variant = {
  name: 'rule',
  expected: 'After Stinger GX resets both players to 3 Prize cards, a Double Prize Loss penalty against Bob means Ann wins by taking 1 more Prize (2 remaining), while a Quad Prize Loss penalty makes Ann win immediately because her 3 remaining Prizes are fewer than 4.',
  run: t => {
    const double = driven(CARDS)(t, ['Naganadel GX'], ['Mark', 'Spare'], {
      a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), prizeLoss: { 1: 2 },
    })
    add(double, 0, Array(6).fill('Plain'), 'Prizes')
    add(double, 1, Array(6).fill('Plain'), 'Prizes')
    clearWinner(double)
    double.attack('Stinger GX')
    assert.equal(pile(double, 'Prizes', 0).length, 3, 'Ann has 3 Prize cards after Stinger GX')
    assert.equal(pile(double, 'Prizes', 1).length, 3, 'Bob has 3 Prize cards after Stinger GX')
    assert.equal(pile(double, 'Prizes', 0).length - 2, 1, 'Ann needs only 1 more Prize with the Double Prize Loss penalty')
    assert.equal(double.data.music?.winner, undefined, 'Ann has not won yet with 3 Prizes remaining against a Double Prize Loss penalty')
    if (double.data.turn.seat !== 0) double.pass(double.data.turn.seat!)
    double.attack('Claw')
    answerOut(double, 1)
    assert.equal(pile(double, 'Prizes', 0).length, 2, 'Ann took 1 Prize, leaving 2')
    assert.equal(double.data.music?.winner, 0, 'taking the one more Prize wins the game with the Double Prize Loss penalty')

    const quad = driven(CARDS)(t, ['Naganadel GX'], ['Mark', 'Spare'], {
      a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), prizeLoss: { 1: 4 },
    })
    add(quad, 0, Array(6).fill('Plain'), 'Prizes')
    add(quad, 1, Array(6).fill('Plain'), 'Prizes')
    clearWinner(quad)
    quad.attack('Stinger GX')
    assert.equal(pile(quad, 'Prizes', 0).length, 3, 'Ann has 3 Prize cards after Stinger GX')
    assert.equal(quad.data.music?.winner, 0, 'with a Quad Prize Loss penalty Ann wins immediately because she has fewer than 4 Prizes remaining')
    assert.ok(logs(quad).some(l => /Prize Loss penalties/.test(l)), 'the log says the Prize Loss penalties won the game')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/879/a: Attacks / Stinger GX / Gameplay / Knock Outs & Prizes / Win States  [SM6_121, SM6_134, SM6_56, SMA_SV63]
// https://compendium.pokegym.net/ruling/879/
// Q: What if both players have received a "Quad Prize Loss" or 2 "Double Prize Loss" penalties and one of
//    the players uses Naganadel GX's "Stinger GX" attack?
// A: In that situation both players win at the same time. Play a Tiebreaker game to decide the outcome.
//    (TPCi Rules Team, 2018-05-03; 2026-03-12)
// --------------------------------------------------------------------------------------------------------------------
const stingerBothPenalties: Variant = {
  name: 'rule',
  expected: 'When both players have received a Quad Prize Loss penalty (or two Double Prize Loss penalties, 4 Prizes each), Stinger GX resets both to 3 Prizes, both players satisfy the penalty win condition at once, and the game goes to a Tiebreaker Game with no single winner.',
  run: t => {
    // A Quad Prize Loss and two Double Prize Loss penalties each reduce the Prizes needed to win by 4.
    const g = driven(CARDS)(t, ['Naganadel GX'], ['Mark', 'Spare'], {
      a: ['Fire Energy', 'Fire Energy', 'Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), prizeLoss: { 0: 4, 1: 4 },
    })
    add(g, 0, Array(6).fill('Plain'), 'Prizes')
    add(g, 1, Array(6).fill('Plain'), 'Prizes')
    clearWinner(g)
    g.attack('Stinger GX')
    assert.equal(pile(g, 'Prizes', 0).length, 3, 'Ann has 3 Prize cards after Stinger GX')
    assert.equal(pile(g, 'Prizes', 1).length, 3, 'Bob has 3 Prize cards after Stinger GX')
    assert.equal(g.data.music?.winner, undefined, 'both players win at the same time, so there is no single winner')
    assert.ok(tiebreakState(g), 'the simultaneous penalty wins send the game to a Tiebreaker Game')
    assert.ok(logs(g).some(l => /Tiebreaker Game/.test(l)), 'the log says the game goes to a Tiebreaker Game')
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/880/a: Gameplay / Knock Outs & Prizes / Win States
// https://compendium.pokegym.net/ruling/880/
// Q: Can I decline to take the benefit of a "Double Prize Loss" or a "Quad Prize Loss" penalty given to my opponent?
// A: No, it simply changes the number of prizes needed to be taken to achieve a win condition. You and your
//    opponent MUST sign any required Prize Card Penalty Slips, keep track of the new number of remaining
//    prizes needed to win, and anything else necessary to implement the penalty. (TPCi Rules Team, 2018-04-26)
// --------------------------------------------------------------------------------------------------------------------
const prizeLossCannotDecline: Variant = {
  name: 'rule',
  expected: "The opponent's Double or Quad Prize Loss penalty benefit is mandatory: Ann is never asked whether to decline it, and taking the reduced number of Prizes needed to win ends the game at once.",
  run: t => {
    for (const { prizeLoss, prizes } of [{ prizeLoss: 2, prizes: 3 }, { prizeLoss: 4, prizes: 5 }]) {
      const g = driven(CARDS)(t, ['Naganadel GX'], ['Mark', 'Spare'], {
        a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), prizeLoss: { 1: prizeLoss },
      })
      add(g, 0, Array(prizes).fill('Plain'), 'Prizes')
      // With the penalty Ann needs only one more Prize from the Prizes remaining.
      g.attack('Claw')
      answerOut(g, 1)
      assert.equal(g.q(g.a) ?? null, null, 'Ann is not offered a choice to decline the penalty benefit')
      assert.equal(pile(g, 'Prizes', 0).length, prizes - 1, 'Ann took 1 Prize, reaching the adjusted remaining target')
      assert.equal(g.data.music?.winner, 0, `the ${prizeLoss === 2 ? 'Double' : 'Quad'} Prize Loss benefit applies automatically and Ann wins`)
      assert.ok(logs(g).some(l => /Prize Loss penalties/.test(l)), 'the win is logged as coming from the Prize Loss penalties')
    }
  },
}

// --------------------------------------------------------------------------------------------------------------------
// modern/881/a: Gameplay / Knock Outs & Prizes / Win States
// https://compendium.pokegym.net/ruling/881/
// Q: If my opponent receives two "Double Prize Loss" penalties and I only have four prizes left in a six
//    prize game, what happens?
// A: As soon as the number of prize penalties meets or exceeds the number of remaining prizes needed to
//    win, the game is over. In this situation you win. (TPCi Rules Team, 2018-04-26)
// --------------------------------------------------------------------------------------------------------------------
const prizeLossImmediateWin: Variant = {
  name: 'rule',
  expected: 'With two Double Prize Loss penalties against Bob (4 Prizes), as soon as Ann takes a Prize and falls to 4 Prizes left in a six-Prize game the penalty meets the remaining Prizes needed to win and Ann wins immediately.',
  run: t => {
    const g = driven(CARDS)(t, ['Naganadel GX'], ['Mark', 'Spare'], {
      a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), prizeLoss: { 1: 4 },
    })
    add(g, 0, Array(5).fill('Plain'), 'Prizes') // one Prize already taken from the six
    add(g, 1, Array(6).fill('Plain'), 'Prizes')
    clearWinner(g)
    assert.equal(g.data.music?.winner, undefined, 'Ann has not yet won with 5 Prizes left')
    g.attack('Claw')
    answerOut(g, 1)
    assert.equal(pile(g, 'Prizes', 0).length, 4, 'Ann now has four Prizes left in a six-Prize game')
    assert.equal(g.data.music?.winner, 0, 'the 4 Prizes of penalties meet the 4 remaining Prizes needed to win, so Ann wins')
    assert.ok(logs(g).some(l => /Prize Loss penalties/.test(l)), 'the immediate penalty win is logged')

    // In a Tiebreaker Game, Prize advantage compares remaining Prizes needed (after penalties), not raw pile sizes.
    const tie = driven(CARDS)(t, ['Plain'], ['Zed'], {
      a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'), prizeLoss: { 1: 2 },
    })
    add(tie, 0, Array(6).fill('Plain'), 'Prizes')
    add(tie, 1, Array(6).fill('Plain'), 'Prizes')
    clearWinner(tie)
    setTiebreak(tie)
    tie.attack('Tap')
    assert.equal(tie.data.music?.winner, 0, 'Ann needs 4 Prizes vs Bob\'s 6 in the Tiebreaker Game and wins by Prize advantage')

    // A last Prize taken by a card effect counts as 1 win condition, not an override over 2 win conditions.
    const eff = driven(CARDS)(t, ['Wish'], ['Zed', 'Spare'], {
      a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(eff, 0, ['Plain'], 'Prizes')
    add(eff, 1, ['Plain'], 'Prizes')
    clearWinner(eff)
    eff.attack('Wish')
    assert.equal(eff.data.music?.winner, 1, 'Bob wins 2 win conditions (last Prize + Ann bare) to Ann\'s 1 (effect-taken last Prize)')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/442/a', variants: [fightingFangsVmax] },
  { key: 'modern/467/a', variants: [groupSwimLegend] },
  { key: 'modern/765/a', variants: [summonMinionsCap] },
  { key: 'modern/806/a', variants: [unlimitedHand] },
  { key: 'modern/809/a', variants: [blazerPrizes] },
  { key: 'modern/815/a', variants: [simultaneousKnockOuts] },
  { key: 'modern/883/a', variants: [winConditions] },
  { key: 'modern/885/a', variants: [drawLastThenWin] },
  { key: 'modern/886/a', variants: [wildfireDeckOut] },
  { key: 'modern/889/a', variants: [juniperShortDeck] },
  { key: 'modern/882/a', variants: [selfdestructMagneton] },
  { key: 'modern/884/a', variants: [massDestruction] },
  { key: 'modern/1832/a', variants: [aquaReturnWin] },
  { key: 'modern/245/a', variants: [sixFeetUnderWin] },
  { key: 'modern/626/a', variants: [symbiontTiebreak] },
  { key: 'modern/640/a', variants: [timeControlTiebreak] },
  { key: 'modern/878/a', variants: [stingerPenalties] },
  { key: 'modern/879/a', variants: [stingerBothPenalties] },
  { key: 'modern/880/a', variants: [prizeLossCannotDecline] },
  { key: 'modern/881/a', variants: [prizeLossImmediateWin] },
]

export default scenarios
