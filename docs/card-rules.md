# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-28. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 10,739 of 21,284 | 50% |
| Whole cards with regulation mark G or later | 2,873 of 5,072 | 56% |
| Attacks | 22,601 of 29,250 | 77% |
| Abilities, Poké-Powers and Poké-Bodies | 980 of 4,284 | 22% |
| Everything else, such as Trainers | 889 of 3,564 | 24% |

"Small print" that is not read counts as "Everything else, such as Trainers".

93 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
0 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 87 | you discarded in this way. | SUM_029 |
| 67 | that Pokemon. | AQ_087 |
| 54 | As long as this card is attached to | SK_122 |
| 47 | other this Pokemon and switch it with this | EM_002 |
| 44 | of your Pokemon were Knocked Out by damage | DP_031 |
| 39 | for each [T] Energy attached to this Pokemon. | TR_001 |
| 36 | you attached Energy to a Pokemon in this | AOR_008 |
| 35 | turn does not end if the Pokemon this | PHF_095 |
| 34 | a random card from your opponent's hand. Your | BCR_062 |
| 34 | attack's base damage is N. | SK_038 |
| 32 | a number of coins equal to the number | JU_035 |
| 32 | if this Pokemon is damaged by an attack | BKP_055 |
| 29 | discard pile for a [T] Energy card and | SS_035 |
| 29 | Knocked Out by damage from an attack from | DAA_137 |
| 29 | of the Defending Pokemon's attacks. That Pokemon can't | BS_038 |
| 29 | you find there. | PLS_107 |
| 27 | Play this Pokemon as if it were a | BS_070 |
| 26 | more damage to your opponent's Active Pokemon (before | FFI_046 |
| 26 | Pokemon is Knocked Out by damage from this | CIN_063 |
| 26 | the new Active Pokemon. | DR_018 |
| 25 | has N or more damage counters on it, | SK_011 |
| 25 | it. | DP_011 |
| 25 | when this Pokemon moves from your Bench to | LOT_144 |
| 24 | and is Knocked Out by damage from an | UF_011 |
| 24 | At the end of your opponent's next turn, | MA_016 |
| 24 | card from your opponent's hand without looking. Look | SS_046 |
| 24 | have your opponent switch their Active Pokemon with | RR_108 |
| 24 | Once per game during your turn, combine N | SWP_139 |
| 24 | Switch N of your opponent's Benched Pokemon with | DR_072 |
| 24 | this card only when it is the last | PRC_124 |
| 24 | was damaged by an attack during your opponent's | MT_021 |
| 24 | you go first, you can use this attack | ROS_033 |
| 23 | Benched Pokemon (both yours and your opponent's). (Don't | DR_048 |
| 23 | of your Pokemon were Knocked Out during your | SW_036 |
| 23 | Pokemon. | PLB_064 |
| 23 | their next turn. | MT_078 |
| 22 | Play this card as if it were a | PHF_102 |
| 21 | . | AQ_072 |
| 21 | Active Pokemon's attacks and use it as this | BKT_092.png |
| 21 | any Benched Pokemon, choose N of them and | BS_012 |
