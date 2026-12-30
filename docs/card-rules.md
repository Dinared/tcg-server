# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-30. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 21,037 of 21,284 | 98% |
| Whole cards with regulation mark G or later | 5,071 of 5,072 | 99% |
| Attacks | 29,151 of 29,267 | 99% |
| Abilities, Poké-Powers and Poké-Bodies | 4,263 of 4,340 | 98% |
| Everything else, such as Trainers | 3,175 of 3,234 | 98% |

"Small print" that is not read counts as "Everything else, such as Trainers".

21 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
165 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 3 | Energy cards attached to it aren't affected by | N3_017 |
| 3 | face down in front of you and tell | G1_097 |
| 3 | M Alakazam-EX from your hand to evolve this | FCO_025 |
| 2 | Active Pokemon, if any, attacks, you may use | DR_007 |
| 2 | attack on the Defending Pokemon as if they | N2_007 |
| 2 | coin next to your Active Pokemon without showing | MT_030 |
| 2 | hand without looking and put them face down | DP_120 |
| 2 | or [T] Energy card from your hand to | LA_045 |
| 2 | other Defending Pokemon. (Ignore this effect if your | RS_021 |
| 2 | player controlling the Active Pokemon with the fewest | SK_020 |
| 2 | treat it as if it were the same | FO_003 |
| 2 | tries to attack, your opponent discards N card | PL_124 |
| 2 | use the effect of that card as the | SF_048 |
| 2 | you play a Pokemon that has the Spore | UNM_014 |
| 2 | your opponent if they accepts your challenge. If | RO_074 |
| 1 | , or Stadium cards and put them into | SF_040 |
| 1 | , put it in your opponent's discard pile; | G2_043 |
| 1 | , you may discard up to N cards | PK_094 |
| 1 | . If you do, your opponent plays that | FFI_036 |
| 1 | . You can't add more than N damage | BKT_111 |
| 1 | (before your attack), you may put a Basic | BCR_108 |
| 1 | (both yours and your opponent's) in play. | LM_022 |
| 1 | [Quicken] each turn. This power can be used | N4_059 |
| 1 | [T] Pokemon in play as you like. For | SF_011 |
| 1 | a Pokemon card that evolves from Mysterious Fossil | SK_047 |
| 1 | a Pokemon from your hand to evolve N | ASR_119 |
| 1 | a Trainer card, you may flip a coin. | N1_014 |
| 1 | Acid Sampler stops working if your other Active | RG_017 |
| 1 | affected by Special Conditions. If this Pokemon is | LC_109 |
| 1 | and discard it. If it has fewer Energy | N4_113 |
| 1 | and has N or more damage counters on | SK_139 |
| 1 | and if your Bench isn't full, you may | LA_067 |
| 1 | and Slakoth was Asleep, this attack's base damage | MT_068 |
| 1 | and switch it with any Rotom you have | RT_006 |
| 1 | and this Pokemon's Pound attack's base damage is | G2_010 |
| 1 | and was damaged or affected by Midnight Eyes | PL_018 |
| 1 | and your opponent play ''Rock-Paper-Scissors.'' The player who | MT_115 |
| 1 | and/or Basic Pokemon there, you may put any | N4_021 |
| 1 | any cards attached to it into your deck. | G2_114 |
| 1 | any player's discard piles are not affected by | N3_035 |
