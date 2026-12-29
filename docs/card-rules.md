# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-29. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 20,012 of 21,284 | 94% |
| Whole cards with regulation mark G or later | 4,947 of 5,072 | 97% |
| Attacks | 28,618 of 29,262 | 97% |
| Abilities, Poké-Powers and Poké-Bodies | 3,910 of 4,336 | 90% |
| Everything else, such as Trainers | 2,974 of 3,247 | 91% |

"Small print" that is not read counts as "Everything else, such as Trainers".

52 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
86 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 8 | (the end) | N2_068 |
| 6 | cannot play this card by itself. You must | DLR_094 |
| 6 | which way this card faces before you play | BKT_145 |
| 5 | . | MA_023 |
| 5 | drew this Pokemon from your deck at the | RCL_008 |
| 4 | (excluding the one you discarded) and attach it | UF_048 |
| 4 | before doing damage, your opponent's Active Pokemon has | PHF_038 |
| 4 | in your hand when you are setting up | STS_096 |
| 4 | it. | DP_011 |
| 4 | that you put onto your Bench in this | UNB_107 |
| 4 | this Pokemon leaves play, it gains an Ability | LOR_093 |
| 4 | your Pokemon in play and all cards attached | G1_003 |
| 3 | 'n' Sneak Ability in your discard pile, this | PBL_039 |
| 3 | and Energy cards attached to it aren't affected | N3_017 |
| 3 | any Pokemon onto your Bench in this way, | CES_110 |
| 3 | attacks do N more damage to your opponent's | STS_045 |
| 3 | Benched Pokemon. | SK_014 |
| 3 | by an opponent's attack (even if this Pokemon | DX_029 |
| 3 | can evolve into [T] Pokemon during the turn | MEG_117 |
| 3 | cards. If it's an Energy card, attach it | LOT_052 |
| 3 | damage to any N Benched Pokemon instead. (Don't | SW_036 |
| 3 | damages N of your Pokemon, reduce that damage | N2_047 |
| 3 | discard this Pokemon with the effect of Roxie, | CEC_076 |
| 3 | does anything to this Pokemon, flip a coin. | FO_006 |
| 3 | evolve into any Pokemon ex that evolves from | SVP_174 |
| 3 | face down in front of you and tell | G1_097 |
| 3 | face down in front of you. Your opponent | G2_111 |
| 3 | GX attacks, including damage, done to your Pokemon. | UNB_163 |
| 3 | in play (both yours and your opponent's) and | HS_073 |
| 3 | M this Pokemon from your hand to evolve | FCO_025 |
| 3 | more cards. | SCR_024 |
| 3 | no damage counters on it and switch the | AQ_032 |
| 3 | other Benched Pokemon. (Don't apply Weakness and Resistance | CEC_157 |
| 3 | that this Pokemon. Then, shuffle your deck. | LOR_062 |
| 3 | Then, ask your opponent if you may put | CIN_086 |
| 3 | this Pokemon and attach this Pokemon to N | MT_065 |
| 3 | this Pokemon, reveal it, and put it into | XYP_017 |
| 3 | using this attack has [T] and [T] basic | SK_129 |
| 3 | with Holon in its name is in play, | HP_008 |
| 3 | you returned. | MA_006 |
