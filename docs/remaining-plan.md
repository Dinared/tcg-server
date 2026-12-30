# Implementation plan for remaining wordings

Start from the latest main. Freeze the report, audit and mutation results in ignored local data before integrating changes. The current report counts 356 incomplete cards out of 21,284, including one from G onward. Treat each manual line as a unit of work and check the whole card again after merging.

## Divide the audit by line

Each worker groups every manual line in its category by effect and failure reason. Start with repeated families and recent cards, then work through the singletons that can share an existing or new mechanism. Check odd and ambiguous readings separately. Keep a local disposition by code for deferred groups.

1. Attacks cover damage and target alternatives (SW_036), conditions on the defender (MD_004), coin branches and follow-up actions. Test both outcomes, damage timing and the choice of Bench.
2. Abilities cover triggered effects, activated powers and continuous modifiers. Check event ownership, optional activation, once-per-turn limits and expiry. Verify passive and event dispatch in matches even when the static audit passes.
3. Other lines cover Trainers, Stadiums, Energy and special rules. Group hidden choices (G1_097, G2_111), search, discard and attach effects. Check the deciding seat, reveal scope, empty pools and cancellation.

## Integration

Workers add grammar and invented-card match tests in separate checkouts. Send gaps in the existing representation or execution to the coordinator with example codes, intended semantics and edge cases. The coordinator implements shared mechanics in the Pokémon plugin, including resolution, validation, execution, prompts, persistence and cleanup where applicable. Keep saved state JSON-safe. Leave uncertain data and unique unsupported effects manual, recording the reason. Never accept part of a line.

Merge by family, resolve overlaps and inspect every changed reading against local source text. Reject regressions, unexplained changes, new static refusals and lost meaning. Repeat the audit and mutation comparisons and regenerate the coverage report. Run type checks, tests, build and all card checks on the final commit before opening one PR. Report residual groups and counts separately from execution coverage.

## Results and next batches

The first batch completed 37 cards, the second 68 and the third 105, including six from G onward. Of 356 remaining cards, 347 have one blocker and nine have two. The 365 manual lines below include 21 inconsistent readings. Counts use the audit categories for manual lines and say nothing about whether a line that is read can also be carried out. The audit found no card that is read whole and then refused.

| Group | Lines left | Next work and acceptance checks |
|---|---:|---|
| Attacks | 156 | Let an effect last only while the Pokémon stays Poisoned by that attack (SW_109). Remember what was so before the damage (UD_004). Let the opponent pay before the damage, or flip until heads (MT_003). Many of the other singletons have not been tried yet. |
| Abilities | 124 | Change the cost of one named attack, or only its Colorless part (DS_008, DS_009, CG_094, DF_097). Let each player keep part of their Bench (PL_125). Halve damage and round it up (G2_041). Shuffle an attacker away when its coins fail (G2_013). |
| Other rules | 85 | Make Resistance smaller (G2_109), discard down to a number at the end of every turn (NP_028), and let the opponent keep only some of their Bench (UPR_120). Guesses such as G1_097 need facts that the data does not hold. |

The third batch added these mechanics: a coin that decides whether a card is played at all, named markers, a hand that stays open, a skipped draw, a reaction after the opponent plays a Supporter, effects of several copies that count once, Pokémon that become Tools, attached cards used between turns, and Technical Machines that are counted or moved. Matches with invented cards show each of them.

These lines were tried and stay manual on purpose:

- WP_046, second attack: "any Pokémon with a marker" does not say whether one or all of them are hit.
- CES_091: the choice between hand and Pokémon comes after the search, and the question cannot be asked in that order yet.
- N1_022: a sentence in brackets about Weakness contradicts how such damage is usually worked out.
- SMP_164: the text means every copy of its Pokémon, but its own name is read as "this Pokémon".
- UL_023 and LA_045: the text can be read, but the match never offered the power.

Of the recent cards only PAR_150 is left. It has to know from which Pokémon its attacker evolved in this turn.

Keep guesses that need unavailable measurements or an unrestricted name manual. Verify the N4_059 reading separately. When the words of a line look damaged, first compare the plugin's own file with its correction in news.json. EM_079 and TK3M_005 were right in the plugin and broken by a correction. Audit only after the server has compared the texts with the current check, because older corrections give other counts. Use the local audit for the complete inventory, including rarely repeated effects. A match must demonstrate each new mechanism before its wording is accepted.
