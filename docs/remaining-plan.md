# Implementation plan for remaining wordings

Start from the latest main. Freeze the report, audit and mutation results in ignored local data before integrating changes. The current report counts 104 incomplete cards out of 21,284, none of them from G onward. Treat each manual line as a unit of work and check the whole card again after merging.

## Divide the audit by line

Each worker groups every manual line in its category by effect and failure reason. Start with repeated families and recent cards, then work through the singletons that can share an existing or new mechanism. Check odd and ambiguous readings separately. Keep a local disposition by code for deferred groups.

1. Attacks cover damage and target alternatives, conditions that last (SW_109), coin branches and follow-up actions. Test both outcomes, damage timing and the choice of Bench.
2. Abilities cover triggered effects, activated powers and continuous modifiers. Check event ownership, optional activation, once-per-turn limits and expiry. Verify passive and event dispatch in matches even when the static audit passes.
3. Other lines cover Trainers, Stadiums, Energy and special rules. Group hidden choices (G1_097, G2_111), search, discard and attach effects. Check the deciding seat, reveal scope, empty pools and cancellation.

## Integration

Workers add grammar and invented-card match tests in separate checkouts. Send gaps in the existing representation or execution to the coordinator with example codes, intended semantics and edge cases. The coordinator implements shared mechanics in the Pokémon plugin, including resolution, validation, execution, prompts, persistence and cleanup where applicable. Keep saved state JSON-safe. Leave uncertain data and unique unsupported effects manual, recording the reason. Never accept part of a line.

Merge by family, resolve overlaps and inspect every changed reading against local source text. Reject regressions, unexplained changes, new static refusals and lost meaning. Repeat the audit and mutation comparisons and regenerate the coverage report. Run type checks, tests, build and all card checks on the final commit before opening one PR. Report residual groups and counts separately from execution coverage.

## Results and next batches

The first batch completed 37 cards, the second 68, the third 105, the fourth 56, the fifth 53, the sixth 118 and the seventh 25. Of 104 remaining cards, 101 have one blocker and three have two. The 107 manual lines below include five inconsistent readings. Counts use the audit categories for manual lines and say nothing about whether a line that is read can also be carried out. The audit found no card that is read whole and then refused.

| Group | Lines left | Next work and acceptance checks |
|---|---:|---|
| Attacks | 33 | Let a hidden coin be flipped and guessed (MT_030), let a player start again after a run of heads (SF_021), and attach one Energy to each of several different Pokemon (AR_104). Five lines mean a second Active Pokemon (SS_099, RS_021, P2_014, NP_024), which a match of two players does not have. |
| Abilities | 39 | React when this Pokemon would be Knocked Out in the remaining ways (SW_010, SW_026, SF_096). Let a player ask to reduce damage from an attack, with or without discarding cards (G1_029, PK_094). Let an opponent's Trainer card do nothing after a coin (N1_014). |
| Other rules | 35 | Let a player guess the name or measure on a face-down card (G1_097, G2_112, LTR_110, N4_102, UNM_186). Let a card lie face down on a Bench with its own rules (G2_107). BS_072, N3_062 and N1_084 were not tried to the end; they need a Stage of Evolution chosen, a card that evolves from another one, and Energy that goes back to its owner's hand. |

The fourth batch added these mechanics: the cost of one named attack; damage that is halved or doubled; prevention by the side, the Special Conditions or the Energy of the attacker; a Pokémon that goes into the deck instead of being Knocked Out; smaller Resistance; a check at the end of the turn of each player; winning by the Lost Zone; types compared with the acting Pokémon and with Energy; and Tools that lend an Ability to their Pokémon.

The fifth batch added these mechanics: a look at a card that only one player sees, chosen from several places; Energy that changes places between two Pokémon; a Pokémon that runs away into the deck when the coins of its attack fail; Weakness to the Energy on the acting Pokémon; a special Evolution right after devolving; a Pokémon that takes the place of another one, whose cards go to the discard pile or the Lost Zone; answers to a Knock Out that hit the attacker or all with its name; a Special Condition that moves to another Pokémon; the top card of an Evolved Pokémon that goes to the bottom of the deck; and prevention that depends on the opponent's coin.

The sixth batch added these mechanics: wordings that are read for all that an attack says at once, when its sentences make sense only together; Abilities used from the hand; a price that the opponent pays before attacking; each player keeping part of their Bench, with the rest going to the Lost Zone; cards that the opponent takes back; a Pokémon that goes into the deck instead of being Knocked Out; a choice of the opponent's next Active Pokémon; every copy that watches an evolution asking for itself; hands that trade their sizes; effects at the end of the opponent's next turn; a coin game that goes back and forth; a Tool that evolves its Pokémon between turns; and a search by the type of an Energy that was just shown.

The seventh batch added these mechanics: a Poke-Body stopped only while Poison from the same attack stays; a question to the owner while a Pokemon is Knocked Out whose answer can stop the Knock Out and send the card to the bottom of the deck; an opponent's choice between effects; cards put face down on a Bench and turned face up; and a non-GX attack copied from a revealed hand.

A basic Energy has no type in the card data. Its name says it, so a test should not give its Energy cards a type.

These lines were tried and stay manual on purpose:

- WP_046, second attack: "any Pokémon with a marker" does not say whether one or all of them are hit.
- SW_010: it would stay in play while still counting as Knocked Out, and clearing its other effects and discarding its attached cards except Energy need a step of their own.
- SK_034: both players choose how many damage counters to remove, and only the player who acts can be asked for a number.
- RR_007 (its attack) and TR_024: Supporters that stay in play have no place on the table yet.
- DS_009 and DS_013: the words of the cost are damaged, or name an attack whose effect would have to be left out.
- SF_048 (its Poke-Body): it decides who goes first, before the match has begun.
- PRC_101: it moves a Tool between the Pokémon of either player, and does nothing if there is no place for it.

Keep guesses that need unavailable measurements or an unrestricted name manual. Verify the N4_059 reading separately. When the words of a line look damaged, first compare the plugin's own file with its correction in news.json. EM_079 and TK3M_005 were right in the plugin and broken by a correction. Audit only after the server has compared the texts with the current check, because older corrections give other counts. Use the local audit for the complete inventory, including rarely repeated effects. A match must demonstrate each new mechanism before its wording is accepted.
