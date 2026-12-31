# Pokémon Trainer and Item action frequency

**Start with deck and hand movements.** Across 2,897 Trainer printings, 875 include a shuffle, 603 draw cards and 529 search the deck. Items favor searches (175) over draws (40), while Supporters favor draws (490) over searches (239).

For [battle animations](battle-animation-expansion.md), two distinctions matter especially.

- **Picking from the top** appears on 118 printings, including 52 Items. Of those 118, 99 can put the selection into hand. Great Ball and Janine can share a fan of card backs, a selection and a shuffle. Only reveal faces authorized for the viewer. A whole-deck search such as Ultra Ball can reuse the transfer and shuffle without the fan.
- **Healing** appears on 203 printings, including 72 Items. Only 23 explicitly target an Active Pokémon, including five that heal both Actives. Anchor the healing effect to the actual recipient so Cook and Potion can reuse it. Play the condition-clearing effect separately when a card such as Pokémon Center Lady also removes a condition.

## Actions ranked by printings

Each row counts a printing once, even if an action repeats. **Names** counts distinct card names across sets. The five card categories add up to **Printings** in each row. Rows overlap, so Ultra Ball counts toward discarding from hand, searching, revealing and shuffling. More specific rows are included in their broader totals.

| Action | Printings | Names | Items | Supporters | Stadiums | Tools | Other | Example |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Shuffle the deck | 875 | 366 | 286 | 415 | 28 | 10 | 136 | Poke Ball |
| Draw cards | 603 | 234 | 40 | 490 | 22 | 6 | 45 | Professor's Research |
| Search the deck | 529 | 227 | 175 | 239 | 25 | 6 | 84 | Poke Ball |
| Reveal selected cards | 467 | 183 | 182 | 188 | 15 | 0 | 82 | Poke Ball |
| Search the deck into hand | 432 | 179 | 150 | 191 | 13 | 4 | 74 | Poke Ball |
| Discard from hand | 286 | 116 | 58 | 182 | 19 | 2 | 25 | Professor's Research |
| Flip a coin | 248 | 117 | 87 | 44 | 12 | 2 | 103 | Poke Ball |
| Heal damage | 203 | 81 | 72 | 49 | 23 | 13 | 46 | Potion |
| Inspect the top of a deck | 146 | 62 | 63 | 63 | 2 | 0 | 18 | Great Ball |
| Attach Energy to a Pokémon | 138 | 58 | 33 | 97 | 2 | 4 | 2 | Raihan |
| Shuffle hand cards into the deck | 135 | 46 | 11 | 107 | 2 | 0 | 15 | Judge |
| Recover from discard into hand | 125 | 54 | 49 | 40 | 9 | 0 | 27 | Energy Retrieval |
| Pick from the top cards | 118 | 42 | 52 | 51 | 0 | 0 | 15 | Great Ball |
| Pick from the top cards into hand | 99 | 30 | 46 | 39 | 0 | 0 | 14 | Great Ball |
| Put a Pokémon on the Bench | 96 | 53 | 33 | 35 | 14 | 0 | 14 | Buddy-Buddy Poffin |
| Switch your Active | 93 | 22 | 36 | 33 | 2 | 0 | 22 | Switch |
| Switch the opponent’s Active | 91 | 26 | 35 | 37 | 0 | 0 | 19 | Boss's Orders |
| Discard attached cards | 91 | 35 | 43 | 21 | 1 | 7 | 19 | Crushing Hammer |
| Discard attached Energy | 84 | 32 | 37 | 21 | 1 | 7 | 18 | Crushing Hammer |
| Shuffle discard cards into the deck | 69 | 29 | 36 | 19 | 0 | 0 | 14 | Super Rod |
| Search the deck onto the Bench | 62 | 31 | 16 | 24 | 12 | 0 | 10 | Buddy-Buddy Poffin |
| Discard the entire hand | 61 | 11 | 0 | 58 | 0 | 0 | 3 | Professor's Research |
| Move attached Energy | 60 | 18 | 23 | 10 | 0 | 13 | 14 | Energy Switch |
| Reveal a hand | 56 | 31 | 7 | 36 | 3 | 0 | 10 | Eri |
| Evolve a Pokémon | 54 | 18 | 23 | 13 | 1 | 4 | 13 | Rare Candy |
| Place damage counters | 53 | 40 | 2 | 2 | 21 | 24 | 4 | Rocky Helmet |
| Clear Special Conditions | 45 | 16 | 12 | 11 | 4 | 4 | 14 | Full Heal |
| Return a Pokémon to hand | 40 | 11 | 12 | 19 | 0 | 0 | 9 | Super Scoop Up |
| Apply a Special Condition | 37 | 25 | 6 | 11 | 0 | 5 | 15 | Tropical Wind |
| Remove a Stadium or clear the field | 35 | 18 | 13 | 15 | 1 | 0 | 6 | Delinquent |
| Skip an evolution stage | 28 | 2 | 18 | 0 | 0 | 0 | 10 | Rare Candy |
| Heal an explicitly targeted Active | 23 | 16 | 11 | 5 | 2 | 0 | 5 | Tropical Wind |
| Inspect the bottom of the deck | 21 | 13 | 14 | 4 | 0 | 0 | 3 | Dusk Ball |
| Heal only your Active | 18 | 14 | 10 | 5 | 2 | 0 | 1 | Cook |
| Recover from discard onto the Bench | 15 | 7 | 3 | 9 | 1 | 0 | 2 | Revive |
| Devolve a Pokémon | 13 | 10 | 5 | 0 | 1 | 1 | 6 | Devolution Spray |
| Reorder cards | 13 | 7 | 3 | 6 | 0 | 0 | 4 | Pokedex |

## Scope and counting rules

This snapshot covers 1,343 names in the live Pokémon edition of `data/cards.db`. Select cards whose Stage starts with Trainer. Classify by printed Stage, assigning Tools first so older Item–Tool cards count only once. The catalog contains 714 Items, 1,159 Supporters, 255 Stadiums, 343 Tools and 426 others (401 unclassified Trainers and 25 Technical Machines). Older printings of an Item can therefore appear under Other.

Use [the Pokémon parser](../plugins/pokemon/text.ts) to read each card with `readPokemon` and normalize its name with `cardName`. Walk nested steps, including costs, optional effects, conditional branches, triggers, Stadium uses and attacks printed on Trainers. Deduplicate each action by `faces[0]`. This measures potential animation coverage across printings. Match frequency and the chance of a branch resolving are outside the count.

- **Deck actions** use the source and destination of each `take` step. A deck source means search. A `look` at the top followed in the same line by a choice from `looked`, or a `sift` step, means pick from the top. Exclude automatic transfers of every match, bottom cards and Prize searches from that choice. Count inspection even without a choice. Reveal selected cards counts the reveal flag on a transfer.
- **Shuffling** includes explicit shuffles, shuffling the remaining inspected cards and shuffling cards back from hand or discard. Exclude putting cards on the bottom without shuffling. Draw includes drawing up to a hand size and drawing from below.
- **Board effects** distinguish transfers to a Bench or Energy recipient, moving existing Energy, stripping attachments and switching either side. Healing includes fixed, variable and up-to amounts. The Active rows require an explicit Active target on the heal step. A freely chosen Pokémon, a Tool holder or a previously selected target counts only under general healing unless another step explicitly heals an Active.
- **Limits** — The 37 rows cover 2,273 printings with at least one listed action. They omit passive modifiers, ordinary play restrictions, routine placement of Tools and Stadiums, and less common actions outside the table. The parser marked at least one line on 31 printings as manual. Those lines contribute no inferred actions, so some counts may be low.

See also [attack frequency by name and card type](attack-frequency.md).
