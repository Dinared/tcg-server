# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-28. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 12,442 of 21,284 | 58% |
| Whole cards with regulation mark G or later | 3,638 of 5,072 | 71% |
| Attacks | 23,432 of 29,247 | 80% |
| Abilities, Poké-Powers and Poké-Bodies | 2,009 of 4,284 | 46% |
| Everything else, such as Trainers | 1,158 of 3,567 | 32% |

"Small print" that is not read counts as "Everything else, such as Trainers".

152 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
0 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 65 | . | EX_013 |
| 53 | other this Pokemon and switch it with this | DX_016 |
| 50 | this card is attached to a Pokemon, it | RCL_171 |
| 39 | for each [T] Energy attached to this Pokemon. | TR_001 |
| 36 | attack's base damage is N. | SK_038 |
| 35 | a random card from your opponent's hand. Your | BCR_062 |
| 35 | turn does not end if the Pokemon this | PHF_095 |
| 34 | is on your Bench, this attack does N | MT_038 |
| 32 | a number of coins equal to the number | JU_035 |
| 32 | ttach it to this Pokemon. | SS_035 |
| 27 | during their last turn, this attack does N | DP_031 |
| 27 | to N of your Pokemon that doesn't already | AQ_125 |
| 26 | and is Knocked Out by damage from an | UF_011 |
| 26 | attach a [T] Energy card from your hand | AQ_010 |
| 24 | card from your opponent's hand without looking. Look | SS_046 |
| 24 | per game during your turn, combine N different | SWP_139 |
| 24 | their next turn. | MT_078 |
| 24 | this card only when it is the last | PRC_124 |
| 24 | was damaged by an attack during your opponent's | MT_021 |
| 23 | (You can't use more than N VSTAR Power | BRS_018 |
| 23 | Benched Pokemon (both yours and your opponent's). (Don't | DR_048 |
| 21 | (the end) | MA_096 |
| 21 | any Benched Pokemon, choose N of them and | BS_012 |
| 21 | any Benched Pokemon, they chooses N of them | BS_022 |
| 21 | in the Lost Zone. | CL_014 |
| 21 | moves from your Bench to the Active Spot, | SSH_034 |
| 21 | Pokemon to your other Pokemon in any way | MT_007 |
| 21 | this card as if it were a N-HP | UPR_134 |
| 20 | attached to this Pokemon. | DR_090 |
| 20 | card. | HP_050 |
| 20 | hand and puts it on the bottom of | SSH_125 |
| 20 | this card from your hand onto your Bench | HS_111.png |
| 19 | N of your opponent's Benched Pokemon with N | DR_010 |
| 19 | Pokemon. | PLB_064 |
| 19 | tries to attack during your opponent's next turn, | FO_039 |
| 19 | you attach an Energy card from your hand | UF_055 |
| 18 | apply Weakness and Resistance for this attack. (Any | FO_011 |
| 18 | for each Energy attached to this Pokemon. This | MA_007 |
| 18 | number of cards up to the number of | SUM_077 |
| 18 | until the end of your opponent's next turn. | AQ_015 |
