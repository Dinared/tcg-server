# Automating Magic at the table

Start with an opt-in, two-player game. Before implementing card effects, play through setup and two turns, exercise responses with test objects, then play a duel with basic lands and creatures without abilities. Both players must be able to reconnect and the server must explain every automatic move. Keep manual play as the default for existing tables. Expand supported decks only as the interactions below pass their tests.

Use a **Rulebook** to answer a question immediately, an **Event Gate** to wait for a decision, and a **shared stack** to remember unresolved spells and abilities. A gate can finish casting a spell while that spell remains on the stack for several rounds of responses.

## What to check first

This plan uses the November 6, 2026 [Comprehensive Rules](https://magic.wizards.com/en/rules). To check a change, run `node tools/magicrules.ts --update`, note the effective date, then look up the rule, its exceptions and callers. For example, inspect `117.5`, `--refs 117.5`, `603.3b` and `704.3` together before changing priority. Use `703.4` as the checklist for turn-based actions. Keep the download outside the repository. Running a game or a test must never require it.

## What carries over from Pokémon

Reuse the [plugin registration pattern](../plugins/pokemon/rules.ts), gate guards, private questions, traces and [two-seat test harness](../test/course.ts). Give Magic its own game loop. In particular, distinguish **whose turn it is**, **who has priority**, and **who must answer a question**. Bob can be declaring blockers on Ann's turn while nobody has priority.

| Existing implementation | Change for automated duels |
| --- | --- |
| [Pokémon setup](../plugins/pokemon/setup.ts) advances each seat independently, checks for a Basic, reveals failed hands and offers compensating draws. In [Game](../server/game.ts), `beginSetup` also requires a Prize zone. | Use one table-wide round of declarations followed by private bottom choices. No hand composition check, reveal, extra opponent draws, Prizes or Active placement. |
| `nextTurn` can start with whoever pressed the button. [Pokémon phase tests](../test/phases.test.ts) draw even on turn one and run Checkup between turns. | Record the chosen starter before dealing. Drive step entry from the Magic schedule. Run cleanup inside the ending phase and check losses throughout the turn. |
| `GameData.effect` carries a pending effect. `goOnWith` can advance the turn after an attack. | Keep a shared ordered stack plus a separate cursor for the action in progress. Combat is a phase. Even lethal damage waits for the appropriate state-based check. |
| `flowOf` casts `saved[ours.extends]` to a flow with Prize and promotion queues. `pruneFlow` can delete it. [Magic already sets](../plugins/magic/plugin.json) `extends` to `magic`. | Before using `saved.magic`, restrict the legacy flow helpers to plugins that use that flow. Test that an ordinary command and reload preserve Magic state and a deliberate new game clears it. |

## Resolve the format before dealing

**Implemented for manual tables.** The host chooses a format from **New game**, defaulting to **Standard** each time. The server checks each loaded list, privately warns the host by player without card names, and offers **Start anyway**. The existing table vote still applies. Changes to decks, seats or legality data invalidate approval. A successful vote saves the configuration and sets starting life. The [format plugin](../plugins/magic/formats.ts) supplies these rules and [tests](../test/magic-formats.test.ts) cover the flow.

**Optional guided setup.** In **New game**, choose **Opening hands and mulligans** under **Guidance** to run the [opening gate](../plugins/magic/opening.ts). It randomly selects who chooses the starter, deals hands, collects mulligans and starts the first turn using the existing phase shortcuts. It supports free mulligans, private ordered bottom choices and [restoring pending questions](../test/magic-opening.test.ts). With fewer than two players or a library under seven cards, the table starts manually. Players can also choose **Set up by hand instead** to keep the cards where they are and end the prompts.

**Optional turn practice.** At any table of two or more players choose **Opening hands and turn practice**. After setup the [turn gate](../plugins/magic/turns.ts) runs the turn sequence below in clockwise seating order. It tracks priority rotation, consecutive passes, APNAP trigger ordering (CR 603.3b), multi-defender combat (CR 802), cleanup discards, failed draws, and CR 800.4 player elimination. The [duel](../test/magic-turns.test.ts) and [multiplayer](../test/magic-multiplayer.test.ts) tests restore every prompt. Every format can use this exercise. **Continue by hand** exits guidance for surviving players, leaves pending spell cards face up in the spell area and logs unspent mana and noncard abilities.

**Casting in turn practice.** The [casting module](../plugins/magic/casting.ts) offers actions in the priority prompt. Play one basic land across both main phases, tap for mana or spend from a pool. Fixed costs accept generic, colored and colorless mana. Selecting sources reserves them privately until **Cast spell** commits the payment. **Cancel** restores the prior priority window. The server sends the ordered stack and mana pools to everyone, including [headless clients](../tools/magic.ts). [Stack tests](../test/magic-stack.test.ts) exercise responses with blank instants. Ordinary play currently supports single-faced creatures with fixed stats and no abilities. Use manual play for unsupported cards.

**Combat in turn practice.** The [combat module](../plugins/magic/combat.ts) lets the active player select attackers and the defender assign blockers. Each declaration stays private until confirmed. When several creatures block one attacker, assign one point at a time or give a blocker all remaining damage. The final assignment deals damage immediately. Surviving creatures keep marked damage until cleanup. The [duel scenarios](../test/magic-stack.test.ts) include a saved split and a win through combat damage.

**State-based actions in turn practice.** Before each priority window and during cleanup, the duel gate checks life totals, failed draws, nonpositive toughness and lethal damage together. It applies all losses and deaths from that snapshot, then repeats until stable or the game ends. A simultaneous loss by both players ends in a draw. The [result tests](../test/magic-stack.test.ts) cover a saved draw with a spell still pending and the extra priority window and repeated cleanup required by CR 514.3a.

**Commander and Brawl in turn practice.** Guided setup turns designated commanders face up in the command zone before shuffling (CR 103.2c, 903.6) and stamps each with a stable ID preserved across zone changes and control changes (CR 903.3). The [commander module](../plugins/magic/commander.ts) supports casting commanders from the command zone with per-player commander tax incremented on completed casts (including countered casts) while bypassing the legacy battlefield-entry tax hook (CR 903.8), owner choices to return commanders from graveyard or exile during state-based actions (CR 903.9a) and pending hand or library replacement prompts (CR 903.9b), and public tracking of commander tax and combat damage per commander and victim across control changes (CR 903.10a). Reaching 21 combat damage from one commander ends a player's game in Commander but not in Brawl (CR 704.6c, 903.12h). [Commander tests](../test/magic-commander.test.ts) cover the duel and multiplayer setup matrix, replacements, countered casts, independent partner tax, control changes, CR 800.4a exile choices, cleanup CR 514.3a, concessions and save/restore.

**Card effects, keywords, layers and replacements.** The [card text parser](../plugins/magic/text.ts) reads normalized card fields with [the grammar](../server/rules/grammar.ts) into typed costs, instructions, combat keywords (`first strike`, `double strike`, `deathtouch`, `indestructible`), triggers, continuous modifiers and replacements, refusing unsupported cards and reporting them by distinct card and deck (`auditDeck`/`auditDecks`). The [layer engine](../plugins/magic/layers.ts) evaluates CR 613 layers/sublayers with CR 613.8 dependency resolution and timestamp fallback. The [replacement engine](../plugins/magic/replacements.ts) orders replacement and prevention effects in CR 616.1a–e buckets with CR 614.5 single-application tracking and CR 616.1f recomputation. Guided turn practice tracks zone-change generations (CR 400.7, 608.2b), first-strike/double-strike combat damage steps (CR 510.4, 702.4, 702.7), deathtouch and indestructible SBAs (CR 702.2, 702.12, 704.5f–h), simultaneous dies triggers (CR 603.10a) and targeted trigger placement (CR 603.3d). [Parser](../test/magic-text.test.ts), [layer/replacement](../test/magic-layers-replacements.test.ts) and [effect tests](../test/magic-effects.test.ts) cover all three damage/modifier regression runs, combat keywords, triggers, competing replacements and layers.

**Two-Headed Giant, Planechase and Archenemy in turn practice.** The [teams module](../plugins/magic/teams.ts) runs shared team turns (CR 805) and Two-Headed Giant (CR 810): 30 shared starting life (45 for 3HG), 15 shared poison loss (CR 704.6b, 810.8d), team starter selection (CR 805.3), skipped Turn 1 draw (CR 103.8b, 810.6), simultaneous draws and per-player land plays (CR 805.4b–c), shared team priority (CR 805.5), combined team attacking/blocking (CR 805.10), team APNAP trigger ordering (CR 805.7), and shared team loss/concession (CR 810.8a–b). Invalid seat counts stay manual. The [Planechase module](../plugins/magic/planechase.ts) manages hidden supplementary planar decks in the command zone (CR 901.3–4), starting plane reveals skipping phenomena (CR 901.5), the escalating-cost planar die special action (CR 901.9), chaos and planeswalk triggers (CR 311.7, 901.8), phenomenon SBAs (CR 704.6f), and planar controller handoff on elimination (CR 901.6, 901.10). The [Archenemy module](../plugins/magic/archenemy.ts) runs 40-life archenemy first turns (CR 904.5–6) against a shared-turn opposing team (CR 904.2), hidden scheme decks (CR 904.3–4), precombat-main set-in-motion actions (CR 904.9), non-ongoing scheme SBAs (CR 704.6e, 904.10), and ongoing scheme persistence (CR 904.11). [2HG tests](../test/magic-2hg.test.ts) and [variant tests](../test/magic-variants.test.ts) cover setup, priority, combat, SBAs, elimination and save/restore.

**Still planned.** Match history, card-specific opening actions, planeswalker and battle attacks, broader card coverage and variant sub-options (Two-Headed Giant Planechase, Grand Melee, Archenemy Commander, Supervillain Rumble, Companion). Check that the engine understands each card before enabling it. Keep manual play available for unsupported decks and variants.

Separate three decisions in the Magic plugin.

1. **Format.** Define deck and sideboard limits, copy rules, the legality source, starting values and any commander rules in `plugins/magic/formats.ts`. Use rulebooks for exceptions such as commander zone changes. Keep format names out of the turn loop.
2. **Table.** Record the initial participants in turn order, the selected variant and options such as attacking multiple players. Reserve team membership and shared turns for later. Validate the combination before anyone sees a hand.
3. **Game.** Resolve these inputs once. Save the format ID and revision, legality data revision, initial seating and effective rules in `GameData.saved.magic`. Keep surviving players separate from initial seating. Reloading, a legality update or elimination down to two players must never change the game's rules.

### Setup cases to test (CR 103, 800, 903)

All rows start with seven cards and normally have a maximum hand size of seven. The draw column refers to the starter's first turn. Commander here uses the Comprehensive Rules, including in a duel. Brawl here means the 60-card tabletop option.

| Fixture | Life per player | Free mulligans per player | Starter draws | Commander combat damage loss |
| --- | ---: | ---: | --- | --- |
| Casual, Constructed or Limited duel | 20 | 0 | No | None |
| Casual free-for-all, three players | 20 | 1 | Yes | None |
| Commander duel | 40 | 0 | No | 21 from one commander |
| Commander free-for-all, four players | 40 | 1 | Yes | 21 from one commander |
| Brawl duel | 25 | 1 | No | None |
| Brawl free-for-all, three players | 30 | 1 | Yes | None |

Test the first two redraws in each row. Bottom one then two in an ordinary duel, zero then one with a free mulligan. Multiplayer Brawl gets only one free mulligan. Verify the first upkeep and draw windows separately. In Commander and Brawl, move designated commanders face up to the command zone before shuffling (103.2c). Both use commander tax.

### Deck validation is separate from automation support

- **Standard, Pioneer, Modern, Legacy, Vintage and Pauper.** Share the Constructed validator (100.2a, 100.4a). Require at least 60 main cards, at most 15 sideboard cards and normally at most four copies by English name across both, with basic land and other applicable exceptions. Use the per-format statuses from [Magic news](../plugins/magic/news.ts) for the card pool, bans and restrictions. The host sees separate warnings for bans, restricted duplicates, cards outside the format and missing data. Set-only catalogs warn that bans and restrictions are unverified. The [format tests](../test/magic-formats.test.ts) cover all six formats, a fifth copy split across lists, a legal reprint and saved games across a catalog update. Card-specific copy exceptions are read from rules text. In-match sideboarding remains future work.
- **Draft and Sealed.** In **Load a deck**, expand **Draft or Sealed pool** and paste the full pool as a deck list before choosing the deck. The server subtracts the main deck and listed sideboard by name, then adds unused pool cards to that player's sideboard. A new deck load replaces the pool. The host gets a warning for fewer than 40 main cards, a missing pool or copies beyond the pool (100.2b, 100.4b). Under [MTR 7.2](https://blogs.magicjudges.org/rules/mtr7-2/), players may freely add Plains, Island, Swamp, Mountain and Forest. Snow basics and Wastes must come from the pool. Pools are self-reported. Running a draft and verifying booster provenance remain separate work.
- **Commander and Brawl.** Commanders are the cards in the command zone. Count them toward exactly 100 or 60 respectively (903.5a). Check eligibility from card data: a legendary creature, Vehicle or Spacecraft with power and toughness, a card that says it can be your commander, and in Brawl also a legendary planeswalker (903.3, 903.12c). Two commanders must be a valid pair: both with partner, matching `Partner—[text]` variants (including Friends forever), partner with each other, a legendary Background enchantment with "Choose a Background", or a Doctor's companion with a legendary Time Lord Doctor creature with no other creature types (702.124). Enforce singleton except basic lands and card-specific copy exceptions (903.5b). Check color identity from the card's ColorID field, otherwise from mana symbols in cost and rules text (ignoring reminder text) plus its colors, and reject cards with basic land types outside the commander's color identity (903.4, 903.5c–d). In Brawl, a colorless commander's deck may include any number of basic lands of one basic land type (903.12e). No sideboard (903.5f, 903.12). Commander bans and pool use the news feed's Commander column. The feed has no Brawl column, so Brawl decks always warn that the card pool and ban list are unverified. Cards without data give separate warnings. Companion rules remain future work. Card-specific copy exceptions such as "any number of cards named" also apply to the Constructed four-copy rule.

Return deck errors and unsupported interactions separately and privately. A format-legal deck can still require manual play. Test the validators independently of the card interpreter.

### Build multiplayer into the data model (CR 800, 802, 806)

Use an ordered list of eligible players for priority, consecutive passes and trigger ordering. Record owner and controller separately and store each attacker's chosen player, planeswalker or battle. In a three-seat test, Ann passes, Bob responds, then Bob and Cara pass. Ann still gets a response before resolution.

On elimination apply 800.4 immediately. Remove the departing player's owned objects, end effects giving them control, remove their remaining noncard stack objects and exile anything still under their control. Reconcile pending choices and priority. Test a concession with a spell and ability pending, and an active player leaving midturn. If play continues, finish that turn without an active player (800.4j). A disconnect alone never eliminates a player.

## First fixture — a Casual duel without card effects

### Choose the starter and take London mulligans (CR 103)

1. Determine who **chooses** by an agreed method such as a coin flip. Ask that seat who plays first before either sees a hand. In later games of a match the previous loser chooses, or the previous chooser after a drawn game. Test Ann winning the flip and choosing Bob.
2. Set aside sideboards, shuffle the starting decks into libraries, start at 20 life and draw seven each. Keep starting hand size separate from maximum hand size, normally also seven.
3. Starting with the starter and proceeding in turn order, ask each undecided player to keep or mulligan. Publish each declaration before the next one. A keep is final. Nobody redraws while declarations are pending.
4. All players taking mulligans act simultaneously. Each shuffles their remaining hand into their library, draws seven and privately puts one card per counted mulligan on the bottom in their chosen order. Finish **all** bottom choices before the next round. Validate exact counts and distinct hand IDs. Save the resulting library order, round, declarations, counts and outstanding choices so a reconnect cannot reroll a hand.
5. Repeat for undecided players only. Stop at zero cards. A normal duel has no free mulligan. Multiplayer and any Brawl game ignore the first mulligan for both the bottom count and limit (103.5c). Once all hands are final, reserve a place for opening-hand actions in turn order (103.6), then start the first turn. No priority during setup.

**Regression.** Bob and Ann both mulligan. Each bottoms one. Bob keeps six, Ann mulligans again and bottoms two from a fresh seven, keeping five. Bob gets no further prompt. Restore after Ann's redraw and verify her chosen bottom order, unchanged Bob hand and no private IDs in opponent or spectator messages.

### Walk two turns with no plays

In a separate game both keep seven. Ann starts. Each row lists **every priority window** in order. At each window the active player passes, then the opponent passes on an empty stack. Both declare zero attackers on their own turns.

| Turn | Windows | Hand sizes after cleanup (Ann, Bob) |
| --- | --- | --- |
| Ann, 1 | Upkeep → precombat main → beginning of combat → declare attackers → end of combat → postcombat main → end step | 7, 7 |
| Bob, 2 | Upkeep → draw → precombat main → beginning of combat → declare attackers → end of combat → postcombat main → end step | 7, 7 after Bob discards one |

Assert 14 then 16 passes, excluding declarations and discard answers. Untap runs before upkeep without a pass. Ann has no draw step at all. Bob still has seven during upkeep and eight at draw priority. Restore there and verify he still has eight. Ann draws normally on turn three. A skipped step has no entry event, actions, triggers or priority window.

## Replace the phase shortcuts in automated games

The installed Lackey plugin supplies the eight labels used in [the phase tests](../test/phases.test.ts). [Our plugin](../plugins/magic/plugin.json) adds actions and text matches. [The phase book](../server/rules/table.ts) fills in flags that `Game.enter` and `goOn` consume. These are useful manual shortcuts. They can skip a response window even when a player has an instant in hand.

Give the server stable phase and step IDs following CR 500–514. Project them onto the old labels for display and show the current combat step separately. Both main phases have no steps. Schedule extra and skipped steps explicitly. Never infer progress from label text, sounds or a card's position.

| Existing label | Automated behavior and regression to test |
| --- | --- |
| Untap | Process phasing, then day/night, then determine eligible permanents controlled by the active player and untap them simultaneously. Respect restrictions and ask about optional untaps. No priority. Hold triggers for the next window (502). |
| Upkeep | Collect upkeep triggers alongside waiting untap triggers. Offer priority even on an empty board. The active player can act before drawing (503). |
| Draw | In a duel skip the starting player's entire first draw step, including triggers and priority. Today only the draw count is suppressed. Ordinary multiplayer keeps the step, Two-Headed Giant has its own exception (103.8). Otherwise draw once before priority. Record a failed draw for 704.5b, even if the library is later refilled (504). |
| Main 1 | Apply applicable precombat actions before priority, including Saga lore and then Attractions (505, 703.4). A normal land play needs priority and an empty stack. Track the allowance across the whole turn (305). |
| Combat | Expand to beginning of combat, declare attackers, declare blockers, combat damage and end of combat. Offer priority after each step's turn-based actions. Validate each declaration as a whole. Skip blockers and damage when 508.8 applies. Assign then deal damage without priority between them. First or double strike can add a damage step with a response window between steps (506–511). |
| Main 2 | Offer main-phase actions again. Neither reset land plays nor repeat precombat actions. Test a second combat and another main phase (505). |
| End | Put beginning-of-end-step triggers through the normal priority process. Delayed triggers can exist without a matching permanent. A new “next end step” trigger created here waits for a later end step (513). |
| Discard | Rename to Cleanup in automated play. Ask the active player to discard to their current maximum, if any. Then remove marked damage and expire turn-duration effects simultaneously. Normally no priority. If state-based actions or waiting triggers require it, give priority and run another cleanup after the stack clears and everyone passes (514). |

Empty unspent mana at each step or phase boundary unless an effect preserves it (500.5). Replace Next phase and Next turn with requests to pass until a chosen stop. Start with explicit passes. Later allow each seat to opt into shortcuts that break on a response, new decision or changed stack. Never treat chat “ok”, silence, a disconnected seat or the absence of matching public text as consent.

### Combat with ordinary creatures (CR 302.6, 508–511)

- Beginning of combat is the last priority window before attackers. The active player chooses all attackers together. Require untapped creatures controlled continuously since that player's most recent turn began. Tap attackers as part of declaring them. Allow responses before blocks.
- The defender chooses all blocks together. An untapped creature can block the turn it entered. Blocking doesn't tap it. Normally each blocker blocks one attacker, but several can block the same attacker. Save blocked status independently of the list of surviving blockers. Give the active player priority first after blocks.
- At damage, the active player assigns first, then the defender. Divide power freely among current blockers under 510.1c. There is no blocker ordering or lethal-first requirement. Deal all assigned damage simultaneously, off the stack. Then check state-based actions before priority. End of combat still has priority before combatants leave combat.
- Test a 3/3 blocked by two 2/2s. A 2+1 split kills the attacker and one blocker. If both blockers instead leave after declaration, the blocked 3/3 deals nothing to the player. Also test a declared attacker leaving before blocks. The declaration happened, so 508.8 doesn't skip those steps.

### Audit the default actions before enabling them

Trace each shortcut through [buttons and drops](../shared/ours.ts), [generated card scripts](../plugins/magic/card.ts), [headless controls](../tools/magic.ts) and [server commands](../server/game.ts). Test the same attempt from each entry point. The server must refuse a raw move that would bypass a pending decision.

| Today | Replacement in automated play |
| --- | --- |
| Set life, draw seven, shuffle and redraw | Choose format and starter first. Use the format's life and hand size. Collect mulligan declarations in turn order, redraw together for those taking one, then privately bottom the required number in chosen order. Keepers are done. Count free mulligans where applicable (103.4–5, 903.7). |
| Play, Play tapped, Cast, Face down, drag to a row | Ask for a legal action. Playing a land is a special action. Casting a permanent uses the stack too. Entry conditions decide tapped status. Require explicit permission for face-down play (116, 305, 601, 708). |
| Cast on, attach, drag Equipment | Target an Aura spell when casting and recheck on resolution. Equipment normally enters unattached. Equip is an activated ability with a cost, target and timing restriction (303.4, 702.6). |
| Initialize scripts, tap, counters, damage | Apply entry replacements and initial counters once, regardless of how the permanent enters. Disable duplicate scripts. Track control history for attacks and tap-symbol costs (302.6). Orange damage currently reduces displayed health. Keep marked damage separate from toughness and from counters (120.6, 704.5f–h). |
| Draw, untap all, library lookups, manual stats and zone changes | Allow only the operations authorized by the current action. Distinguish drawing, milling and moving to hand. Keep layout changes available. Put unrestricted corrections behind an explicit switch to manual play. |
| Command-zone Cast, no tax, tax buttons, damage by seat | Identify actual commanders. Compute additional cost per player and commander from prior command-zone casts, increment on completed cast even if countered. Bypass the current battlefield-entry tax hook. Track combat damage per commander and victim across control changes (903.8, 903.10a). |

## How the server should run a decision

1. **Register per table.** Add `plugins/magic/rules.ts` exporting `code` through [GameCode](../server/rules/code.ts). Add an optional plugin factory for books, gates and action handling. Give it a narrow adapter for reading cards and committing moves, counters, draws and logs. Keep the Pokémon-specific setup and `desk` assumptions out of this adapter. In automated mode route commands through it before `Game.act` can execute the manual path. Only one path owns phase entry and card initialization.
2. **Save facts.** Version `GameData.saved.magic`. Store the resolved configuration above, turn and step, priority holder, consecutive passes, land plays, mana pools, combat assignments, pending triggers, active effects and the current decision. Give each stack item an ID, controller, source, modes, X, targets, allocations and remaining instructions. Store a physical spell card in exactly one zone. Abilities can outlive their sources. Use card ID plus zone-change generation for targets, with explicit exceptions and last-known information (400.7, 608). Derive current characteristics afresh.
3. **Ask small questions.** Give each [Rulebook](../server/rules/rulebook.ts) a contract. Legality collects refusals, cost computes a locked total, turn actions propose ordered work, replacement gathers eligible effects, triggers collect occurrences, and state-based actions propose a simultaneous batch. Checks only read. Execute writes the answer on the subject. Stop only when the contract makes the answer final. Use the same legality query for hints and command validation. Rule priority orders code, never players or continuous effects.
4. **Wait explicitly.** Model setup, priority, casting, declarations, ordering and resolution choices as small [gates](../server/rules/gate.ts). Use `pass` places for automatic work, `ask` for decisions and `end` to return to the caller. Player Pass is an answer at an ask place. Persist gate name, `at`, `step`, chooser, draft and return point. Rebuild the subject on resume. Validate seat, a monotonically increasing question ID across gates, port, value and chosen IDs before `take`. Reuse [answer messages](../shared/messages.ts) and viewer-specific questions. Reject duplicate or stale answers without mutation. Keep private choices and traces out of public snapshots.
5. **Bound automatic work.** Settle to the next question or end. Keep the existing gate loop guard. Detect repeated mandatory loops separately (104.4b, 733.4). Never treat a software limit as a game result. On an unsupported interaction, stop at a coherent boundary, explain what remains and offer manual continuation. Preserve committed costs, revealed information and unresolved objects. Never replay completed effects.

### Priority and resolution

- Before giving anyone priority, evaluate all state-based actions against one snapshot, apply the batch simultaneously, and repeat until stable. Collect triggers as events happen, including during resolution. Put waiting triggers on the stack in the two groups of 603.3b, ordinary triggers first and triggers of other abilities triggering second. In each group the active player orders theirs, then other players do so in turn order. Ask for required targets. Repeat checks and placement until quiet (117.5, 704.3).
- Start with the active player after turn actions or resolution. After a priority holder acts, reset passes and return priority to that player through the checks above. Passing moves to the next player. Consecutive passes by everyone resolve exactly one top item, or end the step or phase if the stack was empty (117.3–4). A pass never resolves the entire stack.
- Stage casting in a reversible draft following 601.2a–i. Propose the spell on the stack, choose modes, targets and divisions, check legality, lock cost, allow mana abilities, pay and finalize. Mana abilities resolve immediately (605). Handle illegal proposals under 734 before publishing changes. Initially restrict payment to reversible basic-land operations. Do not allow a cancel button to rewind newly learned information.
- Recheck targets on resolution. If all targets are illegal the targeted spell or ability does not resolve. Otherwise follow instructions in order for remaining legal targets as applicable (608.2b). A choice during resolution suspends the instruction cursor without granting priority. Complete resolution before checking state-based actions.
- For an event such as damage, collect replacement and prevention candidates before committing. Follow 616 ordering constraints, ask the affected player or appropriate controller or owner when required, remember applications and recompute after each change. For continuous effects use layers, sublayers, dependencies and timestamps (613). Distinguish a commander owner's graveyard or exile decision during state-based actions from hand or library replacement (903.9).

### What can a player do now? (CR 106, 116–117, 305, 405, 605)

Apply these defaults before card-specific permissions or restrictions. A prompt to choose targets, pay, block or discard accepts only that decision. Concession remains available even without priority (104.3a).

| Action | When | Where it goes |
| --- | --- | --- |
| Play a land from hand | Active player's main phase, priority, empty stack, land play remaining (normally one per turn) | Directly onto battlefield. No response to the play itself. |
| Cast a creature or other noninstant from hand | Own main phase, priority, empty stack | Top of the shared stack. A creature can be responded to before it enters. |
| Cast an instant or activate an ordinary ability | Whenever that player has priority, even with something pending | Top of the stack. Costs are already paid when opponents can respond. |
| Tap a basic land for mana | With priority or during a permitted mana payment | Resolve immediately. During payment return to the payer's suspended action without opening priority. |
| Draw for turn, declare attackers or blockers, deal combat damage, apply state-based actions | Only when the rules call for them | Never on the stack. No response midway through the action. |

Make both mana pools public, including what remains after payment and on passing. Passing or resolving a spell doesn't empty them. Test Ann passing and Bob tapping a land for mana with priority. Bob retains priority and the pass count resets even though the stack didn't change. Bob passing now gives Ann another chance to act.

### Stack test before card effects

Use a creature spell C and a test-only instant I with no instructions. Show the public stack **bottom to top**, including controller and object ID. Save and reload after every pass, including the first of each pair.

| Ann's precombat main phase | Stack afterward | Next priority |
| --- | --- | --- |
| Ann plays a land, taps it and casts C with the mana | C | Ann |
| Ann passes | C | Bob |
| Bob casts I in response | C, I | Bob |
| Bob passes, Ann passes | C (I in its owner's graveyard) | Ann |
| Ann passes, Bob passes | Empty (C on the battlefield) | Ann |
| Ann passes, Bob passes again | Empty | Ann in beginning of combat |

Reject Bob casting before Ann passes, a second land in either main phase, a normal creature in response and any pass during payment. An illegal attempt changes neither passes nor mana. In a separate run let Ann respond to her own spell before passing. Exercise triggered abilities with synthetic events too. If each player has one ordinary trigger, Ann's goes on first and Bob's resolves first on Ann's turn.

### Game results (CR 104, 704.5)

Check life at or below zero and failed draws in the same batch as lethal damage. Drawing the last card is safe. Attempting the next draw records a failure. Finish the current resolution, then check before offering priority. If all remaining players lose together, record a draw without Pokémon's Tiebreaker Game. If only one player remains in a duel or free-for-all, that player wins. Otherwise continue with the surviving players. Stop immediately on a result, even with unresolved objects. Test concession during a choice and restore the finished game without reopening prompts.

### Later regression with card effects

Ann casts a spell dealing two damage to Bob's 2/2. Ann passes. Bob responds with an instant giving it +1/+1 until end of turn. Save and reload. Bob still has priority. Both pass, the pump resolves and Ann gets priority again. Both pass again. Damage resolves on a 3/3 with two damage marked. At cleanup the bonus and damage disappear together, leaving a living 2/2. Repeat without the response and verify destruction before priority. In a third run, move the target away and back before resolution. Its new identity must invalidate the original target.

## Delivery order and exit checks

1. **Format configuration and mode switch.** Resolve and persist the setup matrix above. Keep all format choices available in manual play. Enable automated play for the Casual duel initially. Preserve [manual phase tests](../test/phases.test.ts) and [Magic controls](../test/magic.test.ts). Add paired tests for the defaults above, scripted initialization and command bypasses. Extend [the catalog](../server/rules/catalog.ts) to list plugin books and gates. Regenerate with `node tools/rulebooks.ts`. Include CR numbers in trace names.
2. **Turn skeleton.** Implement setup, saved decisions, phase projection, empty-stack priority and cleanup. Play two turns with empty boards. Restart at each prompt, compare public and private views, and prove no duplicated draws or skipped upkeep. Warn about deck problems privately and preserve the host override. Only offer supported plays.
3. **Casting and responses.** Basic mana, land limits, stack display and payment are in turn practice. Add trigger ordering before enabling triggered abilities.
4. **Playable duels.** Guided duels handle declarations, simultaneous combat damage, nonpositive toughness, lethal damage, life loss, failed draws and simultaneous losses. Keep the saved draw and repeated cleanup tests passing as abilities are added.
5. **Deck validation.** Fixed catalog and individual pool tests cover Constructed and Limited warnings, overrides and restores. Commander and Brawl tests cover commander eligibility, partner and background pairs, color identity, card-specific copy exceptions, sideboards and the unverified Brawl pool.
6. **Free-for-all.** Guided turn practice supports two or more seats in clockwise order, multi-defender combat, two-group APNAP trigger ordering, and CR 800.4 elimination (including active-player turns finishing with no active player, control reversion, exiling controlled objects, removing noncard stack items and dropping waiting triggers). [Multiplayer tests](../test/magic-multiplayer.test.ts) cover three-seat responses, four-seat turn order, trigger ordering, combat, elimination, disconnects and reduction to two seats.
7. **Commander and Brawl.** Guided turn practice handles Commander and Brawl duels and multiplayer fixtures: face-up command zone setup (CR 103.2c), command-zone casting with per-player tax (CR 903.8), graveyard/exile owner choices (CR 903.9a) and hand/library replacements (CR 903.9b), and per-commander combat damage across control changes (CR 903.10a). [Commander tests](../test/magic-commander.test.ts) cover both duel and multiplayer setup rows, countered casts, independent tax counts, damage from two commanders controlled by one player, 21 combat damage ending Commander but not Brawl, and save/restore at prompts.
8. **Broaden card support.** Implemented the [grammar-based card parser and deck support audit](../plugins/magic/text.ts), [CR 613 layer/dependency engine](../plugins/magic/layers.ts), [CR 616 replacement/prevention engine](../plugins/magic/replacements.ts), targeted spells and temporary modifiers (CR 400.7, 608.2b), first strike, double strike (CR 510.4, 702.4, 702.7), deathtouch and indestructible (CR 702.2, 702.12, 704.5f–h), simultaneous dies triggers (CR 603.10a) and targeted trigger placement (CR 603.3d). [Parser](../test/magic-text.test.ts), [layer/replacement](../test/magic-layers-replacements.test.ts) and [effect tests](../test/magic-effects.test.ts) cover the three damage/modifier regression runs, combat keywords, competing replacements, layer dependencies and unsupported card reporting by distinct card and deck. Further card families and mechanics remain incremental additions on top of this foundation.
9. **Other variants.** Implemented Two-Headed Giant and shared team turns (CR 805, 810, 103.8b, 704.6a–b; invalid seat counts stay manual), Planechase supplementary planar decks, planar die special action, planeswalking, phenomenon SBAs and elimination handoff (CR 901, 701.31, 704.6f), and Archenemy scheme decks, 40 vs 20 life, fixed starter, shared-turn opponents, set-in-motion actions, non-ongoing scheme SBAs and ongoing schemes (CR 904, 701.32, 704.6e). [Format](../test/magic-formats.test.ts), [2HG](../test/magic-2hg.test.ts) and [variant tests](../test/magic-variants.test.ts) cover deck validation, rules interactions, elimination and save/restore.

For each increment run `npm run check`, `npm test` and `npm run build`. Compare uninterrupted and restored games after every decision. Use server-only recordings with `tools/rulebooks.ts` to diagnose ordering. A regression is fixed when the resulting zones, stack, next chooser and information visible to each seat all agree.
