# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-29. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 15,514 of 21,284 | 72% |
| Whole cards with regulation mark G or later | 4,512 of 5,072 | 88% |
| Attacks | 25,548 of 29,247 | 87% |
| Abilities, Poké-Powers and Poké-Bodies | 2,764 of 4,284 | 64% |
| Everything else, such as Trainers | 1,992 of 3,356 | 59% |

"Small print" that is not read counts as "Everything else, such as Trainers".

139 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
67 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 66 | . | EX_013 |
| 62 | (the end) | SK_030 |
| 35 | turn does not end if the Pokemon this | PHF_095 |
| 34 | is on your Bench, this attack does N | MT_038 |
| 26 | a number of coins equal to the number | RO_004 |
| 24 | per game during your turn, combine N different | SWP_139 |
| 20 | in the Lost Zone. | CL_014 |
| 20 | this card from your hand onto your Bench | HS_111.png |
| 18 | attached to this Pokemon. | DR_090 |
| 18 | number of cards up to the number of | SUM_077 |
| 17 | the end of your opponent's next turn, the | MA_016 |
| 15 | at the bottom N cards of your deck. | SK_140 |
| 14 | a number of damage counters from this Pokemon | JU_033 |
| 14 | it. | DP_011 |
| 13 | (after doing damage). | JU_015 |
| 13 | doing damage, you may choose N of your | AQ_032 |
| 12 | (not even damage). | FO_032 |
| 12 | afterward. | UL_066 |
| 12 | N of the Defending Pokemon. Your opponent chooses | DR_010 |
| 11 | a number of coins equal to the amount | EX_024 |
| 11 | and if your opponent has any Benched Pokemon, | FO_031 |
| 11 | is increased by N (after applying Weakness and | MT_122 |
| 11 | them, and put it into your hand. Put | DS_011 |
| 11 | this Pokemon from your hand onto your Active | MT_122 |
| 11 | was Knocked Out during your opponent's last turn. | PRC_141 |
| 10 | (Don't apply Weakness and Resistance for Benched Pokemon). | PL_010 |
| 10 | only N Prize card left, this attack does | TR_107 |
| 10 | this Pokemon from your hand to evolve your | SK_003 |
| 9 | (Don't apply Weakness or Resistance for Benched Pokemon.) | AQ_035 |
| 9 | all of your Prize cards face up. (Those | BCR_136 |
| 9 | attach a [T] Energy card from your hand | AQ_010 |
| 9 | can be used for [T]. | UNM_053 |
| 9 | can't add more than N damage in this | UF_014 |
| 9 | doing damage, count the remaining HP of the | HL_050 |
| 9 | Pokemon. | PLB_064 |
| 9 | total of both players' remaining Prize cards is | FLI_095 |
| 9 | tries to attack during your opponent's next turn, | FO_039 |
| 9 | use the effect of that card as the | HL_017 |
| 9 | when you use this attack. If you do, | FO_012 |
| 8 | [T] Energy attached to this Pokemon to your | MT_011 |
