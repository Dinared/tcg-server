# Implementation plan for remaining wordings

Start from 9a15cae. Freeze the report, audit and mutation results in ignored local data before integrating changes. The current report counts 590 incomplete cards out of 21,284, including 23 from G onward. Treat each manual line as a unit of work and check the whole card again after merging.

## Divide the audit by line

Each worker groups every manual line in its category by effect and failure reason. Start with repeated families and recent cards, then work through the singletons that can share an existing or new mechanism. Check odd and ambiguous readings separately. Keep a local disposition by code for deferred groups.

1. Attacks cover damage and target alternatives (SW_036), conditions on the defender (MD_004), coin branches and follow-up actions. Test both outcomes, damage timing and the choice of Bench.
2. Abilities cover triggered effects, activated powers and continuous modifiers. Check event ownership, optional activation, once-per-turn limits and expiry. Verify passive and event dispatch in matches even when the static audit passes.
3. Other lines cover Trainers, Stadiums, Energy and special rules. Group hidden choices (G1_097, G2_111), directional Stadiums (BKT_145), search, discard and attach effects. Check the deciding seat, reveal scope, empty pools and cancellation.

## Integration

Workers add grammar and invented-card match tests in separate checkouts. Send gaps in the existing representation or execution to the coordinator with example codes, intended semantics and edge cases. The coordinator implements shared mechanics in the Pokémon plugin, including resolution, validation, execution, prompts, persistence and cleanup where applicable. Keep saved state JSON-safe. Leave uncertain data and unique unsupported effects manual, recording the reason. Never accept part of a line.

Merge by family, resolve overlaps and inspect every changed reading against local source text. Reject regressions, unexplained changes, new static refusals and lost meaning. Repeat the audit and mutation comparisons and regenerate the coverage report. Run type checks, tests, build and all card checks on the final commit before opening one PR. Report residual groups and counts separately from execution coverage.

## Results and next batches

The combined audit completed 37 cards, including seven from G onward. Of 553 remaining cards, 525 have one blocker and 28 have two. The 581 manual lines below include 27 inconsistent readings and one ambiguous power. Counts use the audit categories for manual lines. A held effect may move to the ability category once understood.

| Group | Lines left | Next work and acceptance checks |
|---|---:|---|
| Attacks | 263 | Separate choosing targets from paying costs. Start with PAL_009 and PAL_018. Check failed costs, promotion order and attached cards. For PAR_112 and SSP_069, record the choice or source and expire restrictions at the correct turn or switch. |
| Abilities | 192 | Record the cause and timing of discard and promotion events for CRI_063, CEC_076 and MEG_101. Test opposing effects, self-discard, disabled powers and the boundary between resolving an effect and firing a trigger. |
| Other rules | 126 | Store Stadium orientation before applying either side of BKT_145, BKP_110 and FCO_094. Test both seats, replacement, save and reload, and mandatory Bench reduction. Review the historical scope of in-play Trainer cards before handling NP_027. |

For the other recent attacks, check evolution history (PAR_150), matching Energy types (SCR_065), combined costs and healing (SSP_188), opponent-first choices (CRI_018), per-target search (DLR_100) and play interception (30C_084). The remaining recent passives and rules need Stadium immunity (OBF_092), selective restrictions on playing cards (DRI_113), a once-per-game Prize modifier (TWM_167) and conditional Stadium replacement (CRI_075).

Keep guesses that need unavailable measurements or an unrestricted name manual. Verify inconsistent source data separately, including the ambiguous N4_059 reading. Use the local audit for the complete inventory, including rarely repeated effects. A match must demonstrate each new mechanism before its wording is accepted.
