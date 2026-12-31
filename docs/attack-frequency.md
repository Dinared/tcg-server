# Pokémon attack frequency

[Full sortable table of all 7,518 attack names](attack-frequency.csv) · [Battle animation plan](battle-animation-expansion.md) · [Animations and sounds for attacks over 80 printings](common-attack-animations.md)

Across 18,106 cards with attacks, **3,723 attack names appear on multiple printings**. Of those, 3,432 repeat within at least one card type. Filter the CSV by **Largest same-type group** ≥ 2 to see those moves, or by **Distinct card names** ≥ 2 to exclude moves limited to reprints and variants of one name.

## Most common attacks

The last column counts printings with extra effect text beyond the damage value. It helps identify attacks that may need additional animation steps.

| Attack | Printings | Distinct card names | Most common card type (printings) | With effect text |
| --- | ---: | ---: | --- | ---: |
| Tackle | 372 | 180 | Grass (86) | 0 |
| Bite | 278 | 112 | Colorless (58) | 0 |
| Ram | 227 | 131 | Grass (58) | 3 |
| Scratch | 210 | 80 | Colorless (44) | 0 |
| Slash | 172 | 86 | Grass (30) | 0 |
| Headbutt | 170 | 87 | Water (30) | 0 |
| Quick Attack | 151 | 74 | Lightning (51) | 149 |
| Gnaw | 141 | 75 | Colorless (29) | 0 |
| Call for Family | 138 | 87 | Colorless (31) | 138 |
| Water Gun | 125 | 54 | Water (121) | 32 |
| Pound | 123 | 49 | Psychic (31) | 0 |
| Collect | 122 | 90 | Colorless (34) | 122 |
| Peck | 120 | 43 | Colorless (54) | 0 |
| Rollout | 120 | 57 | Grass (20) | 1 |
| Hammer In | 116 | 79 | Fighting (26) | 0 |
| Razor Leaf | 97 | 35 | Grass (91) | 0 |
| Psychic | 93 | 42 | Psychic (71) | 93 |
| Flare | 92 | 40 | Fire (89) | 0 |
| Combustion | 91 | 50 | Fire (88) | 0 |
| Hidden Power | 90 | 29 | Psychic (90) | 50 |
| Wave Splash | 90 | 54 | Water (85) | 0 |
| Take Down | 88 | 56 | Colorless (23) | 87 |
| Fury Swipes | 85 | 45 | Colorless (23) | 85 |
| Flamethrower | 81 | 32 | Fire (78) | 77 |
| Wing Attack | 80 | 36 | Colorless (38) | 0 |

## Moves shared by cards in the three decks

These are all the names found on multiple printings across Cute Bugs, Hammer Time and Squirtle Squad (Squirtle Gang). Counts in the last column cover the entire installed catalog. Tackle is a separate animation prototype outside these decks.

| Attack | Cards in the decks | Catalog printings |
| --- | --- | ---: |
| Ram | Psyduck (ASR_028, Water), Metapod (RCL_002, Grass) | 227 |
| Water Gun | Squirtle (PGO_015, Water), Wartortle (PGO_016, Water) | 125 |
| Gust | Butterfree (FST_003, Grass), Venomoth (SIT_002, Grass) | 73 |
| Surf | Golduck (EVS_025, Water), Lapras (PGO_023, Water) | 66 |
| Magical Shot | Clefairy (RCL_074, Psychic), Clefable (VIV_064, Psychic) | 53 |
| Hydro Pump | Wartortle (PGO_016, Water), Blastoise (PGO_017, Water) | 51 |
| Pulverizing Press | Tinkatuff (PAL_104, Psychic), Tinkaton ex (PAL_240, Psychic) | 6 |

## Implications for animation reuse

- **Tackle, Bite and Scratch** cover 860 attack appearances with no extra effect text. Give each move its own reusable motion and sound, with optional type-specific colors.
- **Ram** can share a charge across Metapod and Psyduck. Keep outcome handling for Rhydon (B2_059, JU_045 and LC_035), whose Ram also damages itself and can force a switch.
- **Water Gun** appears on 121 Water printings and four other types. Even within Water, Quagsire (AQ_030) can gain extra damage from Energy while Squirtle (PGO_015) has fixed damage. Use the resolved result to scale a shared jet.

## Counting method

This snapshot uses the 21,713 rows in the live Pokémon edition of `data/cards.db`. To reproduce it, pass each card’s name, Text and HP to `readAttacks` in `plugins/pokemon/text.ts`. Group by the exact returned attack name and count each printing code (`faces[0]`) once per group. The result is 29,266 attack appearances. Include printed attacks granted by Trainers and attacks with manually resolved text. Exclude abilities, references in prose and extra copies in a deck. Keep Hydro Tackle separate from Tackle.

Use the plugin’s `cardName` for the distinct name count. This removes set suffixes and level labels while retaining named forms. Count the printed Type field as a whole, including dual types. Group untyped Trainers under Trainer. The CSV separately counts Energy costs using the printed letters in order, with Free for no required Energy. For example, CC means two Colorless Energy. Each breakdown gives the label followed by its printing count. Frequency measures catalog coverage, not how often players use an attack.
