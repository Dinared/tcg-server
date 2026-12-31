# Implementation plan for remaining wordings

Start from the latest main. Freeze the report, audit and mutation results in ignored local data before integrating changes. The current report counts 9 incomplete cards out of 21,284, none of them from G onward. Treat each manual line as a unit of work and check the whole card again after merging.

## Divide the audit by line

Each worker groups every manual line in its category by effect and failure reason. Start with repeated families and recent cards, then work through the singletons that can share an existing or new mechanism. Check odd and ambiguous readings separately. Keep a local disposition by code for deferred groups.

1. Attacks cover damage and target alternatives, conditions that last, coin branches and follow-up actions. Test both outcomes, damage timing and the choice of Bench.
2. Abilities cover triggered effects, activated powers and continuous modifiers. Check event ownership, optional activation, once-per-turn limits and expiry. Verify passive and event dispatch in matches even when the static audit passes.
3. Other lines cover Trainers, Stadiums, Energy and special rules. Group hidden choices (G1_097, G2_107), search, discard and attach effects. Check the deciding seat, reveal scope, empty pools and cancellation.

## Integration

Workers add grammar and invented-card match tests in separate checkouts. Send gaps in the existing representation or execution to the coordinator with example codes, intended semantics and edge cases. The coordinator implements shared mechanics in the Pokémon plugin, including resolution, validation, execution, prompts, persistence and cleanup where applicable. Keep saved state JSON-safe. Leave uncertain data and unique unsupported effects manual, recording the reason. Never accept part of a line.

Merge by family, resolve overlaps and inspect every changed reading against local source text. Reject regressions, unexplained changes, new static refusals and lost meaning. Repeat the audit and mutation comparisons and regenerate the coverage report. Run type checks, tests, build and all card checks on the final commit before opening one PR. Report residual groups and counts separately from execution coverage.

## Results and next batches

The first batch completed 37 cards, the second 68, the third 105, the fourth 56, the fifth 53, the sixth 118, the seventh 25, the eighth 64, the ninth 5 and the tenth 26. Of 9 remaining cards, 8 have one blocker and one has two. The 10 manual lines below include no inconsistent readings beyond the damaged words listed. Counts use the audit categories for manual lines and say nothing about whether a line that is read can also be carried out. The audit found no card that is read whole and then refused.

| Group | Lines left | Blockers and next work |
|---|---:|---|
| Attacks | 5 | RT_004 and HS_123 have damaged words; WP_046 stays manual on purpose because the wording is ambiguous; EVO_112 asks for a song; MEP_Museum searches a "Pokemon TCG Collection" that is not a zone of the table. |
| Abilities | 1 | EVO_112 throws the card as a joke. |
| Other rules | 4 | Four lines are guesses that need measurements the card data does not hold or an unrestricted name (G1_097, LTR_110, G2_112, UNM_186). |

The fourth batch added these mechanics: the cost of one named attack; damage that is halved or doubled; prevention by the side, the Special Conditions or the Energy of the attacker; a Pokémon that goes into the deck instead of being Knocked Out; smaller Resistance; a check at the end of the turn of each player; winning by the Lost Zone; types compared with the acting Pokémon and with Energy; and Tools that lend an Ability to their Pokémon.

The fifth batch added these mechanics: a look at a card that only one player sees, chosen from several places; Energy that changes places between two Pokémon; a Pokémon that runs away into the deck when the coins of its attack fail; Weakness to the Energy on the acting Pokémon; a special Evolution right after devolving; a Pokémon that takes the place of another one, whose cards go to the discard pile or the Lost Zone; answers to a Knock Out that hit the attacker or all with its name; a Special Condition that moves to another Pokémon; the top card of an Evolved Pokémon that goes to the bottom of the deck; and prevention that depends on the opponent's coin.

The sixth batch added these mechanics: wordings that are read for all that an attack says at once, when its sentences make sense only together; Abilities used from the hand; a price that the opponent pays before attacking; each player keeping part of their Bench, with the rest going to the Lost Zone; cards that the opponent takes back; a Pokémon that goes into the deck instead of being Knocked Out; a choice of the opponent's next Active Pokémon; every copy that watches an evolution asking for itself; hands that trade their sizes; effects at the end of the opponent's next turn; a coin game that goes back and forth; a Tool that evolves its Pokémon between turns; and a search by the type of an Energy that was just shown.

The seventh batch added these mechanics: a Poke-Body stopped only while Poison from the same attack stays; a question to the owner while a Pokemon is Knocked Out whose answer can stop the Knock Out and send the card to the bottom of the deck; an opponent's choice between effects; cards put face down on a Bench and turned face up; and a non-GX attack copied from a revealed hand.

The eighth batch added these mechanics: a hidden coin a player guesses; a once-a-turn limit shared by every copy of a Power; an attack that reads a previous stage's name or Special Condition; a damage reduction asked before damage, with or without discarding; a switch that cancels the rest of an attack; a Knock Out replaced by an Energy card or a deck; returning a beaten Pokémon and its attachments; shuffling all cards in play into decks; a hidden set-aside place whose cards return on schedule; a card that covers another and becomes it; a Pokemon Power cancelled before it takes effect; a Stadium that ends an attack; a Tool that lends its Ability and trait; and a two-card LEGEND put onto the Bench with Energy from the top of the deck.

The ninth batch added these mechanics: a search for any later stage of each chosen Pokemon that some card evolves from, shown to the opponent, with a coin for each; an attack that flips until tails and may start over for damage counters, unless that would Knock it Out, where a reroll takes those counters off again; the Energy units that discarded Energy cards provide, and a check that every attached Energy card provides a given amount; and moving damage, also from a Pokemon Power, from a damaged Benched Pokemon to another one that guards it. It also read an attack that moves a Tool between either side's Pokemon using the wordings that were already there: Pokemon that are protected from the attack neither give nor take a Tool, and a Tool that says so goes to its owner's discard pile. The rulings compendium (`tools/compendium.ts`) decided several of these; look there before you teach an old card.

The tenth batch added these mechanics: wordings for single-Active games that name another Defending or Active Pokemon, and for a second player choosing how many damage counters to remove; Supporters that stay in play or are played by the opponent while the attacker decides, and a named card played from the hand as the new Active Pokemon; lasting copies of another card, including a Power that keeps its card and one that attaches an Evolution card without evolving; Trainer cards answered before they take effect, by an optional Power or by a Stadium that may hand the card to the other player; protection of a player and their hand; playing a card before the first-player coin and an Active Power that decides who goes first; traits given to cards in the deck, hand and discard pile, a named attack's cost replaced and its effect ignored while a condition lasts; a Knock Out that leaves the card in place or turns it into a Stadium while still counting as a Knock Out; and a face-down card on the Bench treated as a Basic Pokemon that turns over on its own triggers and discards itself if it is not Basic.

A basic Energy has no type in the card data. Its name says it, so a test should not give its Energy cards a type.

These lines were tried and stay manual on purpose:

- WP_046, second attack: "any Pokémon with a marker" does not say whether one or all of them are hit.
- RT_004: the printed cost is damaged ("[G[C][C]" has no closing bracket), in the plugin and in its corrections.
- HS_123: the words are damaged, missing "Flip a coin." before the two outcomes.
- EVO_112, both lines: one asks the player to throw the card and the other to sing a song.
- G1_097 and LTR_110: the guesses need a length or a height the card data does not hold.
- G2_112 and UNM_186: they guess a card's name with no list to choose from.
- MEP_Museum: it searches a "Pokemon TCG Collection" that is not a zone of the table.

Keep guesses that need unavailable measurements or an unrestricted name manual. The N4_059 reading was verified: its bracketed Power now shares its once-per-turn limit across every copy in play, with an invented-card match test. When the words of a line look damaged, first compare the plugin's own file with its correction in news.json. EM_079 and TK3M_005 were right in the plugin and broken by a correction. Audit only after the server has compared the texts with the current check, because older corrections give other counts. Use the local audit for the complete inventory, including rarely repeated effects. A match must demonstrate each new mechanism before its wording is accepted.
