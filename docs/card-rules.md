# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-28. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 11,187 of 21,284 | 52% |
| Whole cards with regulation mark G or later | 3,077 of 5,072 | 60% |
| Attacks | 22,714 of 29,250 | 77% |
| Abilities, Poké-Powers and Poké-Bodies | 1,398 of 4,284 | 32% |
| Everything else, such as Trainers | 924 of 3,564 | 25% |

"Small print" that is not read counts as "Everything else, such as Trainers".

169 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
0 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 94 | you discarded in this way. | SUM_029 |
| 54 | As long as this card is attached to | SK_122 |
| 53 | other this Pokemon and switch it with this | DX_016 |
| 44 | of your Pokemon were Knocked Out by damage | DP_031 |
| 39 | for each [T] Energy attached to this Pokemon. | TR_001 |
| 35 | turn does not end if the Pokemon this | PHF_095 |
| 34 | a random card from your opponent's hand. Your | BCR_062 |
| 34 | attack's base damage is N. | SK_038 |
| 32 | a number of coins equal to the number | JU_035 |
| 32 | if this Pokemon is damaged by an attack | BKP_055 |
| 30 | that Pokemon. | AQ_087 |
| 29 | discard pile for a [T] Energy card and | SS_035 |
| 29 | Knocked Out by damage from an attack from | DAA_137 |
| 29 | of the Defending Pokemon's attacks. That Pokemon can't | BS_038 |
| 29 | you find there. | PLS_107 |
| 27 | it. | DP_011 |
| 27 | Play this Pokemon as if it were a | BS_070 |
| 27 | Pokemon. This attack does N damage for each | SUM_071 |
| 26 | more damage to your opponent's Active Pokemon (before | FFI_046 |
| 26 | Pokemon is Knocked Out by damage from this | CIN_063 |
| 26 | the new Active Pokemon. | DR_018 |
| 25 | has N or more damage counters on it, | SK_011 |
| 25 | when this Pokemon moves from your Bench to | LOT_144 |
| 24 | and is Knocked Out by damage from an | UF_011 |
| 24 | At the end of your opponent's next turn, | MA_016 |
| 24 | card from your opponent's hand without looking. Look | SS_046 |
| 24 | Once per game during your turn, combine N | SWP_139 |
| 24 | this card only when it is the last | PRC_124 |
| 24 | was damaged by an attack during your opponent's | MT_021 |
| 23 | (You can't use more than N VSTAR Power | BRS_018 |
| 23 | Benched Pokemon (both yours and your opponent's). (Don't | DR_048 |
| 23 | Pokemon. | PLB_064 |
| 23 | their next turn. | MT_078 |
| 22 | . | AQ_072 |
| 22 | Play this card as if it were a | PHF_102 |
| 21 | Active Pokemon's attacks and use it as this | BKT_092.png |
| 21 | any Benched Pokemon, choose N of them and | BS_012 |
| 21 | any Benched Pokemon, they chooses N of them | BS_022 |
| 21 | damage is done to this Pokemon by attacks, | NVI_026 |
| 21 | in the Lost Zone. | CL_014 |
