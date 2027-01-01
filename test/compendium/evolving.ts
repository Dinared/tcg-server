import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about evolving and devolving.
// Each card below is an invented minimal card with the wording that the ruling is about.

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({
  Stage: 'Basic', HP: '120', Type: 'Fire', 'Retreat Cost': '1', Text, ...more,
})
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })

const WALLY = 'Choose 1 of your Pokemon in play. Search your deck for a card that evolves from that Pokemon and put it onto that Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward.'

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon('[C] Tap: 50 damage.', { HP: '150' }),
  Bench: mon('[C] Tap: 50 damage.', { HP: '150' }),
  Zed: mon('[C] Tap: 50 damage.', { HP: '150' }),
  Fresh: mon('[C] Tap: 50 damage.', { HP: '150' }),
  FreshGrow: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Fresh', HP: '220' }),
  GrowPlain: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Plain', HP: '220' }),
  GrowBench: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Bench', HP: '220' }),
  TopPlain: mon('[C] Tap: 50 damage.', { Stage: 'Stage 2 - GrowPlain', HP: '280' }),
  'Dark Golbat': mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Zubat', HP: '180' }),
  Golbat: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Zubat', HP: '180' }),
  'Dark Crobat': mon('[C] Tap: 50 damage.', { Stage: 'Stage 2 - Dark Golbat', HP: '260' }),
  Crobat: mon('[C] Tap: 50 damage.', { Stage: 'Stage 2 - Golbat', HP: '260' }),
  Zubat: mon('[C] Tap: 10 damage.', { HP: '50' }),
  Dratini: mon('[C] Tap: 10 damage.', { HP: '40' }),
  Dragonair: mon('[C] Tap: 30 damage.', { Stage: 'Stage 1 - Dratini', HP: '160' }),
  SkilledBasic: mon('Ability: Single Draw. Once during your turn, you may draw a card. | [C] Tap: 10 damage.', { HP: '120' }),
  SkilledEvo: mon('[C] Tap: 30 damage.', { Stage: 'Stage 1 - SkilledBasic', HP: '220' }),
  Greninja: mon("Ability: Water Shuriken. Once during your turn, you may put 3 damage counters on 1 of your opponent's Pokemon. | [C] Tap: 10 damage.", { HP: '130' }),
  'Greninja BREAK': mon("Greninja BREAK retains the attacks, Abilities, Weakness, Resistance, and Retreat Cost of its previous Evolution. | Ability: Giant Water Shuriken. Once during your turn, you may put 6 damage counters on 1 of your opponent's Pokemon.", { Stage: 'Break - Greninja', HP: '170' }),
  Cleffa: mon('[C] Grasping Draw: Draw cards until you have 7 cards in your hand.', { Stage: 'Basic', HP: '30', Type: 'Psychic', 'Retreat Cost': '0' }),
  Clefairy: mon('[C] Tap: 10 damage.', { Stage: 'Basic', HP: '80', Type: 'Psychic' }),
  ClefairyEvo: mon('[C] Tap: 20 damage.', { Stage: 'Stage 1 - Cleffa', HP: '110', Type: 'Psychic' }),
  Magikarp: mon('[W][W][W] Rapid Evolution: Search your deck for a card that evolves from this Pokemon and put it onto this Pokemon. (This counts as evolving this Pokemon.) Shuffle your deck afterward.', { HP: '30', Type: 'Water' }),
  Gyarados: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Magikarp', HP: '200', Type: 'Water' }),
  Lunar: mon('[C] Lunar Power: Choose 1 of your Pokemon in play. Search your deck for a card that evolves from that Pokemon and put it onto that Pokemon. (This counts as evolving that Pokemon.) Shuffle your deck afterward.', { HP: '100', Type: 'Colorless' }),
  Aerodactyl: mon('Poke-Power: Prehistoric Power. No more Evolution cards can be played.', { HP: '100', Type: 'Fighting' }),
  Wally: item(WALLY),
  WallyFirst: item(WALLY + " You can't use this card during your first turn."),
  'Fire Energy': { Stage: 'Energy' },
  'Water Energy': { Stage: 'Energy' },
}

// ---- modern/1132/a -------------------------------------------------------------------------------------------------
// Modern ruling 1132: https://compendium.pokegym.net/ruling/1132/
// Q: What does "This counts as evolving that Pokemon" mean, in game terms?
// A: It counts towards the one evolution per turn for that Pokemon and removes Special Conditions on that Pokemon.
// Printings: Rare Candy and other evolution Trainers, e.g. BW10_105, SWSH1_180.
const countsAsEvolving: Variant = {
  name: 'rule',
  expected: 'An effect that says it counts as evolving a Pokemon removes its Special Conditions, and that Pokemon cannot then evolve normally in the same turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Wally', 'TopPlain'], deck: ['GrowPlain', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const plain = g.card('Plain')!
    plain.counters.blue = 1
    plain.counters.red = 1
    plain.turn = 3
    g.play('Wally')
    const q = g.q(g.a)
    assert.ok(q?.cards, 'the Wally effect asks for the Evolution card in the deck')
    const grow = q!.cards.find(c => c.ok && c.front.name === 'GrowPlain')
    assert.ok(grow, 'GrowPlain can be searched from the deck')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [grow.id] })
    assert.equal(g.q(g.a) ?? null, null, 'no further question is needed')
    assert.equal(g.slot('GrowPlain'), 'active', 'the Basic Pokemon was evolved by the effect')
    const evolved = g.card('GrowPlain')!
    assert.equal(evolved.counters.blue, undefined, 'the Special Condition is removed by evolving')
    assert.equal(evolved.counters.red, undefined, 'the other Special Condition is removed too')
    assert.equal(evolved.turn, 0, 'the Pokemon no longer has a Special Condition such as Confused')

    // Counts towards the one evolution per turn: it cannot now be evolved normally this turn.
    const top = g.a.hand().find(c => c.front.name === 'TopPlain')!
    g.a.got = []
    g.a.do({ do: 'evolve', id: top.id, on: g.card('GrowPlain')!.id })
    assert.match(g.notices(g.a).at(-1) ?? '', /GrowPlain came into play this turn/, 'the normal evolution is refused afterward')
    assert.ok(g.a.hand().some(c => c.id === top.id), 'TopPlain stays in hand')
    assert.equal(g.slot('GrowPlain'), 'active', 'GrowPlain is still the Active Pokemon')
  },
}

// ---- modern/1866/a -------------------------------------------------------------------------------------------------
// Modern ruling 1866: https://compendium.pokegym.net/ruling/1866/
// Q: Can I evolve the Cleffa from Obsidian Flames into Clefairy?
// A: No. Cleffa doesn't say that it can evolve into Clefairy, and Clefairy doesn't say that it evolves from Cleffa.
// Printing: SV3_80 (Cleffa, Basic) and the Obsidian Flames Clefairy is a Basic Pokemon too.
const cleffaBasic: Variant = {
  name: 'rule',
  expected: 'A Basic Clefairy is not a legal evolution of Cleffa, while a Stage 1 Clefairy that says it evolves from Cleffa is offered and can evolve it.',
  run: t => {
    const g = driven(CARDS)(t, ['Cleffa'], ['Zed'], { hand: ['Clefairy', 'ClefairyEvo'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const cleffa = g.card('Cleffa')!
    assert.equal(g.slot('Cleffa'), 'active', 'Cleffa is in play')
    assert.equal(g.data.turn.n, 3, 'it is past the first turn')
    const basicClefairy = g.a.hand().find(c => c.front.name === 'Clefairy')!
    const ways = g.game.availability(0).options[basicClefairy.id]?.play ?? []
    assert.ok(ways.length > 0, 'the Basic Clefairy is playable in some way')
    assert.ok(!ways.some(w => JSON.stringify(w).includes('"evolve"') || w.label?.startsWith('Evolve')), 'the Basic Clefairy is not offered to evolve Cleffa')

    // Control: a Stage 1 Clefairy that says it evolves from Cleffa is offered and evolves it.
    const stage1 = g.a.hand().find(c => c.front.name === 'ClefairyEvo')!
    const ways2 = g.game.availability(0).options[stage1.id]?.play ?? []
    assert.ok(ways2.some(w => JSON.stringify(w).includes('"evolve"')), 'the Stage 1 Clefairy is offered as an evolution of Cleffa')
    g.a.do({ do: 'evolve', id: stage1.id, on: cleffa.id })
    assert.equal(g.slot('ClefairyEvo'), 'active', 'ClefairyEvo evolved Cleffa')
    assert.equal(g.data.table.find(c => c.id === cleffa.id)?.under, true, 'Cleffa lies under it')
  },
}

// ---- modern/793/a -------------------------------------------------------------------------------------------------
// Modern ruling 793: https://compendium.pokegym.net/ruling/793/
// Q: In the Team Rocket set does a Stage 2 Dark Pokemon have to evolve from a Dark Pokemon or can I put it on a plain one?
// A: It has to evolve from a Dark Stage 1 Pokemon (unless you use Breeder of course).
const darkStage2: Variant = {
  name: 'rule',
  expected: 'Dark Crobat, which evolves from Dark Golbat, cannot be put onto a plain Golbat, while it can evolve a Dark Golbat.',
  run: t => {
    const plain = driven(CARDS)(t, ['Golbat'], ['Zed'], { hand: ['Dark Crobat'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const golbat = plain.card('Golbat')!
    const crobat = plain.a.hand().find(c => c.front.name === 'Dark Crobat')!
    plain.a.got = []
    plain.a.do({ do: 'evolve', id: crobat.id, on: golbat.id })
    assert.match(plain.notices(plain.a).at(-1) ?? '', /Dark Crobat evolves from Dark Golbat, not from Golbat/, 'the plain Stage 1 refuses the Dark Stage 2')
    assert.ok(plain.a.hand().some(c => c.id === crobat.id), 'Dark Crobat stays in hand')
    assert.equal(plain.slot('Golbat'), 'active', 'Golbat is still the Active Pokemon')

    const dark = driven(CARDS)(t, ['Dark Golbat'], ['Zed'], { hand: ['Dark Crobat'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const darkGolbat = dark.card('Dark Golbat')!
    const crobat2 = dark.a.hand().find(c => c.front.name === 'Dark Crobat')!
    dark.a.do({ do: 'evolve', id: crobat2.id, on: darkGolbat.id })
    assert.deepEqual(dark.notices(dark.a), [], 'the Dark Stage 1 accepts the Dark Stage 2')
    assert.equal(dark.slot('Dark Crobat'), 'active', 'Dark Crobat is now Active')
    assert.equal(dark.data.table.find(c => c.id === darkGolbat.id)?.under, true, 'Dark Golbat lies under it')
  },
}

// ---- modern/794/a -------------------------------------------------------------------------------------------------
// Modern ruling 794: https://compendium.pokegym.net/ruling/794/
// Q: Can I evolve a Dratini from the rocket set into a Dragonair from the first set of Pokemon?
// A: Yes.
const dratiniDragonair: Variant = {
  name: 'rule',
  expected: 'A Team Rocket Dratini can evolve into a Base Set Dragonair that says it evolves from Dratini.',
  run: t => {
    const g = driven(CARDS)(t, ['Dratini'], ['Zed'], { hand: ['Dragonair'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const dratini = g.card('Dratini')!
    const dragonair = g.a.hand().find(c => c.front.name === 'Dragonair')!
    g.a.do({ do: 'evolve', id: dragonair.id, on: dratini.id })
    assert.deepEqual(g.notices(g.a), [], 'the evolution is allowed')
    assert.equal(g.slot('Dragonair'), 'active', 'Dragonair is now the Active Pokemon')
    assert.equal(g.data.table.find(c => c.id === dratini.id)?.under, true, 'Dratini lies under it')
    assert.ok(!g.a.hand().some(c => c.id === dragonair.id), 'Dragonair left the hand')
  },
}

// ---- modern/796/a -------------------------------------------------------------------------------------------------
// Modern ruling 796: https://compendium.pokegym.net/ruling/796/
// Q: Can I still use the abilities of the Basic Pokemon after I've evolved it?
// A: No.
const evolvedBasicAbility: Variant = {
  name: 'rule',
  expected: 'After SkilledBasic evolves into SkilledEvo, the Ability of the underlying Basic Pokemon is not offered and cannot be used, while before evolving it draws a card.',
  run: t => {
    const g = driven(CARDS)(t, ['SkilledBasic'], ['Zed'], { hand: ['SkilledEvo'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const basic = g.card('SkilledBasic')!
    // Control: before evolving, the Basic Pokemon's Ability works.
    assert.ok((g.game.availability(0).options[basic.id]?.activate ?? []).length > 0, 'the Basic Ability is offered before evolving')
    const handBefore = g.a.hand().length
    g.a.do({ do: 'ability', id: basic.id })
    let q = g.q(g.a)
    if (q?.choices?.some(c => c.port === 'power')) g.a.do({ do: 'answer', step: q.step, port: 'power', value: q.choices.find(c => c.port === 'power')!.value })
    assert.equal(g.a.hand().length, handBefore + 1, 'the Basic Ability drew a card before evolving')

    const evo = g.a.hand().find(c => c.front.name === 'SkilledEvo')!
    g.a.do({ do: 'evolve', id: evo.id, on: basic.id })
    assert.equal(g.slot('SkilledEvo'), 'active', 'SkilledEvo is now Active')
    assert.equal((g.game.availability(0).options[g.card('SkilledEvo')!.id]?.activate ?? []).length, 0, 'the evolved Pokemon has no Ability to use')
    assert.equal(g.game.availability(0).options[basic.id], undefined, 'the underlying Basic Pokemon is not offered at all')
    // Trying to use the underlying Basic's Ability does nothing.
    g.a.got = []
    const handAfter = g.a.hand().length
    g.a.do({ do: 'ability', id: basic.id })
    assert.equal(g.q(g.a) ?? null, null, 'no Ability question is asked for the underlying Basic Pokemon')
    assert.equal(g.a.hand().length, handAfter, 'no card was drawn')
  },
}

// ---- modern/797/a -------------------------------------------------------------------------------------------------
// Modern ruling 797: https://compendium.pokegym.net/ruling/797/
// Q: How do I evolve a Pokemon?
// A: Play the evolved version on top of the unevolved version; you have to have the unevolved version on the table and the evolved version in your hand. You can evolve an Active or a Benched Pokemon.
const evolveActiveOrBench: Variant = {
  name: 'rule',
  expected: 'A Pokemon in the Active Spot and a Benched Pokemon can both be evolved by putting the matching evolved version from the hand on top of each.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Bench'], ['Zed'], { hand: ['GrowPlain', 'GrowBench'], deck: Array(10).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const plain = g.card('Plain')!, bench = g.card('Bench')!
    assert.equal(g.slot('Plain'), 'active', 'Plain starts Active')
    assert.equal(g.slot('Bench'), 'bench', 'Bench starts on the Bench')
    const growPlain = g.a.hand().find(c => c.front.name === 'GrowPlain')!
    const growBench = g.a.hand().find(c => c.front.name === 'GrowBench')!
    g.a.do({ do: 'evolve', id: growPlain.id, on: plain.id })
    g.a.do({ do: 'evolve', id: growBench.id, on: bench.id })
    assert.deepEqual(g.notices(g.a), [], 'both evolutions are legal')
    assert.equal(g.slot('GrowPlain'), 'active', 'the Active Pokemon evolved')
    assert.equal(g.slot('GrowBench'), 'bench', 'the Benched Pokemon evolved')
    assert.equal(g.data.table.find(c => c.id === plain.id)?.under, true, 'Plain lies under GrowPlain')
    assert.equal(g.data.table.find(c => c.id === bench.id)?.under, true, 'Bench lies under GrowBench')
    assert.equal(g.a.hand().length, 0, 'both evolved versions left the hand')
  },
}

// ---- modern/798/a -------------------------------------------------------------------------------------------------
// Modern ruling 798: https://compendium.pokegym.net/ruling/798/
// Q: If I use Greninja's "Water Shuriken" ability first and then evolve to Greninja BREAK on the same turn, would I be
// able to use its "Water Shuriken" ability again? A: No, you cannot. Even though Greninja evolved into Greninja BREAK
// and retains the Abilities of its previous evolution, it still remembers that it has already used up its once-per-turn
// Water Shuriken ability for that turn.
const retainedAbilityUsed: Variant = {
  name: 'rule',
  expected: 'After Water Shuriken is used and Greninja evolves into Greninja BREAK, the retained Water Shuriken is not offered again that turn while BREAK\'s own Giant Water Shuriken is still available.',
  run: t => {
    const g = driven(CARDS)(t, ['Greninja'], ['Zed'], { hand: ['Greninja BREAK'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const greninja = g.card('Greninja')!
    g.a.do({ do: 'ability', id: greninja.id })
    g.settle()
    assert.equal(g.harm('Zed', 1), 30, 'Water Shuriken put 3 damage counters on the opponent\'s Active Pokemon')

    const evo = g.a.hand().find(c => c.front.name === 'Greninja BREAK')!
    g.a.do({ do: 'evolve', id: evo.id, on: greninja.id })
    assert.equal(g.slot('Greninja BREAK'), 'active', 'Greninja evolved into Greninja BREAK')
    const offered = g.game.availability(0).options[g.card('Greninja BREAK')!.id]?.activate?.map(o => o.label) ?? []
    assert.ok(offered.includes('Giant Water Shuriken'), 'Greninja BREAK\'s own Giant Water Shuriken is offered')
    assert.ok(!offered.includes('Water Shuriken'), 'the retained once-per-turn Water Shuriken is not offered again this turn')
  },
}

// ---- modern/799/a -------------------------------------------------------------------------------------------------
// Modern ruling 799: https://compendium.pokegym.net/ruling/799/
// Q: Does that mean that if I had played TR Magikarp down on the first turn of the game, I could evolve him
// (I know that this is not possible, i.e., I cannot get 3 [W] Energy on Magikarp but if we ignore this limitation)...
// would it be possible since Rapid Evolution ignores the normal evolution rule? A: Yes, *if* you could get three water energy.
const rapidEvolutionFirstTurn: Variant = {
  name: 'rule',
  expected: 'On the first turn, an attack that searches the deck for a card that evolves from this Pokemon and puts it onto it, counting as evolving, can still evolve it, while an ordinary evolution from the hand is refused that turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Magikarp'], ['Zed'], { a: ['Water Energy', 'Water Energy', 'Water Energy'], deck: ['Gyarados', 'Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    g.data.turn.n = 1
    const magikarp = g.card('Magikarp')!
    g.attack('Rapid Evolution')
    const q = g.q(g.a)
    assert.ok(q?.cards, 'Rapid Evolution asks for the Evolution card in the deck')
    const gyarados = q!.cards.find(c => c.ok && c.front.name === 'Gyarados')
    assert.ok(gyarados, 'Gyarados can be searched')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [gyarados.id] })
    assert.equal(g.q(g.a) ?? null, null, 'the attack finishes without another question')
    assert.equal(g.slot('Gyarados'), 'active', 'Gyarados evolved Magikarp from the deck on the first turn')
    assert.equal(g.data.table.find(c => c.id === magikarp.id)?.under, true, 'Magikarp lies under Gyarados')

    // Control: an ordinary evolution from the hand is still not allowed in the first turn.
    const h = driven(CARDS)(t, ['Magikarp'], ['Zed'], { hand: ['Gyarados'], deck: ['Zed', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    h.data.turn.n = 1
    const gy = h.a.hand().find(c => c.front.name === 'Gyarados')!
    h.a.got = []
    h.a.do({ do: 'evolve', id: gy.id, on: h.card('Magikarp')!.id })
    assert.match(h.notices(h.a).at(-1) ?? '', /Nothing can evolve in your first turn/, 'a normal evolution is refused in the first turn')
    assert.ok(h.a.hand().some(c => c.id === gy.id), 'Gyarados stays in hand')
    assert.equal(h.slot('Magikarp'), 'active', 'Magikarp is still Active')
  },
}

// ---- modern/800/a -------------------------------------------------------------------------------------------------
// Modern ruling 800: https://compendium.pokegym.net/ruling/800/
// A guiding rule for evolving Pokemon... If it's not in play at the start of that player's turn, it can't be
// evolved normally. And effects that say "this counts as evolving the Pokemon" count against being able to
// evolve a Pokemon normally afterward. So, you can use Wally's Training after evolving normally, but you
// can't use Wally's Training then evolve.
const evolutionTiming: Variant = {
  name: 'rule',
  expected: 'A Basic played this turn cannot evolve normally; after evolving normally an effect that counts as evolving can evolve it again, but after that effect a normal evolution is refused.',
  run: t => {
    // A Basic played this turn cannot be evolved normally.
    const fresh = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Fresh', 'FreshGrow'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    fresh.bench('Fresh')
    const freshGrow = fresh.a.hand().find(c => c.front.name === 'FreshGrow')!
    fresh.a.got = []
    fresh.a.do({ do: 'evolve', id: freshGrow.id, on: fresh.card('Fresh')!.id })
    assert.match(fresh.notices(fresh.a).at(-1) ?? '', /Fresh came into play this turn/, 'the Basic played this turn cannot evolve normally')
    assert.ok(fresh.a.hand().some(c => c.id === freshGrow.id), 'FreshGrow stays in hand')

    // Normal evolution first, then the Wally effect is still allowed.
    const after = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['GrowPlain', 'Wally'], deck: ['TopPlain', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const grow = after.a.hand().find(c => c.front.name === 'GrowPlain')!
    after.a.do({ do: 'evolve', id: grow.id, on: after.card('Plain')!.id })
    assert.equal(after.slot('GrowPlain'), 'active', 'Plain evolved normally')
    after.play('Wally')
    const q = after.q(after.a)
    assert.ok(q?.cards, 'Wally asks for the Evolution card in the deck')
    const top = q!.cards.find(c => c.ok && c.front.name === 'TopPlain')
    assert.ok(top, 'TopPlain can be searched')
    after.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [top.id] })
    assert.equal(after.slot('TopPlain'), 'active', 'the Wally effect evolved GrowPlain afterward')

    // The Wally effect first, then a normal evolution is refused.
    const before = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Wally', 'TopPlain'], deck: ['GrowPlain', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    before.play('Wally')
    const qb = before.q(before.a)
    const grow2 = qb!.cards!.find(c => c.ok && c.front.name === 'GrowPlain')!
    before.a.do({ do: 'answer', step: qb!.step, port: 'pick', ids: [grow2.id] })
    assert.equal(before.slot('GrowPlain'), 'active', 'the Wally effect evolved Plain')
    const top2 = before.a.hand().find(c => c.front.name === 'TopPlain')!
    before.a.got = []
    before.a.do({ do: 'evolve', id: top2.id, on: before.card('GrowPlain')!.id })
    assert.match(before.notices(before.a).at(-1) ?? '', /GrowPlain came into play this turn/, 'the normal evolution is refused after the effect')
    assert.ok(before.a.hand().some(c => c.id === top2.id), 'TopPlain stays in hand')
  },
}

// ---- modern/801/a -------------------------------------------------------------------------------------------------
// Modern ruling 801: https://compendium.pokegym.net/ruling/801/
// Certain attacks & powers (like Erika's Clefairy's Lunar Power attack, Koga's Kakuna's Emerge Pokemon Power, or
// TR Magikarp's Rapid Evolution attack), can break the standard "can't evolve turn 1 or the turn it was played" rule.
// ... Since these attacks and powers have you take a card from your deck and place it, they are NOT stopped by the
// standard evolution limits. ... Aerodactyl's Pokemon Power "Prehistoric Power" says No more Evolution cards can be
// played. The above attacks and powers would NOT be affected by this as those cards are not "played" (from hand).
const lunarPower: Variant = {
  name: 'rule',
  expected: 'An attack that searches the deck for an Evolution card and puts it onto a Benched Pokemon just played this turn can do so even on the first turn and with Prehistoric Power in play, while a normal evolution from the hand is refused with Prehistoric Power in play, on the first turn and on a later turn, and is allowed on that later turn without Prehistoric Power.',
  run: t => {
    const g = driven(CARDS)(t, ['Lunar', 'Aerodactyl'], ['Zed'], { a: ['Fire Energy'], hand: ['Magikarp'], deck: ['Gyarados', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    g.data.turn.n = 1
    g.bench('Magikarp')
    const magikarp = g.card('Magikarp')!
    assert.equal(g.slot('Magikarp'), 'bench', 'Magikarp was put onto the Bench this turn')
    g.attack('Lunar Power')
    let q = g.q(g.a)
    assert.ok(q?.cards, 'Lunar Power asks which of your Pokemon to evolve')
    const target = q!.cards.find(c => c.ok && c.front.name === 'Magikarp')
    assert.ok(target, 'the freshly played Benched Magikarp can be chosen despite Prehistoric Power and the first turn')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [target.id] })
    q = g.q(g.a)
    assert.ok(q?.cards, 'Lunar Power asks for the Evolution card in the deck')
    const gyarados = q!.cards.find(c => c.ok && c.front.name === 'Gyarados')
    assert.ok(gyarados, 'Gyarados can be searched from the deck')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [gyarados.id] })
    assert.equal(g.q(g.a) ?? null, null, 'the attack finishes')
    assert.equal(g.slot('Gyarados'), 'bench', 'Gyarados evolved the Benched Magikarp')
    assert.equal(g.data.table.find(c => c.id === magikarp.id)?.under, true, 'Magikarp lies under Gyarados')

    // Control: with Prehistoric Power in play and the first turn, a normal evolution from the hand is refused.
    const h = driven(CARDS)(t, ['Lunar', 'Aerodactyl'], ['Zed'], { hand: ['Magikarp', 'Gyarados'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    h.data.turn.n = 1
    h.bench('Magikarp')
    const gy = h.a.hand().find(c => c.front.name === 'Gyarados')!
    h.a.got = []
    h.a.do({ do: 'evolve', id: gy.id, on: h.card('Magikarp')!.id })
    assert.match(h.notices(h.a).at(-1) ?? '', /Aerodactyl keeps you from playing Gyarados/, 'the normal evolution is refused on the first turn')
    assert.ok(h.a.hand().some(c => c.id === gy.id), 'Gyarados stays in hand')
    assert.equal(h.slot('Magikarp'), 'bench', 'Magikarp did not evolve')

    // Later turn, Prehistoric Power in play: Magikarp has been in play since setup, so a normal evolution from hand is refused.
    const later = driven(CARDS)(t, ['Lunar', 'Aerodactyl', 'Magikarp'], ['Zed'], { hand: ['Gyarados'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const laterGy = later.a.hand().find(c => c.front.name === 'Gyarados')!
    later.a.got = []
    later.a.do({ do: 'evolve', id: laterGy.id, on: later.card('Magikarp')!.id })
    assert.match(later.notices(later.a).at(-1) ?? '', /Aerodactyl keeps you from playing Gyarados/, 'with Prehistoric Power in play a normal evolution from hand is refused')
    assert.ok(later.a.hand().some(c => c.id === laterGy.id), 'Gyarados stays in hand on a later turn with Prehistoric Power')
    assert.equal(later.slot('Magikarp'), 'bench', 'Magikarp did not evolve on a later turn')

    // Control: the same later-turn setup without Prehistoric Power lets that normal evolution from hand go through.
    const free = driven(CARDS)(t, ['Lunar', 'Magikarp'], ['Zed'], { hand: ['Gyarados'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const freeGy = free.a.hand().find(c => c.front.name === 'Gyarados')!
    free.a.got = []
    free.a.do({ do: 'evolve', id: freeGy.id, on: free.card('Magikarp')!.id })
    assert.equal(free.slot('Gyarados'), 'bench', 'without Prehistoric Power the normal evolution from hand is allowed on a later turn')
    assert.ok(!free.a.hand().some(c => c.id === freeGy.id), 'Gyarados left the hand')
  },
}

// ---- modern/802/a -------------------------------------------------------------------------------------------------
// Modern ruling 802: https://compendium.pokegym.net/ruling/802/
// Dark Pokemon evolve from Basic Pokemon. Once you evolve a Basic Pokemon into a Dark Stage 1 Pokemon, it CANNOT
// evolve into a non-Dark Stage 2 Pokemon, only a Dark Stage 2.
const darkPath: Variant = {
  name: 'rule',
  expected: 'After Basic Zubat is a Dark Stage 1 Dark Golbat, it cannot evolve into the non-Dark Stage 2 Crobat, while the Dark Stage 2 Dark Crobat can evolve it.',
  run: t => {
    const g = driven(CARDS)(t, ['Zubat'], ['Zed'], { hand: ['Dark Golbat', 'Crobat'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const zubat = g.card('Zubat')!
    const darkGolbat = g.a.hand().find(c => c.front.name === 'Dark Golbat')!
    g.a.do({ do: 'evolve', id: darkGolbat.id, on: zubat.id })
    assert.equal(g.slot('Dark Golbat'), 'active', 'Zubat evolved into the Dark Stage 1 Dark Golbat')
    const crobat = g.a.hand().find(c => c.front.name === 'Crobat')!
    g.a.got = []
    g.a.do({ do: 'evolve', id: crobat.id, on: g.card('Dark Golbat')!.id })
    assert.match(g.notices(g.a).at(-1) ?? '', /Crobat evolves from Golbat, not from Dark Golbat/, 'the non-Dark Stage 2 is refused')
    assert.ok(g.a.hand().some(c => c.id === crobat.id), 'Crobat stays in hand')
    assert.equal(g.slot('Dark Golbat'), 'active', 'Dark Golbat is still the Active Pokemon')

    // Control: a Dark Stage 2 that evolves from Dark Golbat evolves it.
    const h = driven(CARDS)(t, ['Dark Golbat'], ['Zed'], { hand: ['Dark Crobat'], deck: Array(8).fill('Zed'), bobsDeck: Array(10).fill('Zed') })
    const darkGolbat2 = h.card('Dark Golbat')!
    const darkCrobat = h.a.hand().find(c => c.front.name === 'Dark Crobat')!
    h.a.do({ do: 'evolve', id: darkCrobat.id, on: darkGolbat2.id })
    assert.deepEqual(h.notices(h.a), [], 'Dark Crobat can evolve Dark Golbat')
    assert.equal(h.slot('Dark Crobat'), 'active', 'Dark Crobat is now Active')
  },
}

// ---- modern/803/a -------------------------------------------------------------------------------------------------
// Modern ruling 803: https://compendium.pokegym.net/ruling/803/
// Evolution effects may take place on the first turn of the game, unless specifically stated on the card. This will
// affect Trainer cards, Poke-Powers, and effects of attacks. ... The correct usage is the card would have to
// specifically state "This may not be used on the first turn of the game."
const firstTurnEvolutionEffect: Variant = {
  name: 'rule',
  expected: 'On the first turn, an evolution Trainer without a first-turn restriction can be played and evolves a Pokemon from the deck, while the same Trainer with "You can\'t use this card during your first turn" is not playable until a later turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['Wally'], deck: ['GrowPlain', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    g.data.turn.n = 1
    const wally = g.a.hand().find(c => c.front.name === 'Wally')!
    assert.ok(wally.id in g.game.playable(0), 'the evolution effect is playable on the first turn')
    g.play('Wally')
    const q = g.q(g.a)
    assert.ok(q?.cards, 'Wally asks for the Evolution card in the deck')
    const grow = q!.cards.find(c => c.ok && c.front.name === 'GrowPlain')
    assert.ok(grow, 'GrowPlain can be searched')
    g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [grow.id] })
    assert.equal(g.slot('GrowPlain'), 'active', 'the first-turn evolution effect evolved Plain')

    // The same effect with an explicit first-turn restriction is not playable on the first turn.
    const blocked = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['WallyFirst'], deck: ['GrowPlain', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    blocked.data.turn.n = 1
    const first = blocked.a.hand().find(c => c.front.name === 'WallyFirst')!
    assert.ok(!(first.id in blocked.game.playable(0)), 'WallyFirst is not playable on the first turn')
    assert.equal(blocked.game.availability(0).options[first.id], undefined, 'the restricted Trainer offers no play action')
    assert.equal(blocked.slot('Plain'), 'active', 'nothing evolved')

    // Control: on a later turn the restricted Trainer is playable and resolves.
    const later = driven(CARDS)(t, ['Plain'], ['Zed'], { hand: ['WallyFirst'], deck: ['GrowPlain', 'Zed'], bobsDeck: ['Zed', 'Zed'] })
    const first2 = later.a.hand().find(c => c.front.name === 'WallyFirst')!
    assert.ok(first2.id in later.game.playable(0), 'WallyFirst is playable past the first turn')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/1132/a', variants: [countsAsEvolving] },
  { key: 'modern/1866/a', variants: [cleffaBasic] },
  { key: 'modern/793/a', variants: [darkStage2] },
  { key: 'modern/794/a', variants: [dratiniDragonair] },
  { key: 'modern/796/a', variants: [evolvedBasicAbility] },
  { key: 'modern/797/a', variants: [evolveActiveOrBench] },
  { key: 'modern/798/a', variants: [retainedAbilityUsed] },
  { key: 'modern/799/a', variants: [rapidEvolutionFirstTurn] },
  { key: 'modern/800/a', variants: [evolutionTiming] },
  { key: 'modern/801/a', variants: [lunarPower] },
  { key: 'modern/802/a', variants: [darkPath] },
  { key: 'modern/803/a', variants: [firstTurnEvolutionEffect] },
]

export default scenarios
