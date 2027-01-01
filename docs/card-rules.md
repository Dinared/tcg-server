# Pokémon card texts that are understood

Made by `node tools/cardrules.ts` on 2026-12-31. The wordings are in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).
"Read" means that a whole line was turned into data. Cards go by the code of their picture, as their names and texts belong to others: `node tools/cardrules.ts --card <code>` shows one.

| | Read | |
|---|---|---|
| **Whole cards** | 21,275 of 21,284 | 99% |
| Whole cards with regulation mark G or later | 5,072 of 5,072 | 100% |
| Attacks | 29,262 of 29,267 | 99% |
| Abilities, Poké-Powers and Poké-Bodies | 4,339 of 4,340 | 99% |
| Everything else, such as Trainers | 3,230 of 3,234 | 99% |

"Small print" that is not read counts as "Everything else, such as Trainers".

2 more lines have wordings that are known but do not fit together, mostly mistakes in the plugin such as a missing "+". 0 can be read in more than one way. Both stay with the players.
195 lines that were read may have lost something, by a simple comparison of words and numbers.

## What to add next

Where reading stopped, most frequent first. N is any number and [T] any type.

| Lines | Stopped at | Example |
|---|---|---|
| 3 | face down in front of you and tell | G1_097 |
| 1 | or Evolution card from your hand face down | G2_112 |
| 1 | Pokemon TCG Collection for a Pokemon, reveal it, | MEP_Museum |
| 1 | the moment you use this attack, you must | EVO_112 |
| 1 | this Doduo retreats, hold this card and throw | EVO_112 |
| 1 | with a Lightning Rod marker on it. Apply | WP_046 |
