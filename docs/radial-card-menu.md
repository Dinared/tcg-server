# Radial card menu implementation plan

Replace the floating buttons for a single selected card with a radial menu. Group manual controls by purpose around a central action that changes with the game state. Keep **Back** available in every state.

## 1. Layout

| Position | Purpose | Controls |
| --- | --- | --- |
| Top | Card information | Card name and Add Note or Edit Note |
| Left | Card state | Poison, Burn, Paralysis, Confusion, Asleep, marker −/+, Clear Status and Clear All |
| Right | Card manipulation | Turn Over, Attach, Detach, To Hand, To Discard, top or bottom of deck, Another Zone and More |
| Bottom | Damage | Current damage and −/+ controls |
| Center | Gameplay and navigation | PLAY, ACTIVATE or ATTACK, with BACK always available |

Show controls that apply to the card and game plugin. For example, omit Pokémon status conditions on Energy cards. Keep additional legal actions, other counters, custom scripts, reveal, clone and rotation accessible through **More**.

Use a dark, translucent background with subtle section boundaries, horizontal labels, shortcut hints and distinct hover, focus, pressed and active states. Start with a desktop diameter of 460–500 px. Use HTML buttons and CSS for the circular layout, with a slightly translucent center so the selected card remains identifiable.

## 2. Center button

When a primary action is available, give it the **upper two-thirds** of the inner circle's height. Give **BACK** the **lower third**. When no primary action is valid, make the entire inner circle a single **BACK** button.

| Legal action | Upper two-thirds | Lower third |
| --- | --- | --- |
| Play the card | PLAY | BACK |
| Use an ability or effect | ACTIVATE | BACK |
| Attack during the attack phase | ATTACK | BACK |
| None | BACK across the entire circle | Same button |

### Resolving overlapping actions

Use this proposed priority when several actions are legal, and keep the other choices accessible in the outer menu.

1. **ATTACK** during the attack phase if the card has a legal attack.
2. **PLAY** if the card can legally be played.
3. **ACTIVATE** if the card has a usable ability or effect. This includes abilities used instead of attacking.
4. **BACK** if none of these actions is legal.

If there is one legal option for the primary action, invoke its existing flow. If there are several, open a chooser for the relevant attacks, abilities or ways to play. Show attack names, costs and damage where available. Preserve existing target selection and confirmation steps.

Back from a chooser returns to the main radial menu. Back from the main menu closes it and deselects the card.

## 3. Action availability and game rules

The server's [playable calculation](../server/game.ts#L1022) already checks eligibility and [sends updates privately](../server/rooms.ts#L220) to each player. The current map identifies cards and their visual types. It cannot tell the client which action to execute. In particular, the [Pokémon attacker list](../plugins/pokemon/play.ts#L2505) combines attacks with abilities used instead of attacking.

Extend the private availability message with legal options per card. Preserve the existing visual types for highlights. A proposed per-card shape is shown below.

```ts
interface CardActionAvailability {
  play: ActionReference[]
  activate: ActionReference[]
  attack: ActionReference[]
}
```

Define each reference to identify an existing executable option, including the specific attack, ability or play variant where necessary. Reuse the rule checks that produce legal options before they are combined into a list of card IDs.

- Keep availability independent of the player's highlight preference.
- Refresh an open menu when the turn, phase, Energy, status, pending decisions or board state changes.
- Send updates when legal options change even if the highlighted cards stay the same.
- Keep private options visible only to the relevant player. Revalidate commands on the server when executed.
- For plugins without automated legality checks, retain manual actions and show Back when no reliable primary action is known.

## 4. Client action model

Collect actions before rendering. Group them by command type or explicit plugin metadata so a label change cannot move an action to the wrong section.

```ts
interface RadialCardMenu {
  title: string
  primary: PrimaryAction | null
  information: CardMenuAction[]
  status: CardMenuAction[]
  movement: CardMenuAction[]
  damage: CardMenuAction[]
  more: CardMenuAction[]
}
```

Use the existing [plugin buttons and execution logic](../shared/ours.ts#L426), [card context actions](../client/src/input.ts#L314) and [selected-card scripts](../client/src/table.ts#L296). Preserve callbacks, shortcut hints, active states, counter values and target selection. Deduplicate actions that appear in both existing menus.

## 5. Interaction and positioning

The proposed initial scope covers single-card selection and right-clicking an owned hand or table card. Keep the existing menus for multiple selections, opponents, piles and the table.

| Interaction | Behavior |
| --- | --- |
| Select or right-click one owned card | Open the radial menu for that card |
| Change damage, markers or status, or clear counters | Keep the menu open and update values and availability |
| Open a chooser or submenu | Keep the parent menu available through Back |
| Commit a play, activation, attack or zone move | Close the menu and continue the existing action flow |
| Enter target selection or open a dialog | Hide the radial menu so the next interaction receives input |
| Start dragging, click outside, press Escape or remove the card | Dismiss the menu |
| Press Back at the root | Close the menu and clear selection |

Reuse the camera projection in [table.ts](../client/src/table.ts) to center the menu over the selected card. Reposition it when the camera or viewport changes. Clamp it inside the viewport with a small margin and use a compact layout when the full circle cannot fit.

Prevent menu interactions from reaching the 3D table. Preserve card dragging, double-click shortcuts, card previews, keyboard shortcuts and multiple selection. Keep controls keyboard accessible with visible focus and descriptive labels for −/+ buttons.

## 6. Implementation sequence

### Phase 1 — Action model and legality

- [x] Extract reusable action builders into a new `client/src/cardActions.ts` and classify plugin commands in [shared/ours.ts](../shared/ours.ts) where needed.
- [x] Expose distinct legal play, ability and attack options in [server/game.ts](../server/game.ts) and [plugins/pokemon/play.ts](../plugins/pokemon/play.ts).
- [x] Extend [shared/messages.ts](../shared/messages.ts), [server/rooms.ts](../server/rooms.ts) and [client/src/game.ts](../client/src/game.ts) to deliver and store private options.
- [x] Test availability in [test/playable.test.ts](../test/playable.test.ts) and center priority and grouping in a new `test/radial-menu.test.ts`.

### Phase 2 — Radial menu component

- [x] Build the outer sections and center in a new `client/src/radialMenu.ts`.
- [x] Implement the split center and full-circle Back states in [client/src/style.css](../client/src/style.css).
- [x] Add status toggles, counter controls, action choosers, submenu navigation and focus handling.

### Phase 3 — Game integration

- [x] Replace the single-card rendering and positioning paths in `drawScripts()` and `placeScripts()` in [client/src/table.ts](../client/src/table.ts).
- [x] Connect selection, right-click, drag, targeting and dismissal in [client/src/input.ts](../client/src/input.ts).
- [x] Wire existing action callbacks and refresh the open menu on state changes.
- [x] Implement viewport clamping and compact layouts.

### Phase 4 — Verification

- [ ] Check each scenario below with highlights enabled and disabled.
- [x] Verify that changing legal options while the menu is open updates the center and any chooser.
- [x] Verify privacy for opponents and spectators and rejection of stale actions.
- [ ] Compare available actions against both previous menus across Pokémon, Magic and manual play.
- [ ] Test screen edges, narrow windows, camera movement, keyboard navigation, dragging and repeated counter adjustments.
- [x] Run `npm run check`, `npm test` and `npm run build`.

## 7. Acceptance scenarios

Assume no other legal primary action unless the scenario specifies one. Every split center reserves the bottom third for Back.

| Scenario | Expected center or behavior |
| --- | --- |
| Playable Basic Pokémon, attachable Energy or Evolution with a legal target | PLAY / BACK |
| Trainer that cannot be played | Full-circle BACK |
| Usable ability | ACTIVATE / BACK |
| Ability already used and unavailable | Full-circle BACK |
| Active Pokémon with a legal attack during the attack phase | ATTACK / BACK |
| Benched Pokémon legally able to attack during the attack phase | ATTACK / BACK |
| Insufficient Energy for any attack | Full-circle BACK |
| Ability usable instead of an attack, with no legal attack | ACTIVATE / BACK |
| Both an attack and an ability are legal during the attack phase | ATTACK / BACK, with the ability accessible in the outer menu |
| Multiple legal attacks | ATTACK opens the attack chooser |
| Multiple legal ways to play or activate | PLAY or ACTIVATE opens the appropriate chooser |
| Opponent's turn with no valid action | Full-circle BACK |
| No primary action, but manual controls are permitted | Full-circle BACK and usable outer controls |
