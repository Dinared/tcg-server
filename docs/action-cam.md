# Action Cam implementation plan

Action Cam gives each seated player a temporary angled close-up of a card in play. The card fills the right side of the screen. A large, readable panel on its left explains the action. Game resolution continues throughout.

## Viewer experience

1. Check eligibility locally when the action arrives. A player must be fully zoomed back at their own seat. Any yaw and pitch qualify, even looking away from the action. Skip spectators, visits, zoom transitions, recovery from a bump, and active drags. Discard missed shots.
2. Ease in over roughly 350 ms. Aim at the live card from above and slightly to one side, with its printed top facing up on screen. Follow the card as it settles.
3. Once framed, show the panel and hold for **four full seconds**, excluding travel. Use the same timing for every trigger in the first release.
4. Hide the panel and ease back over roughly 350 ms to the exact previous position and viewing direction. Manual look, zoom, seat navigation, Escape or a table interaction immediately dismisses the shot. Process navigation from the original view and consume a dismissal click so it cannot play a card by accident.

Proposed defaults are to show everyone's visible actions, including your own, and to skip automatic camera motion when the existing calm option is on. Keep required choices accessible and dismiss the shot if a local decision needs the screen.

## Which card and which text?

| Confirmed action | Camera subject | Left panel |
| --- | --- | --- |
| Face-up play, including an attachment or evolution | Newly played card | Card name and all printed abilities and effects |
| Activated or triggered ability | Activating card | Ability name and only its printed effect |
| Tap, untap, rotation, reposition, switch, attachment change or other table movement | Card that actually moved | Specific causal effect, including its source name if different |
| Pokémon attack | Actual attacker, including a Bench attacker | Selected attack name, cost, damage and effect, even on a miss |

For a manual move or tap with no known cause, show the action label and the card's printed rules as reference. Never claim a specific ability fired based on rotation alone. If there is no rules text, show the name and action. Magic gets plays and manual actions without adding a rules engine or automated attacks.

Treat a single resolved action as one shot. Prefer the attack or activation over its side effects, then a play over incidental movement. For example, an attack that switches two Pokémon stays on the attacker. A separate effect that moves a card can focus the moved card and quote the source. For bulk moves choose the first directly affected visible card in command order. Ignore passive stack spacing, pointer previews, counter-only changes and unchanged placements.

## Delivery sequence

### 1. Build the camera and panel with a play as the first working example

- In `client/src/camera.ts`, expose a read-only eligibility check on `SeatCamera`. Require both `lean` and `leanTo` at zero within the camera's settling tolerance, with no glide, pending turn or daze. Leave `FlyCamera` ineligible. Test arbitrary angles and both directions of travel.
- Add `client/src/actionCam.ts` with idle, entering, holding and returning states. Use a separate render camera derived from the seat camera. Interpolate position and quaternion, leaving gaze, voice location, avatar collisions and seat controls on the original camera. Calling `reset()` would lose the player's angle.
- In `client/src/table.ts`, initially feed visible `Change.played` IDs after `cards.sync`. Update framing after `cards.update`, use the active render camera on every draw path and keep the render loop awake through return. Use elapsed time for the hold. Clear pending work on disconnect, full refresh or table disposal.
- Compute framing from the card's live world pose, dimensions, camera field of view and viewport. Start around 55° above the mat with the card centered near 70% of viewport width. Project its corners to fit within the right side with padding. Refit on resize and suppress obstructing holograms or hand overlays during the shot.
- Add a screen-space panel in `client/src/style.css` and the table UI. Anchor its right edge just left of the projected card. Use high contrast, a prominent title, roughly 24–32 px body text on desktop, wrapped paragraphs and existing energy symbols. Keep long rules scrollable and reserve a narrower left column on small screens. Render card text safely as text. In `client/src/input.ts`, suspend table picking during shots and handle dismissal before ordinary input.

### 2. Cover all plays and table movement

- Add optional transient Action Cam cues to `StateMessage` in `shared/messages.ts`. Each carries a subject ID, action kind and optional public source ID, effect title and printed effect text. Keep these out of saved game state. Pass them through `client/src/game.ts` into `Change`. Switch the prototype to this single cue path to avoid double shots.
- Record successful actions in `server/game.ts` on `Outcome`, including nested commands. Compare before and after for actual changes in placement, rotation, attachment, control or zone. Track directly moved cards separately from layout adjustments. Include face-up plays onto other cards. Preserve the existing `played` semantics for holograms and cries, since `server/rooms.ts` excludes attached cards from that list.
- In `tellState`, filter cues per viewer before sending. Require a visible face-up subject and authorize the source separately before including its text. Use the viewer's `CardFront.text` for full rules. Skip hidden destinations, setup, restores, reconnect snapshots and background replays. For a public departure use the last visible table pose while available. Cancel if the subject becomes hidden or cannot be framed.
- Allow a visible cue through the empty-diff early return. An activation can leave every card unchanged. Never infer events from chat, repeated state snapshots or the global attack count.

### 3. Carry the exact effect through resolution

- Extend the server's plugin table interface and its implementation in `server/game.ts` with a way to report the committed action and its printed line. In `plugins/pokemon/play.ts`, emit at `launch` after the attacker is resolved, and at the equivalent point for a chosen or triggered ability. Use the selected parsed line, including printed damage for attacks with no prose.
- Keep source and effect identity across questions so later movements retain the correct explanation. Emit once per committed action, never for opening a chooser, invalid attempts, cancellation or each answer. For copied attacks use the actual attacker and the public attack text being used. Suppress private choice details.
- While a shot runs, retain at most the latest independent eligible action. Finish the current hold, recheck visibility and seat eligibility, then transition directly to the next subject. Clear the pending action on dismissal. Do not let a sequence of automatic moves lock the viewer into a backlog.

## Verification before release

- Extend `test/camera.test.ts` and add deterministic Action Cam tests with a fake clock. Verify entry from extreme angles, zoom and visit exclusions, the full 4,000 ms hold, exact return, interruption in every phase, resize and rapid actions.
- Test server and client delivery for ordinary plays, attachments, manual taps, moves, simultaneous effects, unchanged-state activations, multi-step Pokémon choices and attacks with multiple printed options. Assert one shot with the correct text and no hidden IDs or text in another viewer's messages.
- Run `npm run check`, `npm test` and `npm run build`. In two browser seats and a spectator view, play a card while one viewer is zoomed in. Only the eligible seat should move. Repeat from opposite seats and on a narrow screen. Check panel readability, restored gaze, unchanged voice position, immediate dismissal and uninterrupted play.
