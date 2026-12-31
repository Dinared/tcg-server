# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-31. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 21,180 of 21,284 | 99% |
| Whole cards with regulation mark G or later | 5,072 of 5,072 | 100% |
| Attacks | 29,234 of 29,267 | 99% |
| Abilities, Poké-Powers and Poké-Bodies | 4,301 of 4,340 | 99% |
| Everything else, such as Trainers | 3,199 of 3,234 | 98% |

"Small print" that is not read counts as "Everything else, such as Trainers".

5 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
188 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 3 | face down in front of you and tell | G1_097 |
| 2 | Active Pokemon, if any, attacks, you may use | DR_007 |
| 2 | coin next to your Active Pokemon without showing | MT_030 |
| 2 | hand without looking and put them face down | DP_120 |
| 2 | other Defending Pokemon. (Ignore this effect if your | RS_021 |
| 2 | treat it as if it were the same | FO_003 |
| 1 | , you may discard up to N cards | PK_094 |
| 1 | . If you do, your opponent plays that | FFI_036 |
| 1 | (before your attack), you may put a Basic | BCR_108 |
| 1 | a Trainer card, you may flip a coin. | N1_014 |
| 1 | and Slakoth was Asleep, this attack's base damage | MT_068 |
| 1 | and switch it with any Rotom you have | RT_006 |
| 1 | and/or Basic Pokemon there, you may put any | N4_021 |
| 1 | ask your opponent if you may switch that | G2_108 |
| 1 | at the beginning of the game, you go | SF_048 |
| 1 | attack, flip a coin until you get tails. | N4_030 |
| 1 | attacks this Pokemon, prevent all damage done to | MT_030 |
| 1 | attacks with a Pokemon with Lt. Surge in | G1_120 |
| 1 | both halves of a Pokemon LEGEND, show them | TM_015 |
| 1 | card in your opponent's hand has the effect | VIV_012 |
| 1 | cards attached to this Pokemon provide N [T] | G2_002 |
| 1 | damage dealt. | N4_002 |
| 1 | Defending Pokemon in play, choose N of the | P2_014 |
| 1 | doesn't have a Char counter on it, flip | N1_047 |
| 1 | done by either player's Active Pokemon. If an | CG_079 |
| 1 | done to you or your hand by your | FCO_037 |
| 1 | during a game on your turn (before your | RR_107 |
| 1 | during your turn, if the Pokemon this card | MD_092 |
| 1 | each Basic Pokemon and Evolution card in your | DF_001 |
| 1 | each Defending Pokemon with their Benched Pokemon. If | NP_024 |
| 1 | either player's Pokemon to another of that player's | PRC_101 |
| 1 | Energy cards attached to Pokemon that has Delta | DS_094 |
| 1 | Energy of all types (colors) of Basic Energy | AQ_146 |
| 1 | ever has exactly N HP left, shuffle it | G2_035 |
| 1 | evolve except from effects of attacks or Pokemon | N4_019 |
| 1 | face down in front of you. Your opponent | N4_102 |
| 1 | face down onto your Bench. (You can't play | G2_107 |
| 1 | face down. Treat that card as a Special | MT_037 |
| 1 | face-down Prize card (yours or your opponent's) and | GE_024 |
| 1 | ignore the effect of this Pokemon's Lightning Storm | DS_013 |
