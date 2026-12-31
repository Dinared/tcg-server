# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-31. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 21,244 of 21,284 | 99% |
| Whole cards with regulation mark G or later | 5,072 of 5,072 | 100% |
| Attacks | 29,250 of 29,267 | 99% |
| Abilities, Poké-Powers and Poké-Bodies | 4,325 of 4,342 | 99% |
| Everything else, such as Trainers | 3,224 of 3,232 | 99% |

"Small print" that is not read counts as "Everything else, such as Trainers".

2 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
188 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 3 | face down in front of you and tell | G1_097 |
| 2 | Active Pokemon, if any, attacks, you may use | DR_007 |
| 2 | other Defending Pokemon. (Ignore this effect if your | RS_021 |
| 2 | treat it as if it were the same | FO_003 |
| 1 | . If you do, your opponent plays that | FFI_036 |
| 1 | a Trainer card, you may flip a coin. | N1_014 |
| 1 | at the beginning of the game, you go | SF_048 |
| 1 | attached to this Pokemon provide N [T] Energy, | G2_002 |
| 1 | Defending Pokemon in play, choose N of the | P2_014 |
| 1 | discarded. Instead, remove all damage counters, Special Conditions, | SW_010 |
| 1 | done to you or your hand by your | FCO_037 |
| 1 | each Basic Pokemon and Evolution card in your | DF_001 |
| 1 | each Defending Pokemon with their Benched Pokemon. If | NP_024 |
| 1 | either player's Pokemon to another of that player's | PRC_101 |
| 1 | face down onto your Bench. (You can't play | G2_107 |
| 1 | ignore the effect of this Pokemon's Lightning Storm | DS_013 |
| 1 | is damaged, you may do N of that | G1_002 |
| 1 | Lillie's Poke Doll from your hand as your | CEC_144 |
| 1 | more than N Defending Pokemon, you may do | SS_099 |
| 1 | or Evolution card from your hand face down | G2_112 |
| 1 | or N of your non-Baby Pokemon that can | N3_062 |
| 1 | or you may start again. Each time you | SF_021 |
| 1 | Pokemon TCG Collection for a Pokemon, reveal it, | MEP_Museum |
| 1 | Psychic Force is now Lightning MetalColorless. | DS_009 |
| 1 | s up to N damage counters from their | SK_034 |
| 1 | the moment you use this attack, you must | EVO_112 |
| 1 | this Doduo retreats, hold this card and throw | EVO_112 |
| 1 | This doesn't count as evolving this Pokemon.) Treat | G2_003 |
| 1 | Trainer card other than a Stadium card, they | G2_102 |
| 1 | use the effect of that card as the | RR_007 |
| 1 | use the effect on that card as the | TR_024 |
| 1 | with a Lightning Rod marker on it. Apply | WP_046 |
| 1 | would be Knocked Out by damage from your | SF_096 |
| 1 | you flip a coin to decide who goes | DRV_019 |
| 1 | you or your hand. | EVS_038 |
