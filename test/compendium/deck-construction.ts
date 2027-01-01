import assert from 'node:assert/strict'
import { canonicalText } from '../../plugins/pokemon/canonical.ts'
import { validatePokemonDeck } from '../../plugins/pokemon/deck.ts'
import { driven } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about deck construction: copy limits, the Basic Pokemon minimum,
// special Energy, Prism Star, LEGEND and V-UNION names, and team restrictions.
// The production validator is pure and runs directly on the invented cards below.

const mon = (more: Record<string, string> = {}) => ({
  Stage: 'Basic', HP: '120', Type: 'Colorless', 'Retreat Cost': '1', Text: '[C] Tap: 10 damage.', ...more,
})
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })

const CARDS: Record<string, Record<string, string>> = {
  Basic: mon(),
  'Fire Energy': { Stage: 'Energy' },
  'Double Colorless Energy': { Stage: 'Energy - Special', Text: "Provides [C][C] energy. Doesn't count as a basic Energy card." },
  'Metal Energy': { Stage: 'Energy - Special', Text: 'Damage done to the Pokemon Metal Energy is attached to is reduced by 10.' },
  'Darkness Energy': { Stage: 'Energy - Special', Text: "If the Pokemon Darkness Energy is attached to damages the Defending Pokemon, the attack does 10 more damage." },

  // 772 / 773: Electabuzz ex (written Electabuzz-EX in the ruling) is a separate name,
  // while Electivire LV.X shares Electivire's name.
  Electabuzz: mon(),
  'Electabuzz ex': mon({ Stage: 'Basic (ex)' }),
  Electivire: mon({ Stage: 'Stage 1 - Electabuzz', HP: '140' }),
  'Electivire LV.X': mon({ Stage: 'Level-Up - Electivire', HP: '120' }),

  // 775: Forme is part of the name.
  'Deoxys Attack Forme': mon({ HP: '80' }),
  'Deoxys Speed Forme': mon({ HP: '80' }),

  // 777: an owner prefix is part of the name.
  "Blaine's Arcanine": mon({ Stage: "Stage 1 - Blaine's Growlithe", HP: '90' }),
  Arcanine: mon({ Stage: 'Stage 1 - Growlithe', HP: '100' }),

  // 778: cards named just Unown share one name; Unown G and Unown R are separate names.
  Unown: mon({ HP: '60', Type: 'Psychic', Text: 'Poke-Power: RETURN. Once during your turn, you may draw a card. | [P] Hidden Power: 10 damage.' }),
  'Unown G': mon({ HP: '50', Type: 'Psychic', Text: '[P] Hidden Power: 10 damage.' }),
  'Unown R': mon({ HP: '60', Type: 'Psychic', Text: '[P] Hidden Power: 10 damage.' }),

  // 780: mixing Team Magma and Team Aqua cards is allowed.
  "Team Magma's Groudon": mon({ Stage: 'Basic (Magma)', HP: '100' }),
  "Team Aqua's Kyogre": mon({ Stage: 'Basic (Aqua)', HP: '100' }),

  // 781: East Sea and West Sea are part of the name.
  'Shellos East Sea': mon({ HP: '60', Type: 'Water' }),
  'Shellos West Sea': mon({ HP: '70', Type: 'Water' }),
  'Gastrodon East Sea': mon({ Stage: 'Stage 1 - Shellos East Sea', HP: '90', Type: 'Water' }),
  'Gastrodon West Sea': mon({ Stage: 'Stage 1 - Shellos West Sea', HP: '90', Type: 'Water' }),

  // 783: a Fossil is a Trainer card, not a Basic Pokemon.
  'Mysterious Fossil': { Stage: 'Trainer', HP: '10', Text: 'Play Mysterious Fossil as if it were a Basic Pokemon.' },

  // 784: Prism Star cards are limited to one per name.
  'Arceus Prism Star': mon({ Stage: 'Basic (Prism Star)', HP: '160' }),
  'Celebi Prism Star': mon({ Stage: 'Basic (Prism Star)', HP: '90' }),
  'Cyrus Prism Star': { Stage: 'Trainer - Supporter (Prism Star)', Text: 'Discard a card from your hand. Put a card from your discard pile into your hand.' },

  // 785: BREAK is part of the name.
  Pikachu: mon({ HP: '60', Type: 'Lightning' }),
  Raichu: mon({ Stage: 'Stage 1 - Pikachu', HP: '90', Type: 'Lightning' }),
  'Raichu BREAK': mon({ Stage: 'Break - Raichu', HP: '130', Type: 'Lightning' }),

  // 824 / 825 / 830: both LEGEND halves share the name of the LEGEND Pokemon, and LEGEND
  // is part of the name, so Lugia and Lugia LEGEND count separately.
  Lugia: mon({ HP: '130', Type: 'Colorless' }),
  'Lugia LEGEND (HS-1)': mon({ Stage: 'Legend', HP: '130', Type: 'Water' }),
  'Lugia LEGEND (HS-2)': mon({ Stage: 'Legend', HP: '130', Type: 'Water' }),

  // 1520: Single Strike and Rapid Strike are part of the name.
  'Single Strike Urshifu V': mon({ Stage: 'Basic (V) (Single Strike)', HP: '220', Type: 'Fighting' }),
  'Rapid Strike Urshifu V': mon({ Stage: 'Basic (V) (Rapid Strike)', HP: '220', Type: 'Fighting' }),
  'Single Strike Urshifu VMAX': mon({ Stage: 'VMAX (Gigantamax) (Single Strike) - Single Strike Urshifu V', HP: '330', Type: 'Fighting' }),
  'Rapid Strike Urshifu VMAX': mon({ Stage: 'VMAX (Gigantamax) (Rapid Strike) - Rapid Strike Urshifu V', HP: '330', Type: 'Fighting' }),

  // 1614: the four pieces of one V-UNION share one name once the set tag is left out.
  'Pikachu V-UNION (SWP-1)': mon({ Stage: 'V-UNION', HP: '300', Type: 'Lightning' }),
  'Pikachu V-UNION (SWP-2)': mon({ Stage: 'V-UNION', HP: '300', Type: 'Lightning' }),
  'Pikachu V-UNION (SWP-3)': mon({ Stage: 'V-UNION', HP: '300', Type: 'Lightning' }),
  'Pikachu V-UNION (SWP-4)': mon({ Stage: 'V-UNION', HP: '300', Type: 'Lightning' }),

  // 1989: each Ogerpon ex mask is part of the name.
  'Teal Mask Ogerpon ex': mon({ Stage: 'Basic (ex) (Tera)', HP: '210', Type: 'Grass' }),
  'Hearthflame Mask Ogerpon ex': mon({ Stage: 'Basic (ex) (Tera)', HP: '210', Type: 'Fire' }),
  'Wellspring Mask Ogerpon ex': mon({ Stage: 'Basic (ex) (Tera)', HP: '210', Type: 'Water' }),
  'Cornerstone Mask Ogerpon ex': mon({ Stage: 'Basic (ex) (Tera)', HP: '210', Type: 'Fighting' }),
}

type DeckCard = ReturnType<typeof card>
const card = (name: string, more?: Record<string, string>): { name: string; fields: Record<string, string> } => {
  assert.ok(CARDS[name], `${name} is one of the invented cards`)
  return { name, fields: more ? { ...CARDS[name], ...more } : CARDS[name] }
}
const copies = (name: string, n: number, more?: Record<string, string>) => Array.from({ length: n }, () => card(name, more))
const deck = (...groups: DeckCard[][]) => groups.flat()
const validate = (...groups: DeckCard[][]) => validatePokemonDeck(deck(...groups))
const issue = (r: ReturnType<typeof validate>, rule: string, name?: string) => r.issues.find(q => q.rule === rule && (name === undefined || q.name === name))

// ---- modern/771/a -----------------------------------------------------------------------------------------------
// Modern ruling 771: https://compendium.pokegym.net/ruling/771/
// Q: Are you allowed to have as many DCE as you want in a deck like normal Energy or only four?
// A: Only four; Special Energy cards have the same four-copy limit as other cards, while basic Energy is unlimited.
const basicEnergyUnlimited: Variant = {
  name: 'rule',
  expected: 'More than four basic Energy cards are allowed, while five Double Colorless Energy cards break the four-copy limit and four are allowed.',
  run: () => {
    const manyBasic = validate([card('Basic')], copies('Fire Energy', 10))
    assert.equal(manyBasic.ok, true, 'basic Energy is not limited by name')
    assert.deepEqual(manyBasic.issues, [])
    const fourSpecial = validate([card('Basic')], copies('Double Colorless Energy', 4))
    assert.equal(fourSpecial.ok, true, 'four Double Colorless Energy cards are legal')
    assert.deepEqual(fourSpecial.issues, [])
    const fiveSpecial = validate([card('Basic')], copies('Double Colorless Energy', 5))
    assert.equal(fiveSpecial.ok, false, 'five Double Colorless Energy cards are not legal')
    const bad = issue(fiveSpecial, 'copy-limit', 'Double Colorless Energy')
    assert.ok(bad, 'the refusal names Double Colorless Energy')
    assert.equal(bad.count, 5)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/772/a -----------------------------------------------------------------------------------------------
// Modern ruling 772: https://compendium.pokegym.net/ruling/772/
// Q: Can you have 4 Electabuzz and 4 Electabuzz-EX in the same deck?
// A: Yes. Electabuzz ex (printed Electabuzz-EX in the ruling) is a different card name from Electabuzz.
const electabuzzExSeparate: Variant = {
  name: 'rule',
  expected: 'Four Electabuzz and four Electabuzz ex are legal together, while five Electabuzz cards break the four-copy limit.',
  run: () => {
    const both = validate(copies('Electabuzz', 4), copies('Electabuzz ex', 4))
    assert.equal(both.ok, true, 'Electabuzz and Electabuzz ex are separate names')
    assert.deepEqual(both.issues, [])
    const five = validate([card('Basic')], copies('Electabuzz', 5))
    assert.equal(five.ok, false, 'five Electabuzz cards are refused')
    const bad = issue(five, 'copy-limit', 'Electabuzz')
    assert.ok(bad)
    assert.equal(bad.count, 5)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/773/a -----------------------------------------------------------------------------------------------
// Modern ruling 773: https://compendium.pokegym.net/ruling/773/
// Q: Can you have 4 Electivire and 4 Electivire Lv.X in the same deck?
// A: No. LV.X Pokemon are the same name as the Pokemon they level up, so only four combined are allowed.
const electivireLvxCombined: Variant = {
  name: 'rule',
  expected: 'Three Electivire and one Electivire LV.X are legal together, while a fourth Electivire alongside one Electivire LV.X exceeds their combined four-copy limit.',
  run: () => {
    const legal = validate([card('Basic')], copies('Electivire', 3), copies('Electivire LV.X', 1))
    assert.equal(legal.ok, true, 'three Electivire and one Electivire LV.X are four cards with one name')
    assert.deepEqual(legal.issues, [])
    const illegal = validate([card('Basic')], copies('Electivire', 4), copies('Electivire LV.X', 1))
    assert.equal(illegal.ok, false, 'Electivire and Electivire LV.X share a four-copy limit')
    const bad = issue(illegal, 'copy-limit', 'Electivire')
    assert.ok(bad, 'the combined count is reported under Electivire')
    assert.equal(bad.count, 5)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/775/a -----------------------------------------------------------------------------------------------
// Modern ruling 775: https://compendium.pokegym.net/ruling/775/
// Q: Can I have 4 Deoxys Attack Forme and 4 Deoxys Speed Forme in my deck?
// A: Yes, the Forme is part of the name, so four of each name are allowed.
const formePartOfName: Variant = {
  name: 'rule',
  expected: 'Four Deoxys Attack Forme and four Deoxys Speed Forme are legal together, while five of either Forme is refused.',
  run: () => {
    const both = validate(copies('Deoxys Attack Forme', 4), copies('Deoxys Speed Forme', 4))
    assert.equal(both.ok, true, 'each Forme is its own name')
    assert.deepEqual(both.issues, [])
    const five = validate([card('Basic')], copies('Deoxys Attack Forme', 5))
    assert.equal(five.ok, false)
    const bad = issue(five, 'copy-limit', 'Deoxys Attack Forme')
    assert.ok(bad)
    assert.equal(bad.count, 5)
  },
}

// ---- modern/777/a -----------------------------------------------------------------------------------------------
// Modern ruling 777: https://compendium.pokegym.net/ruling/777/
// Q: Can I have say 4 Blaine's Arcanine and four regular Arcanine?
// A: Yes, the owner prefix is part of the name, so they are different cards.
const ownerPrefixSeparate: Variant = {
  name: 'rule',
  expected: "Four Blaine's Arcanine and four Arcanine are legal together, while five Arcanine cards are refused.",
  run: () => {
    const both = validate([card('Basic')], copies("Blaine's Arcanine", 4), copies('Arcanine', 4))
    assert.equal(both.ok, true, "an owner prefix is part of the card name")
    assert.deepEqual(both.issues, [])
    const five = validate([card('Basic')], copies('Arcanine', 5))
    assert.equal(five.ok, false)
    const bad = issue(five, 'copy-limit', 'Arcanine')
    assert.ok(bad)
    assert.equal(bad.count, 5)
  },
}

// ---- modern/778/a -----------------------------------------------------------------------------------------------
// Modern ruling 778: https://compendium.pokegym.net/ruling/778/
// Q: Can I put 4 each of the Unown with the "RETURN" Poke-POWER and the Unown with the "FLASH" Poke-POWER in a deck?
// A: No. Cards named only "Unown" share one name, while Unown G and Unown R are different names.
const unownExactName: Variant = {
  name: 'rule',
  expected: 'Cards named just Unown share one four-copy limit while Unown G and Unown R are separate names: four Unown total, four Unown G and four Unown R are legal, while five cards named Unown are refused.',
  run: () => {
    const legal = validate(
      copies('Unown', 2, { Text: 'Poke-Power: RETURN. Once during your turn, you may draw a card. | [P] Hidden Power: 10 damage.' }),
      copies('Unown', 2, { Text: 'Poke-Power: FLASH. Once during your turn, you may flip a coin. | [P] Hidden Power: 10 damage.' }),
      copies('Unown G', 4),
      copies('Unown R', 4),
    )
    assert.equal(legal.ok, true, 'two of each Unown power are four cards named Unown, and Unown G and R are separate')
    assert.deepEqual(legal.issues, [])
    const illegal = validate(
      [card('Basic')],
      copies('Unown', 4, { Text: 'Poke-Power: RETURN. Once during your turn, you may draw a card. | [P] Hidden Power: 10 damage.' }),
      copies('Unown', 1, { Text: 'Poke-Power: FLASH. Once during your turn, you may flip a coin. | [P] Hidden Power: 10 damage.' }),
    )
    assert.equal(illegal.ok, false, 'all cards named just Unown count together')
    const bad = issue(illegal, 'copy-limit', 'Unown')
    assert.ok(bad)
    assert.equal(bad.count, 5)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/779/a -----------------------------------------------------------------------------------------------
// Modern ruling 779: https://compendium.pokegym.net/ruling/779/
// Q: Can you have more than 4 Metal [Special] energy cards in a deck legally?
// A: No. Special Energy cards are limited to four copies by name; only basic Energy is exempt.
const specialEnergyLimited: Variant = {
  name: 'rule',
  expected: 'Five Special Metal Energy or five Special Darkness Energy cards are refused by the four-copy limit, while four Special Energy cards and any number of basic Metal Energy are allowed.',
  run: () => {
    for (const name of ['Metal Energy', 'Darkness Energy']) {
      const four = validate([card('Basic')], copies(name, 4))
      assert.equal(four.ok, true, `four Special ${name} cards are legal`)
      const five = validate([card('Basic')], copies(name, 5))
      assert.equal(five.ok, false, `five Special ${name} cards are refused`)
      const bad = issue(five, 'copy-limit', name)
      assert.ok(bad, `the refusal names ${name}`)
      assert.equal(bad.count, 5)
      assert.equal(bad.limit, 4)
    }
    const basicMetal = validate([card('Basic')], copies('Metal Energy', 10, { Stage: 'Energy' }))
    assert.equal(basicMetal.ok, true, 'basic Metal Energy is not subject to the copy limit')
    assert.deepEqual(basicMetal.issues, [])
  },
}

// ---- modern/780/a -----------------------------------------------------------------------------------------------
// Modern ruling 780: https://compendium.pokegym.net/ruling/780/
// Q: Can you mix Team Magma and Team Aqua cards in the same deck?
// A: Yes. There is no restriction against mixing the two teams.
const mixMagmaAqua: Variant = {
  name: 'rule',
  expected: 'A deck may mix Team Magma and Team Aqua cards: four of each are legal together, while five of one name is still refused.',
  run: () => {
    const mixed = validate(copies("Team Magma's Groudon", 4), copies("Team Aqua's Kyogre", 4))
    assert.equal(mixed.ok, true, 'Team Magma and Team Aqua may be mixed')
    assert.deepEqual(mixed.issues, [])
    const five = validate([card('Basic')], copies("Team Magma's Groudon", 5))
    assert.equal(five.ok, false, 'the ordinary four-copy limit still applies within a team')
    const bad = issue(five, 'copy-limit', "Team Magma's Groudon")
    assert.ok(bad)
    assert.equal(bad.count, 5)
  },
}

// ---- modern/781/a -----------------------------------------------------------------------------------------------
// Modern ruling 781: https://compendium.pokegym.net/ruling/781/
// Q: How many Shellos/Gastrodons of the East Sea or West Sea variety can you have in a deck?
// A: East Sea and West Sea are part of the name, so four of each are allowed.
const shellsSeasSeparate: Variant = {
  name: 'rule',
  expected: 'Four Shellos East Sea, four Shellos West Sea, four Gastrodon East Sea and four Gastrodon West Sea are legal together, while five of one sea and species is refused.',
  run: () => {
    const all = validate(
      copies('Shellos East Sea', 4), copies('Shellos West Sea', 4),
      copies('Gastrodon East Sea', 4), copies('Gastrodon West Sea', 4),
    )
    assert.equal(all.ok, true, 'East Sea and West Sea are separate names')
    assert.deepEqual(all.issues, [])
    const five = validate(copies('Shellos East Sea', 5))
    assert.equal(five.ok, false)
    const bad = issue(five, 'copy-limit', 'Shellos East Sea')
    assert.ok(bad)
    assert.equal(bad.count, 5)
  },
}

// ---- modern/783/a -----------------------------------------------------------------------------------------------
// Modern ruling 783: https://compendium.pokegym.net/ruling/783/
// Q: Is it required to have a Basic Pokemon in your deck? Could I make a deck with just the fossils?
// A: Yes, a deck must have at least one Basic Pokemon. Fossils are Trainer cards and do not count.
const needsBasicPokemon: Variant = {
  name: 'rule',
  expected: 'A deck of fossils and other non-Basic cards is refused for having no Basic Pokemon, while adding one Basic Pokemon makes it legal.',
  run: () => {
    const noBasic = validate(copies('Mysterious Fossil', 4), copies('Fire Energy', 2))
    assert.equal(noBasic.ok, false, 'fossils are Trainers and do not count as Basic Pokemon')
    const bad = issue(noBasic, 'minimum-basic')
    assert.ok(bad, 'the refusal is the Basic Pokemon minimum')
    const withBasic = validate([card('Basic')], copies('Mysterious Fossil', 4), copies('Fire Energy', 2))
    assert.equal(withBasic.ok, true, 'one Basic Pokemon satisfies the minimum')
    assert.deepEqual(withBasic.issues, [])
  },
}

// ---- modern/784/a -----------------------------------------------------------------------------------------------
// Modern ruling 784: https://compendium.pokegym.net/ruling/784/
// Q: The Prism Star rule says you can't have more than one {*} card of the same name, but can I have
// more than one Prism Star card of different names?
// A: Yes, one per name; Prism Star cards of different names are allowed.
const prismStarOnePerName: Variant = {
  name: 'rule',
  expected: 'One Prism Star card per name is allowed: Arceus Prism Star and Celebi Prism Star may sit together, while a second Arceus Prism Star or a second Cyrus Prism Star is refused even below the four-copy limit.',
  run: () => {
    const different = validate([card('Basic')], copies('Arceus Prism Star', 1), copies('Celebi Prism Star', 1))
    assert.equal(different.ok, true, 'Prism Star cards of different names are allowed together')
    assert.deepEqual(different.issues, [])
    const two = validate([card('Basic')], copies('Arceus Prism Star', 2))
    assert.equal(two.ok, false, 'two Prism Star cards with one name are refused')
    const bad = issue(two, 'prism-star', 'Arceus Prism Star')
    assert.ok(bad)
    assert.equal(bad.count, 2)
    assert.equal(bad.limit, 1)
    const trainer = validate([card('Basic')], copies('Cyrus Prism Star', 2))
    assert.equal(trainer.ok, false, 'the Prism Star limit also applies to a Trainer Prism Star')
    assert.ok(issue(trainer, 'prism-star', 'Cyrus Prism Star'))
    const four = validate([card('Basic')], copies('Arceus Prism Star', 4))
    assert.equal(four.ok, false, 'four of a Prism Star name are refused under the stricter one-per-name limit')
    assert.ok(issue(four, 'prism-star', 'Arceus Prism Star'))
  },
}

// ---- modern/785/a -----------------------------------------------------------------------------------------------
// Modern ruling 785: https://compendium.pokegym.net/ruling/785/
// Q: When constructing a deck, am I limited to 4 total Raichu, including Raichu BREAK?
// A: No. BREAK is part of the name, so Raichu and Raichu BREAK are separate names.
const breakPartOfName: Variant = {
  name: 'rule',
  expected: 'Four Raichu and four Raichu BREAK are legal together because BREAK is part of the name, while five Raichu BREAK cards are refused.',
  run: () => {
    const both = validate([card('Pikachu')], copies('Raichu', 4), copies('Raichu BREAK', 4))
    assert.equal(both.ok, true, 'BREAK is part of the card name')
    assert.deepEqual(both.issues, [])
    const five = validate([card('Pikachu')], copies('Raichu BREAK', 5))
    assert.equal(five.ok, false)
    const bad = issue(five, 'copy-limit', 'Raichu BREAK')
    assert.ok(bad)
    assert.equal(bad.count, 5)
  },
}

// ---- modern/824/a -----------------------------------------------------------------------------------------------
// Modern ruling 824: https://compendium.pokegym.net/ruling/824/
// Q: How many of each half of the Pokemon LEGEND cards can I have? Is it 4 total or 4 of each half?
// A: Four total across both halves, not four of each half.
const legendCombinedLimit: Variant = {
  name: 'rule',
  expected: 'Both halves of one LEGEND count together under the LEGEND name: two of each half are legal, while four of each half are refused as eight copies of one name.',
  run: () => {
    const legal = validate([card('Basic')], copies('Lugia LEGEND (HS-1)', 2), copies('Lugia LEGEND (HS-2)', 2))
    assert.equal(legal.ok, true, 'two of each half are four cards in total')
    assert.deepEqual(legal.issues, [])
    const illegal = validate([card('Basic')], copies('Lugia LEGEND (HS-1)', 4), copies('Lugia LEGEND (HS-2)', 4))
    assert.equal(illegal.ok, false, 'four of each half exceed the combined limit')
    const bad = issue(illegal, 'copy-limit', 'Lugia LEGEND')
    assert.ok(bad, 'the two halves are counted under Lugia LEGEND')
    assert.equal(bad.count, 8)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/825/a -----------------------------------------------------------------------------------------------
// Modern ruling 825: https://compendium.pokegym.net/ruling/825/
// Q: Can I put three halves of one Pokemon LEGEND card and one of the other half in my deck?
// A: Yes. The two halves share the four-copy limit, so three plus one is four cards and is legal.
const legendAsymmetricSplit: Variant = {
  name: 'rule',
  expected: 'Three halves of one LEGEND card and one of the other half are legal, while three plus two halves exceed the combined four-copy limit.',
  run: () => {
    const legal = validate([card('Basic')], copies('Lugia LEGEND (HS-1)', 3), copies('Lugia LEGEND (HS-2)', 1))
    assert.equal(legal.ok, true, 'three plus one is four cards of the LEGEND name')
    assert.deepEqual(legal.issues, [])
    const illegal = validate([card('Basic')], copies('Lugia LEGEND (HS-1)', 3), copies('Lugia LEGEND (HS-2)', 2))
    assert.equal(illegal.ok, false, 'three plus two is five cards of the LEGEND name')
    const bad = issue(illegal, 'copy-limit', 'Lugia LEGEND')
    assert.ok(bad)
    assert.equal(bad.count, 5)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/830/a -----------------------------------------------------------------------------------------------
// Modern ruling 830: https://compendium.pokegym.net/ruling/830/
// Q: Is LEGEND part of the Pokemon name? Can I have 4 Lugia and 2 Lugia LEGEND sets in a deck?
// A: Yes. LEGEND is part of the name, so Lugia and Lugia LEGEND are separate names.
const legendPartOfName: Variant = {
  name: 'rule',
  expected: 'LEGEND is part of the name: four Lugia and two complete Lugia LEGEND sets (two of each half) are legal together, while five Lugia cards or five total Lugia LEGEND halves are refused.',
  run: () => {
    const legal = validate(copies('Lugia', 4), copies('Lugia LEGEND (HS-1)', 2), copies('Lugia LEGEND (HS-2)', 2))
    assert.equal(legal.ok, true, 'Lugia and Lugia LEGEND are separate names')
    assert.deepEqual(legal.issues, [])
    const fiveLugia = validate([card('Basic')], copies('Lugia', 5))
    assert.equal(fiveLugia.ok, false)
    assert.equal(issue(fiveLugia, 'copy-limit', 'Lugia')?.count, 5)
    const fiveHalves = validate([card('Basic')], copies('Lugia LEGEND (HS-1)', 3), copies('Lugia LEGEND (HS-2)', 2))
    assert.equal(fiveHalves.ok, false)
    assert.equal(issue(fiveHalves, 'copy-limit', 'Lugia LEGEND')?.count, 5)
  },
}

// ---- modern/1520/a -----------------------------------------------------------------------------------------------
// Modern ruling 1520: https://compendium.pokegym.net/ruling/1520/
// Q/A: Four Single Strike Urshifu V and four Rapid Strike Urshifu V are allowed because Single Strike
// and Rapid Strike are part of the name. Single Strike Urshifu VMAX must evolve from Single Strike
// Urshifu V, not from the Rapid Strike one.
const urshifuStrikeNames: Variant = {
  name: 'rule',
  expected: 'Single Strike and Rapid Strike Urshifu V (and their VMAX forms) are separate card names, allowing four of each, while each Urshifu VMAX can evolve only from the Urshifu V with the same Strike name.',
  run: t => {
    const both = validate(
      copies('Single Strike Urshifu V', 4), copies('Rapid Strike Urshifu V', 4),
      copies('Single Strike Urshifu VMAX', 4), copies('Rapid Strike Urshifu VMAX', 4),
    )
    assert.equal(both.ok, true, 'the Strike words are part of each name')
    assert.deepEqual(both.issues, [])

    const refused = driven(CARDS)(t, ['Single Strike Urshifu V'], ['Basic'], {
      hand: ['Rapid Strike Urshifu VMAX'], deck: Array(8).fill('Basic'), bobsDeck: Array(8).fill('Basic'),
    })
    const base = refused.card('Single Strike Urshifu V')!
    const wrong = refused.a.hand().find(c => c.front.name === 'Rapid Strike Urshifu VMAX')!
    refused.a.got = []
    refused.a.do({ do: 'evolve', id: wrong.id, on: base.id })
    assert.match(refused.notices(refused.a).at(-1) ?? '', /Rapid Strike Urshifu VMAX evolves from Rapid Strike Urshifu V, not from Single Strike Urshifu V/, 'the Strike mismatch refuses the evolution')
    assert.ok(refused.a.hand().some(c => c.id === wrong.id), 'the refused VMAX stays in hand')
    assert.equal(refused.slot('Single Strike Urshifu V'), 'active', 'the base Urshifu V is still Active')

    const allowed = driven(CARDS)(t, ['Single Strike Urshifu V'], ['Basic'], {
      hand: ['Single Strike Urshifu VMAX'], deck: Array(8).fill('Basic'), bobsDeck: Array(8).fill('Basic'),
    })
    const matching = allowed.a.hand().find(c => c.front.name === 'Single Strike Urshifu VMAX')!
    allowed.a.do({ do: 'evolve', id: matching.id, on: allowed.card('Single Strike Urshifu V')!.id })
    assert.deepEqual(allowed.notices(allowed.a), [], 'the matching Strike VMAX evolves without refusal')
    assert.equal(allowed.slot('Single Strike Urshifu VMAX'), 'active', 'Single Strike Urshifu VMAX is now Active')
  },
}

// ---- modern/1614/a -----------------------------------------------------------------------------------------------
// Modern ruling 1614: https://compendium.pokegym.net/ruling/1614/
// Q: Can I have less than four pieces of a Pokemon V-UNION in my deck? Or can I put multiple copies
// of the same piece as long as I do not exceed four total cards of the same name?
// A: Yes to both: up to four cards of the same V-UNION name in total, and an incomplete set is fine.
const vUnionPieces: Variant = {
  name: 'rule',
  expected: 'A V-UNION name may have fewer than four pieces and repeated pieces up to four cards in total, while five pieces of that same V-UNION name are refused.',
  run: () => {
    const incomplete = validate([card('Basic'), card('Pikachu V-UNION (SWP-1)'), card('Pikachu V-UNION (SWP-2)'), card('Pikachu V-UNION (SWP-3)')])
    assert.equal(incomplete.ok, true, 'three of the four pieces are an allowed incomplete set')
    assert.deepEqual(incomplete.issues, [])
    const repeated = validate([card('Basic')], copies('Pikachu V-UNION (SWP-1)', 2), copies('Pikachu V-UNION (SWP-2)', 2))
    assert.equal(repeated.ok, true, 'two copies of each of two pieces are four cards in total')
    assert.deepEqual(repeated.issues, [])
    const tooMany = validate([card('Basic'), ...copies('Pikachu V-UNION (SWP-1)', 2), ...copies('Pikachu V-UNION (SWP-2)', 2), card('Pikachu V-UNION (SWP-3)')])
    assert.equal(tooMany.ok, false, 'five pieces of the same V-UNION name exceed four cards')
    const bad = issue(tooMany, 'copy-limit', 'Pikachu V-UNION')
    assert.ok(bad)
    assert.equal(bad.count, 5)
    assert.equal(bad.limit, 4)
  },
}

// ---- modern/1989/a -----------------------------------------------------------------------------------------------
// Modern ruling 1989: https://compendium.pokegym.net/ruling/1989/
// Q: Can I have 4 Teal Mask Ogerpon ex, and 4 Hearthflame Mask Ogerpon ex, etc. in my deck?
// A: Yes. Each mask is part of the card name, so four of each mask are allowed.
const ogerponMasksSeparate: Variant = {
  name: 'rule',
  expected: 'Four Teal Mask, four Hearthflame Mask, four Wellspring Mask and four Cornerstone Mask Ogerpon ex are legal together, while five of one mask are refused.',
  run: () => {
    const all = validate(
      copies('Teal Mask Ogerpon ex', 4), copies('Hearthflame Mask Ogerpon ex', 4),
      copies('Wellspring Mask Ogerpon ex', 4), copies('Cornerstone Mask Ogerpon ex', 4),
    )
    assert.equal(all.ok, true, 'each mask is a separate card name')
    assert.deepEqual(all.issues, [])
    const five = validate([card('Basic')], copies('Teal Mask Ogerpon ex', 5))
    assert.equal(five.ok, false)
    const bad = issue(five, 'copy-limit', 'Teal Mask Ogerpon ex')
    assert.ok(bad)
    assert.equal(bad.count, 5)
  },
}

// ---- modern/770/a -----------------------------------------------------------------------------------------------
// Modern ruling 770: https://compendium.pokegym.net/ruling/770/
// Q: When the text for a previously released card changes in a new set, how are the older cards played?
// A: The new text is used as soon as the new set is released.
const newestPrintingText: Variant = {
  name: 'rule',
  expected: 'An older printing is played with the newest legal printing\'s card text of the same name, chosen by set order or release date and ignoring unreleased preview printings, while an invented card with no catalog entry keeps its own text.',
  run: () => {
    const oldFields = { Stage: 'Trainer - Item', Text: 'Discard a card from your hand. Draw 1 card.' }
    const newFields = { Stage: 'Trainer - Item', Text: 'Discard a card from your hand. Draw 2 cards.' }
    const oldCard = { name: 'Old Trainer (OLD)', fields: oldFields }
    const older = { name: 'Old Trainer (OLD)', set: 'OLD', order: 1, fields: oldFields }
    const newer = { name: 'Old Trainer (NEW)', set: 'NEW', order: 2, fields: newFields }

    // The newer printing wins by set order, even when the catalogue lists it first.
    const byOrder = { printings: (name: string) => name === 'Old Trainer' ? [newer, older] : [] }
    assert.equal(canonicalText(oldCard, byOrder), newFields.Text, 'the newest printing by set order supplies the text')

    // Release dates decide when a catalogue has them, even when the set order says otherwise.
    const byDate = {
      printings: (name: string) => name === 'Old Trainer'
        ? [{ ...newer, order: 1, releaseDate: '2011-04-25' }, { ...older, order: 99, releaseDate: '2004-03-01' }]
        : [],
    }
    assert.equal(canonicalText(oldCard, byDate), newFields.Text, 'the newest released printing supplies the text')

    // An announced preview printing is not legal yet, so the released printing stays canonical.
    const preview = { name: 'Old Trainer (FUTURE)', set: 'FUTURE', order: 3, fields: { ...newFields, Text: 'Draw 3 cards.', Preview: '2099-01-01' } }
    const withPreview = { printings: (name: string) => name === 'Old Trainer' ? [older, newer, preview] : [] }
    assert.equal(canonicalText(oldCard, withPreview), newFields.Text, 'a preview printing does not replace the newest legal text')

    // Invented cards without a catalogue entry keep their own wording.
    const invented = { name: 'Invented Trainer', fields: { Text: 'Invented wording.' } }
    assert.equal(canonicalText(invented, withPreview), 'Invented wording.', 'an unknown card falls back to its own fields.text')
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/770/a', variants: [newestPrintingText] },
  { key: 'modern/771/a', variants: [basicEnergyUnlimited] },
  { key: 'modern/772/a', variants: [electabuzzExSeparate] },
  { key: 'modern/773/a', variants: [electivireLvxCombined] },
  { key: 'modern/775/a', variants: [formePartOfName] },
  { key: 'modern/777/a', variants: [ownerPrefixSeparate] },
  { key: 'modern/778/a', variants: [unownExactName] },
  { key: 'modern/779/a', variants: [specialEnergyLimited] },
  { key: 'modern/780/a', variants: [mixMagmaAqua] },
  { key: 'modern/781/a', variants: [shellsSeasSeparate] },
  { key: 'modern/783/a', variants: [needsBasicPokemon] },
  { key: 'modern/784/a', variants: [prismStarOnePerName] },
  { key: 'modern/785/a', variants: [breakPartOfName] },
  { key: 'modern/824/a', variants: [legendCombinedLimit] },
  { key: 'modern/825/a', variants: [legendAsymmetricSplit] },
  { key: 'modern/830/a', variants: [legendPartOfName] },
  { key: 'modern/1520/a', variants: [urshifuStrikeNames] },
  { key: 'modern/1614/a', variants: [vUnionPieces] },
  { key: 'modern/1989/a', variants: [ogerponMasksSeparate] },
]

export default scenarios
