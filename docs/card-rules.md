# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-29. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 19,281 of 21,284 | 90% |
| Whole cards with regulation mark G or later | 4,864 of 5,072 | 95% |
| Attacks | 28,067 of 29,246 | 95% |
| Abilities, Poké-Powers and Poké-Bodies | 3,739 of 4,341 | 86% |
| Everything else, such as Trainers | 2,870 of 3,251 | 88% |

"Small print" that is not read counts as "Everything else, such as Trainers".

80 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
80 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 37 | (the end) | N2_068 |
| 15 | . | AQ_089 |
| 9 | of your Prize cards face up. (Those Prize | BCR_136 |
| 8 | damag | ASR_081 |
| 8 | during your opponent's next turn (even if this | RO_046 |
| 7 | this Pokemon during your opponent's next turn. (Benching | JU_051 |
| 7 | this Pokemon. | CG_021 |
| 6 | after you flip any coins for an attack, | NVI_014 |
| 6 | attacked last turn, do the final result of | BS_022 |
| 6 | cannot play this card by itself. You must | DLR_094 |
| 6 | instead. | LM_005 |
| 6 | that has the Bug Out attack. Then, shuffle | PBL_009 |
| 6 | the top N cards of your opponent's deck | TM_101.png |
| 6 | which way this card faces before you play | BKT_145 |
| 5 | at the end of your turn (after your | OBF_085 |
| 5 | drew this Pokemon from your deck at the | RCL_008 |
| 5 | Energy card attached to this Pokemon is the | SW_052 |
| 5 | have more than N Benched Pokemon. If they | GRI_066 |
| 5 | on top of your opponent's deck. Your opponent | DP_011 |
| 5 | players shuffle their Prize cards into their decks. | FLI_056 |
| 5 | this as an Energy card from your hand | DS_021 |
| 5 | turn after this one. (Skip Pokemon Checkup.) (You | ASR_114 |
| 5 | turn after this one. (Skip the between-turns step.) | UPR_100 |
| 5 | type, you can have up to N Pokemon | DAA_117 |
| 4 | , [T], and [T] Energy attached to it | SMP_210 |
| 4 | : N damage. | N4_058 |
| 4 | (You can't use more than N GX attack | CEC_001 |
| 4 | a card you find there to their Prize | UPR_142 |
| 4 | all Energy from all of their Pokemon into | UNM_001 |
| 4 | and put them in the Lost Zone. If | TM_099.png |
| 4 | attached to Pokemon (both yours and your opponent's) | VIV_071 |
| 4 | before doing damage, your opponent's Active Pokemon has | PHF_038 |
| 4 | different type of basic Energy card and attach | BKT_002 |
| 4 | during your opponent's turn, if this Pokemon would | SW_010 |
| 4 | from your opponent's hand. Your opponent reveals that | PLS_012 |
| 4 | in your discard pile, attach N of them | G2_015 |
| 4 | in your discard pile. | SF_019 |
| 4 | in your hand when you are setting up | STS_096 |
| 4 | instead, and this attack does N more damage | UNM_035 |
| 4 | it. | DP_011 |
