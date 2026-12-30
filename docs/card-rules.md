# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-30. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 20,731 of 21,284 | 97% |
| Whole cards with regulation mark G or later | 5,056 of 5,072 | 99% |
| Attacks | 28,999 of 29,262 | 99% |
| Abilities, Poké-Powers and Poké-Bodies | 4,146 of 4,338 | 95% |
| Everything else, such as Trainers | 3,109 of 3,235 | 96% |

"Small print" that is not read counts as "Everything else, such as Trainers".

27 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 1 can be read in more than one way. Both stay with the players.
107 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 6 | which way this card faces before you play | BKT_145 |
| 3 | discard this Pokemon with the effect of Roxie, | CEC_076 |
| 3 | Energy cards attached to it aren't affected by | N3_017 |
| 3 | face down in front of you and tell | G1_097 |
| 3 | M Alakazam-EX from your hand to evolve this | FCO_025 |
| 3 | this Pokemon and attach this Pokemon to N | MT_065 |
| 3 | your opponent has in play. If tails, discard | NP_027 |
| 2 | Active Pokemon, if any, attacks, you may use | DR_007 |
| 2 | at least N damage counters on the Pokemon | N1_093 |
| 2 | attacks this Pokemon during your next turn, any | JU_042 |
| 2 | coin next to your Active Pokemon without showing | MT_030 |
| 2 | damage instead of N to the Defending Pokemon. | SW_029 |
| 2 | doesn't discard a card from their hand, the | MT_039 |
| 2 | each player's turn, the player may move an | AR_091 |
| 2 | effects of attacks on each player and their | STS_104 |
| 2 | effects of attacks on you and each of | UNM_190 |
| 2 | Energy cards attached to them. Choose N of | AQ_022 |
| 2 | hand without looking and put them face down | DP_120 |
| 2 | hand, and put it onto their Bench. Then, | DP_007 |
| 2 | If your opponent doesn't have any Benched Pokemon | RS_018 |
| 2 | in your hand, you may search your deck | SK_047 |
| 2 | marker on N of your opponent's Pokemon. Any | DF_093 |
| 2 | n't anywhere under this Pokemon, discard N Energy | MT_012 |
| 2 | now has the effect If the Pokemon Darkness | GE_104 |
| 2 | or [T] Energy card from your hand to | LA_045 |
| 2 | other Defending Pokemon. (Ignore this effect if your | RS_021 |
| 2 | player controlling the Active Pokemon with the fewest | SK_020 |
| 2 | plays with their hand face up. This power | FO_052 |
| 2 | this Pokemon and attach it to N of | STS_080 |
| 2 | this Pokemon. | DPP_035 |
| 2 | treat it as if it were the same | FO_003 |
| 2 | tries to attack, your opponent discards N card | PL_124 |
| 2 | Ultra Beast Pokemon that have any basic [T] | UNB_179 |
| 2 | use the effect of that card as the | SF_048 |
| 2 | use the VSTAR Power on this card. Star | SIT_156 |
| 2 | uses its Hidden Power attack, that attack does | N2_014 |
| 2 | you have no cards in your hand. | SV_146 |
| 2 | you play a Pokemon that has the Spore | UNM_014 |
| 2 | your deck for a basic Energy card and | CES_141 |
| 2 | your opponent if they accepts your challenge. If | RO_074 |
