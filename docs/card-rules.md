# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-29. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 19,549 of 21,284 | 91% |
| Whole cards with regulation mark G or later | 4,911 of 5,072 | 96% |
| Attacks | 28,300 of 29,246 | 96% |
| Abilities, Poké-Powers and Poké-Bodies | 3,778 of 4,341 | 87% |
| Everything else, such as Trainers | 2,905 of 3,251 | 89% |

"Small print" that is not read counts as "Everything else, such as Trainers".

80 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
80 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 11 | . | AQ_089 |
| 8 | during your opponent's next turn (even if this | RO_046 |
| 7 | (the end) | N2_068 |
| 7 | this Pokemon during your opponent's next turn. (Benching | JU_051 |
| 6 | after you flip any coins for an attack, | NVI_014 |
| 6 | attacked last turn, do the final result of | BS_022 |
| 6 | cannot play this card by itself. You must | DLR_094 |
| 6 | that has the Bug Out attack. Then, shuffle | PBL_009 |
| 6 | which way this card faces before you play | BKT_145 |
| 5 | drew this Pokemon from your deck at the | RCL_008 |
| 5 | Energy card attached to this Pokemon is the | SW_052 |
| 5 | have more than N Benched Pokemon. If they | GRI_066 |
| 5 | this as an Energy card from your hand | DS_021 |
| 5 | turn after this one. (Skip Pokemon Checkup.) (You | ASR_114 |
| 5 | turn after this one. (Skip the between-turns step.) | UPR_100 |
| 5 | type, you can have up to N Pokemon | DAA_117 |
| 4 | all Energy from all of their Pokemon into | UNM_001 |
| 4 | attached to Pokemon (both yours and your opponent's) | VIV_071 |
| 4 | before doing damage, your opponent's Active Pokemon has | PHF_038 |
| 4 | different type of basic Energy card and attach | BKT_002 |
| 4 | during your opponent's turn, if this Pokemon would | SW_010 |
| 4 | from your opponent's hand. Your opponent reveals that | PLS_012 |
| 4 | in your discard pile. | SF_019 |
| 4 | in your hand when you are setting up | STS_096 |
| 4 | it. | DP_011 |
| 4 | now a Stage N Pokemon, search your deck | UNM_001 |
| 4 | Pokemon into your deck. This attack does N | UNB_035 |
| 4 | retreats, your opponent flips a coin. If tails, | RO_006 |
| 4 | s. This attack does N damage times the | RO_013 |
| 4 | that you put onto your Bench in this | UNB_107 |
| 4 | their Active Pokemon. | CES_056 |
| 4 | this Pokemon leaves play, it gains an Ability | LOR_093 |
| 4 | turn, if this card is in your discard | ASR_144 |
| 4 | until you have N or fewer. Draw cards | UNM_152 |
| 4 | your Pokemon in play and all cards attached | G1_003 |
| 3 | . Search your discard pile for up to | DS_111 |
| 3 | 'n' Sneak Ability in your discard pile, this | PBL_039 |
| 3 | (excluding the one you discarded) and attach it | UF_048 |
| 3 | a Pokemon Tool card from your hand to | UNB_126 |
| 3 | an attack, flip a coin. If heads, this | RO_008 |
