# Implementation plan for remaining wordings

Start from the latest main. Freeze the report, audit and mutation results in ignored local data before integrating changes. The current report counts 300 incomplete cards out of 21,284, including one from G onward. Treat each manual line as a unit of work and check the whole card again after merging.

## Divide the audit by line

Each worker groups every manual line in its category by effect and failure reason. Start with repeated families and recent cards, then work through the singletons that can share an existing or new mechanism. Check odd and ambiguous readings separately. Keep a local disposition by code for deferred groups.

1. Attacks cover damage and target alternatives (SW_036), conditions on the defender (MD_004), coin branches and follow-up actions. Test both outcomes, damage timing and the choice of Bench.
2. Abilities cover triggered effects, activated powers and continuous modifiers. Check event ownership, optional activation, once-per-turn limits and expiry. Verify passive and event dispatch in matches even when the static audit passes.
3. Other lines cover Trainers, Stadiums, Energy and special rules. Group hidden choices (G1_097, G2_111), search, discard and attach effects. Check the deciding seat, reveal scope, empty pools and cancellation.

## Integration

Workers add grammar and invented-card match tests in separate checkouts. Send gaps in the existing representation or execution to the coordinator with example codes, intended semantics and edge cases. The coordinator implements shared mechanics in the Pokémon plugin, including resolution, validation, execution, prompts, persistence and cleanup where applicable. Keep saved state JSON-safe. Leave uncertain data and unique unsupported effects manual, recording the reason. Never accept part of a line.

Merge by family, resolve overlaps and inspect every changed reading against local source text. Reject regressions, unexplained changes, new static refusals and lost meaning. Repeat the audit and mutation comparisons and regenerate the coverage report. Run type checks, tests, build and all card checks on the final commit before opening one PR. Report residual groups and counts separately from execution coverage.

## Results and next batches

The first batch completed 37 cards, the second 68, the third 105 and the fourth 56. Of 300 remaining cards, 293 have one blocker and seven have two. The 307 manual lines below include 21 inconsistent readings. Counts use the audit categories for manual lines and say nothing about whether a line that is read can also be carried out. The audit found no card that is read whole and then refused.

| Group | Lines left | Next work and acceptance checks |
|---|---:|---|
| Attacks | 133 | Let an effect last only while the Pokémon stays Poisoned by that attack (SW_109). Let the opponent pay before the damage, or flip until heads (MT_003). Let both players put Basic Pokémon from their decks onto the Bench by turns (HS_028). Shuffle attached Energy into the opponent's deck (SK_134). |
| Abilities | 103 | React when this Pokémon would be Knocked Out, with a choice (SF_018, LA_040, CG_100, XYP_093). Put another Pokémon in the place of this one (EVS_103, LOT_013). Let each player keep part of their Bench (PL_125). Shuffle an attacker away when its coins fail (G2_013). |
| Other rules | 71 | Let a player use a Stadium as often as they like (G2_122, AR_091). Let the opponent keep only some of their Bench (UPR_120). Compare the highest HP with "less than" (RG_094). Guesses such as G1_097 need facts that the data does not hold. |

The fourth batch added these mechanics: the cost of one named attack; damage that is halved or doubled; prevention by the side, the Special Conditions or the Energy of the attacker; a Pokémon that goes into the deck instead of being Knocked Out; smaller Resistance; a check at the end of the turn of each player; winning by the Lost Zone; types compared with the acting Pokémon and with Energy; and Tools that lend an Ability to their Pokémon.

These lines were tried and stay manual on purpose:

- WP_046, second attack: "any Pokémon with a marker" does not say whether one or all of them are hit.
- CES_091: the choice between hand and Pokémon comes after the search, and the question cannot be asked in that order yet.
- N1_022: a sentence in brackets about Weakness contradicts how such damage is usually worked out.
- SMP_164: the text means every copy of its Pokémon, but its own name is read as "this Pokémon".
- UL_023 and LA_045: the text can be read, but the match never offered the power.
- SK_034: both players choose how many damage counters to remove, and only the player who acts can be asked for a number.
- PL_124: the opponent discards a card to attack, which would mix up the count of cards that the attack itself discards.
- RR_007 and TR_024: Supporters that stay in play have no place on the table yet.
- DS_009 and DS_013: the words of the cost are damaged, or name an attack whose effect would have to be left out.

Of the recent cards only PAR_150 is left. It has to know from which Pokémon its attacker evolved in this turn.

Keep guesses that need unavailable measurements or an unrestricted name manual. Verify the N4_059 reading separately. When the words of a line look damaged, first compare the plugin's own file with its correction in news.json. EM_079 and TK3M_005 were right in the plugin and broken by a correction. Audit only after the server has compared the texts with the current check, because older corrections give other counts. Use the local audit for the complete inventory, including rarely repeated effects. A match must demonstrate each new mechanism before its wording is accepted.
