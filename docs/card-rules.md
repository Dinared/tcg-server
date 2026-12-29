# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-29. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 20,454 of 21,284 | 96% |
| Whole cards with regulation mark G or later | 5,017 of 5,072 | 98% |
| Attacks | 28,889 of 29,262 | 98% |
| Abilities, Poké-Powers and Poké-Bodies | 4,029 of 4,336 | 92% |
| Everything else, such as Trainers | 3,047 of 3,241 | 94% |

"Small print" that is not read counts as "Everything else, such as Trainers".

32 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
110 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 6 | which way this card faces before you play | BKT_145 |
| 5 | drew this Pokemon from your deck at the | RCL_008 |
| 4 | in your hand when you are setting up | STS_096 |
| 3 | (the end) | N2_068 |
| 3 | and Energy cards attached to it aren't affected | N3_017 |
| 3 | by an opponent's attack (even if this Pokemon | DX_029 |
| 3 | cards. If it's an Energy card, attach it | LOT_052 |
| 3 | damage to any N Benched Pokemon instead. (Don't | SW_036 |
| 3 | discard this Pokemon with the effect of Roxie, | CEC_076 |
| 3 | evolve into any Pokemon ex that evolves from | SVP_174 |
| 3 | face down in front of you and tell | G1_097 |
| 3 | face down in front of you. Your opponent | G2_111 |
| 3 | M Alakazam-EX from your hand to evolve this | FCO_025 |
| 3 | this Pokemon and attach this Pokemon to N | MT_065 |
| 3 | this Pokemon. | CG_021 |
| 3 | you returned. | MA_006 |
| 3 | your opponent has in play. If tails, discard | NP_027 |
| 2 | , Weezings, and Dark Weezings in play (Apply | RO_014 |
| 2 | . | DRM_003 |
| 2 | 's attack damages the Defending Pokemon (after applying | N2_008 |
| 2 | [T], Unown [T], and Unown [T] on your | N2_048 |
| 2 | Active Pokemon has Weakness to [T] type, this | MD_004 |
| 2 | Active Pokemon, if any, attacks, you may use | DR_007 |
| 2 | and choose a Basic Pokemon you find there, | MEW_132 |
| 2 | at least N damage counters on the Pokemon | N1_093 |
| 2 | attached to your Benched Pokemon can't be discarded | ASR_120 |
| 2 | attacks this Pokemon during your next turn, any | JU_042 |
| 2 | basic Energy cards in your discard pile, you | DR_017 |
| 2 | but not Knocked Out by an opponent's attack, | SV_146 |
| 2 | cards in your deck can't be discarded by | OBF_191 |
| 2 | coin next to your Active Pokemon without showing | MT_030 |
| 2 | damage instead of N to the Defending Pokemon. | SW_029 |
| 2 | doesn't discard a card from their hand, the | MT_039 |
| 2 | each player's turn, the player may move an | AR_091 |
| 2 | effects of attacks on each player and their | STS_104 |
| 2 | effects of attacks on you and each of | UNM_190 |
| 2 | Energy cards attached to it to your hand. | G2_096 |
| 2 | Energy cards attached to them. Choose N of | AQ_022 |
| 2 | go second, and if this Pokemon is in | CES_052 |
| 2 | hand without looking and put them face down | DP_120 |
