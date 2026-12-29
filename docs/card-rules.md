# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-29. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 14,082 of 21,284 | 66% |
| Whole cards with regulation mark G or later | 4,292 of 5,072 | 84% |
| Attacks | 24,112 of 29,247 | 82% |
| Abilities, Poké-Powers and Poké-Bodies | 2,519 of 4,284 | 58% |
| Everything else, such as Trainers | 1,926 of 3,368 | 57% |

"Small print" that is not read counts as "Everything else, such as Trainers".

142 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
26 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 53 | . | EX_013 |
| 47 | (the end) | SK_030 |
| 36 | attack's base damage is N. | SK_038 |
| 35 | ttach it to this Pokemon. | SS_035 |
| 35 | turn does not end if the Pokemon this | PHF_095 |
| 34 | is on your Bench, this attack does N | MT_038 |
| 32 | a number of coins equal to the number | JU_035 |
| 32 | during their last turn, this attack does N | DP_031 |
| 28 | attached to this Pokemon. | DR_090 |
| 27 | (You can't use more than N VSTAR Power | BRS_018 |
| 25 | from your opponent's hand without looking. Look at | SS_046 |
| 24 | per game during your turn, combine N different | SWP_139 |
| 24 | their next turn. | MT_078 |
| 23 | Benched Pokemon (both yours and your opponent's). (Don't | DR_048 |
| 22 | any Benched Pokemon, they chooses N of them | BS_022 |
| 21 | any Benched Pokemon, choose N of them and | BS_012 |
| 21 | in the Lost Zone. | CL_014 |
| 21 | Pokemon to your other Pokemon in any way | MT_007 |
| 20 | card. | HP_050 |
| 20 | this card from your hand onto your Bench | HS_111.png |
| 19 | it. | DP_011 |
| 19 | Pokemon. | PLB_064 |
| 19 | tries to attack during your opponent's next turn, | FO_039 |
| 18 | apply Weakness and Resistance for this attack. (Any | FO_011 |
| 18 | number of cards up to the number of | SUM_077 |
| 18 | or this attack does nothing. | N2_004 |
| 18 | was on the Bench and became your Active | PHF_004 |
| 17 | 's base damage is N instead of N. | EX_002 |
| 17 | damage to each of them. (Don't apply Weakness | DX_004 |
| 17 | the end of your opponent's next turn, the | MA_016 |
| 16 | any damage counters on it. | RR_022 |
| 16 | from your opponent's hand without looking and discard | RS_064 |
| 16 | this Pokemon and the Defending Pokemon are now | SS_073 |
| 16 | would be damaged by an attack, prevent that | RG_110 |
| 15 | at the bottom N cards of your deck. | SK_140 |
| 15 | them back in any order. | STS_090 |
| 14 | a number of damage counters from this Pokemon | JU_033 |
| 14 | damage plus N more damage. If you do, | HL_098 |
| 14 | their Benched Pokemon. | FFI_072 |
| 14 | there are any [T] Energy cards in your | G2_015 |
