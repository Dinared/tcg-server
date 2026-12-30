# Implementation plan for remaining wordings

Start from the latest main. Freeze the report, audit and mutation results in ignored local data before integrating changes. The current report counts 461 incomplete cards out of 21,284, including seven from G onward. Treat each manual line as a unit of work and check the whole card again after merging.

## Divide the audit by line

Each worker groups every manual line in its category by effect and failure reason. Start with repeated families and recent cards, then work through the singletons that can share an existing or new mechanism. Check odd and ambiguous readings separately. Keep a local disposition by code for deferred groups.

1. Attacks cover damage and target alternatives (SW_036), conditions on the defender (MD_004), coin branches and follow-up actions. Test both outcomes, damage timing and the choice of Bench.
2. Abilities cover triggered effects, activated powers and continuous modifiers. Check event ownership, optional activation, once-per-turn limits and expiry. Verify passive and event dispatch in matches even when the static audit passes.
3. Other lines cover Trainers, Stadiums, Energy and special rules. Group hidden choices (G1_097, G2_111), search, discard and attach effects. Check the deciding seat, reveal scope, empty pools and cancellation.

## Integration

Workers add grammar and invented-card match tests in separate checkouts. Send gaps in the existing representation or execution to the coordinator with example codes, intended semantics and edge cases. The coordinator implements shared mechanics in the Pokémon plugin, including resolution, validation, execution, prompts, persistence and cleanup where applicable. Keep saved state JSON-safe. Leave uncertain data and unique unsupported effects manual, recording the reason. Never accept part of a line.

Merge by family, resolve overlaps and inspect every changed reading against local source text. Reject regressions, unexplained changes, new static refusals and lost meaning. Repeat the audit and mutation comparisons and regenerate the coverage report. Run type checks, tests, build and all card checks on the final commit before opening one PR. Report residual groups and counts separately from execution coverage.

## Results and next batches

The first batch completed 37 cards. The second completed 68, including nine from G onward, counted on both sides with freshly compared card texts. Of 461 remaining cards, 445 have one blocker and 16 have two. The 477 manual lines below include 21 inconsistent readings. Counts use the audit categories for manual lines and say nothing about whether a line that is read can also be carried out. The audit found no card that is read whole and then refused.

| Group | Lines left | Next work and acceptance checks |
|---|---:|---|
| Attacks | 212 | Ask for named Pokémon and cards as targets, costs and counts (PAL_009, DLR_100). Record a choice between kinds of cards and end the restriction at the right turn (PAR_112). Then take damage per Energy to one Benched Pokémon, and a choice between two costs (N4_107). |
| Abilities | 165 | Cap effects that several copies share (AQ_003, SS_038). Change the cost of one named attack (DS_008, DS_009, CG_094). Show a hand for as long as a Pokémon is in play (FO_052, LC_057), and check that nothing leaks once it stops. |
| Other rules | 100 | Use an attached card between turns and at the start of a turn, before Poison does its damage (N1_093, N1_094, N1_099). Let the attached card name its own Pokémon in what happens to it (ROS_084, SIT_168). |

For the other recent cards, check evolution history (PAR_150), a search by the types of attached Energy (SCR_065), a coin for each Trainer card the opponent plays (30C_084, with PHF_002 from an older set), and a trigger that calls its Pokémon by name (MEG_101).

Keep guesses that need unavailable measurements or an unrestricted name manual. Verify the N4_059 reading separately. When the words of a line look damaged, first compare the plugin's own file with its correction in news.json. EM_079 and TK3M_005 were right in the plugin and broken by a correction. Audit only after the server has compared the texts with the current check, because older corrections give other counts. Use the local audit for the complete inventory, including rarely repeated effects. A match must demonstrate each new mechanism before its wording is accepted.
