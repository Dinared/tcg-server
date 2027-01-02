# Rulebooks and gates

Made by `node tools/rulebooks.ts` from [server/rules/table.ts](../server/rules/table.ts), [server/rules/limits.ts](../server/rules/limits.ts) and our plugins. Do not edit it by hand.

The game asks a question, and rules answer it in the order below. To add a case, add a rule; the code that asks stays as it is.
A rule answers on the subject of the question and returns only `next` or `stop`. Place it with `LOW`, `MEDIUM`, `HIGH`, `before(rule)` or `after(rule)`.
With `RECORD=1` the recording of a table says which rules were tried and why: `node tools/rulebooks.ts data/records/<table>.jsonl`.

## Between turns

- **Asks:** Before the next turn begins, for every card on the table: what is added to it?
- **Decides:** `add`, a list of counters. Nothing is added when no rule says so.
- **When a rule stops:** Nothing more is added to this card.

**magic**

No rules.

**pokemon**

1. Nothing is added to cards that lie face down
2. Nothing is added to cards that are attached to another one
3. Nothing is added to cards of players who are out of the game
4. Poison adds 10 to a card in the place "Active"
5. Burn adds 20 to a card in the place "Active"

## A card comes onto the table

- **Asks:** After a card came onto the table from anywhere else, whichever way it was put there: what follows?
- **Decides:** `tax`, how much its tax goes up. It stays as it is when no rule says so.
- **When a rule stops:** The rules after it have no say about this card.

**magic**

1. Commander tax goes up by 2 for a card from the zone "Command", unless it was free

**pokemon**

No rules.

## A phase begins

- **Asks:** When the turn moves on into a phase by "Next phase" or "Next turn", but not when somebody picks one by hand: what happens by itself, and does it wait for the players?
- **Decides:** `untap`, `draw`, `loses` and `between` and then `recovers` for what happens, `goesOn` if the next phase follows at once, and `waits` with reasons why it does not after all. Nothing happens and it waits when no rule says so.
- **When a rule stops:** The rules after it have no say about this phase.

**magic**

1. Untap: the cards of the player untap
2. Draw: the player draws a card, but not whoever begins a game of two
3. Untap: goes on by itself
4. Upkeep: goes on by itself
5. Upkeep: waits for cards of the player whose text fits: it may do something now
6. Upkeep: waits for cards of the others whose text fits: it may do something now
7. Draw: goes on by itself
8. Draw: waits for cards of the player whose text fits: it may do something now
9. Draw: waits for cards of the others whose text fits: it may do something now
10. End: goes on by itself
11. End: waits for cards of the player whose text fits: it may do something now
12. End: waits for cards of the others whose text fits: it may do something now
13. Discard: goes on by itself
14. Discard: waits: more than 7 cards in hand

**pokemon**

1. Draw: the player draws a card
2. Draw: the player loses the game when there are no cards left to draw
3. Checkup: counters such as Poison do what they do between turns
4. Checkup: Burned ends if a coin shows heads for any card
5. Checkup: Asleep ends if a coin shows heads for any card
6. Checkup: Paralyzed ends for cards of the player
7. Draw: goes on by itself
8. Checkup: goes on by itself

## A card is played

- **Asks:** Before a player puts a card from their hand into play, or attaches one, while turns are being played: is anything against it? Not when a card is only being carried out, and not for cards that come from anywhere else.
- **Decides:** `why`, the reasons against it, and `counts`, the limits it is counted for. It may be played when no rule says anything.
- **When a rule stops:** The reason that was given is enough.

**magic**

No rules.

**pokemon**

1. Cards are only played in your own turn
2. Nothing is played while the game waits for an answer
3. Only 1 Supporter each turn
4. Whoever begins the game plays no Supporter in the first turn, unless the card says so
5. Supporter cards are counted
6. Only 1 Stadium each turn
7. No Stadium with the name of the one in play
8. Stadium cards are counted
9. Only 1 Energy each turn
10. Energy cards are counted
11. Only 1 card of the kind "tool" on each card
12. Only 6 cards with vitals in play
13. Evolutions only go on another card
14. Evolutions only go on what they evolve from
15. Nothing evolves in the first turn of its player, unless a card says so
16. Nothing evolves in the turn it came into play or evolved, unless a card says so

## Gates

A gate is a course of events that waits for players, from [server/rules/gate.ts](../server/rules/gate.ts). The table saves the current place for each player or for a shared decision.

### Opening hands (CR 103)

Begins at `begin`.

- `begin` Determine starting player or team (goes on by itself)
  - to `round` if the starting player is fixed; then fix starter and deal (103.1, 904.6)
  - to `starter` if a player chooses who plays first; then announce starter chooser
- `starter` Who plays first? (asks)
  - `start` to `round`; then choose the starter and deal (103.1–5, 805.3)
- `round` Collect declarations in turn order (goes on by itself)
  - to `declare` if another declaration is due; then ask the next player
  - to `ready` if all players kept
  - to `bottom` if all declarations are in and someone redraws; then redraw together (103.5)
- `declare` Opening hand (asks)
  - `keep` to `round`; then keep the remaining hand
  - `mulligan` to `round`; then wait for all declarations
- `bottom` Finish all redraws (goes on by itself)
  - to `round` if no choices left
  - to `pick` if a private choice remains; then ask for the bottom order
- `pick` Put cards on the bottom (asks)
  - `bottom` to `bottom`; then commit the chosen order
- `ready` All hands kept (the end)

### Magic turns and priority (CR 117, 405, 500–514, 603.3b, 613, 616, 800, 802, 805, 810, 901, 903, 904)

Begins at `enter`.

- `enter` Check turn-based actions (goes on by itself)
  - to `declare` if the game continues and attackers must be declared
  - to `state` if the game continues and no active player to declare attackers (800.4j); then give the active player priority (117.3a–b, 800.4j, 805.5)
  - to `block` if the game continues and defender must declare blocks
  - to `state` if the game continues and no defenders remain to declare blocks; then give the active player priority (117.3a–b, 800.4j, 805.5)
  - to `split` if the game continues and damage needs dividing
  - to `state` if the game continues and all damage assigned; then deal damage simultaneously through replacements (510, 616, 903.10a), give the active player priority (117.3a–b, 800.4j, 805.5)
  - to `discard` if the game continues and cleanup requires a discard
  - to `state` if the game continues and cleanup needs no discard; then remove marked damage and end-of-turn effects (514.2)
  - to `state` if the game continues and an ordinary priority window begins; then give the active player priority (117.3a–b, 800.4j, 805.5)
- `priority` Priority (asks)
  - `land` to `state`; then play a land without using the stack (305.1)
  - `tap` to `state`; then resolve a mana ability immediately (605)
  - `command` to `pay`; then propose a commander from the command zone with tax (601.2, 903.8)
  - `planarDie` to `state` if planar die roll is free (901.9); then roll the planar die as a special action (901.9)
  - `planarDie` to `pay` if planar die roll costs mana (901.9); then pay to roll the planar die (901.9)
  - `cast` to `pay`; then propose a spell and lock its cost (601.2)
  - `pass` to `check`; then record the pass (117.3d, 805.5b)
- `pay` Pay for the spell (asks)
  - `target` to `pay`; then choose a target for the spell (601.2c)
  - `spend` to `pay`; then reserve a mana source
  - `cancel` to `state`; then abandon the uncommitted proposal
  - `confirm` to `state`; then pay and cast the spell (601.2h–i)
- `check` Count consecutive passes (goes on by itself)
  - to `state` if a teammate still has priority (805.5)
  - to `state` if another player or team can respond; then offer priority in turn order
  - to `state` if everyone passed with a spell pending; then resolve one spell (117.4), give the active player priority (117.3a–b, 800.4j, 805.5)
  - to `enter` if everyone passed on an empty stack (117.4); then clear priority, advance or repeat cleanup (514.3a)
- `declare` Declare attackers (asks)
  - `toggle` to `declare`; then change proposed attackers
  - `target` to `declare`; then choose who the attacker attacks (802.3)
  - `remove` to `declare`; then remove proposed attacker
  - `attack` to `state`; then declare and tap attackers (508), give the active player priority (117.3a–b, 800.4j, 805.5)
  - `none` to `state`; then skip blockers and damage after this window (508.8), give the active player priority (117.3a–b, 800.4j, 805.5)
- `block` Declare blockers (asks)
  - `choose` to `block`; then choose a blocker
  - `assign` to `block`; then propose a block
  - `remove` to `block`; then withdraw a proposed block
  - `block` to `enter`; then declare blockers (509, 802.4)
- `split` Assign combat damage (asks)
  - `point` to `enter`; then assign one point
  - `rest` to `enter`; then assign remaining power
- `state` Check state-based actions (goes on by itself)
  - to `eventReplace` if the game continues and a replacement or prevention choice is pending (616.1)
  - to `replace` if the game continues and a commander would go to hand or library (903.9b)
  - to `result` if no event or commander replacement is pending; then apply simultaneous losses and deaths until stable (704.3, 104.4a)
- `result` Check game result (goes on by itself)
  - to `over` if the game has ended
  - to `eventReplace` if the game continues and a death replacement choice is pending (616.1)
  - to `replace` if the game continues and a commander would go to hand or library (903.9b)
  - to `commander` if the game continues and an owner may move a commander to the command zone (903.9a)
  - to `triggers` if the game continues and no replacement or commander choice is waiting and triggered abilities are waiting (603.3b)
  - to `priority` if the game continues and a player receives priority
  - to `enter` if the game continues and cleanup needs no priority; then advance to the next step (500–514)
- `triggers` Put waiting triggers on the stack (goes on by itself)
  - to `triggerTarget` if a triggered ability needs targets (603.3d)
  - to `triggers` if one triggered ability is next (603.3b); then put triggered ability on the stack (603.3b)
  - to `trigger` if multiple triggered abilities need ordering (603.3b)
  - to `state` if no triggered abilities remain
- `trigger` Order triggered abilities (asks)
  - `stack` to `triggers`; then put chosen triggered ability on the stack (603.3b)
- `triggerTarget` Choose trigger target (asks)
  - `target` to `triggers`; then choose target for triggered ability (603.3d)
- `eventReplace` Replacement effect (asks)
  - `apply` to `state`; then apply the chosen replacement effect (616.1)
- `commander` Commander (asks)
  - `command` to `state`; then move the commander to the command zone (903.9a)
  - `stay` to `state`; then leave the commander where it is (903.9a)
- `replace` Commander replacement (asks)
  - `command` to `state`; then put the commander into the command zone instead (903.9b)
  - `proceed` to `state`; then put the commander into hand or library (903.9b)
- `discard` Cleanup (asks)
  - `discard` to `enter`; then discard down to seven (514.1)
- `over` Game over (the end)

### Setting up Pokémon

Begins at `begin`.

- `begin` The game begins (goes on by itself)
  - to `open` if somebody may play a card before the coin; then draw the first hand
  - to `first` if they choose who begins
  - to `hand` if they do not choose who begins; then draw the first hand
- `open` Looks at the opening hand (goes on by itself)
  - to `before`
- `before` Before the coin flip (asks)
  - `play` to `after`; then play the card before the coin
  - `pass` to `after`; then does not play a card before the coin
- `after` Waits for the others (goes on by itself)
  - to `coin` if everybody has answered about cards before the coin; then write down who begins
- `coin` The coin is flipped (goes on by itself)
  - to `first` if they choose who begins
  - to `hand` if they do not choose who begins
- `first` Who begins? (asks)
  - `choose` to `hand`; then write down who begins
- `hand` Looks at the hand (goes on by itself)
  - to `place` if it is known who begins and the hand has a Basic Pokémon
  - to `again` if it is known who begins and the hand has no Basic Pokémon
- `again` No Basic Pokémon (asks)
  - `redraw` to `hand`; then show the hand, shuffle it into the deck and draw a new one
- `place` Put down your Pokémon (asks)
  - `done` to `placed` if one Basic Pokémon is Active and nothing but Basic Pokémon is on the table; then lay out the prizes
- `placed` Waits for the others (goes on by itself)
  - to `who` if everybody has put down their Pokémon and it is known who begins; then the Active Pokémon decides who begins
- `who` Who begins (goes on by itself)
  - to `extra` if they may draw extra cards
  - to `ready` if they may draw no extra cards
- `extra` Extra cards (asks)
  - `draw` to `bench` if they want some; then draw the extra cards
  - `draw` to `ready` if they want none
- `bench` More for your Bench? (asks)
  - `done` to `ready` if one Basic Pokémon is Active and nothing but Basic Pokémon is on the table
- `ready` Ready to play (the end)
