# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-28. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 13,091 of 21,284 | 61% |
| Whole cards with regulation mark G or later | 4,023 of 5,072 | 79% |
| Attacks | 23,898 of 29,247 | 81% |
| Abilities, Poké-Powers and Poké-Bodies | 2,102 of 4,284 | 49% |
| Everything else, such as Trainers | 1,330 of 3,567 | 37% |

"Small print" that is not read counts as "Everything else, such as Trainers".

140 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
0 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 57 | . | EX_013 |
| 53 | other this Pokemon and switch it with this | DX_016 |
| 50 | this card is attached to a Pokemon, it | RCL_171 |
| 36 | attack's base damage is N. | SK_038 |
| 35 | turn does not end if the Pokemon this | PHF_095 |
| 34 | is on your Bench, this attack does N | MT_038 |
| 32 | a number of coins equal to the number | JU_035 |
| 32 | during their last turn, this attack does N | DP_031 |
| 32 | ttach it to this Pokemon. | SS_035 |
| 29 | (the end) | MA_096 |
| 27 | (You can't use more than N VSTAR Power | BRS_018 |
| 27 | to N of your Pokemon that doesn't already | AQ_125 |
| 26 | and is Knocked Out by damage from an | UF_011 |
| 26 | attach a [T] Energy card from your hand | AQ_010 |
| 25 | attached to this Pokemon. | DR_090 |
| 25 | it. | DP_011 |
| 24 | card from your opponent's hand without looking. Look | SS_046 |
| 24 | per game during your turn, combine N different | SWP_139 |
| 24 | their next turn. | MT_078 |
| 23 | Benched Pokemon (both yours and your opponent's). (Don't | DR_048 |
| 21 | any Benched Pokemon, choose N of them and | BS_012 |
| 21 | any Benched Pokemon, they chooses N of them | BS_022 |
| 21 | in the Lost Zone. | CL_014 |
| 21 | Pokemon to your other Pokemon in any way | MT_007 |
| 20 | card. | HP_050 |
| 20 | this card from your hand onto your Bench | HS_111.png |
| 19 | Pokemon. | PLB_064 |
| 19 | tries to attack during your opponent's next turn, | FO_039 |
| 19 | you attach an Energy card from your hand | UF_055 |
| 18 | apply Weakness and Resistance for this attack. (Any | FO_011 |
| 18 | number of cards up to the number of | SUM_077 |
| 18 | until the end of your opponent's next turn. | AQ_015 |
| 18 | was on the Bench and became your Active | PHF_004 |
| 17 | 's base damage is N instead of N. | EX_002 |
| 17 | damage to each of them. (Don't apply Weakness | DX_004 |
| 17 | Evolved Pokemon, this attack does N damage plus | AQ_057 |
| 17 | or this attack does nothing. | N2_004 |
| 17 | the end of your opponent's next turn, the | MA_016 |
| 17 | you attach a [T] Energy card from your | G2_021 |
| 16 | any damage counters on it. | RR_022 |
